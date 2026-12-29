# ADR-0049 — Izin Tahap 6 (template dan follow-up) dan penanda "Fitur belum menyala" (Tahap 6, PR C)

- **Status:** **Dibuat** (28 Des 2026; Tahap 6 PR C); diajukan sebagai PR #118 dan menunggu audit independen Gate 6. Status fitur menurut AGENTS.md §4: **Terbukti simulasi (Meta tiruan); belum terbukti nyata**, **dengan syarat** hasil uji simulasi tercatat di `docs/reports/tahap-6.md` bagian 4 dan 5; dokumen ini sengaja **tidak memuat jumlah atau hasil tes**. Bila hasil di laporan itu tidak lengkap, status turun menjadi **Dibuat, belum diuji**. **Belum terbukti nyata**: tidak ada izin template/follow-up yang pernah diberikan atau dipakai pada instalasi nyata, dan tidak ada template atau follow-up yang pernah dikirim ke Meta sungguhan.
- **Pemicu:** prompt Tahap 6 (`docs/prompts/tahap-6.md`) **§11** (izin cadangan `template_followup.manage` "dipecah atau dilengkapi", semua izin bercakupan channel dan diperiksa di server termasuk percakapan yang dialihkan, tandai "Fitur belum menyala" dengan pola G5-06) dan **§12** (audit tanpa isi chat); §17 (ADR izin). Temuan **P108-6** (`docs/gates/audit-pr108-110-2026-12-27.md` §4; sebagian ditutup di PR B2), **R-08** (`docs/tahap-6/tinjauan-internal-b1.md`), dan **S-6** (ADR-0048 §9: keterangan penanda satu kalimat untuk semua fitur; diwariskan R3C-04).
- **Gate masuk:** sama dengan ADR-0045..0048: Gate 5 **LANJUT TERBATAS**; **D-31** go-live tanpa follow-up; **D-50 butir (2)** (membangun boleh; menyalakan `follow_up` di staging tidak sebelum uji keselamatan nyata terpenuhi); **D-62** (pemilik mengesahkan pemisahan flag `template_whatsapp` dan `follow_up`, 27 Des 2026). **PR ini tidak menyalakan flag apa pun** dan **tanpa migrasi** (AGENTS.md §10.3).
- **Menerapkan:** AGENTS.md §4 (penanda "Belum tersedia"; status jujur), §6 kontrak #1 (izin di server, default menolak, penolakan per pengguna mengalahkan peran, akses percakapan yang dialihkan hanya untuk percakapan itu), §9 (audit tanpa rahasia dan tanpa isi chat), §10.4 (fitur baru di balik flag mati).
- **Bertumpuk di:** [ADR-0045](0045-template-whatsapp-model-data-dan-pengiriman-manual.md) §2.5 (tiga izin template sementara; "ADR izin menyusul di PR C"), [ADR-0047](0047-follow-up-opt-out-jeda-pengaturan-teks-per-tim-dan-izin.md) §6–§8 (dua izin follow-up, arsitektur akses, audit), [ADR-0048](0048-tampilan-follow-up-kontrak-api-gerbang-dan-filter-inbox.md) §2, §7, §9 (gerbang flag → izin, penanda `feature: follow_up`, S-6), ADR-0012 (G5-06: penanda fitur pada izin Tahap 5).
- **Kontrak inti (AGENTS.md §6) tidak diubah** (§9 di bawah).

## 1. Konteks

Tahap 6 menambah lima izin dalam tiga PR, masing-masing dengan alasan sementara yang tertulis di ADR-nya:

- **PR A** menambah `template.view`, `template.sync`, `template.send` **tanpa** penanda fitur (ADR-0045 §2.5), karena tes G5-06 saat itu mengunci tepat 13 izin berpenanda.
- **PR B1** menambah `followup.manage` dan `followup.control` **tanpa** penanda dan sempat tercatat sebagai temuan terbuka R-08 (`available: true` padahal belum ada route dan UI; ADR-0047 §6).
- **PR B2** memberi kedua izin follow-up penanda `feature: "follow_up"` (P108-6; ADR-0048 §7) dan menunda dua hal ke PR ini: penanda izin template dan keterangan penanda **per fitur** (S-6; ADR-0048 §9).

Prompt §17 meminta satu ADR izin. Dokumen ini menyatukan keputusan yang tersebar itu, menutup dua butir yang ditunda, dan menjadi **satu-satunya rujukan** daftar izin Tahap 6 (turunannya: [`docs/tahap-6/daftar-hak-akses.md`](../tahap-6/daftar-hak-akses.md)).

## 2. Keputusan

### 2.1 Registri hanya bertambah; daftar izin Tahap 6

Tidak ada izin yang dihapus, diganti namanya, atau diubah artinya oleh Tahap 6 (kunci yang sudah tersimpan di tabel hak peran/pengguna tidak boleh yatim). Izin yang ditambahkan Tahap 6, semuanya `available: true`, seluruhnya terdaftar di `src/modules/roles-permissions/registry.ts`:

| Kunci | Cakupan | Flag penanda (`feature`) | Berlaku pada | Titik penegakan di server |
|---|---|---|---|---|
| `template.view` | per channel (`channelScoped: true`) | `template_whatsapp` | melihat daftar template WABA sebuah channel | `listChannelTemplates` (`templates/service.ts`): `template.view` **atau** `template.sync` pada channel itu |
| `template.sync` | per channel | `template_whatsapp` | sinkron manual daftar template dari Meta | `syncTemplates` (`templates/service.ts`): `template.sync` pada channel itu |
| `template.send` | per channel; diperiksa **lewat akses percakapan** (aksi `template`) | `template_whatsapp` | memilih dan mengirim template dari percakapan | `getConversationForAction(…, "template")` (`inbox/actions.ts`); akses dialihkan berlaku (§2.4) |
| `followup.manage` | **global** (`channelScoped: false`) | `follow_up` | pengaturan (jam kirim, FU-1, kata opt-out), teks FU-1/FU-2 per tim, aktivasi tim | `ctx.perms.can("followup.manage")` di layanan follow-up (`settings.ts`, `texts.ts`, `view.ts`) |
| `followup.control` | per channel; diperiksa **lewat akses percakapan** (aksi `followup`) | `follow_up` | jeda dan opt-out per chat | `getConversationForAction(…, "followup")` (`controls.ts`, `view.ts`); akses dialihkan berlaku (§2.4) |

Catatan cakupan: `followup.manage` bersifat **global** (tidak ada pengaturan per channel; teks per tim). Pemegangnya perlu cakupan **semua channel** (aturan registri untuk izin tak bercakupan channel). Sisanya per channel: izin pada channel A tidak berlaku pada channel B.

**Penyimpangan dari prompt §11 (diakui):** prompt §11 berbunyi "Semua izin bercakupan channel", tetapi `followup.manage` **global** (`channelScoped: false`) karena pengaturan (jam kirim, FU-1, kata opt-out), teks per tim, dan aktivasi tim tidak punya cakupan channel. Empat izin lain bercakupan channel. **Usul pemilik: konfirmasi** penyimpangan ini (usulan, **belum ada ID keputusan** di `docs/decisions.md`; bukan keputusan final). Pemeriksaan server tetap default menolak dan penolakan per pengguna tetap mengalahkan peran; tidak ada kontrak inti yang berubah (§7).

**Izin pendamping yang tetap dibutuhkan** (tidak diubah): `channel.view` pada channel untuk daftar/sinkron template dan `chat.view` pada percakapan untuk memilih/mengirim template, jeda, opt-out, dan melihat status follow-up. `channel.manage` tetap diperlukan untuk memverifikasi koneksi (syarat kirim/sinkron). `template.send` **berdiri sendiri dari `chat.reply`** (ADR-0045 §2.5).

