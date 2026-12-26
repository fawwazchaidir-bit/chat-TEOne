/**
 * @tahap-4 G4I-03/04 — tes regresi dari TINJAUAN ADVERSARIAL PR 1b (multi-agen, tiap temuan diverifikasi ulang; ADR-0039 §8). Unit murni, tanpa DB/jaringan.
 * Setiap kelompok punya sisi POSITIF (harus tertahan) dan sisi NEGATIF (harus lolos): perbaikan tidak boleh menahan berlebihan.
 * Yang sengaja dikunci sebagai positif palsu yang dapat diterima (aman: eskalasi) ditulis eksplisit supaya perubahan tidak terjadi diam-diam.
 */
import { describe, expect, it } from "vitest";
import { escalationReasonFor } from "@/modules/automation/escalation-route";
import { buildScope, checkFacts, maskAllowed, type GuardRow, type GuardScope } from "@/modules/automation/output-guard";
import { validateAnswerText } from "@/modules/automation/ai-output";
import { defaultConfig } from "@/modules/ai-agents";
import { FREE_CLAIM_RE, checkDateClaims, checkPlaceClaims, containsLinkLike, containsRequirementClaim, dateFactsFrom, datesIn, moneyMentionsIn, refYearsFrom } from "@/modules/shared/fact-text";

const CFG = { ...defaultConfig(), batasGaya: { maksKalimat: 4, maksKataPerKalimat: 40, maksPertanyaan: 2 } };
const URL_A = "https://contoh.invalid/daftar-a";
const row = (o: Partial<GuardRow> = {}): GuardRow => ({ priceText: "Rp1.999.000", dpText: "Rp999.000", registrationUrl: URL_A, trainingDates: "16-17 Des 2026", cutoffAt: new Date("2026-12-13T16:59:00Z"), kota: "Bandung", method: "Online", ...o });
const scopeOf = (rows: GuardRow[] = [row()], valuesAllowed = true): GuardScope => ({ rows, valuesAllowed });
const ok = { ok: true } as const;

describe("@tahap-4 G4I-03 persyaratan: klaim tanpa predikat, bentuk daftar, dan parafrasa ikut tertahan (F1, F2, PR2-02, PR2-T01)", () => {
  const POSITIF = [
    "Persyaratannya ijazah SD dan SIM C.", "Syaratnya KTP saja.", "Persyaratan utamanya KTP dan ijazah SMA.", "Syarat peserta KTP, ijazah SMA, dan pas foto.", "Syarat pendaftarannya KTP dan ijazah SMA.", "Persyaratan program ini KTP, ijazah, dan pas foto.",
    "Persyaratannya hanya ijazah SD dan SIM C, apakah Bapak/Ibu sudah memilikinya?", "Syaratnya KTP dan ijazah SMA, sudah punya Pak?",
    "Persyaratan:\n- KTP\n- Ijazah SMA", "Syarat peserta:\n1. KTP\n2. Ijazah SMA", "Persyaratan:\nKTP dan ijazah SMA",
    "Bawa KTP dan ijazah ya.", "Silakan siapkan KTP, ijazah, dan pas foto.", "Dokumen yang dibutuhkan: KTP dan ijazah.", "Dokumen yang diperlukan KTP dan ijazah.", "Pesertanya cukup KTP saja.", "Bapak memerlukan KTP dan ijazah.",
    "Usia minimal 21 tahun.", "Pengalaman minimal 2 tahun di bidang koperasi.", "Minimal S1.", "Peserta minimal SMA.", "Tidak perlu pengalaman.", "Anda harus sudah punya pengalaman 2 tahun.", "Peserta diwajibkan memiliki KTP.", "KTP wajib dibawa.",
    "Pelatihan ini terbuka untuk umum.", "Wajib memiliki KTP dan ijazah.", "Ijazah minimal SMA.", "Lulusan SMA.", "Persyaratan yang harus dipenuhi adalah KTP.", "Syarat yang harus dipenuhi: KTP",
  ];
  const NEGATIF = [
    "Berikut persyaratan programnya.", "Berikut persyaratan yang perlu disiapkan:", "Berikut persyaratan yang harus dipenuhi.", "Berikut persyaratan yang diminta:", "Berikut syarat peserta yang diperlukan.", "Sebelum mendaftar, mohon cek persyaratan yang diminta di bawah ini.",
    "Baik, kami cek kesesuaiannya dengan persyaratan, Bapak/Ibu.", "Silakan siapkan persyaratannya ya.", "Persyaratan lengkap ada di baris berikut:", "Berikut persyaratan dasar program KPK.", "Persyaratannya sudah kami catat.",
    "Apakah Bapak/Ibu sudah memiliki KTP?", "Apakah sudah memiliki KTP, ijazah, atau SIM?", "Sudah punya KTP, Pak?", "Untuk daftar, apakah Bapak sudah punya KTP?", "Bapak/Ibu sudah memiliki ijazah SMA?",
    "Peserta tidak perlu membawa laptop.", "Sertifikat diterbitkan BNSP, perlu uji kompetensi.", "Baik, kami catat Bapak memiliki pengalaman 5 tahun.", "Peserta akan mendapat sertifikat BNSP.", "Pelatihan berlangsung 3 hari.", "Perlu kami cek jadwalnya dulu ya.",
  ];
  it("positif: klaim persyaratan tulisan model tertahan, apa pun bentuk predikatnya", () => { for (const t of POSITIF) expect(containsRequirementClaim(t), t).toBe(true); });
  it("negatif: kalimat pengantar tanpa isi, pertanyaan konfirmasi D-48, dan kalimat lain lolos", () => { for (const t of NEGATIF) expect(containsRequirementClaim(t), t).toBe(false); });
  it("pengantar aturan 2c ('Berikut persyaratan yang perlu disiapkan:') lolos penjaga sehingga isi dari kartu tetap dapat disisipkan KODE (F9)", () => {
    expect(checkFacts("Baik, Bapak/Ibu. Berikut persyaratan yang perlu disiapkan:", scopeOf())).toEqual(ok);
    expect(checkFacts("Baik, Bapak/Ibu. Berikut persyaratan yang perlu disiapkan: KTP dan ijazah SMA.", scopeOf())).toEqual({ ok: false, rule: "persyaratan_dari_model" });
  });
});

