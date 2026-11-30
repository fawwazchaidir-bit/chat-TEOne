/**
 * Minimisasi data sebelum ke model (Tahap 4 butir 9; AGENTS.md §8 "kirim hanya data minimum"; D-09 §4).
 *
 * Yang dilakukan (deterministik, tanpa jaringan, tanpa model):
 *  1. Menyamarkan nomor telepon, email, alamat, dan nomor identitas/rekening pada pesan non-sistem → penanda `[NOMOR_TELEPON]`, `[EMAIL]`, `[ALAMAT]`, `[NOMOR_IDENTITAS]`.
 *  2. Membatasi riwayat ke N pesan non-sistem terakhir (bawaan 10; `AI_MAX_CONTEXT_TURNS`).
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

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
// "nama (at) domain (dot) com" / "nama [at] domain [titik] com"
const EMAIL_OBFUSCATED_RE = /[A-Za-z0-9._%+-]+\s*[[(]\s*(?:at|AT|At)\s*[\])]\s*[A-Za-z0-9-]+(?:\s*[[(]\s*(?:dot|DOT|titik)\s*[\])]\s*[A-Za-z0-9-]+|\.[A-Za-z0-9-]+)+/g;

// Alamat: bagian berlabel ("alamat saya: …" sampai akhir baris) dan bagian bertanda jalan/RT/RW/kelurahan/kode pos. Kata kunci jalan wajib diikuti huruf kapital/angka (menghindari "jalan kaki").
const ADDR_LABELLED_RE = /\b[Aa]lamat(?:\s+(?:lengkap|rumah|kantor|domisili|pengiriman|saya|ku|kami|kita|tinggal|sekolah|perusahaan|instansi))*\s*(?:adalah|di|:|=)\s*[^\n]{3,200}/g;
const STREET_TOKEN = String.raw`(?:[A-Z0-9][\w./-]*|raya|besar|baru|utama|lama|simpang)`;
const ADDR_STREET_RE = new RegExp(String.raw`\b(?:[Jj][Ll][Nn]?|JL|JLN|[Jj]alan|JALAN|Gg|[Gg]ang|Perum|[Pp]erumahan|Komp|[Kk]ompleks|[Ll]orong|[Dd]usun|Dsn)\b\.?\s+${STREET_TOKEN}(?:[ \t]+${STREET_TOKEN}){0,5}`, "g");
const ADDR_RTRW_RE = /\bRT\.?\s*\d{1,3}\s*[/,]?\s*RW\.?\s*\d{1,3}\b/gi;
const ADDR_REGION_RE = /\b(?:Kel|Kelurahan|Desa|Kec|Kecamatan)\.?\s+[A-Z][\w-]+(?:\s+[A-Z][\w-]+)?/g;
const ADDR_POSTCODE_RE = /\b[Kk]ode\s*[Pp]os\s*:?\s*\d{5}\b/g;
// Lanjutan alamat tepat setelah penanda `[ALAMAT]`: ", No. 12", ", Blok C", ", RT 03", ", Kel. X", ", Kota Y", ", Kode Pos …".
const ADDR_CONTINUATION_RE = /\[ALAMAT\](?:\s*,?\s*(?:(?:No|Nomor|Blok|RT|RW|Kel|Kelurahan|Desa|Kec|Kecamatan|Kab|Kabupaten|Kota|Prov|Provinsi)\b\.?\s*[^,\n;]{0,40}|\[ALAMAT\]))+/g;

const NUMBER_RE = /(?<![\w.])(\(?\+?\d[\d\s().-]{6,}\d)(?!\w)/g;
const DATE_RE = /(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])[-.](?:0?[1-9]|1[0-2])[-.](?:19|20)\d{2}/g;
const THOUSANDS_RE = /^\d{1,3}(?:\.\d{3}){2,}$/;
const CURRENCY_BEFORE_RE = /(?:rp|idr|usd|sgd|myr|\$)\.?\s*$/i;

const countOf = (s: string, token: string) => s.split(token).length - 1;

/** Menyamarkan satu teks. Idempoten: `redactText(redactText(x).text).text === redactText(x).text`. */
export function redactText(input: string): { text: string; counts: RedactionCounts } {
  const counts: RedactionCounts = { ...EMPTY_COUNTS };
  let t = input;

  // 1. Email (sebelum angka, agar digit di nama pengguna tidak dihitung dua kali).
  const mail = () => { counts.email++; return PLACEHOLDER.email; };
  t = t.replace(EMAIL_RE, mail).replace(EMAIL_OBFUSCATED_RE, mail);

  // 2. Alamat. Penanda dipadatkan: bagian yang bersebelahan menjadi satu `[ALAMAT]`; hitungan = jumlah penanda akhir yang BARU.
  const before = countOf(t, PLACEHOLDER.alamat);
  t = t.replace(ADDR_LABELLED_RE, PLACEHOLDER.alamat).replace(ADDR_STREET_RE, PLACEHOLDER.alamat)
    .replace(ADDR_RTRW_RE, PLACEHOLDER.alamat).replace(ADDR_REGION_RE, PLACEHOLDER.alamat).replace(ADDR_POSTCODE_RE, PLACEHOLDER.alamat)
    .replace(ADDR_CONTINUATION_RE, PLACEHOLDER.alamat);
  counts.alamat = Math.max(0, countOf(t, PLACEHOLDER.alamat) - before);

  // 3. Nomor panjang: telepon (diawali 0 / 62 / +) atau nomor identitas/rekening lain (≥ 9 digit). Harga, tanggal, dan angka pendek dibiarkan.
  t = t.replace(NUMBER_RE, (cand: string, _g: string, offset: number, whole: string) => {
    const digits = cand.replace(DATE_RE, "").replace(/\D/g, "");
    if (digits.length < 9) return cand;
    if (CURRENCY_BEFORE_RE.test(whole.slice(Math.max(0, offset - 8), offset))) return cand;
    const bare = cand.replace(/^\(/, "");
    if (THOUSANDS_RE.test(bare) && !bare.startsWith("0")) return cand;
    const dg = bare.replace(/\D/g, "");
    const phone = dg.length <= 15 && (bare.startsWith("+") || dg.startsWith("0") || dg.startsWith("62"));
    if (phone) { counts.telepon++; return PLACEHOLDER.telepon; }
    counts.identitas++;
    return PLACEHOLDER.identitas;
  });
  return { text: t, counts };
}

export const DEFAULT_MAX_TURNS = 10;
export type MinimizeReport = RedactionCounts & { turnDipangkas: number };
export const EMPTY_REPORT: MinimizeReport = { ...EMPTY_COUNTS, turnDipangkas: 0 };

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
    report.telepon += r.counts.telepon; report.email += r.counts.email; report.alamat += r.counts.alamat; report.identitas += r.counts.identitas;
    messages.push({ role: m.role, content: r.text });
  }
  return { request: { ...req, messages }, report };
}
