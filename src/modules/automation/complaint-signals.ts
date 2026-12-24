/**
 * Penanda keluhan DETERMINISTIK (U7-01; ADR-0037). Pembatasan dijalankan aplikasi, bukan hanya teks prompt (AGENTS §8): bila pesan pelanggan yang SEDANG dijawab memuat penanda keluhan yang kuat
 * dan model memilih alasan eskalasi yang "lemah" (`bantuan_pendaftaran`, `default`, `di_luar_knowledge`), KODE menaikkan alasan menjadi `keluhan` (pengantar D-30 tipe keluhan, tag KELUHAN, notifikasi D-42).
 *
 * Prinsip:
 *  - Hanya MENAIKKAN ke `keluhan` dan hanya dari tiga alasan lemah. Alasan prioritas (`minta_manusia`, `tanya_identitas`, `lead_b2b`, `komersial`, `waitlist`, `haccp_akhir`, `batas_balasan_ai`) TIDAK pernah ditimpa.
 *  - Penanda sengaja SEMPIT (positif palsu lebih merugikan daripada keluhan yang lolos ke jalur lama): keluhan = sesuatu yang SEHARUSNYA sudah diterima/berjalan tetapi belum/gagal, atau kecewa/komplain
 *    terhadap layanan. Bukan keluhan: pertanyaan pendaftaran ("belum daftar, caranya?", "link pendaftarannya mana?"), pertanyaan informasi/jadwal, pengandaian ("kalau link belum diterima…?"),
 *    topik materi pelatihan ("penanganan komplain pelanggan"), keluhan pihak ketiga (pelanggan/tamu/staf calon klien), dan pengalaman dengan lembaga lain.
 *  - Setiap penanda punya PENJAGA (klausa pendaftaran, belum mendaftar/membayar, pengandaian, topik/niat ikut pelatihan, jadwal pribadi, permintaan maaf pelanggan, negasi) — hasil review adversarial 24 Des 2026.
 *  - Seluruh pola berbatas panjang (tanpa kuantifikator tak terbatas bersarang); teks dipotong 1500 karakter per pesan SEBELUM diproses, dinormalisasi (NFKD tanpa tanda kombinasi, karakter tak terlihat dibuang,
 *    huruf berulang diciutkan, URL/angka dirapikan, ejaan informal dibakukan) lalu dipecah per klausa.
 *  - Keluaran = daftar ID penanda (bukan isi chat); ID itulah yang dicatat di audit (AGENTS §9).
 * Heuristik daftar kata: BUKAN pemahaman bahasa. Kekurangan yang diketahui (negatif palsu pada kalimat berbelit/ejaan tak terduga, keluhan setelah karakter ke-1500) didokumentasikan di ADR-0037 §6.
 */
import type { EscalationReason } from "@/modules/ai-agents";

export const COMPLAINT_MARKER_IDS = ["belum_terima", "tidak_bisa_akses", "objek_belum", "kecewa", "komplain", "kok_belum", "sudah_bayar_tapi", "jadwal_berubah_tanpa_info", "tidak_dibalas", "layanan_buruk"] as const;
export type ComplaintMarkerId = (typeof COMPLAINT_MARKER_IDS)[number];

// ── Kosakata (semua sudah melalui `prepComplaintText`: huruf kecil, ejaan informal dibakukan) ──
const NEG = String.raw`(?:tidak|tak|nggak|ngga|ngak|enggak|gak|ga|gk|gx|tdk|belum|bukan|tanpa|jangan)`;
const NEGT = String.raw`(?:tidak|tak|nggak|ngga|ngak|enggak|gak|ga|gk|gx|tdk)`;
const SAYA = String.raw`(?:(?:saya|kami|kita|aku)\s{1,3}){0,2}`;
const FILL = String.raw`(?:(?:ada|pernah|akan|merasa|yang|peserta|orang|sangat|terlalu|juga)\s{1,3}){0,3}`;
/** Benda yang lazim DITERIMA peserta setelah mendaftar/membayar. Sengaja tanpa "info/jadwal/harga/brosur": menanyakan itu bukan keluhan. */
const BENDA = String.raw`(?:link|tautan|materi|sertifikat|e-?sertifikat|undangan|akses|e-?mail|konfirmasi|bukti|invoice|balasan|jawaban|kabar|respon|grup|zoom|rekaman|modul|kwitansi)`;
const OBJEK = String.raw`(?:link\s{1,3}(?:kelas|zoom|meeting|webinar|pelatihan|belajar)|zoom|materi|sertifikat|e-?sertifikat|undangan|akses\s{1,3}(?:kelas|grup|materi|lms)|grup\s{1,3}(?:wa|whatsapp|kelas|peserta)|konfirmasi\s{1,3}pembayaran|bukti\s{1,3}pembayaran|invoice|kwitansi)`;
/** Benda polos yang hanya dihitung bila statusnya "dikirim/sampai" (bukan "ada/bisa"): "link belum dikirim". */
const OBJEK_POLOS = String.raw`(?:link|tautan|rekaman|modul|e-?mail)`;
const STATUS_KIRIM = String.raw`(?:sampai|diterima|dikirim|dikirimkan|terkirim|masuk|terbit|diterbitkan|muncul|datang|diberikan|dikonfirmasi|diverifikasi|diproses)`;
const STATUS_AKSES = String.raw`(?:berfungsi|aktif|terbuka|dibuka|kebuka|jalan)`;
const THIRD_PARTY = String.raw`(?:pelanggan|customer|konsumen|tamu|pasien|klien|karyawan|staf|pegawai|murid|siswa)`;

