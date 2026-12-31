# Panduan follow-up otomatis FU-1/FU-2 di aplikasi (Tahap 6, PR B2) — untuk pengelola dan admin

> **Status jujur (28 Des 2026):** tampilan dan perilaku follow-up ini **Terbukti simulasi (Meta tiruan); belum terbukti nyata** — diuji dengan PostgreSQL nyata, browser Chromium nyata, Meta tiruan, dan simulasi waktu; hasilnya ada di [`../reports/tahap-6.md`](../reports/tahap-6.md) (diisi orkestrator, bukan di panduan ini), **bukan** bukti Meta nyata. **Belum terbukti nyata:** tidak ada follow-up yang pernah dikirim ke Meta sungguhan, tampilan belum dinilai pada pembaca layar dan staging nyata, dan payload tombol template dari Meta belum diverifikasi pada akun nyata ([ADR-0048](../adr/0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md), [ADR-0046](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md), [ADR-0047](../adr/0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md)).
> **Seluruh fitur berada di balik flag `follow_up`, yang MATI secara bawaan.** Selama mati, menu tetap "Belum tersedia", panel percakapan menampilkan **"Follow-up otomatis — Belum tersedia"**, dan filter follow-up di inbox nonaktif. Menyalakan flag di staging **belum boleh** sebelum syarat **D-50 butir (2)** terpenuhi; di production butuh **keputusan pemilik tertulis**. Hanya pemilik/operator (Super Admin) yang menyalakannya; halaman follow-up **tidak** punya tombol menyalakan flag.
> **Admisi dan Hotline (channel operasional) tidak disentuh:** follow-up tidak pernah dijadwalkan maupun dikirim di channel itu. Kirim **template** manual dibahas di [`panduan-template.md`](panduan-template.md), bukan di sini. Rujukan teknis operator (sudah ada sejak B1): [`follow-up-penjadwal.md`](follow-up-penjadwal.md); bagian "Belum tersedia di UI"-nya **digantikan panduan ini** sejak PR B2.
> **Pembaruan PR R2 (30 Des 2026; [ADR-0051](../adr/0051-keterangan-kill-switch-di-panel-catatan-teks-berlaku-dan-bukti-uji-r2.md)):** panel percakapan kini **menuliskan keadaan kill switch** yang terbaca saat panel dimuat dan lencana "Siap" tidak pernah tampil tanpa keterangan itu (§5), dan kartu tim yang sudah diaktifkan menulis kalimat bahwa **teks baru langsung berlaku** di dekat tombol simpan (§2 butir 5). Status: **Terbukti simulasi (Meta tiruan; Chromium otomatis); belum terbukti nyata; belum dinilai di pembaca layar; menunggu verifikasi auditor.** Flag `follow_up` tetap MATI.

## 0. Di mana menemukannya, dan izin yang dibutuhkan

| Tempat | Isi | Syarat tampil |
|---|---|---|
| Menu **Follow-up otomatis** (`/follow-up`) | Tiga bagian: **Pengaturan umum** (jam kirim, waktu FU-1, kata opt-out); **Nilai tetap dan ASUMSI** (dengan ringkasan "Keputusan yang berlaku"); **Tim dan teks** (kartu per tim: teks FU-1/FU-2 berversi, aktifkan/nonaktifkan) | Flag `follow_up` menyala **dan** Anda punya izin `followup.manage`. Flag **mati**: menu tampil sebagai entri "Template & Follow-up — Belum tersedia". Flag menyala tetapi Anda **tanpa** `followup.manage`: **tidak ada entri menu** (entri "Belum tersedia" sengaja tidak ditampilkan karena sesat; bila Anda punya `followup.control`, pakai panel di percakapan) |
| **Panel Follow-up otomatis** di detail percakapan (inbox; judulnya membawa lencana **Belum terbukti nyata**) | Keterangan **kill switch** di atas jadwal (menyala, tidak ada yang menyala, atau tidak dapat diperiksa; §5), penanda **Opt-out** dan **Dijeda**, jadwal FU-1/FU-2 dan statusnya, tim pemegang dan kesiapannya, riwayat jadwal (dilipat), penjelasan opt-out dan jeda (dilipat); tombol jeda dan opt-out | Flag menyala. Tombol hanya tampil bila Anda punya izin `followup.control` pada percakapan itu. Panel menampilkan keterangan kecil **"Dimuat pukul …"** (jam organisasi) yang menunjukkan kapan data terakhir dimuat |
| Filter inbox **Follow-up terjadwal** dan **Opt-out follow-up** | Daftar percakapan yang punya jadwal aktif / yang ber-opt-out | Flag menyala. Bila flag **mati** kedua opsi nonaktif dan bertanda "Belum tersedia"; sebelum status fitur selesai dimuat opsinya juga nonaktif tetapi **tanpa** tulisan itu. Bila flag dimatikan saat sebuah filter sedang dipilih, filter itu dilepas otomatis |

- **`followup.manage`** (global): pengaturan, teks per tim, aktivasi tim. **`followup.control`** (per channel, mengikuti akses percakapan): jeda dan opt-out per chat. **Peran bawaan tidak punya keduanya**; Super Admin memberikannya eksplisit per peran/pengguna. Selama flag mati, halaman peran menandai keduanya **"Fitur belum menyala"** (hanya penanda; izin tetap dapat diberikan).
- Panel adalah **cermin keadaan server**. Menyembunyikan tombol bukan penjaga: server memeriksa izin dan akses pada setiap aksi, dan menolak bila izin sudah dicabut. Status dimuat saat percakapan dibuka dan **dimuat ulang otomatis saat detail percakapan berubah** (alih tim, status AI berubah, pesan baru), serta lewat tombol **Muat ulang**; panel tidak melakukan polling sendiri, jadi perubahan lain (mis. jadwal yang jatuh tempo, atau kill switch yang baru dinyalakan atau dilepas) baru terlihat setelah salah satu pemuatan itu. **Sejak PR R2 panel menuliskan keadaan kill switch yang terbaca saat dimuat (§5)**, tetap tanpa polling: keterangan itu hanya sesegar pemuatan terakhir. Lihat keterangan "Dimuat pukul …" untuk umur datanya.

## 1. Apa itu FU-1 dan FU-2, dan kapan muncul

Setelah **AI** membalas pelanggan, bila pelanggan kemudian **diam**, TE One dapat mengirim **paling banyak dua pesan teks tetap** (isinya buatan pemilik per tim, bukan karangan AI):

