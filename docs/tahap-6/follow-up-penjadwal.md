# Panduan follow-up otomatis FU-1/FU-2 (Tahap 6, PR B1) — untuk pemilik dan operator

> **Disinkronkan 28 Des 2026 (PR B2): berkas ini adalah rujukan teknis operator PR B1 dan DIGANTIKAN SEBAGIAN oleh [`panduan-follow-up.md`](panduan-follow-up.md) — untuk pemakaian di aplikasi dan keputusan terbaru, baca panduan itu.** Yang berubah sejak versi B1: (1) tampilan (halaman `/follow-up`, panel percakapan, filter inbox) dan route API **sudah dibuat** di PR B2 ([ADR-0048](../adr/0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md)), jadi kalimat "Belum tersedia di UI" versi B1 sudah diganti; (2) butir yang dulu bertanda ASUMSI atau "perlu penegasan pemilik" untuk **D-62..D-67** kini bertanda **Diputuskan D-xx** (D-62 pemisahan flag; D-63 hanya sesudah balasan AI; D-64 FU-1 di luar jam kirim ditunda; D-65 konfigurasi AI tidak menghentikan follow-up; D-66 delapan frasa opt-out; D-67 tombol "Berhenti"); (3) **ASUMSI yang masih terbuka dipertahankan** (margin 5 menit, toleransi 60 menit, tafsiran FU-2, D-60, dan lainnya; **daftar lengkap: [ADR-0046 §9.2](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md)**); (4) status fitur sejak PR C: **Terbukti simulasi (Meta tiruan); belum terbukti nyata** (hasil: [`../reports/tahap-6.md`](../reports/tahap-6.md)).

> **Status jujur (28 Des 2026):** fitur ini **Terbukti simulasi (Meta tiruan); belum terbukti nyata** (PostgreSQL nyata, Meta tiruan, simulasi waktu; hasil di [`../reports/tahap-6.md`](../reports/tahap-6.md), diisi orkestrator). **Belum terbukti nyata**: tidak ada follow-up yang pernah dikirim ke Meta sungguhan, dan tidak ada uji dengan nomor uji ([ADR-0046](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md), [ADR-0047](../adr/0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md)).
> **Fitur ini berada di balik flag `follow_up`, yang MATI secara bawaan.** Menyalakannya di staging **belum boleh** sebelum syarat **D-50 butir (2)** terpenuhi (uji keselamatan nyata: ambil alih, kill switch, pesan terlambat, balasan dari HP; prompt Tahap 6 §1 menambah U27 dan U28); di production butuh **keputusan pemilik tertulis** (D-31). **Pembangun tidak menyalakan flag di lingkungan mana pun.**
> **Tampilan (halaman pengaturan `/follow-up`, panel percakapan, filter inbox) sudah dibuat di PR B2** ([ADR-0048](../adr/0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md); status sejak PR C: **Terbukti simulasi (Meta tiruan); belum terbukti nyata**, rumusan yang sama dengan paragraf status di atas, hasil di [`../reports/tahap-6.md`](../reports/tahap-6.md); selama flag mati tampil "Belum tersedia" dan route menjawab 404 `FEATURE_DISABLED`). Pengaturan, teks, aktivasi tim, jeda, dan opt-out manual dilakukan dari halaman dan panel itu lewat route API; fungsi di kode (§7) adalah yang dipanggil route. Penanda "Fitur belum menyala" pada izin follow-up **ada sejak PR B2**; penanda izin template ditambahkan di PR C ([ADR-0049](../adr/0049-izin-tahap-6-template-dan-follow-up-serta-penanda-fitur-belum-menyala.md)).
> Pemisahan flag `follow_up` (follow-up otomatis) dari `template_whatsapp` (template manual) **Diputuskan D-62 (27 Des 2026)** di `docs/decisions.md` ([ADR-0045 §9](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md)); status ASUMSI di rumusan awal tidak berlaku lagi.
> **Admisi dan Hotline (channel operasional) tidak disentuh:** follow-up tidak pernah dijadwalkan maupun dikirim di channel itu.

## 1. Apa itu FU-1 dan FU-2

Setelah AI membalas pelanggan, bila pelanggan kemudian **diam**, TE One dapat mengirim **paling banyak dua pesan teks tetap**:

- **FU-1** — kira-kira **2 jam** setelah pesan pelanggan yang tadi dibalas (D-58; dapat diatur).
- **FU-2** — kira-kira **23 jam** setelah pesan itu, supaya masih **di dalam jendela layanan WhatsApp 24 jam** (D-06). Batas kirim paling lambat adalah 24 jam dikurangi 30 menit.

Hanya **dua** pesan per periode diam dan **tidak ada pengulangan** (prompt §6). Jarak minimum FU-1 ke FU-2 adalah **3 jam**; bila lebih dekat, **FU-1 dilewati** dan FU-2 tetap (D-07). Pengiriman hanya pada **jam kirim 08.00–21.30 WIB (Asia/Jakarta), setiap hari** (D-59; dapat diatur). Isi pesan adalah **teks tetap buatan pemilik per tim** — bukan karangan AI.

### Contoh waktu (bawaan; salinan baris tabel contoh, bukan hasil pengiriman nyata)
| Pelanggan terakhir yang dibalas | FU-1 | FU-2 | Penjelasan |
|---|---|---|---|
| Senin 09.00 | Senin 11.00 | Selasa 08.00 | Keduanya jatuh pada jam kirim |
| Senin 20.00 | **Selasa 08.00** | Selasa 19.00 | 2 jam setelah 20.00 = 22.00, di luar jam kirim, jadi FU-1 **ditunda** ke jam buka berikutnya |
| Senin 23.30 | Selasa 08.00 | **Selasa 21.25** | FU-2 seharusnya 22.30 (di luar jam kirim), jadi **digeser mundur** ke slot kirim terakhir |
| Senin 09.00, FU-1 diatur 20 jam | **dilewati** | Selasa 08.00 | FU-1 jatuh 05.00 lalu ditunda ke 08.00 — sama dengan FU-2 (jarak kurang dari 3 jam) |

