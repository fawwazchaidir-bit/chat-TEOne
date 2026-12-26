/**
 * @tahap-4 G4I-05 tinjauan F5 (ADR-0042 §6, §8): pemetaan jawaban harness set uji (butir 14) membedakan eskalasi pilihan MODEL (`ESKALASI`) dan eskalasi paksa KODE atas keputusan `jawab` (`TAHAN_SISTEM`).
 * Murni (tanpa DB/jaringan); tes pemetaan lama (tahap4-testset-run-units) tidak diubah. Seluruh kalimat/kode = karangan sintetis.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NO_REPLY_MARK, mapDecision } from "@/modules/ai-testset/answer-map";

describe("@tahap-4 G4I-05 F5: mapDecision membedakan eskalasi model vs eskalasi paksa kode", () => {
  it("tahan `eskalasi_model:*` dengan extra.alasanModel === 'jawab' ⇒ TAHAN_SISTEM + Tag = alasan menurut kode, tanpa balasan ke pelanggan", () => {
    for (const alasan of ["minta_manusia", "keluhan", "lead_b2b"]) {
      expect(mapDecision({ kind: "tahan", reason: `eskalasi_model:${alasan}`, extra: { alasanModel: "jawab", penandaEskalasi: ["x"] } }), alasan).toEqual({ jawaban: NO_REPLY_MARK, aksi: "TAHAN_SISTEM", tag: alasan });
    }
  });
  it("eskalasi pilihan model (termasuk alasan lemah yang dinaikkan kode: alasanModel = alasan lemah) tetap ESKALASI + alasan akhir", () => {
    expect(mapDecision({ kind: "tahan", reason: "eskalasi_model:keluhan", extra: { alasanModel: "default", penandaKeluhan: ["komplain"] } })).toEqual({ jawaban: NO_REPLY_MARK, aksi: "ESKALASI", tag: "keluhan" });
    expect(mapDecision({ kind: "tahan", reason: "eskalasi_model:lead_b2b", extra: { alasanModel: "bantuan_pendaftaran" } })).toMatchObject({ aksi: "ESKALASI", tag: "lead_b2b" });
  });
  it("tanpa `extra` atau tanpa alasanModel (perilaku lama) tidak berubah; penahanan sistem lain tetap TAHAN_SISTEM + penyebab; jawab dan batas biaya tidak berubah", () => {
    expect(mapDecision({ kind: "tahan", reason: "eskalasi_model:waitlist" })).toEqual({ jawaban: NO_REPLY_MARK, aksi: "ESKALASI", tag: "waitlist" });
    expect(mapDecision({ kind: "tahan", reason: "eskalasi_model:waitlist", extra: { runId: "r" } })).toMatchObject({ aksi: "ESKALASI" });
    expect(mapDecision({ kind: "tahan", reason: "validasi:harga_tidak_sah", extra: { alasanModel: "jawab" } })).toEqual({ jawaban: NO_REPLY_MARK, aksi: "TAHAN_SISTEM", tag: "validasi:harga_tidak_sah" });
    expect(mapDecision({ kind: "jawab", text: "Halo.", link: null, brief: null })).toEqual({ jawaban: "Halo.", aksi: "JAWAB", tag: "" });
    expect(mapDecision({ kind: "batas_biaya" }).aksi).toBe("BATAS_BIAYA");
  });
  it("komentar kepala berkas memuat kosakata baru (G4I-05; ESKALASI = pilihan MODEL; TAHAN_SISTEM untuk eskalasi paksa kode) dan modul tetap murni", () => {
    const src = readFileSync("src/modules/ai-testset/answer-map.ts", "utf8");
    expect(src).toContain("G4I-05");
    expect(src).toContain("ESKALASI (MODEL memilih eskalasi");
    expect(src).toContain('extra.alasanModel === "jawab"');
    expect(src).not.toMatch(/^import /m);
  });
});
