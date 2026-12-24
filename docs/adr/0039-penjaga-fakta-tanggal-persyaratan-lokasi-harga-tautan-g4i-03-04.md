# ADR-0039 — Penjaga fakta: tanggal, persyaratan, dan lokasi dicocokkan dengan sumber (G4I-03); harga dan tautan dalam bentuk apa pun (G4I-04)

- **Status:** Diterima untuk implementasi (24 Des 2026; Paket 1b perbaikan temuan Tinggi Gate 4); menunggu audit independen sebelum merge. Bukti = **terbukti simulasi** (provider tiruan, database nyata, fixture teks balasan nyata 8 Des). Perilaku model nyata terhadap penjaga baru **belum diuji** (lihat §7; dilakukan pemilik/operator).
- **Pemicu:** audit independen Gate 4 di sesi terpisah (`docs/gates/audit-gate-4-sesi-terpisah-2026-12-24.md` §6): **G4I-03** (empat kalimat tanggal/persyaratan/lokasi karangan lolos dan terkirim) dan **G4I-04** (delapan bentuk harga/tautan karangan lolos).
- **Mengubah kontrak yang dibekukan (AGENTS.md §6):** **tidak ada**. Penjaga keluaran memperketat validasi yang sudah ada di jalur yang sama (`decideReply` → `guardAnswer`, sebelum pesan dicatat); kontrak #6 (pemeriksaan ulang sebelum kirim otomatis) dan #7 (kill switch) tidak disentuh. Tidak ada migrasi dan tidak ada tabel baru.
- **Keputusan yang dipakai:** **AGENTS §8** ("Harga, jadwal, tanggal tutup pendaftaran, persyaratan, dan tautan hanya boleh berasal dari Kartu Program aktif. Validasi tanggal dilakukan oleh kode, bukan oleh model"), **D-21** (ambang nol jadwal/harga/tautan dikarang), **D-44/ADR-0030** (alamat kantor disisipkan kode; pola yang sama dipakai untuk persyaratan), **D-48/ADR-0036** (pertanyaan persyaratan, memori kota pelanggan), **D-33** (set uji tidak disentuh). Tidak ada ASUMSI baru dari pemilik; semua nilai teknis adalah heuristik pembangun yang batasnya ditulis di §6.

## 1. Akar masalah (dari kode)
- `output-guard.ts` dan `ai-output.ts` hanya memeriksa nominal berawalan `Rp` dan URL. Pemeriksa tanggal ada di `ai-testset/fabrication.ts`, yaitu alat set uji, bukan jalur balasan. Persyaratan dan nama tempat tidak diperiksa sama sekali.
- `URL_RE` memakai daftar akhiran domain terbatas (`com|id|co|net|org|link|me|io|ly|app|my.id|sch.id`). `PRICE_RE` memakai pola nominal terbatas; `\b` sesudah `juta` meloloskan "2 jutaan"/"dua setengah jutaan". Angka polos ("2500000"), "2.5M", dan klaim tanpa angka ("gratis") lolos.

## 2. Satu sumber kebenaran: `src/modules/shared/fact-text.ts`
Modul murni tanpa dependensi (tidak membaca basis data) yang dipakai **kedua** jalur:
- jalur balasan: `ai-output.ts` (`validateAnswerText`, `validateContentOnly`) dan `output-guard.ts` (`checkFacts`, `guardAnswer`);
- indikator fabrikasi set uji: `ai-testset/fabrication.ts` kini **mengimpor** `datesIn` dari modul ini (dan mengekspornya ulang; tes memastikan fungsinya identik dan tabel bulan/regex tanggal tidak lagi diduplikasi).
`decideReply` (dipakai pipeline nyata, simulator, dan harness set uji) memanggil `guardAnswer`, sehingga ketiga pemanggil otomatis memakai kode penjaga yang sama (tes struktural memeriksa simulator dan runner tidak memiliki logika penjaga sendiri).

## 3. G4I-03 — fakta yang tidak boleh dikarang model
Pelanggaran **ditahan lalu dieskalasi** (bukan perbaikan gaya; bukan anggota `FIXABLE_RULES`), seperti pelanggaran harga/tautan yang ada.

