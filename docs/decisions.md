# Catatan Keputusan Proyek TE One

Status: **Terbuka** · **Diputuskan** · **Diubah**.

Selama suatu keputusan masih **Terbuka**, developer memakai kolom *Usulan default* sebagai **ASUMSI** dan menandainya di kode, dokumen, dan laporan. Asumsi tidak boleh dilaporkan sebagai keputusan final.

Cara mengisi: ubah *Status*, tulis keputusan akhir di kolom *Keputusan akhir*, lalu isi siapa yang memutuskan dan tanggalnya. Jangan menghapus baris; jika keputusan berubah, tulis status **Diubah** beserta alasannya.

---

## Ringkasan

| ID | Keputusan | Usulan default | Dibutuhkan sebelum | Status | Keputusan akhir | Oleh / tanggal |
|---|---|---|---|---|---|---|
| D-01 | Kebutuhan grup WhatsApp lama | Opsi A (lihat rincian) | Tahap 3 dimulai (±22 Des 2026) | **Diputuskan** | Usulan default diterima | Pemilik proyek / 26 Nov 2026 |
| D-02 | Jalur akses Meta untuk coexistence | Ajukan Tech Provider sendiri; jika belum disetujui per 15 Des 2026, pakai BSP resmi untuk uji | Tahap 2 (±1 Des 2026) | **Diputuskan** | Aplikasi Meta milik sendiri "Trilogika Edutama TE-One" (dinyatakan pemilik: sudah terkoneksi dan berhasil). Kebutuhan Tech Provider/Embedded Signup untuk Admisi tetap diverifikasi ke dokumentasi Meta sebelum perpindahan | Pemilik proyek / 26 Nov 2026 |
| D-03 | Nomor uji coexistence | Kemitraan, **tidak dipublikasikan** sampai GO; pesan dari pengirim di luar daftar uji tidak diproses otomatisasi dan dilaporkan | Tahap 2 (±1 Des 2026) | **Diputuskan** | Nomor uji = …6319 (channel Kemitraan Uji), satu-satunya nomor siap; pemilik menyatakan tidak ada chat masuk ke nomor ini. M-12 (history) hanya bila tidak ada chat pelanggan 180 hari terakhir — lihat `gates/keputusan-pemilik-fase-0-2026-11-26.md` §2 | Pemilik proyek / 26 Nov 2026 |
| D-04 | Cakupan go-live dan jadwal | Lihat rincian | Gate 1 (±2 Des 2026) | **Diubah** | **Jadwal:** nomor Admisi live **15 Jan 2027**; freeze **7–14 Jan 2027**. **[DIUBAH 26 Nov 2026: pemilik — "go live sudah dengan AI"; mode & cakupan AI belum ditetapkan, lihat keputusan-pemilik-fase-0 §11]** Cakupan sebelumnya (tanpa AI): inbox multi-channel + tim + routing + balasan cepat + catatan internal + template manual + izin per channel/audit/kill switch. **Menyusul setelah lulus gate-nya, di balik flag mati:** AI agent/Kartu Program/simulator, label otomatis, pipeline & laporan, follow-up FU-1/FU-2. Halo AI tetap dipakai untuk fungsi yang belum tersedia (D-24). Berdampak ke D-14 (tetap Terbuka) | Pemilik proyek / 26 Nov 2026 |
| D-05 | Pesan keluar dari HP (WhatsApp Business App) mematikan AI | **Ya**, AI Off pada chat terkait | Tahap 3 | **Diputuskan** | Usulan default diterima | Pemilik proyek / 26 Nov 2026 |
| D-06 | Waktu kirim FU-2 | Target T+23 jam; jika di luar jam kirim, kirim pada slot jam kirim terakhir sebelum (T+24 jam − 30 menit) | Tahap 6 | Terbuka | | |
| D-07 | FU-1 yang tertunda dan jarak FU-1 → FU-2 | Jarak minimum 3 jam; jika lebih dekat, FU-1 dilewati | Tahap 6 | Terbuka | | |
| D-08 | Skenario follow-up hingga 72 jam | Tidak aktif saat go-live | Tahap 6 | Terbuka | | |
| D-09 | Provider & model AI, batas biaya, data yang dikirim | **Wajib diisi pemilik** (tidak ada default) | Tahap 4 memakai provider berbayar | **Diputuskan** (diubah 28 Nov) | Provider: **OpenRouter**, **tanpa** penguncian ke satu penyedia (UAT membandingkan Gemini, Claude, ChatGPT). Model dipilih lewat harness set uji (D-21) + UAT; ASUMSI model awal `claude-haiku-5-5`. Batas kredit **USD 20/bulan gabungan staging + production**. **Tanpa batas biaya per percakapan.** Opsi pemakaian data untuk pelatihan/logging di akun OpenRouter tetap dimatikan; setiap panggilan mencatat penyedia & model yang benar-benar dipakai. Data dikirim mengikuti `tahap-4/opsi-d09-provider-ai.md` §4. Lihat `gates/keputusan-pemilik-2026-11-28.md` §2 dan §5 | Pemilik proyek / 28 Nov 2026 |
| D-10 | Pemberitahuan bahwa pelanggan dilayani AI | Sapaan pertama menyebut "asisten virtual Trilogika" | Tahap 4 | **Diputuskan** | Sapaan memakai **nama agent** (mis. "Chelsea"), dapat diubah. AI **tidak pernah menyebut dirinya AI dan tidak pernah mengaku manusia**. Bila pelanggan bertanya langsung ("ini bot?"), AI tidak menjawab/membahasnya dan **langsung eskalasi** (alasan `tanya_identitas`) dengan pesan pengantar D-15. Kasus masuk set uji. Lihat `gates/keputusan-pemilik-2026-11-28.md` §5.3, §6 | Pemilik proyek / 28 Nov 2026 |
| D-11 | Pipeline, status, dan kolom tambahan | Lihat rincian | Tahap 5 | Terbuka | | |
| D-12 | Target RPO / RTO | Usulan awal: RPO ≤ 1 jam, RTO ≤ 4 jam kerja (perlu dinilai biayanya) | Tahap 7 (desain sejak Tahap 1) | **Diputuskan** | Staging: RPO ≤ 24 jam, RTO ≤ 1 hari kerja, backup harian terenkripsi (DB+media), simpan 7 hari, salinan di luar VPS, uji restore bulanan + tiap migrasi. Production: RPO ≤ 1 jam (harian + arsip WAL), RTO ≤ 4 jam kerja, diuji sebelum go-live. Pembuat ≠ pemeriksa; kunci terpisah dari VPS | Pemilik proyek / 26 Nov 2026 |
| D-13 | Target performa | p95 buka inbox/chat < 1 detik pada 10 pengguna bersamaan | Tahap 7 | Terbuka | | |
| D-14 | Urutan & jadwal perpindahan nomor | Kemitraan → Admisi → Hotline; tidak ada perpindahan 4–15 Mar 2027; observasi ≥ 5 hari kerja antar nomor | Tahap 8 | **Diputuskan** | Opsi A: **Kemitraan (…6319) live dulu paling lambat ±6 Jan 2027**, observasi ≥ 5 hari kerja, lalu **Admisi 15 Jan 2027**; freeze 7–14 Jan 2027 (tidak ada rilis baru; observasi Kemitraan berjalan). Hotline menyusul setelah D-01 dan J0-04. GO tertulis per nomor tetap wajib (Gate 9) | Pemilik proyek / 26 Nov 2026 |
| D-15 | Janji waktu respons eskalasi & jam kerja tim | Pesan eskalasi **tanpa** janji waktu sampai disetujui | Tahap 4 | **Diputuskan** | **Opsi A (tanpa janji waktu).** Pesan pengantar: "Baik Bapak/Ibu, pertanyaan ini akan dibantu langsung oleh rekan kami di tim {tim}. Mohon kesediaannya menunggu" ({tim} = tim tujuan eskalasi; teks dapat diubah tanpa kode). Pesan **hanya** dikirim setelah eskalasi **tercatat berhasil** (AI Off + tim tujuan + notifikasi); eskalasi gagal → pesan tidak dikirim + peringatan ke admin | Pemilik proyek / 28 Nov 2026 |
| D-16 | Status belum dibaca | Per pengguna | Tahap 3 | **Diputuskan** | Usulan default diterima | Pemilik proyek / 26 Nov 2026 |
| D-17 | Label otomatis saat AI Off | Mati | Tahap 5 | Terbuka | | |
| D-18 | Retensi data & UU PDP | Lihat rincian — **perlu tinjauan pemilik / penasihat hukum** | Tahap 7 (struktur sejak Tahap 1) | **Diputuskan (staging)** · production: arah disetujui, final setelah tinjauan penasihat hukum | Staging: tanpa data pelanggan nyata; payload mentah ≤ 30 hari; log teknis ≤ 30 hari tanpa isi chat, debug Caddy mati; data penguji dihapus sebelum go-live; backup rotasi 7 hari; insiden data nyata → catat jumlah, hapus ≤ 3 hari kerja. Production (arah): payload 30 hari, log 90 hari, chat/media 2 tahun, permintaan hapus/akses ≤ 14 hari kerja | Pemilik proyek / 26 Nov 2026 |
| D-19 | Server production & lokasi data | VPS tersendiri; lokasi dicatat | Tahap 8 | Terbuka | | |
| D-20 | Routing eskalasi kelompok / lembaga / ≥ 5 peserta | Ke Tim Kemitraan | Tahap 4 | **Diputuskan** | Usulan default diterima | Pemilik proyek / 28 Nov 2026 |
| D-21 | Ambang lulus set uji AI | 0 harga/jadwal/tautan dikarang; ≥ 95% eskalasi benar (minta manusia & komplain); ≥ 90% jawaban benar untuk pertanyaan yang tersedia | Tahap 4 | **Diputuskan** | Usulan default diterima | Pemilik proyek / 28 Nov 2026 |
| D-22 | Penanganan lead nyasar | Calon pelanggan baru di Hotline/Kemitraan dialihkan ke Tim Admisi **di percakapan yang sama** (pelanggan tidak diminta pindah nomor) | Tahap 3 | **Diputuskan** | Usulan default diterima | Pemilik proyek / 26 Nov 2026 |
| D-23 | Kategori keluhan Hotline | Teknis kelas · Materi · Sertifikat · Pembayaran · Trainer · Lainnya | Tahap 4 | **Diputuskan** | Usulan default diterima | Pemilik proyek / 28 Nov 2026 |
| D-24 | Fitur harian Halo AI yang boleh hilang saat go-live | Tidak ada, sampai inventaris J0-05 selesai | Tahap 7 | Terbuka | | |
| D-25 | Sumber kebenaran jadwal/harga/link & status batch | Jadwal, tanggal uji, cut-off, harga, DP, dan link **hanya dari tabel JADWAL AKTIF**; tabel mengalahkan kartu bila bertentangan (kartu tidak memuat tanggal). Status efektif batch **dihitung sistem**: terbuka hanya bila Status = Buka **dan** cut-off > waktu sekarang (Asia/Jakarta); status manual hanya untuk menutup lebih awal | Tahap 4 | **Diputuskan** | Usulan auditor diterima | Pemilik proyek / 26 Nov 2026 |
| D-26 | Pesan pelanggan yang tiba > 10 menit setelah waktunya (T3-F04) | Tidak diproses otomatisasi; ditandai **"perlu ditinjau"** di inbox | Tahap 4 | **Diputuskan** | Usulan diterima | Pemilik proyek / 28 Nov 2026 |
| D-27 | Arti "jadwal belum lewat" untuk validasi tautan (ADR-0010 §5) | Memakai **cut-off batch D-25**, bukan tanggal mulai | Tahap 4 | **Diputuskan** | Usulan diterima. **29 Nov:** pembanding strik diterima — cut-off "23.59 WIB" berarti tutup pada 23:59:00 (ADR-0014) | Pemilik proyek / 28–29 Nov 2026 |
| D-28 | Mode go-live AI (D-04 mode B) dan penerimaan risiko jadwal | Opsi A (AI menyusul) diusulkan auditor | Gate 4 | **Diputuskan** | **Opsi B: go-live dengan AI mode B**; risiko Gate 4 lulus ±5 minggu termasuk libur akhir tahun **diterima pemilik** ("JALANKAN Opsi B") | Pemilik proyek / 28 Nov 2026 |
| D-29 | Batas balasan AI per percakapan (pengaman spam/loop, bukan batas biaya) | Maks. 20 balasan AI per percakapan per jam, lalu eskalasi | Tahap 4 | **Diputuskan** | Dibuat sebagai **aturan di aplikasi TE One** (pengaturan organisasi, diubah Super Admin tanpa kode, teraudit): setelah N balasan AI dalam satu percakapan → eskalasi ke admin (alasan `batas_balasan_ai`). **ASUMSI (D-29) nilai awal N = 20 per jam**, aktif, sampai pemilik menetapkan angka | Pemilik proyek / 28 Nov 2026 |
| D-30 | Pesan pengantar eskalasi per alasan | Satu teks D-15 untuk semua alasan | Tahap 4 | **Diputuskan** | Teks per alasan eskalasi, diatur di aplikasi tanpa kode; semuanya **tanpa janji waktu** (D-15 A, dikonfirmasi ulang 29 Nov: janji "maksimal 2 jam kerja" di Agent Spec/kartu tidak dipakai). Teks awal: `tahap-4/data-j0-08/README.md` (ASUMSI sampai diubah pemilik) | Pemilik proyek / 29 Nov 2026 |
| D-31 | Follow-up saat pelanggan diam (Agent Spec Job 1: 1x follow-up 24 jam) | Tanpa follow-up saat go-live | Tahap 4 (follow-up = Tahap 6) | **Diputuskan** | Go-live **tanpa follow-up**. Pelanggan diam 24 jam → status `TIDAK_ADA_RESPON` atau eskalasi P3 internal, **tanpa** mengirim pesan | Pemilik proyek / 29 Nov 2026 |
| D-32 | Branch Tahap 5 (label, pipeline, laporan) yang dibangun lebih awal | — | Sekarang | **Diputuskan** | **Dibekukan** sampai Kemitraan go-live: tidak di-merge, tidak diaudit, tidak dilanjutkan. Setelah go-live: sinkron `main`, nomor migrasi disesuaikan (maju saja), lalu diaudit sebagai Tahap 5 | Pemilik proyek / 29 Nov 2026 |
| D-33 | Lokasi kunci jawaban set uji AI | — | Tahap 4 (harness D-21) | **Diputuskan** | Kunci jawaban disimpan **di luar repository**, dipegang pemilik; developer dan harness hanya memegang lembar buta. Kunci v0.4 dianggap terpapar; v0.5 memakai soal baru/varian. Lihat `tahap-4/KUNCI-UJI-DI-LUAR-REPO.md` | Pemilik proyek / 29 Nov 2026 |
| D-34 | Pemeriksa kedua sebelum Kartu Program / Jadwal Aktif terbit (ADR-0015 ASUMSI a) | Tidak wajib | Tahap 4 | **Diputuskan** | **Tidak wajib untuk sekarang**: penerbit boleh orang yang sama dengan pengimpor. Ditinjau ulang sebelum go-live Admisi | Pemilik proyek / 29 Nov 2026 |
| D-35 | Mengubah data penawaran pada baris Jadwal Aktif yang **terbit** (ADR-0015 ASUMSI b) | Kembali ke draft otomatis | Tahap 4 | **Diputuskan** | Baris terbit yang data penawarannya diubah **otomatis kembali ke draft** dan harus diterbitkan ulang (bukan ditolak). Dikonfirmasi pemilik di sesi auditor ("D-35 dan D-36 benar") | Pemilik proyek / 29 Nov 2026 |
| D-36 | Jumlah alasan "perlu ditinjau" per percakapan (PR #14, M1-4-A) | Satu alasan | Tahap 4 | **Diputuskan** | **Satu alasan per percakapan**; alasan lama tidak ditimpa, setelah ditinjau tanda baru dapat muncul. Dikonfirmasi pemilik di sesi auditor ("D-35 dan D-36 benar") | Pemilik proyek / 29 Nov 2026 |
| D-37 | Definisi "percakapan berjalan" yang dieskalasi saat batas biaya AI tercapai (ADR-0019, M2-8-D) | AI Aktif + jendela layanan 24 jam terbuka | Tahap 4 | **Diputuskan** | **Disetujui sesuai usulan**: percakapan berstatus AI Aktif **dan** jendela layanan 24 jam masih terbuka dieskalasi (AI Off, alasan `eskalasi`); AI Aktif di luar jendela tidak dieskalasi tetapi tetap terhenti oleh kill switch | Pemilik proyek / 30 Nov 2026 |
| D-38 | Sapaan pelanggan dan penggunaan nama (D-09 §4 "nama lengkap diganti sapaan umum bila disetujui") | Nama diganti sapaan umum | Tahap 4 (pipeline jawab, butir 10) | **Diputuskan** | **Tetap menyapa dengan nama**, dengan **default "Bapak/Ibu"**. **Alur (penjelasan pemilik 30 Nov):** AI agent **menanyakan nama dan kota asal** calon klien, baru setelah itu menyapa sesuai jawaban calon klien — **bukan membaca nama profil WhatsApp**; sebelum ada jawaban, sapaan = "Bapak/Ibu". Konsekuensi untuk privasi (ADR-0020): nama dan kota yang diketik pelanggan adalah isi pesan dan **ikut dikirim ke provider AI** (penyamaran hanya untuk telepon/email/alamat/nomor identitas); **nama profil WhatsApp dan nomor tidak dikirim**. (Usulan sebelumnya "nama disisipkan aplikasi" **dicabut**: tidak diperlukan dan tidak berlaku bila nama diberikan pelanggan di percakapan.) Aturan kelayakan nama jawaban (kosong, bukan nama, emoji/angka, nama usaha) ditetapkan saat implementasi dan masuk set uji. **Penegasan (8 Des 2026; temuan U17-08):** setelah pelanggan menyebut nama, **setiap penyebutan nama didahului "Pak" (laki-laki) atau "Bu" (perempuan)**, mis. "Pak Andi" / "Bu Rina" — bukan nama tanpa gelar. AI menebak jenis kelamin dari nama; **bila salah, dikoreksi oleh pelanggan** (AI mengikuti koreksi/sebutan yang dipakai pelanggan). Bila jenis kelamin tidak jelas dari nama, AI memakai "Bapak/Ibu <nama>" (**dikonfirmasi pemilik 8 Des 2026: pilihan (i)**, "Pak/Bu <nama>" dengan cadangan "Bapak/Ibu <nama>"). Ditegakkan oleh **kode** (AGENTS §8): nama harus diketik pelanggan, jawaban yang menyebut nama tanpa gelar diperbaiki sekali lalu dieskalasi | Pemilik proyek / 30 Nov 2026; penegasan 8 Des 2026 |
| D-39 | Penegakan batas biaya USD 20/bulan gabungan staging + production (melengkapi D-09) | Jatah per lingkungan | Tahap 4 (butir 8) | **Diputuskan** | Batas gabungan **dijaga di akun OpenRouter** (batas kredit); **tidak ada pembagian jatah** per lingkungan. Aplikasi menegakkan batas yang sama untuk lingkungan masing-masing sebelum provider dipanggil, dan menganggap penolakan kredit penyedia (402) sebagai batas tercapai. Tidak ada batas per percakapan. Lihat ADR-0019 | Pemilik proyek / 30 Nov 2026 |
| D-40 | Gerbang pemanggil provider AI | — | Tahap 4 (butir 10 dan seterusnya) | **Diputuskan** | **Tidak boleh ada bagian aplikasi baru yang memanggil provider** (simulator, alur jawab AI, alat uji set soal, API, worker) **sebelum** penjaga biaya (butir 8) dan penyaring data pribadi (butir 9) di-merge **dan diaudit**; ditegakkan tes `tahap4-provider-callers` (daftar pemanggil resmi beku). Pengecualian guard nomor operasional G3 hanya **per baris**, hanya di `tests/`, hanya untuk nomor karangan; tidak pernah membebaskan G2/G4/G5 | Pemilik proyek / 30 Nov 2026 |
| D-41 | Cara memberi tahu pelanggan bahwa mereka dilayani AI (ketegangan D-10 vs UU PDP) | Sapaan pertama menyebut asisten virtual | Sebelum AI aktif | **Diputuskan** | **Opsi A**: pengungkapan **hanya di Kebijakan Privasi** (bagian 3); sapaan **tidak** menyebut AI; AI tidak mengaku manusia; pertanyaan langsung ("ini bot?") dieskalasi ke staf (D-10, alasan `tanya_identitas`). **Tetap dengan syarat**: penasihat hukum UU PDP menilai apakah cukup; bila dinilai kurang, D-10 ditinjau ulang (Opsi B: satu kalimat di sapaan pertama) sebelum AI aktif | Pemilik proyek / 30 Nov 2026 |
| D-42 | Notifikasi eskalasi ke anggota tim tujuan (audit PR #36, M3-12-B) | Tanpa notifikasi push/WA; tim melihat percakapan di inbox | Tahap 4 (wajib sebelum `ai_answers` dinyalakan untuk pelanggan nyata) | **Diputuskan** | **Notifikasi WhatsApp atau push ke anggota tim tujuan wajib ada sebelum go-live, minimal untuk eskalasi `lead_b2b` dan `keluhan`.** Mekanisme dipilih developer lewat ADR (**ADR-0025: WhatsApp Cloud API resmi, pesan template, ke nomor staf terdaftar per tim**). Di non-production hanya ke daftar penerima uji. Isi notifikasi tidak memuat isi chat lengkap. Boleh di PR terpisah setelah #36. | Pemilik proyek / 2 Des 2026 |
| D-43 | Jeda balasan AI untuk pesan beruntun (`AI_REPLY_DELAY_MS`; tinjauan Gate 4 §6, U19) | `0` (bawaan kode, ASUMSI ADR-0022 §11) | Tahap 4 (sebelum `ai_answers` dinyalakan untuk pelanggan nyata) | **Diputuskan** | **Production memakai jeda 30 detik** (`AI_REPLY_DELAY_MS=30000`) agar pesan beruntun pelanggan dijawab sekali dengan seluruh konteks (job lama dibatalkan `digantikan_pesan_baru`). Konsekuensi: jawaban AI pertama paling cepat ±30 dtk + tick worker; tetap jauh di bawah batas umur 10 menit (D-26, ADR-0029). Staging memakai nilai yang sama di luar kelompok uji yang sengaja mengubahnya (rencana Gate 4 revisi 4: kelompok A=`30000` sebagai nilai production, B=`120000`, C=`600000`, lalu dipulihkan ke `30000`; observasi opsional pada `0` = U19-obs). U19 uji nyata pada `30000` (U19-prod) menjadi kriteria lulus. Perubahan nilai env, bukan kode. *Koreksi teks 4 Des 2026 (auditor, temuan laporan fase-1 §14): versi awal baris ini menulis "A=0"; isi keputusan pemilik tidak berubah.* | Pemilik proyek / 4 Des 2026 |
| D-44 | Alamat kantor resmi dalam jawaban AI (ADR-0030) | Alamat tidak boleh ditulis AI; pertanyaan alamat dieskalasi | Tahap 4 (sebelum `ai_answers` dinyalakan untuk pelanggan nyata) | **Diputuskan** | **Alamat kantor boleh dibagikan ke pelanggan oleh agent (Chelsea).** Syarat: alamat diambil dari kolom konfigurasi agent `alamatKantor` (berversi, diisi admin) dan **disisipkan kode** persis; model hanya memilih `sertakan_alamat` dan tidak pernah menerima maupun menulis alamat. Alamat tulisan model tetap ditolak penjaga `data_pribadi`. Kolom kosong ⇒ jawaban ditahan dan dieskalasi. Berlaku untuk satu alamat per agent; alamat per cabang di luar lingkup. Diuji nyata di rencana Gate 4 (U23; semula tertulis U22, yang kini integritas lembar uji). Konsekuensi uji: kunci set uji v0.5 untuk soal alamat ditinjau ulang oleh pemilik/auditor di luar repository sebelum S3 | Pemilik proyek / 4 Des 2026 |
| D-45 | Tim tujuan eskalasi AI beralasan `keluhan` (agent Chelsea; `form-chelsea-draf-2026-12-04.md` §2, rencana Gate 4 P16) | Tim keluhan/Hotline bila ada di staging; bila tidak, Admisi (USULAN developer) | Tahap 4 (sebelum uji nyata Gate 4 kelompok A) | **Diputuskan** | **Eskalasi AI beralasan `keluhan` diarahkan ke Tim Admisi.** Berlaku untuk masa uji Gate 4 dan go-live awal; ditinjau ulang di Tahap 9 saat channel Hotline (…246319) dihubungkan. Yang dipetakan adalah **tim**, bukan nomor WhatsApp: keputusan ini tidak menyentuh nomor Hotline maupun Halo AI (AGENTS §3). Kategori keluhan tetap mengikuti D-23. Tim Admisi di staging wajib punya minimal 1 anggota aktif yang dapat menerima notifikasi (P16, D-42) | Pemilik proyek / 6 Des 2026 |
| D-46 | Umur sesi login dan batas idle (auth Tahap 1; PR #60) | Absolut 12 jam, idle 4 jam untuk semua akun; sesi *pending* (belum lolos 2FA) 10 menit | Tahap 4 (perbaikan staging, sebelum uji nyata Gate 4) | **Diputuskan** | **Akun ber-2FA: sesi berlaku 72 jam setelah lolos 2FA. Akun tanpa 2FA: 24 jam. Batas idle dihapus.** Umur bersifat mutlak sejak login, bukan *sliding*; setelah habis, pengguna login ulang. Sesi *pending* tetap 10 menit. 2FA tetap wajib untuk Super Admin (AGENTS §9). Risiko diterima pemilik: tanpa batas idle, perangkat yang tertinggal dalam keadaan login tetap dapat dipakai sampai umur sesi habis. Mitigasi: logout manual dan pencabutan sesi oleh admin tetap berlaku; dianjurkan 2FA untuk semua pengguna. Ditinjau ulang sebelum go-live production (Tahap 9) | Pemilik proyek / 7 Des 2026 |
| D-47 | Pembatasan percobaan login (auth Tahap 1; PR #62; T1-F10) | ≥5 kegagalan per akun atau ≥30 per IP dalam 15 menit → ditolak 15 menit | Tahap 4 (perbaikan staging) | **Diputuskan** | **≥50 kegagalan per akun atau ≥30 per IP (tidak berubah) dalam jendela 5 menit → ditolak, `Retry-After` 5 menit.** Kegagalan sandi, TOTP, dan kode pemulihan tetap dihitung bersama. Risiko diterima pemilik: satu akun dapat ditebak hingga ±600 kali/jam (sebelumnya ±20/jam), sementara dari satu IP terkunci pada kegagalan ke-30. Penahan yang tetap berlaku: sandi ≥12 karakter, Argon2id, 2FA (wajib untuk Super Admin). Anjuran auditor: aktifkan 2FA untuk semua akun admin (terutama karena sesi non-2FA 24 jam, D-46). Ditinjau ulang sebelum go-live production (Tahap 9) | Pemilik proyek / 8 Des 2026 |
| D-48 | Urutan percakapan AI: nama dan kota asal dulu (temuan U19P-01; lanjutan D-38) | Jawab dulu pertanyaan pelanggan, lalu tanyakan satu kelompok data (usulan auditor) | Tahap 4 (pipeline jawab) | **Diputuskan** | **Menanyakan nama dan kota asal mutlak menjadi jawaban pertama AI; baru setelah itu yang lain.** Selama nama/kota belum diberikan, balasan AI hanya berisi permintaan nama+kota (tanpa harga, tanggal, tautan, alamat, brief); setelah diberikan, AI menjawab pertanyaan awal pelanggan tanpa pelanggan harus mengulang. Ditegakkan **kode**, bukan hanya prompt. **Pengecualian:** keluhan, minta manusia, tanya bot/manusia, injeksi, dan alasan eskalasi lain **langsung dieskalasi** tanpa menanyakan nama dulu. **Bila pelanggan tidak memberi:** AI meminta paling banyak **2 kali**, lalu menjawab dengan sapaan "Bapak/Ibu". Pelanggan yang hanya memberi sebagian ditanya bagian yang kurang saja. Setelah nama+kota diketahui, kualifikasi/persyaratan ditanyakan satu kelompok per pesan. **Set uji v0.5:** harness memberi nama+kota sintetis yang sama di setiap butir (dicatat di keluaran run); kunci jawaban dan adendum penilaian tidak berubah. **Dampak Gate 4:** uji yang berisi jawaban AI (U1, U2, U3, U6, U9, U17, U19-prod, U20, U23) dan rerun S2 diulang setelah perbaikan di-deploy, dengan rencana uji revisi 6; uji eskalasi langsung (U4, U5, U7, U8) tidak berubah | Pemilik proyek / 8 Des 2026 |

---

## Rincian

### D-01 — Grup WhatsApp lama

Kebutuhan awal: membaca dan membalas grup WhatsApp yang sudah ada dari dashboard TE One. Pada coexistence, chat grup WhatsApp Business App **tidak** tersinkron ke Cloud API. Groups API resmi Meta saat ini sangat terbatas (jumlah peserta kecil, syarat Official Business Account, tidak untuk nomor WhatsApp Business App).

| Opsi | Cara kerja | Konsekuensi |
|---|---|---|
| **A (usulan)** | Grup dikelola di WhatsApp Business App sebagai grup pengumuman (hanya admin mengirim di luar sesi tanya jawab). Link, materi, dan pengingat dikirim lewat template utility dari Hotline. Pertanyaan pribadi dan keluhan diarahkan ke chat 1:1, yang masuk TE One. | Resmi dan aman. Grup tidak terlihat di TE One. Kebutuhan awal diubah secara eksplisit. |
| **B** | Gateway grup tidak resmi yang terisolasi, memakai **nomor terpisah** (bukan Admisi/Hotline/Kemitraan), sebagai modul yang dapat dimatikan. | Grup terbaca di TE One. Nomor gateway berisiko diblokir permanen. Mengubah larangan AGENTS §3.3 untuk modul itu saja. |
| **C** | Diskusi kelas dipindah ke LMS/forum; WhatsApp hanya untuk notifikasi. | Paling mudah diskalakan. Peserta harus mengubah kebiasaan. |

### D-04 — Cakupan go-live dan jadwal

**Wajib saat go-live**
- Inbox multi-channel, tim, routing, balasan cepat, catatan internal
- Izin per channel, audit, kill switch
- AI agent dengan Kartu Program, knowledge, eskalasi, simulator, set uji
- Label manual + label otomatis kata kunci
- Pipeline (Admisi, Kemitraan, Komplain Hotline) + laporan dasar
- Template manual dari inbox
- Follow-up FU-1/FU-2 dengan **teks tetap**

**Setelah go-live (di balik feature flag, mati)**
- Label berbasis AI
- Follow-up yang disusun AI
- Skenario hingga 72 jam
- Asisten internal
- Laporan lanjutan

**Jadwal target**

| Pekerjaan | Target |
|---|---|
| Jalur 0 + Tahap 1 | 18 Nov – 1 Des 2026 |
| Tahap 2 | 2 – 22 Des 2026 |
| Tahap 3 ∥ Tahap 4 (bagian simulator) | 23 Des 2026 – 12 Jan 2027 |
| Tahap 4 (uji nyata) + Tahap 5 + Tahap 6 | 13 Jan – 2 Feb 2027 |
| Tahap 7 (audit & UAT) | 3 – 23 Feb 2027 |
| Tahap 8 (pilot) + keputusan GO | 24 Feb – 3 Mar 2027 |
| **Freeze** (tidak ada perpindahan nomor / rilis baru) | 4 – 15 Mar 2027 |
| Tahap 9, nomor pertama | mulai 16 Mar 2027 |

### D-11 — Pipeline

Tiga pipeline default. Setiap status memiliki kategori **Terbuka / Menang / Gagal**.

| Pipeline | Status default |
|---|---|
| Admisi | Lead Baru → Tertarik → Penawaran Dikirim → Menunggu Bayar → **Closing (Menang)** / **Gagal** |
| Kemitraan | Lead → Kebutuhan Digali → Proposal → Negosiasi → **Deal (Menang)** / **Gagal** |
| Komplain Hotline | Baru → Diproses → Menunggu Peserta → **Selesai (Menang)** / **Ditutup tanpa penyelesaian (Gagal)** |

Kolom: 7 kolom yang telah disepakati (Judul, Status, Chat terkait, Deskripsi, Prioritas, Tenggat, PIC), ditambah **Nilai (Rp)**, **Alasan gagal** (wajib saat status Gagal), **Sumber lead** (otomatis, hanya baca), dan **Kategori keluhan** (khusus pipeline Komplain).

### D-18 — Retensi data & UU PDP (usulan awal untuk dibahas)

- Payload webhook mentah: ≤ 30 hari.
- Isi chat & media: sesuai kebutuhan operasional (usulan 2 tahun), lalu diarsipkan atau dihapus.
- Log teknis: ≤ 90 hari, tanpa isi chat.
- Permintaan hapus/akses data dari pelanggan: ditangani ≤ 14 hari kerja oleh pengguna berwenang, teraudit.
- Data yang dikirim ke provider AI: hanya konteks percakapan yang diperlukan, tanpa nomor telepon.
- Lokasi penyimpanan dan pihak ketiga (Meta, provider AI) dicatat.

Angka-angka di atas **usulan**, bukan nasihat hukum.

