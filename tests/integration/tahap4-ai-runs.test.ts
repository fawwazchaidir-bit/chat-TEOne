/**
 * @tahap-4 Catatan pemakaian AI (`ai_runs`, migrasi 0011) dan pelari panggilan (butir 7, ADR-0018) terhadap SERVER OPENROUTER TIRUAN lokal (node:http, 127.0.0.1).
 * Tidak ada jaringan nyata dan tidak ada kunci nyata. Hasil = SIMULASI: format respons yang ditiru adalah ASUMSI yang belum diverifikasi ke dokumentasi resmi.
 */
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, runCompletion, summarizeRuns, type CompletionRequest } from "@/modules/ai-agents";
import { ownerQuery, resetDb } from "../helpers/db";

const KEY = ["kunci", "uji", "tiruan", "9876543210"].join("-");
type Seen = { method: string; url: string; headers: http.IncomingHttpHeaders; body: string };
let server: http.Server, other: http.Server;
let base = "", otherBase = "";
let seen: Seen[] = [], otherSeen: Seen[] = [];
let handler: (req: Seen, res: http.ServerResponse) => void | Promise<void> = () => undefined;
const prev = { ...process.env };

const listen = (s: http.Server) => new Promise<string>((r) => s.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
beforeAll(async () => {
  server = http.createServer((rq, rs) => { const chunks: Buffer[] = []; rq.on("data", (c) => chunks.push(c)); rq.on("end", async () => { const s: Seen = { method: rq.method!, url: rq.url!, headers: rq.headers, body: Buffer.concat(chunks).toString("utf8") }; seen.push(s); await handler(s, rs); }); });
  other = http.createServer((rq, rs) => { otherSeen.push({ method: rq.method!, url: rq.url!, headers: rq.headers, body: "" }); rs.writeHead(200, { "content-type": "application/json" }); rs.end("{}"); });
  base = await listen(server);
  otherBase = await listen(other);
});
afterAll(async () => { server.close(); other.close(); await closeDb(); });
beforeEach(async () => {
  await resetDb();
  seen = []; otherSeen = [];
  process.env.AI_PROVIDER = "openrouter"; process.env.OPENROUTER_API_KEY = KEY; process.env.OPENROUTER_BASE_URL = `${base}/api/v1`; process.env.OPENROUTER_TIMEOUT_MS = "5000";
  resetEnvCacheForTests();
  handler = (_r, res) => reply(res, 200, okBody());
});
afterEach(() => { process.env = { ...prev }; resetEnvCacheForTests(); });

const reply = (res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(typeof body === "string" ? body : JSON.stringify(body)); };
const okBody = (o: Record<string, unknown> = {}) => ({ id: "gen-abc", model: "anthropic/claude-haiku-5-5-20260101", provider: "Anthropic", choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }], usage: { prompt_tokens: 20, completion_tokens: 4, total_tokens: 24, cost: 0.00042 }, ...o });
const request = (o: Partial<CompletionRequest> = {}): CompletionRequest => ({ model: "anthropic/claude-haiku-5-5", maxTokens: 32, temperature: 0, messages: [{ role: "system", content: "Instruksi CONTOH" }, { role: "user", content: "PROMPT-RAHASIA-UJI halo" }], ...o });
const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const lastRun = async () => (await q("select * from ai_runs order by created_at desc limit 1"))[0];
const err = async (sql: string, p: unknown[] = []) => { try { await ownerQuery(sql, p); return null; } catch (e) { return e as { code?: string; message: string; constraint?: string }; } };

