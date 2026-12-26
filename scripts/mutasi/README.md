# Uji mutasi Tahap 5 (G5-07)

Penutup temuan **G5-07** (Rendah) pada audit Gate 5 (`docs/gates/gate-5.md`): *"20 mutan asli tidak tersimpan di repository, sehingga auditor harus menyusun ulang dari deskripsi."*
Folder ini menyimpan **definisi mutan** (`tahap5/mutan.json`) dan **skrip penjalannya** (`run.mjs`) supaya auditor dapat mengulang uji mutasi tanpa menyusun ulang.

Uji mutasi di sini = mengubah satu tempat pada `src/` secara sengaja (mis. menghapus syarat, membalik kondisi), menjalankan tes terkait, lalu melihat apakah tes **gagal** (mutan **tertangkap**) atau **tetap lulus** (mutan **lolos** = celah pada tes). Skrip mengembalikan `src/` seperti semula setelah setiap mutan.

## Status jujur (AGENTS.md §4)

| Hal | Status |
|---|---|
| Definisi 23 entri (20 nomor mutan + varian) dan skrip penjalan | **Dibuat**; anchor, sintaks hasil mutasi, dan berkas tes diperiksa otomatis oleh `--check` dan `tests/unit/tahap5-mutan-definisi.test.ts` (**Terbukti simulasi**: pemeriksaan statis atas sumber saat ini) |
| Bahwa tes `@tahap-5` menangkap tiap mutan pada kode saat ini | **Terbukti simulasi (lokal, 25–26 Des 2026): 23 dari 23 entri tertangkap, 0 lolos, 0 tidak valid** (tes asli sungguhan, database uji nyata; tanpa Meta/AI). Dijalankan oleh `node scripts/mutasi/run.mjs` pada pohon bersih (`pohonBersih: true`, `srcBersihAwal: true`; JSON hasil memuat `commit`, hash `mutan.json` dan hash berkas tes; Node v22.24.0, Vitest 5.1.1), `src/` kembali identik sesudahnya. Eksekusi pertama (25 Des 2026; 668 detik) pada pohon berbasis `main` `0d93df2`; **dijalankan ulang 26 Des 2026 (491 detik) pada pohon hasil merge `main` `bdd201f` (commit `1b6a62d`; `src/` identik dengan `main`)** dengan hasil sama, 23 dari 23 tertangkap. **Catatan:** (1) pada eksekusi pertama terhadap `main`, **M04b LOLOS** (lapis kedua `evaluateAndApply` di `labels/auto.ts` tidak diuji siapa pun; seluruh 76 tes `@tahap-5` hijau); itu temuan tes yang ditutup di PR ini oleh tes `pertahanan LAPIS KEDUA (G5-07, mutan M04b)` di `tests/integration/tahap5-autolabel.test.ts`, lalu M04b tertangkap; (2) **M05a** (celah G5-04 pada audit lama) kini tertangkap; (3) M13/M14: nomor baris Lampiran A (129/62) tidak cocok dengan `export.ts` saat ini, mutan didefinisikan dari deskripsi; (4) hasil ini berlaku untuk pohon saat dijalankan, bukan untuk commit lain. |
| Sifat bukti | Mutan adalah alat bukti **simulasi** (database uji PostgreSQL nyata, Meta = mock). Bukan bukti **nyata** (Meta asli) |
| Hasil audit lama (Lampiran A `docs/gates/gate-5.md`) | Auditor menyusun ulang mutan dari deskripsi dan menjalankannya pada kode gabungan: seluruh baris M01–M20 dicatat **tertangkap** (ringkasan gate: "20/20 mutan") **kecuali varian M05a, yang lolos** pada saat itu dan menjadi **G5-04**. Sesudahnya tes `tahap5-autolabel` diberi asersi tambahan (lihat catatan M05a di bawah); apakah itu cukup menangkap M05a baru terbukti bila skrip dijalankan. **Lampiran A menulis M04a/b dan M16a/b sebagai SATU baris gabungan** (hasil "tertangkap" tidak dirinci per varian), jadi kolom "Hasil audit lama" untuk M04a, M04b, M16a, M16b berisi "tidak dirinci (Lampiran A menulis gabungan: tertangkap)" — bukan "tertangkap" per varian |
| Perilaku skrip penjalan (pemulihan `src/`, jurnal, sinyal, batas waktu, klasifikasi) | **Dibuat, belum diuji** dalam `npm test` pada commit ini (hasil lulus/gagal baru sah bila dijalankan dan dicatat). Jenis buktinya kelak **simulasi**: `tests/unit/tahap5-mutan-perilaku.test.ts` menjalankan `run.mjs` pada repo git sementara dengan Vitest PALSU (tanpa DB; lihat bagian "Tes untuk skrip ini"). Itu bukan bukti bahwa tes `@tahap-5` menangkap mutan |
| Hubungan definisi di sini dengan mutan asli pembangun | Definisi di sini adalah **rekonstruksi** dari Lampiran A dan `docs/reports/tahap-5.md` §4 terhadap kode di `main`, bukan salinan mutan asli (yang memang tidak tersimpan). Tafsiran yang meragukan ditandai pada kolom `catatan` (terutama **M04b**) |