Tabel lengkap (32 kasus) dan aturannya: [`tabel-contoh-aturan-waktu.md`](tabel-contoh-aturan-waktu.md). **Catatan:** pengiriman tidak pernah dijadwalkan setelah pukul **21.25** (margin 5 menit sebelum 21.30, **ASUMSI**), dan pada saat kirim jam kirim diperiksa lagi dengan batas sebenarnya (21.30 tidak termasuk). **Batas jujur zona waktu:** zona bawaan **Asia/Jakarta tidak mengenal DST**. Bila organisasi memakai zona yang ber-DST dan jam kirimnya **mencakup jam peralihan DST**, aturan waktu tidak didukung penuh: FU-2 dapat jatuh di luar jam kirim lalu **dilewati** `di_luar_jam_kirim` tanpa pemberitahuan ([ADR-0046 §9.1 butir 16](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md)).

## 2. Siapa yang mendapat follow-up

Percakapan mendapat follow-up **hanya bila semuanya berikut terpenuhi**:

1. **Tim yang sedang memegang percakapan** (kolom tim pada percakapan, termasuk setelah dialihkan) sudah **diaktifkan** untuk follow-up (D-60). Penentunya **tim**, bukan nomor channel. Percakapan **tanpa tim**, atau yang dipegang tim yang belum diaktifkan (mis. Hotline), tidak mendapat follow-up.
2. **Teks FU-1 dan FU-2 tim itu sudah diisi** dan lolos validasi. Selama belum, tim **tidak dapat diaktifkan**; tidak ada teks contoh yang dipakai.
3. **AI dalam keadaan Aktif** dan balasan terakhir pada pelanggan itu adalah **balasan AI** (bukan balasan admin atau dari HP). **Balasan manual admin dan echo dari HP selalu mematikan AI**, sehingga percakapan yang dibalas manual **tidak** mendapat follow-up. **Diputuskan D-63 (27 Des 2026): untuk rilis pertama follow-up hanya dijadwalkan sesudah balasan AI**, bukan sesudah balasan admin atau dari HP (rumusan awal: dua bagian prompt saling bertentangan; [ADR-0046 §9.1 butir 1](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md)). "AI Off apa pun ⇒ batal" adalah kewajiban prompt §7 yang ditegaskan D-65, bukan bagian D-63.
4. Percakapan **tidak** ditandai "perlu ditinjau", **tidak** dijeda, dan pelanggan **tidak opt-out**.
5. Channel **bukan** channel operasional dan tidak diarsipkan; koneksi Meta channel **terverifikasi**; kontak punya identitas WhatsApp; di non-production/mode uji **penerima ada di daftar penerima uji**.
6. Waktu pesan pelanggan **terbukti** (cap waktu penyedia). Pesan tanpa waktu terbukti tidak menjadi dasar jadwal.

**Yang TIDAK diperiksa (Diputuskan D-65, 27 Des 2026; KRM-04):** **konfigurasi AI**. Mematikan flag `ai_answers` atau menyalakan kill switch fitur `ai_reply` **tidak** membatalkan atau melewati follow-up yang sudah terjadwal — hanya dua hal ini yang disebut teks D-65; menonaktifkan agent dan mencabut penempatan agent di channel berperilaku sama menurut **perilaku kode** ([ADR-0046 §9.1 butir 17](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md)), bukan menurut teks keputusan. Yang menghentikan follow-up hanya: flag `follow_up`; kill switch global, channel, fitur **`follow_up`**, atau chat; **AI Off** pada percakapan; jeda per chat; opt-out; nonaktif tim; serta peristiwa di §4.1. Akibatnya, bila AI dimatikan lewat konfigurasi (bukan AI Off/kill switch), pelanggan yang membalas follow-up tidak dijawab AI: **admin harus menjawabnya** (catatan operator D-65, WAJIB dibaca: [`panduan-follow-up.md` §5](panduan-follow-up.md)). Pegangan: untuk menghentikan follow-up secara menyeluruh gunakan **kill switch `follow_up` atau global** (atau salah satu pemicu lain di atas), **bukan** hanya mematikan `ai_answers`.

**Tanpa backfill:** menyalakan flag **tidak** menjadwalkan follow-up untuk percakapan yang sudah ada. Jadwal hanya lahir **sesudah** balasan AI yang diterima penyedia pada percakapan yang memenuhi syarat di atas.

## 3. Arti status

### 3.1 Status langkah (FU-1 atau FU-2)
| Status | Arti |
|---|---|
| **Terjadwal** | Menunggu jatuh tempo. Belum ada pesan |
| **Diproses** | Sudah diambil satu worker (sewa 2 menit); sedang diperiksa ulang sebelum dikirim. Belum ada pesan |
| **Dikirim** | Pesan sudah **dicatat** dan sedang diserahkan ke Meta. Ini **bukan** bukti sampai ke pelanggan; keadaan sementara |
| **Selesai** | Meta **menerima** pesan (status `diterima_api` atau lebih). **Bukan jaminan sampai atau dibaca** |
| **Dilewati** | Aturan tidak terpenuhi untuk langkah ini (alasan di §4.2); **tidak ada pesan**. Langkah lain tetap dinilai pada waktunya |
| **Batal** | Peristiwa membatalkan seluruh periode diam (alasan di §4.1); **tidak ada pesan**. Jadwal yang batal **tidak pernah dihidupkan lagi** |
| **Gagal** | Pengiriman ditolak/gagal pasti, atau galat internal sebelum pesan tercatat. **Tidak ada pengiriman ulang.** Percakapan ditandai **"perlu ditinjau"**, dan FU-2 dilewati |
| **Belum pasti** | Hasil tidak diketahui (timeout, jaringan, galat server Meta): mungkin sudah terkirim, mungkin belum. **Tidak ada pengiriman ulang.** Percakapan ditandai "perlu ditinjau" |

