/**
 * Akses baca JADWAL AKTIF (tabel `program_batches`, D-25) untuk jalur AI. Penulisan (impor, ubah, terbitkan) dibuat pada butir berikutnya.
 * Modul ini TIDAK mengimpor jalur kirim, outbox, provider AI, atau Meta (AGENTS §5): ia hanya menjawab "baris mana yang boleh ditawarkan".
 */
import { and, asc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { programBatches } from "@/db/schema";
import { formatCutoffWib, kodeSama } from "./cells";
import { bolehDitawarkan } from "./status-efektif";

export type BatchRow = typeof programBatches.$inferSelect;

/**
 * Kontrak kolom dari pemilik: urutan dan judul PERSIS `docs/tahap-4/data-j0-08/template-jadwal-aktif.csv`.
 * (Test statis membandingkan `JADWAL_COLUMNS` dengan judul pada template — perubahan format dari pemilik harus terlihat.)
 */
export const JADWAL_COLUMNS = [
  { header: "KODE", field: "kode" },
  { header: "Kode batch", field: "batchCode" },
  { header: "Program", field: "program" },
  { header: "Skema", field: "skema" },
  { header: "Kota", field: "kota" },
  { header: "Status", field: "manualStatus" },
  { header: "Cut-off", field: "cutoffAt" },
  { header: "Tanggal diklat", field: "trainingDates" },
  { header: "Durasi & jam diklat", field: "durationText" },
  { header: "Tanggal uji kompetensi", field: "examDate" },
  { header: "Lokasi uji", field: "examLocation" },
  { header: "Metode", field: "method" },
  { header: "Investasi", field: "priceText" },
  { header: "DP", field: "dpText" },
  { header: "Kuota", field: "quotaText" },
  { header: "Link pendaftaran", field: "registrationUrl" },
  { header: "Flyer", field: "flyerRef" },
  { header: "Catatan internal", field: "internalNote" },
] as const satisfies readonly { header: string; field: keyof BatchRow }[];

export const JADWAL_HEADER = JADWAL_COLUMNS.map((c) => c.header).join(",");

/** Seluruh baris sebuah KODE (semua status publikasi) — untuk layar admin. KODE dicocokkan persis (tanpa huruf besar/kecil). */
export async function listBatchesByKode(kode: string): Promise<BatchRow[]> {
  return getDb()
    .select()
    .from(programBatches)
    .where(sql`lower(${programBatches.kode}) = lower(${kode.trim()})`)
    .orderBy(asc(programBatches.cutoffAt), asc(programBatches.batchCode));
}

/**
 * Baris yang BOLEH DITAWARKAN untuk sebuah KODE pada waktu `now`: terbit + terbuka efektif (D-25/D-27).
 * Penyaringan SQL hanya mempersempit; keputusan akhir selalu `bolehDitawarkan` (satu definisi, di kode). Urut: cut-off terdekat dulu.
 */
export async function listOfferableBatches(kode: string, now: Date, opts: { allowSample: boolean }): Promise<BatchRow[]> {
  const rows = await getDb()
    .select()
    .from(programBatches)
    .where(and(sql`lower(${programBatches.kode}) = lower(${kode.trim()})`, eq(programBatches.publishStatus, "terbit"), eq(programBatches.manualStatus, "buka")))
    .orderBy(asc(programBatches.cutoffAt), asc(programBatches.batchCode));
  return rows.filter((r) => bolehDitawarkan(r, now, opts));
}

/**
 * Kode batch sebuah KODE program yang TIDAK boleh ditawarkan pada `now` (P104-1): baris tutup/penuh/belum ada jadwal, cut-off lewat atau kosong, belum terbit/diarsipkan, atau baris CONTOH di production.
 * Kode batch yang SAMA dengan milik baris yang boleh ditawarkan (skema/kota lain pada batch yang sama) tidak dihitung: sebutannya tidak dapat dibuktikan salah. Kode kosong dilewati. Murni (tanpa DB).
 */
export function closedBatchCodes(rows: readonly BatchRow[], kode: string, now: Date, opts: { allowSample: boolean }): string[] {
  const same = rows.filter((r) => kodeSama(r.kode, kode));
  const open = new Set(same.filter((r) => bolehDitawarkan(r, now, opts)).map((r) => r.batchCode.trim().toLowerCase()));
  const out: string[] = [];
  for (const r of same) {
    const c = r.batchCode.trim();
    if (c && !open.has(c.toLowerCase()) && !bolehDitawarkan(r, now, opts) && !out.some((x) => kodeSama(x, c))) out.push(c);
  }
  return out;
}

/**
 * Bentuk baris yang boleh dilihat model. TIDAK memuat catatan internal, referensi flyer, ID, metadata publikasi (C16: teks internal tidak boleh bocor), maupun KUOTA
 * (audit A-2: tidak ada template brief yang memakainya dan Agent Spec melarang menyebut "kuota terbatas"; minimisasi data, AGENTS §8).
 */
export type BatchUntukModel = {
  kode: string; kodeBatch: string; program: string; skema: string; kota: string; cutoffWib: string | null;
  tanggalDiklat: string | null; durasi: string | null; tanggalUji: string | null; lokasiUji: string | null; metode: string | null;
  investasi: string | null; dp: string | null; linkPendaftaran: string | null;
};

export function proyeksiUntukModel(r: BatchRow): BatchUntukModel {
  return {
    kode: r.kode, kodeBatch: r.batchCode, program: r.program, skema: r.skema, kota: r.kota,
    cutoffWib: r.cutoffAt ? formatCutoffWib(r.cutoffAt) : null,
    tanggalDiklat: r.trainingDates, durasi: r.durationText, tanggalUji: r.examDate, lokasiUji: r.examLocation, metode: r.method,
    investasi: r.priceText, dp: r.dpText, linkPendaftaran: r.registrationUrl,
  };
}

/**
 * Versi MURNI dari `listOfferableBatches` atas baris yang SUDAH ada di memori (bukan dari DB): KODE persis + `bolehDitawarkan` (satu definisi, di kode). Dipakai harness set uji
 * (butir 14) untuk paket jadwal FIKTIF dari lembar uji, tanpa menulis apa pun ke `program_batches`. Urut: cut-off terdekat, lalu kode batch.
 */
export function selectOfferable(rows: readonly BatchRow[], kode: string, now: Date, opts: { allowSample: boolean }): BatchRow[] {
  return rows
    .filter((r) => kodeSama(r.kode, kode) && bolehDitawarkan(r, now, opts))
    .sort((a, b) => (a.cutoffAt?.getTime() ?? 0) - (b.cutoffAt?.getTime() ?? 0) || (a.batchCode < b.batchCode ? -1 : a.batchCode > b.batchCode ? 1 : 0));
}
