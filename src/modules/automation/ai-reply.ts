/**
 * Pipeline jawaban AI (Tahap 4 butir 10; ADR-0022; kontrak inti #4/#6/#7; ADR-0008). Memakai job `ai_reply` pada tabel `automation_jobs` dan titik komit yang sama dengan
 * job simulasi. Tidak ada jalur kirim baru: pesan dicatat dalam transaksi titik komit lalu dikirim lewat `executeSend` (kill switch diperiksa LAGI tepat sebelum kirim).
 *
 * SEPULUH PEMERIKSAAN (prompt §11), dievaluasi SEBELUM memanggil model (hemat biaya; hasil lama tidak dibuat) dan DIULANG di titik komit setelah model menjawab:
 *   1 AI Aktif & versi status sama · 2 channel & agent aktif (+ versi agent terbit sama) · 3 agent = agent yang ditempatkan (penempatan sama) · 4 kill switch (chat/channel/fitur/global)
 *   5 pesan layak (bukan history/duplikat, setelah batas aktivasi, belum dijawab) · 6 admin belum mengambil alih/membalas · 7 jendela layanan terbuka · 8 penerima = daftar uji
 *   9 jawaban lolos validasi aplikasi (gaya, tautan dari Kartu Program, tanpa URL/harga/data pribadi dari model) · 10 batas biaya belum tercapai (penjaga di `runCompletion` + catatan terbuka)
 * (+ D-29 batas balasan per jam). Gagal satu ⇒ TIDAK kirim, alasan dicatat; bila perlu admin: AI Off alasan `eskalasi` + audit (routing tim/notifikasi/pesan pengantar = butir 12).
 * Pemrosesan BERURUTAN per percakapan (klaim di `runAutomationJob`); pesan yang lebih baru mengganti job lama (satu jawaban dengan seluruh konteks).
 */
