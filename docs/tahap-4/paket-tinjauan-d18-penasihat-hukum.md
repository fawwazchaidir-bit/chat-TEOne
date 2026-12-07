# Paket tinjauan D-18 untuk penasihat hukum — TE One (draf 4 Des 2026; klaim diperiksa ulang terhadap repo 7 Des 2026)

> **Status: DRAF untuk dikirim pemilik. Bukan nasihat hukum.** Disusun developer dari keadaan sistem per 4 Des 2026; **klaim faktualnya diperiksa ulang terhadap kode dan dokumen repository pada 7 Des 2026** (temuan audit R52-14). Angka retensi production adalah **arah yang disetujui pemilik, final setelah tinjauan ini**, bukan keputusan hukum. Penanda **[ISI]** = fakta yang tidak tercatat di repository dan harus diisi pemilik sebelum paket dikirim. Tidak memuat data pelanggan, nomor lengkap, atau rahasia.

## 1. Tujuan permintaan
Mohon tinjauan atas rancangan pemrosesan data pelanggan di **TE One** (platform CRM percakapan WhatsApp milik Trilogika Edutama) dan atas **Kebijakan Privasi** yang menyertainya, terhadap **UU No. 27 Tahun 2022 (UU PDP)** dan peraturan turunannya. Tinjauan ini **syarat sebelum data pelanggan asli masuk production** (D-18). Staging **dirancang tanpa data pelanggan asli** (D-18): hanya nomor uji milik staf dan percakapan uji; pesan dari pengirim di luar daftar uji dikarantina dan payload-nya dibuang. Ini berdasarkan pernyataan pemilik dan pengaman sistem, **belum diverifikasi independen**.

## 2. Gambaran singkat sistem
- TE One dirancang memakai **Meta WhatsApp Cloud API resmi** saja dan menyimpan percakapan agar tim dapat membalas. Saat ini hanya **satu nomor uji** (channel Kemitraan Uji) yang terhubung ke TE One; nomor Admisi dan Hotline masih pada layanan lama dan belum dipindahkan.
- Pada tahap uji berikutnya, **asisten AI** dapat menjawab pertanyaan program dari sumber resmi lembaga, dan **eskalasi ke staf** bila perlu. Panggilan AI direncanakan lewat **OpenRouter** (D-09; sambungan teknis terbukti nyata pada uji 1 Des 2026), yang meneruskannya ke penyedia model yang **tidak dikunci ke satu perusahaan** (penyedia yang menjawab dicatat per panggilan). **Belum ada pelanggan nyata yang dilayani AI.**
- Pengguna awal ±10 orang (staf). Bahasa antarmuka Indonesia. Zona waktu bisnis Asia/Jakarta.

