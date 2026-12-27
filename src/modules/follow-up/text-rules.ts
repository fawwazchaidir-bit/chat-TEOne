/**
 * Aturan isi teks follow-up FU-1/FU-2 (Tahap 6 PR B1; ADR-0046; prompt Tahap 6 §6 "Validasi isi sama dengan pengantar eskalasi"; D-15, D-60). Modul DAUN MURNI: tanpa DB/env/jaringan.
 * Dipanggil di DUA tempat dengan fungsi yang SAMA: saat teks disimpan (`saveFollowUpText`) dan saat titik komit pengiriman (jaga-jaga bila aturan diperketat/teks lama tidak lagi sah).
 *
 * Isi follow-up DILARANG memuat harga, tanggal jadwal, tautan, atau janji waktu. Teks adalah pesan TETAP buatan pemilik per tim (bukan keluaran model), jadi satu-satunya risiko isi adalah
 * fakta yang menjadi basi (harga/jadwal/status pendaftaran berubah) atau janji yang tidak dapat ditepati. Tidak ada "teks contoh" bawaan: teks kosong = tim belum dapat mengaktifkan follow-up (D-60).
 *
 * Sumber aturan (SATU pemeriksa bersama untuk yang sudah ada; tidak diduplikasi di sini):
 *  - `shared/fact-text.ts` (murni, tanpa impor): `containsLinkLike` (tautan bentuk apa pun), `moneyMentionsIn` + `FREE_CLAIM_RE` (nominal non-"Rp", klaim harga tanpa angka), `dateClaimsIn` (tanggal/bulan/tahun).
 *  - SALINAN LOKAL berstatus rujukan (sumber aslinya menarik env/DB lewat barrel modul lain, sedangkan berkas ini harus tetap daun tanpa siklus impor): pola nominal "Rp…", telepon/email, janji waktu, promo,
 *    penanda internal, dan penanda isian `{…}` mengikuti `introProblem` (`ai-agents/config.ts`, impor `@/lib/env`), `PRICE_RE`/`TIME_PROMISE_RE`/`PROMO_RE`/`INTERNAL_MARKERS`/`SHEET_RE`
 *    (`automation/ai-output.ts`, `validateContentOnly`, impor barrel `ai-agents`) dan `redactText` (`ai-agents/privacy.ts`). Bila pola aslinya diperketat, tinjau berkas ini.
 *    Batas penyalinan yang disengaja: batas panjang aplikasi 400 (bukan 300 pengantar eskalasi) dan SEMUA penanda `{…}` ditolak (pengantar eskalasi mengenal `{tim}`; follow-up tidak punya penanda).
 *
 * BATAS JUJUR (ASUMSI; heuristik regex, ADR-0046): pemeriksa ini menolak yang JELAS; teks yang disamarkan sengaja ("h t t p", "satu juta lima ratus" dieja panjang di luar daftar kata) bisa lolos.
 * Diperluas sesudah tinjauan (T6-R6): jam yang dieja ("jam sepuluh", "pukul sepuluh pagi"), kelangkaan ("tinggal 3 kursi", "sisa 5 slot", "terbatas"), batas waktu ("ditutup hari ini", "berakhir hari ini", "hari terakhir"),
 * skema pembayaran ("DP", "cicilan", "angsuran") dan tanggal numerik pendek ("20/1", "5-1-27"; "24/7" ikut ditolak karena berbentuk tanggal dan berupa janji ketersediaan).
 * Kategori yang tidak diperiksa: pernyataan status pendaftaran ("masih dibuka") dan klaim persyaratan (`containsRegistrationOpenClaim`/`containsRequirementClaim` ada di fact-text.ts untuk teks MODEL);
 * pemilik diminta tidak menuliskannya pada teks follow-up (diusulkan sebagai pengetatan di ADR-0046). Sinonim di luar pola di atas tetap bisa lolos. Kembalian hanya menyebut KATEGORI pelanggaran, tidak pernah mengutip isi teks.
 */
import { FREE_CLAIM_RE, containsLinkLike, dateClaimsIn, moneyMentionsIn, splitSentences } from "@/modules/shared/fact-text";

/** Batas panjang aplikasi (karakter, dihitung per titik kode); batas CHECK basis data 600 sengaja lebih longgar sebagai jaring pengaman. */
export const FOLLOW_UP_TEXT_MAX_CHARS = 400;