Jangan menulis "tertangkap", "lulus", atau persentase di laporan/gate sebelum skrip dijalankan dan berkas hasilnya ada.

## Cara pakai

Jalankan dari akar repository.

```bash
node scripts/mutasi/run.mjs --list              # daftar mutan + lokasi anchor saat ini
node scripts/mutasi/run.mjs --check             # verifikasi anchor/sintaks/berkas tes, TANPA Vitest dan TANPA mengubah src/ (exit 1 bila ada yang rusak)
node scripts/mutasi/run.mjs --only M01          # uji coba satu mutan
node scripts/mutasi/run.mjs --only M01,M05a     # beberapa mutan
node scripts/mutasi/run.mjs                     # semua mutan set bawaan (tahap5)
node scripts/mutasi/run.mjs --luas              # tiap mutan dijalankan terhadap SEMUA berkas tes bertag @tahap-5 (protokol auditor Gate 5)
node scripts/mutasi/run.mjs --pulihkan          # pulihkan src/ dari jurnal bila eksekusi sebelumnya dimatikan paksa (lihat "Pengaman")
```

| Opsi | Arti |
|---|---|
| `--set <nama>` | Set mutan (bawaan `tahap5`; saat ini hanya itu) |
| `--only <id,id>` | Hanya mutan ini (tidak peka huruf besar/kecil; id tidak dikenal = galat) |
| `--check` | Hanya memverifikasi definisi (lihat di atas) |
| `--list` | Mencetak daftar lalu keluar |
| `--out <berkas>` | Berkas hasil JSON (bawaan `.test-results/mutasi-tahap5.json`) |
| `--luas` | Tes yang dijalankan = semua berkas `tests/integration` dan `tests/unit` yang memuat tag set (`@tahap-5`), bukan hanya `tesTerkait`. Lebih lambat, tetapi tidak berisiko "lolos palsu" karena tes penangkap tidak terdaftar |
| `--batas <detik>` | Batas waktu per eksekusi Vitest (bawaan 900; 30–7200). Lewat batas = **TIDAK VALID** |
| `--lewati-baseline` | Tidak menjalankan Vitest atas kode asli lebih dulu (tidak disarankan) |
| `--force` | Tetap jalan walau `src/` atau `tests/` punya perubahan belum di-commit (tidak disarankan; hasil dapat tidak berlaku untuk commit `HEAD` dan JSON mencatat `pohonBersih: false`). Bersama `--pulihkan`: menimpa berkas dengan byte asli dari jurnal walau isinya bukan versi mutan |
| `--bersuara` | Menampilkan keluaran Vitest di layar (selalu disimpan juga di log) |
| `--pulihkan` | Lihat bagian "Pengaman" |
| `--definisi <berkas>` | Memakai berkas definisi ini, bukan bawaan set. **Khusus uji skrip ini sendiri**; tercatat di JSON hasil (`definisi`, `penggantian`) |

Variabel lingkungan `MUTASI_ROOT` (akar repository pengganti) dan `MUTASI_VITEST_CMD` (berkas skrip Node pengganti `vitest.mjs`) **hanya untuk uji skrip ini sendiri** (repo sementara + Vitest palsu). Bila dipakai, skrip mencetak peringatan dan mencatat `penggantian` + `vitest: "DIGANTI …"` di JSON hasil; hasil seperti itu **bukan** hasil uji mutasi nyata dan tidak boleh dilaporkan sebagai bukti.