describe("@tahap-4 ai_runs: panggilan berhasil dicatat lengkap", () => {
  it("baris selesai: provider, model diminta vs model yang BENAR-BENAR menjawab, penyedia upstream, token, biaya, latensi, id permintaan, jumlah karakter; tanpa isi prompt/jawaban", async () => {
    const agent = (await q("insert into ai_agents(name) values('Agen CONTOH') returning id"))[0].id as string;
    const ver = (await q("insert into ai_agent_versions(agent_id, version_no, config) values($1,1,'{}') returning id", [agent]))[0].id as string;
    const src = [{ tipe: "knowledge" as const, id: randomUUID(), versionNo: 3 }, { tipe: "kartu" as const, id: randomUUID(), versionNo: 2 }];
    const { runId, result } = await runCompletion({ purpose: "set_uji", request: request(), agentId: agent, agentVersionId: ver, sourceVersions: src });
    expect(result).toMatchObject({ ok: true, text: "OK" });
    const row = (await q("select * from ai_runs where id = $1", [runId]))[0];
    expect(row).toMatchObject({
      purpose: "set_uji", environment: "test", provider: "openrouter", requested_model: "anthropic/claude-haiku-5-5", served_model: "anthropic/claude-haiku-5-5-20260101", served_provider: "Anthropic",
      agent_id: agent, agent_version_id: ver, status: "ok", error_category: null, http_status: 200, prompt_tokens: 20, completion_tokens: 4, total_tokens: 24, request_ref: "gen-abc", response_chars: 2,
    });
    expect(Number(row.cost_usd)).toBeCloseTo(0.00042, 6);
    expect(row.prompt_chars).toBe("Instruksi CONTOH".length + "PROMPT-RAHASIA-UJI halo".length);
    expect(row.latency_ms).toBeGreaterThanOrEqual(0);
    expect(row.finished_at).not.toBeNull();
    expect(row.source_versions).toEqual(src);
    expect(JSON.stringify(row)).not.toContain("PROMPT-RAHASIA-UJI"); // isi tidak disimpan
    expect(JSON.stringify(row)).not.toContain(KEY);
  });
  it("biaya tidak dilaporkan penyedia → cost_usd NULL ('belum diketahui'), bukan 0; model/penyedia yang menjawab NULL bila tidak dilaporkan", async () => {
    handler = (_r, res) => reply(res, 200, { choices: [{ message: { content: "Jawab" } }], usage: { prompt_tokens: 7, completion_tokens: 2 } });
    const { result } = await runCompletion({ purpose: "probe", request: request() });
    expect(result.ok).toBe(true);
    expect(await lastRun()).toMatchObject({ status: "ok", cost_usd: null, served_model: null, served_provider: null, prompt_tokens: 7, total_tokens: null });
  });
  it("permintaan ke server: POST /api/v1/chat/completions, kunci HANYA di header Authorization, tidak di URL/badan, preferensi privasi ikut", async () => {
    await runCompletion({ purpose: "probe", request: request() });
    expect(seen).toHaveLength(1);
    const s = seen[0]!;
    expect([s.method, s.url]).toEqual(["POST", "/api/v1/chat/completions"]);
    expect(s.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(s.url).not.toContain(KEY);
    expect(s.body).not.toContain(KEY);
    expect(JSON.parse(s.body)).toMatchObject({ model: "anthropic/claude-haiku-5-5", max_tokens: 32, provider: { data_collection: "deny" } });
  });
  it("pencatatan DAHULU: saat server menerima permintaan, baris `berjalan` sudah ada di DB (tidak ada biaya tanpa jejak)", async () => {
    let during: Record<string, unknown> | undefined;
    handler = async (_r, res) => { during = (await q("select status, finished_at, requested_model, provider from ai_runs"))[0]; reply(res, 200, okBody()); };
    await runCompletion({ purpose: "probe", request: request() });
    expect(during).toMatchObject({ status: "berjalan", finished_at: null, requested_model: "anthropic/claude-haiku-5-5", provider: "openrouter" });
    expect((await lastRun()).status).toBe("ok");
  });
});

describe("@tahap-4 ai_runs: kegagalan dicatat dengan kategori, tanpa percobaan ulang", () => {
  it("401/402/429/500/400/non-JSON/badan kosong → status gagal + kategori + HTTP status; SATU permintaan per panggilan; tanpa isi prompt", async () => {
    const cases: [string, number, unknown, string][] = [
      ["401", 401, { error: { code: 401, message: "kunci ditolak" } }, "autentikasi"], ["402", 402, { error: { code: 402, message: "kredit habis" } }, "kredit_habis"], ["429", 429, { error: { code: 429, message: "pelan" } }, "rate_limit"],
      ["500", 500, { error: { code: 500, message: "rusak" } }, "server"], ["400", 400, { error: { code: 400, message: "model tidak ada" } }, "permintaan_ditolak"],
      ["html", 200, "<html>gateway</html>", "respons_tidak_valid"], ["kosong", 200, { choices: [] }, "tanpa_isi"],
    ];
    for (const [label, status, body, cat] of cases) {
      seen = [];
      handler = (_r, res) => reply(res, status, body);
      const { runId, result } = await runCompletion({ purpose: "probe", request: request() });
      expect(result, label).toMatchObject({ ok: false, category: cat });
      expect(seen, label).toHaveLength(1);
      const row = (await q("select * from ai_runs where id = $1", [runId]))[0];
      expect(row, label).toMatchObject({ status: "gagal", error_category: cat, http_status: status, cost_usd: null, finished_at: expect.anything() });
      expect(JSON.stringify(row), label).not.toContain("PROMPT-RAHASIA-UJI");
      await ownerQuery("truncate ai_budget_trips"); // butir 8: 402 (kredit_habis) kini membuka catatan batas biaya yang memblokir panggilan berikutnya; perilaku itu diuji di tahap4-budget.test.ts
    }
  });
  it("jawaban kosong karena batas token habis (HTTP 200, finish_reason 'length'): baris tetap GAGAL/tanpa_isi, tetapi token + biaya yang ditagih penyedia TERCATAT dan masuk ringkasan biaya (ADR-0032)", async () => {
    handler = (_r, res) => reply(res, 200, {
      id: "gen-kosong", model: "anthropic/claude-haiku-5-5-20261007", provider: "Claude Platform on AWS",
      choices: [{ message: { role: "assistant", content: "" }, finish_reason: "length" }], usage: { prompt_tokens: 9680, completion_tokens: 400, total_tokens: 10080, cost: 0.00117 },
    });
    const from = new Date(Date.now() - 60_000);
    const { runId, result } = await runCompletion({ purpose: "set_uji", request: request({ maxTokens: 400 }) });
    expect(result).toMatchObject({ ok: false, category: "tanpa_isi", finishReason: "length" });
    const row = (await q("select * from ai_runs where id = $1", [runId]))[0];
    expect(row).toMatchObject({
      status: "gagal", error_category: "tanpa_isi", http_status: 200, served_model: "anthropic/claude-haiku-5-5-20261007", served_provider: "Claude Platform on AWS",
      request_ref: "gen-kosong", prompt_tokens: 9680, completion_tokens: 400, total_tokens: 10080, response_chars: 0, finished_at: expect.anything(),
    });
    expect(Number(row.cost_usd)).toBeCloseTo(0.00117, 6);
    expect(JSON.stringify(row)).not.toContain("PROMPT-RAHASIA-UJI");
    // Biaya panggilan gagal-tetapi-ditagih kini terhitung (bukan "tidak diketahui") di ringkasan dan penjaga biaya.
    const sum = await summarizeRuns(from, new Date(Date.now() + 60_000));
    expect(sum).toMatchObject({ total: 1, gagal: 1, completionTokens: 400 });
    expect(sum.costUsdKnown).toBeCloseTo(0.00117, 6);
    expect(sum.costUnknownRuns).toBe(0);
    // Tanpa data pemakaian dari penyedia: biaya tetap NULL (belum diketahui) dan dihitung konservatif oleh penjaga biaya.
    handler = (_r, res) => reply(res, 200, { choices: [{ message: { content: "" }, finish_reason: "length" }] });
    const bare = await runCompletion({ purpose: "set_uji", request: request() });
    expect((await q("select * from ai_runs where id = $1", [bare.runId]))[0]).toMatchObject({ status: "gagal", error_category: "tanpa_isi", cost_usd: null, prompt_tokens: null });
    // ... dan TERLIHAT di ringkasan sebagai biaya belum diketahui (gagal-setelah-terkirim), tidak lagi hilang; galat murni jaringan/HTTP tetap tidak dihitung.
    const sum2 = await summarizeRuns(from, new Date(Date.now() + 60_000));
    expect(sum2).toMatchObject({ total: 2, gagal: 2, costUnknownRuns: 1 });
    expect(sum2.costUsdKnown).toBeCloseTo(0.00117, 6);
    handler = (_r, res) => reply(res, 500, { error: { code: 500, message: "rusak" } });
    await runCompletion({ purpose: "set_uji", request: request() });
    expect((await summarizeRuns(from, new Date(Date.now() + 60_000))).costUnknownRuns).toBe(1); // 500 murni bukan 'mungkin ditagih'
  });
  it("timeout → gagal 'timeout'", async () => {
    process.env.OPENROUTER_TIMEOUT_MS = "500"; resetEnvCacheForTests();
    handler = async (_r, res) => { await new Promise((r) => setTimeout(r, 1200)); reply(res, 200, okBody()); };
    const { result } = await runCompletion({ purpose: "probe", request: request() });
    expect(result).toMatchObject({ ok: false, category: "timeout" });
    expect(await lastRun()).toMatchObject({ status: "gagal", error_category: "timeout", http_status: null });
  });
  it("PENGALIHAN (redirect) ke host lain ditolak dan kunci TIDAK sampai ke host kedua", async () => {
    handler = (_r, res) => { res.writeHead(307, { location: `${otherBase}/steal` }); res.end(); };
    const { result } = await runCompletion({ purpose: "probe", request: request() });
    expect(result).toMatchObject({ ok: false, category: "jaringan" });
    expect(otherSeen).toHaveLength(0);
    expect(await lastRun()).toMatchObject({ status: "gagal", error_category: "jaringan" });
  });
  it("server mati (koneksi ditolak) → jaringan; tidak melempar", async () => {
    process.env.OPENROUTER_BASE_URL = "http://127.0.0.1:1/api/v1"; resetEnvCacheForTests();
    const { result } = await runCompletion({ purpose: "probe", request: request() });
    expect(result).toMatchObject({ ok: false, category: "jaringan" });
  });
  it("konfigurasi: tanpa kunci → gagal 'konfigurasi' TANPA menyentuh jaringan; baris tetap dicatat (jejak percobaan)", async () => {
    delete process.env.OPENROUTER_API_KEY; resetEnvCacheForTests();
    const { result } = await runCompletion({ purpose: "probe", request: request() });
    expect(result).toMatchObject({ ok: false, category: "konfigurasi" });
    expect(seen).toHaveLength(0);
    expect(await lastRun()).toMatchObject({ status: "gagal", error_category: "konfigurasi" });
  });
  it("host tidak aman untuk kunci (bukan openrouter.ai/localhost) → konfigurasi; jaringan tidak disentuh", async () => {
    process.env.OPENROUTER_BASE_URL = "https://evil.example/api/v1"; resetEnvCacheForTests();
    expect((await runCompletion({ purpose: "probe", request: request() })).result).toMatchObject({ ok: false, category: "konfigurasi" });
    expect(seen).toHaveLength(0);
  });
  it("kunci yang dipantulkan penyedia di pesan galat tidak pernah masuk ke hasil maupun DB", async () => {
    handler = (_r, res) => reply(res, 401, { error: { message: `kunci ${KEY} salah` } });
    const { result } = await runCompletion({ purpose: "probe", request: request() });
    expect(JSON.stringify(result)).not.toContain(KEY);
    expect(JSON.stringify(await q("select * from ai_runs"))).not.toContain(KEY);
  });
  it("GAGAL MENCATAT → TIDAK ADA panggilan ke penyedia (kategori 'pencatatan')", async () => {
    const { result, runId } = await runCompletion({ purpose: "probe", request: request(), agentId: randomUUID() }); // FK agent tidak ada → insert gagal
    expect(runId).toBeNull();
    expect(result).toMatchObject({ ok: false, category: "pencatatan" });
    expect(seen).toHaveLength(0);
    expect((await q("select count(*)::int n from ai_runs"))[0].n).toBe(0);
  });
  it("adapter melempar galat tak terduga → baris diselesaikan sebagai gagal 'galat_internal' (bukan menggantung)", async () => {
    const provider = createMockProvider(() => { throw new Error("meledak"); });
    const { result } = await runCompletion({ purpose: "probe", request: request(), provider });
    expect(result).toMatchObject({ ok: false, category: "galat_internal" });
    expect(await lastRun()).toMatchObject({ status: "gagal", error_category: "galat_internal", provider: "mock" });
  });
  it("penyelesaian bersyarat: baris yang sudah diselesaikan pihak lain tidak ditimpa", async () => {
    const provider = createMockProvider(async () => {
      await ownerQuery("update ai_runs set status='gagal', error_category='galat_internal', finished_at=now() where status='berjalan'");
      return { ok: true, text: "x", finishReason: "stop", servedModel: "m", servedProvider: "p", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0.1 }, httpStatus: 200, latencyMs: 1 };
    });
    await runCompletion({ purpose: "probe", request: request(), provider });
    expect(await lastRun()).toMatchObject({ status: "gagal", error_category: "galat_internal", cost_usd: null });
  });
});

