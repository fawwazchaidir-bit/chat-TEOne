# ADR-0017 — Tahap 4 (Opsi B): AI Agents — konfigurasi `agent-v1`, versi, sumber sisi agent, penempatan per channel

- **Status:** Diusulkan · menunggu audit independen dan persetujuan pemilik
- **Tahap:** 4 (perintah developer Opsi B, Minggu 2 butir 6) · **tanpa migrasi** (tabel dari migrasi 0007–0008) · **tidak mengubah** kontrak inti #1–#7 (AGENTS.md §6)
- **Menerapkan:** prompt Tahap 4 §4 (AI Agents) dan §5 (pergantian agent), ADR-0010 §2–4, D-10, D-15/D-30 (hanya pemetaan alasan → tim; pesan pengantar = Minggu 3)
- **Tanpa dependensi baru.**

## Konteks
ADR-0010 membuat tabel agent/versi/penempatan/pilihan sumber dengan penjaga di DB (versi terbit beku `TE010`, satu agent per channel `TE012`, agent terpakai tidak boleh dinonaktifkan `TE011`, pilihan sumber beku pada versi non-draft `TE014`), dan menetapkan `config` sebagai JSON yang divalidasi di modul `ai-agents`. Butir ini membangun modul itu. **Agent belum menjawab siapa pun**: pipeline jawab (Minggu 3) dan adapter provider (butir 7) belum ada.

## Keputusan

### 1. Modul `ai-agents` dan izin
`src/modules/ai-agents/` (antarmuka `index.ts`; hanya mengimpor `@/db/*`, `drizzle-orm`, `zod`, `node:crypto`, `@/lib/{errors,env}`, `@/modules/{audit,feature-flags,shared/context}`; **tanpa** jaringan/Meta/outbox/inbox/otomatisasi/provider AI; dijaga tes statis). Dibalik flag `ai_agents`. Izin: `agent.view`, `agent.manage` (buat/ubah draft/nama/status/hapus/pilih sumber), `agent.publish` — **GLOBAL**; `agent.place` — **PER CHANNEL** (`can("agent.place", channelId)`). Keempatnya `available: true`. Pengguna yang hanya punya `agent.place` pada channel tertentu melihat **hanya** channel itu dan daftar agent yang dapat ditempatkan, tanpa tim/kartu/knowledge.

### 2. Konfigurasi `agent-v1` (JSON, tanpa migrasi)
Bidang (semua dapat diubah tanpa kode): `peran`, `identitas`, `bahasa`, `nada`, `sapaan`, `emoji` (`tidak` | `terbatas` + daftar satu-emoji), `batasGaya` (maks kalimat/kata per kalimat/pertanyaan; bawaan 2/15/1 = gaya awal Chelsea, prompt §6), `instruksi` (≤ 20.000), `eskalasi` (larik `{alasan, timId}`), `rujukan` (berkas+SHA-256 sumber impor). Skema `strict` (kolom asing ditolak). **Alasan eskalasi** (11): `default`, `tanya_identitas` (D-10), `batas_balasan_ai` (D-29), `minta_manusia`, `keluhan`, `di_luar_knowledge`, `bantuan_pendaftaran`, `komersial`, `waitlist`, `lead_b2b` (D-20), `haccp_akhir` — turunan tabel pesan pengantar D-30. Di butir ini hanya **alasan → tim**; teks pengantar per alasan, penerapan batas gaya, dan routing nyata dibuat pada Minggu 3 (butir 10–12). Alasan tanpa tim memakai `default`.

### 3. Format teks hasil impor J0-08 = LEGACY, tidak dapat diterbitkan
Agent "Chelsea" hasil impor menyimpan Agent Spec sebagai teks mentah (`agent-spec-teks-v0`). Teks itu **tidak boleh** sampai ke model (J8-04: eskalasi = tindakan aplikasi; J8-11: kalimat eskalasi dengan janji waktu). Karena itu ia dibaca sebagai `legacy`: ditampilkan hanya-baca untuk menyalin, **diblokir saat terbit**, dan diganti dengan mengisi form `agent-v1`. Konversi otomatis **tidak dilakukan** (tidak menebak). Setelah form disimpan, teks mentah tidak terbawa; hanya `rujukan` (nama berkas + SHA-256) yang tersisa untuk penelusuran.

### 4. Draft, bentrok, dan terbit
Draft hanya satu per agent. Draft baru lahir dari versi terbit dan **menyalin pilihan sumbernya**. Penyimpanan memakai **sidik jari isi** (`baseSha`, wajib dikirim; `null` bila belum ada isi): berbeda dengan isi sekarang → `409 BENTROK_VERSI` (tidak menimpa pekerjaan orang lain; dua penyimpan serentak → satu menang). Terbit memeriksa **kode** (`publishChecks`): konfigurasi bukan legacy/rusak/kosong; peran, bahasa, sapaan, instruksi terisi; eskalasi `default` punya tim aktif dan semua tim tujuan ada/aktif; **D-10** (di bawah). Agent nonaktif tidak dapat menerbitkan. Audit mencatat **nama bidang** yang berubah, bukan isi instruksi.

### 5. D-10: agent tidak boleh diinstruksikan menyangkal sebagai AI / mengaku manusia
`identityDenialProblems` memeriksa peran, identitas, nada, sapaan, dan instruksi dengan pola Indonesia/Inggris ("katakan kamu bukan bot", "berpura-pura menjadi manusia", "sangkal bahwa kamu AI", dst.) dan **membebaskan** kalimat yang justru sejalan dengan D-10 ("jangan mengaku sebagai manusia"). Ini **pemeriksaan best-effort atas teks**, bukan jaminan: teks yang disamarkan dapat lolos. Penegakan sebenarnya adalah penjaga keluaran dan eskalasi `tanya_identitas` pada Minggu 3, yang diukur set uji D-21.

