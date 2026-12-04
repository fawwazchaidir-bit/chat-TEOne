# ADR-0029 — Catatan pengalihan keluar dari audit log; batas umur pesan dicek ulang di titik komit

- **Status:** Diterima untuk implementasi (4 Des 2026); menunggu audit independen sebelum merge.
- **Temuan asal:** G3I-01 (sedang, privasi/UU PDP) dan G3I-06 (rendah, PLAUSIBLE) dari `docs/gates/audit-gate-3-sesi-terpisah-2026-12-04.md`; perintah: `docs/prompts/perintah-developer-tindak-lanjut-audit-gate-3.md` §2.
- **Mengubah kontrak yang dibekukan:** kontrak inti **#4** (kelayakan pesan untuk otomatisasi) dan **#6** (pemeriksaan ulang sebelum kirim otomatis) — dibekukan sejak keputusan Gate 3 (3 Des 2026; AGENTS §6, §10.6). Kontrak **#7** (kill switch) **tidak** diubah.
- **Asumsi/keputusan yang dipakai:** D-26 (pesan terlambat ditandai "perlu ditinjau"; **Diputuskan 28 Nov 2026**), D-22 (pengalihan di percakapan yang sama; **Diputuskan 26 Nov 2026**), D-18 (retensi; staging **Diputuskan**, production **final setelah tinjauan hukum**). `AUTOMATION_MAX_AGE_MS` = 10 menit tetap asumsi teknis yang dinyatakan D-26.

## 1. Konteks

### G3I-01 — catatan pengalihan di audit log
`transferConversation` (`src/modules/inbox/actions.ts`) menulis teks bebas `note` (≤ 300 karakter) ke metadata audit `conversation.transferred`. `audit_log` bersifat append-only bagi aplikasi (AGENTS §9: tidak menyimpan isi chat), sehingga teks yang mungkin memuat nama, nomor, atau keluhan pelanggan **tidak dapat dihapus** atas permintaan subjek data (UU PDP; D-18). Bandingkan `addNote`, yang sudah benar: audit hanya mencatat `length`, isi masuk `conversation_notes`.

### G3I-06 — umur pesan hanya dinilai saat ingest
Batas umur 10 menit (`AUTOMATION_MAX_AGE_MS`, `automationEligible`, D-26) hanya dinilai di `ingest.ts` saat pesan diterima. `evaluateEligibility` (`eligibility.ts`) — dipakai di pembuatan job dan di **titik komit** — tidak memeriksa umur pesan terhadap waktu sekarang. Bila outbox atau worker tertunda lama (proses mati setelah commit ingest, worker berhenti, jeda channel, backoff), job tetap bisa dibuat dan dikirim untuk pesan yang jauh lebih tua dari 10 menit. Itu bertentangan dengan D-26 dan kontrak #6 (pemeriksaan ulang kondisi **terbaru** tepat sebelum kirim).

## 2. Keputusan

### 2.1 G3I-01
1. Catatan pengalihan (bila ada, setelah `trim`, tidak kosong) disimpan sebagai **satu baris `conversation_notes`** pada percakapan itu, **dalam transaksi yang sama** dengan pengalihan: pengalihan gagal (versi kedaluwarsa, tim tidak valid, tim sama) ⇒ tidak ada baris catatan dan tidak ada audit sukses. Penulis = pengguna yang mengalihkan; `channel_id` = channel percakapan.
2. Metadata audit `conversation.transferred` memuat **hanya** `fromTeamId`, `toTeamId`, `strayLead`, `version`, dan **`noteLength`** (0 bila tanpa catatan). **Tanpa teks.** Tidak ada audit `conversation.note_added` terpisah untuk catatan ini (satu aksi = satu entri, seperti sebelumnya).
3. Panel aktivitas (`getConversationDetail`) sudah hanya memuat `action/actor/result/at` dari audit (tidak membaca teks); tidak perlu perubahan. Catatan tampil lewat daftar catatan percakapan (`listConversationMessages`), yang memeriksa akses percakapan di server: **tim tujuan pengalihan** (akses atas percakapan itu, D-22) dapat membacanya; tim lain di channel yang sama **tidak**.
4. Catatan masuk `conversation_notes`, jadi mengikuti **domain data percakapan** (retensi/penghapusan atas permintaan mengikuti D-18 untuk data percakapan), bukan audit log. **Batas jujur:** tabel `conversation_notes` sengaja append-only (trigger `te_notes_immutable`, migrasi 0005), dan job retensi/penghapusan untuk tabel Tahap 3 **belum ada** (G3-A05/T3-F07, terbuka). Perbaikan ini memindahkan teks ke tempat yang **dapat** dihapus lewat prosedur penghapusan data percakapan yang sah; prosedur itu sendiri tetap harus dibuat (G3-A05) dan harus menangani trigger append-only seperti untuk `conversation_ai_events`. ADR ini tidak mengklaim penghapusan sudah tersedia.
5. **Tanpa feature flag** (pengecualian AGENTS §10.4): ini perbaikan privasi atas fitur yang sudah diterima (flag `inbox` tetap menggerbangi seluruh jalur seperti sebelumnya). Menyalakan flag baru justru membiarkan perilaku lama (teks di audit) tetap aktif di staging, yang ingin dihentikan.
6. **Tanpa migrasi** (tabel dan kolom sudah ada).

