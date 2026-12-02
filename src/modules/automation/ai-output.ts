/**
 * Keluaran model untuk pipeline jawab (Tahap 4 butir 10; ADR-0022): pembacaan keputusan terstruktur + validasi aplikasi (pemeriksaan #9 prompt §11).
 *
 * Kontrak keluaran model (JSON, tanpa teks lain):
 *   {"keputusan":"jawab","teks":"…","program":"KODE"|null,"kode_batch":"…"|null,"sertakan_tautan":true|false}
 *   {"keputusan":"eskalasi","alasan":"<salah satu alasan eskalasi>","ringkasan":"…"}
 * Model TIDAK menulis URL: tautan disisipkan KODE hanya setelah kelayakan jadwal terbukti (ADR-0011 §4).
 *
 * Validator ini sengaja DENY-BY-DEFAULT dan sempit (garis dasar butir 10): teks model tidak boleh memuat URL, nominal Rp, nomor telepon/email/alamat, penanda
 * internal, atau janji waktu; gaya mengikuti konfigurasi agent. Penjaga keluaran lengkap (pencocokan harga/tautan persis per kode program, brief, flyer) = butir 11.
 * Semua pola berbatas panjang (waktu linear) dan teks dipotong ke batas sebelum diperiksa.
 */
import { z } from "zod";
import { ESCALATION_REASONS, type AgentConfigV1, type EscalationReason } from "@/modules/ai-agents";
import { redactText } from "@/modules/ai-agents";
import { MODEL_KEY, SUMMARY_KEYS, type ModelSummaryData } from "./escalation-summary";

export const MAX_ANSWER_CHARS = 1000;

export type ModelDecision =
  | { kind: "jawab"; teks: string; program: string | null; kodeBatch: string | null; sertakanTautan: boolean; kirimBrief: boolean; skema: string | null }
  | { kind: "eskalasi"; alasan: EscalationReason | "tidak_dikenal"; ringkasan: string; data: ModelSummaryData }
  | { kind: "tidak_valid"; detail: string };

const answerSchema = z.object({
  keputusan: z.literal("jawab"),
  teks: z.string().max(4000),
  program: z.string().max(40).nullable().optional(),
  kode_batch: z.string().max(40).nullable().optional(),
  skema: z.string().max(60).nullable().optional(),
  sertakan_tautan: z.boolean().optional(),
  kirim_brief: z.boolean().optional(),
});
const dataField = z.string().max(400).nullish();
/** Data ringkasan opsional; bentuk yang salah TIDAK membatalkan eskalasi (diabaikan → "belum diberikan"). */
const escalateData = z.object({
  nama: dataField, organisasi: dataField, jenis_organisasi: dataField, kota: dataField, kode_program: dataField, segmen: dataField, kualifikasi: dataField, skema_batch: dataField,
  jumlah_peserta: dataField, target_waktu: dataField, pertanyaan_terakhir: dataField, tag: dataField, prioritas: dataField,
}).partial().catch({});
const escalateSchema = z.object({ keputusan: z.literal("eskalasi"), alasan: z.string().max(60), ringkasan: z.string().max(1000).optional(), data: escalateData.optional() });

/** Membaca keluaran model tanpa melempar. Pagar kode (```json) dan teks di luar objek JSON pertama diabaikan; apa pun yang tidak sah → `tidak_valid` (tidak dikirim). */
export function parseModelOutput(raw: string): ModelDecision {
  const t = raw.length > 20_000 ? raw.slice(0, 20_000) : raw;
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return { kind: "tidak_valid", detail: "bukan_json" };
  let obj: unknown;
  try { obj = JSON.parse(t.slice(a, b + 1)); } catch { return { kind: "tidak_valid", detail: "json_rusak" }; }
  const ans = answerSchema.safeParse(obj);
  if (ans.success) {
    const kirimBrief = ans.data.kirim_brief === true;
    // Teks boleh kosong HANYA bila brief dikirim (brief disusun kode dari template kartu).
    if (!kirimBrief && ans.data.teks.trim() === "") return { kind: "tidak_valid", detail: "skema_tidak_sesuai" };
    return { kind: "jawab", teks: ans.data.teks.trim(), program: ans.data.program?.trim() || null, kodeBatch: ans.data.kode_batch?.trim() || null, sertakanTautan: ans.data.sertakan_tautan === true, kirimBrief, skema: ans.data.skema?.trim() || null };
  }
  const esc = escalateSchema.safeParse(obj);
  if (esc.success) {
    const alasan = (ESCALATION_REASONS as readonly string[]).includes(esc.data.alasan) ? (esc.data.alasan as EscalationReason) : "tidak_dikenal";
    const raw = esc.data.data ?? {};
    const data: ModelSummaryData = { tag: raw.tag, prioritas: raw.prioritas };
    for (const k of SUMMARY_KEYS) data[k] = (raw as Record<string, string | null | undefined>)[MODEL_KEY[k]];
    return { kind: "eskalasi", alasan, ringkasan: (esc.data.ringkasan ?? "").trim(), data };
  }
  return { kind: "tidak_valid", detail: "skema_tidak_sesuai" };
}

