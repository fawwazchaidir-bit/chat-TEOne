# Laporan — Fase 1 "Siapkan uji AI nyata" (7–18 Des; uji nyata dimajukan ke 7–12 Des, lihat §16): posisi 4 Des 2026, diperbarui 6 Des

> Dibuat developer (bukan auditor) pada 4 Des 2026, branch `claude/clever-johnson-6sdzdf`, basis `main` `cd2e0c3`. **Bukan keputusan gate; tanpa tag.** Format ringkas AGENTS §12.
> Aturan baca: yang tertulis **Terbukti simulasi** dijalankan sungguhan di sandbox developer (PostgreSQL 16 lokal, provider/Meta tiruan). **Tidak ada satu pun uji nyata staging yang dijalankan di laporan ini** — staging, OpenRouter, dan Meta tidak dapat dijangkau dari sandbox, dan semua langkah pemilik **belum** dilaporkan ke developer.

## 1. Ringkasan
| Butir | Status | Satu kalimat |
|---|---|---|
| **D1.1** G3I-06 umur pesan di titik komit | **Sudah ada di `main` — tidak ada pekerjaan kode tersisa.** Terbukti simulasi (dijalankan ulang hari ini) | Dikerjakan di PR #49 lewat **ADR-0029**, bukan ADR-0030; perintah Fase 1 mengira belum ada |
| **D1.2** Rencana uji nyata Gate 4 + sisa Gate 3 | **Dibuat, belum dijalankan.** Revisi 4 diperiksa auditor 4 Des; percepatan diterima auditor 6 Des dengan syarat; **revisi 5 belum ditinjau auditor** | `docs/tahap-4/rencana-uji-nyata-gate-4.md`: prasyarat `P1`–`P16`, skenario `U1`–`U23` (termasuk varian `U12c`, `U19-prod`, `U19-obs`), langkah set uji `S1`–`S3`, uji kering `R1` |
| **D1.3** Kueri bukti sebagai berkas | **Dibuat; Terbukti simulasi** (DB lokal); **belum dicoba di staging** | `scripts/bukti/q4.sql` + pembungkus `jalankan-q4.sh`; mencetak stempel waktu server dan hash keluaran |
| **D1.4** Tiga PR di luar Tahap 4 (template manual, G3-T02, G3-A05) | **Belum dibuat** | Tiga PR tersendiri + audit; bukan bagian dari PR ini |
| **D1.5** Laporan Jumat | Laporan pertama jatuh **11 Des**; bagian 6 di bawah = **posisi pendahuluan 4 Des** | — |
| Langkah **pemilik** (4 butir) | **Belum ada laporan ke developer** → semuanya dicatat "belum diketahui" | Lihat bagian 5 |

## 2. Repository, branch, commit
`fawwazchaidir-bit/chat-TEOne` · branch `claude/clever-johnson-6sdzdf` (ditetapkan sesi; AGENTS §2 menyarankan `tahap-N-<ringkas>` — nama sesi dipakai karena aturan sesi lebih ketat) · basis `main` `cd2e0c3` · commit: lihat riwayat branch. **Tanpa tag.** Tidak ada PR (hanya dibuat bila pemilik meminta).

## 3. Status fitur / hasil per butir

### D1.1 — ADR-0030 tidak diperlukan
Syarat "selesai bila": *pesan di outbox tertunda > 10 menit → tidak dikirim, ditandai "perlu ditinjau"*. Itu sudah berlaku di `main`:
- `docs/adr/0029-catatan-pengalihan-dan-umur-pesan-di-titik-komit.md` §2.2 sudah **mengubah kontrak #4/#6** (kontrak dibekukan sejak Gate 3 lewat ADR + regresi penuh), diaudit dan **layak merge** di `docs/gates/audit-pr48-49-2026-12-04.md` (7 mutan tertangkap), lalu di-merge (`b4ba9d9`).
- Aturan berlaku di **empat titik**: `handleCustomerMessage`, `createAiReplyJob`, titik komit `jobs.ts` (di dalam transaksi `FOR UPDATE`), dan `checkPreconditions` `ai-reply` (jam diambil setelah kunci baris), ditambah pengantar eskalasi.
- Membuat "ADR-0030" untuk hal yang sama hanya akan menduplikasi. **Tindakan:** nomor ADR-0030 dibiarkan kosong untuk kebutuhan nyata berikutnya; perintah Fase 1 perlu diperbarui.

