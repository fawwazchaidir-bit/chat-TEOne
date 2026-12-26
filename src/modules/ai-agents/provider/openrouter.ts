/**
 * Adapter OpenRouter — SATU-SATUNYA tempat HTTP ke penyedia AI (ADR-0018, AGENTS.md §5).
 * - Kunci API hanya dari environment (secret store), hanya di header `Authorization`; tidak pernah di URL, badan, log, hasil, atau DB.
 * - Tidak pernah melempar: semua kegagalan = `{ ok:false, category }`. Tidak ada percobaan ulang (timeout/jaringan = hasil belum pasti; biaya mungkin sudah terjadi).
 * - `redirect:"error"` dan pembatasan host (SSRF/kebocoran kunci): kunci hanya dikirim ke `openrouter.ai` (https); localhost hanya di non-production (mock server uji).
 *
 * STATUS VERIFIKASI: bentuk permintaan/respons mengikuti API chat-completions yang kompatibel-OpenAI (messages, max_tokens, temperature; respons choices[0].message.content,
 * usage.prompt_tokens/completion_tokens/total_tokens, model, id). Hal yang SPESIFIK OpenRouter — `usage.include`/`usage.cost`, objek `provider.data_collection`, field respons `provider`,
 * ID model — BELUM diverifikasi ke dokumentasi resmi (host `openrouter.ai` tidak terjangkau dari sesi pembangunan): semuanya diperlakukan OPSIONAL pada pembacaan respons
 * (hilang ⇒ NULL/"belum diketahui", bukan galat) dan preferensi privasi dapat dimatikan lewat OPENROUTER_DATA_COLLECTION. Pembuktian nyata = `npm run ai:probe` oleh operator.
 * Parameter `reasoning.effort` (ADR-0032) juga BELUM diverifikasi ke dokumentasi resmi dan belum terbukti ditaati kedua model kandidat: hanya dikirim bila `AI_REASONING_EFFORT` diisi; bila
 * sebuah model menolaknya, hasilnya HTTP 4xx → `permintaan_ditolak` → tahan/eskalasi (aman, tetapi AI tidak menjawab). Diuji nyata di S2 ulang sebelum dipakai.
 */
import { getEnv, MODEL_ID_RE } from "@/lib/env";
import type { AiProvider, CompletionRequest, CompletionResult, ProviderErrorCategory, Usage } from "./types";

export type OpenRouterConfig = {
  apiKey: string | undefined;
  baseUrl: string;
  timeoutMs: number;
  dataCollection: "deny" | "tidak_dikirim";
  appUrl: string;
  /** true bila `production`; dipakai untuk menolak host non-OpenRouter. */
  production: boolean;
};

/** Kunci API: SATU-SATUNYA tempat yang membacanya (langsung dari lingkungan proses, bukan lewat `getEnv()`); validasi bentuk di sini. Tidak diekspor ke luar folder provider. */
const readApiKey = (): string | undefined => { const k = process.env.OPENROUTER_API_KEY?.trim(); return k && k.length >= 8 ? k : undefined; };

/** INTERNAL folder provider (memuat kunci). Modul lain memakai `getProviderInfo()` yang tanpa kunci. */
export function getOpenRouterConfig(): OpenRouterConfig {
  const e = getEnv();
  return { apiKey: readApiKey(), baseUrl: e.OPENROUTER_BASE_URL.replace(/\/+$/, ""), timeoutMs: e.OPENROUTER_TIMEOUT_MS, dataCollection: e.OPENROUTER_DATA_COLLECTION, appUrl: e.APP_BASE_URL, production: e.APP_ENV === "production" };
}

/** Info tanpa rahasia untuk operator/UI: tidak memuat kunci, hanya apakah terisi. */
export type ProviderInfo = { baseHost: string; isReal: boolean; keyConfigured: boolean; dataCollection: "deny" | "tidak_dikirim"; timeoutMs: number };
export function getProviderInfo(): ProviderInfo {
  const c = getOpenRouterConfig();
  return { baseHost: new URL(c.baseUrl).hostname, isReal: isRealOpenRouterEndpoint(c), keyConfigured: c.apiKey !== undefined, dataCollection: c.dataCollection, timeoutMs: c.timeoutMs };
}

