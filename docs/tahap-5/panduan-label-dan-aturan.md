# Panduan label dan aturan otomatis

## Label
- Label adalah **data internal TE One**. Tidak tersinkron ke WhatsApp Business App maupun Halo AI, dan **melekat pada percakapan per channel**: kontak yang sama di dua channel **tidak** otomatis mendapat label yang sama.
- Buat/ubah nama, warna (`#RRGGBB`), keterangan (≤ 200 karakter) — izin **Kelola definisi label** di **semua channel** (definisi dipakai lintas channel).
- Nama unik **tanpa membedakan huruf besar/kecil** dan tanpa spasi tepi/ganda ("Tertarik" = "tertarik" = "Tertarik  "). Karakter kontrol (tab/baris baru) ditolak.
- **Arsip, bukan hapus** — riwayat chat tetap utuh; label arsip tetap tampil pada chat lama (bertanda "arsip") dan **tidak** dapat dipasang pada chat baru. Label yang masih dipakai **aturan aktif** tidak dapat diarsipkan (nonaktifkan aturannya dulu). Daftar label menunjukkan jumlah aturan (aktif/semua) dan chat yang memakainya.

## Label di chat
- Di panel kanan chat: lihat, **Pasang** (izin Tambah/hapus label), hapus (×), dan **Riwayat label** (label, aksi, asal manual/otomatis, pengguna, waktu; untuk otomatis: nama dan versi aturan).
- Memasang label yang sudah ada tidak menambah apa pun. Menghapus lalu memasang lagi memakai baris yang sama (satu pasangan = satu baris) dan riwayat bertambah.
- Daftar inbox menampilkan chip label (hanya bila Anda berizin **Lihat label** pada channel itu) dan dapat difilter per label.

## Aturan otomatis (kata/frasa)
Setiap aturan: nama, label tujuan, channel (kosong = semua channel; perlu izin semua channel), kata/frasa (1–20, maks. 100 karakter), mode **salah satu**/**semua**, "berjalan saat AI Off" (**ASUMSI D-17**, bawaan mati), status, dan versi + riwayat.
- **Pencocokan literal**: huruf besar/kecil dan spasi dinormalisasi; tanda baca dan diakritik tidak diubah ("cafe" ≠ "café"). **Tidak memahami maksud atau penyangkalan** — "tidak jadi daftar" tetap cocok dengan "daftar". Tinjau hasilnya; gunakan Simulasi.
- Aturan dibuat **nonaktif**; **Aktifkan** mencatat waktu aktivasi. Aturan hanya menilai pesan pelanggan **baru** yang diterima **setelah** aktivasi (tanpa backfill) dan **tidak** berjalan untuk history, pesan keluar dari TE One, echo dari HP, maupun data lama.
- Setiap perubahan = **versi baru** (riwayat tidak dapat diubah). Suntingan bersamaan terdeteksi (`expectedVersion`).
- **Agent (opsional):** pembatasan per agent **Belum tersedia · Tahap 4** di UI; bila diaktifkan lewat API, agent yang **saat itu** menempati channel diperiksa ulang sebelum label diterapkan.

## Perilaku saat AI Off (D-17, ASUMSI)
| Chat | Aturan "berjalan saat AI Off" **mati** (bawaan) | Aturan "berjalan saat AI Off" **menyala** |
|---|---|---|
| AI Aktif | dinilai | dinilai |
| AI Off | **dilewati** → status hasil "Dilewati (AI Off)" | dinilai |
Pemrosesan label **tidak pernah** menyalakan AI, mengirim pesan, atau membuat follow-up — apa pun pengaturannya. Echo dari HP mematikan AI (D-05); karena itu aturan yang ingin tetap berjalan setelah admin membalas dari HP harus diberi "berjalan saat AI Off".

## Simulasi
Masukkan pesan contoh (jangan data pelanggan sungguhan) → **cocok / tidak cocok / perlu ditinjau** + alasan + kata yang ditemukan + catatan kondisi saat nyata (nonaktif, AI Off, agent). Dapat menguji aturan tersimpan, semua aturan, atau kata/frasa yang sedang disusun. **Tidak berdampak apa pun** pada chat, WhatsApp, AI, pipeline, follow-up, hasil pemrosesan, maupun audit.

## Hasil pemrosesan
Status per pesan: **Menunggu proses · Diterapkan · Tidak ada aturan yang cocok · Perlu ditinjau · Dilewati (AI Off) · Gagal diproses**.
- *Diterapkan* mencakup "label sudah ada". *Tidak ada aturan yang cocok* juga dipakai bila label **dihapus admin setelah pesan itu diterima** (alasan `dihapus_admin`: tidak dipasang kembali). *Perlu ditinjau*: label tujuan diarsipkan.
- **Proses ulang** (izin Kelola aturan pada channel) tetap tunduk pada semua pengaman di atas. Isi pesan tidak ditampilkan.
- Label yang **dihapus admin** tidak dipasang kembali oleh event/job lama; pesan pelanggan **baru** setelah penghapusan tetap dievaluasi dan dapat memasangnya lagi.
