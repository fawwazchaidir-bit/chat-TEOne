/**
 * Ekstraksi teks PDF berbasis teks (ADR-0016) lewat `unpdf` (build pdf.js tanpa worker). OCR untuk hasil scan di luar lingkup.
 * Pustaka dimuat malas (dynamic import) agar tidak membebani modul lain. Batas waktu memakai `Promise.race`; pdf.js tidak dapat dibatalkan paksa,
 * sehingga dokumen dibuang (`destroy`) dan hasilnya diabaikan — risiko CPU dibatasi oleh batas ukuran dan halaman, dan pengunggah adalah staf berizin.
 */
import { ExtractError } from "./errors";
import { MAX_PDF_PAGES, PDF_TIMEOUT_MS } from "./limits";

type PdfLib = typeof import("unpdf");
let lib: Promise<PdfLib> | null = null;
const load = () => (lib ??= import("unpdf"));

export async function extractPdf(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (!head.includes("%PDF-")) throw new ExtractError("format_tidak_valid", "tanda %PDF- tidak ada");
  const { getDocumentProxy, extractText } = await load();
  const work = (async () => {
    const doc = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
    try {
      if (doc.numPages > MAX_PDF_PAGES) throw new ExtractError("batas_halaman", String(doc.numPages));
      const r = await extractText(doc, { mergePages: false });
      return { text: r.text.join("\n\n"), pages: r.totalPages };
    } finally {
      void doc.loadingTask.destroy().catch(() => undefined);
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new ExtractError("waktu_habis")), PDF_TIMEOUT_MS); });
  try {
    return await Promise.race([work, timeout]);
  } catch (e) {
    if (e instanceof ExtractError) throw e;
    const name = (e as { name?: string }).name ?? "";
    if (name === "PasswordException") throw new ExtractError("terenkripsi");
    if (name === "InvalidPDFException" || name === "FormatError" || name === "MissingPDFException") throw new ExtractError("format_tidak_valid", name);
    throw new ExtractError("galat_internal", name || "pdf");
  } finally {
    if (timer) clearTimeout(timer);
    work.catch(() => undefined); // jangan biarkan penolakan susulan menjadi unhandled
  }
}
