# Panduan template WhatsApp (Tahap 6, Bagian A)

> **Status jujur (28 Des 2026):** fitur ini **Terbukti simulasi (Meta tiruan); belum terbukti nyata** — diuji dengan PostgreSQL nyata, browser Chromium nyata, dan Meta tiruan; hasilnya ada di [`../reports/tahap-6.md`](../reports/tahap-6.md) (diisi orkestrator, bukan di panduan ini). **Belum terbukti nyata**: tidak ada template yang pernah disinkronkan atau dikirim ke Meta sungguhan, dan tidak ada uji dengan nomor uji ([ADR-0045](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md)).
> **Fitur ini berada di balik flag `template_whatsapp`, yang MATI secara bawaan.** Selama mati: server menjawab **404 `FEATURE_DISABLED` sebelum memeriksa izin** (badan permintaan yang cacat tetap dapat dijawab 400 lebih dulu), tab **Template** di komposer inbox tampil **nonaktif dengan penanda "Belum tersedia"**, dan panel sinkron di halaman Channel menampilkan "Belum tersedia".
> **`follow_up` adalah flag TERPISAH** untuk follow-up **otomatis** FU-1/FU-2 (Bagian B): default MATI dan **belum dipakai kode mana pun** di PR A. Menyalakan `follow_up` saja **tidak** membuka fitur template (tetap 404 `FEATURE_DISABLED`), dan menyalakan `template_whatsapp` **tidak** menyalakan `follow_up` ([ADR-0045 §9](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md)). Syarat uji keselamatan nyata D-50 butir (2) mengikat `follow_up` (pengiriman otomatis), bukan `template_whatsapp`; template manual dikirim admin dengan niat per kirim dan di non-production hanya ke daftar penerima uji. Menyalakan `template_whatsapp` di production menunggu keputusan pemilik tertulis (D-31: go-live tanpa follow-up). Pemisahan flag ini adalah **revisi cakupan** atas masukan peninjauan PR #105 dan **belum disahkan pemilik** di `docs/decisions.md` (ASUMSI).
> **Catatan tampilan:** nama tombol dan letak elemen di bawah dicocokkan dengan kode komponen UI per 26 Des 2026 (`src/components/template-sender.tsx`, `template-sync-panel.tsx`, `channel-connection.tsx`, `inbox-app.tsx`, halaman Channel). UI diuji di browser **secara simulasi** (Playwright, Meta tiruan) tetapi **belum dinilai di pembaca layar dan staging nyata**; bila tampilan nyata berbeda, kode dan ADR-0045 yang berlaku.
> Semua izin diperiksa **di server**. Menyembunyikan tombol bukan penjaga.

## 1. Gambaran singkat
TE One dapat (a) **menyinkronkan daftar template** WhatsApp yang sudah dibuat dan disetujui di Meta untuk WABA sebuah channel, dan (b) **mengirim satu template ke satu pelanggan dari inbox**, termasuk **di luar jendela 24 jam** (saat teks bebas ditolak).

TE One **tidak** membuat atau mengajukan template ke Meta. Pemilik membuatnya dan mengajukannya di Meta Business Manager; TE One hanya membaca daftarnya dan mengirimnya (prompt Tahap 6 §3, ASUMSI).

