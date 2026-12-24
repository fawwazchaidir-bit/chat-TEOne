# Definisi metrik laporan

Semua angka dihitung dari data nyata dengan agregasi SQL (tidak ada perkiraan). Periode = tanggal **inklusif** Asia/Jakarta `[dari 00.00, sampai+1 hari 00.00)`, maks. 366 hari; bawaan 30 hari terakhir. Cakupan = channel dengan izin **Lihat laporan** (irisan dengan channel yang diminta); data pipeline **tanpa channel** hanya ikut bila Anda berizin di semua channel dan tidak menyaring channel. Waktu pesan = `COALESCE(provider_ts, received_at)`. Teks yang sama dibawa oleh API (`definitions`) dan ditampilkan di halaman Laporan.

| Metrik | Definisi |
|---|---|
| **Percakapan baru** | Percakapan (kontak × channel) yang **dibuat** pada periode dan punya ≥ 1 pesan pelanggan **langsung** (bukan history) — percakapan hasil impor history tidak dihitung. Per channel per hari. |
| **Waktu respons pertama** | Untuk percakapan yang **pesan pelanggan pertamanya** (bukan history) jatuh pada periode: selisih ke **balasan keluar pertama** sesudahnya (bukan history; sumber AI, TE One, atau WhatsApp Business App; status terkirim/diterima/dibaca — **gagal** atau **belum pasti** tidak dihitung). Dikelompokkan menurut pengirim balasan itu: **AI** atau **admin**. Median dan persentil ke-90 (p90, interpolasi `percentile_cont`). Percakapan tanpa balasan dihitung terpisah (**belum dibalas**). |
| **Eskalasi** | Jumlah perubahan status AI menjadi Off dengan alasan `eskalasi` pada periode, per **tim percakapan saat ini** ("Tanpa tim" bila kosong). **Per alasan: Belum tersedia** (alasan sudah dicatat Tahap 4; laporan belum membacanya). **Waktu sampai admin membalas**: balasan keluar pertama dari TE One/WhatsApp Business App sesudah eskalasi (median/p90; yang belum dibalas tidak masuk median). |
| **Lead per sumber** | Percakapan baru menurut sumber: `referral` (ada referral iklan tercatat) atau `tanpa_referral`. |
| **Pipeline per status** | Data pipeline (tidak diarsipkan) yang **dibuat** pada periode, per pipeline per status: jumlah dan total nilai (Rp). Status tanpa data tidak ditampilkan. |
| **Konversi Lead → Menang per sumber lead** | Dari data pipeline **jenis umum** (bukan komplain) yang dibuat pada periode: Total, Menang, Gagal, Terbuka per sumber (`referral` / `tanpa_referral` / `tanpa_chat`). **Konversi = Menang ÷ Total** (kosong bila Total 0). |
| **Alasan gagal teratas** | Lima alasan terbanyak pada data berstatus kategori Gagal yang dibuat pada periode, per pipeline. |
| **Komplain** | Data pipeline **jenis komplain** yang dibuat pada periode: jumlah per kategori keluhan ("Tanpa kategori" bila kosong), terbuka/selesai/ditutup tanpa penyelesaian, dan **waktu penyelesaian** = `closed_at − created_at` untuk yang sudah ditutup (median, rata-rata, p90). |

## Ekspor CSV
Izin **Ekspor data** + izin lihat dataset yang sama pada channel yang sama. Dataset: `pipeline` (data pipeline; tanpa deskripsi), `percakapan` (metadata: ID percakapan, channel, tanggal, status AI, eskalasi, sumber lead, label [bila boleh melihat label], waktu respons pertama, punya data pipeline), `ringkasan` (angka laporan). **Tidak menyertakan isi chat, nama, atau nomor pelanggan.** Setiap ekspor tercatat di audit (`data.exported`: dataset, periode, channel, jumlah baris — tanpa isi) **sebelum** data dikembalikan. Sel berawalan `= + - @` diberi apostrof (anti-injeksi rumus). Maks. 20.000 baris.
