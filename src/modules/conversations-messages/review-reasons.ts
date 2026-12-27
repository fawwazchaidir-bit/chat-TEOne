/**
 * Alasan percakapan ditandai "perlu ditinjau" (`conversations.review_flag`). Nilai disimpan sebagai teks; tidak ada CHECK di database
 * (kolom tahap 3), sehingga daftar ini adalah satu-satunya definisi. Tanda hanya dihapus oleh manusia (tombol tinjauan) atau saat AI diambil alih/diaktifkan kembali.
 */
export const REVIEW_REASON = {
  /** Waktu pesan tidak dapat dibuktikan saat AI Aktif (kontrak inti #4; Tahap 3 §9). */
  urutanTidakPasti: "urutan_tidak_pasti",
  /** D-26: waktu terbukti, tetapi pesan sudah berumur lebih dari 10 menit (`AUTOMATION_MAX_AGE_MS`) — terlambat tiba (ingest) ATAU tertahan di sistem (outbox/job/titik komit; ADR-0029). Satu kode, dua sebab: pembedaan sebab belum dibuat. */
  pesanTerlambat: "pesan_terlambat",
  /** G4I-01 (ADR-0038): jawaban AI digantikan pesan yang masuk berulang kali (≥ `MAX_SUPERSEDED_BEFORE_REVIEW`) sehingga pelanggan belum mendapat jawaban; admin perlu melihat percakapan. */
  pesanBeruntunBerulang: "pesan_beruntun_berulang",
  /** G4I-07 (ADR-0041): job jawaban AI dibatalkan oleh kill switch (sebelum model, di titik komit, atau tepat sebelum kirim) sehingga pelanggan belum dijawab. Pesan tidak diproses otomatis setelah kill switch dilepas. */
  tidakTerjawabKillSwitch: "tidak_terjawab_kill_switch",
  /** G4I-07: pengiriman jawaban AI ditolak/gagal PASTI (Meta menolak, parameter, jendela, dsb.) atau job gagal karena galat internal; pelanggan belum dijawab. Tidak ada retry otomatis. */
  kirimGagal: "kirim_gagal",
  /** G4I-07: hasil pengiriman jawaban AI TIDAK PASTI (timeout/jaringan/5xx/respons tanpa ID): pesan mungkin sudah terkirim atau belum; rekonsiliasi memutuskan, bukan pengiriman ulang. */
  kirimBelumPasti: "kirim_belum_pasti",
  /**
   * D-56 (G4R-03 butir b; ADR-0041 Tambahan 26 Des 2026): job jawaban AI dibatalkan karena konfigurasi AI berubah saat pesan pelanggan menunggu (flag `ai_answers` dimatikan, versi agent
   * terbit berganti, agent dinonaktifkan, atau penempatan agent diganti). Pelanggan belum dijawab; tidak ada balasan dan tidak ada pengiriman ulang.
   */
  tidakTerjawabKonfigurasiBerubah: "tidak_terjawab_konfigurasi_berubah",
  /** D-56 (G4R-03 butir a): Meta sempat MENERIMA jawaban AI (ada ID pesan), lalu webhook status `failed` datang. Pelanggan belum (pasti) menerima jawaban; tidak ada pengiriman ulang. */
  kirimGagalSesudahDiterima: "kirim_gagal_sesudah_diterima",
  /** D-56 (G4R-03 butir a): pesan pengantar eskalasi otomatis diterima Meta, lalu webhook status `failed` datang. Percakapan sudah dieskalasi (AI Off); pelanggan belum menerima pengantar. */
  pengantarGagalSesudahDiterima: "pengantar_gagal_sesudah_diterima",
  /**
   * Tahap 6 (ADR-0046 §6; B1): pengiriman follow-up otomatis (FU-1/FU-2) ditolak/gagal PASTI (Meta menolak, batas kecepatan, galat internal sebelum pesan tercatat) atau Meta sempat menerima lalu webhook
   * status `failed` datang. Pelanggan tidak menerima follow-up itu; TIDAK ada pengiriman ulang dan langkah berikutnya pada periode diam yang sama tidak dikirim. Mengikuti pola `kirimGagal`.
   */
  followUpGagal: "follow_up_gagal",
  /** Tahap 6 (ADR-0046 §6; B1): hasil pengiriman follow-up TIDAK PASTI (timeout/jaringan/5xx/respons tanpa ID): mungkin sudah terkirim, mungkin belum. Tidak ada pengiriman ulang. Mengikuti pola `kirimBelumPasti`. */
  followUpBelumPasti: "follow_up_belum_pasti",
} as const;
export type ReviewReason = (typeof REVIEW_REASON)[keyof typeof REVIEW_REASON];
