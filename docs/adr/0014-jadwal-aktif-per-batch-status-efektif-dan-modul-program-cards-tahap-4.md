# ADR-0014 — Tahap 4 (Opsi B): JADWAL AKTIF per batch, status efektif, dan modul `program-cards`

- **Status:** Diusulkan · menunggu audit independen dan persetujuan pemilik
- **Tahap:** 4 (perintah developer Opsi B, Minggu 1 butir 2) · migrasi **0009** · **tidak mengubah** kontrak inti #1–#7 (AGENTS.md §6)
- **Menutup:** temuan **G4-A01** (Tinggi) dan **J8-05**; menerapkan **D-25** dan **D-27** (keduanya Diputuskan pemilik)
- **Penomoran:** ADR 0012–0013 dan kode galat TE015–TE018 dicadangkan untuk branch Tahap 5 (belum di-merge). Migrasi 0009 pada branch ini bentrok dengan migrasi 0009–0010 branch Tahap 5; **yang di-merge belakangan harus dinomori ulang** (maju saja, tanpa mengubah isi).

## Konteks
Migrasi 0007 menyimpan satu `registration_close_at` dan satu `price_text` per **versi kartu**. D-25 menetapkan tabel **JADWAL AKTIF per batch** sebagai satu-satunya sumber tanggal, cut-off, harga, DP, dan tautan; tabel mengalahkan kartu; status efektif **dihitung sistem**. Template pemilik (`docs/tahap-4/data-j0-08/template-jadwal-aktif.csv`, 29 Nov) memuat 18 kolom, termasuk Skema, Kota, dan Kode batch (CHEF: banyak kota × skema per batch; TOT: satu KODE per jenjang).

## Keputusan

### 1. Tabel `program_batches` (aditif)
Satu baris = **KODE × Kode batch × Skema × Kota** (unik tanpa membedakan huruf besar/kecil). Kolom mengikuti template persis (`JADWAL_COLUMNS`; tes statis membandingkan judul kolom dengan salinan template). Sel tulisan pemilik (tanggal diklat, durasi, investasi, DP, kuota, dll.) disimpan **apa adanya sebagai teks** karena penjaga keluaran C01/C02 mencocokkan teks persis; kode tidak memformat ulang harga atau tanggal. Sel **`[ISI]`, kosong, atau "-"** menjadi **NULL**, tidak pernah nilai. Kolom terstruktur hanya yang diputuskan kode: `manual_status`, `cutoff_at` (`timestamptz`), `registration_url` (https, bukan halaman utama, tanpa kredensial — **CHECK di database**), `publish_status` (`draft`/`terbit`/`diarsipkan`), `is_sample`, `version`.
**Status efektif tidak disimpan.** `internal_note` tidak pernah dikirim ke model (`proyeksiUntukModel`). `flyer_ref` hanya referensi teks; pengiriman media flyer **Belum dibuat**.

### 2. `statusEfektif(batch, now)` (D-25, D-27)
Terbuka **hanya bila** status manual = Buka **dan** cut-off terisi **dan** cut-off **>** sekarang. Pembanding **strik**: pada detik tepat cut-off batch sudah tutup. Status manual hanya dapat **menutup** lebih awal. **Gagal-tertutup:** status tak dikenal, cut-off kosong/tidak sah, atau `now` tidak sah → tidak terbuka. Perbandingan antar-instan mutlak, jadi hasil tidak bergantung pada zona proses; zona Asia/Jakarta (WIB = UTC+7, tanpa DST) ditegakkan pada **penguraian** cut-off (`parseCutoffWib`: wajib "WIB", wajib ada jam, hanya `YYYY-MM-DD`; D/M vs M/D yang ambigu ditolak, tidak ditebak) dan pada tampilan.
`bolehDitawarkan` = terbit + terbuka; baris CONTOH hanya bila `allowSample` (parameter wajib, tanpa nilai bawaan). `ketersediaanJadwal`: program **SESUAI PERMINTAAN** (mis. HACCP dapur) → `tidak_berlaku`, **tidak pernah** WAITLIST karena jadwal kosong; program TERJADWAL tanpa baris yang boleh ditawarkan → `waitlist`. `kodeSama` mencocokkan KODE **persis** (HACCP ≠ PHACCP, KPK ≠ KPW, TOTL3 ≠ TOTL4).

