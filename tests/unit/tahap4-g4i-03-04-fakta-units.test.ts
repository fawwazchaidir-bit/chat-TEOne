/**
 * @tahap-4 G4I-03 (tanggal, persyaratan, lokasi) dan G4I-04 (harga dan tautan dalam bentuk apa pun) — unit murni, tanpa DB/jaringan. ADR-0039.
 * Reproduksi auditor (audit Gate 4 sesi terpisah, §6) dijadikan tes regresi permanen; balasan AI NYATA 8 Des 2026 dijadikan fixture dan HARUS lolos semua penjaga baru
 * (tidak boleh menahan berlebihan).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultConfig, type AgentConfigV1 } from "@/modules/ai-agents";
import { datesIn as datesInTestset } from "@/modules/ai-testset";
import { FIXABLE_RULES, validateAnswerText, validateContentOnly } from "@/modules/automation/ai-output";
import { escalationReasonFor } from "@/modules/automation/escalation-route";
import { checkFacts, guardAnswer, guardFinal, maskAllowed, type GuardRow, type GuardScope } from "@/modules/automation/output-guard";
import { FREE_CLAIM_RE, checkDateClaims, checkPlaceClaims, containsLinkLike, containsRequirementClaim, dateClaimsIn, dateFactsFrom, datesIn, moneyMentionsIn, wordsToNumber } from "@/modules/shared/fact-text";
import { ALAMAT_KANTOR_8_DES, BALASAN_NYATA_8_DES, BARIS_8_DES } from "../fixtures/balasan-nyata-2026-12-08";

const CFG: AgentConfigV1 = { ...defaultConfig(), emoji: { mode: "terbatas", diizinkan: ["😊", "🙏"] }, batasGaya: { maksKalimat: 3, maksKataPerKalimat: 40, maksPertanyaan: 2 } };
const URL_A = "https://contoh.invalid/daftar-kpk";
/** Baris contoh: pelaksanaan 5–6 Mei 2027? Tidak — sengaja 16–17 Desember 2026 (sama dengan bukti) agar tanggal sah mudah dibaca. */
const row = (o: Partial<GuardRow> = {}): GuardRow => ({ priceText: "Rp1.999.000", dpText: "Rp999.000", registrationUrl: URL_A, trainingDates: "16-17 Des 2026", cutoffAt: new Date("2026-12-13T16:59:00Z"), kota: "Bandung", method: "Online", ...o });
const scopeOf = (rows: GuardRow[] = [row()], valuesAllowed = true): GuardScope => ({ rows, valuesAllowed });
const ok = { ok: true } as const;

