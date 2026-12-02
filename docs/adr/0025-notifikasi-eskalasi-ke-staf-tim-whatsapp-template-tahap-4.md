# ADR-0025 — Tahap 4: notifikasi eskalasi ke staf tim (D-42) — WhatsApp Cloud API, pesan template

- **Status:** Diusulkan · menunggu audit independen · **migrasi 0016** (maju saja, expand-only) · tidak mengubah kontrak inti (AGENTS.md §6); menerapkan #5 (tanpa retry buta), #6 (periksa ulang sebelum kirim otomatis), #7 (kill switch)
- **Menerapkan:** D-42 (pemilik, 2 Des 2026), D-15, D-20; AGENTS.md §3.6 (non-production hanya penerima uji), §7, §9
- **Bertumpuk di:** ADR-0024 (eskalasi terstruktur)

## Konteks
Audit PR #36 (M3-12-B) menemukan bahwa eskalasi hanya membuat percakapan muncul di inbox tim; staf tidak diberi tahu. Pemilik memutuskan (D-42): **notifikasi WhatsApp atau push ke anggota tim tujuan wajib sebelum go-live, minimal untuk `lead_b2b` dan `keluhan`; mekanisme dipilih developer lewat ADR; non-production hanya ke daftar penerima uji; isi tidak memuat isi chat lengkap.** Syarat sebelum `ai_answers` dinyalakan untuk pelanggan nyata.

## Pilihan yang dipertimbangkan
| Opsi | Penilaian |
|---|---|
| **A. WhatsApp Cloud API resmi, pesan template ke nomor staf (dipilih)** | Memakai adapter, kill switch, daftar penerima uji, dan batas kecepatan yang sudah ada; menjangkau staf di ponsel tanpa menginstal apa pun; pesan template boleh dikirim di luar jendela 24 jam. Syarat: template kategori utility harus disetujui Meta (tindakan pemilik); nomor staf = data pribadi (dilindungi). |
| B. Web Push (VAPID + service worker) | Tidak bergantung template Meta, tetapi butuh dependensi baru, langganan per peramban/perangkat, dan hanya menjangkau staf yang sedang punya peramban terdaftar; tidak andal untuk SLA lead. Tidak dipilih sekarang; dapat ditambahkan kemudian di belakang antarmuka yang sama. |
| C. Pesan teks bebas ke staf | Hanya sah di dalam jendela layanan 24 jam staf ⇒ tidak andal. Ditolak. |
| D. Email | Di luar keputusan pemilik (WA/push); ditunda. |

