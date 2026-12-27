/**
 * Batas pengiriman otomatis per percakapan per jam (D-29; Tahap 4 butir 8; parameter sumber ditambah Tahap 6 PR B1, ADR-0046). Pengaman spam/loop — BUKAN batas biaya (D-09: tidak ada batas biaya per percakapan).
 * Nilai = pengaturan organisasi (`org_settings.ai_reply_limit_per_hour`, Super Admin, teraudit; ASUMSI D-29 nilai awal 20). Dihitung dari bukti di DB
 * (pesan keluar dengan sumber yang diminta dan tidak gagal dalam 1 jam terakhir), bukan dari memori proses. Diperiksa di titik komit pengiriman (satu transaksi, percakapan terkunci).
 *
 * SUMBER YANG DIHITUNG bergantung pada pemanggil (`sources`), supaya jalur AI Tahap 4 TIDAK berubah perilakunya karena follow-up (R-04):
 *   • AI (`ai-reply.ts`, `jobs.ts`): bawaan `["ai"]` — HANYA balasan AI yang dihitung, persis seperti sebelum Tahap 6. Pesan `follow_up` tidak memakai jatah balasan AI, sehingga satu follow-up tidak dapat membuat
 *     jawaban AI berikutnya tereskalasi (AI Off `eskalasi`, alasan `batas_balasan_ai`) pada organisasi yang memasang batas kecil (batas boleh serendah 1).
 *   • follow-up (`follow-up/runner.ts`): `["ai", "follow_up"]` — untuk KEPUTUSAN follow-up, semua pesan otomatis (AI dan follow-up) masuk hitungan batas pengiriman otomatis (prompt Tahap 6 §9). Bila terlampaui, langkah
 *     hanya DILEWATI (`batas_kirim_otomatis`) TANPA eskalasi dan tanpa mematikan AI. Kegunaannya mencegah follow-up menambah pesan otomatis pada percakapan yang sudah mendekati batas (pengaman loop).
 */
import { and, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { messages, orgSettings } from "@/db/schema";
import type { Executor } from "@/db/client";

export const REPLY_WINDOW_MS = 60 * 60 * 1000;
export type ReplyLimitState = { exceeded: boolean; count: number; limit: number };
/** Sumber pesan keluar otomatis yang dapat dihitung (nilai `messages.source`). */
export type ReplyLimitSource = "ai" | "follow_up";

export async function evaluateReplyLimit(ex: Executor, conversationId: string, now: Date = new Date(), sources: readonly ReplyLimitSource[] = ["ai"]): Promise<ReplyLimitState> {
  const [org] = await ex.select({ limit: orgSettings.aiReplyLimitPerHour }).from(orgSettings).where(eq(orgSettings.id, 1));
  const limit = org?.limit ?? 20;
  const since = new Date(now.getTime() - REPLY_WINDOW_MS);
  const [r] = await ex.select({ n: sql<number>`count(*)::int` }).from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.direction, "keluar"), inArray(messages.source, [...sources]), ne(messages.status, "gagal"), gt(messages.receivedAt, since)));
  const count = r?.n ?? 0;
  return { exceeded: count >= limit, count, limit };
}
