# Audit independen Gate 3 — sesi terpisah (4 Des 2026)

> **Peran:** Auditor Independen (QA + Application Security), sesi AI baru yang **tidak membangun** kode TE One dan tidak memiliki konteks sesi pembangun. Tugas: memeriksa, bukan memperbaiki. Tidak ada kode aplikasi, test, nomor operasional, Halo AI, Meta, atau staging yang disentuh; tidak ada pesan dikirim.
> **Lingkup:** Tahap 3 (inbox, routing, pengambilalihan, kill switch) pada commit **`1d63982`** (kode yang berjalan di staging saat uji nyata S1–S8, 28 Nov 2026), ditambah pemeriksaan regresi Tahap 3 pada `main` **`c56310b`**.
> **Bukti uji nyata yang dinilai:** `docs/reports/bukti/gate-3-uji-nyata-2026-11-28.md` (versi `c56310b`) dan rencananya `docs/tahap-3/rencana-uji-nyata-gate-3.md`.
> **Batas auditor:** auditor tidak dapat mengakses staging/Meta. Semua hasil "nyata" di bawah adalah **penilaian atas berkas bukti yang ditulis pelaksana**, bukan pengamatan langsung auditor.
> Urutan kerja: bagian A/B/C dan temuan disusun **lebih dulu** tanpa membaca `docs/gates/gate-3.md` dan `docs/gates/audit-ulang-gate-3-2026-11-28.md`; bagian "Perbedaan dengan audit sebelumnya" ditulis sesudahnya.

---

## Formulir keputusan gate (GATE-CHECKLIST bagian F)

```
GATE 3 — Inbox, routing, pengambilalihan, kill switch
Tanggal rapat     :
Commit diaudit    : 1d63982a6495086815fbcc9d410538cf06c8f034 (staging uji nyata 28 Nov); regresi diperiksa pada main c56310bd16e522dc3b84fae47f54e640524a99ce
Auditor           : sesi AI terpisah, 4 Des 2026   (sesi/agen independen: ya — bukan sesi pembangun)
Peserta rapat     :

Ringkasan bagian A : 6/10 lulus  (A1 ❌; A3, A7, A10 ⏳)
Ringkasan bagian B : 6/8 lulus   (B5 ⏳; B8 ❌)
Ringkasan bagian C : 7/7 lulus pada batas kritis — SIMULASI; nyata sebagian (3.1, 3.2, 3.5, 3.7); 3.3/3.4/3.6 inti otomatisasi = simulasi saja

Temuan terbuka     : kritis 0 · tinggi 0 · sedang 3 · rendah 5 (+1 rendah diterima: G3I-09)
Yang baru terbukti simulasi (belum nyata):
  - 3.3 ambil alih atomik vs job AI (tidak ada pengiriman otomatis nyata di staging)
  - 3.4 kelayakan pesan setelah aktivasi ulang (S8 hanya membuktikan transisi status + batas tercatat)
  - 3.6 kill switch menghentikan kirim otomatis < 1 menit (S6 hanya membuktikan spanduk < 60 dtk dan tidak lepas sendiri)
  - 3.7 bagian "event echo lama/duplikat tidak membalik status"
  - 3.1 bagian umpan realtime, media, dan panel riwayat lintas channel untuk kontak yang sama di dua channel
  - G2 kirim ulang event pesan pelanggan asli; G3 transisi "admin membalas → AI Off" (AI sudah Off sebelum S2); G5/G8 nyata
Keputusan D-xx yang diambil di rapat ini:
  -

KEPUTUSAN: [ ] LANJUT   [ ] LANJUT TERBATAS   [ ] TAHAN

Jika LANJUT TERBATAS — bagian yang belum terbukti, PIC, tenggat:
  -
Jika TAHAN — syarat untuk gate ulang:
  -

Tag yang dibuat    : tahap-3-diterima   (ya/tidak)
Backup titik-kembali: <lokasi/waktu>

Diputuskan oleh   :                     Tanggal:
```

**Rekomendasi auditor: LANJUT TERBATAS** (alasan di bagian 8).

---

## 1. Perintah yang dijalankan auditor dan hasil aktual

Lingkungan auditor: container Linux, Node v22.23.5, npm 10.9.9, PostgreSQL 16.15 lokal (`localhost:5432`), Chromium bawaan (`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium`), gitleaks **8.24.3** dipasang lewat `bash scripts/install-gitleaks.sh` (checksum SHA-256 ber-pin: `OK`). Worktree terpisah untuk `1d63982`; clone utama untuk `c56310b`; kedua pohon kerja bersih (0 berkas belum di-commit).

| # | Perintah (`bash scripts/verify-all.sh --ci`) | `1d63982` | `c56310b` (main) |
|---|---|---|---|
| 01 | `npm ci` | LULUS (9 dtk) | LULUS (13 dtk) |
| 02 | `npm run lint` | LULUS | LULUS |
| 03 | `npm run typecheck` | LULUS | LULUS |
| 04 | guard nomor operasional (+ guard set uji & workflow di main) | LULUS | LULUS |
| 05 | `npm run scan:secrets` | LULUS | LULUS |
| 06 | `gitleaks detect --source . --redact --exit-code 2` (seluruh riwayat, semua ref) | LULUS — 235 commit dipindai, *no leaks found* | LULUS — 238 commit, *no leaks found* |
| 07 | `npm audit --omit=dev --audit-level=high` | LULUS | LULUS |
| 08 | `npm run build` | LULUS | LULUS |
| 09 | `npm run test:report` (Vitest + penjaga baseline, exit code diteruskan) | LULUS — **551 test, 0 gagal, 0 dilewati** (143 dtk) | LULUS — **1285 test, 0 gagal, 0 dilewati** (367 dtk) |
| 10 | `npm run e2e` (Playwright) | LULUS — 17 spesifikasi: **10 lulus**, 7 placeholder resmi "BELUM TERSEDIA" | LULUS — 20 spesifikasi: **13 lulus**, 7 placeholder |
| 11 | `node scripts/test-tag-report.mjs --require-e2e` | LULUS — "Tidak ada masalah" | LULUS — "Tidak ada masalah" |
| 12 | `bash scripts/backup-restore-drill.sh` | LULUS | LULUS (backup 0,25 dtk, restore 0,66 dtk) |
| | **Kesimpulan skrip** | 12 langkah · 0 gagal · 0 tidak dapat dijalankan · exit 0 | 12 langkah · 0 gagal · 0 tidak dapat dijalankan · exit 0 |