| Aturan | Nilai | Keputusan |
|---|---|---|
| **FU-1** | T + **2 jam** (T = waktu pesan pelanggan terakhir yang sudah dibalas AI); dapat diatur | D-58 |
| **FU-2** | T + **23 jam**, supaya masih di dalam jendela layanan 24 jam; batas kirim paling lambat T + 24 jam − 30 menit | D-06 |
| **Jam kirim** | **08.00–21.30 WIB** (Asia/Jakarta), setiap hari; dapat diatur. Penjadwalan memakai margin 5 menit sebelum 21.30 (**ASUMSI**) | D-59 |
| **FU-1 di luar jam kirim** | **Ditunda ke jam buka berikutnya** (08.00), tidak dimajukan dan tidak langsung dibatalkan | **D-64** (27 Des 2026) |
| **Jarak FU-1 → FU-2** | Minimal **3 jam**; bila lebih dekat, **FU-1 dilewati** dan FU-2 tetap | D-07 |
| **Hanya di dalam jendela 24 jam** | Bila jendela sudah/akan tertutup, follow-up **dilewati** (tidak diganti template) | Di luar lingkup (prompt §3). Skenario hingga 72 jam: **ASUMSI (D-08, masih terbuka): tidak aktif saat go-live** |
| **Hanya sesudah balasan AI** | Balasan **admin** (dari inbox maupun WhatsApp Business App) **tidak** memulai follow-up. Admin yang membalas juga mematikan AI (D-05), dan AI Off membatalkan jadwal yang ada | **D-63** (27 Des 2026) untuk "hanya sesudah balasan AI"; "AI Off ⇒ batal" = prompt §7, ditegaskan **D-65** |
| **Paling banyak dua, tanpa pengulangan** | Dua per periode diam; periode diam baru lahir dari balasan AI berikutnya | prompt §6 |

Contoh perhitungan pada pengaturan bawaan (**contoh perhitungan, bukan hasil kirim nyata**; tabel lengkap 32 kasus: [`tabel-contoh-aturan-waktu.md`](tabel-contoh-aturan-waktu.md)):

| Pelanggan terakhir yang dibalas AI | FU-1 | FU-2 | Penjelasan |
|---|---|---|---|
| Senin 09.00 | Senin 11.00 | Selasa 08.00 | Keduanya jatuh di jam kirim |
| Senin 20.00 | **Selasa 08.00** | Selasa 19.00 | 22.00 di luar jam kirim, jadi FU-1 **ditunda** ke jam buka (D-64) |
| Senin 23.30 | Selasa 08.00 | **Selasa 21.25** | FU-2 seharusnya 22.30 (di luar jam kirim), jadi digeser **mundur** ke slot terakhir |

Percakapan mendapat follow-up **hanya bila** semuanya berikut terpenuhi: tim yang sedang memegang percakapan sudah **diaktifkan** dan kedua teksnya sah (D-60); AI percakapan **Aktif**; percakapan tidak "perlu ditinjau", tidak dijeda, tidak opt-out; channel bukan operasional dan koneksinya terverifikasi; di non-production penerima ada di daftar penerima uji; waktu pesan pelanggan terbukti. **Tanpa backfill:** menyalakan flag tidak menjadwalkan apa pun untuk percakapan lama.

## 2. Mengisi dan mengaktifkan teks per tim, dan mengubah pengaturan

Dilakukan oleh pemegang **`followup.manage`** di menu **Follow-up otomatis** (bagian **Tim dan teks** dan **Pengaturan umum**).

**Teks FU-1 dan FU-2 per tim (D-60)**
1. Buka kartu tim yang akan dipakai (lencana **Siap**/**Belum siap** dan **Follow-up diaktifkan**/**Follow-up belum diaktifkan** menunjukkan keadaannya; tim yang dinonaktifkan di menu **Tim** bertanda **Tim nonaktif** dan teksnya tidak dapat disimpan). Penentu follow-up adalah **tim yang sedang memegang percakapan** (termasuk setelah pengalihan), bukan nomor channel. Sistem **tidak dapat memeriksa** apakah tim itu memang Tim Admisi atau Tim Kemitraan; itu kebijakan Anda.
2. Isi **Teks FU-1** dan **Teks FU-2** lalu pilih **Simpan sebagai versi baru** (tombol aktif hanya bila teks berubah). Setiap simpan = **versi baru**; versi lama tidak pernah berubah atau terhapus (riwayat dapat dibuka; riwayat yang sedang terbuka ikut diperbarui setelah Anda menyimpan). Tidak ada teks contoh bawaan: **teks yang belum diisi membuat tim tidak dapat diaktifkan** ("Teks belum diisi — follow-up tim ini tidak dapat diaktifkan").
3. Setelah **kedua** teks ada dan sah, pilih **Aktifkan follow-up tim**. Selama belum memenuhi syarat, tombol ini nonaktif dan di bawahnya tertulis "Belum dapat diaktifkan: …" beserta alasannya. Mengaktifkan tidak menjadwalkan apa pun untuk percakapan lama; hanya balasan AI berikutnya yang membuat jadwal baru.
4. **Nonaktifkan follow-up tim** meminta konfirmasi (**Ya, nonaktifkan**) dan **membatalkan semua jadwal aktif tim itu**; jadwal yang batal tidak dihidupkan lagi.
5. Perubahan teks berlaku untuk langkah yang **belum dikirim** (dipakai teks aktif saat kirim). Teks diperiksa **dua kali**: saat disimpan dan lagi saat akan dikirim. **Pada tim yang follow-up-nya sudah diaktifkan dan tim itu aktif**, kartu tim menulis kalimat ini tepat di atas tombol **Simpan sebagai versi baru**, untuk FU-1 dan untuk FU-2: "Follow-up tim ini sudah diaktifkan: teks FU-n yang Anda simpan LANGSUNG berlaku untuk langkah FU-n tim ini yang belum dikirim, termasuk yang sudah dijadwalkan sebelumnya. Pastikan teksnya sudah final sebelum disimpan." (P115-4). Artinya: langkah yang sudah dijadwalkan tetapi belum tiba gilirannya memakai **teks terbaru** saat gilirannya tiba (FU-2 dibaca pada gilirannya sendiri); langkah yang sudah mulai dikirim dan pesan yang sudah terkirim **tidak berubah**. Tidak ada draf, pratinjau, atau konfirmasi tambahan: ketik dan periksa teksnya **sebelum** menekan simpan. Kalimat mengikuti daftar tim yang **terakhir dimuat** (bila rekan baru mengaktifkan tim, muat ulang halaman supaya kalimatnya muncul); tim yang **belum diaktifkan** atau **nonaktif** tidak mendapat kalimat itu.

