/**
 * Penanda keluhan DETERMINISTIK (U7-01; ADR-0037). Pembatasan dijalankan aplikasi, bukan hanya teks prompt (AGENTS §8): bila pesan pelanggan yang SEDANG dijawab memuat penanda keluhan yang kuat
 * dan model memilih alasan eskalasi yang "lemah" (`bantuan_pendaftaran`, `default`, `di_luar_knowledge`), KODE menaikkan alasan menjadi `keluhan` (pengantar D-30 tipe keluhan, tag KELUHAN, notifikasi D-42).
 *
 * Prinsip:
 *  - Hanya MENAIKKAN ke `keluhan` dan hanya dari tiga alasan lemah. Alasan prioritas (`minta_manusia`, `tanya_identitas`, `lead_b2b`, `komersial`, `waitlist`, `haccp_akhir`, `batas_balasan_ai`) TIDAK pernah ditimpa.
 *  - Penanda sengaja SEMPIT (positif palsu lebih merugikan daripada keluhan yang lolos ke jalur lama): keluhan = sesuatu yang SEHARUSNYA sudah diterima/berjalan tetapi belum/gagal, atau kecewa/komplain.
 *    Pertanyaan pendaftaran ("belum daftar, caranya?", "link pendaftarannya mana?") dan topik materi ("penanganan komplain pelanggan") bukan keluhan.
 *  - Seluruh pola berbatas panjang (tanpa kuantifikator tak terbatas bersarang) dan teks dipotong ke 1500 karakter per pesan sebelum diperiksa; teks dinormalisasi NFKC + huruf kecil.
 *  - Keluaran = daftar ID penanda (bukan isi chat); ID itulah yang dicatat di audit (AGENTS §9).
 * Heuristik daftar kata: BUKAN pemahaman bahasa. Kekurangan yang diketahui didokumentasikan di ADR-0037.
 */
import type { EscalationReason } from "@/modules/ai-agents";

export const COMPLAINT_MARKER_IDS = ["belum_terima", "tidak_bisa_akses", "objek_belum", "kecewa", "komplain", "kok_belum", "sudah_bayar_tapi", "jadwal_berubah_tanpa_info", "tidak_dibalas", "layanan_buruk"] as const;
export type ComplaintMarkerId = (typeof COMPLAINT_MARKER_IDS)[number];

type Marker = { id: ComplaintMarkerId; re: RegExp; /** lewati klausa yang membahas pendaftaran/formulir (itu `bantuan_pendaftaran`/pertanyaan biasa, bukan keluhan) */ skipIfRegistration?: boolean };

const NEG = String.raw`(?:tidak|tak|nggak|gak|ga|enggak|ngga|belum|bukan|tanpa)`;
const SAYA = String.raw`(?:(?:saya|kami|kita|aku)\s{1,3}){0,2}`;
/** Benda yang lazim DITERIMA peserta setelah mendaftar/membayar (tanpa "info/jadwal": pertanyaan jadwal bukan keluhan). */
const BENDA_DITERIMA = String.raw`(?:link|tautan|materi|sertifikat|e-?sertifikat|undangan|akses|e-?mail|konfirmasi|bukti|invoice|balasan|jawaban|kabar|respon|grup|zoom)`;
const OBJEK = String.raw`(?:link\s{1,3}(?:kelas|zoom|meeting|webinar|pelatihan|belajar)|zoom|materi|sertifikat|e-?sertifikat|undangan|akses\s{1,3}(?:kelas|grup|materi|lms)|grup\s{1,3}(?:wa|whatsapp|kelas|peserta)|konfirmasi\s{1,3}pembayaran|bukti\s{1,3}pembayaran|invoice)`;
const STATUS_BELUM = String.raw`(?:sampai|diterima|dikirim|dikirimkan|terkirim|masuk|terbit|diterbitkan|muncul|datang|berfungsi|aktif|terbuka|dibuka|kebuka|jalan|diberikan|ada)`;

