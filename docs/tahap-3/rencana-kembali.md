# Rencana kembali dari Tahap 3 ke perilaku Tahap 2 (G3I-07)

> Dibuat 4 Des 2026 atas temuan **G3I-07** (`docs/gates/audit-gate-3-sesi-terpisah-2026-12-04.md`, butir B8). Status: **rencana tertulis; belum pernah dijalankan**. Tidak ada klaim "terbukti" untuk langkah di bawah kecuali yang tertulis demikian.
> Berlaku untuk **staging** (satu-satunya lingkungan yang menjalankan kode ini). Production belum ada.

## 0. Fakta yang menentukan pilihan
| Fakta | Sumber |
|---|---|
| Tag `tahap-2-diterima-terbatas` menunjuk `7f4577b` (26 Nov 2026). **Commit itu sudah memuat kode Tahap 3 (`src/modules/inbox`, `src/modules/automation`) dan migrasi `0004`–`0005`** (6 migrasi: `0000`–`0005`), dengan flag `inbox` default **mati**. | `git ls-tree 7f4577b drizzle/ src/modules/` |
| Migrasi yang menyusul sesudah tag: `0006` (S-12 sinkronisasi riwayat), `0007`–`0008` (struktur AI agent Tahap 4, ada di staging sejak `1d63982`), dan `0009`+ di `main`. Isi `0006`–`0008` **aditif**: tabel baru dan kolom nullable; tanpa `DROP` atau perubahan kolom yang ada. | `drizzle/0006…0008_*.sql` |
| Migrasi hanya bergerak maju (AGENTS §10.3): tidak ada skrip "turun". | AGENTS §10 |
| Image Tahap 2 yang dipakai sebelum rebuild staging 26 Nov ditandai `teone-app:rollback-20261126` (ID `417b30f8d220`). | `bukti/restore-staging-2026-11-26.md` |
| Backup terenkripsi staging terakhir yang terdokumentasi sebelum `1d63982`: set `20261126T023029Z` (6 migrasi, restore terisolasi terbukti nyata 26 Nov). Backup harian lewat `backup-rotate.sh` (cron 02.15 WIB, simpan 7, salinan di luar VPS). | `bukti/restore-staging-2026-11-26.md` |

> **Koreksi atas asumsi audit:** audit 4 Des menulis bahwa migrasi `0004`/`0005` menyusul sesudah tag Tahap 2. Pada repository, `0004`/`0005` sudah ada di commit tag. Jadi yang membuat rollback image saja tidak cukup adalah **`0006`–`0008` (dan seterusnya)**, bukan `0004`/`0005`. Kesimpulan audit (rollback tidak cukup dengan menukar tag/image saja, dan langkahnya harus tertulis) tetap berlaku.

## 1. Opsi utama — tanpa restore (disarankan)
Tetap pada skema yang berjalan; matikan fitur lewat flag sehingga perilaku pengguna setara Tahap 2. **Tidak ada data yang hilang.**

| Langkah | Cara | PIC | Waktu |
|---|---|---|---|
| 1. Matikan flag `inbox` | Super Admin → halaman **Kill switch & flag** → `inbox` = mati (teraudit `feature_flag.changed`) | Super Admin (pemilik) | < 5 mnt |
| 2. Pastikan flag otomatisasi mati | `ai_simulation` (default mati; tidak pernah di production), `ai_agents`, `ai_answers` = mati | Super Admin | < 5 mnt |
| 3. (Bila ada otomatisasi yang sedang berjalan) nyalakan **kill switch global** | Super Admin → Kill switch → Global. Tidak pernah lepas sendiri; lepas hanya manual | Super Admin | < 2 mnt |
| 4. Biarkan `whatsapp_connector` menyala | Konektor, webhook, dan pencatatan pesan tetap berfungsi seperti Tahap 2 | — | — |

