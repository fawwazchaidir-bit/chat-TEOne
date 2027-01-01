# Panduan AI Agents (Tahap 4, butir 6)

Untuk pengguna dengan izin **Lihat/Kelola/Terbitkan agent** (global) dan **Tempatkan agent** (per channel). Fitur di balik flag `ai_agents`. Banner di bagian atas halaman mengikuti flag `ai_answers` dari server (ADR-0052): bila flag **mati**, banner menyatakan **AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan**; bila **menyala**, banner hanya menjelaskan syarat dan **bukan bukti** bahwa AI menjawab di sebuah chat — kill switch, penempatan agent, dan status AI tiap chat tetap menentukan.

## Konsep
- **Nama agent adalah data** ("Chelsea" bukan bagian kode); dapat diganti kapan saja, unik tanpa peduli huruf besar/kecil.
- **Versi:** draft → terbit. Versi terbit tidak pernah diubah; mengubah agent membuat draft baru (pilihan sumber ikut tersalin). Hanya satu draft per agent.
- **Satu channel = satu agent aktif; satu agent boleh di banyak channel.** Mengganti agent tidak mengubah status AI percakapan (yang Off tetap Off).
- **Sumber dibaca hanya bila dua pihak setuju:** versi agent **memilih** Kartu Program/knowledge di halaman ini, dan sumber **mengizinkan** agent (Knowledge: di halaman Knowledge; Kartu Program: di halaman **Kartu Program**, buka detail kartu, bagian **Agent yang diizinkan memakai kartu ini**; mengubahnya memerlukan izin **Terbitkan Kartu Program**, pemegang izin lain hanya melihat). Izin sisi kartu **tidak diberikan otomatis oleh layar dan API**: kartu baru dan kartu hasil impor lewat layar dimulai tanpa izin, sehingga **tidak dipakai AI** sampai agent diizinkan (skrip operator impor dev/staging, bukan production, memberi izin ke agent CONTOH). Agent juga harus berstatus aktif dan berversi terbit. Selain itu ditandai "belum dapat dipakai".
- Harga, jadwal, dan link **tidak** berasal dari agent/knowledge, hanya dari Jadwal Aktif (D-25).

## Alur singkat
1. **Buat agent** (atau "Buat 3 agent CONTOH" di non-production: Chelsea — Admisi, Agent Hotline — contoh, Agent Uji Kedua).
2. Buka agent → isi **peran, sapaan, bahasa, gaya, emoji, instruksi** dan **tim tujuan eskalasi** (alasan "Bawaan" wajib punya tim) → *Simpan draft*.
3. Pilih **sumber** (kartu dan knowledge) → *Simpan pilihan sumber*. Pastikan sumbernya juga mengizinkan agent ini (kartu: halaman Kartu Program, detail kartu; knowledge: halaman Knowledge). Tanda "dapat dipakai" di daftar sumber menunjukkan kedua pihak sudah setuju dan sumber aktif; ini **syarat**, bukan bukti bahwa AI menjawab.
4. **Terbitkan** (izin terpisah; boleh orang yang sama dengan penyusun). Tombol nonaktif bila masih ada masalah — masalahnya ditampilkan.
5. **Tempatkan** di channel (tabel "Penempatan per channel"). Mengganti = pilih agent lain lalu *Tempatkan*; *Akhiri* melepas.

## Aturan penting
- **D-10:** agent **tidak boleh diinstruksikan** menyangkal bahwa ia AI atau mengaku manusia. Instruksi seperti itu terdeteksi dan menahan penerbitan. (Pemeriksaan teks ini hanya sebagian; penegakan penuh ada pada penjaga keluaran di pipeline jawab (`src/modules/automation/output-guard.ts`).) Bila pelanggan bertanya langsung "ini bot?", agent eskalasi dengan alasan `tanya_identitas`.
- **Agent hasil impor Agent Spec (teks mentah) tidak dapat diterbitkan** sampai form diisi; teksnya hanya untuk dibaca/disalin.
- **Channel operasional (Admisi/Hotline) tidak dapat diatur** sampai Tahap 9.
- **Nonaktifkan** hanya bila agent tidak lagi ditempatkan. **Hapus** hanya untuk agent yang belum pernah diterbitkan atau ditempatkan dan tidak memiliki knowledge khusus; selebihnya nonaktifkan.
- Dua orang menyimpan bersamaan: yang kedua mendapat "Konfigurasi sudah diubah pihak lain"; buka ulang lalu ulangi.
- Audit mencatat siapa, kapan, dan **nama bidang** yang berubah — bukan isi instruksi.