### 6. Sumber: sisi AGENT dan SISI SUMBER (akses dua arah ujung-ke-ujung)
Pilihan sumber (`ai_agent_version_sources`) hanya pada **draft** (versi terbit beku; trigger `TE014` tetap menjaga). Knowledge khusus-agent hanya dapat dipilih agent pemiliknya; sumber diarsipkan/tidak ada ditolak. Detail agent menandai tiap pilihan **"dapat dipakai"** hanya bila sumber juga mengizinkan agent dan berstatus aktif — selebihnya "belum dapat dipakai" (peringatan, tidak memblokir terbit). **Sisi kartu** yang belum punya API pada butir 3 ditambahkan di modul `program-cards`: `PUT /api/v1/program-cards/{id}/agents` (izin **terbit kartu**, setara sisi knowledge) dan `allowedAgentIds` pada detail kartu. Dibuktikan ujung-ke-ujung lewat API pada dua agent CONTOH ("Agent Uji Kedua" memisahkan knowledge).

### 7. Penempatan per channel (prompt §4–§5)
`placeAgent` = **satu transaksi**: kunci baris channel → akhiri penempatan aktif (waktu + pelaku) → buat yang baru **pada detik yang sama**; agent sama → tanpa perubahan; pergantian serentak → tepat satu aktif (indeks unik parsial + kunci). Syarat (kode + trigger `TE012`): agent **aktif** dengan versi **terbit**, channel tidak diarsipkan, agent CONTOH tidak di production. **Channel operasional (Admisi/Hotline) ditolak** untuk menempatkan **dan** mengakhiri (`CHANNEL_OPERASIONAL`): AGENTS.md §3.1 melarang mengubah konfigurasi nomor itu sebelum Tahap 9. Penempatan **tidak menyentuh percakapan** (AI Off tetap Off, tanpa aktivasi massal; dibuktikan tes yang membandingkan seluruh kolom status AI sebelum/sesudah dan jumlah pesan). `assigned_at` penempatan baru adalah **batas** "agent baru hanya menangani pesan pelanggan baru setelah pergantian" yang akan dipakai Minggu 3; riwayat (siapa, kapan, agent lama/baru) tersimpan di baris-baris penempatan dan audit `aiagent.placed`. Hasil agent lama tetap diperiksa ulang sebelum kirim (Minggu 3, kontrak #6).

### 8. Nonaktif dan hapus
Agent yang masih ditempatkan tidak dapat dinonaktifkan (`409 AGENT_DITEMPATKAN` + daftar channel; trigger `TE011` sebagai lapis kedua). **Hapus** hanya untuk agent yang **belum pernah terbit, belum pernah ditempatkan, dan tidak memiliki knowledge khusus**; selebihnya `409` dengan alasan (riwayat versi harus tetap ada) — nonaktifkan saja. Hapus menghapus draft, pilihan sumber, dan izin sumber atas agent itu; sumbernya tidak ikut terhapus.

### 9. Tiga agent CONTOH (prompt §4)
`POST /api/v1/ai-agent-samples` (non-production saja) membuat **Chelsea — Admisi**, **Agent Hotline — contoh**, **Agent Uji Kedua** sebagai draft v1 berkonfigurasi terstruktur, bertanda CONTOH, idempoten. Tim eskalasi **sengaja dikosongkan**: manusia harus memilihnya sebelum terbit. Agent CONTOH tidak dapat diterbitkan/ditempatkan di production. Agent "Chelsea" hasil impor J0-08 (data pemilik, legacy) tetap terpisah dari "Chelsea — Admisi" (CONTOH) — nama berbeda, keduanya data.

### 10. Perubahan pada tes yang sudah ada (sempit; tidak ada tes dihapus/di-skip)
`architecture.test.ts` dan `tahap4-struktur-units.test.ts` melarang modul `ai-agents`; dilepas **hanya untuk `ai-agents`** (larangan `pipelines`, `follow-up`, `labels`, `templates` tetap penuh). `agent.view/publish/place` (dan `agent.manage`) kini diharapkan `available: true`. Menu "AI Agent" yang "Belum tersedia" diganti tautan `/ai-agents` saat flag menyala.

## Konsekuensi
- (+) Konfigurasi dapat diubah penuh tanpa kode, riwayat versi tak berubah, bentrok penyuntingan terdeteksi, dan teks Agent Spec mentah tidak mungkin terbit.
- (+) Penempatan atomik dan teruji (serentak, status percakapan tak tersentuh); channel operasional terlindung.
- (−) `config` JSON longgar di DB: validasi bentuk sepenuhnya di kode (zod `strict`); perubahan skema berikutnya = `agent-v2` + pembaca versi lama.
- (−) Pemeriksaan D-10 atas teks hanya heuristik.
- **Belum dibuat:** pemakaian agent oleh AI/pipeline (Minggu 3); adapter provider dan pemilihan model per agent (butir 7); penerapan gaya/eskalasi/pesan pengantar; notifikasi tim; simulator; riwayat perbandingan antarversi (hanya daftar versi).
- **ASUMSI baru:** 11 alasan eskalasi di atas; nilai gaya bawaan 2/15/1; agent.view diperlukan untuk melihat daftar (penempat saja hanya melihat channel-nya); sisi kartu memakai izin terbit; penghapusan hanya untuk agent yang belum pernah dipakai; channel operasional ditolak (usulan konservatif dari AGENTS.md §3.1).
- **Alternatif ditolak:** mengonversi otomatis teks Agent Spec ke form (menebak; J8-04/J8-11); menyimpan `current_version_id` (ADR-0010); menghapus agent beserta riwayat versinya (melanggar versi terbit tak berubah).