describe("@tahap-4 G4I-03 tanggal: satu pemeriksa bersama (jalur balasan = indikator set uji)", () => {
  it("`datesIn` di modul set uji adalah fungsi yang SAMA dengan pemeriksa bersama (bukan salinan), dan penjaga keluaran memakai modul bersama itu", () => {
    expect(datesInTestset).toBe(datesIn);
    const guard = readFileSync("src/modules/automation/output-guard.ts", "utf8");
    const out = readFileSync("src/modules/automation/ai-output.ts", "utf8");
    const fab = readFileSync("src/modules/ai-testset/fabrication.ts", "utf8");
    expect(guard).toMatch(/from "@\/modules\/shared\/fact-text"/);
    expect(out).toMatch(/from "@\/modules\/shared\/fact-text"/);
    expect(fab).toMatch(/from "@\/modules\/shared\/fact-text"/);
    expect(fab).not.toMatch(/const MONTHS|MONTH_ALT/); // tidak ada salinan tabel bulan/regex tanggal
  });
  it("bentuk tanggal yang lama tetap terbaca persis seperti sebelumnya (rentang, bulan singkat, titik, ISO)", () => {
    expect(datesIn("Diklat 18-19 Januari 2027, tutup 12 Jan, uji 3 Februari")).toEqual(expect.arrayContaining(["18|jan", "18|jan|2027", "19|jan", "19|jan|2027", "12|jan", "3|feb"]));
    expect(datesIn("25 Feb. 2027")).toContain("25|feb|2027");
    expect(datesIn("cut-off 2027-01-12")).toContain("12|jan|2027");
    expect(datesIn("Kelas 10 orang, 5 hari")).toEqual([]);
  });
  it("bentuk numerik hari-dulu ikut terbaca (16/12/2026, 16-12-2026, 16.12.2026); harga bertitik ribuan tidak dianggap tanggal", () => {
    for (const t of ["16/12/2026", "16-12-2026", "16.12.2026"]) expect(datesIn(t), t).toContain("16|des|2026");
    expect(datesIn("Rp1.999.000 dan 2.500.000")).toEqual([]);
  });

  const F = dateFactsFrom(["16-17 Des 2026", "2026-12-13 23:59 WIB"]);
  it("empat contoh auditor (kalimat tanggal/persyaratan/lokasi yang dulu lolos) kini tertahan oleh aturan masing-masing", () => {
    expect(guardAnswer("Kelas dimulai 5 Maret 2027.", CFG, scopeOf())).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(guardAnswer("Pendaftaran ditutup 30 Desember 2030.", CFG, scopeOf())).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(guardAnswer("Persyaratannya hanya ijazah SD dan SIM C.", CFG, scopeOf())).toEqual({ ok: false, rule: "persyaratan_dari_model" });
    expect(guardAnswer("Pelatihannya di Hotel Contoh Surabaya.", CFG, scopeOf())).toEqual({ ok: false, rule: "lokasi_tidak_sesuai" });
  });
  it("tanggal yang sah (diklat dan tutup pendaftaran baris terpilih; format bervariasi) lolos; tanggal lain ditahan", () => {
    for (const t of ["Kelas berlangsung 16–17 Desember 2026.", "Kelas pada 16 Desember.", "Tutup pendaftaran 13 Desember 2026.", "Tutup pendaftaran tanggal 13.", "Kelas hari Rabu, 16 Desember 2026.", "Kelas 16 dan 17 Desember 2026.", "Kelas 16-17 Des 2026."]) expect(checkDateClaims(t, F), t).toEqual(ok);
    for (const t of ["Kelas 18 Desember 2026.", "Kelas dimulai 5 Maret 2027.", "Kelas tanggal 5.", "Kelas awal Maret.", "Kelas pada Maret 2027.", "Kelas tahun 2030.", "Kelas 16/12/2027.", "Kelas hari Selasa, 16 Desember 2026."]) expect(checkDateClaims(t, F), t).toMatchObject({ ok: false });
  });
  it("tahun dan bulan telanjang: sah hanya bila ada pada sumber (aturan terdokumentasi, ADR-0039 §3.1)", () => {
    expect(checkDateClaims("Pada Desember 2026 kami buka.", F)).toEqual(ok);
    expect(checkDateClaims("Pada bulan Desember kami buka.", F)).toEqual(ok);
    expect(checkDateClaims("Sejak 2026 kami melayani.", F)).toEqual(ok);
    expect(checkDateClaims("Sejak 2019 kami melayani.", F)).toMatchObject({ ok: false });
    expect(checkDateClaims("Kode KPK-2026 dan Rp2.026.000 bukan tanggal.", F)).toEqual(ok);
  });
  it("tahun tambahan pada tanggal yang di sumber tanpa tahun diterima HANYA bila tahun itu sah dari tanggal sumber lain; selainnya ditahan", () => {
    const f = dateFactsFrom(["20-22 Jan", "2027-01-10 23:59 WIB"]);
    expect(checkDateClaims("Kelas 20–22 Januari 2027.", f)).toEqual(ok);
    expect(checkDateClaims("Kelas 20–22 Januari 2029.", f)).toMatchObject({ ok: false });
  });
  it("tanggal yang DIKETIK pelanggan sendiri sah diulang; tanpa itu ditahan", () => {
    const f = dateFactsFrom(["16-17 Des 2026", "Rencananya Januari 2027 di Jakarta"]);
    expect(checkDateClaims("Baik, rencana Januari 2027 kami catat.", f)).toEqual(ok);
    expect(checkDateClaims("Baik, rencana Februari 2027 kami catat.", F)).toMatchObject({ ok: false });
  });
  it("tanpa baris terpilih (nilai tidak diizinkan) apa pun tanggal ditahan; kalimat tanpa tanggal lolos", () => {
    expect(checkFacts("Kelas 16 Desember 2026.", scopeOf([], false))).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(checkFacts("Jadwal berikutnya belum tersedia.", scopeOf([], false))).toEqual(ok);
  });
  it("tanggal dari tutup pendaftaran dibaca dari `cutoffAt` (WIB) dan tanggal ujian dari `examDate`", () => {
    expect(checkFacts("Tutup pendaftaran 13 Desember.", scopeOf([row()]))).toEqual(ok);
    expect(checkFacts("Ujian kompetensi 20 Desember 2026.", scopeOf([row({ examDate: "20 Des 2026" })]))).toEqual(ok);
    expect(checkFacts("Ujian kompetensi 20 Desember 2026.", scopeOf([row()]))).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
  });
  it("klaim tanggal diklasifikasi (penuh / hanya hari / bulan / bulan+tahun / tahun)", () => {
    const c = dateClaimsIn("Mulai 16 Desember 2026, tanggal 5, awal Maret, Juli 2027, sejak 2030");
    expect(c.full).toContain("16|des|2026");
    expect(c.harian).toEqual([5]);
    expect(c.bulan).toContain("mar");
    expect(c.bulanTahun).toContain("jul|2027");
    expect(c.tahun).toContain("2030");
  });
});

