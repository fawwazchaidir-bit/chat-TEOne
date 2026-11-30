import { MAX_TEXT_CHARS } from "./limits";

/**
 * Karakter yang dibuang dari teks knowledge. Alasan keamanan: karakter tak terlihat (lebar-nol, arah teks, "tag" Unicode, kontrol) dapat menyelundupkan
 * instruksi ke model tanpa terlihat peninjau. Daftar rentang kode (bukan karakter literal) agar berkas sumber tidak memuat karakter tersembunyi.
 */
const HIDDEN_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x7f, 0x9f], // kontrol (kecuali tab, LF, CR yang ditangani terpisah)
  [0xad, 0xad], // soft hyphen
  [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x2064], [0x2066, 0x2069], // lebar-nol, arah teks, pemisah tak terlihat
  [0xfeff, 0xfeff], [0xfff9, 0xfffb],
  [0xe0000, 0xe007f], // blok "tag" Unicode
];
const isHidden = (cp: number) => HIDDEN_RANGES.some(([a, b]) => cp >= a && cp <= b);

export type NormalizedText = { text: string; removedHidden: number };

/** Seragamkan baris, buang karakter tersembunyi, rapikan spasi/baris kosong. Tidak mengubah kata. */
export function normalizeText(raw: string): NormalizedText {
  let removedHidden = 0;
  let out = "";
  const src = raw.replace(/\r\n?/g, "\n");
  for (const ch of src) {
    const cp = ch.codePointAt(0)!;
    if (isHidden(cp)) { removedHidden++; continue; }
    out += cp === 0xa0 ? " " : ch; // NBSP → spasi biasa
  }
  const text = out
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, removedHidden };
}

export const tooLong = (text: string) => text.length > MAX_TEXT_CHARS;