**Cara memverifikasi** (hasil dicatat teks saja, tanpa isi chat):
1. UI: menu/halaman `/inbox` dan `/balasan-cepat` menampilkan teks "… mati (feature flag `inbox`)" (`src/app/(app)/inbox/page.tsx`, `balasan-cepat/page.tsx`).
2. Server menolak aksi inbox saat flag mati (balasan manual `send.ts`, `actions.ts`, daftar `list.ts`, balasan cepat `quick-replies.ts` memeriksa flag `inbox`); uji dengan satu panggilan API terautentikasi yang mengharapkan penolakan.
3. Kueri baca-saja: `select key, enabled from feature_flag_overrides where key in ('inbox','ai_simulation','ai_agents','ai_answers');` → `enabled=false` atau tidak ada baris (tanpa baris = mati, fail-closed; `isFeatureEnabled`); `select count(*) from automation_jobs where status in ('menunggu','diproses');` → 0.
4. Pesan masuk tetap tercatat (`inbound_events` bertambah) dan tidak ada pesan keluar otomatis (kill switch global menyala bila langkah 3 dipakai).

**Yang jujur tentang opsi ini:** tabel dan kolom Tahap 3 tetap ada; image Tahap 2 **tidak** dijalankan di atas skema ini. Menjalankan image `teone-app:rollback-20261126` di atas skema `0006`–`0008` **belum pernah diuji** dan tidak dianjurkan kecuali sudah dicoba di database salinan lebih dulu.

## 2. Opsi darurat — restore backup titik-kembali
Dipakai hanya bila opsi 1 tidak cukup (mis. data/skema rusak). **Menghilangkan data sejak backup yang dipilih** (semua pesan, percakapan, audit, dan pengaturan yang dibuat sesudahnya).

| Langkah | Rujukan | PIC | Perkiraan waktu |
|---|---|---|---|
| 1. Hentikan aplikasi dan worker; catat keadaan sekarang (jumlah baris tabel kunci, tanpa isi) | `docs/backup-restore.md` | Operator | 10–15 mnt |
| 2. Pilih set backup titik-kembali (mis. `20261126T023029Z`, 6 migrasi = skema pada tag `tahap-2-diterima-terbatas`), verifikasi `sha256sum --check` | `bukti/restore-staging-2026-11-26.md` | Operator | 5 mnt |
| 3. Restore ke database **kosong dan terpisah**, lalu terapkan `db/grants.sql` (alur `scripts/restore.sh`; mode aman bawaan menyalakan kill switch global) | `scripts/restore.sh`, `docs/backup-restore.md` | Operator | 10–30 mnt (data kecil; restore terisolasi 26 Nov memerlukan 2 dtk, bukan ukuran RTO) |
| 4. Jalankan image yang cocok dengan skema (`teone-app:rollback-20261126` / build dari `7f4577b`), arahkan ke database hasil restore | `scripts/build-staging-image.sh` | Operator + pembangun | 15–30 mnt |
| 5. Verifikasi (`restore-verify`: jumlah baris, role, trigger, append-only audit, migrasi) dan `GET /api/health` | `scripts/restore-verify.ts` | Operator | 5–10 mnt |
| 6. Lepas kill switch global secara manual setelah ditinjau | Kill switch UI (teraudit) | Super Admin | < 2 mnt |

Perkiraan total ±1–2 jam, **bukan hasil pengukuran**. Kunci `APP_ENCRYPTION_KEY` tidak ada di backup; tanpa kunci yang sama, 2FA hasil restore tidak dapat didekripsi (`docs/backup-restore.md`).

## 3. Kapan memakai yang mana
| Kondisi | Pilihan |
|---|---|
| Perilaku inbox/otomatisasi bermasalah, data utuh | Opsi 1 (flag) |
| Skema atau data rusak, tidak dapat dipulihkan dengan flag | Opsi 2 (restore) |
| Pesan otomatis keluar tak diinginkan | Kill switch global **dulu** (menghentikan kirim otomatis; balasan manual tetap), lalu pilih opsi di atas |

## 4. Catatan batas
- Rencana ini **belum diuji** sebagai satu urutan. Bagian yang pernah terbukti nyata: restore terisolasi dari backup (26 Nov) dan drill backup/restore otomatis di CI. Bagian flag mati = perilaku lama diuji sebagai simulasi (E2E G1/G2 memeriksa "fitur mati"; audit 4 Des B4).
- Perlu satu uji kering di database salinan (opsi 1 langkah 1–4) sebelum diandalkan; tidak dijadwalkan di dokumen ini.