const URL_RE = /https?:\/\/|www\.|\b[a-z0-9-]{1,40}\.(?:com|id|co|net|org|link|me|io|ly|app|my\.id|sch\.id)\b/i;
const PRICE_RE = /\b(?:rp|idr|usd)\.?\s{0,2}\d|\d[\d.,]{0,15}\s{0,2}(?:juta|ribu|rb|jt)\b|\b\d{1,3}(?:\.\d{3}){1,3}\b|\b[a-z]{3,12}\s{1,3}(?:juta|ribu)\b|\brupiah\b/i;
const INTERNAL_MARKERS = String.raw`\bT\d{2}\b|\bD-\d{2}\b|belum dapat|BELUM DAPAT|\bLEAD_[A-Z0-9_]{1,30}|\bWAITLIST\b|\bP[1-3]\b`;
const INTERNAL_RE = new RegExp(`${INTERNAL_MARKERS}|\\binternal\\b`);
/** Untuk teks susunan KODE dari template pemilik: kata biasa "internal" sah (mis. "kebijakan internal" koperasi); penanda khusus tetap diblokir. */
const INTERNAL_MARKERS_RE = new RegExp(INTERNAL_MARKERS);
const TIME_PROMISE_RE = /jam kerja|maksimal\s{0,2}\d{1,3}\s{0,2}(?:jam|menit|hari)|dalam\s{0,2}\d{1,3}\s{0,2}(?:jam|menit)|segera dihubungi/i;
const PROMO_RE = /\b(?:promo|diskon|potongan harga|harga coret|early ?bird|cashback|(?:kuota|tempat|kursi|slot|jumlah)\s{1,3}terbatas|terbatas hanya)\b/i;
const SHEET_RE = /\b(?:kartu jadwal|jadwal aktif|agent spec|spreadsheet|sheet|system prompt|instruksi sistem)\b/i;
const EMOJI_RE = /\p{Extended_Pictographic}/gu;

export type ValidationResult = { ok: true } | { ok: false; rule: string };

/** Aturan GAYA yang boleh diperbaiki SEKALI oleh model (butir 11); pelanggaran lain (isi: URL/harga/internal/janji/promo/data pribadi) langsung eskalasi. */
export const FIXABLE_RULES: ReadonlySet<string> = new Set(["terlalu_panjang", "emoji_tidak_diizinkan", "terlalu_banyak_kalimat", "kalimat_terlalu_panjang", "terlalu_banyak_pertanyaan"]);

/** Aturan ISI saja (tanpa gaya) — untuk teks yang disusun kode (brief dari template kartu) yang dikecualikan dari batas gaya. */
export function validateContentOnly(text: string, o: { trustedTemplate?: boolean } = {}): ValidationResult {
  const t = text.trim();
  if (t.length === 0) return { ok: false, rule: "kosong" };
  if (URL_RE.test(t)) return { ok: false, rule: "url_dari_model" };
  if (PRICE_RE.test(t)) return { ok: false, rule: "nominal_dari_model" };
  if ((o.trustedTemplate ? INTERNAL_MARKERS_RE : INTERNAL_RE).test(t)) return { ok: false, rule: "teks_internal" };
  if (TIME_PROMISE_RE.test(t)) return { ok: false, rule: "janji_waktu" };
  if (PROMO_RE.test(t)) return { ok: false, rule: "promo_atau_kuota" };
  if (SHEET_RE.test(t)) return { ok: false, rule: "nama_sheet_internal" };
  const r = redactText(t);
  if (r.counts.telepon + r.counts.email + r.counts.alamat + r.counts.identitas > 0) return { ok: false, rule: "data_pribadi" };
  return { ok: true };
}

/** Pemeriksaan #9 (sebelum kirim). Pesan "ragu → jangan kirim": setiap pelanggaran = tidak dikirim. */
export function validateAnswerText(text: string, cfg: Pick<AgentConfigV1, "batasGaya" | "emoji">): ValidationResult {
  const t = text.trim();
  if (t.length === 0) return { ok: false, rule: "kosong" };
  if (t.length > MAX_ANSWER_CHARS) return { ok: false, rule: "terlalu_panjang" };
  if (URL_RE.test(t)) return { ok: false, rule: "url_dari_model" };
  if (PRICE_RE.test(t)) return { ok: false, rule: "nominal_dari_model" };
  if (INTERNAL_RE.test(t)) return { ok: false, rule: "teks_internal" };
  if (TIME_PROMISE_RE.test(t)) return { ok: false, rule: "janji_waktu" };
  if (PROMO_RE.test(t)) return { ok: false, rule: "promo_atau_kuota" };
  if (SHEET_RE.test(t)) return { ok: false, rule: "nama_sheet_internal" };
  const r = redactText(t);
  if (r.counts.telepon + r.counts.email + r.counts.alamat + r.counts.identitas > 0) return { ok: false, rule: "data_pribadi" };
  const emojis = t.match(EMOJI_RE) ?? [];
  if (emojis.length > 0) {
    if (cfg.emoji.mode === "tidak") return { ok: false, rule: "emoji_tidak_diizinkan" };
    const allowed = new Set(cfg.emoji.diizinkan.map((e) => e.replace(/️/g, "")));
    if (emojis.some((e) => !allowed.has(e.replace(/️/g, "")))) return { ok: false, rule: "emoji_tidak_diizinkan" };
  }
  const plain = t.replace(EMOJI_RE, " ").replace(/️/g, "");
  const sentences = plain.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length > cfg.batasGaya.maksKalimat) return { ok: false, rule: "terlalu_banyak_kalimat" };
  if (sentences.some((s) => s.split(/\s+/).filter(Boolean).length > cfg.batasGaya.maksKataPerKalimat)) return { ok: false, rule: "kalimat_terlalu_panjang" };
  if ((plain.match(/\?/g) ?? []).length > cfg.batasGaya.maksPertanyaan) return { ok: false, rule: "terlalu_banyak_pertanyaan" };
  return { ok: true };
}