## Keputusan
1. **Mekanisme:** satu pesan **template** WhatsApp (Cloud API resmi) per penerima aktif tim tujuan, dikirim dari **channel pengirim** yang dipilih Super Admin. Konfigurasi di `org_settings`: `escalation_notify_channel_id`, `escalation_notify_template` (huruf kecil/angka/`_`, ≤ 100), `escalation_notify_language`, `escalation_notify_reasons` (**wajib memuat `lead_b2b` dan `keluhan`** — ditegakkan CHECK DB; boleh ditambah). Channel pengirim **bukan** Admisi/Hotline sebelum Tahap 9 (kandidat: Kemitraan, D-03). **Ditegakkan kode (audit #38 N-1):** channel bertanda operasional (`channels.is_operational`) ditolak saat disimpan di pengaturan (400 `OPERATIONAL_CHANNEL_FORBIDDEN`), channel pengirim tidak dapat ditandai operasional (409 `CHANNEL_IS_NOTIFY_SENDER`), dan diperiksa lagi saat kirim (`channel_pengirim_operasional_dilarang`; juga channel diarsipkan). Batas jujur: penegakan memakai penanda operasional (AGENTS §1), bukan tebakan dari nama/label; guard nomor operasional tetap mencegah nomor operasional masuk repository.
2. **Isi (privasi):** tiga variabel badan template — `{{1}}` label alasan, `{{2}}` nama tim, `{{3}}` referensi pendek (8 karakter awal ID percakapan). **Tidak ada** nama/nomor pelanggan, organisasi, ringkasan, atau isi chat di payload, audit, maupun basis data notifikasi (hanya kategori hasil dan ID penyedia). Staf membuka TE One (Inbox → filter Eskalasi) untuk detail; hak akses tetap lewat izin percakapan (kontrak #1).
3. **Penerima:** `team_notify_contacts` (nomor WhatsApp staf per tim; 7–16 digit dengan kode negara; unik per tim; **dinonaktifkan, tidak dihapus**). Hanya `team.manage`; daftar tampil **tersamar** (`••••1234`); audit memuat nomor tersamar saja. Diatur lewat halaman Tim.
4. **Alur:** setelah eskalasi tercatat dan dirutekan (ADR-0024), `notifyTeamOfEscalation` dijalankan **sebelum** pengantar ke pelanggan. Untuk alasan wajib: satu baris `ai_escalation_notifications` per penerima (klaim atomik `belum → diproses`; unik per eskalasi × penerima ⇒ pemicu ganda/paralel ⇒ satu pesan). Pemeriksaan ulang sebelum kirim (kontrak #6): percakapan masih AI Off `eskalasi` pada versi yang dicatat dan **belum ada balasan admin/HP** (admin yang sudah menangani ⇒ tidak perlu notifikasi), kill switch pada **channel percakapan/chat/fitur/global DAN channel pengirim notifikasi** (awal dan tepat sebelum Meta; audit #38 N-2), koneksi channel pengirim, batas kecepatan. **Non-production: hanya `recipientAllowed` (daftar penerima uji)** — nomor di luar daftar `dilewati`. Satu panggilan, **tanpa percobaan ulang buta** (kontrak #5): hasil tidak pasti ⇒ `belum_pasti`.
5. **Tidak pernah diam (diperketat, audit #38 N-3):** galat tak terduga saat mengirim menandai baris `gagal` **dan** dicatat `ai_escalation.notify_error` (label galat + nomor tersamar); galat sebelum pengiriman dicatat dengan audit yang sama; baris `belum`/`diproses` yang macet > 5 menit dihitung "belum diberitahukan" pada banner (tidak dianggap sedang berjalan selamanya). Sebelumnya: notifikasi wajib yang tidak dapat dikirim — belum dikonfigurasi, tim tanpa penerima aktif, dilewati (kill switch, penerima di luar daftar uji, koneksi), atau gagal — menghasilkan catatan (`ai_escalation.notify_warning`/`notify_skipped`/status `gagal`) dan **banner peringatan Super Admin** ("N eskalasi penting belum diberitahukan ke staf tim"), dihitung dari kondisi (eskalasi wajib-notifikasi yang masih menunggu manusia dan tanpa satu pun notifikasi terkirim/berjalan) sehingga hilang sendiri setelah admin menangani. Kegagalan notifikasi **tidak** menghalangi eskalasi maupun pengantar ke pelanggan.
6. **Penjaga DB (TE033):** catatan notifikasi tidak dihapus; identitas tetap; status hanya maju; `belum_pasti` hanya menjadi terkirim/gagal. Aplikasi dicabut DELETE/TRUNCATE (`db/grants.sql`; juga untuk `ai_escalations` yang terlewat di ADR-0024).
7. **UI:** pengaturan di Pengaturan organisasi (Super Admin; status "BELUM dikonfigurasi" terlihat jelas), penerima di halaman Tim, ringkasan status notifikasi pada kartu "Eskalasi AI" di detail percakapan.

## Rekomendasi pengaturan (N-4, tanpa perubahan kode)
Bawaan hanya `lead_b2b` dan `keluhan` (minimal D-42). Disarankan menambah di Pengaturan organisasi: **`haccp_akhir`** (lead HACCP dapur; kartu mewajibkan LEAD_INHOUSE) dan **`komersial`** (pelanggan menanyakan cicilan/negosiasi/diskon = lead panas). Mekanismenya sudah teruji (tes mengaktifkan keduanya lewat pengaturan); keputusan memakainya ada pada pemilik.

## Prasyarat operasional (tindakan pemilik, di luar kode)
- Ajukan dan setujui **template utility** di WhatsApp Manager untuk WABA channel pengirim, mis. nama `eskalasi_tim`, bahasa `id`, badan: `Eskalasi TE One: {{1}} untuk {{2}} (ref {{3}}). Mohon buka TE One > Inbox > filter Eskalasi.` (contoh; persetujuan Meta di luar kendali developer). **Belum terbukti nyata.**
- Pilih channel pengirim (bukan Admisi/Hotline sebelum Tahap 9), isi nomor staf (dengan persetujuan staf; data pribadi), dan daftarkan nomor uji staging pada daftar penerima uji.

## Batas jujur
- **Terbukti simulasi** (DB nyata, mock Graph). Pengiriman template ke Meta nyata, persetujuan template, dan kebijakan kualitas/rate Meta **belum dapat diuji** (butir 15).
- Notifikasi bersifat "terkirim ke API Meta" (status `diterima_api`), bukan bukti staf membacanya; pembaruan status pengiriman/baca untuk notifikasi **Belum dibuat**.
- Push dan email: **Di luar lingkup** (dapat ditambah di belakang antarmuka yang sama).
- Keluarnya nomor staf ke Meta adalah transfer data pribadi pihak ketiga (staf): dokumentasikan pada Kebijakan Privasi/D-18 (tindakan pemilik).

## Konsekuensi
- (+) Lead B2B dan keluhan tidak lagi bergantung pada admin yang kebetulan membuka inbox; tidak ada kegagalan diam.
- (−) Ketergantungan pada persetujuan template Meta dan nomor pengirim tersendiri; salah konfigurasi = banner (bukan notifikasi).
- (−) Satu panggilan Meta tambahan per penerima per eskalasi wajib; dibatasi oleh batas kecepatan nomor pengirim.
