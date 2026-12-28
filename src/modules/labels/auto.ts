/**
 * Pemrosesan label otomatis (ADR-0013). Berlangganan event "pesan pelanggan baru" (outbox durable) dan HANYA menulis label.
 *
 * Jaminan struktural (diuji; CCP 5.1/5.2):
 *  • Modul ini TIDAK mengimpor jalur kirim, status AI, outbox, atau automation, dan tidak menulis `messages`, `automation_jobs`, maupun kolom AI percakapan:
 *    pemrosesan label tidak pernah mengirim pesan, menyalakan AI, atau membuat follow-up.
 *  • Event hanya berasal dari pesan pelanggan LANGSUNG yang waktunya terbukti (history/echo/pesan keluar tidak pernah dipancarkan — kontrak inti #3); handler MEMERIKSA ULANG
 *    barisnya (arah, sumber, bukan history) sebagai pertahanan berlapis.
 *  • Idempoten: satu baris `label_auto_runs` per pesan (UNIQUE) → event/webhook ganda tidak memproses ulang. Tanpa backfill: aturan hanya menilai pesan yang DITERIMA SETELAH aktivasi.
 *  • Percakapan DIKUNCI selama evaluasi+penulisan: serial dengan penambahan/penghapusan label manual. Label yang dihapus admin tidak dipasang kembali oleh pesan yang sudah ada
 *    sebelum penghapusan; pesan BARU setelah penghapusan tetap dievaluasi.
 *  • Aturan, agent, dan channel dibaca ULANG di dalam transaksi tepat sebelum label diterapkan (aturan yang sudah nonaktif tidak diterapkan dari job lama).
 */
import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { aiChannelAgents, channels, conversationLabelEvents, conversationLabels, conversations, labelAutoRuns, labelRules, labels, messages } from "@/db/schema";
import { getDb, type Executor } from "@/db/client";
import { forbidden, notFound } from "@/lib/errors";
import { safeErrorLabel } from "@/lib/safe-error";
import { auditFor, writeAudit } from "@/modules/audit";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { conversationAccessSql, onCustomerMessage, type CustomerMessageEvent } from "@/modules/conversations-messages";
import type { Ctx } from "@/modules/shared/context";
import { LABELS_FLAG, needLabels } from "./service";
import { evaluatePhrases } from "./text";

export type RunStatus = "menunggu" | "diterapkan" | "tidak_cocok" | "perlu_ditinjau" | "dilewati_ai_off" | "gagal";
export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  menunggu: "Menunggu proses", diterapkan: "Diterapkan", tidak_cocok: "Tidak ada aturan yang cocok", perlu_ditinjau: "Perlu ditinjau", dilewati_ai_off: "Dilewati (AI Off)", gagal: "Gagal diproses",
};
type Outcome = { ruleId: string; ruleName: string; version: number; labelId: string; result: "diterapkan" | "sudah_ada" | "tidak_cocok" | "dilewati" | "perlu_ditinjau"; reason: string };
const AUTO_ACTOR = "sistem:label-otomatis";
const MAX_ATTEMPTS = 5;

/**
 * P108-4 (audit PR #108; ADR-0047 §3b; ADR-0013): pesan yang berasal dari penekanan TOMBOL (`raw_type` `button`/`interactive`, `type` `unsupported`) kini menyimpan teks tombolnya di `body`
 * supaya permintaan berhenti dapat dikenali. Aturan label TIDAK ikut berubah: pesan tombol tetap diperlakukan sebagai "pesan tanpa teks" (perilaku Tahap 5 sebelum perbaikan itu), jadi teks tombol
 * tidak memasang label apa pun secara tak terduga. Mengizinkannya kelak adalah keputusan produk pemilik, bukan efek samping perbaikan opt-out.
 */
const QUICK_REPLY_RAW_TYPES: readonly string[] = ["button", "interactive"];
const isQuickReplyMessage = (m: Pick<typeof messages.$inferSelect, "type" | "rawType">) => m.type === "unsupported" && QUICK_REPLY_RAW_TYPES.includes((m.rawType ?? "").toLowerCase());

