# Perintah developer — Tindak lanjut audit independen Gate 3

Disusun auditor, 4 Des 2026. Dasar:
- `docs/gates/audit-gate-3-sesi-terpisah-2026-12-04.md` (PR #46), bagian 6 "Daftar temuan";
- keputusan pemilik Gate 3 **LANJUT TERBATAS** (`docs/gates/gate-3.md`, 3 Des).

Berlaku semua aturan `AGENTS.md`. Perintah ini **tidak** melonggarkan aturan apa pun.

> **Penting:** sejak keputusan Gate 3, kontrak inti #4, #6, #7 (ADR-0008) **dibekukan**. Setiap perubahan pada kelayakan pesan, pemeriksaan sebelum kirim, atau kill switch **wajib** lewat ADR baru dan regresi penuh (AGENTS §6, §10.6). Test `@tahap-3` yang ada tidak boleh dihapus, di-skip, atau dilemahkan. Bila asersi lama harus berubah, ubah lewat ADR dan tulis alasannya.

## 0. Ringkasan dan urutan

| PR | Branch | Isi | Temuan | Tenggat | Memblokir |
|---|---|---|---|---|---|
| **PR-A** (dokumen) | `tahap-3-laporan-pasca-uji-nyata` | Perbarui laporan Tahap 3, rencana kembali, label keputusan, koreksi tertulis berkas bukti | G3I-03, G3I-07, G3I-08, G3I-04, G3I-05 | **≤ 6 Des 2026** | Tag `tahap-3-diterima-terbatas` |
| **PR-B** (kode + ADR-0029) | `tahap-3-g3i-01-06-privasi-umur-pesan` | Catatan pengalihan keluar dari audit log; batas umur pesan dicek ulang di titik komit | G3I-01, G3I-06 | **≤ 11 Des 2026** | Data pelanggan asli masuk staging/production (G3I-01); uji nyata AI Tahap 4 butir 15 dan `ai_answers` menyala (G3I-06) |

- Kerjakan PR-A lebih dulu, karena tag Gate 3 menunggu PR ini. PR-B boleh dikerjakan paralel.
- Kedua PR ke `main`. **Merge hanya setelah audit independen** (aturan pemilik 28 Nov).
- Di luar lingkup perintah ini: G3I-02 adalah praktik bukti untuk gate berikutnya (PIC pemilik/pelaksana, lihat §4). G3I-09 sudah diterima auditor.

## 1. PR-A — Dokumen (`tahap-3-laporan-pasca-uji-nyata`)

### 1.1 G3I-03 + G3I-08 — Perbarui `docs/reports/tahap-3.md`
Laporan saat ini masih versi 27 Nov. Perbarui ke keadaan yang **diterima**, dengan format 12 bagian AGENTS §12:

| Bagian | Yang wajib diperbarui | Sumber |
|---|---|---|
| §2 Commit | Commit yang diaudit dan berjalan di staging: `1d63982`. CI run 46089553348. Tag yang diusulkan: `tahap-3-diterima-terbatas` | `audit-ulang-gate-3-2026-11-28.md` |
| §3 Status fitur | Per CCP 3.1–3.7, pakai istilah §4 (**terbukti nyata / terbukti simulasi**). Tulis persis bagian yang nyata dan yang masih simulasi | Berkas bukti S1–S8, audit 4 Des bagian 4 |
| §4 Hasil uji | Angka **aktual**: 551 test pada `1d63982` (`@tahap-1` 182 · `@tahap-2` 258 · `@tahap-3` 86 · `@tahap-4` 25). Pisahkan **nyata** (S1–S8) / **simulasi** / **belum dapat diuji**. Hapus pernyataan "NYATA: tidak ada" | Jalankan ulang `npm run test:report` pada `1d63982` |
| §5 CCP | Tabel CCP dengan kolom nyata/simulasi + rujukan skenario S1–S8 | Berkas bukti §3 |
| §6 Regresi | Baseline sebelum/sesudah per tag. Catat juga bahwa `@tahap-3` di `main` sekarang 101 (+15 dari G3-T01) | `test:report` |
| §8 Environment | Staging menjalankan `1d63982` saat uji. Flag `inbox` menyala, `ai_simulation` mati | Berkas bukti §0, §5 |
| §9 Temuan | Status terkini: G3-A01..A06, G3-T01 (tertutup 29 Nov), G3-T02, G3-B01 (tertutup 3 Des), dan G3I-01..09 dengan PIC dan status | Audit 28 Nov, 3 Des, 4 Des |
| §10 Asumsi (**G3I-08**) | D-05, D-16, D-22 **Diputuskan 26 Nov**, bukan ASUMSI. Perbarui juga komentar kode yang masih menulis ASUMSI: `src/modules/conversations-messages/ingest.ts` ("D-05 (ASUMSI…)") dan `src/modules/inbox/actions.ts` ("D-22, ASUMSI"). Ubah **komentar saja**; jangan ubah logika | `docs/decisions.md` |
| §11 Bukti tidak menyentuh operasional | Rujuk berkas bukti §0 dan guard operasional | — |
| §12 Prasyarat tahap berikut | CCP 3.3, 3.6 (penghentian kirim otomatis), dan G8 nyata dibuktikan bersama uji nyata AI Tahap 4 (≤ 31 Des). G3I-01 dan G3I-06 ditutup lewat PR-B | `gate-3.md` |

Jangan menulis ulang sejarah: tambahkan baris "Diperbarui 4 Des 2026 setelah uji nyata dan audit Gate 3" di kepala laporan.

### 1.2 G3I-07 — Rencana kembali ke Tahap 2
Tambahkan bagian "Rencana kembali" di `docs/reports/tahap-3.md` §8, atau berkas `docs/tahap-3/rencana-kembali.md`. Isinya dua opsi beserta PIC dan perkiraan waktu:

1. **Opsi utama (tanpa restore):** tetap di skema baru dan matikan flag `inbox` (perilaku setara Tahap 2). Sebutkan flag dan pengaturan lain yang harus dimatikan, lalu cara memverifikasinya. Migrasi 0004–0008 bersifat aditif, jadi image Tahap 2 tidak dapat dijalankan di atasnya. Tulis ini terus terang.
2. **Opsi darurat:** restore backup titik-kembali pra-0004 (tag `tahap-2-diterima-terbatas`) dan terima kehilangan data sejak backup itu. Rujuk runbook restore yang sudah teruji (`bukti/restore-staging-2026-11-26.md`).

### 1.3 G3I-04 + G3I-05 — Koreksi tertulis berkas bukti
Di `docs/reports/bukti/gate-3-uji-nyata-2026-11-28.md`, **tambahkan** catatan koreksi bertanggal di bawah tabel §3. Jangan menghapus atau menimpa teks asli.
- S6: jam yang benar **16.30–18.03 WIB** (09:30:45 UTC + 7).
- S6: catatan "filter sebelum 10:00 UTC" tidak sesuai jendela 3 jam di rencana. Lampirkan teks kueri yang benar-benar dipakai bila masih ada. Bila tidak ada, tulis "tidak tersedia".
- S5: "job otomatisasi dibatalkan" diganti dengan "tidak ada job yang dibuat, karena `ai_simulation` mati (`src/modules/automation/index.ts`, `handleCustomerMessage`)". Kesimpulan uji tidak berubah.
- §5a: tambahkan keterangan bahwa G3-T01 tertutup 29 Nov (`audit-pr13-dan-g3-t01-2026-11-29.md`).

Koreksi ditandai "koreksi dokumen oleh developer, 4 Des 2026; tidak mengubah hasil pengamatan pelaksana".

### 1.4 Selesai bila
- `verify-all` lulus dan CI hijau.
- Tidak ada perubahan logika kode, hanya komentar dan dokumen.
- Laporan konsisten dengan `test:report` aktual dan berkas bukti.

## 2. PR-B — Kode + ADR-0029 (`tahap-3-g3i-01-06-privasi-umur-pesan`)

Tulis dulu `docs/adr/0029-catatan-pengalihan-dan-umur-pesan-di-titik-komit.md`. ADR ini mengubah kontrak yang dibekukan (#4, #6) dan perilaku yang diasersikan test `@tahap-3`. Isinya: konteks (temuan G3I-01, G3I-06), keputusan, test yang berubah dan alasannya, dampak data staging, dan cara kembali.

### 2.1 G3I-01 — Catatan pengalihan keluar dari audit log (privasi, UU PDP)
**Masalah.** `src/modules/inbox/actions.ts`, `transferConversation` (±baris 190), menulis `note: p.note?.slice(0, 300)` ke metadata `audit_log` `conversation.transferred`. Audit log bersifat append-only, jadi teks bebas yang mungkin berisi data pelanggan tidak bisa dihapus atas permintaan subjek data (D-18). Ini juga bertentangan dengan AGENTS §9. Bandingkan dengan `addNote`, yang sudah benar: audit hanya mencatat `length`.

**Wajib:**
1. Catatan pengalihan (bila ada) disimpan sebagai baris `conversation_notes` di **transaksi yang sama** dengan pengalihan. Dengan begitu catatan ikut kebijakan retensi dan penghapusan percakapan, dan terlihat oleh tim tujuan sesuai izin akses percakapan yang dialihkan (D-22, kontrak #1).
2. Metadata audit `conversation.transferred` hanya memuat `fromTeamId`, `toTeamId`, `strayLead`, `version`, dan **`noteLength`** (atau `hasNote`). **Tanpa teks.**
3. Panel aktivitas di UI tidak lagi membaca teks dari audit. Catatan tampil dari `conversation_notes`.
4. **Test `@tahap-3`:**
   - Ubah asersi `tests/integration/tahap3-routing-reply.test.ts:128` (`note: "ini lead Admisi"` di metadata audit) **lewat ADR-0029**. Asersi baru: metadata **tidak** memuat teks catatan, `noteLength` benar, dan catatan ada di `conversation_notes` milik percakapan itu.
   - Tambahkan test: penanda unik di catatan pengalihan tidak muncul di `JSON.stringify(select * from audit_log)`, dengan pola yang sama seperti test `CATATAN-RAHASIA` (±baris 393–397).
   - Tambahkan test: tim tujuan dapat membaca catatan itu, dan tim lain di channel yang sama tidak dapat membacanya.
   - Tambahkan test: pengalihan gagal (versi kedaluwarsa) berarti tidak ada baris catatan dan tidak ada audit sukses.
5. **Data yang sudah ada.** Audit log append-only tidak diubah oleh aplikasi. Untuk baris staging yang sudah memuat `note`:
   - catat jumlahnya di laporan PR dengan kueri baca-saja, tanpa menampilkan isinya;
   - nyatakan bahwa itu data uji sintetis (S3);
   - minta keputusan pemilik di laporan PR: dibiarkan (data sintetis) atau dibersihkan lewat prosedur DBA di luar aplikasi.

   Production belum punya data, jadi tidak ada migrasi data.
6. **Tanpa feature flag:** ini perbaikan privasi pada fitur yang sudah diterima. Tulis alasannya di ADR (pengecualian AGENTS §10.4).

### 2.2 G3I-06 — Batas umur pesan dicek ulang di titik komit
**Masalah.** Batas umur 10 menit (`AUTOMATION_MAX_AGE_MS`, `automationEligible`, D-26) hanya dinilai saat ingest (`ingest.ts` ±baris 150). `evaluateEligibility` (`eligibility.ts`) tidak memeriksa umur pesan terhadap waktu sekarang. Pemanggilnya di titik komit juga tidak mengirim `now`:
- `src/modules/automation/jobs.ts` ±baris 70;
- `src/modules/automation/ai-reply.ts` ±baris 71 dan ±baris 192;
- `src/modules/automation/index.ts` ±baris 35.

Akibatnya, bila outbox atau worker tertunda lama (proses mati setelah ingest, worker berhenti), job tetap bisa dibuat dan dikirim untuk pesan yang jauh lebih tua dari 10 menit. Itu bertentangan dengan D-26 dan kontrak #6.

**Wajib:**
1. `evaluateEligibility` menolak pesan dengan `now − providerTs > AUTOMATION_MAX_AGE_MS`. Alasan baru, misalnya `terlalu_lama`, dengan `review: true`, sehingga pesan ditandai "perlu ditinjau" memakai alasan D-26 yang sudah ada. Fungsi tetap **murni**: `now` diterima sebagai parameter.
2. **Semua** pemanggil di titik pembuatan job dan titik komit (daftar di atas) mengirim `now` dari waktu server saat itu. Pemeriksaan di titik komit tetap berada di dalam transaksi `FOR UPDATE` yang ada.
3. Ditolak karena umur berarti **tidak kirim**, **tidak retry**, percakapan ditandai "perlu ditinjau", dan dicatat di audit atau event AI dengan alasan teknis tanpa isi chat. Saat AI Aktif di Tahap 4, ikuti jalur eskalasi yang sudah ada bila ADR memutuskan demikian. Default yang diusulkan: **tandai tinjau saja** (sama dengan D-26). Tulis pilihannya di ADR.
4. Tentukan di ADR apakah batasnya diukur dari `providerTs` (usulan auditor) atau dari waktu diterima server. Tunjukkan bahwa latensi normal pipeline AI (model + penjaga + perbaikan gaya) jauh di bawah 10 menit, sehingga jawaban sah tidak ikut tertolak.
5. **Test** (tag `@tahap-3` untuk jalur Tahap 3, `@tahap-4` untuk jalur `ai-reply`):
   - unit `evaluateEligibility`: tepat 10 menit masih layak, 10 menit + 1 ms tidak layak, `now` di masa depan;
   - integrasi: baris outbox `pending` untuk pesan dengan `providerTs` 1 jam lalu, AI Aktif, `ai_simulation` menyala, lalu `dispatchOutbox()`. Hasil yang diharapkan: 0 job terkirim, 0 panggilan Graph, percakapan ditandai tinjau. Ini langkah reproduksi G3I-06 dari auditor;
   - integrasi `ai-reply`: job dibuat saat pesan masih segar, lalu waktu dimajukan melewati batas sebelum titik komit. Hasil yang diharapkan: tidak kirim, tanpa retry;
   - **uji mutasi wajib dicantumkan di laporan:** hapus pemeriksaan umur, maka test di atas harus gagal.
6. Regresi penuh: seluruh test `@tahap-1` s.d. `@tahap-4` lulus, jumlah per tag tidak turun, E2E G3/G5/G8 simulasi lulus.

### 2.3 Selesai bila
- ADR-0029 ada dan dirujuk di kode.
- `verify-all` lulus, CI hijau.
- Laporan singkat di `docs/reports/tahap-3-g3i-01-06.md` dengan format §12 yang relevan, termasuk jumlah test sebelum dan sesudah per tag, dan hasil uji mutasi.
- Tidak ada akses Meta, nomor operasional, atau Halo AI. Tidak ada data pelanggan di test.

## 3. Larangan (pengingat)
- Jangan menyentuh Admisi …196319, Hotline …246319, atau Halo AI.
- Jangan menulis rahasia atau nomor lengkap.
- Jangan menghapus, skip, atau melemahkan test tanpa ADR.
- Jangan melanjutkan branch `tahap-5-label-pipeline-laporan` (D-32).
- Pembangun tidak mengaudit pekerjaannya sendiri. Setelah PR siap, minta audit di sesi terpisah.

## 4. Untuk pemilik dan pelaksana (bukan developer) — G3I-02
Untuk uji nyata berikutnya (butir 15 Tahap 4 dan Gate 4):
- lampirkan keluaran `psql` mentah yang sudah disamarkan, dengan stempel waktu saat uji, di berkas bukti **pada hari yang sama**;
- bila memungkinkan, satu penguji per peran;
- lampirkan bukti konfigurasi Meta yang disamarkan: daftar webhook subscription aplikasi TE-One, dan pernyataan bahwa aplikasi Halo AI tidak berubah, disertai tangkapan layar tanpa data pelanggan.

## 5. Setelah kedua PR di-merge
1. Auditor menjalankan audit ulang singkat untuk G3I-01, 03, 04–08.
2. Pemilik membuat tag `tahap-3-diterima-terbatas` pada commit `main` hasil merge PR-A (setelah audit ulang), lalu operator mengambil backup titik-kembali staging.
3. Auditor mencatat tag dan backup di formulir `docs/gates/gate-3.md`.
