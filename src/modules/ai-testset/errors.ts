/** Galat pembaca/penulis lembar uji (Tahap 4 butir 14, B14-2). `code` stabil untuk tes dan skrip; `detail` untuk operator (tanpa isi chat). */
export type TestsetErrorCode =
  | "berkas_kunci_ditolak" | "kolom_kunci_ditolak" | "format_tidak_didukung" | "zip_tidak_valid" | "terlalu_besar" | "tidak_didukung" | "terenkripsi"
  | "struktur_tidak_valid" | "soal_tidak_valid" | "isian_tidak_valid" | "csv_tidak_valid";

export class TestsetError extends Error {
  constructor(readonly code: TestsetErrorCode, readonly detail: string, readonly issues: string[] = []) {
    super(`${code}: ${detail}${issues.length ? ` — ${issues.slice(0, 5).join("; ")}${issues.length > 5 ? ` (+${issues.length - 5} lagi)` : ""}` : ""}`);
    this.name = "TestsetError";
  }
}