### 2.2 G3I-06
1. **`evaluateEligibility`** (murni; `now` tetap parameter) menolak pesan dengan `now − providerTs > AUTOMATION_MAX_AGE_MS` dengan alasan baru **`terlalu_lama`** dan `review: true`. Aturan memakai fungsi yang sama dengan ingest (`automationEligible`), jadi satu sumber kebenaran: tepat 10 menit **masih layak**; 10 menit + 1 ms **tidak layak**. `providerTs` di masa depan ≤ +5 menit (toleransi jam) tetap layak; > +5 menit tetap `waktu_tidak_terbukti`.
2. **Urutan pemeriksaan:** … `waktu_tidak_terbukti` → `sebelum_batas` → **`terlalu_lama`**. Pesan yang sudah ≤ batas aktivasi tetap dilaporkan `sebelum_batas` (`review: false`), bukan `terlalu_lama`, sehingga perilaku test lama tidak berubah.
3. **Ukuran umur = waktu provider (`providerTs`)**, bukan waktu diterima server — sama dengan ingest (`provenCustomerTime`) dan D-26, dan satu-satunya waktu yang terbukti dari sisi pelanggan. Waktu terima server tidak dipakai karena akan "meremajakan" pesan yang tertahan di antrean provider.
4. **Semua pemanggil** pada pembuatan job dan titik komit mengirim `now` dari **jam server saat itu**: `automation/index.ts` (`handleCustomerMessage`), `automation/jobs.ts` (titik komit `runAutomationJob`, di dalam transaksi `FOR UPDATE` yang sama; `now` diambil di dalam transaksi), `automation/ai-reply.ts` (`createAiReplyJob`; `checkPreconditions` sudah menerima `now` dan dipanggil dua kali — sebelum model dan di titik komit, masing-masing dengan `now()` terbaru).
5. **Akibat penolakan karena umur:** **tidak kirim, tidak retry** (job `dibatalkan`, `status_reason = tidak_layak:terlalu_lama`, teraudit lewat `automation.job_cancelled` dengan alasan teknis tanpa isi chat) dan percakapan ditandai **"perlu ditinjau"** memakai alasan D-26 yang sudah ada (`pesan_terlambat`), hanya bila AI Aktif dan tanda belum ada (predikat sama dengan penandaan di ingest; tanda yang sudah ada tidak ditimpa). Penandaan memakai executor yang sama dengan pemeriksaan (di titik komit: di dalam transaksi, ikut commit).
6. **Pilihan: tandai tinjau saja** (usulan default perintah ini). **Tidak** memicu eskalasi otomatis ke tim (`holdForAdmin`) saat AI Aktif di Tahap 4: pesan yang sudah terlambat adalah kasus yang D-26 sudah putuskan untuk ditinjau manusia lewat penanda di inbox; eskalasi dengan pesan pengantar ke pelanggan justru akan **mengirim** sesuatu pada pesan yang sudah dinyatakan terlalu tua. Bila pemilik ingin eskalasi, itu keputusan terpisah (ADR baru).

### 2.3 Margin latensi (bahwa jawaban sah tidak ikut tertolak)
Batas 10 menit dibandingkan dengan latensi pipeline pada konfigurasi bawaan (nilai dari kode/`env`, bukan pengukuran produksi):
| Komponen | Batas atas dari konfigurasi |
|---|---|
| Jeda balasan `AI_REPLY_DELAY_MS` | bawaan **0**; rentang yang diizinkan sampai 600 000 ms |
| Antrean/worker | pemeliharaan worker tiap 60 dtk (`MAINTENANCE_INTERVAL_MS`) bila job tidak berjalan sebaris |
| Panggilan model (`OPENROUTER_TIMEOUT_MS`) | bawaan 30 dtk; sampai 2 panggilan (jawaban + perbaikan gaya) |
| Penjaga keluaran, brief, tautan | kode lokal, milidetik |
| Panggilan Meta (`META_HTTP_TIMEOUT_MS`) | bawaan 10 dtk (terjadi **setelah** titik komit, tidak terkena pemeriksaan umur) |

