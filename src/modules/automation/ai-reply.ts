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
 *
 * INVARIAN G4I-01 (ADR-0038): setiap pesan pelanggan yang layak berakhir di TEPAT SATU keadaan yang dapat dibuktikan — (1) dijawab oleh balasan AI yang konteksnya MEMUAT pesan itu
 * (`coverageMessageId` pada job), (2) dieskalasi, (3) ditahan/ditandai "perlu ditinjau", atau (4) dibatalkan karena tindakan manusia yang sah dengan alasan tercatat.
 * "Sudah dijawab" oleh balasan yang tidak pernah melihat pesan itu TIDAK sah. D-51 (G4I-02): reaksi/stiker tidak membuat job; lampiran diteruskan ke tim oleh KODE tanpa model.
 */
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { aiAgents, aiChannelAgents, aiAgentVersions, automationJobs, channels, contactIdentities, conversations, messages } from "@/db/schema";
import { getDb, type Executor } from "@/db/client";
import { getEnv } from "@/lib/env";
import { safeErrorLabel } from "@/lib/safe-error";
import { writeAudit } from "@/modules/audit";
import { getOpenTrip, type AiProvider } from "@/modules/ai-agents";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { checkAutomation } from "@/modules/kill-switch";
import { REVIEW_REASON, evaluateEligibility, evaluateWindow, executeSend, markMessageTooOldForReview, recipientAllowed } from "@/modules/conversations-messages";
import { getConnectionRow, getMetaConfig } from "@/modules/whatsapp-adapter";
import { buildContext, loadAgentRuntime, type AgentRuntime } from "./ai-context";
import { decideReply } from "./ai-decide";
import { AI_ACTOR, cancelJob, setJob, type Job } from "./job-util";
import { flagAiReplyOutcome, flagUnanswered, reviewReasonForOutcome } from "./job-review";
import { escalateFromJob } from "./escalation";
import type { ModelSummaryData } from "./escalation-summary";
import { evaluateReplyLimit } from "./reply-limit";
import { bumpGateRequests, revertGateRequest, saveCustomerFacts } from "./customer-facts";
import { loadPendingBurst } from "./conversation-window";
import { answerableCustomerMessage, classifyInbound, isPlatformNoticeShape, lampiranLabel } from "./inbound-kind";
import { cardUnavailableReason, registrationClosedReason } from "./card-commit-check";

export type AiReplyDeps = { provider?: AiProvider; now?: () => Date };
type JobPayload = { agentId: string; agentVersionId: string; placementId: string; runId?: string };
type Conv = typeof conversations.$inferSelect;
const UUID_RE = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
type Msg = typeof messages.$inferSelect;

/** Daftar pemeriksaan (untuk jejak: setiap job mencatat pemeriksaan mana yang lolos). */
export const CHECKS = ["ai_aktif", "channel_agent_aktif", "agent_ditetapkan", "kill_switch", "pesan_layak", "admin_belum_ambil_alih", "jendela_terbuka", "penerima_uji", "batas_balasan"] as const;

type Pre =
  | { ok: true; conv: Conv; trigger: Msg; conn: NonNullable<Awaited<ReturnType<typeof getConnectionRow>>>; to: string; passed: string[] }
  | { ok: false; reason: string; action: "batal" | "tahan" };

