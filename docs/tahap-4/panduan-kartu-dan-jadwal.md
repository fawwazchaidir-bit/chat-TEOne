# Panduan: memasukkan Kartu Program dan JADWAL AKTIF (staging)

> Fitur di balik flag `ai_agents` (Super Admin menyalakannya di **Kill switch & flag**) dan izin **Kelola Kartu Program** / **Terbitkan Kartu Program** (cakupan semua channel). Banner di tiap halaman mengikuti flag `ai_answers` dari server (ADR-0052): bila **mati**, **AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan**; bila **menyala**, banner menjelaskan syarat sumber dipakai AI (terbit/aktif, dua pihak setuju) dan **bukan bukti** bahwa AI menjawab di sebuah chat.

## 1. Jadwal Aktif (menu *Jadwal Aktif*)
1. Klik **Unduh template** → isi di spreadsheet (judul kolom jangan diubah) → salin seluruh isi, tempel ke kotak **Isi CSV** (atau pilih berkas `.csv`). Koma, titik koma, atau tab dikenali otomatis.
2. Klik **Periksa (tidak menyimpan)**. Setiap baris diberi hasil **Diterima/Ditolak** beserta alasannya. Sistem **tidak menebak**: cut-off harus `2027-01-15 23:59 WIB`, Status hanya Buka/Tutup/Penuh/Belum ada jadwal, link harus https dan bukan halaman utama situs. Sel `[ISI]`, kosong, atau `-` dianggap **tidak ada** (bukan nilai).
3. Perbaiki baris yang ditolak lalu periksa ulang. Bila ada baris ditolak, **tidak ada yang diterapkan** kecuali Anda mencentang *terapkan hanya baris yang diterima*.
4. Klik **Terapkan impor** → baris masuk sebagai **Draft**. Draft **tidak pernah ditawarkan**.
5. Pemegang izin **Terbitkan**: centang baris → **Terbitkan terpilih**. Hanya baris **Terbit** dengan status efektif *Terbuka* yang boleh ditawarkan AI (bila fitur Jawaban AI menyala dan chat memenuhi syaratnya).

**Status efektif dihitung sistem**, bukan diisi: *Terbuka* hanya bila Status = Buka **dan** cut-off belum lewat (WIB). **Tepat pada menit cut-off, batch sudah tutup** (cut-off 23:59 berarti tutup pukul 23:59:00; isi `23:59:59` bila ingin sampai akhir menit — diputuskan pemilik 29 Nov 2026, D-27).

**Mengubah baris yang sudah terbit:** mengubah tanggal, harga, DP, link, cut-off, dll. (juga lewat impor ulang) **mengembalikannya ke Draft** sampai diterbitkan ulang. **Tutup/Penuh** tetap terbit dan langsung berlaku. Baris yang ditutup tidak dapat dibuka kembali tanpa terbit ulang. Terbit/arsip adalah riwayat; hanya draft yang dapat dihapus.

Baris dengan KODE/kode batch berawalan **CONTOH** adalah sampel: tidak dapat diterbitkan di production dan tidak pernah ditawarkan di sana.

## 2. Kartu Program (menu *Kartu Program*)
1. Pilih berkas `.md` kartu (atau tempel isinya) → **Periksa**. Judul harus `# [KARTU PROGRAM] KODE — Nama` (atau `# [KARTU JOB 2] …`) dengan baris `Kode program:`, `Tipe:`, `Aturan harga:`. Kartu yang tidak jelas **ditolak** dengan alasan.
2. **Peringatan** (tidak menghalangi): tanggal tinjau ulang sudah lewat/hilang, tanda `[ISI]` (bisa berupa aturan "jika [ISI] → eskalasi" atau sel yang belum diisi — periksa; selama kosong AI harus eskalasi), kartu menyebut harga/tanggal (yang berlaku tetap Jadwal Aktif, D-25), kartu menjanjikan waktu ("maksimal … jam", J8-11).
3. **Terapkan impor** → kartu **Draft** (versi sumber, tanggal tinjau, dan isi tersimpan). Satu **KODE** jadwal hanya boleh dilayani **satu** kartu (kartu TOT melayani TOTL3–TOTL6).
4. **Terbitkan** (izin terbit): versi lama menjadi *diganti*; versi terbit **tidak pernah diubah** — mengubah kartu terbit membuat **draft baru**.