### 2.2 `template_followup.manage` tetap izin cadangan

`template_followup.manage` (sudah ada sejak Tahap 1; `channelScoped: true`, `available: false`) **tidak dipecah, tidak dihapus, tidak diberi penanda `feature`, dan tidak ditegakkan oleh kode mana pun**. Pemeriksaan pada pohon sumber saat ADR ini ditulis: kuncinya hanya muncul di `registry.ts` (tidak ada layanan, route, atau halaman yang memeriksanya). Alasan:

1. **Prompt §11 memberi dua pilihan** ("dipecah atau dilengkapi"); dipilih **dilengkapi**: lima izin halus ditambahkan, izin lama dibiarkan.
2. **Registri hanya bertambah.** Izin cadangan dapat sudah tersimpan pada peran atau pengguna di database mana pun; menghapus atau mengganti namanya membuat baris hak yatim atau mengubah arti hak yang sudah ada.
3. **Penanda salah bila dipasang.** "Fitur belum menyala" berarti *fiturnya sudah dibuat tetapi flag mati*. Izin ini tidak punya fitur di baliknya, jadi statusnya yang jujur tetap **"Belum tersedia"** (`available: false`). Memberinya penanda fitur berarti menyatakan sesuatu yang tidak dijaga kode.
4. **Tidak menyesatkan pemberi izin.** UI peran menandainya "Belum tersedia"; memberikannya tidak membuka apa pun (tidak ada penegakan). Pemberi izin yang ingin membuka template atau follow-up memakai lima izin di §2.1.

Status izin ini dapat ditinjau ulang bila suatu tahap kelak memberinya arti (mis. izin agregat); itu butuh ADR baru.

### 2.3 Siapa mendapat izin: default menolak, peran bawaan tidak diberi

