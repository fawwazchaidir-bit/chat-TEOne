/**
 * Pemeriksaan ulang KARTU PROGRAM di titik komit (G4I-06; ADR-0040; kontrak inti #6: setiap pengiriman otomatis memeriksa ulang kondisi terbaru tepat sebelum kirim).
 * Konteks model memuat kartu pada saat job dimulai; selama model berjalan (detik–menit) pemilik dapat mengarsipkan/menonaktifkan kartu, mengganti versi terbitnya, atau mencabutnya dari agent.
 * Jawaban yang menyebut program itu (harga, tautan, brief, persyaratan) tidak boleh terkirim. Dibaca di dalam transaksi komit dengan `FOR SHARE`: pengarsipan (`FOR UPDATE`) menunggu
 * transaksi komit selesai, jadi urutannya tegas: arsip sebelum komit ⇒ jawaban ditahan; arsip sesudah komit ⇒ pesan sudah tercatat (celah yang sama dengan pemeriksaan lain; kill switch
 * diperiksa lagi tepat sebelum panggilan Meta).
 */
import { and, eq, sql } from "drizzle-orm";
import { programBatches, programCardAgents, programCards, programCardVersions } from "@/db/schema";
import type { Executor } from "@/db/client";
import { bolehDitawarkan, kodeSama } from "@/modules/program-cards";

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

/**
 * Program/kode_batch/skema yang dinyatakan model pada jawaban yang menyatakan pendaftaran masih dibuka (G4R-02; D-55; ADR-0044 §4).
 * `disebut` (P104-1; ADR-0044 §10): kode batch yang BOLEH ditawarkan saat keputusan dan disebut pada kalimat berpernyataan buka di teks model (juga bila `kodeBatch` kosong); masing-masing harus masih terbuka di titik komit.
 */
export type OpenClaimRef = { kode: string; kodeBatch: string | null; skema: string | null; disebut?: readonly string[] };

/**
 * Status buka DIHITUNG ULANG di titik komit (G4R-02; D-55; ADR-0044 §4.3) untuk jawaban yang menyatakan pendaftaran masih dibuka: harus masih ada baris yang boleh ditawarkan (terbit, Buka, cut-off > `now`,
 * waktu server; `bolehDitawarkan` = satu definisi dengan jalur keputusan) untuk KODE + kode_batch + skema yang dinyatakan model. Dibaca di dalam transaksi komit dengan `FOR SHARE` (pola sama dengan kartu):
 * penutupan baris yang terjadi sebelum komit ⇒ jawaban ditahan. Null = masih terbuka; selain itu alasan singkat (tanpa isi chat).
 */
export async function registrationClosedReason(ex: Executor, ref: OpenClaimRef, now: Date, opts: { allowSample: boolean }): Promise<string | null> {
  const rows = await ex.select().from(programBatches)
    .where(sql`lower(${programBatches.kode}) = lower(${ref.kode.trim()})`)
    .for("share");
  const offerable = rows.filter((b) => kodeSama(b.kode, ref.kode) && bolehDitawarkan(b, now, opts));
  const open = offerable
    .filter((b) => !ref.kodeBatch || kodeSama(b.batchCode, ref.kodeBatch))
    .filter((b) => !ref.skema || (b.skema ?? "").trim().toLowerCase() === ref.skema.trim().toLowerCase());
  if (open.length === 0) return "tidak_ada_jadwal_terbuka";
  // P104-1: batch yang DISEBUT teks harus masih terbuka sendiri; terbukanya batch lain program yang sama tidak membenarkan "batch B-1 masih dibuka".
  return (ref.disebut ?? []).some((c) => !offerable.some((b) => kodeSama(b.batchCode, c))) ? "batch_disebut_tidak_terbuka" : null;
}
