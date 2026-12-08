# ADR-0035 — Inbox: cari isi pesan, cari di dalam percakapan, sematan (pin), dan tandai belum dibaca

- **Status:** Diusulkan (permintaan pemilik 8 Des 2026; menunggu audit). Di balik flag `inbox` yang sudah ada.
- **Pemicu:** permintaan pemilik, merujuk perilaku Halo AI: (a) cari pesan di dalam percakapan, (b) pin, (c) mark as unread, (d) kolom cari di atas daftar juga mencari isi pesan, tidak hanya nama/nomor.
- **Kontrak §6 yang disentuh:** #1 (izin) — semua jalur baru memakai `conversationAccessSql(ctx,"view")` / `getConversationForAction(ctx,id,"view")`; tidak ada pelonggaran. Kontrak lain tidak berubah.

## 1. Keputusan
1. **Cari isi pesan di daftar.** Kata kunci `q` ≥ 3 karakter juga dicocokkan (`ILIKE`, `%`/`_`/`\` di-escape) ke `messages.body` percakapan yang **sudah lolos filter izin**. Yang dicari: pesan non-catatan-internal. Item hasil membawa `match` (potongan di sekitar kata kunci). Di bawah 3 karakter perilaku lama (nama/nomor) tidak berubah.
2. **Cari di dalam percakapan.** `GET /api/v1/conversations/:id/messages/search?q=` (min 2 karakter, default 200, maks 500 hasil, terbaru dulu). `GET …/messages?around=<id pesan>` memuat jendela pesan di sekitar hasil (404 bila pesan bukan milik percakapan; 400 bila bukan uuid) dengan `hasMore`/`hasNewer`.
3. **Sematan per pengguna.** Tabel baru `conversation_pins (user_id, conversation_id, pinned_at)`, PK ganda. `POST …/pin {pinned}`. Daftar diurut `pinned DESC, last_message_at DESC NULLS LAST, id DESC`; kursor menjadi `P|ts|id`.
4. **Tandai belum dibaca per pengguna.** Kolom baru `conversation_reads.marked_unread` (default false). `POST …/unread`. Percakapan dihitung belum dibaca bila (hitungan pesan layak > 0) **atau** `marked_unread`; `markRead` mengosongkannya. Hitungan D-16 tidak diubah.
5. **Penanda eskalasi** tetap tidak hilang otomatis (keputusan pemilik, ADR-0034).

## 2. Perubahan database (expand-only)
Migrasi `0018`: `CREATE TABLE conversation_pins` + `ALTER TABLE conversation_reads ADD COLUMN marked_unread boolean NOT NULL DEFAULT false`. Tidak ada perubahan destruktif; diuji pada DB kosong dan snapshot 0000–0017.

## 3. Privasi dan keamanan
- Pencarian hanya menjangkau percakapan yang berhak dilihat pengguna (diuji: Hotline/Admisi/viewer tidak bocor).
- Kata kunci pencarian lewat query string; log akses Caddy kini menyamarkan `q` (`deploy/Caddyfile`).
- Potongan `match` dirender sebagai teks (komponen sorot tanpa `innerHTML`, tanpa regex dari input pengguna).
- Pin dan unread pribadi: tidak masuk audit (preferensi tampilan, bukan data pelanggan), tidak terlihat pengguna lain.

## 4. Batas yang diketahui
- `ILIKE` tanpa indeks trigram; cukup untuk skala ~10 pengguna. Bila data jauh lebih besar, tambah indeks `pg_trgm` (ADR baru).
- Catatan internal tidak ikut dicari.
- Sematan/penanda belum dibaca tidak lewat feed `changes`; terlihat di tab/perangkat lain setelah daftar dimuat ulang.
- Jumlah sematan tidak dibatasi.

## 5. Status bukti
Integrasi (DB nyata) dan e2e Chromium terhadap server produksi + mock Meta: **Terbukti simulasi**. Tidak ada integrasi Meta/AI nyata di fitur ini.

## 6. Review adversarial (sebelum PR)
Tiga lensa (akses/izin, SQL/kursor/migrasi, UI/React/aksesibilitas) + verifikasi skeptis per temuan. Tidak ada temuan akses/kebocoran maupun SQL/kursor yang terbukti. Sembilan temuan UI/tampilan terbukti dan sudah diperbaiki: potongan hasil memotong pasangan surrogate / indeks meleset pada `İ` (`snippetAround`, diuji); jawaban basi `loadConversation` menimpa jendela lompatan (nomor urut pemuatan); gulir ke pesan fokus berulang tiap muat ulang; mode `around` bertahan setelah mengirim balasan; kegagalan jaringan pada pencarian tidak ditampilkan; kegagalan sematan tidak ditampilkan dan klik cepat memakai nilai basi; polling `markRead` dapat membatalkan "Tandai belum dibaca" (kini menunggu/dilewati); fokus keyboard hilang; label sematan dan teks aksesibel ikon sematan di daftar. Dua klaim ditolak skeptis: beban `ILIKE` tanpa indeks (dicatat sebagai batas §4) dan `markRead` last-writer-wins (perilaku yang dimaksudkan).
