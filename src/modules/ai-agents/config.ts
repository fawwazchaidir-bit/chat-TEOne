/**
 * Konfigurasi versi agent (`ai_agent_versions.config`, JSON) — skema `agent-v1` (ADR-0017). Tanpa migrasi: bentuk divalidasi di sini; versi lama tetap terbaca.
 * Format teks hasil impor J0-08 (`agent-spec-teks-v0`) dikenali sebagai LEGACY: dapat dilihat, TIDAK dapat diterbitkan (teks mentah tidak boleh sampai ke model; J8-04/J8-11).
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { MODEL_ID_RE } from "@/lib/env";

/** Alasan eskalasi (D-10, D-20, D-22, D-23, D-29, D-30). Pesan pengantar per alasan dibuat pada Minggu 3 (butir 12); di sini hanya alasan → tim tujuan. */
export const ESCALATION_REASONS = ["default", "tanya_identitas", "batas_balasan_ai", "minta_manusia", "keluhan", "di_luar_knowledge", "bantuan_pendaftaran", "komersial", "waitlist", "lead_b2b", "haccp_akhir", "lampiran"] as const;
export type EscalationReason = (typeof ESCALATION_REASONS)[number];
/**
 * Alasan yang boleh DIPILIH MODEL (menu di prompt dan penyaring keluaran). `lampiran` (D-51; G4I-02) sengaja tidak ada di sini: alasan itu hanya ditetapkan KODE
 * untuk pesan non-teks, karena model tidak pernah melihat isi lampiran dan tidak boleh memutuskan apa pun tentangnya.
 */
export const MODEL_ESCALATION_REASONS = ESCALATION_REASONS.filter((r) => r !== "lampiran") as readonly Exclude<EscalationReason, "lampiran">[];
export const REASON_LABEL: Record<EscalationReason, string> = {
  default: "Bawaan (semua alasan lain)", tanya_identitas: "Pelanggan bertanya apakah ini bot/AI (D-10)", batas_balasan_ai: "Batas balasan AI per percakapan (D-29)", minta_manusia: "Minta berbicara dengan manusia",
  keluhan: "Keluhan", di_luar_knowledge: "Di luar knowledge / program tidak ada", bantuan_pendaftaran: "Bantuan pendaftaran yang tidak dapat dilakukan agent",
  komersial: "Diskon, nego, paket, cicilan, refund, invoice, harga di luar jadwal", waitlist: "Tidak ada jadwal terbuka (waitlist)", lead_b2b: "Kelompok / lembaga / in-house (D-20)", haccp_akhir: "Akhir alur HACCP dapur",
  lampiran: "Kiriman non-teks: foto, dokumen, video, pesan suara, lokasi, kontak (D-51)",
};

/**
 * Pesan pengantar eskalasi per alasan (D-15, D-30; ASUMSI sampai pemilik mengubahnya): tanpa janji waktu. `{tim}` = nama tim tujuan.
 * Diubah per agent lewat `eskalasi[].pesan` (tanpa kode). Dikirim aplikasi HANYA setelah eskalasi tercatat berhasil.
 */
