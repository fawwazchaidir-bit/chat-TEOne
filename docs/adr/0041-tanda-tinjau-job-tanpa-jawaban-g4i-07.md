# ADR-0041 — Tanda "perlu ditinjau" untuk job jawaban AI yang berakhir tanpa jawaban terkirim (G4I-07)

- **Status:** Diterima untuk implementasi (25 Des 2026; Paket 2b perbaikan temuan Sedang Gate 4); menunggu audit independen sebelum merge. Bukti = **terbukti simulasi** (provider tiruan, mock Graph, PostgreSQL nyata). Perilaku nyata belum diuji (§6).
- **Pemicu:** audit independen Gate 4 di sesi terpisah (`docs/gates/audit-gate-4-sesi-terpisah-2026-12-24.md`), **G4I-07**: pesan yang tidak terjawab karena kill switch, kirim ditolak Meta, atau hasil kirim tidak pasti tidak menghasilkan penanda tinjau maupun eskalasi; reproduksi: job `dibatalkan kill_switch:global`, `gagal parameter`, `belum_pasti` dengan `review_flag` kosong; admin tidak punya tanda di daftar inbox bahwa pelanggan belum dijawab.
- **Kontrak inti (AGENTS.md §6):** **tidak ada yang berubah.** Kontrak #4 (status AI berversi; tidak diubah diam-diam), #5 (tanpa retry buta; hasil tidak pasti → rekonsiliasi), dan #7 (kill switch tidak pernah menyala kembali sendiri) dipertahankan dan diuji. Penandaan hanya menulis `conversations.review_flag` (kolom Tahap 3; alasan disimpan sebagai teks, tanpa CHECK) dan audit. **Tidak ada migrasi**, tabel, atau kolom baru.

## 1. Akar masalah
`runAiReplyJob` memberi alasan terminal pada job (`dibatalkan` dengan `kill_switch:*`, `gagal`, `belum_pasti`) dan hanya itu: status terlihat pada baris pesan di dalam percakapan (bila ada pesan yang tercatat) atau pada tabel job, bukan di **daftar inbox** tempat admin bekerja. Penanda "perlu ditinjau" (D-26, ADR-0029, ADR-0038) hanya dipakai untuk pesan terlambat, urutan tidak pasti, dan pesan beruntun berulang.

## 2. Keputusan
Tiga alasan tinjau baru (`REVIEW_REASON`, `review-reasons.ts`) ditulis oleh `markConversationForReview` (`review.ts`; menggeneralisasi penanda D-26) pada setiap akhir job tanpa jawaban terkirim:

| Akhir job | Titik | Alasan tinjau |
|---|---|---|
| `dibatalkan` `kill_switch:*` (global/channel/fitur/chat) | sebelum model; di titik komit; tepat sebelum panggilan Meta (`preSend`) | `tidak_terjawab_kill_switch` |
| `gagal` (Meta menolak, parameter, jendela, kategori apa pun selain kill switch) | sesudah `executeSend` | `kirim_gagal` |
| `gagal` karena galat internal tak terduga (`galat:*`) | blok `catch` | `kirim_gagal` |
| `belum_pasti` (timeout, jaringan, 5xx, respons tanpa ID) | sesudah `executeSend` | `kirim_belum_pasti` |

Aturan penandaan (sama dengan penanda yang sudah ada): hanya bila percakapan masih **AI Aktif** dan **belum ada tanda lain** (tanda pertama tidak ditimpa); **status AI dan versinya tidak berubah**; tidak mengirim apa pun dan tidak membuat job. Kegagalan menulis tanda tidak boleh mengubah status job (tanda hanya pelengkap). Setiap penandaan diaudit (`ai_reply.review_flagged`: alasan, id job, apakah tanda ditulis; **tanpa isi chat**). Tanda tampil di filter inbox `review=1`, lencana "Perlu ditinjau", dan hitungan `nav.review`; UI menjelaskan tiap alasan dan menawarkan "tandai selesai" (aksi manusia yang sudah ada).