/** Subscriber event pesan pelanggan baru. Fitur mati ⇒ TIDAK mencatat apa pun (tidak ada backfill saat fitur dinyalakan kemudian). */
export async function handleCustomerMessageForLabels(e: CustomerMessageEvent): Promise<void> {
  if (!(await isFeatureEnabled(LABELS_FLAG))) return;
  const db = getDb();
  const [m] = await db.select({ id: messages.id, conversationId: messages.conversationId, channelId: messages.channelId, direction: messages.direction, source: messages.source, isHistory: messages.isHistory }).from(messages).where(eq(messages.id, e.messageId));
  if (!m || m.conversationId !== e.conversationId || m.direction !== "masuk" || m.source !== "pelanggan" || m.isHistory) return; // bukan pesan pelanggan baru: tidak dievaluasi
  const [run] = await db.insert(labelAutoRuns).values({ messageId: m.id, conversationId: m.conversationId, channelId: m.channelId }).onConflictDoNothing({ target: labelAutoRuns.messageId }).returning({ id: labelAutoRuns.id });
  if (!run) return; // event ganda: sudah dicatat/diproses
  await processRun(run.id);
}

type Tx = Executor;

async function evaluateAndApply(tx: Tx, runId: string, conv: typeof conversations.$inferSelect, m: typeof messages.$inferSelect) {
  const outcomes: Outcome[] = [];
  if (m.conversationId !== conv.id || m.direction !== "masuk" || m.source !== "pelanggan" || m.isHistory) {
    return { status: "tidak_cocok" as RunStatus, reason: "bukan_pesan_pelanggan_baru", outcomes };
  }
  // Baca ULANG aturan aktif untuk channel ini (aturan yang dinonaktifkan/diubah sesudah event dibuat tercermin di sini).
  const rules = await tx.select({ rule: labelRules, labelName: labels.name, labelStatus: labels.status }).from(labelRules).innerJoin(labels, eq(labels.id, labelRules.labelId))
    .where(and(eq(labelRules.status, "aktif"), or(isNull(labelRules.channelId), eq(labelRules.channelId, conv.channelId)))).orderBy(asc(labelRules.createdAt), asc(labelRules.id));
  const [placement] = await tx.select({ agentId: aiChannelAgents.agentId }).from(aiChannelAgents).where(and(eq(aiChannelAgents.channelId, conv.channelId), isNull(aiChannelAgents.endedAt)));
  if (rules.length === 0) return { status: "tidak_cocok" as RunStatus, reason: "tidak_ada_aturan_aktif", outcomes };

  for (const { rule, labelName, labelStatus } of rules) {
    const base = { ruleId: rule.id, ruleName: rule.name, version: rule.version, labelId: rule.labelId };
    if (!rule.activatedAt || m.receivedAt.getTime() < rule.activatedAt.getTime()) { outcomes.push({ ...base, result: "dilewati", reason: "sebelum_aktivasi" }); continue; }
    if (rule.agentId && rule.agentId !== placement?.agentId) { outcomes.push({ ...base, result: "dilewati", reason: "agent_tidak_sama" }); continue; }
    if (conv.aiStatus === "off" && !rule.runWhenAiOff) { outcomes.push({ ...base, result: "dilewati", reason: "ai_off" }); continue; }
    if (labelStatus === "arsip") { outcomes.push({ ...base, result: "perlu_ditinjau", reason: "label_diarsipkan" }); continue; }
    const ev = evaluatePhrases(isQuickReplyMessage(m) ? null : m.body, { phrases: rule.phrases, mode: rule.matchMode as "any" | "all" });
    if (!ev.matched) { outcomes.push({ ...base, result: "tidak_cocok", reason: ev.reason }); continue; }
    const [cur] = await tx.select().from(conversationLabels).where(and(eq(conversationLabels.conversationId, conv.id), eq(conversationLabels.labelId, rule.labelId))).for("update");
    if (cur?.state === "aktif") { outcomes.push({ ...base, result: "sudah_ada", reason: "sudah_ada" }); continue; }
    // Label dihapus admin SETELAH pesan ini diterima ⇒ jangan dipasang kembali oleh pesan lama. Pesan yang diterima SETELAH penghapusan tetap boleh.
    if (cur?.state === "dihapus" && cur.removedAt && cur.removedAt.getTime() >= m.receivedAt.getTime()) { outcomes.push({ ...base, result: "dilewati", reason: "dihapus_admin" }); continue; }
    const now = new Date();
    await tx.insert(conversationLabels).values({ conversationId: conv.id, labelId: rule.labelId, channelId: conv.channelId, state: "aktif", origin: "otomatis", appliedBy: null, appliedAt: now, ruleId: rule.id, ruleVersion: rule.version, triggerMessageId: m.id })
      .onConflictDoUpdate({ target: [conversationLabels.conversationId, conversationLabels.labelId], set: { state: "aktif", origin: "otomatis", appliedBy: null, appliedAt: now, ruleId: rule.id, ruleVersion: rule.version, triggerMessageId: m.id, removedBy: null, removedAt: null, updatedAt: now } });
    await tx.insert(conversationLabelEvents).values({ conversationId: conv.id, labelId: rule.labelId, channelId: conv.channelId, action: "tambah", origin: "otomatis", actorId: null, actorLabel: AUTO_ACTOR, ruleId: rule.id, ruleVersion: rule.version, triggerMessageId: m.id });
    await writeAudit(tx, { actorLabel: AUTO_ACTOR, action: "conversation.label_added", objectType: "conversation", objectId: conv.id, metadata: { labelId: rule.labelId, label: labelName, channelId: conv.channelId, origin: "otomatis", ruleId: rule.id, ruleVersion: rule.version, runId, messageId: m.id } });
    outcomes.push({ ...base, result: "diterapkan", reason: "diterapkan" });
  }

  const count = (r: Outcome["result"]) => outcomes.filter((o) => o.result === r).length;
  if (count("diterapkan") > 0) return { status: "diterapkan" as RunStatus, reason: "diterapkan", outcomes };
  if (count("sudah_ada") > 0) return { status: "diterapkan" as RunStatus, reason: "sudah_ada", outcomes };
  if (count("perlu_ditinjau") > 0) return { status: "perlu_ditinjau" as RunStatus, reason: "label_diarsipkan", outcomes };
  if (outcomes.some((o) => o.reason === "ai_off")) return { status: "dilewati_ai_off" as RunStatus, reason: "ai_off", outcomes };
  if (outcomes.some((o) => o.reason === "dihapus_admin")) return { status: "tidak_cocok" as RunStatus, reason: "dihapus_admin", outcomes };
  return { status: "tidak_cocok" as RunStatus, reason: "tidak_ada_aturan_cocok", outcomes };
}

