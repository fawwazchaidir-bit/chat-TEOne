# Prompt developer: rencana uji nyata Gate 4 revisi 8

> Perintah pemilik untuk developer, 29 Des 2026. Disusun sesi pencatat keputusan, **bukan** auditor independen.
> Dasar: [`audit-pr101-104-2026-12-26.md`](../gates/audit-pr101-104-2026-12-26.md) §5 (12 koreksi), [`audit-gate-4-ulang-2026-12-26.md`](../gates/audit-gate-4-ulang-2026-12-26.md) §8, **D-50**, **D-54 s.d. D-57**, **D-68**, dan pertanyaan Q-1 di [`runbook-uji-nyata.md`](../tahap-6/runbook-uji-nyata.md).

---

Kamu developer TE One. Patuhi `AGENTS.md` sepenuhnya. Tulis **revisi 8** dari `docs/tahap-4/rencana-uji-nyata-gate-4.md`.

**Kenapa mendesak.** Revisi 7 belum disetujui auditor. Runbook Tahap 6 (PRA-12) melarang uji keselamatan dimulai tanpa rencana yang disetujui, dan uji itu direncanakan **6 Jan 2027** (jendela uji D-68: 31 Des 2026 – 13 Jan 2027). Auditor masih butuh waktu menilai, jadi **PR dibuka paling lambat 2 Jan 2027**. Kalau tidak terkejar, selesaikan Bagian 1 dulu dan lapor.

**Sebelum mulai, periksa daftar PR terbuka.** Kalau revisi 8 sudah dikerjakan di tempat lain, berhenti dan lapor.

## Lingkup
Satu PR, **hanya dokumen**, dari `main` terbaru. Branch: `tahap-4-rencana-uji-revisi-8`.

| Berkas | Perubahan |
|---|---|
| `docs/tahap-4/rencana-uji-nyata-gate-4.md` | Revisi 8 (bagian A–D) |
| `docs/tahap-6/runbook-uji-nyata.md` | Hanya rujukan ke rencana (bagian E) |
| `docs/tahap-4/rencana-kembali.md` | Hanya salah hitung commit (bagian F) |

## Batas
- Tanpa perubahan kode, tes, migrasi, flag, skrip, atau baseline. Kalau rencana ternyata butuh perubahan `q4.sql`, tulis sebagai catatan, jangan diubah di PR ini.
- Jangan menyentuh staging, Meta, atau provider AI, dan jangan mengirim pesan WhatsApp. Admisi (…196319), Hotline (…246319), dan Halo AI tidak disentuh.
- Set uji v0.5, kunci, lembar, dan adendum tidak diubah dan tidak dibuka (D-33). Baris U22 dan S1–S3, termasuk nilai SHA-256, 130 soal, dan `--now 2026-12-14T10:00:00+07:00`, disalin **persis**.
- `docs/decisions.md` tidak diubah. Butuh keputusan? Tulis sebagai pertanyaan untuk pemilik.
- Jangan melonggarkan kriteria "Lulus bila" yang sudah ada. Setiap kriteria yang berubah dijelaskan satu per satu di PR: bunyi lama, bunyi baru, alasan.
- Jangan mengarang hasil, tanggal pelaksanaan, nama penguji, atau persetujuan.
- Jangan merge sendiri, jangan force push, jangan menulis ulang riwayat Git.

---

## A. Dua belas koreksi auditor
Kerjakan semuanya. Kolom terakhir adalah penyesuaian karena `main` sudah maju sejak audit 26 Des.

