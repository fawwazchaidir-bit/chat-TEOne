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

---

## Keputusan tambahan — jawaban pemilik 29 Nov 2026 atas ASUMSI Tahap 4 butir 2–4

Dicatat dari jawaban pemilik atas daftar ASUMSI di PR [#13](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/13), [#14](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/14), dan [#15](https://github.com/fawwazchaidir-bit/chat-TEOne/pull/15) (jawaban: **"oke setuju"** untuk keempatnya). Bagian ini sengaja diletakkan di akhir berkas agar tidak bentrok dengan baris tabel Ringkasan yang ditambah branch auditor (D-32, D-33); boleh dipindahkan ke tabel Ringkasan saat merge.

| ID | Keputusan | Usulan default | Dibutuhkan sebelum | Status | Keputusan akhir | Oleh / tanggal |
|---|---|---|---|---|---|---|
| D-27 (diperbarui) | Arti cut-off "23.59 WIB" | Pembanding strik | Tahap 4 | **Diputuskan** | Cut-off "23.59 WIB" = batch **tutup pada 23:59:00**, bukan 23:59:59 (ADR-0014). Pemilik yang ingin sampai akhir menit mengisi `23:59:59`. *(Sudah tercatat pada baris D-27 di branch auditor; ditulis ulang di sini hanya sebagai bukti jawaban.)* | Pemilik proyek / 29 Nov 2026 |
| D-34 | Siapa yang boleh menerbitkan Kartu Program dan baris JADWAL AKTIF | Penerbit boleh orang yang sama dengan pengimpor | Tahap 4 butir 3 | **Diputuskan** | Penerbit **boleh sama** dengan pengimpor (tidak ada syarat dua orang). Izin tetap terpisah: `programcard.manage` (impor/ubah) dan `programcard.publish` (terbitkan/arsipkan). ADR-0015 | Pemilik proyek / 29 Nov 2026 |
| D-35 | Perilaku saat data penawaran pada baris JADWAL AKTIF yang sudah **terbit** diubah | Otomatis kembali ke draft | Tahap 4 butir 3 | **Diputuskan** | Baris terbit yang data penawarannya (tanggal, harga, DP, link, cut-off, dll.) diubah **otomatis kembali ke draft** dan tidak ditawarkan sampai diterbitkan ulang (bukan menolak perubahan). Menutup (Tutup/Penuh) tidak mengembalikan ke draft. Ditegakkan layanan + pemicu database TE023. ADR-0015 | Pemilik proyek / 29 Nov 2026 |
| D-36 | Alasan "perlu ditinjau" pada satu percakapan (D-26) | Satu alasan; alasan lama tidak ditimpa | Tahap 4 butir 4 | **Diputuskan** | Satu percakapan menampilkan **satu** alasan "perlu ditinjau"; alasan yang sudah ada **tidak ditimpa** oleh alasan baru. Setelah ditinjau, alasan berikutnya dapat muncul | Pemilik proyek / 29 Nov 2026 |
