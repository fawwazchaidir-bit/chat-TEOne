/**
 * Jendela percakapan berurutan LOGIS dan rentetan pesan pelanggan yang menunggu jawaban (G4I-01/G4I-02; ADR-0038). Hanya MEMBACA.
 *
 * Mengapa "logis": balasan AI dicatat SESUDAH model selesai, sehingga `received_at`-nya bisa lebih baru daripada pesan pelanggan yang masuk saat model berjalan.
 * Urutan menurut `received_at` lalu menempatkan balasan itu SETELAH pesan yang tidak pernah dilihatnya, dan pesan tersebut tampak "sudah dijawab" bagi model berikutnya.
 * Setiap balasan AI menyimpan `coverageMessageId` (pesan pelanggan terakhir yang ada di konteksnya; ditulis di titik komit); balasan ditempatkan tepat sesudah pesan itu.
 * Balasan tanpa catatan cakupan (data lama, pengantar eskalasi, teks gerbang lama) memakai `received_at` seperti sebelumnya.
 */
import { sql } from "drizzle-orm";
import type { Executor } from "@/db/client";
import { evaluateEligibility } from "@/modules/conversations-messages";
import { classifyInbound, lampiranLabel } from "./inbound-kind";

export type WindowRow = { id: string; direction: "masuk" | "keluar"; source: string; type: string; rawType: string | null; body: string | null; providerTs: Date | null; isHistory: boolean };

const UUID_RE = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";

/** Pesan terakhir percakapan (bukan gagal) dalam urutan logis, terlama → terbaru. `textOnly` = hanya teks berisi (bahan konteks model). */
export async function loadLogicalWindow(ex: Executor, conversationId: string, o: { limit: number; textOnly?: boolean; /** true = lewati pesan history (masuk maupun keluar): dipakai penentuan rentetan yang menunggu jawaban, karena baris history memakai waktu SINKRONISASI dan tidak pernah menutup atau menggeser rentetan (kontrak inti #3). */ excludeHistory?: boolean }): Promise<WindowRow[]> {
  const textOnly = o.textOnly ? sql`AND m.type = 'text' AND COALESCE(m.body, '') <> ''` : sql``; // prasaring; teks yang hanya berisi spasi putih dibuang di TS (paritas dengan `classifyInbound`)
  const noHistory = o.excludeHistory ? sql`AND m.is_history = false` : sql``;
  const res = await ex.execute(sql`
    SELECT m.id, m.direction, m.source, m.type, m.raw_type, m.body, m.provider_ts, m.is_history
    FROM messages m
    LEFT JOIN automation_jobs j ON j.outbound_message_id = m.id AND m.direction = 'keluar' AND m.source = 'ai'
    LEFT JOIN messages cov ON cov.id = (CASE WHEN j.payload ->> 'coverageMessageId' ~ ${UUID_RE} THEN (j.payload ->> 'coverageMessageId')::uuid END) AND cov.received_at < m.received_at
    WHERE m.conversation_id = ${conversationId} AND m.status IS DISTINCT FROM 'gagal' ${textOnly} ${noHistory}
    ORDER BY COALESCE(cov.received_at, m.received_at) DESC, (m.direction = 'keluar') DESC, m.received_at DESC, m.id DESC
    LIMIT ${o.limit}`);
  const rows = res.rows as { id: string; direction: "masuk" | "keluar"; source: string; type: string; raw_type: string | null; body: string | null; provider_ts: Date | string | null; is_history: boolean }[];
  return rows.reverse().filter((r) => !o.textOnly || (r.body ?? "").trim().length > 0).map((r) => ({ id: r.id, direction: r.direction, source: r.source, type: r.type, rawType: r.raw_type, body: r.body, providerTs: r.provider_ts ? new Date(r.provider_ts) : null, isHistory: r.is_history }));
}

export type PendingBurst = {
  /** Pesan pelanggan layak yang belum dijawab dan dapat dijawab (rentetan beruntun sampai pesan keluar terakhir; reaksi/stiker dilewati). */
  messageIds: string[];
  /** Subset yang berupa lampiran dan layak diproses otomatisasi (setelah batas aktivasi, umur ≤ batas, waktu terbukti). */
  lampiran: { id: string; label: string }[];
};

/**
 * Rentetan pesan pelanggan yang menunggu jawaban pada urutan logis. Dihitung ulang dari database setiap kali (tanpa status tersimpan): satu sumber untuk
 * aturan lampiran D-51 ("bila pesan beruntun memuat media sebagai pemicu, aturan media yang berlaku").
 */
export async function loadPendingBurst(ex: Executor, conv: { id: string; aiStatus: string; aiBoundaryAt: Date | null }, now: Date): Promise<PendingBurst> {
  const win = await loadLogicalWindow(ex, conv.id, { limit: 40, excludeHistory: true });
  const run: WindowRow[] = [];
  for (let i = win.length - 1; i >= 0; i--) {
    const r = win[i]!;
    if (r.direction !== "masuk") break;
    run.push(r);
  }
  const messageIds: string[] = [];
  const lampiran: { id: string; label: string }[] = [];
  for (const r of run.reverse()) {
    if (r.source !== "pelanggan" || r.isHistory) continue;
    const kind = classifyInbound(r);
    if (kind === "abaikan") continue;
    messageIds.push(r.id);
    if (kind !== "lampiran") continue;
    const el = evaluateEligibility({ aiStatus: conv.aiStatus, aiBoundaryAt: conv.aiBoundaryAt, message: { source: r.source, direction: r.direction, isHistory: r.isHistory, providerTs: r.providerTs }, now });
    if (el.eligible) lampiran.push({ id: r.id, label: lampiranLabel(r) });
  }
  return { messageIds, lampiran };
}
