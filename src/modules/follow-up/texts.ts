/**
 * Teks tetap FU-1/FU-2 per tim dan aktivasi follow-up per tim (Tahap 6 PR B1; ADR-0046, ADR-0047; D-15, D-60).
 *
 * - Teks BERVERSI dan append-only (trigger database menolak UPDATE/DELETE): menyimpan = menambah versi baru; versi aktif = `version_no` terbesar per (tim, langkah).
 *   Teks diisi pemilik kemudian (D-60): selama teks FU-1 dan FU-2 sebuah tim belum lengkap dan sah, follow-up tim itu TIDAK dapat diaktifkan dan tidak ada teks contoh yang dipakai.
 * - Kelayakan = diaktifkan EKSPLISIT per `team_id` (D-60). Tabel `teams` tidak punya penanda Admisi/Kemitraan, jadi tidak ada pengecualian berbasis NAMA tim (ADR-0046).
 * - Mengaktifkan TIDAK menjadwalkan apa pun untuk percakapan lama (tanpa backfill): jadwal hanya lahir dari balasan AI berikutnya.
 * - Menonaktifkan membatalkan semua jadwal aktif tim itu (`tim_dinonaktifkan`) dalam transaksi yang sama.
 *
 * Gerbang fungsi admin: flag `follow_up` (404 FEATURE_DISABLED sebelum izin) → izin `followup.manage` → pekerjaan. Audit tanpa isi teks (hanya teamId, langkah, nomor versi, panjang).
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { conversations, followUpSchedules, followUpTeamSettings, followUpTextVersions, teams } from "@/db/schema";
import { getDb, type Executor } from "@/db/client";
import { badRequest, conflict, forbidden } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import type { Ctx } from "@/modules/shared/context";
import { mapDbError } from "@/modules/shared/db-errors";
import { cancelFollowUps } from "./cancel";
import { FU_STEPS, type FuStep } from "./constants";
import { needFollowUp } from "./settings";
import { followUpTextProblem } from "./text-rules";

export type ActiveText = { id: string; versionNo: number; body: string };
type ActiveTexts = { 1: ActiveText | null; 2: ActiveText | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Versi aktif per langkah: `version_no` terbesar (indeks unik tim+langkah+versi). Tanpa gerbang flag/izin: dipakai titik komit worker dan layanan admin. */
export async function getActiveTexts(ex: Executor, teamId: string): Promise<ActiveTexts> {
  const out: ActiveTexts = { 1: null, 2: null };
  for (const step of FU_STEPS) {
    const [r] = await ex.select({ id: followUpTextVersions.id, versionNo: followUpTextVersions.versionNo, body: followUpTextVersions.body })
      .from(followUpTextVersions)
      .where(and(eq(followUpTextVersions.teamId, teamId), eq(followUpTextVersions.step, step)))
      .orderBy(desc(followUpTextVersions.versionNo))
      .limit(1);
    out[step] = r ?? null;
  }
  return out;
}

/** Masalah teks satu langkah untuk tampilan/penolakan: `null` = ada dan sah. Teks yang tersimpan DIVALIDASI ULANG (aturan isi bisa diperketat sesudah teks disimpan). */
function textProblem(step: FuStep, t: ActiveText | null): string | null {
  if (!t) return `Teks FU-${step} belum diisi.`;
  const p = followUpTextProblem(t.body);
  return p ? `Teks FU-${step} tidak lolos validasi: ${p}` : null;
}

export type TeamFollowUpState = {
  teamId: string;
  /** Tim ada. */
  exists: boolean;
  /** Tim aktif (`teams.is_active`). */
  active: boolean;
  /** Flag aktivasi eksplisit di `follow_up_team_settings` (belum memperhitungkan tim aktif atau teks). */
  enabled: boolean;
  texts: ActiveTexts;
  /** Masalah per langkah (pesan Bahasa Indonesia); `null` = teks ada dan sah. */
  textProblems: { 1: string | null; 2: string | null };
  /** Siap menjadwalkan/mengirim: tim ada, aktif, diaktifkan, dan kedua teks ada dan sah. */
  ready: boolean;
  /** Alasan pertama mengapa belum siap (Bahasa Indonesia). Kosong bila siap. */
  problem?: string;
};

/**
 * Keadaan follow-up satu tim untuk halaman pengaturan (PR B2) dan pemeriksaan kelayakan. TANPA gerbang flag/izin: pemanggil (route/layanan) yang memasang gerbang.
 * Urutan alasan "belum siap": tim tidak ada → nonaktif → belum diaktifkan → teks FU-1 → teks FU-2.
 */
export async function getTeamFollowUpState(ex: Executor, teamId: string): Promise<TeamFollowUpState> {
  const [t] = await ex.select({ isActive: teams.isActive }).from(teams).where(eq(teams.id, teamId));
  const [s] = await ex.select({ enabled: followUpTeamSettings.enabled }).from(followUpTeamSettings).where(eq(followUpTeamSettings.teamId, teamId));
  const texts = await getActiveTexts(ex, teamId);
  const textProblems = { 1: textProblem(1, texts[1]), 2: textProblem(2, texts[2]) };
  const exists = !!t;
  const active = !!t?.isActive;
  const enabled = s?.enabled ?? false;
  const problem = !exists ? "Tim tidak ditemukan." : !active ? "Tim nonaktif." : !enabled ? "Follow-up belum diaktifkan untuk tim ini." : (textProblems[1] ?? textProblems[2] ?? undefined);
  return { teamId, exists, active, enabled, texts, textProblems, ready: problem === undefined, ...(problem === undefined ? {} : { problem }) };
}

