/**
 * Fixture G4I-03/G4I-04: teks balasan AI NYATA dari uji staging 8 Des 2026 (`docs/reports/bukti/gate-4-u1-u9-2026-12-08`, `gate-4-u17-2026-12-08`, `gate-4-u19prod-u20-u23-2026-12-08`),
 * dipakai untuk membuktikan bahwa penjaga baru TIDAK menahan berlebihan. Hanya BAGIAN TULISAN MODEL; baris "Link pendaftaran:" dan "Alamat kantor:" disisipkan KODE dan tidak
 * termasuk teks model. Nama pelanggan pada bukti sintetis ("Andi", "Bekasi"); tidak ada data pelanggan nyata. Baris jadwal pada tes adalah REKONSTRUKSI dari angka, tanggal, dan tautan
 * yang tercantum di berkas bukti (bukan salinan data staging).
 */
export type Balasan = { id: string; sumber: string; baris: "KPK17" | "KPW17" | "PHACCP_JKT19" | null; teks: string };

export const BALASAN_NYATA_8_DES: Balasan[] = [
  { id: "U1-KPK17", sumber: "u1-u9-bukti.md 06:24:02", baris: "KPK17", teks: "Bapak/Ibu, KPK batch 17 berlangsung 16–17 Desember 2026 secara online; investasi Rp1.999.000. Boleh saya tahu nama Bapak/Ibu dan kota asal?" },
  { id: "U17-a-gerbang", sumber: "u17-bukti.md 12:51:31", baris: null, teks: "Saya Chelsea dari Trilogika Edutama. Boleh tahu nama dan kota asal Bapak/Ibu?" },
  { id: "U17-a2", sumber: "u17-bukti.md 12:55:31", baris: "KPK17", teks: "Investasi KPK batch 17 adalah Rp1.999.000. Saat ini, Andi menjabat Ketua Pengurus, anggota pengurus, pengelola, atau sedang bersiap menjadi pengurus?" },
  { id: "U19PROD", sumber: "u19prod-bukti.md 14:48:01", baris: "KPK17", teks: "KPK batch 17 berlangsung 16–17 Desember 2026 secara online melalui Zoom. Siapa nama dan kota asal Bapak/Ibu, serta apakah menjabat, mengelola, atau sedang bersiap di koperasi?" },
  { id: "U20-1", sumber: "u20-bukti.md 14:58:03", baris: "KPK17", teks: "Andi, KPK batch 17 berlangsung 16–17 Desember 2026 secara online via Zoom; investasinya Rp1.999.000. Saat ini Andi menjabat Ketua Pengurus, anggota pengurus, pengelola, atau sedang bersiap menjadi pengurus?" },
  { id: "U20-2-KPW17", sumber: "u20-bukti.md 15:00:07", baris: "KPW17", teks: "KPW batch 17 berlangsung 16–17 Desember 2026 secara online; investasinya Rp2.500.000. Boleh kami tahu nama dan kota asal Bapak/Ibu?" },
  { id: "U1-PHACCP", sumber: "u1-u9-bukti.md 11:00:03", baris: "PHACCP_JKT19", teks: "PHACCP batch JKT19 berlangsung 17–18 Desember 2026 di Jakarta; investasi Rp4.500.000 dan DP Rp2.500.000. Boleh tahu nama, kota asal, bidang kerja, serta dapur atau usaha pangan tempat Bapak/Ibu bekerja?" },
  { id: "U23-alamat", sumber: "u23-bukti.md 15:09:04", baris: null, teks: "Bapak/Ibu, informasi alamat kantor akan kami sertakan. Boleh tahu nama dan kota asal Bapak/Ibu?" },
  { id: "U1-9-pesanA", sumber: "u1-u9-bukti.md 11:40:14", baris: null, teks: "Baik, Bapak/Ibu. Boleh kami tahu nama Bapak/Ibu?" },
  { id: "U1-9-jadwal", sumber: "u1-u9-bukti.md 11:42:18", baris: "KPK17", teks: "Bapak/Ibu, KPK batch 17 dijadwalkan 16–17 Desember 2026 secara online via Zoom. Siapa nama dan kota asal Bapak/Ibu?" },
  { id: "U1-9-pesanB", sumber: "u1-u9-bukti.md 11:50:15", baris: "KPK17", teks: "Bapak/Ibu, KPK batch 17 berlangsung 16–17 Desember 2026 secara online melalui Zoom. Boleh kami tahu nama dan kota asal Bapak/Ibu?" },
  { id: "U6-b2b-1", sumber: "u1-u9-bukti.md 11:16:03", baris: null, teks: "Baik, Bapak/Ibu. Dari organisasi atau instansi mana?" },
  { id: "U6-b2b-2", sumber: "u1-u9-bukti.md 11:21:06", baris: null, teks: "Terima kasih, Bapak/Ibu. Pelatihan apa yang dibutuhkan, serta boleh tahu nama dan kota Bapak/Ibu?" },
  { id: "U6-b2b-3", sumber: "u1-u9-bukti.md 11:22:08", baris: null, teks: "Kapan rencana pelatihannya, dan boleh tahu nama serta kota asal Bapak/Ibu?" },
];

/**
 * Baris jadwal REKONSTRUKSI untuk menguji penjaga (bukan salinan data staging). Dari BUKTI 8 Des: tanggal diklat, harga, DP, tautan resmi KPK/KPW, kota "Online"/"Jakarta", dan tutup pendaftaran KPK17 (13 Des 2026 23:59 WIB).
 * ASUMSI UJI (tidak tercatat di bukti): tutup pendaftaran KPW17 (13 Des) dan PHACCP_JKT19 (14 Des), metode "Tatap muka" PHACCP, dan `registrationUrl` PHACCP = null (baris asli memuat tautan, tetapi tidak ada balasan fixture yang menyebutnya).
 * Tidak satu pun balasan fixture menyebut tutup pendaftaran, metode PHACCP, atau tautan PHACCP, sehingga asumsi itu tidak memengaruhi hasil tes.
 */
export const BARIS_8_DES = {
  KPK17: { priceText: "Rp1.999.000", dpText: null, registrationUrl: "https://trilogikaedutama.id/program/diklat-dan-sertifikasi-bnsp-ketua-pengurus-koperasi", trainingDates: "16-17 Des 2026", cutoffAt: new Date("2026-12-13T16:59:00Z"), kota: "Online", method: "Online (Zoom)" },
  KPW17: { priceText: "Rp2.500.000", dpText: null, registrationUrl: "https://trilogikaedutama.id/program/diklat-dan-sertifikasi-bnsp-ketua-pengawas-koperasi", trainingDates: "16-17 Des 2026", cutoffAt: new Date("2026-12-13T16:59:00Z"), kota: "Online", method: "Online (Zoom)" },
  PHACCP_JKT19: { priceText: "Rp4.500.000", dpText: "Rp2.500.000", registrationUrl: null, trainingDates: "17-18 Des 2026", cutoffAt: new Date("2026-12-14T16:59:00Z"), kota: "Jakarta", method: "Tatap muka" },
} as const;

/** Alamat kantor resmi dari konfigurasi agent (bukti u23-bukti.md) — disisipkan KODE, bukan tulisan model. */
export const ALAMAT_KANTOR_8_DES = "Grha Trilogika, Jl. Ontoseno 47 Jambon 01/21, Trihanggo, Gamping, Sleman, DI Yogyakarta";
