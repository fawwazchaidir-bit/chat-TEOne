# Indeks bukti PR R2 (Tahap 6): P115-3, P115-4, P110-2, P110-3, P108-5

Semua bukti di folder ini dan yang dirujuknya berstatus **Terbukti simulasi** (AGENTS.md §4): PostgreSQL nyata, Meta **tiruan**, provider AI **tiruan**, Chromium otomatis lewat Playwright, tangkapan layar dengan **data sintetis** ("CONTOH"/"E2E"). **Bukan** bukti nyata, bukan "lulus gate", dan semua temuan berstatus **Dikerjakan (terbukti simulasi); menunggu verifikasi auditor**: hanya auditor yang menutup temuan. Tidak ada staging, Meta, provider AI, nomor operasional (Admisi, Hotline), atau Halo AI yang disentuh; tidak ada pesan WhatsApp yang dikirim; set uji D-33 tidak dibuka.

Keputusan teknis: [ADR-0051](../../../adr/0051-keterangan-kill-switch-di-panel-catatan-teks-berlaku-dan-bukti-uji-r2.md) (P115-3, P115-4, tes penjaga P110-3/P108-5, bukti uji) dan [ADR-0044](../../../adr/0044-sumber-sah-jadwal-lokasi-dan-status-pendaftaran-d55.md) §10.4–§10.5 (P110-2). Laporan: [`../../tahap-6.md`](../../tahap-6.md) §4.2c, §6.3, §9. Sebelumnya, PR P115-1/P115-2 memakai folder [`../tahap-6-p115/`](../tahap-6-p115/README.md).

## 1. Isi folder

| Berkas | Isi | Keadaan saat dokumen ini ditulis |
|---|---|---|
| `README.md` | Indeks ini | ada |
| `uji-tiga-jam.md` | Hasil `scripts/bukti-uji.sh tiga-jam` (jam aplikasi **dan** database digeser pada tiga jam) | **dijalankan 30 Des 2026**: 201 dari 201 tes lulus pada 03.17, 12.37, dan 22.52 WIB (jam DB dan aplikasi digeser serempak; terbukti simulasi); ditulis skrip, bukan diketik |
| `p115-3-komputer-1280-<n>.png`, `p115-3-hp-390-<n>.png` (n = 1…4) | Panel percakapan dengan keterangan kill switch (§5) | **akan disalin pemimpin** dari `/tmp/claude-0/r2/shots/` (di luar repository); bila belum ada di folder ini, berarti belum disalin |
| `p115-4-komputer-1280-<n>.png`, `p115-4-hp-390-<n>.png` (n = 1…3) | Kartu tim di halaman pengaturan: kalimat "teks baru langsung berlaku" (§5) | idem |

Bukti mentah per perintah (keluaran Vitest/Playwright lengkap, skrip bantu, hasil mutasi) disimpan **di luar repository** selama pengerjaan (`/tmp/claude-0/r2/evidence/`) dan **belum dikomit**; angka di bawah disalin dari ringkasan berkas-berkas itu. Auditor yang ingin mengulang memakai perintah di bagian 6.

## 2. Gagal di `main` vs lulus di PR (per temuan)

"Di `main`" = berkas tes baru dijalankan terhadap `src/` dari `main` `6482875` (berkas `src` yang diubah ditimpa sementara dengan `git show HEAD:<berkas>` di dalam kunci Vitest, dikembalikan, kebersihan diperiksa dengan `git diff` dan sha256). **Tes kontrol dan karakterisasi yang sengaja lulus di `main` ditandai** dan tidak dihitung sebagai bukti.

