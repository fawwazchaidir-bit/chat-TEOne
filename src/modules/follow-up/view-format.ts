/**
 * Pembantu tampilan follow-up (Tahap 6 PR B2; ADR-0048): label waktu zona organisasi, label alasan, kalimat langkah, dan ringkasan jadwal. MURNI: tanpa DB/env/jaringan dan tanpa jam sistem;
 * zona SELALU diberikan sebagai argumen dan dikirim EKSPLISIT ke `Intl` (`timeZone`), sehingga hasilnya tidak bergantung pada `process.env.TZ` maupun zona proses (CCP 6.4).
 * Bulan ditulis dari tabel lokal (bukan data locale ICU) agar hasil sama di semua lingkungan Node.
 *
 * Aturan data minimum (ADR-0048 §4): alasan yang ditampilkan/dikembalikan HANYA kode dari kosakata `constants.ts` ditambah detail yang aman (alasan AI Off, cakupan kill switch). Id mentah
 * (id channel/chat pada `kill_switch:channel:<id>`) dan teks galat kirim (`gagal`/`belum_pasti`) tidak pernah dikembalikan; kode di luar kosakata menjadi "lain".
 */
import { REASON_LABEL, reasonBase } from "./constants";
import { FOLLOW_UP_KILL_LEVELS, type FollowUpKillLevel, type FollowUpKillStatusView, type FollowUpScheduleStatus, type FollowUpStepStatus } from "./view-types";

// ───────────────────────────── Waktu zona organisasi ─────────────────────────────
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"] as const;
/** Singkatan zona Indonesia (UTC+7/+8/+9 tetap, tanpa DST). Zona lain memakai "UTC±h[:mm]" yang dihitung dari selisih nyata. */
const ID_ZONE_ABBR: Readonly<Record<string, string>> = {
  "Asia/Jakarta": "WIB", "Asia/Pontianak": "WIB", "Asia/Makassar": "WITA", "Asia/Ujung_Pandang": "WITA", "Asia/Jayapura": "WIT",
};
/** Zona cadangan bila zona yang diberikan tidak dikenali `Intl` (RangeError): UTC, dan labelnya jujur menyebut "UTC". */
const FALLBACK_ZONE = "UTC";

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    // en-US + angka: tidak bergantung pada data locale Indonesia; `hourCycle: "h23"` menghindari "24" pada tengah malam.
    f = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" });
    if (formatters.size >= 32) formatters.clear(); // zona berasal dari pengaturan organisasi (satu nilai); batas ini hanya pengaman
    formatters.set(timeZone, f);
  }
  return f;
}

export type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; zone: string };

/** Komponen kalender `d` pada zona `timeZone` + singkatan zona. Zona tak dikenal ⇒ UTC (dan zona = "UTC"). Tanggal tak sah ⇒ `null`. */
export function zonedParts(d: Date, timeZone: string): ZonedParts | null {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null;
  let tz = timeZone;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = formatterFor(tz).formatToParts(d);
  } catch {
    tz = FALLBACK_ZONE;
    parts = formatterFor(tz).formatToParts(d);
  }
  const n = (t: Intl.DateTimeFormatPartTypes): number => Number(parts.find((p) => p.type === t)?.value ?? "0");
  const year = n("year"), month = n("month"), day = n("day"), hour = n("hour") % 24, minute = n("minute");
  return { year, month, day, hour, minute, zone: zoneAbbr(tz, d, { year, month, day, hour, minute }) };
}

function zoneAbbr(timeZone: string, d: Date, p: Omit<ZonedParts, "zone">): string {
  const known = ID_ZONE_ABBR[timeZone];
  if (known) return known;
  if (timeZone === "UTC") return "UTC";
  // Selisih nyata zona pada instan ini (menit): waktu dinding zona dibaca sebagai UTC dikurangi instan yang sama (dibulatkan ke menit).
  const offsetMin = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(d.getTime() / 60_000) * 60_000) / 60_000);
  if (offsetMin === 0) return "UTC";
  const sign = offsetMin < 0 ? "-" : "+";
  const abs = Math.abs(offsetMin);
  const h = Math.floor(abs / 60), m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
}

const two = (n: number) => String(n).padStart(2, "0");
/** "12.00" — jam dan menit dengan titik (gaya Indonesia), selalu dua digit. */
const clockOf = (p: ZonedParts) => `${two(p.hour)}.${two(p.minute)}`;
const sameLocalDay = (a: ZonedParts, b: ZonedParts) => a.year === b.year && a.month === b.month && a.day === b.day;

/** Zona dalam bentuk label ("WIB"); sama dengan akhiran `formatOrgDateTime`. */
export function orgZoneLabel(timeZone: string, at: Date = new Date(0)): string {
  return zonedParts(at, timeZone)?.zone ?? FALLBACK_ZONE;
}