const ZERO_WIDTH_RE = /[\u200b-\u200d\u2060\ufeff]/g;
/** Karakter kontrol selain tab, LF, dan CR (tidak ada alasan sah ada di pesan WhatsApp; juga menutup penyelundupan lewat karakter tak terlihat). Tanpa regex agar tidak melanggar `no-control-regex`. */
const hasControlChar = (t: string): boolean => {
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127) return true; }
  return false;
};
/** Penanda isian/templat: {…}, {{1}}, […], <…>, %s/%d. Follow-up adalah teks TETAP; penanda yang tidak terisi akan terkirim apa adanya ke pelanggan. */
const PLACEHOLDER_RE = /[{}[\]]|<[^<>\n]{1,60}>|%[sd]\b/;
const EMAIL_RE = /@|[[(]\s{0,3}at\s{0,3}[\])]|\bat\s{1,3}\S{1,40}\s{1,3}(?:dot|titik)\s/i;
/** Kandidat nomor telepon/rekening (pemisah spasi . - ( ) dan "+"); dinilai ≥ 9 digit seperti `redactText`. Panjang dibatasi (waktu linear). */
const NUMBER_RE = /(?<![\w.])\+?\(?\d[\d\s().-]{6,28}\d(?!\w)/g;
const CURRENCY_BEFORE_RE = /(?:rp|idr|usd|\$)\.?\s{0,2}$/i;
/** Nominal "Rp…"/IDR/USD berawalan mata uang, angka + satuan (juta/ribu/rb/jt), titik ribuan, "rupiah" (rujukan `PRICE_RE`). */
const PRICE_RE = /\b(?:rp|idr|usd)\.?\s{0,2}\d|\d[\d.,]{0,15}\s{0,2}(?:juta|ribu|rb|jt)\b|\b\d{1,3}(?:\.\d{3}){1,3}\b|\b[a-z]{3,12}\s{1,3}(?:juta|ribu)\b|\brupiah\b/i;
const PROMO_RE = /\b(?:promo|diskon|potongan\s+harga|harga\s+coret|early\s?bird|cashback|(?:kuota|tempat|kursi|slot|jumlah)\s{1,3}terbatas|terbatas\s+hanya)\b/i;
/** Hari dalam sepekan = rujukan jadwal ("hari Senin"); "minggu" tanpa "hari" dibiarkan karena juga berarti "pekan". */
const WEEKDAY_RE = /\b(?:senin|selasa|rabu|kamis|jumat|jum'at|sabtu)\b|\bhari\s+(?:minggu|ahad)\b/i;
const NUMWORD = "satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|beberapa|setengah";
/** Angka jam yang dieja sesudah "jam"/"pukul" ("jam sepuluh", "pukul dua belas", "jam setengah tiga"). "beberapa" sengaja tidak termasuk (bukan jam). */
const CLOCKWORD = "satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|setengah";
const UNIT = "detik|menit|jam|hari|pekan|minggu|bulan";
/** Janji waktu (D-15): batas respons, jam/pukul tertentu, "segera", "besok", "nanti sore", "dalam N menit", "N jam lagi", "jam kerja". Rujukan `TIME_PROMISE_RE` (diperluas sesuai contoh prompt Tahap 6). */
const TIME_PROMISE_RES: readonly RegExp[] = [
  /\bjam\s+kerja\b/i,
  new RegExp(String.raw`\b(?:maksimal|maks\.?|paling\s+lambat|paling\s+cepat|selambat-?lambatnya|kurang\s+dari)\s{0,2}(?:\d{1,3}|${NUMWORD})\s{0,2}(?:${UNIT})\b`, "i"),
  new RegExp(String.raw`\bdalam\s{1,3}(?:waktu\s{1,3})?(?:(?:\d{1,3}|${NUMWORD})\s{0,2}(?:${UNIT})\b|dekat\b|singkat\b)`, "i"),
  new RegExp(String.raw`\b(?:\d{1,3}|${NUMWORD})\s{0,2}(?:${UNIT})\s{1,3}(?:lagi|ke\s?depan|kemudian|setelah\s+ini)\b`, "i"),
  /\b(?:jam|pukul|pkl?)\.?\s{0,2}\d{1,2}(?:[.:]\d{2})?\b/i,
  new RegExp(String.raw`\b(?:jam|pukul)\s{1,2}(?:${CLOCKWORD})\b`, "i"), // jam dieja: "jam sepuluh", "pukul sepuluh pagi", "jam dua belas" (T6-R6)
  /\b\d{1,2}[.:]\d{2}\s{0,2}(?:wib|wita|wit)?\b|\b\d{1,2}\s{0,2}(?:wib|wita|wit)\b/i,
  /\b(?:segera|sesegera|secepatnya|sebentar\s+lagi|sesaat\s+lagi|besok|lusa|nanti\s+(?:pagi|siang|sore|malam)|(?:minggu|pekan|bulan)\s+(?:depan|ini))\b/i,
];
/** "hari ini/malam ini/…" hanya janji waktu bila kalimatnya membicarakan respons/tindakan kami ("kami hubungi malam ini"); "Selamat malam" atau pertanyaan umum tidak ikut. */
const TODAY_RE = /\b(?:hari|pagi|siang|sore|malam)\s+ini\b/i;
const RESPONSE_CUE_RE = /\b(?:hubungi|menghubungi|dihubungi|balas|membalas|dibalas|jawab|menjawab|dijawab|kabari|mengabari|dikabari|proses|memproses|diproses|tindak|ditindaklanjuti|respon|respons|merespon|merespons|tanggapi|menanggapi|ditanggapi|selesai|diselesaikan|kirim|mengirim|dikirim|bantu|membantu|dibantu|infokan|menginformasikan|follow\s?up)\b/i;
/** Kelangkaan (T6-R6): "tinggal 3 kursi", "sisa 5 slot", "kursi tinggal sedikit", "terbatas" (kata sendirian; "kuota/tempat terbatas" sudah ditolak `PROMO_RE` dengan pesan promo). */
const SCARCITY_RE = new RegExp(
  String.raw`\b(?:tinggal|sisa|sisanya|tersisa|hanya\s+(?:tersisa|sisa))\s{1,3}(?:(?:\d{1,4}|${NUMWORD})\s{0,2})(?:kursi|slot|tempat|kuota|peserta|seat|bangku|orang|pendaftar)\b`
  + String.raw`|\b(?:kursi|slot|tempat|kuota|seat)\s{1,3}(?:tinggal|tersisa|sisa)\b|\bterbatas\b`, "i");
/** Batas waktu (T6-R6): "ditutup hari ini", "berakhir malam ini", "terakhir hari ini", "hari terakhir", "kesempatan terakhir", "batas akhir/waktu", "deadline". "terakhir" sendirian ("pesan terakhir kami") tidak ikut. */
const DEADLINE_RE = /\b(?:(?:ditutup|tutup|berakhir|terakhir|habis|hangus|kedaluwarsa|kadaluarsa)\s{1,3}(?:(?:pada|di|sampai|hingga)\s{1,3})?(?:hari|malam|pagi|siang|sore)\s+ini|hari\s+terakhir|kesempatan\s+terakhir|batas\s+(?:akhir|waktu)|deadline)\b/i;
/** Skema pembayaran tanpa nominal (T6-R6): "DP 50%", "cicilan 0%", "angsuran", "uang muka", "tenor", "pelunasan". Nominal berangka ditangkap `PRICE_RE`/`moneyMentionsIn` lebih dulu. */
const PAYMENT_PLAN_RE = /\b(?:dp|uang\s+muka|cicil(?:an)?|mencicil|angsur(?:an)?|mengangsur|tenor|pelunasan)\b/i;
/**
 * Tanggal numerik pendek (T6-R6) yang TIDAK ditangkap `dateClaimsIn` (hanya bentuk berahun 4 digit, ISO, dan "5/3/27"): "20/1" (hari/bulan dengan garis miring) dan "5-1-27" (tiga bagian dengan tanda hubung, tahun 2 digit).
 * Dua bagian dengan tanda hubung ("2-3 orang", "1-2 hari") SENGAJA tidak dibaca tanggal agar rentang biasa tidak terjaring. Hari 1–31 dan bulan 1–12 saja yang dianggap tanggal.
 */
const SHORT_DATE_RES: readonly RegExp[] = [
  /(?<![\d.,/:-])(\d{1,2})\/(\d{1,2})(?![\d/:]|[.,]\d)/g,
  /(?<![\d.,/:-])(\d{1,2})-(\d{1,2})-(\d{2})(?![\d/:-]|[.,]\d)/g,
];
const hasShortNumericDate = (t: string): boolean => {
  for (const re of SHORT_DATE_RES) for (const m of t.matchAll(re)) {
    const d = Number(m[1]), mo = Number(m[2]);
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return true;
  }
  return false;
};
/** Penanda internal (teks sistem/kartu/sheet yang tidak boleh bocor ke pelanggan); rujukan `INTERNAL_MARKERS` dan `SHEET_RE`. */
const INTERNAL_MARKERS_RE = /\bT\d{2}\b|\bD-\d{2}\b|\bLEAD_[A-Z0-9_]{1,30}|\bWAITLIST\b/;
const SHEET_RE = /\b(?:kartu\s+jadwal|jadwal\s+aktif|agent\s+spec|spreadsheet|system\s+prompt|instruksi\s+sistem)\b/i;

const hasPhoneLikeNumber = (t: string): boolean => {
  for (const m of t.matchAll(NUMBER_RE)) {
    if (CURRENCY_BEFORE_RE.test(t.slice(Math.max(0, m.index! - 8), m.index!))) continue; // "Rp 1.500.000.000" dinilai sebagai nominal di bawah
    if (m[0].replace(/\D/g, "").length >= 9) return true;
  }
  return false;
};

const hasTimePromise = (t: string): boolean => {
  if (TIME_PROMISE_RES.some((re) => re.test(t))) return true;
  return splitSentences(t).some((s) => TODAY_RE.test(s) && RESPONSE_CUE_RE.test(s));
};

/**
 * Masalah pada teks follow-up, atau `null` bila sah. Pesan Bahasa Indonesia singkat yang menyebut KATEGORI (bukan isinya). Pemeriksaan berurutan dari yang paling dasar; panjang diperiksa
 * SEBELUM pola lain sehingga teks sangat panjang tidak pernah sampai ke regex yang lebih mahal.
 */
export function followUpTextProblem(text: string): string | null {
  const trimmed = (typeof text === "string" ? text : "").trim();
  if (trimmed === "") return "Teks follow-up tidak boleh kosong.";
  if (Array.from(trimmed).length > FOLLOW_UP_TEXT_MAX_CHARS) return `Teks follow-up melebihi ${FOLLOW_UP_TEXT_MAX_CHARS} karakter.`;
  if (hasControlChar(trimmed)) return "Teks follow-up memuat karakter kontrol yang tidak diizinkan.";
  const t = trimmed.normalize("NFKC").replace(ZERO_WIDTH_RE, "");
  if (PLACEHOLDER_RE.test(t)) return "Teks follow-up tidak boleh memuat penanda isian seperti {…}, […], atau <…>.";
  if (EMAIL_RE.test(t)) return "Teks follow-up tidak boleh memuat alamat email."; // sebelum tautan: "nama@contoh.com" dan "nama (at) contoh dot com" dilaporkan sebagai email
  if (containsLinkLike(t)) return "Teks follow-up tidak boleh memuat tautan.";
  if (hasPhoneLikeNumber(t)) return "Teks follow-up tidak boleh memuat nomor telepon atau nomor identitas.";
  if (PRICE_RE.test(t) || moneyMentionsIn(t).length > 0) return "Teks follow-up tidak boleh memuat harga atau nominal.";
  if (PROMO_RE.test(t) || FREE_CLAIM_RE.test(t)) return "Teks follow-up tidak boleh memuat promo atau klaim harga.";
  if (PAYMENT_PLAN_RE.test(t)) return "Teks follow-up tidak boleh memuat skema pembayaran (DP, cicilan, angsuran).";
  if (SCARCITY_RE.test(t) || DEADLINE_RE.test(t)) return "Teks follow-up tidak boleh memuat klaim kelangkaan atau batas waktu pendaftaran.";
  const d = dateClaimsIn(t);
  if (d.full.length + d.harian.length + d.bulan.length + d.bulanTahun.length + d.tahun.length + d.hariTanggal.length > 0 || WEEKDAY_RE.test(t) || hasShortNumericDate(t)) return "Teks follow-up tidak boleh memuat tanggal atau jadwal.";
  if (hasTimePromise(t)) return "Teks follow-up tidak boleh menjanjikan waktu (D-15).";
  if (INTERNAL_MARKERS_RE.test(t) || SHEET_RE.test(t)) return "Teks follow-up tidak boleh memuat penanda atau istilah internal.";
  return null;
}
