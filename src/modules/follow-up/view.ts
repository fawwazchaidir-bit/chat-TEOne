/**
 * Layanan BACA tampilan follow-up (Tahap 6 PR B2; ADR-0048): status per percakapan, pengaturan beserta batas dan nilai tetap, daftar tim beserta teks aktif, dan riwayat versi teks.
 * Bentuk respons = `view-types.ts` (kontrak yang dibaca UI). Label Indonesia, label waktu zona organisasi, dan alasan dihitung di server (`view-format.ts`); UI tidak menghitung ulang.
 *
 * Gerbang SETIAP fungsi di sini (pola B1): flag `follow_up` mati ⇒ 404 FEATURE_DISABLED SEBELUM izin, validasi masukan, dan pencarian data (`needFollowUp`); lalu izin; lalu pekerjaan.
 * Fungsi B1 tanpa gerbang (`getFollowUpSettings`, `getActiveTexts`, `getTeamFollowUpState`, `getChatControls`) dipakai worker dan HANYA dipanggil dari sini SESUDAH gerbang; route tidak memanggilnya langsung.
 *
 * Akses: status percakapan = akses LIHAT percakapan (`getConversationForAction(..., "view")`; di luar akses ⇒ 404, kontrak inti #1) dan `can.control` = akses `"followup"` (cermin keputusan server
 * untuk percakapan itu; aksinya sendiri tetap diperiksa lagi oleh `setFollowUpPaused`/`setFollowUpOptOut`). Pengaturan/tim/teks = `followup.manage` GLOBAL (cakupan semua channel).
 *
 * Data minimum: tidak ada isi pesan pelanggan, nomor, id mentah dari alasan, maupun teks galat kirim (lihat `view-format.ts`). Hanya MEMBACA: tidak menulis baris, tidak menulis audit baca.
 * Status satu percakapan dibaca dalam SATU transaksi hanya-baca `repeatable read` (S-3): jadwal dan langkahnya berasal dari snapshot yang sama, bukan beberapa SELECT yang berdiri sendiri.
 */
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { followUpSchedules, followUpSteps, followUpTextVersions, teams, users } from "@/db/schema";
import { getDb } from "@/db/client";
import { badRequest, forbidden } from "@/lib/errors";
import { canAccessConversation, getConversationForAction } from "@/modules/conversations-messages/access";
import { readEngagedKillLevels } from "@/modules/kill-switch";
import type { Ctx } from "@/modules/shared/context";
import { DEFAULT_SETTINGS, FU_KILL_FEATURE, LATE_TOLERANCE_MIN, SEND_END_MARGIN_MIN } from "./constants";
import { getChatControls } from "./controls";
import { SETTINGS_LIMITS, getFollowUpSettings, needFollowUp, settingsVersion } from "./settings";
import { getTeamFollowUpState } from "./texts";
import { formatOrgDateTime, formatOrgDateTimeOrNull, killStatusView, safeReason, scheduleSummary, stepReason, stepSentence } from "./view-format";
import type {
  ConversationFollowUpView, FollowUpControlsView, FollowUpScheduleStatus, FollowUpScheduleView, FollowUpSettingsView, FollowUpStepStatus, FollowUpStepView, FollowUpTeamView, FollowUpTextVersionView, FollowUpTextView,
} from "./view-types";

/** Paling banyak jadwal sebelumnya yang ditampilkan di `history` (tidak termasuk `current`). */
export const FOLLOW_UP_HISTORY_MAX = 5;
/** Paling banyak versi teks yang dikembalikan per (tim, langkah), terbaru dulu. */
export const FOLLOW_UP_TEXT_VERSIONS_MAX = 20;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/** Izin kelola follow-up (GLOBAL): sesudah gerbang flag. */
function needManage(ctx: Ctx): void {
  if (!ctx.perms.can("followup.manage")) throw forbidden();
}

type ScheduleRow = typeof followUpSchedules.$inferSelect;
type StepRow = typeof followUpSteps.$inferSelect;

function toStepView(row: StepRow, tz: string): FollowUpStepView {
  const step = (row.step === 2 ? 2 : 1) as 1 | 2;
  const status = row.status as FollowUpStepStatus;
  const r = stepReason(status, row.reason);
  const dueAtLabel = formatOrgDateTimeOrNull(row.dueAt, tz);
  const sentAtLabel = formatOrgDateTimeOrNull(row.sentAt, tz);
  return {
    step, status, dueAt: iso(row.dueAt), dueAtLabel, sentAt: iso(row.sentAt), sentAtLabel,
    reason: r.reason, reasonLabel: r.reasonLabel,
    label: stepSentence(step, status, r.reasonLabel, dueAtLabel, sentAtLabel),
  };
}

