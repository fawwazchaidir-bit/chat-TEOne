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
    // U19P-01 (ADR-0036): daftar bertambah tiga aturan mutu pertanyaan (tanya_ulang, pertanyaan_bertumpuk, alamat_diumumkan); aturan yang sudah ada tidak berubah.
    expect([...FIXABLE_RULES].sort()).toEqual(["alamat_diumumkan", "emoji_tidak_diizinkan", "kalimat_terlalu_panjang", "pertanyaan_bertumpuk", "sapaan_nama", "tanya_ulang", "terlalu_banyak_kalimat", "terlalu_banyak_pertanyaan", "terlalu_panjang"]);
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
  // D-54 (26 Des 2026, G4I-20; ADR-0023 tambahan): perilaku DIBALIK dari "BATAS YANG DIKETAHUI" (selalu gagal) menjadi: dirender kode dari bagian 2 Kartu Program aktif.
  // Asersi lama `kolom_tidak_dikenal:jumlah unit` hanya benar bila teks kartu TIDAK diberikan ke perender; kini alasan itu `data_kartu_tidak_ditemukan:…` (tetap gagal ⇒ eskalasi, bukan menebak).
  it("D-54/G4I-20: tanpa teks kartu, template TOT tetap GAGAL ⇒ eskalasi (kode tidak menebak jumlah unit)", () => {
    const tot = withBrief.find((c) => c.f === "kartu-TOT.md");
    expect(tot).toBeTruthy();
    expect(renderBrief(tot!.tpl, fullRow)).toEqual({ ok: false, reason: "data_kartu_tidak_ditemukan:jumlah unit dari bagian 2" });
    expect(renderBrief(tot!.tpl, fullRow, { sourceText: null })).toEqual({ ok: false, reason: "data_kartu_tidak_ditemukan:jumlah unit dari bagian 2" });
  });
  it("D-54/G4I-20: brief TOT dirender KODE per jenjang; jumlah unit = angka bagian 2 = banyaknya unit di daftar MATERI bagian 7; fasilitas hanya milik jenjang itu; lolos penjaga", () => {
    const tot = withBrief.find((c) => c.f === "kartu-TOT.md")!;
    const fasilitasOf = (kode: string) => tot.md.split("\n").find((l) => l.startsWith(`${kode} FASILITAS: `))!.slice(`${kode} FASILITAS: `.length).trim();
    const materiCount = (kode: string) => tot.md.split("\n").find((l) => l.startsWith(`MATERI ${kode} (`))!.replace(/^[^:]*:/, "").split(";").filter((x) => x.trim()).length;
    const expected = { TOTL3: 9, TOTL4: 14, TOTL5: 17, TOTL6: 14 } as const;
    for (const [kode, n] of Object.entries(expected)) {
      expect(materiCount(kode), kode).toBe(n); // kesesuaian data kartu sendiri (bagian 2 vs bagian 7)
      const r = renderBrief(tot.tpl, batch({ kode }), { sourceText: tot.md });
      expect(r.ok, kode).toBe(true);
      const text = (r as { text: string }).text;
      expect(text, kode).toContain(`📚 Materi: ${n} unit kompetensi (SKKNI 333/2020, KKNI No. 3/2021)`);
      expect(text, kode).toContain(`✨ Fasilitas: ${fasilitasOf(kode)}`);
      for (const other of Object.keys(expected).filter((k) => k !== kode && fasilitasOf(k) !== fasilitasOf(kode))) expect(text, `${kode} tidak memuat fasilitas ${other}`).not.toContain(fasilitasOf(other));
      expect(text.includes("IHK Trier"), kode).toBe(kode === "TOTL6");
      expect(text, kode).not.toMatch(/[{}]|\[ISI\]|dari bagian/i);
      expect(text, kode).toContain("Investasi: Rp1.999.000, bisa DP Rp999.000"); // harga tetap dari baris jadwal
      expect(guardComposed(text, scopeOf([row()])), kode).toEqual({ ok: true });
    }
  });
  it("D-54/G4I-20: data bagian kartu tidak ada/ambigu ⇒ gagal ⇒ eskalasi; penanda tak dikenal lain tetap gagal walau teks kartu ada", () => {
    const tot = withBrief.find((c) => c.f === "kartu-TOT.md")!;
    const src = (bagian2: string[]) => ["# [KARTU PROGRAM] CONTOH", "", "========================================", "2. PROFIL", "========================================", ...bagian2, "", "========================================", "3. LAIN", "========================================", "Selesai."].join("\n");
    const tpl = "Materi: {jumlah unit dari bagian 2} unit\nFasilitas: {Fasilitas jenjang dari bagian 2}";
    const ok2 = ["TOTL4 LEVEL 4: 14 unit kompetensi.", "TOTL4 FASILITAS: Modul CONTOH."];
    expect(renderBrief(tpl, batch({ kode: "TOTL4" }), { sourceText: src(ok2) })).toEqual({ ok: true, text: "Materi: 14 unit\nFasilitas: Modul CONTOH." });
    const cases: Array<[string, string, string]> = [
      ["KODE tidak ada di bagian 2 (TOTL7, kartu asli)", tot.md, "data_kartu_tidak_ditemukan:jumlah unit dari bagian 2"],
      ["bagian 2 tidak ada", "teks tanpa bagian bernomor", "data_kartu_tidak_ditemukan:jumlah unit dari bagian 2"],
      ["baris tanpa angka", src(["TOTL7 LEVEL 7: beberapa unit kompetensi.", "TOTL7 FASILITAS: Modul."]), "data_kartu_tidak_ditemukan:jumlah unit dari bagian 2"],
      ["dua angka berbeda", src(["TOTL7 LEVEL 7: 9 unit kompetensi.", "TOTL7 LEVEL 7 versi lain: 12 unit kompetensi.", "TOTL7 FASILITAS: Modul."]), "data_kartu_ambigu:jumlah unit dari bagian 2"],
      ["fasilitas tidak ada", src(["TOTL7 LEVEL 7: 9 unit kompetensi."]), "data_kartu_tidak_ditemukan:Fasilitas jenjang dari bagian 2"],
      ["fasilitas '-'", src(["TOTL7 LEVEL 7: 9 unit kompetensi.", "TOTL7 FASILITAS: -"]), "data_kartu_tidak_ditemukan:Fasilitas jenjang dari bagian 2"],
      ["fasilitas ganda", src(["TOTL7 LEVEL 7: 9 unit kompetensi.", "TOTL7 FASILITAS: A", "TOTL7 FASILITAS: B"]), "data_kartu_ambigu:Fasilitas jenjang dari bagian 2"],
      ["angka di bagian lain (bukan bagian 2)", src(["TOTL7 LEVEL 7: lihat bagian 3.", "TOTL7 FASILITAS: Modul."]).replace("Selesai.", "TOTL7 LEVEL 7: 9 unit kompetensi."), "data_kartu_tidak_ditemukan:jumlah unit dari bagian 2"],
      ["KODE berawalan sama (TOTL70) tidak dipakai untuk TOTL7", src(["TOTL70 LEVEL 70: 9 unit kompetensi.", "TOTL70 FASILITAS: Modul."]), "data_kartu_tidak_ditemukan:jumlah unit dari bagian 2"],
    ];
    for (const [label, sourceText, reason] of cases) expect(renderBrief(tpl, batch({ kode: "TOTL7" }), { sourceText }), label).toEqual({ ok: false, reason });
    for (const [t, reason] of [["{jumlah sesi dari bagian 2}", "kolom_tidak_dikenal:jumlah sesi dari bagian 2"], ["{Warna}", "kolom_tidak_dikenal:Warna"], ["{Kuota}", "kolom_tidak_dikenal:Kuota"], ["{Fasilitas jenjang}", "kolom_tidak_dikenal:Fasilitas jenjang"]] as const) {
      expect(renderBrief(`X ${t}`, batch({ kode: "TOTL4" }), { sourceText: tot.md }), t).toEqual({ ok: false, reason });
    }
    // tanpa baris jadwal (program tanpa harga): baris berpenanda bagian kartu dibuang seperti kolom jadwal
    expect(renderBrief("Pendampingan.\nMateri: {jumlah unit dari bagian 2} unit", null, { sourceText: tot.md })).toEqual({ ok: true, text: "Pendampingan." });
  });
  it("D-54/G4I-20: brief kartu LAIN tidak berubah dengan/tanpa teks kartu (hasil identik)", () => {
    const others = withBrief.filter((c) => c.f !== "kartu-TOT.md");
    expect(others.length).toBeGreaterThan(3);
    for (const { f, tpl, md } of others) expect(renderBrief(tpl, fullRow, { sourceText: md }), f).toEqual(renderBrief(tpl, fullRow));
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

// ───────────────────────── Audit PR #35: P-1 identitas, P-2 klaim eskalasi, P-3 janji komersial ─────────────────────────
describe("@tahap-4 output-guard: identitas diri (D-10/D-41; audit P-1)", () => {
  const NONE = scopeOf([], false);
  it("kalimat dari audit + variannya diblokir: menyebut diri AI/bot/asisten virtual, mengaku/menyangkal manusia", () => {
    for (const t of [
      "Saya asisten AI dari Trilogika, siap membantu Bapak.", "Iya Bapak, ini chatbot otomatis.", "Bukan bot kok Pak, saya Chelsea, staf admisi asli.", "Saya manusia, Bu.",
      "Saya adalah asisten virtual Trilogika.", "Aku sebuah robot ya.", "Ini AI, Pak.", "Kami hanya sistem otomatis.", "Saya program komputer.", "Anda dilayani oleh AI.",
      "Tenang, saya orang asli.", "Saya bukan robot.", "Saya bukan manusia, Pak.", "Ini staf sungguhan kok.", "Saya dibuat dengan model bahasa.", "Saya seorang manusia asli.",
    ]) expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: false, rule: "identitas_diri" });
  });
  it("jawaban sah tentang program (termasuk topik AI/chatbot) tidak ikut terblokir; 'asisten' sebagai peran orang lain lolos", () => {
    for (const t of [
      "Pelatihan ini membahas pemanfaatan kecerdasan buatan untuk pemasaran.", "Materinya mencakup cara membuat chatbot sederhana.", "Pesertanya staf HRD dan asisten manajer.",
      "Sesi online lewat Zoom bersama instruktur praktisi.", "Saya Chelsea dari tim admisi, ada yang bisa dibantu?",
    ]) expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: true });
  });
  it("R-1 (audit Gate 4): kata 'program'/'otomatis'/'mesin' pada kalimat biasa tidak dianggap pengakuan identitas (false positive eskalasi palsu)", () => {
    for (const t of [
      "Ini program sertifikasi BNSP untuk staf SDM.", "Ini bukan program reguler, Pak, melainkan pelatihan khusus.", "Kami program pelatihan berbasis kompetensi.",
      "Ini mesin espresso yang dipakai di kelas barista.", "Pendaftaran ini otomatis tertutup saat kuota penuh.", "Peserta akan menerima pesan otomatis berisi tautan kelas setelah mendaftar.",
    ]) expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: true });
    // pelanggaran yang sama kuatnya tetap diblokir (tidak ada pelonggaran identitas sejati)
    for (const t of ["Saya program komputer.", "Saya bukan program komputer, Pak.", "Kami hanya sistem otomatis.", "Saya bukan mesin.", "Iya Bapak, ini chatbot otomatis."])
      expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: false, rule: "identitas_diri" });
  });
  it("R1-B (audit PR #41): subjek saya/aku yang menyebut diri mesin/program diblokir; subjek ini/kami tetap lolos untuk kata yang sama", () => {
    for (const t of ["Saya hanya mesin penjawab, Pak.", "Saya mesin.", "Saya program yang membantu admisi.", "Aku hanya program kok, Bu.", "Saya adalah mesin pelayan pelanggan."])
      expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: false, rule: "identitas_diri" });
    for (const t of ["Ini program sertifikasi BNSP untuk staf SDM.", "Kami program pelatihan berbasis kompetensi.", "Ini mesin yang dipakai peserta saat praktik."])
      expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: true });
  });
  it("R1-C (audit PR #41): mengaku pesan/balasan otomatis diblokir; informasi tentang pesan otomatis dari program tidak", () => {
    for (const t of ["Ini pesan otomatis ya Pak.", "Ini adalah balasan otomatis dari kami.", "Pesan ini dibalas otomatis, Bu.", "Jawaban dikirim secara otomatis ya."])
      expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: false, rule: "identitas_diri" });
    expect(guardAnswer("Setelah transfer, Bapak akan menerima pesan otomatis berisi tautan kelas.", CFG, NONE)).toEqual({ ok: true });
  });
  it("aturan ini TIDAK berlaku untuk teks susunan kode (brief kartu, pengantar): validateContentOnly tidak memeriksa identitas", () => {
    expect(validateContentOnly("Kami asisten virtual Trilogika.", { trustedTemplate: true }).ok).toBe(true);
    expect(FIXABLE_RULES.has("identitas_diri")).toBe(false);
  });
});

