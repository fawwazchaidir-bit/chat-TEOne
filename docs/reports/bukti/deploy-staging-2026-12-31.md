# Bukti: pemasangan `aa7121a` di staging dan backup titik-kembali Tahap 4 s.d. 6 (31 Des 2026)

> **Sumber:** keluaran terminal VPS staging yang ditempel pemilik di sesi pendamping (31 Des 2026, antara sekitar 11.29 dan 11.45 WIB). Pelaksana: pemilik proyek sebagai operator. Sesi pendamping (AI) hanya menulis perintah dan membaca keluaran; **tidak punya akses ke server** dan **bukan** auditor independen (AGENTS §2.6).
> Isi hanya angka dan label teknis: tanpa rahasia, isi chat, atau data pelanggan. Penilaian = auditor.

## 1. Pemasangan
| Hal | Sebelum | Sesudah |
|---|---|---|
| Image `app` | `teone-app:staging-e8bf5b1` | `teone-app:staging-aa7121a` |
| Image `worker` | `teone-tools:staging-e8bf5b1` | `teone-tools:staging-aa7121a` |
| Migrasi terapan | 23 | **26** (`0000`–`0025`) |
| `AI_REPLY_DELAY_MS` di kontainer `app` dan `worker` | 30000 | 30000 |

- **Sumber build:** folder baru `~/teone-build-aa7121a`, terlepas pada `aa7121a` (memuat #119, #123, #124). `scripts/build-staging-image.sh` tidak menolak (pohon bersih) dan mencetak PROVENANCE:
```
commit : aa7121a6ca388b56e0eeb00591f1d6d793499eeb
image  : teone-app:staging-aa7121a    id=sha256:1b8af3d0d1ddcdf3a5192c1024d0f6892c24f4f6ee566286db0362e52f2548b8  revision-label=aa7121a6ca388b56e0eeb00591f1d6d793499eeb
image  : teone-tools:staging-aa7121a  id=sha256:64e7b34bc7975cb99adafc4e54c7b6fcbd4ffdb3cfa66cc69a289c59c5e5a25f  revision-label=aa7121a6ca388b56e0eeb00591f1d6d793499eeb
```
- **Kontainer:** hanya `app` dan `worker` yang dibuat ulang (`up -d --no-deps --force-recreate app worker`; perintah itu dijalankan dua kali). `caddy` dan `db` **tidak** dibuat ulang; Caddy sengaja dihindari karena FMS staging menumpang di sana (D-69).
- **Kesehatan sesudahnya:** `app` dan `worker` `running`; log worker `[worker] mulai` tanpa `fatal`; `GET /api/health` lewat domain staging → `{"status":"ok"}`; FMS staging menjawab `401` (basic auth), jadi tetap terjangkau.
- **Flag sesudah pemasangan** (`feature_flag_overrides`): `ai_agents`, `ai_answers`, `inbox`, `whatsapp_connector` = menyala. **`follow_up` dan `template_whatsapp` tidak tercantum = MATI** (bawaan).

**Tidak ditempel:** keluaran `npm run db:migrate` dan daftar flag sebelum pemasangan. Jumlah migrasi dibuktikan lewat hitungan `drizzle.__drizzle_migrations` sebelum (23) dan sesudah (26).

## 2. Backup
Semua lewat `backup-rotate.sh`; kedua berkas tiap set punya `.sha256`.

| Stempel (UTC) | Keadaan yang dipotret | Kode keluar | Luar VPS | Checksum lokal | Uji buka |
|---|---|---|---|---|---|
| `20261231T043227Z` | `e8bf5b1`, 23 migrasi, tepat sebelum migrasi | 0 | `offsite=ok` | OK (dump dan media) | **Ya**, bagian 3 |
| `20261231T044303Z` | `aa7121a`, 26 migrasi, sesudah pemasangan | 0 | `offsite=ok` | tidak ditempel terpisah (skrip memeriksanya sebelum rotasi) | **Belum** |

Kedua set disalin ke folder luar VPS yang **terpisah** dari backup harian (`teone-staging-titik-kembali`), jadi tidak ikut rotasi. Daftar isinya memuat empat berkas per set. Di folder yang sama ada `tahap-4-5/` berisi set `20261231T012206Z` (08.22 WIB), dibuat di luar sesi ini; checksum lokalnya OK, tetapi versi dan jumlah migrasi di dalamnya tidak diperiksa di sini.

**Pemakaian sebagai titik-kembali:**
- **Tahap 4 dan Tahap 5** (tag keduanya menunjuk `e8bf5b1`) = `20261231T043227Z`.
- **Tahap 6** (belum bertag, belum diterima) = `20261231T044303Z`.
- **Tahap 3** (`20261204T073237Z`): tidak ada di folder titik-kembali terpisah. Folder backup harian hanya terlihat sebagian, jadi keberadaan set itu tetap **belum dikonfirmasi**.

## 3. Uji buka backup `20261231T043227Z`
Dekripsi dan `pg_restore` ke kontainer PostgreSQL 16 sementara di jaringan internal terpisah: kode keluar `0 0`. Kontainer dan jaringan dihapus sesudahnya (`docker rm -f`, **tanpa** `-v`; lihat sisa volume di bawah).

| Tabel | Hasil restore | Staging |
|---|---|---|
| `messages` | 86 | 86 |
| `conversations` | 5 | 5 |
| `audit_log` | 370 | 370 |
| `drizzle.__drizzle_migrations` | 23 | 23 |

**Batas jujur (Terbukti nyata sebagian; dinilai auditor):**
- **Nyata:** dump terenkripsi di server dapat didekripsi dan dipulihkan, dan jumlah baris empat tabel di atas sama dengan staging.
- **Media: arsipnya kosong, dan itu wajar.** Arsip media ketiga set hanya 167–168 byte. Pemeriksaan pemilik sesudah pemasangan: tabel `media` 0 baris dan `/data/media` 0 berkas, jadi belum ada media untuk dicadangkan. Akibatnya pemulihan media di staging **belum pernah terbukti nyata**; uji ulang setelah staging menerima media.
- **Belum:** pemulihan media, `restore.sh` dengan mode aman, `restore-verify`, pengarahan aplikasi ke database hasil restore, dan kembali ke image lama di atas 26 migrasi.

**Sisa volume uji restore (belum dihapus saat berkas ini ditulis):** kontainer PostgreSQL sementara dihapus tanpa `-v`, sehingga volume anonimnya, berisi **salinan database staging hasil restore**, tertinggal di VPS. Pemeriksaan pemilik menemukan tujuh volume PostgreSQL tanpa kontainer:

| Dibuat (WIB) | Volume (awalan) | Asal |
|---|---|---|
| 31 Des 2026 11.33.09 | `b5db6a39d755` | Uji restore bagian 3 (waktunya cocok). **Aman dihapus.** |
| 26 Nov 2026 09.26–09.31 (empat volume) | `4076c291afb4`, `4572ae334104`, `cfbfe5c35444`, `ed961561f55c` | Waktunya berdekatan dengan uji restore 26 Nov (±09.30 WIB); **dugaan**, isinya belum diperiksa |
| 28 Nov 2026 08.53 dan 9 Des 2026 05.32 | `3e980c7c1942`, `4a82a6372698` | **Tidak diketahui**; bisa milik TE One atau FMS |

Enam volume lama tidak dihapus sebelum asalnya dipastikan. Jangan memakai `docker volume prune`, karena VPS dipakai bersama FMS (D-69). Untuk uji restore berikutnya, hapus kontainer sementara dengan `docker rm -f -v`.

## 4. Kejadian: backup tertahan kunci
Backup manual 08.22 WIB dibatalkan pemilik di tengah jalan. Prosesnya tetap hidup lebih dari tiga jam dan memegang kunci `.backup-rotate.lock`, sehingga backup berikutnya ditolak (kode 6). Berkas set `20261231T012206Z` ternyata utuh (checksum OK) dan sudah tersalin ke luar VPS. Proses dihentikan dengan `SIGTERM`, kunci lepas, dan backup berikutnya berhasil. Selama kunci dipegang, backup terjadwal 02.15 WIB juga akan ditolak.

**Pelajaran operator:** jangan membatalkan `backup-rotate.sh` di tengah jalan; kode 6 berarti periksa pemegang kunci (`fuser -v`), bukan menghapus berkas kunci.

## 5. Tidak disentuh
Perintah yang dipandu sesi ini tidak mengubah konfigurasi Meta, `/etc/teone/staging.env`, atau Caddy. Tidak ada perintah yang menyentuh Admisi, Hotline, atau Halo AI. Pernyataan tertulis pemilik untuk uji nyata (P14 rencana uji Gate 4) tetap diperlukan.