## 2. Prasyarat
| Prasyarat | Keterangan |
|---|---|
| Flag `template_whatsapp` menyala | **Pemilik/operator (Super Admin)** menyalakannya di halaman **Feature flag** (menu **Kill switch & flag**) — bukan developer. Selama mati: 404 `FEATURE_DISABLED` / "Belum tersedia". Flag `follow_up` **tidak perlu** dinyalakan untuk ini (flag itu untuk follow-up otomatis dan di staging tunduk pada D-50 butir (2)) |
| Izin pada channel yang bersangkutan | Lihat §3. **Peran bawaan tidak punya izin template**; Super Admin memberikannya eksplisit. Super Admin sendiri selalu lolos |
| **Koneksi channel TERVERIFIKASI** | Halaman **Channel** → panel **Koneksi WhatsApp — {nama channel}** → tombol **Periksa koneksi** (memerlukan izin `channel.manage`; status "Pemetaan nomor terverifikasi"). **Tanpa ini, sinkron dan kirim ditolak** dengan `KONEKSI_BELUM_TERVERIFIKASI` (409). **Menyimpan ulang pemetaan yang mengubah WABA atau nomor mereset verifikasi** — periksa koneksi lagi. Verifikasi membuktikan pemetaan ke Graph API **pada saat diperiksa** (bukan jaminan terus-menerus); lencana menunjukkan apakah hasilnya NYATA (Meta) atau SIMULASI (mock) |
| Channel **bukan** channel operasional dan **tidak** diarsipkan | Channel Admisi dan Hotline (operasional) **ditolak** untuk sinkron dan kirim sampai Tahap 9 (AGENTS.md §3.1). **Sinkron juga ditolak (`WABA_OPERASIONAL`, 403)** bila WABA channel ini **juga dipetakan** ke channel operasional |
| Koneksi Meta channel sudah dikonfigurasi dan token Meta terisi di environment | Tanpa itu: `KONEKSI_BELUM_DIKONFIGURASI` / `META_BELUM_DIKONFIGURASI` (409) |
| Template sudah dibuat dan **APPROVED** di Meta untuk WABA yang sama dengan channel | Template WABA lain tidak pernah dapat dipilih atau terkirim |
| Non-production atau mode uji: penerima ada di **daftar penerima uji** | Ditegakkan di server (AGENTS.md §3.6) |

## 3. Siapa boleh apa
Semua bercakupan **channel**. Default menolak; penolakan khusus per pengguna mengalahkan izin dari peran.

| Untuk | Izin yang dibutuhkan (pada channel/percakapan itu) |
|---|---|
| **Melihat** daftar template channel (halaman Channel) | `channel.view` **+** (`template.view` **atau** `template.sync`) |
| **Menyinkronkan** daftar dari Meta | `channel.view` **+** `template.sync` |
| **Mengirim** template dari percakapan | `chat.view` **+** `template.send` |
| **Memverifikasi koneksi** (prasyarat sinkron/kirim) | `channel.manage` — izin terpisah; mungkin dipegang orang lain |

Rincian tiga izin template:

| Izin | Boleh |
|---|---|
| `template.view` | melihat daftar template WABA channel dan status "dapat dikirim"-nya |
| `template.sync` | **menyinkronkan** daftar dari Meta (juga boleh melihat daftar) |
| `template.send` | memilih dan **mengirim** template dari percakapan di channel itu, atau percakapan yang **dialihkan** ke tim pengguna (akses hanya untuk percakapan itu) |

**`template.send` berdiri sendiri dari `chat.reply`.** Pengguna yang ditolak (secara khusus) membalas dengan `chat.reply` **masih dapat mengirim template** bila memegang `template.send`. Untuk menghentikan seseorang mengirim template, cabut atau tolak **`template.send`** juga.

Izin `template_followup.manage` **tidak berubah** (izin cadangan, `available: false`, tanpa penanda, tidak ditegakkan kode mana pun; ADR-0049 §2.2). **Sejak PR C**, ketiga izin di atas bertanda **"Fitur belum menyala"** di halaman peran dan pengguna selama flag `template_whatsapp` mati (izin follow-up mengikuti `follow_up`); penanda hanya metadata tampilan: izin tetap dapat diberikan, dan server tetap menolak dengan 404 `FEATURE_DISABLED` selama flag mati. Daftar lengkap izin, aturan percakapan yang dialihkan, dan contoh pemberian: [`daftar-hak-akses.md`](daftar-hak-akses.md); keputusan: [ADR-0049](../adr/0049-izin-tahap-6-template-dan-follow-up-serta-penanda-fitur-belum-menyala.md).

## 4. Menyinkronkan daftar template
Dilakukan **manual** oleh pengguna dengan `template.sync` pada channel itu (tidak ada sinkron berkala di PR ini).

