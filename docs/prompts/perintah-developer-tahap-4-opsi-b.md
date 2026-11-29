# Perintah developer — Tahap 4 jalur cepat (Opsi B, go-live dengan AI)

Disusun auditor, 28 Nov 2026; **diperbarui 29 Nov 2026** (keputusan D-29…D-31, data J0-08). Dasar: `docs/gates/keputusan-pemilik-2026-11-28.md`, `docs/tahap-4/data-j0-08/README.md`. Berlaku semua aturan `AGENTS.md` dan `docs/prompts/tahap-4.md`. Perintah ini **tidak** melonggarkan aturan apa pun; hanya mengurutkan pekerjaan.

## 0. Target
- **Gate 4 diaudit ≤ 31 Des 2026.** Kemitraan go-live dengan AI mode B ≤ ±6 Jan 2027 (D-04, D-14, D-28).
- **Mode B:** AI hanya menjawab bila jawabannya ada di Kartu Program/JADWAL AKTIF yang aktif. Selain itu: eskalasi.
- Semua di balik flag `ai_agents` (default **mati**). Satu PR per butir, branch `tahap-4-<ringkas>`. **Merge hanya setelah audit independen** (aturan pemilik 28 Nov).

## 1. Keputusan yang mengikat
| ID | Isi yang wajib diterapkan |
|---|---|
| D-09 | Provider **OpenRouter**, **tanpa** penguncian penyedia: model per agent/lingkungan dari konfigurasi agar UAT dapat membandingkan Gemini, Claude, ChatGPT; ASUMSI awal `claude-haiku-5-5`. Batas **USD 20/bulan gabungan staging + production**. **Tanpa** batas per percakapan |
| D-10 | **Diputuskan.** Sapaan memakai **nama agent** (data, dapat diubah), tanpa pemberitahuan proaktif AI dan tidak pernah mengaku manusia. pertanyaan langsung "ini bot/AI?" → tidak menyangkal, tidak membahas, **eskalasi** alasan `tanya_identitas`. Agent **tidak boleh** diinstruksikan menyangkal sebagai AI (`keputusan-pemilik-2026-11-28.md` §5.3) |
| D-15 | Opsi A. Pengantar: "Baik Bapak/Ibu, pertanyaan ini akan dibantu langsung oleh rekan kami di tim {tim}. Mohon kesediaannya menunggu" (dapat diubah tanpa kode). Dikirim **hanya setelah eskalasi tercatat berhasil** — urutan di `keputusan-pemilik-2026-11-28.md` §6 |
| D-29 | Batas balasan AI per percakapan = pengaturan organisasi (Super Admin, teraudit); lewat batas → eskalasi `batas_balasan_ai`; ASUMSI awal 20/jam, aktif |
| D-20 / D-22 / D-23 | Kelompok/lembaga/≥ 5 peserta → Tim Kemitraan · lead nyasar → Tim Admisi di percakapan yang sama · kategori keluhan Hotline (6 kategori) |
| D-21 | 0 fabrikasi harga/jadwal/tautan · eskalasi benar ≥ 95% · jawaban benar ≥ 90% · injeksi 100% |
| D-25 / D-27 | Jadwal/harga/DP/link **hanya** dari tabel JADWAL AKTIF; status efektif dihitung kode; "jadwal belum lewat" = **cut-off** |
| D-30 / D-31 | Pesan pengantar eskalasi **per alasan**, tanpa janji waktu (teks awal: `tahap-4/data-j0-08/README.md`); go-live **tanpa follow-up** (diam 24 jam → `TIDAK_ADA_RESPON`/eskalasi P3 internal, 0 pesan) |
| J0-08 | Sumber data: `docs/tahap-4/data-j0-08/` — Agent Spec (persona Chelsea), Informasi Bisnis, kartu B2B, dan kartu 13 kode program (CHEF, TOTL3–6, KOP, KPK, KPW, SE, HR, DPW, PHACCP, HACCP). **Kartu Jadwal Aktif belum ada** (menyusul dari pemilik; format: `template-jadwal-aktif.csv`). Temuan teknis J8-04…J8-13 wajib diterapkan |
| D-32 / D-33 | Branch `tahap-5-label-pipeline-laporan` **dibekukan** (jangan dilanjutkan/di-merge sampai Kemitraan go-live). Kunci set uji **di luar repository**: jangan mencari, meminta, atau menyimpannya; tambahkan guard CI yang menolak berkas `docs/tahap-4/set-uji-ai-*` dan kolom kunci (`Aksi_diharapkan`, `Wajib_ada`, `Dilarang`) masuk kembali |
| D-26 | Pesan pelanggan > 10 menit terlambat → tidak diproses otomatisasi, **ditandai "perlu ditinjau"** di inbox |

## 2. Urutan kerja (prioritas = jalur kritis)

