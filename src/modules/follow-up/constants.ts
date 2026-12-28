/**
 * Konstanta dan kosakata follow-up otomatis FU-1/FU-2 (Tahap 6 PR B1; ADR-0046, ADR-0047). Murni (tanpa DB/jaringan).
 * Angka yang BUKAN keputusan pemilik diberi penanda ASUMSI; nilai keputusan pemilik (D-06/D-07/D-58/D-59) ada di sini sebagai bawaan
 * dan dapat diubah lewat pengaturan (`follow_up_settings`) tanpa mengubah kode.
 */

/** Label aktor untuk audit aksi otomatis follow-up. */
export const FU_ACTOR_LABEL = "sistem:follow-up";
/** Fitur kill switch yang menghentikan follow-up (sudah terdaftar di modul kill-switch). */
export const FU_KILL_FEATURE = "follow_up";

/** D-06: target FU-2 = T + 23 jam. */
export const FU2_TARGET_MIN = 23 * 60;
/** Jendela layanan WhatsApp: 24 jam sejak pesan pelanggan terakhir (AGENTS §7). */
export const SERVICE_WINDOW_MIN = 24 * 60;
/** D-06: batas kirim = T + 24 jam − 30 menit. */
export const DEADLINE_MARGIN_MIN = 30;
/** D-07: jarak minimum FU-1 → FU-2; bila lebih dekat, FU-1 dilewati. */
export const MIN_GAP_MIN = 3 * 60;
/**
 * ASUMSI (ADR-0046): waktu jatuh tempo yang dijadwalkan tidak pernah lebih lambat dari (jam kirim berakhir − margin ini), supaya keterlambatan worker (siklus ±60 detik)
 * tidak melempar langkah ke luar jam kirim. Pemeriksaan di titik komit tetap memakai batas jam kirim yang sebenarnya.
 */
export const SEND_END_MARGIN_MIN = 5;
/** ASUMSI (ADR-0046): langkah yang baru diproses lebih dari ini sesudah jatuh tempo dilewati (`terlambat`), bukan dikirim jauh dari waktu yang dimaksud. */
export const LATE_TOLERANCE_MIN = 60;
/** Sewa (lease) klaim worker dan batas percobaan; sama dengan job otomatisasi lain (ADR-0002/jobs.ts). */
export const LEASE_MS = 2 * 60_000;
export const MAX_ATTEMPTS = 3;

export const FU_STEPS = [1, 2] as const;
export type FuStep = (typeof FU_STEPS)[number];

/**
 * Frasa opt-out bawaan (D-61), 11 buah, ditulis dalam bentuk TERNORMALISASI (huruf kecil, tanpa tanda baca) sebagai frasa inti; pencocok (`optout.ts`) tetap meminta SELURUH pesan = satu frasa
 * + paling banyak 3 kata pengisi. Urutan penting (frasa PERTAMA yang cocok dicatat): tiga frasa awal D-61 tetap di depan.
 *
 * Tiga frasa pertama = contoh usulan default pada D-61 ("stop", "berhenti", "jangan kirim lagi"). Delapan frasa berikutnya (P108-3) adalah KEPUTUSAN PEMILIK D-66 (27 Des 2026; usulan pemeriksaan
 * PR #108 dan #110): wajib dikenali secara bawaan, dengan tes negatif, dan harus selesai sebelum flag `follow_up` menyala. Frasa tambahan di luar daftar ini = keputusan pemilik, bukan keputusan kode.
 * Admin dapat mengubah daftar lewat pengaturan tanpa kode.
 *
 * Daftar yang sama tertulis juga di `DEFAULT` kolom `follow_up_settings.optout_phrases` (`src/db/schema.ts`; migrasi 0025 menaikkan default kolom dan memperbarui baris tunggal yang masih berisi tiga frasa lama).
 * Skema tidak mengimpor berkas ini (skema tidak boleh bergantung pada modul, dan drizzle-kit memuatnya tanpa alias `@/`), jadi kesamaan keduanya dijaga tes, bukan impor:
 * `tests/unit/tahap6-followup-pengaturan-units.test.ts` (skema = daftar ini) dan `tests/integration/tahap6-followup-migrasi.test.ts` (default kolom pada database nyata = daftar ini).
 */
const OPT_OUT_DEFAULT_PHRASES: readonly string[] = [
  "stop", "berhenti", "jangan kirim lagi", // D-61 (usulan default awal)
  "stop kirim pesan", "jangan hubungi saya lagi", "jangan chat saya lagi", "berhenti menghubungi saya", "jgn kirim lagi", "unsubscribe", "stop promosi", "berhenti kirim wa", // P108-3
];

/** Nilai bawaan pengaturan (sama dengan DEFAULT kolom `follow_up_settings`). */
export const DEFAULT_SETTINGS = {
  sendStartMinute: 8 * 60, // 08.00 (D-59)
  sendEndMinute: 21 * 60 + 30, // 21.30 (D-59)
  fu1OffsetMinutes: 120, // T+2 jam (D-58)
  optOutPhrases: OPT_OUT_DEFAULT_PHRASES, // D-61 + D-66 (11 frasa: tiga awal D-61 + delapan D-66; lihat komentar di atas)
  timezone: "Asia/Jakarta",
} as const;

