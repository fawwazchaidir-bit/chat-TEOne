# Laporan — Tahap 4 Opsi B, Minggu 1 butir 2: JADWAL AKTIF per batch + status efektif (G4-A01, J8-05)

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti berstatus **Terbukti simulasi** (database uji PostgreSQL 16 nyata; tidak ada Meta, tidak ada AI, tidak ada jaringan). **Tidak ada uji nyata.**

## 1. Ringkasan hasil
Tabel `program_batches` (migrasi **0009**, aditif) dengan 18 kolom template pemilik, fungsi `statusEfektif`/`bolehDitawarkan`/`ketersediaanJadwal`, penguraian sel tanpa menebak (`[ISI]`/kosong/"-" → NULL; cut-off hanya `YYYY-MM-DD HH:mm WIB`), validasi link (https spesifik, bukan halaman utama), dan pembacaan `listOfferableBatches`. Penjaga di database (TE020–TE022). **Belum ada route, UI, impor, atau pemakaian oleh jalur AI**: penulisan data ada pada butir 3.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-program-batches` (dari `main` `1d63982`). Commit: lihat deskripsi PR. Tag diusulkan: **tidak ada**.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Tabel `program_batches` + penjaga TE020–TE022 + CHECK (URL, status, metadata terbit) | **Terbukti simulasi** (PostgreSQL nyata, database kosong dan snapshot 0000–0008) |
| `statusEfektif`, `bolehDitawarkan`, `ketersediaanJadwal`, `kodeSama` (kasus batas: tepat 23:59 WIB, H-1, hari H, Tutup/Penuh, `[ISI]`/kosong/"-") | **Terbukti simulasi** (unit; termasuk 5 zona TZ proses) |
| `listOfferableBatches` melalui peran aplikasi (hak, SQL injection pada KODE) | **Terbukti simulasi** |
| Impor CSV/`.md`, UI, API, penerbitan, audit, pemetaan kartu ↔ KODE | **Belum dibuat** (butir 3) |
| Pemakaian oleh jalur AI / penjaga keluaran C01/C02 | **Belum dibuat** (Minggu 3) |
| Media flyer | **Belum dibuat** (hanya referensi teks) |
| Uji dengan data jadwal nyata pemilik (J0-08) | **Belum dapat diuji** (data belum diterima) |

## 4. Hasil pengujian
**Simulasi:** `npx vitest run` pada pohon ini: lihat angka di deskripsi PR (dari `tag-report`). Berkas baru: `tahap4-batches-units` (24), `tahap4-batches` (13), `tahap4-batches-migration` (4) = **41 `@tahap-4` baru**. **Uji mutasi manual pada fungsi inti (14 mutan, semua tertangkap; satu mutan lolos pada percobaan pertama dan menambah asersi dua arah pada `kodeSama`):** pembanding cut-off `>`→`>=` · status Penuh tidak menutup · abaikan status terbit · abaikan `allowSample` · `kodeSama` memakai awalan · zona WITA diterima sebagai WIB · halaman utama diterima sebagai link · SESUAI PERMINTAAN jadi waitlist · `[ISI]` tidak dikenali · offset WIB salah (UTC+8) · proyeksi model membawa catatan internal · cut-off kosong dianggap terbuka · status tak dikenal dianggap buka · kredensial dalam URL diterima. Mutasi pada **SQL migrasi** (CHECK/pemicu) tidak dilakukan; penjaga database dibuktikan lewat tes yang menembak pelanggaran dan memeriksa kode galat.
**Verifikasi penuh lokal:** `bash scripts/verify-all.sh` **11/11 LULUS** (lint, typecheck, guard nomor operasional, secret scan, gitleaks riwayat, npm audit, build, Vitest 592 lulus/0 gagal/0 dilewati, E2E 10 lulus + 7 placeholder resmi, penjaga baseline, drill backup & restore nyata). Dijalankan pada dasar `1d63982` dengan perubahan butir ini yang belum di-commit (isi sama dengan commit `439eab6`). **CI GitHub** run #175 pada `439eab6`: 4/4 job sukses.
**Nyata:** tidak ada. **Belum dapat diuji:** data nyata pemilik; perilaku di staging.

## 5. CCP Tahap 4 yang disentuh
CCP 4.2 ("validasi jadwal & tautan oleh kode") — **sebagian**: dasar penghitungan status dan validasi tautan sudah ada dan teruji; penegakan sebelum kirim (penjaga keluaran) belum dibuat. CCP lain: tidak disentuh.

## 6. Regresi
Vitest total 551 → **592** sebelum penyesuaian (551 + 41); `@tahap-1..3` tidak berubah. Tidak ada tes dihapus/di-skip/dilemahkan. Penyesuaian atas **ADR-0014 §6**: tiga tes statis dilonggarkan **hanya untuk `program-cards`**; daftar jurnal pada `tahap2-migration-retention` bertambah satu entri dan hitungan mengikuti jurnal.

## 7. Perubahan database
Migrasi **0009** (maju saja, expand-only): 1 tabel, 2 indeks, 1 fungsi, 2 pemicu. Diuji pada database kosong **dan** snapshot data 0000–0008 (0 kehilangan data; diulang = idempoten). Bentrok penomoran dengan branch Tahap 5 (0009–0010): lihat ADR-0014.

## 8. Environment
Development saja. **Staging dan production tidak diubah** (tidak ada deploy). Flag `ai_agents` tidak diubah (tidak ada permukaan baru).

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M1-2-A | Sedang | **Paparan kunci uji buta:** pencarian developer (`git grep`) menampilkan ±11 baris `docs/tahap-4/set-uji-ai-chelsea.csv` (baris kunci KP-002, PD-003, SE-001, HR-001, J-001…J-008). Tidak dipakai untuk desain, kode, atau tes di PR ini (kasus batas diambil dari perintah §2 butir 2). Kontaminasi harness (G4-A05) perlu dinilai auditor | **Terbuka** — auditor menilai dampak |
| M1-2-B | Rendah | Cut-off "23.59" ditafsirkan tutup pada 23:59:00 (strik); lihat ADR-0014 | **Tertutup** — diputuskan pemilik 29 Nov 2026 ("oke setuju"; dicatat pada D-27) |
| M1-2-C | Rendah | Alat sesi mengubah urutan `\uXXXX` yang diketik menjadi karakter tak terlihat di berkas sumber; terdeteksi ESLint, diganti tabel rentang kode karakter; pemindaian karakter tersembunyi pada 12 berkas = 0 | Diperbaiki |

## 10. Asumsi
D-25, D-27 (Diputuskan; D-27 diperbarui 29 Nov dengan penafsiran cut-off strik). ASUMSI tersisa: `publish_status` per baris dan sel sebagai teks (ADR-0014).

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; data uji sintetis ("CONTOH", `contoh.invalid`); guard nomor operasional dan secret scan dijalankan lokal dan di CI (hasil di PR).

## 12. Prasyarat berikutnya
Audit independen butir ini (selesai: layak merge setelah sinkron `main`, lihat `docs/gates/audit-pr13-dan-g3-t01-2026-11-29.md`); butir 3 (UI/impor) menambah penulisan data, pemetaan kartu ↔ KODE, dan izin.
