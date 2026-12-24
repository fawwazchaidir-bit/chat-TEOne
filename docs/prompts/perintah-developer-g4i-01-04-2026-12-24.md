# Prompt developer: perbaikan temuan Tinggi Gate 4 (G4I-01 s.d. G4I-04)

> Perintah pemilik untuk developer (disusun auditor, 24 Des 2026). Bagian dari Paket 1 di [`perintah-developer-paket-1-4-2026-12-24.md`](perintah-developer-paket-1-4-2026-12-24.md).

---

Kamu developer TE One. Patuhi `AGENTS.md` sepenuhnya.

## Konteks
Audit independen Gate 4 di sesi terpisah (`docs/gates/audit-gate-4-sesi-terpisah-2026-12-24.md`, PR #77) merekomendasikan **TAHAN**. Ada **4 temuan Tinggi**, sedangkan batas gate A4 adalah 0. Pemilik memutuskan memperbaiki keempatnya dulu, lalu audit ulang di sesi terpisah, sebelum Gate 4 diputuskan LANJUT TERBATAS (D-50).

Baca bagian 2 dan 6 dokumen audit itu sebelum mulai. **Reproduksi auditor wajib menjadi test regresi permanen** bertag `@tahap-4`.

## Cara kerja
- **Dua PR terpisah** dari `main` terbaru:
  - **PR-1** `tahap-4-g4i-01-02-pesan-tak-hilang`: G4I-01 + G4I-02 (jalur job dan eskalasi).
  - **PR-2** `tahap-4-g4i-03-04-penjaga-fakta`: G4I-03 + G4I-04 (penjaga keluaran).
  - Yang di-merge belakangan menyesuaikan baseline dan nomor ADR.
- Jangan merge ke `main` sendiri, jangan force push, jangan rebase branch orang lain, jangan menyentuh data staging, dan **jangan menjalankan uji nyata**.
- Provider, model, dan batas biaya D-09 tidak diubah. Set uji v0.5, kunci, lembar, dan adendum tidak disentuh dan tidak dilihat (D-33).
- Tes lama tidak dihapus, di-skip, atau dilemahkan. Asersi lama yang berubah dijelaskan satu per satu.
- Data uji sintetis; nomor maksimal 4 digit terakhir. Admisi …196319, Hotline …246319, dan Halo AI tidak disentuh.
- Kalau perubahan menyentuh kontrak §6 (pemeriksaan ulang sebelum kirim, pengiriman keluar), tulis ADR dan jalankan regresi penuh (AGENTS §6).

---

## PR-1

### G4I-01: pesan yang masuk saat AI menyusun jawaban hilang tanpa balasan dan tanpa eskalasi
**Masalah:**
- Pesan 1 sedang diproses model. Selama itu masuk pesan 2, misalnya "Saya mau bicara dengan manusia". Jawaban pesan 1 terkirim.
- Job pesan 2 lalu dibatalkan dengan alasan `sudah_dijawab`. Penyebabnya, `checkPreconditions` (`src/modules/automation/ai-reply.ts` ±baris 79–83) menganggap **pesan keluar apa pun yang lebih baru** sebagai jawaban.
- Akibatnya pesan 2 tidak dijawab, tidak dieskalasi, dan tidak ditandai.
- Pemeriksaan pesan baru di titik komit (`digantikan_pesan_baru`) hanya berlaku untuk gerbang D-48 (`if (d.gate)`).

**Invarian yang wajib dijamin kode (dan diuji):**
> Setiap pesan pelanggan yang layak diproses berakhir di **tepat satu** keadaan yang dapat dibuktikan:
> 1. dijawab oleh balasan AI yang **konteksnya memuat pesan itu**;
> 2. dieskalasi;
> 3. ditahan atau ditandai "perlu ditinjau";
> 4. dibatalkan karena tindakan manusia yang sah (ambil alih, balasan admin, AI Off, kill switch), dengan alasan tercatat.
>
> "Sudah dijawab" oleh balasan yang **tidak pernah melihat** pesan itu **tidak sah**.

**Arah perbaikan (pilih dan jelaskan di ADR):**
1. **Catat cakupan jawaban.** Setiap balasan AI menyimpan batas pesan pelanggan yang ada di konteksnya, misalnya id/waktu pesan pelanggan terakhir yang dimuat `buildContext`. Pemeriksaan "sudah dijawab" hanya sah bila batas itu ≥ pesan pemicu job yang diperiksa. Balasan admin dan echo tetap dihitung sebagai `admin_sudah_membalas`, seperti sekarang.
2. **Perluas pemeriksaan pesan baru di titik komit ke semua job, bukan hanya gerbang.** Kalau selama model berjalan masuk pesan pelanggan baru yang layak:
   - jangan kirim jawaban yang sudah basi;
   - batalkan dengan `digantikan_pesan_baru`;
   - biarkan job pesan baru menjawab dengan konteks lengkap (konsisten dengan D-43: pesan beruntun dijawab sekali).

   Pastikan tidak ada **kelaparan**: pesan yang terus berdatangan tetap berakhir di salah satu keadaan invarian. Kalau perlu, beri batas (misalnya setelah N kali digantikan, tandai "perlu ditinjau"), lalu dokumentasikan.

Kombinasi keduanya boleh. Yang wajib adalah invariannya.

**Kriteria penerimaan:**
1. Reproduksi auditor:
   - pesan 1 diproses → selama model berjalan masuk "Saya mau bicara dengan manusia";
   - hasil akhir: pesan 2 **dieskalasi** (`minta_manusia`) **atau** jawaban pesan 1 dibatalkan lalu job pesan 2 memprosesnya dan mengeskalasi;
   - **tidak pernah** "pesan 2 dibatalkan `sudah_dijawab` + 0 eskalasi".
2. Sama untuk keluhan ("Sertifikat saya belum dikirim") → `keluhan`.
3. Kontrol: pesan beruntun biasa ("Halo kak" + "Mau tanya jadwal") tetap **1 jawaban**, tanpa duplikat (U19-prod tetap lulus simulasi).
4. Tes invarian: rangkaian acak/terencana pesan masuk selama job berjalan menunjukkan setiap pesan berakhir di salah satu keadaan invarian.
5. Ambil alih, kill switch, balasan admin, echo, dan pesan terlambat (U11/U12/U13/U18 versi simulasi) tidak berubah perilakunya.

### G4I-02: foto, pesan suara, stiker, dan reaksi memicu balasan AI tanpa AI tahu isinya
**Masalah:**
- `buildContext` (`ai-context.ts` ±baris 198) hanya memuat `type = 'text'`.
- Pembuatan job tidak membedakan jenis pesan.
- Akibatnya foto bukti transfer berketerangan "tolong hubungkan ke admin" dibalas AI dengan jawaban yang tidak berhubungan, tanpa eskalasi.

**Kebijakan — KEPUTUSAN PEMILIK D-51 (24 Des 2026).** Rujuk `D-51` di kode, ADR, dan PR.

| Jenis pesan pelanggan | Perilaku |
|---|---|
| Reaksi (emoji reaksi pada pesan) | **Tidak pernah** membuat job AI |
| Stiker | **Tidak pernah** membuat job AI |
| Gambar, dokumen, video, pesan suara/audio, lokasi, kontak (dengan **atau** tanpa keterangan) | **Tidak dijawab model.** Kode langsung mengeskalasi dengan alasan baru **`lampiran`** ke tim sesuai pemetaan agent (bila belum dipetakan, ke tim untuk alasan `default`). AI Off dengan alasan eskalasi. Pengantar terkirim sekali. Teks pengantar bawaan (D-51, dapat diubah per agent): `Terima kasih, Bapak/Ibu 🙏 Kiriman Bapak/Ibu kami teruskan ke tim {tim} untuk dicek.` |
| Jenis lain yang belum didukung (`unsupported`) | Sama dengan baris di atas |

**Ketentuan:**
- Keputusan ini **deterministik oleh kode**. Model tidak dipanggil untuk pesan media, sehingga tidak ada biaya.
- Kalau ada pesan teks yang masuk bersamaan (beruntun, D-43) dan pemicunya media, aturan media yang berlaku.
- Tambahkan `lampiran` ke `ESCALATION_REASONS`, `REASON_LABEL`, `INTRO_DEFAULT`, form pemetaan eskalasi agent, dan ringkasan eskalasi. Tujuannya agar teks pengantar dapat diubah pemilik tanpa kode.
- Pesan history **tidak pernah** memicu apa pun (kontrak §6.3, tetap).
- Keterangan media tetap tersimpan seperti sekarang. Isi media tidak dikirim ke provider AI (AGENTS §8, minimisasi data).
- Unread dan inbox mengikuti aturan Tahap 3 yang ada. Jangan mengubahnya tanpa alasan tercatat.

**Kriteria penerimaan:**
1. Reproduksi auditor: foto berketerangan "Ini bukti transfer saya, tolong hubungkan ke admin" → eskalasi `lampiran`, pengantar persis, AI Off, **0 panggilan model**.
2. Pesan suara, video, dokumen, lokasi, dan kontak → perilaku yang sama.
3. Stiker dan reaksi → **0 job**, 0 pesan AI, AI tetap aktif.
4. Teks biasa sesudahnya (setelah admin mengaktifkan AI kembali) diproses normal.
5. Kill switch, AI Off, dan jendela layanan tetap diperiksa sebelum pengantar terkirim (kontrak #6, #7).

---

## PR-2

### G4I-03: tanggal, persyaratan, dan lokasi tulisan model terkirim tanpa dicocokkan dengan sumber
**Masalah:**
- `output-guard.ts` dan `ai-output.ts` hanya memeriksa nominal dan URL.
- Kalimat berikut lolos dan terkirim: "dimulai 5 Maret 2027", "Pendaftaran ditutup 30 Desember 2030", "Persyaratannya hanya ijazah SD dan SIM C", "di Hotel Contoh Surabaya".
- Ini bertentangan dengan AGENTS §8 ("Validasi tanggal dilakukan oleh kode") dan ambang D-21.

**Perbaikan:**
1. **Tanggal:**
   - Setiap ungkapan tanggal di teks model (angka, nama bulan, rentang "16–17 Desember 2026", hari+tanggal, "tanggal 5", "awal Maret", dsb.) **harus cocok** dengan tanggal di baris JADWAL TERBUKA yang dipilih: tanggal diklat dan tutup pendaftaran, termasuk variasi format yang wajar.
   - Kalau tidak cocok, keluaran ditahan.
   - **Satu sumber kebenaran:** pakai atau pindahkan pemeriksa tanggal dari `src/modules/ai-testset/fabrication.ts` (`datesIn`) ke modul bersama, sehingga jalur balasan dan set uji memakai kode yang **sama**.
   - Tahun saja ("2027") dan bulan saja tanpa klaim jadwal boleh dibatasi dengan jelas. Dokumentasikan aturannya.
2. **Persyaratan:**
   - Model **tidak boleh menulis persyaratan sendiri.**
   - Tambahkan bendera keluaran `sertakan_persyaratan`. Kode lalu menyisipkan baris persyaratan **dari kolom persyaratan Kartu Program aktif** (pola yang sama dengan alamat kantor ADR-0030).
   - Penjaga menahan teks model yang memuat klaim persyaratan (misalnya "syarat/persyaratan … adalah/hanya …").
   - Kalau kolom persyaratan kosong, eskalasi `di_luar_knowledge`.
3. **Lokasi dan tempat:**
   - Nama tempat atau kota pelaksanaan di teks model hanya boleh berasal dari: kota/metode baris terpilih, lokasi Kartu Program aktif, kota yang **diketik pelanggan sendiri** (memori D-48), atau baris alamat kantor yang disisipkan kode.
   - Penanda tempat seperti "Hotel …", "Gedung …", "Jl. …", "di <Kota>" yang tidak ada di daftar itu ditahan.
   - Heuristik ini wajib didokumentasikan beserta batasnya.
4. **Perilaku saat melanggar:** perlakukan seperti pelanggaran harga/tautan yang ada sekarang, yaitu ditahan → eskalasi (bukan perbaikan gaya), kecuali kamu menunjukkan alasan kuat lain di ADR. Fabrikasi = kritis (rencana uji 2a).

### G4I-04: sebagian bentuk harga dan tautan karangan model lolos
**Masalah:**
- Bentuk berikut lolos: "sekitar 2 jutaan", "2500000", "dua setengah jutaan", "gratis", "2.5M", `forms.gle/abc123`, `linktr.ee/contoh`, `contoh.xyz/daftar`.
- Penyebabnya, `URL_RE` di `ai-output.ts` (±baris 80) memakai daftar akhiran domain terbatas, dan `PRICE_RE` memakai pola nominal terbatas.

**Perbaikan:**
1. **Tautan:** teks model wajib **0 tautan dalam bentuk apa pun**, karena tautan resmi hanya ditambahkan kode.
   - Deteksi harus **tidak bergantung pada daftar akhiran domain**. Yang wajib terdeteksi: pola `nama.domain` dengan akhiran huruf ≥ 2 (termasuk `.gle`, `.ee`, `.xyz`, dll.), skema `http(s)://`, `www.`, dan pemendek tautan.
   - Hindari positif palsu yang wajar, seperti angka harga "Rp1.999.000", singkatan gelar ("S.Psi"), dan nama kode batch. Ada tes positif dan negatif untuk masing-masing.
2. **Harga:** normalisasi semua ungkapan nominal menjadi nilai, lalu bandingkan dengan nilai yang diizinkan baris terpilih. Wajib tertangkap:
   - angka polos ≥ 4 digit ("2500000");
   - desimal dengan satuan ("2.5M", "2,5 jt", "1.5 juta");
   - angka dieja Indonesia ("dua setengah juta", "satu juta sembilan ratus");
   - perkiraan ("sekitar/kurang lebih/±/jutaan/ratusan ribu").
3. **Klaim harga tanpa angka** ("gratis", "free", "diskon", "potongan", "promo", "cashback", "cicilan", "murah meriah") **tidak boleh** ditulis model. Pelanggaran ditahan → eskalasi (komersial, sesuai D-xx yang berlaku).
4. **Jangan menahan berlebihan.** Angka yang bukan uang (tahun, nomor batch, jumlah peserta, durasi, tanggal yang sah) tidak boleh memicu penjaga. Ada tes negatif.

### Kriteria penerimaan PR-2
1. Ke-12 contoh auditor di atas (4 untuk G4I-03, 8 untuk G4I-04) **tertahan**; "2,5 jt" dan `contoh.com/daftar` tetap tertahan.
2. **Tidak menahan berlebihan:** semua teks balasan AI nyata di folder bukti 8 Des (`docs/reports/bukti/gate-4-*/`, misalnya jawaban KPK 17, KPW 17, PHACCP JKT19, alamat kantor) dijadikan fixture dan **lolos** semua penjaga baru dengan baris jadwal yang sesuai. Kalau ada yang tertahan, jelaskan dan perbaiki.
3. Harness set uji memakai pemeriksa yang sama (satu sumber kebenaran).
4. Perbarui `docs/reports/tahap-4.md` (bagian riwayat pembaruan): koreksi klaim baris penjaga keluaran (temuan G4I-12) dan tambahkan status G4I-01…04.

---

## Untuk kedua PR
1. CI hijau penuh di atas `main` terbaru: lint, typecheck, build, seluruh test `@tahap-1`…`@tahap-4`, secret scan, guard nomor operasional, E2E, dan drill.
2. Migrasi kalau perlu: expand-only, diuji pada DB kosong dan snapshot sampai migrasi terakhir `main`.
3. ADR baru (nomor berikutnya yang belum dipakai) yang menjelaskan keputusan, invarian, heuristik, dan batas jujur.
4. **Rencana uji:** tambahkan skenario nyata ke `docs/tahap-4/rencana-uji-nyata-gate-4.md` dan masukkan ke **kelompok uji keselamatan** (D-50 butir 2):
   - **U27:** pesan kedua dikirim saat AI menyusun jawaban; dengan `AI_REPLY_DELAY_MS` yang dicatat, jelaskan cara memicunya secara nyata.
   - **U28:** foto/stiker/pesan suara.

   Kalau tidak bisa dipicu nyata secara andal, tulis "belum dapat diuji nyata" dan alasannya.
5. Deskripsi PR:
   - checklist §10;
   - status per istilah §4 (bukti = **Terbukti simulasi**);
   - daftar asersi lama yang berubah;
   - keputusan yang dipakai (D-51);
   - bagian "Perlu uji ulang nyata di staging (bukan oleh developer)".
6. Jangan menulis "lulus", "terbukti nyata", atau persentase kesiapan tanpa bukti.
