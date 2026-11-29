/**
 * Pengurai kartu `.md` dari pemilik (format J0-08). Fungsi MURNI. TIDAK MENEBAK: metadata yang wajib dan tidak jelas → galat yang menyebut alasannya;
 * hal yang boleh kosong → peringatan. Isi kartu utuh (setelah pembersihan karakter tak terlihat) menjadi sumber versi kartu.
 *
 * Bentuk yang dikenali (tiga baris pertama, berurutan tidak wajib selama berada di blok judul):
 *   # [KARTU PROGRAM] KPK — Nama program                  atau   # [KARTU JOB 2] B2B — Nama kartu
 *   Kode program: KPK | Tipe: TERJADWAL | Aturan harga: LANGSUNG      (TOT: beberapa KODE, tiap KODE boleh diikuti keterangan dalam tanda kurung)
 *   Versi 2.1 | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2027 | Pemilik: …
 */
import { stripHidden } from "./cells";

export const MAX_CARD_CHARS = 300_000;
export type ProgramType = "TERJADWAL" | "SESUAI_PERMINTAAN" | "JOB_B2B";
export type PriceRule = "LANGSUNG" | "GERBANG_SYARAT" | "TANPA_HARGA";

export type ParsedCard = {
  kind: "program" | "job";
  /** Kode kartu (dari judul). Boleh berbeda dari KODE jadwal yang dilayaninya (kartu TOT → TOTL3…TOTL6). */
  code: string;
  name: string;
  programType: ProgramType;
  priceRule: PriceRule | null;
  /** KODE jadwal yang dilayani kartu (kosong untuk kartu Job 2). */
  codes: string[];
  sourceVersion: string | null;
  sourceUpdatedOn: string | null; // YYYY-MM-DD
  reviewDueOn: string | null; // YYYY-MM-DD
  placeholderCount: number;
  text: string;
};
export type CardParseResult = { ok: true; card: ParsedCard; warnings: string[] } | { ok: false; errors: string[]; warnings: string[] };

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$/;
const MONTHS: Record<string, number> = {
  jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4, mei: 5, jun: 6, juni: 6, jul: 7, juli: 7,
  agu: 8, agt: 8, agustus: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, des: 12, desember: 12,
};
const MONTH_WORDS = "januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|agt|sept|sep|okt|nov|des";
const DATE_RE = new RegExp(`(\\d{1,2})\\s+(${MONTH_WORDS})\\s+(\\d{4})`, "i");

