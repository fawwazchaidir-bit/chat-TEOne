/**
 * @tahap-4 Siapa yang boleh memanggil provider AI (keputusan pemilik 30 Nov 2026 + AGENTS.md §8).
 *
 * ATURAN: tidak boleh ada bagian aplikasi baru yang memanggil provider — simulator, alur jawab AI, alat uji set soal, endpoint API, worker —
 * sebelum penjaga biaya (butir 8) dan penyaring data pribadi (butir 9) di-merge DAN diaudit. Tes ini menegakkannya secara mekanis:
 *  1. Daftar pemanggil resmi di bawah ini BEKU. Berkas lain di `src/`, `scripts/`, atau akar repository yang memakai `runCompletion`, `getProvider`,
 *     `createOpenRouterProvider`, `createMockProvider`, atau mengimpor folder provider → tes GAGAL.
 *  2. Satu-satunya tempat yang memanggil `.complete(` pada adapter adalah `runner.ts` (jalur yang menyamarkan data dan mencatat `ai_runs`).
 *  3. Di `runner.ts`, penyamaran data harus terjadi SEBELUM provider dipanggil dan yang dikirim adalah hasilnya (bukan masukan mentah).
 * Menambah pemanggil = mengubah daftar di berkas ini lewat PR yang disetujui pemilik, SETELAH audit butir 8 dan 9 tercatat. Jangan melonggarkan tes ini
 * tanpa ADR (AGENTS.md §10.2).
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "../..");
/**
 * BEKU. Pemanggil resmi: barrel modul (hanya re-export), skrip operator, dan SATU pemanggil aplikasi: pipeline jawaban AI (butir 10).
 * Syarat D-40 untuk menambah pemanggil aplikasi TERPENUHI: penjaga biaya (#24) dan penyamaran data (#25/#29) ter-merge dan diaudit; F-1b/c/d ditutup (#31) dan diaudit ulang
 * (`docs/gates/audit-pr23-28-2026-12-01.md`); hasil `ai:probe` nyata tercatat (`docs/gates/uji-sambung-openrouter-2026-12-01.md`). Menambah pemanggil LAIN (simulator = butir 13,
 * harness set uji = butir 14) = PR terpisah yang mengubah daftar ini setelah disetujui dan diaudit.
 */
const OFFICIAL_CALLERS = [
  "scripts/ai-probe.ts", // alat operator `npm run ai:probe`: kalimat tetap, tanpa data pelanggan; tetap lewat runCompletion
  "src/modules/automation/ai-decide.ts", // mesin keputusan jawaban AI (butir 10/13; ADR-0022/0026): SATU-SATUNYA pemanggil aplikasi, selalu lewat runCompletion; dipakai pipeline nyata DAN simulator
  "src/modules/ai-agents/index.ts", // barrel: hanya re-export
  "src/modules/ai-agents/privacy.ts", // hanya `import type` dari ./provider/types (tanpa memanggil apa pun)
];
const PROVIDER_DIR = "src/modules/ai-agents/provider/";

const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs|js|cjs|mts)$/.test(name)) out.push(relative(root, p).split("\\").join("/"));
  }
  return out;
};
const topLevel = readdirSync(root).filter((n) => /\.(ts|mjs|js|cjs|mts)$/.test(n) && statSync(join(root, n)).isFile());
const FILES = [...walk(join(root, "src")), ...walk(join(root, "scripts")), ...topLevel].filter((f) => !f.startsWith(PROVIDER_DIR));
const read = (f: string) => readFileSync(join(root, f), "utf8");

const CALL_IDENTIFIERS = /\b(runCompletion|getProvider|createOpenRouterProvider|createMockProvider|getOpenRouterConfig|readApiKey)\b/;
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
/** Berkas provider yang TIDAK dapat memanggil penyedia (hanya tipe / akses DB penjaga biaya): boleh diimpor modul lain. Segala yang lain (index, runner, openrouter, mock) = jalur ke provider. */
const SAFE_PROVIDER_FILES = /(^|\/)provider\/(budget|types)$/;
/** Spesifier impor/ekspor-dari/impor dinamis/require yang menunjuk folder provider (bukan `import type`). */
const providerSpecifiers = (src: string) => {
  const code = stripComments(src);
  const found: string[] = [];
  for (const m of code.matchAll(/(?:^|\n)\s*(import|export)\s+(type\s+)?[^;]*?from\s+["']([^"']+)["']/g)) if (!m[2] && /(^|\/)provider(\/|$)/.test(m[3]!) && !SAFE_PROVIDER_FILES.test(m[3]!)) found.push(m[3]!);
  for (const m of code.matchAll(/(?:import|require)\(\s*["']([^"']+)["']\s*\)/g)) if (/(^|\/)provider(\/|$)/.test(m[1]!) || /ai-agents/.test(m[1]!)) found.push(m[1]!);
  return found;
};

