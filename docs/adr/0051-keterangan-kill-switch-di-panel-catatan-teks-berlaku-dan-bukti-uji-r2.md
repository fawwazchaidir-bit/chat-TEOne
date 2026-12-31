# ADR-0051 — Keterangan kill switch di panel follow-up (P115-3), kalimat "teks baru langsung berlaku" (P115-4), tes penjaga P110-3/P108-5, dan bukti uji PR R2 (Tahap 6)

- **Status:** **Diusulkan** (30 Des 2026) sebagai keputusan teknis; menunggu persetujuan pemilik lewat PR dan verifikasi auditor di sesi terpisah. **Implementasinya Dibuat** dan berstatus **Terbukti simulasi** (PostgreSQL nyata, Chromium otomatis lewat Playwright, Meta tiruan, tangkapan layar sintetis); **belum terbukti nyata**. Angka dan hasil per butir **tidak** ditulis di ADR ini; rujukannya adalah [`docs/reports/tahap-6.md`](../reports/tahap-6.md) §4.2c dan §6.3 serta [`docs/reports/bukti/tahap-6-r2/README.md`](../reports/bukti/tahap-6-r2/README.md). Tidak ada uji ke Meta, provider AI, atau staging; tidak ada pesan WhatsApp yang dikirim.
- **Pemicu:** (1) pemeriksaan per PR atas #115 ([`docs/gates/audit-pr115-2026-12-28.md`](../gates/audit-pr115-2026-12-28.md) §4; **bukan audit gate**), temuan rendah **P115-3** dan **P115-4**; (2) pemeriksaan PR #108 dan #110 ([`docs/gates/audit-pr108-110-2026-12-27.md`](../gates/audit-pr108-110-2026-12-27.md) §4–§5), temuan rendah **P108-5** dan **P110-3** (tes penjaga); (3) perintah pemilik 29 Des 2026 (`docs/prompts/perintah-developer-sisa-tahap-6-2026-12-29.md`, bagian C dan D, dan "Selesai bila" R2). **P110-2** (kalimat benar yang tertahan) dicatat di [ADR-0044](0044-sumber-sah-jadwal-lokasi-dan-status-pendaftaran-d55.md) §10.4 dan §10.5, bukan di sini.
- **Gate masuk:** sama dengan [ADR-0046](0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md)..[ADR-0050](0050-konkurensi-simpan-pengaturan-follow-up-token-versi-dan-konfirmasi-hapus-frasa-bawaan.md): Gate 5 **LANJUT TERBATAS**; **D-31**; **D-50 butir (2)** (menyalakan `follow_up` di staging tidak sebelum uji keselamatan nyata); **D-62** (dua flag terpisah). **PR ini tidak menyalakan flag apa pun**: `follow_up` dan `template_whatsapp` tetap **MATI** di semua lingkungan (pengecualian tunggal: kode tes menyalakannya sementara di database uji/E2E lalu mematikannya lagi). **Tanpa migrasi** (AGENTS.md §10.3). Prompt AI, provider, model, dan batas biaya D-09 **tidak diubah**. Admisi, Hotline, dan Halo AI tidak disentuh.
- **Menerapkan:** AGENTS.md §3.7 dan §4 (tidak menulis "Siap"/"aktif" tanpa bukti pemeriksaan; keadaan tidak diketahui ≠ menyala dan ≠ tidak menyala), §6 kontrak #7 (kill switch diperiksa sebelum kirim; tidak berubah), §9 (data minimum ke klien), §10 (tes regresi permanen; penyesuaian tes lama dijelaskan satu per satu), §11 (usulan default ditandai ASUMSI).
- **Bertumpuk di:** [ADR-0046](0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md) §6 (kill switch pada jadwal) dan §9.1 butir 15 (pembanding `engaged_at` jam aplikasi vs `created_at` jam basis data); [ADR-0047](0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md) §5 (teks per tim berversi; teks aktif dibaca saat komit); [ADR-0048](0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md) §1–§5 (kontrak status per percakapan, panel) dan §13 butir 2 (panel adalah cermin yang dapat basi); [ADR-0050](0050-konkurensi-simpan-pengaturan-follow-up-token-versi-dan-konfirmasi-hapus-frasa-bawaan.md) §4 (butir yang tidak dikerjakan); [ADR-0040](0040-cek-kartu-program-saat-komit-g4i-06.md) dan [ADR-0044](0044-sumber-sah-jadwal-lokasi-dan-status-pendaftaran-d55.md) §10.3 (titik komit membaca batch yang disebut).
- **Kontrak inti (AGENTS.md §6) tidak diubah** (§8).
- **Pasangan dokumen:** [`panduan-follow-up.md`](../tahap-6/panduan-follow-up.md) §0, §2, §5, §6; [`runbook-uji-nyata.md`](../tahap-6/runbook-uji-nyata.md) (FUP-9 dan baris teks tim); laporan [`docs/reports/tahap-6.md`](../reports/tahap-6.md) §4.2c, §6.3, §9; indeks bukti [`docs/reports/bukti/tahap-6-r2/README.md`](../reports/bukti/tahap-6-r2/README.md).

## 1. Konteks

