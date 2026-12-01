/**
 * Minimisasi data sebelum ke model (Tahap 4 butir 9; AGENTS.md §8 "kirim hanya data minimum"; D-09 §4).
 *
 * Yang dilakukan (deterministik, tanpa jaringan, tanpa model):
 *  1. Menyamarkan nomor telepon, email, alamat, dan nomor identitas/rekening pada pesan non-sistem → penanda `[NOMOR_TELEPON]`, `[EMAIL]`, `[ALAMAT]`, `[NOMOR_IDENTITAS]`.
 *  2. Membatasi riwayat ke N pesan non-sistem terakhir (bawaan 10; `AI_MAX_CONTEXT_TURNS`).
 *  3. Memotong setiap pesan non-sistem ke `MAX_MESSAGE_CHARS` (4096 = batas teks WhatsApp) SEBELUM penyamaran, dan menormalkan teks (NFKC + angka Arab-Indic/Persia → ASCII)
 *     agar angka/email lebar penuh tidak lolos. Semua pola dibatasi panjangnya (waktu linear; audit F-3: pola tanpa batas membuat penyamaran kuadrat pada teks panjang).
 *
 * BATAS JUJUR (dicatat juga di laporan): ini penyamaran berbasis pola (heuristik), BUKAN jaminan. Yang TIDAK ditangkap: nama orang/perusahaan,
 * angka yang dieja dengan kata ("nol delapan satu…"), alamat tanpa penanda (tanpa "Jl./Jalan/Gg./RT/RW/Kel./Kec./Kode Pos/Alamat:"), email/telepon
 * yang sengaja dikaburkan di luar pola umum. Pesan peran `system` (instruksi agent + Kartu Program, milik pemilik) TIDAK disamarkan; data pelanggan
 * tidak boleh dimasukkan ke peran `system` (pipeline Minggu 3 wajib menaruhnya di peran `user`).
 * Fungsi ini dipasang di `runCompletion` sehingga tidak dapat dilewati pemanggil.
 */
import type { ChatMessage, CompletionRequest } from "./provider/types";

export type RedactionCounts = { telepon: number; email: number; alamat: number; identitas: number };
export const EMPTY_COUNTS: RedactionCounts = { telepon: 0, email: 0, alamat: 0, identitas: 0 };
export const PLACEHOLDER = { telepon: "[NOMOR_TELEPON]", email: "[EMAIL]", alamat: "[ALAMAT]", identitas: "[NOMOR_IDENTITAS]" } as const;

/** Batas teks satu pesan WhatsApp. Pesan lebih panjang dipotong SEBELUM penyamaran (kinerja + minimisasi). Pipeline TIDAK boleh menggabungkan riwayat menjadi satu pesan panjang. */
export const MAX_MESSAGE_CHARS = 4096;

// Email — semua kuantifier dibatasi (bagian lokal ≤ 64, label domain ≤ 63): waktu linear. Spasi di sekitar "@" diizinkan, spasi di dalam domain tidak.
const EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}[ \t]{0,3}@[ \t]{0,3}[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,5}/g;
// "nama (at) domain (dot) com" / "nama [at] domain [titik] com"
const EMAIL_OBFUSCATED_RE = /[A-Za-z0-9._%+-]{1,64}\s{0,3}[[(]\s{0,3}(?:at|AT|At)\s{0,3}[\])]\s{0,3}[A-Za-z0-9-]{1,63}(?:\s{0,3}[[(]\s{0,3}(?:dot|DOT|titik)\s{0,3}[\])]\s{0,3}[A-Za-z0-9-]{1,63}|\.[A-Za-z0-9-]{1,63}){1,5}/g;
// "nama at domain dot com" tanpa kurung — wajib memuat kata "dot"/"titik" agar kalimat biasa ("kita at rumah") tidak ikut tersamar.
const EMAIL_WORDS_RE = /[A-Za-z0-9._%+-]{1,64}\s{1,3}(?:at|AT)\s{1,3}[A-Za-z0-9-]{1,63}(?:\s{1,3}(?:dot|DOT|titik)\s{1,3}[A-Za-z0-9-]{1,63}){1,5}/g;

