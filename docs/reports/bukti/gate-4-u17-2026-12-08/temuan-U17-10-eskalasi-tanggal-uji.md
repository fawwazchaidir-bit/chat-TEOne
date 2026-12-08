# Temuan U17-10 — AI eskalasi "di luar knowledge" untuk tanggal uji yang ada di Jadwal Aktif

| Bidang | Isi |
|---|---|
| ID | U17-10 |
| Ditemukan | 8 Des 2026, 13:15 WIB, staging, U17 langkah (f), percakapan …2419 di Kemitraan Uji |
| Dilaporkan oleh | Sesi pemeriksa (Claude Code), dari data staging |
| Prioritas (usulan) | **Sedang**: perilaku aman (tidak ada fabrikasi; AGENTS §8 "jika ragu, eskalasi"), tetapi pertanyaan yang datanya tersedia tidak dijawab, sehingga kriteria U17 (f) / G5 "pesan baru dijawab" tidak teramati dan admin menerima eskalasi yang tidak perlu |
| Status | **Terbuka**, penyebab belum diketahui |
| Penanggung jawab | Developer (analisis/perbaikan); auditor (dampak pada penilaian U17/G5) |

## Bukti
- Riwayat percakapan (sintetis): 12:54 pelanggan menyebut "pelatihan KPK 17"; 12:55 AI menyebut "KPK batch 17"; 12:58 minta admin → eskalasi; 13:10 admin membalas; 13:11 "dp nya berapa?" (AI off); 13:13:22 AI diaktifkan; **13:15:00 "Jadwal uji kompetensinya kapan?"**.
- 13:15:32 ai_run `jawab` status ok (openai/gpt-6-luna, 9.028 token masuk, 510 keluar, 12 sumber termasuk 1 knowledge). Job v2 ditahan `eskalasi_model:di_luar_knowledge`; pengantar D-30 "Di luar knowledge" terkirim; AI off v3.
- Baris Jadwal Aktif KPK 17 (terbit, versi 2, buka, cut-off 13 Des 23:59): `exam_date` = **"24 Desember 2026"**. `examDate` termasuk `OFFER_FIELDS` (`src/modules/program-cards/jadwal.ts:31`), jadi data ini semestinya tersedia bagi model.

## Dugaan (belum diuji; isi prompt dan keluaran model tidak disimpan di DB)
1. Pertanyaan (f) tidak menyebut nama program; model harus menyimpulkan "KPK 17" dari riwayat yang kini diselingi pengantar eskalasi dan balasan admin.
2. Pemilihan kartu relevan memakai 6 giliran terakhir (`src/modules/automation/ai-context.ts:169`); riwayat masih memuat "KPK" (12:55), jadi kemungkinan ini bukan penyebab, tetapi belum dipastikan.
3. Model memilih eskalasi secara konservatif.

## Usulan langkah (untuk developer/pemilik)
- Reproduksi di **Simulator** (U14, tanpa WhatsApp) dengan giliran yang sama, lalu bandingkan dengan pertanyaan yang menyebut program ("Jadwal uji kompetensi KPK 17 kapan?").
- Tentukan dengan auditor apakah U17 langkah (e)–(f) perlu diulang (mis. di percakapan lain atau dengan pertanyaan yang menyebut program).
