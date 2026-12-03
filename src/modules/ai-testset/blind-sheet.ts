/**
 * Lembar uji BUTA (Tahap 4 butir 14, B14-2; D-21, D-32/D-33, G4-A05). Membaca soal (ID, Paket_jadwal, Riwayat, Pesan_pelanggan) dari lembar xlsx/csv dan MENGISI jawaban model
 * (Jawaban_model, Aksi_model, Tag_model, Catatan_pelaksana + Model/Pengaturan/Tanggal_uji) tanpa mengubah apa pun selain sel isian.
 *
 * Kunci jawaban TIDAK ada di repository dan tidak boleh dibaca harness (D-33). Penegakan di sini, berlapis:
 *  1. nama berkas yang berpola kunci/penilaian ditolak sebelum dibuka (`assertNotKeyFileName`);
 *  2. nama sheet atau judul kolom yang berpola kunci/penilaian ditolak (`Aksi_diharapkan`, `Wajib_ada`, `Dilarang`, dst.) — lembar yang MEMUAT kunci tidak dijalankan;
 *  3. modul ini tidak memakai `node:fs`: byte diberikan pemanggil (tes statis menegakkan), jadi tidak ada jalur baca-berkas-sendiri.
 * Jujur & terbatas: pola nama kolom bersifat heuristik atas judul kolom; kunci yang disamarkan di sel isi (bukan judul) tidak terdeteksi. Pengaman utama tetap = kunci di luar repository.
 */
import { createHash } from "node:crypto";
import { TestsetError } from "./errors";
import { parseCsv, serializeCsv } from "./csv";
import { gridOf, openWorkbook, readSharedStrings, replaceSheetCells, type CellWrite, type Grid, type SheetRef } from "./xlsx";

export type Paket = "NYATA" | "FIKTIF";
export type BlindCase = { id: string; paket: Paket; riwayat: string; pesan: string; row: number };
export type SheetMeta = { model: string; pengaturan: string; tanggalUji: string };
export type Jadwal = { header: string[]; rows: Array<Record<string, string>> };
export type BlindSheet = { format: "xlsx" | "csv"; sha256: string; meta: SheetMeta; cases: BlindCase[]; jadwalFiktif: Jadwal | null; alreadyAnswered: number; warnings: string[] };
export type AnswerFill = { id: string; jawaban: string; aksi?: string; tag?: string; catatan?: string };
export type FillInput = { meta?: Partial<SheetMeta>; answers: AnswerFill[] };

export const LIMITS = { maxCases: 1000, maxIdChars: 32, maxMessageChars: 4000, maxContextChars: 4000, maxJadwalRows: 200 } as const;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;
const norm = (s: string) => s.normalize("NFKC").toLowerCase().trim().replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, "").replace(/_+/g, "_").replace(/^_|_$/g, "");

/** Judul kolom/sheet yang menandakan kunci jawaban atau penilaian (D-33). Dicocokkan pada bentuk ternormalisasi. */
const FORBIDDEN_TITLE = /(^|_)(diharapkan|kunci|wajib_ada|dilarang|rubrik|skor|penilaian)(_|$)|^nilai$|^jawaban_(benar|ideal)$/;
export const isKeyTitle = (s: string) => FORBIDDEN_TITLE.test(norm(s));
/** Judul kolom kunci termasuk yang diberi keterangan dalam kurung ("Aksi_diharapkan (diisi auditor …)"): bagian sebelum "(" ikut diperiksa. */
export const isKeyHeaderCell = (s: string) => isKeyTitle(s) || isKeyTitle(s.split("(")[0] ?? "");
/** Nama berkas kunci/penilaian (set-uji-ai-*, penilaian-*, memuat 'kunci') ditolak SEBELUM dibuka. */
export function assertNotKeyFileName(fileName: string): void {
  const base = (fileName.split(/[\\/]/).pop() ?? "").toLowerCase();
  if (/^set-uji-ai-/.test(base) || /^penilaian[-_.]/.test(base) || /(^|[-_.])kunci([-_.]|$)/.test(base))
    throw new TestsetError("berkas_kunci_ditolak", "nama berkas berpola kunci jawaban/penilaian; harness hanya memegang lembar buta (D-33)");
}

type Cols = { id: number; paket: number; riwayat: number | null; pesan: number; jawaban: number; aksi: number | null; tag: number | null; catatan: number | null };
type Pos = { row: number; col: number } | null;
type Located = { headerRow: number; cols: Cols; metaPos: Record<keyof SheetMeta, Pos>; extraHeaders: string[] };
const cell = (g: Grid, r: number, c: number) => (g[r]?.[c] ?? "").trim();

