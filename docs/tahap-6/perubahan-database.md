# Perubahan database dan migrasi (Tahap 6)

> **Status (26 Des 2026):** Bagian A (PR A, [ADR-0045](../adr/0045-template-whatsapp-model-data-dan-pengiriman-manual.md)) = migrasi **0023**. Bagian B (penjadwal follow-up) dan C belum membuat migrasi: **Belum dibuat**; berkas ini ditambah per PR. Status migrasi: **Dibuat, belum diuji** sampai pembangun mencatat hasil tes migrasi di PR/laporan; hasilnya sengaja **tidak tertulis di sini**.

Migrasi hanya **maju** dan **expand-only** (prompt Tahap 6 §13; AGENTS.md §10.3): hanya tabel baru dan kolom baru yang boleh kosong. **Tidak ada** `DROP`, `TRUNCATE`, `DELETE`, `UPDATE` data, atau perubahan tipe/penamaan kolom lama. Nomor 0023 mengikuti migrasi terakhir di `main` (0022).

## 0023_tahap6_template_whatsapp (dibangkitkan drizzle-kit)
Berkas: `drizzle/0023_tahap6_template_whatsapp.sql`, `drizzle/meta/0023_snapshot.json`, entri `idx 23` di `drizzle/meta/_journal.json`; skema Drizzle di `src/db/schema.ts` (`whatsappTemplates`, `messages.templateName`/`templateLanguage`).

### Tabel baru `whatsapp_templates`
Satu baris per template per WABA per bahasa; salinan hasil sinkron manual dari Meta.

| Kolom | Tipe | Catatan |
|---|---|---|
| `id` | uuid PK, `gen_random_uuid()` | |
| `waba_id` | text, NOT NULL | Kunci memakai **WABA** (bukan channel): dua channel dapat berbagi satu WABA. Tidak ada FK ke `channels` |
| `name` | text, NOT NULL | CHECK `whatsapp_templates_name`: panjang 1–512 **dan** cocok `^[a-z0-9_]+$` (panjang diperiksa terpisah karena regex PostgreSQL membatasi pengulang `{n,m}` sampai 255) |
| `language` | text, NOT NULL | CHECK panjang 2–16 |
| `meta_template_id` | text, boleh kosong | ID template di Meta |
| `category` | text, NOT NULL | Teks mentah dari Meta (huruf besar) |
| `status` | text, NOT NULL | **Teks mentah** dari Meta (himpunan nilai terbuka → tanpa CHECK); hanya `APPROVED` yang dapat dikirim |
| `parameter_format` | text, NOT NULL, default `POSITIONAL` | CHECK `POSITIONAL` / `NAMED` |
| `components` | jsonb, NOT NULL, default `[]` | Komponen apa adanya dari Meta; tanpa data pelanggan |
| `param_spec` | jsonb, NOT NULL, default `{}` | Turunan kode `{header, body}`: **dihitung saat sinkron DAN dihitung ulang dari `components` saat kirim**; nilai tersimpan hanya dipakai pemilih/daftar |
| `supported` | boolean, NOT NULL, default **false** | Fail-closed; saat kirim juga dihitung ulang dari komponen |
| `unsupported_reason` | text, boleh kosong | |
| `first_seen_at`, `last_synced_at`, `updated_at` | timestamptz, NOT NULL, default `now()` | `last_synced_at` = umur data untuk penjaga kirim |
| `removed_at` | timestamptz, boleh kosong | Terisi bila hilang dari sinkron lengkap; baris tidak dihapus |

Indeks: **unik** `whatsapp_templates_unique` (`waba_id`, `name`, `language`); `whatsapp_templates_waba_idx` (`waba_id`, `status`).

### Kolom baru pada `messages` (nullable, tanpa default)
| Kolom | Isi |
|---|---|
| `template_name` | nama template untuk pesan keluar template; NULL untuk semua pesan lain |
| `template_language` | kode bahasa template |

CHECK baru **`messages_template_shape`**: kedua kolom terisi **bersama atau kosong bersama**, dan bila terisi: `direction = 'keluar'`, `source = 'te_one'`, `type = 'text'`. `messages.type` **tetap `text`** dan `body` = teks hasil render (render lokal dari salinan sinkron; bukan jaminan teks akhir di sisi Meta); CHECK `messages_type` **tidak diubah**.

