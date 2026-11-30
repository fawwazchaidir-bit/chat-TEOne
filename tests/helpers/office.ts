/** Pembuat berkas uji SINTETIS (ZIP/DOCX/PDF) tanpa pustaka tambahan. Isi selalu fiktif ("CONTOH"); tidak ada data pelanggan. */
import { crc32, deflateRawSync } from "node:zlib";

export type ZipEntry = { name: string; data: Buffer | string; method?: 0 | 8; flags?: number; declaredSize?: number };
const le16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const le32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

export function zip(entries: ZipEntry[], opts: { zip64Marker?: boolean } = {}): Buffer {
  const locals: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, "utf8");
    const method = e.method ?? 8;
    const comp = method === 8 ? deflateRawSync(raw) : raw;
    const name = Buffer.from(e.name, "utf8");
    const flags = e.flags ?? 0;
    const usize = e.declaredSize ?? raw.length;
    const local = Buffer.concat([le32(0x04034b50), le16(20), le16(flags), le16(method), le16(0), le16(0), le32(crc32(raw)), le32(comp.length), le32(usize), le16(name.length), le16(0), name, comp]);
    central.push(Buffer.concat([le32(0x02014b50), le16(20), le16(20), le16(flags), le16(method), le16(0), le16(0), le32(crc32(raw)), le32(comp.length), le32(usize), le16(name.length), le16(0), le16(0), le16(0), le16(0), le32(0), le32(offset), name]));
    locals.push(local);
    offset += local.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.concat([le32(0x06054b50), le16(0), le16(0), le16(opts.zip64Marker ? 0xffff : entries.length), le16(opts.zip64Marker ? 0xffff : entries.length), le32(cd.length), le32(offset), le16(0)]);
  return Buffer.concat([...locals, cd, eocd]);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
export const docxXml = (bodyXml: string) => `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${bodyXml}</w:body></w:document>`;
export const para = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
export function docx(paragraphs: string[], extra: ZipEntry[] = []): Buffer {
  return zip([
    { name: "[Content_Types].xml", data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>' },
    { name: "word/document.xml", data: docxXml(paragraphs.map(para).join("")) },
    ...extra,
  ]);
}

/** PDF minimal berteks (Helvetica). `pages[i]` = teks halaman i; string kosong = halaman tanpa teks. Hanya ASCII. */
export function pdf(pages: string[], opts: { encrypt?: boolean } = {}): Buffer {
  const objs: string[] = [];
  const pageIds = pages.map((_, i) => 3 + i * 2);
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push(`<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  const fontId = 3 + pages.length * 2;
  pages.forEach((t, i) => {
    const stream = t ? `BT /F1 12 Tf 20 100 Td (${t.replace(/[\\()]/g, "\\$&")}) Tj ET` : "";
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents ${4 + i * 2} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`);
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  if (opts.encrypt) objs.push("<< /Filter /Standard /V 1 /R 2 /O (aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa) /U (bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb) /P -4 >>");
  let out = "%PDF-1.4\n";
  const off: number[] = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R${opts.encrypt ? ` /Encrypt ${objs.length} 0 R /ID [<00112233445566778899aabbccddeeff> <00112233445566778899aabbccddeeff>]` : ""} >>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

export const b64 = (b: Uint8Array | Buffer | string) => Buffer.from(b as Buffer).toString("base64");
