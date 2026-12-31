// Database & server E2E terpisah dari database test integrasi. Nilai uji saja — bukan rahasia nyata.
export const E2E_DB = "teone_e2e";
export const E2E_PORT = 3100;
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;
/** Mock Graph API (SIMULASI) yang berjalan di proses terpisah selama E2E; port kontrol dipakai spec untuk memeriksa/memprogram mock. */
export const E2E_GRAPH_PORT = 3101;
export const E2E_CTL_PORT = 3102;
export const E2E_CTL_URL = `http://127.0.0.1:${E2E_CTL_PORT}`;
/** G4I-11: mock penyedia AI (SIMULASI, bukan OpenRouter) di proses mock yang sama; adapter OpenRouter NYATA dari aplikasi diarahkan ke sini (localhost hanya diizinkan di non-production). */
export const E2E_AI_PORT = 3103;
export const E2E_AI_API_KEY = "e2e-openrouter-key-sintetis-0001"; // nilai uji; bukan rahasia nyata
export const E2E_ADMIN_URL = process.env.TEST_ADMIN_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
const host = process.env.TEST_DB_HOST ?? new URL(E2E_ADMIN_URL).host; // sama dengan tests/test-env.ts: turunan dari TEST_ADMIN_DATABASE_URL
export const E2E_OWNER_URL = `postgres://teone_owner:owner_test_pw@${host}/${E2E_DB}`;
export const E2E_APP_URL = `postgres://teone_app:app_test_pw@${host}/${E2E_DB}`;
export const E2E_ENV = {
  APP_ENV: "development",
  APP_BASE_URL: E2E_BASE_URL,
  DATABASE_URL: E2E_APP_URL,
  DATABASE_MIGRATION_URL: E2E_OWNER_URL,
  APP_ENCRYPTION_KEY: Buffer.from("e2e-only-key-0123456789abcdef!!!").toString("base64"),
  TRUST_PROXY: "false",
  // Tahap 2/3: nilai SINTETIS. Basis Graph diarahkan ke MOCK lokal (tests/e2e/mock-graph-server.ts) → semua hasil = SIMULASI, bukan Meta.
  // Mock tidak mendaftarkan nomor, sehingga pemeriksaan koneksi tetap GAGAL secara jujur (tidak ada klaim terhubung).
  META_APP_SECRET: "e2e-app-secret-sintetis-0001",
  META_VERIFY_TOKEN: "e2e-verify-token-sintetis-0001",
  META_ACCESS_TOKEN: "e2e-access-token-sintetis-0001",
  META_GRAPH_BASE_URL: `http://127.0.0.1:${E2E_GRAPH_PORT}`,
  META_HTTP_TIMEOUT_MS: "1500",
  // G4I-11: provider AI = adapter OpenRouter sungguhan yang menembak MOCK lokal (tests/e2e/mock-graph-server.ts, port E2E_AI_PORT). Flag `ai_answers` tetap mati kecuali pada spec golden-g4-ai.spec.ts dan (sementara, lalu dikembalikan) g4z-banner-ai-flag.spec.ts; semua hasil = SIMULASI, bukan model nyata.
  AI_PROVIDER: "openrouter",
  OPENROUTER_BASE_URL: `http://127.0.0.1:${E2E_AI_PORT}/v1`,
  OPENROUTER_API_KEY: E2E_AI_API_KEY,
  OPENROUTER_TIMEOUT_MS: "5000",
  MEDIA_DIR: ".data/e2e-media",
  PORT: String(E2E_PORT),
  HOSTNAME: "localhost",
};
export const FIXTURE_FILE = ".test-results/e2e-fixtures.json";

export const E2E_WABA = "100000000000009";
export const E2E_PHONE_ID = "200000000000009";
export const E2E_CUSTOMER = "15550007001"; // peserta uji sintetis
export const E2E_G4_CUSTOMER = "15550007004"; // peserta uji sintetis khusus spec golden-g4-ai.spec.ts (percakapan terpisah agar status AI-nya tidak memengaruhi spec lain)
export const E2E_STRANGER = "15550007999"; // di luar daftar uji
// Tahap 6 PR A (ADR-0045): dua peserta uji sintetis khusus spec tahap6-template.spec.ts, masing-masing dengan percakapan sendiri (A: pesan terakhir pelanggan di LUAR jendela 24 jam; B: di dalam jendela)
// agar status AI/jendelanya tidak memengaruhi spec lain. Keduanya terdaftar di daftar penerima uji (prepare-db.ts). Spec itu menyalakan flag `template_whatsapp` (bersama `inbox`) sementara; flag `follow_up`
// (follow-up OTOMATIS, terpisah) tetap MATI sepanjang spec dan tidak pernah dinyalakan di sini.
export const E2E_T6_CUSTOMER_A = "15550007006";
export const E2E_T6_CUSTOMER_B = "15550007007";
// Tahap 6 PR B2 (ADR-0048): dua peserta uji sintetis khusus spec tahap6-followup-ui.spec.ts (percakapan sendiri, supaya jadwal/jeda/opt-out yang diuji di sana tidak memengaruhi spec lain). Terdaftar di daftar penerima uji (prepare-db.ts).
// Spec itu menyalakan flag `follow_up` (bersama `inbox`) sementara dan mematikannya lagi di `afterAll`; tidak ada pengiriman ke Meta (tidak ada worker follow-up di lingkungan E2E, dan semua jatuh tempo ada di masa depan).
export const E2E_FU_CUSTOMER_A = "15550007008";
export const E2E_FU_CUSTOMER_B = "15550007009";
// Tahap 6 PR C (Golden G7 versi SIMULASI): tiga peserta uji sintetis khusus spec tahap6-g7-followup.spec.ts, masing-masing dengan percakapan sendiri (A = kontrol positif: follow-up terkirim; B = pelanggan membalas;
// C = AI dimatikan admin), supaya jadwal/pesan follow-up mereka tidak memengaruhi spec lain. Ketiganya terdaftar di daftar penerima uji (prepare-db.ts). Spec itu menyalakan flag `follow_up` (bersama `inbox`)
// sementara dan mematikannya lagi di `afterAll`; pengiriman hanya ke mock Graph lokal lewat pembantu `run-followups.ts` dengan JAM SIMULASI (bukan worker/jam dinding).
export const E2E_G7_CUSTOMER_A = "15550007010";
export const E2E_G7_CUSTOMER_B = "15550007011";
export const E2E_G7_CUSTOMER_C = "15550007012";

// S-12: channel khusus uji sinkronisasi (coexistence, mode uji) — terpisah dari channel G1/G2/G3 agar tidak saling memengaruhi.
export const E2E_SYNC_CHANNEL = "Kemitraan Sinkron — contoh";
export const E2E_SYNC_WABA = "100000000000019";
export const E2E_SYNC_PHONE_ID = "200000000000019";
export const E2E_SYNC_DISPLAY = "15550000019";
export const E2E_SYNC_CUSTOMER = "15550007019"; // peserta uji sintetis (terdaftar di daftar penerima uji)
export const E2E_SYNC_STRANGER = "15550007919"; // di luar daftar uji