/**
 * Apakah tim siap mendapat follow-up (dipakai penjadwal dan titik komit runner)? Di sini `enabled` adalah nilai EFEKTIF: diaktifkan eksplisit DAN tim ada dan aktif, sehingga pemanggil dapat
 * memetakan ketidaksiapan tanpa menebak: `!enabled` → `tim_tidak_aktif`; teks langkah `null` → `teks_belum_diisi`; selain itu (teks ada tetapi gagal validasi) → `teks_tidak_valid`.
 */
export async function isTeamFollowUpReady(ex: Executor, teamId: string): Promise<{ ready: boolean; enabled: boolean; texts: { 1: ActiveText | null; 2: ActiveText | null }; problem?: string }> {
  const s = await getTeamFollowUpState(ex, teamId);
  return { ready: s.ready, enabled: s.exists && s.active && s.enabled, texts: s.texts, ...(s.problem === undefined ? {} : { problem: s.problem }) };
}

export type SavedFollowUpText = { id: string; teamId: string; step: FuStep; versionNo: number; body: string };

function parseStep(step: unknown): FuStep {
  if (step === 1 || step === 2) return step;
  throw badRequest("Langkah follow-up harus 1 (FU-1) atau 2 (FU-2).", undefined, "FOLLOW_UP_STEP_INVALID");
}

/**
 * Validasi UUID tim dan normalisasi huruf kecil SEBELUM kunci advisory dihitung (DAI-08): UUID yang sama dengan kapitalisasi berbeda diterima `loadTeam` (`UUID_RE` memakai /i) tetapi menghasilkan `hashtext` berbeda, sehingga dua
 * simpan serentak tidak saling menyerialkan dan yang kedua gagal sebagai 409 menyesatkan (indeks unik versi). Dipakai SEMUA pemanggil `lockTeam` dan `loadTeam`.
 */
function normalizeTeamId(teamId: string): string {
  if (typeof teamId !== "string" || !UUID_RE.test(teamId)) throw badRequest("Tim tidak ditemukan atau nonaktif.", undefined, "TEAM_INVALID");
  return teamId.toLowerCase();
}

