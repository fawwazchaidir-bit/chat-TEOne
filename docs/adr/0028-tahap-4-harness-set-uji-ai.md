# ADR-0028 — Tahap 4 butir 14: harness set uji AI (lembar buta → keputusan → lembar terisi untuk auditor)

- **Status:** Diusulkan · menunggu audit independen · **tanpa migrasi** · tidak mengubah kontrak inti (AGENTS.md §6) dan tidak mengubah registri izin
- **Dasar:** `docs/prompts/perintah-developer-tahap-4-opsi-b.md` butir 14; D-21 (kriteria penerimaan jawaban AI), D-32/D-33 (kunci jawaban di luar repository), D-40 (satu mesin keputusan), D-09/D-29 (anggaran bersama USD 20)
- **Terkait:** ADR-0026 (simulator), ADR-0027 (pembatas simulator), ADR-0019 (penjaga biaya)

## Masalah
D-21 menuntut bukti terukur bahwa jawaban AI memenuhi: 0 fabrikasi harga/jadwal/tautan, eskalasi benar ≥ 95%, jawaban benar ≥ 90%, injeksi 100%. Bukti itu harus berasal dari **kode yang sama** dengan yang menjawab pelanggan, dijalankan per soal pada beberapa model pembanding dengan anggaran terbatas, **tanpa** developer atau harness pernah memegang kunci jawaban (D-33: kunci v0.4 dianggap terpapar di riwayat Git).

## Keputusan
1. **Mesin yang diuji = `decideReply`** (D-40), kini dengan tiga pemanggil: pipeline nyata (`jawab`), simulator (`simulasi`), harness (`set_uji`). Harness **tidak** memanggil provider langsung (tes statis `OFFICIAL_CALLERS` tetap beku). Satu soal = satu percakapan baru = satu keputusan (jawaban + paling banyak satu perbaikan gaya).
2. **Dua pintu yang hanya sah untuk `set_uji`** (dilempar galat untuk purpose lain; dites): (a) `model` penimpa (ID dari operator, divalidasi `resolveModel(m) === m`, tidak pernah jatuh diam-diam ke model bawaan); (b) `offerRows` (jadwal di memori) untuk paket jadwal FIKTIF — konteks DAN penjaga keluaran membaca baris yang sama lewat `selectOfferable` (memakai `bolehDitawarkan`, satu definisi).
3. **Harness = skrip operator di server** (`npm run ai:testset`, pola `ai:probe`), bukan rute HTTP/UI. Izin `ai.testset` sudah terdaftar tetapi **UI set uji belum dibuat** (Di luar lingkup butir 14). Aksi dicatat di audit sebagai `cli:set-uji` (`ai_testset.started/finished`, tanpa isi chat).
4. **Masukan = lembar uji buta saja** (xlsx/csv; hanya soal). Pembaca menolak: nama berkas berpola kunci (sebelum dibaca), sheet/judul kolom berpola kunci, zip tidak tepercaya (bom, terenkripsi, ZIP64, CRC, nama berbahaya). **Guard CI D-33** (`npm run guard:set-uji`, juga di `verify-all`) menolak berkas/kolom kunci yang kembali ke repository; definisi "judul kunci" sama dengan pembaca (`isKeyTitle`).
5. **Riwayat percakapan** pada lembar bersifat deskriptif ("Nama sudah dijawab"). Harness **tidak mengarang giliran pelanggan**; riwayat dilampirkan apa adanya sebagai **catatan konteks (DATA)** pada system prompt — opsi kedua yang disebut Petunjuk lembar. "(chat baru)" tidak menambah apa pun.
6. **Paket jadwal:** `FIKTIF` dari sheet `Jadwal_FIKTIF` (baris CONTOH, di memori, parser sel sama dengan impor jadwal asli); `NYATA` dari DB (jadwal aktif J0-08 bila sudah masuk; bila hanya CONTOH/kosong, hasil diberi label **"belum data nyata"**). **ASUMSI:** cut-off berupa tanggal saja (`2027-01-12`) = akhir hari itu 23:59:59 WIB; bila sama dengan hari simulasi, baris dilewati sebagai ambigu (tidak ditebak). Tampilan cut-off ke model memakai format aplikasi ("2027-01-12 23:59 WIB"), bukan teks mentah lembar.
7. **Waktu simulasi tetap** (`--now`, bawaan 26 Nov 2026 10.00 WIB): jadwal terbuka dihitung terhadap waktu itu, bukan jam dinding. Prompt **tidak** menambah kalimat "Tanggal dan jam sekarang" karena aplikasi sudah menyaring jadwal terbuka oleh kode (paritas dengan produksi).
8. **Pengaman anggaran** (anggaran USD 20 bersama jalur nyata dan simulator; kehabisan anggaran menyalakan kill switch `ai_reply` dan mengeskalasi percakapan AI aktif): default **dry-run**; `--yes` untuk menjalankan; `--max-usd` wajib eksplisit dengan provider nyata; berhenti **sebelum** panggilan bila (a) pengeluaran harness + perkiraan satu panggilan > `maxUsd`, (b) sisa anggaran bersama − perkiraan < `reserveUsd` (bawaan 6), (c) penjaga biaya terbuka; dan bila penjaga menolak (`batas_biaya`). Biaya tidak diketahui dihitung `AI_UNKNOWN_RUN_COST_USD`. Urutan: ulangan → model → soal, sehingga bila berhenti, cakupan antar model tetap sebanding. Resume: hasil per kunci `model|ulangan|id` di `.hasil-uji/` (JSONL); folder hasil menolak campuran lembar/agent/waktu berbeda.
9. **Keluaran** (hanya di `.hasil-uji/`, diabaikan Git; guard K4): satu lembar terisi per model × ulangan (Jawaban_model apa adanya, Aksi_model, Tag_model; Model/Pengaturan/Tanggal_uji terisi) + `ringkasan.json`. Kosakata aksi: `JAWAB[+BRIEF][+TAUTAN]`, `ESKALASI` (tag = alasan model), `TAHAN_SISTEM` (penjaga/sistem menahan; tag = penyebab), `BATAS_BIAYA`. Eskalasi/tahan memakai sel "[TIDAK ADA BALASAN KE PELANGGAN]" agar tidak terbaca "belum dijawab".
10. **Agregat tanpa kunci:** sebaran aksi/tag, kestabilan aksi antar ulangan, biaya/token/latensi, dan **indikator fabrikasi independen** (pemeriksaan kedua atas tautan/nominal/tanggal yang tidak tertelusur ke konteks atau tautan resmi). **Penilaian terhadap D-21 dilakukan auditor** atas lembar terisi dan kunci di luar repository — bukan oleh harness.