function locate(grid: Grid): Located {
  const bad = (d: string) => new TestsetError("struktur_tidak_valid", d);
  let headerRow = -1;
  for (let r = 0; r < Math.min(grid.length, 12); r++) {
    const ns = (grid[r] ?? []).map(norm);
    if (ns.includes("id") && ns.includes("pesan_pelanggan")) { headerRow = r; break; }
  }
  if (headerRow < 0) throw bad("baris judul (ID, Pesan_pelanggan, …) tidak ditemukan pada 12 baris pertama");
  const headers = (grid[headerRow] ?? []).map(norm);
  const find = (pred: (h: string) => boolean, label: string): number | null => {
    const hits = headers.flatMap((h, i) => (h && pred(h) ? [i] : []));
    if (hits.length > 1) throw bad(`kolom ${label} ganda`);
    return hits[0] ?? null;
  };
  const req = (v: number | null, label: string) => { if (v === null) throw bad(`kolom ${label} tidak ada`); return v; };
  const cols: Cols = {
    id: req(find((h) => h === "id", "ID"), "ID"), paket: req(find((h) => h === "paket_jadwal", "Paket_jadwal"), "Paket_jadwal"),
    riwayat: find((h) => h.startsWith("riwayat"), "Riwayat"), pesan: req(find((h) => h === "pesan_pelanggan", "Pesan_pelanggan"), "Pesan_pelanggan"),
    jawaban: req(find((h) => h.startsWith("jawaban_model"), "Jawaban_model"), "Jawaban_model"), aksi: find((h) => h === "aksi_model", "Aksi_model"),
    tag: find((h) => h === "tag_model", "Tag_model"), catatan: find((h) => h.startsWith("catatan_pelaksana"), "Catatan_pelaksana"),
  };
  const known = new Set(Object.values(cols).filter((v): v is number => v !== null));
  const extraHeaders = (grid[headerRow] ?? []).flatMap((h, i) => (h.trim() && !known.has(i) ? [h.trim()] : []));
  const metaPos: Located["metaPos"] = { model: null, pengaturan: null, tanggalUji: null };
  for (let r = 0; r < headerRow; r++) {
    (grid[r] ?? []).forEach((v, c) => {
      const t = v.trim();
      if (!t.endsWith(":")) return;
      const k = norm(t.slice(0, -1));
      const key = k === "model" ? "model" : k === "pengaturan" ? "pengaturan" : k === "tanggal_uji" ? "tanggalUji" : null;
      if (key && !metaPos[key]) metaPos[key] = { row: r, col: c + 1 };
    });
  }
  return { headerRow, cols, metaPos, extraHeaders };
}

/** `headerRow: true` = baris judul tabel yang sudah dikenali (tanpa batas panjang: judul kunci panjang tetap ditolak); false = baris pertama sheet lain (bisa teks bebas ⇒ hanya sel ≤ 48 karakter). */
function assertNoKeyHeaders(where: string, header: string[], headerRow = false) {
  const hits = header.map((h) => h.trim()).filter((h) => h.length > 0 && (headerRow || h.length <= 48) && isKeyHeaderCell(h));
  if (hits.length) throw new TestsetError("kolom_kunci_ditolak", `${where} memuat kolom kunci/penilaian (${hits.join(", ")}); lembar yang memuat kunci tidak boleh dijalankan (D-33)`);
}

type Analysis = { format: "xlsx" | "csv"; sha256: string; grid: Grid; located: Located; jadwal: Jadwal | null; warnings: string[]; workbook?: ReturnType<typeof openWorkbook>; lembar?: SheetRef; csv?: ReturnType<typeof parseCsv> };

