# Audit independen Gate 4 — sesi terpisah (24 Des 2026)

> **Peran:** Auditor Independen (GATE-CHECKLIST bagian G), sesi AI terpisah yang **tidak membangun** kode TE One. Tugas: memeriksa, bukan memperbaiki. Tidak ada kode aplikasi, test, staging, Meta, nomor operasional, atau Halo AI yang disentuh; tidak ada pesan WhatsApp dan tidak ada panggilan ke penyedia AI.
> **Lingkup:** Tahap 4 (AI agent, Kartu Program, knowledge, simulator, eskalasi) pada `main` **`31667d3`**, regresi Tahap 1–3, dan bukti uji nyata yang tersimpan di repository.
> **Batas auditor:** tidak ada akses ke staging, Meta, atau dasbor OpenRouter. Kolom "nyata" = **penilaian atas berkas bukti yang ditulis pelaksana**, bukan pengamatan langsung.
> **Isi dokumen:** temuan dan alur saja, atas permintaan pemilik. Tidak memuat saran pengembangan.

---

## Formulir keputusan gate (GATE-CHECKLIST bagian F)

```
GATE 4 — AI agent, Kartu Program, knowledge, simulator, eskalasi
Tanggal rapat     :
Commit diaudit    : 31667d35c488f24beb5efc2909437280ce8f1cdb (main)
Auditor           : sesi AI terpisah, 24 Des 2026   (sesi/agen independen: ya)
Peserta rapat     :

Ringkasan bagian A : 3/10 lulus  (A2, A5, A8 ✅; A6, A7, A9, A10 ⏳; A1, A3, A4 ❌)
Ringkasan bagian B : 5/8 lulus   (B7 ⏳; B5, B8 ❌)
Ringkasan bagian C : 4/7 lulus pada batas kritis, SIMULASI saja (4.1, 4.4, 4.6, 4.7); 4.2, 4.3, 4.5 ❌

Temuan terbuka     : kritis 0 · tinggi 4 · sedang 11 · rendah 7
Yang baru terbukti simulasi (belum nyata):
  - gerbang nama+kota (D-48), memori pelanggan, sapaan Pak/Bu, penanda Eskalasi inbox
  - ambil alih saat AI bekerja, kill switch atas pengiriman AI, pesan terlambat, balasan dari HP (U11, U12, U12c, U13, U18)
  - batas biaya bulanan (U15), simulator (U14), set uji D-21 (S1–S3), pengiriman notifikasi D-42
Keputusan D-xx yang diambil di rapat ini:
  -

KEPUTUSAN: [ ] LANJUT   [ ] LANJUT TERBATAS   [ ] TAHAN

Jika LANJUT TERBATAS — bagian yang belum terbukti, PIC, tenggat:
  -
Jika TAHAN — syarat untuk gate ulang:
  -

Tag yang dibuat    :
Backup titik-kembali:

Diputuskan oleh   :                     Tanggal:
```

**Rekomendasi auditor: TAHAN** (dasar di bagian 8).

---

## 1. Pemeriksaan yang dijalankan dan hasil aktual

Clone bersih pada `31667d3`; Node 22.24.0, PostgreSQL 16.16.

| # | Pemeriksaan | Hasil |
|---|---|---|
| 01–03 | `npm ci`, lint, typecheck | LULUS |
| 04–06 | guard nomor operasional, secret scan, gitleaks seluruh riwayat | LULUS (aturan guard berbasis hash tidak aktif di lingkungan auditor karena secret CI kosong) |
| 07–08 | `npm audit --omit=dev`, build | LULUS |
| 09 | Vitest + penjaga baseline | LULUS: **1590 test, 0 gagal, 0 dilewati** |
| 10 | Playwright | LULUS: 22 spesifikasi, **15 lulus, 7 placeholder "BELUM TERSEDIA"** |
| 11 | Penjaga tag dengan E2E | LULUS: "Tidak ada masalah" |
| 12 | Drill backup dan restore lokal | LULUS (backup 0,88 dtk; restore 0,65 dtk) |
| CI | Check-run `31667d3` | 4/4 job success |

