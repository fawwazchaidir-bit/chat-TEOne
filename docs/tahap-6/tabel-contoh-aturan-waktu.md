# Tabel contoh aturan waktu follow-up FU-1/FU-2 (Tahap 6, PR B1; CCP 6.4)

> **Status jujur (27 Des 2026):** aturan waktu **Terbukti simulasi (Meta tiruan); belum terbukti nyata** (hasil menjalankan tes: [`../reports/tahap-6.md`](../reports/tahap-6.md) bagian 4, CCP 6.4). Tabel di bawah **disalin** dari tabel di tes unit `tests/unit/tahap6-followup-timing-units.test.ts` (konstanta `TABLE`, **32 baris** — lebih dari 14 yang diminta CCP 6.4/prompt §15). Angka **tidak dihitung ulang** untuk dokumen ini; **bila ada selisih antara dokumen dan tes, tes dan kode (`src/modules/follow-up/timing.ts`) yang berlaku**, dan dokumen ini harus dikoreksi. Hasil menjalankan tes **tidak dicatat di sini** (hanya di laporan Tahap 6; status "terbukti simulasi" berlaku bila hasil di laporan itu lulus). **Belum terbukti nyata** (tidak ada pengiriman ke Meta). Aturan lengkap, tafsiran, dan batas jujurnya ada di [ADR-0046 §3](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md).
> **Yang ditunjukkan tabel ini hanya PERENCANAAN** (`planFollowUp`): kapan FU-1/FU-2 dijadwalkan atau dilewati saat jadwal dibuat. Pemeriksaan lain di titik komit pengiriman (AI Off, pelanggan membalas, kill switch, jendela layanan terbaru, jam kirim **[S, E)**, toleransi keterlambatan, dst.) ada di ADR-0046 §5 dan tidak tercakup di sini.

## 1. Cara membaca

- **Pengaturan bawaan** (keputusan pemilik): jam kirim **08.00–21.30** zona **Asia/Jakarta** setiap hari (D-59), **FU-1 = T + 2 jam** (D-58), **FU-2 = T + 23 jam** (D-06), jarak minimum FU-1 → FU-2 **3 jam** (D-07), batas kirim **T + 24 jam − 30 menit** (D-06).
- **T** = waktu terbukti pesan pelanggan layak terakhir yang sudah dibalas AI. Jadwal dibuat tepat sesudah balasan AI, sehingga **`now` = T** kecuali kolom "Khusus" menyebut lain.
- **Slot sah** = menit-lokal (dibulatkan ke bawah) di antara **S = 08.00** dan **E′ = 21.25** (E = 21.30 dikurangi margin 5 menit — **ASUMSI** ADR-0046); kedua ujung termasuk.
- Semua waktu **tahun 2027**, ditulis **jam.menit** pada zona yang disebut (**WIB = UTC+7** untuk baris 01–29). Detik hanya ditulis bila bukan nol. Hari: 18 Jan 2027 = hari T, 19 Jan = hari berikutnya.
- **DILEWATI `…`** = langkah tidak dijadwalkan; alasan baku tercatat pada baris langkah (`follow_up_steps.reason`, `due_at` kosong).
- Kolom "Khusus": `offset` = waktu FU-1 (menit setelah T); `jam kirim` = pengaturan jam kirim kustom; `now` = waktu perencanaan bila bukan T.

## 2. Aturan ringkas (sumber: `timing.ts`; rinci di ADR-0046 §3)

**FU-2** — target T + 23 jam. Target di slot sah ⇒ jatuh tempo = target. Menit-lokal target **> E′** ⇒ **E′ pada hari lokal yang sama**. Menit-lokal target **< S** ⇒ **E′ pada hari lokal sebelumnya**. (FU-2 selalu bergeser **mundur**, tidak pernah maju.) Hasil ≤ T ⇒ DILEWATI `tanpa_slot_sah`; hasil ≤ `now` ⇒ DILEWATI `slot_sudah_lewat` (tanpa toleransi).

