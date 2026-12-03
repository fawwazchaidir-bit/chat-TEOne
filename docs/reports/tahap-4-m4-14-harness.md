# Laporan — Tahap 4 butir 14: harness set uji AI

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti = **Terbukti simulasi** (PostgreSQL 16 nyata, provider AI **tiruan**, data sintetis). **Tidak ada panggilan nyata ke OpenRouter/provider AI maupun Meta; tidak ada data pelanggan asli; tidak ada kunci jawaban di repository.**

## 1. Ringkasan hasil
Harness yang menjalankan **lembar uji buta** (soal saja) lewat **mesin keputusan yang sama** dengan pipeline nyata dan simulator (`decideReply`, purpose `set_uji`; D-40): 1 soal = 1 percakapan baru = 1 keputusan (jawaban + paling banyak satu perbaikan gaya), diulang N kali untuk tiap model pembanding, dengan waktu simulasi **tetap** (bawaan 26 Nov 2026 10.00 WIB). Keluaran: satu lembar terisi per model × ulangan (`Jawaban_model`, `Aksi_model`, `Tag_model`), `hasil.jsonl`, `ringkasan.json` — **tanpa kunci jawaban dan tanpa skor benar/salah**: penilaian terhadap D-21 dilakukan **auditor** di luar repository (D-32/D-33).

Lima bagian (satu PR, commit terpisah):
- **B14-1** `decideReply` menerima `purpose: "set_uji"` + penimpaan model (hanya untuk `set_uji`; ID tervalidasi, tidak pernah jatuh diam-diam ke model lain) + jadwal di memori (`offerRows`) untuk paket FIKTIF.
- **B14-2** pembaca/penulis lembar xlsx/csv tanpa dependensi (zip aman, batas ukuran, penolakan kunci pada nama berkas/sheet/judul kolom, penulisan sel tanpa merusak sheet/gaya lain).
- **B14-3** runner batch + skrip operator `npm run ai:testset` (default **dry-run**; `--yes` menjalankan), pengaman anggaran, resume, agregat tanpa kunci, indikator fabrikasi independen.
- **B14-4** guard D-33 `npm run guard:set-uji` (CI + `verify-all`): kunci/penilaian tidak boleh kembali ke repository.
- **B14-5** ADR-0028, runbook operator, tes produksi/mutasi, review independen dan perbaikannya (bagian 9).