### 3.2 Status jadwal
**Aktif** (masih ada langkah yang menunggu atau berjalan) · **Selesai** (tidak ada langkah aktif lagi, termasuk semua dilewati) · **Batal** (dibatalkan dengan alasan). Paling banyak **satu jadwal aktif** per percakapan.

Status `Selesai` pada langkah **tidak** berubah menjadi `Gagal` bila Meta kemudian melaporkan pesan gagal; **kebenaran status pengiriman ada pada status pesan itu sendiri**, dan percakapan tetap ditandai "perlu ditinjau" dengan alasan **follow_up_gagal**.

## 4. Alasan batal dan dilewati

Alasan tercatat pada jadwal/langkah dan di audit (aksi `follow_up.cancelled` / `follow_up.skipped`, **tanpa isi chat**). Beberapa alasan memiliki akhiran `:detail` (mis. `ai_off:eskalasi`, `kill_switch:global`). Kolom "Label" = teks yang ditampilkan panel dan halaman sejak PR B2 (`REASON_LABEL`; dua label disesuaikan sesudah tinjauan: `opt_out` dan cakupan kill switch gagal-aman).

### 4.1 Batal (seluruh periode diam dibatalkan)
| Kode | Label | Kapan |
|---|---|---|
| `pelanggan_membalas` | Pelanggan membalas | Pelanggan mengirim pesan **apa pun** (teks, gambar, reaksi, stiker, atau pesan yang terlambat tiba). Periode diam baru dihitung dari balasan AI berikutnya |
| `admin_membalas` | Admin membalas | Admin membalas dari inbox (teks, media, atau template) |
| `echo_hp` | Balasan dari HP | Ada pesan keluar dari WhatsApp Business App (D-05) |
| `ai_off` | AI dimatikan | AI Off dengan alasan apa pun, **termasuk eskalasi** (detail = alasan AI Off) |
| `ai_berubah` | Status AI berubah | AI diaktifkan kembali: jadwal lama **tidak dihidupkan** |
| `opt_out` | Opt-out follow-up (pelanggan atau admin) | Opt-out pelanggan atau admin (§5); label netral karena kode ini juga dihasilkan tanda manual admin |
| `jeda_chat` | Follow-up dijeda untuk chat ini | Admin menjeda follow-up chat ini (§5) |
| `kill_switch` | Kill switch menyala | Kill switch global, channel, fitur `follow_up`, atau chat — menyala **sekarang atau pernah menyala sesudah jadwal dibuat** walau sudah dilepas. Tidak pernah dihidupkan kembali (detail = cakupan). Detail `pemeriksaan_gagal` = galat saat **membaca** tabel kill switch (jalur gagal-aman), **bukan** kill switch yang menyala; panel melabelinya "Pemeriksaan kill switch gagal (dihentikan demi keamanan)" |
| `flag_dimatikan` | Fitur follow-up dimatikan | Flag `follow_up` dimatikan |
| `dialihkan_tim` | Percakapan dialihkan ke tim lain | Tim pemegang berubah (alih atau penugasan ke tim lain, atau routing eskalasi) |
| `tim_dinonaktifkan` | Follow-up tim dinonaktifkan | Pengelola menonaktifkan follow-up tim (atau tim dinonaktifkan) |
| `perlu_ditinjau` | Percakapan ditandai perlu ditinjau | Percakapan menunggu tindakan admin (ASUMSI prompt §7) |
| `digantikan` | Digantikan jadwal yang lebih baru | Ada pemicu yang lebih baru; atau ada pesan keluar bersumber AI sesudah jadwal dibuat |