| Temuan | Tes baru (Vitest) | Di `main` | Di PR | Catatan |
|---|---|---|---|---|
| **P115-3** (`@tahap-6`) | 32: unit `tahap6-followup-kill-units` 16 + integrasi `tahap6-followup-kill-panel` 16 | Pada pemeriksaan pertama (29 tes): **29 gagal, 0 lulus** (unit 13/13, integrasi 16/16; asersi "respons status belum memuat `killStatus`"). Tiga tes tambahan (U7, S8, S9) menyusul sesudah tinjauan: pada `src` sebelum perbaikan tinjauan, dua berkas itu **7 gagal, 25 lulus** dari 32 | **32 dari 32 lulus** | E2E skenario 3b: gagal di build `main` (tulisan "tidak ada yang menyala untuk follow-up chat ini saat status dimuat" tidak ditemukan); lulus di PR |
| **P115-4** (`@tahap-6`) | 7: unit `tahap6-followup-teks-langsung-units` 5 + integrasi `tahap6-followup-teks-langsung-berlaku` 2 | Unit: **4 gagal**, **1 lulus = kontrol**; integrasi: **2 lulus = karakterisasi** (perilaku server memang sudah demikian; sengaja bukan reproduksi) | **7 dari 7 lulus** | E2E di build `main`: skenario 2 gagal pada `getByRole('note')` (Expected 1, Received 0); 2d gagal (Expected 2, Received 0); keduanya lulus di PR |
| **P110-2** (`@tahap-4`) | 88: unit `tahap4-p110-2-penanda-tutup-units` 58 + pipeline `tahap4-p110-2-penanda-tutup-pipeline` 30 | **28 gagal, 60 lulus** (20 reproduksi + 8 kontrol "harus terkirim"/`withoutBatchCodeBeforeDate`; tes yang menjaga bentuk yang **tetap** ditahan lulus di `main` karena `main` sudah menahannya) | **88 dari 88 lulus** | Terhadap kode sesudah perbaikan pertama dan sebelum perbaikan tinjauan (RA-1…RA-3): **13 gagal**, 75 lulus (semua 13 tes tinjauan); itulah bukti bahwa perbaikan tinjauan bekerja |
| **P110-3** (`@tahap-4`) | 8 (pipeline `tahap4-p110-3-batch-ditutup-saat-komit`) | **8 dari 8 lulus (tes penjaga: kode sudah benar)**; jangan ditulis "gagal di `main`" | 8 dari 8 lulus | Bukti tes bekerja = gagal saat baris dicabut (bagian 3) |
| **P108-5** (`@tahap-6`) | 13 (integrasi `tahap6-followup-p108-5-riwayat-kill-switch-komit`) | **13 dari 13 lulus (tes penjaga)** | 13 dari 13 lulus | idem |

Jumlah tes baru per tag (dihitung dari keluaran JSON Vitest dengan aturan `scripts/test-tag-report.mjs`: tag `@tahap-N` pada gabungan judul `describe` dan `it`): **`@tahap-4` +96 Vitest** (88 + 8); **`@tahap-6` +52 Vitest** (32 + 7 + 13) **dan +2 Playwright** (skenario 2d dan 3b; asersi tambahan di skenario 2 tidak menambah hitungan). Total sesudah PR ini (dari `npm run test:report` dan E2E penuh, 30 Des 2026; `tests/baseline-counts.json` dinaikkan persis ke angka ini): `@tahap-4` Vitest **1715** (sebelumnya 1619); `@tahap-6` Vitest **1469** (1417) dan Playwright **19** (17); tag lain tidak berubah. Seluruh Vitest 3.712 dari 3.712 lulus; E2E penuh 41 dari 41 lulus.

## 3. Pencabutan sementara dan mutasi

Satu perintah atomik di dalam kunci Vitest: salin berkas ke tempat lain, terapkan satu perubahan, jalankan tes, kembalikan dengan `cp` (juga saat gagal, lewat `trap`), cetak sha256 sebelum dan sesudah, lalu `git diff` berkas itu harus kosong. Kode produksi **tidak** berubah permanen oleh pencabutan ini.

### 3.1 Dua tes penjaga yang diminta perintah pemilik

| Temuan | Dicabut sementara | Tes **lama** di bawah pencabutan | Tes **baru** di bawah pencabutan | Sesudah dikembalikan |
|---|---|---|---|---|
| **P110-3** | `src/modules/automation/ai-decide.ts:276`: `disebut: openClaimBatchMentions(...)` diganti `disebut: []` | 6 berkas, **264 tes: lulus semua** (celah dari audit terkonfirmasi) | **5 dari 8 gagal**: empat tes "batch yang disebut ditutup di sela (status manual Tutup, Penuh, diarsipkan, cut-off lewat)" dan "bentuk angka"; hasil aktual `selesai` (jawaban terkirim) alih-alih `ditahan`; tiga kontrol lulus | 8 dari 8 lulus; `git diff` berkas bersih |
| **P108-5** | `src/modules/follow-up/runner.ts:151`: `if (ksh.blocked)` diganti `if (false && ksh.blocked)` | 13 berkas `tahap6-followup-*` yang sudah ada, **489 tes: lulus semua** | **8 dari 13 gagal**: jalur A (fungsi berurutan) ×4 dan jalur B (`runAt` utuh dengan penahan kunci) ×4, hasil `sent` alih-alih `canceled`; lima kontrol lulus | 13 dari 13 lulus; `git diff` berkas bersih |