/** Pemeriksaan #1–#8 (+ D-29). `lock` = baca percakapan dengan FOR UPDATE (titik komit). Dipanggil dua kali: sebelum model dan di titik komit. */
/** `nowFn` dievaluasi SETELAH kunci baris didapat (ADR-0029: menunggu kunci tidak boleh membuat jam usang). */
async function checkPreconditions(ex: Executor, job: Job, p: JobPayload, lock: boolean, nowFn: () => Date): Promise<Pre> {
  const q = ex.select().from(conversations).where(eq(conversations.id, job.conversationId));
  const [conv] = lock ? await q.for("update") : await q;
  const now = nowFn();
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
  if (!el.eligible) {
    if (el.reason === "terlalu_lama") await markMessageTooOldForReview(ex, conv.id); // ADR-0029: di titik komit ini berarti di dalam transaksi
    return { ok: false, reason: `tidak_layak:${el.reason}`, action: "batal" };
  }
  // 6 (sebelum "sudah dijawab" agar admin yang membalas dilaporkan sebagai ambil alih). G4I-01: balasan AI baru dihitung "menjawab" pesan ini bila KONTEKSNYA memuat pesan ini
  // (`coverageMessageId` ≥ pesan pemicu). Balasan tanpa catatan cakupan (data lama, pengantar eskalasi) dianggap menjawab, seperti sebelumnya. Kolom `covers` dihitung di SQL (presisi µs).
  // Tahap 6 B1 (ADR-0046): follow-up otomatis (`follow_up`) BUKAN jawaban atas pesan pelanggan ⇒ tidak pernah `covers` (pembatalan follow-up lebih dulu terjadi bila pelanggan menulis, jadi ini penjaga berlapis).
  const later = (await ex.execute(sql`
    SELECT l.id, l.source,
      (l.source <> 'follow_up' AND (l.source <> 'ai' OR cov.id IS NULL OR (cov.received_at, cov.id) >= (SELECT t.received_at, t.id FROM messages t WHERE t.id = ${m.id}))) AS covers
    FROM messages l
    LEFT JOIN automation_jobs j ON j.outbound_message_id = l.id AND l.source = 'ai'
    LEFT JOIN messages cov ON cov.id = (CASE WHEN j.payload ->> 'coverageMessageId' ~ ${UUID_RE} THEN (j.payload ->> 'coverageMessageId')::uuid END)
    WHERE l.conversation_id = ${conv.id} AND l.direction = 'keluar' AND l.status <> 'gagal'
      AND l.received_at > (SELECT t.received_at FROM messages t WHERE t.id = ${m.id})
    ORDER BY l.received_at DESC LIMIT 50`)).rows as { id: string; source: string; covers: boolean }[];
  if (later.some((l) => l.source === "te_one" || l.source === "whatsapp_business_app")) return { ok: false, reason: "admin_sudah_membalas", action: "batal" };
  if (later.some((l) => l.covers)) return { ok: false, reason: "sudah_dijawab", action: "batal" };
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

import { escalationReasonFor } from "./escalation-route";
export { escalationReasonFor };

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

/**
 * Adakah pesan pelanggan yang BISA DIJAWAB, LAYAK, dan lebih baru daripada SEMUA acuan (pesan pemicu; pesan terakhir di konteks model)? Reaksi, stiker, teks kosong, history, dan pesan yang
 * tidak layak (waktu tak terbukti / terlalu lama / sebelum batas aktivasi) TIDAK menggantikan job: pesan tak layak tidak akan punya job sendiri (sudah ditandai tinjau di ingest), jadi
 * menggantikan job karenanya akan membuat pesan yang sebelumnya layak tidak pernah dijawab (G4I-01). Dibaca pada executor yang diberikan (di titik komit: dalam transaksi, percakapan terkunci).
 */
export async function newerAnswerableExists(ex: Executor, conv: Pick<Conv, "id" | "aiStatus" | "aiBoundaryAt">, refs: ReadonlyArray<string | null | undefined>, now: Date): Promise<boolean> {
  const ids = [...new Set(refs.filter((x): x is string => !!x))];
  if (ids.length === 0) return false;
  const after = ids.map((id) => sql`(${messages.receivedAt}, ${messages.id}) > (SELECT t.received_at, t.id FROM messages t WHERE t.id = ${id})`);
  const rows = await ex.select({ source: messages.source, direction: messages.direction, isHistory: messages.isHistory, providerTs: messages.providerTs, type: messages.type, rawType: messages.rawType, body: messages.body })
    .from(messages).where(and(eq(messages.conversationId, conv.id), answerableCustomerMessage, ...after)).limit(50);
  // SQL hanyalah prasaring; penentu akhir `classifyInbound` (paritas trim JS) dan kelayakan per pesan.
  return rows.some((r) => classifyInbound(r) !== "abaikan" && evaluateEligibility({ aiStatus: conv.aiStatus, aiBoundaryAt: conv.aiBoundaryAt, message: r, now }).eligible);
}

/** Banyaknya penggantian beruntun (tanpa balasan/eskalasi di antaranya) yang membuat percakapan ditandai "perlu ditinjau" (ADR-0038; nilai teknis pembangun, bukan keputusan bisnis). */
export const MAX_SUPERSEDED_BEFORE_REVIEW = 5;

/** Membatalkan job karena pesan lebih baru, lalu menandai "perlu ditinjau" bila pesan terus menggantikan jawaban (anti-kelaparan; tanda tidak menimpa tanda lain dan tidak mengubah status AI). */
async function cancelSuperseded(job: Job) {
  const res = await cancelJob(job, "digantikan_pesan_baru");
  const db = getDb();
  await (async () => {
    const [row] = (await db.execute(sql`
      SELECT count(*)::int AS n FROM automation_jobs j
      WHERE j.conversation_id = ${job.conversationId} AND j.kind = 'ai_reply' AND j.status = 'dibatalkan' AND j.status_reason = 'digantikan_pesan_baru'
        AND j.updated_at > COALESCE((SELECT max(m.received_at) FROM messages m WHERE m.conversation_id = ${job.conversationId} AND m.direction = 'keluar' AND m.source IN ('ai', 'te_one', 'whatsapp_business_app')), 'epoch'::timestamptz)`)).rows as { n: number }[];
    if ((row?.n ?? 0) >= MAX_SUPERSEDED_BEFORE_REVIEW) {
      await db.update(conversations).set({ reviewFlag: REVIEW_REASON.pesanBeruntunBerulang })
        .where(and(eq(conversations.id, job.conversationId), eq(conversations.aiStatus, "aktif"), isNull(conversations.reviewFlag)));
    }
  })().catch(() => undefined); // penanda hanya pelengkap: job sudah dibatalkan dan job pesan terbaru tetap menjawab; kegagalan penanda tidak boleh mengubah status job ini
  return res;
}

/** D-51: meneruskan kiriman non-teks ke tim OLEH KODE (alasan `lampiran`; model tidak dipanggil dan isi lampiran tidak dikirim ke mana pun). Ringkasan memuat JENIS kiriman. */
const holdLampiran = (job: Job, jenis: string[], extra: Record<string, unknown> = {}) =>
  holdForAdmin(job, "lampiran", { lampiran: jenis, ...extra }, { ringkasan: `Pelanggan mengirim ${jenis.join(", ")}. Isi kiriman tidak dibaca AI; mohon dicek oleh tim.` });

/**
 * G4I-07 (ADR-0041): job `ai_reply` yang berakhir TANPA jawaban terkirim karena kill switch, kegagalan kirim, atau hasil kirim tidak pasti meninggalkan tanda "perlu ditinjau" pada percakapan
 * (alasan jelas; terlihat di filter inbox). Status AI TIDAK berubah dan TIDAK ada pengiriman ulang. Tanda tidak menimpa tanda lain dan hanya ditulis bila AI masih Aktif. Kegagalan menulis tanda
 * tidak boleh mengubah status job (hanya pelengkap) dan dicatat di audit (`error: true`) tanpa isi chat. Penandaan ada di `job-review.ts` (dipakai juga oleh penyapu `jobs.ts`; G4I07-R01).
 * Membatalkan job; bila sebabnya kill switch (G4I-07) atau perubahan konfigurasi AI saat pesan menunggu (D-56, `CONFIG_CHANGE_CANCEL_REASONS`), pelanggan yang belum dijawab ditandai "perlu ditinjau".
 */
async function cancelUnanswered(job: Job, reason: string) {
  const res = await cancelJob(job, reason);
  if (reason.startsWith("kill_switch")) await flagUnanswered(job, REVIEW_REASON.tidakTerjawabKillSwitch, reason);
  // D-56 (G4R-03 b): konfigurasi AI berubah saat pesan menunggu (flag `ai_answers` mati, versi agent berganti, agent nonaktif/diganti) ⇒ tanda tinjau; tanpa balasan, tanpa kirim ulang.
  else if (reviewReasonForOutcome("dibatalkan", reason) === REVIEW_REASON.tidakTerjawabKonfigurasiBerubah) await flagUnanswered(job, REVIEW_REASON.tidakTerjawabKonfigurasiBerubah, reason);
  return res;
}

const mergePayload = (jobId: string, patch: Record<string, unknown>) =>
  getDb().update(automationJobs).set({ payload: sql`${automationJobs.payload} || ${JSON.stringify(patch)}::jsonb` }).where(eq(automationJobs.id, jobId));

export async function runAiReplyJob(job: Job, deps: AiReplyDeps = {}): Promise<{ status: string; reason?: string }> {
  const now = () => (deps.now ? deps.now() : new Date());
  const p = job.payload as JobPayload;
  try {
    if (!(await isFeatureEnabled("ai_answers"))) return await cancelUnanswered(job, "fitur_mati"); // D-56: ditandai
    // ── Sebelum model: pemeriksaan #1–#8 + D-29 (hasil usang tidak dibuat) ──
    const pre = await checkPreconditions(getDb(), job, p, false, now);
    if (!pre.ok) return pre.action === "tahan" ? await holdForAdmin(job, pre.reason) : await cancelUnanswered(job, pre.reason);
    // Pesan yang lebih baru sudah menunggu jawaban: job ini digantikan (satu jawaban dengan seluruh konteks; tidak menjawab dua kali). Hanya pesan yang bisa dijawab dan layak (G4I-01/02).
    if (await newerAnswerableExists(getDb(), pre.conv, [pre.trigger.id], now())) return await cancelSuperseded(job);
    // D-51 (G4I-02): rentetan pesan yang menunggu jawaban memuat lampiran (foto, dokumen, video, suara, lokasi, kontak, jenis belum didukung) ⇒ KODE meneruskan ke tim
    // dengan alasan `lampiran` + pengantar resmi; model TIDAK dipanggil (0 biaya) dan isi lampiran tidak dikirim ke provider. Sebelum cek batas biaya: meneruskan tidak memakan biaya AI.
    const burst = await loadPendingBurst(getDb(), pre.conv, now());
    // Fail-closed: pemicu yang LAMPIRAN selalu diteruskan walau penelusuran rentetan tidak menemukannya (tidak boleh sampai ke model).
    if (burst.lampiran.length > 0 || classifyInbound(pre.trigger) === "lampiran") {
      const jenis = [...new Set([...burst.lampiran.map((l) => l.label), ...(classifyInbound(pre.trigger) === "lampiran" ? [lampiranLabel(pre.trigger)] : [])])];
      return await holdLampiran(job, jenis, { pesanMenunggu: burst.messageIds.length });
    }
    // 10 (awal): catatan batas biaya terbuka ⇒ jangan memanggil model
    if (await getOpenTrip()) return await cancelJob(job, "batas_biaya");

    const rt = await loadAgentRuntime(p.agentId);
    if (!rt) return await cancelUnanswered(job, "agent_nonaktif"); // D-56: ditandai
    if (rt.versionId !== p.agentVersionId) return await cancelUnanswered(job, "versi_agent_berubah"); // D-56: ditandai
    if (rt.configKind !== "v1") return await holdForAdmin(job, `konfigurasi_agent_${rt.configKind}`);
    const ctx = await buildContext(rt, pre.conv.id, now());

    // ── Keputusan (ai-decide.ts; dipakai bersama simulator): model → penjaga keluaran → brief/tautan oleh kode → pemeriksaan akhir ──
    const d = await decideReply({ rt, ctx, provider: deps.provider, now: now(), clock: now, purpose: "jawab", onRun: (patch) => mergePayload(job.id, patch) }); // `clock`: jam terbaru untuk membaca ulang baris jadwal sesudah panggilan perbaikan (G4I-06 R1)
    if (d.kind === "batas_biaya") return await cancelJob(job, "batas_biaya");
    // Data pelanggan yang tervalidasi (diketik pelanggan) disimpan walau jawaban ditahan; kegagalan menyimpan TIDAK boleh menghalangi eskalasi.
    if (d.kind === "tahan") { await saveCustomerFacts(job.conversationId, d.facts ?? {}).catch(() => false); return await holdForAdmin(job, d.reason, d.extra, d.model); } // ringkasan model HANYA ke ai_escalations.summary, tidak ke audit (AGENTS §9)
    const { text: finalText, link: linkInfo, brief: briefInfo, repairRunId } = d;
    const out = { runId: d.runId };

    // ── TITIK KOMIT: seluruh pemeriksaan diulang pada kondisi terbaru, percakapan dikunci, pesan dicatat dalam transaksi yang sama ──
    type Stop = { reason: string; action: "batal" | "tahan"; lampiran?: string[]; extra?: Record<string, unknown> };
    type SendInfo = { messageId: string; to: string; conversationId: string; conn: NonNullable<Awaited<ReturnType<typeof getConnectionRow>>>; key: string; coverage: string };
    const decisionTx = await getDb().transaction(async (tx): Promise<{ stop: Stop; send?: undefined } | { send: SendInfo; stop?: undefined }> => {
      const chk = await checkPreconditions(tx, job, p, true, now);
      if (!chk.ok) return { stop: { reason: chk.reason, action: chk.action } };
      // G4I-01 (berlaku untuk SEMUA job; semula hanya gerbang D-48): pelanggan mengirim pesan baru SELAMA model berjalan ⇒ jawaban ini basi (tidak memuat pesan itu; untuk gerbang, teks permintaan
      // akan menanyakan data yang baru diberikan). Batalkan tanpa kirim; job pesan baru (berurutan per percakapan) menjawab/mengeskalasi dengan konteks lengkap. Acuan = pesan pemicu DAN pesan
      // terakhir yang ada di konteks model, dibandingkan pada urutan (waktu terima, id) di dalam transaksi yang mengunci percakapan.
      if (await newerAnswerableExists(tx, chk.conv, [job.triggerMessageId, ctx.coverageMessageId], now())) return { stop: { reason: "digantikan_pesan_baru", action: "batal" } };
      // D-51: lampiran yang masuk di antara pesan pemicu dan pesan terakhir di konteks (atau tertunda sampai sesudah pemeriksaan pra-model) tidak pernah dilihat model dan tidak boleh "tercakup":
      // teruskan oleh kode sekarang (jawaban model dibuang). Cakupan hanya menjamin pesan TEKS; lampiran dinilai ulang dari rentetan yang menunggu pada keadaan terbaru (percakapan terkunci).
      const bNow = await loadPendingBurst(tx, chk.conv, now());
      if (bNow.lampiran.length > 0 || classifyInbound(chk.trigger) === "lampiran") {
        const jenis = [...new Set([...bNow.lampiran.map((l) => l.label), ...(classifyInbound(chk.trigger) === "lampiran" ? [lampiranLabel(chk.trigger)] : [])])];
        return { stop: { reason: "lampiran", action: "tahan", lampiran: jenis } };
      }
      // G4I-06 (kontrak #6): kartu yang dipakai jawaban dinilai ulang pada keadaan terbaru (diarsipkan/nonaktif/versi terbit berganti/dicabut dari agent selama model berjalan) ⇒ jawaban ditahan
      // dan dieskalasi (bukan dikirim, bukan dibuang diam-diam): harga/tautan/persyaratan program yang baru dihentikan tidak boleh sampai ke pelanggan. Baris jadwal TIDAK dinilai di sini: `decideReply`
      // membacanya sesudah panggilan model PERTAMA dan membacanya ulang sesudah panggilan perbaikan gaya (R1); perubahan sesudah itu (milidetik hingga detik, sampai transaksi ini) adalah batas ADR-0040 §5 dan §7.6.
      if (d.card) {
        const why = await cardUnavailableReason(tx, rt.agentId, d.card);
        if (why) return { stop: { reason: `kartu_tidak_aktif:${why}`, action: "tahan", extra: { cardId: d.card.cardId, kartuVersi: d.card.versionNo } } };
      }
      // G4R-02 (D-55; ADR-0044 §4.3): jawaban yang menyatakan pendaftaran masih dibuka ⇒ status buka dihitung ULANG oleh kode pada keadaan terbaru (jadwal ditutup / cut-off lewat sesudah keputusan) ⇒ tahan.
      if (d.statusBuka) {
        const closed = await registrationClosedReason(tx, d.statusBuka, now(), { allowSample: getEnv().APP_ENV !== "production" });
        if (closed) return { stop: { reason: `status_pendaftaran_berubah:${closed}`, action: "tahan", extra: { program: d.statusBuka.kode } } };
      }
      const key = `job-${job.id}`;
      const ins = await tx.insert(messages).values({ conversationId: chk.conv.id, channelId: chk.conv.channelId, direction: "keluar", source: "ai", type: "text", body: finalText, status: "diproses", idempotencyKey: key })
        .onConflictDoNothing({ target: messages.idempotencyKey }).returning({ id: messages.id });
      if (ins.length === 0) return { stop: { reason: "sudah_dikirim_sebelumnya", action: "batal" } };
      const messageId = (ins[0] as { id: string }).id;
      await saveCustomerFacts(chk.conv.id, d.facts ?? {}, tx); // ADR-0036: memori data pelanggan (hanya nilai tervalidasi), satu transaksi dengan pencatatan jawaban
      if (d.gate) await bumpGateRequests(chk.conv.id, tx); // D-48: hitungan permintaan nama+kota naik bila pesan permintaan tercatat (kunci idempotensi mencegah naik ganda); dikembalikan bila pengiriman gagal PASTI (lihat di bawah)
      // Cakupan jawaban (G4I-01): pesan pelanggan terakhir yang ada di konteks model. Pemeriksaan "sudah dijawab" pada job pesan berikutnya hanya sah bila cakupan ≥ pesan itu.
      const coverage = ctx.coverageMessageId ?? job.triggerMessageId;
      await tx.update(automationJobs).set({ status: "dikirim", outboundMessageId: messageId, updatedAt: new Date(), lockedUntil: null, payload: sql`${automationJobs.payload} || ${JSON.stringify({ coverageMessageId: coverage })}::jsonb` }).where(eq(automationJobs.id, job.id));
      await writeAudit(tx, { ...AI_ACTOR, action: "ai_reply.committed", objectType: "automation_job", objectId: job.id, metadata: {
        conversationId: chk.conv.id, runId: out.runId, coverageMessageId: coverage, agentId: rt.agentId, agentVersionId: rt.versionId, agentVersionNo: rt.versionNo, sources: ctx.sourceVersions, link: linkInfo, brief: briefInfo, repairRunId, ...(d.gate ? { gerbang: d.gate } : {}), checks: chk.passed, validasi: "lolos",
      } });
      return { send: { messageId, to: chk.to, conversationId: chk.conv.id, conn: chk.conn, key, coverage } };
    });
    if (decisionTx.stop) {
      const st = decisionTx.stop;
      if (st.reason === "digantikan_pesan_baru") return await cancelSuperseded(job);
      if (st.reason === "lampiran") return await holdLampiran(job, st.lampiran ?? ["jenis lain"], { runId: out.runId, titik: "komit" });
      // G4I-06 B1: data pelanggan yang tervalidasi (diketik pelanggan) disimpan walau jawaban ditahan karena kartu tidak sah, sejajar dengan jalur `d.kind === "tahan"` di atas (ADR-0036);
      // kegagalan menyimpan TIDAK boleh menghalangi eskalasi.
      if (st.reason.startsWith("kartu_tidak_aktif:") || st.reason.startsWith("status_pendaftaran_berubah:")) await saveCustomerFacts(job.conversationId, d.facts ?? {}).catch(() => false);
      return st.action === "tahan" ? await holdForAdmin(job, st.reason, { runId: out.runId, ...st.extra }) : await cancelUnanswered(job, st.reason); // G4I-06 (kartu_tidak_aktif: extra) + G4I-07 (kill switch di titik komit ditandai)
    }

    // ── Panggilan Meta: tepat satu kali; kill switch diperiksa LAGI tepat sebelum kirim ──
    const { messageId, to, conversationId, key, conn, coverage: coverageMessageId } = decisionTx.send!;
    const res = await executeSend({
      messageId, channelId: job.channelId, conversationId, conn, to, kind: "text", text: finalText, idempotencyKey: key, actor: AI_ACTOR, auditObject: "automation",
      preSend: async () => ((await checkAutomation({ channelId: job.channelId, feature: job.feature, chatId: conversationId })).blocked ? "kill_switch" : null),
    });
    // D-48: gagal PASTI (tidak pernah diterima pelanggan) ⇒ jatah permintaan dikembalikan; belum_pasti tetap terhitung (tanpa retry buta).
    if (d.gate && res.status === "gagal") await revertGateRequest(conversationId).catch(() => undefined);
    const status = res.status === "belum_pasti" ? "belum_pasti" : res.status === "gagal" ? (res.errorCategory === "kill_switch" ? "dibatalkan" : "gagal") : "selesai";
    await setJob(job.id, { status, statusReason: res.errorCategory ?? null });
    // G4I-07: kill switch tepat sebelum kirim, kirim ditolak/gagal, atau hasil tidak pasti ⇒ pelanggan belum (pasti) dijawab: tandai "perlu ditinjau" (tanpa retry, tanpa ubah status AI).
    await flagAiReplyOutcome(job, status, res.errorCategory ?? null, "pekerja");
    // Tahap 6 B1 (ADR-0046 §5): HANYA sesudah jawaban AI benar-benar diterima penyedia (job `selesai`) jadwal follow-up (FU-1/FU-2) dibuat, event-driven tanpa backfill. Impor dinamis agar tidak ada siklus
    // modul; flag `follow_up` mati ⇒ fungsi langsung keluar. Kegagalan membuat jadwal TIDAK boleh mengubah hasil job AI (status job sudah ditulis di atas): galat ditelan dan hanya dicatat tanpa isi chat.
    if (status === "selesai") {
      await import("@/modules/follow-up/schedule")
        .then((m) => m.scheduleFollowUpAfterAiReply({ conversationId, coverageMessageId, replyMessageId: messageId }))
        .catch((err) => console.error(`[ai-reply] jadwal follow-up gagal dibuat untuk job ${job.id}: ${safeErrorLabel(err)}`));
    }
    return { status, reason: res.errorCategory ?? undefined };
  } catch (e) {
    // Tidak ada percobaan ulang buta. G4I07-R03: galat tak terduga dapat datang SESUDAH pesan jawaban dicatat (mis. galat DB pada `settle` setelah Meta menerima pesan, atau pada `setJob` pasca-kirim),
    // saat pelanggan mungkin SUDAH menerima jawabannya. Status `gagal` + tanda `kirim_gagal` ("belum dijawab") hanya boleh bila TERBUKTI belum ada pesan keluar; bila sudah tercatat (atau bukti tidak
    // dapat dibaca) hasilnya TIDAK PASTI: tanda `kirim_belum_pasti`, status job TIDAK ditimpa (tetap `dikirim`; penyapu/rekonsiliasi menyelaraskannya dengan bukti pesan).
    const label = safeErrorLabel(e);
    if ((await outboundRecorded(job)) === "tidak_ada") {
      await setJob(job.id, { status: "gagal", statusReason: `galat:${label}` });
      await flagUnanswered(job, REVIEW_REASON.kirimGagal, `galat:${label}`); // G4I-07: admin melihat penanda di daftar inbox, bukan hanya status job
    } else {
      await flagUnanswered(job, REVIEW_REASON.kirimBelumPasti, `galat_sesudah_pencatatan:${label}`);
    }
    return { status: "galat", reason: label };
  }
}

/** Bukti pesan keluar job ini (G4I07-R03): `ada` = job menyimpan `outbound_message_id` atau baris pesan berkunci `job-<id>` ada; `tidak_ada` = DIBACA dan terbukti belum ada; `tidak_diketahui` = bukti tidak dapat dibaca (diperlakukan seperti `ada`). */
async function outboundRecorded(job: Job): Promise<"ada" | "tidak_ada" | "tidak_diketahui"> {
  try {
    const db = getDb();
    const [j] = await db.select({ out: automationJobs.outboundMessageId }).from(automationJobs).where(eq(automationJobs.id, job.id));
    if (j?.out) return "ada";
    const [m] = await db.select({ id: messages.id }).from(messages).where(eq(messages.idempotencyKey, `job-${job.id}`));
    return m ? "ada" : "tidak_ada";
  } catch { return "tidak_diketahui"; }
}

/** Dipanggil subscriber pesan pelanggan: membuat job `ai_reply` bila channel punya agent aktif + versi terbit dan pesan datang SETELAH penempatan. Idempoten (UNIQUE kind+pesan). */
export async function createAiReplyJob(conversationId: string, messageId: string): Promise<{ jobId: string | null; reason?: string }> {
  const db = getDb();
  const [c] = await db.select().from(conversations).where(eq(conversations.id, conversationId));
  const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!c || !m) return { jobId: null, reason: "tidak_ada" };
  // D-51 butir 1 (G4I-02) + D-57: reaksi, stiker, dan pemberitahuan platform (`system`, `request_welcome`) TIDAK membuat job dan tidak pernah dijawab (juga tidak ditandai tinjau karena umur: bukan pesan yang menunggu jawaban). Teks kosong sama.
  if (m.direction === "masuk" && m.source === "pelanggan" && !m.isHistory && classifyInbound(m) === "abaikan") return { jobId: null, reason: m.type === "text" ? "teks_kosong" : isPlatformNoticeShape(m) ? "pemberitahuan_platform" : "reaksi_atau_stiker" };
  const el = evaluateEligibility({ aiStatus: c.aiStatus, aiBoundaryAt: c.aiBoundaryAt, message: { source: m.source, direction: m.direction, isHistory: m.isHistory, providerTs: m.providerTs }, now: new Date() });
  if (!el.eligible) {
    if (el.reason === "terlalu_lama") await markMessageTooOldForReview(db, c.id); // ADR-0029: outbox tertunda → job tidak dibuat, ditandai tinjau
    return { jobId: null, reason: el.reason };
  }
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