### 3.1 Tanggal (`tanggal_tidak_sesuai`)
Sumber sah (`dateFactsFrom`): `trainingDates` dan tutup pendaftaran (`cutoffAt`, dalam WIB) dan `examDate` **baris jadwal terpilih** (program + kode_batch + skema yang dinyatakan model; baris ambigu atau tidak ada ⇒ tidak ada tanggal sah), ditambah tanggal/bulan/tahun yang **diketik pelanggan sendiri** (mengulang tanggal pelanggan bukan fabrikasi).
Yang dinilai pada teks model (`dateClaimsIn`/`checkDateClaims`), dengan variasi format yang wajar:
- tanggal penuh dan rentang ("16–17 Desember 2026", "16 dan 17 Des", "16/12/2026", ISO), dengan atau tanpa hari ("Rabu, 16 Desember 2026"): hari+bulan harus ada pada sumber; bila ada tahun, tahun harus persis pada sumber, **atau** sumber memuat hari+bulan itu tanpa tahun dan tahun tersebut sah dari tanggal sumber lain (mis. tutup pendaftaran ber-tahun) — aturan yang sama dengan indikator set uji;
- "tanggal 5"/"tgl 17–19": hari harus ada pada sumber; bulan saja ("bulan Maret", "awal Maret"): bulan harus ada pada sumber; bulan+tahun ("Maret 2027"): keduanya pada sumber;
- **tahun saja** (2000–2099, mis. "2027"): harus ada pada sumber. Aturan ini sengaja ketat dan terdokumentasi: kalimat seperti "sejak 2010 kami berdiri" juga ditahan (model dilarang membuat klaim tahun; kasus sah jarang). Kode seperti `KPK-2026` dan harga `Rp2.026.000` bukan tahun;
- **kesesuaian hari**: bila hari + tanggal + tahun ditulis ("Selasa, 16 Desember 2026"), nama hari harus cocok kalender (16 Des 2026 = Rabu).
Tidak dinilai (batas jujur): ungkapan relatif ("besok", "minggu depan", "bulan depan"), nama hari tanpa tanggal, dan tanggal yang ditulis dengan kata ("enam belas Desember").

### 3.2 Persyaratan (`persyaratan_dari_model`; `sertakan_persyaratan`)
- Bidang keluaran baru `sertakan_persyaratan` (bersama `program`). Bila benar, **KODE** menyisipkan `Persyaratan: <kolom persyaratan Kartu Program aktif>` (sebelum baris tautan), memakai pola yang sama dengan alamat kantor (ADR-0030). Teks persyaratan tetap melewati `guardComposed` (aturan isi, tanpa batas gaya) dan pemeriksaan akhir.
- Kolom persyaratan **kosong** ⇒ ditahan (`persyaratan:kosong`) ⇒ eskalasi `di_luar_knowledge`. Program tidak ada/tidak diizinkan ⇒ ditahan (`persyaratan:program_tidak_diizinkan`).
- `containsRequirementClaim` menahan kalimat **non-pertanyaan** yang memuat kata syarat/persyaratan bersama predikat ("hanya", "adalah", "cukup", "wajib", ":" berisi, "tanpa", …) atau ungkapan isi persyaratan ("wajib memiliki …", "minimal berusia …", "ijazah minimal …", "lulusan SMA"). **Kalimat tanya tidak dinilai**: D-48 meminta SATU pertanyaan persyaratan ("Apakah Bapak/Ibu sudah memiliki KTP?"). Isi pertanyaan persyaratan tidak diverifikasi terhadap kartu (batas jujur §6).
- Prompt: aturan baru **2c** (jangan menulis persyaratan sendiri; set `sertakan_persyaratan`) dan kalimat tambahan pada **7a**; frasa lama tetap utuh (tes prompt lama tidak berubah).

