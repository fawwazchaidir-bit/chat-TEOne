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

## 5–7. CCP, regresi, database
Tidak ada perubahan skema/migrasi/kontrak §6/registri izin. Regresi Tahap 1–3 tidak tersentuh (baseline tidak turun).

## 9. Temuan dan batas yang diketahui
| ID | Prioritas | Uraian | Status |
|---|---|---|---|
| R-1 | Sedang | False positive identitas/klaim eskalasi (audit) | **Diperbaiki** (simulasi) |
| R-1b | Rendah | Pola regex tetap heuristik; kalimat lain yang belum terbayang dapat masih terkena. Diukur pada set uji butir 14 (rasio eskalasi palsu). | Terbuka |

## 11. Nomor operasional dan Halo AI
Tidak disentuh (perubahan hanya pada regex penjaga keluaran dan tes).