## 3. Aliran data pribadi
| Data | Dari → ke | Tujuan | Status sistem (jujur) |
|---|---|---|---|
| Pesan, media, nomor, nama profil, ID kontak WhatsApp | Pelanggan ↔ Meta ↔ TE One | Melayani pelanggan | Kode ada. **Belum ada koneksi ke nomor operasional** (Admisi dan Hotline tidak disentuh). Staging terhubung ke Meta nyata hanya lewat satu nomor uji (Kemitraan Uji), menurut pernyataan pemilik 25 Nov 2026 (artefak belum terlampir, jadi belum berstatus terbukti nyata); nomor itu direncanakan menjadi nomor operasional pertama tetapi saat ini belum dipublikasikan dan belum melayani pelanggan |
| Isi chat dan media tersimpan | TE One (database dan filesystem privat) | Riwayat layanan | Isi chat disimpan di database PostgreSQL; media di filesystem privat pada volume persisten (hanya dapat diakses lewat pemeriksaan izin). **Pembersih/arsip otomatis untuk isi chat dan media belum ada** (satu-satunya pembersih berkala adalah untuk payload webhook mentah). **Media ikut dicadangkan:** `backup-rotate` membuat `<db>-<stamp>.media.tar.gpg` terenkripsi, menyimpan 7 set terakhir, dan menyalin set baru ke luar VPS (bukti: `docs/gates/gate-3.md`, set `20261204T073237Z`; log offsite ditampilkan pemilik dan tidak diverifikasi auditor). Lokasi/penyedia salinan offsite: lihat baris Backup |
| Konteks percakapan minimum ke penyedia AI | TE One → OpenRouter → penyedia model | Menyusun jawaban | **Nomor telepon dan nama profil tidak dikirim.** Telepon/email/alamat/nomor identitas disamarkan secara **heuristik** (nama orang, angka yang dieja, alamat tanpa penanda **tidak** tertangkap). **Nama dan kota yang diketik pelanggan ikut terkirim** (D-38). Pemilik **menyatakan** opsi pelatihan/logging di akun OpenRouter dimatikan; **belum diverifikasi** developer maupun auditor (tidak ada bukti pengaturan akun di repository). Setiap permintaan menyertakan preferensi `data_collection=deny`, tetapi penegakannya oleh OpenRouter dan penyedia model **belum terbukti**. **Syarat retensi penyedia belum diverifikasi** |
| Nomor WhatsApp **staf** per tim | TE One → Meta (template notifikasi) | Memberi tahu staf ada eskalasi | Tabel `team_notify_contacts`; diisi pengguna berizin `team.manage`. Nomor **tampil tersamar** di antarmuka dan audit, tetapi di database tersimpan **utuh (tanpa enkripsi kolom)** dan dikirim utuh ke Meta sebagai penerima template. **Sistem tidak mencatat persetujuan staf**; persetujuan adalah prasyarat prosedural pemilik dan belum tercatat (temuan D42-C terbuka). Isi notifikasi tidak memuat data pelanggan (hanya alasan, nama tim, referensi pendek) |
| Catatan internal percakapan, catatan pengalihan | TE One | Koordinasi tim | Tabel `conversation_notes` (append-only). **Penghapusan atas permintaan belum ada** (G3-A05) |
| Audit log | TE One | Akuntabilitas | Append-only (trigger database dan hak akses); tidak menyimpan rahasia maupun isi chat lengkap, tetapi dapat memuat **teks bebas operasional singkat** (mis. alasan kill switch) yang kebijakannya belum ditetapkan. **Kebijakan arsip/hapus belum diputuskan** |
| Catatan pemakaian AI (`ai_runs`), eskalasi, notifikasi | TE One | Biaya, bukti, tindak lanjut | Disimpan. **Masa simpan belum ditetapkan** |
| Backup | TE One (VPS) → penyimpanan **di luar VPS**: Google Drive, akun terpisah dari VPS (menurut `docs/reports/bukti/restore-staging-2026-11-26.md`); pemilik akun dan wilayah/negara penyimpanan: **[ISI]** | Pemulihan | Backup harian terenkripsi (gpg AES-256 + checksum SHA-256) untuk **database dan media**. VPS menyimpan 7 set terakhir (±7 hari); salinan di luar VPS dihapus setelah 8 hari. Passphrase enkripsi dibaca dari berkas di VPS, sehingga kebijakan D-12 "kunci terpisah dari VPS" **belum sepenuhnya terpenuhi** (dilaporkan di `docs/backup-restore.md`). Backup memuat isi chat: permintaan hapus baru benar-benar hilang dari backup setelah masa simpan ini lewat. Berlaku untuk staging; backup production belum ada |
| Hosting | VPS khusus TE One (usulan D-19) | Seluruh data | Lokasi/penyedia VPS staging: **[ISI]** (tidak tercatat di repository). **Lokasi server production belum ditetapkan (D-19 Terbuka)** |

## 4. Retensi (D-18) yang ditinjau
D-18 sudah **Diputuskan untuk staging** (26 Nov 2026). Untuk production, **arah** angka di bawah disetujui pemilik dan menjadi final setelah tinjauan ini. Baris Insiden hanya diputuskan untuk staging; usulan production belum ada.

| Data | Arah production | Catatan |
|---|---|---|
| Payload webhook mentah | ≤ 30 hari | Pembersih **sudah dibuat dan dijalankan oleh worker** (kolom payload dikosongkan untuk event selesai/gagal/terkarantina yang lebih tua dari 30 hari; baris event tetap sebagai jejak). **Terbukti simulasi** (uji integrasi dengan waktu dimajukan); belum ada bukti hasil purge di staging nyata |
| Isi chat dan media | 2 tahun, lalu arsip/hapus | Pembersih **belum ada** |
| Log teknis (tanpa isi chat) | 90 hari (staging 30) | Sebagian: log akses Caddy dipangkas 720 jam (nilai staging; konfigurasi 90 hari production belum ada). Log kontainer baru dibatasi **ukuran** (10 MB × 10 berkas), belum umur. Tabel `login_attempts` (email/IP) belum punya pembersih |
| Permintaan akses/hapus dari pelanggan | ≤ 14 hari kerja, oleh pengguna berwenang, teraudit | Prosedur dan alat **belum ada** |
| Insiden data | Catat jumlah, hapus ≤ 3 hari kerja (staging) | Perlu ditinjau untuk production (kewajiban pemberitahuan) |
| Audit log, `ai_runs`, eskalasi, notifikasi, catatan | **Belum ditetapkan** | Mohon rekomendasi |

