# Perubahan database dan migrasi (Tahap 5)

> Semula bernomor 0009–0010. Dinomori ulang 24 Des 2026 karena nomor itu sudah dipakai Tahap 4 di `main`; isi SQL sama.

Migrasi hanya **maju** dan **expand-only** (tabel/trigger/indeks baru; tidak ada `DROP`/`TRUNCATE`/`DELETE` atau perubahan kolom pada tabel lama). Diuji pada **database kosong** dan pada **snapshot data Tahap 1–4** (0000–0019) (`tests/integration/tahap5-migration.test.ts`): 0 kehilangan data, tabel baru kosong, status AI percakapan utuh, diulang = idempoten.

## 0020_tahap5_label_pipeline_laporan (dibangkitkan drizzle-kit)
11 tabel: `labels`, `conversation_labels`, `conversation_label_events`, `label_rules`, `label_rule_versions`, `label_auto_runs`, `pipelines`, `pipeline_statuses`, `pipeline_options`, `pipeline_items`, `pipeline_item_events`. Constraint CHECK/UNIQUE (nama unik tanpa peduli huruf, tanpa spasi ganda/karakter kontrol; warna; kategori; prioritas; tenggat; nilai ≥ 0 dst.). **Tidak ada `ON DELETE CASCADE`/`SET NULL`** (diuji dari katalog PostgreSQL) — menghapus induk yang dipakai ditolak.

## 0021_tahap5_penjaga_integritas (kustom)
| Kode | Penjaga |
|---|---|
| **TE015** | `conversation_labels`/`conversation_label_events`: channel label = channel percakapan; pasangan tidak dapat dipindah |
| **TE016** | `pipeline_items`: status/opsi/kategori keluhan milik pipeline yang sama; chat = channel yang sama; tidak pindah pipeline. `pipelines`: jenis tidak berubah. `pipeline_statuses`/`pipeline_options`: tidak pindah pipeline; kategori keluhan hanya pipeline komplain |
| **TE017** | alasan gagal **wajib** bila status Gagal; alasan harus sah |
| **TE018** | `pipeline_items`, `label_rules`: **versi harus naik tepat 1** pada setiap UPDATE (tidak ada penimpaan diam-diam) |
| `42501` | `conversation_label_events`, `label_rule_versions`, `pipeline_item_events` **append-only** (trigger; hak UPDATE/DELETE/TRUNCATE juga dicabut dari peran aplikasi di `db/grants.sql`) |
| — | `closed_at`/`status_changed_at` **dihitung trigger** dari kategori status |
| — | `conversation_labels` menaikkan `conversations.change_at` (fungsi Tahap 3) agar chip label ter-refresh |
| — | indeks `conversations_created_idx` (laporan percakapan baru) |

Tidak ada data yang dibuat migrasi (tiga pipeline default dibuat atas tindakan eksplisit pengguna).

## Perubahan kode bersama (aditif)
`ConvAction` +3 aksi; registri izin +9 kunci (+4 kunci lama `available: true`); `PG_ERR` +4 kode; registri subscriber event pesan → per proses (`globalThis`; ADR-0012 §9); `runMaintenance` + `runPendingLabelRuns`; `ListItem.labels` dan filter `labelId` pada inbox.
