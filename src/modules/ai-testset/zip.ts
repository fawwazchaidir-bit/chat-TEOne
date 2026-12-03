/**
 * ZIP minimal tanpa dependensi untuk lembar xlsx (B14-2; pola pembaca ADR-0016): membaca dan menulis ulang. Pertahanan pada masukan TIDAK TEPERCAYA:
 * jumlah entri, ukuran per entri dan total dibatasi KERAS (dekompresi dibatasi zlib `maxOutputLength` sebesar ukuran yang dinyatakan); ukuran dan CRC32 hasil dekompresi
 * wajib cocok dengan direktori pusat; ZIP64, terenkripsi, metode selain simpan/deflate, nama ganda, dan nama berbahaya ditolak. Tidak ada berkas yang diekstrak ke disk.
 */
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
import { TestsetError } from "./errors";

export const ZIP_LIMITS = { maxFileBytes: 8 * 1024 * 1024, maxEntries: 64, maxEntryBytes: 16 * 1024 * 1024, maxTotalBytes: 32 * 1024 * 1024 } as const;
export type ZipEntry = { name: string; data: Uint8Array };

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const SIG_EOCD = 0x06054b50, SIG_CD = 0x02014b50, SIG_LOCAL = 0x04034b50;
const UNSAFE_NAME = /^\/|\\|\0|(^|\/)\.\.(\/|$)/;

export function readZip(buf: Uint8Array, limits: { maxFileBytes: number; maxEntries: number; maxEntryBytes: number; maxTotalBytes: number } = ZIP_LIMITS): ZipEntry[] {
  const bad = (d: string) => new TestsetError("zip_tidak_valid", d);
  if (buf.length > limits.maxFileBytes) throw new TestsetError("terlalu_besar", `berkas ${buf.length} byte melebihi batas ${limits.maxFileBytes}`);
  if (buf.length < 22) throw bad("terlalu pendek");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) if (u32(buf, i) === SIG_EOCD) { eocd = i; break; }
  if (eocd < 0) throw bad("direktori akhir tidak ditemukan");
  const total = u16(buf, eocd + 10), cdSize = u32(buf, eocd + 12), cdOff = u32(buf, eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) throw new TestsetError("tidak_didukung", "ZIP64");
  if (total > limits.maxEntries) throw new TestsetError("terlalu_besar", `${total} entri melebihi batas ${limits.maxEntries}`);
  if (cdOff + cdSize > buf.length) throw bad("direktori pusat di luar berkas");
  const out: ZipEntry[] = [];
  const seen = new Set<string>();
  let sum = 0, p = cdOff;
  for (let n = 0; n < total; n++) {
    if (p + 46 > buf.length || u32(buf, p) !== SIG_CD) throw bad("entri direktori rusak");
    const flags = u16(buf, p + 8), method = u16(buf, p + 10), crc = u32(buf, p + 16), comp = u32(buf, p + 20), uncomp = u32(buf, p + 24);
    const nameLen = u16(buf, p + 28), extraLen = u16(buf, p + 30), commentLen = u16(buf, p + 32), local = u32(buf, p + 42);
    if (p + 46 + nameLen > buf.length) throw bad("nama entri di luar berkas");
    let name: string;
    try { name = new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(p + 46, p + 46 + nameLen)); } catch { throw bad("nama entri bukan UTF-8"); }
    p += 46 + nameLen + extraLen + commentLen;
    if (UNSAFE_NAME.test(name)) throw bad("nama entri berbahaya");
    if (seen.has(name)) throw bad("nama entri ganda");
    seen.add(name);
    if (flags & 1) throw new TestsetError("terenkripsi", "entri terenkripsi");
    if (comp === 0xffffffff || uncomp === 0xffffffff) throw new TestsetError("tidak_didukung", "ZIP64");
    if (uncomp > limits.maxEntryBytes) throw new TestsetError("terlalu_besar", `entri ${uncomp} byte melebihi batas ${limits.maxEntryBytes}`);
    sum += uncomp;
    if (sum > limits.maxTotalBytes) throw new TestsetError("terlalu_besar", "total terdekompresi melebihi batas");
    if (local + 30 > buf.length || u32(buf, local) !== SIG_LOCAL) throw bad("header lokal rusak");
    const start = local + 30 + u16(buf, local + 26) + u16(buf, local + 28);
    if (start + comp > buf.length) throw bad("data entri di luar berkas");
    const raw = buf.subarray(start, start + comp);
    let data: Uint8Array;
    if (method === 0) data = raw;
    else if (method === 8) {
      if (uncomp === 0) data = new Uint8Array(0);
      else {
        try { data = inflateRawSync(raw, { maxOutputLength: uncomp }); } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw bad("hasil dekompresi lebih besar dari yang dinyatakan");
          throw bad("dekompresi gagal");
        }
      }
    } else throw new TestsetError("tidak_didukung", `metode kompresi ${method}`);
    if (data.length !== uncomp) throw bad("ukuran terdekompresi tidak cocok");
    if (crc32(data) >>> 0 !== crc) throw bad("CRC32 tidak cocok");
    out.push({ name, data });
  }
  return out;
}

/** Tulis ZIP deterministik (waktu tetap 1980-01-01, tanpa data descriptor, deflate bila lebih kecil). */
export function writeZip(entries: ZipEntry[]): Uint8Array {
  if (entries.length > 0xffff) throw new TestsetError("terlalu_besar", "terlalu banyak entri");
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    if (UNSAFE_NAME.test(e.name)) throw new TestsetError("zip_tidak_valid", "nama entri berbahaya");
    const name = Buffer.from(e.name, "utf8");
    const deflated = deflateRawSync(e.data, { level: 9 });
    const useDeflate = deflated.length < e.data.length;
    const body = useDeflate ? deflated : Buffer.from(e.data);
    const crc = crc32(e.data) >>> 0;
    const method = useDeflate ? 8 : 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(SIG_LOCAL, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(method, 8); lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x0021, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(e.data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(SIG_CD, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(method, 10); ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x0021, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(e.data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, body);
    centrals.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}
