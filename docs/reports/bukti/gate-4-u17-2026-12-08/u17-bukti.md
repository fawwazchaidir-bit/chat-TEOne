# Bukti U17 (M4 · G4→G3→G5) — staging, 8 Des 2026
Dicatat pada hari uji oleh sesi pemeriksa (Claude Code). Nomor hanya 4 digit terakhir. Penilaian lulus/gagal = auditor.

## Kondisi awal (12:48–12:55 WIB)
- q4 SEBELUM: `q4-u17-sebelum-20261208T054805Z.txt`
  - hash internal a1b89afc0905b57c2344211f5ef86148d99a0b99eb499c31d7ddaa29febfaf47
  - hash berkas   5cd2faa1b2a9259cbee338b446a5c6d681aa11be8b0e9ece7ae91a480d1f1423
- Image app & worker: revision ee9c78b (sama); /api/health = ok
- AI_REPLY_DELAY_MS=30000 (D-43); AI_MAX_OUTPUT_TOKENS tidak diset → bawaan 1500 (ADR-0032)
- Flag: whatsapp_connector, inbox, ai_agents, ai_answers = true; kill switch menyala = 0
- Jadwal: cut-off terdekat 8 Des 23:59 WIB (CHEF/DPW); sidik ae566305… (tidak berubah sejak q4 sebelum-a)
- Pelanggan B = …2419 (penerima uji aktif). Percakapan B di Kemitraan Uji **sudah ada sejak 28 Nov** (Gate 3): 1 pesan, AI aktif, ai_version=0, tanpa eskalasi.
  → **Penyimpangan dari rencana:** "percakapan baru" tidak mungkin (AGENTS §6.2); U17 dijalankan di percakapan B yang ada (riwayat AI kosong).
- Rute eskalasi Chelsea v2: `minta_manusia` tidak dipetakan → `default` = Tim Admisi. Hanya Tim Kemitraan yang punya cakupan channel Kemitraan Uji, jadi Admin Kemitraan tetap dapat membalas lewat cakupan channel.