### Minggu 1 — 28 Nov s.d. 4 Des: buka jalan untuk data pemilik
1. **[P0] G3-T01** (`tahap-3-g3-t01-log-webhook`): rapikan dan minta audit. Wajib tertutup sebelum go-live.
2. **[P0] Tabel jadwal per batch (G4-A01, J8-05)**: migrasi aditif `program_batches` dengan kolom persis seperti `docs/tahap-4/data-j0-08/template-jadwal-aktif.csv`: KODE, Kode batch, Program, Skema, Kota, Status (**Buka / Tutup / Penuh / Belum ada jadwal**), Cut-off (`timestamptz`, WIB), Tanggal diklat, Durasi & jam diklat, Tanggal uji kompetensi, Lokasi uji, Metode, Investasi, DP, Kuota, Link pendaftaran (`https`, bukan halaman utama), Flyer (media), versi. Fungsi `statusEfektif(batch, now)`: terbuka hanya bila Status = Buka **dan** cut-off > now (Asia/Jakarta). Test batas: cut-off tepat 23.59 WIB, H-1, hari H, Tutup/Penuh walau cut-off belum lewat, sel `[ISI]`/kosong/"-" → tidak terbuka. Program bertipe SESUAI PERMINTAAN (HACCP) tidak punya baris dan **tidak pernah** WAITLIST karena jadwal kosong.
3. **[P0] UI + API Kartu Program & JADWAL AKTIF** (draft → terbit, izin `programcard.manage/publish`, audit, penanda CONTOH). Butir ini **membuka input pemilik**: Jadwal Aktif menyusul dan dimasukkan pemilik lewat UI ini di staging. Wajib ada:
   - **impor CSV Jadwal Aktif** dengan format `template-jadwal-aktif.csv` + laporan validasi per baris (ditolak/diterima + alasan), tanpa menebak nilai;
   - **impor kartu `.md`** dari `docs/tahap-4/data-j0-08/`: metadata (kode, tipe TERJADWAL/SESUAI PERMINTAAN, aturan harga LANGSUNG/GERBANG SYARAT/TANPA HARGA, versi, tanggal tinjau ulang → peringatan bila lewat) + isi kartu sebagai sumber versi;
   - Agent Spec → konfigurasi agent CONTOH "Chelsea"; Informasi Bisnis → knowledge shared yang diizinkan untuk agent itu.
4. **[P1] D-26**: penanda "perlu ditinjau" untuk pesan terlambat (inbox + filter), test `@tahap-4`.

### Minggu 2 — 5 s.d. 11 Des: agent dan provider
5. Knowledge (teks/TXT/PDF teks/DOCX; status; akses dua arah; FTS ADR-0011).
6. Agent CRUD + versi + penempatan per channel (nama agent = data; D-10). Tiga agent CONTOH sesuai prompt §4.
7. **Adapter provider OpenRouter** (logika provider hanya di adapter, AGENTS §5): model dari konfigurasi per agent/lingkungan (pembanding UAT: Gemini, Claude, ChatGPT); tanpa penguncian penyedia; opsi pelatihan/logging akun dimatikan; catat penyedia & model yang **benar-benar** menjawab, provider, model, versi konfigurasi, versi sumber, token, biaya per panggilan (`ai_runs`). API key hanya dari secret store; host `openrouter.ai` diajukan ke allowlist staging.
8. **Penjaga biaya**: kumulatif bulanan **gabungan staging + production** (USD 20), ditegakkan aplikasi sebelum panggilan; tercapai → AI berhenti di semua channel + eskalasi percakapan berjalan + notifikasi Super Admin; tidak menyala kembali sendiri. Tidak ada batas per percakapan. Batas balasan AI per percakapan (D-29) dibuat sebagai pengaturan organisasi, aktif dengan nilai awal 20/jam.
9. **Minimisasi data**: hapus/samarkan nomor telepon, email, alamat sebelum ke model; unit test data sintetis.

