/**
 * @tahap-6 PR B1 (ADR-0046; D-06, D-07, D-58, D-59) — unit MURNI aturan waktu follow-up `timing.ts` (tanpa DB, tanpa jaringan, tanpa jam sistem).
 * CCP 6.4: tabel contoh aturan waktu (> 14 kasus) + sifat umum + hasil IDENTIK walau zona waktu proses server berbeda (T1-F19).
 * Status = DIRANCANG sebagai bukti SIMULASI waktu (fungsi murni; `now` diberikan tes); hasil eksekusi dicatat di PR/laporan Tahap 6, BUKAN bukti perilaku Meta nyata.
 * Semua waktu dalam tabel ditulis dengan offset eksplisit (mis. "+07:00" = Asia/Jakarta) supaya pembacaan tabel tidak bergantung pada zona proses.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, DEADLINE_MARGIN_MIN, FU2_TARGET_MIN, LATE_TOLERANCE_MIN, MIN_GAP_MIN, SEND_END_MARGIN_MIN, SERVICE_WINDOW_MIN, SKIP_REASONS, type SkipReason } from "@/modules/follow-up/constants";
import {
  deadlineAt, isValidTimeZone, isWithinSendHours, localMinuteOfDay, localParts, minutesToHHMM, planFollowUp, tzOffsetMinutes, windowClosesAt, zonedToUtc,
  type Plan, type TimingSettings,
} from "@/modules/follow-up/timing";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DEFAULTS: TimingSettings = {
  sendStartMinute: DEFAULT_SETTINGS.sendStartMinute, sendEndMinute: DEFAULT_SETTINGS.sendEndMinute, fu1OffsetMinutes: DEFAULT_SETTINGS.fu1OffsetMinutes, timezone: DEFAULT_SETTINGS.timezone,
};

type Expected = string; // ISO dengan offset (terjadwal) ATAU "skip:<alasan>" (dilewati)
type Row = { name: string; t: string; now?: string; settings?: Partial<TimingSettings>; fu1: Expected; fu2: Expected };

/**
 * TABEL CONTOH aturan waktu (CCP 6.4). Bawaan: jam kirim 08.00–21.30 (S=480, E=1290, E′=21.25), FU-1 = T+120 menit, zona Asia/Jakarta (+07:00).
 * `now` bawaan = T (jadwal dibuat tepat sesudah balasan AI). Hari: 18 Jan 2027 = hari T, 19 Jan = hari berikutnya.
 */
