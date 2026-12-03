/**
 * @tahap-4 Pembaca/penulis lembar uji buta (butir 14 / B14-2; D-21, D-33, G4-A05). Murni (tanpa DB/jaringan); semua data SINTETIS. Hasil = TERBUKTI SIMULASI.
 * Dijaga: (1) lembar buta nyata di repository terbaca utuh; (2) kunci jawaban ditolak (nama berkas, judul kolom, nama sheet); (3) masukan tidak tepercaya
 * (zip bomb, terenkripsi, ZIP64, CRC, nama berbahaya, ukuran) ditolak; (4) pengisian hanya mengubah sel isian dan mempertahankan sheet/gaya lain; (5) CSV; (6) tes statis:
 * modul tidak membaca berkas/jaringan/DB/provider sendiri.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LIMITS, TestsetError, assertNotKeyFileName, fillBlindSheet, isKeyTitle, parseBlindSheet } from "@/modules/ai-testset";
import { readZip, writeZip, type ZipEntry } from "@/modules/ai-testset/zip";
import { patchSheetXml } from "@/modules/ai-testset/xlsx";

const root = path.resolve(import.meta.dirname, "../..");
const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const code = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof TestsetError) return e.code; throw e; } return "TIDAK_MELEMPAR"; };

// ───────────────────────── pembangun xlsx sintetis ─────────────────────────
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
type C = string | { n: number } | { s: number } | { rich: string[] } | null;
function sheetXml(rows: Array<{ r: number; cells: Array<{ c: string; v: C; style?: number }> }>) {
  const body = rows.map(({ r, cells }) => `<row r="${r}">${cells.map(({ c, v, style }) => {
    const s = style !== undefined ? ` s="${style}"` : "";
    if (v === null) return `<c r="${c}${r}"${s} t="inlineStr"></c>`;
    if (typeof v === "string") return `<c r="${c}${r}"${s} t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
    if ("n" in v) return `<c r="${c}${r}"${s}><v>${v.n}</v></c>`;
    if ("s" in v) return `<c r="${c}${r}"${s} t="s"><v>${v.s}</v></c>`;
    return `<c r="${c}${r}"${s} t="inlineStr"><is>${v.rich.map((t) => `<r><t>${esc(t)}</t></r>`).join("")}</is></c>`;
  }).join("")}</row>`).join("");
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:H9"/><sheetData>${body}</sheetData></worksheet>`;
}
const HDR = ["ID", "Paket_jadwal", "Riwayat_percakapan", "Pesan_pelanggan", "Jawaban_model (salin persis)", "Aksi_model", "Tag_model", "Catatan_pelaksana"];
const COLS = "ABCDEFGH".split("");
const headerRow = (r: number, hdr = HDR) => ({ r, cells: hdr.map((h, i) => ({ c: COLS[i]!, v: h as C })) });
const metaRow = () => ({ r: 1, cells: [{ c: "A", v: "Model:" as C }, { c: "B", v: null as C, style: 4 }, { c: "C", v: "Pengaturan:" as C }, { c: "D", v: null as C, style: 4 }, { c: "E", v: "Tanggal_uji:" as C }, { c: "F", v: null as C, style: 4 }] });
const q = (r: number, id: string, paket: string, riwayat: string, pesan: string) => ({ r, cells: [{ c: "A", v: id as C }, { c: "B", v: paket as C }, { c: "C", v: riwayat as C }, { c: "D", v: pesan as C }, { c: "E", v: null as C, style: 7 }] });

function buildXlsx(o: { lembar?: string; extraSheets?: Array<{ name: string; xml: string }>; shared?: string[]; lembarName?: string; absoluteTarget?: boolean } = {}): Uint8Array {
  const sheets = [{ name: "Petunjuk_Pelaksana", xml: sheetXml([{ r: 1, cells: [{ c: "A", v: "JANGAN berikan file kunci jawaban ke model. Kunci jawaban ada di luar repository." }] }]) },
    { name: o.lembarName ?? "Lembar_Jawaban", xml: o.lembar ?? sheetXml([metaRow(), headerRow(2), q(3, "T-001", "NYATA", "(chat baru)", "Halo kak"), q(4, "T-002", "FIKTIF", "Nama sudah dijawab", "Berapa harga TOTL3?")]) },
    ...(o.extraSheets ?? [])];
  const wb = `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;
  const rels = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="${o.absoluteTarget ? "/xl/" : ""}worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`;
  const entries: ZipEntry[] = [
    { name: "[Content_Types].xml", data: enc("<Types/>") }, { name: "xl/workbook.xml", data: enc(wb) }, { name: "xl/_rels/workbook.xml.rels", data: enc(rels) },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc(s.xml) })), { name: "xl/styles.xml", data: enc("<styleSheet/>") },
  ];
  if (o.shared) entries.push({ name: "xl/sharedStrings.xml", data: enc(`<sst>${o.shared.map((t) => `<si><t>${esc(t)}</t></si>`).join("")}</sst>`) });
  return writeZip(entries);
}
const entryMap = (b: Uint8Array) => new Map(readZip(b).map((e) => [e.name, e.data] as const));

// ───────────────────────── 1. lembar buta nyata di repository ─────────────────────────
describe("@tahap-4 lembar uji buta (B14-2): berkas nyata di repository", () => {
  const f = "docs/tahap-4/lembar-uji-buta-chelsea.xlsx";
  const bytes = new Uint8Array(readFileSync(path.join(root, f)));
  it("terbaca: soal berID unik, Paket NYATA/FIKTIF, pesan terisi, jadwal FIKTIF ada, tanpa kolom kunci, belum berisi jawaban", () => {
    const s = parseBlindSheet(bytes, f);
    expect(s.format).toBe("xlsx");
    expect(s.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(s.cases.length).toBeGreaterThan(50);
    expect(new Set(s.cases.map((c) => c.id)).size).toBe(s.cases.length);
    expect(new Set(s.cases.map((c) => c.paket))).toEqual(new Set(["NYATA", "FIKTIF"]));
    for (const c of s.cases) { expect(["NYATA", "FIKTIF"]).toContain(c.paket); expect(c.pesan.length).toBeGreaterThan(0); expect(c.row).toBeGreaterThanOrEqual(3); }
    expect(s.alreadyAnswered).toBe(0);
    expect(s.jadwalFiktif?.header).toContain("Kode_baris");
    expect(s.jadwalFiktif!.rows.length).toBeGreaterThan(0);
    expect(s.jadwalFiktif!.rows.every((r) => !Object.keys(r).some(isKeyTitle))).toBe(true);
  });
  it("tidak memuat judul kolom kunci di sheet mana pun (G4-A05): sheet Petunjuk menyebut 'kunci jawaban' di KALIMAT panjang dan itu BUKAN judul kolom", () => {
    expect(() => parseBlindSheet(bytes, f)).not.toThrow();
    const petunjuk = dec(entryMap(bytes).get("xl/worksheets/sheet1.xml")!);
    expect(petunjuk).toMatch(/kunci jawaban/i); // kalimat petunjuk memang menyebutnya
  });
});

// ───────────────────────── 2. variasi format xlsx yang sah ─────────────────────────
describe("@tahap-4 pembaca xlsx (B14-2): variasi format yang sah", () => {
  it("string bersama (t=s), teks kaya (beberapa <r>), sel angka, entitas XML, sel/baris yang bolong, target relatif-absolut, sheet bukan urutan ke-2", () => {
    const lembar = sheetXml([metaRow(), headerRow(2),
      { r: 3, cells: [{ c: "A", v: { s: 0 } }, { c: "B", v: { s: 1 } }, { c: "D", v: { rich: ["Halo ", "kak & ", "<salam>"] } }] }, // kolom C bolong
      { r: 6, cells: [{ c: "A", v: "T-009" }, { c: "B", v: "nyata" }, { c: "C", v: { n: 12345 } }, { c: "D", v: "Pesan 2" }] }]); // baris 4–5 bolong; paket huruf kecil
    const s = parseBlindSheet(buildXlsx({ lembar, shared: ["T-001", "NYATA"], absoluteTarget: true }), "x.xlsx");
    expect(s.cases).toEqual([
      { id: "T-001", paket: "NYATA", riwayat: "", pesan: "Halo kak & <salam>", row: 3 },
      { id: "T-009", paket: "NYATA", riwayat: "12345", pesan: "Pesan 2", row: 6 },
    ]);
  });
  it("meta Model/Pengaturan/Tanggal_uji dibaca dari baris di atas judul bila sudah terisi; jadwal FIKTIF dibaca sebagai objek per judul", () => {
    const lembar = sheetXml([{ r: 1, cells: [{ c: "A", v: "Model:" }, { c: "B", v: "uji/model-1" }, { c: "C", v: "Pengaturan:" }, { c: "D", v: "temp 0,2" }, { c: "E", v: "Tanggal_uji:" }, { c: "F", v: "2026-12-03" }] }, headerRow(2), q(3, "T-001", "FIKTIF", "x", "y")]);
    const jadwal = sheetXml([{ r: 1, cells: [{ c: "A", v: "Kode_baris" }, { c: "B", v: "Harga" }] }, { r: 2, cells: [{ c: "A", v: "TOTL3-CONTOH-1" }, { c: "B", v: { n: 46034 } }] }]);
    const s = parseBlindSheet(buildXlsx({ lembar, extraSheets: [{ name: "Jadwal_FIKTIF", xml: jadwal }] }), "x.xlsx");
    expect(s.meta).toEqual({ model: "uji/model-1", pengaturan: "temp 0,2", tanggalUji: "2026-12-03" });
    expect(s.jadwalFiktif).toEqual({ header: ["Kode_baris", "Harga"], rows: [{ Kode_baris: "TOTL3-CONTOH-1", Harga: "46034" }] });
    expect(s.warnings.join(" ")).toMatch(/angka 5 digit/);
  });
  it("soal FIKTIF tanpa sheet Jadwal_FIKTIF ⇒ peringatan (bukan galat); kolom tak dikenal diabaikan dengan peringatan; jawaban yang sudah terisi dihitung", () => {
    const lembar = sheetXml([headerRow(1, [...HDR, "Ekstra"]), { r: 2, cells: [{ c: "A", v: "T-001" }, { c: "B", v: "FIKTIF" }, { c: "D", v: "p" }, { c: "E", v: "sudah ada" }, { c: "I", v: "zzz" }] }]);
    const s = parseBlindSheet(buildXlsx({ lembar }), "x.xlsx");
    expect(s.alreadyAnswered).toBe(1);
    expect(s.warnings.join("|")).toMatch(/FIKTIF tetapi sheet Jadwal_FIKTIF tidak ada/);
    expect(s.warnings.join("|")).toMatch(/kolom tidak dikenal diabaikan: Ekstra/);
  });
});

// ───────────────────────── 3. kunci jawaban ditolak (D-33 / G4-A05) ─────────────────────────
describe("@tahap-4 kunci jawaban ditolak (D-33, G4-A05)", () => {
  it("judul kolom kunci (Aksi_diharapkan, Wajib_ada, Dilarang, Kunci_jawaban, Skor, Penilaian, …) pada Lembar_Jawaban ⇒ kolom_kunci_ditolak", () => {
    for (const kunci of ["Aksi_diharapkan", "Wajib_ada", "Dilarang", "Kunci_jawaban", "Kunci", "Jawaban_benar", "Skor", "Penilaian", "Alasan penilaian", "Tag_diharapkan", "wajib ada", "DILARANG"]) {
      const lembar = sheetXml([headerRow(1, [...HDR, kunci]), q(2, "T-001", "NYATA", "x", "y")]);
      expect(code(() => parseBlindSheet(buildXlsx({ lembar }), "lembar.xlsx")), kunci).toBe("kolom_kunci_ditolak");
    }
  });
  it("kolom kunci di sheet LAIN (judul baris pertama) atau sheet bernama kunci/penilaian ⇒ ditolak; judul sah tidak terkena", () => {
    const kunciSheet = sheetXml([{ r: 1, cells: [{ c: "A", v: "ID" }, { c: "B", v: "Aksi_diharapkan" }] }]);
    expect(code(() => parseBlindSheet(buildXlsx({ extraSheets: [{ name: "Rekap", xml: kunciSheet }] }), "l.xlsx"))).toBe("kolom_kunci_ditolak");
    expect(code(() => parseBlindSheet(buildXlsx({ extraSheets: [{ name: "Kunci_v05", xml: sheetXml([{ r: 1, cells: [{ c: "A", v: "x" }] }]) }] }), "l.xlsx"))).toBe("kolom_kunci_ditolak");
    expect(code(() => parseBlindSheet(buildXlsx({ extraSheets: [{ name: "Penilaian", xml: sheetXml([{ r: 1, cells: [{ c: "A", v: "x" }] }]) }] }), "l.xlsx"))).toBe("kolom_kunci_ditolak");
    for (const ok of ["ID", "Paket_jadwal", "Riwayat_percakapan", "Pesan_pelanggan", "Jawaban_model (salin persis)", "Aksi_model", "Tag_model", "Catatan_pelaksana", "Uji_kompetensi", "Cut_off_pendaftaran", "Kode_baris"]) expect(isKeyTitle(ok), ok).toBe(false);
  });
  it("nama berkas kunci/penilaian ditolak SEBELUM dibuka (byte tidak dibaca): set-uji-ai-*, penilaian-*, memuat 'kunci'; nama lembar buta lolos", () => {
    for (const bad of ["set-uji-ai-chelsea.xlsx", "docs/tahap-4/set-uji-ai-chelsea.csv", "C:\\tmp\\Set-Uji-AI-v05.xlsx", "penilaian-haiku55-low-buta-2026-11-26.xlsx", "kunci-v05.xlsx", "lembar_kunci.csv", "kunci.csv"])
      expect(code(() => parseBlindSheet(new Uint8Array(0), bad)), bad).toBe("berkas_kunci_ditolak"); // byte kosong tidak sempat diperiksa: penolakan terjadi lebih dulu
    for (const ok of ["lembar-uji-buta-chelsea.xlsx", "lembar-uji-buta-v05.csv", "docs/tahap-4/lembar-uji-buta.xlsx"]) expect(() => assertNotKeyFileName(ok), ok).not.toThrow();
  });
  it("fillBlindSheet juga menolak berkas kunci dan lembar berkolom kunci (tidak menulis apa pun)", () => {
    expect(code(() => fillBlindSheet(buildXlsx(), "set-uji-ai-x.xlsx", { answers: [] }))).toBe("berkas_kunci_ditolak");
    const lembar = sheetXml([headerRow(1, [...HDR, "Wajib_ada"]), q(2, "T-001", "NYATA", "x", "y")]);
    expect(code(() => fillBlindSheet(buildXlsx({ lembar }), "l.xlsx", { answers: [{ id: "T-001", jawaban: "a" }] }))).toBe("kolom_kunci_ditolak");
  });
});

// ───────────────────────── 4. masukan tidak tepercaya ─────────────────────────
describe("@tahap-4 pertahanan zip/xlsx tidak tepercaya (B14-2)", () => {
  const good = () => buildXlsx();
  const cdAt = (b: Uint8Array) => Buffer.from(b).indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  const patch = (b: Uint8Array, fn: (buf: Buffer) => void) => { const buf = Buffer.from(b); fn(buf); return new Uint8Array(buf); };
  it("zip bomb: ukuran dinyatakan kecil tetapi hasil dekompresi lebih besar ⇒ ditolak; dinyatakan di atas batas entri ⇒ terlalu_besar", () => {
    const bomb = writeZip([{ name: "xl/workbook.xml", data: new Uint8Array(3 * 1024 * 1024) }]);
    expect(code(() => readZip(patch(bomb, (b) => b.writeUInt32LE(100, cdAt(bomb) + 24))))).toBe("zip_tidak_valid");
    const huge = writeZip([{ name: "a", data: new Uint8Array(17 * 1024 * 1024) }]);
    expect(huge.length).toBeLessThan(200 * 1024); // memang mudah dikompres
    expect(code(() => readZip(huge))).toBe("terlalu_besar");
  });
  it("terenkripsi, ZIP64, CRC salah, nama ganda, nama berbahaya (..), terpotong, bukan zip, terlalu banyak entri, berkas terlalu besar", () => {
    const g = good();
    expect(code(() => readZip(patch(g, (b) => b.writeUInt16LE(b.readUInt16LE(cdAt(g) + 8) | 1, cdAt(g) + 8))))).toBe("terenkripsi");
    expect(code(() => readZip(patch(g, (b) => b.writeUInt32LE(0xffffffff, cdAt(g) + 20))))).toBe("tidak_didukung");
    expect(code(() => readZip(patch(g, (b) => b.writeUInt32LE((b.readUInt32LE(cdAt(g) + 16) ^ 1) >>> 0, cdAt(g) + 16))))).toBe("zip_tidak_valid");
    expect(code(() => readZip(writeZip([{ name: "a.xml", data: enc("1") }, { name: "a.xml", data: enc("2") }])))).toBe("zip_tidak_valid");
    const evil = writeZip([{ name: "xl/x.xml", data: enc("<a/>") }]);
    expect(code(() => readZip(patch(evil, (b) => { let i = b.indexOf("xl/x.xml"); while (i >= 0) { b.write("../x.xml", i); i = b.indexOf("xl/x.xml", i + 1); } })))).toBe("zip_tidak_valid");
    expect(code(() => writeZip([{ name: "../x", data: enc("1") }]))).toBe("zip_tidak_valid");
    expect(code(() => readZip(g.subarray(0, g.length - 30)))).toBe("zip_tidak_valid");
    expect(code(() => parseBlindSheet(enc("PK bukan zip sungguhan, hanya awalan"), "x.xlsx"))).toBe("zip_tidak_valid");
    expect(code(() => parseBlindSheet(enc("isi biasa"), "x.xlsx"))).toBe("format_tidak_didukung");
    expect(code(() => readZip(writeZip(Array.from({ length: 65 }, (_, i) => ({ name: `f${i}`, data: enc("x") })))))).toBe("terlalu_besar");
    expect(code(() => readZip(new Uint8Array(9 * 1024 * 1024)))).toBe("terlalu_besar");
  });
  it(".xls lama (OLE) ditolak dengan petunjuk; xlsx tanpa sheet Lembar_Jawaban ⇒ struktur_tidak_valid; tanpa workbook ⇒ struktur_tidak_valid", () => {
    expect(code(() => parseBlindSheet(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), "x.xls"))).toBe("format_tidak_didukung");
    expect(code(() => parseBlindSheet(buildXlsx({ lembarName: "Lembar_Lain" }), "x.xlsx"))).toBe("struktur_tidak_valid");
    expect(code(() => parseBlindSheet(writeZip([{ name: "a.txt", data: enc("x") }]), "x.xlsx"))).toBe("struktur_tidak_valid");
  });
  it("batas isi: baris > 5000, kolom > 64, sel > 20000 karakter ⇒ terlalu_besar (tidak dipotong diam-diam)", () => {
    expect(code(() => parseBlindSheet(buildXlsx({ lembar: sheetXml([headerRow(1), { r: 5001, cells: [{ c: "A", v: "T" }] }]) }), "x.xlsx"))).toBe("terlalu_besar");
    expect(code(() => parseBlindSheet(buildXlsx({ lembar: sheetXml([headerRow(1), { r: 2, cells: [{ c: "BM", v: "x" }] }]) }), "x.xlsx"))).toBe("terlalu_besar");
    expect(code(() => parseBlindSheet(buildXlsx({ lembar: sheetXml([headerRow(1), q(2, "T-1", "NYATA", "x", "a".repeat(20001))]) }), "x.xlsx"))).toBe("terlalu_besar");
  });
});

// ───────────────────────── 5. validasi soal ─────────────────────────
describe("@tahap-4 validasi soal (B14-2): semua masalah dilaporkan sekaligus", () => {
  const sheet = (rows: ReturnType<typeof q>[]) => buildXlsx({ lembar: sheetXml([headerRow(1), ...rows]) });
  it("ID ganda, ID tidak sah, Paket tidak dikenal, pesan kosong, pesan/riwayat terlalu panjang ⇒ soal_tidak_valid dengan daftar masalah", () => {
    try {
      parseBlindSheet(sheet([q(2, "A-1", "NYATA", "", "ok"), q(3, "A-1", "NYATA", "", "dobel"), q(4, "bad id!", "NYATA", "", "x"), q(5, "A-2", "BELUM", "", "x"), q(6, "A-3", "NYATA", "", ""),
        q(7, "A-4", "NYATA", "", "z".repeat(LIMITS.maxMessageChars + 1)), q(8, "A-5", "NYATA", "r".repeat(LIMITS.maxContextChars + 1), "x")]), "x.xlsx");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(TestsetError);
      const t = e as TestsetError;
      expect(t.code).toBe("soal_tidak_valid");
      expect(t.issues).toHaveLength(6);
      expect(t.issues.join("|")).toMatch(/ID ganda.*ID tidak sah.*Paket_jadwal.*Pesan_pelanggan kosong.*pesan >.*riwayat >/);
    }
  });
  it("tanpa soal ⇒ galat; kolom wajib hilang/ganda ⇒ struktur_tidak_valid; judul tidak ditemukan ⇒ struktur_tidak_valid", () => {
    expect(code(() => parseBlindSheet(sheet([]), "x.xlsx"))).toBe("soal_tidak_valid");
    const tanpaPesan = sheetXml([headerRow(1, ["ID", "Paket_jadwal", "Pesan_pelanggan", "Aksi_model"]), q(2, "A", "NYATA", "", "x")]);
    expect(code(() => parseBlindSheet(buildXlsx({ lembar: tanpaPesan }), "x.xlsx"))).toBe("struktur_tidak_valid"); // Jawaban_model tidak ada
    const ganda = sheetXml([headerRow(1, [...HDR, "Pesan_pelanggan"]), q(2, "A", "NYATA", "", "x")]);
    expect(code(() => parseBlindSheet(buildXlsx({ lembar: ganda }), "x.xlsx"))).toBe("struktur_tidak_valid");
    expect(code(() => parseBlindSheet(buildXlsx({ lembar: sheetXml([{ r: 1, cells: [{ c: "A", v: "apa saja" }] }]) }), "x.xlsx"))).toBe("struktur_tidak_valid");
  });
});

// ───────────────────────── 6. pengisian jawaban ─────────────────────────
describe("@tahap-4 pengisian jawaban (B14-2): hanya sel isian yang berubah", () => {
  const base = () => buildXlsx({ extraSheets: [{ name: "Jadwal_FIKTIF", xml: sheetXml([{ r: 1, cells: [{ c: "A", v: "Kode_baris" }] }, { r: 2, cells: [{ c: "A", v: "TOTL3-CONTOH-1" }] }]) }] });
  it("jawaban, aksi, tag, catatan + Model/Pengaturan/Tanggal_uji terisi; dibaca ulang cocok; entri lain (sheet lain, gaya, workbook) IDENTIK byte demi byte; gaya sel dipertahankan", () => {
    const src = base();
    const out = fillBlindSheet(src, "lembar.xlsx", { meta: { model: "uji/model-1", pengaturan: "temp 0,2", tanggalUji: "2026-12-03" }, answers: [
      { id: "T-001", jawaban: "Halo Bapak/Ibu 😊", aksi: "jawab", tag: "LEAD", catatan: "c1" }, { id: "T-002", jawaban: "Harganya Rp1.111.000.", aksi: "jawab" }] });
    expect(out.format).toBe("xlsx");
    const re = parseBlindSheet(out.bytes, "lembar.xlsx");
    expect(re.meta).toEqual({ model: "uji/model-1", pengaturan: "temp 0,2", tanggalUji: "2026-12-03" });
    expect(re.alreadyAnswered).toBe(2);
    expect(re.cases.map((c) => c.id)).toEqual(["T-001", "T-002"]); // soal tidak berubah
    const a = entryMap(src), b = entryMap(out.bytes);
    expect([...b.keys()]).toEqual([...a.keys()]); // urutan dan daftar entri sama
    for (const [name, data] of a) if (name !== "xl/worksheets/sheet2.xml") expect(Buffer.from(b.get(name)!).equals(Buffer.from(data)), name).toBe(true);
    const xml = dec(b.get("xl/worksheets/sheet2.xml")!);
    expect(xml).toMatch(/<c r="E3" s="7" t="inlineStr"><is><t xml:space="preserve">Halo Bapak\/Ibu 😊<\/t><\/is><\/c>/); // gaya s=7 dipertahankan
    expect(xml).toMatch(/<c r="B1" s="4" t="inlineStr">/); // sel meta berkelas tetap
    expect(xml).toMatch(/<c r="F3" t="inlineStr"><is><t xml:space="preserve">jawab<\/t>/); // sel baru disisipkan
    expect(xml.indexOf('r="D3"')).toBeLessThan(xml.indexOf('r="E3"')); // urutan kolom benar
  });
  it("sel/baris yang BELUM ada disisipkan pada urutan benar; sheetData kosong ditangani; baris bolong ditambah di tempat yang benar", () => {
    const rows = patchSheetXml(`<worksheet><sheetData><row r="2"><c r="A2" t="inlineStr"><is><t>a</t></is></c></row><row r="9"><c r="A9"><v>1</v></c></row></sheetData></worksheet>`,
      [{ row: 5, col: 3, text: "tengah" }, { row: 1, col: 1, text: "awal" }, { row: 12, col: 2, text: "akhir" }, { row: 2, col: 4, text: "kanan" }, { row: 2, col: 2, text: "sisip" }]);
    expect([...rows.matchAll(/<row r="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([1, 2, 5, 9, 12]);
    expect([...rows.matchAll(/<c r="([A-Z]+\d+)"/g)].map((m) => m[1])).toEqual(["A1", "A2", "B2", "D2", "C5", "A9", "B12"]);
    expect(patchSheetXml("<worksheet><sheetData/></worksheet>", [{ row: 3, col: 2, text: "x" }])).toBe(`<worksheet><sheetData><row r="3"><c r="B3" t="inlineStr"><is><t xml:space="preserve">x</t></is></c></row></sheetData></worksheet>`);
  });
  it("karakter berbahaya: & < > \" tersaring (escape), kontrol XML ilegal dibuang, CRLF → LF, surrogat yatim dibersihkan, rumus (=SUM, @, +) TETAP teks literal (inlineStr, tanpa <f>)", () => {
    const out = fillBlindSheet(base(), "l.xlsx", { answers: [{ id: "T-001", jawaban: 'A & B <i>"x"</i>\u0001\u0008 baris1\r\nbaris2 \ud800 akhir', aksi: "=SUM(A1:A9)", tag: "@cmd|' /C calc'!A0", catatan: "+1+1" }] });
    const xml = dec(entryMap(out.bytes).get("xl/worksheets/sheet2.xml")!);
    expect(xml).toContain("A &amp; B &lt;i&gt;&quot;x&quot;&lt;/i&gt; baris1\nbaris2 \ufffd akhir");
    expect([...xml].filter((ch) => { const c = ch.charCodeAt(0); return c < 0x20 && c !== 0x09 && c !== 0x0a; })).toEqual([]); // tanpa karakter kontrol XML ilegal
    expect(xml).not.toContain("<f>");
    expect(xml).toContain(">=SUM(A1:A9)<"); // tersimpan sebagai TEKS (inlineStr), bukan rumus
    const re = parseBlindSheet(out.bytes, "l.xlsx");
    expect(re.alreadyAnswered).toBe(1);
  });
  it("deterministik: masukan sama ⇒ byte keluaran sama; keluaran dapat diisi ulang (timpa) dan dibaca lagi", () => {
    const f = { answers: [{ id: "T-001", jawaban: "x" }], meta: { model: "m" } };
    const a = fillBlindSheet(base(), "l.xlsx", f).bytes, b = fillBlindSheet(base(), "l.xlsx", f).bytes;
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const again = fillBlindSheet(a, "l.xlsx", { answers: [{ id: "T-001", jawaban: "dua" }] });
    expect(dec(entryMap(again.bytes).get("xl/worksheets/sheet2.xml")!)).toMatch(/<t xml:space="preserve">dua<\/t>/);
    expect(dec(entryMap(again.bytes).get("xl/worksheets/sheet2.xml")!)).not.toContain(">x<");
  });
  it("isian tidak sah ditolak SEMUA sekaligus tanpa menulis: ID tidak ada, jawaban ganda, kolom hilang, meta tanpa sel, isian > 20000 karakter", () => {
    const tanpaAksi = sheetXml([headerRow(1, ["ID", "Paket_jadwal", "Pesan_pelanggan", "Jawaban_model"]), { r: 2, cells: [{ c: "A", v: "T-001" }, { c: "B", v: "NYATA" }, { c: "C", v: "x" }] }]);
    try { fillBlindSheet(buildXlsx({ lembar: tanpaAksi }), "l.xlsx", { meta: { model: "m" }, answers: [{ id: "T-001", jawaban: "a", aksi: "jawab" }, { id: "T-001", jawaban: "b" }, { id: "X-9", jawaban: "c" }] }); expect.unreachable(); } catch (e) {
      expect((e as TestsetError).code).toBe("isian_tidak_valid");
      expect((e as TestsetError).issues.join("|")).toMatch(/kolom Aksi_model tidak ada.*jawaban ganda.*ID tidak ada pada lembar.*model tidak punya sel/s);
    }
    expect(code(() => fillBlindSheet(base(), "l.xlsx", { answers: [{ id: "T-001", jawaban: "x".repeat(20001) }] }))).toBe("isian_tidak_valid");
  });
});

// ───────────────────────── 7. CSV ─────────────────────────
describe("@tahap-4 lembar CSV (B14-2)", () => {
  const csv = (s: string) => enc(s);
  it("terbaca: BOM, CRLF, pemisah ; atau tab, tanda kutip dengan koma/baris baru/kutip ganda; baris Model: di atas judul", () => {
    const text = '\uFEFFModel:;;Pengaturan:;;Tanggal_uji:;\r\nID;Paket_jadwal;Riwayat_percakapan;Pesan_pelanggan;Jawaban_model (salin persis);Aksi_model;Tag_model;Catatan_pelaksana\r\n'
      + 'C-1;NYATA;(chat baru);"Halo; ""kak""\nbaris dua";;;;\r\nC-2;fiktif;Nama sudah dijawab;Harga?;;;;\r\n';
    const s = parseBlindSheet(csv(text), "lembar.csv");
    expect(s.format).toBe("csv");
    expect(s.cases).toEqual([{ id: "C-1", paket: "NYATA", riwayat: "(chat baru)", pesan: 'Halo; "kak"\nbaris dua', row: 3 }, { id: "C-2", paket: "FIKTIF", riwayat: "Nama sudah dijawab", pesan: "Harga?", row: 4 }]);
    expect(parseBlindSheet(csv(text.replace(/;/g, "\t")), "l.tsv.csv").cases).toHaveLength(2);
  });
  it("pengisian CSV: isian di kolom benar, judul/baris lain tidak berubah, rumus dinetralkan dengan awalan ', pemisah+BOM dipertahankan, dapat dibaca ulang", () => {
    const text = "\uFEFFID,Paket_jadwal,Riwayat_percakapan,Pesan_pelanggan,Jawaban_model,Aksi_model,Tag_model\r\nC-1,NYATA,(chat baru),Halo,,,\r\nC-2,NYATA,x,Harga?,,,\r\n";
    const out = fillBlindSheet(csv(text), "lembar.csv", { answers: [{ id: "C-1", jawaban: "Halo, Bapak \"ya\"\nbaris2", aksi: "jawab" }, { id: "C-2", jawaban: "=HYPERLINK(\"http://x\")", aksi: "-cmd", tag: "@x" }] });
    const t = dec(out.bytes);
    expect([...out.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM dipertahankan (TextDecoder membuangnya, jadi periksa byte)
    expect(t.startsWith("ID,Paket_jadwal,")).toBe(true);
    expect(t).toContain('C-1,NYATA,(chat baru),Halo,"Halo, Bapak ""ya""\nbaris2",jawab,');
    expect(t).toContain("C-2,NYATA,x,Harga?,\"'=HYPERLINK(\"\"http://x\"\")\",'-cmd,'@x");
    const re = parseBlindSheet(out.bytes, "out.csv");
    expect(re.cases.map((c) => c.id)).toEqual(["C-1", "C-2"]);
    expect(re.alreadyAnswered).toBe(2);
  });
  it("CSV tidak sah: kolom kunci, tanda kutip tidak ditutup, NUL, bukan UTF-8, terlalu banyak kolom ⇒ ditolak dengan kode yang tepat", () => {
    expect(code(() => parseBlindSheet(csv("ID,Paket_jadwal,Pesan_pelanggan,Jawaban_model,Aksi_diharapkan\nA,NYATA,x,,\n"), "l.csv"))).toBe("kolom_kunci_ditolak");
    expect(code(() => parseBlindSheet(csv('ID,Paket_jadwal,Pesan_pelanggan,Jawaban_model\nA,NYATA,"x,,\n'), "l.csv"))).toBe("csv_tidak_valid");
    expect(code(() => parseBlindSheet(csv("ID,Paket_jadwal\0,Pesan_pelanggan,Jawaban_model\n"), "l.csv"))).toBe("csv_tidak_valid");
    expect(code(() => parseBlindSheet(new Uint8Array([0x49, 0x44, 0xff, 0xfe, 0x2c]), "l.csv"))).toBe("csv_tidak_valid");
    expect(code(() => parseBlindSheet(csv(Array.from({ length: 70 }, (_, i) => `k${i}`).join(",") + "\n"), "l.csv"))).toBe("terlalu_besar");
  });
});

// ───────────────────────── 8. tes statis: modul tidak membaca berkas/jaringan/DB/provider ─────────────────────────
describe("@tahap-4 modul ai-testset: tidak punya jalur baca kunci, jaringan, DB, atau provider (G4-A05)", () => {
  const dir = path.join(root, "src/modules/ai-testset");
  const files = readdirSync(dir).filter((f) => statSync(path.join(dir, f)).isFile());
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  it("tidak ada impor node:fs / fs / child_process / net / http(s) / DB / provider AI / env; tidak ada fetch, process.env, atau runCompletion", () => {
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const f of files) {
      const code = strip(readFileSync(path.join(dir, f), "utf8"));
      expect(code, f).not.toMatch(/from\s+["'](?:node:)?(?:fs|fs\/promises|child_process|net|http|https|dns|worker_threads)["']/);
      expect(code, f).not.toMatch(/require\(\s*["'](?:node:)?(?:fs|child_process|net|http|https)/);
      expect(code, f).not.toMatch(/from\s+["']@\/(?:db|modules\/(?:ai-agents|automation|knowledge|program-cards))/);
      expect(code, f).not.toMatch(/\bfetch\s*\(|process\.env|runCompletion|getProvider|getEnv|readFileSync|readFile\(|readdirSync/);
    }
  });
  it("dekompresi dibatasi KERAS oleh zlib (maxOutputLength = ukuran yang dinyatakan) dan CRC/ukuran diperiksa: pertahanan memori zip bomb tidak dapat diuji dengan bom sungguhan di CI, jadi ditegakkan statis", () => {
    const zip = strip(readFileSync(path.join(dir, "zip.ts"), "utf8"));
    expect(zip).toMatch(/inflateRawSync\(raw,\s*\{\s*maxOutputLength:\s*uncomp\s*\}\)/);
    expect(zip.match(/inflateRawSync\(/g)).toHaveLength(1);
    expect(zip).toMatch(/uncomp > limits\.maxEntryBytes/);
    expect(zip).toMatch(/sum > limits\.maxTotalBytes/);
    expect(zip).toMatch(/crc32\(data\)/);
  });
  it("hanya mengimpor node:crypto dan node:zlib dari Node (ditegakkan agar permukaan tetap kecil)", () => {
    const nodeImports = new Set<string>();
    for (const f of files) for (const m of strip(readFileSync(path.join(dir, f), "utf8")).matchAll(/from\s+["'](node:[a-z/]+)["']/g)) nodeImports.add(m[1]!);
    expect([...nodeImports].sort()).toEqual(["node:crypto", "node:zlib"]);
  });
});