const MARKERS: readonly Marker[] = [
  // "Link kelas belum saya terima", "belum saya dapat link", "belum masuk", "belum diterima"
  { id: "belum_terima", re: new RegExp(String.raw`\bbelum\s{1,3}${SAYA}(?:me)?(?:nerima|terima|menerima|diterima|keterima|dapet|masuk)\b|\bbelum\s{1,3}${SAYA}(?:mendapat(?:kan)?|dapat)\s{1,3}${BENDA_DITERIMA}`, "iu") },
  // "tidak bisa masuk/akses/buka", "link tidak bisa dibuka" (bukan formulir pendaftaran)
  { id: "tidak_bisa_akses", skipIfRegistration: true, re: new RegExp(String.raw`\b${NEG}\s{1,3}(?:bisa|dapat|mampu|berhasil)\s{1,3}(?:masuk|akses|mengakses|login|log\s?in|membuka|buka|join|bergabung|download|mengunduh|unduh)\b|\b(?:link|tautan|akses|zoom|grup|materi)\w{0,4}\s{1,3}(?:\w{1,15}\s{1,3}){0,2}${NEG}\s{1,3}(?:bisa|dapat|berfungsi|jalan|aktif|terbuka|kebuka|dibuka)\b`, "iu") },
  // "sertifikat belum dikirim", "materi belum sampai", "link zoom tidak ada"
  { id: "objek_belum", skipIfRegistration: true, re: new RegExp(String.raw`\b${OBJEK}\w{0,4}\s{1,3}(?:\w{1,15}\s{1,3}){0,2}${NEG}\s{1,3}(?:ada\s{1,3}|bisa\s{1,3}|dapat\s{1,3})?${SAYA}${STATUS_BELUM}\b`, "iu") },
  // "kecewa", "mengecewakan" (bukan "tidak kecewa")
  { id: "kecewa", re: new RegExp(String.raw`(?<!\b${NEG}\s{1,3}(?:merasa\s{1,3})?)\b(?:kecewa|mengecewakan|dikecewakan|kekecewaan)\b`, "iu") },
  // "komplain", "protes", "mengeluh", "ada keluhan" (bukan topik: "penanganan komplain pelanggan", "pelanggan yang mengeluh", "keluhan pasien")
  { id: "komplain", re: new RegExp(String.raw`(?<!\b(?:menangani|penanganan|handling|mengelola|pengelolaan|menghadapi|mengatasi|cara|teknik|materi|pelatihan|training|tentang|seputar)\s{1,3}(?:(?:customer|pelanggan)\s{1,3})?)(?<!\b${NEG}\s{1,3}(?:ada\s{1,3})?)\b(?:komplain|komplen|complain|complaint|protes)\b|(?<!\b(?:pelanggan|customer|konsumen|tamu|pasien|klien)\s{1,3}(?:yang\s{1,3})?)(?<!\b${NEG}\s{1,3})\bmengeluh\b|(?<!\b${NEG}\s{1,3})\b(?:ada|punya|ingin|mau|hendak|menyampaikan|sampaikan|mengajukan|ajukan)\s{1,3}(?:\w{1,12}\s{1,3}){0,2}keluhan\b(?!\s{1,3}(?:pelanggan|pasien|konsumen|tamu|customer))`, "iu") },
  // "kok belum ada kabar", "kok gak ada link" (bukan klausa pendaftaran: "kok belum dibuka pendaftarannya?")
  { id: "kok_belum", skipIfRegistration: true, re: new RegExp(String.raw`\bkok\s{1,3}(?:masih\s{1,3})?(?:belum|nggak|gak|ga|tidak|enggak)\b`, "iu") },
  // "sudah bayar tapi belum dapat link", "sudah transfer tapi akses tidak bisa", "sudah daftar tapi belum ada konfirmasi" (bukan "sudah bayar DP tapi belum lunas")
  { id: "sudah_bayar_tapi", re: new RegExp(String.raw`\bsudah\s{1,3}${SAYA}(?:\w{1,12}\s{1,3})?(?:bayar|membayar|transfer|mentransfer|melunasi|lunas|daftar|mendaftar|registrasi)\b[^.!?\n]{0,40}\b(?:tapi|tetapi|namun)\s{1,3}(?:(?:saya|kami|aku|link|akses|konfirmasi|bukti|invoice)\s{1,3}){0,2}(?:belum|tidak|nggak|gak|ga|masih|kok)\s{1,3}(?:\w{1,12}\s{1,3}){0,2}?(?:terima|menerima|dapat|mendapat|dapet|masuk|ada\s{1,3}(?:konfirmasi|kabar|balasan|link|tautan|info|respon|akses|undangan)|dikonfirmasi|dibalas|dihubungi|diproses|bisa|berfungsi|aktif|muncul|dikirim|terkirim)`, "iu") },
  // "jadwal berubah tanpa info"
  { id: "jadwal_berubah_tanpa_info", re: new RegExp(String.raw`\bjadwal\w{0,4}\s{1,3}(?:\w{1,15}\s{1,3}){0,2}(?:berubah|diubah|diganti|dibatalkan|batal|mundur|dimajukan)\b[^.!?\n]{0,30}\b(?:tanpa|tidak\s{1,3}ada|nggak\s{1,3}ada|gak\s{1,3}ada)\s{1,3}(?:info|informasi|pemberitahuan|kabar|konfirmasi)\b`, "iu") },
  // "chat saya tidak dibalas", "respon lambat sekali"
  { id: "tidak_dibalas", re: new RegExp(String.raw`\b(?:chat|pesan|wa|whatsapp|email|e-mail)\w{0,3}\s{1,3}${SAYA}${NEG}\s{1,3}(?:juga\s{1,3})?(?:dibalas|direspon|direspons|ditanggapi|dijawab)\b|\b(?:lambat|lama)\s{1,3}(?:sekali\s{1,3}|banget\s{1,3})?(?:respon|merespon|balas|dibalas|membalas|menjawab)\b|\b(?:respon|balasan|jawaban)\w{0,4}\s{1,3}(?:(?:sangat|sekali|banget|terlalu)\s{1,3})?(?:lambat|lama)\b`, "iu") },
  // "pelayanannya buruk/mengecewakan"
  { id: "layanan_buruk", re: new RegExp(String.raw`\b(?:pelayanan|layanan)\w{0,3}\s{1,3}(?:\w{1,15}\s{1,3}){0,2}(?:buruk|jelek|lambat|tidak\s{1,3}ramah|kurang\s{1,3}baik|mengecewakan)\b`, "iu") },
];

