import type { ErrorCategory } from "./limits";

/** Galat ekstraksi yang TERKENDALI: hanya kategori yang disimpan/ditampilkan; pesan tidak memuat isi dokumen. */
export class ExtractError extends Error {
  constructor(public readonly category: ErrorCategory, detail?: string) {
    super(detail ?? category);
    this.name = "ExtractError";
  }
}
