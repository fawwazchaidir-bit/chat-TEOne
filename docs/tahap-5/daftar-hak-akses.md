# Daftar hak akses Tahap 5

Semua diperiksa **di server** pada setiap permintaan (default menolak; penolakan per pengguna mengalahkan peran). Semuanya bercakupan channel. Definisi **global** dan data **tanpa channel** memerlukan cakupan **semua channel**.

| Kunci | Prompt §21 | Berlaku pada |
|---|---|---|
| `label.view` | lihat label | chip/daftar label pada chat di channel itu; filter label inbox |
| `label.manage` | kelola label | definisi label (global → semua channel) |
| `label.apply` | tambah/hapus label di chat | percakapan di channel itu (atau percakapan yang dialihkan ke tim pengguna) |
| `labelrule.view` | lihat aturan | aturan untuk channel itu; hasil pemrosesan |
| `labelrule.manage` | kelola dan aktifkan aturan | aturan untuk channel itu (aturan semua-channel → semua channel); proses ulang |
| `labelrule.simulate` | simulasi aturan | aturan untuk channel itu; simulasi draf: izin di ≥ 1 channel |
| `pipeline.view` | lihat pipeline | data pipeline di channel itu (tanpa channel → semua channel) |
| `pipeline.create` | buat data pipeline | data di channel itu; dari chat: chat yang boleh diakses |
| `pipeline.update` | ubah data pipeline | data di channel itu; mengaitkan/melepas chat |
| `pipeline.archive` | arsipkan data pipeline | data di channel itu |
| `pipeline.manage` | kelola definisi pipeline dan status | pipeline, status, alasan gagal, kategori keluhan (global) |
| `report.view` | lihat laporan (`laporan.lihat`) | angka laporan channel itu |
| `data.export` | ekspor data (`data.ekspor`) | ekspor CSV; **juga** perlu izin lihat dataset yang bersangkutan |

Catatan penamaan: prompt menyebut `laporan.lihat` dan `data.ekspor`; kunci yang sudah ada di registri (`report.view`, `data.export`) **dipertahankan** (registri hanya bertambah; mengganti nama akan merusak izin yang sudah tersimpan).

## Peran awal (hanya instalasi baru; peran yang sudah ada di database tidak berubah)
- **Manajer**: hanya **melihat** (`label.view`, `labelrule.view`, `pipeline.view`, `report.view`).
- **Admin Admisi / Hotline / Kemitraan** (cakupan fungsi): `label.view/apply`, `labelrule.view/manage/simulate`, `pipeline.view/create/update/archive`, `report.view` pada channelnya. **Tanpa** `data.export`; `label.manage` dan `pipeline.manage` bercakupan fungsi **tidak cukup** untuk definisi global.
- **Super Admin** selalu boleh.

## Aksi akses percakapan (kontrak inti #1)
`label`→`label.apply`, `label_view`→`label.view`, `pipeline`→`pipeline.create` ditambahkan ke aturan akses percakapan: anggota tim tujuan pada percakapan yang **dialihkan** mendapat akses hanya untuk percakapan itu (bukan seluruh channel), kecuali ditolak eksplisit.
