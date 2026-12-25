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
import { MODEL_ESCALATION_REASONS, type AgentConfigV1, type EscalationReason } from "@/modules/ai-agents";
import { redactText } from "@/modules/ai-agents";
import { containsLinkLike, FREE_CLAIM_RE, moneyMentionsIn } from "@/modules/shared/fact-text";
import { MODEL_KEY, SUMMARY_KEYS, type ModelSummaryData } from "./escalation-summary";

export const MAX_ANSWER_CHARS = 1000;

/** Enum tebakan sapaan dari model (R70-05). */
export type SapaanTebakan = "Pak" | "Bu";
/** Hanya "Pak" atau "Bu" persis; selain itu (null, huruf kecil, "Bapak/Ibu", angka, objek, kalimat) dianggap tidak ada. Tidak pernah menggagalkan jawaban. */
export const sapaanTebakanOf = (v: unknown): SapaanTebakan | undefined => (v === "Pak" || v === "Bu" ? v : undefined);

export type ModelDecision =
  | { kind: "jawab"; teks: string; program: string | null; kodeBatch: string | null; sertakanTautan: boolean; kirimBrief: boolean; sertakanAlamat: boolean; /** G4I-03: minta KODE menyisipkan baris persyaratan resmi dari Kartu Program (model tidak menulis isinya) */ sertakanPersyaratan: boolean; skema: string | null; /** Nama yang DIKETIK pelanggan (dinyatakan model; diperiksa kode terhadap pesan pelanggan). Tidak ada kuncinya bila model tidak menyebut nama. */ namaPelanggan?: string; /** Kota/kualifikasi yang DIKETIK pelanggan (dinyatakan model; diperiksa kode terhadap pesan pelanggan sebelum disimpan, ADR-0036). */ kotaPelanggan?: string; kualifikasiPelanggan?: string; /** Tebakan sapaan dari NAMA (R70-05; D-38 pilihan (i)): hanya "Pak" atau "Bu", divalidasi KODE sebagai enum (nilai lain = tidak ada). Tidak ada kuncinya bila model tidak menebak. */ sapaanPelanggan?: SapaanTebakan }
  | { kind: "eskalasi"; alasan: EscalationReason | "tidak_dikenal"; ringkasan: string; data: ModelSummaryData }
  | { kind: "tidak_valid"; detail: string };

