/**
 * Aturan waktu follow-up FU-1/FU-2 (Tahap 6 PR B1; ADR-0046; D-06, D-07, D-58, D-59). Modul DAUN MURNI: tanpa DB, tanpa env, tanpa jaringan, dan TANPA membaca jam sistem
 * (semua fungsi menerima `now`/`triggerAt` sebagai parameter supaya simulasi waktu di tes konsisten). Semua instan disimpan/dikembalikan sebagai `Date` (UTC); "jam kirim"
 * dihitung pada zona organisasi lewat `Intl.DateTimeFormat` dengan `timeZone` EKSPLISIT, sehingga hasilnya sama walau `process.env.TZ` server berbeda (CCP 6.4; T1-F19).
 * Tidak ada `getHours()`/`new Date(y, m, d)`/`toLocaleString()` tanpa zona di berkas ini: semuanya bergantung pada zona proses dan dilarang di sini.
 *
 * ── Definisi ──
 *  T  = waktu terbukti pesan pelanggan layak terakhir yang sudah dibalas (`trigger_at`).
 *  S  = jam kirim mulai (menit sejak 00.00 zona lokal, termasuk); E = jam kirim berakhir (menit, TIDAK termasuk): bawaan 480–1290 = 08.00–21.30 (D-59).
 *  E' = E − SEND_END_MARGIN_MIN (5 menit). ASUMSI (ADR-0046): jadwal tidak pernah jatuh lebih lambat dari E' supaya keterlambatan siklus worker (±60 detik) tidak
 *       melempar langkah ke luar jam kirim; pemeriksaan di titik komit tetap memakai batas SEBENARNYA [S, E).
 *  Slot sah = instan yang menit-lokalnya (dibulatkan ke bawah ke menit) ∈ [S, E'].
 *  Jendela layanan WhatsApp menutup pada T + 24 jam (AGENTS §7); batas kirim DEADLINE = T + 24 jam − 30 menit (D-06).
 *
 * ── FU-2 (D-06) ──
 *  Target = T + 23 jam. Target slot sah ⇒ due = target. Menit-lokal target > E' ⇒ due = E' pada hari lokal yang SAMA. Menit-lokal target < S ⇒ due = E' pada hari lokal SEBELUMNYA.
 *  Itu "slot jam kirim terakhir sebelum batas": due selalu ≤ target (≤ T+23j < DEADLINE) dan tidak ada slot sah di antara due dan target. Bila due ≤ now ⇒ dilewati `slot_sudah_lewat`.
 *  Pengaman: pengaturan ekstrem (jendela jam kirim sangat sempit) dapat menggeser FU-2 sampai ≤ T; hasil seperti itu bukan slot yang bermakna ⇒ dilewati `tanpa_slot_sah`.
 *
 * ── FU-1 (D-58, D-07) ──
 *  Target = T + N menit (N = `fu1OffsetMinutes`, bawaan 120). Target slot sah ⇒ due = target; menit-lokal < S ⇒ S pada hari lokal yang sama; menit-lokal > E' ⇒ S pada hari lokal BERIKUTNYA.
 *  ASUMSI tafsiran D-06/D-07 (ADR-0046 §9; perlu penegasan pemilik): FU-1 di luar jam kirim DITUNDA ke jam buka berikutnya (bukan dimajukan ke jam tutup sebelumnya), karena FU-1 harus
 *  tetap SEBELUM FU-2 dan tidak boleh lebih awal dari yang dimaksud pemilik; FU-2 sebaliknya digeser MUNDUR karena batas atasnya (jendela layanan) tidak dapat digeser maju.
 *  Bila due > DEADLINE ⇒ dilewati `jendela_tertutup`. Bila due < now − LATE_TOLERANCE ⇒ dilewati `slot_sudah_lewat` (toleransi 60 menit = ASUMSI ADR-0046; lebih lambat dari itu FU-1
 *  tidak dikirim "jauh dari waktu yang dimaksud").
 *
 * ── Jarak (D-07) ──
 *  Bila FU-1 dan FU-2 sama-sama terjadwal dan (due FU-2 − due FU-1) < MIN_GAP (3 jam), atau ≤ 0, FU-1 dilewati `jarak_kurang_dari_3_jam`; FU-2 tetap (FU-2 adalah yang terakhir
 *  yang masih berada di dalam jendela layanan). Jarak tepat 3 jam masih diperbolehkan.
 *
 * ── Pengaturan tak sah ──
 *  E' ≤ S (jam kirim tidak menyisakan slot sah), menit di luar 0–1440, offset FU-1 ≤ 0, atau zona waktu tak dikenal ⇒ KEDUA langkah dilewati `tanpa_slot_sah` (bukan galat): jadwal tetap
 *  tercatat dengan alasan yang dapat diaudit, dan tidak ada follow-up yang terkirim pada jam yang tidak jelas.
 *
 * Status istilah: aturan ini DIRANCANG dan diuji sebagai simulasi (tabel contoh + sifat umum di tes unit); BUKAN bukti perilaku dengan Meta nyata.
 */