Mutasi tambahan pada dua penjaga (menilai kekuatan tes): P110-3 sisi komit (`card-commit-check.ts` pemeriksaan `disebut` diganti `return null`): 5 dari 8 gagal; P110-3 tanpa `.for("share")` di titik komit: 8 dari 8 gagal (gagal karena harness kehabisan waktu, bukan asersi isi; kontrol ikut gagal); P110-3 `disebut` terlalu luas (semua kode yang boleh ditawarkan): 1 dari 8 gagal (kontrol "batch lain ditutup"); P108-5 `target.chatId` diganti `undefined`: 2 dari 13 gagal (cakupan chat); P108-5 over-blokir (riwayat cakupan apa pun membatalkan): 3 dari 13 gagal (kontrol K3).

### 3.2 Mutasi pada perbaikan (P115-3, P115-4, P110-2)

| Temuan | Perubahan sementara | Tes yang gagal |
|---|---|---|
| P115-3 A1 | `killStatusView` selalu `tidak_menyala` | 15 gagal, 14 lulus (dari 29 tes P115-3 saat itu) |
| P115-3 A2 | gagal baca dipetakan ke `menyala` | 3 gagal |
| P115-3 A3 | `select()` tanpa proyeksi kolom | 1 gagal (penjaga S1) |
| P115-3 A4 | pembacaan dipindah ke dalam transaksi snapshot | 2 gagal (integrasi `tidak_terbaca` menjadi 500; S3) |
| P115-3 A5 | panel menulis "Siap" tanpa syarat | 1 gagal (S4) |
| P115-3 A6 | urutan tingkat dibalik | 4 gagal |
| P115-3 RB-1 | penjaga S1 **diperkuat**; mutan pada `kill-switch/index.ts` (`ex.execute(sql UPDATE…)`, INSERT mentah, `setChannelKillSwitch(...)`, `ex.execute(sql SELECT reason…)`, `ex['update']`, `ex .delete (…)`, bentuk ORM, `getDb().execute(…)`, `setKillSwitch(...)`) | Pada S1 **lama** enam mutan pertama (semua kecuali bentuk ORM) **lolos** (13 dari 13 lulus; hanya bentuk ORM tertangkap); pada S1 **baru** setiap mutan menggagalkan tepat S1 (15 lulus, 1 gagal) |
| P115-3 RB-2 | `killShown` dikembalikan ke perilaku lama; `setLoadErr(null)` di awal muat ulang; lencana kembali memakai `view.killStatus` | 1, 1, dan 2 gagal (S8, S9, S4+S9) |
| P115-4 B1–B4 | hapus `{liveNote && …}`; kondisi hanya `active`; hanya `enabled`; hapus `aria-describedby`; hapus kata "LANGSUNG" | 1, 2, 2, 1, 1 gagal (tes unit; mutasi tidak dijalankan pada E2E) |
| P110-2 (perbaikan pertama; 67 tes saat itu) | M1 "full" dicabut dari kata penutupan; M2 sisipan subjek dicabut; M3 pembebasan hari tanggal dicabut; M4 penautan judul memakai `mentionsCode`→pencarian polos; M5 `STRICT_TAIL_WORDS` dikosongkan; M6 `withoutBatchCodeBeforeDate` dicabut dari `checkFacts`; M7 "hampir" ditambah ke kata perfek; M9 `(?![a-z])` pada penanda bulan dicabut; M10 batas hari 1–31 diganti `\d{1,3}` | 9, 6, 4, 1, 4, 2, 4, 1, 1 gagal |
| P110-2 (perbaikan sesudah tinjauan; 88 tes) | RA1 sisa awalan daftar tidak dinilai ulang di `codeMentions`; RA2 "full" dimasukkan lagi ke `TITLE_CLOSED_RE`; RA3 label penjaga tanggal kembali ke semua label; M3b pembebasan hari dicabut; M4b `mentionsCode` menghitung hari tanggal sebagai sebutan | 6, 4, 3, 7, 2 gagal |

Semua berkas dikembalikan dan sha256-nya sama dengan sebelum mutasi. Mutasi P110-2 tidak sama dengan penjalan resmi mutan Tahap 5 (`scripts/mutasi/run.mjs`), yang tidak mencakup kode Tahap 6 dan tidak dijalankan.

