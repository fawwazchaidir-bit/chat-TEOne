# ADR-0042 — Penanda kode untuk permintaan manusia, keluhan, dan kebutuhan kelompok/lembaga (G4I-05)

- **Status:** Diterima untuk implementasi (25 Des 2026; Paket 2c perbaikan temuan Sedang Gate 4); menunggu audit independen sebelum merge. Bukti = **terbukti simulasi** (provider tiruan, mock Graph, PostgreSQL nyata). Perilaku dengan model nyata belum diuji (§7).
- **Pemicu:** audit independen Gate 4 di sesi terpisah (`docs/gates/audit-gate-4-sesi-terpisah-2026-12-24.md`), **G4I-05**: permintaan manusia, keluhan, dan kelompok ≥ 5 peserta hanya dieskalasi bila **model** memutuskannya; dengan model menjawab `jawab`, "mau bicara dengan manusia, bukan bot", "mau komplain", dan "mau daftar 12 orang dari koperasi" dibalas biasa, 0 eskalasi. Uji nyata U7 sebelumnya sudah menunjukkan keluhan terekam `bantuan_pendaftaran` (ADR-0037).
- **Kontrak inti (AGENTS.md §6):** **tidak ada yang berubah.** Ini penegakan AGENTS §8 ("pembatasan dijalankan oleh aplikasi, bukan hanya teks prompt"; "jika ragu… eskalasi ke admin") memakai jalur eskalasi yang sudah ada (`holdForAdmin` → `escalateFromJob`: AI Off `eskalasi`, routing tim D-30, pengantar resmi, notifikasi D-42). **Tidak ada migrasi**, tabel, kolom, atau flag baru; prompt model tidak diubah.

## 1. Akar masalah
`decideReply` hanya mengeskalasi bila model memilih `keputusan: "eskalasi"`. U7-01 (ADR-0037) menambahkan penegakan kode, tetapi **hanya** menaikkan alasan "lemah" menjadi `keluhan` pada keputusan yang SUDAH eskalasi. Bila model memutuskan `jawab`, atau memilih alasan lemah untuk permintaan manusia atau kelompok, kode tidak ikut campur.

## 2. Keputusan
Modul murni baru `src/modules/automation/escalation-signals.ts` (tanpa DB/env/jaringan; hanya mengimpor `complaint-signals.ts`, yang tidak diubah) mendeteksi penanda pada **pesan pelanggan yang sedang dijawab** (`pendingCustomerTexts`: pesan beruntun di ujung percakapan, D-43; riwayat lama tidak dihitung):

| Kategori | ID penanda | Menangkap (contoh sintetis) |
|---|---|---|
| `minta_manusia` | `bicara_manusia` | "mau/boleh/bisa/tolong … bicara/telepon/chat dengan manusia/admin/CS/orang asli/petugas" |
| | `hubungkan_admin` | "tolong sambungkan/hubungkan/teruskan/alihkan ke admin/CS/petugas" |
| | `bukan_bot` | "maunya bukan bot", "tidak mau dilayani robot" |
| | `dilayani_manusia` | "minta dibalas langsung oleh admin", "mau dilayani sama orang" |
| `lead_b2b` | `peserta_banyak` | jumlah ≥ **5** (angka atau kata) + kata orang + maksud mendaftar/dilatih/bertanya paket: "mau daftar 12 orang dari koperasi", "kami berenam mau ikut" |
| | `kelompok` | "rombongan/kelompok/massal kami mau ikut kelas" |
| | `in_house` | "in-house/inhouse", "datangkan instruktur ke kantor kami" |
| | `untuk_lembaga` | "pelatihan untuk perusahaan/instansi/koperasi/sekolah kami" |
| | `lembaga_banyak` | "seluruh karyawan kami", "para guru kami butuh pelatihan" |
| `keluhan` | (10 ID U7-01, tidak diubah) | "mau komplain", "link kelas belum saya terima" |

**Ambang jumlah peserta = 5** mengikuti **D-20** (Diputuskan 28 Nov 2026: "kelompok / lembaga / ≥ 5 peserta → Tim Kemitraan"); bukan asumsi. Yang menentukan kelompok/lembaga di luar angka (rombongan, in-house, atas nama lembaga) adalah daftar kata di atas; D-20 tidak merinci kosakata, sehingga **daftar kata itu adalah pilihan teknis pembangun** (ASUMSI teknis; pemilik dapat menambah/mengurangi lewat PR).