/** Alasan BATAL (peristiwa yang terjadi sesudah jadwal dibuat). Dapat diberi akhiran `:detail` (mis. `ai_off:eskalasi`, `kill_switch:global`). */
export const CANCEL_REASONS = [
  "pelanggan_membalas", // pelanggan mengirim pesan baru (jadwal lama batal; periode diam baru dari pesan berikutnya)
  "admin_membalas", // admin membalas dari inbox (teks atau template)
  "echo_hp", // balasan dari WhatsApp Business App (D-05)
  "ai_off", // AI Off dengan alasan apa pun, termasuk eskalasi (detail = alasan AI Off)
  "ai_berubah", // status AI berubah (mis. diaktifkan kembali): jadwal lama tidak dihidupkan
  "opt_out", // opt-out pelanggan/admin (D-61)
  "jeda_chat", // jeda follow-up per chat dinyalakan admin
  "kill_switch", // kill switch global/channel/fitur/chat (detail = cakupan); tidak pernah dihidupkan lagi
  "flag_dimatikan", // flag `follow_up` dimatikan
  "dialihkan_tim", // percakapan dialihkan/ditugaskan ke tim lain (D-60)
  "tim_dinonaktifkan", // follow-up tim dinonaktifkan oleh pengelola
  "perlu_ditinjau", // percakapan ditandai "perlu ditinjau" (ASUMSI prompt §7)
  "digantikan", // jadwal baru dibuat dari pemicu yang lebih baru
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** Alasan DILEWATI (aturan yang tidak terpenuhi saat perencanaan atau saat jatuh tempo). */
export const SKIP_REASONS = [
  "jarak_kurang_dari_3_jam", // D-07: FU-1 terlalu dekat dengan FU-2
  "slot_sudah_lewat", // slot sah terakhir sudah lewat saat perencanaan
  "tanpa_slot_sah", // pengaturan jam kirim tidak menyisakan slot sah sebelum batas
  "jendela_tertutup", // jendela layanan 24 jam sudah/akan tertutup
  "di_luar_jam_kirim", // jam kirim (Asia/Jakarta) tidak terpenuhi saat jatuh tempo
  "terlambat", // diproses lebih dari toleransi sesudah jatuh tempo
  "teks_belum_diisi", // tim belum punya teks aktif untuk langkah ini
  "teks_tidak_valid", // teks gagal validasi isi saat komit (harga/tautan/tanggal/janji waktu)
  "tim_tidak_aktif", // tim tidak mengaktifkan follow-up
  "channel_operasional", // channel operasional tidak disentuh (AGENTS §3.1)
  "penerima_tidak_diizinkan", // non-production: penerima di luar daftar uji (AGENTS §3.6)
  "koneksi_tidak_siap", // koneksi/token Meta belum siap atau pemetaan belum terverifikasi
  "tanpa_nomor_wa", // kontak tanpa identitas WhatsApp
  "batas_kirim_otomatis", // batas pengiriman otomatis per percakapan per jam tercapai (D-29, tanpa eskalasi)
  "langkah_sebelumnya_gagal", // FU-1 gagal/tidak pasti
  "flag_tidak_terbaca", // baris flag `follow_up` gagal dibaca saat tahap sebelum kirim (galat baca ≠ flag mati; pesan TIDAK dikirim). Di titik komit galat serupa hanya menunda langkah, tanpa alasan tersimpan
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

/** Label ringkas Bahasa Indonesia untuk tampilan (PR B2) dan laporan. Akhiran `:detail` diabaikan. */
export const REASON_LABEL: Record<CancelReason | SkipReason, string> = {
  pelanggan_membalas: "Pelanggan membalas",
  admin_membalas: "Admin membalas",
  echo_hp: "Balasan dari HP",
  ai_off: "AI dimatikan",
  ai_berubah: "Status AI berubah",
  opt_out: "Opt-out follow-up (pelanggan atau admin)", // S-2: `opt_out` juga dihasilkan opt-out MANUAL admin; label tidak boleh menyebut satu pelaku saja
  jeda_chat: "Follow-up dijeda untuk chat ini",
  kill_switch: "Kill switch menyala",
  flag_dimatikan: "Fitur follow-up dimatikan",
  dialihkan_tim: "Percakapan dialihkan ke tim lain",
  tim_dinonaktifkan: "Follow-up tim dinonaktifkan",
  perlu_ditinjau: "Percakapan ditandai perlu ditinjau",
  digantikan: "Digantikan jadwal yang lebih baru",
  jarak_kurang_dari_3_jam: "Jarak ke FU-2 kurang dari 3 jam",
  slot_sudah_lewat: "Slot kirim sudah lewat",
  tanpa_slot_sah: "Tidak ada slot kirim yang sah",
  jendela_tertutup: "Jendela layanan 24 jam tertutup",
  di_luar_jam_kirim: "Di luar jam kirim",
  terlambat: "Diproses terlalu lambat dari jadwal",
  teks_belum_diisi: "Teks follow-up tim belum diisi",
  teks_tidak_valid: "Teks follow-up tidak lolos validasi",
  tim_tidak_aktif: "Tim tidak mengaktifkan follow-up",
  channel_operasional: "Channel operasional",
  penerima_tidak_diizinkan: "Penerima di luar daftar uji",
  koneksi_tidak_siap: "Koneksi WhatsApp belum siap",
  tanpa_nomor_wa: "Kontak tanpa nomor WhatsApp",
  batas_kirim_otomatis: "Batas pengiriman otomatis tercapai",
  langkah_sebelumnya_gagal: "Langkah sebelumnya gagal atau tidak pasti",
  flag_tidak_terbaca: "Status fitur follow-up tidak terbaca",
};

/** Bagian dasar alasan (sebelum `:`) — untuk pemetaan label dan tes. */
export const reasonBase = (reason: string): string => reason.split(":", 1)[0]!;