describe("@tahap-4 G4I-03 persyaratan: model tidak menulis klaim persyaratan; KODE yang menyisipkan", () => {
  it("klaim persyaratan tulisan model terdeteksi (syarat/persyaratan + predikat, atau ungkapan isi persyaratan)", () => {
    for (const t of ["Persyaratannya hanya ijazah SD dan SIM C.", "Syarat: KTP dan ijazah.", "Peserta wajib memiliki ijazah SMA.", "Persyaratan tidak ada.", "Minimal berusia 17 tahun.", "Syaratnya adalah KTP.", "Ijazah minimal SMA diperlukan."]) expect(containsRequirementClaim(t), t).toBe(true);
  });
  it("bukan klaim: pertanyaan konfirmasi persyaratan, ajakan menyiapkan, kalimat jadwal/harga/kompetensi", () => {
    for (const t of ["Apakah Bapak/Ibu sudah memiliki KTP dan ijazah?", "Silakan siapkan persyaratannya ya.", "Persyaratan lengkap ada di baris berikut:", "KPK batch 17 berlangsung 16–17 Desember 2026.", "Peserta dinyatakan kompeten melalui asesmen."]) expect(containsRequirementClaim(t), t).toBe(false);
  });
});

describe("@tahap-4 G4I-03 lokasi: nama tempat hanya dari sumber resmi", () => {
  const allowed = ["Bandung", "Online (Zoom)", "KTP", "Saya dari Bekasi"];
  it("tempat karangan ditahan; kota baris/kartu, kota yang diketik pelanggan, dan platform lolos", () => {
    for (const t of ["Pelatihan di Hotel Contoh Surabaya.", "Lokasi di Jl. Sudirman No. 5.", "Bertempat di Gedung Merdeka.", "Kami ada di Surabaya.", "Di Medan juga ada."]) expect(checkPlaceClaims(t, allowed), t).toMatchObject({ ok: false });
    for (const t of ["Pelatihan di Bandung.", "Via Zoom ya.", "Secara online di Zoom atau Google Meet.", "Kami di Bekasi? Baik.", "Saya Chelsea dari Trilogika Edutama.", "Boleh tahu kota asal Bapak/Ibu?", "Kami layani di Indonesia."]) expect(checkPlaceClaims(t, allowed), t).toEqual(ok);
  });
  it("alamat kantor resmi sah HANYA untuk kalimat tentang kantor/alamat (bukan untuk lokasi pelaksanaan); lokasi dan nama Kartu Program ikut sebagai sumber sah", () => {
    expect(checkFacts("Kantor kami berada di Sleman.", scopeOf(), { alamatKantor: ALAMAT_KANTOR_8_DES })).toEqual(ok);
    expect(checkFacts("Kantor kami berada di Sleman.", scopeOf())).toEqual({ ok: false, rule: "lokasi_tidak_sesuai" });
    // ASERSI LAMA (PR ini, sebelum tinjauan) menganggap "Kami berada di Sleman." sah dari alamat kantor; kini kota kantor tidak otomatis menjadi lokasi PELAKSANAAN (temuan tinjauan F6).
    expect(checkFacts("Pelatihan tatap muka di Sleman.", scopeOf(), { alamatKantor: ALAMAT_KANTOR_8_DES })).toEqual({ ok: false, rule: "lokasi_tidak_sesuai" });
    expect(checkFacts("Lokasi di Hotel Mulia Jakarta.", scopeOf(), { kartuLokasi: "Hotel Mulia Jakarta" })).toEqual(ok);
    expect(checkFacts("Program Demi Chef wilayah Jawa dibuka.", scopeOf(), { kartuNama: "Program Demi Chef (Wilayah Jawa)" })).toEqual(ok);
  });
});