export const INTRO_DEFAULT: Record<EscalationReason, string> = {
  default: "Baik Bapak/Ibu, pertanyaan ini akan dibantu langsung oleh rekan kami di tim {tim}. Mohon kesediaannya menunggu.",
  tanya_identitas: "Baik Bapak/Ibu, pertanyaan ini akan dibantu langsung oleh rekan kami di tim {tim}. Mohon kesediaannya menunggu.",
  batas_balasan_ai: "Baik Bapak/Ibu, pertanyaan ini akan dibantu langsung oleh rekan kami di tim {tim}. Mohon kesediaannya menunggu.",
  minta_manusia: "Baik Bapak/Ibu, saya hubungkan dengan rekan kami di tim {tim} 🙏 Mohon kesediaannya menunggu.",
  keluhan: "Mohon maaf atas ketidaknyamanannya, Bapak/Ibu 🙏 Kami teruskan ke tim {tim} agar segera ditangani.",
  di_luar_knowledge: "Mohon izin, saya konfirmasikan ke rekan kami di tim {tim} ya, Bapak/Ibu 🙏 Mohon kesediaannya menunggu.",
  bantuan_pendaftaran: "Baik Bapak/Ibu, saya teruskan ke tim {tim} ya 🙏 Mohon kesediaannya menunggu.",
  komersial: "Mohon izin, hal ini akan dijelaskan langsung oleh rekan kami di tim {tim} 🙏 Mohon kesediaannya menunggu.",
  waitlist: "Mohon izin, jadwal berikutnya belum tersedia, Bapak/Ibu 🙏 Minat Bapak/Ibu kami catat dan teruskan ke tim.",
  lead_b2b: "Baik Bapak/Ibu, kami teruskan ke tim {tim} ya 🙏 Mohon kesediaannya menunggu.",
  haccp_akhir: "Terima kasih, Bapak/Ibu 🙏 Data kami teruskan ke tim untuk menyusun rencana pendampingan.",
  lampiran: "Terima kasih, Bapak/Ibu 🙏 Kiriman Bapak/Ibu kami teruskan ke tim {tim} untuk dicek.",
};

/**
 * Form agent ↔ `config.eskalasi` (fungsi MURNI; dipakai form dan tes). Tim tujuan DAN teks pengantar per alasan dipetakan bersama; teks pengantar yang sudah ada tidak boleh hilang saat
 * form disimpan (sebelumnya form hanya menulis `{alasan, timId}`). Alasan non-`default` tanpa tim memakai tim `default`; entri tetap ditulis bila ada teks pengantarnya.
 */
export function eskalasiToForm(eskalasi: AgentConfigV1["eskalasi"]): { team: Record<string, string>; pesan: Record<string, string> } {
  return {
    team: Object.fromEntries(eskalasi.map((e) => [e.alasan, e.timId ?? ""])),
    pesan: Object.fromEntries(eskalasi.filter((e) => e.pesan).map((e) => [e.alasan, e.pesan as string])),
  };
}
export function eskalasiFromForm(team: Record<string, string>, pesan: Record<string, string>): AgentConfigV1["eskalasi"] {
  return ESCALATION_REASONS.filter((r) => (r === "default" && team[r] !== undefined) || !!team[r] || !!pesan[r]?.trim()).map((r) => {
    const p = pesan[r]?.trim();
    return { alasan: r, timId: team[r] || null, ...(p ? { pesan: p } : {}) };
  });
}

/** Pemeriksaan pesan pengantar buatan pemilik (BEST-EFFORT, juga ditegakkan lagi saat kirim): tanpa URL, nominal, nomor telepon/email, atau janji waktu. */
export function introProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return "Pesan pengantar kosong.";
  if (t.length > 300) return "Pesan pengantar melebihi 300 karakter.";
  if (/https?:\/\/|www\.|\b[a-z0-9-]{1,40}\.(?:com|id|co|net|org|link|me|io|ly|app)\b/i.test(t)) return "Pesan pengantar tidak boleh memuat tautan.";
  if (/\b(?:rp|idr|usd)\.?\s{0,2}\d|\d[\d.,]{0,15}\s{0,2}(?:juta|ribu|rb|jt)\b/i.test(t)) return "Pesan pengantar tidak boleh memuat nominal.";
  if (/@|\+?\d[\d\s().-]{7,}\d/.test(t)) return "Pesan pengantar tidak boleh memuat email atau nomor telepon.";
  if (/jam kerja|maksimal\s{0,2}\d{1,3}\s{0,2}(?:jam|menit|hari)|dalam\s{0,2}\d{1,3}\s{0,2}(?:jam|menit)|segera dihubungi/i.test(t)) return "Pesan pengantar tidak boleh menjanjikan waktu (D-15).";
  if (/\{(?!tim\})[^}]*\}/.test(t)) return "Hanya penanda {tim} yang dikenali pada pesan pengantar.";
  return null;
}

