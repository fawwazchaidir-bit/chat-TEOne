# ADR-0043 — Label status AI dan asal pesan AI mengikuti bukti server

- **Status:** Diterima untuk implementasi (25 Des 2026); menunggu audit independen sebelum merge. Bukti = **terbukti simulasi** (provider tiruan, mock Graph, PostgreSQL nyata). Tidak ada uji ke OpenRouter maupun Meta sungguhan, dan tidak ada data staging yang disentuh.
- **Pemicu:** temuan (rendah, kejujuran status UI) dari pembacaan kode saat membuat E2E Golden G4 (PR #91). Bukan butir audit Gate 4 (tidak punya ID G4I). Tiga tempat di inbox masih menyatakan keadaan Tahap 3 padahal pada Tahap 4 sebuah agent dapat ditempatkan di channel dan benar-benar menjawab: (1) `aiLabel()` selalu "AI disiapkan — agent belum terhubung" dan `connected: false` dikodekan keras di `getConversationDetail`; (2) panel Status AI selalu menulis "AI sungguhan belum tersedia (Tahap 4). Pada tahap ini hanya simulasi…"; (3) `SOURCE.ai = "AI (simulasi)"` dipakai untuk SEMUA pesan bersumber `ai`, termasuk jawaban pipeline Tahap 4. Satu tempat serupa ditemukan saat memperbaikinya: spanduk halaman Inbox ("AI belum terhubung (Tahap 4)") — ikut diperbaiki karena kelasnya sama.
- **Revisi (25 Des 2026, tinjauan PR #95):** keadaan `agent_nyata` semula menyatakan "AI sungguhan" dan berwarna hijau hanya dari konfigurasi. Itu melanggar AGENTS.md §3.7 (status "aktif/lulus" tanpa bukti pemeriksaan nyata). Kini keadaan itu hanya berkata **"dikonfigurasi memakai OpenRouter; belum tentu pernah berhasil menjawab"**, netral (tanpa warna `ok`), dan field `real` berganti nama menjadi `realConfigured` agar tidak terbaca sebagai bukti. Lihat §2 untuk alasan memilih kata netral dibanding "bukti ai_runs dalam jendela waktu".
- **Aturan yang ditegakkan:** AGENTS.md §3.7 dan §4 (tidak ada "terhubung/aktif/sungguhan" tanpa bukti; "terbukti nyata" tidak boleh dipakai tanpa uji nyata), §10 (tes regresi permanen; tes Tahap 3 tidak dilemahkan). **Kontrak inti tidak berubah. Tidak ada migrasi, tabel, atau kolom baru.**

## 1. Keputusan

### 1.1 Bukti layanan per channel (`src/modules/inbox/ai-serving.ts`)
Satu kali baca per permintaan (flag + satu kueri penempatan untuk semua channel pada halaman). Keadaan dihitung oleh fungsi murni `describeAiServing` (`ai-status.ts`) dari empat bukti:

| Bukti | Sumber |
|---|---|
| flag jawaban AI menyala | `isFeatureEnabled("ai_answers")` |
| penempatan agent **aktif** di channel percakapan | `ai_channel_agents.ended_at IS NULL` |
| agent siap | `ai_agents.status = 'aktif'` **dan** ada `ai_agent_versions.status = 'terbit'` (cermin `createAiReplyJob`: tanpa itu tidak ada job dibuat) |
| provider yang melayani | `describeServingProvider()` (adapter provider; lihat 1.2) |

| Keadaan | `connected` | `realConfigured` | Label (badge) | Catatan |
|---|---|---|---|---|
| `belum_tersedia` (flag mati, tanpa agent) | tidak | tidak | **AI disiapkan — agent belum terhubung** | teks Tahap 3 **persis** (tes G3 lama tetap berlaku) |
| `tanpa_agent` (flag menyala, tanpa agent di channel ini) | tidak | tidak | sama | "Belum ada agent … di channel ini" |
| `fitur_mati` (agent ada, flag mati) | tidak | tidak | sama | menyebut flag `ai_answers` |
| `agent_belum_siap` (agent nonaktif / tanpa versi terbit) | tidak | tidak | sama | — |
| `provider_belum_siap` (kunci kosong, mock di production, endpoint tidak diizinkan) | tidak | tidak | sama | menyebut sebabnya |
| `agent_tiruan` (provider tiruan atau endpoint bukan resmi) | **ya** | tidak | AI aktif — agent «X» terpasang · provider **TIRUAN** | "BUKAN AI sungguhan; hasil = simulasi" |
| `agent_nyata` (OpenRouter resmi + kunci terisi) | ya | **ya** (konfigurasi) | AI aktif — agent «X» terpasang · dikonfigurasi memakai OpenRouter | **tidak menyatakan "AI sungguhan"**; "Dikonfigurasi memakai provider OpenRouter (endpoint resmi, kunci terisi); belum tentu pernah berhasil menjawab. … bukan bukti uji nyata"; badge netral |

`connected` berarti **pipeline jawab terpasang untuk channel itu menurut data/konfigurasi server** — bukan bukti bahwa panggilan ke provider atau Meta pernah berhasil. Kata "terbukti" tidak dipakai di UI.

Nama agent hanya dikirim ke pengguna yang berhak mengelola AI pada percakapan itu (`can.ai`) dan tidak pernah di daftar/polling. Badge: **tidak ada keadaan yang berwarna hijau (`ok`)**: tanpa bukti panggilan sukses, hijau menyiratkan keberhasilan yang tidak dibuktikan. Kuning-contoh (`sample`) untuk tiruan, abu-abu (`na`) untuk tidak terhubung, netral untuk OpenRouter terkonfigurasi (dulu hijau untuk semua AI Aktif). `describeAiHeader` (spanduk halaman) mengikuti aturan yang sama.

### 1.2 Jebakan `getProviderInfo().isReal`
`isReal` hanya memeriksa **host** URL dasar; nilai bawaannya host resmi, sehingga `AI_PROVIDER=mock` tetap `isReal = true`. Karena itu `describeServingProvider()` (di `provider/openrouter.ts`, satu-satunya tempat logika provider) menggabungkan `AI_PROVIDER`, kunci terisi, `assertSafeBaseUrl`, dan `isReal`, serta mencerminkan `getProvider()` (mock di production = tidak siap). Hasilnya tidak memuat kunci. Keduanya diuji, termasuk perangkapnya.

### 1.3 Asal pesan bersumber `ai` (`loadAiOrigins`)
Dibuktikan dari baris yang sudah tersimpan, bukan ditebak dari teks:

| Bukti | Asal | Lencana |
|---|---|---|
| `automation_jobs.kind = 'ai_sim'` (`outbound_message_id = pesan`) | `simulasi` | AI (simulasi) — tidak berubah |
| `automation_jobs.kind = 'ai_reply'` + `ai_runs.provider = 'mock'` (via `payload.runId`) | `jawaban`, provider `mock` | AI (agent · provider tiruan) |
| `automation_jobs.kind = 'ai_reply'` + provider `openrouter` atau run tak tertaut | `jawaban` | AI (agent) |
| `ai_escalations.intro_message_id = pesan` | `pengantar_eskalasi` (teks dari kode) | AI (pesan pengantar eskalasi) |
| tidak ada tautan | `tidak_tercatat` | AI (asal tidak tercatat) |

Pencarian dibatasi percakapan (memakai indeks `automation_jobs_conversation_idx` dan `ai_escalations_conversation_idx`); `runId` yang bukan UUID tidak membuat kueri gagal. Satu kueri tambahan per halaman pesan, hanya bila ada pesan `ai`. Pesan sumber lain membawa `aiOrigin: null`.

### 1.4 UI
`inbox-app.tsx` tidak lagi memuat teks status AI atau label "simulasi" tetap: ia menampilkan `detail.ai.label/note/tone` dan `aiOriginBadge(m.aiOrigin)` dari modul murni `ai-status.ts` (tanpa kode server; pola yang sama dengan impor `ai-agents/config`). Label dasar di server (`aiLabel`) tanpa bukti tetap netral ("belum terhubung"): bila penempelan bukti terlewat, hasilnya jujur, bukan berlebihan. Spanduk halaman Inbox memakai `getAiHeaderStatus()` (jumlah channel dengan agent siap + keadaan provider); teks lama dipertahankan saat tidak ada simulasi maupun jawaban AI.

## 2. Pilihan yang tidak diambil
- **Kolom `ai_runs.endpoint_real`** (expand-only) agar tiap pesan lama dapat membuktikan "endpoint asli": ditunda. `ai_runs.provider = 'openrouter'` tidak membedakan OpenRouter resmi dari mock server lokal (tes memakai keduanya), jadi lencana pesan **sengaja tidak pernah menyebut "sungguhan"**; yang tercatat hanya yang terbukti (simulasi / agent / provider tiruan). Bila auditor ingin bukti per pesan, kolom itu dapat ditambahkan di PR terpisah.
- **"AI sungguhan" bila ada `ai_runs` sukses dalam jendela waktu tertentu** (opsi 2 pada tinjauan PR #95): tidak diambil. (a) `ai_runs.provider = 'openrouter'` dengan `status = 'ok'` juga tercatat untuk mock server lokal yang dipakai tes, sehingga run sukses tidak membuktikan endpoint asli; pembuktiannya butuh kolom `ai_runs.endpoint_real` yang belum ada. (b) Jendela waktu itu angka teknis tanpa dasar keputusan bisnis dan membuat label berubah sendiri tanpa ada yang berubah di sistem. (c) Run sukses hanya membuktikan satu panggilan model, bukan bahwa jawaban sampai ke pelanggan (itu bukti Meta, status pesan). Kata "AI sungguhan" tetap hanya sebagai penyangkalan ("BUKAN AI sungguhan" untuk provider tiruan) sampai ada bukti uji nyata yang dicatat sesuai AGENTS.md §4.
- **Memasukkan kill switch ke label**: spanduk kill switch sudah tampil terpisah; menggabungkannya menambah keadaan tanpa mengubah kejujuran label ini. Label tidak boleh dibaca sebagai "pasti akan menjawab".

## 3. Yang tidak berubah
Pipeline jawab, titik komit, kill switch, kontrak izin, bentuk tabel; `getConversationDetail.ai` hanya **menambah** bidang (`realConfigured`, `state`, `note`, `tone`); `connected` kini dihitung. Respons pesan menambah `aiOrigin`.

## 4. Tes regresi (`@tahap-4`)
- `tests/unit/tahap4-label-ai-status-units.test.ts`: tiap keadaan satu per satu; **invarian atas 64 kombinasi bukti** (dan 24 kombinasi untuk spanduk) (`connected` ⇔ flag ∧ agent siap ∧ provider dapat melayani; `realConfigured` ⇔ terhubung ∧ provider OpenRouter resmi; **tidak ada kombinasi yang menyatakan "AI sungguhan" atau berwarna `ok`**, termasuk spanduk halaman `describeAiHeader`); lencana asal; `describeServingProvider` termasuk perangkap `isReal`.
- `tests/integration/tahap4-label-ai-status.test.ts`: skenario Tahap 3 tanpa agent (teks persis), agent terpasang + provider tiruan, nama agent tidak bocor ke pengguna tanpa hak AI atau ke daftar, tiap penyebab tidak terhubung, penempatan di channel lain, perubahan provider, AI Off, asal pesan (simulasi / jawaban pipeline / provider tercatat / pengantar eskalasi / tak tercatat / `runId` rusak / jalur `around`), spanduk halaman.
- Tes lama **tidak diubah**: `tests/integration/tahap3-ai-state.test.ts` dan `tests/e2e/g3.spec.ts` (label dan penjelasan Tahap 3 untuk percakapan tanpa agent tetap persis).
- Sepuluh mutan semuanya tertangkap: enam awal (`connected` dikodekan keras, flag diabaikan, `isReal` dipakai langsung, penempatan berakhir dihitung, nama agent selalu tampil, jenis job tertukar) dan empat setelah revisi (keterangan OpenRouter kembali menyatakan "AI sungguhan", badge kembali hijau, spanduk menyatakan "AI sungguhan", `realConfigured` selalu true).

## 5. Batas jujur
- Status "terpasang" dibaca dari data dan konfigurasi; **tidak ada uji nyata** ke OpenRouter/Meta. Percakapan nyata pertama di staging tetap harus dicek mata oleh pemilik/operator.
- Pesan AI lama yang tidak tertaut job/eskalasi (tidak ada pada alur normal) tampil "asal tidak tercatat".
- Keadaan `agent_belum_siap` pada percakapan hampir tidak dapat terjadi karena trigger DB mencegah menonaktifkan agent yang masih ditempatkan; kueri tetap dijaga (diuji dengan trigger dimatikan sesaat pada satu tabel).
- Label dihitung saat daftar/detail dimuat. Mengubah flag atau penempatan agent **tidak** menaikkan `change_at` percakapan, sehingga umpan polling tidak membawa label baru untuk percakapan yang tidak berubah: label diperbarui saat daftar dimuat ulang, percakapan berubah, atau dibuka kembali.
