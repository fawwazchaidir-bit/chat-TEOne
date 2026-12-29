# ADR-0045 — Template WhatsApp: model data, sinkron manual, dan pengiriman manual dari inbox (Tahap 6, PR A)

- **Status:** **Dibuat** (26 Des 2026; Tahap 6 PR A); **sudah di-merge ke `main` (PR #105)** dan menunggu audit independen Gate 6. **[Pembaruan PR C, 28 Des 2026: status fitur sejak PR C = lihat [`docs/reports/tahap-6.md`](../reports/tahap-6.md) (paling tinggi **Terbukti simulasi (Meta tiruan); belum terbukti nyata**, bersyarat atas hasil uji yang diisi orkestrator di laporan itu); teks di bawah ini adalah status saat PR A ditulis dan dipertahankan sebagai riwayat.]** Status fitur menurut AGENTS.md §4 saat PR A ditulis: **Dibuat, belum diuji**. Kalimat **"terbukti simulasi"** (MockGraph, PostgreSQL nyata) baru boleh dipakai **setelah pembangun mencatat hasil pengujian PR ini di PR/laporan Tahap 6**; dokumen ini sengaja **tidak memuat jumlah atau hasil tes**. **Belum terbukti nyata**: tidak ada uji ke Meta sungguhan.
- **Pemicu:** prompt Tahap 6 (`docs/prompts/tahap-6.md`) §4 (sinkron daftar template), §5 (kirim template manual dari inbox), §11–§13 (izin, audit, database); D-04 (template manual masuk cakupan); AGENTS.md §7 (di luar jendela layanan hanya template yang disetujui dan sesuai WABA channel).
- **Gate masuk:** Gate 5 **LANJUT TERBATAS** (24 Des 2026). **D-31:** go-live **tanpa** follow-up. **Prompt Tahap 6 §1 (yang mengutip D-31)** menyebut satu flag `follow_up` untuk seluruh Tahap 6 — teks D-31 di `docs/decisions.md` sendiri **tidak menyebut flag apa pun**; **PR ini merevisi cakupan itu atas masukan peninjauan PR #105 (§9)**: fitur template (PR A) berada di balik flag **`template_whatsapp` (default MATI)**, sedangkan **`follow_up` (default MATI)** dicadangkan untuk follow-up **otomatis** FU-1/FU-2 (PR B) dan **tidak dipakai kode mana pun di PR A**. Revisi itu **belum disahkan pemilik** (ASUMSI, §8 dan §9.5).
  **D-50 butir (2)** (`docs/decisions.md`, 24 Des 2026): uji keselamatan nyata — di teks keputusan itu: U11 (ambil alih), U12 dan U12c (kill switch), U13 (pesan terlambat), U18 (balasan dari HP) — wajib selesai **sebelum** pengiriman otomatis Tahap 6 (follow-up) dinyalakan di staging. **Prompt Tahap 6 (`docs/prompts/tahap-6.md` §1)** menerapkannya pada flag `follow_up` dan menyebut daftar **U11, U12, U12c, U13, U18, U27, U28** (U27 dan U28 adalah Kelompok K di `docs/tahap-4/rencana-uji-nyata-gate-4.md`, dari perbaikan G4I-01/G4I-02; keduanya **bukan** bagian teks D-50 di `docs/decisions.md`). Syarat itu **mengikat flag `follow_up`** (pengiriman otomatis), **bukan** `template_whatsapp` (§9.3). Membangun kode boleh lebih dulu; menyalakan `follow_up` di staging tidak boleh sebelum syarat itu terpenuhi. PR ini **tidak** menyalakan flag mana pun, di lingkungan mana pun.
- **Menerapkan:** AGENTS.md §3.1 (channel operasional tidak disentuh), §3.6 (non-production hanya ke penerima uji), §3.7–§3.8 (tanpa klaim tanpa bukti), §5 (logika Meta hanya di `whatsapp-adapter`), §6 kontrak #1 (izin + cakupan channel + akses percakapan yang dialihkan), #5 (kunci idempotensi, status mengikuti bukti provider, tanpa retry buta), #6 (periksa ulang tepat sebelum kirim), §7 (jendela layanan, template sesuai WABA), §9 (audit tanpa isi chat), §10.1–§10.4 (regresi; fitur baru di balik flag mati).
- **Bertumpuk di:** ADR-0004 (konektor WhatsApp), ADR-0007 (akses percakapan yang dialihkan), ADR-0008 (mesin status AI), ADR-0025 (notifikasi staf D-42: pembangun payload template yang sama).
- **Migrasi 0023** (maju saja, expand-only; lihat `docs/tahap-6/perubahan-database.md`). **Kontrak inti (AGENTS.md §6) tidak diubah.** Kontrak #7 (kill switch) tidak diterapkan pada pengiriman **manual** — itu bukan perubahan kontrak, melainkan cakupannya (otomatisasi) yang sama seperti balasan manual Tahap 3 (§2.3.6).
- **Keputusan bisnis follow-up tidak dipakai di PR A:** D-06, D-07 (diputuskan pemilik 26 Des 2026), D-58 (waktu FU-1), D-59 (jam kirim), D-60 (tim dan teks) dan D-61 (opt-out) baru dipakai di PR B. ASUMSI yang berlaku di ADR ini terdaftar di §8.

## 1. Konteks

Sebelum PR ini, TE One hanya dapat mengirim pesan **teks bebas** dan media ke pelanggan, dan hanya di dalam jendela layanan 24 jam (`evaluateWindow`). Di luar jendela, pesan bebas ditolak dengan alasan "template = Tahap 6" (`docs/tahap-3/panduan-inbox.md`; `docs/tahap-2/arsitektur-konektor.md`). Satu-satunya pengiriman template yang ada adalah notifikasi eskalasi ke **nomor staf** (D-42, ADR-0025): nama template dan bahasa datang dari `org_settings`, tiga parameter dibuat kode (label alasan, nama tim, referensi pendek), tanpa data pelanggan, tanpa baris pesan dan tanpa daftar template di database.

Prompt Tahap 6 meminta dua hal untuk Bagian A: (1) daftar template yang disetujui Meta **per WABA channel**, disinkronkan manual dan teraudit; (2) pengiriman template **manual** dari inbox, termasuk di luar jendela 24 jam, dengan validasi server, kunci idempotensi, tanpa retry buta, dan penolakan template yang tidak APPROVED atau milik WABA lain (CCP 6.5, 6.6). Pembuatan dan pengajuan template ke Meta **di luar lingkup** (ASUMSI prompt §3: pemilik membuatnya di Meta Business Manager).

## 2. Keputusan

### 2.1 Model data

**Tabel `whatsapp_templates`** (`src/db/schema.ts`, migrasi 0023). Satu baris per **(`waba_id`, `name`, `language`)** — indeks unik `whatsapp_templates_unique`. Kunci memakai **WABA, bukan channel**, karena template milik WABA dan dua channel dapat berbagi satu WABA (pemetaan channel → WABA ada di `channel_connections.waba_id`). Tidak ada kunci asing ke `channels`.

| Kolom | Isi |
|---|---|
| `meta_template_id` | ID template di Meta (teks, boleh kosong) |
| `category`, `status` | **Teks mentah dari Meta**, huruf besar, dipotong 40 karakter. Himpunan nilai Meta terbuka, jadi tidak dibatasi CHECK. **Hanya `APPROVED`** yang boleh dipilih/dikirim (`TEMPLATE_APPROVED`); nilai lain (PENDING, REJECTED, PAUSED, DISABLED, atau nilai baru) otomatis tidak dapat dikirim |
| `parameter_format` | `POSITIONAL` (`{{1}}`) atau `NAMED` (`{{nama}}`); CHECK `whatsapp_templates_format` |
| `components` | Komponen **apa adanya** dari Meta (hanya objek; BODY/HEADER/FOOTER/BUTTONS dst.). Tidak memuat data pelanggan |
| `param_spec` | Turunan kode `{header: n, body: n}` (jumlah parameter per komponen). **Dihitung oleh `analyzeTemplate` pada setiap sinkron DAN dihitung ulang dari `components` saat kirim**; nilai tersimpan **hanya** dipakai pemilih/daftar — payload dan validasi parameter saat kirim selalu memakai hasil hitung ulang, bukan nilai tersimpan |
| `supported` + `unsupported_reason` | Dapat dikirim dari TE One atau tidak, beserta alasannya. **Fail-closed**: apa pun yang tidak dikenali ⇒ `supported = false` (§2.3.3, §7). Saat kirim, template ditolak bila `supported` tersimpan `false` **atau** analisis ulang dari komponen menyatakan tidak didukung |
| `first_seen_at`, `last_synced_at`, `updated_at` | `last_synced_at` = waktu sinkron **lengkap** terakhir yang melihat template ini; dipakai sebagai umur data saat kirim (§2.3.2) |
| `removed_at` | Terisi bila template **tidak lagi muncul** pada sinkron lengkap berikutnya. Baris **tidak dihapus** (pesan lama merujuk nama template); muncul lagi ⇒ `removed_at` dikosongkan |

CHECK lain: `whatsapp_templates_name` (huruf kecil/angka/garis bawah, panjang 1–512) dan `whatsapp_templates_language` (2–16 karakter). Indeks `whatsapp_templates_waba_idx` (`waba_id`, `status`).

**Kolom pada `messages`** (expand-only, nullable, tanpa default): `template_name`, `template_language`. CHECK **`messages_template_shape`**: kedua kolom **terisi bersama atau kosong bersama**, dan bila terisi pesan harus `direction = 'keluar'`, `source = 'te_one'`, `type = 'text'`. Maka tidak ada pesan masuk, echo, history, atau pesan AI yang dapat membawa penanda template.

**`messages.type` tetap `text` dan `messages.body` = teks hasil render** (header + isi + footer, parameter sudah diisi; tombol tidak ikut) — hasil render **lokal** dari salinan sinkron, bukan jaminan bahwa teks akhir yang Meta kirim identik (lihat §7). Alasan:
1. **CHECK `messages_type` tidak diubah** (jenis pesan baru akan menyentuh tabel yang dipakai seluruh Tahap 1–5 dan menambah risiko regresi).
2. Semua pembaca `body` tetap bekerja tanpa perubahan: pratinjau daftar inbox, pencarian isi pesan, konteks yang dibaca AI, ekspor/laporan.
3. Jenis `template` tidak diperlukan untuk menampilkan penanda: `template_name`/`template_language` cukup (inbox memetakan keduanya ke pesan).

Konsekuensi dari keputusan ini ada di §5 (AI Off, hitungan balasan admin).

### 2.2 Sinkron daftar template (`syncTemplates`, `src/modules/templates/service.ts`)

1. **Manual**, oleh pengguna dengan izin `template.sync` **pada channel itu** (dan `channel.view` pada channel itu — channel di luar cakupan dijawab 404); **tidak ada sinkron berkala** di PR ini (ditunda; prompt §4 mengizinkan, tidak mewajibkan).
2. **Urutan penjaga:** flag `template_whatsapp` (mati ⇒ **404 `FEATURE_DISABLED` sebelum pemeriksaan izin**, pola G5-06; flag `follow_up` **tidak** ikut diperiksa dan menyalakannya saja tidak membuka sinkron, §9.4), flag `whatsapp_connector`; channel di luar cakupan ⇒ 404 (`getChannel`); tanpa izin ⇒ 403; channel diarsipkan ⇒ 400 `CHANNEL_ARCHIVED`; **channel operasional (`is_operational`) ⇒ 403 `CHANNEL_OPERASIONAL`** (AGENTS.md §3.1); koneksi Meta belum ada ⇒ 409 `KONEKSI_BELUM_DIKONFIGURASI`; token Meta kosong ⇒ 409 `META_BELUM_DIKONFIGURASI`; **koneksi belum terverifikasi ⇒ 409 `KONEKSI_BELUM_TERVERIFIKASI`**; **WABA yang juga dipakai channel operasional ⇒ 403 `WABA_OPERASIONAL`**.
   - *Koneksi terverifikasi* berarti `channel_connections.verification_status = 'terverifikasi'`, hasil tombol **Periksa koneksi** di halaman Channel (`verifyConnection`, izin `channel.manage`): pemetaan nomor ke WABA dibuktikan ke Graph API **pada saat pemeriksaan**. Alasan syarat ini: "WABA cocok" (CCP 6.5) hanya bermakna bila pemetaan channel↔WABA↔nomor terbukti; WABA yang sekadar diketik admin bisa salah, dan sinkron akan membaca/menyimpan template WABA yang salah. Menyimpan ulang pemetaan yang **mengubah** WABA atau nomor mereset status menjadi `belum_diperiksa` (`saveConnection`), sehingga sinkron dan kirim berhenti sampai diverifikasi ulang.
   - *WABA operasional:* sinkron memeriksa apakah ada channel operasional yang pemetaannya memakai WABA yang sama (AGENTS.md §3.1: sinkron **membaca** WABA itu). Penjaga ini hanya efektif bila channel operasional punya baris koneksi dengan WABA tersebut di database TE One (§7).
3. **Panggilan Meta hanya di adapter**: `listMessageTemplates(wabaId, { after, limit })` di `whatsapp-adapter/client.ts` → `GET /{WABA}/message_templates` dengan `fields=id,name,language,status,category,parameter_format,components` dan `limit` (dijepit 1–100; sinkron memakai 100). WABA ID divalidasi (`^\d{5,30}$`) sebelum dipakai dalam path. Hanya kursor **`after`** yang diteruskan (dipotong 500 karakter): **URL `paging.next` tidak pernah diikuti** (supaya token akses tidak dikirim ke URL sembarang). **Tanpa percobaan ulang otomatis.**
4. **Semua-atau-tidak-sama-sekali.** Seluruh halaman diambil lebih dulu (di luar transaksi). Bila **satu** halaman gagal — rate limit, 4xx/5xx, timeout, jaringan, atau salah satu kegagalan lokal di bawah — **tidak ada baris yang diubah dan tidak ada template yang ditandai hilang**; audit `template.sync_failed` (WABA, kategori, nomor halaman) dan respons 409 `SINKRON_TEMPLATE_GAGAL` dengan teks `Sinkron template gagal: <kategori>. Daftar template yang tersimpan tidak diubah.` **Rate limit Meta ditampilkan apa adanya** (kategori "Batas kecepatan/kuota Meta tercapai"); pengguna yang memutuskan kapan mencoba lagi. Kegagalan lokal (fail-closed):
   - **`respons_tidak_dikenal`**: respons 2xx yang **bukan objek dengan larik `data`** (mis. badan bukan-JSON dari proxy) **atau** yang memuat `paging.next` tetapi tanpa kursor `paging.cursors.after` (daftar belum selesai dan tidak dapat dilanjutkan). Respons seperti itu **tidak pernah** diperlakukan sebagai "daftar kosong" atau "halaman terakhir", karena akan menandai semua template hilang;
   - **`kursor_berulang`**: Meta mengembalikan kursor `after` yang sudah pernah dikembalikan sebelumnya pada sinkron yang sama (daftar tidak akan pernah selesai);
   - **`terlalu_banyak_halaman`**: halaman ke-30 (`SYNC_MAX_PAGES`, ASUMSI) masih diikuti halaman berikutnya (> 30 halaman × 100 template).
5. **Penulisan** dalam satu transaksi dengan **advisory lock per WABA** (`pg_advisory_xact_lock(hashtext('whatsapp_templates:<waba>'))`): upsert setiap template yang diterima (status, kategori, komponen, `param_spec`, `supported`, `last_synced_at`, `removed_at = NULL`), lalu tandai `removed_at` pada baris yang **tidak** ada di hasil lengkap. Entri cacat dari Meta (nama/bahasa/status/kategori tidak sah) **dilewati dan dihitung** (`invalid`), tidak disimpan. Penandaan "berubah" membandingkan status, kategori, format parameter, status hilang sebelumnya, dan komponen dengan **JSON stabil** (kunci objek diurutkan, karena `jsonb` PostgreSQL mengurutkan ulang kunci sedangkan Meta tidak).
6. **Audit `template.synced`: hitungan saja, 9 kunci** — `wabaId`, `total`, `approved`, `supported`, `sendable`, `added`, `changed`, `removed`, `invalid`. Tanpa komponen, tanpa teks template. Ringkasan yang dikembalikan ke pemanggil memuat hitungan yang sama (+ `channelId`, `syncedAt`).

### 2.3 Pengiriman template manual (`sendTemplateToConversation`, `src/modules/inbox/actions.ts`)

Pola = `replyToConversation` (Tahap 3): akses → kebijakan penerima → **titik komit** (satu transaksi, percakapan dikunci) → `executeSend` → Meta tepat satu kali.

**2.3.1 Urutan**
1. **Rute:** pembungkus rute (sesi) dan validasi **bentuk badan permintaan** (zod; kunci tak dikenal ditolak) dijalankan lebih dulu, sehingga badan yang cacat dapat dijawab **400 `VALIDATION_ERROR` walaupun flag mati**. **Sesudah itu**, flag `template_whatsapp` mati ⇒ 404 `FEATURE_DISABLED` **sebelum pemeriksaan izin dan akses percakapan** (pola G5-06); lalu flag `inbox` dan `whatsapp_connector`. Flag `follow_up` tidak diperiksa di jalur ini.
2. `getConversationForAction(..., "template")`: percakapan di luar akses (membutuhkan `chat.view`) ⇒ 404; tanpa izin `template.send` ⇒ 403. **Aturan akses percakapan yang dialihkan ke tim lain (kontrak #1) berlaku sama** seperti aksi Tahap 3/5: akses hanya untuk percakapan itu, bukan seluruh channel.
3. Kunci idempotensi (`KEY_RE`, 8–100 karakter alfanumerik/`_`/`-`) dan `templateId` (UUID) divalidasi ⇒ 400 `VALIDATION_ERROR`. **Penerima tidak pernah diterima dari klien**; selalu identitas `wa_id` kontak percakapan di server.
4. Channel diarsipkan ⇒ 400 `CHANNEL_ARCHIVED`; **channel operasional ⇒ 403 `CHANNEL_OPERASIONAL`**; koneksi/token belum ada ⇒ 409 `KONEKSI_BELUM_DIKONFIGURASI` / `META_BELUM_DIKONFIGURASI`.
5. **Koneksi belum terverifikasi ⇒ 409 `KONEKSI_BELUM_TERVERIFIKASI`** dan audit `template.send_blocked` (alasan `koneksi_belum_terverifikasi`) — alasan sama seperti pada sinkron (§2.2).
6. Kontak tanpa identitas `wa_id` (mis. hanya BSUID) ⇒ 409 `KONTAK_TANPA_NOMOR_WA` (**ditolak, tidak menebak**).
7. **Kebijakan penerima (`recipientAllowed`)**: di non-production atau channel dalam mode uji (D-03), penerima **wajib ada di daftar penerima uji** (AGENTS.md §3.6); di luar daftar ⇒ 403 `RECIPIENT_NOT_ALLOWED` dan audit `inbox.send_blocked` (alasan + `to` tersamarkan).
8. Kunci idempotensi sudah dipakai untuk percakapan ini ⇒ hasil lama dikembalikan (`duplicate: true`), **tanpa** pesan atau transisi AI baru; kunci yang sama untuk percakapan lain ⇒ 409 `IDEMPOTENCY_KEY_REUSED`.
9. `loadValid` dijalankan sekali **sebelum** mengunci (gagal cepat), lalu lagi **di dalam transaksi** (§2.3.2).
10. **Titik komit**: kunci baris percakapan (`FOR UPDATE`) → cek ulang kunci idempotensi → baca ulang **WABA dan status verifikasi** koneksi channel **di dalam transaksi** (WABA berbeda atau tidak lagi terverifikasi ⇒ 409 `KONEKSI_BERUBAH`) → `loadValid` → render pratinjau → sisipkan pesan `diproses` (`type text`, `body` = teks render, `template_name`/`template_language`, `created_by`) → **status AI → Off** alasan `admin_membalas` (§2.3.5). Bila dua permintaan memakai kunci yang sama **bersamaan untuk percakapan lain**, indeks unik `messages_idempotency_unique` menolak sisipan kedua (kode PostgreSQL `23505`); kode menangkapnya dan menjawab 409 `IDEMPOTENCY_KEY_REUSED`, **bukan 500**. Untuk percakapan yang sama, kunci baris percakapan menyerialkan keduanya sehingga yang kedua melihat pesan pertama (`duplicate: true`).
11. `executeSend({ kind: "template" })`: batas kecepatan per nomor (`acquireSendSlot`; penuh ⇒ `gagal` PASTI, kategori `rate_limit`) → payload dari **`buildTemplate`** → **`preSend`** (§2.3.2, pemeriksaan terakhir) → `postMessage` **tepat satu kali** → klasifikasi: ada ID provider ⇒ `diterima_api`; 2xx tanpa ID ⇒ `belum_pasti` (`respons_tidak_dikenal`); timeout/jaringan/5xx ⇒ **`belum_pasti`**; 4xx ⇒ `gagal`. **Tidak ada percobaan ulang pada hasil apa pun** (kontrak #5, CCP 6.6). `biz_opaque_callback_data` = kunci idempotensi, sehingga webhook status dapat mengikat kembali ke baris pesan.

**2.3.2 Template dibaca ulang dari DB; penjaga bersama dan analisis ulang**
`sendBlockReason(template, wabaId, now)` adalah fungsi penjaga bersama "boleh dikirim?" untuk **titik komit** (`loadValid`, dua kali), **`preSend`**, dan kolom "dapat dikirim dari inbox?" pada **daftar channel**. Urutan alasan: `template_tidak_ditemukan` → `waba_tidak_cocok` (WABA template ≠ WABA koneksi channel **saat ini**) → `template_dihapus_di_meta` (`removed_at`) → `template_belum_disetujui` (status ≠ APPROVED) → `template_tidak_didukung` (`supported = false`) → `sinkron_kedaluwarsa` (umur `last_synced_at` > `TEMPLATE_MAX_SYNC_AGE_HOURS`).

- **Pemilih percakapan (`listSendableTemplates`) TIDAK memanggil `sendBlockReason`.** Ia memakai **filter SQL yang setara** (status = APPROVED, `supported`, `removed_at` kosong, `waba_id` = WABA koneksi channel, `last_synced_at` ≥ sekarang − umur maksimum) hanya sebagai kemudahan memilih. Karena itu pemilih **tidak menyaring** keadaan koneksi (terverifikasi atau tidak) dan tidak menghitung ulang analisis; template yang tampil di pemilih tetap dapat ditolak saat kirim. **Penjaga sebenarnya** = `sendBlockReason` + analisis ulang + pemeriksaan koneksi **saat kirim**.
- **Analisis ulang saat kirim:** `loadValid` memanggil `analyzeTemplate` pada **komponen tersimpan** dan memakai hasilnya (`supported`, `spec`) untuk validasi parameter serta pembangun payload; `param_spec`/`supported` tersimpan tidak dipercaya. Tidak didukung ⇒ 409 `TEMPLATE_TIDAK_DIDUKUNG` dan audit `template.send_blocked` (alasan `template_tidak_didukung`).
- Setiap penolakan template dicatat audit `template.send_blocked` (alasan, `templateId`/nama+bahasa, `to` tersamarkan) dan dijawab 409 dengan **kode huruf besar** dari alasan itu: `TEMPLATE_TIDAK_DITEMUKAN`, `WABA_TIDAK_COCOK`, `TEMPLATE_DIHAPUS_DI_META`, `TEMPLATE_BELUM_DISETUJUI`, `TEMPLATE_TIDAK_DIDUKUNG`, `SINKRON_KEDALUWARSA`. Parameter yang tidak sah dijawab 400 `TEMPLATE_PARAMETER_TIDAK_VALID` dan juga diaudit `template.send_blocked` (alasan `parameter_tidak_valid`, nama+bahasa; **tanpa nilai parameter**).
- **Pemeriksaan terakhir tepat sebelum panggilan Meta (`preSend`)** membaca template, WABA, **dan status verifikasi** koneksi **sekali lagi**. Bila koneksi tidak lagi terverifikasi ⇒ alasan `koneksi_belum_terverifikasi`; selain itu `sendBlockReason` terhadap WABA koneksi saat ini. Bila sejak titik komit template berubah (sinkron menandainya REJECTED/PAUSED/removed, WABA channel dipindah, data kedaluwarsa) atau verifikasi koneksi hilang ⇒ pesan ditandai **`gagal` PASTI** (belum ada panggilan ke Meta), kategori = alasan di atas, audit `inbox.send_blocked`. `preSend` **tidak** menghitung ulang komponen; payload dibangun di titik komit (§7).
- **`TEMPLATE_MAX_SYNC_AGE_HOURS` = 24 (ASUMSI; bukan keputusan pemilik).** Variabel lingkungan, rentang 1–720, dapat diubah tanpa kode. Template yang terakhir terlihat pada sinkron lengkap lebih dari itu ditolak dan pengguna diminta menyinkronkan ulang.
- **Alternatif yang ditolak: memanggil Meta per kiriman untuk memastikan status.** Menambah ketergantungan pada sinkron (dan rate limit/ketersediaan Meta) di **jalur kritis** kirim, dan menambah satu hasil yang tidak pasti sebelum pengiriman. Sebagai gantinya: salinan DB yang dibatasi umurnya, ditambah **lapis kedua di sisi Meta** — Meta sendiri menolak template yang tidak ada/dijeda/dinonaktifkan (kategori `template`, kode 132xxx; lihat §3–§4). Lapis kedua itu **bukan** pengganti penjaga kita (CCP 6.5 menuntut 0 template tak disetujui terkirim dari sisi TE One).

**2.3.3 Validasi parameter dan komponen yang didukung (`whatsapp-adapter/template-spec.ts`, modul murni tanpa DB/jaringan, dipakai server dan UI sehingga pratinjau = yang dikirim)**
- **Didukung:** BODY (parameter teks **posisional**, berurutan `{{1}}`…`{{N}}`), HEADER **TEXT** (≤ 1 parameter), FOOTER statis (tanpa variabel), tombol **QUICK_REPLY / PHONE_NUMBER / URL statis**. Tepat satu BODY.
- **Tidak didukung ⇒ `supported = false` dengan alasan** (tidak dapat dipilih/dikirim): parameter bernama; kategori AUTHENTICATION (OTP); HEADER non-TEXT (gambar/video/dokumen/lokasi); tombol URL dinamis, COPY_CODE, OTP, FLOW, MPM, CATALOG dst.; CAROUSEL; LIMITED_TIME_OFFER; komponen tak dikenal; penomoran variabel tidak berurutan dari `{{1}}`; variabel yang sama muncul dua kali.
- **Nilai parameter ditolak — tidak pernah dipotong, diisi pengganti, atau dinormalkan** — bila: bukan teks/kosong, berspasi di tepi, berisi baris baru atau tab, berisi **4 spasi berurutan atau lebih**, berisi **karakter kontrol atau karakter format tak terlihat** (kelas Unicode `Cc`/`Cf`, mis. NUL dan zero-width; alasan: "berisi karakter kontrol atau karakter tak terlihat"; NUL juga ditolak PostgreSQL sebagai teks), atau lebih dari **512 karakter** (`PARAM_MAX_LEN`). Jumlah parameter header dan isi harus **tepat** sama dengan spesifikasi hasil analisis. Aturan karakter/panjang ini **ASUMSI konservatif** (§3.2 dan §8).
- **Perbedaan UI dan server:** formulir UI **memangkas spasi di tepi** nilai sebelum validasi dan pengiriman; **server tidak memangkas** dan menolak nilai bersepasi tepi bila datang langsung dari pemanggil API. Isian UI tidak membatasi panjang lewat atribut `maxLength`: nilai lebih dari 512 karakter ditolak oleh validasi dengan pesan, bukan dipotong diam-diam.
- **Tidak ada batas panjang hasil render di kode.** Fakta Meta (header TEXT maks 60 karakter dan 1 parameter; BODY maks 1024 karakter saat pembuatan template; §3.1) dicatat sebagai fakta; kode TE One **tidak** memeriksa panjang hasil render, hanya `PARAM_MAX_LEN` per parameter. Meta tetap penjaga akhir (kategori `template`, mis. kode 132005 pada tabel galat).
- Di rute: `params.header` ≤ 10 entri dan `params.body` ≤ 30 entri, tiap nilai ≤ 2000 karakter, objek `strict` (kunci tak dikenal ditolak) — hanya penjaga ukuran; aturan sebenarnya di `validateParamValues`.

**2.3.4 Jendela layanan**
Template **tidak mensyaratkan** jendela layanan dan **tidak mengubah `last_customer_message_at`**. `executeSend` melewati pemeriksaan jendela untuk `kind: "template"`; pesan bebas (teks/gambar/PDF) tetap diblokir di luar jendela seperti sebelumnya. Hanya pesan pelanggan yang membuka/memperpanjang jendela (AGENTS.md §7; butir "apakah pengiriman template membuka jendela" di §3.2 dokumen ini).

**2.3.5 Status AI**
Mengirim template manual menyetel AI percakapan **Off** dengan alasan **`admin_membalas`** di titik komit — **sama dengan balasan manual** (Tahap 3), dan AI **tetap Off** walaupun pengiriman gagal/tidak pasti (admin sudah bertindak). **ASUMSI** (§8): alasan memakai `admin_membalas` agar konsisten; tidak ada alasan AI Off baru.

**2.3.6 Kill switch**
**Tidak berlaku** untuk pengiriman manual, sama dengan balasan manual Tahap 3 (prompt §5; kontrak #7 mengatur **otomatisasi**). `executeSend` untuk template tidak memanggil pemeriksaan kill switch dan `preSend` hanya memeriksa template/WABA/verifikasi koneksi. Pengiriman otomatis (follow-up, PR B) akan wajib memeriksa kill switch tepat sebelum kirim (kontrak #6/#7) lewat `preSend` yang sama.

**2.3.7 Audit**
`inbox.message_sent` (tipe `template`, `templateName`, `templateLanguage`, status, kategori, `to` tersamarkan), `template.send_blocked` (alasan: alasan §2.3.2, `koneksi_belum_terverifikasi`, `template_tidak_didukung`, `parameter_tidak_valid`), `inbox.send_blocked`, `template.synced`, `template.sync_failed`. **Tidak ada nilai parameter dan tidak ada teks hasil render di audit.** (Teks render ada di `messages.body` — itu isi chat sebagaimana pesan keluar lain.)

**2.3.8 Kode galat yang diperkenalkan PR ini (respons API)**
`KONEKSI_BELUM_TERVERIFIKASI` (409; sinkron dan kirim), `WABA_OPERASIONAL` (403; sinkron), `KONEKSI_BERUBAH` (409; kirim, di titik komit), `SINKRON_TEMPLATE_GAGAL` (409; kategori pada `details`), `TEMPLATE_PARAMETER_TIDAK_VALID` (400), `KONTAK_TANPA_NOMOR_WA` (409), serta kode huruf besar alasan penolakan template (§2.3.2). Kode yang sudah ada dan dipakai ulang: `FEATURE_DISABLED`, `CHANNEL_OPERASIONAL`, `CHANNEL_ARCHIVED`, `RECIPIENT_NOT_ALLOWED`, `IDEMPOTENCY_KEY_REUSED`, `KONEKSI_BELUM_DIKONFIGURASI`, `META_BELUM_DIKONFIGURASI`, `VALIDATION_ERROR`. Label teks alasan-alasan penolakan sebelum Meta (termasuk `koneksi_belum_terverifikasi`) berada di `TEMPLATE_BLOCK_LABEL` (`whatsapp-adapter/errors.ts`) dan digabung ke `CATEGORY_LABEL`.

### 2.4 Hubungan dengan notifikasi staf (D-42, ADR-0025)

- **Satu pembangun payload.** Pesan template ke staf (`buildStaffTemplate`) dan ke pelanggan (`executeSend` → `buildTemplate`) memakai **`buildTemplate`** di `whatsapp-adapter/client.ts`, dan keduanya memakai `postMessage`, `acquireSendSlot`, dan klasifikasi hasil yang sama. Itu memenuhi maksud prompt §4 ("jangan menduplikasi logika Meta"). **Batas jujur terhadap kalimat prompt:** `sendTemplateToStaff` **tidak** dipanggil untuk pelanggan — pengiriman pelanggan memerlukan baris pesan, kunci idempotensi, titik komit, dan `preSend`, yang tidak dimiliki jalur staf; keduanya berbeda di lapisan orkestrasi, sama di lapisan payload dan panggilan.
- **`buildStaffTemplate`/`templateParam` TIDAK dipakai untuk pelanggan.** `templateParam` (untuk staf) **mengubah** nilai: baris baru/tab → spasi, spasi ganda → satu, `trim`, dipotong 120 karakter, dan **kosong → "-"**. Itu aman untuk teks internal buatan kode, tetapi untuk pelanggan akan memalsukan isi dan **melanggar CCP 6.5** ("parameter kurang/kosong ⇒ 0 terkirim"). Karena itu pelanggan memakai `validateParamValues` yang **menolak** (§2.3.3).

### 2.5 Izin (sementara, PR A; ADR izin menyusul di PR C)

Registri (`roles-permissions/registry.ts`) **bertambah** tiga izin, semuanya `channelScoped: true`, `available: true`:

| Kunci | Berlaku pada |
|---|---|
| `template.view` | melihat daftar template WABA channel (`GET /api/v1/channels/{id}/templates`); `listChannelTemplates` menerima `template.view` **atau** `template.sync` |
| `template.sync` | sinkron manual daftar template channel |
| `template.send` | memilih dan mengirim template dari percakapan (aksi akses percakapan baru `template`, kontrak #1 berlaku) |

- **Izin pendamping yang tetap dibutuhkan** (tidak diubah): `channel.view` pada channel untuk melihat daftar dan menyinkronkan (halaman Channel; `getChannel`), dan `chat.view` pada percakapan untuk memilih dan mengirim (akses percakapan). Memverifikasi koneksi memerlukan `channel.manage` — izin yang terpisah dari tiga izin template.
- **`template.send` berdiri sendiri dari `chat.reply`.** Kirim template tidak memeriksa `chat.reply`; penolakan per pengguna atas `chat.reply` **tidak** menghentikan pengiriman template. Untuk menghentikan pengguna mengirim template, cabut atau tolak **`template.send`** juga (§7).
- **`template_followup.manage` TIDAK diubah** (tetap `available: false`, izin cadangan); pemecahan/penggantiannya untuk follow-up ditunda ke PR C. Registri hanya bertambah.
- **Tiga izin ini sengaja tanpa penanda `feature`** ("Fitur belum menyala" di UI peran). Alasan: tes G5-06 (`tahap5-g5-06-…`) mengunci **tepat 13** izin berpenanda fitur. Penanda "Fitur belum menyala" ditambahkan di **PR C** bersama izin follow-up (prompt §11 meminta pola G5-06), dengan pembagian flag dari §9: **izin `template.*` memakai penanda flag `template_whatsapp`**, **izin follow-up memakai penanda flag `follow_up`**. **Akibat sementara yang diketahui:** selama flag `template_whatsapp` mati, halaman peran/pengguna menampilkan tiga izin ini tanpa penanda "Fitur belum menyala" walaupun server menjawab 404 `FEATURE_DISABLED` — **hanya penanda UI yang tertunda; penegakan server sudah ada**. Menyalakan `follow_up` saja tidak mengubah apa pun pada ketiga izin ini. **[Pembaruan PR C, 28 Des 2026: ketiga izin kini bertanda `feature: template_whatsapp` dan keterangan penanda disusun per fitur; ADR izin gabungan yang dijanjikan di sini = [ADR-0049](0049-izin-tahap-6-template-dan-follow-up-serta-penanda-fitur-belum-menyala.md). `template_followup.manage` tetap cadangan tanpa penanda (ADR-0049 §2.2). Teks asli di atas dipertahankan sebagai riwayat.]**
- **Peran bawaan TIDAK diberi izin baru** (`seed-roles` tidak diubah). Default menolak; Super Admin harus memberikannya per peran/pengguna/channel secara eksplisit. Super Admin selalu lolos mesin izin.
- `getConversationDetail` menambah `can.template` dan `templatesEnabled` (= flag `template_whatsapp`) agar UI menandai "Belum tersedia" selama flag mati; itu hanya petunjuk tampilan, bukan penjaga. Selama flag mati, tab Template di komposer tampil **nonaktif dengan penanda "Belum tersedia"** (tanpa permintaan jaringan), dan panel sinkron di halaman Channel menampilkan "Belum tersedia"; API menjawab **404 `FEATURE_DISABLED`** (§2.3.1 butir 1 untuk urutan terhadap validasi badan).

### 2.6 Perubahan pada tes yang sudah ada (diakui di sini; tidak ada tes dihapus atau di-skip)

| Berkas | Perubahan | Sifat |
|---|---|---|
| `tests/unit/architecture.test.ts`, `tests/unit/tahap2-units.test.ts`, `tests/unit/tahap4-struktur-units.test.ts` | Tiga tes statis sebelumnya melarang berkas di `src/` yang namanya memuat `follow-up` **atau** `templates` (modul Tahap 6 belum boleh ada). Ketiganya **dipersempit**: kata `templates` diizinkan (modul `templates` ada di daftar modul AGENTS.md §5; rute `…/templates/…`), `follow-up` **tetap dilarang sampai PR B** | **Pelonggaran sempit** |
| `tests/unit/tahap2-units.test.ts` | Ditambah satu tes: `listMessageTemplates` hanya didefinisikan di `whatsapp-adapter/client.ts` dan hanya dipanggil dari `syncTemplates` (modul `templates`) | Aditif |
| `tests/unit/tahap4-simulator-units.test.ts` | Daftar identifier terlarang bagi simulator/mesin keputusan **bertambah** tiga: `sendTemplateToConversation`, `syncTemplates`, `listMessageTemplates` (daftar lama utuh) | Memperketat |
| `tests/integration/tahap2-migration-retention.test.ts` | Daftar tag jurnal yang diharapkan **bertambah** satu di ujung (`0023_tahap6_template_whatsapp`); 23 tag lama tidak berubah. Pola yang sama seperti penambahan migrasi sebelumnya (komentar di berkas itu merujuk ADR-0014/0015/0018/0019/0020; kini juga ADR-0045) | Mengikuti migrasi maju-saja |
| `src/modules/feature-flags/module-status.ts` | **`CURRENT_STAGE` dinaikkan dari 5 ke 6**, dan baris Tahap 6 "Template & follow-up" **dipecah menjadi dua baris** mengikuti pemisahan flag (§9): **"Template WhatsApp (kirim manual)"** (flag `template_whatsapp`) diubah dari `belum` menjadi `dibuat` (dengan berkas bukti dan catatan bahwa flag itu terpisah dari `follow_up`), dan **"Follow-up otomatis (FU-1/FU-2)"** (flag `follow_up`) tetap `belum` dengan bukti kosong. Efek pada tes Beranda (`tests/unit/dashboard-module-status.test.ts`, yang memakai `CURRENT_STAGE`): (a) asersi "tahap di atas `CURRENT_STAGE` berstatus `belum`" kini tidak lagi memaksa baris Tahap 6 `belum`; (b) asersi "modul pada tahap berjalan hanya `simulasi`/`dibuat`/`belum`" berpindah dari modul Tahap 5 ke modul Tahap 6, sehingga status modul Tahap 5 tidak lagi dibatasi asersi itu (masih dibatasi aturan "`nyata`/`nyata_sebagian` hanya bila gate tahap itu diputuskan"). PR ini **tidak mengubah status modul Tahap 5 mana pun** (diff hanya konstanta dan baris Tahap 6). Subjudul Beranda kini menyebut "Tahap 6 sedang dibangun di balik feature flag". Kenaikan **tidak** menyatakan Tahap 5 atau Tahap 6 diterima | **Pelonggaran tidak langsung (sempit)** — diakui; auditor memeriksa |
| `tests/unit/dashboard-module-status.test.ts` | Ditambah satu blok `@tahap-6` (baris Tahap 6 ada dan tidak berstatus `nyata`/`nyata_sebagian`; `simulasi` menuntut `docs/reports/tahap-6.md`; keterangan menyatakan follow-up belum dibuat; berkas bukti ada; tidak ada migrasi/seed/skrip/konfigurasi deploy yang menyalakan flag Tahap 6). Blok ini ditulis untuk satu baris "Template & follow-up"; pemisahan flag (§9) memecah baris itu menjadi dua, sehingga **blok `@tahap-6` yang sama disesuaikan agar mengacu ke dua baris itu** — rincian asersi yang sebenarnya ada di berkas tes (dan di laporan PR), bukan di sini. Tes lama (sebelum Tahap 6) tidak diubah | Aditif; disesuaikan pada §9 |
| `tests/helpers/db.ts` | `whatsapp_templates` ditambahkan ke daftar `TRUNCATE` pengosongan database uji | Pembantu tes |
| `tests/integration/tahap5-g5-06-izin-fitur-belum-menyala.test.ts`, `tests/unit/tahap5-g5-06-izin-fitur-units.test.ts` | Tes regresi `@tahap-5` (G5-06): `template_whatsapp` **ditambahkan** ke daftar flag tahap lain yang dinyalakan tanpa boleh menghapus penanda "Fitur belum menyala" Tahap 5. Jumlah izin berpenanda fitur (13) tidak berubah; tidak ada asersi lama yang dihapus atau dilonggarkan (§9) | Memperketat (aditif) |

Preseden pola: ADR-0004 (modul Tahap 2), ADR-0007 (modul Tahap 3), ADR-0012 §"Pelonggaran tes arsitektur (sempit)" (modul Tahap 5). Auditor memeriksa bahwa larangan Tahap 7–9 dan `follow-up` tidak ikut longgar.

## 3. Fakta dokumentasi Meta: yang terbaca dan yang tidak

> **Sumber dan batas.** Isi bagian ini berasal dari dua sumber: (a) komentar kode pembangun PR A (`client.ts`, `errors.ts`, `template-spec.ts`) yang mencatat bahwa halaman resmi *Message Template API*, *Template Components*, *send messages*, tabel *error codes*, dan referensi webhook `message_template_status_update` di bawah `developers.facebook.com/documentation/business-messaging/whatsapp/` **dibaca pada 26 Des 2026**; (b) **laporan agen pembaca halaman** (26 Des 2026) untuk tabel kode galat `https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes`. **Pembacaan itu dilakukan oleh agen pembaca halaman, bukan audit independen**, dan **penyusun dokumen ini tidak membaca ulang halaman Meta**. Halaman tidak memuat tanggal "terakhir diperbarui", jadi yang tercatat hanya **tanggal pembacaan**. Isi halaman adalah **data tidak tepercaya** (hanya dipakai sebagai acuan perilaku). **Auditor diminta membaca ulang halaman-halaman ini** sebelum menjadikannya dasar keputusan. Label: **[DIBACA]** = dilaporkan terbaca di halaman resmi pada 26 Des 2026 (bukan verifikasi independen) · **TIDAK terbaca** = tidak tertulis di halaman yang dibaca (≠ terbukti tidak ada).

### 3.1 Dipakai sebagai dasar ([DIBACA])
| Fakta | Dipakai di |
|---|---|
| `GET /{WABA-ID}/message_templates` menerima `fields`, `limit`, `after`/`before`; **tidak ada filter name/status** (disaring di sisi kita). Paging lewat `paging.cursors.after` dan `paging.next` | `listMessageTemplates`; `normalizeTemplateList` |
| Bentuk respons `{ data: [{ id, name, language, status, category, parameter_format, components }], paging: { cursors: { after }, next } }` | `normalizeTemplateList` |
| **Nilai `status`:** APPROVED, ARCHIVED, DELETED, DISABLED, IN_APPEAL, LIMIT_EXCEEDED, PAUSED, PENDING, PENDING_DELETION, REJECTED | status disimpan sebagai teks mentah tanpa CHECK; hanya `APPROVED` dapat dikirim (§2.1) |
| **Nilai `category`:** AUTHENTICATION, FREE_SERVICE, MARKETING, UTILITY | kategori disimpan teks mentah; AUTHENTICATION ⇒ tidak didukung (§2.3.3) |
| **Komponen:** BODY, BUTTONS, CAROUSEL, FOOTER, HEADER, LIMITED_TIME_OFFER; variabel posisional `{{1}}`, bernama `{{nama}}` (`parameter_format = NAMED`); **jenis tombol** (daftar lengkap jenisnya tidak disalin ke dokumen ini) | `analyzeTemplate`: hanya QUICK_REPLY, PHONE_NUMBER, URL statis yang didukung |
| **HEADER TEXT:** maks **60 karakter** dan **1 parameter** | "1 parameter" dipakai `analyzeTemplate`; batas 60 karakter **tidak diperiksa** kode |
| **BODY:** maks **1024 karakter** (saat pembuatan template) | **tidak diperiksa** kode (§2.3.3) |
| Webhook `message_template_status_update` **ada** | **tidak ditangani PR A** (§7) |
| **Kode galat** yang dibaca langsung dari tabel resmi (laporan pembaca halaman, 26 Des 2026), **satu daftar**: **131047, 131049, 131050, 131026, 131048, 131056, 131063, 131064, 130497, 132000, 132001, 132005, 132007, 132012, 132015, 132016** | `categorizeMetaError` (§4). Daftar ini **harus identik** dengan yang tertulis di kepala `whatsapp-adapter/errors.ts` |

Arti singkat kode yang tercatat untuk dokumen ini (arti kode lain **tidak disalin** penyusun; auditor membacanya dari tabel resmi): **131047** = pesan di luar jendela layanan 24 jam (butuh template); **131049** = pesan pemasaran tidak dikirim demi "healthy ecosystem engagement" (batas per-pengguna); **131050** = penerima berhenti menerima pesan pemasaran dari bisnis ini; **130497** = pembatasan lintas negara (disebut mencakup Indonesia); **132001** = template tidak ada pada bahasa itu atau belum disetujui; **132015** = template dijeda karena kualitas; **132016** = template dinonaktifkan permanen.

### 3.2 TIDAK terbaca (tidak tertulis di halaman yang dibaca)
| Hal | Perlakuan di kode/dokumen |
|---|---|
| **Aturan karakter dan panjang nilai parameter** (spasi berurutan, baris baru, tab, karakter kontrol/tak terlihat, panjang maksimum) | Batas **ASUMSI konservatif** (§8): nilai yang melanggar **ditolak**, tidak pernah dipotong/diisi. Kemungkinan menolak nilai yang sebenarnya sah di Meta (aman) — tetapi tidak dapat dibuktikan bahwa nilai yang lolos pasti diterima Meta |
| `language.policy` pada payload kirim | Tidak dikirim; hanya `language.code` |
| **Nama permission token** yang dibutuhkan untuk **membaca** template | Tidak disebut di halaman yang dibaca. Kegagalan izin muncul sebagai kategori `izin` ("Izin/akun WhatsApp Business tidak memadai") yang dapat ditindaklanjuti; **tidak ada klaim** bahwa permission tertentu cukup. Persetujuan Tech Provider/App Review tetap tindakan pemilik (`docs/tahap-2/checklist-tech-provider.md`) |
| **Apakah pengiriman template membuka/memperpanjang jendela layanan** | Tidak disebut Meta. **Kode tidak pernah menganggapnya membuka** (§2.3.4; AGENTS.md §7) |
| **Kebijakan pesan MARKETING di luar jendela** (batas per-pengguna, kualitas, opt-in) | Tidak dijadikan aturan di kode. Kode 131049/131050 hanya **dipetakan** ke kategori `pemasaran_dibatasi` tanpa retry |
| Perilaku template pada nomor **coexistence** (Business App) dan batas throughput template | Tidak diverifikasi (daftar yang memang wajib diverifikasi AGENTS.md §7 tidak diperluas oleh PR ini) |
| Pemetaan kode galat **lain** (190/102, 200–299/10/3/133010, 4/80007/130429, 131021, 131051–131053, 131000/131016, 100, 1/2, dan HTTP 401/403/429/5xx) | Disusun dari sumber **sekunder** (lihat tajuk `errors.ts`); **tidak** termasuk 16 kode yang dilaporkan terbaca di §3.1 |

## 4. Kode galat Meta yang relevan dan pemetaan kategori (`categorizeMetaError`)

> Kolom "kategori" adalah **perilaku kode** (`whatsapp-adapter/errors.ts`), bukan isi tabel Meta. Hanya 16 kode di §3.1 yang dilaporkan terbaca di tabel resmi.

| Kode / kondisi | Kategori | Tindakan TE One |
|---|---|---|
| 131047 | `jendela_layanan` | tidak diharapkan pada template (jendela tidak disyaratkan oleh kode); bila Meta tetap mengembalikannya, diperlakukan sebagai kegagalan menurut klasifikasi umum (4xx ⇒ `gagal` PASTI) dan dicatat apa adanya |
| **131049**, **131050** | **`pemasaran_dibatasi`** (baru) | gagal PASTI (4xx), **tanpa retry**; pesan "Pesan pemasaran dibatasi Meta (batas per-pengguna atau penerima berhenti menerima pemasaran)" |
| **130497** | **`pembatasan_negara`** (baru) | gagal PASTI, tanpa retry |
| 132000–132999 (termasuk 132000, 132001, 132005, 132007, 132012, 132015, 132016) | `template` | gagal PASTI; mencakup template tidak ada/dijeda/dinonaktifkan (lapis kedua, §2.3.2) |
| 131048, 131056; 4, 80007, 130429; HTTP 429 | `rate_limit` | ditampilkan apa adanya; **tanpa retry otomatis** |
| 131026, 131021 | `penerima_tidak_valid` | gagal PASTI |
| **131063, 131064** | **tidak dipetakan khusus** ⇒ `tidak_dikenal` (kecuali status HTTP 401/403/429/5xx menentukan kategori) | aman (tidak dianggap berhasil). Kedua kode dilaporkan terbaca di tabel resmi tetapi **belum diberi kategori sendiri** di PR A (§7) |
| 190, 102 | `autentikasi` | token ditolak/kedaluwarsa; sinkron dan kirim gagal |
| 10, 3, 133010, 200–299 | `izin` | izin/akun tidak memadai |
| 100 | `parameter` | gagal PASTI |
| 1, 2, 131000, 131016; HTTP 5xx; timeout; jaringan | `server_meta` / `timeout` / `jaringan` | **`belum_pasti`** untuk kirim (5xx, timeout, jaringan): rekonsiliasi, **bukan retry** |
| lainnya | `tidak_dikenal` | aman (tidak dianggap berhasil) |

Untuk **sinkron** (GET), kegagalan tidak membuat pesan; kategori dipakai pada teks galat dan audit `template.sync_failed`. Kategori lokal sinkron: `respons_tidak_dikenal`, `kursor_berulang`, `terlalu_banyak_halaman` (§2.2).

## 5. Konsekuensi

- (+) **Penjaga kirim** berada di `sendBlockReason` (titik komit, `preSend`, kolom daftar channel) ditambah analisis ulang komponen dan pemeriksaan koneksi saat kirim; pemilih percakapan hanya filter SQL setara untuk kemudahan memilih (§2.3.2). Template yang statusnya berubah sesudah dipilih ditolak sebelum panggilan Meta.
- (+) Tidak ada perubahan pada `messages_type`, mesin status AI, atau kontrak inti; fitur seluruhnya mati bersama flag `template_whatsapp` (404 sebelum izin). Flag `follow_up` terpisah dan tidak dipakai di PR A (§9).
- (+) Pengiriman memakai pola dan kunci idempotensi yang sama dengan balasan manual; klik ganda menghasilkan satu pesan.
- (−) **Template manual terhitung sebagai balasan admin** karena `source = 'te_one'` dan `direction = 'keluar'`: (a) laporan Tahap 5 (`reports/metrics.ts`, `reports/export.ts`) menghitung pesan keluar bersumber `te_one` berstatus `diterima_api`/`terkirim`/`diterima`/`dibaca` sebagai balasan, dan pada metrik waktu sampai admin membalas sesudah eskalasi sebagai balasan manusia; (b) pada eskalasi AI, notifikasi staf D-42 memeriksa "admin sudah menangani" dan **dilewati** (`admin_sudah_menangani`) bila ada pesan keluar `te_one`/`whatsapp_business_app` setelah eskalasi — jadi template manual **menenangkan** peringatan eskalasi walaupun isinya hanya template. Ini **didokumentasikan, tidak diubah** (mengubahnya menyentuh Tahap 4–5).
- (−) Mengirim template menyetel AI Off (§2.3.5), termasuk bila pengiriman gagal.
- (−) Ketergantungan pada sinkron manual: template yang disetujui atau dicabut di Meta baru terlihat setelah seseorang menyinkronkan; data lebih tua dari `TEMPLATE_MAX_SYNC_AGE_HOURS` ditolak, jadi **tanpa sinkron rutin pengiriman template akan berhenti setelah batas itu** (perilaku aman, tetapi perlu disadari operator).
- (−) Sinkron dan kirim kini mensyaratkan **koneksi terverifikasi**: operator harus menjalankan **Periksa koneksi** (izin `channel.manage`) lebih dulu, dan setiap perubahan WABA/nomor mereset status itu.
- (−) Tiga izin baru tampil tanpa penanda "Fitur belum menyala" sampai PR C (§2.5).

## 6. Alternatif yang tidak diambil

| Alternatif | Alasan ditolak |
|---|---|
| Jenis pesan baru `template` di `messages.type` | Mengubah CHECK `messages_type` yang dipakai Tahap 1–5; pencarian/pratinjau/konteks AI perlu diubah satu per satu |
| Memanggil Meta per kiriman untuk memeriksa status | Menambah ketergantungan sinkron di jalur kritis dan satu hasil tidak pasti; lapis kedua sudah ada di sisi Meta (§2.3.2) |
| Memakai `templateParam`/`buildStaffTemplate` untuk pelanggan | Mengubah/mengisi nilai; melanggar CCP 6.5 (§2.4) |
| Mengikuti `paging.next` | Mengirim token akses ke URL yang tidak kita kendalikan |
| Menganggap respons tanpa `data` atau `paging.next` tanpa kursor sebagai "daftar kosong/halaman terakhir" | Menandai semua template hilang karena respons cacat; ditolak, dipakai fail-closed (§2.2) |
| Menghapus baris template yang hilang di Meta | Pesan lama merujuk nama template; tabel append-ish lebih mudah diaudit; ditandai `removed_at` |
| Sinkron dan kirim tanpa syarat koneksi terverifikasi | "WABA cocok" (CCP 6.5) tidak berarti bila pemetaan WABA/nomor tidak pernah dibuktikan ke Graph API |
| Memercayai `param_spec`/`supported` tersimpan saat kirim | Nilai tersimpan bisa usang atau diubah di luar jalur sinkron; dihitung ulang dari komponen (§2.3.2) |
| Sinkron berkala di worker | Ditunda: perlu penjadwalan, penanganan rate limit Meta, dan tindak lanjut webhook status; prompt hanya mengizinkan |
| Menangani webhook `message_template_status_update` | Ditunda sebagai tindak lanjut (§7); sinkron manual cukup untuk PR A |
| Penanda `feature` pada tiga izin baru sekarang | Mematahkan tes G5-06 yang mengunci tepat 13 izin; ditunda ke PR C (§2.5) |
| Alasan AI Off baru untuk template | Menyentuh mesin status AI (Tahap 3/4); tidak perlu untuk PR A |

## 7. Batas jujur

- **Komponen yang tidak didukung** (§2.3.3) membuat sebagian template Meta **tidak dapat dikirim dari TE One** walaupun APPROVED; pengguna melihat alasannya di halaman template channel. Header media, tombol URL dinamis, parameter bernama, OTP, flow, katalog, carousel, dan limited-time offer = **Belum dibuat**.
- **Sinkron berkala:** **Belum dibuat**. Webhook `message_template_status_update` ada di dokumentasi Meta tetapi **tidak ditangani** PR A: normalizer webhook hanya mengenal field `messages`, `smb_message_echoes`, `history`, dan `smb_app_state_sync` (`whatsapp-adapter/normalize.ts`); field lain — termasuk ini, bila di-subscribe di Meta — diproses sebagai event `unknown` dengan alasan `field_tidak_dikenal` (disimpan, tidak diterapkan). Status template berubah **hanya lewat sinkron manual**. Penanganan webhook itu = **tindak lanjut** yang dicatat.
- **BSUID-only ditolak:** kontak tanpa `wa_id` tidak dapat dikirimi template (§2.3.1).
- **Template manual = balasan admin** pada laporan Tahap 5 dan menenangkan peringatan eskalasi D-42 (§5).
- **`resolveUncertainManually`** (menyelesaikan pesan `belum_pasti` secara manual) tetap memerlukan izin **`integration.test`** (batas lama, **tidak diubah**): admin tanpa izin itu tidak dapat menyelesaikan pesan template yang `belum_pasti`; rekonsiliasi otomatis (`reconcileUncertain`, webhook status) tetap berjalan.
- **Batas tampilan dan penanda terpotong:** daftar template channel memuat paling banyak **500** baris dan pemilih paling banyak **200** template layak kirim. Respons API kini menyertakan penanda **`truncated`** (benar bila ada lebih banyak dari batas itu). **Pada keadaan kode saat dokumen ini ditulis, tampilan (halaman Channel dan pemilih di inbox) belum membaca atau menampilkan penanda itu**, sehingga pengguna belum diberi tahu secara visual bahwa daftarnya terpotong. Perbarui kalimat ini bila UI menampilkannya.
- **Hitungan `changed` pada sinkron** kini dibandingkan dengan **JSON stabil** (kunci objek diurutkan), sehingga **tidak lagi membengkak** oleh perbedaan urutan kunci `jsonb`; yang dibandingkan: status, kategori, format parameter, status "hilang" sebelumnya, dan komponen. Perubahan `meta_template_id` saja tidak dihitung "berubah". Hitungan hanya mempengaruhi angka di audit/ringkasan, bukan data.
- **Sinkron bersamaan** pada WABA yang sama: pengambilan halaman terjadi di luar kunci; hanya penulisan diserialkan advisory lock. **Yang selesai terakhir menang**, sehingga data dapat **mundur ke hasil sinkron yang lebih lama** (jarang). Tidak ada pelanggaran CCP 6.5 karena pemeriksaan kirim membaca baris pada saat itu; namun salinan paling mutakhir tidak dijamin, dan lapis kedua Meta (kode 132xxx) tetap menolak template yang dijeda/dinonaktifkan.
- **Kunci idempotensi tidak terikat pada muatan.** Kunci yang sama dengan template atau parameter **berbeda** untuk percakapan yang sama dijawab `duplicate: true` atas **pesan pertama** (tanpa kirim baru). **Klien API wajib memakai kunci baru untuk setiap niat kirim**; UI melakukannya (kunci dirotasi saat template/parameter berubah, setelah sukses pilihan template dikosongkan, dan hanya dipertahankan untuk percobaan ulang jaringan yang sama).
- **Pengiriman serentak ke kunci yang sama** dilindungi: untuk percakapan yang sama oleh kunci baris percakapan (`FOR UPDATE`), untuk percakapan berbeda oleh indeks unik `messages_idempotency_unique` (⇒ 409 `IDEMPOTENCY_KEY_REUSED`, bukan 500).
- **Cakupan "pemeriksaan ulang tepat sebelum kirim"** (kontrak #6): `preSend` memeriksa ulang **template, WABA, dan verifikasi koneksi**. **Tetapi** daftar penerima uji, status arsip/operasional channel, dan nomor pengirim (`phone_number_id`/koneksi) dibaca **di awal permintaan**; jendela antara pembacaan itu dan panggilan Meta berkisar milidetik hingga sekitar **2 detik** bila menunggu antrean batas kecepatan (`acquireSendSlot`, menunggu maksimum 2 detik) — sama seperti balasan manual Tahap 3. `preSend` juga **tidak menghitung ulang komponen**: payload dibangun di titik komit; bila sinkron mengubah komponen template di antara titik komit dan `preSend`, payload tetap yang dibangun di titik komit.
- **`messages.body` = render LOKAL** dari salinan sinkron dan nilai parameter, **bukan jaminan teks akhir** yang Meta kirimkan: Meta menyusun pesan dari definisi template di sisinya, yang dapat berubah sesudah sinkron terakhir.
- **Verifikasi koneksi** membuktikan pemetaan WABA/nomor ke Graph API **pada saat verifikasi**; bukan jaminan terus-menerus (token dicabut atau WABA diubah di sisi Meta tidak terdeteksi sampai pemeriksaan ulang). Penjaga hanya memeriksa `verification_status = 'terverifikasi'` dan **tidak membedakan `verification_mode`** `simulasi` (mock) dari `nyata` (Meta); di lingkungan dengan endpoint Meta asli, pastikan verifikasi dilakukan terhadap endpoint itu.
- **Pemilih dan daftar channel tidak memeriksa koneksi:** kolom "Dapat dikirim" dan pemilih di inbox dapat menampilkan template yang kemudian ditolak saat kirim dengan 409 `KONEKSI_BELUM_TERVERIFIKASI` (pesan jelas, tidak ada panggilan Meta). Tombol sinkron di halaman Channel juga tidak menonaktifkan diri untuk koneksi yang belum terverifikasi; server yang menolak.
- **`WABA_OPERASIONAL` terbatas pada pemetaan di database TE One:** sinkron hanya menolak bila ada channel operasional **yang dipetakan** ke WABA yang sama. WABA operasional yang tidak dipetakan ke channel mana pun di TE One tidak terdeteksi oleh penjaga ini; larangan AGENTS.md §3.1 dan guard CI nomor operasional tetap berlaku.
- **`template.send` berdiri sendiri dari `chat.reply`:** penolakan per pengguna atas `chat.reply` **tidak** menghentikan pengiriman template. Untuk mencabut kemampuan kirim, cabut/tolak **`template.send`** (dan `template.sync`/`template.view` bila perlu) juga.
- **Kode galat 131063 dan 131064** dilaporkan terbaca di tabel resmi tetapi **belum dipetakan** ke kategori khusus (jatuh ke `tidak_dikenal` bila status HTTP tidak menentukan); pemetaan menyusul bila artinya dikonfirmasi auditor.
- **Tanpa pelindung DB tambahan** pada `whatsapp_templates` (tidak ada trigger append-only, tidak ada pencabutan hak DELETE): "baris tidak dihapus" adalah konvensi kode, bukan penjaga DB.
- **Batas kecepatan kirim** (`acquireSendSlot`) per proses, seperti jalur kirim lain (T2-F10).
- **Pengujian:** UI **belum diuji di browser** pada dokumen ini. Spec E2E (`tests/e2e/tahap6-template.spec.ts`) dan tes lain **ditulis**, tetapi hasilnya **dicatat pembangun di laporan setelah dijalankan**, bukan di sini.
- **Tidak ada bukti nyata.** Tidak satu pun panggilan `message_templates` atau pengiriman template ke Meta sungguhan yang pernah dilakukan; status: **Dibuat, belum diuji**; **terbukti simulasi** hanya setelah hasil dicatat pembangun; **belum terbukti nyata**.

## 8. ASUMSI yang dipakai

| ASUMSI | Nilai | Diubah lewat |
|---|---|---|
| `TEMPLATE_MAX_SYNC_AGE_HOURS` (umur maksimum salinan template untuk boleh dikirim) | **24 jam** (1–720) | variabel lingkungan; **bukan keputusan pemilik** |
| `PARAM_MAX_LEN` (panjang maksimum satu nilai parameter) | **512** karakter | kode (`template-spec.ts`) — konservatif, bukan batas Meta terverifikasi |
| Aturan karakter nilai parameter (tanpa spasi tepi, tanpa baris baru/tab, < 4 spasi berurutan, tanpa karakter kontrol/format tak terlihat) | seperti §2.3.3 | kode — konservatif |
| `SYNC_MAX_PAGES` (halaman sinkron, 100 template per halaman) | **30** | kode (`service.ts`) |
| Alasan AI Off saat template manual terkirim | `admin_membalas` | kode — konsisten dengan balasan manual |
| Izin sementara PR A | `template.view`, `template.sync`, `template.send` | PR C dapat menyusun ulang (ADR izin) |
| Daftar komponen didukung | BODY posisional, HEADER TEXT ≤ 1 parameter, FOOTER statis, tombol QUICK_REPLY/PHONE_NUMBER/URL statis | kode (`analyzeTemplate`); fail-closed |
| Pembuatan/pengajuan template dilakukan pemilik di Meta Business Manager | prompt §3 | — |
| **Pemisahan flag** (revisi cakupan flag pada prompt Tahap 6 §1; D-31 sendiri tidak menyebut flag): template manual di balik `template_whatsapp`, follow-up otomatis di balik `follow_up`; keduanya default MATI | seperti §9 | **Diputuskan: D-62** (pemilik, 27 Des 2026; §9.5). Sebelumnya ASUMSI usulan pembangun atas masukan peninjauan PR #105 |

## 9. Pemisahan flag: `template_whatsapp` dan `follow_up` (revisi cakupan flag atas masukan peninjauan PR #105)

Bagian ini **menggantikan** semua kalimat lain di ADR ini (dan di dokumen PR A) yang menyebut fitur template berada di balik flag `follow_up`; bila ada yang tertinggal, bagian ini yang berlaku.

### 9.1 Konteks: masukan peninjauan PR #105
Peninjauan PR #105 menemukan bahwa **satu flag `follow_up` dipakai untuk dua fungsi**: membuka fitur template **manual** (ada sekarang, PR A) dan, nanti, follow-up **otomatis** FU-1/FU-2 (PR B). Akibatnya, untuk menguji template di staging flag itu harus dinyalakan, padahal **D-50 butir (2)** mewajibkan uji keselamatan nyata (U11, U12, U12c, U13, U18; prompt Tahap 6 §1 menambah U27, U28) selesai **sebelum pengiriman otomatis Tahap 6 menyala di staging**. Dua tujuan itu bertabrakan: menguji template berarti menyalakan flag yang syaratnya belum terpenuhi, atau template tidak dapat diuji sama sekali.

### 9.2 Keputusan: dua flag, keduanya default MATI
Keduanya terdaftar di `src/modules/feature-flags/index.ts` (tahap 6) dan **mati secara bawaan** (AGENTS.md §10.4):

| Flag | Label di halaman Feature flag | Mengendalikan | Dipakai kode di PR A? |
|---|---|---|---|
| **`template_whatsapp`** (baru) | "Template WhatsApp (sinkron daftar dari Meta dan kirim manual oleh admin; bukan otomatisasi)" | Seluruh fitur PR A: sinkron daftar, daftar channel, pemilih, dan kirim template manual (rute API, penjaga `needTemplateFeature()` di `templates/service.ts`, `templatesEnabled` di `inbox/list.ts`, `templatesOn` di halaman Channel, tab Template dan panel sinkron di UI) | **Ya** |
| **`follow_up`** (sudah terdaftar; label diubah) | "Follow-up otomatis (FU-1/FU-2)" | Follow-up otomatis FU-1/FU-2 (PR B): penjadwal, pembatalan, opt-out | **Tidak** — tidak ada kode PR A yang memanggilnya; kosong sampai PR B1 |

- Penjaga template di kode memakai `requireFeature("template_whatsapp")`; pola tidak berubah (mati ⇒ **404 `FEATURE_DISABLED` sebelum pemeriksaan izin**, §2.3.1 untuk urutan terhadap validasi badan).
- **Kill switch tidak berubah.** Kill switch fitur `follow_up` dan `template_send` di modul `kill-switch` adalah tombol penghenti **otomatisasi** (kontrak #7), bukan flag. Pengiriman template manual tetap tidak terkena kill switch (§2.3.6).
- Baris Beranda (`module-status.ts`) dipecah menjadi dua dengan status sendiri: "Template WhatsApp (kirim manual)" = **Dibuat, belum diuji**; "Follow-up otomatis (FU-1/FU-2)" = **Belum dibuat**.

### 9.3 Alasan
1. **D-50 butir (2) mengikat pengiriman otomatis.** Teks keputusan itu menyebut "fitur pengiriman otomatis Tahap 6 (follow-up)". Template manual dikirim **admin dengan niat per kirim** (satu tindakan, satu percakapan, satu penerima); ia tidak berjalan oleh penjadwal. Uji U11 (ambil alih), U12/U12c (kill switch), U13 (pesan terlambat), dan U18 (balasan dari HP) menguji perilaku otomatisasi yang mengirim tanpa tindakan admin pada saat itu. Syarat itu karenanya diterapkan pada `follow_up`, bukan pada `template_whatsapp`. **Batas jujur:** ini pembacaan pembangun atas teks D-50; pemilik yang mengesahkannya (§9.5).
2. **Pengaman template manual tidak bergantung pada `follow_up`.** Di non-production pesan keluar hanya ke **daftar penerima uji**, ditegakkan di server (AGENTS.md §3.6; §2.3.1 butir 7); channel operasional (Admisi/Hotline) ditolak (§3.1); koneksi channel harus **terverifikasi**; izin `template.send` diberikan eksplisit (peran bawaan tidak punya); kunci idempotensi dan tanpa retry buta (kontrak #5).
3. **Keduanya tetap default MATI** (AGENTS.md §10.4). Tidak ada migrasi, seed, skrip, atau konfigurasi deploy yang menyalakan salah satunya, dan PR ini tidak menyalakan flag di lingkungan mana pun. Menyalakan `template_whatsapp` di staging adalah **tindakan operator** (Super Admin lewat halaman Feature flag), bukan efek samping instalasi.
4. **Kejujuran status (AGENTS.md §3.7, §4).** Satu baris "Template & follow-up" dengan satu flag mengesankan follow-up ikut ada saat flag menyala. Dua flag dan dua baris menampilkan keadaan sebenarnya: template sudah ada kodenya, follow-up belum.

### 9.4 Kombinasi flag dan perilakunya
Kedua flag **independen**: menyalakan satu tidak menyalakan yang lain (masing-masing punya pengaturan sendiri di halaman Feature flag).

| `template_whatsapp` | `follow_up` | Perilaku |
|---|---|---|
| mati (bawaan) | mati (bawaan) | Semua operasi template (sinkron, daftar channel, pemilih, kirim) menjawab **404 `FEATURE_DISABLED` sebelum pemeriksaan izin**; tab Template nonaktif "Belum tersedia"; panel sinkron di halaman Channel "Belum tersedia". Perilaku Tahap 1–5 tidak berubah |
| **menyala** | mati | Template terbuka sesuai izin `template.*` dan syarat lain (koneksi terverifikasi, penerima uji, dst.). **Tidak ada follow-up.** Ini kombinasi untuk menguji template di staging **tanpa menyalakan `follow_up`** (yang diikat D-50 butir (2) menurut prompt §1). Penerapan D-50 butir (2) hanya pada `follow_up` adalah pembacaan pembangun dan masih **ASUMSI** menunggu pengesahan pemilik (§9.3 butir 1, §9.5) |
| mati | **menyala** | **Template tetap 404 `FEATURE_DISABLED`** (flag `follow_up` tidak membuka template). **Tidak ada efek:** kode follow-up belum ada di PR A, sehingga menyalakannya hanya mengubah nilai flag. Di staging tetap terikat D-50 butir (2) |
| menyala | menyala | Template terbuka seperti baris kedua; `follow_up` belum berefek di PR A. Mulai PR B1, menyalakan `follow_up` akan mengaktifkan follow-up otomatis — di staging hanya setelah D-50 butir (2) terpenuhi, di production hanya dengan keputusan pemilik tertulis |

### 9.5 Hubungan dengan D-31 dan prompt Tahap 6 §1: ini REVISI, disahkan D-62
- **Pembaruan 27 Des 2026:** pemilik **mengesahkan** pemisahan ini sebagai **D-62** (`docs/decisions.md`), termasuk bahwa D-50 butir (2) berlaku untuk `follow_up`. Kalimat lain di ADR ini yang menyebutnya "ASUMSI" atau "menunggu pengesahan" menggambarkan keadaan sebelum D-62.
- Prompt Tahap 6 §1 menulis: "D-31: go-live tanpa follow-up. **Seluruh fitur Tahap 6** berada di balik flag **`follow_up`**". Pemisahan di §9.2 **menyimpang dari kalimat itu** (cakupan flag), atas masukan peninjauan. Ini **revisi cakupan, bukan kepatuhan literal**; dokumen ini tidak menyebutnya "sesuai prompt".
- **Maksud D-31 tetap terpenuhi:** go-live **tanpa follow-up** berarti flag `follow_up` tidak menyala. PR A tidak punya kode follow-up, dan `follow_up` tidak dipakai/tidak menyala.
- **Menyalakan `template_whatsapp` di production tetap membutuhkan keputusan pemilik tertulis** — kalimat terakhir prompt §1 ("menyalakannya di production butuh keputusan pemilik tertulis") diterapkan juga pada flag baru ini.
- **Yang tidak diubah PR ini:** teks D-31 dan D-50 di `docs/decisions.md` (D-31 hanya memutuskan go-live tanpa follow-up; penyebutan satu flag `follow_up` berasal dari prompt §1, bukan dari D-31), dan `docs/prompts/tahap-6.md` (prompt disimpan utuh). Kalimat prompt yang menyebut `follow_up` untuk hal lain dibaca sesuai pemisahan ini: penanda "Fitur belum menyala" (§11 prompt) — izin template mengikuti `template_whatsapp`, izin follow-up mengikuti `follow_up`; regresi "flag `follow_up` mati ⇒ Tahap 1–5 identik" (§15 prompt) — berlaku untuk **kedua** flag mati; "flag `follow_up` dimatikan" sebagai penyebab pembatalan jadwal (§7 prompt) — urusan PR B.
- **Permintaan kepada pemilik:** mohon **mengesahkan revisi ini di `docs/decisions.md`** (catatan pada D-31 atau keputusan baru bernomor berikutnya). Sampai itu dicatat, pemisahan flag berstatus **ASUMSI** (§8) dan tidak boleh disebut keputusan final.

### 9.6 Rencana PR berikutnya
- **PR B1/B2:** semua kode follow-up otomatis di balik `follow_up` saja (dan tunduk kill switch fitur `follow_up`, kontrak #6/#7). Tidak ada fitur template yang memeriksa `follow_up`, dan tidak ada kode follow-up yang memeriksa `template_whatsapp` kecuali ADR PR B menetapkan lain secara eksplisit.
- **PR C:** penanda "Fitur belum menyala" (pola G5-06) untuk izin `template.*` mengikuti `template_whatsapp`; izin follow-up mengikuti `follow_up`. Tes G5-06 yang mengunci jumlah izin berpenanda fitur disesuaikan lewat ADR PR C.

### 9.7 Prasyarat menyalakan `template_whatsapp` di staging (oleh pemilik/operator, bukan developer)
Semua berikut terpenuhi lebih dulu: (1) koneksi channel uji **terverifikasi** terhadap endpoint Meta asli (**Periksa koneksi**); (2) penerima uji terdaftar di daftar penerima uji; (3) channel uji **bukan** Admisi/Hotline (Kemitraan, kandidat D-03); (4) izin `template.*` diberikan eksplisit; (5) template **APPROVED** tersedia di WABA channel uji. **Pemilik/operator (Super Admin) yang menyalakannya lewat halaman Feature flag — bukan developer** dan bukan skrip/seed. Syarat D-50 butir (2) **tidak** diwajibkan untuk menyalakan `template_whatsapp`; ia tetap wajib sebelum `follow_up` dinyalakan. Hasil uji nyata dicatat pemilik/operator (§11).
(6) **Sebelum menyalakan `template_whatsapp`, pastikan `follow_up` MATI di lingkungan itu**: periksa di halaman Feature flag (atau `select key, enabled from feature_flag_overrides where key = 'follow_up'`; tidak ada baris atau `enabled = false`). Build PR A sebelum pemisahan flag memakai `follow_up` untuk template; bila ada lingkungan yang pernah menyalakannya, matikan lebih dulu, sebab mulai PR B1 `follow_up = true` yang tertinggal akan mengaktifkan follow-up otomatis tanpa keputusan baru.

## 10. Pengujian (tag `@tahap-6`; hasil tidak dicatat di sini)

Uji minimum prompt §15 untuk Bagian A: hanya APPROVED dan milik WABA channel yang dapat dipilih/terkirim; status berubah sesudah dipilih ⇒ ditolak saat kirim; parameter kurang/kosong ⇒ ditolak; di luar jendela 24 jam teks bebas ditolak dan template boleh; penerima di luar daftar uji (non-production) ⇒ ditolak; kirim ganda ⇒ satu pesan; hasil tidak pasti ⇒ rekonsiliasi tanpa retry; pengguna tanpa izin ⇒ ditolak di server; flag `template_whatsapp` mati ⇒ 404 sebelum izin; channel operasional/arsip ditolak; sinkron semua-atau-tidak-sama-sekali, rate limit tampil apa adanya, `paging.next` tidak diikuti.

Cakupan tambahan yang dituju PR ini (bukan klaim hasil): koneksi belum terverifikasi ⇒ sinkron dan kirim ditolak; WABA yang dipakai channel operasional ⇒ sinkron ditolak; respons cacat dan kursor berulang ⇒ gagal tanpa mengubah data; karakter kontrol/tak terlihat pada parameter ditolak; analisis dihitung ulang dari komponen saat kirim; bentrok kunci idempotensi lintas percakapan ⇒ 409; pemeriksaan ulang sebelum kirim mencakup koneksi; **independensi flag** (§9.4): `follow_up` menyala saja tidak membuka operasi template (tetap 404 `FEATURE_DISABLED`), dan `template_whatsapp` menyala saja membuka template tanpa menyalakan `follow_up`.

Mock: `tests/helpers/mock-graph.ts` (`templates`, `templatesMode`, `templatesPageSize`, `templateListCalls()`, serta mode respons cacat) — **SIMULASI**, bukan bukti Meta nyata. **Nama berkas tes, jumlah tes, dan hasil dicatat pembangun di laporan Tahap 6 setelah dijalankan; sengaja tidak ditulis di ADR ini.** Pengujian migrasi: lihat `docs/tahap-6/perubahan-database.md`.

## 11. Perlu uji ulang nyata di staging (oleh pemilik/operator, bukan developer)

Prasyarat: flag yang dinyalakan untuk uji ini adalah **`template_whatsapp`** (bukan `follow_up`; §9.7), oleh pemilik/operator lewat halaman Feature flag. Syarat **D-50 butir (2)** (daftar U-nomor mengikuti prompt Tahap 6 §1, lihat "Gate masuk") berlaku untuk flag **`follow_up`** dan **tidak boleh** dilonggarkan oleh pemisahan ini: `follow_up` tetap mati selama uji template. Selain itu: template utility/marketing sudah dibuat dan **APPROVED** di Meta untuk WABA channel uji (Kemitraan, kandidat D-03); **koneksi channel sudah terverifikasi terhadap endpoint Meta asli** (Periksa koneksi); izin `template.*` diberikan eksplisit; penerima ada di daftar penerima uji; channel **bukan** Admisi/Hotline.
1. **Sinkron nyata:** `GET message_templates` terhadap WABA uji berhasil; jumlah/status sama dengan Meta Business Manager; kegagalan izin tampil sebagai kategori `izin` (catat **permission token apa yang sebenarnya dibutuhkan** — butir yang tidak terbaca §3.2).
2. **Kirim template APPROVED dari inbox ke nomor uji di luar jendela** ⇒ terkirim; bukti status (`diterima_api` → `terkirim`/`diterima`/`dibaca`) dari webhook nyata.
3. **Template berstatus selain APPROVED / dihapus di Meta** ⇒ ditolak (sisi TE One) sesudah sinkron ulang; dan perilaku Meta untuk template yang berubah di antara sinkron (lapis kedua).
4. **Nilai parameter:** konfirmasi aturan karakter/panjang Meta terhadap batas ASUMSI (§3.2); catat nilai yang diterima Meta tetapi ditolak TE One.
5. **Apakah template membuka jendela:** amati (tanpa mengandalkan) apa yang terjadi pada jendela setelah template dan setelah balasan pelanggan.
6. **Hasil tidak pasti** (timeout nyata) ⇒ `belum_pasti`, tidak ada kirim ulang.
7. **Kebijakan MARKETING** (kode 131049/131050) bila template pemasaran dipakai: catat perilaku nyata.
8. **Teks akhir pesan:** bandingkan `messages.body` (render lokal) dengan pesan yang benar-benar diterima di perangkat uji.
9. **Pemetaan kode galat:** konfirmasi arti 131063/131064 dan baca ulang daftar 16 kode di §3.1 terhadap tabel resmi.
10. Konfirmasi **pemilik** atas ASUMSI §8 (umur sinkron 24 jam; AI Off; izin sementara).

Hasil uji nyata dicatat pemilik/operator; developer tidak menjalankan dan tidak mengisinya.
