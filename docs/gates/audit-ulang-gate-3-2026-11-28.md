# Audit ulang Gate 3 — Inbox, routing, pengambilalihan, kill switch (28 November 2026)

**Auditor:** sesi AI terpisah yang tidak membangun kode Tahap 3 (sama dengan audit 27 Nov, `gate-3.md`). **Commit diaudit:** `main` `1d63982`, yang **berjalan di staging** (image `teone-app:staging-1d63982`, label revision `1d63982a…`, menurut bukti §2a).
**Dasar bukti nyata:** `docs/reports/bukti/gate-3-uji-nyata-2026-11-28.md` (branch `claude/wizardly-brahmagupta-8huu48`, commit `5609db7`, **belum di-merge ke `main`**).

## Rekomendasi auditor: **LANJUT TERBATAS**
Empat CCP yang dapat diuji tanpa pengiriman otomatis (3.1, 3.2, 3.5, 3.7) kini **terbukti nyata** di staging dengan nomor uji …186319. Tiga CCP lainnya (3.3, 3.4, 3.6) tetap **terbukti simulasi**, ditambah bagian nyata yang dapat diamati (S6, S8). Pengiriman otomatis nyata baru ada di Tahap 4. Temuan tinggi G3-A02 (guard G2) **tertutup**. Tidak ada temuan kritis atau tinggi yang terbuka pada lingkup yang menjadi dasar Tahap 4.

