# Instruksi kerja developer — urutan pekerjaan setelah Gate 5 (24 Des 2026)

> Perintah pemilik untuk developer (disusun auditor, 24 Des 2026). Kerjakan **berurutan per paket**; tiap butir = **satu PR terpisah** dari `main` terbaru.

---

Kamu developer TE One. Patuhi `AGENTS.md` sepenuhnya.

## Keadaan sekarang (fakta di `main`)
- **Gate 4: LANJUT TERBATAS** (`docs/gates/gate-4.md`, D-50, D-52).
  - Audit sesi terpisah (`docs/gates/audit-gate-4-sesi-terpisah-2026-12-24.md`) merekomendasikan TAHAN.
  - Temuan **G4I-01…G4I-22 masih terbuka**, termasuk 4 temuan tinggi.
- **Gate 5: LANJUT TERBATAS** (`docs/gates/gate-5.md`).
  - Kode Tahap 5 sudah di `main` (PR #79). Flag `labels_pipelines` **tetap mati**.
  - D-11 dan D-17 berstatus ASUMSI yang pemakaiannya disetujui pemilik. T5-O02 diterima sebagai batas yang diketahui (D-53).
- **Keputusan terbaru:** D-51 (pesan non-teks) dan D-53.
- Tag `tahap-4-diterima-terbatas` / `tahap-5-diterima-terbatas` dan backup titik-kembali **belum dibuat**. Itu tugas operator, bukan developer.

## Aturan umum untuk semua paket
- Satu butir = satu PR dari `main` terbaru. Jangan merge sendiri, jangan force push, jangan rebase branch orang lain.
- PR yang di-merge belakangan menyesuaikan baseline test, nomor migrasi, dan nomor ADR.
- Reproduksi dari audit **wajib menjadi test regresi permanen** (`@tahap-4` / `@tahap-5`). Tes lama tidak dihapus, di-skip, atau dilemahkan.
- Kontrak §6 hanya berubah lewat ADR + regresi penuh. Migrasi expand-only, diuji pada DB kosong dan snapshot.
- Fitur baru di balik flag yang default mati.
- **Jangan menjalankan uji nyata** dan jangan menyentuh data staging. Uji nyata dikerjakan pemilik/operator.
- Provider/model AI dan batas biaya D-09 tidak diubah. Set uji v0.5, kunci, lembar, dan adendum tidak disentuh dan tidak dilihat (D-33).
- Data uji sintetis; nomor maksimal 4 digit terakhir. **Admisi …196319, Hotline …246319, dan Halo AI tidak disentuh.**
- Setiap PR: checklist §10, status per istilah §4 (lokal/CI = **Terbukti simulasi**), daftar asersi lama yang berubah, dan bagian "Perlu uji ulang nyata di staging (bukan oleh developer)".
- Jangan menulis "lulus", "terbukti nyata", atau persentase kesiapan tanpa bukti.

---

## PAKET 1 — Temuan TINGGI Gate 4 (wajib pertama)
Kerjakan **persis** sesuai [`docs/prompts/perintah-developer-g4i-01-04-2026-12-24.md`](perintah-developer-g4i-01-04-2026-12-24.md). Ringkasnya:

| PR | Isi |
|---|---|
| **1a** `tahap-4-g4i-01-02-pesan-tak-hilang` | **G4I-01:** pesan yang masuk saat AI menyusun jawaban tidak boleh hilang. Invariannya: setiap pesan pelanggan layak berakhir di tepat satu keadaan yang terbukti. **G4I-02:** pesan non-teks sesuai **D-51** (reaksi dan stiker diabaikan; lampiran → eskalasi `lampiran` oleh kode + pengantar resmi, tanpa memanggil model). Tambah skenario U27/U28 ke rencana uji kelompok keselamatan |
| **1b** `tahap-4-g4i-03-04-penjaga-fakta` | **G4I-03:** tanggal, persyaratan, dan lokasi divalidasi kode (pemeriksa tanggal satu sumber dengan harness set uji; persyaratan disisipkan kode dari Kartu Program). **G4I-04:** 0 tautan dalam bentuk apa pun di teks model; harga dalam bentuk apa pun dicocokkan; kata "gratis/diskon/promo" dilarang. Balasan nyata 8 Des wajib tetap lolos |

---

## PAKET 2 — Temuan SEDANG Gate 4 di jalur pengiriman otomatis (wajib sebelum Tahap 6 menyentuh pengiriman)
Ketiganya menyangkut jalur yang nanti juga dipakai follow-up Tahap 6, jadi harus beres lebih dulu.

**2a — G4I-06: Kartu Program yang diarsipkan saat model berjalan tetap mengirim harga/tautan** (`tahap-4-g4i-06-cek-kartu-saat-komit`)
- Di titik komit (pemeriksaan ulang sebelum kirim, kontrak #6), periksa ulang status Kartu Program yang dipakai jawaban, sama seperti pemeriksaan baris jadwal yang sudah ada.
- Kartu yang diarsipkan/nonaktif → jawaban ditahan → eskalasi atau ditandai "perlu ditinjau". Jelaskan pilihanmu di ADR.
- **Kriteria:** reproduksi auditor (arsipkan kartu saat model berjalan) → 0 harga/tautan terkirim. Kontrol: kartu aktif tetap terkirim.

**2b — G4I-07: pesan yang tidak terjawab karena kill switch, kirim ditolak Meta, atau hasil belum pasti tidak meninggalkan tanda** (`tahap-4-g4i-07-tanda-tinjau`)
- Job yang berakhir `dibatalkan kill_switch:*`, `gagal` (kategori apa pun), atau `belum_pasti` **wajib** menandai percakapan "perlu ditinjau" dengan alasan yang jelas, supaya terlihat di filter inbox.
- **Tidak ada retry otomatis** (kontrak #5: tidak ada retry buta). Setelah kill switch dilepas, pesan lama **tidak** diproses otomatis (kill switch tidak pernah "menyala kembali sendiri"); yang memutuskan adalah admin.
- **Kriteria:** reproduksi auditor untuk ketiga kasus → `review_flag` terisi + alasan. Status AI tidak berubah diam-diam. 0 pengiriman ulang.

**2c — G4I-05: permintaan manusia dan kebutuhan kelompok/lembaga hanya dieskalasi bila model memutuskannya** (`tahap-4-g4i-05-penanda-eskalasi`)
- Perluas pola penegakan kode dari U7-01 (`complaint-signals.ts`, ADR-0037) ke:
  - **`minta_manusia`:** misalnya "bicara dengan manusia/admin/CS/orang", "bukan bot", "sambungkan ke admin";
  - **`lead_b2b`:** kebutuhan kelompok/lembaga/in-house sesuai D-20 (ambang jumlah peserta mengikuti D-20; bila D-20 tidak menetapkan angka, tandai ASUMSI dan rujuk ke pemilik).
- Bila penanda kuat ada tetapi model memutuskan `jawab` (atau alasan lemah), kode mengeskalasi dengan alasan yang benar. Alasan asli model dicatat di audit tanpa isi chat.
- Penanda sengaja sempit, **dengan tes negatif** (misalnya "admin pendaftarannya buka jam berapa?", "pelatihan untuk 12 jam pelajaran").
- **Kriteria:** ketiga reproduksi auditor ("mau bicara dengan manusia, bukan bot", "mau komplain", "mau daftar 12 orang dari koperasi") → eskalasi dengan alasan yang benar. Tes negatif tetap jawaban biasa.

---

## PAKET 3 — Kerapian dan bukti (sebelum Gate 6)
Butir kecil; boleh digabung dua-dua bila tidak saling bergantung.

| PR | Isi |
|---|---|
| **3a** G4I-11 | Ganti placeholder `test.fixme` Golden **G4** dan bagian AI dari **G5** di `tests/e2e/golden-placeholders.spec.ts` dengan **E2E SIMULASI** sungguhan (server produksi + mock Meta + provider AI tiruan), seperti G6 di Tahap 5. Versi **nyata** tetap placeholder dan diberi label jujur |
| **3b** G4I-22 + G4I-12 | Perbarui status ADR-0023…ADR-0028 sesuai kenyataan (kode sudah di `main`, audit 24 Des sudah ada). Perbarui `docs/reports/tahap-4.md` (riwayat pembaruan): status G4I-01…07 sesudah paket 1–2, keputusan D-51/D-52/D-53, dan Gate 4 LANJUT TERBATAS |
| **3c** G5-06 | Di UI peran, izin Tahap 5 ditandai "fitur belum menyala" selama `labels_pipelines` mati (server tetap menolak; tidak ada perubahan izin) |
| **3d** G5-07 | Simpan definisi 20 mutan Tahap 5 (+ M05a) dan skrip penjalannya di repository (misalnya `scripts/mutasi/`). Skrip mengubah `src/` sementara, menjalankan test terkait, mencatat tertangkap/lolos, lalu mengembalikan perubahan. Skrip **tidak** dijalankan di CI bila terlalu lama; cukup dapat diulang auditor |

**Belum dikerjakan tanpa keputusan pemilik** (catat saja di laporan bila tersentuh):
- **G4I-08:** deteksi otomatis lead nyasar (D-22).
- **G4I-09:** kategori keluhan Hotline sebagai data (D-23).
- **G4I-19:** pengiriman flyer.
- **G4I-20:** template brief TOT.

Pemilik akan menentukan apakah fitur-fitur ini wajib sebelum UAT.

---

## PAKET 4 — Tahap 6 (template & follow-up): JANGAN DIMULAI DULU
Tahap 6 baru boleh dimulai bila **semua** syarat ini terpenuhi:
1. Paket 1 dan Paket 2 sudah di-merge ke `main`.
2. Prompt tahap **`docs/prompts/tahap-6.md` sudah ada** (saat ini **belum ada**). Lingkup Tahap 6 ditetapkan di sana, bukan ditebak developer.
3. Keputusan follow-up yang masih **Terbuka** (D-06 waktu FU-2, D-07 jarak FU-1→FU-2, D-08 skenario 72 jam) dipakai sebagai ASUMSI sesuai usulan default dan ditandai `ASUMSI (D-xx)`. Ingat **D-31**: go-live **tanpa follow-up**, jadi seluruh fitur Tahap 6 di balik flag yang default mati.

Selain itu, **D-50 butir (2)** berlaku: uji keselamatan nyata (U11, U12, U12c, U13, U18, ditambah U27/U28 dari paket 1) wajib selesai **sebelum fitur follow-up dinyalakan di staging**. Membangun kodenya boleh lebih dulu, menyalakannya tidak.

---

## Laporan setelah tiap paket
- Sesudah Paket 1 dan 2 di-merge, beri tahu pemilik. Audit ulang Gate 4 dijalankan **di sesi terpisah** yang belum pernah membangun atau mencatat keputusan apa pun untuk proyek ini.
- Laporan tahap (`tahap-4.md`, `tahap-5.md`) diperbarui di bagian riwayat pembaruan, bukan ditulis ulang.