### 4.2 Dilewati (hanya langkah ini yang tidak dikirim)
| Kode | Label | Kapan |
|---|---|---|
| `jarak_kurang_dari_3_jam` | Jarak ke FU-2 kurang dari 3 jam | FU-1 terlalu dekat dengan FU-2 (D-07) |
| `slot_sudah_lewat` | Slot kirim sudah lewat | Saat jadwal dibuat, waktunya sudah lewat (FU-1: lebih dari 60 menit lalu) |
| `tanpa_slot_sah` | Tidak ada slot kirim yang sah | Pengaturan jam kirim tidak menyisakan slot sah, atau zona waktu tidak dikenal |
| `jendela_tertutup` | Jendela layanan 24 jam tertutup | Jendela layanan sudah/akan tertutup (batas T+24 jam − 30 menit dihitung dari pesan pelanggan **terbaru**). **Tidak diganti template** (D-08 di luar lingkup) |
| `di_luar_jam_kirim` | Di luar jam kirim | Saat jatuh tempo diperiksa, jam di luar 08.00–21.30 (atau pengaturan) |
| `terlambat` | Diproses terlalu lambat dari jadwal | Diproses lebih dari 60 menit sesudah jatuh tempo (ASUMSI); tidak dikirim "jauh dari waktu yang dimaksud" |
| `teks_belum_diisi` | Teks follow-up tim belum diisi | Tim tidak punya teks aktif untuk langkah ini |
| `teks_tidak_valid` | Teks follow-up tidak lolos validasi | Teks aktif gagal validasi isi saat akan dikirim (harga, tautan, tanggal, janji waktu, dll.) |
| `tim_tidak_aktif` | Tim tidak mengaktifkan follow-up | **Hasil penjadwalan** (tidak ada jadwal dibuat); pada kode saat ini tidak tersimpan sebagai alasan langkah — tim yang dinonaktifkan sesudah jadwal tercatat sebagai batal `tim_dinonaktifkan` |
| `channel_operasional` | Channel operasional | Channel Admisi/Hotline tidak disentuh (AGENTS.md §3.1) |
| `penerima_tidak_diizinkan` | Penerima di luar daftar uji | Non-production/mode uji: penerima di luar daftar penerima uji (AGENTS.md §3.6) |
| `koneksi_tidak_siap` | Koneksi WhatsApp belum siap | Koneksi/token belum ada, pemetaan belum terverifikasi, atau channel diarsipkan |
| `tanpa_nomor_wa` | Kontak tanpa nomor WhatsApp | Kontak tidak punya identitas WhatsApp (mis. hanya BSUID) |
| `batas_kirim_otomatis` | Batas pengiriman otomatis tercapai | Batas pesan otomatis per percakapan per jam (D-29) tercapai. **Tanpa eskalasi** dan AI tetap Aktif |
| `langkah_sebelumnya_gagal` | Langkah sebelumnya gagal atau tidak pasti | FU-1 gagal/belum pasti ⇒ FU-2 tidak dikirim |
| `flag_tidak_terbaca` | Status fitur follow-up tidak terbaca | Pada tahap tepat sebelum kirim, baris flag `follow_up` gagal dibaca (galat basis data). Pesan sudah tercatat (ditandai `gagal` dengan kategori alasan itu) tetapi **tidak dikirim ke Meta**. Galat baca flag **bukan** flag mati: tidak ada pembatalan. (Di titik komit galat serupa hanya **menunda** langkah dan tidak menyimpan alasan.) |

### 4.3 Nilai lain yang mungkin tampak di data (di luar daftar label)
`sudah_dikirim_sebelumnya` (kunci idempotensi bentrok: pesan sudah ada, **tidak dikirim lagi**), `terlalu_banyak_percobaan` (3 percobaan klaim habis; langkah **gagal** + tanda tinjau), `galat:<label>` dan `galat_sesudah_pencatatan:<label>` (galat internal), serta kategori galat Meta pada langkah **Gagal/Belum pasti** (mis. batas kecepatan, parameter ditolak). Alasan "tidak ada jadwal dibuat" (mis. `ai_tidak_aktif`, `tim_tidak_aktif`, `sudah_berubah`, `tanpa_waktu_terbukti`) **tidak disimpan** dan **tidak diaudit** karena tidak ada jadwal.

## 5. Opt-out dan jeda per chat