Kode keluar: `0` semua mutan yang dijalankan **tertangkap** (atau `--check`/`--list`/`--pulihkan` sukses) · `1` ada mutan **lolos** atau **tidak valid**, atau anchor rusak · `2` galat penggunaan atau prasyarat tidak terpenuhi (mis. `src/` kotor, baseline merah, skrip lain sedang berjalan).

### Prasyarat dan peringatan

- `npm ci` sudah dijalankan dan PostgreSQL uji tersedia seperti untuk `npm test` (`TEST_ADMIN_DATABASE_URL`). Setiap eksekusi Vitest **membuat ulang** database `teone_test` dari kosong (`tests/global-setup.ts`).
- **Hanya satu Vitest pada satu waktu** (database uji dibagi): jangan menjalankan `npm test`, `vitest`, atau E2E selagi skrip berjalan. Skrip menolak dijalankan dua kali bersamaan pada worktree yang sama (kunci `<git-dir>/mutasi-jurnal/.kunci`; `git rev-parse --absolute-git-dir`, khusus per worktree), tetapi tidak dapat mendeteksi Vitest yang dijalankan di luar skrip atau dari worktree lain yang memakai database uji yang sama. Hasil yang tercemar kegagalan semacam itu dijaga oleh klasifikasi dan konfirmasi (lihat "Klasifikasi"), bukan oleh kunci.
- **Jangan menyunting `src/` selama skrip berjalan.** Skrip menolak mulai bila `git status --porcelain src` **atau** `git status --porcelain tests` tidak kosong (kecuali `--force`): berkas tes-lah yang menentukan tertangkap/lolos, jadi hasil hanya berlaku untuk commit `HEAD` bila `tests/` bersih. Perubahan di luar `src/` dan `tests/` (mis. `mutan.json`) tidak menolak, tetapi dicatat (`pohonBersih`, `pohonPerubahan`, hash `definisi`) dan diperingatkan.
- Tidak dijalankan di CI: satu eksekusi Vitest per mutan membuat total waktu panjang (durasi belum diukur). Cukup dapat diulang oleh auditor.
- Hanya Linux/macOS (pemutusan proses memakai grup proses).

## Cara kerja per mutan

1. Memeriksa seluruh definisi lebih dulu (anchor tepat 1x, sintaks, berkas tes); bila ada yang rusak, tidak ada yang diubah.
2. **Baseline:** menjalankan tes atas kode **asli**. Bila tidak hijau, skrip berhenti (exit 2): "tertangkap" tidak bermakna bila tes sudah merah sebelum mutasi.
3. Menyimpan byte asli berkas (di memori dan di jurnal `<git-dir>/mutasi-jurnal/<set>/<id>.json`, **di-fsync lebih dulu**, berisi sha256 asli dan sha256 mutan), menulis versi mutan (anchor `find` diganti `replace`), lalu menjalankan `vitest run <tesTerkait…> --reporter=json`.
4. **Selalu** menulis kembali byte asli (blok `finally`, penangan `SIGINT`/`SIGTERM`/`SIGHUP`, penangan `exit`, `uncaughtException`, dan `unhandledRejection`; semuanya **menghentikan proses Vitest lebih dulu**, baru memulihkan), membaca ulang berkas dan memastikan isinya identik, **baru sesudah itu** menghapus jurnal. Bila penulisan ulang atau verifikasi gagal, jurnal **dipertahankan**, skrip mencetak instruksi `--pulihkan`, dan keluar dengan kode 2.
5. Mengklasifikasikan hasil. Untuk mutan yang tampak **tertangkap**, berkas tes yang gagal dijalankan ulang pada kode **asli** (konfirmasi); hanya bila hijau mutan dikreditkan tertangkap. Hasil dicatat (stdout + JSON). Setelah semua mutan: verifikasi akhir `git diff --quiet -- src` (atau, bila `--force`, sidik jari `git diff` sama dengan keadaan awal).

### Klasifikasi