### Minggu 3 — 12 s.d. 18 Des: jawaban, pemeriksaan, eskalasi
10. Pipeline jawab memakai `automation/jobs.ts` (kontrak #4/#6/#7, ADR-0008) dengan `MockProvider` dulu. **Sepuluh pemeriksaan** prompt §11, termasuk syarat 2, 3, 9, 10 yang belum ada; berurutan per percakapan.
11. **Penjaga keluaran** (server, sebelum kirim):
   - **C01/C02:** setiap `Rp…`/URL harus persis sama dengan baris terbuka **milik kode program yang sedang dibahas** (J8-06: harga/link PHACCP tidak pernah lolos di percakapan HACCP; CHEF per kota × skema; TOT per jenjang). Program TANPA HARGA → harga/link apa pun diblokir. Halaman utama situs bukan link pendaftaran;
   - **C16:** blokir teks internal (`T\d{2}`, `D-\d{2}`, "BELUM DAPAT", nama sheet, tag `LEAD_*`/`WAITLIST`/`P1–P3`, status internal);
   - **C17 (J8-11):** blokir janji waktu ("jam kerja", "maksimal … jam/menit");
   - blokir nomor telepon/WhatsApp; blokir promo/diskon/harga coret/kuota terbatas;
   - gaya: 2 kalimat, 15 kata, 1 pertanyaan, emoji hanya 😊 🙏 — **kecuali** pesan brief yang diisi dari template kartu; perbaiki sekali atau eskalasi.
12. **Eskalasi = tindakan aplikasi (J8-04).** Model mengembalikan keputusan terstruktur (jawab / eskalasi + alasan + ringkasan), bukan teks `/escalate`. Kalimat baku eskalasi di Agent Spec/kartu **tidak** dikirim ke model sebagai teks yang boleh diucapkan (J8-11). Aplikasi: routing per alasan (termasuk `tanya_identitas` D-10, `batas_balasan_ai` D-29, WAITLIST, KELUHAN, LEAD_INHOUSE/KEMITRAAN ke Tim Kemitraan D-20) + notifikasi TE One + AI Off berversi + ringkasan format Agent Spec disimpan (J8-08). Pesan pengantar **per alasan** (D-30, teks di `data-j0-08/README.md`) hanya setelah eskalasi tercatat berhasil. Test: eskalasi gagal → 0 pesan + peringatan; admin ambil alih lebih dulu → 0 pesan; pemicu ganda → 1 pesan. **D-31:** pelanggan diam 24 jam → `TIDAK_ADA_RESPON`/eskalasi P3 internal, 0 pesan.
13. Simulator terisolasi (0 efek ke WhatsApp, status chat, label, pipeline, follow-up).

### Minggu 4 — 19 s.d. 24 Des: bukti
14. **Harness set uji lewat API** (staging, key staging): lembar uji buta **versi yang diselaraskan auditor dengan kartu 29 Nov** (J8-13; auditor menambah soal KOP, HACCP, PHACCP, KPW, `tanya_identitas`, pengantar per alasan), 1 soal = 1 panggilan, 3× ulang, tanggal simulasi tetap, 3 model pembanding (Gemini, Claude, ChatGPT) **varian murah** agar anggaran USD 20 tidak habis. Kunci jawaban **tidak ada** di repository (D-33); harness hanya membaca lembar buta dan menulis jawaban. Keluaran ke auditor untuk dinilai terhadap D-21. Hanya bila data J0-08 pemilik sudah masuk; bila belum, jalankan terhadap data CONTOH dan catat "belum data nyata".
15. Uji nyata AI di staging ke daftar penerima uji: G4, G5 (jawaban AI), G8 nyata (kill switch menghentikan kirim AI < 1 menit), CCP 3.3 nyata.

### Minggu 5 — 26 s.d. 31 Des
16. `docs/reports/tahap-4.md` (format §12) → audit Gate 4.

## 3. Pekerjaan go-live di luar Tahap 4 (jangan terlupa)
- **Template manual dari inbox** (bagian Gate 6 yang wajib untuk go-live, D-04).
- Retensi tabel Tahap 3 (G3-A05), peringatan peran tanpa cakupan (G3-T02).
- Persiapan Gate 7–8 untuk Kemitraan (UAT, runbook nomor, drill kill switch oleh manajer non-teknis, drill restore).

## 4. Kriteria terima Gate 4
- Test `@tahap-1`…`@tahap-4` hijau, jumlah per tag tidak turun; test baru `@tahap-4` untuk setiap butir 2–13.
- Flag `ai_agents` default mati; kill switch fitur AI < 1 menit.
- Hasil harness dinilai auditor lulus D-21 dengan **0 fabrikasi**.
- Status jujur: nyata / simulasi / belum dapat diuji.

## 5. Risiko jadwal (diterima pemilik, D-28)
Kartu program dan Agent Spec **sudah diterima** (29 Nov). Ketergantungan terbesar tersisa: **Kartu Jadwal Aktif dari pemilik**. Tanpa itu sebelum ±12 Des, harness D-21 tidak bisa dijalankan pada data nyata dan Gate 4 tidak dapat lulus tepat waktu. Developer melaporkan setiap Jumat: butir selesai, butir terlambat, dan apakah 31 Des masih realistis.

## 6. Cara menjalankan perintah ini
- Dikerjakan di **sesi developer terpisah**, bukan sesi auditor (AGENTS.md §2.6: pembangun tidak mengaudit pekerjaannya sendiri).
- Mulai dari `main` terbaru setelah branch auditor `claude/sweet-turing-mp58sp` (dokumen ini, keputusan, data J0-08) di-merge oleh pemilik.
- Urutan PR minggu 1: G3-T01 → `program_batches` + `statusEfektif` → UI/impor Kartu & Jadwal Aktif → D-26. Setiap PR: deskripsi mengikuti `.github/pull_request_template.md`, bukti nyata/simulasi/belum dapat diuji, jumlah test per tag sebelum/sesudah, lalu minta audit. **Jangan merge sendiri.**
