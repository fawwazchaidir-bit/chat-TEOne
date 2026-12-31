# Panduan Knowledge (Tahap 4, butir 5)

Untuk pengguna dengan izin **Kelola knowledge** (`knowledge.manage`) dan/atau **Terbitkan knowledge** (`knowledge.publish`). Fitur di balik flag `ai_agents`. Banner di halaman ini mengikuti flag `ai_answers` dari server (ADR-0052): bila **mati**, **AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan** dan knowledge tidak dibaca AI untuk pelanggan; bila **menyala**, hanya sumber yang memenuhi syarat di bawah yang dibaca, dan itu **bukan bukti** bahwa AI menjawab di sebuah chat.

## Apa itu knowledge, dan apa yang BUKAN
- Materi tidak terstruktur: profil lembaga, informasi bisnis, panduan umum. Format: **teks langsung, TXT (UTF-8), PDF berbasis teks, DOCX**.
- **Bukan** sumber harga, jadwal, cut-off, DP, atau link pendaftaran. Itu hanya dari **Jadwal Aktif** (D-25). Jangan menaruh angka harga/jadwal di knowledge untuk "berjaga-jaga": AI tidak boleh memakainya sebagai sumber fakta tersebut.
- **Jangan unggah** data pelanggan, nomor telepon, atau rahasia (kata sandi, token). Belum ada pemindaian otomatis.

## Dua jenis
- **Shared**: tidak otomatis berlaku untuk semua agent. Anda harus mencentang agent yang **diizinkan** (perlu izin Terbitkan).
- **Khusus agent**: hanya dipakai agent pemiliknya.
Agent baru boleh membaca sebuah sumber bila **dua-duanya setuju**: sumber mengizinkan agent **dan** versi agent itu memilih sumber (pilihan sumber dilakukan pada versi agent di halaman AI Agents).

## Status
| Status | Arti |
|---|---|
| Sedang diproses | berkas sedang dibaca; bila macet > 10 menit otomatis menjadi *Gagal diproses* |
| Siap ditinjau | teks berhasil diambil; **baca isinya** sebelum menerbitkan |
| Draft | isi ada tetapi belum ditinjau (mis. hasil impor data J0-08) |
| Aktif | ada versi terbit yang dapat dibaca agent berizin |
| Gagal diproses | berkas ditolak; alasan tampil di daftar. Ganti isi untuk memulihkan |
| Diarsipkan | final; tidak dapat diubah (buat sumber baru bila perlu) |

## Alur
1. **Tambah sumber** → pilih cakupan dan jenis → simpan sebagai draft.
2. Buka sumber → periksa isi hasil ekstraksi.
3. **Terbitkan** (izin terpisah; boleh orang yang sama, D-34). Sumber menjadi *Aktif*.
4. Mengubah sumber aktif membuat **draft baru**; versi terbit lama tetap dilayani sampai draft diterbitkan. Versi terbit tidak pernah diubah.
5. **Uji pencarian**: pilih agent + kata kunci untuk melihat apa yang *akan* ditemukan agent itu (hanya sumber aktif, versi terbit, akses dua arah). Ini bukan jawaban AI.

## Alasan penolakan berkas
`tidak sesuai jenisnya` (rusak/bukan UTF-8/bukan PDF-DOCX sah) · `terlindungi kata sandi` · `tidak ada teks` (PDF scan/gambar — OCR belum ada) · `terlalu besar` (> 5 MB atau hasil dekompresi > 8 MB) · `terlalu panjang` (> 200.000 karakter) · `batas halaman` (> 100) · `waktu habis`. Batas-batas ini adalah **ASUMSI** awal dan dapat diubah lewat keputusan pemilik.

## Yang perlu diketahui
- Karakter tak terlihat (lebar-nol, arah teks, dll.) otomatis dibuang. DOCX: hanya isi utama yang dibaca (header, footer, catatan kaki, komentar, teks tersembunyi, dan perubahan yang dihapus **tidak**).
- Berkas asli **tidak disimpan**; yang disimpan hanya teks hasil ekstraksi, ukuran, dan SHA-256. Untuk mengganti, unggah ulang.
- Pencarian memakai full-text bahasa Indonesia: "mendaftar" menemukan "pendaftaran", tetapi **bukan sinonim** ("biaya" tidak menemukan "harga").
- Audit mencatat judul, jenis, ukuran, jumlah karakter, dan alasan galat — **tidak** isi dokumen.
