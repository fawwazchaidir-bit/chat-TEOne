# ADR-0050 — Konkurensi simpan pengaturan follow-up (token versi) dan konfirmasi penghapusan frasa bawaan (Tahap 6; temuan P115-1 dan P115-2)

- **Status:** **Dibuat, belum diuji** (29 Des 2026; dikerjakan sebagai PR terpisah sesudah PR C (#118), cabang `tahap-6-p115-1-2-pengaturan`). Status fitur menurut AGENTS.md §4 **naik** menjadi **Terbukti simulasi (Meta tiruan; PostgreSQL nyata dan Chromium otomatis lewat Playwright); belum terbukti nyata** hanya bila hasil uji tercatat di bagian 4 dan 6 `docs/reports/tahap-6.md` (tercatat 29 Des 2026 di laporan bagian 4, 6, dan 9). Sampai hasil itu tercatat, status tetap **Dibuat, belum diuji** dan temuan P115-1/P115-2 berstatus **Dikerjakan**, bukan **Ditutup (simulasi)** (§10 butir 1). Dokumen ini sengaja **tidak memuat jumlah atau hasil tes**. **Belum terbukti nyata:** tidak ada pengelola nyata yang pernah menyimpan pengaturan lewat halaman ini, tidak ada follow-up atau opt-out yang pernah diuji dengan Meta sungguhan, dan **belum ada penilaian manusia** di peramban maupun pembaca layar (§6 butir 11).
- **Pemicu:** pemeriksaan per PR atas #115 ([`docs/gates/audit-pr115-2026-12-28.md`](../gates/audit-pr115-2026-12-28.md) §4; **bukan audit gate**), dua temuan rendah yang disarankan selesai **sebelum flag `follow_up` menyala** karena menyangkut permintaan berhenti pelanggan (D-61, D-66):
  - **P115-1** — dua pengelola membuka halaman pengaturan bersamaan dan masing-masing menambah frasa berhenti; frasa pengelola pertama hilang tanpa peringatan (terbukti lewat API: keduanya mendapat jawaban 200). Tindakan yang diminta: tolak simpan bila pengaturan sudah berubah sejak dibuka, dan minta muat ulang.
  - **P115-2** — frasa bawaan (termasuk "stop" dan delapan frasa D-66) dapat dihapus lalu disimpan tanpa peringatan; sesudahnya pelanggan yang menulis "stop" tidak tercatat opt-out. Tindakan yang diminta: minta konfirmasi saat frasa bawaan akan dihapus.
- **Gate masuk:** sama dengan [ADR-0046](0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md)..[ADR-0049](0049-izin-tahap-6-template-dan-follow-up-serta-penanda-fitur-belum-menyala.md): Gate 5 **LANJUT TERBATAS**; **D-31** go-live tanpa follow-up; **D-50 butir (2)** (membangun boleh; menyalakan `follow_up` di staging tidak sebelum uji keselamatan nyata terpenuhi); **D-62** (dua flag terpisah). **PR ini tidak menyalakan flag apa pun**; flag `follow_up` tetap **MATI** di semua lingkungan (satu-satunya pengecualian adalah kode tes, yang menyalakannya sementara di database uji/E2E lalu mematikannya lagi). **Tanpa migrasi** (AGENTS.md §10.3) dan tanpa tabel atau kolom baru.
- **Menerapkan:** AGENTS.md §6 kontrak #1 (pemeriksaan izin di server; flag → izin tetap lebih dulu dari pemeriksaan versi), §9 (validasi input di server; audit tanpa rahasia dan tanpa isi chat), §10.3–§10.4 (tanpa migrasi; fitur di balik flag mati), §11 (D-61 dan D-66 dipakai apa adanya; tidak ada keputusan pemilik baru).
- **Bertumpuk di:** [ADR-0047](0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md) §2 (pengaturan; `updateFollowUpSettings`), §3 (opt-out dan daftar frasa bawaan), §3b (teks tombol dibaca dengan daftar yang sama), §8 (audit); [ADR-0048](0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md) §1 (kontrak route), §2 (urutan flag → validasi tipe dasar → izin → pekerjaan), §6 (halaman pengaturan), §13 butir 3 (batas jujur yang kini diganti). Preseden pola: sidik jari isi `baseSha` pada penyimpanan draf agent ([ADR-0017](0017-ai-agents-konfigurasi-versi-sumber-dan-penempatan-tahap-4.md); 409 `BENTROK_VERSI`).
- **Kontrak inti (AGENTS.md §6) tidak diubah** (§8 di bawah).
- **Pasangan dokumen:** panduan pengelola [`panduan-follow-up.md`](../tahap-6/panduan-follow-up.md) §2 dan §4; laporan [`docs/reports/tahap-6.md`](../reports/tahap-6.md) §9 (baris P115-1 dan P115-2).

## 1. Konteks

Halaman `/follow-up` memuat pengaturan umum (jam kirim, waktu FU-1, daftar kata opt-out) satu kali, lalu mengirim `PATCH /api/v1/follow-up/settings`. Dua kebiasaan di jalur itu bertemu dengan dua sifat daftar frasa:

1. **Daftar frasa dikirim utuh dari tampilan yang dimuat sebelumnya.** Layanan `updateFollowUpSettings` (ADR-0047 §2) memang mengunci baris tunggal dan menggabung patch **per field**, sehingga dua patch pada field berbeda (mis. jam kirim dan FU-1) tidak saling menghapus (penggabungan itu **berubah untuk HTTP** sejak PR ini; §6 butir 2 dan 3). Tetapi `optOutPhrases` adalah **satu field berisi seluruh daftar**: pengelola A dan B membuka halaman saat daftar berisi 11 frasa; A menambah "x" lalu menyimpan (12 frasa); B menambah "y" dari tampilan 11 frasa lalu menyimpan (daftar B = 11 + "y") dan **menimpa** daftar A. Frasa "x" hilang tanpa kesalahan di sisi mana pun (kedua permintaan dijawab 200). Panduan hanya mengakui "yang terakhir menang"; halamannya tidak memberi tahu (P115-1).
2. **Frasa bawaan dapat dihapus seperti frasa lain.** Tombol "Hapus" pada tiap frasa bekerja sama untuk "stop" dan untuk frasa tambahan; satu salah klik, lalu **Simpan pengaturan**, menghilangkan perlindungan dasar: pelanggan yang menulis "stop" tidak lagi tercatat opt-out otomatis dan tetap dapat menerima FU-1 dan FU-2 (P115-2). Daftar frasa yang sama juga dipakai untuk membaca **teks tombol** balasan cepat (ADR-0047 §3b), sehingga menghapus "stop" atau "berhenti" juga mematikan pengenalan tombol bertuliskan itu sebagai opt-out.

Keduanya **diizinkan** oleh keputusan pemilik: D-61 menyatakan daftar kata "dapat diubah di pengaturan tanpa kode". Yang kurang adalah **keputusan yang sadar**: perubahan yang tidak sengaja menimpa pekerjaan orang lain, atau yang tanpa sengaja melepas perlindungan.

## 2. Keputusan

### 2.1 Token versi berbasis isi: `settingsVersion`

`settingsVersion(s)` (modul `src/modules/follow-up/settings.ts`; murni dan deterministik, tanpa basis data dan tanpa jam) menghasilkan **token konkurensi opak**: **16 karakter heksadesimal pertama dari SHA-256** atas **JSON kanonik** larik `[sendStartMinute, sendEndMinute, fu1OffsetMinutes, optOutPhrases]`. Rincian:

- **Urutan frasa ikut menentukan token**: dua daftar berisi frasa yang sama dalam urutan berbeda memberi token berbeda (urutan menentukan frasa mana yang dicatat lebih dulu; ADR-0047 §3).
- **Zona waktu tidak ikut**: zona bukan bagian pengaturan yang dapat diubah di sini (ia mengikuti `org_settings.timezone`; `validateSettingsPatch` menolak kunci `timezone`).
- **Token bukan rahasia dan bukan batas keamanan**: ia hanya sidik jari isi yang sudah terlihat oleh pemegang `followup.manage`. Klien memperlakukannya sebagai **string opak** (tidak mengurai, tidak membandingkan sendiri) dan hanya mengembalikannya sebagai `expectedVersion`.
- **Dihitung dari nilai berlaku**, termasuk ketika baris tunggal `follow_up_settings` belum ada (nilai bawaan): tidak ada langkah penyemaian.

**Mengapa hash isi, bukan kolom `version` atau `updated_at`:**

| Pilihan | Alasan tidak dipakai |
|---|---|
| Kolom `version` (bilangan yang dinaikkan tiap simpan) | Butuh **migrasi** dan pengisian baris lama; PR ini diputuskan **tanpa migrasi**, dan migrasi hanya maju (AGENTS.md §10.3; harus diuji pada database kosong **serta** snapshot data contoh). Tidak ada nilai untuk baris tunggal yang **belum dibuat** (nilai bawaan) sampai penyimpanan pertama |
| `updated_at` sebagai token | Kolom ada, tetapi (a) baris belum ada pada instalasi baru sehingga tidak ada nilai; (b) presisi waktu antara basis data dan JSON/`Date` di JavaScript tidak dijamin sama, jadi perbandingan dapat menolak penyimpan yang sah; (c) token berbasis waktu bergantung pada jam yang dipakai penyimpan, bukan pada isi yang dilihat pengelola |
| Hash isi (dipilih) | Tanpa migrasi; ada untuk nilai bawaan; murni sehingga dapat diuji tanpa basis data; mencerminkan **tepat** apa yang ditampilkan form; pola yang sama dengan `baseSha` agent (ADR-0017) |

### 2.2 `expectedVersion`: **wajib di HTTP, opsional di layanan internal**

- **Route** `PATCH /api/v1/follow-up/settings`: body `.strict()` kini **WAJIB** memuat `expectedVersion: string` (1–64 karakter); hilang ⇒ **400 `VALIDATION_ERROR`** pada langkah validasi tipe dasar (urutan tetap: flag → validasi tipe dasar → izin → pekerjaan; ADR-0048 §2). Body boleh memuat `acknowledgeRemovedDefaults: string[]` (≤ 30 item, tiap ≤ 100 karakter; §2.4). Respons sukses: `{ ...settings, version: settingsVersion(settings) }` (datar; `version` baru). `GET /api/v1/follow-up/settings` kini juga memuat `version` pada `view.settings`.
- **Layanan** `updateFollowUpSettings(ctx, patch, opts: UpdateSettingsOptions = {})` dengan `UpdateSettingsOptions = { expectedVersion?: string; acknowledgeRemovedDefaults?: readonly string[] }`. **Tanda tangan lama tetap sah**: panggilan tanpa `opts` = **tanpa pemeriksaan versi** (perilaku lama).

**Mengapa wajib di HTTP:** HTTP adalah jalur yang dipakai halaman (dan klien lain mana pun) yang bekerja dari **tampilan yang bisa basi**. Membiarkan `expectedVersion` opsional di route berarti klien lama atau klien yang lupa mengirimnya mendapat perilaku lama, yaitu penimpaan diam-diam, tanpa terlihat. Akibat yang diterima: **halaman yang sudah terbuka sebelum versi ini dipasang** akan mendapat 400 saat menyimpan dan harus dimuat ulang (flag mati di semua lingkungan, jadi belum ada pengguna nyata yang terdampak).

**Mengapa opsional di layanan, dan batasnya:** pemanggil internal (tes, dan kode apa pun yang bekerja dari nilai yang baru dibaca dalam transaksi yang sama) tidak punya "tampilan basi"; mewajibkannya memaksa mengubah semua tes layanan lama tanpa menambah perlindungan. **Batas jujur:** tanpa `opts`, perlindungan versi **tidak berlaku** dan layanan **masih menggabung per field** seperti sebelum PR ini (dua panggilan internal pada field berbeda tidak saling menghapus; yang menulis field yang sama, yang terakhir berlaku). Pada saat ini satu-satunya pemanggil produksi `updateFollowUpSettings` adalah route di atas (diperiksa dengan pencarian pada `src/`); pemanggil baru yang melayani pengguna dari tampilan yang dimuat sebelumnya **wajib** meneruskan `expectedVersion`. Layanan tidak dapat memaksanya.

### 2.3 Penolakan basi: 409 `FOLLOW_UP_SETTINGS_STALE`

Urutan di dalam transaksi `updateFollowUpSettings`, **sesudah** kunci baris tunggal (`FOR UPDATE`) dan **sesudah** flag dan izin (flag → izin → transaksi; ADR-0047 §2):

1. Bila `opts.expectedVersion !== undefined` dan **≠ `settingsVersion(before)`** ⇒ **409 `FOLLOW_UP_SETTINGS_STALE`**. Pesan (Bahasa Indonesia): pengaturan sudah diubah pengguna lain sejak halaman dibuka; perubahan Anda **tidak disimpan**; muat ulang halaman lalu ulangi. `details: { currentVersion }`. **Tanpa nama pengguna lain** dan tanpa isi perubahannya. Berlaku **juga untuk patch yang kebetulan tidak mengubah apa pun** (tidak ada jalan pintas "tidak berubah ⇒ lolos"): pengelola yang menekan Simpan dari tampilan basi tetap diberi tahu.
2. Validasi (`validateSettingsPatch`; 400 `FOLLOW_UP_SETTINGS_INVALID`; tidak berubah).
3. Konfirmasi penghapusan frasa bawaan (§2.4).
4. Tanpa perubahan nyata ⇒ kembalikan `before` tanpa menulis dan tanpa audit (tidak berubah).
5. Tulis dan audit `follow_up_settings.updated`.

Karena pemeriksaan versi terjadi **di bawah kunci baris**, dua simpan serentak tidak dapat sama-sama lolos dari token yang sama: yang kedua melihat isi hasil yang pertama dan ditolak. Helper galat 409 yang sudah ada di `@/lib/errors` (`conflict(code, message, details)`) dipakai; tidak ada kelas galat baru.

### 2.4 Konfirmasi eksplisit penghapusan frasa bawaan (di server)

Definisi, supaya pemeriksaan tidak ambigu:

- **Frasa bawaan** = isi `DEFAULT_SETTINGS.optOutPhrases` (`constants.ts`; saat ini 11: tiga frasa D-61 dan delapan frasa D-66).
- **`removedDefaultPhrases(before, after)`** = frasa bawaan yang **ada di `before` tetapi tidak di `after`**, dalam urutan `before`. Karena dihitung terhadap daftar **tersimpan** (`before`), frasa bawaan yang **sudah hilang sebelumnya** (dan dikonfirmasi saat itu) **tidak dihitung lagi**; penyimpanan berikutnya yang tidak menyentuhnya tidak meminta konfirmasi ulang.
- **"Baru dihapus"** = anggota `removedDefaultPhrases(before.optOutPhrases, merged.optOutPhrases)`, dihitung hanya bila `patch.optOutPhrases` ada.

Aturan: bila `removed` tidak kosong dan **tidak semuanya** ada di `opts.acknowledgeRemovedDefaults` (dibandingkan sesudah `normalizeForOptOut`; item kelebihan diabaikan) ⇒ **409 `FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED`**. Pesan menyebut frasa yang akan hilang dan **akibatnya**: pelanggan yang menulis frasa itu tidak lagi tercatat berhenti secara otomatis dan tetap dapat menerima follow-up. `details: { removedDefaults }`.

**Audit:** `follow_up_settings.updated` memuat metadata lama (`before`, `after`, `changed`) **ditambah** `removedDefaults: string[]` dan `acknowledged: true` **hanya bila** `removed` tidak kosong. Isinya konfigurasi admin (daftar frasa), **bukan isi chat**; tidak ada nama atau isi pesan pelanggan.

**Mengapa di server, bukan hanya di UI:** konfirmasi yang hanya ada di halaman dapat dilewati oleh klien lain, halaman versi lama, atau permintaan langsung; padahal yang dijaga adalah perlindungan pelanggan (validasi input dijalankan di server; AGENTS.md §9). UI tetap meminta konfirmasi **lebih dulu** supaya pengelola tidak mendapat 409 pada penggunaan normal.

### 2.5 Perilaku halaman (`src/components/follow-up-settings.tsx`, `SettingsForm`)

- **Versi:** form menyimpan `version` dari server (GET), mengirimnya sebagai `expectedVersion` pada setiap PATCH, dan memperbaruinya dari respons sukses (`version` baru). Penyimpanan berikutnya dari halaman yang sama tidak ditolak oleh dirinya sendiri.
- **Basi:** respons 409 `FOLLOW_UP_SETTINGS_STALE` ⇒ pesan `role="alert"` yang menyatakan perubahan **tidak disimpan** dan tombol **"Muat ulang pengaturan"**: mengambil ulang GET dan **membangun ulang form dari nilai server**. **Perubahan lokal dibuang** (tidak ada penggabungan), dan pesannya menyebut itu secara eksplisit.
- **Hapus frasa bawaan:** menghapus frasa yang ada di `defaults.optOutPhrases` meminta **konfirmasi inline** (pola panel follow-up: tombol **"Ya, hapus frasa bawaan"** dan **"Batal"**; fokus dikelola; `aria-live`) yang menyebut akibatnya dengan jujur, termasuk bahwa **tombol template bertuliskan frasa itu** juga tidak dikenali sebagai opt-out (teks tombol dicocokkan dengan daftar frasa yang sama; D-67; §6 butir 8). Menghapus frasa **non-bawaan** tetap tanpa konfirmasi (seperti sebelumnya).
- **Saat simpan:** `acknowledgeRemovedDefaults` = frasa bawaan yang ada di daftar **tersimpan** tetapi tidak di draf (semuanya sudah dikonfirmasi lewat langkah sebelumnya).
- **Pulihkan:** bila ada frasa bawaan yang hilang dari draf, tombol **"Pulihkan frasa bawaan (N)"** menyisipkannya kembali ke draf **pada posisi semula di daftar tersimpan** (bukan ke akhir daftar), sehingga menghapus lalu memulihkan sebelum menyimpan **tidak mengubah apa pun** (urutan frasa ikut menentukan token; §2.1). Frasa bawaan yang sudah tidak ada di daftar **tersimpan** (dihapus dan disimpan sebelumnya) tidak punya posisi semula di sana; ia ditempatkan menurut urutan daftar bawaan (tepat sesudah pendahulunya yang terdekat yang masih ada di draf; tanpa pendahulu ⇒ paling depan). Frasa tambahan pengelola tidak dipindahkan. Pemulihan hanya mengubah draf: tidak ada yang tersimpan sebelum **Simpan pengaturan**.
- **Cadangan:** 409 `FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED` dari server (seharusnya tidak terjadi lewat halaman) ditampilkan sebagai galat.

## 3. Dasar keputusan (apa yang **tidak** diputuskan di sini)

- **D-61** memutuskan daftar kata opt-out sempit dan **dapat diubah di pengaturan tanpa kode**. **D-66** memutuskan delapan frasa tambahan **wajib dikenali secara bawaan**, disertai tes negatif. **ADR ini tidak melarang penghapusan frasa bawaan** dan **bukan keputusan pemilik baru**: ia hanya mewajibkan bahwa penghapusan itu **disadari** (konfirmasi eksplisit, tercatat di audit) dan bahwa penyimpanan dari tampilan yang basi **tidak menimpa** pekerjaan orang lain.
- Tidak ada ID keputusan baru di `docs/decisions.md` (berkas itu milik pemilik dan tidak diubah). Apakah frasa bawaan **boleh** dihapus sama sekali adalah pertanyaan kebijakan yang tetap pada pemilik (§5).

## 4. Yang tidak dikerjakan (disengaja)

| Tidak dikerjakan | Alasan |
|---|---|
| **P115-3** (keterangan kill switch di panel follow-up) | Di luar PR ini; tetap **Belum dikerjakan** di `docs/reports/tahap-6.md` §9 |
| **P115-4** (kalimat "teks langsung berlaku" di dekat tombol simpan teks tim aktif) | Di luar PR ini; tetap **Belum dikerjakan** |
| P108-5, P110-2, P110-3 | Di luar PR ini; tetap **Belum dikerjakan** |
| Kolom `version`/`updated_at` baru atau migrasi apa pun | §2.1: token berbasis isi cukup dan menjaga PR tanpa migrasi |
| Pelindung konkurensi untuk **teks per tim** dan **aktivasi tim** | Teks bersifat append-only berversi (tidak ada versi yang hilang; ADR-0047 §5); aktivasi memakai nilai eksplisit. Dicatat sebagai batas (§6 butir 5) |
| Konfirmasi saat menghapus frasa **non-bawaan** | Frasa tambahan adalah pilihan pengelola, bukan perlindungan dasar (D-66); tetap dapat dihapus tanpa konfirmasi |
| Melarang penghapusan frasa bawaan | Memerlukan keputusan pemilik (§5) |

**Pembaruan (R2, 30 Des 2026; teks di atas sengaja tidak dihapus):** empat baris pertama tabel ini **sudah tidak benar sebagai keadaan terkini**. P115-3, P115-4, P108-5, P110-2, dan P110-3 **dikerjakan di PR R2** (cabang `tahap-6-r2-sisa-temuan`): P115-3 dan P115-4 di [ADR-0051](0051-keterangan-kill-switch-di-panel-catatan-teks-berlaku-dan-bukti-uji-r2.md), P110-2 dan P110-3 di [ADR-0044](0044-sumber-sah-jadwal-lokasi-dan-status-pendaftaran-d55.md) §10.4–§10.5, P108-5 di ADR-0051 §2.5. Status di `docs/reports/tahap-6.md` §9: **Dikerjakan (terbukti simulasi); menunggu verifikasi auditor**. Pernyataan "tetap Belum dikerjakan" di atas berlaku untuk PR P115-1/P115-2 saja.

## 5. Alternatif yang tidak diambil

| Alternatif | Alasan ditolak |
|---|---|
| Kunci pesimistis atau penguncian halaman (satu pengelola "memegang" halaman pengaturan) | Perlu tempat menyimpan kunci dan masa berlaku (kolom atau tabel baru, bertentangan dengan keputusan PR tanpa migrasi); tab yang ditutup tanpa melepas membiarkan kunci basi sampai kedaluwarsa; berlebihan untuk skala pilot (≤ 10 pengguna). **Bukan alasan:** "memblokir perubahan pada field berbeda yang sebenarnya aman", karena desain terpilih pun menolak perubahan apa pun pada keempat nilai (§6 butir 2) dan tidak menggabung |
| Penggabungan otomatis tiga arah daftar frasa (basis = daftar saat dibuka) | Hasil gabungan dapat tidak sesuai niat (dua pengelola menambah atau menghapus frasa yang sama, urutan, batas 30 frasa) dan pada daftar yang menyangkut permintaan berhenti pelanggan keputusannya harus sadar, bukan ditebak. Perlu kontrak baru (basis dikirim klien) dan tampilan hasil gabungan. Penolakan dan muat ulang lebih sederhana dan jujur |
| Konfirmasi hanya di UI | Dapat dilewati klien lain, halaman lama, atau permintaan langsung; yang dijaga adalah perlindungan pelanggan (§2.4) |
| Melarang penghapusan frasa bawaan | Bertentangan dengan D-61 ("dapat diubah di pengaturan") tanpa keputusan pemilik; D-66 mewajibkan frasa **dikenali secara bawaan**, bukan melarang menghapusnya. Opsi ini dicatat untuk **pemilik** bila ingin kebijakan lebih ketat |
| Kolom `version` atau token dari `updated_at` | Lihat tabel di §2.1 |
| Token dikirim sebagai header `If-Match`/ETag | Pola repo untuk konflik isi adalah bidang pada body (`baseSha`, ADR-0017); body `.strict()` yang divalidasi zod lebih mudah diuji dan sama dengan route lain |
| Mewajibkan `expectedVersion` juga pada layanan | Memaksa semua pemanggil internal dan tes layanan lama berubah tanpa menambah perlindungan (§2.2) |
| Menyebut siapa dan kapan pengaturan terakhir diubah pada pesan 409 | Menambah data pengguna lain pada galat tanpa kebutuhan; pesan cukup menyuruh memuat ulang |

## 6. Batas jujur

1. **Token = isi, bukan waktu.** Dua perubahan yang menghasilkan isi yang **sama** tidak dianggap basi: bila pengelola A mengubah lalu mengembalikan ke isi semula, simpanan pengelola B dari tampilan lama tetap diterima. Tidak merugikan (isi yang B lihat = isi sekarang), tetapi bukan jaminan "tidak ada yang menyimpan di antaranya".
2. **Penolakan basi bersifat konservatif: berlaku untuk perubahan APA PUN pada keempat nilai.** Token mencakup jam kirim mulai, jam kirim selesai, waktu FU-1, **dan** daftar frasa (§2.1), dan pemeriksaan `settingsVersion(before)` terjadi **sebelum** validasi dan sebelum penggabungan per field (§2.3). Jadi `PATCH` ditolak (409 `FOLLOW_UP_SETTINGS_STALE`) bila nilai **apa pun** di antara keempatnya sudah berubah sejak halaman dibuka: bukan hanya bila frasa yang sama diubah, dan bukan hanya bila field yang sama disentuh. Pengelola yang hanya mengubah jam kirim pun ditolak bila rekannya baru menambah satu frasa, dan harus memuat ulang lalu mengetik ulang perubahannya. Tidak ada penggabungan otomatis (alternatif di §5); ini disengaja demi kesederhanaan dan kejujuran, dengan biaya bahwa sebagian penolakan sebenarnya tidak perlu.
3. **Perilaku penggabungan lama berubah untuk HTTP.** Sebelum PR ini, dua perubahan pada field **berbeda** lewat HTTP saling menggabung (§1 butir 1: kunci baris dan penggabungan per field). Sejak PR ini, lewat HTTP penyimpan kedua dari tampilan yang sama **selalu ditolak** dan hanya yang pertama tersimpan, walau fieldnya berbeda. Pemanggil **layanan** internal tanpa `expectedVersion` **masih menggabung per field** (perilaku lama; §2.2); tes layanan lama «dua pembaruan serentak yang berbeda bagian TIDAK saling menimpa» (`tests/integration/tahap6-followup-layanan.test.ts`) tetap berlaku hanya untuk jalur itu dan **tidak** menguji HTTP. Perilaku HTTP untuk bagian berbeda dicakup tes terpisah (§7).
4. **Perubahan lokal dibuang saat muat ulang, tetapi tidak tanpa jejak.** Penolakan 409 TIDAK membangun ulang form: ketikan pengelola tetap di layar, dan peringatan serta catatan sesudah muat ulang mencantumkan ringkasan perubahan yang belum tersimpan (jam, FU-1, frasa yang ditambah/dihapus) agar dapat diulang. Tidak ada penggabungan; pengelola mengetik ulang perubahannya (pesan halaman menyebut ini). Halaman tidak menunjukkan siapa atau apa yang berubah.
5. **Cakupan sengaja sempit:** hanya `PATCH` pengaturan umum (jam kirim, FU-1, daftar frasa). **Teks per tim** (append-only berversi: tidak ada versi yang hilang, tetapi tidak ada peringatan edit bentrok; ADR-0048 §13 butir 3 untuk bagian itu) dan **aktivasi tim** (nilai eksplisit; dua pengelola yang menekan berlawanan, yang terakhir menang) **tidak** memakai token ini.
6. **Layanan tanpa `expectedVersion` = tanpa perlindungan** (§2.2) dan masih menggabung per field (butir 3); pemanggil produksi saat ini hanya route.
7. **Penghapusan yang dikonfirmasi tetap berakibat nyata.** Frasa bawaan yang dihapus dan disimpan berarti pelanggan yang menulisnya (dan tombol template bertuliskan itu, karena teks tombol dicocokkan dengan daftar frasa yang sama; ADR-0047 §3b) **tidak tercatat opt-out** selama frasa itu tidak ada, dan tetap dapat menerima FU-1 dan FU-2. **Pengelola dapat memulihkan secara manual** (tombol "Pulihkan frasa bawaan" atau "Kembalikan daftar frasa ke bawaan", lalu simpan). **Pemulihan tidak mencatat opt-out saat itu dan tidak menghentikan jadwal yang sudah ada**: runner hanya memeriksa penanda opt-out yang **sudah tercatat**. Yang berubah hanya ke depan: pesan pelanggan **baru** dibaca hook dengan daftar frasa hidup, dan pemindaian pesan terdahulu (sampai 200 pesan pelanggan terbaru, sejak pencabutan opt-out terakhir bila ada; `schedule.ts`) dengan daftar hidup baru berjalan **ketika jadwal berikutnya akan dibuat**; bila ada pesan terdahulu yang cocok, opt-out dicatat **saat itu** (alasan `opt_out`) dan jadwal baru tidak dibuat. Karena itu pelanggan yang **harus berhenti segera** paling aman ditandai **opt-out manual** dari panel percakapan, tanpa menunggu pemindaian itu.
8. **Opt-out lewat jalur lain:** penandaan manual oleh admin tidak berubah. **Teks tombol balasan cepat template dicocokkan dengan daftar frasa yang SAMA** (`isOptOutCandidate` dan `detectOptOutPhrase` di `hooks.ts`; ADR-0047 §3b), jadi **D-67** (opt-out dicatat, lalu percakapan diteruskan ke admin lewat D-51) hanya berlaku bila teks tombol **masih ada di daftar frasa**. Tombol bertuliskan frasa bawaan yang sudah dihapus **tidak dikenali** sebagai opt-out sampai frasanya dipulihkan atau admin menandai opt-out manual; ia diperlakukan seperti balasan biasa (jadwal batal `pelanggan_membalas`, tanpa catatan opt-out), sedangkan penerusan D-51 untuk kiriman non-teks mengikuti `type`/`raw_type` pesan dan tidak bergantung pada daftar frasa (`classifyInbound`). Deteksi otomatis tetap sempit (ADR-0047 §3 dan §11).
9. **Penghapusan frasa non-bawaan, termasuk lewat "Kembalikan daftar frasa ke bawaan" yang membuang frasa tambahan pengelola, tidak meminta konfirmasi** (§4).
10. **Konfirmasi tidak menjamin pemahaman:** pengelola yang menekan "Ya, hapus frasa bawaan" tanpa membaca tetap dapat melepas perlindungan; yang dijamin hanya bahwa langkahnya disengaja dan tercatat di audit (`removedDefaults`, `acknowledged`).
11. **Belum ada penilaian manusia di peramban maupun pembaca layar.** Yang ada hanya tes statis (pemeriksaan teks sumber komponen) dan spec Playwright pada Chromium otomatis (simulasi: memeriksa DOM, fokus, dan teks, bukan pengalaman pembaca layar atau penglihatan manusia). Fokus, `aria-live`, dan keterbacaan pesan karenanya **belum dinilai**. **Belum dapat diuji** oleh developer.
12. **Tidak ada bukti nyata:** tidak ada uji dengan dua pengelola sungguhan pada staging. Bukti berstatus paling tinggi **Terbukti simulasi** (basis data nyata, Chromium otomatis lewat Playwright, Meta tiruan), dan hanya bila hasilnya tercatat (lihat Status di atas).

## 7. Pengujian yang mengunci keputusan (tag `@tahap-6`; hasil tidak dicatat di sini)

Cakupan yang dituju (bukan klaim hasil). **Berkas tes yang memuat atau mengubah asersi PR ini pada saat dokumen ini ditulis** (diperiksa dengan `ls`/`grep` pada pohon kerja; hasilnya **tidak** dicatat di sini): `tests/unit/tahap6-followup-pengaturan-units.test.ts` (`settingsVersion`, `removedDefaultPhrases`, dan pemeriksaan statis route/layanan/tampilan; blok bertanda P115-1/P115-2), `tests/unit/tahap6-followup-ui-statis-units.test.ts` (pemeriksaan statis komponen halaman dan perilaku fungsi murni `restoreMissingDefaults`; blok bertanda PR P115-1 dan PR P115-2), `tests/integration/tahap6-followup-pengaturan-konkurensi.test.ts` (berkas baru: layanan dan route HTTP; dua pengelola, urutan pemeriksaan, konfirmasi frasa bawaan, akibat menghapus "stop"), `tests/e2e/tahap6-followup-ui.spec.ts` (skenario 2b dan 2c: dua sesi pengelola dan konfirmasi inline), serta `tests/integration/tahap6-followup-layanan.test.ts` dan `tests/integration/tahap6-followup-api.test.ts` (asersi lama yang disesuaikan: `expectedVersion`/`acknowledgeRemovedDefaults` ditambahkan tanpa mengubah maksud tes). Daftar berkas dicocokkan dengan pohon kerja pada 29 Des 2026; hasilnya ada di `docs/reports/tahap-6.md` bagian 4, 6, dan 13.. Butir di bawah adalah cakupan yang **dituju**; hanya hasil yang tercatat di laporan yang boleh dibaca sebagai terbukti (simulasi).

- **`settingsVersion` (murni):** deterministik; berubah bila salah satu dari empat nilai berubah; **urutan frasa** memengaruhi; **zona waktu tidak** memengaruhi; panjang 16 karakter heksadesimal.
- **`removedDefaultPhrases` (murni):** hanya frasa bawaan yang ada di `before` dan tidak di `after`; urutan mengikuti `before`; frasa bawaan yang sudah hilang sebelumnya tidak dihitung; frasa non-bawaan tidak dihitung.
- **Layanan (`updateFollowUpSettings`):** `expectedVersion` cocok ⇒ lolos; tidak cocok ⇒ 409 `FOLLOW_UP_SETTINGS_STALE` tanpa menulis dan tanpa audit (juga untuk patch tanpa perubahan); simpan serentak dengan token sama ⇒ tepat satu lolos; tanpa `opts` ⇒ perilaku lama (tanpa pemeriksaan versi; masih menggabung per field); penghapusan frasa bawaan tanpa konfirmasi ⇒ 409 `FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED` dengan `details.removedDefaults` dan tanpa menulis; dengan konfirmasi ⇒ tersimpan dan audit memuat `removedDefaults` dan `acknowledged: true`; konfirmasi kelebihan item diabaikan; frasa bawaan yang sudah hilang sebelumnya tidak meminta konfirmasi lagi; urutan versi → validasi → konfirmasi.
- **Route (HTTP):** `expectedVersion` hilang ⇒ 400 `VALIDATION_ERROR`; respons memuat `version`; GET memuat `version`; flag mati ⇒ 404 sebelum izin; tanpa izin ⇒ 403; basi ⇒ 409 dengan `details.currentVersion`; perubahan pada bagian **berbeda** (mis. jam kirim oleh satu pengelola, daftar frasa oleh yang lain) dari tampilan yang sama ⇒ yang kedua tetap 409 (§6 butir 2 dan 3).
- **UI (E2E simulasi, Chromium otomatis lewat Playwright):** dua sesi membuka halaman, keduanya menambah frasa; yang kedua menyimpan ⇒ pesan basi dan tombol "Muat ulang pengaturan"; sesudah muat ulang frasa pengelola pertama terlihat; menghapus frasa bawaan ⇒ konfirmasi inline, "Batal" mengembalikan, "Ya, hapus frasa bawaan" lalu simpan ⇒ tersimpan; "Pulihkan frasa bawaan (N)" menyisipkannya kembali (pada posisi semula di daftar tersimpan). Flag `follow_up` dinyalakan **hanya selama spec** di database E2E dan dimatikan lagi di `afterAll`.

## 8. Kontrak inti (AGENTS.md §6)

**Tidak ada kontrak yang diubah.**

| Kontrak | Pemenuhan | Status |
|---|---|---|
| #1 Izin | Urutan flag → (validasi tipe dasar pada route) → izin tidak berubah; pemeriksaan versi dan konfirmasi berada **sesudah** izin, di dalam transaksi, sehingga pengguna tanpa izin tidak memperoleh informasi tentang keadaan pengaturan (404 sebelum izin saat flag mati; 403 saat tanpa izin) | Dibuat, belum diuji (hasil di laporan Tahap 6) |
| #3, #5, #6, #7 | Tidak disentuh: tidak ada jalur kirim, ingest, atau kill switch yang berubah | — |

Opt-out pelanggan (D-61) **tidak dilemahkan oleh kode**: PR ini hanya **menambah** penjagaan di jalur pengubahan daftar; deteksi (`optout.ts`), hook, pemindaian, dan runner tidak diubah.

## 9. Perubahan pada tes yang sudah ada

Perilaku lama yang berubah hanya dua: (a) `PATCH` HTTP kini mewajibkan `expectedVersion` (sebagai akibatnya respons `PATCH` dan `GET` bertambah `version`: penambahan, tetapi asersi `toEqual` yang menyebut bentuk respons ikut ditambah `version`); (b) menghapus frasa bawaan lewat layanan atau HTTP kini mewajibkan konfirmasi eksplisit. Tes lama yang terpengaruh diubah **seminimal mungkin** (menambah `expectedVersion` atau `acknowledgeRemovedDefaults`; maksud tes tidak diubah) dan dirinci **satu per satu** di `docs/reports/tahap-6.md` bagian 6.2; dokumen ini tidak menyalinnya agar tidak ada dua sumber. Tidak ada tes dihapus atau di-skip.

## 10. Prasyarat dan langkah pemilik/operator

1. **Jangan menyalakan flag `follow_up`** sebelum D-50 butir (2) terpenuhi (staging) atau tanpa keputusan tertulis (production). PR ini **mengerjakan** dua temuan yang disarankan selesai **sebelum** flag menyala. Temuan itu berstatus **Ditutup (simulasi)** di laporan Tahap 6 §9 **hanya bila** hasil tes tercatat di laporan bagian 4 dan 6, dan tetap **menunggu verifikasi auditor**; sampai itu, statusnya **Dikerjakan**. P115-3, P115-4, P108-5, P110-2, dan P110-3 **belum dikerjakan**. **[Pembaruan (R2, 30 Des 2026): kelimanya dikerjakan di PR R2, lihat ADR-0051; status "Dikerjakan (terbukti simulasi); menunggu verifikasi auditor"; flag `follow_up` tetap MATI dan D-50 butir (2) tetap berlaku.]**
2. Pemilik/operator memeriksa di staging (tanpa menyalakan pengiriman) bahwa dua pengelola yang menyimpan bergantian mendapat pesan basi pada yang kedua, dan bahwa menghapus frasa bawaan meminta konfirmasi. **Belum dapat diuji** oleh developer.
3. Pemilik memutuskan, bila ingin, apakah frasa bawaan (khususnya delapan frasa D-66) **boleh dihapus sama sekali** atau perlu dikunci (§5). Sampai itu diputuskan, perilakunya: boleh, dengan konfirmasi.