/** "27 Des 2026, 12.00 WIB". Tanggal tak sah ⇒ "-" (tidak melempar). */
export function formatOrgDateTime(d: Date, timeZone: string): string {
  const p = zonedParts(d, timeZone);
  return p ? `${p.day} ${MONTHS[p.month - 1]} ${p.year}, ${clockOf(p)} ${p.zone}` : "-";
}
/** Seperti `formatOrgDateTime`, tetapi `null`/`undefined`/tanggal tak sah ⇒ `null` (kolom opsional). */
export function formatOrgDateTimeOrNull(d: Date | null | undefined, timeZone: string): string | null {
  return d ? (zonedParts(d, timeZone) ? formatOrgDateTime(d, timeZone) : null) : null;
}
/**
 * "12.00 WIB" untuk ringkasan jadwal. Bila `relativeTo` diberikan dan hari lokal `d` berbeda dari hari lokal `relativeTo`, tanggal ikut ditulis ("28 Des 09.00 WIB") supaya FU-2 yang jatuh esok hari tidak ambigu.
 */
export function formatOrgClock(d: Date, timeZone: string, relativeTo?: Date): string {
  const p = zonedParts(d, timeZone);
  if (!p) return "-";
  const ref = relativeTo ? zonedParts(relativeTo, timeZone) : null;
  const day = ref && !sameLocalDay(p, ref) ? `${p.day} ${MONTHS[p.month - 1]} ` : "";
  return `${day}${clockOf(p)} ${p.zone}`;
}

// ───────────────────────────── Alasan ─────────────────────────────
/** Detail AI Off yang aman ditampilkan (kosakata `conversations.ai_off_reason`); detail lain dibuang. */
const AI_OFF_DETAIL: Readonly<Record<string, string>> = {
  eskalasi: "eskalasi", admin_mengambil_alih: "admin mengambil alih", admin_membalas: "admin membalas", balasan_dari_hp: "balasan dari HP", kill_switch: "kill switch", manual: "dimatikan manual",
};
/** Kosakata cakupan kill switch yang dikembalikan (kode → label). Id channel/chat pada detail asli dibuang. `pemeriksaan_gagal` BUKAN cakupan dan TIDAK ada di sini (lihat `KILL_CHECK_FAILED_LABEL`). */
const KILL_SCOPE_LABEL: Readonly<Record<string, string>> = { global: "global", channel: "channel", fitur: "fitur follow-up", chat: "chat ini" };
/**
 * S-1: `kill_switch:pemeriksaan_gagal` berasal dari jalur fail-closed `checkAutomation` (galat saat MEMBACA tabel kill switch ⇒ otomatisasi dihentikan demi keamanan), bukan dari kill switch yang benar-benar
 * menyala. Labelnya tidak boleh memakai kata "menyala" (AGENTS §3.7/§4: tidak menyatakan keadaan tanpa bukti); operator tidak akan menemukan kill switch menyala di halaman Kill Switch.
 */
export const KILL_CHECK_FAILED_LABEL = "Pemeriksaan kill switch gagal (dihentikan demi keamanan)";
/** Cakupan mentah (`global` | `channel:<id>` | `feature:<kunci>` | `chat:<id>` | `pemeriksaan_gagal`) → kode cakupan aman, atau `null` bila tak dikenal. */
function killScopeCode(detail: string): string | null {
  const head = detail.split(":", 1)[0]!;
  if (head === "global" || head === "channel" || head === "chat" || head === "pemeriksaan_gagal") return head;
  if (head === "feature") return "fitur";
  return null;
}

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export const GENERIC_REASON_LABEL = "Alasan lain";
export const STEP_FAILED_LABEL = "Gagal terkirim";
export const STEP_UNCERTAIN_LABEL = "Hasil tidak pasti (jangan dikirim ulang; periksa di Meta)";

/**
 * Kode alasan AMAN + label Indonesia dari kode alasan mentah (`base` atau `base:detail`). Hanya `ai_off` (alasan AI Off) dan `kill_switch` (cakupan) membawa detail; id dan teks lain dibuang.
 * Kode di luar kosakata (`REASON_LABEL`) ⇒ `{ code: "lain", label: "Alasan lain" }`. `null`/kosong ⇒ keduanya `null`.
 */