/**
 * Keadaan provider yang MELAYANI jawaban AI saat ini (ADR-0043; AGENTS.md §4): dibaca dari konfigurasi server, mencerminkan `getProvider()` — bukan hasil uji.
 * `isReal` pada `getProviderInfo()` hanya memeriksa host URL dasar (bawaan = host resmi), jadi `AI_PROVIDER=mock` tetap `isReal=true`; di sini keduanya digabung.
 *  - `nyata`: AI_PROVIDER=openrouter + kunci terisi + endpoint resmi.
 *  - `tiruan`: AI_PROVIDER=mock (tanpa jaringan; di production dilarang ⇒ `tidak_siap`).
 *  - `bukan_asli`: AI_PROVIDER=openrouter tetapi endpoint bukan host resmi (mock server uji) ⇒ hasil = SIMULASI.
 *  - `tidak_siap`: tidak ada panggilan yang dapat berhasil (kunci belum diisi, mock di production, atau basis URL tidak diizinkan).
 */
export type ServingProvider = { mode: "nyata" | "tiruan" | "bukan_asli" | "tidak_siap"; real: boolean; canServe: boolean; notReadyReason: "kunci_belum_diisi" | "mock_dilarang_production" | "endpoint_tidak_diizinkan" | null };
export function describeServingProvider(): ServingProvider {
  const env = getEnv();
  if (env.AI_PROVIDER === "mock") {
    return env.APP_ENV === "production"
      ? { mode: "tidak_siap", real: false, canServe: false, notReadyReason: "mock_dilarang_production" }
      : { mode: "tiruan", real: false, canServe: true, notReadyReason: null };
  }
  const c = getOpenRouterConfig();
  if (c.apiKey === undefined) return { mode: "tidak_siap", real: false, canServe: false, notReadyReason: "kunci_belum_diisi" };
  try { assertSafeBaseUrl(c); } catch { return { mode: "tidak_siap", real: false, canServe: false, notReadyReason: "endpoint_tidak_diizinkan" }; }
  return isRealOpenRouterEndpoint(c)
    ? { mode: "nyata", real: true, canServe: true, notReadyReason: null }
    : { mode: "bukan_asli", real: false, canServe: true, notReadyReason: null };
}

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1", "[::1]"];
/** Hanya endpoint OpenRouter asli yang dihitung "nyata"; basis lain (mock server) = hasil SIMULASI. */
export const isRealOpenRouterEndpoint = (c: OpenRouterConfig = getOpenRouterConfig()) => new URL(c.baseUrl).hostname === "openrouter.ai";

/** Melempar bila basis URL tidak aman untuk menerima kunci API. */
export function assertSafeBaseUrl(c: OpenRouterConfig): void {
  const u = new URL(c.baseUrl);
  if (u.username || u.password) throw new Error("Basis URL tidak boleh memuat kredensial");
  if (u.hostname === "openrouter.ai") {
    if (u.protocol !== "https:") throw new Error("Basis URL OpenRouter wajib https");
    return;
  }
  if (c.production || !LOCAL_HOSTS.includes(u.hostname)) throw new Error("Basis URL provider AI tidak diizinkan di lingkungan ini");
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);
const nonNegInt = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && Number.isInteger(v) ? v : null);
const nonNegNum = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e6 ? v : null);
const str = (v: unknown, n: number) => (typeof v === "string" && v.length > 0 ? clip(v, n) : null);

