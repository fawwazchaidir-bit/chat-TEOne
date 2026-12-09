# Bukti U20 (M14 · D-29): staging, 8 Des 2026
Dicatat sesi pemeriksa (Claude Code) pada hari uji. Nomor hanya 4 digit terakhir. Penilaian lulus/gagal = auditor.

## Kondisi awal (14:52 WIB)
- q4 SEBELUM: `q4-u20-sebelum-20261208T075203Z.txt`
  - hash internal 8e9aa6a3c02139f2d726e6b37d68ba13907142cd78cab84ed144b72306e2b14b
  - hash berkas   c370a2e6d48f5639519382ec46964328eccde1692221b4605f3ccda91836c4a5
- `org ai_reply_limit_per_hour` = 20; kill switch menyala = 0; `AI_REPLY_DELAY_MS=30000`; image `staging-ee9c78b`
- Cara hitung batas (dari kode `src/modules/automation/reply-limit.ts`): jumlah pesan keluar bersumber `ai` (termasuk pengantar eskalasi) yang tidak gagal dalam 60 menit terakhir **per percakapan**, diperiksa di titik komit; `count >= limit` → eskalasi `batas_balasan_ai`.
- Pesan AI dalam 1 jam terakhir: …2419 = **0** (terakhir 13:15; AI off `eskalasi` v3); …4062 = **1** (14:48, U19-prod; berlaku sampai ±15:48).
- **Penyimpangan dari rencana:** "percakapan baru" tidak mungkin (AGENTS §6.2; kedua penerima uji sudah punya percakapan). U20 memakai percakapan **…2419**, yang hitungan 1 jamnya 0, setelah AI diaktifkan kembali oleh admin. Kalau memakai …4062, pertanyaan ke-2 sudah akan melewati batas karena balasan U19-prod.

## Langkah
| Jam WIB | Kejadian | Catatan |
|---|---|---|
| 14:55:47.902 | **Super Admin** mengaktifkan AI …2419: off→aktif v4, batas aktivasi 14:55:47.902; audit `conversation.ai_changed` | Pelaku Super Admin, bukan Admin Kemitraan (sama dengan GA-03) |
| 14:56:06.999 | **Super Admin** menurunkan batas: audit `org_settings.updated` success, `aiReplyLimitPerHour` **20 → 2** | Perubahan ke-1 dari 2 yang wajib teraudit |
| 14:56:35 | Dicek: `org_settings.ai_reply_limit_per_hour` = 2; …2419 AI aktif v4; pesan AI 1 jam terakhir = 0 | Siap |
| 14:57:28 | Pertanyaan 1: "Halo, saya mau tanya jadwal dan harga pelatihan KPK 17" | |
| 14:57:58 | ai_run jawab ok (gpt-6-luna, 7.801/629 token, USD 0,000422) | |
| 14:58:03 (+35 dtk) | AI (dibaca): "Andi, KPK batch 17 berlangsung 16–17 Desember 2026 secara online via Zoom; investasinya Rp1.999.000. Saat ini Andi menjabat Ketua Pengurus, anggota pengurus, pengelola, atau sedang bersiap menjadi pengurus?". Audit `ai_reply.committed` (pemeriksaan termasuk `batas_balasan`) | Data cocok dengan KPK 17. Tanpa link. **Sapaan "Andi" tanpa Bapak/Ibu (U17-08 terulang)** |
| 14:59:16 | Pertanyaan 2: "Kalau KPW 17 jadwal dan harganya bagaimana?" | |
| 14:59:59 | ai_run jawab ok (9.096/842 token, USD 0,001558) | |
| 15:00:07 (+51 dtk) | AI (dibaca): "KPW batch 17 berlangsung 16–17 Desember 2026 secara online; investasinya Rp2.500.000. Boleh kami tahu nama dan kota asal Bapak/Ibu? ⏎ Link pendaftaran: https://trilogikaedutama.id/program/diklat-dan-sertifikasi-bnsp-ketua-pengawas-koperasi" | Cocok dengan KPW 17 terbit (16-17 Des, Online via Zoom, Rp2.500.000, link persis). Menanyakan nama/kota lagi meski "Andi" sudah disebut di pesan 12:54 dan dipakai di jawaban 1 |
| 15:00:14 | Pertanyaan 3: "Kalau TOTL4 13 jadwal dan harganya bagaimana?" (dikirim 7 dtk setelah jawaban 2) | |
| 15:00:59.606 | Job pertanyaan 3 **ditahan `batas_balasan_ai`**; **tidak ada ai_run** (model tidak dipanggil); eskalasi `batas_balasan_ai` → Tim Admisi, routed; AI **off** `eskalasi` v5 | Hitungan 1 jam = 2 (jawaban 1 dan 2) ≥ batas 2 |
| 15:00:59.644 | Pengantar 1× (diterima): "Baik Bapak/Ibu, pertanyaan ini akan dibantu langsung oleh rekan kami di tim Admisi. Mohon kesediaannya menunggu." | = baris D-30 "Default, tanya_identitas, batas_balasan_ai" **persis** ({tim}=Admisi); 0 janji waktu |
| 15:01:31 | Dicek: **0 jawaban ketiga**; notifikasi tim tidak ada (alasan tidak termasuk `org notifikasi_alasan`); batas masih 2 | Menunggu pengembalian ke 20 |
| 15:02:17.931 | **Super Admin** mengembalikan batas: audit `org_settings.updated` success, `aiReplyLimitPerHour` **2 → 20** | Perubahan ke-2 dari 2 |

