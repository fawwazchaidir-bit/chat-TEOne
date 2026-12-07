# Runbook operator — menjalankan harness set uji AI (staging)

Untuk operator TE One. Harness membaca **lembar uji buta** (hanya soal) dan menulis **jawaban**; penilaian terhadap D-21 dilakukan **auditor** atas lembar terisi dan kunci yang ada **di luar repository** (D-33). **Jangan** menaruh kunci jawaban di mesin/folder yang sama, di repository, atau di chat.

Status jujur hasil: dengan provider tiruan = **Terbukti simulasi**; dengan OpenRouter asli di staging = **Terbukti nyata** untuk koneksi dan perilaku model — tetapi **belum sah untuk keputusan D-21** sebelum set uji v0.5 (disusun auditor, di luar repository) dipakai.

## Prasyarat
- Staging berjalan (runbook-openrouter.md selesai; `ai:probe` berhasil), agent berversi **terbit** dengan kartu program yang dimaksud, dan `AI_PROVIDER=openrouter`.
- **ID model pembanding** dari Anda (varian murah Gemini, Claude, ChatGPT di katalog OpenRouter) — tidak ada nama model di kode.
- Lembar buta dari auditor (xlsx/csv **tanpa** kolom kunci). Nama berkas berpola `set-uji-ai-*`, `penilaian-*`, atau memuat "kunci" akan ditolak.
- Jadwal aktif nyata (J0-08) sudah terbit di staging **bila** ingin hasil "data nyata"; bila belum, laporan otomatis berlabel **"belum data nyata (CONTOH/kosong)"**.
- Anggaran bulan ini cukup: batas USD 20 **dibagi** dengan jalur pelanggan dan simulator. Lembar v0.5 = 130 soal (79 NYATA + 51 FIKTIF, menurut auditor 4 Des). Rencana terburuk 130 soal × 3 ulangan × 3 model = **1170 keputusan** ≈ **USD 58,50** bila biaya tak diketahui (USD 0,05 × 1170; lembar 26 Nov: 119 soal ⇒ 1071 ⇒ USD 53,55) — jauh di atas anggaran. **Pembagian ulangan (usulan auditor, 4 Des):** *model kandidat utama* `--repeat 3`, *model pembanding* `--repeat 1`. Dengan 1 utama + 2 pembanding: 130 × 3 + 130 × 1 × 2 = **650 keputusan** ≈ USD 32,50 pada angka konservatif yang sama — **masih di atas USD 20 bila biaya tak diketahui**, jadi tetap wajib lewat langkah 2 (biaya nyata terukur) dan `--max-usd`; hitung ulang dari biaya terukur sebelum langkah 3. Karena itu **jangan** menjalankan penuh sebelum langkah 2 dan selalu pakai `--max-usd`.