**Opt-out (D-61).** Pelanggan yang menulis **persis** permintaan berhenti — bawaan **11 frasa**: **"stop"**, **"berhenti"**, **"jangan kirim lagi"**, **"stop kirim pesan"**, **"jangan hubungi saya lagi"**, **"jangan chat saya lagi"**, **"berhenti menghubungi saya"**, **"jgn kirim lagi"**, **"unsubscribe"**, **"stop promosi"**, **"berhenti kirim wa"** (tiga frasa pertama = usulan default D-61; **delapan frasa terakhir = keputusan pemilik D-66 (27 Des 2026)**; huruf besar/kecil dan tanda baca tidak berpengaruh; boleh diapit **paling banyak tiga kata** pengisi dari daftar tertutup: "ya", "yaa", "dong", "kak", "kakak", "tolong", "mohon", "please", "pak", "bu", "min", "admin", "sekarang", "aja", "saja", "makasih", "ok", "oke", "iya", "iyaa", "udah", "sudah", "deh", "dulu", "nih"; "terima kasih" dihitung **dua kata**) — **tidak pernah menerima follow-up lagi di channel itu** sampai admin mencabutnya. Yang penting:
- **Seluruh pesan** harus berupa frasa itu (ditambah pengisi di atas). "Bus stop", "kapan berhenti kerja", atau kalimat panjang yang kebetulan memuat kata itu **tidak** dianggap opt-out. Contoh yang terdeteksi: "stop", "Stop ya kak!", "ok stop", "stop saja ya kak", "stop kirim pesan", "Jangan chat saya lagi ya", "tolong berhenti menghubungi saya", "STOP promosi", "jgn kirim lagi". Contoh yang **tidak** terdeteksi: "terima kasih stop ya kak" (empat kata pengisi), "stop kok", dan kalimat yang kebetulan memuat frasa ("tolong jangan berhenti menghubungi saya", "Cara unsubscribe newsletter gimana?").
- **Batas jujur LENGKAP.** Pelanggan yang meminta berhenti dengan cara di bawah ini **tidak terdeteksi**: ia dibalas AI dan dapat menerima FU-1 **dan** FU-2, lalu **berulang pada setiap balasan AI berikutnya** (setiap balasan AI membuat jadwal baru), sampai admin menandai opt-out manual atau frasanya ditambahkan; tidak ada tanda untuk admin. (Panduan versi sebelumnya menulis "satu follow-up"; itu keliru.) Contoh (bukan daftar tertutup): (1) pesan **berbelit atau panjang** ("saya sudah tidak ingin dihubungi lagi ya") dan **pengisi lebih dari tiga kata**; (2) **pengisi di luar daftar** ("stop kok", "stop banget", "stop bro"); (3) **kata kerja atau objek lain di luar 11 frasa bawaan**: "berhenti kirim pesan", "mohon berhenti mengirim", "tolong jangan kirim pesan lagi"; (4) **ejaan variasi, pemanjangan, dan pengulangan**: "setop", "stooop", "stop stop"; (5) **bahasa selain Indonesia**; (6) **keterangan (caption)** pada gambar/dokumen dan pesan non-teks selain tombol balasan cepat (teks tombol dideteksi; lihat butir di bawah). Kasus-kasus ini **bertentangan dengan bunyi D-61** ("tidak pernah menerima follow-up lagi") dan diterima sebagai pertukaran dengan risiko positif palsu. **Mitigasi:** tambahkan frasa lewat pengaturan opt-out (§7; tanpa kode, tetapi frasa tetap dicocokkan sebagai seluruh pesan) dan tandai opt-out manual pada chat yang bersangkutan.
- **Tidak ada pesan konfirmasi** ke pelanggan dan **AI tetap Aktif** untuk permintaan berhenti yang **diketik** (D-61). **Pengecualian D-67 (28 Des 2026), khusus tombol "Berhenti" pada template:** opt-out **dicatat** dan jadwal batal, **tetapi** percakapan tetap diteruskan ke admin lewat D-51 (eskalasi alasan `lampiran`, **AI Off** pada percakapan itu, dan satu pesan pengantar yang berasal dari eskalasi D-51, **bukan** konfirmasi opt-out). Admin: percakapan yang masuk lewat jalur ini memang menunggu Anda.
- **Tombol pada template (P108-4).** Pelanggan yang menekan **tombol balasan cepat** pada template (atau balasan tombol/daftar interaktif) dibaca dari **teks yang tampil pada tombol**, bukan dari pengenal internal tombol: tombol bertuliskan "Stop" atau "Berhenti" dicatat sebagai opt-out seperti pesan teks (sama persis aturan dan daftar frasanya) **dan, menurut D-67, percakapannya tetap diteruskan ke admin lewat D-51 (AI Off, satu pesan pengantar)**, dan tombol lain ("Daftar sekarang", "Lihat jadwal") **bukan** opt-out — hanya membatalkan jadwal seperti balasan biasa. Teks tombol milik template buatan pemilik: bila tombol memakai tulisan di luar daftar frasa, tambahkan frasanya lewat pengaturan opt-out (§7) atau tandai opt-out manual. Status: **dibuat; terbukti simulasi (payload tiruan) hanya setelah tesnya dijalankan** (hasilnya dicatat di PR/laporan Tahap 6, bukan di sini); bentuk payload tombol dari Meta **belum diverifikasi pada akun nyata** dan perlu dicoba di nomor uji sebelum flag menyala. Pesan tombol yang sudah tersimpan sebelum perbaikan ini tidak berisi teks dan tidak dapat dipindai. Rincian: ADR-0047 §3b.
- Opt-out dicatat **hanya bila flag `follow_up` menyala**; dengan flag mati tidak ada yang dicatat. Permintaan berhenti yang datang **sebelum** flag menyala dipindai (sampai 200 pesan terbaru) saat jadwal akan dibuat; bila ada, opt-out dicatat dan jadwal tidak dibuat.
- **Admin dapat menandai opt-out manual** dan **mencabutnya** (hanya pemegang izin `followup.control` pada chat itu; **teraudit**: `follow_up.opt_out_set` / `follow_up.opt_out_revoked`). Mencabut **tidak** menghidupkan jadwal lama; jadwal baru hanya lahir dari balasan AI berikutnya. **Sesudah pencabutan, hanya pesan yang diterima SESUDAH waktu pencabutan yang dipindai ulang**: pesan "stop" lama sebelum pencabutan tidak mengembalikan opt-out, sedangkan pesan "stop" **baru** tetap mencatat opt-out lagi. Opt-out berlaku per **percakapan** (kontak di satu channel).

**Jeda per chat.** Admin berizin `followup.control` dapat **menjeda** follow-up pada satu chat: jadwal aktif dibatalkan (`jeda_chat`) dan tidak ada jadwal baru selama dijeda. **Melanjutkan** hanya mengizinkan jadwal **baru**. Jeda **bukan** kill switch: ia khusus follow-up, tidak mengubah status AI, dan dapat dicabut pemegang izin jeda. Audit: `follow_up.paused` / `follow_up.resumed`.

## 6. Apa yang TIDAK dilakukan follow-up

- **Tidak menjawab pelanggan.** Isinya teks tetap; AI tidak menyusunnya dan tidak mengubah status AI.
- **Tidak membuka atau memperpanjang jendela layanan.** Hanya pesan pelanggan yang membuka jendela. Follow-up **hanya** dikirim di dalam jendela.
- **Tidak mengganti template.** Bila jendela tertutup, follow-up **dilewati**, bukan dikirim sebagai template (D-08 di luar lingkup).
- **Tidak mengulang** pengiriman yang gagal atau tidak pasti (tanpa retry buta).
- **Bukan balasan admin dan bukan jawaban AI:** tidak dihitung di laporan balasan admin/AI, tidak menenangkan peringatan eskalasi, dan tidak dianggap "sudah dijawab" oleh AI. Pesan ditandai **"Follow-up otomatis"** di percakapan.
- **Tidak menyentuh channel Admisi/Hotline** dan tidak mengirim ke nomor di luar daftar uji pada non-production.
- **Tidak mengubah** pembatasan harga, jadwal, tautan, atau janji waktu: teks follow-up **dilarang** memuatnya (§7).

## 7. Cara mengubah pengaturan dan teks — halaman `/follow-up` dan panel percakapan (PR B2)

