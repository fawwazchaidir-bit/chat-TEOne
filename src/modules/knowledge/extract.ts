import { extractDocx } from "./docx";
import { ExtractError } from "./errors";
import { MAX_FILE_BYTES, MAX_TEXT_CHARS, type KnowledgeKind } from "./limits";
import { extractPdf } from "./pdf";
import { normalizeText } from "./text";

export type Extracted = { text: string; pages: number | null; removedHidden: number };

/** Teks mentah → teks bersih. Dipakai bersama oleh teks langsung dan hasil ekstraksi berkas. */
export function finalizeText(raw: string, pages: number | null): Extracted {
  const { text, removedHidden } = normalizeText(raw);
  if (text.length === 0) throw new ExtractError("tanpa_teks");
  if (text.length > MAX_TEXT_CHARS) throw new ExtractError("terlalu_panjang", String(text.length));
  return { text, pages, removedHidden };
}

/** Ekstraksi dari byte berkas. `teks` (diketik langsung) diproses lewat `extractTyped`. */
export async function extractFromBytes(kind: Exclude<KnowledgeKind, "teks">, bytes: Uint8Array): Promise<Extracted> {
  if (bytes.length > MAX_FILE_BYTES) throw new ExtractError("terlalu_besar");
  if (bytes.length === 0) throw new ExtractError("tanpa_teks");
  if (kind === "txt") {
    if (bytes.includes(0)) throw new ExtractError("format_tidak_valid", "byte NUL (bukan teks)");
    let s: string;
    try { s = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw new ExtractError("format_tidak_valid", "bukan UTF-8"); }
    return finalizeText(s, null);
  }
  if (kind === "docx") return finalizeText(extractDocx(bytes), null);
  const r = await extractPdf(bytes);
  return finalizeText(r.text, r.pages);
}

export const extractTyped = (text: string): Extracted => finalizeText(text, null);