import { DEADLINE_MARGIN_MIN, FU2_TARGET_MIN, LATE_TOLERANCE_MIN, MIN_GAP_MIN, SEND_END_MARGIN_MIN, SERVICE_WINDOW_MIN, type FuStep, type SkipReason } from "./constants";

const MIN_MS = 60_000;
const DAY_MS = 24 * 60 * MIN_MS;
const MINUTES_PER_DAY = 24 * 60;

/** Bagian-bagian waktu dinding (wall clock) pada suatu zona. `month` 1–12. */
export type LocalParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

/** Pengaturan yang dipakai perencana (himpunan bagian `FollowUpSettings`; sengaja tidak mengimpor settings.ts agar berkas ini tetap daun tanpa DB). */
export type TimingSettings = { sendStartMinute: number; sendEndMinute: number; fu1OffsetMinutes: number; timezone: string };
export type SendHours = { sendStartMinute: number; sendEndMinute: number; timezone: string };

export type PlannedStep = {
  step: FuStep;
  /**
   * Waktu jatuh tempo (UTC). KONTRAK: `skipReason === null` ⇔ `dueAt !== null`. Langkah yang dilewati TIDAK membawa `dueAt` (waktu yang "seharusnya" tidak disimpan agar
   * tidak ada pembaca yang salah mengira langkah itu terjadwal).
   */
  dueAt: Date | null;
  skipReason: SkipReason | null;
};
export type Plan = { steps: [PlannedStep, PlannedStep]; /** T + 24 jam: jendela layanan menutup */ closesAt: Date; /** T + 24 jam − 30 menit: batas kirim */ deadlineAt: Date };

// ───────────────────────────── Konversi zona (Intl, zona eksplisit) ─────────────────────────────
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    // `hourCycle: "h23"` menghindari jam "24" pada tengah malam; locale tetap "en-US" agar angka selalu ASCII (bukan angka Arab/Persia) apa pun locale server.
    f = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Apakah `timezone` nama zona IANA yang dikenal runtime. */
export function isValidTimeZone(timezone: string): boolean {
  if (typeof timezone !== "string" || timezone.trim() === "") return false;
  try { formatterFor(timezone); return true; } catch { return false; }
}

/** Waktu dinding `d` pada zona `timezone` (detik dibulatkan ke bawah). Melempar RangeError untuk zona tak dikenal atau `Date` tidak valid. */
export function localParts(d: Date, timezone: string): LocalParts {
  const out: Record<string, number> = {};
  for (const p of formatterFor(timezone).formatToParts(d)) if (p.type !== "literal") out[p.type] = Number(p.value);
  return { year: out.year!, month: out.month!, day: out.day!, hour: out.hour! % 24, minute: out.minute!, second: out.second! };
}

/** Waktu dinding sebagai milidetik "seolah-olah UTC" — dasar penghitungan offset dan perbandingan waktu dinding. */
const wallMs = (p: Pick<LocalParts, "year" | "month" | "day"> & Partial<Pick<LocalParts, "hour" | "minute" | "second">>): number =>
  Date.UTC(p.year, p.month - 1, p.day, p.hour ?? 0, p.minute ?? 0, p.second ?? 0);