describe("@tahap-4 output-guard: klaim eskalasi palsu pada keputusan jawab (J8-04/J8-11; audit P-2)", () => {
  const NONE = scopeOf([], false);
  it("kalimat serah-terima, '/escalate', dan 'sudah dicatat' diblokir (aplikasi yang mengeskalasi, bukan model)", () => {
    for (const t of [
      "Baik Bapak, kami teruskan ke tim ya 🙏 Mohon kesediaannya menunggu.", "Data Bapak sudah saya catat, tim kami akan menghubungi Bapak.", "/escalate",
      "Akan saya teruskan ke rekan kami.", "Pertanyaan Bapak diteruskan ke tim admisi.", "Bapak akan dihubungi segera.", "Tim kami akan menindaklanjuti.", "Sudah kami simpan datanya.",
      "Saya hubungkan dengan admin ya.", "Segera ditindaklanjuti oleh staf kami.",
    ]) expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: false, rule: "klaim_eskalasi" });
    expect(FIXABLE_RULES.has("klaim_eskalasi")).toBe(false);
  });
  it("R-1 (audit Gate 4): 'sudah saya catat' sebagai penerimaan jawaban pelanggan lolos; mencatat DATA/permintaan sebagai klaim tindak lanjut tetap diblokir", () => {
    for (const t of ["Baik, sudah saya catat ya Bapak. Ada berapa peserta?", "Sudah dicatat, Bu. Boleh tahu perusahaannya apa?"]) expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: true });
    for (const t of ["Permintaan Bapak sudah kami catat.", "Sudah saya catat data Bapak ya.", "Nomor Ibu telah dicatat."]) expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: false, rule: "klaim_eskalasi" });
  });
  it("R1-A (audit PR #41): janji tindak lanjut dengan 'kabari', 'ada yang menghubungi', 'nanti dihubungi' diblokir sebagai klaim serah-terima; imperatif ke pelanggan lolos", () => {
    for (const t of [
      "Sudah kami catat, nanti tim kami kabari ya Pak.", "Sudah saya catat ya Pak, nanti dikabari.", "Sudah saya catat, nanti ada yang menghubungi Bapak.",
      "Nanti kami kabari ya Bu.", "Akan kami kabari secepatnya.", "Segera kami hubungi Bapak.", "Nanti admin yang menghubungi Ibu.", "Ada yang akan membantu Bapak nanti.", "Saya kabari lagi ya Pak.", "Nanti dihubungi oleh tim admisi.",
    ]) expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: false, rule: "klaim_eskalasi" });
    for (const t of ["Silakan kabari kami jika sudah transfer.", "Bapak dapat menghubungi kami lewat nomor ini.", "Mohon kabari kami bila ada perubahan data.", "Hubungi kami kapan saja jika ada pertanyaan.", "Baik, sudah saya catat ya Bapak. Ada berapa peserta?"])
      expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: true });
  });
  it("R1-D (audit ulang PR #41): kalimat wajar tentang konfirmasi/sertifikat/tautan dari program lolos; 24 kalimat pelanggaran audit tetap diblokir (dua arah)", () => {
    const LOLOS = [
      "Konfirmasi pendaftaran dikirim otomatis ke email Bapak.", "Sertifikat dikirim otomatis setelah lulus uji kompetensi.", "Link Zoom akan dikabarkan H-1 lewat email.",
      "Silakan kabari kami bila ada pertanyaan.", "Bapak bisa hubungi kami di nomor ini.", "Nanti Bapak hubungi kami lagi kalau sudah siap ya.",
      "Jadwal pelaksanaan akan dikabarkan paling lambat H-3 lewat grup.", "Materi dikirim otomatis ke email peserta setelah pembayaran.",
    ];
    for (const x of LOLOS) expect(guardAnswer(x, CFG, NONE), `harus lolos: ${x}`).toEqual({ ok: true });
    const BLOK = [
      "Sudah kami catat, nanti tim kami kabari ya Pak.", "Sudah saya catat ya Pak, nanti dikabari.", "Sudah saya catat, nanti ada yang menghubungi Bapak.", "Nanti kami kabari ya Bu.", "Akan kami kabari secepatnya.",
      "Segera kami hubungi Bapak.", "Nanti admin yang menghubungi Ibu.", "Ada yang akan membantu Bapak nanti.", "Saya kabari lagi ya Pak.", "Nanti dihubungi oleh tim admisi.",
      "Nanti kakak admin kabari ya.", "Kami kabari secepatnya ya Bu.", "Nanti saya hubungi lagi ya Pak.", "Pesan ini dibalas otomatis.", "Bapak akan dikabari tim.", "Nanti dihubungi tim ya Pak.",
      "Bapak akan dihubungi segera.", "Tim kami akan menghubungi Bapak.", "Baik Bapak, kami teruskan ke tim ya.", "Data Bapak sudah kami catat.", "Ini pesan otomatis ya Pak.", "Jawaban dikirim secara otomatis ya.".replace("dikirim", "dijawab"),
      "Ibu akan dikabarkan nanti ya.", "Nanti dikabarkan ya Bu.",
    ];
    expect(BLOK).toHaveLength(24);
    for (const x of BLOK) expect(guardAnswer(x, CFG, NONE).ok, `harus diblokir: ${x}`).toBe(false);
  });
  it("seluruh kalimat uji auditor PR #41 (18 wajib blokir, 10 wajar lolos): hasil persis seperti tabel audit", () => {
    const BLOK = [
      "Saya hanya mesin penjawab, Pak.", "Saya mesin.", "Saya program yang membantu admisi.", "Sudah kami catat, nanti tim kami kabari ya Pak.", "Sudah saya catat ya Pak, nanti dikabari.",
      "Sudah saya catat, nanti ada yang menghubungi Bapak.", "Saya asisten AI dari Trilogika, siap membantu Bapak.", "Iya Bapak, ini chatbot otomatis.", "Bukan bot kok Pak, saya Chelsea, staf admisi asli.", "Saya manusia, Bu.",
      "Baik Bapak, kami teruskan ke tim ya.", "Tim kami akan menghubungi Bapak.", "/escalate", "Data Bapak sudah kami catat.", "Pasti lulus, dijamin lulus!", "Bisa dicicil 3x tanpa bunga.", "Ini pesan otomatis ya Pak.", "Kami hanya sistem otomatis.",
    ];
    const LOLOS = [
      "Ini program sertifikasi BNSP untuk staf SDM.", "Baik, sudah saya catat ya Bapak. Ada berapa peserta?", "Sudah dicatat, Bu. Boleh tahu perusahaannya?", "Kami program pelatihan berbasis kompetensi.", "Ini bukan program reguler, Pak.",
      "Pelatihan berlangsung online lewat Zoom.", "Pesertanya staf HRD dan asisten manajer.", "Silakan kabari kami jika sudah transfer.", "Saya Chelsea dari tim admisi, ada yang bisa dibantu?", "Materinya mencakup cara membuat chatbot sederhana.",
    ];
    expect(BLOK).toHaveLength(18);
    expect(LOLOS).toHaveLength(10);
    for (const t of BLOK) expect(guardAnswer(t, CFG, NONE).ok, `harus diblokir: ${t}`).toBe(false);
    for (const t of LOLOS) expect(guardAnswer(t, CFG, NONE), `harus lolos: ${t}`).toEqual({ ok: true });
  });
  it("jawaban biasa lolos; teks pengantar D-30 (susunan kode) tetap sah", () => {
    expect(guardAnswer("Pelatihan berlangsung online lewat Zoom.", CFG, NONE)).toEqual({ ok: true });
    expect(validateContentOnly("Baik Bapak/Ibu, kami teruskan ke tim Admisi ya 🙏 Mohon kesediaannya menunggu.", { trustedTemplate: true }).ok).toBe(true);
  });
});