1. Pastikan koneksi channel **terverifikasi** (§2). Buka halaman **Channel**, panel **Koneksi WhatsApp — {nama channel}** → bagian **Template WhatsApp**, lalu tekan **Sinkronkan daftar template** (tombol nonaktif untuk channel operasional dan channel yang belum dipetakan ke WABA; **tombol tidak menonaktifkan diri untuk koneksi yang belum terverifikasi — server yang menolak** dengan pesan "Koneksi channel belum terverifikasi…"). **Tampilkan daftar template** menampilkan tabel: nama, bahasa, kategori, status Meta, "Dapat dikirim dari inbox?" (beserta alasannya bila tidak), dan waktu sinkron.
2. TE One mengambil seluruh daftar dari Meta, **semua halaman** (hingga 30 halaman × 100 template), lalu menyimpannya dalam satu langkah.
3. Hasil: ringkasan jumlah — total, **APPROVED**, **didukung TE One**, baru, berubah, **hilang di Meta**, dan entri cacat yang dilewati; API juga memuat jumlah **dapat dikirim** (`sendable`). Angka "berubah" membandingkan status, kategori, format parameter, dan komponen dengan **perbandingan stabil terhadap urutan kunci**, sehingga sinkron ulang tanpa perubahan di Meta tidak menaikkannya (perubahan `meta_template_id` saja tidak dihitung).

**Semua-atau-tidak-sama-sekali.** Bila satu halaman gagal, **tidak ada yang berubah**: daftar yang sudah tersimpan dipertahankan dan tidak ada template yang ditandai hilang. Respons yang **cacat** (bukan daftar template yang dikenal, atau Meta menjanjikan halaman berikutnya tanpa kursor yang dapat dipakai) diperlakukan **sebagai kegagalan**, bukan sebagai "daftar kosong". Pesan galat menyebut kategorinya (mis. "Batas kecepatan/kuota Meta tercapai", "Token akses Meta ditolak/kedaluwarsa", "Izin/akun WhatsApp Business tidak memadai", "Waktu tunggu habis — hasil belum pasti"). TE One **tidak mengulang otomatis**; tunggu sebentar lalu coba lagi bila perlu. Kategori tambahan khusus sinkron: `respons_tidak_dikenal` (respons Meta bukan daftar template yang dikenal), `kursor_berulang` (Meta mengulang kursor halaman), dan `terlalu_banyak_halaman` (lebih dari 30 halaman). Galat sinkron dijawab `SINKRON_TEMPLATE_GAGAL` (409).

**Penolakan sebelum menghubungi Meta** (kode respons): `KONEKSI_BELUM_TERVERIFIKASI` (409), `WABA_OPERASIONAL` (403), `CHANNEL_OPERASIONAL` (403), `CHANNEL_ARCHIVED` (400), `KONEKSI_BELUM_DIKONFIGURASI` / `META_BELUM_DIKONFIGURASI` (409), 404 bila channel di luar cakupan atau flag `template_whatsapp` mati, 403 tanpa `template.sync`.

**Umur data.** Template hanya boleh dikirim bila terakhir terlihat pada sinkron lengkap **tidak lebih tua dari batas umur** (bawaan **24 jam**, ASUMSI; `TEMPLATE_MAX_SYNC_AGE_HOURS`, lihat [`../pengembangan.md`](../pengembangan.md)). **Tanpa sinkron rutin, pengiriman template berhenti setelah batas itu** — sinkronkan ulang (misalnya di awal hari kerja) dan setelah template diubah di Meta.

**Template yang hilang di Meta** ditandai "hilang di Meta" (bukan dihapus) dan tidak dapat dikirim; bila muncul lagi pada sinkron berikutnya, tanda itu dicabut.

**Sinkron serentak** oleh dua orang pada WABA yang sama dapat selesai bergantian; **yang selesai terakhir menang**, dan data dapat mundur ke hasil sinkron yang lebih lama (jarang). Sinkronkan ulang bila ragu.

Audit sinkron hanya memuat **hitungan** (tanpa isi template).