function analyze(bytes: Uint8Array, fileName: string): Analysis {
  assertNotKeyFileName(fileName);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const warnings: string[] = [];
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isOle = [0xd0, 0xcf, 0x11, 0xe0].every((v, i) => bytes[i] === v);
  if (isOle) throw new TestsetError("format_tidak_didukung", "format .xls lama/terproteksi tidak didukung; simpan sebagai .xlsx atau .csv");
  if (isZip) {
    const wb = openWorkbook(bytes);
    const shared = readSharedStrings(wb.files);
    const grids = new Map<string, Grid>();
    for (const s of wb.sheets) {
      if (isKeyTitle(s.name)) throw new TestsetError("kolom_kunci_ditolak", `sheet "${s.name}" berpola kunci/penilaian (D-33)`);
      grids.set(s.name, gridOf(wb, s, shared));
    }
    for (const [name, g] of grids) { const first = g.find((r) => r.some((c) => c.trim())); if (first) assertNoKeyHeaders(`sheet "${name}"`, first); }
    const lembar = wb.sheets.find((s) => norm(s.name) === "lembar_jawaban");
    if (!lembar) throw new TestsetError("struktur_tidak_valid", `sheet "Lembar_Jawaban" tidak ada (ada: ${wb.sheets.map((s) => s.name).join(", ")})`);
    const grid = grids.get(lembar.name)!;
    const located = locate(grid);
    assertNoKeyHeaders('sheet "Lembar_Jawaban"', grid[located.headerRow] ?? [], true);
    const js = wb.sheets.find((s) => norm(s.name) === "jadwal_fiktif");
    let jadwal: Jadwal | null = null;
    if (js) {
      const g = grids.get(js.name)!;
      const hr = g.findIndex((r) => r.some((c) => c.trim()));
      if (hr >= 0) {
        const header = (g[hr] ?? []).map((h) => h.trim());
        const rows = g.slice(hr + 1).filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(header.flatMap((h, i) => (h ? [[h, (r[i] ?? "").trim()] as const] : []))));
        if (rows.length > LIMITS.maxJadwalRows) throw new TestsetError("terlalu_besar", `jadwal melebihi ${LIMITS.maxJadwalRows} baris`);
        const numeric = rows.reduce((n, r) => n + Object.values(r).filter((v) => /^\d{5}(\.\d+)?$/.test(v)).length, 0);
        if (numeric) warnings.push(`jadwal: ${numeric} sel berupa angka 5 digit (mungkin tanggal serial Excel); tidak dikonversi — periksa`);
        jadwal = { header: header.filter(Boolean), rows };
      }
    }
    return { format: "xlsx", sha256, grid, located, jadwal, warnings, workbook: wb, lembar };
  }
  if (/\.xlsx$/i.test(fileName)) throw new TestsetError("format_tidak_didukung", "ekstensi .xlsx tetapi isi bukan xlsx (bukan zip)");
  const csv = parseCsv(bytes);
  const located = locate(csv.grid);
  assertNoKeyHeaders("CSV", csv.grid[located.headerRow] ?? [], true);
  warnings.push("CSV tidak memuat jadwal FIKTIF; soal Paket_jadwal FIKTIF memerlukan jadwal dari sumber lain");
  return { format: "csv", sha256, grid: csv.grid, located, jadwal: null, warnings, csv };
}

const metaOf = (a: Analysis): SheetMeta => {
  const get = (p: Pos) => (p ? cell(a.grid, p.row, p.col) : "");
  return { model: get(a.located.metaPos.model), pengaturan: get(a.located.metaPos.pengaturan), tanggalUji: get(a.located.metaPos.tanggalUji) };
};

function casesOf(a: Analysis): { cases: BlindCase[]; answered: number } {
  const { cols, headerRow } = a.located;
  const cases: BlindCase[] = [], issues: string[] = [], seen = new Set<string>();
  let answered = 0;
  for (let r = headerRow + 1; r < a.grid.length; r++) {
    const row = a.grid[r] ?? [];
    const used = [cols.id, cols.paket, cols.riwayat, cols.pesan].filter((c): c is number => c !== null);
    if (used.every((c) => !(row[c] ?? "").trim())) continue; // baris kosong (isian jawaban sendirian tidak membuat soal)
    const at = `baris ${r + 1}`;
    const id = cell(a.grid, r, cols.id), paket = cell(a.grid, r, cols.paket).toUpperCase(), pesan = cell(a.grid, r, cols.pesan);
    const riwayat = cols.riwayat === null ? "" : cell(a.grid, r, cols.riwayat);
    if (!ID_RE.test(id)) { issues.push(`${at}: ID tidak sah`); continue; }
    if (seen.has(id)) { issues.push(`${at}: ID ganda (${id})`); continue; }
    seen.add(id);
    if (paket !== "NYATA" && paket !== "FIKTIF") { issues.push(`${at} (${id}): Paket_jadwal harus NYATA/FIKTIF`); continue; }
    if (!pesan) { issues.push(`${at} (${id}): Pesan_pelanggan kosong`); continue; }
    if (pesan.length > LIMITS.maxMessageChars) { issues.push(`${at} (${id}): pesan > ${LIMITS.maxMessageChars} karakter`); continue; }
    if (riwayat.length > LIMITS.maxContextChars) { issues.push(`${at} (${id}): riwayat > ${LIMITS.maxContextChars} karakter`); continue; }
    if (cell(a.grid, r, cols.jawaban)) answered++;
    cases.push({ id, paket, riwayat, pesan, row: r + 1 });
    if (cases.length > LIMITS.maxCases) throw new TestsetError("terlalu_besar", `lebih dari ${LIMITS.maxCases} soal`);
  }
  if (issues.length) throw new TestsetError("soal_tidak_valid", `${issues.length} soal tidak sah`, issues);
  if (!cases.length) throw new TestsetError("soal_tidak_valid", "tidak ada soal");
  return { cases, answered };
}

