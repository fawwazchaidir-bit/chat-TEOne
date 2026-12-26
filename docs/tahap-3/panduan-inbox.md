# Panduan inbox

> Semua izin diperiksa **di server**. Tombol yang tampil hanya mencerminkan izin Anda; menyembunyikan tombol bukan penjaga.

## Layout
`Navigasi` · `Daftar percakapan` · `Isi percakapan` · `Panel informasi`. Di layar sempit kolom bertumpuk.

### Navigasi
- **Semua percakapan**, **Ditugaskan ke saya**, **Belum ditugaskan**.
- Per **channel** dengan indikator kondisi dari **data nyata**: *Terverifikasi (nyata)*, *Terverifikasi — SIMULASI*, *Belum diperiksa*, *Pemeriksaan gagal*, *Belum dikonfigurasi*. Indikator ini **hanya** pemetaan nomor (lihat Tahap 2); bukan bukti "siap menerima pesan".
- Per **tim/antrian**. Jumlah di setiap entri sudah difilter izin channel Anda (tidak membocorkan jumlah channel lain).
- Spanduk merah muncul bila ada **kill switch** menyala pada cakupan yang terlihat.

### Daftar
Nama/identitas (nomor **disamarkan**: `••••1234`), channel, ringkasan pesan terakhir, waktu, jumlah belum dibaca, status AI, tim & PIC, penanda *Eskalasi*, *Lead nyasar*, *Perlu ditinjau*. Urut menurut waktu pesan; **history yang masuk terlambat tidak menaikkan chat lama ke atas**.
- **Cari** nama, (≥ 4 digit) nomor, atau **isi pesan** (≥ 3 karakter; percakapan yang cocok menampilkan potongan pesan dengan kata kunci disorot; catatan internal tidak ikut dicari). Karakter `%`/`_` tidak berfungsi sebagai wildcard. Hasil hanya dari percakapan yang boleh Anda lihat.
- **Sematkan** (pin) dan **Tandai belum dibaca** bersifat **pribadi** (per pengguna; admin lain tidak melihatnya). Percakapan tersemat selalu di atas daftar; penanda belum dibaca hilang saat Anda membuka percakapan itu lagi.
- **Filter**: channel, tim, PIC (saya/belum), belum dibaca, status AI, eskalasi, lead nyasar, perlu ditinjau. **Muat lebih banyak** memakai kursor yang stabil.
- **Perlu ditinjau** berarti ada pesan pelanggan yang mungkin belum terjawab dan otomatisasi **tidak** akan mengurusnya sendiri. Alasannya tampil saat lencana disorot dan di kepala percakapan. Tanda tidak hilang sendiri; setelah ditangani, klik **Tandai sudah ditinjau**. Tidak ada pengiriman ulang otomatis untuk alasan mana pun. Alasan yang mungkin: pesan terlambat atau urutan tidak pasti (D-26), pesan beruntun berulang, jawaban AI dibatalkan kill switch, kirim jawaban AI gagal atau hasilnya tidak pasti (ADR-0041), serta sejak D-56 (26 Des 2026): **jawaban AI gagal sesudah sempat diterima Meta** (Meta melaporkan gagal lewat webhook), **pengantar eskalasi gagal sesudah diterima Meta** (percakapan sudah dieskalasi; membalas tidak menghapus tanda karena AI sudah Off), dan **jawaban AI dibatalkan karena pengaturan AI berubah** saat pesan menunggu (fitur Jawaban AI dimatikan, versi agent diterbitkan ulang, agent dinonaktifkan, atau agent di channel diganti). Bila AI masih Aktif, membalas dari inbox mengambil alih percakapan (AI menjadi Off) dan menghapus tanda. Balasan manual admin yang gagal tidak diberi tanda ini; statusnya tampil **Gagal** pada pesan itu.