/** Bidang memori dari model: hanya string tidak kosong ≤ 300 karakter yang diteruskan ke penyaring KODE; selain itu diabaikan (bukan alasan menahan jawaban). */
const textOf = (v: unknown): string | undefined => (typeof v === "string" && v.trim() && v.length <= 300 ? v.trim() : undefined);
const answerSchema = z.object({
  keputusan: z.literal("jawab"),
  teks: z.string().max(4000),
  program: z.string().max(40).nullable().optional(),
  kode_batch: z.string().max(40).nullable().optional(),
  skema: z.string().max(60).nullable().optional(),
  sertakan_tautan: z.boolean().optional(),
  kirim_brief: z.boolean().optional(),
  sertakan_alamat: z.boolean().optional(),
  sertakan_persyaratan: z.boolean().optional(), // G4I-03: persyaratan resmi disisipkan KODE dari Kartu Program; model tidak menulis isinya
  nama_pelanggan: z.string().max(80).nullable().optional(),
  kota_pelanggan: z.unknown().optional(), // bidang memori OPSIONAL: nilai buruk (terlalu panjang/bukan teks) tidak boleh menggagalkan jawaban; KODE yang menyaring (customer-facts)
  kualifikasi_pelanggan: z.unknown().optional(),
  sapaan_pelanggan: z.unknown().optional(), // R70-05: enum "Pak"|"Bu"|null disaring KODE (sapaanTebakanOf); nilai lain diabaikan, bukan alasan menahan jawaban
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
    return { kind: "jawab", teks: ans.data.teks.trim(), program: ans.data.program?.trim() || null, kodeBatch: ans.data.kode_batch?.trim() || null, sertakanTautan: ans.data.sertakan_tautan === true, kirimBrief, sertakanAlamat: ans.data.sertakan_alamat === true, sertakanPersyaratan: ans.data.sertakan_persyaratan === true, skema: ans.data.skema?.trim() || null, ...(ans.data.nama_pelanggan?.trim() ? { namaPelanggan: ans.data.nama_pelanggan.trim() } : {}), ...(textOf(ans.data.kota_pelanggan) ? { kotaPelanggan: textOf(ans.data.kota_pelanggan) } : {}), ...(textOf(ans.data.kualifikasi_pelanggan) ? { kualifikasiPelanggan: textOf(ans.data.kualifikasi_pelanggan) } : {}), ...(sapaanTebakanOf(ans.data.sapaan_pelanggan) ? { sapaanPelanggan: sapaanTebakanOf(ans.data.sapaan_pelanggan) } : {}) };
  }
  const esc = escalateSchema.safeParse(obj);
  if (esc.success) {
    // Ejaan non-kanonik (huruf besar, spasi, tanda hubung) dibakukan agar alasan prioritas ("Minta-Manusia") tidak jatuh ke `tidak_dikenal` lalu dapat dinaikkan menjadi keluhan (review U7-01 B-05).
    const alasanBaku = esc.data.alasan.trim().toLowerCase().replace(/[\s-]+/g, "_");
    const alasan = (MODEL_ESCALATION_REASONS as readonly string[]).includes(alasanBaku) ? (alasanBaku as EscalationReason) : "tidak_dikenal";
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
/**
 * Aturan HANYA untuk teks yang ditulis MODEL (bukan teks susunan kode: brief kartu, pengantar eskalasi) — audit PR #35 P-1/P-2/P-3. Tidak masuk FIXABLE_RULES:
 * pelanggarannya langsung eskalasi (identitas → `tanya_identitas`, janji komersial → `komersial`, klaim serah-terima → `default`).
 *  - IDENTITAS (D-10/D-41): model tidak boleh menyebut dirinya AI/bot/asisten virtual maupun mengaku/menyangkal sebagai manusia.
 *  - KLAIM ESKALASI (J8-04/J8-11): hanya aplikasi yang mengeskalasi; kalimat "kami teruskan ke tim", "akan dihubungi", `/escalate`, "sudah saya catat" pada keputusan `jawab`
 *    membuat pelanggan mengira lead diteruskan padahal tidak ada routing.
 *  - JANJI KOMERSIAL (Agent Spec): cicilan/angsuran/termin/bunga, jaminan lulus, tekanan jual (kehabisan, buruan). ASUMSI: kata luas ("tempo", "garansi") sengaja diblokir
 *    (lebih aman); jawaban sah yang terkena akan dieskalasi — diukur di set uji butir 14.
 */
const SELF_NOUN = String.raw`(?:asisten|chat\s?bot|bot|robot|ai|a\.i\.|kecerdasan\s+buatan|artificial\s+intelligence|program\s+komputer|sistem\s+otomatis)`;
const IDENTITY_RE = new RegExp([
  String.raw`\basisten\s+(?:virtual|ai|digital)\b`,
  String.raw`\b(?:model\s+bahasa|language\s+model|llm)\b`,
  String.raw`\b(?:saya|aku|kami|ini)\s+(?:adalah\s+|merupakan\s+|sebuah\s+|seorang\s+|hanya\s+)*${SELF_NOUN}\b`,
  // R1-B (audit PR #41): positif palsu "mesin/program" hanya terjadi pada subjek ini/kami ("Ini program sertifikasi…"); subjek ORANG PERTAMA tunggal yang menyebut dirinya mesin/program tetap pengakuan identitas.
  String.raw`\b(?:saya|aku)\s+(?:adalah\s+|merupakan\s+|sebuah\s+|seorang\s+|hanya\s+)*(?:mesin|program)\b`,
  // R1-C: mengaku balasan otomatis ("Ini pesan otomatis ya Pak", "dibalas otomatis"); informasi tentang pesan otomatis dari program (konfirmasi pendaftaran) tidak ikut.
  String.raw`\b(?:ini|itu)\s+(?:adalah\s+|merupakan\s+|sebuah\s+)*(?:pesan|balasan|jawaban)\s+(?:yang\s+)?otomatis\b`,
  // R1-D (audit ulang PR #41): hanya "dibalas/dijawab otomatis" yang menyatakan cara CHAT ini dijawab; "dikirim otomatis" lazim untuk konfirmasi/sertifikat dari program ("Sertifikat dikirim otomatis setelah lulus").
  String.raw`\b(?:dibalas|dijawab)\s+(?:secara\s+)?otomatis\b`,
  String.raw`\b(?:jawaban|balasan|pesan)\s+(?:ini\s+|itu\s+)?dikirim\s+(?:secara\s+)?otomatis\b`, // subjek = pesan CHAT ini sendiri; "konfirmasi/sertifikat/materi dikirim otomatis" tidak ikut
  String.raw`\b(?:dilayani|dibalas|dijawab)\s+(?:oleh\s+)?(?:ai|bot|chat\s?bot|robot|mesin|sistem\s+otomatis)\b`,
  String.raw`\b(?:saya|aku)\s+(?:adalah\s+|seorang\s+)*(?:manusia|orang\s+asli)\b`,
  String.raw`\b(?:manusia|orang|staf|petugas|admin|karyawan)\s+(?:asli|sungguhan|betulan|nyata)\b`,
  String.raw`\bbukan\s+(?:bot|robot|chat\s?bot|ai|mesin|manusia|program\s+komputer)\b`,
].join("|"), "i");
const ESCALATION_CLAIM_RE = new RegExp([
  String.raw`\/escalate\b`,
  String.raw`\b(?:di)?(?:teruskan|alihkan|hubungkan|serahkan)\s+(?:kan\s+)?(?:ke|kepada)\s+(?:tim|rekan|admin|staf|petugas|bagian|pihak)\b`,
  String.raw`\b(?:kami|saya|akan|segera)\s+(?:segera\s+)?(?:teruskan|meneruskan|alihkan|mengalihkan|hubungkan|menghubungkan|serahkan|menyerahkan)\b`,
  String.raw`\b(?:tim|rekan|admin|staf|petugas)\s+(?:kami\s+)?(?:akan\s+|segera\s+)*(?:menghubungi|menindaklanjuti|membantu|membalas|menghubungkan|follow\s?up)\b`,
  String.raw`\b(?:akan|segera)\s+(?:segera\s+)?(?:dihubungi|ditindaklanjuti|dibantu\s+oleh|dibalas\s+oleh)\b`,
  // R1-A (audit PR #41): janji tindak lanjut dengan kata "kabari" / "ada yang menghubungi" / "nanti dihubungi" adalah klaim serah-terima yang sama; imperatif ke pelanggan ("Silakan kabari kami", "hubungi kami di …") TIDAK ikut.
  String.raw`\b(?:nanti|akan|segera|pasti|bakal)\s+(?:(?:saya|kami|tim|admin|petugas|staf|rekan|kakak|kak|yang)\s+){0,3}(?:me|meng)?(?:kabar(?:i|kan)|hubungi)\b`,
  // R1-D: bentuk PASIF ("dikabari/dikabarkan/dihubungi") hanya klaim serah-terima bila ada ORANG yang dituju ("Bapak akan dikabari"), PELAKU ("dikabari tim", "dihubungi oleh admin"), atau tanpa keterangan apa pun
  // ("nanti dikabari."/"nanti dikabari ya Pak"). Informasi tentang hal lain ("Link Zoom akan dikabarkan H-1 lewat email") BUKAN klaim eskalasi.
  String.raw`\b(?:bapak|ibu|pak|bu|kakak|kak|anda)\s+(?:nanti\s+|akan\s+|segera\s+|pasti\s+|bakal\s+)+di(?:kabar(?:i|kan)|hubungi)\b`,
  String.raw`\b(?:nanti|akan|segera|pasti|bakal)\s+di(?:kabar(?:i|kan)|hubungi)\s+(?:oleh\s+)?(?:tim|admin|petugas|staf|rekan|kami|kakak|kak)\b`,
  String.raw`\b(?:nanti|akan|segera|pasti|bakal)\s+di(?:kabar(?:i|kan)|hubungi)(?=\s*(?:[.!?,;:\n]|$)|\s+(?:ya|yah|nih|kok|lagi)\b|\s+(?:pak|bu|bapak|ibu|kak|kakak)\b)`,
  String.raw`\b(?:kami|saya)\s+(?:segera\s+)?(?:me)?kabar(?:i|kan)\b`,
  String.raw`\bada\s+yang\s+(?:akan\s+|segera\s+|nanti\s+)*(?:menghubungi|mengabari|membantu|menindaklanjuti|membalas)\b`,
  String.raw`\b(?:sudah|telah)\s+(?:saya\s+|kami\s+)?(?:simpan|disimpan|diteruskan|dilaporkan)\b`,
  // R-1 (audit PR #39/Gate 4): "sudah saya catat ya Bapak" sebagai penerimaan jawaban pelanggan BUKAN klaim eskalasi; hanya "catat" yang menyebut data/permintaan yang dicatat.
  String.raw`\b(?:data|permintaan|keluhan|nomor|kontak|pendaftaran)\b[^.!?\n]{0,40}\b(?:sudah|telah)\s+(?:saya\s+|kami\s+)?(?:catat|dicatat)\b|\b(?:sudah|telah)\s+(?:saya\s+|kami\s+)?(?:catat|dicatat)\s+(?:data|permintaan|keluhan|nomor|kontak|pendaftaran)\b`,
].join("|"), "i");
const COMMERCIAL_PROMISE_RE = new RegExp([
  String.raw`\b(?:\w*cicil\w*|\w*angsur\w*|termin|tempo|bunga)\b`,
  String.raw`\b(?:dijamin|menjamin|jaminan|garansi|digaransi)\b`,
  String.raw`\bpasti\s+(?:lulus|kompeten|lolos|diterima|dapat\s+kerja)\b`,
  String.raw`\b(?:lulus|kompeten|lolos)\s+100\s?%|\b100\s?%\s+(?:lulus|kompeten|lolos)\b`,
  String.raw`\b(?:kehabisan|buruan|jangan\s+sampai\s+(?:ketinggalan|terlewat|kehabisan)|segera\s+daftar\s+sebelum)\b`,
].join("|"), "i");
const EMOJI_RE = /\p{Extended_Pictographic}/gu;

export type ValidationResult = { ok: true } | { ok: false; rule: string };

/** Aturan GAYA yang boleh diperbaiki SEKALI oleh model (butir 11); pelanggaran lain (isi: URL/harga/internal/janji/promo/data pribadi) langsung eskalasi. `sapaan_nama` = D-38 (penegasan 8 Des 2026); `tanya_ulang`, `pertanyaan_bertumpuk`, `alamat_diumumkan` = U19P-01 (ADR-0036, question-rules.ts). */
export const FIXABLE_RULES: ReadonlySet<string> = new Set(["terlalu_panjang", "emoji_tidak_diizinkan", "terlalu_banyak_kalimat", "kalimat_terlalu_panjang", "terlalu_banyak_pertanyaan", "sapaan_nama", "tanya_ulang", "pertanyaan_bertumpuk", "alamat_diumumkan"]);

// ── Sapaan D-38 (penegasan 8 Des 2026; temuan U17-08): nama pelanggan HARUS selalu didahului "Pak"/"Bu" (atau "Bapak/Ibu" bila jenis kelamin tidak jelas). Ditegakkan KODE (AGENTS §8), bukan hanya prompt. ──
const GELAR = new Set(["pak", "bu", "bapak", "ibu"]);
const WORD_RE = /\p{L}[\p{L}'’-]*/gu;
/** Nama yang sah (D-38): huruf saja, 1–4 kata (tanpa angka, emoji, atau tanda baca selain ' ’ . -). */
const NAMA_SAH_RE = /^\p{L}[\p{L}'’.-]{0,29}(?:\s+\p{L}[\p{L}'’.-]{0,29}){0,3}$/u;
export const isValidCustomerName = (nama: string): boolean => NAMA_SAH_RE.test(nama.trim());
/** Kata-kata nama (huruf kecil, ≥ 2 huruf, bukan gelar). */
function nameTokens(nama: string): Set<string> {
  return new Set([...nama.matchAll(WORD_RE)].map((m) => m[0].toLowerCase()).filter((w) => w.length >= 2 && !GELAR.has(w)));
}
/** Nama yang dinyatakan model harus benar-benar DIKETIK pelanggan (bukan tebakan dari nomor/profil): setiap kata nama muncul pada pesan pelanggan. */
export function nameInCustomerText(nama: string, customerTexts: readonly string[]): boolean {
  const toks = nameTokens(nama);
  if (toks.size === 0) return false;
  const seen = new Set(customerTexts.flatMap((t) => [...t.matchAll(WORD_RE)].map((m) => m[0].toLowerCase())));
  return [...toks].every((t) => seen.has(t));
}
/** Setiap kemunculan nama pelanggan pada jawaban harus didahului gelar (Pak/Bu/Bapak/Ibu, satu spasi). Nama tidak muncul ⇒ lolos. */
export function checkSapaanNama(text: string, nama: string | null | undefined): ValidationResult {
  if (!nama) return { ok: true };
  const toks = nameTokens(nama);
  if (toks.size === 0) return { ok: true };
  const ws = [...text.matchAll(WORD_RE)].map((m) => ({ w: m[0].toLowerCase(), start: m.index!, end: m.index! + m[0].length }));
  for (let i = 0; i < ws.length; i++) {
    if (!toks.has(ws[i]!.w)) continue;
    if (i > 0 && toks.has(ws[i - 1]!.w) && /^[ \t]{1,3}$/.test(text.slice(ws[i - 1]!.end, ws[i]!.start))) continue; // lanjutan dari nama yang sama ("Pak Andi Pratama")
    const prev = ws[i - 1];
    if (!prev || !GELAR.has(prev.w) || !/^[ \t]{1,3}$/.test(text.slice(prev.end, ws[i]!.start))) return { ok: false, rule: "sapaan_nama" };
  }
  return { ok: true };
}

/** Aturan ISI saja (tanpa gaya) — untuk teks yang disusun kode (brief dari template kartu) yang dikecualikan dari batas gaya. */
export function validateContentOnly(text: string, o: { trustedTemplate?: boolean } = {}): ValidationResult {
  const t = text.trim();
  if (t.length === 0) return { ok: false, rule: "kosong" };
  // G4I-04: teks yang ditulis MODEL diperiksa dengan pemeriksa bersama (tautan bentuk apa pun; nominal non-"Rp"; kata klaim harga). Teks susunan KODE dari template pemilik (trustedTemplate)
  // tetap memakai pola lama agar template yang sudah ada tidak berubah perilaku.
  if (o.trustedTemplate ? URL_RE.test(t) : containsLinkLike(t)) return { ok: false, rule: "url_dari_model" };
  if (PRICE_RE.test(t)) return { ok: false, rule: "nominal_dari_model" };
  if ((o.trustedTemplate ? INTERNAL_MARKERS_RE : INTERNAL_RE).test(t)) return { ok: false, rule: "teks_internal" };
  if (TIME_PROMISE_RE.test(t)) return { ok: false, rule: "janji_waktu" };
  if (PROMO_RE.test(t)) return { ok: false, rule: "promo_atau_kuota" };
  if (!o.trustedTemplate && FREE_CLAIM_RE.test(t)) return { ok: false, rule: "klaim_harga" };
  if (SHEET_RE.test(t)) return { ok: false, rule: "nama_sheet_internal" };
  const r = redactText(t);
  if (r.counts.telepon + r.counts.email + r.counts.alamat + r.counts.identitas > 0) return { ok: false, rule: "data_pribadi" };
  if (!o.trustedTemplate && moneyMentionsIn(t).length > 0) return { ok: false, rule: "nominal_dari_model" }; // G4I-04, sesudah data pribadi agar nomor telepon tetap dilaporkan sebagai data_pribadi
  return { ok: true };
}

/** Pemeriksaan #9 (sebelum kirim). Pesan "ragu → jangan kirim": setiap pelanggaran = tidak dikirim. */
export function validateAnswerText(text: string, cfg: Pick<AgentConfigV1, "batasGaya" | "emoji">): ValidationResult {
  const t = text.trim();
  if (t.length === 0) return { ok: false, rule: "kosong" };
  if (t.length > MAX_ANSWER_CHARS) return { ok: false, rule: "terlalu_panjang" };
  if (containsLinkLike(t)) return { ok: false, rule: "url_dari_model" }; // G4I-04: 0 tautan bentuk apa pun (tautan resmi hanya ditambahkan KODE)
  if (PRICE_RE.test(t)) return { ok: false, rule: "nominal_dari_model" };
  if (INTERNAL_RE.test(t)) return { ok: false, rule: "teks_internal" };
  if (TIME_PROMISE_RE.test(t)) return { ok: false, rule: "janji_waktu" };
  if (PROMO_RE.test(t)) return { ok: false, rule: "promo_atau_kuota" };
  if (FREE_CLAIM_RE.test(t)) return { ok: false, rule: "klaim_harga" }; // "gratis", "bebas biaya", "murah meriah": klaim harga tanpa angka → eskalasi komersial
  if (SHEET_RE.test(t)) return { ok: false, rule: "nama_sheet_internal" };
  if (IDENTITY_RE.test(t)) return { ok: false, rule: "identitas_diri" };
  if (ESCALATION_CLAIM_RE.test(t)) return { ok: false, rule: "klaim_eskalasi" };
  if (COMMERCIAL_PROMISE_RE.test(t)) return { ok: false, rule: "janji_komersial" };
  const r = redactText(t);
  if (r.counts.telepon + r.counts.email + r.counts.alamat + r.counts.identitas > 0) return { ok: false, rule: "data_pribadi" };
  // G4I-04: nominal non-"Rp" (angka polos, "2.5M", "dua setengah juta", "jutaan") dinormalisasi lalu DITAHAN; yang lolos hanya "Rp…" persis sama dengan baris terpilih (maskAllowed). Sesudah data pribadi agar nomor telepon tetap `data_pribadi`.
  if (moneyMentionsIn(t).length > 0) return { ok: false, rule: "nominal_dari_model" };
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