## 4. Tiga jam berbeda (jam aplikasi dan database digeser)

Alat: `scripts/bukti-uji.sh tiga-jam <berkas tes…>` (alat pengembang **lokal**; bukan bagian CI; butuh root, paket `faketime`, klaster PostgreSQL Debian online; menolak berjalan bila ada Vitest/Playwright/Next lain). Tiga jam: dini hari 03.10, siang 12.30, malam 22.45 WIB; jam nyata yang dipakai = label + 7 menit. Sebelum tes, jam DB dan jam aplikasi dibaca; bila selisih dari target > 90 detik, bukti **dibatalkan**; klaster selalu dinyalakan ulang dengan jam normal.

**Hasil (30 Des 2026, kepala akhir, 10 berkas tes baru atau yang asersinya berubah): 201 dari 201 lulus pada ketiga jam, 0 suite gagal**; jam database dan jam aplikasi dibaca sebelum tes dan sama dengan target pada ketiganya (tabel terukur: [`uji-tiga-jam.md`](uji-tiga-jam.md)). Terbukti simulasi. Yang **tidak** dilakukan: E2E (Playwright) pada tiga jam (Chromium di bawah libfaketime belum dicoba pada PR ini; E2E memakai jam peramban dan server nyata). Hasil di mesin lain bergantung pada Debian/Ubuntu dan root; ini catatan terukur, bukan bukti yang dapat diulang di mana saja.

## 5. Tangkapan layar (data sintetis; dilihat satu per satu)

Potongan wilayah (bukan halaman penuh), `deviceScaleFactor` 1, lebar komputer **1280** (viewport 1280x800) dan HP **390** (390x844). Hanya data "CONTOH"/"E2E" (nama tim "Tim Kemitraan E2E", teks "(CONTOH FU-n)", tanggal sistem); **tanpa nomor telepon, nama pelanggan, atau surel**. Banner lingkungan dan header lengket tidak ikut. Pada lebar 390 tidak ada geser samping (asersi `expectFitsViewport` pada panel dan kartu tim; teks terpanjang membungkus ke baris sendiri). **Pembaca layar tidak diuji.** Berkas PNG **tidak dipindai** oleh `guard:operational` dan `scan:secrets` (berkas biner dilewati); pemeriksaannya manual, sebelum `git add`.

Berkas yang akan ada (nama baru → sumber di `/tmp/claude-0/r2/shots/komputer-1280/` dan `hp-390/`):

| Nama berkas (komputer 1280 dan HP 390) | Sumber | Yang ditunjukkan |
|---|---|---|
| `p115-3-komputer-1280-1.png`, `p115-3-hp-390-1.png` | `p115-3-panel-tanpa-kill-switch.png` | Panel tanpa kill switch menyala: baris abu-abu "tidak ada yang menyala … saat status dimuat" dan lencana "Siap" |
| `p115-3-komputer-1280-2.png`, `p115-3-hp-390-2.png` | `p115-3-panel-kill-switch-global.png` | Keempat tingkat menyala (global, channel, fitur follow-up, chat ini): blok merah dengan kalimat bersyarat, daftar tingkat, jadwal masih tertulis menunggu, lencana "Siap, tetapi ditahan kill switch" |
| `p115-3-komputer-1280-3.png`, `p115-3-hp-390-3.png` | `p115-3-panel-tidak-terbaca.png` | Pembacaan gagal: blok kuning netral "tidak dapat diperiksa" dengan "Coba lagi" (tanpa kata "menyala"), lencana "Siap, kill switch tidak dapat diperiksa" |
| `p115-3-komputer-1280-4.png`, `p115-3-hp-390-4.png` | `p115-3-panel-muat-ulang-gagal.png` | Muat ulang gagal: galat muat "Koneksi terputus" dan keterangan "tidak dapat diperiksa karena status gagal dimuat ulang"; keterangan lama tidak dinyatakan pasti |
| `p115-4-komputer-1280-1.png`, `p115-4-hp-390-1.png` | `p115-4-tim-belum-diaktifkan.png` | Kartu tim yang belum diaktifkan: tanpa kalimat "langsung berlaku" |
| `p115-4-komputer-1280-2.png`, `p115-4-hp-390-2.png` | `p115-4-kartu-tim-aktif-catatan.png` | Kartu tim aktif: kalimat "teks FU-n yang Anda simpan LANGSUNG berlaku …" tepat di atas "Simpan sebagai versi baru" untuk FU-1 dan FU-2 |
| `p115-4-komputer-1280-3.png`, `p115-4-hp-390-3.png` | `p115-4-sesudah-dinonaktifkan.png` | Sesudah follow-up tim dinonaktifkan: kalimat hilang |