const TABLE: Row[] = [
  { name: "01 pagi (T 09.00): FU-1 T+2j; FU-2 target tepat di S (08.00) = sah", t: "2027-01-18T09:00:00+07:00", fu1: "2027-01-18T11:00:00+07:00", fu2: "2027-01-19T08:00:00+07:00" },
  { name: "02 siang (T 12.30)", t: "2027-01-18T12:30:00+07:00", fu1: "2027-01-18T14:30:00+07:00", fu2: "2027-01-19T11:30:00+07:00" },
  { name: "03 sore (T 17.45)", t: "2027-01-18T17:45:00+07:00", fu1: "2027-01-18T19:45:00+07:00", fu2: "2027-01-19T16:45:00+07:00" },
  { name: "04 malam (T 20.00): target FU-1 22.00 di luar jam kirim ⇒ DITUNDA ke 08.00 hari berikutnya (D-07)", t: "2027-01-18T20:00:00+07:00", fu1: "2027-01-19T08:00:00+07:00", fu2: "2027-01-19T19:00:00+07:00" },
  { name: "05 batas E′: target FU-1 tepat 21.25 ⇒ sah, tidak digeser", t: "2027-01-18T19:25:00+07:00", fu1: "2027-01-18T21:25:00+07:00", fu2: "2027-01-19T18:25:00+07:00" },
  { name: "06 satu menit lewat E′: target FU-1 21.26 ⇒ ditunda ke 08.00 berikutnya", t: "2027-01-18T19:26:00+07:00", fu1: "2027-01-19T08:00:00+07:00", fu2: "2027-01-19T18:26:00+07:00" },
  { name: "07 batas E: target FU-1 tepat 21.30 ⇒ ditunda ke 08.00 berikutnya", t: "2027-01-18T19:30:00+07:00", fu1: "2027-01-19T08:00:00+07:00", fu2: "2027-01-19T18:30:00+07:00" },
  { name: "08 lewat tengah malam (T 23.30): FU-1 jatuh 01.30 ⇒ 08.00 hari yang sama (19 Jan); FU-2 target 22.30 ⇒ digeser MUNDUR ke 21.25", t: "2027-01-18T23:30:00+07:00", fu1: "2027-01-19T08:00:00+07:00", fu2: "2027-01-19T21:25:00+07:00" },
  { name: "09 sebelum jam buka (T 05.00): FU-1 ⇒ 08.00 hari T; FU-2 target 04.00 ⇒ digeser MUNDUR ke 21.25 HARI SEBELUMNYA (hari T)", t: "2027-01-18T05:00:00+07:00", fu1: "2027-01-18T08:00:00+07:00", fu2: "2027-01-18T21:25:00+07:00" },
  { name: "10 tepat jam buka (T 08.00): FU-2 target 07.00 hari berikutnya ⇒ 21.25 hari T", t: "2027-01-18T08:00:00+07:00", fu1: "2027-01-18T10:00:00+07:00", fu2: "2027-01-18T21:25:00+07:00" },
  { name: "11 dini hari (T 01.00): FU-2 target 00.00 ⇒ 21.25 hari T (masih > T)", t: "2027-01-18T01:00:00+07:00", fu1: "2027-01-18T08:00:00+07:00", fu2: "2027-01-18T21:25:00+07:00" },
  { name: "12 FU-2 target tepat di E′ (T 22.25 ⇒ 21.25 berikutnya) = sah, tidak digeser", t: "2027-01-18T22:25:00+07:00", fu1: "2027-01-19T08:00:00+07:00", fu2: "2027-01-19T21:25:00+07:00" },
  { name: "13 FU-2 target tepat di E (T 22.30 ⇒ 21.30 berikutnya) ⇒ digeser mundur ke E′ hari yang sama", t: "2027-01-18T22:30:00+07:00", fu1: "2027-01-19T08:00:00+07:00", fu2: "2027-01-19T21:25:00+07:00" },
  { name: "14 detik pada T dipertahankan (T 09.00.13)", t: "2027-01-18T09:00:13+07:00", fu1: "2027-01-18T11:00:13+07:00", fu2: "2027-01-19T08:00:13+07:00" },
  { name: "15 detik pada target FU-2 tepat menit E′ (21.25.40) tetap sah (menit dibulatkan ke bawah)", t: "2027-01-18T22:25:40+07:00", fu1: "2027-01-19T08:00:00+07:00", fu2: "2027-01-19T21:25:40+07:00" },
  { name: "16 offset kustom 1200 menit: FU-1 jatuh 08.00 = FU-2 08.00 ⇒ jarak 0 ⇒ FU-1 dilewati, FU-2 tetap (D-07)", t: "2027-01-18T09:00:00+07:00", settings: { fu1OffsetMinutes: 1200 }, fu1: "skip:jarak_kurang_dari_3_jam", fu2: "2027-01-19T08:00:00+07:00" },
  { name: "17 jarak TEPAT 3 jam masih diperbolehkan (offset 1200, T 12.00: 08.00 → 11.00)", t: "2027-01-18T12:00:00+07:00", settings: { fu1OffsetMinutes: 1200 }, fu1: "2027-01-19T08:00:00+07:00", fu2: "2027-01-19T11:00:00+07:00" },
  { name: "18 jarak 2 jam 59 menit ⇒ FU-1 dilewati (offset 1201, T 12.00: 08.01 → 11.00)", t: "2027-01-18T12:00:00+07:00", settings: { fu1OffsetMinutes: 1201 }, fu1: "skip:jarak_kurang_dari_3_jam", fu2: "2027-01-19T11:00:00+07:00" },
  { name: "19 FU-1 melewati T+24j−30m ⇒ jendela_tertutup (offset 1380, T 23.30: target 22.30 ⇒ 20 Jan 08.00 > 19 Jan 23.00); FU-2 tetap", t: "2027-01-18T23:30:00+07:00", settings: { fu1OffsetMinutes: 1380 }, fu1: "skip:jendela_tertutup", fu2: "2027-01-19T21:25:00+07:00" },
  { name: "20 balasan terlambat 4 jam (now 13.00): due FU-1 11.00 lebih lama dari toleransi 60 mnt ⇒ slot_sudah_lewat; FU-2 tetap", t: "2027-01-18T09:00:00+07:00", now: "2027-01-18T13:00:00+07:00", fu1: "skip:slot_sudah_lewat", fu2: "2027-01-19T08:00:00+07:00" },
  { name: "21 toleransi: due FU-1 (11.00) persis 60 menit sebelum now (12.00) ⇒ masih dijadwalkan (langsung diproses worker)", t: "2027-01-18T09:00:00+07:00", now: "2027-01-18T12:00:00+07:00", fu1: "2027-01-18T11:00:00+07:00", fu2: "2027-01-19T08:00:00+07:00" },
  { name: "22 toleransi lewat 1 detik (now 12.00.01) ⇒ FU-1 slot_sudah_lewat", t: "2027-01-18T09:00:00+07:00", now: "2027-01-18T12:00:01+07:00", fu1: "skip:slot_sudah_lewat", fu2: "2027-01-19T08:00:00+07:00" },
  { name: "23 FU-2 satu detik sebelum jatuh tempo (now 07.59.59 hari berikutnya) ⇒ masih terjadwal; FU-1 sudah lewat", t: "2027-01-18T09:00:00+07:00", now: "2027-01-19T07:59:59+07:00", fu1: "skip:slot_sudah_lewat", fu2: "2027-01-19T08:00:00+07:00" },
  { name: "24 FU-2 jatuh tempo tepat now (08.00.00 hari berikutnya) ⇒ slot_sudah_lewat", t: "2027-01-18T09:00:00+07:00", now: "2027-01-19T08:00:00+07:00", fu1: "skip:slot_sudah_lewat", fu2: "skip:slot_sudah_lewat" },
  { name: "25 pengaturan tak sah: E′ = S (E 08.05 ⇒ E′ 08.00 = S) ⇒ kedua langkah tanpa_slot_sah", t: "2027-01-18T09:00:00+07:00", settings: { sendEndMinute: 485 }, fu1: "skip:tanpa_slot_sah", fu2: "skip:tanpa_slot_sah" },
  { name: "26 pengaturan tak sah: jam kirim terbalik (S 21.30, E 08.00)", t: "2027-01-18T09:00:00+07:00", settings: { sendStartMinute: 1290, sendEndMinute: 480 }, fu1: "skip:tanpa_slot_sah", fu2: "skip:tanpa_slot_sah" },
  { name: "27 pengaturan tak sah: S = E", t: "2027-01-18T09:00:00+07:00", settings: { sendStartMinute: 600, sendEndMinute: 600 }, fu1: "skip:tanpa_slot_sah", fu2: "skip:tanpa_slot_sah" },
  { name: "28 jam kirim sesempit mungkin yang sah (S 08.00, E 08.06 ⇒ E′ 08.01): FU-1 ditunda 08.00, FU-2 08.00 ⇒ jarak 0 ⇒ FU-1 dilewati", t: "2027-01-18T09:00:00+07:00", settings: { sendEndMinute: 486 }, fu1: "skip:jarak_kurang_dari_3_jam", fu2: "2027-01-19T08:00:00+07:00" },
  { name: "29 jam kirim kustom 09.00–17.00 (E′ 16.55): target FU-1 17.00 di luar ⇒ 09.00 berikutnya", t: "2027-01-18T15:00:00+07:00", settings: { sendStartMinute: 540, sendEndMinute: 1020 }, fu1: "2027-01-19T09:00:00+07:00", fu2: "2027-01-19T14:00:00+07:00" },
  { name: "30 zona organisasi lain, melintasi DST (America/New_York, majuin jam 14 Mar 2027): FU-1 ditunda ke 08.00 EDT; FU-2 = T+23j (20.00 EDT)", t: "2027-03-13T20:00:00-05:00", settings: { timezone: "America/New_York" }, fu1: "2027-03-14T08:00:00-04:00", fu2: "2027-03-14T20:00:00-04:00" },
  { name: "31 zona organisasi lain, DST berakhir (America/New_York, mundurkan jam 7 Nov 2027): target FU-2 03.00 EST ⇒ 21.25 EDT hari sebelumnya", t: "2027-11-06T05:00:00-04:00", settings: { timezone: "America/New_York" }, fu1: "2027-11-06T08:00:00-04:00", fu2: "2027-11-06T21:25:00-04:00" },
  { name: "32 zona organisasi UTC+14 (Pacific/Kiritimati) = hasil sama dengan Jakarta pada jam dinding yang sama", t: "2027-01-18T20:00:00+14:00", settings: { timezone: "Pacific/Kiritimati" }, fu1: "2027-01-19T08:00:00+14:00", fu2: "2027-01-19T19:00:00+14:00" },
];

