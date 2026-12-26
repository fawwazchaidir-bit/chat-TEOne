# ADR-0041 — Tanda "perlu ditinjau" untuk job jawaban AI yang berakhir tanpa jawaban terkirim (G4I-07)

- **Status:** Diterima untuk implementasi (25 Des 2026; Paket 2b perbaikan temuan Sedang Gate 4); menunggu audit independen sebelum merge. Bukti = **terbukti simulasi** (provider tiruan, mock Graph, PostgreSQL nyata). Perilaku nyata belum diuji (§6). Telah ditinjau multi-agen pada 25 Des 2026 dan diperbaiki (§7); tinjauan itu **BUKAN audit independen**.
- **Pemicu:** audit independen Gate 4 di sesi terpisah (`docs/gates/audit-gate-4-sesi-terpisah-2026-12-24.md`), **G4I-07**: pesan yang tidak terjawab karena kill switch, kirim ditolak Meta, atau hasil kirim tidak pasti tidak menghasilkan penanda tinjau maupun eskalasi; reproduksi: job `dibatalkan kill_switch:global`, `gagal parameter`, `belum_pasti` dengan `review_flag` kosong; admin tidak punya tanda di daftar inbox bahwa pelanggan belum dijawab.
- **Kontrak inti (AGENTS.md §6):** **tidak ada yang berubah.** Kontrak #4 (status AI berversi; tidak diubah diam-diam), #5 (tanpa retry buta; hasil tidak pasti → rekonsiliasi), dan #7 (kill switch tidak pernah menyala kembali sendiri) dipertahankan dan diuji. Penandaan hanya menulis `conversations.review_flag` (kolom Tahap 3; alasan disimpan sebagai teks, tanpa CHECK) dan audit. **Tidak ada migrasi**, tabel, atau kolom baru.

## 1. Akar masalah
`runAiReplyJob` memberi alasan terminal pada job (`dibatalkan` dengan `kill_switch:*`, `gagal`, `belum_pasti`) dan hanya itu: status terlihat pada baris pesan di dalam percakapan (bila ada pesan yang tercatat) atau pada tabel job, bukan di **daftar inbox** tempat admin bekerja. Penanda "perlu ditinjau" (D-26, ADR-0029, ADR-0038) hanya dipakai untuk pesan terlambat, urutan tidak pasti, dan pesan beruntun berulang.

## 2. Keputusan
Tiga alasan tinjau baru (`REVIEW_REASON`, `review-reasons.ts`) ditulis oleh `markConversationForReview` (`review.ts`; menggeneralisasi penanda D-26) pada setiap akhir job tanpa jawaban terkirim. Penandaan dipusatkan di `job-review.ts` (`flagUnanswered`, `flagAiReplyOutcome`) yang dipakai **semua** jalur penutup job: pekerja (`ai-reply.ts`) dan penyapu pemulihan (`jobs.ts`, `runDueAutomationJobs`).

| Akhir job | Titik | Alasan tinjau |
|---|---|---|
| `dibatalkan` `kill_switch:*` (global/channel/fitur/chat) | sebelum model; di titik komit; tepat sebelum panggilan Meta (`preSend`) | `tidak_terjawab_kill_switch` |
| `gagal` (Meta menolak, parameter, jendela, kategori apa pun selain kill switch) | sesudah `executeSend` | `kirim_gagal` |
| `gagal` karena galat internal tak terduga (`galat:*`) **hanya bila terbukti belum ada pesan keluar** | blok `catch` | `kirim_gagal` |
| galat internal tak terduga **sesudah pesan jawaban tercatat** (mis. galat DB sesudah Meta menerima permintaan) atau bukti tidak dapat dibaca | blok `catch` | `kirim_belum_pasti`; status job **tidak ditimpa** menjadi `gagal` (tetap `dikirim`; penyapu/rekonsiliasi menyelaraskannya dengan bukti pesan) |
| `belum_pasti` (timeout, jaringan, 5xx, respons tanpa ID) | sesudah `executeSend` | `kirim_belum_pasti` |
| penyapu: job `dikirim` yang pesannya berakhir `gagal` / `belum_pasti` (proses mati sebelum job diperbarui) | `runDueAutomationJobs` | `kirim_gagal` (kategori `kill_switch` → `tidak_terjawab_kill_switch`) / `kirim_belum_pasti` |
| penyapu: job `diproses` yang kuncinya habis, belum mencatat pesan, percobaan habis (`terlalu_banyak_percobaan`) | `runDueAutomationJobs` | `kirim_gagal` |

