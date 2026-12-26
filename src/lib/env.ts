import { z } from "zod";

/** ID model penyedia (mis. `vendor/nama-model:varian`). Bukan rahasia; dibatasi karakternya agar tidak dapat menyelundupkan apa pun ke URL/badan permintaan. */
export const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]*(\/[A-Za-z0-9][A-Za-z0-9._:-]*){0,2}$/;

/** Tingkat penalaran yang boleh diminta ke penyedia (OpenRouter `reasoning.effort`); SATU sumber untuk env dan tipe permintaan (ADR-0032). */
export const REASONING_EFFORTS = ["minimal", "low", "medium", "high"] as const;

const schema = z.object({
  APP_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL wajib diisi"),
  DATABASE_MIGRATION_URL: z.string().optional(),
  APP_ENCRYPTION_KEY: z
    .string()
    .min(1, "APP_ENCRYPTION_KEY wajib diisi")
    .refine((v) => Buffer.from(v, "base64").length === 32, "APP_ENCRYPTION_KEY harus 32 byte dalam base64"),
  TRUST_PROXY: z.enum(["true", "false"]).default("false"),
  // ── Tahap 2: Meta WhatsApp Cloud API. Seluruhnya opsional di level skema (fitur di balik feature flag);
  //    modul adapter gagal-tertutup bila nilai wajib untuk suatu operasi tidak ada. TIDAK PERNAH dicatat di log.
  META_APP_SECRET: z.string().min(8).optional(),
  META_VERIFY_TOKEN: z.string().min(8).optional(),
  META_ACCESS_TOKEN: z.string().min(8).optional(),
  /** ID aplikasi Meta milik TE One (bukan rahasia). Dipakai agar langganan webhook dapat DIKONFIRMASI sebagai aplikasi yang benar (G2-A05). */
  META_APP_ID: z.string().regex(/^\d{5,30}$/, "META_APP_ID harus berupa angka").optional(),
  META_GRAPH_BASE_URL: z.string().url().default("https://graph.facebook.com"),
  META_GRAPH_API_VERSION: z.string().regex(/^v\d+\.\d+$/).default("v23.0"),
  META_HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  /** ASUMSI (ADR-0044): umur maksimum salinan template (jam sejak sinkron lengkap terakhir) agar boleh dikirim; lebih tua ⇒ ditolak, minta sinkron ulang. Diubah tanpa kode. */
  TEMPLATE_MAX_SYNC_AGE_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  /** Direktori media privat (di luar webroot). */
  MEDIA_DIR: z.string().min(1).default(".data/media"),
  /** true = webhook memicu pemrosesan segera di proses yang sama; worker terpisah tetap aman (SKIP LOCKED). */
  WORKER_INLINE: z.enum(["true", "false"]).default("true"),
  /** Tahap 3: jeda (ms) sebelum job AI SIMULASI dijalankan — hanya untuk uji kill switch/pengambilalihan; 0 = langsung. */
  /** Tahap 4 butir 10: jeda (ms) sebelum job jawaban AI berjalan (mengumpulkan pesan beruntun; juga dipakai uji untuk bentrok dengan pengambilalihan admin). 0 = langsung. */
  AI_REPLY_DELAY_MS: z.coerce.number().int().min(0).max(600000).default(0),
  AI_SIM_DELAY_MS: z.coerce.number().int().min(0).max(600000).default(0),
  // ── Tahap 4 butir 7 (ADR-0018): adapter provider AI. `mock` (bawaan) tidak memakai jaringan; `openrouter` butuh kunci API dari secret store per lingkungan.
  //    KUNCI API SENGAJA TIDAK ADA DI SKEMA INI (audit F-1b/c/d, ADR-0021): `getEnv()` tidak boleh menjadi jalan menuju kunci. Hanya `provider/openrouter.ts` membacanya
  //    langsung dari lingkungan proses dan memvalidasinya di sana. Kunci TIDAK PERNAH dicatat, disimpan di DB, atau dikembalikan ke UI. Mock tidak diizinkan di production (dijaga kode).
  AI_PROVIDER: z.enum(["mock", "openrouter"]).default("mock"),
  /** Hanya host resmi penyedia (https) di staging/production; localhost (mock server uji) hanya di non-production. */
  OPENROUTER_BASE_URL: z.string().url().default("https://openrouter.ai/api/v1"),
  OPENROUTER_TIMEOUT_MS: z.coerce.number().int().min(500).max(120000).default(30000),
  /** `deny` = tiap permintaan meminta penyedia yang TIDAK menyimpan/melatih dari data (lapis kedua; D-09 juga mematikan opsi di akun). `tidak_dikirim` = jangan kirim preferensi itu. */
  OPENROUTER_DATA_COLLECTION: z.enum(["deny", "tidak_dikirim"]).default("deny"),
  /** ASUMSI awal D-09 (`claude-haiku-5-5`); format ID penyedia BELUM diverifikasi ke katalog resmi — dapat diganti tanpa kode, dan per agent. */
  // ── Tahap 4 butir 9: minimisasi data. Jumlah pesan non-sistem terakhir yang boleh dikirim ke model (D-09 §4 "maks. N giliran terakhir"; ASUMSI N=10).
  AI_MAX_CONTEXT_TURNS: z.coerce.number().int().min(1).max(50).default(10),
  /**
   * Batas token KELUARAN satu panggilan jawaban (ADR-0032). Token penalaran model dihitung di dalamnya: batas terlalu kecil membuat jawaban terpotong sebelum teks tampil
   * (jawaban kosong, `finish_reason=length`; bukti nyata 7 Des 2026 pada batas lama 400). ASUMSI 1500 sampai diuji ulang (S2); biaya tetap dijaga penjaga biaya.
   */
  AI_MAX_OUTPUT_TOKENS: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.coerce.number().int().min(100).max(8192).default(1500)),
  /** Tingkat penalaran yang diminta ke penyedia (OpenRouter `reasoning.effort`). Kosong/tidak diatur = tidak dikirim (bawaan model). Diubah hanya setelah diuji (S2). */
  AI_REASONING_EFFORT: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.enum(REASONING_EFFORTS).optional()),
  // ── Tahap 4 butir 8 (ADR-0019): penjaga biaya. Batas GABUNGAN staging+production (USD 20) dijaga di akun OpenRouter (keputusan pemilik 30 Nov); aplikasi
  // menegakkan batas yang SAMA untuk lingkungan ini dari `ai_runs` (lapis kedua) dan menganggap penolakan kredit penyedia (402) sebagai batas tercapai.
  AI_MONTHLY_BUDGET_USD: z.coerce.number().positive().max(1000).default(20),
  // Perkiraan konservatif per panggilan yang biayanya BELUM diketahui / sedang berjalan (cadangan). ASUMSI 0,05 ≈ batas atas satu panggilan model kecil (maks. 8192 token keluaran).
  AI_UNKNOWN_RUN_COST_USD: z.coerce.number().positive().max(10).default(0.05),
  // ── Tahap 4 butir 13 (ADR-0027; audit A-2): pembatas simulator AI, supaya pemakaian simulator tidak menghabiskan anggaran gabungan dan menghentikan jawaban AI ke pelanggan.
  // Jatah panggilan model PER PENGGUNA per hari (zona waktu bisnis; satu simulasi = 1–2 panggilan). ASUMSI 40 ≈ 20–40 simulasi/hari/orang.
  AI_SIMULATOR_DAILY_RUNS_PER_USER: z.coerce.number().int().min(1).max(500).default(40),
  // Plafon bulanan GABUNGAN seluruh pengguna simulator, sebagai bagian dari AI_MONTHLY_BUDGET_USD (0–1). ASUMSI 0,25 ⇒ simulator tidak pernah memakai lebih dari seperempat anggaran bulanan.
  AI_SIMULATOR_BUDGET_SHARE: z.coerce.number().gt(0).max(1).default(0.25),
  AI_DEFAULT_MODEL: z.string().max(120).regex(MODEL_ID_RE, "AI_DEFAULT_MODEL tidak sah").default("anthropic/claude-haiku-5-5"),
});

export type Env = z.infer<typeof schema>;
export type AppEnv = Env["APP_ENV"];

let cached: Env | null = null;

/** Validasi lazy: tidak dijalankan saat `next build` (variabel rahasia tidak ada saat build). */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // Pesan hanya menyebut nama variabel, tidak pernah nilainya.
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Konfigurasi lingkungan tidak valid — ${msg}`);
  }
  cached = parsed.data;
  return cached;
}

export function resetEnvCacheForTests() {
  cached = null;
}

export const isNonProduction = () => getEnv().APP_ENV !== "production";
export const isSecureCookies = () => ["staging", "production"].includes(getEnv().APP_ENV);

/** Apakah URL basis Graph API menunjuk Meta ASLI (graph.facebook.com)? URL tak terbaca → dianggap NYATA (gagal-aman). Satu-satunya definisi untuk modul non-adapter. */
export const isRealGraphBaseUrl = (url: string): boolean => { try { return new URL(url).hostname === "graph.facebook.com"; } catch { return true; } };