| Status | Arti | Dasar |
|---|---|---|
| **TERTANGKAP** | Perubahan perilaku diperhatikan oleh tes | ≥ 1 asersi tes **gagal**, **tanpa** tanda infrastruktur/timeout pada pesan kegagalan mana pun, **dan** berkas yang gagal **hijau** saat dijalankan ulang pada kode asli (`konfirmasiAsli.status = "hijau"`) |
| **LOLOS** | Celah: tes tidak memperhatikan perubahan | exit 0, ≥ 1 tes berstatus **passed**, dan **tidak ada** tes skipped/pending/todo. Hanya status `passed` dihitung lulus |
| **TIDAK VALID** | Tidak ada kesimpulan; **bukan** tertangkap dan **bukan** lolos | Berkas tes gagal dimuat (galat sintaks/impor) tanpa asersi gagal; tanpa laporan Vitest (mis. database uji mati); waktu habis; tanpa tes yang dijalankan atau tanpa tes lulus; ada tes yang **dilewati** (skipped/todo); exit ≠ 0 tanpa tes gagal; **tanda infrastruktur/timeout** pada pesan kegagalan; atau konfirmasi pada kode asli **tidak hijau** (flaky/infrastruktur) |

Tanda infrastruktur/timeout (`POLA_INFRASTRUKTUR` di `lib.mjs`): `ECONNREFUSED`, `ECONNRESET`, `database/relation/role/schema "…" does not exist`, `too many clients`, `remaining connection slots`, `terminating connection`, `connection terminated`, `server closed the connection unexpectedly`, `the database system is starting up/shutting down`, `Hook timed out`, `Test timed out`. Sebabnya: database uji `teone_test` dibagi dan dibuat ulang oleh setiap Vitest (juga dari worktree lain); eksekusi lain dapat menjatuhkannya di tengah mutan, sehingga tes gagal tanpa ada hubungannya dengan mutan. Pola ini **sengaja konservatif**: mutan yang HANYA ditangkap lewat timeout atau galat database akan berstatus TIDAK VALID dan perlu diperiksa manual (`log/<id>.log`, ulangi dengan `--only <id>`), daripada dikreditkan tertangkap secara keliru. Konfirmasi menambah satu eksekusi Vitest per mutan yang tampak tertangkap (waktu total bertambah).

Catatan: mutan yang membuat kode melempar galat runtime biasa (bukan pola di atas) tetap terhitung tertangkap bila tes gagal dan konfirmasi hijau. Periksa `tesGagal` dan `pesan` pada JSON bila perlu menilai apakah penangkapnya sungguh asersi perilaku.

## Kolom hasil

Berkas JSON (`.test-results/mutasi-tahap5.json`, tidak di-commit; skema 2) berisi metadata dan larik `hasil`. Metadata: `commit` (HEAD), `srcBersihAwal`, **`pohonBersih`** (hasil `git status --porcelain` penuh kosong) dan **`pohonPerubahan`** (maks. 50 baris bila tidak bersih), **`definisi`** (`berkas` + `sha256` berkas definisi mutan), **`berkasTes`** (sha256 tiap berkas tes yang dijalankan), **`penggantian`** (bukan `null` bila `MUTASI_ROOT`/`MUTASI_VITEST_CMD`/`--definisi` dipakai: hasil bukan hasil nyata), `node`, `vitest`, `lingkupTes`, `baseline`, `ringkasan`, `srcKembaliSepertiAwal`. Hasil hanya boleh dikutip sebagai bukti untuk commit `HEAD` bila `pohonBersih` bernilai `true` dan `penggantian` bernilai `null`. Kolom larik `hasil`:

| Kolom | Arti |
|---|---|
| `id`, `berkas`, `baris` | Mutan, berkas yang diubah, dan nomor baris anchor saat dijalankan |
| `deskripsi`, `hasilAudit` | Deskripsi perubahan dan hasil pada audit Gate 5 (pembanding) |
| `status` | `tertangkap` · `lolos` · `tidak_valid` |
| `alasan` | Penjelasan klasifikasi |
| `tesDijalankan` | Berkas tes pada eksekusi itu |
| `jumlahTes`, `jumlahTesGagal`, `tesGagal` (maks. 10), `berkasGagal` | Ringkasan hasil Vitest |
| `pesan` | Pesan kegagalan pertama (dipotong; hanya untuk mutan tertangkap) |
| `exitCode`, `durasiDetik`, `log` | Kode keluar Vitest, durasi, dan jalur log (`.test-results/mutasi-tahap5/log/<id>.log`) |
| `konfirmasiAsli` | Hanya untuk mutan yang tampak tertangkap: hasil menjalankan ulang berkas yang gagal pada kode **asli** (`status` `hijau`/`tidak_hijau`, `alasan`, `tesDijalankan`, `log` `<id>.konfirmasi.log`). `null` bila tidak ada konfirmasi |