**Aturan isi teks (prompt Tahap 6 §6, yang mengacu D-15; D-15 sendiri hanya soal janji waktu pada pesan eskalasi).** Teks maksimum **400 karakter** dan **ditolak** bila memuat (pesan galat menyebut kategorinya, tidak mengutip isi): penanda isian `{…}` `[…]` `<…>`; alamat email; tautan; nomor telepon atau nomor identitas; **harga/nominal**; **promo atau klaim gratis**; **skema pembayaran** (DP, cicilan, angsuran); **kelangkaan atau batas waktu** ("tinggal 3 kursi", "hari terakhir", "deadline"); **tanggal atau jadwal** (termasuk nama hari dan tanggal pendek seperti "20/1"); **janji waktu** ("dalam 1 jam", "besok", "segera"); penanda atau istilah internal. Tulis kalimat umum yang tidak menyebut angka, tanggal, tautan, atau waktu. **Batas jujur:** pemeriksa ini heuristik. Teks yang lolos **bukan jaminan** bebas harga atau janji; ia **tidak memeriksa** pernyataan status pendaftaran ("masih dibuka", "silakan daftar") atau persyaratan, sinonim di luar pola, penyamaran sengaja, dan bahasa selain Indonesia. **Jangan menuliskan status pendaftaran atau persyaratan**, dan tinjau teks secara berkala karena teks statis bisa basi ([ADR-0047 §5](../adr/0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md)).

**Pengaturan umum (bagian di halaman yang sama; tombol Simpan pengaturan)**

| Yang diatur | Batas yang diterima server | Bawaan | Catatan |
|---|---|---|---|
| Jam kirim (kolom "Jam mulai kirim" dan "Jam berakhir kirim", format HH.MM) | mulai 00.00–23.59; selesai 00.01–24.00; mulai < selesai; selesai dikurangi 5 menit harus tetap sesudah mulai | 08.00–21.30 (D-59) | **Waktu FU-1 dan margin** berlaku untuk jadwal **BARU**. **Jam kirim diperiksa ulang tepat sebelum kirim dengan pengaturan terbaru**, jadi perubahan jam kirim **juga memengaruhi langkah yang sudah terjadwal**: bila dipersempit atau digeser, langkah yang jatuh di luar jam baru **dilewati** (`di_luar_jam_kirim`) dan tidak dihidupkan lagi |
| Waktu FU-1 (menit setelah pesan pelanggan) | 15–1320 menit | 120 menit (D-58) | Berlaku untuk jadwal **baru** (jadwal yang sudah dibuat tidak dihitung ulang). Ada tombol "Kembalikan … ke bawaan" per kolom |
| Kata opt-out | 1–30 frasa; tiap frasa 2–40 karakter; unik; huruf, angka, spasi | 11 frasa (§4) | Disimpan huruf kecil tanpa tanda baca; frasa bawaan bertanda "bawaan" dan **menghapusnya meminta konfirmasi** (lihat di bawah tabel); **Tambah frasa**, **Hapus**, **Pulihkan frasa bawaan (N)**, dan **Kembalikan daftar frasa ke bawaan** |
| Zona waktu | **tidak diatur di sini** | Asia/Jakarta | Mengikuti **Pengaturan Organisasi** (Super Admin); halaman hanya menampilkannya |

Simpan hanya mengirim field yang berubah, **bersama penanda versi pengaturan yang Anda lihat saat halaman dibuka**; bila server menolak, pesan galatnya ditampilkan apa adanya.

**Dua orang menyimpan pengaturan bersamaan (P115-1; [ADR-0050](../adr/0050-konkurensi-simpan-pengaturan-follow-up-token-versi-dan-konfirmasi-hapus-frasa-bawaan.md)).** Pengaturan umum **tidak lagi "yang terakhir menang"**. Bila orang lain sudah menyimpan perubahan sejak halaman Anda dibuka, penyimpanan Anda **ditolak** dan **tidak ada yang berubah**: muncul pesan bahwa pengaturan sudah diubah pengguna lain, beserta tombol **Muat ulang pengaturan**. Yang perlu Anda lakukan:
1. Tekan **Muat ulang pengaturan**. Form dibangun ulang dari nilai yang **sekarang** tersimpan di server, sehingga perubahan orang lain (mis. frasa berhenti yang baru ditambahkan) terlihat.
2. **Perubahan Anda yang belum tersimpan dibuang** (tidak ada penggabungan otomatis), tetapi **tidak tanpa jejak**: sebelum Anda menekan muat ulang, ketikan Anda masih ada di layar dan peringatan mencantumkan ringkasannya; sesudah muat ulang, catatan di atas form menyebut perubahan yang dibuang. Ulangi perubahan Anda bila masih diperlukan, lalu **Simpan pengaturan**.
3. Pesan penolakan **tidak menyebut siapa** yang mengubah; tanyakan ke rekan pengelola bila perlu.

Batasnya: penolakan ini hanya untuk **pengaturan umum** (jam kirim, waktu FU-1, kata opt-out). **Teks per tim** tetap berversi dan tidak ada versi yang hilang, tetapi tidak ada peringatan bentrok; **aktifkan/nonaktifkan tim** memakai nilai yang Anda tekan, jadi dua orang yang menekan berlawanan, yang terakhir berlaku. Penanda versi dihitung dari **isi** pengaturan (bukan waktu): bila pengaturan kembali ke isi yang sama persis dengan yang Anda lihat, penyimpanan Anda tetap diterima.

Penolakan ini **konservatif**: ia berlaku untuk perubahan **apa pun** pada keempat nilai (jam mulai kirim, jam berakhir kirim, waktu FU-1, dan daftar frasa), bukan hanya bila frasa yang sama diubah. Jadi bila rekan Anda baru mengubah jam kirim, penyimpanan Anda yang hanya menambah satu frasa pun **ditolak**: muat ulang, lalu ketik ulang perubahan Anda. Ini **mengubah perilaku lama** (dulu perubahan pada bagian yang berbeda saling menggabung); sekarang tidak ada penggabungan otomatis lewat halaman.