export function safeReason(reason: string | null | undefined): { code: string | null; label: string | null } {
  if (typeof reason !== "string" || reason.trim() === "") return { code: null, label: null };
  const base = reasonBase(reason);
  if (!has(REASON_LABEL, base)) return { code: "lain", label: GENERIC_REASON_LABEL };
  const label = REASON_LABEL[base as keyof typeof REASON_LABEL];
  const detail = reason.length > base.length + 1 ? reason.slice(base.length + 1) : "";
  if (base === "ai_off" && has(AI_OFF_DETAIL, detail)) return { code: `ai_off:${detail}`, label: `${label} (${AI_OFF_DETAIL[detail]})` };
  if (base === "kill_switch" && detail) {
    const scope = killScopeCode(detail);
    if (scope === "pemeriksaan_gagal") return { code: "kill_switch:pemeriksaan_gagal", label: KILL_CHECK_FAILED_LABEL };
    if (scope) return { code: `kill_switch:${scope}`, label: `${label} (${KILL_SCOPE_LABEL[scope]})` };
  }
  return { code: base, label };
}

// ───────────────────────────── Kill switch pada status percakapan (P115-3; ADR-0051) ─────────────────────────────
/** Tidak ada kill switch yang menyala. Hanya dipakai bila pembacaan BERHASIL (bukan jawaban bawaan saat gagal baca). */
export const KILL_CLEAR_LABEL = "Kill switch: tidak ada yang menyala untuk follow-up chat ini saat status dimuat (global, channel, fitur follow-up, chat ini).";
/** Janji pembatalan/"tidak hidup lagi" sengaja BERSYARAT (RB-3): pembandingnya (`engaged_at` > `created_at`) melintasi jam aplikasi dan jam basis data dan pekerjanya harus berjalan (ADR-0046 §9.1 butir 15; `runner.ts` batas jujur). */
export const KILL_ENGAGED_LABEL = "Follow-up chat ini DIHENTIKAN oleh kill switch yang tercantum. Sistem memeriksa kill switch tepat sebelum tiap pengiriman, sehingga follow-up tidak dikirim selama kill switch itu menyala (pengiriman yang sudah melewati pemeriksaan terakhir beberapa detik sebelum kill switch dinyalakan masih dapat selesai), walau jadwal di panel ini masih tertulis menunggu. Sistem dirancang membatalkan jadwal itu pada pemeriksaan berikutnya dan tidak menghidupkannya kembali walau kill switch dilepas (bergantung pada pekerja yang berjalan dan jam server yang sinkron); kill switch hanya dilepas manual oleh pengelola kill switch.";
/** Pembacaan gagal: keadaan TIDAK DIKETAHUI. Sengaja tanpa kata "menyala" (AGENTS §3.7/§4: tidak menyatakan keadaan tanpa bukti), dan juga bukan klaim "bersih". */
export const KILL_UNREADABLE_LABEL = "Kill switch: tidak dapat diperiksa saat ini, jadi panel belum dapat memastikan apakah follow-up chat ini sedang dihentikan. Coba muat ulang.";
/** Kode tingkat di basis data (`scope_type`) → kode tingkat tampilan (kosakata yang sama dengan cakupan alasan batal). */
const KILL_LEVEL_OF: Readonly<Record<string, FollowUpKillLevel>> = { global: "global", channel: "channel", feature: "fitur", chat: "chat" };
/** "Kill switch menyala (global)" dst.: kosakata yang sama dengan label alasan batal (`safeReason`). */
export const killLevelLabel = (l: FollowUpKillLevel): string => `${REASON_LABEL.kill_switch} (${KILL_SCOPE_LABEL[l]})`;
/**
 * Bentuk tampilan keadaan kill switch dari hasil pembacaan: tiga keadaan yang saling lepas. Urutan tingkat TETAP (global, channel, fitur, chat) apa pun urutan masukan; duplikat dan cakupan yang tidak dikenal dibuang.
 * Pembacaan gagal ⇒ `tidak_terbaca` (BUKAN menyala dan BUKAN tidak menyala). Tidak pernah memuat alasan bebas, id, pelaku, atau waktu.
 */
export function killStatusView(r: { readable: true; levels: readonly string[] } | { readable: false }): FollowUpKillStatusView {
  if (!r.readable) return { state: "tidak_terbaca", levels: [], levelLabels: [], label: KILL_UNREADABLE_LABEL };
  const levels = FOLLOW_UP_KILL_LEVELS.filter((l) => r.levels.some((s) => KILL_LEVEL_OF[s] === l));
  if (levels.length === 0) return { state: "tidak_menyala", levels: [], levelLabels: [], label: KILL_CLEAR_LABEL };
  return { state: "menyala", levels, levelLabels: levels.map(killLevelLabel), label: KILL_ENGAGED_LABEL };
}

// ───────────────────────────── Langkah dan jadwal ─────────────────────────────
export type StepFacts = { step: 1 | 2; status: FollowUpStepStatus; reason: string | null; dueAt: Date | null; sentAt: Date | null };