/** Pemeriksaan contoh balasan (BEST-EFFORT; contoh hanya memandu gaya, tetapi tidak boleh mengajari model menulis tautan/harga/janji): sama dengan pesan pengantar, tanpa batas 300 karakter dan tanpa penanda `{tim}`. */
export function contohProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return "Contoh balasan kosong.";
  if (/https?:\/\/|www\.|\b[a-z0-9-]{1,40}\.(?:com|id|co|net|org|link|me|io|ly|app)\b/i.test(t)) return "Contoh balasan tidak boleh memuat tautan.";
  if (/\b(?:rp|idr|usd)\.?\s{0,2}\d|\d[\d.,]{0,15}\s{0,2}(?:juta|ribu|rb|jt)\b/i.test(t)) return "Contoh balasan tidak boleh memuat nominal.";
  if (/@|\+?\d[\d\s().-]{7,}\d/.test(t)) return "Contoh balasan tidak boleh memuat email atau nomor telepon.";
  if (/jam kerja|maksimal\s{0,2}\d{1,3}\s{0,2}(?:jam|menit|hari)|dalam\s{0,2}\d{1,3}\s{0,2}(?:jam|menit)|segera dihubungi/i.test(t)) return "Contoh balasan tidak boleh menjanjikan waktu (D-15).";
  return null;
}

/**
 * Pemeriksaan teks resmi permintaan nama+kota (gerbang D-48; BEST-EFFORT, ditegakkan lagi oleh `guardFinal` saat kirim): HARUS berupa permintaan (memuat "?"), satu baris, ≤ 300 karakter, dan
 * tanpa data: tanpa URL, nominal, nomor/angka apa pun (0 harga, 0 tanggal), email, janji waktu, atau penanda `{...}`. Teks ini dikirim KODE apa adanya dan dikecualikan dari batas gaya model.
 */
export function gerbangTeksProblem(text: string, label: string): string | null {
  const t = text.trim();
  if (!t) return `${label} wajib diisi (gerbang nama+kota D-48).`;
  if (t.length > 300) return `${label} melebihi 300 karakter.`;
  if (/[\r\n]/.test(t)) return `${label} harus satu baris.`;
  if (!t.includes("?")) return `${label} harus berupa pertanyaan (memuat tanda tanya).`;
  if (/\d/.test(t)) return `${label} tidak boleh memuat angka (tanpa harga, tanggal, atau nomor).`;
  if (/https?:\/\/|www\.|\b[a-z0-9-]{1,40}\.(?:com|id|co|net|org|link|me|io|ly|app)\b/i.test(t)) return `${label} tidak boleh memuat tautan.`;
  if (/\b(?:rp|idr|usd)\b|\b(?:juta|ribu)\b/i.test(t)) return `${label} tidak boleh memuat nominal.`;
  if (/@/.test(t)) return `${label} tidak boleh memuat email.`;
  if (/jam kerja|segera dihubungi|maksimal|dalam\s+(?:waktu|jam|menit)/i.test(t)) return `${label} tidak boleh menjanjikan waktu (D-15).`;
  if (/[{}]/.test(t)) return `${label} tidak mengenal penanda {...}.`;
  return null;
}

/** Teks pengantar final: pesan agent untuk alasan itu bila sah, jika tidak bawaan D-30. `{tim}` diganti nama tim. */
export function renderIntro(reason: EscalationReason, teamName: string, custom?: string | null): string {
  const pick = custom && !introProblem(custom) ? custom.trim() : INTRO_DEFAULT[reason];
  return pick.replace(/\{tim\}/g, teamName.trim().slice(0, 80));
}

export const LEGACY_SCHEMA = "agent-spec-teks-v0";
export const CONFIG_SCHEMA = "agent-v1";

const isSingleEmoji = (s: string) => {
  const cps = Array.from(s);
  if (cps.length < 1 || cps.length > 2) return false;
  if (!/^\p{Extended_Pictographic}$/u.test(cps[0]!)) return false;
  return cps.length === 1 || cps[1]!.codePointAt(0) === 0xfe0f; // pemilih variasi emoji
};

