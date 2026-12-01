/**
 * Batas balasan AI per percakapan per jam (D-29; Tahap 4 butir 8). Pengaman spam/loop — BUKAN batas biaya (D-09: tidak ada batas biaya per percakapan).
 * Nilai = pengaturan organisasi (`org_settings.ai_reply_limit_per_hour`, Super Admin, teraudit; ASUMSI D-29 nilai awal 20). Dihitung dari bukti di DB
 * (pesan keluar bersumber `ai` yang tidak gagal dalam 1 jam terakhir), bukan dari memori proses. Diperiksa di titik komit pengiriman (satu transaksi, percakapan terkunci).
 */
import { and, eq, gt, ne, sql } from "drizzle-orm";
import { messages, orgSettings } from "@/db/schema";
import type { Executor } from "@/db/client";

export const REPLY_WINDOW_MS = 60 * 60 * 1000;
export type ReplyLimitState = { exceeded: boolean; count: number; limit: number };

export async function evaluateReplyLimit(ex: Executor, conversationId: string, now: Date = new Date()): Promise<ReplyLimitState> {
  const [org] = await ex.select({ limit: orgSettings.aiReplyLimitPerHour }).from(orgSettings).where(eq(orgSettings.id, 1));
  const limit = org?.limit ?? 20;
  const since = new Date(now.getTime() - REPLY_WINDOW_MS);
  const [r] = await ex.select({ n: sql<number>`count(*)::int` }).from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.direction, "keluar"), eq(messages.source, "ai"), ne(messages.status, "gagal"), gt(messages.receivedAt, since)));
  const count = r?.n ?? 0;
  return { exceeded: count >= limit, count, limit };
}
