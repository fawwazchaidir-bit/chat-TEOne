# Tangkapan layar P115-1/P115-2 (halaman pengaturan follow-up)

Bukti visual **simulasi** untuk PR P115-1/P115-2 ([ADR-0050](../../../adr/0050-konkurensi-simpan-pengaturan-follow-up-token-versi-dan-konfirmasi-hapus-frasa-bawaan.md)). Diambil otomatis oleh spec E2E `tests/e2e/tahap6-followup-ui.spec.ts` (skenario 2b dan 2c) pada database E2E sekali pakai, **tanpa data pelanggan**: nama, surel, tim, dan frasa semuanya sintetis ("CONTOH"/"E2E"). Tidak ada Meta, provider AI, atau nomor operasional yang terlibat.

Cara membuat ulang (opsional; tanpa variabel ini spec tidak mengambil gambar):

```bash
E2E_SHOT_DIR=/jalur/keluaran E2E_SHOT_VIEWPORT=1440x900 npm run e2e -- tests/e2e/tahap6-followup-ui.spec.ts   # lebar komputer
E2E_SHOT_DIR=/jalur/keluaran E2E_SHOT_VIEWPORT=390x844  npm run e2e -- tests/e2e/tahap6-followup-ui.spec.ts   # lebar HP
```

| Berkas | Yang ditunjukkan |
|---|---|
| `*-p115-1-simpan-ditolak-basi.png` | Pengelola kedua menyimpan dari tampilan basi: ditolak dengan peringatan, ketikannya masih di layar, dan ringkasan "Perubahan Anda yang belum tersimpan" tercantum |
| `*-p115-1-sesudah-muat-ulang.png` | Sesudah "Muat ulang pengaturan": nilai terbaru (termasuk frasa pengelola pertama) dan catatan yang menyebut perubahan yang dibuang |
| `*-p115-2-konfirmasi-hapus-frasa-bawaan.png` | Konfirmasi inline saat frasa bawaan akan dihapus, dengan akibatnya (pelanggan dan tombol template tidak lagi tercatat berhenti otomatis) |

`komputer-1440-*` = lebar 1440 px; `hp-390-*` = lebar 390 px. Bar ungu "LINGKUNGAN DEVELOPMENT — BUKAN PRODUCTION" yang tampak di tengah gambar HP adalah artefak tangkapan halaman penuh dengan elemen tetap, bukan kerusakan tata letak. Pembaca layar **tidak** diuji.
