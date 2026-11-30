# Runbook operator — menyalakan dan menguji provider OpenRouter (staging)

Untuk operator TE One. **Kunci API tidak pernah dikirim ke developer/AI, tidak ditulis di repository, chat, issue, atau screenshot.** Langkah ini hanya menyalakan *adapter*; agent belum menjawab pelanggan (Minggu 3). Latar: `docs/adr/0018-…`.

## Prasyarat (dinyatakan pemilik 30 Nov 2026 — periksa ulang sebelum mulai)
- Akun OpenRouter aktif; **batas kredit USD 20** aktif; opsi **pemakaian data untuk pelatihan dan logging dimatikan** di pengaturan akun; **penguncian penyedia tidak dipakai**.
- Migrasi 0011 sudah diterapkan di staging (`npm run db:migrate`).

## Langkah
1. **Allowlist jaringan staging:** izinkan egress HTTPS ke **`openrouter.ai`** (443). Tanpa ini probe gagal `jaringan`.
2. **Isi rahasia** di berkas rahasia staging (bukan di repository): `OPENROUTER_API_KEY=<kunci>` dan `AI_PROVIDER=openrouter`. Opsional: `AI_DEFAULT_MODEL=<ID model katalog OpenRouter>` (bawaan `anthropic/claude-haiku-5-5` adalah **asumsi** — jika "permintaan_ditolak"/model tidak ditemukan, ganti dengan ID yang tertera di katalog). Mulai ulang aplikasi/worker.
3. **Jalankan probe:**
   ```bash
   npm run ai:probe
   ```
   Keluaran yang diharapkan (contoh bentuk): `endpoint: OPENROUTER ASLI` → `✔ BERHASIL — model yang menjawab: … · token … · biaya USD …`. Ini mengirim **satu** permintaan kecil (maks. 16 token; biaya mendekati nol) dan menulis satu baris `ai_runs` (`purpose=probe`).
4. **Laporkan hasilnya** (salin keluaran probe — tidak memuat kunci) ke developer/auditor: model yang diminta vs yang menjawab, penyedia, token, biaya (atau "belum diketahui"), kategori galat bila gagal.
5. **Periksa akun OpenRouter:** pemakaian bertambah sangat kecil; pengaturan data/logging masih mati.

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
