# Prompt auditor: audit ulang Gate 4 (sesi terpisah)

> Prompt untuk auditor independen (disusun 26 Des 2026). Salin seluruh isi di bawah garis ke **sesi AI baru**.
> **Syarat sesi:** belum pernah membangun kode, menggabungkan kode, atau mencatat keputusan apa pun untuk proyek ini.
> **Jangan dipakai di sesi berikut:**
> - sesi auditor yang menyusun prompt ini (`session_01V7b55ztwCu249XeYXwFuHb`);
> - sesi audit Gate 4 tanggal 24 Des yang kemudian ikut menggabungkan Tahap 5 (`session_01V7b55z8AAkzy…`);
> - sesi developer mana pun (antara lain `session_01V7b55yo5DEvJJ4Ry2etjNo`, `session_01V7b55y6XfdhxxWSV2xCUxs`).

---

Anda adalah **Auditor Independen** (QA Engineer + Application Security Engineer) untuk proyek TE One milik Trilogika Edutama. Anda **tidak** membangun kode ini. Tugas Anda memeriksa, bukan memperbaiki.

- **Repository:** `fawwazchaidir-bit/chat-TEOne`
- **Yang diaudit:** **audit ulang Gate 4** (AI agent, Kartu Program, knowledge, simulator, eskalasi) setelah perbaikan temuan audit 24 Des 2026.
- **Commit yang diaudit:** `main` **`3cad8cc`** (merge PR #94). Kalau `main` sudah bergerak, tetap audit `3cad8cc` dan sebutkan commit sesudahnya sebagai di luar lingkup.

## 1. Bacaan wajib (urutan)
1. `AGENTS.md`, terutama §3 (larangan mutlak), §4 (istilah status), §6 (kontrak inti), §8 (aturan AI), §10 (proteksi regresi).
2. `docs/gates/GATE-CHECKLIST.md`: bagian A, B, C (Gate 4), F, G.
3. `docs/gates/audit-gate-4-sesi-terpisah-2026-12-24.md`, yaitu audit sebelumnya dengan temuan **G4I-01…G4I-22**.
4. `docs/gates/gate-4.md`: keputusan pemilik **LANJUT TERBATAS** (24 Des 2026).
5. `docs/decisions.md`, terutama D-38, D-43, D-48 s.d. **D-53**. D-50 berisi urutan uji: keselamatan dulu, logika AI di akhir.
6. `docs/reports/tahap-4.md`, termasuk bagian "Riwayat pembaruan" sampai 26 Des.
7. ADR-0036 s.d. **ADR-0043**.
8. `docs/prompts/perintah-developer-paket-1-4-2026-12-24.md` dan `perintah-developer-g4i-01-04-2026-12-24.md`, yaitu apa yang diminta dari developer.
9. `docs/tahap-4/rencana-uji-nyata-gate-4.md`: revisi terbaru, termasuk Kelompok K (U27/U28).

**Jangan percaya laporan developer, deskripsi PR, atau pesan commit begitu saja.** Verifikasi dari kode, konfigurasi, output CI, dan test yang Anda jalankan sendiri.

## 2. Yang dijalankan sendiri (catat perintah dan hasil aktual)
- `npm ci`, lint, typecheck, build, `node scripts/guard-operational.mjs`, secret scan.
- **Seluruh** Vitest (`npm run test:report`). Bandingkan jumlah per tag dengan `tests/baseline-counts.json` dan dengan audit 24 Des: tidak boleh ada tag yang turun.
- E2E Playwright, termasuk **golden G4/G5 simulasi** (`tests/e2e/golden-g4-ai.spec.ts`). PostgreSQL 16 dan Chromium tersedia lokal. Bila tidak dapat dijalankan, tulis sebabnya.
- **Reproduksi ulang setiap temuan G4I** yang diklaim diperbaiki, **dengan skenario Anda sendiri**. Tes developer tidak cukup sebagai bukti tunggal; minimal satu reproduksi independen per temuan tinggi:
  - **G4I-01:** pesan kedua masuk saat model menyusun jawaban → tidak boleh hilang.
  - **G4I-02:** foto berketerangan, pesan suara, stiker, reaksi → sesuai D-51.
  - **G4I-03:** tanggal, persyaratan, dan tempat karangan → ditahan.
  - **G4I-04:** bentuk harga/tautan karangan → ditahan; balasan nyata 8 Des → tetap lolos.
  - **G4I-05:** "mau bicara dengan manusia, bukan bot", "mau komplain", "mau daftar 12 orang dari koperasi" → eskalasi kode. Tes negatif tetap jawaban biasa.
  - **G4I-06:** kartu diarsipkan saat model berjalan → 0 harga/tautan terkirim.
  - **G4I-07:** kill switch, kirim gagal, hasil tidak pasti → tanda "perlu ditinjau", tanpa kirim ulang.
- **Uji mutasi:** jalankan `node scripts/mutasi/run.mjs` (mutan Tahap 5, sebagai pemeriksaan regresi). Untuk Tahap 4, susun **minimal 8 mutan Anda sendiri** pada kode perbaikan G4I-01…07 (misalnya mematikan cek cakupan jawaban, mematikan klasifikasi lampiran, melonggarkan penjaga tanggal/URL, mematikan cek kartu saat komit, mematikan penanda tinjau, mematikan penegakan eskalasi). Catat tertangkap/lolos per mutan, lalu kembalikan perubahan.

## 3. Yang harus dinilai
1. **Bagian A** (A1–A10), **bagian B** (B1–B8), dan **bagian C Gate 4** (CCP 4.1–4.7). Untuk setiap baris: hasil (✅/❌/⏳/🟡/N/A), bukti spesifik (berkas:baris, output test), dan alasan.
   - CCP hanya boleh disebut **"Terbukti nyata"** bila skenario pembentuknya berbukti nyata di repository.
   - Selain itu pakai **"Terbukti nyata sebagian"** (dengan rincian), **"Terbukti simulasi"**, atau **"belum dapat diuji"**.
   - Bukti nyata 8 Des dibuat sebelum D-48 dan sebelum perbaikan G4I. Nilai apakah bukti itu masih mewakili perilaku sekarang.
2. **Tabel status G4I-01…G4I-22.** Satu baris per temuan:
   - status baru: **Tertutup (kode + tes, simulasi)** / **Tertutup sebagian** / **Terbuka** / **Di luar lingkup (sebutkan keputusan)**;
   - bukti (PR, berkas, test, reproduksi Anda);
   - apa yang masih butuh uji nyata.

   Temuan yang menunggu keputusan pemilik (**G4I-08** lead nyasar, **G4I-09** kategori keluhan Hotline, **G4I-19** flyer, **G4I-20** brief TOT) dicatat **Terbuka — menunggu keputusan pemilik**, bukan ditutup.
3. **Pencarian aktif (bagian G butir 5)**, terutama pada kode baru sejak 24 Des:
   - izin yang hanya ada di UI;
   - jalur kirim otomatis tanpa pemeriksaan ulang status/kill switch tepat sebelum kirim;
   - history/echo/duplikat yang memicu otomatisasi;
   - retry pada hasil tidak pasti;
   - rahasia/data pelanggan di repo/log;
   - perubahan kontrak §6 tanpa ADR;
   - test yang dihapus/di-skip/dilemahkan, termasuk memeriksa setiap **asersi lama yang diubah** di PR #85–#96 beserta alasannya;
   - klaim "terhubung/lulus/aktif/sungguhan" tanpa bukti, termasuk label status AI di inbox (PR #95);
   - asumsi D-xx yang dilaporkan seolah keputusan final.
4. **Temuan baru** (kalau ada): ID **G4R-nn**, prioritas kritis/tinggi/sedang/rendah, bukti, langkah reproduksi.
5. **Kesesuaian dengan D-50:** apakah syarat butir (2) (uji keselamatan nyata sebelum follow-up Tahap 6 menyala) dan butir (3) (uji logika AI sebelum GO) masih tercatat dan belum dianggap terpenuhi tanpa bukti.

## 4. Keluaran
- Tulis hasil ke berkas **baru** `docs/gates/audit-gate-4-ulang-<YYYY-MM-DD>.md` memakai formulir **bagian F**. **Kosongkan bagian keputusan** untuk diisi pemilik.
- Tambahkan satu baris rujukan di kepala `docs/gates/gate-4.md` ke berkas audit baru. **Jangan mengubah** isi audit atau keputusan yang sudah ada.
- **Rekomendasi:** LANJUT / LANJUT TERBATAS / TAHAN, berbasis bukti, beserta syarat. Anda boleh berbeda dengan keputusan pemilik 24 Des; tulis alasannya.
- Ajukan sebagai **satu PR dokumen** dari `main` terbaru. **Jangan merge sendiri**; merge hanya atas keputusan pemilik.

## 5. Larangan
- Jangan mengubah kode aplikasi, test, atau konfigurasi. Mutan dijalankan lalu **dikembalikan**, tidak di-commit.
- Jangan menyentuh data staging, Meta, atau provider AI. Jangan mengirim pesan WhatsApp.
- **Admisi …196319, Hotline …246319, dan Halo AI tidak disentuh.**
- Jangan menyentuh set uji v0.5, kunci, lembar, atau adendum, dan jangan melihat kunci jawaban (D-33).
- Jangan mengarang hasil, persentase kesiapan, nama penguji, atau persetujuan. Jangan menulis "lulus/terbukti nyata" tanpa bukti.
- Nomor maksimal 4 digit terakhir. Tanpa rahasia dan tanpa data pelanggan asli.
