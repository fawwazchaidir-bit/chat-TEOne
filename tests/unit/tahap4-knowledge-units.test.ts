/**
 * @tahap-4 Knowledge: ekstraksi teks/TXT/DOCX/PDF, normalisasi karakter tersembunyi, pertahanan zip-bomb, batas modul. Berkas SINTETIS ("CONTOH");
 * tanpa DB, tanpa jaringan. Perilaku DB/akses/API ada di tests/integration/tahap4-knowledge*.test.ts.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeXmlEntities, extractDocx, readZipEntry, textFromDocumentXml } from "@/modules/knowledge/docx";
import { ExtractError } from "@/modules/knowledge/errors";
import { extractFromBytes, extractTyped } from "@/modules/knowledge/extract";
import { MAX_DOCX_XML_BYTES, MAX_FILE_BYTES, MAX_PDF_PAGES, MAX_TEXT_CHARS } from "@/modules/knowledge/limits";
import { normalizeText } from "@/modules/knowledge/text";
import { decodeBase64Strict } from "@/modules/knowledge";
import { b64, docx, docxXml, para, pdf, zip } from "../helpers/office";

const cat = async (p: Promise<unknown> | (() => unknown)) => {
  try { await (typeof p === "function" ? p() : p); } catch (e) { return e instanceof ExtractError ? e.category : `lain:${String(e)}`; }
  return "tidak-gagal";
};
const cp = (...codes: number[]) => String.fromCodePoint(...codes);

describe("@tahap-4 knowledge: normalisasi teks (karakter tersembunyi = jalur penyelundupan instruksi)", () => {
  it("membuang lebar-nol, arah teks, soft-hyphen, BOM, karakter 'tag' Unicode, dan kontrol; mempertahankan tab/baris baru dan kata", () => {
    const dirty = `Halo${cp(0x200b)} dunia${cp(0x202e)}\u0000 ${cp(0xe0041, 0xe0042)}ok${cp(0xfeff)}${cp(0xad)}\tdua\r\nbaris`;
    const r = normalizeText(dirty);
    expect(r.text).toBe("Halo dunia ok\tdua\nbaris");
    expect(r.removedHidden).toBe(7); // 200B, 202E, NUL, 2 tag, FEFF, soft-hyphen
  });
  it("NBSP → spasi, spasi ujung baris dibuang, 3+ baris kosong → 2, ujung dipangkas; huruf non-Latin tetap", () => {
    expect(normalizeText(`  a${cp(0xa0)}b  \n\n\n\n\nc \n `).text).toBe("a b\n\nc");
    expect(normalizeText("Pelatihan 日本語 café").text).toBe("Pelatihan 日本語 café");
  });
  it("teks kosong / hanya karakter tersembunyi / terlalu panjang ditolak dengan kategori yang tepat", async () => {
    expect(await cat(() => extractTyped(`  ${cp(0x200b)}\n `))).toBe("tanpa_teks");
    expect(await cat(() => extractTyped("a".repeat(MAX_TEXT_CHARS + 1)))).toBe("terlalu_panjang");
    expect(extractTyped("a".repeat(MAX_TEXT_CHARS)).text.length).toBe(MAX_TEXT_CHARS);
  });
});

describe("@tahap-4 knowledge: TXT", () => {
  it("UTF-8 sah (termasuk BOM) diterima; bukan UTF-8 dan byte NUL ditolak", async () => {
    const ok = await extractFromBytes("txt", Buffer.from(`${cp(0xfeff)}Panduan CONTOH\nBaris dua`, "utf8"));
    expect(ok.text).toBe("Panduan CONTOH\nBaris dua");
    expect(await cat(extractFromBytes("txt", Buffer.from([0xff, 0xfe, 0x41, 0x00])))).toBe("format_tidak_valid");
    expect(await cat(extractFromBytes("txt", Buffer.from([0x61, 0xc3, 0x28])))).toBe("format_tidak_valid"); // UTF-8 rusak
    expect(await cat(extractFromBytes("txt", Buffer.from("a\u0000b")))).toBe("format_tidak_valid");
  });
  it("berkas kosong → tanpa_teks; di atas batas ukuran → terlalu_besar (diperiksa sebelum dibaca)", async () => {
    expect(await cat(extractFromBytes("txt", new Uint8Array(0)))).toBe("tanpa_teks");
    expect(await cat(extractFromBytes("txt", new Uint8Array(MAX_FILE_BYTES + 1)))).toBe("terlalu_besar");
  });
});

describe("@tahap-4 knowledge: DOCX", () => {
  it("membaca paragraf, entitas XML, tab, dan jeda baris; paragraf → baris", async () => {
    const xml = docxXml(`${para("Satu & dua <tiga>")}<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C</w:t></w:r></w:p><w:p><w:r><w:t>&#65;&#x42;</w:t></w:r></w:p>`);
    expect(textFromDocumentXml(xml)).toBe("Satu & dua <tiga>\nA\tB\nC\nAB\n");
    expect(decodeXmlEntities("&amp;&lt;&gt;&quot;&apos;&#x1F600;&bogus;&#0;")).toBe(`&<>"'${cp(0x1f600)}&bogus;`);
    const r = await extractFromBytes("docx", docx(["Program CONTOH A", "Persyaratan fiktif"]));
    expect(r.text).toBe("Program CONTOH A\nPersyaratan fiktif");
  });
  it("teks tersembunyi (w:vanish) dan teks yang dihapus (w:delText) TIDAK ikut; vanish bernilai 0/false tetap dibaca", () => {
    const xml = docxXml(
      `<w:p><w:r><w:t>terlihat</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>RAHASIA-TERSEMBUNYI</w:t></w:r><w:r><w:delText>DIHAPUS</w:delText></w:r>` +
      `<w:r><w:rPr><w:vanish w:val="0"/></w:rPr><w:t> tetap</w:t></w:r><w:r><w:rPr><w:vanish w:val="false"/></w:rPr><w:t> juga</w:t></w:r></w:p>`);
    const t = textFromDocumentXml(xml);
    expect(t).toContain("terlihat tetap juga");
    expect(t).not.toContain("RAHASIA-TERSEMBUNYI");
    expect(t).not.toContain("DIHAPUS");
  });
  it("nama tag mirip (w:rPr, w:rFonts, w:tbl, w:tc) tidak dikira run/teks", () => {
    expect(textFromDocumentXml(docxXml(`<w:p><w:pPr><w:rPr><w:rFonts w:ascii="x"/></w:rPr></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>isi</w:t></w:r></w:p>`))).toBe("isi\n");
  });
  it("hanya word/document.xml yang dibaca (header/komentar/catatan kaki diabaikan)", async () => {
    const r = await extractFromBytes("docx", docx(["isi utama"], [{ name: "word/comments.xml", data: docxXml(para("KOMENTAR-RAHASIA")) }, { name: "word/header1.xml", data: docxXml(para("HEADER")) }]));
    expect(r.text).toBe("isi utama");
  });
  it("bukan zip → format_tidak_valid; zip tanpa word/document.xml → format_tidak_valid; OLE (docx terproteksi / .doc) → terenkripsi", async () => {
    expect(await cat(extractFromBytes("docx", Buffer.from("bukan zip sama sekali")))).toBe("format_tidak_valid");
    expect(await cat(extractFromBytes("docx", zip([{ name: "lain.xml", data: "<x/>" }])))).toBe("format_tidak_valid");
    expect(await cat(extractFromBytes("docx", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0])))).toBe("terenkripsi");
    expect(await cat(extractFromBytes("docx", Buffer.from([0x50, 0x4b, 0x03, 0x04])))).toBe("format_tidak_valid"); // zip terpotong
  });
  it("entri terenkripsi (flag bit 0), ZIP64, dan metode kompresi asing ditolak dengan kategori yang tepat", async () => {
    expect(await cat(extractFromBytes("docx", zip([{ name: "word/document.xml", data: docxXml(para("x")), flags: 1 }])))).toBe("terenkripsi");
    expect(await cat(extractFromBytes("docx", zip([{ name: "word/document.xml", data: docxXml(para("x")) }], { zip64Marker: true })))).toBe("tidak_didukung");
    const weird = zip([{ name: "word/document.xml", data: docxXml(para("x")) }]);
    // ubah metode kompresi (header lokal @8 dan pusat) menjadi 12 (bzip2): tidak didukung
    const idx = weird.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    weird.writeUInt16LE(12, idx + 10);
    expect(await cat(extractFromBytes("docx", weird))).toBe("tidak_didukung");
  });
  it("ZIP BOMB: hasil dekompresi dibatasi KERAS (zlib maxOutputLength) walau ukuran yang dideklarasikan berbohong", async () => {
    const bomb = zip([{ name: "word/document.xml", data: Buffer.alloc(MAX_DOCX_XML_BYTES + 1024 * 1024, 0x61), declaredSize: 10 }]);
    expect(bomb.length).toBeLessThan(100_000); // kecil di kawat, besar saat dibuka
    expect(await cat(extractFromBytes("docx", bomb))).toBe("terlalu_besar");
    // tepat di batas masih boleh dibaca oleh pembaca zip (bukan oleh ekstraktor teks)
    const ok = zip([{ name: "x.bin", data: Buffer.alloc(1000, 0x61) }]);
    expect(readZipEntry(ok, "x.bin", 1000)?.length).toBe(1000);
    expect(() => readZipEntry(ok, "x.bin", 999)).toThrow(ExtractError);
    expect(readZipEntry(ok, "tidak-ada", 1000)).toBeNull();
  });
  it("entri 'stored' (tanpa kompresi) dibaca; kecil-besar nama entri dibedakan persis", async () => {
    const z = zip([{ name: "word/document.xml", data: docxXml(para("stored ok")), method: 0 }]);
    expect((await extractFromBytes("docx", z)).text).toBe("stored ok");
    expect(readZipEntry(z, "WORD/DOCUMENT.XML", 1000)).toBeNull();
  });
  it("extractDocx menolak input dengan kategori yang sama bila dipanggil langsung", () => {
    expect(() => extractDocx(new Uint8Array([1, 2, 3]))).toThrow(ExtractError);
  });
});

describe("@tahap-4 knowledge: PDF berbasis teks", () => {
  it("membaca teks, banyak halaman digabung per halaman, dan mencatat jumlah halaman", async () => {
    const r = await extractFromBytes("pdf", pdf(["Halaman satu CONTOH", "Halaman dua fiktif"]));
    expect(r.pages).toBe(2);
    expect(r.text).toBe("Halaman satu CONTOH\n\nHalaman dua fiktif");
  });
  it("PDF tanpa teks (mis. hasil scan) → tanpa_teks (OCR di luar lingkup); bukan PDF / PDF rusak → format_tidak_valid", async () => {
    expect(await cat(extractFromBytes("pdf", pdf([""])))).toBe("tanpa_teks");
    expect(await cat(extractFromBytes("pdf", Buffer.from("bukan pdf")))).toBe("format_tidak_valid");
    expect(await cat(extractFromBytes("pdf", Buffer.from("%PDF-1.4\nrusak total\n")))).toBe("format_tidak_valid");
  });
  it("jumlah halaman di atas batas → batas_halaman (tanpa mengekstrak)", async () => {
    expect(await cat(extractFromBytes("pdf", pdf(Array.from({ length: MAX_PDF_PAGES + 1 }, (_, i) => `h${i}`))))).toBe("batas_halaman");
  }, 30_000);
  it("PDF terenkripsi → terenkripsi (bukan galat internal)", async () => {
    expect(await cat(extractFromBytes("pdf", pdf(["rahasia"], { encrypt: true })))).toBe("terenkripsi");
  });
});

describe("@tahap-4 knowledge: base64 ketat", () => {
  it("menerima base64 sah (termasuk spasi/baris baru yang disisipkan klien) dan menolak yang tidak sah", () => {
    expect(Buffer.from(decodeBase64Strict(b64("halo"))).toString()).toBe("halo");
    expect(Buffer.from(decodeBase64Strict(`${b64("halo dunia")}`.replace(/(.{4})/g, "$1\n"))).toString()).toBe("halo dunia");
    for (const bad of ["abc", "ab=c", "a$bc", "YWJj=Z==", "data:text/plain;base64,YWJj"]) expect(() => decodeBase64Strict(bad), bad).toThrow(ExtractError);
  });
  it("ukuran dibatasi SEBELUM didekode", () => {
    const huge = "A".repeat(Math.ceil((MAX_FILE_BYTES * 4) / 3 / 4) * 4 + 64);
    try { decodeBase64Strict(huge); throw new Error("harus gagal"); } catch (e) { expect((e as ExtractError).category).toBe("terlalu_besar"); }
  });
});

describe("@tahap-4 knowledge: batas modul (AGENTS.md §5, ADR-0016)", () => {
  const dir = join(__dirname, "../../src/modules/knowledge");
  const ALLOWED = [/^\.\//, /^node:/, /^@\/db\//, /^drizzle-orm$/, /^unpdf$/, /^@\/lib\/(errors|env)$/, /^@\/modules\/(audit|feature-flags)$/, /^@\/modules\/shared\/context$/];
  it("modul knowledge hanya mengimpor yang diizinkan: tanpa Meta, outbox, inbox, otomatisasi, provider AI, jaringan", () => {
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
      const src = readFileSync(join(dir, f), "utf8");
      for (const m of src.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
        const spec = (m[1] ?? m[2])!;
        expect(ALLOWED.some((re) => re.test(spec)), `${f} mengimpor ${spec}`).toBe(true);
      }
      expect(/\bfetch\s*\(|XMLHttpRequest|node:(http|https|net|dns|child_process)/.test(src), `${f} memakai jaringan/proses`).toBe(false);
    }
  });
  it("tidak ada karakter tersembunyi/kontrol di berkas sumber modul", () => {
    for (const f of readdirSync(dir)) {
      const src = readFileSync(join(dir, f), "utf8");
      for (const ch of src) {
        const c = ch.codePointAt(0)!;
        expect((c < 0x20 && c !== 9 && c !== 10) || (c >= 0x7f && c <= 0x9f) || c === 0xfeff || (c >= 0x200b && c <= 0x200f) || c === 0xa0, `${f} U+${c.toString(16)}`).toBe(false);
      }
    }
  });
});