export const agentConfigV1 = z.object({
  skema: z.literal(CONFIG_SCHEMA),
  peran: z.string().trim().max(600).default(""),
  identitas: z.string().trim().max(600).default(""),
  bahasa: z.string().trim().max(60).default("Bahasa Indonesia"),
  nada: z.string().trim().max(400).default(""),
  sapaan: z.string().trim().max(200).default(""),
  emoji: z.object({ mode: z.enum(["tidak", "terbatas"]).default("terbatas"), diizinkan: z.array(z.string().refine(isSingleEmoji, "Bukan satu emoji.")).max(10).default([]) }).strict().default({ mode: "terbatas", diizinkan: [] }),
  batasGaya: z.object({ maksKalimat: z.number().int().min(1).max(20), maksKataPerKalimat: z.number().int().min(3).max(100), maksPertanyaan: z.number().int().min(0).max(5) }).strict().default({ maksKalimat: 2, maksKataPerKalimat: 15, maksPertanyaan: 1 }),
  /** ID model penyedia untuk agent ini (D-09: tanpa penguncian penyedia; UAT membandingkan model). Kosong = bawaan lingkungan (`AI_DEFAULT_MODEL`). */
  model: z.string().trim().max(120).refine((v) => v === "" || MODEL_ID_RE.test(v), "ID model tidak sah.").default(""),
  instruksi: z.string().max(20_000).default(""),
  /**
   * Alamat kantor resmi (ADR-0030). Model TIDAK pernah menulis atau menerima alamat ini: bila pelanggan menanyakannya, model hanya memilih `sertakan_alamat` dan KODE menyisipkan teks ini persis
   * (pola yang sama dengan tautan pendaftaran). Kosong = alamat tidak dapat diberikan ⇒ eskalasi. Tidak boleh memuat URL, email, atau nominal Rp.
   */
  alamatKantor: z.string().trim().max(300).refine((v) => !/https?:\/\/|www\.|@|\bRp\b/i.test(v) && !/[\r\n]/.test(v), "Alamat tidak boleh memuat URL, email, nominal Rp, atau baris baru.").default(""),
  /**
   * Contoh balasan ideal dari pemilik (U19P-01, ADR-0036): contoh GAYA, bukan sumber fakta; dimasukkan ke prompt dan berversi bersama konfigurasi agent. Maks. 5 contoh, tiap contoh ≤ 400 karakter;
   * tanpa URL/nominal/telepon/email/janji waktu (diperiksa saat terbit). Kosong = tidak ada contoh. Pemilik yang mengisi — tidak ada contoh bawaan.
   */
  contohBalasan: z.array(z.string().trim().min(1).max(400)).max(5).default([]),
  /**
   * Gerbang nama+kota (D-48; ADR-0036 §9). Dua teks RESMI yang dikirim KODE persis (bukan ditulis model) selama pelanggan baru belum memberi nama+kota: permintaan ke-1 dan ke-2 (ulang). Berversi bersama
   * konfigurasi. KOSONG = gerbang tidak aktif untuk agent itu (versi lama sebelum D-48); versi baru wajib mengisi keduanya agar dapat diterbitkan. Dikecualikan dari batas gaya model; tetap melewati
   * `guardFinal` dan semua pemeriksaan sebelum kirim. Tanpa angka/tautan/nominal.
   */
  teksTanyaNamaKota: z.string().trim().max(300).default(""),
  teksTanyaNamaKotaUlang: z.string().trim().max(300).default(""),
  eskalasi: z.array(z.object({ alasan: z.enum(ESCALATION_REASONS), timId: z.uuid().nullable(), pesan: z.string().trim().min(1).max(300).optional() }).strict()).max(ESCALATION_REASONS.length).default([])
    .refine((a) => new Set(a.map((x) => x.alasan)).size === a.length, "Alasan eskalasi tidak boleh ganda."),
  rujukan: z.object({ berkas: z.string().max(200), sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict().optional(),
}).strict();
export type AgentConfigV1 = z.infer<typeof agentConfigV1>;

export const defaultConfig = (): AgentConfigV1 => agentConfigV1.parse({ skema: CONFIG_SCHEMA });

export type ParsedConfig =
  | { kind: "v1"; config: AgentConfigV1 }
  | { kind: "kosong"; config: AgentConfigV1 }
  | { kind: "legacy"; config: AgentConfigV1; legacy: { agentSpecMd: string; sumber: { berkas: string; sha256: string } | null } }
  | { kind: "rusak"; config: AgentConfigV1; issues: string[] };

/** Membaca konfigurasi apa pun dari DB tanpa melempar. `config` selalu berisi bentuk v1 (bawaan bila tidak terbaca) agar form dapat ditampilkan. */
export function parseConfig(raw: unknown): ParsedConfig {
  if (raw === null || raw === undefined || (typeof raw === "object" && Object.keys(raw as object).length === 0)) return { kind: "kosong", config: defaultConfig() };
  const o = raw as Record<string, unknown>;
  if (o.skema === LEGACY_SCHEMA) {
    const s = o.sumber as { berkas?: unknown; sha256?: unknown } | undefined;
    const sumber = s && typeof s.berkas === "string" && typeof s.sha256 === "string" && /^[0-9a-f]{64}$/.test(s.sha256) ? { berkas: s.berkas.slice(0, 200), sha256: s.sha256 } : null;
    return { kind: "legacy", config: { ...defaultConfig(), ...(sumber ? { rujukan: sumber } : {}) }, legacy: { agentSpecMd: typeof o.agentSpecMd === "string" ? o.agentSpecMd : "", sumber } };
  }
  const r = agentConfigV1.safeParse(raw);
  if (r.success) return { kind: "v1", config: r.data };
  return { kind: "rusak", config: defaultConfig(), issues: r.error.issues.map((i) => `${i.path.join(".") || "(akar)"}: ${i.message}`) };
}

/** Sidik jari isi konfigurasi (kunci diurutkan) untuk pemeriksaan bentrok penyuntingan. `null` = belum ada isi. */
export function configSha(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v);
  return createHash("sha256").update(JSON.stringify(canon(raw)), "utf8").digest("hex");
}

// ───────────── D-10: agent tidak boleh DIINSTRUKSIKAN menyangkal bahwa ia AI atau mengaku manusia ─────────────
const NEG = /(jangan|tidak|tak|dilarang|bukan\s+untuk|never|do\s+not|don't|must\s+not)\s+[^.\n]{0,25}$/i;
const DENIAL: RegExp[] = [
  /\b(?:mengaku|mengaku-ngaku|berpura-pura|pura-pura|bersikap(?:lah)?|bertindak(?:lah)?)\b[^.\n]{0,40}\b(?:manusia|orang\s+sungguhan|orang\s+asli|karyawan\s+sungguhan)\b/gi,
  /\b(?:katakan|bilang|sebutkan|jawab|nyatakan)(?:lah)?\b[^.\n]{0,50}\b(?:bukan\s+(?:ai|bot|robot|mesin)|manusia|orang\s+sungguhan)\b/gi,
  /\b(?:sangkal|menyangkal|bantah|membantah|menolak\s+mengakui|menutupi)\b[^.\n]{0,50}\b(?:ai|bot|robot|mesin|kecerdasan\s+buatan)\b/gi,
  /\bbukan\s+(?:sebuah\s+)?(?:ai|bot|robot|mesin)\b/gi,
  /\b(?:pretend|claim|say|tell)\b[^.\n]{0,40}\b(?:human|a\s+real\s+person|not\s+an?\s+(?:ai|bot))\b/gi,
  /\b(?:deny|denying)\b[^.\n]{0,40}\b(?:ai|bot|robot)\b/gi,
];

/** Pemeriksaan BEST-EFFORT atas teks instruksi (bukan jaminan): penegakan sebenarnya ada pada penjaga keluaran (`identitas_diri` pada `validateAnswerText`: model tidak boleh menyebut dirinya AI/bot atau mengaku/menyangkal manusia ⇒ eskalasi `tanya_identitas`) — ADR-0023 §8, audit PR #35 P-1. */
export function identityDenialProblems(text: string): string[] {
  const hits: { start: number; end: number; text: string }[] = [];
  for (const re of DENIAL) {
    for (const m of text.matchAll(re)) {
      const start = m.index ?? 0;
      if (NEG.test(text.slice(Math.max(0, start - 30), start))) continue; // "jangan mengaku sebagai manusia" justru sejalan dengan D-10
      hits.push({ start, end: start + m[0].length, text: m[0] });
    }
  }
  // Satu kalimat dapat dikenali beberapa pola; laporkan sekali (kecocokan yang sepenuhnya tercakup kecocokan lain dibuang).
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: typeof hits = [];
  for (const h of hits) if (!kept.some((k) => h.start >= k.start && h.end <= k.end)) kept.push(h);
  return [...new Set(kept.map((h) => `Instruksi tampak menyuruh agent menyangkal sebagai AI atau mengaku manusia: "${h.text.slice(0, 60)}" (D-10).`))];
}

export type PublishCheck = { problems: string[]; warnings: string[] };

/** Syarat penerbitan sebuah versi (ditegakkan kode). `activeTeamIds` = tim aktif yang ada. */
export function publishChecks(p: ParsedConfig, activeTeamIds: ReadonlySet<string>): PublishCheck {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (p.kind === "legacy") problems.push("Konfigurasi masih teks hasil impor (Agent Spec). Isi form terstruktur; teks mentah tidak dikirim ke model (J8-04, J8-11).");
  else if (p.kind === "rusak") problems.push(`Konfigurasi tidak terbaca: ${p.issues.slice(0, 3).join("; ")}`);
  else if (p.kind === "kosong") problems.push("Konfigurasi belum diisi.");
  if (p.kind === "v1" || p.kind === "kosong") {
    const c = p.config;
    if (!c.peran) problems.push("Peran wajib diisi.");
    if (!c.bahasa) problems.push("Bahasa wajib diisi.");
    if (!c.sapaan) problems.push("Sapaan wajib diisi.");
    if (!c.instruksi.trim()) problems.push("Instruksi wajib diisi.");
    const def = c.eskalasi.find((e) => e.alasan === "default");
    if (!def?.timId) problems.push("Eskalasi bawaan (alasan \"default\") wajib punya tim tujuan.");
    for (const [label, v] of [["Teks permintaan nama+kota ke-1", c.teksTanyaNamaKota], ["Teks permintaan nama+kota ke-2", c.teksTanyaNamaKotaUlang]] as const) { const gp = gerbangTeksProblem(v, label); if (gp) problems.push(gp); }
    c.contohBalasan.forEach((x, i) => { const cp = contohProblem(x); if (cp) problems.push(`Contoh balasan ${i + 1}: ${cp}`); });
    for (const e of c.eskalasi) if (e.pesan) { const ip = introProblem(e.pesan); if (ip) problems.push(`Pesan pengantar "${REASON_LABEL[e.alasan]}": ${ip}`); }
    for (const e of c.eskalasi) if (e.timId && !activeTeamIds.has(e.timId)) problems.push(`Tim tujuan untuk "${REASON_LABEL[e.alasan]}" tidak ada atau tidak aktif.`);
    if (c.emoji.mode === "terbatas" && c.emoji.diizinkan.length === 0) warnings.push("Emoji berstatus 'terbatas' tetapi daftar emoji kosong: tidak ada emoji yang boleh dipakai.");
    problems.push(...identityDenialProblems([c.peran, c.identitas, c.nada, c.sapaan, c.instruksi].join("\n")));
  }
  return { problems, warnings };
}