**FU-1** — target T + N menit. Target di slot sah ⇒ jatuh tempo = target. Menit-lokal **< S** ⇒ **S hari yang sama**. Menit-lokal **> E′** ⇒ **S hari lokal berikutnya** ("FU-1 yang tertunda", D-07). Lalu, **berurutan**: lewat batas kirim ⇒ DILEWATI `jendela_tertutup`; lebih tua dari `now` − 60 menit ⇒ DILEWATI `slot_sudah_lewat` (toleransi 60 menit = **ASUMSI**); FU-2 terjadwal dan jarak FU-2 − FU-1 **< 3 jam** (atau ≤ 0) ⇒ DILEWATI `jarak_kurang_dari_3_jam` (**FU-2 tetap**; jarak tepat 3 jam masih boleh).

**Pengaturan tak sah** (E′ ≤ S, menit di luar 0–1440, offset ≤ 0, zona tak dikenal) ⇒ **kedua** langkah DILEWATI `tanpa_slot_sah`.

## 3. Tabel contoh (32 baris)

| # | Skenario | T | Khusus | FU-1 | FU-2 | Mengapa |
|---|---|---|---|---|---|---|
| 01 | Pagi | 18 Jan 09.00 | — | 18 Jan 11.00 | 19 Jan 08.00 | FU-1 = T+2j sah. Target FU-2 19 Jan 08.00 tepat di S ⇒ sah |
| 02 | Siang | 18 Jan 12.30 | — | 18 Jan 14.30 | 19 Jan 11.30 | Keduanya di slot sah |
| 03 | Sore | 18 Jan 17.45 | — | 18 Jan 19.45 | 19 Jan 16.45 | Keduanya di slot sah |
| 04 | Malam | 18 Jan 20.00 | — | 19 Jan 08.00 | 19 Jan 19.00 | Target FU-1 22.00 di luar jam kirim ⇒ **ditunda** ke S hari berikutnya (D-07) |
| 05 | Batas E′: FU-1 tepat 21.25 | 18 Jan 19.25 | — | 18 Jan 21.25 | 19 Jan 18.25 | Target FU-1 21.25 = E′ ⇒ sah, tidak digeser |
| 06 | Satu menit lewat E′ | 18 Jan 19.26 | — | 19 Jan 08.00 | 19 Jan 18.26 | Target FU-1 21.26 > E′ ⇒ ditunda ke 08.00 berikutnya |
| 07 | Batas E: FU-1 tepat 21.30 | 18 Jan 19.30 | — | 19 Jan 08.00 | 19 Jan 18.30 | Target FU-1 21.30 (= E) ⇒ ditunda ke 08.00 berikutnya |
| 08 | Lewat tengah malam | 18 Jan 23.30 | — | 19 Jan 08.00 | 19 Jan 21.25 | FU-1 jatuh 19 Jan 01.30 (< S) ⇒ 08.00 hari yang sama (19 Jan). Target FU-2 19 Jan 22.30 (> E′) ⇒ **mundur** ke 21.25 hari yang sama |
| 09 | Sebelum jam buka | 18 Jan 05.00 | — | 18 Jan 08.00 | 18 Jan 21.25 | FU-1 target 07.00 (< S) ⇒ 08.00 hari T. Target FU-2 19 Jan 04.00 (< S) ⇒ **mundur** ke 21.25 **hari sebelumnya** (hari T, 18 Jan) |
| 10 | Tepat jam buka | 18 Jan 08.00 | — | 18 Jan 10.00 | 18 Jan 21.25 | Target FU-2 19 Jan 07.00 (< S) ⇒ 21.25 hari T |
| 11 | Dini hari | 18 Jan 01.00 | — | 18 Jan 08.00 | 18 Jan 21.25 | Target FU-2 19 Jan 00.00 ⇒ 21.25 hari T (masih > T) |
| 12 | FU-2 tepat di E′ | 18 Jan 22.25 | — | 19 Jan 08.00 | 19 Jan 21.25 | Target FU-2 21.25 = E′ ⇒ sah, tidak digeser |
| 13 | FU-2 tepat di E | 18 Jan 22.30 | — | 19 Jan 08.00 | 19 Jan 21.25 | Target FU-2 21.30 ⇒ **mundur** ke E′ hari yang sama |
| 14 | Detik T dipertahankan | 18 Jan 09.00.13 | — | 18 Jan 11.00.13 | 19 Jan 08.00.13 | Target di slot sah ⇒ jatuh tempo = target (detik ikut) |
| 15 | Detik pada target FU-2 | 18 Jan 22.25.40 | — | 19 Jan 08.00 | 19 Jan 21.25.40 | Menit-lokal dibulatkan ke bawah ⇒ 21.25 = E′ ⇒ tetap sah |
| 16 | **Jarak 0** (FU-1 = FU-2) | 18 Jan 09.00 | offset 1200 menit | **DILEWATI `jarak_kurang_dari_3_jam`** | 19 Jan 08.00 | FU-1 jatuh 08.00 sama dengan FU-2 ⇒ jarak 0 ⇒ FU-1 dilewati, FU-2 tetap (D-07) |
| 17 | Jarak **tepat 3 jam** diperbolehkan | 18 Jan 12.00 | offset 1200 | 19 Jan 08.00 | 19 Jan 11.00 | 08.00 → 11.00 = 3 jam, tidak kurang |
| 18 | Jarak 2 jam 59 menit | 18 Jan 12.00 | offset 1201 | **DILEWATI `jarak_kurang_dari_3_jam`** | 19 Jan 11.00 | FU-1 jatuh 08.01 ⇒ jarak 2j59m < 3j |
| 19 | **Jendela tertutup** | 18 Jan 23.30 | offset 1380 | **DILEWATI `jendela_tertutup`** | 19 Jan 21.25 | Target FU-1 19 Jan 22.30 ⇒ ditunda 20 Jan 08.00 > batas kirim 19 Jan 23.00. FU-2 tetap |
| 20 | Balasan terlambat 4 jam | 18 Jan 09.00 | now 18 Jan 13.00 | **DILEWATI `slot_sudah_lewat`** | 19 Jan 08.00 | Jatuh tempo FU-1 11.00 lebih tua dari toleransi 60 menit |
| 21 | Tepat di toleransi | 18 Jan 09.00 | now 18 Jan 12.00 | 18 Jan 11.00 | 19 Jan 08.00 | Jatuh tempo FU-1 persis 60 menit sebelum `now` ⇒ masih terjadwal (langsung diproses worker) |
| 22 | Lewat toleransi 1 detik | 18 Jan 09.00 | now 18 Jan 12.00.01 | **DILEWATI `slot_sudah_lewat`** | 19 Jan 08.00 | 60 menit + 1 detik |
| 23 | FU-2 satu detik sebelum jatuh tempo | 18 Jan 09.00 | now 19 Jan 07.59.59 | **DILEWATI `slot_sudah_lewat`** | 19 Jan 08.00 | FU-1 sudah lama lewat; FU-2 masih terjadwal |
| 24 | FU-2 jatuh tempo tepat `now` | 18 Jan 09.00 | now 19 Jan 08.00 | **DILEWATI `slot_sudah_lewat`** | **DILEWATI `slot_sudah_lewat`** | FU-2 jatuh tempo ≤ `now` ⇒ dilewati (tanpa toleransi saat perencanaan) |
| 25 | Pengaturan tak sah: E′ = S | 18 Jan 09.00 | jam kirim berakhir 08.05 (485 menit) | **DILEWATI `tanpa_slot_sah`** | **DILEWATI `tanpa_slot_sah`** | E′ = 08.00 = S ⇒ tidak ada slot sah |
| 26 | Pengaturan tak sah: terbalik | 18 Jan 09.00 | jam kirim 21.30 → 08.00 | **DILEWATI `tanpa_slot_sah`** | **DILEWATI `tanpa_slot_sah`** | Mulai ≥ berakhir |
| 27 | Pengaturan tak sah: S = E | 18 Jan 09.00 | jam kirim 10.00 → 10.00 | **DILEWATI `tanpa_slot_sah`** | **DILEWATI `tanpa_slot_sah`** | Tidak ada waktu sah |
| 28 | Jam kirim tersempit yang sah | 18 Jan 09.00 | jam kirim 08.00 → 08.06 (E′ 08.01) | **DILEWATI `jarak_kurang_dari_3_jam`** | 19 Jan 08.00 | FU-1 ditunda ke 08.00 dan FU-2 jatuh 08.00 ⇒ jarak 0 ⇒ FU-1 dilewati |
| 29 | Jam kirim kustom 09.00–17.00 (E′ 16.55) | 18 Jan 15.00 | jam kirim 09.00 → 17.00 | 19 Jan 09.00 | 19 Jan 14.00 | Target FU-1 17.00 di luar ⇒ ditunda ke 09.00 berikutnya |
| 30 | Zona organisasi ber-DST (**America/New_York**), jam maju 14 Mar 2027 | 13 Mar 20.00 (UTC−05:00) | zona America/New_York | 14 Mar 08.00 (UTC−04:00) | 14 Mar 20.00 (UTC−04:00) | FU-1 ditunda ke 08.00 setelah DST; FU-2 = T+23 jam absolut = 20.00 waktu dinding sesudah DST |
| 31 | Zona ber-DST, jam mundur 7 Nov 2027 | 6 Nov 05.00 (UTC−04:00) | zona America/New_York | 6 Nov 08.00 (UTC−04:00) | 6 Nov 21.25 (UTC−04:00) | Target FU-2 pada 7 Nov = 03.00 EST (< S) ⇒ **mundur** ke 21.25 hari sebelumnya |
| 32 | Zona UTC+14 (**Pacific/Kiritimati**) | 18 Jan 20.00 (UTC+14:00) | zona Pacific/Kiritimati | 19 Jan 08.00 (UTC+14:00) | 19 Jan 19.00 (UTC+14:00) | Hasil sama dengan baris 04 pada jam dinding yang sama |