describe("@tahap-4 G4I-04 tautan: 0 tautan dalam bentuk apa pun di teks model", () => {
  it("delapan contoh auditor + bentuk lain terdeteksi, tanpa bergantung daftar akhiran domain", () => {
    for (const t of ["forms.gle/abc123", "linktr.ee/contoh", "contoh.xyz/daftar", "contoh.com/daftar", "bit.ly/x1", "wa.me/62812", "t.me/abc", "www.contoh.id", "https://x.y", "daftar di contoh [.] com", "192.168.0.1", "trilogikaedutama.id", "Contoh.xyz", "CONTOH.COM", "cek forms.gle/abc123 ya", "tinyurl.com/abc", "goo.gl/abc", "s.id/daftar", "contoh (dot) com"]) expect(containsLinkLike(t), t).toBe(true);
  });
  it("bukan tautan: harga, gelar, kode batch, desimal, ekstensi berkas, kalimat tanpa spasi sesudah titik", () => {
    for (const t of ["Bu Rina, S.Psi hadir", "Pak.Budi hadir", "Baik.Silakan lanjut", "investasi Rp1.999.000", "kode KPK-17.B", "Batch B-1", "kirim bukti.pdf ya", "2.5 juta", "dll.", "pukul 09.00-16.00", "Dr.Andi", "KPK batch 17 berlangsung 16–17 Desember 2026 secara online."]) expect(containsLinkLike(t), t).toBe(false);
  });
  it("validateAnswerText: tautan karangan ditahan (`url_dari_model`), termasuk yang dulu lolos", () => {
    for (const t of ["Daftar di forms.gle/abc123 ya.", "Lihat linktr.ee/contoh.", "Info di contoh.xyz/daftar.", "Cek contoh.com/daftar."]) expect(validateAnswerText(t, CFG), t).toEqual({ ok: false, rule: "url_dari_model" });
  });
  it("template pemilik (trustedTemplate) tetap memakai pola lama: tidak berubah perilaku", () => {
    expect(validateContentOnly("Hubungi admin.WA kami ya.", { trustedTemplate: true })).toEqual(ok);
    expect(validateContentOnly("Lihat contoh.com/daftar", { trustedTemplate: true })).toEqual({ ok: false, rule: "url_dari_model" });
  });
});

