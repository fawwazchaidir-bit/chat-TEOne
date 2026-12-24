/**
 * @tahap-4 U7-01 (ADR-0037): penanda keluhan deterministik. Murni (tanpa DB/jaringan). Seluruh kalimat = KARANGAN sintetis (tanpa data pelanggan nyata).
 * Positif: pesan yang menyatakan sesuatu yang SEHARUSNYA sudah diterima/berjalan tetapi belum/gagal, atau kecewa/komplain.
 * Negatif: pertanyaan pendaftaran, pertanyaan informasi, dan topik materi pelatihan ("penanganan komplain pelanggan") — tidak boleh menjadi keluhan.
 */
import { describe, expect, it } from "vitest";
import { COMPLAINT_MARKER_IDS, COMPLAINT_OVERRIDABLE, detectComplaintMarkers, reconcileEscalationReason } from "@/modules/automation/complaint-signals";

const POSITIF: Array<[string, string]> = [
  ["Link kelas belum saya terima", "belum_terima"],
  ["Halo, link kelasnya belum saya terima ya", "belum_terima"],
  ["Saya belum menerima materi pelatihan", "belum_terima"],
  ["kok belum masuk ke grup ya padahal sudah lama", "belum_terima"],
  ["Sampai sekarang belum dapat link zoom", "belum_terima"],
  ["Saya tidak bisa masuk ke kelas online", "tidak_bisa_akses"],
  ["Link zoomnya tidak bisa dibuka dari tadi", "tidak_bisa_akses"],
  ["Akses materi tidak berfungsi", "tidak_bisa_akses"],
  ["Sertifikat saya belum dikirim", "objek_belum"],
  ["Materi belum sampai ke email saya", "objek_belum"],
  ["Konfirmasi pembayaran belum masuk", "objek_belum"],
  ["Saya kecewa dengan pelatihan kemarin", "kecewa"],
  ["Pelayanan ini sungguh mengecewakan", "kecewa"],
  ["Saya mau komplain soal jadwal", "komplain"],
  ["Saya ada keluhan tentang kelas minggu lalu", "komplain"],
  ["Saya ingin menyampaikan keluhan", "komplain"],
  ["Kok belum ada kabar dari kemarin?", "kok_belum"],
  ["kok gak ada link-nya", "kok_belum"],
  ["Sudah bayar tapi belum dapat link kelas", "sudah_bayar_tapi"],
  ["Saya sudah transfer tapi akses tidak bisa dipakai", "sudah_bayar_tapi"],
  ["Sudah daftar tapi belum ada konfirmasi sama sekali", "sudah_bayar_tapi"],
  ["Jadwal kelas berubah tanpa info ke peserta", "jadwal_berubah_tanpa_info"],
  ["Chat saya tidak dibalas dari kemarin", "tidak_dibalas"],
  ["Responnya lambat sekali", "tidak_dibalas"],
  ["Pelayanannya buruk", "layanan_buruk"],
];

const NEGATIF = [
  "Saya belum daftar, caranya bagaimana?",
  "Link pendaftarannya mana?",
  "Bagaimana cara mendaftar kelas KPK-CONTOH?",
  "Tolong bantu isi formulir pendaftaran",
  "Link pendaftaran tidak bisa dibuka, formulirnya macet",
  "Kok belum dibuka pendaftarannya?",
  "Kapan jadwal berikutnya?",
  "Berapa harga pelatihan ini?",
  "Apakah ada sertifikat setelah pelatihan?",
  "Sertifikatnya berlaku berapa lama?",
  "Materi dikirim kapan ya?",
  "Apakah materi bisa diunduh setelah kelas selesai?",
  "Ada materi penanganan komplain pelanggan?",
  "Pelatihan ini membahas cara menangani komplain pelanggan",
  "Bagaimana menghadapi pelanggan yang mengeluh?",
  "Kami tidak ada keluhan, hanya ingin bertanya jadwal",
  "Saya tidak kecewa, cuma mau pindah batch",
  "Sudah bayar DP tapi belum lunas, kapan batas pelunasan?",
  "Sudah daftar tapi mau tanya jadwal kelasnya",
  "Saya belum mendapat informasi jadwal batch berikutnya",
  "Belum ada rencana ikut kelas, hanya cari tahu dulu",
  "Terima kasih, pelayanannya ramah sekali",
  "Boleh minta kontak admin?",
  "Halo kak",
];

