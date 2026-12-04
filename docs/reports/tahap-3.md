# Laporan Akhir — Tahap 3: Inbox Tim, Routing, Pengambilalihan, dan Kill Switch

> **Diperbarui 4 Des 2026 setelah uji nyata dan audit Gate 3** (temuan G3I-03, G3I-07, G3I-08; `docs/gates/audit-gate-3-sesi-terpisah-2026-12-04.md`). Teks asli 27 Nov 2026 dipertahankan di riwayat Git (commit awal laporan: `ecf3bec`..`c3a29b1`); bagian yang berubah ditandai **[Diperbarui 4 Des]**. Keputusan pemilik: **LANJUT TERBATAS** (3 Des 2026, `docs/gates/gate-3.md`).

> **Status jujur [Diperbarui 4 Des]:** Tahap 3 **terbukti simulasi penuh** (mock Graph API + job AI simulasi) dan **terbukti nyata sebagian** lewat uji S1–S8 di staging dengan Meta asli pada 28 Nov 2026 (commit `1d63982`, nomor …186319 Kemitraan, penerima uji …4062 dan …722419). **Belum nyata:** CCP 3.3 (ambil alih atomik terhadap job AI nyata), penghentian *kirim otomatis* pada CCP 3.6, dan G8 nyata — semuanya menunggu pengiriman otomatis nyata di uji AI Tahap 4 (butir 15). Keputusan pemilik 3 Des 2026: **LANJUT TERBATAS**; tag yang diusulkan `tahap-3-diterima-terbatas` belum dibuat (urutannya di `docs/gates/gate-3.md` dan §12).
> Teks 27 Nov, yang masih menyatakan "tidak ada uji nyata" dan "Gate 2 belum diterima", sudah digantikan: Gate 2 diputuskan LANJUT TERBATAS pada 26 Nov (tag `tahap-2-diterima-terbatas`).
> **AI sungguhan belum ada di Tahap 3** (Tahap 4). Pembangun tidak membuat keputusan gate, tag, atau merge ke `main`.

## 1. Ringkasan hasil
- **Inbox tim** untuk ±10 admin lintas channel: navigasi (semua / saya / belum ditugaskan / channel / tim), daftar dengan pencarian, filter, jumlah, belum dibaca per pengguna, isi percakapan dengan sumber pesan jujur, panel informasi, catatan internal, balasan cepat, kontrol tim default dan **Jeda otomatisasi channel**.
- **Akses percakapan** satu sumber kebenaran (kanal + akses tim tujuan pengalihan **terbatas pada percakapan itu**; penolakan pengguna menang). Daftar, jumlah, pencarian, riwayat lintas channel, media, dan umpan pembaruan memakai fragmen akses yang sama.
- **Balasan manual** teks/gambar/PDF: penerima dari percakapan, izin + kebijakan penerima + jendela + idempotensi di server, AI → Off (tetap Off walau gagal), tanpa retry buta.
- **Mesin status AI** atomik berversi, batas aktivasi ulang, **pencegahan benturan AI–admin**, echo HP (D-05, **Diputuskan 26 Nov**), **outbox durable** (menutup T2-F15), pipeline otomatisasi ber-guard, **kill switch 4 tingkat** (chat/channel/fitur/global) yang diperiksa di titik komit dan tepat sebelum kirim, tidak pernah menyala kembali sendiri.
- **Pembaruan tampilan:** polling terkendali (ADR-0009).
- **Pengujian (tulisan awal 27 Nov, pada `ecf3bec`/`c3a29b1`):** Vitest 368 test (84 `@tahap-3`), E2E 9 lulus + 7 placeholder, 20 mutasi terdeteksi. **[Diperbarui 4 Des] Angka pada commit yang diaudit dan berjalan di staging (`1d63982`): 551 test, 0 gagal, 0 dilewati** (`@tahap-1` 182 · `@tahap-2` 258 · `@tahap-3` 86 · `@tahap-4` 25); E2E 10 lulus + 7 placeholder; lihat §4.
- **Pengujian menemukan dan memperbaiki** celah nyata (lihat §9 "ditemukan & diperbaiki"), termasuk bug UI yang hanya terlihat di browser (spanduk kill switch).