// ── Penjaga per klausa ──
/** Objek pendaftaran (link/formulir pendaftaran): itu bantuan pendaftaran, bukan keluhan. */
const REG_OBJECT_RE = /\b(?:link|tautan|url|formulir|form|situs|website|web|halaman|laman|brosur)\w{0,4}\s{1,3}(?:(?:untuk|buat|utk|ke)\s{1,3})?(?:daftar|mendaftar|pendaftaran|registrasi)\w{0,4}\b|\b(?:daftar|mendaftar|pendaftaran|registrasi)\w{0,4}\s{1,3}(?:link|tautan|url|formulir|form)\w{0,4}\b|\bformulir\w{0,4}\b|\bform\b/u;
/** Pelanggan belum mendaftar/membayar atau baru berencana ikut ⇒ belum ada yang "seharusnya sudah diterima". */
const PRE_REG_RE = /\b(?:belum|baru\s{1,3}mau|mau|ingin|akan|nanti|berencana|rencana)\s{1,3}(?:saya\s{1,3})?(?:daftar|mendaftar|bayar|membayar|registrasi|ikut|mengikuti)\b/u;
/** Pengandaian/pertanyaan: hanya dihitung bila muncul SEBELUM penanda ("Kalau belum menerima link, bisa kirim ulang?"). */
const HYP_RE = /\b(?:kalau|kalo|jika|bila|apabila|seandainya|andai|misalnya|bagaimana\s+jika|apa\s+yang\s+(?:harus|terjadi)|apakah|adakah|bisakah|bolehkah)\b/u;
/** Topik/niat ikut pelatihan atau pertanyaan keberadaan materi (bukan keluhan terhadap layanan). */
const INTENT_RE = /\b(?:mau|ingin|butuh|perlu|minta|cari|tertarik|rekomendasi)\s{1,3}(?:\w{1,12}\s{1,3}){0,3}(?:ikut|pelatihan|training|kelas|workshop|bimtek|in-?house|materi|modul|sertifikasi|program|belajar)\b/u;
const TOPIK_TANYA_RE = /\b(?:ada|apakah|adakah|apa\s+saja|membahas|bisa)\s{1,3}(?:\w{1,12}\s{1,3}){0,3}(?:pelatihan|training|materi|modul|kurikulum|bahasan|silabus|workshop)\w{0,4}\b|\b(?:silabus|kurikulum|bahasan)\w{0,4}\b/u;
const OTHER_ORG_RE = /\b(?:lembaga|vendor|tempat|penyelenggara|provider|institusi|kampus)\s{1,3}(?:lain|sebelumnya)\b|\b(?:bedanya|dibandingkan|dibanding|beda\s{1,3}dengan)\b/u;
const SCHEDULE_RE = /\b(?:hari|tanggal|jam|pukul|minggu|bulan|besok|lusa|senin|selasa|rabu|kamis|jumat|jum'at|sabtu|batch|kuota|penuh|jadwal|weekend|pagi|siang|sore|malam|libur|cuti|sibuk|rapat|bentrok|hadir)\b/u;
const MEDIA_RE = /\b(?:website|web|iklan|brosur|poster|instagram|ig|flyer|situs)\b/u;
const MAAF_RE = /\bmaaf\b/u;
const SELF_LATE_RE = /\b(?:saya|aku|kami|sy)\s{1,3}(?:\w{1,12}\s{1,3}){0,2}(?:lama|lambat)\b/u;

type Guard = (clause: string, matchIndex: number) => boolean; // true = LEWATI klausa untuk penanda ini
const gReg: Guard = (c) => REG_OBJECT_RE.test(c);
const gPre: Guard = (c) => PRE_REG_RE.test(c);
const gHyp: Guard = (c, i) => HYP_RE.test(c.slice(0, i));
const gTopik: Guard = (c) => INTENT_RE.test(c) || TOPIK_TANYA_RE.test(c) || OTHER_ORG_RE.test(c) || (/^(?:pelatihan|training|materi|modul|workshop|kelas)\b/u.test(c) && !/\b(?:saya|kami|aku)\b/u.test(c));
const gSchedule: Guard = (c) => SCHEDULE_RE.test(c);
const gMedia: Guard = (c) => MEDIA_RE.test(c);
const gLate: Guard = (c) => MAAF_RE.test(c) || SELF_LATE_RE.test(c);

type Marker = { id: ComplaintMarkerId; re: RegExp; /** klausa yang sama harus juga memuat ini */ needs?: RegExp; guards: readonly Guard[] };
const rx = (s: string) => new RegExp(s, "u");

const MARKERS: readonly Marker[] = [
  // "Link kelas belum saya terima", "belum saya dapat link zoom", "belum masuk grup", "saya tidak menerima materi"
  { id: "belum_terima", guards: [gReg, gPre, gHyp], re: rx(String.raw`\bbelum\s{1,3}${SAYA}(?:me)?(?:nerima|terima|menerima|diterima|keterima|mendapat(?:kan)?|dapat(?:kan)?|dapet)\s{1,3}(?:(?:\w{1,12})\s{1,3}){0,1}${BENDA}\w{0,4}\b|\b${BENDA}\w{0,4}\s{1,3}(?:\w{1,12}\s{1,3}){0,2}belum\s{1,3}${SAYA}(?:me)?(?:nerima|terima|menerima|diterima|keterima|mendapat(?:kan)?|dapat(?:kan)?|dapet)\b|\bbelum\s{1,3}${SAYA}masuk\b[^.!?\n]{0,12}\b(?:grup|kelas|zoom|akses|webinar|room|lms)\b|\b(?:grup|kelas|zoom|akses|webinar|room|lms)\b[^.!?\n]{0,20}\bbelum\s{1,3}${SAYA}masuk\b|\b${NEGT}\s{1,3}${SAYA}(?:me)?(?:nerima|terima|menerima|mendapat|dapat|dapet)\s{1,3}(?:(?:\w{1,12})\s{1,3}){0,1}${BENDA}\w{0,4}\b`) },
  // "tidak bisa masuk ke kelas online", "link zoomnya tidak bisa dibuka" (bukan formulir pendaftaran, bukan jadwal pribadi)
  { id: "tidak_bisa_akses", guards: [gReg, gPre, gHyp, gSchedule], needs: /\b(?:link|tautan|zoom|grup|group|akses|kelas|webinar|materi|lms|meeting|room|portal|akun|platform|file|rekaman|video|modul|sertifikat)\w{0,4}\b/u,
    re: rx(String.raw`\b${NEGT}\s{1,3}(?:bisa|dapat|mampu|berhasil)\s{1,3}(?:masuk|akses|mengakses|login|log\s?in|membuka|buka|join|bergabung|download|mengunduh|unduh)\b|\b(?:link|tautan|akses|zoom|grup|materi|rekaman|modul)\w{0,4}\s{1,3}(?:\w{1,15}\s{1,3}){0,2}(?:${NEGT}|belum)\s{1,3}(?:bisa|dapat|berfungsi|jalan|aktif|terbuka|kebuka|dibuka)\b|\b(?:link|tautan|akses|zoom)\w{0,4}\s{1,3}(?:\w{1,12}\s{1,3}){0,2}(?:error|rusak|mati|eror)\b`) },
  // "sertifikat belum dikirim", "materi belum sampai", "link belum dikirim", "belum ada link kelas"
  { id: "objek_belum", guards: [gReg, gPre, gHyp], re: rx(String.raw`\b${OBJEK}\w{0,4}\s{1,3}(?:\w{1,15}\s{1,3}){0,2}(?:${NEG}|belum)\s{1,3}(?:bisa\s{1,3}|dapat\s{1,3})?${SAYA}(?:${STATUS_KIRIM}|${STATUS_AKSES})\b|\b${OBJEK}\w{0,4}\s{1,3}(?:\w{1,15}\s{1,3}){0,2}belum\s{1,3}ada\b|\bbelum\s{1,3}ada\s{1,3}${OBJEK}\b|\b${OBJEK_POLOS}\w{0,4}\s{1,3}(?:\w{1,12}\s{1,3}){0,1}belum\s{1,3}(?:ada\s{1,3})?${SAYA}${STATUS_KIRIM}\b`) },
  // "kecewa", "mengecewakan" (bukan "tidak kecewa", "tidak ada peserta yang kecewa", bukan pelanggan/tamu sendiri yang kecewa)
  { id: "kecewa", guards: [gHyp, gTopik], re: rx(String.raw`(?<!\b${NEG}\s{1,3}${FILL})(?<!\b${THIRD_PARTY}\w{0,4}\s{1,3}(?:\w{1,12}\s{1,3}){0,2})\b(?:kecewa|mengecewakan|dikecewakan|kekecewaan)\b|\b(?:tidak|gak|nggak|ga|gk)\s{1,3}puas\b`) },
  // "komplain", "protes", "mengeluh", "ada keluhan" (bukan topik: "penanganan komplain pelanggan", bukan "komplain dari tamu kami")
  { id: "komplain", guards: [gHyp, gTopik], re: rx(String.raw`(?<!\b(?:menangani|penanganan|handling|mengelola|pengelolaan|manajemen|menghadapi|mengatasi|cara|teknik|materi|pelatihan|training|tentang|seputar|bahasan|modul)\s{1,3}(?:(?:customer|pelanggan)\s{1,3})?)(?<!\b${NEG}\s{1,3}${FILL})(?<!\b${THIRD_PARTY}\w{0,4}\s{1,3}(?:\w{1,12}\s{1,3}){0,2})\b(?:komplain|komplen|complain|complaint|protes)\b(?!\s{1,3}(?:\w{1,12}\s{1,3}){0,2}(?:dari|oleh)\s{1,3}${THIRD_PARTY})|(?<!\b${THIRD_PARTY}\w{0,4}\s{1,3}(?:yang\s{1,3})?(?:\w{1,12}\s{1,3}){0,2})(?<!\b${NEG}\s{1,3}${FILL})\bmengeluh\b|(?<!\b${NEG}\s{1,3})\b(?:ada|punya|ingin|mau|hendak|menyampaikan|sampaikan|mengajukan|ajukan)\s{1,3}(?:\w{1,12}\s{1,3}){0,2}keluhan\b(?!\s{1,3}${THIRD_PARTY})`) },
  // "kok/kenapa belum ada kabar", "kok gak ada link" (bukan "kok belum ada jadwal/harga": itu pertanyaan informasi)
  { id: "kok_belum", guards: [gReg, gPre, gHyp], needs: rx(String.raw`\b(?:${BENDA}\w{0,4}|dikirim|dibalas|dijawab|dikonfirmasi|dihubungi|diproses|diterima|masuk)\b`), re: rx(String.raw`\b(?:kok|kenapa|mengapa)\s{1,3}(?:masih\s{1,3})?(?:belum|nggak|gak|ga|tidak|enggak|gk)\b`) },
  // "sudah bayar tapi belum dapat link", "sudah transfer tapi akses tidak bisa dipakai" (bukan "sudah bayar DP tapi belum lunas", "sudah daftar tapi tidak bisa hadir")
  { id: "sudah_bayar_tapi", guards: [gHyp], re: rx(String.raw`\bsudah\s{1,3}${SAYA}(?:\w{1,12}\s{1,3})?(?:bayar|membayar|transfer|mentransfer|melunasi|lunas|daftar|mendaftar|registrasi|kirim|mengirim|upload|unggah)\b[^.!?\n]{0,40}\b(?:tapi|tetapi|namun)\s{1,3}(?:(?:saya|kami|aku|link|akses|konfirmasi|bukti|invoice)\s{1,3}){0,2}(?:belum|${NEGT}|masih|kok)\s{1,3}(?:\w{1,12}\s{1,3}){0,2}?(?:terima|menerima|dapat|mendapat|dapet|masuk|ada\s{1,3}(?:konfirmasi|kabar|balasan|link|tautan|info|respon|akses|undangan)|dikonfirmasi|dibalas|dihubungi|diproses|(?:bisa|dapat)\s{1,3}(?:masuk|akses|mengakses|login|dibuka|buka|join|membuka|diakses|dipakai)|berfungsi|aktif|muncul|dikirim|terkirim)`) },
  // "jadwal berubah tanpa info" (bukan pertanyaan kebijakan/pengandaian, bukan jadwal di website/iklan)
  { id: "jadwal_berubah_tanpa_info", guards: [gHyp, gMedia], re: rx(String.raw`\bjadwal\w{0,4}\s{1,3}(?:\w{1,15}\s{1,3}){0,2}(?:berubah|diubah|diganti|dibatalkan|batal|mundur|dimajukan)\b[^.!?\n]{0,30}\b(?:tanpa|tidak\s{1,3}ada|nggak\s{1,3}ada|gak\s{1,3}ada)\s{1,3}(?:info|informasi|pemberitahuan|kabar|konfirmasi)\b`) },
  // "chat saya tidak dibalas", "responnya lambat sekali" (bukan permintaan maaf pelanggan atas keterlambatannya sendiri)
  { id: "tidak_dibalas", guards: [gHyp, gLate], re: rx(String.raw`\b(?:chat|pesan|wa|whatsapp|email|e-mail)\w{0,3}\s{1,3}${SAYA}${NEG}\s{1,3}(?:juga\s{1,3})?(?:dibalas|direspon|direspons|ditanggapi|dijawab)\b|\b(?:lambat|lama)\s{1,3}(?:sekali\s{1,3}|banget\s{1,3})?(?:respon|merespon|balas|dibalas|membalas|menjawab)\b|\b(?:respon|balasan|jawaban)\w{0,4}\s{1,3}(?:(?:sangat|sekali|banget|terlalu)\s{1,3})?(?:lambat|lama)\b|\b(?:chat|pesan|wa|whatsapp)\w{0,3}\s{1,3}${SAYA}(?:\w{1,12}\s{1,3}){0,1}tidak\s{1,3}dibalas\b`) },
  // "pelayanannya buruk" (bukan pelayanan hotel/resto calon klien yang ingin dilatih)
  { id: "layanan_buruk", guards: [gHyp, gTopik], re: rx(String.raw`\b(?:pelayanan|layanan)\w{0,3}\s{1,3}(?:\w{1,15}\s{1,3}){0,2}(?:buruk|jelek|lambat|tidak\s{1,3}ramah|kurang\s{1,3}baik|mengecewakan)\b`) },
];

const MAX_TEXT = 1500;
/** Ejaan informal → baku (hanya untuk pencocokan; tidak pernah dikeluarkan). */
const ABBREV: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:blm|belom|blom|blum)\b/g, "belum"], [/\b(?:sdh|udh|udah|sudh|dah)\b/g, "sudah"], [/\b(?:tp|tpi)\b/g, "tapi"], [/\b(?:sy|sya)\b/g, "saya"],
  [/\b(?:dpt|dpet)\b/g, "dapat"], [/\b(?:trima|nrima)\b/g, "terima"], [/\b(?:nyampe|sampe)\b/g, "sampai"], [/\b(?:dibales|dibls)\b/g, "dibalas"],
  [/\b(?:dikirimin|dikirimkan)\b/g, "dikirim"], [/\b(?:koq|kq)\b/g, "kok"], [/\bknp\b/g, "kenapa"], [/\b(?:gabisa|gakbisa|gkbisa|gk\s+bisa|g\s+bisa|ngga\s+bisa)\b/g, "tidak bisa"],
  [/\bdicuek\w*|\bdikacangin\b|\bdiabaikan\b/g, "tidak dibalas"], [/\bbpk\b/g, "bapak"],
];