Jumlah test per tag (keluaran `tag-report`):

| Tag | `1d63982` Vitest / E2E | `c56310b` Vitest / E2E | Baseline `tests/baseline-counts.json` 1d63982 → c56310b |
|---|---|---|---|
| @tahap-1 | 182 / 3 | 186 / 3 | 182/3 → 186/3 |
| @tahap-2 | 258 / 4 | 258 / 4 | 258/4 → 258/4 |
| @tahap-3 | **86 / 3** | **101 / 3** | 86/3 → 101/3 |
| @tahap-4 | 25 / 0 | 740 / 3 | 25/0 → 740/3 |

**CI GitHub** (`gh api repos/fawwazchaidir-bit/chat-TEOne/commits/<sha>/check-runs`):

| Commit | Run | Job | Hasil |
|---|---|---|---|
| `1d63982` | [46089553348](https://github.com/fawwazchaidir-bit/chat-TEOne/actions/runs/46089553348) (selesai 28 Nov 00:49 UTC) | Lint · Typecheck · Guard · Secret scan · Build · Test regresi · E2E · Drill backup & restore nyata · Image Docker (build · migrasi · jalan · provenance) | **4/4 success** |
| `c56310b` | [47233841646](https://github.com/fawwazchaidir-bit/chat-TEOne/actions/runs/47233841646) dan [47244417598](https://github.com/fawwazchaidir-bit/chat-TEOne/actions/runs/47244417598) (push) | 4 job yang sama | **4/4 success** pada kedua run |

Catatan: semua hasil di atas adalah **simulasi** (mock Graph API + fixture sintetis). Tidak satu pun membuktikan perilaku Meta nyata.

---

## 2. Bagian A — Gate maju

| # | Hasil | Bukti | Alasan |
|---|---|---|---|
| A1 Laporan tahap lengkap (§12) | ❌ | `docs/reports/tahap-3.md` (isi identik pada `1d63982` dan `c56310b`) | Laporan **tidak mencerminkan commit yang diaudit maupun uji nyata**: menyebut 368 test / `@tahap-3` 84 (aktual pada `1d63982`: 551 / 86); §4.2 "NYATA: Tidak ada" dan semua CCP "simulasi", padahal uji nyata S1–S8 sudah dijalankan 28 Nov; bukti CI merujuk run #14 pada `c3a29b1`, bukan `1d63982`; D-05/D-16/D-22 masih ditulis **ASUMSI** padahal `docs/decisions.md` mencatat **Diputuskan 26 Nov**; tidak ada rencana kembali ke tag sebelumnya (butir B8). Lihat G3I-03. |
| A2 CI hijau pada commit yang diaudit | ✅ | Run 46089553348 pada `1d63982`: 4/4 job success; run 47233841646/47244417598 pada `c56310b`: 4/4 | Diverifikasi lewat API check-runs, bukan dari laporan. |
| A3 Semua CCP Gate 3 lulus pada batas kritis | ⏳ | Bagian C | Semua CCP lulus pada batas kritisnya **secara simulasi**; bagian inti 3.3/3.4/3.6 (otomatisasi berhenti/dibatalkan) **tidak dapat** dibuktikan nyata sebelum ada pengiriman otomatis nyata (Tahap 4). |
| A4 Kritis = 0; tinggi = 0 pada lingkup dasar tahap berikut | ✅ | Bagian 6 | Auditor tidak menemukan temuan kritis atau tinggi. 3 sedang, 6 rendah (1 di antaranya diterima). |
| A5 Nyata vs simulasi dipisahkan | ✅ (dengan catatan) | Berkas bukti §3 & §6 memisahkan tegas | Berkas bukti jujur memisahkan; laporan tahap-3 belum diperbarui (A1). |
| A6 Keputusan D-xx untuk tahap berikut | ✅ | `docs/decisions.md`: D-05, D-16, D-22 Diputuskan 26 Nov; D-21, D-26 Diputuskan 28 Nov; D-09 Diputuskan (diubah 28 Nov); D-42 Diputuskan | D-18 production belum final (berlaku untuk go-live, bukan Tahap 4 di staging). |
| A7 Nomor operasional & Halo AI tidak diubah | ⏳ | Guard nomor operasional LULUS (kedua commit); bukti §0: `penerima_uji_aktif=2` (…4062, …722419); konfirmasi tidak menyentuh Admisi/Hotline/Halo AI = **"dinyatakan pemilik"** | Di sisi repository terbukti. Di sisi Meta/staging hanya **pernyataan**, tanpa bukti konfigurasi (mis. daftar subscription aplikasi Meta Halo AI tidak berubah). Auditor tidak dapat memverifikasi sendiri. |
| A8 Tidak ada rahasia/data pelanggan di repo | ✅ | gitleaks 8.24.3 seluruh riwayat: no leaks (235/238 commit); `scan:secrets` & guard LULUS; berkas bukti memuat nomor maks. 6 digit terakhir (…186319, …722419, …4062); satu-satunya deret ≥ 7 digit adalah hash commit dan `phone_number_id` fiktif contoh Meta `123456123` | Sesuai aturan bukti. |
| A9 Dokumen wajib prompt §18 | ✅ | `docs/tahap-3/panduan-inbox.md`, `tim-antrian-routing.md`, `alur-ai-admin.md`, `kill-switch.md`, `belum-dibaca-dan-penugasan.md`; `docs/adr/0009-pembaruan-tampilan-inbox-polling.md`; `docs/reports/tahap-3.md` | Ada; isi laporan bermasalah (A1). |
| A10 Prasyarat tahap berikut | ⏳ | `docs/jalur-0.md` | Status Jalur 0 masih "Dilaporkan (bukti belum terlampir)" / "Belum tersedia" untuk akses Meta, staging, backup server; J0-03 masih merujuk commit staging `9c297d3` (usang; staging menjalankan `1d63982`). Tidak ada tanggal target. |

## 3. Bagian B — Proteksi mundur

| # | Hasil | Bukti | Alasan |
|---|---|---|---|
| B1 Regresi @tahap-1…@tahap-3 lulus, jumlah tidak turun, tanpa skip | ✅ | Bagian 1; jumlah `it(`/`test(` per berkas `@tahap-3` sama pada `1d63982` dan `c56310b` (g3.spec 3→3, ai-state 19→19, inbox 11→11, killswitch-outbox 14→14, routing-reply 19→19, units 11→11); `git diff 1d63982 c56310b -- tests/` tidak menambah `.skip/.only/.todo/fixme` | Satu-satunya perubahan pada test `@tahap-3` lama: `tahap3-killswitch-outbox.test.ts` membatasi kueri audit ke baris milik test itu (`id > auditBase`) — **mempersempit sumber data, bukan melemahkan asersi** (jumlah tetap tepat 3 engaged / 2 released). Larangan modul di test `@tahap-1`/`@tahap-2` dilonggarkan untuk `program-cards`/`knowledge`/`ai-agents` dengan rujukan ADR-0014/0016/0017; larangan konektor tidak resmi tetap. Tujuh placeholder E2E ("skipped") adalah placeholder resmi yang sudah ada sebelumnya. |
| B2 Migrasi pada DB kosong & snapshot | ✅ (simulasi) | `tests/global-setup.ts` membangun DB dari kosong; `tahap2-migration-retention.test.ts` (snapshot Tahap 1); drill backup/restore LULUS; job CI "Image Docker (build · migrasi · jalan)" success pada `1d63982` | Staging berjalan pada `1d63982` (bukti §0) — migrasi nyata di staging dilaporkan berhasil (`/api/health` ok), tanpa log migrasi terlampir. |
| B3 Kontrak inti §6 tidak berubah tanpa ADR | ✅ | ADR-0007/0008 mendefinisikan kontrak #1, #4, #6, #7 di Tahap 3; perubahan `1d63982→c56310b` pada modul inti bersifat aditif: `engageKillSwitchBySystem` (sistem hanya **menyalakan**, tidak pernah melepas — sejalan #7, ADR-0019), penanda `pesan_terlambat` (D-26), `sendTemplateToStaff` (ADR-0025) | Tidak ditemukan perubahan semantik kontrak tanpa ADR. |
| B4 Fitur baru di balik flag; flag mati = perilaku lama | ✅ (simulasi) | Flag `inbox` dan `ai_simulation` default mati; bukti §2a: `inbox` tanpa override = mati di staging sebelum uji; G1/G2 E2E memeriksa "fitur mati" | — |
| B5 Golden E2E di staging dengan nomor uji | ⏳ | Berkas bukti S1, S2, S7, S8 | Sebagian nyata: G1 (penolakan lintas channel via API → 404), G2 (hanya event contoh Meta terkarantina; kirim ulang **pesan pelanggan asli** belum), G3 (balasan + status provider nyata; transisi AI→Off oleh balasan admin **tidak teramati** karena AI sudah Off sejak 26 Nov), G5 aktivasi (S8, tanpa pemrosesan pesan), G8 **belum nyata**. Spesifikasi Playwright G3–G8 versi NYATA masih placeholder. |
| B6 Guard & secret scan | ✅ | Bagian 1 langkah 04–06; CI job "Lint · Typecheck · Guard · Secret scan" success | — |
| B7 Backup titik-kembali & restore pernah terbukti | ✅ | Drill lokal & CI LULUS; P7 `backup-rotate.sh` kode 0 (dilaporkan pelaksana); `docs/reports/bukti/restore-staging-2026-11-26.md` | Backup P7 hanya berupa laporan kode keluar, tanpa log terlampir. |
| B8 Rencana kembali ke tag `tahap-2-diterima(-terbatas)` | ❌ | Tidak ada di `docs/reports/tahap-3.md` maupun dokumen Tahap 3 | Tahap 3 menambah migrasi `0004`/`0005` (forward-only), sehingga kembali ke `tahap-2-diterima-terbatas` (`7f4577b`) **tidak** cukup dengan rollback image — butuh restore backup atau tetap pada skema baru. Belum tertulis. Lihat G3I-07. |

## 4. Bagian C — CCP Gate 3

Legenda kolom status: **Nyata** = ada di berkas bukti S1–S8 (pengamatan pelaksana di staging dengan Meta asli) · **Simulasi** = test otomatis yang auditor jalankan sendiri (Bagian 1) · **Belum** = tidak ada bukti.

| CCP | Batas kritis | Hasil | Nyata | Simulasi | Belum | Catatan auditor |
|---|---|---|---|---|---|---|
| 3.1 Visibilitas per channel (daftar, cari, filter, jumlah, realtime, media, panel lintas channel) | 0 kebocoran | ✅ | **Sebagian** — S1: Admin Admisi tidak melihat percakapan di daftar, pencarian "4062", jumlah; `GET /api/v1/conversations/{id}` → 404 `NOT_FOUND`. S3/S4: percakapan …2419 tidak tampil di daftar/pencarian Admin Admisi | Ya — `tahap3-inbox` (11), `tahap3-ai-state` (umpan), E2E G3; semua satu fragmen akses `conversationAccessSql` (`src/modules/conversations-messages/access.ts`) | Umpan realtime (`/api/v1/inbox/changes`), media, dan panel lintas channel untuk **kontak yang sama di dua channel** (kontak uji hanya ada di satu channel, jadi S4 tidak menguji kasus ini) | Kode: setiap rute inbox lewat `apiFull` + fragmen akses server; tidak ditemukan pemeriksaan yang hanya di UI (`can` di detail hanya untuk tampilan, server memeriksa ulang). |
| 3.2 Akses percakapan dialihkan | Hanya percakapan itu | ✅ | **Ya** — S3: setelah pengalihan Admin Admisi melihat **…4062 saja**; …2419 di channel yang sama tetap tidak tampil; `akses_alih` 0→1; audit `conversation.transferred` 1 | Ya — `tahap3-routing-reply` "pengalihan antartim" (404 untuk percakapan lain, deny menang, pencabutan, tim nonaktif) | — | Kode: `conversationAccessSql` hanya menambah `EXISTS conversation_team_access … AND a.conversation_id = conversations.id`. Lihat G3I-01 (catatan pengalihan masuk audit log). |
| 3.3 Ambil alih atomik | 0 job AI simulasi terkirim setelah ambil alih | ✅ | Tidak ada (tidak ada pengiriman otomatis nyata; `automation_jobs=0` sepanjang uji) | Ya — `tahap3-ai-state` balapan 6 putaran (XOR), job yang sudah ke Meta tampil "belum pasti" | Nyata — menunggu Tahap 4 | Kode: `setAiState` (kunci `FOR UPDATE`, versi, batalkan job) dan titik komit `runAutomationJob` memakai kunci baris yang sama. Celah yang diterima & terdokumentasi: job yang menang kunci lebih dulu tetap terkirim (T3-F11). |
| 3.4 Aktivasi ulang AI | 0 pesan lama/history/duplikat/terlambat layak | ✅ | **Sebagian** — S8: v4 off→aktif dengan **batas `11:14:57.762 UTC`** tercatat; v5 aktif→off `manual`; versi v1–v5 berurutan; tidak ada pesan AI | Ya — `tahap3-units` kelayakan, `tahap3-ai-state` (duplikat, terlambat, history, setelah batas) | Kelayakan pesan nyata setelah batas (tidak ada pesan pelanggan baru saat AI Aktif) | Lihat G3I-06: titik komit job tidak memeriksa ulang **umur** pesan (batas 10 menit hanya dinilai saat ingest). |
| 3.5 Kirim manual tanpa duplikat klik ganda | 0 duplikat | ✅ | **Ya** — S2: HP …4062 menerima **1** pesan; DB 1 baris `te_one` berkunci idempotensi; status `sent`/`delivered` dari webhook nyata | Ya — 12 permintaan serentak kunci sama → 1 pesan/1 panggilan Meta; E2E `dblclick` | — | Uji nyata tidak dapat membedakan apakah klik kedua ditahan UI (tombol nonaktif) atau server (kunci idempotensi); jaminan server dibuktikan simulasi. |
| 3.6 Kill switch per chat/channel/fitur/global | Berhenti < 1 menit; tidak menyala sendiri | ✅ | **Sebagian** — S6: spanduk ±5 dtk tanpa refresh; channel + global menyala ±92 menit tanpa lepas sendiri; dilepas manual, audit engaged 2 / released 2 | Ya — `tahap3-killswitch-outbox` (4 tingkat, < 60 dtk, fail-closed, `preSend`), E2E G8 | Penghentian **pengiriman otomatis** nyata (G8 nyata) | Kode: `checkAutomation` tanpa cache, fail-closed, diperiksa di titik komit **dan** `preSend` tepat sebelum `postMessage`; tidak ada timer/kedaluwarsa pelepasan. Balasan manual tetap terkirim saat kill switch menyala — sesuai rancangan (prompt §11: kill switch untuk pengiriman otomatis). |
| 3.7 Echo dari HP | Sesuai D-05; event lama tidak membalik | ✅ | **Sebagian** — S5: echo bersumber "WhatsApp Business App"; v3 aktif→off `balasan_dari_hp` oleh `sistem:echo (HP)`; `unread_eligible` tidak bertambah oleh echo; echo processed 1→2 tanpa karantina | Ya — `tahap3-ai-state` "echo HP" (baru, duplikat, lama, tanpa waktu) | "Event lama/duplikat tidak membalik status terbaru" secara nyata | Kode: `echoTurnsAiOff` (`ingest.ts`) hanya untuk echo baru (`r.inserted`) dengan waktu terbukti setelah batas; echo tidak memperbarui `lastCustomerMessageAt` (jendela). D-05 kini **Diputuskan**, tetapi komentar kode dan laporan masih menyebut ASUMSI (G3I-08). |

### 4a. Konsistensi angka SEBELUM (§2b, 07:53 UTC) dan SESUDAH (§4, 11:19 UTC) terhadap S1–S8

| Metrik | Sebelum → Sesudah | Diharapkan dari §3 | Konsisten? |
|---|---|---|---|
| percakapan | 1 → 2 | +1 (pelanggan B, S4) | ✅ |
| pesan masuk pelanggan | 5 → 7 | +2 (S1, S4) | ✅ |
| pesan keluar te_one | 4 → 6 | +2 (S2 klik ganda = 1, S6 = 1) | ✅ |
| pesan keluar whatsapp_business_app | 1 → 2 | +1 (echo S5) | ✅ |
| status keluar diterima / gagal | 3/2 → 6/2 | +3 diterima; total keluar 5→8 = 6+2 | ✅ |
| `pesan_total` (S7, S8) | — → 15 | 7 masuk + 8 keluar = 15 | ✅ |
| unread_eligible | 5 → 7 | +2 (S1, S4; echo tidak) — S1 6, S5 7 | ✅ |
| akses_alih | 0 → 1 | +1 (S3) | ✅ |
| ai_event | 1 → 5 | +4: v2 (09:03:18), v3 echo (09:26:12), v4 (11:14:57), v5 (11:18:09). S2/S6 tidak menambah karena AI sudah Off (`setAiState` idempoten — `ai-state.ts`) | ✅ |
| audit `conversation.ai_changed` (jendela 3 jam) | — → 4 | 4 (v2–v5; `setAiState` juga mengaudit transisi oleh `sistem:echo`) | ✅ |
| audit `inbox.message_sent` | — → 2 | S2 + S6 (balasan idempoten kedua tidak diaudit ulang) | ✅ |
| audit `conversation.transferred` | — → 1 | S3 (lead nyasar + catatan ikut di metadata yang sama — tidak ada `note_added`/`stray_lead` terpisah, sesuai kode) | ✅ |
| inbound status processed | 8 → 14 | +6 = 3 pesan keluar × (`sent`,`delivered`) | ✅ (dapat dijelaskan; tidak dirinci per pesan) |
| karantina `channel_tidak_dikenal` | 1 → 1 | 0 (S7: 3× Test Meta = duplikat ID tetap) | ✅ |
| karantina pengirim di luar daftar uji | 2 (+1 echo) → sama | 0 | ✅ |
| automation_jobs | 0 → 0 | 0 (`ai_simulation` mati) | ✅ — tetapi lihat G3I-05: pernyataan S5 "job otomatisasi **dibatalkan**" tidak akurat; dengan flag mati **tidak ada job yang dibuat** (`automation/index.ts` `handleCustomerMessage` keluar lebih awal). |

**Jam UTC/WIB (UTC+7):**

| Butir | UTC | WIB tertulis | WIB seharusnya | Konsisten? |
|---|---|---|---|---|
| Baseline awal / final | 02:03 / 07:53 | 09.03 / 14.53 | sama | ✅ |
| S1 `provider_ts` | 08:43:05 | 15.43 | 15.43 | ✅ |
| S5 v2 / v3 | 09:03:18 / 09:26:12 | (pra-langkah) / 16.26 | 16.03 / 16.26 | ✅ |
| **S6 engaged channel / global** | **09:30:45 / 09:31:14** | **17.30**–18.03 | **16.30**–18.03 | ❌ — selisih 1 jam; durasi "±92 menit" (09:30:45→11:03:03) cocok dengan **16.30**, jadi "17.30" salah tulis (G3I-04) |
| S6 released | 11:03:03 / 11:03:07 | 18.03 | 18.03 | ✅ |
| S7 | — | 18.06–18.11 | (11:06–11:11) | ✅ (setelah kill switch dilepas) |
| S8 v4 / v5 | 11:14:57 / 11:18:09 | 18.15 / 18.18 | 18.14.57 / 18.18 | ✅ |
| SESUDAH | 11:19:16 | 18.19 | 18.19 | ✅ |
| Riwayat commit berkas bukti | 70432a1 S1 08:47, 1bb3da6 S5 09:28, b4ad685 S6 11:05, 8b16317 S8 11:19 (UTC) | — | — | ✅ urutan commit sesuai urutan kejadian |

Catatan lain atas berkas bukti:
- Kueri yang dipakai **berbeda dari rencana §6**: ada baris tambahan (`pesan_keluar_status …`, `inbound … processed/quarantined`, `audit_sesi …`). Penambahan wajar, tetapi teks kuerinya tidak dilampirkan sehingga tidak dapat diulang persis. Catatan S6 "entri audit saat menyala (sebelum 10:00 UTC) tidak tercakup filter" bertentangan dengan jendela 3 jam rencana §6 — menunjukkan kueri ad-hoc dengan jendela lain (G3I-04).
- P2 menyatakan "audit `feature_flag.changed` +1", tetapi baris itu **tidak muncul** di baseline final (jendela 04:53–07:53 UTC); bila benar, flag dinyalakan antara 02:03–04:53 UTC. Tidak dapat diverifikasi dari bukti.
- §0, §4, §5 **baru dimasukkan 3 Des** (commit `9b5d809`), sesudah commit pencatatan keputusan pemilik (`2ef9cfd`), dengan keterangan "skrip penyunting gagal tanpa galat" pada 28 Nov. Isinya konsisten secara internal (tabel di atas), tetapi tidak ada artefak mentah (keluaran `psql` asli) — lihat G3I-02.

---

## 5. Hasil pencarian aktif

| Yang dicari | Hasil | Bukti |
|---|---|---|
| Izin hanya di UI, bukan server | **Tidak ditemukan.** Semua rute `/api/v1/conversations/*`, `/inbox/*`, `/quick-replies/*`, `/media/*` memakai `apiFull` dan memanggil `getConversationForAction`/`perms.can` di server; test arsitektur menegakkan pembungkus | `src/modules/conversations-messages/access.ts`; `src/modules/inbox/actions.ts`; `src/modules/inbox/quick-replies.ts` |
| Kirim otomatis tanpa periksa ulang status/kill switch | **Tidak ditemukan** pada `1d63982`: titik komit memeriksa kill switch, AI Aktif, versi, kelayakan, jendela, penerima; `preSend` memeriksa kill switch lagi tepat sebelum Meta. Kekurangan kecil: umur pesan tidak diperiksa ulang (G3I-06) | `src/modules/automation/jobs.ts` (`runAutomationJob`) |
| History/echo/duplikat memicu otomatisasi | **Tidak ditemukan.** Outbox hanya ditulis di cabang `message` bila `automationEligible` (waktu terbukti ≤ 10 menit); echo/history tidak pernah menulis outbox; duplikat → `noop`; job unik `(kind, trigger_message_id)` | `ingest.ts` cabang `message`/`echo`; `outbox.ts`; `automation/index.ts` |
| Retry pada hasil kirim tidak pasti | **Tidak ditemukan.** `executeSend` memanggil Meta tepat sekali; timeout/jaringan/5xx → `belum_pasti`; job yang galat setelah pesan tercatat ditolak ulang oleh kunci `job-<id>` (`sudah_dikirim_sebelumnya`) | `send.ts` `executeSend`, `classifyFailure`; `jobs.ts` |
| Rahasia / data pelanggan di repo & bukti | **Tidak ditemukan** rahasia (gitleaks + scan). Bukti memakai ≤ 6 digit terakhir. **Catatan privasi:** teks bebas catatan pengalihan disimpan di `audit_log` (G3I-01) | Bagian 1; `actions.ts` `transferConversation` |
| Perubahan kontrak inti tanpa ADR | **Tidak ditemukan** | Bagian B3 |
| Test regresi dihapus/di-skip/dilemahkan | **Tidak ditemukan** | Bagian B1 |
| Klaim terhubung/lulus/aktif tanpa bukti nyata | UI menampilkan "AI disiapkan — agent belum terhubung" (S8; `connected: false` di `list.ts`). Berkas bukti konsisten memakai "pengamatan pelaksana; penilaian akhir = auditor". **Namun** laporan tahap-3 masih menyatakan "tidak ada uji nyata" (kebalikan: kurang klaim, bukan lebih) | G3I-03 |
| Asumsi D-xx dilaporkan sebagai keputusan final | **Tidak ditemukan** arah ini. Yang ditemukan arah sebaliknya: keputusan final (D-05/D-16/D-22) masih dilabeli ASUMSI di laporan dan komentar kode | G3I-08 |

---

## 6. Daftar temuan

| ID | Prioritas | Temuan | Dampak | Bukti | Langkah reproduksi | Tindakan usulan | PJ | Status |
|---|---|---|---|---|---|---|---|---|
| **G3I-01** | **Sedang** | Teks bebas **catatan pengalihan** (`note`, ≤ 300 karakter) hanya disimpan di metadata `audit_log` `conversation.transferred`, dan ditampilkan di panel aktivitas. Berbeda dengan `addNote` yang sengaja **tidak** memasukkan isi catatan ke audit | Staf dapat mengetik data pelanggan (nama, nomor, keluhan) yang lalu tersimpan permanen di tabel **append-only** — tidak dapat dihapus atas permintaan subjek data (UU PDP, D-18) dan melanggar semangat AGENTS §9 "audit log tidak menyimpan isi chat"; catatan pengalihan juga tidak masuk tabel `conversation_notes` | `src/modules/inbox/actions.ts` `transferConversation` (`metadata: { … note: p.note?.slice(0, 300) … }`), sama pada `1d63982` dan `c56310b`; test `tahap3-routing-reply.test.ts` ±baris 127 **mengasersikan** `note` ada di metadata audit; S3 staging memakai catatan ini | 1) Alihkan percakapan dengan `POST /api/v1/conversations/{id}/transfer` body `{teamId, note:"<teks uji>", expectedVersion}`. 2) `select metadata from audit_log where action='conversation.transferred'` → teks catatan tampil utuh | Simpan catatan pengalihan sebagai `conversation_notes` (append-only tetapi berada di domain data percakapan yang ikut kebijakan retensi/hapus) dan audit hanya panjang/ada-tidaknya; perubahan perilaku + test lewat ADR (test `@tahap-3` yang ada perlu diubah dengan ADR, bukan dihapus). Periksa baris staging yang sudah ada | Pembangun / Pemilik (D-18) | Terbuka |
| **G3I-02** | **Sedang** | **Integritas & independensi bukti nyata**: (a) §0/§4/§5 dimasukkan 3 Des (commit `9b5d809`), 5 hari setelah uji dan **sesudah** commit keputusan pemilik `2ef9cfd`; (b) keluaran kueri SESUDAH tidak disertai artefak mentah — hanya salinan yang ditulis ulang sesi AI; (c) seluruh pengamatan UI dilakukan satu orang (pemilik) mengoperasikan dua akun admin, dipandu sesi AI pembangun; (d) konfirmasi tidak menyentuh Admisi/Hotline/Halo AI hanya "dinyatakan pemilik" | Hasil "terbukti nyata" bergantung pada kepercayaan terhadap satu pelaksana dan satu penyalin; auditor tidak dapat memverifikasi ulang angka di §4 | `git log -- docs/reports/bukti/gate-3-uji-nyata-2026-11-28.md`; `git diff 5609db7 9b5d809` | Lihat perintah `git` di kolom bukti | Untuk gate berikut: lampirkan keluaran `psql` mentah (tersamar) dengan hash/stempel waktu saat uji, satu penguji per peran bila memungkinkan, dan bukti konfigurasi Meta (daftar subscription aplikasi TE-One & bahwa aplikasi Halo AI tidak berubah) dalam bentuk tangkapan layar tersamar | Pemilik / pelaksana | Terbuka |
| **G3I-03** | **Sedang** | `docs/reports/tahap-3.md` **usang** terhadap commit yang diaudit dan uji nyata (lihat A1): angka test, CI, "NYATA: tidak ada", status CCP, label ASUMSI, tanpa rencana B8 | Pemilik/rapat gate dapat membaca status yang salah; melanggar format §12 (butir 3, 4, 5, 6, 8) | `docs/reports/tahap-3.md` §1, §3, §4.2, §5, §8.1, §10 vs Bagian 1 dan `docs/decisions.md` | Bandingkan §4.1 laporan (368 test) dengan `npm run test:report` pada `1d63982` (551) | Perbarui laporan: commit `1d63982` + CI run 46089553348, angka aktual, tabel CCP nyata/simulasi dari berkas bukti, status D-xx, rencana kembali | Pembangun | Terbuka |
| **G3I-04** | Rendah | Kesalahan jam & kueri di berkas bukti: S6 tertulis **17.30** WIB padahal 09:30:45 UTC = **16.30** WIB; catatan S6 tentang "filter sebelum 10:00 UTC" tidak sesuai jendela 3 jam rencana; teks kueri tambahan tidak dilampirkan | Mengurangi keterlacakan; tidak mengubah kesimpulan S6 | Berkas bukti §3 baris S6; rencana §6 | — | Koreksi tertulis (bukan penghapusan) di berkas bukti; lampirkan kueri yang benar-benar dipakai | Pelaksana | Terbuka |
| **G3I-05** | Rendah | S5 menyatakan "job otomatisasi **dibatalkan**" saat AI dinyalakan; menurut kode, dengan `ai_simulation` mati **tidak ada job dibuat sama sekali** (`automation_jobs=0` cocok dengan "tidak dibuat") | Deskripsi mekanisme keliru; kesimpulan keamanan tetap benar | `src/modules/automation/index.ts` `handleCustomerMessage` (`if (!(await isFeatureEnabled("ai_simulation"))) return;`) | — | Koreksi kalimat di berkas bukti | Pelaksana | Terbuka |
| **G3I-06** | Rendah (PLAUSIBLE, dari pembacaan kode) | Batas umur pesan 10 menit (`automationEligible`, D-26) **hanya** dinilai saat ingest. Titik komit job (`runAutomationJob`, dan `ai-reply` di main) memakai `evaluateEligibility` yang **tidak** memeriksa umur terhadap waktu sekarang. Bila pengiriman outbox tertunda lama (proses mati setelah commit ingest + worker tidak berjalan), job dapat dibuat dan dijalankan untuk pesan yang sudah jauh lebih tua dari 10 menit | Bertentangan dengan semangat kontrak #4/#6 dan D-26 (pesan terlambat tidak diproses otomatis) pada kondisi gangguan; di Tahap 3 hanya simulasi, tetapi pola diwarisi Tahap 4 | `src/modules/conversations-messages/eligibility.ts`; `ingest.ts` (`automationEligible(proven, now)`); `outbox.ts` (backoff, lease); `src/modules/automation/jobs.ts` | Uji yang diusulkan (belum dijalankan auditor — auditor tidak menulis test): tulis baris outbox `pending` untuk pesan dengan `provider_ts` 1 jam lalu dan AI Aktif + `ai_simulation` menyala, jalankan `dispatchOutbox()` → amati apakah job dibuat/terkirim | Tambahkan pemeriksaan umur (`now − provider_ts ≤ AUTOMATION_MAX_AGE_MS`) di titik komit dan/atau saat membuat job; ragu → tandai tinjau — lewat ADR, karena kontrak inti #4/#6 dibekukan sejak keputusan Gate 3 (3 Des) | Pembangun | Terbuka |
| **G3I-07** | Rendah | Tidak ada rencana tertulis kembali ke `tahap-2-diterima-terbatas` (B8); migrasi `0004`/`0005` forward-only membuat rollback image saja tidak cukup | Bila Tahap 3 harus dibatalkan, langkah belum jelas | Bagian B8 | — | Tulis rencana: (a) tetap pada skema baru dengan flag `inbox` mati (perilaku Tahap 2), atau (b) restore backup titik-kembali pra-`0004`; sebut PIC dan waktu | Pembangun / Pemilik | Terbuka |
| **G3I-08** | Rendah | Label keputusan usang: D-05/D-16/D-22 ditulis **ASUMSI** di laporan dan komentar kode (`ingest.ts` "D-05 (ASUMSI…)", `actions.ts` "D-22, ASUMSI") padahal **Diputuskan 26 Nov** | Membingungkan status keputusan; arah kesalahan aman (kurang klaim) | `docs/decisions.md` D-05/D-16/D-22; `docs/reports/tahap-3.md` §10 | — | Perbarui label saat laporan diperbarui | Pembangun | Terbuka |
| **G3I-09** | Rendah | Deviasi P6: dua admin uji tanpa 2FA | Sesuai aturan produk (2FA wajib hanya Super Admin); tidak memengaruhi uji izin | Berkas bukti §1a | — | Diterima auditor; pertimbangkan 2FA untuk semua admin yang memegang `chat.reply` di production (keputusan pemilik) | Pemilik | Diterima (catatan) |

