# TAHAP 5 — Label, Pipeline, dan Laporan Dasar (v2)

**Peran:** Lead Full-Stack Developer, CRM Application Architect, dan Application Security Engineer.
**Target waktu:** 13 – 26 Jan 2027 · **Gate 5:** ±26 Jan 2027
Boleh dimulai setelah Gate 3, karena label manual, label kata kunci, dan pipeline tidak bergantung pada AI.

---

## 0. Baca dulu

`AGENTS.md`, `docs/decisions.md` (D-04, D-11, D-17, D-23), laporan Tahap 1–4, dan GATE-CHECKLIST Gate 5.

## 1. Gate masuk

- Gate 3 diterima.
- Kondisi label **berbasis AI** hanya dikerjakan jika Gate 4 diterima **dan** D-04 memasukkannya ke cakupan go-live. Default: dibuat setelah go-live di balik feature flag yang mati.

## 2. Tujuan

- Label manual dan label otomatis berbasis kata kunci.
- Pipeline yang dapat dikonfigurasi dan terhubung ke chat.
- Laporan dasar untuk mengukur respons dan konversi.

## 3. Di luar lingkup

Follow-up (Tahap 6), integrasi Training & Operations, pelabelan ulang data lama (backfill), pembuatan data pipeline otomatis dari label.

---

# BAGIAN A — LABEL

## 4. Pengelolaan label

- Buat, ubah nama, pilih warna, tambah keterangan, aktifkan atau arsipkan.
- Lihat apakah label dipakai oleh aturan otomatis.
- Nama label tidak boleh duplikat dengan cara yang membingungkan. Gunakan arsip, bukan hapus, agar riwayat terjaga.

Contoh label data uji (bertanda CONTOH): Demi Chef Offline · Demi Chef Online · Chef de Partie Offline · TOT Instruktur · TOT Master Trainer · Digital Marketing · Desa Wisata · Makassar · Tertarik · Ingin segera daftar · Sudah daftar · Lead Nyasar.

Label adalah data internal TE One. Label **tidak** tersinkron ke WhatsApp Business App maupun Halo AI.

## 5. Label manual di chat

- Lihat, tambah, hapus, dan cari label.
- Riwayat mencatat: label, percakapan, channel, aksi, pengguna, waktu, dan asal (manual/otomatis).
- Label melekat pada **percakapan per channel**. Label tidak menyebar otomatis ke percakapan kontak yang sama di channel lain.

## 6. Aturan label otomatis

Setiap aturan memiliki: nama, label tujuan, channel, agent (opsional), kondisi, status aktif/nonaktif, pengaturan **berjalan saat AI Off** (D-17, default mati), fitur simulasi, serta versi dan riwayat.

**Kondisi kata/frasa (wajib untuk go-live):**
- Normalisasi huruf besar/kecil dan spasi.
- UI menjelaskan bahwa pencocokan literal tidak memahami maksud atau penyangkalan pelanggan.

**Kondisi berbasis AI** (di balik flag; aktif hanya jika diputuskan di D-04):
- Model hanya boleh memilih dari label yang diizinkan.
- Hasil divalidasi di server.
- Hasil ambigu atau gagal → status *perlu ditinjau*, label tidak diterapkan.
- Catat provider, versi aturan, dan hasil evaluasi.

## 7. Simulasi aturan

Masukkan pesan contoh, lalu tampilkan hasilnya: **cocok / tidak cocok / perlu ditinjau**, beserta alasannya. Simulasi tidak berdampak apa pun pada chat, WhatsApp, AI, pipeline, atau follow-up.

## 8. Waktu pemrosesan

Aturan hanya berjalan pada **pesan pelanggan baru** setelah aturan aktif.

Aturan **tidak** berjalan untuk: history, webhook duplikat, pesan keluar dari TE One, echo dari HP, dan data lama. Tidak ada backfill otomatis.

## 9. Mencegah label ganda dan benturan dengan admin

- Event yang sama tidak menambahkan label berulang.
- Satu label hanya tampil sekali pada satu chat, walaupun beberapa aturan cocok.
- Label yang dihapus admin tidak ditambahkan kembali oleh event atau job lama.
- Pesan pelanggan baru setelah penghapusan tetap boleh dievaluasi.
- Aturan yang sudah dinonaktifkan tidak diterapkan dari job lama.
- Agent dan channel diperiksa ulang sebelum label diterapkan.

