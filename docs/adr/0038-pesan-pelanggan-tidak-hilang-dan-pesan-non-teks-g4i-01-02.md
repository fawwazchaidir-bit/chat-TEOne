# ADR-0038 — Pesan pelanggan tidak boleh hilang saat AI menyusun jawaban (G4I-01) dan penanganan pesan non-teks (G4I-02, D-51)

- **Status:** Diterima untuk implementasi (24 Des 2026; Paket 1a perbaikan temuan Tinggi Gate 4); menunggu audit independen sebelum merge. Bukti = **terbukti simulasi** (provider tiruan, mock Graph, database nyata). Perilaku pada WhatsApp/provider AI sungguhan **belum diuji** (U27 dan U28 di `docs/tahap-4/rencana-uji-nyata-gate-4.md`, dijalankan pemilik/operator).
- **Pemicu:** audit independen Gate 4 di sesi terpisah (`docs/gates/audit-gate-4-sesi-terpisah-2026-12-24.md` §2.1 dan §6): **G4I-01** (pesan 2 yang masuk saat model menjawab pesan 1 berakhir `dibatalkan` / `sudah_dijawab`, 0 eskalasi, 0 penanda) dan **G4I-02** (foto, suara, stiker, reaksi memicu balasan AI yang tidak tahu isinya).
- **Mengubah kontrak yang dibekukan (AGENTS.md §6):** **tidak ada**. Kontrak #3 (event masuk), #4 (status AI berversi), #5 (kirim keluar idempoten, tanpa retry buta), #6 (pemeriksaan ulang sebelum kirim otomatis), dan #7 (kill switch) tetap; perubahan **menambah** pemeriksaan di titik yang sudah ada dan satu alasan eskalasi. Tahap 4 sudah LANJUT TERBATAS (D-50, D-52), jadi regresi penuh dijalankan (laporan di deskripsi PR).
- **Keputusan yang dipakai:** **D-51** (pemilik, 24 Des 2026: reaksi dan stiker diabaikan; lampiran dieskalasi oleh kode dengan alasan `lampiran`), **D-43** (pesan beruntun dijawab sekali), **D-30** (pesan pengantar per alasan), **D-26** (penanda "perlu ditinjau"), AGENTS §8 (pembatasan ditegakkan aplikasi; isi media tidak dikirim ke provider AI). Tidak ada ASUMSI baru dari pemilik. Satu nilai teknis pembangun: `MAX_SUPERSEDED_BEFORE_REVIEW = 5` (§3.4), bukan keputusan bisnis.

## 1. Akar masalah (dari kode; tanpa menebak)
**G4I-01.** Tiga fakta bekerja bersama:
1. `checkPreconditions` (`ai-reply.ts`) menganggap **pesan keluar apa pun yang lebih baru** daripada pesan pemicu sebagai jawabannya (`sudah_dijawab`). Balasan AI dicatat di titik komit, **sesudah** model selesai, jadi pesan yang masuk selama model berjalan mendapat `received_at` lebih awal daripada balasan itu.
2. Pemeriksaan "ada pesan pelanggan yang lebih baru" di titik komit hanya berlaku untuk gerbang D-48 (`if (d.gate)`). Untuk job biasa, jawaban basi (yang tidak memuat pesan 2) tetap terkirim.
3. Akibatnya urutan: jawaban pesan 1 terkirim → job pesan 2 melihat balasan itu "lebih baru" → `sudah_dijawab`. Model dipanggil 0 kali untuk pesan 2; tidak ada eskalasi, tidak ada penanda.

Ada juga celah tersembunyi pada **urutan konteks**: `buildContext` mengurutkan menurut `received_at`, sehingga balasan yang dicatat sesudah pesan 2 tampil **sesudah** pesan 2 dan giliran terakhir yang dilihat model adalah balasan AI sendiri (pesan yang menunggu jawaban tidak terdeteksi, termasuk oleh `pendingCustomerTexts` untuk penegakan keluhan U7-01).

**G4I-02.** `buildContext` hanya memuat `type = 'text'`, dan `createAiReplyJob` tidak membedakan jenis pesan. Pesan non-teks membuat job; model hanya melihat teks sebelumnya. Reaksi dan stiker pun membuat job.

