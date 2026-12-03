/**
 * @tahap-4 Guard D-33 (butir 14, B14-4): kunci jawaban set uji tidak boleh kembali ke repository. Menjalankan `scripts/guard-set-uji.ts` SUNGGUHAN (proses terpisah) pada folder sementara
 * berisi berkas SINTETIS, plus pada repository ini sendiri (harus bersih). Hasil = TERBUKTI SIMULASI (CI sebenarnya menjalankan skrip yang sama).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { writeZip } from "@/modules/ai-testset/zip";

const root = path.resolve(import.meta.dirname, "../..");
const tmpRoots: string[] = [];
afterAll(() => { for (const d of tmpRoots) rmSync(d, { recursive: true, force: true }); });
const enc = (s: string) => new TextEncoder().encode(s);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function xlsx(sheetName: string, rows: string[][]): Uint8Array {
  const sheet = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const wb = `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const rels = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>`;
  return writeZip([{ name: "[Content_Types].xml", data: enc("<Types/>") }, { name: "xl/workbook.xml", data: enc(wb) }, { name: "xl/_rels/workbook.xml.rels", data: enc(rels) }, { name: "xl/worksheets/sheet1.xml", data: enc(sheet) }]);
}
function repo(files: Record<string, string | Uint8Array>): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "guard-set-uji-"));
  tmpRoots.push(dir);
  for (const [f, c] of Object.entries(files)) { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), c); }
  return dir;
}
const guard = (dir: string) => spawnSync("node", ["--import", "tsx", "scripts/guard-set-uji.ts", dir], { cwd: root, encoding: "utf8", timeout: 60_000 });
const OK_SHEET = xlsx("Lembar_Jawaban", [["ID", "Paket_jadwal", "Pesan_pelanggan", "Jawaban_model (salin persis)"], ["U-1", "NYATA", "Halo", ""]]);

describe("@tahap-4 guard set uji D-33 (B14-4)", () => {
  it("repository ini bersih (lembar buta nyata, data J0-08, dan dokumen lolos)", () => {
    const r = guard(root);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/bersih/);
  });
  it("folder bersih lolos: lembar buta tanpa kolom kunci, penunjuk KUNCI-UJI-DI-LUAR-REPO.md, register ringkas, kalimat yang menyebut 'kunci jawaban'/'Aksi_diharapkan' dalam teks biasa", () => {
    const d = repo({
      "docs/tahap-4/lembar-uji-buta-chelsea.xlsx": OK_SHEET,
      "docs/tahap-4/KUNCI-UJI-DI-LUAR-REPO.md": "# Kunci di luar repository\n\n| Berkas | SHA-256 |\n|---|---|\n| set-uji-ai-chelsea.csv | abc |\n",
      "docs/tahap-4/hasil-uji-model.md": "# Register\n\n| Model | Nilai | Skor |\n|---|---|---|\n| m | 1 | 2 |\n",
      "docs/catatan.md": "Kolom Aksi_diharapkan dan Wajib_ada ada di kunci yang disimpan di luar repository.\n",
      "tests/x.test.ts": "const x = 'set-uji-ai-contoh'; // hanya teks dalam kode",
    });
    const r = guard(d);
    expect(r.status, r.stderr).toBe(0);
  });
  it("K1: berkas set-uji-ai-*, penilaian-*, isi hasil-uji/, dan berkas data bernama kunci ditolak (di folder mana pun)", () => {
    for (const f of ["docs/tahap-4/set-uji-ai-chelsea.csv", "docs/tahap-4/set-uji-ai-chelsea-v05.xlsx", "x/dalam/set-uji-ai-x.md", "docs/tahap-4/penilaian-model-a.md", "docs/gates/penilaian-b.xlsx", "docs/tahap-4/hasil-uji/m1.xlsx", "docs/tahap-4/hasil-uji/catatan.md", "docs/tahap-4/kunci-jawaban.csv", "kunci.json"]) {
      const r = guard(repo({ [f]: f.endsWith(".xlsx") ? OK_SHEET : "data" }));
      expect(r.status, f).toBe(1);
      expect(r.stderr, f).toMatch(/K1/);
      expect(r.stderr).toContain(f);
    }
  });
  it("K2: judul kolom kunci pada csv/tsv (huruf berbeda, spasi, BOM, kutip) dan tabel Markdown ditolak; isi data bernama sama TIDAK menjadi pelanggaran", () => {
    const bad: Record<string, string> = {
      "a.csv": "ID,Pesan,Aksi_diharapkan\n1,x,JAWAB\n",
      "b.csv": "ID;Pesan;\"Wajib ada\"\n",
      "c.tsv": "ID\tDilarang\n",
      "d.csv": "﻿ID,Pesan,Jawaban_benar\n",
      "e.md": "# T\n\n| ID | Aksi_diharapkan | Tag |\n|----|-----------------|-----|\n| 1 | JAWAB | - |\n",
      "f.md": "| ID | Wajib ada |\n| --- | --- |\n| 1 | x |\n",
    };
    for (const [f, c] of Object.entries(bad)) { const r = guard(repo({ [`docs/${f}`]: c })); expect(r.status, f).toBe(1); expect(r.stderr, f).toMatch(/K2/); }
    expect(guard(repo({ "docs/ok.csv": "ID,Pesan\n1,Aksi_diharapkan Wajib_ada Dilarang\n" })).status).toBe(0); // di isi sel, bukan judul
    expect(guard(repo({ "docs/ok.md": "| ID | Catatan |\n|---|---|\n| 1 | Aksi_diharapkan |\n" })).status).toBe(0);
  });
  it("K3: xlsx dengan sheet bernama kunci/penilaian, atau sel judul kunci pada 3 baris pertama, ditolak; xlsx rusak ditolak (gagal-tertutup)", () => {
    expect(guard(repo({ "docs/a.xlsx": xlsx("Kunci_Jawaban", [["ID", "Pesan"]]) })).stderr).toMatch(/K3.*nama sheet/);
    expect(guard(repo({ "docs/b.xlsx": xlsx("Lembar_Jawaban", [["ID", "Pesan_pelanggan", "Aksi_diharapkan"]]) })).stderr).toMatch(/K3.*sel judul/);
    expect(guard(repo({ "docs/c.xlsx": xlsx("Lembar_Jawaban", [["Model:", "", "Pengaturan:"], ["ID", "Wajib_ada"]]) })).stderr).toMatch(/K3.*sel judul/);
    const rusak = guard(repo({ "docs/d.xlsx": enc("bukan zip sama sekali") }));
    expect(rusak.status).toBe(1);
    expect(rusak.stderr).toMatch(/K3.*gagal-tertutup/);
    // kalimat petunjuk panjang yang menyebut "kunci jawaban" BUKAN judul kolom
    expect(guard(repo({ "docs/e.xlsx": xlsx("Petunjuk_Pelaksana", [["PENTING: JANGAN berikan file kunci jawaban ke model. Kunci jawaban ada di luar repository."]]) })).status).toBe(0);
  });
  it("K4: folder .hasil-uji/ yang ikut di repository ditolak", () => {
    const r = guard(repo({ ".hasil-uji/2026/hasil.jsonl": "{}" }));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/K4/);
  });
  it("keluaran pelanggaran hanya jalur + aturan: isi berkas kunci TIDAK pernah dicetak", () => {
    const secret = "ISI-KUNCI-RAHASIA-9999";
    const r = guard(repo({ "docs/tahap-4/set-uji-ai-chelsea.csv": `ID,Aksi_diharapkan\n1,${secret}\n` }));
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).not.toContain(secret);
  });
  it("terpasang di CI dan verify-all, dan skrip package.json ada", () => {
    expect(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).scripts["guard:set-uji"]).toBe("node --import tsx scripts/guard-set-uji.ts");
    expect(readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8")).toMatch(/npm run guard:set-uji/);
    expect(readFileSync(path.join(root, "scripts/verify-all.sh"), "utf8")).toMatch(/guard:set-uji/);
    expect(readFileSync(path.join(root, ".gitignore"), "utf8")).toMatch(/^\.hasil-uji\/$/m);
  });
});

describe("@tahap-4 guard set uji: selaras dengan pembaca lembar (review butir 14)", () => {
  it("K2: judul kunci di baris ke-2…12 (setelah baris Model:), judul kunci panjang/berkurung, dan csv UTF-16 ditolak; baris DATA yang menyebut kata kunci tetap bukan pelanggaran", () => {
    const longKey = "Aksi_diharapkan (diisi auditor saja; jangan dibuka oleh pelaksana uji dan harness)";
    const bad: Record<string, string | Uint8Array> = {
      "a.csv": `Model:,x\nPengaturan:,y\nID,Paket_jadwal,Pesan_pelanggan,Jawaban_model,Aksi_diharapkan\nA,NYATA,x,,\n`,
      "b.csv": `ID,Paket_jadwal,Pesan_pelanggan,Jawaban_model,${longKey}\nA,NYATA,x,,\n`,
      "c.csv": Buffer.from(`ID,Pesan,Kunci\n1,x,JAWAB\n`, "utf16le"),
    };
    for (const [f, c] of Object.entries(bad)) { const r = guard(repo({ [`docs/${f}`]: c })); expect(r.status, f).toBe(1); expect(r.stderr, f).toMatch(/K2/); }
    expect(guard(repo({ "docs/ok.csv": "Model:,x\nID,Paket_jadwal,Pesan_pelanggan,Jawaban_model\nA,NYATA,x,\nB,NYATA,Aksi_diharapkan,\n" })).status).toBe(0);
  });
  it("K3: sel judul kunci pada baris ke-4…12 sebuah sheet xlsx ditolak", () => {
    const rows = [["Model:", "x"], ["Pengaturan:", "y"], ["Tanggal_uji:", "z"], ["ID", "Pesan", "Wajib_ada"], ["1", "x", "y"]];
    const r = guard(repo({ "docs/s.xlsx": xlsx("Lembar", rows) }));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/K3/);
  });
  it("K1: berkas kunci berekstensi biner (set-uji-ai-*.pdf, set-uji-ai-*.zip, penilaian-*.gz, kunci-*.zip) tetap tertangkap lewat NAMA", () => {
    for (const f of ["set-uji-ai-x.pdf", "set-uji-ai-x.zip", "penilaian-x.gz", "kunci-uji.zip", "docs/kunci.png"]) {
      const r = guard(repo({ [f]: "bukan teks" }));
      expect(r.status, f).toBe(1);
      expect(r.stderr, f).toMatch(/K1/);
    }
  });
});