## 10. Status hasil auto-label

Status: menunggu proses · diterapkan · tidak ada aturan yang cocok · perlu ditinjau · dilewati (AI Off) · gagal diproses.

Pengguna berizin dapat memproses ulang. **Pemrosesan label tidak pernah mengirim pesan, menyalakan AI, atau membuat follow-up.**

---

# BAGIAN B — PIPELINE

## 11. Beberapa pipeline (D-11)

Tiga pipeline default. Daftar status setiap pipeline dapat diatur, dan setiap status memiliki kategori **Terbuka / Menang / Gagal**.

| Pipeline | Status default |
|---|---|
| **Admisi** | Lead Baru → Tertarik → Penawaran Dikirim → Menunggu Bayar → Closing (Menang) / Gagal |
| **Kemitraan** | Lead → Kebutuhan Digali → Proposal → Negosiasi → Deal (Menang) / Gagal |
| **Komplain Hotline** | Baru → Diproses → Menunggu Peserta → Selesai (Menang) / Ditutup tanpa penyelesaian (Gagal) |

## 12. Kolom

**Tujuh kolom yang telah disepakati:**
1. Judul
2. Status
3. Chat terkait
4. Deskripsi
5. Prioritas (Tidak ada / Rendah / Sedang / Tinggi)
6. Tenggat
7. PIC

**Kolom tambahan (D-11):**
- **Nilai (Rp)**;
- **Alasan gagal** — wajib saat status berkategori Gagal; daftar alasan dapat diatur;
- **Sumber lead** — otomatis dari percakapan, hanya baca;
- **Kategori keluhan** — khusus pipeline Komplain (D-23).

## 13. Operasi

- Buat data dari halaman pipeline, atau dari chat lewat tombol **"Buat data pipeline"** (relasi ke percakapan dan channel terisi otomatis).
- Ubah, arsipkan, dan buka chat terkait (sesuai izin).
- Judul dan status wajib diisi. Chat terkait boleh kosong, tetapi ditandai jelas.
- Relasi memakai ID percakapan, bukan salinan nama pelanggan.
- PIC hanya dapat dipilih dari pengguna aktif; riwayat PIC lama tetap dapat diperiksa.
- PIC pipeline berbeda dari PIC chat.

## 14. Tenggat

- Zona waktu tampilan: Asia/Jakarta.
- Tanggal tanpa waktu tidak boleh berubah makna.
- Tenggat yang kosong ditandai jelas.
- Tidak ada pengingat otomatis pada tahap ini.

## 15. Tampilan

- Tabel dengan filter (status, prioritas, PIC, tenggat, channel, pipeline), pencarian, pengurutan, dan pagination.
- Tampilan papan (kanban) bersifat opsional.

## 16. Pembaruan bersamaan

Gunakan versi data. Konflik terdeteksi dan ditampilkan ke pengguna. Tidak boleh ada perubahan yang menimpa secara diam-diam.

## 17. Akses ke chat terkait

Pengguna yang boleh melihat pipeline tetapi tidak berizin pada suatu channel hanya melihat data pipeline-nya, **tanpa** isi chat, identitas pelanggan, atau ringkasan pesan. Aturan ini juga berlaku pada pencarian, jumlah data, dan API.

## 18. Persiapan integrasi Training & Operations

Gunakan ID internal yang stabil dan dokumentasikan relasinya. Jangan membuat koneksi ke sistem lain.

---

# BAGIAN C — LAPORAN DASAR

## 19. Halaman Laporan

Membutuhkan izin `laporan.lihat` dan mengikuti cakupan channel. Pengguna dapat memilih periode dan channel.

- Jumlah percakapan baru per channel per hari.
- **Waktu respons pertama** (median dan p90): AI vs admin; waktu dari eskalasi sampai admin membalas.
- Jumlah eskalasi per alasan dan per tim.
- Jumlah lead per sumber (referral iklan / tanpa referral).
- Pipeline: jumlah dan total nilai per status; **konversi Lead → Menang per sumber lead**; alasan gagal teratas.
- Komplain: jumlah per kategori dan waktu penyelesaian.

Definisi setiap metrik ditulis di dokumentasi. Angka dihitung dari data nyata, bukan perkiraan.

## 20. Ekspor CSV

- Membutuhkan izin khusus `data.ekspor`.
- Mengikuti cakupan channel.
- Setiap ekspor teraudit.
- Secara default tidak menyertakan isi chat.