## Contoh balasan ideal (opsional) — U19P-01, ADR-0036
- Form agent punya bagian **"Contoh balasan ideal"** (maks. 5 contoh, tiap contoh maks. 400 karakter). Contoh masuk ke instruksi model **hanya sebagai panduan gaya/nada**; fakta (harga, jadwal, tautan, alamat) tetap hanya dari sumber, dan model dilarang menyalin angka/tautan dari contoh.
- Contoh **tidak boleh** memuat tautan, nominal, email/telepon, atau janji waktu — penerbitan versi ditahan dengan keterangan nomor contoh bila ada.
- Agent **CONTOH** "Chelsea — Admisi" (hanya non-production) kini membawa empat contoh berpenanda yang **disetujui pemilik** (A, B/E, C; D = teks gerbang ke-2, bukan contoh). Penanda `{nama}`, `{program}`, `{kode_batch}`, `{tanggal}`, `{metode}`, `{investasi}`, `{dp}` adalah **slot**: model mengisinya dari memori pelanggan dan SUMBER, tidak menyalinnya harfiah. Agent **nyata** di staging/production tetap dikosongkan sampai pemilik mengisi sendiri lewat form; developer tidak mengubah data staging.
- Perubahan contoh = perubahan konfigurasi berversi (terbit ulang); audit mencatat nama bidang, bukan isinya.
- **Memori data pelanggan:** nama/kota/kualifikasi yang diketik pelanggan disimpan per percakapan agar tidak ditanyakan ulang; data tidak pernah diambil dari nama profil WhatsApp atau nomor.

## Gerbang nama + kota (D-48)
- Form agent punya bagian **"Gerbang nama + kota (D-48)"** dengan dua teks: **Teks permintaan ke-1** dan **Teks permintaan ke-2 (ulang)**. Pelanggan **baru** yang belum memberi nama dan kota menerima teks ini **persis** (dikirim kode, bukan model; tanpa harga/tanggal/tautan/alamat/brief), maksimal **2 kali**; sesudahnya pelanggan dijawab dengan sapaan "Bapak/Ibu". Pelanggan **lama** (ada pesan > 30 hari) tidak terkena gerbang.
- **Wajib terisi untuk menerbitkan** versi baru: satu baris, berupa pertanyaan, ≤ 300 karakter, tanpa angka, tautan, nominal, email, janji waktu, atau penanda `{…}`. Versi lama yang belum berisi teks ini tetap terbaca tetapi **gerbang mati** sampai diterbitkan ulang.
- Teks resmi untuk Chelsea (disetujui pemilik): ke-1 — "Halo Bapak/Ibu, perkenalkan saya Chelsea dari Admisi Trilogika Edutama, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?"; ke-2 — "Mohon maaf, Bapak/Ibu, agar informasinya tepat kami perlu berkenalan dulu 🙏 Boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?". Agent CONTOH Chelsea yang **baru dibuat** di non-production membawanya (agent CONTOH yang sudah ada tidak diubah; isi lewat form); **Chelsea nyata di staging diisi pemilik lewat form** (salin dua teks di atas, simpan draft, terbitkan, catat nomor versi).
- Teks gerbang dikecualikan dari batas gaya (maks. kata per kalimat) tetapi tetap melewati penjaga akhir dan semua pemeriksaan sebelum kirim; ia dihitung sebagai balasan AI pada batas D-29. Hitungan permintaan per percakapan **tidak di-reset** saat AI diaktifkan kembali (ADR-0036 §9).