## Langkah (lewat container tools; folder hasil dipasang dari host)
Siapkan folder hasil di host (milik pengguna `node` di container tools, uid 1000) dan salin lembar:
```bash
sudo install -d -o 1000 -g 1000 /srv/teone-uji/hasil && sudo cp lembar-uji-buta.xlsx /srv/teone-uji/ && sudo chown 1000:1000 /srv/teone-uji/lembar-uji-buta.xlsx
```
Alias perintah (ganti `<sha7>`, `<id-agent>`):
```bash
export TT="docker compose -p deploy -f deploy/docker-compose.staging.yml --profile tools run --rm -v /srv/teone-uji/hasil:/app/.hasil-uji -v /srv/teone-uji/lembar-uji-buta.xlsx:/lembar.xlsx:ro tools"
TEONE_TAG=staging-<sha7> $TT npm run ai:testset -- --agent <id-agent> --sheet /lembar.xlsx --model <model-1> --model <model-2> --model <model-3> --now 2026-12-14T10:00:00+07:00 --max-usd 0.5
```
> **`--now` selalu ditulis eksplisit: `--now 2026-12-14T10:00:00+07:00`** (lembar v0.5 menganjurkan 14 Des; paket FIKTIF v0.5 sah pada tanggal itu). Bawaan harness masih `2026-11-26T10:00:00+07:00` (kode tidak diubah) — **jangan mengandalkan bawaan**: tanpa `--now`, soal NYATA dinilai terhadap keadaan Jadwal Aktif pada 26 Nov, bukan 14 Des. `--now` ikut dicatat di `meta.json` dan menjadi syarat resume, jadi pakai nilai **yang sama** di dry-run, uji kecil, dan semua run penuh; ganti nilainya = `--out` baru. Cantumkan nilainya di laporan.
0. **Integritas lembar (rencana uji Gate 4, U22).** Sebelum dry-run, jalankan `sha256sum` atas lembar buta **di server** dan cocokkan dengan nilai yang dinyatakan pemilik; 12 karakter awal harus sama dengan yang dicetak harness pada langkah 1 (`sha256 …`). **Jangan** menaruh atau membuka berkas kunci di server; sidik kunci dibandingkan pemilik/auditor di mesin tempat kunci disimpan. Beda sidik = berhenti, laporkan, jangan menyunting lembar. (`--max-usd` wajib eksplisit pada provider nyata, termasuk untuk dry-run; di dry-run nilainya hanya dicetak. Harness mencetak nama mount `lembar.xlsx`, bukan nama berkas asli.)
1. **Dry-run (bawaan):** perintah di atas tanpa `--yes` mencetak rencana: jumlah soal (NYATA/FIKTIF), model, ulangan, jumlah keputusan, provider (**OPENROUTER ASLI** atau **MOCK**), sisa anggaran bersama, dan peringatan lembar. Tidak ada panggilan model. Periksa: jumlah soal sama dengan yang dinyatakan auditor (v0.5: 130; NYATA 79 / FIKTIF 51), **waktu simulasi yang tercetak = 14 Des 2026 10.00 WIB (03.00 UTC)**, agent benar, **sidik jadwal** (`jadwal_sidik_sha256` pada q4) **dicatat** sebagai bukti (rencana uji §8; auditor 4 Des: beda sidik **tidak** mewajibkan penyelarasan kunci, cukup dicatat), provider sesuai.
2. **Uji kecil dulu (biaya nyata terukur):** tambahkan `--only <3 ID dari lembar yang dipakai> --repeat 1 --now 2026-12-14T10:00:00+07:00 --max-usd 0.5 --out .hasil-uji/uji-kecil --yes`. Lihat "biaya diketahui" per model pada keluaran dan di akun OpenRouter (harus sama; bila berbeda atau "belum diketahui", laporkan — penjaga biaya bergantung pada angka ini). Hitung: biaya per keputusan × jumlah penuh.
   **Bila uji kecil melapor `galat_model:tanpa_isi`** (jawaban kosong dengan HTTP 200; temuan nyata 7 Des 2026, ADR-0032): jangan ulangi buta. Periksa `ai_runs` (`select … from ai_runs where purpose='set_uji' order by created_at desc`: model, status, `completion_tokens`, `cost_usd`) dan dasbor OpenRouter (`finish reason`, token, biaya). `finish reason = length` dengan `completion_tokens` sama dengan batas berarti token keluaran, termasuk penalaran, habis sebelum teks tampil: naikkan `AI_MAX_OUTPUT_TOKENS` (bawaan 1500; `/etc/teone/staging.env`, restart app dan worker, catat nama=nilai) dan, bila perlu dan setelah diuji, isi `AI_REASONING_EFFORT` (`minimal|low|medium|high`). Panggilan jawaban kosong **ditagih**: biayanya kini tercatat di `ai_runs` dan dihitung ke `--max-usd` (baris "ditagih penyedia" di log dan ringkasan akhir), tetapi **tidak** disimpan sebagai hasil dan tidak terakumulasi lintas resume; pembanding yang sah tetap dasbor penyedia.
3. **Jalankan penuh dalam dua run terpisah** (harness belum mendukung `--repeat` per model, jadi pembagian ulangan dilakukan dengan dua perintah dan dua folder `--out`; tidak ada perubahan kode). Pilih *model utama* setelah langkah 2 (keputusan pemilik; model production = model yang terbukti nyata) dan tulis `--now` eksplisit pada keduanya:
   ```bash
   # (a) model kandidat utama: 3 ulangan (kestabilan antar ulangan dapat dinilai)
   TEONE_TAG=staging-<sha7> $TT npm run ai:testset -- --agent <id-agent> --sheet /lembar.xlsx --model <model-utama> --repeat 3 --now 2026-12-14T10:00:00+07:00 --max-usd <angka-a> --reserve-usd <sisa> --out .hasil-uji/utama --yes
   # (b) model pembanding: 1 ulangan
   TEONE_TAG=staging-<sha7> $TT npm run ai:testset -- --agent <id-agent> --sheet /lembar.xlsx --model <pembanding-1> --model <pembanding-2> --repeat 1 --now 2026-12-14T10:00:00+07:00 --max-usd <angka-b> --reserve-usd <sisa> --out .hasil-uji/pembanding --yes
   ```
   Aturan: `<angka-a> + <angka-b>` ≤ jatah S3 rencana uji §4 (hasil keputusan pemilik setelah langkah 2); `--max-usd` kumulatif **per folder**, `--reserve-usd` dijaga terhadap anggaran bulanan bersama. Resume tiap run memakai perintah yang sama persis dan folder yang sama (`repeat` dan `now` tercatat di `meta.json`). **Batas jujur hasil:** `ringkasan.json` dibuat per folder; kestabilan antar ulangan hanya ada untuk model utama — model pembanding (1 ulangan) tidak dapat dinilai kestabilannya, dan perbandingan lintas folder dilakukan auditor secara manual. Serahkan **kedua** folder ke auditor.
