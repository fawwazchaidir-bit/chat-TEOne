/**
 * Perender BRIEF dari template Kartu Program (Tahap 4 butir 11; ADR-0023; J8-06, Agent Spec "isi dari baris jadwal, kirim apa adanya").
 * Brief disusun OLEH KODE dari baris jadwal yang terbukti layak — model tidak menulis angka/tanggal brief. Fungsi murni (tanpa DB/waktu).
 *
 * Sintaks template: `{Judul kolom}` (judul = kolom Jadwal Aktif, tanpa membedakan huruf besar/kecil) dan `{jika ada DP: ", DP {DP}"}`.
 * Aturan pemilik: "Baris yang nilainya kosong, '-', atau [ISI] dihapus dari brief" → baris yang memuat nilai kosong dibuang utuh.
 * Kondisi menurut KODE program: `{TOTL6: "teks"}` (teks hanya dipakai bila KODE baris = TOTL6).
 * Kolom yang TIDAK boleh dipakai brief: Status, Kuota, Flyer, Catatan internal (mis. kuota tidak diberikan ke model/pelanggan; audit A-2). Pola tak dikenal,
 * sisa `{}` atau `[ISI]` ⇒ GAGAL (jangan kirim; eskalasi).
 */
import type { BatchRow } from "./batches";
import { JADWAL_COLUMNS } from "./batches";
import { formatCutoffWib, normalisasiSel } from "./cells";

const FORBIDDEN = new Set(["status", "kuota", "flyer", "catatan internal"]);
const MAX_TEMPLATE = 4000;
const MAX_LINES = 120;

export type BriefResult = { ok: true; text: string } | { ok: false; reason: string };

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
export function renderBrief(template: string | null | undefined, row: BatchRow | null): BriefResult {
  if (!template || !template.trim()) return { ok: false, reason: "tanpa_template" };
  if (template.length > MAX_TEMPLATE) return { ok: false, reason: "template_terlalu_panjang" };
  const lines = template.split(/\r?\n/);
  if (lines.length > MAX_LINES) return { ok: false, reason: "template_terlalu_panjang" };
  let bad: string | null = null;
  const out: string[] = [];
  for (const original of lines) {
    let removed = false;
    let line = original.replace(/\{jika ada ([^:{}]{1,40}):\s*"([^"{}]{0,200}(?:\{[^{}]{1,40}\}[^"{}]{0,200}){0,4})"\}/gi, (_m, header: string, inner: string) => {
      const v = valueOf(row, header);
      if (v === undefined) { bad = `kolom_tidak_dikenal:${header.trim().slice(0, 30)}`; return ""; }
      if (v === null) return "";
      return inner.replace(/\{([^{}]{1,40})\}/g, (_x, h: string) => {
        const iv = valueOf(row, h);
        if (iv === undefined) { bad = `kolom_tidak_dikenal:${h.trim().slice(0, 30)}`; return ""; }
        if (iv === null) { removed = true; return ""; }
        return iv;
      });
    });
    line = line.replace(/\{([A-Za-z0-9._-]{2,30}):\s*"([^"{}]{0,300})"\}/g, (_m, kode: string, inner: string) => (row && row.kode.trim().toLowerCase() === kode.toLowerCase() ? inner : ""));
    line = line.replace(/\{([^{}]{1,40})\}/g, (_m, header: string) => {
      const v = valueOf(row, header);
      if (v === undefined) { bad = `kolom_tidak_dikenal:${header.trim().slice(0, 30)}`; return ""; }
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