/** Memproses satu baris hasil. Seluruh evaluasi + penulisan + status akhir dalam SATU transaksi; galat ⇒ rollback lalu status `gagal` dicatat terpisah (bisa diproses ulang). */
export async function processRun(runId: string): Promise<{ status: RunStatus; reason: string }> {
  const db = getDb();
  try {
    return await db.transaction(async (tx) => {
      const [run] = await tx.select().from(labelAutoRuns).where(eq(labelAutoRuns.id, runId)).for("update");
      if (!run) return { status: "gagal" as RunStatus, reason: "run_tidak_ada" };
      // Kunci percakapan (urutan kunci: percakapan → label): serial dengan label manual dan pemrosesan lain pada chat yang sama.
      const [conv] = await tx.select().from(conversations).where(eq(conversations.id, run.conversationId)).for("update");
      const [m] = await tx.select().from(messages).where(eq(messages.id, run.messageId));
      if (!conv || !m) {
        await tx.update(labelAutoRuns).set({ status: "gagal", reason: "data_tidak_ada", attempts: sql`${labelAutoRuns.attempts} + 1`, processedAt: new Date(), updatedAt: new Date() }).where(eq(labelAutoRuns.id, runId));
        return { status: "gagal" as RunStatus, reason: "data_tidak_ada" };
      }
      const res = await evaluateAndApply(tx, runId, conv, m);
      await tx.update(labelAutoRuns).set({ status: res.status, reason: res.reason, outcome: res.outcomes, attempts: sql`${labelAutoRuns.attempts} + 1`, processedAt: new Date(), updatedAt: new Date() }).where(eq(labelAutoRuns.id, runId));
      return { status: res.status, reason: res.reason };
    });
  } catch (e) {
    const reason = `galat:${safeErrorLabel(e)}`;
    await db.update(labelAutoRuns).set({ status: "gagal", reason, attempts: sql`${labelAutoRuns.attempts} + 1`, updatedAt: new Date() }).where(eq(labelAutoRuns.id, runId));
    return { status: "gagal", reason };
  }
}

/** Pemulihan (dijalankan worker): hasil yang tertahan `menunggu` (proses mati setelah dicatat) diproses ulang. Fitur mati ⇒ tidak melakukan apa pun. */
export async function runPendingLabelRuns(limit = 20): Promise<{ ran: number }> {
  if (!(await isFeatureEnabled(LABELS_FLAG))) return { ran: 0 };
  const due = await getDb().select({ id: labelAutoRuns.id }).from(labelAutoRuns)
    .where(and(eq(labelAutoRuns.status, "menunggu"), lt(labelAutoRuns.createdAt, sql`now() - interval '2 minutes'`), lt(labelAutoRuns.attempts, MAX_ATTEMPTS))).orderBy(asc(labelAutoRuns.createdAt)).limit(limit);
  for (const d of due) await processRun(d.id);
  return { ran: due.length };
}