const planOf = (r: Row): Plan => planFollowUp({ triggerAt: new Date(r.t), now: new Date(r.now ?? r.t), settings: { ...DEFAULTS, ...r.settings } });
const show = (s: Plan["steps"][number]): string => (s.skipReason ? `skip:${s.skipReason}` : s.dueAt!.toISOString());
const norm = (e: Expected): string => (e.startsWith("skip:") ? e : new Date(e).toISOString());
const runTable = () => TABLE.map((r) => { const p = planOf(r); return [show(p.steps[0]), show(p.steps[1])] as const; });
const expectedTable = () => TABLE.map((r) => [norm(r.fu1), norm(r.fu2)] as const);

describe("@tahap-6 aturan waktu follow-up: nilai keputusan dan konstanta", () => {
  it("bawaan = keputusan pemilik: jam kirim 08.00–21.30 Asia/Jakarta (D-59), FU-1 = T+2 jam (D-58); FU-2 T+23j, batas T+24j−30m, jarak minimum 3 jam (D-06/D-07)", () => {
    expect(DEFAULTS).toEqual({ sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, timezone: "Asia/Jakarta" });
    expect(FU2_TARGET_MIN).toBe(23 * 60);
    expect(SERVICE_WINDOW_MIN).toBe(24 * 60);
    expect(DEADLINE_MARGIN_MIN).toBe(30);
    expect(MIN_GAP_MIN).toBe(3 * 60);
    expect(SEND_END_MARGIN_MIN).toBe(5); // ASUMSI ADR-0046
    expect(LATE_TOLERANCE_MIN).toBe(60); // ASUMSI ADR-0046
  });

  it("windowClosesAt = +24 jam dan deadlineAt = +24 jam − 30 menit dari pesan pelanggan terakhir", () => {
    const T = new Date("2027-01-18T02:00:00Z");
    expect(windowClosesAt(T).toISOString()).toBe("2027-01-19T02:00:00.000Z");
    expect(deadlineAt(T).toISOString()).toBe("2027-01-19T01:30:00.000Z");
    const p = planOf(TABLE[0]!);
    expect(p.closesAt.getTime() - new Date(TABLE[0]!.t).getTime()).toBe(24 * HOUR);
    expect(p.deadlineAt.getTime() - new Date(TABLE[0]!.t).getTime()).toBe(24 * HOUR - 30 * MIN);
  });

  it("minutesToHHMM: HH:MM 24 jam berlatar nol (480 → 08:00, 1290 → 21:30, 1440 → 24:00) dan dijepit ke 0–1440", () => {
    expect(minutesToHHMM(0)).toBe("00:00");
    expect(minutesToHHMM(5)).toBe("00:05");
    expect(minutesToHHMM(480)).toBe("08:00");
    expect(minutesToHHMM(1290)).toBe("21:30");
    expect(minutesToHHMM(1439)).toBe("23:59");
    expect(minutesToHHMM(1440)).toBe("24:00");
    expect(minutesToHHMM(-30)).toBe("00:00");
    expect(minutesToHHMM(5000)).toBe("24:00");
  });
});