Catatan baris 30–32: waktu dinding ditulis pada zona yang disebut (bukan WIB). Tes menuliskan semua instan dengan **offset eksplisit**, jadi pembacaan tabel tidak bergantung pada zona proses.

## 4. Pembuktian yang dituju (tanpa hasil)

- Tes menjalankan **seluruh tabel** dan membandingkan jatuh tempo/alasan dengan nilai di atas (satu `it` per baris, ditambah asersi bahwa tabel memuat lebih dari 14 baris dan mencakup alasan `jarak_kurang_dari_3_jam`, `slot_sudah_lewat`, `tanpa_slot_sah`, dan `jendela_tertutup`).
- Tes yang sama menjalankan **tabel dan sapuan sifat umum** (beberapa pengaturan × ratusan nilai T, termasuk melintasi DST) dengan `process.env.TZ` ∈ {UTC, Asia/Jakarta, America/Los_Angeles, Pacific/Kiritimati} dan menuntut **hasil ISO yang identik** (CCP 6.4; T1-F19), karena semua konversi zona memakai `Intl.DateTimeFormat` dengan zona eksplisit.
- Sifat yang dituju (sapuan sifat umum di tes yang sama): langkah yang dilewati tidak membawa `dueAt` dan alasannya selalu anggota daftar alasan baku; tidak ada jatuh tempo di luar [S, E′] lokal **(sifat ini hanya berlaku bila jam kirim tidak mencakup jam peralihan DST; lihat §5 butir 8, T6-R4 — sapuan dan tabel tidak memuat kombinasi zona ber-DST dengan jam kirim yang melintasi peralihan)**; FU-2 berada di (T, T+23 jam]; FU-1 berada di [T+N, T+24 jam − 30 menit]; jarak FU-1 → FU-2 ≥ 3 jam bila keduanya terjadwal; FU-2 adalah slot sah terakhir yang tidak lebih lambat dari target dan FU-1 slot sah pertama yang tidak lebih awal dari target; memajukan `now` hanya dapat melewati langkah, tidak pernah mengubah waktu langkah yang tetap terjadwal; hasil pada setiap baris tidak bergantung zona proses.
- **Status:** ditulis, **belum dilaporkan**. Tidak ada angka lulus/gagal di dokumen ini; hasil dicatat pembangun di PR/laporan Tahap 6.