### 3. KODE jadwal bukan selalu kode kartu
Satu kartu TOT melayani KODE TOTL3–TOTL6. Karena itu `program_batches` **tidak** memakai foreign key ke `program_cards`; `kode` adalah teks identitas pada jadwal. Pemetaan kartu ↔ kode dibuat pada butir 3 (impor/UI). Konsekuensi: pada butir ini belum ada pemeriksaan "KODE jadwal punya kartu".

### 4. Penjaga di database (TE020–TE022)
Setiap UPDATE wajib menaikkan `version` tepat 1 (**TE020**) · KODE tidak dapat diubah (**TE021**) · hanya baris `draft` yang dapat dihapus; baris terbit/diarsipkan adalah riwayat (**TE022**). Hanya tabel baru yang dibuat; tidak ada perubahan pada tabel lama (dijaga tes). Hak runtime tidak berubah (`db/grants.sql` memberi hak pada semua tabel).

### 5. Modul `program-cards` dan batasnya
Antarmuka: `src/modules/program-cards/index.ts`. Modul **hanya** mengimpor `@/db/*` dan `drizzle-orm` (dijaga tes statis): tidak ada jalur kirim, outbox, otomatisasi, Meta, inbox, atau provider AI. Pada butir ini seluruh fungsinya **belum dipanggil dari jalur mana pun** (tidak ada route, UI, atau job): tidak ada permukaan baru bagi pengguna, sehingga feature flag `ai_agents` (default mati) tidak diperlukan untuk butir ini; flag wajib dipakai begitu butir 3 menambahkan route/UI.

### 6. Pelonggaran tes statis (sempit; tidak ada tes dihapus atau di-skip)
`tests/unit/architecture.test.ts`, `tests/unit/tahap2-units.test.ts`, dan `tests/unit/tahap4-struktur-units.test.ts` melarang modul `program-cards` sampai gate-nya. Larangan itu dilepas **hanya untuk `program-cards`**; larangan `ai-agents`, `knowledge`, `pipelines`, `follow-up`, `labels`, `templates` **tetap penuh**. `tests/integration/tahap2-migration-retention.test.ts`: daftar jurnal ditambah `0009_tahap4_program_batches`, dan hitungan migrasi terapan mengikuti jurnal (bukan angka tetap 9).

## Keputusan pemilik dan asumsi tersisa
- **DIPUTUSKAN (pemilik, 29 Nov 2026: "oke setuju"; dicatat pada D-27):** cut-off "23.59 WIB" berarti batch **tutup pada 23:59:00**, bukan 23:59:59 (pembanding strik). Pemilik yang ingin sampai akhir menit mengisi `23:59:59`. Dampak: tidak pernah menawarkan batch yang sudah lewat; paling buruk menutup 59 detik lebih awal.
- **ASUMSI:** `publish_status` per baris (draft → terbit) adalah mekanisme "draft → terbit" untuk JADWAL AKTIF. Siapa yang menerbitkan dan perilaku saat baris terbit diubah **sudah diputuskan pemilik 29 Nov 2026** (D-34, D-35; lihat ADR-0015); struktur per-baris itu sendiri tetap ASUMSI.
- **ASUMSI:** sel disimpan sebagai teks pemilik; struktur tanggal mulai/selesai terpisah (fase-0 §14) tidak dibuat karena keabsahan ditentukan cut-off (D-27), bukan tanggal mulai.

## Konsekuensi
Jalur AI dapat meminta "baris mana yang boleh ditawarkan untuk KODE ini" dengan satu definisi di kode. **Belum dibuat:** penulisan data (impor CSV, UI, penerbitan — butir 3), pemetaan kartu ↔ KODE, penjaga keluaran C01/C02 yang memakai fungsi ini (Minggu 3), media flyer. **Belum dapat diuji:** perilaku dengan data jadwal nyata pemilik (J0-08 belum diterima).