**Menghapus frasa bawaan meminta konfirmasi (P115-2; ADR-0050).** Frasa yang bertanda **bawaan** (daftar §4: "stop", "berhenti", "jangan kirim lagi", dan delapan frasa D-66) boleh dihapus (D-61: daftar dapat diubah), tetapi:
- Menekan **Hapus** pada frasa bawaan memunculkan konfirmasi di tempat yang menjelaskan akibatnya: **pelanggan yang menulis frasa itu tidak lagi tercatat berhenti secara otomatis dan tetap dapat menerima follow-up**, dan tombol template bertuliskan frasa itu juga tidak dikenali sebagai opt-out (teks tombol dicocokkan dengan daftar yang sama; D-67). Pilih **Ya, hapus frasa bawaan** untuk melanjutkan atau **Batal** untuk membiarkannya. Frasa **tambahan buatan Anda** dihapus tanpa konfirmasi.
- Server **juga** meminta konfirmasi (bukan hanya halaman): penyimpanan yang menghapus frasa bawaan tanpa konfirmasi ditolak dengan pesan yang menyebut frasanya. Penghapusan yang dikonfirmasi **tercatat di audit** (daftar frasa bawaan yang dihapus). Frasa bawaan yang **sudah** dihapus dan dikonfirmasi sebelumnya tidak ditanyakan lagi pada penyimpanan berikutnya.
- Selama ada frasa bawaan yang tidak ada di daftar yang sedang Anda edit (juga yang sudah dihapus dan disimpan sebelumnya), halaman menampilkan **catatan tetap** yang menyebut frasanya beserta akibatnya, dan tombol **Pulihkan frasa bawaan (N)** menyisipkannya kembali ke draf **pada posisi semula di daftar tersimpan** (bukan di akhir daftar), sehingga menghapus lalu memulihkan sebelum menyimpan tidak mengubah apa pun (N = jumlahnya). Frasa bawaan yang sudah tidak ada di daftar tersimpan ditempatkan menurut urutan daftar bawaan. Pemulihan baru tersimpan setelah **Simpan pengaturan** (bila hasilnya sama dengan daftar tersimpan, tidak ada yang berubah dan tombol Simpan tetap nonaktif). **Kembalikan daftar frasa ke bawaan** mengembalikan seluruh daftar ke 11 frasa bawaan dan **membuang frasa tambahan Anda**.
- **Catatan operator:** selama sebuah frasa bawaan tidak ada di daftar tersimpan, pelanggan yang menulisnya **tidak tercatat opt-out otomatis** dan dapat menerima FU-1 dan FU-2. Hal yang sama berlaku untuk **tombol template**: teks tombol dicocokkan dengan daftar frasa yang **sama**, jadi tombol bertuliskan frasa yang dihapus **tidak dikenali** sebagai opt-out (D-67 hanya berlaku bila teks tombol masih ada di daftar) sampai frasanya dipulihkan atau Anda menandai opt-out manual. **Memulihkan frasa tidak mencatat opt-out saat itu dan tidak menghentikan jadwal yang sudah ada.** Pesan pelanggan yang masuk **sesudah** pemulihan dibaca dengan daftar yang baru; pesan lama (sampai 200 pesan terbaru, sejak pencabutan opt-out terakhir bila ada) baru dipindai **ketika jadwal berikutnya dibuat**, dan bila ada yang cocok, opt-out dicatat saat itu dan jadwal baru tidak dibuat. Untuk pelanggan yang **harus berhenti segera**, tandai **opt-out manual** dari panel percakapan (§4) tanpa menunggu.

**Nilai tetap dan ASUMSI (hanya tampil, tidak dapat diubah dari halaman):** margin **5 menit** sebelum jam kirim berakhir dan toleransi keterlambatan **60 menit** tampil dengan penanda **ASUMSI** karena belum diputuskan pemilik (diubah lewat kode).

## 3. Arti status dan alasan batal/dilewati

Panel menampilkan tiap langkah sebagai kalimat, mis. "FU-1 terjadwal 27 Des 2026, 12.00 WIB", "FU-1 dilewati: Jarak ke FU-2 kurang dari 3 jam", "FU-1 dibatalkan: Pelanggan membalas". Jam selalu dalam zona organisasi (WIB bawaan), dihitung server.

**Status langkah**

| Status | Arti | Pesan terkirim? |
|---|---|---|
| **Terjadwal** | Menunggu jatuh tempo | Belum |
| **Sedang diproses** | Sudah diambil satu worker; sedang diperiksa ulang tepat sebelum kirim | Belum |
| **Dikirim** | Pesan dicatat dan sedang diserahkan ke Meta; keadaan sementara | Sedang |
| **Selesai** | Meta **menerima** pesan. **Bukan** jaminan sampai atau dibaca | Ya |
| **Dilewati** | Aturan tidak terpenuhi untuk **langkah ini saja** (alasan di bawah); langkah lain tetap dinilai pada waktunya | Tidak |
| **Dibatalkan** | Satu peristiwa membatalkan **seluruh** periode diam (alasan di bawah); jadwal batal **tidak pernah dihidupkan lagi** | Tidak |
| **Gagal** | Ditolak atau gagal pasti; **tidak ada pengiriman ulang**; FU-2 dilewati; percakapan ditandai **"perlu ditinjau"** | Tidak |
| **BELUM PASTI** | Hasil tidak diketahui (timeout, jaringan, galat server): mungkin sudah terkirim, mungkin belum; **tidak ada pengiriman ulang**; FU-2 dilewati; percakapan ditandai "perlu ditinjau" | Tidak diketahui |

**Status jadwal** (lencana di panel): **Menunggu jadwal** (jadwal aktif: masih ada langkah menunggu atau berjalan) · **Selesai** (tidak ada langkah aktif lagi, termasuk semua dilewati) · **Dibatalkan**. Paling banyak **satu jadwal aktif** per percakapan; yang lama tersimpan sebagai riwayat (panel menampilkan paling banyak 5).

**Untuk `Gagal` dan `Belum pasti`: jangan kirim ulang manual tanpa memeriksa.** Buka percakapan, lihat status pesan "Follow-up otomatis" (hasil yang tidak pasti direkonsiliasi sistem dan statusnya dapat berubah), baru putuskan. Pesan manual dari admin **mematikan AI** pada percakapan itu (D-05) dan membatalkan jadwal yang ada. Tandai sudah ditinjau setelah selesai. Panel **tidak menampilkan teks galat dari Meta**; ia hanya menyebut bahwa hasilnya gagal atau tidak pasti ("Hasil tidak pasti (jangan dikirim ulang; periksa di Meta)").

**Alasan BATAL (seluruh periode diam dibatalkan)**

