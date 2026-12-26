/**
 * Bagian kartu `.md` pemilik (format J0-08) yang dibutuhkan jalur AI: TEMPLATE BRIEF. Fungsi murni, linear (tanpa regex berulang pada teks besar).
 * Impor kartu hanya menyimpan teks utuh (`source_text`); kolom `brief_text` tidak pernah diisi oleh impor (temuan butir 11), sehingga template
 * diekstrak di sini dari teks kartu terbit. Bentuk bagian: baris `====` · `N. TEMPLATE BRIEF …` · baris `====` · isi · (baris `====` · `N+1. …`).
 */
const RULE = /^={5,}\s*$/;
const HEAD = /^\d+\.\s*TEMPLATE BRIEF\b/i;
const NEXT = /^\d+\.\s/;
/** Petunjuk pemilik di awal bagian (bukan isi brief): flyer dikirim bersama, baris kosong dihapus, dst. */
const PREAMBLE = /^\s*(?:Kirim bersama flyer|Jangan mengirim flyer|Jika Flyer|Baris yang nilainya kosong)/i;

type Span = { start: number; end: number };
function briefSpan(lines: string[]): Span | null {
  for (let i = 1; i < lines.length - 1; i++) {
    if (!HEAD.test(lines[i]!) || !RULE.test(lines[i - 1]!) || !RULE.test(lines[i + 1]!)) continue;
    const start = i + 2;
    let end = lines.length;
    for (let j = start; j < lines.length - 1; j++) if (RULE.test(lines[j]!) && NEXT.test(lines[j + 1]!)) { end = j; break; }
    return { start, end };
  }
  return null;
}

/** Isi TEMPLATE BRIEF (tanpa petunjuk pemilik di awal bagian: flyer, "Baris yang nilainya kosong… dihapus"); null bila kartu tidak punya bagian itu. */
export function extractBriefTemplate(text: string | null | undefined): string | null {
  if (!text) return null;
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const sp = briefSpan(lines);
  if (!sp) return null;
  const body = lines.slice(sp.start, sp.end);
  let i = 0;
  while (i < body.length && (body[i]!.trim() === "" || PREAMBLE.test(body[i]!))) i++; // hanya petunjuk di AWAL bagian
  const isi = body.slice(i).join("\n").trim();
  return isi || null;
}

/** Teks kartu tanpa isi template brief (model tidak boleh menulis ulang brief; kode yang menyusunnya). */
export function withoutBriefTemplate(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const sp = briefSpan(lines);
  if (!sp) return text;
  return [...lines.slice(0, sp.start), "(template brief disusun oleh sistem: set kirim_brief=true)", "", ...lines.slice(sp.end)].join("\n");
}

/**
 * Isi bagian bernomor `n` kartu (`====` · `n. JUDUL` · `====` · isi · sampai `====` · `n+1. …`), sebagai daftar baris; null bila bagian tidak ada.
 * Dipakai perender brief untuk penanda yang merujuk bagian kartu, mis. `{jumlah unit dari bagian 2}` pada kartu TOT (D-54, G4I-20; ADR-0023 tambahan 26 Des 2026).
 * Hanya bagian PERTAMA bernomor itu yang dipakai; fungsi murni, linear.
 */
export function extractSectionLines(text: string | null | undefined, n: number): string[] | null {
  if (!text || !Number.isInteger(n) || n < 1) return null;
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const head = new RegExp(`^${n}\\.\\s`);
  for (let i = 1; i < lines.length - 1; i++) {
    if (!head.test(lines[i]!) || !RULE.test(lines[i - 1]!) || !RULE.test(lines[i + 1]!)) continue;
    const start = i + 2;
    let end = lines.length;
    for (let j = start; j < lines.length - 1; j++) if (RULE.test(lines[j]!) && NEXT.test(lines[j + 1]!)) { end = j; break; }
    return lines.slice(start, end);
  }
  return null;
}