describe("@tahap-4 G4I-03 tanggal: daftar hari, tanpa spasi, tahun 2 digit, pasangan bulan-tahun, banyak batch (F3, F4, F7, F8)", () => {
  const src = dateFactsFrom(["16-17 Des 2026", "2026-12-13 23:59 WIB"]);
  it("daftar hari berkoma/dan: setiap hari diperiksa, bukan hanya yang terakhir", () => {
    expect(datesIn("14, 15, 16 dan 17 Desember 2026")).toEqual(expect.arrayContaining(["14|des", "15|des", "16|des", "17|des", "14|des|2026"]));
    expect(checkDateClaims("Pelatihan 14, 15, 16 dan 17 Desember 2026", src).ok).toBe(false);
    expect(checkDateClaims("Pelatihan tanggal 16, 28, 30", src).ok).toBe(false);
    expect(checkDateClaims("Pelatihan 16 dan 17 Desember 2026", src).ok).toBe(true);
    expect(checkDateClaims("Pelatihan tanggal 16, 17", src).ok).toBe(true);
  });
  it("bentuk tanpa spasi, singkatan bulan sesudah 'bulan/awal', dan tahun 2 digit terbaca", () => {
    expect(checkDateClaims("Pelatihan 28Des", src).ok).toBe(false);
    expect(checkDateClaims("Pelatihan 16Des", src).ok).toBe(true);
    expect(checkDateClaims("Pelatihan bulan Mar", src).ok).toBe(false);
    expect(checkDateClaims("Pelatihan 5/3/27", src).ok).toBe(false);
    expect(datesIn("Pelatihan 24/7 layanan")).toEqual([]); // "24/7" bukan tanggal
  });
  it("bulan dan tahun TIDAK dikawinkan silang: pasangan harus tertulis pada sumber", () => {
    const lintas = dateFactsFrom(["18-19 Jan 2027", "2026-12-30 17:00"]);
    expect(checkDateClaims("Pendaftaran ditutup Desember 2027", lintas).ok).toBe(false);
    expect(checkDateClaims("Pelatihan Januari 2026", lintas).ok).toBe(false);
    expect(checkDateClaims("Pelatihan Januari 2027", lintas).ok).toBe(true);
    expect(checkDateClaims("Ditutup Desember 2026", lintas).ok).toBe(true);
  });
  it("tahun acuan resmi dari teks Kartu Program sah untuk tahun TELANJANG saja (PR2-03, F10b); tidak untuk tanggal jadwal; baris kepala kartu tidak dihitung", () => {
    const kartu = "Versi 2.2 | Diperbarui 2 Des 2027 | Tinjau ulang 29 Mei 2028\nBerdasarkan SKKNI Nomor 333 Tahun 2020 dan KKNI Nomor 3 Tahun 2021.";
    expect(refYearsFrom([kartu]).sort()).toEqual(["2020", "2021"]);
    const f = dateFactsFrom(["16-17 Des 2026"], [kartu]);
    expect(checkDateClaims("Berdasarkan SKKNI Nomor 333 Tahun 2020.", f).ok).toBe(true);
    expect(checkDateClaims("Mulai 5 Maret 2020", f).ok).toBe(false);
    expect(checkDateClaims("Berlaku sejak 2019.", f).ok).toBe(false);
    expect(checkDateClaims("Diperbarui tahun 2027.", f).ok).toBe(false);
  });
  const A = row({ trainingDates: "5 Des 2026", cutoffAt: new Date("2026-12-03T16:59:00Z") });
  const B = row({ trainingDates: "19 Des 2026", cutoffAt: new Date("2026-12-16T16:59:00Z") });
  it("banyak baris (batch berbeda) bertarif sama: tiap KALIMAT harus cocok dengan SATU baris utuh (tanggal batch A tidak dipasangkan dengan tutup batch B)", () => {
    const sc = scopeOf([A, B]);
    expect(checkFacts("TOTL6 dimulai 5 Desember 2026, pendaftaran ditutup 16 Desember 2026.", sc)).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(checkFacts("TOTL6 dimulai 19 Desember 2026, pendaftaran ditutup 3 Desember 2026.", sc)).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(checkFacts("Batch pertama dimulai 5 Desember 2026, ditutup 3 Desember 2026. Batch kedua dimulai 19 Desember 2026, ditutup 16 Desember 2026.", sc)).toEqual(ok);
    // Batas jujur yang dikunci: dua batch dalam SATU kalimat ditahan (eskalasi); prompt meminta tiap batch ditulis dalam kalimat terpisah.
    expect(checkFacts("Batch pertama dimulai 5 Desember 2026 dan batch kedua dimulai 19 Desember 2026.", sc)).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
  });
  it("harga/tautan ambigu antarbaris: nilai harga TETAP diblokir, tetapi tanggal baris yang cocok tetap sumber sah (daftar jadwal tidak ikut tereskalasi)", () => {
    const C = row({ trainingDates: "19 Des 2026", priceText: "Rp2.999.000", cutoffAt: new Date("2026-12-16T16:59:00Z") });
    const sc = buildScope([A, C], true);
    expect(sc).toMatchObject({ valuesAllowed: false, ambiguous: true });
    expect(checkFacts("Batch pertama dimulai 5 Desember 2026. Batch kedua dimulai 19 Desember 2026.", sc)).toEqual(ok);
    expect(checkFacts("Batch kedua dimulai 20 Desember 2026.", sc)).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(maskAllowed("Investasi Rp1.999.000.", sc)).toEqual({ ok: false, rule: "nominal_tidak_sesuai" });
  });
  it("zona waktu tutup pendaftaran: 2026-12-13T18:00Z = 14 Des 01:00 WIB (bukan 13 Des)", () => {
    const sc = scopeOf([row({ cutoffAt: new Date("2026-12-13T18:00:00Z"), trainingDates: "20 Des 2026" })]);
    expect(checkFacts("Pendaftaran ditutup 14 Desember 2026.", sc)).toEqual(ok);
    expect(checkFacts("Pendaftaran ditutup 13 Desember 2026.", sc)).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
  });
  it("nama pelanggan yang kebetulan nama bulan (dari memori) tidak ditahan sebagai klaim tanggal (F10a); sejak D-55 jalurnya HANYA nama memori bersapaan, bukan teks pelanggan", () => {
    expect(checkFacts("Baik, Bu Mei, terima kasih.", scopeOf())).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    // ASERSI LAMA DIBALIK (D-55, ADR-0044 §7): dulu `customerTexts: ["Mei"]` membuat "Mei" sah sebagai bulan (teks pelanggan = sumber tanggal). Kini ketikan pelanggan bukan sumber tanggal;
    // nama pelanggan dikecualikan lewat `nama` (memori/tervalidasi) seperti R2-J04 di bawah.
    expect(checkFacts("Baik, Bu Mei, terima kasih.", scopeOf(), { customerOriginTexts: ["Mei"] })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(checkFacts("Baik, Bu Mei, terima kasih.", scopeOf(), { nama: "Mei" })).toEqual(ok);
  });
});

describe("@tahap-4 G4I-03 lokasi: daftar tempat, label tanpa 'di', kata administratif, nama program (F5, PR2-T03, F10c)", () => {
  const sah = ["Bandung", "Online (Zoom)"];
  const POSITIF = ["Pelatihan di Bandung dan Surabaya.", "Pelatihan di Bandung, Surabaya, dan Medan.", "Lokasi: Surabaya", "Lokasinya Surabaya", "Tempat: Surabaya", "Pelatihan dekat Stasiun Gambir", "Pelatihan di Hotel Contoh Surabaya.", "Pelatihan di Bandung atau Jakarta."];
  const NEGATIF = ["Pelatihan di Bandung dan via Zoom.", "Pelatihan di Bandung atau Online.", "Pelatihan di Kota Bandung.", "Batch ini berlangsung di Desember 2026.", "Tempat Uji Kompetensi (TUK) tersedia.", "Pelatihan di Bandung, Bapak/Ibu.", "Pelatihan hari Senin di Zoom."];
  it("positif: tempat karangan (termasuk kota kedua dalam daftar dan label tanpa 'di') ditahan", () => { for (const t of POSITIF) expect(checkPlaceClaims(t, sah).ok, t).toBe(false); });
  it("negatif: kota sah, platform, 'Kota X', nama bulan, dan sapaan lolos", () => { for (const t of NEGATIF) expect(checkPlaceClaims(t, sah).ok, t).toBe(true); });
  it("alamat kantor hanya untuk kalimat tentang kantor/alamat", () => {
    const kantor = "Jl. Ontoseno 47, Gamping, Sleman, Yogyakarta";
    expect(checkPlaceClaims("Pelatihan di Yogyakarta.", ["Jakarta"], [kantor]).ok).toBe(false);
    expect(checkPlaceClaims("Kantor kami di Yogyakarta.", ["Jakarta"], [kantor]).ok).toBe(true);
  });
  it("batas jujur yang dikunci: 'Kota Solo' cocok dengan baris berkota Solo; 'Jakarta Selatan' ≠ baris 'Jakarta' (positif palsu → eskalasi)", () => {
    expect(checkPlaceClaims("Pelatihan di Kota Solo.", ["Solo"]).ok).toBe(true);
    expect(checkPlaceClaims("Pelatihan di Jakarta Selatan.", ["Jakarta"]).ok).toBe(false);
  });
});

describe("@tahap-4 G4I-04 harga: pemisah ribuan, spasi, mata uang lain, satuan berspasi, kata bilangan singkat, dan acuan standar (R2, PR2-T04, F10d)", () => {
  const POSITIF = [
    "Biayanya sekitar 2,500,000 per peserta ya Bu.", "Biayanya 2 500 000 per peserta ya Bu.", "Biayanya 2'500'000 ya.", "Biayanya sekitar $150 ya.", "Biayanya 150 dolar ya.", "Biayanya USD 150 ya.",
    "Biayanya 2,5 M ya Bu.", "Biayanya 750 k ya Bu.", "Biayanya 750 K ya Bu.", "Biayanya dua jt ya Bu.", "Biayanya lima ratus rb ya Bu.", "Biayanya dua ratus lima puluh rb ya Bu.",
    "Sudah 1.200 alumni mengikuti pelatihan.", "Lebih dari 5000 peserta telah lulus.", "Kuota 1000 kursi.", "Batch 1700 dibuka.",
  ];
  const NEGATIF = ["Ini berbeda dari ISO 22000.", "Sesuai SNI 01-2332 dan SKKNI Nomor 333.", "Mengacu Permenkes 2 Tahun 2023.", "Batch B-1 diikuti 12 peserta selama 3 hari.", "Ada 12 500 peserta?", "Jarak 5 m dari kantor.", "Awalan 0811 dan kode 0012 bukan nominal."];
  it("positif: semua bentuk nominal non-Rp tertahan (termasuk angka non-uang ≥ 4 digit: positif palsu yang disengaja → eskalasi)", () => { for (const t of POSITIF) expect(moneyMentionsIn(t).length, t).toBeGreaterThan(0); });
  it("negatif: angka sesudah kata acuan standar/peraturan, angka kecil, dan awalan 0 tidak memicu penjaga", () => { for (const t of NEGATIF) expect(moneyMentionsIn(t), t).toEqual([]); });
  it("tanpa 'Rp' tetap lewat validateAnswerText sebagai nominal_dari_model; nomor telepon tetap data_pribadi", () => {
    expect(validateAnswerText("Biayanya dua jt ya Bu.", CFG)).toEqual({ ok: false, rule: "nominal_dari_model" });
    expect(validateAnswerText("Hubungi 0811 2222 3333.", CFG)).toEqual({ ok: false, rule: "data_pribadi" }); // guard-operational:allow-g3 — nomor karangan uji validasi
  });
});

describe("@tahap-4 G4I-04 klaim harga tanpa angka dan eskalasi (R1, PR2-T02, R5)", () => {
  const POSITIF = ["gratis", "gratiss", "Ada potongan 20% kalau daftar bertiga ya Pak.", "Ada potongan untuk pendaftar awal.", "Tersedia potongan khusus.", "Pelatihan ini tidak dipungut biaya ya Pak.", "Pendaftaran tidak ada biaya ya Pak.", "Pelatihan ini bebas bayar ya Pak.", "Tanpa bayar.", "Biayanya murah banget ya Pak.", "Ini paket paling murah ya Pak.", "no cost", "biaya nol", "harga istimewa"];
  const NEGATIF = ["Tidak perlu membawa laptop.", "Tanpa kendala.", "Tanpa antre.", "Potongan PPh 21 dibahas di kelas.", "Investasi Rp1.999.000.", "Silakan hubungi kami.", "Kami tidak mengenakan biaya parkir tambahan? Baik."];
  it("positif: klaim harga tanpa angka tertahan (tidak harus memuat kata 'harga')", () => { for (const t of POSITIF) expect(FREE_CLAIM_RE.test(t), t).toBe(true); });
  it("negatif: kalimat wajar yang memuat 'tanpa', 'tidak', 'potongan pajak' lolos", () => {
    for (const t of NEGATIF.slice(0, 6)) expect(FREE_CLAIM_RE.test(t), t).toBe(false);
  });
  it("diskon/promo/cashback/kuota terbatas (promo_atau_kuota) dan klaim_harga sama-sama dieskalasi ke tim KOMERSIAL; alasan lain tidak berubah", () => {
    expect(escalationReasonFor("validasi:klaim_harga")).toBe("komersial");
    expect(escalationReasonFor("validasi:promo_atau_kuota")).toBe("komersial");
    expect(escalationReasonFor("validasi:janji_komersial")).toBe("komersial");
    expect(escalationReasonFor("validasi:tanggal_tidak_sesuai")).toBe("default");
    expect(escalationReasonFor("persyaratan:kosong")).toBe("di_luar_knowledge");
  });
});

describe("@tahap-4 G4I-04 tautan: penyamaran, lebar penuh, dan kapital TLD umum (R3, R6)", () => {
  const POSITIF = [
    "Daftar lewat trilogika titik id ya Pak.", "Daftar lewat trilogika[dot]id ya Pak.", "Daftar lewat trilogika dot xyz ya Pak.", "Daftar di trilogika (dot) id.", "trilogika．id", "trilogika。com", "Trilogika.Id/daftar", "Contoh.Com/daftar", "Daftar lewat...trilogika.id/daftar",
    "forms.gle/abc123", "linktr.ee/contoh", "contoh.xyz/daftar", "contoh.com/daftar", "https://x.id", "www.contoh.id",
  ];
  const NEGATIF = ["Investasi Rp1.999.000.", "Gelar S.Psi ya.", "Baik.Silakan lanjut.", "KPK-17.B dibuka.", "Kelas B-1 mulai.", "Rata-rata 2.5 jam.", "Kirim bukti.pdf ya.", "Pukul 09.00 WIB.", "Dr. Andi hadir.", "Titik kumpul di lobi ya.", "Ujian 3 titik penilaian."];
  it("positif: tautan bentuk apa pun tertahan, termasuk yang disamarkan", () => { for (const t of POSITIF) expect(containsLinkLike(t), t).toBe(true); });
  it("negatif: harga, gelar, kode batch, desimal, ekstensi berkas, dan kata 'titik' biasa lolos", () => { for (const t of NEGATIF) expect(containsLinkLike(t), t).toBe(false); });
  it("positif palsu yang diterima dan DIKUNCI (akibat: eskalasi, bukan kebocoran): lanjutan huruf kecil tanpa spasi sesudah titik, singkatan, nama teknologi", () => {
    for (const t of ["Baik.terima kasih", "no.hp", "dr.andi", "Node.js dan ASP.NET"]) expect(containsLinkLike(t), t).toBe(true);
  });
});

// ───────────────────────── tinjauan PUTARAN 2 (ADR-0039 §8) ─────────────────────────
describe("@tahap-4 G4I-03 persyaratan, putaran 2: pengantar 'adalah sebagai berikut', klausa pemenuhan, permintaan data, kualifikasi lain, pernyataan di depan pertanyaan", () => {
  const POSITIF = [
    "Persyaratannya adalah sebagai berikut: KTP dan ijazah.", "Persyaratannya adalah KTP dan ijazah.",
    "Persyaratannya adalah KTP dan ijazah yang sudah dilegalisir, apakah Bapak punya?", "Persyaratannya hanya KTP yang belum kedaluwarsa, apakah sesuai?", "Hanya lulusan SMA yang bisa ikut, apakah Bapak lulusan SMA?",
    "Peserta wajib punya sertifikat dasar yang sudah berlaku, apakah Bapak punya?", "Ikut program ini hanya perlu ijazah SD dan SIM C yang sudah ada, apakah Bapak berminat?",
    "Peserta harus sehat jasmani.", "Pesertanya harus berusia di atas 21 tahun.", "Peserta harus sudah bekerja di bidang pangan.", "Peserta wajib sudah vaksin.", "Wajib membawa surat tugas.", "Syaratnya sudah bekerja.",
    "Dokumen yang wajib dibawa: KTP.", "Yang perlu disiapkan: KTP dan ijazah.", "Syaratnya sertifikat K3.", "Minimal 6 bulan pengalaman.", "Peserta minimal 2 tahun.",
  ];
  const NEGATIF = [
    "Berikut adalah persyaratan programnya, Bapak/Ibu.", "Persyaratan programnya adalah sebagai berikut, Bapak/Ibu.", "Persyaratannya adalah sebagai berikut:", "Berikut persyaratannya:",
    "Audit sekitar 6 minggu, setelah sistem diterapkan minimal 1 bulan.", "Sertifikat terbit jika seluruh persyaratan terpenuhi saat audit, Bapak/Ibu.",
    "Baik, kami cek dulu kesesuaian pengalaman Bapak/Ibu dengan persyaratan.", "Baik, kami cek kesesuaian pendidikan dan pengalaman Bapak/Ibu dengan syarat program ya.",
    "Kami perlu tahu pengalaman Bapak/Ibu dulu sebelum menyampaikan investasinya.", "Agar tepat, saya perlu tahu pengalaman mengajar Bapak/Ibu dulu.", "Kami butuh data pendidikan dan pengalaman Bapak/Ibu untuk rekomendasi jenjang.",
    "Sudah punya KTP, Pak?", "Apakah sudah memiliki KTP, ijazah, atau SIM?",
  ];
  it("positif: klaim yang sebelumnya lolos kini tertahan", () => { for (const t of POSITIF) expect(containsRequirementClaim(t), t).toBe(true); });
  it("negatif: kutipan JAWABAN CEPAT kartu HACCP, pengantar idiomatik, permintaan data, dan pertanyaan konfirmasi lolos", () => { for (const t of NEGATIF) expect(containsRequirementClaim(t), t).toBe(false); });
  it("batas jujur yang dikunci: 'Sertifikat ini tidak wajib' (jawaban FAQ 'Wajib?') ikut tertahan (positif palsu → eskalasi)", () => {
    expect(containsRequirementClaim("Sertifikat ini tidak wajib, Bapak/Ibu, tetapi menjadi nilai tambah.")).toBe(true);
  });
});

describe("@tahap-4 G4I-03 tempat dan tanggal, putaran 2: singkatan umum, label 'Kota', daftar bersambung, program/skema, istilah kartu, nama bersapaan, rentang tahun", () => {
  const sah = ["Bandung", "Online (Zoom)", "Solo"];
  const kartu = "Menerapkan K3 di Lembaga Pelatihan Kerja\nPengiriman Sertifikat ke Alamat Peserta";
  it("singkatan umum sesudah di/ke bukan tempat (naskah alur kartu pemilik tidak ditahan)", () => {
    for (const t of ["Saat ini Bapak/Ibu bekerja di bidang apa, sudah di HRD/SDM atau ingin beralih ke sana?", "Zoom bisa diikuti di HP maupun laptop, Bapak/Ibu.", "Materi bisa diakses di LMS setelah mendaftar.", "Apakah dapur Bapak/Ibu di SPPG, hotel, atau restoran?", "Bapak/Ibu bekerja di BUMN atau perusahaan swasta?"]) {
      expect(checkPlaceClaims(t, sah).ok, t).toBe(true);
    }
  });
  it("label 'Kota' dan daftar bersambung ('serta', 'maupun', 'juga', '/' tanpa spasi) ditahan", () => {
    for (const t of ["Kota: Surabaya.", "Kota pelaksanaan: Surabaya.", "Kotanya Surabaya.", "Pelatihan di Bandung/Jakarta.", "Pelatihan di Bandung serta Jakarta.", "di Bandung maupun Jakarta", "di Bandung dan juga Jakarta"]) {
      expect(checkPlaceClaims(t, sah).ok, t).toBe(false);
    }
  });
  it("istilah kartu berkata jamak yang tertulis persis di teks Kartu Program bukan tempat; kota satu kata tetap harus dari sumber", () => {
    expect(checkPlaceClaims("Level 3 memuat 9 unit, antara lain Menerapkan K3 di Lembaga Pelatihan Kerja.", sah).ok).toBe(false);
    expect(checkPlaceClaims("Level 3 memuat 9 unit, antara lain Menerapkan K3 di Lembaga Pelatihan Kerja.", sah, [], [kartu]).ok).toBe(true);
    expect(checkPlaceClaims("Sertifikat dikirim lewat Pengiriman Sertifikat ke Alamat Peserta.", sah, [], [kartu]).ok).toBe(true);
    expect(checkPlaceClaims("Pelatihan di Surabaya.", sah, [], ["Pelatihan di Surabaya dan Medan"]).ok).toBe(false);
  });
  it("nama program dan skema baris jadwal menjadi sumber sah tempat ('Demi Chef (Wilayah Jawa)'), tetapi wilayah lain tetap ditahan", () => {
    const chef = row({ program: "DIKLAT & SERTIFIKASI BNSP DEMI CHEF (WILAYAH JAWA)", skema: "Demi Chef", kota: "Solo", method: null });
    expect(checkFacts("Jadwal Demi Chef wilayah Jawa tersedia di Solo, Bapak/Ibu.", scopeOf([chef]))).toEqual(ok);
    expect(checkFacts("Jadwal Demi Chef wilayah Bali tersedia di Solo, Bapak/Ibu.", scopeOf([chef]))).toEqual({ ok: false, rule: "lokasi_tidak_sesuai" });
  });
  it("nama pelanggan dari memori disebut bersapaan ('Bu Mei') tidak dibaca klaim bulan, TANPA menjadi sumber tanggal sah (R2-J04)", () => {
    expect(checkFacts("Baik, Bu Mei, terima kasih.", scopeOf(), { nama: "Mei" })).toEqual(ok);
    expect(checkFacts("Baik, Pak Mei, jadwalnya sudah kami catat.", scopeOf(), { nama: "Mei" })).toEqual(ok);
    expect(checkFacts("Kelas dimulai Mei 2027, Bu Mei.", scopeOf(), { nama: "Mei" })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(checkFacts("Kelas berikutnya dibuka bulan Mei.", scopeOf(), { nama: "Mei" })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
  });
  it("rentang tahun ('2026-2029', '2027/2028') diperiksa; kode batch bertahun ('KPK-2026-2027') bukan rentang", () => {
    const f = dateFactsFrom(["16-17 Des 2026"]);
    for (const t of ["Berlaku 2026-2029.", "Pelatihan 2027/2028.", "Sertifikat 2026-2031."]) expect(checkDateClaims(t, f).ok, t).toBe(false);
    expect(checkDateClaims("Program KPK-2026-2027 dibuka.", f).ok).toBe(true);
    expect(checkDateClaims("Pelatihan 2026.", f).ok).toBe(true);
  });
});

describe("@tahap-4 G4I-04 klaim harga, putaran 2: sinonim 'gratis', potongan gaji/BPJS, dan eskalasi persyaratan_validasi", () => {
  it("sinonim langsung ditahan", () => {
    for (const t of ["Kelasnya tidak berbayar.", "Kelasnya tanpa pungutan.", "Kelasnya tidak ada pungutan.", "Kelasnya tidak memungut biaya.", "Kelasnya tidak memerlukan biaya.", "Kelasnya no fee.", "Biayanya nol.", "Biaya: 0.", "Hemat 20%.", "Disc 20%.", "Kelasnya tanpa pembayaran.", "Kelasnya bebas pungutan."]) {
      expect(FREE_CLAIM_RE.test(t), t).toBe(true);
    }
  });
  it("istilah penggajian dan kata mirip tidak ditahan", () => {
    for (const t of ["Pembayaran lewat transfer.", "Materi pengupahan mencakup potongan gaji dan PPh 21.", "Materi penggajian mencakup potongan BPJS.", "Disclaimer berlaku.", "Biaya sertifikasi sudah termasuk ujian."]) {
      expect(FREE_CLAIM_RE.test(t), t).toBe(false);
    }
  });
  it("batas jujur yang dikunci: 'Program ini tidak gratis' ikut tertahan; persyaratan_validasi:* → di_luar_knowledge", () => {
    expect(FREE_CLAIM_RE.test("Program ini tidak gratis, Bapak/Ibu.")).toBe(true);
    expect(escalationReasonFor("persyaratan_validasi:janji_waktu")).toBe("di_luar_knowledge");
    expect(escalationReasonFor("persyaratan:program_tidak_diizinkan")).toBe("default");
  });
});

// ───────────────────────── tinjauan PUTARAN 3 (ADR-0039 §8) ─────────────────────────
describe("@tahap-4 G4I-03 persyaratan, putaran 3: pengubah 'wajib/minimal', permintaan data, klausa pemenuhan dengan isi, konfirmasi, kata tanya di tengah", () => {
  const NEGATIF = [
    "Berikut persyaratan wajib untuk program ini, Bapak/Ibu:", "Berikut persyaratan minimal untuk mengikuti program ini, Bapak/Ibu.", "Syarat minimal program ini kami sertakan di bawah, Bapak/Ibu.", "Persyaratannya cukup mudah, Bapak/Ibu. Berikut rinciannya.",
    "Baik, kami cek dulu pengalaman Bapak/Ibu terhadap persyaratan program.", "Baik, kami cek dulu apakah pengalaman Bapak/Ibu sesuai persyaratan.", "Baik, kami cek kesesuaian pengalaman Bapak/Ibu terhadap persyaratan.",
    "Baik, kami cek usia dan pendidikan Bapak/Ibu dengan persyaratan.", "Baik, kami cek pengalaman Bapak/Ibu dengan syarat program ya, Bapak/Ibu.",
    "Kelasnya online dan cukup fleksibel untuk yang bekerja, Bapak/Ibu.", "Bapak/Ibu tidak perlu cuti bekerja karena kelasnya online.", "Agar tepat, kami perlu memahami bidang Bapak/Ibu bekerja.", "Kami perlu bekerja sama dengan lembaga Bapak/Ibu.", "Tim dapur yang bekerja di sana perlu mengikuti pelatihan HACCP.",
    "Kami perlu memeriksa pengalaman Bapak/Ibu dulu.", "Kami perlu melihat pengalaman Bapak/Ibu dulu.", "Kami perlu memahami latar belakang pendidikan dan pengalaman Bapak/Ibu.", "Supaya tepat, kami butuh pengalaman Bapak/Ibu dulu.", "Kami perlu data pengalaman Bapak/Ibu.",
    "Bapak/Ibu sudah menyiapkan KTP, ijazah, dan pas foto?", "Sudah membawa KTP, ijazah, dan pas foto, Pak?", "Bapak/Ibu sudah menyiapkan KTP, atau belum?", "Sudah bawa KTP, Pak?", "Sudah siapkan KTP dan ijazah, Bu?", "Bisa membawa KTP, Bapak/Ibu?", "Belum perlu KTP dulu, Bapak/Ibu?",
  ];
  const POSITIF = [
    "Sertifikat terbit jika seluruh persyaratan terpenuhi, yaitu KTP dan ijazah SMA.", "Sertifikat terbit jika seluruh persyaratan terpenuhi, yakni ijazah SD dan SIM C.", "Sertifikat terbit jika seluruh persyaratan terpenuhi (KTP dan ijazah SMA).", "Sertifikat terbit setelah persyaratan terpenuhi, berupa ijazah SMA.",
    "Baik, kami cek kesesuaian pengalaman Bapak/Ibu dengan persyaratan: harus S1.", "Baik, kami cek pengalaman Bapak/Ibu dengan persyaratan: KTP dan ijazah SMA.",
    "Peserta perlu data KTP dan ijazah SMA.", "Pendaftaran membutuhkan data ijazah SMA dan SIM C.", "Pendaftar butuh informasi KTP.",
    "Persyaratannya hanya ijazah SD berapa pun usianya, siap?", "Peserta wajib bawa KTP kapan saja, siap?", "Persyaratannya hanya ijazah SD kapan pun, ya Pak?",
    "Kami perlu tahu bahwa persyaratannya hanya ijazah SD.", "Persyaratan wajib KTP dan ijazah.", "Syarat minimal S1.", "Persyaratan minimal: KTP", "Persyaratan minimal adalah KTP", "Persyaratan wajib hanya KTP", "Persyaratan minimal usia 21 tahun",
    "Peserta harus sudah bekerja di bidang pangan.", "Syaratnya sudah bekerja.",
    "Kesesuaian pengalaman Bapak/Ibu dengan persyaratan: KTP dan ijazah SMA.", "Kesesuaian pengalaman Bapak/Ibu dengan persyaratan adalah S1.", // tanpa kata kerja pemeriksaan: hanya lookahead isi pada pola 'kesesuaian … dengan persyaratan' yang menahannya
  ];
  it("negatif: pengantar bermodifier, permintaan data/pemeriksaan kesesuaian, kata 'bekerja' biasa, dan konfirmasi singkat D-48 lolos", () => { for (const t of NEGATIF) expect(containsRequirementClaim(t), t).toBe(false); });
  it("positif: isi persyaratan sesudah klausa pemenuhan/pemeriksaan, subjek bukan 'kami', kata tanya di tengah, dan modifier yang diikuti isi tetap tertahan", () => { for (const t of POSITIF) expect(containsRequirementClaim(t), t).toBe(true); });
});

describe("@tahap-4 G4I-03 tempat dan harga, putaran 3: singkatan + angka/kurung, istilah kartu terikat preposisi, nama dua kata, DISC/MBG", () => {
  const sah = ["Bandung", "Online (Zoom)", "Solo"];
  const kartu = "Menerapkan K3 di Lembaga Pelatihan Kerja\nPengiriman Sertifikat ke Alamat Peserta";
  it("singkatan + angka atau kurung tidak menyembunyikan kota karangan", () => {
    for (const t of ["Pelatihan di SMA 1 Jakarta.", "Praktik di SMK 2 Surabaya.", "Praktik di SMP 5 Medan.", "Kelas di HP 2 Surabaya.", "Kelas di SMA (Surabaya).", "Kelas di PT (Surabaya)."]) expect(checkPlaceClaims(t, sah).ok, t).toBe(false);
    for (const t of ["Silakan koordinasi dengan HRD.", "Zoom bisa diikuti di HP maupun laptop, Bapak/Ibu.", "Pelatihan di Bandung (online)."]) expect(checkPlaceClaims(t, sah).ok, t).toBe(true);
  });
  it("istilah kartu: wajib didahului kata depan yang sama dan tidak disambung kota/kata berkapital di teks model", () => {
    for (const t of ["Kelas TOT dilaksanakan di Lembaga Pelatihan Kerja Surabaya.", "Kelas TOT di Lembaga Pelatihan Kerja Jakarta Selatan, Bapak/Ibu.", "Kelas TOT dilaksanakan ke Lembaga Pelatihan Kerja."]) expect(checkPlaceClaims(t, sah, [], [kartu]).ok, t).toBe(false);
    for (const t of ["Level 3 memuat 9 unit, antara lain Menerapkan K3 di Lembaga Pelatihan Kerja.", "Sertifikat dikirim ke Alamat Peserta."]) expect(checkPlaceClaims(t, sah, [], [kartu]).ok, t).toBe(true);
  });
  it("nama pelanggan 'Mei Lestari': sapaan nama depan ('Bu Mei') dibuang, tetapi bulan sungguhan tetap diperiksa", () => {
    const sc = scopeOf();
    expect(checkFacts("Baik, Bu Mei, terima kasih.", sc, { nama: "Mei Lestari" })).toEqual(ok);
    expect(checkFacts("Terima kasih, Pak Juni.", sc, { nama: "Juni Prasetyo" })).toEqual(ok);
    expect(checkFacts("Baik, Bu Mei Lestari.", sc, { nama: "Mei Lestari" })).toEqual(ok);
    expect(checkFacts("Pendaftaran ditutup bulan Mei, Bu Mei.", sc, { nama: "Mei Lestari" })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(checkFacts("Kelas bulan Mei, Bu Lestari.", sc, { nama: "Mei Lestari" })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
  });
  it("klaim harga: 'DISC' (tes kepribadian), 'Makan Bergizi Gratis', 'tanpa pembayaran tunai', dan 'Biaya 0,5%' bukan klaim; 'disc 20%' dan 'gratis' tetap", () => {
    for (const t of ["Apakah Bapak/Ibu pernah mengikuti tes DISC sebelumnya?", "Materi mencakup asesmen DISC.", "Apakah dapur Bapak/Ibu bagian dari program Makan Bergizi Gratis?", "Dapur SPPG Makan Bergizi Gratis juga bisa ikut, Bapak/Ibu.", "Pelatihan tanpa pembayaran tunai.", "Biaya 0,5% per bulan."]) expect(FREE_CLAIM_RE.test(t), t).toBe(false);
    for (const t of ["Disc 20%.", "Disc Rp500.000", "Discount 20%", "Biaya: 0.", "Pelatihan tanpa pembayaran.", "Kelasnya gratis.", "Program ini gratis, Bapak/Ibu."]) expect(FREE_CLAIM_RE.test(t), t).toBe(true);
  });
});
