# Paket tinjauan D-18 untuk penasihat hukum — TE One (draf 4 Des 2026)

> **Status: DRAF untuk dikirim pemilik. Bukan nasihat hukum.** Disusun developer dari keadaan sistem per 4 Des 2026. Semua angka retensi adalah **usulan**, bukan keputusan hukum. Tidak memuat data pelanggan, nomor lengkap, atau rahasia.

## 1. Tujuan permintaan
Mohon tinjauan atas rancangan pemrosesan data pelanggan di **TE One** (platform CRM percakapan WhatsApp milik Trilogika Edutama) dan atas **Kebijakan Privasi** yang menyertainya, terhadap **UU No. 27 Tahun 2022 (UU PDP)** dan peraturan turunannya. Tinjauan ini **syarat sebelum data pelanggan asli masuk production** (D-18). Staging saat ini **tidak** menyimpan data pelanggan asli.

## 2. Gambaran singkat sistem
- Pelanggan menghubungi lembaga lewat WhatsApp (Meta WhatsApp Cloud API resmi). TE One menyimpan percakapan agar tim dapat membalas.
- Pada tahap uji berikutnya, **asisten AI** dapat menjawab pertanyaan program dari sumber resmi lembaga, dan **eskalasi ke staf** bila perlu. AI dipanggil lewat **OpenRouter** (D-09).
- Pengguna awal ±10 orang (staf). Bahasa antarmuka Indonesia. Zona waktu bisnis Asia/Jakarta.

## 3. Aliran data pribadi
| Data | Dari → ke | Tujuan | Status sistem (jujur) |
|---|---|---|---|
| Pesan, media, nomor, nama profil, ID kontak WhatsApp | Pelanggan ↔ Meta ↔ TE One | Melayani pelanggan | Kode ada; **belum ada koneksi nyata ke nomor operasional**; uji memakai nomor non-operasional |
| Isi chat dan media tersimpan | TE One (database dan filesystem privat) | Riwayat layanan | Disimpan. **Pembersih/arsip otomatis belum ada** (media di filesystem **tanpa backup**) |
| Konteks percakapan minimum ke penyedia AI | TE One → OpenRouter → penyedia model | Menyusun jawaban | **Nomor telepon dan nama profil tidak dikirim.** Telepon/email/alamat/nomor identitas disamarkan secara **heuristik** (nama orang, angka yang dieja, alamat tanpa penanda **tidak** tertangkap). **Nama dan kota yang diketik pelanggan ikut terkirim** (D-38). Opsi pelatihan/logging di akun OpenRouter diatur **mati**; **belum diverifikasi** syarat retensi penyedia |
| Nomor WhatsApp **staf** per tim | TE One → Meta (template notifikasi) | Memberi tahu staf ada eskalasi | Tabel `team_notify_contacts`; tampil tersamar; diisi **dengan persetujuan staf**. Isi notifikasi tidak memuat data pelanggan (hanya alasan, nama tim, referensi pendek) |
| Catatan internal percakapan, catatan pengalihan | TE One | Koordinasi tim | Tabel `conversation_notes` (append-only). **Penghapusan atas permintaan belum ada** (G3-A05) |
| Audit log | TE One | Akuntabilitas | Append-only; tanpa rahasia dan tanpa isi chat lengkap. **Kebijakan arsip/hapus belum diputuskan** |
| Catatan pemakaian AI (`ai_runs`), eskalasi, notifikasi | TE One | Biaya, bukti, tindak lanjut | Disimpan. **Masa simpan belum ditetapkan** |
| Backup | VPS | Pemulihan | Rotasi 7 hari (staging, D-12); backup terenkripsi |
| Hosting | VPS tersendiri | Seluruh data | **Lokasi server production belum ditetapkan (D-19 Terbuka)** |

