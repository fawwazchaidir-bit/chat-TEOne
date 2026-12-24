# ADR-0012 — Tahap 5: model data label, pipeline, dan laporan; izin; batas modul

- **Status:** Diusulkan · menunggu persetujuan pemilik
- **Tahap:** 5 (migrasi 0020–0021; semula 0009–0010, dinomori ulang 24 Des 2026) · **tidak mengubah** kontrak inti #1–#7 (§6 AGENTS.md); menambah entitas, izin, dan modul secara aditif
- **Asumsi dipakai (semuanya masih Terbuka di `docs/decisions.md`; usulan default = ASUMSI):** **D-11** (tiga pipeline default, status berkategori, kolom tambahan), **D-17** (label otomatis saat AI Off: default mati), **D-23** (kategori keluhan Hotline). **D-04** (diubah 26 Nov 2026): label otomatis, pipeline, dan laporan "menyusul setelah lulus gate-nya, di balik flag mati".
- **Gate masuk — status jujur:** prompt mensyaratkan "Gate 3 diterima". `docs/gates/gate-3.md` **tidak ada** (Gate 2 baru "LANJUT TERBATAS" per keputusan pemilik 26 Nov 2026, `docs/gates/gate-2.md`). Tahap 5 dikerjakan atas **instruksi eksplisit pemilik di sesi pengerjaan ("LANJUT KERJAKAN GATE 5 DULU")**, dengan pengamanan: seluruh fitur di balik flag `labels_pipelines` (default **mati**), tanpa tag penerimaan, tanpa klaim gate, tanpa uji nyata.

## Konteks
Prompt Tahap 5 meminta (A) label manual dan otomatis berbasis kata/frasa, (B) beberapa pipeline yang terhubung ke chat dengan deteksi pembaruan bersamaan, dan (C) laporan dasar + ekspor CSV, dengan izin per channel yang diperiksa di server dan audit penuh. Risiko utamanya adalah **kebocoran lintas channel**, **penimpaan diam-diam**, dan **otomatisasi yang menjalar** (label memicu pesan/AI/follow-up). Bentuk data dan batas modul dirancang agar tiga risiko itu ditolak oleh struktur, bukan hanya oleh disiplin kode.

## Keputusan

### 1. Modul baru dan batasnya
`labels`, `pipelines`, `reports` (modul baru, masing-masing dengan antarmuka `index.ts`). `labels` **hanya** mengimpor dari `conversations-messages` fungsi akses percakapan dan pendaftaran subscriber (`conversationAccessSql`, `getConversationForAction`, `canAccessConversation`, `onCustomerMessage`); ia **tidak** mengimpor jalur kirim, status AI, outbox, `automation`, klien Meta, kill switch, maupun modul tahap berikutnya, dan **tidak menulis** `messages`, `automation_jobs`, outbox, atau kolom AI percakapan. Hal ini dijaga **tes statis** (`tests/unit/tahap5-units.test.ts`) dan dibuktikan perilaku (CCP 5.1). `pipelines` dan `reports` juga tidak menyentuh jalur kirim/AI; `reports` hanya membaca (kecuali audit ekspor).

**Pelonggaran tes arsitektur (sempit, atas ADR ini):** larangan Tahap 4 dan 6–9 pada tes statis `tests/unit/architecture.test.ts` dan `tests/unit/tahap2-units.test.ts` **tetap penuh** (`ai-agents`, `follow-up`, `program-cards`, `knowledge`, `templates`). Yang dilepas hanya `labels` dan `pipelines`. Satu asersi di `tahap2-migration-retention.test.ts` (daftar jurnal migrasi) ditambah 0009–0010 dan hitungan migrasi terapan dibuat mengikuti jurnal (sebelumnya angka tetap). Tidak ada tes yang dihapus atau di-skip.

### 2. Label
`labels` (global; nama unik tanpa membedakan huruf besar/kecil, tanpa spasi tepi/ganda/karakter kontrol; warna `#RRGGBB`; arsip, bukan hapus). `conversation_labels`: **satu baris per pasangan percakapan×label** (label tidak pernah ganda), status `aktif|dihapus`, asal terakhir `manual|otomatis`, `channel_id` yang **harus sama** dengan channel percakapan (trigger **TE015**) — label melekat pada percakapan per channel dan tidak menyebar ke channel lain. `conversation_label_events`: riwayat **append-only** (label, percakapan, channel, aksi, pengguna, waktu, asal, ID+versi aturan). Label tidak tersinkron ke WhatsApp Business App maupun Halo AI.

