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
| Izin `ai.simulator` (**global**, ADR-0027), flag `ai_agents`, validasi masukan, API `apiFull` | **Terbukti simulasi** (API) |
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
| S13-E | Rendah | Kuota/ pembatas laju khusus simulator (= audit A-2) | **Ditangani di bagian 13** (jatah harian per pengguna + plafon bulanan simulator; Terbukti simulasi) |

## 10. Asumsi
D-09/D-29 (penjaga biaya), D-40 (pemanggil provider hanya lewat mesin keputusan bersama), D-42 (rencana notifikasi dihitung dari konfigurasi org). Tidak ada keputusan bisnis baru.

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Guard nomor operasional (G1–G5) lulus dalam `verify-all`; tes baru memakai nomor karangan ber-penanda per baris `allow-g3` hanya di `tests/`. Tidak ada koneksi/webhook/konfigurasi Admisi (…196319), Hotline (…246319), atau Halo AI yang disentuh; simulator tidak memanggil Meta sama sekali (Graph 0 panggilan, dibuktikan tes).

## 12. Prasyarat tahap berikutnya
- Audit independen PR ini (dan rantai #34–#38). Merge berurutan oleh pemilik.
- Butir 14 (harness set uji; via API di staging, kunci staging; lembar uji buta; kunci jawaban di luar repo D-33) dan butir 15 (uji nyata AI di staging: G4, G5, G8, CCP 3.3) — membutuhkan template Meta `eskalasi_tim` yang disetujui dan channel pengirim non-operasional (D-42).
- Keputusan pemilik atas S13-A (kuota/pembatasan simulator) bila diperlukan.

## 13. Tindak lanjut audit PR #39 (A-2 kuota simulator, A-3 izin global)
Sumber: `docs/gates/audit-pr39-2026-12-03.md` (commit `2a186e3`, branch `claude/sweet-turing-mp58sp`). Desain dan batas jujur: **ADR-0027**. Semua bukti = **Terbukti simulasi** (PostgreSQL 16 nyata, provider tiruan); **tidak ada panggilan nyata ke provider AI/Meta, tidak ada migrasi, tidak ada perubahan staging/production**.

| ID | Tindakan | Status |
|---|---|---|
| **A-2** | Dua pembatas sebelum model dipanggil: (1) jatah panggilan model per pengguna per hari (bawaan 40; `AI_SIMULATOR_DAILY_RUNS_PER_USER`), (2) plafon bulanan gabungan simulator = 25% anggaran bulanan (`AI_SIMULATOR_BUDGET_SHARE`). Terlampaui ⇒ 429 `SIMULATOR_QUOTA` + `Retry-After`, 0 baris `ai_runs`, 0 audit. Sisa jatah tampil di UI/GET/hasil. | **Terbukti simulasi** (7 tes integrasi + 8 tes unit/statis baru; UI **Dibuat, belum diuji E2E**) |
| **A-3** | `ai.simulator` dijadikan global (`channelScoped: false`); pemberian per channel ditolak saat disimpan (400 `SCOPE_NOT_SUPPORTED`); baris lama per channel tetap tidak memberi akses; editor izin tidak lagi memperluas baris lama menjadi "semua channel" saat disimpan ulang. | **Terbukti simulasi** |

**Pengujian.** `@tahap-4` Vitest **609 → 629** (+20: integrasi 20 → 27 pada `tahap4-simulator.test.ts`, +13 pada berkas baru `tahap4-simulator-quota-units.test.ts`); tag lain tidak berubah (186/258/101); Playwright 3. `verify-all`: **11 langkah · 0 gagal · 1 tidak dapat dijalankan** (gitleaks tidak terpasang di sandbox; BUKAN bukti lulus, dicakup CI). **Uji mutasi manual 14 mutan** (hapus pemeriksaan jatah, `>=`→`>`, hapus filter pengguna/purpose/lingkungan/hari, plafon selalu lolos, `readSpend` abaikan purpose, `createdBy` tidak diteruskan, izin kembali per channel, editor menampilkan baris lama, jatah tak terbatas, tanpa `Retry-After`) — **semua tertangkap** (M11 hanya tertangkap statis pada putaran pertama; ditambah baris lingkungan lain pada tes integrasi sehingga juga tertangkap dinamis).

**Perubahan pada tes yang ada (bukan pelemahan).** (a) `tahap4-struktur-units`: `ai.simulator` kini ditegaskan global (`channelScoped === false`; yang lain tetap `true`). (b) `tahap4-simulator-units`: asersi izin menjadi global; jumlah pintu masuk yang memanggil `gate` 2 → 3 (`getSimulatorQuota` baru). (c) `tahap4-simulator` (integrasi): tes "anggaran terlampaui" kini menghabiskan anggaran lewat lalu lintas pelanggan (purpose `jawab`) agar tetap menguji penjaga biaya **bersama** (plafon simulator kini diperiksa lebih dulu), dan menegaskan efek penjaga (catatan batas + kill switch `ai_reply`).

**Temuan saat pengerjaan.** (1) **Koreksi ADR-0026:** efek penjaga biaya bersama bukan hanya `ai_budget_trips` — `tripBudget` juga menyalakan kill switch `ai_reply` dan mengeskalasi percakapan AI Aktif. Sebelumnya tidak terlihat di tes karena anggaran uji (USD 0,0001) membuat pencatatan batas gagal diam-diam (dibulatkan 0,00); kini terlihat dan ditegaskan. (2) `GrantEditor` memaksa izin global menjadi "semua channel" saat menyimpan — bila ada baris lama per channel, menyimpan ulang peran akan **memperluas** akses; ditutup di sisi tampilan (tanpa migrasi data).

**Batas jujur (rinci di ADR-0027).** Pemeriksaan jatah tidak atomik terhadap permintaan bersamaan dari orang yang sama (kelebihan sesaat ≤ jumlah permintaan bersamaan); penjaga biaya bersama tetap batas keras. Plafon menjamin simulator ≤ 25% anggaran, **bukan** bahwa anggaran bersama tak pernah habis bila lalu lintas pelanggan sendiri yang menghabiskannya. Nilai bawaan (40/hari, 25%) adalah **ASUMSI** sampai ada pemakaian nyata (butir 15). **Tetap disarankan operasional:** beri `ai.simulator` ke 1–2 orang saja pada awalnya.

**Di luar lingkup / untuk pemilik.** (a) **A-1 (urutan merge ke `main`) adalah tindakan pemilik**: ubah base #39 ke `main`, atau buka PR `tahap-4-d42-notifikasi-eskalasi → main` lebih dulu; developer tidak merge. (b) Izin Tahap 4 lain (`agent.view`, `programcard.manage`, dst.) memiliki kelemahan "per channel tetapi operasi global" yang sama (ADR-0010) — tidak diubah, dicatat. (c) Variabel env baru bersifat opsional (bawaan aman); tidak perlu perubahan konfigurasi staging.