## 2. Repository, branch, commit, tag
- Repository: `https://github.com/fawwazchaidir-bit/chat-TEOne` · branch kerja sesi: `claude/lucid-carson-blf4x0` (≠ `tahap-3-inbox` AGENTS §2; ketentuan sesi — lihat T1-F05).
- Commit awal Tahap 3: `c22a48a` (akhir Tahap 2/perbaikan audit Gate 1–2) → commit isi: `ecf3bec` → commit laporan (lihat `git log`). 91 berkas, ±12,6 rb baris ditambah.
- **[Diperbarui 4 Des] Commit yang diaudit dan berjalan di staging saat uji nyata: `1d63982`** (merge PR #10; `org.opencontainers.image.revision` = `1d63982a6495086815fbcc9d410538cf06c8f034`). **CI GitHub: run [46089553348](https://github.com/fawwazchaidir-bit/chat-TEOne/actions/runs/46089553348) pada `1d63982`, 4/4 job success** (sumber: `docs/gates/audit-ulang-gate-3-2026-11-28.md`, dikonfirmasi audit 4 Des lewat `check-runs`). Pada `main` `c56310b`: run 47233841646 dan 47244417598, 4/4 success.
- **Tag yang diusulkan: `tahap-3-diterima-terbatas`** (menggantikan usulan awal `tahap-3-diterima`), dibuat pemilik pada commit `main` hasil merge PR dokumen tindak lanjut, setelah audit ulang singkat (`docs/gates/gate-3.md`, `docs/prompts/perintah-developer-tindak-lanjut-audit-gate-3.md` §5). Belum dibuat per 4 Des 2026.
- Riwayat awal (tidak diubah): CI run #14 pada `c3a29b1` hijau penuh; laporan ini semula merujuk run itu, yang bukan commit yang akhirnya diaudit.

## 3. Status fitur (istilah AGENTS.md §4)
| Fitur | Status |
|---|---|
| Daftar, pencarian, filter, jumlah, navigasi, pagination kursor; nomor disamarkan di daftar | **Terbukti simulasi** (integrasi + E2E). **[Diperbarui 4 Des]** Nyata sebagian: daftar/pencarian/jumlah teramati pada S1, S3, S4 |
| Visibilitas per channel di semua jalur (daftar/jumlah/pencarian/panel lintas channel/media/umpan perubahan) | **Terbukti simulasi** (CCP 3.1; mutasi M08 terdeteksi). **[Diperbarui 4 Des] Terbukti nyata sebagian:** daftar, pencarian "4062", jumlah, dan `GET /api/v1/conversations/{id}` → 404 untuk Admin Admisi (S1). **Belum nyata:** umpan realtime, media, panel riwayat untuk kontak yang sama di dua channel (kontak uji hanya di satu channel) |
| Belum dibaca per pengguna (D-16, **Diputuskan 26 Nov**); duplikat/history/echo tidak menambah | **Terbukti simulasi**; nyata sebagian: `unread_eligible` 5→6 pada S1, echo S5 tidak menambah |
| Antrian default channel; penugasan tim+PIC dengan deteksi benturan (409 + audit) | **Terbukti simulasi** (dua admin serentak: tepat satu menang) |
| Pengalihan antartim di percakapan yang sama (D-22, **Diputuskan 26 Nov**); akses tim tujuan terbatas pada percakapan itu | **Terbukti simulasi** (CCP 3.2; M09/M10 terdeteksi). **[Diperbarui 4 Des] Terbukti nyata (S3):** Admin Admisi melihat …4062 saja, …2419 di channel yang sama tetap tidak tampil; `akses_alih` 0→1 |
| Lead Nyasar manual | **Terbukti simulasi**; deteksi otomatis **di luar lingkup** (Tahap 4) |
| Balasan manual teks/gambar/PDF; klik ganda 12× → 1 pesan; jendela; penerima di luar daftar uji; gagal/belum pasti | **Terbukti simulasi** (CCP 3.5; E2E G3 klik ganda di browser). **[Diperbarui 4 Des] Terbukti nyata (S2):** klik ganda → 1 pesan di HP, 1 baris `te_one` berkunci idempotensi, status `sent`/`delivered` dari webhook Meta nyata. Uji nyata tidak dapat membedakan klik kedua ditahan UI atau server; jaminan server = simulasi. Transisi "admin membalas → AI Off" **tidak teramati nyata** (AI sudah Off sejak 26 Nov) |
| Catatan internal tidak pernah terkirim (perilaku + jaminan struktural + append-only DB) | **Terbukti simulasi** (M18 terdeteksi) |
| Balasan cepat per channel/tim, variabel aman `{nama}` `{channel}`, teraudit, tetap melewati jendela | **Terbukti simulasi** |
| Mesin status AI atomik berversi; aksi ambil alih/matikan/aktifkan; batas aktivasi; kelayakan pesan | **Terbukti simulasi** (CCP 3.3/3.4; M02–M04, M12 terdeteksi). **[Diperbarui 4 Des]** Nyata sebagian (S8): v4 off→aktif dengan batas aktivasi `11:14:57.762 UTC` tercatat, v5 aktif→off `manual`, v1–v5 tanpa celah, tidak ada pesan AI. Kelayakan pesan nyata setelah batas **belum** (tidak ada pesan pelanggan baru saat AI Aktif) |
| Benturan AI–admin (job sudah ke Meta tampil "sedang dikirim / belum pasti"; balapan 6 putaran; `mock.hold`) | **Terbukti simulasi saja**; nyata menunggu pengiriman otomatis nyata (Tahap 4; `automation_jobs=0` sepanjang uji nyata) |
| Echo HP (D-05, **Diputuskan 26 Nov**): baru → AI Off; lama/duplikat/tanpa waktu tidak membalik | **Terbukti simulasi**. **[Diperbarui 4 Des] Terbukti nyata sebagian (S5):** echo bersumber "WhatsApp Business App", v3 aktif→off `balasan_dari_hp` oleh `sistem:echo (HP)`, `unread_eligible` tidak bertambah, echo diproses tanpa karantina. **Belum nyata:** event echo lama/duplikat tidak membalik status |
| Outbox durable (crash/lease/backoff/failed/idempoten) | **Terbukti simulasi** (menutup T2-F15 untuk simulasi) |
| Kill switch 4 tingkat; < 1 menit; tidak menyala kembali sendiri; fail-closed; tampil di UI | **Terbukti simulasi** (CCP 3.6; E2E G8; M01, M15, M16, M20 terdeteksi). **[Diperbarui 4 Des] Terbukti nyata sebagian (S6):** spanduk muncul ±5 dtk tanpa refresh; kill switch channel + global menyala ±92 menit tanpa lepas sendiri; dilepas manual (audit engaged 2 / released 2). **Belum nyata:** kill switch menghentikan *kirim otomatis* (G8 nyata) |
| Flag `ai_simulation` tidak pernah menyala di production (server) | **Terbukti simulasi** (M19 terdeteksi) |
| Pembaruan tampilan (polling 4 dtk, jeda tab tersembunyi, backoff, resync) | **Terbukti simulasi** (E2E: admin lain melihat perubahan tanpa refresh) |
| UI inbox/balasan cepat/kontrol channel; tangkapan layar desktop & ponsel | **Dibuat, terbukti simulasi** (Chromium saja) |
| AI sungguhan, Kartu Program, label, pipeline, template & follow-up, grup WhatsApp, broadcast | **Di luar lingkup** (Tahap 4–6; D-01) |
| ~~Semua uji nyata~~ **[Diperbarui 4 Des]** Uji nyata S1–S8 dijalankan 28 Nov 2026; hasil per CCP di §5 dan §4.2. Yang masih belum dapat diuji: §4.3 | **Terbukti nyata sebagian**; sisanya **Belum dapat diuji** (§4.3) |

## 4. Hasil pengujian (perintah → hasil aktual)
Tabel §4.1 di bawah adalah hasil **27 Nov** (pohon kerja `ecf3bec` + baseline/dokumen), dipertahankan sebagai riwayat.

**[Diperbarui 4 Des] Hasil pada commit yang diaudit `1d63982`** (worktree terpisah, `npm ci` lalu `npm run test:report`, 4 Des 2026; sama dengan audit independen 4 Des dan audit ulang 28 Nov):

| Tag | Vitest | Baseline minimal (Vitest / E2E) |
|---|---|---|
| `@tahap-1` | 182 | 182 / 3 |
| `@tahap-2` | 258 | 258 / 4 |
| `@tahap-3` | 86 | 86 / 3 |
| `@tahap-4` | 25 | 25 / 0 |
| **Total** | **551 test, 0 gagal, 0 dilewati** | "Tidak ada masalah" |

Rincian `@tahap-3` (86): `tahap3-inbox` 11 · `tahap3-routing-reply` 19 · `tahap3-ai-state` 19 · `tahap3-killswitch-outbox` 14 · `tahap3-units` 23. E2E pada `1d63982` (audit 4 Des): 17 spesifikasi, **10 lulus**, 7 placeholder resmi "BELUM TERSEDIA". Pada `main` `c56310b` (audit 4 Des): **1285 test, 0 gagal** (`@tahap-1` 186, `@tahap-2` 258, `@tahap-3` **101**, `@tahap-4` 740), E2E 13 lulus + 7 placeholder.

### 4.1 Otomatis / SIMULASI (mock Graph API lokal + fixture sintetis) — hasil awal 27 Nov
| Perintah | Hasil aktual |
|---|---|
| `npm run lint` · `npm run typecheck` | 0 error, 0 peringatan |
| `npm run guard:operational` · `npm run scan:secrets` | lulus (295 berkas, 0 temuan) |
| `gitleaks detect` v8.24.3 (ber-pin, checksum diverifikasi) seluruh riwayat | **no leaks found** (13 commit) — dijalankan manual setelah `install-gitleaks.sh`; pada run `verify-all` awal langkah ini tercatat *TIDAK DAPAT DIJALANKAN* (biner belum di PATH), **bukan** lulus |
| `npm audit --omit=dev` | found 0 vulnerabilities |
| `npm run build` | sukses; `/inbox`, `/balasan-cepat` terdaftar |
| `npm run test:report` (Vitest 5.1.1, exit code diteruskan) | **23 berkas, 368 test, 0 gagal, 0 dilewati** (109 dtk) |
| `npm run e2e` (server produksi hasil build + mock Graph + browser Chromium) | **16 spesifikasi: 9 lulus, 7 placeholder resmi "BELUM TERSEDIA"** (61 dtk) |
| `node scripts/test-tag-report.mjs --require-e2e` | `@tahap-1` 146+3, `@tahap-2` 138+3, `@tahap-3` 84+3; baseline 146/3, 138/3, 84/3; tidak ada masalah |
| `bash scripts/backup-restore-drill.sh` | lulus: 33 tabel/38 baris identik setelah restore, 6 migrasi, audit tetap append-only (42501), 10 trigger terpulihkan |
| Uji mutasi (20 mutan; `scratchpad/mutate.py`, tidak di-commit) | **20/20 terdeteksi** (≥ 1 test gagal). Tiga hasil awal dikoreksi (lihat §9.B) |
| Pemeriksaan visual (Playwright, tangkapan layar) | Desktop 1440 px & 1920 px; ponsel 390 px: **0 px overflow horizontal** |

**Rincian `@tahap-3` (Vitest 84):** `tahap3-inbox` 11 · `tahap3-routing-reply` 19 · `tahap3-ai-state` 19 · `tahap3-killswitch-outbox` 12 · `tahap3-units` 23. **E2E 3:** G3, G5 (aktivasi), G8 (`tests/e2e/g3.spec.ts`).

### 4.2 NYATA (Meta asli / nomor uji) — **[Diperbarui 4 Des]**
~~Tidak ada.~~ Pernyataan 27 Nov itu sudah tidak berlaku. Uji nyata S1–S8 dijalankan 28 Nov 2026 di staging (`1d63982`, nomor …186319 Kemitraan; penerima uji …4062 dan …722419) oleh pemilik sebagai operator tunggal. Rujukan lengkap: `docs/reports/bukti/gate-3-uji-nyata-2026-11-28.md`. Semua entri adalah **pengamatan pelaksana**; auditor tidak memiliki akses staging dan menilai berkas bukti (audit 4 Des).

| ID | CCP | Hasil pelaksana | Catatan jujur |
|---|---|---|---|
| S1 | 3.1 | LULUS | Admin Admisi tidak melihat percakapan di daftar, pencarian, jumlah; API → 404 |
| S2 | 3.5 | LULUS | Klik ganda → 1 pesan di HP; status `sent`/`delivered` dari webhook nyata |
| S3 | 3.2 + D-22 | LULUS | Pengalihan terbatas pada percakapan itu |
| S4 | 3.1 lintas channel | LULUS | Kontak uji hanya di satu channel, jadi kasus "kontak yang sama di dua channel" **tidak teruji** |
| S5 | 3.7 + D-05 | LULUS | Echo HP → AI Off; AI dinyalakan dulu sebagai pra-langkah |
| S6 | 3.6 (bagian nyata) | LULUS | Spanduk ±5 dtk; menyala ±92 menit tanpa lepas sendiri; jam yang benar 16.30–18.03 WIB (koreksi G3I-04) |
| S7 | G2 nyata | LULUS dengan catatan | Test Meta ×3 → 0 event baru (deduplikasi); kirim ulang pesan pelanggan asli tidak dapat dipicu |
| S8 | 3.4 (bagian nyata) | LULUS | Batas aktivasi tercatat; tidak ada pesan AI |

Kondisi berhenti rencana: **tidak ada yang terpicu**. Karantina "pengirim di luar daftar uji" tidak bertambah; `automation_jobs=0` sepanjang uji karena `ai_simulation` mati.

### 4.3 Belum dapat diuji (dan mengapa)
| Hal | Penghalang |
|---|---|
| ~~Balas dari inbox lewat nomor uji, status provider nyata, echo HP nyata~~ **[Diperbarui 4 Des]** sudah dibuktikan nyata sebagian (S2, S5, §4.2). **Masih belum:** G3 transisi "admin membalas → AI Off" (AI sudah Off sebelum S2), G5 pemrosesan pesan saat AI Aktif, **G8 nyata** | Tidak ada pengiriman otomatis nyata sebelum Tahap 4 butir 15 |
| CCP 3.3 (ambil alih atomik vs job AI nyata) dan CCP 3.6 bagian penghentian *kirim otomatis* | Sama; `automation_jobs=0` sepanjang uji nyata |
| Event echo lama/duplikat tidak membalik status (CCP 3.7) secara nyata; umpan realtime, media, panel lintas channel untuk kontak di dua channel (CCP 3.1) | Tidak dapat dipicu nyata / tidak ada kontak uji di dua channel |
| Kirim ulang event pesan pelanggan asli (G2) | Tidak dapat dipicu dari Meta |
| Browser/perangkat selain Chromium, aksesibilitas formal | Hanya Chromium di sandbox |
| Beban nyata ±10 pengguna di server | Staging ada sejak 25 Nov, tetapi uji beban belum dijalankan |

## 5. Hasil CCP Tahap 3 (GATE-CHECKLIST bagian C — Gate 3)
*Hasil pembangun, bukan keputusan gate. **[Diperbarui 4 Des]** Kolom nyata/simulasi mengikuti istilah AGENTS §4 dan penilaian audit independen 4 Des (`docs/gates/audit-gate-3-sesi-terpisah-2026-12-04.md` bagian 4). Keputusan gate = pemilik: LANJUT TERBATAS (3 Des).*

| CCP | Batas kritis | Terbukti simulasi (bukti) | Terbukti nyata (skenario) | Belum nyata |
|---|---|---|---|---|
| 3.1 Visibilitas per channel (daftar, pencarian, filter, jumlah, realtime, media, panel lintas channel) | 0 kebocoran | **Ya** — `tahap3-inbox` (daftar/total/navigasi; pencarian & LIKE/injeksi; panel lintas channel menghormati izin; media; umpan perubahan) · `tahap3-ai-state` (umpan tidak membocorkan akses yang dicabut) · E2E G3 · mutasi M08 | **Sebagian** — S1 (daftar, pencarian, jumlah, API 404), S3, S4 | Umpan realtime, media, panel lintas channel untuk kontak yang sama di dua channel |
| 3.2 Akses percakapan dialihkan | Hanya percakapan itu, bukan seluruh channel | **Ya** — `tahap3-routing-reply` "pengalihan antartim" (404 untuk percakapan lain, deny menang, pencabutan, tim nonaktif, anggota tanpa izin) · M09, M10 | **Ya** — S3 | — |
| 3.3 Ambil alih atomik | 0 job AI simulasi terkirim setelah ambil alih | **Ya** — `tahap3-ai-state`: balapan 6 putaran (XOR), job yang sudah ke Meta tampil jujur · M02, M03, M12 | Tidak ada (`automation_jobs=0`) | **Seluruhnya** — menunggu Tahap 4 butir 15 |
| 3.4 Aktivasi ulang AI | 0 pesan lama/history/duplikat/terlambat layak | **Ya** — `tahap3-units` (kasus kelayakan, batas eksklusif) · `tahap3-ai-state` · E2E G5 · M04 | **Sebagian** — S8 (transisi v4/v5, batas aktivasi tercatat, tidak ada pesan AI) | Kelayakan pesan nyata setelah batas |
| 3.5 Kirim manual | 0 duplikat dari klik ganda | **Ya** — 12 permintaan serentak kunci sama → 1 pesan/1 panggilan Meta/1 transisi AI; E2E G3 `dblclick` · M05–M07 | **Ya** — S2 (tidak dapat membedakan klik kedua ditahan UI atau server; jaminan server = simulasi) | — |
| 3.6 Kill switch per chat/channel/fitur/global | Berhenti < 1 menit; tidak menyala sendiri | **Ya** — `tahap3-killswitch-outbox` (4 tingkat; < 60 dtk; tidak melepas sendiri; fail-closed; `preSend`) · E2E G8 · M01, M15, M16, M20 | **Sebagian** — S6 (spanduk ±5 dtk; ±92 menit tanpa lepas sendiri; pelepasan manual teraudit) | **Penghentian kirim otomatis** (G8 nyata) |
| 3.7 Echo dari HP | Sesuai D-05; event lama tidak membalik status terbaru | **Ya** — `tahap3-ai-state` "echo HP" (baru, duplikat, lama, tanpa waktu) · M13 | **Sebagian** — S5 (echo baru → AI Off, unread tidak bertambah) | Event echo lama/duplikat tidak membalik status |

Ringkasan penilaian auditor 4 Des: bagian A 6/10, B 6/8, C 7/7 pada batas kritis (simulasi); sebagian nyata seperti di atas. Temuan terbuka saat audit: sedang 3, rendah 5 (+1 diterima). Angka A/B ini menggantikan "10/10" pada formulir keputusan 3 Des yang terlalu tinggi menurut auditor (audit 4 Des, bagian 9, butir A1).

## 6. Regresi tahap-tahap sebelumnya
| | Sebelum Tahap 3 | Sesudah Tahap 3 (tulisan 27 Nov) | **[Diperbarui 4 Des] `1d63982` (diaudit)** | **`main` `c56310b`** |
|---|---|---|---|---|
| Vitest total | 284 (146 `@tahap-1` + 138 `@tahap-2`) | 368 | **551** | **1285** |
| `@tahap-1` | 146 + 3 | 146 + 3 | **182 + 3** (naik oleh perbaikan Gate 1/2) | **186 + 3** |
| `@tahap-2` | 138 + 3 | 138 + 3 | **258 + 4** | **258 + 4** |
| `@tahap-3` | — | 84 + 3 | **86 + 3** | **101 + 3** (+15 dari G3-T01, log webhook) |
| `@tahap-4` | — | — | 25 + 0 | 740 + 3 |
| E2E aktif | 6 | 9 (+7 placeholder) | **10** (+7 placeholder) | 13 (+7 placeholder) |

Tidak ada tag yang turun dan tidak ada test `@tahap-3` yang dihapus, di-skip, atau dilemahkan sejak `1d63982` (audit 4 Des, bagian B1).

**Perubahan pada test lama (transparansi, AGENTS §10.2 — tidak dihapus/di-skip; ADR-0007 §5):**
1. `architecture.test.ts` "modul tahap berikutnya belum ada": `inbox` tidak lagi dilarang; larangan `ai-agents|pipelines|follow-up|program-cards|knowledge|labels|templates` tetap.
2. `tahap2-units.test.ts` "hook hanya dari cabang `message`": jaminan sama dipindah ke mekanisme outbox (`enqueueCustomerMessage` hanya di cabang `message`; `emitCustomerMessage` tidak dipakai produksi; echo/history tidak pernah menulis event).
3. `tahap2-units.test.ts` "tidak membawa konektor tidak resmi, dan belum membangun…": hanya larangan `/inbox/` dicabut; konektor tidak resmi tetap dilarang.
4. `tahap2-migration-retention.test.ts`: daftar/hitungan migrasi 4 → 6 (0004–0005), audit tetap 3 pada snapshot.
5. `tests/helpers/db.ts` (`resetDb`) kini ikut mengosongkan `domain_outbox`, `quick_replies`, `automation_jobs`.
6. `golden-placeholders.spec.ts`: G3 & G8 kini ada versi simulasi nyata; placeholder berganti nama menjadi versi **NYATA**; G5 dipecah (aktivasi = simulasi nyata; jawaban AI sungguhan = placeholder Tahap 4). Tetap 7 placeholder.
Golden E2E **G1–G3, G5 (aktivasi), G8 berjalan** (G1/G2 tidak diubah; flag Tahap 3 dinyalakan hanya di dalam spec G3 agar G1/G2 tetap memeriksa "fitur mati").

## 7. Perubahan database dan migrasi
- **`0004_tahap3_inbox_schema`** (additive): tabel `conversation_reads`, `conversation_team_access`, `conversation_notes`, `quick_replies`, `conversation_ai_events`, `automation_jobs`, `domain_outbox`; kolom baru `channels.default_team_id`; `conversations` (`team_id`, `assignee_id`, `assign_version`, `ai_status`, `ai_off_reason`, `ai_version`, `ai_boundary_at`, `ai_changed_at/by`, `escalated_at`, `stray_lead`, `review_flag`, `change_at`); `messages.unread_eligible`; sumber pesan `ai`; CHECK status AI/alasan; indeks daftar/tim/PIC/perubahan; indeks unik akses tim aktif dan `(kind, trigger_message_id)`.
- **`0005_tahap3_triggers_integrity`** (kustom): trigger `change_at` (umpan perubahan), trigger append-only `conversation_ai_events` dan `conversation_notes`.
- `db/grants.sql`: REVOKE UPDATE/DELETE/TRUNCATE pada dua tabel append-only (dibungkus `to_regclass` agar tetap berjalan pada snapshot lama).
- Forward-only; diuji pada DB kosong dan snapshot data Tahap 1 (`tahap2-migration-retention`), idempoten saat diulang; drill backup/restore memulihkan 6 migrasi.
- Izin baru: `chat.assign`, `chat.note`, `killswitch.channel`; `chat.view/reply`, `ai.toggle`, `chat.transfer`, `quickreply.manage` kini tersedia. Flag baru: `ai_simulation` (default mati, tak pernah di production). Env baru: `AI_SIM_DELAY_MS` (default 0).

## 8. Kondisi environment
| Lingkungan | Kondisi |
|---|---|
| Development (sandbox) | Semua pengujian §4.1; Meta = mock lokal; flag `inbox`/`ai_simulation` mati secara bawaan |
| CI GitHub Actions | Alur tidak diubah selain E2E kini memulai mock Graph (port 3101/3102); tidak butuh rahasia Meta. Hasil pada commit yang diaudit: §8.1 |
| **Staging [Diperbarui 4 Des]** | **Ada** (`staging-chat.trilogikaedutama.id`, Meta asli, nomor …186319). Saat uji nyata 28 Nov menjalankan **`1d63982`** (image `staging-1d63982`; migrasi 0000–0008 berjalan; `/api/health` ok). Flag `inbox` **menyala** (dinyalakan Super Admin 28 Nov; tanpa override = mati), `ai_simulation` **mati**, `whatsapp_connector` menyala, `test_mode` aktif dengan 2 penerima uji. Setelah uji, `inbox` tetap menyala untuk UAT; kill switch channel/global dilepas manual; `smb_message_echoes` dimatikan lagi. Bukti: `docs/reports/bukti/gate-3-uji-nyata-2026-11-28.md` §0, §2, §5 |
| Production | Tidak ada; tidak ada konektor Meta nyata terpasang; `ai_simulation` tidak dapat menyala |

### 8.2 Rencana kembali — **[Diperbarui 4 Des, G3I-07]**
Rincian langkah, PIC, dan perkiraan waktu: **`docs/tahap-3/rencana-kembali.md`**. Ringkasan:
1. **Opsi utama (tanpa restore):** tetap pada skema yang berjalan dan matikan flag `inbox` (juga `ai_simulation`, `ai_agents`, `ai_answers`) serta, bila perlu, nyalakan kill switch global. Migrasi `0004`–`0005` sudah ada di tag `tahap-2-diterima-terbatas` (`7f4577b`) dan `0006`–`0008` (dan seterusnya di `main`) bersifat **aditif** (tabel baru, kolom nullable); **image Tahap 2 di atas skema yang lebih baru belum pernah diuji**, jadi opsi ini mengandalkan flag, bukan rollback image.
2. **Opsi darurat:** restore backup titik-kembali terenkripsi (`bukti/restore-staging-2026-11-26.md`) dan terima kehilangan data sejak backup itu.

### 8.1 CI pada commit final
| Run | Commit | Hasil |
|---|---|---|
| #12 | `ecf3bec` | *cancelled* — digantikan push berikutnya (konkurensi CI); bukan kegagalan |
| #13 | `e4c7245` | Lint · Build/Test/E2E: sukses · **Drill backup & restore: GAGAL** — `GAGAL: berkas rusak tidak ditolak oleh checksum (rc=0)` (T3-F14, laten sejak Tahap 1, bukan kode Tahap 3) |
| [#14](https://github.com/fawwazchaidir-bit/chat-TEOne/actions/runs/44903089018) | `c3a29b1` | Hijau penuh (perbaikan drill) — bukti CI awal Tahap 3 |
| **[46089553348](https://github.com/fawwazchaidir-bit/chat-TEOne/actions/runs/46089553348)** | **`1d63982`** (diaudit; berjalan di staging) | **4/4 job success** — Lint · Typecheck · Guard · Secret scan; Build · Test regresi · E2E; Drill backup & restore nyata; Image Docker (build · migrasi · jalan · provenance) |
| 47233841646 dan 47244417598 | `main` `c56310b` | 4/4 success pada keduanya (audit 4 Des) |

Ini bukti CI untuk **kode simulasi**, bukan bukti Meta nyata. Hasil `e4c7245` tidak boleh disebut "CI hijau penuh".

## 9. Temuan
### A. Temuan terbuka / risiko (juga di `docs/temuan-dan-risiko.md`)
| ID | Prio | Temuan / risiko | Dampak | Bukti | Tindakan | PJ | Status |
|---|---|---|---|---|---|---|---|
| T3-F01 | **tinggi** | **Belum lulus untuk integrasi langsung**: seluruh bukti = simulasi; Gate 2 belum diterima (A07). Dikerjakan atas instruksi eksplisit pemilik | Gate 3 tidak dapat diterima penuh | §4.2–4.3 | Uji nyata dengan nomor uji (daftar tindakan pemilik F5) | Pemilik | Terbuka |
| T3-F02 | sedang | D-05, D-16, D-22 masih Terbuka → **ASUMSI**; perilaku echo nyata belum terbukti | Bila keputusan berbeda, ubah di titik terdokumentasi | ADR-0007/0008 | Putuskan (F1) | Pemilik | Terbuka |
| T3-F03 | sedang | Polling 4 dtk, bukan realtime | Latensi ≤ ~4 dtk; skala > ±100 perlu SSE | ADR-0009 | Pantau | Pembangun | Diterima |
| T3-F04 | sedang | Pesan pelanggan terbukti-waktu tetapi > 10 mnt (ASUMSI) tidak diproses otomatisasi **dan tidak ditandai** | Pelanggan dengan webhook tertunda tidak dijawab AI tanpa tanda | `events.ts` | Putuskan di Tahap 4 (F3) | Pemilik/Pembangun | Terbuka |
| T3-F05 | rendah | Nama tim tujuan pengalihan terlihat oleh pengguna berizin transfer/assign | Struktur organisasi | `tim-antrian-routing.md` | Diterima | — | Diterima |
| T3-F06 | rendah | UI memuat 100 pesan terbaru; belum ada gulir-mundur | Riwayat panjang | `inbox-app.tsx` | Tambah bila diminta UAT | Pembangun | Terbuka |
| T3-F07 | rendah | Tak ada pembersih retensi untuk tabel baru (outbox, job, event AI, catatan, pembaca) | Data menumpuk; PDP | D-18 | Tambah ke job retensi | Pembangun/Pemilik | Terbuka |
| T3-F08 | rendah | Belum dibaca dihitung per baris (subkueri) | Performa skala besar | `list.ts` | Ukur di staging | Pembangun | Terbuka |
| T3-F09 | rendah | Cache id channel ≤ 2 dtk; izin tetap per permintaan | Penundaan kecil | `access.ts` | Diterima | — | Diterima |
| T3-F10 | rendah | Hanya Chromium; tanpa audit aksesibilitas formal | Kompatibilitas belum terbukti | `g3.spec.ts` | UAT multi-perangkat | Pembangun | Terbuka |
| T3-F11 | sedang | Pesan AI yang sudah ke Meta tidak dapat ditarik; "belum pasti" tak pernah dikirim ulang | Pelanggan dapat menerima balasan AI setelah pengambilalihan bila job menang kunci lebih dulu | `alur-ai-admin.md` | Didokumentasikan; UI jujur | — | Diterima |
| T3-F12 | rendah | `ai_simulation` mengirim teks `[SIMULASI]` bila menyala di non-production | Salah nyala di staging | `feature-flags/index.ts` | Matikan di staging berkontak nyata (F4) | Operasi | Dikendalikan |
| T3-F13 | — | **T2-F15 teratasi** (outbox durable; at-least-once + idempoten) | — | ADR-0008 | — | — | **Teratasi (simulasi)** |
| T2-F18 | rendah | Tes flaky di CI (akar masalah belum ditemukan; dimitigasi, dipantau) — **di luar Tahap 3** | CI sesekali merah | riwayat CI | Pantau | Pembangun | Terbuka |

### C. Status temuan terkini — **[Diperbarui 4 Des]** (audit 28 Nov, 3 Des, 4 Des; keputusan pemilik 3 Des)
| ID | Prio | Temuan | PJ | Status (4 Des 2026) |
|---|---|---|---|---|
| G3-A01 (= T3-F01) | tinggi | Tidak ada bukti nyata Gate 3 | Pemilik/operator | **Tertutup** (S1–S8, 28 Nov); sisa nyata di G3-LT (di bawah) |
| G3-A02 (= G2-B08) | tinggi | Guard G2 salah akhiran | Pembangun | **Tertutup** (PR #9; `@tahap-1` +2) |
| G3-A03 | sedang | PR di-merge sebelum audit | Pemilik | **Tertutup** dengan aturan baru ("merge setelah audit", 28 Nov) |
| G3-A04 (= T3-F04) | sedang | Pesan > 10 menit tidak ditandai | Pembangun | **Diputuskan (D-26)**; kode dibuat di Tahap 4 (M1-4) |
| G3-A05 (= T3-F07) | rendah | Tak ada retensi tabel Tahap 3 | Pembangun | **Terbuka** (sebelum go-live Kemitraan) |
| G3-A06 (= T3-F10) | rendah | Hanya Chromium | Pembangun | **Terbuka** (UAT Tahap 7) |
| G3-T01 | sedang | Penolakan webhook tidak teramati | Pembangun | **Tertutup 29 Nov** (`audit-pr13-dan-g3-t01-2026-11-29.md`; `webhook-log.ts`, +15 test `@tahap-3`) |
| G3-T02 | rendah | Peran tanpa cakupan efektif tidak terlihat | Pembangun | **Terbuka** (sebelum go-live Kemitraan) |
| G3-B01 | sedang | Berkas bukti belum lengkap (§0, §4, §5) | Operator | **Tertutup 3 Des** (PR #45) |
| G3I-01 | sedang | Catatan pengalihan tersimpan di `audit_log` append-only (privasi, UU PDP) | Pembangun / Pemilik (D-18) | **Terbuka** — PR-B (ADR-0029), tenggat 11 Des; wajib tertutup sebelum data pelanggan asli |
| G3I-02 | sedang | Integritas/independensi bukti nyata (bagian baru 3 Des, tanpa keluaran mentah, satu penguji) | Pemilik / pelaksana | **Terbuka** — praktik bukti untuk uji nyata berikutnya (bukan perubahan kode) |
| G3I-03 | sedang | Laporan ini usang terhadap commit yang diaudit | Pembangun | **Ditangani pada pembaruan ini** (menunggu audit ulang) |
| G3I-04 | rendah | Jam S6 dan kueri berkas bukti | Pembangun (koreksi tertulis) | **Ditangani** — koreksi bertanggal di berkas bukti (menunggu audit ulang) |
| G3I-05 | rendah | S5 "job dibatalkan" → seharusnya "tidak dibuat" | Pembangun (koreksi tertulis) | **Ditangani** — koreksi di berkas bukti |
| G3I-06 | rendah | Umur pesan tidak dicek ulang di titik komit | Pembangun | **Terbuka** — PR-B (ADR-0029), tenggat 11 Des; wajib sebelum uji nyata AI Tahap 4 butir 15 / `ai_answers` menyala |
| G3I-07 | rendah | Tidak ada rencana kembali | Pembangun / Pemilik | **Ditangani** — `docs/tahap-3/rencana-kembali.md` (§8.2) |
| G3I-08 | rendah | Label ASUMSI usang untuk D-05/D-16/D-22 | Pembangun | **Ditangani** — laporan dan komentar kode (komentar saja) |
| G3I-09 | rendah | Dua admin uji tanpa 2FA (deviasi P6) | Pemilik | Diterima auditor (catatan) |
| G3-LT | — | Lingkup terbatas: CCP 3.3, CCP 3.6 (penghentian kirim otomatis), G8 nyata | Pembangun + operator | **Terbuka** — bersama uji nyata AI Tahap 4 (butir 15), ≤ 31 Des 2026 |

### B. Ditemukan dan diperbaiki selama Tahap 3 (transparansi)
| Temuan | Ditemukan oleh | Perbaikan |
|---|---|---|
| Variabel balasan cepat huruf besar (`{NAMA}`) lolos validasi → terkirim apa adanya ke pelanggan | Tes unit | Semua token `{...}` selain `{nama}`/`{channel}` ditolak |
| **Spanduk kill switch tidak tampil** bila tidak ada percakapan yang berubah (kill switch menyala sendirian) | **E2E G8 di browser** (tidak terlihat oleh tes integrasi) | Umpan perubahan membawa kill switch yang berlaku (hanya cakupan terlihat); tes integrasi ditambah |
| Pemeriksaan kelayakan di titik komit (lapis kedua) tidak teruji | Uji mutasi M04 | Test baru (pesan berubah menjadi history/tanpa waktu/sebelum batas setelah job dibuat) |
| Mutasi M12 awal tidak valid (ReferenceError → deteksi palsu) dan M18 salah sasaran | Penilaian hasil mutasi | Diulang dengan mutasi valid/tes yang benar → terdeteksi |
| Tata letak 4 kolom menyisakan ±240 px untuk percakapan di laptop; `scrollIntoView` dapat menggeser halaman | Tangkapan layar | Navigasi horizontal ≤ 1500 px; gulir kontainer; layar sempit menggulir ke percakapan |
| Halaman `/belum-tersedia/inbox` mengaku "belum dibuat" saat flag menyala; label kill switch masih "Tahap 1" | Tinjauan | Dialihkan ke `/inbox` bila flag menyala; label diperbarui |
| Penjaga struktural lama melarang `inbox`; asumsi "audit_log di-reset" salah | Regresi | Disesuaikan sempit (§6); filter asersi per objek |
| **T3-F14 — Uji "berkas rusak" pada drill backup bisa merah palsu (peluang 1/256 per run)**: langkah menimpa byte ke-100 dengan konstanta `X`; ciphertext gpg acak, jadi bila byte aslinya sudah `X` berkas tidak berubah → restore lolos → `rc=0` | **CI run #13** (log job drill) — mekanisme dibuktikan secara deterministik; bahwa byte itu `X` pada run tersebut tidak dapat dibuktikan dari log, tetapi tidak ada penjelasan lain untuk `rc=0` pada kode yang ada | Perusakan kini membalik semua bit byte itu (XOR 0xFF) **dan** drill gagal bila berkas tidak berubah; diuji pada nilai tepi (0, 88, 255, …) dan 4× run lokal lulus. **Terverifikasi:** drill hijau pada CI run #14 |

## 10. Asumsi dan keputusan yang dipakai (rujuk `docs/decisions.md`) — **[Diperbarui 4 Des, G3I-08]**
**Sudah Diputuskan (bukan lagi ASUMSI):**
- **D-05** (pesan keluar baru dari HP → AI Off pada chat itu; echo lama/duplikat/tanpa waktu tidak membalik): **Diputuskan 26 Nov 2026** (usulan default diterima). Terbukti nyata sebagian di S5.
- **D-16** (belum dibaca **per pengguna**): **Diputuskan 26 Nov 2026**.
- **D-22** (lead nyasar dialihkan di percakapan yang sama; akses tim tujuan terbatas pada percakapan itu): **Diputuskan 26 Nov 2026**. Terbukti nyata di S3.
- D-26 (pesan terlambat ditandai "perlu ditinjau"), D-21, D-09: Diputuskan 28 Nov (relevan untuk Tahap 4). D-18 (retensi) untuk production belum final (audit 4 Des, A6): berlaku untuk go-live, bukan Tahap 4 di staging.

**Masih asumsi teknis (bukan keputusan bisnis):** `AUTOMATION_MAX_AGE_MS` = 10 menit (kini dinyatakan oleh D-26, lihat ADR-0029 untuk pemeriksaan ulang di titik komit); toleransi jam +5 menit; polling 4 dtk (+ overlap 2 dtk); lease outbox 60 dtk, 5 percobaan, backoff maks. 300 dtk; lease job 2 menit, 3 percobaan; maks. 100 baris per muat ulang. Belum ada retensi untuk tabel baru (G3-A05).

## 11. Bukti nomor operasional dan Halo AI tidak diubah
**[Diperbarui 4 Des]** Uji nyata 28 Nov dijalankan hanya pada nomor Kemitraan …186319 dengan penerima uji …4062 dan …722419 (`penerima_uji_aktif=2`; Admisi …196319 dan Hotline …246319 tidak ada di daftar). Seluruh perubahan di Meta hanya di aplikasi **TE-One**; pernyataan bahwa Admisi, Hotline, dan aplikasi/webhook Halo AI tidak disentuh adalah **pernyataan pemilik** (berkas bukti §0), tanpa bukti konfigurasi Meta (audit 4 Des, A7 ⏳; praktik bukti untuk uji berikutnya = G3I-02, lihat `docs/prompts/perintah-developer-tindak-lanjut-audit-gate-3.md` §4). Di sisi repository terbukti: guard nomor operasional dan gitleaks (235/238 commit) lulus pada audit 4 Des. Bukti 27 Nov di bawah dipertahankan.

- `git diff c22a48a..HEAD` pada kode/skrip/DB/CI: **0 baris** memuat `…1119` atau `…0124`; `AGENTS.md` tidak berubah; tidak ada referensi "Halo AI" di `src/`, `tests/`, `scripts/`.
- Guard nomor operasional lulus (295 berkas). Seed dan fixture memakai channel **CONTOH** dan nomor sintetis (`1555000…`, ID telepon `2000000000001xx`).
- Tidak ada panggilan ke Meta nyata; `META_GRAPH_BASE_URL` selalu mock lokal. Aplikasi Meta/webhook Halo AI tidak disentuh. Tidak ada WAHA/Baileys/konektor tidak resmi (dijaga test statis).
- Tidak ada rahasia di repository: `scan:secrets` + gitleaks (13 commit) bersih.

## 12. Prasyarat tahap berikutnya — **[Diperbarui 4 Des]**
Teks 27 Nov (Gate 2/3 belum diputuskan; D-05/D-16/D-22 terbuka) sudah terpenuhi: Gate 2 LANJUT TERBATAS (26 Nov), Gate 3 **LANJUT TERBATAS** (3 Des), D-05/D-16/D-22 Diputuskan 26 Nov, penanganan pesan terlambat = D-26 (28 Nov). Yang tersisa:
1. **Tag `tahap-3-diterima-terbatas`:** dibuat pemilik pada commit `main` hasil merge PR tindak lanjut dokumen (laporan ini), setelah audit ulang singkat; operator mengambil backup titik-kembali staging; auditor mencatatnya di `docs/gates/gate-3.md`.
2. **CCP 3.3, CCP 3.6 (penghentian kirim otomatis), dan G8 nyata** dibuktikan bersama uji nyata AI Tahap 4 butir 15 (≤ **31 Des 2026**), dengan praktik bukti G3I-02 (keluaran `psql` mentah tersamar bertanggal, satu penguji per peran bila mungkin, bukti konfigurasi Meta tersamar).
3. **G3I-01** (catatan pengalihan keluar dari audit log) dan **G3I-06** (umur pesan di titik komit) ditutup lewat PR-B/ADR-0029 (≤ 11 Des 2026): G3I-01 sebelum data pelanggan asli masuk staging/production; G3I-06 sebelum uji nyata AI Tahap 4 butir 15 dan sebelum flag `ai_answers` menyala.
4. Sebelum go-live Kemitraan (±6 Jan 2027): G3-T02 dan G3-A05. UAT multi-perangkat (G3-A06) di Tahap 7.
5. Kontrak inti #4, #6, #7 (ADR-0008) **dibeku**kan sejak keputusan Gate 3 (3 Des): perubahan wajib lewat ADR dan regresi penuh (AGENTS §6, §10.6).
