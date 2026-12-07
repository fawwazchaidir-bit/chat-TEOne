/**
 * @tahap-4 Skrip operator `scripts/ai-testset.ts` (butir 14, B14-3) dijalankan SUNGGUHAN sebagai proses terpisah terhadap DB uji dengan provider TIRUAN (mock): hasil = TERBUKTI SIMULASI.
 * Dijaga: dry-run default (0 panggilan), `--yes` menulis hasil hanya di `.hasil-uji/`, resume tanpa panggilan ulang, folder hasil tidak tercampur, berkas kunci ditolak sebelum dibaca,
 * audit `cli:set-uji` tanpa isi chat, lembar terisi dapat dibaca ulang.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { parseBlindSheet } from "@/modules/ai-testset";
import { ownerQuery, resetDb } from "../helpers/db";
import { world } from "../helpers/ai-world";
import { TEST_ENV } from "../test-env";

const root = path.resolve(import.meta.dirname, "../..");
const SHEET = "docs/tahap-4/lembar-uji-buta-chelsea.xlsx";
const OUT_ROOT = path.join(root, ".hasil-uji");
const OUT = path.join(OUT_ROOT, "uji-cli-vitest");
const env = { ...process.env, ...TEST_ENV, AI_PROVIDER: "mock" } as NodeJS.ProcessEnv;
const run = (args: string[]) => spawnSync("node", ["--import", "tsx", "scripts/ai-testset.ts", ...args], { cwd: root, env, encoding: "utf8", timeout: 120_000 });
const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;

afterAll(async () => { rmSync(OUT, { recursive: true, force: true }); rmSync(path.join(OUT_ROOT, "lain-vitest"), { recursive: true, force: true }); await closeDb(); });
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); rmSync(OUT, { recursive: true, force: true }); });

describe("@tahap-4 skrip ai-testset (B14-3): proses nyata, provider tiruan", () => {
  it("dry-run (default): mencetak rencana, 0 panggilan model, tidak membuat folder hasil", async () => {
    const x = await world();
    const r = run(["--agent", x.agent.id, "--sheet", SHEET, "--model", "a/b:free", "--only", "U-001,T-001", "--out", OUT]);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/DRY-RUN/);
    expect(r.stdout).toMatch(/Rencana: 6 keputusan/);
    expect(r.stdout).toMatch(/MOCK\/BUKAN OPENROUTER/);
    expect(existsSync(OUT)).toBe(false);
    expect((await q("select count(*)::int as n from ai_runs"))[0].n).toBe(0);
  });

  it("--yes: menjalankan, menulis hasil.jsonl + lembar terisi per ulangan + ringkasan.json di .hasil-uji/, audit cli:set-uji tanpa isi chat; ulang = resume tanpa panggilan baru", async () => {
    const x = await world();
    const args = ["--agent", x.agent.id, "--sheet", SHEET, "--model", "a/b:free", "--repeat", "2", "--only", "U-001,T-001", "--out", OUT, "--yes"];
    const r = run(args);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toMatch(/dijalankan 4/);
    expect(r.stdout).toMatch(/SIMULASI/);
    const files = readdirSync(OUT).sort();
    expect(files).toEqual(expect.arrayContaining(["hasil.jsonl", "meta.json", "ringkasan.json", "lembar-uji-buta-chelsea.a-b-free.u1.xlsx", "lembar-uji-buta-chelsea.a-b-free.u2.xlsx"]));
    const lines = readFileSync(path.join(OUT, "hasil.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines).toHaveLength(4);
    const filled = parseBlindSheet(new Uint8Array(readFileSync(path.join(OUT, "lembar-uji-buta-chelsea.a-b-free.u1.xlsx"))), "x.xlsx");
    expect(filled.meta.model).toBe("a/b:free");
    expect(filled.alreadyAnswered).toBe(2);
    const ring = JSON.parse(readFileSync(path.join(OUT, "ringkasan.json"), "utf8"));
    expect(ring.label).toMatch(/^SIMULASI/);
    expect(ring.dataJadwalNyata).toMatch(/data jadwal aktif bukan CONTOH ada/); // baris DB world bukan baris CONTOH (is_sample=false)
    expect(JSON.stringify(ring)).not.toMatch(/Halo kak/); // tanpa isi pesan
    expect((await q("select count(*)::int as n from ai_runs where purpose='set_uji'"))[0].n).toBeGreaterThanOrEqual(4);
    const audit = await q("select action, actor_label, metadata from audit_log where actor_label = 'cli:set-uji' order by id");
    expect(audit.map((a) => a.action)).toEqual(["ai_testset.started", "ai_testset.finished"]);
    expect(JSON.stringify(audit)).not.toMatch(/Halo kak|Kantornya/);
    // ulang: resume
    const before = (await q("select count(*)::int as n from ai_runs"))[0].n;
    const r2 = run(args);
    expect(r2.status).toBe(0);
    expect(r2.stdout).toMatch(/dijalankan 0 · dilewati \(resume\) 4/);
    expect((await q("select count(*)::int as n from ai_runs"))[0].n).toBe(before);
  });

  it("menolak: --out di luar .hasil-uji; folder hasil dari proses lain (campur); berkas bernama kunci (tanpa membacanya); provider NYATA tanpa --max-usd tidak berlaku pada mock", async () => {
    const x = await world();
    const base = ["--agent", x.agent.id, "--model", "a/b:free", "--only", "U-001", "--yes"];
    const out = run([...base, "--sheet", SHEET, "--out", path.join(root, "hasil-liar")]);
    expect(out.status).toBe(1);
    expect(out.stderr).toMatch(/\.hasil-uji/);
    expect(existsSync(path.join(root, "hasil-liar"))).toBe(false);
    const key = run([...base, "--sheet", "docs/tahap-4/set-uji-ai-chelsea.xlsx", "--out", OUT]); // berkas tidak ada: nama ditolak SEBELUM dibaca
    expect(key.status).toBe(1);
    expect(key.stderr).toMatch(/berkas_kunci_ditolak/);
    expect(run([...base, "--sheet", SHEET, "--out", OUT]).status).toBe(0);
    const other = run(["--agent", x.agent.id, "--sheet", SHEET, "--model", "a/b:free", "--only", "U-001", "--now", "2026-11-27T10:00:00+07:00", "--out", OUT, "--yes"]);
    expect(other.status).toBe(1);
    expect(other.stderr).toMatch(/proses lain/);
  });

  it("argumen tidak sah ditolak dengan pesan jelas (tanpa jejak tumpukan): opsi tak dikenal, --now tanpa zona, --target salah", async () => {
    const x = await world();
    const base = ["--agent", x.agent.id, "--sheet", SHEET, "--model", "a/b:free"];
    expect(run([...base, "--bogus"]).stderr).toMatch(/Opsi tidak dikenal/);
    expect(run([...base, "--now", "2026-11-26T10:00:00"]).stderr).toMatch(/zona/);
    expect(run([...base, "--target", "x"]).stderr).toMatch(/--target/);
    expect(run(["--agent", x.agent.id]).stderr).toMatch(/Wajib/);
  });
});

describe("@tahap-4 skrip ai-testset: provider NYATA wajib --max-usd; folder hasil satu proses (review butir 14)", () => {
  it("AI_PROVIDER=openrouter dengan kunci palsu dan tanpa --max-usd ⇒ status 1 dan pesan '--max-usd wajib' (tidak ada panggilan)", async () => {
    const x = await world();
    const r = spawnSync("node", ["--import", "tsx", "scripts/ai-testset.ts", "--agent", x.agent.id, "--sheet", SHEET, "--model", "a/b:free", "--only", "U-001", "--out", OUT, "--yes"], {
      cwd: root, env: { ...env, AI_PROVIDER: "openrouter", OPENROUTER_API_KEY: "kunci-palsu-uji" } as NodeJS.ProcessEnv, encoding: "utf8", timeout: 120_000,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/--max-usd wajib/);
    expect(existsSync(OUT)).toBe(false);
    expect((await q("select count(*)::int as n from ai_runs"))[0].n).toBe(0);
  });
  it("waktu simulasi lain (--now) ⇒ label pada lembar terisi mengikuti --now, bukan 26 Nov 2026; meta.json mencatat provider dan target", async () => {
    const x = await world();
    const r = run(["--agent", x.agent.id, "--sheet", SHEET, "--model", "a/b:free", "--only", "U-001", "--now", "2027-02-01T10:00:00+07:00", "--out", OUT, "--yes"]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    const out = readdirSync(OUT).find((f) => f.endsWith(".u1.xlsx"))!;
    const re = parseBlindSheet(new Uint8Array(readFileSync(path.join(OUT, out))), out);
    expect(re.meta.pengaturan).toMatch(/1 Februari 2027/);
    expect(re.meta.pengaturan).not.toMatch(/26 Nov 2026/);
    expect(JSON.parse(readFileSync(path.join(OUT, "meta.json"), "utf8"))).toMatchObject({ provider: "mock", target: "terbit" });
    const ring = JSON.parse(readFileSync(path.join(OUT, "ringkasan.json"), "utf8"));
    expect(ring.label).toMatch(/^SIMULASI/);
  });
});

describe("@tahap-4 skrip ai-testset: konfigurasi token/penalaran tercatat dan resume menolak perubahan (ADR-0032)", () => {
  it("lembar terisi memuat batas token dan penalaran yang BENAR-BENAR dipakai (bukan angka tetap) dan meta.json mencatatnya", async () => {
    const x = await world();
    const r = spawnSync("node", ["--import", "tsx", "scripts/ai-testset.ts", "--agent", x.agent.id, "--sheet", SHEET, "--model", "a/b:free", "--only", "U-001", "--out", OUT, "--yes"], {
      cwd: root, env: { ...env, AI_MAX_OUTPUT_TOKENS: "900", AI_REASONING_EFFORT: "low" } as NodeJS.ProcessEnv, encoding: "utf8", timeout: 120_000,
    });
    expect(r.status, r.stderr + r.stdout).toBe(0);
    const out = readdirSync(OUT).find((f) => f.endsWith(".u1.xlsx"))!;
    const re = parseBlindSheet(new Uint8Array(readFileSync(path.join(OUT, out))), out);
    expect(re.meta.pengaturan).toMatch(/maxTokens 900; penalaran low/);
    expect(re.meta.pengaturan).not.toMatch(/maxTokens 400/);
    expect(JSON.parse(readFileSync(path.join(OUT, "meta.json"), "utf8"))).toMatchObject({ maxOutputTokens: 900, reasoningEffort: "low", galatBiayaUsd: 0 });
    // bawaan (tanpa env): 1500 dan "tidak diatur"
    rmSync(OUT, { recursive: true, force: true });
    expect(run(["--agent", x.agent.id, "--sheet", SHEET, "--model", "a/b:free", "--only", "U-001", "--out", OUT, "--yes"]).status).toBe(0);
    const out2 = readdirSync(OUT).find((f) => f.endsWith(".u1.xlsx"))!;
    expect(parseBlindSheet(new Uint8Array(readFileSync(path.join(OUT, out2))), out2).meta.pengaturan).toMatch(/maxTokens 1500; penalaran tidak diatur/);
  });
  it("resume pada folder yang sama dengan batas token atau penalaran BERBEDA ditolak (jawaban dua konfigurasi tidak boleh tercampur); folder lama tanpa catatan dianggap 400 tanpa penalaran", async () => {
    const x = await world();
    const base = ["--agent", x.agent.id, "--sheet", SHEET, "--model", "a/b:free", "--only", "U-001", "--out", OUT, "--yes"];
    const withEnv = (e: Record<string, string>) => spawnSync("node", ["--import", "tsx", "scripts/ai-testset.ts", ...base], { cwd: root, env: { ...env, ...e } as NodeJS.ProcessEnv, encoding: "utf8", timeout: 120_000 });
    expect(withEnv({ AI_MAX_OUTPUT_TOKENS: "900" }).status).toBe(0);
    expect(withEnv({ AI_MAX_OUTPUT_TOKENS: "900" }).status).toBe(0); // konfigurasi sama ⇒ resume sah
    const beda = withEnv({ AI_MAX_OUTPUT_TOKENS: "1500" });
    expect(beda.status).toBe(1);
    expect(beda.stderr).toMatch(/batas token 900.*sekarang 1500.*--out baru/);
    const penalaran = withEnv({ AI_MAX_OUTPUT_TOKENS: "900", AI_REASONING_EFFORT: "high" });
    expect(penalaran.status).toBe(1);
    expect(penalaran.stderr).toMatch(/penalaran tidak diatur.*sekarang 900 dan high/);
    // folder dari sebelum ADR-0032: meta.json tanpa kunci token ⇒ dianggap 400 / tanpa penalaran, jadi ditolak oleh konfigurasi bawaan baru (1500)
    const metaFile = path.join(OUT, "meta.json");
    const m = JSON.parse(readFileSync(metaFile, "utf8")) as Record<string, unknown>;
    delete m.maxOutputTokens; delete m.reasoningEffort; delete m.galatBiayaUsd;
    writeFileSync(metaFile, JSON.stringify(m));
    const lama = withEnv({});
    expect(lama.status).toBe(1);
    expect(lama.stderr).toMatch(/batas token 400/);
  });
});
