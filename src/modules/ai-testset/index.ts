/**
 * Modul `ai-testset` (Tahap 4 butir 14; D-21, D-32/D-33): bagian MURNI harness set uji — pembaca/penulis lembar uji buta, pemetaan keputusan → kolom lembar, indikator fabrikasi independen,
 * dan agregat tanpa kunci. Hanya data (byte masuk, byte keluar); TIDAK memakai `node:fs`, tidak memanggil model, tidak menyentuh DB. Orkestrasi (DB, model) ada di `ai-testset-run`.
 */
export { LIMITS, assertNotKeyFileName, fillBlindSheet, isKeyHeaderCell, isKeyTitle, parseBlindSheet } from "./blind-sheet";
export type { AnswerFill, BlindCase, BlindSheet, FillInput, Jadwal, Paket, SheetMeta } from "./blind-sheet";
export { TestsetError } from "./errors";
export type { TestsetErrorCode } from "./errors";
export { NO_REPLY_MARK, mapDecision } from "./answer-map";
export type { DecisionLike, MappedAnswer } from "./answer-map";
export { amountsIn, datesIn, scanFabrication, urlsIn } from "./fabrication";
export type { FabFlag, FabKind } from "./fabrication";
export { aggregateByModel } from "./aggregate";
export type { CaseRecord, ModelAggregate } from "./aggregate";
