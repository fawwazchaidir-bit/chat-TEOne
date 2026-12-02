# Laporan — Tahap 4 butir 13: simulator AI terisolasi

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti = **Terbukti simulasi** (PostgreSQL 16 nyata, provider AI tiruan, mock Graph, data sintetis). **Tidak ada panggilan nyata ke provider AI maupun Meta; tidak ada data pelanggan asli; staging dan production tidak diubah.**

## 1. Ringkasan hasil
Simulator AI (prompt Tahap 4 §14): pengguna berizin memilih agent dan versinya (**terbit** atau **draft**), mengetik pesan pelanggan contoh (beberapa giliran), lalu melihat apa yang *akan* diputuskan aplikasi — **jawab** (teks, tautan pendaftaran dari kode, brief) atau **eskalasi** (alasan, tim tujuan, pesan pengantar, pratinjau ringkasan, rencana notifikasi) — beserta sumber (kartu/knowledge + versi), agent + versi + waktu, model/token/biaya, dan penanda **SIMULASI**. Tombol "Ulangi kasus yang sama" tersedia.

Kunci rancangan (ADR-0026): **satu mesin keputusan, dua pemanggil**. Keputusan jawaban dipisah dari pipeline ke `automation/ai-decide.ts` (`decideReply`); pipeline nyata (purpose `jawab`) dan simulator (purpose `simulasi`) memanggil kode yang sama, sehingga simulasi tidak dapat menyimpang diam-diam dari perilaku nyata. Isolasi: simulator hanya menulis `ai_runs` (lewat `runCompletion`, biaya tetap terhitung) dan satu baris audit tanpa isi chat.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-butir-13-simulator`, **bertumpuk di atas D-42** (`tahap-4-d42-notifikasi-eskalasi`, [PR #38](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/38)) → butir 12 ([#36](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/36)) → butir 11 ([#35](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/35)) → butir 10 ([#34](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/34)). Merge **berurutan** oleh pemilik; tidak ada merge ke `main` oleh developer. Commit awal `5a782e2` (akhir PR #38) → akhir: lihat PR. Tag: **tidak ada** (bukan gate).

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Simulasi jawab (teks, tautan dari jadwal terbuka oleh kode, sumber, versi, model/token/biaya) | **Terbukti simulasi** |
| Simulasi eskalasi: alasan, pemicu teknis, tim tujuan, pengantar, ringkasan pratinjau, rencana notifikasi (tidak dijalankan) | **Terbukti simulasi** |
| Versi draft vs terbit; agent nonaktif tetap dapat disimulasikan | **Terbukti simulasi** |
| Isolasi: 0 perubahan pada semua tabel selain `ai_runs`/`audit_log`; 0 panggilan Graph | **Terbukti simulasi** (sidik jari seluruh skema + analisis statis) |
| Paritas dengan pipeline nyata (teks terkirim, alasan/tim/pengantar eskalasi identik untuk masukan setara) | **Terbukti simulasi** |
| Izin `ai.simulator` (cakupan semua channel), flag `ai_agents`, validasi masukan, API `apiFull` | **Terbukti simulasi** (API) |
| UI `/simulator` (pita SIMULASI, peringatan data asli, ulangi kasus, menu bila berizin) | **Dibuat, belum diuji E2E**; konten dijaga tes statis |
| Jawaban/biaya/latensi dengan model nyata | **Belum dapat diuji** (butir 15) |
| Set uji batch (harness) | **Belum dibuat** (butir 14) |

## 4. Hasil pengujian
Tes baru `@tahap-4`: **+33** (20 integrasi `tahap4-simulator.test.ts`, 13 statis `tahap4-simulator-units.test.ts`); baseline Vitest 576 → **609**; Playwright tetap 3. Hasil `verify-all`: lihat bagian 8 (**11 langkah · 0 gagal · 1 tidak dapat dijalankan** — gitleaks tidak terpasang di sandbox; BUKAN bukti lulus, dijalankan di CI). **Nyata:** tidak ada.

Bukti isolasi (generik, bukan daftar tabel): `fingerprint()` menghitung md5 seluruh baris **semua** tabel base di schema `public` (lebih dari 30 tabel) sebelum/sesudah 9 skenario (jawab, tautan, eskalasi model untuk `keluhan`/`lead_b2b`/`minta_manusia`, pelanggaran identitas, harga salah, keluaran bukan JSON, galat timeout) plus versi draft; hanya `ai_runs` (purpose `simulasi`) dan `audit_log` boleh berubah. Percakapan nyata (AI Aktif, versi, job `ai_reply` menunggu) diperiksa utuh; Graph 0 panggilan. Anggaran terlampaui: satu-satunya tulisan tambahan = `ai_budget_trips` milik penjaga biaya bersama (diuji eksplisit; bukan efek simulator).

**Uji mutasi manual: 18 mutan** (skrip di sesi; file dikembalikan otomatis) — 16 tertangkap pada putaran pertama; **2 lolos** dan ditutup dengan tes tambahan, lalu tertangkap:
- **M8** (lewati pemeriksaan batas biaya terbuka sebelum memanggil model): lolos karena penjaga di dalam `runCompletion` juga menolak ⇒ hasil identik. Dibedakan oleh asersi baru: pemeriksaan awal ⇒ **0 baris `ai_runs`**, `runId` kosong, audit `model:false`.
- **M9** (rencana notifikasi mengabaikan jumlah penerima aktif): hanya kasus "ada penerima" yang diuji. Ditambah kasus "terkonfigurasi tetapi tim tanpa penerima aktif" ⇒ `wouldSend:false` + peringatan.
Yang tertangkap langsung: simulator mengubah status chat (M1) atau menulis DB (M18, statis + dinamis), purpose salah (M2), izin dilepas/dilonggarkan ke satu channel (M3, M4), audit memuat isi chat atau ringkasan model (M5, M12), agent nonaktif ditolak (M6), target versi diabaikan di layanan/loader (M7, M13), pengantar tampil walau tidak terrute (M10), alasan eskalasi salah (M11), `ai.simulator` tidak tersedia (M14), flag tidak diperiksa (M15), giliran terakhir dari agent diterima (M16), sumber tidak dilaporkan (M17).

**Temuan saat pengerjaan (diperbaiki sebelum PR):** (1) `escalationReasonFor` dan `targetTeamId` hidup di `ai-reply.ts`/`escalation.ts` ⇒ dipindah ke `escalation-route.ts` (fungsi murni bersama; tes statis menjamin definisi tunggal); (2) halaman/route di `src/app` tidak boleh mengimpor barrel `automation` (pembatas impor butir 12) ⇒ simulator dijadikan modul `ai-simulator` yang hanya mengimpor berkas murni automation; (3) regresi sementara: ringkasan model sempat masuk metadata audit saat refactor — tertangkap tes P-4 yang sudah ada dan diperbaiki sebelum commit.

## 5. CCP / kontrak yang disentuh
§6 #1 (izin diperiksa di server; default menolak; penolakan per pengguna mengalahkan peran), §8 (batasan dijalankan aplikasi; data minimum ke provider; biaya dicatat), §9 (audit tanpa isi chat), §3.5 (tanpa data pelanggan asli — UI memperingatkan), §10.2 (tidak ada tes dihapus/dilemahkan). Kontrak #4/#5/#6/#7 tidak relevan untuk simulator karena tidak ada status AI, pengiriman, atau otomatisasi yang disentuh (dibuktikan oleh sidik jari + tes statis).

## 6. Regresi
Tidak ada tes dihapus/di-skip/dilemahkan. Perubahan pada tes yang ada: (a) `tahap4-provider-callers.test.ts` (checkpoint sebelumnya): daftar pemanggil resmi `ai-reply.ts` → `ai-decide.ts` (entri yang sama fungsinya; jumlah panggilan model tetap dijaga: 1 jawaban + 1 perbaikan gaya); (b) `tahap4-struktur-units.test.ts`: `ai.simulator` kini `available: true` (ADR-0026; pola yang sama dengan `agent.*` pada butir 6); (c) `tahap4-ai-output-units.test.ts`: literal `AgentRuntime` mendapat bidang `versionStatus`. Pipeline jawab (121 tes terkait) lulus sebelum dan sesudah refactor.

## 7. Perubahan database
**Tidak ada migrasi.** Tanpa tabel/kolom baru. Satu jenis audit baru: `ai_simulator.run`.

## 8. Environment
Development saja. **Staging dan production tidak diubah.** Tanpa variabel/dependensi baru. Simulator memakai agent/kartu/jadwal/knowledge **nyata** lingkungan tempat ia berjalan (di production tidak ada data CONTOH). Hasil verifikasi: **`verify-all` 11 langkah · 0 gagal · 1 tidak dapat dijalankan (gitleaks tidak terpasang di sandbox; BUKAN bukti lulus); Vitest @tahap-4 = 609 (baseline 576 → 609), E2E Playwright lulus (3 @tahap-4), drill backup/restore lulus**.

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| S13-A | Sedang | Pesan yang diketik pengguna dikirim ke provider AI (setelah penyamaran data) dan biayanya tercatat; pengguna dapat salah menempel data pelanggan asli. Mitigasi: peringatan di UI + penyamaran otomatis; tidak ada pembatasan teknis atas isi | Dicatat — keputusan pemilik bila ingin pembatasan lebih ketat (mis. kuota harian) |
| S13-B | Rendah | Simulator tidak mereproduksi pemeriksaan status percakapan (jendela layanan, AI Aktif, batas balasan, penerima uji): hasil = "apa yang dijawab bila lolos pemeriksaan pengiriman" | Dicatat (ADR-0026) |
| S13-C | Rendah | Kill switch tidak berlaku pada simulator (bukan otomatisasi/pengiriman); hanya penjaga biaya yang membatasi | Dicatat — dapat dikonfirmasi auditor |
| S13-D | Rendah | Halaman `/simulator` belum diuji E2E (browser); hanya API + tes statis | Belum diuji — kandidat butir 15/E2E |
| S13-E | Rendah | Kuota/ pembatas laju khusus simulator **Belum dibuat** (hanya batas giliran/karakter dan penjaga biaya) | Dicatat |

## 10. Asumsi
D-09/D-29 (penjaga biaya), D-40 (pemanggil provider hanya lewat mesin keputusan bersama), D-42 (rencana notifikasi dihitung dari konfigurasi org). Tidak ada keputusan bisnis baru.

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Guard nomor operasional (G1–G5) lulus dalam `verify-all`; tes baru memakai nomor karangan ber-penanda per baris `allow-g3` hanya di `tests/`. Tidak ada koneksi/webhook/konfigurasi Admisi (…196319), Hotline (…246319), atau Halo AI yang disentuh; simulator tidak memanggil Meta sama sekali (Graph 0 panggilan, dibuktikan tes).

## 12. Prasyarat tahap berikutnya
- Audit independen PR ini (dan rantai #34–#38). Merge berurutan oleh pemilik.
- Butir 14 (harness set uji; via API di staging, kunci staging; lembar uji buta; kunci jawaban di luar repo D-33) dan butir 15 (uji nyata AI di staging: G4, G5, G8, CCP 3.3) — membutuhkan template Meta `eskalasi_tim` yang disetujui dan channel pengirim non-operasional (D-42).
- Keputusan pemilik atas S13-A (kuota/pembatasan simulator) bila diperlukan.