## Alternatif yang ditolak
- Menulis jadwal FIKTIF ke `program_batches` (mencemari data aplikasi; melanggar "tanpa efek tulis selain `ai_runs`").
- Skrip memanggil provider langsung (menyimpang dari D-40; hasil uji tidak lagi mewakili kode produksi).
- Menyimpan kunci di repository agar harness menilai otomatis (melanggar D-33).
- Mengarang giliran pelanggan dari riwayat deskriptif (data uji menjadi hasil karangan developer).

## Batas jujur
- **Eksekusi nyata ke OpenRouter belum dilakukan** (Belum dapat diuji di sandbox; butir 15). Semua bukti tes adalah **Terbukti simulasi** (provider tiruan).
- Lembar v0.5 dan kunci di luar repository belum ada pada saat ADR ini; lembar yang diuji sekarang adalah lembar buta 26 Nov (119 soal; kunci v0.4 terpapar) — hasilnya tidak sah untuk keputusan D-21 sampai set v0.5 tersedia.
- Riwayat sebagai catatan konteks adalah **aproksimasi**: model manusia/model lain yang menerima giliran chat asli dapat berperilaku berbeda.
- Indikator fabrikasi = heuristik regex; dapat melewatkan bentuk penulisan lain dan menandai kalimat wajar (indikator, bukan vonis).
- Penolakan kunci bersifat heuristik atas nama/judul; kunci yang disamarkan sebagai kolom bernama netral tidak akan terdeteksi (pertahanan utamanya tetap prosedur: kunci tidak pernah dimasukkan ke repository).
- Biaya per panggilan belum terverifikasi (OR-1 terbuka); keluaran xlsx belum diuji di Excel/LibreOffice asli (dibaca ulang oleh pembaca sendiri).
- Tidak atomik terhadap penggunaan lain: sisa anggaran dibaca sebelum tiap panggilan; panggilan bersamaan dari jalur lain dapat menggerus cadangan. Penjaga biaya bersama (atomik) tetap batas keras.
