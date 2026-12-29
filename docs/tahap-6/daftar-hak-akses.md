# Daftar hak akses Tahap 6 (template dan follow-up)

> **Status jujur (28 Des 2026):** daftar ini mengikuti `src/modules/roles-permissions/registry.ts` dan [ADR-0049](../adr/0049-izin-tahap-6-template-dan-follow-up-serta-penanda-fitur-belum-menyala.md). Perilaku yang dijelaskan **Terbukti simulasi (Meta tiruan); belum terbukti nyata** — hasil uji ada di [`docs/reports/tahap-6.md`](../reports/tahap-6.md); tidak ada izin yang pernah diberikan atau dipakai pada instalasi staging/production. Seluruh fitur berada di balik flag **`template_whatsapp`** (template) dan **`follow_up`** (follow-up), keduanya **MATI** secara bawaan dan **independen**.
> Contoh pemberian izin di bagian 5 bertanda **CONTOH**: itu bukan peran bawaan dan tidak dibuat oleh seed.

Semua izin diperiksa **di server** pada setiap permintaan (default menolak; penolakan per pengguna mengalahkan peran). Selama flag mati, server menjawab **404 `FEATURE_DISABLED` sebelum memeriksa izin** (juga untuk Super Admin dan pengguna tanpa izin).

## 1. Izin Tahap 6

| Kunci | Label di UI peran | Cakupan channel | Penanda "Fitur belum menyala" mengikuti flag | Tersedia |
|---|---|---|---|---|
| `template.view` | Lihat daftar template WhatsApp | per channel | `template_whatsapp` | ya |
| `template.sync` | Sinkronkan daftar template dari Meta | per channel | `template_whatsapp` | ya |
| `template.send` | Kirim template WhatsApp dari inbox | per channel (lewat akses percakapan) | `template_whatsapp` | ya |
| `followup.manage` | Kelola follow-up otomatis (pengaturan, teks FU-1/FU-2, aktivasi tim) | **global** (perlu cakupan semua channel) | `follow_up` | ya |
| `followup.control` | Jeda dan opt-out follow-up per chat | per channel (lewat akses percakapan) | `follow_up` | ya |
| `template_followup.manage` | Kelola template & follow-up | per channel | **tanpa penanda** | **tidak** ("Belum tersedia"; izin cadangan sejak Tahap 1) |

- **Penyimpangan dari prompt Tahap 6 §11 (diakui; ADR-0049 §2.1):** prompt berbunyi "Semua izin bercakupan channel", tetapi `followup.manage` **global** karena pengaturan, teks per tim, dan aktivasi tim tidak punya cakupan channel. **Usul pemilik: konfirmasi** (usulan; **belum ada ID keputusan**; bukan keputusan final).
- `template_followup.manage` **tidak berubah, tidak ditegakkan oleh kode mana pun, dan tidak membuka apa pun** (ADR-0049 §2.2). Jangan memberikannya untuk membuka template atau follow-up; pakai lima izin di atas.
- Penanda "Fitur belum menyala" hanya **metadata tampilan**: izin tetap dapat diberikan atau ditolak ketika flag mati, dan penegakan di server tidak berubah. Penanda hilang sendiri saat flag menyala. Keterangan di bawah penanda disusun **per fitur** (permukaan yang tampil saat flag mati berbeda untuk label/pipeline, template, dan follow-up; ADR-0049 §2.7).
- **Izin pendamping** yang tetap dibutuhkan (tidak diubah): `channel.view` (daftar dan sinkron template; halaman Channel), `chat.view` (memilih dan mengirim template; melihat status follow-up; jeda dan opt-out), dan `channel.manage` (**Periksa koneksi**: sinkron dan kirim template ditolak `KONEKSI_BELUM_TERVERIFIKASI` bila koneksi belum terverifikasi). `template.send` **berdiri sendiri dari `chat.reply`**.

## 2. Siapa boleh melakukan apa (matriks aksi → izin)

Setiap baris: urutan pemeriksaan di server **flag → izin/akses → pekerjaan**. Kolom "Tanpa izin" adalah jawaban API sesudah flag menyala; **flag mati ⇒ 404 `FEATURE_DISABLED` pada semua baris**.

### 2.1 Template (flag `template_whatsapp`)

