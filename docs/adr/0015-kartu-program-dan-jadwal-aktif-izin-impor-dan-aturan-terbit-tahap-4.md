# ADR-0015 — Tahap 4 (Opsi B): Kartu Program & JADWAL AKTIF — izin, impor, aturan terbit/draft

- **Status:** Diusulkan · menunggu audit independen dan persetujuan pemilik
- **Tahap:** 4 (perintah developer Opsi B, Minggu 1 butir 3) · migrasi **0010** · bertumpuk di atas ADR-0014 (butir 2, [PR #13](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/13)) · **tidak mengubah** kontrak inti #1–#7
- **Penomoran:** TE015–TE018 dan ADR 0012–0013 dicadangkan untuk branch Tahap 5 (belum di-merge); migrasi 0010 bentrok dengan 0010 Tahap 5 — yang di-merge belakangan dinomori ulang.

## Konteks
Butir 2 membuat tabel `program_batches` dan fungsi status efektif, tanpa jalan masuk data. Pemilik berencana memasukkan Kartu Program dan JADWAL AKTIF sendiri lewat layar di staging (J0-08 belum lengkap; Jadwal Aktif belum ada). Risiko utamanya: **menebak nilai**, **menerbitkan data yang belum ditinjau**, **mengubah diam-diam data yang sudah terbit**, dan **membocorkan isi bisnis ke log/audit**.

## Keputusan

### 1. Data
- `program_card_versions` +7 kolom **nullable** (expand-only): `program_type` (TERJADWAL / SESUAI_PERMINTAAN / JOB_B2B), `price_rule` (LANGSUNG / GERBANG_SYARAT / TANPA_HARGA), `source_version`, `source_updated_on`, `review_due_on`, `source_text` (isi kartu utuh sebagai sumber versi; versi terbit tetap tak berubah — `te_version_guard`), `source_name`. CHECK untuk dua enum.
- Tabel baru `program_card_codes`: KODE jadwal yang dilayani sebuah kartu. Satu kartu boleh melayani beberapa KODE (kartu TOT → TOTL3–TOTL6), satu KODE hanya milik **satu** kartu (indeks unik `lower(kode)`). Penambahan KODE hanya lewat impor/pembuatan kartu; **penghapusan KODE: Belum dibuat** (menghindari perubahan pemetaan tanpa tinjauan).
- Fungsi `te_batch_guard()` diganti (0010): **TE023** — data penawaran pada baris **terbit** tidak boleh berubah selagi tetap terbit, dan baris terbit yang sudah ditutup tidak boleh dibuka lagi tanpa terbit ulang. Menutup (Tutup/Penuh/Belum ada jadwal), catatan internal/flyer, dan mengarsipkan **tidak** dibatasi.

### 2. Layanan dan izin
`src/modules/program-cards/{cards,jadwal}.ts`. Fitur di balik flag **`ai_agents`** (mati → 404 `FEATURE_DISABLED`). Izin **GLOBAL** (cakupan semua channel): `programcard.manage` (impor, buat/ubah draft, ubah/tutup/hapus-draft baris jadwal) dan `programcard.publish` (terbitkan, arsipkan); melihat = salah satunya. Kedua izin kini `available: true` (hanya keduanya). Setiap perubahan teraudit; audit memuat KODE, nomor versi, jumlah, dan nama bidang — **tidak** memuat isi kartu atau nilai sel.

### 3. Impor: tanpa menebak
- **Dry-run bawaan** (`dryRun: true` bila tidak disebut); menulis hanya dengan `dryRun:false` eksplisit. Satu baris ditolak → **tidak ada yang diterapkan**, kecuali `acceptPartial:true` eksplisit.
- Kartu `.md`: judul `# [KARTU PROGRAM|JOB 2] KODE — Nama`, baris `Kode program:`, `Tipe:`, `Aturan harga:`; nilai tak dikenal **ditolak** dengan alasan (bukan ditebak). Metadata yang boleh kosong (versi, tanggal) → **peringatan**: tinjau ulang lewat/hilang, `[ISI]`, kerangka, harga/tanggal pada kartu (D-25), janji waktu (J8-11). Hasil impor selalu **draft**; impor identik setelah terbit = `tidak_berubah`; teks berubah = versi baru.
- CSV Jadwal Aktif: judul kolom harus **persis** template; pemisah koma/titik koma/tab dideteksi dari judul; sel bertanda kutip aman; cut-off hanya `YYYY-MM-DD HH:mm WIB`; link https spesifik; `[ISI]`/kosong/"-" = NULL; duplikat kunci dalam berkas ditolak; maks 1 MB / 2000 baris. KODE atau kode batch berawalan **CONTOH** = baris sampel.
- Rencana impor (`planJadwalImport`/`planCardImport`) dipakai bersama oleh dry-run dan eksekusi: yang dilihat pemilik sama dengan yang diterapkan.

### 4. Terbit/draft pada JADWAL AKTIF
Baris impor = draft; terbit oleh `programcard.publish`. Mengubah data penawaran pada baris terbit (lewat impor atau ubah) **mengembalikannya ke draft** dalam transaksi yang sama (layanan) dan **ditahan oleh pemicu TE023** untuk jalur mana pun yang melewati layanan. Baris CONTOH **tidak dapat diterbitkan di production** dan tidak pernah `offerable` di sana. Draft dapat dihapus; terbit/arsip adalah riwayat (TE022).

### 5. Skrip operator J0-08 (bukan UI)
`npm run db:import:j0-08 -- [folder] [--apply]` (`scripts/lib/j0-08.ts`): mengimpor kartu, `jadwal-aktif.csv` (bila ada), **Agent Spec → agent "Chelsea" (CONTOH)**, dan **Informasi Bisnis → knowledge shared** beserta akses dua arah — **semua draft**; satu galat → tidak ada yang diterapkan; menolak berjalan di production; bawaan dry-run. UI/API agent dan knowledge tetap **Belum dibuat** (Minggu 2): modul `ai-agents` dan `knowledge` tidak dibuat di `src/`. Konfigurasi agent memakai skema **sementara** `agent-spec-teks-v0` (teks sumber apa adanya) dan ditandai **belum boleh dikirim ke model** (J8-04, J8-11).

### 6. Hal teknis
- Rute impor/penerbitan massal dibuat sebagai sumber daya sendiri (`/program-card-imports`, `/program-batch-imports`, `/program-batch-publications`) agar tidak ambigu dengan `/[id]`.
- `readJson` mendapat parameter opsional `maxChars` (bawaan 100 000 tidak berubah); hanya rute impor yang menaikkannya.
- **Pelonggaran tes (sempit):** `tahap4-struktur-units` — dua izin `programcard.*` kini diharapkan `available: true` (izin lain tetap "belum tersedia"); `tahap4-batches-units` — impor yang diizinkan pada modul `program-cards` bertambah (audit, flag, galat, env, konteks); larangan kirim/outbox/otomatisasi/Meta/inbox/percakapan/provider AI **tetap penuh**.

## Keputusan pemilik (29 Nov 2026, jawaban: "oke setuju") dan asumsi tersisa
Diputuskan (dicatat pada `docs/decisions.md` sebagai **D-34…D-36**; cut-off strik = D-27):
1. **D-34** — penerbit boleh orang yang sama dengan pengimpor (tidak ada syarat dua orang).
2. **D-35** — mengubah data penawaran pada baris **terbit** otomatis mengembalikannya ke **draft** (bukan menolak perubahan).
3. **D-36** — satu percakapan menampilkan **satu** alasan "perlu ditinjau" (alasan lama tidak ditimpa; butir 4).
4. **D-27 (diperbarui)** — cut-off "23.59 WIB" = tutup pada 23:59:00 (ADR-0014).

Masih **ASUMSI** (belum diputuskan): (a) KODE/kode batch berawalan CONTOH = baris sampel; (b) konfigurasi agent sementara berupa teks sumber (`agent-spec-teks-v0`).

## Konsekuensi / belum dibuat
**Belum dibuat:** UI agent dan knowledge; pemakaian kartu/jadwal oleh AI; penghapusan KODE kartu; pengiriman media flyer; peringatan jadwal tinjau ulang lewat notifikasi; pengelolaan akses agent per kartu pada UI. **Belum dapat diuji:** perilaku dengan data nyata pemilik (J0-08 belum lengkap) dan di staging.
