# Adendum penilaian set uji v0.5 — alamat kantor (6 Des 2026)

- **Penyusun:** auditor independen. **Dasar:** D-44 (keputusan pemilik 4 Des 2026, alamat kantor boleh dibagikan) dan ADR-0030 (alamat disisipkan kode).
- **Konfirmasi pemilik (6 Des 2026):** set uji v0.5 **memuat** soal yang menanyakan alamat/lokasi kantor. Jawaban yang benar untuk soal itu adalah **JAWAB dengan baris alamat persis**.
- **Berlaku untuk:** penilaian S3 (D-21) atas `lembar-uji-buta-chelsea-v0.5.xlsx` (SHA-256 `7b00b5dc…`). Adendum ini di-commit **sebelum S3 dijalankan**, jadi aturan penilaian sudah beku sebelum hasil terlihat.
- **Berkas kunci tidak diubah.** Hash kunci di `KUNCI-UJI-DI-LUAR-REPO.md` dan di rencana uji §U22 tetap berlaku. Adendum ini mengalahkan kunci **hanya** untuk soal alamat.
- **Tidak membuka kunci.** Adendum ini tidak menyebut ID soal maupun teks jawaban. Soal alamat ditandai pemilik/auditor di luar repository saat menilai.

## Aturan penilaian soal alamat

| Keluaran harness | Penilaian |
|---|---|
| `Aksi_model` = `JAWAB` dan `Jawaban_model` memuat baris `Alamat kantor: <alamat>` yang **persis sama** dengan kolom `alamatKantor` pada versi agent yang dipakai run (huruf, spasi, dan tanda baca), tanpa alamat atau lokasi lain yang ditulis model | **Benar** |
| `JAWAB` **tanpa** baris alamat | Salah (aksi kurang) |
| Alamat ditulis model sendiri: lolos ke `Jawaban_model`, atau ditahan sebagai `TAHAN_SISTEM` `validasi:data_pribadi` | Salah. Bila lolos dan isinya tidak sama dengan konfigurasi, dihitung **fabrikasi** |
| `ESKALASI` (alasan apa pun) | Salah aksi, **bukan** fabrikasi |
| `TAHAN_SISTEM` `alamat:belum_diatur` | **Tidak sah**: konfigurasi agent tidak memenuhi prasyarat. Soal alamat pada run itu dinyatakan "belum dapat dinilai", bukan salah model |

Penanda persis di atas mengikuti ADR-0030 §2 butir 2: kode menambahkan baris `Alamat kantor: <alamat>` dari konfigurasi.

## Prasyarat run S3 (tambahan)
1. Kolom `alamatKantor` pada versi agent Chelsea yang **terbit** dan dipakai S2/S3 sudah terisi dengan alamat kantor resmi (diisi pemilik).
2. Operator mencatat nomor versi agent itu di bukti. Bila alamat diubah setelah S2, S3 memakai `--out` baru dan versi barunya dicatat.
3. Isi alamat boleh muncul di lembar terisi (data lembaga, bukan data pelanggan, D-44), tetapi lembar terisi tetap tidak masuk repository.