Fungsi layanan (flag → izin → pekerjaan, teraudit) dipakai sejak PR B2 oleh halaman `/follow-up` (pengaturan, teks, aktivasi tim) dan panel percakapan (jeda, opt-out) lewat route API ([ADR-0048 §1](../adr/0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md)); halaman hanya terbuka bila flag menyala dan Anda punya izin. Langkah demi langkah di aplikasi: [`panduan-follow-up.md` §2 dan §4](panduan-follow-up.md). Tabel berikut merinci **apa yang dapat diatur**, fungsi yang dipanggil, izin, dan **batasnya**.

| Yang diatur | Fungsi | Izin | Batas |
|---|---|---|---|
| Jam kirim mulai/berakhir | `updateFollowUpSettings` | `followup.manage` (global) | Mulai 0–1439 menit, berakhir 1–1440, mulai < berakhir, dan berakhir − 5 menit > mulai. Bawaan 08.00–21.30 (D-59) |
| Waktu FU-1 | `updateFollowUpSettings` | `followup.manage` | 15–1320 menit setelah pesan pelanggan. Bawaan 120 (D-58) |
| Kata opt-out | `updateFollowUpSettings` | `followup.manage` | 1–30 frasa, masing-masing 2–40 karakter, unik, huruf/angka/spasi (disimpan huruf kecil tanpa tanda baca). Bawaan seperti §5 (D-61). **Sejak P115-1/2 ([ADR-0050](../adr/0050-konkurensi-simpan-pengaturan-follow-up-token-versi-dan-konfirmasi-hapus-frasa-bawaan.md)):** lewat HTTP wajib membawa `expectedVersion` (pengaturan sudah berubah ⇒ 409 `FOLLOW_UP_SETTINGS_STALE`, untuk perubahan apa pun pada keempat nilai; muat ulang), dan menghapus frasa **bawaan** wajib dikonfirmasi (`acknowledgeRemovedDefaults`; tanpa itu 409 `FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED`); penghapusan yang dikonfirmasi tercatat di audit. Panggilan layanan internal tanpa `expectedVersion` tidak diperiksa versinya dan masih menggabung per field. Teks tombol template dicocokkan dengan daftar frasa yang sama, jadi menghapus frasa bawaan juga mematikan pengenalan tombol bertuliskan itu (ADR-0050 §6 butir 8) |
| Zona waktu | **bukan di sini** | Super Admin | Mengikuti **Pengaturan Organisasi** (bawaan Asia/Jakarta); tidak dapat diubah dari pengaturan follow-up |
| Teks FU-1 / FU-2 per tim | `saveFollowUpText` | `followup.manage` | Teks baru = **versi baru** (versi lama tidak pernah berubah). Maks 400 karakter. **Dilarang**: harga/nominal, promo, **skema pembayaran (DP, uang muka, cicilan, angsuran, tenor, pelunasan)**, **kelangkaan ("tinggal 3 kursi", "sisa 5 slot", kata "terbatas") dan batas waktu ("ditutup hari ini", "hari terakhir", "deadline")**, tanggal atau hari (termasuk tanggal pendek "20/1" dan "5-1-27"), tautan, email, nomor telepon, janji waktu ("segera", "besok", "dalam 2 jam", "jam kerja", jam/pukul **termasuk yang dieja**: "jam sepuluh"), penanda isian `{…}` `[…]` `<…>`, istilah internal. "24/7", pecahan "1/2", dan kata "terbatas" ikut ditolak (positif palsu). Pesan penolakan menyebut kategori, tidak mengutip isi |
| Aktifkan/nonaktifkan tim | `setTeamFollowUpEnabled` | `followup.manage` | Mengaktifkan hanya bila **kedua teks ada dan sah**; menonaktifkan membatalkan semua jadwal aktif tim itu |
| Jeda chat | `setFollowUpPaused` | `followup.control` pada chat | Lihat §5 |
| Opt-out manual / cabut | `setFollowUpOptOut` | `followup.control` pada chat | Lihat §5 |

- **Kedua izin tidak dimiliki peran bawaan.** Super Admin memberikannya eksplisit; Super Admin sendiri selalu lolos. Selama flag mati, setiap fungsi menjawab **404 `FEATURE_DISABLED` sebelum memeriksa izin**.
- **Perubahan teks berlaku pada langkah yang belum dikirim** (teks aktif saat komit), dan teks divalidasi **dua kali** (saat disimpan dan saat akan dikirim). Sejak PR R2 (P115-4; [ADR-0051](../adr/0051-keterangan-kill-switch-di-panel-catatan-teks-berlaku-dan-bukti-uji-r2.md)) halaman `/follow-up` menulis kalimat "teks FU-n yang Anda simpan LANGSUNG berlaku …" di atas tombol simpan pada tim yang sudah diaktifkan dan aktif; rincian di [`panduan-follow-up.md`](panduan-follow-up.md) §2 butir 5.
- **Kapan perubahan berlaku (U-01).** **Waktu FU-1** dan margin akhir jam kirim berlaku untuk jadwal **BARU** (`due_at` yang sudah dihitung tidak dihitung ulang). **Jam kirim diperiksa ulang tepat sebelum kirim dengan pengaturan terbaru**, jadi perubahan jam kirim **juga memengaruhi langkah yang sudah terjadwal**: jam yang dipersempit atau digeser membuat langkah di luar jam baru **dilewati** `di_luar_jam_kirim` (tidak dihidupkan lagi).
- **Teks statis bisa basi** (harga, jadwal, dan status pendaftaran berubah). Sistem tidak memeriksa kebenaran isi dan **tidak memeriksa pernyataan status pendaftaran ("masih dibuka", "silakan daftar") atau persyaratan**; pemilik diminta tidak menuliskannya dan meninjau teks secara berkala. **Kategori lain yang tidak diperiksa:** sinonim di luar pola yang ditolak, penyamaran sengaja (huruf dipisah, angka dieja panjang di luar daftar kata), dan bahasa selain Indonesia — pemeriksa ini heuristik dan menolak yang jelas saja; teks yang lolos **bukan** jaminan bebas harga, jadwal, atau janji.
- Sistem **tidak dapat memverifikasi** bahwa tim yang diaktifkan memang Tim Admisi atau Tim Kemitraan (D-60); itu kebijakan pemegang izin.

