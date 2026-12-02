# Laporan — Tahap 4 Opsi B, Minggu 3 butir 11: penjaga keluaran

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti = **Terbukti simulasi** (PostgreSQL 16 nyata, MockProvider, mock Graph, data sintetis; isi berkas kartu pemilik di `docs/tahap-4/data-j0-08` dipakai sebagai masukan uji). **Tidak ada panggilan nyata ke OpenRouter/Meta; tidak ada data pelanggan asli.**

## 1. Ringkasan hasil
Harga dan tautan dari model kini hanya lolos bila **persis** sama dengan baris terbuka milik KODE program yang dinyatakan (C01/C02, J8-06); program tanpa harga/ambigu ⇒ diblokir. Aturan isi diperluas (promo, nama sheet, "BELUM DAPAT"). Pelanggaran gaya diperbaiki **satu kali** lalu eskalasi. Brief disusun **kode** dari template kartu. Ditemukan dan diperbaiki celah butir 10: teks kartu hasil impor tidak sampai ke model. Desain: ADR-0023.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-butir-11-penjaga-keluaran`, **bertumpuk di atas butir 10** ([PR #34](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/34)); merge #34 lebih dulu. Tag diusulkan: tidak ada.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Harga/DP/URL persis dari baris terbuka KODE yang dinyatakan (+kode batch, skema); ambigu/tanpa baris/TANPA HARGA ⇒ blokir | **Terbukti simulasi** |
| Angka tanpa Rp, juta/ribu, angka dieja, "rupiah" diblokir | **Terbukti simulasi** |
| Promo/diskon/kuota terbatas, nama sheet internal, BELUM DAPAT | **Terbukti simulasi** |
| Perbaikan gaya satu kali (maks 2 panggilan model) lalu eskalasi | **Terbukti simulasi** |
| Brief dari template kartu oleh kode; gagal ⇒ eskalasi | **Terbukti simulasi** (+ diuji pada 10 template kartu pemilik) |
| Teks kartu impor ke model (relevan saja, tanpa template brief) | **Terbukti simulasi** |
| Brief **TOT** | **Gagal ⇒ eskalasi** (template memakai `{jumlah unit dari bagian 2}`); butuh keputusan pemilik |
| Pengiriman **flyer** (media) | **Belum dibuat** |
| Syarat GERBANG SYARAT, "program yang dibahas = program pelanggan" | **Belum dapat diuji** (set uji butir 14; J8-07) |
| Perilaku dengan model nyata | **Belum dapat diuji** (butir 14–15) |

## 4. Hasil pengujian
Tes baru `@tahap-4`: **+39** (baseline Vitest 474 → **513**; Playwright tetap 3, tanpa UI baru): 24 unit penjaga/brief/ekstraksi/relevansi + 15 integrasi (harga persis, kode mirip, TANPA HARGA, CHEF skema, pemilihan batch, promo/sheet, perbaikan sekali, brief, kartu impor). **Uji mutasi manual: 27 mutan; 26 tertangkap, 1 setara fungsional** (pemeriksaan akhir `guardFinal` dibuang: tiap bagian teks sudah diperiksa sebelumnya, lapis cadangan). Putaran pertama: 24 tertangkap; mutan "filter kode batch dilepas" **lolos** ⇒ tes pemilihan batch ditambah ⇒ tertangkap; mutan angka dieja salah pasang ⇒ diperbaiki ⇒ tertangkap.
**Nyata:** tidak ada.

## 5. CCP Tahap 4 yang disentuh
AGENTS.md §8: harga/jadwal/tautan hanya dari Kartu Program/jadwal aktif **divalidasi kode**; filter sumber sebelum model; data minimum ke provider (teks kartu hanya untuk kartu relevan). **Sebagian**: eskalasi terstruktur/routing/pengantar = butir 12.

## 6. Regresi
Tidak ada tes dihapus/di-skip/dilemahkan. **Tes butir 10 yang premisnya dicabut ADR-0023 diubah, bukan dilemahkan:** proyeksi model kini memuat investasi (tetap tanpa tautan/kuota/catatan internal); `url_dari_model` → `url_tidak_sesuai`; `nominal_dari_model` → `nominal_tidak_sesuai` untuk "Rp"; pembatas pemanggil provider: **tepat dua** `runCompletion` (jawaban + satu perbaikan) dan urutan memakai `guardAnswer`/`guardFinal`.

## 7. Perubahan database
Tidak ada migrasi.

## 8. Environment
Development saja. **Staging dan production tidak diubah.** Tanpa variabel/dependensi baru. Flag `ai_answers` tetap default mati.

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M3-11-A | **Tinggi** | **Celah butir 10 (ditemukan di sini):** impor kartu hanya mengisi `source_text`; `brief_text`/`requirements`/`flow_text` tidak diisi kode mana pun; pada kartu asli model hanya menerima nama kartu. Fixture tes butir 10 mengisi kolom manual sehingga tidak terlihat | **Diperbaiki** (ADR-0023 §5) + tes pada kartu impor; PR #34 saja belum memuat perbaikan ⇒ audit butir 10 dan 11 bersama |
| M3-11-B | Sedang | Brief **TOT** tidak dapat dirender kode (`{jumlah unit dari bagian 2}`) ⇒ eskalasi | Terbuka — **pemilik**: ganti template TOT atau putuskan cara lain |
| M3-11-C | Sedang | Baris template ber-`{Metode}` dibuang utuh bila Metode kosong (aturan pemilik) ⇒ kalimat lain pada baris itu hilang (mis. "Skema SCM-… ") | Terbuka — **pemilik** (J8-15): isi Metode atau pisahkan baris |
| M3-11-D | Sedang | Flyer tidak dikirim AI | Belum dibuat; butuh keputusan pemilik + jalur media keluar |
| M3-11-E | Rendah | Biaya token naik (hingga 3 kartu × 14.000 karakter) | Diukur di butir 14–15; batas biaya D-39 berlaku |
| M3-11-F | Rendah | Mutan `guardFinal` setara fungsional (lapis cadangan) | Diterima |

## 10. Asumsi
D-39, D-40. **ASUMSI baru:** 14.000 karakter/kartu, maks 3 kartu relevan, relevansi dari 6 giliran terakhir; set kata kunci promo/nama sheet (ADR-0023 §2).

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; semua nomor/URL uji karangan (`contoh.invalid`; G3 per baris di `tests/`); guard nomor operasional dan secret scan dijalankan pada verifikasi penuh dan CI.

## 12. Prasyarat berikutnya
Audit butir 10 + 11 (bersama, lihat M3-11-A). Butir 12 (eskalasi terstruktur, routing, notifikasi, pesan pengantar) bertumpuk di branch ini.

## Perbaikan setelah audit independen PR #35 (`docs/gates/audit-pr34-36-2026-12-02.md`)
| ID | Perbaikan | Bukti |
|---|---|---|
| P-1 (tinggi) | Aturan `identitas_diri` pada teks model (AI/bot/asisten virtual; klaim manusia/bukan bot), tidak diperbaiki — langsung eskalasi `tanya_identitas`; komentar `config.ts` diperbaiki | 16 kalimat terblokir + 5 kalimat sah (topik AI pada materi) lolos; tidak berlaku untuk teks susunan kode |
| P-2 (tinggi) | Aturan `klaim_eskalasi` ("kami teruskan ke tim", "akan dihubungi", "sudah saya catat", `/escalate`) | 10 kalimat terblokir; pengantar D-30 tetap sah |
| P-3 (sedang) | Aturan `janji_komersial` (cicilan/angsuran/termin/bunga, jaminan lulus, tekanan jual) — ASUMSI kata luas, diukur di butir 14 | 11 kalimat terblokir + 3 sah lolos |
| P-7 (rendah) | **Belum dibuat** — dicatat di ADR-0023 | — |
**Uji mutasi tambahan: 12 dari 12 tertangkap** (tiap aturan dibuang; masuk FIXABLE; berlaku pada teks susunan kode; awalan "di-"; "bukan bot"; "saya manusia"; `/escalate`; "sudah dicatat"). Tes pipeline: 6 kalimat baru ditahan dengan tepat 1 panggilan model (tanpa perbaikan).

## Verifikasi penuh
`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium bash scripts/verify-all.sh` pada commit sebelum baseline ini: **10 dari 11 LULUS, 0 gagal, 1 tidak dapat dijalankan** (`gitleaks` seluruh riwayat: alat tidak ada di sandbox; **bukan bukti lulus**, dijalankan di CI). **Vitest 1058 lulus / 0 gagal / 0 dilewati**; E2E 13 lulus (+7 placeholder resmi). Baseline: `@tahap-1` 186/3 · `@tahap-2` 258/4 · `@tahap-3` 101/3 · `@tahap-4` **513**/3.

**Verifikasi penuh setelah perbaikan audit:** `verify-all` 10 dari 11 LULUS, 0 gagal, 1 tidak dapat dijalankan (gitleaks, alat tidak ada di sandbox; bukan bukti lulus). **Vitest 1065 lulus / 0 gagal / 0 dilewati**, E2E 13 lulus (+7 placeholder resmi). Baseline `@tahap-4` 513 → **520**; tag lain tidak berubah.