## 4. Usulan retensi (D-18) yang ditinjau
| Data | Usulan production | Catatan |
|---|---|---|
| Payload webhook mentah | ≤ 30 hari | Sudah dijalankan worker |
| Isi chat dan media | 2 tahun, lalu arsip/hapus | Pembersih **belum ada** |
| Log teknis (tanpa isi chat) | 90 hari (staging 30) | Sebagian ada |
| Permintaan akses/hapus dari pelanggan | ≤ 14 hari kerja, oleh pengguna berwenang, teraudit | Prosedur dan alat **belum ada** |
| Insiden data | Catat jumlah, hapus ≤ 3 hari kerja (staging) | Perlu ditinjau untuk production (kewajiban pemberitahuan) |
| Audit log, `ai_runs`, eskalasi, notifikasi, catatan | **Belum ditetapkan** | Mohon rekomendasi |

## 5. Pertanyaan untuk penasihat hukum
1. **Dasar pemrosesan:** apa dasar hukum yang tepat untuk menyimpan percakapan pelanggan dan menjawab otomatis dengan AI (persetujuan, kepentingan sah, pelaksanaan layanan)? Apakah perlu persetujuan eksplisit yang tercatat, dan bagaimana bentuknya di WhatsApp?
2. **Pengungkapan AI (D-41, Opsi A):** pemilik memilih mengungkapkan penggunaan AI **hanya di Kebijakan Privasi**, bukan di sapaan. Cukupkah menurut hukum? Apakah ada kewajiban pemberitahuan di titik interaksi?
3. **Pemrosesan otomatis:** apakah pelanggan berhak menolak/keberatan atas pemrosesan otomatis, dan bagaimana kami menyediakan jalur "minta dilayani staf"?
4. **Transfer lintas negara:** data ke **Meta**, **OpenRouter**, dan penyedia model (kemungkinan di luar Indonesia). Syarat apa yang harus dipenuhi (kesetaraan perlindungan, perjanjian, pemberitahuan)? Apakah perlu perjanjian pemrosesan data dengan penyedia?
5. **Penyamaran data yang hanya heuristik:** apakah pengiriman nama dan kota (diketik pelanggan) ke penyedia AI dapat diterima dengan pengungkapan, atau perlu mitigasi tambahan?
6. **Retensi:** apakah usulan di bagian 4 wajar? Rekomendasi masa simpan untuk audit log, `ai_runs`, catatan internal, dan media.
7. **Hak subjek data:** apakah ≤ 14 hari kerja untuk akses/koreksi/hapus sesuai ketentuan? Siapa yang berwenang memprosesnya? Apakah audit log boleh menyimpan jejak bahwa penghapusan dilakukan?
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
| D. Opsi dan data yang dikirim ke penyedia AI (§4) | `docs/tahap-4/opsi-d09-provider-ai.md` |
| E. Notifikasi staf (data yang dikirim) | `docs/adr/0025-notifikasi-eskalasi-ke-staf-tim-whatsapp-template-tahap-4.md` |
| F. Catatan pengalihan, retensi tabel Tahap 3 | `docs/adr/0029-catatan-pengalihan-dan-umur-pesan-di-titik-komit.md` |

## 7. Yang diharapkan dari tinjauan
Jawaban tertulis atas pertanyaan §5 dan daftar perubahan yang diwajibkan sebelum go-live. Developer lalu menutup: pembersih retensi, prosedur hapus/akses, perubahan teks Kebijakan Privasi, dan mencatat D-18 production **Diputuskan** di `docs/decisions.md`.

## 8. Batas jujur
- Dokumen ini ringkasan teknis, bukan opini hukum, dan tidak menggantikan tinjauan.
- Beberapa kontrol baru **terbukti simulasi** atau **belum dibuat** (lihat kolom status §3). Tidak ada kontrol yang diklaim lebih dari kenyataannya.
- Fitur AI belum menjawab pelanggan nyata; Kebijakan Privasi lama tetap berlaku sampai tinjauan selesai (jangan dipublikasikan lebih awal).
