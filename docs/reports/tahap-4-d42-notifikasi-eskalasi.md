# Laporan — Tahap 4: notifikasi eskalasi ke staf tim (D-42)

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti = **Terbukti simulasi** (PostgreSQL 16 nyata, mock Graph, data sintetis). **Tidak ada panggilan nyata ke Meta; template belum diajukan/disetujui; tidak ada data pelanggan asli; nomor staf di tes = karangan.**

## 1. Ringkasan hasil
Memenuhi keputusan pemilik **D-42** (2 Des 2026; M3-12-B): staf tim tujuan diberi tahu lewat **WhatsApp Cloud API resmi (pesan template)** saat eskalasi `lead_b2b` dan `keluhan` (dapat ditambah alasan lain). Isi hanya alasan, nama tim, dan referensi pendek — tanpa nama/nomor pelanggan dan tanpa isi chat. Non-production hanya ke daftar penerima uji. Tidak pernah diam: notifikasi wajib yang tidak terkirim memunculkan banner Super Admin. Desain: ADR-0025 (juga membandingkan Web Push, teks bebas, email).

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-d42-notifikasi-eskalasi`, **bertumpuk di atas butir 12** ([PR #36](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/36)) → butir 11 ([#35](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/35)) → butir 10 ([#34](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/34)). Merge berurutan. Tag diusulkan: tidak ada.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Template WA ke penerima aktif tim tujuan untuk alasan wajib; isi tanpa data pelanggan; audit memuat nomor tersamar | **Terbukti simulasi** |
| Non-production hanya ke daftar penerima uji; kill switch (awal + tepat sebelum Meta); pemeriksaan ulang (admin sudah menangani/AI diaktifkan kembali) | **Terbukti simulasi** |
| Pemicu ganda/paralel ⇒ 1 pesan per penerima; galat Meta ⇒ gagal/belum_pasti sekali, tanpa retry buta | **Terbukti simulasi** |
| Belum dikonfigurasi / tim tanpa penerima / dilewati / gagal ⇒ catatan peringatan + banner Super Admin (hilang sendiri setelah admin menangani) | **Terbukti simulasi** |
| Pengaturan organisasi (channel pengirim, template, bahasa, alasan wajib minimal lead_b2b + keluhan — CHECK DB); penerima per tim (`team.manage`, tersamar, dinonaktifkan bukan dihapus) | **Terbukti simulasi** (API + DB); UI **dibuat, belum diuji E2E** |
| Status notifikasi pada kartu "Eskalasi AI" di detail percakapan | **Terbukti simulasi** (API) |
| Pengiriman template ke Meta nyata; persetujuan template utility oleh Meta | **Belum dapat diuji** (butir 15; tindakan pemilik mengajukan template) |
| Pembaruan status kirim/baca notifikasi (webhook status) | **Belum dibuat** |
| Web Push, email | **Di luar lingkup** (ADR-0025) |

## 4. Hasil pengujian
Tes baru `@tahap-4`: lihat verifikasi penuh. **Uji mutasi manual: 14 mutan** — 11 tertangkap langsung; N4/N5 (dua pemeriksaan kill switch) dan N9 (klaim atomik; sudah dijaga indeks unik) **setara fungsional satu per satu**; dua pemeriksaan kill switch **tertangkap bila dihapus bersamaan**.
**Nyata:** tidak ada.

## 5. CCP / kontrak yang disentuh
AGENTS.md §3.6 (non-production hanya penerima uji), §6 #5 (tanpa retry buta), #6 (periksa ulang sebelum kirim otomatis), #7 (kill switch), §9 (audit tanpa data pelanggan; nomor staf tersamar).

## 6. Regresi
Tidak ada tes dihapus/di-skip/dilemahkan. Penyesuaian infrastruktur tes: `resetDb` menyemai ulang baris `org_settings` (FK baru ke `channels` membuat `TRUNCATE … CASCADE` ikut mengosongkannya) dan mengembalikan nilai bawaan notifikasi; `bodyOf/answerSends` mengabaikan pesan template; daftar jurnal migrasi +0016.

## 7. Perubahan database
Migrasi **0016** (maju saja, expand-only): `team_notify_contacts`, `ai_escalation_notifications` (+ penjaga TE033), 4 kolom pada `org_settings` (channel pengirim, template, bahasa, alasan wajib dengan CHECK minimal `lead_b2b`+`keluhan`). Diuji pada DB kosong dan snapshot 0000–0015 (data lama utuh, idempoten). Tes integrasi menemukan bahwa batas pengulangan regex PostgreSQL = 255 (`{1,512}` ditolak) ⇒ diperbaiki sebelum commit migrasi (`{1,100}`). `db/grants.sql`: DELETE/TRUNCATE dicabut dari peran aplikasi untuk `ai_escalations` (terlewat di butir 12) dan `ai_escalation_notifications`.

## 8. Environment
Development saja. **Staging dan production tidak diubah.** Tanpa variabel/dependensi baru. Tanpa konfigurasi (channel/template kosong) = banner peringatan, bukan notifikasi diam-diam.

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| D42-A | **Tinggi** (prasyarat go-live) | Template utility harus disetujui Meta dan channel pengirim + nomor staf dikonfigurasi; **belum ada bukti nyata** | Terbuka — **pemilik** (ADR-0025 "Prasyarat operasional"); diuji di butir 15 |
| D42-B | Sedang | Status "terkirim" = diterima API Meta, bukan dibaca staf; tidak ada pelacakan status | Belum dibuat |
| D42-C | Sedang | Nomor staf = data pribadi dan keluar ke Meta; perlu dicatat di Kebijakan Privasi/D-18 dan persetujuan staf | Terbuka — **pemilik** |
| D42-D | Rendah | `resetDb` tes bergantung pada penyemaian ulang `org_settings` (FK ke `channels`) | Diperbaiki |
| D42-E | Rendah | `ai_escalations` tidak dicabut DELETE/TRUNCATE dari peran aplikasi pada butir 12 (hanya trigger yang menjaga) | Diperbaiki di PR ini |
| D42-F | Rendah | Channel pengirim tidak dilarang secara kode menjadi Admisi/Hotline; larangan = aturan operasional (guard nomor operasional tetap mencegah nomor di repository) | Dicatat |

## 10. Asumsi
D-42 (diputuskan). **ASUMSI baru:** nama template contoh `eskalasi_tim` dan tiga variabel ({{1}} alasan, {{2}} tim, {{3}} referensi) — disesuaikan dengan template yang disetujui Meta; bahasa `id`.

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; nomor staf dan URL di tes = karangan (G3 per baris di `tests/`); guard nomor operasional dan secret scan dijalankan pada verifikasi penuh dan CI.

## 12. Prasyarat berikutnya
Audit PR ini bersama #36. Pemilik: ajukan template utility, pilih channel pengirim, isi nomor staf (dengan persetujuan), perbarui Kebijakan Privasi. Sebelum `ai_answers` dinyalakan untuk pelanggan nyata: butir 15 (uji nyata staging) harus membuktikan notifikasi tiba di nomor uji staf.