## 5. Pertanyaan untuk penasihat hukum
1. **Dasar pemrosesan:** apa dasar hukum yang tepat untuk menyimpan percakapan pelanggan dan menjawab otomatis dengan AI (persetujuan, kepentingan sah, pelaksanaan layanan)? Apakah perlu persetujuan eksplisit yang tercatat, dan bagaimana bentuknya di WhatsApp?
2. **Pengungkapan AI (D-41, Opsi A):** pemilik memilih mengungkapkan penggunaan AI **hanya di Kebijakan Privasi**, bukan di sapaan. Cukupkah menurut hukum? Apakah ada kewajiban pemberitahuan di titik interaksi?
3. **Pemrosesan otomatis:** apakah pelanggan berhak menolak/keberatan atas pemrosesan otomatis, dan bagaimana kami menyediakan jalur "minta dilayani staf"?
4. **Transfer lintas negara:** data ke **Meta**, **OpenRouter**, penyedia model, dan **Google Drive** (salinan backup terenkripsi di luar VPS; wilayah penyimpanan [ISI]) — kemungkinan di luar Indonesia. Syarat apa yang harus dipenuhi (kesetaraan perlindungan, perjanjian, pemberitahuan)? Apakah perlu perjanjian pemrosesan data dengan penyedia?
5. **Penyamaran data yang hanya heuristik:** apakah pengiriman nama dan kota (diketik pelanggan) ke penyedia AI dapat diterima dengan pengungkapan, atau perlu mitigasi tambahan?
6. **Retensi:** apakah usulan di bagian 4 wajar? Rekomendasi masa simpan untuk audit log, `ai_runs`, catatan internal, dan media.
7. **Hak subjek data:** apakah ≤ 14 hari kerja untuk akses dan hapus (angka D-18; **koreksi belum kami beri batas waktu**) sesuai ketentuan? Siapa yang berwenang memprosesnya? Apakah audit log boleh menyimpan jejak bahwa penghapusan dilakukan?
8. **Insiden data pribadi:** prosedur dan batas waktu pemberitahuan ke pelanggan dan otoritas; peran kami sebagai pengendali data.
9. **Data staf:** nomor WhatsApp staf untuk notifikasi (dasar pemrosesan dan persetujuan staf).
10. **Kebijakan Privasi:** tinjau draf revisi (lampiran A); bagian mana yang harus diubah sebelum dipublikasikan dan sebelum AI menjawab pelanggan nyata?
11. **Penunjukan pejabat/petugas pelindungan data:** apakah wajib bagi lembaga dengan skala ini?
12. **Hosting:** syarat lokasi penyimpanan data untuk production (D-19), bila ada.

## 6. Lampiran yang dikirim (semuanya ada di repository; kirim sebagai PDF/teks, tanpa nomor lengkap)
| Lampiran | Berkas |
|---|---|
| A. Draf revisi Kebijakan Privasi (+ catatan AI bagian 3–4) | `docs/tahap-2/draf-kebijakan-privasi.md` |
| B. Klasifikasi data dan rancangan retensi | `docs/klasifikasi-data-dan-retensi.md` |
| C. Keputusan D-09, D-18, D-38, D-41, D-42 | `docs/decisions.md` (kutip baris terkait) |
| D. Opsi dan data yang dikirim ke penyedia AI (§4) | `docs/tahap-4/opsi-d09-provider-ai.md` — **catatan:** §4 itu usulan awal auditor 26 Nov; baris "nama lengkap tidak dikirim" telah digantikan **D-38** (nama dan kota yang diketik pelanggan ikut terkirim). Yang berlaku: D-09, D-38, dan draf Kebijakan Privasi bagian 3 |
| E. Notifikasi staf (data yang dikirim) | `docs/adr/0025-notifikasi-eskalasi-ke-staf-tim-whatsapp-template-tahap-4.md` |
| F. Catatan pengalihan, retensi tabel Tahap 3 | `docs/adr/0029-catatan-pengalihan-dan-umur-pesan-di-titik-komit.md` |

## 7. Yang diharapkan dari tinjauan
Jawaban tertulis atas pertanyaan §5 dan daftar perubahan yang diwajibkan sebelum go-live. Developer lalu menutup: pembersih retensi, prosedur hapus/akses, perubahan teks Kebijakan Privasi, dan mencatat D-18 production **Diputuskan** di `docs/decisions.md`.

## 8. Batas jujur
- Dokumen ini ringkasan teknis, bukan opini hukum, dan tidak menggantikan tinjauan.
- Beberapa kontrol baru **terbukti simulasi** atau **belum dibuat** (lihat kolom status §3). Klaim faktual dalam dokumen ini diperiksa ulang terhadap repository pada 7 Des 2026; yang tidak dapat dibuktikan dari repository ditandai **[ISI]** atau ditulis sebagai "pernyataan pemilik".
- Fitur AI belum menjawab pelanggan nyata; Kebijakan Privasi lama tetap berlaku sampai tinjauan selesai (jangan dipublikasikan lebih awal).