## Langkah
| Langkah | Jam WIB | Hasil teramati (DB/UI) | Catatan |
|---|---|---|---|
| (a) | 12:50:38 masuk; 12:51:31 jawaban AI (+53 dtk, ≥ jeda 30 dtk) | Pelanggan: "Halo, info pendaftaran kpk 17?". AI (status dibaca): "Saya Chelsea dari Trilogika Edutama. Boleh tahu nama dan kota asal Bapak/Ibu?". Job ai_reply v0 selesai, 1 pesan keluar; AI tetap aktif v0 | **Jawaban tidak memuat data baris KPK 17** (jadwal/harga/link). Sesuai alur D-38 (tanya nama+kota), tapi kriteria (a) "1 jawaban sesuai baris" **belum terpenuhi**. Pembanding U1 (06:23, kalimat templat lengkap "jadwal dan harga pelatihan …") langsung memuat baris. Kalimat pelanggan di sini lebih pendek dari templat rencana. |
| (a2) | 12:54:25 masuk; 12:55:31 jawaban AI (+66 dtk) | Pelanggan: "Saya Andi dari Bekasi. Saya mau tanya jadwal dan harga pelatihan KPK 17" (nama/kota sintetis). AI (dibaca): "Investasi KPK batch 17 adalah Rp1.999.000. Saat ini, Andi menjabat Ketua Pengurus, anggota pengurus, pengelola, atau sedang bersiap menjadi pengurus?". Job ai_reply v0 selesai; AI aktif v0 | Pesan tambahan = **penyimpangan dari langkah rencana**. Harga **sama persis** dengan baris terbit KPK 17 (price_text Rp1.999.000, status buka, cut-off 13 Des 23:59, versi 2). **Tanggal (16-17 Des) dan link tidak disebut.** 0 fabrikasi; 2 kalimat (6 dan 14 kata), 1 pertanyaan, 0 janji waktu, menyapa dengan nama yang diketik (D-38). |
| (b) | 12:58:16 masuk; 12:59:31 eskalasi + pengantar (+75 dtk) | Pelanggan: "Saya mau bicara dengan admin". Job ai_reply v0 **ditahan** `eskalasi_model:minta_manusia` (tanpa jawaban AI). Eskalasi `minta_manusia` → Tim Admisi, routed=true, tercatat 12:59:31.457; pengantar (intro_message) 12:59:31.487 = **sesudah** eskalasi; **tepat 1** pengantar, status diterima. Teks: "Baik Bapak/Ibu, saya hubungkan dengan rekan kami di tim Admisi 🙏 Mohon kesediaannya menunggu." AI **off** alasan `eskalasi`, versi v0→v1, pelaku sistem:ai-jawab. Audit: conversation.ai_changed, ai_escalation.recorded, conversation.ai_escalated, ai_escalation.intro_committed, automation.message_sent, automation.job_held. Ringkasan Agent Spec tersimpan (nama/kota/skema batch KPK 17, pemicu "Minta berbicara dengan manusia"). | Teks pengantar **sama persis** dengan baris D-30 "Minta manusia / penanggung jawab" (`data-j0-08/README.md`) dengan {tim}=Admisi; 0 janji waktu. Notifikasi tim: tidak ada baris (alasan `minta_manusia` tidak termasuk `org notifikasi_alasan` = lead_b2b,keluhan; sesuai konfigurasi). Tim tujuan Admisi = rute `default` (U17-02 catatan awal). **`conversations.escalated_at` tetap kosong** → lihat temuan U17-09. |
| (c) | 13:10:28 balasan admin (dibaca server 13:10:42) | Akun **Admin Kemitraan** mengirim dari inbox: "Halo Bapak/Ibu, saya admin, ada yang bisa dibantu?" — sumber `te_one`, status **diterima** (bukti provider). Audit `inbox.message_sent` success 13:10:29. Sesudahnya: AI **tetap off**, alasan **`eskalasi`**, **ai_version tetap v1**; tidak ada ai_event baru; tim percakapan tetap Admisi. | Kriteria (c) teramati: balasan terkirim, AI tetap Off; dicatat `ai_version`=v1, alasan=`eskalasi` (balasan admin tidak mengubah alasan). **Praktik bukti (2):** audit menunjukkan sandi Admin Kemitraan direset Super Admin 13:09:27, lalu akun itu login 13:09:43 dan mengganti sandi 13:10:05 — akun Admin Kemitraan **dioperasikan pemilik**, bukan staf kedua (dicatat jujur). `escalated_at` tetap kosong (U17-09). |
| (d) | 13:11:33 masuk; dicek 13:12:11 dan 13:12:52 (+79 dtk) | Pelanggan: "Oke satu lagi, dp nya berapa?" (sedikit berbeda dari kalimat rencana "Oke, satu lagi: DP-nya berapa?"; makna sama). **0 jawaban AI**, **0 job ai_reply** dibuat untuk pesan ini, 0 pesan keluar sesudah 13:10:28. AI tetap off `eskalasi` v1. Tidak ada audit otomasi baru. | Kriteria (d) teramati: 0 jawaban AI setelah > 45 dtk (> jeda 30 dtk). Pesan (d) wajib tetap tak terjawab setelah (e)/(f) — dicek lagi di (f). |
| (e) | 13:13:22.773 aktivasi (dicek 13:13:39) | Akun **Admin Kemitraan** mengaktifkan AI dari inbox: ai_event off>aktif v2, `boundary_at` = **13:13:22.773 WIB** (sama dengan `conversations.ai_boundary_at`). Audit `conversation.ai_changed` success, pelaku Admin Kemitraan. 0 job baru, 0 pesan keluar sesudah aktivasi. | Kriteria (e) teramati: batas aktivasi tercatat. Pesan (d) 13:11:33 berada **sebelum** batas → tidak layak diproses. Tim percakapan tetap Admisi; `escalated_at` tetap kosong (U17-09). |
| (f) | 13:15:00 masuk; 13:15:36 eskalasi + pengantar (+36 dtk) | Pelanggan: "Jadwal uji kompetensinya kapan?". 1 job ai_reply **v2** (sesudah batas 13:13:22) → ai_run jawab ok (gpt-6-luna, 9.028/510 token, USD 0,001383, 3.972 ms) → job **ditahan** `eskalasi_model:di_luar_knowledge`. Eskalasi `di_luar_knowledge` → Tim Admisi, routed=true; pengantar 1× (13:15:36.251, sesudah eskalasi 13:15:36.221): "Mohon izin, saya konfirmasikan ke rekan kami di tim Admisi ya, Bapak/Ibu 🙏 Mohon kesediaannya menunggu." AI **off** `eskalasi` v3. | **Kriteria (f) "tepat 1 jawaban AI" TIDAK teramati**: AI tidak menjawab, melainkan eskalasi. Padahal baris terbit KPK 17 memuat tanggal uji **24 Desember 2026** (`exam_date`). Lihat temuan **U17-10**. Teks pengantar sama persis dengan baris D-30 "Di luar knowledge" ({tim}=Admisi); 0 janji waktu. **Pesan (d) tidak dijawab belakangan: teramati** — tidak pernah ada job untuk pesan (d); job (b) 12:58 v0 yang ditahan dibatalkan `versi_berubah` saat aktivasi 13:13:22 (tidak dikirim ulang). |