/** Selisih zona terhadap UTC pada instan `d`, dalam MENIT (timur UTC positif; Asia/Jakarta = +420). Ikut berubah mengikuti DST zona itu. */
export function tzOffsetMinutes(d: Date, timezone: string): number {
  const base = Math.floor(d.getTime() / 1000) * 1000;
  return Math.round((wallMs(localParts(d, timezone)) - base) / MIN_MS);
}

/** Menit sejak 00.00 pada zona `timezone` (0–1439; detik diabaikan). */
export function localMinuteOfDay(d: Date, timezone: string): number {
  const p = localParts(d, timezone);
  return p.hour * 60 + p.minute;
}

/**
 * Instan UTC dari waktu dinding `p` pada zona `timezone`. Nilai di luar rentang (mis. `day: 32`, `day: 0`, `hour: 25`) dinormalisasi kalender seperti `Date.UTC`, sehingga "hari berikutnya"
 * cukup `day + 1`. Benar untuk zona tanpa DST (Asia/Jakarta) dan zona ber-DST: dua kandidat offset (sebelum dan sesudah kemungkinan peralihan DST dalam ±24 jam) diperiksa balik terhadap waktu
 * dinding; waktu dinding AMBIGU (jam yang berulang saat DST berakhir) memberi kemunculan PERTAMA, dan waktu yang TIDAK ADA (jam yang dilompati saat DST mulai) digeser maju memakai offset sebelum peralihan.
 */
export function zonedToUtc(p: Pick<LocalParts, "year" | "month" | "day"> & Partial<Pick<LocalParts, "hour" | "minute" | "second">>, timezone: string): Date {
  const wall = wallMs(p);
  const before = tzOffsetMinutes(new Date(wall - DAY_MS), timezone) * MIN_MS;
  const after = tzOffsetMinutes(new Date(wall + DAY_MS), timezone) * MIN_MS;
  const matches = [...new Set([wall - before, wall - after])].filter((c) => wallMs(localParts(new Date(c), timezone)) === wall);
  return new Date(matches.length > 0 ? Math.min(...matches) : wall - before);
}