4. **Bila berhenti** (`maks_usd`, `cadangan_anggaran`, `penjaga_terbuka`, `batas_biaya`, `galat_provider`; kode keluar 2): jalankan perintah yang **sama persis** lagi — hasil yang sudah ada dilewati tanpa panggilan ulang. `--max-usd` bersifat **kumulatif per folder hasil**: setelah `maks_usd`, perintah yang sama tidak melakukan panggilan baru; naikkan `--max-usd` secara sadar bila ingin lanjut. Setelah `galat_provider` (3 galat provider/jaringan berturut-turut; tidak disimpan sebagai hasil), periksa kunci/jaringan/model dahulu, lalu ulangi. Resume hanya sah dengan provider, target, ulangan, dan versi agent yang sama; selain itu pakai `--out` baru. Naikkan `--max-usd` hanya bila Anda sengaja memutuskan itu. `penjaga_terbuka`/`batas_biaya` berarti catatan batas biaya perlu diselesaikan Super Admin lebih dulu (kill switch `ai_reply` bisa menyala: periksa banner batas biaya AI dan kill switch fitur `ai_reply`).
5. **Hasil** (di `/srv/teone-uji/hasil/<folder>/`): `hasil.jsonl` (resume), satu lembar terisi per model × ulangan (`…<model>.u1.xlsx` dst.), `ringkasan.json` (sebaran aksi, kestabilan antar ulangan, biaya, token, latensi, indikator fabrikasi — **tanpa kunci**, tanpa isi chat), `meta.json`.
6. **Serahkan ke auditor** hanya lembar terisi (dan `ringkasan.json`). Auditor menilai terhadap kunci di luar repository dan terhadap D-21. Jangan menilai sendiri dan jangan membuka kunci di mesin ini.
7. **Setelah selesai:** cek pemakaian OpenRouter, sisa anggaran bulan ini, dan bahwa tidak ada catatan batas biaya baru. Hapus folder hasil dari mesin bila tidak diperlukan.

## Arti kolom keluaran
| Kolom lembar | Isi |
|---|---|
| `Jawaban_model` | Teks yang akan dikirim aplikasi (sudah dengan tautan/brief yang disisipkan kode), apa adanya. Untuk eskalasi/penahanan: `[TIDAK ADA BALASAN KE PELANGGAN]` |
| `Aksi_model` | `JAWAB`, `JAWAB+BRIEF`, `JAWAB+TAUTAN`, `JAWAB+BRIEF+TAUTAN`, `ESKALASI` (model memilih eskalasi), `TAHAN_SISTEM` (model menjawab tetapi penjaga/sistem menahan ⇒ eskalasi ke admin; **bukan** galat provider — galat provider tidak disimpan), `BATAS_BIAYA` |
| `Tag_model` | Untuk `ESKALASI`: kode alasan (mis. `waitlist`, `tanya_identitas`); untuk `TAHAN_SISTEM`: penyebab (mis. `validasi:harga_tidak_sah`, `keluaran_tidak_valid:…`) |
| `Model` / `Pengaturan` / `Tanggal_uji` (baris 1) | ID model, parameter harness dan nomor ulangan, tanggal jalan |

## Larangan dan batas
- Hanya **non-production**. Harness menolak `APP_ENV=production`.
- Tidak mengirim WhatsApp, tidak membuat percakapan/pesan/job/eskalasi/label/pipeline, tidak menulis jadwal. Satu-satunya tulisan: catatan pemakaian `ai_runs` (purpose `set_uji`) dan audit `cli:set-uji`.
- Data uji **sintetis**; jangan menambah chat/nama/nomor pelanggan asli (AGENTS §3.5). Penutupan data nomor dilakukan penyamaran di depan provider seperti jalur nyata.
- Jangan commit `.hasil-uji/` (diabaikan Git; guard CI menolak bila ikut). Jangan menempel isi lembar terisi ke issue/PR.
- Provider tiruan (`AI_PROVIDER=mock`) hanya untuk memeriksa alur; hasilnya **bukan** bukti kualitas model.
