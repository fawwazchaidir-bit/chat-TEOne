# Data J0-08 dari pemilik — diterima 29 Nov 2026

Sumber: pemilik proyek, lewat sesi audit. Isi berkas disalin **apa adanya**, kecuali dua perubahan yang disetujui pemilik 29 Nov (KPK Langkah 2, KPW §5); satu-satunya perubahan adalah `agent_spec.docx` yang dikonversi ke `agent-spec.md` (teks utuh, tanpa penyuntingan). Tidak ada data pelanggan maupun nomor telepon. Pemeriksaan oleh skrip (gaya kalimat, `[ISI]`, nomor telepon), bukan oleh mata.

| Berkas | Isi | Versi |
|---|---|---|
| `agent-spec.md` | Persona Chelsea, prioritas aturan, guardrail, Job 1 (perorangan), Job 2 (B2B), format ringkasan eskalasi | — |
| `informasi-bisnis.md` | Profil, alamat, website, Instagram, kebijakan kontak, jawaban loker | 1.1 (2 Des 2026) — `/escalate` diganti alasan eskalasi aplikasi (audit P-2) |
| `kartu-B2B.md` | Job 2: LEAD_INHOUSE / LEAD_KEMITRAAN, prioritas P1–P3, pemicu eskalasi | 2.2 (2 Des 2026) — konvensi eskalasi tanpa kalimat baku dan `/escalate`; tanpa tautan; follow-up 24 jam → D-31 (audit P-2). 2.1: janji "maksimal 2 jam kerja" dihapus (J8-01 A) |
| `kartu-HACCP.md` | HACCP dapur (SESUAI PERMINTAAN, TANPA HARGA) | 2.1 (2 Des 2026) — langkah 6 tanpa kalimat baku dan `/escalate` (audit P-2) |
| `kartu-DPW.md` | Ahli Muda Perencana Destinasi Pariwisata (TERJADWAL, GERBANG SYARAT) | 2.0 (29 Nov 2026) |
| `kartu-HR.md` | HR Staf SDM, SCM-028 (LANGSUNG) | 2.0 (29 Nov 2026) |
| `kartu-KPK.md` | Ketua Pengurus Koperasi, SCM-029 (LANGSUNG) | 2.1 (29 Nov 2026) |
| `kartu-SE.md` | Service Excellence, SCM-22 (LANGSUNG) | 2.0 (29 Nov 2026) |
| `kartu-PHACCP.md` | HACCP perorangan (LANGSUNG) — **kerangka**, 9 `[ISI]` | 1.0 (29 Nov 2026) |
| `kartu-KPW.md` | Ketua Pengawas Koperasi (LANGSUNG) — **kerangka**, 12 `[ISI]` | 1.1 (29 Nov 2026) |
| `kartu-KOP.md` | Konsultan Pendamping Koperasi (GERBANG SYARAT) | 2.0 (29 Nov 2026) |
| `kartu-CHEF.md` | Chef: Demi Chef & Chef de Partie (GERBANG SYARAT) | 4.0 (29 Nov 2026) |
| `kartu-TOT.md` | TOT Metodologi Pelatihan Level 3–6, kode TOTL3–TOTL6 (GERBANG SYARAT) | 4.0 (29 Nov 2026) |

## Belum diterima
- **Kartu Jadwal Aktif**: pemilik menyatakan sedang diperbarui. Tanpa ini, AI tidak boleh menyebut harga, jadwal, atau link apa pun.
- ~~Kartu CHEF, TOTL3–TOTL6, KOP~~ — **diterima 29 Nov**. Seluruh 13 kode program di Agent Spec kini punya kartu.
- Isi `[ISI]` pada kartu PHACCP dan KPW (skema, LSP, fasilitas, sasaran, syarat, materi, unit). Selama kosong, hampir semua pertanyaan tentang kedua program itu akan dieskalasi.