describe("@tahap-4 U7-01: penanda keluhan — positif (≥ 10 kalimat sintetis)", () => {
  it(`${POSITIF.length} kalimat keluhan terdeteksi dengan penanda yang diharapkan`, () => {
    expect(POSITIF.length).toBeGreaterThanOrEqual(10);
    for (const [kalimat, id] of POSITIF) expect(detectComplaintMarkers([kalimat]), kalimat).toContain(id);
  });
  it("setiap ID penanda yang dikenal dipakai oleh minimal satu kalimat positif", () => {
    const dipakai = new Set(POSITIF.map(([, id]) => id));
    for (const id of COMPLAINT_MARKER_IDS) expect(dipakai.has(id), id).toBe(true);
  });
  it("beberapa penanda pada satu pesan → semua dilaporkan, unik, urutan tetap", () => {
    const m = detectComplaintMarkers(["Saya kecewa. Sudah bayar tapi belum dapat link kelas, kok belum ada kabar?"]);
    expect(m).toEqual(["belum_terima", "kecewa", "kok_belum", "sudah_bayar_tapi"].filter((x) => m.includes(x as never)));
    expect(new Set(m).size).toBe(m.length);
    expect(m.length).toBeGreaterThanOrEqual(3);
  });
  it("tahan huruf besar, tanda baca, spasi ganda, dan pesan beruntun (D-43)", () => {
    expect(detectComplaintMarkers(["LINK  KELAS   BELUM   SAYA   TERIMA!!!"])).toContain("belum_terima");
    expect(detectComplaintMarkers(["Halo kak", "selamat siang", "link kelas belum saya terima"])).toContain("belum_terima");
  });
});