| Label di panel | Kapan |
|---|---|
| Pelanggan membalas | Pelanggan mengirim pesan **apa pun** (teks, gambar, reaksi, stiker, atau pesan yang terlambat tiba) |
| Admin membalas | Admin membalas dari inbox (teks, media, template) |
| Balasan dari HP | Ada pesan keluar dari WhatsApp Business App (D-05) |
| AI dimatikan | AI Off dengan alasan apa pun, **termasuk eskalasi** |
| Status AI berubah | AI diaktifkan kembali; jadwal lama tidak dihidupkan |
| Opt-out follow-up (pelanggan atau admin) | Opt-out dari pelanggan (terdeteksi otomatis) **atau** ditandai manual oleh admin (§4); sumbernya terlihat pada penanda Opt-out di panel |
| Follow-up dijeda untuk chat ini | Admin menjeda chat ini (§4) |
| Kill switch menyala | Kill switch global, channel, fitur `follow_up`, atau chat — menyala sekarang **atau pernah menyala sesudah jadwal dibuat** walau sudah dilepas; tidak pernah menyala kembali sendiri |
| Pemeriksaan kill switch gagal (dihentikan demi keamanan) | Saat jadwal diperiksa, tabel kill switch **gagal dibaca** (galat), sehingga sistem berhenti demi keamanan. **Bukan** kill switch yang menyala: jangan mencarinya di halaman Kill Switch; periksa kesehatan basis data dan log server |
| Fitur follow-up dimatikan | Flag `follow_up` dimatikan |
| Percakapan dialihkan ke tim lain | Tim pemegang berubah (alih, penugasan ke tim lain, routing eskalasi) |
| Follow-up tim dinonaktifkan | Tim dinonaktifkan oleh pengelola |
| Percakapan ditandai perlu ditinjau | Percakapan menunggu tindakan admin (ASUMSI prompt §7) |
| Digantikan jadwal yang lebih baru | Ada pemicu yang lebih baru |

**Alasan DILEWATI (hanya langkah ini)**

| Label di panel | Kapan |
|---|---|
| Jarak ke FU-2 kurang dari 3 jam | FU-1 terlalu dekat dengan FU-2 (D-07) |
| Slot kirim sudah lewat | Saat jadwal dibuat waktunya sudah lewat |
| Tidak ada slot kirim yang sah | Pengaturan jam kirim tidak menyisakan slot sah, atau zona waktu tidak dikenal |
| Jendela layanan 24 jam tertutup | Jendela sudah/akan tertutup; **tidak diganti template** |
| Di luar jam kirim | Saat jatuh tempo, jam di luar jam kirim yang berlaku |
| Diproses terlalu lambat dari jadwal | Diproses lebih dari 60 menit sesudah jatuh tempo (ASUMSI) |
| Teks follow-up tim belum diisi | Tim tidak punya teks aktif untuk langkah ini |
| Teks follow-up tidak lolos validasi | Teks aktif gagal pemeriksaan isi saat akan dikirim |
| Tim tidak mengaktifkan follow-up | Hasil penjadwalan (tidak ada jadwal); tidak tersimpan sebagai alasan langkah |
| Channel operasional | Admisi/Hotline tidak disentuh |
| Penerima di luar daftar uji | Non-production: penerima di luar daftar penerima uji |
| Koneksi WhatsApp belum siap | Koneksi atau token belum ada, pemetaan belum terverifikasi, atau channel diarsipkan |
| Kontak tanpa nomor WhatsApp | Kontak tidak punya identitas WhatsApp |
| Batas pengiriman otomatis tercapai | Batas pesan otomatis per percakapan per jam (D-29) tercapai; tanpa eskalasi, AI tetap Aktif |
| Langkah sebelumnya gagal atau tidak pasti | FU-1 gagal atau belum pasti ⇒ FU-2 tidak dikirim |
| Status fitur follow-up tidak terbaca | Tepat sebelum kirim, status flag gagal dibaca; pesan **tidak dikirim** (galat baca bukan flag mati) |

Alasan di luar daftar ini ditampilkan sebagai **"Alasan lain"**. Untuk **AI dimatikan** dan **Kill switch menyala** panel menambahkan keterangan aman dalam kurung (mis. "AI dimatikan (eskalasi)", "Kill switch menyala (channel)"); id channel atau chat tidak ditampilkan. Kasus gagal-aman di atas memakai label tersendiri tanpa kata "menyala". Keterangan kill switch pada **blok di atas jadwal** (§5) dibaca saat panel dimuat; alasan batal "Kill switch menyala" di atas baru muncul **sesudah pekerja membatalkan jadwal** (sekitar satu menit, lebih lama bila pekerja mati), dan "Pemeriksaan kill switch gagal" (pembacaan penjadwal/pekerja) berbeda dari "Kill switch: tidak dapat diperiksa" di blok panel (pembacaan saat tampilan); keduanya **bukan** kill switch yang menyala.

## 4. Opt-out dan jeda per chat

| | **Jeda follow-up chat ini** | **Opt-out (tandai berhenti)** |
|---|---|---|
| Artinya | Admin menghentikan follow-up chat ini sementara | Pelanggan menolak follow-up (atau admin menandainya atas nama pelanggan) |
| Efek | Jadwal aktif dibatal (`jeda_chat`); tidak ada jadwal baru selama dijeda | Jadwal aktif dibatal (`opt_out`); tidak ada follow-up lagi di channel itu sampai **dicabut** |
| Mengubah AI? | Tidak | Tidak (untuk pesan **yang diketik**; pengecualian tombol di bawah) |
| Pesan ke pelanggan | Tidak ada | **Tidak ada pesan konfirmasi** (D-61) |
| Siapa | `followup.control` pada chat itu | Deteksi otomatis, atau `followup.control` untuk tanda manual dan pencabutan |
| Dicabut | **Lanjutkan follow-up**: hanya mengizinkan jadwal **baru**; jadwal lama tetap batal | **Cabut opt-out** (meminta konfirmasi, teraudit): jadwal lama tidak hidup lagi; jadwal baru hanya lahir dari balasan AI berikutnya |

