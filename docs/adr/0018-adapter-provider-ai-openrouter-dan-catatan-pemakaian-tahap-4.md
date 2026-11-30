# ADR-0018 — Tahap 4 (Opsi B): adapter provider AI (OpenRouter), pemilihan model, dan catatan pemakaian `ai_runs`

- **Status:** Diusulkan · menunggu audit independen dan persetujuan pemilik
- **Tahap:** 4 (perintah developer Opsi B, Minggu 2 butir 7) · migrasi **0011** (aditif) · **tidak mengubah** kontrak inti #1–#7 (AGENTS.md §6)
- **Menerapkan:** D-09 (OpenRouter, tanpa penguncian penyedia, model dari konfigurasi, data pelatihan/logging dimatikan, batas kredit USD 20/bulan), prompt Tahap 4 §12–§13, ADR-0011 §5
- **Tanpa dependensi baru** (memakai `fetch` bawaan Node).

## Konteks
D-09 sudah diputuskan (28 Nov) dan pemilik menyatakan pada 30 Nov bahwa akun OpenRouter tersedia, batas kredit USD 20 aktif, opsi data pelatihan/logging mati, dan **kunci API tidak dikirim lewat chat** — operator memasukkannya ke berkas rahasia staging saat adapter siap. Karena itu butir ini membangun dan menguji adapter **tanpa pernah memegang kunci**: semua uji memakai server OpenRouter tiruan lokal. Butir ini **belum** memanggil model untuk menjawab siapa pun: pipeline jawab (Minggu 3), penjaga biaya bulanan (butir 8), dan penyamaran data (butir 9) menyusul.

## Keputusan

### 1. Letak dan batas modul (AGENTS.md §5)
Adapter berada di `src/modules/ai-agents/provider/` (ADR-0011 §1: "adapter provider di subfolder sendiri"). **Hanya** `provider/openrouter.ts` yang memakai `fetch`/menyebut `openrouter.ai` di sisi server (dijaga tes statis); folder ini hanya mengimpor `@/db/*`, `drizzle-orm`, dan `@/lib/env` — tanpa Meta, outbox, inbox, otomatisasi, knowledge, atau program-cards. Modul lain memakai `runCompletion`, `resolveModel`, `getProvider` (diekspor lewat `ai-agents/index.ts`). Antarmuka `AiProvider.complete()` **tidak pernah melempar** (semua kegagalan = `{ok:false, category}`) dan **tanpa percobaan ulang** (timeout/jaringan = hasil belum pasti; biaya mungkin sudah terjadi; pemanggil yang memutuskan).

### 2. Provider dan model = konfigurasi, bukan kode
`AI_PROVIDER` (`mock` bawaan | `openrouter`) per lingkungan; **`mock` ditolak di production** (gagal-tertutup). Model: konfigurasi **agent** (`config.model`, opsional, divalidasi `MODEL_ID_RE`) → bawaan lingkungan `AI_DEFAULT_MODEL` (ASUMSI awal D-09 `anthropic/claude-haiku-5-5`, dapat diganti tanpa kode). Tidak ada `only`/`order` pada permintaan: **tanpa penguncian penyedia**; pembanding UAT (Gemini, Claude, ChatGPT) cukup mengganti ID model per agent atau per lingkungan.

### 3. Kredensial dan host (AGENTS.md §3.4, §9)
`OPENROUTER_API_KEY` hanya dari environment (secret store per lingkungan): hanya di header `Authorization`; tidak pernah di URL, badan, log, hasil, DB, atau UI (galat penyedia yang memantulkan kunci **disamarkan** sebelum disimpan; teruji). Kunci hanya dikirim ke `openrouter.ai` melalui **https**; host lain ditolak di semua lingkungan, `localhost` hanya di non-production (server tiruan uji); URL berkredensial ditolak; `redirect:"error"` (kunci tidak mengikuti pengalihan). Operator wajib menambahkan `openrouter.ai` ke allowlist jaringan staging (runbook `docs/tahap-4/runbook-openrouter.md`); lingkungan pembangunan ini **tidak** mengubah allowlist apa pun.

### 4. Catatan pemakaian `ai_runs` (migrasi 0011)
Satu baris per panggilan: tujuan (`jawab|simulasi|set_uji|probe`), lingkungan, provider, **model diminta** dan **model yang benar-benar menjawab** + penyedia upstream (bila dilaporkan), agent + **versi konfigurasi**, **versi sumber** (`[{tipe,id,versionNo}]`), status, kategori galat, HTTP status, token (prompt/jawaban/total), **biaya USD**, latensi, id permintaan penyedia, jumlah karakter prompt/jawaban. **Tidak menyimpan isi prompt maupun jawaban.** `cost_usd` **NULL = belum diketahui** (penyedia tidak melaporkan; prompt §13) — bukan nol. **Append-only** di DB (trigger `te_ai_run_guard`, TE030): DELETE ditolak (juga untuk pemilik; peran aplikasi dicabut DELETE/TRUNCATE di `grants.sql`); satu-satunya perubahan sah adalah `berjalan → ok|gagal` **sekali**, dengan kolom identitas panggilan tak berubah; CHECK menjaga konsistensi status/waktu selesai/kategori dan angka non-negatif.