## Temuan pemeriksaan
| ID | Prioritas | Temuan | Tindakan |
|---|---|---|---|
| J8-01 | **Diputuskan 29 Nov: A** | 6 kalimat eskalasi menjanjikan **"maksimal 2 jam kerja"** (Agent Spec: 4 `<when>` + baris SLA; kartu B2B: kalimat baku + §7). Ini bertentangan dengan **D-15 opsi A** (tanpa janji waktu, diputuskan 28 Nov) | Pemilik memilih: tetap D-15 A (kalimat di kartu diganti) **atau** ubah D-15 ke opsi B memakai "maksimal 2 jam kerja" + jam operasional Senin–Minggu 08.00–21.30 WIB |
| J8-02 | **Diputuskan 29 Nov: OK** | Pesan eskalasi **berbeda per pemicu** (keluhan, waitlist, minta manusia, B2B, HACCP), sedangkan D-15 menetapkan satu teks | Usulan: teks pengantar per alasan eskalasi, diatur di aplikasi; semuanya mengikuti hasil J8-01 |
| J8-03 | **Diputuskan 29 Nov: OK** | Agent Spec Job 1: "1x follow-up 24 jam" bila pelanggan diam. Follow-up = **Tahap 6**, di luar cakupan go-live. Lagi pula setelah 24 jam jendela layanan Meta sudah tertutup, jadi hanya template yang disetujui yang boleh dikirim | Usulan go-live: **tanpa follow-up**. Pelanggan diam 24 jam → status `TIDAK_ADA_RESPON` / eskalasi P3 internal **tanpa mengirim pesan** (aturan B2B §2 sudah begini) |
| J8-04 | Teknis (developer) | `/escalate` adalah perintah teks. Di TE One eskalasi adalah **tindakan aplikasi**: model mengembalikan keputusan terstruktur, aplikasi yang mengeskalasi, lalu pesan pengantar dikirim hanya setelah eskalasi tercatat berhasil (D-15). Risiko "kalimat tanpa /escalate = lead hilang" hilang dengan sendirinya | Masuk perintah developer |
| J8-05 | Teknis (developer) | Kolom Kartu Jadwal Aktif yang dirujuk kartu lebih banyak dari skema D-25: Tanggal diklat, Tanggal uji kompetensi, Lokasi uji, Metode, Durasi & jam diklat, Investasi, DP, Kuota, Link pendaftaran, Flyer, Status (**Buka / Tutup / Penuh / Belum ada jadwal**), Cut-off, serta **Kota, Skema, Program, Kode batch** (CHEF: beberapa kota × skema per batch; TOT: nama jenjang) | Tabel `program_batches` (G4-A01) wajib memuat semua kolom ini; status efektif tetap dihitung kode |
| J8-06 | Teknis (developer) | Program tanpa jadwal (HACCP) dan kode mirip (HACCP vs PHACCP) | Penjaga keluaran C01/C02 wajib mencocokkan harga/link dengan baris **kode program yang sedang dibahas**, bukan sembarang baris Buka; HACCP tidak boleh pernah mengirim harga/link |
| J8-07 | Teknis (developer) | Aturan harga GERBANG SYARAT (DPW) bergantung pada penilaian model (pelanggan memenuhi syarat atau tidak), jadi tidak dapat dipaksa penuh oleh kode | Ditegakkan di instruksi + diukur di set uji; kode tetap menjamin harga hanya berasal dari baris Buka |
| J8-08 | Info | Tag, prioritas, segmen, dan status akhir dipakai untuk laporan (Tahap 5) | Go-live: disimpan sebagai kolom ringkasan eskalasi, belum sebagai label |
| J8-09 | **Tertutup** (pemilik: "KPK setuju"; kartu v2.1) | Kartu KPK Langkah 2 memuat **2 pertanyaan** dalam satu balasan ("…bidang apa, Bapak/Ibu? Simpan pinjam, …, atau lainnya?"). Validator gaya aplikasi akan memblokirnya | Usulan teks: "Koperasinya bergerak di bidang apa, Bapak/Ibu, misalnya simpan pinjam atau konsumen?" |
| J8-10 | **Tertutup** (pemilik: "KPW eskalasi"; kartu v1.1) | Kartu KPW §5: "Daftar lengkapnya ada di halaman program" **tanpa URL** halaman program. Model dapat menebak alamat atau mengirim halaman utama (dilarang Agent Spec) | Isi URL halaman program, atau ganti jawaban menjadi eskalasi |
| J8-11 | Teknis (developer) | Teks eskalasi di Agent Spec/kartu masih memuat "maksimal 2 jam kerja". Karena pesan pengantar kini milik aplikasi (D-15, D-30), model **tidak boleh** menulis kalimat eskalasi sendiri | Penjaga keluaran tambahan **C17**: blokir janji waktu ("jam kerja", "maksimal … jam/menit") di balasan AI; kalimat baku eskalasi dikeluarkan dari teks yang dikirim ke model |
| J8-12 | **Diterima pemilik** ("edaran BGN biarkan"; rujukan tetap) | Kartu CHEF §5 merujuk **"edaran BGN Nomor 23 Tahun 2026"** untuk saran skema head chef SPPG. AI akan menyampaikannya sebagai fakta regulasi | Pemilik memastikan nomor dan isi edaran benar; bila ragu, hapus rujukannya |
| J8-13 | Sedang (auditor/developer) | Kartu kini versi 2.0–4.0 (29 Nov), sedangkan kunci set uji v0.4 disusun dari versi kartu sebelumnya. Jawaban yang diharapkan bisa berubah | Kunci set uji diselaraskan ke kartu 29 Nov **sebelum** harness D-21 dijalankan; tambah soal untuk KOP, HACCP, PHACCP, KPW, `tanya_identitas`, dan pesan pengantar per alasan |
| — | Cek skrip (14 berkas) | Gaya kalimat balasan bot: 1 pelanggaran (J8-09), sisanya lolos (maks. 2 kalimat, 15 kata, 1 pertanyaan). Tidak ada nomor telepon. `[ISI]` hanya muncul sebagai aturan, bukan sebagai data | — |