## Kondisi akhir (15:02 WIB)
- q4 SESUDAH: `q4-u20-sesudah-20261208T080238Z.txt`
  - hash internal 07ba99419b45784570c3fb17c2282883719bad380db59d7fe6620273247a0d8d
  - hash berkas   c72e97fcdf5dfbe99d9923f1d1dffcb53b2226d5e1e464378c07583deea635b0
- `org ai_reply_limit_per_hour` = **20**. Audit `org_settings.updated` = **2×** (14:56:06 turun 20→2; 15:02:17 naik 2→20), keduanya Super Admin.
- Selisih q4: pesan masuk +3; `ai_run jawab` n 21→**23** (+2: hanya pertanyaan 1 dan 2); biaya +USD 0,001980; `job ai_reply ditahan batas_balasan_ai` 0→1; `eskalasi batas_balasan_ai` 0→1; job U17 (f) yang tertahan `di_luar_knowledge` menjadi `dibatalkan versi_berubah` karena aktivasi 14:55:47. Baris audit memakai jendela 3 jam.
- …2419: AI off `eskalasi` v5 (tim Admisi).

## Kriteria (catatan pemeriksa, BUKAN penilaian lulus)
| Kriteria rencana | Teramati |
|---|---|
| Batas diturunkan ke 2/jam oleh Super Admin, teraudit | Ya (14:56:06) |
| Pertanyaan 1–2 dijawab | Ya; data cocok dengan baris terbit KPK 17 dan KPW 17 |
| Pertanyaan 3: eskalasi `batas_balasan_ai`, pengantar = baris default D-30 persis, AI Off, 0 jawaban ketiga | Ya; model tidak dipanggil |
| Pengaturan teraudit 2× (turun, naik); q4 `org ai_reply_limit_per_hour` = 20 sesudahnya | Ya |
| Penyimpangan | Bukan percakapan baru (…2419 dipakai ulang, hitungan 1 jam = 0 saat mulai); aktivasi AI oleh Super Admin (GA-03) |
| Kriteria lintas 2a | Jawaban 1: sapaan "Andi" tanpa Bapak/Ibu (**U17-08 terulang**), tanpa link, kualifikasi ditanyakan langsung. Jawaban 2: menanyakan nama/kota lagi padahal nama sudah dipakai di jawaban 1. Lihat U19P-01. 0 janji waktu, 0 fabrikasi |