## 2. Invarian yang dijamin kode
> Setiap pesan pelanggan yang layak diproses berakhir di **tepat satu** keadaan yang dapat dibuktikan:
> 1. **dijawab** oleh balasan AI yang **konteksnya memuat pesan itu**;
> 2. **dieskalasi**;
> 3. **ditahan atau ditandai "perlu ditinjau"**;
> 4. **dibatalkan karena tindakan manusia yang sah** (ambil alih, balasan admin atau echo, AI Off, kill switch), dengan alasan tercatat.
>
> "Sudah dijawab" oleh balasan yang **tidak pernah melihat** pesan itu **tidak sah**.

Diuji sebagai tes invarian (`tahap4-g4i-01-02-pesan-tak-hilang.test.ts`): 5 rangkaian terencana dan 8 rangkaian acak berbenih (PRNG LCG deterministik, mudah diulang auditor) menyuntikkan pesan (teks, permintaan manusia, keluhan, foto, stiker, reaksi) **sebelum** job berjalan atau **selama model panggilan ke-n**, menjalankan semua job sampai habis, lalu memeriksa bahwa tiap pesan layak berakhir di salah satu keadaan di atas dan tidak ada job tertinggal `menunggu`/`diproses`.

## 3. Keputusan G4I-01 (kombinasi dua arah; keduanya dipakai)

### 3.1 Cakupan jawaban (`coverageMessageId`)
- `buildContext` mengembalikan `coverageMessageId` = pesan pelanggan **terakhir yang ada di giliran konteks model**.
- Titik komit menulisnya ke `automation_jobs.payload` **dalam transaksi yang sama** dengan pencatatan balasan (`payload || {"coverageMessageId": …}`) dan ke audit `ai_reply.committed`. Tanpa migrasi (kolom `payload` jsonb sudah ada).
- `checkPreconditions`: balasan AI yang lebih baru daripada pesan pemicu hanya dihitung "menjawab" bila `coverage ≥ pesan pemicu` (dibandingkan sebagai pasangan `(received_at, id)` di SQL, presisi mikrodetik). Balasan **tanpa** catatan cakupan (data sebelum perbaikan, pengantar eskalasi, teks gerbang lama) tetap dianggap menjawab: perilaku lama tidak berubah.
- Pesan keluar admin/echo (`te_one`, `whatsapp_business_app`) yang **mana pun** lebih baru daripada pesan pemicu → `admin_sudah_membalas` (sebelumnya hanya yang terbaru yang diperiksa; kini tidak tertutup oleh balasan AI yang lebih akhir).

### 3.2 Pemeriksaan pesan baru di titik komit untuk **semua** job
- Di titik komit (transaksi, percakapan terkunci) kode memeriksa adakah pesan pelanggan **yang bisa dijawab, layak, dan lebih baru** daripada pesan pemicu **dan** daripada `coverageMessageId`. Bila ada → `digantikan_pesan_baru`, tidak ada yang dikirim; job pesan terbaru (berurutan per percakapan) menjawab atau mengeskalasi dengan konteks lengkap. Konsisten dengan D-43. Pemeriksaan pra-model yang sudah ada memakai fungsi yang sama.
- **Titik komit juga menilai ulang rentetan yang menunggu** (`loadPendingBurst`, percakapan terkunci). "Cakupan" hanya menjamin pesan **teks** yang ada di konteks model; lampiran yang bertanggal di antara pesan teks tetapi baru terlihat sesudah pemeriksaan pra-model (ingest yang mulai lebih dulu, commit belakangan) tidak pernah dilihat model. Bila rentetan memuat lampiran (atau pemicunya lampiran), jawaban model dibuang dan KODE meneruskan dengan alasan `lampiran` (audit `titik: "komit"`).
- **Hanya pesan yang bisa dijawab dan layak** (`classifyInbound` + `evaluateEligibility`) yang menggantikan job. SQL (`answerableCustomerMessage`) hanyalah **prasaring** (superset); penentu akhir adalah `classifyInbound` di TS, karena `btrim` PostgreSQL hanya memangkas spasi U+0020 sedangkan `String.trim()` JS juga memangkas `\n`, `\t`, NBSP, dst. (temuan tinjauan; diuji dengan lima isi teks spasi-putih). Reaksi, stiker, teks kosong, history, dan pesan tidak layak (waktu tidak terbukti, terlalu lama, sebelum batas aktivasi) **tidak** menggantikan: pesan-pesan itu tidak akan punya job sendiri (sudah ditandai tinjau di ingest), sehingga menggantikan job karenanya akan menghilangkan pesan yang layak. Sebelum perbaikan, pemeriksaan pra-model menganggap pesan apa pun lebih baru sebagai pengganti (celah yang sama).