/** Detail galat yang aman: tanpa kunci, tanpa isi permintaan, dipotong. */
function safeDetail(raw: string | null, key: string | undefined): string {
  let t = raw ?? "";
  if (key) t = t.split(key).join("[disamarkan]");
  t = t.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[disamarkan]");
  t = Array.from(t, (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("");
  return clip(t.trim(), 200);
}

export function categorizeHttp(status: number): ProviderErrorCategory {
  if (status === 401 || status === 403) return "autentikasi";
  if (status === 402) return "kredit_habis";
  if (status === 408) return "timeout";
  if (status === 429) return "rate_limit";
  if (status >= 500) return "server";
  return "permintaan_ditolak";
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : null);

export function buildBody(cfg: OpenRouterConfig, req: CompletionRequest): Json {
  const body: Json = { model: req.model, messages: req.messages.map((m) => ({ role: m.role, content: m.content })), max_tokens: req.maxTokens, usage: { include: true } };
  if (req.temperature !== undefined) body.temperature = req.temperature;
  if (req.reasoningEffort !== undefined) body.reasoning = { effort: req.reasoningEffort }; // HIPOTESIS (belum terverifikasi nyata): parameter terpadu OpenRouter yang diabaikan model tanpa penalaran
  // Tanpa penguncian penyedia (D-09): TIDAK ada `only`/`order`; fallback antar-penyedia dibiarkan bawaan. Hanya preferensi privasi.
  if (cfg.dataCollection === "deny") body.provider = { data_collection: "deny" };
  return body;
}

export function createOpenRouterProvider(opts: { config?: OpenRouterConfig; fetchImpl?: typeof fetch } = {}): AiProvider {
  return {
    name: "openrouter",
    async complete(req): Promise<CompletionResult> {
      const t0 = Date.now();
      const done = <T extends object>(r: T) => ({ ...r, latencyMs: Date.now() - t0 });
      const cfg = opts.config ?? getOpenRouterConfig();
      const fail = (category: ProviderErrorCategory, detail: string, httpStatus: number | null = null, extra: Partial<Pick<Extract<CompletionResult, { ok: false }>, "usage" | "finishReason" | "servedModel" | "servedProvider" | "requestRef">> = {}) => done({ ok: false as const, category, httpStatus, detail: safeDetail(detail, cfg.apiKey), ...extra });
      if (!cfg.apiKey) return fail("konfigurasi", "OPENROUTER_API_KEY belum diisi");
      try { assertSafeBaseUrl(cfg); } catch (e) { return fail("konfigurasi", (e as Error).message); }
      if (!MODEL_ID_RE.test(req.model) || req.model.length > 120) return fail("konfigurasi", "ID model tidak sah");
      if (!Number.isInteger(req.maxTokens) || req.maxTokens < 1 || req.maxTokens > 8192) return fail("konfigurasi", "max_tokens di luar batas 1–8192");
      if (req.messages.length === 0) return fail("konfigurasi", "Tidak ada pesan");
      const f = opts.fetchImpl ?? fetch;
      let res: Response;
      let text: string;
      try {
        res = await f(`${cfg.baseUrl}/chat/completions`, {
          method: "POST",
          headers: { authorization: `Bearer ${cfg.apiKey}`, "content-type": "application/json", "http-referer": cfg.appUrl, "x-title": "TE One" },
          body: JSON.stringify(buildBody(cfg, req)),
          signal: AbortSignal.timeout(cfg.timeoutMs),
          redirect: "error",
        });
        text = await res.text();
      } catch (e) {
        const name = (e as Error)?.name;
        return name === "TimeoutError" || name === "AbortError" ? fail("timeout", "Waktu tunggu habis") : fail("jaringan", "Gagal menghubungi penyedia");
      }
      let body: unknown = null;
      try { body = text ? JSON.parse(text) : null; } catch { /* bukan JSON */ }
      const b = obj(body);
      const errObj = obj(b?.error);
      if (!res.ok) return fail(categorizeHttp(res.status), str(errObj?.message, 200) ?? `HTTP ${res.status}`, res.status);
      if (!b) return fail("respons_tidak_valid", "Badan respons bukan JSON objek", res.status);
      // Galat dapat datang dalam badan dengan HTTP 200 (perilaku API kompatibel-OpenAI/agregator): perlakukan sebagai galat, bukan jawaban.
      if (errObj) {
        const code = nonNegInt(errObj.code);
        return fail(code !== null && code >= 400 && code < 600 ? categorizeHttp(code) : "server", str(errObj.message, 200) ?? "Penyedia melaporkan galat", res.status);
      }
      const choice = obj(Array.isArray(b.choices) ? b.choices[0] : null);
      const content = obj(choice?.message)?.content;
      const finishReason = str(choice?.finish_reason, 40);
      if (finishReason === "error") return fail("server", "Penyedia mengakhiri dengan galat", res.status);
      const u = obj(b.usage);
      const usage: Usage = { promptTokens: nonNegInt(u?.prompt_tokens), completionTokens: nonNegInt(u?.completion_tokens), totalTokens: nonNegInt(u?.total_tokens), costUsd: nonNegNum(u?.cost) };
      // Jawaban kosong dengan HTTP 200 = penyedia sudah memproses (dan menagih): pemakaiannya tetap dikembalikan agar tercatat (mis. finish_reason "length" = batas token habis sebelum teks tampil).
      if (typeof content !== "string" || content.trim().length === 0) {
        return fail("tanpa_isi", `Respons tanpa isi jawaban (finish_reason=${finishReason ?? "tidak dilaporkan"})`, res.status, { usage, finishReason, servedModel: str(b.model, 160), servedProvider: str(b.provider, 120), requestRef: str(b.id, 200) });
      }
      return done({ ok: true as const, text: content, finishReason, servedModel: str(b.model, 160), servedProvider: str(b.provider, 120), requestRef: str(b.id, 200), usage, httpStatus: res.status });
    },
  };
}
