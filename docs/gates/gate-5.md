# Audit independen Gate 5 — Label, pipeline, laporan

> **Keputusan pemilik 24 Des 2026: LANJUT TERBATAS** (formulir di bawah). D-11 dan D-17 tetap ASUMSI dengan pemakaian disetujui pemilik.

**Tanggal:** 24 Desember 2026. **Commit diaudit:** `9254008e580820b85b8244729f65bf404f3ffc41` (branch `claude/beautiful-dijkstra-fykd70`, PR #79; dasar `main` `4a6e2de`).
**Auditor:** sesi auditor proyek (sesi AI ini). **Independensi:**
- Sesi ini tidak menulis maupun menggabungkan kode Tahap 5.
- Sesi ini menulis catatan keputusan pemilik (D-50, D-51, D-52) dan PR #80 (keputusan Gate 4, sudah di `main` sebagai `5c67614`), yang memuat 2 baris data status di `module-status.ts`.

Sesi yang menggabungkan kode Tahap 5 (`session_01V7b55z8AAkzy…`) **tidak** menjalankan audit ini.

**Batas auditor:**
- Tidak ada akses ke staging, Meta, atau provider AI. Tidak ada pesan WhatsApp.
- Seluruh hasil uji di bawah adalah **Terbukti simulasi** (PostgreSQL nyata, browser nyata, Meta = mock).
- Uji dijalankan auditor sendiri pada salinan kerja terpisah (detached di `9254008`).

---

## Formulir keputusan gate (GATE-CHECKLIST bagian F)

```
GATE 5 — Label, pipeline, laporan
Tanggal rapat     : 24 Desember 2026, keputusan tertulis pemilik (bukan rapat)
Commit diaudit    : 9254008e580820b85b8244729f65bf404f3ffc41 (PR #79)
Auditor           : sesi auditor proyek, 24 Des 2026 (tidak membangun kode Tahap 5)
Peserta rapat     : pemilik proyek; auditor (sesi auditor proyek)

Ringkasan bagian A : A1 A2 A4 A5 A7 A8 A9 ✅ · A3 🟡 (simulasi) · A6 A10 ⏳
Ringkasan bagian B : B1 B2 B3 B4 B6 ✅ · B7 ⏳ · B5 B8 ❌
Ringkasan bagian C : 5.1–5.7 memenuhi batas kritis pada SIMULASI; uji nyata belum

Temuan terbuka     : kritis 0 · tinggi 0 · sedang 3 · rendah 4
Yang baru terbukti simulasi (belum nyata):
  - seluruh CCP 5.1–5.7; Golden G6 versi nyata (Meta asli, nomor uji) belum dijalankan
Keputusan D-xx yang diambil di rapat ini:
  - D-11 dan D-17: pemakaian ASUMSI disetujui pemilik (tetap ASUMSI, bukan keputusan final)
  - T5-O02: belum diputuskan saat keputusan gate; kemudian diputuskan pemilik 24 Des 2026 sebagai batas yang diketahui (D-53)

KEPUTUSAN: [ ] LANJUT   [x] LANJUT TERBATAS   [ ] TAHAN
Diputuskan oleh   : pemilik proyek          Tanggal: 24 Desember 2026

Jika LANJUT TERBATAS — bagian yang belum terbukti, PIC, tenggat:
  - Merge PR #79 hanya setelah #79 di-merge dengan main tanpa duplikat D-51 dan CI PR hijau (G5-01) — developer
  - Flag labels_pipelines tetap MATI di staging/production sampai G6 nyata dengan nomor uji di-commit (G5-02) — pemilik/operator
  - T5-O02 diputuskan pemilik (G5-03) — pemilik — SELESAI: D-53 (batas yang diketahui)
  - G5-04 s.d. G5-07 sebelum Gate 6 — developer
Jika TAHAN — syarat untuk gate ulang:
  -

Tag yang dibuat    : tahap-5-diterima-terbatas → e8bf5b1 (memuat #79, G5-06 #93, G5-07 #94), dibuat pemilik lewat GitHub Release (pre-release) 27 Des 2026; dicocokkan auditor dengan git ls-remote
Backup titik-kembali: belum
```

**Pembaruan 31 Des 2026 (formulir di atas tidak diubah):** backup titik-kembali **sudah dibuat**, yaitu set `20261231T043227Z` (staging `e8bf5b1`, 23 migrasi, diambil sebelum migrasi Tahap 6), disimpan di folder terpisah di luar VPS. Dump database dapat dipulihkan di database terisolasi; media belum terbukti. Set ini memotret keadaan 31 Des, bukan hari keputusan gate. Bukti dan batasnya: `docs/reports/bukti/deploy-staging-2026-12-31.md`. Penilaian = auditor.

## 1. Pemeriksaan yang dijalankan auditor dan hasil aktual

| Pemeriksaan | Perintah | Hasil aktual |
|---|---|---|
| Lint | `npm run lint` | 0 galat, 1 peringatan (direktif eslint-disable tak terpakai di `src/modules/automation/ai-context.ts:70`, kode Tahap 4) |
| Typecheck | `npm run typecheck` | lulus (exit 0) |
| Build | `npm run build` | lulus (exit 0) |
| Guard nomor operasional | `node scripts/guard-operational.mjs` | lulus, 774 berkas; aturan G4/G5 (hash) **tidak aktif lokal** karena butuh secret CI |
| Guard set uji, workflow | `npm run guard:set-uji`, `npm run guard:workflows` | bersih |
| Secret scan | `npm run scan:secrets` | lulus, 774 berkas |
| Vitest penuh | `npm run test:report` | **1702 test, 1702 lulus, 0 gagal, 0 dilewati** (102 berkas) |
| Jumlah per tag | `scripts/test-tag-report.mjs` | `@tahap-1` 196 · `@tahap-2` 258 · `@tahap-3` 137 · `@tahap-4` 1035 · `@tahap-5` 76. Tidak ada yang turun dibanding baseline `main` |
| Migrasi 0020–0021 | `npx vitest run tests/integration/tahap5-migration.test.ts tests/integration/tahap2-migration-retention.test.ts` | 5/5 lulus: DB kosong dan snapshot 0000–0019 + data contoh; 0 kehilangan data; idempoten |
| E2E Playwright | `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e` | 23 spec: **16 lulus**, 7 dilewati (placeholder resmi "BELUM TERSEDIA"); **G6 (SIMULASI) lulus** |
| Uji mutasi | 20 mutan disusun ulang auditor dari deskripsi laporan §4 | **20/20 mutan tertangkap**; 1 varian tambahan (M05a) lolos (lihat G5-04) |
| CI pada commit yang diaudit | GitHub Actions run 51537816663 | 4 job sukses (lint/guard/secret scan, build+test+E2E, image Docker, drill backup-restore) |
| Tidak dijalankan auditor | — | gitleaks riwayat penuh, `npm audit`, drill backup-restore (ketiganya hijau di CI run di atas) |

**Pemeriksaan isi migrasi oleh auditor:** SQL `0020_tahap5_label_pipeline_laporan` dan `0021_tahap5_penjaga_integritas` **identik byte-per-byte** dengan `0009`/`0010` di branch Tahap 5 lama (`140a6f9`). Nilai `when` di jurnal naik monoton (syarat migrator Drizzle). Snapshot `0021` memuat 64 tabel, termasuk tabel Tahap 3–4 (`conversation_pins`, `conversation_customer_facts`). Hanya `CREATE TABLE`/`ALTER TABLE ADD CONSTRAINT`, tanpa `DROP`, `DELETE`, atau `UPDATE` data.

## 2. Pemeriksaan khusus yang diminta pemilik

1. **Migrasi 0020–0021** — ✅. Lihat bagian 1.
2. **Penggabungan ke inbox, menu, dan registri izin** — ✅.
   - **Flag ditegakkan di server:** semua fungsi publik `pipelines`, `reports`, dan `labels` memanggil `requireFeature("labels_pipelines")` (`needPipelines`) sebelum apa pun. Flag mati berarti 404.
   - **Inbox saat flag mati:** chip dan panel label tidak tampil. `labelsEnabled` berasal dari server.
   - **Izin di server:** diperiksa per channel. `ACTION_PERMISSION` hanya bertambah (`label`, `label_view`, `pipeline`), memakai aturan akses pengalihan tim yang sama (kontrak #1).
   - **Laporan dan ekspor** memakai irisan izin per channel (`resolveScope`). Ekspor diaudit sebelum data dikirim.
   - Lihat juga G5-06.
3. **T5-F01 (registri event di `globalThis`)** — ✅.
   - Perubahan di modul Tahap 3 (`conversations-messages/events.ts`) hanya mengubah **tempat penyimpanan** daftar handler, dari variabel modul ke `globalThis[Symbol.for(...)]`. Semantik event masuk (kontrak #3) tidak berubah, dan dicatat di ADR-0013.
   - Pendaftaran handler AI (`teone.automation.registered`) dan label (`teone.labels.registered`) sama-sama dijaga sekali per proses, jadi registri bersama **tidak** menggandakan handler.
   - Handler label hanya menulis label: modul `labels` tidak mengimpor jalur kirim, AI, atau outbox (test statis), dan memeriksa ulang arah, sumber, history, serta flag.
   - Mutan M15 (registri kembali ke variabel modul) **tertangkap** oleh test perilaku dua salinan modul.
4. **Test lama yang disesuaikan** — ✅.
   - Empat penyesuaian sesuai ADR-0012 "Tambahan 24 Desember 2026". Larangan struktur modul dipersempit menjadi hanya modul Tahap 6 (`follow-up`, `templates`), karena `labels`, `pipelines`, dan `reports` kini sah.
   - Asersi daftar jurnal migrasi bertambah 0020–0021. Placeholder G6 nyata tetap `fixme`.
   - Tidak ada test yang dihapus atau di-skip, dan jumlah per tag tidak turun.
5. **Uji 20 mutan pada kode gabungan** — ✅ dengan catatan.
   - Auditor menyusun ulang ke-20 mutan dari deskripsi laporan §4, karena mutan asli tidak ada di repository. Semua tertangkap.
   - Varian tambahan M05a lolos (G5-04).
   - Rincian per mutan (berkas:baris, perubahan, test yang gagal) ada di lampiran A.

## 3. Bagian A — Gate maju

| # | Hasil | Bukti / alasan |
|---|---|---|
| A1 | ✅ | `docs/reports/tahap-5.md` format §12. §0 (24 Des) menggantikan bagian yang berbeda |
| A2 | ✅ | CI run 51537816663 pada `9254008`: 4 job sukses. **Catatan:** CI untuk PR #79 sendiri belum jalan karena PR konflik dengan `main` (G5-01) |
| A3 | 🟡 | CCP 5.1–5.7 memenuhi batas kritis pada **simulasi** (bagian 5). Uji nyata belum |
| A4 | ✅ | Kritis 0, tinggi 0 pada lingkup Tahap 5. Temuan tinggi Gate 4 (G4I-01…04) tetap terbuka di jalur AI, bukan dasar fitur label/pipeline/laporan |
| A5 | ✅ | Laporan memisahkan simulasi dan nyata. "Uji nyata dengan nomor uji: Belum dapat diuji" tertulis |
| A6 | ⏳ | D-11 dan D-17 masih ASUMSI. T5-O02 butuh keputusan (G5-03). D-23 Diputuskan |
| A7 | ✅ | Guard G1–G3 lulus lokal, G4/G5 lulus di CI. Diff tidak memuat penanda Admisi/Hotline. Tidak ada konfigurasi Meta yang disentuh. Untuk Halo AI hanya pernyataan, karena tidak ada bukti teknis dari sisi TE One |
| A8 | ✅ | Secret scan lokal + CI. Data uji sintetis bertanda CONTOH |
| A9 | ✅ | `docs/prompts/tahap-5.md`, ADR-0012, ADR-0013, laporan, `docs/tahap-5/lembar-pencocokan-metrik.md` |
| A10 | ⏳ | Prasyarat Tahap 6: uji keselamatan D-50(2) dan uji nyata G6 di staging belum dijadwalkan |

## 4. Bagian B — Proteksi mundur

| # | Hasil | Bukti / alasan |
|---|---|---|
| B1 | ✅ | 1702/1702 lulus. Per tag tidak turun (bagian 1) |
| B2 | ✅ | DB kosong + snapshot 0000–0019 dengan data contoh, 0 kehilangan data |
| B3 | ✅ | Perubahan pada kontrak #3 (registri event) hanya penyimpanan, ber-ADR (ADR-0013), regresi penuh lulus. Kontrak #1 hanya bertambah aksi |
| B4 | ✅ | Seluruh regresi berjalan dengan flag mati (default). G6 menyalakan flag hanya selama spec-nya lalu mematikannya lagi |
| B5 | ❌ | Golden E2E di **staging dengan nomor uji** belum dijalankan; G6 nyata masih placeholder (G5-02) |
| B7 | ⏳ | Drill backup-restore hijau di CI. Backup titik-kembali Gate 4/5 belum dibuat (tag Gate 4 juga belum) |
| B8 | ❌ | Rencana kembali bila Tahap 5 dibatalkan tidak tertulis di laporan (G5-05) |
| B6 | ✅ | Guard nomor operasional dan secret scan lulus (lokal + CI) |

## 5. Bagian C — CCP Gate 5 (semua **Terbukti simulasi**)

| CCP | Batas | Hasil | Bukti (test + mutan yang tertangkap) |
|---|---|---|---|
| 5.1 Label tidak memicu pesan/AI/follow-up | 0 | ✅ simulasi | `tahap5-autolabel` (snapshot pesan/job/status AI sebelum–sesudah), `tahap5-units` (larangan impor statis), E2E G6: 0 kiriman ke mock |
| 5.2 Tanpa backfill; history/echo/keluar tidak dievaluasi | 0 | ✅ simulasi | M01 (waktu aktivasi), M02 (label dihapus admin), M04a/b (history/echo) tertangkap |
| 5.3 Label tidak tertukar antarchannel | 0 | ✅ simulasi | M06 (aturan channel), M17 (relasi lintas channel) tertangkap; penjaga DB TE015 |
| 5.4 Konflik edit pipeline terdeteksi | 0 penimpaan diam-diam | ✅ simulasi | M09 tertangkap oleh test 409 dan balapan sungguhan 5 putaran |
| 5.5 Relasi pipeline–chat utuh | 0 hilang | ✅ simulasi | M17 tertangkap; PATCH menolak bidang relasi |
| 5.6 Laporan & ekspor mengikuti izin channel; ekspor teraudit | 0 kebocoran | ✅ simulasi | M10, M11, M12, M13, M16a/b tertangkap |
| 5.7 Angka laporan benar | cocok ≥ 3 metrik | ✅ simulasi | `lembar-pencocokan-metrik.md` mencocokkan 8 kelompok metrik. Auditor menghitung ulang 3 secara manual: percakapan baru = 6, median/p90 respons admin = 300/1.020 dtk, median/p90 eskalasi → balasan = 450/570 dtk. Semuanya cocok. M19, M20 tertangkap |

**Uji nyata (Meta asli, nomor uji, staging):** belum dapat diuji untuk semua CCP.

## 6. Daftar temuan

| ID | Prioritas | Temuan | Bukti | Tindakan / PIC | Status |
|---|---|---|---|---|---|
| **G5-01** | Sedang | PR #79 memuat catatan keputusan Gate 4 dan baris **"D-51"** (pengesampingan bukti) yang bentrok dengan D-51 di `main` (pesan non-teks, #78). PR konflik, dan CI untuk PR tidak jalan | commit `de59cf7`; `mergeable_state=dirty` | Keputusan Gate 4 dipisah ke PR #80 (D-52). Setelah #80 masuk, pemilik branch melakukan merge `main` ke #79 dan mengambil versi `main` untuk `decisions.md`/`gate-4.md`. CI PR harus hijau / developer | Terbuka |
| **G5-02** | Sedang | Golden G6 **nyata** dan uji nyata CCP 5.x belum dijalankan; semua bukti simulasi | laporan §0, §4; placeholder G6 nyata | Jalankan di staging dengan nomor uji **sebelum** `labels_pipelines` dinyalakan di mana pun selain development / pemilik, operator | Terbuka |
| **G5-03** | Sedang | D-11 dan D-17 masih ASUMSI. T5-O02: pesan yang baru diproses > 10 menit setelah dikirim tidak dinilai label, dan belum diputuskan | laporan §9, §10 | Pemilik memutuskan atau menyetujui ASUMSI secara eksplisit di rapat gate / pemilik | Terbuka |
| **G5-04** | Rendah | Mutan **M05a** lolos: event ganda yang memproses ulang hasil yang sudah ada tidak terdeteksi test. Dampaknya kecil (tidak ada label/audit ganda karena penjaga "sudah_ada"), tetapi `reason`/`attempts` di `label_auto_runs` dapat tertimpa | `tahap5-autolabel.test.ts:85` tidak memeriksa `reason`/`attempts` | Tambah asersi bahwa event ganda tidak mengubah baris hasil / developer | Terbuka |
| **G5-05** | Rendah | Rencana kembali (B8) tidak tertulis: cara mematikan Tahap 5 bila dibatalkan (flag mati, migrasi expand-only tetap, data label/pipeline dibiarkan) | laporan §12 | Tulis di laporan Tahap 5 / developer | Terbuka |
| **G5-06** | Rendah | Izin Tahap 5 bertanda `available: true` di registri walau flag mati, sehingga dapat diberikan ke peran sebelum fitur menyala. Server tetap menolak (404), jadi **tidak ada kebocoran** | `roles-permissions/registry.ts` | Tampilkan keterangan "fitur belum menyala" di UI peran, atau dokumentasikan di ADR-0012 / developer | Terbuka |
| **G5-07** | Rendah | 20 mutan asli tidak tersimpan di repository, sehingga auditor harus menyusun ulang dari deskripsi | laporan §4 | Simpan definisi mutan + skrip penjalannya agar dapat diulang / developer | Terbuka |
| G5-I1 | Info | Independensi: sesi audit Gate 4 (24 Des) juga mencatat keputusan Gate 4 dan menggabungkan kode Tahap 5 | trailer commit `7a5496b`, `de59cf7`, `0a76b00` | Sesi itu tidak boleh menjalankan audit ulang Gate 4 atau audit Gate 5 (dicatat juga di PR #80) | Dicatat |

## 7. Rekomendasi auditor: **LANJUT TERBATAS**

**Dasar:**
- Tidak ada temuan kritis atau tinggi pada lingkup Tahap 5.
- Seluruh CCP 5.1–5.7 memenuhi batas kritis pada simulasi, diverifikasi auditor sendiri: 1702 test, E2E G6, dan 20/20 mutan.
- Flag `labels_pipelines` mati, sehingga perilaku Tahap 1–4 tidak berubah.
- Yang belum ada adalah bukti **nyata**.

**Syarat:**
1. **Sebelum merge #79:**
   - PR #80 (keputusan Gate 4) masuk `main`;
   - #79 di-merge dengan `main` tanpa duplikat D-51 (G5-01);
   - CI PR #79 hijau;
   - keputusan pemilik atas Gate 5 tercatat di berkas ini.
2. **Flag `labels_pipelines` tetap mati** di staging dan production sampai G6 nyata dijalankan dengan nomor uji dan buktinya di-commit (G5-02).
3. **Pemilik memutuskan** D-11, D-17, dan T5-O02, atau menyetujui ASUMSI secara eksplisit (G5-03).
4. **G5-04 s.d. G5-07** (rendah) dikerjakan sebelum Gate 6.
5. Sesudah merge: tag `tahap-5-diterima-terbatas` dan backup database titik-kembali (B7).

Rekomendasi Gate 4 tidak berubah oleh audit ini. Temuan G4I-01…G4I-22 tetap terbuka.

---

## Lampiran A — Uji mutasi ulang pada kode gabungan

Setiap mutan hanya mengubah `src/`. Yang dijalankan: 7 berkas test `@tahap-5` (76 test). Setelah setiap mutan, `git checkout -- src`.

| # | Berkas:baris | Perubahan | Hasil |
|---|---|---|---|
| M01 | `labels/auto.ts:60` | hapus syarat waktu aktivasi | tertangkap |
| M02 | `auto.ts:69` | abaikan label yang dihapus admin | tertangkap |
| M03 | `auto.ts:62` | abaikan AI Off | tertangkap |
| M04a/b | `auto.ts:39`, `:49` | hapus pemeriksaan history/echo/arah | tertangkap |
| M05b | `auto.ts:40` | hapus `onConflictDoNothing` | tertangkap |
| M05a | `auto.ts:41` | event ganda memproses ulang hasil yang ada | **lolos** (G5-04) |
| M06 | `auto.ts:54` | aturan channel berlaku di semua channel | tertangkap |
| M07 | `auto.ts:61` | tanpa periksa ulang agent | tertangkap |
| M08 | `auto.ts:67` | label ganda | tertangkap |
| M09 | `pipelines/items.ts:253` | tanpa cek versi (konflik) | tertangkap |
| M10 | `items.ts:55` | pipeline terlihat di semua channel | tertangkap |
| M11 | `items.ts:72` | chat terkait terbuka tanpa akses chat | tertangkap |
| M12 | `reports/metrics.ts:55` | laporan tanpa filter channel | tertangkap |
| M13 | `reports/export.ts:129` | ekspor tanpa audit | tertangkap |
| M14 | `export.ts:62` | CSV tanpa pelindung rumus | tertangkap |
| M15 | `conversations-messages/events.ts:27` | registri kembali ke variabel modul | tertangkap (test perilaku) |
| M16a/b | `labels/service.ts:143`, `access.ts:22` | label chat tanpa `label.apply` | tertangkap |
| M17 | `items.ts:341` | relasi chat lintas channel | tertangkap |
| M18 | `pipelines/definitions.ts:174` | kategori status berubah walau ada data | tertangkap |
| M19 | `metrics.ts:39` | balasan gagal dihitung respons | tertangkap |
| M20 | `metrics.ts:44` | percakapan history dihitung baru | tertangkap |