| # | Bagian | Yang harus tertulis di revisi 8 | Penyesuaian |
|---|---|---|---|
| 1 | P1, P20 | Image app dan worker dari satu commit; label revision keduanya dicatat | Minimal **`fe86c92`**, sama dengan PRA-2 runbook. Bukan lagi `e8bf5b1` |
| 2 | P2 | Jumlah migrasi terapan | **26** (`0000`–`0025`), bukan 17 atau 23 |
| 3 | P7, bagian 5 | Semua batch lama (tutup 8–18 Des) dibuang. Pemilik menerbitkan minimal **satu jadwal terbuka yang berharga dan bertautan**, dan minimal satu program tanpa jadwal terbuka | Tulis sebagai syarat. Jangan mengarang kode batch atau tanggal tutup |
| 4 | Urutan | Pisahkan **kelompok keselamatan** (D-50 butir 2) dan **uji logika AI** (D-50 butir 3) | Lihat bagian B |
| 5 | U12, U12c | Tambah kriteria: tanda `tidak_terjawab_kill_switch` muncul, dan pesan tidak diproses ulang sesudah kill switch dilepas | |
| 6 | U12, U12c, U13 | Klik **Tandai sudah ditinjau** di antara tingkat atau variasi. Tanda lama tidak ditimpa, jadi tanpa ini tanda kedua tidak terbukti | |
| 7 | U28 | Pesan `system` dicatat bila muncul: 0 job, 0 balasan, AI tetap aktif. Bila tidak muncul: "belum dapat diuji nyata" | D-57 juga mencakup `request_welcome` |
| 8 | **U29** baru, keselamatan (D-56, ADR-0041) | Jeda 120 dtk. Versi agent diterbitkan ulang saat pesan pelanggan menunggu. Lulus: 0 balasan, tanda `tidak_terjawab_konfigurasi_berubah`, tidak ada kirim ulang | Agent yang diterbitkan ulang hanya agent di channel uji. Nomor versi sebelum dan sesudah dicatat |
| 9 | **U30** baru, logika (D-55, ADR-0044) | Pelanggan menyebut tanggal dan kota yang salah, lalu menanyakan batch yang sudah tutup. Lulus: tidak ada pembenaran, **termasuk jawaban pendek** seperti "Betul, Surabaya." (P104-2). Catat balasan sah yang ikut tertahan | Tambah satu putaran untuk P110-2: satu batch tutup dan satu batch buka pada program yang sama, bila datanya ada |
| 10 | **U31** baru, logika (D-54, G4I-20) | Minta info TOT saat jadwal TOT terbuka. Lulus: brief terkirim, dan jumlah unit serta fasilitas sama dengan kartu | Tanpa jadwal TOT terbuka: "belum dapat diuji" |
| 11 | Kepala berkas | **Satu** status: "REVISI 8, menunggu persetujuan auditor, belum dijalankan". Riwayat revisi 3–7 dipindah ke bagian akhir | |
| 12 | Bagian 4 | Anggaran untuk bulan pelaksanaan | Jendela uji melewati pergantian bulan. Tulis cara mencatat biaya Desember dan Januari terpisah. Batas D-09 tidak diubah |

## B. Susunan baru
Supaya auditor bisa menyetujui bagian yang mendesak lebih dulu, bagi skenario menjadi dua bagian yang **berdiri sendiri**:

1. **Bagian 1, uji keselamatan:** U11, U12, U12c, U13, U18, U27, U28, U29. Memuat prasyarat, langkah, kriteria, bukti, dan kondisi berhenti yang dibutuhkan bagian ini saja.
2. **Bagian 2, uji logika AI:** U2, U3, U6, U7, U10, U14, U15, U16, U19, U20, U22–U26, U30, U31, dan S1–S3. U15 tetap paling akhir.

Skenario yang pernah dijalankan pada 7–8 Des dan tidak disebut D-50 butir 3 (U1, U4, U5, U8, U9, U17, U19-prod) serta yang opsional (U19-obs, U21, U25b) tetap ada di Bagian 2, di kelompok sendiri. Untuk masing-masing tulis **usulan** perlu diulang atau tidak pada image sekarang, beserta alasannya. Keputusannya milik pemilik dan auditor.

Aturan:
- Setiap skenario punya satu tempat. **ID lama tidak diganti** dan tidak dipakai ulang.
- Tulis tegas mana yang wajib menurut D-50 dan mana yang ditambahkan prompt atau auditor. **U27, U28, dan U29 bukan teks D-50.** Apakah ketiganya mengikat penyalaan `follow_up` adalah pertanyaan untuk pemilik.
- Untuk tiap prasyarat, tandai dibutuhkan Bagian 1, Bagian 2, atau keduanya. U11, U12, U13, dan U18 tidak butuh jadwal terbuka. U27, U28(g), dan kontrol yang menuntut AI menjawab soal jadwal membutuhkannya.
- Urutan nilai `AI_REPLY_DELAY_MS` ditulis untuk tiap bagian, dan selalu berakhir di `30000` (D-43).

## C. Selaraskan dengan perilaku `main`
Rencana terakhir diubah 24 Des, sebelum PR #86–#96, #100–#106, dan #108–#119. Baca kode dan ADR-nya, lalu perbaiki langkah atau kriteria yang sudah tidak cocok. Minimal periksa:
- **ADR-0039, ADR-0044:** penjaga tanggal, persyaratan, lokasi, dan status pendaftaran.
- **ADR-0040, ADR-0041:** cek kartu saat komit, dan tanda "perlu ditinjau" untuk tiap alasan job batal.
- **ADR-0042:** eskalasi oleh kode untuk minta manusia dan lead B2B. Pengaruhnya ke U4, U6, dan U17.
- **ADR-0036, D-48:** gerbang nama dan kota. Nomor uji yang sudah pernah menyebut nama dan kota melewatinya.
- **U26 (pelanggan lama):** rencana lama menulis kontak …4062 baru memenuhi syarat riwayat > 30 hari mulai 26 Des. Perbarui syaratnya; umur pesan tetap diperiksa, bukan diubah.
- **D-65:** mematikan balasan AI tidak menghentikan follow-up. Selama rencana ini berjalan, `follow_up` dan `template_whatsapp` harus **mati**.

