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
  it("nama pelanggan yang kebetulan nama bulan (dari memori) tidak ditahan sebagai klaim tanggal bila ikut sebagai teks pelanggan (F10a)", () => {
    expect(checkFacts("Baik, Bu Mei, terima kasih.", scopeOf())).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(checkFacts("Baik, Bu Mei, terima kasih.", scopeOf(), { customerTexts: ["Mei"] })).toEqual(ok);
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
