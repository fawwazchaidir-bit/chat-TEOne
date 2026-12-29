# Laporan Tahap 6 — Template WhatsApp dan follow-up FU-1/FU-2 (teks tetap)

> Format AGENTS.md §12. **Bukan keputusan gate; tidak ada tag penerimaan.** Seluruh bukti berstatus paling tinggi **Terbukti simulasi** (PostgreSQL nyata, browser Chromium nyata, **Meta TIRUAN** `MockGraph`, simulasi waktu); **tidak ada bukti Meta atau provider AI nyata**. **Tidak ada uji nyata dengan nomor uji** — **Belum dapat diuji**. Kedua flag Tahap 6 (`template_whatsapp`, `follow_up`) **MATI** di semua lingkungan; tidak ada kode produk, seed, migrasi, atau skrip deploy yang menyalakannya.
>
> **Cara membaca status di laporan ini.** "Terbukti simulasi" berlaku **hanya bila** hasil di bagian 4 (dan bagian 14, hasil CI) tercatat lulus. Hasil di bagian 4, 6, dan 14 **diisi dari eksekusi nyata pada 29 Des 2026** (tes lokal serial dan CI GitHub; semua penanda sudah terisi); penulis dokumen **tidak menulis jumlah atau hasil tes dari ingatan**. Bila hasil yang diisi tidak lengkap, status turun menjadi **Dibuat, belum diuji** dan baris Beranda (`module-status.ts`) wajib diturunkan lagi.
>
> **Audit Gate 6 belum dijalankan.** Pembangun tidak mengaudit pekerjaannya sendiri (AGENTS.md §2.6): audit independen dijalankan di sesi terpisah dengan prompt auditor di `docs/gates/GATE-CHECKLIST.md` bagian G. **Tinjauan oleh agen AI** (B1: [`../tahap-6/tinjauan-internal-b1.md`](../tahap-6/tinjauan-internal-b1.md); B2: kepala [ADR-0048](../adr/0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md)) **bukan** audit independen. Kolom "Hasil" CCP di `GATE-CHECKLIST.md` **tidak diisi** oleh laporan ini.

## 1. Ringkasan hasil

Tahap 6 menambah dua kemampuan, masing-masing di balik flag sendiri (D-62):

