/**
 * Eskalasi = TINDAKAN APLIKASI (Tahap 4 butir 12; ADR-0024; J8-04, D-15, D-20, D-29, D-30, D-31; kontrak inti #4/#6/#7).
 * Model hanya mengusulkan keputusan terstruktur; di sini KODE: (1) dalam SATU transaksi dengan percakapan terkunci — memastikan AI masih Aktif pada versi job,
 * AI Off 'eskalasi' berversi, routing ke tim tujuan (per alasan, bawaan `default`), ringkasan format Agent Spec disimpan, audit; (2) SETELAH tercatat berhasil —
 * pesan pengantar per alasan (D-30), lewat pemeriksaan ulang (admin belum mengambil alih/membalas, kill switch, jendela layanan, daftar penerima uji) dan
 * kunci idempoten. Eskalasi gagal (tim tujuan tidak ada/nonaktif) ⇒ 0 pesan + peringatan (banner Super Admin). Pemicu ganda ⇒ ≤ 1 pesan.
 * Pelanggan diam 24 jam (D-31): `sweepSilentConversations` mencatat TIDAK_ADA_RESPON (P3) TANPA pesan dan tanpa mengubah status AI.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { aiEscalations, automationJobs, contactIdentities, conversationTeamAccess, conversations, messages, teams } from "@/db/schema";
import { getDb } from "@/db/client";
import { safeErrorLabel } from "@/lib/safe-error";
import { writeAudit } from "@/modules/audit";
import { renderIntro, type AgentConfigV1, type EscalationReason } from "@/modules/ai-agents";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { checkAutomation } from "@/modules/kill-switch";
import { automationEligible, evaluateWindow, executeSend, recipientAllowed, setAiState } from "@/modules/conversations-messages";
import { cancelFollowUps } from "@/modules/follow-up/hooks"; // Tahap 6 PR B1 (ADR-0046 §6): berkas hook = antarmuka; JANGAN impor barrel follow-up (siklus)
import { getConnectionRow, getMetaConfig } from "@/modules/whatsapp-adapter";
import { buildSummary, type EscalationSummary, type ModelSummaryData } from "./escalation-summary";
import { validateContentOnly } from "./ai-output";
import { maskAllowed } from "./output-guard";
import { AI_ACTOR, type Job } from "./job-util";
import { notifyTeamOfEscalation } from "./escalation-notify";
import { targetTeamId } from "./escalation-route";

export type EscalateInput = {
  job: Job;
  config: Pick<AgentConfigV1, "eskalasi">;
  reason: EscalationReason;
  /** Alasan teknis internal (mis. `validasi:url_tidak_sesuai`); hanya untuk audit — tidak pernah ke pelanggan. */
  trigger: string;
  data?: ModelSummaryData;
  ringkasan?: string;
  runId?: string | null;
  /** Metadata tambahan untuk audit `conversation.ai_escalated` (tanpa isi chat/rahasia). */
  auditExtra?: Record<string, unknown>;
};
export type IntroOutcome = { status: "terkirim" | "gagal" | "belum_pasti" | "dilewati" | "sudah_diproses"; reason?: string; messageId?: string };
export type EscalateResult = { outcome: "dieskalasi" | "berubah" | "gagal_routing"; escalationId?: string; intro?: IntroOutcome };


