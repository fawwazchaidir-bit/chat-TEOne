# Laporan — Tahap 4 Opsi B, Minggu 2 butir 9: minimisasi data sebelum ke model

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti berstatus **Terbukti simulasi** (PostgreSQL 16 nyata, data **sintetis**; tanpa jaringan, tanpa kunci, tanpa panggilan nyata ke OpenRouter). **Tidak ada data pelanggan asli** di kode, tes, atau log.

## 1. Ringkasan hasil
Semua permintaan ke model kini melewati `minimizeRequest` di dalam `runCompletion` (tidak ada jalur untuk melewatinya): telepon, email, alamat, dan nomor identitas disamarkan pada pesan non-sistem; hanya 10 pesan non-sistem terakhir yang dikirim (`AI_MAX_CONTEXT_TURNS`); hitungan (bukan isi) dicatat di `ai_runs.redactions`. Keputusan desain: ADR-0020.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-minimisasi-data`, **bertumpuk di atas branch PR #24 (butir 8, `tahap-4-penjaga-biaya`)** — merge #24 lebih dulu (permintaan pemilik: butir 8 dulu, lalu butir 9). Tag diusulkan: **tidak ada**.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Penyamaran telepon (berbagai format, `wa.me`), email (termasuk `(at)`/`[titik]`), alamat (berlabel, jalan, RT/RW, kelurahan, kode pos), nomor identitas/rekening | **Terbukti simulasi** (unit, data sintetis) |
| Dibiarkan: harga, tanggal, angka pendek, nama kota, kata "jalan" biasa | **Terbukti simulasi** |
| Dipasang di `runCompletion` (tak dapat dilewati); provider hanya menerima teks tersamar; `system` utuh; riwayat dipangkas ke N terakhir | **Terbukti simulasi** (integrasi + provider penangkap) |
| `ai_runs.redactions` (hitungan, tanpa isi) + `prompt_chars` = yang benar-benar dikirim + kebal ubah (TE030) | **Terbukti simulasi** |
| Penyamaran **nama orang**, angka dieja kata, alamat tanpa penanda | **Belum dibuat / di luar lingkup butir ini** (ADR-0020 §7; butuh persetujuan pemilik untuk nama) |
| Efektivitas pada percakapan WhatsApp **nyata** (tingkat lolos/terlewat) | **Belum dapat diuji** — dilarang memakai data asli (AGENTS.md §3.5); dinilai lewat set uji sintetis/UAT |
| Pembaruan Kebijakan Privasi bagian 3–4 sebelum AI aktif (D-09 §4) | **Belum dibuat** — tindakan pemilik, prasyarat sebelum AI menjawab pelanggan |

## 4. Hasil pengujian
**Tes baru `@tahap-4`:** 46 unit (`tahap4-privacy-units`) + 4 integrasi (`tahap4-minimisasi`) + 4 migrasi (`tahap4-minimisasi-migration`) + 7 pembatasan pemanggil provider (`tahap4-provider-callers`) = **61**; baseline `@tahap-4` 308 (setelah butir 8) → **369** Vitest, Playwright tetap **3** (tidak ada UI baru). **Tes baru `@tahap-1`:** 4 (pengecualian G3 sempit di `guards.test.ts`); baseline `@tahap-1` 182 → **186**.
**Uji mutasi manual: 8 dari 8 mutan tertangkap:** runner tidak memanggil minimisasi · email tidak disamarkan · penjaga harga dihapus · pemangkasan giliran dimatikan · `system` ikut disamarkan · ambang digit 9→12 · `prompt_chars` dari masukan mentah · `redactions` tidak dicatat. (Mutan penjaga harga **lolos pada percobaan pertama** karena kasus uji kurang; ditambah tiga kasus `Rp 1500000000`/`Rp. 12500000000`/`USD 1234567890` lalu tertangkap.)
**Verifikasi penuh:** lihat bagian 12 (diisi setelah `scripts/verify-all.sh` selesai).
**Nyata:** tidak ada.

**Pembatasan pemanggil provider (permintaan pemilik):** 5 dari 5 mutan tertangkap — pemanggil baru di `src/app`, skrip simulator baru, kirim input mentah ke provider, `.complete(` di luar `runner.ts`, minimisasi dibuang dari runner.
**Pengecualian guard G3 (disetujui pemilik: opsi 1, per baris):** 18 baris tes bernomor karangan diberi `guard-operational:allow-g3`; guard menyatakan lulus (511 berkas). Pengecualian hanya G3, per baris, hanya di `tests/`; G2/G4/G5 tak terbebas (diuji).

### Perbaikan setelah audit independen PR #25 (`docs/gates/audit-pr23-28-2026-12-01.md`)
| ID | Perbaikan | Bukti |
|---|---|---|
| F-1 (sedang) | Pembatas pemanggil: kunci/host penyedia hanya di `env.ts` + `provider/openrouter.ts`; tanpa `process.env[...]`, tanpa `import()`/`require()` terhitung, tanpa `import * as`/`export *` dari barrel `ai-agents`; uji diri | 5 tes baru; **7 dari 7 mutan jalan pintas tertangkap** (namespace + akses terhitung, fetch langsung, kunci langsung, host dirakit, impor dinamis, env terhitung, re-export berantai) |
| F-3 (sedang) | Pola dibatasi + pemotongan 4.096 karakter sebelum penyamaran + `pesanDipotong` | Masukan adversarial 200.000 karakter (13 pola) < 250 ms; 4.096 karakter < 100 ms |
| F-2 (sedang) | NFKC + angka Arab-Indic/Persia, pemisah `/ _` + emoji, email berspasi dan `at … dot`, `jl` huruf kecil | 15+ kasus uji baru |
| F-3b (rendah) | "Desa Wisata", "Kecamatan", "Perum Perhutani", beberapa tahun tidak lagi disamarkan | 6 kasus uji + 2 pembanding (kartu 4 kelompok, alamat jalan lengkap tetap tersamar) |
| F-5 (rendah, butir 8) | Tidak diubah: menunggu hasil `ai:probe` | — |
**Uji mutasi tambahan: 11 dari 11 mutan penyamaran tertangkap** (tanpa pemotongan, tanpa NFKC, tanpa digit Arab-Indic, pemisah `/ _` dihapus, emoji dihapus, spasi di sekitar `@` dihapus, email kata dimatikan, `jl` huruf kecil dimatikan, filter tahun dimatikan, perumahan tanpa syarat, `pesanDipotong` tidak dihitung).
**Batas jujur yang tetap:** penyamaran = heuristik; keluaran model/riwayat panjang harus dijaga pipeline butir 10 (jangan menggabungkan riwayat menjadi satu pesan).

## 5. CCP Tahap 4 yang disentuh
AGENTS.md §8 (data minimum ke provider; catat penggunaan) — **sebagian**: mekanisme dan pencatatan ada; efektivitas pada data nyata belum terukur. CCP 4.6 (batas biaya) tidak disentuh (butir 8).

## 6. Regresi
Tidak ada tes dihapus/di-skip/dilemahkan. Penyesuaian: daftar jurnal migrasi pada `tahap2-migration-retention` +0013. Tes lama `tahap4-ai-runs` (`prompt_chars`) tetap lulus tanpa perubahan.

## 7. Perubahan database
Migrasi **0013** (maju saja, expand-only): `ALTER TABLE ai_runs ADD COLUMN redactions jsonb NOT NULL DEFAULT '{}'` + penggantian fungsi penjaga `te_ai_run_guard` (menambah `redactions` ke kolom yang tak boleh berubah). Diuji pada DB kosong dan snapshot 0000–0011 (baris lama → `{}`; 0 kehilangan data; idempoten).

## 8. Environment
Development saja. **Staging dan production tidak diubah.** Variabel baru opsional: `AI_MAX_CONTEXT_TURNS` (bawaan 10). Tanpa dependensi baru. Flag `ai_agents` tetap default mati.

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M2-9-A | **Tinggi** (risiko) | Penyamaran adalah **heuristik**; nama orang tidak disamarkan dan angka dieja kata lolos. Jangan diklaim "data pribadi tidak terkirim" — klaim yang benar: "pola umum telepon/email/alamat/identitas disamarkan" | Dicatat — ADR-0020; ukur dengan set uji (Minggu 3–4) |
| M2-9-B | Sedang | Kebijakan Privasi bagian 3–4 belum diperbarui (data dikirim ke OpenRouter/penyedia model) | Terbuka — **pemilik**, sebelum AI aktif |
| M2-9-C | Rendah | Penyamaran berlebih pada pola ambigu (mis. nomor pesanan ≥ 9 digit; "Jalan Anda …" di awal frasa) | Diterima (lebih aman); model diminta eskalasi bila butuh data tersamar |
| M2-9-D | Rendah | Peran `system` tidak disamarkan; aman hanya jika pipeline menaruh data pelanggan di peran `user` | Mengikat pipeline Minggu 3 (butir 10) |

## 10. Asumsi
**ASUMSI baru:** N = 10 pesan terakhir (D-09 §4 tanpa angka); format "nomor identitas" = ≥ 9 digit selain telepon; penanda `[NOMOR_TELEPON]` dst.

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; tidak ada nomor operasional; data uji sintetis (domain `.test`, nomor/alamat karangan); guard nomor operasional dan secret scan dijalankan di verifikasi penuh dan di CI.

## 12. Prasyarat berikutnya
**Gerbang pemanggil provider:** tidak ada simulator/alur jawab/alat set uji yang boleh memanggil provider sebelum butir 8 dan 9 di-merge dan **diaudit** (ditegakkan `tahap4-provider-callers.test.ts`). Merge PR #24 (butir 8) lebih dulu; PR ini akan di-retarget ke `main` setelah itu. Pemilik: perbarui Kebijakan Privasi bagian 3–4 sebelum AI aktif; putuskan apakah nama pelanggan perlu diganti sapaan umum (D-09 §4 "bila disetujui").

### Verifikasi penuh
`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium bash scripts/verify-all.sh` pada commit `9c3efbe` (sebelum commit dokumen ini): **10 dari 11 langkah LULUS, 0 gagal, 1 tidak dapat dijalankan.**
- LULUS: lint · typecheck · guard nomor operasional (termasuk pengecualian G3 per baris) · secret scan lokal · npm audit produksi · build · **Vitest 914 lulus / 0 gagal / 0 dilewati** · **E2E Playwright 13 lulus** (7 placeholder resmi "BELUM TERSEDIA") · penjaga akhir dengan E2E · drill backup-restore.
- **TIDAK DAPAT DIJALANKAN (bukan bukti lulus):** `gitleaks` seluruh riwayat — alatnya tidak ada di sandbox ini; dijalankan di CI.
- Baseline (Vitest / E2E): `@tahap-1` **186**/3 · `@tahap-2` 258/4 · `@tahap-3` 101/3 · `@tahap-4` **369**/3.
- Sebelum digabung dengan butir 8: dua putaran gagal karena guard G3 (nomor karangan di tes) dan tes batas modul provider — diperbaiki (lihat bagian 4 dan ADR-0020 §8–9).
- Setelah digabung dengan butir 8: mutasi runner diulang (kirim input mentah, minimisasi dibuang, `redactions` tidak dicatat, `redactions` tidak ditulis reservasi) — 4 dari 4 tertangkap.

### Verifikasi penuh setelah perbaikan audit (commit `29222cb`)
`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium bash scripts/verify-all.sh`: **10 dari 11 LULUS, 0 gagal, 1 tidak dapat dijalankan** (`gitleaks`, alat tidak ada di sandbox; bukan bukti lulus). **Vitest 946 lulus / 0 gagal / 0 dilewati**; E2E 13 lulus (+7 placeholder resmi). Baseline `@tahap-4` naik 369 → **401** (+32 tes: F-1 5, F-2/F-3b/F-3 di unit penyamaran); `@tahap-1` 186, `@tahap-2` 258, `@tahap-3` 101 tidak berubah.

### Tindak lanjut audit ulang F-1b/F-1c/F-1d (ADR-0021; PR terpisah setelah #29)
Audit ulang menemukan `getOpenRouterConfig()` (memuat `apiKey`) diekspor dari barrel publik sehingga `fetch` langsung ke penyedia lolos dari pembatas pemanggil (F-1b), serta kunci dapat dijangkau lewat `getEnv()` (F-1c/F-1d). **Perbaikan:** kunci dikeluarkan dari skema `getEnv()` dan hanya dibaca di `provider/openrouter.ts`; getter konfigurasi tidak diekspor, diganti `getProviderInfo()` tanpa rahasia; tes statis + perilaku + uji diri ditambah (7 tes; baseline `@tahap-4` 401 → 408). Mutasi: 7 dari 7 mutan F-1b/c/d tertangkap (getter + fetch, `.apiKey` langsung, `getEnv()[…]`, `Object.entries(getEnv())`, kunci dikembalikan ke skema, barrel mengekspor getter lagi, kunci tidak dibaca di adapter). Belum diaudit ulang secara independen.

**Verifikasi penuh F-1b/c/d** (`PW_CHROMIUM_PATH=… bash scripts/verify-all.sh` pada `a6c68d3`): 10 dari 11 LULUS, 0 gagal, 1 tidak dapat dijalankan (`gitleaks`, alat tidak ada di sandbox; bukan bukti lulus). **Vitest 953 lulus / 0 gagal / 0 dilewati**, E2E 13 lulus (+7 placeholder resmi). Baseline `@tahap-4` 401 → **408**; tag lain tidak berubah.