## 5. Mengirim template dari inbox
1. Buka percakapan, pada komposer pilih tab **Template**. Tab ini **aktif** bila flag `template_whatsapp` menyala **dan** Anda punya `template.send` pada percakapan itu; selama flag itu mati tab tampil **nonaktif dengan penanda "Belum tersedia"** (bagi yang boleh membalas); tanpa izin, tab disembunyikan. Daftar pilihan hanya memuat template yang **APPROVED, didukung, tidak hilang, milik WABA channel percakapan ini, dan sinkronnya belum kedaluwarsa**; **Muat ulang daftar** mengambil ulang daftar dari server. Bila daftar kosong, minta admin menyinkronkan daftar di halaman Channel. **Daftar ini hanya kemudahan memilih** — server tetap memeriksa ulang saat Anda menekan Kirim (§6); misalnya template tetap tampil di pemilih walau koneksi channel sudah tidak terverifikasi, lalu ditolak saat kirim.
2. Pilih template. Isi **parameter** yang diminta (header bila ada, lalu isi `{{1}}`, `{{2}}`, …). **Semua parameter wajib diisi.**
3. Periksa **Pratinjau** (header, isi, footer dengan parameter terisi; tombol statis hanya disebut di bawahnya). Teks ini sama dengan yang disimpan di percakapan, karena UI dan server memakai fungsi yang sama (`template-spec.ts`). Teks tersimpan adalah **render lokal** dari salinan sinkron; Meta menyusun pesan akhir dari definisi template di sisinya, jadi teks yang tiba di perangkat pelanggan **tidak dijamin identik** bila template diubah di Meta sejak sinkron terakhir.
4. Tekan **Kirim template**. Klik dua kali atau percobaan ulang jaringan dari layar yang sama memakai **kunci idempotensi yang sama** ⇒ **satu pesan**. **Setelah pengiriman berhasil, pilihan template dikosongkan** (tombol kirim nonaktif sampai Anda memilih template lagi) agar klik berikutnya tidak diam-diam mengirim pesan kedua; mengirim lagi berarti niat baru yang disengaja.

**Penerima** selalu diambil server dari percakapan; tidak dapat diubah dari layar. Kontak yang **hanya** dikenal lewat BSUID (tanpa nomor WhatsApp) **tidak dapat** dikirimi template (`KONTAK_TANPA_NOMOR_WA`).

**Untuk pemanggil API langsung:** kunci idempotensi **tidak terikat pada isi permintaan**. Kunci yang sama dengan template atau parameter **berbeda** untuk percakapan yang sama dijawab `duplicate: true` atas **pesan pertama** (tidak ada pengiriman baru). **Pakai kunci baru untuk setiap niat kirim**; UI melakukannya. Kunci yang sama untuk percakapan lain dijawab `IDEMPOTENCY_KEY_REUSED` (409), juga bila dua permintaan tiba bersamaan.

### Aturan nilai parameter
Server **menolak** (tidak pernah memotong, mengisi pengganti, atau merapikan otomatis) nilai bila:
- kosong atau hanya spasi;
- diawali atau diakhiri spasi;
- berisi baris baru atau tab;
- berisi **4 spasi berurutan atau lebih**;
- berisi **karakter kontrol atau karakter format yang tidak terlihat** (mis. NUL, karakter lebar-nol/zero-width) — pesan "berisi karakter kontrol atau karakter tak terlihat";
- lebih dari **512 karakter**.

Catatan UI: formulir **memangkas spasi di tepi** nilai sebelum validasi dan pengiriman, dan menampilkan "Nilai tidak sah: …" di bawah isian yang bermasalah. **Server tidak memangkas** — pemanggil API langsung yang mengirim nilai bersepasi tepi ditolak. Isian UI **tidak** memotong nilai lebih dari 512 karakter di kotak isian: nilai itu ditolak oleh validasi dengan pesan. Jumlah parameter (header dan isi) harus **tepat** sama dengan yang diminta template; server **menghitung ulang** jumlah itu dari komponen template saat kirim, bukan dari nilai tersimpan. Aturan ini **konservatif (ASUMSI)**: aturan karakter dan panjang Meta tidak tertulis di halaman dokumentasi yang dibaca (ADR-0045 §3.2), jadi TE One lebih ketat daripada kemungkinan batas Meta. Nilai yang lolos TE One belum tentu pasti diterima Meta.