describe("@tahap-6 tabel contoh aturan waktu (CCP 6.4): > 14 kasus, FU-2 bergeser ke slot terakhir yang sah, FU-1 tertunda/dilewati", () => {
  it("tabel memuat lebih dari 14 kasus dan mencakup setiap alasan lewati perencanaan", () => {
    expect(TABLE.length).toBeGreaterThan(14);
    const reasons = new Set(TABLE.flatMap((r) => [r.fu1, r.fu2]).filter((e) => e.startsWith("skip:")).map((e) => e.slice(5)));
    for (const r of ["jarak_kurang_dari_3_jam", "slot_sudah_lewat", "tanpa_slot_sah", "jendela_tertutup"] as SkipReason[]) expect(reasons.has(r), r).toBe(true);
  });

  for (const row of TABLE) {
    it(row.name, () => {
      const p = planOf(row);
      expect(p.steps.map((s) => s.step)).toEqual([1, 2]);
      expect(show(p.steps[0])).toBe(norm(row.fu1));
      expect(show(p.steps[1])).toBe(norm(row.fu2));
    });
  }

  it("kontrak PlannedStep: dilewati ⇔ tanpa dueAt (tidak ada langkah 'setengah terjadwal'); alasan selalu anggota SKIP_REASONS", () => {
    for (const r of TABLE) for (const s of planOf(r).steps) {
      expect(s.skipReason === null, r.name).toBe(s.dueAt !== null);
      if (s.skipReason) expect((SKIP_REASONS as readonly string[]).includes(s.skipReason), r.name).toBe(true);
    }
  });
});

describe("@tahap-6 pengaturan tak sah ⇒ kedua langkah dilewati tanpa_slot_sah (bukan galat)", () => {
  const T = new Date("2027-01-18T02:00:00Z");
  const bad: [string, Partial<TimingSettings>][] = [
    ["zona waktu tak dikenal", { timezone: "Mars/Olympus" }], ["zona waktu kosong", { timezone: "" }],
    ["offset FU-1 nol", { fu1OffsetMinutes: 0 }], ["offset FU-1 negatif", { fu1OffsetMinutes: -5 }], ["offset FU-1 NaN", { fu1OffsetMinutes: Number.NaN }],
    ["S negatif", { sendStartMinute: -1 }], ["E melebihi 1440", { sendEndMinute: 1441 }], ["S bukan bilangan bulat", { sendStartMinute: 480.5 }], ["E NaN", { sendEndMinute: Number.NaN }],
  ];
  for (const [name, patch] of bad) {
    it(name, () => {
      const p = planFollowUp({ triggerAt: T, now: T, settings: { ...DEFAULTS, ...patch } });
      expect(p.steps.map((s) => [s.skipReason, s.dueAt])).toEqual([["tanpa_slot_sah", null], ["tanpa_slot_sah", null]]);
    });
  }
  it("jendela layanan tetap dihitung walau pengaturan tak sah (closesAt/deadlineAt)", () => {
    const p = planFollowUp({ triggerAt: T, now: T, settings: { ...DEFAULTS, timezone: "Mars/Olympus" } });
    expect(p.closesAt.getTime()).toBe(T.getTime() + 24 * HOUR);
    expect(p.deadlineAt.getTime()).toBe(T.getTime() + 24 * HOUR - 30 * MIN);
  });
  it("isValidTimeZone", () => {
    expect(isValidTimeZone("Asia/Jakarta")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone("   ")).toBe(false);
  });
});

