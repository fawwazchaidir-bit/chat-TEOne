# ADR-0032 — Batas token keluaran dapat diatur, dan jawaban kosong yang sudah ditagih tetap tercatat

- **Status:** Diterima untuk implementasi (7 Des 2026); menunggu tinjauan independen sebelum merge. Tidak ada migrasi database.
- **Pemicu (bukti nyata, 7 Des 2026, uji kecil S2 di staging):** 3 dari 5 panggilan model mengembalikan HTTP 200 dengan jawaban kosong (`galat_model:tanpa_isi`): `claude-haiku-5-5` 2 dari 2, `gpt-6-luna` 1 dari 3. Di dasbor OpenRouter ketiganya berakhir `finish_reason = length` dengan **tepat 400 token keluaran**, sama dengan batas `maxTokens: 400` yang tertulis di `ai-decide.ts`. Dua panggilan yang berhasil memakai 290 dan 370 token, yaitu mepet ke batas yang sama. Kesimpulan yang didukung bukti: token penalaran ikut terhitung dalam batas, sehingga model kehabisan batas sebelum menulis teks. Rincian token penalaran per panggilan **belum** dilihat (ikon info di dasbor belum dibuka).
- **Mengubah kontrak yang dibekukan:** tidak ada. Kontrak inti #1–#7 (AGENTS §6) tidak disentuh. Perubahan ada pada adapter provider AI dan parameter panggilan; aturan "jika ragu, gagal, atau ambigu: jangan kirim, eskalasi" (AGENTS §8) tetap berlaku sebagaimana adanya.
- **Asumsi:** nilai bawaan `AI_MAX_OUTPUT_TOKENS=1500` adalah **ASUMSI** sampai S2 diulang. Tidak ada keputusan bisnis (D-xx) yang diubah.

## 1. Masalah
1. **Jawaban terpotong.** Batas 400 token terlalu kecil bagi model yang menalar sebelum menjawab. Di jalur pelanggan nyata (`ai-reply.ts` → `decideReply`, kode yang sama dengan harness) akibatnya AI tidak menjawab dan percakapan dieskalasi ke admin. Perilakunya aman, tetapi AI sering tidak berguna.
2. **Biaya tidak terlihat.** Saat jawaban kosong, adapter membuang data pemakaian yang dilaporkan penyedia, padahal penyedia tetap menagih. Pada uji di atas, USD 0,003228 dari total USD 0,004273 (76%) berasal dari panggilan gagal, sementara harness hanya melaporkan USD 0,001045. Penjaga biaya menutupnya dengan perkiraan konservatif per panggilan (`POSSIBLY_BILLED_FAILURES`), tetapi angka biaya per keputusan yang dipakai merancang S3 menjadi menyesatkan.
3. **Penyebab tidak terlihat.** `ai_runs` tidak menyimpan alasan selesai, jadi kegagalan seperti ini hanya bisa didiagnosis dari dasbor penyedia.

## 2. Keputusan
1. **Batas token keluaran menjadi konfigurasi:** `AI_MAX_OUTPUT_TOKENS` (bulat 100–8192, bawaan **1500**, tanpa kode lain yang menetapkan angka itu). Dipakai oleh panggilan jawaban dan panggilan perbaikan gaya, di semua pemanggil `decideReply` (pipeline nyata, simulator, harness). Batas keras adapter 8192 tidak berubah.
2. **Tingkat penalaran opsional:** `AI_REASONING_EFFORT` (`minimal|low|medium|high`; kosong = **tidak dikirim**, sehingga badan permintaan sama seperti sebelumnya). Bila diisi, adapter menambah `reasoning: { effort }` (parameter terpadu OpenRouter). Alasannya: menaikkan batas hanya memberi ruang; pembatasan penalaran menekan sumber masalahnya. **Belum terbukti** bahwa kedua model kandidat menaatinya; diuji di S2 ulang sebelum dipakai.
3. **Jawaban kosong membawa pemakaian.** Untuk `tanpa_isi` dengan HTTP 200, adapter mengembalikan `usage`, `finishReason`, model/penyedia yang melayani, dan ID permintaan di hasil galat (dan `finish_reason` ikut di `detail`, tanpa isi prompt/jawaban). `runCompletion` mengisi token dan biaya itu pada baris `ai_runs` yang diselesaikan sebagai `gagal`. Kategori tetap `tanpa_isi`; **tidak ada kategori baru**, sehingga tidak ada migrasi (daftar kategori dijaga CHECK di database). Galat jenis lain (4xx/5xx, jaringan, timeout, galat dalam badan) tidak membawa pemakaian, karena tidak ada bukti ditagih.
4. **Penjaga biaya tidak berubah.** Perhitungannya sudah menjumlahkan `cost_usd` semua baris dan memakai perkiraan hanya bila `cost_usd` kosong; dengan biaya kini terisi untuk panggilan gagal-tetapi-ditagih, perkiraan itu digantikan angka nyata.
5. **Harness** menghitung biaya panggilan gagal-tetapi-ditagih ke hitungan `--max-usd` proses itu dan melaporkannya terpisah (`galatBerbiaya`, `galatBiayaUsd`, juga di baris "Selesai" dan di log per soal). Galat tetap **bukan hasil model**: tidak disimpan, soalnya diulang saat resume, dan galat beruntun tetap menghentikan jalannya. Panggilan galat tanpa data pemakaian tidak dibebani perkiraan (perilaku lama dipertahankan).
6. Tanpa feature flag baru: perubahan berada di balik `ai_answers` (jalur pelanggan) dan hanya dipakai harness di non-production.

## 3. Pengujian
- `tests/unit/tahap4-provider-units.test.ts`: jawaban kosong `finish_reason=length` membawa pemakaian; tanpa data pemakaian = null (bukan nol); galat lain tanpa `usage`; `reasoning.effort` hanya terkirim bila diminta.
- `tests/integration/tahap4-ai-runs.test.ts`: baris `ai_runs` gagal/`tanpa_isi` menyimpan token, biaya, model yang melayani, ID permintaan; masuk `summarizeRuns` sebagai biaya diketahui; tanpa data pemakaian biaya tetap NULL.
- `tests/integration/tahap4-testset-review.test.ts`: biaya galat berbiaya masuk `--max-usd` dan laporan; galat tanpa data tidak dibebani; batas token dan tingkat penalaran mengikuti env dan terbawa ke panggilan model.
- Semua hasil di atas **terbukti simulasi**. Bahwa batas 1500 dan/atau tingkat penalaran menghilangkan jawaban kosong pada model nyata **belum terbukti**; itu syarat S2 ulang.

## 4. Batas jujur
- Alasan selesai (`finish_reason`) tidak disimpan di database, hanya di detail galat dan di dasbor penyedia. Menyimpannya butuh kolom atau kategori baru (migrasi); ditunda, tidak diperlukan untuk menutup masalah ini. Pemotongan tetap terdeteksi dari `completion_tokens` yang sama dengan batas.
- Jawaban yang tidak kosong tetapi terpotong (JSON tidak lengkap) tetap berstatus `ok` dan dicatat `keluaran_tidak_valid` oleh pembaca keluaran, lalu dieskalasi; tidak diubah di sini.
- Menaikkan batas menaikkan biaya per panggilan di kasus terburuk. Perkiraan per panggilan `AI_UNKNOWN_RUN_COST_USD` (bawaan 0,05) tetap mencakup batas baru; biaya nyata per keputusan diukur ulang di S2.
- Tidak ada percobaan ulang otomatis pada jawaban kosong. Satu kegagalan = eskalasi ke admin (AGENTS §8). Menambahnya adalah keputusan terpisah.
