# Laporan — Tahap 4 Opsi B, Minggu 2 butir 8: penjaga biaya AI + batas balasan AI (D-29) + notifikasi Super Admin

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti berstatus **Terbukti simulasi** (PostgreSQL 16 nyata; provider = tiruan lokal; mock Graph). **Tidak ada panggilan nyata ke OpenRouter, tidak ada kunci, tidak ada WhatsApp nyata.** Flag `ai_agents` tetap default mati.

## 1. Ringkasan hasil
Penjaga biaya menegakkan batas bulanan **sebelum** provider dipanggil (reservasi atomik, gagal-tertutup). Bila tercapai — atau penyedia menolak karena kredit habis — AI berhenti di semua channel (kill switch `ai_reply` dinyalakan sistem), percakapan berjalan dieskalasi, Super Admin diberi tahu (banner + panel Pengaturan + audit), dan **tidak ada yang menyalakannya kembali selain manusia**. Batas balasan AI per percakapan (D-29) kini pengaturan organisasi (Super Admin, teraudit; nilai awal 20/jam) dan benar-benar diperiksa di titik komit pengiriman. Desain: ADR-0019. **Sesuai keputusan pemilik 30 Nov:** batas gabungan USD 20 dijaga di OpenRouter; **tidak ada pembagian jatah** per lingkungan.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-penjaga-biaya` (dari `main` `93002aa`). Tag diusulkan: **tidak ada**. PR butir 9 dibuat **setelah** PR ini (permintaan pemilik: butir 8 dulu), memakai migrasi 0013.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Batas bulanan ditegakkan sebelum provider dipanggil; diblokir ⇒ provider tidak dipanggil, baris `gagal`/`anggaran` | **Terbukti simulasi** |
| Reservasi atomik (10 panggilan paralel, batas untuk 6 ⇒ provider dipanggil tepat 6×) | **Terbukti simulasi** |
| Biaya tak diketahui / `berjalan` / gagal yang mungkin ditagih dihitung konservatif; `mock`, bulan lalu, lingkungan lain tidak dihitung | **Terbukti simulasi** |
| Penolakan kredit penyedia (402) = batas tercapai | **Terbukti simulasi** (kode galat 402 dari penyedia **nyata** belum terverifikasi — M2-7-A) |
| Henti total: kill switch `ai_reply` oleh sistem (tidak menimpa yang sudah menyala), eskalasi percakapan berjalan, job menunggu dibatalkan, audit | **Terbukti simulasi** |
| Notifikasi Super Admin: catatan `ai_budget_trips`, banner di semua halaman, panel + tombol "sudah dilihat"/"selesaikan" di Pengaturan, audit | **Dibuat, belum diuji di UI** — API + DB terbukti simulasi; **tampilan banner/panel belum diuji E2E/manual di peramban** |
| Tidak menyala kembali sendiri: catatan terbuka memblokir semua panggilan (juga bulan baru); hanya Super Admin yang menyelesaikan (catatan wajib, sekali); menyelesaikan tidak melepas kill switch | **Terbukti simulasi** |
| Catatan kebal ubah di DB (TE031) | **Terbukti simulasi** |
| D-29: pengaturan organisasi (nilai awal 20, 1–1000, Super Admin, teraudit); penghitung; dipasang di titik komit job simulasi (AI Off + eskalasi `batas_balasan_ai`) | **Terbukti simulasi** |
| D-29 pada pipeline jawab AI sungguhan | **Belum dibuat** (pipeline = butir 10; titik komit yang sama sudah memakainya) |
| Saldo/penggunaan nyata dari OpenRouter, akurasi `cost` penyedia, perilaku 402 nyata | **Belum dapat diuji** — memerlukan `npm run ai:probe` oleh operator |

## 4. Hasil pengujian
**Tes baru `@tahap-4`:** 13 unit (`tahap4-budget-units`) + 17 integrasi (`tahap4-budget`) + 4 migrasi (`tahap4-budget-migration`) = **34**; baseline `@tahap-4` 274 → **308** Vitest; Playwright tetap **3** (tidak ada E2E baru untuk banner/panel — lihat §9 M2-8-C).
**Uji mutasi manual: 20 dari 20 mutan tertangkap** (M7 "kill switch menimpa alasan pertama" **lolos pada percobaan pertama**; ditambah tes "kill switch yang sudah dinyalakan manusia tidak ditimpa", lalu tertangkap): batas tidak ditegakkan · tanpa cadangan panggilan ini · tanpa kunci advisory · provider tetap dipanggil saat diblokir · kill switch tidak dinyalakan · percakapan tidak dieskalasi · kill switch menimpa alasan · catatan terbuka tidak memblokir · mock dihitung · biaya tak diketahui dihitung nol · lingkungan lain dihitung · resolve tanpa cek Super Admin · D-29 `>` bukan `>=` · D-29 tidak dipasang · 402 tidak memicu · eskalasi abaikan jendela · bulan lalu dihitung · D-29 menghitung balasan gagal · D-29 abaikan jendela 1 jam · trip tidak diaudit.
**Verifikasi penuh:** lihat bagian 12.
**Nyata:** tidak ada.

## 5. CCP Tahap 4 yang disentuh
CCP 4.6 (batas biaya): ditegakkan sebelum panggilan, gagal-tertutup, tidak menyala sendiri — **terbukti simulasi**; belum terhadap penyedia nyata.

## 6. Regresi
Tidak ada tes dihapus/di-skip/dilemahkan. Penyesuaian: (1) daftar jurnal migrasi `tahap2-migration-retention` +0012; (2) `tests/helpers/db.ts` ikut mengosongkan `ai_budget_trips` dan mengembalikan `ai_reply_limit_per_hour` ke 20; (3) tes `tahap4-ai-runs` (loop status galat): setelah kasus 402 dilakukan `truncate ai_budget_trips`, karena 402 kini **sengaja** membuka catatan batas yang memblokir panggilan berikutnya (perilaku itu diuji di `tahap4-budget`); (4) tes batas modul folder provider mengizinkan **satu** impor baru `../budget-trip`; (5) tes batas modul `ai-agents` mengizinkan impor `conversations-messages` dan `kill-switch` **hanya untuk `budget-trip.ts`** (dikunci tes: hanya `setAiState`, `evaluateWindow`, `engageKillSwitchBySystem`); (6) tes kill switch Tahap 3 (`TINGKAT FITUR, GLOBAL, dan CHAT`) kini menghitung audit hanya sejak awal tesnya (audit_log append-only dan tidak di-reset; tes penjaga biaya juga menyalakan `feature:ai_reply`) — asersinya sama.

## 7. Perubahan database
Migrasi **0012** (maju saja, expand-only): tabel `ai_budget_trips` (+indeks unik parsial: satu catatan terbuka per lingkungan, 4 CHECK), kolom `org_settings.ai_reply_limit_per_hour` (bawaan 20) + CHECK 1–1000, fungsi + trigger `te_ai_budget_trip_guard` (TE031). `db/grants.sql`: `REVOKE DELETE, TRUNCATE ON ai_budget_trips FROM teone_app`. Diuji pada DB kosong dan snapshot 0000–0011 (0 kehilangan data; baris `org_settings` lama → 20; idempoten).

## 8. Environment
Development saja. **Staging dan production tidak diubah.** Variabel baru opsional: `AI_MONTHLY_BUDGET_USD` (bawaan 20), `AI_UNKNOWN_RUN_COST_USD` (bawaan 0,05). Tanpa dependensi baru.

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M2-8-A | Sedang | Pemakaian dapat melewati batas sebesar selisih biaya nyata vs perkiraan pada beberapa panggilan terakhir (biaya baru diketahui setelah panggilan). Batas keras = kredit akun OpenRouter | Diterima; dicatat di ADR-0019 §3 |
| M2-8-B | Sedang | Penghentian per lingkungan: bila production menghabiskan kredit, staging baru berhenti saat OpenRouter menolak (402); sebaliknya juga. Konsekuensi keputusan "dijaga di OpenRouter, tanpa pembagian jatah" | Diterima pemilik (30 Nov) |
| M2-8-C | Sedang | Banner (layout) dan panel (Pengaturan organisasi) **belum diuji** E2E/di peramban; hanya API, DB, dan tipe/lint/build | Terbuka — perlu uji manual pemilik/QA atau E2E tambahan |
| M2-8-D | Rendah | "Percakapan berjalan" = AI Aktif + jendela layanan terbuka (ASUMSI) | **Perlu konfirmasi pemilik** |
| M2-8-E | Rendah | Perkiraan 0,05/panggilan dan batas 20 adalah ASUMSI konfigurasi (env) | Dapat diubah tanpa kode |
| M2-8-F | Rendah | Setelah eskalasi massal admin harus mengaktifkan AI per percakapan secara manual (tidak ada tombol massal) | Dicatat |
| M2-8-G | Rendah | Skenario tambahan: kegagalan transaksi `tripBudget` meninggalkan panggilan tetap diblokir (fail-closed) dan dicoba lagi pada panggilan berikutnya; tidak diuji dengan injeksi kegagalan | Dicatat |

## 10. Asumsi
D-09 (diputuskan) + keputusan 30 Nov (batas gabungan dijaga OpenRouter, tanpa pembagian). **ASUMSI (D-29):** nilai awal 20/jam. **ASUMSI baru:** perkiraan 0,05 USD per panggilan belum diketahui/berjalan; definisi "percakapan berjalan"; kategori gagal yang dianggap mungkin ditagih (`timeout`, `jaringan`, `respons_tidak_valid`, `tanpa_isi`); periode = bulan kalender zona waktu bisnis.

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; mock Graph lokal; tidak ada nomor operasional di kode/tes; guard nomor operasional dan secret scan dijalankan di verifikasi penuh dan di CI.

## 12. Prasyarat berikutnya
Pemilik: konfirmasi definisi "percakapan berjalan" (M2-8-D). Merge PR ini sebelum PR butir 9 (migrasi butir 9 menjadi 0013; pembatasan pemanggil provider dan penyamaran data menyusul di PR itu). **Gerbang:** tidak ada simulator/alur jawab/alat set uji yang boleh memanggil provider sebelum kedua PR di-merge **dan diaudit**. Butir 10 memakai `runCompletion` + titik komit job.

### Verifikasi penuh
`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium bash scripts/verify-all.sh` pada commit `bd5784e` (sebelum commit dokumen ini): **10 dari 11 langkah LULUS, 0 gagal, 1 tidak dapat dijalankan.**
- LULUS: lint · typecheck · guard nomor operasional · secret scan lokal · npm audit produksi (0 kerentanan) · build · **Vitest 849 lulus / 0 gagal / 0 dilewati** · **E2E Playwright 13 lulus** (7 placeholder resmi "BELUM TERSEDIA", bukan bukti) · penjaga akhir dengan E2E · drill backup-restore.
- **TIDAK DAPAT DIJALANKAN (bukan bukti lulus):** `gitleaks` seluruh riwayat — alatnya tidak ada di sandbox ini; dijalankan di CI.
- Percobaan pertama E2E gagal dijalankan karena jalur Chromium bawaan Playwright tidak ada di sandbox ini; diulang dengan `PW_CHROMIUM_PATH`. Dua putaran lebih awal gagal karena tes saya sendiri (batas modul `ai-agents` dan hitungan audit global pada tes kill switch Tahap 3) — diperbaiki, lihat bagian 6.
- Baseline (Vitest / E2E): `@tahap-1` 182/3 · `@tahap-2` 258/4 · `@tahap-3` 101/3 · `@tahap-4` **308**/3 — semua ≥ baseline.
- **Belum diuji:** tampilan banner Super Admin dan panel Pengaturan di peramban (tidak ada E2E untuknya; M2-8-C).
