/** CSV (RFC 4180) untuk lembar uji (B14-2): pembaca tahan (BOM, CRLF, tanda kutip, baris baru dalam sel, pemisah , ; atau tab) dan penulis yang menetralkan injeksi rumus. */
import { TestsetError } from "./errors";

export const CSV_LIMITS = { maxBytes: 4 * 1024 * 1024, maxRows: 5000, maxCols: 64, maxCellChars: 20000 } as const;
export type CsvParsed = { grid: string[][]; delimiter: "," | ";" | "\t"; bom: boolean };

function detectDelimiter(text: string): "," | ";" | "\t" {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  let inQ = false; const n = { ",": 0, ";": 0, "\t": 0 };
  for (const ch of first) { if (ch === '"') inQ = !inQ; else if (!inQ && ch in n) n[ch as keyof typeof n]++; }
  return n[";"] > n[","] && n[";"] >= n["\t"] ? ";" : n["\t"] > n[","] ? "\t" : ",";
}

export function parseCsv(bytes: Uint8Array): CsvParsed {
  if (bytes.length > CSV_LIMITS.maxBytes) throw new TestsetError("terlalu_besar", `CSV melebihi ${CSV_LIMITS.maxBytes} byte`);
  let text: string;
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf; // dideteksi dari byte: TextDecoder membuang BOM sendiri
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw new TestsetError("csv_tidak_valid", "bukan UTF-8"); }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // BOM ganda (jarang)
  if (text.includes("\0")) throw new TestsetError("csv_tidak_valid", "mengandung karakter NUL");
  const delimiter = detectDelimiter(text);
  const grid: string[][] = [];
  let row: string[] = [], cell = "", inQ = false, i = 0;
  const endCell = () => { if (cell.length > CSV_LIMITS.maxCellChars) throw new TestsetError("terlalu_besar", "sel CSV terlalu panjang"); row.push(cell); cell = ""; if (row.length > CSV_LIMITS.maxCols) throw new TestsetError("terlalu_besar", "kolom CSV terlalu banyak"); };
  const endRow = () => { endCell(); grid.push(row); row = []; if (grid.length > CSV_LIMITS.maxRows) throw new TestsetError("terlalu_besar", "baris CSV terlalu banyak"); };
  for (; i < text.length; i++) {
    const ch = text[i]!;
    if (inQ) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += ch;
    } else if (ch === '"' && cell === "") inQ = true;
    else if (ch === delimiter) endCell();
    else if (ch === "\r") { if (text[i + 1] === "\n") i++; endRow(); }
    else if (ch === "\n") endRow();
    else cell += ch;
  }
  if (inQ) throw new TestsetError("csv_tidak_valid", "tanda kutip tidak ditutup");
  if (cell !== "" || row.length) endRow();
  while (grid.length && grid[grid.length - 1]!.every((c) => c === "")) grid.pop();
  return { grid, delimiter, bom };
}

/** Sel yang diawali = + - @ (atau tab/CR) dapat dijalankan Excel sebagai rumus ⇒ diberi awalan ' (netral, terlihat). Hanya dipakai pada keluaran CSV. */
export const neutralizeFormula = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

export function serializeCsv(grid: string[][], delimiter: "," | ";" | "\t", bom: boolean, neutralizeCells?: (r: number, c: number) => boolean): string {
  const q = (s: string) => (s.includes('"') || s.includes(delimiter) || /[\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = grid.map((r, ri) => r.map((c, ci) => q(neutralizeCells?.(ri, ci) ? neutralizeFormula(c) : c)).join(delimiter));
  return (bom ? "﻿" : "") + lines.join("\r\n") + "\r\n";
}