Jalur normal: detik sampai di bawah ±2 menit — jauh di bawah 10 menit. **Peringatan operasional:** `AI_REPLY_DELAY_MS` dapat dikonfigurasi sampai 10 menit; nilai mendekati itu membuat jawaban **selalu** tertolak karena umur. Itu perilaku yang diinginkan D-26 (jawaban otomatis yang terlalu lambat tidak boleh terkirim), tetapi operator harus menyetel jeda ≪ 10 menit. Jeda channel (pause otomatisasi) lebih panjang dari ±10 menit sengaja berakibat sama. Perubahan batas maksimum env tidak dilakukan di ADR ini.

## 3. Test yang berubah / ditambah dan alasannya
**Asersi lama yang diubah (1), hanya lewat ADR ini:**
- `tests/integration/tahap3-routing-reply.test.ts` (`@tahap-3`, pengalihan antartim, ±baris 128): semula mengasersikan `note: "ini lead Admisi"` ada di metadata audit `conversation.transferred`. Diubah menjadi: metadata **tidak** memuat teks catatan, `noteLength` sama dengan panjang catatan, dan catatan ada di `conversation_notes` milik percakapan itu. Alasan: perilaku itu sendiri adalah temuan G3I-01. Asersi lain di test itu (404 untuk percakapan lain, deny menang, `strayLead`, versi) **tidak diubah**.

**Test lama lain:** tidak ada yang dihapus, di-skip, atau dilemahkan. Jumlah test per tag hanya naik.

**Test baru:**
- `@tahap-3` G3I-01: penanda unik di catatan pengalihan **tidak muncul** di `JSON.stringify` seluruh `audit_log`; tim tujuan membaca catatan dan tim lain di channel yang sama tidak; pengalihan gagal (versi kedaluwarsa) ⇒ 0 baris catatan dan 0 audit sukses; tanpa catatan ⇒ `noteLength` 0 dan 0 baris.
- `@tahap-3` G3I-06 (unit): tepat 10 menit layak; 10 menit + 1 ms `terlalu_lama` (`review: true`); `now` sebelum `providerTs`; urutan terhadap `sebelum_batas`.
- `@tahap-3` G3I-06 (integrasi): baris outbox `pending` untuk pesan `providerTs` 1 jam lalu, AI Aktif, `ai_simulation` menyala, `dispatchOutbox()` ⇒ 0 job terkirim, 0 panggilan Graph, percakapan ditandai tinjau (langkah reproduksi auditor); job simulasi yang dibuat saat segar lalu dijalankan setelah batas lewat ⇒ dibatalkan di titik komit.
- `@tahap-4` G3I-06: job `ai_reply` dibuat saat pesan segar, lalu waktu dimajukan melewati batas sebelum titik komit ⇒ tidak kirim, tanpa retry, model tidak dipanggil ulang, ditandai tinjau.
- **Uji mutasi** (dicatat di `docs/reports/tahap-3-g3i-01-06.md`): menghapus pemeriksaan umur, atau mengembalikan `note` ke metadata audit, harus membuat test di atas gagal.

## 4. Dampak data staging
- **Baris audit lama** `conversation.transferred` yang sudah memuat `note` (termasuk S3, 28 Nov) **tidak diubah** — audit log append-only bagi aplikasi. Jumlahnya dihitung dengan kueri baca-saja (tanpa menampilkan isi) dan dicatat di laporan PR; data itu sintetis (S3). Pembersihan, bila dikehendaki pemilik, adalah prosedur DBA di luar aplikasi dan **keputusan pemilik** (dibiarkan atau dibersihkan).
- Production belum punya data; tidak ada migrasi data.
- Percakapan yang ditandai `pesan_terlambat` oleh pemeriksaan umur memakai kolom `review_flag` yang sudah ada.

## 5. Cara kembali
Kedua perubahan adalah perubahan kode tanpa migrasi: kembali = `git revert` PR-B dan sebar ulang image. Efek samping yang tidak dapat dibalik: catatan pengalihan yang sudah disimpan ke `conversation_notes` tetap ada (append-only); penandaan tinjau yang sudah dibuat tetap sampai ditinjau manusia. Kembali ke perilaku lama **mengembalikan** temuan G3I-01 dan G3I-06, jadi hanya dilakukan bila ada regresi serius dan dicatat sebagai temuan terbuka.

