# Data J0-08 dari pemilik — diterima 29 Nov 2026

Sumber: pemilik proyek, lewat sesi audit. Isi berkas disalin **apa adanya**; satu-satunya perubahan adalah `agent_spec.docx` yang dikonversi ke `agent-spec.md` (teks utuh, tanpa penyuntingan). Tidak ada data pelanggan maupun nomor telepon. Pemeriksaan oleh skrip (gaya kalimat, `[ISI]`, nomor telepon), bukan oleh mata.

| Berkas | Isi | Versi |
|---|---|---|
| `agent-spec.md` | Persona Chelsea, prioritas aturan, guardrail, Job 1 (perorangan), Job 2 (B2B), format ringkasan eskalasi | — |
| `informasi-bisnis.md` | Profil, alamat, website, Instagram, kebijakan kontak, jawaban loker | — |
| `kartu-B2B.md` | Job 2: LEAD_INHOUSE / LEAD_KEMITRAAN, prioritas P1–P3, pemicu eskalasi | 2.0 (29 Nov 2026) |
| `kartu-HACCP.md` | HACCP dapur (SESUAI PERMINTAAN, TANPA HARGA) | 2.0 (29 Nov 2026) |
| `kartu-DPW.md` | Ahli Muda Perencana Destinasi Pariwisata (TERJADWAL, GERBANG SYARAT) | 2.0 (29 Nov 2026) |

## Belum diterima
- **Kartu Jadwal Aktif**: pemilik menyatakan sedang diperbarui. Tanpa ini, AI tidak boleh menyebut harga, jadwal, atau link apa pun.
- Kartu program untuk kode CHEF, TOTL3–TOTL6, KOP, KPK, KPW, SE, HR, PHACCP (disebut di Agent Spec).

## Temuan pemeriksaan
| ID | Prioritas | Temuan | Tindakan |
|---|---|---|---|
| J8-01 | **Tinggi** (butuh keputusan) | 6 kalimat eskalasi menjanjikan **"maksimal 2 jam kerja"** (Agent Spec: 4 `<when>` + baris SLA; kartu B2B: kalimat baku + §7). Ini bertentangan dengan **D-15 opsi A** (tanpa janji waktu, diputuskan 28 Nov) | Pemilik memilih: tetap D-15 A (kalimat di kartu diganti) **atau** ubah D-15 ke opsi B memakai "maksimal 2 jam kerja" + jam operasional Senin–Minggu 08.00–21.30 WIB |
| J8-02 | Sedang (butuh keputusan) | Pesan eskalasi **berbeda per pemicu** (keluhan, waitlist, minta manusia, B2B, HACCP), sedangkan D-15 menetapkan satu teks | Usulan: teks pengantar per alasan eskalasi, diatur di aplikasi; semuanya mengikuti hasil J8-01 |
| J8-03 | Sedang (butuh keputusan) | Agent Spec Job 1: "1x follow-up 24 jam" bila pelanggan diam. Follow-up = **Tahap 6**, di luar cakupan go-live. Lagi pula setelah 24 jam jendela layanan Meta sudah tertutup, jadi hanya template yang disetujui yang boleh dikirim | Usulan go-live: **tanpa follow-up**. Pelanggan diam 24 jam → status `TIDAK_ADA_RESPON` / eskalasi P3 internal **tanpa mengirim pesan** (aturan B2B §2 sudah begini) |
| J8-04 | Teknis (developer) | `/escalate` adalah perintah teks. Di TE One eskalasi adalah **tindakan aplikasi**: model mengembalikan keputusan terstruktur, aplikasi yang mengeskalasi, lalu pesan pengantar dikirim hanya setelah eskalasi tercatat berhasil (D-15). Risiko "kalimat tanpa /escalate = lead hilang" hilang dengan sendirinya | Masuk perintah developer |
| J8-05 | Teknis (developer) | Kolom Kartu Jadwal Aktif yang dirujuk kartu lebih banyak dari skema D-25: Tanggal diklat, Tanggal uji kompetensi, Lokasi uji, Metode, Durasi & jam diklat, Investasi, DP, Kuota, Link pendaftaran, Flyer, Status (**Buka / Tutup / Penuh / Belum ada jadwal**), Cut-off | Tabel `program_batches` (G4-A01) wajib memuat semua kolom ini; status efektif tetap dihitung kode |
| J8-06 | Teknis (developer) | Program tanpa jadwal (HACCP) dan kode mirip (HACCP vs PHACCP) | Penjaga keluaran C01/C02 wajib mencocokkan harga/link dengan baris **kode program yang sedang dibahas**, bukan sembarang baris Buka; HACCP tidak boleh pernah mengirim harga/link |
| J8-07 | Teknis (developer) | Aturan harga GERBANG SYARAT (DPW) bergantung pada penilaian model (pelanggan memenuhi syarat atau tidak), jadi tidak dapat dipaksa penuh oleh kode | Ditegakkan di instruksi + diukur di set uji; kode tetap menjamin harga hanya berasal dari baris Buka |
| J8-08 | Info | Tag, prioritas, segmen, dan status akhir dipakai untuk laporan (Tahap 5) | Go-live: disimpan sebagai kolom ringkasan eskalasi, belum sebagai label |
| — | Lulus | Gaya kalimat balasan bot: 0 pelanggaran (maks. 2 kalimat, 15 kata, 1 pertanyaan). Tidak ada nomor telepon. `[ISI]` hanya muncul sebagai aturan, bukan sebagai data | — |