## Verifikasi ulang auditor (28 Nov 2026) pada `1d63982`
| Perintah | Hasil |
|---|---|
| lint · typecheck · guard operasional · secret scan | lulus (guard: 379 berkas; `OP_SUFFIX = ["196319","246319"]`) |
| `npm run test:report` | **551 test, 0 gagal, 0 dilewati** — `@tahap-1` 182 (naik +2 dari G2-B08) · `@tahap-2` 258 · `@tahap-3` 86 · `@tahap-4` 25 |
| `npm run e2e` | 10 lulus, 7 placeholder resmi; penjaga akhir `--require-e2e`: "Tidak ada masalah" |
| CI `main` | [run #140](https://github.com/fawwazchaidir-bit/chat-TEOne/actions/runs/46089553348) hijau pada `1d63982` |

## Penilaian bukti S1–S8
| ID | CCP | Penilaian auditor | Catatan |
|---|---|---|---|
| S1 | 3.1 | ✅ **nyata** | Admin Admisi: tidak tampil di daftar, pencarian, maupun jumlah; API langsung → 404 tanpa membocorkan keberadaan. Penggantian uji URL dengan uji API **diterima** (lebih ketat) |
| S2 | 3.5 | ✅ **nyata** | Klik ganda → 1 pesan di HP dan 1 baris berkunci idempotensi; status mengikuti webhook (`sent`, `delivered`) |
| S3 | 3.2 + D-22 | ✅ **nyata** | Urutan ditukar dengan S4 **memperkuat** uji (ada 2 percakapan di channel); tim tujuan hanya melihat percakapan yang dialihkan |
| S4 | 3.1 lintas channel | ✅ **nyata** | Percakapan B tidak terlihat oleh tim lain; panel riwayat tidak bocor |
| S5 | 3.7 + D-05 | ✅ **nyata** | Echo HP → AI Off alasan `balasan_dari_hp`, berversi v2→v3, unread tidak bertambah, `smb_message_echoes` dimatikan lagi |
| S6 | 3.6 (bagian nyata) | ✅ nyata untuk "tidak lepas sendiri" + spanduk ±5 dtk; "menghentikan kirim otomatis" tetap simulasi (E2E G8) | Menyala ±92 menit tanpa lepas; dilepas manual dan teraudit |
| S7 | G2 nyata | ✅ **nyata dengan catatan** | 3× Test Meta → 0 baris baru (deduplikasi by `event_key`). Kirim ulang event pesan asli tidak dapat dipicu → tetap simulasi. Pengamatan bergantung pada pencocokan manual → G3-T01 |
| S8 | 3.4 (bagian nyata) | ✅ nyata untuk mesin status (batas aktivasi tercatat, v4/v5 berurutan, 0 pesan AI) | Kelayakan pesan untuk jawaban AI nyata → Tahap 4 |

**Deviasi yang diterima:** admin uji tanpa 2FA (aturan produk mewajibkan 2FA hanya untuk Super Admin; tidak memengaruhi uji izin channel). Satu penguji memegang dua akun di browser terpisah (dapat diterima untuk uji izin di server).

## C — CCP Gate 3 (sesudah uji nyata)
| CCP | Hasil |
|---|---|
| 3.1 Visibilitas per channel | ✅ nyata + simulasi |
| 3.2 Akses percakapan dialihkan | ✅ nyata + simulasi |
| 3.3 Ambil alih atomik | ✅ simulasi (nyata = Tahap 4) |
| 3.4 Aktivasi ulang AI | ✅ simulasi + sebagian nyata (S8) |
| 3.5 Kirim manual tanpa duplikat | ✅ nyata + simulasi |
| 3.6 Kill switch | ✅ simulasi + sebagian nyata (S6) |
| 3.7 Echo dari HP | ✅ nyata + simulasi |

**C: 7/7 lulus (4 nyata penuh, 3 simulasi dengan bagian nyata).**

## A dan B — perubahan dari audit 27 Nov
- **A3** 🟡 → ✅ untuk LANJUT TERBATAS. **A4** ❌ → ✅ (G3-A01 dan G3-A02 tertutup). **A6** ✅ (D-09, D-10, D-20, D-21, D-23, D-26, D-27, D-28 diputuskan 28 Nov; D-15 tetap ASUMSI). **A10** ✅ (staging menjalankan `1d63982`; migrasi 0004–0008 berjalan).
- **B5** ⏳ → ✅ untuk G3 nyata (S1–S2). G8 nyata tetap placeholder sampai pengiriman AI nyata. **B6** 🟡 → ✅ (guard diperbaiki).
- **Ringkasan:** A 10/10 · B 7/8 (+B5 sebagian untuk G8) · C 7/7.

## Status temuan
| ID | Prioritas | Status | Catatan |
|---|---|---|---|
| G3-A01 tanpa bukti nyata | tinggi | **Tertutup** | S1–S8 |
| G3-A02 guard G2 (= G2-B08) | tinggi | **Tertutup** | PR #9, CI #137/#140, test `@tahap-1` +2, diverifikasi auditor |
| G3-A03 merge sebelum audit | sedang | **Tertutup** dengan aturan baru | Pemilik: "merge setelah audit" (28 Nov) |
| G3-A04 pesan terlambat | sedang | **Diputuskan (D-26)**, kode belum dibuat | Developer, Tahap 4 |
| G3-T01 penolakan webhook tidak teramati | **sedang** | **Terbuka**: perbaikan di branch `tahap-3-g3-t01-log-webhook` (`52b0786`), belum diaudit/merge | **Wajib tertutup sebelum Kemitraan go-live**: tanpa ini, pesan pelanggan yang ditolak hilang tanpa sinyal |
| G3-B01 berkas bukti belum lengkap | sedang | **Terbuka** | §0 identitas uji, §4 kueri SESUDAH, dan §5 kondisi akhir masih kosong walau commit `5609db7` menyebut selesai; judul masih "SEDANG DIJALANKAN". Hasil §3 tetap dapat dinilai. Lengkapi dan merge ke `main` sebelum tag dibuat |
| G3-T02 peran tanpa cakupan efektif tidak terlihat | rendah | Terbuka | Peringatan di UI Peran/Pengguna |
| G3-A05 retensi tabel Tahap 3 | rendah | Terbuka | — |
| G3-A06 hanya Chromium | rendah | Terbuka | UAT Tahap 7 |

## Lingkup terbatas (untuk formulir)
| Butir belum terbukti nyata | PIC | Tenggat |
|---|---|---|
| CCP 3.3, 3.6 (penghentian kirim otomatis), G8 nyata | Developer + operator | Bersama uji nyata AI Tahap 4 (≤ 31 Des 2026) |
| G3-T01 diaudit + merge | Developer → auditor | Sebelum Kemitraan go-live (≤ ±6 Jan 2027) |
| G3-B01 berkas bukti dilengkapi + merge | Operator | Sebelum tag `tahap-3-diterima` |

## Formulir keputusan (diisi pemilik)
```
GATE 3 — Inbox, routing, pengambilalihan, kill switch
Tanggal rapat     :
Commit diaudit    : 1d63982 (= staging)
Auditor           : sesi AI terpisah (independen: ya)
Ringkasan A: 10/10 · B: 7/8 (+1 sebagian) · C: 7/7 (4 nyata penuh, 3 simulasi + bagian nyata)
Temuan terbuka    : kritis 0 · tinggi 0 · sedang 3 (G3-T01, G3-B01, G3-A04 kode) · rendah 3
Yang baru terbukti simulasi (belum nyata): 3.3; 3.6 penghentian kirim otomatis; G8 nyata
Rekomendasi auditor: LANJUT TERBATAS

KEPUTUSAN: [ ] LANJUT   [ ] LANJUT TERBATAS   [ ] TAHAN
Jika LANJUT TERBATAS — bagian yang belum terbukti, PIC, tenggat: lihat tabel "Lingkup terbatas"
Tag yang dibuat    : tahap-3-diterima-terbatas pada commit yang memuat bukti lengkap (ya/tidak)
Backup titik-kembali:
Diputuskan oleh   :                     Tanggal:
```
Setelah LANJUT TERBATAS, kontrak inti #4, #6, #7 (implementasi ADR-0008) **dibekukan**. Perubahan berikutnya wajib lewat ADR dan regresi penuh.