### Yang terjadi pada percakapan saat template terkirim
- Pesan tampil sebagai pesan keluar bersumber **TE One** dengan **penanda template** (nama dan bahasa), teksnya = hasil render.
- **AI otomatis Off** dengan alasan **"admin membalas"** (ASUMSI, sama seperti balasan manual), **bahkan bila pengiriman gagal atau belum pasti**. Aktifkan kembali AI secara eksplisit bila perlu.
- Template **tidak membuka dan tidak memperpanjang jendela layanan 24 jam**. Hanya pesan pelanggan yang membukanya. Setelah template, pesan **bebas** tetap diblokir selama jendela tertutup.
- **Kill switch tidak berlaku** untuk pengiriman manual (sama dengan balasan manual). Kill switch mengendalikan otomatisasi.
- Template manual **terhitung sebagai balasan admin** di laporan Tahap 5 dan, bila ada eskalasi AI yang menunggu, membuat notifikasi staf D-42 **dilewati** dengan alasan "admin sudah menangani". Perlakukan template manual sebagai tindakan admin yang sebenarnya.

## 6. Mengapa template ditolak (sebelum dikirim ke Meta)
Server **membaca ulang template dan koneksi dari database** di tiga titik — saat Anda menekan Kirim (sekali sebelum percakapan dikunci, sekali di dalam titik komit), dan sekali lagi tepat sebelum panggilan ke Meta. Pada saat kirim, server juga **menghitung ulang** apakah template didukung dan berapa parameternya dari komponen tersimpan. Bila salah satu syarat gagal, **tidak ada panggilan ke Meta** dan tidak ada pesan terkirim.

Kode pada respons API ditulis **HURUF BESAR**. Alasan huruf kecil (kolom kanan) adalah yang tercatat di audit dan, bila penolakan terjadi tepat sebelum kirim, sebagai kategori galat pada pesan `gagal`.

| Kode respons | Alasan (audit/kategori pesan) | Arti | Yang perlu dilakukan |
|---|---|---|---|
| `TEMPLATE_TIDAK_DITEMUKAN` | `template_tidak_ditemukan` | Template tidak ada | Muat ulang daftar; pilih template lain |
| `WABA_TIDAK_COCOK` | `waba_tidak_cocok` | Template bukan milik WABA channel percakapan ini (atau WABA channel dipindah sesudah dipilih) | Pilih template milik WABA channel ini; minta admin memeriksa pemetaan channel |
| `TEMPLATE_DIHAPUS_DI_META` | `template_dihapus_di_meta` | Sinkron terakhir tidak lagi melihat template ini di Meta | Sinkronkan ulang; periksa di Meta Business Manager |
| `TEMPLATE_BELUM_DISETUJUI` | `template_belum_disetujui` | Status bukan **APPROVED** (mis. menunggu, ditolak, dijeda, dinonaktifkan) | Selesaikan persetujuan di Meta, lalu sinkronkan ulang |
| `TEMPLATE_TIDAK_DIDUKUNG` | `template_tidak_didukung` | Memakai komponen yang belum didukung TE One (§8), menurut data tersimpan **atau** hitung ulang dari komponen saat kirim | Gunakan template lain atau kirim lewat jalur lain di luar TE One |
| `SINKRON_KEDALUWARSA` | `sinkron_kedaluwarsa` | Sinkron terakhir lebih tua dari batas umur (bawaan 24 jam) | Sinkronkan ulang |
| `KONEKSI_BELUM_TERVERIFIKASI` | `koneksi_belum_terverifikasi` | Koneksi channel belum terverifikasi, atau pemetaan WABA/nomor berubah sejak diverifikasi | Jalankan **Periksa koneksi** di halaman Channel (perlu `channel.manage`) |

