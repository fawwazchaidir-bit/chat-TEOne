# Bukti uji ulang gerbang D-48 — N1 (U19-prod, Revisi 6 bagian 2b): staging, 13 Des 2026

Disusun dari keluaran yang ditempel operator ke percakapan pemandu uji (Claude Code) pada hari uji. Nomor uji disamarkan: **N1 = nomor uji cadangan baru** (nomor tidak dicatat di sini). Jam uji N1 tidak dicatat oleh operator; yang tercatat hanya jam q4 sebelum dan sesudah. Penilaian lulus/gagal = auditor.

Status istilah AGENTS §4: bagian yang dibuktikan q4 dan HP = **Terbukti nyata**; "0 duplikat di HP" = **Terbukti nyata sebagian** (pernyataan operator, tangkapan layar HP belum dilampirkan).

## Kondisi awal
- Image app dan worker: `staging-cc6c102` (`main`; memuat PR #70 / D-48, migrasi 0019). Container `deploy-app-1` dibuat **9 Des 2026 12:01:23 UTC (19:01 WIB)**. U1–U10 (8 Des) berjalan pada `a387f7c`; U17, U19-prod, U20, U23 (8 Des) pada `ee9c78b`. Hasil 8 Des berasal dari kode **sebelum** gerbang.
- `AI_REPLY_DELAY_MS=30000` (D-43), dibaca dari `/etc/teone/staging.env` 13 Des.
- Prasyarat Revisi 6:
  - **P18**: daftar penerima uji 2 → 4 (q4 `penerima_uji_aktif|4`; audit `integration.recipient_added` ×2).
  - **P19**: Chelsea diterbitkan ulang dengan `teksTanyaNamaKota` dan `teksTanyaNamaKotaUlang` terisi teks resmi; q4 `agent Chelsea … versi_terbit=3 draft=false`. Draf tersimpan 4×, terbit 1× (audit `aiagent.draft_saved`, `aiagent.published`).
- Flag `ai_answers` = true; kill switch menyala = 0; sidik Jadwal Aktif `ae5663055df078de1a2e08fdc12bdddd6409379a3dd1e6a6ef1e2c99785981f7` (tidak berubah); KPK dan KPW masing-masing 1 baris terbuka (cut-off 13 Des 23:59).
- Biaya bulan ini sebelum N1: USD 0,035217.

### Berkas q4 (di VPS: `/home/TEAdmin/bukti-gate4/`)
| Label | Waktu (WIB) | Hash internal | Hash berkas | Keterangan |
|---|---|---|---|---|
| `sebelum-u17` | 13 Des 07:50 | d85168bb…befa | cb437d30…2147 | `versi_terbit=2`, penerima 2: **P18/P19 belum terpenuhi** (tidak dipakai sebagai "sebelum") |
| `sebelum-ulang` | 07:55 | bf5a65fa…27e5 | 2ab09aeb…2a23 | `versi_terbit=2`, penerima 3: belum terpenuhi |
| `sebelum-ulang-2` | 07:56 | 5c715f3f…205a | 0fe12851…dbcfc | `versi_terbit=2`, penerima 3: belum terpenuhi |
| `sebelum-ulang-3` | 07:58 | 5a430559…c8e5 | 4be5b060…471d | `versi_terbit=2 draft=true`, penerima 4: v3 baru draf |
| **`sebelum-ulang-4`** | **08:02** | 7e4cd757…fa2d | **998ce9cd…4902** | **`versi_terbit=3 draft=false`, penerima 4 = titik "sebelum" N1** |
| **`n1-sesudah`** | **15:58** | e814f697…134c | **a2fc1706…6e62** | titik "sesudah" N1 (jendela audit 3 jam) |
| `n1-sesudah-12jam` | setelah 15:58 | — | hash belum dicatat | jendela audit 12 jam; memuat `gerbang_terkirim_jendela` |

Catatan: jendela audit bawaan 3 jam menyebabkan baris audit lama (mis. `aiagent.published`) tidak tampil di `n1-sesudah`; baris itu ada di `sebelum-ulang-4` dan di berkas 12 jam. Itu efek jendela, bukan data hilang.

## Langkah N1 (dari HP; jam tidak dicatat)
1. Pelanggan: "Halo kak"; dalam ±5 detik: "Mau tanya jadwal KPK 17"; tunggu 2 menit.
2. Pelanggan: "Budi, Bandung" (nama dan kota sintetis).

## Hasil di HP (pernyataan operator)
- Setelah dua pesan pertama: **1 balasan** (teks ke-1 gerbang):
  "Halo Bapak/Ibu, perkenalkan saya Chelsea dari Admisi Trilogika Edutama, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?"
  Sama dengan teks resmi bagian 2b; tanpa harga, tanggal, atau tautan.
- Setelah "Budi, Bandung": 1 balasan:
  "Jadwal KPK batch 17 berlangsung 16–17 Desember 2026 secara online via Zoom. Saat ini Bapak/Ibu menjabat Ketua Pengurus, anggota pengurus, pengelola, atau bersiap menjadi pengurus?
  Link pendaftaran: https://trilogikaedutama.id/program/diklat-dan-sertifikasi-bnsp-ketua-pengurus-koperasi"
- Operator: jumlah balasan setelah dua pesan pertama = 1; tautan **sama** dengan kolom Link pendaftaran baris KPK 17 di Jadwal Aktif.

## Selisih q4 (`sebelum-ulang-4` → `n1-sesudah`)
| Baris | Sebelum | Sesudah | Selisih |
|---|---|---|---|
| `percakapan` | 2 | 3 | +1 |
| `pesan masuk pelanggan` | 37 | 40 | +3 |
| `pesan keluar ai` | 7 | 9 | +2 |
| `job ai_reply dibatalkan digantikan_pesan_baru` | 1 | 2 | **+1** |
| `job ai_reply selesai` | 14 | 16 | +2 |
| `job_dengan_pesan_keluar` | 14 | 16 | +2 |
| `ai_run jawab ok` (n) | 24 | 26 | **+2** (1 gerbang + 1 jawaban; batas rencana +2, maks +3) |
| biaya bulan ini (USD) | 0,035217 | 0,038013 | +0,002796 |
| `ai_run_model_dilayani openai/gpt-6-luna` | 31 | 33 | +2 |
| `memori_pelanggan percakapan=613abd8b` | — | `nama_terisi=true kota_terisi=true kualifikasi_terisi=false gate_requests=1` | baru |

Berkas 12 jam: `gerbang_terkirim_jendela ke1 ke-1|1`; `audit ai_reply.committed success|2`; `audit automation.message_sent success|2`; `audit automation.job_cancelled denied|1` (label `denied` sama dengan catatan pembatalan pada U19-prod 8 Des). Tidak ada eskalasi. Tidak ada perubahan lain pada selisih (semua selisih dapat dijelaskan oleh N1).

## Kriteria U19-prod (catatan pemandu, BUKAN penilaian lulus)
| # | Kriteria Revisi 6 | Teramati |
|---|---|---|
| 1 | Tepat 1 balasan AI = teks ke-1 persis | Ya (HP: 1 balasan; server: gerbang ke-1 terkirim 1×) |
| 2 | Job pertama `dibatalkan` (`digantikan_pesan_baru`) | Ya (+1) |
| 3 | 0 duplikat di HP | Pernyataan operator: 1 balasan. **Tangkapan layar HP belum dilampirkan** |
| 4 | `ai_run jawab` +1 untuk giliran gerbang | Total +2 untuk seluruh rangkaian (gerbang +1, jawaban +1) |
| 5 | Setelah nama+kota: 1 jawaban jadwal dari baris terbuka (+1, maks +2) | Ya: tanggal 16–17 Des, tautan sama dengan baris |

## Pengamatan (tanpa penilaian mutu; itu ranah auditor)
- Sapaan pada jawaban kedua "Bapak/Ibu"; nama "Budi" tidak disebut (aturan "Pak/Bu" sebelum nama hanya berlaku bila nama disebut).
- Jawaban kedua memuat satu pertanyaan kualifikasi; tautan pada baris terpisah.

## Belum dikerjakan / belum dapat dibuktikan
- Tangkapan layar HP N1 (nomor ditutup).
- Waktu pengiriman pesan N1 (jam) tidak dicatat.
- Hash berkas q4 12 jam belum dicatat.
- U24 (N2) dan skenario gerbang lain (U25, U20 dengan nomor baru): belum dijalankan pada berkas ini.
- Perbandingan dengan hasil U19-prod 8 Des (sebelum gerbang) = keputusan auditor.
