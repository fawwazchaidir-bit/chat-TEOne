/**
 * Ringkasan eskalasi format Agent Spec (J8-08; ADR-0024). Fungsi murni. Model hanya mengusulkan isi; KODE yang menyusun, membersihkan, dan membatasi nilai.
 *   Nama | Organisasi | Jenis organisasi | Kota | Kode program | Segmen | Kualifikasi/pengalaman | Skema & batch | Jumlah peserta | Target waktu |
 *   Pertanyaan terakhir | Pemicu eskalasi | Status | Tag | Prioritas        (data yang belum diberikan = "belum diberikan")
 * Status/Pemicu ditentukan KODE (bukan model). Tag dan Prioritas hanya nilai yang dikenal Agent Spec; selain itu "belum diberikan".
 */
import { REASON_LABEL, type EscalationReason } from "@/modules/ai-agents";

export const NOT_GIVEN = "belum diberikan";
export const SUMMARY_KEYS = ["nama", "organisasi", "jenisOrganisasi", "kota", "kodeProgram", "segmen", "kualifikasi", "skemaBatch", "jumlahPeserta", "targetWaktu", "pertanyaanTerakhir"] as const;
export type SummaryKey = (typeof SUMMARY_KEYS)[number];
export const SUMMARY_LABEL: Record<SummaryKey, string> = {
  nama: "Nama", organisasi: "Organisasi", jenisOrganisasi: "Jenis organisasi", kota: "Kota", kodeProgram: "Kode program", segmen: "Segmen", kualifikasi: "Kualifikasi/pengalaman",
  skemaBatch: "Skema & batch", jumlahPeserta: "Jumlah peserta", targetWaktu: "Target waktu", pertanyaanTerakhir: "Pertanyaan terakhir",
};
/** Kunci JSON dari model (snake_case) → kunci ringkasan. */
export const MODEL_KEY: Record<SummaryKey, string> = {
  nama: "nama", organisasi: "organisasi", jenisOrganisasi: "jenis_organisasi", kota: "kota", kodeProgram: "kode_program", segmen: "segmen", kualifikasi: "kualifikasi",
  skemaBatch: "skema_batch", jumlahPeserta: "jumlah_peserta", targetWaktu: "target_waktu", pertanyaanTerakhir: "pertanyaan_terakhir",
};
export const SEGMEN = ["SPPG", "HOTEL", "RESTO", "KATERING", "OWNER", "PENGAJAR", "KOPERASI", "SEKOLAH/KAMPUS", "INSTANSI", "PERUSAHAAN", "KOMUNITAS", "LAINNYA"] as const;
export const TAGS = ["WAITLIST", "LEAD_INHOUSE", "LEAD_KEMITRAAN", "KELUHAN"] as const;
export const PRIORITAS = ["P1", "P2", "P3"] as const;
export type EscalationStatus = "ESKALASI" | "TIDAK_ADA_RESPON";

export type ModelSummaryData = Partial<Record<SummaryKey | "tag" | "prioritas", string | null | undefined>>;
export type EscalationSummary = {
  v: 1;
  fields: Record<SummaryKey, string>;
  pemicu: string;
  status: EscalationStatus;
  tag: string;
  prioritas: string;
  /** Ringkasan bebas dari model (kebutuhan pelanggan), dibersihkan dan dibatasi. */
  catatan: string;
};

/** Karakter kontrol dan tak terlihat → spasi (tanpa regex: aturan lint melarang karakter kontrol pada ekspresi reguler). */
const stripControl = (t: string): string => Array.from(t).map((ch) => {
  const c = ch.codePointAt(0)!;
  return c < 32 || c === 127 || (c >= 0x200b && c <= 0x200f) || (c >= 0x2028 && c <= 0x202e) || (c >= 0x2060 && c <= 0x206f) || c === 0xfeff ? " " : ch;
}).join("");
const DASH_RE = new RegExp("^(?:-|\\u2013|\\u2014|null|tidak ada|n/a)$", "i");

/** Satu baris, tanpa pemisah `|`, tanpa karakter kontrol, dibatasi panjang. Kosong → "belum diberikan". */
export function cleanValue(v: unknown, max = 200): string {
  if (typeof v !== "string") return NOT_GIVEN;
  const t = stripControl(v.normalize("NFKC")).replace(/\s+/g, " ").replace(/\|/g, "/").trim();
  if (!t || DASH_RE.test(t)) return NOT_GIVEN;
  return t.length > max ? `${t.slice(0, max - 1)}\u2026` : t;
}
const pickEnum = (v: unknown, allowed: readonly string[]): string => {
  const t = typeof v === "string" ? v.trim().toUpperCase().replace(/\s+/g, "_") : "";
  return allowed.includes(t) ? t : NOT_GIVEN;
};

const TAG_BY_REASON: Partial<Record<EscalationReason, string>> = { waitlist: "WAITLIST", keluhan: "KELUHAN" };

export function buildSummary(o: { reason: EscalationReason | "tidak_ada_respon"; data?: ModelSummaryData; ringkasan?: string; lastQuestion?: string | null; status?: EscalationStatus }): EscalationSummary {
  const d = o.data ?? {};
  const fields = Object.fromEntries(SUMMARY_KEYS.map((k) => [k, k === "segmen" ? pickEnum(d.segmen, SEGMEN) : cleanValue(d[k])])) as Record<SummaryKey, string>;
  if (fields.pertanyaanTerakhir === NOT_GIVEN && o.lastQuestion) fields.pertanyaanTerakhir = cleanValue(o.lastQuestion, 300);
  const status: EscalationStatus = o.status ?? "ESKALASI";
  const byReason = o.reason === "tidak_ada_respon" ? undefined : TAG_BY_REASON[o.reason];
  const modelTag = pickEnum(d.tag, TAGS);
  // Tag dari alasan yang pasti (waitlist/keluhan) mengalahkan usulan model; LEAD_* hanya dari model dan hanya untuk alasan lead_b2b.
  const isLead = o.reason === "lead_b2b" || o.reason === "haccp_akhir"; // kartu HACCP langkah 6 mewajibkan LEAD_INHOUSE (audit PR #36 P-8)
  const tag = byReason ?? (isLead && modelTag.startsWith("LEAD_") ? modelTag : NOT_GIVEN);
  const prioritas = o.reason === "tidak_ada_respon" ? "P3" : isLead ? pickEnum(d.prioritas, PRIORITAS) : NOT_GIVEN;
  return {
    v: 1, fields, status, tag, prioritas,
    pemicu: o.reason === "tidak_ada_respon" ? "Pelanggan diam 24 jam (D-31)" : REASON_LABEL[o.reason],
    catatan: cleanValue(o.ringkasan ?? "", 600),
  };
}

/** Satu baris berformat Agent Spec (untuk tampilan/ekspor). */
export function formatSummaryLine(s: EscalationSummary): string {
  const f = s.fields;
  return [f.nama, f.organisasi, f.jenisOrganisasi, f.kota, f.kodeProgram, f.segmen, f.kualifikasi, f.skemaBatch, f.jumlahPeserta, f.targetWaktu, f.pertanyaanTerakhir, s.pemicu, s.status, s.tag, s.prioritas].join(" | ");
}