/** Memproses ulang hasil (pengguna berizin `labelrule.manage` pada channelnya). Tetap tunduk pada semua pengaman: tanpa backfill, tidak memasang kembali yang dihapus admin, tidak mengirim/AI/follow-up. */
export async function reprocessRun(ctx: Ctx, runId: string) {
  await needLabels();
  const db = getDb();
  if (!/^[0-9a-f-]{36}$/i.test(runId)) throw notFound("Hasil pemrosesan tidak ditemukan.");
  const [run] = await db.select().from(labelAutoRuns).where(eq(labelAutoRuns.id, runId));
  if (!run || !ctx.perms.can("labelrule.view", run.channelId)) throw notFound("Hasil pemrosesan tidak ditemukan.");
  if (!ctx.perms.can("labelrule.manage", run.channelId)) throw forbidden();
  const out = await processRun(runId);
  await writeAudit(db, { ...auditFor(ctx), action: "label_run.reprocessed", objectType: "label_auto_run", objectId: runId, metadata: { channelId: run.channelId, conversationId: run.conversationId, status: out.status, reason: out.reason } });
  return out;
}

/** Daftar hasil pemrosesan (status, alasan, aturan+versi per hasil). TANPA isi pesan. Hanya channel dengan `labelrule.view`; tautan chat hanya bila chat itu boleh dilihat. */
export async function listRuns(ctx: Ctx, o: { status?: string; limit?: number; beforeCreatedAt?: string } = {}) {
  await needLabels();
  if (!ctx.perms.canAny("labelrule.view")) throw forbidden();
  const db = getDb();
  const chans = (await db.select({ id: channels.id }).from(channels)).map((c) => c.id).filter((id) => ctx.perms.can("labelrule.view", id));
  if (!chans.length) return { items: [], statuses: RUN_STATUS_LABEL };
  const limit = Math.min(Math.max(o.limit ?? 50, 1), 200);
  const access = await conversationAccessSql(ctx, "view");
  const status = o.status && o.status in RUN_STATUS_LABEL ? o.status : null;
  const before = o.beforeCreatedAt && !Number.isNaN(new Date(o.beforeCreatedAt).getTime()) ? new Date(o.beforeCreatedAt) : null;
  const rows = (await db.execute(sql`
    SELECT r.id, r.status, r.reason, r.outcome, r.attempts, r.created_at, r.processed_at, r.channel_id, ch.name AS channel_name,
      (SELECT conversations.id FROM conversations WHERE conversations.id = r.conversation_id AND ${access}) AS accessible_conversation_id
    FROM label_auto_runs r JOIN channels ch ON ch.id = r.channel_id
    WHERE r.channel_id IN (${sql.join(chans.map((c) => sql`${c}::uuid`), sql`, `)}) ${status ? sql`AND r.status = ${status}` : sql``} ${before ? sql`AND r.created_at < ${before}` : sql``}
    ORDER BY r.created_at DESC LIMIT ${limit}`)).rows as { id: string; status: RunStatus; reason: string | null; outcome: Outcome[]; attempts: number; created_at: string; processed_at: string | null; channel_id: string; channel_name: string; accessible_conversation_id: string | null }[];
  return {
    statuses: RUN_STATUS_LABEL,
    items: rows.map((r) => ({
      id: r.id, status: r.status, statusLabel: RUN_STATUS_LABEL[r.status], reason: r.reason, attempts: r.attempts, channelId: r.channel_id, channelName: r.channel_name,
      conversationId: r.accessible_conversation_id, outcome: (r.outcome ?? []).map((x) => ({ ruleId: x.ruleId, ruleName: x.ruleName, version: x.version, result: x.result, reason: x.reason })),
      at: new Date(r.created_at).toISOString(), processedAt: r.processed_at ? new Date(r.processed_at).toISOString() : null,
      canReprocess: ctx.perms.can("labelrule.manage", r.channel_id),
    })),
  };
}

// Pendaftaran subscriber (sekali per proses). Mengimpor modul ini MENDAFTARKAN; outbox mengimpornya secara dinamis di setiap proses pengirim.
const KEY = Symbol.for("teone.labels.registered");
const g = globalThis as unknown as Record<symbol, boolean>;
if (!g[KEY]) {
  g[KEY] = true;
  onCustomerMessage(handleCustomerMessageForLabels);
}