**Tiga perilaku baru** (`ai-decide.ts`):
1. **Model memutuskan `jawab` + penanda kuat ⇒ KODE mengeskalasi** (`eskalasi_model:<alasan>`; jawaban model dibuang, tidak dicatat, tidak dikirim; satu panggilan model). Berlaku untuk ketiga kategori, termasuk `keluhan` (U7-01 sebelumnya hanya menaikkan alasan, tidak memaksa eskalasi).
2. **Model memutuskan `eskalasi` dengan alasan lemah** (`bantuan_pendaftaran`, `default`, `di_luar_knowledge`, alasan tak dikenal) ⇒ dinaikkan ke alasan menurut kode.
3. **Alasan pilihan model yang bukan lemah tidak pernah ditimpa** (`tanya_identitas`, `komersial`, `waitlist`, `haccp_akhir`, `batas_balasan_ai`, `keluhan`, `minta_manusia`, `lead_b2b`, `lampiran`): kode hanya menaikkan, tidak membantah keputusan eksplisit model.

**Prioritas bila lebih dari satu kategori:** `lead_b2b` > `keluhan` > `minta_manusia`. Alasannya: alasan menentukan tim tujuan dan pengantar; kelompok yang meminta bicara dengan admin harus ke Tim Kemitraan (D-20), dan keluhan yang meminta admin adalah keluhan yang diminta ditangani manusia. Prioritas ini adalah pilihan pembangun; dapat diubah dengan satu fungsi (`reasonFromSignals`).

**Audit (tanpa isi chat):** metadata `automation.job_held` memuat `alasanModel` (alasan pilihan model, atau `"jawab"`), `penandaKeluhan` (ID U7-01; kompatibel), dan `penandaEskalasi` (semua ID penanda). Simulator memakai kode yang sama dan menampilkan hal yang sama (`alasanModel: "jawab"`, `penandaEskalasi`).

## 3. Penanda sengaja sempit
Positif palsu (menahan jawaban yang sebenarnya benar) lebih murah daripada yang lolos, tetapi tetap mengurangi layanan otomatis. Maka:
- Permintaan manusia memerlukan **kata permintaan** ("mau/minta/bisa/tolong…") atau perintah ("sambungkan ke…"). Menyebut "admin" saja ("admin pendaftarannya buka jam berapa?", "nomor admin berapa?", "bisa tanya admin soal pendaftaran?") **bukan** permintaan. "Tanya", "hubungi", dan "dihubungi" sengaja tidak dihitung.
- Jumlah dihitung hanya bila disebut bersama kata orang; "12 jam pelajaran", "12 hari", "12 modul" tidak. Di bawah 5 tidak.
- **Penjaga** per klausa: negasi ("tidak perlu bicara dengan admin"); lampau/riwayat ("tadi saya sudah bicara dengan admin", "peserta sebelumnya 30 orang"); pihak ketiga dan topik pelatihan ("tamu hotel minta bicara dengan manajer, bagaimana menanganinya?", "materi cara melatih 20 orang karyawan"); kapasitas kelas ("kapasitas maksimal 25 orang per kelas", "kelas biasanya berapa orang?"); porsi/layanan ("resep untuk 12 orang", "melayani 50 orang tamu"); tugas/diskusi kelompok; "orang tua"/"orang lain".
- Pola berbatas panjang; teks dipotong 1500 karakter per pesan sebelum diproses; klausa dipecah pada tanda baca dan koma.

## 4. Perubahan asersi tes lama
`test:report` penuh pertama menemukan **dua tes lama** yang gagal karena perilaku baru ini (dijelaskan satu per satu; tidak ada yang dihapus, di-skip, atau dilemahkan):
1. `tests/integration/tahap4-ai-reply.test.ts` — "model memutuskan eskalasi (alasan dikenal/tidak dikenal)…", kasus `alasan_ngawur`: kalimat pelanggan di kasus itu adalah **"saya mau bicara dengan manusia"** dan asersinya `eskalasi_model:default`. Itu persis permintaan manusia dengan alasan model yang lemah, sehingga kini KODE menaikkannya menjadi `minta_manusia` (perilaku yang diminta G4I-05). **Perubahan:** kalimat kasus `alasan_ngawur` diganti kalimat tanpa penanda ("ada pelatihan di luar kota atau tidak ya"); seluruh asersi (`default`, tanpa pesan, AI Off `eskalasi`, audit, ringkasan) **tidak diubah**. Kasus dengan kalimat permintaan manusia + alasan tak dikenal ⇒ `minta_manusia` ditambahkan di tes baru.
2. `tests/integration/tahap4-u7-01-keluhan.test.ts` — GA-02 "keluhan di pesan LAMA yang sudah dijawab + pesan baru tanpa keluhan": langkah penyiapan memakai model `jawab` pada keluhan dan mengharapkan `selesai`; kini keluhan + `jawab` dieskalasi KODE (kriteria G4I-05: "mau komplain" ⇒ eskalasi). **Perubahan hanya pada penyiapan:** keluhan lama kini `ditahan` (`eskalasi_model:keluhan`), admin mengaktifkan AI kembali (pembaruan status AI langsung di basis data uji), lalu pesan baru tanpa keluhan dikirim. Asersi inti GA-02 (alasan model `bantuan_pendaftaran` tidak ditimpa, tanpa `alasanModel`, prompt memuat batas "PESAN PELANGGAN YANG SEDANG DIJAWAB") **tidak diubah**.