## Pesan pengantar eskalasi per alasan (D-30, ASUMSI sampai diubah di aplikasi)
Diturunkan dari kalimat pemilik di Agent Spec dan kartu, **hanya** dengan membuang janji waktu (D-15 opsi A). `{tim}` = tim tujuan. Dikirim aplikasi **setelah** eskalasi tercatat berhasil.

| Alasan | Teks |
|---|---|
| Default, `tanya_identitas`, `batas_balasan_ai` | Baik Bapak/Ibu, pertanyaan ini akan dibantu langsung oleh rekan kami di tim {tim}. Mohon kesediaannya menunggu. |
| Minta manusia / penanggung jawab | Baik Bapak/Ibu, saya hubungkan dengan rekan kami di tim {tim} 🙏 Mohon kesediaannya menunggu. |
| Keluhan (tag KELUHAN) | Mohon maaf atas ketidaknyamanannya, Bapak/Ibu 🙏 Kami teruskan ke tim {tim} agar segera ditangani. |
| Di luar knowledge / program tidak ada | Mohon izin, saya konfirmasikan ke rekan kami di tim {tim} ya, Bapak/Ibu 🙏 Mohon kesediaannya menunggu. |
| Bantuan pendaftaran yang tidak dapat dilakukan agent | Baik Bapak/Ibu, saya teruskan ke tim {tim} ya 🙏 Mohon kesediaannya menunggu. |
| Diskon, nego, paket, cicilan, refund, reschedule, invoice, harga di luar jadwal | Mohon izin, hal ini akan dijelaskan langsung oleh rekan kami di tim {tim} 🙏 Mohon kesediaannya menunggu. |
| Tidak ada baris Buka (tag WAITLIST) | Mohon izin, jadwal berikutnya belum tersedia, Bapak/Ibu 🙏 Minat Bapak/Ibu kami catat dan teruskan ke tim. |
| Job 2 B2B (LEAD_INHOUSE / LEAD_KEMITRAAN) | Baik Bapak/Ibu, kami teruskan ke tim {tim} ya 🙏 Mohon kesediaannya menunggu. |
| HACCP dapur (akhir alur) | Terima kasih, Bapak/Ibu 🙏 Data kami teruskan ke tim untuk menyusun rencana pendampingan. |

## Keputusan pemilik 29 Nov 2026 (verbatim: "1A, 2 Ok, 3 Ok")
- **J8-01 → A:** tetap D-15 opsi A; janji "maksimal 2 jam kerja" tidak dipakai.
- **J8-02 → OK:** pesan pengantar per alasan eskalasi, diatur di aplikasi (D-30).
- **J8-03 → OK:** tanpa follow-up saat go-live; pelanggan diam 24 jam → `TIDAK_ADA_RESPON` / eskalasi P3 internal tanpa mengirim pesan (D-31).

