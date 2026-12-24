# Panduan pipeline dan relasinya dengan chat

> **ASUMSI D-11 dan D-23** (keputusan masih Terbuka): tiga pipeline default, status, kategori status, dan enam kategori keluhan di bawah adalah **usulan default**. Daftar **alasan gagal** contoh adalah usulan pembangun (bukan bagian D-11) dan wajib ditinjau pemilik. Semuanya dapat diubah/diarsipkan.

## Definisi (izin Kelola definisi pipeline di semua channel)
Menu **Pipeline → Definisi pipeline**. Tombol **Buat tiga pipeline default (yang belum ada)** membuat — hanya atas tindakan Anda, idempoten:

| Pipeline | Status (kategori) |
|---|---|
| **Admisi** | Lead Baru · Tertarik · Penawaran Dikirim · Menunggu Bayar (Terbuka) → **Closing** (Menang) / **Gagal** (Gagal) |
| **Kemitraan** | Lead · Kebutuhan Digali · Proposal · Negosiasi (Terbuka) → **Deal** (Menang) / **Gagal** (Gagal) |
| **Komplain Hotline** (jenis komplain) | Baru · Diproses · Menunggu Peserta (Terbuka) → **Selesai** (Menang) / **Ditutup tanpa penyelesaian** (Gagal) |

- Setiap status punya kategori **Terbuka / Menang / Gagal**. Status tidak dihapus — **diarsipkan**. **Kategori dan arsip dikunci selama masih ada data aktif** pada status itu; pipeline harus punya minimal satu status Terbuka aktif.
- **Alasan gagal**: daftar per pipeline, dapat diatur; **wajib** dipilih saat data berstatus kategori Gagal (di aplikasi dan di database). Alasan yang diarsipkan tidak dapat dipilih baru, tetapi data lama tetap utuh.
- **Kategori keluhan** (Teknis kelas · Materi · Sertifikat · Pembayaran · Trainer · Lainnya) hanya untuk pipeline jenis **komplain**. Jenis pipeline tidak dapat diubah setelah dibuat.

## Kolom data
Judul (wajib) · Status · **Chat terkait** · Deskripsi · Prioritas (Tidak ada/Rendah/Sedang/Tinggi) · **Tenggat** · **PIC** — ditambah **Nilai (Rp)**, **Alasan gagal**, **Sumber lead** (otomatis dari percakapan, hanya baca; hanya kategori "iklan (referral)"/"tanpa referral"), **Kategori keluhan** (komplain).
- **Tenggat**: tanggal (Asia/Jakarta) dengan jam opsional (WIB). **Tanggal tanpa jam tidak berubah makna** (berarti sepanjang hari itu; baru "terlambat" setelah hari itu berakhir). Tenggat kosong ditandai "Belum ada tenggat". **Tidak ada pengingat otomatis** pada tahap ini.
- **PIC** hanya pengguna **aktif**; riwayat PIC lama tetap terbaca di Riwayat. PIC pipeline **berbeda** dari PIC chat.
- Judul: **jangan menyalin data pelanggan** — relasi ke chat memakai ID percakapan.

## Membuat dan mengubah
- Dari halaman **Pipeline**: tombol *Buat data pipeline* (chat kosong → ditandai "Tanpa chat"; channel opsional — **tanpa channel** hanya terlihat oleh pemilik izin di semua channel).
- Dari **chat**: tombol *Buat data pipeline* di panel kanan; relasi percakapan dan channel terisi otomatis.
- **Ubah / Arsipkan / Pulihkan / Riwayat / Buka chat** sesuai izin. Mengubah status/PIC/prioritas/tenggat/nilai **tidak pernah** menghilangkan relasi chat; satu-satunya jalan mengubah relasi adalah *Lepas chat* (eksplisit, tercatat).
- Tabel: filter (status, kategori status, prioritas, PIC, tenggat, channel, chat terkait, pipeline, arsip), pencarian (judul/deskripsi), pengurutan (7 kolom), pagination. Pencarian **tidak** mencakup nama pelanggan atau isi chat.

## Pembaruan bersamaan (konflik)
Setiap simpan membawa versi yang Anda lihat. Bila orang lain sudah mengubah data itu, Anda menerima **Konflik** — perubahan Anda **belum tersimpan**, siapa yang mengubah dan versi terbaru ditampilkan, dan **Muat versi terbaru** menyegarkan formulir. Tidak ada penimpaan diam-diam (database juga menolak UPDATE tanpa kenaikan versi).

## Akses ke chat terkait
Pengguna yang boleh melihat data pipeline tetapi **tidak berizin** pada channel chatnya hanya melihat data pipeline-nya: "Chat tidak dapat diakses" — **tanpa** nama pelanggan, ID percakapan, isi, atau ringkasan pesan; juga di pencarian, jumlah, dan API.

## ID stabil untuk integrasi masa depan (Training & Operations)
`pipeline_items.id`, `contacts.public_ref`, `conversations.id`. **Tidak ada koneksi** ke sistem lain pada tahap ini.
