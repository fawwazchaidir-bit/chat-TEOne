/**
 * Tiga pipeline default (D-11) beserta alasan gagal dan kategori keluhan (D-23).
 * ASUMSI (D-11, D-23: keputusan masih TERBUKA): ini adalah USULAN DEFAULT dari `docs/decisions.md`, bukan keputusan final. Seluruhnya dapat diubah/diarsipkan oleh
 * pengguna berizin `pipeline.manage`. Daftar alasan gagal di bawah adalah contoh awal pembangun (bukan bagian dari D-11) dan wajib ditinjau pemilik.
 * Dibuat hanya atas tindakan eksplisit (tombol "Buat tiga pipeline default"); tidak ada data yang dibuat diam-diam oleh migrasi.
 */
export type DefaultPipeline = {
  name: string; kind: "umum" | "komplain";
  statuses: { name: string; category: "terbuka" | "menang" | "gagal" }[];
  failReasons: string[]; complaintCategories: string[];
};

export const DEFAULT_PIPELINES: DefaultPipeline[] = [
  {
    name: "Admisi", kind: "umum",
    statuses: [{ name: "Lead Baru", category: "terbuka" }, { name: "Tertarik", category: "terbuka" }, { name: "Penawaran Dikirim", category: "terbuka" }, { name: "Menunggu Bayar", category: "terbuka" }, { name: "Closing", category: "menang" }, { name: "Gagal", category: "gagal" }],
    failReasons: ["Harga tidak sesuai", "Memilih penyedia lain", "Tidak merespons", "Jadwal tidak cocok", "Lead nyasar", "Lainnya"], complaintCategories: [],
  },
  {
    name: "Kemitraan", kind: "umum",
    statuses: [{ name: "Lead", category: "terbuka" }, { name: "Kebutuhan Digali", category: "terbuka" }, { name: "Proposal", category: "terbuka" }, { name: "Negosiasi", category: "terbuka" }, { name: "Deal", category: "menang" }, { name: "Gagal", category: "gagal" }],
    failReasons: ["Anggaran tidak sesuai", "Belum ada kebutuhan saat ini", "Memilih penyedia lain", "Tidak merespons", "Lainnya"], complaintCategories: [],
  },
  {
    name: "Komplain Hotline", kind: "komplain",
    statuses: [{ name: "Baru", category: "terbuka" }, { name: "Diproses", category: "terbuka" }, { name: "Menunggu Peserta", category: "terbuka" }, { name: "Selesai", category: "menang" }, { name: "Ditutup tanpa penyelesaian", category: "gagal" }],
    failReasons: ["Peserta tidak merespons", "Di luar kewenangan", "Duplikat", "Lainnya"], complaintCategories: ["Teknis kelas", "Materi", "Sertifikat", "Pembayaran", "Trainer", "Lainnya"],
  },
];
