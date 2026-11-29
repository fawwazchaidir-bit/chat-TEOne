# Laporan — Tahap 4 Opsi B, Minggu 2 butir 5: Knowledge (teks/TXT/PDF teks/DOCX; status; akses dua arah; FTS)

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti berstatus **Terbukti simulasi** (PostgreSQL 16 nyata, Chromium nyata, berkas sintetis; tanpa Meta, tanpa AI, tanpa jaringan). **Tidak ada uji nyata dan tidak ada dokumen nyata pemilik yang diuji.**

## 1. Ringkasan hasil
Modul `knowledge`: sumber (shared / khusus agent) → versi (draft → terbit → diganti) → 6 status; ekstraksi teks langsung, TXT, DOCX (pembaca ZIP sendiri, batas keras zip-bomb), dan PDF berbasis teks (`unpdf`); pencarian PostgreSQL FTS bahasa Indonesia dengan **akses dua arah ditegakkan di SQL**; API, halaman `/knowledge`, menu, izin `knowledge.manage`/`knowledge.publish` (global), audit tanpa isi dokumen. **AI belum membaca knowledge** (Minggu 3). Keputusan teknis: `docs/adr/0016-…`; panduan: `docs/tahap-4/panduan-knowledge.md`.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-knowledge`, **bertumpuk di atas `tahap-4-ui-kartu-jadwal` (#15)** (impor J0-08 menulis tabel yang sama; menu dan izin berbagi berkas). Tag diusulkan: **tidak ada**.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Teks langsung, TXT, DOCX, PDF berbasis teks → teks bersih; kategori penolakan (rusak, terenkripsi, tanpa teks/scan, terlalu besar/panjang, batas halaman) | **Terbukti simulasi** |
| Pertahanan zip-bomb DOCX (batas keras hasil dekompresi, ukuran dideklarasikan berbohong) | **Terbukti simulasi** (1 berkas sintetis 9 MB → 4 KB) |
| Normalisasi karakter tersembunyi (lebar-nol, arah teks, tag Unicode, kontrol); `w:vanish`/`w:delText` tidak dibaca | **Terbukti simulasi** |
| Status 6 keadaan; versi draft → terbit; sumber aktif tetap melayani versi terbit saat draft baru disiapkan; hasil proses usang dibuang; proses macet → gagal/`terhenti` | **Terbukti simulasi** |
| Akses dua arah + FTS (`searchForAgent`): matriks 7 sumber × 2 agent, hanya versi terbit, agent nonaktif/tanpa versi terbit, CONTOH di production, kueri jahat, batas jumlah/potongan | **Terbukti simulasi** |
| API, UI `/knowledge` (E2E: teks → terbit; TXT; PDF rusak → "Gagal diproses"; arsip), izin global, flag `ai_agents`, audit tanpa isi | **Terbukti simulasi** |
| Ekstraksi PDF terhadap PDF nyata/kompleks (font tertanam, kolom, tabel), PDF berbahaya, beban/waktu | **Belum dapat diuji** |
| Kualitas pencarian pada pertanyaan nyata (sinonim, dokumen panjang) | **Belum dapat diuji** (set uji D-21, Minggu 4) |
| Pemakaian oleh agent/AI; sisi AGENT dari akses dua arah (versi agent memilih sumber) | **Belum dibuat** (butir 6 / Minggu 3) |
| OCR; penyimpanan berkas asli; pemindaian PII/rahasia; ekstraksi header/footer/komentar DOCX; notifikasi tinjau ulang | **Belum dibuat** / **Di luar lingkup** (ADR-0016) |
| Uji dengan dokumen nyata pemilik (Informasi Bisnis dll.) | **Belum dapat diuji** (hanya impor J0-08 ke draft; belum ditinjau di UI) |

## 4. Hasil pengujian
**Verifikasi penuh lokal:** `bash scripts/verify-all.sh` **11/11 LULUS** pada commit `b2cba32` (lint, typecheck, guard nomor operasional, secret scan, gitleaks riwayat, npm audit produksi **0 kerentanan**, build, Vitest **709 lulus / 0 gagal / 0 dilewati**, E2E 12 lulus + 7 placeholder resmi, penjaga baseline, drill backup & restore). Run pertama sempat gagal 2 langkah karena urutan baris pada **asersi E2E saya** (collation DB), bukan perilaku; diperbaiki (`collate "C"`) dan diulang 11/11.
**Tes baru `@tahap-4`:** 22 unit (`tahap4-knowledge-units`) + 28 integrasi (`tahap4-knowledge`) + 1 E2E (`g4-knowledge.spec.ts`). Baseline `@tahap-4`: vitest 118 → **168**, playwright 1 → **2**; `@tahap-1..3` tidak berubah (182/3 · 258/4 · 101/3).
**Uji mutasi manual: 28 mutan, semua tertangkap pada percobaan pertama:** sisi-sumber akses dilepas · kepemilikan khusus-agent dilepas · versi draft dilayani · versi agent draft dihitung · sumber diarsipkan dilayani · agent nonaktif dilayani · CONTOH ikut di production · terbit hanya butuh izin manage · draft gagal dapat diterbitkan · token hasil usang diabaikan · pembanding proses macet dibalik · akses per agent untuk khusus-agent · CONTOH terbit di production · judul kembar · draft tidak dipakai ulang · sumber aktif jatuh ke "diproses" · TXT non-UTF-8 diterima · karakter tersembunyi tidak dibuang · batas dekompresi dilepas · `w:vanish` terbaca · entri terenkripsi dibaca · batas halaman PDF dilepas · PDF terenkripsi jadi galat internal · daftar hanya untuk manage · base64 tidak ketat · batas jumlah hasil dilepas · potongan konteks tidak dibatasi · ZIP64 diterima. (Satu tes, batas jumlah hasil, ditambahkan karena asersi awal tidak membedakannya.) Mutasi pada SQL pencarian dilakukan lewat teks SQL di `service.ts`.
**Nyata:** tidak ada. **Catatan keterbatasan uji:** pembangkit PDF/DOCX/ZIP adalah buatan sendiri (`tests/helpers/office.ts`); keberhasilan pada berkas dari Word/Acrobat/LibreOffice **belum dibuktikan**.

## 5. CCP Tahap 4 yang disentuh
CCP 4.1 ("akses knowledge difilter sebelum model") — **sebagian**: penyaringan di SQL terbukti, tetapi belum ada perakit konteks yang memakainya. Penjaga fakta harga/jadwal/link (4.2) tidak disentuh.

## 6. Regresi
Vitest total sebelum 659 (perhitungan: 709 − 50 tes baru) → **709**; tidak ada tes dihapus/di-skip/dilemahkan. Penyesuaian sempit (ADR-0016 §8): larangan modul `knowledge` pada `architecture.test.ts` dan `tahap4-struktur-units.test.ts` dilepas **hanya untuk `knowledge`**; `knowledge.manage/publish` kini diharapkan `available: true`; E2E Kartu & Jadwal: menu Knowledge kini tautan nyata.

## 7. Perubahan database
**Tidak ada migrasi.** Memakai tabel migrasi 0007–0008 apa adanya. Satu-satunya tambahan data: nilai kategori galat pada kolom `error_category` (teks bebas, kategori saja).

## 8. Environment
Development saja. **Staging dan production tidak diubah.** Flag `ai_agents` tetap default mati. **Dependensi baru:** `unpdf` 2.2.3 (MIT) — `npm audit --omit=dev`: 0 kerentanan.

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M2-5-A | Sedang | pdf.js tidak dapat dibatalkan paksa: batas waktu hanya mengabaikan hasil; PDF berbahaya dapat menghabiskan CPU sampai selesai. Mitigasi: batas 5 MB/100 halaman, pengunggah staf berizin. Perlu keputusan bila knowledge dibuka ke pengguna lebih luas (mis. worker terpisah) | **Terbuka** — auditor menilai |
| M2-5-B | Rendah | Berkas asli tidak disimpan; ganti isi = unggah ulang | Diterima (ADR-0016; retensi D-18) |
| M2-5-C | Rendah | FTS tidak menangkap sinonim ("biaya" ≠ "harga") dan kata turunan tertentu ("sertifikasi" ≠ "sertifikat"); dokumen panjang hanya 6.000 karakter pertama pada konteks | Dicatat; diukur oleh set uji D-21 |
| M2-5-D | Rendah | Alat sesi mengubah `\uXXXX` yang diketik menjadi karakter tak terlihat (NBSP) di berkas sumber; ditemukan dan diganti pembanding kode karakter; ada tes pemindai karakter tersembunyi pada berkas modul | Diperbaiki |

## 10. Asumsi
D-25 (knowledge bukan sumber harga/jadwal/link), D-34 (penerbit boleh sama dengan pengunggah). **ASUMSI baru (belum diputuskan pemilik):** batas ukuran 5 MB, 200.000 karakter, 100 halaman, 20 dtk PDF, 8 MB hasil dekompresi; mengubah akses agent memerlukan izin **terbit**; judul harus unik per cakupan (case-insensitive) di antara sumber tidak diarsipkan; sumber CONTOH diidentifikasi dari awalan judul "CONTOH" (seperti kartu) dan tidak dapat diterbitkan/ditemukan di production; sumber diarsipkan bersifat final.

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; data uji sintetis ("CONTOH"); guard nomor operasional dan secret scan lulus lokal (langkah 3–5 verify-all) dan dijalankan di CI (hasil di PR).

## 12. Prasyarat berikutnya
Audit independen butir ini; merge urutan: #13 → #15 → PR ini (basis dialihkan ke `main`). Butir 6 (Agent CRUD + versi + penempatan) menambahkan **sisi agent** akses dua arah (versi agent memilih sumber) dan daftar agent sesungguhnya; Minggu 3 menghubungkan `searchForAgent` ke pipeline jawab dengan penjaga keluaran.