// Alamat: bagian berlabel ("alamat saya: …" sampai akhir baris) dan bagian bertanda jalan/RT/RW/kode pos. Kata kunci jalan lengkap wajib diikuti huruf kapital/angka (menghindari "jalan kaki");
// singkatan tak-ambigu (jl/jln/gg) boleh diikuti huruf kecil. Kelurahan/kecamatan/desa TIDAK disamarkan sendirian (lokasi umum, mis. "Desa Wisata …"), hanya sebagai lanjutan alamat jalan.
const ADDR_LABELLED_RE = /\b[Aa]lamat(?:\s{1,3}(?:lengkap|rumah|kantor|domisili|pengiriman|saya|ku|kami|kita|tinggal|sekolah|perusahaan|instansi)){0,4}\s{0,3}(?:adalah|di|:|=)\s{0,3}[^\n]{3,200}/g;
const STREET_TOKEN = String.raw`(?:[A-Z0-9][\w./-]{0,30}|raya|besar|baru|utama|lama|simpang|no|nomor|blok)`;
const STREET_TAIL = String.raw`${STREET_TOKEN}(?:[ \t]{1,3}${STREET_TOKEN}){0,5}`;
const ADDR_STREET_RE = new RegExp(String.raw`\b(?:[Jj][Ll][Nn]?|JL|JLN|[Jj]alan|JALAN|Gg|[Gg]ang|[Ll]orong|[Dd]usun|Dsn)\b\.?[ \t]{1,3}${STREET_TAIL}`, "g");
const ADDR_STREET_LOWER_RE = /\b(?:jl|jln|gg)\b\.?[ \t]{1,3}[a-z0-9][\w./-]{0,30}(?:[ \t]{1,3}[a-z0-9][\w./-]{0,30}){0,4}/g;
// Perumahan/kompleks: hanya bila ada Blok/No/angka tak jauh sesudahnya ("Perumahan Mawar Blok C" ya; "Perum Perhutani" tidak).
const ADDR_HOUSING_RE = new RegExp(String.raw`\b(?:Perum|Perumahan|Komp|Kompleks)\b\.?[ \t]{1,3}(?=[^\n,;]{0,60}?\b(?:Blok|No|Nomor|\d))${STREET_TAIL}`, "g");
const ADDR_RTRW_RE = /\bRT\.?\s{0,2}\d{1,3}\s{0,2}[/,]?\s{0,2}RW\.?\s{0,2}\d{1,3}\b/gi;
const ADDR_POSTCODE_RE = /\b[Kk]ode\s{0,2}[Pp]os\s{0,2}:?\s{0,2}\d{5}\b/g;
// Lanjutan alamat tepat setelah penanda `[ALAMAT]`: ", No. 12", ", Blok C", ", RT 03", ", Kel. X", ", Kota Y", ", Kode Pos …".
const ADDR_CONTINUATION_RE = /\[ALAMAT\](?:\s{0,3},?\s{0,3}(?:(?:No|Nomor|Blok|RT|RW|Kel|Kelurahan|Desa|Kec|Kecamatan|Kab|Kabupaten|Kota|Prov|Provinsi)\b\.?\s{0,3}[^,\n;]{0,40}|\[ALAMAT\])){1,12}/g;

// Nomor: pemisah spasi . - ( ) / _ dan satu emoji; panjang dibatasi (≤ 30) agar waktu linear. Nomor lebih panjang dari itu terpecah dan setiap bagian ≥ 9 digit tetap disamarkan.
const NUMBER_RE = /(?<![\w.])(\(?\+?\d[\d\s().\-/_\p{Extended_Pictographic}️]{6,28}\d)(?!\w)/gu;
const DATE_RE = /(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])[-./](?:0?[1-9]|1[0-2])[-./](?:19|20)\d{2}/g;
// Beberapa tahun berurutan ("angkatan 2019 2020 2021 2022") bukan satu nomor.
const YEARS_RE = /^(?:(?:19[5-9]\d|20[0-3]\d)[\s/\-.]{1,2}){1,4}(?:19[5-9]\d|20[0-3]\d)$/;
const THOUSANDS_RE = /^\d{1,3}(?:\.\d{3}){2,}$/;
const CURRENCY_BEFORE_RE = /(?:rp|idr|usd|sgd|myr|\$)\.?\s{0,2}$/i;

const countOf = (s: string, token: string) => s.split(token).length - 1;
/** NFKC (angka/huruf/@ lebar penuh → ASCII) + angka Arab-Indic dan Persia → ASCII. Idempoten. */
const normalizeInput = (s: string) => s.normalize("NFKC").replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 0xf));