/** "HH:MM" 24 jam untuk menit sejak 00.00 (mis. 480 → "08:00", 1290 → "21:30"; 1440 → "24:00"). Bentuk ini juga cocok untuk isian `<input type="time">`. */
export function minutesToHHMM(minutes: number): string {
  const m = Math.max(0, Math.min(MINUTES_PER_DAY, Math.trunc(minutes)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * Apakah `d` berada dalam jam kirim zona organisasi: S ≤ menit-lokal < E (batas SEBENARNYA [S, E); dipakai di titik komit dan `preSend`). Jam kirim dengan S ≥ E dianggap kosong
 * (tidak ada waktu yang sah): jam kirim yang melewati tengah malam tidak didukung.
 */
export function isWithinSendHours(d: Date, h: SendHours): boolean {
  if (!(h.sendStartMinute < h.sendEndMinute)) return false;
  const m = localMinuteOfDay(d, h.timezone);
  return m >= h.sendStartMinute && m < h.sendEndMinute;
}

/** Jendela layanan 24 jam menutup pada pesan pelanggan terakhir + 24 jam. */
export function windowClosesAt(lastCustomerAt: Date): Date {
  return new Date(lastCustomerAt.getTime() + SERVICE_WINDOW_MIN * MIN_MS);
}
/** Batas kirim (D-06): pesan pelanggan terakhir + 24 jam − 30 menit. Pengiriman di titik komit hanya sah bila `now` < nilai ini. */
export function deadlineAt(lastCustomerAt: Date): Date {
  return new Date(lastCustomerAt.getTime() + (SERVICE_WINDOW_MIN - DEADLINE_MARGIN_MIN) * MIN_MS);
}

/** Instan pada hari lokal `d` (digeser `dayOffset` hari) pukul `minuteOfDay` zona `timezone`. */
function atLocalMinute(d: Date, timezone: string, minuteOfDay: number, dayOffset: number): Date {
  const p = localParts(d, timezone);
  return zonedToUtc({ year: p.year, month: p.month, day: p.day + dayOffset, hour: Math.floor(minuteOfDay / 60), minute: minuteOfDay % 60, second: 0 }, timezone);
}

const settingsUsable = (s: TimingSettings): boolean =>
  Number.isInteger(s.sendStartMinute) && Number.isInteger(s.sendEndMinute) && Number.isFinite(s.fu1OffsetMinutes)
  && s.sendStartMinute >= 0 && s.sendEndMinute <= MINUTES_PER_DAY
  && s.sendEndMinute - SEND_END_MARGIN_MIN > s.sendStartMinute
  && s.fu1OffsetMinutes > 0
  && isValidTimeZone(s.timezone);

/**
 * Merencanakan FU-1 dan FU-2 untuk pemicu T (`triggerAt`) pada waktu `now`. Murni dan deterministik: hasil hanya bergantung pada argumen. Aturan lengkap di komentar berkas.
 * Selalu mengembalikan DUA langkah (urutan [FU-1, FU-2]); langkah yang tidak dijadwalkan membawa `skipReason` dan `dueAt: null`.
 */
export function planFollowUp(a: { triggerAt: Date; now: Date; settings: TimingSettings }): Plan {
  const { triggerAt: T, now, settings: s } = a;
  const closesAt = windowClosesAt(T);
  const deadline = deadlineAt(T);
  const skipped = (step: FuStep, skipReason: SkipReason): PlannedStep => ({ step, dueAt: null, skipReason });
  const planned = (step: FuStep, dueAt: Date): PlannedStep => ({ step, dueAt, skipReason: null });

  if (!settingsUsable(s)) return { steps: [skipped(1, "tanpa_slot_sah"), skipped(2, "tanpa_slot_sah")], closesAt, deadlineAt: deadline };

  const tz = s.timezone;
  const S = s.sendStartMinute;
  const Ep = s.sendEndMinute - SEND_END_MARGIN_MIN;
  const validSlot = (m: number) => m >= S && m <= Ep;

  // FU-2: slot sah TERAKHIR yang ≤ T + 23 jam.
  const target2 = new Date(T.getTime() + FU2_TARGET_MIN * MIN_MS);
  const m2 = localMinuteOfDay(target2, tz);
  const due2 = validSlot(m2) ? target2 : atLocalMinute(target2, tz, Ep, m2 > Ep ? 0 : -1);
  let fu2: PlannedStep;
  if (due2.getTime() <= T.getTime()) fu2 = skipped(2, "tanpa_slot_sah");
  else if (due2.getTime() <= now.getTime()) fu2 = skipped(2, "slot_sudah_lewat");
  else fu2 = planned(2, due2);

  // FU-1: slot sah PERTAMA yang ≥ T + N menit (ditunda ke jam buka berikutnya bila di luar jam kirim).
  const target1 = new Date(T.getTime() + s.fu1OffsetMinutes * MIN_MS);
  const m1 = localMinuteOfDay(target1, tz);
  const due1 = validSlot(m1) ? target1 : atLocalMinute(target1, tz, S, m1 < S ? 0 : 1);
  let fu1: PlannedStep;
  if (due1.getTime() > deadline.getTime()) fu1 = skipped(1, "jendela_tertutup");
  else if (due1.getTime() < now.getTime() - LATE_TOLERANCE_MIN * MIN_MS) fu1 = skipped(1, "slot_sudah_lewat");
  else if (fu2.dueAt && fu2.dueAt.getTime() - due1.getTime() < MIN_GAP_MIN * MIN_MS) fu1 = skipped(1, "jarak_kurang_dari_3_jam");
  else fu1 = planned(1, due1);

  return { steps: [fu1, fu2], closesAt, deadlineAt: deadline };
}