describe("@tahap-4 ai_runs: provider default per lingkungan", () => {
  it("tanpa provider eksplisit dan AI_PROVIDER=mock → baris provider 'mock' (tanpa jaringan), biaya 0", async () => {
    process.env.AI_PROVIDER = "mock"; resetEnvCacheForTests();
    const { result } = await runCompletion({ purpose: "simulasi", request: request() });
    expect(result).toMatchObject({ ok: true });
    expect(await lastRun()).toMatchObject({ provider: "mock", status: "ok", served_provider: "mock" });
    expect(Number((await lastRun()).cost_usd)).toBe(0);
    expect(seen).toHaveLength(0);
  });
  it("production + mock → ditolak gagal-tertutup (tanpa baris, tanpa panggilan)", async () => {
    process.env.AI_PROVIDER = "mock"; process.env.APP_ENV = "production"; resetEnvCacheForTests();
    const { result, runId } = await runCompletion({ purpose: "jawab", request: request() });
    expect(result).toMatchObject({ ok: false, category: "konfigurasi" });
    expect(runId).toBeNull();
  });
});

describe("@tahap-4 ai_runs: append-only di database (migrasi 0011)", () => {
  const mk = async (status: "berjalan" | "ok" | "gagal" = "berjalan") => {
    const id = (await q("insert into ai_runs(purpose, environment, provider, requested_model, prompt_chars) values('probe','test','mock','m',5) returning id"))[0].id as string;
    if (status === "ok") await ownerQuery("update ai_runs set status='ok', finished_at=now() where id=$1", [id]);
    if (status === "gagal") await ownerQuery("update ai_runs set status='gagal', error_category='timeout', finished_at=now() where id=$1", [id]);
    return id;
  };
  it("DELETE ditolak (TE030) — bahkan untuk pemilik tabel; peran aplikasi tidak punya hak DELETE/TRUNCATE", async () => {
    const id = await mk();
    expect((await err("delete from ai_runs where id=$1", [id]))?.code).toBe("TE030");
    const app = await getDb().execute(`delete from ai_runs where id = '${id}'` as never).then(() => null).catch((e: { cause?: { code?: string }; code?: string }) => e.cause?.code ?? e.code);
    expect(app).toBe("42501"); // permission denied
    expect((await q("select count(*)::int n from ai_runs"))[0].n).toBe(1);
  });
  it("berjalan → ok/gagal SEKALI; setelah selesai tidak dapat diubah lagi; berjalan → berjalan ditolak", async () => {
    const id = await mk();
    expect((await err("update ai_runs set status='berjalan' where id=$1", [id]))?.code).toBe("TE030");
    expect(await err("update ai_runs set status='ok', finished_at=now(), total_tokens=3 where id=$1", [id])).toBeNull();
    expect((await err("update ai_runs set total_tokens=99 where id=$1", [id]))?.code).toBe("TE030");
    expect((await err("update ai_runs set status='gagal', error_category='timeout' where id=$1", [id]))?.code).toBe("TE030");
    const failed = await mk("gagal");
    expect((await err("update ai_runs set status='ok' where id=$1", [failed]))?.code).toBe("TE030");
  });
  it("kolom identitas panggilan tidak dapat diubah saat menyelesaikan (provider, model diminta, tujuan, lingkungan, agent, versi, sumber, jumlah karakter, waktu dibuat)", async () => {
    const changes = ["provider='openrouter'", "requested_model='lain'", "purpose='jawab'", "environment='production'", "prompt_chars=999", "created_at=now() - interval '1 day'", "source_versions='[1]'::jsonb", "created_by=gen_random_uuid()"];
    for (const c of changes) {
      const id = await mk();
      expect((await err(`update ai_runs set status='ok', finished_at=now(), ${c} where id=$1`, [id]))?.code, c).toBe("TE030");
    }
  });
  it("CHECK konsistensi status dan nilai: ok tanpa finished_at, gagal tanpa kategori, ok dengan kategori, kategori/purpose/provider/lingkungan tak dikenal, angka negatif", async () => {
    const bad: [string, string][] = [
      ["ok tanpa finished_at", "insert into ai_runs(purpose,environment,provider,requested_model,status) values('probe','test','mock','m','ok')"],
      ["gagal tanpa kategori", "insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at) values('probe','test','mock','m','gagal',now())"],
      ["ok dengan kategori", "insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at,error_category) values('probe','test','mock','m','ok',now(),'timeout')"],
      ["kategori asing", "insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at,error_category) values('probe','test','mock','m','gagal',now(),'ngawur')"],
      ["purpose asing", "insert into ai_runs(purpose,environment,provider,requested_model) values('ngawur','test','mock','m')"],
      ["provider asing", "insert into ai_runs(purpose,environment,provider,requested_model) values('probe','test','lain','m')"],
      ["lingkungan asing", "insert into ai_runs(purpose,environment,provider,requested_model) values('probe','lokal','mock','m')"],
      ["token negatif", "insert into ai_runs(purpose,environment,provider,requested_model,prompt_tokens) values('probe','test','mock','m',-1)"],
      ["biaya negatif", "insert into ai_runs(purpose,environment,provider,requested_model,cost_usd) values('probe','test','mock','m',-0.1)"],
      ["model kosong", "insert into ai_runs(purpose,environment,provider,requested_model) values('probe','test','mock','')"],
    ];
    for (const [label, sql] of bad) expect((await err(sql))?.code, label).toBe("23514");
  });
  it("agent yang dipakai catatan tidak dapat dihapus (FK) — dan layanan agent menolak lebih dulu dengan alasan yang jelas", async () => {
    const a = (await q("insert into ai_agents(name) values('Agen CONTOH') returning id"))[0].id as string;
    await ownerQuery("insert into ai_runs(purpose,environment,provider,requested_model,agent_id) values('simulasi','test','mock','m',$1)", [a]);
    expect((await err("delete from ai_agents where id=$1", [a]))?.code).toBe("23503");
  });
});