## Kartu Jadwal Aktif — diterima 30 Nov 2026
- Asli: `jadwal-aktif-asli-30nov.xlsx` (13 baris, 11 kolom). Hasil konversi ke format template: `jadwal-aktif.csv` (18 kolom). **Draf konversi auditor, belum dikonfirmasi pemilik.**
- **Pemetaan kode dikonfirmasi pemilik 30 Nov** ("pemetaan benar"). Konversi yang dilakukan (tanpa mengubah harga, tanggal, atau link):
  - kode baris dipecah menjadi **KODE program** + **Kode batch**: `TOTL4-13`→TOTL4/13, `TOTL6-5`/`TOTL6-20`→TOTL6, `HACCP-JKT19`→**PHACCP**/JKT19 (program "HACCP BNSP" berharga = sertifikasi perorangan, bukan HACCP dapur), `PENGAWAS-17`→KPW, `PENGURUS-17`→KPK, `EXC-8`→SE, `HR-22`→HR, `DESWIS-12`→DPW, `DC-SLO12`/`CDP-SLO12`→CHEF dengan Skema Demi Chef / Chef de Partie. Kode asal disimpan di Catatan internal;
  - Cut-off "9 Desember 2026 pukul 23.59 WIB" → `2026-12-09 23:59 WIB`;
  - Metode diisi "Online via Zoom" hanya untuk baris yang Kota-nya online; baris lain **dikosongkan** (tidak ditebak);
  - spasi di akhir link dibuang.
- Validasi dengan fungsi aplikasi (`parseCutoffWib`, `parseManualStatus`, `validateRegistrationUrl`, `statusEfektif`) per 30 Nov 2026 09.00 WIB: **13/13 baris sah**; terbuka efektif **7** (TOTL4-13, TOTL6-20, SE-8, HR-22, CHEF Solo ×2, DPW-12); **4 baris berstatus Buka tetapi cut-off sudah lewat** (lihat J8-14); 2 belum ada jadwal (TOTL3, TOTL5).

| ID | Prioritas | Temuan | Tindakan |
|---|---|---|---|
| J8-14 | **Tertutup 30 Nov** (pemilik: "cut-off semua bulan Desember"; dikoreksi di `jadwal-aktif.csv`) | Cut-off sebelum hari ini padahal pelatihan masih akan datang: TOTL6-5 (cut-off 3 Nov, pelatihan 5 Des), PHACCP-JKT19 (25 Nov, pelatihan 17–18 Des), KPW-17 dan KPK-17 (13 Nov, pelatihan 16–17 Des). Kemungkinan salah ketik bulan. Kode akan menganggapnya **tutup** (aman), sehingga AI menjawab WAITLIST padahal batch mungkin masih dijual | Pemilik mengoreksi cut-off |
| J8-15 | Sedang | Kolom template yang tidak ada di berkas: Skema (selain CHEF), Metode (CHEF, DPW, PHACCP), Durasi & jam diklat, Kuota, Flyer | Isi Metode dan Durasi bila ingin muncul di brief; kosong = baris brief dihapus otomatis |
| J8-16 | Info | KOP tidak punya baris → semua pertanyaan KOP menjadi WAITLIST | Konfirmasi memang belum ada jadwal |
| J8-17 | **Tertutup 30 Nov** (pemilik: "cut-off PHACCP 15 Desember"; dikoreksi) | Setelah koreksi, cut-off PHACCP-JKT19 = **25 Des 2026**, padahal pelatihan 17–18 Des dan uji 19 Des. Kode akan menawarkan batch ini sampai 25 Des, **6 hari setelah kegiatan selesai** | Pemilik memastikan cut-off (kemungkinan 15 Des, ±2 hari sebelum pelatihan seperti batch lain) |

Validasi ulang setelah koreksi (30 Nov 2026 09.00 WIB): **11 baris terbuka efektif**, 2 belum ada jadwal, 0 cut-off lewat.

**OpenRouter (30 Nov, dinyatakan pemilik):** akun tersedia; batas kredit USD 20 aktif; opsi data untuk pelatihan dan logging dimatikan; penguncian penyedia tidak aktif (D-09). API key tidak dikirim lewat chat; dimasukkan operator ke berkas rahasia staging saat adapter siap.
