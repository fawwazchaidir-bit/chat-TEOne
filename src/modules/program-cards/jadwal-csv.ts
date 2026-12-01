/**
 * Impor JADWAL AKTIF dari CSV (format `template-jadwal-aktif.csv`, kontrak dari pemilik). Fungsi MURNI (tanpa database): penguraian, validasi per baris,
 * dan laporan. TIDAK MENEBAK nilai — sel yang salah format menolak BARIS itu dengan alasan yang jelas; sel placeholder (`[ISI]`/kosong/"-") menjadi NULL.
 *
 * Pemisah dideteksi dari judul kolom (koma = CSV, titik koma = Excel lokal Indonesia, tab = tempelan dari spreadsheet). Judul kolom harus PERSIS
 * `JADWAL_HEADER` (urutan dan penulisan); selain itu seluruh berkas ditolak, bukan dipetakan sebisanya.
 */
import { JADWAL_COLUMNS, JADWAL_HEADER } from "./batches";
import { normalisasiSel, parseCutoffWib, parseManualStatus, validateRegistrationUrl, type ManualStatus } from "./cells";

export const MAX_CSV_CHARS = 1_000_000;
export const MAX_CSV_ROWS = 2000;

export type JadwalInput = {
  kode: string; batchCode: string; program: string; skema: string; kota: string;
  manualStatus: ManualStatus; cutoffAt: Date | null;
  trainingDates: string | null; durationText: string | null; examDate: string | null; examLocation: string | null; method: string | null;
  priceText: string | null; dpText: string | null; quotaText: string | null; registrationUrl: string | null; flyerRef: string | null; internalNote: string | null;
  isSample: boolean;
};
export type JadwalRowReport = {
  /** Nomor baris pada berkas (judul = baris 1). */
  line: number;
  kode: string; batchCode: string; skema: string; kota: string;
  outcome: "diterima" | "ditolak";
  reasons: string[];
  warnings: string[];
  data?: JadwalInput;
};

type Rec = { line: number; cells: string[] };
export type CsvParseResult = { ok: true; delimiter: "," | ";" | "\t"; records: Rec[] } | { ok: false; error: string };

/** Mesin keadaan CSV (RFC 4180 secukupnya): sel bertanda kutip boleh berisi pemisah, baris baru, dan "" (kutip). Baris yang seluruhnya kosong dilewati. */
function splitRecords(text: string, delim: string): Rec[] {
  const out: Rec[] = [];
  let cells: string[] = [];
  let cur = "";
  let inQ = false;
  let line = 1;
  let startLine = 1;
  const endCell = () => { cells.push(cur); cur = ""; };
  const endRec = () => {
    endCell();
    if (!(cells.length === 1 && cells[0]!.trim() === "")) out.push({ line: startLine, cells });
    cells = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
      } else { if (ch === "\n") line++; cur += ch; }
      continue;
    }
    if (ch === '"' && cur === "") inQ = true;
    else if (ch === delim) endCell();
    else if (ch === "\n") { endRec(); line++; startLine = line; }
    else if (ch === "\r") { /* diabaikan; CRLF diperlakukan sebagai LF */ }
    else cur += ch;
  }
  if (cur !== "" || cells.length > 0) endRec();
  return out;
}

/** Pemisah internal untuk kunci gabungan (kode karakter 1, tidak mungkin muncul pada sel yang sudah dinormalkan). */
const SEP = String.fromCharCode(1);
const headerKey = (cells: string[]) => cells.map((c) => (normalisasiSel(c) ?? "").trim()).join(SEP);

export function parseCsv(raw: string): CsvParseResult {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: false, error: "Berkas jadwal kosong." };
  if (raw.length > MAX_CSV_CHARS) return { ok: false, error: `Berkas jadwal melebihi ${MAX_CSV_CHARS} karakter.` };
  const text = raw; // BOM ikut sel pertama dan dibuang oleh normalisasiSel saat judul dibandingkan
  const want = headerKey(JADWAL_HEADER.split(","));
  for (const delim of [",", ";", "\t"] as const) {
    const recs = splitRecords(text, delim);
    if (recs.length > 0 && headerKey((recs[0] as Rec).cells) === want) {
      const body = recs.slice(1);
      if (body.length > MAX_CSV_ROWS) return { ok: false, error: `Berkas memuat ${body.length} baris data; maksimal ${MAX_CSV_ROWS} per impor.` };
      return { ok: true, delimiter: delim, records: body };
    }
  }
  return { ok: false, error: `Judul kolom harus persis: ${JADWAL_HEADER} (pemisah koma, titik koma, atau tab).` };
}

const LIM = { batchCode: 80, program: 200, skema: 120, kota: 80, text: 300, quota: 100, note: 1000 } as const;
const KODE_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$/;
const idx = Object.fromEntries(JADWAL_COLUMNS.map((c, i) => [c.field, i])) as Record<(typeof JADWAL_COLUMNS)[number]["field"], number>;