- **Bagian A — Template WhatsApp** (flag `template_whatsapp`): sinkron **manual** daftar template per WABA channel dari Meta (lewat `whatsapp-adapter` saja) dan **kirim template manual dari inbox**, termasuk di luar jendela layanan 24 jam. Hanya template APPROVED milik WABA channel yang dapat dipilih dan terkirim; parameter divalidasi di server; penerima uji ditegakkan di non-production; kirim memakai kunci idempotensi, status mengikuti bukti penyedia, hasil tidak pasti masuk rekonsiliasi (**tanpa retry buta**). PR #105.
- **Bagian B — Follow-up otomatis FU-1/FU-2 teks tetap** (flag `follow_up`): penjadwal berbasis PostgreSQL (satu langkah satu worker), aturan waktu murni (FU-1 = T+2 jam, FU-2 = T+23 jam, jam kirim 08.00–21.30 Asia/Jakarta, jarak minimum 3 jam), pembatalan untuk setiap pemicu prompt §7, pemeriksaan ulang di titik komit **dan** tepat sebelum panggilan Meta, opt-out, jeda per chat, teks per tim berversi dengan validasi isi. **B1** (backend; PR #108, ditambah PR #113 untuk frasa berhenti/tombol template) dan **B2** (route API, panel percakapan, halaman `/follow-up`, filter inbox; PR #115, belum di-merge saat laporan ini ditulis).
- **Bagian C — izin, audit, laporan** (PR ini): [ADR-0049](../adr/0049-izin-tahap-6-template-dan-follow-up-serta-penanda-fitur-belum-menyala.md) (izin Tahap 6, penanda "Fitur belum menyala" untuk izin template, keterangan penanda **per fitur**), [`../tahap-6/daftar-hak-akses.md`](../tahap-6/daftar-hak-akses.md), Golden **G7 versi SIMULASI**, status modul Beranda (template dan follow-up) naik ke "Terbukti simulasi" bersama laporan ini, dan laporan ini. **Tanpa migrasi.**

**Yang belum terbukti (jujur):** tidak ada template yang pernah disinkronkan atau dikirim ke Meta sungguhan; tidak ada follow-up yang pernah dikirim; perilaku tombol "Berhenti" dengan payload nyata dari Meta, runner pada nomor uji, perilaku Meta untuk teks bebas di dalam jendela pada nomor coexistence, dan tampilan pada pembaca layar nyata **Belum dapat diuji**. Syarat **D-50 butir (2)** (uji keselamatan nyata) **belum terpenuhi**, sehingga `follow_up` tidak boleh dinyalakan di staging.

Jumlah tes dan hasil ringkas: pada kepala kerja PR P115-1/2 (29 Des 2026): lint 0 error (1 peringatan lama di `ai-context.ts`, bukan dari PR ini), typecheck bersih, build lulus, `npm run test:report` = **3564 test Vitest, 0 gagal, 0 dilewati** (sebelum P115-1/2, pada PR C: 3505; pada PR B2: 3484), E2E = **39 spesifikasi lulus + 7 placeholder resmi** (sebelumnya 37, dan 33 pada B2), guard nomor operasional (G1–G3), guard set uji, guard workflow, dan secret scan lulus. **Ini hasil simulasi lokal; hasil CI GitHub dicatat di bagian 14 sesudah PR dibuka.**.

## 2. Repository, branch, commit

- Repository: `fawwazchaidir-bit/chat-TEOne`. Branch PR C: **`tahap-6-c-izin-laporan`** (PR [#118](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/118)), dibuka dari `main` `ae2d7cf`, yang sudah memuat PR B2 `d65bf29` ([#115](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/115), di-merge pemilik 28 Des 2026; merge commit `193c52b`). Prompt §17 dipenuhi: PR C dibuka sesudah PR B2 masuk, tanpa PR bertumpuk.
- Riwayat Tahap 6 pada `main`: PR A #105 (template), PR B1 #108 (penjadwal), PR kecil #113 (P108-3 frasa berhenti, P108-4 tombol template, P110-1 kode batch angka; dikerjakan sebelum B2), PR B2 #115 (tampilan follow-up). Dasar `main` saat B2 dibuat: `48800e2`. Pemeriksaan per PR atas #115 (bukan audit gate): [`../gates/audit-pr115-2026-12-28.md`](../gates/audit-pr115-2026-12-28.md).
- Commit PR C: dasar `main` `ae2d7cf` (sudah memuat PR B2 `d65bf29` lewat #115); commit isi `0a7b4cf`, lalu satu commit susulan yang hanya mengisi hasil CI di bagian 14 (hash kepala cabang = PR [#118](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/118); tidak dapat ditulis di dalam berkas yang dicommit).
- **Tag yang diusulkan: `tahap-6-diterima`** — **hanya** setelah audit independen dan keputusan gate tercatat di `docs/gates/gate-6.md` (berkas itu belum ada). Laporan ini bukan penerimaan.
- Gate masuk (prompt §1): Gate 5 **LANJUT TERBATAS** (24 Des 2026); **D-31** go-live tanpa follow-up; **D-50 butir (2)** (uji keselamatan nyata sebelum `follow_up` menyala di staging).

## 3. Status fitur (istilah AGENTS.md §4)

Semua baris "Terbukti simulasi" berarti: diuji dengan **database nyata, Meta tiruan, dan/atau browser nyata**; **bukan** bukti Meta nyata. Tidak ada baris yang **Terbukti nyata** atau **Terbukti nyata sebagian**.

### 3.1 Bagian A — Template (flag `template_whatsapp`, default MATI)

| Butir | Status | Yang nyata / simulasi / belum |
|---|---|---|
| Tabel `whatsapp_templates` dan kolom penanda template pada `messages` (migrasi 0023) | **Terbukti simulasi** | DB nyata (kosong dan snapshot sebagian); belum pada data nyata; pemindaian tabel `messages` penuh oleh CHECK `messages_template_shape` **tidak diukur** (T6-O07) |
| Sinkron manual daftar template per WABA channel (teraudit, semua-atau-tidak-sama-sekali, tanpa percobaan ulang, paging cacat gagal-tertutup, WABA operasional dan koneksi belum terverifikasi ditolak) | **Terbukti simulasi** | Meta tiruan. **Belum nyata:** panggilan `message_templates` ke Meta sungguhan; permission token yang benar-benar dibutuhkan (ADR-0045 §3.2) |
| Kirim template manual dari inbox (APPROVED + WABA cocok + parameter lengkap + penerima uji + jendela 24 jam + idempotensi + analisis ulang komponen + penjaga ulang sebelum kirim) | **Terbukti simulasi** | Meta tiruan. **Belum nyata:** template APPROVED terkirim ke nomor uji di luar jendela (prompt §15 uji nyata 1); teks akhir di perangkat vs render lokal |
| Hasil tidak pasti ⇒ rekonsiliasi tanpa retry | **Terbukti simulasi** | Meta tiruan (timeout/respons cacat). **Belum nyata:** timeout nyata |
| UI: tab Template di komposer, panel sinkron di halaman Channel, "Belum tersedia" saat flag mati | **Terbukti simulasi** | Browser Chromium + Meta tiruan (`tests/e2e/tahap6-template.spec.ts`). **Belum nyata:** pembaca layar, peramban lain |
| Izin `template.view/sync/send` + penanda "Fitur belum menyala" (PR C) | **Terbukti simulasi** | DB nyata + tes unit + E2E; belum pada instalasi nyata |
| Template **tidak** membuka atau memperpanjang jendela layanan | **Terbukti simulasi** | Meta tiruan; perilaku Meta nyata atas jendela **Belum dapat diuji** (ADR-0045 §11 butir 5) |
| Sinkron berkala, webhook `message_template_status_update`, header media, tombol URL dinamis, parameter bernama, OTP | **Belum dibuat** | ADR-0045 §7 |
| Pembuatan dan pengajuan template ke Meta dari aplikasi | **Di luar lingkup** | prompt §3 |

### 3.2 Bagian B1 — Penjadwal dan pembatalan (flag `follow_up`, default MATI)

| Butir | Status | Yang nyata / simulasi / belum |
|---|---|---|
| Tabel follow-up dan pelebaran CHECK `messages` (migrasi 0024), default frasa opt-out (migrasi 0025) | **Terbukti simulasi** | DB nyata (kosong dan snapshot sebagian); pemindaian tabel `messages` penuh **tidak diukur** (T6-O07) |
| Aturan waktu murni FU-1/FU-2 (D-06, D-07, D-58, D-59, D-64) dan tabel contoh | **Terbukti simulasi** | Tes unit murni + integrasi dengan jam simulasi; zona proses diubah (`TZ`). **Belum nyata:** zona dan versi ICU server nyata (ADR-0046 §9.1 butir 7) |
| Pembuatan jadwal event-driven **tanpa backfill** sesudah balasan AI (D-63) | **Terbukti simulasi** | Pipeline AI tiruan + MockGraph |
| Runner: klaim atomik + sewa, titik komit satu transaksi yang mengunci percakapan, `preSend` tepat sebelum Meta, tanpa retry buta | **Terbukti simulasi** | Dua worker dan restart disimulasikan; **bukan** proses worker produksi nyata |
| Pembatalan untuk setiap pemicu prompt §7 (pelanggan membalas, admin, echo, AI Off, opt-out, jeda, kill switch 4 cakupan, flag, pengalihan tim, "perlu ditinjau") | **Terbukti simulasi** | Webhook bertanda tangan nyata ke aplikasi; Meta tiruan |
| Opt-out (frasa sempit D-61 + D-66; tombol balasan cepat template P108-4; pencabutan teraudit) | **Terbukti simulasi** | Payload tombol dari **fixture**. **Belum nyata:** bentuk payload tombol dari Meta (T6-O02) |
| Jeda per chat; pengaturan (jam kirim, FU-1, frasa); teks per tim berversi dan validasi isi (D-60; larangan harga/jadwal/tautan/janji waktu: prompt Tahap 6 §6, yang mengacu D-15) | **Terbukti simulasi** | DB nyata |
| Pesan keluar bersumber `follow_up` (label di UI, tidak dihitung balasan AI/admin; ikut batas D-29) | **Terbukti simulasi** | DB nyata |
| Follow-up disusun AI; skenario hingga 72 jam (D-08); template follow-up di luar jendela; broadcast | **Di luar lingkup** | prompt §3 (D-08 **ASUMSI**: tidak aktif saat go-live) |

### 3.3 Bagian B2 — Tampilan (flag `follow_up`, default MATI)

| Butir | Status | Yang nyata / simulasi / belum |
|---|---|---|
| Sembilan operasi API pada tujuh berkas route (gerbang flag → izin; data minimum tanpa isi pesan; label dan zona waktu dari server) | **Terbukti simulasi** | DB nyata + HTTP lokal |
| Panel Follow-up otomatis di detail percakapan, halaman `/follow-up`, filter inbox, menu | **Terbukti simulasi** | Browser Chromium (`tests/e2e/tahap6-followup-ui.spec.ts`). **Belum nyata:** pembaca layar, fokus keyboard pada peramban lain (T6-O03) |
| Filter inbox di dalam kueri berfragmen akses (kontrak #1) | **Terbukti simulasi** | DB nyata |
| Penanda izin `feature: follow_up` (P108-6) | **Terbukti simulasi** | DB nyata + tes unit |

### 3.4 Bagian C — izin, audit, laporan

| Butir | Status | Yang nyata / simulasi / belum |
|---|---|---|
| ADR-0049 dan `daftar-hak-akses.md` | **Dibuat** (dokumen) | Dokumen; kebenarannya diperiksa terhadap `registry.ts` dan tes |
| Penanda "Fitur belum menyala" untuk `template.*`; keterangan penanda per fitur (S-6/R3C-04) | **Terbukti simulasi** | Tes unit + integrasi + E2E peran |
| Golden **G7 SIMULASI** (FU-1 terjadwal; pelanggan membalas ⇒ jadwal lama batal; AI Off ⇒ tidak ada follow-up) | **Terbukti simulasi** | Meta tiruan, waktu simulasi, DB nyata, browser. **Versi nyata (G7 NYATA): Belum dapat diuji** — placeholder berlabel di `tests/e2e/golden-placeholders.spec.ts` |
| Status modul Beranda (template dan follow-up) = "Terbukti simulasi" dengan bukti laporan ini | **Terbukti simulasi** | `module-status.ts`; dijaga `dashboard-module-status.test.ts` |

### 3.5 Uji nyata dengan nomor uji (prompt §15; dijalankan pemilik/operator, bukan developer)

| Uji nyata | Status |
|---|---|
| 1. Template APPROVED terkirim dari inbox ke nomor uji di luar jendela | **Belum dapat diuji** |
| 2. FU-1 terjadwal → nomor uji membalas → jadwal batal | **Belum dapat diuji** |
| 3. AI Off → tidak ada follow-up | **Belum dapat diuji** |
| 4. Kill switch → tidak ada follow-up dan tidak hidup kembali | **Belum dapat diuji** |
| Runbook uji nyata Tahap 6 ([`../tahap-6/runbook-uji-nyata.md`](../tahap-6/runbook-uji-nyata.md)) | **Runbook ada (T6-O04); belum pernah dijalankan** dan belum disetujui; kolom hasil, penguji, dan tanggalnya kosong. Bukan bukti dan bukan hasil uji. **Skrip** uji nyata: **Belum dibuat** |

## 4. Hasil pengujian

Perintah dan hasil aktual dari eksekusi sungguhan secara serial (database uji sekali pakai; Chromium) pada 29 Des 2026. Penulis dokumen tidak menjalankan tes saat menulis; angka disalin dari keluaran perintah.

| Pemeriksaan | Perintah | Hasil aktual |
|---|---|---|
| Lint | `npm run lint` | 0 error, **1 peringatan** (`src/modules/automation/ai-context.ts:72`, direktif `eslint-disable` tak terpakai; berkas itu tidak diubah PR ini) |
| Typecheck | `npm run typecheck` | bersih (kode keluar 0) |
| Build | `npm run build` | lulus; route API follow-up dan halaman `/follow-up` terdaftar |
| Vitest seluruh suite + ringkasan per tag + penjaga baseline | `npm run test:report` | Vitest **3564 test, 0 gagal, 0 dilewati**; penjaga laporan "Tidak ada masalah" (per tag: bagian 6) |
| E2E Playwright + penjaga akhir | `npm run e2e`, lalu `node scripts/test-tag-report.mjs --require-e2e` | Playwright **46 spesifikasi: 39 lulus, 7 placeholder resmi "BELUM TERSEDIA"** (bukan bukti); penjaga akhir "Tidak ada masalah" |
| Guard nomor operasional (G1–G3 lokal; G4/G5 hanya di CI karena rahasia hash) | `npm run guard:operational` | lulus (936 berkas); peringatan bahwa G4/G5 (hash) tidak aktif secara lokal karena rahasia hanya ada di CI |
| Guard set uji, workflow, secret scan | `npm run guard:set-uji`, `npm run guard:workflows`, `npm run scan:secrets` | semuanya lulus (guard set uji: bersih, 937 berkas; workflow: 1 berkas valid; secret scan: 936 berkas) |
| Verifikasi menyeluruh (opsional, bila dijalankan) | `bash scripts/verify-all.sh` | **tidak dijalankan** pada PR ini (opsional; cakupannya sudah dijalankan satu per satu di atas) |

### 4.1 Nyata

**Tidak ada.** Tidak ada panggilan Graph API, tidak ada token atau akun Meta atau Halo AI yang dipakai, dan tidak ada konfigurasi channel, webhook, atau aplikasi Meta yang diubah oleh repositori ini; satu-satunya akses jaringan ke host Meta adalah pembacaan dokumentasi publik ([ADR-0045 §3](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md)). Tes memakai provider AI **tiruan** dan Meta **tiruan**. Tidak ada data staging yang disentuh; tidak ada nomor uji yang dipakai.

### 4.2 Simulasi

PostgreSQL nyata (database uji sekali pakai, migrasi dari kosong), Meta **tiruan** (`tests/helpers/mock-graph.ts`: `templates`, mode galat/timeout/respons cacat, penghitung panggilan), provider AI **tiruan**, webhook bertanda tangan ke aplikasi nyata, **waktu simulasi** (parameter `now`, `TZ` proses diubah), dan browser Chromium (Playwright; Meta tiruan). Tes Tahap 6 bertag `@tahap-6`, **kecuali** asersi izin lama di `tests/e2e/g5-peran-fitur.spec.ts` dan `tests/integration/tahap5-g5-06-izin-fitur-belum-menyala.test.ts` yang tetap bertag `@tahap-5` (dan `tests/unit/tahap5-g5-06-izin-fitur-units.test.ts` yang memuat blok `@tahap-5` serta satu blok `@tahap-6`); placeholder `G7 (NYATA …)` di `tests/e2e/golden-placeholders.spec.ts` adalah `test.fixme` berlabel "BELUM TERSEDIA", bukan tes simulasi. Daftar berkas dan nama tes per CCP ada di bagian 5 dan 13.

### 4.2b Bukti tambahan PR P115-1/P115-2 (simulasi, 29 Des 2026)
Mengikuti kriteria "selesai" di [`docs/prompts/perintah-developer-sisa-tahap-6-2026-12-29.md`](../prompts/perintah-developer-sisa-tahap-6-2026-12-29.md) bagian C (untuk P115-1/2; P115-3, P115-4, P108-5, P110-2, P110-3 **tidak** termasuk PR ini):
- **Tes gagal di `main`, lulus di PR:** tiga berkas tes baru/diperluas (`tests/integration/tahap6-followup-pengaturan-konkurensi.test.ts`, `tests/unit/tahap6-followup-pengaturan-units.test.ts`, `tests/unit/tahap6-followup-ui-statis-units.test.ts`) dijalankan terhadap `src/` dari `main`: **55 tes gagal, 70 lulus** (yang lulus adalah tes lama di berkas yang sama); terhadap `src/` PR ini: semuanya lulus.
- **Tiga mutasi terarah pada layanan** (cabut pemeriksaan versi; cabut konfirmasi frasa bawaan; token mengabaikan frasa) **tertangkap** oleh 8, 5, dan 6 tes yang gagal; kode dipulihkan sesudahnya.
- **Tiga jam berbeda, jam aplikasi dan database digeser** (libfaketime pada node dan PostgreSQL; jam dibaca dari keduanya sebelum tes): **00.18, 10.12, dan 21.48 WIB (29 Des 2026) — 204 dari 204 tes lulus pada setiap jam** (tes pengaturan baru, API follow-up, layanan follow-up, dan tes statis UI).
- **Tampilan:** diperiksa pada lebar komputer 1440 px dan HP 390 px; tangkapan layar sintetis (tanpa data asli) ada di [`docs/reports/bukti/tahap-6-p115/`](bukti/tahap-6-p115/README.md). Pembaca layar **tidak** diuji.

### 4.3 Belum dapat diuji

Panggilan `message_templates` dan pengiriman template/teks ke Meta sungguhan; payload tombol balasan cepat dari Meta; hasil tidak pasti (timeout) nyata; perilaku jendela layanan dan nomor coexistence di Meta; zona waktu dan versi ICU server nyata; bentuk akhir pesan di perangkat; pembaca layar dan peramban selain Chromium; staging dengan flag menyala (menunggu D-50 butir 2 untuk `follow_up`); uji mutasi untuk kode Tahap 6 (penjalan `scripts/mutasi/run.mjs` di repositori hanya mencakup mutan Tahap 5 dan **tidak dijalankan** untuk laporan ini; pemeriksaan PR #108 dan #110 oleh sesi lain memakai mutan manual dan hasilnya tertulis di `docs/gates/audit-pr108-110-2026-12-27.md` §2, bukan di sini).

## 5. CCP Gate 6 (GATE-CHECKLIST bagian C) dan bukti

Status tiap CCP di sini = **Terbukti simulasi** (bukan "lulus"); hasil CCP dalam arti gate adalah **keputusan audit independen**. Berkas dan fragmen judul tes di bawah dirujuk dari berkas nyata (judul lengkap ada di berkasnya). Semua tes memakai database nyata dan Meta tiruan kecuali disebut lain.

### CCP 6.1 — AI Off / opt-out / jeda per chat / kill switch ⇒ 0 follow-up terkirim

Batas kritis: **0 follow-up terkirim**. Status: **Terbukti simulasi**.

- `tests/integration/tahap6-followup-batal-percakapan.test.ts`: «AI Off oleh admin (aksi»; «AI dimatikan lalu DIHIDUPKAN KEMBALI»; «routing eskalasi nyata (escalateFromJob»; «pelanggan mengirim $label ⇒ jadwal batal 'pelanggan_membalas'»; «admin membalas TEKS ⇒ 'admin_membalas'»; «echo BARU (webhook echo nyata) ⇒ 'echo_hp'».
- `tests/integration/tahap6-followup-batal-kontrol.test.ts`: «opt-out tercatat (sumber pelanggan, id pesan, frasa), jadwal batal 'opt_out', 0 follow-up»; «opt-out berlaku SAMPAI dicabut walau pelanggan menulis lagi»; «menjeda ⇒ batal 'jeda_chat'»; «kill switch $name MENYALA lewat layanan»; «kill switch $name menyala LALU DILEPAS sebelum jatuh tempo»; «TITIK KOMIT memeriksa kill switch $name sendiri»; «flag dimatikan ⇒ runAt membatalkan SEMUA jadwal aktif».
- `tests/integration/tahap6-followup-tombol-template.test.ts`: «pelanggan menekan tombol 'Stop' pada template».
- `tests/integration/tahap6-followup-asap.test.ts`: «customerWebhook 'Stop.' (frasa opt-out bawaan)»; «setKill: kill switch yang menyala sesudah jadwal lalu DILEPAS sebelum jatuh tempo».
- `tests/integration/tahap6-followup-jadwal.test.ts`: «ai_tidak_aktif: AI Off apa pun (6 alasan)»; «kill_switch:$label menyala ⇒ jadwal baru TIDAK lahir».
- `tests/e2e/tahap6-followup-ui.spec.ts`: «panel percakapan: jadwal FU-1/FU-2 + jam WIB, filter inbox, jeda (jadwal batal) dan lanjutkan, opt-out dengan konfirmasi dan cabut».
- Golden **G7 SIMULASI** — `tests/e2e/tahap6-g7-followup.spec.ts`: «2) PESERTA MEMBALAS: jadwal FU-1/FU-2 → pelanggan membalas lewat webhook → jadwal dibatalkan 'Pelanggan membalas' (API + panel)»; «3) AI OFF: jadwal FU-1/FU-2 → admin menekan 'Matikan AI' → jadwal dibatalkan 'AI dimatikan' (API + panel)»; «4) HITUNGAN AKHIR: total follow-up yang diterima mock untuk ketiga peserta = 1» (bagian 13.3).
- **Batas yang diakui:** kill switch dicakup **global, channel, fitur `follow_up`, chat** dan "tidak hidup lagi" dibuktikan **hanya** dengan menyala-lalu-dilepas di database uji; **bukti nyata** (uji nyata 4) **Belum dapat diuji**. Mematikan flag `ai_answers` atau kill switch `ai_reply` **tidak** menghentikan follow-up (**Diputuskan D-65**).

### CCP 6.2 — Pemeriksaan ulang tepat saat kirim

Batas kritis: **0 jadwal tak layak terkirim**. Status: **Terbukti simulasi**.

- `tests/integration/tahap6-followup-runner.test.ts`: «balapan: $label SETELAH komit dan SEBELUM kirim ⇒ 0 POST» (tabel `RACES`: pelanggan menulis, kill switch global, opt-out, jeda, AI dimatikan, "perlu ditinjau", dialihkan tim, flag dimatikan); «jendela: now = batas − 1 menit ⇒ FU-2 terkirim; now = batas (T + 23j 30m) ⇒ FU-2 DILEWATI 'jendela_tertutup'»; «diproses pada $hm ($note) ⇒ DIKIRIM»; «diproses pada $hm ($note) ⇒ FU-1 DILEWATI '$alasan'»; «non-production: penerima dihapus dari daftar uji ⇒ dilewati 'penerima_tidak_diizinkan'»; «channel ditandai operasional sesudah jadwal lahir».
- `tests/integration/tahap6-followup-batal-kontrol.test.ts`: «$name ⇒ FU-1 diklaim lalu dibatalkan di titik komit dengan alasan tepat»; «KONTRAS: $name sesudah jadwal TIDAK membatalkan di titik komit»; «kontrol: tanpa perubahan keadaan, FU-1 yang SAMA terkirim».
- `tests/integration/tahap6-followup-batal-percakapan.test.ts`: «urutan komit dipaksa: $kind masuk».
- `tests/integration/tahap6-followup-perbaikan.test.ts`: «webhook pelanggan SUDAH tersimpan di inbound_events tetapi BELUM di-ingest»; «penyapu + runner: baris flag TIDAK TERBACA».
- **Batas yang diakui:** celah antara `preSend` dan panggilan Meta (milidetik sampai sekitar 2 detik) **tetap ada** (ADR-0046 §9.1 butir 3); antrean masuk yang sedang diproses worker lain atau dikarantina tetap tidak terlihat (butir 14); titik komit dan `preSend` hanya melihat tabel `messages`.

### CCP 6.3 — Satu job satu worker

Batas kritis: **0 duplikat pada uji 2 worker + restart**. Status: **Terbukti simulasi**.

- `tests/integration/tahap6-followup-runner.test.ts` (bagian "dua worker dan restart"): «dua runDueFollowUps SERENTAK pada satu langkah, 10 putaran dengan percakapan berbeda ⇒ tepat satu klaim, tepat satu pesan (kunci fu-<id> unik), tepat satu POST per putaran»; «dua runDueFollowUps serentak dengan EMPAT langkah jatuh tempo»; «claimStep atomik: dua pemanggil serentak pada tiap langkah (6 langkah)»; «sewa kedaluwarsa tanpa pesan (proses mati sesudah klaim) ⇒ penyapu memulihkan lalu terkirim SEKALI»; «komit oleh pemilik sewa LAMA setelah sewa direbut pekerja lain ⇒ 'lost'»; «pengiriman yang MASIH berjalan (POST ditahan di Meta) tidak diproses ulang oleh worker kedua»; «lapis kedua idempotensi: pesan berkunci fu-<id> SUDAH ada»; «worker NYATA (runMaintenance, jam nyata)».
- `tests/integration/tahap6-followup-migrasi.test.ts`: «kunci idempotensi `fu-<stepId>` unik di seluruh pesan»; «SATU jadwal AKTIF per percakapan (indeks unik parsial».
- `tests/integration/tahap6-followup-jadwal.test.ts`: «panggilan SERENTAK (4 sekaligus) untuk pemicu yang sama ⇒ tepat satu pembuat».
- `tests/integration/tahap6-followup-perbaikan.test.ts`: «F3: pemilik sewa LAMA mengalami galat SESUDAH sewanya direbut pekerja lain ⇒ 'lost'».
- **Batas yang diakui:** "dua worker" disimulasikan sebagai dua pemanggilan serentak dalam satu proses uji dan "restart" sebagai sewa kedaluwarsa/proses mati yang disimulasikan; **bukan** dua proses worker produksi. Urutan kunci percakapan → jadwal → langkah adalah rancangan searah, **bukan** jaminan tanpa deadlock yang dibuktikan (ADR-0046 §5.2, §9.1 butir 18).

### CCP 6.4 — Batas 24 jam, jam kirim, jarak minimum (D-06, D-07), zona waktu server berbeda

Batas kritis: **0 pelanggaran pada simulasi waktu, termasuk zona waktu server berbeda**. Status: **Terbukti simulasi**.

- Tabel contoh (≥ 10 kasus): [`../tahap-6/tabel-contoh-aturan-waktu.md`](../tahap-6/tabel-contoh-aturan-waktu.md) (disalin dari tes unit) dan `tests/unit/tahap6-followup-timing-units.test.ts`: «tabel memuat lebih dari 14 kasus dan mencakup setiap alasan lewati perencanaan»; «tak ada dueAt di luar [S, E′] lokal»; «FU-2 adalah slot sah TERAKHIR ≤ T+23j»; «tabel contoh DAN sapuan menghasilkan ISO yang sama persis di bawah TZ»; «kemonotonan terhadap `now`».
- `tests/integration/tahap6-followup-runner.test.ts`: «TZ proses ∈ {UTC, Asia/Jakarta, America/Los_Angeles}»; «jam kirim [S, E) pada titik komit»; «keterlambatan: tepat 60 menit sesudah due ⇒ masih TERKIRIM»; «pemeriksaan jendela mendahului keterlambatan».
- `tests/integration/tahap6-followup-jadwal.test.ts`: «aturan waktu bawaan (08.00–21.30, FU-1 = T+2j)»; «zona waktu ORGANISASI (org_settings.timezone) menentukan jam kirim»; FU-1 yang jarak ke FU-2 < 3 jam dilewati (baris tabel contoh).
- `tests/integration/tahap6-followup-api.test.ts`: «zona waktu mengikuti organisasi dan TIDAK bergantung pada zona proses» (label tampilan dihitung server).
- **Batas yang diakui:** jam kirim yang melintasi peralihan **DST** pada zona ber-DST tidak didukung penuh (tidak berlaku untuk bawaan Asia/Jakarta; ADR-0046 §9.1 butir 16); tafsiran D-06 untuk FU-2 termasuk "pita sempit sebelum jam buka" **ASUMSI** (ADR-0046 §9.2); zona dan ICU server nyata **belum diverifikasi**; uji tidak mengubah jam sistem host, hanya parameter `now` dan variabel `TZ` proses.

### CCP 6.5 — Template: 0 template belum disetujui / salah WABA / parameter kurang terkirim

Batas kritis: **0 terkirim**. Status: **Terbukti simulasi**.

- `tests/integration/tahap6-kirim-template.test.ts`: «PENDING/REJECTED/PAUSED/DISABLED, tidak didukung, hilang di Meta, WABA lain, dan id tak dikenal → 409 dengan kode tepat»; «channel dipetakan ulang ke WABA lain sesudah template disinkronkan»; «status berubah menjadi bukan APPROVED SETELAH dipilih → ditolak saat kirim»; «salinan sinkron kedaluwarsa»; «parameter kurang/lebih/kosong/spasi di tepi/baris baru/tab/4 spasi berurutan/>512/header tak sesuai/karakter kontrol & tak terlihat → 400 TEMPLATE_PARAMETER_TIDAK_VALID»; «param_spec dimanipulasi KECIL»; «balapan: $label SETELAH komit dan SEBELUM kirim → 0 POST, pesan 'gagal' pasti»; «koneksi 'belum_diperiksa' atau 'gagal' → 409 KONEKSI_BELUM_TERVERIFIKASI»; «penerima di luar daftar penerima uji (non-production) → 403 RECIPIENT_NOT_ALLOWED».
- `tests/integration/tahap6-sinkron-template.test.ts`: «header IMAGE, tombol URL dinamis, parameter bernama, kategori AUTHENTICATION, dan penomoran tak berurutan ditandai tidak didukung»; «WABA yang JUGA dipakai channel operasional → 403 WABA_OPERASIONAL».
- `tests/e2e/tahap6-template.spec.ts`: «status template berubah setelah dipilih (PAUSED di Meta, disinkronkan admin lain) → kirim ditolak SERVER (0 POST)».
- **Batas yang diakui:** daftar penerima uji, arsip/operasional channel, dan nomor pengirim dibaca di awal permintaan (jendela ke panggilan Meta milidetik sampai sekitar 2 detik); WABA operasional yang **tidak dipetakan** ke channel di TE One tidak terdeteksi penjaga `WABA_OPERASIONAL` (ADR-0045 §7); render `messages.body` adalah lokal, bukan jaminan teks akhir di Meta.

### CCP 6.6 — Hasil tidak pasti: 0 retry buta

Batas kritis: **0 retry buta**. Status: **Terbukti simulasi**.

- Template — `tests/integration/tahap6-kirim-template.test.ts`: «Meta: $mode → status $status ($category); TEPAT 1 POST; klik ulang, pemeliharaan, dan rekonsiliasi tidak mengirim lagi»; «klik ganda: 8 permintaan paralel dengan kunci sama → TEPAT 1 POST dan 1 pesan»; «Meta menolak karena pembatasan ($category)»; «rekonsiliasi: status webhook yang membawa kunci idempotensi (biz_opaque_callback_data) menautkan ID provider ke pesan template 'belum pasti' — tanpa kirim ulang».
- Follow-up — `tests/integration/tahap6-followup-runner.test.ts`: «Meta: $mode ⇒ langkah $step ($category); TEPAT 1 POST; FU-2 dilewati 'langkah_sebelumnya_gagal'»; «proses mati SESUDAH komit (pesan 'diproses', langkah 'dikirim', Meta tidak pasti sudah dipanggil) ⇒ siklus berikutnya TIDAK mengirim ulang»; «hasil tidak pasti lalu webhook status membawa kunci idempotensi»; «webhook status 'failed' SESUDAH Meta menerima follow-up».
- `tests/integration/tahap6-followup-perbaikan.test.ts`: «F3: galat SESUDAH pesan tercatat dan diterima Meta».
- Sinkron (tanpa percobaan ulang) — `tests/integration/tahap6-sinkron-template.test.ts`: «galat %s (kategori %s): data yang sudah ada tidak berubah».
- **Batas yang diakui:** timeout, respons cacat, dan webhook status **tiruan**; perilaku hasil tidak pasti pada Meta nyata (uji nyata ADR-0045 §11 butir 6, ADR-0046 §12 butir 7) **Belum dapat diuji**.

## 6. Regresi tahap-tahap sebelumnya

**Jumlah test sebelum → sesudah, per tag:** sebelum = kepala PR B2 (`d65bf29`, ringkasan `test:report` saat itu), sesudah = kepala kerja PR C.

| Tag | Vitest sebelum → sesudah | Playwright sebelum → sesudah |
|---|---|---|
| `@tahap-1` | 196 → 196 | 3 → 3 |
| `@tahap-2` | 259 → 259 | 4 → 4 |
| `@tahap-3` | 137 → 137 | 4 → 4 |
| `@tahap-4` | 1619 → 1619 | 9 → 9 |
| `@tahap-5` | 118 → 118 | 2 → 2 |
| `@tahap-6` | 1317 → 1338 | 11 → 15 |
| **Seluruh Vitest** | 3484 → 3505 | 33 → 37 lulus (+7 placeholder) |

Tidak ada tag yang turun. Angka di atas disalin dari `.test-results/tag-report.md` hasil `npm run test:report`; baseline `tests/baseline-counts.json` dinaikkan orkestrator ke 1338 (Vitest) dan 15 (Playwright) untuk `@tahap-6`. Sebelum PR B2 (`main` `48800e2`): 3380 test Vitest.

**Sesudah PR P115-1/2** (kepala kerja 29 Des 2026; sebelum = kepala PR C `cefdc97`):

| Tag | Vitest sebelum → sesudah | Playwright sebelum → sesudah |
|---|---|---|
| `@tahap-1`…`@tahap-5` | tidak berubah (196 / 259 / 137 / 1619 / 118) | tidak berubah (3 / 4 / 4 / 9 / 2) |
| `@tahap-6` | 1338 → 1417 | 15 → 17 |
| **Seluruh Vitest** | 3505 → 3564 | 37 → 39 lulus (+7 placeholder) |

Baseline `tests/baseline-counts.json` dinaikkan ke 1417 (Vitest) dan 17 (Playwright) untuk `@tahap-6`.

Prinsip yang dijaga: **tidak ada tes yang dihapus, di-skip, atau dilemahkan**; baseline hanya naik (`tests/baseline-counts.json` tidak diubah oleh penulis laporan; orkestrator menaikkannya sesudah hitungan aktual). Dengan flag `follow_up` dan `template_whatsapp` mati, perilaku Tahap 1–5 dimaksudkan identik; bukti simulasi: «flag mati (eksplisit) ⇒ {scheduleId:null, reason:'flag_mati'}» dan «flag follow_up MATI: pipeline AI berjalan identik» (`tahap6-followup-jadwal.test.ts`); «flag follow_up MATI + pesan 'stop': ingest Tahap 1–5 identik» (`tahap6-followup-batal-kontrol.test.ts`); «tanpa jadwal aktif (flag follow_up mati)» (`tahap6-followup-batal-percakapan.test.ts`); «flag MATI: perilaku Tahap 3 identik» (`tahap6-izin-template.test.ts`); «flag MATI: parameter `followUp` ⇒ 404 FEATURE_DISABLED» (`tahap6-followup-inbox.test.ts`).

### 6.1 Asersi lama yang diubah (diakui satu per satu)

Asersi lama berubah **hanya karena perilaku memang berubah**, seminimal mungkin. Rincian per tes untuk PR sebelumnya ada di ADR dan **tidak disalin ulang** agar tidak ada dua sumber:

| PR | Perubahan pada tes lama | Rincian |
|---|---|---|
| A (#105) | tiga tes statis dipersempit untuk kata `templates`; simulator ditambah identifier terlarang; daftar tag jurnal retensi +0023; `CURRENT_STAGE` 5→6 | ADR-0045 §2.6 |
| B1 (#108) | tiga tes statis dipersempit ke `src/modules/follow-up/`; `dashboard-module-status` (kunci persis + larangan menulis `feature_flag_overrides`); `tahap6-flag-terpisah` dilonggarkan; daftar jurnal +0024; `resetDb`; baris Beranda | ADR-0046 §10 |
| B2 (#115) | tiga tes struktur ke daftar lima jalur eksplisit; izin berpenanda 13 → 13 + 2 (G5-06 dan e2e peran); `tahap6-flag-terpisah` ke daftar tepat tiga pemanggil; `tahap6-ui-statis-units` + `view-types` | ADR-0048 §11 |
| **C (PR ini)** | lihat tabel di bawah | ADR-0049 §8 (rujuk ke sini) |

**Perubahan asersi lama pada PR C** (satu per satu; **tidak ada tes dihapus atau di-skip**; semua karena perilaku memang berubah: izin template kini berpenanda, redaksi penanda per fitur, status modul naik ke simulasi, placeholder G7 berganti nama). Tes **baru** milik PR C (bukan asersi lama) ada di bagian 13 dan di bawah tabel ini.

| Berkas | Tes (judul) | Lama → baru | Alasan |
|---|---|---|---|
| `tests/unit/tahap5-g5-06-izin-fitur-units.test.ts` | «tepat 13 izin Tahap 5 membawa feature = labels_pipelines» (judul diperluas) | **Lama:** satu-satunya izin berpenanda selain Tahap 5 adalah `followup.manage`/`followup.control`. **Baru:** ditambah `template.view/sync/send` dengan `feature: template_whatsapp`; asersi 13 izin `labels_pipelines` **tidak diubah** | Izin template kini berpenanda (S-6) |
| idem | «flag MATI → semua izin Tahap 5 featureEnabled:false dan terdeteksi UI (featureOff)» | **Lama:** `featureOff` = Tahap 5 + 2 follow-up. **Baru:** + 3 template (`template_whatsapp` tidak ada di peta ⇒ gagal-tertutup mati) | idem |
| idem | «flag MENYALA → featureEnabled:true dan TIDAK ada penanda» | **Lama:** peta `{labels_pipelines, follow_up}`. **Baru:** + `template_whatsapp` | Tanpa flag itu izin template tetap ditandai |
| idem | «gagal-tertutup: keadaan flag tidak diketahui (peta kosong / flag lain saja) dianggap MATI» | **Lama:** peta kosong ⇒ Tahap 5 + follow-up. **Baru:** peta kosong ⇒ Tahap 5 + follow-up + template; peta berisi `follow_up` dan `template_whatsapp` menyala ⇒ hanya Tahap 5 | Hasil bergantung pada flag template |
| `tests/integration/tahap5-g5-06-izin-fitur-belum-menyala.test.ts` | (a) «GET /api/v1/permissions: tepat 13 izin Tahap 5 berpenanda (feature + featureEnabled:false) ditambah dua izin follow-up (flag follow_up, P108-6) dan tiga izin template (flag template_whatsapp, S-6)» (judul diperluas) | **Lama:** 15 izin berpenanda (13 + 2 follow-up). **Baru:** 18 (13 + 2 + 3); izin template `{feature: template_whatsapp, featureEnabled: false}`; izin lain tetap tanpa `feature` | S-6 |
| idem | (a) siklus flag Tahap 5 | **Lama:** hitungan penanda Tahap 5 dan follow-up. **Baru:** + hitungan penanda template (3 sebelum; 0 sesudah `template_whatsapp` ikut menyala); penanda Tahap 5 tetap 13 | Penanda template mengikuti flag-nya sendiri |
| idem | (d) statis «penanda memakai data server; klien tidak menebak» | **Lama:** tiga asersi isi kalimat (`API fiturnya menjawab 404`, `Fitur ini mati`, `tampilan terkait di inbox kosong`) dibaca dari `admin-forms.tsx`. **Baru:** `admin-forms.tsx` memakai `featureOffState(...)` (asersi baru) dan **ketiga asersi isi yang sama** dibaca dari kamus `src/components/feature-off-state.ts` — **kalimat Tahap 5 tidak berubah** | Kalimat tunggal dipecah per fitur (S-6/R3C-04) |
| `tests/unit/tahap6-followup-struktur-units.test.ts` | «izin follow-up (`followup.manage`, `followup.control`) tersedia DAN bertanda `feature: follow_up` sejak PR B2 (P108-6;» (judul diperluas) | **Lama:** jumlah izin berpenanda = 15; izin template `feature` `toBeUndefined`. **Baru:** 18; izin template `feature` `toBe("template_whatsapp")`; ditambah asersi tepat dua izin `follow_up` | S-6 |
| `tests/unit/tahap6-followup-view-units.test.ts` | «registri izin: followup.manage dan followup.control bertanda `feature: FLAG_FOLLOW_UP` (= follow_up); izin template bertanda `feature: FLAG_TEMPLATE_WHATSAPP`» (judul diubah) | **Lama:** baris registri izin template **tidak** memuat `feature:`. **Baru:** memuat `feature: FLAG_TEMPLATE_WHATSAPP` dan **tidak** memuat `FLAG_FOLLOW_UP`; konstanta `FLAG_TEMPLATE_WHATSAPP` ada | S-6; pemisahan flag (D-62) dijaga |
| `tests/unit/tahap6-followup-ui-statis-units.test.ts` | «baris status 'Follow-up otomatis' = 'simulasi' sejak PR C» (judul diubah) | **Lama:** `status` `toBe("dibuat")`. **Baru:** `toBe("simulasi")`, **bukan** `nyata`/`nyata_sebagian`, bukti memuat `docs/reports/tahap-6.md` dan berkasnya ada | Laporan Tahap 6 kini ada; naik dari "dibuat" |
| idem | «U-02: status follow-up otomatis = SATU kalimat yang sama di halaman /follow-up, entri 'Belum tersedia', dan baris Beranda» (judul diubah) | **Lama:** kalimat tunggal = "dibuat, belum diuji; hasil uji simulasi belum dilaporkan; belum terbukti nyata dengan Meta sungguhan"; baris Beranda `toBe("dibuat")`. **Baru:** kalimat tunggal = "Terbukti simulasi (Meta tiruan); belum terbukti nyata"; baris `toBe("simulasi")`; asersi lama «tanpa variasi ad hoc» **dipertahankan**; ditambah larangan sisa rumusan lama dan larangan «terbukti nyata» tak berkualifikasi, «lulus», «terhubung», «aktif»; baris template memakai rumusan yang sama | Satu rumusan di semua permukaan |
| idem | «entri template-followup menyebut kedua flag, UI follow-up (/follow-up) yang sudah dibuat» (judul diubah) | Asersi **tidak berubah**; hanya judul (catatan: «belum dibuat» kini merujuk skrip uji nyata, dulu laporan) | Teks entri "Belum tersedia" diperbarui |
| `tests/e2e/g5-peran-fitur.spec.ts` | «flag mati: 13 izin Tahap 5 + 2 izin follow-up + 3 izin template bertanda (teks)» (judul diubah) | **Lama:** lencana 13 + 2 (mati), 2 (flag Tahap 5 menyala), 13 + 2 (mati lagi). **Baru:** 13 + 2 + 3; 2 + 3 saat flag Tahap 5 menyala; 2 saat `template_whatsapp` juga menyala; 13 + 2 + 3 saat mati lagi; keterangan per fitur. Flag `template_whatsapp` dinyalakan **sementara** lalu dimatikan lagi (`afterAll`); asersi «tampilan terkait di inbox kosong» **tetap** untuk `labels_pipelines` | S-6 |
| `tests/e2e/golden-placeholders.spec.ts` | placeholder `G7` | **Lama:** judul `G7 — FU-1 terjadwal; …  [BELUM TERSEDIA — Tahap 6]`. **Baru:** `G7 (NYATA — Meta asli, nomor uji, staging HTTPS) — …  [BELUM TERSEDIA — Tahap 6]` dengan keterangan bahwa versi SIMULASI ada di `tahap6-g7-followup.spec.ts`. **Tetap `test.fixme` bertanda BELUM TERSEDIA** (penjaga baseline menuntut penanda itu) | Versi simulasi ada; versi nyata tetap placeholder jujur |

Tes baru milik PR C (tidak mengubah asersi lama): `tests/integration/tahap6-izin-template-penanda.test.ts`, `tests/unit/tahap6-izin-fitur-redaksi-units.test.ts`, `tests/e2e/tahap6-g7-followup.spec.ts` (+ pembantu `tests/e2e/run-followups.ts` dan data uji E2E tambahan di `tests/e2e/env.ts`/`prepare-db.ts`: tiga penerima uji sintetis), satu tes tambahan di `tests/unit/dashboard-module-status.test.ts` («(PR C, baru) status 'simulasi' pada kedua baris jujur»), satu blok tes unit baru di `tests/unit/tahap6-izin-fitur-redaksi-units.test.ts` untuk T6-O12 (peran bawaan tanpa izin Tahap 6), dan satu asersi tambahan di `tests/e2e/tahap6-followup-ui.spec.ts` (status tampil dengan rumusan tunggal).

### 6.2 Asersi lama yang diubah oleh PR P115-1/P115-2 (satu per satu)

Perilaku memang berubah hanya dua (ADR-0050): `PATCH /api/v1/follow-up/settings` kini mewajibkan `expectedVersion`, dan menghapus frasa bawaan mewajibkan konfirmasi eksplisit. Tes lama diubah seminimal mungkin (menambah token/pengakuan; maksud tes tidak berubah); tidak ada tes dihapus atau di-skip.

| Berkas | Tes | Lama → baru | Alasan |
|---|---|---|---|
| `tests/integration/tahap6-followup-layanan.test.ts` | `updateFollowUpSettings`: upsert patch parsial … frasa ternormalisasi | `updateFollowUpSettings(ctx, { optOutPhrases: [...] })` → ditambah `{ acknowledgeRemovedDefaults: DEFAULT_PHRASES }` | Mengganti seluruh daftar menghapus 11 frasa bawaan yang kini wajib diakui; asersi hasil, baris, dan audit before/after/changed tidak diubah |
| `tests/integration/tahap6-followup-api.test.ts` | tabel `OPS` (PATCH settings) untuk tes flag mati, izin, CSRF/Origin/401 | `body: { sendStartMinute: 420 }` → `{ …, expectedVersion: ANY_VERSION }` | Tanpa token route kini 400 `VALIDATION_ERROR` dan menutupi 404/403/401 yang diuji; token tidak pernah dinilai karena operasi ditolak sebelum layanan |
| idem | Super Admin tidak melewati gerbang flag | PATCH tanpa token → memakai `expectedVersion` dari GET/respons PATCH | PATCH sah kini butuh token; maksud tes tidak berubah |
| idem | S-4 urutan route TULIS (flag → validasi tipe dasar → izin) | `valid = { sendStartMinute: 420 }` → `+ expectedVersion` | Body "sah menurut skema" kini harus memuat token agar yang menjawab tetap izin (403) |
| idem | GET: bentuk persis kontrak | `settings` `toEqual(defaults)` → `toEqual({ ...defaults, version: settingsVersion(defaults) })` + pola 16 heks | `settings` kini memuat `version` |
| idem | PATCH: patch parsial … audit … frasa ternormalisasi | PATCH tanpa token, `p1.body` tanpa `version`, tanpa pengakuan → dengan token dari GET/respons, `p1.body` memuat `version`, "tanpa perubahan nyata" memeriksa 200 dan versi tetap, `p3` dengan pengakuan | Kontrak baru; sebagian asersi diperkuat, tidak ada yang dilemahkan |
| idem | PATCH tak sah (400 `FOLLOW_UP_SETTINGS_INVALID`; tipe salah/kunci ekstra 400 `VALIDATION_ERROR`) | `patch(body)` → `patch({ ...body, expectedVersion })` | Tanpa token yang sah, `VALIDATION_ERROR` menutupi `FOLLOW_UP_SETTINGS_INVALID`; kode galat yang diharapkan tidak berubah |
| `tests/unit/tahap6-followup-ui-statis-units.test.ts` | payload mutasi (jeda, opt-out, teks, aktivasi tim; PATCH pengaturan hanya field berubah) | `…"PATCH", …, patch)` → `…, body)` + `const body = { ...patch, expectedVersion: cur.version, … }` | PATCH kini membawa token (dan pengakuan bila perlu); `patch` tetap hanya field yang berubah |
| `tests/e2e/tahap6-followup-ui.spec.ts` | skenario 2: pengguna tanpa izin ditolak | PATCH `{ fu1OffsetMinutes: 130 }` → `{ expectedVersion: "token-basi-e2e", fu1OffsetMinutes: 130 }`, tetap diharapkan 403 | Tanpa token permintaan menjadi 400 sebelum pemeriksaan izin; maksud tes (403) tidak berubah |

## 7. Perubahan database dan migrasi

Migrasi **hanya maju**; tiga migrasi Tahap 6. **PR C: tanpa migrasi.** Rincian lengkap: [`../tahap-6/perubahan-database.md`](../tahap-6/perubahan-database.md).

| Migrasi | Isi | Sifat | Pengujian (simulasi) |
|---|---|---|---|
| **0023** `tahap6_template_whatsapp` (PR A) | satu tabel `whatsapp_templates`; dua kolom nullable `template_name`/`template_language` pada `messages`; CHECK `messages_template_shape`; dua indeks | expand-only, **dengan satu `ADD CONSTRAINT … CHECK` pada `messages` tanpa `NOT VALID`** (memindai tabel `messages` penuh; diakui di `perubahan-database.md`, bagian "Pelebaran CHECK pada `messages`"; **tidak diukur**; lihat T6-O07) | `tests/integration/tahap6-migrasi.test.ts`: DB kosong + snapshot data contoh SEBAGIAN 0000–0022 |
| **0024** `tahap6_followup_penjadwal` (PR B1) | enam tabel `follow_up_*` (pengaturan tunggal, aktivasi tim, teks berversi append-only, kendali chat, jadwal, langkah); trigger append-only teks; **pelebaran** dua CHECK `messages` (sumber `follow_up` pada pesan **keluar**) | expand-only **dengan satu pengecualian yang diakui:** `DROP`/`ADD CONSTRAINT` dua CHECK tanpa `NOT VALID` (memindai tabel `messages` penuh; **tidak diukur**, T6-O07; bila 0023 dan 0024 diterapkan dalam satu penerapan, tiga pemindaian penuh) | `tests/integration/tahap6-followup-migrasi.test.ts`: berkas SQL, jurnal, snapshot drizzle, DB kosong, snapshot sebagian 0000–0023 |
| **0025** `tahap6_followup_frasa_berhenti` (PR #113; D-66) | `SET DEFAULT` kolom `follow_up_settings.optout_phrases` (3 → 11 frasa) dan satu `UPDATE` bersyarat pada baris tunggal yang **masih persis tiga frasa lama** | maju saja; **bukan murni expand**: memuat `UPDATE` data yang sempit (baris yang diubah admin tidak disentuh; tanpa baris tidak ada yang disisipkan; T6-O08) | `tests/integration/tahap6-followup-migrasi.test.ts` bagian migrasi 0025 (tiga frasa lama naik; daftar kustom tidak disentuh; tanpa baris tetap tanpa baris) |

"Snapshot" = **data sintetis pada sebagian tabel**, bukan salinan data nyata dan bukan cuplikan lengkap semua tahap; **bukan** bukti atas seluruh data Tahap 1–5 (batas diakui di `perubahan-database.md`). Hak runtime (`db/grants.sql`) tidak diubah; `teone_app` tidak dapat `TRUNCATE` dan tidak dapat `UPDATE`/`DELETE` teks follow-up (trigger).

## 8. Kondisi environment

| Lingkungan | Kondisi |
|---|---|
| Development | Semua kode Tahap 6 ada; kedua flag **MATI**; tes dijalankan orkestrator pada database uji sekali pakai (bagian 4). Tes menyalakan flag **sementara** di database uji/E2E lalu mematikannya lagi |
| Staging | **TIDAK diubah; tidak ada uji staging** dan tidak ada rebuild/deploy untuk Tahap 6. Kedua flag mati. **D-50 butir (2)** (uji keselamatan nyata U11, U12/U12c, U13, U18; prompt §1 menambah U27, U28) **belum terpenuhi** ⇒ `follow_up` **tidak boleh** dinyalakan di staging. `template_whatsapp` tidak terikat D-50 butir (2) tetapi tetap tindakan pemilik/operator dengan prasyarat ADR-0045 §9.7 |
| Production | **Belum ada.** Menyalakan salah satu flag di production butuh keputusan pemilik tertulis (D-31) |

Tidak ada panggilan Graph API, tidak ada token atau akun Meta atau Halo AI yang dipakai, dan tidak ada konfigurasi channel, webhook, atau aplikasi Meta yang diubah oleh repositori ini; satu-satunya akses jaringan ke host Meta adalah pembacaan dokumentasi publik ([ADR-0045 §3](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md)). Tidak ada data pelanggan asli.

## 9. Temuan

Prioritas: kritis/tinggi/sedang/rendah. Status: Terbuka · Dicatat (batas jujur diterima, tidak dikerjakan) · Belum dikerjakan · Dikerjakan (hasil tes belum tercatat; menjadi Ditutup (simulasi) hanya bila hasil tercatat di bagian 4 dan 6) · Ditutup (simulasi) · Menunggu pemilik. **Tidak ada temuan kritis yang diketahui pembangun.** Daftar lengkap batas jujur ada di ADR-0045 §7, ADR-0046 §9.1, ADR-0047 §11, ADR-0048 §13; tabel ini memuat yang perlu keputusan atau tindakan.

| ID | Prioritas | Dampak | Bukti | Tindakan | PJ | Status |
|---|---|---|---|---|---|---|
| **P108-5** | Rendah | Pemeriksaan **riwayat** kill switch di titik komit tidak dijaga tes: dihapus pun tes terkait lulus karena penyapu lebih dulu membatalkan; regresi tidak terdeteksi CI | `docs/gates/audit-pr108-110-2026-12-27.md` §4 | Satu tes: kill switch menyala lalu dilepas di antara penyapu dan titik komit | Developer | **Belum dikerjakan** |
| **P110-2** | Rendah | Kalimat benar yang lazim ikut ditahan ("Batch 17 sudah full, batch 20 masih dibuka."; sisipan "pendaftarannya"): aman, tetapi menambah eskalasi ke admin | audit §5 | Tambah "full" dan sisipan "pendaftarannya"; ukur di uji nyata | Developer | **Belum dikerjakan** |
| **P110-3** | Rendah | Penerusan kode batch dari keputusan ke titik komit tidak dijaga tes: dilepas pun tes lulus | audit §5 | Satu tes pipeline: batch ditutup di antara keputusan dan komit | Developer | **Belum dikerjakan** |
| **P115-1** | Rendah (selesaikan **sebelum** flag `follow_up` menyala) | Dua pengelola membuka halaman pengaturan bersamaan dan masing-masing menambah frasa berhenti: frasa pengelola pertama hilang tanpa peringatan ("yang terakhir menang"); pelanggan tetap menerima follow-up (D-61) | `docs/gates/audit-pr115-2026-12-28.md` §4 (pemeriksaan per PR, **bukan audit gate**) | Tolak simpan bila pengaturan berubah sejak dibuka; minta muat ulang. **Dikerjakan** ([ADR-0050](../adr/0050-konkurensi-simpan-pengaturan-follow-up-token-versi-dan-konfirmasi-hapus-frasa-bawaan.md) §2.1–§2.3, §2.5; PR terpisah sesudah PR C (#118), tanpa migrasi): token versi berbasis isi, `expectedVersion` wajib di `PATCH`, 409 `FOLLOW_UP_SETTINGS_STALE`, halaman meminta muat ulang. Batas jujur: penolakan berlaku untuk perubahan **apa pun** pada keempat nilai (tanpa penggabungan otomatis; perilaku penggabungan lama berubah untuk HTTP; ADR-0050 §6 butir 2 dan 3). Hasil uji simulasi (29 Des 2026): reproduksi lewat HTTP dua pengelola (pengelola B dengan versi basi ditolak 409 tanpa tulis dan tanpa audit; sesudah muat ulang kedua frasa ada), PATCH serentak = tepat satu 200 dan satu 409, dan E2E dua konteks browser (skenario 2b) — semuanya lulus; mutasi terarah (cabut pemeriksaan versi; token tanpa frasa) tertangkap oleh 8 dan 6 tes yang gagal | Developer | **Ditutup (simulasi)** (hasil di bagian 4 dan 6), lalu menunggu verifikasi auditor |
| **P115-2** | Rendah (**sebelum** flag menyala) | Frasa berhenti bawaan (termasuk delapan frasa D-66) dapat dihapus dan disimpan tanpa peringatan; sesudahnya "stop" tidak tercatat opt-out | audit PR #115 §4 | Konfirmasi saat frasa bawaan akan dihapus. **Dikerjakan** ([ADR-0050](../adr/0050-konkurensi-simpan-pengaturan-follow-up-token-versi-dan-konfirmasi-hapus-frasa-bawaan.md) §2.4–§2.5): konfirmasi eksplisit di server (`acknowledgeRemovedDefaults`; 409 `FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED`; audit `removedDefaults`) dan konfirmasi inline di halaman, ditambah "Pulihkan frasa bawaan". **Bukan larangan**: D-61 tetap mengizinkan daftar diubah. Batas jujur: frasa bawaan yang dihapus dan dikonfirmasi tetap berakibat (pelanggan dan tombol template bertuliskan itu tidak tercatat opt-out; memulihkan tidak mencatat opt-out saat itu dan tidak menghentikan jadwal yang sudah ada; ADR-0050 §6 butir 7 dan 8). Hasil uji simulasi (29 Des 2026): matriks konfirmasi (tanpa pengakuan 409; pengakuan lengkap 200 + audit `removedDefaults`; sebagian 409; berlebih 200; non-bawaan tanpa pengakuan; bawaan yang sudah hilang tidak diminta lagi), akibat nyata penghapusan "stop" lewat webhook, dan E2E konfirmasi inline + "Pulihkan frasa bawaan" (skenario 2c) — semuanya lulus; mutasi terarah (cabut konfirmasi) tertangkap oleh 5 tes yang gagal | Developer | **Ditutup (simulasi)** (hasil di bagian 4 dan 6), lalu menunggu verifikasi auditor |
| **P115-3** | Rendah | Saat kill switch `follow_up` menyala, panel masih menulis "Siap"/"Aktif: FU-1 …" sampai pekerja membatalkan jadwal (± satu menit); pengiriman tertahan dengan benar | audit PR #115 §4 | Tampilkan keterangan kill switch di panel | Developer | **Belum dikerjakan** |
| **P115-4** | Rendah | Menyimpan teks baru pada tim yang sudah aktif langsung berlaku untuk langkah yang belum terkirim; tertulis di panduan §2 tetapi tidak di halamannya | audit PR #115 §4 | Satu kalimat di dekat tombol simpan bila tim aktif | Developer | **Belum dikerjakan** |
| **P115-5** | Rendah (dokumen) | Deskripsi PR #115 menulis "reaksi/stiker tidak membatalkan jadwal"; kode, ADR-0046 §6.1, dan panduan menyatakan **membatalkan** | audit PR #115 §4; `src/modules/follow-up/schedule.ts` (komentar), `hooks.ts` | Deskripsi PR #115 dikoreksi 29 Des 2026 | Developer | **Ditutup** |
| **P108-6** / **R-08** | Rendah | Izin follow-up tanpa penanda "Belum tersedia/Fitur belum menyala" | audit §4; ADR-0048 §7; ADR-0049 | Penanda `feature: follow_up` (B2) dan `feature: template_whatsapp` untuk izin template (C) | Developer | **Ditutup (simulasi)** — menunggu verifikasi auditor |
| **S-6 / R3C-04** | Rendah | Keterangan penanda satu kalimat untuk semua fitur (salah untuk template dan follow-up) | ADR-0048 §9 | Kamus redaksi per fitur (ADR-0049 §2.7) | Developer | **Ditutup (simulasi)** — menunggu verifikasi auditor |
| **S-5** | Rendah | `GET /api/v1/follow-up/teams` bersifat N+1 (kira-kira empat kueri per tim; ≈ 40 kueri untuk 10 tim per muat halaman) | ADR-0048 §13 butir 11 | Dibiarkan pada skala ≤ 10 tim; perbaikan bila perlu: satu kueri lalu rakit di memori | Developer | **Dicatat (batas jujur)** |
| **D-67-kolom** | Rendah | Kolom "Usulan default" D-67 di `docs/decisions.md` masih berbunyi "AI diam saja…", sedangkan kolom "Keputusan akhir" menetapkan eskalasi D-51 untuk tombol; yang berlaku adalah "Keputusan akhir" | ADR-0048 §9 | `docs/decisions.md` milik pemilik; PR ini tidak mengubahnya | Pemilik | **Menunggu pemilik** |
| **ADR-kepala** | Rendah | Kepala status ADR-0036, 0037, 0038, 0039, 0041, 0042, 0043 masih berbunyi "Diterima untuk implementasi … menunggu audit independen sebelum merge" dan ADR-0044 "Diusulkan … menunggu audit independen di sesi terpisah sebelum merge", padahal berkas-berkas itu sudah di `main` (diperiksa pada `origin/main`; ADR-0040 sudah diperbarui). Kepala ADR-0045, 0046, 0047 yang berbunyi "belum di-merge" dan "Dibuat, belum diuji" **sudah dikoreksi di PR ini** (sudah di-merge; penunjuk ke laporan ini untuk status terbaru) dan ADR-0048 kini "diajukan sebagai PR #115" | kepala berkas ADR | Usulan sweep status ADR-0036..0044 (pola G4I-22) pada PR dokumen terpisah; PR ini tidak mengubah kepala ADR sebelum Tahap 6 | Developer | **Belum dikerjakan** (usulan; ADR-0045..0048 dikoreksi di PR ini) |
| **T6-O01** | **Tinggi** (menahan flag) | Tidak ada bukti nyata: uji nyata dengan nomor uji (template di luar jendela; FU-1 → batal; AI Off; kill switch) **belum ada**, dan syarat **D-50 butir (2)** belum terpenuhi | bagian 3.5; prompt §1, §15 | Pemilik/operator menjalankan daftar uji (ADR-0045 §11, ADR-0046 §12, ADR-0047 §12) **sebelum** `follow_up` menyala di staging | Pemilik/Operator | **Belum dapat diuji** |
| **T6-O02** | Sedang | Bentuk payload tombol balasan cepat "Berhenti" dari Meta **belum teruji nyata**; opt-out bergantung pada teks tombol (P108-4); perilaku D-67 (opt-out dicatat **dan** diteruskan ke admin lewat D-51) hanya terbukti pada fixture | `tahap6-followup-tombol-template.test.ts`, `tahap6-followup-tombol-d51.test.ts` | Uji nyata dengan template bertombol pada nomor uji | Pemilik/Operator | **Belum dapat diuji** |
| **T6-O03** | Rendah | Tampilan (fokus, `aria-live`, kontras, keterangan penanda) belum dinilai pada pembaca layar dan peramban nyata | ADR-0048 §13 butir 9, 13; ADR-0049 §6 butir 6 | Tinjau di staging oleh pemilik/operator | Pemilik/Operator | **Belum dapat diuji** |
| **T6-O04** | Rendah | Daftar uji nyata Tahap 6 tersebar di tiga ADR; runbook untuk operator dibutuhkan sebelum uji nyata | bagian 3.5; [`../tahap-6/runbook-uji-nyata.md`](../tahap-6/runbook-uji-nyata.md) | Runbook disusun (satu daftar berurutan tanpa butir ganda; uji keselamatan D-50 butir (2) paling dulu; kolom hasil, penguji, dan tanggal kosong). Menjalankannya bukan tugas developer. Skrip otomatis **tidak** dibuat | Developer (susun) / Pemilik dan operator (jalankan) | **Runbook ada; belum pernah dijalankan** dan belum disetujui (bukan "selesai" dan bukan hasil uji); temuan ini tetap **terbuka** sampai uji nyata dijalankan dan dinilai auditor |
| **T6-O05** | Sedang | **ASUMSI** terbuka menunggu pemilik (bagian 10) — termasuk margin 5 menit, toleransi 60 menit, aturan "perlu ditinjau", hasil gagal/tidak pasti ⇒ FU-2 dilewati, batas D-29 menghitung `ai` + `follow_up`, D-08, dan penyimpangan `followup.manage` global dari prompt §11 (usulan; belum ada ID keputusan) | ADR-0046 §9.2; ADR-0049 §2.1 | Pemilik mengonfirmasi atau mengoreksi; margin dan toleransi tampil bertanda **ASUMSI** di halaman `/follow-up` | Pemilik | **Menunggu pemilik** |
| **T6-O06** | Sedang | Audit independen Gate 6 **belum dijalankan**; tinjauan agen AI B1/B2 yang menutup temuan (KRM-*, R-*, DAI-*, T6-R*, S-*, U-*, D-R*) **bukan** audit | `tahap-6/tinjauan-internal-b1.md`; ADR-0048 (revisi sesudah tinjauan) | Jalankan audit Gate 6 di sesi terpisah | Auditor | **Menunggu audit** |
| **T6-O07** | Sedang | Migrasi **0023** (`messages_template_shape`, satu `ADD CONSTRAINT … CHECK`) dan **0024** (`DROP`/`ADD` dua CHECK `messages_source` dan `messages_direction_source`) menambah `CHECK` pada `messages` **tanpa `NOT VALID`**: PostgreSQL memindai tabel `messages` penuh dan menahan kunci; bila keduanya diterapkan sekaligus, tiga pemindaian penuh. Durasi **tidak diukur** (preseden 0004/0014; DAI-03). Migrasi **0025** tidak relevan (`SET DEFAULT` dan satu `UPDATE` pada tabel pengaturan tunggal; tidak menyentuh `messages`) | `drizzle/0023_tahap6_template_whatsapp.sql`, `drizzle/0024_tahap6_followup_penjadwal.sql`; `perubahan-database.md` | Ukur pada salinan data sebelum production; atau `NOT VALID` + `VALIDATE` terpisah | Developer/Operator | **Dicatat (batas jujur)** |
| **T6-O08** | Rendah | Migrasi 0025 memuat satu `UPDATE` data (bukan murni expand-only) — sempit dan bersyarat | `drizzle/0025_tahap6_followup_frasa_berhenti.sql`; bagian 7 | Diakui; auditor memeriksa bahwa hanya baris tunggal berisi tepat tiga frasa lama yang berubah | Auditor | **Dicatat** |
| **T6-O09** | Sedang | Deteksi opt-out **sempit** (seluruh pesan = satu frasa + ≤ 3 kata pengisi): pelanggan yang meminta berhenti dengan kalimat lain dapat menerima FU-1/FU-2 dan berulang pada tiap balasan AI sampai admin menandai manual (bertentangan dengan bunyi D-61 pada kasus itu) | ADR-0047 §3, §11 | Diterima sebagai pertukaran dengan positif palsu; mitigasi: tambah frasa lewat pengaturan, opt-out manual dari inbox; tinjau setelah uji nyata | Pemilik | **Dicatat (batas jujur)** |
| **T6-O10** | Sedang | Urutan kunci percakapan → jadwal → langkah adalah rancangan searah, **bukan** jaminan tanpa deadlock; antrean masuk yang sedang diproses/dikarantina tetap tidak terlihat saat titik komit; celah `preSend` → Meta tetap ada | ADR-0046 §9.1 butir 3, 14, 18 | Diakui; diuji pada skenario yang ada; auditor menilai | Auditor | **Dicatat (batas jujur)** |
| **T6-O11** | Rendah | Konfigurasi AI (`ai_answers`, agent dinonaktifkan, kill switch `ai_reply`) **tidak** menghentikan follow-up terjadwal (D-65); pelanggan yang membalas saat AI mati harus dijawab admin | ADR-0046 §9.1 butir 17; panduan-follow-up §5 | Catatan operator wajib sudah tertulis; hentikan lewat kill switch `follow_up`/global | Pemilik/Operator | **Diputuskan (D-65)**; dicatat |
| **T6-O12** | Rendah | Semula tidak ada tes yang mengunci bahwa **peran bawaan** (Manajer, Admin Admisi/Hotline/Kemitraan) tidak memuat izin Tahap 6 (prompt §11, ADR-0049 §2.3); penambahan izin Tahap 6 ke peran bawaan di masa depan tidak akan gagal di CI | pencarian `tests/` untuk `DEFAULT_ROLES` (sebelumnya hanya `tahap5-units.test.ts`, untuk izin Tahap 5); kini `tests/unit/tahap6-izin-fitur-redaksi-units.test.ts`, blok «@tahap-6 ADR-0049 default menolak: peran bawaan TIDAK memuat izin Tahap 6 (T6-O12)» | Tes unit ditambahkan (orkestrator, PR C): tidak ada grant `template.*`, `followup.*`, maupun `template_followup.manage` pada `DEFAULT_ROLES`. **Batas:** tes hanya membaca definisi bawaan (dipakai pada instalasi baru); peran yang sudah ada di database tidak diperiksa | Developer | **Ditutup oleh tes itu** — status **Dibuat, belum diuji** sampai hasil yang diisi orkestrator di bagian 4 mencatat lulus; menunggu verifikasi auditor |

**Temuan tinjauan agen AI yang ditutup** (bukan audit independen): B1 — seluruh butir ber-ID di [`tinjauan-internal-b1.md`](../tahap-6/tinjauan-internal-b1.md) ditutup **Diperbaiki (simulasi)** atau dicatat sebagai **BATAS JUJUR** (DAI-03, KRM-04, T6-R4) atau **DOKUMEN** (R-06; R-08 kini ditutup oleh B2 dan C); B2 — temuan S-/U-/D-R putaran 1 diperbaiki atau dicatat di [ADR-0048](../adr/0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md) (pembuka, §9, §11, §13); S-6 ditutup di PR ini. Penutupan = **simulasi**, **menunggu verifikasi auditor**.

## 10. Asumsi yang dipakai (rujuk `docs/decisions.md`)

**Keputusan pemilik yang dipakai:** **D-06** (FU-2 target T+23 jam; di luar jam kirim ⇒ slot terakhir sebelum T+24 jam − 30 menit) dan **D-07** (jarak minimum 3 jam; lebih dekat ⇒ FU-1 dilewati) — diputuskan 26 Des 2026 · **D-58** (FU-1 = T+2 jam) · **D-59** (jam kirim 08.00–21.30 WIB) · **D-60** (follow-up untuk percakapan yang dipegang Tim Admisi/Kemitraan; teks diisi pemilik per tim; tanpa teks tidak dapat diaktifkan) · **D-61** (opt-out; daftar kata sempit; tanpa pesan konfirmasi) · **D-62** (pemisahan flag `template_whatsapp`/`follow_up`) · **D-63** (follow-up hanya sesudah balasan AI) · **D-64** (FU-1 di luar jam kirim ditunda ke jam buka berikutnya) · **D-65** (konfigurasi AI tidak menghentikan follow-up terjadwal; wajib di panduan operator) · **D-66** (delapan frasa opt-out bawaan tambahan) · **D-67** (tombol "Berhenti": opt-out dicatat **dan** diteruskan ke admin lewat D-51). D-67 ditulis pemilik 28 Des 2026; penyelarasan kolom "Usulan default" di `decisions.md` menunggu pemilik (bagian 9). **D-05** (echo membatalkan; Tahap 3), **D-15** (hanya janji waktu pada pesan eskalasi; **larangan harga/jadwal/tautan/janji waktu pada teks follow-up** bersumber dari prompt Tahap 6 §6, yang mengacu D-15 — D-15 sendiri tidak mengatur teks follow-up), **D-29** (batas pengiriman otomatis; ASUMSI nilai 20/jam), **D-31**, **D-42**, **D-50**, **D-51** dirujuk di ADR.

**ASUMSI tersisa (belum disahkan pemilik; tampil bertanda di kode/UI/dokumen)** — daftar lengkap dan satu-satunya sumber: **ADR-0046 §9.2**:

- Margin akhir jam kirim **5 menit** dan toleransi keterlambatan langkah **60 menit** (kode; tampil bertanda **ASUMSI** di halaman `/follow-up`).
- Sewa klaim **2 menit** dan jatah percobaan **3** (kode).
- Tafsiran D-06: FU-2 = slot sah terakhir ≤ target T+23 jam, termasuk **pita sempit sebelum jam buka** (belum ada di tabel contoh).
- Tafsiran D-60: tim pemegang = `conversations.team_id`, diaktifkan eksplisit per tim; sistem tidak memverifikasi Admisi/Kemitraan.
- Pelanggan reaksi/stiker/lampiran **membatalkan** jadwal (§6.1).
- Percakapan **"perlu ditinjau"** tidak menerima follow-up (prompt §7 menandainya ASUMSI).
- Hasil kirim **gagal/tidak pasti ⇒ FU-2 dilewati**.
- Batas pengiriman otomatis **D-29**: follow-up memakai nilai `ai_reply_limit_per_hour` yang sama dan menghitung `ai` + `follow_up` (jalur AI menghitung `ai` saja).
- Pencabutan opt-out hanya memajukan batas pemindaian historis (`opt_out_revoked_at`).
- **`followup.manage` global (usulan, belum ada ID keputusan di `docs/decisions.md`):** prompt Tahap 6 §11 berbunyi "Semua izin bercakupan channel", tetapi `followup.manage` bersifat global (`channelScoped: false`) karena pengaturan, teks per tim, dan aktivasi tim tidak punya cakupan channel (ADR-0049 §2.1, §6 butir 2). Ini penyimpangan yang diakui dan **bukan keputusan final**; **usul pemilik: konfirmasi**, termasuk apakah perlu dibatasi per tim.
- **D-08**: skenario hingga 72 jam **ASUMSI, tidak aktif saat go-live** (D-08 masih **Terbuka**).
- Asumsi template (ADR-0045 §8): `TEMPLATE_MAX_SYNC_AGE_HOURS` = 24 jam (bukan keputusan pemilik), `PARAM_MAX_LEN` = 512, aturan karakter parameter, `SYNC_MAX_PAGES` = 30, alasan AI Off saat template manual terkirim = `admin_membalas`, daftar komponen yang didukung.
- Pembuatan dan pengajuan template dilakukan pemilik di Meta Business Manager (prompt §3).

## 11. Bukti bahwa nomor operasional dan Halo AI tidak diubah

- **Tidak ada panggilan Graph API, tidak ada token atau akun Meta atau Halo AI yang dipakai, dan tidak ada konfigurasi channel, webhook, atau aplikasi Meta yang diubah oleh repositori ini**; satu-satunya akses jaringan ke host Meta adalah pembacaan dokumentasi publik ([ADR-0045 §3](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md)); semua data uji sintetis (nomor `1555…` dari fixture runtime, nama "CONTOH"). TE One memakai aplikasi Meta miliknya sendiri.
- **Guard CI (G1–G3 aktif lokal dan di CI; G4/G5 hanya di CI)**: `scripts/guard-operational.mjs` menolak penanda operasional di seed/fixture/config/test (G1), nomor berakhiran 6 digit nomor Admisi/Hotline (G2), dan nomor telepon lengkap apa pun (G3); G4/G5 (hash nomor dan ID Meta) bergantung rahasia CI. Hasil guard: lokal (29 Des 2026, kepala PR C): lulus, 937 berkas dipindai, aturan G1–G3 aktif; G4/G5 tidak aktif secara lokal karena rahasia hash tidak ada di mesin pengembang (peringatan tercetak). Di CI GitHub (commit `0a7b4cf`, job "Lint · Typecheck · Guard · Secret scan"): **lulus, 937 berkas dipindai, 3 hash nomor operasional dan 6 hash ID Meta diperiksa** (G4/G5 aktif); job yang sama success pada kedua run dan pada kepala cabang `cefdc97`. Hash tidak ditulis di sini (hanya jumlahnya). Berkas Tahap 6 di laporan dan dokumen hanya memuat konvensi akhiran seperti di AGENTS.md; **tidak ada nomor lengkap atau ID Meta operasional**.
- **Penolakan di server untuk channel operasional (Admisi/Hotline)**, dengan lokasi kode dan tes:
  - Sinkron template: `src/modules/templates/service.ts` (`CHANNEL_OPERASIONAL`; `WABA_OPERASIONAL` bila WABA yang sama dipetakan ke channel operasional) — `tests/integration/tahap6-sinkron-template.test.ts`: «channel operasional → 403 CHANNEL_OPERASIONAL; channel arsip → 400 CHANNEL_ARCHIVED» dan «WABA yang JUGA dipakai channel operasional → 403 WABA_OPERASIONAL».
  - Kirim template: `src/modules/inbox/actions.ts` (`sendTemplateToConversation`: penolakan `CHANNEL_OPERASIONAL` pada channel percakapan; penjaga `WABA_OPERASIONAL` hanya ada pada jalur sinkron di atas, bukan pada jalur kirim) — `tests/integration/tahap6-kirim-template.test.ts`: «channel operasional → 403 CHANNEL_OPERASIONAL; channel arsip → 400 CHANNEL_ARCHIVED».
  - **Catatan transparansi (kode mati):** fungsi `channelBlocksTemplates` di `src/modules/templates/service.ts` hanya **didefinisikan** dan **tidak dipanggil** di kode produk maupun tes (diperiksa dengan pencarian pada `src` dan `tests`); ia **bukan** titik penolakan dan tidak dirujuk sebagai bukti. Titik penolakan yang nyata adalah dua baris di atas.
  - Penjadwalan follow-up: `src/modules/follow-up/schedule.ts` (`channel_operasional`) — `tests/integration/tahap6-followup-jadwal.test.ts`: «channel_operasional: channel bertanda operasional tidak pernah dijadwalkan (AGENTS §3.1)».
  - Pengiriman follow-up (titik komit): `src/modules/follow-up/runner.ts` (`channel_operasional`) — `tests/integration/tahap6-followup-runner.test.ts`: «channel ditandai operasional sesudah jadwal lahir ⇒ langkah dilewati 'channel_operasional'».
- **Batas jujur:** `WABA_OPERASIONAL` hanya mengenali WABA yang **dipetakan** ke channel operasional di database TE One (ADR-0045 §7); larangan AGENTS.md §3.1 dan guard CI tetap berlaku untuk sisanya. Penanda `isOperational` pada channel diisi manusia (Super Admin); penjaga tidak menebaknya dari nomor.
- Menyalakan flag tidak menyentuh Admisi/Hotline: follow-up **tidak pernah** dijadwalkan atau dikirim di channel operasional dan template **tidak pernah** disinkronkan atau dikirim dari channel itu. Uji nyata dilakukan di channel uji (Kemitraan, kandidat D-03) dan **bukan** oleh developer.

## 12. Prasyarat tahap berikutnya

1. **PR #115 (B2) sudah di-merge pemilik** (29 Des 2026); PR C dibuka dari `main` terbaru (prompt §17). Jangan merge sendiri.
2. **Audit independen Gate 6 di sesi terpisah** (prompt auditor di `GATE-CHECKLIST.md` bagian G); keputusan gate di `docs/gates/gate-6.md`; baru setelah itu tag `tahap-6-diterima` dan backup database titik-kembali (AGENTS.md §2.4). Kolom "Hasil" CCP 6.1–6.6 diisi auditor.
3. **Uji nyata oleh pemilik/operator** (bukan developer) sesuai daftar [ADR-0045 §11](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md), [ADR-0046 §12](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md), [ADR-0047 §12](../adr/0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md), dan panduan [`panduan-template.md`](../tahap-6/panduan-template.md)/[`panduan-follow-up.md`](../tahap-6/panduan-follow-up.md), termasuk bentuk payload tombol "Berhenti" dan perilaku D-67. Golden **G7 NYATA** tetap placeholder sampai itu. Runbook uji nyata **ada** ([`../tahap-6/runbook-uji-nyata.md`](../tahap-6/runbook-uji-nyata.md); T6-O04) tetapi **belum pernah dijalankan** dan belum disetujui; skrip otomatis **Belum dibuat**.
4. **D-50 butir (2)** (uji keselamatan nyata) **harus selesai sebelum `follow_up` dinyalakan di staging**. `follow_up` di production hanya dengan keputusan pemilik tertulis (D-31).
5. **Langkah menyalakan flag (pemilik/operator, Super Admin; bukan developer):** (a) prasyarat per flag: `template_whatsapp` — channel uji (bukan Admisi/Hotline), koneksi **terverifikasi** terhadap endpoint Meta asli, penerima uji terdaftar, izin `template.*` diberikan eksplisit, `follow_up` tetap mati; `follow_up` — D-50 butir (2) terpenuhi, worker terpisah berjalan, tim uji punya teks FU-1/FU-2 sah dan diaktifkan, izin `followup.*` diberikan eksplisit; (b) nyalakan lewat halaman **Feature flag** (teraudit); (c) periksa bahwa penanda "Fitur belum menyala" pada izin hilang dan menu/panel sesuai; (d) kapan saja dapat dihentikan: kill switch `follow_up`/global, matikan flag. Rincian: [`README`](../tahap-6/README.md) bagian "Menyalakan".
6. **Keputusan pemilik yang masih terbuka:** konfirmasi ASUMSI (bagian 10), **D-08**, penyelarasan kolom D-67 di `decisions.md`, konfirmasi penyimpangan `followup.manage` global dari prompt §11 (usulan; belum ada ID keputusan; ADR-0049 §2.1), dan apakah `followup.manage` perlu dibatasi per tim (ADR-0049 §6 butir 2).
7. **Temuan terbuka yang disarankan selesai lebih dulu** (saran `docs/gates/audit-pr115-2026-12-28.md` §6; keputusan urutan ada pada pemilik): P115-1 dan P115-2 **sebelum** `follow_up` menyala (menyangkut permintaan berhenti pelanggan, D-61/D-66) — **dikerjakan sebagai PR terpisah sesudah PR C (#118)** (cabang `tahap-6-p115-1-2-pengaturan`, [ADR-0050](../adr/0050-konkurensi-simpan-pengaturan-follow-up-token-versi-dan-konfirmasi-hapus-frasa-bawaan.md); status **Dikerjakan**, menjadi **Ditutup (simulasi)** hanya bila hasil tes tercatat di laporan bagian 4 dan 6, lalu menunggu verifikasi auditor), bukan oleh PR C ini; P110-2 dan P110-3 sebelum uji logika AI (D-50 butir 3); P115-3, P115-4, P108-5 sesuai prioritas pemilik. **P110-2, P110-3, P115-3, P115-4, dan P108-5 belum dikerjakan.**
8. **Tidak dimulai oleh laporan ini:** Tahap 7 (UAT, Feb 2027) menunggu keputusan Gate 6.

## 13. Pemetaan uji minimum prompt §15 → tes

"Penuh" = tercakup oleh tes simulasi yang disebut; **"Sebagian"** = hanya sebagian perilaku tercakup (alasannya ditulis). Tidak ada baris yang berstatus nyata. Tes bertag `@tahap-6`, **kecuali** asersi izin lama di `tests/e2e/g5-peran-fitur.spec.ts` (dirujuk di bagian 13.4) dan `tests/integration/tahap5-g5-06-izin-fitur-belum-menyala.test.ts` yang bertag `@tahap-5` (diperiksa dengan pencarian tag pada berkasnya).

### 13.1 Template

| Butir §15 | Berkas tes dan fragmen judul | Cakupan |
|---|---|---|
| Hanya APPROVED milik WABA channel yang dapat dipilih dan terkirim; status berubah setelah dipilih ⇒ ditolak saat kirim | `tests/integration/tahap6-kirim-template.test.ts`: «PENDING/REJECTED/PAUSED/DISABLED, tidak didukung, hilang di Meta, WABA lain, dan id tak dikenal → 409 dengan kode tepat»; «status berubah menjadi bukan APPROVED SETELAH dipilih → ditolak saat kirim». `tests/e2e/tahap6-template.spec.ts`: «status template berubah setelah dipilih (PAUSED di Meta, disinkronkan admin lain)» | Penuh (simulasi) |
| Parameter kurang/kosong ⇒ ditolak | `tests/integration/tahap6-kirim-template.test.ts`: «parameter kurang/lebih/kosong/spasi di tepi/baris baru/tab/4 spasi berurutan/>512/header tak sesuai/karakter kontrol & tak terlihat → 400 TEMPLATE_PARAMETER_TIDAK_VALID»; «param_spec dimanipulasi KECIL» | Penuh (simulasi) |
| Di luar jendela 24 jam: teks bebas ditolak, template boleh | `tests/integration/tahap6-kirim-template.test.ts`: «di luar jendela: teks bebas ditolak WINDOW_CLOSED tetapi template terkirim». `tests/e2e/tahap6-template.spec.ts`: «percakapan di LUAR jendela 24 jam: teks bebas diblokir» | Penuh (simulasi); perilaku jendela di Meta nyata **Belum dapat diuji** |
| Penerima di luar daftar uji (non-production) ⇒ ditolak | `tests/integration/tahap6-kirim-template.test.ts`: «penerima di luar daftar penerima uji (non-production) → 403 RECIPIENT_NOT_ALLOWED» | Penuh (simulasi) |
| Kirim ganda (klik dua kali, retry jaringan) ⇒ satu pesan | `tests/integration/tahap6-kirim-template.test.ts`: «klik ganda: 8 permintaan paralel dengan kunci sama → TEPAT 1 POST dan 1 pesan». `tests/e2e/tahap6-template.spec.ts`: «klik kirim dua kali cepat → satu POST» | Penuh (simulasi) |
| Hasil tidak pasti ⇒ rekonsiliasi, tidak ada retry | `tests/integration/tahap6-kirim-template.test.ts`: «Meta: $mode → status $status ($category); TEPAT 1 POST; klik ulang, pemeliharaan, dan rekonsiliasi tidak mengirim lagi»; «rekonsiliasi: status webhook yang membawa kunci idempotensi» | Penuh (simulasi); hasil tidak pasti nyata **Belum dapat diuji** |
| Pengguna tanpa izin ⇒ ditolak di server | `tests/integration/tahap6-izin-template.test.ts`: «tanpa izin template.send → 403 (percakapan terlihat)»; «percakapan tidak terlihat → 404»; «penolakan eksplisit per pengguna MENGALAHKAN izin peran». `tests/e2e/tahap6-template.spec.ts`: «pengguna TANPA izin template.*» | Penuh (simulasi) |
| (Tambahan) flag `template_whatsapp` mati ⇒ 404 sebelum izin; independen dari `follow_up` | `tests/integration/tahap6-flag-terpisah.test.ts`: «template_whatsapp mati dan follow_up menyala (lewat API Super Admin)»; `tests/integration/tahap6-izin-template.test.ts`: «untuk SETIAP izin template yang dipegang (view/sync/send) operasinya 404 FEATURE_DISABLED» | Penuh (simulasi) |

### 13.2 Follow-up

| Butir §15 | Berkas tes dan fragmen judul | Cakupan |
|---|---|---|
| FU-1/FU-2 sesuai aturan waktu; FU-2 bergeser ke slot terakhir yang sah; tabel contoh ≥ 10 kasus (lewat tengah malam, batas jam kirim, jarak < 3 jam) | `tests/unit/tahap6-followup-timing-units.test.ts`: «tabel memuat lebih dari 14 kasus dan mencakup setiap alasan lewati perencanaan»; «FU-2 adalah slot sah TERAKHIR ≤ T+23j». `tests/integration/tahap6-followup-jadwal.test.ts`: «aturan waktu bawaan (08.00–21.30, FU-1 = T+2j)». Dokumen: `docs/tahap-6/tabel-contoh-aturan-waktu.md` | Penuh (simulasi); **jam kirim yang melintasi peralihan DST tidak tercakup** (tidak didukung) |
| Setiap pemicu pembatalan §7 ⇒ 0 follow-up, satu tes masing-masing | `tests/integration/tahap6-followup-batal-percakapan.test.ts`: pelanggan membalas «pelanggan mengirim $label ⇒ jadwal batal 'pelanggan_membalas'»; admin «admin membalas TEKS ⇒ 'admin_membalas'»; echo «echo BARU (webhook echo nyata) ⇒ 'echo_hp'»; AI Off «AI Off oleh admin (aksi»; pengalihan tim «assignConversation mengganti tim», «transferConversation ke tim lain (D-22)»; perlu ditinjau «tanda BENAR-BENAR ditulis (mengembalikan true) ⇒ 'perlu_ditinjau'». `tests/integration/tahap6-followup-batal-kontrol.test.ts`: opt-out, jeda, kill switch (global, channel, fitur, chat), dan flag dimatikan (lihat CCP 6.1); tim dinonaktifkan «setTeamFollowUpEnabled(false) ⇒ SEMUA jadwal aktif tim itu batal 'tim_dinonaktifkan'» | Penuh (simulasi) |
| Kondisi berubah tepat sebelum kirim (kill switch, AI Off, pelanggan membalas, jendela tertutup) ⇒ tidak kirim | `tests/integration/tahap6-followup-runner.test.ts`: «balapan: $label SETELAH komit dan SEBELUM kirim ⇒ 0 POST»; «jendela: now = batas − 1 menit ⇒ FU-2 terkirim; now = batas (T + 23j 30m) ⇒ FU-2 DILEWATI 'jendela_tertutup'» | Penuh (simulasi); **Sebagian** terhadap Meta nyata: celah `preSend` → Meta tetap ada (ADR-0046 §9.1 butir 3) |
| Dua worker + restart ⇒ 0 duplikat | CCP 6.3 | Penuh (simulasi); bukan dua proses produksi |
| Zona waktu server berbeda ⇒ hasil sama | `tests/unit/tahap6-followup-timing-units.test.ts`: «tabel contoh DAN sapuan menghasilkan ISO yang sama persis di bawah TZ». `tests/integration/tahap6-followup-runner.test.ts`: «TZ proses ∈ {UTC, Asia/Jakarta, America/Los_Angeles}» | Penuh (simulasi); zona/ICU server nyata **belum diverifikasi** |
| History, echo, dan webhook duplikat tidak membuat jadwal | `tests/integration/tahap6-followup-batal-kontrol.test.ts`: «history masuk: jadwal aktif TIDAK berubah sama sekali»; «echo dari HP: tidak membuat jadwal baru»; «webhook pelanggan GANDA (wamid sama dikirim dua kali)». `tests/integration/tahap6-followup-batal-percakapan.test.ts`: «history MASUK (kontrak inti #3)» | Penuh (simulasi) |
| Menyalakan flag tidak membuat jadwal untuk percakapan lama | `tests/integration/tahap6-followup-jadwal.test.ts`: «empat percakapan sudah dibalas AI SEBELUM flag menyala». `tests/integration/tahap6-followup-layanan.test.ts`: «mengaktifkan KEMBALI tidak menghidupkan jadwal yang sudah batal dan tidak membuat jadwal untuk percakapan lama» | Penuh (simulasi) |
| Opt-out ⇒ tidak pernah terkirim; pencabutan teraudit | `tests/integration/tahap6-followup-batal-kontrol.test.ts`: «mencabut ⇒ audit opt_out_revoked, jadwal lama TIDAK hidup»; «opt-out berlaku SAMPAI dicabut walau pelanggan menulis lagi»; `tests/integration/tahap6-followup-perbaikan.test.ts`: «opt-out pelanggan (webhook) → dicabut admin → balasan AI berikutnya MELAHIRKAN jadwal baru» | Penuh (simulasi); **deteksi sempit**: kalimat di luar daftar tidak terdeteksi (T6-O09); tombol "Berhenti" nyata **Belum dapat diuji** (T6-O02) |
| Isi yang memuat harga/tautan/tanggal/janji waktu ⇒ ditolak saat disimpan | `tests/integration/tahap6-followup-layanan.test.ts`: «ditolak 400, pesan menyebut kategori dan tidak mengutip isi». `tests/unit/tahap6-followup-text-units.test.ts`: «harga, tautan, tanggal, janji waktu, kontak, penanda ⇒ DITOLAK saat disimpan dan saat komit» | **Sebagian**: pemeriksa heuristik regex; kategori yang tidak diperiksa (status pendaftaran, persyaratan, sinonim, penyamaran) tercatat di ADR-0047 §5 |
| Regresi: dengan flag `follow_up` mati, perilaku Tahap 1–5 identik | lihat bagian 6 | Penuh (simulasi) pada skenario yang diuji; "identik" menyeluruh **tidak dibuktikan** |
| Golden **G7 SIMULASI** berjalan; versi nyata tetap placeholder berlabel | Bagian 13.3 | Simulasi; nyata **Belum dapat diuji** |
| Uji nyata dengan nomor uji (4 butir) | — | **Belum dapat diuji** |

### 13.3 Golden E2E G7 (SIMULASI)

**GATE-CHECKLIST bagian B, G7:** "FU-1 terjadwal; peserta membalas → jadwal lama dibatalkan; AI Off → tidak ada follow-up terkirim". **Versi SIMULASI** (Tahap 6 PR C): `tests/e2e/tahap6-g7-followup.spec.ts` (tag `@tahap-6`; server produksi `next start`, browser Chromium, webhook bertanda tangan, database nyata, **Meta tiruan** `mock-graph-server`, **jam simulasi**) dengan pembantu `tests/e2e/run-followups.ts` yang memanggil fungsi produksi (`runDueFollowUps`, `scheduleFollowUpAfterAiReply`) dengan `now` pilihan spec. Tiga peserta uji sintetis (CONTOH) di daftar penerima uji. Skenario:

- «1) KONTROL POSITIF: balasan AI → jadwal FU-1/FU-2 terjadwal (API + panel)» — runner pada jam simulasi sesudah jatuh tempo FU-1 ⇒ **tepat satu** follow-up ke mock; pesan tercatat sumber `follow_up`; audit `follow_up.committed` tanpa isi chat. (Kontrol: tanpa ini 0 pesan tidak membuktikan apa pun.)
- «2) PESERTA MEMBALAS: jadwal FU-1/FU-2 → pelanggan membalas lewat webhook → jadwal dibatalkan 'Pelanggan membalas' (API + panel)» — runner sesudah jatuh tempo ⇒ 0 follow-up.
- «3) AI OFF: jadwal FU-1/FU-2 → admin menekan 'Matikan AI' → jadwal dibatalkan 'AI dimatikan' (API + panel)» — runner sesudah jatuh tempo ⇒ 0 follow-up.
- «4) HITUNGAN AKHIR: total follow-up yang diterima mock untuk ketiga peserta = 1» — hanya kontrol positif; semua penerima ada di daftar uji; audit pembatalan tanpa isi chat.

**Yang nyata di spec ini:** ingest webhook dan hook pembatalan, tombol "Matikan AI" di UI inbox, pembuatan jadwal oleh `scheduleFollowUpAfterAiReply`, runner (klaim, titik komit, `preSend`, kirim ke mock, penutupan, audit), API status dan panel. **Yang disimulasikan atau dibatasi (jujur):** (1) balasan AI **disemai lewat SQL** (pipeline AI nyata → jadwal dibuktikan tes integrasi `tahap6-followup-jadwal.test.ts`, bukan di sini); (2) **tidak ada worker berdenyut** di E2E — runner dijalankan eksplisit dengan **jam simulasi** (jatuh tempo FU-1 dari database + 1 menit), sehingga hasil tidak bergantung pada jam dinding maupun zona waktu proses; (3) pemeriksaan jendela layanan di `executeSend` memakai jam nyata; (4) kill switch, opt-out, dan jeda **tidak** diuji di G7 (dicakup tes integrasi dan `tahap6-followup-ui.spec.ts`). Spec menyalakan flag `follow_up` **sementara** di database E2E dan **mematikannya lagi** di `afterAll` (juga bila gagal); `prepare-db.ts` tidak menyalakannya.

**Versi NYATA (G7 Meta asli, nomor uji, staging HTTPS): Belum dapat diuji** — tetap `test.fixme` berlabel "BELUM TERSEDIA" di `tests/e2e/golden-placeholders.spec.ts`; dijalankan pemilik/operator **sesudah** D-50 butir (2). Hasil menjalankan spec ini: empat skenario G7 **lulus** pada eksekusi lokal 29 Des 2026 (E2E penuh: 37 lulus, 7 placeholder) dan pada CI GitHub commit `0a7b4cf` (log job "Build · Test regresi · E2E", run 52415139393: `✓` untuk skenario 1, 2, 3, dan 4 di `tests/e2e/tahap6-g7-followup.spec.ts`; ringkasan "37 passed" dan "7 skipped"; placeholder G7 nyata tetap `skipped`). Ini hasil **simulasi** (Meta tiruan, jam simulasi), bukan bukti Meta nyata.

### 13.4 Izin Tahap 6 dan penanda "Fitur belum menyala" (ADR-0049 §5)

Bukan butir prompt §15 tersendiri, tetapi mengunci keputusan izin (prompt §11) dan kontrak inti #1. Semua simulasi (DB nyata, tes unit, browser).

| Yang dikunci | Berkas tes dan fragmen judul | Cakupan |
|---|---|---|
| Registri hanya bertambah; tiga izin template tersedia dan bercakupan channel; `template_followup.manage` tidak berubah | `tests/integration/tahap6-izin-template.test.ts`: «registri izin hanya bertambah: template.view/sync/send tersedia dan bercakupan channel». `tests/unit/tahap6-followup-pengaturan-units.test.ts`: «mesin izin untuk `followup.control`: berlaku per channel (A tidak membuka B)» | Penuh (simulasi) |
| Penanda `feature` per flag: tepat 3 izin `template_whatsapp`, 2 `follow_up`, 13 `labels_pipelines`; `template_followup.manage` tanpa penanda; penanda mengikuti flag-nya sendiri; gagal-tertutup | `tests/unit/tahap6-izin-fitur-redaksi-units.test.ts`: «tepat 3 izin template bertanda template_whatsapp, 2 izin follow-up bertanda follow_up, 13 izin Tahap 5 bertanda labels_pipelines; total 18 berpenanda»; «template_followup.manage (izin cadangan, available:false) TANPA penanda»; «delapan kombinasi menyala/mati: izin yang ditandai = tepat izin milik flag yang MATI»; «gagal-tertutup: template_whatsapp tidak ada di peta». `tests/integration/tahap6-izin-template-penanda.test.ts`: «GET /api/v1/permissions: template.view/sync/send berpenanda»; «menyalakan template_whatsapp lewat API menghapus penanda template SAJA» | Penuh (simulasi) |
| Penanda hanya metadata: izin tetap dapat diberikan/ditolak selagi flag mati; API 404 `FEATURE_DISABLED` sebelum izin | `tests/integration/tahap6-izin-template-penanda.test.ts`: «izin template diberikan ke peran (flag mati) dan ditolak per pengguna» (asersi audit berupa **selisih**, bukan 0 mutlak, karena `audit_log` append-only dan tidak direset antar berkas tes: `role.grants_changed` +1 per pemberian; flag mati ⇒ **0 audit `template.*` baru**). `tests/integration/tahap6-izin-template.test.ts`: «untuk SETIAP izin template yang dipegang (view/sync/send) operasinya 404 FEATURE_DISABLED» | Penuh (simulasi) |
| Keterangan penanda per fitur (S-6/R3C-04); kalimat Tahap 5 utuh; template dan follow-up tidak meminjam "inbox kosong"; klaim redaksi cocok dengan kode permukaan | `tests/unit/tahap6-izin-fitur-redaksi-units.test.ts`: «setiap fitur yang dipakai izin berpenanda di registri punya redaksi SENDIRI di kamus»; «labels_pipelines = kalimat lama PERSIS (tidak berubah oleh S-6)»; «template_whatsapp dan follow_up TIDAK memuat klaim 'inbox kosong'»; «klaim redaksi cocok dengan kode permukaannya (dibaca statis)». `tests/e2e/g5-peran-fitur.spec.ts`: «flag mati: 13 izin Tahap 5 + 2 izin follow-up + 3 izin template bertanda (teks)» | Penuh (simulasi); keterbacaan oleh pembaca layar **Belum dapat diuji** |
| Cakupan channel dan penolakan per pengguna (kontrak #1) untuk izin template | `tests/integration/tahap6-izin-template.test.ts`: «tanpa izin template.send → 403 (percakapan terlihat)»; «izin di channel A tidak berlaku untuk percakapan channel B»; «penolakan eksplisit per pengguna MENGALAHKAN izin peran»; «sinkron butuh template.sync pada channel itu» | Penuh (simulasi) |
| Cakupan channel, `followup.manage` global, percakapan dialihkan, penolakan per pengguna untuk izin follow-up | `tests/integration/tahap6-followup-api.test.ts`: «operasi pengelola (pengaturan, tim, teks, aktivasi) butuh `followup.manage` GLOBAL»; «izin di channel LAIN tidak berlaku: followup.control hanya di Hotline»; «percakapan Hotline yang DIALIHKAN ke tim anggota (kontrak #1)». `tests/integration/tahap6-followup-layanan.test.ts`: «penolakan spesifik pengguna MENGALAHKAN izin peran» | Penuh (simulasi) |
| Respons API tidak membocorkan rahasia; audit tanpa isi | `tests/integration/tahap6-izin-template.test.ts`: «respons sinkron (sukses, ditolak Meta 401, galat 500), daftar channel, dan pemilih bebas dari token/app secret Meta; audit_log pun bersih». `tests/integration/tahap6-followup-layanan.test.ts`: «audit follow_up_text.saved: aktor pengelola, objek teks, metadata hanya teamId/step/versionNo/panjang» | Penuh (simulasi) |
| **Peran bawaan tidak diberi izin Tahap 6** | `tests/unit/tahap6-izin-fitur-redaksi-units.test.ts`: «@tahap-6 ADR-0049 default menolak: peran bawaan TIDAK memuat izin Tahap 6 (T6-O12)» (tidak ada grant `template.*`, `followup.*`, `template_followup.manage` pada `DEFAULT_ROLES`; daftar peran bawaan tidak kosong) | Tes ada (**Terbukti simulasi** (lulus pada eksekusi lokal 29 Des 2026; bagian 4 dan 14)); **batas:** hanya definisi bawaan `DEFAULT_ROLES`, bukan peran yang sudah tersimpan di database (T6-O12) |

## 14. Hasil CI (GitHub Actions)

PR C = [#118](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/118); hasil di bawah untuk commit isi `0a7b4cf` (29 Des 2026). Workflow berjalan dua kali pada commit itu (push dan pull_request): **8 dari 8 job sukses**. **Lulus di CI tidak berarti terbukti dengan Meta asli** (CI memakai Meta tiruan dan database uji).

| Item | Isi |
|---|---|
| Run, commit, tautan | commit `0a7b4cf`; run [52415065928](https://github.com/fawwazchaidir-bit/chat-TEOne/actions/runs/52415065928) dan [52415139393](https://github.com/fawwazchaidir-bit/chat-TEOne/actions/runs/52415139393); selesai 29 Des 2026 pukul 00.15–00.39 UTC |
| Lint · Typecheck · Guard nomor operasional (G4/G5 aktif di CI) · Secret scan | success (kedua run) |
| Build · Test regresi `@tahap-1`…`@tahap-6` · Golden E2E · penjaga baseline | success (kedua run) |
| Drill backup dan restore | success (kedua run) |
| Image Docker (build, migrasi 0000–0025, jalan, provenance) | success (kedua run) |

### Rencana kembali bila Tahap 6 dibatalkan (GATE-CHECKLIST B8)
Prinsip: **matikan fitur, jangan hapus data, jangan tulis ulang riwayat.** Status: perilaku "flag mati" **Terbukti simulasi**; langkah operasional di staging/production **belum pernah dijalankan** (Tahap 6 belum di-deploy ke sana); backup titik-kembali belum ada.

**Titik kembali kode = tag `tahap-5-diterima-terbatas` (`e8bf5b1`; `docs/gates/gate-5.md`, baris "Tag yang dibuat").** Kembali lewat **PR revert** atas merge PR A/B1/B2/C (bukan force push, bukan menulis ulang riwayat); **skema 0023–0025 tetap** (maju saja; expand-only dengan pengecualian yang diakui di bagian 7). Catatan nama tag: tag Tahap 5 memakai akhiran **`-terbatas`** karena Gate 5 berstatus LANJUT TERBATAS; **tag usulan Tahap 6 = `tahap-6-diterima`**, hanya dibuat **setelah** audit independen dan keputusan gate tercatat di `docs/gates/gate-6.md` (bagian 2). Tag Tahap 6 belum ada, sehingga **hingga gate diputuskan titik kembali kode adalah tag Tahap 5**.

| # | Langkah | Cara |
|---|---|---|
| 1 | Matikan flag `follow_up` dan `template_whatsapp` (bawaan memang mati) | Super Admin: halaman Feature flag (teraudit). Berlaku di server tanpa deploy ulang. Kill switch `follow_up`/global menghentikan seketika tanpa menunggu |
| 2 | Pastikan tidak ada pemrosesan tersisa | Flag `follow_up` mati ⇒ runner hanya membatalkan jadwal aktif dan melakukan pembukuan (tanpa pengiriman, tanpa menguras antrean masuk); galat baca flag tidak membatalkan massal |
| 3 | **Biarkan skema dan data** | Migrasi 0023–0025 maju saja; jangan dihapus dan jangan mengubah jurnal. Opt-out dan jeda tersimpan di `follow_up_chat_controls`: **mengosongkannya menghapus opt-out pelanggan** (`perubahan-database.md`) |
| 4 | Tahap 1–5 tetap berjalan | Tes regresi dan perilaku flag mati (bagian 6) |
| 5 | Bila kode Tahap 6 cacat dan harus ditarik | PR **revert** atas merge commit PR A/B1/B2/C yang hanya menarik kode; hasil akhirnya dibandingkan dengan tag `tahap-5-diterima-terbatas` (`e8bf5b1`); **migrasi dan jurnalnya tetap** (0023–0025). Tanpa force push |
| 6 | Titik-kembali data (hanya bila data Tahap 6 rusak) | Pulihkan backup yang diambil **sebelum** flag pernah dinyalakan di lingkungan itu (`scripts/backup.sh`, `scripts/restore.sh`); membuang **semua** data sesudah titik backup — hanya atas keputusan pemilik |