### 5. Pelari panggilan `runCompletion`
**Catat dulu, panggil kemudian:** baris `berjalan` ditulis sebelum penyedia dipanggil; **gagal mencatat ⇒ tidak ada panggilan** (kategori `pencatatan`; teruji dengan server yang mencatat bila ada permintaan masuk). Setelah panggilan baris diselesaikan secara bersyarat (`WHERE status='berjalan'`). Proses mati di antaranya ⇒ baris tetap `berjalan` = **biaya belum diketahui**; `summarizeRuns` menghitungnya sebagai `costUnknownRuns` agar penjaga biaya (butir 8) dapat memperlakukannya konservatif. Pelari ini **belum** memeriksa batas biaya, kill switch, atau penyamaran data — itu membungkusnya pada butir 8/9 dan pipeline Minggu 3 (sepuluh pemeriksaan prompt §11).

### 6. Format API OpenRouter — STATUS VERIFIKASI (jujur)
Dokumentasi resmi `openrouter.ai` **tidak dapat dibaca** dari sesi pembangunan (host tidak terjangkau; upaya baca ditolak `ENOTFOUND`), sama seperti dokumentasi Meta pada tahap sebelumnya. Karena itu:

| Hal | Dasar | Status |
|---|---|---|
| Endpoint `POST {base}/chat/completions`, header `Authorization: Bearer`, badan `model/messages/max_tokens/temperature`, respons `choices[0].message.content`, `usage.{prompt,completion,total}_tokens`, `model`, `id` | Konvensi API chat-completions kompatibel-OpenAI | **Belum diverifikasi** ke dokumentasi OpenRouter |
| `usage.include` / `usage.cost` (biaya dalam USD), objek `provider.data_collection:"deny"`, field respons `provider`, ID model `vendor/nama` | Pengetahuan umum tentang OpenRouter | **Belum diverifikasi**; dibuat **opsional**: hilang ⇒ NULL ("belum diketahui"), bukan galat; preferensi privasi dapat dimatikan (`OPENROUTER_DATA_COLLECTION=tidak_dikirim`) |
| Pemetaan galat HTTP (401/402/429/5xx, galat dalam badan HTTP 200) | Konvensi umum + kehati-hatian | **Belum diverifikasi**; kode tak dikenal ⇒ `permintaan_ditolak`/`server` (gagal, tanpa ulang) |
| Perilaku dengan server tiruan | Tes otomatis (22 integrasi + 27 unit) | **Terbukti simulasi** |
| Panggilan nyata, ID model asumsi `anthropic/claude-haiku-5-5`, biaya nyata, pengaturan akun | — | **Belum dapat diuji** — dibuktikan oleh `npm run ai:probe` yang dijalankan **operator** dengan kunci (hasil dilaporkan tanpa kunci) |

### 7. Data yang dikirim (D-09, `opsi-d09-provider-ai.md` §4)
Adapter mengirim **persis** pesan yang diberikan pemanggil dan tidak menyaringnya. Penyamaran nomor telepon/email/alamat dan pembatasan giliran percakapan adalah **butir 9** (Belum dibuat); sampai itu ada, **tidak ada jalur kode yang memanggil adapter dengan data percakapan** (hanya skrip probe dengan kalimat tetap). Kartu Program/knowledge masuk konteks hanya setelah penyaringan hak agent (butir 5–6) pada Minggu 3. Retensi/kebijakan penyedia dicantumkan pada D-18 saat AI diaktifkan.

### 8. Pengaman lain
`max_tokens` dibatasi 1–8192; ID model divalidasi sebelum jaringan; detail galat ≤ 200 karakter tanpa karakter kontrol dan tanpa isi prompt; skrip `ai:probe` memakai kalimat tetap, `max_tokens` 16, dan menandai hasil **SIMULASI** bila endpoint bukan `openrouter.ai`; agent yang memiliki catatan `ai_runs` tidak dapat dihapus.

## Konsekuensi
- (+) Satu titik HTTP ke penyedia, kunci tidak dapat bocor lewat URL/pengalihan/log/DB, tidak ada biaya tanpa jejak, dan biaya tidak diketahui tidak disamarkan menjadi nol.
- (+) Mengganti penyedia/model = konfigurasi; mengganti penyedia lain = adapter baru di folder yang sama.
- (−) Format OpenRouter belum diverifikasi: **risiko nyata** bahwa probe pertama operator menemukan ketidakcocokan (mis. field privasi ditolak, ID model berbeda). Dampaknya terbatas (probe gagal dengan kategori yang jelas) dan diperbaiki lewat konfigurasi atau perbaikan kecil di satu berkas.
- (−) `ai_runs` belum dipakai penjaga biaya; batas USD 20 **belum ditegakkan aplikasi** (hanya batas kredit di akun OpenRouter) sampai butir 8.
- **Belum dibuat:** penjaga biaya bulanan gabungan, penyamaran data, pipeline jawab, UI laporan pemakaian, panggilan streaming, retry terkendali.
- **ASUMSI:** ID model awal; `data_collection:"deny"` dikirim bawaan; batas `max_tokens` 8192 dan batas waktu 30 dtk; mock tidak diizinkan hanya di production; `AI_PROVIDER` bawaan `mock`.
- **Alternatif ditolak:** pustaka SDK OpenRouter/OpenAI (dependensi baru untuk satu endpoint, kunci mengalir lewat kode pihak ketiga); menyimpan prompt/jawaban di `ai_runs` (data pelanggan potensial; bertentangan dengan minimisasi); mencatat setelah panggilan (biaya tanpa jejak bila proses mati); mengizinkan basis URL bebas (kebocoran kunci).
