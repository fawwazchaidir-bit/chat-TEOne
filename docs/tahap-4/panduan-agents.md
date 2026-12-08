# Panduan AI Agents (Tahap 4, butir 6)

Untuk pengguna dengan izin **Lihat/Kelola/Terbitkan agent** (global) dan **Tempatkan agent** (per channel). Fitur di balik flag `ai_agents`. **Agent belum menjawab pelanggan** — pipeline jawab dibuat pada Minggu 3.

## Konsep
- **Nama agent adalah data** ("Chelsea" bukan bagian kode); dapat diganti kapan saja, unik tanpa peduli huruf besar/kecil.
- **Versi:** draft → terbit. Versi terbit tidak pernah diubah; mengubah agent membuat draft baru (pilihan sumber ikut tersalin). Hanya satu draft per agent.
- **Satu channel = satu agent aktif; satu agent boleh di banyak channel.** Mengganti agent tidak mengubah status AI percakapan (yang Off tetap Off).
- **Sumber dibaca hanya bila dua pihak setuju:** versi agent **memilih** Kartu Program/knowledge di halaman ini, dan sumber **mengizinkan** agent (di halaman Kartu Program / Knowledge). Selain itu ditandai "belum dapat dipakai".
- Harga, jadwal, dan link **tidak** berasal dari agent/knowledge, hanya dari Kartu Program dan Jadwal Aktif.

## Alur singkat
1. **Buat agent** (atau "Buat 3 agent CONTOH" di non-production: Chelsea — Admisi, Agent Hotline — contoh, Agent Uji Kedua).
2. Buka agent → isi **peran, sapaan, bahasa, gaya, emoji, instruksi** dan **tim tujuan eskalasi** (alasan "Bawaan" wajib punya tim) → *Simpan draft*.
3. Pilih **sumber** (kartu dan knowledge) → *Simpan pilihan sumber*. Pastikan sumbernya juga mengizinkan agent ini.
4. **Terbitkan** (izin terpisah; boleh orang yang sama dengan penyusun). Tombol nonaktif bila masih ada masalah — masalahnya ditampilkan.
5. **Tempatkan** di channel (tabel "Penempatan per channel"). Mengganti = pilih agent lain lalu *Tempatkan*; *Akhiri* melepas.

## Aturan penting
- **D-10:** agent **tidak boleh diinstruksikan** menyangkal bahwa ia AI atau mengaku manusia. Instruksi seperti itu terdeteksi dan menahan penerbitan. (Pemeriksaan teks ini hanya sebagian; penegakan penuh ada pada penjaga keluaran Minggu 3.) Bila pelanggan bertanya langsung "ini bot?", agent eskalasi dengan alasan `tanya_identitas`.
- **Agent hasil impor Agent Spec (teks mentah) tidak dapat diterbitkan** sampai form diisi; teksnya hanya untuk dibaca/disalin.
- **Channel operasional (Admisi/Hotline) tidak dapat diatur** sampai Tahap 9.
- **Nonaktifkan** hanya bila agent tidak lagi ditempatkan. **Hapus** hanya untuk agent yang belum pernah diterbitkan atau ditempatkan dan tidak memiliki knowledge khusus; selebihnya nonaktifkan.
- Dua orang menyimpan bersamaan: yang kedua mendapat "Konfigurasi sudah diubah pihak lain"; buka ulang lalu ulangi.
- Audit mencatat siapa, kapan, dan **nama bidang** yang berubah — bukan isi instruksi.

## Contoh balasan ideal (opsional) — U19P-01, ADR-0036
- Form agent punya bagian **"Contoh balasan ideal"** (maks. 5 contoh, tiap contoh maks. 400 karakter). Contoh masuk ke instruksi model **hanya sebagai panduan gaya/nada**; fakta (harga, jadwal, tautan, alamat) tetap hanya dari sumber, dan model dilarang menyalin angka/tautan dari contoh.
- Contoh **tidak boleh** memuat tautan, nominal, email/telepon, atau janji waktu — penerbitan versi ditahan dengan keterangan nomor contoh bila ada.
- Bagian ini **sengaja dikosongkan** sampai pemilik mengisi contoh sendiri. Contoh buatan developer/uji wajib bertanda **CONTOH**; jangan menulis contoh seolah-olah dari pemilik.
- Perubahan contoh = perubahan konfigurasi berversi (terbit ulang); audit mencatat nama bidang, bukan isinya.
- **Memori data pelanggan:** nama/kota/kualifikasi yang diketik pelanggan disimpan per percakapan agar tidak ditanyakan ulang; data tidak pernah diambil dari nama profil WhatsApp atau nomor.
