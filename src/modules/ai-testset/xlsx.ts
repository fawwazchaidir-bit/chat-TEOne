/**
 * Pembaca/penambal xlsx tanpa dependensi (B14-2). Hanya yang dibutuhkan lembar uji: daftar sheet, string bersama, teks sel, dan PENAMBALAN sel (inlineStr) pada sheet tertentu
 * dengan mempertahankan semua sheet/gaya/entri lain apa adanya. XML tidak diurai oleh parser XML (tanpa ekspansi entitas/DTD); ukuran baris/kolom/teks dibatasi.
 */
import { TestsetError } from "./errors";
import { readZip, writeZip, type ZipEntry } from "./zip";

export const XLSX_LIMITS = { maxRows: 5000, maxCols: 64, maxCellChars: 20000, maxSharedStrings: 100000 } as const;
export type Grid = string[][]; // dense; grid[r-1][c-1]
export type SheetRef = { name: string; path: string };

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, g: string) => {
    if (g.startsWith("#x") || g.startsWith("#")) { const cp = g.startsWith("#x") ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10); return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ""; }
    return ENTITY[g] ?? m;
  });
}
/** Karakter yang tidak sah di XML 1.0 dibuang; surrogat yatim dibersihkan; baris baru dinormalkan ke \n. */
export function cleanXmlText(s: string): string {
  let out = "";
  for (const ch of s.replace(/\r\n?/g, "\n").toWellFormed()) {
    const c = ch.codePointAt(0)!;
    if ((c < 0x20 && c !== 0x09 && c !== 0x0a) || c === 0xfffe || c === 0xffff) continue; // tidak sah di XML 1.0
    out += ch;
  }
  return out;
}
export const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`(?:^|\\s)${name.replace(/[:.]/g, "\\$&")}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? decodeXml(m[1] ?? m[2] ?? "") : null;
};
const colNum = (letters: string) => { let n = 0; for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64); return n; };
export const colLetters = (n: number) => { let s = ""; for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s; return s; };


export type Elem = { attrs: string; body: string | undefined; raw: string };
/**
 * Pemindai elemen LINEAR (tanpa regex lazy lintas-akhir-string): tiap elemen `<name …>…</name>` atau `<name …/>` dibaca dengan `indexOf` yang hanya maju. Elemen tak bertutup ⇒ galat
 * (gagal-tertutup), bukan pemindaian ulang sampai akhir berkas (lembar buatan dengan ribuan `<row` tak bertutup dahulu menggantung CLI). Nama didahului batas (`<row` bukan `<rowBreaks`).
 */
export function* elements(xml: string, name: string): Generator<Elem> {
  const open = `<${name}`, close = `</${name}>`;
  let pos = 0;
  for (;;) {
    const i = xml.indexOf(open, pos);
    if (i < 0) return;
    const next = xml[i + open.length];
    if (next === undefined || !(next === ">" || next === "/" || /\s/.test(next))) { pos = i + open.length; continue; }
    const gt = xml.indexOf(">", i + open.length);
    if (gt < 0) throw new TestsetError("struktur_tidak_valid", `elemen <${name}> tidak bertutup`);
    if (xml[gt - 1] === "/") { yield { attrs: xml.slice(i + open.length, gt - 1), body: undefined, raw: xml.slice(i, gt + 1) }; pos = gt + 1; continue; }
    const end = xml.indexOf(close, gt + 1);
    if (end < 0) throw new TestsetError("struktur_tidak_valid", `elemen <${name}> tidak bertutup`);
    yield { attrs: xml.slice(i + open.length, gt), body: xml.slice(gt + 1, end), raw: xml.slice(i, end + close.length) };
    pos = end + close.length;
  }
}
/** Buang semua elemen `name` (dengan isinya) secara linear. */
function stripElements(xml: string, name: string): string {
  let out = "", last = 0;
  for (const e of elements(xml, name)) { const at = xml.indexOf(e.raw, last); out += xml.slice(last, at); last = at + e.raw.length; }
  return out + xml.slice(last);
}

/** Gabungan semua <t> (tanpa fonetik <rPh>) pada satu <si>/<is>. */
function textOfRich(body: string): string {
  const clean = stripElements(body, "rPh").replace(/<phoneticPr\b[^>]*\/>/g, "");
  let out = "";
  for (const e of elements(clean, "t")) if (e.body !== undefined) out += decodeXml(e.body);
  return out;
}

export function listSheets(files: Map<string, Uint8Array>): SheetRef[] {
  const text = (n: string) => { const d = files.get(n); return d ? new TextDecoder().decode(d) : null; };
  const wb = text("xl/workbook.xml");
  if (!wb) throw new TestsetError("struktur_tidak_valid", "xl/workbook.xml tidak ada (bukan xlsx)");
  const rels = text("xl/_rels/workbook.xml.rels") ?? "";
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const id = attr(m[1]!, "Id"), t = attr(m[1]!, "Target");
    if (id && t) target.set(id, t.startsWith("/") ? t.slice(1) : `xl/${t}`.replace(/\/\.\//g, "/"));
  }
  const out: SheetRef[] = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const name = attr(m[1]!, "name"), rid = /\b\w+:id\s*=\s*"([^"]*)"/.exec(m[1]!)?.[1];
    const path = rid ? target.get(rid) : undefined;
    if (name && path && files.has(path)) out.push({ name, path });
  }
  if (!out.length) throw new TestsetError("struktur_tidak_valid", "tidak ada sheet yang dapat dibaca");
  return out;
}

export function readSharedStrings(files: Map<string, Uint8Array>): string[] {
  const d = files.get("xl/sharedStrings.xml");
  if (!d) return [];
  const xml = new TextDecoder().decode(d);
  const out: string[] = [];
  for (const e of elements(xml, "si")) {
    out.push(e.body === undefined ? "" : textOfRich(e.body));
    if (out.length > XLSX_LIMITS.maxSharedStrings) throw new TestsetError("terlalu_besar", "terlalu banyak string bersama");
  }
  return out;
}

function cellText(attrs: string, body: string | undefined, shared: string[]): string {
  if (body === undefined) return "";
  const t = attr(attrs, "t");
  if (t === "inlineStr") { const is = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body); return is ? textOfRich(is[1]!) : ""; }
  const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
  if (!v) return "";
  const raw = decodeXml(v[1]!);
  if (t === "s") return shared[Number(raw)] ?? "";
  if (t === "b") return raw === "1" ? "TRUE" : "FALSE";
  return raw; // n / str / e / tanpa t: nilai apa adanya (angka tidak diformat ulang)
}

/** Sheet → grid padat. Sel di luar batas baris/kolom ⇒ galat (bukan dipotong diam-diam). */
export function sheetToGrid(xml: string, shared: string[]): Grid {
  if (!/<sheetData\b/.test(xml)) throw new TestsetError("struktur_tidak_valid", "sheet tanpa sheetData");
  const rows: Grid = [];
  let seqRow = 0;
  for (const rm of elements(xml, "row")) {
    seqRow = Number(attr(rm.attrs, "r") ?? seqRow + 1);
    if (!Number.isInteger(seqRow) || seqRow < 1 || seqRow > XLSX_LIMITS.maxRows) throw new TestsetError("terlalu_besar", `nomor baris ${seqRow} di luar batas ${XLSX_LIMITS.maxRows}`);
    if (rm.body === undefined) continue;
    let seqCol = 0;
    for (const cm of elements(rm.body, "c")) {
      const ref = /^([A-Z]{1,3})(\d{1,7})$/.exec(attr(cm.attrs, "r") ?? "");
      const col = ref ? colNum(ref[1]!) : seqCol + 1;
      seqCol = col;
      if (col < 1 || col > XLSX_LIMITS.maxCols) throw new TestsetError("terlalu_besar", `kolom ${col} di luar batas ${XLSX_LIMITS.maxCols}`);
      const text = cellText(cm.attrs, cm.body, shared);
      if (text.length > XLSX_LIMITS.maxCellChars) throw new TestsetError("terlalu_besar", `sel melebihi ${XLSX_LIMITS.maxCellChars} karakter`);
      while (rows.length < seqRow) rows.push([]);
      const r = rows[seqRow - 1]!;
      while (r.length < col) r.push("");
      r[col - 1] = text;
    }
  }
  return rows;
}

export type CellWrite = { row: number; col: number; text: string };
const newCell = (ref: string, style: string | null, text: string) =>
  `<c r="${ref}"${style !== null ? ` s="${escapeXml(style)}"` : ""} t="inlineStr"><is><t xml:space="preserve">${escapeXml(cleanXmlText(text))}</t></is></c>`;

/** Tambal sel pada sheet XML: sel ada ⇒ diganti (gaya `s` dipertahankan); sel/baris belum ada ⇒ disisipkan pada urutan yang benar. Selain itu byte-per-byte sama. */
export function patchSheetXml(xml: string, writes: CellWrite[]): string {
  if (!writes.length) return xml;
  for (const w of writes) {
    if (!Number.isInteger(w.row) || !Number.isInteger(w.col) || w.row < 1 || w.col < 1 || w.row > XLSX_LIMITS.maxRows || w.col > XLSX_LIMITS.maxCols) throw new TestsetError("isian_tidak_valid", `posisi sel tidak sah (${w.row},${w.col})`);
    if (w.text.length > XLSX_LIMITS.maxCellChars) throw new TestsetError("isian_tidak_valid", `isian melebihi ${XLSX_LIMITS.maxCellChars} karakter`);
  }
  const src = xml.replace(/<sheetData\s*\/>/, "<sheetData></sheetData>");
  const open = /<sheetData\b[^>]*>/.exec(src), close = src.lastIndexOf("</sheetData>");
  if (!open || close < 0) throw new TestsetError("struktur_tidak_valid", "sheet tanpa sheetData");
  const head = src.slice(0, open.index + open[0].length), tail = src.slice(close);
  const body = src.slice(open.index + open[0].length, close);
  const byRow = new Map<number, CellWrite[]>();
  for (const w of writes) byRow.set(w.row, [...(byRow.get(w.row) ?? []), w]);

  type RowTok = { num: number; raw: string };
  const rows: RowTok[] = [];
  let seq = 0;
  for (const m of elements(body, "row")) {
    seq = Number(attr(m.attrs, "r") ?? seq + 1);
    rows.push({ num: seq, raw: m.raw });
  }
  const patchRow = (tok: RowTok, ws: CellWrite[]): string => {
    const m = elements(tok.raw, "row").next().value as Elem;
    const rowAttrs = m.attrs;
    const cells: Array<{ col: number; raw: string; style: string | null }> = [];
    let seqCol = 0;
    for (const cm of elements(m.body ?? "", "c")) {
      const ref = /^([A-Z]{1,3})(\d{1,7})$/.exec(attr(cm.attrs, "r") ?? "");
      const col = ref ? colNum(ref[1]!) : seqCol + 1; seqCol = col;
      cells.push({ col, raw: cm.raw, style: attr(cm.attrs, "s") });
    }
    for (const w of ws) {
      const ref = `${colLetters(w.col)}${tok.num}`;
      const at = cells.findIndex((c) => c.col === w.col);
      const style = at >= 0 ? cells[at]!.style : null;
      const raw = newCell(ref, style, w.text);
      if (at >= 0) cells[at] = { col: w.col, raw, style };
      else { cells.push({ col: w.col, raw, style }); cells.sort((a, b) => a.col - b.col); }
    }
    return `<row${rowAttrs}>${cells.map((c) => c.raw).join("")}</row>`;
  };
  const out: RowTok[] = rows.map((t) => (byRow.has(t.num) ? { num: t.num, raw: patchRow(t, byRow.get(t.num)!) } : t));
  for (const [num, ws] of byRow) {
    if (rows.some((t) => t.num === num)) continue;
    const tok: RowTok = { num, raw: `<row r="${num}"></row>` };
    tok.raw = patchRow(tok, ws).replace("<row>", `<row r="${num}">`);
    const at = out.findIndex((t) => t.num > num);
    if (at < 0) out.push(tok); else out.splice(at, 0, tok);
  }
  return head + out.map((t) => t.raw).join("") + tail;
}

/** Paket: baca berkas xlsx → sheet + grid. */
export type Workbook = { entries: ZipEntry[]; files: Map<string, Uint8Array>; sheets: SheetRef[] };
export function openWorkbook(bytes: Uint8Array): Workbook {
  const entries = readZip(bytes);
  const files = new Map(entries.map((e) => [e.name, e.data] as const));
  return { entries, files, sheets: listSheets(files) };
}
export const gridOf = (wb: Workbook, sheet: SheetRef, shared = readSharedStrings(wb.files)) => sheetToGrid(new TextDecoder().decode(wb.files.get(sheet.path)!), shared);

export function replaceSheetCells(wb: Workbook, sheet: SheetRef, writes: CellWrite[]): Uint8Array {
  const xml = new TextDecoder().decode(wb.files.get(sheet.path)!);
  const patched = new TextEncoder().encode(patchSheetXml(xml, writes));
  return writeZip(wb.entries.map((e) => (e.name === sheet.path ? { name: e.name, data: patched } : e)));
}