### 3.3 Lokasi dan tempat (`lokasi_tidak_sesuai`)
`placeClaimsIn` menangkap (a) penanda tempat + nama berkapital ("Hotel …", "Gedung …", "Jl. …", "Aula …", "Universitas …", dst.) dan (b) "di/ke/kota/wilayah/area/daerah" + nama berkapital. Sumber sah (kata-kata tempat harus tersusun dari kata yang ada di sini): `kota`, `metode`, dan lokasi ujian baris terpilih; `lokasi` Kartu Program yang dibahas; **kota yang diketik pelanggan** (pesan pelanggan) dan memori kota (D-48); `alamatKantor` resmi. Daftar kecualian (platform dan sapaan: Zoom, Google Meet, WhatsApp, Bapak/Ibu, Indonesia, nama lembaga) bukan tempat.
Contoh: "di Hotel Contoh Surabaya" ditahan; "di Bandung" lolos bila baris terpilih berkota Bandung; "Saya Chelsea dari Trilogika Edutama" lolos.

## 4. G4I-04 — harga dan tautan dalam bentuk apa pun
### 4.1 Tautan: 0 tautan di teks model (`url_dari_model`)
`containsLinkLike` **tidak bergantung daftar akhiran**: skema `http(s)://`, `www.`, pola `nama.akhiran` dengan akhiran huruf ≥ 2 (kecil, atau KAPITAL dari daftar TLD umum), pemendek tautan (`bit.ly`, `forms.gle`, `linktr.ee`, `wa.me`, `t.me`), alamat IP, dan penyamaran `[.]`/`(dot)`. **Bukan** tautan (tes positif **dan** negatif tiap kelompok): harga ("Rp1.999.000"), gelar ("S.Psi", "dr.Andi", "Pak.Budi"), kode batch ("KPK-17.B", "B-1"), desimal, ekstensi berkas ("bukti.pdf"), dan kalimat tanpa spasi sesudah titik ("Baik.Silakan"; akhiran berkapital campuran dianggap awal kalimat). Template pemilik (`trustedTemplate`: brief, pengantar, persyaratan) tetap memakai pola lama agar template yang ada tidak berubah perilaku. Tautan resmi tetap hanya ditambahkan KODE.
### 4.2 Harga: normalisasi lalu tahan (`nominal_dari_model`)
`moneyMentionsIn` menormalkan semua ungkapan nominal **non-"Rp"** menjadi nilai rupiah dan menahannya: angka polos ≥ 5 digit atau 4 digit bukan tahun ("2500000", "3500"), titik ribuan tanpa "Rp" ("1.999.000"), angka + satuan ("2.5M", "2,5 jt", "750k", "1.5 juta", "2 jutaan"), **kata bilangan** ("dua setengah juta", "sejuta", "lima ratus ribu", "satu juta sembilan ratus ribu"; `wordsToNumber`), dan perkiraan ("jutaan", "ratusan ribu", "puluhan juta"). Yang lolos **hanya** `Rp…` yang persis sama dengan baris terpilih (`maskAllowed`, tidak berubah). Konsekuensi disengaja: ungkapan non-"Rp" ditahan **walau nilainya sama** dengan baris ("2,5 jt" tetap tertahan, sesuai kriteria penerimaan; prompt sudah memerintahkan menulis persis seperti baris). Angka berawalan "0" bukan nominal (awalan telepon; nomor telepon tetap `data_pribadi`: pemeriksaan data pribadi dijalankan lebih dulu).
**Tidak menahan berlebihan:** tahun, nomor batch, jumlah peserta, durasi, jam, kode program, dan angka bukan uang lainnya tidak memicu penjaga (tes negatif).
### 4.3 Klaim harga tanpa angka (`klaim_harga` → eskalasi `komersial`)
"gratis", "free", "cuma-cuma", "bebas biaya", "tanpa biaya", "murah meriah", "termurah", "harga miring/spesial/khusus" dilarang pada teks model. `diskon`, `promo`, `potongan harga`, `cashback`, dan `kuota terbatas` sudah ditegakkan `PROMO_RE` (aturan `promo_atau_kuota`, tidak berubah). `klaim_harga` dipetakan ke alasan eskalasi **komersial** (diskon, nego, paket, cicilan, harga di luar jadwal; ditangani manusia).

