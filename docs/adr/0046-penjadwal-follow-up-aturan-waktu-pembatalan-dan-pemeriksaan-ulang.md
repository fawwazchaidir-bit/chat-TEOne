# ADR-0046 — Penjadwal follow-up FU-1/FU-2: model data, aturan waktu, pembatalan, dan pemeriksaan ulang (Tahap 6, PR B1)

- **Status:** **Dibuat** (27 Des 2026; Tahap 6 PR B1); belum di-merge dan menunggu audit independen. Status fitur menurut AGENTS.md §4: **Dibuat, belum diuji**. Kalimat **"terbukti simulasi"** (PostgreSQL nyata, MockGraph, simulasi waktu lewat parameter `now`) baru boleh dipakai **setelah pembangun mencatat hasil pengujian PR ini di PR/laporan Tahap 6**; dokumen ini sengaja **tidak memuat jumlah atau hasil tes**. **Belum terbukti nyata**: tidak ada follow-up yang pernah dikirim ke Meta sungguhan dan tidak ada uji dengan nomor uji.
- **Revisi sesudah tinjauan (27 Des 2026):** dokumen ini diselaraskan dengan kode terbaru sesudah tinjauan pertama (temuan KRM-/R-/DAI-/T6-R). Rumusan awal yang **keliru dan dicabut** ditandai di tempatnya: "tanpa deadlock" (§5.2, §9.1 butir 18), "sama-sama jam database" (§2.1, §5.1, §6.2, §9.1 butir 15), "galat baca flag membatalkan semua jadwal" (§5.5, §6.2, §9.1 butir 4), dan "`lockConversation` mencegah deadlock di jalur echo" (§5.2 butir 1). Ditambahkan: pengurasan antrean masuk (§5.6), batas D-29 per pemanggil (§7), dan batas jujur baru (§9.1 butir 14–20). Isi ini bukan hasil uji; tidak ada tes yang dijalankan untuk revisi dokumen ini.
- **Pemicu:** prompt Tahap 6 (`docs/prompts/tahap-6.md`) §6 (definisi dan waktu), §7 (pembatalan dan pemeriksaan ulang), §8 (opt-out), §9 (penjadwal dan worker), §12–§13 (audit, database), §14–§15 (CCP 6.1–6.4 dan 6.6; uji minimum); keputusan pemilik **D-06** dan **D-07** (diputuskan 26 Des 2026), **D-58** (FU-1 = T+2 jam), **D-59** (jam kirim 08.00–21.30 Asia/Jakarta), **D-60** (tim pemegang dan teks), **D-61** (opt-out); **D-05** (echo dari HP mematikan AI), **D-15** (tanpa janji waktu), **D-29** (batas pengiriman otomatis), **D-31** (go-live tanpa follow-up).
- **Gate masuk:** Gate 5 **LANJUT TERBATAS** (24 Des 2026). **D-31:** go-live **tanpa** follow-up. **D-50 butir (2)** (`docs/decisions.md`): uji keselamatan nyata (di teks keputusan itu: U11, U12/U12c, U13, U18; prompt Tahap 6 §1 menambah U27 dan U28) wajib selesai **sebelum** fitur pengiriman otomatis Tahap 6 (follow-up) dinyalakan di staging. **Membangun kode boleh lebih dulu; menyalakannya tidak.** Seluruh kode follow-up otomatis berada di balik flag **`follow_up` (default MATI)**, yang **terpisah** dari `template_whatsapp` ([ADR-0045](0045-template-whatsapp-model-data-dan-pengiriman-manual.md) §9; pemisahan itu masih **ASUMSI** menunggu pengesahan pemilik). **PR ini tidak menyalakan flag apa pun, di lingkungan mana pun**; tidak ada migrasi, seed, skrip, atau konfigurasi deploy yang menyalakannya. Menyalakan `follow_up` di staging = tindakan pemilik/operator **setelah** D-50 butir (2) terpenuhi; di production butuh keputusan pemilik tertulis.
- **Menerapkan:** AGENTS.md §3.1 (channel operasional tidak disentuh), §3.5–§3.6 (tanpa data pelanggan asli; non-production hanya ke penerima uji), §3.7–§3.8 (tanpa klaim tanpa bukti), §5 (logika Meta hanya di `whatsapp-adapter`), §6 kontrak #3, #5, #6, #7 (lihat §8), §7 (jendela layanan), §9 (audit tanpa isi chat), §10.1–§10.4 (regresi; fitur baru di balik flag mati).
- **Bertumpuk di:** ADR-0002 (antrean/worker berbasis PostgreSQL; **menyimpang secara sempit dari butir 4-nya**, lihat §2.2), ADR-0008 (mesin status AI dan outbox), ADR-0029 (jam dibaca sesudah kunci), ADR-0038/0040/0041 (pola titik komit, celah `preSend`, tanda "perlu ditinjau"), ADR-0045 (template, pemisahan flag).
- **Pasangan:** [ADR-0047](0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md) (opt-out, jeda per chat, pengaturan, teks per tim, izin).
- **Migrasi 0024** (maju saja; tabel baru + pelebaran dua CHECK pada `messages`; lihat `docs/tahap-6/perubahan-database.md`). **Kontrak inti (AGENTS.md §6) tidak diubah** (§8).
- **Yang TIDAK ada di PR ini:** route API, halaman, dan komponen UI follow-up (**Belum dibuat**, PR B2); penanda "Fitur belum menyala" pada izin follow-up dan laporan Tahap 6 (**Belum dibuat**, PR C). Fungsi layanan pengaturan/teks/jeda/opt-out sudah ada di kode tetapi **belum terhubung ke route mana pun**.

## 1. Konteks dan tujuan

Sampai Tahap 5, TE One tidak pernah mengirim pesan kepada pelanggan yang diam. D-31 memutuskan go-live tanpa follow-up (pelanggan diam 24 jam hanya mencatat `TIDAK_ADA_RESPON`). Tahap 6 menambah dua pesan teks tetap, **FU-1** dan **FU-2**, yang dikirim **di dalam** jendela layanan 24 jam kepada pelanggan yang sudah dibalas dan kemudian diam; paling banyak dua per periode diam, tanpa pengulangan (prompt §6).

