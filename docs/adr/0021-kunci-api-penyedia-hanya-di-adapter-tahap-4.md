# ADR-0021 — Tahap 4 (Opsi B): kunci API penyedia AI hanya di adapter (menutup audit ulang F-1b/F-1c/F-1d)

- **Status:** Diusulkan · menunggu audit ulang independen
- **Tahap:** 4 (Minggu 2, tindak lanjut audit PR #25/#29) · **tanpa migrasi** · tidak mengubah kontrak inti (AGENTS.md §6)
- **Menerapkan:** AGENTS.md §3.4 dan §8, D-40 (gerbang pemanggil provider), ADR-0018, ADR-0020 §10

## Konteks
Audit ulang F-1 (komentar PR #29) menemukan jalan pintas **tanpa trik** yang lolos dari tes pembatas pemanggil: `getOpenRouterConfig()` diekspor dari barrel publik `@/modules/ai-agents` dan mengembalikan objek berisi `apiKey`, sehingga berkas mana pun dapat memanggil penyedia lewat `fetch(c.baseUrl + …, { authorization: "Bearer " + c.apiKey })` — melewati penjaga biaya **dan** penyamaran data — tanpa memuat string `openrouter.ai`/`OPENROUTER_API_KEY`. F-1c/F-1d: kunci juga dapat dijangkau lewat `getEnv()["OPENROUTER_" + "API_KEY"]` atau `Object.entries(getEnv())`.

## Keputusan
1. **Kunci tidak lagi bagian dari `getEnv()`** (dihapus dari skema `src/lib/env.ts`). Hanya `provider/openrouter.ts` membacanya (`process.env`, fungsi internal `readApiKey`, validasi panjang ≥ 8 di sana). F-1c dan F-1d menjadi mustahil secara struktural: tidak ada bidang kunci pada hasil `getEnv()`.
2. **`getOpenRouterConfig` dan `isRealOpenRouterEndpoint` tidak diekspor** dari `provider/index.ts` maupun barrel publik. Penggantinya `getProviderInfo()` mengembalikan info **tanpa rahasia**: `{ baseHost, isReal, keyConfigured, dataCollection, timeoutMs }`. `scripts/ai-probe.ts` memakainya.
3. **Tes statis diperketat** (`tests/unit/tahap4-provider-callers.test.ts`): nama variabel kunci hanya di `provider/openrouter.ts`; identifier `apiKey` hanya di berkas itu (komentar diabaikan); `getOpenRouterConfig`/`readApiKey` masuk daftar identifier terlarang di luar folder provider; tidak ada akses terhitung `getEnv()[…]` atau `Object.entries/keys/values/fromEntries(getEnv())`; tes perilaku: dengan kunci sentinel di lingkungan, `getEnv()`, `getProviderInfo()` tidak memuatnya dan barrel tidak mengekspor getter konfigurasi; uji diri untuk pola F-1b/c/d.
4. Host/URL dasar (`OPENROUTER_BASE_URL`, default host penyedia) tetap di `env.ts` — itu **konfigurasi, bukan rahasia**; aturan "host hanya di `env.ts` dan adapter" dipertahankan.

## Konsekuensi
- (+) Memanggil penyedia di luar `runCompletion` kini memerlukan membaca `process.env.OPENROUTER_API_KEY` secara langsung (ditangkap tes nama-kunci), atau memakai `createOpenRouterProvider` (ditangkap tes identifier) — tidak ada jalur "diam-diam" melalui helper yang diekspor.
- (+) Kunci tidak ikut tercetak bila `getEnv()` di-log/di-serialisasi.
- (−) **Batas jujur:** analisis statis tetap tidak lengkap secara prinsip (mis. `process["en"+"v"]`, kode yang dibangkitkan); penghalang terakhir tetap tinjauan PR + audit (D-40). Operator tidak perlu mengubah apa pun: variabel lingkungan yang sama (`OPENROUTER_API_KEY`) tetap dipakai.