/** Menyamarkan satu teks. Idempoten: `redactText(redactText(x).text).text === redactText(x).text`. Teks > `MAX_MESSAGE_CHARS` dipotong (kunci `dipotong` hanya ada bila terjadi). */
export function redactText(input: string): { text: string; counts: RedactionCounts; dipotong?: true } {
  const counts: RedactionCounts = { ...EMPTY_COUNTS };
  const cut = input.length > MAX_MESSAGE_CHARS;
  let t = normalizeInput(cut ? input.slice(0, MAX_MESSAGE_CHARS) : input);

  // 1. Email (sebelum angka, agar digit di nama pengguna tidak dihitung dua kali).
  const mail = () => { counts.email++; return PLACEHOLDER.email; };
  t = t.replace(EMAIL_RE, mail).replace(EMAIL_OBFUSCATED_RE, mail).replace(EMAIL_WORDS_RE, mail);

  // 2. Alamat. Penanda dipadatkan: bagian yang bersebelahan menjadi satu `[ALAMAT]`; hitungan = jumlah penanda akhir yang BARU.
  const before = countOf(t, PLACEHOLDER.alamat);
  t = t.replace(ADDR_LABELLED_RE, PLACEHOLDER.alamat).replace(ADDR_STREET_RE, PLACEHOLDER.alamat).replace(ADDR_STREET_LOWER_RE, PLACEHOLDER.alamat).replace(ADDR_HOUSING_RE, PLACEHOLDER.alamat)
    .replace(ADDR_RTRW_RE, PLACEHOLDER.alamat).replace(ADDR_POSTCODE_RE, PLACEHOLDER.alamat)
    .replace(ADDR_CONTINUATION_RE, PLACEHOLDER.alamat);
  counts.alamat = Math.max(0, countOf(t, PLACEHOLDER.alamat) - before);

  // 3. Nomor panjang: telepon (diawali 0 / 62 / +) atau nomor identitas/rekening lain (≥ 9 digit). Harga, tanggal, dan angka pendek dibiarkan.
  t = t.replace(NUMBER_RE, (cand: string, _g: string, offset: number, whole: string) => {
    const digits = cand.replace(DATE_RE, "").replace(/\D/g, "");
    if (digits.length < 9) return cand;
    if (YEARS_RE.test(cand.trim())) return cand;
    if (CURRENCY_BEFORE_RE.test(whole.slice(Math.max(0, offset - 8), offset))) return cand;
    const bare = cand.replace(/^\(/, "");
    if (THOUSANDS_RE.test(bare) && !bare.startsWith("0")) return cand;
    const dg = bare.replace(/\D/g, "");
    const phone = dg.length <= 15 && (bare.startsWith("+") || dg.startsWith("0") || dg.startsWith("62"));
    if (phone) { counts.telepon++; return PLACEHOLDER.telepon; }
    counts.identitas++;
    return PLACEHOLDER.identitas;
  });
  return cut ? { text: t, counts, dipotong: true } : { text: t, counts };
}

export const DEFAULT_MAX_TURNS = 10;
export type MinimizeReport = RedactionCounts & { turnDipangkas: number; pesanDipotong: number };
export const EMPTY_REPORT: MinimizeReport = { ...EMPTY_COUNTS, turnDipangkas: 0, pesanDipotong: 0 };

/**
 * Menerapkan minimisasi pada permintaan ke model: pesan `system` utuh; pesan lain dipangkas ke `maxTurns` terakhir lalu disamarkan.
 * Mengembalikan permintaan baru (tidak mengubah masukan) + laporan hitungan (tanpa isi) untuk dicatat di `ai_runs`.
 */
export function minimizeRequest(req: CompletionRequest, opts: { maxTurns?: number } = {}): { request: CompletionRequest; report: MinimizeReport } {
  const max = Math.max(1, Math.floor(opts.maxTurns ?? DEFAULT_MAX_TURNS));
  const nonSystem = req.messages.filter((m) => m.role !== "system");
  const drop = Math.max(0, nonSystem.length - max);
  const keep = new Set<ChatMessage>(nonSystem.slice(drop));
  const report: MinimizeReport = { ...EMPTY_REPORT, turnDipangkas: drop };
  const messages: ChatMessage[] = [];
  for (const m of req.messages) {
    if (m.role === "system") { messages.push(m); continue; }
    if (!keep.has(m)) continue;
    const r = redactText(m.content);
    report.telepon += r.counts.telepon; report.email += r.counts.email; report.alamat += r.counts.alamat; report.identitas += r.counts.identitas; if (r.dipotong) report.pesanDipotong++;
    messages.push({ role: m.role, content: r.text });
  }
  return { request: { ...req, messages }, report };
}
