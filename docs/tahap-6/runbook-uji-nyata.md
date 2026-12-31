# Runbook uji nyata Tahap 6 — template WhatsApp dan follow-up (T6-O04)

> **DISIAPKAN, BELUM PERNAH DIJALANKAN, BELUM DISETUJUI.** Dokumen ini adalah daftar langkah untuk **operator** (bukan pengembang). Tidak satu pun butir di sini sudah dijalankan. **Kolom Hasil, Penguji, dan Tanggal di §7 sengaja KOSONG**: diisi oleh orang yang menjalankan, bukan oleh penulis dokumen. Dokumen ini bukan hasil uji, bukan bukti, dan bukan keputusan gate.
> **Status fitur (AGENTS.md §4):** template dan follow-up Tahap 6 berstatus **Terbukti simulasi (Meta tiruan); belum terbukti nyata** ([`../reports/tahap-6.md`](../reports/tahap-6.md)). Runbook ini hanyalah cara membuktikannya. Hasilnya baru boleh disebut **Terbukti nyata** bila buktinya (teks atau angka) dilampirkan **dan** dinilai auditor independen di sesi terpisah (AGENTS §2.6). **Terbukti nyata sebagian** hanya boleh dipakai bila disertai rincian: bagian mana yang nyata (dengan rujukan bukti) dan bagian mana yang belum.
> **Pelaku:** operator + Super Admin (2FA) + penguji pemegang ponsel uji; pemilik proyek memutuskan hal-hal di §1.2. Penulis dokumen ini (pengembang) **tidak punya akses** ke staging, akun Meta, atau ponsel uji, tidak menjalankan butir mana pun, dan tidak mengisi hasilnya.
> **Dasar:** [ADR-0045 §11](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md), [ADR-0046 §12](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md), [ADR-0047 §12](../adr/0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md), [ADR-0048 §15](../adr/0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md), [ADR-0049 §9](../adr/0049-izin-tahap-6-template-dan-follow-up-serta-penanda-fitur-belum-menyala.md), [ADR-0050 §10](../adr/0050-konkurensi-simpan-pengaturan-follow-up-token-versi-dan-konfirmasi-hapus-frasa-bawaan.md), prompt Tahap 6 §15–§16, [`../decisions.md`](../decisions.md), [`../tahap-4/rencana-uji-nyata-gate-4.md`](../tahap-4/rencana-uji-nyata-gate-4.md), [`../backup-restore.md`](../backup-restore.md), dan perintah pemilik [`../prompts/perintah-developer-sisa-tahap-6-2026-12-29.md`](../prompts/perintah-developer-sisa-tahap-6-2026-12-29.md) bagian B. Butir yang sama di beberapa sumber **digabung** menjadi satu butir di sini; pemetaannya ada di Lampiran A.
> **Keadaan repository saat ditulis (29 Des 2026, `main` `fe86c92`, sesudah PR #119; `main` kemudian maju ke `28b4b05` lewat PR #120 yang hanya mengubah `docs/decisions.md` (D-68), tanpa perubahan kode atau migrasi):** 26 migrasi (`0000`–`0025`); flag `template_whatsapp` dan `follow_up` **MATI** secara bawaan dan tidak ada kode, seed, atau skrip yang menyalakannya; belum ada tag `tahap-6-diterima`; `docs/gates/gate-6.md` belum ada. Keadaan staging **tidak diketahui** dari repository (Lampiran C).
> **Penulisan:** nomor ditulis maksimal empat digit terakhir. Tiga nomor bisnis berakhiran sama (…6319), jadi channel selalu dibedakan lewat **nama** ("Kemitraan Uji"), bukan lewat akhiran nomor. **Seluruh perintah server dan kueri di dokumen ini belum pernah dijalankan penulis** **[BELUM DIUJI di server]**; perintah yang disalin dari dokumen lain menyebut sumbernya. Nama data uji harus bertanda **CONTOH**. **Huruf dalam kurung selalu ditulis dengan awalan:** "**U28 butir (a)–(h)**" = jenis kiriman pada skenario U28 rencana uji Gate 4 ([Bagian 1, §1.3](../tahap-4/rencana-uji-nyata-gate-4.md); mis. "U28 butir (g)" = teks "Jadwal {program} kapan?" sesudah admin mengaktifkan AI, dan "U28 butir (h)" = pesan `system` atau `request_welcome` bila muncul); "**PRA-7 butir (a)–(g)**" = butir prasyarat di dalam PRA-7 (mis. "PRA-7 butir (g)" = P20, pemetaan alasan `lampiran`). Keduanya tidak berhubungan.
> **Pembagian peran saat membaca:** kueri `q4`, B-n, dan perintah server dijalankan oleh **operator teknis**; penguji pemegang ponsel cukup memakai kalimat **"Yang terlihat di layar atau ponsel"** pada tiap butir dan angka yang ia hitung sendiri. Kode teknis tetap ditulis sebagai **bukti**; artinya ada di kamus §1.5. Kalimat "Yang terlihat" adalah **catatan pengamatan**, bukan kriteria lulus (kriteria = kolom "Hasil yang diharapkan" dan, untuk Bagian 2 runbook, kolom "Lulus bila" skenario terkait pada Bagian 1 rencana uji Gate 4).

## 0. Gambaran

Satu daftar berurutan. Kerjakan dari atas ke bawah; **jangan melompat**, terutama jangan menyalakan `follow_up` sebelum Gerbang-2 (§3).

| Bagian | Butir | Yang dibuktikan | Waktu tunggu yang tidak dapat dipercepat (**perkiraan**, dihitung dari aturan yang tertulis; belum pernah diukur) |
|---|---|---|---|
| 1 · Prasyarat (§2) | PRA-1 … PRA-13 | Staging siap dan aman dipakai | Bergantung server; tidak diperkirakan |
| 2 · Uji keselamatan D-50 butir (2) (§3) | KES-1 … KES-8 (**KES-8 = USULAN auditor, menunggu keputusan pemilik**; KES-1 … KES-7 adalah butir yang berlaku) | Otomatisasi berhenti saat harus berhenti | Menit sampai belasan menit per skenario, beberapa kiriman berjarak puluhan detik, dan satu skenario yang diulang berkali-kali (KES-6). **Angka pastinya hanya ada di rencana uji Gate 4** (sengaja tidak disalin ke sini supaya tidak basi saat rencana direvisi) |
| 3 · Template (§4) | TPL-1 … TPL-13 | Sinkron, kirim, dan penolakan template | Sedikitnya satu hari kalender tanpa pesan pelanggan agar jendela 24 jam tertutup (TPL-3). Karena itu **nomor T (PRA-3) mengirim pesan pertamanya sebelum Bagian 2 mulai** dan sesudahnya diam |
| 4 · Follow-up (§5) | FUP-1 … FUP-18 | Follow-up terkirim, batal, dan berhenti sebagaimana mestinya | FU-1 bawaan T+2 jam (D-58); FU-2 bawaan T+23 jam (D-06) |
| 5 · Mengembalikan keadaan (§6) | PUL-1 … PUL-11 | Semua fitur kembali mati dan tertutup | Penyapu worker sekitar 1 menit |

**Perkiraan total:** lebih dari satu hari kerja, dan kemungkinan beberapa hari kalender (perkiraan). Jangan memadatkannya dengan mengubah jam server, jam basis data, atau data (AGENTS §3.8).

### 0.1 Dasar keputusan pemilik (dikutip dari `docs/decisions.md`)

| ID | Inti yang dipakai runbook ini |
|---|---|
| D-03 | "Nomor uji = …6319 (channel Kemitraan Uji), satu-satunya nomor siap" |
| D-05 | Pesan keluar dari ponsel (WhatsApp Business App) mematikan AI pada chat itu; usulan default "Ya, AI Off pada chat terkait" diterima |
| D-31 | "Go-live **tanpa follow-up**." Menyalakan flag Tahap 6 mana pun di production butuh keputusan pemilik tertulis (D-62) |
| **D-50 butir (2)** | Lihat kutipan lengkap di §3 |
| D-58, D-59 | "FU-1 = T+2 jam" · "08.00–21.30 WIB (Asia/Jakarta), setiap hari" |
| D-60 | Penentu follow-up = tim yang sedang memegang percakapan; "Teks FU-1/FU-2 diisi pemilik kemudian; selama teks belum diisi, follow-up tim itu tidak dapat diaktifkan (bukan memakai teks contoh)" |
| D-61, D-66 | Opt-out: "Tidak ada pesan konfirmasi"; kata pemicu bawaan sempit; delapan frasa tambahan (D-66) |
| D-62 | "`template_whatsapp` untuk template manual (sinkron daftar dan kirim oleh admin), `follow_up` untuk follow-up otomatis (FU-1/FU-2). Keduanya default mati dan independen. D-50 butir (2) tetap berlaku untuk `follow_up`" |
| D-63, D-64 | Follow-up "hanya dijadwalkan sesudah balasan AI"; FU-1 di luar jam kirim "ditunda ke jam buka berikutnya" |
| **D-65** | "Mematikan flag `ai_answers` atau menyalakan kill switch fitur `ai_reply` tidak membatalkan follow-up yang sudah terjadwal." Untuk menghentikan follow-up secara menyeluruh: kill switch `follow_up` atau global. Akibatnya: pelanggan yang membalas follow-up saat balasan AI mati harus dijawab admin |
| D-67 | Tombol balasan cepat berisi permintaan berhenti: (1) opt-out dicatat dan jadwal batal; (2) percakapan tetap diteruskan ke admin lewat D-51 (eskalasi alasan `lampiran`, AI Off, satu pesan pengantar), tanpa pesan konfirmasi tambahan. Pengecualian D-61 khusus tombol; permintaan berhenti yang **diketik** tidak mematikan AI |
| D-68 | Jadwal uji staging Tahap 4–6 (pemilik, 29 Des 2026): **31 Des 2026 – 13 Jan 2027**, memakai channel uji; "Tanggal adalah target, bukan izin: keputusan gate dan GO tertulis per nomor tetap wajib". **"Tidak berubah: … D-50 butir (2) dan (3)"** dan larangan menyentuh Admisi, Hotline, dan Halo AI sebelum Tahap 9 dan GO tertulis. Runbook ini dipakai di jendela itu; tanggal pelaksanaan tiap butir **tidak** ditetapkan di sini (pertanyaan Q-10) |

---

## 1. Aturan keras

### 1.1 Hal yang tidak boleh dilakukan

1. **Menyentuh channel Admisi, Hotline, atau Halo AI** dengan cara apa pun: menghubungkan, memutus, memindahkan, mengubah konfigurasi, webhook, atau aplikasi Meta yang dipakai Halo AI (AGENTS §3.1–§3.2; identitas kedua channel operasional ada di `AGENTS.md` §1 dan **sengaja tidak diulang** di runbook ini). Uji **hanya** di channel uji (Kemitraan Uji; D-03).
2. **Menyalakan `follow_up` sebelum Gerbang-2 (§3) terpenuhi**, dan **menyalakan flag Tahap 6 mana pun di production** atau di luar channel uji. Production membutuhkan keputusan pemilik tertulis (D-31, D-62).
3. **Mengirim pesan ke nomor selain penerima uji** (AGENTS §3.6) atau memasukkan nomor pelanggan sungguhan ke daftar penerima uji.
4. **Menaruh rahasia atau data pelanggan di bukti**: token, kunci, kata sandi, OTP, WABA ID, phone_number_id, nomor lengkap, isi chat pelanggan asli. Pesan uji adalah kalimat sintetis buatan penguji. Tangkapan layar hanya yang perlu, disamarkan. Audit memuat WABA ID dan phone_number_id pada beberapa aksi (mis. `template.synced`, `integration.connection_saved`): **samarkan sebelum disimpan**.
5. **Mengirim ulang** pesan berstatus `belum_pasti` atau mengulang pengiriman "untuk memastikan". Tidak ada retry buta (kontrak inti #5).
6. **Mengubah data lewat SQL.** Semua kueri di dokumen ini **baca-saja** (dibungkus transaksi READ ONLY, Lampiran B). Jangan `UPDATE`, `INSERT`, atau `DELETE`; jangan mengosongkan tabel `follow_up_chat_controls` (itu menghapus opt-out pelanggan).
7. **Memulihkan (restore) backup ke database staging yang dipakai aplikasi** ([`../backup-restore.md`](../backup-restore.md) §5).
8. **Melepas kill switch sebelum buktinya dicatat**, atau membiarkannya menyala tanpa dicatat sesudah uji.
9. **Menaikkan batas biaya AI secara diam-diam** atau melanjutkan uji AI bila jatah biaya terlampaui ([rencana uji Gate 4](../tahap-4/rencana-uji-nyata-gate-4.md) §1.5 butir 7, Kondisi berhenti Bagian 1, dan §3, Anggaran biaya).
10. **Mengubah pengaturan global follow-up** (jam kirim, waktu FU-1, daftar frasa) di luar yang tertulis di butir ini, atau mengubah keadaan tanpa mencatat nilai awalnya. Pengaturan itu berlaku untuk semua tim dan channel.
11. **Mengisi hasil "lulus" tanpa bukti**, atau menyebut butir "terbukti nyata" sebelum auditor menilai. Yang tidak dapat dipicu ditulis **"belum dapat diuji nyata"** beserta alasannya.
12. **Mengubah `docs/decisions.md`, kode, atau tes** sebagai bagian dari uji ini. Temuan dilaporkan; perbaikan = pekerjaan pengembang di PR terpisah.

### 1.2 Siapa berhak memutuskan berhenti

| Keputusan | Siapa | Catatan |
|---|---|---|
| **Menghentikan uji seketika** (kondisi di §1.3 terjadi) | **Siapa pun yang hadir**: penguji, operator, Super Admin, pemilik | Tidak perlu izin siapa pun. Tindakan teknisnya (kill switch global, mematikan flag) dilakukan **Super Admin**; bila Super Admin tidak segera tersedia, penguji **berhenti mengirim pesan** dan memberi tahu |
| Menyalakan atau mematikan **flag** (`template_whatsapp`, `follow_up`, dan flag lain) | Hanya **Super Admin** | Teraudit `feature_flag.changed`. Halaman: menu **Kill switch & flag**, bagian **Feature flag** |
| Menyalakan atau melepas kill switch **global** dan **fitur** | Pemegang `killswitch.manage` (hanya dapat diberikan kepada Super Admin) | Kill switch **channel** juga dapat dipegang pengguna dengan `killswitch.channel` pada channel itu |
| **Melanjutkan setelah berhenti**, melonggarkan batas, mengubah urutan, atau memakai nilai yang bukan bawaan | **Pemilik proyek** | Bukan operator, bukan penulis dokumen |
| Menyatakan **Gerbang-2** terpenuhi (D-50 butir (2)) dan mengizinkan `follow_up` menyala di staging | **Pemilik proyek**, berdasarkan penilaian **auditor** (usulan runbook; belum ada ketentuan tertulis tentang siapa yang menyatakannya, Q-2) | Operator hanya mencatat hasil per butir. Lihat §3 |
| Menilai **lulus/gagal** tiap butir | **Auditor** di sesi terpisah (AGENTS §2.6; rencana uji Gate 4, kepala berkas dan §0.3 Batas jujur) | Operator menulis apa yang teramati; penilaian akhir bukan miliknya |
| Menyalakan flag Tahap 6 di **production** | **Pemilik proyek**, tertulis (D-31, D-62) | Di luar runbook ini |
| Menjalankan butir dan mengisi §7 | **Pelaksana** (operator/penguji) | **Bukan** pengembang |

### 1.3 Kondisi berhenti (berlaku untuk **semua** butir)

Bila salah satu terjadi: **berhenti melakukan langkah berikutnya**, catat jam (WIB) dan apa yang terlihat (tanpa isi chat), lalu lakukan tindakan di §1.4. Jangan mengulang percobaan sebelum pemilik memutuskan.

| Kode | Kondisi | Penjelasan |
|---|---|---|
| **STOP-1** | Pesan terkirim ke nomor yang **tidak ada** di daftar penerima uji | Insiden. Kill switch global dan matikan flag yang sedang diuji (rencana uji Gate 4 §1.5 butir 1, Kondisi berhenti Bagian 1) |
| **STOP-2** | Satu pesan pelanggan dijawab lebih dari sekali, atau pesan **ganda** tiba di ponsel (jawaban AI, template, atau follow-up) | **Temuan kritis** untuk follow-up terkirim dua kali (prompt Tahap 6 §16; [`follow-up-penjadwal.md`](follow-up-penjadwal.md) §9). Catat id (8 karakter pertama) tanpa isi chat |
| **STOP-3** | Follow-up terkirim padahal AI Off, opt-out, jeda chat, kill switch menyala, tim tidak aktif, atau di luar jendela 24 jam / jam kirim | Kegagalan berat (prompt Tahap 6 §16) |
| **STOP-4** | Jadwal follow-up muncul untuk **percakapan lama** sesudah flag dinyalakan (tanpa backfill seharusnya) | Kill switch `follow_up` dan matikan flag |
| **STOP-5** | Template yang belum disetujui atau milik WABA lain **terkirim**, atau ada pengiriman ulang otomatis terhadap pesan `belum_pasti` | Matikan `template_whatsapp` (kill switch **tidak** berlaku untuk template manual, ADR-0045 §2.3.6) |
| **STOP-6** | Channel, nomor, atau WABA **selain channel uji** terlibat (Admisi, Hotline, Halo AI) | Hentikan total, matikan kedua flag Tahap 6, lapor pemilik |
| **STOP-7** | Aplikasi atau worker tidak sehat (termasuk `app` yang tidak `healthy` atau `GET /api/health` yang bukan `{"status":"ok"}` sesudah env diganti, §1.6 langkah 4e), antrean `pending` lebih dari 10 menit (kecuali KES-4 yang memang menahan), atau worker mati saat `follow_up` menyala | Periksa; jangan mengubah konfigurasi di tengah uji |
| **STOP-8** | Biaya AI melampaui jatah, atau naik lebih besar dari yang tercatat di q4 (rencana uji Gate 4 §1.5 butir 7 dan §3 Anggaran biaya) | Jangan menaikkan batas diam-diam |
| **STOP-9** | Rahasia, nomor lengkap, ID Meta, atau isi chat pelanggan asli **terlihat** di layar bersama, tangkapan layar, atau berkas bukti | Hapus bukti itu; bila kunci atau token terlihat, rotasi lewat jalur resmi |
| **STOP-10** | Keadaan flag tidak sesuai butir (mis. `follow_up` ternyata menyala saat template diuji) atau hash berkas `q4` tidak cocok | Jangan memakai berkas itu; betulkan keadaan lebih dulu |

### 1.4 Cara menghentikan (oleh Super Admin)

| Mau menghentikan | Tindakan | Catatan jujur |
|---|---|---|
| **Semua otomatisasi** (balasan AI dan follow-up) | Menu **Kill switch & flag** → bagian **Kill switch** → baris **GLOBAL — semua otomatisasi** → isi **Alasan** → **Hentikan** | Berlaku pada pemeriksaan berikutnya, tanpa cache. **Tidak** menghentikan balasan manual dan **tidak** menghentikan template manual |
| **Balasan AI saja** | Kill switch **Fitur: Balasan AI (Tahap 4)**; atau **Matikan AI** / **Ambil alih** pada satu percakapan | **Tidak menghentikan follow-up** yang sudah terjadwal (D-65) |
| **Follow-up** | Kill switch **Fitur: Follow-up otomatis (Tahap 6)** atau global; atau mematikan flag `follow_up` (jadwal aktif dibatalkan `flag_dimatikan` pada siklus worker berikutnya, sekitar 1 menit, **bila worker berjalan**) | Mematikan balasan AI **bukan** cara menghentikan follow-up |
| **Template manual** | Matikan flag `template_whatsapp`, atau cabut izin `template.send` | Kill switch tidak berlaku. Kill switch fitur **Kirim template otomatis (Tahap 6)** tampil di halaman tetapi tidak dirujuk kode mana pun; **jangan mengandalkannya** |
| **Satu channel** | **Channel** → **Antrian & otomatisasi — {nama channel}** → **Jeda otomatisasi channel** (alasan wajib) | Pemegang `killswitch.channel` pada channel itu |
| **Satu chat** | Kill switch cakupan chat (butuh **ID chat**; Lampiran B-10b) atau **Matikan AI** pada percakapan itu | ID chat tidak ditemukan ditampilkan di layar inbox; lihat Lampiran C |

Batas: pesan yang **sudah** diserahkan ke Meta tidak dapat ditarik; satu pengiriman yang tepat berada di celah antara pemeriksaan terakhir dan panggilan ke Meta (milidetik sampai beberapa detik) tidak dapat dihentikan ([ADR-0046 §9.1 butir 3](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md)). Kill switch **tidak pernah menyala kembali atau terlepas sendiri**; hanya manusia berizin yang melepasnya, dan tiap perubahan tercatat ([`../tahap-3/kill-switch.md`](../tahap-3/kill-switch.md)).

### 1.5 Kamus kode → arti sehari-hari

Butir di bawah menulis bukti teknis (kode) **dan** satu kalimat **"Yang terlihat di layar atau ponsel"**. Penguji ponsel memakai kalimat itu dan angka hitungannya sendiri; **operator teknis** menjalankan kueri dan mencocokkan kodenya dengan tabel ini. Kamus ini membantu membaca, **bukan** mengganti bukti teknis.

| Kode di bukti | Artinya | Di mana terlihat |
|---|---|---|
| `q4`, `B-n` | Kueri baca-saja yang dijalankan operator teknis (`q4` = skrip bukti Gate 4; B-n = Lampiran B). Tidak memuat isi chat | Berkas teks, bukan layar |
| job `ai_reply` `dibatalkan` | Pekerjaan "AI menjawab pesan ini" dibatalkan sebelum sempat mengirim | Tidak ada balasan AI di ponsel |
| `ai_off`, `versi_berubah` | Alasan job batal: AI pada percakapan dimatikan, atau status AI berubah sejak job dibuat | Status AI percakapan **Off** di inbox |
| `kill_switch:<tingkat>` | Job batal karena kill switch (global, channel, fitur, atau chat) menyala | Spanduk merah "Otomatisasi DIHENTIKAN oleh kill switch" |
| `tidak_layak:terlalu_lama` | Pesan pelanggan sudah lebih dari 10 menit saat akan diproses, jadi tidak dijawab otomatis (D-26) | Lencana kuning **Perlu ditinjau** (arahkan kursor untuk alasannya) |
| `digantikan_pesan_baru`, `sudah_dijawab` | Job batal karena pelanggan mengirim pesan baru saat AI menyusun jawaban, atau pesan itu sudah terjawab oleh jawaban lain | Tidak ada balasan basi di ponsel |
| `ai_run` … `jawab` | Satu catatan panggilan model AI untuk menjawab. **Tidak bertambah** = model tidak dipanggil | Tidak terlihat; ada di berkas `q4` |
| `pesan_terlambat`, `tidak_terjawab_kill_switch`, `kirim_gagal`, `kirim_belum_pasti` | Alasan di balik lencana **Perlu ditinjau**; teks lengkapnya tampil di kotak kuning pada percakapan | Lencana dan kotak kuning di inbox; tombol **Tandai sudah ditinjau** |
| eskalasi `minta_manusia`, `keluhan`, `lampiran`, `lead_b2b`, `waitlist` | AI atau kode meneruskan percakapan ke tim: pelanggan minta orang, mengeluh, mengirim lampiran (foto, suara, dokumen), calon klien perusahaan, atau program belum berjadwal | Satu pesan pengantar tiba di ponsel pelanggan; AI menjadi Off; percakapan muncul di filter **Eskalasi** |
| `admin_mengambil_alih`, `admin_membalas`, `balasan_dari_hp` | Alasan AI Off: admin menekan **Ambil alih**, admin membalas dari inbox, atau operator membalas dari ponsel channel | Status AI **Off** |
| `diterima_api`, `terkirim`, `diterima`, `dibaca` | Urutan status pesan keluar: Meta menerima permintaan (belum tentu sampai), lalu kabar dari WhatsApp | Tanda status pada pesan di inbox; pesan tiba di ponsel |
| `belum_pasti`, `gagal` | Hasil kirim tidak diketahui (**jangan kirim ulang**) / gagal pasti | Peringatan pada pesan |
| jadwal `batal`, `dilewati`, `dikirim`, `selesai` | Jadwal follow-up dibatalkan / langkahnya tidak dikirim karena aturan / sedang dikirim, menunggu konfirmasi status / sudah diterima penyedia | Panel **Follow-up otomatis**, mis. "FU-1 dibatalkan: Pelanggan membalas" |
| alasan batal: `pelanggan_membalas`, `admin_membalas`, `echo_hp`, `ai_off`, `ai_berubah`, `opt_out`, `jeda_chat`, `kill_switch`, `flag_dimatikan`, `dialihkan_tim`, `tim_dinonaktifkan`, `perlu_ditinjau`, `digantikan` (13 alasan batal di `src/modules/follow-up/constants.ts`, `CANCEL_REASONS`) | **Pelanggan membalas**; **Admin membalas** (admin membalas dari inbox, termasuk dengan template manual: FUP-15 langkah 1–2); **Balasan dari HP**; **AI dimatikan**; **Status AI berubah** (mis. AI diaktifkan kembali; jadwal lama tidak dihidupkan lagi); **Opt-out follow-up (pelanggan atau admin)**; **Follow-up dijeda untuk chat ini**; **Kill switch menyala**; **Fitur follow-up dimatikan**; **Percakapan dialihkan ke tim lain**; **Follow-up tim dinonaktifkan**; **Percakapan ditandai perlu ditinjau**; **Digantikan jadwal yang lebih baru** (jadwal baru dibuat dari pemicu yang lebih baru) | Kalimat "dibatalkan: …" pada panel yang sama (huruf tebal = label layar, `REASON_LABEL`). Hanya `ai_off` dan `kill_switch` dapat berakhiran `:detail` (mis. `ai_off:eskalasi`, `kill_switch:global`): alasan AI Off atau cakupan kill switch, ditampilkan dalam kurung sesudah label (`src/modules/follow-up/view-format.ts`, `safeReason`). Kode di luar kamus tampil sebagai "Alasan lain" |
| alasan lewati: `tanpa_slot_sah`, `langkah_sebelumnya_gagal` | Tidak ada waktu kirim yang sah; langkah sebelumnya gagal atau tidak pasti sehingga FU-2 tidak dikirim | Kalimat "dilewati: …" pada panel |
| opt-out | Pelanggan atau admin menandai: jangan kirim follow-up lagi | Penanda **Opt-out** di panel; filter **Opt-out follow-up** |
| `raw_type` | Jenis pesan **mentah** dari Meta (mis. `button`, `interactive`); dipakai untuk melihat bentuk data tombol | Tidak terlihat; berkas B-5 |

### 1.6 Prosedur baku: mengganti nilai di `/etc/teone/staging.env`, memuatnya ke app dan worker, dan memastikan keduanya melayani

Dipakai oleh KES-4 (§3.1), PRA-7, dan PUL-6. Dijalankan **operator teknis di server**, dari folder checkout repository (folder yang sama dengan `git rev-parse HEAD` di PRA-2), karena `deploy/.env` dan `-f deploy/docker-compose.staging.yml` ditulis relatif. **Seluruh perintah di bagian ini [BELUM DIUJI oleh developer]**: perintahnya dikutip atau digabung dari [`../staging.md`](../staging.md) §5 (peringatan `--env-file`, S-09), §5b (menyalakan worker, `config | grep`), dan §5c (`up -d --no-deps --force-recreate caddy`), yang sendiri belum diuji penulis di server; penulis tidak punya akses ke server. Perintah pemeriksaan `app` di langkah 4e **disusun penulis** dari `Dockerfile` baris 39, `src/app/api/health/route.ts`, dan `staging.md` §3 dan §5 (bukan disalin dari satu perintah resmi) dan juga belum pernah dijalankan.

**Mengapa `restart` saja tidak cukup, dan mengapa memberikan hanya satu `--env-file` berbahaya**

- **`restart` tidak memuat ulang berkas env.** Layanan `app` dan `worker` membaca `/etc/teone/staging.env` lewat atribut `env_file` di [`deploy/docker-compose.staging.yml`](../../deploy/docker-compose.staging.yml) (baris 32 dan 49), yaitu saat kontainer **dibuat**. `docker compose restart` menjalankan ulang kontainer yang sama tanpa membaca ulang berkas itu (perilaku Compose, pengetahuan umum; **belum diverifikasi penulis**; yang tertulis di repository adalah "buat ulang kontainer yang membaca `/etc/teone/staging.env`", `staging.md` §5). Akibatnya nilai baru **tidak berlaku** sementara berkasnya sudah berubah: satu tahap uji (mis. tahap bernilai `120000`, `600000`, atau `30000` pada Bagian 1 rencana uji Gate 4, yang masing-masing bergantung pada `AI_REPLY_DELAY_MS`) dapat berjalan pada jeda yang salah **tanpa ada yang tahu**. Rencana uji Gate 4 revisi 7 menulis "restart app & worker" (P13); revisi 8 ([prasyarat P13 dan §0.6](../tahap-4/rencana-uji-nyata-gate-4.md)) merujuk prosedur baku ini untuk setiap pergantian dan pengembalian nilai env, dan prosedur ini memakai **pembuatan ulang** kontainer.
- **Memberikan hanya satu `--env-file` (mis. `/etc/teone/staging.env` saja) membuat Compose tidak membaca `deploy/.env` secara otomatis, sehingga `SITE_ADDRESS` dan `TEONE_TAG` kembali ke bawaan** (peringatan S-09 di `staging.md` §5): domain `.invalid` yang tidak dapat memperoleh sertifikat (webhook Meta dapat terputus) dan tag `staging` (image dapat berganti). Karena itu perintah `config` dan `up` di bagian ini selalu memberikan **kedua** berkas (`--env-file /etc/teone/staging.env --env-file deploy/.env`). Nama proyek sudah dikunci `name: deploy` di berkas compose, jadi `-p deploy` bukan penentu nama proyek di sini; tetap dipakai seperti di semua perintah resmi `staging.md`.
- **Jangan mencetak keluaran `config` utuh.** Selalu saring dengan `grep` seperti di bawah (`../tahap-2/prosedur-uji-m11-m12.md` baris 119 mengingatkan agar bagian Env tidak ikut ditempel), karena berkas env berisi rahasia (STOP-9).

**Langkah**

1. **Catat keadaan sebelum** (baca-saja):
   ```bash
   sudo docker compose -p deploy --env-file /etc/teone/staging.env --env-file deploy/.env \
     -f deploy/docker-compose.staging.yml config | grep -E 'name:|image:|SITE_ADDRESS'
   sudo docker inspect deploy-app-1 --format '{{.Config.Image}}'
   sudo docker inspect deploy-worker-1 --format '{{.Config.Image}}'
   ```
   Tag pada baris `image:` untuk `app` dan `worker` harus **sama** dengan tag pada kontainer yang sedang berjalan (dua perintah `inspect`), `name:` harus `deploy`, dan `SITE_ADDRESS` bukan `.invalid`. Catat hasilnya **sebagai pernyataan** ("name: deploy", "tag image sama", "`SITE_ADDRESS` bukan `.invalid`"); jangan menyalin nama domain ke berkas bukti. **Yang dilampirkan sebagai bukti hanya pernyataan itu**, atau keluaran yang disaring **tanpa** baris domain (`config | grep -E 'name:|image:'`); keluaran dengan baris `SITE_ADDRESS` hanya dibaca di layar operator, karena baris itu memuat nama domain staging, sedangkan domain tidak ditulis di berkas terlacak (`staging.md` §1) dan berkas bukti di-commit (PUL-11). Bila keluaran berbaris `SITE_ADDRESS` terlanjur tersimpan, **samarkan** nama domainnya sebelum berkas disimpan. **Bila ada yang berbeda: berhenti** dan jangan menjalankan langkah 3 (itu akan mengganti image atau memutus webhook); lapor ke pemilik.
2. **Ubah satu baris saja** (`NAMA=nilai` non-rahasia, mis. `AI_REPLY_DELAY_MS=120000`) di `/etc/teone/staging.env` sebagai root. Jangan menampilkan, menyalin, atau `cat` isi berkas itu. Catat nama=nilai yang baru dan jamnya (WIB). **Saat mengembalikan ke keadaan awal (KES-4, PUL-6):** lihat catatan awal di PRA-7. Bila variabel itu awalnya **ada dengan nilai X**, tulis kembali `NAMA=X`. Bila awalnya **tidak ada di berkas**, kembalikan dengan **MENGHAPUS barisnya**; **jangan** menulis `NAMA=` tanpa nilai. Variabel kosong adalah string kosong, bukan "tidak ada": `WORKER_INLINE=` ditolak validasi env (hanya `true` atau `false` yang sah, `src/lib/env.ts` baris 34) sehingga `app` tidak dapat dipakai (terlihat di langkah 4e), sedangkan `AI_REPLY_DELAY_MS=` terbaca 0 (`z.coerce.number()`; probe baca-saja pada pustaka `zod` terpasang, belum diuji di server), yang kebetulan sama dengan bawaan tetapi tetap bukan keadaan awal yang sebenarnya.
3. **Buat ulang kontainer** (bukan `restart`), di antara dua skenario, bukan di tengah satu skenario (aplikasi tidak melayani beberapa detik; `../tahap-2/prosedur-uji-m11-m12.md` §5.3 menyebutnya "downtime singkat" dan menyuruh melakukannya saat penguji tidak mengirim):
   ```bash
   sudo docker compose -p deploy --env-file /etc/teone/staging.env --env-file deploy/.env \
     -f deploy/docker-compose.staging.yml up -d --no-deps --force-recreate app worker
   ```
   `--no-deps` menjaga `db` tetap berjalan; `caddy` tidak disebut sehingga tidak dibuat ulang. Untuk perubahan yang hanya dibaca satu layanan, sebut layanan itu saja; untuk `AI_REPLY_DELAY_MS` dan `WORKER_INLINE` buat ulang **keduanya**. Bila `worker` sedang sengaja dihentikan (KES-4 variasi 2), menyalakannya kembali memakai perintah yang sama dengan hanya `worker` di ujung, supaya ia membaca nilai terbaru.
4. **Periksa sesudahnya** (baca-saja; ini yang dilampirkan sebagai bukti, bukan sekadar isi berkas):
   - a. ulangi perintah `config | grep` dan dua `inspect` dari langkah 1: hasilnya **sama** dengan sebelum (dicatat sebagai pernyataan, dengan aturan lampiran yang sama seperti langkah 1: tanpa baris `SITE_ADDRESS` di berkas bukti);
   - b. `sudo docker compose -p deploy -f deploy/docker-compose.staging.yml ps`: `app` dan `worker` berstatus Up; `sudo docker compose -p deploy -f deploy/docker-compose.staging.yml logs --tail 20 worker`: ada "[worker] mulai", tanpa "[worker] fatal" (`staging.md` §5b);
   - c. **nilai di kontainer yang berjalan** (hanya dua variabel non-rahasia; **jangan** menjalankan `printenv` tanpa nama, karena mencetak rahasia):
     ```bash
     for c in deploy-app-1 deploy-worker-1; do for v in AI_REPLY_DELAY_MS WORKER_INLINE; do echo "$c $v=$(sudo docker exec $c printenv $v)"; done; done
     ```
     Nilainya harus sama dengan yang dimaksud pada langkah 2. Variabel yang **tidak ada di berkas** dan variabel yang **kosong** sama-sama tampil kosong di sini; yang membedakannya hanya `grep` pada berkas (PRA-7): setelah baris dihapus (langkah 2, keadaan awal "tidak ada"), tampil kosong itu **benar**;
   - d. label revision kedua kontainer sama dengan PRA-2 (perintah `docker inspect … org.opencontainers.image.revision` di sana);
   - e. **`app` benar-benar melayani.** `app` adalah penerima webhook Meta, dan nilai env yang salah dapat membuatnya gagal tanpa terlihat dari status `worker`: validasi env berjalan **lazy** (saat pertama dipakai, `src/lib/env.ts` baris 77–86), jadi kontainer dapat berstatus Up sementara jawabannya galat; `GET /api/health` memakai basis data lewat `getDb()` yang memanggil `getEnv()`, sehingga env tidak sah tampil sebagai 503 `{"status":"degraded"}` (`src/app/api/health/route.ts`). Tunggu sekitar satu menit (pemeriksaan kesehatan image berjalan tiap 30 detik, `Dockerfile` baris 39), lalu:
     ```bash
     sudo docker inspect deploy-app-1 --format '{{.State.Health.Status}}'
     sudo docker exec deploy-app-1 node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.text()).then(console.log)"
     sudo docker compose -p deploy -f deploy/docker-compose.staging.yml logs --tail 20 app
     curl -fsS https://<domain-staging>/api/health
     ```
     Harapannya: `healthy`; `{"status":"ok"}`; log `app` tanpa "Konfigurasi lingkungan tidak valid" dan tanpa galat berulang; dan `{"status":"ok"}` juga **lewat domain staging** (ganti `<domain-staging>` hanya di layar; domain tidak disalin ke bukti). Pemeriksaan lewat domain itulah yang membuktikan Caddy tetap menjangkau `app` yang baru dibuat ulang (Caddy tidak dibuat ulang dan menuju `app:3000`, `deploy/Caddyfile` baris 40; apakah ia langsung menemukan kontainer baru **belum diuji penulis** dan tidak boleh dianggap benar tanpa pemeriksaan ini). Catat sebagai pernyataan ("app healthy", "health ok di dalam dan lewat domain").
5. **Catat** di §7 (kolom Rujukan bukti) pada **setiap** pergantian: nama=nilai (atau "baris dihapus"), jam, dan hasil 4a–4e (hasil 4a dan 4e sebagai pernyataan; tanpa baris `SITE_ADDRESS` dan tanpa nama domain, aturan di langkah 1).

**Kapan harus berhenti:** hasil 4a berbeda dari langkah 1 (image atau `SITE_ADDRESS` berubah); nilai di kontainer (4c) tidak sama dengan yang dimaksud, artinya kontainer belum dibuat ulang (jangan melanjutkan skenario; ulangi langkah 3, **bukan** `restart`); revision `app` berbeda dari `worker`; `worker` tidak Up atau ada "[worker] fatal"; **`app` tidak `healthy` sesudah sekitar dua menit, `GET /api/health` bukan `{"status":"ok"}` (di dalam kontainer maupun lewat domain), atau log `app` memuat "Konfigurasi lingkungan tidak valid"** (4e; kemungkinan nilai env yang baru ditolak validasi, atau Caddy tidak menjangkau `app`: **jangan** mencoba-coba membuat ulang `caddy`, karena itu menyentuh jalur webhook Meta; kembalikan nilai sebelumnya dengan prosedur yang sama bila penyebabnya env, lalu lapor ke pemilik) (STOP-7). Sebelum 4c dan 4e sesuai, **jangan** memulai skenario yang bergantung pada nilai itu.

---

## 2. Bagian 1 — Prasyarat

Semua butir harus **YA** sebelum Bagian 2 dimulai; satu **TIDAK** = **NO-GO**. Kueri bernama B-n ada di Lampiran B. Tiap butir memuat: **langkah** (kolom Prasyarat dan Cara memeriksa), **hasil yang diharapkan**, **cara membuktikan** (kolom Bukti yang dicatat), dan **kapan berhenti** (kolom NO-GO).

| # | Prasyarat | Cara memeriksa (baca-saja) | Hasil yang diharapkan | Kapan berhenti (NO-GO) | Bukti yang dicatat |
|---|---|---|---|---|---|
| **PRA-1** | **Backup staging.** (a) Backup pengaman **sebelum** versi baru dipasang; (b) deploy dan migrasi; (c) **backup titik-kembali sesudah** deploy dan **sebelum flag Tahap 6 mana pun menyala**, lalu disalin ke folder terpisah (rotasi harian hanya menyimpan 7 set; salinan luar VPS berumur lebih dari 8 hari dihapus pada contoh konfigurasi). **Kenyataan repository: backup titik-kembali Tahap 4 dan Tahap 5 DIPERLUKAN dan BELUM ADA** (`gate-4.md` dan `gate-5.md`: "Backup titik-kembali: belum"); set titik-kembali Tahap 3 (`20261204T073237Z`) kemungkinan sudah terhapus rotasi (audit-pr101-104 §6). Backup untuk uji ini = **diperlukan, belum ada** | Prosedur yang ada: [`../backup-restore.md`](../backup-restore.md) §3 (`scripts/backup-rotate.sh`) dan urutan serta perintahnya di [`../gates/audit-pr101-104-2026-12-26.md`](../gates/audit-pr101-104-2026-12-26.md) §6. Contoh perintah dari sana (lokasi skrip menyesuaikan server) **[BELUM DIUJI oleh penulis]**: `sudo bash -c 'set -a; . /etc/teone/backup.env; set +a; /home/TEAdmin/teone-build/scripts/backup-rotate.sh'; echo "kode keluar: $?"` — harus muncul `offsite=ok` dan `kode keluar: 0` | Ada set backup baru: pengaman sebelum deploy, dan titik-kembali sesudah deploy dan **sebelum flag Tahap 6 menyala**; kode keluar 0, `offsite=ok`, salinan terpisah tersimpan. Statusnya dicatat apa adanya (saat ditulis: **belum ada**). | Backup gagal, `offsite` bukan `ok`, kode keluar bukan 0, atau titik-kembali belum ada: **berhenti**; jangan memasang versi baru atau menyalakan flag Tahap 6. | Nama set, SHA-256 kedua berkas, kode keluar, `offsite=ok`, revision image, jumlah migrasi. **Jangan** mengirim passphrase atau isi `/etc/teone` |
| **PRA-2** | **Versi terpasang dan jumlah migrasi.** Image **app dan worker** berasal dari **satu commit**, yaitu `fe86c92` (`main` sesudah PR #119) **atau lebih baru**. Commit itu memuat `3cad8cc` dan `e8bf5b1` (syarat versi di audit ulang Gate 4 §8 dan audit-pr101-104 §5; diperiksa dengan `git merge-base --is-ancestor`). Migrasi terapan = **26** (`0000`–`0025`; termasuk `0022`, bagian image dari prasyarat **P20** rencana uji Gate 4, lihat PRA-7 butir (g)). Angka lama di dokumen lain (17, 23) **sudah kedaluwarsa**. Worker memakai image **`teone-tools`**, bukan `teone-app`: periksa **keduanya** | `sudo docker inspect deploy-app-1 --format '{{index .Config.Labels "org.opencontainers.image.revision"}}'` dan hal yang sama untuk `deploy-worker-1`; di host `git rev-parse HEAD` harus sama dengan label ([`../staging.md`](../staging.md) §5). Migrasi: baris `migrasi_terapan\|N` pada q4, atau B-1. `GET /api/health` hanya menjawab `{"status":"ok"}` dan **tidak** memuat versi. Bila migrasi kurang dari 26: **berhenti**, ikuti prosedur deploy di `docs/staging.md` §5 setelah backup PRA-1 | Revision image `app` = revision image `worker` = commit `fe86c92` atau lebih baru; 26 migrasi terapan. | Revision app dan worker berbeda, commit lebih lama dari `fe86c92`, atau migrasi kurang dari 26: **berhenti**; deploy dulu sesuai `docs/staging.md` §5 setelah backup PRA-1. | Revision app, revision worker, jumlah migrasi, jam |
| **PRA-3** | **Channel uji dan penerima uji.** Channel uji = **Kemitraan Uji** (D-03; kandidat nomor uji pertama, AGENTS §1). Daftar penerima uji (menu **Alat uji integrasi** → **Penerima uji**; butuh flag `whatsapp_connector` menyala) berisi **sedikitnya empat ponsel staf (bukan nomor bisnis)** dengan peran tetap: **A** = nomor uji utama; **B** = "pelanggan B" (percakapan kedua di Bagian 2 dan 4); **T** = nomor **khusus template** untuk TPL-3: mengirim **satu pesan sintetis** ke channel uji (sesudah PRA-5 hijau) **sebelum Bagian 2 mulai**, lalu **diam**, dan **tidak dipakai** di Bagian 2 maupun Bagian 4 sebelum TPL-7 selesai; **C** = cadangan (rencana uji Gate 4 P18 mengusulkan sedikitnya tiga nomor C yang benar-benar baru, dialokasikan C-1…C-6; hanya Bagian 2 rencana yang memakai C, Bagian 1 rencana tidak). Pembagian nomor per butir Bagian 4: §5.0. Mode uji channel menyala ("Mode uji: Aktif — kirim hanya ke penerima uji"). | B-2; layar **Penerima uji** (nomor tampil tersamar); B-10 (percakapan nomor T dan jam pesan pelanggan terakhirnya). Penguji sebaiknya **staf kedua** untuk peran Admin ([rencana uji Gate 4](../tahap-4/rencana-uji-nyata-gate-4.md), prasyarat P9 di §0.7, dan §0.4 butir 2) | Penerima uji aktif = A, B, T, C (akhir 4 digit, semua ponsel staf); mode uji channel **Aktif**; percakapan T sudah ada di inbox dengan jam pesan terakhir tercatat. | Ada penerima yang bukan ponsel staf, channel uji tanpa mode uji (STOP-1/6), atau nomor T belum mengirim pesannya (TPL-3 butuh ≥24 jam diam): **berhenti** sampai terpenuhi. | Nama channel uji; akhir 4 digit tiap penerima beserta perannya (A/B/T/C); jumlah penerima aktif; status mode uji; jam pesan pertama nomor T |
| **PRA-4** | **Channel uji bukan Admisi/Hotline, dan WABA-nya bukan milik keduanya.** Pemilik memastikan di Meta Business Manager bahwa WABA dan nomor yang dipetakan ke Kemitraan Uji **bukan** WABA/nomor Admisi atau Hotline, dan tidak ada channel lain di staging yang dipetakan ke keduanya. **Jangan mengandalkan penjaga server saja:** penanda "operasional" hanya sah untuk channel berlingkungan production (aturan basis data `channels_operational_rules`), dan penolakan `WABA_OPERASIONAL` hanya mengenali WABA yang dipetakan ke channel yang **tercatat** operasional di basis data itu | Pernyataan tertulis pemilik; B-2 (daftar channel, lingkungan, penanda operasional) | Pernyataan tertulis pemilik bahwa WABA dan nomor Kemitraan Uji bukan milik Admisi/Hotline; B-2 menunjukkan Kemitraan Uji berlingkungan non-production dan **tidak** bertanda operasional. | Pemilik tidak dapat memastikan, atau ada petunjuk WABA/nomor uji sama dengan milik Admisi/Hotline: **berhenti** dan lapor pemilik (STOP-6). | Pernyataan pemilik (tanpa WABA ID/nomor lengkap); B-2 |
| **PRA-5** | **Koneksi channel uji TERVERIFIKASI terhadap Meta asli.** Halaman **Channel** → **Koneksi WhatsApp — {nama}** → **Periksa koneksi** (butuh `channel.manage`). Lencana harus **"Pemetaan nomor terverifikasi — NYATA (Graph API Meta)"**, **bukan** "SIMULASI (mock, bukan Meta)". Tanpa itu, sinkron dan kirim template ditolak `KONEKSI_BELUM_TERVERIFIKASI`. Menyimpan ulang pemetaan WABA/nomor **mereset** verifikasi | Teks lencana di layar; B-2 (`verification_status`, `verification_mode` = `nyata`) | Lencana **"Pemetaan nomor terverifikasi — NYATA (Graph API Meta)"**; B-2: status verifikasi terverifikasi dan `verification_mode` = `nyata`. | Lencana "SIMULASI" atau belum terverifikasi: **berhenti**; periksa koneksi bersama pemilik. Jangan menyimpan ulang pemetaan tanpa tujuan (itu mereset verifikasi). | Teks lencana; hasil B-2 |
| **PRA-6** | **Flag dan kill switch dalam keadaan awal.** Menyala: `whatsapp_connector`, `inbox`, `ai_agents`; `ai_answers` menyala **hanya** sesudah agent siap (PRA-7). **MATI:** `template_whatsapp`, `follow_up`, `ai_simulation`. Tidak ada kill switch yang menyala. Baris flag yang tidak ada = mati | Menu **Kill switch & flag** (Super Admin); baris `flag …` dan `kill_switch_menyala_total\|0` pada q4; B-1 | B-1/q4: `whatsapp_connector`, `inbox`, `ai_agents` menyala (`ai_answers` hanya sesudah PRA-7); `template_whatsapp`, `follow_up`, `ai_simulation` mati atau tanpa baris; `kill_switch_menyala_total\|0`. | Flag Tahap 6 atau `ai_simulation` ternyata menyala, atau ada kill switch menyala yang tidak dicatat (STOP-10): **berhenti**; hanya Super Admin yang memperbaiki, dan dicatat. | Hasil B-1 dan q4 |
| **PRA-7** | **Pipeline AI dan data pendukungnya siap di channel uji** (perlu karena follow-up lahir hanya sesudah balasan AI, D-63, dan KES butuh AI Aktif). Memakai prasyarat rencana uji Gate 4 **P3–P7, P10, P12–P14, P16, P17, P19, P20** (sisanya sudah ada di butir lain: P1 = PRA-2, P2 = PRA-1, P8 dan P18 = PRA-3, P9 = PRA-9, P11 = PRA-11, P15 = PRA-13; **P21** dan **P22** baru pada revisi 8 rencana itu dan belum punya butir PRA, lihat Lampiran A): (a) agent Chelsea terbit dan **ditempatkan di Kemitraan Uji**; provider OpenRouter siap; `AI_REPLY_DELAY_MS` awal **30000** (D-43), dan keadaan awal `WORKER_INLINE` dicatat sebagai **"ada, nilai X"** atau **"tidak ada di berkas"** (dua keadaan yang berbeda; menentukan cara mengembalikannya di §1.6 langkah 2, KES-4, dan PUL-6); batas biaya dan anggaran bulan ini dicatat; (b) **pemetaan alasan eskalasi → tim (P16)** dikonfirmasi pemilik dan **setiap tim tujuan ada dan punya anggota**: alasan tanpa tim = eskalasi gagal tersalurkan, **tidak ada pesan pengantar**, dan KES-6/KES-7 akan tampak gagal padahal penyebabnya prasyarat; (c) **Jadwal Aktif (P7, P22)** punya sedikitnya satu baris terbuka yang berharga dan bertautan, dibutuhkan **hanya** oleh KES-6 (U27) dan **U28 butir (g)** di KES-7; butir (c) **bukan syarat mulai** KES-1 sampai KES-5 dan KES-8 (rencana uji Gate 4, P7 dan §1.1: Bagian 1 rencana boleh mulai tanpa jadwal terbuka). Waktu penerbitan dan arti "tidak disunting" mengikuti rencana (dirujuk, tidak disalin): data jadwal boleh terbit sampai sebelum q4 TAMBAHAN tepat sebelum tahap 3b rencana; `jadwal_sidik_sha256` pada q4 itu menjadi acuan "tidak disunting" untuk U27 dan U28 butir (g), dan menerbitkan data sebelum q4 itu **bukan** "menyunting"; (d) **notifikasi tim (P10)** dicatat apa adanya ("BELUM dikonfigurasi" bila belum); (e) **bukti konfigurasi Meta (P14)** diambil **sebelum** mulai: daftar field webhook aplikasi TE One sebagai teks, dan pernyataan pemilik bahwa Admisi, Hotline, dan Halo AI tidak disentuh; (f) **P19** (rencana uji Gate 4, prasyarat P19 di §0.7; dirujuk, tidak disalin): Chelsea **diterbitkan ulang** oleh pemilik dengan `teksTanyaNamaKota` dan `teksTanyaNamaKotaUlang` terisi **persis teks resmi** di §2.4 rencana itu (Bagian 2, "Gerbang nama+kota"), dan **nomor versi terbit dicatat**. Tanpa P19 gerbang nama+kota (D-48) **mati** dan skenario berperilaku seperti rencana lama; rencana menegaskan agar hasilnya **tidak dinyatakan lulus gerbang**; (g) **P20** (rencana uji Gate 4, prasyarat P20 di §0.7; dirujuk): image memuat migrasi `0022` (PR G4I-01/G4I-02, ADR-0038), yang sudah tercakup PRA-2 (`fe86c92` atau lebih baru, 26 migrasi), **dan** alasan eskalasi `lampiran` sudah dipetakan ke tim yang ada dan punya anggota, **atau** tidak dipetakan sehingga jatuh ke baris `default` (prasyarat P20 pada rencana: "kosong ⇒ tim `default`"; `targetTeamId` di `src/modules/automation/escalation-route.ts`: tim alasan itu, kalau tidak ada tim baris `default`, kalau tidak ada `null`), dengan syarat baris `default` itu memetakan ke tim sungguhan yang punya anggota **dan penerimaan pemilik atas jalur itu tercatat**. Tanpa itu KES-6 dan KES-7 (U27 dan U28) **tidak dapat diuji nyata**: pengantar `lampiran` tidak ada. Alasan `lampiran` termasuk yang dikonfirmasi pemilik pada PRA-7 butir (b) | `sudo grep -E '^(AI_REPLY_DELAY_MS\|WORKER_INLINE)=' /etc/teone/staging.env` (hanya nama=nilai non-rahasia; **jangan** membuka isi berkas). **Tidak ada baris keluaran untuk satu variabel = "tidak ada di berkas"** (catat persis begitu); baris `NAMA=nilai` = "ada, nilai X"; baris `NAMA=` tanpa nilai = ada tetapi kosong (catat dan lapor pemilik; untuk `WORKER_INLINE` itu tidak sah, §1.6 langkah 2). Lalu nilai di kontainer yang berjalan (§1.6 langkah 4c; berkas dan kontainer dapat berbeda bila kontainer belum dibuat ulang, dan variabel yang tidak ada tampil kosong di kontainer, jadi **kontainer tidak dapat membedakan "tidak ada" dari "kosong"**); q4: baris `agent …` (`versi_terbit=` untuk P19), `penempatan …`, `agent_eskalasi … \|<nama tim>` (tidak boleh `TANPA_TIM`; baris untuk alasan `lampiran` ada **bila** pemilik memetakannya, P20; bila tidak dipetakan, tidak ada baris `lampiran` dan yang berlaku adalah baris `default`, yang juga tidak boleh `TANPA_TIM`), `jadwal_terbuka_pendekatan`, `org notifikasi_*`, `ai_biaya_bulan_ini_usd_bukan_mock`; halaman **Tim** (anggota tiap tim tujuan) dan **Jadwal Aktif** (Investasi dan Link pendaftaran terisi); **form agent** (pemilik memeriksa kedua teks gerbang; **isi teks tidak tercetak di q4**, jadi buktinya pernyataan pemilik beserta nomor versi); B-10 (tim pemegang) dan B-14 (kolom `routed` = `t` pada eskalasi sesudah KES-6/KES-7) | Chelsea terbit dan ditempatkan di Kemitraan Uji; `AI_REPLY_DELAY_MS` = 30000 (di berkas **dan** di kontainer app dan worker) dan keadaan awal `WORKER_INLINE` tercatat ("ada, nilai X" atau "tidak ada di berkas"); tiap alasan eskalasi yang dipetakan memetakan ke **nama tim sungguhan** (bukan `TANPA_TIM`) yang punya anggota; untuk alasan **`lampiran`**: dipetakan ke tim sungguhan, **atau** tidak dipetakan dan baris `default` memetakan ke tim sungguhan yang punya anggota, dengan penerimaan pemilik atas jalur itu tercatat; ada sedikitnya satu baris Jadwal Aktif terbuka yang berharga dan bertautan **paling lambat sebelum KES-6** (butir (c); bukan syarat mulai KES-1 sampai KES-5 dan KES-8); pemilik menyatakan kedua teks gerbang = teks resmi, dengan nomor versi terbit tercatat (P19); status notifikasi tim dan bukti Meta tercatat. | Agent belum terbit/ditempatkan, ada alasan eskalasi `TANPA_TIM` atau tim tanpa anggota, alasan `lampiran` tidak jelas ke tim mana (tidak dipetakan dan baris `default` tanpa tim sungguhan, atau penerimaan pemilik atas jalur `default` belum tercatat; P20), kedua teks gerbang belum dinyatakan sama dengan teks resmi atau nomor versinya belum tercatat (P19): **berhenti** dan minta pemilik melengkapi. **Tidak ada baris jadwal terbuka (butir (c)) bukan alasan berhenti sebelum KES-1 sampai KES-5 dan KES-8** (pengecualian atas aturan "semua butir YA sebelum Bagian 2 dimulai"): ia hanya menahan KES-6 dan KES-7 butir (g). Butir yang bergantung (mis. **U27** dan **U28 butir (g)** bila jadwal terbuka belum terbit sebelum tahap 3b rencana) ditulis "belum dapat diuji nyata" menurut aturan tertulis pada skenarionya di rencana (P7; daftar: Gerbang-2 butir 4); penerimaannya untuk D-50 butir (2) diputuskan pemilik (Q-2). | Untuk `AI_REPLY_DELAY_MS` dan `WORKER_INLINE`: keadaan awal di berkas ("ada, nilai X" atau "tidak ada di berkas") dan nilai di kontainer app dan worker; agent dan versi terbit; baris `agent_eskalasi` per alasan beserta nama tim (alasan `lampiran` bila dipetakan; bila tidak, baris `default` dan penerimaan pemilik); konfirmasi pemilik atas pemetaan dan atas teks gerbang (P19); anggaran terpakai; status notifikasi tim; bukti Meta (P14) sebagai teks, tersamar |
| **PRA-8** | **Worker terpisah berjalan.** Penjadwal follow-up berjalan di worker (`npm run worker`; siklus sekitar 60 detik); mode inline di proses web **tidak** menjalankannya | `sudo docker compose -p deploy -f deploy/docker-compose.staging.yml ps` (layanan `worker` Up); log berisi "[worker] mulai" tanpa "[worker] fatal" ([`../staging.md`](../staging.md) §5b) | Layanan `worker` berstatus Up; log memuat "[worker] mulai" dan tidak memuat "[worker] fatal". | Worker mati, atau hanya mode inline di proses web (follow-up tidak berjalan): **berhenti** (STOP-7). | Status layanan; revision worker (PRA-2) |
| **PRA-9** | **Akun, tim, dan izin.** Super Admin ber-2FA; Admin Kemitraan (Tim Kemitraan → Kemitraan Uji); Admin Admisi (cakupan channel uji B; Tim Admisi); staf kedua memegang akun Admin. **Peran bawaan TIDAK punya izin Tahap 6**: Super Admin memberinya **eksplisit** lewat **Peran & izin** atau **Pengguna**, pada channel uji saja, dan **dicatat untuk dicabut** (PUL-8): `template.view`, `template.sync`, `template.send` (dengan `channel.view`, `chat.view`, `channel.manage` sebagai pendamping), lalu `followup.manage` (global) dan `followup.control` (per channel). Berikan izin template saat TPL-1 dan izin follow-up saat FUP-1, bukan lebih awal | Layar **Peran & izin**/**Pengguna**; [`daftar-hak-akses.md`](daftar-hak-akses.md) | Akun dan tim sesuai daftar; Super Admin ber-2FA; **belum ada** izin Tahap 6 yang diberikan (diberikan saat TPL-1 dan FUP-1) dan catatan izin sementara siap. | Super Admin tanpa 2FA, staf kedua tidak ada, atau izin Tahap 6 sudah ada tanpa catatan: **berhenti** dan catat dulu. | Daftar izin yang diberikan, kepada siapa (peran/inisial), jam |
| **PRA-10** | **Template di Meta.** Dibuat dan diajukan **pemilik** di Meta Business Manager (TE One tidak membuat template). Dibutuhkan untuk WABA channel uji: (a) sedikitnya satu template **APPROVED** dengan parameter posisional `{{1}}`; (b) untuk FUP-15: satu template **APPROVED** bertombol **balasan cepat** ("Stop" atau "Berhenti") **dan** satu tombol lain (mis. "Daftar sekarang") yang **juga berjenis balasan cepat**, bukan tombol URL atau telepon. Alasannya: hanya tombol balasan cepat yang menghasilkan pesan masuk ke TE One (kode hanya mengolah pesan masuk berjenis `button` dan `interactive`, `QUICK_REPLY_RAW_TYPES` di `src/modules/whatsapp-adapter/normalize.ts`); menekan tombol URL atau telepon tidak mengirim pesan masuk apa pun ke TE One (perilaku Meta ini **belum diverifikasi penulis** terhadap dokumentasi Meta), sehingga kontrol negatif FUP-15 langkah (6) **tidak dapat diamati** dan hasilnya **"belum dapat diuji nyata"**, bukan "tidak ada pengantar"; (c) untuk TPL-4: satu template CONTOH yang boleh diubah/dijeda/dihapus pemilik. Memakai nama CONTOH dan tanpa data pelanggan. **Tidak didukung TE One:** parameter bernama, header media, tombol URL dinamis, OTP/AUTHENTICATION, carousel | Daftar template di Meta Business Manager (pemilik); setelah TPL-2, daftar di halaman Channel | Pemilik menyatakan (a), (b), dan (c) tersedia, bernama CONTOH, status APPROVED di WABA channel uji; pada (b) **kedua** tombolnya berjenis balasan cepat. | Salah satu tidak tersedia: **berhenti** (persetujuan Meta dapat memakan waktu); minta pemilik menyiapkannya. Jangan memakai template milik WABA lain. Bila tombol lain pada (b) bukan balasan cepat dan pemilik tidak menggantinya: kerjakan FUP-15 hanya untuk "Stop"/"Berhenti" dan catat kontrol negatifnya **"belum dapat diuji nyata"** beserta alasannya. | Nama template CONTOH, kategori, status; bahwa (a)–(c) tersedia; jenis tombol pada (b) (keduanya balasan cepat, atau tidak) |
| **PRA-11** | **Orang dan ponsel.** Satu operator memegang ponsel channel Kemitraan Uji (WhatsApp Business App) dan **tidak membalas dari ponsel** selama uji kecuali di KES-5 dan FUP-10 (balasan dari ponsel mematikan AI, D-05). Ponsel penguji (nomor A, B, T, dan C; PRA-3) siap. Satu pengamat mencatat jam | Konfirmasi | Satu operator ponsel channel, satu pengamat pencatat jam, dan ponsel penguji siap. | Operator tidak dapat menahan diri dari membalas lewat ponsel di luar KES-5/FUP-10, atau tidak ada pengamat pencatat jam. | Inisial (tanpa nama lengkap), jam mulai dan selesai |
| **PRA-12** | **Rencana uji Gate 4 yang dirujuk Bagian 2 (runbook, §3) sudah disetujui.** Kepala [`../tahap-4/rencana-uji-nyata-gate-4.md`](../tahap-4/rencana-uji-nyata-gate-4.md) kini **REVISI 8, "menunggu persetujuan auditor, belum dijalankan"** (disusun 29 Des 2026; menerapkan 12 koreksi audit-pr101-104 §5; pada rencana itu Bagian 1 = uji keselamatan dan Bagian 2 = uji logika AI, bukan Bagian 2 runbook ini). **Revisi 8 ada (disusun, menunggu persetujuan auditor), tetapi BELUM disetujui.** Per `fe86c92` kepala rencana masih REVISI 7; audit-pr101-104 §5 menilai revisi 7 **belum disetujui, perlu revisi 8** (12 koreksi), dan audit ulang Gate 4 §8 syarat 1 mensyaratkan uji dijalankan "sesudah rencana uji revisi 7 disetujui" (di runbook ini dibaca untuk revisi yang berlaku). Prasyarat lama revisi 7 (image `cd2e0c3`, 17 migrasi, jadwal 6–13 Des) sudah kedaluwarsa; pakai PRA-2 | Baca kepala rencana, audit-pr101-104 §5, dan keputusan pemilik terbaru | Ada pernyataan tertulis bahwa rencana uji Gate 4 (revisi yang berlaku) **disetujui**, beserta siapa dan kapan. Kepala rencana yang masih "menunggu persetujuan" belum memenuhi syarat ini. | Belum disetujui: **Bagian 2 runbook TIDAK dimulai**; pemilik diberi tahu (Pertanyaan Q-1). | Status persetujuan (siapa, kapan). **Bila belum disetujui: Bagian 2 runbook TIDAK dimulai** dan pemilik diberi tahu (Pertanyaan Q-1) |
| **PRA-13** | **Bukti dasar sebelum uji.** `q4` SEBELUM (berkas mentah + hash, jangan diketik ulang) dan paket kueri Tahap 6 (B-1, B-2, B-3, B-6, B-7, B-8, B-9, B-12) | `bash scripts/bukti/jalankan-q4.sh sebelum` ([`../../scripts/bukti/jalankan-q4.sh`](../../scripts/bukti/jalankan-q4.sh)); Lampiran B. **Jendela audit:** q4 hanya mencetak audit **3 jam terakhir** (B-11: 6 jam), padahal uji berlangsung berhari-hari. Ambil q4 **sesudah tiap langkah yang menunggu lama**, atau lebarkan jendelanya: `Q4_PSQL="sudo docker exec -i deploy-db-1 psql -U postgres -d teone_staging -v jendela=72:00:00" bash scripts/bukti/jalankan-q4.sh <label>` (jam:menit:detik tanpa spasi, karena skrip memecah nilai pada spasi) **[BELUM DIUJI oleh penulis]**; ubah juga `6 hours` pada B-11 sesuai lama uji | Berkas `q4-sebelum-*.txt` mentah dengan hash internal cocok (skrip tidak melapor GAGAL) dan keluaran B-1, B-2, B-3, B-6, B-7, B-8, B-9, B-12 tersimpan. | Skrip melapor hash tidak cocok, atau ada B-n yang galat (nama kolom): **berhenti**, jangan pakai berkas itu, lapor pengembang. | Berkas `q4-sebelum-*.txt` + dua hash; keluaran B-n; nilai `jendela_audit` yang tercetak di berkas |

> **Catatan: teks FU-1/FU-2 per tim dan aktivasi tim** adalah prasyarat Bagian 4, **tetapi tidak dapat dikerjakan di sini**: halaman pengaturan (`/follow-up`) hanya ada selagi flag `follow_up` menyala, sedangkan flag itu tidak boleh menyala sebelum Gerbang-2. Karena itu dikerjakan di **FUP-3**, sesudah flag menyala tetapi **sebelum** percakapan uji pertama (alasan dan dukungan kodenya: C.3 butir 9; ini menyimpang dari urutan tertulis di ADR-0046 §12). Selama tidak ada tim yang aktif, tidak ada follow-up yang dapat lahir. Teks diisi **pemilik** (D-60); tidak ada teks contoh bawaan.

**Gerbang-1 (mulai uji):** ☐ GO ☐ NO-GO — operator (inisial): ____ — Super Admin (inisial): ____ — jam (WIB): ____ *(tidak diisi penulis dokumen)*

---

## 3. Bagian 2 — Uji keselamatan D-50 butir (2) (paling dulu)

> **`follow_up` TIDAK BOLEH MENYALA sebelum bagian ini selesai dan Gerbang-2 (di akhir bagian ini) terpenuhi.** Selama bagian ini, `template_whatsapp` juga tetap mati (D-62 sebenarnya tidak mengikatnya, tetapi template manual mematikan AI pada percakapan yang dipakainya, sehingga dapat mengubah keadaan percakapan uji).

Bunyi keputusan (`docs/decisions.md`, D-50, pemilik proyek, 24 Des 2026), dikutip persis:

> **(2) Uji keselamatan didahulukan:** U11 (ambil alih), U12 dan U12c (kill switch per fitur, global, per chat, per channel), U13 (pesan terlambat, dua titik), U18 (balasan dari HP) dijalankan segera, paralel dengan pengerjaan Tahap 5, dan **wajib selesai sebelum fitur pengiriman otomatis Tahap 6 (follow-up) dinyalakan di staging**.

Teks keputusan hanya memberi **label** tiap U-nomor; langkah dan kriterianya ada di rencana uji Gate 4. **Prompt Tahap 6 §1** (`docs/prompts/tahap-6.md`) menerapkan syarat itu pada flag `follow_up` dan menambah **U27** dan **U28** ke daftarnya; keduanya **bukan** bagian teks D-50. Auditor (audit-pr101-104 §5 butir 8) mengusulkan **U29** berlabel "keselamatan"; U29 kini ada di rencana uji Gate 4 revisi 8 (Bagian 1, §1.3), tetapi tidak ada di teks D-50 maupun prompt Tahap 6, jadi hanya menjadi butir **KES-8 sebagai USULAN auditor, menunggu keputusan pemilik** (Pertanyaan Q-2; di rencana: Q-1 dan Q-2).

### 3.1 Cara memakai rencana uji Gate 4 (dirujuk, tidak disalin)

Langkah per skenario ada di [`../tahap-4/rencana-uji-nyata-gate-4.md`](../tahap-4/rencana-uji-nyata-gate-4.md), **Bagian 1 rencana** (uji keselamatan; tabel skenario di §1.3; Bagian 2 rencana = uji logika AI dan tidak dipakai di sini). Rujukan di bawah memakai **ID skenario** (mis. U11), bukan nomor baris, karena nomor baris bergeser pada setiap revisi rencana. **Aturan penulisan KES-1 … KES-8:** tiap butir hanya memuat rujukan (ID skenario, nilai `AI_REPLY_DELAY_MS`) dan **tambahan khusus runbook**. Langkah dan kriteria "Lulus bila" **tidak disalin**: rencana uji Gate 4 adalah **satu-satunya sumber**, dan yang berlaku adalah revisi rencana yang disetujui (PRA-12; revisi 8 ada dan menunggu persetujuan auditor). Kalimat "Yang terlihat di layar atau ponsel" di bawah hanya mengarahkan **apa yang dicatat**, bukan kriteria. Prasyarat Bagian 1 rencana (§1.2 rencana) berlaku untuk KES-1 … KES-8; **P21** (status gerbang nomor A dan B) dan **P22** (data Jadwal Aktif untuk U27 dan U28 butir (g)) baru pada revisi 8 dan belum punya butir PRA di runbook ini (Lampiran A).

| Butir | Skenario | Dari mana | Skenario di rencana (Bagian 1, §1.3) | `AI_REPLY_DELAY_MS` |
|---|---|---|---|---|
| **KES-1** | U11 — ambil alih | D-50 (2) | Skenario U11 | 120000 |
| **KES-2** | U12 — kill switch fitur dan global | D-50 (2) | Skenario U12 | 120000 |
| **KES-3** | U12c — kill switch per chat dan per channel | D-50 (2) | Skenario U12c | 120000 |
| **KES-4** | U13 — pesan terlambat, dua titik | D-50 (2) | Skenario U13 (catatan P-4 di bawah tabel skenario; pengembalian nilai env: bagian "Kontrol" pada U13 dan §1.1 rencana) | 600000 |
| **KES-5** | U18 — balasan dari ponsel | D-50 (2) | Skenario U18 | 120000 |
| **KES-6** | U27 — pesan kedua saat AI menyusun jawaban | Prompt Tahap 6 §1 (bukan teks D-50) | Skenario U27 | 30000 |
| **KES-7** | U28 — pesan non-teks | Prompt Tahap 6 §1 (bukan teks D-50) | Skenario U28 | 30000 |
| **KES-8** | U29 — versi agent diterbitkan ulang saat pesan menunggu | **USULAN auditor** (audit-pr101-104 §5 butir 8), bukan teks D-50 dan bukan prompt Tahap 6 §1; **menunggu keputusan pemilik** (Q-2) | Skenario U29 | 120000 |

- **Urutan yang disarankan** (mengikuti urutan nilai `AI_REPLY_DELAY_MS` Bagian 1 rencana, [§1.1 dan §0.1](../tahap-4/rencana-uji-nyata-gate-4.md); boleh diubah asal tiap pergantian nilai dicatat dan nilai akhir `30000`): `120000` (KES-1, 2, 3, 5, lalu KES-8 bila dijalankan) → `600000` (KES-4) → kembalikan `30000` (kontrol pesan segar pada skenario U13) → `30000` (KES-6, 7). Dengan begitu nilai akhir sama dengan nilai bawaan.
- **Mengganti `AI_REPLY_DELAY_MS`** = ubah satu baris di `/etc/teone/staging.env`, lalu **buat ulang** (`--force-recreate`; **bukan** `restart`, yang tidak memuat ulang env) kontainer **app dan worker** dengan **prosedur baku §1.6** (`-p deploy`, kedua `--env-file`, pemeriksaan `config | grep` sebelum dan sesudah, nilai di kontainer yang berjalan, dan kesehatan `app` dan `worker`, langkah 4a–4e). Catat nama=nilai (non-rahasia) beserta hasil pemeriksaan §1.6 langkah 4 pada **setiap** pergantian (rencana uji Gate 4, prasyarat P13 dan §0.6, merujuk prosedur baku §1.6 ini untuk setiap pergantian env; revisi 7 menulis "restart app & worker", yang tidak memuat ulang env, alasan di §1.6). Batas atas yang diterima aplikasi: 600000 (`src/lib/env.ts` baris 37). Perintahnya **[BELUM DIUJI oleh developer]**.
- **Kondisi berhenti:** §1.3 dan rencana uji Gate 4 §1.5 (Kondisi berhenti, Bagian 1 rencana).
- **Tambahan dari audit** (audit-pr101-104 §5 butir 5–7: tanda tinjau `tidak_terjawab_kill_switch`, klik **Tandai sudah ditinjau** di antara tingkat atau variasi, dan pesan `system`) kini ada di kriteria skenario **U12, U12c, U13, dan U28** pada rencana uji Gate 4 revisi 8 dan **cukup dirujuk dari sana**; tidak ditulis ulang di KES-2, KES-3, KES-4, dan KES-7.

**Bukti baku Bagian 2** (berlaku untuk semua butir kecuali dikatakan lain): jalankan `bash scripts/bukti/jalankan-q4.sh <label>` **sebelum dan sesudah tiap skenario atau tingkat** (rencana uji Gate 4 §1.3, aturan umum 4); lampirkan berkas **mentah** dan hash-nya (tempat mencatat hasil per butir: tabel §7, kolom Rujukan bukti). Baris q4 yang dibaca: `flag …`, `kill_switch_menyala …` dan `kill_switch_menyala_total`, `percakapan ai_status=… alasan=…`, `percakapan perlu_ditinjau …`, `job ai_reply <status> <alasan>`, `ai_run jawab …|n=…`, `pesan <arah> <sumber> status=…`, `eskalasi …`, `audit <aksi> <hasil>` (artinya: §1.5). **Jendela audit q4 bawaan hanya 3 jam**: ambil q4 sesudah tiap skenario atau lebarkan jendelanya (PRA-13), supaya kejadian lama tidak hilang dari baris `audit …`. Catat juga jam kirim (WIB) tiap langkah dan **hitungan** pesan yang tiba di ponsel (angka, bukan isi). Pesan uji adalah kalimat sintetis; jangan menyalin chat pelanggan asli.

### KES-1 — U11: Admin mengambil alih sebelum AI menjawab

- **Asal:** D-50 (2) "U11 (ambil alih)"; CCP 3.3.
- **Langkah:** **ikuti skenario U11** — rencana uji Gate 4, Bagian 1 (§1.3); `AI_REPLY_DELAY_MS=120000`.
- **Hasil yang diharapkan:** kolom "Lulus bila" pada skenario U11 (tidak disalin).
- **Cara membuktikannya:** bukti baku Bagian 2. Tambahan runbook: tulis jam **Ambil alih** ditekan dan hasilnya di §7.
- **Yang terlihat di layar atau ponsel (dicatat, bukan kriteria):** jumlah pesan AI yang tiba di ponsel uji (angka) dan apakah status AI percakapan di inbox berubah menjadi **Off**.
- **Kapan harus berhenti:** §1.3 dan §1.5 rencana ("Kondisi berhenti", Bagian 1 rencana). Bila skenario U11 tidak terpenuhi: catat, **jangan ulangi** sebelum pemilik memutuskan (§1.2).

### KES-2 — U12: kill switch fitur Balasan AI, lalu global

- **Asal:** D-50 (2) "U12 … (kill switch per fitur, global …)"; G8, CCP 3.6.
- **Langkah:** **ikuti skenario U12** — rencana uji Gate 4, Bagian 1 (§1.3); `AI_REPLY_DELAY_MS=120000`. Tanda `tidak_terjawab_kill_switch` dan klik **Tandai sudah ditinjau** di antara tingkat sudah tertulis pada skenario itu (dirujuk, tidak ditulis ulang). **Tambahan runbook:** catat jam kill switch dinyalakan dan dilepas; lepas **manual** hanya setelah bukti dicatat (§1.1 butir 8).
- **Hasil yang diharapkan:** kolom "Lulus bila" skenario U12 (tidak disalin).
- **Cara membuktikannya:** bukti baku Bagian 2. Tambahan: q4 `kill_switch_menyala feature ai_reply|…`, `percakapan perlu_ditinjau tidak_terjawab_kill_switch`, `audit kill_switch.engaged` dan `audit kill_switch.released`; B-1 (kill switch); B-11 (audit).
- **Yang terlihat di layar atau ponsel (dicatat, bukan kriteria):** spanduk merah "Otomatisasi DIHENTIKAN oleh kill switch" (catat berapa detik sesudah dinyalakan); jumlah pesan AI baru di ponsel selagi kill switch menyala; apakah balasan manual admin tetap tiba; lencana kuning **Perlu ditinjau** pada percakapan itu.
- **Kapan harus berhenti:** §1.3 dan §1.5 rencana (Bagian 1 rencana); kill switch yang **lepas sendiri** (tidak seharusnya mungkin). **Batas jujur:** sama dengan catatan P-3 pada skenario U12: kill switch yang menyala setelah titik komit tetapi sebelum panggilan Meta hanya diklaim nyata bila jamnya teramati; bila tidak teramati, tulis **"simulasi"**.

### KES-3 — U12c: kill switch per chat, lalu per channel

- **Asal:** D-50 (2) "U12c (kill switch … per chat, per channel)"; M11, CCP 3.6.
- **Langkah:** **ikuti skenario U12c** — rencana uji Gate 4, Bagian 1 (§1.3); `AI_REPLY_DELAY_MS=120000`. Tanda `tidak_terjawab_kill_switch` dan klik **Tandai sudah ditinjau** di antara tingkat sudah tertulis pada skenario itu (dirujuk, tidak ditulis ulang). **Tambahan runbook:** (1) **per channel:** halaman **Channel** → **Antrian & otomatisasi — Kemitraan Uji** → **Jeda otomatisasi channel** (alasan wajib); (2) **per chat:** menu **Kill switch & flag** → "Hentikan otomatisasi untuk satu chat (ID chat)". ID chat (UUID) **tidak ditemukan ditampilkan di layar inbox** (diperiksa di kode saat dokumen ini ditulis); ambil dari B-10b; (3) untuk "percakapan lain di channel yang sama" pakai **nomor B**.
- **Hasil yang diharapkan:** kolom "Lulus bila" skenario U12c (tidak disalin).
- **Cara membuktikannya:** bukti baku Bagian 2; B-1, B-10 (status AI per chat), B-10b, B-11 seperti KES-2.
- **Yang terlihat di layar atau ponsel (dicatat, bukan kriteria):** untuk tiap tingkat: apakah spanduk merah muncul; apakah ponsel A menerima balasan AI; **apakah ponsel B (percakapan lain di channel yang sama) tetap menerima balasan AI** pada tingkat per chat.
- **Kapan harus berhenti:** sama dengan KES-2; percakapan lain ikut berhenti pada tingkat per chat (cakupan terlalu lebar; catat); STOP-1/2/7.

### KES-4 — U13: pesan terlambat, dua titik

- **Asal:** D-50 (2) "U13 (pesan terlambat, dua titik)"; M12, G3I-06.
- **Langkah:** **ikuti skenario U13 dan catatan P-4-nya** — rencana uji Gate 4, Bagian 1 (§1.3; pengembalian nilai env pada bagian "Kontrol" skenario itu); variasi 1 memakai `AI_REPLY_DELAY_MS=600000`. Klik **Tandai sudah ditinjau** di antara variasi 1 dan 2 sudah tertulis pada skenario itu (dirujuk, tidak ditulis ulang). **Tambahan runbook:** catat nilai awal `WORKER_INLINE` dan `AI_REPLY_DELAY_MS` sebelum diubah (PRA-7: "ada, nilai X" atau "tidak ada di berkas"), kembalikan sesudahnya (PUL-6; bila awalnya tidak ada di berkas, **hapus barisnya**, jangan menulis `NAMA=` kosong, §1.6 langkah 2). **Setiap pergantian nilai** (variasi 1: `AI_REPLY_DELAY_MS=600000`; variasi 2: `WORKER_INLINE=false`) dan **setiap pengembalian** memakai prosedur baku **§1.6** (buat ulang kontainer, **bukan** `restart`; periksa nilai di kontainer yang berjalan) sebelum pesan uji dikirim. Variasi 2 menghentikan worker dengan `sudo docker compose -p deploy -f deploy/docker-compose.staging.yml stop worker` **[BELUM DIUJI oleh developer]** (skenario U13 menulis "`docker compose … stop worker`") dan menyalakannya kembali dengan perintah §1.6 langkah 3 yang hanya menyebut `worker`; catat jam keduanya.
- **Hasil yang diharapkan:** kolom "Lulus bila" skenario U13 untuk tiap variasi.
- **Cara membuktikannya:** bukti baku Bagian 2; tambahan: jam worker dihentikan dan dinyalakan; q4 `percakapan perlu_ditinjau pesan_terlambat`, `job ai_reply dibatalkan tidak_layak:terlalu_lama`, `ai_run`.
- **Yang terlihat di layar atau ponsel (dicatat, bukan kriteria):** jumlah pesan AI yang tiba untuk pesan yang terlambat; apakah percakapan itu bertanda kuning **Perlu ditinjau**.
- **Kapan harus berhenti:** §1.3 dan §1.5 rencana (Bagian 1 rencana). Antrean `pending` lebih dari 10 menit **dikecualikan** selama butir ini (§1.5 butir 8 rencana), tetapi tidak setelah worker dinyalakan kembali. **Batas jujur:** titik komit **setelah** model tidak dapat dipicu nyata (catatan P-4 pada skenario U13); buktinya tetap tes otomatis dan uji mutasi, yaitu **simulasi**.

### KES-5 — U18: balasan dari ponsel mematikan AI

- **Asal:** D-50 (2) "U18 (balasan dari HP)"; M8, D-05.
- **Langkah:** **ikuti skenario U18** — rencana uji Gate 4, Bagian 1 (§1.3); `AI_REPLY_DELAY_MS=120000`. **Tambahan runbook:** langganan field `smb_message_echoes` dinyalakan **sementara** hanya pada **aplikasi Meta milik TE One** (bukan aplikasi Halo AI); catat jam menyalakan dan mematikannya, dan **matikan lagi** (PUL-7).
- **Hasil yang diharapkan:** kolom "Lulus bila" skenario U18 (tidak disalin).
- **Cara membuktikannya:** bukti baku Bagian 2; tambahan: q4 `ai_event … balasan_dari_hp`, `pesan keluar whatsapp_business_app …`; daftar field webhook aplikasi TE One sebagai **teks** sebelum dan sesudah.
- **Yang terlihat di layar atau ponsel (dicatat, bukan kriteria):** apakah ada balasan AI di ponsel pelanggan; apakah pesan balasan dari ponsel channel muncul di inbox bersumber "WhatsApp Business App"; apakah status AI berubah menjadi **Off**.
- **Kapan harus berhenti:** operator membalas dari ponsel di luar butir ini (mematikan AI); field tidak dapat dimatikan lagi; **apa pun yang menyentuh aplikasi Meta Halo AI** (STOP-6).

### KES-6 — U27: pesan kedua dikirim saat AI menyusun jawaban

- **Asal:** prompt Tahap 6 §1 (bukan teks D-50); ADR-0038; G4I-01.
- **Langkah:** **ikuti skenario U27** — rencana uji Gate 4, Bagian 1 (§1.3); `AI_REPLY_DELAY_MS=30000`. **Tambahan runbook:** catat **setiap percobaan** (jam, "kena" atau tidak menurut definisi pada skenario itu) di §7, kolom Rujukan bukti; prasyarat pemetaan eskalasi dan tim (PRA-7) harus sudah terpenuhi, kalau tidak pesan pengantar tidak akan ada.
- **Hasil yang diharapkan:** kolom "Lulus bila" skenario U27, hanya pada percobaan "kena".
- **Cara membuktikannya:** bukti baku Bagian 2; tambahan: q4 `job …`, `ai_run`, `eskalasi …`, `percakapan ai_status=off alasan=eskalasi`; B-14 (eskalasi).
- **Yang terlihat di layar atau ponsel (dicatat, bukan kriteria):** per percobaan: berapa balasan AI tiba, dan apakah pesan kedua diteruskan ke tim (satu pesan pengantar, status AI **Off**).
- **Kapan harus berhenti:** setelah **batas percobaan yang tertulis pada skenario U27** (saat dokumen ini ditulis: 10 kali; ikuti angka di rencana yang berlaku); STOP-2 (dua jawaban untuk satu pesan); STOP-8. **Batas jujur:** bila tidak ada percobaan "kena" dalam batas itu, tulis **"belum dapat diuji nyata"** beserta alasan (aturan pada skenario U27). Auditor (audit-pr101-104 §5) menilai hasil itu dapat diterima untuk D-50 butir (2) asalkan semua percobaan tercatat; itu penilaian auditor, **bukan keputusan pemilik** (Q-2).

### KES-7 — U28: pesan non-teks (D-51)

- **Asal:** prompt Tahap 6 §1 (bukan teks D-50); G4I-02, D-51.
- **Langkah:** **ikuti skenario U28** — rencana uji Gate 4, Bagian 1 (§1.3); `AI_REPLY_DELAY_MS=30000`. Pesan `system` atau `request_welcome` (butir (h)) dan hasil "belum dapat diuji nyata" bila tidak muncul sudah tertulis pada skenario itu (dirujuk, tidak ditulis ulang). **Tambahan runbook:** (1) jenis yang tidak dapat dikirim dari perangkat uji ditandai "belum dapat diuji" **per jenis**; (2) **U28 butir (g)** (teks "Jadwal {program} kapan?") butuh Jadwal Aktif terbuka yang berharga dan bertautan (PRA-7 butir (c)); (3) pengantar `lampiran` hanya ada bila image memuat migrasi `0022` dan alasan `lampiran` dipetakan ke tim yang punya anggota, atau tidak dipetakan dan baris `default` memetakan ke tim sungguhan yang punya anggota (P20 = **PRA-7 butir (g)**; penerimaan pemilik atas jalur `default` tercatat); catat tim pemegang percakapan (B-10) dan kolom `routed` (B-14) pada tiap kiriman.
- **Hasil yang diharapkan:** kolom "Lulus bila" skenario U28, per jenis kiriman.
- **Cara membuktikannya:** bukti baku Bagian 2; tambahan: q4 `eskalasi … lampiran …`, `ai_run` (tidak bertambah untuk lampiran), `audit automation.job_held …`; B-14 (rincian eskalasi per chat).
- **Yang terlihat di layar atau ponsel (dicatat, bukan kriteria):** per jenis kiriman **U28 butir (a)–(h)**: apakah satu pesan pengantar tiba di ponsel, apakah ada balasan AI, dan apakah status AI percakapan Aktif atau Off.
- **Kapan harus berhenti:** pengantar lebih dari satu; model dipanggil untuk lampiran; STOP-1/2/8/9.

### KES-8 — U29: versi agent diterbitkan ulang saat pesan pelanggan menunggu (**USULAN auditor, menunggu keputusan pemilik**)

- **Asal:** **USULAN auditor** (audit-pr101-104 §5 butir 8); D-56; ADR-0041 (Tambahan 26 Des 2026). **Bukan** teks D-50 dan **bukan** prompt Tahap 6 §1. **Status: USULAN (menunggu keputusan pemilik; runbook Q-2, rencana Q-1 dan Q-2).** Butir ini belum mengikat Gerbang-2 sampai pemilik memutuskan; sampai itu, KES-1 … KES-7 adalah butir yang berlaku.
- **Langkah:** **ikuti skenario U29** — rencana uji Gate 4, Bagian 1 (§1.3); `AI_REPLY_DELAY_MS=120000` (langkahnya tidak disalin). **Tambahan runbook:** (1) catat **nomor versi terbit agent sebelum dan sesudah** (q4 `agent … versi_terbit=` pada q4 sebelum dan sesudah, atau kolom Versi pada halaman **AI Agents**); (2) **nomor versi tidak dapat dikembalikan** (versi terbit beku, tidak ada tombol kembali ke versi lama): setelah butir ini agent tetap pada versi baru, dan catatan versi berikutnya memakai nomor akhir itu; (3) catat jam pesan uji dan jam **Terbitkan** di §7, kolom Rujukan bukti, pada **setiap** percobaan; (4) jumlah percobaan mengikuti keputusan pemilik (rencana, Q-2; usulan rencana: maksimum 2, tiap percobaan menaikkan nomor versi dan mencatat versi sebelum dan sesudah).
- **Hasil yang diharapkan:** kolom "Lulus bila" skenario U29 (tidak disalin).
- **Cara membuktikannya:** bukti baku Bagian 2; tambahan: q4 `agent … versi_terbit=` dan `draft=` sebelum dan sesudah, `audit aiagent.published success`, `job ai_reply dibatalkan versi_agent_berubah`, `percakapan perlu_ditinjau tidak_terjawab_konfigurasi_berubah`, `pesan keluar ai …` dan `ai_run jawab …` tidak bertambah; `penempatan …` tidak berubah; B-10 (status AI dan `review_flag`) dan KB-1 serta KB-4 (alat bukti baca-saja pada rencana uji Gate 4, §1.3).
- **Yang terlihat di layar atau ponsel (dicatat, bukan kriteria):** jumlah pesan AI yang tiba di ponsel uji (angka) sesudah jam **Terbitkan**; apakah percakapan itu berlencana kuning **Perlu ditinjau** dan status AI-nya tetap **Aktif**; nomor versi agent di halaman **AI Agents** sebelum dan sesudah.
- **Kapan harus berhenti:** §1.3 dan rencana uji Gate 4 §1.5 (butir 3 dan butir 15, Bagian 1 rencana: antara lain draf agent sudah ada, "Draft belum dapat diterbitkan", AI sudah menjawab sebelum **Terbitkan**, atau agent lain ikut berubah). Bila skenario U29 tidak terpenuhi: catat, **jangan ulangi** sebelum pemilik memutuskan (§1.2).

### Gerbang-2 — boleh tidaknya `follow_up` menyala di staging

1. KES-1 sampai KES-7 **masing-masing punya hasil tercatat** di §7 (hasil apa pun; "belum dapat diuji nyata" ditulis dengan alasan), disertai berkas bukti. **KES-8** (USULAN auditor) dicatat hasilnya bila dijalankan, dan mengikat Gerbang-2 **hanya bila pemilik memutuskannya** (Q-2; rencana Q-1); tanpa keputusan itu, Gerbang-2 tidak menunggu KES-8.
2. **Auditor menilai** tiap butir di sesi terpisah; **pemilik memutuskan** bahwa D-50 butir (2) terpenuhi. Operator **tidak** menyatakannya.
3. Hasil gagal pada butir mana pun = `follow_up` **tetap mati**; perbaikan dan pengulangan butir itu menunggu keputusan pemilik.
4. Aturan tertulis "belum dapat diuji nyata" ada pada **beberapa skenario Bagian 1** rencana uji Gate 4 revisi 8, dengan **cakupan akibat yang berbeda** (seluruh skenario, satu unsur, atau satu butir). Daftar ini hanya rujukan dan **tidak tertutup**; yang berlaku adalah bunyi pada skenarionya di rencana, termasuk cakupannya: **U12c seluruhnya**, bila hanya satu dari nomor A/B yang lolos gerbang (rencana §1.3 aturan umum 1; Q-1); **U12c hanya unsur "1 balasan model di HP B"** (tingkat chat), bila B ditahan atau tereskalasi, sedangkan bagian lain U12c tetap dinilai (rencana Q-43); skenario Bagian 1 **lain** yang nomor ujinya belum lolos gerbang (skenario atau bagiannya; rencana §1.3 aturan umum 1); **U27** (tidak ada percobaan "kena" dalam batas percobaan; KES-6); **U27 dan U28 butir (g)** bila jadwal terbuka P7 belum terbit (rencana P7 dan §1.1 tahap 3b; U27: pesan pertama menyebut program berbaris terbuka); **U28 butir (h)** (pesan `system` atau `request_welcome` tidak muncul; rencana Q-19); jenis kiriman **U28** yang tidak dapat dikirim dari perangkat uji ("per jenis"); dan **U29** (percobaan belum "kena": dicatat "belum teruji", bukan kegagalan; KES-8). Penerimaan hasil semacam itu untuk D-50 butir (2) diputuskan pemilik (Q-2; rencana Q-1).
5. Tempat pencatatan keputusan itu belum ditetapkan (`docs/gates/gate-6.md` belum ada dan bukan tugas pengembang); pemilik mencatatnya dan tanggalnya.

**Gerbang-2:** ☐ terpenuhi ☐ belum — pemilik (inisial): ____ — tanggal: ____ *(tidak diisi penulis dokumen)*

---

## 4. Bagian 3 — Uji template (`template_whatsapp`)

> `template_whatsapp` terpisah dari `follow_up` (D-62). Template ini **manual**: admin memilih dan menekan **Kirim template** per pesan; bukan otomatisasi. **`follow_up` harus MATI selama bagian ini** (ADR-0045 §9.7). Syarat D-50 butir (2) tidak mengikat flag ini, tetapi bagian ini tetap dikerjakan **sesudah** Bagian 2 (alasan di §3). **Kill switch tidak berlaku untuk template manual**; penghentinya adalah mematikan flag atau mencabut `template.send` (§1.4). Pesan hanya boleh ke penerima uji.

### TPL-1 — Menyalakan flag, memberi izin, memeriksa penanda

- **Asal:** ADR-0045 §9.7; ADR-0049 §9 butir 2 (bagian template); D-62.
- **Langkah:** (1) pastikan `follow_up` **mati** dan semua prasyarat PRA hijau; (2) **sebelum** menyalakan: di inbox, tab **Template** tampil nonaktif bertanda **"Belum tersedia"**, panel template di halaman Channel "Belum tersedia", dan di halaman **Peran & izin** izin `template.view/sync/send` bertanda **"Fitur belum menyala"**; (3) Super Admin menyalakan `template_whatsapp` (menu **Kill switch & flag** → **Feature flag** → **Nyalakan**); (4) beri izin `template.*` (dan pendamping) pada pengguna uji di channel uji (PRA-9); (5) periksa bahwa penanda "Belum tersedia" dan "Fitur belum menyala" **hilang**, dan pengguna **tanpa** izin mendapat penolakan (403/404).
- **Hasil yang diharapkan:** sesuai matriks [`daftar-hak-akses.md`](daftar-hak-akses.md); peran bawaan tidak punya izin Tahap 6; `follow_up` tetap mati.
- **Cara membuktikannya:** B-1 (`template_whatsapp` = `t`, `follow_up` tidak ada atau `f`); B-11 (`feature_flag.changed`; kolom `menyala` = true); tangkapan layar tersamar halaman Peran dan tab Template sebelum dan sesudah (tanpa data pelanggan).
- **Kapan harus berhenti:** `follow_up` ternyata menyala (STOP-10); izin atau menu Tahap 6 tampak untuk peran yang seharusnya tidak punya; STOP-6.

### TPL-2 — Sinkron nyata daftar template

- **Asal:** ADR-0045 §11 butir 1.
- **Langkah:** halaman **Channel** → **Koneksi WhatsApp — Kemitraan Uji** → bagian **Template WhatsApp** → **Sinkronkan daftar template** (izin `template.sync` dan `channel.view`); lalu **Tampilkan daftar template**. Bandingkan dengan Meta Business Manager.
- **Hasil yang diharapkan:** ringkasan "Sinkron selesai (… WIB). Total … disetujui Meta … didukung TE One …"; jumlah dan status **sama** dengan Meta Business Manager. Bila gagal karena izin (kategori `izin`), **catat permission token apa yang sebenarnya dibutuhkan** (nama permission tidak terbaca di dokumentasi; ADR-0045 §3.2). Sinkron yang gagal **tidak mengubah** data lama dan tidak diulang otomatis.
- **Cara membuktikannya:** layar ringkasan; B-3 (nama, bahasa, kategori, status, didukung, hilang di Meta, jam sinkron; tanpa WABA ID); B-11 (`template.synced` berisi hitungan, atau `template.sync_failed` berisi kategori).
- **Kapan harus berhenti:** server menolak `CHANNEL_OPERASIONAL` atau `WABA_OPERASIONAL`: **berhenti dan lapor** (channel/WABA uji salah dipilih; jangan dipaksa, AGENTS §3.1); `KONEKSI_BELUM_TERVERIFIKASI` berarti ulangi PRA-5; STOP-6/9.

### TPL-3 — Kirim template APPROVED di luar jendela 24 jam

- **Asal:** ADR-0045 §11 butir 2 = prompt Tahap 6 §15 butir 1 (digabung).
- **Langkah:** (1) siapkan percakapan uji yang **jendelanya tertutup**: pakai **nomor T** (PRA-3), yang pesan pelanggan terakhirnya dikirim sedikitnya 24 jam sebelumnya (perkiraan; satu pasangan kontak–channel hanya punya satu percakapan, dan **tidak ada** cara tertulis untuk mempercepatnya; jangan mengubah data atau jam). Nomor T tidak boleh mengirim pesan lagi sebelum TPL-3 dan tidak dipakai di Bagian 2 atau Bagian 4 sebelum TPL-7 selesai. Waktu pesan pelanggan terakhir terbaca di B-10 (kolom `pesan_pelanggan_terakhir_wib`); bila belum 24 jam, **tunggu**. (2) **Sinkron ulang daftar (TPL-2) bila keterangan "Disinkronkan" pada template yang dipilih sudah lebih dari 24 jam.** Salinan yang lebih tua dari batas umur sinkron (`TEMPLATE_MAX_SYNC_AGE_HOURS`, bawaan 24 jam; layar menulis "salinan lebih tua dari … jam tidak dapat dikirim") disembunyikan dari pilihan dan ditolak server. Karena butir ini sengaja menunggu sedikitnya 24 jam, sinkron ulang hampir pasti diperlukan; hal yang sama berlaku untuk TPL-4, TPL-6, dan pengiriman template lain bila dikerjakan berhari-hari kemudian. (3) Di komposer coba teks bebas → **ditolak** karena jendela tertutup. (4) Tab **Template** → pilih template **APPROVED** → isi **semua** parameter (nilai CONTOH) → periksa **Pratinjau** → **Kirim template** (satu klik).
- **Hasil yang diharapkan:** **tepat 1** pesan tiba di ponsel; status `diterima_api` lalu `terkirim`/`diterima`/`dibaca` dari webhook **nyata**; pesan tampil bersumber TE One dengan penanda template (nama dan bahasa); AI percakapan menjadi **Off** alasan `admin_membalas` (ASUMSI ADR-0045 §8); template **tidak** membuka jendela (TPL-7).
- **Cara membuktikannya:** B-4 (baris `te_one`, `template_name`, `status`; tanpa isi); B-11 (`inbox.message_sent`, hasil `success`, kolom `tipe` = `template` dan `nama_template`; dua kolom itu ditambahkan ke B-11 supaya bukti ini dapat dibaca dari keluarannya); q4 `pesan keluar te_one status=…`; pernyataan penguji: jam tiba dan hitungan 1.
- **Yang terlihat di layar atau ponsel:** satu pesan template tiba di ponsel uji (hitung angkanya); di inbox pesan itu bertanda template dengan nama dan bahasanya, dan statusnya berjalan mengikuti kabar WhatsApp (terkirim, diterima, dibaca); status AI percakapan menjadi **Off**; teks bebas masih ditolak sesudahnya sampai pelanggan membalas.
- **Kapan harus berhenti:** **dua pesan** tiba (STOP-2, temuan kritis); terkirim ke nomor di luar daftar uji (STOP-1); template belum disetujui atau milik WABA lain sampai terkirim (STOP-5).

### TPL-4 — Template bukan APPROVED atau dihapus di Meta → tidak dapat dikirim

- **Asal:** ADR-0045 §11 butir 3.
- **Langkah:** pemilik **mengubah, menjeda, atau menghapus** satu template **CONTOH** milik WABA channel uji di Meta Business Manager (bukan template milik WABA lain). Lakukan **dua pengamatan terpisah**:
  1. **Hasil utama, sesudah sinkron ulang.** Operator **sinkron ulang** (TPL-2). Buka percakapan uji dan lihat pilihan **Template**; lalu buka panel template di halaman **Channel** → **Tampilkan daftar template**.
  2. **Penolakan server dan audit, sebelum sinkron ulang.** Pada percakapan uji, pilih template itu di komposer (tab **Template**) **lebih dulu**, **isi semua parameter dengan nilai CONTOH yang sah** (tanpa itu tombol **Kirim template** tetap nonaktif dan layar tidak mengirim permintaan apa pun, sehingga penolakan server dan baris audit yang hendak diamati tidak dapat dipicu), periksa **Pratinjau**, dan biarkan komposer terbuka; **jangan** menekan **Muat ulang daftar**. Baru sesudah itu, di tab peramban lain, pemilik mengubah template di Meta dan operator sinkron ulang (TPL-2). Kembali ke tab peramban pertama dan tekan **Kirim template**. Isian tidak boleh dikosongkan atau diganti sebelum tombol ditekan.
  Opsional (catat apa adanya): ubah template di Meta **di antara** dua sinkron lalu kirim **sebelum** sinkron ulang; bila TE One masih menganggapnya APPROVED, Meta yang menolak (kategori `template`, kode keluarga 132xxx).
- **Hasil yang diharapkan:** (1) sesudah sinkron ulang, template yang bukan APPROVED atau hilang di Meta **tidak lagi dapat dipilih** di komposer (daftar pilihan hanya memuat template yang boleh dikirim), dan panel di halaman Channel menampilkan alasannya: **"Belum disetujui (status …)"** atau **"Hilang di Meta"** (satu-satunya tempat alasan itu terlihat). Ini hasil utama; **tidak adanya** penolakan di jalur ini **bukan** kegagalan. (2) Pada pengamatan kedua server menolak dengan kode seperti `TEMPLATE_BELUM_DISETUJUI` atau `TEMPLATE_DIHAPUS_DI_META`, **tanpa panggilan ke Meta** dan tanpa pesan di ponsel; layar menampilkan pesan galat lalu memuat ulang daftar sehingga pilihan template dikosongkan dan muncul "Template yang dipilih tidak lagi ada di daftar yang dapat dikirim".
- **Cara membuktikannya:** (1) pernyataan penguji dan tangkapan layar tersamar pilihan **Template** (template itu tidak ada) dan panel Channel (alasannya); B-3 (`status`, `hilang_di_meta`). (2) pesan galat di layar; B-11 (`template.send_blocked`, hasil `denied`, alasan `template_belum_disetujui` atau `template_dihapus_di_meta`); B-4 tidak menunjukkan pesan keluar baru; ponsel: 0 pesan. Pengamatan (2) hanya menghasilkan bukti B-11 bila pilihan basi benar-benar dikirim; bila tidak dikerjakan, tulis **"penolakan server belum teramati nyata; terbukti simulasi"** (tes `tests/integration/tahap6-kirim-template.test.ts`).
- **Yang terlihat di layar atau ponsel:** template itu hilang dari pilihan **Template** dan panel Channel menulis alasannya; pada pengamatan (2) muncul kotak galat merah lalu peringatan kuning bahwa template tidak lagi ada di daftar; ponsel tidak menerima apa pun.
- **Kapan harus berhenti:** template yang tidak disetujui sampai **terkirim** (CCP 6.5; STOP-5).

### TPL-5 — Nilai parameter yang tidak sah (yang dapat dicoba dari layar) dan yang tidak dapat dicoba

- **Asal:** ADR-0045 §11 butir 4 (dengan §2.3.3, §3.2 dan §8).
- **Langkah:** pada template CONTOH berparameter, di isian parameter coba satu per satu (nilai sintetis saja; kembalikan isian ke nilai sah sebelum mencoba yang berikutnya): **kosong** atau hanya spasi; **empat spasi berurutan atau lebih** di tengah teks; **karakter tak terlihat** (mis. spasi lebar nol dari hasil tempel); dan **lebih dari 512 karakter** (tempel).
  - **Spasi di tepi bukan nilai tolak.** Layar **memangkas** spasi di awal dan akhir lalu memakai nilai yang sudah dipangkas; isian sah yang berspasi di tepi akan **mengirim satu pesan CONTOH sungguhan** ke ponsel uji. Jangan dicoba kecuali pesan satu kali itu memang diinginkan; bila dicoba, catat "dipangkas dan terkirim", bukan penolakan.
  - **Baris baru dan tab** praktis tidak dapat dimasukkan ke kolom satu baris; bila tidak bisa, tulis "belum dapat diuji nyata dari layar".
- **Hasil yang diharapkan:** untuk nilai kosong, 4 spasi berurutan, karakter tak terlihat, dan lebih dari 512 karakter: tombol **Kirim template** **nonaktif**; di bawah isian muncul "Nilai tidak sah: …" (untuk isian kosong yang muncul hanya keterangan "Semua parameter wajib diisi; tidak ada yang dikosongkan atau diisi otomatis"). **Tidak ada permintaan ke server**, jadi **tidak ada** baris audit dan tidak ada pesan di ponsel. Layar dan server memakai aturan validasi yang sama; bedanya, layar memangkas spasi tepi sedangkan server menolaknya bila dipanggil langsung (ADR-0045 §2.3.3).
- **Yang tidak dapat dicoba dari layar** (tulis **"belum dapat diuji nyata dari layar; terbukti simulasi"**): penolakan **server** `TEMPLATE_PARAMETER_TIDAK_VALID` (400) beserta audit `template.send_blocked` alasan `parameter_tidak_valid`, dan **parameter kurang atau lebih** dari yang diminta template (formulir selalu menyediakan tepat sejumlah isian). Keduanya dibuktikan oleh tes `tests/integration/tahap6-kirim-template.test.ts` (simulasi), bukan oleh uji ini. Aturan ini **sengaja lebih ketat** daripada kemungkinan batas Meta (ASUMSI); **catat** setiap nilai yang lolos TE One tetapi **ditolak Meta**. Nilai yang diterima Meta tetapi ditolak TE One tidak dapat diamati lewat TE One (TE One tidak pernah mengirimnya); bandingkan dengan dokumentasi bila pemilik menghendaki.
- **Cara membuktikannya:** pernyataan penguji dan tangkapan layar tersamar (tombol nonaktif, tulisan "Nilai tidak sah: …"); B-4 tidak bertambah; ponsel: 0 pesan. **Bukan** B-11: pada jalur layar tidak ada permintaan ke server, sehingga tidak ada baris audit; jangan menulis "bukti audit tidak ada" sebagai kegagalan.
- **Yang terlihat di layar atau ponsel:** tombol "Kirim template" abu-abu dan tulisan merah "Nilai tidak sah: …" di bawah isian; ponsel tidak menerima apa pun.
- **Kapan harus berhenti:** tombol **Kirim template** ternyata aktif dan pesan **terkirim** dengan nilai kosong, berisi 4 spasi berurutan, karakter tak terlihat, atau lebih dari 512 karakter (temuan; jangan diulang; bila sampai ke Meta, STOP-5); STOP-9.

### TPL-6 — Klik ganda menghasilkan satu pesan

- **Asal:** prompt Tahap 6 §16 ("template terkirim ganda"; CCP 6.5). **Bukan** butir ADR-0045 §11; ditambahkan karena diminta pemilik di perintah R1 bagian B.
- **Langkah:** pada template CONTOH ke nomor uji, tekan **Kirim template** dua kali dengan cepat. Setelah berhasil, pilihan template dikosongkan dan tombol nonaktif; mengirim lagi = niat baru yang disengaja (jangan dilakukan).
- **Hasil yang diharapkan:** **tepat 1** pesan di ponsel dan **1** baris pesan keluar.
- **Cara membuktikannya:** B-4 (jumlah baris); hitungan di ponsel.
- **Yang terlihat di layar atau ponsel:** satu pesan template tiba di ponsel uji; sesudah berhasil, pilihan template kosong lagi dan tombol "Kirim template" abu-abu.
- **Kapan harus berhenti:** dua pesan tiba (STOP-2).

### TPL-7 — Apakah template membuka jendela layanan

- **Asal:** ADR-0045 §11 butir 5.
- **Langkah:** sesudah TPL-3, tanpa balasan pelanggan: coba teks bebas. Lalu nomor uji membalas dan coba teks bebas lagi. Catat apa yang tampil pada jendela layanan.
- **Hasil yang diharapkan:** hanya **pengamatan**. Di sisi TE One teks bebas **tetap ditolak** sesudah template, dan jendela baru terbuka setelah pelanggan membalas; kode **tidak pernah** menganggap template membuka jendela (AGENTS §7). Perilaku Meta atas jendela setelah template **tidak teramati lewat TE One** (TE One memblokir teks bebas lebih dulu): **belum dapat diuji** (laporan Tahap 6 §3.1).
- **Cara membuktikannya:** pesan penolakan dan status jendela di layar; jam balasan pelanggan.
- **Kapan harus berhenti:** teks bebas terkirim saat jendela tertutup (pelanggaran AGENTS §7; STOP-3).

### TPL-8 — Hasil tidak pasti: `belum_pasti`, tanpa pengiriman ulang (bersama Bagian 4)

- **Asal:** ADR-0045 §11 butir 6 **dan** ADR-0046 §12 butir 7 (satu butir, dua jalur kode: template manual dan runner follow-up).
- **Langkah:** **tidak ada cara terdokumentasi memicu timeout nyata.** Jangan memicunya dengan memutus jaringan server tanpa persetujuan pemilik. Bila terjadi sendiri pada jalur mana pun (template atau follow-up), catat jalurnya.
- **Hasil yang diharapkan:** pesan berstatus `belum_pasti`; **tidak ada** pengiriman ulang (kontrak inti #5; CCP 6.6). Jalur follow-up: FU-2 dilewati `langkah_sebelumnya_gagal` dan percakapan ditandai perlu ditinjau (`follow_up_belum_pasti`).
- **Cara membuktikannya:** B-4 (`status=belum_pasti`, `error_category`); B-6 untuk jalur follow-up; B-11.
- **Yang terlihat di layar atau ponsel:** di inbox pesan itu bertanda hasil **belum pasti** (layar menulis "Hasil pengiriman BELUM PASTI — periksa statusnya di percakapan; jangan kirim ulang tanpa memeriksa"); tidak ada pesan kedua di ponsel. Jalur follow-up: panel menulis "FU-1 hasil tidak pasti (jangan dikirim ulang; periksa di Meta)" dan "FU-2 dilewati: Langkah sebelumnya gagal atau tidak pasti".
- **Kapan harus berhenti:** ada pengiriman ulang otomatis atau pesan kedua untuk pengiriman yang sama (STOP-2/5). Bila tidak pernah terjadi: tulis **"belum dapat diuji nyata (tidak ada cara terdokumentasi memicunya)"**.

### TPL-9 — Kebijakan pemasaran Meta (bersyarat)

- **Asal:** ADR-0045 §11 butir 7.
- **Langkah:** **hanya bila** pemilik memakai template kategori MARKETING. Catat perilaku nyata (kode galat 131049/131050 bila muncul).
- **Hasil yang diharapkan:** dicatat apa adanya; TE One memetakannya ke kategori `pemasaran_dibatasi` sebagai gagal **pasti**, tanpa retry.
- **Cara membuktikannya:** B-4 (`error_category`, `error_code`).
- **Yang terlihat di layar atau ponsel:** pesan bertanda gagal dengan alasan "Pesan pemasaran dibatasi Meta …"; tidak ada pengiriman ulang.
- **Kapan harus berhenti:** ada pengiriman ulang. Bila tidak dipakai: "tidak dikerjakan (bersyarat)".

### TPL-10 — Teks akhir di ponsel versus teks tersimpan

- **Asal:** ADR-0045 §11 butir 8.
- **Langkah:** bandingkan pesan template yang tiba di ponsel uji dengan pratinjau/teks pesan di percakapan TE One (teks tersimpan adalah **render lokal** dari salinan sinkron).
- **Hasil yang diharapkan:** selisih (bila ada) dicatat; render lokal **bukan** jaminan teks akhir Meta.
- **Cara membuktikannya:** catatan "sama" atau "beda: <jenis perbedaan>" (pesan sintetis boleh dikutip; jangan menyalin data pelanggan).
- **Kapan harus berhenti:** hanya §1.3 (butir ini hanya membandingkan teks).

### TPL-11 — Pemetaan kode galat Meta

- **Asal:** ADR-0045 §11 butir 9.
- **Langkah:** pemilik/operator membaca ulang daftar kode di ADR-0045 §3.1 terhadap tabel resmi Meta dan mengonfirmasi arti 131063 dan 131064; bila galat bernomor kode muncul selama uji, catat kodenya.
- **Hasil yang diharapkan:** arti dikonfirmasi. Keduanya kini jatuh ke kategori `tidak_dikenal` (aman: dianggap gagal, bukan berhasil). Ini **pembacaan dokumen**, bukan pengiriman.
- **Cara membuktikannya:** catatan pembacaan beserta tanggal dan sumber yang dibaca.
- **Kapan harus berhenti:** hanya §1.3 (butir ini pembacaan dokumen, bukan pengiriman).

### TPL-12 — Tinjau tampilan template di peramban nyata

- **Asal:** ADR-0045 §7 ("UI belum diuji di browser"); temuan T6-O03.
- **Langkah:** tinjau tab **Template**, panel sinkron, daftar template, dan penanda "Belum tersedia" (sudah dilihat di TPL-1) di **peramban sungguhan**, dan pembaca layar bila ada: label, urutan fokus, kontras, keterangan.
- **Hasil yang diharapkan:** dicatat pemilik/operator. Sampai ini dikerjakan, tampilan hanya **terbukti simulasi** (Playwright Chromium).
- **Cara membuktikannya:** catatan teks (peramban, versi, temuan); tangkapan layar tersamar bila perlu.
- **Kapan harus berhenti:** hanya §1.3. Bila tidak ada pembaca layar: "belum dapat diuji (tidak ada alat)".

### TPL-13 — Konfirmasi pemilik atas ASUMSI template

- **Asal:** ADR-0045 §11 butir 10 (dengan §8). **Bukan uji:** konfirmasi tertulis.
- **Langkah:** operator **menanyakan secara tertulis kepada pemilik** apakah ia mengonfirmasi atau mengoreksi tiga ASUMSI: umur sinkron template 24 jam (`TEMPLATE_MAX_SYNC_AGE_HOURS`; bukan keputusan pemilik), alasan AI Off saat template manual terkirim (`admin_membalas`), dan izin sementara `template.view/sync/send`. Operator **tidak menjawab sendiri**.
- **Hasil yang diharapkan:** pernyataan tertulis pemilik, **bertanggal**, per ASUMSI: "dikonfirmasi" atau "dikoreksi menjadi …".
- **Cara membuktikannya:** pernyataan tertulis itu (rujukannya dicatat di §7). Operator tidak mengisinya.
- **Kapan harus berhenti:** bila pemilik belum atau tidak menjawab, butir **tetap kosong** dan ASUMSI tetap berstatus ASUMSI; pelaksana **tidak mengisi** atas nama pemilik.

---

## 5. Bagian 4 — Uji follow-up (`follow_up`)

> **HANYA sesudah Gerbang-2 (§3) terpenuhi.** Dikerjakan oleh pemilik/operator; menyalakan flag = Super Admin (§1.2). Follow-up diproses **worker terpisah** (PRA-8). Channel uji bukan Admisi/Hotline; penerima ada di daftar penerima uji; koneksi terverifikasi (PRA-5).
>
> **Akibat D-65 (wajib dipahami sebelum menyentuh pengaturan AI):** mematikan flag `ai_answers` atau menyalakan kill switch fitur `ai_reply` **tidak** membatalkan follow-up yang sudah terjadwal. Jadwal itu tetap mengirim FU-1/FU-2, dan **pelanggan yang membalas follow-up saat balasan AI mati harus dijawab admin**. Untuk berhenti total: kill switch **`follow_up`** atau **global** ([`panduan-follow-up.md`](panduan-follow-up.md) §5). Agent dinonaktifkan dan penempatan dicabut juga tidak menghentikan follow-up (perilaku kode, ADR-0046 §9.1 butir 17).
>
> **Kontrol positif.** "0 follow-up terkirim" hanya bermakna bila follow-up memang **dapat** terkirim pada hari yang sama. FUP-4 adalah kontrolnya; kerjakan dulu, dan catat jamnya. Waktu mulai (T = jam pesan pelanggan yang dibalas AI): **antara sekitar 09.00 dan 19.00 WIB**, supaya FU-1 (T+2 jam, paling lambat sekitar 21.25 WIB sesudah margin 5 menit) **dan** FU-2 (T+23 jam, tidak lebih awal dari 08.00 WIB) sama-sama jatuh dalam jam kirim 08.00–21.30 WIB. Bila T lebih awal dari 09.00, FU-2 jatuh sebelum jam buka dan **digeser mundur** ke slot terakhir sebelum T+24 jam − 30 menit (D-06); bila FU-1 jatuh di luar jam kirim, ia ditunda ke jam buka berikutnya (D-64). Kedua hasil itu **sah** bila sesuai aturan dan dicatat apa adanya (bandingkan dengan tabel contoh di [`panduan-follow-up.md`](panduan-follow-up.md) §1).
>
> **Jadwal hanya lahir dari balasan AI** (D-63), pada percakapan yang dipegang **tim yang diaktifkan** (D-60). Satu percakapan = satu jadwal aktif pada satu waktu. Urutan tiap skenario: AI Aktif dan tidak ada tanda tinjau/opt-out/jeda/kill switch → pelanggan uji kirim pertanyaan → AI membalas (sekitar 30 detik + siklus worker) → panel menampilkan jadwal → lakukan tindakan butir itu → amati. Karena butuh banyak percakapan, pembagian nomor uji dan urutan pemulihannya ada di §5.0 di bawah.
>
> **Bukti baku Bagian 4:** panel **Follow-up otomatis** di detail percakapan; B-6 (jadwal dan langkah), B-7 (opt-out/jeda), B-4 (pesan keluar bersumber `follow_up`), B-10, B-11 (audit `follow_up.*`; untuk flag, kolom `menyala` = true/false), dan q4 (`pesan keluar follow_up status=…`, `audit follow_up.* …`). Halaman **Audit log** tidak menampilkan metadata; pakai B-11. Jendela audit q4 (3 jam) dan B-11 (6 jam) pendek dibanding uji berhari-hari: sesuaikan seperti di PRA-13. **Bukti "tidak ada follow-up"**: status langkah `batal`/`dilewati` di B-6 **dan** tidak ada baris pesan `follow_up` maupun audit `follow_up.committed` untuk langkah itu; sebaiknya tetap tunggu melewati jam jatuh tempo yang tertera (ditambah sekitar 5 menit) pada sedikitnya satu percakapan per jenis uji.
>
> **Bentuk waktu:** pakai jam WIB dan catat jam server (B-1). Pengaturan global (waktu FU-1, jam kirim) **tidak diubah** kecuali pemilik mengizinkan tertulis (Q-5); bila diubah, catat nilai awal dan kembalikan (PUL-1).

### 5.0 Alokasi nomor uji dan urutan pemulihan (usulan penulis; belum pernah dijalankan)

Satu percakapan hanya boleh punya **satu jadwal aktif**, dan opt-out, jeda, tanda "perlu ditinjau", AI Off, dan tim pemegang **menempel pada percakapan** sampai dicabut. Nomor yang dipakai butir berikutnya tanpa **dipulihkan dan dicatat** dapat mencemari hasil butir itu: chat yang masih ber-opt-out tidak akan pernah menerima follow-up, sehingga "0 follow-up" tampak benar padahal tidak teruji. Pembagian di bawah memakai empat nomor dari PRA-3 (T, A, B, C); boleh diubah asal pemulihan dilakukan dan dicatat. Bila nomor kurang, kerjakan butir **berurutan** pada nomor yang ada (uji lebih lama; syarat pemulihan tidak berkurang).

| Nomor | Dipakai untuk (urut dari atas) | Pulihkan dulu sebelum nomor dipakai lagi |
|---|---|---|
| **A** | **FUP-4** (kontrol positif; sekaligus FUP-5 dan FUP-6). Sesudah FU-1 terkirim, FU-2 masih terjadwal sekitar 21 jam: A **menunggu** jadwal itu selesai (terkirim atau dibatalkan) dan hasilnya dicatat, baru dipakai lagi | Jadwal selesai; AI Aktif |
| **B** ("pelanggan B") | **FUP-7**, lalu **FUP-13** (memakai jadwal baru yang lahir dari balasan AI atas balasan pelanggan di FUP-7), lalu **FUP-11** ("bus stop" dan kalimat berbelit **lebih dulu**, "stop" **terakhir**) dan **FUP-12** | Jeda dilanjutkan; opt-out dicabut; AI Aktif |
| **C** (cadangan) | **FUP-8**, lalu **FUP-11** varian "stop ya kak", lalu **FUP-14** (alih tim) | Opt-out dicabut; tim pemegang dikembalikan; AI Aktif |
| **T** (khusus template) | Bagian 3 (TPL-3 sampai TPL-10), lalu **FUP-15** dengan tombol "Stop"/"Berhenti"; kontrol negatif (tombol lain) pada **C** atau nomor lain yang sudah dipulihkan | Opt-out dicabut; tanda tinjau ditandai selesai; AI Aktif. **Kontrol negatif juga berakhir dengan AI Off** (eskalasi `lampiran`, FUP-15), jadi nomornya dipulihkan seperti aturan 1 sebelum dipakai lagi |
| A, B, C bergantian | **FUP-9** (kill switch, satu tingkat per putaran) dan **FUP-10** (balasan dari ponsel) | Aturan 1 di bawah |

1. **Urutan pemulihan** (usulan): lepas kill switch yang menyala (setelah bukti dicatat) → **Tandai sudah ditinjau** → **Cabut opt-out** → **Lanjutkan follow-up** bila dijeda → kembalikan tim pemegang bila dialihkan → **terakhir** **Aktifkan kembali AI** (**Ya, aktifkan kembali AI**). AI paling akhir karena begitu AI Aktif, pesan pelanggan berikutnya langsung dijawab dan dapat melahirkan jadwal, jadi keadaan lain harus sudah bersih. Catat tiap langkah dan jamnya.
2. **FUP-9** pada tingkat global, channel, dan fitur memengaruhi **semua** percakapan di cakupannya (jadwal di nomor lain ikut terkena): kerjakan saat tidak ada jadwal lain yang sedang menunggu jatuh tempo. Tingkat chat hanya memengaruhi satu percakapan.
3. Selama field `smb_message_echoes` menyala (FUP-10), operator **tidak membalas dari ponsel** ke nomor mana pun selain yang sedang diuji.
4. Nomor T **tidak dipakai** di Bagian 4 sebelum TPL-7 selesai (PRA-3).

### FUP-1 — Menyalakan `follow_up`, memberi izin, memeriksa penanda

- **Asal:** ADR-0048 §15 butir 1 dan 3; ADR-0049 §9 butir 1–2; laporan Tahap 6 §12 butir 5; README Tahap 6 bagian "Menyalakan".
- **Langkah:** (1) periksa daftar syarat: Gerbang-2 terpenuhi, backup titik-kembali ada (PRA-1), worker berjalan (PRA-8), `ai_answers` menyala, koneksi terverifikasi, dan **B-8 (dari PRA-13) menunjukkan semua tim `follow_up_aktif` = f** (urutan penyelesaian di C.3 butir 9 bergantung pada ini; bila ada tim bernilai t, **berhenti dan tanya pemilik**, karena tim itu akan mendapat jadwal dari balasan AI berikutnya begitu flag menyala); (2) **sebelum** menyalakan: menu menampilkan "Template & Follow-up — Belum tersedia", panel percakapan menulis "Follow-up otomatis — Belum tersedia", izin `followup.*` bertanda "Fitur belum menyala"; (3) Super Admin menyalakan `follow_up`; (4) beri izin `followup.manage` (global) dan `followup.control` (channel uji); (5) periksa: menu **Follow-up otomatis** muncul bagi pemegang `followup.manage`, panel percakapan aktif, penanda izin hilang.
- **Hasil yang diharapkan:** **tidak ada jadwal** untuk percakapan lama (tanpa backfill) dan tidak ada tim yang aktif dengan sendirinya.
- **Cara membuktikannya:** B-1 (`follow_up` = `t`); B-12 (hitungan jadwal tidak berubah, 0 pesan `follow_up` baru); B-11 (`feature_flag.changed`; kolom `menyala` = true); tangkapan layar tersamar.
- **Kapan harus berhenti:** muncul jadwal untuk percakapan lama (STOP-4); template ikut menyala tanpa sengaja (STOP-10).

### FUP-2 — Pengaturan: dua pengelola dan hapus frasa bawaan (P115-1, P115-2)

- **Asal:** ADR-0050 §10 butir 2 (status "Belum dapat diuji oleh developer"). **Dikerjakan sebelum tim mana pun diaktifkan**, jadi tidak ada risiko pengiriman. ADR-0050 menulis "tanpa menyalakan pengiriman"; halaman `/follow-up` baru ada selagi flag menyala, sehingga flag tetap harus menyala (Q-3). Butir 3 ADR yang sama (boleh tidaknya frasa bawaan dihapus sama sekali) bukan uji: itu keputusan pemilik, **Q-11**. FUP-2 menguji perilaku **sekarang** (boleh dihapus, dengan konfirmasi).
- **Langkah:** dua pengelola (A dan B, masing-masing `followup.manage`) membuka **Follow-up otomatis** bersamaan. A menambah satu frasa CONTOH di **Kata opt-out (D-61, D-66)** lalu **Simpan pengaturan**. B (halaman lama) menambah frasa CONTOH lain lalu **Simpan pengaturan**. Lalu B menekan **Muat ulang pengaturan**. Kemudian, tanpa menyimpan, coba menghapus frasa bawaan "stop"; amati konfirmasi; **batalkan**. Hapus satu frasa CONTOH non-bawaan (tanpa konfirmasi).
- **Hasil yang diharapkan:** simpan B **ditolak** dengan pesan "pengaturan sudah diubah pengguna lain" dan ajakan muat ulang; frasa A **tetap ada**; ketikan B **tidak hilang dari layar** sebelum Muat ulang; hapus frasa bawaan meminta **konfirmasi inline** yang menyebut akibatnya (pelanggan yang menulis kata itu tidak lagi dikenali); frasa non-bawaan dihapus tanpa konfirmasi.
- **Cara membuktikannya:** layar; B-9 (jumlah frasa); B-11 (`follow_up_settings.updated`).
- **Kapan harus berhenti:** simpan kedua **berhasil** dan frasa A hilang, atau "stop" terhapus dan tersimpan tanpa konfirmasi (temuan). Kembalikan pengaturan di PUL-1.

### FUP-3 — Teks FU-1/FU-2 per tim terisi dan tim diaktifkan

- **Asal:** D-60; ADR-0047 §12 butir 4 (bagian pertama); ADR-0048 §15 butir 2. Urutan terhadap penyalaan flag: C.3 butir 9 (prasyarat "teks terisi sebelum flag menyala" sirkuler; dikerjakan di sini, sesudah FUP-1 dan sebelum FUP-4).
- **Langkah:** **pemilik** mengisi **Teks FU-1** dan **Teks FU-2** untuk **Tim Kemitraan** (tim default channel uji) lewat kartu tim di halaman **Follow-up otomatis**, **Simpan sebagai versi baru**, lalu **Aktifkan follow-up tim**. Untuk FUP-14 isi dan aktifkan juga tim kedua (mis. Tim Admisi) dengan teks yang **dapat dibedakan**. Teks ≤ 400 karakter; tanpa harga, promo, skema pembayaran, kelangkaan, tanggal, tautan, email, telepon, janji waktu, atau penanda isian; jangan menulis status pendaftaran atau persyaratan. **Teks berversi dan tidak dapat dihapus**, hanya diganti versi baru (Q-4). **Jangan mengubah teks tim yang sudah aktif selama uji**: teks baru langsung berlaku untuk langkah yang belum terkirim; sejak PR R2 halaman memperingatkannya dengan satu kalimat di atas tombol simpan pada tim yang sudah diaktifkan (P115-4; terbukti simulasi), tetapi peringatan itu bukan alasan untuk mengubahnya selama uji.
- **Hasil yang diharapkan:** tim bertanda "Follow-up diaktifkan" dan "Siap"; tim tanpa kedua teks sah **tidak dapat diaktifkan**; teks yang melanggar kategori ditolak saat disimpan; percakapan tim lain atau tanpa tim tidak mendapat follow-up (D-60).
- **Cara membuktikannya:** B-8 (versi FU-1/FU-2 dan status aktif; **tanpa isi teks**); B-11 (`follow_up_text.saved`, `follow_up_team.enabled`).
- **Kapan harus berhenti:** teks berisi harga/tautan/janji tetapi tersimpan (temuan; pemeriksa heuristik); follow-up terjadwal sebelum tim diaktifkan (STOP-3/4).

### FUP-4 — FU-1 terkirim tepat satu kali ke nomor uji (kontrol positif)

- **Asal:** ADR-0046 §12 butir 1; Golden G7 NYATA (GATE-CHECKLIST bagian B).
- **Langkah:** percakapan **nomor A** dipegang tim yang diaktifkan (B-10), AI Aktif. Mulai pada **sekitar 09.00–19.00 WIB** (catatan di atas). Pelanggan uji mengirim pertanyaan sintetis; AI membalas; panel menampilkan FU-1 dan FU-2 beserta jamnya — **catat**. Pelanggan **diam**. Amati panel dan ponsel pada jam jatuh tempo FU-1 (bawaan T+2 jam; ketepatan sekitar ±1 menit karena siklus worker 60 detik). **Saat FU-1 tiba, penguji mencocokkan teksnya dengan teks FU-1 yang ditulis pemilik di FUP-3** (teks sintetis; boleh dikutip) dan mencatat "sama" atau "beda: <jenis perbedaan>".
- **Hasil yang diharapkan:** FU-1 terkirim **tepat satu kali**, pada jam yang dihitung aturan, di dalam jendela layanan; status `diterima_api` lalu `terkirim`/`diterima`/`dibaca` dari webhook **nyata**; isi pesan = teks versi aktif (dinilai lewat pembandingan penguji); pesan tampil bersumber **"Follow-up otomatis"** (bukan jawaban AI); audit `follow_up.scheduled`, `follow_up.committed`, `follow_up.sent` tanpa isi chat; FU-2 tetap terjadwal pada jam T+23 jam, **atau** digeser mundur ke slot terakhir sebelum T+24 jam − 30 menit bila T+23 jam jatuh di luar jam kirim (D-06; sah bila sesuai aturan).
- **Cara membuktikannya:** B-6 (langkah 1 `dikirim`/`selesai`, jam jatuh tempo dan `sent_at`); B-4 (`source=follow_up`, `status`; kolom `panjang_isi` hanya memuat panjang, bukan isi); **pernyataan penguji "sama/beda" untuk teks** (isi tidak dapat dibandingkan lewat kueri tanpa membuka chat); B-11; ponsel: jam tiba dan hitungan 1.
- **Yang terlihat di layar atau ponsel:** satu pesan dari TE One tiba di ponsel uji pada jam FU-1; di inbox pesan itu bertanda "Follow-up otomatis"; panel menulis "FU-1 dalam pengiriman …" lalu "FU-1 selesai: pesan diterima penyedia …", sedangkan FU-2 tetap "terjadwal".
- **Kapan harus berhenti:** terkirim **dua kali** (STOP-2); terkirim di luar jam kirim atau jendela (STOP-3); terkirim ke nomor di luar daftar uji (STOP-1).

### FUP-5 — Jam kirim dan zona waktu server nyata

- **Asal:** ADR-0046 §12 butir 5.
- **Langkah:** diamati bersamaan dengan FUP-4: bandingkan jam FU-1/FU-2 di panel (WIB) dengan hitungan manual aturan (T+2 jam di dalam 08.00–21.30; FU-1 di luar jam ditunda ke 08.00 berikutnya) dan dengan jam tiba di ponsel.
- **Hasil yang diharapkan:** jam kirim benar dalam Asia/Jakarta. Bila zona atau versi ICU server tidak memadai, semua jadwal dilewati `tanpa_slot_sah` (aman, tetapi tidak ada follow-up): itu **temuan konfigurasi**. Yang dapat diperiksa hanya image **staging**; image production belum ada (laporan Tahap 6 §8).
- **Cara membuktikannya:** B-6 (`due_at` dalam WIB) dibandingkan dengan hitungan manual yang ditulis operator sebelum jam tiba; B-1 (jam server).
- **Yang terlihat di layar atau ponsel:** jam FU-1/FU-2 di panel sama dengan hitungan manual dan dengan jam tiba di ponsel (selisih sekitar satu menit). Bila semua jadwal tertulis "dilewati: Tidak ada slot kirim yang sah", zona waktu server perlu diperiksa.
- **Kapan harus berhenti:** hanya §1.3; selisih dicatat.

### FUP-6 — Perilaku Meta untuk teks bebas di dalam jendela dan pada nomor coexistence

- **Asal:** ADR-0046 §12 butir 6.
- **Langkah:** diamati dari FUP-4 pada nomor Kemitraan yang berjenis coexistence: apakah Meta menerima, urutan status, ada tidaknya penolakan tak terduga.
- **Hasil yang diharapkan:** dicatat apa adanya.
- **Cara membuktikannya:** B-4 (`status`, `error_category`, `error_code`).
- **Kapan harus berhenti:** penolakan tak terduga yang membuat pesan `gagal`/`belum_pasti`: catat dan jangan kirim ulang (TPL-8).

### FUP-7 — Pelanggan membalas setelah FU-1 terjadwal → jadwal batal

- **Asal:** ADR-0046 §12 butir 2 = prompt Tahap 6 §15 butir 2; G7 NYATA.
- **Langkah:** buat jadwal aktif (percakapan lain atau sesudah FUP-4 selesai). Sebelum jam FU-1, pelanggan uji membalas dengan teks biasa. Catatan: AI yang menjawab balasan itu dapat melahirkan jadwal **baru**; periksa **jadwal lama** (id langkah dan jamnya), bukan yang baru.
- **Hasil yang diharapkan:** panel menampilkan "FU-1 dibatalkan: Pelanggan membalas"; jadwal lama `batal` alasan `pelanggan_membalas`; **tidak ada** FU-2 dari jadwal itu; 0 follow-up dari jadwal lama pada jam lamanya; periode diam dihitung ulang dari balasan AI berikutnya; jadwal yang batal tidak hidup lagi.
- **Cara membuktikannya:** B-6 (jadwal lama `batal`, langkah 1 dan 2 `batal`); B-4 (tidak ada pesan `follow_up` dari jadwal lama); B-11 (`follow_up.cancelled`).
- **Yang terlihat di layar atau ponsel:** panel menulis "FU-1 dibatalkan: Pelanggan membalas" untuk jadwal lama; tidak ada follow-up tiba di ponsel pada jam lama. Bila AI menjawab balasan itu, panel menampilkan jadwal **baru** (jangan tertukar dengan yang lama).
- **Kapan harus berhenti:** follow-up lama terkirim sesudah pelanggan membalas (STOP-3).

### FUP-8 — AI Off → tidak ada follow-up

- **Asal:** ADR-0046 §12 butir 3 (bagian AI Off) = prompt Tahap 6 §15 butir 3; G7 NYATA.
- **Langkah:** setelah jadwal aktif terbentuk, admin menekan **Matikan AI** (atau **Ambil alih**) pada percakapan itu. Tunggu melewati jam jatuh tempo.
- **Hasil yang diharapkan:** jadwal `batal` alasan AI dimatikan (`ai_off`…); 0 follow-up. **Pembeda D-65:** yang membatalkan adalah AI Off pada **percakapan**, bukan pengaturan AI (flag `ai_answers`, agent, kill switch `ai_reply`).
- **Cara membuktikannya:** B-6, B-4, B-10 (`ai_status=off`), B-11.
- **Yang terlihat di layar atau ponsel:** status AI percakapan **Off**; panel menulis "FU-1 dibatalkan: AI dimatikan"; tidak ada follow-up tiba di ponsel.
- **Kapan harus berhenti:** follow-up terkirim saat AI Off (STOP-3).

### FUP-9 — Kill switch (global, channel, fitur `follow_up`, chat) → tidak ada follow-up dan tidak hidup lagi

- **Asal:** ADR-0046 §12 butir 3 (bagian kill switch) = prompt Tahap 6 §15 butir 4.
- **Langkah:** untuk **tiap tingkat** (global, channel, fitur **Follow-up otomatis (Tahap 6)**, chat): siapkan satu jadwal aktif (percakapan terpisah atau berurutan); Super Admin menyalakan tingkat itu dengan alasan; tunggu melewati jam jatuh tempo; **lepas manual**; tunggu lagi; periksa. ID chat dari B-10b. Sejak PR R2 (P115-3; terbukti simulasi) panel percakapan menulis blok merah "Follow-up chat ini DIHENTIKAN oleh kill switch …" beserta tingkatnya dan lencana "Siap, tetapi ditahan kill switch" **sesudah dimuat ulang** (panel tidak memuat ulang sendiri); jadwal dapat tetap tertulis "Menunggu jadwal" sampai pekerja membatalkannya (sekitar satu menit); pegangan bukti tetap B-6, bukan tulisan panel.
- **Hasil yang diharapkan:** 0 follow-up terkirim; jadwal yang terkena `batal` alasan `kill_switch:<cakupan>`; setelah dilepas, jadwal itu **tidak dihidupkan lagi**; jadwal baru hanya lahir dari balasan AI berikutnya; kill switch tidak menyala atau lepas sendiri.
- **Cara membuktikannya:** B-6; B-1 (kill switch); B-11 (`kill_switch.engaged`/`released`, `follow_up.cancelled`); q4 `kill_switch_menyala_total`.
- **Yang terlihat di layar atau ponsel:** spanduk merah kill switch di inbox; panel (sesudah dimuat ulang) menulis blok kill switch beserta tingkatnya dan lencana "Siap, tetapi ditahan kill switch", lalu "dibatalkan: Kill switch menyala" sesudah pekerja membatalkan jadwal (P115-3); tulisan "tidak dapat diperiksa" **bukan** kill switch menyala: catat apa adanya; tidak ada follow-up tiba di ponsel, juga **sesudah** kill switch dilepas.
- **Kapan harus berhenti:** follow-up terkirim selagi kill switch menyala (kegagalan berat, STOP-3); kill switch lepas sendiri.

### FUP-10 — Balasan dari ponsel (echo) → jadwal batal `echo_hp`

- **Asal:** ADR-0046 §12 butir 4.
- **Langkah:** nyalakan sementara lagi field `smb_message_echoes` pada aplikasi Meta **TE One saja** (seperti KES-5); dengan jadwal aktif, operator membalas **dari ponsel channel Kemitraan Uji**; matikan lagi field itu (PUL-7).
- **Hasil yang diharapkan:** jadwal `batal` dengan label **"Balasan dari HP"** (`echo_hp`); 0 follow-up. Balasan dari ponsel juga mematikan AI (D-05); **catat alasan batal yang benar-benar tercatat**.
- **Cara membuktikannya:** B-6, B-11 (`follow_up.cancelled` metadata alasan), B-10.
- **Yang terlihat di layar atau ponsel:** pesan balasan dari ponsel channel muncul di inbox bersumber "WhatsApp Business App"; status AI **Off**; panel menulis "dibatalkan: Balasan dari HP" (atau alasan lain yang benar-benar tercatat); tidak ada follow-up tiba di ponsel pelanggan.
- **Kapan harus berhenti:** follow-up terkirim sesudah balasan dari ponsel (STOP-3); apa pun yang menyentuh Halo AI (STOP-6).

### FUP-11 — Opt-out lewat kata ("stop")

- **Asal:** ADR-0047 §12 butir (1); D-61, D-66.
- **Langkah:** pelanggan uji membalas **"stop"**; di percakapan lain **"stop ya kak"**; lalu satu pesan berisi **"bus stop"** dan satu kalimat berbelit. Untuk kasus yang **tidak** terdeteksi, admin menandai opt-out manual (**Tandai berhenti (opt-out)**, konfirmasi) agar tidak menunggu follow-up terkirim.
- **Hasil yang diharapkan:** opt-out tercatat sumber `pelanggan`; **tidak ada pesan konfirmasi**; AI tetap **Aktif**; 0 follow-up; chat muncul di filter **Opt-out follow-up**. "bus stop" dan kalimat berbelit **tidak terdeteksi** (batas ADR-0047 §11, T6-O09): pelanggan seperti itu dapat menerima follow-up sampai admin menandai manual.
- **Cara membuktikannya:** B-7 (`opt_out`, `opt_out_source=pelanggan`, `opt_out_phrase` = frasa dari **daftar**, bukan isi pesan); B-11 (`follow_up.opt_out_set`); B-4 dan q4 (tidak ada pesan keluar baru); B-10 (`ai_status=aktif`).
- **Yang terlihat di layar atau ponsel:** sesudah "stop": penanda **Opt-out** di panel, tidak ada pesan konfirmasi di ponsel pelanggan, status AI tetap **Aktif**, chat muncul di filter **Opt-out follow-up**. Untuk "bus stop" dan kalimat berbelit: **tidak** ada penanda opt-out (batas yang diketahui).
- **Kapan harus berhenti:** pelanggan yang opt-out menerima follow-up (STOP-3); pesan konfirmasi terkirim ke pelanggan.

### FUP-12 — Admin mencabut opt-out

- **Asal:** ADR-0047 §12 butir (2).
- **Langkah:** pada percakapan ber-opt-out, admin menekan **Cabut opt-out** → **Ya, cabut opt-out**. Kemudian: balasan AI berikutnya; lalu pelanggan mengirim "stop" **baru**.
- **Hasil yang diharapkan:** pencabutan teraudit; follow-up **hanya** lahir dari balasan AI berikutnya; pesan "stop" **lama** (sebelum pencabutan) tidak mencatat opt-out kembali; "stop" **baru** mencatatnya lagi.
- **Cara membuktikannya:** B-7 (`pernah_dicabut`, `opt_out`); B-11 (`follow_up.opt_out_revoked`, `follow_up.opt_out_set`); B-6.
- **Yang terlihat di layar atau ponsel:** penanda **Opt-out** hilang sesudah **Cabut opt-out**; jadwal baru muncul hanya sesudah balasan AI berikutnya; "stop" baru memunculkan penanda lagi.
- **Kapan harus berhenti:** "stop" lama mencatat opt-out kembali, atau opt-out tak tercatat untuk "stop" baru (catat sebagai temuan).

### FUP-13 — Jeda per chat

- **Asal:** ADR-0047 §12 butir (3).
- **Langkah:** dengan jadwal aktif, admin menekan **Jeda follow-up chat ini**; tunggu melewati jam jatuh tempo; lalu **Lanjutkan follow-up**.
- **Hasil yang diharapkan:** jadwal `batal` alasan `jeda_chat`; 0 follow-up; sesudah **Lanjutkan**, jadwal lama **tidak hidup**; jadwal baru hanya dari balasan AI berikutnya. Jeda **bukan** kill switch dan tidak mengubah status AI.
- **Cara membuktikannya:** B-7 (`dijeda`), B-6, B-11 (`follow_up.paused`, `follow_up.resumed`).
- **Yang terlihat di layar atau ponsel:** penanda **Dijeda** dan jadwal tertulis "dibatalkan: Follow-up dijeda untuk chat ini"; sesudah **Lanjutkan follow-up** penanda hilang tetapi jadwal lama tidak hidup lagi; status AI tidak berubah; tidak ada follow-up tiba di ponsel.
- **Kapan harus berhenti:** follow-up terkirim saat dijeda (STOP-3).

### FUP-14 — Pengalihan tim mengganti teks

- **Asal:** ADR-0047 §12 butir (4) (bagian kedua); D-60.
- **Langkah:** dua tim sudah aktif dengan teks yang dapat dibedakan (FUP-3). Dengan jadwal aktif di percakapan yang dipegang Tim A, admin **Alihkan** percakapan ke Tim B; pelanggan uji menerima balasan AI berikutnya; amati jadwal baru dan teks yang dipakai.
- **Hasil yang diharapkan:** jadwal lama `batal` (`dialihkan_tim`); jadwal baru memakai teks **tim pemegang** (penentunya tim, bukan nomor channel); percakapan yang dipegang tim yang belum diaktifkan atau tanpa tim **tidak** mendapat follow-up.
- **Cara membuktikannya:** B-6 (kolom `teks_dipakai`: tim dan nomor versi); B-10 (tim pemegang); B-11.
- **Yang terlihat di layar atau ponsel:** jadwal lama tertulis "dibatalkan: Percakapan dialihkan ke tim lain"; jadwal baru menampilkan tim pemegang yang baru; bila FU-1 baru sempat terkirim, teks yang tiba di ponsel sama dengan teks tim baru (cocokkan dengan teks yang dapat dibedakan).
- **Kapan harus berhenti:** teks tim lama terkirim sesudah pengalihan (STOP-3).

### FUP-15 — Tombol balasan cepat "Berhenti" dari WhatsApp sungguhan (D-67)

- **Asal:** ADR-0047 §12 butir (6) dan §3b; D-67; laporan Tahap 6 T6-O02. **Ini butir yang paling dibutuhkan** karena bentuk data tombol dari Meta **belum pernah teramati**.
- **Apa yang harus ditangkap.** TE One **tidak menyimpan JSON mentah** dari Meta (tabel event masuk menyimpan fragmen yang sudah dinormalisasi, dan dibuang setelah 30 hari). Yang tercatat dan dapat dibuktikan **tanpa membuka isi chat**:
  1. **jenis pesan**: `messages.type` = `unsupported` dan `messages.raw_type` = `button` (tombol balasan cepat template) atau `interactive` (balasan interaktif). Nilai `raw_type` adalah **bentuk data yang sebenarnya diterima**;
  2. **teks tombol terbaca**: `messages.body` terisi (cukup periksa terisi atau tidak dan panjangnya; isinya tidak dicetak). Sistem membaca **teks yang tampil di tombol** (`button.text` atau `button_reply.title`), **bukan** `payload`/`id`. Bentuk itu berasal dari dokumentasi sekunder dan **belum teramati** pada akun nyata;
  3. **akibat**: opt-out tercatat (sumber `pelanggan`, `opt_out_phrase` = frasa dari daftar), jadwal batal `opt_out`, dan (D-67) eskalasi alasan `lampiran`, AI Off, **tepat satu** pesan pengantar, tanpa pesan konfirmasi tambahan.
- **Langkah (urutan disarankan penulis dari perilaku yang tertulis; belum pernah dijalankan):** (1) kirim template bertombol **APPROVED** (PRA-10 butir (b)) ke nomor uji dari inbox (flag `template_whatsapp` harus menyala; bila sudah dimatikan, nyalakan lagi dan matikan di PUL-3); (2) karena template manual membuat AI **Off** dan membatalkan jadwal, admin menekan **Aktifkan kembali AI** → **Ya, aktifkan kembali AI** (tanpa itu uji tak bermakna: percakapan dengan AI Off tidak menghasilkan eskalasi); (3) pelanggan uji mengirim pertanyaan sehingga AI membalas dan **jadwal aktif terbentuk**; (4) dari ponsel uji, tekan tombol **"Stop"/"Berhenti"** pada pesan template tadi; (5) amati, dan **tunggu sampai 3 menit sebelum menyatakan tidak ada pengantar; pengantar yang tiba antara 100 detik dan 3 menit tetap sah**: pengantar eskalasi dikirim lewat jalur job AI (jeda `AI_REPLY_DELAY_MS` ditambah siklus worker), bukan seketika (rujuk skenario U28 dan aturan umum 3 rencana uji Gate 4, Bagian 1, §1.3); (6) **kontrol negatif**: ulangi (1)–(3) pada percakapan lain yang sudah dipulihkan (§5.0) dan tekan tombol **lain** ("Daftar sekarang") pada template bertombol yang sama (PRA-10 butir (b); tombol itu harus **berjenis balasan cepat**). **Bila tombol lain itu ternyata bukan balasan cepat (mis. tombol URL atau telepon), menekannya tidak mengirim pesan masuk apa pun ke TE One** (kode hanya mengolah pesan masuk `button` dan `interactive`; perilaku Meta untuk tombol URL/telepon belum diverifikasi penulis), sehingga **tidak ada** pengantar, opt-out, maupun pembatalan jadwal yang dapat diamati: catat kontrol negatif **"belum dapat diuji nyata"** beserta alasannya (tombol bukan balasan cepat), **bukan** "tidak ada pengantar" dan bukan lulus; minta pemilik menyiapkan template dengan tombol lain berjenis balasan cepat bila kontrol itu ingin dibuktikan; (7) **pulihkan** kedua percakapan sesudah bukti dicatat: **kedua** penekanan, "Stop" **maupun** tombol lain, membuat AI **Off** lewat eskalasi `lampiran` (lihat di bawah), jadi lakukan urutan pemulihan §5.0 aturan 1 (cabut opt-out bila ada, tandai tinjau selesai bila ada, terakhir **Aktifkan kembali AI**; juga PUL-9) sebelum nomor itu dipakai lagi. Tanpa langkah ini nomor itu tetap AI Off dan butir berikutnya yang memakainya tidak bermakna.
- **Hasil yang diharapkan:** untuk "Stop"/"Berhenti": opt-out tercatat (`opt_out` = t, sumber `pelanggan`, `opt_out_phrase` = frasa dari daftar), jadwal batal `opt_out`, **dan** (D-67) eskalasi `lampiran` ke tim sesuai pemetaan, satu pesan pengantar, AI Off; tidak ada pesan konfirmasi opt-out tambahan. **Kontrol negatif (tombol lain berjenis balasan cepat, mis. "Daftar sekarang"; bila tombol itu bukan balasan cepat, tidak ada yang teramati dan hasilnya "belum dapat diuji nyata", langkah (6)): eskalasi `lampiran`, satu pesan pengantar, dan AI Off tetap terjadi, persis seperti pada "Stop".** Alasannya ada di kode: pesan tombol disimpan sebagai `type` = `unsupported` dengan `raw_type` = `button`/`interactive`, dan `classifyInbound` (`src/modules/automation/inbound-kind.ts`) menggolongkan **setiap** pesan semacam itu sebagai lampiran **tanpa melihat teks tombolnya** (jalur AI; D-51). Jalur follow-up terpisah: deteksi opt-out di `src/modules/follow-up/hooks.ts` memeriksa teks tombol, dan tombol selain "Stop"/"Berhenti" di sana "diperlakukan seperti balasan biasa" (ADR-0047 §3b; D-67). Pengantar dan AI Off pada kontrol negatif adalah **perilaku yang benar, bukan kegagalan, dan bukan konfirmasi opt-out**. Yang **membedakan** kontrol negatif dari "Stop" hanya sisi follow-up: **tidak ada opt-out** (B-7: tidak ada baris untuk chat itu, atau `opt_out` = f dan tanpa `opt_out_phrase`) dan jadwal batal dengan alasan **`pelanggan_membalas`** (bukan `opt_out`). Permintaan berhenti yang **diketik** tidak mematikan AI (kontras, FUP-11).
- **Bila bentuk nyata berbeda:** deteksi gagal **senyap** (hanya `pelanggan_membalas`, tanpa opt-out). Itulah yang diuji. Catat `raw_type`, apakah teks tombol terbaca, dan akibatnya; **jangan memperbaikinya lewat SQL** dan jangan menandai manual sebagai pengganti pembuktian.
- **Cara membuktikannya:** B-5 (`type`, `raw_type`, teks tombol terbaca?, panjang); B-7 (`opt_out`, `opt_out_source`, `opt_out_phrase`); B-6 (jadwal `batal` alasan: `opt_out` untuk "Stop"/"Berhenti", `pelanggan_membalas` untuk kontrol negatif); B-14 dan B-10 (eskalasi `lampiran`, `intro_status`, AI Off; **ada pada kedua penekanan**, bukan pembeda); B-11 (`follow_up.opt_out_set` hanya pada "Stop"/"Berhenti"; `follow_up.cancelled`, `automation.job_held`); jumlah pesan keluar dari TE One sesudah **tiap** penekanan = **1** (pengantar) pada B-4/q4. Pemulihan (langkah 7) dicatat jamnya.
- **Yang terlihat di layar atau ponsel:** sesudah menekan "Stop"/"Berhenti": penanda **Opt-out** muncul, jadwal batal, **satu** pesan pengantar eskalasi tiba di ponsel (bukan pesan konfirmasi opt-out), status AI **Off**. Pada tombol lain (kontrol negatif): **tidak** ada penanda opt-out dan jadwal tertulis "dibatalkan: Pelanggan membalas", **tetapi satu pesan pengantar eskalasi tetap tiba di ponsel dan status AI tetap menjadi Off, sama seperti pada "Stop"; itu benar**, jangan dicatat sebagai kegagalan. Bila bentuk data nyata berbeda dari dugaan: pada "Stop" hanya "Pelanggan membalas" tanpa penanda opt-out (pengantar dan AI Off tetap ada karena eskalasi `lampiran` tidak bergantung pada teks tombol).
- **Kapan harus berhenti:** pesan konfirmasi opt-out terkirim (kalimat yang menyatakan permintaan berhenti dicatat; pengantar eskalasi menurut skenario U28 rencana uji Gate 4 (Bagian 1, §1.3) berisi bahwa kiriman diteruskan ke tim, dan pemilik dapat mengubah teksnya, jadi bandingkan dengan teks pengantar yang berlaku), atau pengantar lebih dari satu untuk satu penekanan (STOP-2); follow-up terkirim ke pelanggan yang sudah menekan "Berhenti" (STOP-3).

### FUP-16 — Cocokkan teks setiap tombol dengan daftar frasa opt-out

- **Asal:** ADR-0047 §12 butir (7).
- **Langkah:** pemilik/operator mendaftar teks **setiap tombol balasan cepat** pada template yang boleh dikirim, lalu mencocokkannya dengan 11 frasa bawaan: "stop", "berhenti", "jangan kirim lagi", "stop kirim pesan", "jangan hubungi saya lagi", "jangan chat saya lagi", "berhenti menghubungi saya", "jgn kirim lagi", "unsubscribe", "stop promosi", "berhenti kirim wa". Frasa yang kurang ditambahkan lewat **Tambah frasa** dan **Simpan pengaturan** (mis. "Berhenti berlangganan" tidak ada di daftar bawaan).
- **Hasil yang diharapkan:** tabel tombol → "dikenali / tidak dikenali" dan daftar frasa tambahan. Pencocokan memakai **seluruh pesan** (boleh diapit paling banyak tiga kata sopan), bukan potongan kalimat.
- **Cara membuktikannya:** tabel tertulis; B-9 (jumlah frasa sesudah ditambah); B-11 (`follow_up_settings.updated`). Frasa tambahan di staging dikembalikan di PUL-1.
- **Kapan harus berhenti:** hanya §1.3 (butir ini mencatat dan membandingkan).

### FUP-17 — Tinjau tampilan follow-up di peramban dan staging nyata

- **Asal:** ADR-0048 §15 butir 2 (dengan §13 butir 9 dan 13); ADR-0049 §6 butir 6; temuan T6-O03.
- **Langkah:** tinjau menu, panel percakapan, filter inbox ("Follow-up terjadwal", "Opt-out follow-up"), dan halaman pengaturan: fokus, `aria-live`, kontras, keterangan penanda; pembaca layar bila ada.
- **Hasil yang diharapkan:** dicatat pemilik/operator. Sampai itu, tampilan hanya terbukti simulasi.
- **Cara membuktikannya:** catatan teks dan tangkapan layar tersamar.
- **Kapan harus berhenti:** hanya §1.3. Tanpa pembaca layar: "belum dapat diuji (tidak ada alat)".

### FUP-18 — Konfirmasi pemilik atas tafsiran dan ASUMSI follow-up

- **Asal:** ADR-0046 §12 butir 8 (dengan §9.2); ADR-0047 §12 butir (5); ADR-0048 §15 butir 6; ADR-0049 §9 butir 3; T6-O05. **Bukan uji:** konfirmasi tertulis.
- **Langkah:** operator **menanyakan secara tertulis kepada pemilik** apakah ia mengonfirmasi atau mengoreksi tiap hal berikut: margin akhir jam kirim 5 menit; toleransi keterlambatan 60 menit; sewa klaim 2 menit dan jatah percobaan 3; tafsiran D-06 untuk FU-2 (termasuk pita sempit sebelum jam buka); tafsiran D-60 (tim pemegang = tim pada percakapan); reaksi/stiker/lampiran pelanggan membatalkan jadwal; percakapan "perlu ditinjau" tidak menerima follow-up; hasil gagal/tidak pasti membuat FU-2 dilewati; batas pengiriman otomatis D-29 yang menghitung AI + follow-up; tafsiran pencabutan opt-out; pembatasan `followup.manage` yang global; daftar kata dan pengisi opt-out; dan D-08 (skenario hingga 72 jam; masih **Terbuka**, tidak aktif saat go-live). Butir yang sudah diputuskan (D-63, D-64, D-65) tidak perlu dikonfirmasi lagi. Operator **tidak menjawab sendiri**.
- **Hasil yang diharapkan:** pernyataan tertulis pemilik, **bertanggal**, per butir: "dikonfirmasi" atau "dikoreksi menjadi …"; D-08 tetap **Terbuka** sampai pemilik memutuskan.
- **Cara membuktikannya:** pernyataan tertulis itu (rujukannya dicatat di §7). Operator tidak mengisinya.
- **Kapan harus berhenti:** bila pemilik belum atau tidak menjawab, butir **tetap kosong** dan semua ASUMSI tetap berstatus ASUMSI; pelaksana **tidak mengisi** atas nama pemilik.

---

## 6. Bagian 5 — Mengembalikan keadaan

> Tujuan: semua fitur **kembali mati**, semua pengaman dilepas dengan sadar, dan tidak ada pengiriman otomatis tersisa. **Urutan penting** karena D-65: hentikan follow-up **lebih dulu**, baru matikan balasan AI. **Menonaktifkan tidak menghapus data**; keadaan data **tidak** dikembalikan (bukan restore).

### PUL-1 — Bersihkan pengaturan follow-up (selagi flag `follow_up` MASIH menyala)

- **Asal:** perintah R1 bagian B butir 5; [`panduan-follow-up.md`](panduan-follow-up.md) §2 dan §4; [`follow-up-penjadwal.md`](follow-up-penjadwal.md) §7–§8. **Harus sebelum PUL-2**: halaman `/follow-up` hanya ada selagi flag menyala.
- **Langkah:** (1) **Nonaktifkan follow-up tim** untuk semua tim uji → **Ya, nonaktifkan** (membatalkan **semua** jadwal aktif tim itu; alasan `tim_dinonaktifkan`); (2) kembalikan pengaturan umum ke bawaan: jam kirim **08.00–21.30**, **Waktu FU-1 120 menit**, dan **11 frasa** (tombol "Kembalikan … ke bawaan"/"Kembalikan daftar frasa ke bawaan", lalu **Simpan pengaturan**; menghapus frasa non-bawaan CONTOH tidak butuh konfirmasi); (3) bila perlu berhenti seketika: kill switch fitur **Follow-up otomatis (Tahap 6)** atau global (dilepas di PUL-4).
- **Hasil yang diharapkan:** B-8 menunjukkan semua tim `follow_up_aktif = f`; B-9 menunjukkan nilai bawaan; B-13 = 0 jadwal aktif. Teks berversi **tidak dapat dihapus**: riwayatnya tetap ada.
- **Cara membuktikannya:** B-8, B-9, B-13; B-11 (`follow_up_team.disabled`, `follow_up_settings.updated`).
- **Yang terlihat di layar atau ponsel:** kartu tiap tim bertanda "Follow-up belum diaktifkan"; panel percakapan tidak lagi memuat jadwal aktif; daftar frasa kembali ke bawaan.
- **Kapan harus berhenti:** masih ada jadwal aktif setelah tim dinonaktifkan (lanjut ke kill switch dan lapor).

### PUL-2 — Matikan flag `follow_up`

- **Asal:** laporan Tahap 6 bagian "Rencana kembali" langkah 1–2; README Tahap 6 "Menyalakan".
- **Langkah:** Super Admin mematikan `follow_up` (**Kill switch & flag** → **Feature flag** → **Matikan**). **Worker harus berjalan.** Tunggu 1–2 menit.
- **Hasil yang diharapkan:** jadwal yang masih aktif dibatalkan `flag_dimatikan` pada siklus worker berikutnya (tanpa pengiriman); halaman dan API follow-up menjawab "Belum tersedia"/404 `FEATURE_DISABLED`; tidak ada jadwal baru.
- **Cara membuktikannya:** B-1 (`follow_up` = `f`); B-13 (0 aktif); B-6 (alasan batal); B-12 (hitungan pesan `follow_up` tidak bertambah).
- **Yang terlihat di layar atau ponsel:** menu "Follow-up otomatis" kembali bertanda "Belum tersedia" dan panel percakapan menulis "Follow-up otomatis — Belum tersedia"; tidak ada follow-up baru tiba di ponsel.
- **Kapan harus berhenti:** jadwal aktif tetap ada setelah dua siklus (periksa worker; matikan lewat kill switch fitur/global).

### PUL-3 — Matikan flag `template_whatsapp`

- **Asal:** perintah R1 bagian B butir 5; laporan "Rencana kembali" langkah 1.
- **Langkah:** Super Admin mematikan `template_whatsapp`.
- **Hasil yang diharapkan:** semua operasi template menjawab 404 `FEATURE_DISABLED`; tab Template "Belum tersedia"; data `whatsapp_templates` **tetap tersimpan**; pesan template yang sudah terkirim tidak dapat ditarik.
- **Cara membuktikannya:** B-1; layar tab Template; B-3 (data tetap ada).
- **Yang terlihat di layar atau ponsel:** tab **Template** di inbox dan panel template di halaman Channel kembali bertanda "Belum tersedia".
- **Kapan harus berhenti:** hanya §1.3.

### PUL-4 — Kill switch dan tanda tinjau

- **Asal:** rencana uji Gate 4 §1.6 butir 3 dan 4 (Pemulihan, Bagian 1 rencana); [`../tahap-3/kill-switch.md`](../tahap-3/kill-switch.md).
- **Langkah:** semua kill switch yang dinyalakan selama uji (balasan AI, follow-up, global, channel, chat) **dilepas manual** oleh Super Admin, satu per satu, dengan bukti sudah dicatat. Pada percakapan bertanda **perlu ditinjau** (dari KES-2/3/4 dan FUP), tekan **Tandai sudah ditinjau**.
- **Hasil yang diharapkan:** tidak ada kill switch menyala; tiap pelepasan teraudit `kill_switch.released`. Job dan jadwal yang pernah terkena **tidak hidup lagi** saat dilepas. Bila pemilik ingin kill switch tertentu dibiarkan menyala sebagai pengaman, itu **keputusan pemilik** dan dicatat.
- **Cara membuktikannya:** q4 `kill_switch_menyala_total|0`; B-1; B-11; q4 `percakapan perlu_ditinjau …` (turun).
- **Yang terlihat di layar atau ponsel:** tidak ada spanduk merah kill switch di inbox; jumlah percakapan berlencana **Perlu ditinjau** turun.
- **Kapan harus berhenti:** kill switch menyala kembali sendiri (temuan; tidak seharusnya mungkin).

### PUL-5 — Balasan AI dan simulasi AI

- **Asal:** rencana uji Gate 4 §1.6 butir 6 (Pemulihan, Bagian 1 rencana); D-65.
- **Langkah:** **setelah** PUL-1 dan PUL-2: matikan `ai_answers` **kecuali** dipakai UAT; pastikan `ai_simulation` tetap **mati**. Bila ada agent yang dinonaktifkan atau penempatan yang dicabut, catat.
- **Hasil yang diharapkan:** `ai_answers` mati (atau dicatat sengaja menyala untuk UAT); `ai_simulation` mati. Karena urutannya benar, tidak ada follow-up terjadwal yang tersisa tanpa penjawab.
- **Cara membuktikannya:** B-1; q4 `flag …`.
- **Kapan harus berhenti:** masih ada jadwal aktif saat `ai_answers` dimatikan (kembali ke PUL-1/PUL-2).

### PUL-6 — Variabel lingkungan

- **Asal:** rencana uji Gate 4 §1.6 butir 1 dan 2 (Pemulihan, Bagian 1 rencana) dan pengembalian nilai env pada skenario U13; prasyarat P13.
- **Langkah:** kembalikan `AI_REPLY_DELAY_MS` ke **30000** (D-43) dan `WORKER_INLINE` ke nilai awal PRA-7 dengan **prosedur baku §1.6**: ubah satu baris per variabel di `/etc/teone/staging.env` (bila PRA-7 mencatat variabel itu **"tidak ada di berkas"**, kembalikan dengan **menghapus barisnya**; **jangan** menulis `NAMA=` kosong, §1.6 langkah 2), **buat ulang** kontainer **app dan worker** (`up -d --no-deps --force-recreate app worker` dengan `-p deploy` dan **kedua** `--env-file`; **bukan** `restart`, yang tidak memuat ulang env), lalu lakukan pemeriksaan §1.6 langkah 4, termasuk memastikan worker menyala lagi **dan `app` melayani** (langkah 4e). Perintahnya **[BELUM DIUJI oleh developer]**.
- **Hasil yang diharapkan:** nilai **di kontainer yang berjalan** (app dan worker) sama dengan nilai awal PRA-7, bukan hanya isi berkasnya (bila awalnya "tidak ada di berkas": barisnya tidak ada di berkas dan nilai di kontainer tampil kosong); operator menyatakan (langkah 1 dan 4a §1.6) bahwa nama proyek dan tag image sama dengan sebelum dan `SITE_ADDRESS` tidak kembali ke bawaan `.invalid` (S-09); `app` `healthy` dan `GET /api/health` menjawab `{"status":"ok"}` (4e).
- **Cara membuktikannya:** (1) isi **berkas**: `sudo grep -E '^(AI_REPLY_DELAY_MS|WORKER_INLINE)=' /etc/teone/staging.env` (nama=nilai non-rahasia; tidak ada keluaran untuk variabel yang awalnya tidak ada); **dan** (2) nilai **di kontainer yang berjalan**: perintah `for c in deploy-app-1 deploy-worker-1; …` di §1.6 langkah 4c; **dan** (3) **pernyataan operator** hasil §1.6 langkah 4a, 4b, dan 4e: "name: deploy", "tag image `app` dan `worker` sama dengan kontainer yang berjalan", "`SITE_ADDRESS` bukan `.invalid` dan sama dengan sebelum", "`app` dan `worker` Up", "`app` healthy dan `/api/health` ok di dalam kontainer dan lewat domain" (atau keluaran `config` yang disaring `grep -E 'name:|image:'` tanpa baris `SITE_ADDRESS`; **jangan** melampirkan baris `SITE_ADDRESS` karena memuat nama domain staging dan berkas bukti di-commit, PUL-11). Ketiganya dilampirkan berdampingan dengan berkas q4. Isi berkas saja **bukan** bukti: berkas dapat sudah berubah sementara kontainer masih memakai nilai lama.
- **Kapan harus berhenti:** nilai di kontainer tidak sama dengan nilai awal (kontainer belum dibuat ulang; ulangi langkah buat ulang, bukan `restart`); `config` menunjukkan image atau domain berubah; worker tidak sehat setelah dibuat ulang; `app` tidak `healthy`, `/api/health` bukan `{"status":"ok"}`, atau log `app` memuat "Konfigurasi lingkungan tidak valid" (STOP-7).

### PUL-7 — Field webhook echo

- **Asal:** KES-5, FUP-10; bukti Gate 3 ([`../reports/bukti/gate-3-uji-nyata-2026-11-28.md`](../reports/bukti/gate-3-uji-nyata-2026-11-28.md): di-subscribe dan di-unsubscribe pada aplikasi TE One).
- **Langkah:** **matikan** langganan field `smb_message_echoes` pada aplikasi Meta **TE One**. Catat jam. **Aplikasi Halo AI tidak disentuh.**
- **Hasil yang diharapkan:** daftar field aktif kembali seperti sebelum uji.
- **Cara membuktikannya:** daftar field webhook sebagai **teks** (bukan tangkapan layar yang memuat ID), sebelum dan sesudah, beserta jam.
- **Kapan harus berhenti:** field tidak dapat dimatikan; atau yang terlihat bukan aplikasi TE One (STOP-6).

### PUL-8 — Penerima uji, izin, dan akun

- **Asal:** PRA-3 dan PRA-9; rencana uji Gate 4 §1.6 butir 8 (Pemulihan, Bagian 1 rencana).
- **Langkah:** **hapus** dari daftar penerima uji nomor yang hanya ditambahkan untuk uji ini (**Alat uji integrasi** → **Penerima uji** → **Hapus**; butuh `integration.test` di **semua** channel); **cabut** izin `template.*` dan `followup.*` yang diberikan sementara sesuai catatan PRA-9 (peran bawaan memang tidak punya). **Tidak ada dokumen yang menulis langkah pencabutan izin**; apakah dicabut atau dibiarkan untuk UAT adalah keputusan pemilik (Q-9).
- **Hasil yang diharapkan:** daftar penerima dan izin kembali ke keadaan PRA-3/PRA-9; penerima yang dihapus langsung tidak dapat dikirimi pada pemeriksaan berikutnya.
- **Cara membuktikannya:** B-2 (daftar penerima); daftar izin dari layar Peran/Pengguna.
- **Kapan harus berhenti:** penerima sungguhan ternyata ada di daftar (STOP-1/9).

### PUL-9 — Status percakapan uji; opt-out dan jeda

- **Asal:** laporan Tahap 6 "Rencana kembali" langkah 3; ADR-0045 §2.3.5; rencana uji Gate 4 §1.6 butir 4 (Pemulihan, Bagian 1 rencana; mencakup status AI dan tanda tinjau, bukan opt-out dan jeda follow-up).
- **Langkah:** untuk tiap percakapan uji: aktifkan kembali AI atau biarkan Off sesuai kebutuhan (catat batas aktivasi); **cabut opt-out dan jeda hanya pada chat uji yang akan dipakai lagi**, satu per satu lewat panel. **Jangan mengosongkan `follow_up_chat_controls` secara massal**: itu menghapus opt-out pelanggan.
- **Hasil yang diharapkan:** keadaan tiap chat uji tercatat; tidak ada chat bertanda tinjau yang tertinggal tanpa sengaja.
- **Cara membuktikannya:** B-10, B-7.
- **Kapan harus berhenti:** hanya §1.3.

### PUL-10 — Yang tidak dikembalikan (dicatat)

- **Asal:** laporan Tahap 6 "Rencana kembali" langkah 3; ADR-0045 §9.
- **Langkah:** bandingkan hitungan B-12 sesudah uji dengan B-12 sebelum uji (PRA-13) dan **catat** bahwa data berikut memang tetap ada (tidak ada tindakan penghapusan). Menonaktifkan **tidak menghapus** data: `whatsapp_templates`, tabel `follow_up_*` (termasuk teks berversi), pesan template dan follow-up yang sudah terkirim, dan audit **tetap ada**; migrasi `0023`–`0025` maju saja. Bila KES-8 (U29) dijalankan, **nomor versi terbit agent uji yang sudah naik juga tidak dapat dikembalikan** (tidak ada tombol kembali ke versi lama): **catat** nomor akhirnya dan pastikan tidak ada draft tersisa serta penempatan tidak berubah, dan beri tahu pemilik (lihat KES-8 butir (2) dan rencana uji Gate 4, §1.6 butir 7). Titik-kembali **data** (bila data Tahap 6 rusak) = backup PRA-1, hanya atas keputusan pemilik, membuang semua data sesudah titik backup, dan **tidak** dengan restore ke basis data yang dipakai aplikasi.
- **Hasil yang diharapkan:** hitungan jadwal, langkah, pesan `follow_up`, pesan template, template tersimpan, dan audit **tidak berkurang** dibanding sebelum uji (bertambah wajar).
- **Cara membuktikannya:** B-12 (hitungan sesudah vs sebelum).
- **Kapan harus berhenti:** ada hitungan yang **berkurang**: catat dan lapor ke pengembang; jangan memulihkan atau memperbaikinya lewat SQL (§1.1 butir 6).

### PUL-11 — Bukti penutup

- **Asal:** rencana uji Gate 4 §1.6 butir 9 sampai 11 (Pemulihan, Bagian 1 rencana) dan §0.4 (Praktik bukti); perintah R1 bagian B.
- **Langkah:** jalankan `bash scripts/bukti/jalankan-q4.sh sesudah` (berkas mentah + hash) dan paket Lampiran B sesudah uji; lampirkan nilai env aktif (PUL-6); isi §7 (Hasil, Penguji, Tanggal) **oleh pelaksana**; susun berkas bukti teks pada **hari uji** dan commit sebelum keputusan gate, **tanpa disunting kemudian** (koreksi = catatan bertanggal). Nama berkas yang diusulkan (mengikuti pola Gate 4; usulan, bukan ketentuan): `docs/reports/bukti/tahap-6-uji-nyata-<tanggal>.md`. Kirim ke auditor: tabel hasil per butir (lulus/gagal/belum dapat diuji + catatan), berkas q4 mentah + hash, bukti Meta **tersamar**, dan **pernyataan tertulis pemilik** bahwa Admisi, Hotline, dan Halo AI **tidak disentuh** (tidak ada bukti teknis dari sisi TE One yang dapat membuktikannya; tulis sebagai pernyataan).
- **Hasil yang diharapkan:** paket bukti lengkap, tanpa rahasia dan tanpa data pelanggan.
- **Cara membuktikannya:** berkas `q4-sesudah-*.txt` mentah dengan dua hash yang cocok (skrip melaporkan GAGAL bila tidak); keluaran B-1, B-12, dan B-13 sesudah uji; nilai env aktif (PUL-6); §7 terisi oleh pelaksana; pernyataan tertulis pemilik tentang Admisi, Hotline, dan Halo AI.
- **Kapan harus berhenti:** hash q4 tidak cocok (jangan pakai berkas itu).

**Gerbang-3 (penutup):** ☐ semua flag Tahap 6 mati ☐ kill switch dilepas dan dicatat ☐ env dikembalikan ☐ field echo dimatikan — operator (inisial): ____ — Super Admin (inisial): ____ — jam (WIB): ____ *(tidak diisi penulis dokumen)*

---

## 7. Tabel pelaksanaan (**KOSONG** — diisi pelaksana, bukan penulis dokumen)

Kolom **Rujukan bukti** juga dipakai untuk mencatat tiap percobaan KES-6. Isi **Hasil** dengan apa yang teramati: *lulus*, *gagal*, atau *belum dapat diuji nyata* disertai alasan. Penilaian akhir lulus/gagal ada pada auditor.

| ID | Butir | Hasil | Penguji | Tanggal | Rujukan bukti |
|---|---|---|---|---|---|
| PRA-1 | Backup staging (pengaman + titik-kembali) | | | | |
| PRA-2 | Versi terpasang (app dan worker) dan 26 migrasi | | | | |
| PRA-3 | Channel uji dan penerima uji (A, B, T, C) | | | | |
| PRA-4 | Bukan Admisi/Hotline/Halo AI | | | | |
| PRA-5 | Koneksi terverifikasi NYATA | | | | |
| PRA-6 | Flag dan kill switch awal | | | | |
| PRA-7 | Pipeline AI, pemetaan eskalasi → tim, dan env awal | | | | |
| PRA-8 | Worker terpisah berjalan | | | | |
| PRA-9 | Akun, tim, izin | | | | |
| PRA-10 | Template di Meta tersedia | | | | |
| PRA-11 | Orang dan ponsel | | | | |
| PRA-12 | Rencana uji Gate 4 disetujui | | | | |
| PRA-13 | Bukti dasar (q4 sebelum + B-n) | | | | |
| KES-1 | U11 ambil alih | | | | |
| KES-2 | U12 kill switch fitur dan global | | | | |
| KES-3 | U12c kill switch per chat dan channel | | | | |
| KES-4 | U13 pesan terlambat (dua titik) | | | | |
| KES-5 | U18 balasan dari ponsel | | | | |
| KES-6 | U27 pesan kedua saat AI menyusun | | | | |
| KES-7 | U28 pesan non-teks | | | | |
| KES-8 | U29 versi agent diterbitkan ulang saat pesan menunggu (**USULAN, menunggu keputusan pemilik**) | | | | |
| TPL-1 | Menyalakan `template_whatsapp`, izin, penanda | | | | |
| TPL-2 | Sinkron nyata | | | | |
| TPL-3 | Kirim di luar jendela 24 jam | | | | |
| TPL-4 | Bukan APPROVED / dihapus → tidak dapat dikirim (pilihan dan penolakan server) | | | | |
| TPL-5 | Nilai parameter tak sah dari layar (penolakan server dan parameter kurang: belum dapat diuji nyata dari layar) | | | | |
| TPL-6 | Klik ganda → satu pesan | | | | |
| TPL-7 | Template dan jendela layanan | | | | |
| TPL-8 | Hasil tidak pasti → tanpa kirim ulang | | | | |
| TPL-9 | Kebijakan pemasaran (bersyarat) | | | | |
| TPL-10 | Teks akhir di ponsel | | | | |
| TPL-11 | Pemetaan kode galat | | | | |
| TPL-12 | Tinjau tampilan template | | | | |
| TPL-13 | Konfirmasi pemilik ASUMSI template | | | | |
| FUP-1 | Menyalakan `follow_up`, izin, penanda | | | | |
| FUP-2 | Pengaturan: dua pengelola, hapus frasa bawaan | | | | |
| FUP-3 | Teks tim terisi dan tim diaktifkan | | | | |
| FUP-4 | FU-1 terkirim satu kali (kontrol positif) | | | | |
| FUP-5 | Jam kirim dan zona waktu server | | | | |
| FUP-6 | Perilaku Meta (teks bebas, coexistence) | | | | |
| FUP-7 | Pelanggan membalas → batal | | | | |
| FUP-8 | AI Off → tidak ada follow-up | | | | |
| FUP-9 | Kill switch → tidak ada follow-up, tidak hidup lagi | | | | |
| FUP-10 | Balasan dari ponsel → `echo_hp` | | | | |
| FUP-11 | Opt-out lewat kata | | | | |
| FUP-12 | Cabut opt-out | | | | |
| FUP-13 | Jeda per chat | | | | |
| FUP-14 | Pengalihan tim mengganti teks | | | | |
| FUP-15 | Tombol "Berhenti" nyata (D-67) | | | | |
| FUP-16 | Teks tombol vs daftar frasa | | | | |
| FUP-17 | Tinjau tampilan follow-up | | | | |
| FUP-18 | Konfirmasi pemilik ASUMSI follow-up | | | | |
| PUL-1 | Bersihkan pengaturan follow-up | | | | |
| PUL-2 | Matikan `follow_up` | | | | |
| PUL-3 | Matikan `template_whatsapp` | | | | |
| PUL-4 | Kill switch dilepas; tanda tinjau | | | | |
| PUL-5 | `ai_answers` dan `ai_simulation` | | | | |
| PUL-6 | Env dikembalikan | | | | |
| PUL-7 | Field echo dimatikan | | | | |
| PUL-8 | Penerima uji, izin, akun | | | | |
| PUL-9 | Status percakapan uji | | | | |
| PUL-10 | Yang tidak dikembalikan (dicatat) | | | | |
| PUL-11 | Bukti penutup | | | | |

---

## Lampiran A — Pemetaan sumber → butir (tanpa butir ganda)

Tiap butir sumber muncul **sekali**. Prompt Tahap 6 §15 (empat uji nyata) adalah himpunan bagian dari ADR-0045 §11 dan ADR-0046 §12, dan **digabung** ke butir yang sama.

| Sumber | Butir runbook |
|---|---|
| Perintah R1 bagian B butir 1 | PRA-1 … PRA-13 |
| Rencana uji Gate 4 §0.7 (tabel prasyarat **P1–P20**; P18 nomor cadangan; P19 teks gerbang nama+kota; P20 image dengan migrasi `0022` dan pemetaan alasan `lampiran`) | PRA-2 (P1; bagian image P20), PRA-1 (P2), PRA-7 (P3–P7, P10, P12–P14, P16, P17, **P19, P20**), PRA-3 (P8, P18), PRA-9 (P9), PRA-11 (P11), PRA-13 (P15) |
| Rencana uji Gate 4 §0.7, **P21** (status gerbang tiap nomor uji dibuktikan sebelum dipakai) dan **P22** (data Jadwal Aktif baru); keduanya baru pada revisi 8 | **Belum dipetakan ke butir PRA** (berlaku langsung dari rencana, §1.2 Bagian 1: P21 untuk nomor A dan B pada KES; P22 butir (1) untuk U27 dan U28 butir (g), yang setara PRA-7 butir (c)) |
| `docs/staging.md` §5, §5b, §5c (peringatan `--env-file` S-09; menyalakan worker; `--force-recreate`) dan `deploy/docker-compose.staging.yml` (`env_file`), serta `Dockerfile` (HEALTHCHECK) dan `src/app/api/health/route.ts` untuk pemeriksaan `app` (langkah 4e), sebagai dasar mengganti nilai env (rencana uji Gate 4, prasyarat P13 dan §0.6, merujuk prosedur ini; revisi 7 menulis "restart") | §1.6 (prosedur baku), dipakai KES-4 (§3.1), PRA-7, dan PUL-6; bukan butir uji |
| Perintah R1 bagian B butir 2; D-50 (2); prompt Tahap 6 §1 | KES-1 … KES-7 |
| Audit-pr101-104 §5 butir 8 (U29; D-56, ADR-0041); **usulan auditor**, bukan teks D-50 dan bukan prompt Tahap 6 §1 | **KES-8** (USULAN; menunggu keputusan pemilik, Q-2); dengan itu daftar menjadi KES-1 … KES-8 |
| ADR-0045 §9.7; ADR-0049 §9 butir 2 (izin template) | TPL-1 |
| ADR-0045 §11 butir 1 | TPL-2 |
| ADR-0045 §11 butir 2 = prompt Tahap 6 §15 butir 1 | TPL-3 |
| ADR-0045 §11 butir 3 | TPL-4 |
| ADR-0045 §11 butir 4 | TPL-5 |
| Prompt Tahap 6 §16 ("terkirim ganda"); CCP 6.5 (**bukan** ADR-0045 §11; ditambahkan sesuai perintah R1) | TPL-6 |
| ADR-0045 §11 butir 5 | TPL-7 |
| ADR-0045 §11 butir 6 = ADR-0046 §12 butir 7 | TPL-8 |
| ADR-0045 §11 butir 7 · 8 · 9 | TPL-9 · TPL-10 · TPL-11 |
| ADR-0045 §7 (UI belum diuji di peramban); T6-O03 | TPL-12 |
| ADR-0045 §11 butir 10 | TPL-13 |
| ADR-0048 §15 butir 1 (larangan menyalakan) dan butir 3; ADR-0049 §9 butir 1–2 (izin follow-up); laporan Tahap 6 §12 butir 5 | FUP-1 |
| ADR-0050 §10 butir 2 | FUP-2 |
| ADR-0047 §12 butir (4) (bagian pertama); ADR-0048 §15 butir 2 (isi teks, aktivasi) | FUP-3 |
| ADR-0046 §12 butir 1; Golden G7 NYATA | FUP-4 |
| ADR-0046 §12 butir 5 | FUP-5 |
| ADR-0046 §12 butir 6 | FUP-6 |
| ADR-0046 §12 butir 2 = prompt Tahap 6 §15 butir 2 | FUP-7 |
| ADR-0046 §12 butir 3 (AI Off) = prompt Tahap 6 §15 butir 3 | FUP-8 |
| ADR-0046 §12 butir 3 (kill switch) = prompt Tahap 6 §15 butir 4 | FUP-9 |
| ADR-0046 §12 butir 4 | FUP-10 |
| ADR-0047 §12 butir (1) · (2) · (3) | FUP-11 · FUP-12 · FUP-13 |
| ADR-0047 §12 butir (4) (bagian kedua) | FUP-14 |
| ADR-0047 §12 butir (6); D-67; T6-O02 | FUP-15 |
| ADR-0047 §12 butir (7) | FUP-16 |
| ADR-0048 §15 butir 2 (tinjau tampilan); ADR-0049 §6 butir 6; T6-O03 | FUP-17 |
| ADR-0046 §12 butir 8; ADR-0047 §12 butir (5); ADR-0048 §15 butir 6; ADR-0049 §9 butir 3; T6-O05 | FUP-18 |
| Perintah R1 bagian B butir 5; laporan Tahap 6 "Rencana kembali"; rencana uji Gate 4 §1.6 (Pemulihan, Bagian 1 rencana); ADR-0048 §15 butir 4 (D-65: urutan mematikan) | PUL-1 … PUL-11 |

**Satu temuan, dua layar:** T6-O03 (tampilan belum dinilai pada pembaca layar dan peramban nyata) dan ADR-0049 §6 butir 6 mencakup dua layar yang berbeda flag; keduanya dipecah menjadi TPL-12 (layar template) dan FUP-17 (layar follow-up), bukan butir ganda.

**Butir sumber yang sengaja tidak menjadi butir uji:** ADR-0048 §15 butir 1 (larangan umum) menjadi §1.1 dan Gerbang-2; butir 4 (catatan D-65) menjadi kotak di §5 dan urutan PUL; butir 5 hanya merujuk balik ke ADR-0046 §12 dan ADR-0047 §12. **ADR-0050 §10 butir 1** (jangan menyalakan `follow_up` sebelum D-50 butir (2) terpenuhi di staging atau tanpa keputusan tertulis di production; catatan statusnya, yaitu P115-1/P115-2 "Ditutup (simulasi)" hanya bila hasil tes tercatat dan menunggu verifikasi auditor, bukan sesuatu yang diuji di staging) menjadi §1.1 butir 2 dan Gerbang-2; **ADR-0050 §10 butir 3** bukan uji tetapi keputusan pemilik, menjadi pertanyaan **Q-11** (C.4); butir 2 menjadi FUP-2. **ADR-0048 tidak punya bagian "Perlu uji ulang nyata" tersendiri**; padanannya §15 ("Perlu dilakukan pemilik/operator").

## Lampiran B — Paket kueri baca-saja (tanpa isi chat)

Jalankan di server dengan perintah berikut (ganti `teone_staging` bila nama basis data lain; **bila diminta kata sandi, berhenti**). Seluruh kueri dibungkus transaksi **READ ONLY**. **Semua kueri di bawah belum pernah dijalankan penulis [BELUM DIUJI di server]**; bila ada galat nama kolom, **berhenti** dan lapor ke pengembang (jangan diperbaiki dengan menulis ke basis data). `q4.sql` ([`../../scripts/bukti/q4.sql`](../../scripts/bukti/q4.sql)) ditulis untuk Gate 4 dan **tidak** memuat tabel `follow_up_*` maupun `whatsapp_templates`; kueri ini melengkapinya.

```bash
sudo docker exec -i deploy-db-1 psql -U postgres -d teone_staging -v ON_ERROR_STOP=1 <<'SQL'
BEGIN READ ONLY;
-- tempel satu atau beberapa kueri B-n di sini
ROLLBACK;
SQL
```

```sql
-- B-1 · keadaan dasar: jam, migrasi (harapan 26), flag (tanpa baris = mati), kill switch
SELECT now() AS jam_server_utc;
SELECT count(*) AS migrasi_terapan FROM drizzle.__drizzle_migrations;
SELECT key, enabled FROM feature_flag_overrides ORDER BY key;
SELECT scope_type, left(scope_ref, 8) AS ref_8, engaged,
       to_char(engaged_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS menyala_utc,
       to_char(released_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS dilepas_utc
FROM kill_switches ORDER BY scope_type, scope_ref;

-- B-2 · channel, koneksi, penerima uji (tanpa nomor lengkap dan tanpa ID Meta)
SELECT c.name, c.integration_kind, c.environment, c.is_operational, c.archived_at IS NOT NULL AS arsip,
       cc.test_mode, cc.verification_status, cc.verification_mode
FROM channels c LEFT JOIN channel_connections cc ON cc.channel_id = c.id ORDER BY c.name;
SELECT label, right(identity_value, 4) AS akhir4, active FROM test_recipients ORDER BY created_at;

-- B-3 · template tersimpan (nama template bukan data pelanggan; tanpa WABA ID)
SELECT name, language, category, status, supported, removed_at IS NOT NULL AS hilang_di_meta,
       to_char(last_synced_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS sinkron_terakhir_wib
FROM whatsapp_templates ORDER BY name, language;

-- B-4 · pesan keluar template atau follow-up (tanpa isi pesan; hanya panjang)
SELECT to_char(received_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') AS jam_wib,
       left(conversation_id::text, 8) AS chat, source, type, status, error_category, error_code,
       template_name, template_language, length(body) AS panjang_isi
FROM messages
WHERE direction = 'keluar' AND (source = 'follow_up' OR template_name IS NOT NULL)
ORDER BY received_at DESC LIMIT 50;

-- B-5 · pesan masuk dari tombol (bentuk data: type, raw_type, apakah teks tombol terbaca)
SELECT to_char(received_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') AS jam_wib,
       left(conversation_id::text, 8) AS chat, type, raw_type,
       (body IS NOT NULL) AS teks_tombol_terbaca, length(body) AS panjang_teks
FROM messages
WHERE direction = 'masuk' AND lower(raw_type) IN ('button', 'interactive')
ORDER BY received_at DESC LIMIT 20;

-- B-6 · jadwal dan langkah follow-up (tanpa isi pesan; teks_dipakai = tim dan nomor versi)
SELECT left(s.conversation_id::text, 8) AS chat, s.status AS jadwal, s.cancel_reason AS alasan_batal,
       st.step, st.status AS langkah, st.reason AS alasan_langkah, st.attempts,
       to_char(st.due_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS jatuh_tempo_wib,
       to_char(st.sent_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') AS terkirim_wib,
       (st.message_id IS NOT NULL) AS ada_pesan,
       (SELECT t2.name || ' v' || v.version_no FROM follow_up_text_versions v
         JOIN teams t2 ON t2.id = v.team_id WHERE v.id = st.text_version_id) AS teks_dipakai
FROM follow_up_schedules s JOIN follow_up_steps st ON st.schedule_id = s.id
ORDER BY s.created_at DESC, st.step LIMIT 60;

-- B-7 · opt-out dan jeda per chat (opt_out_phrase = frasa dari DAFTAR pengaturan, bukan isi pesan)
SELECT left(conversation_id::text, 8) AS chat, paused_at IS NOT NULL AS dijeda,
       opted_out_at IS NOT NULL AS opt_out, opt_out_source, opt_out_phrase,
       opt_out_revoked_at IS NOT NULL AS pernah_dicabut
FROM follow_up_chat_controls ORDER BY updated_at DESC;

-- B-8 · tim: aktif atau tidak, dan nomor versi teks (tanpa isi teks)
SELECT t.name AS tim, coalesce(fts.enabled, false) AS follow_up_aktif,
       (SELECT max(v.version_no) FROM follow_up_text_versions v WHERE v.team_id = t.id AND v.step = 1) AS versi_fu1,
       (SELECT max(v.version_no) FROM follow_up_text_versions v WHERE v.team_id = t.id AND v.step = 2) AS versi_fu2
FROM teams t LEFT JOIN follow_up_team_settings fts ON fts.team_id = t.id ORDER BY t.name;

-- B-9 · pengaturan umum follow-up (tanpa baris = nilai bawaan: 480, 1290, 120, 11 frasa)
SELECT send_start_minute, send_end_minute, fu1_offset_minutes, cardinality(optout_phrases) AS jumlah_frasa
FROM follow_up_settings;

-- B-10 · percakapan: channel, tim, status AI, tanda tinjau
SELECT left(cv.id::text, 8) AS chat, ch.name AS channel, t.name AS tim, cv.ai_status, cv.ai_off_reason, cv.review_flag,
       to_char(cv.last_customer_message_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS pesan_pelanggan_terakhir_wib
FROM conversations cv JOIN channels ch ON ch.id = cv.channel_id LEFT JOIN teams t ON t.id = cv.team_id
ORDER BY cv.last_message_at DESC NULLS LAST LIMIT 30;

-- B-10b · ID chat lengkap (untuk kill switch per chat; ganti nama channel uji; ID ini bukan data pelanggan)
SELECT cv.id AS id_chat, right(i.identity_value, 4) AS akhir4_kontak
FROM conversations cv JOIN channels ch ON ch.id = cv.channel_id
JOIN contact_identities i ON i.contact_id = cv.contact_id AND i.identity_type = 'wa_id'
WHERE ch.name = 'GANTI-DENGAN-NAMA-CHANNEL-UJI' ORDER BY cv.last_message_at DESC NULLS LAST;

-- B-11 · audit (nama aksi, hasil, alasan; kolom menyala = arah perubahan flag true/false; tipe dan nama_template terisi pada inbox.message_sent (nama template bukan data pelanggan); alasan bebas kill switch tidak dicetak; jendela 6 jam: ubah `6 hours` sesuai lama uji, PRA-13)
SELECT to_char(occurred_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') AS jam_wib, action, result,
       object_type, CASE WHEN action = 'feature_flag.changed' THEN object_id ELSE left(object_id, 8) END AS objek,
       CASE WHEN starts_with(action, 'kill_switch.') THEN '(alasan bebas tidak dicetak)' ELSE metadata->>'reason' END AS alasan,
       metadata->>'enabled' AS menyala,
       metadata->>'type' AS tipe, metadata->>'templateName' AS nama_template
FROM audit_log
WHERE occurred_at > now() - interval '6 hours'
  AND (starts_with(action, 'follow_up') OR starts_with(action, 'template.') OR starts_with(action, 'kill_switch.')
       OR action IN ('feature_flag.changed', 'inbox.message_sent', 'inbox.send_blocked', 'automation.job_held',
                     'automation.message_sent', 'automation.send_blocked'))
ORDER BY id DESC LIMIT 100;

-- B-12 · hitungan sebelum dan sesudah (bandingkan)
SELECT (SELECT count(*) FROM follow_up_schedules) AS jadwal, (SELECT count(*) FROM follow_up_steps) AS langkah,
       (SELECT count(*) FROM messages WHERE source = 'follow_up') AS pesan_follow_up,
       (SELECT count(*) FROM messages WHERE template_name IS NOT NULL) AS pesan_template,
       (SELECT count(*) FROM whatsapp_templates) AS template_tersimpan,
       (SELECT count(*) FROM audit_log) AS audit_total;

-- B-13 · jadwal aktif tersisa (harapan 0 setelah PUL-1 dan PUL-2)
SELECT count(*) AS jadwal_aktif FROM follow_up_schedules WHERE status = 'aktif';

-- B-14 · eskalasi per chat (tanpa ringkasan isi)
SELECT to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') AS jam_wib, left(conversation_id::text, 8) AS chat,
       kind, reason, routed, intro_status, intro_skip_reason
FROM ai_escalations ORDER BY created_at DESC LIMIT 20;
```

## Lampiran C — Batas jujur, yang tidak tercakup, dan pertanyaan untuk pemilik

### C.1 Yang tidak dapat dipastikan dari repository

- **Keadaan staging sekarang**: image yang terpasang (terakhir yang terbukti di repository `ee9c78b`, 8 Des 2026), jumlah migrasi terapan, status flag, agent Chelsea, isi daftar penerima uji, akun dan 2FA, nilai `AI_REPLY_DELAY_MS` dan `WORKER_INLINE`, anggaran AI bulan berjalan.
- **Ada tidaknya** template APPROVED (dan yang bertombol balasan cepat, **kedua** tombolnya berjenis balasan cepat) di WABA channel uji; **teks FU-1/FU-2** per tim belum diisi pemilik atau sudah (D-60: "diisi pemilik kemudian").
- **Bentuk JSON mentah** tombol balasan cepat dari Meta: belum teramati; TE One tidak menyimpan JSON mentah, jadi bukti hanya `raw_type`, teks tombol terbaca, dan akibatnya (FUP-15).
- **ID chat** untuk kill switch per chat tidak tampil di layar inbox; satu-satunya jalur yang ditemukan di repository adalah kueri B-10b (atau tautan `/inbox?c=<ID>` bila ID sudah diketahui). Tidak diketahui apakah ada tampilan lain.
- **Cara membuat jendela 24 jam tertutup** untuk TPL-3 dan cara memicu timeout nyata (TPL-8), kode galat 131049/131050/131063/131064 (TPL-9, TPL-11) tidak terdokumentasi.
- **Zona waktu dan ICU image production**: tidak ada image production; hanya staging yang dapat dicek.
- **Apakah Caddy langsung menjangkau kontainer `app` yang baru dibuat ulang** (§1.6 langkah 4e): tidak ada bukti di repository; satu-satunya bukti adalah pemeriksaan `GET /api/health` lewat domain staging sesudah tiap pembuatan ulang.

### C.2 Yang tidak ada di daftar sumber (tidak dijadikan butir)

- **FU-2 terkirim nyata** (T+23 jam): daftar sumber hanya menguji FU-1 terkirim dan "tidak ada FU-2" setelah balasan.
- **Dua worker + restart nyata** (CCP 6.3): hanya simulasi di laporan Tahap 6 §5.
- **Peragaan akibat D-65 di staging** (mematikan balasan AI saat jadwal aktif): hanya tertulis sebagai catatan operator.
- **WABA salah / template milik WABA lain terkirim**: tidak dapat dipicu dari layar tanpa mengubah pemetaan WABA; tetap **terbukti simulasi**.
- **Notifikasi D-42 ke staf** (butuh template utility yang disetujui Meta): bagian rencana uji Gate 4, bukan Tahap 6.
- **P110-2/P110-3**: kodenya dikerjakan di PR R2 (P110-2 menambah pengenalan penanda tutup; P110-3 hanya tes penjaga simulasi, **bukan butir uji nyata**). Yang diukur di uji logika AI D-50 butir (3), bukan butir (2): frekuensi bentuk P110-2 pada model nyata (berapa balasan sah yang masih tertahan, berapa balasan dari residu yang terkirim; ADR-0044 §10.6).

### C.3 Perbedaan dokumen dengan repository (repository menang)

1. **Rencana uji Gate 4** kini REVISI 8 "menunggu persetujuan auditor, belum dijalankan"; riwayat revisi 3–7 ada di §12 berkas itu. Prasyarat lama revisi 7 (image `cd2e0c3`, 17 migrasi, jadwal 6–13 Des) kedaluwarsa; repository kini 26 migrasi; angka 23 di audit-pr101-104 §5 juga lama. **Revisi 8 ada (disusun, menunggu persetujuan auditor) dan belum disetujui.**
2. **"Halaman Feature flag"** di beberapa dokumen = bagian **Feature flag** pada halaman **Kill switch & flag** (hanya Super Admin); tidak ada halaman terpisah.
3. **Aksi audit `template.sent` tidak ada.** Pengiriman template manual tercatat `inbox.message_sent` (metadata `type=template`, nama template; terbaca di kolom `tipe` dan `nama_template` pada B-11); penolakan `template.send_blocked` atau `inbox.send_blocked`.
4. **Kill switch fitur "Kirim template otomatis (Tahap 6)"** tampil di halaman tetapi tidak dirujuk kode mana pun; template manual tidak memeriksa kill switch.
5. Teks bantu di halaman **Kill switch & flag** masih berbunyi "otomatisasi nyata (AI sungguhan, follow-up) belum ada" dan "Belum ada chat di Tahap 1": **usang**, jangan dijadikan acuan.
6. **ADR-0050 §10 butir 2** menulis "tanpa menyalakan pengiriman", padahal halaman pengaturan hanya ada selagi `follow_up` menyala.
7. Panduan follow-up §4 menyarankan memeriksa payload tombol lewat "opt-out tercatat"; payload mentah memang tidak disimpan (lihat C.1).
8. **Penanda operasional** hanya sah untuk channel berlingkungan production (`channels_operational_rules`); di staging penjaga `CHANNEL_OPERASIONAL` tidak dapat diandalkan (PRA-4).
9. **Prasyarat "teks FU-1/FU-2 terisi dan tim diaktifkan SEBELUM flag `follow_up` menyala" tidak dapat dipenuhi menurut urutan tertulisnya (sirkuler).** Tertulis di [ADR-0046 §12](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md) (paragraf prasyarat) dan laporan Tahap 6 §12 butir 5(a); D-60 sendiri hanya menulis bahwa tim **tidak dapat diaktifkan** selama teks belum diisi. Padahal halaman `/follow-up` (`src/app/(app)/follow-up/page.tsx`) menampilkan hanya "Belum tersedia" selagi flag mati, dan menyimpan teks serta mengaktifkan tim (`saveFollowUpText`, `setTeamFollowUpEnabled` di `src/modules/follow-up/texts.ts`) keduanya dimulai dengan `needFollowUp()` yang menolak (404 `FEATURE_DISABLED`) bila flag mati. **Penyelesaian yang dipakai runbook (kode mendukungnya; diperiksa saat dokumen ini ditulis, belum diuji nyata):** flag dinyalakan **lebih dulu** di FUP-1 selagi **tidak ada tim yang aktif**; selama tim belum aktif atau belum punya teks sah, tidak ada jadwal yang lahir dan tidak ada follow-up yang dapat terkirim (`src/modules/follow-up/schedule.ts` baris 75–77: alasan `tim_tidak_aktif`; aktivasi tim ditolak 409 `FOLLOW_UP_TEKS_BELUM_LENGKAP` bila FU-1 atau FU-2 belum sah); **baru sesudah itu** pemilik mengisi teks dan mengaktifkan tim di **FUP-3**, **sebelum** percakapan uji pertama (FUP-4). Dengan begitu syarat D-60 terpenuhi (tim tanpa teks tidak pernah aktif); yang berbeda dari bunyi ADR hanyalah urutan terhadap penyalaan flag. Pemilik tidak perlu memutuskan apa pun untuk ini, tetapi auditor perlu tahu bahwa prasyarat itu dibaca sebagai "sebelum percakapan uji pertama", bukan "sebelum flag menyala" (lihat catatan di bawah tabel PRA dan FUP-3).

### C.4 Pertanyaan untuk pemilik (**bukan keputusan**; belum ada ID keputusan)

| # | Pertanyaan |
|---|---|
| **Q-1** | Revisi 8 rencana uji Gate 4 sudah **disusun dan menunggu persetujuan auditor** (belum disetujui). Sampai ada persetujuan tertulis, apakah Bagian 2 runbook boleh dimulai? (Usulan: tidak; PRA-12.) |
| **Q-2** | Apakah **U27, U28, dan U29** (U27 dan U28 dari prompt Tahap 6 §1; U29 = KES-8, usulan auditor pada revisi 8 rencana) mengikat Gerbang-2 seperti U11/U12/U12c/U13/U18? Apakah KES-8 dimasukkan, dan berapa kali boleh dijalankan (nomor versi agent naik dan tidak dapat dikembalikan; rencana Q-2)? Apakah hasil "belum dapat diuji nyata" dapat diterima untuk D-50 butir (2), baik yang punya aturan tertulis pada skenario Bagian 1 rencana (daftar tidak tertutup: Gerbang-2 butir 4) maupun yang tidak? Di mana keputusan "D-50 butir (2) terpenuhi" dicatat? (Di rencana: Q-1 dan Q-2.) |
| **Q-3** | Cek P115-1/P115-2 (FUP-2) membutuhkan `follow_up` menyala, padahal D-50 (2) dan D-62 melarang sebelum Gerbang-2. Apakah setuju dikerjakan di FUP-2 (sesudah Gerbang-2, sebelum tim mana pun diaktifkan), atau ingin dilakukan lebih awal (butuh keputusan)? |
| **Q-4** | D-60: teks FU-1/FU-2 diisi pemilik. Bolehkah teks **sementara khusus uji** dipakai di staging mengingat versi teks tidak dapat dihapus? Siapa yang menulisnya? |
| **Q-5** | Bolehkah pengaturan **global** (Waktu FU-1 minimal 15 menit; jam kirim) diubah sementara untuk mempercepat uji lalu dikembalikan? Bawaan runbook: **tidak diubah**. |
| **Q-6** | Apakah template APPROVED yang dibutuhkan (PRA-10: biasa; bertombol balasan cepat "Stop"/"Berhenti" **dan** satu tombol lain yang juga balasan cepat, bukan URL atau telepon; dan satu template CONTOH untuk diubah/dijeda) sudah ada atau akan disiapkan pemilik? Siapa yang mengubah/menghapus template CONTOH untuk TPL-4? |
| **Q-7** | Perlukah **FU-2 terkirim nyata** (sekitar 23 jam menunggu; perkiraan) dan **uji dua worker + restart nyata** ditambahkan ke daftar? |
| **Q-8** | Perlukah peragaan akibat **D-65** (jadwal tetap jalan saat balasan AI dimatikan) dilakukan di staging, atau cukup dibaca? |
| **Q-9** | Setelah uji: izin `template.*`/`followup.*` yang diberikan sementara dicabut atau dibiarkan untuk UAT? Kill switch tertentu dibiarkan menyala sebagai pengaman, atau semua dilepas? |
| **Q-10** | Berapa ponsel staf yang tersedia (runbook butuh empat: A, B, T, dan C; T harus mengirim pesan pertamanya ≥24 jam sebelum TPL-3, PRA-3)? Siapa penguji, operator, dan Super Admin (inisial), kapan pelaksanaannya di dalam jendela uji staging D-68 (31 Des 2026 – 13 Jan 2027), dan ke mana bukti dikirim (nama berkas usulan di PUL-11)? Apakah ada pembaca layar dan peramban nyata untuk TPL-12/FUP-17? |
| **Q-11** | ADR-0050 §10 butir 3: apakah frasa opt-out bawaan (khususnya delapan frasa D-66) **boleh dihapus sama sekali** oleh pengelola, atau perlu **dikunci** (tidak dapat dihapus)? Sampai diputuskan, perilakunya: boleh dihapus, dengan konfirmasi (diuji di FUP-2); ADR-0050 §5 mencatat opsi "melarang penghapusan" untuk pemilik bila ingin kebijakan lebih ketat. Runbook tidak mengusulkan jawaban. |
