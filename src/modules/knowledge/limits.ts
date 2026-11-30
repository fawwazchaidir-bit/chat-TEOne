/** Batas knowledge (ADR-0016). Angka awal = ASUMSI (belum ada keputusan pemilik); semuanya diterapkan KODE, bukan prompt. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024; // berkas unggahan (PDF/DOCX/TXT) — ASUMSI 5 MB
export const MAX_TEXT_CHARS = 200_000; // teks hasil ekstraksi / teks langsung per versi — ASUMSI
export const MAX_DOCX_XML_BYTES = 8 * 1024 * 1024; // batas HASIL dekompresi word/document.xml (pertahanan zip-bomb; ditegakkan zlib `maxOutputLength`)
export const MAX_PDF_PAGES = 100;
export const PDF_TIMEOUT_MS = 20_000;
export const MAX_CONTEXT_CHARS = 6_000; // potongan per sumber yang boleh keluar dari pencarian untuk perakit konteks
export const MAX_SEARCH_RESULTS = 8;
/** Versi `diproses` yang lebih tua dari ini dianggap macet (proses mati di tengah) dan ditandai gagal. */
export const STUCK_AFTER_MS = 10 * 60 * 1000;

export const KINDS = ["teks", "txt", "pdf", "docx"] as const;
export type KnowledgeKind = (typeof KINDS)[number];
export const SCOPES = ["shared", "agent"] as const;
export type KnowledgeScope = (typeof SCOPES)[number];
export const STATUSES = ["draft", "diproses", "siap_ditinjau", "aktif", "gagal", "diarsipkan"] as const;
export type SourceStatus = (typeof STATUSES)[number];

/** Kategori galat yang disimpan (tanpa isi dokumen). */
export const ERROR_CATEGORIES = ["terlalu_besar", "format_tidak_valid", "terenkripsi", "tanpa_teks", "terlalu_panjang", "batas_halaman", "waktu_habis", "tidak_didukung", "terhenti", "galat_internal"] as const;
export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];

export const ERROR_TEXT: Record<ErrorCategory, string> = {
  terlalu_besar: "Berkas lebih besar dari batas yang diizinkan.",
  format_tidak_valid: "Isi berkas tidak sesuai jenisnya (rusak, bukan UTF-8, atau bukan PDF/DOCX yang sah).",
  terenkripsi: "Berkas terlindungi kata sandi atau terenkripsi; buka proteksinya lalu unggah ulang.",
  tanpa_teks: "Tidak ada teks yang dapat dibaca (mungkin hasil scan/gambar). OCR di luar lingkup; unggah versi berbasis teks.",
  terlalu_panjang: "Teks hasil ekstraksi melebihi batas karakter.",
  batas_halaman: "Jumlah halaman PDF melebihi batas.",
  waktu_habis: "Pemrosesan melebihi batas waktu.",
  tidak_didukung: "Variasi format ini belum didukung.",
  terhenti: "Pemrosesan terhenti sebelum selesai; unggah ulang.",
  galat_internal: "Pemrosesan gagal karena galat internal.",
};