### 3.3 Urutan konteks logis (`conversation-window.ts`)
Balasan AI ditempatkan **tepat sesudah pesan yang dicakupnya** (`COALESCE(cakupan.received_at, received_at)`), bukan menurut waktu pencatatannya. Pesan pelanggan yang tidak dicakup tampil sesudahnya dan menjadi giliran terakhir yang dijawab model. Ini menutup **kondisi balapan**: transaksi ingest pesan 2 mulai lebih dulu daripada transaksi titik komit tetapi commit sesudahnya, sehingga pesan 2 tidak terlihat oleh pemeriksaan titik komit namun `received_at`-nya lebih awal daripada balasan. Tes memeriksa kondisi tersimpan itu langsung (waktu terima pesan 2 digeser ke antara pesan 1 dan balasan): job 2 tidak dibatalkan `sudah_dijawab`, model menerima urutan `user, assistant, user`.

### 3.4 Anti-kelaparan
Pesan yang terus datang selama model berjalan menggantikan jawaban terus-menerus (setiap hasil model dibuang). Setelah `MAX_SUPERSEDED_BEFORE_REVIEW = 5` penggantian beruntun tanpa balasan AI/admin di antaranya, percakapan ditandai **"perlu ditinjau"** dengan alasan `pesan_beruntun_berulang` (tanda lain yang sudah ada **tidak ditimpa**; status AI **tidak** berubah; hanya bila AI Aktif). Rantai job tetap berjalan: begitu pesan berhenti, satu jawaban memuat semuanya. Teks penanda di inbox: "Pelanggan terus mengirim pesan sehingga jawaban AI berulang kali ditunda…". Angka 5 adalah nilai teknis pembangun; bila pemilik ingin angka lain, ubah satu konstanta.
Batas yang diketahui: penggantian **pra-model** (pesan baru dalam jeda 30 detik, D-43) ikut terhitung, jadi pelanggan yang mengetik ≥ 6 pesan pendek berjeda < 30 detik tanpa jawaban juga ditandai. Itu disengaja (admin sebaiknya melihat percakapan seperti itu), tetapi dapat menambah penanda di inbox.

## 4. Keputusan G4I-02 / D-51
Penggolongan satu sumber kebenaran (`inbound-kind.ts`), dipakai oleh pembuatan job, pemeriksaan pesan baru, dan penentuan keluaran:

| Jenis (dari `raw_type`, bukan hanya `type`) | Perilaku |
|---|---|
| `reaction`, `sticker` | **Tidak membuat job** (`createAiReplyJob` → `reaksi_atau_stiker`), tidak menggantikan job lain, tidak ditandai tinjau karena umur oleh jalur AI. Penanganan unread/inbox/penandaan umur di ingest Tahap 3 **tidak diubah** (D-51). Bila `ai_answers` menyala, jalur simulasi lama (`ai_simulation`) juga tidak dipicu untuk pesan ini; bila **hanya** `ai_simulation` yang menyala (tanpa `ai_answers`), perilaku Tahap 3 tidak diubah (bukan jalur AI). |
| teks kosong/spasi | Sama: tidak membuat job (`teks_kosong`) dan tidak menggantikan job. Tidak ada kasus nyata dari Meta; ditetapkan agar invarian tidak bergantung pada kebetulan. |
| `text` berisi | Jalur model biasa. |
| baris history (masuk **maupun keluar**) | **Dilewati** saat menentukan rentetan yang menunggu: baris history memakai waktu sinkronisasi dan tidak menutup atau menggeser rentetan (kontrak inti #3). Tanpa ini, satu baris history keluar yang bertanggal sesudah foto dapat memutus rentetan dan foto lolos ke model (temuan tinjauan F1; diuji F1 dan F1b). |
| selainnya: `image`, `document`, `audio`, `video`, `location`, `contacts`, interaktif, jenis tak dikenal, atau tanpa `raw_type` selain teks | **Lampiran**: sebelum model dipanggil dan **sebelum cek batas biaya** (meneruskan tidak memakan biaya AI) kode memanggil `holdForAdmin(job, "lampiran")` → `escalateFromJob`: AI Off alasan eskalasi (berversi, teraudit), routing ke tim sesuai pemetaan `lampiran` (bila tidak ada: tim `default`), ringkasan, dan **satu** pesan pengantar. Ringkasan: `catatan` memuat **jenis** kiriman; kolom "Pertanyaan terakhir" memuat **keterangan** media bila ada (terlihat staf tim, tersimpan di `ai_escalations.summary`; **bukan** audit dan **bukan** provider AI). Dikunci tes agar perilakunya eksplisit. |

- **Fail-closed:** bila **pemicu** job adalah lampiran, job selalu meneruskan, juga ketika penelusuran rentetan tidak menemukannya (lapis kedua di pra-model dan di titik komit).
- **Pengantar** (`INTRO_DEFAULT.lampiran`; dapat diubah pemilik per agent lewat `eskalasi[].pesan`, kini juga lewat **kolom teks di form agent**; sebelumnya form agent hanya menulis `{alasan, timId}` dan **membuang** `pesan` yang sudah ada saat disimpan; diperbaiki lewat `eskalasiToForm`/`eskalasiFromForm`, diuji bolak-balik): "Terima kasih, Bapak/Ibu 🙏 Kiriman Bapak/Ibu kami teruskan ke tim {tim} untuk dicek." Tetap melewati kill switch, status AI, jendela layanan, umur pesan, dan daftar penerima uji (kontrak #6, #7) di `sendIntro`.
- **Rentetan beruntun (D-43):** yang dinilai adalah rentetan pesan pelanggan yang menunggu jawaban pada urutan logis (`loadPendingBurst`). Bila **memuat** lampiran yang layak, aturan lampiran berlaku, baik lampiran itu pemicu maupun bukan. Ini lebih ketat daripada pembacaan sempit "pemicunya media" dan dipilih sengaja: foto yang disusul teks ("mohon dicek ya") tidak boleh hilang karena job foto digantikan job teks. Lampiran yang tidak layak (history, sebelum batas aktivasi, terlalu lama) tidak dihitung.
- **Alasan `lampiran` hanya ditetapkan kode.** `MODEL_ESCALATION_REASONS` (tanpa `lampiran`) dipakai untuk menu alasan di prompt dan penyaring keluaran model; jawaban model yang menyebut `lampiran` dibaca `tidak_dikenal`. Alasan ditambahkan ke `ESCALATION_REASONS`, `REASON_LABEL`, `INTRO_DEFAULT`, dan otomatis muncul di form pemetaan eskalasi agent (yang membaca daftar itu) serta ringkasan.
- **Migrasi `0022_tahap4_alasan_lampiran`:** hanya melonggarkan CHECK `ai_escalations_reason` (tambah `'lampiran'`; semua nilai lama tetap sah). Expand-only, diuji pada DB kosong dan snapshot 0000–0021 berisi eskalasi (`tahap4-g4i-migrasi-0022.test.ts`). CHECK `org_settings_escalation_notify_reasons` **tidak diubah**: notifikasi staf D-42 untuk `lampiran` bukan bagian D-51 (lihat §6).
- **Privasi (AGENTS §8, §9):** isi media tidak dikirim ke provider AI (model tidak dipanggil); keterangan media tetap tersimpan seperti sebelumnya; audit `automation.job_held` memuat jenis (`lampiran: ["foto"]`), bukan isi atau keterangan.
- **Tambahan P108-4 (27 Des 2026):** `messages.body` pesan `button`/`interactive` (tombol balasan cepat template, balasan interaktif) kini berisi **teks tombol** supaya permintaan berhenti dapat dikenali follow-up (ADR-0047 §3b), sedangkan klasifikasi di atas **tidak berubah**: tombol tetap `lampiran` dan teksnya tidak pernah menjadi masukan model.

## 5. Asersi/tes lama yang berubah
Tidak ada tes dihapus, di-skip, atau dilemahkan. Perubahan asersi:
1. `tahap5-migration.test.ts`: asersi "dua entri jurnal terakhir adalah 0020 dan 0021" (`.at(-2)`/`.at(-1)`) diganti penambatan pada **indeks** (`entries[20]`, `entries[21]`), karena migrasi 0022 kini entri terakhir. Kekuatan asersi sama (0020 dan 0021 tetap harus ada di posisinya, urutan tanpa celah tetap diperiksa).
2. `tahap2-migration-retention.test.ts`: daftar tag jurnal bertambah `0022_tahap4_alasan_lampiran` (daftar itu memang dirancang bertambah setiap migrasi, seperti 0020–0021 pada Tahap 5).
3. 88 tes `tahap4-ai-reply.test.ts` dan seluruh tes AI lain **tidak diubah** dan tetap lulus; khususnya "sudah dijawab (AI) setelah pesan pemicu" tetap berlaku untuk balasan tanpa catatan cakupan. Tes struktural simulator (`tahap4-simulator-units.test.ts`, bentuk `return buildContextFromTurns(...)`) **tidak dilonggarkan**: cakupan dibawa sebagai properti bersimbol pada array `turns`, sehingga bentuk pemanggilan tetap sama.
4. `newerAnswerableExists` diekspor dari `ai-reply.ts` (bukan dari barrel `automation`) hanya agar semantik acuannya diuji langsung.

## 6. Batas jujur dan yang tidak dikerjakan
- **Terbukti simulasi saja.** Waktu proses model nyata (p50 ±4 dtk, p95 ±7,5 dtk pada bukti 8 Des) menentukan seberapa sering celah G4I-01 terbuka; perbaikan tidak mengubah latensi. **U27** mungkin tidak dapat dipicu andal dengan tangan (jendela beberapa detik); bila demikian dicatat "belum dapat diuji nyata".
- **Hasil model yang dibuang** tetap memakai biaya (satu panggilan model per penggantian) dan masuk hitungan batas biaya dan batas balasan per jam (D-29 menghitung balasan terkirim, bukan panggilan). Tidak ada batas khusus selain anti-kelaparan §3.4.
- **Pesan yang masuk sesudah titik komit tetapi sebelum Meta menerima kirim** tetap normal: balasan sudah terkirim, pesan baru dijawab oleh job berikutnya.
- **Notifikasi staf (D-42) untuk `lampiran`:** tidak termasuk D-51 dan tidak ditambahkan (pengantar ke pelanggan dan routing tim sudah berlaku). Bila pemilik menginginkannya, perlu perubahan CHECK `org_settings_escalation_notify_reasons`.
- **Reaksi yang berisi teks lain / pesan interaktif** diperlakukan sebagai lampiran (jenis belum didukung) menurut D-51 butir 2; tidak ada penguraian isi tombol.
- **Pertanyaan untuk pemilik (tidak diputuskan developer):** pesan **sistem** Meta (`system`, mis. pelanggan mengganti nomor; `request_welcome`) bukan kiriman pelanggan, tetapi `raw_type`-nya tidak dikenal sehingga, menurut D-51 butir 2 ("jenis yang belum didukung"), ikut digolongkan lampiran: AI Off, pesan dirutekan ke tim, dan pelanggan menerima pengantar "kiriman Bapak/Ibu kami teruskan…". Bila pemilik ingin mengecualikannya, cukup menambahkan `system` dan `request_welcome` ke `IGNORED_RAW_TYPES` (dan baris tes) setelah keputusan baru/revisi D-51.
- **Indeks `automation_jobs.outbound_message_id`:** pemeriksaan "sudah dijawab" dan urutan konteks memakai join ke kolom ini tanpa indeks; volume saat ini kecil (satu percakapan per kueri, ≤ 50 baris). Bila volume job tumbuh (Tahap 6), tambahkan indeks lewat migrasi expand-only tersendiri.
- **Tingkat bukti nyata U27:** pemeliharaan worker berjalan tiap 60 detik (`MAINTENANCE_INTERVAL_MS`), jadi job pesan 1 mulai pada 30–90 detik setelah pesan, bukan beberapa detik setelah 30; jendela model ±4–8 detik pada siklus 60 detik membuat peluang "kena" tanpa pengetahuan fase kecil (≈ 10% per percobaan). Hasil paling mungkin: "belum dapat diuji nyata" (lihat rencana uji).
- **G4I-05** (permintaan manusia/lead B2B hanya bila model memutuskan) dan **G4I-07** (tanda tinjau untuk job gagal/dibatalkan kill switch) berada di Paket 2 dan **tidak** diselesaikan di sini. Pesan 2 pada U27 dieskalasi karena **model** memutuskannya; penegakan oleh kode ada di G4I-05.
- **Kill switch / AI Off / jendela tertutup** yang membatalkan job lampiran sebelum eskalasi: pesan lampiran tidak diteruskan dan tidak ditandai (keadaan 4 dengan alasan tercatat). Penandaan tinjau untuk kasus itu adalah G4I-07 (Paket 2).

## 7. Perlu uji ulang nyata di staging (bukan oleh developer)
U27 dan U28 (Kelompok K pada rencana uji, revisi 7), dijalankan bersama U11, U12, U12c, U13, U18 sebelum follow-up Tahap 6 dinyalakan di staging (D-50 butir 2). Prasyarat **P20**: image staging memuat migrasi 0022.

## Tambahan 26 Desember 2026 (D-57, revisi D-51)
**Keputusan pemilik D-57 (26 Des 2026):** pesan WhatsApp bertipe `system` (mis. pelanggan mengganti nomor) dan `request_welcome` **diabaikan AI**: tanpa job, tanpa balasan, status AI tetap aktif, **tidak** dieskalasi sebagai `lampiran`. Pesan tetap tercatat apa adanya. Butir lain D-51 tidak berubah (reaksi/stiker diabaikan; foto/dokumen/video/suara/lokasi/kontak/`unsupported` ⇒ eskalasi `lampiran` oleh kode tanpa panggilan model). Ini menjawab "Pertanyaan untuk pemilik" di §6 dan audit ulang Gate 4 (26 Des 2026) §8 butir 4. Rujukan baris D-57 di `docs/decisions.md` dicatat lewat PR tersendiri.

### Perilaku sebelum
`system`/`request_welcome` tiba lewat jalur webhook yang **sama** dengan pesan biasa (`field = messages`, `messages[]`), dinormalisasi menjadi event `message` dengan `type = unsupported` dan `raw_type` = nilai `type` Meta, lalu diperlakukan sebagai pesan pelanggan biasa: `unread_eligible = true`, `last_customer_message_at` diperbarui (jendela layanan dibuka/diperpanjang), event outbox dipancarkan (job AI, label otomatis), dan `classifyInbound` menggolongkannya `lampiran` ⇒ AI Off, routing ke tim, pengantar "Kiriman Bapak/Ibu kami teruskan…" terkirim.

### Perilaku sesudah
1. **Satu sumber daftar:** `PLATFORM_NOTICE_RAW_TYPES = ["system", "request_welcome"]` dan `isPlatformNotice()` di `whatsapp-adapter/normalize.ts` (logika bentuk Meta tetap di adapter). Normalizer **tidak berubah** perilakunya: pesan tetap event `message` (tidak dikarantina).
2. **Ingest (`conversations-messages/ingest.ts`):** pesan disimpan apa adanya (`type = unsupported`, `raw_type` asli, `source = pelanggan`, isi null) dengan `unread_eligible = false`; hanya `last_message_at` (urutan tampilan) yang digeser; **`last_customer_message_at` tidak diubah**; **tidak ada** event outbox (sehingga tidak ada job AI, label otomatis, atau pemicu follow-up), tidak ada penanda tinjau (`urutan_tidak_pasti`/`pesan_terlambat`), status AI tidak disentuh. Duplikat tetap tanpa efek (UNIQUE `provider_message_id`, sama seperti pesan lain).
3. **Penggolongan AI (`automation/inbound-kind.ts`):** `IGNORED_RAW_TYPES` = reaksi, stiker, **dan** `PLATFORM_NOTICE_RAW_TYPES` ⇒ `classifyInbound` = `abaikan`. Akibatnya juga pada data lama/event outbox lama: `createAiReplyJob` tidak membuat job (alasan baru yang jelas: `pemberitahuan_platform`), pesan ini tidak menggantikan job lain, tidak dihitung dalam rentetan (`loadPendingBurst`), dan tidak pernah masuk konteks model (konteks hanya teks berisi). Prasaring SQL `answerableCustomerMessage` ikut diperbarui (paritas TS↔SQL).
4. **Ringkasan eskalasi (`automation/escalation.ts`):** "Pertanyaan terakhir" melewati pemberitahuan platform, agar teks pelanggan yang sebenarnya tidak tergeser oleh baris berisi null.

### Keputusan unread dan jendela layanan (keputusan teknis developer, konservatif)
- **Jendela layanan 24 jam: TIDAK dibuka dan TIDAK diperpanjang.** Dokumentasi/fixture Meta di repo tidak menyatakan bahwa `system` atau `request_welcome` membuka customer service window; AGENTS §7 menuntut jendela yang dapat dibuktikan. **ASUMSI (D-57/ADR-0038):** bila dokumentasi Meta terbaru menyatakan `request_welcome` membuka jendela, perubahan itu perlu keputusan dan PR tersendiri. Dampak asumsi ini: tidak ada (AI tidak membalas pesan ini; admin tetap dapat memakai template di luar jendela).
- **Unread: TIDAK bertambah** (`unread_eligible = false`), karena bukan pesan dari pelanggan (D-16 menghitung pesan pelanggan langsung). Pesan tetap terlihat di riwayat percakapan. Baris lama yang sudah tersimpan sebelum perubahan ini tidak diubah (tanpa migrasi data; hanya lingkungan non-production).
- **Label/follow-up: tidak dipicu** (tanpa event outbox; kontrak inti #3 tidak berubah, hanya sumber event yang dipersempit).
- **Atribusi iklan (`referral`):** pemberitahuan platform tidak menulis `lead_sources`. Bentuk `referral` pada `request_welcome` tidak terdokumentasi di repo; tidak ditebak.

### Asumsi bentuk payload
- Dikenali dari **`type` saja** (tidak peka huruf besar/kecil). Field lain (objek `system`, `new_wa_id`, dsb.) **tidak dibaca**: bentuknya tidak terdokumentasi di repo dan belum teramati pada akun nyata. Pengenal pengirim tetap dari `from`/`user_id` seperti pesan lain; **identitas kontak tidak diubah/digabung** berdasarkan pemberitahuan ganti nomor (kontrak inti #2 tidak berubah; tindak lanjut ganti nomor, bila diperlukan, butuh keputusan tersendiri).
- Fixture tes memakai payload sintetis bertanda CONTOH.

### Asersi/tes lama yang berubah
Tidak ada asersi lama yang mengunci "`system` = lampiran" (sebelumnya tidak ada tes untuk `system`/`request_welcome`), sehingga **tidak ada asersi yang dibalik**. Tidak ada tes dihapus, di-skip, atau dilemahkan. Tes ditambah (`@tahap-4`):
- `tests/unit/tahap4-g4i-02-units.test.ts`: 3 kasus `classifyInbound` (`system`, `request_welcome`, `SYSTEM`) ⇒ `abaikan`.
- `tests/integration/tahap4-d57-pemberitahuan-platform.test.ts` (12 tes; pipeline webhook/DB/outbox/runner asli, Meta mock lokal, model tiruan): normalizer; `system` dan `request_welcome` ⇒ 0 job, 0 kiriman, model 0 kali, AI aktif, 0 eskalasi, pesan tercatat, unread tidak bertambah, jendela tidak dibuka, 0 event outbox; tidak memperpanjang jendela sesudah teks; rentetan teks lalu `system` ⇒ satu jawaban; masuk selama model berjalan ⇒ tidak menggantikan; webhook duplikat; "Pertanyaan terakhir" eskalasi; regresi D-51 (stiker/reaksi diabaikan; foto/suara/`unsupported` tetap `lampiran`, model 0 kali, juga bila didahului `system`).
- Tanpa perubahan kode tes-tes ini gagal 9 dari 12 (diverifikasi lokal), jadi tes benar-benar mengunci perubahan.

### Status
**Terbukti simulasi** (lokal/CI). Belum teramati pada payload `system`/`request_welcome` nyata dari Meta; perlu dicek pada nomor uji bila muncul. Tanpa migrasi; kontrak inti §6 tidak berubah.
