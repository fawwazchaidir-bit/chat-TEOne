/**
 * Sel JADWAL AKTIF: normalisasi dan penguraian TANPA MENEBAK nilai (D-25; AGENTS §8: jika ragu, jangan kirim).
 * Semua fungsi murni (tanpa database, tanpa waktu sistem) agar dapat diuji pada kasus batas.
 *
 * Aturan umum: sel `[ISI]`, kosong, atau hanya tanda hubung ("-", "–", "—") adalah PLACEHOLDER → bukan nilai (NULL).
 * Teks selain itu disimpan APA ADANYA (hanya spasi tepi/ganda dan karakter tak terlihat dibersihkan), karena penjaga keluaran
 * mencocokkan teks persis; kode tidak memformat ulang harga atau tanggal milik pemilik.
 */

/** Karakter kontrol C0/C1 dan karakter lebar-nol/penanda arah yang dapat menyelundupkan isi tak terlihat. */
const HIDDEN_RANGES: readonly (readonly [number, number])[] = [
  [0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x7f, 0x9f], // kontrol C0/C1 (tab, LF, CR dibiarkan: ditangani sebagai spasi)
  [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x2064], [0xfeff, 0xfeff], // lebar-nol dan penanda arah teks
];
export function stripHidden(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0) as number;
    if (!HIDDEN_RANGES.some(([a, b]) => c >= a && c <= b)) out += ch;
  }
  return out;
}

export function isPlaceholder(raw: string | null | undefined): boolean {
  if (raw == null) return true;
  const s = stripHidden(raw.normalize("NFKC")).trim();
  if (s === "" || /^[-–—]+$/.test(s)) return true;
  return /\[\s*isi\s*\]/i.test(s);
}

/** Placeholder → null. Selain itu: teks dengan spasi tepi dibuang, urutan spasi/tab/baris baru diringkas menjadi satu spasi. */
export function normalisasiSel(raw: string | null | undefined): string | null {
  if (isPlaceholder(raw)) return null;
  return stripHidden((raw as string).normalize("NFKC")).replace(/\s+/g, " ").trim();
}

// ───────────── Cut-off (WIB, tanpa DST: UTC+7) ─────────────
const WIB_OFFSET_HOURS = 7;
const CUTOFF = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*(WIB)$/i;

export type CutoffResult = { ok: true; value: Date | null } | { ok: false; reason: string };

/**
 * "2027-01-15 23:59 WIB" (juga "23.59", dan detik opsional) → instan mutlak. Placeholder → `value: null` (batch tidak akan pernah terbuka).
 * Menolak: zona selain WIB, tanggal tanpa jam (tidak diasumsikan 23:59:59), format tanggal selain YYYY-MM-DD (D/M vs M/D ambigu), tanggal kalender tidak sah.
 */
