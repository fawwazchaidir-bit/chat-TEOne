# Laporan — Tahap 4 Opsi B, Minggu 2 butir 7: adapter provider AI (OpenRouter) + catatan pemakaian `ai_runs`

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti berstatus **Terbukti simulasi** (PostgreSQL 16 nyata + server OpenRouter **tiruan** lokal; tanpa jaringan nyata, **tanpa kunci API, tanpa panggilan nyata ke OpenRouter**). **Format API OpenRouter belum diverifikasi ke dokumentasi resmi** (lihat §3 dan §9).

## 1. Ringkasan hasil
Adapter provider di `src/modules/ai-agents/provider/` (satu-satunya tempat HTTP ke penyedia): antarmuka `AiProvider`, adapter OpenRouter, provider tiruan, pemilihan provider/model lewat konfigurasi, pelari `runCompletion` yang **mencatat dulu baru memanggil**, ringkasan pemakaian `summarizeRuns`, tabel **`ai_runs`** append-only (migrasi **0011**), skrip operator `npm run ai:probe`, field `model` opsional pada konfigurasi agent, runbook operator. **Belum ada jalur yang memanggil model untuk pelanggan** (pipeline jawab = Minggu 3), **belum ada penjaga biaya bulanan** (butir 8), **belum ada penyamaran data** (butir 9). Keputusan teknis: `docs/adr/0018-…`; operator: `docs/tahap-4/runbook-openrouter.md`.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-provider-openrouter`, **bertumpuk di atas branch PR #21** (butir 3, 5, 6 + B-1). Tag diusulkan: **tidak ada**.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Adapter OpenRouter: permintaan (Bearer, model/messages/max_tokens/temperature, preferensi privasi), pembacaan respons (jawaban, model/penyedia yang menjawab, id, token, biaya), pemetaan galat HTTP/badan-200/timeout/jaringan, tanpa percobaan ulang | **Terbukti simulasi** (27 unit dengan `fetch` tersuntik + 22 integrasi dengan server HTTP lokal) |
| Kebersihan rahasia: kunci hanya di header; tidak di URL/badan/hasil/DB; dipantulkan penyedia → disamarkan; host hanya `openrouter.ai` https (localhost non-production); redirect ditolak dan kunci tidak sampai ke host kedua | **Terbukti simulasi** |
| `ai_runs`: catat sebelum panggilan (gagal mencatat ⇒ tak ada panggilan), penyelesaian sekali, append-only di DB (TE030, DELETE/TRUNCATE dicabut dari peran aplikasi), CHECK konsistensi, biaya NULL = "belum diketahui", tanpa isi prompt/jawaban | **Terbukti simulasi** (+ migrasi 0011 pada DB kosong **dan** snapshot 0000–0010) |
| Provider/model dari konfigurasi: `AI_PROVIDER` (mock ditolak di production), model agent → `AI_DEFAULT_MODEL`, tanpa penguncian penyedia | **Terbukti simulasi** |
| Format permintaan/respons OpenRouter **spesifik** (`usage.include`/`usage.cost`, `provider.data_collection`, field `provider`, ID model, kode galat) | **Belum dapat diuji** — **belum diverifikasi** ke dokumentasi resmi (host `openrouter.ai` tidak terjangkau dari sesi pembangunan) |
| Panggilan nyata ke OpenRouter dengan kunci; ID model asumsi `anthropic/claude-haiku-5-5`; biaya nyata; pengaturan akun | **Belum dapat diuji** — dibuktikan operator lewat `npm run ai:probe` (runbook) |
| Penjaga biaya USD 20/bulan gabungan; penyamaran data; pipeline jawab; UI laporan pemakaian | **Belum dibuat** (butir 8, 9, Minggu 3) |

## 4. Hasil pengujian
**Verifikasi penuh lokal:** `bash scripts/verify-all.sh` **11/11 LULUS** pada `9bfda75` (lint, typecheck, guard nomor operasional, secret scan, gitleaks riwayat, npm audit produksi 0 kerentanan, build, Vitest **815 lulus / 0 gagal / 0 dilewati**, E2E 13 lulus + 7 placeholder resmi, penjaga baseline, drill backup & restore).
**Tes baru `@tahap-4`:** 27 unit (`tahap4-provider-units`) + 22 integrasi (`tahap4-ai-runs`) + 5 migrasi (`tahap4-ai-runs-migration`) = **54**; baseline `@tahap-4` 220 → **274** Vitest, Playwright tetap **3** (tidak ada UI baru selain satu kolom form). `@tahap-1..3` tidak berubah. Tidak ada tes dihapus/di-skip/dilemahkan.
**Uji mutasi manual: 26 dari 26 mutan tertangkap:** redirect diikuti · kunci ikut di badan · preferensi privasi tidak dikirim · penyedia dikunci (`only`) · biaya tak diketahui jadi 0 · galat dalam badan HTTP 200 dianggap jawaban · 402 salah kategori · kunci tidak disamarkan di detail · host apa pun diizinkan · localhost diizinkan di production · tetap memanggil walau gagal mencatat · kategori galat selalu `galat_internal` · biaya NULL disimpan 0 · mock diizinkan di production · model agent diabaikan · tanpa batas waktu · `finish_reason: error` dianggap sukses · ID model tidak diperiksa · bawaan provider = openrouter · hapus agent tanpa cek `ai_runs` · token pecahan dipercaya · baris `berjalan` tidak dihitung "biaya tak diketahui" · tanpa `Bearer` · pra-pemeriksaan kunci kosong dilewati · penyedia yang menjawab tidak dicatat · model yang menjawab diganti model diminta. **Tidak dilakukan:** mutasi pada SQL migrasi (penjaga DB diuji dengan menembak pelanggaran dan memeriksa kode galat). Satu mutan pada penyelesaian bersyarat (`WHERE status='berjalan'`) tidak dibuat karena setara perilaku — trigger DB sudah menolak penimpaan.
**Nyata:** tidak ada. **Catatan:** hasil di atas membuktikan perilaku adapter terhadap **bentuk respons yang saya asumsikan**; tidak membuktikan bahwa OpenRouter benar-benar membalas dalam bentuk itu.

## 5. CCP Tahap 4 yang disentuh
CCP 4.6 (batas biaya) — **sebagian**: pencatatan per panggilan dan ringkasan (`summarizeRuns`) ada; **penegakan batas belum ada** (butir 8). CCP 4.3/4.4 (jawaban/validasi) tidak disentuh.

## 6. Regresi
Vitest total sebelum **761** (gabungan butir 3, 5, 6) → **815**; tidak ada tes dihapus/di-skip/dilemahkan. Penyesuaian: daftar jurnal migrasi pada `tahap2-migration-retention` +0011 (mengikuti migrasi maju-saja); tes agent diperluas (hapus agent yang punya `ai_runs`). Field `model` pada `agent-v1` bersifat aditif (bawaan kosong; konfigurasi lama tetap terbaca).

## 7. Perubahan database
Migrasi **0011** (maju saja, expand-only): 1 tabel `ai_runs` (+2 FK ke agent/versi agent, 3 indeks, 8 CHECK), 1 fungsi + 1 trigger (`te_ai_run_guard`, TE030). `db/grants.sql`: `REVOKE DELETE, TRUNCATE ON ai_runs FROM teone_app` (dibungkus agar aman pada skema lama). Diuji pada DB kosong dan snapshot 0000–0010 (0 kehilangan data; tabel baru kosong; idempoten).

## 8. Environment
Development saja. **Staging dan production tidak diubah.** Variabel baru (semua opsional/berbawaan): `AI_PROVIDER` (bawaan `mock`), `OPENROUTER_API_KEY` (tidak ada di repository), `OPENROUTER_BASE_URL`, `OPENROUTER_TIMEOUT_MS`, `OPENROUTER_DATA_COLLECTION`, `AI_DEFAULT_MODEL`. Flag `ai_agents` tetap default mati. Tanpa dependensi baru. **Allowlist jaringan lingkungan ini tidak diubah**; `openrouter.ai` perlu diizinkan **oleh operator di staging** (runbook).

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M2-7-A | **Tinggi** (risiko, bukan bug) | Format permintaan/respons OpenRouter yang spesifik (`usage.cost`, `provider.data_collection`, ID model, kode galat) **belum diverifikasi** ke dokumentasi resmi: host tidak terjangkau dari sesi pembangunan; subagent pembaca dokumentasi gagal (`ENOTFOUND`). Adapter dibuat toleran (field spesifik opsional, preferensi privasi dapat dimatikan) dan galat jelas, tetapi **probe pertama operator dapat menemukan ketidakcocokan** | **Terbuka** — ditutup oleh `npm run ai:probe` nyata dan/atau auditor membaca dokumentasi |
| M2-7-B | Sedang | Batas biaya USD 20/bulan **belum ditegakkan aplikasi** (hanya batas kredit di akun OpenRouter); `ai_runs` + `summarizeRuns` hanya dasar | Dicatat — butir 8 |
| M2-7-C | Sedang | Adapter mengirim persis pesan yang diberikan; penyamaran nomor/email/alamat belum ada. Aman sementara karena **tidak ada jalur kode yang memanggil adapter dengan data percakapan** (hanya probe dengan kalimat tetap) | Dicatat — butir 9 |
| M2-7-D | Rendah | Baris `ai_runs` yang tersisa `berjalan` (proses mati) berarti biaya tak diketahui; belum ada pemulih/penandaan otomatis | Dicatat — butir 8 harus menghitungnya konservatif |
| M2-7-E | Rendah | Bawaan ID model `anthropic/claude-haiku-5-5` adalah ASUMSI; mungkin berbeda dari katalog OpenRouter | Dapat diganti lewat env/agent tanpa kode |

## 10. Asumsi
D-09 (diputuskan: OpenRouter, tanpa penguncian, batas kredit USD 20, data pelatihan/logging mati). **ASUMSI baru:** ID model awal; `data_collection:"deny"` dikirim bawaan; `max_tokens` ≤ 8192; batas waktu 30 dtk; mock tidak diizinkan hanya di production; detail galat ≤ 200 karakter; kategori galat 13 nilai.

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; tidak ada kunci/host nyata; data uji sintetis; guard nomor operasional dan secret scan lulus lokal (langkah 3–5) dan dijalankan di CI. Tes statis memastikan tidak ada kunci berbentuk `sk-or-…` di repository.

## 12. Prasyarat berikutnya
Merge berurutan: PR #21 → PR butir 7. **Operator** menjalankan `docs/tahap-4/runbook-openrouter.md` di staging (allowlist `openrouter.ai`, isi kunci, `npm run ai:probe`) dan melaporkan keluarannya. Butir 8 (penjaga biaya) membungkus `runCompletion` sebelum penyedia dipanggil; butir 9 (penyamaran data) berada di depan adapter; Minggu 3 memakai keduanya di pipeline jawab.
