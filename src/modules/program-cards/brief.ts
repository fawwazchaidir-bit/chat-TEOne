/**
 * Perender BRIEF dari template Kartu Program (Tahap 4 butir 11; ADR-0023; J8-06, Agent Spec "isi dari baris jadwal, kirim apa adanya").
 * Brief disusun OLEH KODE dari baris jadwal yang terbukti layak — model tidak menulis angka/tanggal brief. Fungsi murni (tanpa DB/waktu).
 *
 * Sintaks template: `{Judul kolom}` (judul = kolom Jadwal Aktif, tanpa membedakan huruf besar/kecil) dan `{jika ada DP: ", DP {DP}"}`.
 * Aturan pemilik: "Baris yang nilainya kosong, '-', atau [ISI] dihapus dari brief" → baris yang memuat nilai kosong dibuang utuh.
 * Kondisi menurut KODE program: `{TOTL6: "teks"}` (teks hanya dipakai bila KODE baris = TOTL6).
 * Kolom yang TIDAK boleh dipakai brief: Status, Kuota, Flyer, Catatan internal (mis. kuota tidak diberikan ke model/pelanggan; audit A-2). Pola tak dikenal,
 * sisa `{}` atau `[ISI]` ⇒ GAGAL (jangan kirim; eskalasi).
 *
 * Penanda dari BAGIAN KARTU (D-54, G4I-20; ADR-0023 tambahan 26 Des 2026) — diisi dari teks Kartu Program aktif (`source_text` versi terbit), bukan dari model:
 * - `{jumlah unit dari bagian N}`: angka "<n> unit kompetensi" pada baris bagian N yang diawali KODE baris jadwal (mis. "TOTL4 LEVEL 4 …: … 14 unit kompetensi.").
 * - `{Fasilitas jenjang dari bagian N}`: isi baris bagian N berbentuk "<KODE> FASILITAS: …".
 * Tepat satu baris dan satu nilai harus ditemukan; tidak ada teks kartu / bagian / baris / angka, atau lebih dari satu kandidat ⇒ GAGAL
 * (`data_kartu_tidak_ditemukan:…` / `data_kartu_ambigu:…`) ⇒ eskalasi. Kode tidak pernah menebak atau menjumlahkan angka.
 */
import type { BatchRow } from "./batches";
import { JADWAL_COLUMNS } from "./batches";
import { extractSectionLines } from "./card-sections";
import { formatCutoffWib, normalisasiSel } from "./cells";

const FORBIDDEN = new Set(["status", "kuota", "flyer", "catatan internal"]);
const MAX_TEMPLATE = 4000;
const MAX_LINES = 120;

export type BriefResult = { ok: true; text: string } | { ok: false; reason: string };
/** Kartu Program aktif tempat template berasal; teksnya sumber penanda `{… dari bagian N}`. */
export type BriefCardSource = { sourceText: string | null | undefined };

type Fail = { fail: string };
const CARD_FIELD = /^(jumlah unit|fasilitas jenjang) dari bagian (\d{1,2})$/i;
const MAX_CARD_VALUE = 600;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Nilai penanda bagian kartu. undefined = bukan penanda bagian kartu; null = tanpa baris jadwal (baris brief dibuang, sama dengan kolom jadwal). */
function cardValue(header: string, row: BatchRow | null, card: BriefCardSource | undefined): string | null | Fail | undefined {
  const m = CARD_FIELD.exec(header.trim());
  if (!m) return undefined;
  const label = header.trim().slice(0, 40);
  if (!row) return null;
  const notFound: Fail = { fail: `data_kartu_tidak_ditemukan:${label}` };
  const section = extractSectionLines(card?.sourceText, Number(m[2]));
  const kode = row.kode.trim();
  if (!section || !kode) return notFound;
  const startsWithKode = new RegExp(`^\\s*${escapeRe(kode)}\\s+`, "i");
  const fasilitas = new RegExp(`^\\s*${escapeRe(kode)}\\s+FASILITAS\\s*:\\s*(.*)$`, "i");
  if (m[1]!.toLowerCase() === "fasilitas jenjang") {
    const hits = section.map((l) => fasilitas.exec(l)).filter((x): x is RegExpExecArray => !!x);
    if (hits.length > 1) return { fail: `data_kartu_ambigu:${label}` };
    const v = hits.length ? normalisasiSel(hits[0]![1]) : null;
    if (!v || v.length > MAX_CARD_VALUE) return notFound;
    return v;
  }
  const values = new Set<string>();
  for (const l of section) {
    if (!startsWithKode.test(l) || fasilitas.test(l)) continue;
    for (const u of l.matchAll(/(?<![\d.,])(\d{1,3})\s+unit\s+kompetensi\b/gi)) values.add(String(Number(u[1])));
  }
  if (values.size > 1) return { fail: `data_kartu_ambigu:${label}` };
  const [v] = [...values];
  return v && v !== "0" ? v : notFound;
}