// ───────────────────────────── Sifat umum (sapuan T × pengaturan) ─────────────────────────────
const SWEEP_SETTINGS: TimingSettings[] = [
  DEFAULTS,
  { ...DEFAULTS, sendStartMinute: 540, sendEndMinute: 1020, fu1OffsetMinutes: 60 },
  { ...DEFAULTS, sendStartMinute: 0, sendEndMinute: 1440, fu1OffsetMinutes: 30 },
  { ...DEFAULTS, fu1OffsetMinutes: 1200 },
  { ...DEFAULTS, sendStartMinute: 600, sendEndMinute: 700, fu1OffsetMinutes: 240 },
  { ...DEFAULTS, timezone: "America/New_York" },
  { ...DEFAULTS, timezone: "Pacific/Kiritimati", fu1OffsetMinutes: 90 },
];
/** T tiap 17 menit + 7 detik selama 96 jam (melintasi peralihan DST America/New_York 14 Mar 2027); pencacah tidak selaras dengan batas menit/jam. */
const GRID: Date[] = Array.from({ length: 339 }, (_, i) => new Date(Date.parse("2027-03-12T00:00:07Z") + i * (17 * MIN)));

describe("@tahap-6 sifat umum aturan waktu (sapuan T × 7 pengaturan, now = T)", () => {
  const Ep = (s: TimingSettings) => s.sendEndMinute - SEND_END_MARGIN_MIN;
  const validSlot = (s: TimingSettings, d: Date) => { const m = localMinuteOfDay(d, s.timezone); return m >= s.sendStartMinute && m <= Ep(s); };
  /** Instan pertama (kelipatan 1 menit dari `fromMs`) sampai `toMs` yang merupakan slot sah, atau null. `inclusive` menentukan apakah `toMs` ikut diperiksa. Tanpa `expect` di dalam putaran (ratusan ribu langkah). */
  const firstValidSlot = (s: TimingSettings, fromMs: number, toMs: number, inclusive: boolean): string | null => {
    for (let t = fromMs; inclusive ? t <= toMs : t < toMs; t += MIN) if (validSlot(s, new Date(t))) return new Date(t).toISOString();
    return null;
  };

  it("tak ada dueAt di luar [S, E′] lokal; FU-2 ∈ (T, T+23j]; FU-1 ∈ [T+N, T+24j−30m]; jarak FU-1 → FU-2 ≥ 3 jam bila keduanya terjadwal; alasan hanya yang masuk akal", () => {
    let planned = 0;
    for (const s of SWEEP_SETTINGS) for (const T of GRID) {
      const [fu1, fu2] = planFollowUp({ triggerAt: T, now: T, settings: s }).steps;
      const ctx = `${s.timezone} S${s.sendStartMinute} E${s.sendEndMinute} N${s.fu1OffsetMinutes} T${T.toISOString()}`;
      for (const st of [fu1, fu2]) {
        expect(st.skipReason === null, ctx).toBe(st.dueAt !== null);
        if (st.dueAt) { planned++; expect(validSlot(s, st.dueAt), `${ctx} step${st.step}`).toBe(true); }
        if (st.skipReason) expect(["jarak_kurang_dari_3_jam", "jendela_tertutup", "tanpa_slot_sah"], `${ctx} step${st.step}`).toContain(st.skipReason); // now = T ⇒ tidak pernah 'slot_sudah_lewat'
      }
      if (fu2.dueAt) {
        expect(fu2.dueAt.getTime(), ctx).toBeGreaterThan(T.getTime());
        expect(fu2.dueAt.getTime(), ctx).toBeLessThanOrEqual(T.getTime() + FU2_TARGET_MIN * MIN);
      }
      if (fu1.dueAt) {
        expect(fu1.dueAt.getTime(), ctx).toBeGreaterThanOrEqual(T.getTime() + s.fu1OffsetMinutes * MIN);
        expect(fu1.dueAt.getTime(), ctx).toBeLessThanOrEqual(T.getTime() + (SERVICE_WINDOW_MIN - DEADLINE_MARGIN_MIN) * MIN);
      }
      if (fu1.dueAt && fu2.dueAt) expect(fu2.dueAt.getTime() - fu1.dueAt.getTime(), ctx).toBeGreaterThanOrEqual(MIN_GAP_MIN * MIN);
    }
    expect(planned).toBeGreaterThan(1000); // sapuan benar-benar menjadwalkan, bukan melewati semuanya
  });

  it("dengan pengaturan bawaan KEDUA langkah selalu terjadwal untuk setiap T (jarak minimum tidak pernah melanggar pada T+2j/T+23j)", () => {
    for (const T of GRID) {
      const [fu1, fu2] = planFollowUp({ triggerAt: T, now: T, settings: DEFAULTS }).steps;
      expect([fu1.skipReason, fu2.skipReason], T.toISOString()).toEqual([null, null]);
    }
  });

  it("FU-2 adalah slot sah TERAKHIR ≤ T+23j (tak ada slot sah di antara due dan target); FU-1 adalah slot sah PERTAMA ≥ T+N (tak ada slot sah antara target dan due)", () => {
    let shifted2 = 0, shifted1 = 0;
    for (const s of SWEEP_SETTINGS) for (let i = 0; i < GRID.length; i += 7) {
      const T = GRID[i]!;
      const [fu1, fu2] = planFollowUp({ triggerAt: T, now: T, settings: s }).steps;
      const ctx = `${s.timezone} S${s.sendStartMinute} E${s.sendEndMinute} N${s.fu1OffsetMinutes} T${T.toISOString()}`;
      if (fu2.dueAt) {
        const target2 = T.getTime() + FU2_TARGET_MIN * MIN;
        if (fu2.dueAt.getTime() < target2) {
          shifted2++;
          expect(localMinuteOfDay(fu2.dueAt, s.timezone), ctx).toBe(Ep(s)); // digeser ⇒ tepat E′
          expect(fu2.dueAt.getTime() % MIN, ctx).toBe(0);
          expect(firstValidSlot(s, fu2.dueAt.getTime() + MIN, target2, true), ctx).toBeNull();
        } else expect(validSlot(s, new Date(target2)), ctx).toBe(true); // tidak digeser ⇒ target memang slot sah
      }
      if (fu1.dueAt) {
        const target1 = T.getTime() + s.fu1OffsetMinutes * MIN;
        if (fu1.dueAt.getTime() > target1) {
          shifted1++;
          expect(localMinuteOfDay(fu1.dueAt, s.timezone), ctx).toBe(s.sendStartMinute); // ditunda ⇒ tepat S
          expect(fu1.dueAt.getTime() % MIN, ctx).toBe(0);
          expect(firstValidSlot(s, target1, fu1.dueAt.getTime(), false), ctx).toBeNull();
        } else expect(validSlot(s, new Date(target1)), ctx).toBe(true);
      }
    }
    expect(shifted2).toBeGreaterThan(20);
    expect(shifted1).toBeGreaterThan(20);
  });

  it("kemonotonan terhadap `now`: memajukan `now` hanya dapat MELEWATI langkah, tidak pernah mengubah waktu langkah yang tetap terjadwal", () => {
    for (let i = 0; i < GRID.length; i += 11) {
      const T = GRID[i]!;
      const base = planFollowUp({ triggerAt: T, now: T, settings: DEFAULTS });
      for (const later of [T.getTime() + 30 * MIN, T.getTime() + 3 * HOUR, T.getTime() + 12 * HOUR, T.getTime() + 22 * HOUR, T.getTime() + 25 * HOUR]) {
        const p = planFollowUp({ triggerAt: T, now: new Date(later), settings: DEFAULTS });
        for (let k = 0; k < 2; k++) if (p.steps[k]!.dueAt) expect(p.steps[k]!.dueAt!.getTime(), `${T.toISOString()} langkah ${k + 1}`).toBe(base.steps[k]!.dueAt!.getTime());
      }
    }
  });
});