| Aksi (API / UI) | Izin yang dibutuhkan | Tanpa izin | Di luar akses |
|---|---|---|---|
| Daftar template WABA sebuah channel — `GET /api/v1/channels/{id}/templates` (halaman **Channel**, panel template) | `channel.view` pada channel **dan** (`template.view` **atau** `template.sync`) pada channel itu | 403 | 404 (channel di luar cakupan `channel.view`) |
| Sinkron manual daftar template — `POST /api/v1/channels/{id}/templates/sync` (tombol sinkron di halaman **Channel**) | `channel.view` **dan** `template.sync` pada channel itu; koneksi channel **terverifikasi**; channel bukan operasional dan tidak diarsipkan | 403 | 404 |
| Daftar template untuk dipilih di percakapan — `GET /api/v1/conversations/{id}/templates` (pemilih di tab **Template**) | akses percakapan aksi `template`: `chat.view` + `template.send` pada channel percakapan, atau akses percakapan dialihkan (bagian 3) | 403 (terlihat, tanpa `template.send`) | 404 |
| Kirim template — `POST /api/v1/conversations/{id}/template` (tombol kirim di tab **Template**) | sama dengan baris di atas; di non-production penerima harus ada di daftar penerima uji | 403 | 404 |
| Tab **Template** di komposer inbox | `can.template` pada detail percakapan (cermin server); flag mati ⇒ tab nonaktif bertanda "Belum tersedia" tanpa permintaan jaringan | tab disembunyikan | — |

### 2.2 Follow-up (flag `follow_up`)

| Aksi (API / UI) | Izin yang dibutuhkan | Tanpa izin | Di luar akses |
|---|---|---|---|
| Lihat status follow-up satu percakapan — `GET /api/v1/conversations/{id}/follow-up` (panel di detail percakapan) | akses **lihat** percakapan (`chat.view` atau akses dialihkan). Data tanpa isi pesan | — | 404 |
| Jeda / lanjutkan follow-up satu chat — `PUT …/follow-up/pause` | `followup.control` + akses percakapan | 403 (terlihat, tanpa izin) | 404 |
| Tandai / cabut opt-out satu chat — `PUT …/follow-up/opt-out` | `followup.control` + akses percakapan | 403 | 404 |
| Lihat dan ubah pengaturan (jam kirim, waktu FU-1, kata opt-out) — `GET/PATCH /api/v1/follow-up/settings` (halaman **Follow-up otomatis**) | `followup.manage` **global** | 403 | — |
| Daftar tim dan kesiapannya — `GET /api/v1/follow-up/teams` | `followup.manage` | 403 | — |
| Riwayat dan simpan teks FU-1/FU-2 per tim — `GET/POST /api/v1/follow-up/teams/{id}/texts` | `followup.manage` | 403 | — |
| Aktifkan / nonaktifkan tim — `PUT /api/v1/follow-up/teams/{id}/enabled` | `followup.manage` | 403 | — |
| Filter inbox "Follow-up terjadwal" dan "Opt-out follow-up" — parameter `followUp` pada `GET /api/v1/inbox/conversations` | akses lihat percakapan; filter dijalankan **di dalam** kueri berfragmen akses (percakapan di luar akses tidak muncul dan tidak ikut jumlah) | — | tidak muncul |
| Menu **Follow-up otomatis** (`/follow-up`) | flag menyala **dan** `followup.manage` (dihitung di server). Flag menyala tanpa `followup.manage` ⇒ tidak ada entri menu; halaman menjawab "Akses ditolak" | — | — |
| Tombol jeda/opt-out di panel percakapan | tampil hanya bila server menyatakan boleh dua kali (`can.followup` pada detail **dan** `can.control` pada status); server tetap memeriksa saat aksi | tombol disembunyikan | — |

`followup.manage` **tidak membuka** jeda/opt-out per chat, dan `followup.control` **tidak membuka** pengaturan, teks, atau aktivasi tim (dua izin sengaja terpisah). Pengguna yang hanya punya `followup.control` tidak melihat menu; ia memakai panel di inbox.

## 3. Aturan percakapan yang dialihkan (kontrak inti #1)

Berlaku untuk dua izin yang diperiksa lewat akses percakapan: **`template.send`** (aksi `template`) dan **`followup.control`** (aksi `followup`).

