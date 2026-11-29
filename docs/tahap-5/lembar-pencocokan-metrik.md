# Lembar pencocokan metrik laporan (CCP 5.7)

> Bukti **simulasi**: data sintetis disusun deterministik (`seedScenario` di `tests/integration/tahap5-reports.test.ts`), **dihitung manual di bawah**, lalu dibandingkan dengan keluaran laporan oleh tes. Tes **gagal** bila satu angka saja berbeda. Mutan "balasan gagal dihitung sebagai respons" dan "percakapan hasil history dihitung baru" tertangkap tes ini (lihat laporan). **Bukan** pencocokan dengan data nyata staging/production (Belum dapat diuji).
> Hari D1 = kemarin, D2 = hari ini (Asia/Jakarta). Periode laporan = D1 s.d. D2. Semua nomor/nama sintetis.

## Data uji
| Percakapan | Channel | Dibuat | Pesan | Catatan |
|---|---|---|---|---|
| C1 | Admisi | D1 10.00 | masuk 10.00 → keluar (TE One) **10.05** | referral iklan |
| C2 | Admisi | D1 11.00 | masuk 11.00 → keluar (**AI**) **11.00:20** → keluar (TE One) 11.10 | tim "Tim Admisi" |
| C3 | Admisi | D2 09.00 | masuk 09.00 → keluar (WhatsApp Business App) **09.20** | |
| C4 | Admisi | D2 12.00 | masuk 12.00 | tidak dibalas |
| C5 | Admisi | D2 13.00 | masuk 13.00 → keluar (TE One) 13.01 **status gagal** | balasan gagal ≠ respons |
| C6 | Admisi | D2 14.00 | hanya **history** | impor history ≠ percakapan baru |
| C7 | Hotline | D2 10.00 | masuk 10.00 → keluar (TE One) **10.01** | |
Eskalasi (AI→Off, alasan `eskalasi`): C2 D1 11.05, C3 D2 09.10, C4 D2 12.30.
Data pipeline (dibuat pada periode): P1 Admisi/Closing Rp3.000.000 (C1) · P2 Admisi/Gagal "Harga tidak sesuai" Rp1.000.000 (C2) · P3 Admisi/Tertarik Rp500.000 (C3) · P4 Admisi/Lead Baru tanpa chat · P5 Admisi/Lead Baru tanpa chat **tanpa channel** Rp250.000 · K1 Komplain/Selesai "Sertifikat" (C7), dibuat 10.30 ditutup 11.30 · K2 Komplain/Diproses "Pembayaran" · K3 Komplain/Ditutup tanpa penyelesaian "Peserta tidak merespons" tanpa kategori, dibuat 10.00 ditutup 10.20.

## Hitungan manual vs laporan (pengelola: semua channel)
| # | Metrik | Hitungan manual | Laporan |
|---|---|---|---|
| 1 | Percakapan baru | Admisi D1: C1, C2 = **2**; Admisi D2: C3, C4, C5 = **3** (C6 tidak: hanya history); Hotline D2: C7 = **1**; total **6** | 6 (2 / 3 / 1) ✔ |
| 2a | Respons pertama **admin** | C1 = 300 dtk, C3 = 1.200 dtk, C7 = 60 dtk → urut [60, 300, 1200]: median **300**; p90 = 300 + 0,8 × (1200 − 300) = **1.020** | 300 / 1.020 (3 percakapan) ✔ |
| 2b | Respons pertama **AI** | C2 = 20 dtk → median = p90 = **20** | 20 / 20 (1) ✔ |
| 2c | **Belum dibalas** | C4 (tanpa balasan), C5 (balasan gagal tidak dihitung) = **2** | 2 ✔ |
| 3a | Eskalasi per tim | C2 → "Tim Admisi" **1**; C3, C4 → "Tanpa tim" **2**; total **3** | 3 (2 / 1) ✔ |
| 3b | Eskalasi → balasan admin | C2: 11.05→11.10 = 300; C3: 09.10→09.20 = 600; C4 tidak dibalas → median 450; p90 = 300 + 0,9 × 300 = **570**; terjawab **2** | 450 / 570 / 2 ✔ |
| 4 | Lead per sumber | referral: C1 = **1**; tanpa referral: C2–C5, C7 = **5**; total **6** | 1 / 5 / 6 ✔ |
| 5 | Pipeline per status | Admisi: Lead Baru **2** (Rp250.000), Tertarik **1** (Rp500.000), Closing **1** (Rp3.000.000), Gagal **1** (Rp1.000.000); Komplain: Diproses 1, Selesai 1, Ditutup 1; total **8** item, **Rp4.750.000**, **7** baris | ✔ |
| 6 | Konversi (pipeline umum) | referral {P1 menang} = **1/1 = 100%**; tanpa referral {P2 gagal, P3 terbuka} = **0/2 = 0%**; tanpa chat {P4, P5 terbuka} = **0/2 = 0%** | ✔ |
| 7 | Alasan gagal teratas | Admisi/Harga tidak sesuai **1**; Komplain Hotline/Peserta tidak merespons **1** | ✔ |
| 8 | Komplain | total **3** (Pembayaran 1, Sertifikat 1, Tanpa kategori 1); terbuka 1, selesai 1, ditutup 1; waktu penyelesaian: K1 = 3.600, K3 = 1.200 → median = rata-rata = **2.400**, p90 = 1200 + 0,9 × 2400 = **3.360** | ✔ |

## Cakupan channel (CCP 5.6) pada data yang sama
Admin Admisi (hanya channel Admisi): percakapan baru **5**, item pipeline **4** (P1–P4; P5 tanpa channel dan komplain Hotline tidak terlihat), respons admin **2 percakapan**, komplain **0**, tidak ada kata "Hotline" di keluaran. Admin Hotline: percakapan baru **1**, komplain **3**. Pengelola yang menyaring ke channel Admisi = angka Admin Admisi persis.