Penolakan lain (kode respons):
| Kode | Arti |
|---|---|
| `TEMPLATE_PARAMETER_TIDAK_VALID` (400) | Jumlah atau isi parameter tidak sah (§5); teks galat menyebut parameter mana |
| `RECIPIENT_NOT_ALLOWED` (403) | Non-production/mode uji: penerima tidak ada di daftar penerima uji |
| `CHANNEL_OPERASIONAL` (403) / `CHANNEL_ARCHIVED` (400) | Channel operasional atau diarsipkan |
| `KONEKSI_BERUBAH` (409) | Pemetaan WABA atau status verifikasi channel berubah sejak percakapan dimuat; muat ulang dan coba lagi (verifikasi ulang bila perlu) |
| `IDEMPOTENCY_KEY_REUSED` (409) | Kunci pengiriman sudah dipakai untuk percakapan lain |
| `KONTAK_TANPA_NOMOR_WA` (409) | Kontak tidak punya identitas WhatsApp yang dapat dibalas (mis. hanya BSUID) |
| `FEATURE_DISABLED` (404) | Fitur belum menyala: flag **`template_whatsapp`** mati (muncul pada semua operasi template selama flag ini mati; flag `follow_up` tidak berpengaruh); dijawab sebelum pemeriksaan izin |
| 404 lain | Percakapan atau channel di luar akses Anda |
| 403 (`FORBIDDEN`) | Anda tidak punya izin `template.send` pada percakapan itu |

Penolakan karena **template, koneksi, parameter, atau penerima** diaudit dengan alasannya, tanpa nilai parameter.

## 7. Hasil pengiriman dan status pesan
Status pesan mengikuti **bukti dari Meta**, bukan dugaan:

| Status | Arti | Tindakan |
|---|---|---|
| `diproses` | Tercatat, belum dikirim/belum dijawab | tunggu |
| `diterima_api` | Meta menerima permintaan dan memberi ID pesan | Belum berarti sampai ke pelanggan; menunggu status `terkirim`/`diterima`/`dibaca` dari webhook |
| `terkirim` / `diterima` / `dibaca` | Status dari webhook Meta | — |
| `gagal` | **Pasti tidak terkirim** (ditolak Meta dengan 4xx, ditolak penjaga TE One sebelum panggilan, atau batas kecepatan) | Baca kategori galat; perbaiki penyebab; kirim lagi sebagai pengiriman **baru** secara sadar |
| `belum_pasti` | Hasil tidak diketahui (timeout, gangguan jaringan, galat 5xx, atau respons tanpa ID) | **Jangan mengirim ulang membabi buta** — pesan mungkin sudah terkirim. Menunggu rekonsiliasi otomatis dan webhook status. Menyelesaikan manual (`terkirim`/`gagal`) memerlukan izin **`integration.test`** (batas lama; admin tanpa izin itu menunggu rekonsiliasi). TE One **tidak pernah mencoba ulang otomatis** |

Kategori galat tambahan dari Meta yang relevan untuk template (ditampilkan apa adanya, **tanpa retry**):
| Kategori | Arti |
|---|---|
| `pemasaran_dibatasi` | Pesan pemasaran dibatasi Meta (batas per-pengguna atau penerima berhenti menerima pemasaran) |
| `pembatasan_negara` | Pembatasan lintas negara dari Meta pada pesan ini |
| `template` | Meta menolak template (tidak ada, dijeda, atau dinonaktifkan; kode keluarga 132xxx). Sinkronkan ulang |
| `parameter` | Parameter permintaan tidak valid menurut Meta |
| `rate_limit` | Batas kecepatan/kuota Meta tercapai |
| `autentikasi` / `izin` | Token ditolak/kedaluwarsa; izin atau akun tidak memadai |
| `penerima_tidak_valid` | Penerima tidak dapat dikirimi pesan |
| `timeout` / `jaringan` / `server_meta` | Hasil belum pasti atau gangguan di sisi Meta |
| `tidak_dikenal` | Kode galat Meta yang belum dipetakan khusus (termasuk 131063 dan 131064); dianggap gagal, tidak dianggap berhasil |