## Sifat expand-only dan keamanan migrasi
- Pesan yang sudah ada tidak berubah: kedua kolom baru NULL, sehingga CHECK baru terpenuhi untuk semua baris lama. `ADD CONSTRAINT … CHECK` memeriksa seluruh tabel `messages` saat dijalankan (pada skala pengguna awal dianggap kecil; **tidak diukur**).
- Tidak ada data yang dibuat migrasi (tabel baru kosong); daftar template baru terisi setelah **sinkron manual** oleh pengguna berizin pada koneksi channel yang **terverifikasi**, itu pun hanya bila flag `template_whatsapp` menyala (flag `follow_up` terpisah dan tidak membuka sinkron).
- Menjalankan `db:migrate` ulang tidak menerapkan 0023 dua kali karena drizzle mencatatnya di jurnal; berkas SQL-nya sendiri **bukan** skrip idempoten (tanpa `IF NOT EXISTS`). Tidak ada penulisan data yang perlu diulang.

## Pengujian migrasi: apa yang ditanam dan apa yang tidak
Berkas tes: `tests/integration/tahap6-migrasi.test.ts` (tag `@tahap-6`; keadaan per 26 Des 2026 — **rujuk berkasnya bila sudah berubah**). **Hasilnya dicatat pembangun di laporan Tahap 6 setelah dijalankan; belum tercantum di dokumen ini.** Syarat prompt §13/AGENTS.md §10.3 ("DB kosong **dan** snapshot data contoh tahap sebelumnya") dipenuhi dengan batas berikut — **jangan dibaca sebagai bukti atas data Tahap 1–5 secara menyeluruh**:

- **Database kosong:** database uji dibuat dari nol oleh setup global tes (seluruh migrasi 0000–0023 dijalankan). Tes memeriksa tabel `whatsapp_templates` ada dan kosong, kolom pesan ada, empat constraint bernama tervalidasi, dan dua indeks bernama ada. Tes statis memeriksa berkas SQL: **tepat** satu `CREATE TABLE`, dua `ADD COLUMN` nullable tanpa `DEFAULT`, satu `ADD CONSTRAINT`, dua indeks; tanpa `DROP`/`RENAME`/`TRUNCATE`/`DELETE`/`UPDATE`/`CASCADE`/`ALTER COLUMN`/`SET NOT NULL`/FK; jurnal tanpa celah dan berurutan waktu.
- **"Snapshot" = data SINTETIS yang ditanam tes pada SEBAGIAN tabel**, bukan salinan data nyata dan bukan cuplikan lengkap semua tahap (tes sendiri menamainya "snapshot data contoh SEBAGIAN"). Tes membuat database terpisah, menerapkan **berkas SQL repository** hingga 0022 (jurnal dipotong pada indeks 22) beserta `db/grants.sql`, lalu menanam baris pada 19 tabel yang tercantum di konstanta `SEEDED` (tes mengasersi tiap tabel itu berisi lebih dari 0 baris sebelum migrasi): Tahap 1 (pengguna, channel, override flag, kill switch, audit — 2 baris), Tahap 2 (koneksi channel terverifikasi mode simulasi, kontak + identitas WhatsApp, percakapan AI Off alasan `manual` versi 3, **6 pesan**: masuk pelanggan, keluar `te_one`, keluar `ai`, keluar echo `whatsapp_business_app`, masuk `history`, masuk gambar; sumber lead), Tahap 3 (peristiwa AI, catatan internal, balasan cepat), Tahap 4 (satu agent AI dan **satu catatan eskalasi AI**), Tahap 5 (**satu label, satu pipeline, satu status pipeline**).
- **Tidak ditanam** (jadi tidak diuji oleh snapshot ini): versi agent AI, Kartu Program dan batch, knowledge, penugasan label pada percakapan, aturan label, item pipeline, notifikasi eskalasi, `ai_runs`, media, penerima uji, data laporan. Tiga tabel (`automation_jobs`, `domain_outbox`, `ai_agent_versions`) ikut **dihitung** tetapi berisi **0 baris**, sehingga hanya membuktikan "migrasi tidak menambah baris", bukan bahwa data nyata di tabel itu selamat. Snapshot dari data produksi/staging yang sebenarnya **di luar uji ini**. (Keadaan berkas tes per 26 Des 2026; komentar kepala berkas itu menjadi rujukan bila daftarnya berubah.)
- **Yang diperiksa sesudah 0023 diterapkan** lewat jalur operasional (`runMigrations`, dua kali — pemanggilan kedua harus idempoten): jumlah baris 22 tabel yang dihitung (19 ditanam + 3 kosong) sama dengan sebelum (0 baris hilang); isi 6 pesan lama identik (sidik jari kolom `id, conversation_id, channel_id, direction, source, type, body, status, is_history`); penanda template NULL pada semua pesan lama; `messages_template_shape` tervalidasi; tabel template mulai kosong; status AI percakapan utuh; jumlah catatan jurnal sama dengan jumlah entri jurnal repository; constraint baru menerima pesan keluar `te_one` dengan nama+bahasa dan menolak nama tanpa bahasa, pesan masuk berpenanda, dan pesan `ai` berpenanda; indeks unik template menolak duplikat; peran `teone_app` dapat menyisipkan ke tabel template tetapi tetap tidak dapat menghapus `audit_log` atau membuat tabel; pembatasan `UPDATE` pada `audit_log`, `conversation_notes`, `conversation_ai_events` tetap berlaku.
- Data uji bertanda **CONTOH**/sintetis dan tidak memuat data pelanggan asli.