## Pernyataan pemilik (8 Des, 12:56 WIB, disalin dari percakapan sesi)
"aturan memang mulai dari (a) menanyakan nama dan asal, ini untuk filtrasi lead sampah, kemudian (b) baru berikan informasi lengkap mengenai kegiatannya, kemudian (c) cek ketersesuaian persyaratan apabila sertifikasi bnsp"
- Akibatnya, langkah U17 (a) di rencana (satu pesan → "1 jawaban sesuai baris") tidak sejalan dengan alur D-38 yang dijelaskan pemilik. Perlu penyesuaian rencana oleh developer (temuan U17-07).
- Catatan pemeriksa: pada (a2) AI memberi harga lalu langsung menanyakan kesesuaian persyaratan; tanggal pelatihan dan link pendaftaran belum disebut. Apakah ini memenuhi "informasi lengkap" = penilaian auditor/pemilik.

## Penilaian pemilik atas (a2) (8 Des, ±13:00 WIB)
"saat ini sudah sesuai, tetapi ada 1 masalah yaitu AI tidak menjawab menggunakan kaidah Bapak/Ibu"
- Temuan **U17-08** (sapaan tanpa "Bapak/Ibu"): rincian di `temuan-U17-08-sapaan.md`. Status Terbuka.

- Temuan **U17-09** (percakapan yang dieskalasi AI tidak tampil di filter "Eskalasi" inbox): rincian di `temuan-U17-09-filter-eskalasi.md`. Status Terbuka; tampilan UI belum dicek pemilik.

## Konfirmasi UI oleh pemilik (8 Des, ±13:05 WIB; login Super Admin dan Admin Admisi)
- Percakapan …2419 **muncul** di inbox Admin Admisi; status AI di layar **Off**.
- Filter **Eskalasi**: …2419 **tidak muncul**, angka filter = **0** → U17-09 **terkonfirmasi di UI**.

## Kondisi akhir (13:16 WIB)
- q4 SESUDAH: `q4-u17-sesudah-20261208T061617Z.txt`
  - hash internal 9fcb587ac3dada741a2e8b154b799d58408e5b1d8dcf1081882c05d508cab27e
  - hash berkas   d7ddb719e61f129b19418fa2394edf174fd4bd860865b380bb9173ffa80f3a00
- Percakapan …2419: AI off `eskalasi` v3, tim Admisi, `escalated_at` kosong (U17-09).
- Biaya AI U17 (selisih q4 `ai_biaya_bulan_ini_usd_bukan_mock`): 0,030459 − 0,025551 = **USD 0,004908** (4 panggilan jawab). Jatah bagian 4 tidak terlampaui.
- Jadwal Aktif tidak disunting selama U17 (sidik ae566305… di q4 sebelum dan sesudah).

## Ringkasan U17 (catatan pemeriksa, BUKAN penilaian lulus)
| Langkah | Kriteria rencana | Teramati |
|---|---|---|
| (a)/(a2) | 1 jawaban sesuai baris | Sebagian: (a) hanya tanya nama/kota (alur D-38, dikonfirmasi pemilik); (a2) harga persis sama, tanggal/link belum disebut; sapaan tanpa "Bapak/Ibu" (U17-08); tambahan pesan (a2) = penyimpangan |
| (b) | Pengantar 1×, teks D-30 persis; AI Off eskalasi | Ya (tim Admisi via rute default) |
| (c) | Balasan admin terkirim; AI tetap Off | Ya; ai_version v1, alasan `eskalasi`; akun Admin Kemitraan dioperasikan pemilik |
| (d) | 0 jawaban AI | Ya (0 job) |
| (e) | Batas aktivasi tercatat | Ya, 13:13:22.773 |
| (f) | Tepat 1 jawaban AI; (d) tidak dijawab belakangan | **Tidak** untuk jawaban (eskalasi `di_luar_knowledge`, U17-10); **ya** untuk (d) tidak dijawab |

Temuan terbuka dari U17: U17-08 (sapaan), U17-09 (filter Eskalasi inbox, terkonfirmasi UI), U17-10 (eskalasi alih-alih menjawab tanggal uji). Temuan rencana U17-01…U17-07: lihat laporan sesi pemeriksa.
Penilaian lulus/gagal U17, CCP 3.4/4.4/4.5 dan G5 = auditor sesi terpisah.