### Isi percakapan
Pesan masuk/keluar dengan **sumber**: *Pelanggan*, **TE One**, **WhatsApp Business App**, **History**, dan untuk pesan AI: *AI (simulasi)* (job simulasi Tahap 3), *AI (agent)* atau *AI (agent · provider tiruan)* (jawaban pipeline Tahap 4), *AI (pesan pengantar eskalasi)*, atau *AI (asal tidak tercatat)* — dibedakan dari bukti yang tersimpan, bukan label tetap (ADR-0043). Status keluar ditampilkan apa adanya: *Sedang dikirim / belum pasti*, *Diterima Meta*, *Terkirim*, *Diterima*, *Dibaca*, **Gagal** (dengan kategori), **BELUM PASTI**. Media yang tidak tersedia atau jenis yang belum didukung diberi penanda. **Catatan internal** tampil kuning bergaris putus dan **tidak pernah dikirim** ke pelanggan. Isi pesan dan nama berkas dirender sebagai teks biasa (tidak ada HTML).

### Cari di dalam percakapan
Ikon kaca pembesar di kepala percakapan membuka bar *Cari pesan*: penghitung "n dari total", panah ke hasil sebelumnya/berikutnya (Enter / Shift+Enter), Esc atau tombol tutup. Hasil di luar pesan yang sudah termuat dimuat otomatis, dengan tombol "Kembali ke pesan terbaru". Minimal 2 karakter.

### Panel informasi
Status AI (+ batas aktivasi, riwayat, job simulasi), tim & PIC, pengalihan, penanda Lead Nyasar, kontak (nomor lengkap hanya di sini, untuk yang berhak), sumber lead, **riwayat kontak yang sama di channel lain — hanya channel yang Anda berizin**, aktivitas penting.

## Membalas
1. **Tab "Balas pelanggan"**: teks, gambar (JPEG/PNG/WebP), atau PDF (+ keterangan). Penerima **tidak dapat diubah**: diambil server dari percakapan.
2. Bila **jendela layanan 24 jam tertutup** (atau belum ada pesan pelanggan yang terbukti), tombol kirim nonaktif dan alasannya ditampilkan; pesan bebas tidak akan dikirim (template = Tahap 6).
3. Klik ganda atau ulang jaringan **tidak menggandakan pesan**: komposer memakai **kunci idempotensi** yang sama sampai pengiriman berhasil.
4. Hasil: *Diterima Meta* / **Gagal** / **BELUM PASTI**. Untuk BELUM PASTI **jangan kirim ulang** sebelum memeriksa status; sistem tidak pernah mengirim ulang otomatis.
5. **Membalas mematikan AI** pada percakapan itu (alasan "admin membalas"). AI **tetap Off** walau pengiriman gagal.
6. Di non-production, penerima di luar **daftar penerima uji** ditolak (403) dan diaudit.

## Catatan internal
Tab **"Catatan internal"** (izin `chat.note`). Maks. 2000 karakter. Tidak masuk jalur kirim sama sekali (dijaga test struktural); isinya tidak dicatat di audit (hanya panjangnya). Tidak dapat diubah/dihapus aplikasi (append-only di database).

## Balasan cepat
Halaman **Balasan cepat** (izin `quickreply.manage` bercakupan channel): judul + isi per channel dengan variabel aman **`{nama}`** dan **`{channel}`**. Token lain (termasuk `{NAMA}`) **ditolak** agar tidak terkirim apa adanya. Memilih balasan cepat di komposer hanya **mengisi teks**; pengiriman tetap melewati izin, jendela layanan, dan idempotensi. Semua perubahan teraudit.

## Pembaruan tampilan
Polling 4 detik (ADR-0009): perubahan oleh admin lain terlihat tanpa refresh; jeda saat tab tersembunyi; spanduk kuning bila koneksi terputus; pulih otomatis. Sesi yang tidak sah lagi mengarahkan ke login.

## Batasan yang diketahui (jujur)
- Belum diuji dengan Meta nyata maupun browser berbagai perangkat; E2E hanya Chromium.
- Pesan lebih lama dari 100 terbaru dalam satu percakapan belum dapat digulir mundur di UI (API mendukung `before`); pencarian pesan dapat melompat ke pesan lama (ADR-0035).
- Pencarian isi pesan memakai `ILIKE` tanpa indeks khusus (cukup untuk puluhan ribu pesan; perlu indeks trigram bila data jauh lebih besar). Sematan dan penanda belum dibaca di tab/perangkat lain milik Anda baru terlihat setelah daftar dimuat ulang.
- Notifikasi suara/desktop belum ada.