- Jeda **bukan** kill switch chat: ia khusus follow-up, tidak mengubah status AI, dan dapat dicabut pemegang izin jeda. Kill switch chat tetap mekanisme keselamatan terpisah (§5).
- **Deteksi otomatis (D-61, D-66)** — pelanggan harus menulis **seluruh pesannya** sebagai salah satu frasa berikut (huruf besar/kecil dan tanda baca tidak membedakan), boleh diapit paling banyak 3 kata sopan seperti "ya", "kak", "tolong", "ok": **"stop"**, **"berhenti"**, **"jangan kirim lagi"** (D-61); serta delapan frasa **D-66**: **"stop kirim pesan"**, **"jangan hubungi saya lagi"**, **"jangan chat saya lagi"**, **"berhenti menghubungi saya"**, **"jgn kirim lagi"**, **"unsubscribe"**, **"stop promosi"**, **"berhenti kirim wa"**. Kalimat yang kebetulan memuat kata itu ("bus stop", "kapan berhenti kerja", "stop promosinya mahal") **bukan** opt-out. **Catatan bentuk D-66:** daftar bawaan di kode ditulis dalam **bentuk inti**; pada teks keputusan butir (3) dan (4) berbunyi "jangan chat saya lagi ya" dan "tolong berhenti menghubungi saya", dan "ya"/"tolong" dicakup sebagai **kata pengisi**, jadi pesan berbunyi persis seperti di keputusan tetap terdeteksi.
- **Menambah frasa:** Menu Follow-up otomatis → Pengaturan umum → Kata opt-out → ketik di "Tambah frasa opt-out" → **Tambah frasa** → **Simpan pengaturan** (aturan di §2; bila orang lain sudah menyimpan lebih dulu, simpan Anda ditolak dan Anda memuat ulang dulu; **menghapus frasa bawaan meminta konfirmasi**, §2). Pencocokan: **seluruh pesan** pelanggan harus berupa **satu frasa**, boleh diapit **paling banyak 3 kata pengisi sopan** (mis. "tolong", "ya", "kak"); huruf besar/kecil dan tanda baca tidak membedakan. **Tidak terdeteksi:** variasi ejaan ("setop"), kalimat panjang atau berbelit, dan bahasa lain; untuk pelanggan seperti itu pakai **"Tandai berhenti (opt-out)"** manual dari panel di inbox.
- **Tombol "Berhenti" pada template (D-67, 28 Des 2026).** Pelanggan yang menekan tombol balasan cepat berisi permintaan berhenti: (1) **opt-out dicatat** dan jadwal follow-up batal; (2) percakapan **tetap diteruskan ke admin lewat D-51** — eskalasi alasan `lampiran`, **AI Off pada percakapan itu**, dan **satu pesan pengantar**. Pesan pengantar itu berasal dari D-51, **bukan** konfirmasi opt-out; tidak ada pesan tambahan. Ini **pengecualian D-61** khusus tombol; permintaan berhenti yang **diketik** tetap tidak mematikan AI. Admin: percakapan yang masuk lewat jalur ini memang menunggu Anda, bukan kesalahan. Teks tombol dibaca dari tulisan di tombol, bukan kode internalnya, dan dicocokkan dengan **daftar frasa yang sama** dengan pengaturan umum (§2): tombol bertuliskan di luar daftar frasa (mis. "Hentikan promosi"), atau bertuliskan frasa bawaan yang sudah **dihapus** dari daftar, **bukan** opt-out otomatis (untuk follow-up diperlakukan sebagai balasan biasa tanpa catatan opt-out) — tambahkan atau pulihkan frasanya di pengaturan, atau tandai manual. Pencatatan opt-out dari D-67 di atas berlaku untuk tombol yang teksnya masih ada di daftar. **Bentuk payload tombol dari Meta belum diverifikasi pada akun nyata** ([ADR-0047 §3b](../adr/0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md)).
- **Batas jujur deteksi:** kalimat berbelit ("saya sudah tidak ingin dihubungi lagi"), pengisi lebih dari 3 kata, ejaan lain ("setop", "stop stop"), bahasa lain, dan keterangan gambar **tidak terdeteksi**. Pelanggan seperti itu dapat menerima FU-1 dan FU-2 dan **berulang pada setiap balasan AI berikutnya** sampai admin menandai opt-out manual (panel → **Tandai berhenti (opt-out)**, dengan konfirmasi) atau frasanya ditambahkan. Tidak ada tanda otomatis untuk admin.
- **Opt-out hanya dicatat bila flag menyala.** Permintaan berhenti yang datang sebelum flag menyala dipindai (sampai 200 pesan terbaru) saat jadwal akan dibuat. Setelah opt-out **dicabut**, hanya pesan yang diterima **sesudah** pencabutan yang dipindai ulang: "stop" lama tidak mengembalikan opt-out, "stop" baru tetap mencatatnya.
- Filter inbox **Opt-out follow-up** menampilkan semua percakapan ber-opt-out (pelanggan maupun admin); sumbernya terlihat di panel percakapan.

## 5. Catatan operator (D-65, WAJIB dibaca sebelum mematikan balasan AI)

> **Menghentikan follow-up secara menyeluruh = kill switch `follow_up` atau kill switch global** (menu **Kill switch & flag**). **Mematikan flag `ai_answers` atau menyalakan kill switch fitur `ai_reply` TIDAK membatalkan follow-up yang sudah terjadwal** (**D-65**, 27 Des 2026). Akibatnya: jadwal yang sudah ada tetap mengirim FU-1/FU-2 (sampai sekitar T + 23 jam) dan **pelanggan yang membalas follow-up saat balasan AI mati tidak dijawab AI — admin harus menjawabnya.**

Yang harus dilakukan:
1. **Sebelum** mematikan balasan AI (flag `ai_answers`, menonaktifkan agent, mencabut penempatan agent, atau kill switch `ai_reply`), putuskan apakah follow-up juga harus berhenti. Bila ya, **nyalakan kill switch `follow_up` (atau global) lebih dulu**.
2. Bila follow-up sengaja dibiarkan jalan, pastikan admin memantau inbox: pelanggan yang membalas follow-up akan menunggu jawaban manusia. Pesan pelanggan membatalkan jadwal, tetapi tidak ada AI yang menjawabnya.
3. Kill switch **tidak pernah menyala kembali sendiri**, dan jadwal yang terkena **tidak dihidupkan lagi** walau kill switch dilepas; jadwal baru hanya lahir dari balasan AI berikutnya.

**Keterangan kill switch di panel percakapan (P115-3; [ADR-0051](../adr/0051-keterangan-kill-switch-di-panel-catatan-teks-berlaku-dan-bukti-uji-r2.md)).** Di atas jadwal, panel menulis keadaan kill switch untuk **chat itu** yang dibaca server **saat panel dimuat**. Empat keadaan, dan lencana "Siap" milik tim tidak pernah tampil tanpa keterangannya:

