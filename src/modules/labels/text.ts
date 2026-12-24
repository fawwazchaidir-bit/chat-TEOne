/**
 * Bagian MURNI (tanpa database) dari label: normalisasi nama, normalisasi pencocokan, dan evaluasi kondisi kata/frasa.
 *
 * Pencocokan bersifat LITERAL (prompt Tahap 5 §6): normalisasi hanya huruf besar/kecil dan spasi. Ia TIDAK memahami maksud atau
 * penyangkalan — "tidak mau daftar" tetap cocok dengan frasa "daftar". UI wajib menjelaskan hal ini (`LITERAL_MATCH_NOTICE`).
 */
import { badRequest } from "@/lib/errors";

export const LITERAL_MATCH_NOTICE =
  "Pencocokan kata/frasa bersifat literal: huruf besar/kecil dan spasi diabaikan, tetapi sistem TIDAK memahami maksud atau penyangkalan pelanggan " +
  "(mis. \"tidak jadi daftar\" tetap cocok dengan frasa \"daftar\"). Tinjau hasilnya sebelum mengandalkannya.";

export const MAX_PHRASES = 20;
export const MAX_PHRASE_LEN = 100;
/** Hanya bagian awal pesan yang dievaluasi (batas kerja; pesan WhatsApp teks ≤ 4096 karakter). */
export const MAX_TEXT_LEN = 4096;

/** Nama label/aturan/pipeline: tanpa spasi tepi dan tanpa spasi ganda (agar dua nama tidak tampak sama tetapi berbeda). */
export const normalizeName = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();

/** Normalisasi untuk pencocokan: huruf kecil + spasi dipadatkan (spasi, tab, baris baru → satu spasi). */
export const normalizeForMatch = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

export const isHexColor = (c: string) => /^#[0-9a-fA-F]{6}$/.test(c);

export type RuleCondition = { phrases: string[]; mode: "any" | "all" };

/** Memvalidasi dan menormalkan daftar frasa: 1–20 frasa unik (setelah normalisasi), masing-masing 1–100 karakter. */
export function cleanPhrases(input: unknown): string[] {
  if (!Array.isArray(input)) throw badRequest("Daftar kata/frasa wajib berupa daftar.", undefined, "VALIDATION_ERROR");
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") throw badRequest("Setiap kata/frasa harus berupa teks.", undefined, "VALIDATION_ERROR");
    const p = normalizeForMatch(raw);
    if (!p) continue; // frasa kosong diabaikan
    if (p.length > MAX_PHRASE_LEN) throw badRequest(`Kata/frasa terlalu panjang (maks. ${MAX_PHRASE_LEN} karakter).`, undefined, "VALIDATION_ERROR");
    if (!out.includes(p)) out.push(p);
  }
  if (out.length < 1) throw badRequest("Isi minimal satu kata/frasa.", undefined, "VALIDATION_ERROR");
  if (out.length > MAX_PHRASES) throw badRequest(`Maksimal ${MAX_PHRASES} kata/frasa per aturan.`, undefined, "VALIDATION_ERROR");
  return out;
}

export type PhraseResult = { matched: boolean; hits: string[]; reason: string };

/** Mengevaluasi kondisi terhadap teks pesan. `any` = salah satu frasa; `all` = semua frasa. Teks kosong ⇒ tidak cocok. */
export function evaluatePhrases(text: string | null | undefined, c: RuleCondition): PhraseResult {
  const t = normalizeForMatch((text ?? "").slice(0, MAX_TEXT_LEN));
  if (!t) return { matched: false, hits: [], reason: "pesan_tanpa_teks" };
  const phrases = c.phrases.map(normalizeForMatch).filter(Boolean);
  if (phrases.length === 0) return { matched: false, hits: [], reason: "aturan_tanpa_frasa" };
  const hits = phrases.filter((p) => t.includes(p));
  const matched = c.mode === "all" ? hits.length === phrases.length : hits.length > 0;
  return { matched, hits, reason: matched ? (c.mode === "all" ? "semua_frasa_ditemukan" : "frasa_ditemukan") : hits.length ? "sebagian_frasa_saja" : "frasa_tidak_ditemukan" };
}

export const REASON_LABEL: Record<string, string> = {
  pesan_tanpa_teks: "Pesan tidak berisi teks",
  aturan_tanpa_frasa: "Aturan tidak memiliki kata/frasa",
  semua_frasa_ditemukan: "Semua kata/frasa ditemukan",
  frasa_ditemukan: "Ada kata/frasa yang ditemukan",
  sebagian_frasa_saja: "Hanya sebagian kata/frasa yang ditemukan (aturan meminta semuanya)",
  frasa_tidak_ditemukan: "Tidak ada kata/frasa yang ditemukan",
  label_diarsipkan: "Label tujuan sudah diarsipkan — aturan perlu ditinjau",
  aturan_nonaktif: "Aturan sedang nonaktif",
  agent_tidak_sama: "Agent yang menempati channel berbeda dari agent aturan",
  ai_off: "AI Off pada chat ini dan aturan tidak diatur berjalan saat AI Off (D-17)",
  sebelum_aktivasi: "Pesan diterima sebelum aturan diaktifkan (tanpa backfill)",
  dihapus_admin: "Label dihapus admin setelah pesan ini diterima — tidak dipasang kembali",
  sudah_ada: "Label sudah terpasang pada chat ini",
  diterapkan: "Label dipasang",
  channel_berbeda: "Aturan untuk channel lain",
  bukan_pesan_pelanggan_baru: "Bukan pesan pelanggan baru (history, pesan keluar, atau echo tidak dievaluasi)",
};
