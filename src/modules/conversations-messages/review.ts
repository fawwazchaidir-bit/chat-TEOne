import { and, eq, isNull } from "drizzle-orm";
import { conversations } from "@/db/schema";
import type { Executor } from "@/db/client";
import { REVIEW_REASON } from "./review-reasons";

/**
 * Menandai percakapan "perlu ditinjau" karena pesan pemicu terlalu lama saat otomatisasi hendak memprosesnya (ADR-0029; D-26; G3I-06).
 * Predikat sama dengan penandaan di ingest: hanya bila AI Aktif dan belum ada tanda lain (tanda yang sudah ada TIDAK ditimpa).
 * Dipanggil dengan executor yang sama dengan pemeriksaan: di titik komit berarti di dalam transaksi (ikut commit). Tidak mengirim apa pun.
 */
export async function markMessageTooOldForReview(ex: Executor, conversationId: string): Promise<void> {
  await ex.update(conversations).set({ reviewFlag: REVIEW_REASON.pesanTerlambat })
    .where(and(eq(conversations.id, conversationId), eq(conversations.aiStatus, "aktif"), isNull(conversations.reviewFlag)));
}
