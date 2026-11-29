/**
 * @tahap-4 pengurai kartu `.md` dan CSV JADWAL AKTIF (fungsi murni; tanpa database). Fixture sintetis ("CONTOH"), meniru BENTUK format pemilik (J0-08).
 */
import { describe, expect, it } from "vitest";
import { JADWAL_HEADER, MAX_CSV_ROWS, parseCardMd, parseCsv, parseIdDate, todayWib, validateJadwalRecords } from "@/modules/program-cards";

const card = (o: { head?: string; version?: string; body?: string } = {}) =>
  `${o.head ?? "# [KARTU PROGRAM] CONTOH-A — Program Fiktif A"}\n\n` +
  `Kode program: CONTOH-A | Tipe: TERJADWAL | Aturan harga: LANGSUNG\n${o.version ?? "Versi 2.1 | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2027 | Pemilik: Tim Uji"}\n\n${o.body ?? "Isi fiktif.\n"}`;
const NOW = new Date("2026-11-29T12:00:00Z");

describe("@tahap-4 parseIdDate / todayWib", () => {
  it("bulan Indonesia (penuh dan singkatan) → ISO; tanggal kalender yang tidak ada atau bulan tak dikenal → null (bukan tebakan)", () => {
    expect(parseIdDate("29 Nov 2026")).toBe("2026-11-29");
    expect(parseIdDate("29 November 2026")).toBe("2026-11-29");
    expect(parseIdDate("29 Mei 2027")).toBe("2027-05-29");
    expect(parseIdDate("5 Agu 2026")).toBe("2026-08-05");
    expect(parseIdDate("5 Agustus 2026")).toBe("2026-08-05");
    expect(parseIdDate("29 Februari 2028")).toBe("2028-02-29");
    for (const bad of ["29 Februari 2027", "31 April 2027", "0 Jan 2027", "32 Jan 2027", "5 Foo 2027", "kemarin", "", null, undefined]) expect(parseIdDate(bad as string | null | undefined), String(bad)).toBeNull();
  });
  it("hari ini mengikuti WIB (UTC+7), bukan UTC: 17:00 UTC sudah esok hari di Jakarta", () => {
    expect(todayWib(new Date("2026-12-31T16:59:59Z"))).toBe("2026-12-31");
    expect(todayWib(new Date("2026-12-31T17:00:00Z"))).toBe("2027-01-01");
  });
});