Aturan penandaan (sama dengan penanda yang sudah ada): hanya bila percakapan masih **AI Aktif** dan **belum ada tanda lain** (tanda pertama tidak ditimpa); **status AI dan versinya tidak berubah**; tidak mengirim apa pun dan tidak membuat job. Kegagalan menulis tanda tidak boleh mengubah status job (tanda hanya pelengkap). Setiap penandaan diaudit (`ai_reply.review_flagged`: alasan, id job, jalur `pekerja`/`penyapu`, `flagged`, `error`; **tanpa isi chat**); `error: true` berarti penulisan tanda **gagal** (galat), berbeda dari `flagged: false, error: false` (no-op yang sah: AI sudah Off atau sudah ada tanda lain). Tanda tampil di filter inbox `review=1`, lencana "Perlu ditinjau", dan hitungan `nav.review`; UI menjelaskan tiap alasan dan menawarkan "tandai selesai" (aksi manusia yang sudah ada).

### Yang sengaja tidak dilakukan
- **Tidak ada retry/proses ulang otomatis.** `gagal` dan `belum_pasti` tidak dikirim ulang (kontrak #5); `belum_pasti` ditangani rekonsiliasi berbasis bukti penyedia, bukan pengiriman ulang. Penyapu dan rekonsiliasi hanya menyelaraskan status dan menandai; jumlah panggilan Meta tidak bertambah (diuji).
- **Job yang `dibatalkan` kill switch tidak dijalankan ulang setelah kill switch dilepas** (kontrak #7: kill switch tidak pernah menyala kembali sendiri, dan tidak ada yang "menghidupkan ulang" pekerjaan di belakangnya). Job bersifat terminal dan tidak diklaim lagi. **Pilihan admin (sesuai perilaku aktual kode):** (1) **membalas sendiri** dari inbox: ini **mengambil alih** percakapan (`replyToConversation` memanggil `setAiState` ke Off dengan alasan `admin_membalas`, yang juga mengosongkan tanda); (2) **tidak membalas**: AI tetap Aktif (tanda tidak mengubah status AI) dan akan menjawab pesan pelanggan **berikutnya**; karena konteks model memuat 24 pesan teks terakhir tanpa penyaringan kelayakan, pesan lama yang belum terjawab **dapat** ikut terjawab oleh jawaban itu (dikunci tes karakterisasi; bukan jaminan). **Bukan** jalan keluar: mematikan lalu menyalakan AI. Itu menghapus tanda (`setAiState` mengosongkan `review_flag`) dan menaikkan batas aktivasi (`aiBoundaryAt`), sehingga pesan lama tidak pernah diproses atau ditandai lagi. Teks UI karena itu tidak menyuruh "aktifkan AI kembali" (G4I07-R06).
- **Tidak ada eskalasi otomatis** (tidak memanggil tim, tidak mematikan AI): temuan meminta penanda tinjau yang terlihat; mengubah status AI karena kegagalan teknis akan melanggar "status AI tidak berubah diam-diam".
- **Tanda tidak dihapus otomatis**, termasuk bila pesan lama kemudian ikut terjawab oleh jawaban pesan berikutnya atau bila rekonsiliasi membuktikan pesan terkirim; admin menandai selesai (batas §5).

## 3. Tes regresi (`@tahap-4`)
Integrasi: `tests/integration/tahap4-g4i-07-tanda-tinjau.test.ts`. Statis: `tests/unit/tahap4-g4i-07-tanda-tinjau-units.test.ts`.

Cakupan: kontrol (jawaban terkirim ⇒ tanpa tanda); reproduksi auditor: kill switch pada **empat cakupan** sebelum job (0 pengiriman, 0 panggilan model), selama model berjalan (titik komit), dan tepat sebelum kirim (dipicu pemicu basis data sesudah jawaban dicatat); pelepasan kill switch (job yang sama tidak diklaim ulang; penyapu tidak menjalankan apa pun) dan **karakterisasi pesan kedua sesudah pelepasan** (pesan lama ikut konteks, tanda tidak hilang sendiri); `gagal` (400, jendela 131047) dan `belum_pasti` (timeout, 5xx, tanpa ID) dengan **tepat satu** panggilan Meta, tetap satu sesudah penyapu dan rekonsiliasi dijalankan; **jalur penyapu** (job `dikirim` + pesan `gagal`/`belum_pasti`; job habis percobaan); galat internal sebelum pesan tercatat (`gagal` + `kirim_gagal`) dan **sesudah pesan tercatat** (`kirim_belum_pasti`, job tidak ditimpa `gagal`); kegagalan penulisan tanda (status job tetap, audit `error: true`); AI dimatikan di antara pemeriksaan dan penandaan; tanda tampil di filter inbox dan nav; tanda lain tidak ditimpa; percakapan AI Off tidak ditandai (jalur `ai_off`); audit tanpa isi chat.

Bukti mutasi: sembilan mutan putaran awal (tiap titik penandaan, tanpa-menimpa, hanya-AI-Aktif, audit) tercatat tertangkap **sebelum** tinjauan §7. Hasil mutasi sesudah perbaikan tinjauan: **belum dijalankan** (diisi oleh pemilik/pembangun setelah dijalankan).

## 4. Pilihan lain yang dipertimbangkan
- **Eskalasi (AI Off + tim) untuk kegagalan teknis:** ditolak (§2). Kegagalan kirim bukan permintaan pelanggan yang butuh tim; admin tetap dapat memakai eskalasi manual.
- **Kolom/kategori baru di tabel job untuk filter:** tidak perlu; `review_flag` sudah ada dan terhubung ke filter, lencana, dan hitungan.

## 5. Batas jujur
Daftar alasan batal/tahan **tanpa** tanda (diperiksa terhadap `checkPreconditions`, titik komit, dan blok pembatalan di `runAiReplyJob`). Pelanggan yang belum dijawab karena alasan di bagian B dan C **tidak** meninggalkan tanda di inbox.

**A. Disengaja (pelanggan ditangani manusia/jawaban lain atau tanda lain sudah ada; tidak perlu tanda):**

| Alasan | Mengapa tidak perlu tanda |
|---|---|
| `ai_off`, `versi_berubah` | status AI berubah (admin mengambil alih / eskalasi); manusia atau eskalasi sudah memegang percakapan |
| `admin_sudah_membalas` | admin sudah membalas lewat TE One atau WhatsApp Business App |
| `sudah_dijawab` | balasan AI yang konteksnya memuat pesan ini sudah ada |
| `digantikan_pesan_baru` | job pesan yang lebih baru menjawab dengan konteks lengkap; penandaan hanya bila penggantian beruntun berulang (ADR-0038, `pesan_beruntun_berulang`) |
| `tidak_layak:history`, `tidak_layak:bukan_pesan_pelanggan`, `tidak_layak:sebelum_batas` | bukan pesan yang layak diproses otomatis (bukan antrean) |
| `tidak_layak:terlalu_lama`, `tidak_layak:waktu_tidak_terbukti` | sudah ditandai oleh penanda lain (`pesan_terlambat` ADR-0029; `urutan_tidak_pasti`) |
| `batas_balasan_ai`, `lampiran`, `konfigurasi_agent_*`, kartu tidak aktif di titik komit (`kartu_tidak_aktif:*`) dan alasan `tahan` lain | ditahan = **eskalasi** (AI Off 'eskalasi' + routing tim; ADR-0024); bukan jalur tanpa tanda |

**B. Butuh keputusan pemilik (pelanggan belum dijawab dan tidak ada tanda; mekanisme penandaan yang sama dapat dipakai bila diputuskan):**

| Alasan | Catatan |
|---|---|
| `batas_biaya` (D-09) | sebagian besar tertangani penjaga biaya (ADR-0019): percakapan berjalan dieskalasi (AI Off) dan kill switch fitur `ai_reply` menyala, sehingga job berikutnya ditandai `tidak_terjawab_kill_switch`. Tanpa tanda hanya bila kill switch dilepas selagi catatan batas masih terbuka (job dibatalkan `batas_biaya`) |
| `fitur_mati` | flag `ai_answers` dimatikan. **Sejak D-56 (26 Des 2026): ditandai `tidak_terjawab_konfigurasi_berubah`** (lihat Tambahan) |
| `agent_nonaktif`, `versi_agent_berubah`, `agent_diganti` | agent dinonaktifkan, versi terbit berganti, atau penempatan berubah selama job berjalan. **Sejak D-56: ditandai `tidak_terjawab_konfigurasi_berubah`** (lihat Tambahan) |
| `channel_tidak_aktif` | channel diarsipkan |
| `jendela_tertutup` | jendela layanan 24 jam tertutup; pesan bebas tidak boleh dikirim, hanya template (Tahap 6) |
| `koneksi_belum_dikonfigurasi`, `meta_belum_dikonfigurasi` | koneksi/token Meta kosong atau tidak ada: **semua** jawaban AI berhenti diam-diam tanpa tanda per percakapan |
| `tanpa_identitas_wa` | kontak tanpa identitas WhatsApp |
| `penerima_di_luar_daftar_uji` | penegakan daftar penerima uji (non-production) |
| `pesan_pemicu_tidak_ada`, `percakapan_tidak_ada` | data tidak konsisten |
| `sudah_dikirim_sebelumnya` | kunci idempotensi sudah dipakai: pesan sudah tercatat sebelumnya; hasilnya mengikuti rekonsiliasi pesan itu |

**C. Batas teknis yang diketahui:**
- **Kegagalan webhook status sesudah `diterima_api` (temuan G4I07-R02) tidak menandai percakapan.** Bila Meta menerima permintaan lalu webhook `failed` datang, pesan AI menjadi `gagal`/`ditolak_penyedia` tetapi job sudah `selesai` dan tidak ada tanda. Admin hanya melihatnya pada pesan di dalam percakapan. Menandainya dari jalur status adalah **keputusan pemilik** dan harus diuji terpisah. **Diperbarui oleh D-56 (26 Des 2026): kini ditandai `kirim_gagal_sesudah_diterima` dari jalur status; lihat bagian Tambahan.** Kalimat di atas dipertahankan sebagai catatan keadaan 25 Des 2026. (Hanya bila webhook mendahului penutupan job, yaitu job masih `dikirim` dan pesannya sudah `gagal`, penyapu `runDueAutomationJobs` menyelaraskan job dan menulis `kirim_gagal`.)
- Satu tanda per percakapan: bila sudah ada tanda lain (mis. `pesan_terlambat`), alasan baru tidak tercatat di kolom itu (jejak lengkap tetap di audit dan status job).
- `kirim_belum_pasti` tidak hilang sendiri setelah rekonsiliasi membuktikan pesan terkirim.
- Tanda hanya ditulis bila AI masih Aktif; percakapan yang sudah AI Off (admin mengambil alih) sudah ditangani manusia.
- Galat internal sesudah pesan tercatat selalu diperlakukan **tidak pasti** (`kirim_belum_pasti`), termasuk bila pesan itu ternyata sudah berstatus `gagal` pasti; penyapu kemudian menyelaraskan status job, tetapi tanda pertama tidak ditimpa. Ini pilihan konservatif (tidak menyatakan "belum dijawab" tanpa bukti).
- Penandaan terjadi **sesudah** status job ditulis (dua penulisan terpisah). Bila proses mati di antaranya, job sudah terminal dan tanda tidak ditulis; penyapu tidak menjangkau job yang sudah terminal. Celah sempit ini diterima dan tercatat.

## 6. Perlu uji ulang nyata di staging (bukan oleh developer)
Pemilik/operator: nyalakan kill switch channel uji lalu kirim pesan uji (harapan: percakapan muncul di filter "Perlu ditinjau", AI tetap Aktif, tidak ada jawaban saat kill switch dilepas); untuk `gagal`/`belum_pasti` diperlukan galat Meta yang nyata (sulit dipicu dengan sengaja; catat "belum dapat diuji nyata" bila tidak muncul). Bukti PR ini = **terbukti simulasi**.

## 7. Tinjauan multi-agen 25 Des 2026 (BUKAN audit independen)
Tinjauan ini dijalankan oleh beberapa agen AI pada hari yang sama dengan pembangunan, atas permintaan pembangun. Ia **bukan** audit independen: tidak dilakukan oleh sesi/auditor terpisah sebagaimana AGENTS.md §2 butir 6, dan **tidak menggantikan** audit Gate. Temuan diverifikasi ulang terhadap kode sebelum diperbaiki. Hasil menjalankan tes/mutasi sesudah perbaikan: **belum ada** (diisi pemilik/pembangun setelah dijalankan).

| ID | Temuan (terverifikasi) | Perbaikan |
|---|---|---|
| G4I07-R01 (sedang) | Penyapu `runDueAutomationJobs` menutup job `ai_reply` menjadi `gagal`/`belum_pasti` (termasuk `terlalu_banyak_percobaan`) tanpa tanda, sehingga klaim §2 tidak berlaku di jalur itu. | Penandaan dipindah ke `job-review.ts` (tanpa siklus impor; hanya bergantung pada `job-util.ts`) dan dipanggil dari pekerja **dan** penyapu. Tes: job `dikirim` + pesan `gagal`/`belum_pasti`, dan job habis percobaan, lewat `runDueAutomationJobs`. |
| G4I07-R02 (sedang; **tidak diperbaiki**) | Webhook status `failed` sesudah `diterima_api` tidak menandai percakapan. | Dicatat sebagai batas yang diketahui dan butuh keputusan pemilik (§5-C). Di luar rumusan literal G4I-07 (job `gagal`/`belum_pasti`/`dibatalkan kill_switch`). |
| G4I07-R03 (sedang) | Blok `catch` menandai `kirim_gagal` dan menimpa job `dikirim` menjadi `gagal` walau pesan sudah tercatat/terkirim, sehingga UI menyatakan "belum dijawab" tanpa bukti. | `catch` membaca bukti pesan keluar (`outbound_message_id`, baris pesan berkunci `job-<id>`). Sudah tercatat atau bukti tidak terbaca ⇒ `kirim_belum_pasti`, job tidak ditimpa; `gagal` + `kirim_gagal` hanya bila terbukti belum ada pesan. Tes: galat DB disuntik sesudah Meta menerima pesan (pemicu `UPDATE messages` ke `diterima_api`). |
| G4I07-R04 (sedang; klaim) | Klaim "pesan lama tidak diproses setelah kill switch dilepas" hanya terbukti untuk job yang sama; pesan lama tetap ikut konteks dan dapat terjawab oleh job pesan berikutnya, sedangkan tanda tetap tampil. | Redaksi UI/ADR diperhalus (§2); tes karakterisasi yang mengunci perilaku aktual (pesan kedua sesudah pelepasan: konteks memuat pesan lama, tanda tidak hilang sendiri). Perilaku tidak diubah; apakah tanda perlu dikosongkan otomatis adalah keputusan pemilik. |
| G4I07-R05 (rendah; klaim) | Daftar "alasan yang tidak ditandai" tidak lengkap (mis. `meta_belum_dikonfigurasi`, `jendela_tertutup`). | §5 dilengkapi dan dipisah: disengaja (A), butuh keputusan pemilik (B), batas teknis (C). |
| G4I07-R06 (rendah; klaim) | Teks UI menyuruh "aktifkan AI kembali", padahal tanda hanya ada saat AI Aktif dan Off→On menghapus tanda serta menaikkan batas aktivasi (pesan lama tak pernah diproses lagi). | Teks UI dan §2 diganti. **Koreksi atas usulan perbaikan peninjau** ("balas sendiri; AI akan menjawab pesan berikutnya"): membalas dari inbox ternyata mengambil alih (AI Off, tanda terhapus), sehingga teks membedakan dua pilihan: balas sendiri (AI Off) atau biarkan AI Aktif menjawab pesan berikutnya. Tes statis melarang frasa "aktifkan AI kembali"; tes integrasi mengunci bahwa membalas mengosongkan tanda dan menjadikan AI Off. |
| G4I07-R07 (rendah) | Judul tes "AI sudah Off" tidak sesuai jalur yang diuji; kegagalan penulisan tanda tidak diuji dan tidak dapat dibedakan dari no-op; asersi "tanpa retry" lemah. | Judul diperbaiki; tes baru: AI dimatikan di antara pemeriksaan dan penandaan, kegagalan penulisan tanda (status job tetap), penyapu + rekonsiliasi tidak menambah panggilan Meta; audit memuat `error`/`jalur`. Catatan: dugaan bahwa menghapus guard `ai_status='aktif'` lolos tes **tidak benar** (guard di `markConversationForReview` sudah dikunci tes penanda generik). |
| G4I07-R08 (rendah; risiko CI) | Cabang belum memuat `main` terbaru (konflik di `ai-reply.ts` dan `tests/baseline-counts.json`). | Sudah dikerjakan sebelum putaran ini (merge `main`); tidak diulang. Baseline `@tahap-4` mengikuti hitungan aktual dan diisi pemilik setelah menjalankan suite. |

## Tambahan 26 Desember 2026 (D-56, G4R-03)

- **Status:** dibuat untuk implementasi (26 Des 2026); menunggu **audit independen di sesi terpisah** sebelum merge. Bukti = **terbukti simulasi** (PostgreSQL nyata, webhook dan antrean inbound nyata, mock Graph, provider AI tiruan). Belum diuji dengan Meta sungguhan.
- **Pemicu:** audit ulang Gate 4 (`docs/gates/audit-gate-4-ulang-2026-12-26.md` §6, **G4R-03**; baris G4I-07 di §2 "Tertutup sebagian"). Dua kasus yang di §5 tercatat "butuh keputusan pemilik": (a) webhook status `failed` sesudah Meta menerima kiriman; (b) job yang gugur karena versi agent/flag berubah.
- **Keputusan pemilik D-56 (26 Des 2026):** kedua kasus **ditandai "perlu ditinjau"**, **tanpa kirim ulang** (kontrak inti #5), status AI tidak diubah. Baris D-56 dicatat di `docs/decisions.md` lewat PR terpisah (#98); PR ini tidak mengubah berkas itu.
- **Kontrak inti (AGENTS.md §6): tidak berubah.** Tanda melengkapi kontrak #5 (status mengikuti bukti penyedia; tanpa retry buta), tidak mengubahnya. **Tidak ada migrasi**: alasan baru disimpan di `conversations.review_flag` (teks tanpa CHECK).

### T1. Alasan tinjau baru (`review-reasons.ts`)

| Alasan | Kapan | Syarat menulis tanda |
|---|---|---|
| `kirim_gagal_sesudah_diterima` | jawaban AI (job `ai_reply` dengan `outbound_message_id` = pesan itu) diterima Meta, lalu webhook status `failed` membuat pesan `gagal` | AI masih Aktif dan belum ada tanda lain (sama dengan `markConversationForReview`) |
| `pengantar_gagal_sesudah_diterima` | pesan pengantar eskalasi otomatis (`ai_escalations.intro_message_id`) diterima Meta, lalu `failed` | percakapan masih AI Off alasan `eskalasi` **pada versi eskalasi itu** (`ai_version_after`; admin belum mengambil alih) dan belum ada tanda lain. Pengecualian sadar atas aturan "hanya saat AI Aktif": pengantar selalu dikirim sesudah AI Off |
| `tidak_terjawab_konfigurasi_berubah` | job jawaban AI `dibatalkan` dengan alasan di `CONFIG_CHANGE_CANCEL_REASONS` | AI masih Aktif dan belum ada tanda lain |

Tanda tidak menimpa tanda lain; tidak ada yang mengirim pesan, membuat job, atau mengubah status AI/job. UI (`reviewReasonText`) menjelaskan ketiganya.

### T2. (a) Webhook `failed` sesudah diterima Meta

- **Titik penandaan:** `applyStatusesToMessage` (`conversations-messages/status.ts`) memanggil `flagFailedAfterAccept` (`review.ts`) **pada perpindahan** status pesan ke `gagal`, di dalam transaksi yang sama dengan perubahan status. Penurunan status dari bukti Meta (`deriveStatus`, `PROVIDER_STATUS`) tidak berubah; `whatsapp-adapter` tetap hanya menormalisasi webhook; modul `automation` tidak membaca status Meta (diuji statis). Modul `conversations-messages` sudah memiliki penanda tinjau (`markConversationForReview`) dan sudah membaca `automation_jobs` (`ai-state.ts`), jadi tidak ada ketergantungan modul baru; tidak ada kait (hook) dalam memori yang dapat terlewat di proses lain.
- **Idempoten:** webhook `failed` duplikat tidak mengubah status (`derived === m.status` keluar lebih awal), jadi tidak menandai ulang dan tidak menambah audit. Tanda yang sudah dihapus admin ("Tandai sudah ditinjau") tidak muncul lagi oleh duplikat. Jalur lain yang memanggil `applyStatusesToMessage` (rekonsiliasi lewat `opaque`, `settle` di `executeSend`) ikut menandai bila merekalah yang membuat perpindahan ke `gagal`.
- **Tahan galat:** penandaan dan auditnya berjalan di **savepoint** masing-masing. Kegagalan menulis tanda tidak membatalkan pencatatan status dari Meta (event inbound tidak macet), dicatat `ai_reply.review_flagged` dengan `error: true`. Audit (`jalur: "webhook_status"`, `kind`, `messageId`, `jobId`/`escalationId`, `flagged`, `error`) tanpa isi chat.
- **Status job tidak ditulis ulang:** job tetap `selesai` (pipeline selesai dan Meta menerima permintaan). Bukti kegagalan ada di status pesan (`gagal`, `ditolak_penyedia`), tanda, dan audit yang memuat `jobId`. Alasannya: status job terminal tidak diubah oleh jalur lain, dan penyapu `runDueAutomationJobs` hanya menyelaraskan job `dikirim`.
- **Pesan keluar mana yang ditandai (pilihan D-56):**

| Pesan keluar | Ditandai? | Alasan |
|---|---|---|
| Jawaban AI (job `ai_reply`) | **Ya**, `kirim_gagal_sesudah_diterima` | pelanggan belum (pasti) dijawab |
| Pengantar eskalasi otomatis | **Ya**, `pengantar_gagal_sesudah_diterima` | pelanggan mungkin tidak tahu tim akan membalas |
| Balasan manual admin (`te_one`) | Tidak | bukan pengiriman otomatis; admin melihat status **Gagal** pada pesannya sendiri; membalas sudah menjadikan AI Off |
| Echo WhatsApp Business App | Tidak | bukan dikirim TE One (status `failed` untuk echo tidak terjadi lewat jalur ini) |
| Job simulasi `ai_sim` (Tahap 3) dan pesan AI tanpa asal tercatat | Tidak | bukan jawaban AI sungguhan / tidak dapat dibuktikan asalnya |
| Notifikasi eskalasi ke staf (D-42, template) | Tidak | tidak ada baris pesan percakapan (status webhook-nya tercatat di `message_status_events` saja); bukan pesan ke pelanggan. **Batas:** status webhook `failed` untuk notifikasi D-42 tidak diselaraskan ke `ai_escalation_notifications` (lihat T4) |

### T3. (b) Pembatalan karena konfigurasi AI berubah

`cancelUnanswered` (`ai-reply.ts`) kini juga menandai alasan di `CONFIG_CHANGE_CANCEL_REASONS` (`job-review.ts`; daftar eksplisit), baik pada pemeriksaan sebelum model, sesudah memuat agent, maupun di titik komit. `reviewReasonForOutcome("dibatalkan", alasan)` memetakan alasan itu ke `tidak_terjawab_konfigurasi_berubah`. Job tetap terminal; tidak ada job baru, tidak ada balasan, tidak ada proses ulang (sama dengan kill switch, §2).

| Ditandai (`tidak_terjawab_konfigurasi_berubah`) | Pemicu |
|---|---|
| `fitur_mati` | flag `ai_answers` dimatikan saat pesan menunggu (job hanya dibuat selagi flag menyala, jadi tidak menandai semua percakapan saat flag memang mati) |
| `versi_agent_berubah` | versi agent baru diterbitkan saat pesan menunggu atau selama model berjalan |
| `agent_nonaktif` | agent dinonaktifkan atau tidak lagi punya versi terbit |
| `agent_diganti` | penempatan agent di channel berakhir/diganti |

**Tidak ditandai (disengaja; `INTENTIONAL_UNFLAGGED_CANCEL_REASONS`):** `ai_off` dan `versi_berubah` (admin membalas dari inbox → AI Off `admin_membalas`; echo dari HP → AI Off `balasan_dari_hp`; eskalasi; pembatalan job menunggu oleh `setAiState`), `admin_sudah_membalas`, `sudah_dijawab`, `digantikan_pesan_baru` (punya penanda sendiri bila berulang), `tidak_layak:history`, `tidak_layak:bukan_pesan_pelanggan`, `tidak_layak:sebelum_batas`, `tidak_layak:terlalu_lama` dan `tidak_layak:waktu_tidak_terbukti` (punya penanda sendiri). Pesan history tidak pernah membuat job.

**Tetap tanpa tanda, di luar D-56 (masih butuh keputusan pemilik, §5-B):** `channel_tidak_aktif`, `batas_biaya`, `jendela_tertutup`, `koneksi_belum_dikonfigurasi`, `meta_belum_dikonfigurasi`, `tanpa_identitas_wa`, `penerima_di_luar_daftar_uji`, `pesan_pemicu_tidak_ada`, `percakapan_tidak_ada`, `sudah_dikirim_sebelumnya`. `channel_tidak_aktif` sengaja tidak dimasukkan: mengarsipkan channel adalah penghentian operasional, bukan perubahan konfigurasi AI; bila pemilik ingin, cukup menambah alasan itu ke daftar.

### T4. Batas jujur (tambahan)
- Kegagalan webhook yang terjadi **sebelum** perubahan ini dipasang tidak ditandai surut.
- Bila sesudah `failed` Meta mengirim bukti penerimaan (`delivered`/`read`), status pesan naik ke diterima/dibaca, tetapi tanda **tidak** hilang sendiri (sama dengan `kirim_belum_pasti`).
- Kegagalan **langsung** (respons Meta) untuk pengantar eskalasi tetap hanya tercatat di `ai_escalations.intro_status = gagal`, tanpa tanda; D-56 hanya menyebut kegagalan lewat webhook.
- Notifikasi D-42: status webhook `failed` tidak diselaraskan ke `ai_escalation_notifications.status` (G4I-13 terkait, belum ada bukti kirim nyata).
- Untuk `pengantar_gagal_sesudah_diterima`, membalas dari inbox **tidak** menghapus tanda (AI sudah Off, `setAiState` no-op); admin menandai selesai. Teks UI menyatakan ini.
- `flag ai_answers` yang dimatikan **selama model berjalan** (G4R-07) tidak diperiksa ulang di titik komit; itu temuan terpisah dan tidak diubah di sini.

### T5. Tes regresi (`@tahap-4`)
Integrasi: `tests/integration/tahap4-d56-g4r-03-tanda-tinjau.test.ts` (reproduksi auditor lewat webhook dan pipeline nyata): `failed` sesudah diterima ⇒ tanda, AI Aktif, job `selesai`, 0 kirim ulang sesudah penyapu + rekonsiliasi dan sesudah `failed` dua kali; duplikat sesudah tanda dihapus tidak menandai ulang; `delivered` lalu `failed` tanpa tanda; tanda lain tidak ditimpa; kegagalan penulisan tanda tidak membatalkan status (savepoint, `error: true`); pengantar eskalasi gagal ⇒ tanda, dan tanpa tanda bila admin sudah mengambil alih; balasan manual admin dan pesan AI tanpa asal ⇒ tanpa tanda; versi agent diterbitkan / flag `ai_answers` dimatikan / versi terbit dicabut / penempatan diganti saat pesan menunggu, dan versi diterbitkan selama model berjalan ⇒ tanda, 0 balasan, tanpa proses ulang; negatif: admin sudah membalas, admin membalas dari inbox, echo dari HP, history ⇒ tanpa tanda; regresi G4I-07: Meta 400/429/500/timeout dan kill switch di titik komit tidak berubah. Statis/unit: `tests/unit/tahap4-d56-g4r-03-units.test.ts`. Uji mutasi manual saat pembangunan: mematikan pemanggilan di `status.ts` dan cabang konfigurasi di `cancelUnanswered` membuat 10 tes integrasi gagal.

**Asersi lama:** tidak ada yang dilemahkan atau diubah. Satu baris **ditambahkan** pada `tests/unit/tahap4-g4i-07-tanda-tinjau-units.test.ts` (ekstraksi alasan dari `cancelUnanswered(job, "…")` selain `cancelJob(job, "…")`) agar alasan yang kini dibatalkan lewat `cancelUnanswered` (mis. `fitur_mati`) tetap diwajibkan tercantum di ADR; ini memperkuat, bukan melemahkan.

### T6. Perlu uji ulang nyata di staging (bukan oleh developer)
`failed` sesudah diterima sulit dipicu dengan sengaja di Meta (mis. nomor penerima uji yang tidak dapat menerima); catat "belum dapat diuji nyata" bila tidak muncul. Penerbitan ulang versi agent saat pesan uji menunggu dapat diuji di staging pada channel uji (Kemitraan), bukan nomor Admisi/Hotline.