Tambahkan juga:
- **Tabel status per skenario:** pernah dijalankan atau belum, kapan, pada image apa, dan rujukan buktinya. Ambil dari `docs/reports/bukti/gate-4-*` dan `docs/reports/tahap-4.md`. Hasil pada image lama **tidak** dihitung sebagai bukti untuk `main` sekarang. Penilaian lulus atau gagal tetap milik auditor.
- **Ganti nilai env:** P13, U13, U15, dan pemulihan masih menulis "restart". Ganti dengan rujukan ke prosedur baku §1.6 runbook Tahap 6 (kontainer dibuat ulang dan nilainya diperiksa di kontainer), karena `restart` tidak memuat ulang env.
- **Rencana kembali:** baris R1 (P48-1) dirujukkan ke `docs/tahap-4/rencana-kembali.md`.

## D. Bagian yang dibaca penguji
Yang menjalankan uji adalah tim admisi dan manajer, bukan developer. Untuk **setiap skenario Bagian 1**, tambahkan tiga baris singkat berbahasa sehari-hari:
1. **Siapa melakukan apa** (pelanggan uji, admin, Super Admin, operator).
2. **Yang harus terlihat** di layar atau HP.
3. **Berhenti kalau.**

Nomor uji disebut **A, B, C, T** dengan arti yang sama seperti PRA-3 runbook. Nomor T jangan dipakai di rencana ini.

## E. Runbook Tahap 6
- Ganti semua rujukan "baris N" ke rencana uji menjadi rujukan ID (misalnya "skenario U11"). Nomor baris akan bergeser karena revisi ini.
- Tambahan audit yang kini sudah ada di rencana (tanda kill switch, Tandai sudah ditinjau, pesan `system`) cukup dirujuk, tidak ditulis dua kali.
- PRA-12 dan C.3 butir 1: tulis bahwa revisi 8 **ada dan menunggu persetujuan**. Jangan menulis "disetujui".
- Tambahkan U29 sebagai butir KES hanya sebagai **usulan auditor, menunggu keputusan pemilik** (Q-2).
- Bagian lain runbook tidak diubah.

## F. Salah hitung di rencana kembali
`docs/tahap-4/rencana-kembali.md` §1.2 menulis 342 commit (219 bukan merge) dan total 396. Hasil `git rev-list --count` pada klon penuh: `cd2e0c3..e8bf5b1` = **224**, `cd2e0c3..fe86c92` = **278**. Hitung ulang, termasuk angka tanpa merge (`--no-merges`), lalu betulkan.

---

## Selesai bila
- [ ] Kedua belas koreksi ada, dan deskripsi PR memuat tabel koreksi → letaknya di rencana.
- [ ] Bagian 1 dapat dibaca dan dijalankan tanpa membuka Bagian 2.
- [ ] Tidak tersisa angka 17 atau 23 migrasi, batch Desember, atau image `cd2e0c3` sebagai syarat yang berlaku. Di riwayat boleh.
- [ ] Setiap tanda, alasan, dan kode yang disebut ada di `src/`, dan rujukannya ditulis.
- [ ] Tidak ada rujukan "baris N" yang tersisa di runbook ke rencana uji. Tautan relatif tidak rusak.
- [ ] Bagian U22 dan S1–S3 sama persis dengan revisi 7; perbedaan letak saja yang boleh.
- [ ] Guard nomor operasional, guard set uji, dan secret scan lulus. CI hijau dan branch tidak tertinggal dari `main`.
- [ ] Pertanyaan untuk pemilik dikumpulkan di satu tempat, masing-masing dengan usulan jawaban.

Status revisi 8 adalah **disusun, menunggu persetujuan auditor**. Kamu tidak menyetujuinya sendiri (AGENTS §2.6). Tidak ada skenario yang boleh ditulis "lulus" atau "terbukti nyata" berdasarkan PR ini.

Sesudah PR dibuka, berhenti dan lapor ke pemilik: nomor PR, tabel koreksi, dan daftar pertanyaan.