- **P115-3.** Panel follow-up di detail percakapan menulis lencana **"Siap"** dari `team.ready` (tim diaktifkan dan kedua teksnya sah) dan jadwal "Menunggu jadwal"/"Aktif: FU-1 …" dari tabel jadwal. Panel **tidak membaca** kill switch. Saat kill switch `follow_up` (atau global, channel, chat) menyala, pengiriman memang tertahan dengan benar (`checkAutomation` di titik komit dan `preSend`; runner membatalkan jadwal pada siklus berikutnya), tetapi panel tetap bisa menulis "Siap" dan jadwal yang tampak menunggu selama sekitar satu menit, lebih lama bila pekerja mati. Pembaca panel tidak mendapat petunjuk bahwa follow-up chat itu sedang dihentikan.
- **P115-4.** Menyimpan teks FU-1/FU-2 versi baru pada tim yang follow-up-nya sudah diaktifkan **langsung berlaku** untuk langkah yang belum terkirim, termasuk yang sudah dijadwalkan sebelumnya, karena runner membaca teks aktif terbaru di titik komit (ADR-0047 §5; tidak ada salinan teks di jadwal). Hal itu tertulis di panduan §2 butir 5, tetapi tidak di halaman tempat orang menyimpan; teks setengah jadi dapat terkirim ke pelanggan.
- **P108-5 dan P110-3.** Dua perlindungan yang sudah ada di kode tidak dijaga tes: (a) pemeriksaan **riwayat** kill switch (`killSwitchSince`) di titik komit follow-up (`src/modules/follow-up/runner.ts:150-151`), karena penyapu biasanya membatalkan lebih dulu sehingga mencabut baris itu tidak menggagalkan tes mana pun; (b) penerusan daftar batch yang **disebut** di teks model (`disebut`, `src/modules/automation/ai-decide.ts:276`) ke titik komit (`src/modules/automation/card-commit-check.ts:41-51`). Keduanya **tidak memerlukan perubahan perilaku**; yang kurang adalah bukti bahwa mencabutnya akan ketahuan.
- **Bukti uji R2.** "Selesai bila" R2 meminta: tes reproduksi gagal di `main` dan lulus di PR; tes baru dijalankan pada tiga jam berbeda dengan jam aplikasi **dan** database digeser; tampilan dilihat pada lebar komputer dan HP; baseline hanya naik.

## 2. Keputusan

### 2.1 Fungsi baca baru `readEngagedKillLevels` (hanya-baca, hanya tampilan)

`src/modules/kill-switch/index.ts` mendapat tambahan di akhir berkas: `KILL_LEVELS` (`global`, `channel`, `feature`, `chat`), `KillLevel`, `KillLevelsRead`, dan `readEngagedKillLevels(target, ex = getDb())`. Sifatnya:

1. **Hanya membaca.** Satu `SELECT` yang hanya memilih kolom `scope_type` dari baris `engaged = true` pada cakupan yang berlaku untuk chat itu: global; channel chat itu; fitur `follow_up`; chat itu. **Bukan pemeriksaan keselamatan**: hasilnya tidak boleh dipakai untuk memutuskan mengirim. Penegaknya tetap `checkAutomation` dan `killSwitchSince` (kontrak inti #7), tidak disentuh.
2. **Semua tingkat yang menyala**, urut tetap dari yang paling luas. `checkAutomation` mengembalikan satu baris yang tidak tentu (tanpa `ORDER BY`) dan karena itu tidak cukup untuk menampilkan "global dan chat ini menyala".
3. **Tanpa data mentah.** Alasan bebas, `scope_ref` (id channel/chat), pelaku, dan waktu **tidak pernah dibaca** dari basis data oleh fungsi ini.
4. **Galat baca ⇒ `{ readable: false }`** (keadaan tidak diketahui), **bukan** "diblokir" dan **bukan** "tidak menyala".
5. **Penjaga struktur** (`tests/unit/tahap6-followup-kill-units.test.ts`, S1–S3): tubuh fungsi hanya boleh memakai satu `ex.select(` dan tidak boleh memuat `execute`, `sql`, `raw`, atau kata kerja tulis SQL, serta hanya memanggil fungsi dari daftar boleh (`and`, `eq`, `filter`, `for`, `from`, `has`, `if`, `map`, `or`, `push`, `select`, `where`); hanya `kill-switch/index.ts` dan `follow-up/view.ts` yang menyebut fungsi ini; pemanggilan di `view.ts` berada **di luar** transaksi snapshot. Penulis kill switch tetap dilarang di modul follow-up.

### 2.2 `killStatus` pada status percakapan: tiga keadaan yang saling lepas

`GET /api/v1/conversations/[id]/follow-up` (kontrak [ADR-0048](0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md) §1) membawa satu kunci baru `killStatus` = `{ state, levels, levelLabels, label }` (`ConversationFollowUpView`, `view-types.ts`):

| `state` | Arti | `label` (teks tampil, dari server) |
|---|---|---|
| `tidak_menyala` | keempat tingkat terbaca dan tidak ada yang menyala | "Kill switch: tidak ada yang menyala untuk follow-up chat ini saat status dimuat (global, channel, fitur follow-up, chat ini)." |
| `menyala` | sedikitnya satu tingkat menyala; `levels` urut `global`, `channel`, `fitur`, `chat`; `levelLabels` sejajar ("Kill switch menyala (global)", "… (channel)", "… (fitur follow-up)", "… (chat ini)") | "Follow-up chat ini DIHENTIKAN oleh kill switch yang tercantum. Sistem memeriksa kill switch tepat sebelum tiap pengiriman, sehingga follow-up tidak dikirim selama kill switch itu menyala (pengiriman yang sudah melewati pemeriksaan terakhir beberapa detik sebelum kill switch dinyalakan masih dapat selesai), walau jadwal di panel ini masih tertulis menunggu. Sistem dirancang membatalkan jadwal itu pada pemeriksaan berikutnya dan tidak menghidupkannya kembali walau kill switch dilepas (bergantung pada pekerja yang berjalan dan jam server yang sinkron); kill switch hanya dilepas manual oleh pengelola kill switch." |
| `tidak_terbaca` | pembacaan **gagal**: bukan menyala, bukan tidak menyala | "Kill switch: tidak dapat diperiksa saat ini, jadi panel belum dapat memastikan apakah follow-up chat ini sedang dihentikan. Coba muat ulang." |

- Pembuatan bentuk ada di `killStatusView` (`view-format.ts`): urutan tingkat tetap apa pun urutan masukan; duplikat dan cakupan tak dikenal dibuang; **tidak pernah** memuat alasan bebas, id, pelaku, atau waktu.
- `getConversationFollowUp` memanggil `readEngagedKillLevels` **sesudah** transaksi snapshot `repeatable read` dan **di luarnya**: galat baca di dalam transaksi itu menghentikan transaksi dan akan memutus seluruh status menjadi 500, sedangkan di luar kegagalan hanya menjadi `tidak_terbaca` dan sisa status tetap tampil. Dibaca sesudah snapshot supaya keterangan tidak lebih basi daripada jadwal yang ditampilkan. Harganya satu kueri kecil tambahan per muat panel.
- **Gerbang tidak berubah:** flag `follow_up` mati ⇒ 404 `FEATURE_DISABLED` sebelum yang lain; lalu akses lihat percakapan (di luar akses ⇒ 404); `killStatus` hanya ada pada jawaban 200 sesudah keduanya. Tidak ada route, izin, atau flag baru.
- Kill switch fitur lain (mis. `ai_reply`) **tidak dihitung**: ia tidak menghentikan follow-up (**D-65**); panel menambah satu kalimat di lipatan "Arti opt-out dan jeda" yang menyatakannya.

### 2.3 Panel (`src/components/follow-up-panel.tsx`)

1. **`KillBlock`** di atas jadwal: `menyala` ⇒ `Notice` merah (`role="alert"` lewat `Notice`) berisi `label` dan daftar `levelLabels`; `tidak_terbaca` ⇒ `Notice` kuning netral dengan tombol **"Coba lagi"** dan **tanpa** kata "menyala"; `tidak_menyala` ⇒ satu baris abu-abu yang menyatakan bahwa pemeriksaan dilakukan. Kelompok diberi `aria-label` "Status kill switch follow-up chat ini".
2. **Lencana "Siap" tidak pernah tampil tanpa keterangan** (`ReadyBadge`): "Siap" hanya bila `tidak_menyala`; `menyala` ⇒ "Siap, tetapi ditahan kill switch"; `tidak_terbaca` ⇒ "Siap, kill switch tidak dapat diperiksa".
3. **Klien menolak jawaban tanpa `killStatus`** (galat "Status follow-up tidak terbaca dari server. Coba muat ulang."): kombinasi klien baru dan server lama tidak boleh menghasilkan "Siap" tanpa keterangan.
4. **Muat ulang gagal (RB-2).** Bila muat ulang gagal padahal data lama masih ada, keadaan kill switch pada pemuatan sebelumnya **tidak** dinyatakan pasti ke arah mana pun: `killShown(k, loadErr)` mengganti keterangan dan lencana dengan keadaan `tidak_terbaca` yang netral ("Kill switch: tidak dapat diperiksa karena status gagal dimuat ulang. Keterangan kill switch pada pemuatan sebelumnya tidak dapat dipastikan masih berlaku, jadi panel belum dapat memastikan apakah follow-up chat ini sedang dihentikan."). Kalimat ini satu-satunya teks keadaan yang dibuat panel sendiri (kegagalannya terjadi di klien). `loadErr` baru kosong lagi saat muat ulang **berhasil**; tombol "Coba lagi" tidak dobel (galat muat di atasnya sudah punya satu).
5. **Kalimat bersyarat (RB-3).** Janji pembatalan pada kalimat `menyala` sengaja **tidak absolut** ("Sistem dirancang membatalkan … (bergantung pada pekerja yang berjalan dan jam server yang sinkron)"), karena pembanding riwayat `engaged_at` > `created_at` melintasi jam aplikasi dan jam basis data dan pekerjanya harus berjalan (ADR-0046 §9.1 butir 15; `runner.ts`, batas jujur). Klaim "follow-up tidak dikirim selama kill switch itu menyala" juga **bersyarat** (peninjau R2B-1): kalimatnya berbunyi "Sistem memeriksa kill switch tepat sebelum tiap pengiriman, sehingga …" dan menyebut bahwa pengiriman yang sudah melewati pemeriksaan terakhir beberapa detik sebelum kill switch dinyalakan masih dapat selesai, karena pemeriksaan sebelum kirim (kontrak #7) dan panggilan Meta tidak atomik (ADR-0040 §5).
6. **Halaman pengaturan** (`follow-up-settings.tsx`, bagian "Tim dan teks"): satu paragraf statis bahwa "Siap" berarti pengaturan tim lengkap, **bukan** jaminan terkirim; kill switch global, fitur, channel, atau chat menghentikannya; keadaan per percakapan tampil di panel inbox; spanduk merah inbox menampilkan global, fitur, dan channel.

### 2.4 Kalimat "teks baru langsung berlaku" (P115-4)

`liveTextNote(step, team)` (fungsi murni di `follow-up-settings.tsx`) menghasilkan kalimat **hanya bila `team.active && team.enabled`** (kondisi efektif yang dipakai runner, yaitu `isTeamFollowUpReady(...).enabled`: tim ada, aktif, dan follow-up diaktifkan), **bukan** `ready`:

> "Follow-up tim ini sudah diaktifkan: teks FU-n yang Anda simpan LANGSUNG berlaku untuk langkah FU-n tim ini yang belum dikirim, termasuk yang sudah dijadwalkan sebelumnya. Pastikan teksnya sudah final sebelum disimpan."

- Dirender `div.notice.info` dengan `role="note"` (bukan `Notice`/status) **tepat di atas** tombol "Simpan sebagai versi baru" tiap langkah; tombol memuat `aria-describedby` ke kalimat itu. Kalimat per langkah (FU-1 dan FU-2), karena tiap langkah punya tombol simpan sendiri.
- Isi dibatasi pada yang dibuktikan kode (runner membaca teks versi terbaru di titik komit tiap langkah); tanpa janji waktu dan tanpa kata "aktif" yang tidak berdasar. Tim yang diaktifkan tetapi "Belum siap" tetap mendapat kalimat; tim nonaktif yang `enabled`-nya masih `true` tidak.
- Tanpa API, state, atau tombol baru; tanpa konfirmasi tambahan sebelum menyimpan, tanpa draf atau pratinjau.

### 2.5 Tes penjaga P110-3 dan P108-5: tes saja, tanpa perubahan perilaku

- **P110-3** — `tests/integration/tahap4-p110-3-batch-ditutup-saat-komit.test.ts` (`@tahap-4`): lewat pipeline nyata, batch yang **disebut** di teks model (dengan `kode_batch` **kosong**, supaya jalur lama `tidak_ada_jadwal_terbuka` tidak menangkapnya) ditutup di antara keputusan dan komit ⇒ jawaban **ditahan** dengan alasan `status_pendaftaran_berubah:batch_disebut_tidak_terbuka` dan **dieskalasi**. Sela dibuka tanpa kait produksi: koneksi pemilik menahan `FOR UPDATE` baris batch; keputusan membaca dengan `SELECT` biasa (tidak menunggu), titik komit mengantre di `FOR SHARE`; tes menutup batch di transaksi penahan lalu `COMMIT`. Empat cara menutup (status manual, penuh, diarsipkan, cut-off lewat) ditambah bentuk angka (batch 17), dengan tiga kontrol.
- **P108-5** — `tests/integration/tahap6-followup-p108-5-riwayat-kill-switch-komit.test.ts` (`@tahap-6`): kill switch menyala **lalu dilepas** di antara penyapu dan titik komit ⇒ titik komit membatalkan lewat **riwayat** (`kill_switch:<cakupan>`), 0 pesan, 0 POST ke Meta; jalur A (fungsi berurutan: `sweepFollowUps` → `claimStep` → nyala → lepas → `processStep`) dan jalur B (`runAt` utuh dengan penahan kunci percakapan), untuk keempat cakupan; lima kontrol (tanpa kill switch ⇒ terkirim; kill switch fitur `ai_reply`, channel lain, dan chat lain tidak membatalkan).
- **Makna "bukti tesnya bekerja".** Kedua tes **lulus di `main`** karena kodenya sudah benar; mereka **bukan** reproduksi dan tidak boleh ditulis "gagal di `main`". Buktinya adalah **pencabutan sementara**: mencabut penerusan `disebut` (P110-3) atau pemeriksaan `killSwitchSince` (P108-5) membuat tes gagal; kode dikembalikan dan `git diff` berkas itu kosong. Hasil angka ada di laporan §4.2c.
- Helper penahan kunci baris ditulis **lokal** di tiap berkas (preseden `hold`/`waitWaiters` di `tahap6-followup-batal-percakapan.test.ts`); tidak ada helper bersama baru.

### 2.6 Bukti uji PR R2

1. **Tag.** P110-2 dan P110-3 = `@tahap-4` (berkas `tests/*/tahap4-p110-*`); P108-5, P115-3, P115-4 = `@tahap-6`. Satu tag per tes, ditulis pada judul `describe`/`it` (`scripts/test-tag-report.mjs`); tidak menyebut tag lain di judul tes baru.
2. **Gagal di `main`, lulus di PR.** Berkas tes baru dijalankan terhadap `src/` dari `main` (berkas `src` ditimpa sementara di dalam kunci Vitest, dikembalikan, kebersihan diperiksa dengan `git diff` dan sha256). Tes kontrol dan karakterisasi yang sengaja lulus di `main` ditandai di laporan.
3. **Tiga jam.** `scripts/bukti-uji.sh tiga-jam <berkas tes…>` (alat pengembang **lokal**; bukan bagian CI; tidak masuk `verify-all`; butuh root, paket `faketime`, dan klaster PostgreSQL Debian): menjalankan Vitest pada tiga jam (dini hari 03.10, siang 12.30, malam 22.45 WIB; jam nyata = label + 7 menit supaya tidak jatuh di tepi jam `recentLocalInstant`) dengan jam **aplikasi dan database** digeser serempak (libfaketime), membaca kedua jam sebelum tes dan **membatalkan bukti** bila selisih dari target > 90 detik, serta selalu menyalakan ulang klaster dengan jam normal. Alasan menggeser keduanya: pembanding riwayat kill switch dan banyak keputusan runner membandingkan jam aplikasi dengan `now()` basis data (ADR-0046 §9.1 butir 15). **Tidak** ada helper `pada3Jam`, `tests/jam-uji.json`, atau job CI tiga jam (dipangkas; keputusan penyatu R2 K2). Hasil dicatat di `uji-tiga-jam.md` bila sudah dijalankan; bila berkas itu belum ada, hasilnya **belum ada**.
4. **Tangkapan layar.** Spek E2E `tests/e2e/tahap6-followup-ui.spec.ts` menulis potongan wilayah (bukan halaman penuh) ke `E2E_SHOT_DIR` pada lebar `E2E_SHOT_VIEWPORT` (1280x800 komputer dan 390x844 HP), `deviceScaleFactor` 1, hanya data sintetis "CONTOH"/"E2E". Tanpa variabel itu spek hanya memeriksa dengan asersi bahwa panel dan kartu tim muat di 390 **dan** 1280 (tanpa geser samping). Berkas PNG **tidak dipindai** guard (berkas biner dilewati `scripts/lib-files.mjs`): pemeriksaan isinya manual (tanpa nomor, surel, nama pelanggan asli). Pembaca layar **tidak** diuji.
5. **Baseline.** `tests/baseline-counts.json` hanya naik, ke hitungan aktual `npm run test:report` dan E2E penuh (bukan perkiraan); diubah oleh pelaksana PR, bukan oleh dokumen ini.

## 3. Alternatif yang tidak diambil

| Alternatif | Alasan ditolak |
|---|---|
| **A. Fungsi baca baru `readEngagedKillLevels`** | **Dipilih.** |
| B. Memakai satu panggilan `checkAutomation` | Hanya satu baris yang tidak tentu; tidak dapat menampilkan beberapa tingkat; galat baca menjadi "diblokir" (fail-closed), bukan "tidak diketahui" |
| C. Empat panggilan `checkAutomation` (satu per tingkat) | Panggilan global menutupi tingkat lain karena pemeriksaan berhenti di hasil pertama; empat kueri; galat per kueri sulit dibedakan |
| D. `SELECT` langsung ke `kill_switches` di `view.ts` | Melintasi batas modul (AGENTS.md §5): modul follow-up dilarang menyentuh tabel kill switch lewat ORM |
| E. Menambah tingkat chat ke `getEngagedKillSwitches` (jalur spanduk inbox) | Fungsi itu membawa `reason`/`scopeRef` dan tidak punya penanganan galat; mengubahnya berisiko pada spanduk inbox yang sudah dijaga tes |
| F. Menambah `killStatus` ke detail percakapan inbox | Dua sumber data untuk satu keterangan; panel sudah punya muat sendiri |
| G. Konfirmasi tambahan sebelum menyimpan teks tim aktif, atau draf/pratinjau | Fitur baru (di luar lingkup); kalimat di dekat tombol sudah memenuhi permintaan audit |
| H. Helper tiga jam di dalam tes (`pada3Jam`) dan job CI tiga jam | Dipangkas (keputusan penyatu R2 K2): jam nyata digeser oleh skrip lokal cukup untuk bukti simulasi; job CI menambah waktu dan kompleksitas tanpa bukti nyata |

## 4. Yang tidak dikerjakan (disengaja)

| Tidak dikerjakan | Alasan |
|---|---|
| Polling atau muat ulang otomatis panel; spanduk tingkat chat di inbox | Fitur baru; batas jujur §6 butir 1 |
| Menampilkan kill switch yang **pernah** menyala lalu dilepas sebagai keterangan tersendiri | Yang ditampilkan hanya yang **sedang** menyala; riwayat hanya berpengaruh lewat pembatalan jadwal oleh pekerja |
| Keterangan kill switch dinamis di halaman pengaturan | Cukup satu kalimat statis (ASUMSI R2-5) |
| Tes riwayat kill switch di fase `preSend` (varian C untuk P108-5) | Dipangkas (K2); kode `evaluate` yang sama dipakai tetapi tidak dijaga tes tersendiri (§6 butir 5) |
| Menyimpan mutan permanen (`scripts/mutasi/`) untuk pencabutan P110-3 dan P108-5 | Di luar lingkup; baris sebelum/sesudah pencabutan ada di laporan §4.2c |
| `readEngagedKillLevels` mencatat galat ke log | Mengubah modul kill switch di luar kebutuhan; pengamatan peninjau dicatat (§6 butir 7) |
| Mengubah `review_flag` atau audit batch pada tahan di titik komit (P110-3) | Tidak mengubah perilaku; usulan perbaikan rendah (ASUMSI R2-10) |

## 5. Konsekuensi

- Pembaca panel selalu mendapat keterangan kill switch yang berasal dari pembacaan server saat dimuat, atau penjelasan bahwa keterangan itu tidak dapat diperiksa. "Siap" tidak lagi bermakna ganda (kesiapan tim vs boleh terkirim).
- Satu kueri `SELECT` tambahan per muat panel; tidak ada penulisan, migrasi, atau permukaan API baru.
- Daftar impor tes statis modul follow-up dari `@/modules/kill-switch` bertambah satu nama (lihat §9). Penjaga baru S1–S3 mempersempit apa yang boleh dilakukan fungsi baru itu.
- Pengelola yang menyimpan teks pada tim aktif melihat peringatan sebelum menekan simpan.
- Dua perlindungan yang selama ini hanya dijaga kode kini dijaga tes: bila baris penerusan `disebut` atau pemeriksaan `killSwitchSince` dicabut, CI gagal.

## 6. Batas jujur

1. **Panel tidak memuat ulang sendiri.** Keterangan hanya sesegar pemuatan terakhir ("Dimuat pukul …"/"Muat ulang"); penanda perubahan detail percakapan tidak memuat kill switch. Spanduk merah inbox (polling) menampilkan global, fitur, dan channel; **tingkat chat hanya terlihat di panel**.
2. **Hanya yang sedang menyala.** Kill switch yang pernah menyala sesudah jadwal dibuat lalu dilepas membatalkan jadwal pada pemeriksaan berikutnya tetapi tidak tampil sebagai keterangan; jadwal dapat tampil "Menunggu jadwal" sampai pekerja membatalkannya (sekitar satu menit; lebih lama bila pekerja mati; di E2E tidak ada pekerja).
3. **Pembaca lewat pengalihan tim** melihat "(channel)" untuk channel yang mungkin tidak dapat ia buka (tanpa nama/id).
4. **"Tidak dapat diperiksa" ≠ alasan batal "Pemeriksaan kill switch gagal".** Yang pertama adalah pembacaan saat tampilan; yang kedua dari pembacaan penjadwal/pekerja (ADR-0048). Keduanya tidak boleh ditulis "menyala".
5. **E2E untuk "tidak dapat diperiksa" memakai penimpaan jawaban di peramban** (jawaban GET status ditimpa atau jaringan diputus), **bukan** server yang gagal membaca; bentuk dari server dijaga tes integrasi (SELECT dicabut ⇒ 200 + `tidak_terbaca`). E2E tidak membuktikan bahwa kegagalan baca server terlihat di peramban nyata.
6. **Varian `preSend` tidak dijaga tes.** P108-5 menjaga riwayat kill switch di **titik komit**; riwayat di fase `preSend` memakai kode `evaluate` yang sama tetapi tidak punya tes sendiri (pada praktiknya titik komit membatalkan lebih dulu). P110-3 hanya menjaga pembacaan di titik komit (`FOR SHARE`); celah milidetik sampai detik **sesudah** komit dan sebelum panggilan Meta tetap ada (ADR-0040 §5); jawaban yang sudah tercatat tidak ditarik.
7. **Pengamatan yang tidak dikerjakan:** `readEngagedKillLevels` menelan semua galat tanpa log; label keterangan "tidak dapat diperiksa" dari server berakhir "Coba muat ulang." sedangkan tombolnya "Coba lagi" (keduanya memuat ulang).
8. **Kalimat bersyarat.** Janji "tidak dihidupkan kembali" bergantung pada pekerja yang berjalan dan jam server yang sinkron (§2.3 butir 5).
9. **Tes statis memakai pencocokan teks sumber** (S1 dan sebagian tes teks langsung): rapuh terhadap refaktor tata letak, sengaja, supaya perubahan sah memaksa pembaruan tes secara sadar.
10. **Kalimat P115-4 mengikuti daftar tim yang terakhir dimuat** (pengelola lain yang baru mengaktifkan tim ⇒ kalimat muncul sesudah muat ulang); tidak ada draf, pratinjau, atau konfirmasi.
11. **Bukti tiga jam dan tangkapan layar** bergantung pada mesin pengembang (Debian/Ubuntu, root, `faketime`); hasilnya adalah catatan terukur, bukan bukti yang dapat diulang di mana saja. E2E pada tiga jam tidak termasuk (Chromium di bawah libfaketime belum dicoba pada PR ini).
12. **Semua hasil berstatus Terbukti simulasi.** Tidak ada bukti Meta nyata, pembaca layar, atau staging.
13. **Label alasan batal masih berbunyi "Kill switch menyala (…)"** pada riwayat jadwal ("Dibatalkan karena: Kill switch menyala (chat ini)"; label dari ADR-0048/PR B2, bukan dari PR ini). Sesudah kill switch dilepas, label itu (peristiwa lampau, bentuk kini) dapat tampil bersama keterangan "tidak ada yang menyala … saat status dimuat". Dibiarkan: mengubahnya menyentuh asersi lama tahap-6 (view-units, api) di luar lingkup R2; peninjau putaran 2 (R2B-2) mencatatnya sebagai kerancuan kecil. Perbaikan yang diusulkan bila pemilik menghendaki: label alasan batal menjadi "Dihentikan kill switch (…)" dengan pembaruan asersi lama satu per satu.
14. **Penjaga struktur diperkuat (R2B-3), tidak dilonggarkan:** tes statis modul follow-up kini menyelesaikan impor ke berkas (alias `@/…` dan jalur relatif) dan melarang impor dinamis ke modul kill-switch; sebelumnya hanya mencocokkan awalan teks alias.

## 7. Pengujian yang mengunci keputusan (hasil tidak dicatat di sini)

- **P115-3** (`@tahap-6`): `tests/unit/tahap6-followup-kill-units.test.ts` (bentuk `killStatusView`, urutan tingkat, tiga keadaan, kata terlarang, kalimat bersyarat RB-3, `killShown` RB-2 dijalankan dari sumber, penjaga S1–S3, panel memakai `killShown`); `tests/integration/tahap6-followup-kill-panel.test.ts` (respons status membawa `killStatus` untuk global/channel/fitur/chat dan kombinasinya, tidak menghitung channel lain, chat lain, dan `ai_reply`, SELECT dicabut ⇒ 200 + `tidak_terbaca`, tanpa alasan bebas/id; hak akses dan gerbang flag tetap); E2E `tests/e2e/tahap6-followup-ui.spec.ts` skenario **3b** (jalur nyata `PUT /api/v1/kill-switch`, 390 dan 1280).
- **P115-4** (`@tahap-6`): `tests/unit/tahap6-followup-teks-langsung-units.test.ts` (fungsi murni, matriks `active`/`enabled`, isi, letak, `aria-describedby`); `tests/integration/tahap6-followup-teks-langsung-berlaku.test.ts` (karakterisasi: perilaku server memang demikian; **bukan** reproduksi); E2E skenario **2** (asersi tambahan) dan **2d**.
- **P110-3** (`@tahap-4`) dan **P108-5** (`@tahap-6`): berkas pada §2.5.
- **P110-2** (`@tahap-4`): lihat [ADR-0044](0044-sumber-sah-jadwal-lokasi-dan-status-pendaftaran-d55.md) §10.5.

## 8. Kontrak inti (AGENTS.md §6)

Tidak ada yang berubah. #1 (izin): tanpa route atau izin baru; gerbang flag → akses tidak berubah. #6 dan #7 (pemeriksaan ulang, kill switch): `checkAutomation`, `killSwitchSince`, runner, dan jadwal **tidak disentuh**; fungsi baru hanya menampilkan dan dijaga S1–S3 agar tidak menjadi penulis atau penegak. Bila ternyata perubahan kontrak dibutuhkan, pekerjaan berhenti dan ditanyakan (perintah pemilik).

## 9. Perubahan pada tes yang sudah ada

Tidak ada tes dihapus atau di-skip. Tiga asersi lama berubah karena perilaku memang bertambah (P115-3); rincian satu per satu ada di [`docs/reports/tahap-6.md`](../reports/tahap-6.md) §6.3 dan tidak disalin ke sini agar tidak ada dua sumber:

1. `tests/integration/tahap6-followup-api.test.ts` `VIEW_KEYS` bertambah `killStatus` (maksud tes tetap: hanya kunci yang dirancang; dipakai juga oleh tes data minimum).
2. `tests/integration/tahap6-followup-api.test.ts` `toEqual` badan status percakapan tanpa jadwal ditambah `killStatus` keadaan `tidak_menyala` (teks literal dipatok terpisah di tes unit supaya tes ini bukan sekadar menyalin konstanta).
3. `tests/unit/tahap6-followup-struktur-units.test.ts` daftar nama yang boleh diimpor modul follow-up dari `@/modules/kill-switch`: `["checkAutomation","killSwitchSince"]` → `["checkAutomation","killSwitchSince","readEngagedKillLevels"]`. Tidak melemah (dan diperkuat sesudah tinjauan putaran 2: impor diselesaikan ke berkas, impor dinamis dilarang): penulis tetap dilarang dan larangan tabel `kill_switches` lewat ORM tetap; ditambah penjaga S1–S3. Penyesuaian daftar impor ini adalah alasan ADR ini wajib ada (AGENTS.md §10.2).

Spek E2E mendapat skenario baru (2d, 3b), asersi tambahan di skenario 2, dan pembantu tangkapan layar (`deviceScaleFactor: 1`, wilayah, pemeriksaan muat); asersi lama skenario lain tidak diubah. **P115-4, P110-2, P110-3, dan P108-5 tidak mengubah asersi lama.**

## 10. Prasyarat dan langkah pemilik/operator

1. **Jangan menyalakan `follow_up`** sebelum D-50 butir (2) terpenuhi (staging) atau tanpa keputusan tertulis (production). Temuan R2 berstatus **Dikerjakan (terbukti simulasi); menunggu verifikasi auditor** di laporan §9; hanya auditor yang menutupnya.
2. Pemilik/operator memeriksa di staging (tanpa mengirim apa pun ke pelanggan): kill switch chat/channel/fitur/global dinyalakan lalu panel dimuat ulang menulis blok merah dan lencana "Siap, tetapi ditahan kill switch" (runbook FUP-9); teks tim aktif memperlihatkan kalimat "LANGSUNG berlaku". **Belum dapat diuji** oleh developer.
3. Pemilik menjawab pertanyaan di §11 atau membiarkan usulannya berlaku.
4. Pemilik/auditor menjalankan ulang `scripts/bukti-uji.sh tiga-jam` bila ingin mengulang bukti tiga jam di mesin sendiri (lihat §6 butir 11).

## 11. ASUMSI R2 dan pertanyaan untuk pemilik

Pertanyaan berikut dijawab dengan **usulan** perencana (keputusan penyatu R2 K1); **tidak ada ID keputusan baru** di `docs/decisions.md` (berkas itu milik pemilik dan tidak diubah). Pemilik boleh mengoreksi; sampai itu, usulan dipakai dan ditandai **ASUMSI R2-n**. Asumsi khusus P110-2 (P1–P6) ada di [ADR-0044](0044-sumber-sah-jadwal-lokasi-dan-status-pendaftaran-d55.md) §10.4.

| ID | Pertanyaan | Usulan yang dipakai |
|---|---|---|
| **R2-1** | Saat tidak ada kill switch yang menyala, apakah panel menulis baris abu-abu positif "tidak ada yang menyala … saat status dimuat"? | **Ya** (pemeriksaan terlihat dilakukan, bukan hanya tidak ada peringatan) |
| **R2-2** | Teks blok, lencana, dan keterangan "tidak dapat diperiksa" seperti §2.2–§2.3? | **Ya** |
| **R2-3** | Panel boleh tidak memuat ulang sendiri (batas jujur dicatat)? | **Ya** |
| **R2-4** | Satu fungsi baca baru plus satu nama pada daftar impor tes statis (bukan jalur lain)? | **Ya** |
| **R2-5** | Halaman pengaturan cukup satu kalimat statis tentang arti "Siap"? | **Ya** |
| **R2-6** | Pembaca yang masuk lewat pengalihan tim boleh melihat "(channel)" tanpa nama/id? | **Ya** |
| **R2-7** | Kill switch yang pernah menyala lalu dilepas tidak ditampilkan sebagai keterangan tersendiri? | **Ya** |
| **R2-8** | "Tim yang sudah aktif" (P115-4) = follow-up diaktifkan **dan** tim aktif (bukan "Siap"); kalimat per langkah; tanpa konfirmasi tambahan, tanpa kalimat untuk tim yang belum diaktifkan, tanpa kalimat ketiga "pesan yang sudah dikirim tidak berubah"? | **Ya** untuk semuanya |
| **R2-9** | P110-3: tes menegaskan eskalasi (AI Off `eskalasi`, `ai_escalations` default, pengantar resmi, audit) dan **tidak** menegaskan `review_flag`, karena kode tidak menyetelnya pada tahan di titik komit? | **Ya** (tidak mengubah perilaku) |
| **R2-10** | P110-3: audit tahan di titik komit hanya memuat `reason` dan `program` (tanpa kode batch yang menutup; tahan di keputusan memuat `batchTutupDisebut`); dibiarkan atau diperbaiki? | **Dibiarkan** di PR ini; dicatat sebagai perbaikan rendah |
| **R2-11** | P108-5: varian riwayat kill switch di fase `preSend` dijaga tes sendiri? | **Tidak sekarang**; bila ingin, satu tes tambahan di berkas P108-5 dengan teknik `starveSendSlots`/`raceCommitToSend` (`tahap6-followup-runner.test.ts`) |
| **R2-12** | Tag: P110-2/P110-3 = `@tahap-4` (memperluas tahap pembuat kode yang diubah), P108-5/P115-3/P115-4 = `@tahap-6`; tidak dua tag sekaligus? | **Ya** |
| **R2-13** | Boleh `scripts/bukti-uji.sh` ditambahkan ke repo sebagai alat lokal (bukan CI; tanpa mengubah `package.json`, CI, atau produksi)? | **Ya**; tanpa itu bukti tiga jam tidak dapat diaudit ulang |
| **R2-14** | Tiga jam: 03.10, 12.30, 22.45 WIB dengan jam nyata digeser +7 menit; Vitest wajib, E2E pada tiga jam tidak? | **Setuju** (E2E tiga jam ditulis sebagai belum dapat diuji) |
| **R2-15** | PNG tangkapan layar (potongan wilayah, data sintetis) boleh dikomit di `docs/reports/bukti/tahap-6-r2/`, atau cukup dilampirkan di PR? | **Dikomit** (auditor membuka dari komit; artefak CI kedaluwarsa); diperiksa manual sebelum `git add` karena guard tidak memindai PNG |
| **R2-16** | Lebar "komputer" 1280 px menggantikan 1440 px yang dipakai PR sebelumnya? | **Setuju** |
| **R2-17** | Perlu job CI "tiga jam"? | **Tidak sekarang** (dipangkas; K2) |
| **R2-18** | Boleh ADR-0050 diberi kalimat "Pembaruan (R2)" di §4 dan §10 butir 1 tanpa menghapus teks asli? | **Ya** (dilakukan di PR ini) |