function valueOf(row: BatchRow | null, header: string): string | null | undefined {
  const h = header.trim().toLowerCase();
  if (FORBIDDEN.has(h)) return undefined;
  const col = JADWAL_COLUMNS.find((c) => c.header.toLowerCase() === h);
  if (!col) return undefined;
  if (!row) return null;
  if (col.field === "cutoffAt") return row.cutoffAt ? formatCutoffWib(row.cutoffAt) : null;
  const raw = row[col.field];
  return typeof raw === "string" ? normalisasiSel(raw) : null;
}

/** `row` = null untuk program SESUAI PERMINTAAN/TANPA HARGA (tanpa baris jadwal): semua baris ber-placeholder dibuang, teks tetap lainnya dikirim. */
export function renderBrief(template: string | null | undefined, row: BatchRow | null, card?: BriefCardSource): BriefResult {
  if (!template || !template.trim()) return { ok: false, reason: "tanpa_template" };
  if (template.length > MAX_TEMPLATE) return { ok: false, reason: "template_terlalu_panjang" };
  const lines = template.split(/\r?\n/);
  if (lines.length > MAX_LINES) return { ok: false, reason: "template_terlalu_panjang" };
  let bad: string | null = null;
  const cardCache = new Map<string, ReturnType<typeof cardValue>>();
  /** Penanda bagian kartu, lalu kolom jadwal. Gagal mencatat alasan di `bad` (sama seperti sebelumnya) dan mengembalikan undefined. */
  const resolve = (header: string): string | null | undefined => {
    const key = header.trim().toLowerCase();
    if (!cardCache.has(key)) cardCache.set(key, cardValue(header, row, card));
    const fromCard = cardCache.get(key);
    if (fromCard !== undefined) {
      if (fromCard !== null && typeof fromCard === "object") { bad = fromCard.fail; return undefined; }
      return fromCard;
    }
    const v = valueOf(row, header);
    if (v === undefined) bad = `kolom_tidak_dikenal:${header.trim().slice(0, 30)}`;
    return v;
  };
  const out: string[] = [];
  for (const original of lines) {
    let removed = false;
    let line = original.replace(/\{jika ada ([^:{}]{1,40}):\s*"([^"{}]{0,200}(?:\{[^{}]{1,40}\}[^"{}]{0,200}){0,4})"\}/gi, (_m, header: string, inner: string) => {
      const v = resolve(header);
      if (v === undefined) return "";
      if (v === null) return "";
      return inner.replace(/\{([^{}]{1,40})\}/g, (_x, h: string) => {
        const iv = resolve(h);
        if (iv === undefined) return "";
        if (iv === null) { removed = true; return ""; }
        return iv;
      });
    });
    line = line.replace(/\{([A-Za-z0-9._-]{2,30}):\s*"([^"{}]{0,300})"\}/g, (_m, kode: string, inner: string) => (row && row.kode.trim().toLowerCase() === kode.toLowerCase() ? inner : ""));
    line = line.replace(/\{([^{}]{1,40})\}/g, (_m, header: string) => {
      const v = resolve(header);
      if (v === undefined) return "";
      if (v === null) { removed = true; return ""; }
      return v;
    });
    if (bad) return { ok: false, reason: bad };
    if (removed) continue;
    out.push(line);
  }
  const text = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return { ok: false, reason: "brief_kosong" };
  if (/[{}]/.test(text) || /\[ISI\]/i.test(text)) return { ok: false, reason: "placeholder_tersisa" };
  return { ok: true, text };
}
