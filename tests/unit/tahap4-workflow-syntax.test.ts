/**
 * @tahap-4 Pemeriksaan sintaks workflow CI (audit PR #42 H-1): `ci.yml` dengan nama langkah ber-titik-dua tanpa tanda kutip membuat GitHub menolak seluruh file (0 job; pelindung regresi mati
 * tanpa tanda). Skrip `scripts/check-workflows.mjs` dijalankan SUNGGUHAN (proses terpisah) pada folder sintetis dan pada repository ini. Hasil = TERBUKTI SIMULASI (CI memakai skrip yang sama).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const tmp: string[] = [];
afterAll(() => { for (const d of tmp) rmSync(d, { recursive: true, force: true }); });
function repo(files: Record<string, string>): string {
  const d = mkdtempSync(path.join(os.tmpdir(), "wf-check-"));
  tmp.push(d);
  for (const [f, c] of Object.entries(files)) { mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); writeFileSync(path.join(d, f), c); }
  return d;
}
const check = (dir: string) => spawnSync("node", ["scripts/check-workflows.mjs", dir], { cwd: root, encoding: "utf8", timeout: 30_000 });
const WF = (name: string) => `name: CI\non:\n  push:\n    branches: [main]\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - name: ${name}\n        run: echo ok\n`;

describe("@tahap-4 sintaks workflow CI (audit #42 H-1)", () => {
  it("nama langkah ber-titik-dua TANPA kutip (kesalahan asli) ditolak; dengan kutip diterima", () => {
    const bad = check(repo({ ".github/workflows/ci.yml": WF("Guard set uji AI (D-33: kunci jawaban tidak boleh ada)") }));
    expect(bad.status).toBe(1);
    expect(bad.stderr).toMatch(/ci\.yml/);
    expect(bad.stderr).toMatch(/GitHub akan menolak/);
    expect(check(repo({ ".github/workflows/ci.yml": WF('"Guard set uji AI (D-33: kunci jawaban tidak boleh ada)"') })).status).toBe(0);
  });
  it("bukan objek / tanpa `on` / tanpa `jobs` ditolak; tanpa folder workflow tidak gagal", () => {
    for (const c of ["- a\n- b\n", "name: x\njobs:\n  a:\n    runs-on: x\n", "name: x\non: push\n"]) expect(check(repo({ ".github/workflows/x.yaml": c })).status, c).toBe(1);
    expect(check(repo({ "README.md": "x" })).status).toBe(0);
  });
  it("workflow repository ini valid, dan skrip terpasang di package.json, ci.yml, verify-all dan check:all", () => {
    const r = check(root);
    expect(r.status, r.stderr).toBe(0);
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["guard:workflows"]).toContain("check-workflows.mjs");
    expect(pkg.scripts["check:all"]).toContain("guard:workflows");
    expect(readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8")).toContain("npm run guard:workflows");
    expect(readFileSync(path.join(root, "scripts/verify-all.sh"), "utf8")).toContain("npm run guard:workflows");
  });
});
