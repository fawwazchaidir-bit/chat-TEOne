/**
 * Modul otomatisasi (Tahap 3): subscriber event pelanggan → job SIMULASI → pipeline kirim ber-guard. Tidak ada AI nyata di sini.
 * Mengimpor modul ini MENDAFTARKAN subscriber (sekali per proses). Subscriber idempoten: UNIQUE(kind, trigger_message_id).
 */
import { eq } from "drizzle-orm";
import { conversations, messages } from "@/db/schema";
import { getDb } from "@/db/client";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { evaluateEligibility, markMessageTooOldForReview, onCustomerMessage, type CustomerMessageEvent } from "@/modules/conversations-messages";
import { createAiReplyJob } from "./ai-reply";
import { createSimJob, runAutomationJob } from "./jobs";

export { evaluateReplyLimit, REPLY_WINDOW_MS, type ReplyLimitState } from "./reply-limit";
export { createSimJob, runAutomationJob, runDueAutomationJobs, SIM_TEXT } from "./jobs";
export { notifyTeamOfEscalation, type NotifyOutcome } from "./escalation-notify";
export { escalateFromJob, sendIntro, sweepSilentConversations } from "./escalation";
export type { EscalateInput, EscalateResult, IntroOutcome } from "./escalation";
export { NOT_GIVEN, buildSummary, formatSummaryLine, type EscalationSummary } from "./escalation-summary";
export { CHECKS as AI_REPLY_CHECKS, MAX_SUPERSEDED_BEFORE_REVIEW, createAiReplyJob, type AiReplyDeps } from "./ai-reply";
export { classifyInbound, lampiranLabel, type InboundKind } from "./inbound-kind";
export { parseModelOutput, validateAnswerText, MAX_ANSWER_CHARS, type ModelDecision } from "./ai-output";

/** Menangani satu pesan pelanggan yang layak-waktu: membuat job simulasi bila AI Aktif dan pesan SETELAH batas aktivasi. */
export async function handleCustomerMessage(e: CustomerMessageEvent): Promise<void> {
  // Jawaban AI (Tahap 4 butir 10): hanya bila flag `ai_answers` menyala DAN channel memiliki agent aktif; job simulasi tidak dibuat untuk pesan yang sama.
  if (await isFeatureEnabled("ai_answers")) {
    const r = await createAiReplyJob(e.conversationId, e.messageId);
    if (r.jobId) { await runAutomationJob(r.jobId); return; } // bila ada jeda, job diambil worker saat jatuh tempo
    if (r.reason === "sudah_ada" || r.reason === "reaksi_atau_stiker" || r.reason === "teks_kosong") return; // D-51: reaksi/stiker/teks kosong tidak memicu apa pun (juga bukan job simulasi)
  }
  if (!(await isFeatureEnabled("ai_simulation"))) return;
  const db = getDb();
  const [c] = await db.select().from(conversations).where(eq(conversations.id, e.conversationId));
  const [m] = await db.select().from(messages).where(eq(messages.id, e.messageId));
  if (!c || !m) return;
  const el = evaluateEligibility({ aiStatus: c.aiStatus, aiBoundaryAt: c.aiBoundaryAt, message: { source: m.source, direction: m.direction, isHistory: m.isHistory, providerTs: m.providerTs }, now: new Date() });
  if (!el.eligible) {
    if (el.reason === "terlalu_lama") await markMessageTooOldForReview(db, c.id); // ADR-0029: outbox tertunda → tidak diproses, ditandai tinjau
    return; // AI Off · history · sebelum batas · waktu tak terbukti · terlalu lama → TIDAK diproses
  }
  const jobId = await createSimJob({ id: c.id, channelId: c.channelId, aiVersion: c.aiVersion }, m.id);
  if (jobId) await runAutomationJob(jobId); // bila ada jeda, job diambil worker saat jatuh tempo
}

const KEY = Symbol.for("teone.automation.registered");
const g = globalThis as unknown as Record<symbol, boolean>;
if (!g[KEY]) {
  g[KEY] = true;
  onCustomerMessage(handleCustomerMessage);
}