Temuan dari pembangun/pelaksana yang **dikonfirmasi** auditor sebagai masih relevan pada `1d63982`: G3-T01 (penolakan webhook tidak teramati — di `main` sudah ada `webhook-log.ts` + `tahap3-webhook-log.test.ts`, 15 test `@tahap-3` tambahan; auditor tidak menilai kecukupan perbaikannya di staging), G3-T02 (peran tanpa cakupan efektif), T3-F11 (pesan AI yang sudah ke Meta tidak dapat ditarik — diterima, UI jujur).

---

## 7. Regresi Tahap 3 pada `main` (`c56310b`)

- Seluruh 101 test Vitest `@tahap-3` dan 3 E2E `@tahap-3` **lulus**; baseline naik 86 → 101 (tambahan dari G3-T01 log webhook), tidak ada yang turun.
- Tidak ada test `@tahap-3` yang dihapus, di-skip, atau dilemahkan sejak `1d63982` (Bagian B1). Perubahan satu-satunya bersifat isolasi data test.
- Modul inti Tahap 3 berubah aditif (Bagian B3). Tidak ditemukan regresi perilaku pada jalur kill switch, status AI, atau kirim manual.

---

## 8. Rekomendasi: **LANJUT TERBATAS**

Alasan berbasis bukti:
1. **Tidak ada temuan kritis atau tinggi.** Seluruh verifikasi otomatis (lint, typecheck, guard, secret scan + gitleaks seluruh riwayat, build, 551/1285 Vitest, E2E, drill) lulus pada **kedua** commit, dijalankan sendiri oleh auditor; CI GitHub hijau pada keduanya.
2. **Bagian yang dapat diuji nyata tanpa otomatisasi terbukti nyata** (dengan catatan independensi G3I-02): visibilitas per channel (3.1, sebagian), akses pengalihan terbatas (3.2), kirim manual tanpa duplikat (3.5), echo HP → AI Off (3.7, sebagian), kill switch tidak lepas sendiri (3.6, sebagian). Angka SEBELUM/SESUDAH konsisten dengan S1–S8; satu kesalahan jam WIB (S6) tidak mengubah kesimpulan.
3. **Inti otomatisasi (3.3, 3.4, 3.6, G8) baru terbukti simulasi**, dan memang tidak dapat dibuktikan nyata sebelum ada pengiriman otomatis nyata (Tahap 4). Karena itu LANJUT penuh belum memenuhi syarat ("semua CCP lulus dan bukti nyata tersedia").
4. **TAHAN tidak diperlukan**: temuan sedang (G3I-01 privasi audit, G3I-02 integritas bukti, G3I-03 laporan usang) tidak membuat batas kritis CCP terlampaui dan dapat ditutup paralel.