Tabel di stdout merangkum `id`, `berkas:baris`, `status`, `tes gagal/jumlah tes`, dan `durasi`.

## Pengaman terhadap `src/` yang tertinggal termutasi

- Skrip **tidak** memakai `git checkout -- src` (agar perubahan lain tidak terhapus); yang dilakukan adalah menulis kembali byte asli. Perilakunya diuji oleh `tahap5-mutan-perilaku` (mutan lolos, tertangkap, galat tulis, SIGINT, batas waktu, EPIPE/galat tak tertangani, SIGKILL + `--pulihkan`).
- **Jurnal dan kunci disimpan di dalam direktori git** (`<git-dir>/mutasi-jurnal/`; pada worktree = direktori git worktree itu), **bukan** di `.test-results/`, karena `scripts/verify-all.sh` menjalankan `rm -rf .test-results` pada baris awalnya. Jurnal di-fsync **sebelum** `src/` disentuh dan memuat sha256 asli dan mutan.
- Bila proses dimatikan paksa (`SIGKILL`, OOM, listrik padam) sehingga `src/` tertinggal termutasi, skrip menolak mulai ("Ada jurnal pemulihan…"). Jalankan `node scripts/mutasi/run.mjs --pulihkan`, lalu pastikan `git diff -- src` kosong.
- `--pulihkan` **hanya menimpa berkas yang isinya masih versi mutan** menurut jurnal. Bila isinya sudah sama dengan versi asli, tidak ada yang ditulis (jurnal basi dibuang). Bila isinya **bukan keduanya** (mis. Anda sudah memulihkan dengan `git checkout`, lalu menyunting/meng-commit berkas itu), `--pulihkan` **menolak** (exit 2) agar perubahan Anda tidak hilang; timpa dengan sengaja memakai `--pulihkan --force`. Jurnal yang rusak, tidak utuh (sidik jari tidak cocok), atau menunjuk berkas di luar `src/` tidak dipakai (exit 2). `--pulihkan` mengambil kunci eksekusi sehingga menolak berjalan saat eksekusi lain masih berlangsung.
- **Jurnal bukan jaminan mutlak.** Bila `--pulihkan` tidak menemukan jurnal, ia **tidak** menyatakan `src/` aman: ia menjalankan `git diff --quiet -- src` dan, bila ada perubahan, mencetak **PERINGATAN KERAS** (exit 1) beserta ringkasan diff. Satu-satunya pemeriksaan yang andal tetap `git diff -- src` sebelum commit/PR.
- Bila penulisan ulang berkas asli gagal (mis. disk penuh, izin berubah), jurnal **dipertahankan**, skrip mencetak `PEMULIHAN GAGAL` + instruksi `--pulihkan`, dan keluar dengan kode 2; eksekusi berikutnya menolak mulai.
- Pada **semua** jalur keluar darurat (sinyal, `exit`, `uncaughtException`, `unhandledRejection`, galat di `main`), proses Vitest anak dihentikan (SIGKILL pada grup prosesnya) **sebelum** `src/` dipulihkan, sehingga tidak ada proses Vitest yatim yang masih memakai database uji.
- Hasil Vitest per mutan disimpan di `.test-results/mutasi-tahap5/` (diabaikan git; boleh hilang). Log hanya berisi data uji sintetis; jangan di-commit atau ditempel ke laporan tanpa disamarkan.

## Tes untuk skrip ini

