# ADR-0027 — Tahap 4: pembatas pemakaian simulator AI dan izin simulator global (tindak lanjut audit PR #39)

- **Status:** Berlaku di `main` (kode sudah di-merge); sudah tercakup audit independen Gate 4 (sesi terpisah, 24 Des 2026, rekomendasi **TAHAN**); pemilik mencatat Gate 4 **LANJUT TERBATAS** (24 Des 2026; D-50, D-52) — **belum diterima penuh** · **tanpa migrasi** · tidak mengubah kontrak inti (AGENTS.md §6); mengubah **registri izin** (butuh ADR — dokumen ini). Diperbarui 25 Des 2026 (G4I-22); sebelumnya: Diusulkan · menunggu audit independen.
- **Catatan status (25 Des 2026; G4I-22):** bukti = **terbukti simulasi** (PostgreSQL nyata); perilaku nyata **belum terbukti**: tidak ada bukti nyata atas pembatas simulator maupun batas biaya bulanan di repository (U14 dan U15 tanpa bukti di repository; `docs/reports/tahap-4.md` §5, CCP 4.6 dan 4.7). Temuan G4I yang menyentuh ADR ini: **tidak ada**. Temuan A-2 dan A-3 di bawah berasal dari audit PR #39 (audit lain, bukan audit Gate 4). Isi ADR ini **tidak diubah**.
- **Menjawab:** temuan **A-2** (kuota simulator) dan **A-3** (izin simulator per channel) pada `docs/gates/audit-pr39-2026-12-03.md` (commit `2a186e3`, branch `claude/sweet-turing-mp58sp`)
- **Mengubah sebagian:** ADR-0026 butir 6 ("izin dievaluasi pada cakupan semua channel") dan "Jujur & terbatas" butir 3 (lihat koreksi di bawah)

## A-2 — Pembatas pemakaian simulator

### Masalah
Anggaran AI dihitung **gabungan** (D-09/D-29). Simulator memanggil model sungguhan (1–2 panggilan per klik). Tanpa pembatas, satu pengguna dapat memicu **batas biaya**; catatan batas yang terbuka (`ai_budget_trips`) **menyalakan kill switch fitur `ai_reply` dan menghentikan jawaban AI ke pelanggan** sampai Super Admin membukanya. Hanya penjaga biaya bulanan yang membatasi (S13-E).

### Keputusan
Dua lapis pembatas, diperiksa **sebelum model apa pun dipanggil** (sebelum agent dimuat), di modul `ai-agents/simulator-quota.ts` (hanya membaca):
1. **Jatah per pengguna per hari.** Jumlah panggilan model `ai_runs` dengan `purpose='simulasi'`, `created_by` = pengguna, lingkungan ini, sejak awal hari **zona waktu bisnis** (`org_settings.timezone`). Bawaan **40** (`AI_SIMULATOR_DAILY_RUNS_PER_USER`, 1–500; ASUMSI ≈ 20–40 simulasi/orang/hari). Habis ⇒ **429 `SIMULATOR_QUOTA`** (`kind: "harian"`, `Retry-After` sampai awal hari berikutnya).
2. **Plafon bulanan gabungan simulator** sebagai bagian dari anggaran: pemakaian `purpose='simulasi'` bulan ini (biaya diketahui + perkiraan konservatif `AI_UNKNOWN_RUN_COST_USD` untuk panggilan yang biayanya belum diketahui — fungsi `evaluateBudget` yang sama dengan penjaga bersama) tidak boleh melewati `AI_SIMULATOR_BUDGET_SHARE` × `AI_MONTHLY_BUDGET_USD`. Bawaan **0,25** (>0, ≤1; ASUMSI). Terlampaui ⇒ 429 (`kind: "plafon_bulanan"`). Ini yang menjamin **simulator tidak pernah memakai lebih dari seperempat anggaran bulanan berapa pun jumlah penggunanya**.

Pendukung: `readSpend(ex, env, purpose?)` mendapat filter `purpose` **opsional**; reservasi penjaga biaya bersama dan `tripBudget` **tidak** memakainya (tetap menghitung semua tujuan). `decideReply` menerima `createdBy` opsional (diisi hanya oleh simulator; pipeline nyata tidak) → `ai_runs.created_by`. Hasil simulasi dan `GET /api/v1/ai-simulator` memuat sisa jatah; UI `/simulator` menampilkannya, menjelaskan alasan penolakan, dan menonaktifkan tombol saat habis. Penolakan tidak menulis apa pun (0 baris `ai_runs`, 0 audit).

Konfigurasi lewat env (bukan kode), sama pola dengan `AI_MONTHLY_BUDGET_USD`; nilai 0 atau di atas batas ditolak saat memuat konfigurasi (tidak ada "tanpa batas" tak sengaja).