describe("@tahap-4 U7-01: penanda keluhan — negatif (≥ 10 kalimat sintetis; tidak boleh menjadi keluhan)", () => {
  it(`${NEGATIF.length} kalimat bukan keluhan → tanpa penanda`, () => {
    expect(NEGATIF.length).toBeGreaterThanOrEqual(10);
    for (const kalimat of NEGATIF) expect(detectComplaintMarkers([kalimat]), kalimat).toEqual([]);
  });
  it("kasus tes negatif dokumen susulan: 'Saya belum daftar, caranya bagaimana?' dan 'Link pendaftarannya mana?'", () => {
    expect(detectComplaintMarkers(["Saya belum daftar, caranya bagaimana?"])).toEqual([]);
    expect(detectComplaintMarkers(["Link pendaftarannya mana?"])).toEqual([]);
  });
  it("tanpa pesan / pesan kosong / pesan sangat panjang → tanpa penanda dan tanpa galat (waktu linear)", () => {
    expect(detectComplaintMarkers([])).toEqual([]);
    expect(detectComplaintMarkers(["", "   "])).toEqual([]);
    const t0 = Date.now();
    expect(detectComplaintMarkers(["belum ".repeat(5000), "tidak ".repeat(5000) + "x", "a ".repeat(20000)])).toBeDefined();
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});

describe("@tahap-4 U7-01: reconcileEscalationReason — hanya menaikkan alasan lemah menjadi keluhan", () => {
  const KELUHAN = ["Link kelas belum saya terima"];
  it("alasan lemah (bantuan_pendaftaran, default, di_luar_knowledge, tidak_dikenal) + penanda ⇒ keluhan, alasan model tercatat", () => {
    for (const r of ["bantuan_pendaftaran", "default", "di_luar_knowledge", "tidak_dikenal"] as const) {
      expect(reconcileEscalationReason(r, KELUHAN), r).toMatchObject({ reason: "keluhan", overridden: true, modelReason: r, markers: ["belum_terima"] });
    }
  });
  it("alasan prioritas TIDAK pernah ditimpa walau ada penanda keluhan", () => {
    for (const r of ["minta_manusia", "tanya_identitas", "lead_b2b", "komersial", "waitlist", "haccp_akhir", "batas_balasan_ai", "keluhan"] as const) {
      expect(reconcileEscalationReason(r, KELUHAN), r).toMatchObject({ reason: r, overridden: false });
    }
    expect(COMPLAINT_OVERRIDABLE.size).toBe(4);
  });
  it("tanpa penanda ⇒ alasan model tidak berubah (tes negatif)", () => {
    for (const t of ["Saya belum daftar, caranya bagaimana?", "Link pendaftarannya mana?"]) {
      expect(reconcileEscalationReason("bantuan_pendaftaran", [t]), t).toMatchObject({ reason: "bantuan_pendaftaran", overridden: false, markers: [] });
    }
  });
  it("keluhan pada pesan LAMA (bukan pesan yang sedang dijawab) tidak ikut: hanya teks yang diberikan pemanggil yang diperiksa", () => {
    expect(reconcileEscalationReason("bantuan_pendaftaran", ["Boleh minta link pendaftarannya?"]).overridden).toBe(false);
  });
});

describe("@tahap-4 U7-01: prompt (definisi tegas alasan) dan struktur penegakan oleh KODE", () => {
  it("instruksi sistem memuat definisi keluhan vs bantuan_pendaftaran, contoh positif/negatif sintetis, dan klasifikasi berdasarkan pesan yang sedang dijawab (GA-02)", async () => {
    const { buildSystemPrompt } = await import("@/modules/automation/ai-context");
    const { defaultConfig } = await import("@/modules/ai-agents");
    const rt = { agentId: "a", versionId: "v", config: defaultConfig(), cards: [], knowledge: [] } as never;
    const sys = buildSystemPrompt(rt, [], []);
    for (const must of [
      "PESAN PELANGGAN YANG SEDANG DIJAWAB", "JANGAN membawa topik pesan lama",
      '"keluhan" = pelanggan menyatakan sesuatu yang SEHARUSNYA sudah ia terima atau sudah berjalan tetapi belum atau gagal',
      '"bantuan_pendaftaran" = pelanggan INGIN mendaftar atau menyelesaikan proses daftar',
      '"Link kelas belum saya terima"', '"Saya belum daftar, caranya bagaimana?"', '"Link pendaftarannya mana?"', "Bila satu pesan memuat keduanya, pilih keluhan",
    ]) expect(sys, must).toContain(must);
    expect(sys).toContain("Arti alasan eskalasi:"); // daftar alasan lama tetap ada
  });
  it("struktur: ai-decide memanggil reconcileEscalationReason atas pesan yang SEDANG dijawab (pendingCustomerTexts) hanya pada keputusan eskalasi, sebelum hold; alasan asli dicatat; complaint-signals murni (tanpa DB/jaringan/env)", async () => {
    const { readFileSync } = await import("node:fs");
    const decide = readFileSync("src/modules/automation/ai-decide.ts", "utf8");
    expect(decide).toMatch(/reconcileEscalationReason\(decision\.alasan, pendingCustomerTexts\(ctx\.turns\)\)/);
    const iRec = decide.indexOf("reconcileEscalationReason(decision.alasan");
    expect(iRec).toBeGreaterThan(decide.indexOf('decision.kind === "eskalasi"'));
    expect(iRec).toBeLessThan(decide.indexOf("// ── Gerbang nama+kota"));
    expect(decide).toContain("alasanModel:");
    expect(decide).toContain("penandaKeluhan:");
    const sig = readFileSync("src/modules/automation/complaint-signals.ts", "utf8");
    const imports = [...sig.matchAll(/^import .*$/gm)].map((m) => m[0]);
    expect(imports).toEqual(['import type { EscalationReason } from "@/modules/ai-agents";']);
    expect(sig).not.toMatch(/getDb|getEnv|fetch\(|process\.env/);
  });
});

// ── Hasil review adversarial (24 Des 2026): positif palsu yang direproduksi verifikator dan varian ejaan/negatif palsu yang wajar ditangani pola sederhana. Kalimat = karangan sintetis. ──
const NEGATIF_REVIEW = [
  // pertanyaan/permintaan pendaftaran (B-FP-01, B-01, B-02)
  "Belum dapat link pendaftaran, boleh minta?", "Saya belum terima formulir pendaftaran, bisa dikirim?", "Belum dapat link daftar kak", "Link pendaftaran belum saya terima", "Link pendaftarannya belum saya terima",
  "Saya belum dapat tautan untuk mendaftar", "Belum dapat link formulir, boleh minta?", "Link webinar belum saya terima karena belum daftar", "Materi webinar belum saya terima, saya baru mau daftar",
  // topik pelatihan (B-FP-02)
  "Saya ingin pelatihan penanganan keluhan", "Mau pelatihan penanganan keluhan, ada tidak?", "Ada modul keluhan?", "Ada materi keluhan di pelatihannya?", "Silabusnya ada bahasan komplain atau tidak?",
  "Apakah materi pelatihan membahas cara merespons komplain di media sosial?", "Pelatihan service excellence dan komplain", "Saya mau tanya pelatihan manajemen komplain", "Pelatihan melayani tamu yang komplain apakah ada?",
  // pihak ketiga / calon klien B2B (B-FP-03, B-04)
  "Restoran kami banyak komplain soal kebersihan, mau ikut HACCP", "Kami sering dapat komplain dari pelanggan soal makanan, mau training HACCP", "Kami kena protes dari pelanggan soal kebersihan dapur, butuh pelatihan",
  "Pelanggan kami sering kecewa dengan layanan kami, kami mau ikut pelatihan", "Tamu sering kecewa dengan pelayanan kami, perlu pelatihan", "Pelayanan hotel kami kurang baik, ingin training",
  "Staf kami sering mengeluh capek, ada pelatihan manajemen stres?", "Karyawan mengeluh soal beban kerja, ada pelatihan?", "Hotel kami ada komplain dari tamu, butuh training housekeeping",
  // kendala jadwal pribadi, bukan kegagalan akses (B-FP-04)
  "Tim saya tidak bisa join hari kerja, adakah kelas Sabtu?", "Tidak bisa join hari Senin, adakah kelas weekend?", "gak bisa join hari sabtu, ada hari lain kak?", "Saya tidak bisa masuk di tanggal 10, bisa tanggal 12?",
  "Kalau tidak bisa join live, bisa nonton rekaman?", "Batch ini penuh, tidak bisa join. Ada batch lain?", "Tidak bisa join kelas kalau belum bayar ya?", "Kalau terlambat, tidak bisa masuk zoom ya?",
  // "tidak ada" sebagai kata biasa (B-FP-05)
  "Sertifikat tidak ada biaya tambahan kan?", "Materi tidak ada tugas ya?", "Sertifikat tidak ada ujian ya?", "Apakah materi tidak ada prasyarat?",
  // pengandaian/prosedur (B-FP-06) dan benda yang bukan milik TE One (B-FP-07)
  "Kalau belum menerima link, bisa minta kirim ulang?", "Apa yang harus dilakukan jika belum menerima sertifikat?", "Belum masuk gaji, nanti saya daftar ya", "Saya belum terima gaji, nanti daftar bulan depan",
  "Saya belum menerima jadwal kelasnya, kapan mulai?", "Saya belum terima brosur, boleh dikirim?",
  // "kok/kenapa belum" untuk pertanyaan informasi (B-FP-08)
  "Kok belum ada jadwal batch Juni ya? Kapan diumumkan?", "Kok belum ada informasi harga di brosur?", "Kok tidak ada potongan harga untuk kelompok?",
  // pindah batch / tidak bisa hadir (B-FP-09), permintaan maaf pelanggan (B-FP-10)
  "Sudah daftar tapi nggak bisa hadir, bisa diganti?", "Sudah bayar tapi tidak bisa hadir, apakah bisa dialihkan?", "Maaf, lama merespon karena lagi rapat", "Maaf saya lama membalas",
  // negasi informal dan pengalaman dengan lembaga lain (B-FP-11, B-FP-12, B-09)
  "gk kecewa", "gx kecewa", "tdk kecewa", "Tidak ada yang kecewa kok", "tidak ada peserta yang kecewa", "belum pernah kecewa", "Tidak akan kecewa kan kalau ikut?", "Pelatihan ini tidak akan mengecewakan", "jangan kecewa ya kak",
  "Saya pernah kecewa dengan pelatihan di lembaga lain, apa bedanya di sini?",
  // pertanyaan kebijakan jadwal (B-FP-14)
  "Apakah jadwal bisa berubah tanpa pemberitahuan?", "Kalau jadwal diubah tanpa pemberitahuan bagaimana?", "Jadwal di website berubah tanpa info",
];
const POSITIF_VARIAN: Array<[string, string]> = [
  ["link kelas blm saya terima", "belum_terima"], ["materi blm dikirim", "objek_belum"], ["udah transfer tp belum ada konfirmasi", "sudah_bayar_tapi"], ["link belum dikirim", "objek_belum"],
  ["sy belum dpt link kelas", "belum_terima"], ["gabisa masuk zoom", "tidak_bisa_akses"], ["chat saya ga dibales", "tidak_dibalas"], ["saya kecewaaa", "kecewa"], ["kok blm ada link ya", "kok_belum"],
  ["belum ada link kelas", "objek_belum"], ["saya tidak menerima materi", "belum_terima"], ["chat sy dicuekin", "tidak_dibalas"], ["saya tidak puas sama layanan", "kecewa"],
  ["k\u200decewa banget", "kecewa"], ["Kenapa belum ada balasan sama sekali dari admin?", "kok_belum"], ["bukti pembayaran saya belum dikonfirmasi", "objek_belum"],
  ["Bukti pembayaran sudah saya kirim tapi belum ada konfirmasi", "sudah_bayar_tapi"], ["Materi pelatihan kemarin belum saya terima sampai sekarang", "belum_terima"], ["saya sudah bayar lunas tapi tidak masuk grup", "sudah_bayar_tapi"],
  ["Sertifikat saya belum terbit padahal sudah selesai", "objek_belum"], ["jadwalnya diganti tanpa pemberitahuan sama sekali", "jadwal_berubah_tanpa_info"],
  // keluhan sungguhan yang menyebut kata "daftar" tidak boleh tersembunyi (B-01, B-FN-02)
  ["Saya sudah daftar dan bayar, tapi link kelas tidak bisa dibuka", "tidak_bisa_akses"], ["Halo kak, saya sudah daftar kemarin tapi belum dapat link kelas", "belum_terima"],
  ["Link zoom https://us06web.zoom.us/j/8123456789 tidak bisa dibuka", "tidak_bisa_akses"],
];

describe("@tahap-4 U7-01 (hasil review): positif palsu yang direproduksi verifikator tidak lagi terdeteksi", () => {
  it(`${NEGATIF_REVIEW.length} kalimat bukan keluhan → tanpa penanda`, () => {
    expect(NEGATIF_REVIEW.length).toBeGreaterThanOrEqual(60);
    for (const kalimat of NEGATIF_REVIEW) expect(detectComplaintMarkers([kalimat]), kalimat).toEqual([]);
  });
  it("tetap berlaku untuk pesan beruntun dan huruf besar", () => {
    expect(detectComplaintMarkers(["Halo", "KALAU BELUM MENERIMA LINK, BISA MINTA KIRIM ULANG?"])).toEqual([]);
    expect(detectComplaintMarkers(["Halo", "LINK KELAS BELUM SAYA TERIMA!!!"])).toContain("belum_terima");
  });
});

describe("@tahap-4 U7-01 (hasil review): ejaan informal, huruf berulang, karakter tak terlihat, URL — negatif palsu yang wajar ditangani", () => {
  it(`${POSITIF_VARIAN.length} kalimat keluhan varian terdeteksi`, () => {
    for (const [kalimat, id] of POSITIF_VARIAN) expect(detectComplaintMarkers([kalimat]), kalimat).toContain(id);
  });
  it("normalisasi: tanda kombinasi, karakter lebar nol, huruf berulang, URL dan angka tidak memutus klausa", async () => {
    const { prepComplaintText } = await import("@/modules/automation/complaint-signals");
    expect(prepComplaintText("KE\u200dCEWAAAA")).toBe("kecewa");
    expect(prepComplaintText("kece\u0301wa")).toBe("kecewa");
    expect(prepComplaintText("Link https://zoom.us/j/8123456789 tidak bisa")).toBe("link url tidak bisa");
    expect(prepComplaintText("Sertifikat no. 123 belum dikirim")).toBe("sertifikat no 123 belum dikirim");
    expect(prepComplaintText("blm sdh tp".padEnd(2000, "x")).length).toBeLessThanOrEqual(1500 + 20);
  });
  it("waktu linear pada input adversarial (≤ 1500 karakter per pesan, banyak pesan)", () => {
    const adv = ["belum ".repeat(300), "tidak ".repeat(300) + "x", "a ".repeat(750), "link ".repeat(300), "kok ".repeat(370), "sudah bayar tapi ".repeat(90), "kecewa".repeat(250), "pelanggan ".repeat(150) + "komplain", "x".repeat(1500), "\u200b".repeat(1500)];
    const t0 = Date.now();
    for (const a of adv) detectComplaintMarkers([a, a, a]);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
