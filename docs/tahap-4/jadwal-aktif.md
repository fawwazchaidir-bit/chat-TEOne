# JADWAL AKTIF per batch — kontrak kolom dan aturan status (Tahap 4, ADR-0014)

Sumber kebenaran harga, jadwal, cut-off, DP, dan tautan pendaftaran (D-25). **Tabel mengalahkan kartu.** Format kolom dari pemilik: `docs/tahap-4/data-j0-08/template-jadwal-aktif.csv` (butir ini belum membuat impor CSV; impor dan UI ada pada butir berikutnya).

## Kolom (urutan dan judul = template pemilik)
| Kolom CSV | Bidang | Cara disimpan | Catatan |
|---|---|---|---|
| KODE | `kode` | teks, `^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$` | **Kode pada jadwal** (mis. TOTL3), bukan selalu kode kartu. Dicocokkan **persis**: HACCP ≠ PHACCP. Tidak dapat diubah setelah dibuat |
| Kode batch | `batch_code` | teks | `-`/kosong → string kosong (baris "Belum ada jadwal") |
| Program | `program` | teks | |
| Skema | `skema` | teks | CHEF: beberapa skema per batch → satu baris per skema |
| Kota | `kota` | teks | CHEF: beberapa kota per batch → satu baris per kota |
| Status | `manual_status` | `buka` · `tutup` · `penuh` · `belum_ada_jadwal` | **Hanya empat nilai.** Hanya untuk menutup lebih awal; bukan status akhir |
| Cut-off | `cutoff_at` | `timestamptz` | Input `YYYY-MM-DD HH:mm WIB` (juga `23.59`). Wajib ada **jam** dan **WIB** |
| Tanggal diklat | `training_dates` | teks apa adanya | |
| Durasi & jam diklat | `duration_text` | teks apa adanya | |
| Tanggal uji kompetensi | `exam_date` | teks apa adanya | |
| Lokasi uji | `exam_location` | teks apa adanya | |
| Metode | `method` | teks apa adanya | |
| Investasi | `price_text` | teks apa adanya | Harga yang boleh disebut AI hanya yang **persis** sama (C01/C02, Minggu 3) |
| DP | `dp_text` | teks apa adanya | |
| Kuota | `quota_text` | teks apa adanya | |
| Link pendaftaran | `registration_url` | https spesifik | Bukan halaman utama situs; tanpa kredensial; bukan IP/localhost. Dijaga **di database** |
| Flyer | `flyer_ref` | teks | Hanya referensi; pengiriman media flyer **Belum dibuat** |
| Catatan internal | `internal_note` | teks | **Tidak pernah** dikirim ke model |

Sel `[ISI]`, kosong, atau `-` → **NULL** (bukan nilai). Selain kolom di atas: `publish_status` (`draft`/`terbit`/`diarsipkan`), `is_sample` (baris CONTOH), `version` (naik 1 setiap perubahan).

## Kapan batch boleh ditawarkan (D-25, D-27)
`terbit` **dan** Status = Buka **dan** cut-off terisi **dan** cut-off **>** sekarang. Dihitung kode (`statusEfektif`/`bolehDitawarkan`), tidak disimpan, tidak diputuskan model.

| Situasi | Hasil |
|---|---|
| H-1, hari H pagi, 23:58:59.999 WIB | terbuka |
| **Tepat 23:59:00 WIB** (cut-off 23:59) dan sesudahnya | **tutup** (pembanding strik — diputuskan pemilik 29 Nov 2026, D-27; lihat ADR-0014) |
| Tutup / Penuh / Belum ada jadwal, walau cut-off masih jauh | tidak terbuka |
| Buka tetapi cut-off kosong (`[ISI]`/kosong/`-`) | tidak terbuka |
| Status tak dikenal atau waktu sistem tidak sah | tidak terbuka (gagal-tertutup) |
| Draft atau diarsipkan | tidak ditawarkan |
| Baris CONTOH di production | tidak ditawarkan (`allowSample=false`) |
| Program SESUAI PERMINTAAN (HACCP dapur) tanpa baris | `tidak_berlaku` — **bukan** WAITLIST |
| Program TERJADWAL tanpa baris yang boleh ditawarkan | WAITLIST (eskalasi, bukan karangan) |

## Penjaga database
TE020 versi naik tepat 1 · TE021 KODE tidak berubah · TE022 hanya baris draft yang dapat dihapus · CHECK: status manual, format KODE, metadata terbit, URL, panjang sel.