| Keadaan | Yang tampil di panel (teks persis) | Lencana tim | Artinya dan tindakan operator |
|---|---|---|---|
| **Tidak ada yang menyala** | Baris abu-abu: "Kill switch: tidak ada yang menyala untuk follow-up chat ini saat status dimuat (global, channel, fitur follow-up, chat ini)." | **Siap** | Keempat tingkat terbaca dan tidak ada yang menyala **pada saat dimuat**. Bukan jaminan untuk menit berikutnya |
| **Menyala** | Blok merah (peringatan): "Follow-up chat ini DIHENTIKAN oleh kill switch yang tercantum. Sistem memeriksa kill switch tepat sebelum tiap pengiriman, sehingga follow-up tidak dikirim selama kill switch itu menyala (pengiriman yang sudah melewati pemeriksaan terakhir beberapa detik sebelum kill switch dinyalakan masih dapat selesai), walau jadwal di panel ini masih tertulis menunggu. Sistem dirancang membatalkan jadwal itu pada pemeriksaan berikutnya dan tidak menghidupkannya kembali walau kill switch dilepas (bergantung pada pekerja yang berjalan dan jam server yang sinkron); kill switch hanya dilepas manual oleh pengelola kill switch." disusul daftar tingkat: "Kill switch menyala (global)", "(channel)", "(fitur follow-up)", "(chat ini)" (urut tetap, hanya yang menyala) | **Siap, tetapi ditahan kill switch** | Tidak ada follow-up chat ini yang dikirim selama kill switch menyala. Jadwal bisa tetap tertulis "Menunggu jadwal" sampai pekerja membatalkannya. Pengelola kill switch (menu **Kill switch & flag**) menentukan kapan dilepas; jadwal yang terkena **tidak dihidupkan lagi** (jadwal baru hanya dari balasan AI berikutnya) |
| **Tidak dapat diperiksa** | Blok kuning netral: "Kill switch: tidak dapat diperiksa saat ini, jadi panel belum dapat memastikan apakah follow-up chat ini sedang dihentikan. Coba muat ulang." dengan tombol **Coba lagi** | **Siap, kill switch tidak dapat diperiksa** | **Bukan** kill switch yang menyala dan **bukan** "bersih": pembacaan tabel kill switch saat panel dimuat **gagal**. Tekan **Coba lagi**; bila tetap, periksa kesehatan basis data dan log server (selaras dengan alasan batal "Pemeriksaan kill switch gagal", §3). Jangan mencari kill switch menyala di halaman Kill Switch hanya karena tulisan ini |
| **Muat ulang gagal** (data lama masih tampil) | Galat merah di atas panel (mis. "Koneksi terputus. Status follow-up belum dimuat.") dengan **Coba lagi**; blok kill switch menjadi: "Kill switch: tidak dapat diperiksa karena status gagal dimuat ulang. Keterangan kill switch pada pemuatan sebelumnya tidak dapat dipastikan masih berlaku, jadi panel belum dapat memastikan apakah follow-up chat ini sedang dihentikan." | **Siap, kill switch tidak dapat diperiksa** | Keterangan lama **tidak boleh dianggap masih benar**, ke arah mana pun. Periksa jaringan dan server, lalu **Coba lagi** atau **Muat ulang**; keterangan baru muncul bila muat ulang berhasil |

- **Yang dihitung:** kill switch **global**, **channel** chat itu, fitur **follow-up**, dan **chat** itu. Kill switch fitur **Balasan AI** (`ai_reply`) atau fitur lain **tidak dihitung** dan tidak menghentikan follow-up (D-65, di bawah). Panel hanya menulis nama tingkat: **alasan** yang diketik pengelola dan **id** channel atau chat tidak pernah dikirim ke panel.
- **Batas:** panel **tidak memuat ulang sendiri** (lihat "Dimuat pukul …"); hanya kill switch yang **sedang** menyala yang ditampilkan (yang pernah menyala lalu dilepas hanya terlihat lewat jadwal yang dibatalkan pekerja); tingkat **chat** hanya terlihat di panel (spanduk merah di inbox menampilkan global, fitur, dan channel); pembaca yang masuk lewat pengalihan tim melihat "(channel)" tanpa nama channel. Halaman pengaturan menambah satu kalimat tetap bahwa "Siap" berarti pengaturan tim lengkap, **bukan jaminan terkirim**.
- **Status:** **Terbukti simulasi** (PostgreSQL nyata, Chromium otomatis, tangkapan layar komputer 1280 dan HP 390 dengan data CONTOH); **belum terbukti nyata**; pembaca layar **tidak diuji**; keadaan "tidak dapat diperiksa" diuji lewat penimpaan jawaban di peramban (kegagalan baca di server dijaga tes integrasi). Pemilik/operator memeriksanya di staging pada uji kill switch ([`runbook-uji-nyata.md`](runbook-uji-nyata.md), FUP-9).

Yang berlaku menurut cakupan:

| Tindakan | Cakupan efek pada follow-up |
|---|---|
| Kill switch **global** atau fitur **`follow_up`** | Semua follow-up |
| Kill switch **channel** | Follow-up channel itu |
| Kill switch **chat**, **AI Off** pada percakapan (prompt §7; ditegaskan D-65), **jeda chat**, **opt-out**, **pengalihan tim**, **tandai perlu ditinjau** | Percakapan itu |
| **Nonaktifkan follow-up tim** | Semua jadwal aktif tim itu |
| **Matikan flag `follow_up`** | Semua jadwal aktif dibatalkan pada siklus worker berikutnya (sekitar satu menit); tidak ada pengiriman baru. Bila flag **gagal dibaca** (galat basis data), siklus dilewati tanpa membatalkan dan tanpa mengirim |
| Flag `ai_answers` mati, kill switch `ai_reply` | **Tidak menghentikan follow-up** (**D-65**: teks keputusan hanya menyebut dua hal ini) |
| Agent dinonaktifkan, penempatan agent dicabut | **Tidak menghentikan follow-up** — mengikuti **perilaku kode** ([ADR-0046 §9.1 butir 17](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md)), bukan teks D-65; berubah hanya bila ada keputusan pemilik baru |

Hal lain yang perlu diketahui operator: follow-up diproses worker terpisah (`npm run worker`; mode inline di proses web tidak menjalankannya) dengan ketepatan sekitar ± 1 menit; satu pengiriman yang tepat berada di celah antara pemeriksaan terakhir dan panggilan ke Meta (milidetik sampai beberapa detik) tidak dapat dihentikan; pelanggan yang baru membalas atau menulis "stop" tetapi webhooknya belum menjadi pesan di aplikasi (antrean masuk) bisa tidak terlihat saat kirim ([ADR-0046 §9.1 butir 3 dan 14](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md)).

## 6. Batas jujur dan yang belum teruji nyata

