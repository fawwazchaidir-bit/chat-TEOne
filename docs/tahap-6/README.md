# Tahap 6 — Template & follow-up (FU-1/FU-2 teks tetap)

> **Status jujur (26 Des 2026):** Tahap 6 **sedang dikerjakan**, dalam PR kecil berurutan. Baru **Bagian A (template)** yang ada kodenya, berstatus **Dibuat, belum diuji** sampai pembangun mencatat hasil pengujian di PR/laporan; **terbukti simulasi** (mock Meta, PostgreSQL nyata) hanya berlaku setelah hasil itu tercatat. **Belum terbukti nyata:** tidak ada template yang pernah disinkronkan atau dikirim ke Meta sungguhan. Fitur template (Bagian A) berada di balik flag **`template_whatsapp` (default MATI)**; flag **`follow_up` (default MATI)** adalah flag **terpisah** untuk follow-up **otomatis** FU-1/FU-2 (Bagian B) dan **belum dipakai kode mana pun** di PR A.
> **Gate masuk:** Gate 5 **LANJUT TERBATAS** (24 Des 2026). **D-31:** go-live **tanpa follow-up**. **D-50 butir (2)** (`docs/decisions.md`): uji keselamatan nyata — di teks keputusan itu U11, U12/U12c, U13, U18 — wajib selesai **sebelum** pengiriman otomatis Tahap 6 menyala di staging; **prompt Tahap 6 §1** menerapkannya pada flag `follow_up` dan menyebut daftar U11, U12, U12c, U13, U18, U27, U28 (U27/U28 berasal dari prompt itu dan rencana uji Gate 4, bukan dari teks D-50). Syarat itu mengikat flag **`follow_up`** (pengiriman otomatis), **bukan** `template_whatsapp` (template manual dikirim admin dengan niat per kirim). Membangun kode boleh lebih dulu; menyalakan `follow_up` di staging tidak. Menyalakan salah satu flag di production butuh keputusan pemilik tertulis. Tahap 6 **belum diaudit dan belum diterima**.
> **Revisi cakupan flag (masukan peninjauan PR #105):** prompt Tahap 6 §1 (yang mengutip D-31) menyebut satu flag `follow_up` untuk seluruh Tahap 6 (teks D-31 sendiri tidak menyebut flag); PR ini memisahkannya menjadi dua ([ADR-0045](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md) §9). Teks D-31 dan prompt **tidak diubah** oleh PR ini; **pemilik diminta mengesahkan revisi ini di `docs/decisions.md`**. Sampai itu dicatat, pemisahan ini berstatus **ASUMSI**, bukan keputusan final.
> **Admisi (…196319), Hotline (…246319), dan Halo AI tidak disentuh.** Channel operasional ditolak di server untuk sinkron dan kirim template.

## Dokumen
| Dokumen | Isi | Status |
|---|---|---|
| [`../prompts/tahap-6.md`](../prompts/tahap-6.md) | Prompt Tahap 6, disimpan utuh | ada |
| [`../adr/0045-…`](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md) | Model data, sinkron manual, pengiriman manual (koneksi terverifikasi, analisis ulang saat kirim), izin sementara, perubahan pada tes yang sudah ada, fakta dokumentasi Meta (dibaca vs tidak terbaca; 16 kode galat), batas jujur, ASUMSI, **pemisahan flag `template_whatsapp`/`follow_up` (§9)** | **ada** (PR A) |
| [`panduan-template.md`](panduan-template.md) | Panduan pengguna: prasyarat (izin, koneksi terverifikasi), sinkron daftar template, kirim dari inbox, arti status dan kode penolakan, yang tidak didukung | **ada** (PR A; dicocokkan dengan kode UI, **UI belum diuji di browser**) |
| [`perubahan-database.md`](perubahan-database.md) | Migrasi 0023 (expand-only), apa yang sebenarnya ditanam pada snapshot uji migrasi, dan perubahan kode bersama | **ada** (PR A; ditambah per PR) |
| ADR penjadwal follow-up dan aturan waktu | | **Belum dibuat** (PR B) |
| ADR pembatalan dan pemeriksaan ulang | | **Belum dibuat** (PR B) |
| ADR opt-out | | **Belum dibuat** (PR B) |
| ADR izin template & follow-up | | **Belum dibuat** (PR C) |
| Panduan pengaturan follow-up (teks, jam kirim, waktu FU-1), arti status dan alasan batal, opt-out dan jeda per chat | | **Belum dibuat** (PR B) |
| Tabel contoh aturan waktu (CCP 6.4, ≥ 10 kasus) | | **Belum dibuat** (PR B) |
| `daftar-hak-akses.md` Tahap 6 | | **Belum dibuat** (PR C) |
| `docs/reports/tahap-6.md` | Laporan akhir (format AGENTS.md §12) | **Belum dibuat** (PR C) |

## Status per bagian (istilah AGENTS.md §4)
| Bagian | PR | Isi | Status |
|---|---|---|---|
| **A — Template** | `tahap-6-a-template` | Tabel `whatsapp_templates`; sinkron daftar template per WABA (manual, teraudit, semua-atau-tidak-sama-sekali; mensyaratkan koneksi terverifikasi dan menolak WABA operasional); kirim template manual dari inbox (validasi server, idempotensi, tanpa retry buta, analisis ulang komponen saat kirim, penjaga ulang template + WABA + verifikasi koneksi tepat sebelum kirim); 3 izin sementara; seluruhnya di balik flag `template_whatsapp` | **Dibuat, belum diuji** (hasil simulasi dicatat pembangun); **belum terbukti nyata**; UI **belum diuji di browser** |
| **B — Penjadwal & pembatalan** | PR terpisah, setelah A masuk | Jadwal FU-1/FU-2, pemeriksaan ulang tepat sebelum kirim, pembatalan, opt-out, dua worker tanpa duplikat, zona waktu — di balik flag `follow_up` | **Belum dibuat** |
| **B — Tampilan** | PR terpisah, setelah B-penjadwal masuk | Status follow-up di panel percakapan, pengaturan teks/jam kirim/waktu FU-1/kata opt-out, filter inbox | **Belum dibuat** |
| **C — Izin, audit, laporan** | PR terpisah | Izin follow-up dan penanda "Fitur belum menyala" untuk izin Tahap 6 (izin `template.*` mengikuti flag `template_whatsapp`, izin follow-up mengikuti `follow_up`), laporan `docs/reports/tahap-6.md` | **Belum dibuat** (tiga izin template sementara sudah ada di PR A) |
| Follow-up yang disusun AI; skenario hingga 72 jam; broadcast; pembuatan/pengajuan template ke Meta dari aplikasi | | | **Di luar lingkup** (prompt §3) |
| Uji nyata dengan nomor uji — template APPROVED di luar jendela (flag `template_whatsapp`) | | dijalankan pemilik/operator | **Belum dapat diuji** |
| Uji nyata dengan nomor uji — FU-1 → batal, AI Off, kill switch (flag `follow_up`) | | dijalankan pemilik/operator **setelah** D-50 butir (2) terpenuhi | **Belum dapat diuji** |

## Cara kerja PR (prompt §17)
Satu PR per bagian, masing-masing dari `main` terbaru, **berurutan** (A → B penjadwal & pembatalan → B tampilan → C izin). PR berikutnya diajukan setelah yang sebelumnya masuk supaya baseline test tidak terus bentrok. Tidak ada merge sendiri, tidak ada force push, tidak ada uji nyata oleh developer, tidak ada data staging yang disentuh.

## Menyalakan
Ada **dua flag**, keduanya **default MATI**, dan keduanya **independen** (menyalakan satu tidak menyalakan yang lain):

| Flag | Mengendalikan | Prasyarat menyalakan |
|---|---|---|
| **`template_whatsapp`** | Template WhatsApp (Bagian A): sinkron daftar dari Meta dan kirim manual oleh admin; **bukan otomatisasi** | Di staging: koneksi channel uji **terverifikasi** terhadap endpoint Meta asli, penerima uji terdaftar, channel **bukan** Admisi/Hotline, izin `template.*` diberikan eksplisit. Di production: keputusan pemilik tertulis. Dinyalakan oleh **pemilik/operator (Super Admin)** lewat halaman **Feature flag** (menu **Kill switch & flag**) — bukan developer. **Sebelum menyalakan, pastikan `follow_up` MATI** di lingkungan itu (build PR A sebelum pemisahan flag memakai `follow_up` untuk template; override lama yang tertinggal harus dimatikan) |
| **`follow_up`** | Follow-up **otomatis** FU-1/FU-2 (Bagian B). **Belum dipakai kode mana pun** di PR A | **Jangan** dinyalakan di staging sebelum syarat D-50 butir (2) terpenuhi; di production butuh keputusan pemilik tertulis |

Kombinasi (rincian di [ADR-0045 §9.4](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md)):

| `template_whatsapp` | `follow_up` | Perilaku |
|---|---|---|
| mati | mati (bawaan) | Semua operasi template **404 `FEATURE_DISABLED`**; tab Template "Belum tersedia"; panel sinkron "Belum tersedia" |
| **menyala** | mati | Template terbuka sesuai izin dan syarat; **tidak ada follow-up**. Kombinasi untuk menguji template di staging |
| mati | **menyala** | Template **tetap 404 `FEATURE_DISABLED`**; tidak ada efek lain (kode follow-up belum ada) |
| menyala | menyala | Template terbuka; `follow_up` belum berefek di PR A |

Selama `template_whatsapp` mati, endpoint template menjawab **404 `FEATURE_DISABLED`** (sebelum pemeriksaan izin; badan permintaan yang cacat dapat dijawab 400 lebih dulu), tab Template di inbox tampil nonaktif dengan penanda **"Belum tersedia"**, dan panel sinkron di halaman Channel menampilkan "Belum tersedia". Setelah `template_whatsapp` menyala (Bagian A saja): (1) **verifikasi koneksi channel** (**Periksa koneksi** di halaman Channel; tanpa itu sinkron dan kirim ditolak `KONEKSI_BELUM_TERVERIFIKASI`); (2) beri peran/pengguna izin `template.view`/`template.sync`/`template.send` pada channel — selain `channel.view` (daftar/sinkron) dan `chat.view` (kirim); peran bawaan tidak punya; (3) sinkronkan daftar template di channel uji dan kirim ke penerima di daftar penerima uji ([`panduan-template.md`](panduan-template.md)). Menyalakan `template_whatsapp` **tidak** membuat follow-up apa pun dan **tidak** menyalakan `follow_up`: tidak ada kode follow-up sampai PR B.

## Variabel lingkungan
`TEMPLATE_MAX_SYNC_AGE_HOURS` (bawaan **24**, **ASUMSI**, bukan keputusan pemilik): umur maksimum salinan template untuk boleh dikirim. Lihat [`../pengembangan.md`](../pengembangan.md) §5c dan `.env.example`.