// ───────────────────────────── CCP 6.4: zona waktu proses server berbeda ─────────────────────────────
describe("@tahap-6 CCP 6.4: hasil identik walau zona waktu proses server berbeda (T1-F19)", () => {
  const ORIGINAL_TZ = process.env.TZ;
  afterEach(() => { if (ORIGINAL_TZ === undefined) delete process.env.TZ; else process.env.TZ = ORIGINAL_TZ; });
  /** `Date#getTimezoneOffset` pada 18 Jan 2027 (menit; BERLAWANAN tanda dengan offset UTC): bukti bahwa zona proses benar-benar berganti (tes tidak hampa). */
  const PROCESS_OFFSET: Record<string, number> = { UTC: 0, "Asia/Jakarta": -420, "America/Los_Angeles": 480, "Pacific/Kiritimati": -840 };
  const digest = () => JSON.stringify(SWEEP_SETTINGS.map((s) => GRID.filter((_, i) => i % 3 === 0).map((T) => planFollowUp({ triggerAt: T, now: T, settings: s }).steps.map(show))));

  it("tabel contoh DAN sapuan menghasilkan ISO yang sama persis di bawah TZ ∈ {UTC, Asia/Jakarta, America/Los_Angeles, Pacific/Kiritimati}", () => {
    process.env.TZ = "Asia/Jakarta";
    const baseline = digest();
    for (const tz of Object.keys(PROCESS_OFFSET)) {
      process.env.TZ = tz;
      expect(new Date(2027, 0, 18, 12).getTimezoneOffset(), `TZ=${tz} berlaku`).toBe(PROCESS_OFFSET[tz]);
      expect(runTable(), `tabel TZ=${tz}`).toEqual(expectedTable());
      expect(digest() === baseline, `sapuan TZ=${tz}`).toBe(true);
    }
  });

  it("fungsi pembantu zona (localParts, localMinuteOfDay, isWithinSendHours, zonedToUtc, tzOffsetMinutes) tidak bergantung pada TZ proses", () => {
    const d = new Date("2027-01-18T14:30:00Z"); // 21.30 WIB
    for (const tz of Object.keys(PROCESS_OFFSET)) {
      process.env.TZ = tz;
      expect(localParts(d, "Asia/Jakarta"), tz).toEqual({ year: 2027, month: 1, day: 18, hour: 21, minute: 30, second: 0 });
      expect(localMinuteOfDay(d, "Asia/Jakarta"), tz).toBe(1290);
      expect(isWithinSendHours(d, DEFAULTS), tz).toBe(false); // 21.30 = batas E, tidak termasuk
      expect(isWithinSendHours(new Date(d.getTime() - 1000), DEFAULTS), tz).toBe(true);
      expect(zonedToUtc({ year: 2027, month: 1, day: 18, hour: 21, minute: 30 }, "Asia/Jakarta").toISOString(), tz).toBe(d.toISOString());
      expect(tzOffsetMinutes(d, "Asia/Jakarta"), tz).toBe(420);
    }
  });
});