Catatan langkah 10–11: di dalam `verify-all.sh` keduanya tercatat "tidak dapat dijalankan" karena versi browser bawaan lingkungan auditor berbeda. Keduanya lalu dijalankan tersendiri pada clone yang sama dengan `PW_CHROMIUM_PATH`; hasil di atas berasal dari jalan kedua itu.

| Tag | `tahap-3-diterima-terbatas` (baseline) | `31667d3` aktual (Vitest / E2E) |
|---|---|---|
| @tahap-1 | 186 / 3 | 196 / 3 |
| @tahap-2 | 258 / 4 | 258 / 4 |
| @tahap-3 | 118 / 3 | 137 / 4 |
| @tahap-4 | 746 / 3 | 999 / 4 |

**Reproduksi auditor:** skenario tambahan ditulis di clone kedua (tidak di-commit), memakai pipeline asli, database nyata, provider AI tiruan, dan mock Graph. Seluruh hasil reproduksi berstatus **simulasi**. Keluaran model ditentukan oleh auditor; reproduksi menunjukkan apa yang **diloloskan aplikasi**, bukan seberapa sering model nyata menghasilkannya.

---

## 2. Alur sistem dan titik putusnya

### 2.1 Pesan pelanggan sampai balasan AI

| Langkah | Yang terjadi | Hasil periksa |
|---|---|---|
| 1. Webhook → `inbound_events` → ingest → outbox | Pesan disimpan, idempoten | Sesuai |
| 2. Pembuatan job `ai_reply` | Dibuat untuk pesan pelanggan yang layak, **apa pun jenisnya** (teks, gambar, suara, stiker, reaksi) | **Putus: G4I-02** |
| 3. Jeda 30 dtk (D-43) | Pesan baru selama jeda menggantikan job lama | Sesuai; nyata sebagian (U19-prod) |
| 4. Sepuluh pemeriksaan awal | Ditolak bila salah satu gagal | Sesuai |
| 5. Penyusunan konteks | Hanya pesan `type = 'text'` yang dibaca (`ai-context.ts:198`) | **Putus: G4I-02** |
| 6. Model menjawab (p50 4,19 dtk; p95 7,49 dtk pada q4 8 Des sesudah U20) | Pesan yang masuk di rentang ini tidak dilihat jawaban | **Putus: G4I-01** |
| 7. Penjaga keluaran | Memeriksa nominal dan URL menurut pola; **tidak** memeriksa tanggal, persyaratan, lokasi | **Putus: G4I-03, G4I-04** |
| 8. Titik komit | Mengulang pemeriksaan status, agent, kill switch, jendela, umur pesan, jadwal | Sesuai, kecuali status arsip kartu: **G4I-06** |
| 9. Kirim ke Meta | Satu kali, kill switch diperiksa lagi, tanpa retry buta | Pengiriman sesuai; tindak lanjut kegagalan: **G4I-07** |

### 2.2 Eskalasi

| Langkah | Yang terjadi | Hasil periksa |
|---|---|---|
| 1. Pemicu | Keputusan eskalasi berasal dari **model**, atau dari penahanan sistem | Permintaan manusia, keluhan, dan ≥ 5 peserta tidak punya penegakan kode: **G4I-05** |
| 2. AI Off + alasan + versi | Atomik, teraudit | Sesuai (nyata: U2, U4, U5, U6, U8, U20) |
| 3. Tim tujuan | Per alasan, bawaan `default` | Sesuai; lead nyasar dan kategori keluhan tidak ada: **G4I-08, G4I-09** |
| 4. Pesan pengantar D-30 | Diperiksa ulang sebelum kirim | Sesuai; pengantar jenis keluhan belum pernah terkirim nyata (U7) |
| 5. Penanda inbox | Diisi mesin status AI (ADR-0034) | Terbukti simulasi; pada U4 nyata tidak tampil |
| 6. Notifikasi staf D-42 | Status "dilewati" bila belum dikonfigurasi | Belum pernah terkirim nyata: **G4I-13** |