/** Normalisasi untuk pencocokan: potong → NFKD tanpa tanda kombinasi → buang karakter tak terlihat → huruf kecil → URL/angka dirapikan → huruf berulang diciutkan → ejaan baku. */
export function prepComplaintText(raw: string): string {
  let t = raw.slice(0, MAX_TEXT).normalize("NFKD").replace(/\p{M}/gu, "").replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]/g, "").toLowerCase();
  t = t.replace(/\bhttps?:\/\/\S+|\bwww\.\S+|\b[\w-]+(?:\.[\w-]+)+\/\S*/g, " url ").replace(/(\d)[.,](\d)/g, "$1$2").replace(/\b(no|yg|dgn|tgl|dr|sdr)\./g, "$1 ");
  t = t.replace(/(\p{L})\1{2,}/gu, "$1").replace(/[\t ]+/g, " ");
  for (const [re, to] of ABBREV) t = t.replace(re, to);
  return t;
}

/** ID penanda keluhan yang ditemukan pada pesan-pesan pelanggan yang SEDANG dijawab (unik, urutan tetap). Fungsi murni. */
export function detectComplaintMarkers(texts: readonly string[]): ComplaintMarkerId[] {
  const found = new Set<ComplaintMarkerId>();
  for (const raw of texts) {
    for (const clause of prepComplaintText(raw).split(/[.!?\n;]+/u)) {
      const c = clause.trim();
      if (c === "") continue;
      for (const m of MARKERS) {
        if (found.has(m.id)) continue;
        const hit = m.re.exec(c);
        if (!hit) continue;
        if (m.needs && !m.needs.test(c)) continue;
        if (m.guards.some((g) => g(c, hit.index))) continue;
        found.add(m.id);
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
