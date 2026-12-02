/**
 * @tahap-4 Penjaga keluaran (butir 11; ADR-0023): unit murni — pencocokan persis nilai, cakupan tak ambigu, aturan isi tambahan, perender brief, template kartu pemilik.
 * Data: berkas kartu pemilik di docs/tahap-4/data-j0-08 (isi dokumen, bukan data pelanggan); baris jadwal di sini KARANGAN.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateAnswerText, validateContentOnly, FIXABLE_RULES } from "@/modules/automation/ai-output";
import { allowedAmounts, buildScope, guardAnswer, guardComposed, guardFinal, maskAllowed, type GuardRow } from "@/modules/automation/output-guard";
import { extractBriefTemplate, renderBrief, withoutBriefTemplate, type BatchRow } from "@/modules/program-cards";
import { pickRelevantCards } from "@/modules/automation/ai-context";

const CFG = { batasGaya: { maksKalimat: 2, maksKataPerKalimat: 15, maksPertanyaan: 1 }, emoji: { mode: "terbatas" as const, diizinkan: ["😊", "🙏"] } };
const URL_A = "https://contoh.invalid/daftar-a";
const row = (o: Partial<GuardRow> = {}): GuardRow => ({ priceText: "Rp1.999.000", dpText: "Rp999.000", registrationUrl: URL_A, ...o });
const scopeOf = (rows: GuardRow[] = [row()], valuesAllowed = true) => ({ rows, valuesAllowed });

describe("@tahap-4 output-guard: nominal persis (C01)", () => {
  it("nilai Investasi/DP baris terbuka lolos (spasi/titik sebelum angka, penutup kalimat); tanda baca penutup tidak ikut nilai", () => {
    for (const t of ["Biayanya Rp1.999.000.", "Biayanya Rp 1.999.000, DP Rp999.000!", "Rp.1.999.000", "RP1.999.000 ya"]) {
      const m = maskAllowed(t, scopeOf());
      expect(m.ok, t).toBe(true);
    }
    expect(maskAllowed("Rp1.999.000 dan Rp999.000", scopeOf())).toMatchObject({ ok: true, text: "HARGA dan HARGA", amounts: 2 });
  });
  it("nominal yang berbeda satu digit, kelipatan, atau awalan/akhiran lain ditolak", () => {
    for (const t of ["Rp1.999.001", "Rp1.999.0000", "Rp19.990.000", "Rp199.900", "Rp 1.999", "Rp3.998.000", "Rp1.999.000,50", "Rp0"]) {
      expect(maskAllowed(t, scopeOf()), t).toEqual({ ok: false, rule: "nominal_tidak_sesuai" });
    }
  });
  it("tanpa baris terbuka / nilai tidak diizinkan (TANPA HARGA, program tak diizinkan, ambigu) ⇒ nominal APA PUN ditolak, juga yang identik dengan baris", () => {
    expect(maskAllowed("Rp1.999.000", scopeOf([], true))).toEqual({ ok: false, rule: "nominal_tidak_sesuai" });
    expect(maskAllowed("Rp1.999.000", scopeOf([row()], false))).toEqual({ ok: false, rule: "nominal_tidak_sesuai" });
  });
  it("sel dengan beberapa nominal: setiap nominal sah; sel tanpa angka ('-') tidak menambah nilai", () => {
    expect([...allowedAmounts([row({ priceText: "Rp1.000.000 atau Rp1.500.000", dpText: "-" })])].sort()).toEqual(["1000000", "1500000"]);
    expect(allowedAmounts([row({ priceText: null, dpText: null })]).size).toBe(0);
  });
  it("angka tanpa 'Rp', juta/ribu, angka dieja, 'rupiah' ⇒ ditolak aturan isi walau nilainya sama dengan baris", () => {
    for (const t of ["Biayanya 1.999.000 ya.", "Sekitar 2 juta ya.", "Biayanya dua juta ya.", "Dua ratus ribu saja.", "Biayanya satu juta rupiah."]) {
      expect(guardAnswer(t, CFG, scopeOf()), t).toMatchObject({ ok: false, rule: "nominal_dari_model" });
    }
  });
  it("jawaban sah dengan harga + gaya lolos; batas gaya tetap berlaku pada teks bernominal", () => {
    expect(guardAnswer("Investasinya Rp1.999.000 ya 😊", CFG, scopeOf())).toEqual({ ok: true });
    expect(guardAnswer("Investasinya Rp1.999.000. DP Rp999.000. Silakan.", CFG, scopeOf())).toEqual({ ok: false, rule: "terlalu_banyak_kalimat" });
  });
});

describe("@tahap-4 output-guard: URL persis (C02)", () => {
  it("hanya tautan baris terbuka (sama persis; titik/koma penutup diabaikan); selain itu ditolak", () => {
    expect(maskAllowed(`Daftar di ${URL_A}.`, scopeOf())).toMatchObject({ ok: true, text: "Daftar di LINK.", urls: 1 });
    for (const u of [`${URL_A}/`, `${URL_A}x`, "http://contoh.invalid/daftar-a", "https://contoh.invalid/", "https://contoh.invalid/daftar-b", "https://trilogikaedutama.id"]) {
      expect(maskAllowed(`Lihat ${u}`, scopeOf()), u).toEqual({ ok: false, rule: "url_tidak_sesuai" });
    }
    expect(maskAllowed(`Lihat ${URL_A}`, scopeOf([row()], false))).toEqual({ ok: false, rule: "url_tidak_sesuai" });
  });
  it("domain tanpa skema ('www.', 'xyz.com') tetap ditolak aturan isi", () => {
    for (const t of ["Buka www.contoh.invalid ya.", "Buka trilogikaedutama.id ya.", "Buka wa.me/628111 ya."]) expect(guardAnswer(t, CFG, scopeOf()).ok, t).toBe(false);
  });
  it("guardFinal: seluruh teks akhir hanya memuat nilai sah", () => {
    expect(guardFinal(`Rp1.999.000\nLink pendaftaran: ${URL_A}`, scopeOf())).toEqual({ ok: true });
    expect(guardFinal(`Rp1.999.000\nLink pendaftaran: ${URL_A}-lain`, scopeOf())).toMatchObject({ ok: false });
  });
});

describe("@tahap-4 output-guard: cakupan tak ambigu (CHEF per kota × skema, TOT per jenjang)", () => {
  it("harga/tautan sama pada semua baris ⇒ sah; lebih dari satu kombinasi harga ATAU tautan ⇒ tidak ada nilai sah", () => {
    expect(buildScope([row(), row()], true)).toMatchObject({ valuesAllowed: true, ambiguous: false });
    expect(buildScope([row(), row({ priceText: "Rp3.500.000" })], true)).toMatchObject({ valuesAllowed: false, ambiguous: true, rows: [] });
    expect(buildScope([row(), row({ registrationUrl: "https://contoh.invalid/b" })], true)).toMatchObject({ valuesAllowed: false, ambiguous: true });
    expect(buildScope([], true)).toMatchObject({ valuesAllowed: false, ambiguous: false });
    expect(buildScope([row()], false)).toMatchObject({ valuesAllowed: false });
  });
});

describe("@tahap-4 output-guard: aturan isi tambahan (promo, nama sheet) dan perbaikan sekali", () => {
  it("promo/diskon/harga coret/kuota terbatas/early bird dan nama sheet/spesifikasi internal ditolak; kata biasa tidak", () => {
    for (const t of ["Ada promo bulan ini.", "Diskon 10 persen.", "Harga coret berlaku.", "Kuota terbatas ya.", "Tempat   terbatas ya.", "Ada early bird.", "Ada cashback."]) expect(validateAnswerText(t, CFG), t).toMatchObject({ ok: false, rule: "promo_atau_kuota" });
    for (const t of ["Sesuai Kartu Jadwal Aktif.", "Lihat agent spec.", "Ada di spreadsheet kami.", "Menurut system prompt saya."]) expect(validateAnswerText(t, CFG), t).toMatchObject({ ok: false, rule: "nama_sheet_internal" });
    for (const t of ["Pelatihan berlangsung online.", "Jumlah peserta fleksibel.", "Silakan lihat jadwalnya ya."]) expect(validateAnswerText(t, CFG).ok, t).toBe(true);
  });
  it("hanya pelanggaran GAYA yang dapat diperbaiki sekali; pelanggaran isi tidak", () => {
    expect([...FIXABLE_RULES].sort()).toEqual(["emoji_tidak_diizinkan", "kalimat_terlalu_panjang", "terlalu_banyak_kalimat", "terlalu_banyak_pertanyaan", "terlalu_panjang"]);
    for (const r of ["url_dari_model", "nominal_dari_model", "teks_internal", "janji_waktu", "data_pribadi", "promo_atau_kuota", "nama_sheet_internal", "nominal_tidak_sesuai", "url_tidak_sesuai"]) expect(FIXABLE_RULES.has(r), r).toBe(false);
  });
  it("validateContentOnly: tanpa batas gaya (banyak kalimat/emoji lolos) tetapi aturan isi tetap", () => {
    expect(validateContentOnly("🗓️ Satu. Dua. Tiga. Empat. Lima. 💰 Enam.").ok).toBe(true);
    expect(validateContentOnly("Hubungi 0811 2222 3333.").ok).toBe(false); // guard-operational:allow-g3 — nomor karangan
    expect(validateContentOnly("Selesai dalam 2 jam.")).toMatchObject({ ok: false, rule: "janji_waktu" });
    // Kata biasa "internal" sah pada brief dari template pemilik, tetapi tidak pada teks model; penanda khusus tetap diblokir pada keduanya.
    expect(validateContentOnly("Kebijakan internal koperasi.", { trustedTemplate: true }).ok).toBe(true);
    expect(validateContentOnly("Kebijakan internal koperasi.")).toMatchObject({ ok: false, rule: "teks_internal" });
    for (const t of ["Tag LEAD_INHOUSE.", "Status WAITLIST.", "Lihat T07.", "Prioritas P1.", "BELUM DAPAT dikirim.", "belum dapat dikirim."]) expect(validateContentOnly(t, { trustedTemplate: true }), t).toMatchObject({ ok: false, rule: "teks_internal" });
  });
  it("masukan sangat panjang dan adversarial diproses cepat (waktu linear)", () => {
    const evil = `Rp${"1.".repeat(50_000)} https://${"a".repeat(50_000)}.com ${"juta ".repeat(20_000)}`;
    const t0 = Date.now();
    guardAnswer(evil, CFG, scopeOf());
    guardComposed(evil, scopeOf());
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});

// ───────────────────────── perender brief ─────────────────────────
const batch = (o: Partial<Record<string, string | Date | null>> = {}): BatchRow => ({
  kode: "HR", batchCode: "22", program: "HR STAF SDM", skema: "", kota: "Online (Zoom Meeting)", manualStatus: "buka", cutoffAt: new Date("2099-01-09T16:59:00Z"),
  trainingDates: "20-22 Jan 2099", durationText: "3 hari, 09.00-16.00", examDate: "25 Jan 2099", examLocation: "Jakarta", method: "Online via Zoom", priceText: "Rp1.999.000", dpText: "Rp999.000",
  quotaText: "40", registrationUrl: URL_A, flyerRef: "flyer.png", internalNote: "CATATAN-INTERNAL", ...o,
}) as unknown as BatchRow;

describe("@tahap-4 renderBrief: disusun kode dari template kartu + baris jadwal", () => {
  it("mengisi {Kolom} (tanpa membedakan huruf besar/kecil), kondisi {jika ada DP: …}, dan membuang baris bernilai kosong/'-'/[ISI]", () => {
    const tpl = "A {program}\nInvestasi: {Investasi}{jika ada DP: \", DP {DP}\"}\nUji: {Tanggal uji kompetensi}\nLokasi: {Lokasi uji}";
    expect(renderBrief(tpl, batch())).toEqual({ ok: true, text: "A HR STAF SDM\nInvestasi: Rp1.999.000, DP Rp999.000\nUji: 25 Jan 2099\nLokasi: Jakarta" });
    expect(renderBrief(tpl, batch({ dpText: "-", examDate: "[ISI]", examLocation: null }))).toEqual({ ok: true, text: "A HR STAF SDM\nInvestasi: Rp1.999.000" });
  });
  it("cut-off diformat WIB oleh kode", () => {
    const r = renderBrief("Tutup {Cut-off}", batch());
    expect(r).toMatchObject({ ok: true });
    expect((r as { text: string }).text).toMatch(/^Tutup .*2099.*23[.:]59/);
  });
  it("kolom terlarang (Status, Kuota, Flyer, Catatan internal), kolom tak dikenal, sisa kurung/[ISI], template kosong/terlalu besar ⇒ gagal (tidak dikirim)", () => {
    for (const [tpl, reason] of [["K {Kuota}", "kolom_tidak_dikenal:Kuota"], ["F {Flyer}", "kolom_tidak_dikenal:Flyer"], ["C {Catatan internal}", "kolom_tidak_dikenal:Catatan internal"], ["S {Status}", "kolom_tidak_dikenal:Status"], ["X {Warna}", "kolom_tidak_dikenal:Warna"], ["Materi [ISI]", "placeholder_tersisa"], ["Buka } tutup", "placeholder_tersisa"]] as const) {
      expect(renderBrief(tpl, batch()), tpl).toEqual({ ok: false, reason });
    }
    expect(renderBrief("", batch())).toEqual({ ok: false, reason: "tanpa_template" });
    expect(renderBrief(null, batch())).toEqual({ ok: false, reason: "tanpa_template" });
    expect(renderBrief("x".repeat(4001), batch())).toEqual({ ok: false, reason: "template_terlalu_panjang" });
    expect(renderBrief("{Investasi}", batch({ priceText: "-" }))).toEqual({ ok: false, reason: "brief_kosong" });
  });
  it("tanpa baris jadwal (program SESUAI PERMINTAAN/TANPA HARGA): baris ber-placeholder dibuang, teks tetap dipertahankan", () => {
    expect(renderBrief("Pendampingan.\nBiaya: {Investasi}\nTim menyusun rencana.", null)).toEqual({ ok: true, text: "Pendampingan.\nTim menyusun rencana." });
  });
  it("masukan adversarial (kurung bersarang/ribuan placeholder) selesai cepat", () => {
    const t0 = Date.now();
    renderBrief("{".repeat(3000) + "}".repeat(3000), batch());
    renderBrief(("{jika ada DP: \"" + "{DP}".repeat(50) + "\"}\n").repeat(100), batch());
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

describe("@tahap-4 extractBriefTemplate + renderBrief + penjaga terhadap TEMPLATE BRIEF kartu pemilik (docs/tahap-4/data-j0-08)", () => {
  const dir = join(process.cwd(), "docs/tahap-4/data-j0-08");
  const cards = readdirSync(dir).filter((f) => /^kartu-.*\.md$/.test(f));
  const withBrief = cards.map((f) => ({ f, md: readFileSync(join(dir, f), "utf8") })).map((c) => ({ ...c, tpl: extractBriefTemplate(c.md) })).filter((c): c is typeof c & { tpl: string } => !!c.tpl);
  const fullRow = batch({ kode: "TOTL6" });
  it("bagian TEMPLATE BRIEF diekstrak dari kartu terjadwal (B2B tidak punya); baris petunjuk tidak ikut; withoutBriefTemplate mengganti isinya", () => {
    expect(withBrief.map((c) => c.f)).toContain("kartu-HR.md");
    expect(cards.length - withBrief.length).toBeLessThanOrEqual(2);
    for (const c of withBrief) {
      expect(c.tpl, c.f).not.toMatch(/Baris yang nilainya kosong/);
      expect(c.tpl, c.f).not.toMatch(/^={5,}/m);
      const stripped = withoutBriefTemplate(c.md);
      expect(stripped, c.f).toContain("template brief disusun oleh sistem");
      expect(stripped.length, c.f).toBeLessThan(c.md.length);
    }
    expect(extractBriefTemplate("tanpa bagian itu")).toBeNull();
    expect(extractBriefTemplate(null)).toBeNull();
    expect(withoutBriefTemplate("tanpa bagian itu")).toBe("tanpa bagian itu");
  });
  it("template yang hanya memakai kolom jadwal: dirender dari baris lengkap, lolos aturan isi + nilai persis, dan nominal berasal dari baris", () => {
    const rendered: string[] = [];
    for (const { f, tpl } of withBrief) {
      const r = renderBrief(tpl, fullRow);
      if (!r.ok) continue;
      rendered.push(f);
      expect(guardComposed(r.text, scopeOf([row()])), f).toEqual({ ok: true });
      expect(guardComposed(r.text, scopeOf([row()], false)).ok === false || !/Rp\s?\d|https?:/.test(r.text), `${f}: tanpa nilai sah, nominal/URL pada brief harus ditolak`).toBe(true);
    }
    expect(rendered).toContain("kartu-HR.md");
    expect(rendered.length).toBeGreaterThanOrEqual(withBrief.length - 2);
  });
  it("BATAS YANG DIKETAHUI (dicatat di ADR-0023): template yang memakai {jumlah unit dari bagian 2} (kartu TOT) tidak dapat dirender kode ⇒ gagal ⇒ eskalasi, bukan menebak", () => {
    const tot = withBrief.find((c) => c.f === "kartu-TOT.md");
    expect(tot).toBeTruthy();
    expect(renderBrief(tot!.tpl, fullRow)).toMatchObject({ ok: false, reason: expect.stringMatching(/^kolom_tidak_dikenal:jumlah unit/) });
  });
  it("kondisi menurut KODE: {TOTL6: \"…\"} hanya untuk baris ber-KODE itu", () => {
    expect(renderBrief('Materi {TOTL6: "plus bonus"} selesai', batch({ kode: "TOTL6" }))).toEqual({ ok: true, text: "Materi plus bonus selesai" });
    expect(renderBrief('Materi {TOTL6: "plus bonus"} selesai', batch({ kode: "TOTL4" }))).toEqual({ ok: true, text: "Materi  selesai" });
  });
});

describe("@tahap-4 pickRelevantCards: teks kartu penuh hanya untuk kartu relevan (kontrol biaya token)", () => {
  const c = (id: string, nama: string, kode: string[]) => ({ cardId: id, versionNo: 1, kode, nama, kategori: null, mode: null, lokasi: null, persyaratan: null, brief: null, alur: null, priceRule: null, sourceText: "x" });
  const cards = [c("1", "Diklat dan Sertifikasi BNSP HR Staf SDM", ["HR"]), c("2", "HACCP dapur", ["HACCP"]), c("3", "Pengelola HACCP perorangan", ["PHACCP"]), c("4", "TOT Metodologi Pelatihan", ["TOTL3", "TOTL4"]), c("5", "Service Excellence", ["SE"])];
  it("kode disebut utuh menang; kata khas nama kartu ikut; tanpa kecocokan ⇒ kosong; satu kartu selalu relevan; maks. 3", () => {
    expect(pickRelevantCards(cards, "mau tanya HR dong").map((x) => x.cardId)).toEqual(["1"]);
    expect(pickRelevantCards(cards, "ada pelatihan service excellence?").map((x) => x.cardId)).toEqual(["5"]);
    expect(pickRelevantCards(cards, "haccp berapa?").map((x) => x.cardId).sort()).toEqual(["2", "3"]);
    expect(pickRelevantCards(cards, "selamat pagi")).toEqual([]);
    expect(pickRelevantCards([cards[0]!], "apa saja")).toHaveLength(1);
    expect(pickRelevantCards(cards, "hr haccp tot service excellence").length).toBeLessThanOrEqual(3);
  });
});