// ───────────────────────────── Konversi zona ─────────────────────────────
describe("@tahap-6 konversi zona: tzOffsetMinutes, localParts, localMinuteOfDay, isWithinSendHours", () => {
  it("tzOffsetMinutes: Asia/Jakarta +420 sepanjang tahun; America/New_York −300 (Jan) / −240 (Jul); Asia/Kolkata +330; Pacific/Kiritimati +840", () => {
    expect(tzOffsetMinutes(new Date("2027-01-01T00:00:00Z"), "Asia/Jakarta")).toBe(420);
    expect(tzOffsetMinutes(new Date("2027-07-01T00:00:00Z"), "Asia/Jakarta")).toBe(420);
    expect(tzOffsetMinutes(new Date("2027-01-01T00:00:00Z"), "America/New_York")).toBe(-300);
    expect(tzOffsetMinutes(new Date("2027-07-01T00:00:00Z"), "America/New_York")).toBe(-240);
    expect(tzOffsetMinutes(new Date("2027-01-01T00:00:00Z"), "Asia/Kolkata")).toBe(330);
    expect(tzOffsetMinutes(new Date("2027-01-01T00:00:00Z"), "Pacific/Kiritimati")).toBe(840);
    expect(tzOffsetMinutes(new Date("2027-01-01T00:00:00Z"), "UTC")).toBe(0);
  });

  it("localParts: tengah malam = jam 0 (bukan 24), detik dibulatkan ke bawah, pergantian hari/bulan/tahun benar", () => {
    expect(localParts(new Date("2027-01-17T17:00:00Z"), "Asia/Jakarta")).toEqual({ year: 2027, month: 1, day: 18, hour: 0, minute: 0, second: 0 });
    expect(localParts(new Date("2027-12-31T16:59:59.999Z"), "Asia/Jakarta")).toEqual({ year: 2027, month: 12, day: 31, hour: 23, minute: 59, second: 59 });
    expect(localParts(new Date("2027-12-31T17:00:00Z"), "Asia/Jakarta")).toEqual({ year: 2028, month: 1, day: 1, hour: 0, minute: 0, second: 0 });
  });

  it("isWithinSendHours memakai batas SEBENARNYA [S, E): 08.00.00 sah, 07.59.59 tidak; 21.29.59 sah, 21.30.00 tidak; zona organisasi menentukan, bukan zona instan", () => {
    const at = (iso: string) => new Date(iso);
    expect(isWithinSendHours(at("2027-01-18T08:00:00+07:00"), DEFAULTS)).toBe(true);
    expect(isWithinSendHours(at("2027-01-18T07:59:59+07:00"), DEFAULTS)).toBe(false);
    expect(isWithinSendHours(at("2027-01-18T21:29:59+07:00"), DEFAULTS)).toBe(true);
    expect(isWithinSendHours(at("2027-01-18T21:30:00+07:00"), DEFAULTS)).toBe(false);
    expect(isWithinSendHours(at("2027-01-18T12:00:00+07:00"), { ...DEFAULTS, timezone: "UTC" })).toBe(false); // 05.00 UTC
    expect(isWithinSendHours(at("2027-01-18T12:00:00+07:00"), { ...DEFAULTS, timezone: "Asia/Jakarta" })).toBe(true);
  });

  it("isWithinSendHours: jam kirim kosong/terbalik (S ≥ E) tidak pernah sah", () => {
    const d = new Date("2027-01-18T12:00:00+07:00");
    expect(isWithinSendHours(d, { sendStartMinute: 600, sendEndMinute: 600, timezone: "Asia/Jakarta" })).toBe(false);
    expect(isWithinSendHours(d, { sendStartMinute: 1290, sendEndMinute: 480, timezone: "Asia/Jakarta" })).toBe(false);
  });
});

