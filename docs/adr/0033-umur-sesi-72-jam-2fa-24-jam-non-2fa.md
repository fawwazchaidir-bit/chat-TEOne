# ADR-0033 — Umur sesi: 72 jam dengan 2FA, 24 jam tanpa 2FA; cookie ikut diperbarui

- **Status:** Diterima — D-46 (pemilik, 7 Des 2026)
- **Pemicu:** staging terus-menerus mengeluarkan pengguna (logout ±10 menit setelah login). Pemilik meminta sesi dengan 2FA tidak keluar otomatis selama 72 jam, dan sesi tanpa 2FA 24 jam.
- **Mengubah kontrak yang dibekukan (§6 AGENTS.md):** tidak ada. Kontrak #1 (izin di server) tidak disentuh; yang berubah adalah parameter umur sesi dari Tahap 1 (`docs/keamanan-dan-izin.md`).

## 1. Penyebab (terbukti, reproduksi lokal)
Login pengguna ber-2FA membuat sesi "pending" dengan cookie `Max-Age=600`. Setelah kode TOTP/pemulihan benar, umur sesi di **database** diperpanjang, tetapi rute `totp/verify`, `recovery`, dan `totp/confirm` tidak mengirim `Set-Cookie` baru. Browser membuang cookie pada menit ke-10 walaupun sesi di server masih berlaku. Klien tes mengabaikan `Max-Age`, sehingga bug ini lolos dari semua tes sebelumnya.

## 2. Keputusan
| Jenis sesi | Umur mutlak | Cookie `Max-Age` |
|---|---|---|
| Pending (password lolos, 2FA belum) | 10 menit (tidak berubah) | 600 dtk |
| Pengguna **tanpa** 2FA | **24 jam** dari login | 86.400 dtk |
| Sesi yang **lolos 2FA** (login + TOTP, kode pemulihan, atau selesai penyiapan 2FA) | **72 jam** dari saat lolos 2FA | 259.200 dtk |

1. Setiap kali umur sesi di database berubah (`markSessionVerified`), rute terkait mengirim **cookie yang sama (token sama)** dengan `Max-Age` baru. Umur cookie dan umur sesi di server tidak boleh berbeda.
2. **Batas idle 4 jam dihapus.** Sesi hanya berakhir pada batas mutlaknya (24/72 jam), sesuai permintaan "tidak terlogout selama 72 jam". `last_seen_at` tetap dicatat.
3. Umur **tidak** dipanjangkan otomatis oleh aktivitas (bukan sliding): setelah 24/72 jam pengguna tetap login ulang.
4. Pencabutan tetap seketika: pengguna dinonaktifkan, reset sandi/2FA, ganti sandi (sesi lain), dan logout menghapus sesi di database.

## 3. Risiko yang diterima pemilik (D-46)
Risiko di bawah dicatat dan diterima pemilik pada keputusan **D-46** (`docs/decisions.md`, 7 Des 2026); D-46 ditinjau ulang sebelum go-live production (Tahap 9).

- Cookie yang dicuri tetap berlaku sampai 72 jam walau tidak dipakai (sebelumnya 4 jam idle / 12 jam mutlak). Mitigasi yang tetap berlaku: `HttpOnly`, `Secure` + `__Host-` (staging/production), `SameSite=Lax`, token hanya tersimpan sebagai hash, 2FA wajib untuk Super Admin, pencabutan seketika (butir 2.4).
- Perangkat bersama: pengguna wajib menekan **Keluar** sebelum meninggalkan perangkat.
- Bila kelak dibutuhkan, batas idle dapat dipasang kembali tanpa migrasi (hanya konstanta + satu kondisi di `resolveSession`).

## 4. Dampak dan pengujian
- Kode: `src/modules/auth/session.ts` (konstanta, `renewedSessionCookie`, `markSessionVerified`), `service.ts`, tiga rute 2FA. Tanpa migrasi database.
- Tes `@tahap-1` (auth.test.ts, enam tes baru): cookie 24 jam tanpa 2FA; cookie diperbarui 72 jam setelah TOTP, kode pemulihan, dan konfirmasi penyiapan (token sama); sesi masih berlaku pada 71 jam / 23 jam dan berakhir sesudahnya; pending tetap 10 menit; kode salah tidak mengirim cookie. Empat dari enam gagal pada kode lama (mutasi).
- Setelah deploy ke staging, pengguna yang sedang login dengan cookie 10 menit lama perlu login sekali lagi.