import { and, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { aiAgents, aiChannelAgents, aiAgentVersions, automationJobs, channels, contactIdentities, conversations, messages } from "@/db/schema";
import { getDb, type Executor } from "@/db/client";
import { getEnv } from "@/lib/env";
import { safeErrorLabel } from "@/lib/safe-error";
import { writeAudit } from "@/modules/audit";
import { ESCALATION_REASONS, runCompletion, getOpenTrip, resolveModel, type AiProvider, type EscalationReason } from "@/modules/ai-agents";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { checkAutomation } from "@/modules/kill-switch";
import { evaluateEligibility, evaluateWindow, executeSend, recipientAllowed } from "@/modules/conversations-messages";
import { kodeSama, listOfferableBatches, renderBrief, validateRegistrationUrl } from "@/modules/program-cards";
import { getConnectionRow, getMetaConfig } from "@/modules/whatsapp-adapter";
import { buildContext, loadAgentRuntime, type AgentRuntime } from "./ai-context";
import { FIXABLE_RULES, parseModelOutput } from "./ai-output";
import { buildScope, guardAnswer, guardComposed, guardFinal } from "./output-guard";
import { AI_ACTOR, cancelJob, setJob, type Job } from "./job-util";
import { escalateFromJob } from "./escalation";
import type { ModelSummaryData } from "./escalation-summary";
import { evaluateReplyLimit } from "./reply-limit";

export type AiReplyDeps = { provider?: AiProvider; now?: () => Date };
type JobPayload = { agentId: string; agentVersionId: string; placementId: string; runId?: string };
type Conv = typeof conversations.$inferSelect;
type Msg = typeof messages.$inferSelect;

/** Daftar pemeriksaan (untuk jejak: setiap job mencatat pemeriksaan mana yang lolos). */
export const CHECKS = ["ai_aktif", "channel_agent_aktif", "agent_ditetapkan", "kill_switch", "pesan_layak", "admin_belum_ambil_alih", "jendela_terbuka", "penerima_uji", "batas_balasan"] as const;

type Pre =
  | { ok: true; conv: Conv; trigger: Msg; conn: NonNullable<Awaited<ReturnType<typeof getConnectionRow>>>; to: string; passed: string[] }
  | { ok: false; reason: string; action: "batal" | "tahan" };

/** Pemeriksaan #1–#8 (+ D-29). `lock` = baca percakapan dengan FOR UPDATE (titik komit). Dipanggil dua kali: sebelum model dan di titik komit. */
async function checkPreconditions(ex: Executor, job: Job, p: JobPayload, lock: boolean, now: Date): Promise<Pre> {
  const q = ex.select().from(conversations).where(eq(conversations.id, job.conversationId));
  const [conv] = lock ? await q.for("update") : await q;
  if (!conv) return { ok: false, reason: "percakapan_tidak_ada", action: "batal" };
  const passed: string[] = [];
  // 1
  if (conv.aiStatus !== "aktif") return { ok: false, reason: "ai_off", action: "batal" };
  if (conv.aiVersion !== job.aiVersion) return { ok: false, reason: "versi_berubah", action: "batal" };
  passed.push("ai_aktif");
  // 2
  const [ch] = await ex.select({ archivedAt: channels.archivedAt }).from(channels).where(eq(channels.id, conv.channelId));
  if (!ch || ch.archivedAt) return { ok: false, reason: "channel_tidak_aktif", action: "batal" };
  const [agentRow] = await ex.select({ status: aiAgents.status, vid: aiAgentVersions.id }).from(aiAgentVersions)
    .innerJoin(aiAgents, eq(aiAgents.id, aiAgentVersions.agentId)).where(and(eq(aiAgentVersions.agentId, p.agentId), eq(aiAgentVersions.status, "terbit")));
  if (!agentRow || agentRow.status !== "aktif") return { ok: false, reason: "agent_nonaktif", action: "batal" };
  if (agentRow.vid !== p.agentVersionId) return { ok: false, reason: "versi_agent_berubah", action: "batal" };
  passed.push("channel_agent_aktif");
  // 3
  const [pl] = await ex.select({ id: aiChannelAgents.id, agentId: aiChannelAgents.agentId }).from(aiChannelAgents).where(and(eq(aiChannelAgents.channelId, conv.channelId), sql`${aiChannelAgents.endedAt} IS NULL`));
  if (!pl || pl.agentId !== p.agentId || pl.id !== p.placementId) return { ok: false, reason: "agent_diganti", action: "batal" };
  passed.push("agent_ditetapkan");
  // 4
  const ks = await checkAutomation({ channelId: conv.channelId, feature: job.feature, chatId: conv.id }, ex);
  if (ks.blocked) return { ok: false, reason: `kill_switch:${ks.by}`, action: "batal" };
  passed.push("kill_switch");
  // 5
  const [m] = await ex.select().from(messages).where(eq(messages.id, job.triggerMessageId));
  if (!m) return { ok: false, reason: "pesan_pemicu_tidak_ada", action: "batal" };
  const el = evaluateEligibility({ aiStatus: conv.aiStatus, aiBoundaryAt: conv.aiBoundaryAt, message: { source: m.source, direction: m.direction, isHistory: m.isHistory, providerTs: m.providerTs }, now });
  if (!el.eligible) return { ok: false, reason: `tidak_layak:${el.reason}`, action: "batal" };
  const [later] = await ex.select({ id: messages.id, source: messages.source, direction: messages.direction }).from(messages)
    .where(and(eq(messages.conversationId, conv.id), eq(messages.direction, "keluar"), sql`${messages.receivedAt} > (SELECT t.received_at FROM messages t WHERE t.id = ${m.id})`, ne(messages.status, "gagal"))).orderBy(desc(messages.receivedAt)).limit(1);
  // 6 (sebelum "sudah dijawab" agar admin yang membalas dilaporkan sebagai ambil alih)
  if (later && (later.source === "te_one" || later.source === "whatsapp_business_app")) return { ok: false, reason: "admin_sudah_membalas", action: "batal" };
  if (later) return { ok: false, reason: "sudah_dijawab", action: "batal" };
  passed.push("pesan_layak", "admin_belum_ambil_alih");
  // 7
  if (!evaluateWindow(conv.lastCustomerMessageAt, now).open) return { ok: false, reason: "jendela_tertutup", action: "batal" };
  passed.push("jendela_terbuka");
  // 8
  const conn = await getConnectionRow(conv.channelId);
  if (!conn) return { ok: false, reason: "koneksi_belum_dikonfigurasi", action: "batal" };
  if (!getMetaConfig().accessToken) return { ok: false, reason: "meta_belum_dikonfigurasi", action: "batal" };
  const [idn] = await ex.select({ v: contactIdentities.identityValue }).from(contactIdentities).where(and(eq(contactIdentities.contactId, conv.contactId), eq(contactIdentities.identityType, "wa_id")));
  if (!idn) return { ok: false, reason: "tanpa_identitas_wa", action: "batal" };
  if (!(await recipientAllowed(ex, conn, idn.v))) return { ok: false, reason: "penerima_di_luar_daftar_uji", action: "batal" };
  passed.push("penerima_uji");
  // D-29
  const rl = await evaluateReplyLimit(ex, conv.id, now);
  if (rl.exceeded) return { ok: false, reason: "batas_balasan_ai", action: "tahan" };
  passed.push("batas_balasan");
  return { ok: true, conv, trigger: m, conn, to: idn.v, passed };
}

/** Alasan teknis penahanan → alasan eskalasi aplikasi (menentukan tim tujuan dan teks pengantar; D-30). */
export function escalationReasonFor(reason: string): EscalationReason {
  if (reason.startsWith("eskalasi_model:")) {
    const r = reason.slice("eskalasi_model:".length);
    return (ESCALATION_REASONS as readonly string[]).includes(r) ? (r as EscalationReason) : "default";
  }
  if (reason === "batas_balasan_ai") return "batas_balasan_ai";
  if (reason === "validasi:identitas_diri") return "tanya_identitas"; // D-10: model menyebut/menyangkal identitas → eskalasi tanya_identitas
  if (reason === "validasi:janji_komersial") return "komersial"; // cicilan/jaminan lulus → ditangani manusia
  if (reason === "tautan:jadwal_tidak_layak" || reason === "brief:jadwal_tidak_layak") return "waitlist";
  return "default";
}

/**
 * Tahan untuk admin = ESKALASI oleh aplikasi (butir 12; ADR-0024): bila percakapan masih AI Aktif pada versi job → AI Off 'eskalasi' + routing tim + ringkasan +
 * pesan pengantar (hanya setelah tercatat); kalau status sudah berubah (admin lebih dulu) → hanya batalkan, TANPA pesan.
 */
async function holdForAdmin(job: Job, reason: string, extra: Record<string, unknown> = {}, model: { data?: ModelSummaryData; ringkasan?: string } = {}) {
  const db = getDb();
  const agentId = (job.payload as JobPayload).agentId;
  const rt = await loadAgentRuntime(agentId).catch(() => null);
  const res = await escalateFromJob({
    job, config: rt?.config ?? { eskalasi: [] }, reason: escalationReasonFor(reason), trigger: reason, data: model.data, ringkasan: model.ringkasan,
    runId: typeof extra.runId === "string" ? extra.runId : null, auditExtra: extra,
  });
  if (res.outcome === "berubah") return await cancelJob(job, `${reason}:status_sudah_berubah`);
  await setJob(job.id, { status: "ditahan", statusReason: reason.slice(0, 200) });
  await writeAudit(db, { ...AI_ACTOR, action: "automation.job_held", objectType: "automation_job", objectId: job.id, result: "denied", metadata: { reason, conversationId: job.conversationId, escalationId: res.escalationId ?? null, outcome: res.outcome, intro: res.intro?.status ?? null, ...extra } });
  return { status: "ditahan" as const, reason };
}

const mergePayload = (jobId: string, patch: Record<string, unknown>) =>
  getDb().update(automationJobs).set({ payload: sql`${automationJobs.payload} || ${JSON.stringify(patch)}::jsonb` }).where(eq(automationJobs.id, jobId));

export async function runAiReplyJob(job: Job, deps: AiReplyDeps = {}): Promise<{ status: string; reason?: string }> {
  const now = () => (deps.now ? deps.now() : new Date());
  const p = job.payload as JobPayload;
  try {
    if (!(await isFeatureEnabled("ai_answers"))) return await cancelJob(job, "fitur_mati");
    // ── Sebelum model: pemeriksaan #1–#8 + D-29 (hasil usang tidak dibuat) ──
    const pre = await checkPreconditions(getDb(), job, p, false, now());
    if (!pre.ok) return pre.action === "tahan" ? await holdForAdmin(job, pre.reason) : await cancelJob(job, pre.reason);
    // Pesan yang lebih baru sudah menunggu jawaban: job ini digantikan (satu jawaban dengan seluruh konteks; tidak menjawab dua kali).
    const [newer] = await getDb().select({ id: messages.id }).from(messages).where(and(eq(messages.conversationId, pre.conv.id), eq(messages.direction, "masuk"), eq(messages.source, "pelanggan"), eq(messages.isHistory, false), sql`${messages.receivedAt} > (SELECT t.received_at FROM messages t WHERE t.id = ${pre.trigger.id})`)).limit(1);
    if (newer) return await cancelJob(job, "digantikan_pesan_baru");
    // 10 (awal): catatan batas biaya terbuka ⇒ jangan memanggil model
    if (await getOpenTrip()) return await cancelJob(job, "batas_biaya");

    const rt = await loadAgentRuntime(p.agentId);
    if (!rt) return await cancelJob(job, "agent_nonaktif");
    if (rt.versionId !== p.agentVersionId) return await cancelJob(job, "versi_agent_berubah");
    if (rt.configKind !== "v1") return await holdForAdmin(job, `konfigurasi_agent_${rt.configKind}`);
    const ctx = await buildContext(rt, pre.conv.id, now());

    // ── Panggilan model: penyamaran data + penjaga biaya (#10) terjadi di `runCompletion`; tidak ada percobaan ulang ──
    const out = await runCompletion({
      purpose: "jawab", agentId: rt.agentId, agentVersionId: rt.versionId, sourceVersions: ctx.sourceVersions, provider: deps.provider,
      request: { model: resolveModel(rt.config.model), maxTokens: 400, temperature: 0.2, messages: [{ role: "system", content: ctx.system }, ...ctx.turns] },
    });
    await mergePayload(job.id, { runId: out.runId });
    if (!out.result.ok) {
      if (out.result.category === "anggaran") return await cancelJob(job, "batas_biaya");
      return await holdForAdmin(job, `galat_model:${out.result.category}`, { runId: out.runId });
    }
    const decision = parseModelOutput(out.result.text);
    if (decision.kind === "tidak_valid") return await holdForAdmin(job, `keluaran_tidak_valid:${decision.detail}`, { runId: out.runId });
    if (decision.kind === "eskalasi") return await holdForAdmin(job, `eskalasi_model:${decision.alasan === "tidak_dikenal" ? "default" : decision.alasan}`, { runId: out.runId }, { data: decision.data, ringkasan: decision.ringkasan }); // ringkasan HANYA ke ai_escalations.summary (izin), tidak ke audit (AGENTS §9; audit PR #36 P-4)

    // ── #9: penjaga keluaran (butir 11; ADR-0023): nilai harga/tautan hanya dari baris terbuka KODE yang dinyatakan model ──
    const card = decision.program ? rt.cards.find((c) => c.kode.some((k) => kodeSama(k, decision.program!))) : undefined;
    const offer = card ? await listOfferableBatches(decision.program!, now(), { allowSample: getEnv().APP_ENV !== "production" }) : [];
    const narrowed = offer
      .filter((b) => !decision.kodeBatch || kodeSama(b.batchCode, decision.kodeBatch))
      .filter((b) => !decision.skema || (b.skema ?? "").trim().toLowerCase() === decision.skema.trim().toLowerCase());
    const noPrice = card?.priceRule === "TANPA_HARGA";
    const scope = buildScope(narrowed, !!card && !noPrice);
    let teks = decision.teks;
    let v = teks ? guardAnswer(teks, rt.config, scope) : ({ ok: true } as const);
    let repairRunId: string | null = null;
    if (!v.ok && FIXABLE_RULES.has(v.rule)) {
      // Perbaikan SATU kali untuk pelanggaran gaya (prompt §11): satu panggilan model lagi (penjaga biaya tetap berlaku); selain itu langsung eskalasi.
      const fix = await runCompletion({
        purpose: "jawab", agentId: rt.agentId, agentVersionId: rt.versionId, sourceVersions: ctx.sourceVersions, provider: deps.provider,
        request: { model: resolveModel(rt.config.model), maxTokens: 400, temperature: 0.2, messages: [
          { role: "system", content: ctx.system }, ...ctx.turns, { role: "assistant", content: out.result.text },
          { role: "system", content: `KOREKSI SISTEM: jawaban di atas melanggar aturan gaya "${v.rule}". Tulis ulang SATU objek JSON dengan isi yang sama tetapi mematuhi batas gaya; jangan mengubah program, kode_batch, skema, atau pilihan tautan/brief.` },
        ] },
      });
      repairRunId = fix.runId;
      await mergePayload(job.id, { repairRunId: fix.runId });
      if (fix.result.ok) {
        const d2 = parseModelOutput(fix.result.text);
        if (d2.kind === "jawab" && d2.teks) {
          const v2 = guardAnswer(d2.teks, rt.config, scope);
          if (v2.ok) { teks = d2.teks; v = v2; } else v = v2;
        }
      }
    }
    if (!v.ok) return await holdForAdmin(job, `validasi:${v.rule}`, { runId: out.runId, ...(repairRunId ? { repairRunId } : {}) });

    const pick = scope.valuesAllowed && narrowed.length === 1 ? narrowed[0]! : null;
    let finalText = teks;
    let briefInfo: { kode: string; kodeBatch: string | null } | null = null;
    if (decision.kirimBrief) {
      if (!card) return await holdForAdmin(job, "brief:program_tidak_diizinkan", { runId: out.runId });
      if (!noPrice && !pick) return await holdForAdmin(job, scope.ambiguous ? "brief:batch_ambigu" : "brief:jadwal_tidak_layak", { runId: out.runId, program: decision.program });
      const r = renderBrief(card.brief, noPrice ? null : pick);
      if (!r.ok) return await holdForAdmin(job, `brief:${r.reason}`, { runId: out.runId, program: decision.program });
      const bv = guardComposed(r.text, scope);
      if (!bv.ok) return await holdForAdmin(job, `brief_validasi:${bv.rule}`, { runId: out.runId, program: decision.program });
      finalText = teks ? `${teks}\n\n${r.text}` : r.text;
      briefInfo = { kode: card.kode[0] ?? decision.program!, kodeBatch: pick?.batchCode ?? null };
    }
    let linkInfo: { kode: string; kodeBatch: string } | null = null;
    if (decision.sertakanTautan) {
      if (!card) return await holdForAdmin(job, "tautan:program_tidak_diizinkan", { runId: out.runId });
      if (noPrice) return await holdForAdmin(job, "tautan:tanpa_harga", { runId: out.runId, program: decision.program });
      if (!pick) return await holdForAdmin(job, scope.ambiguous ? "tautan:batch_ambigu" : "tautan:jadwal_tidak_layak", { runId: out.runId, program: decision.program });
      const url = pick.registrationUrl ? validateRegistrationUrl(pick.registrationUrl) : null;
      if (!url || !url.ok || !url.value) return await holdForAdmin(job, "tautan:jadwal_tidak_layak", { runId: out.runId, program: decision.program });
      finalText = `${finalText}\nLink pendaftaran: ${url.value}`;
      linkInfo = { kode: pick.kode, kodeBatch: pick.batchCode };
    }
    // Pemeriksaan akhir atas SELURUH teks yang akan dikirim (nilai selain dari baris terpilih tidak boleh ada).
    const fin = guardFinal(finalText, scope);
    if (!fin.ok) return await holdForAdmin(job, `validasi_akhir:${fin.rule}`, { runId: out.runId });

    // ── TITIK KOMIT: seluruh pemeriksaan diulang pada kondisi terbaru, percakapan dikunci, pesan dicatat dalam transaksi yang sama ──
    type Stop = { reason: string; action: "batal" | "tahan" };
    type SendInfo = { messageId: string; to: string; conversationId: string; conn: NonNullable<Awaited<ReturnType<typeof getConnectionRow>>>; key: string };
    const decisionTx = await getDb().transaction(async (tx): Promise<{ stop: Stop; send?: undefined } | { send: SendInfo; stop?: undefined }> => {
      const chk = await checkPreconditions(tx, job, p, true, now());
      if (!chk.ok) return { stop: { reason: chk.reason, action: chk.action } };
      const key = `job-${job.id}`;
      const ins = await tx.insert(messages).values({ conversationId: chk.conv.id, channelId: chk.conv.channelId, direction: "keluar", source: "ai", type: "text", body: finalText, status: "diproses", idempotencyKey: key })
        .onConflictDoNothing({ target: messages.idempotencyKey }).returning({ id: messages.id });
      if (ins.length === 0) return { stop: { reason: "sudah_dikirim_sebelumnya", action: "batal" } };
      const messageId = (ins[0] as { id: string }).id;
      await tx.update(automationJobs).set({ status: "dikirim", outboundMessageId: messageId, updatedAt: new Date(), lockedUntil: null }).where(eq(automationJobs.id, job.id));
      await writeAudit(tx, { ...AI_ACTOR, action: "ai_reply.committed", objectType: "automation_job", objectId: job.id, metadata: {
        conversationId: chk.conv.id, runId: out.runId, agentId: rt.agentId, agentVersionId: rt.versionId, agentVersionNo: rt.versionNo, sources: ctx.sourceVersions, link: linkInfo, brief: briefInfo, repairRunId, checks: chk.passed, validasi: "lolos",
      } });
      return { send: { messageId, to: chk.to, conversationId: chk.conv.id, conn: chk.conn, key } };
    });
    if (decisionTx.stop) {
      const st = decisionTx.stop;
      return st.action === "tahan" ? await holdForAdmin(job, st.reason, { runId: out.runId }) : await cancelJob(job, st.reason);
    }

    // ── Panggilan Meta: tepat satu kali; kill switch diperiksa LAGI tepat sebelum kirim ──
    const { messageId, to, conversationId, key, conn } = decisionTx.send!;
    const res = await executeSend({
      messageId, channelId: job.channelId, conversationId, conn, to, kind: "text", text: finalText, idempotencyKey: key, actor: AI_ACTOR, auditObject: "automation",
      preSend: async () => ((await checkAutomation({ channelId: job.channelId, feature: job.feature, chatId: conversationId })).blocked ? "kill_switch" : null),
    });
    const status = res.status === "belum_pasti" ? "belum_pasti" : res.status === "gagal" ? (res.errorCategory === "kill_switch" ? "dibatalkan" : "gagal") : "selesai";
    await setJob(job.id, { status, statusReason: res.errorCategory ?? null });
    return { status, reason: res.errorCategory ?? undefined };
  } catch (e) {
    // Tidak ada percobaan ulang buta: kegagalan tak terduga sebelum pesan tercatat ⇒ job `gagal` (admin melihat percakapan tanpa jawaban). Pesan yang sudah tercatat ditangani rekonsiliasi.
    await setJob(job.id, { status: "gagal", statusReason: `galat:${safeErrorLabel(e)}` });
    return { status: "galat", reason: safeErrorLabel(e) };
  }
}

/** Dipanggil subscriber pesan pelanggan: membuat job `ai_reply` bila channel punya agent aktif + versi terbit dan pesan datang SETELAH penempatan. Idempoten (UNIQUE kind+pesan). */
export async function createAiReplyJob(conversationId: string, messageId: string): Promise<{ jobId: string | null; reason?: string }> {
  const db = getDb();
  const [c] = await db.select().from(conversations).where(eq(conversations.id, conversationId));
  const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!c || !m) return { jobId: null, reason: "tidak_ada" };
  const el = evaluateEligibility({ aiStatus: c.aiStatus, aiBoundaryAt: c.aiBoundaryAt, message: { source: m.source, direction: m.direction, isHistory: m.isHistory, providerTs: m.providerTs } });
  if (!el.eligible) return { jobId: null, reason: el.reason };
  const [pl] = await db.select().from(aiChannelAgents).where(and(eq(aiChannelAgents.channelId, c.channelId), sql`${aiChannelAgents.endedAt} IS NULL`));
  if (!pl) return { jobId: null, reason: "tanpa_penempatan" };
  // Agent baru hanya menangani pesan SETELAH penempatan (prompt §5): waktu terbukti (penyedia) DAN waktu terima server harus ≥ waktu penempatan.
  if (m.receivedAt.getTime() < pl.assignedAt.getTime() || !m.providerTs || m.providerTs.getTime() < pl.assignedAt.getTime()) return { jobId: null, reason: "sebelum_penempatan" };
  const [v] = await db.select({ id: aiAgentVersions.id }).from(aiAgentVersions).where(and(eq(aiAgentVersions.agentId, pl.agentId), eq(aiAgentVersions.status, "terbit")));
  const [ag] = await db.select({ status: aiAgents.status }).from(aiAgents).where(eq(aiAgents.id, pl.agentId));
  if (!v || !ag || ag.status !== "aktif") return { jobId: null, reason: "agent_tidak_siap" };
  const delay = getEnv().AI_REPLY_DELAY_MS;
  const payload: JobPayload = { agentId: pl.agentId, agentVersionId: v.id, placementId: pl.id };
  const [row] = await db.insert(automationJobs).values({
    kind: "ai_reply", conversationId: c.id, channelId: c.channelId, triggerMessageId: m.id, aiVersion: c.aiVersion, feature: "ai_reply", payload,
    runAfter: sql`now() + (${delay} * interval '1 millisecond')`,
  }).onConflictDoNothing({ target: [automationJobs.kind, automationJobs.triggerMessageId] }).returning({ id: automationJobs.id });
  return { jobId: row?.id ?? null, reason: row ? undefined : "sudah_ada" };
}

/** Untuk uji/ops: job `ai_reply` yang jatuh tempo pada percakapan tertentu, berurutan menurut waktu dibuat. */
export async function listDueAiReplyJobs(conversationId: string): Promise<string[]> {
  const rows = await getDb().select({ id: automationJobs.id }).from(automationJobs)
    .where(and(eq(automationJobs.conversationId, conversationId), eq(automationJobs.kind, "ai_reply"), inArray(automationJobs.status, ["menunggu"]), lt(automationJobs.runAfter, sql`now() + interval '1 second'`)))
    .orderBy(automationJobs.createdAt, automationJobs.id);
  return rows.map((r) => r.id);
}

export type { AgentRuntime };