/** Kunci transaksi per tim: menyerialkan simpan teks dan aktivasi tim (juga untuk versi PERTAMA, saat belum ada baris yang dapat dikunci). Pola yang sama dengan sinkron template. Terima HANYA id yang sudah dinormalisasi (`normalizeTeamId`). */
const lockTeam = (tx: Executor, teamId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"follow_up_team:" + teamId}))`);

async function loadTeam(tx: Executor, teamId: string): Promise<{ id: string; isActive: boolean }> {
  const [t] = await tx.select({ id: teams.id, isActive: teams.isActive }).from(teams).where(eq(teams.id, normalizeTeamId(teamId)));
  if (!t) throw badRequest("Tim tidak ditemukan atau nonaktif.", undefined, "TEAM_INVALID");
  return t;
}

/**
 * Simpan teks FU-1/FU-2 sebuah tim sebagai VERSI BARU (`version_no` = terbesar + 1). Urutan: flag → izin `followup.manage` → validasi isi (D-15: tanpa harga, tanggal jadwal, tautan, atau janji waktu;
 * aturan sama dengan pengantar eskalasi, di `text-rules.ts`) → transaksi (kunci per tim, tim ada dan aktif, sisip versi, audit).
 * Teks yang divalidasi = teks yang disimpan = teks yang dikirim (spasi tepi dibuang, CRLF → LF). Versi lama tidak pernah diubah atau dihapus.
 * Teks baru langsung menjadi versi aktif: langkah yang belum dikirim memakai versi aktif saat titik komit (dicatat di `follow_up_steps.text_version_id`).
 */
export async function saveFollowUpText(ctx: Ctx, input: { teamId: string; step: number; body: string }): Promise<SavedFollowUpText> {
  await needFollowUp();
  if (!ctx.perms.can("followup.manage")) throw forbidden();
  const step = parseStep(input.step);
  const body = typeof input.body === "string" ? input.body.replace(/\r\n?/g, "\n").trim() : "";
  if (!body) throw badRequest(`Teks FU-${step} tidak boleh kosong.`, { step }, "FOLLOW_UP_TEXT_INVALID");
  const problem = followUpTextProblem(body);
  if (problem) throw badRequest(`Teks FU-${step} tidak lolos validasi isi: ${problem}`, { step, problem }, "FOLLOW_UP_TEXT_INVALID");
  try {
    return await getDb().transaction(async (tx) => {
      const teamId = normalizeTeamId(input.teamId); // sesudah validasi UUID, sebelum kunci
      await lockTeam(tx, teamId);
      const team = await loadTeam(tx, teamId);
      if (!team.isActive) throw badRequest("Tim tidak ditemukan atau nonaktif.", undefined, "TEAM_INVALID");
      const [cur] = await tx.select({ n: sql<number>`coalesce(max(${followUpTextVersions.versionNo}), 0)::int` }).from(followUpTextVersions)
        .where(and(eq(followUpTextVersions.teamId, team.id), eq(followUpTextVersions.step, step)));
      const versionNo = (cur?.n ?? 0) + 1;
      const [row] = await tx.insert(followUpTextVersions).values({ teamId: team.id, step, versionNo, body, createdBy: ctx.user.id }).returning({ id: followUpTextVersions.id });
      await writeAudit(tx, { ...auditFor(ctx), action: "follow_up_text.saved", objectType: "follow_up_text", objectId: row!.id, metadata: { teamId: team.id, step, versionNo, length: [...body].length } });
      return { id: row!.id, teamId: team.id, step, versionNo, body };
    });
  } catch (e) {
    return mapDbError(e);
  }
}

export type TeamEnableResult = { teamId: string; enabled: boolean; changed: boolean; canceledSchedules: number };

/**
 * Aktifkan/nonaktifkan follow-up sebuah tim (D-60). Mengaktifkan HANYA bila kedua teks (FU-1, FU-2) ada dan sah, selain itu 409 `FOLLOW_UP_TEKS_BELUM_LENGKAP`; tim harus aktif.
 * Menonaktifkan membatalkan semua jadwal aktif tim itu (`tim_dinonaktifkan`): baris percakapan terkait dikunci lebih dulu dalam urutan id yang tetap, lalu `cancelFollowUps` mengunci jadwal dan langkahnya, sehingga
 * urutan kunci sama dengan hook dan titik komit runner (percakapan → jadwal → langkah). Penutupan pasca-kirim dan penyapu runner tidak mengunci percakapan, tetapi mengunci jadwal sebelum langkah dan tidak pernah
 * meminta kunci percakapan sesudahnya, jadi tidak ada siklus tunggu (lihat "URUTAN KUNCI" di `runner.ts`); urutan id yang tetap hanya mencegah dua pembatalan massal berpapasan terbalik satu sama lain.
 * Idempoten: keadaan yang sama tidak diaudit ulang (pembatalan sisa jadwal, bila ada, tetap dijalankan dan diaudit oleh `cancelFollowUps`).
 */
export async function setTeamFollowUpEnabled(ctx: Ctx, teamId: string, enabled: boolean): Promise<TeamEnableResult> {
  await needFollowUp();
  if (!ctx.perms.can("followup.manage")) throw forbidden();
  try {
    return await getDb().transaction(async (tx) => {
      const tid = normalizeTeamId(teamId); // sesudah validasi UUID, sebelum kunci
      await lockTeam(tx, tid);
      const team = await loadTeam(tx, tid);
      const state = await getTeamFollowUpState(tx, team.id);
      const now = new Date();
      if (enabled) {
        if (!team.isActive) throw badRequest("Tim nonaktif tidak dapat mengaktifkan follow-up.", undefined, "TEAM_INVALID");
        const problems = [state.textProblems[1], state.textProblems[2]].filter((p): p is string => p !== null);
        if (problems.length) throw conflict("FOLLOW_UP_TEKS_BELUM_LENGKAP", `Follow-up tim ini belum dapat diaktifkan. ${problems.join(" ")}`, { problems });
      }
      const changed = state.enabled !== enabled;
      if (changed) {
        await tx.insert(followUpTeamSettings).values({ teamId: team.id, enabled, updatedBy: ctx.user.id })
          .onConflictDoUpdate({ target: followUpTeamSettings.teamId, set: { enabled, updatedAt: now, updatedBy: ctx.user.id } });
      }
      let canceledSchedules = 0;
      if (!enabled) {
        const convs = await tx.selectDistinct({ id: followUpSchedules.conversationId }).from(followUpSchedules)
          .where(and(eq(followUpSchedules.teamId, team.id), eq(followUpSchedules.status, "aktif")))
          .orderBy(followUpSchedules.conversationId);
        const ids = convs.map((c) => c.id);
        if (ids.length) await tx.select({ id: conversations.id }).from(conversations).where(inArray(conversations.id, ids)).orderBy(conversations.id).for("update");
        for (const id of ids) canceledSchedules += (await cancelFollowUps(tx, id, "tim_dinonaktifkan", { now, audit: auditFor(ctx) })).canceled;
      }
      if (changed) {
        await writeAudit(tx, {
          ...auditFor(ctx), action: enabled ? "follow_up_team.enabled" : "follow_up_team.disabled", objectType: "follow_up_team", objectId: team.id,
          metadata: enabled ? { teamId: team.id, versions: { 1: state.texts[1]?.versionNo ?? null, 2: state.texts[2]?.versionNo ?? null } } : { teamId: team.id, canceledSchedules },
        });
      }
      return { teamId: team.id, enabled, changed, canceledSchedules };
    });
  } catch (e) {
    return mapDbError(e);
  }
}