/**
 * Bagian tampilan satu langkah. `gagal`/`belum_pasti`: kolom `reason` di basis data berisi kategori/teks galat kirim; di sini DIGANTI kode netral (`gagal`/`belum_pasti`) dan label netral,
 * sehingga tidak ada teks galat yang keluar (data minimum). `dilewati`/`batal`: kode alasan aman (`safeReason`). Status lain: tanpa alasan.
 */
export function stepReason(status: FollowUpStepStatus, reason: string | null): { reason: string | null; reasonLabel: string | null } {
  if (status === "gagal") return { reason: "gagal", reasonLabel: STEP_FAILED_LABEL };
  if (status === "belum_pasti") return { reason: "belum_pasti", reasonLabel: STEP_UNCERTAIN_LABEL };
  if (status === "dilewati" || status === "batal") {
    const r = safeReason(reason);
    // Sesuai CHECK basis data langkah dilewati/batal selalu punya alasan; bila (tak terduga) kosong, tetap beri label umum agar kalimatnya utuh.
    return { reason: r.code ?? "lain", reasonLabel: r.label ?? GENERIC_REASON_LABEL };
  }
  return { reason: null, reasonLabel: null };
}

/** Kalimat siap tampil satu langkah, mis. "FU-1 terjadwal 27 Des 2026, 12.00 WIB", "FU-1 dilewati: Jarak ke FU-2 kurang dari 3 jam", "FU-1 dibatalkan: Pelanggan membalas". */
export function stepSentence(step: 1 | 2, status: FollowUpStepStatus, reasonLabel: string | null, dueLabel: string | null, sentLabel: string | null): string {
  const fu = `FU-${step}`;
  switch (status) {
    case "terjadwal": return dueLabel ? `${fu} terjadwal ${dueLabel}` : `${fu} terjadwal`;
    case "diproses": return dueLabel ? `${fu} sedang diproses (jatuh tempo ${dueLabel})` : `${fu} sedang diproses`;
    case "dikirim": return sentLabel ? `${fu} dalam pengiriman sejak ${sentLabel}; menunggu konfirmasi status pesan` : `${fu} dalam pengiriman; menunggu konfirmasi status pesan`;
    case "selesai": return sentLabel ? `${fu} selesai: pesan diterima penyedia ${sentLabel}` : `${fu} selesai: pesan diterima penyedia`;
    case "dilewati": return `${fu} dilewati: ${reasonLabel ?? GENERIC_REASON_LABEL}`;
    case "batal": return `${fu} dibatalkan: ${reasonLabel ?? GENERIC_REASON_LABEL}`;
    case "gagal": return `${fu} ${STEP_FAILED_LABEL.toLowerCase()}`;
    case "belum_pasti": return `${fu} ${STEP_UNCERTAIN_LABEL.charAt(0).toLowerCase()}${STEP_UNCERTAIN_LABEL.slice(1)}`;
  }
}

/** Fragmen ringkas satu langkah untuk `scheduleSummary` ("FU-1 12.00 WIB", "FU-2 dilewati"). */
function stepFragment(s: StepFacts, tz: string, triggerAt: Date): string {
  const fu = `FU-${s.step}`;
  switch (s.status) {
    case "terjadwal":
    case "diproses": return s.dueAt ? `${fu} ${formatOrgClock(s.dueAt, tz, triggerAt)}` : fu;
    case "dikirim": return s.sentAt ? `${fu} dalam pengiriman ${formatOrgClock(s.sentAt, tz, triggerAt)}` : `${fu} dalam pengiriman`;
    case "selesai": return s.sentAt ? `${fu} selesai ${formatOrgClock(s.sentAt, tz, triggerAt)}` : `${fu} selesai`;
    case "dilewati": return `${fu} dilewati`;
    case "batal": return `${fu} dibatalkan`;
    case "gagal": return `${fu} gagal`;
    case "belum_pasti": return `${fu} tidak pasti`;
  }
}

/**
 * Ringkasan satu kalimat jadwal: "Aktif: FU-1 12.00 WIB, FU-2 28 Des 09.00 WIB" (tanggal ditulis hanya bila hari lokalnya berbeda dari hari pesan pemicu), "Selesai: FU-1 selesai 12.01 WIB, FU-2 dilewati",
 * atau "Dibatalkan karena: Pelanggan membalas".
 */
export function scheduleSummary(a: { status: FollowUpScheduleStatus; cancelReasonLabel: string | null; steps: readonly StepFacts[]; triggerAt: Date; timeZone: string }): string {
  if (a.status === "batal") return `Dibatalkan karena: ${a.cancelReasonLabel ?? "alasan tidak tercatat"}`;
  const body = [...a.steps].sort((x, y) => x.step - y.step).map((s) => stepFragment(s, a.timeZone, a.triggerAt)).join(", ");
  const head = a.status === "aktif" ? "Aktif" : "Selesai";
  return body ? `${head}: ${body}` : head;
}