- `tests/unit/tahap5-mutan-definisi.test.ts` — definisi tidak membusuk (anchor, sintaks, berkas tes), `--check`/`--list`, klasifikasi hasil Vitest, dan keselarasan README/definisi. Membaca `src/`, sehingga **dikecualikan** dari tes yang dijalankan skrip.
- `tests/unit/tahap5-mutan-perilaku.test.ts` (+ `tests/helpers/mutasi-repo.ts`, `tests/fixtures/mutasi/vitest-palsu.mjs`) — menjalankan `run.mjs` pada **repo git sementara** (`MUTASI_ROOT`) dengan **Vitest palsu** (`MUTASI_VITEST_CMD`) yang keluarannya terkendali: lulus, gagal, gagal infrastruktur, dilewati, menggantung, berisik, merusak berkas sumber, atau membunuh induknya. Tanpa database, tidak menyentuh `src/` repository ini, beberapa detik. Jenis bukti: **simulasi** (Vitest palsu); yang diuji adalah perilaku pemulihan/klasifikasi skrip, bukan apakah tes `@tahap-5` menangkap mutan. Hasil lulus/gagalnya baru sah setelah `npm test` dijalankan dan dicatat. Juga **dikecualikan** dari tes yang dijalankan skrip (`TES_DIKECUALIKAN`).

## Daftar mutan

Kolom "Lampiran A" = lokasi menurut `docs/gates/gate-5.md`; nomor baris saat ini dapat bergeser (lihat `--list`). **Hasil run baru: belum dijalankan pada commit ini** untuk semua entri.