## 6. Konsekuensi dan risiko
- Pesan sah yang tertahan > 10 menit (gangguan, jeda panjang) tidak akan dijawab otomatis dan muncul sebagai "perlu ditinjau" — sesuai D-26, bukan kerugian tersembunyi.
- Jam server yang melompat maju dapat menolak pesan segar; `now` selalu dari jam server dan penolakan gagal-aman (tidak kirim).
- Karena kontrak #4/#6 berubah, seluruh regresi `@tahap-1`…`@tahap-4`, E2E G3/G5/G8 simulasi, dan `verify-all` dijalankan penuh (AGENTS §10).

## 7. Tindak lanjut review independen PR #49 (4 Des 2026)
Review kritis oleh agen terpisah (bukan audit gate) menemukan hal berikut; yang bertanda **diperbaiki** sudah masuk PR ini.
- **T1 (sedang) — diperbaiki:** pesan pengantar eskalasi (`sendIntro`) adalah pengiriman otomatis ke pelanggan, tetapi tidak menilai umur. Model yang lambat lalu keluarannya ditolak penjaga (`tahan`) dapat membuat pengantar terkirim untuk pesan > 10 menit. Kini `sendIntro` menilai umur **pesan pemicu job** (via `ai_escalations.job_id` → `automation_jobs.trigger_message_id`) di dalam transaksi sebelum pesan dicatat: `terlalu_lama` ⇒ pengantar dilewati (`intro_skipped`), **fail-closed** bila pesan pemicu tak terbukti (`pesan_pemicu_tidak_terbukti`). Eskalasi internal (AI Off, routing, notifikasi staf) tetap berlaku; hanya pesan ke pelanggan yang ditahan. Eskalasi `senyap` tidak lewat jalur ini (hanya `kind='eskalasi'` dari job). Fixture `manualEscalation` di tes kini menaut ke job pemicu seperti produksi (asersi lama tidak diubah).
- **T2 (sedang) — diperbaiki:** jalur `createAiReplyJob` (dipakai produksi Tahap 4 saat `ai_answers` menyala) kini punya tes outbox tertunda + pesan 1 jam + kontrol pesan segar; mutasi (cabut penandaan tinjau) terbukti membuat tes gagal.
- **T3 (rendah) — diperbaiki:** di titik komit `ai-reply`, `now` kini dievaluasi **setelah** kunci baris didapat (`checkPreconditions` menerima fungsi jam), sama seperti `jobs.ts`. Sisa celah yang diakui: antrean rate limiter (≤ 2 dtk) dan HTTP Meta terjadi setelah titik komit dan tidak dinilai umur (§2.3).
- **T4 (rendah) — sebagian:** teks UI untuk `pesan_terlambat` disesuaikan karena kini punya dua sebab (terlambat tiba ATAU tertahan di sistem). **Belum dibuat:** alasan terpisah untuk membedakan keduanya. Perubahan perilaku yang tercatat di sini: pesan lama sebelum penempatan agent kini ikut menandai tinjau (sebelumnya diam); penanda dapat terpasang untuk pesan A yang lewat batas walau pesan B yang lebih baru sudah dijawab (false positive aman, tidak salah kirim). Pada jalur tanpa job tidak ada audit saat penanda tidak dapat dipasang (sudah terisi/AI Off).
- **T5 (rendah) — diakui, belum diperbaiki:** `conversation_notes` append-only (trigger `te_notes_immutable`) dan belum ada job purge (G3-A05); untuk hak hapus UU PDP, G3I-01 baru memindahkan teks dari audit (yang append-only) ke tabel yang juga belum bisa dihapus lewat aplikasi — bedanya, catatan tersebut dapat dijangkau job retensi yang akan dibuat, sedangkan audit tidak. Status G3I-01 karena itu: **terbukti simulasi; retensi/penghapusan belum dibuat**.
- **T6 (rendah) — di luar lingkup, dicatat:** pola teks bebas ke audit append-only juga ada di `integration.uncertain_resolved` (`note` ≤300), `integration.history_sync_resolved` (`catatan` ≤500), `ai_budget.resolved` (`note` ≤200), dan alasan kill switch (`reason`). Semuanya catatan operasional (bukan isi chat); perlu keputusan pemilik apakah dibatasi serupa.
- Rujukan menggantung: `docs/prompts/perintah-developer-tindak-lanjut-audit-gate-3.md` ada di PR #47 (belum di `main` saat review ini).
