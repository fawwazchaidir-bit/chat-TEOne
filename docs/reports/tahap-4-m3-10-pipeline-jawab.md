# Laporan — Tahap 4 Opsi B, Minggu 3 butir 10: pipeline jawaban AI

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti berstatus **Terbukti simulasi** (PostgreSQL 16 nyata, **MockProvider**, mock Graph API, data **sintetis**). **Tidak ada panggilan nyata ke OpenRouter maupun Meta; tidak ada data pelanggan asli.**

## 1. Ringkasan hasil
Pesan pelanggan pada percakapan "AI Aktif" kini dapat menghasilkan job `ai_reply` (di balik flag `ai_answers`, **bawaan mati**). Job mengumpulkan konteks hanya dari sumber yang diizinkan agent, memanggil model lewat `runCompletion` (penjaga biaya + penyamaran data butir 8–9), membaca keluaran terstruktur, memvalidasinya, lalu mengirim lewat titik komit dan `executeSend` yang sama dengan Tahap 3. Sepuluh pemeriksaan dievaluasi sebelum model **dan diulang di titik komit**. Pemrosesan berurutan per percakapan. Keputusan desain: ADR-0022.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-butir-10-pipeline-jawab` (dari `main`, setelah PR #31) · PR ke `main`, **tidak di-merge oleh pengembang**. Tag diusulkan: **tidak ada**.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Job `ai_reply`, sepuluh pemeriksaan sebelum model dan di titik komit, kill switch empat tingkat + `preSend` | **Terbukti simulasi** |
| Berurutan per percakapan; pesan baru menggantikan job lama; dua job serentak ⇒ ≤ 1 jawaban | **Terbukti simulasi** (integrasi, DB nyata) |
| Konteks hanya dari sumber terizin; proyeksi jadwal tanpa tautan/harga/DP | **Terbukti simulasi** |
| Sapaan D-38 (instruksi tanya nama+kota, bawaan "Bapak/Ibu"; nama profil WhatsApp/nomor tidak dikirim) | **Terbukti simulasi** pada isi instruksi dan data yang dikirim; **kepatuhan model sungguhan: belum dapat diuji** (butir 14–15) |
| Tautan pendaftaran disisipkan kode dari baris jadwal layak; URL buatan model ditolak | **Terbukti simulasi** |
| Validator keluaran (garis dasar deny-by-default) | **Dibuat, terbukti simulasi** — **sempit**; penjaga lengkap = butir 11 |
| AI menyebut harga/jadwal bernominal | **Belum tersedia** (diblokir sengaja sampai butir 11) |
| Eskalasi: AI Off `eskalasi` + audit alasan/ringkasan | **Terbukti simulasi**; routing tim, notifikasi, pesan pengantar ke pelanggan = **Belum dibuat (butir 12)** |
| Perilaku dengan OpenRouter/model nyata, WhatsApp nyata | **Belum dapat diuji** (butir 15, staging) |

## 4. Hasil pengujian
Tes baru `@tahap-4`: **+66** (baseline Vitest 408 → **474**; Playwright tetap 3, tidak ada UI baru): integrasi pipeline 31 · migrasi 0014 4 · unit validator/parser 28 · pembatas pemanggil provider + 3 tes urutan · penyesuaian struktur flag.
**Uji mutasi manual: 24 mutan.** Putaran pertama 21 tertangkap; 3 lolos (M4 versi agent tidak diperiksa ulang di titik komit, M7 kelayakan pesan tidak diperiksa ulang, M20 tautan ikut ke proyeksi model) → ditambah tes (publikasi ulang agent saat model menjawab; batas aktivasi bergeser; pesan menjadi history; proyeksi tanpa tautan/harga/DP) dan proyeksi diperketat (investasi/DP ikut dibuang) → **24 dari 24 tertangkap**.
**Nyata:** tidak ada.

## 5. CCP Tahap 4 yang disentuh
AGENTS.md §6 #4 (status AI atomik; batas aktivasi dicatat), #6 (periksa ulang sebelum kirim otomatis), #7 (kill switch diperiksa sebelum model, di titik komit, dan sebelum kirim); §8 (filter sumber sebelum model, tautan dari Kartu Program aktif, tanpa retry buta, jika ragu/gagal tidak kirim). **Sebagian**: penjaga keluaran penuh (butir 11) dan eskalasi terstruktur (butir 12) belum ada.

## 6. Regresi
Tidak ada tes dihapus/di-skip/dilemahkan. Penyesuaian: daftar jurnal migrasi di `tahap2-migration-retention` +0014; daftar flag tahap 4 di `tahap4-struktur-units` (= `ai_agents`, `ai_answers`); `tahap4-provider-callers` menambah `ai-reply.ts` sebagai pemanggil resmi (tes lain di berkas itu tidak dilonggarkan).

## 7. Perubahan database
Migrasi **0014** (maju saja): kendala `automation_jobs_kind` diperluas dari `('ai_sim')` ke `('ai_sim','ai_reply')` (DROP + ADD CONSTRAINT). Diuji pada DB kosong dan snapshot 0000–0013 (baris lama utuh; idempoten).

## 8. Environment
Development saja. **Staging dan production tidak diubah.** Variabel baru opsional `AI_REPLY_DELAY_MS` (bawaan 0). Flag `ai_answers` default **mati**. Tanpa dependensi baru.

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M3-10-A | **Sedang** | Job dijalankan inline oleh subscriber outbox; panggilan model lambat menahan dispatch event lain pada proses yang sama (dibatasi `AI_TIMEOUT_MS`) | Dicatat (ADR-0022); ukur pada staging, pertimbangkan pekerja terpisah |
| M3-10-B | Sedang | Validator sempit ⇒ AI **tidak dapat** menyebut harga/nominal sama sekali sampai butir 11; jawaban sah yang memuat angka bertitik akan tereskalasi | Disengaja; selesai di butir 11 |
| M3-10-C | Sedang | Eskalasi hanya mematikan AI + audit; admin belum dinotifikasi/di-route dan pelanggan belum diberi pesan pengantar ⇒ percakapan bisa menunggu tanpa balasan | Butir 12; **jangan aktifkan `ai_answers` di lingkungan dengan pelanggan nyata sebelum butir 12** |
| M3-10-D | Rendah | Kepatuhan model pada format JSON dan aturan sapaan hanya diuji dengan mock; model nyata dapat sering menghasilkan `tidak_valid` (⇒ eskalasi) | Diukur di butir 14–15 |
| M3-10-E | Rendah | Nama model yang dilayani vs diminta dapat berbeda (`claude-haiku-5-5` vs `claude-haiku-5.5`); `ai_runs` mencatat nama yang diminta | Cek di harness butir 14 |

## 10. Asumsi
D-29 (batas balasan 20/jam; **ASUMSI**), D-37 (percakapan berjalan), D-38 (sapaan), D-41 (opsi A). **ASUMSI baru:** `AI_REPLY_DELAY_MS` = 0; kata kunci pencarian ≤ 8 kata disambung `or`; aturan validator pada ADR-0022 §7.

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; semua nomor dan alamat uji karangan (guard G3 per baris, hanya `tests/`); guard nomor operasional dan secret scan dijalankan pada verifikasi penuh dan CI.

## 12. Prasyarat berikutnya
Audit independen butir 10 sebelum merge butir 11/12 (yang bertumpuk di branch ini). Butir 11 (penjaga keluaran) → butir 12 (eskalasi terstruktur, routing, notifikasi, pesan pengantar) → butir 13–16. Pemilik: PR #32/#33 (bukti `ai:probe`) masih terbuka.

## Verifikasi penuh
`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium bash scripts/verify-all.sh` pada commit `4230383`: **10 dari 11 LULUS, 0 gagal, 1 tidak dapat dijalankan** (`gitleaks` seluruh riwayat: alat tidak ada di sandbox; **bukan bukti lulus**, dijalankan di CI).
- LULUS: lint · typecheck · guard nomor operasional · secret scan lokal · npm audit produksi · build · **Vitest 1019 lulus / 0 gagal / 0 dilewati** · **E2E Playwright 13 lulus** (+7 placeholder resmi "BELUM TERSEDIA") · penjaga akhir · drill backup-restore.
- Baseline (Vitest / E2E): `@tahap-1` 186/3 · `@tahap-2` 258/4 · `@tahap-3` 101/3 · `@tahap-4` **474**/3.