export function parseCutoffWib(raw: string | null | undefined): CutoffResult {
  const s = normalisasiSel(raw);
  if (s === null) return { ok: true, value: null };
  const m = CUTOFF.exec(s);
  if (!m) return { ok: false, reason: "Cut-off harus berformat \"YYYY-MM-DD HH:mm WIB\" (contoh: 2027-01-15 23:59 WIB); tanggal tanpa jam atau zona selain WIB tidak diterima." };
  const [y, mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
  const sec = m[6] === undefined ? 0 : Number(m[6]);
  if (mo < 1 || mo > 12 || h > 23 || mi > 59 || sec > 59) return { ok: false, reason: "Cut-off berisi bulan/jam/menit/detik di luar rentang." };
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return { ok: false, reason: "Cut-off berisi tanggal kalender yang tidak ada." };
  return { ok: true, value: new Date(Date.UTC(y, mo - 1, d, h - WIB_OFFSET_HOURS, mi, sec)) };
}

const p2 = (n: number) => String(n).padStart(2, "0");
/** Tampilan WIB yang dapat dibaca ulang oleh `parseCutoffWib` (detik hanya bila bukan 0). */
export function formatCutoffWib(d: Date): string {
  const w = new Date(d.getTime() + WIB_OFFSET_HOURS * 3_600_000);
  const base = `${w.getUTCFullYear()}-${p2(w.getUTCMonth() + 1)}-${p2(w.getUTCDate())} ${p2(w.getUTCHours())}:${p2(w.getUTCMinutes())}`;
  return `${w.getUTCSeconds() === 0 ? base : `${base}:${p2(w.getUTCSeconds())}`} WIB`;
}

// ───────────── Status manual ─────────────
export const MANUAL_STATUSES = ["buka", "tutup", "penuh", "belum_ada_jadwal"] as const;
export type ManualStatus = (typeof MANUAL_STATUSES)[number];
export const MANUAL_STATUS_LABEL: Record<ManualStatus, string> = { buka: "Buka", tutup: "Tutup", penuh: "Penuh", belum_ada_jadwal: "Belum ada jadwal" };

export type StatusResult = { ok: true; value: ManualStatus } | { ok: false; reason: string };

/** Hanya empat nilai dari template ("Buka / Tutup / Penuh / Belum ada jadwal"); placeholder atau nilai lain DITOLAK (tidak ditebak). */
export function parseManualStatus(raw: string | null | undefined): StatusResult {
  const s = normalisasiSel(raw);
  if (s === null) return { ok: false, reason: "Status wajib diisi: Buka, Tutup, Penuh, atau Belum ada jadwal." };
  const key = s.toLowerCase().replace(/[\s_]+/g, " ");
  const hit = (Object.entries(MANUAL_STATUS_LABEL) as [ManualStatus, string][]).find(([, label]) => label.toLowerCase() === key);
  return hit ? { ok: true, value: hit[0] } : { ok: false, reason: `Status "${s.slice(0, 40)}" tidak dikenal; gunakan Buka, Tutup, Penuh, atau Belum ada jadwal.` };
}

// ───────────── Link pendaftaran ─────────────
export type UrlResult = { ok: true; value: string | null } | { ok: false; reason: string };

/**
 * Hanya tautan https resmi yang spesifik: bukan halaman utama situs (tanpa path/query/fragmen), tanpa kredensial, bukan alamat IP/localhost, tanpa spasi, ≤ 2000 karakter.
 * Placeholder → `value: null` (tidak ada tautan; AI tidak boleh mengirim tautan apa pun untuk batch itu).
 */
export function validateRegistrationUrl(raw: string | null | undefined): UrlResult {
  const s = normalisasiSel(raw);
  if (s === null) return { ok: true, value: null };
  if (s.length > 2000 || /\s/.test(s)) return { ok: false, reason: "Link pendaftaran tidak boleh berisi spasi atau lebih dari 2000 karakter." };
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return { ok: false, reason: "Link pendaftaran bukan URL yang sah." };
  }
  if (u.protocol !== "https:") return { ok: false, reason: "Link pendaftaran harus memakai https." };
  if (u.username || u.password) return { ok: false, reason: "Link pendaftaran tidak boleh memuat nama pengguna/kata sandi." };
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || /^[\d.]+$/.test(host) || host.startsWith("[") || host === "localhost") return { ok: false, reason: "Link pendaftaran harus memakai nama domain publik (bukan alamat IP/localhost)." };
  if ((u.pathname === "/" || u.pathname === "") && !u.search && !u.hash) return { ok: false, reason: "Link pendaftaran tidak boleh berupa halaman utama situs; gunakan tautan pendaftaran yang spesifik." };
  return { ok: true, value: s };
}

// ───────────── Pencocokan KODE ─────────────
/** KODE program dicocokkan PERSIS (tanpa spasi tepi, tanpa membedakan huruf besar/kecil): HACCP ≠ PHACCP, TOTL3 ≠ TOTL4, KPK ≠ KPW. */
export const kodeSama = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