---

# BAGIAN D — HAK AKSES, AUDIT, DATABASE

## 21. Hak akses

lihat label · kelola label · tambah/hapus label di chat · lihat aturan · kelola dan aktifkan aturan · simulasi aturan · lihat pipeline · buat data pipeline · ubah data pipeline · arsipkan data pipeline · kelola definisi pipeline dan status · lihat laporan · ekspor data.

Semua diperiksa di server.

## 22. Audit

Semua perubahan label dan aturan; perubahan pipeline (status, prioritas, PIC, tenggat, nilai, relasi chat, arsip); setiap ekspor. Untuk perubahan otomatis, catat ID dan versi aturan.

## 23. Database

- Skema label, relasi label–chat, aturan otomatis, pipeline, dan definisi status.
- Indeks untuk filter dan laporan.
- Migrasi diuji pada database kosong dan pada snapshot data Tahap 1–4.
- Tidak ada cascade delete yang berbahaya.

---

## 24. CCP Tahap 5

Wajib lulus: **GATE-CHECKLIST bagian C — Gate 5 (5.1–5.7)**.

## 25. Uji minimum

**Label manual**
- Buat dan ubah label; beberapa label pada satu chat; hapus label.
- Arsipkan label tanpa merusak riwayat.
- Pengguna tanpa izin ditolak.
- Kontak yang sama di dua channel tidak otomatis mendapat label yang sama.

**Label otomatis**
- Kata kunci cocok → label diterapkan; tidak cocok → tidak ada label.
- Beberapa aturan cocok tanpa label ganda.
- Webhook duplikat tidak menimbulkan perubahan ganda.
- History dan echo dari HP tidak memicu aturan.
- Aturan nonaktif tidak menerapkan label.
- Label yang dihapus admin tidak ditambahkan kembali oleh event lama; pesan baru setelah penghapusan tetap dievaluasi.
- Pergantian agent/channel tidak menyebabkan label masuk ke chat yang salah.
- Pengaturan AI Off (D-17): kedua kondisi diuji.
- Pemrosesan label tidak menyalakan AI dan tidak mengirim pesan.

**Kondisi berbasis AI** (hanya jika flag aktif): kondisi yang jelas menghasilkan label yang sesuai; hasil ambigu berstatus *perlu ditinjau*; provider gagal tidak menerapkan label apa pun.

**Pipeline**
- Buat, ubah status, prioritas, tenggat, PIC, dan nilai.
- Alasan gagal wajib saat status Gagal.
- Buat dari chat; buka chat dari data pipeline; data tanpa chat ditandai jelas.
- Tiga pipeline dengan status yang berbeda.
- Pencarian, filter, dan pengurutan.
- Pengguna tanpa izin ditolak; chat dari channel tak berizin tidak bocor lewat pipeline.
- Dua admin mengubah data yang sama bersamaan → konflik terdeteksi.
- Relasi chat tidak hilang setelah perubahan status atau PIC.

**Laporan**
- Minimal **3 metrik** dicocokkan dengan hitungan manual dari data uji.
- Laporan dan ekspor mengikuti izin channel; ekspor teraudit.

**Regresi:** seluruh test `@tahap-1` sampai `@tahap-4` lulus; tidak ada follow-up yang dibuat atau dikirim; migrasi tidak merusak data lama. Golden E2E G6 berjalan.

**Uji nyata dengan nomor uji:** peserta mengirim pesan yang cocok aturan → label diterapkan pada chat yang benar → data pipeline dibuat dari chat → status dan PIC diubah → chat dibuka kembali dari pipeline → semua perubahan tercatat di audit.

## 26. Kriteria selesai

Memenuhi **Gate 5**. Tahap 5 **belum lulus penuh** jika: label tertukar antarnomor, event duplikat menimbulkan perubahan berulang, pengguna tanpa izin dapat melihat atau mengubah data, pipeline kehilangan relasi chat, perubahan dua admin saling menimpa tanpa terdeteksi, atau angka laporan tidak cocok dengan hitungan manual.

## 27. Dokumen yang diserahkan

- Panduan label dan aturan otomatis, termasuk perilaku saat AI Off.
- Panduan pipeline dan relasinya dengan chat.
- Definisi metrik laporan.
- Daftar hak akses.
- Perubahan database dan migrasi.
- Laporan `docs/reports/tahap-5.md`.
