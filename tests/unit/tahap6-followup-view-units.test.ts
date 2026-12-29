/**
 * @tahap-6 PR B2 (ADR-0048) — pembantu tampilan follow-up MURNI (`view-format.ts`) dan pemeriksaan STATIS atas route/layanan baca (`view.ts`, route API, filter inbox, penanda izin).
 * Tanpa database dan tanpa jaringan. Status = DIRANCANG sebagai bukti simulasi/statis; hasil eksekusi dicatat di PR/laporan Tahap 6 oleh pembangun, BUKAN di berkas ini. Tidak membuktikan apa pun tentang Meta nyata.
 *
 *  1. label waktu zona organisasi ("27 Des 2026, 12.00 WIB"): tabel contoh, tengah malam, pergantian hari/tahun, zona lain (WITA, WIT, UTC±), zona tak dikenal, DAN tidak bergantung pada zona proses (`process.env.TZ`);
 *  2. alasan: setiap kode `CANCEL_REASONS`/`SKIP_REASONS` punya label; akhiran detail aman (AI Off, cakupan kill switch); id mentah dan kode di luar kosakata tidak pernah keluar; kunci prototipe tidak dianggap kosakata;
 *  3. kalimat langkah dan ringkasan jadwal untuk semua status; `gagal`/`belum_pasti` netral (tanpa teks galat);
 *  4. statis: route follow-up hanya memanggil layanan berpagar, gerbang flag lebih dulu, body `.strict()`; layanan baca memanggil `needFollowUp()` PERTAMA dan tidak menulis; filter inbox memakai skema langsung dan hanya TIPE dari modul follow-up.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CANCEL_REASONS, REASON_LABEL, SKIP_REASONS } from "@/modules/follow-up/constants";
import {
  GENERIC_REASON_LABEL, KILL_CHECK_FAILED_LABEL, STEP_FAILED_LABEL, STEP_UNCERTAIN_LABEL, formatOrgClock, formatOrgDateTime, formatOrgDateTimeOrNull, orgZoneLabel, safeReason, scheduleSummary, stepReason, stepSentence, zonedParts,
  type StepFacts,
} from "@/modules/follow-up/view-format";
import { FOLLOW_UP_INBOX_FILTERS, type FollowUpStepStatus } from "@/modules/follow-up/view-types";

const iso = (s: string) => new Date(s);

/** Menjalankan `fn` dengan `process.env.TZ` = `tz`, lalu mengembalikan nilai semula (juga bila `fn` melempar). Salinan lokal dari `withTZ` helper integrasi: berkas unit ini tidak mengimpor helper yang membawa DB. */
function withTz<T>(tz: string, fn: () => T): T {
  const prev = process.env.TZ;
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
}