### 3. Aturan otomatis dan hasil pemrosesan
`label_rules` (kata/frasa literal 1–20 buah, mode `any|all`, channel opsional, agent opsional, `run_when_ai_off` default mati [ASUMSI D-17], `status`, `activated_at`, `version`), `label_rule_versions` (riwayat **append-only**: setiap perubahan = versi baru), `label_auto_runs` (satu baris per pesan, `UNIQUE(message_id)`; status `menunggu|diterapkan|tidak_cocok|perlu_ditinjau|dilewati_ai_off|gagal`). Rincian perilaku: **ADR-0013**. **Kondisi berbasis AI: Belum dibuat** (default prompt §1: dikerjakan setelah go-live di balik flag mati, hanya bila Gate 4 diterima dan D-04 memasukkannya).

### 4. Pipeline
`pipelines` (jenis `umum|komplain`; jenis **tidak berubah**, TE016), `pipeline_statuses` (kategori `terbuka|menang|gagal`; diarsipkan, tidak dihapus), `pipeline_options` (`alasan_gagal` dan `kategori_keluhan`; kategori keluhan hanya di pipeline komplain, TE016), `pipeline_items`, `pipeline_item_events` (**append-only**; menyimpan PIC lama). Tujuh kolom prompt + Nilai (bigint Rp), Alasan gagal, Sumber lead (dihitung dari percakapan, hanya baca), Kategori keluhan. **Relasi ke chat = `conversation_id`** (bukan salinan nama pelanggan); `channel_id` data disalin dari percakapan dan **harus sama** (TE016) — dasar izin. Tenggat = `due_date` (+ `due_time` opsional, waktu dinding Asia/Jakarta): tanggal tanpa jam tetap berarti "sepanjang hari itu".
**Penjaga di database:** status/alasan/kategori harus milik pipeline yang sama (TE016); alasan gagal **wajib** bila status berkategori Gagal (TE017); `closed_at` dan `status_changed_at` **dihitung trigger** dari kategori status (tidak dapat diatur manual); **versi harus naik tepat 1 pada setiap UPDATE** (TE018) — lapis kedua di bawah deteksi konflik aplikasi.
**Seed:** tiga pipeline default D-11 dan kategori keluhan D-23 **tidak** dibuat migrasi; dibuat atas tindakan eksplisit pengguna `pipeline.manage` (tombol "Buat tiga pipeline default"; idempoten), ditandai ASUMSI. Daftar alasan gagal contoh adalah usulan pembangun (bukan bagian D-11) dan wajib ditinjau.