| ID | Berkas · Lampiran A | Perubahan | Tes terkait | Hasil audit lama | Hasil run baru |
|---|---|---|---|---|---|
| **M01** | `labels/auto.ts` · labels/auto.ts:60 | Hapus syarat waktu aktivasi: aturan ikut menilai pesan yang diterima SEBELUM aturan diaktifkan (backfill). | `tahap5-autolabel` | tertangkap | belum dijalankan pada commit ini |
| **M02** | `labels/auto.ts` · auto.ts:69 | Abaikan label yang dihapus admin: pemrosesan pesan lama memasang kembali label yang sudah dihapus admin. | `tahap5-autolabel` | tertangkap | belum dijalankan pada commit ini |
| **M03** | `labels/auto.ts` · auto.ts:62 | Abaikan AI Off: aturan yang tidak ditandai 'berjalan saat AI Off' tetap menerapkan label ketika AI sedang Off (D-17 ASUMSI). | `tahap5-autolabel` | tertangkap | belum dijalankan pada commit ini |
| **M04a** | `labels/auto.ts` · auto.ts:39 | Lapis pertama (handler event) tanpa pemeriksaan arah/sumber/history: pesan history, echo, dan pesan keluar ikut dicatat sebagai hasil pemrosesan. | `tahap5-autolabel` | tidak dirinci (Lampiran A menulis gabungan: tertangkap) | belum dijalankan pada commit ini |
| **M04b** | `labels/auto.ts` · auto.ts:49 | Lapis kedua (evaluateAndApply) tanpa pemeriksaan arah/sumber/history; lapis pertama di handler tetap utuh. | `tahap5-autolabel` | tidak dirinci (Lampiran A menulis gabungan: tertangkap) | belum dijalankan pada commit ini |
| **M05a** | `labels/auto.ts` · auto.ts:41 | Event ganda memproses ulang hasil yang sudah ada: handler mengambil baris hasil lama lalu memanggil processRun lagi (attempts/reason/outcome tertimpa). | `tahap5-autolabel` | lolos (G5-04) | belum dijalankan pada commit ini |
| **M05b** | `labels/auto.ts` · auto.ts:40 | Hapus onConflictDoNothing pada pencatatan hasil: event ganda menabrak UNIQUE per pesan dan melempar galat (hasil tidak idempoten). | `tahap5-autolabel` | tertangkap | belum dijalankan pada commit ini |
| **M06** | `labels/auto.ts` · auto.ts:54 | Aturan khusus channel berlaku di semua channel: filter channel aturan pada kueri aturan aktif dibuang. | `tahap5-autolabel` | tertangkap | belum dijalankan pada commit ini |
| **M07** | `labels/auto.ts` · auto.ts:61 | Tanpa periksa ulang agent: aturan terikat agent tetap diterapkan walau agent itu tidak lagi menempati channel. | `tahap5-autolabel` | tertangkap | belum dijalankan pada commit ini |
| **M08** | `labels/auto.ts` · auto.ts:67 | Label ganda: label yang sudah aktif ditulis ulang (riwayat dan audit ganda untuk pasangan percakapan-label yang sama). | `tahap5-autolabel` | tertangkap | belum dijalankan pada commit ini |
| **M09** | `pipelines/items.ts` · pipelines/items.ts:253 | Tanpa cek versi saat mengubah data pipeline: perubahan basi menimpa perubahan lain secara diam-diam (konflik tidak terdeteksi). | `tahap5-pipeline` | tertangkap | belum dijalankan pada commit ini |
| **M10** | `pipelines/items.ts` · items.ts:55 | Data pipeline terlihat di semua channel: penyaringan channel berizin pada visibleSql dibuang. | `tahap5-pipeline` | tertangkap | belum dijalankan pada commit ini |
| **M11** | `pipelines/items.ts` · items.ts:72 | Chat terkait terbuka tanpa akses chat: kondisi akses percakapan pada SELECT data pipeline dibuat selalu benar. | `tahap5-pipeline` | tertangkap | belum dijalankan pada commit ini |
| **M12** | `reports/metrics.ts` · reports/metrics.ts:55 | Laporan tanpa filter channel: cakupan channel pada percakapan baru, eskalasi, dan lead dibuat selalu benar. | `tahap5-reports` | tertangkap | belum dijalankan pada commit ini |
| **M13** | `reports/export.ts` · reports/export.ts:129 | Ekspor tanpa audit: pemanggilan writeAudit pada ekspor CSV diganti operasi kosong. | `tahap5-reports` | tertangkap | belum dijalankan pada commit ini |
| **M14** | `reports/export.ts` · export.ts:62 | CSV tanpa pelindung rumus: sel yang diawali = + - @ tidak lagi diberi awalan apostrof. | `tahap5-reports`, `tahap5-units` | tertangkap | belum dijalankan pada commit ini |
| **M15** | `conversations-messages/events.ts` · conversations-messages/events.ts:27 | Registri subscriber event kembali ke variabel modul (bukan globalThis): salinan modul ganda tidak berbagi daftar handler. | `tahap5-units` | tertangkap (tes perilaku) | belum dijalankan pada commit ini |
| **M16a** | `labels/service.ts` · labels/service.ts:143 | Menambah label di chat tanpa label.apply: jalur tambah label memakai aksi 'view' (chat.view) alih-alih 'label'. | `tahap5-labels` | tidak dirinci (Lampiran A menulis gabungan: tertangkap) | belum dijalankan pada commit ini |
| **M16b** | `conversations-messages/access.ts` · conversations-messages/access.ts:22 | Aksi 'label' pada akses percakapan dipetakan ke chat.view, bukan label.apply (ACTION_PERMISSION). | `tahap5-labels`, `tahap5-units` | tidak dirinci (Lampiran A menulis gabungan: tertangkap) | belum dijalankan pada commit ini |
| **M17** | `pipelines/items.ts` · items.ts:341 | Relasi chat lintas channel: pemeriksaan CHANNEL_MISMATCH saat mengaitkan chat ke data pipeline dibuang. | `tahap5-pipeline` | tertangkap | belum dijalankan pada commit ini |
| **M18** | `pipelines/definitions.ts` · pipelines/definitions.ts:174 | Kategori status berubah walau masih ada data aktif: kunci STATUS_IN_USE hanya berlaku untuk pengarsipan, tidak untuk perubahan kategori. | `tahap5-pipeline` | tertangkap | belum dijalankan pada commit ini |
| **M19** | `reports/metrics.ts` · reports/metrics.ts:39 | Balasan gagal dihitung sebagai respons: syarat status terkirim/diterima/dibaca pada REPLY_OK dibuang. | `tahap5-reports` | tertangkap | belum dijalankan pada commit ini |
| **M20** | `reports/metrics.ts` · metrics.ts:44 | Percakapan yang hanya berisi pesan history dihitung sebagai percakapan baru: syarat 'bukan history' pada HAS_LIVE_INBOUND dibuang. | `tahap5-reports` | tertangkap | belum dijalankan pada commit ini |

Catatan per mutan (selengkapnya di kolom `catatan` pada `mutan.json`):

