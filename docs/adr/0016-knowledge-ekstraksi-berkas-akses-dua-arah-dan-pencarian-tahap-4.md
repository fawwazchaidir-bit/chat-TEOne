# ADR-0016 — Tahap 4 (Opsi B): Knowledge — ekstraksi TXT/PDF/DOCX, status, versi, akses dua arah, pencarian FTS

- **Status:** Diusulkan · menunggu audit independen dan persetujuan pemilik
- **Tahap:** 4 (perintah developer Opsi B, Minggu 2 butir 5) · **tanpa migrasi** (tabel dari migrasi 0007–0008) · **tidak mengubah** kontrak inti #1–#7 (AGENTS.md §6)
- **Menerapkan:** prompt Tahap 4 §8 (knowledge), ADR-0010 §4 & §6 (akses dua arah, status), ADR-0011 §2–3 (FTS PostgreSQL, filter sebelum model)
- **Dependensi baru (AGENTS.md §5 mewajibkan ADR):** `unpdf` 2.2.3 (MIT) — **hanya** untuk membaca teks PDF. DOCX dibaca tanpa dependensi (lihat §3).

## Konteks
Knowledge adalah materi tidak terstruktur yang boleh dibaca agent (mis. Informasi Bisnis). Risikonya berbeda dari Kartu Program: dokumen diunggah staf, formatnya biner dan dapat berbahaya (zip-bomb, PDF rusak/terenkripsi), isinya dapat menyelundupkan instruksi lewat karakter tak terlihat, dan hak baca per agent harus ditegakkan **sebelum** isi mendekati model (AGENTS.md §8). Butir ini membangun modul, API, UI, dan pencarian; **AI belum membaca knowledge** (Minggu 3).

## Keputusan

### 1. Modul `knowledge` (AGENTS.md §5)
`src/modules/knowledge/` dengan antarmuka `index.ts`. Hanya mengimpor `@/db/*`, `drizzle-orm`, `unpdf`, `node:*` (zlib/crypto), dan `@/lib/{errors,env}`, `@/modules/{audit,feature-flags,shared/context}`; **tanpa** jaringan, Meta, outbox, inbox, otomatisasi, atau provider AI (dijaga tes statis). Fitur di balik flag `ai_agents`; izin **GLOBAL**: `knowledge.manage` (buat/ubah draft/uji pencarian) dan `knowledge.publish` (terbitkan, arsipkan, ubah akses agent). Keduanya kini `available: true`. Penerbit boleh sama dengan pengunggah (D-34).

### 2. Format, ekstraksi, dan batas (semua ditegakkan **kode**)
| Jenis | Cara | Ditolak dengan kategori |
|---|---|---|
| `teks` | diketik langsung | `tanpa_teks`, `terlalu_panjang` |
| `txt` | UTF-8 ketat (`fatal`), tanpa byte NUL | `format_tidak_valid` |
| `docx` | pembaca ZIP sendiri → `word/document.xml` | `format_tidak_valid`, `terenkripsi` (flag ZIP atau berkas OLE), `tidak_didukung` (ZIP64, metode kompresi lain), `terlalu_besar` |
| `pdf` | `unpdf` (pdf.js tanpa worker), teks per halaman | `format_tidak_valid`, `terenkripsi`, `tanpa_teks` (mis. scan; **OCR di luar lingkup**), `batas_halaman`, `waktu_habis` |
Batas awal (**ASUMSI**, belum ada keputusan pemilik): berkas ≤ **5 MB**, teks ≤ **200.000 karakter**, PDF ≤ **100 halaman**, `document.xml` hasil dekompresi ≤ **8 MB**, waktu PDF ≤ **20 dtk**. Teks hasil dinormalisasi: karakter tak terlihat dibuang (lebar-nol, arah teks, soft-hyphen, BOM, blok "tag" Unicode, karakter kontrol) karena dapat menyelundupkan instruksi ke model tanpa terlihat peninjau; kata tidak diubah.

### 3. DOCX tanpa dependensi, dengan pertahanan zip-bomb
Pembaca ZIP (~60 baris) hanya mencari entri `word/document.xml` lewat direktori pusat, menolak ZIP64/terenkripsi/metode asing, dan mendekompresi dengan `zlib.inflateRawSync(..., { maxOutputLength })` — **batas keras pada hasil**, tidak bergantung pada ukuran yang dideklarasikan berkas (yang dapat berbohong; dibuktikan tes). XML **tidak** diurai oleh parser XML (tanpa DTD/ekspansi entitas); teks diambil dari `w:t`, `w:tab`, `w:br` per paragraf; teks tersembunyi (`w:vanish`) dan teks terhapus (`w:delText`) **tidak** dibaca. Header, footer, catatan kaki, dan komentar **tidak** dibaca (batas yang diketahui). Alasan tanpa pustaka DOCX: permukaan serangan dan dependensi lebih kecil; kebutuhan hanya teks isi.

### 4. PDF lewat `unpdf`
`npm audit --omit=dev` bersih setelah penambahan. pdf.js **tidak dapat dibatalkan paksa**: batas waktu memakai `Promise.race` lalu dokumen dibuang dan hasil diabaikan. Risiko CPU dibatasi oleh batas ukuran/halaman dan fakta bahwa pengunggah adalah staf berizin; **belum ada uji beban atau PDF berbahaya nyata** (Belum dapat diuji).