export async function escalateFromJob(input: EscalateInput, deps: { now?: () => Date } = {}): Promise<EscalateResult> {
  const { job, reason } = input;
  const db = getDb();
  const { teamId, custom } = targetTeamId(input.config, reason);
  const [last] = await db.select({ body: messages.body }).from(messages)
    .where(and(eq(messages.conversationId, job.conversationId), eq(messages.direction, "masuk"), eq(messages.source, "pelanggan"), eq(messages.isHistory, false),
      sql`COALESCE(lower(${messages.rawType}), '') NOT IN ('system', 'request_welcome')`)).orderBy(sql`${messages.receivedAt} DESC`, sql`${messages.id} DESC`).limit(1); // D-57: pemberitahuan platform bukan "pertanyaan terakhir"
  const summary = buildSummary({ reason, data: input.data, ringkasan: input.ringkasan, lastQuestion: last?.body ?? null });

  const tx = await db.transaction(async (tx) => {
    const [conv] = await tx.select().from(conversations).where(eq(conversations.id, job.conversationId)).for("update");
    // Admin/otomatisasi lain lebih dulu (status berubah) atau pemicu ganda dari job yang sama ⇒ tidak ada eskalasi kedua, tidak ada pesan.
    if (!conv || conv.aiStatus !== "aktif" || conv.aiVersion !== job.aiVersion) return { outcome: "berubah" as const };
    const [dup] = await tx.select({ id: aiEscalations.id }).from(aiEscalations).where(eq(aiEscalations.jobId, job.id));
    if (dup) return { outcome: "berubah" as const };
    const [team] = teamId ? await tx.select({ id: teams.id, name: teams.name, active: teams.isActive }).from(teams).where(eq(teams.id, teamId)) : [];
    const st = await setAiState(tx, conv.id, { to: "off", reason: "eskalasi" }, { audit: AI_ACTOR, actorId: null, label: AI_ACTOR.actorLabel }, { locked: conv, now: deps.now?.() });
    const routed = !!team && team.active;
    if (routed) {
      if (conv.teamId !== team.id) {
        await tx.update(conversationTeamAccess).set({ revokedAt: new Date(), revokedBy: null }).where(and(eq(conversationTeamAccess.conversationId, conv.id), isNull(conversationTeamAccess.revokedAt)));
        await tx.insert(conversationTeamAccess).values({ conversationId: conv.id, teamId: team.id, grantedBy: null });
        await tx.update(conversations).set({ teamId: team.id, assignVersion: conv.assignVersion + 1 }).where(eq(conversations.id, conv.id));
        // Tahap 6 PR B1 (D-60; ADR-0046 §6): routing eskalasi yang MENGUBAH tim pemegang menghentikan jadwal follow-up aktif (`dialihkan_tim`); routing ke tim yang sama tidak mengubah apa pun.
        // Di jalur normal jadwal itu sudah batal lebih dulu (pesan pelanggan pemicu eskalasi ⇒ `pelanggan_membalas`; `setAiState` ke Off di atas ⇒ `ai_off:eskalasi`), jadi ini lapis pengaman.
        await cancelFollowUps(tx, conv.id, "dialihkan_tim", { audit: AI_ACTOR });
      }
    }
    const [row] = await tx.insert(aiEscalations).values({
      conversationId: conv.id, channelId: conv.channelId, kind: "eskalasi", reason, jobId: job.id, teamId: routed ? team.id : null, routed,
      failureReason: routed ? null : (team ? "tim_nonaktif" : teamId ? "tim_tidak_ada" : "tanpa_tim_tujuan"), summary: summary as unknown as Record<string, unknown>,
      aiVersionAfter: st.state.version, introStatus: routed ? "belum" : "dilewati", introSkipReason: routed ? null : "eskalasi_gagal",
    }).returning({ id: aiEscalations.id });
    await writeAudit(tx, { ...AI_ACTOR, action: routed ? "ai_escalation.recorded" : "ai_escalation.failed", objectType: "conversation", objectId: conv.id, result: routed ? "success" : "failure",
      metadata: { escalationId: row!.id, reason, trigger: input.trigger.slice(0, 120), teamId: routed ? team.id : null, jobId: job.id, runId: input.runId ?? null, aiVersion: st.state.version, ...(routed ? {} : { warning: "eskalasi gagal dirutekan; tidak ada pesan ke pelanggan" }) } });
    await writeAudit(tx, { ...AI_ACTOR, action: "conversation.ai_escalated", objectType: "conversation", objectId: conv.id, metadata: { reason: input.trigger.slice(0, 120), jobId: job.id, via: "pipeline_jawab", escalationReason: reason, escalationId: row!.id, routed, ...(input.auditExtra ?? {}) } });
    return { outcome: routed ? ("dieskalasi" as const) : ("gagal_routing" as const), escalationId: row!.id, teamName: routed ? team.name : null };
  });
  if (tx.outcome !== "dieskalasi") return { outcome: tx.outcome, escalationId: "escalationId" in tx ? tx.escalationId : undefined };
  // D-42: staf tim tujuan diberi tahu LEBIH DULU (alasan wajib: lead_b2b, keluhan, + tambahan pengaturan); kegagalan tidak boleh menghalangi pengantar ke pelanggan
  // dan tercatat sebagai peringatan (banner Super Admin), bukan diam.
  await notifyTeamOfEscalation(tx.escalationId!).catch(async (e) => {
    // Galat di luar pengiriman (mis. basis data): jangan hilang diam-diam — audit + (tanpa baris notifikasi) banner menghitungnya sebagai belum diberitahukan.
    await writeAudit(getDb(), { ...AI_ACTOR, action: "ai_escalation.notify_error", objectType: "conversation", objectId: job.conversationId, result: "failure", metadata: { escalationId: tx.escalationId!, error: safeErrorLabel(e), stage: "sebelum_kirim" } }).catch(() => undefined);
  });
  const text = renderIntro(reason, tx.teamName ?? "", custom);
  const intro = await sendIntro(tx.escalationId!, { text, now: deps.now });
  return { outcome: "dieskalasi", escalationId: tx.escalationId, intro };
}

