/**
 * Modul `ai-testset` (Tahap 4 butir 14; D-21, D-32/D-33): pembaca/penulis lembar uji buta untuk harness set uji. Hanya data (byte masuk, byte keluar); TIDAK memakai `node:fs`,
 * tidak memanggil model, tidak menyentuh DB. Runner dan skrip operator (B14-3) memakainya.
 */
export { LIMITS, assertNotKeyFileName, fillBlindSheet, isKeyTitle, parseBlindSheet } from "./blind-sheet";
export type { AnswerFill, BlindCase, BlindSheet, FillInput, Jadwal, Paket, SheetMeta } from "./blind-sheet";
export { TestsetError } from "./errors";
export type { TestsetErrorCode } from "./errors";