function toScheduleView(row: ScheduleRow, stepRows: readonly StepRow[], tz: string): FollowUpScheduleView {
  const status = row.status as FollowUpScheduleStatus;
  const cancel = safeReason(row.cancelReason);
  const steps = [...stepRows].sort((a, b) => a.step - b.step).map((s) => toStepView(s, tz));
  return {
    id: row.id, status,
    createdAt: row.createdAt.toISOString(), createdAtLabel: formatOrgDateTime(row.createdAt, tz),
    triggerAt: row.triggerAt.toISOString(), triggerAtLabel: formatOrgDateTime(row.triggerAt, tz),
    cancelReason: cancel.code, cancelReasonLabel: cancel.label,
    canceledAt: iso(row.canceledAt), canceledAtLabel: formatOrgDateTimeOrNull(row.canceledAt, tz),
    summary: scheduleSummary({
      status, cancelReasonLabel: cancel.label, triggerAt: row.triggerAt, timeZone: tz,
      steps: [...stepRows].map((s) => ({ step: (s.step === 2 ? 2 : 1) as 1 | 2, status: s.status as FollowUpStepStatus, reason: s.reason, dueAt: s.dueAt, sentAt: s.sentAt })),
    }),
    steps,
  };
}

/**
 * Status follow-up SATU percakapan: kendali (jeda/opt-out), tim pemegang dan kesiapannya, jadwal saat ini (aktif; bila tidak ada, yang terakhir) dan paling banyak 5 jadwal sebelumnya.
 * Urutan jadwal: waktu pesan pemicu terbaru dulu (lalu waktu dibuat, lalu id). Dapat dibaca siapa pun yang boleh MELIHAT percakapan; `can.control` menyatakan apakah pengguna ini boleh menjeda/opt-out.
 */
export async function getConversationFollowUp(ctx: Ctx, conversationId: string): Promise<ConversationFollowUpView> {
  await needFollowUp();
  const db = getDb();
  const conv = await getConversationForAction(ctx, conversationId, "view", { ex: db }); // di luar akses (atau id tak sah) ⇒ 404
  const canControl = await canAccessConversation(ctx, conv.id, "followup", db);
  const tz = (await getFollowUpSettings(db)).timezone;

  // S-3 (ADR-0048): kendali, tim, jadwal, dan langkah dibaca dalam SATU snapshot (transaksi `repeatable read` hanya-baca). Tanpa ini, jadwal yang berubah di antara pernyataan SELECT
  // (mis. pelanggan membalas ⇒ jadwal aktif menjadi batal) bisa muncul ganda sebagai `current` dan `history[0]`, atau berstatus "aktif" dengan langkah "batal". Akses (404) diputuskan sebelumnya.
  const snap = await db.transaction(async (tx) => {
    const c = await getChatControls(tx, conv.id);
    let team: ConversationFollowUpView["team"] = null;
    if (conv.teamId) {
      const [t] = await tx.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.id, conv.teamId));
      if (t) {
        const st = await getTeamFollowUpState(tx, t.id);
        team = { id: t.id, name: t.name, enabled: st.enabled, ready: st.ready, problem: st.problem ?? null };
      }
    }
    const order = [desc(followUpSchedules.triggerAt), desc(followUpSchedules.createdAt), desc(followUpSchedules.id)];
    const [active] = await tx.select().from(followUpSchedules).where(and(eq(followUpSchedules.conversationId, conv.id), eq(followUpSchedules.status, "aktif"))).limit(1);
    const others = await tx.select().from(followUpSchedules).where(and(eq(followUpSchedules.conversationId, conv.id), ne(followUpSchedules.status, "aktif"))).orderBy(...order).limit(FOLLOW_UP_HISTORY_MAX + 1);
    const currentRow = active ?? others[0] ?? null;
    const historyRows = (active ? others : others.slice(1)).slice(0, FOLLOW_UP_HISTORY_MAX);
    const wanted = [currentRow, ...historyRows].filter((r): r is ScheduleRow => r !== null);
    const stepRows = wanted.length ? await tx.select().from(followUpSteps).where(inArray(followUpSteps.scheduleId, wanted.map((r) => r.id))).orderBy(asc(followUpSteps.step)) : [];
    return { c, team, currentRow, historyRows, stepRows };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });

  const { c, team, currentRow, historyRows, stepRows } = snap;
  // P115-3 (ADR-0051): kill switch dibaca di LUAR transaksi snapshot dan SESUDAHNYA. Galat baca di dalam transaksi `repeatable read` menghentikan transaksi dan memutus seluruh status (500); di luar, kegagalan menjadi
  // `tidak_terbaca` (BUKAN menyala dan BUKAN tidak menyala) dan sisa status tetap tampil. Dibaca sesudah snapshot supaya keadaannya tidak lebih basi daripada jadwal yang ditampilkan. Hanya tampilan: penegaknya tetap `checkAutomation`/`killSwitchSince`.
  const killStatus = killStatusView(await readEngagedKillLevels({ channelId: conv.channelId, feature: FU_KILL_FEATURE, chatId: conv.id }, db));
  const controls: FollowUpControlsView = {
    paused: c.paused, pausedAt: iso(c.pausedAt), pausedAtLabel: formatOrgDateTimeOrNull(c.pausedAt, tz),
    optedOut: c.optedOut, optedOutAt: iso(c.optedOutAt), optedOutAtLabel: formatOrgDateTimeOrNull(c.optedOutAt, tz), optOutSource: c.optedOut ? c.optOutSource : null,
  };
  const stepsOf = (id: string) => stepRows.filter((s) => s.scheduleId === id);

  return {
    controls, team,
    current: currentRow ? toScheduleView(currentRow, stepsOf(currentRow.id), tz) : null,
    history: historyRows.map((r) => toScheduleView(r, stepsOf(r.id), tz)),
    can: { control: canControl },
    killStatus,
    timezone: tz,
  };
}