describe("@tahap-4 parseCardMd: metadata wajib tidak ditebak", () => {
  it("kartu sah → kode kartu, nama, tipe, aturan harga, versi, tanggal diperbarui dan tinjau ulang, KODE", () => {
    const r = parseCardMd(card(), { now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.card).toMatchObject({ kind: "program", code: "CONTOH-A", name: "Program Fiktif A", programType: "TERJADWAL", priceRule: "LANGSUNG", codes: ["CONTOH-A"], sourceVersion: "2.1", sourceUpdatedOn: "2026-11-29", reviewDueOn: "2027-05-29", placeholderCount: 0 });
    expect(r.warnings).toEqual([]);
  });

  it("kartu multi-KODE: koma di dalam kurung tidak memecah; KODE ganda (huruf berbeda) dilebur; kode kartu boleh tidak ada dalam daftar KODE (TOT → TOTL3…)", () => {
    const text = "# [KARTU PROGRAM] CONTOH-TOT — TOT Fiktif\n\nKode program: CONTOHL3 (Level 3, Instruktur Junior), CONTOHL4 (Level 4, Instruktur), contohl3\nTipe: TERJADWAL | Aturan harga: GERBANG SYARAT\nVersi 4.0 | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2027 | Pemilik: Tim Uji\n";
    const r = parseCardMd(text, { now: NOW });
    expect(r.ok && r.card).toMatchObject({ code: "CONTOH-TOT", codes: ["CONTOHL3", "CONTOHL4"], priceRule: "GERBANG_SYARAT" });
  });

  it("SESUAI PERMINTAAN + TANPA HARGA dan kartu Job 2 (tanpa KODE dan tanpa aturan harga)", () => {
    const sp = parseCardMd("# [KARTU PROGRAM] CONTOH-H — Program Sesuai Permintaan\n\nKode program: CONTOH-H | Tipe: SESUAI PERMINTAAN | Aturan harga: TANPA HARGA\nVersi 2.0 | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2027 | Pemilik: Tim Uji\n", { now: NOW });
    expect(sp.ok && sp.card).toMatchObject({ programType: "SESUAI_PERMINTAAN", priceRule: "TANPA_HARGA" });
    const job = parseCardMd("# [KARTU JOB 2] CONTOH-B2B — In House Fiktif\n\nVersi 2.0 | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2027 | Pemilik: Tim Uji\n", { now: NOW });
    expect(job.ok && job.card).toMatchObject({ kind: "job", code: "CONTOH-B2B", programType: "JOB_B2B", priceRule: null, codes: [] });
  });

  it("DITOLAK dengan alasan (bukan ditebak): bukan kartu, tipe/aturan/kode tidak dikenal, baris wajib hilang, kosong, terlalu besar", () => {
    const cases: [string, string, RegExp][] = [
      ["bukan kartu", "Halo dunia\nKode program: X1 | Tipe: TERJADWAL | Aturan harga: LANGSUNG", /Baris judul/],
      ["tipe", card().replace("TERJADWAL", "REGULER"), /Tipe "REGULER"/],
      ["tanpa Tipe", card().replace(" | Tipe: TERJADWAL", ""), /Tipe/],
      ["aturan", card().replace("LANGSUNG", "GRATIS"), /Aturan harga "GRATIS"/],
      ["tanpa aturan harga", card().replace(" | Aturan harga: LANGSUNG", ""), /Aturan harga/],
      ["KODE tak sah", card().replace("Kode program: CONTOH-A", "Kode program: A"), /KODE program/],
      ["tanpa Kode program", card().replace(/Kode program:[^\n]*\n/, ""), /Kode program/],
      ["kode kartu tak sah", card({ head: "# [KARTU PROGRAM] A — Fiktif" }), /Kode kartu/],
      ["kosong", "   \n", /kosong/],
      ["terlalu besar", card({ body: "x".repeat(300_001) }), /melebihi/],
    ];
    for (const [name, text, re] of cases) {
      const r = parseCardMd(text, { now: NOW });
      expect(r.ok, name).toBe(false);
      if (!r.ok) expect(r.errors.join(" "), name).toMatch(re);
    }
  });

  it("peringatan (bukan penolakan): tinjau ulang lewat/hilang/tak terbaca, kerangka, [ISI], harga+tanggal pada kartu (D-25), janji waktu (J8-11), versi hilang", () => {
    const late = parseCardMd(card({ version: "Versi 1.0 (kerangka, fakta perlu dilengkapi) | Diperbarui 29 Nov 2026 | Tinjau ulang 1 Jan 2026 | Pemilik: Tim Uji", body: "- [ISI]\n- [isi ]\n- Biaya Rp1.500.000 dan mulai 5 Desember 2026.\n- Eskalasi maksimal 2 jam kerja.\n" }), { now: NOW });
    expect(late.ok).toBe(true);
    const w = (late.warnings).join(" | ");
    for (const frag of ["sudah lewat", "kerangka", "2 kemunculan [ISI]", "1 harga dan 1 tanggal", "janji waktu"]) expect(w, frag).toContain(frag);
    const noReview = parseCardMd(card({ version: "Versi 1.0 | Diperbarui 29 Nov 2026 | Pemilik: Tim Uji" }), { now: NOW });
    expect(noReview.warnings.join(" ")).toContain("Tinjau ulang\" tidak ada");
    const bad = parseCardMd(card({ version: "Versi 1.0 | Diperbarui 31 Februari 2026 | Tinjau ulang kapan-kapan | Pemilik: Tim Uji" }), { now: NOW });
    expect(bad.warnings.join(" ")).toContain("tidak terbaca");
    const noVersion = parseCardMd(card({ version: "Pemilik: Tim Uji" }), { now: NOW });
    expect(noVersion.ok && noVersion.card.sourceVersion).toBeNull();
    expect(noVersion.warnings.join(" ")).toContain("Versi");
    // tanggal tinjau tepat hari ini WIB belum "lewat"
    const today = parseCardMd(card({ version: "Versi 1.0 | Diperbarui 1 Jan 2026 | Tinjau ulang 29 Nov 2026 | Pemilik: Tim Uji" }), { now: NOW });
    expect(today.warnings.join(" ")).not.toContain("sudah lewat");
  });

  it("karakter tak terlihat (BOM, lebar-nol, penanda arah) dibuang dari isi sumber; CRLF dinormalkan", () => {
    const hidden = [0xfeff, 0x200b, 0x202e].map((c) => String.fromCodePoint(c)).join("");
    const r = parseCardMd(hidden + card({ body: `Isi${hidden} fiktif.\nBaris dua.\n` }).replace(/\n/g, "\r\n"), { now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.card.text).toContain("Isi fiktif.\nBaris dua.");
    expect(r.card.text).not.toMatch(/\r/);
    for (const c of [0xfeff, 0x200b, 0x202e]) expect(r.card.text.includes(String.fromCodePoint(c)), `U+${c.toString(16)}`).toBe(false);
  });
});

// ───────────── CSV ─────────────
const cols = JADWAL_HEADER.split(",");
const row = (o: Record<string, string> = {}) => {
  const base: Record<string, string> = { KODE: "CONTOH-A", "Kode batch": "B-1", Status: "Buka", "Cut-off": "2099-01-15 23:59 WIB", Investasi: "Rp1.000.000", DP: "Rp500.000", "Link pendaftaran": "https://contoh.invalid/daftar", "Tanggal diklat": "20–21 Jan 2099", ...o };
  return cols.map((c) => base[c] ?? "").join(",");
};

describe("@tahap-4 parseCsv", () => {
  it("mengenali koma, titik koma, tab; judul harus PERSIS; BOM dan CRLF aman; baris kosong dilewati; nomor baris sesuai berkas", () => {
    const bom = String.fromCodePoint(0xfeff);
    for (const [d, name] of [[",", "koma"], [";", "titik koma"], ["\t", "tab"]] as const) {
      const text = bom + [cols.join(d), cols.map((c) => (c === "KODE" ? "CONTOH-A" : "")).join(d), "", cols.map((c) => (c === "KODE" ? "CONTOH-B" : "")).join(d)].join("\r\n");
      const r = parseCsv(text);
      expect(r.ok, name).toBe(true);
      if (r.ok) { expect(r.delimiter, name).toBe(d); expect(r.records.map((x) => x.line), name).toEqual([2, 4]); }
    }
    for (const bad of ["", "   ", "KODE,Program\nA,B", JADWAL_HEADER.replace("Kuota", "Kapasitas"), cols.slice(0, 5).join(",")]) expect(parseCsv(bad).ok, bad).toBe(false);
    expect(parseCsv(JADWAL_HEADER + "\n" + "x\n".repeat(MAX_CSV_ROWS + 1)).ok).toBe(false);
  });
  it("sel bertanda kutip: koma, kutip ganda, dan baris baru di dalam sel tidak memecah baris", () => {
    const text = `${JADWAL_HEADER}\n` + `CONTOH-A,B-1,,,,Buka,2099-01-15 23:59 WIB,,,,,,"Rp1.000.000, termasuk ""modul""",,,,,"baris satu\nbaris dua"\nCONTOH-B,B-2,,,,Tutup,,,,,,,,,,,,\n`;
    const r = parseCsv(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.records).toHaveLength(2);
    expect(r.records[0]!.cells[12]).toBe('Rp1.000.000, termasuk "modul"');
    expect(r.records[0]!.cells[17]).toBe("baris satu\nbaris dua");
    expect(r.records[1]!.line).toBe(4); // baris fisik, bukan indeks rekaman
  });
});

describe("@tahap-4 validateJadwalRecords: per baris, tanpa menebak", () => {
  const run = (rows: string[], now = new Date("2026-11-29T00:00:00Z")) => {
    const p = parseCsv([JADWAL_HEADER, ...rows].join("\n"));
    if (!p.ok) throw new Error(p.error);
    return validateJadwalRecords(p.records, now);
  };
  it("baris sah diterima dengan nilai ternormalisasi; sel placeholder → null; CONTOH ditandai sampel", () => {
    const { rows, accepted } = run([row({ "Kode batch": "CONTOH-001", Kuota: "[ISI]", Metode: "-", "Durasi & jam diklat": "", Flyer: "—" })]);
    expect(rows[0]).toMatchObject({ outcome: "diterima", line: 2, reasons: [] });
    expect(accepted[0]).toMatchObject({ kode: "CONTOH-A", batchCode: "CONTOH-001", manualStatus: "buka", quotaText: null, method: null, durationText: null, flyerRef: null, isSample: true, priceText: "Rp1.000.000" });
    expect(accepted[0]!.cutoffAt?.toISOString()).toBe("2099-01-15T16:59:00.000Z");
    expect(rows[0]!.warnings.join(" ")).toContain("CONTOH");
  });
  it("ditolak: KODE kosong/tak sah, status tak dikenal, cut-off salah format, link tidak sah, sel terlalu panjang, jumlah kolom salah", () => {
    const cases: [Record<string, string>, RegExp][] = [
      [{ KODE: "" }, /KODE wajib/], [{ KODE: "X" }, /KODE "X"/], [{ Status: "Ya" }, /Status/], [{ Status: "[ISI]" }, /Status wajib/], [{ "Cut-off": "15-01-2099" }, /Cut-off/],
      [{ "Cut-off": "2099-01-15" }, /Cut-off/], [{ "Link pendaftaran": "https://contoh.invalid" }, /halaman utama/], [{ "Link pendaftaran": "ftp://x.invalid/a" }, /https/],
      [{ Investasi: "R".repeat(301) }, /Investasi/], [{ "Kode batch": "b".repeat(81) }, /Kode batch/], [{ "Catatan internal": "c".repeat(1001) }, /Catatan internal/],
    ];
    for (const [o, re] of cases) {
      const { rows, accepted } = run([row({ "Kode batch": "CASE-1", ...o })]);
      expect(rows[0]!.outcome, JSON.stringify(o)).toBe("ditolak");
      expect(rows[0]!.reasons.join(" "), JSON.stringify(o)).toMatch(re);
      expect(accepted).toHaveLength(0);
    }
    const p = parseCsv(`${JADWAL_HEADER}\nCONTOH-A,B-1,x\n`);
    expect(p.ok).toBe(true);
    if (p.ok) expect(validateJadwalRecords(p.records, new Date()).rows[0]).toMatchObject({ outcome: "ditolak", reasons: [expect.stringContaining("Jumlah kolom 3")] });
  });
  it("duplikat kunci (KODE × Kode batch × Skema × Kota, tanpa membedakan huruf) ditolak pada kemunculan kedua; skema/kota berbeda = baris berbeda", () => {
    const { rows } = run([row({ "Kode batch": "D-1" }), row({ KODE: "contoh-a", "Kode batch": "d-1" }), row({ "Kode batch": "D-1", Skema: "Demi Chef" }), row({ "Kode batch": "D-1", Kota: "Jakarta" })]);
    expect(rows.map((r) => r.outcome)).toEqual(["diterima", "ditolak", "diterima", "diterima"]);
    expect(rows[1]!.reasons.join(" ")).toContain("Duplikat dengan baris 2");
  });
  it("peringatan: Buka tanpa cut-off, cut-off sudah lewat, data penawaran belum lengkap; status Tutup tidak diperingatkan", () => {
    const { rows } = run([
      row({ "Kode batch": "W-1", "Cut-off": "" }), row({ "Kode batch": "W-2", "Cut-off": "2020-01-15 23:59 WIB" }),
      row({ "Kode batch": "W-3", Investasi: "", DP: "[ISI]", "Link pendaftaran": "", "Tanggal diklat": "" }), row({ "Kode batch": "W-4", Status: "Tutup", "Cut-off": "", Investasi: "" }),
    ]);
    expect(rows[0]!.warnings.join(" ")).toContain("tanpa cut-off");
    expect(rows[1]!.warnings.join(" ")).toContain("sudah lewat");
    expect(rows[2]!.warnings.join(" ")).toContain("investasi, DP, link pendaftaran, tanggal diklat");
    expect(rows[3]!.warnings.filter((w) => !w.includes("CONTOH"))).toEqual([]); // KODE berawalan CONTOH selalu diberi catatan sampel
    expect(rows.every((r) => r.outcome === "diterima")).toBe(true);
  });
});