/** Menandai pesan pengantar dilewati (alasan tercatat) tanpa mengirim apa pun. */
async function skipIntro(escId: string, conversationId: string, reason: string): Promise<IntroOutcome> {
  const db = getDb();
  await db.update(aiEscalations).set({ introStatus: "dilewati", introSkipReason: reason.slice(0, 120) }).where(and(eq(aiEscalations.id, escId), eq(aiEscalations.introStatus, "diproses")));
  await writeAudit(db, { ...AI_ACTOR, action: "ai_escalation.intro_skipped", objectType: "conversation", objectId: conversationId, result: "denied", metadata: { escalationId: escId, reason } });
  return { status: "dilewati", reason };
}

/**
 * Pesan pengantar (D-15/D-30). Hanya untuk eskalasi `routed`; berpindah `belum → diproses` secara atomik (pemicu ganda ⇒ satu pengirim). Pemeriksaan ulang
 * sebelum kirim (kontrak inti #6): AI masih Off 'eskalasi' pada versi yang dicatat (admin belum mengambil alih), tidak ada balasan admin sejak eskalasi,
 * kill switch, jendela layanan, daftar penerima uji, dan teks pengantar lolos aturan isi. Kill switch diperiksa lagi tepat sebelum Meta dipanggil.
 */
export async function sendIntro(escId: string, o: { text: string; now?: () => Date; /** Hanya untuk uji: dipanggil setelah pesan tercatat dan SEBELUM Meta dipanggil (mensimulasikan perubahan di antara keduanya). */ beforeSend?: () => Promise<void> }): Promise<IntroOutcome> {
  const db = getDb();
  const claimed = await db.update(aiEscalations).set({ introStatus: "diproses" })
    .where(and(eq(aiEscalations.id, escId), eq(aiEscalations.introStatus, "belum"), eq(aiEscalations.routed, true), eq(aiEscalations.kind, "eskalasi"))).returning();
  const esc = claimed[0];
  if (!esc) return { status: "sudah_diproses" };
  const now = o.now?.() ?? new Date();
  try {
    const bad = (() => {
      const m = maskAllowed(o.text, { rows: [], valuesAllowed: false });
      if (!m.ok) return m.rule;
      const v = validateContentOnly(o.text, { trustedTemplate: true });
      return v.ok ? null : v.rule;
    })();
    type Plan = { stop: string } | { send: { messageId: string; to: string; conn: NonNullable<Awaited<ReturnType<typeof getConnectionRow>>>; channelId: string; key: string } };
    const plan = await db.transaction(async (tx): Promise<Plan> => {
      const [conv] = await tx.select().from(conversations).where(eq(conversations.id, esc.conversationId)).for("update");
      if (!conv) return { stop: "percakapan_tidak_ada" };
      if (conv.aiStatus !== "off" || conv.aiOffReason !== "eskalasi" || conv.aiVersion !== esc.aiVersionAfter) return { stop: "admin_lebih_dulu" };
      const [adm] = await tx.select({ id: messages.id }).from(messages).where(and(eq(messages.conversationId, conv.id), eq(messages.direction, "keluar"), sql`${messages.source} IN ('te_one','whatsapp_business_app')`, sql`${messages.receivedAt} >= ${esc.createdAt}`)).limit(1);
      if (adm) return { stop: "admin_sudah_membalas" };
      if (bad) return { stop: `teks_pengantar_tidak_sah:${bad}` };
      // ADR-0029 (G3I-06, kontrak inti #6): pengantar adalah pengiriman otomatis ke pelanggan, jadi umur pesan pemicu dinilai ULANG tepat sebelum dicatat
      // (model yang lambat tidak boleh membuat pengantar untuk pesan > 10 menit terkirim). Fail-closed bila pesan pemicu tidak dapat dibuktikan. Eskalasi
      // internal (AI Off, routing, notifikasi staf) tetap berlaku; hanya pesan ke pelanggan yang ditahan.
      const [trig] = esc.jobId
        ? await tx.select({ ts: messages.providerTs }).from(automationJobs).innerJoin(messages, eq(messages.id, automationJobs.triggerMessageId)).where(eq(automationJobs.id, esc.jobId))
        : [];
      if (!trig?.ts) return { stop: "pesan_pemicu_tidak_terbukti" };
      if (!automationEligible(trig.ts, o.now?.() ?? new Date())) return { stop: "terlalu_lama" };
      const ks = await checkAutomation({ channelId: conv.channelId, feature: "ai_reply", chatId: conv.id }, tx);
      if (ks.blocked) return { stop: `kill_switch:${ks.by}` };
      if (!evaluateWindow(conv.lastCustomerMessageAt, now).open) return { stop: "jendela_tertutup" };
      const conn = await getConnectionRow(conv.channelId);
      if (!conn) return { stop: "koneksi_belum_dikonfigurasi" };
      if (!getMetaConfig().accessToken) return { stop: "meta_belum_dikonfigurasi" };
      const [idn] = await tx.select({ v: contactIdentities.identityValue }).from(contactIdentities).where(and(eq(contactIdentities.contactId, conv.contactId), eq(contactIdentities.identityType, "wa_id")));
      if (!idn) return { stop: "tanpa_identitas_wa" };
      if (!(await recipientAllowed(tx, conn, idn.v))) return { stop: "penerima_di_luar_daftar_uji" };
      const key = `esc-${esc.id}`;
      const ins = await tx.insert(messages).values({ conversationId: conv.id, channelId: conv.channelId, direction: "keluar", source: "ai", type: "text", body: o.text, status: "diproses", idempotencyKey: key })
        .onConflictDoNothing({ target: messages.idempotencyKey }).returning({ id: messages.id });
      if (ins.length === 0) return { stop: "sudah_dikirim_sebelumnya" };
      const messageId = ins[0]!.id;
      await tx.update(aiEscalations).set({ introMessageId: messageId }).where(eq(aiEscalations.id, esc.id));
      await writeAudit(tx, { ...AI_ACTOR, action: "ai_escalation.intro_committed", objectType: "conversation", objectId: conv.id, metadata: { escalationId: esc.id, reason: esc.reason, messageId } });
      return { send: { messageId, to: idn.v, conn, channelId: conv.channelId, key } };
    });
    if ("stop" in plan) return await skipIntro(esc.id, esc.conversationId, plan.stop);
    const s = plan.send;
    await o.beforeSend?.();
    const res = await executeSend({
      messageId: s.messageId, channelId: s.channelId, conversationId: esc.conversationId, conn: s.conn, to: s.to, kind: "text", text: o.text, idempotencyKey: s.key, actor: AI_ACTOR, auditObject: "automation",
      preSend: async () => ((await checkAutomation({ channelId: s.channelId, feature: "ai_reply", chatId: esc.conversationId })).blocked ? "kill_switch" : null),
    });
    const status = res.status === "belum_pasti" ? "belum_pasti" : res.status === "gagal" ? "gagal" : "terkirim";
    await db.update(aiEscalations).set({ introStatus: status, ...(status === "gagal" ? { introSkipReason: (res.errorCategory ?? "gagal").slice(0, 120) } : {}) }).where(eq(aiEscalations.id, esc.id));
    return { status, messageId: s.messageId, reason: res.errorCategory ?? undefined };
  } catch (e) {
    // Tanpa percobaan ulang buta: pesan yang sempat tercatat ditangani rekonsiliasi; status pengantar ditandai gagal agar tidak dikirim dua kali.
    await db.update(aiEscalations).set({ introStatus: "gagal", introSkipReason: `galat:${safeErrorLabel(e)}`.slice(0, 120) }).where(and(eq(aiEscalations.id, esc.id), eq(aiEscalations.introStatus, "diproses")));
    return { status: "gagal", reason: `galat:${safeErrorLabel(e)}` };
  }
}