/**
 * Pengaturan berlaku + nilai bawaan + batas validasi + nilai tetap di kode (izin `followup.manage` GLOBAL). Dua nilai tetap (margin 5 menit sebelum jam kirim berakhir dan toleransi keterlambatan 60 menit)
 * masih ASUMSI (ADR-0046 §9): `assumption: true` supaya UI menandainya sampai pemilik memutuskan. Zona waktu hanya ditampilkan (mengikuti Pengaturan Organisasi).
 * `settings.version` (P115-1; ADR-0050) = `settingsVersion` atas nilai berlaku: UI mengirimnya kembali sebagai `expectedVersion` supaya simpan dari tampilan basi ditolak, bukan menimpa.
 */
export async function getFollowUpSettingsView(ctx: Ctx): Promise<FollowUpSettingsView> {
  await needFollowUp();
  needManage(ctx);
  const settings = await getFollowUpSettings(getDb());
  return {
    // `version` (P115-1): token konkurensi untuk `expectedVersion` pada PATCH; dihitung dari nilai berlaku yang SAMA dengan yang ditampilkan.
    settings: { ...settings, optOutPhrases: [...settings.optOutPhrases], version: settingsVersion(settings) },
    defaults: {
      sendStartMinute: DEFAULT_SETTINGS.sendStartMinute, sendEndMinute: DEFAULT_SETTINGS.sendEndMinute, fu1OffsetMinutes: DEFAULT_SETTINGS.fu1OffsetMinutes,
      optOutPhrases: [...DEFAULT_SETTINGS.optOutPhrases], timezone: DEFAULT_SETTINGS.timezone,
    },
    limits: { ...SETTINGS_LIMITS },
    fixed: { marginMinutes: { value: SEND_END_MARGIN_MIN, assumption: true }, lateToleranceMinutes: { value: LATE_TOLERANCE_MIN, assumption: true } },
  };
}

/**
 * Semua tim (aktif dulu, lalu urut nama) beserta kesiapan follow-up dan teks aktif FU-1/FU-2 LENGKAP (izin `followup.manage`). Kesiapan, `problem`, dan `textProblems` berasal dari `getTeamFollowUpState`
 * (sumber yang sama dengan penjadwal dan titik komit), jadi UI tidak menebak kelayakan. `problem` hanya menyebut kategori masalah, tidak pernah mengutip isi teks.
 */