- **Peran bawaan TIDAK diberi izin Tahap 6.** `DEFAULT_ROLES` (Manajer, Admin Admisi/Hotline/Kemitraan) dan `seed-roles` **tidak diubah**: tidak satu pun dari lima izin muncul pada daftar hak peran bawaan. Pemegang hak adalah Super Admin (selalu lolos mesin izin) dan siapa pun yang **diberi eksplisit** per peran, per pengguna, dan per channel lewat pengelolaan peran dan pengguna (aturan Tahap 1, tidak diubah).
- **Default menolak; penolakan per pengguna mengalahkan izin peran** (kontrak #1). Penolakan (deny) pada channel tertentu juga mengalahkan akses pengalihan tim (§2.4).
- **Tidak ada izin yang `superAdminOnlyGrant`:** pemberiannya didelegasikan seperti izin biasa. Pemilik memutuskan siapa yang layak memegang `followup.manage` (menentukan teks yang dikirim ke pelanggan) dan `template.sync`/`template.send` (menyentuh Meta).
- **Pemberian izin tidak menyalakan fitur.** Izin dapat diberikan walau flag mati (penanda hanya menyatakan itu, §2.5); selama flag mati server menjawab 404 sebelum memeriksa izin.
- Contoh pemberian untuk peran umum (bukan peran bawaan baru): [`docs/tahap-6/daftar-hak-akses.md`](../tahap-6/daftar-hak-akses.md).

### 2.4 Akses percakapan, termasuk percakapan yang dialihkan (kontrak inti #1)

Dua izin diperiksa lewat satu mesin akses percakapan (`conversations-messages/access.ts`; `ConvAction` `template` → `template.send`, `followup` → `followup.control`):

1. **Izin aksi pada channel percakapan** (cakupan channel) → boleh.
2. **Percakapan yang dialihkan ke tim X:** anggota aktif tim X boleh bertindak pada percakapan **itu saja** bila ia memegang izin aksi tersebut di setidaknya satu channel **dan tidak ditolak eksplisit** pada channel percakapan itu. Akses ini **tidak meluas** ke percakapan lain di channel yang sama dan dihitung ulang pada setiap permintaan.
3. Percakapan di luar akses → **404** (keberadaan tidak dibocorkan); terlihat tetapi tanpa izin aksi → **403**.

Konsekuensi yang dikunci tes: (a) **`template.view` dan `template.sync` tidak ikut akses pengalihan** (diperiksa terhadap channel, bukan percakapan): anggota tim tujuan yang hanya mendapat akses pengalihan dapat mengirim template pada percakapan itu bila ia memegang `template.send`, tetapi tidak dapat menyinkronkan daftar channel; (b) **`followup.manage` tidak membuka kendali chat dan `followup.control` tidak membuka pengaturan** (dua izin terpisah, sengaja tidak saling mengandung); (c) status follow-up percakapan hanya meminta akses **lihat** (ADR-0048 §2), sedangkan **tindakan** (jeda, opt-out) meminta `followup.control` dan diperiksa ulang oleh layanan saat aksi, terlepas dari `can.control` yang dikirim ke klien sebelumnya; (d) izin di channel lain tidak berlaku; (e) penolakan per pengguna di channel percakapan mengalahkan akses pengalihan.

### 2.5 Penanda `feature` adalah metadata UI (G5-06), bukan penegakan

`feature` pada `PermissionMeta` menyatakan: *fiturnya sudah dibuat, dibungkus flag*. Selama flag mati, UI peran dan pengguna menandai izin itu **"Fitur belum menyala"**; nilai flag dihitung server (`roles-permissions/feature-state.ts`; flag yang tidak diketahui dianggap **mati**, gagal-tertutup). Pemetaan:

| Kelompok izin | `feature` (kunci flag) | Sejak |
|---|---|---|
| `label.*`, `labelrule.*`, `pipeline.*`, `report.view`, `data.export` (13 izin) | `labels_pipelines` | Tahap 5 (G5-06) |
| `followup.manage`, `followup.control` | `follow_up` | PR B2 (P108-6; ADR-0048 §7) |
| `template.view`, `template.sync`, `template.send` | `template_whatsapp` | **PR C (ADR ini)** |
| `template_followup.manage` | **tanpa** penanda (`available: false`) | §2.2 |

Penanda **tidak** mengubah `available`, siapa yang boleh diberi izin, `channelScoped`, semantik grant/deny, maupun penegakan server. Ia **bukan bukti** bahwa fitur terbukti nyata: ia hanya menyatakan bahwa tampilan dan route fiturnya belum dapat dipakai karena flag mati. Penanda hilang sendiri saat flag menyala. Karena dua flag Tahap 6 **independen** (D-62), menyalakan `follow_up` tidak menghapus penanda izin template dan sebaliknya.

### 2.6 Penegakan tetap di server: flag mati ⇒ 404 `FEATURE_DISABLED` SEBELUM izin

Penanda tidak menggantikan apa pun. Urutan penegakan: **flag** → **izin** → pekerjaan. Flag mati ⇒ **404 `FEATURE_DISABLED`** untuk setiap operasi template (sinkron, daftar channel, daftar pemilih, kirim) dan setiap operasi follow-up (sembilan route, filter inbox), **juga bagi Super Admin dan bagi pengguna tanpa izin**, sebelum izin diperiksa (pola G5-06). Dua catatan urutan yang sudah tertulis dan **tidak diubah** di sini:

- **Route template:** pembungkus rute (sesi) dan validasi bentuk badan permintaan (zod) berjalan **sebelum** flag; badan cacat dapat dijawab 400 walau flag mati (ADR-0045 §2.3.1 butir 1). Sesudah itu: flag (404) → izin dan akses percakapan (403/404) → pekerjaan.
- **Route follow-up:** route memanggil `needFollowUp()` **paling awal**, juga sebelum membaca isi permintaan dan memvalidasi id, sehingga flag mati selalu 404 (ADR-0048 §2). Sesudah flag menyala, pada route **tulis** validasi tipe dasar (400) mendahului izin: pengguna tanpa izin yang mengirim kunci tak dikenal mendapat 400, bukan 403 (dikunci satu tes; ADR-0048 §2). Flag mati tetap mengalahkan keduanya.

### 2.7 Redaksi "Fitur belum menyala" per fitur (R3C-04 / S-6)

Keterangan di bawah penanda (tooltip dan catatan di editor izin) **tidak boleh satu kalimat untuk semua fitur**, karena permukaan nyata saat flag mati berbeda per fitur (redaksi lama "tampilan terkait di inbox kosong" benar untuk label/pipeline dan **salah** untuk template dan follow-up; ADR-0048 §9). Keputusan: **satu redaksi per fitur**, ditulis menurut permukaan yang benar-benar ada di kode, dalam satu kamus murni (`src/components/feature-off-state.ts`, kunci = kunci flag dari server) yang dipakai penanda dan catatan yang sama. Isinya (ringkas; teks persisnya di berkas itu):

| Flag | Permukaan saat flag mati |
|---|---|
| `labels_pipelines` | API menjawab 404; halaman label/pipeline/laporan menampilkan keterangan "Fitur ini mati" (bukan 404); chip dan filter label di inbox kosong. **Kalimat lama dipertahankan persis** (dikunci tes G5-06 bagian (d)) |
| `template_whatsapp` | API menjawab 404 `FEATURE_DISABLED`; panel Template di halaman Channel dan tab Template di komposer inbox menampilkan "Belum tersedia"; **tidak ada** chip atau filter yang kosong |
| `follow_up` | API menjawab 404 `FEATURE_DISABLED`; halaman `/follow-up` menampilkan "Fitur ini mati"/"Belum tersedia" tanpa komponen pengaturan; panel follow-up di percakapan dan filter follow-up di inbox menampilkan "Belum tersedia"; jadwal aktif dibatalkan dan tidak ada langkah yang dikirim |
| fitur lain/tak dikenal | redaksi generik yang aman: hanya klaim yang benar bagi setiap fitur berflag (API menjawab 404; tampilan terkait belum tersedia) |

Kamus ini hanya **label tampilan**: ia tidak membaca atau menebak keadaan flag (itu tetap `featureEnabled` dari server) dan tidak mengimpor modul server. Pencarian hanya pada kunci milik kamus (kunci seperti `constructor` jatuh ke redaksi generik).

### 2.8 Audit (tanpa isi chat, tanpa isi teks, tanpa nilai parameter)

Setiap aksi di bawah izin ini tercatat di `audit_log` (append-only bagi aplikasi) **tanpa** isi chat pelanggan, teks FU-1/FU-2, nilai parameter template, atau nomor lengkap (nomor disamarkan). Daftar aksi yang **sudah ada** di kode (PR ini tidak menambah aksi audit baru; ditemukan dengan pencarian pada `src/modules`):

| Aksi audit | Pemicu | Isi metadata (ringkas) |
|---|---|---|
| `template.synced` / `template.sync_failed` | sinkron daftar template (izin `template.sync`) | hanya WABA dan hitungan; kegagalan tanpa token |
| `inbox.message_sent` | template terkirim dari inbox (`template.send`) | nama dan bahasa template, status, kategori, nomor tersamar; **tanpa nilai parameter dan tanpa teks** |
| `template.send_blocked`, `inbox.send_blocked` | template ditolak sebelum kirim | alasan baku (mis. `koneksi_belum_terverifikasi`, `template_tidak_didukung`, `penerima_di_luar_daftar_uji`); tanpa nilai parameter |
| `follow_up_settings.updated` | pengaturan (`followup.manage`) | nilai sebelum/sesudah dan daftar kunci yang berubah (konfigurasi admin) |
| `follow_up_text.saved` | simpan teks FU per tim | tim, langkah, nomor versi, panjang; **tanpa isi teks** |
| `follow_up_team.enabled` / `follow_up_team.disabled` | aktivasi tim | id tim, nomor versi teks / jumlah jadwal dibatalkan |
| `follow_up.paused` / `follow_up.resumed` | jeda per chat (`followup.control`) | pelaku dan objek percakapan |
| `follow_up.opt_out_set` / `follow_up.opt_out_revoked` | opt-out manual atau dari pelanggan; pencabutan | sumber (`pelanggan`/`admin`), frasa **dari daftar** dan id pesan bila dari pelanggan; **bukan isi pesan** |
| `follow_up.scheduled`, `.cancelled`, `.skipped`, `.committed`, `.sent`, `.failed`, `.uncertain`, `.review_flagged` | siklus jadwal (aktor sistem `sistem:follow-up`) | rencana, alasan baku (kosakata `REASON_LABEL`), id langkah; pelanggan tidak pernah dicatat |
| `automation.message_sent` | follow-up terkirim lewat jalur kirim otomatis | tipe, status, kategori, nomor tersamar; **tanpa teks** |

Rincian per aksi: ADR-0045 §2.3, ADR-0046 §6.4, ADR-0047 §8, ADR-0048 §1. **Pembacaan** (GET status, pengaturan, daftar template) tidak diaudit, sama dengan pembacaan inbox.

## 3. Yang tidak dikerjakan (disengaja)

| Tidak dikerjakan | Alasan |
|---|---|
| Menghapus atau memecah `template_followup.manage` | §2.2 |
| Peran bawaan baru (mis. "Admin Template") atau pemberian izin Tahap 6 pada peran bawaan | Default menolak; pemilik memutuskan siapa yang berhak. Peran bawaan hanya dipakai pada instalasi **baru** (peran yang sudah ada tidak berubah); menambahkannya diam-diam memberi hak pada admin tanpa keputusan |
| Izin per-tim untuk `followup.manage` (teks hanya untuk tim yang ia kelola) | Di luar prompt §11; satu pemegang izin global lebih sederhana pada skala pilot (≤ 10 pengguna). Dicatat sebagai batas (§6) |
| Mengubah arti `template.send` agar mensyaratkan `chat.reply` | Mengubah perilaku PR A yang sudah dikunci tes; pengguna yang harus dihentikan dari kirim template dicabut `template.send`-nya (ADR-0045 §7) |
| Izin khusus "lihat status follow-up" | Status hanya meminta akses lihat percakapan (ADR-0048 §2); data tanpa isi pesan |
| Menyalakan flag dari UI peran atau halaman izin | Menyalakan = tindakan pemilik/operator lewat halaman Feature flag (D-50 butir 2 untuk `follow_up`) |
| Migrasi atau tabel baru | Tidak ada kebutuhan: izin ada di registri kode (hak tersimpan memakai tabel yang sudah ada) |

## 4. Alternatif yang tidak diambil

| Alternatif | Alasan ditolak |
|---|---|
| Memecah `template_followup.manage` menjadi izin baru dan menghapus kunci lama | Melanggar "registri hanya bertambah"; berisiko hak yatim (§2.2) |
| Memberi `template_followup.manage` penanda `feature` (mis. `template_whatsapp`) | Menyatakan sesuatu yang tidak dijaga kode (tidak ada fitur di baliknya); statusnya yang benar "Belum tersedia" |
| Menjadikan `template_followup.manage` alias yang membuka lima izin baru | Penegakan implisit yang sulit diaudit; default menolak lebih jelas |
| Satu izin `followup.manage` untuk pengaturan **dan** jeda/opt-out per chat | Dua kebutuhan berbeda: pengelola menentukan teks yang dikirim ke pelanggan; admin chat hanya menghentikan satu chat. Menyatukannya memaksa admin chat diberi izin pengaturan global, atau pengelola otomatis menjadi kontrol chat di channel yang tidak ia pegang |
| Menjadikan `followup.control` global | Melanggar kontrak #1 (cakupan channel; akses dialihkan per percakapan) |
| Penanda "Fitur belum menyala" ditentukan dari klien (menebak flag) | Klien tidak dapat dipercaya; server menghitung `featureEnabled` dan gagal-tertutup bila flag tak diketahui |
| Satu kalimat keterangan penanda untuk semua fitur | Salah untuk template dan follow-up (S-6; R3C-04); satu redaksi per fitur yang dikunci tes (§2.7) |
| Menandai izin dengan kunci fitur gabungan "tahap 6" | D-62 memisahkan dua flag; menyalakan satu tidak boleh menghapus penanda yang lain |
| Memberi peran bawaan izin template (Admin Kemitraan, kandidat D-03) untuk kemudahan uji | Memberi hak kirim ke Meta tanpa keputusan pemilik; uji nyata dijalankan pemilik/operator dengan pemberian eksplisit |

## 5. Pengujian yang mengunci keputusan (tag `@tahap-6` atau `@tahap-5`; hasil tidak dicatat di sini)

Cakupan yang dituju (bukan klaim hasil), seluruhnya **simulasi** (database uji nyata, browser, Meta tiruan). Berkas dan nama tes ada di `docs/reports/tahap-6.md` bagian 13.4 (izin dan penanda) serta bagian 5 (CCP):

- **Registri dan penanda:** registri hanya bertambah dan `template_followup.manage` tidak berubah; tepat 13 izin `labels_pipelines`, dua izin `follow_up`, dan tiga izin `template_whatsapp` berpenanda dan setiap izin lain tanpa penanda; penanda mengikuti flag-nya sendiri (menyalakan `follow_up` tidak menghapus penanda template dan sebaliknya); gagal-tertutup bila flag tak diketahui; keterangan penanda per fitur dan redaksi lama Tahap 5 utuh; setiap fitur yang dipakai izin di registri punya redaksi.
- **Penegakan server:** flag mati ⇒ 404 `FEATURE_DISABLED` sebelum izin (juga Super Admin dan pengguna tanpa izin) untuk template dan follow-up; tanpa izin ⇒ 403; di luar akses ⇒ 404; `followup.manage` hanya satu channel ⇒ 403; izin channel lain tidak berlaku; penolakan per pengguna mengalahkan peran dan akses pengalihan; percakapan dialihkan ⇒ akses hanya untuk percakapan itu; `followup.manage` tidak membuka kendali chat; izin sinkron tidak ikut akses pengalihan.
- **Peran bawaan:** `tests/unit/tahap6-izin-fitur-redaksi-units.test.ts`, blok «@tahap-6 ADR-0049 default menolak: peran bawaan TIDAK memuat izin Tahap 6 (T6-O12)», mengunci bahwa `DEFAULT_ROLES` tidak memuat grant `template.*`, `followup.*`, maupun `template_followup.manage` (menutup temuan rendah **T6-O12**; status **Terbukti simulasi** (lulus pada eksekusi lokal 29 Des 2026; laporan Tahap 6 bagian 4 dan 14)). Batas: tes hanya membaca definisi bawaan `DEFAULT_ROLES` (dipakai pada instalasi **baru**); peran yang sudah tersimpan di database instalasi mana pun tidak diperiksa.
- **Audit:** aksi tercatat tanpa isi chat, teks FU, nilai parameter, atau nomor lengkap.

## 6. Batas jujur

1. **Penanda hanya metadata** dan **bukan bukti** bahwa fitur terbukti nyata; izin tetap dapat diberikan ketika flag mati.
2. **`followup.manage` global (penyimpangan dari prompt §11; §2.1):** pemegangnya dapat mengubah teks dan aktivasi **semua** tim; tidak ada pembatasan per tim. Sistem tidak memverifikasi bahwa tim yang diaktifkan adalah Tim Admisi atau Kemitraan (tafsiran D-60; ADR-0047 §1).
3. **Akses pengalihan tim** dihitung dari keanggotaan tim dan izin di **setidaknya satu** channel; anggota tim yang memegang `template.send` di channel A dapat mengirim template pada percakapan channel B yang dialihkan kepadanya, kecuali ditolak eksplisit pada channel B. Ini perilaku kontrak #1 yang sudah ada; tidak diubah.
4. **Template manual = balasan admin pada laporan dan peringatan eskalasi** (ADR-0045 §7) dan `template.send` berdiri sendiri dari `chat.reply`; mencabut `chat.reply` saja tidak menghentikan kirim template.
5. **Tombol menyembunyikan bukan penjaga:** UI menyembunyikan tombol dari server-cermin (`can.*`), tetapi izin dicabut sesudah halaman dimuat tetap ditolak server (403/404) saat aksi (ADR-0048 §13 butir 2).
6. **Belum diuji di peramban dan pembaca layar nyata:** teks penanda dan keterangan per fitur hanya dinilai lewat tes statis, tes unit, dan spec E2E simulasi; label, kontras, dan keterbacaan oleh pembaca layar **Belum dapat diuji**.
7. **Peran bawaan tidak diberi izin Tahap 6** dan kini dikunci satu tes unit (T6-O12; §5; **Terbukti simulasi** (lulus pada eksekusi lokal 29 Des 2026; laporan bagian 4 dan 14)). Tes itu hanya membaca `DEFAULT_ROLES`; peran yang sudah ada di database tidak diperiksa.
8. **Tidak ada uji nyata:** tidak ada pemberian izin pada instalasi staging/production yang diuji; langkah pemilik/operator ada di [`daftar-hak-akses.md`](../tahap-6/daftar-hak-akses.md) dan [`README`](../tahap-6/README.md).

## 7. Kontrak inti (AGENTS.md §6)

**Tidak ada kontrak yang diubah.**

| Kontrak | Pemenuhan | Status |
|---|---|---|
| #1 Izin | Default menolak; izin aksi + cakupan channel di server; penolakan per pengguna mengalahkan peran; akses pengalihan hanya untuk percakapan itu | Terbukti simulasi (hasil di laporan Tahap 6) |
| #3, #5, #6, #7 | Tidak disentuh PR ini (tidak ada jalur kirim, ingest, atau kill switch yang berubah) | — |

## 8. Perubahan pada tes yang sudah ada

Daftar asersi lama yang berubah karena perilaku berubah (izin template kini berpenanda; keterangan penanda per fitur) dirinci **satu per satu** di `docs/reports/tahap-6.md` bagian 6.1 ("Asersi lama yang diubah"); dokumen ini tidak menyalinnya agar tidak ada dua sumber. Tidak ada tes dihapus atau di-skip.

## 9. Prasyarat dan langkah pemilik/operator

1. **Jangan menyalakan flag `follow_up`** sebelum D-50 butir (2) terpenuhi (staging) atau tanpa keputusan tertulis (production). `template_whatsapp` tidak dikaitkan D-50 butir (2) (ADR-0045 §9) tetapi tetap tindakan pemilik/operator.
2. Berikan izin Tahap 6 secara **eksplisit** pada peran/pengguna yang dimaksud (peran bawaan tidak punya). Periksa di halaman peran bahwa lima izin ditandai "Fitur belum menyala" selama flag masing-masing mati, dan bahwa penanda hilang setelah flag menyala; periksa keterangan penanda menyebut permukaan fitur yang benar.
3. Konfirmasi **pemilik** atas dua tafsiran yang tetap terbuka (ADR-0046 §9.2): tafsiran D-60 (tim pemegang) dan pembatasan `followup.manage` yang global.
