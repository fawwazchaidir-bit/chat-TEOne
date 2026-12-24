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
