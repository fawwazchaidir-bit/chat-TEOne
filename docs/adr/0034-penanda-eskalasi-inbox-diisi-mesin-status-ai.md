# ADR-0034 — Penanda dan filter "Eskalasi" inbox diisi oleh mesin status AI (U17-09)

- **Status:** Diterima oleh pemilik untuk butir penanda (8 Des 2026); menunggu audit (perbaikan temuan U17-09, uji nyata Gate 4)
- **Pemicu:** uji nyata U17 (8 Des 2026): percakapan yang dieskalasi AI tidak muncul di inbox filter "Eskalasi"; angka eskalasi di navigasi 0 padahal ada 8 eskalasi AI. Menyentuh kriteria U4 ("tampil di inbox filter Eskalasi").
- **Mengubah kontrak yang dibekukan (§6 AGENTS.md):** tidak mengubah perilaku kontrak #4 (status AI berversi, atomik, teraudit). Yang ditambah: UPDATE atomik yang sama pada `setAiState` juga mengisi penanda tampilan `conversations.escalated_at`. ADR ini dibuat karena fungsi tersebut adalah bagian kontrak #4.

## 1. Penyebab
Filter, penanda per item, dan angka navigasi "Eskalasi" membaca `conversations.escalated_at` (`src/modules/inbox/list.ts`). Kolom itu hanya diisi tombol eskalasi manual (`src/modules/inbox/actions.ts`). Tiga jalur eskalasi lain hanya memindahkan AI ke Off dengan alasan `eskalasi` tanpa mengisi kolom: pipeline jawab AI (`escalateFromJob`, termasuk eskalasi yang gagal dirutekan), batas balasan AI per jam (D-29, `jobs.ts`), dan batas biaya AI (`budget-trip.ts`). Tes lama menyiapkan `escalated_at` dengan SQL langsung, sehingga celah ini tidak terlihat.

## 2. Keputusan
1. `setAiState`, saat berpindah ke Off dengan alasan `eskalasi`, mengisi `escalated_at` dalam UPDATE yang sama (waktu eskalasi **pertama** dipertahankan; tidak pernah dikosongkan di sini). Semua jalur eskalasi lewat fungsi ini, jadi jalur baru otomatis tercakup.
2. Eskalasi manual saat AI sudah Off (status tidak berubah) tetap mengisi kolom lewat `aiAction` (perilaku lama dipertahankan).
3. Migrasi data 0017 mengisi ulang percakapan yang sudah dieskalasi sebelum perbaikan dari jejak `conversation_ai_events` (Off + alasan `eskalasi`, waktu pertama). Hanya DML, hanya baris kosong, idempoten.
4. **Tidak** menandai: catatan `tidak_ada_respon` (D-31; P3, AI tetap Aktif, tanpa pesan) dan Off dengan alasan lain (ambil alih, manual, kill switch, balasan dari HP).

## 3. Batas yang diketahui
- **Keputusan pemilik (8 Des 2026):** penanda **tidak perlu hilang otomatis**; dibiarkan seperti sekarang. Percakapan yang sudah ditangani dan AI-nya diaktifkan kembali tetap muncul di filter Eskalasi (sama seperti eskalasi manual sebelumnya).
- Batas biaya (`tripBudget`) mengeskalasi **semua** percakapan aktif dalam jendela layanan sekaligus, sehingga filter Eskalasi dapat berisi banyak percakapan setelah kejadian itu.