## Hak dan penjaga (yang TIDAK ditambahkan)
- `db/grants.sql` **tidak diubah**. Hak umum (`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES`) otomatis mencakup tabel baru. Tidak ada `REVOKE DELETE`, tidak ada trigger append-only, dan tidak ada penjaga integritas bertingkat (seperti TE015–TE018 di Tahap 5) untuk `whatsapp_templates`. "Baris tidak dihapus; yang hilang ditandai `removed_at`" adalah **konvensi kode**, bukan penjaga database.
- `tests/helpers/db.ts` menambahkan `whatsapp_templates` ke daftar `TRUNCATE` pengosongan database uji (hanya pembantu tes).

## Perubahan kode bersama (aditif)
- `ConvAction` +1 aksi (`template` → izin `template.send`); registri izin +3 kunci (`template.view`, `template.sync`, `template.send`; `template_followup.manage` **tidak diubah**).
- `MetaErrorCategory` +2 kategori (`pemasaran_dibatasi`, `pembatasan_negara`), untuk kode 131049/131050 dan 130497. `TemplateBlockReason` + `TEMPLATE_BLOCK_LABEL` (termasuk `koneksi_belum_terverifikasi`) digabung ke `CATEGORY_LABEL`. Daftar 16 kode yang dilaporkan terbaca di tabel resmi Meta ada di ADR-0045 §3.1 dan harus sama dengan kepala `whatsapp-adapter/errors.ts`.
- Variabel lingkungan baru `TEMPLATE_MAX_SYNC_AGE_HOURS` (bawaan 24, ASUMSI; lihat [`../pengembangan.md`](../pengembangan.md)).
- Rute baru: `GET /api/v1/channels/{id}/templates`, `POST /api/v1/channels/{id}/templates/sync`, `GET /api/v1/conversations/{id}/templates`, `POST /api/v1/conversations/{id}/template`.
- `getConversationDetail` +`can.template`, +`templatesEnabled` (flag `template_whatsapp`); daftar pesan +`templateName`/`templateLanguage`.
- Kode galat API baru: `KONEKSI_BELUM_TERVERIFIKASI`, `WABA_OPERASIONAL`, `KONEKSI_BERUBAH`, `SINKRON_TEMPLATE_GAGAL`, `TEMPLATE_PARAMETER_TIDAK_VALID`, `KONTAK_TANPA_NOMOR_WA`, dan kode huruf besar alasan penolakan template (ADR-0045 §2.3.8).
- **Perubahan pada tes yang sudah ada** (tiga tes statis dipersempit untuk kata `templates`; simulator ditambah identifier terlarang; daftar tag jurnal tes retensi bertambah satu; `CURRENT_STAGE` 5→6 di `module-status.ts`): lihat ADR-0045 §2.6. Larangan `follow-up` tetap sampai PR B.
- **Pemisahan flag** (ADR-0045 §9, masukan peninjauan PR #105): `src/modules/feature-flags/index.ts` mendaftarkan flag baru `template_whatsapp` (tahap 6, default MATI); `follow_up` tetap terdaftar (default MATI, label "Follow-up otomatis (FU-1/FU-2)") dan tidak dipakai kode PR A. **Tidak ada migrasi untuk ini:** flag tersimpan sebagai baris override hanya bila operator mengubahnya, dan bawaan flag ada di kode, sehingga 0023 tidak berubah. Baris `module-status.ts` dipecah menjadi dua (template; follow-up otomatis).
- `docs/tahap-2/arsitektur-konektor.md` diberi catatan pembaruan (riwayat Tahap 2 dibiarkan; `buildTemplate` kini juga dipakai kirim template manual).
- **Data uji E2E** (bukan bagian migrasi): `tests/e2e/prepare-db.ts` menambah dua penerima uji sintetis, satu peran dan satu pengguna "Pengirim Template E2E" dengan izin template pada channel Kemitraan CONTOH saja; flag `template_whatsapp` dan `follow_up` **tidak** dinyalakan oleh seed (spec menyalakan flag yang diperlukannya hanya selama spec berjalan; rincian flag mana yang disentuh ada di berkas spec).

## Rencana berikutnya (belum dibuat)
Migrasi 0024 dan seterusnya untuk jadwal follow-up, pengaturan teks/jam kirim, opt-out, dan jeda per chat (PR B) mengikuti aturan yang sama: expand-only, maju saja, nomor sesudah migrasi terakhir di `main` pada saat PR itu dibuka, diuji pada DB kosong dan snapshot Tahap 1–5/6.