- **M04b** — TAFSIRAN MERAGUKAN: Lampiran A menulis 'M04a/b' dengan satu hasil 'tertangkap' tanpa merinci varian. Menurut penelusuran statis, tes @tahap-5 yang ada hanya memasukkan pesan non-pelanggan lewat handler (lapis 1), sehingga mutan lapis 2 sendirian mungkin LOLOS. Bila lolos, itu temuan (pertahanan berlapis tanpa tes), bukan galat skrip. Untuk menutup celah itu ditambahkan tes "pertahanan LAPIS KEDUA (G5-07, mutan M04b)" di `tests/integration/tahap5-autolabel.test.ts` (memasukkan baris hasil pemrosesan langsung untuk pesan history/echo/keluar, lalu memanggil `processRun`); bahwa tes itu menangkap M04b baru terbukti bila skrip dijalankan pada commit yang memuatnya.
- **M05a** — Lolos pada audit Gate 5 (G5-04). Tes 'webhook/event DUPLIKAT' kini menegaskan baris hasil tidak berubah (reason, attempts, outcome, processed_at, updated_at), jadi mutan ini seharusnya tertangkap; kebenaran klaim itu hanya terbukti bila skrip dijalankan.
- **M13** — Nomor baris di Lampiran A (129) tidak cocok dengan berkas saat ini (93 baris); lokasi sebenarnya sekitar baris 91.
- **M14** — Nomor baris di Lampiran A (62) tidak cocok dengan berkas saat ini; lokasi sebenarnya sekitar baris 24 (csvCell). Dua berkas tes dijalankan karena keduanya memeriksa csvCell.
- **M15** — Anotasi tipe Set<Handler> sengaja dipertahankan agar uji statis (regex ^const handlers = new Set<Handler>()) tidak menjadi penangkap; yang harus menangkap adalah tes PERILAKU dua salinan modul.
- **M04a, M04b, M16a, M16b** — Lampiran A menulis "M04a/b" dan "M16a/b" sebagai satu baris gabungan; kolom "Hasil audit lama" tidak mengarang pemisahan per varian.
- **M16a** — Hanya addConversationLabel; jalur hapus label (removeConversationLabel) tidak diubah. Anchor berisi pemisah baris dan indentasi 4 spasi; ia sengaja menyertakan baris berikutnya karena kalimat pertama muncul dua kali di berkas.
- **M17** — Dugaan (belum dijalankan): setItemChat ikut mengubah channelId data mengikuti chat, sehingga penjaga DB (TE016) tidak menolak; yang diharapkan menangkap adalah asersi tes pipeline bahwa pengaitan chat channel lain menghasilkan 409 CHANNEL_MISMATCH.

## Menambah atau mengubah mutan

1. Ubah `tahap5/mutan.json`: `id` (`M21`, `M21a`), `berkas` (harus di bawah `src/`), `find` (teks persis, **tepat satu kemunculan** pada berkas), `replace` (berbeda dari `find`; hasil harus valid secara sintaks), `deskripsi`, `tesTerkait` (berkas tes minimal yang diharapkan menangkap; harus memuat tag `@tahap-5`), `lampiranA`, `hasilAudit`, `catatan`.
2. `node scripts/mutasi/run.mjs --check` harus lulus. `tests/unit/tahap5-mutan-definisi.test.ts` (bagian dari `npm test`) gagal bila anchor tidak lagi cocok setelah kode atau tes berubah, bila README tidak menyebut id baru, atau bila `tesTerkait` memuat tes yang tidak boleh ikut dimutasi.
3. Uji coba dengan `--only <id>` sebelum menjalankan semuanya.

## Keterbatasan

- Mutan ditulis tangan (23 entri); ini bukan alat mutation testing otomatis. Mutan yang tidak terdaftar tidak diuji.
- Satu perubahan pada satu berkas per mutan. Mutan yang perlu beberapa lapis diubah sekaligus belum didukung.
- Klasifikasi sengaja konservatif (lihat "Klasifikasi"): TIDAK VALID lebih dipilih daripada "tertangkap" yang tidak terbukti. Konfirmasi menambah satu eksekusi Vitest per mutan yang tampak tertangkap.
- `tesTerkait` adalah dugaan minimal hasil penelusuran statis; bila sebuah mutan tampak **lolos**, ulangi dengan `--luas` sebelum menyimpulkan ada celah tes.
- Status "tertangkap" menyatakan bahwa **tes** gagal pada mutan itu, bukan bahwa perilaku produksi benar. Uji nyata (Meta asli, nomor uji) tetap **belum dapat diuji** (lihat `docs/reports/tahap-5.md`).