/** "29 Nov 2026" / "29 Mei 2027" → "2026-11-29"; tanggal kalender yang tidak ada atau bulan tak dikenal → null (bukan tebakan). */
export function parseIdDate(s: string | null | undefined): string | null {
  const m = s ? DATE_RE.exec(s) : null;
  if (!m) return null;
  const d = Number(m[1]);
  const mo = MONTHS[(m[2] as string).toLowerCase()];
  const y = Number(m[3]);
  if (!mo) return null;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Tanggal hari ini di Asia/Jakarta (WIB = UTC+7, tanpa DST) sebagai YYYY-MM-DD. */
export function todayWib(now: Date = new Date()): string {
  const w = new Date(now.getTime() + 7 * 3_600_000);
  return `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, "0")}-${String(w.getUTCDate()).padStart(2, "0")}`;
}

/** Memisahkan daftar KODE pada koma yang berada DI LUAR tanda kurung ("TOTL3 (Level 3, Junior), TOTL4 (…)"). */
function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

const norm = (s: string) => s.trim().toUpperCase().replace(/[\s_]+/g, " ");

export function parseCardMd(raw: string, opts: { now?: Date } = {}): CardParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fail = (): CardParseResult => ({ ok: false, errors, warnings });
  if (typeof raw !== "string" || raw.trim() === "") return { ok: false, errors: ["Berkas kartu kosong."], warnings };
  if (raw.length > MAX_CARD_CHARS) return { ok: false, errors: [`Berkas kartu melebihi ${MAX_CARD_CHARS} karakter.`], warnings };
  const text = stripHidden(raw.replace(/\r\n?/g, "\n")).trimEnd();
  const lines = text.split("\n");
  const head = lines.slice(0, 16).join("\n");
  const first = lines.find((l) => l.trim() !== "") ?? "";

  const title = /^#\s*\[KARTU\s+(PROGRAM|JOB\s*2)\]\s*(\S+)\s+[—–-]{1,2}\s+(.+?)\s*$/i.exec(first);
  if (!title) return { ok: false, errors: ["Baris judul harus berbentuk \"# [KARTU PROGRAM] KODE — Nama\" atau \"# [KARTU JOB 2] KODE — Nama\"."], warnings };
  const kind = /^PROGRAM$/i.test(title[1] as string) ? "program" : "job";
  const code = title[2] as string;
  const name = (title[3] as string).trim();
  if (!CODE_RE.test(code)) errors.push(`Kode kartu "${code.slice(0, 40)}" tidak sah (huruf/angka/._-, 2–40 karakter).`);
  if (name.length < 2 || name.length > 200) errors.push("Nama kartu harus 2–200 karakter.");

  let programType: ProgramType | null = null;
  let priceRule: PriceRule | null = null;
  const codes: string[] = [];
  if (kind === "job") {
    programType = "JOB_B2B";
  } else {
    const kodeLine = /^Kode program:\s*(.+)$/im.exec(head);
    if (!kodeLine) errors.push("Baris \"Kode program:\" tidak ditemukan pada blok judul.");
    else {
      const list = (kodeLine[1] as string).split("|")[0] as string;
      for (const seg of splitTopLevel(list)) {
        const tok = /^([A-Za-z0-9][A-Za-z0-9_.-]*)(?:\s*\(.*\))?$/.exec(seg);
        if (!tok || !CODE_RE.test(tok[1] as string)) errors.push(`KODE program "${seg.slice(0, 40)}" tidak sah.`);
        else if (!codes.some((c) => c.toLowerCase() === (tok[1] as string).toLowerCase())) codes.push(tok[1] as string);
      }
      if (codes.length === 0 && errors.length === 0) errors.push("Tidak ada KODE program yang terbaca.");
    }
    const tipe = /Tipe:\s*([^|\n]+)/i.exec(head);
    const t = tipe ? norm(tipe[1] as string) : "";
    if (t === "TERJADWAL") programType = "TERJADWAL";
    else if (t === "SESUAI PERMINTAAN") programType = "SESUAI_PERMINTAAN";
    else errors.push(tipe ? `Tipe "${(tipe[1] as string).trim().slice(0, 40)}" tidak dikenal (TERJADWAL atau SESUAI PERMINTAAN).` : "Baris \"Tipe:\" tidak ditemukan pada blok judul.");
    const aturan = /Aturan harga:\s*([^|\n]+)/i.exec(head);
    const a = aturan ? norm(aturan[1] as string) : "";
    if (a === "LANGSUNG") priceRule = "LANGSUNG";
    else if (a === "GERBANG SYARAT") priceRule = "GERBANG_SYARAT";
    else if (a === "TANPA HARGA") priceRule = "TANPA_HARGA";
    else errors.push(aturan ? `Aturan harga "${(aturan[1] as string).trim().slice(0, 40)}" tidak dikenal (LANGSUNG, GERBANG SYARAT, atau TANPA HARGA).` : "Baris \"Aturan harga:\" tidak ditemukan pada blok judul.");
  }
  if (errors.length > 0 || !programType) return fail();

  const versi = /^Versi\s+(\S+)(.*)$/im.exec(head);
  const sourceVersion = versi ? (versi[1] as string).replace(/[|,;]+$/, "") : null;
  if (!sourceVersion) warnings.push("Baris \"Versi …\" tidak ditemukan; versi kartu sumber tidak tercatat.");
  else if (sourceVersion.length > 60) errors.push("Versi kartu terlalu panjang.");
  const versiLine = versi ? (versi[0] as string) : "";
  const upd = /Diperbarui\s+([^|]+)/i.exec(versiLine);
  const rev = /Tinjau ulang\s+([^|]+)/i.exec(versiLine);
  const sourceUpdatedOn = upd ? parseIdDate(upd[1]) : null;
  const reviewDueOn = rev ? parseIdDate(rev[1]) : null;
  if (versi && !sourceUpdatedOn) warnings.push("Tanggal \"Diperbarui\" tidak terbaca (format: 29 Nov 2026).");
  if (!rev) warnings.push("Tanggal \"Tinjau ulang\" tidak ada pada kartu; kartu tidak punya jadwal tinjauan.");
  else if (!reviewDueOn) warnings.push(`Tanggal "Tinjau ulang" tidak terbaca (${(rev[1] as string).trim().slice(0, 30)}).`);
  else if (reviewDueOn < todayWib(opts.now)) warnings.push(`Tanggal tinjau ulang (${reviewDueOn}) sudah lewat — kartu perlu ditinjau.`);
  if (/kerangka/i.test(versiLine)) warnings.push("Kartu bertanda \"kerangka\": fakta belum lengkap; AI harus eskalasi untuk sel [ISI].");
  if (errors.length > 0) return fail();

  const placeholderCount = (text.match(/\[\s*ISI\s*\]/gi) ?? []).length;
  if (placeholderCount > 0) warnings.push(`${placeholderCount} kemunculan [ISI]: dapat berupa aturan ("jika [ISI] → eskalasi") atau sel yang belum diisi — periksa; selama ada yang kosong, AI tidak boleh menebak dan harus eskalasi.`);
  const body = lines.filter((l) => !/^Versi\s/i.test(l)).join("\n");
  const priceHits = (body.match(/\bRp\s?\d/g) ?? []).length;
  const dateHits = (body.match(new RegExp(`\\b\\d{1,2}\\s+(${MONTH_WORDS})\\w*\\s+\\d{4}\\b`, "gi")) ?? []).length;
  if (priceHits + dateHits > 0) warnings.push(`Kartu menyebut ${priceHits} harga dan ${dateHits} tanggal; sesuai D-25 hanya JADWAL AKTIF yang berlaku (tabel mengalahkan kartu).`);
  if (/\bmaksimal\s+\d+\s*(jam|menit)\b|\bjam kerja\b/i.test(body)) warnings.push("Kartu memuat janji waktu (\"maksimal … jam\"/\"jam kerja\"); pesan pengantar eskalasi dikelola aplikasi tanpa janji waktu (D-15, D-30, J8-11).");

  return { ok: true, warnings, card: { kind, code, name, programType, priceRule, codes, sourceVersion, sourceUpdatedOn, reviewDueOn, placeholderCount, text } };
}