describe("@tahap-4 ai_runs: ringkasan pemakaian (dasar penjaga biaya butir 8)", () => {
  it("jumlah per status, biaya yang DIKETAHUI, dan jumlah panggilan berbiaya BELUM DIKETAHUI (ok tanpa biaya + berjalan); filter lingkungan dan rentang waktu", async () => {
    const t0 = new Date(Date.now() - 1000);
    await runCompletion({ purpose: "probe", request: request() });                                      // ok, 0.00042
    handler = (_r, res) => reply(res, 200, { choices: [{ message: { content: "x" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } });
    await runCompletion({ purpose: "probe", request: request() });                                      // ok, biaya tak diketahui
    handler = (_r, res) => reply(res, 500, { error: { message: "x" } });
    await runCompletion({ purpose: "probe", request: request() });                                      // gagal
    await ownerQuery("insert into ai_runs(purpose,environment,provider,requested_model) values('probe','test','openrouter','m')"); // berjalan (proses mati)
    await ownerQuery("insert into ai_runs(purpose,environment,provider,requested_model) values('probe','staging','openrouter','m')");
    const s = await summarizeRuns(t0, new Date(Date.now() + 1000), { environment: "test" });
    expect(s).toMatchObject({ total: 4, ok: 2, gagal: 1, berjalan: 1, costUnknownRuns: 2, promptTokens: 23, completionTokens: 5 });
    expect(s.costUsdKnown).toBeCloseTo(0.00042, 6);
    expect((await summarizeRuns(t0, new Date(Date.now() + 1000))).total).toBe(5);
    expect((await summarizeRuns(new Date(Date.now() + 5000), new Date(Date.now() + 9000))).total).toBe(0);
  });
});