**Belum terbukti nyata (semua).** Tampilan dan perilaku **Terbukti simulasi (Meta tiruan); belum terbukti nyata**; simulasi itu **bukan** bukti Meta nyata. Sebelum flag dinyalakan di staging oleh pemilik/operator:
- **D-50 butir (2)** harus terpenuhi: uji keselamatan nyata (di teks keputusan: U11 ambil alih, U12/U12c kill switch, U13 pesan terlambat, U18 balasan dari HP; prompt Tahap 6 §1 menambah U27 dan U28).
- Uji nyata dengan **nomor uji** (bukan Admisi/Hotline; Kemitraan kandidat D-03): FU-1 terkirim pada jam yang dihitung dan status webhook nyata; pelanggan membalas ⇒ jadwal batal; AI Off ⇒ tidak ada follow-up; kill switch ⇒ tidak ada follow-up dan tidak hidup kembali; balasan dari HP ⇒ batal; zona waktu server nyata; perilaku Meta untuk teks bebas di dalam jendela (termasuk coexistence); hasil tidak pasti ⇒ tidak ada pengiriman ulang. Daftar lengkap: [ADR-0046 §12](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md), [ADR-0047 §12](../adr/0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md).
- **Payload tombol template dari Meta** (`button`, `interactive`) belum diverifikasi pada akun nyata: bila bentuknya berbeda, tombol "Berhenti" gagal dikenali **secara senyap** (tetap hanya membatalkan jadwal). Uji: kirim template bertombol ke nomor uji, tekan tombolnya, periksa bahwa opt-out tercatat dan perilaku D-67 berjalan.
- **Heuristik:** deteksi opt-out sempit (§4) dan pemeriksa isi teks (§2) hanya menolak yang jelas. Pelanggan yang tidak terdeteksi tetap menerima follow-up.
- **ASUMSI yang masih terbuka** (**daftar lengkap dan satu-satunya sumber: [ADR-0046 §9.2](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md)**; ringkasan di bawah tidak menggantikannya): margin akhir jam kirim 5 menit; toleransi keterlambatan 60 menit; sewa klaim 2 menit dan jatah percobaan 3; tafsiran FU-2 (slot sah terakhir ≤ T + 23 jam, termasuk pita sempit sebelum jam buka yang belum ada di tabel contoh); tafsiran D-60 "tim pemegang" (tim pada percakapan, diaktifkan eksplisit); pesan reaksi/stiker/lampiran pelanggan membatalkan jadwal; percakapan "perlu ditinjau" tidak menerima follow-up; hasil kirim gagal/tidak pasti ⇒ FU-2 dilewati; batas pengiriman otomatis D-29 yang menghitung AI + follow-up; tafsiran pencabutan opt-out (hanya pesan sesudah pencabutan yang dipindai ulang). Skenario hingga 72 jam: **ASUMSI D-08 (masih terbuka): tidak aktif saat go-live**. Yang **sudah diputuskan** dan tidak lagi ASUMSI: D-62 (pemisahan flag), D-63, D-64, D-65, D-66, D-67.
- **Penyimpanan serentak dan penghapusan frasa bawaan (P115-1/P115-2; [ADR-0050](../adr/0050-konkurensi-simpan-pengaturan-follow-up-token-versi-dan-konfirmasi-hapus-frasa-bawaan.md); status: Dibuat, belum diuji; naik menjadi Terbukti simulasi hanya bila hasil tes tercatat di laporan Tahap 6; belum terbukti nyata):** penolakan "pengaturan sudah diubah pengguna lain" hanya untuk **pengaturan umum** (bukan teks per tim dan bukan aktivasi tim), berdasarkan **isi** (bukan waktu), dan berlaku untuk perubahan **apa pun** pada keempat nilai tanpa penggabungan otomatis (perilaku penggabungan lama berubah untuk halaman); **muat ulang membuang perubahan Anda yang belum tersimpan** (tidak ada penggabungan); frasa non-bawaan dihapus **tanpa** konfirmasi. Konfirmasi hapus frasa bawaan **tidak menjamin** pembacanya memahami akibatnya dan tidak melarang penghapusan (D-61 mengizinkan daftar diubah; D-66 mewajibkan delapan frasa **dikenali secara bawaan**, bukan melarang menghapusnya); apakah penghapusan perlu dilarang sama sekali adalah kebijakan pemilik. Memulihkan frasa tidak mencatat opt-out saat itu dan tidak menghentikan jadwal yang sudah ada (pemindaian pesan lama baru berjalan saat jadwal berikutnya dibuat), dan tombol template bertuliskan frasa yang dihapus ikut tidak dikenali (lihat catatan operator di §2). **Belum ada penilaian manusia di peramban atau pembaca layar, dan belum ada uji di staging nyata.**
- **Keterangan kill switch dan kalimat "langsung berlaku" (P115-3, P115-4; [ADR-0051](../adr/0051-keterangan-kill-switch-di-panel-catatan-teks-berlaku-dan-bukti-uji-r2.md); Terbukti simulasi; belum terbukti nyata; menunggu verifikasi auditor):** keterangan kill switch adalah potret **saat dimuat** dan hanya yang **sedang** menyala; janji pembatalan pada blok merah bergantung pada pekerja yang berjalan dan jam server yang sinkron (ADR-0046 §9.1 butir 15), sedangkan "tidak ada follow-up yang dikirim selama kill switch menyala" ditegakkan sebelum kirim; kalimat "langsung berlaku" mengikuti daftar tim yang terakhir dimuat dan tidak disertai draf, pratinjau, atau konfirmasi; belum dinilai di pembaca layar.
- Zona bawaan Asia/Jakarta tidak ber-DST; jam kirim yang melintasi peralihan DST pada zona lain tidak didukung penuh.

## 7. Istilah di layar

| Penanda | Arti |
|---|---|
| **Belum terbukti nyata** | Lencana pada judul panel percakapan: tampilan dan perilaku **Terbukti simulasi (Meta tiruan); belum terbukti nyata** — belum pernah dipakai dengan Meta atau pelanggan nyata |
| **Belum tersedia** | Fiturnya dimatikan (flag `follow_up` mati) atau belum dibuat; tidak ada permintaan data yang dikirim |
| **ASUMSI** | Nilai yang **belum diputuskan pemilik**; dapat berubah |
| **bawaan** | Frasa opt-out yang termasuk daftar bawaan kode. Menghapusnya meminta konfirmasi (§2); "bawaan" berarti "ada di daftar bawaan kode", **bukan** "belum pernah diubah" |
| **Muat ulang pengaturan** | Tombol pada pesan "pengaturan sudah diubah pengguna lain": mengambil ulang nilai tersimpan dan **membuang perubahan Anda yang belum tersimpan** (§2) |
| **Pulihkan frasa bawaan (N)** | Menyisipkan kembali N frasa bawaan yang hilang dari daftar yang sedang diedit pada posisi semula di daftar tersimpan (bukan di akhir); belum tersimpan sebelum **Simpan pengaturan** (§2) |
| **Siap, tetapi ditahan kill switch** / **Siap, kill switch tidak dapat diperiksa** | Lencana tim "Siap" yang disertai keadaan kill switch (§5): yang pertama = ada kill switch menyala untuk chat ini; yang kedua = keadaannya **tidak diketahui** (bukan menyala) |
| **CONTOH** | Data contoh (bukan data pelanggan); nama dan teks uji bertanda CONTOH |
| **perlu ditinjau** | Percakapan menunggu tindakan admin; tidak menerima follow-up sampai ditandai sudah ditinjau |
| **Dibuat, belum diuji** | Kode ada, belum ada hasil tes yang dicatat |
| **Terbukti simulasi** | Diuji dengan tiruan (Meta tiruan, simulasi waktu); **bukan** bukti Meta nyata |
