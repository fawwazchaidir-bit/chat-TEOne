# TAHAP 6 — Template & Follow-up (FU-1/FU-2 teks tetap)

**Peran:** Lead Full-Stack Developer, WhatsApp Cloud API Engineer, dan Application Security Engineer.
**Disusun:** 26 Des 2026 (draf auditor atas permintaan pemilik). **Target waktu:** ditetapkan pemilik; Gate 6 sebelum UAT Tahap 7 (Feb 2027).
**Status:** prompt tahap. Angka atau aturan yang belum diputuskan pemilik ditandai **ASUMSI (D-xx)** dan **harus** dapat diubah tanpa mengubah kode.

---

## 0. Baca dulu
- `AGENTS.md`, terutama §3, §4, §6 (kontrak #3, #5, #6, #7), §7 (aturan WhatsApp: jendela layanan, template sesuai WABA), §10.
- `docs/decisions.md`: **D-04** (cakupan: template manual dari inbox; FU-1/FU-2 teks tetap), **D-05**, **D-06**, **D-07**, **D-08**, **D-15**, **D-29**, **D-31** (go-live **tanpa** follow-up), **D-42**, **D-43**, **D-48**, **D-50**, **D-51**.
- `docs/gates/GATE-CHECKLIST.md` **Gate 6** (CCP 6.1–6.6) dan Golden **G7**.
- Laporan Tahap 3–5, `docs/gates/gate-4.md`, `docs/gates/gate-5.md`, serta ADR-0024, ADR-0025 (pengiriman template notifikasi D-42), ADR-0038 s.d. ADR-0043.
- `docs/temuan-dan-risiko.md` **T1-F19**: jam kirim dan zona waktu.

## 1. Gate masuk
- Gate 5 sudah diputuskan (**LANJUT TERBATAS**, 24 Des 2026).
- Perbaikan Paket 1–2 audit Gate 4 (G4I-01…G4I-07) sudah di `main`. Follow-up memakai jalur kirim otomatis yang sama.
- **D-50 butir (2):** uji keselamatan **nyata** (U11, U12, U12c, U13, U18, U27, U28) wajib selesai **sebelum** flag `follow_up` dinyalakan di staging. **Membangun kode boleh lebih dulu; menyalakannya tidak.**
- **D-31:** go-live **tanpa follow-up**. Seluruh fitur Tahap 6 berada di balik flag **`follow_up`** (sudah terdaftar, tahap 6) yang **default mati**. Menyalakannya di production butuh keputusan pemilik tertulis.

## 2. Tujuan
1. **Template:** daftar template WhatsApp yang disetujui Meta per channel (WABA), dan **pengiriman template manual dari inbox**, termasuk di luar jendela 24 jam.
2. **Follow-up FU-1/FU-2 teks tetap:** pesan tindak lanjut otomatis ke pelanggan yang diam, **di dalam** jendela layanan, dengan pemeriksaan ulang ketat dan pembatalan otomatis.

## 3. Di luar lingkup
- Follow-up yang **disusun AI**.
- Skenario hingga **72 jam** (D-08; di luar jendela memerlukan template, dan tetap mati).
- Broadcast atau kampanye massal.
- Pembuatan dan pengajuan template **ke Meta dari aplikasi** (ASUMSI: pemilik membuat dan mengajukan template di Meta Business Manager; aplikasi hanya menyinkronkan dan mengirim).
- Grup WhatsApp (D-01).
- Integrasi Training & Operations.
- Mengubah perilaku AI, label, atau pipeline.

---

# BAGIAN A — TEMPLATE

## 4. Sinkron daftar template
- Daftar template diambil dari Meta **per WABA channel** lewat **`whatsapp-adapter` saja** (AGENTS §5: logika Meta hanya di adapter). Yang disimpan: nama, bahasa, kategori, status persetujuan, komponen, dan jumlah serta jenis parameter.
- Sinkron dijalankan manual oleh pengguna berizin dan **teraudit**. Sinkron berkala boleh ditambahkan, dengan rate limit Meta ditangani eksplisit.
- Template berstatus selain **APPROVED**, atau milik WABA lain, **tidak dapat dipilih dan tidak pernah terkirim** (CCP 6.5).
- Satu sumber kebenaran untuk pengiriman template: kode kirim template notifikasi D-42 (`sendTemplateToStaff`) dan template ke pelanggan memakai fungsi adapter yang sama. Jangan menduplikasi logika Meta.

## 5. Kirim template manual dari inbox
- Di panel percakapan, pengguna berizin memilih template APPROVED milik WABA channel percakapan itu, mengisi parameter, melihat pratinjau, lalu mengirim.
- **Validasi server** sebelum kirim:
  - status template APPROVED pada saat kirim, dicek ulang dari data terbaru;
  - WABA cocok;
  - jumlah dan jenis parameter lengkap, tanpa parameter kosong;
  - penerima sah;
  - di non-production, penerima ada di daftar penerima uji (AGENTS §3.6);
  - kill switch tidak berlaku untuk pengiriman **manual**, sama dengan balasan manual Tahap 3.
- **Kontrak #5:** setiap kirim memakai kunci idempotensi, status mengikuti bukti provider, hasil tidak pasti masuk rekonsiliasi, dan **tidak ada retry buta** (CCP 6.6).
- Pesan template tercatat sebagai pesan keluar bersumber **TE One** dengan penanda **template** (nama template), tampil jelas di percakapan, dan teraudit tanpa isi parameter pribadi.
- Template **tidak** membuka atau memperpanjang jendela layanan. Hanya pesan pelanggan yang membukanya (AGENTS §7).

---

# BAGIAN B — FOLLOW-UP FU-1/FU-2 (teks tetap)

## 6. Definisi
- **Pemicu:** pesan pelanggan **layak** terakhir (bukan history, bukan echo, waktu terbukti; sama dengan kelayakan kontrak #3) pada waktu **T** yang **sudah dibalas** oleh TE One/AI/admin, lalu pelanggan **diam**.
- **Siapa yang mendapat follow-up (D-56):** percakapan yang **sedang dipegang Tim Admisi atau Tim Kemitraan**, termasuk setelah pengalihan. Penentunya tim yang menangani percakapan, bukan nomor channel. Percakapan tim lain atau tanpa tim tidak mendapat follow-up.
- **FU-1** dan **FU-2** adalah dua pesan teks tetap. Isinya diatur pemilik **per tim** tanpa kode dan berversi. **Teks diisi pemilik kemudian (D-56):** selama teks tim belum diisi, follow-up tim itu **tidak dapat diaktifkan**, dan teks contoh tidak boleh dipakai. Isi follow-up **dilarang** memuat harga, tanggal jadwal, tautan, atau janji waktu (D-15). Validasi isi sama dengan pengantar eskalasi.
- **Waktu:**
  - **FU-2:** target **T+23 jam**. Kalau jatuh di luar jam kirim, kirim pada slot jam kirim terakhir **sebelum T+24 jam − 30 menit** (**D-06, Diputuskan 26 Des 2026**).
  - **FU-1:** dijadwalkan sebelum FU-2. **Jarak minimum FU-1 → FU-2 = 3 jam.** Kalau lebih dekat, FU-1 dilewati (**D-07, Diputuskan 26 Des 2026**).
  - **FU-1 = T+2 jam (D-54).** Dapat diatur tanpa kode.
- **Jam kirim:** **08.00–21.30 WIB setiap hari, zona Asia/Jakarta (D-55).** Dapat diubah tanpa kode.
- **Jendela layanan 24 jam:** follow-up teks bebas **hanya** boleh dikirim bila jendela masih terbuka menurut waktu **server/provider** (AGENTS §7). Kalau jendela sudah tertutup, **follow-up dilewati**, bukan diganti template (template follow-up = D-08, di luar lingkup).
- **Paling banyak 2 follow-up per periode diam.** Tidak ada pengulangan.

## 7. Pembatalan dan pemeriksaan ulang (inti keselamatan)
Jadwal follow-up **dibatalkan** dan alasannya tercatat bila salah satu terjadi:
- pelanggan mengirim pesan baru (jadwal lama batal; periode diam baru dihitung ulang dari pesan berikutnya);
- admin membalas dari inbox, atau ada echo dari HP (D-05);
- AI Off dengan alasan apa pun, termasuk eskalasi;
- **opt-out** pelanggan (§8);
- **jeda follow-up per chat**, yang dapat dinyalakan admin;
- kill switch **global, per channel, per fitur `follow_up`, atau per chat** (kontrak #7; kill switch tidak pernah menyala kembali sendiri dan jadwal yang batal **tidak** dihidupkan lagi setelah kill switch dilepas);
- flag `follow_up` dimatikan;
- percakapan **dialihkan ke tim lain**: jadwal lama batal; jadwal baru hanya dibuat dari pemicu berikutnya dan memakai teks tim yang memegang percakapan saat itu (D-56). Pengalihan ke tim selain Admisi/Kemitraan berarti tidak ada follow-up;
- percakapan ditandai "perlu ditinjau" (ASUMSI: follow-up tidak dikirim ke percakapan yang menunggu tindakan admin).

**Kontrak #6:** **tepat sebelum kirim**, di dalam transaksi yang mengunci percakapan, semua kondisi di atas **diperiksa ulang** bersama jendela layanan dan jam kirim. Satu saja gagal berarti tidak kirim (CCP 6.2). Pakai pola titik komit yang sama dengan `ai-reply.ts` (ADR-0038/0040/0041), termasuk tanda "perlu ditinjau" untuk hasil kirim gagal atau tidak pasti.

## 8. Opt-out
- Pelanggan yang meminta berhenti (misalnya "stop", "berhenti", "jangan kirim lagi"; daftar kata usulan default yang sempit, dapat diubah tanpa kode, dengan tes negatif; **D-57**) **tidak pernah** menerima follow-up lagi di channel itu sampai admin mencabut opt-out secara eksplisit dan teraudit.
- Opt-out **tidak** mematikan AI dan **tidak** mengirim pesan konfirmasi (**D-57**).
- Admin dapat menandai opt-out manual.

## 9. Penjadwal dan worker
- Jadwal disimpan di database dan diproses worker berbasis PostgreSQL yang ada (ADR-0002). **Satu job satu worker:** kunci baris, sewa (lease), idempotensi. **0 duplikat** pada uji 2 worker + restart (CCP 6.3).
- **Tanpa backfill:** menyalakan flag tidak menjadwalkan follow-up untuk percakapan lama.
- **History, echo, dan event duplikat tidak pernah** membuat atau memperpanjang jadwal (kontrak #3).
- **Waktu:** simpan UTC; hitung jam kirim dalam Asia/Jakarta; benar walau zona waktu server berbeda (CCP 6.4; T1-F19).
- Pesan follow-up tercatat sebagai pesan keluar bersumber **follow-up** (penanda jelas, bukan AI), dan masuk hitungan batas pengiriman otomatis. Jelaskan hubungannya dengan batas balasan AI D-29 di ADR.

## 10. Tampilan
- **Panel percakapan:** status follow-up (terjadwal FU-1/FU-2 pada jam …, dibatalkan karena …, dilewati karena …), tombol jeda per chat, dan penanda opt-out.
- **Halaman pengaturan:** teks FU-1/FU-2 **per tim** (berversi; kosong = follow-up tim itu tidak dapat diaktifkan), jam kirim (D-55), waktu FU-1 (D-54), dan daftar kata opt-out (D-57). Yang masih ASUMSI diberi penanda **ASUMSI**.
- **Inbox:** filter "follow-up terjadwal" dan "opt-out".
- Selama flag mati, menu dan panel menampilkan **"Belum tersedia"** (AGENTS §4).

---

# BAGIAN C — HAK AKSES, AUDIT, DATABASE

## 11. Hak akses
- Izin cadangan **`template_followup.manage`** (sudah ada, `available: false`) dipecah atau dilengkapi sesuai kebutuhan. Contoh: lihat template, sinkron template, kirim template, kelola follow-up, jeda/opt-out per chat. **Registri hanya bertambah** (ADR baru).
- Semua izin bercakupan channel dan diperiksa **di server**, termasuk percakapan yang dialihkan (kontrak #1).
- Tandai "Fitur belum menyala" selama `follow_up` mati, dengan pola G5-06 (#93).

## 12. Audit
Sinkron template, kirim template, perubahan pengaturan follow-up, penjadwalan, pembatalan (beserta alasan), pengiriman, kegagalan, opt-out, dan jeda per chat semuanya **teraudit tanpa isi chat** (AGENTS §9).

## 13. Database
- Migrasi **expand-only**, maju saja, nomor sesudah migrasi terakhir di `main`. Diuji pada DB kosong **dan** snapshot data contoh tahap sebelumnya.
- Data contoh bertanda **CONTOH**. Tanpa data pelanggan asli.

---

## 14. CCP Tahap 6
Wajib lulus: **GATE-CHECKLIST bagian C — Gate 6 (6.1–6.6)**.

## 15. Uji minimum (semua bertag `@tahap-6`; reproduksi menjadi test regresi permanen)
**Template**
- Hanya template APPROVED milik WABA channel yang dapat dipilih dan terkirim. Status berubah menjadi bukan APPROVED setelah dipilih → ditolak saat kirim.
- Parameter kurang/kosong → ditolak.
- Di luar jendela 24 jam: teks bebas ditolak, template boleh.
- Penerima di luar daftar uji (non-production) → ditolak.
- Kirim ganda (klik dua kali, retry jaringan) → satu pesan.
- Hasil tidak pasti → rekonsiliasi, tidak ada retry.
- Pengguna tanpa izin → ditolak di server.

**Follow-up**
- FU-1 dan FU-2 terjadwal sesuai aturan waktu; FU-2 bergeser ke slot terakhir yang sah. Siapkan **tabel contoh** minimal 10 kasus waktu, termasuk lewat tengah malam, batas jam kirim, dan jarak < 3 jam (FU-1 dilewati).
- Setiap pemicu pembatalan di §7 → 0 follow-up terkirim, masing-masing satu tes.
- Kondisi berubah **tepat sebelum kirim** (kill switch, AI Off, pelanggan membalas, jendela tertutup) → tidak kirim.
- Dua worker + restart → 0 duplikat.
- Zona waktu server berbeda (misalnya UTC dan Asia/Jakarta) → hasil sama.
- History, echo, dan webhook duplikat tidak membuat jadwal.
- Menyalakan flag tidak membuat jadwal untuk percakapan lama.
- Opt-out → tidak pernah terkirim; pencabutan opt-out teraudit.
- Isi follow-up yang memuat harga/tautan/tanggal/janji waktu → ditolak saat disimpan.

**Regresi:** seluruh test `@tahap-1` s.d. `@tahap-5` lulus, dan tidak ada tes yang turun atau dilemahkan. Dengan flag `follow_up` mati, perilaku Tahap 1–5 **identik**. Golden **G7** dalam versi **SIMULASI** (mock Meta, simulasi waktu) berjalan; versi nyata tetap placeholder berlabel jujur.

**Uji nyata dengan nomor uji** (dijalankan pemilik/operator, **bukan developer**; setelah syarat D-50 butir (2) terpenuhi):
1. Template APPROVED terkirim dari inbox ke nomor uji di luar jendela.
2. FU-1 terjadwal → nomor uji membalas → jadwal batal.
3. AI Off → tidak ada follow-up.
4. Kill switch → tidak ada follow-up dan tidak hidup kembali.

## 16. Kriteria selesai
Memenuhi **Gate 6**. Tahap 6 **belum lulus penuh** jika ada salah satu dari:
- follow-up terkirim saat AI Off, opt-out, jeda per chat, kill switch, atau di luar jendela/jam kirim;
- follow-up atau template terkirim ganda;
- template yang belum disetujui atau salah WABA terkirim;
- ada retry buta;
- follow-up muncul untuk percakapan lama setelah flag dinyalakan.

## 17. Cara kerja dan dokumen yang diserahkan
- **PR kecil berurutan**, satu PR per bagian (A template; B penjadwal dan pembatalan; B tampilan; C izin), masing-masing dari `main` terbaru. **Ajukan PR berikutnya setelah yang sebelumnya masuk** supaya baseline test tidak terus bentrok.
- Jangan merge sendiri. Jangan force push. Jangan menjalankan uji nyata. Jangan menyentuh data staging.
- **Admisi …196319, Hotline …246319, dan Halo AI tidak disentuh.**
- **ADR:**
  - model data dan pengiriman template;
  - penjadwal follow-up dan aturan waktu;
  - pembatalan dan pemeriksaan ulang;
  - opt-out;
  - izin.
- **Panduan pengguna:**
  - kirim template dari inbox;
  - pengaturan follow-up (teks, jam kirim, waktu FU-1);
  - arti tiap status dan alasan batal;
  - opt-out dan jeda per chat.
- **Tabel contoh aturan waktu (CCP 6.4).**
- **Laporan `docs/reports/tahap-6.md`** format AGENTS §12, status jujur per §4 (lokal/CI = **Terbukti simulasi**).
- **Keputusan yang dipakai:** D-06, D-07, D-54 (waktu FU-1), D-55 (jam kirim), D-56 (tim dan teks), D-57 (opt-out). **ASUMSI yang tersisa:** aturan "perlu ditinjau" di §7 dan pembuatan template di luar aplikasi (§3).