### Batas jujur
- **Tidak atomik.** Pemeriksaan membaca `ai_runs` lalu model dipanggil; dua permintaan bersamaan dari orang yang sama dapat sama-sama lolos. Kelebihan sesaat dibatasi jumlah permintaan yang berjalan bersamaan (tiap simulasi ≤ 2 panggilan). **Penjaga biaya bersama tetap batas keras yang atomik.** Tidak dipilih kunci per pengguna yang menahan koneksi selama panggilan model.
- **Plafon bukan jaminan anggaran bersama tak pernah habis.** Plafon menjamin simulator ≤ 25% anggaran. Bila lalu lintas pelanggan sendiri telah memakai sisanya, satu panggilan simulator (masih di bawah plafonnya) dapat menjadi panggilan yang **bertemu** batas bersama; penjaga bersama kemudian bertindak seperti biasa (catatan batas + kill switch `ai_reply`), karena anggaran memang habis. Diuji dan didokumentasikan; tidak ada pra-pemeriksaan tambahan terhadap anggaran bersama.
- Provider `mock` tidak berbiaya ⇒ tidak mengisi plafon bulanan, tetapi tetap dihitung pada jatah harian.
- Jatah per pengguna, bukan per peran; Super Admin **tidak** dikecualikan (biayanya sama).
- Nilai bawaan (40/hari, 25%) adalah **ASUMSI** sampai ada data pemakaian nyata (butir 15).
- **Tindakan operasional yang tetap disarankan** (audit): berikan `ai.simulator` hanya kepada 1–2 orang sampai pemakaian nyata diamati.

## A-3 — Izin `ai.simulator` global

### Masalah
`ai.simulator` tercatat `channelScoped: true`, tetapi simulator membaca agent/kartu/knowledge **global**; `can("ai.simulator")` tanpa channel mensyaratkan cakupan **semua** channel. Izin yang diberikan per channel tampak aktif di UI peran tetapi selalu 403.

### Keputusan
- `ai.simulator` menjadi **global** (`channelScoped: false`). Pemberian per channel kini ditolak **saat disimpan** (`400 SCOPE_NOT_SUPPORTED`, aturan `validateGrants` yang sudah ada) dan UI peran menampilkan "Global (tidak per channel)". Yang diterima server = yang benar-benar berfungsi.
- Penegakan di layanan tidak berubah (`can("ai.simulator")`, penolakan spesifik pengguna mengalahkan peran).
- **Baris lama** (bila ada peran/pengguna yang sempat diberi `ai.simulator` per channel): tidak pernah memberi akses (default menolak) dan tetap tidak memberi akses (gagal-tertutup). Tidak ada migrasi data — mengubahnya menjadi "semua channel" akan **memperluas** akses. Risiko lain ditutup di editor: `GrantEditor` dahulu memaksa izin global menjadi "semua channel" saat menyimpan; baris lama kini ditampilkan sebagai **tidak diberikan** (sesuai akses nyata) sehingga menyimpan ulang tidak memperluasnya (`initialGrantState`/`isUsableGrant`, diuji). Penolakan lama tetap tampil dan dibaca sebagai penolakan global (lebih ketat, aman).
- Registri izin tetap hanya bertambah (kunci sama; hanya cakupan yang dipersempit untuk izin yang baru tersedia pada PR yang sama dan belum ada di `main`).

### Di luar lingkup (catatan)
Izin Tahap 4 lain (`agent.view`, `agent.publish`, `programcard.manage`, dll.) memakai pola "bercakupan channel secara mekanis, operasi global butuh semua channel" (ADR-0010) sehingga memiliki **kelemahan yang sama** (diberikan per channel tetapi operasi globalnya menolak). Tidak diubah di sini; dicatat untuk keputusan pemilik/auditor.

## Koreksi ADR-0026
Butir 3 "Jujur & terbatas" menyebut satu-satunya tulisan tambahan adalah `ai_budget_trips`. **Tidak lengkap:** `tripBudget` (penjaga bersama) juga menyalakan kill switch fitur `ai_reply` dan mengeskalasi percakapan AI Aktif yang jendelanya terbuka. Itu mekanisme penjaga yang sudah ada dan berlaku untuk semua pemanggil, tetapi justru itulah dampak yang dicegah pembatas di atas. Tes diperbarui menegaskan efek ini secara eksplisit.

## Konsekuensi
- Env baru `AI_SIMULATOR_DAILY_RUNS_PER_USER`, `AI_SIMULATOR_BUDGET_SHARE` (opsional; bawaan aman). `.env.example` diperbarui.
- Satu perubahan perilaku API: `POST /api/v1/ai-simulator` dapat mengembalikan 429; `GET` dan hasil POST memuat `quota`.
- Tes lama yang menguji penjaga biaya bersama lewat simulator disesuaikan: anggaran dihabiskan oleh lalu lintas pelanggan (purpose `jawab`), karena plafon simulator kini diperiksa lebih dulu. Tes struktur izin: `ai.simulator` kini ditegaskan **global** (bukan melemahkan: sebelumnya menegaskan `true`).
