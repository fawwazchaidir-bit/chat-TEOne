# Laporan Tahap 5 — Label, pipeline, dan laporan dasar

> Format AGENTS.md §12. **Bukan keputusan gate; tidak ada tag penerimaan.** Semua bukti berstatus **Terbukti simulasi** (database nyata + browser nyata + webhook bertanda tangan; Meta diganti mock). **Tidak ada uji nyata** (Meta asli/nomor uji) — **Belum dapat diuji**.

## 0. Pembaruan 24 Desember 2026 — penyesuaian dengan `main`
Bagian 1–12 di bawah ditulis 29 Nov 2026 pada dasar `1d63982`. Bila berbeda, **bagian ini yang berlaku**.

- **Gate masuk:** Gate 3 (3 Des) dan Gate 4 (24 Des, D-50/D-52) tercatat LANJUT TERBATAS. Temuan T5-O01 tertutup. Pembekuan D-32 dicabut oleh D-50(4).
- **Branch:** `claude/beautiful-dijkstra-fykd70`, dari `main` `4a6e2de` (sesudah PR #75) digabung dengan `tahap-5-label-pipeline-laporan` `140a6f9`.
- **Flag `labels_pipelines` tetap mati.** Staging tidak diubah. Belum ada tag dan belum ada audit.

| Yang disesuaikan | Keterangan |
|---|---|
| Migrasi | `0009`/`0010` Tahap 5 menjadi `0020_tahap5_label_pipeline_laporan` dan `0021_tahap5_penjaga_integritas`; isi SQL sama. Diuji pada database kosong dan snapshot 0000–0019 |
| Inbox | Chip, filter, dan panel label/pipeline dipasang pada inbox `main` (sematan, cari pesan, tampilan ADR-0031) |
| Menu | Flag mati: tetap "Belum tersedia". Flag menyala: tautan hanya untuk yang berizin |
| Test lama | Empat penyesuaian, alasannya di ADR-0012 bagian "Tambahan 24 Desember 2026". Tidak ada test yang dihapus atau di-skip |

**Hasil pengujian lokal pada pohon gabungan (semuanya simulasi; Meta dan provider AI = mock)**

| Pemeriksaan | Hasil |
|---|---|
| Vitest | **1.702 lulus**, 0 gagal, 0 dilewati (dijalankan dalam 3 bagian, database terpisah) |
| Per tag | `@tahap-1` 196 · `@tahap-2` 258 · `@tahap-3` 137 · `@tahap-4` 1.035 (tidak ada yang turun) · `@tahap-5` 76 |
| E2E | **16 lulus**, termasuk G6 simulasi; 7 placeholder "BELUM TERSEDIA" dilewati |
| Lint, typecheck, build, guard, secret scan, konteks Docker | Lulus (guard lokal tanpa daftar hash; aturan hash hanya aktif di CI) |

**Uji mutasi 20 mutan (§4) tidak diulang** pada pohon gabungan.

**Catatan CI:** run pertama pada `0a76b00` **gagal** di satu test (`dashboard-module-status`). Keputusan Gate 4 sudah tercatat di `gate-4.md`, tetapi registri status di Beranda belum diperbarui; test penuh lokal saat itu dijalankan sebelum dokumen gate ditulis. Registri diperbarui (Gate 4 LANJUT TERBATAS tanpa tag, Tahap 5 berjalan, label/pipeline/laporan = Terbukti simulasi), lalu seluruh Vitest dan E2E diulang dengan hasil seperti tabel di atas.

**Yang masih terbuka**
- Uji nyata dengan nomor uji: **Belum dapat diuji**.
- D-11 dan D-17 masih ASUMSI. D-23 sudah Diputuskan (28 Nov); isinya sama dengan yang dipakai kode.
- Alasan eskalasi dan agent sudah ada sejak Tahap 4, tetapi rincian per alasan di laporan dan pilihan agent di UI aturan **Belum dibuat**.
- Kategori keluhan pipeline diisi manual. Belum tersambung dengan keluhan yang dieskalasi AI (G4I-09).
- Audit Gate 5 harus dijalankan di sesi lain. Sesi ini mengerjakan penyesuaiannya (AGENTS §2.6).

## 1. Ringkasan hasil
Tahap 5 selesai pada lingkup default prompt: **(A) label** manual dan otomatis berbasis kata/frasa (berversi, simulasi, hasil pemrosesan, proses ulang), **(B) pipeline** (tiga pipeline default D-11 [ASUMSI], status berkategori, tujuh kolom + Nilai/Alasan gagal/Sumber lead/Kategori keluhan, konflik edit, relasi chat, akses per channel tanpa kebocoran chat), dan **(C) laporan** (delapan kelompok metrik) + ekspor CSV teraudit. Seluruhnya di balik flag **`labels_pipelines` (default MATI)**.

Bukti ringkas: `verify-all` **11/11 lulus**; Vitest **627 tes, 0 gagal, 0 dilewati** (551 → 627; +76 `@tahap-5`); E2E **11 lulus** (sebelumnya 10; +1 Golden **G6** simulasi) dan 7 placeholder resmi "BELUM TERSEDIA"; **20 mutan tertangkap** (20/20); migrasi diuji pada database kosong dan snapshot data Tahap 1–4.

**Catatan gate masuk (jujur):** prompt mensyaratkan "Gate 3 diterima"; `docs/gates/gate-3.md` **tidak ada** (Gate 2 baru "LANJUT TERBATAS" per keputusan pemilik 26 Nov 2026, `docs/gates/gate-2.md`). Dikerjakan atas **instruksi eksplisit pemilik di sesi pengerjaan ("LANJUT KERJAKAN GATE 5 DULU")** dengan pengamanan di atas. Hasil ini **tidak** boleh dibaca sebagai penerimaan Tahap 3 atau Tahap 5.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-5-label-pipeline-laporan` (dari `main` `1d63982`, setelah PR #9 dan #10 ter-merge). Commit awal–akhir: `1d63982` (dasar, `main`) → `2e228ce` (seluruh kode + dokumen Tahap 5; satu commit). `verify-all` dijalankan pada dasar `1d63982` dengan perubahan Tahap 5 yang belum di-commit; commit `2e228ce` memuat isi yang sama ditambah koreksi dokumen (angka regresi, wording gate) setelah itu — **tidak ada perubahan kode** sesudah `verify-all`. Hasil CI: lihat bagian "Hasil CI" di bawah. **Tag yang diusulkan: tidak ada** (`tahap-5-diterima` hanya setelah keputusan gate tercatat di `docs/gates/gate-5.md`).

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Label: definisi, arsip, pemakaian, label di chat, riwayat, chip + filter di inbox | **Terbukti simulasi** |
| Aturan label otomatis kata/frasa: versi, aktivasi, simulasi, hasil, proses ulang, pemulihan worker | **Terbukti simulasi** |
| Pipeline: definisi (3 default ASUMSI D-11/D-23), data, filter/cari/urut/halaman, arsip, riwayat, relasi chat, konflik versi | **Terbukti simulasi** |
| Laporan (8 kelompok metrik) + ekspor CSV (`pipeline`, `percakapan`, `ringkasan`) teraudit | **Terbukti simulasi** (dicocokkan dengan hitungan manual) |
| Penjaga database (TE015–TE018, append-only, penutupan dihitung trigger, tanpa cascade) | **Terbukti** pada PostgreSQL nyata (tes integrasi; bukan Meta) |
| Kondisi label berbasis AI | **Belum dibuat** (di luar default prompt §1; menunggu Gate 4 + D-04) |
| Pemilihan agent pada aturan di **UI** | **Belum dibuat** ("Belum tersedia · Tahap 4"; API mendukung `agentId`) |
| Eskalasi per **alasan** pada laporan | **Belum tersedia** (alasan dicatat mulai Tahap 4) |
| Papan kanban (opsional §15) | **Belum dibuat** |
| Integrasi Training & Operations | **Di luar lingkup** (hanya ID stabil terdokumentasi) |
| Follow-up, backfill label lama, pembuatan data pipeline otomatis dari label | **Di luar lingkup** (§3 prompt; Tahap 6 / tidak dibuat) |
| Uji nyata dengan nomor uji (Meta asli) | **Belum dapat diuji** |

## 4. Hasil pengujian
**Simulasi (database nyata PostgreSQL; browser Chromium; Meta = mock):**
- `bash scripts/verify-all.sh` (dengan `gitleaks` di PATH dan `PW_CHROMIUM_PATH`): **11/11 LULUS** — lint · typecheck · guard nomor operasional · secret scan · gitleaks seluruh riwayat · npm audit · build · Vitest regresi+penjaga (207 dtk) · E2E Playwright · penjaga akhir dengan E2E · drill backup & restore nyata.
- Vitest: **627 tes lulus**, 0 gagal, 0 dilewati. Berkas baru: `tahap5-labels` (9), `tahap5-autolabel` (17), `tahap5-pipeline` (14), `tahap5-reports` (8), `tahap5-struktur` (8), `tahap5-migration` (2), `tahap5-units` (18) = **76 bertag `@tahap-5`**; jumlah tes `@tahap-1`–`@tahap-4` tidak berubah (lihat §6).
- E2E **G6 (SIMULASI)**: definisi → label → aturan → simulasi → pesan pelanggan → label terpasang di chat yang benar (**0 pesan terkirim ke mock Meta**) → pipeline dari chat → ubah status/PIC → **konflik dua admin terdeteksi** → buka chat dari pipeline → laporan + ekspor → audit.
- **Uji mutasi manual (20 mutan, semua tertangkap):** tanpa cek waktu aktivasi · memasang kembali label yang dihapus admin · abaikan AI Off · handler tanpa pemeriksaan history/echo · hasil tidak idempoten · aturan channel A berlaku di semua channel · tanpa periksa ulang agent · label ganda · konflik pipeline tidak diperiksa · visibilitas pipeline semua channel · chat terkait terbuka tanpa akses chat · laporan tanpa filter channel · ekspor tidak diaudit · CSV tanpa pelindung rumus · registri event kembali ke variabel modul · label chat tanpa izin `label.apply` · relasi chat lintas channel · kategori status berubah walau ada data · balasan gagal dihitung respons · percakapan history dihitung baru.
**Nyata:** tidak ada. **Belum dapat diuji:** uji nyata dengan nomor uji (peserta kirim pesan cocok aturan → label pada chat benar → pipeline dari chat → ubah status/PIC → buka chat → audit) pada Meta asli; aturan G4/G5 guard nomor operasional (hash nomor dan ID Meta) tidak aktif pada `verify-all` lokal karena secret hanya ada di CI — di CI aktif dan lulus (lihat bagian "Hasil CI"); kualitas pencocokan kata kunci pada pesan pelanggan sungguhan.

## 5. CCP Tahap 5 (GATE-CHECKLIST bagian C, Gate 5) — status: **terbukti simulasi, belum diaudit**
| CCP | Batas | Bukti (simulasi) |
|---|---|---|
| 5.1 Label tidak memicu pesan/AI/follow-up | 0 | `tahap5-autolabel`: snapshot pesan keluar/job/status AI/peristiwa AI **sebelum–sesudah** (AI Off + simulasi AI menyala; berkali-kali proses ulang) tidak berubah; `tahap5-units`: modul `labels` tidak mengimpor jalur kirim/AI/outbox/automation dan tidak menulis tabel pesan/job/AI (statis); E2E G6: 0 pengiriman ke mock |
| 5.2 Tanpa backfill; history/echo/pesan keluar tidak dievaluasi | 0 | `tahap5-autolabel`: history + echo + pesan keluar → 0 hasil pemrosesan, juga lewat event palsu; pesan sebelum aktivasi dilewati; fitur dinyalakan belakangan tidak mem-backfill; aturan nonaktif/job lama tidak menerapkan; label yang dihapus admin tidak dipasang kembali tetapi pesan baru tetap dievaluasi |
| 5.3 Label tidak tertukar antarchannel | 0 | `tahap5-labels`/`-autolabel`: kontak sama di dua channel; aturan khusus channel; **TE015** di database (insert/update/event) |
| 5.4 Konflik edit terdeteksi | 0 penimpaan diam-diam | `tahap5-pipeline`: 409 `VERSION_CONFLICT` + data terbaru + siapa yang mengubah; balapan sungguhan 5 putaran = tepat satu menang; **TE018**; E2E G6 (UI konflik) |
| 5.5 Relasi pipeline–chat utuh | 0 hilang | `tahap5-pipeline`: status/PIC/prioritas/tenggat/nilai/arsip/pulih tidak mengubah relasi; PATCH menolak bidang relasi; hanya `PUT /chat` eksplisit |
| 5.6 Laporan & ekspor mengikuti izin channel; ekspor teraudit | 0 kebocoran | `tahap5-reports`: admin per channel = pengelola yang menyaring; data tanpa channel/komplain Hotline tidak ikut; ekspor: irisan izin, audit sebelum data, tanpa isi chat/nama/nomor/deskripsi; tanpa `data.export` ⇒ 403 tanpa audit |
| 5.7 Angka laporan benar | cocok ≥ 3 metrik | `docs/tahap-5/lembar-pencocokan-metrik.md` — **semua 8 kelompok** dicocokkan dengan hitungan manual (tes gagal bila satu angka berbeda) |

Uji minimum prompt §25 — label manual, label otomatis (kedua kondisi D-17), pipeline, laporan, regresi: terpenuhi pada lingkup simulasi. **"Uji nyata dengan nomor uji": Belum dapat diuji.** Kondisi berbasis AI: tidak ada flag aktif ⇒ tidak diuji (Belum dibuat).

## 6. Regresi tahap-tahap sebelumnya (jumlah test sebelum → sesudah)
Vitest total **551 → 627** (hitungan aktual main pada `.test-results/tag-report.md` G2-B08/B09: 551; tambahan = 76 tes `@tahap-5`). `@tahap-1` 182 → 182 · `@tahap-2` 258 → 258 · `@tahap-3` 86 → 86 · `@tahap-4` 25 → 25 · **`@tahap-5` 0 → 76**. E2E: 17 spesifikasi/10 lulus → **18 spesifikasi/11 lulus** (+ G6 versi simulasi, `g6.spec.ts`); placeholder resmi "BELUM TERSEDIA" tetap 7 — entri G6 diubah menjadi versi **NYATA** (Meta asli), yang masih belum dapat diuji. Baseline `tests/baseline-counts.json`: `@tahap-5` = 76 Vitest / 1 Playwright (hanya naik). **Tidak ada tes yang dihapus, di-skip, atau dilemahkan.** Penyesuaian (atas ADR-0012): `architecture.test.ts` dan `tahap2-units.test.ts` — larangan modul tahap berikutnya dilepas **hanya** untuk `labels`/`pipelines` (AI agent, follow-up, template, Kartu Program, knowledge tetap dilarang); `tahap2-migration-retention.test.ts` — daftar jurnal ditambah 0009–0010 dan hitungan migrasi terapan mengikuti jurnal (sebelumnya angka tetap).

## 7. Perubahan database dan migrasi
**0009** (11 tabel) dan **0010** (penjaga TE015–TE018, trigger append-only/penutupan/bump, 1 indeks) — maju saja, expand-only, tanpa data baru; rincian: `docs/tahap-5/perubahan-database.md`. Diuji pada database kosong **dan** snapshot Tahap 1–4 (0 kehilangan data; diulang = idempoten). Hak runtime: UPDATE/DELETE/TRUNCATE dicabut dari peran aplikasi pada tiga tabel riwayat.

## 8. Kondisi environment
Development: semua di atas. **Staging: TIDAK diubah** (flag `labels_pipelines` mati; tidak ada rebuild/deploy). Production: belum ada. Tidak ada akses jaringan ke Meta/Halo AI.

## 9. Temuan
| ID | Prioritas | Dampak | Bukti | Tindakan | PJ | Status |
|---|---|---|---|---|---|---|
| T5-F01 | **Tinggi** | Registri subscriber event pesan ada **dua salinan** di bundel produksi Next.js: handler label terdaftar di salinan yang tidak dipakai outbox ⇒ label **tidak pernah** diterapkan di produksi, tanpa galat (tes integrasi tidak melihatnya) | E2E G6 (log: dua `onCustomerMessage` "total 1" lalu "deliver → 1 handler") | Registri dipindah ke `globalThis` (`Symbol.for`); tes regresi memuat dua salinan modul; mutan M15 tertangkap | Developer | **Diperbaiki, terbukti simulasi** — perlu audit independen karena menyentuh modul Tahap 3 |
| T5-F02 | Sedang | Formulir edit pipeline menyimpan **versi basi** setelah simpan ⇒ simpan kedua salah dianggap konflik | E2E G6 | State formulir disinkronkan pada perubahan id/versi | Developer | Diperbaiki |
| T5-F03 | Sedang | Trigger PL/pgSQL: kondisi `AND` tidak dijamin short-circuit ⇒ `NEW.kind` dievaluasi pada tabel tanpa kolom itu ⇒ HTTP 500 saat membuat pipeline | `tahap5-pipeline` (pg 42703) | `IF` bersarang | Developer | Diperbaiki |
| T5-F04 | Sedang | Nama label/pipeline dengan karakter **tab** lolos constraint (dua nama tampak sama tetapi berbeda); `rule_id` tanpa foreign key | `tahap5-struktur` | `[[:cntrl:]]` pada constraint nama; FK `rule_id → label_rules`; migrasi 0009 dibuat ulang (belum dirilis) | Developer | Diperbaiki |
| T5-F05 | Rendah | Pesan sukses/galat UI tampil ganda (halaman label/aturan/definisi) atau hilang (panel pipeline di chat) | E2E G6 | Satu sumber `Feedback` per aksi | Developer | Diperbaiki |
| T5-O01 | **Sedang** | **Gate masuk tidak terpenuhi secara formal** (tidak ada keputusan Gate 3) | `docs/gates/` | Dikerjakan atas instruksi pemilik; flag mati; tanpa tag; dicatat di ADR-0012/README | Pemilik | **Terbuka** — pemilik memutuskan penerimaan |
| T5-O02 | Sedang | Pemrosesan label hanya untuk pesan yang lolos `automationEligible` (waktu terbukti, ≤ 10 menit saat dipancarkan): pesan yang baru diproses > 10 menit setelah dikirim (mis. gangguan) **tidak** dinilai | kontrak inti #3/G2-A03 (diwarisi) | Terdokumentasi; pemrosesan ulang dari hasil `menunggu` dipulihkan worker, tetapi pesan yang tidak pernah dipancarkan tidak punya hasil | Developer/Pemilik | **Terbuka** — keputusan perlu ada |
| T5-O03 | Sedang | Isi default **D-11/D-17/D-23 masih ASUMSI**; daftar alasan gagal contoh = usulan pembangun | `docs/decisions.md` | Ditandai ASUMSI di kode/UI/dokumen | Pemilik | **Terbuka** |
| T5-O04 | Rendah | "Pipeline per status" dan konversi memakai kohort **dibuat pada periode** (bukan snapshot status saat ini) | definisi metrik | Terdokumentasi; ubah bila pemilik menginginkan snapshot | Pemilik | Terbuka |
| T5-O05 | Rendah | Pemilihan agent pada aturan, eskalasi per alasan, kondisi AI: Belum dibuat/tersedia | §3 | Menunggu Tahap 4 | — | Dicatat |
| T5-O06 | Sedang | **Uji nyata** (Meta asli, nomor uji) belum dilakukan; kualitas pencocokan kata kunci pada pesan sungguhan belum dinilai | — | Setelah staging siap dan izin pemilik | Pemilik/Operator | **Belum dapat diuji** |
| G5-04 | Rendah | Mutan M05a (event ganda memproses ulang hasil yang sudah ada) lolos: `reason`/`attempts` di `label_auto_runs` dapat tertimpa tanpa terdeteksi (audit Gate 5, `docs/gates/gate-5.md`) | `tahap5-autolabel.test.ts`, tes "webhook/event DUPLIKAT …": asersi baru bahwa satu baris hasil dengan `status=diterapkan`, `reason=diterapkan`, `attempts=1`, `outcome`, `processed_at`, `updated_at` **tidak berubah sama sekali** sesudah webhook ganda dan sesudah dua panggilan handler ganda. Terhadap mutan M05a (event ganda memanggil `processRun` lagi) tes baru **gagal** (`attempts` 3, `reason` "sudah_ada"); tes lama dengan mutan yang sama lulus. Kode asli dipulihkan; tidak ada tes yang dilemahkan, jumlah tes tidak berubah | Asersi ditambah (kode aplikasi tidak diubah) | Developer | **Diperbaiki (simulasi)** — menunggu verifikasi auditor |
| G5-05 | Rendah | Rencana kembali bila Tahap 5 dibatalkan tidak tertulis (GATE-CHECKLIST B8) | Bagian "Rencana kembali bila Tahap 5 dibatalkan" di akhir §12 | Rencana ditulis; langkah operasional belum pernah dijalankan; backup titik-kembali belum ada | Developer | **Diperbaiki (dokumen)** — menunggu verifikasi auditor |

## 10. Asumsi yang dipakai (rujuk `docs/decisions.md`)
**D-11** (pipeline, status, kolom tambahan), **D-17** (label otomatis saat AI Off: default mati), **D-23** (kategori keluhan) — ketiganya **Terbuka** (usulan default dipakai, ditandai ASUMSI). **D-04** (diubah 26 Nov 2026: label otomatis/pipeline/laporan menyusul di balik flag mati). Asumsi teknis (bukan keputusan bisnis): definisi label/pipeline **global** (butuh cakupan semua channel); periode laporan maks. 366 hari; ekspor maks. 20.000 baris; nilai `waktu respons` memakai `COALESCE(provider_ts, received_at)`.

## 11. Bukti bahwa nomor operasional dan Halo AI tidak diubah
Tidak ada akses jaringan ke Meta/Halo AI selama pengerjaan; tidak ada konfigurasi channel/webhook/aplikasi Meta yang diubah; seluruh data uji sintetis (nomor `1555…`, nama "Kontak Uji"/"Peserta Uji"), dibangun saat runtime. Guard nomor operasional (G1–G3) **lulus** pada pohon ini (langkah 03 verify-all), secret scan dan gitleaks seluruh riwayat bersih. Dokumen memuat hanya akhiran 6 digit (sesuai AGENTS.md §1), tidak ada nomor lengkap.

## 12. Prasyarat tahap berikutnya
(1) **Audit independen** Tahap 5 (sesi terpisah) — khususnya T5-F01 yang menyentuh modul Tahap 3. (2) Keputusan pemilik: penerimaan Gate 3/5, **D-11/D-17/D-23**, dan T5-O02. (3) Uji nyata dengan nomor uji di staging (Meta asli) sebelum fitur dinyalakan di mana pun selain development. (4) Kondisi label berbasis AI dan pemilihan agent menunggu Tahap 4 + D-09 + Gate 4. (5) Tahap 6 (follow-up) tidak dimulai oleh laporan ini.

### Rencana kembali bila Tahap 5 dibatalkan (G5-05, GATE-CHECKLIST B8)
Prinsip: **matikan fitur, jangan hapus data, jangan tulis ulang riwayat.** Pembatalan tidak memerlukan migrasi mundur. Status: **Terbukti simulasi** untuk perilaku "flag mati" (tes di bawah); langkah operasional di staging/production **belum pernah dijalankan** (Tahap 5 belum di-deploy ke sana).

| # | Langkah | Cara | Bukti |
|---|---|---|---|
| 1 | **Matikan flag `labels_pipelines`** (default memang mati) | Super Admin: halaman feature flag, atau `PUT /api/v1/feature-flags` (`setFlag`, teraudit `feature_flag.changed`). Perubahan berlaku di server tanpa deploy ulang | `tahap5-labels.test.ts` "fitur mati … 404 FEATURE_DISABLED dan daftar inbox tanpa chip" |
| 2 | Pastikan **tidak ada pemrosesan tersisa** | Dengan flag mati: pesan baru tidak membuat `label_auto_runs`, tidak memasang label; worker pemulihan (`runPendingLabelRuns`) berhenti memproses hasil `menunggu` (kode: `auto.ts`) | `tahap5-autolabel.test.ts` "flag labels_pipelines mati ⇒ pesan baru tidak menghasilkan hasil pemrosesan maupun label, walau aturan aktif ada di database" |
| 3 | **Biarkan skema dan data** | Migrasi 0020–0021 expand-only (tabel/trigger/indeks baru; tanpa `DROP`/`DELETE`/ubah kolom lama), maju saja (AGENTS §10.3). Berkas migrasi **tidak dihapus** dan jurnal tidak diubah. Tabel riwayat (`conversation_label_events`, `label_rule_versions`, `pipeline_item_events`) append-only: hak UPDATE/DELETE/TRUNCATE dicabut dari peran aplikasi, jadi data tidak dapat dihapus lewat aplikasi. Label, aturan, pipeline, dan item dibiarkan tersimpan, tidak dapat diakses (404), dan tidak memengaruhi Tahap 1–4 | `tahap5-migration.test.ts` (DB kosong dan snapshot 0000–0019; 0 kehilangan data) |
| 4 | **Tahap 3–4 tetap berjalan** | Efek keluar Tahap 5 nol: modul `labels` tidak mengimpor jalur kirim, AI, atau outbox (tes statis). Perubahan bersama di modul Tahap 3 (T5-F01, registri event per proses `globalThis`) hanya mengubah tempat penyimpanan daftar handler dan tidak mengubah semantik event masuk (ADR-0013; audit Gate 5 §2.3), jadi **dibiarkan** | `docs/gates/gate-5.md` §2.3; regresi `@tahap-1` s.d. `@tahap-4` tidak turun |
| 5 | Bila kode Tahap 5 sendiri cacat dan harus ditarik dari `main` | Buat PR **revert** (`git revert` atas merge commit PR #79) yang hanya menarik kode aplikasi; **migrasi 0020–0021 dan jurnalnya tetap**, karena database yang sudah dimigrasi harus tetap selaras dengan jurnal. Tidak ada force push dan tidak ada penulisan ulang riwayat (AGENTS §2.2). Tahap 6 baru boleh memakai nomor migrasi sesudah 0021 | AGENTS §2.2, §10.3 |
| 6 | **Titik-kembali data** (hanya bila data Tahap 5 sendiri rusak dan harus dibuang) | Pulihkan backup database yang diambil **sebelum** flag pernah dinyalakan di lingkungan itu (`scripts/backup.sh`, `scripts/restore.sh`, `docs/backup-restore.md`). Pemulihan ini membuang **semua** data sesudah titik backup, termasuk Tahap 1–4, sehingga hanya dipakai bila langkah 1–3 tidak cukup dan atas keputusan pemilik. **Prasyarat:** backup titik-kembali Gate 4 belum dibuat (`docs/gates/gate-4.md`; `module-status.ts`), jadi backup harus diambil sebelum Tahap 5 di-deploy ke staging atau production | Skrip dan drill backup sudah ada (CI "Drill backup & restore"); **backup titik-kembali Gate 4/5 belum ada** |

Yang **tidak** dilakukan saat pembatalan: menghapus tabel, memutar balik migrasi, menyentuh channel Admisi/Hotline atau Halo AI (tidak pernah disentuh Tahap 5; lihat §11), dan menyalakan fitur lain sebagai pengganti. Keputusan membatalkan dan keputusan mengambil langkah 5–6 ada pada pemilik proyek; sesi AI tidak mengambilnya sendiri.

## Hasil CI (GitHub Actions) — bukti nyata untuk pemeriksaan otomatis, bukan uji Meta
**Run #162** · push ke `tahap-5-label-pipeline-laporan` · commit `023baf4` (= `2e228ce` + catatan SHA di laporan; tanpa perubahan kode) · selesai **success** pada 29 Nov 2026 (±6 menit) · [tautan run](https://github.com/fawwazchaidir-bit/chat-TEOne/actions/runs/46206319091).

| Job | Hasil | Catatan dari log |
|---|---|---|
| Lint · Typecheck · Guard · Secret scan | **Lulus** | Guard nomor operasional: 454 berkas dipindai, **3 hash nomor dan 6 hash ID Meta diperiksa** (aturan G4/G5 aktif di CI). Secret scan lokal lulus. Gitleaks 8.24.3 (biner ber-pin checksum): 125 commit dipindai, tanpa kebocoran. `npm audit` produksi: 0 kerentanan |
| Build · Test regresi · E2E | **Lulus** | Build, Vitest regresi `@tahap-1`–`@tahap-5` (migrasi pada database kosong), Golden E2E, dan penjaga baseline (jumlah tes tidak boleh turun) — seluruh langkah berstatus lulus. Angka per tag mengikuti §6 (hitungan lokal; log CI tidak saya salin) |
| Drill backup & restore nyata | **Lulus** | `scripts/backup-restore-drill.sh` |
| Image Docker (build · migrasi · jalan · provenance) | **Lulus** | Migrasi dijalankan dari dalam image; health dan header diperiksa |

Batasan: CI memakai mock Meta dan database uji; lulus di CI **tidak** berarti terbukti dengan Meta asli.
