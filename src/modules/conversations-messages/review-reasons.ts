/**
 * Alasan percakapan ditandai "perlu ditinjau" (`conversations.review_flag`). Nilai disimpan sebagai teks; tidak ada CHECK di database
 * (kolom tahap 3), sehingga daftar ini adalah satu-satunya definisi. Tanda hanya dihapus oleh manusia (tombol tinjauan) atau saat AI diambil alih/diaktifkan kembali.
 */
export const REVIEW_REASON = {
  /** Waktu pesan tidak dapat dibuktikan saat AI Aktif (kontrak inti #4; Tahap 3 §9). */
  urutanTidakPasti: "urutan_tidak_pasti",
  /** D-26: waktu terbukti, tetapi pesan sudah berumur lebih dari 10 menit (`AUTOMATION_MAX_AGE_MS`) — terlambat tiba (ingest) ATAU tertahan di sistem (outbox/job/titik komit; ADR-0029). Satu kode, dua sebab: pembedaan sebab belum dibuat. */
  pesanTerlambat: "pesan_terlambat",
  /** G4I-01 (ADR-0038): jawaban AI digantikan pesan yang masuk berulang kali (≥ `MAX_SUPERSEDED_BEFORE_REVIEW`) sehingga pelanggan belum mendapat jawaban; admin perlu melihat percakapan. */
  pesanBeruntunBerulang: "pesan_beruntun_berulang",
} as const;
export type ReviewReason = (typeof REVIEW_REASON)[keyof typeof REVIEW_REASON];
