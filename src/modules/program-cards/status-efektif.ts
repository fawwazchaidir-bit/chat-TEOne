/**
 * Status efektif batch — DIHITUNG KODE, bukan model, bukan tampilan (D-25, D-27; AGENTS §8: validasi tanggal oleh kode).
 *
 * Batch terbuka HANYA bila: status manual = Buka  DAN  cut-off terisi  DAN  cut-off > sekarang.
 *  • Pembanding STRIK: pada detik tepat cut-off batch sudah TUTUP (cut-off adalah batas, bukan waktu terakhir yang masih boleh).
 *  • `now` adalah instan mutlak (zona Asia/Jakarta tidak mengubah perbandingan instan; zona hanya relevan saat cut-off diinput/ditampilkan, lihat `cells.ts`).
 *  • Status manual hanya MENUTUP lebih awal (Tutup/Penuh/Belum ada jadwal); tidak ada status manual yang dapat membuka batch lewat cut-off.
 *  • Gagal-tertutup: nilai tak dikenal, cut-off kosong/tidak sah, atau `now` tidak sah → TIDAK terbuka.
 */
import type { ManualStatus } from "./cells";
import { kodeSama } from "./cells";

export type StatusEfektif =
  | "terbuka"
  | "tutup"
  | "penuh"
  | "belum_ada_jadwal"
  | "cutoff_belum_diisi"
  | "cutoff_lewat"
  | "status_tidak_dikenal"
  | "waktu_tidak_valid";

export type BatchStatusInput = { manualStatus: string; cutoffAt: Date | null };

const validTime = (d: Date | null | undefined): d is Date => d instanceof Date && Number.isFinite(d.getTime());

export function statusEfektif(b: BatchStatusInput, now: Date): StatusEfektif {
  if (!validTime(now)) return "waktu_tidak_valid";
  switch (b.manualStatus as ManualStatus) {
    case "tutup": return "tutup";
    case "penuh": return "penuh";
    case "belum_ada_jadwal": return "belum_ada_jadwal";
    case "buka":
      if (!validTime(b.cutoffAt)) return "cutoff_belum_diisi";
      return b.cutoffAt.getTime() > now.getTime() ? "terbuka" : "cutoff_lewat";
    default:
      return "status_tidak_dikenal";
  }
}

export const isTerbuka = (b: BatchStatusInput, now: Date): boolean => statusEfektif(b, now) === "terbuka";

export type OfferInput = BatchStatusInput & { publishStatus: string; isSample: boolean };

/**
 * Boleh DITAWARKAN ke pelanggan/model: terbit + terbuka efektif. Baris CONTOH hanya bila `allowSample` (non-production);
 * parameter ini WAJIB dan tidak punya nilai bawaan agar pemanggil memutuskan secara sadar.
 */
export function bolehDitawarkan(b: OfferInput, now: Date, opts: { allowSample: boolean }): boolean {
  if (b.publishStatus !== "terbit") return false;
  if (b.isSample && !opts.allowSample) return false;
  return isTerbuka(b, now);
}

export type TipeProgram = "TERJADWAL" | "SESUAI_PERMINTAAN";

export type KetersediaanJadwal<T> =
  | { jenis: "tidak_berlaku" } // SESUAI PERMINTAAN (mis. HACCP dapur): tidak punya baris jadwal; kosongnya jadwal BUKAN alasan WAITLIST
  | { jenis: "ada"; batches: T[] }
  | { jenis: "waitlist"; alasan: "tidak_ada_baris_buka" };

/**
 * Keputusan ketersediaan jadwal untuk SATU kode program. Hanya baris dengan KODE yang persis sama yang dihitung (HACCP ≠ PHACCP).
 * Program SESUAI PERMINTAAN tidak pernah menghasilkan `waitlist`. Program TERJADWAL tanpa baris yang boleh ditawarkan → `waitlist` (eskalasi, bukan karangan).
 */
export function ketersediaanJadwal<T extends OfferInput & { kode: string }>(
  tipe: TipeProgram,
  kode: string,
  batches: readonly T[],
  now: Date,
  opts: { allowSample: boolean },
): KetersediaanJadwal<T> {
  if (tipe === "SESUAI_PERMINTAAN") return { jenis: "tidak_berlaku" };
  const buka = batches.filter((b) => kodeSama(b.kode, kode) && bolehDitawarkan(b, now, opts));
  return buka.length > 0 ? { jenis: "ada", batches: buka } : { jenis: "waitlist", alasan: "tidak_ada_baris_buka" };
}