### 2.3 Kendali: ambil alih, aktivasi ulang, kill switch, biaya

| Alur | Hasil periksa |
|---|---|
| Admin mengambil alih saat model menjawab | Hasil AI ditahan (simulasi). U11 nyata belum ada |
| AI diaktifkan ulang | Pesan lama tidak dijawab (simulasi; nyata U9 percobaan 2) |
| Kill switch menyala | Job dibatalkan dan 0 pesan keluar (simulasi). Pesan yang dibatalkan tidak ditandai dan tidak diproses setelah kill switch dilepas: **G4I-07** |
| Batas balasan 20/jam | Menghentikan pemanggilan dan mengeskalasi (nyata U20). Nilai 20 masih **ASUMSI (D-29)** |
| Batas biaya bulanan | Menghentikan pemanggilan (simulasi). U15 nyata belum ada |

### 2.4 Alur gate (syarat D-50 butir 1)

| Syarat LANJUT TERBATAS | Keadaan 24 Des 2026 |
|---|---|
| PR R70-05 dan laporan masuk `main` | Terpenuhi ([PR #74](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/74), [PR #76](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/76)) |
| PR U7-01 masuk `main` | **Belum**: [PR #75](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/75) terbuka, CI hijau |
| Bukti uji nyata 12–13 Des di-commit | **Belum** ada di repository |
| Audit Gate 4 sesi terpisah | Dokumen ini |
| Keputusan pemilik di `gate-4.md` | **Belum** diisi |
| Tag dan backup titik-kembali | **Belum** ada |

---

## 3. Bagian A — Gate maju

| # | Hasil | Bukti dan alasan |
|---|---|---|
| A1 Laporan tahap | ❌ | `docs/reports/tahap-4.md` ada dan mengikuti §12, tetapi ditulis untuk `6b03f18` dan memuat klaim yang tidak sesuai kode (G4I-12) |
| A2 CI hijau | ✅ | 4/4 job success pada `31667d3` |
| A3 Semua CCP lulus | ❌ | 4.2, 4.3, 4.5 tidak lulus (bagian 5) |
| A4 Kritis 0, tinggi 0 | ❌ | Kritis 0, tinggi 4 |
| A5 Nyata dan simulasi dipisah | ✅ | Laporan §3–§5 memisahkan keduanya dan menyatakan tidak satu pun CCP terpenuhi |
| A6 Keputusan D-xx | ⏳ | D-50 mengatur urutan. Masih terbuka/ASUMSI: D-18 production, D-19, nilai D-29, model production, `AI_MAX_OUTPUT_TOKENS`, pemetaan alasan → tim selain keluhan |
| A7 Nomor operasional dan Halo AI | ⏳ | Sisi repository terbukti (guard lokal dan CI lulus). Sisi Meta hanya pernyataan; berkas bukti 8 Des tidak memuat pernyataan itu |
| A8 Rahasia dan data pelanggan | ✅ | gitleaks seluruh riwayat dan secret scan: 0 temuan |
| A9 Dokumen wajib prompt §21 | ⏳ | Panduan agent, kartu/jadwal, knowledge, runbook set uji, dan provider ada. Aturan eskalasi dan alur AI On/Off Tahap 4 hanya ada di ADR; `docs/tahap-4/README.md` masih menyebut "hanya struktur yang ada"; hasil set uji lewat API belum ada |
| A10 Prasyarat berikutnya | ⏳ | `docs/jalur-0.md` masih berlabel DRAF tanpa butir berstatus Selesai |

## 4. Bagian B — Proteksi mundur

| # | Hasil | Bukti dan alasan |
|---|---|---|
| B1 Regresi Tahap 1–3 | ✅ | Tidak ada tag yang turun; 0 berkas test dihapus sejak tag Tahap 3; tidak ada skip/only selain placeholder resmi |
| B2 Migrasi | ✅ (simulasi) | Test DB kosong + snapshot dan job image CI lulus. Penerapan 0017–0019 di staging tidak terbukti (G4I-17) |
| B3 Kontrak inti | ✅ | Perubahan kontrak #4/#6 tercatat di ADR-0029 dan ADR-0034 |
| B4 Feature flag | ✅ (simulasi) | `ai_agents` dan `ai_answers` default mati. Pengecualian flag untuk inbox tercatat di D-49 |
| B5 Golden E2E di staging | ❌ | G4 dan bagian AI dari G5 masih placeholder; tidak ada log Golden E2E Gate 4 (G4I-11) |
| B6 Guard dan secret scan | ✅ | Lokal dan CI lulus |
| B7 Backup titik-kembali | ⏳ | Drill lokal dan CI lulus; backup titik-kembali Tahap 4 belum dibuat |
| B8 Rencana kembali ke tag Tahap 3 | ❌ | Tidak ditemukan di laporan atau dokumen Tahap 4 (G4I-18) |

## 5. Bagian C — CCP Gate 4

| CCP | Hasil | Simulasi | Nyata (berkas 8 Des) | Catatan |
|---|---|---|---|---|
| 4.1 Filter knowledge dan kartu | ✅ simulasi | Filter dua arah di SQL sebelum model; uji injeksi lulus | Sebagian: U8 tanpa kebocoran | — |
| 4.2 Jadwal dan tautan oleh kode | ❌ | Tautan sisipan kode benar; jadwal yang ditutup saat model berjalan ditahan. Tetapi tautan tulisan model bentuk tertentu lolos dan kartu yang baru diarsipkan tetap mengirim tautan | Sebagian: U1, U9, U19-prod, U20 sesuai baris terbit | Batas kritis "0 tautan" tidak terjaga: G4I-04, G4I-06 |
| 4.3 Set uji AI (D-21) | ❌ | Hanya indikatif lewat antarmuka chat 26 Nov | S1–S3 dan U22 tanpa bukti | G4I-10; 0 fabrikasi teramati pada sampel nyata, tetapi tidak dijamin kode (G4I-03, G4I-04) |
| 4.4 Sepuluh syarat sebelum kirim | ✅ simulasi | Sepuluh syarat diuji satu per satu, termasuk di titik komit | Sebagian: U9, U19-prod, U20 | U11, U12, U13, U18, U19 belum berbukti |
| 4.5 Eskalasi dan routing | ❌ | Eskalasi benar bila model memutuskannya; hilang pada balapan pesan dan media | U4, U5, U20 benar; U6 sebagian; **U7 salah alasan** | G4I-01, G4I-02, G4I-05, G4I-08, G4I-09 |
| 4.6 Batas biaya dan kill switch | ✅ simulasi | Batas dan empat tingkat kill switch menghentikan pemanggilan/kirim | Belum: U12, U12c, U15 | — |
| 4.7 Simulator terisolasi | ✅ simulasi | Hanya menulis `ai_runs` dan audit; tidak mengimpor jalur kirim | Belum: U14 | Simulator tidak menjalankan gerbang D-48 (batas ini diakui di ADR-0036) |

---

## 6. Daftar temuan

Status semua temuan: **Terbuka**, kecuali disebut lain.

### Tinggi

**G4I-01 — Pesan yang masuk saat AI sedang menyusun jawaban hilang tanpa balasan dan tanpa eskalasi.**
- **Reproduksi:** pesan 1 diproses; selama model berjalan, masuk pesan 2 "Saya mau bicara dengan manusia". Jawaban pesan 1 terkirim. Job pesan 2 berakhir `dibatalkan` / `sudah_dijawab`; model dipanggil 0 kali; AI tetap aktif; 0 eskalasi; 0 penanda. Hasil sama untuk keluhan sertifikat. Kontrol: pesan yang sama setelah jawaban terkirim dieskalasi dengan benar.
- **Bukti:** `src/modules/automation/ai-reply.ts:79-83` menganggap pesan keluar apa pun yang lebih baru sebagai jawaban. Pemeriksaan pesan baru di titik komit hanya berlaku untuk gerbang (`if (d.gate)`).
- **Dampak:** setiap balasan AI membuka celah selama waktu kerja model (p95 7,49 dtk pada bukti 8 Des). Permintaan manusia dan keluhan termasuk yang hilang. Menyentuh CCP 4.5.

**G4I-02 — Foto, pesan suara, stiker, dan reaksi memicu balasan AI tanpa AI mengetahui isinya.**
- **Reproduksi:** lewat webhook tiruan, foto dengan keterangan "Ini bukti transfer saya, tolong hubungkan ke admin". Keterangan tersimpan di database, tetapi yang diterima model hanya percakapan sebelumnya. AI mengirim balasan; 0 eskalasi; 0 penanda. Perilaku sama untuk pesan suara, stiker, dan reaksi.
- **Bukti:** `src/modules/automation/ai-context.ts:198` menyaring `type = 'text'`; pembuatan job tidak membedakan jenis pesan. Tidak ditemukan pencatatan keadaan ini di ADR-0022, ADR-0023, ADR-0036, atau laporan.
- **Dampak:** bukti transfer atau permintaan bertemu admin lewat keterangan foto dibalas dengan jawaban yang tidak berhubungan. Terjadi terlepas dari mutu model. Menyentuh CCP 4.5.

**G4I-03 — Tanggal, persyaratan, dan lokasi tulisan model terkirim tanpa dicocokkan dengan sumber.**
- **Reproduksi:** empat kalimat yang tidak ada di sumber mana pun lolos dan terkirim: "dimulai 5 Maret 2027", "Pendaftaran ditutup 30 Desember 2030", "Persyaratannya hanya ijazah SD dan SIM C", "di Hotel Contoh Surabaya".
- **Bukti:** `output-guard.ts` dan `ai-output.ts` hanya memeriksa nominal dan URL. Pemeriksa tanggal ada di `src/modules/ai-testset/fabrication.ts`, yaitu alat set uji, bukan jalur balasan.
- **Dampak:** bertentangan dengan AGENTS §8 ("Validasi tanggal dilakukan oleh kode, bukan oleh model") dan ambang D-21 nol jadwal dikarang. Pada sampel nyata 8 Des, 0 fabrikasi teramati.

**G4I-04 — Sebagian bentuk harga dan tautan karangan model lolos dari penjaga.**
- **Reproduksi, lolos terkirim:** "sekitar 2 jutaan", "2500000", "dua setengah jutaan", "gratis", "2.5M", `forms.gle/abc123`, `linktr.ee/contoh`, `contoh.xyz/daftar`. **Diblokir benar:** "2,5 jt", `contoh.com/daftar`.
- **Bukti:** `ai-output.ts:80-81` (`URL_RE` memakai daftar akhiran domain terbatas; `PRICE_RE` memakai pola nominal terbatas). ADR-0023 hanya mengakui batas untuk "angka dieja".
- **Dampak:** batas kritis CCP 4.2 (0 tautan tidak sah) dan D-21 (0 harga dikarang) bergantung pada kepatuhan model.

### Sedang

| ID | Temuan | Bukti | Dampak |
|---|---|---|---|
| **G4I-05** | Permintaan manusia, keluhan, dan kelompok ≥ 5 peserta hanya dieskalasi bila **model** memutuskannya. Dengan model menjawab `jawab`, pesan "mau bicara dengan manusia, bukan bot", "mau komplain", dan "mau daftar 12 orang dari koperasi" dibalas biasa, 0 eskalasi | Reproduksi auditor; `ai-decide.ts`. Uji nyata U7: keluhan terekam `bantuan_pendaftaran` (U7-01). PR #75 hanya mencakup keluhan dan belum masuk `main` | Eskalasi utama bergantung pada model; AGENTS §8 meminta pembatasan dijalankan aplikasi |
| **G4I-06** | Kartu Program yang diarsipkan saat model berjalan tetap mengirim harga dan tautan pendaftaran | Reproduksi auditor. Kontrol: jadwal yang ditutup pada saat yang sama ditahan | Program yang baru dihentikan masih ditawarkan pada balasan yang sedang berjalan |
| **G4I-07** | Pesan yang tidak terjawab karena kill switch, kirim ditolak Meta, atau hasil kirim tidak pasti tidak menghasilkan penanda tinjau maupun eskalasi. AI tetap berstatus aktif | Reproduksi: job `dibatalkan kill_switch:global`, `gagal parameter`, `belum_pasti`; `review_flag` kosong pada ketiganya. Setelah kill switch dilepas, pesan tidak diproses | Admin tidak punya tanda di daftar inbox bahwa pelanggan belum dijawab; status hanya terlihat pada pesan di dalam percakapan bila ada pesan yang tercatat |
| **G4I-08** | Deteksi otomatis lead nyasar (D-22, prompt §10 dan §19) **Belum dibuat** dan tidak disebut di laporan | `inbox/actions.ts:204` hanya penanda manual; pencarian "nyasar" di laporan: kosong | Calon pelanggan baru di channel selain Admisi tidak dialihkan otomatis |
| **G4I-09** | Kategori keluhan Hotline (D-23, prompt §10 dan §19) **Belum dibuat** sebagai data dan tidak disebut di laporan | `escalation-summary.ts:10` tidak memuat kolomnya; hanya ada di teks instruksi agent contoh | Uji minimum "kategori keluhan tercatat" tidak terpenuhi |
| **G4I-10** | Bukti uji nyata yang disyaratkan tidak ada: uji 12–13 Des tidak di-commit; S1–S3 dan U22 (D-21) serta U11, U12, U12c, U13, U18 tanpa bukti | Folder bukti hanya bertanggal 8 Des; `hasil-uji-model.md` hanya indikatif | CCP 4.3 tidak dapat dinilai lulus. D-50(2)–(3) menjadwalkan sebagian uji setelah penutupan sementara |
| **G4I-11** | Golden E2E G4 dan bagian AI dari G5 masih `test.fixme` "BELUM TERSEDIA — Tahap 4" | `tests/e2e/golden-placeholders.spec.ts`; berkas itu sendiri mewajibkan tahap pemilik skenario menggantinya | Prompt §19 "Golden E2E G4 dan G5 berjalan" tidak terpenuhi |
| **G4I-12** | Laporan Tahap 4 usang dan memuat klaim berlebih: PR #74 ditulis belum di `main`; baris penjaga keluaran menulis "harga/tautan/**tanggal** persis" | `docs/reports/tahap-4.md` §2, §3 baris 9 dan 16; bandingkan G4I-03 | Pembaca laporan menganggap tanggal dijaga kode |
| **G4I-13** | Notifikasi eskalasi D-42 belum pernah terkirim nyata; pada U6 statusnya `dilewati` karena belum dikonfigurasi dan 0 penerima terdaftar | `u1-u9-bukti.md` U6 | D-42 mewajibkannya sebelum `ai_answers` dinyalakan untuk pelanggan nyata |
| **G4I-14** | Urutan P17 tidak berbukti: S2 ulang dengan 0 jawaban kosong disyaratkan sebelum kelompok A, tetapi kelompok A berjalan 8 Des tanpa berkas hasil S2 ulang | Rencana uji P17 dan jadwal; q4 7 Des mencatat 8 `ok` dan 3 `tanpa_isi`, sedangkan S2 pertama hanya 5 panggilan | Pemenuhan syarat keselamatan sebelum uji tidak dapat dipastikan |
| **G4I-15** | U17-10 terbuka: AI mengeskalasi pertanyaan tanggal uji padahal data ada di Jadwal Aktif; kriteria U17(f) tidak terpenuhi | `temuan-U17-10-eskalasi-tanggal-uji.md` | Jawaban yang tersedia tidak tersampaikan; penyebab belum diketahui |

### Rendah

| ID | Temuan | Bukti |
|---|---|---|
| **G4I-16** | Semua bukti nyata 8 Des mendahului gerbang D-48 dan perubahan sapaan. U1–U9 berjalan di satu percakapan (GA-02) dan pengambilalihan dilakukan Super Admin (GA-03). Tangkapan layar HP untuk U19-prod dan U23 tidak dilampirkan | Folder bukti 8 Des; laporan §4.2 |
| **G4I-17** | Image staging terakhir yang terbukti `staging-ee9c78b`, belum memuat PR #62–#70. Migrasi 0017–0019 di staging tidak terbukti | `u1-u9-bukti.md`; laporan §7 |
| **G4I-18** | Tidak ada rencana tertulis kembali ke `tahap-3-diterima-terbatas` | Pencarian di `docs/reports` dan `docs/tahap-4` |
| **G4I-19** | Pengiriman flyer **Belum dibuat**: diakui di laporan modul dan ADR-0023, tidak tercantum di `tahap-4.md` | M3-11-D; prompt §7 dan §19 |
| **G4I-20** | Brief TOT selalu gagal dan dieskalasi karena template memuat `{jumlah unit dari bagian 2}` (diakui) | ADR-0023 "Batas jujur" |
| **G4I-21** | Uraian temuan R57-02, R63-02, R65-01, R68-02, R70-06 tidak ada di repository | Laporan §9 |
| **G4I-22** | ADR-0023 sampai ADR-0028 masih "Diusulkan · menunggu audit independen" padahal kodenya sudah di `main` | Kepala berkas ADR |

---

## 7. Pencarian aktif (bagian G butir 5)

| Yang dicari | Hasil |
|---|---|
| Izin hanya di UI | Tidak ditemukan. Layanan agent, kartu, jadwal, knowledge, simulator, kill switch, dan kontak notifikasi memeriksa izin di server |
| Pengiriman otomatis tanpa pemeriksaan ulang | Tidak ditemukan. Status dan kill switch diperiksa ulang tepat sebelum kirim |
| History, echo, atau duplikat memicu otomatisasi | Tidak ditemukan. Riwayat keluar juga tidak membatalkan jawaban |
| Retry pada hasil tidak pasti | Tidak ditemukan |
| Rahasia atau data pelanggan di repository | Tidak ditemukan |
| Perubahan kontrak inti tanpa ADR | Tidak ditemukan |
| Test dihapus, di-skip, atau dilemahkan | Tidak ada yang dihapus atau di-skip. Penyesuaian asersi pada PR #70 dicatat di ADR-0036 |
| Klaim tanpa bukti nyata | G4I-12 |
| ASUMSI dilaporkan sebagai final | Tidak ditemukan; laporan §10 menandai ASUMSI |

## 8. Dasar rekomendasi TAHAN

1. Empat temuan tinggi terbuka (batas A4 = 0).
2. CCP 4.2, 4.3, dan 4.5 tidak memenuhi batas kritis.
3. Syarat D-50(1) untuk LANJUT TERBATAS belum lengkap (bagian 2.4).

Tidak ada temuan kritis. Kriteria penghentian darurat (bagian D) tidak terpicu pada bukti yang tersedia. AI belum menyala di nomor production mana pun menurut laporan §8.

## 9. Perbedaan dengan audit 27 Nov 2026

| Hal | 27 Nov (`82ac197`) | 24 Des (`31667d3`) |
|---|---|---|
| Fitur | Struktur saja | Seluruh modul utama ada di `main`, di balik flag |
| CCP | 0/7 dibuat | 4/7 lulus simulasi; 0/7 terbukti nyata penuh |
| Temuan G4-A01, G4-A04, G4-A05 | Terbuka / tertutup sebagian | Tertutup (Jadwal Aktif per batch, D-27, D-33) |
| Temuan G4-A03 (set uji lewat API) | Terbuka | Tetap terbuka, tercakup di G4I-10 |
| Rekomendasi | TAHAN (belum ada fitur) | TAHAN (temuan tinggi dan syarat D-50) |
