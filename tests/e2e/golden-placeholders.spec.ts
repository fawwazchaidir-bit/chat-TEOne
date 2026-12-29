import { test } from "@playwright/test";

/**
 * Golden E2E yang BELUM dapat dijalankan (GATE-CHECKLIST bagian B): placeholder bertanda BELUM TERSEDIA. Versi SIMULASI/mock G2 ada di g2.spec.ts; G3, G5 (aktivasi), dan G8 ada di g3.spec.ts; G4 dan G5 (bagian jawaban AI) di golden-g4-ai.spec.ts (G4I-11; SIMULASI: Meta mock + provider AI tiruan); G6 di g6.spec.ts; G7 di tahap6-g7-followup.spec.ts (Tahap 6 PR C; SIMULASI: Meta mock + jam simulasi); versi NYATA menunggu akses Meta + nomor uji + staging + model AI sungguhan (G7 nyata: juga uji keselamatan D-50 butir 2 + keputusan pemilik untuk menyalakan flag follow_up).
 * Placeholder ini BUKAN test regresi dan tidak boleh dihitung sebagai bukti. Setiap tahap yang memiliki
 * skenarionya WAJIB mengganti `test.fixme` di sini dengan test sungguhan (tag @tahap-N) pada tahap tersebut.
 */
const PLACEHOLDERS = [
  { id: "G2 (NYATA — Meta asli, nomor uji, staging HTTPS)", stage: 2, title: "Pesan masuk peserta uji tercatat di channel yang benar; webhook yang sama dikirim ulang tidak menggandakan pesan; coexistence: echo dari HP dikenali" },
  { id: "G3 (NYATA — Meta asli, nomor uji, staging HTTPS)", stage: 3, title: "Admin membalas dari inbox lewat nomor uji; status pesan sesuai bukti provider nyata; AI Off pada chat itu (versi SIMULASI/mock kini nyata di g3.spec.ts)" },
  { id: "G4 (NYATA — Meta asli, nomor uji, model AI sungguhan, staging HTTPS)", stage: 4, title: "AI menjawab dari Kartu Program; peserta minta manusia → eskalasi ke tim yang benar; AI Off (versi SIMULASI/mock — Meta mock + provider AI tiruan lewat adapter OpenRouter asli — kini ada sebagai uji SIMULASI di golden-g4-ai.spec.ts, G4I-11, termasuk gerbang nama+kota D-48 dan kasus negatif harga salah; versi dengan Meta asli dan model sungguhan belum dapat diuji)" },
  { id: "G5 (bagian jawaban AI NYATA — model sungguhan)", stage: 4, title: "Admin mengaktifkan AI kembali; pesan lama tidak dijawab; pesan baru dijawab OLEH AI SUNGGUHAN (bagian aktivasi versi SIMULASI nyata di g3.spec.ts; bagian jawaban AI versi SIMULASI/provider tiruan ada di golden-g4-ai.spec.ts, G4I-11; jawaban oleh model sungguhan belum dapat diuji)" },
  { id: "G6 (NYATA — Meta asli, nomor uji, staging HTTPS)", stage: 5, title: "Peserta uji mengirim pesan yang cocok aturan → label pada chat yang benar → data pipeline dari chat → status & PIC diubah → chat dibuka dari pipeline → semua tercatat di audit (versi SIMULASI/mock kini nyata di g6.spec.ts; versi dengan Meta asli belum dapat diuji)" },
  { id: "G7 (NYATA — Meta asli, nomor uji, staging HTTPS)", stage: 6, title: "FU-1 terjadwal; peserta membalas → jadwal lama dibatalkan; AI Off → tidak ada follow-up terkirim (versi SIMULASI/mock — Meta mock + jam simulasi lewat runner follow-up asli — kini ada sebagai uji SIMULASI di tahap6-g7-followup.spec.ts, PR C Tahap 6; versi dengan Meta asli belum dapat diuji: dijalankan pemilik/operator di staging HTTPS dengan nomor uji, hanya SETELAH uji keselamatan D-50 butir (2) selesai dan keputusan pemilik tertulis untuk menyalakan flag follow_up)" },
  { id: "G8 (NYATA — pengiriman otomatis nyata)", stage: 3, title: "Kill switch global menghentikan pengiriman otomatis NYATA dalam < 1 menit dan tidak menyala sendiri (versi SIMULASI/mock kini nyata di g3.spec.ts)" },
];
for (const g of PLACEHOLDERS) {
  test.fixme(`${g.id} — ${g.title} [BELUM TERSEDIA — Tahap ${g.stage}]`, async () => {
    /* sengaja kosong sampai Tahap ${g.stage} */
  });
}
