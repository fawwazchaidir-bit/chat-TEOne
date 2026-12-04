# Laporan: tindak lanjut audit Gate 3 — PR-B (G3I-01 dan G3I-06)

> Rujukan prompt: `docs/prompts/perintah-developer-tindak-lanjut-audit-gate-3.md`. Keputusan teknis: `docs/adr/0029-catatan-pengalihan-dan-umur-pesan-di-titik-komit.md`.
> Pembangun tidak mengaudit pekerjaannya sendiri: bagian "Kesimpulan" di bawah adalah **pengamatan pembangun**, bukan keputusan gate.

## 1. Ringkasan hasil
- **G3I-01 (privasi):** teks catatan pengalihan tidak lagi masuk `audit_log`. Teks disimpan sebagai **catatan internal percakapan itu** (`conversation_notes`, append-only) dalam transaksi yang sama; audit `conversation.transferred` hanya memuat `noteLength`.
- **G3I-06 (umur pesan):** umur pesan (batas 10 menit, D-26) kini dinilai **ulang** oleh `evaluateEligibility` (`terlalu_lama`) di pembuatan job (outbox/subscriber) dan di titik komit (`checkPreconditions` / `runAutomationJob`), bukan hanya saat ingest. Pesan lewat batas: tidak ada job/balasan, percakapan ditandai tinjau `pesan_terlambat` (hanya bila AI Aktif dan belum ada tanda lain).
- Tidak ada perubahan kontrak inti §6 selain yang dicatat di ADR-0029 (kontrak #6 diperketat, tidak dilonggarkan). Tidak ada migrasi.

## 2. Repository, branch, commit
- Repo `fawwazchaidir-bit/chat-TEOne`, branch `tahap-3-g3i-01-06-privasi-umur-pesan` (dari `main`), PR terpisah dari PR-A (#48). Commit/tag: lihat PR. Tag `tahap-3-diterima-terbatas` **tidak** dibuat oleh pembangun.

## 3. Status fitur (istilah §4)
| Fitur | Status |
|---|---|
| Catatan pengalihan → `conversation_notes`, audit tanpa teks | **Terbukti simulasi** (DB nyata, mock Graph) |
| Pembersihan baris audit lama yang sudah memuat `note` di staging | **Belum dapat diuji** — sandbox tak punya akses staging; lihat §9 (G3I-01-T1) |
| Umur pesan di pembuatan job + titik komit + pengantar eskalasi | **Terbukti simulasi** (jam dimajukan lewat `now` injeksi dan `provider_ts` diubah; bukan uji dengan Meta nyata) |
| Job purge `conversation_notes` (retensi) | **Belum dibuat** (G3-A05, di luar lingkup PR ini) |

## 4. Hasil pengujian
Semua **simulasi** (PostgreSQL nyata lokal; Meta/AI di-mock). Tidak ada hasil "nyata".
- `npx vitest run` pada berkas yang disentuh: lulus. Penuh: `scripts/verify-all.sh` **11/11 langkah lulus** (lint, typecheck, guard nomor operasional, secret-scan lokal, gitleaks seluruh riwayat, npm-audit, build, Vitest 1305 lulus/0 gagal/0 dilewati, Playwright 13 lulus + 7 placeholder resmi "BELUM TERSEDIA", drill backup-restore). Dijalankan pada pohon kerja dengan perubahan PR ini di atas `c56310b` — dijalankan ulang setelah perbaikan review: 11/11 lulus, Vitest 1308 lulus/0 gagal/0 dilewati. Catatan jujur: percobaan pertama gagal 1 tes karena asersi G3I-01 memindai `audit_log` tanpa filter `object_id` (tabel tidak di-reset antar tes); diperbaiki di tes baru, bukan dilonggarkan.
- Tes baru (tag `@tahap-3`): `tests/integration/tahap3-g3i-01-catatan-pengalihan.test.ts` (4), `tests/unit/tahap3-eligibility-umur.test.ts` (9), 4 tes di `tests/integration/tahap3-killswitch-outbox.test.ts` (termasuk **reproduksi auditor**: outbox `pending` + pesan 1 jam + AI Aktif + `ai_simulation` → 0 job, 0 panggilan Graph, ditandai tinjau).
- Tes baru (tag `@tahap-4`): 6 tes di `tests/integration/tahap4-ai-reply.test.ts` (umur sebelum model; jam melewati batas SAAT model menjawab; kontrol 9 mnt 50 dtk; **pengantar eskalasi** > 10 menit, ujung-ke-ujung dan fail-closed [review T1]; **`createAiReplyJob` lewat outbox** dengan `ai_answers` menyala [review T2]).
- Satu asersi lama diubah **karena ADR-0029** (bukan pelemahan): `tests/integration/tahap3-routing-reply.test.ts` — dulu menegaskan `note` ada di metadata audit; kini menegaskan `noteLength`, teks TIDAK ada di audit, dan teks ada di `conversation_notes`.

### Tes mutasi (dijalankan pembangun, hasil aktual)
| Mutasi | Hasil |
|---|---|
| M1: cabut pemeriksaan umur di `evaluateEligibility` | **9 tes gagal** (4 unit, 3 outbox/titik komit, 2 ai-reply); tes kontrol dan tes lama lain tetap lulus |
| M2: tulis lagi `note` ke metadata audit | **4 tes gagal** (3 G3I-01, 1 routing-reply) |
| M3: cabut pemeriksaan umur di `sendIntro` | **2 tes gagal** (T1) |
| M4: cabut penandaan tinjau di `createAiReplyJob` | **1 tes gagal** (T2) |
Kode dipulihkan sesudah tiap mutasi; tes dijalankan ulang → lulus.

## 5. CCP
CCP 3.1–3.7 dan seluruh regresi `@tahap-1..4` dijalankan ulang lewat verify-all (lulus, simulasi). Bukti: `.verify/ringkasan.md` lokal (tidak di-commit).

## 6. Regresi: jumlah test (Vitest per tag, sebelum → sesudah)
| Tag | Sebelum | Sesudah |
|---|---|---|
| @tahap-1 | 186 | 186 |
| @tahap-2 | 258 | 258 |
| @tahap-3 | 101 | 118 (+17) |
| @tahap-4 | 740 | 746 (+6) |
| Vitest total | 1285 | 1308 |
`tests/baseline-counts.json` hanya dinaikkan (@tahap-3 101→118, @tahap-4 740→746).

## 7. Database dan migrasi
Tidak ada migrasi baru. Memakai tabel `conversation_notes` yang sudah ada (trigger `te_notes_immutable`).

## 8. Environment
Hanya development/sandbox. **Staging dan production tidak disentuh.** Tidak ada permintaan ke Meta nyata atau provider AI nyata.

## 9. Temuan
| ID | Prioritas | Uraian | Tindakan | PJ | Status |
|---|---|---|---|---|---|
| G3I-01 | tinggi | Teks catatan pengalihan di audit_log | Diperbaiki + tes + mutasi | pembangun | Selesai (simulasi); menunggu audit |
| G3I-01-T1 | sedang | Baris audit `conversation.transferred` lama di staging mungkin sudah memuat `note` (data uji sintetis S3) | **Pemilik memutuskan**: biarkan (data sintetis) atau bersihkan oleh DBA. Pemeriksaan baca-saja: `select id, created_at from audit_log where action='conversation.transferred' and metadata ? 'note';` Pembangun tidak bisa menjalankannya | pemilik/DBA | Terbuka — belum dapat diuji |
| G3I-06 | tinggi | Umur pesan hanya dicek saat ingest | Diperbaiki + tes + mutasi | pembangun | Selesai (simulasi); menunggu audit |
| G3I-06-N1 | rendah | `AI_REPLY_DELAY_MS` hingga 10 menit akan selalu membuat jawaban kedaluwarsa | Dicatat; jeda default jauh di bawah batas; jangan setel mendekati 10 menit | pemilik | Catatan |
| G3-A05 | sedang | Belum ada job retensi/purge `conversation_notes` | Di luar lingkup; masuk daftar tahap berikutnya | pembangun | Terbuka |

## 9a. Review independen PR #49 (agen terpisah, bukan audit gate)
Temuan T1 (sedang), T2 (sedang), T3 (rendah) **diperbaiki**; T4 sebagian (teks UI; alasan terpisah belum dibuat), T5/T6 dicatat jujur — rincian di ADR-0029 §7. Tidak ada temuan kritis. Klaim mutasi M1/M2 tidak diverifikasi ulang oleh reviewer (dijalankan pembangun).

## 10. Asumsi
D-26 (batas 10 menit dan tanda tinjau) dipakai apa adanya. D-22 (pengalihan antartim) tidak berubah. Lihat ADR-0029.

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Guard nomor operasional lulus di verify-all; diff PR tidak menyentuh konfigurasi channel, seed, fixture non-production, webhook, atau aplikasi Meta. Secret scan (gitleaks seluruh riwayat) bersih.

## 12. Prasyarat berikutnya
Audit independen di sesi terpisah → keputusan pemilik soal G3I-01-T1 → merge oleh pemilik → tag `tahap-3-diterima-terbatas` oleh pemilik setelah gate.