Pengiriman otomatis adalah bagian paling berisiko dari tahap ini: pesan keluar tanpa tindakan manusia pada saat itu. Karena itu desain ini menempatkan **keselamatan di atas ketepatan waktu**: ragu, gagal, atau kondisi berubah ⇒ **tidak kirim** (AGENTS.md §8, kontrak #6). Tujuan ADR ini:

1. Model data jadwal yang tahan restart dan tidak mengirim ganda (prompt §9; CCP 6.3).
2. Aturan waktu yang deterministik, dapat diuji dengan simulasi waktu, dan benar di zona waktu server mana pun (prompt §9; CCP 6.4; T1-F19).
3. Pembatalan lengkap untuk setiap pemicu prompt §7, ditambah pemeriksaan ulang seluruh kondisi di titik komit dan sekali lagi tepat sebelum panggilan Meta (kontrak #6; CCP 6.2).
4. Kosakata alasan batal/dilewati yang baku dan teraudit (prompt §12).

**Di luar lingkup** (prompt §3): follow-up yang disusun AI, skenario hingga 72 jam (D-08), template untuk follow-up di luar jendela, broadcast, grup, dan mengubah perilaku AI/label/pipeline.

## 2. Model data (migrasi 0024)

### 2.1 Dua tabel inti

**`follow_up_schedules`** — satu baris = satu **periode diam** yang dihitung dari satu pemicu.

| Kolom | Isi |
|---|---|
| `conversation_id`, `channel_id` | percakapan dan channel-nya |
| `team_id` | tim pemegang **saat jadwal dibuat** (`conversations.team_id`; D-60). Titik komit membandingkannya dengan tim saat ini |
| `trigger_message_id` (UNIQUE), `trigger_at` | pesan pelanggan layak terakhir yang sudah dibalas AI (**T**) dan **waktu terbukti**-nya (`provider_ts`, lewat `provenCustomerTime`; waktu kedatangan server **bukan** bukti). Semua perhitungan waktu bertumpu pada `trigger_at` |
| `reply_message_id` | balasan AI yang menjadi bukti "sudah dibalas" |
| `ai_version` | versi status AI saat jadwal dibuat (AI dimatikan lalu dinyalakan lagi ⇒ versi berubah ⇒ jadwal lama tidak berlaku) |
| `plan_snapshot` (jsonb) | pengaturan (jam kirim, offset FU-1, zona) dan hasil rencana yang dipakai; bukti/audit, **tanpa isi chat** |
| `status` | `aktif` · `selesai` · `batal` (CHECK `follow_up_schedules_status`) |
| `cancel_reason`, `canceled_at` | CHECK `follow_up_schedules_cancel`: `status = 'batal'` **jika dan hanya jika** `cancel_reason` terisi |
| `created_at` | **jam database**: `DEFAULT now()` = waktu **awal transaksi** pembuat jadwal (bukan jam dinding saat baris disisipkan), bukan parameter `now`; dipakai sebagai pembanding riwayat kill switch dan pesan sesudah jadwal (§6). **Bukan jam yang sama dengan `kill_switches.engaged_at`** (jam aplikasi): lihat §9.1 butir 15 |

Indeks: **unik** `follow_up_schedules_trigger_unique` (`trigger_message_id`) ⇒ satu jadwal per pemicu (idempotensi pembuatan); **unik parsial** `follow_up_schedules_one_active` (`conversation_id` WHERE `status = 'aktif'`) ⇒ **paling banyak satu jadwal aktif per percakapan** (jadwal baru wajib lebih dulu membatalkan yang lama dengan alasan `digantikan`); `follow_up_schedules_conversation_idx`, `follow_up_schedules_team_idx`.

**`follow_up_steps`** — dua baris per jadwal (FU-1 dan FU-2), **selalu dua**, termasuk langkah yang dilewati sejak perencanaan (supaya alasannya tercatat dan terlihat).

| Kolom | Isi |
|---|---|
| `schedule_id`, `conversation_id`, `step` (1/2) | UNIQUE (`schedule_id`, `step`) |
| `due_at` | jatuh tempo (UTC); **NULL** bila langkah dilewati sejak perencanaan |
| `status` | `terjadwal` · `diproses` · `dikirim` · `selesai` · `dilewati` · `batal` · `gagal` · `belum_pasti` |
| `reason` | alasan batal/dilewati (kosakata §6.3) atau kategori galat untuk `gagal`/`belum_pasti` |
| `lease_id`, `locked_until`, `attempts` | sewa (lease) klaim worker dan jumlah percobaan |
| `message_id`, `text_version_id`, `sent_at` | pesan keluar yang dicatat di titik komit dan versi teks yang dipakai (ADR-0047) |

CHECK: `follow_up_steps_step`, `follow_up_steps_status`, `follow_up_steps_reason` (status `dilewati`/`batal` ⇒ `reason` terisi), `follow_up_steps_due` (status selain `dilewati`/`batal` ⇒ `due_at` terisi). Indeks antrean `follow_up_steps_queue_idx` (`status`, `due_at`).

Empat tabel pendukung (`follow_up_settings`, `follow_up_team_settings`, `follow_up_text_versions`, `follow_up_chat_controls`) dijelaskan di ADR-0047.

### 2.2 Mengapa TIDAK memakai `automation_jobs` (menyimpang sempit dari ADR-0002 butir 4)

ADR-0002 butir 4 membayangkan penjadwalan Tahap 6 pada "tabel pekerjaan yang sama". Setelah membaca kodenya, pola yang sama (klaim atomik, sewa, idempotensi, rekonsiliasi) dipakai, tetapi **pada tabel sendiri**, karena:

1. **Bahaya dispatch di `automation/jobs.ts`.** `runAutomationJob` hanya mencabangkan `kind === "ai_reply"` ke `runAiReplyJob`; **kind lain jatuh ke jalur simulasi**, yang mengirim `payload.text` bersumber `ai` setelah memeriksa flag `ai_simulation`. Job follow-up di tabel itu, bila tidak sengaja menembus cabang tersebut, akan terkirim dengan **sumber, aturan, dan flag yang salah**. Menghindarinya berarti mengubah `jobs.ts` (jalur Tahap 3/4 yang dilindungi regresi); PR ini sengaja **tidak mengubah `jobs.ts`**.
2. **`UNIQUE(kind, trigger_message_id)` dan CHECK `automation_jobs_kind`** (`'ai_sim'`, `'ai_reply'`) mengunci satu job per jenis per pemicu dan perlu diperluas; dua langkah per pemicu butuh dua `kind` atau tabel lain.
3. **Himpunan status job tidak punya `dilewati`** (`menunggu`, `diproses`, `dikirim`, `belum_pasti`, `selesai`, `dibatalkan`, `ditahan`, `gagal`). Langkah yang dilewati sejak perencanaan (jarak < 3 jam, slot lewat, jendela tertutup) harus **tercatat dengan alasan** dan terlihat, bukan hilang.
4. **`setAiState` membatalkan job `menunggu`/`ditahan` milik versi AI lama dengan alasan `ai_off`/`versi_berubah`** — logika khusus AI. Follow-up butuh kosakata alasan sendiri (§6.3) dan pembatalan yang menyimpan alasan **aslinya**.

Konsekuensi: satu tabel pekerjaan lagi yang dibaca worker. Biayanya diterima karena pengamannya jelas (tidak ada jalur kirim yang dipakai bersama secara tidak sengaja).

### 2.3 Pesan keluar bersumber `follow_up`

Migrasi 0024 **melebarkan** dua CHECK pada `messages`: `messages_source` dan `messages_direction_source` kini menerima `'follow_up'` untuk pesan **keluar**. Ini **pelebaran**, bukan penambahan tabel/kolom murni (lihat `perubahan-database.md` untuk alasan dan sifat aman terhadap data lama). Pesan follow-up: `direction = 'keluar'`, `source = 'follow_up'`, `type = 'text'`, `idempotency_key = 'fu-<id langkah>'` (UNIQUE) dan **tanpa** `template_name`/`template_language` (CHECK `messages_template_shape` tidak berubah dan menolak penanda template pada sumber selain `te_one`).

- **Bukan AI dan bukan admin.** UI memberi label **"Follow-up otomatis"** (`inbox-app.tsx`, `integration-tool.tsx`). Pesan follow-up **tidak** mengubah `last_customer_message_at` (jendela layanan tidak diperpanjang) dan **tidak** mengubah status AI.
- **Setiap tempat yang membedakan `source` diperiksa** (pembacaan kode; belum ada bukti tes): pengecekan "sudah dijawab" AI (`covers`) tidak pernah menganggap `follow_up` sebagai jawaban; metrik/ekspor laporan Tahap 5 dan pemeriksaan "admin sudah menangani" eskalasi memakai daftar sumber eksplisit yang tidak memuat `follow_up`; `sweepSilentConversations` (D-31 `TIDAK_ADA_RESPON`) mengabaikan pesan `follow_up` saat mencari "pesan terakhir" (tanpa pengecualian itu follow-up pada T+23 jam akan menjadi pesan terakhir dan menunda pencatatan D-31); **hanya keputusan follow-up** yang menghitungnya pada batas pengiriman otomatis, sedangkan jalur AI tidak (§7).

## 3. Aturan waktu (`src/modules/follow-up/timing.ts`)

Fungsi murni `planFollowUp({ triggerAt, now, settings })`: tanpa DB, tanpa env, **tanpa membaca jam sistem** — `now` selalu parameter, sehingga simulasi waktu di tes konsisten. Mengembalikan **dua** langkah `[FU-1, FU-2]`; langkah yang tidak dijadwalkan membawa `skipReason` dan `dueAt: null` (kontrak: `skipReason === null` jika dan hanya jika `dueAt !== null`).

### 3.1 Definisi

- **T** = `trigger_at` (waktu terbukti pesan pelanggan layak terakhir yang sudah dibalas). **S** = jam kirim mulai, **E** = jam kirim berakhir (menit sejak 00.00 zona organisasi; bawaan 480 dan 1290 = **08.00–21.30**, D-59). **N** = offset FU-1 (bawaan 120 menit, D-58).
- **E′ = E − `SEND_END_MARGIN_MIN` (5 menit).** **Slot sah** = instan yang menit-lokalnya (dibulatkan ke bawah ke menit) berada di **[S, E′]** (kedua ujung termasuk). Pemeriksaan di titik komit memakai batas **sebenarnya [S, E)** (bukan E′).
- Jendela layanan menutup pada **T + 24 jam**; **batas kirim = T + 24 jam − 30 menit** (D-06).
- **Zona waktu** = `org_settings.timezone` (bawaan Asia/Jakarta). Seluruh konversi memakai **`Intl.DateTimeFormat` dengan `timeZone` eksplisit** (locale `en-US`, `hourCycle: h23`); tidak ada `getHours()`, `new Date(y, m, d)`, atau `toLocaleString()` tanpa zona di berkas itu, sehingga hasil **sama walau `process.env.TZ` server berbeda** (CCP 6.4; T1-F19). Waktu disimpan UTC (`timestamptz`). Perbatasan DST ditangani lewat `zonedToUtc` (jam ambigu = kemunculan pertama; jam yang hilang digeser maju). **Batas jujur (T6-R4):** penggeseran maju itu hanya menjamin hasil konversi yang valid, **bukan** bahwa jatuh tempo tetap berada di dalam jam kirim; **jam kirim yang mencakup jam peralihan DST pada zona ber-DST tidak didukung penuh** (§9.1 butir 16). Zona bawaan Asia/Jakarta tidak ber-DST.

### 3.2 FU-2 (D-06)

Target = **T + 23 jam**. Target jatuh di slot sah ⇒ `due` = target. Menit-lokal target **> E′** ⇒ `due` = E′ pada hari lokal **yang sama**. Menit-lokal target **< S** ⇒ `due` = E′ pada hari lokal **sebelumnya**. Selanjutnya: `due` ≤ T ⇒ dilewati `tanpa_slot_sah` (pengaman bagi jam kirim yang sangat sempit); `due` ≤ `now` ⇒ dilewati `slot_sudah_lewat` (**tanpa toleransi** pada saat perencanaan); selain itu terjadwal.

### 3.3 FU-1 (D-58, D-07)

Target = **T + N menit**. Target di slot sah ⇒ `due` = target. Menit-lokal **< S** ⇒ `due` = S hari yang sama. Menit-lokal **> E′** ⇒ `due` = S hari lokal **berikutnya** ("FU-1 yang tertunda", D-07). Lalu, berurutan: `due` > batas kirim ⇒ dilewati `jendela_tertutup`; `due` < `now` − `LATE_TOLERANCE_MIN` (60 menit) ⇒ `slot_sudah_lewat`; FU-2 terjadwal dan (`due` FU-2 − `due` FU-1) < **3 jam** (atau ≤ 0) ⇒ dilewati `jarak_kurang_dari_3_jam` (**FU-2 tetap**; jarak tepat 3 jam masih diperbolehkan).

### 3.4 Pengaturan tak sah

E′ ≤ S, menit di luar 0–1440 atau bukan bilangan bulat, offset FU-1 ≤ 0, atau zona tak dikenal ⇒ **kedua langkah** dilewati `tanpa_slot_sah` (bukan galat): jadwal tetap tercatat dengan alasan yang dapat diaudit dan tidak ada follow-up pada jam yang tidak jelas. Jam kirim yang melewati tengah malam (S ≥ E) **tidak didukung**.

### 3.5 Tabel contoh dan pembuktian

Tabel contoh (CCP 6.4; **32 baris**, termasuk lewat tengah malam, batas E′/E, jarak < 3 jam, jendela tertutup, toleransi, pengaturan tak sah, dan zona ber-DST) ada di [`docs/tahap-6/tabel-contoh-aturan-waktu.md`](../tahap-6/tabel-contoh-aturan-waktu.md); sumber kebenarannya adalah tabel di tes unit `tests/unit/tahap6-followup-timing-units.test.ts` (dokumen disalin dari sana). **Status: Dibuat, belum diuji** — bukti simulasi menunggu pencatatan hasil oleh pembangun.

### 3.6 Tafsiran dan ASUMSI (belum disahkan pemilik)

D-06/D-07 menyebut hasil yang diinginkan, bukan algoritmanya. Pilihan berikut adalah **tafsiran pembangun** dan harus dikonfirmasi pemilik (daftar lengkap §9.2):

- **FU-2 "slot jam kirim terakhir sebelum T+24j−30m" dibaca sebagai "slot sah terakhir yang tidak lebih lambat dari target T+23 jam"** — selalu bergeser **mundur**, tidak pernah maju. Pembacaan yang lebih harfiah ("slot terakhir sebelum batas") akan mengizinkan FU-2 **sesudah** target sampai batas bila ada slot sah di antaranya. Menurut rumus, itu hanya terjadi pada **pita sempit**: target jatuh ≤ 30 menit sebelum jam buka (dengan bawaan, T sekitar 08.30–09.00), karena batas kirim lalu sudah melewati jam buka. Di pita itu implementasi memajukan FU-2 ke **malam sebelumnya (E′)**, bukan ke pagi di sekitar jam buka. Pilihan ini lebih konservatif (lebih awal, tidak pernah lebih lambat dari target). **Tabel contoh tidak memuat baris di pita itu**; menambahkannya dan memperoleh penegasan pemilik adalah tindak lanjut.
- **FU-1 di luar jam kirim ditunda ke jam buka berikutnya** (bukan dimajukan ke jam tutup sebelumnya), karena FU-1 tidak boleh lebih awal dari yang dimaksud (T+N) dan harus tetap sebelum FU-2; FU-1 yang tertunda dan terlalu dekat ke FU-2 dilewati (D-07).
- **Margin E′ = 5 menit** dan **toleransi keterlambatan = 60 menit** adalah ASUMSI (`constants.ts`), bukan keputusan pemilik.

## 4. Pembuatan jadwal: event-driven, tanpa backfill (`schedule.ts`)

`scheduleFollowUpAfterAiReply({ conversationId, coverageMessageId, replyMessageId, now? })` dipanggil dari `automation/ai-reply.ts` **hanya bila job jawaban AI berakhir `selesai`** (diterima penyedia), lewat **impor dinamis** dan dibungkus try/catch: kegagalan membuat jadwal **tidak** mengubah hasil job AI (galat hanya dicatat tanpa isi chat). **Tidak ada pemindaian percakapan lama** dan tidak ada penyapu pembuat jadwal: menyalakan flag tidak menjadwalkan apa pun untuk percakapan yang sudah ada (prompt §9; "tanpa backfill"). `coverageMessageId` = pesan pelanggan terakhir yang ada di konteks jawaban AI = pemicu **T**.

Urutan (satu transaksi; baris percakapan `FOR UPDATE`; `now` dibaca **sesudah** kunci, pola ADR-0029). Hasil `scheduleId: null` membawa alasan yang **tidak disimpan** dan **tidak diaudit** (setiap jawaban AI melewati fungsi ini):

1. Flag `follow_up` mati ⇒ `flag_mati` (diperiksa **sebelum** membuka transaksi).
2. Idempoten: pemicu yang sama sudah punya jadwal ⇒ `sudah_ada` (dicek **sebelum** membatalkan jadwal lama).
3. Kelayakan: AI `aktif` (`ai_tidak_aktif`); tanpa `review_flag` (`perlu_ditinjau`); channel tidak diarsipkan (`channel_tidak_aktif`) dan **bukan operasional** (`channel_operasional`); `team_id` terisi dan tim siap (`tim_tidak_aktif`: diaktifkan eksplisit, tim aktif, teks FU-1 dan FU-2 ada dan sah); belum opt-out (`opt_out`); **pemindaian opt-out historis** (ADR-0047 §3; bila admin pernah mencabut opt-out, hanya pesan yang diterima **sesudah** pencabutan terakhir yang dipindai); tidak dijeda (`dijeda`); kill switch global/channel/fitur/chat tidak menyala (`kill_switch:<cakupan>`).
4. Pemicu: pesan milik percakapan, masuk, bersumber `pelanggan`, bukan history (`pemicu_tidak_sah`); **waktu terbukti** dari `provider_ts` (`tanpa_waktu_terbukti`); balasan AI milik percakapan, keluar, bersumber `ai` (`balasan_tidak_sah`).
5. Keadaan belum berubah: tidak ada pesan pelanggan nyata yang lebih baru dari pemicu (urutan `(received_at, id)`) dan tidak ada pesan keluar `te_one`/`whatsapp_business_app` (bukan `gagal`) sesudah balasan AI (`sudah_berubah`).
6. `planFollowUp`; batalkan jadwal aktif lama (`digantikan`); sisipkan jadwal (`ai_version` saat ini, `plan_snapshot`) dan **dua** langkah (dilewati: status `dilewati` + `reason`, `due_at` kosong; terjadwal: `due_at`); bila tidak ada langkah terjadwal jadwal langsung `selesai` (hasil `tanpa_langkah_terjadwal`); audit **`follow_up.scheduled`** (id, tim, `aiVersion`, id pesan, `triggerAt`, `dueAt` dan alasan per langkah, batas kirim, zona; **tanpa isi chat**).

**History, echo, dan event duplikat tidak pernah membuat atau memperpanjang jadwal** (kontrak #3): pemicu harus pesan pelanggan nyata dengan waktu terbukti, dan jalur penjadwalan hanya dimulai dari balasan AI yang sendiri hanya lahir dari pesan pelanggan layak.

## 5. Runner (`runner.ts`)

Dipanggil `runMaintenance` (`conversations-messages/worker.ts`) dalam siklus worker terpisah, setelah job otomatisasi, lewat impor dinamis; galatnya ditelan dan dicatat (pemeliharaan lain tetap jalan). **Hanya worker terpisah yang menjalankannya** (mode inline di proses web tidak menjalankan pemeliharaan; `docs/tahap-2/pemeliharaan-inline-vs-worker.md`). Siklus berjalan sekitar **tiap 60 detik** (`MAINTENANCE_INTERVAL_MS`), jadi granularitas jatuh tempo ± 60 detik ditambah lama langkah pemeliharaan sebelumnya (§9).

`runDueFollowUps({ now?, limit = 20, drainInbound = true })`: (1) bila flag **terbaca menyala**: kuras antrean event masuk (§5.6); (2) `sweepFollowUps(now)`; (3) bila flag mati **atau tidak terbaca** berhenti di sini; (4) pilih langkah `terjadwal` jatuh tempo pada jadwal `aktif` (urut `due_at`, `step`, `id`); (5) `claimStep`; (6) `processStep`.

### 5.1 Klaim atomik dan sewa

`claimStep` = satu `UPDATE ... WHERE status = 'terjadwal' AND due_at <= now AND attempts < 3 AND jadwalnya aktif RETURNING`, yang menyetel `status = 'diproses'`, `lease_id` baru, `locked_until = now + 2 menit`, `attempts + 1`. Dua pemanggil bersamaan pada langkah yang sama: yang kedua menunggu kunci baris, membaca ulang predikat (status sudah `diproses`) ⇒ 0 baris ⇒ **tepat satu pemroses**. Semua jam memakai parameter `now` (bukan `now()` SQL) agar simulasi waktu konsisten. Pengecualian yang disengaja ada pada pembanding riwayat, dan **jamnya tidak seragam** (koreksi atas rumusan awal dokumen ini): `follow_up_schedules.created_at` dan `messages.received_at` memakai `DEFAULT now()` basis data, yaitu waktu **awal transaksi** penyisipnya (bukan jam dinding saat baris ditulis), dan hanya dibandingkan satu sama lain; `kill_switches.engaged_at` ditulis dari **jam aplikasi** (`new Date()` di modul kill-switch, tidak diubah PR ini). Perbandingan riwayat kill switch (`engaged_at > created_at`) karena itu **melintasi dua jam** (batas jujur, §9.1 butir 15).

### 5.2 Titik komit (satu transaksi, percakapan terkunci)

`processStep` membuka transaksi, lalu `evaluate` mengunci baris dengan **urutan baku: percakapan → jadwal → langkah** (`FOR UPDATE`), membaca `now` **sesudah** kunci, memastikan langkah masih `diproses` dengan `lease_id` milik pemanggil dan jadwal `aktif` (selain itu `lost`: **tidak menulis apa pun**), lalu memeriksa semua kondisi pada keadaan terbaru. **Rumusan urutan kunci (akurat; pelajaran tinjauan KRM-01/R-01/DAI-02/T6-R2 — klaim "tanpa deadlock" pada versi awal dokumen ini hanya benar untuk titik komit dan DICABUT):**

1. **Hook pembatalan** (ingest, inbox, `setAiState`, dst.) memegang kunci **percakapan** lebih dulu, lalu `cancelFollowUps` meng-UPDATE **jadwal** lalu **langkah**. Di `ingest.ts` kunci percakapan diperoleh lewat **trigger `messages_bump_conversation`** (`AFTER INSERT ON messages`, migrasi 0005), yang meng-UPDATE `conversations` pada **setiap** INSERT pesan, jadi sejak `insertMessage` dan sebelum hook (koreksi R-05: alasan "jalur echo sebelumnya tidak mengunci" keliru). `lockConversation` di jalur echo hanya membuat urutan itu **eksplisit**; ia bukan pengganti trigger dan bukan alasan jalur itu bebas deadlock. **Urutan kunci pada jalur ingest bergantung pada trigger itu**: jangan menghapus trigger dengan alasan ada `lockConversation`.
2. **Titik komit** runner: percakapan → jadwal → langkah (`evaluate`).
3. **Transaksi runner di luar titik komit** — penutupan pasca-kirim (`closeWithAudit`), penutupan di blok catch, `applyStop` tahap `sebelum_kirim`, dan langkah penyapu yang memakai `settleStep` — **tidak mengunci percakapan**. Mereka mengunci baris **jadwal** (`FOR UPDATE`, `lockSchedule`, dipanggil lebih dulu oleh `settleStep` dan `applyStop`) **sebelum** menyentuh langkah mana pun, sehingga searah dengan `cancelFollowUps` (jadwal → langkah). Di titik komit kunci jadwal sudah dipegang transaksi yang sama, jadi tidak menunggu apa pun.
4. Pihak yang memegang kunci jadwal/langkah **tidak pernah meminta kunci percakapan sesudahnya** (penandaan "perlu ditinjau" berjalan di luar transaksi apa pun).

Jadi semua permintaan kunci searah (percakapan → jadwal → langkah; pihak tanpa kunci percakapan mulai dari jadwal). **Pengecualian yang sengaja dibiarkan:** pemulihan sewa massal (penyapu langkah 3) hanya meng-UPDATE baris langkah tanpa kunci jadwal; ia tidak meminta kunci jadwal sesudahnya sehingga tidak membentuk siklus jadwal↔langkah, tetapi interaksinya dengan pernyataan UPDATE massal lain tidak dianalisis lebih jauh. **Yang dinyatakan di sini adalah rancangan urutan kunci yang searah pada jalur yang diketahui, bukan jaminan yang dibuktikan**: PostgreSQL tetap dapat membatalkan satu transaksi (`40P01`) bila ada jalur yang terlewat atau urutan dilanggar penulisan kode berikutnya (lihat §9.1 butir 18). Bukti konkurensi: **Dibuat, belum diuji** (hasil tidak dicatat di sini).

| # | Kondisi (semua harus lolos) | Bila gagal |
|---|---|---|
| 1 | flag `follow_up` **terbaca** menyala | **batal** `flag_dimatikan` bila baris flag tidak ada atau `enabled = false`. **Galat membaca flag ≠ flag mati** (R-03/DAI-05): titik komit **menunda** (langkah kembali `terjadwal`, jatah percobaan dikembalikan); `preSend` **melewati** `flag_tidak_terbaca` (pesan sudah tercatat tetapi tidak dikirim). Pembacaan memakai pembaca ketat yang **melempar** saat galat (bukan `isFeatureEnabled` yang fail-closed) |
| 2 | AI `aktif` dan `ai_version` = versi jadwal | **batal** `ai_off:<alasan>` / `ai_berubah` |
| 3 | `conversations.team_id` = tim jadwal; tim ada, aktif, dan masih diaktifkan untuk follow-up (ADR-0047) | **batal** `dialihkan_tim` / `tim_dinonaktifkan` |
| 4 | `review_flag` kosong | **batal** `perlu_ditinjau` |
| 5 | kill switch global/channel/fitur `follow_up`/chat tidak menyala **dan** tidak pernah menyala sejak `created_at` jadwal | **batal** `kill_switch:<cakupan>` |
| 6 | tidak opt-out, tidak dijeda | **batal** `opt_out` / `jeda_chat` |
| 7 | tidak ada pesan pelanggan nyata lebih baru dari pemicu (semua jenis, termasuk reaksi/stiker/pesan terlambat; bukan history/pemberitahuan platform) | **batal** `pelanggan_membalas` |
| 8 | tidak ada pesan keluar `te_one`/`whatsapp_business_app`/`ai` (bukan `gagal`) sesudah `created_at` jadwal, selain balasan pemicu | **batal** `admin_membalas` / `echo_hp` / `digantikan` |
| 9 | channel tidak diarsipkan dan bukan operasional | **dilewati** `koneksi_tidak_siap` / `channel_operasional` |
| 10 | jendela layanan terbuka menurut **`last_customer_message_at` terbaru** (bukan waktu pemicu) dan `now` < T′+24j−30m | **dilewati** `jendela_tertutup` |
| 11 | `now − due_at` ≤ 60 menit | **dilewati** `terlambat` |
| 12 | `now` di dalam jam kirim **[S, E)** zona organisasi | **dilewati** `di_luar_jam_kirim` |
| 13 | teks aktif langkah ini ada dan lolos `followUpTextProblem` (validasi **kedua**, ADR-0047 §5) | **dilewati** `teks_belum_diisi` / `teks_tidak_valid` |
| 14 | koneksi ada, token Meta terisi, pemetaan **terverifikasi**; kontak punya `wa_id`; `recipientAllowed` (non-production/mode uji: penerima uji) | **dilewati** `koneksi_tidak_siap` / `tanpa_nomor_wa` / `penerima_tidak_diizinkan` |
| 15 | batas pengiriman otomatis (D-29) belum terlampaui; untuk keputusan ini pesan keluar `ai` **dan** `follow_up` dihitung (§7) | **dilewati** `batas_kirim_otomatis` (**tanpa eskalasi**) |
| 16 | khusus FU-2: FU-1 tidak `gagal`/`belum_pasti` | **dilewati** `langkah_sebelumnya_gagal` |
| 17 | khusus FU-2: FU-1 tidak masih `terjadwal`/`diproses`/`dikirim` | **tunda**: kembali `terjadwal`, jatah percobaan dikembalikan (hanya relevan pada tumpukan atau dua worker) |

Kondisi 13 dan 15–17 hanya dievaluasi di **titik komit**; `preSend` mengevaluasi sisanya (pesan ini sendiri sudah tercatat dan terhitung). Di titik komit pembacaan flag (kondisi 1) dibungkus **savepoint** supaya galat SQL tidak membuat seluruh transaksi "aborted". **Konfigurasi AI tidak termasuk kondisi** (KRM-04; §9.1 butir 17): flag `ai_answers`, penempatan agent, dan kill switch fitur `ai_reply` tidak diperiksa di sini. **Batal** = seluruh periode diam dibatalkan (`cancelFollowUps`: jadwal `batal` + langkah `terjadwal`/`diproses` jadi `batal`, audit `follow_up.cancelled`); jadwal yang batal **tidak pernah dihidupkan lagi**. **Dilewati** = aturan hanya menghalangi langkah ini (audit `follow_up.skipped`); langkah lain dievaluasi pada waktunya. Lolos semua ⇒ sisipkan pesan `{keluar, follow_up, text, status 'diproses', idempotency_key 'fu-<id langkah>'}` `ON CONFLICT DO NOTHING` (konflik ⇒ `sudah_dikirim_sebelumnya`: langkah ditautkan ke pesan lama, **tidak kirim lagi**), langkah menjadi `dikirim` (`message_id`, `text_version_id`, `sent_at`), audit `follow_up.committed` (id versi teks dan **panjang**, **bukan isi**).

### 5.3 `preSend` dan panggilan Meta

Sesudah transaksi: `executeSend` (`whatsapp-adapter` tetap satu-satunya yang berbicara ke Meta) dengan **`preSend`** yang menjalankan `evaluate` yang **sama** (aturan tidak pernah berbeda antara dua tempat) lewat pembacaan **segar tanpa kunci**, tepat sebelum panggilan Meta. Pemeriksaan yang tidak bermakna sesudah pesan tercatat dilewati (teks, batas kirim otomatis [pesan ini sendiri sudah terhitung], urutan langkah). Penolakan `preSend` ⇒ kode alasan dikembalikan ⇒ **kirim batal PASTI**: pesan ditandai `gagal` dengan kategori = alasan, langkah ditutup `batal`/`dilewati` sesuai alasan, **tanpa** tanda "perlu ditinjau" (bukan kegagalan pengiriman).

### 5.4 Hasil, tanpa retry buta (kontrak #5, CCP 6.6)

| Hasil `executeSend` | Langkah | Tambahan |
|---|---|---|
| diterima penyedia | `selesai` (**bukan** jaminan sampai/dibaca) | audit `follow_up.sent` |
| `gagal` oleh `preSend` | `batal`/`dilewati` | tanpa tanda ditinjau |
| `gagal` kategori `jendela_layanan` (jendela menutup antara komit dan kirim) | `dilewati` `jendela_tertutup` | tanpa tanda |
| `gagal` lain (Meta menolak, batas kecepatan, parameter, dst.) | `gagal` | audit `follow_up.failed`; **FU-2 dilewati** `langkah_sebelumnya_gagal`; percakapan ditandai **`follow_up_gagal`** |
| `belum_pasti` (timeout/jaringan/5xx/2xx tanpa ID) | `belum_pasti` | audit `follow_up.uncertain`; FU-2 dilewati; tanda **`follow_up_belum_pasti`** |
| galat tak terduga **sebelum** pesan tercatat | `gagal` | tanda `follow_up_gagal` (pola ai-reply G4I07-R03) |
| galat tak terduga **sesudah** pesan tercatat atau bukti tak terbaca | `belum_pasti` | tanda `follow_up_belum_pasti` |

**Tidak ada pengiriman ulang pada hasil apa pun.** Penandaan "perlu ditinjau" memakai `markConversationForReview` (hanya bila AI `aktif` dan belum ada tanda lain; kegagalan menulis tanda tidak mengubah status langkah dan dicatat di audit `follow_up.review_flagged`). Rate limit Meta diperlakukan sebagai `gagal` + tanda walau bisa sementara: tanpa retry, admin yang meninjau.

**Penutupan hanya oleh pihak yang berhak (KRM-03, DAI-04).**
- Audit hasil (`follow_up.sent`/`.failed`/`.uncertain`) dan penandaan "perlu ditinjau" ditulis **hanya bila pemanggil benar-benar menutup langkah** (`settleStep` mengembalikan `true`, helper `closeWithAudit`). Bila penyapu rekonsiliasi atau pihak lain sudah lebih dulu menutupnya, hasilnya `lost`: tanpa audit dan tanpa tanda ganda. Pada jalur galat, status `belum_pasti` tidak lagi bisa menimpa status akhir yang sudah ditulis pihak lain.
- Penutupan di **blok catch** dijaga kepemilikan (`owner`): langkah `diproses` hanya ditutup bila `lease_id` = sewa pemanggil; langkah `dikirim` hanya bila `message_id` = pesan berkunci `fu-<id langkah>`. Perbandingan kedua dilakukan lewat subquery **di dalam UPDATE yang sama** (tanpa celah baca-lalu-tulis; tetap bekerja saat bukti pesan tak terbaca dan `outboundRecorded` menjawab `tidak_diketahui`). Pekerja yang tersendat lebih dari masa sewa lalu melempar galat karena itu tidak dapat menutup langkah yang sudah diklaim ulang pekerja lain; tidak ada baris berubah ⇒ `lost`.
- **Batas:** pada langkah berstatus `dikirim`, `message_id` tidak dapat membedakan worker A dari worker B (keduanya merujuk pesan berkunci yang sama); hasilnya di situ `belum_pasti`, arah yang konservatif.

### 5.5 Penyapu (`sweepFollowUps`, dijalankan tiap siklus)

(1) Flag **terbaca** mati (baris tidak ada atau `enabled = false`) ⇒ batalkan **semua** jadwal aktif (`flag_dimatikan`), per percakapan dalam transaksi sendiri. **Flag TIDAK TERBACA** (galat DB, timeout, pool habis) ⇒ **seluruh siklus dilewati** (`flagEnabled: false`, `flagUnreadable: true`): tidak ada pembatalan massal, tidak ada pengiriman, dan langkah (3)–(5) juga tidak berjalan pada siklus itu; dicoba lagi pada siklus berikutnya (R-03/DAI-05). Pembacaan memakai pembaca ketat khusus runner (`readFollowUpFlagStrict`) yang **melempar** saat galat — bukan `isFeatureEnabled` yang fail-closed (galat ⇒ `false`), karena jadwal yang batal tidak pernah dihidupkan lagi. (2) Flag menyala ⇒ kill switch lewat SQL (global, fitur `follow_up`, channel, chat; menyala sekarang **atau** `engaged_at > created_at` jadwal) ⇒ batal `kill_switch:<cakupan>`. (3) Langkah `diproses` yang sewanya kedaluwarsa dan belum punya pesan: kembali `terjadwal` bila `attempts` < 3, selain itu `gagal` `terlalu_banyak_percobaan` + tanda `follow_up_gagal`. (4) Langkah `dikirim` berumur > 30 detik diselaraskan dengan status pesan (gagal ⇒ `gagal`, belum_pasti ⇒ `belum_pasti`, selain itu `selesai`; pola `jobs.ts`). (5) Jadwal aktif tanpa langkah aktif ⇒ `selesai`. Langkah (3)–(5) berjalan juga saat flag **terbaca** mati (pembukuan saja, tanpa pengiriman), tetapi tidak pada siklus yang dilewati karena flag tidak terbaca. Langkah (3) dan (4) memakai `settleStep` yang mengunci **jadwal** lebih dulu (§5.2 butir 3); pemulihan sewa massal pada (3) adalah pengecualian yang dicatat di sana. Proses yang mati **sebelum** titik komit memulihkan diri lewat (3); proses yang mati **sesudah** komit meninggalkan pesan `diproses` yang menurut rekonsiliasi Tahap 2 (G2-A06) menjadi `belum_pasti` lalu diselaraskan oleh (4) — **tidak ada kirim ulang** (jalur ini **Dibuat, belum diuji**).

### 5.6 Pengurasan antrean masuk sebelum klaim (R-02, T6-R7)

Titik komit dan `preSend` hanya melihat tabel `messages`. Balasan pelanggan yang webhooknya sudah **tersimpan durable** di `inbound_events` tetapi belum di-ingest **tidak terlihat** oleh keduanya, dan hook pembatalan baru berjalan saat ingest. Worker adalah satu loop sekuensial (batch masuk, lalu pemeliharaan; di pemeliharaan, job AI yang memanggil model berjalan lebih dulu), sehingga antrean dapat tertinggal puluhan detik.

Karena itu `runDueFollowUps` memanggil `drainInboundQueue()` **sebelum** penyapuan dan klaim, **hanya bila flag terbaca menyala** (flag mati atau tidak terbaca tidak menyentuh antrean, sehingga perilaku Tahap 1–5 identik): `processInboundBatch` dari barrel `conversations-messages` (impor statis; `runner.ts` sudah mengimpor barrel yang sama, jadi tidak ada siklus impor baru), batch 20 event, **paling banyak 20 putaran** per siklus (400 event), berhenti saat batch tidak penuh, dibungkus try/catch (galat dicatat tanpa isi payload dan **tidak** menggagalkan siklus). Opsi `drainInbound: false` mematikannya (untuk tes yang sengaja menahan event di antrean; pada saat dokumen ini diperbarui, pencarian di `tests/` tidak menemukan tes yang memakainya).

**Sisa celah (batas jujur; ringkasan di §9.1 butir 14):**
- event yang sedang `processing` pada worker/proses lain;
- event yang **dikarantina** atau **gagal** dan menunggu backoff (tidak diambil pengurasan);
- webhook yang tiba **di antara pengurasan dan titik komit**, atau antara pemeriksaan terakhir dan panggilan Meta (celah milidetik hingga detik yang sama dengan ADR-0040 §5);
- pesan pelanggan yang belum atau tidak pernah menjadi baris `messages`.

Semuanya tidak terlihat oleh titik komit/`preSend`, sehingga follow-up masih dapat terkirim kepada pelanggan yang baru saja menulis atau meminta berhenti. **Tidak dibuat:** pemeriksaan `inbound_events` berstatus `pending`/`processing`/`failed` untuk channel dan identitas kontak yang sama pada titik komit (usul opsional tinjauan). Urutan follow-up terhadap job AI lama di `runMaintenance` tidak diubah. Bukti: **Dibuat, belum diuji**.

## 6. Pembatalan

### 6.1 Titik hook (semua DI DALAM transaksi penyebab, memanggil `cancelFollowUps`)

Modul lain hanya mengimpor `@/modules/follow-up/hooks` (atau berkas daun `cancel`), **bukan** barrel `@/modules/follow-up` (barrel membawa `schedule`/`runner` yang mengimpor `conversations-messages` dan `automation` ⇒ siklus). `hooks.ts` hanya mengimpor berkas daun dan layanan ringan (`cancel`, `constants`, `optout`, `settings`, `controls`).

| Pemicu (prompt §7) | Titik hook | Alasan |
|---|---|---|
| Pelanggan kirim pesan baru (semua jenis; termasuk reaksi/stiker, lampiran, pesan terlambat/tanpa waktu terbukti, dan history yang diklasifikasi ulang menjadi pesan langsung) | `ingest.ts` kasus `message`, sesudah `touchConversation`, hanya untuk baris **baru/diklasifikasi ulang**, lewat `onCustomerMessageIngested`. **Sengaja tidak lewat outbox/`onCustomerMessage`**: outbox tidak dipancarkan untuk pesan > 10 menit atau tanpa waktu terbukti, padahal pelanggan yang membalas terlambat tetap harus menghentikan follow-up | `pelanggan_membalas` (atau `opt_out`, ADR-0047 §3) |
| Echo dari HP (D-05) | `ingest.ts` kasus `echo`, baris baru; `lockConversation` (eksplisit; kunci percakapan sebenarnya sudah dipegang lewat trigger `messages_bump_conversation`, §5.2 butir 1) dulu; **sebelum** `echoTurnsAiOff` supaya alasan tercatat `echo_hp`, bukan `ai_off:balasan_dari_hp` | `echo_hp` |
| Admin membalas (teks/media/template) | `inbox/actions.ts` `replyToConversation` dan `sendTemplateToConversation`, di transaksi komit, **sebelum** `setAiState` (alasan sama: `admin_membalas`, bukan `ai_off:admin_membalas`) | `admin_membalas` |
| AI Off apa pun alasan, termasuk eskalasi; AI diaktifkan kembali | `ai-state.ts` `setAiState` **bila `changed`** (idempoten `noop` tidak membatalkan) | `ai_off:<alasan>` / `ai_berubah` |
| Opt-out pelanggan atau admin | `hooks.ts` + `controls.ts` (ADR-0047); pelanggan hanya dicatat **bila flag menyala** (flag mati ⇒ hook hanya membatalkan `pelanggan_membalas`) | `opt_out` |
| Jeda per chat | `controls.ts` `setFollowUpPaused(true)` (ADR-0047) | `jeda_chat` |
| Pengalihan tim | `assignConversation` (hanya bila `teamId` berubah; ganti PIC saja tidak), `transferConversation`, `escalateFromJob` (blok tim berubah; lapis pengaman) | `dialihkan_tim` |
| Ditandai "perlu ditinjau" | `review.ts` `markConversationForReview`, **hanya bila penanda benar-benar ditulis** | `perlu_ditinjau` |
| Tim dinonaktifkan | `texts.ts` `setTeamFollowUpEnabled(false)` (ADR-0047) | `tim_dinonaktifkan` |
| Jadwal baru dari pemicu lebih baru | `schedule.ts` | `digantikan` |
| Kill switch, flag mati | penyapu, titik komit, `preSend` (bukan hook; §6.2) | `kill_switch:<cakupan>`, `flag_dimatikan` |

Tanpa jadwal aktif, `cancelFollowUps` hanyalah **satu UPDATE berindeks yang tidak mengenai baris** dan tidak menulis audit, sehingga aman di jalur panas dan **perilaku Tahap 1–5 identik bila flag mati** (tidak ada jadwal). Titik yang menulis `review_flag` atau pesan keluar **tanpa** hook (`sendOutbound` alat uji bersumber `te_one`; penanda `pesan_beruntun_berulang` di `ai-reply.ts`; penanda `urutan_tidak_pasti`/`pesan_terlambat` di `ingest.ts`) tidak dipasangi hook; pengamannya di titik komit (kondisi 4 dan 8) dan, untuk pesan pelanggan, hook di cabang yang sama.

### 6.2 Kill switch dan flag

- Kill switch global, per channel, per fitur `follow_up`, dan per chat diperiksa di titik komit dan `preSend` lewat `checkAutomation` (fail-closed) **dan** `killSwitchSince(target, since, ex)` — fungsi baca baru di modul `kill-switch` (**tidak menulis tabel apa pun**) yang juga memblokir kill switch yang **pernah menyala sejak `created_at` jadwal walau sudah dilepas** (`engaged_at > since`; `engaged_at` tidak dikosongkan saat dilepas). Maka kill switch yang menyala lalu dilepas di antara dua siklus worker **tetap membatalkan** jadwal, dan jadwal itu **tidak hidup lagi** (kontrak #7: kill switch tidak pernah menyala kembali sendiri dan tidak ada yang menghidupkan kembali jadwal yang batal). **Catatan jam (batas jujur, §9.1 butir 15):** `engaged_at` ditulis dari **jam aplikasi**, `follow_up_schedules.created_at` dari **jam basis data** (awal transaksi); perbandingan `engaged_at > created_at` melintasi dua jam, dan rumusan awal "sama-sama jam database" **keliru dan dicabut**.
- Flag `follow_up` dimatikan (baris flag terbaca `enabled = false`, atau tidak ada baris) ⇒ penyapu membatalkan semua jadwal aktif; titik komit dan `preSend` memeriksa ulang. **Galat membaca flag BUKAN flag mati** (R-03/DAI-05): pembaca ketat khusus runner melempar saat galat; penyapu melewati siklus tanpa membatalkan apa pun; titik komit menunda langkah; `preSend` melewati langkah (`flag_tidak_terbaca`). Hanya penjadwalan (`scheduleFollowUpAfterAiReply`) dan gerbang fungsi admin yang tetap memakai pembacaan fail-closed (galat ⇒ dianggap mati ⇒ tidak membuat jadwal / 404); itu aman karena hanya menolak dan tidak membatalkan apa pun. Rumusan awal dokumen ini ("galat baca sesaat membatalkan **semua** jadwal aktif") **dicabut**. Flag dimatikan lalu dinyalakan dalam kurang dari satu siklus tetap tidak tercatat (§9.1 butir 4).

### 6.3 Kosakata alasan (baku di `constants.ts`; akhiran `:detail` diizinkan)

**Alasan batal (`CANCEL_REASONS`):** `pelanggan_membalas`, `admin_membalas`, `echo_hp`, `ai_off` (detail = alasan AI Off), `ai_berubah`, `opt_out`, `jeda_chat`, `kill_switch` (detail = cakupan), `flag_dimatikan`, `dialihkan_tim`, `tim_dinonaktifkan`, `perlu_ditinjau`, `digantikan`.
**Alasan dilewati (`SKIP_REASONS`):** `jarak_kurang_dari_3_jam`, `slot_sudah_lewat`, `tanpa_slot_sah`, `jendela_tertutup`, `di_luar_jam_kirim`, `terlambat`, `teks_belum_diisi`, `teks_tidak_valid`, `tim_tidak_aktif`, `channel_operasional`, `penerima_tidak_diizinkan`, `koneksi_tidak_siap`, `tanpa_nomor_wa`, `batas_kirim_otomatis`, `langkah_sebelumnya_gagal`, `flag_tidak_terbaca`. `flag_tidak_terbaca` hanya tersimpan pada tahap `preSend` (pesan sudah tercatat tetapi tidak dikirim; langkah ditutup `dilewati`); di titik komit galat baca flag hanya menunda langkah tanpa alasan tersimpan (§5.2 kondisi 1).
Label Bahasa Indonesia untuk tampilan ada di `REASON_LABEL` (dipakai PR B2). Catatan jujur: kolom `reason` tidak dibatasi CHECK terhadap daftar ini; ada nilai tambahan di kode yang **bukan** anggota daftar — `sudah_dikirim_sebelumnya` (audit `follow_up.skipped` saat kunci idempotensi bentrok), `terlalu_banyak_percobaan`, `galat:<label>`, `galat_sesudah_pencatatan:<label>`, dan kategori galat Meta pada langkah `gagal`/`belum_pasti`. `tim_tidak_aktif` terdapat di daftar dilewati tetapi pada kode saat ini hanya muncul sebagai **hasil penjadwalan** (tidak ada jadwal), bukan sebagai alasan yang tersimpan pada langkah; pada titik komit tim yang dinonaktifkan tercatat `tim_dinonaktifkan`.

### 6.4 Audit

Aksi (aktor otomatis `sistem:follow-up`; **tanpa isi chat dan tanpa teks follow-up**): `follow_up.scheduled`, `.cancelled`, `.skipped`, `.committed`, `.sent`, `.failed`, `.uncertain`, `.review_flagged`; sisanya (`follow_up.paused`/`.resumed`/`.opt_out_set`/`.opt_out_revoked`, `follow_up_settings.updated`, `follow_up_text.saved`, `follow_up_team.enabled`/`.disabled`) ada di ADR-0047. `follow_up.review_flagged` tidak ada di daftar awal desain; ditambahkan untuk membedakan hasil penandaan dari hasil langkah. Nomor pelanggan tidak pernah dicatat oleh modul ini.

## 7. Hubungan dengan D-29, label sumber, dan jalur lain

- **D-29 (batas pengiriman otomatis).** `evaluateReplyLimit(ex, id, now, sources = ["ai"])` menerima parameter **sumber** yang dihitung (R-04). **Bawaannya hanya `ai`**: `ai-reply.ts` dan `jobs.ts` tidak diubah dan tidak memberi argumen sumber, jadi jalur AI **menghitung pesan `ai` saja, persis seperti sebelum Tahap 6** (ada atau tidaknya pesan `follow_up` tidak mengubah hitungannya); pesan `follow_up` **tidak memakai jatah balasan AI** dan **tidak dapat** membuat jawaban AI berikutnya tereskalasi (`batas_balasan_ai`, AI Off) walau batas organisasi diset kecil (boleh serendah 1). `runner.ts` memanggilnya dengan **`["ai", "follow_up"]`**: **hanya untuk keputusan follow-up**, pesan otomatis `ai` dan `follow_up` yang tidak `gagal` dalam 1 jam dihitung sebagai batas pengiriman otomatis (prompt §9: follow-up "masuk hitungan batas pengiriman otomatis"). Bila terlampaui, langkah **hanya dilewati** (`batas_kirim_otomatis`) **tanpa eskalasi** dan tanpa mematikan AI. Karena paling banyak dua follow-up per periode diam, follow-up sendiri praktis tidak mencapai batas (ASUMSI D-29 = 20/jam); kegunaannya mencegah follow-up menambah pesan otomatis pada percakapan yang sudah mendekati batas. **Batas yang diketahui:** follow-up memakai **nilai** batas yang sama dengan jalur AI (`org_settings.ai_reply_limit_per_hour`), sehingga pada batas yang kecil satu balasan AI dalam 1 jam terakhir sudah cukup membuat langkah follow-up dilewati (arah aman: tidak terkirim); label formulir Pengaturan Organisasi ("Batas balasan AI per percakapan per jam") belum menyebut follow-up.
- **Konteks AI.** Menurut pembacaan `buildContext` (`automation/ai-context.ts`), pesan keluar teks pada jendela konteks dipetakan ke giliran `assistant` tanpa membedakan sumber, sehingga jawaban AI berikutnya kemungkinan "melihat" follow-up sebagai giliran asisten. Tidak diubah di PR ini; **belum ada tes** yang membuktikannya.
- **`sweepSilentConversations` (D-31 `TIDAK_ADA_RESPON`)** mengabaikan pesan `follow_up` (§2.3): pelanggan tetap dianggap diam sejak jawaban AI terakhir. Pencatatan itu tidak mengirim apa pun.
- **Label sumber.** Tampilan pesan memakai "Follow-up otomatis" (label tetap; bukan lencana asal AI).

## 8. Kontrak inti (AGENTS.md §6)

**Tidak ada kontrak yang diubah.** Bagaimana kontrak yang tersentuh dipenuhi:

| Kontrak | Pemenuhan | Status |
|---|---|---|
| #1 Izin dan akses | Fungsi admin follow-up: flag → izin → akses percakapan (ADR-0047 §7). Runner tidak melayani pengguna | Dibuat, belum diuji |
| #3 Event masuk | Hook hanya **membatalkan**, tidak pernah memicu/menjadwalkan; history, echo, dan duplikat tidak membuat atau memperpanjang jadwal; pembatalan memakai jalur transaksi ingest (tersimpan durable lebih dulu, diproses idempoten) | Dibuat, belum diuji |
| #5 Pengiriman keluar | Kunci idempotensi `fu-<id langkah>` (UNIQUE); status mengikuti bukti provider; hasil tidak pasti ⇒ `belum_pasti` + rekonsiliasi; **tidak ada retry buta** | Dibuat, belum diuji |
| #6 Pemeriksaan ulang | Semua kondisi di titik komit (transaksi, percakapan terkunci) **dan** `preSend`; satu kondisi gagal ⇒ tidak kirim | Dibuat, belum diuji |
| #7 Kill switch | Global/channel/fitur/chat diperiksa di titik komit dan `preSend`; riwayat `engaged_at` (dibandingkan lintas jam aplikasi vs jam basis data; §9.1 butir 15); tidak pernah menyala/menghidupkan kembali sendiri. **Konfigurasi AI (`ai_answers`, penempatan agent, kill switch fitur `ai_reply`) tidak termasuk** (§9.1 butir 17) | Dibuat, belum diuji |

## 9. Batas jujur dan ASUMSI

### 9.1 Batas jujur

1. **Bentrok prompt §6 vs §7 (perlu penegasan pemilik).** Prompt §6 menyebut pemicu "sudah dibalas oleh TE One/AI/admin", sedangkan §7 mewajibkan batal pada "AI Off dengan alasan apa pun" dan "admin membalas / echo". Balasan admin dan echo **selalu** membuat AI Off (D-05; `admin_membalas`), sehingga **follow-up efektif hanya hidup sesudah balasan AI pada percakapan yang AI-nya Aktif**; percakapan yang dibalas manual tidak mendapat follow-up. Yang berlaku adalah §7 ("AI Off apa pun ⇒ batal"), dan ini ditegakkan di penjadwalan (`ai_tidak_aktif`, `sudah_berubah`) dan titik komit. Pemilik belum menegaskan bahwa ini yang dimaksud.
2. **Granularitas ± 60 detik** (interval pemeliharaan worker 60 detik, ditambah lama langkah pemeliharaan sebelumnya, termasuk pengurasan antrean masuk §5.6). Karena itu ada margin E′ (5 menit) dan toleransi keterlambatan (60 menit) — keduanya ASUMSI.
3. **Celah antara `preSend` dan panggilan Meta** (milidetik sampai sekitar 2 detik bila menunggu antrean batas kecepatan `acquireSendSlot`) tetap ada, sama dengan ADR-0040 §5: pembatalan yang commit tepat di celah itu **tidak dapat** menghentikan satu pengiriman. Titik komit terkunci dan `preSend` mempersempit, tidak menutup. Daftar penerima uji, arsip/operasional channel, dan nomor pengirim dibaca di titik komit/`preSend`, bukan dijamin sampai panggilan Meta.
4. **Galat baca flag ≠ flag mati (diperbaiki; rumusan awal "galat baca sesaat membatalkan semua jadwal aktif" DICABUT).** Galat baca flag tidak lagi membatalkan jadwal: penyapu melewati siklus (tanpa pembatalan massal), titik komit menunda, `preSend` melewati (§5.2, §5.5, §6.2). Konsekuensinya: selama flag tidak terbaca, tidak ada pengiriman dan tidak ada pembukuan penyapu pada siklus itu, dan galat yang berkepanjangan membuat langkah menunggu sampai terbaca atau terlambat melewati toleransi (`terlambat`). Flag dimatikan lalu dinyalakan dalam kurang dari satu siklus **tidak tercatat** sebagai pembatalan (kill switch tercatat lewat `engaged_at`; flag tidak punya riwayat serupa).
5. **Langkah `selesai` yang kemudian ditolak Meta lewat webhook status `failed`** tidak diubah menjadi `gagal` oleh penyapu; percakapan tetap ditandai `follow_up_gagal` oleh `flagFailedAfterAccept`. Langkah `belum_pasti` tidak diperbarui walau pesannya kemudian terekonsiliasi: **kebenaran status pengiriman = `messages.status`**.
6. **Jadwal tidak lahir bila proses mati tepat setelah job AI `selesai`** dan sebelum/saat pembuatan jadwal (tidak ada penyapu pembuat jadwal; "tanpa backfill" by design). Kegagalan hanya tercatat di log tanpa isi chat.
7. **Zona waktu dan ICU.** Perhitungan bertumpu pada `Intl` dengan data zona IANA di runtime. Image Node minimal tanpa ICU penuh membuat zona tidak dikenal ⇒ semua jadwal dilewati `tanpa_slot_sah` (aman, tetapi tidak ada follow-up). **Belum diverifikasi pada image production.** `getFollowUpSettings` tidak memvalidasi `org_settings.timezone` (diasumsikan sah karena divalidasi saat ditulis). Jam kirim yang melewati tengah malam tidak didukung.
8. **Deteksi opt-out sempit** (ADR-0047 §3) dan validasi isi teks heuristik (ADR-0047 §5): batas **lengkapnya** (kalimat berbelit, pengisi lebih dari tiga kata, kata kerja/objek lain di luar daftar bawaan 11 frasa seperti "berhenti kirim pesan", ejaan variasi seperti "setop", bahasa lain; pelanggan yang tidak terdeteksi dapat menerima FU-1 dan FU-2, berulang pada setiap balasan AI berikutnya, sampai admin menandai opt-out manual; serta kategori isi teks yang tidak diperiksa) tertulis di sana dan di ADR-0047 §11; admin dapat menambah frasa opt-out lewat pengaturan tanpa kode.
9. **Hook tidak menutup semua penulis.** Tim yang dinonaktifkan di tabel `teams` (`is_active = false`) tidak membatalkan jadwal secara langsung; titik komit menolaknya (`tim_dinonaktifkan`) pada waktunya. Pembatalan lewat `markConversationForReview` hanya bila penanda benar-benar ditulis.
10. **Beban pemeliharaan.** Setiap siklus kini memanggil runner walau flag mati: pembacaan dari kode menunjukkan dua pembacaan flag (penentu pengurasan antrean dan penyapu), satu SELECT jadwal aktif, dan empat pernyataan pembukuan penyapu; tidak berefek fungsional pada Tahap 1–5 tetapi **bukan nol kueri** (tidak diukur). Flag mati tidak menguras antrean masuk. Dengan flag menyala, setiap siklus menguras antrean masuk paling banyak 20 putaran (§5.6). Hook pesan pelanggan menambah satu pembacaan flag per pesan.
11. **Rate limit Meta** diperlakukan sebagai `gagal` + tanda walau sering sementara; admin yang meninjau.
12. **Pesan lama diklasifikasi ulang** (history menjadi pesan langsung) dapat membatalkan jadwal yang sah (konservatif: hanya membatalkan).
13. **Belum ada UI dan route**; **belum ada bukti nyata** apa pun (§12).
14. **Antrean masuk: pengurasan mengurangi, tidak menutup, celah (R-02/T6-R7).** Titik komit dan `preSend` hanya melihat tabel `messages`. Pengurasan `inbound_events` sebelum klaim (§5.6) hanya menangkap event yang dapat diklaim saat itu. **Tetap tidak terlihat:** event `processing` pada worker lain, event dikarantina (mis. `identitas_bentrok`) atau gagal yang menunggu backoff, webhook yang tiba antara pengurasan dan titik komit, dan celah antara pemeriksaan terakhir dan panggilan Meta. Akibatnya follow-up dapat terkirim kepada pelanggan yang baru saja membalas atau meminta berhenti ("stop"), tanpa tanda untuk admin. Pemeriksaan `inbound_events` pada titik komit **Belum dibuat**.
15. **Jam aplikasi vs jam basis data (KRM-06/DAI-06/T6-R5).** `kill_switches.engaged_at` ditulis dari **jam aplikasi** (`new Date()` di modul kill-switch, tidak diubah PR ini); `follow_up_schedules.created_at` dan `messages.received_at` memakai `DEFAULT now()` basis data = waktu **awal transaksi**, bukan jam dinding saat baris disisipkan. Perbandingan riwayat kill switch (`engaged_at > created_at`: `killSwitchSince`, LATERAL penyapu) karena itu melintasi dua jam. Pada satu host dengan NTP selisihnya kecil, dan awal transaksi lebih awal daripada penyisipan sehingga kekeliruannya konservatif (cenderung membatalkan). Bila jam aplikasi tertinggal dari jam basis data lebih lama daripada durasi kill switch yang menyala lalu dilepas, kill switch yang sudah dilepas **tidak terdeteksi** (jadwal dapat "hidup lagi", bertentangan dengan kontrak #7). **Tidak ada tes kemiringan jam.** Perbaikan yang tidak diambil: menulis `engaged_at` dengan `now()` SQL di modul kill-switch. Kasus serupa untuk `opt_out_revoked_at` (jam aplikasi) terhadap `messages.received_at`: ADR-0047 §3.
16. **DST (T6-R4).** `zonedToUtc` menggeser **maju** waktu dinding yang tidak ada (jam yang dilompati saat DST mulai). Bila jam kirim [S, E′] mencakup jam peralihan pada zona ber-DST, jatuh tempo FU-2 dapat melampaui target dan jatuh di luar [S, E′] maupun [S, E); langkah lalu dilewati `di_luar_jam_kirim` di titik komit (arah aman, tetapi FU-2 hilang diam-diam). Tinjauan mengamati pelanggaran hanya pada kombinasi zona ber-DST × jam kirim yang mencakup jam peralihan (contoh: Pacific/Chatham, jam kirim 02.00–03.20); angkanya tidak dicatat di sini. Klaim "tidak ada jatuh tempo di luar [S, E′]" (komentar `timing.ts`, `tabel-contoh-aturan-waktu.md`) **hanya benar untuk jam kirim yang tidak mencakup jam peralihan**. **Tidak berlaku untuk bawaan Asia/Jakarta (tanpa DST).** Perbaikan yang diusulkan (geser **mundur** ke slot sah sebelumnya, atau tandai `tanpa_slot_sah`) **tidak diterapkan**; tidak ada baris tabel contoh dan tes untuk jam kirim yang melintasi peralihan DST.
17. **Konfigurasi AI tidak menghentikan follow-up (KRM-04; perlu penegasan pemilik).** `evaluate` (titik komit dan `preSend`) dan `scheduleFollowUpAfterAiReply` **tidak memeriksa konfigurasi AI**: flag `ai_answers`, penempatan agent di channel, dan kill switch fitur `ai_reply` **tidak** membatalkan atau melewati follow-up (pipeline AI memeriksanya di `checkPreconditions`, follow-up tidak). **Yang menghentikan follow-up:** flag `follow_up`; kill switch global, channel, fitur **`follow_up`**, atau chat; AI Off (status AI percakapan, apa pun alasannya); jeda per chat; opt-out; nonaktif tim; dan pemicu lain di §6.1. Prompt §7 hanya menyebut flag `follow_up` dan kill switch `follow_up`. **Akibat:** bila operator mematikan flag `ai_answers` atau menonaktifkan agent (bukan kill switch/AI Off), percakapan yang sudah punya jadwal (sampai sekitar T+23 jam) tetap menerima FU-1/FU-2 dengan status AI percakapan `aktif`, dan pelanggan yang membalas follow-up itu tidak dijawab siapa pun bila AI mati secara global. Usul tinjauan (batalkan/lewati bila `ai_answers` mati atau channel tanpa penempatan agent aktif) **tidak diterapkan**; keputusan ini **menunggu penegasan pemilik**. Pegangan operator: untuk menghentikan follow-up gunakan kill switch/flag `follow_up` atau AI Off, **bukan** hanya mematikan `ai_answers`.
18. **Urutan kunci bukan jaminan yang dibuktikan** (§5.2). Klaim "tanpa deadlock" pada versi awal dicabut; yang ada adalah rancangan urutan searah pada jalur yang diketahui, dengan satu pengecualian (pemulihan sewa massal) dan ketergantungan pada trigger `messages_bump_conversation` untuk kunci percakapan di jalur ingest. Tes konkurensi yang ada di pohon kerja mencakup pesan pelanggan dan echo yang serentak dengan titik komit (`tests/integration/tahap6-followup-batal-percakapan.test.ts`, bagian H). Pada saat dokumen ini diperbarui, pencarian di `tests/` **tidak menemukan** tes khusus untuk skenario temuan KRM-01/R-01/DAI-02 (penutupan pasca-kirim FU-1 gagal/belum pasti, blok catch, `applyStop` tahap `sebelum_kirim`, atau penyapu yang serentak dengan hook pembatalan); penulisan tes itu **Belum dibuat**.
19. **Migrasi 0024 memindai tabel `messages` penuh** (DAI-03): dua `ADD CONSTRAINT … CHECK` tanpa `NOT VALID` dalam satu transaksi migrasi; tidak diukur; diterima pada skala pilot dengan saran ukur sebelum production — rincian dan preseden di [`docs/tahap-6/perubahan-database.md`](../tahap-6/perubahan-database.md).
20. **Dua izin follow-up tanpa penanda "Belum tersedia" (R-08).** `followup.manage` dan `followup.control` terdaftar `available: true` walau PR ini tidak punya route API maupun UI untuk fungsi yang mereka jaga (server menjawab 404 `FEATURE_DISABLED` selama flag mati). AGENTS.md §4 mewajibkan penanda "Belum tersedia" untuk fitur yang belum tersedia di UI; penanda itu **ditunda ke PR B2/C** dan dicatat sebagai **temuan terbuka**, bukan dianggap terpenuhi (ADR-0047 §6).

### 9.2 ASUMSI dan tafsiran (belum disahkan pemilik; dapat diubah tanpa kode kecuali dinyatakan)

| ASUMSI / tafsiran | Nilai | Diubah lewat |
|---|---|---|
| Margin akhir jam kirim E′ | **5 menit** | kode (`SEND_END_MARGIN_MIN`) |
| Toleransi keterlambatan langkah | **60 menit** | kode (`LATE_TOLERANCE_MIN`) |
| Sewa klaim dan jatah percobaan | **2 menit**, **3 percobaan** | kode (`LEASE_MS`, `MAX_ATTEMPTS`; sama dengan job otomatisasi) |
| Tafsiran D-06: FU-2 = slot sah terakhir **≤ target T+23j** (bergeser mundur) | §3.6 | kode (`planFollowUp`) |
| Tafsiran D-07: FU-1 di luar jam kirim **ditunda** ke jam buka berikutnya | §3.6 | kode |
| Tafsiran D-60: tim pemegang = `conversations.team_id`; diaktifkan eksplisit per `team_id` | ADR-0047 §1 | pengaturan tim |
| Pelanggan reaksi/stiker/lampiran membatalkan jadwal | §6.1 | kode |
| Percakapan "perlu ditinjau" tidak menerima follow-up | prompt §7 (ASUMSI di prompt) | kode |
| Hasil kirim gagal/tidak pasti ⇒ FU-2 dilewati | §5.4 | kode |
| AI Off apa pun ⇒ batal (§9.1 butir 1) | prompt §7 | menunggu penegasan pemilik |
| Konfigurasi AI (`ai_answers`, penempatan agent, kill switch fitur `ai_reply`) **tidak** menghentikan follow-up (§9.1 butir 17; KRM-04) | hanya flag/kill switch `follow_up`, kill switch global/channel/chat, AI Off, dan pemicu §6.1 | menunggu penegasan pemilik; kode bila diputuskan lain |
| Batas pengiriman otomatis untuk keputusan follow-up memakai nilai `ai_reply_limit_per_hour` yang sama dan menghitung `ai` + `follow_up` (§7) | ASUMSI D-29 = 20/jam | pengaturan organisasi (nilai); kode (sumber yang dihitung) |
| Pencabutan opt-out hanya memajukan batas pemindaian historis (`opt_out_revoked_at`; ADR-0047 §3) | tafsiran D-61 "sampai admin mencabut" | kode |
| Nilai bawaan jam kirim 08.00–21.30, FU-1 = T+120 menit, kata opt-out | keputusan D-58/D-59/D-61 (bukan ASUMSI), dapat diubah tanpa kode (ADR-0047) | pengaturan |

## 10. Perubahan pada tes yang sudah ada (diakui; tidak ada tes dihapus atau di-skip)

| Berkas | Perubahan | Sifat |
|---|---|---|
| `tests/unit/architecture.test.ts`, `tests/unit/tahap2-units.test.ts`, `tests/unit/tahap4-struktur-units.test.ts` | Tiga tes statis sebelumnya melarang **semua** jalur `follow-up` di `src/`. **Dipersempit**: `follow-up` sah **hanya di `src/modules/follow-up/`**; route, komponen, dan halaman follow-up (PR B2) **tetap dilarang**. `architecture.test.ts` menambah asersi bahwa modul itu memang ada (bukan asersi hampa) | **Pelonggaran sempit** — auditor memeriksa bahwa larangan Tahap 7–9 dan jalur non-modul tidak ikut longgar |
| `tests/unit/dashboard-module-status.test.ts` | Asersi "flag Tahap 6 tidak disebut/dinyalakan di migrasi, seed, skrip, deploy" sebelumnya mencari **substring** `follow_up`. Migrasi 0024 sah memuat nama tabel `follow_up_*` dan nilai sumber `'follow_up'`, sehingga asersi **diubah**: yang dilarang adalah **kunci flag persis** (`"follow_up"`/`'follow_up'`/`` `follow_up` ``) di seed/skrip/deploy (berkas `drizzle/` dikecualikan dari pola kunci persis) **dan** setiap **penulisan** (`INSERT`/`UPDATE`) ke `feature_flag_overrides` pada migrasi sesudah 0000 serta seed/skrip (pembacaan untuk bukti diizinkan). Keduanya tetap menangkap seed/migrasi yang menyalakan flag | **Diubah/diperketat sebagian** — bentuk asersi berbeda; diakui |
| `src/modules/feature-flags/module-status.ts` | Baris Beranda "Follow-up otomatis (FU-1/FU-2)" berubah dari **Belum dibuat** menjadi **Dibuat** (bukan `simulasi`/`nyata`; keterangan menyatakan UI, izin bertanda fitur, dan laporan belum ada serta tes belum dilaporkan) | Pembaruan status |
| `tests/helpers/db.ts` (`resetDb`) | `follow_up_settings`, `follow_up_team_settings`, `follow_up_text_versions` (append-only; dikosongkan lewat `TRUNCATE` oleh pemilik tabel), `follow_up_chat_controls`, `follow_up_schedules`, `follow_up_steps` ditambahkan ke daftar `TRUNCATE` pengosongan database uji. Tanpa ini tes yang menyisakan baris `follow_up_*` mengotori tes berikutnya; tidak ada tes yang dilemahkan | Pembantu tes |
| `tests/integration/tahap2-migration-retention.test.ts` | Daftar tag jurnal pada tes retensi berakhir di `0023_tahap6_template_whatsapp`; **bertambah satu tag di ujung** (`0024_tahap6_followup_penjadwal`), pola yang sama seperti ADR-0045 §2.6. Perubahan **sudah terlihat di pohon kerja** (hanya daftar tag; tidak ada asersi lain yang diubah); hasil tes tidak dicatat di sini | Mengikuti migrasi maju-saja |
| `tests/integration/tahap6-migrasi.test.ts` (tes migrasi PR A; **tidak diubah** di PR ini) | Tes ini menerapkan berkas SQL repository sampai 0022 lalu menjalankan sisanya lewat `runMigrations`, sehingga kini sisanya memuat 0023 **dan** 0024; asersinya ditambatkan pada indeks jurnal 23 dan jumlah entri jurnal (≥ 24). Ia **tidak memiliki asersi khusus 0024**; cakupan 0024 (database kosong dan snapshot data contoh sebagian 0000–0023) ada di berkas **baru** `tests/integration/tahap6-followup-migrasi.test.ts`. Kecocokan asersi PR A dengan adanya 0024 **tidak diklaim di sini**; auditor memeriksanya | Tidak diubah; kecocokan belum dibuktikan |
| `tests/integration/tahap6-flag-terpisah.test.ts` (tes PR A) | Tes statis "literal `follow_up` di `src/` hanya pada registri/ringkasan status flag dan registri kill switch" mengunci **daftar tepat tiga berkas** ber-literal itu (`feature-flags/index.ts`, `feature-flags/module-status.ts`, `kill-switch/index.ts`), keadaan PR A ketika `follow_up` belum dipakai kode apa pun. **Dilonggarkan** (judul tes diubah): daftar tepat itu diganti oleh (a) asersi registri (kunci flag `template_whatsapp` dan `follow_up` terdaftar; kill switch fitur `follow_up`/`template_send` tetap ada) dan (b) larangan literal `follow_up` pada **berkas khusus template** (`TEMPLATE_FILES`). Alasan: sejak PR B1 literal itu sah muncul di skema/migrasi (nilai sumber pesan), modul `follow-up`, dan berkas bersama lain (pembacaan kode saat ini: `ai-reply.ts`, `reply-limit.ts`, `escalation.ts`, `review.ts`, `worker.ts`, `roles-permissions/registry.ts`, `inbox-app.tsx`), sehingga daftar tepat tiga berkas tidak dapat dipertahankan. **Akibat:** literal `follow_up` kini boleh muncul di berkas `src/` mana pun di luar `TEMPLATE_FILES` tanpa tes yang gagal. Yang **tetap** dijaga di berkas yang sama: berkas template tidak memuat `follow_up`/`needFollowUp`, penjaga template = `requireFeature("template_whatsapp")`, dan tidak ada pemanggilan `requireFeature`/`isFeatureEnabled("follow_up")` di luar modul `follow-up` (R-06) | **Pelonggaran** (R-06) — diakui di sini; usul pengetatan yang tidak diambil: daftar eksplisit berkas non-follow-up yang boleh memuat literal itu |

Tes yang bergantung pada bentuk lama (mis. tes unit yang mengiris isi `flagFailedAfterAccept`) dijaga **tanpa mengubah tesnya**: perubahan `review.ts` dibuat sebagai baris delegasi di awal fungsi dan helper terpisah supaya struktur yang diasersi tetap sama.

## 11. Pengujian yang dituju (tag `@tahap-6`; hasil tidak dicatat di sini)

Cakupan yang dituju (bukan klaim hasil): **CCP 6.1** AI Off / opt-out / jeda / kill switch ⇒ 0 follow-up terkirim; **CCP 6.2** satu tes per pemicu pembatalan (§6.1) dan kondisi yang berubah tepat sebelum kirim (kill switch, AI Off, pelanggan membalas, jendela tertutup) ⇒ tidak kirim; **CCP 6.3** dua `runDueFollowUps` bersamaan pada langkah yang sama ⇒ tepat satu klaim dan satu pesan, sewa kedaluwarsa pada restart ⇒ kembali `terjadwal` lalu terkirim sekali, `attempts` habis ⇒ `gagal` + tanda; **CCP 6.4** tabel contoh waktu (≥ 14 kasus) dan sapuan sifat umum, hasil **identik** di `TZ` proses berbeda; **CCP 6.6** hasil tidak pasti ⇒ `belum_pasti` tanpa retry. Tambahan: menyalakan flag tidak membuat jadwal untuk percakapan lama; history/echo/duplikat tidak membuat jadwal; follow-up tidak mengubah `last_customer_message_at`, status AI, hitungan balasan admin/AI di laporan, dan `covers` AI; `evaluateReplyLimit` menghitung `follow_up`; konkurensi ingest versus titik komit tanpa galat deadlock pada skenario yang diuji (bukan bukti bahwa deadlock mustahil; §5.2, §9.1 butir 18); jalur impor `hooks.ts` tidak mencapai barrel `conversations-messages`/`inbox`/`automation`; migrasi pada DB kosong dan snapshot sebelumnya. Berkas tes yang ada di pohon kerja saat dokumen ini diperbarui (hanya nama; **jumlah dan hasil tidak dicatat di sini**): unit murni `tests/unit/tahap6-followup-{timing,optout,text,pengaturan,struktur}-units.test.ts`; integrasi `tests/integration/tahap6-followup-{jadwal,runner,asap,batal-kontrol,batal-percakapan,layanan,migrasi}.test.ts`; pembantu `tests/helpers/tahap6-followup.ts`. Perilaku hasil perbaikan tinjauan berikut **dituju** tetapi pada saat pembaruan ini pencarian nama di `tests/` **tidak menemukan** tes khususnya (tidak diklaim ada): pengurasan antrean masuk sebelum klaim (`drainInboundQueue`/`drainInbound`), galat baca flag (`flagUnreadable`/`flag_tidak_terbaca`: penyapu melewati siklus tanpa membatalkan, titik komit menunda, `preSend` melewati), parameter sumber `evaluateReplyLimit` (jalur AI menghitung `ai` saja), penutupan blok catch yang dijaga kepemilikan, dan konkurensi penutupan pasca-kirim melawan hook pembatalan (§9.1 butir 18). Dua tes di `tahap6-followup-runner.test.ts` (kasus batas pengiriman otomatis bersumber `follow_up` dan kasus "evaluateReplyLimit menghitung ai DAN follow_up") memanggil `evaluateReplyLimit` **tanpa argumen sumber** dan mengharapkan `follow_up` ikut dihitung; keduanya **mengasumsikan perilaku sebelum parameter sumber** (bawaan kini hanya `ai`) dan perlu disesuaikan oleh pemilik berkas tes; kecocokannya **tidak diklaim di sini**. Keberadaan, jumlah, dan hasil seluruhnya **dicatat pembangun di PR/laporan setelah dijalankan**, sengaja tidak di sini. Seluruh bukti berstatus **simulasi** (mock Meta, simulasi waktu) dan **bukan** bukti perilaku Meta nyata.

## 12. Perlu uji ulang nyata di staging (oleh pemilik/operator, bukan developer)

Prasyarat: syarat **D-50 butir (2)** terpenuhi lebih dulu; channel uji **bukan** Admisi/Hotline (Kemitraan, kandidat D-03); koneksi **terverifikasi**; penerima ada di daftar penerima uji; tim uji punya teks FU-1/FU-2 yang sah dan diaktifkan; flag `follow_up` dinyalakan oleh pemilik/operator (Super Admin) lewat halaman Feature flag. Hasil dicatat pemilik/operator.
1. **FU-1 terkirim ke nomor uji** pada jam yang dihitung aturan, di dalam jendela layanan; bukti status dari webhook nyata (`diterima_api` → `terkirim`/`diterima`/`dibaca`); `messages.body` = teks versi aktif.
2. **Nomor uji membalas setelah FU-1 terjadwal** ⇒ jadwal batal (`pelanggan_membalas`), tidak ada FU-2.
3. **AI Off** (ambil alih/matikan) ⇒ tidak ada follow-up; **kill switch** (global, channel, fitur, chat) ⇒ tidak ada follow-up dan **tidak hidup kembali** setelah dilepas.
4. **Balasan dari HP (echo)** ⇒ batal `echo_hp`.
5. **Zona waktu server nyata** (zona proses server dan versi ICU image production) ⇒ jam kirim benar dalam Asia/Jakarta (zona bawaan, tanpa DST; jam kirim yang melintasi peralihan DST pada zona ber-DST tidak didukung penuh, §9.1 butir 16).
6. **Perilaku Meta untuk teks bebas di dalam jendela** (diterima, urutan status; apakah ada penolakan tak terduga) dan perilaku pada nomor **coexistence**.
7. **Hasil tidak pasti** (timeout nyata) ⇒ `belum_pasti`, tidak ada pengiriman ulang.
8. Konfirmasi **pemilik** atas tafsiran dan ASUMSI §9.2 serta butir §9.1 nomor 1.

## 13. Alternatif yang tidak diambil

| Alternatif | Alasan ditolak |
|---|---|
| Memakai `automation_jobs` (kind baru) | §2.2: bahaya dispatch ke jalur simulasi, `UNIQUE(kind, trigger)`, tanpa status `dilewati`, pembatalan khusus AI |
| Membuat jadwal dengan memindai percakapan (backfill atau penyapu pembuat jadwal) | Melanggar "tanpa backfill" (prompt §9); menyalakan flag akan mengirim ke percakapan lama |
| Membatalkan lewat outbox `onCustomerMessage` | Tidak dipancarkan untuk pesan > 10 menit atau tanpa waktu terbukti (§6.1) |
| Mengandalkan `setAiState` saja untuk "admin membalas"/echo | Echo diabaikan bila waktu tak terbukti atau sebelum batas, dan `setAiState` tidak dipanggil bila AI sudah Off; alasan juga akan tercatat `ai_off:*` alih-alih `admin_membalas`/`echo_hp` |
| Memeriksa kondisi hanya di penyapu atau hanya di titik komit | Kontrak #6: periksa ulang di titik komit **dan** tepat sebelum Meta |
| FU-1 dimajukan ke jam tutup sebelumnya bila di luar jam kirim | Lebih awal dari T+N yang dimaksud; menambah risiko menabrak pelanggan yang masih aktif |
| Menghidupkan kembali jadwal setelah kill switch dilepas / AI diaktifkan kembali | Kontrak #7 dan prompt §7: jadwal yang batal tidak dihidupkan lagi; jadwal baru hanya lahir dari balasan AI berikutnya |
| Mengirim konfirmasi opt-out | D-61: tidak ada pesan konfirmasi |
| Retry otomatis pada hasil tidak pasti atau gagal | Kontrak #5 dan CCP 6.6 |
| Menjadwalkan follow-up di luar jendela dengan template | D-08: di luar lingkup dan tetap mati |
| Mengunci baris **percakapan** pada semua transaksi pasca-kirim dan penyapu (usul tinjauan KRM-01/R-01) | Dipilih alternatif kedua usul tinjauan: `settleStep`/`applyStop` mengunci baris **jadwal** sebelum menyentuh langkah (§5.2 butir 3); kunci percakapan tidak ditambahkan pada jalur itu |
| Membatalkan semua jadwal bila pembacaan flag gagal (rumusan awal, fail-closed) | Jadwal yang batal tidak pernah dihidupkan lagi; galat baca sesaat tidak boleh menjadi pembatalan permanen (§5.5, §6.2) |
| Menghitung pesan `follow_up` pada batas balasan AI untuk semua pemanggil (rumusan awal) | Satu follow-up dapat memicu eskalasi jawaban AI berikutnya pada batas kecil; kini hanya keputusan follow-up yang menghitungnya (§7) |
| Menulis `engaged_at` dengan `now()` SQL agar sejam dengan `created_at` | Mengubah penulisan di modul kill-switch (Tahap 1–5) di luar lingkup PR ini; dicatat sebagai batas jujur (§9.1 butir 15) |