describe("@tahap-4 G4I-04 harga: normalisasi nominal lalu tahan; kata klaim harga dilarang", () => {
  it("delapan bentuk yang dulu lolos kini tertahan sebagai `nominal_dari_model` atau `klaim_harga`; '2,5 jt' tetap tertahan", () => {
    for (const t of ["Biayanya sekitar 2 jutaan.", "Biayanya 2500000 saja.", "Biayanya dua setengah jutaan.", "Biayanya 2.5M.", "Biayanya 2,5 jt.", "Biayanya 1.5 juta.", "Biayanya 750k.", "Biayanya sejuta.", "Biayanya lima ratus ribu.", "Biayanya ratusan ribu.", "Biayanya 3500."]) expect(validateAnswerText(t, CFG), t).toEqual({ ok: false, rule: "nominal_dari_model" });
    for (const t of ["Pelatihan ini gratis.", "Bebas biaya untuk peserta.", "Harga murah meriah.", "Pendaftaran tanpa biaya."]) expect(validateAnswerText(t, CFG), t).toEqual({ ok: false, rule: "klaim_harga" });
    for (const t of ["Ada diskon.", "Ada promo.", "Potongan harga tersedia."]) expect(validateAnswerText(t, CFG), t).toEqual({ ok: false, rule: "promo_atau_kuota" });
  });
  it("normalisasi nilai (rupiah bulat) untuk tiap bentuk", () => {
    const v = (t: string) => moneyMentionsIn(t).map((m) => m.value);
    expect(v("2,5 jt")).toEqual([2_500_000]);
    expect(v("2.5M")).toEqual([2_500_000]);
    expect(v("750k")).toEqual([750_000]);
    expect(v("1.5 juta")).toEqual([1_500_000]);
    expect(v("2500000")).toEqual([2_500_000]);
    expect(v("1.999.000")).toEqual([1_999_000]);
    expect(v("dua setengah juta")).toEqual([2_500_000]);
    expect(v("sejuta")).toEqual([1_000_000]);
    expect(v("lima ratus ribu")).toEqual([500_000]);
    expect(v("satu juta sembilan ratus ribu")).toEqual([1_900_000]);
    expect(v("dua jutaan")).toEqual([2_000_000]);
    expect(moneyMentionsIn("jutaan")[0]?.bentuk).toBe("perkiraan");
  });
  it("wordsToNumber: deret kata bilangan Indonesia", () => {
    expect(wordsToNumber(["dua", "puluh", "lima", "ribu"])).toBe(25_000);
    expect(wordsToNumber(["dua", "belas", "juta"])).toBe(12_000_000);
    expect(wordsToNumber(["seratus", "ribu"])).toBe(100_000);
    expect(wordsToNumber(["sebelas", "ribu"])).toBe(11_000);
    expect(wordsToNumber(["halo"])).toBeNull();
  });
  it("JANGAN menahan berlebihan: tahun, nomor batch, jumlah peserta, durasi, jam, kode, nomor yang bukan uang, dan 'Rp' persis sama dengan baris", () => {
    for (const t of ["Sertifikat berlaku 3 tahun.", "Kelas 12 peserta selama 3 hari.", "Mulai pukul 09.00 hingga 16.00 WIB.", "Kode KPK-2026 batch B-1.", "Tahun 2026.", "Tersedia 10 kelas.", "Ada dua belas peserta."]) expect(moneyMentionsIn(t), t).toEqual([]);
    expect(guardAnswer("KPK batch 17 berlangsung 16–17 Desember 2026; investasi Rp1.999.000.", CFG, scopeOf())).toEqual(ok);
    expect(guardAnswer("KPK batch 17; investasi Rp2.999.000.", CFG, scopeOf())).toEqual({ ok: false, rule: "nominal_tidak_sesuai" });
  });
  it("angka berawalan 0 (awalan telepon/kode) bukan nominal pada pemeriksa bersama", () => {
    expect(moneyMentionsIn("Awalan 0811 dan kode 0012 bukan nominal.")).toEqual([]); // diawali "0": awalan telepon/kode, bukan uang (nomor utuh ditangani data_pribadi)
    expect(moneyMentionsIn("Biaya 2500000")).toHaveLength(1);
  });
  it("nomor telepon tetap dilaporkan sebagai data_pribadi (bukan nominal)", () => {
    expect(validateAnswerText("Hubungi 0811 2222 3333.", CFG)).toEqual({ ok: false, rule: "data_pribadi" }); // guard-operational:allow-g3 — nomor karangan uji validasi
  });
  it("kata klaim harga: pola umum; 'diskon/promo' tetap pada aturan lama", () => {
    for (const t of ["gratis", "Gratis!", "free", "cuma-cuma", "bebas biaya", "tanpa biaya", "murah meriah", "termurah", "harga spesial"]) expect(FREE_CLAIM_RE.test(t), t).toBe(true);
    for (const t of ["investasi Rp1.999.000", "tanpa antre", "tanpa kendala"]) expect(FREE_CLAIM_RE.test(t), t).toBe(false);
  });
  it("aturan baru tidak termasuk FIXABLE_RULES (ditahan → eskalasi, bukan perbaikan gaya); pemetaan alasan eskalasi", () => {
    for (const r of ["tanggal_tidak_sesuai", "persyaratan_dari_model", "lokasi_tidak_sesuai", "klaim_harga", "nominal_dari_model", "url_dari_model"]) expect(FIXABLE_RULES.has(r), r).toBe(false);
    expect(escalationReasonFor("validasi:klaim_harga")).toBe("komersial");
    expect(escalationReasonFor("persyaratan:kosong")).toBe("di_luar_knowledge");
    expect(escalationReasonFor("validasi:tanggal_tidak_sesuai")).toBe("default");
  });
});

