# Laporan — Tahap 4 Opsi B, Minggu 3 butir 12: eskalasi terstruktur

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti = **Terbukti simulasi** (PostgreSQL 16 nyata, MockProvider, mock Graph, data sintetis). **Tidak ada panggilan nyata ke OpenRouter/Meta; tidak ada data pelanggan asli.**

## 1. Ringkasan hasil
Eskalasi kini **tindakan aplikasi**: keputusan model (atau penahanan sistem) → dalam satu transaksi: AI Off berversi + routing ke tim tujuan per alasan + ringkasan format Agent Spec + audit (tanpa isi chat) → **hanya setelah tercatat berhasil**, pesan pengantar per alasan (D-30) dengan pemeriksaan ulang. Eskalasi gagal (tim tidak ada/nonaktif) ⇒ 0 pesan + peringatan; admin lebih dulu ⇒ 0 pesan; pemicu ganda ⇒ ≤ 1 pesan. Pelanggan diam 24 jam ⇒ TIDAK_ADA_RESPON (P3) tanpa pesan (D-31). Desain: ADR-0024.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-butir-12-eskalasi-terstruktur`, **bertumpuk di atas butir 11** ([PR #35](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/35)) yang bertumpuk di butir 10 ([PR #34](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/34)). Merge berurutan #34 → #35 → PR ini. Tag diusulkan: tidak ada.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Eskalasi atomik (AI Off berversi, routing, ringkasan, audit) + pemicu ganda ≤ 1 | **Terbukti simulasi** |
| Routing per alasan (tim khusus, fallback tim bawaan) + akses tim hanya untuk percakapan itu | **Terbukti simulasi** |
| Ringkasan format Agent Spec (15 kolom; status/pemicu/tag/prioritas oleh kode; nilai dibersihkan) | **Terbukti simulasi** (unit + integrasi) |
| Pesan pengantar per alasan (D-30) + pesan buatan pemilik per alasan + pemeriksaan ulang (admin, kill switch ×2, jendela, penerima uji) | **Terbukti simulasi** |
| Eskalasi gagal ⇒ 0 pesan + audit + banner Super Admin (hilang sendiri setelah admin membalas) | **Terbukti simulasi** |
| TIDAK_ADA_RESPON 24 jam (D-31), tanpa pesan, idempoten | **Terbukti simulasi** |
| Kartu "Eskalasi AI" di detail percakapan (akses mengikuti hak lihat percakapan) | **Terbukti simulasi** (API); tampilan UI **dibuat, belum diuji E2E** |
| Notifikasi push/email/WhatsApp internal ke anggota tim | **Belum dibuat** (notifikasi = percakapan masuk tim + kartu + banner) |
| Pengeditan teks pengantar lewat UI agent | **Belum tersedia** (hanya konfigurasi/API) |
| Ketepatan alasan/isi ringkasan oleh model nyata; pengantar ke WhatsApp nyata | **Belum dapat diuji** (butir 14–15) |

## 4. Hasil pengujian
Tes baru `@tahap-4`: **+29** (baseline Vitest 513 → **542**; Playwright tetap 3): 11 unit eskalasi + 5 migrasi 0015 + 1 pembatas impor + 12 integrasi (pipeline, routing, gagal, admin lebih dulu, pemicu ganda, pemeriksaan ulang pengantar, kill switch sebelum Meta, D-31, detail inbox). **Uji mutasi manual: 27 mutan** — 23 tertangkap langsung; E1/E2/E3 (cek status AI, cek versi AI, cek job ganda) **setara fungsional satu per satu** (saling menutupi) dan **tertangkap bila dihapus bersamaan** (E27); 1 mutan lolos pada putaran pertama (kill switch sebelum Meta untuk pengantar) ⇒ ditambah seam uji `beforeSend` + tes ⇒ tertangkap.
**Nyata:** tidak ada.

## 5. CCP Tahap 4 yang disentuh
AGENTS.md §6 #4 (status AI berversi; eskalasi atomik), #6 (pemeriksaan ulang sebelum pengantar otomatis), #7 (kill switch sebelum dan tepat sebelum kirim), #1 (akses tim hanya untuk percakapan itu); §8 (jika ragu/gagal: jangan kirim, eskalasi ke admin); §9 (audit tanpa isi chat).

## 6. Regresi
Tidak ada tes dihapus/di-skip/dilemahkan. Penyesuaian karena premis berubah (ADR-0024): ± 19 pernyataan "0 pesan setelah penahanan" pada tes butir 10/11 menjadi "0 jawaban" (pengantar dikecualikan lewat daftar teks bawaan; pengantar diuji tersendiri); satu pembacaan `eskalasi` pada unit parser memakai `toMatchObject` karena bidang `data` bertambah (diuji eksplisit pada tes baru); daftar jurnal migrasi +0015.

## 7. Perubahan database
Migrasi **0015** (maju saja, expand-only): tabel `ai_escalations` (CHECK jenis/alasan/status pengantar; kind diam tanpa pesan; eskalasi gagal tanpa pesan; indeks unik per job dan per pesan pemicu) + penjaga TE032 (tidak dihapus; identitas/ringkasan tetap; status pengantar hanya maju). Diuji pada DB kosong dan snapshot 0000–0014 + data contoh (data lama utuh, idempoten).

## 8. Environment
Development saja. **Staging dan production tidak diubah.** Tanpa variabel/dependensi baru. Flag `ai_answers` tetap default mati (penyapu D-31 dan pengantar ikut di balik flag itu).

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M3-12-A | Sedang | Setiap penahanan kini mengirim satu pengantar: gangguan provider model ⇒ tiap pesan pelanggan baru memicu eskalasi + pengantar (disengaja; kill switch/`ai_answers` mati menghentikan) | Diterima — pantau di staging |
| M3-12-B | Sedang | "Notifikasi" hanya percakapan masuk tim + kartu + banner; tidak ada push/email/WA | Belum dibuat — keputusan pemilik bila dibutuhkan sebelum go-live |
| M3-12-C | Sedang | Teks pengantar bawaan adalah ASUMSI (D-30); tidak ada UI untuk mengubahnya | Terbuka — pemilik meninjau teks; UI = pekerjaan lanjutan |
| M3-12-D | Rendah | Pengantar dapat tidak terkirim (jendela 24 jam, penerima non-daftar uji, kill switch) — eskalasi tetap tercatat dan kartu menampilkan alasan | Diterima |
| M3-12-E | Rendah | Penyapu D-31 berjalan dari pemeliharaan worker (≈ per menit, maks 50 baris/siklus) | Diterima |
| M3-12-F | Rendah | Seam uji `beforeSend` pada `sendIntro` (hanya dipakai tes) | Diterima |
| M3-12-G | **Tinggi** (ditemukan dan diperbaiki sebelum PR) | Verifikasi penuh pertama GAGAL (E2E G3): `layout.tsx` mengimpor barrel `@/modules/automation` untuk banner ⇒ subscriber pesan pelanggan terdaftar pada salinan registri bundel layout, bukan jalur webhook (penjaga global mencegah pendaftaran ulang) ⇒ **AI/simulasi diam-diam berhenti** pada build produksi. Tes Vitest tidak menangkapnya (satu proses/satu salinan modul) — hanya E2E | **Diperbaiki:** fungsi banner dipindah ke `ai-agents/escalation-alerts.ts`; tes statis baru melarang impor `@/modules/automation` dari `src/app` dan `src/components` (terbukti menangkap pelanggaran). Catatan audit: pola "daftar saat dimuat + penjaga global" rapuh terhadap bundling — pertimbangkan pendaftaran eksplisit di titik awal worker/webhook |

## 10. Asumsi
D-10, D-15, D-20, D-29 (20/jam, ASUMSI), D-30 (teks bawaan, ASUMSI), D-31 (diputuskan). **ASUMSI baru:** pemetaan penahanan sistem → alasan (galat/validasi → `default`, jadwal/brief tidak layak → `waitlist`); batas 50 baris per sapuan; nilai ringkasan dibatasi 200 karakter.

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; semua nomor/URL uji karangan (G3 per baris di `tests/`); guard nomor operasional dan secret scan dijalankan pada verifikasi penuh dan CI.

## 12. Prasyarat berikutnya
Audit butir 10 + 11 + 12 (berurutan). Butir 13 (simulator terisolasi), 14 (harness set uji), 15 (uji nyata staging), 16 (laporan Tahap 4 + audit Gate 4). Pemilik: tinjau teks pengantar D-30, putuskan kebutuhan notifikasi push/email, template brief TOT (M3-11-B), isi Metode pada jadwal (J8-15).

## Perbaikan setelah audit independen PR #36 (`docs/gates/audit-pr34-36-2026-12-02.md`)
| ID | Perbaikan | Bukti |
|---|---|---|
| P-4 (sedang) | `ringkasan` model dihapus dari metadata `automation.job_held` dan `conversation.ai_escalated`; hanya ada di `ai_escalations.summary`. Tes lama yang MENGHARUSKAN ringkasan di audit diubah | Tes memakai ringkasan berisi nama/organisasi dan memeriksa SELURUH audit percakapan + job; **tes gagal bila bug dikembalikan** (diuji) |
| P-8 (rendah) | Tag LEAD_* dan prioritas diizinkan untuk `haccp_akhir` | Tes unit; gagal bila dikembalikan (diuji) |
| (dari audit #35) | Pelanggaran identitas → eskalasi `tanya_identitas`; janji komersial → `komersial` | Tes integrasi pengantar sesuai alasan |
| P-6 (rendah) | Pendaftaran subscriber eksplisit di titik awal worker/webhook — **Belum dibuat** (dicatat; tes pembatas impor menjadi penjaga sementara) | — |
| M3-12-B | **Diputuskan pemilik (D-42):** notifikasi WA/push ke tim wajib sebelum go-live, minimal `lead_b2b` dan `keluhan` → dikerjakan di PR terpisah bertumpuk di PR ini (ADR-0025) | PR berikutnya |

## Verifikasi penuh
`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium bash scripts/verify-all.sh`: **10 dari 11 LULUS, 0 gagal, 1 tidak dapat dijalankan** (`gitleaks` seluruh riwayat: alat tidak ada di sandbox; **bukan bukti lulus**, dijalankan di CI). **Vitest 1087 lulus / 0 gagal / 0 dilewati**; E2E 13 lulus (+7 placeholder resmi). Baseline: `@tahap-1` 186/3 · `@tahap-2` 258/4 · `@tahap-3` 101/3 · `@tahap-4` **542**/3.
**Riwayat:** putaran pertama gagal 4 langkah (guard G3: nomor karangan tanpa penanda per baris di tes baru; 2 tes penjaga turunannya; E2E G3: temuan M3-12-G). Ketiganya diperbaiki dan seluruh verifikasi diulang dari awal.

**Verifikasi penuh setelah perbaikan audit (gabungan dengan perbaikan #35):** `verify-all` 10 dari 11 LULUS, 0 gagal, 1 tidak dapat dijalankan (gitleaks, alat tidak ada di sandbox; bukan bukti lulus). **Vitest 1095 lulus / 0 gagal / 0 dilewati**, E2E 13 lulus (+7 placeholder resmi). Baseline `@tahap-4` 542 → **550**; tag lain tidak berubah.