/** Kunci identitas baris (sama dengan indeks unik database): KODE × Kode batch × Skema × Kota tanpa membedakan huruf besar/kecil. */
export const batchKey = (b: { kode: string; batchCode: string; skema: string; kota: string }) =>
  [b.kode, b.batchCode, b.skema, b.kota].map((x) => x.toLowerCase()).join(SEP);

export function validateJadwalRecords(records: readonly Rec[], now: Date): { rows: JadwalRowReport[]; accepted: JadwalInput[] } {
  const rows: JadwalRowReport[] = [];
  const accepted: JadwalInput[] = [];
  const seen = new Map<string, number>();
  for (const r of records) {
    const reasons: string[] = [];
    const warnings: string[] = [];
    const want = JADWAL_COLUMNS.length;
    if (r.cells.length !== want) {
      rows.push({ line: r.line, kode: "", batchCode: "", skema: "", kota: "", outcome: "ditolak", reasons: [`Jumlah kolom ${r.cells.length}, seharusnya ${want}.`], warnings });
      continue;
    }
    const c = (f: (typeof JADWAL_COLUMNS)[number]["field"]) => r.cells[idx[f]] as string;
    const text = (f: (typeof JADWAL_COLUMNS)[number]["field"], label: string, max: number): string | null => {
      const v = normalisasiSel(c(f));
      if (v !== null && v.length > max) { reasons.push(`${label} lebih dari ${max} karakter.`); return null; }
      return v;
    };
    const kode = normalisasiSel(c("kode"));
    if (kode === null) reasons.push("KODE wajib diisi.");
    else if (!KODE_RE.test(kode)) reasons.push(`KODE "${kode.slice(0, 40)}" tidak sah (huruf/angka/._-, 2–40 karakter).`);
    const batchCode = text("batchCode", "Kode batch", LIM.batchCode) ?? "";
    const program = text("program", "Program", LIM.program) ?? "";
    const skema = text("skema", "Skema", LIM.skema) ?? "";
    const kota = text("kota", "Kota", LIM.kota) ?? "";
    const st = parseManualStatus(c("manualStatus"));
    if (!st.ok) reasons.push(st.reason);
    const co = parseCutoffWib(c("cutoffAt"));
    if (!co.ok) reasons.push(co.reason);
    const url = validateRegistrationUrl(c("registrationUrl"));
    if (!url.ok) reasons.push(url.reason);
    const trainingDates = text("trainingDates", "Tanggal diklat", LIM.text);
    const durationText = text("durationText", "Durasi & jam diklat", LIM.text);
    const examDate = text("examDate", "Tanggal uji kompetensi", LIM.text);
    const examLocation = text("examLocation", "Lokasi uji", LIM.text);
    const method = text("method", "Metode", LIM.text);
    const priceText = text("priceText", "Investasi", LIM.text);
    const dpText = text("dpText", "DP", LIM.text);
    const quotaText = text("quotaText", "Kuota", LIM.quota);
    const flyerRef = text("flyerRef", "Flyer", LIM.text);
    const internalNote = text("internalNote", "Catatan internal", LIM.note);

    const key = { kode: kode ?? "", batchCode, skema, kota };
    if (reasons.length === 0 && kode !== null) {
      const k = batchKey(key);
      const prev = seen.get(k);
      if (prev !== undefined) reasons.push(`Duplikat dengan baris ${prev} (KODE, Kode batch, Skema, dan Kota yang sama).`);
      else seen.set(k, r.line);
    }
    if (reasons.length > 0 || !st.ok || !co.ok || !url.ok || kode === null) {
      rows.push({ line: r.line, ...key, outcome: "ditolak", reasons, warnings });
      continue;
    }
    const isSample = /^contoh/i.test(kode) || /^contoh/i.test(batchCode); // KODE atau kode batch berawalan CONTOH (template pemilik: KODE=CONTOH, batch CONTOH-001)
    if (isSample) warnings.push("Baris CONTOH: tidak pernah ditawarkan di production.");
    if (st.value === "buka") {
      if (co.value === null) warnings.push("Status Buka tanpa cut-off: batch tidak akan pernah ditawarkan.");
      else if (co.value.getTime() <= now.getTime()) warnings.push("Cut-off sudah lewat: batch tidak akan ditawarkan.");
      const missing = [["investasi", priceText], ["DP", dpText], ["link pendaftaran", url.value], ["tanggal diklat", trainingDates]].filter(([, v]) => v === null).map(([n]) => n);
      if (missing.length > 0) warnings.push(`Data penawaran belum lengkap (${missing.join(", ")}); AI akan eskalasi untuk bagian itu.`);
    }
    const data: JadwalInput = {
      kode, batchCode, program, skema, kota, manualStatus: st.value, cutoffAt: co.value,
      trainingDates, durationText, examDate, examLocation, method, priceText, dpText, quotaText, registrationUrl: url.value, flyerRef, internalNote, isSample,
    };
    rows.push({ line: r.line, ...key, outcome: "diterima", reasons, warnings, data });
    accepted.push(data);
  }
  return { rows, accepted };
}
