# Laporan — Tahap 4 Opsi B, Minggu 1 butir 4: penanda "perlu ditinjau" untuk pesan terlambat (D-26, T3-F04 / G3-A04)

> Format AGENTS.md §12 (ringkas). **Bukan keputusan gate; tanpa tag.** Semua bukti berstatus **Terbukti simulasi** (database uji PostgreSQL 16 nyata + webhook bertanda tangan + mock Graph; tanpa Meta asli, tanpa AI nyata). **Tidak ada uji nyata.**

## 1. Ringkasan hasil
Pesan pelanggan **langsung** yang waktunya **terbukti** tetapi tiba **lebih dari 10 menit** setelah waktunya (batas yang sama dengan `AUTOMATION_MAX_AGE_MS`) sudah **tidak diproses otomatisasi** sejak Tahap 3 (G2-A03). Yang kurang, dan kini ditambahkan: pesan itu **ditandai "perlu ditinjau"** (`conversations.review_flag = 'pesan_terlambat'`) agar tidak hilang diam-diam. Lencana, filter "Perlu ditinjau", hitungan navigasi, tombol "Tandai sudah ditinjau", dan audit pembersihan **sudah ada** dari Tahap 3 dan dipakai ulang; yang baru hanya satu nilai alasan, satu cabang di `ingest.ts`, dan teks alasan per nilai di UI. **Tidak ada migrasi, tabel, route, atau izin baru.**

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `tahap-4-d26-perlu-ditinjau` (dari `main` `1d63982`). Commit: lihat deskripsi PR. Tag diusulkan: **tidak ada**.

## 3. Status fitur (istilah §4)
| Butir | Status |
|---|---|
| Penandaan `pesan_terlambat` saat AI Aktif; tidak menimpa tanda lama; tidak untuk AI Off, history, echo, event ganda, atau penggolongan ulang history→langsung | **Terbukti simulasi** (10 tes integrasi + 4 mutan tertangkap) |
| Tampil di inbox: lencana (dengan alasan), filter, hitungan, pembersihan teraudit | **Terbukti simulasi** (API); teks UI: uji statis. Tampilan browser: **Dibuat, belum diuji** (tidak ada E2E untuk teks baru) |
| Pemrosesan otomatis pesan terlambat | **Di luar lingkup** (D-26: tidak diproses; T5-O02 membahas dampaknya pada label otomatis) |
| Uji dengan Meta asli (pesan terlambat sungguhan akibat gangguan webhook) | **Belum dapat diuji** |

## 4. Hasil pengujian
**Simulasi:** berkas baru `tests/integration/tahap4-d26-pesan-terlambat.test.ts` (**10 tes `@tahap-4`**): batas murni (tepat 10 menit layak, +1 ms tidak), 9 menit diproses vs 11 menit ditandai, lencana+filter+hitungan, AI Off tidak ditandai, tanda lama tidak ditimpa, event ganda tidak menandai ulang, pengambilalihan membersihkan, history lama tidak menandai (dibuktikan pesannya benar-benar masuk), reklasifikasi history→langsung tidak menandai, teks UI mencakup setiap alasan. **Uji mutasi (4 mutan, semua tertangkap):** tanpa cabang D-26 · menimpa tanda lama · mengabaikan syarat AI Aktif · menandai pesan hasil penggolongan ulang. **Nyata:** tidak ada. **Belum dapat diuji:** perilaku pada gangguan Meta sungguhan.

## 5. CCP Tahap 4 yang disentuh
Tidak ada CCP Tahap 4 yang dinilai butir ini. Kontrak inti #3 (history/echo tidak memicu otomatisasi) dan #4 (status AI) **tidak berubah**; test Tahap 3 yang ada tetap lulus.

## 6. Regresi
Vitest `@tahap-4` 25 → **35** pada branch ini (dasar `main`); `@tahap-1..3` tidak berubah. Tidak ada tes dihapus/di-skip/dilemahkan. **Catatan merge:** `tests/baseline-counts.json` juga dinaikkan oleh PR butir 2 (`@tahap-4` 66) — setelah keduanya di-merge angka yang benar adalah **76** (25 + 41 + 10); yang di-merge belakangan menjumlahkannya.

## 7. Perubahan database
Tidak ada.

## 8. Environment
Development saja; staging/production tidak diubah. Tidak memerlukan feature flag baru: perilaku menempel pada inbox Tahap 3 (flag `inbox`) dan hanya menambah penanda; tidak ada pengiriman, AI, atau job baru.

## 9. Temuan
| ID | Prioritas | Temuan | Status |
|---|---|---|---|
| M1-4-A | Rendah | Tanda lama (mis. `urutan_tidak_pasti`) tidak ditimpa oleh `pesan_terlambat`; setelah ditinjau, pesan terlambat berikutnya menandai lagi. Artinya satu percakapan menampilkan **satu** alasan sekaligus | **Tertutup** — diputuskan pemilik 29 Nov 2026 ("oke setuju"; D-36) |
| M1-4-B | Rendah | Tanda hanya dibuat saat AI Aktif; bila AI Off, pesan terlambat tidak ditandai karena manusia yang menangani | Dicatat (ASUMSI mengikuti perilaku `urutan_tidak_pasti` Tahap 3) |
| M1-4-C | Sedang | Awal pengerjaan, tes history saya lulus kosong (helper memakai `phone_number_id` yang tidak terpetakan sehingga tidak ada pesan masuk). Ditemukan lewat tinjauan mutan, diperbaiki dengan asersi bahwa pesan history benar-benar tersimpan | Diperbaiki |

## 10. Asumsi
D-26 (Diputuskan 28 Nov 2026) dan **D-36** (Diputuskan 29 Nov 2026: satu alasan "perlu ditinjau" per percakapan, alasan lama tidak ditimpa). ASUMSI tersisa: M1-4-B (tanda hanya dibuat saat AI Aktif, mengikuti pola Tahap 3).

## 11. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta/Halo AI; data uji sintetis (`1555…`); guard dan secret scan lulus (hasil di PR).

## 12. Prasyarat berikutnya
Audit independen; konfirmasi pemilik atas M1-4-B.
