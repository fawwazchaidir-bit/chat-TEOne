# Runbook operator — menyalakan dan menguji provider OpenRouter (staging)

Untuk operator TE One. **Kunci API tidak pernah dikirim ke developer/AI, tidak ditulis di repository, chat, issue, atau screenshot.** Langkah ini hanya menyiapkan *adapter* provider. Apakah agent menjawab pelanggan ditentukan flag `ai_answers`, penempatan agent di channel, kill switch, dan status AI tiap chat (lihat banner halaman AI Agents). Latar: `docs/adr/0018-…`.

## Prasyarat (dinyatakan pemilik 30 Nov 2026 — periksa ulang sebelum mulai)
- Akun OpenRouter aktif; **batas kredit USD 20** aktif; opsi **pemakaian data untuk pelatihan dan logging dimatikan** di pengaturan akun; **penguncian penyedia tidak dipakai**.
- Backup database + media sudah dibuat dan tersalin offsite (`docs/backup-restore.md`).
- Image staging dibangun dari commit `main` yang memuat `ai:probe` dan semua migrasi (min. 0009–0013): checkout bersih → `bash scripts/build-staging-image.sh` → tag `staging-<sha7>`.
- Migrasi diterapkan lewat container tools:
  ```bash
  TEONE_TAG=staging-<sha7> docker compose -p deploy -f deploy/docker-compose.staging.yml --profile tools run --rm tools npm run db:migrate
  ```
- App dan worker dijalankan dengan image yang sama:
  ```bash
  TEONE_TAG=staging-<sha7> docker compose -p deploy -f deploy/docker-compose.staging.yml up -d --no-deps app worker caddy
  ```

## Langkah
1. **Allowlist jaringan staging:** izinkan egress HTTPS ke **`openrouter.ai`** (443). Tanpa ini probe gagal `jaringan`.
2. **Isi rahasia** di berkas rahasia staging (bukan di repository): `OPENROUTER_API_KEY=<kunci>` dan `AI_PROVIDER=openrouter`. Opsional: `AI_DEFAULT_MODEL=<ID model katalog OpenRouter>` (bawaan `anthropic/claude-haiku-5-5` — **terbukti diterima OpenRouter 1 Des 2026**, lihat `docs/gates/uji-sambung-openrouter-2026-12-01.md` — jika "permintaan_ditolak"/model tidak ditemukan, ganti dengan ID yang tertera di katalog). Mulai ulang aplikasi/worker.
3. **Jalankan probe:**
   Di staging, jalankan lewat container tools (bukan di host):
   ```bash
   TEONE_TAG=staging-<sha7> docker compose -p deploy -f deploy/docker-compose.staging.yml --profile tools run --rm tools npm run ai:probe
   ```
   Keluaran yang diharapkan (contoh bentuk): `endpoint: OPENROUTER ASLI` → `✔ BERHASIL — model yang menjawab: … · token … · biaya USD …`. Ini mengirim **satu** permintaan kecil (maks. 16 token; biaya mendekati nol) dan menulis satu baris `ai_runs` (`purpose=probe`).
4. **Laporkan hasilnya** (salin keluaran probe — tidak memuat kunci) ke developer/auditor: model yang diminta vs yang menjawab, penyedia, token, biaya (atau "belum diketahui"), kategori galat bila gagal.
5. **Periksa akun OpenRouter:** pemakaian bertambah sangat kecil dan **biayanya sama dengan angka probe** (bila berbeda, laporkan — penjaga biaya bergantung pada angka ini); pengaturan data/logging masih mati.
6. **Jangan memotret/membagikan isi berkas rahasia** (`/etc/teone/staging.env`). Untuk membuktikan konfigurasi, tampilkan nama variabel saja, mis. `sudo grep -o '^[A-Z_]*=' /etc/teone/staging.env`.

## Bila gagal
| Keluaran | Arti | Tindakan |
|---|---|---|
| `konfigurasi` | kunci kosong / host tidak sah / ID model tidak sah | isi `OPENROUTER_API_KEY`; jangan ubah `OPENROUTER_BASE_URL` di staging/production |
| `jaringan` / `timeout` | egress belum diizinkan atau gangguan | periksa allowlist `openrouter.ai` |
| `autentikasi` | kunci ditolak | buat kunci baru; **rotasi** kunci lama |
| `kredit_habis` | kredit akun habis | isi kredit / periksa batas USD 20 |
| `permintaan_ditolak` | model/parameter ditolak (mis. ID model asumsi, atau field privasi tidak dikenal) | ganti `AI_DEFAULT_MODEL`; bila pesan menyebut `provider`, coba `OPENROUTER_DATA_COLLECTION=tidak_dikirim` **dan laporkan** (opsi akun tetap mati) |
| `rate_limit` / `server` | batas/ gangguan penyedia | ulangi nanti; jangan memutar probe berulang |
| `respons_tidak_valid` / `tanpa_isi` | bentuk respons tak terduga | laporkan keluaran ke developer (format API belum terverifikasi) |

## Melihat catatan pemakaian
```sql
select created_at, purpose, provider, requested_model, served_model, status, error_category, prompt_tokens, completion_tokens, cost_usd
from ai_runs order by created_at desc limit 20;
```
`cost_usd` kosong = **belum diketahui** (bukan nol). Baris `berjalan` yang lama = proses mati sebelum selesai (biaya belum diketahui).

## Mematikan / mundur
Kosongkan `OPENROUTER_API_KEY` atau set `AI_PROVIDER=mock`, lalu mulai ulang. Bila kunci diduga bocor: **cabut dan buat ulang** di OpenRouter, lalu perbarui rahasia staging.