**Hasil dijalankan ulang 4 Des 2026 (`cd2e0c3`, PostgreSQL 16.15 lokal, Graph tiruan) — Terbukti simulasi:**
```
npx vitest run tests/unit/tahap3-eligibility-umur.test.ts \
               tests/integration/tahap3-killswitch-outbox.test.ts \
               tests/integration/tahap4-ai-reply.test.ts
→ Test Files 3 passed (3) · Tests 104 passed (104) · Duration 146.90s
```
Test yang menjawab syarat: `tahap3-killswitch-outbox` "REPRODUKSI AUDITOR: baris outbox `pending` untuk pesan berusia 1 jam … 0 job, 0 panggilan Graph, percakapan ditandai tinjau" dan kontrolnya (pesan segar tetap dijawab); `tahap4-ai-reply` "#5 umur pesan … 11 menit … dibatalkan `tidak_layak:terlalu_lama` SEBELUM model, ditandai tinjau, tanpa percobaan ulang"; unit batas tepat 10 menit vs 10 menit + 1 ms.
**Belum nyata:** ADR-0029 dan audit 4 Des sendiri menyebut bukti nyata datang bersama uji Tahap 4 → skenario **U13** di rencana.
**Tidak dijalankan ulang:** seluruh regresi `@tahap-1…4` (1308 tes). Tidak ada kode aplikasi yang berubah di PR ini, jadi angka baseline tetap 1308 (`@tahap-1` 186 · `@tahap-2` 258 · `@tahap-3` 118 · `@tahap-4` 746 menurut audit PR #48/#49).

### D1.2 — Rencana uji nyata
`docs/tahap-4/rencana-uji-nyata-gate-4.md` (draf, untuk auditor). **Batas jujur yang tertulis di dalamnya:**
1. Tabel "skenario minimal" dari perintah Fase 1 **tidak ikut diterima** (teks terpotong) → skenario diturunkan dari Opsi B §2 butir 15, CCP 4.1–4.7, 3.3/3.4/3.6, G4/G5/G8, G3I-02/06, P48-1, OR-1. **Mohon bandingkan dengan tabel asli Anda.**
2. Pengujian waktu memakai pengaturan `AI_REPLY_DELAY_MS` yang sudah ada (urutan akhir setelah D-43: **30000 → 120000 → 600000 → kembali 30000**; semula ditulis 0 → 120000 → 600000) supaya ambil alih, kill switch, dan umur > 10 menit dapat dipicu manusia tanpa menghentikan worker.
3. Batas biaya diuji dengan **menurunkan sementara** `AI_MONTHLY_BUDGET_USD` (membuktikan penegakan, bukan pemakaian USD 20).
4. Notifikasi WhatsApp ke staf tim tidak dapat dinyatakan nyata sebelum template Meta disetujui.
5. Kelulusan D-21 hanya dari set uji v0.5 dan dinilai auditor.

### D1.3 — `scripts/bukti/q4.sql`
- Satu sesi `BEGIN READ ONLY`; hanya hitungan dan label (tanpa isi chat, nama, nomor, token, isi catatan); meliputi flag, kill switch, channel/koneksi, agent + penempatan, Kartu Program/Jadwal Aktif (termasuk cut-off terdekat dan baris Buka yang sudah lewat), percakapan/pesan, event masuk, job/outbox, eskalasi + notifikasi tim, `ai_runs` (biaya kosong dihitung terpisah), biaya bulan berjalan, batas biaya, audit dalam jendela.
- Baris pertama = stempel waktu server (UTC + WIB). Baris terakhir = `sha256_keluaran|…` dari semua baris sebelumnya.
- **Terbukti simulasi** (database `teone_test`, 17 migrasi): dijalankan lewat `jalankan-q4.sh` → 67 baris, exit 0, hash baris terakhir **cocok** dengan `head -n -1 berkas | sha256sum`; uji negatif (satu baris diubah) → hash tidak cocok, sehingga perubahan terdeteksi. Pembungkus menolak berkas yang hash-nya tidak cocok.
- **Batas jujur:** hash membuktikan berkas tidak diubah **setelah** dicetak, bukan siapa yang menjalankannya (G3I-02 a/c tetap butuh staf kedua dan stempel waktu penyimpanan di repository). Belum dicoba terhadap staging (`deploy-db-1`); kueri bergantung pada kolom 17 migrasi dan akan gagal jelas bila staging belum dimigrasi.
- Rujukan jendela audit bawaan 3 jam; ubah dengan `-v jendela='6 hours'`.

### D1.4 — belum dikerjakan
Urutan usulan (masing-masing satu PR, di balik flag, lalu audit): **G3-A05** retensi tabel Tahap 3 (juga menutup P49-2/UU PDP, wajib sebelum data pelanggan asli) → **G3-T02** peringatan peran tanpa cakupan → **template manual dari inbox** (D-04; terbesar). Tidak dimulai agar tidak mencampur PR dokumen/skrip ini dengan kode yang harus diaudit.

## 4. Temuan baru (dari persiapan ini)
| ID | Prioritas | Temuan | Bukti | Tindakan | PIC | Status |
|---|---|---|---|---|---|---|
| F1-1 | **Tinggi** (jadwal) | **Jadwal Aktif nyata akan habis saat uji.** CSV 30 Nov: semua cut-off 3–18 Des. Pada 14 Des hanya TOTL6 batch 20, PHACCP JKT19, HR 22 yang terbuka; 17 Des tinggal HR. Uji `U1` butuh baris terbuka berharga+link; sisanya akan jatuh ke `waitlist` | `docs/tahap-4/data-j0-08/jadwal-aktif.csv` (kolom Cut-off) | **Diputuskan (O5, 4–6 Des): tidak ada batch baru; uji dipercepat ke 7–12 Des (semula 14–15 Des) dengan Jadwal Aktif apa adanya**; cek q4 `jadwal_terbuka_pendekatan` sebelum tiap kelompok (rencana P7). (Set uji S1–S3 memakai `--now 2026-12-14T10:00:00+07:00`, bukan jadwal nyata, sehingga tidak terpengaruh) | Pemilik | Diputuskan (O5); risiko tetap dipantau lewat q4 |
| F1-2 | Sedang | Staging terakhir tercatat **14 migrasi** (1 Des), `main` punya **17** (0014 job `ai_reply`, 0015 eskalasi AI, 0016 notifikasi eskalasi) dan PR #49 belum ter-deploy; tanpa itu `ai_answers` tidak dapat diuji dan G3I-01/06 belum berlaku di staging | `terbit-kartu-jadwal-staging-2026-12-01.md` §1; `ls drizzle`; audit PR #48/#49 butir 3 | Backup → build image `main` terbaru → `db:migrate` (P1–P2 rencana) | Operator | Terbuka |
| F1-3 | Sedang | Agent Chelsea dan knowledge Informasi Bisnis masih **draft** dan **belum ditempatkan** per 1 Des; uji AI tidak mungkin sebelum pemilik mengonfirmasi dan menerbitkan | `terbit-kartu-jadwal-staging-2026-12-01.md` §2 | Item pemilik #3 | Pemilik | Terbuka |
| F1-4 | Sedang | **Template WhatsApp notifikasi tim** (D-42) belum diketahui disetujui Meta; tanpa itu U6 hanya membuktikan banner peringatan | ADR-0025 "Prasyarat operasional" | Ajukan template utility di WABA …186319 | Pemilik | Terbuka |
| F1-5 | Rendah | Perintah Fase 1 D1.1 usang (ADR-0030 sudah dikerjakan sebagai ADR-0029) | bagian 3 D1.1 | Perbarui rencana fase | Pemilik/auditor | Terbuka |
| F1-6 | Rendah | `eslint` mengeluarkan 1 peringatan lama (direktif `eslint-disable` tak terpakai) di `src/modules/automation/ai-context.ts:68` — sudah ada di `main`, bukan dari PR ini | `npx eslint .` pada `main` dan pada branch ini sama | Biarkan atau rapikan di PR kode berikutnya | Developer | Dicatat |
| F1-7 | Info | Guard nomor operasional lokal memperingatkan G4/G5 (hash) tidak aktif — normal di sandbox tanpa secret; CI yang aktif | keluaran `guard:operational` | — | — | Dicatat |
Ditinjau ulang, **tidak diubah:** OR-1 (biaya vs dashboard) tetap terbuka → U16; OR-5 (rotasi kunci enkripsi) di luar fase ini.

## 5. Langkah pemilik — status (Fase 1)
Tidak ada laporan dari pemilik diterima developer; kolom diisi pemilik, bukan developer.
| # | Langkah | Target | Status | Catatan / bukti |
|---|---|---|---|---|
| O1 | Lembar uji v0.5 + kunci jawaban selesai bersama auditor; kunci di luar repository (D-33). **Blokir nomor satu** | sebelum U22/S1 (6–7 Des); batas mutlak: S3 selesai sebelum 13 Des (semula ≤ 11 Des) | ☐ sidik lembar dan kunci dinyatakan pemilik sejak 4 Des (§15); **diverifikasi saat U22**; belum dilaporkan | Developer **tidak boleh** menerima/menyimpan kunci |
| O2 | Kunci API OpenRouter staging di secret store server; batas USD 20 (D-09) aktif | sebelum U22/S2 (blok 6–7 Des; S2 memanggil model nyata) | ◐ **Dinyatakan pemilik** (pesan pemilik 4–6 Des, daftar prasyarat butir 2), **belum terbukti**: bukti belum diterima (`ai:probe` ulang, q4 `ai_biaya_bulan_ini_usd_bukan_mock`) | Probe 1 Des sudah berhasil (`uji-sambung-openrouter-2026-12-01.md`); lakukan pemeriksaan ulang P4 |
| O3 | Konfirmasi isi agent Chelsea + knowledge Informasi Bisnis sebelum terbit | sebelum U22/S2 (blok 6–7 Des) | ◐ **Dinyatakan pemilik** (pesan pemilik 4–6 Des, butir 3), **belum terbukti**: Chelsea diisi, diterbitkan, ditempatkan — **versi itu belum dapat memuat `alamatKantor`** (kolom baru PR #52); terbit ulang setelah deploy (rencana bagian 5); keputusan `keluhan` → Tim Admisi (6 Des). **Belum terverifikasi q4** (`agent …`, `penempatan …`, `agent_eskalasi`) | F1-3 |
| O4 | Mulai tinjauan D-18 production bersama penasihat hukum | mulai Fase 1 | ☐ belum dilaporkan | Syarat sebelum data pelanggan asli masuk |
| O5 | (tambahan) Terbitkan batch Jadwal Aktif berikutnya | — | ☑ **Diputuskan pemilik 4 Des 2026: TIDAK ada batch baru; Jadwal Aktif staging yang ada dipakai apa adanya, dan jadwal uji dipercepat (pemilik berencana mulai uji paling lambat 6 Des).** Konsekuensi: P7 terpenuhi hanya untuk uji yang dilakukan sebelum cut-off menutup baris (CHEF SLO12, DPW 12 tutup 8 Des; TOTL4 13 tutup 9 Des; KPK 17 dan KPW 17 tutup 13 Des; PHACCP JKT19 15 Des; TOTL6 20 16 Des; HR 22 18 Des). U2 memakai TOTL3/TOTL5 (belum ada jadwal) | F1-1. **Tanggal uji baru disetujui auditor 6 Des dengan syarat** (PR #52 di-merge lebih dulu; jadwal tidak disunting 7–12 Des atau sidik dicatat sebelum/sesudah; q4 sebelum tiap kelompok dengan syarat `jadwal_terbuka_pendekatan`; S1–S3 tetap `--now 2026-12-14T10:00:00+07:00`) — lihat rencana P7 dan bagian 5 |
| O6 | (tambahan) Ajukan template notifikasi tim ke Meta | segera | ☑ **Diajukan 4 Des 2026** (laporan pemilik + tangkapan layar WhatsApp Manager): nama `eskalasi_tim`, bahasa Indonesian, kategori **Utilitas**, status **Sedang ditinjau** (Meta). **Belum disetujui; belum terbukti nyata.** WABA hanya memuat nomor Kemitraan (…186319), terpisah dari Admisi. Nama WABA "Admisi Trilogika Edutama" (membingungkan; nama tampilan nomor Kemitraan juga sama) | F1-4. **Temuan baru F1-8:** banner Meta "Metode pembayaran yang valid tidak ada" pada WABA ini ⇒ pesan yang dimulai pihak kita (notifikasi staf) tidak dapat dikirim sampai metode pembayaran ditambahkan (keputusan keuangan pemilik); balasan AI ke pelanggan (dalam jendela layanan) tidak terpengaruh. Prasyarat U4–U7/M4 |

## 6. Posisi pendahuluan untuk laporan Jumat (D1.5) — 4 Des
- **Selesai:** D1.1 (sudah ada dan diverifikasi ulang), D1.2 draf, D1.3.
- **Terlambat / belum mulai:** D1.4 (3 PR); semua langkah pemilik belum dilaporkan.
- **Apakah audit Gate 4 ≤ 31 Des masih realistis? — Bersyarat, saya tidak dapat menyatakan "ya".** Kebergantungan kritis (O1, F1-1, F1-3, F1-4) ada di pemilik/auditor dan belum terkonfirmasi; jendela uji nyata semula **14–18 Des**; **disetujui auditor 6 Des dimajukan: mulai ≤ 7 Des dan selesai sebelum 13 Des** (lihat §16), lalu `docs/reports/tahap-4.md` (butir 16) ditulis 26–31 Des termasuk libur akhir tahun, dan **tiga PR D1.4 harus diaudit sebelum 6 Jan** (D-14). Titik putus (semula 11 Des): bila lembar v0.5 belum ada pada **7 Des** (U22/S1 dan S2 jatuh 6–7 Des) atau S3 belum selesai sebelum **13 Des**, set uji D-21 (4.3) tidak dapat selesai → pilih Gate 4 "LANJUT TERBATAS" tanpa 4.3 atau menggeser jadwal secara tertulis (D-28).

## 7. Hasil pengujian (dipisahkan)
| Kelompok | Isi |
|---|---|
| **Nyata (Meta/OpenRouter/staging)** | **Tidak ada** pada laporan ini |
| **Simulasi** | 104 tes (3 berkas) lulus; `q4.sql` + `jalankan-q4.sh` diuji di DB lokal (hash cocok, perubahan terdeteksi); `guard:operational` lulus (634 berkas), `guard:set-uji` bersih (635), `scan:secrets` lulus (634), `guard:workflows` valid, `eslint` 0 galat (1 peringatan lama F1-6) |
| **Belum dapat diuji** | Semua skenario `U*`, `S*`, `R1` di rencana; `q4.sql` terhadap staging; gitleaks seluruh riwayat (tidak dijalankan di sandbox; CI GitHub yang menjalankan) |

## 8. Perubahan database / environment
**Tidak ada migrasi, tabel, kolom, flag, atau variabel baru.** Staging dan production tidak disentuh. Berkas baru: `docs/tahap-4/rencana-uji-nyata-gate-4.md`, `scripts/bukti/q4.sql`, `scripts/bukti/jalankan-q4.sh`, laporan ini.

## 9. Asumsi
D-09, D-39 (batas biaya), D-26 (umur 10 menit; `AUTOMATION_MAX_AGE_MS` ASUMSI teknis), D-21 (ambang), D-25/D-27 (jadwal dari baris terbuka), D-42. **ASUMSI baru (perlu keputusan pemilik):** jatah biaya per pos pada rencana bagian 4.

## 10. Bukti nomor operasional dan Halo AI tidak diubah
Tidak ada akses Meta, nomor operasional (…196319, …246319), atau Halo AI dari pekerjaan ini; tes yang dijalankan memakai Graph/provider tiruan (tidak ada panggilan ke Meta atau OpenRouter); `guard:operational` lulus. Pernyataan ini hanya mencakup pekerjaan developer di sandbox, bukan keadaan staging/Meta.

## 11. Prasyarat berikutnya
O1–O3 + O5–O6, lalu persetujuan auditor atas rencana → P1–P16 → pelaksanaan **7–12 Des** (disetujui auditor 6 Des; semula 14–18 Des) → `docs/reports/bukti/gate-4-uji-nyata-<tanggal>.md` → `docs/reports/tahap-4.md`.

## 12. Pembaruan 4 Des (sore) — tinjauan auditor PR #51 diterapkan
Auditor (PR #51) **menyetujui rencana dengan perubahan**: tabel M1–M21, skenario baru U17–U21 dan U12c, perubahan P-1…P-6. Semua diterapkan di `docs/tahap-4/rencana-uji-nyata-gate-4.md` (revisi 2). Tiga hal yang developer **beda dari saran auditor** dan menunggu persetujuannya (ditandai **[USULAN-DEV]** di rencana):
1. **U19 (pesan beruntun) dipindah ke `delay=120000`.** Pada `delay=0` job pertama langsung jalan; dua jawaban di sana sah, bukan cacat. *(Diperbarui 4 Des: D-43 menetapkan production `30000`; lihat §14.)*
2. **P-4 (matikan worker 11 menit) tidak membuktikan G3I-06.** Menurut kode (`ingest.ts` → `dispatchOutbox` inline), job tidak tertunda oleh worker mati; dengan `WORKER_INLINE=false` yang tertunda adalah pemrosesan event dan yang menolak adalah pemeriksaan umur **saat ingest** (D-26). Variasi utama G3I-06 = `delay=600000` (umur selalu > 10 menit); variasi worker mati dijalankan tetapi diberi label jalur D-26.
3. **Jadwal Aktif harus dibekukan sebelum kunci NYATA final** (rencana §8). Ditambahkan `jadwal_sidik_sha256` di `q4.sql`; diuji di DB salinan: stabil bila tidak ada perubahan, berubah saat baris ditambah atau ditutup, tidak memuat catatan internal. Basis data juga menolak edit baris terbit (harus kembali ke draft dan terbit ulang, versi naik).
Angka set uji: lembar v0.5 menurut auditor = **130 soal (79 NYATA, 51 FIKTIF)**; runbook diperbarui (1170 keputusan terburuk ⇒ ±USD 58,50 bila biaya tak diketahui). **Developer belum melihat lembar v0.5** dan sengaja tidak memintanya (menjaga set uji tetap buta dari pembangun); verifikasi format dilakukan operator lewat dry-run.

## 13. Pembaruan 4 Des (malam) — persetujuan auditor atas [USULAN-DEV] dan dua catatan runbook diterapkan
Auditor (PR #51 §6) **menyetujui ketiga [USULAN-DEV]**; rencana menjadi **revisi 3** dan **menggantikan butir 2–3 di §12**:
1. **U19 → kelompok B**, ditambah **U19-obs** (satu kali pada `delay=0`, dicatat apa adanya, bukan kriteria lulus). *(Butir "terbuka" soal jeda production sudah **ditutup oleh D-43**: production `30000`; lihat §14.)*
2. **U13:** variasi 1 (`delay=600000`) membuktikan titik prasyarat job; variasi 2 (`WORKER_INLINE=false`, worker mati) diberi label **"G3I-06 di titik pembuatan job" (`createAiReplyJob`)**. Koreksi atas §12 butir 2: yang menolak pada variasi 2 **bukan** pemeriksaan umur saat ingest (D-26) melainkan `createAiReplyJob`. Titik komit setelah model tidak dapat dipicu nyata; buktinya tetap simulasi (PR #49, mutasi M2).
3. **Sidik Jadwal Aktif = bukti, bukan prasyarat kunci.** Klaim "jadwal harus dibekukan sebelum kunci final" (§12 butir 3) **dicabut**: kunci v0.5 final dan tidak bergantung pada Jadwal Aktif staging; beda sidik cukup dicatat.
Dua catatan runbook (`docs/tahap-4/runbook-set-uji.md`): (a) `--now 2026-12-14T10:00:00+07:00` ditulis eksplisit pada dry-run, uji kecil, dan semua run penuh — kode **tidak diubah** (bawaan harness tetap 26 Nov); (b) pembagian ulangan: model utama `--repeat 3`, model pembanding `--repeat 1`, dijalankan sebagai **dua run dengan folder `--out` terpisah** karena harness belum mendukung `--repeat` per model. Dengan 1 utama + 2 pembanding = 650 keputusan (±USD 32,50 bila biaya tak diketahui) — **masih di atas USD 20**, jadi S2 tetap wajib dan jumlah model/soal mungkin harus dikurangi. Status: **Dibuat, belum dijalankan** (dokumen); tidak ada hasil uji.

## 14. Pembaruan 4 Des (malam) — selaras D-43 (PR #52 revisi 4; temuan audit R52-01…R52-05)
- **Jeda balasan:** production dan staging `AI_REPLY_DELAY_MS=30000` (D-43, keputusan pemilik; nilai env, bukan kode). Urutan nilai env pada uji (semula 14–17 Des; kini A 7 Des → B 8–9 → C 10–11, lihat §16 dan rencana bagian 5): **30000 (A) → 120000 (B) → 600000 (C) → kembali 30000**. Klaim "0 → 120000 → 600000" di §12 dan sebelumnya tidak berlaku lagi.
- **Kelompok A kini `30000`**, dengan aturan tunggu ±45 dtk. Ditambah **U19-prod** (kriteria lulus: tepat 1 jawaban, job pertama `digantikan_pesan_baru`, 0 duplikat, `ai_run jawab` +1 [maks +2]). **U19-obs** (`delay=0`) menjadi **opsional**, tanpa kriteria.
- Pemulihan akhir = **30000** (rencana §6, P13, jadwal).
- Atribusi angka soal v0.5 ("130 = 79 NYATA + 51 FIKTIF") = **menurut auditor (4 Des)**.
- Pemetaan alasan eskalasi → tim di draf form tetap **USULAN** (prasyarat P16 untuk pemilik).
- **Catatan konsistensi (posisi 4 Des; sudah selesai):** `docs/decisions.md` D-43 semula menulis "rencana Gate 4: A=0, B=120000, C=600000". **Sudah diselaraskan di `main` (PR #54, 4 Des)**: D-43 kini memuat A=`30000`, B=`120000`, C=`600000`, lalu dipulihkan ke `30000`, dengan catatan koreksi. Butir ini tidak lagi terbuka.

## 15. Penambahan U22 (4 Des) — integritas lembar uji v0.5 + dry-run di server
- **U22** ditambahkan atas permintaan pemilik di `docs/tahap-4/rencana-uji-nyata-gate-4.md` (kelompok D; dikerjakan **sebelum S1**). Bukan dari tabel M1–M21 auditor; dicatat terpisah di pemetaan (bagian 7) dan sebagai prasyarat CCP 4.3.
- Isi: operator menjalankan dry-run lembar buta v0.5 **di server** dan mencocokkan SHA-256 lembar; pemilik/auditor mencocokkan SHA-256 dua berkas kunci **di mesin tempat kunci disimpan** (bukan server, bukan mesin developer). Hasil dry-run yang diharapkan: **130 soal = 79 NYATA + 51 FIKTIF**; 0 panggilan model.
- Sidik yang dinyatakan pemilik dicatat di rencana uji (tiga SHA-256: lembar, kunci `.xlsx`, kunci `.csv`). **Status jujur: Dibuat, belum diuji** (rencana U22 ditulis; belum dijalankan operator). **Terbukti (hanya hash):** `sha256sum` atas salinan lembar di repository = nilai yang dinyatakan pemilik (dihitung developer pada checkout; bukan bukti atas salinan di server). Developer tidak memiliki dan tidak membuka kedua berkas kunci (D-33), jadi sidik kunci dan jumlah soal 130 = 79 + 51 pada salinan server **belum terbukti**; pembuktiannya milik operator/pemilik/auditor saat uji.
- Hasil tinjauan independen (tiga peninjau, 4 Des) atas draf U22 diterapkan: `--max-usd 0.5` wajib pada dry-run provider nyata (harness menolak tanpa itu; sebelumnya runbook tidak memuatnya — berlaku juga untuk S1), nama berkas/nama mount, format waktu simulasi yang tercetak, hubungan U22(c) dengan S1, dan klaim kepemilikan lembar yang semula keliru.
- `docs/tahap-4/runbook-set-uji.md` mendapat langkah 0 (cek `sha256sum` lembar sebelum dry-run). Kode, harness, `q4.sql`, dan `jalankan-q4.sh` **tidak diubah**.

## 16. Percepatan uji nyata dan revisi 5 rencana (6 Des) — R52-09/10/11
- **Percepatan DITERIMA auditor (6 Des)**: uji nyata mulai ≤ 7 Des dan selesai sebelum 13 Des (KPK 17 dan KPW 17 tutup 13 Des). Syarat: PR #52 di-merge lebih dulu (uji memakai rencana di `main`); Jadwal Aktif staging tidak disunting 7–12 Des (bila terpaksa: sidik sebelum/sesudah, S berikutnya `--out` baru); q4 sebelum tiap kelompok dengan syarat `jadwal_terbuka_pendekatan` (U1: baris berharga+bertautan; U2: program tanpa baris terbuka), bila tidak terpenuhi U1/U17/U19 = "belum dapat diuji"; S1–S3 tetap `--now 2026-12-14T10:00:00+07:00`.
- **Urutan**: 6–7 Des merge #52 → U22 (= S1) → S2; 7 Des kelompok A (+U19-prod, +U23); 8–9 Des kelompok B + S3; 10–11 Des kelompok C + D; 12 Des kelompok E (U15) paling akhir, pemulihan, q4 SESUDAH.
- **R52-09 (tanggal)**: P7, P16, bagian 5 rencana diselaraskan; jejak jadwal lama di laporan ini (judul, D1.2, F1-1, O1–O3, titik putus §6, urutan env §14, catatan D-43) diselaraskan atau diberi keterangan "semula" setelah tinjauan independen 6 Des. Pelaksanaan: kelompok A 7 Des, B 8–9, C 10–11, E 12 Des (rencana bagian 5). **R52-10**: skenario **U23** (alamat kantor; D-44/ADR-0030) ditambahkan ke kelompok A, pemetaan §7, dan CCP 4.3; prasyarat S3 merujuk adendum auditor (PR #55; berlaku setelah di-merge). **R52-11**: keputusan pemilik `keluhan` → Tim Admisi dicatat di `form-chelsea-draf-2026-12-04.md` §2.
- **Status jujur:** semua tetap **Dibuat, belum diuji** (rencana). Kunci v0.5 dan hash dipegang pemilik di luar repository; developer tidak menerimanya (D-33). **Adendum penilaian soal alamat (PR #55) belum ada di `main`** saat revisi ini ditulis; rujukannya bersyarat sampai merge.
- **Tinjauan independen atas revisi 5 (6 Des; tiga peninjau: tanggal, kepatuhan, kelengkapan):** tidak ada temuan tinggi. Yang nyata dan **sudah diterapkan**: sisa tanggal lama (judul, D1.2, F1-1, O1–O3, titik putus §6, §14, catatan D-43); jendela pembekuan jadwal mulai dari q4 SEBELUM; tenggat O2/O3/P16 = sebelum U22/S2; penerbitan ulang Chelsea dengan `alamatKantor` setelah deploy (P6, §5); gerbang P7 butuh pemeriksaan halaman Jadwal Aktif (q4 hanya hitungan awal); U23 (keadaan awal …4062 + Admin menyalakan kembali AI; kriteria gaya; variasi kolom kosong lewat Simulator; tingkat temuan = kritis; masuk daftar ulang bila model pemenang berbeda); U10 (percakapan yang sah dialihkan ke Tim Admisi boleh terlihat); pelaku merge; ◐ menggantikan ☑ pada O2/O3 (dinyatakan, belum terbukti); rujukan U22 → U23 di D-44 (`docs/decisions.md`, koreksi rujukan, isi keputusan tidak berubah).
- **Diperbarui 7 Des (merge `main`, R52-12/R52-13):** keputusan pemilik `keluhan` → Tim Admisi **sudah tercatat sebagai D-45** di `docs/decisions.md` (dari `main`), dan adendum penilaian `docs/tahap-4/adendum-penilaian-set-uji-v0.5-2026-12-06.md` **sudah di `main`** (`a56d8ff`); rujukan ke keduanya tidak lagi bersyarat.
- **R52-14 (7 Des) — `docs/tahap-4/paket-tinjauan-d18-penasihat-hukum.md` diperiksa ulang terhadap repo** (empat pemeriksa terpisah: backup/hosting, retensi, penyedia AI, notifikasi staf/koneksi; bukti dibaca dari kode dan dokumen, bukan dari ingatan). Dikoreksi: (1) **"media di filesystem tanpa backup" SALAH** → media ikut backup terenkripsi `<db>-<stamp>.media.tar.gpg`, 7 set, salinan offsite (bukti `docs/gates/gate-3.md`, set `20261204T073237Z`); (2) baris Backup: tujuan offsite = Google Drive akun terpisah dari VPS (menurut `docs/reports/bukti/restore-staging-2026-11-26.md`), offsite dihapus setelah 8 hari, passphrase di VPS (D-12 "kunci terpisah" belum terpenuhi), pemilik akun dan wilayah **[ISI]**; Google Drive ditambahkan ke pertanyaan lintas negara; (3) Hosting: lokasi VPS staging **[ISI]**; (4) "persetujuan staf" **tidak terbukti** (sistem tidak mencatatnya; D42-C terbuka) dan nomor staf tersimpan utuh di database; (5) opsi OpenRouter "dimatikan" = **pernyataan pemilik**, belum diverifikasi; (6) payload mentah = pembersih ada, terbukti simulasi; log teknis dan audit log dirinci; (7) status D-18 (staging Diputuskan; production = arah); (8) klaim bagian 1/2/8 dibuat konsisten (nomor uji Kemitraan terhubung ke Meta nyata menurut pernyataan pemilik; AI belum melayani pelanggan nyata). **Lampiran B** (`docs/klasifikasi-data-dan-retensi.md`) memuat tiga baris usang yang bertentangan dengan paket ("media tanpa backup", "D-09 belum diputuskan", "belum ada koneksi nyata") → diperbarui minimal (hanya dokumen). Sisa usang di luar lampiran (`docs/tahap-2/arsitektur-konektor.md` baris 81 "belum ada backup media") **kemudian dikoreksi atas permintaan pemilik (7 Des)**: baris itu kini menyatakan media ikut backup (T2-F11 sebagian teratasi; belum ada uji volume nyata dan pembersih media). Item **[ISI]** menunggu pemilik sebelum paket dikirim. Status: **Dibuat, belum diuji** (dokumen).

## 17. Temuan S2 pertama (7 Des 2026) — jawaban kosong dan biaya tak terlihat

Status jujur: gejala = **dilaporkan operator dari dasbor OpenRouter dan catatan `ai_runs` staging; tangkapan dasbor belum dilampirkan ke repository** (lampiran disamarkan menyusul); **perbaikan = dibuat, terbukti simulasi saja** (ADR-0032), belum diuji pada model nyata.

| Hal | Bukti nyata |
|---|---|
| Gejala (catatan `ai_runs` staging 13:10 UTC) | Uji kecil S2 di staging (3 soal × 2 model, `--repeat 1`, `--max-usd 0.5`): 5 panggilan, 2 berhasil, 3 `galat_model:tanpa_isi` (HTTP 200, jawaban kosong); harness berhenti `galat_provider` (3 berturut-turut), 2 dari 6 keputusan selesai |
| Sebaran | `claude-haiku-5-5` gagal 2/2; `gpt-6-luna` berhasil 2 dan gagal 1 (sampel sangat kecil) |
| Penyebab (dugaan kuat; rincian token penalaran belum dilihat) | Dasbor OpenRouter: ketiga panggilan gagal `finish reason = length`, **tepat 400 token keluaran**, sama dengan `maxTokens: 400` di `ai-decide.ts`; dua panggilan berhasil memakai 290 dan 370 token |
| Cakupan | Kode yang sama dipakai jalur pelanggan nyata: AI akan sering tidak menjawab dan mengeskalasi (aman, tetapi tidak berguna) |
| Biaya | Nyata USD 0,004273 (5 request); harness melaporkan USD 0,001045; **USD 0,003228 (76%) berasal dari panggilan gagal yang tidak tercatat**. Biaya dua panggilan berhasil cocok dengan dasbor (USD 0,000806 dan 0,000239) |
| Dampak ke S3 | Biaya per keputusan dari S2 pertama **tidak boleh** dipakai menghitung S3; S2 harus diulang setelah perbaikan |

Tindakan: ADR-0032 (batas token keluaran dapat diatur, bawaan 1500; tingkat penalaran opsional; jawaban kosong membawa pemakaian dan biayanya tercatat; harness menghitung biaya galat berbiaya). Prasyarat baru **P17** di rencana uji Gate 4. Penanggung jawab: developer (kode) dan operator/pemilik (S2 ulang dan bukti). Temuan **tinggi** bagi Gate 4 sampai S2 ulang lulus; belum ada eskalasi ke kritis karena perilaku gagalnya aman (tidak mengirim, eskalasi ke admin).
