# Laporan — Tahap 4 Opsi B, Minggu 1 butir 3: UI + API Kartu Program & JADWAL AKTIF (+ impor CSV/.md, Agent Spec → agent CONTOH, Informasi Bisnis → knowledge shared)

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti berstatus **Terbukti simulasi** (PostgreSQL 16 nyata + server produksi + browser Chromium nyata; **tanpa Meta, tanpa AI, tanpa data nyata pemilik**). **Tidak ada uji nyata.** Bertumpuk di atas butir 2 ([PR #13](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/13)).

## 1. Ringkasan hasil
Pemilik kini dapat memasukkan Kartu Program dan JADWAL AKTIF sendiri di staging (di balik flag `ai_agents`, izin GLOBAL `programcard.manage` / `programcard.publish`): impor `.md` dan CSV dengan **pratinjau (dry-run bawaan) dan laporan per baris**, tanpa menebak nilai; draft → terbit; menutup cepat; audit. **Mengubah data penawaran pada baris terbit mengembalikannya ke draft** (layanan + pemicu database TE023). Skrip operator mengimpor kartu, Agent Spec (agent "Chelsea", CONTOH) dan Informasi Bisnis (knowledge shared) sebagai **draft**. Detail keputusan: ADR-0015.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-ui-kartu-jadwal` (bertumpuk di atas `tahap-4-program-batches`). Commit: lihat deskripsi PR. Tag diusulkan: **tidak ada**.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Migrasi 0010 (kolom kartu, `program_card_codes`, penjaga TE023) | **Terbukti simulasi** (DB kosong + snapshot 0000–0009) |
| API kartu (daftar/detail/buat/impor/ubah draft/terbit/arsip) dan jadwal (daftar/impor/ubah/terbit massal/arsip/hapus draft); izin, flag, audit | **Terbukti simulasi** (integrasi) |
| Impor kartu `.md` (metadata tanpa menebak, peringatan, KODE multi, Job 2) dan CSV (pemisah, kutip, laporan per baris, duplikat, CONTOH) | **Terbukti simulasi** (unit + integrasi) |
| Layar Kartu Program dan Jadwal Aktif di browser (impor, tolak baris, terbit, Penuh) | **Terbukti simulasi** (1 E2E `@tahap-4`) |
| Skrip operator J0-08 (kartu, jadwal, agent CONTOH, knowledge shared; semua draft; ditolak di production) | **Terbukti simulasi** |
| UI/API agent dan knowledge (penerbitan agent, penempatan, aktivasi knowledge) | **Belum dibuat** (Minggu 2) |
| Pemakaian kartu/jadwal oleh AI; penjaga keluaran C01/C02 | **Belum dibuat** (Minggu 3) |
| Penghapusan KODE dari kartu; pengiriman media flyer; notifikasi tinjau ulang | **Belum dibuat** |
| Data nyata pemilik (kartu 13 kode + Jadwal Aktif); staging | **Belum dapat diuji** (Jadwal Aktif belum diterima; tidak ada deploy) |

## 4. Hasil pengujian
**Simulasi:** berkas baru — `tahap4-kartu-parse-units` (14), `tahap4-kartu-jadwal` (23), `tahap4-j008-import` (6), `tahap4-kartu-jadwal-migration` (4), E2E `g4-kartu-jadwal.spec.ts` (1) = **47 `@tahap-4` baru** (46 Vitest + 1 Playwright). **Uji mutasi manual: 20 mutan, semua tertangkap** (baris terbit tidak kembali ke draft pada impor/ubah · batas CONTOH di production · impor sebagian tanpa persetujuan · dryRun diabaikan · izin terbit/kelola tertukar · izin lihat longgar · konflik KODE · konflik versi · audit memuat isi kartu/harga · pemisah titik koma/tab · Tipe ditebak · karakter tak terlihat · peringatan tinjau ulang · penanda CONTOH · duplikat dalam berkas · versi lama tidak "diganti" · kartu arsip menerima impor). Mutasi pada **SQL** (CHECK/pemicu) tidak dilakukan; penjaga DB diuji dengan menembak pelanggaran dan memeriksa kode galat. **Nyata:** tidak ada.

## 5. CCP Tahap 4 yang disentuh
CCP 4.2 (validasi jadwal dan tautan oleh kode) — **sebagian lebih lanjut**: sumber data dan aturan terbit/draft kini bisa diisi dan ditegakkan; penegakan sebelum kirim tetap belum dibuat. CCP lain tidak disentuh.

## 6. Regresi
Jumlah test per tag dan hasil `verify-all`: lihat deskripsi PR. Tidak ada tes dihapus/di-skip/dilemahkan. Pelonggaran atas ADR-0015 §6: dua izin `programcard.*` kini `available: true` (izin Tahap 4 lain tetap "belum tersedia") dan daftar impor yang diizinkan pada modul `program-cards` bertambah; larangan kirim/outbox/otomatisasi/Meta/inbox/percakapan/provider AI tetap penuh.

## 7. Perubahan database
Migrasi **0010** (maju saja, expand-only): 7 kolom nullable, 1 tabel, 1 indeks unik, 3 CHECK, penggantian fungsi `te_batch_guard()`. Diuji pada DB kosong dan snapshot 0000–0009 (0 kehilangan data; kolom baru NULL; penjaga berlaku pada baris lama; idempoten).

## 8. Environment
Development saja; **staging/production tidak diubah** (tidak ada deploy). Flag `ai_agents` default mati dan tidak diubah; E2E menyalakannya hanya selama spec lalu mematikannya.

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M1-3-A | Sedang | Rute statis (`/program-batches/import`) bisa tertangkap rute dinamis `/[id]` pada pengirim HTTP uji (urutan berkas). Ditemukan lewat 405; diganti dengan sumber daya tersendiri | Diperbaiki |
| M1-3-B | Sedang | Tes awal gagal karena `audit_log` append-only akumulatif antar-tes; asersi diubah relatif terhadap penanda ID audit | Diperbaiki (tes) |
| M1-3-C | Rendah | Alat sesi mengubah escape `\uXXXX` menjadi karakter tak terlihat di berkas sumber (BOM, `\u0001`); terdeteksi lint/pemindaian, diganti tabel rentang kode karakter dan `String.fromCharCode`; pemindaian 0 karakter tersembunyi | Diperbaiki |
| M1-3-D | Rendah | Konfigurasi agent memakai skema sementara `agent-spec-teks-v0` (teks sumber); belum terstruktur dan belum boleh dikirim ke model (J8-04, J8-11) | Dicatat — selesai pada butir agent (Minggu 2) |
| M1-3-E | Rendah | Satu KODE hanya milik satu kartu, dan penghapusan KODE belum ada: kartu salah KODE harus diarsipkan dan dibuat ulang | Dicatat (Belum dibuat) |
| M1-3-F | Sedang | `docs/tahap-4/data-j0-08` ada di PR dokumen auditor (#12), bukan di branch ini. Tes memakai fixture sintetis. **Pemeriksaan tambahan (read-only, di luar suite):** 13 berkas J0-08 asli (11 kartu + Agent Spec + Informasi Bisnis) diambil dengan `git show` dari branch auditor ke folder sementara (tidak masuk repo) dan dijalankan lewat dry-run skrip impor: **11/11 kartu terurai tanpa galat**; metadata cocok dengan README pemilik (13 KODE tercakup: CHEF, DPW, HACCP, HR, KOP, KPK, KPW, PHACCP, SE, TOTL3–TOTL6; HACCP = SESUAI PERMINTAAN/TANPA HARGA; B2B = Job 2); nama agent terbaca "Chelsea"; peringatan janji waktu muncul tepat pada kartu B2B (J8-11). `jadwal-aktif.csv` nyata **belum ada** sehingga jalur CSV nyata belum teruji. Hasil ini belum menjadi tes otomatis (tergantung merge PR #12) | Terbuka — jadikan tes setelah PR #12 di-merge |
| M1-3-G | Sedang | Pengujian dengan data nyata menyingkap dua kekurangan: (1) dry-run skrip melaporkan agent/knowledge "tidak_ada_berkas" padahal berkasnya ada (menyesatkan) → kini "akan_diproses"; (2) peringatan "N sel [ISI] belum diisi" keliru pada kartu yang memakai `[ISI]` sebagai **aturan** ("jika [ISI] → eskalasi", mis. KPK) → kini "N kemunculan [ISI]: dapat berupa aturan … atau sel yang belum diisi — periksa" | Diperbaiki (+ asersi tes) |

## 10. Asumsi
D-25, D-27 (Diputuskan). ASUMSI: lihat ADR-0015 (penerbit boleh = pengimpor; perubahan data penawaran pada baris terbit → draft otomatis; KODE berawalan CONTOH = sampel; konfigurasi agent sementara) dan ADR-0014 (cut-off strik).

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; semua data sintetis (`contoh.invalid`, "CONTOH"); guard nomor operasional dan secret scan lulus (hasil di PR).

## 12. Prasyarat berikutnya
Audit independen butir 2 dan 3; merge PR #12 lalu uji skrip terhadap berkas nyata; Jadwal Aktif dari pemilik (jalur kritis); butir 5–6 (knowledge, agent CRUD) memakai agent/knowledge draft hasil impor.
