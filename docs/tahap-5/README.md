# Tahap 5 — Label, pipeline, dan laporan dasar

> **Status jujur:** dibuat dan diuji dengan **database nyata + browser nyata + webhook bertanda tangan**, tetapi Meta diganti **mock** → seluruh bukti berstatus **Terbukti simulasi**. **Belum dapat diuji:** uji nyata dengan nomor uji (Meta asli). Semua fitur di balik flag **`labels_pipelines` (default MATI)**.
> **Gate masuk (24 Des 2026):** Gate 3 dan Gate 4 tercatat **LANJUT TERBATAS** ([`gate-3.md`](../gates/gate-3.md), [`gate-4.md`](../gates/gate-4.md), D-50, D-52). Branch sudah disesuaikan dengan `main`. Tahap 5 **belum diaudit dan belum diterima**.
> **Catatan saat dibangun (29 Nov):** prompt mensyaratkan "Gate 3 diterima", sedangkan `docs/gates/gate-3.md` tidak ada (Gate 2 baru "LANJUT TERBATAS" per keputusan pemilik 26 Nov 2026, `docs/gates/gate-2.md`). Dikerjakan atas **instruksi eksplisit pemilik di sesi pengerjaan ("LANJUT KERJAKAN GATE 5 DULU")**, tanpa tag penerimaan dan tanpa klaim gate (lihat ADR-0012).

| Dokumen | Isi |
|---|---|
| [`../prompts/tahap-5.md`](../prompts/tahap-5.md) | Prompt Tahap 5 (v2) disimpan **utuh** |
| [`../adr/0012-…`](../adr/0012-label-pipeline-laporan-model-data-izin-dan-batas-modul-tahap-5.md) | Model data, izin, batas modul, pelonggaran tes arsitektur yang sempit |
| [`../adr/0013-…`](../adr/0013-pemrosesan-label-otomatis-idempoten-tanpa-efek-keluar-tahap-5.md) | Pemrosesan label otomatis: idempoten, tanpa backfill, tanpa efek keluar |
| [`panduan-label-dan-aturan.md`](panduan-label-dan-aturan.md) | Panduan label dan aturan otomatis (termasuk perilaku saat AI Off) |
| [`panduan-pipeline.md`](panduan-pipeline.md) | Panduan pipeline dan relasinya dengan chat |
| [`definisi-metrik-laporan.md`](definisi-metrik-laporan.md) | Definisi setiap metrik laporan |
| [`daftar-hak-akses.md`](daftar-hak-akses.md) | Daftar hak akses Tahap 5 |
| [`perubahan-database.md`](perubahan-database.md) | Perubahan database dan migrasi 0020–0021 |
| [`lembar-pencocokan-metrik.md`](lembar-pencocokan-metrik.md) | Hitungan manual vs angka laporan (CCP 5.7) |
| [`../reports/tahap-5.md`](../reports/tahap-5.md) | Laporan akhir (format AGENTS.md §12) |

## Status fitur (istilah AGENTS.md §4)
| Butir | Status |
|---|---|
| Label (definisi, arsip, pemakaian) dan label manual di chat + riwayat | **Terbukti simulasi** |
| Aturan label otomatis kata/frasa (berversi, aktivasi, simulasi, hasil, proses ulang) | **Terbukti simulasi** |
| Kondisi label berbasis AI | **Belum dibuat** (di luar lingkup default prompt §1; setelah go-live, D-04) |
| Pemilihan agent pada aturan di UI | **Belum dibuat** (API mendukung `agentId`; agent Tahap 4 sudah ada, pilihan di UI belum) — ditandai "Belum tersedia · Tahap 5" |
| Tiga pipeline default, status berkategori, tujuh kolom + Nilai/Alasan gagal/Sumber lead/Kategori keluhan | **Terbukti simulasi** (isi default = **ASUMSI D-11**; kategori keluhan sesuai D-23) |
| Konflik edit terdeteksi, relasi chat utuh, tanpa kebocoran chat | **Terbukti simulasi** (integrasi + E2E G6) |
| Laporan (8 kelompok metrik) dan ekspor CSV teraudit | **Terbukti simulasi** (angka dicocokkan dengan hitungan manual) |
| Rincian eskalasi per **alasan** | **Belum tersedia** (alasan sudah dicatat Tahap 4 di `ai_escalations`; laporan belum membacanya) |
| Papan kanban (opsional) | **Belum dibuat** |
| Integrasi Training & Operations | **Di luar lingkup** (hanya ID stabil: `pipeline_items.id`, `contacts.public_ref`) |
| Uji nyata dengan nomor uji (Meta asli) | **Belum dapat diuji** |

## Menyalakan
Super Admin menyalakan flag `labels_pipelines` di **Kill switch & flag**. Sebelum itu, menu "Label & aturan", "Pipeline", dan "Laporan" tetap menampilkan **Belum tersedia · Tahap 5**. Setelah menyala: buat definisi (Pipeline → Definisi pipeline → "Buat tiga pipeline default"), beri izin Tahap 5 pada peran, lalu buat label dan aturan.