## 8. Yang TIDAK didukung
Template berikut tetap tampil di daftar tetapi bertanda **tidak dapat dikirim dari TE One** dengan alasannya (fail-closed — apa pun yang tidak dikenali dianggap tidak didukung):
- Parameter **bernama** (`{{nama}}`); penomoran variabel yang tidak berurutan dari `{{1}}`; variabel yang sama dipakai dua kali.
- **Header selain teks** (gambar, video, dokumen, lokasi) dan header dengan **lebih dari satu** parameter.
- Footer dengan variabel.
- Tombol selain **balasan cepat**, **telepon**, dan **URL statis** — termasuk URL dinamis, salin kode, OTP, flow, multi-produk, katalog.
- **Carousel** dan **limited-time offer**; komponen yang tidak dikenal.
- Kategori **AUTHENTICATION** (OTP).
- Template tanpa tepat satu komponen isi (BODY).

TE One **tidak** memeriksa panjang hasil render (mis. batas Meta untuk header teks 60 karakter dan isi 1024 karakter pada pembuatan template); yang dibatasi hanya panjang tiap nilai parameter (512). Meta tetap penjaga akhir.

**Belum dibuat / di luar PR ini:** pembuatan dan pengajuan template dari TE One; sinkron berkala; pembaruan status template otomatis dari webhook Meta (status baru terlihat setelah **sinkron manual**); media di header template; follow-up otomatis (Bagian B; flag `follow_up` yang terpisah dari flag template).

## 9. Privasi dan audit
- Audit mencatat **nama template, bahasa, status, kategori, nomor tersamarkan** (`••••1234`) — **tanpa nilai parameter dan tanpa teks pesan**.
- Teks hasil render tersimpan di percakapan seperti pesan keluar lain, sehingga ikut dalam pencarian isi pesan dan terlihat oleh yang berhak membaca percakapan. **Jangan memasukkan data yang tidak perlu** ke parameter.
- Daftar template dan komponennya tidak memuat data pelanggan. Gunakan **nama template CONTOH** bila membuat template uji; jangan memakai data pelanggan asli pada pengujian.

## 10. Pemecahan masalah singkat
| Gejala | Kemungkinan penyebab |
|---|---|
| Tab Template tampil "Belum tersedia" atau tidak ada | "Belum tersedia": flag `template_whatsapp` mati (menyalakan `follow_up` tidak membukanya). Tidak ada: Anda tidak punya `template.send` (atau `chat.view`) pada percakapan itu |
| Sinkron atau kirim dijawab `KONEKSI_BELUM_TERVERIFIKASI` | Koneksi belum diperiksa, pemeriksaan gagal, atau pemetaan WABA/nomor diubah sejak diverifikasi. Minta pemegang `channel.manage` menjalankan **Periksa koneksi** |
| Sinkron dijawab `WABA_OPERASIONAL` | WABA channel ini juga dipetakan ke channel operasional (Admisi/Hotline); tidak boleh disentuh sebelum Tahap 9 |
| Daftar pilihan kosong | Belum pernah sinkron; sinkron lebih tua dari batas umur; semua template belum APPROVED/tidak didukung; WABA channel berbeda |
| Template ada di daftar channel tetapi tidak di pemilih | Bertanda tidak dapat dikirim — lihat alasannya di daftar channel (§6, §8) |
| Template ada di pemilih tetapi ditolak saat kirim | Pemilih hanya kemudahan; penjaga sebenarnya dijalankan saat kirim (mis. koneksi tidak terverifikasi, status berubah). Lihat kode pada pesan galat (§6) |
| "Sinkron template gagal" | Lihat kategori pada pesan (§4); data lama tidak berubah |
| Pesan `gagal` dengan alasan template | Template berubah di antara memilih dan mengirim (§6) |
| Pesan `belum_pasti` | Jangan kirim ulang; tunggu rekonsiliasi (§7) |
| Daftar terpotong | Server memuat paling banyak 500 baris pada halaman channel dan 200 template pada pemilih dan menandainya `truncated` di respons API, tetapi **tampilan belum menampilkan penanda itu** (ADR-0045 §7). Bila jumlah template mendekati batas itu, periksa daftar lengkap di Meta Business Manager |