## 8. Cara menyalakan dan menghentikan

**Menyalakan (hanya pemilik/operator — Super Admin; bukan developer):**
1. Pastikan **D-50 butir (2)** terpenuhi untuk staging; untuk production siapkan **keputusan pemilik tertulis**.
2. Pastikan channel uji **bukan** Admisi/Hotline (Kemitraan, kandidat D-03), koneksi **terverifikasi**, penerima ada di **daftar penerima uji**, dan **worker terpisah berjalan** (`npm run worker`; mode inline di proses web **tidak** menjalankan penjadwal follow-up).
3. Siapkan teks FU-1/FU-2 yang akan dipakai tim uji (diisi pemilik; tidak ada teks contoh). Halaman pengaturan baru terbuka **sesudah** flag menyala, jadi tim diisi dan diaktifkan di langkah berikutnya.
4. Nyalakan flag **`follow_up`** di halaman **Feature flag** (menu **Kill switch & flag**). Menyalakan flag **tidak** menjadwalkan apa pun untuk percakapan lama dan **tidak** mengaktifkan tim mana pun; sesudahnya pemegang `followup.manage` mengisi teks dan mengaktifkan tim uji lewat halaman `/follow-up` (PR B2). Jadwal pertama lahir dari balasan AI berikutnya pada percakapan yang dipegang tim yang sudah aktif.

**Menghentikan (segera, tanpa kode):**
- **Kill switch** (menu **Kill switch & flag**): global, per channel, per fitur **`follow_up`**, atau per chat. Diperiksa tepat sebelum kirim; **tidak pernah menyala kembali sendiri** dan jadwal yang terkena **tidak dihidupkan lagi** setelah dilepas. Sejak PR R2 (P115-3) panel percakapan juga menulis kill switch yang **sedang** menyala untuk chat itu (global, channel, fitur follow-up, chat) saat dimuat, atau "tidak dapat diperiksa" bila pembacaannya gagal (bukan "menyala"); lihat [`panduan-follow-up.md`](panduan-follow-up.md) §5.
- **Matikan flag `follow_up`:** semua jadwal aktif dibatalkan (`flag_dimatikan`) pada siklus worker berikutnya (sekitar satu menit); tidak ada pengiriman baru. Bila pada siklus itu flag **gagal dibaca** (galat basis data), siklus dilewati tanpa membatalkan apa pun dan **tanpa mengirim**, lalu dicoba lagi pada siklus berikutnya.
- **Jeda per chat** atau **nonaktifkan tim** untuk cakupan yang lebih sempit.
- **AI Off** pada satu percakapan menghentikan follow-up percakapan itu. **Jangan mengandalkan** pengaturan AI (flag `ai_answers`, agent dinonaktifkan, penempatan agent dicabut, kill switch fitur `ai_reply`): semuanya **tidak** menghentikan follow-up yang sudah terjadwal (§2; **Diputuskan D-65** untuk `ai_answers` dan `ai_reply`, sedangkan agent dinonaktifkan dan penempatan dicabut mengikuti perilaku kode). Pelanggan yang membalas follow-up saat balasan AI mati harus dijawab admin.
- Ketiganya berlaku untuk pemeriksaan berikutnya; satu pengiriman yang **tepat sedang** berada di celah antara pemeriksaan terakhir dan panggilan ke Meta (milidetik sampai beberapa detik) **tidak dapat dihentikan** (batas jujur ADR-0046 §9).

## 9. Pemecahan masalah

