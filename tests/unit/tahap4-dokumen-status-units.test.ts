/**
 * Tahap 4 — kejujuran STATUS DOKUMEN (G4I-12 dan G4I-22; perbaikan tinjauan PR 3b). Tanpa database/jaringan; hanya membaca berkas.
 * Yang dikunci adalah BENTUK dan kecocokan klaim dengan kode, bukan keadaan GitHub: tes tidak dapat mengetahui PR mana yang terbuka atau sudah di-merge.
 * Karena itu klaim status PR/`main` di laporan wajib diberi penanda waktu ("per <tanggal>, `main` `<sha>`") dan kalimat umum bahwa status PR terbuka dapat berubah.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const adr = (prefix: string) => {
  const file = readdirSync(path.join(root, "docs/adr")).find((f) => f.startsWith(prefix));
  expect(file, prefix).toBeTruthy();
  return read(`docs/adr/${file as string}`);
};
const line = (text: string, start: string) => {
  const hit = text.split("\n").find((l) => l.startsWith(start));
  expect(hit, start).toBeTruthy();
  return hit as string;
};
const STAMP = /per \d{1,2} [A-Z][a-z]{2} 2026, `main` `[0-9a-f]{7}`/;

describe("@tahap-4 kejujuran status dokumen (G4I-12, G4I-22)", () => {
  it("kepala ADR-0023 sampai ADR-0028 berbunyi 'Berlaku di main … belum diterima penuh'; status lama 'menunggu audit independen' hanya muncul sebagai 'sebelumnya' (G4I-22)", () => {
    const lama = "sebelumnya: Diusulkan · menunggu audit independen";
    for (const prefix of ["0023-", "0024-", "0025-", "0026-", "0027-", "0028-"]) {
      const text = adr(prefix);
      const head = line(text, "- **Status:**");
      expect(head, prefix).toMatch(/^- \*\*Status:\*\* Berlaku di `main`/);
      expect(head, prefix).toContain("belum diterima penuh");
      expect(head, prefix).toContain(lama);
      expect(head.replace(lama, ""), prefix).not.toContain("menunggu audit independen");
      const note = line(text, "- **Catatan status");
      expect(note, prefix).toContain("G4I-22");
      expect(note, prefix).toContain("terbukti simulasi");
    }
  });

  it("ADR-0024 memetakan G4I-01 dan G4I-02 (perbaikan ADR-0038) bersama G4I-05, G4I-08, G4I-09 sebagai temuan yang menyentuh eskalasi, semuanya Terbuka (F4)", () => {
    const note = line(adr("0024-"), "- **Catatan status");
    const mulai = note.indexOf("semua **Terbuka**");
    expect(mulai).toBeGreaterThan(-1);
    for (const id of ["G4I-01", "G4I-02", "G4I-05", "G4I-08", "G4I-09"]) expect(note.indexOf(id), id).toBeGreaterThan(mulai);
    expect(note).toContain("ADR-0038");
    expect(note).toContain("tetap Terbuka");
  });

  it("ADR-0028 mencatat keadaan sesudah ADR-0039 (pemeriksa tanggal bersama shared/fact-text.ts; G4I-03 tetap Terbuka) dan klaim itu cocok dengan kode: penjaga jalur balasan dan indikator harness sama-sama memakainya (F4)", () => {
    const note = line(adr("0028-"), "- **Catatan status");
    expect(note).toContain("Keadaan sesudah ADR-0039");
    expect(note).toContain("shared/fact-text.ts");
    expect(note).toContain("G4I-03 tetap Terbuka");
    const fact = read("src/modules/shared/fact-text.ts");
    expect(fact).toContain("export function datesIn");
    expect(fact).toContain("export function checkDateClaims");
    const guard = read("src/modules/automation/output-guard.ts");
    expect(guard).toMatch(/from "@\/modules\/shared\/fact-text"/);
    expect(guard).toContain("checkDateClaims");
    const harness = read("src/modules/ai-testset/fabrication.ts");
    expect(harness).toMatch(/from "@\/modules\/shared\/fact-text"/);
    expect(harness).toContain("datesIn");
  });

  it("laporan Tahap 4 dan catatan ADR yang memuat klaim status PR/main memberi penanda 'per <tanggal>, main <sha>' dan kalimat umum bahwa status PR terbuka dapat berubah (F1)", () => {
    const kalimat = "status PR yang masih terbuka dapat berubah";
    const laporan = read("docs/reports/tahap-4.md");
    expect(laporan).toContain(`${kalimat}; lihat PR untuk keadaan terkini`);
    expect(laporan).toMatch(STAMP);
    for (const prefix of ["0023-", "0024-", "0028-"]) {
      expect(line(adr(prefix), "- **Catatan status"), prefix).toMatch(/Catatan status \(per \d{1,2} [A-Z][a-z]{2} 2026, `main` `[0-9a-f]{7}`; G4I-22\)/);
    }
    // ADR-0024 menyebut PR yang masih terbuka (perbaikan G4I-05): kalimat umum itu wajib ada di catatan yang sama.
    expect(line(adr("0024-"), "- **Catatan status")).toContain(kalimat);
  });
});
