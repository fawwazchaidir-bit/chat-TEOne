# Laporan — Tahap 4 Opsi B, Minggu 2 butir 6: AI Agents (CRUD, versi, penempatan per channel, tiga agent CONTOH)

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti berstatus **Terbukti simulasi** (PostgreSQL 16 nyata, Chromium nyata; tanpa Meta, tanpa AI, tanpa jaringan). **Tidak ada uji nyata. Agent belum menjawab pelanggan mana pun.**

## 1. Ringkasan hasil
Modul `ai-agents`: agent (nama = data) → versi (draft → terbit → diganti) dengan konfigurasi terstruktur `agent-v1`; pilihan sumber (sisi **agent** dari akses dua arah) dan, pada modul `program-cards`, sisi **kartu** yang sebelumnya belum punya API; penempatan atomik per channel; nonaktif/hapus terbatas; tiga agent CONTOH (non-production); halaman `/ai-agents`; izin `agent.view/manage/publish` (global) dan `agent.place` (per channel). Keputusan teknis: `docs/adr/0017-…`; panduan: `docs/tahap-4/panduan-agents.md`.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-agents`, **bertumpuk di atas `tahap-4-knowledge` (#18)** yang bertumpuk di atas #15 → #13. Tag diusulkan: **tidak ada**.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Buat/ganti nama/nonaktifkan/hapus agent; nama bukan konstanta kode; nama unik tanpa peduli huruf | **Terbukti simulasi** |
| Konfigurasi `agent-v1` (peran, identitas, bahasa, nada, sapaan, emoji, batas gaya, instruksi, eskalasi alasan → tim); versi lama/legacy terbaca tanpa melempar | **Terbukti simulasi** |
| Draft → terbit; draft baru menyalin pilihan sumber; versi terbit beku; riwayat versi; bentrok penyuntingan (`BENTROK_VERSI`, termasuk serentak) | **Terbukti simulasi** |
| Konfigurasi hasil impor J0-08 (teks Agent Spec) tidak dapat diterbitkan; teks mentah tidak terbawa ke form terstruktur | **Terbukti simulasi** |
| D-10: instruksi yang menyuruh menyangkal AI / mengaku manusia menahan penerbitan (pola Indonesia + Inggris; kalimat "jangan mengaku manusia" tidak ditandai) | **Terbukti simulasi** — hanya pemeriksaan teks **best-effort**; penegakan sebenarnya (penjaga keluaran + eskalasi `tanya_identitas`) **Belum dibuat** (Minggu 3) |
| Pilihan sumber sisi agent (hanya draft; knowledge khusus agent hanya milik agent itu; arsip ditolak); sisi kartu `PUT /program-cards/{id}/agents`; penanda "dapat dipakai" | **Terbukti simulasi** |
| Pemisahan knowledge ujung-ke-ujung lewat API dengan dua agent CONTOH ("Agent Uji Kedua") | **Terbukti simulasi** |
| Penempatan: satu aktif per channel, pergantian atomik (waktu sama, pelaku, lama/baru), serentak → tepat satu aktif, satu agent di banyak channel, riwayat, `agent.place` per channel | **Terbukti simulasi** |
| Penempatan tidak mengubah percakapan (AI Off tetap Off, tanpa aktivasi massal, tanpa pesan) | **Terbukti simulasi** (perbandingan seluruh kolom status AI sebelum/sesudah) |
| Channel operasional (Admisi/Hotline) ditolak untuk menempatkan **dan** mengakhiri; channel arsip/agent nonaktif/tanpa versi terbit ditolak | **Terbukti simulasi** |
| Tiga agent CONTOH (Chelsea — Admisi, Agent Hotline — contoh, Agent Uji Kedua), idempoten, tidak di production | **Terbukti simulasi** |
| UI `/ai-agents` + menu (E2E: buat → D-10 menahan → terbit → tempatkan → ganti → nonaktif ditolak) | **Terbukti simulasi** |
| Agent menjawab pelanggan; pipeline jawab; pesan pengantar eskalasi per alasan; penerapan batas gaya; adapter provider/model per agent | **Belum dibuat** (butir 7 dan Minggu 3) |
| Konversi otomatis Agent Spec → form; perbandingan antarversi; notifikasi tim | **Belum dibuat** / **Di luar lingkup** |
| Uji dengan agent/instruksi nyata pemilik | **Belum dapat diuji** |

## 4. Hasil pengujian
**Verifikasi penuh lokal:** `bash scripts/verify-all.sh` **11/11 LULUS** pada commit `46ace15` (lint, typecheck, guard nomor operasional, secret scan, gitleaks riwayat, npm audit produksi 0 kerentanan, build, Vitest **745 lulus / 0 gagal / 0 dilewati**, E2E 13 lulus + 7 placeholder resmi, penjaga baseline, drill backup & restore). **Tiga run sebelumnya gagal** dan diperbaiki: (1) regex lama `tahap2-units` masih melarang `ai-agents` (dilonggarkan sempit) + umpan balik UI tampil ganda karena dua form berbagi satu status (diperbaiki: satu pesan per halaman, juga di Knowledge); (2) locator E2E ambigu ("D-10" muncul di tiga tempat); (3) validator D-10 melaporkan satu kalimat dua kali — **bug nyata pada pesan**, diperbaiki di kode (kecocokan yang tercakup kecocokan lain dibuang) + tes; dan locator baris tabel E2E yang juga cocok dengan opsi di tabel penempatan (kesalahan tes).
**Tes baru `@tahap-4`:** 13 unit (`tahap4-agents-units`) + 23 integrasi (`tahap4-agents`) + 1 E2E (`g4-agents.spec.ts`). Baseline `@tahap-4`: vitest 168 → **204**, playwright 2 → **3**; `@tahap-1..3` tidak berubah (182/3 · 258/4 · 101/3).
**Uji mutasi manual: 27 dari 27 mutan nyata tertangkap** (satu mutan tambahan, A28, ternyata setara secara perilaku karena teks penggantinya tetap melempar galat yang sama — bukan celah tes): terbit hanya butuh izin manage · channel operasional boleh ditempati · penempatan agent sama tidak dikenali · izin tempatkan dicek global · nonaktif saat ditempatkan tidak dicek · hapus agent yang pernah terbit · bentrok penyuntingan tidak diperiksa · draft baru tidak menyalin sumber · syarat terbit diabaikan · negasi D-10 tidak dikenali · knowledge khusus agent lain boleh dipilih · kartu diarsipkan boleh dipilih · sampel dibuat di production · agent CONTOH terbit/ditempatkan di production · opsi channel tidak disaring izin · legacy dianggap rusak · sidik jari bergantung urutan kunci · eskalasi bawaan tanpa tim lolos · agent nonaktif/tanpa versi terbit boleh ditempatkan · nama kembar tidak dipetakan 409 · sumber selalu "dapat dipakai" · izin sisi kartu cukup "kelola" · mengakhiri penempatan di channel operasional · pengakhiran lama tidak mencatat pelaku · nonaktif tidak memblokir terbit. (Satu asersi diperkuat atas temuan mutasi: izin sisi kartu kini diuji dengan pengguna yang hanya punya `programcard.manage`.) Run mutasi pertama terhenti di tengah (proses latar ikut mati) dan meninggalkan satu mutan di berkas; ditemukan, dipulihkan dari commit, dan seluruh run diulang dari awal secara terpisah.
**Nyata:** tidak ada. **Belum dapat diuji:** agent dengan data/instruksi nyata pemilik; perilaku di staging.

## 5. CCP Tahap 4 yang disentuh
CCP 4.1 (akses sumber difilter sebelum model) — **sebagian**: kedua sisi akses dua arah kini dapat diatur dan dibuktikan ujung-ke-ujung; belum ada perakit konteks yang memakainya. CCP lain: tidak disentuh.

## 6. Regresi
Vitest total sebelum **709** (butir 5) → **745**; tidak ada tes dihapus/di-skip/dilemahkan. Penyesuaian sempit (ADR-0017 §10): larangan modul `ai-agents` pada `architecture.test.ts`, `tahap2-units.test.ts`, dan `tahap4-struktur-units.test.ts` dilepas **hanya untuk `ai-agents`**; `agent.*` kini diharapkan `available: true`; menu "AI Agent" yang "Belum tersedia" diganti tautan nyata (spesifikasi E2E Kartu & Jadwal sudah disesuaikan pada butir 5).

## 7. Perubahan database
**Tidak ada migrasi.** Memakai tabel migrasi 0007–0008 apa adanya. Satu tambahan perilaku di modul `program-cards`: `setCardAgents` menulis `program_card_agents` (tabel yang sudah ada).

## 8. Environment
Development saja. **Staging dan production tidak diubah.** Flag `ai_agents` tetap default mati. Tanpa dependensi baru.

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M2-6-A | Sedang | Pemeriksaan D-10 atas **teks instruksi** hanya heuristik; instruksi yang disamarkan dapat lolos. Perlindungan sebenarnya bergantung pada penjaga keluaran dan eskalasi `tanya_identitas` yang belum dibuat | **Terbuka** — auditor menilai; ditutup oleh Minggu 3 + set uji D-21 |
| M2-6-B | Rendah | Agent "Chelsea" hasil impor J0-08 harus diisi manual ke form (tanpa konversi otomatis); teks sumber tetap tersimpan di draft legacy sampai form disimpan | Diterima (ADR-0017 §3) |
| M2-6-C | Rendah | Pengguna dengan hanya `agent.place` tidak dapat melihat daftar agent (hanya channel miliknya dan agent yang dapat ditempatkan) | Dicatat sebagai ASUMSI |
| M2-6-D | Rendah | Uji mutasi pertama terhenti dan meninggalkan satu mutan di `service.ts` di pohon kerja; tidak ter-commit (dipulihkan sebelum commit mana pun) | Tertutup |

## 10. Asumsi
D-10 (diputuskan), D-34 (penerbit boleh sama dengan penyusun). **ASUMSI baru (belum diputuskan pemilik):** 11 alasan eskalasi (`default`, `tanya_identitas`, `batas_balasan_ai`, `minta_manusia`, `keluhan`, `di_luar_knowledge`, `bantuan_pendaftaran`, `komersial`, `waitlist`, `lead_b2b`, `haccp_akhir`); nilai gaya bawaan 2 kalimat / 15 kata / 1 pertanyaan (prompt §6); eskalasi `default` wajib punya tim; sisi kartu memakai izin **terbit** kartu; **channel operasional ditolak** (tafsiran konservatif AGENTS.md §3.1); hapus hanya untuk agent yang belum pernah terbit/ditempatkan/memiliki knowledge; agent CONTOH dikenali dari tombol seed dan awalan nama "CONTOH".

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; data uji sintetis ("CONTOH"); guard nomor operasional dan secret scan lulus lokal (langkah 3–5) dan dijalankan di CI. Penempatan pada channel operasional **ditolak oleh kode** (teruji).

## 12. Prasyarat berikutnya
Audit independen butir ini; merge berurutan #13 → #15 → #18 → PR ini (basis dialihkan ke `main`). Butir 7 (adapter provider OpenRouter) dan Minggu 3 (pipeline jawab, penjaga keluaran, eskalasi sebagai tindakan aplikasi, pesan pengantar per alasan) memakai `searchForAgent`, konfigurasi `agent-v1`, penempatan (`assigned_at` sebagai batas "pesan baru"), dan sisi agent+sumber yang dibangun di sini.