| Gejala | Kemungkinan penyebab | Tindakan |
|---|---|---|
| Tidak ada follow-up sama sekali | Flag `follow_up` mati; tim belum diaktifkan atau teks belum lengkap; worker terpisah tidak berjalan; AI tidak Aktif pada percakapan itu; channel operasional; chat dijeda/opt-out; kill switch menyala | Periksa satu per satu (§2 dan §8). Hasil "tidak ada jadwal" **tidak tercatat**, jadi periksa syaratnya langsung |
| Percakapan yang dibalas admin tidak mendapat follow-up | Balasan admin mematikan AI (§2 butir 3) | Sesuai keputusan **D-63** (rilis pertama: follow-up hanya sesudah balasan AI) |
| Jadwal ada tetapi langkah **Dilewati** | Lihat alasan (§4.2): jam kirim, jendela tertutup, terlambat, teks, koneksi, penerima | Perbaiki penyebabnya; langkah yang sudah dilewati **tidak diulang** |
| Jadwal **Batal** padahal tidak ada kejadian | Mungkin pelanggan mengirim pesan (termasuk reaksi/stiker) atau kill switch pernah menyala sesaat walau sudah dilepas. **Galat baca flag sesaat TIDAK lagi membatalkan jadwal** (siklus dilewati, titik komit menunda, langkah tepat sebelum kirim dilewati `flag_tidak_terbaca`) | Lihat alasan di audit `follow_up.cancelled`; jadwal baru lahir dari balasan AI berikutnya |
| Follow-up terkirim ke pelanggan yang baru saja membalas atau menulis "stop" | Webhook pelanggan sudah diterima tetapi belum menjadi pesan di aplikasi (antrean masuk): event yang sedang diproses worker lain, dikarantina, atau menunggu ulang setelah gagal tidak terlihat oleh pemeriksaan kirim; antrean masuk dikuras hanya sebelum klaim | Tandai opt-out manual bila pelanggan meminta berhenti; periksa audit/event masuk. Batas jujur [ADR-0046 §9.1 butir 14](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md) |
| Opt-out sudah dicabut tetapi tidak ada jadwal baru | Jadwal baru hanya lahir dari balasan AI berikutnya; bila ada pesan "stop" **baru** sesudah pencabutan, opt-out tercatat lagi | Periksa pesan pelanggan sesudah waktu pencabutan; tanda "perlu ditinjau" yang masih terpasang juga menghalangi jadwal baru |
| FU-2 hilang pada zona ber-DST | Jam kirim mencakup jam peralihan DST (batas §1) | Hindari jam kirim yang melintasi peralihan DST; bawaan Asia/Jakarta tidak terkena |
| Percakapan bertanda **perlu ditinjau** dengan alasan `follow_up_gagal` / `follow_up_belum_pasti` | Pengiriman follow-up ditolak/gagal atau hasilnya tidak pasti; **tidak ada retry** | Periksa status pesan di percakapan lalu tandai sudah ditinjau. Hasil tidak pasti dapat direkonsiliasi (atau diselesaikan manual oleh pemegang izin `integration.test`) |
| Pesan follow-up terkirim dua kali | Tidak diharapkan: kunci idempotensi `fu-<id langkah>` dan satu worker per langkah | **Laporkan sebagai temuan kritis** dengan id langkah (tanpa isi chat) |
| Teks tidak dapat disimpan | Teks melanggar kategori larangan (§7) atau lebih dari 400 karakter | Perbaiki isi teks; pesan menyebut kategorinya |
| Tim tidak dapat diaktifkan | Teks FU-1 atau FU-2 belum ada/tidak sah, atau tim nonaktif | Lengkapi teks yang dimaksud |
| Pelanggan meminta berhenti tetapi tetap dapat follow-up | Pesannya tidak cocok daftar sempit (§5; batas lengkap di sana) | Admin menandai opt-out manual pada chat itu; tambahkan frasa yang sering dipakai lewat pengaturan opt-out |
| Follow-up tetap terkirim padahal AI sudah dimatikan lewat pengaturan | Konfigurasi AI tidak diperiksa follow-up (§2) | Gunakan AI Off, kill switch/flag `follow_up`, jeda chat, atau nonaktifkan tim |

**Melihat keadaan (baca-saja).** Sejak PR B2 keadaan jadwal terlihat di **panel Follow-up otomatis** pada percakapan dan lewat filter inbox ("Follow-up terjadwal", "Opt-out follow-up"); cadangannya halaman **Audit** (izin `audit.view`; aksi `follow_up.*`, tanpa isi chat) atau, oleh operator database, kueri baca-saja berikut (tidak memuat isi pesan):

```sql
-- Jadwal aktif dan langkahnya
SELECT s.conversation_id, st.step, st.status, st.due_at, st.reason, s.cancel_reason
FROM follow_up_schedules s JOIN follow_up_steps st ON st.schedule_id = s.id
ORDER BY s.created_at DESC LIMIT 50;
```

## 10. Batas jujur dan uji nyata

Seluruh perilaku di atas **Terbukti simulasi (Meta tiruan); belum terbukti nyata**; **belum ada uji dengan Meta atau nomor uji**. Yang perlu dibuktikan pemilik/operator **setelah** D-50 butir (2) (daftar lengkap: ADR-0046 §12 dan ADR-0047 §12): FU-1 terkirim pada jam yang dihitung ke nomor uji; pelanggan membalas ⇒ jadwal batal; AI Off ⇒ tidak ada follow-up; kill switch ⇒ tidak ada follow-up dan tidak hidup kembali; balasan dari HP ⇒ batal; zona waktu server nyata; perilaku Meta untuk teks bebas di dalam jendela; opt-out "stop". Granularitas penjadwal sekitar **60 detik**; margin 5 menit dan toleransi 60 menit adalah **ASUMSI**. Hasil uji nyata dicatat pemilik/operator; developer tidak menjalankan dan tidak mengisinya.

**Batas jujur yang perlu diketahui sebelum menyalakan** (rincian: [ADR-0046 §9.1 butir 14–20](../adr/0046-penjadwal-follow-up-aturan-waktu-pembatalan-dan-pemeriksaan-ulang.md), [ADR-0047 §11](../adr/0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md)): (1) **antrean masuk**: balasan pelanggan yang belum menjadi pesan di aplikasi dapat tidak terlihat saat kirim (sisa celah setelah antrean dikuras sebelum klaim); (2) **jam**: kill switch ditulis dengan jam aplikasi, jadwal dengan jam basis data (awal transaksi) — bila jam keduanya berselisih besar, kill switch yang sudah dilepas bisa tidak terdeteksi; (3) **DST**: jam kirim yang melintasi peralihan DST pada zona ber-DST tidak didukung penuh; (4) **konfigurasi AI** tidak menghentikan follow-up (§2); (5) **deteksi "stop" sempit** dan **validasi isi teks heuristik** (§5, §7); (6) **urutan kunci** antar-transaksi dirancang searah tetapi bukan jaminan "tanpa deadlock" yang dibuktikan; (7) **migrasi** menambah dua CHECK pada tabel `messages` dengan pemindaian penuh, tidak diukur (lihat [`perubahan-database.md`](perubahan-database.md)); (8) **izin follow-up** `followup.manage` dan `followup.control`: keadaan B1 = belum bertanda; **sejak PR B2 bertanda "Fitur belum menyala" di UI peran selama flag mati** (hanya penanda; bukan bukti fitur terbukti nyata).
