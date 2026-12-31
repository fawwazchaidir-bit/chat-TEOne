# Uji tiga jam (simulasi): jam aplikasi DAN database digeser (libfaketime)

Terbukti simulasi (Meta tiruan); BUKAN bukti nyata. Dihasilkan oleh `scripts/bukti-uji.sh tiga-jam` pada commit `9cefd26` (0 berkas belum dikomit saat dijalankan, tidak termasuk berkas ini). Tanggal acuan: 2026-12-30 (WIB); jam nyata yang dipakai = jam label + 7 menit.
Perangkat: faketime 0.9.10-2.1; postgres (PostgreSQL) 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1); node v22.24.0.

| Jam (label) | Jam DB sebelum (WIB) | Jam aplikasi sebelum (WIB) | Jam DB sesudah (WIB) | Tes total / lulus / gagal / suite gagal | Hasil |
|---|---|---|---|---|---|
| dini hari 03.10 WIB | 03.17 | 03.17 | 03.18 | 201 / 201 / 0 / 0 | exit 0 |
| siang 12.30 WIB | 12.37 | 12.37 | 12.38 | 201 / 201 / 0 / 0 | exit 0 |
| malam 22.45 WIB | 22.52 | 22.52 | 22.53 | 201 / 201 / 0 / 0 | exit 0 |

Berkas tes: tests/unit/tahap4-p110-2-penanda-tutup-units.test.ts tests/integration/tahap4-p110-2-penanda-tutup-pipeline.test.ts tests/integration/tahap4-p110-3-batch-ditutup-saat-komit.test.ts tests/integration/tahap6-followup-p108-5-riwayat-kill-switch-komit.test.ts tests/unit/tahap6-followup-kill-units.test.ts tests/integration/tahap6-followup-kill-panel.test.ts tests/unit/tahap6-followup-teks-langsung-units.test.ts tests/integration/tahap6-followup-teks-langsung-berlaku.test.ts tests/unit/tahap6-followup-struktur-units.test.ts tests/integration/tahap6-followup-api.test.ts