/**
 * D-31: pelanggan diam ≥ 24 jam setelah pesan AI TERAKHIR (tanpa balasan apa pun sesudahnya) → catat TIDAK_ADA_RESPON (P3), TANPA pesan dan TANPA mengubah
 * status AI (jendela layanan sudah tertutup; bila pelanggan kembali, AI tetap dapat menjawab). Idempoten per pesan AI terakhir.
 * Tahap 6 PR B1 (ADR-0046): pesan keluar bersumber `follow_up` (FU-1/FU-2 otomatis) TIDAK dihitung sebagai "pesan terakhir" di sini: follow-up bukan balasan manusia maupun jawaban AI dan tidak
 * mengubah kenyataan bahwa pelanggan diam sejak jawaban AI terakhir. Tanpa pengecualian ini, follow-up di T+23 jam akan menjadi pesan terakhir dan menunda/melewatkan pencatatan D-31. Tanpa pesan
 * `follow_up`, hasil kueri IDENTIK dengan Tahap 4.
 */
export async function sweepSilentConversations(now: Date = new Date(), limit = 50): Promise<{ recorded: number }> {
  if (!(await isFeatureEnabled("ai_answers"))) return { recorded: 0 };
  const db = getDb();
  const cutoff = new Date(now.getTime() - 24 * 3600_000);
  const rows = (await db.execute(sql`
    SELECT c.id AS conversation_id, c.channel_id, m.id AS message_id
    FROM conversations c
    JOIN LATERAL (SELECT id, direction, source, status, received_at FROM messages WHERE conversation_id = c.id AND NOT (direction = 'keluar' AND source = 'follow_up') ORDER BY received_at DESC, id DESC LIMIT 1) m ON true
    WHERE c.ai_status = 'aktif' AND m.direction = 'keluar' AND m.source = 'ai' AND m.status IS DISTINCT FROM 'gagal' AND m.received_at < ${cutoff}
      AND NOT EXISTS (SELECT 1 FROM ai_escalations e WHERE e.kind = 'tidak_ada_respon' AND e.trigger_message_id = m.id)
    ORDER BY m.received_at LIMIT ${limit}`)).rows as { conversation_id: string; channel_id: string; message_id: string }[];
  let recorded = 0;
  for (const r of rows) {
    const summary = buildSummary({ reason: "tidak_ada_respon", status: "TIDAK_ADA_RESPON" });
    const ins = await db.insert(aiEscalations).values({
      conversationId: r.conversation_id, channelId: r.channel_id, kind: "tidak_ada_respon", reason: "tidak_ada_respon", triggerMessageId: r.message_id, routed: false,
      summary: summary as unknown as Record<string, unknown>, introStatus: "dilewati", introSkipReason: "tanpa_pesan_d31",
    }).onConflictDoNothing().returning({ id: aiEscalations.id });
    if (ins.length === 0) continue;
    recorded++;
    await writeAudit(db, { ...AI_ACTOR, action: "ai_escalation.silent_recorded", objectType: "conversation", objectId: r.conversation_id, metadata: { escalationId: ins[0]!.id, messageId: r.message_id, status: "TIDAK_ADA_RESPON", prioritas: "P3" } });
  }
  return { recorded };
}

export type { EscalationSummary };