## 3. Mengizinkan agent memakai kartu (menu *Kartu Program* → **Buka** → *Agent yang diizinkan memakai kartu ini*)
AI hanya memakai sebuah kartu bila **dua pihak setuju** dan kartunya siap: (a) **versi terbit agent memilih kartu itu** (halaman AI Agents, bagian sumber yang dipilih agent), **dan** (b) **kartu mengizinkan agent itu** (kontrol di bawah), **dan** (c) kartu berstatus **Aktif** dengan **versi terbit**, **dan** (d) agent itu berstatus **aktif** dan punya **versi terbit** (agent nonaktif atau yang baru berupa draft tidak memakai kartu apa pun). Kartu yang dibuat atau diimpor lewat layar atau API **dimulai tanpa izin**; layar dan API **tidak memberi izin otomatis** dan tidak mengubah kartu yang sudah ada. Satu-satunya pengecualian adalah skrip operator impor dev/staging (bagian 4), yang memberi izin ke agent **CONTOH**; skrip itu bukan untuk production.
1. Di daftar kartu, kolom **Agent diizinkan** menunjukkan jumlah agent yang diizinkan. **"Belum mengizinkan agent mana pun, jadi tidak dipakai AI"** berarti sisi kartu belum diatur (0 agent). **"N agent, semuanya nonaktif, jadi tidak dipakai AI"** berarti semua agent yang diizinkan sedang nonaktif. Kartu yang diarsipkan menampilkan "—".
2. Klik **Buka** pada kartu. Di bagian bawah detail ada daftar agent (semua agent, termasuk yang nonaktif, ditandai "(nonaktif)") dengan kotak centang.
3. Centang agent yang boleh memakai kartu ini, lalu klik **Simpan izin agent**. Muncul "Izin agent disimpan." dan jumlah di daftar ikut berubah. Melepas centang lalu menyimpan **mencabut** izin itu. Bila tidak ada yang berubah, muncul "Tidak ada perubahan izin." dan tidak ada yang disimpan.
4. **Izin yang dibutuhkan:** mengubah izin agent memerlukan **Terbitkan Kartu Program** (mengubah apa yang boleh dibaca AI sama beratnya dengan menerbitkan). Pemegang **Kelola Kartu Program** saja dapat melihat daftar dan centang, tetapi kotak centang tidak aktif dan tombol simpan diganti pesan bahwa izin **Terbitkan Kartu Program** diperlukan; server tetap menolak perubahan dari pihak tanpa izin terbit. Kartu yang **diarsipkan** izinnya tidak dapat diubah.
5. **Izin yang tidak tampil tidak ikut terhapus.** Menyimpan hanya mengubah agent yang tampil di layar dan dicentang/dilepas oleh Anda; izin untuk agent yang tidak tampil, atau yang ditambahkan orang lain setelah halaman dibuka, dipertahankan. Batas yang jujur: bila dua orang menyimpan kartu yang sama pada saat yang hampir bersamaan (jendelanya satu permintaan jaringan antara membaca keadaan terbaru dan menyimpan; di jaringan HP yang lambat dapat mencapai sekitar satu detik atau lebih), server memproses satu per satu dan tambahan dari permintaan yang lebih dulu dapat tertimpa tanpa galat (audit tetap mencatatnya sebagai pencabutan). Layar mengingatkan di bawah tombol simpan untuk memeriksa daftar sesudah menyimpan; menutup celah ini sepenuhnya memerlukan token versi pada API (ADR-0053).
6. Izin ini **baru berlaku bila versi terbit agent juga memilih kartu ini**. Kartu yang belum punya versi terbit ditandai "tidak dipakai AI walau diizinkan". Setiap perubahan izin tercatat di audit (`programcard.access_changed`: kode kartu, agent yang ditambah/dicabut, jumlah; tanpa isi kartu).
7. Layar ini hanya menampilkan **syarat**; ia bukan bukti bahwa AI menjawab di sebuah chat. Kill switch, penempatan agent di channel, dan status AI tiap chat tetap menentukan.

## 4. Skrip operator (dev/staging, bukan production)
```bash
npm run db:import:j0-08 -- docs/tahap-4/data-j0-08            # dry-run: laporan saja
npm run db:import:j0-08 -- docs/tahap-4/data-j0-08 --apply   # terapkan semua sebagai DRAFT
```
Folder berisi `kartu-*.md`, `agent-spec.md`, `informasi-bisnis.md`, dan (opsional) `jadwal-aktif.csv`. Satu galat → tidak ada yang diterapkan. Hasil: kartu draft, agent **Chelsea (CONTOH)** draft dengan teks Agent Spec sebagai sumber (**belum boleh dikirim ke model**), knowledge shared **Informasi Bisnis** draft, dan akses dua arah. *(Folder `docs/tahap-4/data-j0-08` berada di PR dokumen auditor; skrip bekerja dengan folder mana pun.)*

## 5. Belum tersedia
penghapusan KODE dari kartu · pengiriman media flyer (hanya referensi teks) · notifikasi tinjau ulang.