## 5. Yang TIDAK dicakup tabel, dan hal yang perlu diketahui

1. **Pita sempit sebelum jam buka (contoh turunan dari rumus, BUKAN baris tes dan belum diuji).** Bila target FU-2 jatuh sampai 30 menit sebelum jam buka — dengan pengaturan bawaan, T sekitar 08.30–09.00 (mis. T = 08.40 ⇒ target 07.40 hari berikutnya, batas kirim 08.10) — rumus memajukan FU-2 ke **21.25 malam sebelumnya** (hari T). Pembacaan D-06 yang lebih harfiah ("slot jam kirim terakhir sebelum T+24j−30m") dapat mengizinkan FU-2 sekitar 08.00–08.10 hari berikutnya. Pembangun memilih arah **lebih awal dan tidak pernah lebih lambat dari target** (tafsiran, ASUMSI). **Perlu penegasan pemilik**, dan sebaiknya baris pada pita ini ditambahkan ke tabel dan tes.
2. **Toleransi tidak simetris pada perencanaan:** FU-1 yang jatuh tempo ≤ 60 menit sebelum `now` masih dijadwalkan (baris 21), sedangkan FU-2 yang jatuh tempo ≤ `now` langsung dilewati (baris 23–24). Pada **titik komit** keduanya sama-sama dilewati `terlambat` bila `now − jatuh tempo` > 60 menit.
3. **Pemeriksaan jam kirim di titik komit memakai [S, E) sebenarnya (21.30 tidak termasuk), bukan E′.** Margin 5 menit hanya ada di perencanaan, supaya keterlambatan siklus worker (± 60 detik) tidak melempar langkah ke luar jam kirim.
4. **Jendela layanan di titik komit dihitung dari pesan pelanggan terbaru** (`last_customer_message_at`), bukan dari T pada tabel ini; tabel memakai T pemicu karena itu satu-satunya acuan saat perencanaan.
5. **Jam kirim yang melewati tengah malam (S ≥ E) tidak didukung** (baris 26–27: dilewati `tanpa_slot_sah`).
6. **Bergantung pada data zona IANA di runtime (ICU).** Pada image tanpa data zona penuh, zona dikenal-tidak ⇒ semua jadwal dilewati `tanpa_slot_sah`. Belum diverifikasi pada image production (ADR-0046 §9.1 butir 7).
7. Tabel ini adalah **simulasi waktu**, bukan bukti perilaku Meta atau worker nyata. Pengujian nyata (FU-1 terkirim di jam yang dihitung, zona server nyata) dilakukan pemilik/operator **setelah** D-50 butir (2) terpenuhi (ADR-0046 §12).
8. **Jam kirim yang melintasi peralihan DST tidak didukung penuh (batas jujur, T6-R4; temuan terbuka, tidak diperbaiki di PR ini).** `zonedToUtc` menggeser **maju** waktu dinding yang tidak ada (jam yang dilompati saat DST mulai). Bila jam kirim [S, E′] pada zona ber-DST mencakup jam peralihan, jatuh tempo FU-2 dapat melampaui target dan jatuh **di luar [S, E′] dan di luar [S, E)** (contoh yang dilaporkan tinjauan: zona Pacific/Chatham, jam kirim 02.00–03.20, pada hari-hari menjelang peralihan DST; tinjauan mengamati pelanggaran **hanya** pada kombinasi seperti ini; angkanya tidak dicatat di sini). Akibatnya langkah **dilewati** `di_luar_jam_kirim` di titik komit (arah aman: tidak ada pesan terkirim di luar jam, tetapi **FU-2 hilang diam-diam**). Klaim "tidak ada jatuh tempo di luar [S, E′] lokal" (§4 di atas dan komentar `timing.ts`) **hanya benar untuk jam kirim yang tidak mencakup jam peralihan**. **Tidak berlaku untuk bawaan Asia/Jakarta, yang tidak ber-DST**, dan tidak mengenai baris 30–31 (jam kirim bawaan 08.00–21.25 tidak mencakup jam peralihan pukul 02.00 di America/New_York) maupun baris 32 (zona tanpa DST). Perbaikan yang diusulkan (geser **mundur** ke slot sah sebelumnya, atau tandai `tanpa_slot_sah`) **belum diterapkan**; tidak ada baris tabel dan tes untuk jam kirim yang melintasi peralihan DST. Sampai itu, **jangan** memakai jam kirim yang mencakup jam peralihan DST.