export async function listFollowUpTeams(ctx: Ctx): Promise<FollowUpTeamView[]> {
  await needFollowUp();
  needManage(ctx);
  const db = getDb();
  const tz = (await getFollowUpSettings(db)).timezone;
  const rows = await db.select({ id: teams.id, name: teams.name, isActive: teams.isActive }).from(teams).orderBy(desc(teams.isActive), asc(teams.name), asc(teams.id));
  const states: Awaited<ReturnType<typeof getTeamFollowUpState>>[] = [];
  // S-5 (batas jujur, ADR-0048): N+1 DITERIMA. Sekitar 4 kueri per tim, berurutan (tidak menghabiskan koneksi kolam); skala yang dirancang ≤ 10 tim (≈ 41 kueri per muat halaman). Tidak ada batas jumlah tim:
  // bila tim bertambah jauh melampaui itu, ambil pengaturan tim dan teks aktif dengan satu kueri (DISTINCT ON) lalu rakit di memori.
  for (const r of rows) states.push(await getTeamFollowUpState(db, r.id));
  const textIds = states.flatMap((s) => [s.texts[1]?.id, s.texts[2]?.id]).filter((x): x is string => typeof x === "string");
  const created = textIds.length ? await db.select({ id: followUpTextVersions.id, createdAt: followUpTextVersions.createdAt }).from(followUpTextVersions).where(inArray(followUpTextVersions.id, textIds)) : [];
  const createdAt = new Map(created.map((c) => [c.id, c.createdAt] as const));
  const textView = (t: { id: string; versionNo: number; body: string } | null): FollowUpTextView | null => {
    if (!t) return null;
    const at = createdAt.get(t.id) ?? null;
    return { id: t.id, versionNo: t.versionNo, body: t.body, createdAt: iso(at), createdAtLabel: formatOrgDateTimeOrNull(at, tz) };
  };
  return rows.map((r, i) => {
    const st = states[i]!;
    return {
      teamId: r.id, name: r.name, active: r.isActive, enabled: st.enabled, ready: st.ready, problem: st.problem ?? null,
      texts: { 1: textView(st.texts[1]), 2: textView(st.texts[2]) },
      textProblems: { 1: st.textProblems[1], 2: st.textProblems[2] },
    };
  });
}

function parseStep(step: unknown): 1 | 2 {
  const n = typeof step === "string" && /^[12]$/.test(step) ? Number(step) : step; // query string membawa teks; bentuk lain tidak diterima
  if (n === 1 || n === 2) return n;
  throw badRequest("Langkah follow-up harus 1 (FU-1) atau 2 (FU-2).", undefined, "FOLLOW_UP_STEP_INVALID");
}

/**
 * Riwayat versi teks satu langkah satu tim (izin `followup.manage`): paling banyak 20, terbaru dulu, dengan nama pembuat (dapat kosong). Langkah selain 1/2 ⇒ 400 `FOLLOW_UP_STEP_INVALID`;
 * id tim bukan UUID atau tim tidak ada ⇒ 400 `TEAM_INVALID` (kode yang sama dengan `saveFollowUpText`). Tim nonaktif tetap dapat dilihat riwayatnya (hanya membaca).
 */
export async function listFollowUpTextVersions(ctx: Ctx, teamId: string, step: unknown): Promise<FollowUpTextVersionView[]> {
  await needFollowUp();
  needManage(ctx);
  const s = parseStep(step);
  if (typeof teamId !== "string" || !UUID_RE.test(teamId)) throw badRequest("Tim tidak ditemukan.", undefined, "TEAM_INVALID");
  const db = getDb();
  const tid = teamId.toLowerCase();
  const [team] = await db.select({ id: teams.id }).from(teams).where(eq(teams.id, tid));
  if (!team) throw badRequest("Tim tidak ditemukan.", undefined, "TEAM_INVALID");
  const tz = (await getFollowUpSettings(db)).timezone;
  const rows = await db
    .select({ id: followUpTextVersions.id, versionNo: followUpTextVersions.versionNo, body: followUpTextVersions.body, createdAt: followUpTextVersions.createdAt, createdByName: users.name })
    .from(followUpTextVersions)
    .leftJoin(users, eq(users.id, followUpTextVersions.createdBy))
    .where(and(eq(followUpTextVersions.teamId, team.id), eq(followUpTextVersions.step, s)))
    .orderBy(desc(followUpTextVersions.versionNo))
    .limit(FOLLOW_UP_TEXT_VERSIONS_MAX);
  return rows.map((r) => ({ id: r.id, versionNo: r.versionNo, body: r.body, createdAt: r.createdAt.toISOString(), createdAtLabel: formatOrgDateTime(r.createdAt, tz), createdByName: r.createdByName ?? null }));
}