Gambar `p115-1-*` dan `p115-2-*` (halaman penuh) yang ikut dihasilkan spek **bukan** bagian PR ini dan tidak dilampirkan (bukti P115-1/P115-2 ada di [`../tahap-6-p115/`](../tahap-6-p115/README.md)).

Cara membuat ulang (butuh `npm run build` lebih dulu; di lingkungan tanpa Chromium bawaan Playwright pakai `PW_CHROMIUM_PATH` ke Chrome sistem; tanpa `E2E_SHOT_DIR` spek tidak mengambil gambar tetapi tetap memeriksa muat di 390 dan 1280 lewat asersi):

```bash
E2E_SHOT_DIR=/jalur/keluaran E2E_SHOT_VIEWPORT=1280x800 npm run e2e -- tests/e2e/tahap6-followup-ui.spec.ts   # lebar komputer
E2E_SHOT_DIR=/jalur/keluaran E2E_SHOT_VIEWPORT=390x844  npm run e2e -- tests/e2e/tahap6-followup-ui.spec.ts   # lebar HP
```

## 6. Mengulang bukti

1. **Tes baru** (serial; satu Vitest pada satu waktu karena basis data uji dibuat ulang tiap run): `npx vitest run tests/unit/tahap4-p110-2-penanda-tutup-units.test.ts tests/integration/tahap4-p110-2-penanda-tutup-pipeline.test.ts tests/integration/tahap4-p110-3-batch-ditutup-saat-komit.test.ts tests/integration/tahap6-followup-p108-5-riwayat-kill-switch-komit.test.ts tests/unit/tahap6-followup-kill-units.test.ts tests/unit/tahap6-followup-teks-langsung-units.test.ts tests/integration/tahap6-followup-kill-panel.test.ts tests/integration/tahap6-followup-teks-langsung-berlaku.test.ts`.
2. **Gagal di `main`**: tidak ada skrip di repository untuk ini (skrip bantu ada di luar repository dan belum dikomit). Caranya: di dalam kunci, cadangkan berkas `src` yang diubah PR, timpa dengan `git show HEAD:<berkas>`, jalankan berkas tes baru, kembalikan lewat `trap`, lalu periksa `git diff -- src/<berkas>` dan sha256. Syarat bukti yang sah: kegagalan harus pada **asersi** (bukan hanya galat impor) dan kontrol yang seharusnya lulus tetap lulus.
3. **Pencabutan**: lihat bagian 3.1 (berkas:baris dan penggantian persisnya).
4. **Tiga jam**: `sudo bash scripts/bukti-uji.sh tiga-jam <berkas tes…>` (bagian 4).
5. **Tangkapan layar**: bagian 5.
6. **Guard dan pemindai**: `npm run guard:operational`, `npm run scan:secrets`; untuk PNG periksa manual.

## 7. Batas jujur

- Semua hasil **simulasi**; tidak ada bukti Meta, provider AI, pembaca layar, atau staging.
- P110-3 dan P108-5 adalah tes penjaga: lulus di `main` karena kodenya benar. P110-3 menjaga pembacaan di titik komit saja (celah sesudah komit sebelum panggilan Meta tetap ada); P108-5 menjaga riwayat kill switch di titik komit, **tidak** di fase `preSend`.
- P110-2: tiga kalimat pemilik terkirim dan dua belas kalimat yang harus ditahan tetap ditahan; **residu yang terkirim dan diterima** (mis. "Batch 17 sudah full, masih bisa daftar.") serta sapuan 9,1 juta evaluasi yang hanya menjangkau tata bahasa generatornya dirinci di ADR-0044 §10.4. Klaim putaran pertama "tidak ada celah baru" **dicabut**; jangan disalin.
- E2E untuk keadaan "tidak dapat diperiksa" memakai penimpaan jawaban di peramban, bukan kegagalan baca di server (itu dijaga tes integrasi).
- Tiga jam: **belum dijalankan** saat dokumen ini ditulis (bagian 4). Tinjauan independen putaran kedua atas hasil perbaikan sedang berjalan bersamaan dengan penulisan dokumen ini; hasilnya, bila ada temuan baru, belum tercermin di sini.
