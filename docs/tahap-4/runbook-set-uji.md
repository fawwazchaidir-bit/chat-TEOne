# Runbook operator — menjalankan harness set uji AI (staging)

Untuk operator TE One. Harness membaca **lembar uji buta** (hanya soal) dan menulis **jawaban**; penilaian terhadap D-21 dilakukan **auditor** atas lembar terisi dan kunci yang ada **di luar repository** (D-33). **Jangan** menaruh kunci jawaban di mesin/folder yang sama, di repository, atau di chat.

Status jujur hasil: dengan provider tiruan = **Terbukti simulasi**; dengan OpenRouter asli di staging = **Terbukti nyata** untuk koneksi dan perilaku model — tetapi **belum sah untuk keputusan D-21** sebelum set uji v0.5 (disusun auditor, di luar repository) dipakai.

## Prasyarat
- Staging berjalan (runbook-openrouter.md selesai; `ai:probe` berhasil), agent berversi **terbit** dengan kartu program yang dimaksud, dan `AI_PROVIDER=openrouter`.
- **ID model pembanding** dari Anda (varian murah Gemini, Claude, ChatGPT di katalog OpenRouter) — tidak ada nama model di kode.
- Lembar buta dari auditor (xlsx/csv **tanpa** kolom kunci). Nama berkas berpola `set-uji-ai-*`, `penilaian-*`, atau memuat "kunci" akan ditolak.
- Jadwal aktif nyata (J0-08) sudah terbit di staging **bila** ingin hasil "data nyata"; bila belum, laporan otomatis berlabel **"belum data nyata (CONTOH/kosong)"**.
- Anggaran bulan ini cukup: batas USD 20 **dibagi** dengan jalur pelanggan dan simulator. Rencana terburuk (lembar v0.5: 130 soal = 79 NYATA + 51 FIKTIF, menurut auditor 4 Des) 130 soal × 3 ulangan × 3 model = **1170 keputusan**; bila biaya tak diketahui, perkiraan konservatif USD 0,05 × 1170 ≈ **USD 58,50** (lembar 26 Nov: 119 soal ⇒ 1071 ⇒ USD 53,55) — jauh di atas anggaran. Karena itu **jangan** menjalankan penuh sebelum langkah 2 dan selalu pakai `--max-usd`.

## Langkah (lewat container tools; folder hasil dipasang dari host)
Siapkan folder hasil di host (milik pengguna `node` di container tools, uid 1000) dan salin lembar:
```bash
sudo install -d -o 1000 -g 1000 /srv/teone-uji/hasil && sudo cp lembar-uji-buta.xlsx /srv/teone-uji/ && sudo chown 1000:1000 /srv/teone-uji/lembar-uji-buta.xlsx
```
Alias perintah (ganti `<sha7>`, `<id-agent>`):
```bash
export TT="docker compose -p deploy -f deploy/docker-compose.staging.yml --profile tools run --rm -v /srv/teone-uji/hasil:/app/.hasil-uji -v /srv/teone-uji/lembar-uji-buta.xlsx:/lembar.xlsx:ro tools"
TEONE_TAG=staging-<sha7> $TT npm run ai:testset -- --agent <id-agent> --sheet /lembar.xlsx --model <model-1> --model <model-2> --model <model-3>
```
1. **Dry-run (bawaan):** perintah di atas tanpa `--yes` mencetak rencana: jumlah soal (NYATA/FIKTIF), model, ulangan, jumlah keputusan, provider (**OPENROUTER ASLI** atau **MOCK**), sisa anggaran bersama, dan peringatan lembar. Tidak ada panggilan model. Periksa: jumlah soal sama dengan yang dinyatakan auditor (v0.5: 130; NYATA 79 / FIKTIF 51), agent benar, **sidik jadwal** (`jadwal_sidik_sha256` pada q4) sama dengan sidik saat kunci NYATA ditulis (rencana uji §8), provider sesuai.
2. **Uji kecil dulu (biaya nyata terukur):** tambahkan `--only <3 ID dari lembar yang dipakai> --repeat 1 --max-usd 0.5 --out .hasil-uji/uji-kecil --yes`. Lihat "biaya diketahui" per model pada keluaran dan di akun OpenRouter (harus sama; bila berbeda atau "belum diketahui", laporkan — penjaga biaya bergantung pada angka ini). Hitung: biaya per keputusan × jumlah penuh.
3. **Jalankan penuh** dengan batas yang Anda putuskan: `--repeat 3 --max-usd <angka> --reserve-usd <sisa yang harus tetap ada> --yes`. Bawaan `--now 2026-11-26T10:00:00+07:00` (waktu simulasi tetap sesuai kalimat pada lembar). Folder hasil bawaan `.hasil-uji/<tanggal>-<sha8 lembar>`.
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