### Yang sengaja tidak dilakukan
- **Tidak ada retry/proses ulang otomatis.** `gagal` dan `belum_pasti` tidak dikirim ulang (kontrak #5); `belum_pasti` ditangani rekonsiliasi berbasis bukti penyedia, bukan pengiriman ulang.
- **Pesan lama tidak diproses otomatis setelah kill switch dilepas** (kontrak #7: kill switch tidak pernah menyala kembali sendiri, dan tidak ada yang "menghidupkan ulang" pekerjaan di belakangnya). Job yang `dibatalkan` bersifat terminal dan tidak diklaim lagi; admin memutuskan (membalas sendiri, atau mengaktifkan AI lalu menunggu pesan berikutnya).
- **Tidak ada eskalasi otomatis** (tidak memanggil tim, tidak mematikan AI): temuan meminta penanda tinjau yang terlihat; mengubah status AI karena kegagalan teknis akan melanggar "status AI tidak berubah diam-diam".
- **Tanda tidak dihapus otomatis** bila rekonsiliasi kemudian membuktikan pesan terkirim; admin menandai selesai (batas §5).

## 3. Tes regresi (`@tahap-4`, `tests/integration/tahap4-g4i-07-tanda-tinjau.test.ts`)
Kontrol (jawaban terkirim ⇒ tanpa tanda); reproduksi auditor: kill switch pada **empat cakupan** sebelum job (0 pengiriman, 0 panggilan model), selama model berjalan (titik komit), dan tepat sebelum kirim (dipicu pemicu basis data sesudah jawaban dicatat); pelepasan kill switch (tanpa job menunggu/baru, 0 kiriman, job yang sama tidak diklaim ulang); `gagal` (400, jendela 131047) dan `belum_pasti` (timeout, 5xx, tanpa ID) dengan **tepat satu** panggilan Meta; galat internal; tanda tampil di filter inbox dan nav; tanda lain tidak ditimpa; percakapan AI Off tidak ditandai; audit tanpa isi chat. Sembilan mutan (tiap titik penandaan, tanpa-menimpa, hanya-AI-Aktif, audit) semuanya tertangkap.

## 4. Pilihan lain yang dipertimbangkan
- **Eskalasi (AI Off + tim) untuk kegagalan teknis:** ditolak (§2). Kegagalan kirim bukan permintaan pelanggan yang butuh tim; admin tetap dapat memakai eskalasi manual.
- **Kolom/kategori baru di tabel job untuk filter:** tidak perlu; `review_flag` sudah ada dan terhubung ke filter, lencana, dan hitungan.

## 5. Batas jujur
- Alasan yang **tidak** ditandai (di luar tiga yang diminta, dicatat untuk keputusan pemilik): `batas_biaya` (D-09), `fitur_mati` (flag `ai_answers` dimatikan), `agent_nonaktif`/`versi_agent_berubah`/`agent_diganti`, `channel_tidak_aktif`. Dalam kasus-kasus itu pelanggan yang belum dijawab juga tidak meninggalkan tanda di inbox. Penandaannya memakai mekanisme yang sama bila pemilik memutuskan.
- Satu tanda per percakapan: bila sudah ada tanda lain (mis. `pesan_terlambat`), alasan baru tidak tercatat di kolom itu (jejak lengkap tetap di audit dan status job).
- `kirim_belum_pasti` tidak hilang sendiri setelah rekonsiliasi membuktikan pesan terkirim.
- Tanda hanya ditulis bila AI masih Aktif; percakapan yang sudah AI Off (admin mengambil alih) sudah ditangani manusia.

## 6. Perlu uji ulang nyata di staging (bukan oleh developer)
Pemilik/operator: nyalakan kill switch channel uji lalu kirim pesan uji (harapan: percakapan muncul di filter "Perlu ditinjau", AI tetap Aktif, tidak ada jawaban saat kill switch dilepas); untuk `gagal`/`belum_pasti` diperlukan galat Meta yang nyata (sulit dipicu dengan sengaja; catat "belum dapat diuji nyata" bila tidak muncul). Bukti PR ini = **terbukti simulasi**.
