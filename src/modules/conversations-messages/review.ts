import { and, eq, isNull } from "drizzle-orm";
import { conversations } from "@/db/schema";
import type { Executor } from "@/db/client";
import { REVIEW_REASON, type ReviewReason } from "./review-reasons";

/**
 * Menandai percakapan "perlu ditinjau" karena pesan pemicu terlalu lama saat otomatisasi hendak memprosesnya (ADR-0029; D-26; G3I-06).
 * Predikat sama dengan penandaan di ingest: hanya bila AI Aktif dan belum ada tanda lain (tanda yang sudah ada TIDAK ditimpa).
 * Dipanggil dengan executor yang sama dengan pemeriksaan: di titik komit berarti di dalam transaksi (ikut commit). Tidak mengirim apa pun.
 */
export async function markMessageTooOldForReview(ex: Executor, conversationId: string): Promise<void> {
  await markConversationForReview(ex, conversationId, REVIEW_REASON.pesanTerlambat);
}

/**
 * Menandai percakapan "perlu ditinjau" dengan alasan tertentu (G4I-07; ADR-0041): hanya bila AI masih Aktif dan belum ada tanda lain (tanda yang sudah ada TIDAK ditimpa; status AI TIDAK berubah).
 * Mengembalikan true bila tanda ditulis. Tidak mengirim apa pun dan tidak membuat job.
 */
export async function markConversationForReview(ex: Executor, conversationId: string, reason: ReviewReason): Promise<boolean> {
  const r = await ex.update(conversations).set({ reviewFlag: reason })
    .where(and(eq(conversations.id, conversationId), eq(conversations.aiStatus, "aktif"), isNull(conversations.reviewFlag))).returning({ id: conversations.id });
  return r.length > 0;
}