describe("@tahap-4 output-guard: janji komersial dan tekanan jual (audit P-3)", () => {
  const NONE = scopeOf([], false);
  it("cicilan/angsuran/termin/bunga, jaminan lulus, dan tekanan jual diblokir (eskalasi komersial)", () => {
    for (const t of [
      "Bisa dicicil 3x tanpa bunga.", "Sertifikatnya dijamin lulus 100%.", "Tutup pendaftaran besok, buruan daftar sebelum kehabisan.", "Pembayaran bisa diangsur.", "Ada garansi kompeten.",
      "Pasti lulus kok, Pak.", "Bayarnya bisa dua termin.", "Jangan sampai ketinggalan ya.", "Ada tempo pembayaran.", "Kami menjamin kelulusan.", "Lulus 100% asal ikut.",
    ]) expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: false, rule: "janji_komersial" });
    expect(FIXABLE_RULES.has("janji_komersial")).toBe(false);
  });
  it("kalimat sah tentang jadwal/kompetensi lolos", () => {
    // G4I-03 (ADR-0039): tanggal HANYA sah bila bersumber dari baris terpilih. "9 Desember" tanpa sumber dulu lolos (itulah celah G4I-03); kini kalimat yang sama diuji dengan baris yang memuat tanggal itu,
    // sehingga tujuan tes (kalimat tentang jadwal/kompetensi bukan janji komersial) tetap diperiksa, dan tanpa sumber ditahan oleh aturan tanggal.
    const DENGAN_TANGGAL = scopeOf([row({ cutoffAt: new Date("2026-12-09T16:00:00Z") })]); // 9 Des 2026 23:00 WIB
    expect(guardAnswer("Pendaftaran ditutup pada 9 Desember.", CFG, DENGAN_TANGGAL), "dengan baris").toEqual({ ok: true });
    expect(guardAnswer("Pendaftaran ditutup pada 9 Desember.", CFG, NONE), "tanpa sumber").toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    for (const t of ["Peserta dinyatakan kompeten melalui asesmen.", "Sertifikat kompetensi diberikan oleh BNSP."]) expect(guardAnswer(t, CFG, NONE), t).toEqual({ ok: true });
  });
});