describe("@tahap-6 view-format: label waktu zona organisasi", () => {
  it("tabel contoh Asia/Jakarta: format 'D Bln YYYY, HH.MM WIB' (hari tanpa nol di depan, jam dan menit dua digit, titik pemisah jam)", () => {
    const rows: [string, string][] = [
      ["2026-12-27T05:00:00Z", "27 Des 2026, 12.00 WIB"],
      ["2026-12-28T02:00:00Z", "28 Des 2026, 09.00 WIB"],
      ["2026-03-05T02:05:00Z", "5 Mar 2026, 09.05 WIB"],
      ["2026-05-01T14:30:59Z", "1 Mei 2026, 21.30 WIB"], // detik diabaikan
      ["2026-08-17T00:00:00Z", "17 Agu 2026, 07.00 WIB"],
    ];
    for (const [utc, want] of rows) expect(formatOrgDateTime(iso(utc), "Asia/Jakarta"), utc).toBe(want);
  });

  it("dua belas bulan memakai singkatan Indonesia tetap (Jan Feb Mar Apr Mei Jun Jul Agu Sep Okt Nov Des), bukan data locale runtime", () => {
    const names = Array.from({ length: 12 }, (_, m) => formatOrgDateTime(new Date(Date.UTC(2026, m, 15, 5, 0)), "Asia/Jakarta").split(" ")[1]);
    expect(names).toEqual(["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]);
  });

  it("tengah malam dan pergantian hari/bulan/tahun mengikuti ZONA organisasi, bukan UTC: 17.00 UTC = 00.00 WIB hari berikutnya; 16.59 UTC = 23.59 WIB hari itu; 31 Des 17.00 UTC = 1 Jan 00.00 WIB", () => {
    expect(formatOrgDateTime(iso("2026-12-26T17:00:00Z"), "Asia/Jakarta")).toBe("27 Des 2026, 00.00 WIB");
    expect(formatOrgDateTime(iso("2026-12-26T16:59:00Z"), "Asia/Jakarta")).toBe("26 Des 2026, 23.59 WIB");
    expect(formatOrgDateTime(iso("2026-12-31T17:00:00Z"), "Asia/Jakarta")).toBe("1 Jan 2027, 00.00 WIB");
    expect(formatOrgDateTime(iso("2026-02-28T17:00:00Z"), "Asia/Jakarta")).toBe("1 Mar 2026, 00.00 WIB"); // 2026 bukan tahun kabisat
    expect(formatOrgDateTime(iso("2028-02-28T17:00:00Z"), "Asia/Jakarta")).toBe("29 Feb 2028, 00.00 WIB"); // 2028 kabisat
  });

  it("fungsi menerima zona: WITA (+8), WIT (+9), zona asing memakai 'UTC±h[:mm]' dari selisih NYATA pada instan itu (zona ber-DST berubah menurut musim; zona setengah jam diuji), dan UTC", () => {
    const d = iso("2026-12-27T05:00:00Z");
    expect(formatOrgDateTime(d, "Asia/Makassar")).toBe("27 Des 2026, 13.00 WITA");
    expect(formatOrgDateTime(d, "Asia/Jayapura")).toBe("27 Des 2026, 14.00 WIT");
    expect(formatOrgDateTime(d, "Asia/Pontianak")).toBe("27 Des 2026, 12.00 WIB");
    expect(formatOrgDateTime(d, "Asia/Kolkata")).toBe("27 Des 2026, 10.30 UTC+5:30");
    expect(formatOrgDateTime(d, "UTC")).toBe("27 Des 2026, 05.00 UTC");
    expect(formatOrgDateTime(d, "America/New_York")).toBe("27 Des 2026, 00.00 UTC-5"); // musim dingin
    expect(formatOrgDateTime(iso("2026-07-01T12:00:00Z"), "America/New_York")).toBe("1 Jul 2026, 08.00 UTC-4"); // musim panas: selisih BERBEDA pada zona yang sama
    expect(orgZoneLabel("Asia/Jakarta")).toBe("WIB");
    expect(orgZoneLabel("Asia/Makassar")).toBe("WITA");
  });

  it("zona tidak dikenal TIDAK melempar: jatuh ke UTC dan dilabeli 'UTC' (jujur, bukan WIB); tanggal tak sah ⇒ '-' / null; kolom opsional null ⇒ null", () => {
    expect(formatOrgDateTime(iso("2026-12-27T05:00:00Z"), "Bukan/ZonaWaktu")).toBe("27 Des 2026, 05.00 UTC");
    expect(zonedParts(iso("2026-12-27T05:00:00Z"), "Bukan/ZonaWaktu")?.zone).toBe("UTC");
    expect(formatOrgDateTime(new Date(Number.NaN), "Asia/Jakarta")).toBe("-");
    expect(zonedParts(new Date(Number.NaN), "Asia/Jakarta")).toBeNull();
    expect(formatOrgDateTimeOrNull(null, "Asia/Jakarta")).toBeNull();
    expect(formatOrgDateTimeOrNull(undefined, "Asia/Jakarta")).toBeNull();
    expect(formatOrgDateTimeOrNull(new Date(Number.NaN), "Asia/Jakarta")).toBeNull();
    expect(formatOrgDateTimeOrNull(iso("2026-12-27T05:00:00Z"), "Asia/Jakarta")).toBe("27 Des 2026, 12.00 WIB");
  });

  it("hasil TIDAK bergantung pada zona proses: TZ proses UTC, Los_Angeles, Tokyo, Kiritimati (+14), dan Jakarta memberi label yang persis sama (zona dikirim eksplisit ke Intl)", () => {
    const want = ["27 Des 2026, 12.00 WIB", "28 Des 2026, 00.00 WIB", "1 Jan 2027, 00.00 WIB"];
    const inputs = ["2026-12-27T05:00:00Z", "2026-12-27T17:00:00Z", "2026-12-31T17:00:00Z"].map(iso);
    for (const tz of ["UTC", "America/Los_Angeles", "Asia/Tokyo", "Pacific/Kiritimati", "Asia/Jakarta"]) {
      expect(withTz(tz, () => inputs.map((d) => formatOrgDateTime(d, "Asia/Jakarta"))), `TZ proses ${tz}`).toEqual(want);
      expect(withTz(tz, () => formatOrgClock(inputs[0]!, "Asia/Jakarta")), `jam saja, TZ proses ${tz}`).toBe("12.00 WIB");
    }
  });

  it("formatOrgClock: jam saja bila hari lokalnya sama dengan `relativeTo`; ditambah 'D Bln' bila berbeda (FU-2 esok hari tidak ambigu); relatif dihitung pada hari LOKAL zona, bukan hari UTC", () => {
    const T = iso("2026-12-27T03:00:00Z"); // 10.00 WIB
    expect(formatOrgClock(iso("2026-12-27T05:00:00Z"), "Asia/Jakarta", T)).toBe("12.00 WIB");
    expect(formatOrgClock(iso("2026-12-28T02:00:00Z"), "Asia/Jakarta", T)).toBe("28 Des 09.00 WIB");
    expect(formatOrgClock(iso("2026-12-27T05:00:00Z"), "Asia/Jakarta")).toBe("12.00 WIB");
    // 20.00 UTC (hari UTC sama dengan T) = 03.00 WIB hari BERIKUTNYA (hari lokal berbeda)
    expect(formatOrgClock(iso("2026-12-27T20:00:00Z"), "Asia/Jakarta", T)).toBe("28 Des 03.00 WIB");
    expect(formatOrgClock(new Date(Number.NaN), "Asia/Jakarta")).toBe("-");
  });
});

describe("@tahap-6 view-format: label alasan (data minimum)", () => {
  it("SETIAP kode CANCEL_REASONS dan SKIP_REASONS punya label Indonesia dari REASON_LABEL (bukan label umum), dan kodenya dikembalikan apa adanya", () => {
    for (const r of [...CANCEL_REASONS, ...SKIP_REASONS]) {
      const out = safeReason(r);
      expect(out, r).toEqual({ code: r, label: REASON_LABEL[r] });
      expect(out.label, r).not.toBe(GENERIC_REASON_LABEL);
      expect(stepReason("batal", r), `batal ${r}`).toEqual({ reason: r, reasonLabel: REASON_LABEL[r] });
      expect(stepReason("dilewati", r), `dilewati ${r}`).toEqual({ reason: r, reasonLabel: REASON_LABEL[r] });
    }
  });

  it("alasan yang diminta contoh: pelanggan_membalas, ai_off:eskalasi, kill_switch:global, opt_out, jeda_chat, jarak_kurang_dari_3_jam", () => {
    expect(safeReason("pelanggan_membalas").label).toBe("Pelanggan membalas");
    expect(safeReason("ai_off:eskalasi")).toEqual({ code: "ai_off:eskalasi", label: "AI dimatikan (eskalasi)" });
    expect(safeReason("kill_switch:global")).toEqual({ code: "kill_switch:global", label: "Kill switch menyala (global)" });
    expect(safeReason("opt_out").label).toBe("Opt-out follow-up (pelanggan atau admin)"); // S-2: opt_out juga dihasilkan opt-out MANUAL admin ⇒ label tidak menyebut satu pelaku
    expect(safeReason("jeda_chat").label).toBe("Follow-up dijeda untuk chat ini");
    expect(safeReason("jarak_kurang_dari_3_jam").label).toBe("Jarak ke FU-2 kurang dari 3 jam");
  });

  it("detail AI Off yang aman dipetakan ke teks Indonesia; detail tak dikenal dibuang (tanpa kata mentah); detail kosong sama dengan tanpa detail", () => {
    const cases: [string, string][] = [
      ["ai_off:eskalasi", "AI dimatikan (eskalasi)"], ["ai_off:admin_mengambil_alih", "AI dimatikan (admin mengambil alih)"], ["ai_off:admin_membalas", "AI dimatikan (admin membalas)"],
      ["ai_off:balasan_dari_hp", "AI dimatikan (balasan dari HP)"], ["ai_off:kill_switch", "AI dimatikan (kill switch)"], ["ai_off:manual", "AI dimatikan (dimatikan manual)"],
    ];
    for (const [raw, label] of cases) expect(safeReason(raw).label, raw).toBe(label);
    expect(safeReason("ai_off:tidak_diketahui")).toEqual({ code: "ai_off", label: "AI dimatikan" });
    expect(safeReason("ai_off:SENTINEL-DETAIL-LIAR")).toEqual({ code: "ai_off", label: "AI dimatikan" });
    expect(safeReason("ai_off:")).toEqual({ code: "ai_off", label: "AI dimatikan" });
    expect(safeReason("ai_berubah").label).toBe("Status AI berubah");
  });

  it("cakupan kill switch → global/channel/fitur follow-up/chat ini; id channel dan chat pada detail TIDAK pernah keluar; `pemeriksaan_gagal` (jalur fail-closed) berlabel sendiri TANPA kata 'menyala' (S-1)", () => {
    const ID = "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
    const cases: [string, string, string][] = [
      ["kill_switch:global", "kill_switch:global", "Kill switch menyala (global)"],
      [`kill_switch:channel:${ID}`, "kill_switch:channel", "Kill switch menyala (channel)"],
      [`kill_switch:chat:${ID}`, "kill_switch:chat", "Kill switch menyala (chat ini)"],
      ["kill_switch:feature:follow_up", "kill_switch:fitur", "Kill switch menyala (fitur follow-up)"],
    ];
    for (const [raw, code, label] of cases) {
      const out = safeReason(raw);
      expect(out, raw).toEqual({ code, label });
      expect(JSON.stringify(out), raw).not.toContain(ID);
    }
    // S-1: `pemeriksaan_gagal` = jalur fail-closed (galat BACA tabel kill switch), BUKAN kill switch yang menyala ⇒ label sendiri tanpa kata "menyala"
    const failed = safeReason("kill_switch:pemeriksaan_gagal");
    expect(failed).toEqual({ code: "kill_switch:pemeriksaan_gagal", label: "Pemeriksaan kill switch gagal (dihentikan demi keamanan)" });
    expect(failed.label).toBe(KILL_CHECK_FAILED_LABEL);
    expect(failed.label).not.toMatch(/menyala/i);
    expect(stepReason("batal", "kill_switch:pemeriksaan_gagal")).toEqual({ reason: "kill_switch:pemeriksaan_gagal", reasonLabel: KILL_CHECK_FAILED_LABEL });
    expect(safeReason("kill_switch:cakupan-asing")).toEqual({ code: "kill_switch", label: "Kill switch menyala" }); // cakupan tak dikenal: tanpa detail
    expect(safeReason("kill_switch")).toEqual({ code: "kill_switch", label: "Kill switch menyala" });
  });

  it("kode di luar kosakata ⇒ 'lain' (tanpa mengutip isinya); kunci prototipe (constructor, __proto__, toString, hasOwnProperty) BUKAN kosakata; null/kosong/spasi ⇒ null", () => {
    for (const raw of ["galat:ECONNRESET SENTINEL-GALAT", "tidak_ada", "constructor", "__proto__", "toString", "hasOwnProperty", "valueOf:x"]) {
      expect(safeReason(raw), raw).toEqual({ code: "lain", label: GENERIC_REASON_LABEL });
      expect(JSON.stringify(safeReason(raw)), raw).not.toContain("SENTINEL");
    }
    for (const raw of [null, undefined, "", "   "]) expect(safeReason(raw as string | null | undefined), String(raw)).toEqual({ code: null, label: null });
  });

  it("stepReason: gagal/belum_pasti DIGANTI kode dan label netral berapa pun isi kolom alasan (teks galat kirim tidak pernah keluar); status lain tanpa alasan; dilewati/batal tanpa alasan tetap berlabel umum", () => {
    const leaks = ["galat:SENTINEL-GALAT-MENTAH", "jendela_layanan", "galat_sesudah_pencatatan:XYZ", "Meta menolak: 131026", null];
    for (const raw of leaks) {
      expect(stepReason("gagal", raw), `gagal ${raw}`).toEqual({ reason: "gagal", reasonLabel: STEP_FAILED_LABEL });
      expect(stepReason("belum_pasti", raw), `belum_pasti ${raw}`).toEqual({ reason: "belum_pasti", reasonLabel: STEP_UNCERTAIN_LABEL });
    }
    expect(STEP_FAILED_LABEL).toBe("Gagal terkirim");
    expect(STEP_UNCERTAIN_LABEL).toBe("Hasil tidak pasti (jangan dikirim ulang; periksa di Meta)");
    for (const st of ["terjadwal", "diproses", "dikirim", "selesai"] as FollowUpStepStatus[]) expect(stepReason(st, "pelanggan_membalas"), st).toEqual({ reason: null, reasonLabel: null });
    expect(stepReason("dilewati", null)).toEqual({ reason: "lain", reasonLabel: GENERIC_REASON_LABEL });
    expect(stepReason("batal", "galat:SENTINEL")).toEqual({ reason: "lain", reasonLabel: GENERIC_REASON_LABEL });
  });
});

describe("@tahap-6 view-format: kalimat langkah dan ringkasan jadwal", () => {
  const due = "27 Des 2026, 12.00 WIB";
  it("stepSentence untuk SEMUA delapan status (kalimat Indonesia siap tampil; selesai/dikirim tidak mengklaim lebih dari bukti)", () => {
    expect(stepSentence(1, "terjadwal", null, due, null)).toBe("FU-1 terjadwal 27 Des 2026, 12.00 WIB");
    expect(stepSentence(2, "diproses", null, due, null)).toBe("FU-2 sedang diproses (jatuh tempo 27 Des 2026, 12.00 WIB)");
    expect(stepSentence(1, "dikirim", null, due, "27 Des 2026, 12.01 WIB")).toBe("FU-1 dalam pengiriman sejak 27 Des 2026, 12.01 WIB; menunggu konfirmasi status pesan");
    expect(stepSentence(1, "selesai", null, due, "27 Des 2026, 12.01 WIB")).toBe("FU-1 selesai: pesan diterima penyedia 27 Des 2026, 12.01 WIB");
    expect(stepSentence(1, "dilewati", "Jarak ke FU-2 kurang dari 3 jam", null, null)).toBe("FU-1 dilewati: Jarak ke FU-2 kurang dari 3 jam");
    expect(stepSentence(1, "batal", "Pelanggan membalas", due, null)).toBe("FU-1 dibatalkan: Pelanggan membalas");
    expect(stepSentence(1, "gagal", STEP_FAILED_LABEL, null, null)).toBe("FU-1 gagal terkirim");
    expect(stepSentence(2, "belum_pasti", STEP_UNCERTAIN_LABEL, null, null)).toBe("FU-2 hasil tidak pasti (jangan dikirim ulang; periksa di Meta)");
    // tanpa waktu: tetap kalimat utuh
    expect(stepSentence(1, "terjadwal", null, null, null)).toBe("FU-1 terjadwal");
    expect(stepSentence(1, "dilewati", null, null, null)).toBe(`FU-1 dilewati: ${GENERIC_REASON_LABEL}`);
  });

  const T = iso("2026-12-27T03:00:00Z"); // 10.00 WIB
  const step = (s: Partial<StepFacts> & Pick<StepFacts, "step" | "status">): StepFacts => ({ reason: null, dueAt: null, sentAt: null, ...s });
  it("scheduleSummary: aktif → 'Aktif: FU-1 12.00 WIB, FU-2 28 Des 09.00 WIB' (urut langkah; tanggal hanya bila hari lokalnya berbeda dari pemicu); selesai; batal; tanpa langkah", () => {
    const aktif = scheduleSummary({
      status: "aktif", cancelReasonLabel: null, triggerAt: T, timeZone: "Asia/Jakarta",
      steps: [step({ step: 2, status: "terjadwal", dueAt: iso("2026-12-28T02:00:00Z") }), step({ step: 1, status: "terjadwal", dueAt: iso("2026-12-27T05:00:00Z") })], // urutan masukan dibalik
    });
    expect(aktif).toBe("Aktif: FU-1 12.00 WIB, FU-2 28 Des 09.00 WIB");
    expect(scheduleSummary({
      status: "aktif", cancelReasonLabel: null, triggerAt: T, timeZone: "Asia/Jakarta",
      steps: [step({ step: 1, status: "dilewati", reason: "jarak_kurang_dari_3_jam" }), step({ step: 2, status: "terjadwal", dueAt: iso("2026-12-28T02:00:00Z") })],
    })).toBe("Aktif: FU-1 dilewati, FU-2 28 Des 09.00 WIB");
    expect(scheduleSummary({
      status: "selesai", cancelReasonLabel: null, triggerAt: T, timeZone: "Asia/Jakarta",
      steps: [step({ step: 1, status: "selesai", dueAt: iso("2026-12-27T05:00:00Z"), sentAt: iso("2026-12-27T05:01:00Z") }), step({ step: 2, status: "dilewati", reason: "terlambat" })],
    })).toBe("Selesai: FU-1 selesai 12.01 WIB, FU-2 dilewati");
    expect(scheduleSummary({ status: "batal", cancelReasonLabel: "Pelanggan membalas", triggerAt: T, timeZone: "Asia/Jakarta", steps: [] })).toBe("Dibatalkan karena: Pelanggan membalas");
    expect(scheduleSummary({ status: "batal", cancelReasonLabel: null, triggerAt: T, timeZone: "Asia/Jakarta", steps: [] })).toBe("Dibatalkan karena: alasan tidak tercatat");
    expect(scheduleSummary({ status: "aktif", cancelReasonLabel: null, triggerAt: T, timeZone: "Asia/Jakarta", steps: [] })).toBe("Aktif");
  });

  it("ringkasan memakai zona organisasi (WITA +1 jam) dan status gagal/dikirim/belum_pasti tanpa teks galat", () => {
    const s = scheduleSummary({
      status: "aktif", cancelReasonLabel: null, triggerAt: T, timeZone: "Asia/Makassar",
      steps: [step({ step: 1, status: "gagal", reason: "galat:SENTINEL-GALAT" }), step({ step: 2, status: "belum_pasti", reason: "jendela_layanan" })],
    });
    expect(s).toBe("Aktif: FU-1 gagal, FU-2 tidak pasti");
    expect(s).not.toContain("SENTINEL");
    expect(scheduleSummary({
      status: "aktif", cancelReasonLabel: null, triggerAt: T, timeZone: "Asia/Makassar",
      steps: [step({ step: 1, status: "terjadwal", dueAt: iso("2026-12-27T05:00:00Z") }), step({ step: 2, status: "dikirim", sentAt: iso("2026-12-27T06:00:00Z") })],
    })).toBe("Aktif: FU-1 13.00 WITA, FU-2 dalam pengiriman 14.00 WITA");
  });
});

// ═════════════════════════════ Pemeriksaan STATIS ═════════════════════════════
const root = path.resolve(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
/** Kode tanpa komentar blok dan komentar baris (cukup untuk berkas route/layanan ini; tidak ada `//` di dalam string pada berkas yang diperiksa). */
const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "$1")).join("\n");
const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(path.join(root, dir))) {
    const rel = `${dir}/${e}`;
    if (statSync(path.join(root, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
};

const ROUTES: Record<string, string[]> = {
  "src/app/api/v1/conversations/[id]/follow-up/route.ts": ["GET"],
  "src/app/api/v1/conversations/[id]/follow-up/pause/route.ts": ["PUT"],
  "src/app/api/v1/conversations/[id]/follow-up/opt-out/route.ts": ["PUT"],
  "src/app/api/v1/follow-up/settings/route.ts": ["GET", "PATCH"],
  "src/app/api/v1/follow-up/teams/route.ts": ["GET"],
  "src/app/api/v1/follow-up/teams/[id]/texts/route.ts": ["GET", "POST"],
  "src/app/api/v1/follow-up/teams/[id]/enabled/route.ts": ["PUT"],
};
/** Layanan berpagar (flag → izin → pekerjaan): satu-satunya fungsi follow-up yang boleh dipanggil route. */
const GATED = ["getConversationFollowUp", "setFollowUpPaused", "setFollowUpOptOut", "getFollowUpSettingsView", "updateFollowUpSettings", "listFollowUpTeams", "listFollowUpTextVersions", "saveFollowUpText", "setTeamFollowUpEnabled"];
/** Fungsi B1 TANPA gerbang flag/izin (dipakai worker/penjadwal): tidak boleh dipanggil atau diimpor route. */
const UNGATED = ["getFollowUpSettings", "getActiveTexts", "getTeamFollowUpState", "isTeamFollowUpReady", "getChatControls", "recordCustomerOptOut", "scheduleFollowUpAfterAiReply", "runDueFollowUps", "cancelFollowUps", "validateSettingsPatch"];

describe("@tahap-6 B2 statis: route API follow-up hanya memanggil layanan berpagar; gerbang flag lebih dulu; body .strict()", () => {
  it("tepat tujuh berkas route di tiga jalur sah (tidak ada route follow-up tersembunyi di tempat lain), dengan metode HTTP yang dirancang", () => {
    const found = walk("src/app/api").filter((f) => /follow-up/.test(f) && f.endsWith("route.ts")).sort();
    expect(found).toEqual(Object.keys(ROUTES).sort());
    for (const [f, methods] of Object.entries(ROUTES)) {
      const exported = [...code(f).matchAll(/export const (GET|POST|PUT|PATCH|DELETE) = apiFull\(/g)].map((m) => m[1]);
      expect(exported.sort(), f).toEqual([...methods].sort()); // semua dibungkus apiFull (sesi penuh, CSRF, Origin)
    }
  });

  it("setiap route mengimpor dari barrel `@/modules/follow-up` saja dan memanggil sedikitnya satu layanan berpagar; tidak memanggil/mengimpor satu pun fungsi B1 tanpa gerbang", () => {
    for (const f of Object.keys(ROUTES)) {
      const c = code(f);
      const mods = [...c.matchAll(/from "(@\/modules\/[^"]+)"/g)].map((m) => m[1]);
      expect(mods.filter((m) => m !== "@/modules/follow-up"), `${f}: impor modul selain barrel follow-up`).toEqual([]);
      expect(mods, `${f}: mengimpor barrel follow-up`).toContain("@/modules/follow-up");
      expect(GATED.some((g) => new RegExp(`\\b${g}\\(`).test(c)), `${f}: memanggil layanan berpagar`).toBe(true);
      for (const u of UNGATED) expect(c, `${f}: ${u} tanpa gerbang`).not.toMatch(new RegExp(`\\b${u}\\b`));
      expect(c, `${f}: tanpa akses DB langsung`).not.toMatch(/@\/db\/|getDb\(|drizzle-orm/);
      expect(c, `${f}: tanpa logika izin di route`).not.toMatch(/perms\.|forbidden\(/);
    }
  });

  it("gerbang flag `needFollowUp()` dipanggil SEBELUM `readJson`/`idParam` di SETIAP handler yang memvalidasi masukan (flag mati ⇒ 404 mendahului 400); body memakai `.strict()`", () => {
    let validating = 0;
    for (const f of Object.keys(ROUTES)) {
      const c = code(f);
      // pecah per handler: "export const GET = apiFull(" … sampai handler berikutnya
      const handlers = c.split(/export const (?:GET|POST|PUT|PATCH|DELETE) = apiFull\(/).slice(1);
      expect(handlers.length, `${f}: jumlah handler`).toBe(ROUTES[f]!.length);
      for (const h of handlers) {
        const idx = ["readJson(", "idParam("].map((k) => h.indexOf(k)).filter((i) => i >= 0);
        if (idx.length === 0) continue; // handler tanpa masukan untuk divalidasi (mis. GET daftar): gerbang ada di layanan
        validating++;
        const gate = h.indexOf("needFollowUp()");
        expect(gate, `${f}: handler yang memvalidasi masukan memanggil needFollowUp()`).toBeGreaterThanOrEqual(0);
        expect(gate, `${f}: gerbang flag lebih dulu daripada validasi`).toBeLessThan(Math.min(...idx));
      }
      if (c.includes("readJson(")) expect(c, `${f}: skema body .strict()`).toMatch(/\.strict\(\)/);
    }
    expect(validating, "ada handler yang diperiksa (bukan asersi hampa)").toBeGreaterThanOrEqual(6);
  });
});

describe("@tahap-6 B2 statis: layanan baca (`view.ts`) berpagar, hanya membaca, dan modul inbox/registri sesuai rancangan", () => {
  const view = code("src/modules/follow-up/view.ts");
  it("setiap fungsi ekspor async di view.ts memanggil `await needFollowUp();` sebagai pernyataan PERTAMA (flag mati ⇒ 404 sebelum izin, validasi, dan pencarian data)", () => {
    const fns = [...view.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n\s*(await needFollowUp\(\);)?/g)];
    expect(fns.map((m) => m[1]).sort()).toEqual(["getConversationFollowUp", "getFollowUpSettingsView", "listFollowUpTeams", "listFollowUpTextVersions"]);
    for (const m of fns) expect(m[2], `${m[1]}: pernyataan pertama`).toBe("await needFollowUp();");
    // izin global fungsi pengelola diperiksa SESUDAH gerbang flag
    for (const n of ["getFollowUpSettingsView", "listFollowUpTeams", "listFollowUpTextVersions"]) {
      const i = view.indexOf(`export async function ${n}(`);
      const body = view.slice(i, view.indexOf("\n}\n", i));
      expect(body.indexOf("needFollowUp()"), n).toBeLessThan(body.indexOf("needManage(ctx)"));
    }
  });

  it("view.ts hanya MEMBACA: tanpa insert/update/delete, tanpa audit, tanpa SQL mentah; satu-satunya transaksi = snapshot BACA `repeatable read` hanya-baca (S-3); tanpa impor barrel conversations-messages (hanya `/access`), dan satu-satunya jalur akses percakapan adalah `getConversationForAction`", () => {
    expect(view).not.toMatch(/\.(insert|update|delete)\(|writeAudit|auditFor|\.execute\(/);
    expect((view.match(/\.transaction\(/g) ?? []).length, "tepat satu transaksi (snapshot baca)").toBe(1);
    const specs = [...view.matchAll(/from "(@\/modules\/[^"]+)"/g)].map((m) => m[1]);
    expect(specs.filter((s) => s!.startsWith("@/modules/conversations-messages"))).toEqual(["@/modules/conversations-messages/access"]);
    expect(view).toMatch(/getConversationForAction\(ctx, conversationId, "view"/);
    expect(view).toMatch(/canAccessConversation\(ctx, conv\.id, "followup"/);
    expect(view).toMatch(/ctx\.perms\.can\("followup\.manage"\)/);
  });

  it("S-3: jadwal aktif, jadwal sebelumnya, dan langkahnya dibaca dalam SATU transaksi `repeatable read` hanya-baca (satu snapshot); tidak ada pembacaan jadwal/langkah di luar transaksi itu", () => {
    const start = view.indexOf("export async function getConversationFollowUp(");
    const end = view.indexOf("\n}\n", start);
    expect(start).toBeGreaterThanOrEqual(0);
    const body = view.slice(start, end);
    const tx = body.indexOf(".transaction(async (tx) =>");
    expect(tx, "fungsi membuka transaksi").toBeGreaterThan(0);
    // akhir transaksi = opsi isolasi (argumen kedua `transaction`), yang menutup callback
    const opts = body.indexOf('{ isolationLevel: "repeatable read", accessMode: "read only" }', tx);
    expect(opts, 'opsi `{ isolationLevel: "repeatable read", accessMode: "read only" }` pada transaksi itu').toBeGreaterThan(tx);
    const inside = body.slice(tx, opts);
    const outside = body.slice(0, tx) + body.slice(opts);
    for (const t of ["followUpSchedules", "followUpSteps"]) {
      expect((inside.match(new RegExp(`\\.from\\(${t}\\)`, "g")) ?? []).length, `${t} dibaca di dalam transaksi`).toBeGreaterThanOrEqual(1);
      expect(outside, `${t} TIDAK dibaca di luar transaksi`).not.toMatch(new RegExp(`\\.from\\(${t}\\)`));
    }
    // tiga pembacaan terpisah (aktif, bukan-aktif, langkah) semuanya lewat `tx`, tidak ada yang lewat `db`
    expect(inside).not.toMatch(/\bdb\.select\(/);
    expect((inside.match(/\btx\.select\(/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(inside).toMatch(/getChatControls\(tx, /); // kendali ikut snapshot yang sama
    expect(inside).toMatch(/getTeamFollowUpState\(tx, /); // dan kesiapan tim
  });

  it("filter inbox: `ListFilters.followUp` bertipe `FollowUpInboxFilter` (impor TIPE saja dari view-types); EXISTS memakai tabel skema `follow_up_schedules`/`follow_up_chat_controls` di dalam `filterSql` (kueri yang sama dengan fragmen akses); flag mati ⇒ requireFeature sebelum kueri", () => {
    const list = read("src/modules/inbox/list.ts");
    expect(list).toMatch(/import type \{ FollowUpInboxFilter \} from "@\/modules\/follow-up\/view-types"/);
    expect(list).not.toMatch(/from "@\/modules\/follow-up"/); // bukan barrel
    expect(list).toMatch(/followUp\?: FollowUpInboxFilter/);
    const filterSql = list.slice(list.indexOf("function filterSql("), list.indexOf("const SELECT_ROWS"));
    expect(filterSql).toMatch(/f\.followUp === "terjadwal"[\s\S]*followUpSchedules\.status\} = 'aktif'/);
    expect(filterSql).toMatch(/f\.followUp === "optout"[\s\S]*followUpChatControls\.optedOutAt\} IS NOT NULL/);
    const listFn = list.slice(list.indexOf("export async function listConversations("), list.indexOf("export async function inboxNav("));
    expect(listFn.indexOf('if (f.followUp) await requireFeature("follow_up")')).toBeGreaterThan(0);
    expect(listFn.indexOf('requireFeature("follow_up")')).toBeLessThan(listFn.indexOf("conversationAccessSql(ctx"));
    expect(listFn).toMatch(/SELECT count\(\*\)::int AS n FROM conversations WHERE \$\{base\}/); // jumlah memakai `where` yang sama dengan daftar
    const route = read("src/app/api/v1/inbox/conversations/route.ts");
    expect(route).toContain("z.enum(FOLLOW_UP_INBOX_FILTERS)");
    expect([...FOLLOW_UP_INBOX_FILTERS]).toEqual(["terjadwal", "optout"]);
  });

  it("detail percakapan membawa `followUpEnabled` (flag) dan `can.followup` (akses `followup`); navigasi inbox membawa `followUpEnabled`", () => {
    const list = read("src/modules/inbox/list.ts");
    expect(list).toMatch(/followup: await canAccessConversation\(ctx, id, "followup"\)/);
    expect(list).toMatch(/followUpEnabled: await isFeatureEnabled\("follow_up"\)/g);
    expect((list.match(/followUpEnabled: await isFeatureEnabled\("follow_up"\)/g) ?? []).length).toBe(2); // detail + navigasi
  });

  it("registri izin: followup.manage dan followup.control bertanda `feature: FLAG_FOLLOW_UP` (= follow_up); izin template bertanda `feature: FLAG_TEMPLATE_WHATSAPP` (= template_whatsapp, flag TERPISAH) sejak PR C (S-6)", () => {
    const reg = read("src/modules/roles-permissions/registry.ts");
    expect(reg).toMatch(/const FLAG_FOLLOW_UP = "follow_up" as const satisfies FeatureKey/);
    expect(reg).toMatch(/key: "followup\.manage"[^\n]*feature: FLAG_FOLLOW_UP/);
    expect(reg).toMatch(/key: "followup\.control"[^\n]*feature: FLAG_FOLLOW_UP/);
    // Asersi lama: izin template TIDAK bertanda (PR B2). Diubah di PR C (S-6) karena perilakunya memang berubah: ketiga izin template kini bertanda flag template_whatsapp-nya sendiri, BUKAN flag follow-up.
    expect(reg).toMatch(/const FLAG_TEMPLATE_WHATSAPP = "template_whatsapp" as const satisfies FeatureKey/);
    for (const k of ["template.view", "template.sync", "template.send"]) {
      const line = reg.match(new RegExp(`key: "${k.replace(".", "\\.")}"[^\\n]*`))?.[0] ?? "";
      expect(line, k).toContain("feature: FLAG_TEMPLATE_WHATSAPP");
      expect(line, `${k}: tidak memakai flag follow-up`).not.toContain("FLAG_FOLLOW_UP");
    }
  });
});
