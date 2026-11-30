/**
 * Pembaca DOCX tanpa dependensi (ADR-0016). Hanya `word/document.xml` yang dibaca (teks isi); header, footer, catatan kaki, komentar, dan perubahan
 * terlacak yang dihapus TIDAK dibaca. Pertahanan: hasil dekompresi dibatasi keras oleh zlib (`maxOutputLength`), ZIP64/terenkripsi/metode lain ditolak,
 * dan XML tidak diurai oleh parser XML (tidak ada ekspansi entitas/DTD).
 */
import { inflateRawSync } from "node:zlib";
import { ExtractError } from "./errors";
import { MAX_DOCX_XML_BYTES } from "./limits";

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const SIG_EOCD = 0x06054b50, SIG_CD = 0x02014b50, SIG_LOCAL = 0x04034b50;
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** Baca satu entri ZIP berdasarkan nama persis. Mengembalikan null bila tidak ada. */
export function readZipEntry(buf: Uint8Array, wanted: string, maxOut: number): Uint8Array | null {
  const bad = () => new ExtractError("format_tidak_valid", "zip");
  if (buf.length < 22) throw bad();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (u32(buf, i) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw bad();
  const total = u16(buf, eocd + 10), cdSize = u32(buf, eocd + 12), cdOff = u32(buf, eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) throw new ExtractError("tidak_didukung", "zip64");
  if (cdOff + cdSize > buf.length) throw bad();
  let p = cdOff;
  for (let n = 0; n < total; n++) {
    if (p + 46 > buf.length || u32(buf, p) !== SIG_CD) throw bad();
    const flags = u16(buf, p + 8), method = u16(buf, p + 10), comp = u32(buf, p + 20), nameLen = u16(buf, p + 28), extraLen = u16(buf, p + 30), commentLen = u16(buf, p + 32), local = u32(buf, p + 42);
    if (p + 46 + nameLen > buf.length) throw bad();
    const name = new TextDecoder("utf-8").decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name !== wanted) continue;
    if (flags & 1) throw new ExtractError("terenkripsi");
    if (comp === 0xffffffff) throw new ExtractError("tidak_didukung", "zip64");
    if (local + 30 > buf.length || u32(buf, local) !== SIG_LOCAL) throw bad();
    const start = local + 30 + u16(buf, local + 26) + u16(buf, local + 28);
    if (start + comp > buf.length) throw bad();
    const data = buf.subarray(start, start + comp);
    if (method === 0) {
      if (data.length > maxOut) throw new ExtractError("terlalu_besar", "dekompresi");
      return data;
    }
    if (method !== 8) throw new ExtractError("tidak_didukung", "metode kompresi");
    try {
      return inflateRawSync(data, { maxOutputLength: maxOut });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw new ExtractError("terlalu_besar", "dekompresi");
      throw bad();
    }
  }
  return null;
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decodeXmlEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, g: string) => {
    if (g.startsWith("#x")) { const cp = parseInt(g.slice(2), 16); return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ""; }
    if (g.startsWith("#")) { const cp = parseInt(g.slice(1), 10); return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ""; }
    return ENTITY[g] ?? m;
  });
}

/** Teks dari word/document.xml: satu baris per paragraf; teks tersembunyi (`w:vanish`) dan teks yang dihapus (`w:delText`) dilewati. */
export function textFromDocumentXml(xml: string): string {
  const paras: string[] = [];
  for (const para of xml.split(/<\/w:p>/)) {
    let line = "";
    const runRe = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g;
    for (let m = runRe.exec(para); m; m = runRe.exec(para)) {
      const run = m[1]!;
      if (/<w:vanish(?![A-Za-z])(?!\s[^>]*w:val="(?:0|false)")/.test(run)) continue;
      const tokRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\b[^>]*\/?>|<w:cr\s*\/>/g;
      for (let t = tokRe.exec(run); t; t = tokRe.exec(run)) {
        if (t[1] !== undefined) line += decodeXmlEntities(t[1]);
        else if (t[0].startsWith("<w:tab")) line += "\t";
        else line += "\n";
      }
    }
    paras.push(line);
  }
  return paras.join("\n");
}

export function extractDocx(bytes: Uint8Array): string {
  if (OLE_MAGIC.every((v, i) => bytes[i] === v)) throw new ExtractError("terenkripsi", "OLE (DOCX terproteksi atau format .doc lama)");
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new ExtractError("format_tidak_valid", "bukan zip");
  const xml = readZipEntry(bytes, "word/document.xml", MAX_DOCX_XML_BYTES);
  if (!xml) throw new ExtractError("format_tidak_valid", "word/document.xml tidak ada");
  return textFromDocumentXml(new TextDecoder("utf-8").decode(xml));
}
