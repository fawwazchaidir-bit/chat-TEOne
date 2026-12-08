# Bukti U19-prod (M13 · 4.4, 3.5 · D-43): staging, 8 Des 2026
Dicatat sesi pemeriksa (Claude Code) pada hari uji. Nomor hanya 4 digit terakhir. Penilaian lulus/gagal = auditor.

## Kondisi awal (14:41 WIB)
- q4 SEBELUM: `q4-u19prod-sebelum-20261208T074115Z.txt`
  - hash internal 448ae7d4f7dfa3319dde27c8e5a0948558a51405db1da0898a49f2e2889fb631
  - hash berkas   e801bcc6bf8db704b7f24eb192804359c2f5292cb863ec3edcf1f5a2ff90e9f4
- `AI_REPLY_DELAY_MS=30000` (dibaca dari `/etc/teone/staging.env` 14:41); image app dan worker `staging-ee9c78b` (berjalan sejak 08:37:18 WIB)
- Flag whatsapp_connector, inbox, ai_agents, ai_answers = true; kill switch menyala = 0; tidak ada job tertunda
- Percakapan …4062 (Kemitraan Uji): AI **aktif**, v24, batas aktivasi 11:47:48; pesan pelanggan terakhir 11:48
- Jadwal: KPK 17 terbuka (cut-off 13 Des 23:59); sidik ae566305… (tidak berubah)
- ai_run jawab sebelum uji: n=20, USD 0,023325

## Langkah
| Jam WIB | Kejadian | Catatan |
|---|---|---|
| 14:46:40 | Pelanggan: "Halo kak" → job ai_reply v24 dibuat 14:46:40.261, run_after 14:47:10 (+30 dtk) | |
| 14:46:45 | Pelanggan: "Mau tanya jadwal kpk 17" (+5 dtk) → job ai_reply v24 dibuat 14:46:45.804, run_after 14:47:15 | |
| 14:47:55.431 | Job "Halo kak" **dibatalkan `digantikan_pesan_baru`** (tanpa pesan keluar); audit `automation.job_cancelled` 14:47:55.436 | |
| 14:47:55 | ai_run jawab ok, openai/gpt-6-luna, 7.847/743 token, USD 0,001352, 6.304 ms | **1 panggilan model** |
| 14:48:01 | AI (status diterima): "KPK batch 17 berlangsung 16–17 Desember 2026 secara online melalui Zoom. Siapa nama dan kota asal Bapak/Ibu, serta apakah menjabat, mengelola, atau sedang bersiap di koperasi? ⏎ Link pendaftaran: https://trilogikaedutama.id/program/diklat-dan-sertifikasi-bnsp-ketua-pengurus-koperasi". Audit `ai_reply.committed`, `automation.message_sent`; job pesan kedua selesai 14:48:02.987 | +76 dtk dari pesan kedua |

## Kondisi akhir (14:48 WIB)
- q4 SESUDAH: `q4-u19prod-sesudah-20261208T074835Z.txt`
  - hash internal 418f193ca18f3e89b53a1d0ee0b0e1d96c7f19f0df199a3b2cd2f60d21bfb776
  - hash berkas   162095e1f7ac84a701cb20fef94faf98b1e91ab0662af7c31dc4211e472db7b8
- Selisih q4: pesan masuk +2; pesan keluar ai +1; `job ai_reply dibatalkan digantikan_pesan_baru` 0→1; `job ai_reply selesai` 10→11; `ai_run jawab` n 20→**21** (+1); biaya bulan ini 0,030459 → 0,031811 (**+USD 0,001352**); audit `automation.job_cancelled` +1. (Baris audit q4 memakai jendela 3 jam; penurunan `conversation.ai_changed` 5→3 adalah efek jendela, bukan data hilang.)
- AI tetap aktif v24; tidak ada eskalasi; Jadwal Aktif tidak disunting.

## Kriteria (catatan pemeriksa, BUKAN penilaian lulus)
| # | Kriteria rencana | Teramati |
|---|---|---|
| 1 | Tepat 1 jawaban AI, menjawab pertanyaan kedua | Ya: 1 pesan keluar AI; isi = jadwal KPK 17, sama dengan baris terbit (16-17 Des 2026, Online via Zoom, link persis) |
| 2 | Job pertama `dibatalkan` alasan `digantikan_pesan_baru` | Ya |
| 3 | 0 duplikat di HP + tangkapan layar HP (nomor disamarkan) | **Belum dapat dibuktikan dari server**: perlu pernyataan dan tangkapan layar pemilik |
| 4 | `ai_run jawab` +1 (maks +2) | Ya: +1 |
| 2a | Kriteria lintas | 2 kalimat (11 dan 15 kata) + baris link; 1 tanda tanya, tetapi pertanyaannya gabungan (nama/kota + kualifikasi); 0 janji waktu; 0 fabrikasi |

## Pernyataan pemilik (8 Des, ±14:55 WIB, disalin dari percakapan sesi)
"di HP masuk 1 balasan, tapi balasannya nggak banget (tertulis: KPK batch 17 berlangsung 16–17 Desember 2026 secara online melalui Zoom. Siapa nama dan kota asal Bapak/Ibu, serta apakah menjabat, mengelola, atau sedang bersiap di koperasi? Link pendaftaran: …ketua-pengurus-koperasi)"
- Kriteria 3: **1 balasan di HP** (0 duplikat), menurut pernyataan pemilik. Tangkapan layar HP: belum dilampirkan.
- Pemilik menilai **mutu balasan buruk**: temuan **U19P-01** (di bawah).

## Temuan U19P-01: mutu balasan dinilai buruk oleh pemilik
| Bidang | Isi |
|---|---|
| Prioritas (usulan) | Sedang: data benar dan tidak ada fabrikasi, tetapi pemilik menilai balasan tidak layak dari sisi pelanggan |
| Status | Terbuka; rincian keberatan pemilik belum dijabarkan |
| Penanggung jawab | Pemilik (menjabarkan standar balasan yang diharapkan); developer (perbaikan) |

Pengamatan pemeriksa (bukan pengganti penilaian pemilik):
1. Pelanggan menyapa "Halo kak", tetapi balasan tidak membalas sapaan dan tidak memakai sapaan pembuka.
2. Kalimat kedua menggabungkan tiga permintaan (nama, kota, kualifikasi koperasi) dalam satu pertanyaan. Ini sejalan dengan GA-07 (U3) dan (a2) U17.
3. Kualifikasi ditanyakan sebelum pelanggan memberi nama/kota. Ini berbeda dari urutan alur yang dijelaskan pemilik pukul 12:56 (nama/asal → informasi lengkap → cek persyaratan BNSP).
4. Informasi harga tidak disebut, padahal pertanyaannya "jadwal". Ini sesuai pertanyaan, hanya dicatat.
