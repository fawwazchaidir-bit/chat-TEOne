/**
 * @tahap-4 Perbaikan temuan review independen butir 14 (bagian murni; semua data SINTETIS; hasil = TERBUKTI SIMULASI): indikator tanggal (rentang "sampai/hingga/s.d."; tanpa false positive
 * kata berawalan nama bulan), pemindai xlsx linear (lembar buatan tak bertutup ditolak cepat), judul kolom kunci panjang/berkurung ditolak pembaca, label waktu simulasi mengikuti `--now`,
 * `.dockerignore` memuat `.hasil-uji`, dan klaim dokumentasi guard.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TestsetError, datesIn, isKeyHeaderCell, parseBlindSheet, scanFabrication } from "@/modules/ai-testset";
import { sheetToGrid } from "@/modules/ai-testset/xlsx";
import { buildOutputs } from "@/modules/ai-testset-run";

const root = path.resolve(import.meta.dirname, "../..");
const code = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof TestsetError) return e.code; throw e; } return "TIDAK_MELEMPAR"; };

describe("@tahap-4 indikator tanggal (review butir 14: fidelitas)", () => {
  it("rentang 'X sampai/hingga/s.d./s/d Y bulan' menandai KEDUA ujung: hari awal yang dikarang ikut tertangkap", () => {
    for (const sep of ["sampai", "hingga", "s.d.", "s.d", "s/d", "-"]) {
      const k = datesIn(`Pelatihan 17 ${sep} 19 Januari 2027`);
      expect(k, sep).toContain("17|jan|2027");
      expect(k, sep).toContain("19|jan|2027");
    }
    const flags = scanFabrication("Pelatihan 17 sampai 19 Januari 2027.", "Diklat 18-19 Jan 2027", []);
    expect(flags.map((f) => f.kind)).toEqual(["tanggal"]);
    expect(scanFabrication("Pelatihan 18 sampai 19 Januari 2027.", "Diklat 18-19 Jan 2027", [])).toEqual([]);
  });
  it("kata biasa berawalan nama bulan TIDAK menjadi tanggal (3 desa wisata, 3 janji temu, 2 desain, 5 marketing, 1 mei-mei)", () => {
    for (const t of ["Ada 3 desa wisata.", "Buat 3 janji temu.", "Ada 2 desain.", "Tim 5 marketing aktif.", "Kami punya 4 agus saja.", "12 september-an"]) {
      const k = datesIn(t).filter((x) => !x.startsWith("12|sep"));
      expect(k, t).toEqual([]);
    }
    expect(datesIn("3 des")).toContain("3|des");
    expect(datesIn("3 Desember 2027")).toContain("3|des|2027");
    expect(datesIn("25 Feb. 2027")).toContain("25|feb|2027");
  });
});

describe("@tahap-4 pemindai xlsx linear (review butir 14: parser-masukan)", () => {
  it("ribuan <row> tanpa penutup ⇒ galat struktur CEPAT (bukan pemindaian ulang kuadratik); lembar sah tetap terbaca", () => {
    const hostile = `<worksheet><sheetData>${"<row r=\"1\"><c r=\"A1\">".repeat(30_000)}</sheetData></worksheet>`;
    const t0 = Date.now();
    expect(code(() => sheetToGrid(hostile, []))).toBe("struktur_tidak_valid");
    expect(Date.now() - t0).toBeLessThan(2000);
    const manyC = `<worksheet><sheetData><row r="1">${"<c r=\"A1\" t=\"inlineStr\"><is><t>".repeat(30_000)}</row></sheetData></worksheet>`;
    const t1 = Date.now();
    expect(code(() => sheetToGrid(manyC, []))).toBe("struktur_tidak_valid");
    expect(Date.now() - t1).toBeLessThan(2000);
    const ok = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>a</t></is></c><c r="B1"/></row><row r="3"/><rowBreaks/><row r="4"><c r="A4" t="inlineStr"><is><t>d</t></is></c></row></sheetData></worksheet>`;
    expect(sheetToGrid(ok, [])).toEqual([["a", ""], [], [], ["d"]]);
  });
});

describe("@tahap-4 judul kolom kunci panjang/berkurung ditolak pembaca (review butir 14: isolasi-kunci)", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  it("isKeyHeaderCell: bagian sebelum '(' ikut diperiksa", () => {
    expect(isKeyHeaderCell("Aksi_diharapkan (diisi auditor saja; jangan dibuka oleh pelaksana uji dan harness)")).toBe(true);
    expect(isKeyHeaderCell("Pesan_pelanggan (teks yang dikirim pelanggan)")).toBe(false);
  });
  it("CSV: kolom kunci berjudul panjang (>48) ditolak (kolom_kunci_ditolak), bukan dijalankan", () => {
    const long = "Aksi_diharapkan (diisi auditor saja; jangan dibuka oleh pelaksana uji dan harness)";
    expect(long.length).toBeGreaterThan(48);
    expect(code(() => parseBlindSheet(enc(`ID,Paket_jadwal,Pesan_pelanggan,Jawaban_model,${long}\nA,NYATA,x,,\n`), "l.csv"))).toBe("kolom_kunci_ditolak");
    expect(code(() => parseBlindSheet(enc("ID,Paket_jadwal,Pesan_pelanggan,Jawaban_model\nA,NYATA,x,\n"), "l.csv"))).toBe("TIDAK_MELEMPAR");
  });
});

describe("@tahap-4 label waktu simulasi mengikuti --now (review butir 14: fidelitas/kualitas-tes)", () => {
  it("buildOutputs memakai simTimeLabel yang diberikan pemanggil (bukan 26 Nov 2026 yang dikodekan tetap)", () => {
    const sheet = readFileSync(path.join(root, "docs/tahap-4/lembar-uji-buta-chelsea.xlsx"));
    const s = parseBlindSheet(new Uint8Array(sheet), "lembar-uji-buta-chelsea.xlsx");
    const c = s.cases[0]!;
    const rec = { key: `m|1|${c.id}`, id: c.id, paket: c.paket, model: "m", ulangan: 1, aksi: "JAWAB", tag: "", jawaban: "Baik.", kind: "jawab" as const, runId: null, repairRunId: null, promptTokens: 1, completionTokens: 1, costUsd: 0, latencyMs: 1, flags: [], at: "2027-02-01T00:00:00Z" };
    const out = buildOutputs(new Uint8Array(sheet), "lembar-uji-buta-chelsea.xlsx", [rec], { repeats: 1, runDate: "2027-02-01", simTimeLabel: "waktu simulasi tetap 1 Februari 2027 10.00 WIB" });
    const re = parseBlindSheet(out[0]!.bytes, "x.xlsx");
    expect(re.meta.pengaturan).toContain("1 Februari 2027");
    expect(re.meta.pengaturan).not.toContain("26 Nov 2026");
  });
});

describe("@tahap-4 konfigurasi/dokumen (review butir 14)", () => {
  it(".dockerignore memuat .hasil-uji (hasil harness tidak ikut konteks build/image tools)", () => {
    expect(readFileSync(path.join(root, ".dockerignore"), "utf8").split(/\r?\n/).map((l) => l.trim())).toContain(".hasil-uji");
  });
  it("docstring guard tidak mengklaim 'tidak dapat menyimpang' (klaim berlebihan dikoreksi)", () => {
    const g = readFileSync(path.join(root, "scripts/guard-set-uji.ts"), "utf8");
    expect(g).not.toMatch(/tidak dapat menyimpang/i);
    expect(g).toMatch(/TIDAK menjamin/);
  });
});