Tes lain (`tahap4-u7-01-*` selain GA-02, `tahap4-simulator`, set uji) tidak berubah; kontrak `alasanModel`/`penandaKeluhan` dipertahankan dan hanya ditambah `penandaEskalasi`. `complaint-signals.ts` tidak diubah (tes struktur U7-01 yang menjaga impornya tetap berlaku).

## 5. Pengujian (`@tahap-4`; semua **terbukti simulasi**)
- `tests/unit/tahap4-g4i-05-escalation-signals.test.ts`: positif per ID (≥ 2 kalimat per ID; ≥ 10 per kategori), negatif per kategori (≥ 10; memuat dua contoh dari perintah), ambang 5 (angka dan kata), ketahanan (huruf besar, huruf berulang, karakter tak terlihat, URL, teks panjang), batas 1500 karakter, prioritas, alasan lemah vs prioritas, struktur (modul murni, urutan di `decideReply`).
- `tests/integration/tahap4-g4i-05-penanda-eskalasi.test.ts` (pipeline nyata, model tiruan, Meta mock): reproduksi auditor ketiga kalimat dengan model `jawab` yang memuat harga/tautan ⇒ eskalasi `minta_manusia` / `keluhan` / `lead_b2b`, pengantar D-30 persis, 0 jawaban terkirim, AI Off `eskalasi`, satu panggilan model, audit berisi `alasanModel: "jawab"` + ID tanpa isi chat; negatif tetap dijawab biasa; alasan lemah dinaikkan; alasan prioritas tidak ditimpa; prioritas antar kategori; simulator memakai kode yang sama.
- **Uji mutasi (14 mutan; semua tertangkap):** jalur jawab dimatikan, alasan lemah tidak dinaikkan, ambang 5 → 2, prioritas dibalik, penjaga kapasitas / porsi / pihak ketiga / lampau / negasi dihapus, kata permintaan dihapus, alasan prioritas ikut ditimpa, ID dan alasan asli tidak dicatat.

## 6. Batas jujur
- **Heuristik daftar kata, bukan pemahaman bahasa.** Permintaan yang tidak tercakup lolos ke jalur lama (model): kalimat berbelit, ejaan tak terduga, bahasa daerah, permintaan terpisah beberapa klausa ("minta orang beneran, bukan mesin"), dan penanda setelah karakter ke-1500 pesan.
- **Positif palsu yang diketahui masih mungkin:** mis. "bisa bicara dengan CS soal harga?" tetap dieskalasi (permintaan manusia sah); "bisa untuk 10 orang?" dari perorangan yang bertanya kapasitas tanpa kata kapasitas dieskalasi ke Tim Kemitraan. Biayanya satu eskalasi yang tidak perlu, bukan jawaban salah.
- `tanya_identitas` pilihan model tetap menang atas `minta_manusia` ("mau bicara dengan manusia, bukan bot" yang dipilih model sebagai `tanya_identitas` tidak dinaikkan): keputusan eksplisit model tidak dibantah.
- Penanda dihitung dari **pesan yang sedang dijawab** saja; permintaan di pesan lama yang sudah dijawab tidak memicu ulang.
- Mengeskalasi karena penanda berarti jawaban model (yang mungkin benar) tidak dikirim; itu disengaja (AGENTS §8: ragu ⇒ eskalasi).
- Prompt model dan set uji v0.5 tidak diubah dan tidak dilihat (D-33). Pemetaan jawaban set uji memakai prefix `eskalasi_model:` yang sama sehingga eskalasi oleh kode terbaca sebagai eskalasi.

## 7. Perlu uji ulang nyata di staging (bukan oleh developer)
Pemilik/operator: kirim ketiga kalimat uji (permintaan manusia, "mau komplain", kelompok ≥ 5 orang) ke channel uji dengan model nyata dan catat alasan eskalasi, tim tujuan, dan pengantar yang tercatat; kirim beberapa pertanyaan biasa dari set negatif dan pastikan tetap dijawab. Catat apa adanya, termasuk positif palsu yang ditemukan. Status: *Dibuat dan terbukti simulasi; belum terbukti nyata.*
