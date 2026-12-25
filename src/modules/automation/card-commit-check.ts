/**
 * Pemeriksaan ulang KARTU PROGRAM di titik komit (G4I-06; ADR-0040; kontrak inti #6: setiap pengiriman otomatis memeriksa ulang kondisi terbaru tepat sebelum kirim).
 * Konteks model memuat kartu pada saat job dimulai; selama model berjalan (detik–menit) pemilik dapat mengarsipkan/menonaktifkan kartu, mengganti versi terbitnya, atau mencabutnya dari agent.
 * Jawaban yang menyebut program itu (harga, tautan, brief, persyaratan) tidak boleh terkirim. Dibaca di dalam transaksi komit dengan `FOR SHARE`: pengarsipan (`FOR UPDATE`) menunggu
 * transaksi komit selesai, jadi urutannya tegas: arsip sebelum komit ⇒ jawaban ditahan; arsip sesudah komit ⇒ pesan sudah tercatat (celah yang sama dengan pemeriksaan lain; kill switch
 * diperiksa lagi tepat sebelum panggilan Meta).
 */
import { and, eq } from "drizzle-orm";
import { programCardAgents, programCards, programCardVersions } from "@/db/schema";
import type { Executor } from "@/db/client";

/** Kartu yang dipakai sebuah jawaban: id + nomor versi terbit yang dilihat model. */
export type CardRef = { cardId: string; versionNo: number };

/** Alasan kartu TIDAK boleh lagi dipakai jawaban (null = masih sah). Alasan dicatat sebagai `kartu_tidak_aktif:<alasan>` pada job dan audit (tanpa isi chat). */
export async function cardUnavailableReason(ex: Executor, agentId: string, ref: CardRef): Promise<string | null> {
  const [c] = await ex.select({ status: programCards.status }).from(programCards).where(eq(programCards.id, ref.cardId)).for("share");
  if (!c) return "tidak_ada";
  if (c.status === "diarsipkan") return "diarsipkan";
  if (c.status !== "aktif") return "nonaktif";
  const [v] = await ex.select({ no: programCardVersions.versionNo }).from(programCardVersions).where(and(eq(programCardVersions.programCardId, ref.cardId), eq(programCardVersions.status, "terbit")));
  if (!v) return "tanpa_versi_terbit";
  if (v.no !== ref.versionNo) return "versi_berubah";
  const [opt] = await ex.select({ a: programCardAgents.agentId }).from(programCardAgents).where(and(eq(programCardAgents.programCardId, ref.cardId), eq(programCardAgents.agentId, agentId)));
  if (!opt) return "dicabut_dari_agent";
  return null;
}
