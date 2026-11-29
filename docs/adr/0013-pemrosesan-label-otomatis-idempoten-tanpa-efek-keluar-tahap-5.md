# ADR-0013 — Tahap 5: pemrosesan label otomatis (idempoten, tanpa backfill, tanpa efek keluar)

- **Status:** Diusulkan · menunggu persetujuan pemilik
- **Tahap:** 5 · **tidak mengubah** kontrak inti #1–#7; **mematuhi** #3 (event history/echo tidak memicu otomatisasi), #4 (status AI), #6 (periksa ulang sebelum bertindak), #7 (kill switch tidak relevan: pemrosesan label tidak mengirim apa pun)
- **Asumsi dipakai:** D-17 (label otomatis saat AI Off — default **mati**, ASUMSI)

## Konteks
Label otomatis menilai teks pesan pelanggan. Risiko: (a) memproses pesan yang bukan pesan pelanggan baru (history, echo, pesan keluar), (b) memproses ganda (event outbox minimal-sekali, webhook ganda), (c) menghidupkan kembali label yang sudah dihapus admin, (d) memberi label pada chat/channel yang salah, (e) **menjalar** menjadi pengiriman pesan, penyalaan AI, atau follow-up.

## Keputusan

### 1. Titik masuk
Subscriber `onCustomerMessage` (outbox durable, ADR-0008) — event yang sama dengan otomatisasi Tahap 3. Event hanya dipancarkan untuk pesan pelanggan **langsung** yang waktunya terbukti dan baru (`automationEligible`); history/echo/pesan keluar **tidak pernah** dipancarkan (kontrak inti #3). Handler **memeriksa ulang barisnya** (arah `masuk`, sumber `pelanggan`, bukan history) — pertahanan berlapis; event palsu untuk pesan lain tidak menghasilkan apa pun.
Flag `labels_pipelines` mati ⇒ handler **tidak mencatat apa pun** (tidak ada backfill saat fitur dinyalakan belakangan).

### 2. Idempotensi
`label_auto_runs` dengan `UNIQUE(message_id)`: baris dibuat dengan `ON CONFLICT DO NOTHING`; event/webhook ganda tidak memproses ulang. Hasil dan penulisan label berada dalam **satu transaksi** (`processRun`); galat ⇒ rollback lalu status `gagal` dicatat terpisah (dapat diproses ulang). Hasil yang tertahan `menunggu` (proses mati setelah dicatat) dipulihkan oleh pemeliharaan worker (`runPendingLabelRuns`, > 2 menit).

### 3. Evaluasi (di dalam transaksi, percakapan dikunci `FOR UPDATE`)
Percakapan dikunci sehingga **serial** dengan penambahan/penghapusan label manual. Per aturan **aktif** untuk channel itu (atau semua channel), dibaca **ulang saat itu** (aturan yang sudah dinonaktifkan/diubah tidak diterapkan dari job lama):
1. `m.received_at ≥ rule.activated_at` — **hanya pesan setelah aktivasi** (tanpa backfill); aktivasi ulang memajukan `activated_at`.
2. Agent: bila aturan menyebut agent, agent yang **saat itu** menempati channel harus sama (periksa ulang); channel aturan harus = channel percakapan.
3. AI Off: bila chat AI Off dan `run_when_ai_off` mati ⇒ dilewati ("Dilewati (AI Off)"). Kedua kondisi diuji.
4. Label tujuan diarsipkan ⇒ `perlu_ditinjau`, label **tidak** diterapkan.
5. Kecocokan kata/frasa **literal** (huruf besar/kecil dan spasi dinormalisasi; tidak memahami penyangkalan — UI dan API menyebutnya).
6. Label sudah `aktif` pada chat ⇒ `sudah_ada` (tanpa baris/riwayat/audit baru). Label `dihapus` dan `removed_at ≥ m.received_at` ⇒ **tidak dipasang kembali** (`dihapus_admin`). Pesan yang diterima **setelah** penghapusan tetap dievaluasi dan dapat memasangnya lagi.
Waktu penghapusan memakai `clock_timestamp()` (waktu nyata pernyataan), bukan `now()` (awal transaksi), agar urutan terhadap `received_at` tidak keliru saat menunggu kunci.
Status ringkas per pesan: `diterapkan` (≥ 1 dipasang atau sudah ada) · `perlu_ditinjau` · `dilewati_ai_off` · `tidak_cocok` (termasuk `dihapus_admin`) · `gagal` · `menunggu`.

### 4. Tidak ada efek keluar (kontrak yang dijaga struktur)
Modul `labels` tidak mengimpor jalur kirim/AI/outbox/automation/kill switch dan tidak menulis tabel pesan, job, peristiwa AI, maupun kolom AI percakapan; satu-satunya efek tambahan pada percakapan adalah **penanda waktu tampilan** `change_at` (trigger memakai fungsi Tahap 3) agar chip label ter-refresh di inbox. Dijaga tes statis dan tes perilaku (snapshot pesan keluar/job/status AI/peristiwa AI sebelum–sesudah, termasuk saat AI Off dan simulasi AI menyala).

### 5. Pemrosesan ulang dan hasil
`labelrule.manage` pada channel hasil: memproses ulang hasil apa pun; tetap tunduk pada semua pengaman di atas (tanpa backfill; tidak memasang kembali yang dihapus admin; tidak mengirim). Daftar hasil menampilkan aturan+versi per hasil **tanpa isi pesan**; tautan chat hanya bila pengguna boleh melihat chat itu. Audit: setiap pemasangan otomatis mencatat ID dan versi aturan, ID hasil, dan ID pesan (bukan isinya).

## Konsekuensi
Pemrosesan label bersifat aman diulang, aman terhadap event ganda dan balapan dengan admin, dan tidak dapat berkembang menjadi pengiriman. Biaya: satu kunci percakapan singkat per pesan pelanggan baru yang berpotensi cocok. **Belum dibuat:** kondisi berbasis AI (model hanya boleh memilih label yang diizinkan, hasil divalidasi server, ambigu ⇒ `perlu_ditinjau`) — kerangka status sudah menyiapkannya.
