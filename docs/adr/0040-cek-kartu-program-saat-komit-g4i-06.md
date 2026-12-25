# ADR-0040 — Pemeriksaan ulang Kartu Program di titik komit (G4I-06)

- **Status:** Diterima untuk implementasi (25 Des 2026; Paket 2a perbaikan temuan Sedang Gate 4); menunggu audit independen sebelum merge. Bukti = **terbukti simulasi** (provider tiruan, mock Graph, PostgreSQL nyata). Perilaku nyata belum diuji (§6).
- **Pemicu:** audit independen Gate 4 di sesi terpisah (`docs/gates/audit-gate-4-sesi-terpisah-2026-12-24.md`), **G4I-06**: Kartu Program yang diarsipkan saat model berjalan tetap mengirim harga dan tautan pendaftaran; kontrol: jadwal yang ditutup pada saat yang sama sudah ditahan.
- **Kontrak inti (AGENTS.md §6):** menegaskan **kontrak #6** (setiap pengiriman otomatis memeriksa ulang kondisi terbaru tepat sebelum kirim) pada satu kondisi yang belum tercakup. Tidak ada kontrak lain yang berubah; kill switch (#7) dan pengiriman keluar (#5) tidak disentuh. **Tidak ada migrasi**, tabel, atau kolom baru.

## 1. Akar masalah
`loadAgentRuntime` memuat kartu (aktif, versi terbit, opt-in agent) **sekali** di awal job. Model berjalan detik hingga menit. Titik komit (`ai-reply.ts`) mengulang sembilan pemeriksaan sebelum kirim (status AI, channel/agent, penempatan, kill switch, kelayakan pesan, admin, jendela, penerima uji, batas balasan) tetapi **tidak** menilai ulang kartu. Baris jadwal tidak bermasalah karena `decideReply` membacanya **sesudah** model menjawab; kartu tidak: kartu yang diarsipkan selama model berjalan tetap ada di `rt.cards`, sehingga harga, tautan, brief, dan persyaratannya tetap terkirim.

## 2. Keputusan
1. `decideReply` kini mengembalikan kartu yang dipakai jawaban (`card: {cardId, versionNo}`): kartu yang cocok dengan **program yang dinyatakan model** (`program` pada keputusan `jawab`). Jawaban tanpa program (sapaan, gerbang nama+kota D-48) tidak memakai kartu.
2. Di **titik komit** (transaksi yang sudah mengunci percakapan; dijalankan sesudah pemeriksaan "digantikan pesan baru" dan "lampiran", sebelum pesan dicatat) `cardUnavailableReason` (`card-commit-check.ts`) menilai ulang kartu itu pada keadaan terbaru:
   `tidak_ada` · `diarsipkan` · `nonaktif` (status bukan aktif) · `tanpa_versi_terbit` · `versi_berubah` (versi terbit sekarang ≠ versi yang dilihat model) · `dicabut_dari_agent` (opt-in agent hilang).
3. **Kartu tidak sah ⇒ jawaban DITAHAN lalu DIESKALASI** (`holdForAdmin`, alasan job `kartu_tidak_aktif:<alasan>`, AI Off `eskalasi`, routing tim + pesan pengantar resmi), bukan dikirim dan bukan dibuang diam-diam. Pesan jawaban **tidak pernah dicatat**; model **tidak dipanggil ulang** (kontrak #5: tanpa retry buta). Audit mencatat alasan dan `cardId`/versi, tanpa isi chat.
4. Pemeriksaan membaca baris kartu dengan **`FOR SHARE`** di dalam transaksi komit. `archiveCard` memakai `FOR UPDATE`, jadi pengarsipan **menunggu** transaksi komit selesai: urutannya tegas, arsip sebelum komit ⇒ jawaban ditahan; arsip sesudah komit ⇒ pesan sudah tercatat (celah yang sama dengan semua pemeriksaan sebelum kirim lainnya, §5).

### Pilihan: eskalasi, bukan "dibatalkan + ditandai tinjau"
Pilihan lain adalah membatalkan job dan menandai percakapan "perlu ditinjau" dengan AI tetap Aktif. Itu **tidak dipilih**: pelanggan sedang bertanya tentang program yang baru dihentikan, jadi yang tepat adalah manusia yang menjawab; dan invarian G4I-01 (ADR-0038) menuntut setiap pesan layak berakhir di satu keadaan terbukti, di antaranya "dieskalasi". Membiarkan AI Aktif akan membuat pesan berikutnya dijawab AI tanpa kartu itu (tanpa harga/tautan) atau dieskalasi `di_luar_knowledge`, yaitu keadaan yang tidak jelas bagi admin. Alasan eskalasinya `default` (tim default; tidak ada alasan khusus yang lebih tepat di D-30).
**Versi terbit yang berganti** (kartu diterbitkan ulang selama model berjalan) juga ditahan: isi yang dilihat model tidak lagi sama dengan isi resmi sekarang. Ini konservatif; frekuensinya rendah (jendela detik) dan akibatnya hanya eskalasi.

## 3. Yang tidak berubah / bukan lingkup
- Jalur simulator dan set uji (`decideReply` memakai kartu dari runtime yang sama dalam satu panggilan, tanpa titik komit).
- Sumber **knowledge** yang diarsipkan selama model berjalan tidak dinilai ulang (bukan harga/tautan; di luar temuan G4I-06; dicatat sebagai batas §5).
- Pemeriksaan baris jadwal (sudah ada) dan semua pemeriksaan titik komit lain tidak diubah.

## 4. Tes regresi (`@tahap-4`, `tests/integration/tahap4-g4i-06-cek-kartu-saat-komit.test.ts`)
Kontrol (kartu aktif → harga dan tautan terkirim); **reproduksi auditor** (arsip selama model berjalan → 0 harga/tautan terkirim, 0 jawaban tercatat, job ditahan, AI Off, eskalasi, 1 panggilan model, 1 pengantar resmi); nonaktif, versi terbit berganti, dicabut dari agent; kartu lain yang diarsipkan atau jawaban tanpa program tidak menahan; kontrol jadwal yang ditutup; pemeriksa murni; dan urutan kunci (pengarsipan menunggu transaksi komit). Delapan mutan (hapus pemeriksaan, hapus laporan kartu di `decideReply`, tiap alasan, hapus `FOR SHARE`, ubah tahan menjadi batal diam-diam) semuanya tertangkap.

## 5. Batas jujur
- Sesudah transaksi komit dan sebelum panggilan Meta (milidetik–detik) kartu masih dapat diarsipkan; pesan sudah tercatat dan hanya kill switch yang diperiksa lagi tepat sebelum kirim (kontrak #7). Sama dengan pemeriksaan titik komit lain.
- Hanya kartu dari program yang **dinyatakan** model yang dinilai. Informasi dari kartu lain yang tidak disebut model (mis. kalimat umum yang bersumber dari teks kartu lain) tidak dinilai; harga dan tautan hanya dapat keluar lewat program yang dinyatakan (penjaga keluaran).
- Penggantian versi terbit ikut menahan walau perubahannya sepele (§2).

## 6. Perlu uji ulang nyata di staging (bukan oleh developer)
Reproduksi nyata (arsip kartu tepat selama model berjalan) **belum dapat diuji secara andal**: jendelanya hanya selama latensi model (detik). Pemilik/operator dapat mencoba sekali dengan mengarsipkan kartu segera sesudah mengirim pesan uji dan memeriksa bahwa tidak ada harga/tautan kartu itu yang terkirim; hasilnya dicatat apa adanya. Bukti PR ini = **terbukti simulasi**.