Syarat yang diusulkan untuk LANJUT TERBATAS (diputuskan pemilik):
- Sebelum AI menjawab pelanggan nyata (`ai_answers`/Tahap 4 nyata): jalankan **G3/G5/G8 nyata** dengan nomor uji — ambil alih saat job AI menunggu, aktivasi ulang dengan pesan lama vs baru, kill switch global/channel/fitur menghentikan kirim otomatis < 1 menit — dan tutup **G3I-06**.
- Tutup **G3I-01** (catatan pengalihan keluar dari audit log) sebelum data pelanggan asli masuk staging/production.
- Perbarui laporan Tahap 3 (**G3I-03**, **G3I-08**) dan tulis rencana kembali (**G3I-07**) sebelum tag `tahap-3-diterima`.
- Untuk uji nyata berikutnya: lampirkan keluaran kueri mentah tersamar dan bukti konfigurasi Meta (**G3I-02**).

---

## 9. Perbedaan dengan audit sebelumnya

*(Ditulis setelah bagian 1–8 selesai, sesudah membaca `docs/gates/gate-3.md` dan `docs/gates/audit-ulang-gate-3-2026-11-28.md`.)*

**Setuju:**
- **Rekomendasi LANJUT TERBATAS** (audit ulang 28 Nov; keputusan pemilik 3 Des): sama. Alasannya juga sama: 3.3 dan penghentian kirim otomatis pada 3.6/G8 baru terbukti simulasi.
- **Hasil verifikasi otomatis pada `1d63982`**: audit ulang mencatat 551 test (`@tahap-1` 182, `@tahap-2` 258, `@tahap-3` 86, `@tahap-4` 25) dan CI run 46089553348 hijau. Auditor mendapat angka yang **sama persis** dari run sendiri. Auditor juga menambahkan gitleaks lokal (sebelumnya hanya dirujuk ke CI) dan menjalankan ulang semuanya pada `main` `c56310b`.
- **Konsistensi §2b ↔ §4 ↔ S1–S8** (pemeriksaan G3-B01, 3 Des): setuju, cocok. Auditor juga memeriksa `pesan_total`, audit `conversation.ai_changed`=4, dan `inbound status`.
- **Kesalahan jam S6** (17.30 → seharusnya 16.30 WIB): ditemukan sendiri oleh auditor dan sama dengan catatan 3 Des. Dicatat di sini sebagai G3I-04 karena berkas bukti belum dikoreksi.
- **Deviasi P6** (admin uji tanpa 2FA; satu penguji memegang dua akun): diterima, seperti audit ulang.

