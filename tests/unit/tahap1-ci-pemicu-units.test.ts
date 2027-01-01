/**
 * @tahap-1 Pemicu dan konkurensi CI (hemat kuota; AGENTS.md §10): cabang PR diuji SEKALI lewat `pull_request`; `push` hanya untuk `main`; run PR yang usang dibatalkan saat ada push baru
 * ke PR yang sama, tetapi run `main` dan run manual TIDAK dibatalkan oleh konkurensi (timeout job tetap dapat menghentikan run; itu bukan urusan berkas ini).
 *
 * Pengujian STATIS atas `.github/workflows/ci.yml` (Terbukti simulasi). Berkas ini TIDAK membuktikan perilaku GitHub sebenarnya: jumlah run, pembatalan, dan check wajib pada PR yang memuat
 * perubahan ini dicatat sebagai bukti terpisah di deskripsi PR. Ekspresi `concurrency.group` dan `cancel-in-progress` dievaluasi SUNGGUHAN pada konteks `pull_request`, `push`, dan
 * `workflow_dispatch` memakai subset yang kompatibel dengan JavaScript (kutip tunggal, `==`, `&&`, `||`, `format()`), jadi yang diuji adalah perilaku pengelompokan, bukan sekadar teksnya.
 * Validitas SINTAKS ekspresi menurut GitHub TIDAK diuji di sini (evaluator JavaScript lebih longgar): itu tugas GitHub sendiri dan `actionlint` (diperiksa lokal pada PR ini).
 *
 * Nama job = konteks check WAJIB pada ruleset `rules` untuk branch default (dibaca dari GitHub, 1 Jan 2027). Bila nama job diganti, merge terblokir tanpa tanda. Job wajib juga tidak boleh
 * diberi `if`/`continue-on-error`: job yang dilewati karena `if` dilaporkan sukses sehingga merge dapat lolos tanpa Vitest/E2E/image (gagal-terbuka).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
type Job = { name: string; if?: unknown; concurrency?: unknown; "continue-on-error"?: unknown };
type Workflow = { on?: Record<string, unknown>; true?: Record<string, unknown>; concurrency: { group: string; "cancel-in-progress": unknown }; jobs: Record<string, Job> };
const yaml = createRequire(import.meta.url)("js-yaml") as { load: (s: string) => unknown };
const wf = yaml.load(readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8")) as Workflow;
// YAML 1.1 membaca kunci `on` sebagai boolean true; js-yaml 4 membacanya sebagai string. Keduanya sah untuk GitHub.
const on = (wf.on ?? wf.true) as Record<string, Record<string, unknown> | null>;

// `ref` meniru GitHub: run pull_request memakai `refs/pull/<n>/merge`; push dan dispatch memakai ref cabang.
type Ctx = { event_name: string; run_id: number; ref: string; event: { pull_request: { number?: number } } };
const PR = (n: number, run: number): Ctx => ({ event_name: "pull_request", run_id: run, ref: `refs/pull/${n}/merge`, event: { pull_request: { number: n } } });
const PUSH = (run: number): Ctx => ({ event_name: "push", run_id: run, ref: "refs/heads/main", event: { pull_request: {} } });
const DISPATCH = (run: number): Ctx => ({ event_name: "workflow_dispatch", run_id: run, ref: "refs/heads/tahap-4-contoh", event: { pull_request: {} } });

/** Mengevaluasi `${{ ... }}` (subset: `==`, `!`, `&&`, `||`, `format()`, kutip tunggal, properti `github.*`) pada konteks tertentu. Selain itu (mis. kutip ganda, `===`, kurung kurawal di luar string) dilempar sebagai galat agar tes gagal, bukan diam-diam lulus. */
function evalExpr(template: unknown, ctx: Ctx): unknown {
  if (typeof template === "boolean") return template;
  const s = String(template);
  const format = (f: string, ...a: unknown[]) => f.replace(/\{(\d+)\}/g, (_, i) => String(a[Number(i)]));
  const parts = s.split(/(\$\{\{[\s\S]*?\}\})/).filter((p) => p !== "");
  const out = parts.map((p) => {
    const m = /^\$\{\{([\s\S]*)\}\}$/.exec(p);
    if (!m) return p;
    const expr = m[1]!.trim();
    const tanpaString = expr.replace(/'[^']*'/g, "''"); // isi string literal (mis. 'pr-{0}') tidak ikut diperiksa
    if (/"|===|!==/.test(expr) || !/^[\w\s.'(),&|=!]+$/.test(tanpaString)) throw new Error(`ekspresi di luar subset yang diuji: ${expr}`);
    return new Function("github", "format", `"use strict"; return (${expr});`)(ctx, format);
  });
  return out.length === 1 && typeof out[0] !== "string" ? out[0] : out.join("");
}
const group = (c: Ctx) => String(evalExpr(wf.concurrency.group, c));
const cancels = (c: Ctx) => evalExpr(wf.concurrency["cancel-in-progress"], c);

const REQUIRED_CHECKS = ["Lint · Typecheck · Guard · Secret scan", "Build · Test regresi · E2E", "Image Docker (build · migrasi · jalan · provenance)"];

describe("@tahap-1 CI — pemicu: satu run per PR, push hanya untuk main", () => {
  it("push hanya untuk branch main (tanpa tahap-*, claude/**, atau tag); pull_request dan workflow_dispatch tetap ada", () => {
    expect(Object.keys(on).sort()).toEqual(["pull_request", "push", "workflow_dispatch"]);
    expect(on.push).toEqual({ branches: ["main"] });
    const push = on.push as Record<string, unknown>;
    expect("tags" in push || "branches-ignore" in push || "paths" in push).toBe(false);
  });

  it("pull_request tanpa filter cabang/path: PR bertumpuk tetap diuji dan check wajib ruleset tidak menggantung 'menunggu' karena run dilewati", () => {
    expect("pull_request" in on).toBe(true);
    const pr = (on.pull_request ?? {}) as Record<string, unknown>;
    for (const k of ["branches", "branches-ignore", "paths", "paths-ignore"]) expect(k in pr, `pull_request.${k}`).toBe(false);
  });

  it("pull_request tidak mempersempit jenis event: `types` tidak ada, atau memuat opened, synchronize, dan reopened (tanpa synchronize, push baru ke PR tidak memicu run dan check wajib menggantung)", () => {
    const types = ((on.pull_request ?? {}) as { types?: string[] }).types;
    if (types !== undefined) for (const t of ["opened", "synchronize", "reopened"]) expect(types, `pull_request.types memuat ${t}`).toContain(t);
  });

  it("nama job = konteks check wajib ruleset (Lint/Guard, Build·Test·E2E, Image Docker) — tidak berubah oleh pemicu baru", () => {
    const names = Object.values(wf.jobs).map((j) => j.name);
    for (const required of REQUIRED_CHECKS) expect(names).toContain(required);
  });

  it("job wajib selalu berjalan dan gagal-tertutup: tanpa `if`, `continue-on-error`, atau `concurrency` tingkat job (yang akan menimpa atau menggantikan grup workflow)", () => {
    const wajib = Object.entries(wf.jobs).filter(([, j]) => REQUIRED_CHECKS.includes(j.name));
    expect(wajib.length).toBe(REQUIRED_CHECKS.length);
    for (const [id, j] of wajib) for (const k of ["if", "continue-on-error"] as const) expect(k in j, `jobs.${id}.${k}`).toBe(false);
    for (const [id, j] of Object.entries(wf.jobs)) expect("concurrency" in j, `jobs.${id}.concurrency`).toBe(false);
  });
});

describe("@tahap-1 CI — konkurensi: run PR usang dibatalkan; main dan manual tidak dibatalkan oleh konkurensi", () => {
  it("dua run pada PR yang sama berbagi grup dan run lama dibatalkan saat ada push baru ke PR itu", () => {
    expect(group(PR(7, 111))).toBe(group(PR(7, 112)));
    expect(cancels(PR(7, 111))).toBe(true);
  });

  it("PR berbeda tidak saling membatalkan", () => {
    expect(group(PR(7, 111))).not.toBe(group(PR(8, 113)));
  });

  it("push ke main: tiap commit punya grup sendiri dan TIDAK dibatalkan oleh konkurensi (tiap commit main punya run sendiri)", () => {
    expect(group(PUSH(222))).not.toBe(group(PUSH(223)));
    expect(cancels(PUSH(222))).toBe(false);
  });

  it("run manual (workflow_dispatch): grup unik dan tidak dibatalkan (bukti CI untuk audit, G1-A03)", () => {
    expect(group(DISPATCH(333))).not.toBe(group(DISPATCH(334)));
    expect(cancels(DISPATCH(333))).toBe(false);
  });

  it("grup PR tidak pernah sama dengan grup run main/manual, dan kunci grup tidak berbasis github.ref (main dan dispatch berbagi ref cabang; pada grup bersama run yang MENUNGGU saling membatalkan)", () => {
    const groups = new Set([group(PR(7, 111)), group(PUSH(222)), group(DISPATCH(333))]);
    expect(groups.size).toBe(3);
    expect(String(wf.concurrency.group)).not.toContain("github.ref");
  });

  it("evaluator menolak sintaks yang GitHub tolak (kutip ganda, ===, kurung kurawal di luar string) — evaluator tidak boleh lebih longgar dari ekspresi yang dipakai", () => {
    const c = PR(7, 1);
    for (const bad of ["${{ github.event_name === 'pull_request' }}", '${{ github.event_name == "pull_request" }}', "${{ {0} }}"]) expect(() => evalExpr(bad, c), bad).toThrow(/di luar subset/);
    expect(evalExpr("${{ github.event_name == 'pull_request' }}", c)).toBe(true);
  });
});