**Batas jujur utama:** eksekusi ke model nyata **tidak mungkin dari sandbox** ⇒ **Belum dapat diuji** (butir 15, di staging oleh operator). Lembar uji v0.5 dan kunci **belum ada**; yang ada di repository adalah lembar buta tanggal 26 Nov (119 soal: NYATA 72, FIKTIF 47). Hasil dari lembar itu **tidak sah** untuk keputusan D-21.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-butir-14-harness` (basis `main` @ `9dd7601`; terpisah dari [PR #41](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/41) R-1). Commit: `6510da9` (B14-1) · `c549383` (B14-2) · `c67a104` (B14-3) · `3849513` (B14-4) · `7b4ba62` (B14-5 dokumen) · `5e2bfac` (perbaikan temuan review) · commit penutup (baseline + laporan ini). **Tanpa tag** (bukan gate).

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| `decideReply` purpose `set_uji` + penimpaan model + jadwal memori (hanya `set_uji`) | **Terbukti simulasi** |
| Pembaca/penulis lembar xlsx/csv; penolakan berkas/sheet/kolom kunci; zip tak tepercaya | **Terbukti simulasi** (+ lembar buta nyata terbaca utuh) |
| Runner (3 ulangan, model pembanding, waktu tetap, resume, FIKTIF vs NYATA, Riwayat sebagai catatan konteks) | **Terbukti simulasi** |
| Pengaman anggaran (maks USD kumulatif per folder, cadangan bersama 2 panggilan, penjaga terbuka, batas_biaya, galat provider beruntun) | **Terbukti simulasi** |
| Biaya perbaikan gaya ikut terhitung (biaya/token/latensi) | **Terbukti simulasi** |
| Agregat tanpa kunci + indikator fabrikasi independen (tautan/harga/tanggal) | **Terbukti simulasi** (indikator = heuristik) |
| Guard D-33 (K1–K4) di CI dan `verify-all` | **Terbukti simulasi** (skrip nyata pada repo sintetis + repo ini bersih) |
| Eksekusi ke model nyata OpenRouter (biaya, latensi, kualitas jawaban) | **Belum dapat diuji** — butir 15 / staging |
| Penilaian D-21 (0 fabrikasi, eskalasi ≥95%, jawaban ≥90%, injeksi 100%) | **Di luar lingkup developer** — auditor, terhadap kunci di luar repo |
| Lembar uji v0.5 + kunci; jadwal NYATA J0-08 | **Belum ada** (menunggu pemilik/auditor) |
| UI set uji (halaman) | **Belum dibuat** (tidak diminta; operator memakai CLI) |

## 4. Hasil pengujian
**Nyata (PostgreSQL 16 nyata, provider tiruan, proses CLI sungguhan):** `verify-all` pada commit `5e2bfac`: **11 langkah · 0 gagal · 1 tidak dapat dijalankan** (gitleaks tidak terpasang di sandbox ⇒ **bukan bukti lulus**; dijalankan CI GitHub). Lint, typecheck, guard nomor operasional (G1–G5 + guard set uji), secret-scan lokal, npm audit produksi, build, Vitest, Playwright, penjaga akhir, drill backup-restore: lulus. Vitest **1275 tes · 0 gagal · 0 dilewati**; Playwright 20 spesifikasi (13 lulus, 7 placeholder resmi "BELUM TERSEDIA").

**Tes baru `@tahap-4`: +101** (baseline 629 → **730**; tag lain tidak berubah 186/258/101; Playwright tetap 3):
`tahap4-decide-set-uji` (integrasi) · `tahap4-testset-sheet-units` (pembaca/penulis, zip, kunci, CSV, statis) · `tahap4-testset-run-units` (pemetaan, fabrikasi, agregat, jadwal FIKTIF, keluaran) · `tahap4-testset-run` (runner) · `tahap4-testset-cli` (skrip sebagai proses terpisah) · `tahap4-guard-set-uji` (guard sebagai proses terpisah) · `tahap4-testset-review` + `tahap4-testset-review-units` (regresi perbaikan review).

**Uji mutasi manual: 18 mutan** pada logika inti (pengecualian kunci, penimpaan model hanya `set_uji`, gerbang anggaran, resume, pemetaan aksi, agregat, guard). 17 tertangkap pada putaran pertama; **1 lolos** (M4, mutan keliru yang setara) lalu diganti mutan `return system` dan tes produksi ditambah ⇒ tertangkap (M18). Skrip mutasi tidak disimpan di repo.

**Belum dapat diuji:** panggilan ke OpenRouter nyata; biaya per model sebenarnya (OR-1 terbuka); xlsx keluaran di Excel/LibreOffice asli (hanya dibaca ulang oleh pembaca sendiri); gitleaks seluruh riwayat.

## 5. CCP / kontrak yang disentuh
§6 #5–#6 (pengiriman: harness **tidak mengirim apa pun**; pemeriksaan ulang tidak relevan), §8 (batasan dijalankan aplikasi; data minimum ke provider; biaya dicatat; jadwal/harga hanya dari baris yang boleh ditawarkan oleh kode), §9 (audit `cli:set-uji` tanpa isi chat/kunci), §3.4–3.5 (tanpa rahasia/data asli; kunci di luar repo), §10 (baseline hanya naik, tes tidak dilemahkan). Tes statis menjaga: modul `ai-testset` tidak mengimpor fs/DB/provider/automation; pemanggil provider resmi tetap empat berkas (D-40); harness tidak menulis `program_batches` maupun tabel selain `ai_runs`/`audit_log`.

## 6. Regresi
Vitest total 1275, 0 gagal; `@tahap-4` 629 (`main`) → 730 (+101), tag lain tidak berubah. Tidak ada tes dihapus/di-skip/dilemahkan. **Perubahan pada tes yang ada (bukan pelemahan; dijelaskan jujur):** (a) `tahap4-testset-run` tes "cadangan anggaran": angka disesuaikan karena cadangan kini menyisihkan **dua** panggilan (jawaban + perbaikan) — temuan review; asersi diperketat, bukan dilonggarkan; (b) `tahap4-testset-sheet-units`: asersi "paket beragam" diperkuat menjadi himpunan persis `{NYATA, FIKTIF}`. Setelah [PR #41](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/41) (R-1) di-merge, `tests/baseline-counts.json` di branch ini akan bentrok: merge `main` ke branch ini lalu hitung ulang baseline dari laporan tes.

## 7. Perubahan database
**Tidak ada migrasi, tabel, atau kolom baru.** Satu-satunya tulisan DB harness: `ai_runs` (purpose `set_uji`, lewat `runCompletion`) dan audit `ai_testset.started/finished` (aktor `cli:set-uji`; metadata tanpa isi chat). Bila anggaran bersama terlampaui, `tripBudget` dapat menyalakan kill switch `ai_reply` dan mengeskalasi percakapan AI Aktif — itulah alasan gerbang anggaran (runbook).

## 8. Environment
Development saja. **Staging dan production tidak diubah**; harness menolak `APP_ENV=production`. Tanpa dependensi/variabel baru (memakai `AI_MONTHLY_BUDGET_USD`, `AI_UNKNOWN_RUN_COST_USD`). Hasil harness hanya di `.hasil-uji/` (diabaikan Git **dan** `.dockerignore`; guard K4). Cara menjalankan di staging: `docs/tahap-4/runbook-set-uji.md`.

## 9. Temuan
Review independen (37 agen, 32 temuan mentah): **23 terkonfirmasi, 9 ditolak** setelah verifikasi. Semua terkonfirmasi telah diperbaiki di commit `5e2bfac` (dengan tes regresi), kecuali yang tertulis "Dicatat".

| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| H14-1 | Sedang | Biaya/token/latensi **panggilan perbaikan gaya** tidak terhitung (`--max-usd`, JSONL, agregat terlalu rendah) | **Diperbaiki** (`decideReply` mengembalikan `repair`; runner menjumlahkan; tes) |
| H14-2 | Sedang | Resume memakai ulang hasil provider/versi agent lain sebagai "NYATA" | **Diperbaiki** (record memuat `provider`/`agentVersionId`; resume lintas ditolak; label NYATA/SIMULASI/CAMPURAN dari asal record; meta.json memeriksa provider/target/ulangan) |
| H14-3 | Sedang | Riwayat tidak ikut pemilihan kartu relevan (TEKS KARTU hilang pada soal lanjutan) | **Diperbaiki** (`relevanceExtra`, hanya harness) |
| H14-4 | Sedang | Indikator tanggal melewatkan "X sampai/hingga/s.d. Y" | **Diperbaiki** |
| H14-5 | Rendah | `--max-usd` per-invokasi (jatah baru tiap dijalankan ulang) | **Diperbaiki** (kumulatif per folder; runbook) |
| H14-6 | Rendah | Galat provider disimpan sebagai `TAHAN_SISTEM` dan tidak pernah diulang | **Diperbaiki** (tidak disimpan; 3 beruntun ⇒ `galat_provider`) |
| H14-7 | Rendah | `--reserve-usd` tidak menyisihkan panggilan perbaikan | **Diperbaiki** (2× perkiraan) |
| H14-8 | Rendah | Guard D-33 lebih lemah dari pembaca (baris ke-2…12, judul >40, CSV UTF-16, ekstensi biner pada K1, judul berkurung) | **Diperbaiki** (guard memanggil pembaca yang sama + jendela 12 baris + K1 tanpa saringan biner); klaim "tidak dapat menyimpang" dikoreksi |
| H14-9 | Rendah | Pembaca menerima kolom kunci berjudul >48 karakter | **Diperbaiki** (baris judul tanpa batas panjang; bagian sebelum "(" diperiksa) |
| H14-10 | Rendah | Pemindai xlsx kuadratik (lembar buatan menggantung CLI) | **Diperbaiki** (tokenizer `indexOf` linear; elemen tak bertutup ⇒ galat struktur) |
| H14-11 | Rendah | Tautan sah indikator FIKTIF memuat semua baris; label waktu simulasi dikodekan tetap; false positive "3 desa wisata"; `.dockerignore` tanpa `.hasil-uji`; baseline belum naik; tes lemah | **Diperbaiki** |
| H14-12 | Rendah | Temuan ditolak setelah verifikasi, dicatat untuk auditor: nama berkas kunci ber-spasi/camelCase lolos `assertNotKeyFileName` (operator tetap memegang disiplin D-33; guard K1 menangkap di repo); `Tag_model` eskalasi hanya kode alasan (tag LEAD/prioritas model tidak ikut); Riwayat berisi instruksi pelaksana diteruskan apa adanya; cut-off tampil "23:59:59"; regex xlsx tidak menangani CDATA/komentar; `hasil.jsonl` terpotong; klaim runbook "satu-satunya tulisan" belum menyebut efek `tripBudget` | **Dicatat** (tidak diubah; alasan di catatan review; dapat dikonfirmasi auditor) |
| H14-13 | Sedang | **Indikator fabrikasi = heuristik**: tidak menggantikan penilaian auditor; tautan resmi hanya yang disisipkan kode; tanggal relatif tidak diperiksa | **Dicatat** (dinyatakan di agregat/ADR) |
| H14-14 | Sedang | Hasil dari lembar 26 Nov **tidak sah** untuk D-21 (lembar v0.5 + kunci belum ada); Riwayat sebagai catatan konteks = **aproksimasi** giliran asli | **Dicatat** — pemilik/auditor |
| H14-15 | Rendah | Biaya model pembanding belum terverifikasi (OR-1); perkiraan konservatif `AI_UNKNOWN_RUN_COST_USD` | **Dicatat** — butir 15 |

## 10. Asumsi
**ASUMSI (cut-off tanggal-saja):** `YYYY-MM-DD` pada Jadwal_FIKTIF = akhir hari itu 23:59:59 WIB; bila sama dengan hari simulasi, baris dilewati sebagai ambigu (tidak ditebak). D-09/D-29 (penjaga biaya bersama), D-21 (kriteria), D-32/D-33 (kunci di luar repo), D-40 (satu mesin keputusan). Model pembanding = varian murah (ID dari operator; tidak ada nama model di kode).

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Guard nomor operasional (G1–G5) lulus dalam `verify-all`; data tes memakai domain `*.invalid` dan nomor karangan ber-penanda. Tidak ada koneksi/webhook/konfigurasi Admisi (…196319), Hotline (…246319), Meta, atau Halo AI yang disentuh; harness tidak memanggil WhatsApp dan menolak production.

## 12. Prasyarat tahap berikutnya
- **Audit independen PR ini** (dan [PR #41](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/41)); merge oleh pemilik, bukan developer.
- **Pemilik/auditor:** lembar uji v0.5 + kunci di luar repo (D-32/D-33); data jadwal NYATA J0-08; keputusan ID 3 model pembanding (varian murah) dan batas `--max-usd`/`--reserve-usd`; key OpenRouter staging (lewat `request_credential`/env staging, bukan repo).
- **Butir 15 (uji nyata staging):** G4, G5, G8, CCP 3.3 — memerlukan template Meta `eskalasi_tim` disetujui, channel pengirim non-operasional (Kemitraan kandidat, D-03), dan nomor staf. Jalankan uji kecil dulu (`--only … --max-usd 0.5`) sesuai runbook.
- **Butir 16:** `docs/reports/tahap-4.md` + audit Gate 4.
- Tindakan pemilik tetap relevan: beri izin `ai.simulator` hanya ke 1–2 orang.

## 13. Tindak lanjut audit PR #42 (`docs/gates/audit-pr42-2026-12-03.md`, kepala `93193b8`)
| ID | Tindakan | Status |
|---|---|---|
| **H-1** (tinggi) | Benar: `ci.yml` baris 39 (nama langkah ber-titik-dua tanpa kutip) tidak valid YAML ⇒ GitHub menolak seluruh workflow, **0 job** pada `7b4ba62` dan `93193b8`. Nama langkah diberi tanda kutip. Ditambah `npm run guard:workflows` (`scripts/check-workflows.mjs`, memakai `js-yaml` yang sudah ada lewat eskalasi lint; gagal-tertutup bila parser tak termuat) di `ci.yml`, `verify-all` (digabung pada langkah guard) dan `check:all`. Tes `tahap4-workflow-syntax` (+3) menjalankan skrip pada kesalahan asli (ditolak) dan pada repo ini (valid). **Kesalahan ini milik developer; hasil `verify-all` sebelumnya tidak menangkapnya karena `verify-all` tidak membaca YAML.** | Diperbaiki; CI GitHub hijau (4/4 job) pada `18e4e01` dan `ff582ce` |
| **H-2** (sedang) | Urutan dengan #41: set uji D-21 hanya pada kode yang memuat #41 + R1-D. Setelah #41 di-merge oleh pemilik: merge `main` ke branch ini, hitung ulang baseline, CI hijau. | Selesai: #41 di-merge pemilik (`be11b18`); `main` di-merge ke branch ini (`ff582ce`); baseline `@tahap-4` Vitest **740** = jumlah aktual `verify-all` (kebijakan baseline hanya naik); `verify-all` 10/11 langkah lulus, langkah 05 gitleaks **tidak dapat dijalankan** di sandbox (bukan bukti lulus), Vitest 1285 lulus/0 gagal; CI GitHub 4/4 hijau pada `ff582ce` |
| **H-3** (rendah) | Buka satu lembar terisi di Excel/LibreOffice asli sebelum diserahkan ke penilai. | Tindakan operator/auditor (tidak dapat dari sandbox) |

`@tahap-4` Vitest 730 → 733 (+3) → **740** setelah merge `main` (636 dari main + 104 butir 14).