## 5. Perubahan lain dan asersi tes lama yang berubah
Prompt (aturan 2, 2c baru, 7a, format JSON `sertakan_persyaratan`), `GuardRow` (kolom jadwal opsional bernama sama dengan kolom `program_batches`), `guardAnswer` (`fakta`), `ModelDecision` (`sertakanPersyaratan`), `escalationReasonFor` (dua pemetaan). Tidak ada migrasi.
Tidak ada tes dihapus, di-skip, atau dilemahkan. Dua asersi lama disesuaikan dan dijelaskan:
1. `tests/unit/tahap4-ai-output-units.test.ts`: bentuk persis keputusan `jawab` (`toEqual`) kini memuat bidang baru `sertakanPersyaratan: false`.
2. `tests/unit/tahap4-output-guard-units.test.ts` ("kalimat sah tentang jadwal/kompetensi lolos"): kalimat "Pendaftaran ditutup pada 9 Desember." dulu lolos **tanpa sumber** (itulah celah G4I-03). Kini diuji dengan baris jadwal yang memuat tanggal itu (hasil tetap lolos, tujuan tes — kalimat tentang jadwal bukan janji komersial — tetap diperiksa) dan, tanpa sumber, ditahan `tanggal_tidak_sesuai`.
Jumlah per tag tidak turun; baseline `@tahap-4` hanya naik.

## 6. Batas jujur
- **Heuristik regex.** Tanggal ditulis dengan kata, ungkapan relatif, nama hari tanpa tanggal, dan nama tempat ditulis huruf kecil tidak terdeteksi. Nama tempat berkapital yang bukan tempat (mis. nama program berkapital sesudah "di") dapat ditahan sebagai positif palsu; akibatnya aman (eskalasi), bukan kebocoran. Daftar kecualian tempat (platform, sapaan, lembaga) perlu diperluas bila uji nyata menemukan positif palsu.
- **Pertanyaan persyaratan** tidak diverifikasi terhadap kartu; hanya klaim yang ditahan.
- **Tanggal bertahun yang disimpulkan.** Model menulis "20–22 Januari 2027" bila baris hanya "20-22 Jan" dan tahun sah dari tanggal lain (tutup pendaftaran); jika tahun itu tidak ada di sumber mana pun, ditahan.
- **Teks pelanggan sebagai sumber** (tanggal/tempat) berarti model dapat mengulang apa pun yang pelanggan ketik; itu disengaja (mengulang bukan mengarang) dan dibatasi pada token yang benar-benar diketik.
- **Empat dari 14 balasan nyata 8 Des** ditahan oleh aturan **lama** `pertanyaan_bertumpuk` (U19P-01, ADR-0036), bukan oleh penjaga baru; himpunannya dikunci tes. Semua 14 lolos penjaga baru.
- Terbukti simulasi saja: bagaimana model nyata menanggapi aturan prompt baru (mis. apakah ia memakai `sertakan_persyaratan`) hanya dapat dinilai lewat uji nyata/set uji.

## 7. Perlu uji ulang nyata di staging (bukan oleh developer)
Pemilik/operator, sebelum AI dinyalakan di nomor mana pun di production (D-50 butir 3): **U1, U2, U3, U8, U23** dan set uji **S2/S3** diulang pada image yang memuat PR ini; perhatikan (a) balasan tanggal/harga/tautan masih terkirim (tidak ada penahanan berlebihan pada jawaban sah), (b) pertanyaan persyaratan menghasilkan baris `Persyaratan:` dari kartu, (c) eskalasi `default`/`komersial`/`di_luar_knowledge` yang baru muncul dicatat apa adanya. Aturan sistem prompt (2, 2c, 7a) adalah kode (`buildSystemPrompt`), bukan bagian versi agent, sehingga **tidak** perlu menerbitkan ulang agent; cukup menjalankan image yang memuat PR ini. Developer tidak mengubah data staging. Rencana uji tidak diubah oleh PR ini (skenario U-nomor baru dari Paket 1a ada di PR terpisah).
