# Laporan — Tahap 4 R-1: false positive penjaga identitas / klaim eskalasi

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Bukti = **Terbukti simulasi** (tes unit murni terhadap penjaga keluaran; tanpa model nyata).

## 1. Ringkasan hasil
Audit menemukan dua pola penjaga keluaran (`src/modules/automation/ai-output.ts`) yang memblokir jawaban sah lalu mengeskalasi percakapan tanpa alasan (eskalasi palsu). Pola itu juga akan menghabiskan anggaran uji butir 14 untuk eskalasi yang tidak perlu, sehingga diperbaiki **sebelum** harness dijalankan.

1. `SELF_NOUN` memuat kata umum `program`, `mesin`, `otomatis` sehingga kalimat seperti "Ini program sertifikasi BNSP…" atau "Ini bukan program reguler" dianggap pengakuan identitas (`identitas_diri`). Kini hanya `program komputer`, `sistem otomatis`, dan kata identitas sejati (AI/bot/chatbot/robot/asisten) yang cocok. Pola `bukan <mesin|manusia|bot|robot|ai|chatbot>` tetap; `bukan program` menjadi `bukan program komputer`.
2. `ESCALATION_CLAIM_RE` memblokir "sudah saya catat" sebagai klaim eskalasi, padahal "Baik, sudah saya catat ya Bapak. Ada berapa peserta?" hanyalah penerimaan jawaban pelanggan. Kini `catat/dicatat` diblokir hanya bila objeknya data/permintaan/keluhan/nomor/kontak/pendaftaran (klaim tindak lanjut). `simpan/disimpan/diteruskan/dilaporkan` tidak berubah.

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-r1-penjaga-identitas` dari `main` (`9dd7601`). Tanpa tag.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Penjaga identitas tidak lagi memblokir "program", "mesin", "otomatis" pada kalimat biasa | **Terbukti simulasi** |
| Penjaga klaim eskalasi tidak lagi memblokir "sudah saya catat" sebagai penerimaan | **Terbukti simulasi** |
| Pengakuan identitas sejati dan klaim tindak lanjut tetap diblokir | **Terbukti simulasi** (tes lama utuh + tes baru) |
| Dampak terhadap model nyata (jumlah eskalasi palsu pada set uji) | **Belum dapat diuji** (butir 14/15) |

## 4. Hasil pengujian
- Tes baru `@tahap-4`: **+2** (unit, `tahap4-output-guard-units.test.ts`); baseline Vitest `@tahap-4` 629 → **631**. Tidak ada tes dihapus, dilewati, atau dilemahkan; seluruh tes pelanggaran lama tetap dengan harapan sama.
- Mutasi: dengan `ai-output.ts` dikembalikan ke versi sebelum perbaikan, kedua tes baru **gagal**; dengan perbaikan **lulus** (33/33 pada berkas itu; 624 tes unit + integrasi AI/simulator hijau).
- Hasil `verify-all`: lihat deskripsi PR.

## 1b. Tindak lanjut audit PR #41 (3 Des 2026): R1-A, R1-B, R1-C
Audit (`docs/gates/audit-pr41-2026-12-03.md`) menyatakan R-1 tertutup tetapi perbaikannya terlalu lebar. Sudah diperbaiki di PR yang sama:
- **R1-A (sedang):** `ESCALATION_CLAIM_RE` kini mengenal janji tindak lanjut dengan "kabari/dikabari/mengabari", "nanti/akan/segera … (di)hubungi", dan "ada yang (akan) menghubungi/mengabari/membantu". Imperatif ke pelanggan ("Silakan kabari kami", "Hubungi kami …") tetap lolos.
- **R1-B (rendah):** `mesin`/`program` dikembalikan sebagai pengakuan identitas untuk subjek orang pertama tunggal (`saya`/`aku`); subjek `ini`/`kami` tetap hanya kata identitas tegas, sehingga "Ini program sertifikasi…" dan "Kami program pelatihan…" tetap lolos.
- **R1-C (rendah, opsional, diambil):** "Ini pesan/balasan/jawaban otomatis", "dibalas/dijawab/dikirim (secara) otomatis" kini identitas; informasi tentang pesan otomatis dari program ("Peserta akan menerima pesan otomatis berisi tautan") lolos.
- Seluruh 28 kalimat uji auditor (18 wajib blokir, 10 wajar lolos) menjadi satu tes permanen. Satu kalimat uji buatan R-1 awal ("Saya program studi …") dibuang karena bertentangan dengan R1-B (bukan tes lama yang dilemahkan).
- Tes baru +4 (baseline `@tahap-4` 631 → 635); 4 mutasi (hapus tiap kelompok pola, lepas pembatasan subjek) semuanya tertangkap. Pola tetap heuristik (R-1b terbuka); kalimat lain yang belum terbayang dapat masih lolos/terkena — diukur di set uji butir 14/15.

## 1c. Tindak lanjut audit ulang PR #41 (3 Des 2026): R1-D
Audit ulang (kepala `c46829d`) menyatakan layak merge dan menemukan tiga salah blokir baru (rendah) dari pola R1-A/R1-C: "Konfirmasi pendaftaran dikirim otomatis ke email Bapak.", "Sertifikat dikirim otomatis setelah lulus uji kompetensi." (`identitas_diri`) dan "Link Zoom akan dikabarkan H-1 lewat email." (`klaim_eskalasi`). Diperbaiki di PR yang sama:
- `dikirim otomatis` dilepas dari pola umum; tetap diblokir hanya bila subjeknya pesan chat ini sendiri ("Jawaban/Balasan/Pesan (ini) dikirim secara otomatis") — mempertahankan tes R1-C yang ada ("Jawaban dikirim secara otomatis ya." tetap diblokir), tanpa melonggarkan.
- Bentuk pasif "dikabari/dikabarkan/dihubungi" hanya klaim serah-terima bila ada orang yang dituju ("Bapak akan dikabari"), pelaku ("dikabari tim", "dihubungi oleh admin"), atau tanpa keterangan apa pun ("nanti dikabari.", "nanti dikabari ya Pak"). Bentuk aktif (saya/kami/admin … kabari/hubungi) tidak berubah.
- Tes dua arah permanen (+1; baseline `@tahap-4` 635 → 636): 8 kalimat wajar lolos (tiga dari audit + lima variasi) dan **24 kalimat pelanggaran** tetap diblokir. Mutasi: dengan `ai-output.ts` sebelum perbaikan, tes baru gagal; dengan perbaikan lulus (38/38 pada berkas itu).
- Pola tetap heuristik (R-1b terbuka); diukur di set uji butir 14/15.

## 5–7. CCP, regresi, database
Tidak ada perubahan skema/migrasi/kontrak §6/registri izin. Regresi Tahap 1–3 tidak tersentuh (baseline tidak turun).

## 9. Temuan dan batas yang diketahui
| ID | Prioritas | Uraian | Status |
|---|---|---|---|
| R-1 | Sedang | False positive identitas/klaim eskalasi (audit) | **Diperbaiki** (simulasi) |
| R-1b | Rendah | Pola regex tetap heuristik; kalimat lain yang belum terbayang dapat masih terkena. Diukur pada set uji butir 14 (rasio eskalasi palsu). | Terbuka |

## 11. Nomor operasional dan Halo AI
Tidak disentuh (perubahan hanya pada regex penjaga keluaran dan tes).