- Percakapan yang **dialihkan ke tim X**: anggota aktif tim X boleh bertindak pada **percakapan itu saja** bila ia memegang izin aksi tersebut di setidaknya satu channel **dan tidak ditolak eksplisit** pada channel percakapan itu. Akses ini **tidak meluas** ke percakapan lain di channel yang sama.
- **Tidak berlaku** untuk `template.view`, `template.sync` (diperiksa terhadap **channel**, bukan percakapan) dan `followup.manage` (global).
- Penolakan spesifik pengguna pada channel percakapan **mengalahkan** akses pengalihan.
- Izin dihitung ulang pada setiap permintaan: izin yang dicabut berlaku segera. Tombol di UI yang sudah tampil tidak menjamin aksinya diterima — server menolak (403/404).
- Percakapan di luar akses ⇒ **404** (keberadaannya tidak dibocorkan); terlihat tetapi tanpa izin aksi ⇒ **403**.

## 4. Default menolak; peran bawaan

- **Default menolak.** Pengguna tanpa hak eksplisit tidak dapat melakukan satu pun aksi di bagian 2.
- **Peran bawaan tidak diberi izin Tahap 6** (Manajer, Admin Admisi/Hotline/Kemitraan; `seed-roles` tidak diubah). Satu tes unit mengunci definisi bawaan `DEFAULT_ROLES` (T6-O12; **Terbukti simulasi** (lulus pada eksekusi lokal 29 Des 2026; laporan bagian 4 dan 14)); peran yang sudah ada di database tidak diperiksa tes itu dan tidak berubah. Super Admin selalu lolos mesin izin (tetapi tetap mendapat 404 selama flag mati).
- Tidak ada izin Tahap 6 yang khusus Super Admin; Super Admin memberikannya eksplisit per peran, per pengguna, dan per channel (Tahap 1).
- Memberikan izin **tidak** menyalakan fitur; menyalakan flag **tidak** memberi izin. Flag dinyalakan pemilik/operator lewat halaman Feature flag (bukan developer; `follow_up` di staging hanya setelah D-50 butir 2).

## 5. CONTOH pemberian izin untuk peran umum (bukan peran bawaan; tidak dibuat oleh seed)

Nama peran di bawah hanya contoh. Pemilik menentukan siapa yang berhak. Semua dilakukan di halaman **Peran** atau **Pengguna** oleh Super Admin.

| Peran contoh | Izin yang diberikan | Cakupan | Keterangan |
|---|---|---|---|
| **Operator template** (menyinkronkan daftar dari Meta) | `channel.view`, `template.view`, `template.sync`; bila juga memverifikasi koneksi: `channel.manage` | channel uji (mis. Kemitraan, kandidat D-03), **bukan** Admisi/Hotline | Channel operasional ditolak server walau izin diberikan |
| **Admin chat yang boleh mengirim template** | `chat.view`, `template.send` (+ `chat.reply` bila juga membalas teks bebas) | channel tempat ia melayani | `template.send` tidak memerlukan `chat.reply` dan sebaliknya |
| **Pengelola follow-up** (mengisi teks dan mengaktifkan tim) | `followup.manage` | **semua channel** (izin global) | Teks FU-1/FU-2 diisi pemilik (D-60); tanpa teks sah tim tidak dapat diaktifkan |
| **Admin chat yang boleh menjeda/opt-out** | `chat.view`, `followup.control` | channel tempat ia melayani | Hanya untuk percakapan di channel itu (atau percakapan yang dialihkan kepadanya) |
| **Manajer (hanya melihat)** | tidak ada izin Tahap 6 | — | Status follow-up percakapan terlihat bagi yang punya `chat.view`; pengaturan butuh `followup.manage` |
| **Penolakan eksplisit** (mis. satu admin tidak boleh mengirim template ke channel B) | deny `template.send` pada channel B | channel B | Mengalahkan izin peran dan akses pengalihan |

## 6. Cara memeriksa (pemilik/operator)

1. Buka **Peran** dan **Pengguna**: selama flag mati, kelima izin Tahap 6 bertanda **"Fitur belum menyala"** dan keterangan menyebut permukaan fitur yang benar; `template_followup.manage` bertanda **"Belum tersedia"** (bukan "Fitur belum menyala").
2. Berikan izin eksplisit seperti bagian 5 pada pengguna uji; **jangan** menyalakan flag sebelum syarat di [`README`](README.md) (bagian "Menyalakan") dan D-50 butir (2) (untuk `follow_up`) terpenuhi.
3. Setelah flag dinyalakan **oleh pemilik/operator**, penanda untuk fitur itu hilang; periksa bahwa pengguna tanpa izin mendapat 403/404 sesuai bagian 2 dan bahwa pengguna berizin dapat bekerja. **Belum dapat diuji** sampai staging dan flag dinyalakan; hasilnya dicatat pemilik/operator, bukan developer.