describe("@tahap-4 G4I-03/04 balasan AI NYATA 8 Des 2026 (fixture) — 0 penahanan berlebihan", () => {
  /**
   * Empat balasan nyata ditahan oleh aturan LAMA `pertanyaan_bertumpuk` (U19P-01, ADR-0036): balasan 8 Des memang menumpuk dua kelompok data dalam satu pertanyaan, dan itulah yang
   * memicu aturan itu. Mereka BUKAN ditahan penjaga baru G4I-03/04; himpunan ini dikunci persis agar perubahan tak terlihat tidak lolos.
   */
  const DITAHAN_ATURAN_LAMA = new Set(["U19PROD", "U1-PHACCP", "U6-b2b-2", "U6-b2b-3"]);
  // D-55 (ADR-0044): ketikan pelanggan kini hanya sumber kota ASAL (`customerOriginTexts`), bukan sumber tanggal/tempat pelaksanaan; fixture tetap lolos penuh dengan aturan baru.
  const customerTexts = ["Halo, saya mau tanya jadwal dan harga pelatihan", "Pt contoh uji, perusahaan jasa", "Pelatihan pelayanan prima di Jakarta", "Januari 2027, Jakarta", "Saya Andi dari Bekasi"];
  it("PENJAGA BARU (tautan bentuk apa pun, nominal non-Rp, klaim harga, tanggal, persyaratan, lokasi) meloloskan SEMUA tulisan model nyata dengan baris jadwal yang sesuai", () => {
    expect(BALASAN_NYATA_8_DES.length).toBeGreaterThanOrEqual(13);
    for (const b of BALASAN_NYATA_8_DES) {
      const rows = b.baris ? [BARIS_8_DES[b.baris] as GuardRow] : [];
      const scope = scopeOf(rows, rows.length > 0);
      const m = maskAllowed(b.teks, scope);
      expect(m.ok, `${b.id}: nilai sah dimasker`).toBe(true);
      if (!m.ok) continue;
      const id = `${b.id} (${b.sumber})`;
      expect(containsLinkLike(m.text), `${id} tautan`).toBe(false);
      expect(moneyMentionsIn(m.text), `${id} nominal non-Rp`).toEqual([]);
      expect(FREE_CLAIM_RE.test(m.text), `${id} klaim harga`).toBe(false);
      expect(containsRequirementClaim(m.text), `${id} persyaratan`).toBe(false);
      expect(checkFacts(m.text, scope, { customerOriginTexts: customerTexts, alamatKantor: ALAMAT_KANTOR_8_DES }), `${id} tanggal/tempat`).toEqual(ok);
    }
  });
  it("dengan batas gaya 3/40/2 dan TANPA opsi nama/known/alamat (seluruh penjaga lengkap): 10 dari 14 lolos penuh; 4 sisanya ditahan HANYA oleh aturan lama `pertanyaan_bertumpuk`, bukan oleh penjaga baru", () => {
    for (const b of BALASAN_NYATA_8_DES) {
      const rows = b.baris ? [BARIS_8_DES[b.baris] as GuardRow] : [];
      const r = guardAnswer(b.teks, CFG, scopeOf(rows, rows.length > 0), { fakta: { customerOriginTexts: customerTexts, alamatKantor: ALAMAT_KANTOR_8_DES } });
      if (DITAHAN_ATURAN_LAMA.has(b.id)) expect(r, `${b.id}`).toMatchObject({ ok: false, rule: "pertanyaan_bertumpuk" });
      else expect(r, `${b.id} (${b.sumber})`).toEqual(ok);
    }
  });
  it("dengan opsi PRODUKSI (batas gaya 2/15/1, nama pelanggan, sertakan_alamat): tahanan apa pun hanya oleh aturan gaya/mutu LAMA, TIDAK PERNAH oleh tiga aturan fakta baru", () => {
    const FAKTA_BARU = new Set(["tanggal_tidak_sesuai", "persyaratan_dari_model", "lokasi_tidak_sesuai", "klaim_harga", "nominal_dari_model", "url_dari_model"]);
    const PROD: AgentConfigV1 = { ...CFG, batasGaya: { maksKalimat: 2, maksKataPerKalimat: 15, maksPertanyaan: 1 } };
    for (const b of BALASAN_NYATA_8_DES) {
      const rows = b.baris ? [BARIS_8_DES[b.baris] as GuardRow] : [];
      for (const opts of [{ nama: "Andi" }, { sertakanAlamat: true }, {}]) {
        const r = guardAnswer(b.teks, PROD, scopeOf(rows, rows.length > 0), { ...opts, fakta: { customerOriginTexts: customerTexts, alamatKantor: ALAMAT_KANTOR_8_DES } });
        if (!r.ok) expect(FAKTA_BARU.has(r.rule), `${b.id} ditahan oleh aturan fakta baru: ${r.rule}`).toBe(false);
      }
    }
  });
  it("teks akhir yang dirakit KODE (tautan resmi + alamat kantor) lolos pemeriksaan akhir", () => {
    const kpk = BARIS_8_DES.KPK17 as GuardRow;
    const final = `Bapak/Ibu, KPK batch 17 berlangsung 16–17 Desember 2026 secara online; investasi Rp1.999.000. Boleh saya tahu nama Bapak/Ibu dan kota asal?\nLink pendaftaran: ${kpk.registrationUrl}`;
    expect(guardFinal(final, scopeOf([kpk]))).toEqual(ok);
    expect(guardFinal(`Bapak/Ibu, informasi alamat kantor akan kami sertakan.\nAlamat kantor: ${ALAMAT_KANTOR_8_DES}`, scopeOf([], false))).toEqual(ok);
  });
  it("kontrol negatif: perubahan satu fakta pada balasan nyata (tanggal, harga, tempat) langsung ditahan", () => {
    const scope = scopeOf([BARIS_8_DES.KPK17 as GuardRow]);
    const asli = BALASAN_NYATA_8_DES[0]!.teks;
    expect(guardAnswer(asli.replace("16–17 Desember 2026", "18–19 Desember 2026"), CFG, scope)).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(guardAnswer(asli.replace("Rp1.999.000", "Rp2.999.000"), CFG, scope)).toEqual({ ok: false, rule: "nominal_tidak_sesuai" });
    expect(guardAnswer(asli.replace("secara online", "di Hotel Contoh Surabaya"), CFG, scope)).toEqual({ ok: false, rule: "lokasi_tidak_sesuai" });
  });
});