const REGISTRATION_RE = /\b(?:daftar|mendaftar|pendaftaran|registrasi|formulir|form)(?:nya|kan|an)?\b/iu;
const MAX_TEXT = 1500;

/** ID penanda keluhan yang ditemukan pada pesan-pesan pelanggan yang SEDANG dijawab (unik, urutan tetap). Fungsi murni. */
export function detectComplaintMarkers(texts: readonly string[]): ComplaintMarkerId[] {
  const found = new Set<ComplaintMarkerId>();
  for (const raw of texts) {
    const t = raw.slice(0, MAX_TEXT).normalize("NFKC").toLowerCase();
    for (const clause of t.split(/[.!?\n;]+/u)) {
      if (clause.trim() === "") continue;
      const registration = REGISTRATION_RE.test(clause);
      for (const m of MARKERS) {
        if (found.has(m.id)) continue;
        if (m.skipIfRegistration && registration) continue;
        if (m.re.test(clause)) found.add(m.id);
      }
    }
  }
  return COMPLAINT_MARKER_IDS.filter((id) => found.has(id));
}

/** Alasan "lemah" yang boleh dinaikkan menjadi `keluhan`; `tidak_dikenal` (alasan di luar daftar) diperlakukan seperti `default`. Alasan lain TIDAK pernah ditimpa. */
export const COMPLAINT_OVERRIDABLE: ReadonlySet<string> = new Set(["bantuan_pendaftaran", "default", "di_luar_knowledge", "tidak_dikenal"]);

export type ReasonReconciliation = { reason: EscalationReason | "tidak_dikenal"; overridden: boolean; /** alasan pilihan model (sebelum KODE) */ modelReason: EscalationReason | "tidak_dikenal"; markers: ComplaintMarkerId[] };

/** Menyelaraskan alasan eskalasi pilihan model dengan penanda keluhan pada pesan yang sedang dijawab (lihat kepala berkas). */
export function reconcileEscalationReason(modelReason: EscalationReason | "tidak_dikenal", pendingCustomerTexts: readonly string[]): ReasonReconciliation {
  if (!COMPLAINT_OVERRIDABLE.has(modelReason)) return { reason: modelReason, overridden: false, modelReason, markers: [] };
  const markers = detectComplaintMarkers(pendingCustomerTexts);
  if (markers.length === 0) return { reason: modelReason, overridden: false, modelReason, markers: [] };
  return { reason: "keluhan", overridden: true, modelReason, markers };
}