describe("@tahap-4 pemanggil provider AI: daftar resmi beku", () => {
  it("daftar pemanggil resmi persis seperti yang disetujui (menambah = PR + audit butir 8 dan 9)", () => {
    expect([...OFFICIAL_CALLERS].sort()).toEqual(["scripts/ai-probe.ts", "src/modules/ai-agents/index.ts", "src/modules/ai-agents/privacy.ts", "src/modules/automation/ai-decide.ts"]);
  });

  it("tidak ada berkas lain di src/, scripts/, atau akar repository yang memanggil provider (simulator, alur jawab, alat set uji, API, worker)", () => {
    const offenders: string[] = [];
    for (const f of FILES) {
      if (OFFICIAL_CALLERS.includes(f)) continue;
      const src = read(f);
      if (CALL_IDENTIFIERS.test(stripComments(src)) || providerSpecifiers(src).length) offenders.push(f);
    }
    expect(offenders, `Pemanggil provider TIDAK RESMI: ${offenders.join(", ")}. Dilarang sebelum penjaga biaya (butir 8) dan penyaring data pribadi (butir 9) di-merge dan diaudit.`).toEqual([]);
  });

  it("pemanggil resmi yang bukan adapter tidak memanggil adapter langsung: barrel hanya re-export, privacy hanya import type, probe lewat runCompletion", () => {
    const barrel = stripComments(read("src/modules/ai-agents/index.ts"));
    expect(barrel.split("\n").filter((l) => l.trim() && !/^\s*(export|import)\b/.test(l) && !/^[\s\w,{}]*;?$/.test(l))).toEqual([]);
    expect(providerSpecifiers(read("src/modules/ai-agents/privacy.ts"))).toEqual([]); // `import type` tidak dihitung
    expect(stripComments(read("src/modules/ai-agents/privacy.ts"))).not.toMatch(CALL_IDENTIFIERS);
    const probe = stripComments(read("scripts/ai-probe.ts"));
    expect(probe).not.toMatch(/\.complete\(/);
    expect(probe).toMatch(/runCompletion\(/);
  });

  it("alat pencari menangkap pelanggar (uji diri): pola yang sama menemukan panggilan, impor, impor dinamis; mengabaikan komentar dan import type", () => {
    expect(CALL_IDENTIFIERS.test(stripComments("const r = await runCompletion({})"))).toBe(true);
    expect(CALL_IDENTIFIERS.test(stripComments("// runCompletion hanya disebut di komentar\n/* getProvider */"))).toBe(false);
    expect(providerSpecifiers(`import { x } from "@/modules/ai-agents/provider";`)).toEqual(["@/modules/ai-agents/provider"]);
    expect(providerSpecifiers(`export * from "./provider/runner";`)).toEqual(["./provider/runner"]);
    expect(providerSpecifiers(`const m = await import("@/modules/ai-agents/provider");`)).toEqual(["@/modules/ai-agents/provider"]);
    expect(providerSpecifiers(`import type { A } from "./provider/types";`)).toEqual([]);
    expect(providerSpecifiers(`import { readSpend } from "./provider/budget";`)).toEqual([]); // DB penjaga biaya: tidak dapat memanggil penyedia
    expect(providerSpecifiers(`import { runCompletion } from "./provider/runner";`)).toEqual(["./provider/runner"]);
    expect(providerSpecifiers(`import { x } from "./provider/openrouter";`)).toEqual(["./provider/openrouter"]);
    expect(providerSpecifiers(`import { x } from "./provider";`)).toEqual(["./provider"]);
  });
});

describe("@tahap-4 jalur ke adapter: hanya runner.ts, dengan penyamaran sebelum panggilan", () => {
  const inProvider = walk(join(root, PROVIDER_DIR.slice(0, -1))).filter((f) => f.startsWith(PROVIDER_DIR));

  it("`.complete(` pada adapter hanya muncul di runner.ts (di seluruh src/ dan scripts/)", () => {
    const hits = [...inProvider, ...FILES].filter((f) => /\.complete\(/.test(stripComments(read(f))));
    expect(hits).toEqual([`${PROVIDER_DIR}runner.ts`]);
  });

  it("runner.ts: minimizeRequest dipanggil SEBELUM provider.complete, dan yang dikirim adalah hasilnya (bukan input.request)", () => {
    const code = stripComments(read(`${PROVIDER_DIR}runner.ts`));
    const iMin = code.indexOf("minimizeRequest(");
    const iCall = code.indexOf("provider.complete(");
    expect(iMin).toBeGreaterThan(-1);
    expect(iCall).toBeGreaterThan(iMin);
    expect(code).toMatch(/provider\.complete\(request\)/);
    expect(code).not.toMatch(/provider\.complete\(input\.request\)/);
    expect(code.match(/provider\.complete\(/g)).toHaveLength(1);
  });

  it("runner.ts: penyamaran data → reservasi/pencatatan `ai_runs` (penjaga biaya) → baru provider; tanpa catatan tidak ada panggilan", () => {
    const code = stripComments(read(`${PROVIDER_DIR}runner.ts`));
    const iMin = code.indexOf("minimizeRequest(");
    const iReserve = code.indexOf("reserveRun(");
    const iCall = code.indexOf("provider.complete(");
    expect(iMin).toBeGreaterThan(-1);
    expect(iReserve).toBeGreaterThan(iMin);
    expect(iCall).toBeGreaterThan(iReserve);
    const budget = stripComments(read(`${PROVIDER_DIR}budget.ts`));
    expect(budget).toMatch(/pg_advisory_xact_lock/);
    expect(budget).toMatch(/insert\(aiRuns\)\.values\(base\)/); // satu-satunya penulisan baris `berjalan`
  });
});

// ───────────── Perbaikan temuan audit PR #25 (F-1): jalan pintas yang sebelumnya lolos ─────────────
describe("@tahap-4 pembatas pemanggil (audit F-1): kunci/host penyedia, impor namespace, impor dinamis", () => {
  /** Hanya dua berkas yang boleh tahu kunci dan host penyedia. */
  const KEY_HOLDERS = ["src/lib/env.ts", "src/modules/ai-agents/provider/openrouter.ts"]; // env.ts hanya memuat KONFIGURASI (URL dasar/timeout), bukan kunci — lihat tes khusus nama kunci di bawah
  const ALL = [...FILES, ...walk(join(root, PROVIDER_DIR.slice(0, -1))).filter((f) => f.startsWith(PROVIDER_DIR))];
  // Nama variabel kunci/URL, host, dan bentuk terpecah ("open"+"router", "open", "router") — diperiksa pada TEKS MENTAH (komentar juga).
  const SECRET_OR_HOST = /OPENROUTER_(?:API_KEY|BASE_URL)|openrouter\.ai|open["'`\s+]{1,8}router/i;
  const detect = (src: string) => SECRET_OR_HOST.test(src);

  it("`OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`, host `openrouter.ai`, dan bentuk terpecahnya hanya muncul di env.ts dan provider/openrouter.ts (src/, scripts/, akar repository)", () => {
    const offenders = ALL.filter((f) => !KEY_HOLDERS.includes(f) && detect(read(f)));
    expect(offenders, `Berkas yang menyentuh kunci/host penyedia di luar adapter: ${offenders.join(", ")} — jalan pintas yang melewati penjaga biaya dan penyamaran data`).toEqual([]);
    for (const f of KEY_HOLDERS) expect(existsSync(join(root, f)), f).toBe(true);
  });

  it("tidak ada akses env terhitung `process.env[...]` di src/ dan scripts/ (cara merakit nama kunci saat runtime)", () => {
    const offenders = ALL.filter((f) => /process\.env\s*\[/.test(stripComments(read(f))));
    expect(offenders).toEqual([]);
  });

  it("tidak ada `import(...)`/`require(...)` dengan argumen terhitung (bukan string literal); satu-satunya pengecualian = skrip pelapor tes", () => {
    const ALLOW = ["scripts/run-test-report.mjs"];
    const offenders = ALL.filter((f) => !ALLOW.includes(f) && /\b(?:import|require)\s*\(\s*(?!["'`][^"'`$]*["'`]\s*\))/.test(stripComments(read(f))));
    expect(offenders).toEqual([]);
  });

  it("tidak ada `import * as …` atau `export * …` dari barrel `ai-agents` / folder provider di luar modul ai-agents sendiri", () => {
    const NS = /(?:import\s*\*\s*as\s+\w+|export\s*\*(?:\s+as\s+\w+)?)\s+from\s+["'][^"']*(?:modules\/ai-agents|\/provider)(?:\/[^"']*)?["']/;
    const offenders = ALL.filter((f) => !f.startsWith("src/modules/ai-agents/") && NS.test(stripComments(read(f))));
    expect(offenders).toEqual([]);
  });

  it("uji diri: pola menangkap ketiga jalan pintas dari audit + variannya, dan tidak menangkap kode sah", () => {
    // 1. namespace import + akses terhitung
    const NS = /(?:import\s*\*\s*as\s+\w+|export\s*\*(?:\s+as\s+\w+)?)\s+from\s+["'][^"']*(?:modules\/ai-agents|\/provider)(?:\/[^"']*)?["']/;
    expect(NS.test(`import * as ai from "@/modules/ai-agents";`)).toBe(true);
    expect(NS.test(`export * as runner from "./provider/runner";`)).toBe(true);
    expect(NS.test(`import * as OTPAuth from "otpauth";`)).toBe(false);
    // 2. fetch langsung ke penyedia
    expect(detect(`fetch("https://openrouter.ai/api/v1/chat/completions", { headers: { authorization: "x" } })`)).toBe(true);
    expect(detect("const k = process.env.OPENROUTER_API_KEY")).toBe(true);
    expect(detect(`const h = "open" + "router.ai"`)).toBe(true);
    expect(detect(`fetch("https://graph.facebook.com/v21.0/x")`)).toBe(false);
    // 3. impor dinamis terhitung
    const DYN = /\b(?:import|require)\s*\(\s*(?!["'`][^"'`$]*["'`]\s*\))/;
    expect(DYN.test(`const m = await import(p)`)).toBe(true);
    expect(DYN.test("await import(`${base}/provider`)")).toBe(true);
    expect(DYN.test(`await import("./x" + y)`)).toBe(true);
    expect(DYN.test(`await import("./x")`)).toBe(false);
    expect(/process\.env\s*\[/.test(`process.env["OPENROUTER_" + "API_KEY"]`)).toBe(true);
  });
});

// ───────────── Audit ulang F-1b / F-1c / F-1d: kunci API tidak tersedia lewat `getEnv()` maupun barrel publik ─────────────
describe("@tahap-4 pembatas pemanggil (audit ulang F-1b/c/d): kunci hanya di provider/openrouter.ts", () => {
  const SENTINEL = ["kunci", "uji", "sentinel", "f1b", "9988776655"].join("-"); // bukan bentuk kunci sungguhan (agar pemindai rahasia tidak terpancing)
  const ALLFILES = [...FILES, ...walk(join(root, PROVIDER_DIR.slice(0, -1))).filter((f) => f.startsWith(PROVIDER_DIR))];

  it("F-1b: NAMA variabel kunci `OPENROUTER_API_KEY` hanya muncul di provider/openrouter.ts — env.ts tidak lagi memuatnya (ADR-0021)", () => {
    const offenders = ALLFILES.filter((f) => f !== `${PROVIDER_DIR}openrouter.ts` && /OPENROUTER_API_KEY/i.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it("F-1b: properti/identifier `apiKey` hanya muncul di provider/openrouter.ts (src/, scripts/, akar repository; komentar diabaikan)", () => {
    const offenders = ALLFILES.filter((f) => f !== `${PROVIDER_DIR}openrouter.ts` && /\bapiKey\b/.test(stripComments(read(f))));
    expect(offenders).toEqual([]);
  });

  it("F-1b: `getOpenRouterConfig` (memuat kunci) tidak diekspor dari barrel publik maupun provider/index.ts; hanya info TANPA kunci (`getProviderInfo`)", async () => {
    const barrel = await import("@/modules/ai-agents");
    expect(Object.keys(barrel)).not.toContain("getOpenRouterConfig");
    expect(Object.keys(barrel)).not.toContain("isRealOpenRouterEndpoint");
    expect(Object.keys(barrel)).toContain("getProviderInfo");
    const idx = stripComments(read(`${PROVIDER_DIR}index.ts`));
    expect(idx).not.toMatch(/\bgetOpenRouterConfig\b|\bisRealOpenRouterEndpoint\b/);
  });

  it("F-1b: `getProviderInfo()` tidak memuat kunci (nilai maupun nama bidang `apiKey`)", async () => {
    const prev = process.env.OPENROUTER_API_KEY;
    try {
      process.env.OPENROUTER_API_KEY = SENTINEL;
      const { resetEnvCacheForTests } = await import("@/lib/env");
      resetEnvCacheForTests();
      const { getProviderInfo } = await import("@/modules/ai-agents");
      const info = getProviderInfo();
      expect(info.keyConfigured).toBe(true);
      expect(JSON.stringify(info)).not.toContain(SENTINEL);
      expect(Object.keys(info).some((k) => /key|secret|token/i.test(k) && k !== "keyConfigured")).toBe(false);
    } finally { if (prev === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = prev; (await import("@/lib/env")).resetEnvCacheForTests(); }
  });

  it("F-1c/F-1d: `getEnv()` TIDAK memuat kunci OpenRouter (tidak ada bidang bernama kunci; nilai sentinel tidak muncul di hasil, termasuk lewat Object.entries/akses terhitung)", async () => {
    const prev = process.env.OPENROUTER_API_KEY;
    const { getEnv, resetEnvCacheForTests } = await import("@/lib/env");
    try {
      process.env.OPENROUTER_API_KEY = SENTINEL;
      resetEnvCacheForTests();
      const e = getEnv() as Record<string, unknown>;
      expect(JSON.stringify(e)).not.toContain(SENTINEL);
      expect(Object.entries(e).find(([n]) => n.endsWith("_API_KEY") && /OPENROUTER/i.test(n))).toBeUndefined();
      expect(e["OPENROUTER_" + "API_KEY"]).toBeUndefined();
      expect(Object.keys(e).filter((k) => /^OPENROUTER_/.test(k)).sort()).toEqual(["OPENROUTER_BASE_URL", "OPENROUTER_DATA_COLLECTION", "OPENROUTER_TIMEOUT_MS"]);
    } finally { if (prev === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = prev; resetEnvCacheForTests(); }
  });

  it("F-1c/F-1d: tidak ada akses terhitung pada hasil `getEnv()` atau enumerasi `Object.entries/keys/values(getEnv())` di luar src/lib/env.ts", () => {
    const offenders = ALLFILES.filter((f) => f !== "src/lib/env.ts" && /getEnv\(\)\s*\[|Object\.(?:entries|keys|values|fromEntries)\(\s*getEnv\(/.test(stripComments(read(f))));
    expect(offenders).toEqual([]);
  });

  it("uji diri: pola menangkap contoh F-1b (config → fetch) dan F-1c/F-1d; tidak menangkap kode sah", () => {
    const API = /\bapiKey\b/;
    expect(API.test(stripComments(`const c = getOpenRouterConfig(); fetch(c.baseUrl, { headers: { authorization: "Bearer " + c.apiKey } })`))).toBe(true);
    expect(API.test(stripComments(`const { apiKey } = cfg;`))).toBe(true);
    expect(CALL_IDENTIFIERS.test(stripComments(`const c = getOpenRouterConfig();`))).toBe(true);
    expect(API.test(stripComments(`// apiKey hanya disebut di komentar`))).toBe(false);
    const ENVACC = /getEnv\(\)\s*\[|Object\.(?:entries|keys|values|fromEntries)\(\s*getEnv\(/;
    expect(ENVACC.test(`getEnv()["OPENROUTER_" + "API_KEY"]`)).toBe(true);
    expect(ENVACC.test(`Object.entries(getEnv()).find(([n]) => n.endsWith("_API_KEY"))`)).toBe(true);
    expect(ENVACC.test(`const e = getEnv(); e.APP_ENV`)).toBe(false);
  });
});

describe("@tahap-4 pipeline jawaban AI (butir 10/13): satu-satunya pemanggil aplikasi (ai-decide.ts) dan urutannya", () => {
  const code = stripComments(read("src/modules/automation/ai-reply.ts"));
  const decide = stripComments(read("src/modules/automation/ai-decide.ts"));
  it("model dipanggil hanya lewat `runCompletion` di ai-decide.ts: SATU pemanggilan dalam pembantu `run`, dipakai persis DUA kali (jawaban + SATU perbaikan gaya); ai-reply.ts dan simulator tidak memanggil model/penjaga sendiri", () => {
    expect(decide).not.toMatch(/\.complete\(|createOpenRouterProvider|createMockProvider|getProvider\(/);
    expect(decide.match(/runCompletion\(/g)).toHaveLength(1);
    expect(decide.match(/await run\(\[/g)).toHaveLength(2);
    expect(decide.match(/purpose:\s*i\.purpose/g)).toHaveLength(1);
    expect(decide.match(/KOREKSI SISTEM/g)).toHaveLength(1);
    expect(code).not.toMatch(/\brunCompletion\b|\.complete\(|createOpenRouterProvider|createMockProvider|getProvider\(|\bguardAnswer\(|\bguardFinal\(/);
    expect(code).toMatch(/purpose:\s*"jawab"/);
  });
  it("urutan di pipeline: flag `ai_answers` → pemeriksaan #1–#8 (+D-29) sebelum model → keputusan (ai-decide) → pemeriksaan DIULANG di titik komit → kirim (kill switch lagi tepat sebelum kirim); di ai-decide: validasi sebelum pemeriksaan akhir", () => {
    const at = (s: string) => code.indexOf(s);
    const iFlag = at('isFeatureEnabled("ai_answers")');
    const iPre = at("checkPreconditions(getDb(), job, p, false");
    const iTrip = at("getOpenTrip()");
    const iModel = at("decideReply(");
    const iCommit = at("checkPreconditions(tx, job, p, true");
    const iSend = at("executeSend(");
    const iPreSend = at("preSend:");
    for (const [n, i] of Object.entries({ iFlag, iPre, iTrip, iModel, iCommit, iSend, iPreSend })) expect(i, n).toBeGreaterThan(-1);
    expect(iFlag).toBeLessThan(iPre);
    expect(iPre).toBeLessThan(iTrip);
    expect(iTrip).toBeLessThan(iModel);
    expect(iModel).toBeLessThan(iCommit);
    expect(iCommit).toBeLessThan(iSend);
    expect(iSend).toBeLessThan(iPreSend);
    expect(code).toMatch(/checkAutomation\(\{ channelId: job\.channelId, feature: job\.feature, chatId: conversationId \}\)/);
    const d = (s: string) => decide.indexOf(s);
    const iRun = d("await run([");
    const iValidate = d("guardAnswer(teks");
    const iFinal = decide.lastIndexOf("guardFinal("); // D-48: guardFinal juga dipakai untuk teks resmi gerbang (lebih awal); yang diurutkan di sini = pemeriksaan akhir jalur jawaban model
    const iGate = d("composeGate(");
    for (const [n, i] of Object.entries({ iRun, iValidate, iFinal, iGate })) expect(i, n).toBeGreaterThan(-1);
    expect(iRun).toBeLessThan(iGate); // gerbang D-48 hanya setelah klasifikasi model dan SEBELUM teks model diperiksa/dikirim
    expect(iGate).toBeLessThan(iValidate);
    expect(iRun).toBeLessThan(iValidate);
    expect(iValidate).toBeLessThan(iFinal);
  });
  it("hanya pipeline yang membuat job `ai_reply` dan hanya `runAutomationJob` yang memprosesnya; `ai-context.ts` tidak memanggil model", () => {
    const ctx = stripComments(read("src/modules/automation/ai-context.ts"));
    expect(ctx).not.toMatch(CALL_IDENTIFIERS);
    expect(ctx).not.toMatch(/\bfetch\(/);
    const creators = FILES.filter((f) => /kind:\s*"ai_reply"/.test(stripComments(read(f))));
    expect(creators).toEqual(["src/modules/automation/ai-reply.ts"]);
  });
});
