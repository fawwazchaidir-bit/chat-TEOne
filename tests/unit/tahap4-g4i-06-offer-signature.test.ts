/**
 * @tahap-4 G4I-06 tindak lanjut R1 (ADR-0040, bagian "Tambahan 25 Des 2026") — `offerSignature`: jejak baris jadwal yang dibandingkan sebelum dan sesudah panggilan perbaikan gaya.
 * Fungsi MURNI (tanpa DB). Data = karangan (CONTOH).
 */
import { describe, expect, it } from "vitest";
import { offerSignature } from "@/modules/automation/ai-decide";
import type { BatchRow } from "@/modules/program-cards";

const T0 = new Date("2099-01-10T10:00:00.000Z");
const row = (o: Partial<BatchRow> = {}): BatchRow => ({
  id: "00000000-0000-4000-8000-000000000001", kode: "KPK-CONTOH", batchCode: "B-1", program: "Program contoh", skema: "Skema contoh", kota: "Bandung", manualStatus: "buka", cutoffAt: T0,
  trainingDates: "20-22 Jan 2099", durationText: null, examDate: null, examLocation: null, method: null, priceText: "Rp9.999.999", dpText: null, quotaText: null,
  registrationUrl: "https://contoh.invalid/daftar-kpk", flyerRef: null, internalNote: null, publishStatus: "terbit", publishedBy: "00000000-0000-4000-8000-0000000000aa", publishedAt: T0,
  isSample: true, version: 3, createdBy: null, createdAt: T0, updatedBy: null, updatedAt: T0, ...o,
});

describe("@tahap-4 G4I-06 R1 — offerSignature", () => {
  it("baris yang sama (juga salinan, juga urutan berbeda) → jejak sama", () => {
    const a = row(), b = row({ id: "00000000-0000-4000-8000-000000000002", batchCode: "B-2", version: 1 });
    expect(offerSignature([a, b])).toBe(offerSignature([{ ...b }, { ...a }]));
    expect(offerSignature([])).toBe(offerSignature([]));
  });
  it("berubah bila identitas, versi, harga, DP, tautan, atau cut-off baris berubah; juga bila baris hilang/bertambah", () => {
    const dasar = offerSignature([row()]);
    const beda: Array<[string, Partial<BatchRow>]> = [
      ["id", { id: "00000000-0000-4000-8000-000000000009" }],
      ["kode", { kode: "LAIN-CONTOH" }],
      ["kode batch", { batchCode: "B-9" }],
      ["skema", { skema: "Skema lain" }],
      ["versi baris (terbit ulang)", { version: 4 }],
      ["harga", { priceText: "Rp8.888.888" }],
      ["DP", { dpText: "DP 1 juta" }],
      ["tautan", { registrationUrl: "https://contoh.invalid/daftar-baru" }],
      ["cut-off", { cutoffAt: new Date(T0.getTime() + 1000) }],
      ["cut-off dikosongkan", { cutoffAt: null }],
    ];
    for (const [label, o] of beda) expect(offerSignature([row(o)]), label).not.toBe(dasar);
    expect(offerSignature([])).not.toBe(dasar); // baris tidak lagi boleh ditawarkan
    expect(offerSignature([row(), row({ id: "00000000-0000-4000-8000-000000000002", batchCode: "B-2" })])).not.toBe(dasar); // baris baru ikut terpilih
  });
  it("kolom yang tidak membentuk scope/nilai terkirim (catatan internal, flyer, kuota) tidak mengubah jejak", () => {
    expect(offerSignature([row({ internalNote: "CATATAN-CONTOH", flyerRef: "flyer-contoh", quotaText: "Terbatas" })])).toBe(offerSignature([row()]));
  });
});