describe("@tahap-6 zonedToUtc: round-trip untuk zona ber-DST dan penanganan jam ambigu/hilang", () => {
  it("round-trip localParts → zonedToUtc untuk America/New_York melintasi DST mulai (14 Mar 2027) dan DST berakhir (7 Nov 2027), sampel tiap 15 menit", () => {
    const tz = "America/New_York";
    const repeatedStart = Date.parse("2027-11-07T06:00:00Z"); // kemunculan KEDUA 01.00–02.00 lokal (EST)
    let checked = 0, repeated = 0;
    for (const from of ["2027-03-12T00:00:00Z", "2027-11-05T00:00:00Z"]) {
      for (let t = Date.parse(from); t < Date.parse(from) + 4 * 24 * HOUR; t += 15 * MIN) {
        const d = new Date(t);
        const r = zonedToUtc(localParts(d, tz), tz);
        expect(localParts(r, tz), d.toISOString()).toEqual(localParts(d, tz)); // waktu dinding selalu kembali sama
        const inRepeat = t >= repeatedStart && t < repeatedStart + HOUR;
        expect(t - r.getTime(), d.toISOString()).toBe(inRepeat ? HOUR : 0); // jam ambigu ⇒ kemunculan PERTAMA; selain itu persis instan semula
        if (inRepeat) repeated++;
        checked++;
      }
    }
    expect(checked).toBe(768);
    expect(repeated).toBe(4);
  });

  it("round-trip untuk Asia/Jakarta, Asia/Kolkata (+05.30), Europe/London, Australia/Sydney, Pacific/Chatham (+12.45) pada sampel acak deterministik", () => {
    let seed = 20270118;
    const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed; };
    for (const tz of ["Asia/Jakarta", "Asia/Kolkata", "Europe/London", "Australia/Sydney", "Pacific/Chatham"]) {
      for (let i = 0; i < 120; i++) {
        const d = new Date(Date.UTC(2027, 0, 1) + (rnd() % (365 * 24 * 60)) * MIN);
        const r = zonedToUtc(localParts(d, tz), tz);
        expect(localParts(r, tz), `${tz} ${d.toISOString()}`).toEqual(localParts(d, tz));
        expect([0, HOUR].includes(d.getTime() - r.getTime()), `${tz} ${d.toISOString()}`).toBe(true); // paling jauh: kemunculan pertama pada jam ambigu
      }
    }
  });

  it("waktu dinding yang TIDAK ADA (jam dilompati saat DST mulai) digeser maju memakai offset sebelum peralihan; tepi sekitar peralihan benar", () => {
    const tz = "America/New_York";
    expect(zonedToUtc({ year: 2027, month: 3, day: 14, hour: 1, minute: 59, second: 59 }, tz).toISOString()).toBe("2027-03-14T06:59:59.000Z");
    expect(zonedToUtc({ year: 2027, month: 3, day: 14, hour: 2, minute: 30 }, tz).toISOString()).toBe("2027-03-14T07:30:00.000Z"); // 02.30 tidak ada ⇒ 03.30 EDT
    expect(zonedToUtc({ year: 2027, month: 3, day: 14, hour: 3, minute: 0 }, tz).toISOString()).toBe("2027-03-14T07:00:00.000Z");
  });

  it("waktu dinding AMBIGU (01.30 pada 7 Nov 2027) ⇒ kemunculan pertama (EDT)", () => {
    expect(zonedToUtc({ year: 2027, month: 11, day: 7, hour: 1, minute: 30 }, "America/New_York").toISOString()).toBe("2027-11-07T05:30:00.000Z");
  });

  it("normalisasi kalender: day 0 / 32 dan jam 25 seperti Date.UTC (dasar 'hari lokal berikutnya/sebelumnya')", () => {
    expect(zonedToUtc({ year: 2027, month: 2, day: 0, hour: 12 }, "Asia/Jakarta").toISOString()).toBe("2027-01-31T05:00:00.000Z");
    expect(zonedToUtc({ year: 2027, month: 1, day: 32, hour: 0 }, "Asia/Jakarta").toISOString()).toBe("2027-01-31T17:00:00.000Z"); // 1 Feb 00.00 WIB
    expect(zonedToUtc({ year: 2027, month: 12, day: 31, hour: 25 }, "UTC").toISOString()).toBe("2028-01-01T01:00:00.000Z");
    expect(zonedToUtc({ year: 2027, month: 1, day: 18 }, "Asia/Jakarta").toISOString()).toBe("2027-01-17T17:00:00.000Z"); // jam/menit/detik bawaan 0
  });
});

// ───────────────────────────── Bukti STATIS: berkas daun murni ─────────────────────────────
describe("@tahap-6 timing.ts: modul daun murni tanpa jam sistem dan tanpa fungsi bergantung zona proses", () => {
  const src = readFileSync("src/modules/follow-up/timing.ts", "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");

  it("tidak memanggil jam sistem maupun API tanggal berbasis zona proses", () => {
    expect(code).not.toMatch(/Date\.now\s*\(/);
    expect(code).not.toMatch(/new Date\(\s*\)/);
    expect(code).not.toMatch(/\.(?:getHours|getMinutes|getSeconds|getDate|getDay|getMonth|getFullYear|getTimezoneOffset|toLocale\w*String|toString|toDateString|toTimeString)\s*\(/);
    expect(code).not.toMatch(/process\.env/);
  });

  it("satu-satunya impor adalah ./constants (tanpa DB/env/modul lain ⇒ tidak ada siklus impor)", () => {
    const imports = [...code.matchAll(/^import\s[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    expect(imports).toEqual(["./constants"]);
  });

  it("zona waktu selalu diberikan secara eksplisit ke Intl.DateTimeFormat", () => {
    expect(code).toMatch(/new Intl\.DateTimeFormat\("en-US", \{ timeZone,/);
  });
});