### 5. Izin (registri hanya bertambah; kunci lama tidak diganti nama)
Pemetaan prompt §21 → kunci: lihat label=`label.view` · kelola label=`label.manage` (ada) · tambah/hapus label di chat=`label.apply` · lihat aturan=`labelrule.view` · kelola+aktifkan aturan=`labelrule.manage` · simulasi=`labelrule.simulate` · lihat pipeline=`pipeline.view` · buat=`pipeline.create` · ubah=`pipeline.update` · arsipkan=`pipeline.archive` · kelola definisi=`pipeline.manage` (ada) · lihat laporan=`report.view` (prompt: "laporan.lihat") · ekspor=`data.export` (prompt: "data.ekspor"). Sembilan kunci baru + empat kunci lama yang kini `available: true`. Semuanya bercakupan channel.
**Aturan cakupan:** definisi label dan definisi pipeline **GLOBAL** → perlu cakupan **semua channel**; aturan label dan data pipeline diperiksa terhadap channelnya; aturan "semua channel" dan data pipeline tanpa channel perlu cakupan semua channel. `ACTION_PERMISSION` di akses percakapan bertambah tiga aksi (`label`, `label_view`, `pipeline`) sehingga **aturan akses pengalihan tim (kontrak inti #1) berlaku sama**. Peran awal baru (hanya instalasi baru): Manajer = hanya melihat; Admin per channel = mengelola aturan dan data channelnya, **tanpa** ekspor.

### 6. Tanpa kebocoran chat lewat pipeline (§17)
Pengguna dengan `pipeline.view` tetapi tanpa akses chat melihat data pipeline-nya saja: tanpa ID percakapan, nama pelanggan, isi, atau ringkasan. Satu kueri yang sama memakai kondisi akses channel + kondisi akses percakapan (LATERAL) untuk daftar, jumlah, pencarian, dan detail. Pencarian hanya pada judul/deskripsi data itu sendiri. Sumber lead pada data hanya kategori kasar (`referral`/`tanpa_referral`), tanpa tajuk/URL iklan.

### 7. Pembaruan bersamaan
Setiap perubahan data pipeline wajib membawa `expectedVersion`; baris dikunci (`FOR UPDATE`) dan versi dibandingkan; tidak cocok ⇒ **409 `VERSION_CONFLICT`** beserta data terbaru dan siapa yang mengubah. Perubahan tidak tersimpan sebagian. Perubahan relasi chat hanya lewat endpoint eksplisit (PATCH menolak bidang relasi: skema ketat), sehingga mengubah status/PIC tidak mungkin menghilangkan relasi (CCP 5.5).

### 8. Laporan dan ekspor
Semua angka dari agregasi SQL (bukan perkiraan); periode = tanggal inklusif Asia/Jakarta, maks. 366 hari; cakupan = channel dengan `report.view`. Definisi setiap metrik: `docs/tahap-5/definisi-metrik-laporan.md` dan dibawa bersama hasil. Eskalasi per **alasan** = **Belum tersedia** (alasan dicatat mulai Tahap 4 yang belum dibuat). Ekspor CSV: izin `data.export` **ditambah** izin lihat dataset, pada channel yang sama; **audit dulu baru data dikembalikan**; tanpa isi chat, nama, nomor, atau deskripsi; pelindung injeksi rumus; maks. 20.000 baris.

### 9. Temuan integrasi yang mengubah modul Tahap 3 (aditif, diuji)
Registri subscriber event pesan (`conversations-messages/events.ts`) dipindah dari variabel modul ke registri **per proses** (`globalThis`, `Symbol.for`). Alasan: E2E G6 menunjukkan bundel produksi Next.js dapat memuat modul itu **dua kali**, sehingga handler yang terdaftar lewat salinan lain tidak pernah menerima event — tanpa galat apa pun. Perilaku tidak berubah bagi subscriber lama (automation).

## Konsekuensi
Tahap 5 menambah 11 tabel, 7 penjaga/fungsi database, 1 indeks, 9 izin, 3 modul, 29 route API, 4 halaman. Semua di balik flag `labels_pipelines`. **Belum dibuat:** kondisi label berbasis AI; pemilihan agent pada aturan di UI (API mendukung `agentId`; Tahap 4 belum membuat agent); rincian eskalasi per alasan; papan kanban (opsional prompt §15); integrasi Training & Operations (hanya ID stabil: `pipeline_items.id`, `contacts.public_ref`). **Belum dapat diuji:** uji nyata dengan nomor uji (Meta asli).

## Tambahan 24 Desember 2026 — penyesuaian dengan `main` (D-50(4))
Keputusan di atas tidak berubah. Yang disesuaikan:

- **Migrasi** `0009`/`0010` milik Tahap 5 menjadi `0020`/`0021`, karena nomor itu sudah dipakai Tahap 4. Isi SQL sama; belum pernah dirilis.
- **Batas modul.** Tahap 4 sudah membuat `program-cards`, `knowledge`, dan `ai-agents` lewat ADR masing-masing. Larangan yang tersisa pada `architecture.test.ts`, `tahap2-units.test.ts`, dan `tahap4-struktur-units.test.ts` adalah modul Tahap 6: `follow-up` dan `templates`.
- **Izin Tahap 4** pada `tahap5-units.test.ts` kini diperiksa "tersedia", sesuai keadaan `main`. `ai.audit` tetap "belum tersedia".
- **CSV.** Pemeriksaan "satu penulis CSV" menerima `jadwal-aktif-manager.tsx` (Tahap 4), yang hanya mengunduh baris judul template. Isi unduhannya dikunci di test yang sama.
- **Gate masuk.** Keputusan Gate 3 (3 Des) dan Gate 4 (24 Des, D-50/D-52) kini tercatat, keduanya LANJUT TERBATAS. D-23 sudah Diputuskan (28 Nov); D-11 dan D-17 masih ASUMSI.