**Tidak setuju / berbeda (dengan bukti):**

| Butir | Audit sebelumnya | Audit ini | Alasan dan bukti |
|---|---|---|---|
| A1 laporan tahap | ✅ (27 Nov; tidak dinilai ulang 28 Nov) | ❌ | Laporan `docs/reports/tahap-3.md` tidak pernah diperbarui setelah uji nyata maupun untuk commit `1d63982`: 368 test vs 551 aktual, "NYATA: tidak ada", label ASUMSI untuk keputusan yang sudah Diputuskan (G3I-03, G3I-08). Ringkasan formulir pemilik "A 10/10" karena itu **terlalu tinggi**; menurut auditor 6/10. |
| 3.1 dan 3.7 | "nyata penuh" | nyata **sebagian** | 3.1 mencakup umpan realtime, media, dan panel lintas channel. Kontak uji hanya ada di **satu** channel, jadi pernyataan S4 "panel riwayat tidak bocor" tidak menguji kasus lintas channel yang sebenarnya. Untuk 3.7, bagian "event lama/duplikat tidak membalik status" tidak diuji nyata. |
| B5 Golden E2E | ✅ untuk G3 nyata | ⏳ | G3 mensyaratkan "AI Off pada chat itu" setelah admin membalas. Pada S2 AI **sudah Off sejak 26 Nov** (bukti S5 pra-langkah), sehingga transisi `admin_membalas` tidak teramati secara nyata. |
| B8 rencana kembali | ✅ (tag `tahap-1/2` ada) | ❌ | Tag memang ada (`git ls-remote`: `7f4577b`). Namun migrasi `0004`/`0005` bersifat forward-only, sehingga kembali ke tag itu bukan hanya soal tag. Langkahnya (flag mati vs restore backup) belum tertulis (G3I-07). |
| A7, A10 | ✅ | ⏳ | A7: konfirmasi Admisi/Hotline/Halo AI berupa pernyataan pemilik, tanpa bukti konfigurasi Meta. A10: `docs/jalur-0.md` masih "Dilaporkan (bukti belum terlampir)" dan merujuk staging `9c297d3`. |
| G3-B01 (kelengkapan bukti) | Tertutup setelah #45 | Tertutup secara isi, **catatan integritas** (G3I-02) | Isi §0/§4/§5 konsisten. Namun bagian itu dimasukkan 3 Des, sesudah commit keputusan pemilik `2ef9cfd`, tanpa artefak mentah, dan ditulis ulang oleh sesi AI yang memandu pelaksana. Audit 3 Des sudah menyebut angka §4 "tidak dapat diperiksa langsung"; audit ini menaikkannya menjadi temuan sedang agar praktik bukti diperbaiki untuk gate berikutnya. |
| Temuan baru | — | G3I-01, G3I-05, G3I-06 | Tidak ada di audit sebelumnya: catatan pengalihan tersimpan di audit log append-only (**sedang**, privasi/UU PDP); salah kalimat "job dibatalkan" di S5; umur pesan tidak dicek ulang di titik komit job. **Catatan untuk G3I-06:** kontrak inti #4/#6/#7 sudah **dibekukan** sejak keputusan 3 Des, jadi perbaikannya wajib lewat ADR dan regresi penuh (AGENTS §6). |
| Tag `tahap-3-diterima-terbatas` | Dapat dibuat setelah #45 di-merge | Belum ada | `git ls-remote --tags origin` per 4 Des hanya menampilkan `tahap-1-diterima` dan `tahap-2-diterima-terbatas`. Backup titik-kembali staging untuk Gate 3 juga belum tercatat. |