### 5. Status (6 keadaan) dan versi
Status sumber: `draft` · `diproses` · `siap_ditinjau` · `aktif` · `gagal` · `diarsipkan` (CHECK DB sudah ada). Alur: buat → **fase 1** (satu transaksi: sumber `diproses` + draft v1 kosong) → ekstraksi di luar transaksi → **fase 2** (simpan hasil → `siap_ditinjau`, atau kategori galat → `gagal`). Kegagalan memproses berkas **bukan** galat HTTP: sumber tetap dibuat berstatus `gagal` beserta kategorinya (tanpa isi dokumen), tidak dapat diterbitkan, dan dipulihkan dengan mengganti isi (draft yang sama dipakai ulang). Hasil fase 2 yang usang (sumber diubah pihak lain di antara dua fase) **dibuang** (`DIGANTIKAN`, token `updated_at`). Proses yang mati di tengah ditandai `gagal/terhenti` (> 10 menit) saat daftar dibuka. `draft` hanya muncul dari jalur impor J0-08 (isi ada, belum ditinjau) dan dapat diterbitkan. Versi: draft → terbit → diganti; sumber `aktif` yang diubah mendapat draft baru **tanpa** keluar dari `aktif` — versi terbit lama terus dilayani sampai draft diterbitkan; draft hanya satu (dipakai ulang). Berkas asli **tidak disimpan** (hanya teks hasil ekstraksi + SHA-256 + ukuran); mengganti isi berarti mengunggah ulang. Sumber diarsipkan = final (buat sumber baru).

### 6. Akses DUA ARAH dan pencarian (ADR-0010 §4, ADR-0011 §2–3)
`searchForAgent(agentId, query, {allowSample, limit})` — satu pernyataan SQL yang **hanya** memunculkan sumber bila **semua** terpenuhi: agent `aktif` dengan versi **terbit** yang **memilih** sumber itu (sisi agent) · sumber `aktif` dengan versi **terbit** · (shared → agent ada di `knowledge_source_agents` | khusus agent → agent adalah pemilik) · sumber CONTOH hanya bila `allowSample` (non-production). Penyaringan terjadi di SQL **sebelum** isi dibaca; draft dan versi lama tidak pernah keluar. Metode: `websearch_to_tsquery('indonesian', …)` + `ts_rank` pada `content_tsv` (GIN, migrasi 0008): aman terhadap kueri jahat (tanpa SQL/tsquery mentah), maksimum 8 hasil, potongan per sumber ≤ 6.000 karakter dengan penanda `truncated`. Satuan = satu versi sumber (tanpa chunk). **Batas jujur:** stemmer `indonesian` mencocokkan "mendaftar" ↔ "pendaftaran" (teruji), tetapi **tidak** sinonim ("biaya" ≠ "harga") dan **tidak** "sertifikasi" ↔ "sertifikat"; kualitas pada pertanyaan nyata **belum diukur** (set uji D-21). Vektor/hibrida ditunda (ADR-0011 §2). Mengubah izin sumber (sisi sumber) berlaku seketika; sisi agent (versi agent memilih sumber) dibuat pada butir 6 — sampai itu, butir ini hanya menyediakan sisi sumber dan fungsi pencarian yang membuktikan dua-duanya.

### 7. Keamanan dan privasi
Audit mencatat judul, jenis, ukuran, jumlah karakter/halaman, kategori galat, dan id — **tidak** isi dokumen (dijaga tes). Uji pencarian untuk pengelola hanya menampilkan apa yang agent akan temukan; ia bukan jalur AI. Knowledge **bukan** sumber harga/jadwal/link (D-25): itu tetap Kartu Program/JADWAL AKTIF; pemisahan itu dijaga penjaga keluaran Minggu 3. UI mengingatkan agar tidak mengunggah data pelanggan atau rahasia; **belum ada** pemindaian otomatis PII/rahasia dalam dokumen (minimisasi data = butir 9, **Belum dibuat**).

### 8. Perubahan pada tes yang sudah ada (sempit; tidak ada tes dihapus/di-skip)
`architecture.test.ts` dan `tahap4-struktur-units.test.ts` melarang modul `knowledge`; larangan itu dilepas **hanya untuk `knowledge`** (larangan `ai-agents`, `pipelines`, `follow-up`, `labels`, `templates` tetap penuh), dan `knowledge.manage`/`knowledge.publish` kini diharapkan `available: true`. Spesifikasi E2E Kartu & Jadwal diperbarui: menu Knowledge kini tautan nyata, bukan "Belum tersedia".

## Konsekuensi
- (+) Hak baca ditegakkan di satu pernyataan SQL yang diuji matriks (7 sumber × 2 agent) dan mutasi; draft/versi lama/arsip/agent nonaktif tidak pernah bocor.
- (+) DOCX dan TXT tanpa dependensi; zip-bomb dibatasi keras.
- (−) Satu dependensi baru (`unpdf`, ±3,6 MB) dan pdf.js tidak dapat dibatalkan paksa.
- (−) Tanpa chunk: dokumen panjang dipotong di 6.000 karakter pertama pada konteks; kualitas pencarian untuk dokumen panjang belum diukur.
- **Belum dibuat:** OCR; penyimpanan berkas asli; pemindaian PII; sisi agent akses (butir 6); pemakaian oleh AI (Minggu 3); notifikasi tinjau ulang; ekstraksi header/footer/komentar DOCX.
- **Alternatif ditolak:** `mammoth`/pustaka DOCX (dependensi besar untuk kebutuhan teks saja); `fflate` (tidak punya batas keras hasil dekompresi pada API sinkron — diuji: memori melonjak ratusan MB sebelum ditolak); pencarian vektor sejak awal (ADR-0011); menyimpan berkas asli (data pelanggan potensial + perlu kebijakan retensi D-18).