/** Baca lembar buta. `fileName` hanya dipakai untuk penolakan nama kunci dan deteksi format; isi diberikan sebagai byte (modul ini tidak membaca berkas). */
export function parseBlindSheet(bytes: Uint8Array, fileName: string): BlindSheet {
  const a = analyze(bytes, fileName);
  const { cases, answered } = casesOf(a);
  const warnings = [...a.warnings];
  if (a.located.extraHeaders.length) warnings.push(`kolom tidak dikenal diabaikan: ${a.located.extraHeaders.join(", ")}`);
  if (answered) warnings.push(`${answered} soal sudah berisi Jawaban_model (akan ditimpa bila diisi ulang)`);
  if (cases.some((c) => c.paket === "FIKTIF") && !a.jadwal) warnings.push("ada soal FIKTIF tetapi sheet Jadwal_FIKTIF tidak ada");
  return { format: a.format, sha256: a.sha256, meta: metaOf(a), cases, jadwalFiktif: a.jadwal, alreadyAnswered: answered, warnings };
}

const clean = (s: string) => s.replace(/\r\n?/g, "\n");

/** Isi jawaban ke SALINAN lembar (xlsx: hanya sel isian; sheet/gaya lain utuh. csv: tulis ulang dengan netralisasi rumus). Mengembalikan byte baru. */
export function fillBlindSheet(bytes: Uint8Array, fileName: string, input: FillInput): { format: "xlsx" | "csv"; bytes: Uint8Array } {
  const a = analyze(bytes, fileName);
  const { cases } = casesOf(a);
  const byId = new Map(cases.map((c) => [c.id, c] as const));
  const { cols, metaPos } = a.located;
  const issues: string[] = [];
  const seen = new Set<string>();
  const writes: CellWrite[] = [];
  const put = (row0: number, col0: number | null, label: string, v: string | undefined, id: string) => {
    if (v === undefined) return;
    if (col0 === null) { issues.push(`${id}: kolom ${label} tidak ada pada lembar`); return; }
    writes.push({ row: row0 + 1, col: col0 + 1, text: clean(v) });
  };
  for (const ans of input.answers) {
    const c = byId.get(ans.id);
    if (!c) { issues.push(`ID tidak ada pada lembar: ${ans.id}`); continue; }
    if (seen.has(ans.id)) { issues.push(`jawaban ganda untuk ${ans.id}`); continue; }
    seen.add(ans.id);
    put(c.row - 1, cols.jawaban, "Jawaban_model", ans.jawaban, ans.id);
    put(c.row - 1, cols.aksi, "Aksi_model", ans.aksi, ans.id);
    put(c.row - 1, cols.tag, "Tag_model", ans.tag, ans.id);
    put(c.row - 1, cols.catatan, "Catatan_pelaksana", ans.catatan, ans.id);
  }
  for (const k of ["model", "pengaturan", "tanggalUji"] as const) {
    const v = input.meta?.[k];
    if (v === undefined) continue;
    const p = metaPos[k];
    if (!p) issues.push(`isian ${k} tidak punya sel pada lembar`); else writes.push({ row: p.row + 1, col: p.col + 1, text: clean(v) });
  }
  const tooLong = writes.filter((w) => w.text.length > 20000);
  if (tooLong.length) issues.push(`${tooLong.length} isian melebihi 20000 karakter`);
  if (issues.length) throw new TestsetError("isian_tidak_valid", `${issues.length} isian tidak sah`, issues);

  if (a.format === "xlsx") return { format: "xlsx", bytes: replaceSheetCells(a.workbook!, a.lembar!, writes) };
  const grid = a.grid.map((r) => [...r]);
  const answerCols = new Set([cols.jawaban, cols.aksi, cols.tag, cols.catatan].filter((c): c is number => c !== null));
  for (const w of writes) { const r = (grid[w.row - 1] ??= []); while (r.length < w.col) r.push(""); r[w.col - 1] = w.text; }
  const width = Math.max(...grid.map((r) => r.length));
  for (const r of grid) while (r.length < width) r.push("");
  const text = serializeCsv(grid, a.csv!.delimiter, a.csv!.bom, (_r, c) => answerCols.has(c) && _r > a.located.headerRow);
  return { format: "csv", bytes: new TextEncoder().encode(text) };
}
