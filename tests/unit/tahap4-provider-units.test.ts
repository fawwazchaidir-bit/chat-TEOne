/**
 * @tahap-4 Provider AI (butir 7, ADR-0018): adapter OpenRouter (permintaan, pembacaan respons, pemetaan galat, kebersihan rahasia, batas host), provider tiruan,
 * pemilihan model/provider, batas modul. Tanpa jaringan (fetch disuntikkan), tanpa DB. Perilaku catatan `ai_runs` ada di tests/integration/tahap4-ai-runs.test.ts.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MODEL_ID_RE, REASONING_EFFORTS, getEnv, resetEnvCacheForTests } from "@/lib/env";
import { agentConfigV1, defaultConfig, parseConfig } from "@/modules/ai-agents";
import { createMockProvider, getProvider, resolveModel } from "@/modules/ai-agents/provider";
import { assertSafeBaseUrl, buildBody, categorizeHttp, createOpenRouterProvider, type OpenRouterConfig } from "@/modules/ai-agents/provider/openrouter";
import type { CompletionRequest } from "@/modules/ai-agents/provider";

const KEY = ["kunci", "uji", "rahasia", "1234567890"].join("-"); // bukan bentuk kunci sungguhan (agar pemindai rahasia tidak terpancing)
const LOOKALIKE = ["sk", "or", "v1", "abcdef1234567890zz"].join("-"); // bentuk kunci umum, disusun saat uji berjalan
const cfg = (o: Partial<OpenRouterConfig> = {}): OpenRouterConfig => ({ apiKey: KEY, baseUrl: "https://openrouter.ai/api/v1", timeoutMs: 5000, dataCollection: "deny", appUrl: "https://chat.contoh.invalid", production: false, ...o });
const req = (o: Partial<CompletionRequest> = {}): CompletionRequest => ({ model: "anthropic/claude-haiku-5-5", maxTokens: 64, temperature: 0, messages: [{ role: "system", content: "Instruksi CONTOH" }, { role: "user", content: "Halo" }], ...o });
type Call = { url: string; init: RequestInit };
const fakeFetch = (respond: (c: Call) => Response | Promise<Response>) => { const calls: Call[] = []; const f = (async (url: string | URL | Request, init?: RequestInit) => { const c = { url: String(url), init: init ?? {} }; calls.push(c); return respond(c); }) as typeof fetch; return { f, calls }; };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const ok = (extra: Record<string, unknown> = {}) => json({ id: "gen-123", model: "anthropic/claude-haiku-5-5-20260101", provider: "Anthropic", choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15, cost: 0.000123 }, ...extra });
const run = async (response: (c: Call) => Response | Promise<Response>, c: OpenRouterConfig = cfg(), r = req()) => { const { f, calls } = fakeFetch(response); const res = await createOpenRouterProvider({ config: c, fetchImpl: f }).complete(r); return { res, calls }; };

describe("@tahap-4 provider: permintaan ke OpenRouter", () => {
  it("POST ke {base}/chat/completions; kunci HANYA di header Authorization; tidak ada di URL atau badan; badan memuat model/messages/max_tokens/temperature", async () => {
    const { res, calls } = await run(() => ok());
    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(c.init.method).toBe("POST");
    const h = c.init.headers as Record<string, string>;
    expect(h.authorization).toBe(`Bearer ${KEY}`);
    expect(h["http-referer"]).toBe("https://chat.contoh.invalid");
    expect(c.url).not.toContain(KEY);
    expect(String(c.init.body)).not.toContain(KEY);
    const body = JSON.parse(String(c.init.body));
    expect(body).toMatchObject({ model: "anthropic/claude-haiku-5-5", max_tokens: 64, temperature: 0, messages: [{ role: "system", content: "Instruksi CONTOH" }, { role: "user", content: "Halo" }] });
    expect(c.init.redirect).toBe("error"); // kunci tidak boleh mengikuti pengalihan ke host lain
    expect(c.init.signal).toBeInstanceOf(AbortSignal); // batas waktu
  });
  it("preferensi privasi: data_collection=deny dikirim bawaan, dapat dimatikan; TIDAK ada penguncian penyedia (tanpa only/order)", () => {
    const withDeny = buildBody(cfg(), req());
    expect(withDeny.provider).toEqual({ data_collection: "deny" });
    expect(JSON.stringify(withDeny)).not.toMatch(/"only"|"order"/);
    expect(buildBody(cfg({ dataCollection: "tidak_dikirim" }), req()).provider).toBeUndefined();
    expect(buildBody(cfg(), req({ temperature: undefined })).temperature).toBeUndefined();
  });
  it("pra-pemeriksaan gagal-tertutup SEBELUM jaringan: tanpa kunci, model tidak sah, max_tokens di luar batas, tanpa pesan", async () => {
    for (const [label, c, r] of [
      ["tanpa kunci", cfg({ apiKey: undefined }), req()], ["model berisi spasi", cfg(), req({ model: "x y" })], ["model berisi URL", cfg(), req({ model: "http://evil/x" })],
      ["max_tokens 0", cfg(), req({ maxTokens: 0 })], ["max_tokens 9000", cfg(), req({ maxTokens: 9000 })], ["tanpa pesan", cfg(), req({ messages: [] })],
    ] as const) {
      const { res, calls } = await run(() => ok(), c, r);
      expect(res, label).toMatchObject({ ok: false, category: "konfigurasi" });
      expect(calls, `${label}: tidak boleh memanggil jaringan`).toHaveLength(0);
    }
  });
});

describe("@tahap-4 provider: pembacaan respons", () => {
  it("sukses lengkap: teks, model yang BENAR-BENAR menjawab, penyedia upstream, id, token, biaya", async () => {
    const { res } = await run(() => ok());
    expect(res).toMatchObject({ ok: true, text: "OK", finishReason: "stop", servedModel: "anthropic/claude-haiku-5-5-20260101", servedProvider: "Anthropic", requestRef: "gen-123", httpStatus: 200, usage: { promptTokens: 12, completionTokens: 3, totalTokens: 15, costUsd: 0.000123 } });
  });
  it("biaya/penyedia/model TIDAK dilaporkan → NULL ('belum diketahui'), bukan nol dan bukan galat", async () => {
    const { res } = await run(() => json({ choices: [{ message: { content: "Jawab" } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }));
    expect(res).toMatchObject({ ok: true, text: "Jawab", servedModel: null, servedProvider: null, requestRef: null, finishReason: null, usage: { promptTokens: 5, completionTokens: 2, totalTokens: null, costUsd: null } });
    const none = await run(() => json({ choices: [{ message: { content: "Jawab" } }] }));
    expect(none.res).toMatchObject({ ok: true, usage: { promptTokens: null, completionTokens: null, totalTokens: null, costUsd: null } });
  });
  it("angka usage yang aneh (negatif, desimal untuk token, string, NaN, sangat besar) tidak dipercaya → NULL", async () => {
    const { res } = await run(() => json({ choices: [{ message: { content: "x" } }], usage: { prompt_tokens: -1, completion_tokens: 1.5, total_tokens: "9", cost: -0.5 } }));
    expect(res).toMatchObject({ ok: true, usage: { promptTokens: null, completionTokens: null, totalTokens: null, costUsd: null } });
    const big = await run(() => json({ choices: [{ message: { content: "x" } }], usage: { cost: 1e9 } }));
    expect(big.res).toMatchObject({ ok: true, usage: { costUsd: null } });
  });
  it("bukan jawaban: choices kosong, isi kosong/spasi, bukan string, finish_reason 'error' → kategori yang tepat dan TIDAK dianggap berhasil", async () => {
    expect((await run(() => json({ choices: [] }))).res).toMatchObject({ ok: false, category: "tanpa_isi" });
    expect((await run(() => json({}))).res).toMatchObject({ ok: false, category: "tanpa_isi" });
    expect((await run(() => json({ choices: [{ message: { content: "   " } }] }))).res).toMatchObject({ ok: false, category: "tanpa_isi" });
    expect((await run(() => json({ choices: [{ message: { content: null } }] }))).res).toMatchObject({ ok: false, category: "tanpa_isi" });
    expect((await run(() => json({ choices: [{ message: { content: "sebagian" }, finish_reason: "error" }] }))).res).toMatchObject({ ok: false, category: "server" });
  });
  it("jawaban kosong karena batas token habis (finish_reason 'length', HTTP 200): tetap GALAT tanpa_isi, tetapi membawa pemakaian/biaya yang ditagih penyedia dan alasan selesai (ADR-0032)", async () => {
    const { res } = await run(() => json({
      id: "gen-kosong", model: "anthropic/claude-haiku-5-5-20261007", provider: "Claude Platform on AWS",
      choices: [{ message: { role: "assistant", content: "" }, finish_reason: "length" }],
      usage: { prompt_tokens: 9680, completion_tokens: 400, total_tokens: 10080, cost: 0.00117 },
    }));
    expect(res).toMatchObject({
      ok: false, category: "tanpa_isi", httpStatus: 200, finishReason: "length", servedModel: "anthropic/claude-haiku-5-5-20261007", servedProvider: "Claude Platform on AWS", requestRef: "gen-kosong",
      usage: { promptTokens: 9680, completionTokens: 400, totalTokens: 10080, costUsd: 0.00117 },
    });
    expect(res.ok ? "" : res.detail).toContain("finish_reason=length"); // tanpa isi prompt/jawaban
    // tanpa data pemakaian dari penyedia: tetap galat; nilai pemakaian = "belum diketahui" (null), BUKAN nol
    const bare = (await run(() => json({ choices: [{ message: { content: null }, finish_reason: "length" }] }))).res;
    expect(bare).toMatchObject({ ok: false, category: "tanpa_isi", usage: { promptTokens: null, completionTokens: null, costUsd: null } });
    // galat lain (mis. 500 / galat dalam badan) TIDAK membawa pemakaian: tidak ada yang ditagih/diklaim
    expect((await run(() => json({ error: { code: 500, message: "rusak" } }, 500))).res).not.toHaveProperty("usage");
  });
  it("parameter reasoning.effort HANYA dikirim bila diminta; tanpa itu badan permintaan sama seperti sebelumnya (ADR-0032)", async () => {
    const a = await run(() => ok(), cfg(), req());
    expect(JSON.parse(String(a.calls[0]!.init.body))).not.toHaveProperty("reasoning");
    const b = await run(() => ok(), cfg(), req({ reasoningEffort: "low" }));
    expect(JSON.parse(String(b.calls[0]!.init.body))).toMatchObject({ reasoning: { effort: "low" }, max_tokens: 64 });
  });
  it("galat DALAM badan dengan HTTP 200 diperlakukan sebagai galat (bukan jawaban)", async () => {
    expect((await run(() => json({ error: { code: 429, message: "Terlalu banyak" } }))).res).toMatchObject({ ok: false, category: "rate_limit", httpStatus: 200 });
    expect((await run(() => json({ error: { code: 402, message: "Kredit habis" } }))).res).toMatchObject({ ok: false, category: "kredit_habis" });
    expect((await run(() => json({ error: { message: "tak jelas" } }))).res).toMatchObject({ ok: false, category: "server" });
  });
  it("badan bukan JSON / bukan objek → respons_tidak_valid", async () => {
    expect((await run(() => new Response("<html>gateway</html>", { status: 200 }))).res).toMatchObject({ ok: false, category: "respons_tidak_valid" });
    expect((await run(() => json([1, 2]))).res).toMatchObject({ ok: false, category: "respons_tidak_valid" });
    expect((await run(() => new Response("", { status: 200 }))).res).toMatchObject({ ok: false, category: "respons_tidak_valid" });
  });
  it("teks panjang dan karakter aneh tidak mengubah hasil (apa adanya); id/model dipotong ke batas kolom DB", async () => {
    const { res } = await run(() => ok({ id: "x".repeat(500), model: "m".repeat(500), choices: [{ message: { content: "baris1\nbaris2" }, finish_reason: "stop" }] }));
    expect(res).toMatchObject({ ok: true, text: "baris1\nbaris2" });
    if (res.ok) { expect(res.requestRef!.length).toBe(200); expect(res.servedModel!.length).toBe(160); }
  });
});

describe("@tahap-4 provider: pemetaan galat HTTP dan jaringan (tanpa percobaan ulang)", () => {
  it("kode HTTP → kategori", () => {
    const m: [number, string][] = [[400, "permintaan_ditolak"], [404, "permintaan_ditolak"], [422, "permintaan_ditolak"], [401, "autentikasi"], [403, "autentikasi"], [402, "kredit_habis"], [408, "timeout"], [429, "rate_limit"], [500, "server"], [502, "server"], [503, "server"]];
    for (const [s, c] of m) expect(categorizeHttp(s), String(s)).toBe(c);
  });
  it("respons non-2xx: kategori sesuai, HTTP status tercatat, pesan penyedia dipakai bila ada; SATU panggilan saja", async () => {
    for (const [status, cat] of [[401, "autentikasi"], [402, "kredit_habis"], [429, "rate_limit"], [503, "server"], [400, "permintaan_ditolak"]] as const) {
      const { res, calls } = await run(() => json({ error: { code: status, message: `galat ${status}` } }, status));
      expect(res, String(status)).toMatchObject({ ok: false, category: cat, httpStatus: status, detail: `galat ${status}` });
      expect(calls).toHaveLength(1); // tidak ada percobaan ulang
    }
    expect((await run(() => new Response("gateway rusak", { status: 502 }))).res).toMatchObject({ ok: false, category: "server", httpStatus: 502, detail: "HTTP 502" });
  });
  it("timeout (AbortError/TimeoutError) → timeout; kegagalan fetch lain → jaringan; tidak melempar", async () => {
    const abort = Object.assign(new Error("x"), { name: "TimeoutError" });
    expect((await run(() => { throw abort; })).res).toMatchObject({ ok: false, category: "timeout" });
    expect((await run(() => { throw Object.assign(new Error("y"), { name: "AbortError" }); })).res).toMatchObject({ ok: false, category: "timeout" });
    expect((await run(() => { throw new TypeError("fetch failed"); })).res).toMatchObject({ ok: false, category: "jaringan" });
  });
  it("redirect (fetch menolak karena redirect:'error') → jaringan; kunci tidak diikutkan ke host lain", async () => {
    const { res, calls } = await run(() => { throw new TypeError("redirect mode is set to error"); });
    expect(res).toMatchObject({ ok: false, category: "jaringan" });
    expect(calls).toHaveLength(1);
  });
});

describe("@tahap-4 provider: kebersihan rahasia", () => {
  it("kunci tidak pernah muncul pada hasil galat — walau penyedia memantulkannya di pesan galat", async () => {
    const results = [
      (await run(() => json({ error: { message: `Kunci ${KEY} tidak valid` } }, 401))).res,
      (await run(() => json({ error: { message: `bad key ${LOOKALIKE}` } }, 401))).res,
      (await run(() => { throw new Error(`gagal dengan ${KEY}`); })).res,
      (await run(() => ok(), cfg({ apiKey: undefined }))).res,
    ];
    for (const r of results) { const s = JSON.stringify(r); expect(s).not.toContain(KEY); expect(s).not.toContain(LOOKALIKE); }
    expect(results[0]).toMatchObject({ ok: false, detail: "Kunci [disamarkan] tidak valid" });
  });
  it("detail galat dibatasi 200 karakter dan tanpa karakter kontrol; isi prompt tidak pernah ikut", async () => {
    const { res } = await run(() => json({ error: { message: `A${String.fromCharCode(0)}B\n${"z".repeat(500)}` } }, 400), cfg(), req({ messages: [{ role: "user", content: "ISI-PROMPT-RAHASIA" }] }));
    expect(res.ok).toBe(false);
    if (!res.ok) { expect(res.detail.length).toBeLessThanOrEqual(200); expect(res.detail).not.toMatch(new RegExp(`[${String.fromCharCode(0)}-${String.fromCharCode(31)}]`)); expect(res.detail).not.toContain("ISI-PROMPT-RAHASIA"); }
  });
});

describe("@tahap-4 provider: batas host (SSRF / kebocoran kunci)", () => {
  it("kunci hanya boleh dikirim ke openrouter.ai (https); host lain ditolak di production DAN di staging; localhost hanya non-production", () => {
    expect(() => assertSafeBaseUrl(cfg())).not.toThrow();
    expect(() => assertSafeBaseUrl(cfg({ baseUrl: "http://openrouter.ai/api/v1" }))).toThrow(/https/);
    expect(() => assertSafeBaseUrl(cfg({ baseUrl: "https://openrouter.ai.evil.example/api/v1" }))).toThrow(/tidak diizinkan/);
    expect(() => assertSafeBaseUrl(cfg({ baseUrl: "https://evil.example/api/v1" }))).toThrow(/tidak diizinkan/);
    expect(() => assertSafeBaseUrl(cfg({ baseUrl: "https://user:pw@openrouter.ai/api/v1" }))).toThrow(/kredensial/);
    expect(() => assertSafeBaseUrl(cfg({ baseUrl: "http://127.0.0.1:9999/v1" }))).not.toThrow(); // mock server uji (non-production)
    expect(() => assertSafeBaseUrl(cfg({ baseUrl: "http://localhost:9999/v1" }))).not.toThrow();
    expect(() => assertSafeBaseUrl(cfg({ baseUrl: "http://127.0.0.1:9999/v1", production: true }))).toThrow(/tidak diizinkan/);
  });
  it("host tidak aman → konfigurasi (tanpa memanggil jaringan, kunci tidak terkirim)", async () => {
    const { res, calls } = await run(() => ok(), cfg({ baseUrl: "https://evil.example/v1" }));
    expect(res).toMatchObject({ ok: false, category: "konfigurasi" });
    expect(calls).toHaveLength(0);
  });
});

describe("@tahap-4 provider: provider tiruan, pemilihan provider dan model", () => {
  const prev = { ...process.env };
  afterEach(() => { process.env = { ...prev }; resetEnvCacheForTests(); });

  it("MockProvider deterministik, tanpa jaringan, melaporkan model/penyedia 'mock' dan biaya 0; responder dapat disuntikkan", async () => {
    const m = createMockProvider();
    const a = await m.complete(req()), b = await m.complete(req());
    expect(a).toEqual(b);
    expect(a).toMatchObject({ ok: true, servedProvider: "mock", usage: { costUsd: 0 } });
    const custom = createMockProvider(() => ({ ok: false, category: "timeout", httpStatus: null, detail: "x", latencyMs: 1 }));
    expect(await custom.complete(req())).toMatchObject({ ok: false, category: "timeout" });
  });
  it("env batas token keluaran dan penalaran (ADR-0032): bawaan 1500 / tidak diatur; baris KOSONG atau spasi = bawaan (tidak mematikan aplikasi); nilai di luar batas atau tidak sah ditolak", () => {
    const set = (e: Record<string, string | undefined>) => { for (const k of ["AI_MAX_OUTPUT_TOKENS", "AI_REASONING_EFFORT"]) delete process.env[k]; Object.assign(process.env, Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined))); resetEnvCacheForTests(); };
    set({});
    expect(getEnv().AI_MAX_OUTPUT_TOKENS).toBe(1500); expect(getEnv().AI_REASONING_EFFORT).toBeUndefined();
    set({ AI_MAX_OUTPUT_TOKENS: "", AI_REASONING_EFFORT: "" });
    expect(getEnv().AI_MAX_OUTPUT_TOKENS).toBe(1500); expect(getEnv().AI_REASONING_EFFORT).toBeUndefined();
    set({ AI_MAX_OUTPUT_TOKENS: "  ", AI_REASONING_EFFORT: "  " });
    expect(getEnv().AI_MAX_OUTPUT_TOKENS).toBe(1500); expect(getEnv().AI_REASONING_EFFORT).toBeUndefined();
    for (const e of REASONING_EFFORTS) { set({ AI_MAX_OUTPUT_TOKENS: "900", AI_REASONING_EFFORT: e }); expect(getEnv()).toMatchObject({ AI_MAX_OUTPUT_TOKENS: 900, AI_REASONING_EFFORT: e }); }
    for (const bad of [{ AI_MAX_OUTPUT_TOKENS: "99" }, { AI_MAX_OUTPUT_TOKENS: "8193" }, { AI_MAX_OUTPUT_TOKENS: "1500.5" }, { AI_MAX_OUTPUT_TOKENS: "banyak" }, { AI_REASONING_EFFORT: "ekstrem" }, { AI_REASONING_EFFORT: "High" }]) {
      set(bad);
      expect(() => getEnv(), JSON.stringify(bad)).toThrow();
    }
  });
  it("getProvider: bawaan mock; openrouter bila dipilih; mock DITOLAK di production (gagal-tertutup)", () => {
    process.env.AI_PROVIDER = "mock"; process.env.APP_ENV = "test"; resetEnvCacheForTests();
    expect(getProvider().name).toBe("mock");
    process.env.AI_PROVIDER = "openrouter"; resetEnvCacheForTests();
    expect(getProvider().name).toBe("openrouter");
    process.env.AI_PROVIDER = "mock"; process.env.APP_ENV = "production"; resetEnvCacheForTests();
    expect(() => getProvider()).toThrow(/production/);
    delete process.env.AI_PROVIDER; process.env.APP_ENV = "staging"; resetEnvCacheForTests();
    expect(getProvider().name).toBe("mock");
  });
  it("resolveModel: model agent (sah) → bawaan lingkungan; model tak sah/kosong diabaikan; bawaan dapat diganti lewat env tanpa kode", () => {
    process.env.AI_DEFAULT_MODEL = "google/gemini-uji"; resetEnvCacheForTests();
    expect(resolveModel("openai/gpt-uji")).toBe("openai/gpt-uji");
    expect(resolveModel("")).toBe("google/gemini-uji");
    expect(resolveModel(null)).toBe("google/gemini-uji");
    expect(resolveModel(undefined)).toBe("google/gemini-uji");
    expect(resolveModel("model dengan spasi")).toBe("google/gemini-uji");
    expect(resolveModel("http://evil/x")).toBe("google/gemini-uji");
    expect(resolveModel("x".repeat(121))).toBe("google/gemini-uji");
    delete process.env.AI_DEFAULT_MODEL; resetEnvCacheForTests();
    expect(resolveModel(null)).toBe("anthropic/claude-haiku-5-5"); // ASUMSI awal D-09, hanya sebagai bawaan skema env
  });
  it("AI_DEFAULT_MODEL tak sah ditolak saat konfigurasi dimuat (pesan menyebut nama variabel, bukan nilai)", async () => {
    process.env.AI_DEFAULT_MODEL = "bukan model!"; resetEnvCacheForTests();
    const { getEnv } = await import("@/lib/env");
    expect(() => getEnv()).toThrow(/AI_DEFAULT_MODEL/);
    try { getEnv(); } catch (e) { expect(String(e)).not.toContain("bukan model!"); }
  });
  it("MODEL_ID_RE: menerima ID penyedia lazim, menolak karakter berbahaya", () => {
    for (const ok of ["anthropic/claude-haiku-5-5", "google/gemini-2.5-flash", "openai/gpt-4o-mini", "vendor/model:free", "mistralai/mistral-7b-instruct:nitro", "claude-haiku-5-5"]) expect(MODEL_ID_RE.test(ok), ok).toBe(true);
    for (const bad of ["", " ", "a b", "a/b/c/d", "../x", "a?b=c", "a#b", "http://x", "-x", "x\ny"]) expect(MODEL_ID_RE.test(bad), JSON.stringify(bad)).toBe(false);
  });
  it("konfigurasi agent memuat `model` opsional (bawaan kosong); ID tak sah ditolak; konfigurasi lama tanpa model tetap terbaca", () => {
    expect(defaultConfig().model).toBe("");
    expect(agentConfigV1.safeParse({ skema: "agent-v1", model: "google/gemini-uji" }).success).toBe(true);
    expect(agentConfigV1.safeParse({ skema: "agent-v1", model: "bukan model" }).success).toBe(false);
    expect(parseConfig({ skema: "agent-v1", peran: "x" }).kind).toBe("v1");
  });
});

describe("@tahap-4 provider: batas modul (AGENTS.md §5, ADR-0018)", () => {
  const root = join(__dirname, "../..");
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  it("hanya provider/openrouter.ts yang memanggil fetch atau menyebut openrouter.ai; skrip/env/config boleh merujuk nama tetapi tanpa HTTP", () => {
    const files = walk(join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f));
    const withFetch = files.filter((f) => /\bfetch\b/.test(readFileSync(f, "utf8")) && !/src\/components\//.test(f)).map((f) => f.replace(root + "/", ""));
    // `fetch` di sisi server: klien Graph (Meta) dan adapter OpenRouter saja
    expect(withFetch.sort()).toEqual(["src/modules/ai-agents/provider/openrouter.ts", "src/modules/whatsapp-adapter/client.ts"].sort());
    const mentions = files.filter((f) => /openrouter\.ai/.test(readFileSync(f, "utf8"))).map((f) => f.replace(root + "/", ""));
    expect(mentions.sort()).toEqual(["src/lib/env.ts", "src/modules/ai-agents/provider/openrouter.ts"]); // host (konfigurasi) di env.ts + adapter; KUNCI hanya di adapter (tes khusus di tahap4-provider-callers, ADR-0021)
  });
  it("folder provider hanya mengimpor yang diizinkan (tanpa Meta, outbox, inbox, otomatisasi, knowledge, program-cards); tanpa karakter tersembunyi", () => {
    const ALLOWED = [/^\.\//, /^drizzle-orm$/, /^@\/db\//, /^@\/lib\/env$/, /^\.\.\/budget-trip$/, /^\.\.\/privacy$/]; // ../budget-trip = tindakan batas biaya (ADR-0019); ../privacy = minimisasi data (ADR-0020): murni, tanpa jaringan/DB/modul lain
    const dir = join(root, "src/modules/ai-agents/provider");
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
      const src = readFileSync(join(dir, f), "utf8");
      for (const m of src.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?from\s+["']([^"']+)["']/g)) expect(ALLOWED.some((re) => re.test(m[1]!)), `${f} mengimpor ${m[1]}`).toBe(true);
      for (const ch of src) { const c = ch.codePointAt(0)!; expect((c < 0x20 && c !== 9 && c !== 10) || (c >= 0x7f && c <= 0x9f) || c === 0xfeff || (c >= 0x200b && c <= 0x200f) || c === 0xa0, `${f} U+${c.toString(16)}`).toBe(false); }
    }
  });
  it("kunci API tidak ditulis di berkas mana pun di repository (nama variabel boleh; nilai tidak)", () => {
    const files = walk(root).filter((f) => !/node_modules|\.next|\.git\/|\.data|\.test-results|test-results|\.tools|package-lock/.test(f) && /\.(ts|tsx|md|json|yml|yaml|sh|example|env)$/.test(f));
    for (const f of files) expect(/sk-or-[A-Za-z0-9_-]{16,}/.test(readFileSync(f, "utf8")), f.replace(root + "/", "")).toBe(false);
  });
});
