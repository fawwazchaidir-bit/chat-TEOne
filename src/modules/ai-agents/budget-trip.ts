/**
 * Tindakan saat batas biaya AI tercapai (Tahap 4 butir 8; ADR-0019). Dalam SATU transaksi (semua atau tidak sama sekali):
 *  1. mencatat `ai_budget_trips` (satu catatan terbuka per lingkungan — idempoten bila beberapa panggilan memicu bersamaan);
 *  2. MENYALAKAN kill switch fitur `ai_reply` (semua channel) lewat jalur sistem — tidak pernah dilepas sendiri;
 *  3. mengeskalasi percakapan berjalan (AI Aktif + jendela layanan terbuka): AI Off alasan `eskalasi`, teraudit per percakapan, job menunggu dibatalkan;
 *  4. mengaudit `ai_budget.tripped` (sumber banner/notifikasi Super Admin).
 * Menyelesaikan catatan = tindakan Super Admin yang teraudit; TIDAK melepas kill switch (itu tindakan terpisah di halaman Kill switch).
 */
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { aiBudgetTrips, conversations } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import { evaluateWindow, setAiState } from "@/modules/conversations-messages";
import { engageKillSwitchBySystem } from "@/modules/kill-switch";
import type { Ctx } from "@/modules/shared/context";
import { budgetConfig, readSpend } from "./provider/budget";

export type TripReason = "batas_bulanan" | "kredit_provider_habis";
const ACTOR_LABEL = "sistem:penjaga-biaya";
const SYSTEM_AI_ACTOR = { audit: { actorLabel: ACTOR_LABEL }, actorId: null, label: ACTOR_LABEL } as const;
export const TRIP_LABEL: Record<TripReason, string> = {
  batas_bulanan: "Batas biaya bulanan tercapai",
  kredit_provider_habis: "Kredit akun penyedia AI habis",
};

export type TripResult = { created: boolean; tripId: string | null; escalated: number };

/** Dipanggil runner saat diblokir/ditolak penyedia. Tidak melempar ke pemanggil panggilan AI: kegagalan di sini dicoba lagi pada panggilan berikutnya (yang tetap diblokir). */
export async function tripBudget(reason: TripReason): Promise<TripResult> {
  const env = getEnv().APP_ENV;
  const { limitUsd } = budgetConfig();
  return getDb().transaction(async (tx) => {
    const spend = await readSpend(tx, env);
    const [ins] = await tx.insert(aiBudgetTrips).values({
      environment: env, reason, spentUsd: spend.knownUsd.toFixed(6), limitUsd: limitUsd.toFixed(2), unknownRuns: spend.unknownRuns,
    }).onConflictDoNothing().returning({ id: aiBudgetTrips.id });
    if (!ins) return { created: false, tripId: null, escalated: 0 }; // sudah ada catatan terbuka: tidak mengulang efek samping
    await engageKillSwitchBySystem(tx, "ai_reply", `${TRIP_LABEL[reason]} — AI dihentikan di semua channel (lihat Pengaturan organisasi)`, ACTOR_LABEL);
    const active = await tx.select({ id: conversations.id, lastCustomerMessageAt: conversations.lastCustomerMessageAt }).from(conversations)
      .where(and(eq(conversations.aiStatus, "aktif")));
    let escalated = 0;
    for (const c of active) {
      if (!evaluateWindow(c.lastCustomerMessageAt).open) continue; // di luar jendela layanan: tidak ada balasan yang sedang berjalan
      const r = await setAiState(tx, c.id, { to: "off", reason: "eskalasi" }, SYSTEM_AI_ACTOR);
      if (!r.changed) continue;
      escalated++;
      await writeAudit(tx, { actorLabel: ACTOR_LABEL, action: "conversation.ai_escalated", objectType: "conversation", objectId: c.id, metadata: { reason: "batas_biaya", trip: ins.id, cause: reason } });
    }
    await tx.update(aiBudgetTrips).set({ escalatedConversations: escalated }).where(eq(aiBudgetTrips.id, ins.id));
    await writeAudit(tx, { actorLabel: ACTOR_LABEL, action: "ai_budget.tripped", objectType: "ai_budget_trip", objectId: ins.id, metadata: { reason, environment: env, spentUsd: spend.knownUsd, limitUsd, unknownRuns: spend.unknownRuns, escalated } });
    return { created: true, tripId: ins.id, escalated };
  });
}

export type TripRow = typeof aiBudgetTrips.$inferSelect;

/** Catatan terbuka (belum diselesaikan) untuk lingkungan ini, atau null. Dipakai banner Super Admin. */
export async function getOpenTrip(): Promise<TripRow | null> {
  const [t] = await getDb().select().from(aiBudgetTrips).where(and(eq(aiBudgetTrips.environment, getEnv().APP_ENV), isNull(aiBudgetTrips.resolvedAt))).limit(1);
  return t ?? null;
}

export async function listTrips(ctx: Ctx, limit = 20): Promise<TripRow[]> {
  if (!ctx.user.isSuperAdmin) throw forbidden("Hanya Super Admin yang dapat melihat catatan batas biaya AI.");
  return getDb().select().from(aiBudgetTrips).where(eq(aiBudgetTrips.environment, getEnv().APP_ENV)).orderBy(desc(aiBudgetTrips.createdAt)).limit(limit);
}

export type BudgetStatus = { limitUsd: number; estimateUsd: number; spentUsd: number; unknownRuns: number; projectedUsd: number; periodStart: string; periodEnd: string; timezone: string; blocked: boolean };
/** Ringkasan pemakaian bulan ini untuk lingkungan ini (Pengaturan organisasi). */
export async function getBudgetStatus(ctx: Ctx): Promise<BudgetStatus> {
  if (!ctx.user.isSuperAdmin) throw forbidden("Hanya Super Admin yang dapat melihat pemakaian AI.");
  const { limitUsd, estimateUsd } = budgetConfig();
  const s = await readSpend(getDb(), getEnv().APP_ENV);
  const open = await getOpenTrip();
  return { limitUsd, estimateUsd, spentUsd: s.knownUsd, unknownRuns: s.unknownRuns, projectedUsd: s.knownUsd + s.unknownRuns * estimateUsd, periodStart: s.periodStart.toISOString(), periodEnd: s.periodEnd.toISOString(), timezone: s.timezone, blocked: open !== null };
}

export type BudgetHeadroom = { limitUsd: number; estimateUsd: number; projectedUsd: number; remainingUsd: number; openTrip: boolean };
/**
 * Sisa anggaran bulan ini untuk lingkungan ini (batas − perkiraan konservatif terpakai) + apakah penjaga sedang terbuka. TANPA pemeriksaan izin: hanya untuk runner harness set uji
 * (butir 14, skrip operator di server) agar berhenti SEBELUM anggaran bersama habis — kehabisan anggaran menyalakan kill switch `ai_reply` dan mengeskalasi percakapan AI aktif.
 * Jangan dipanggil dari rute HTTP.
 */
export async function getBudgetHeadroom(): Promise<BudgetHeadroom> {
  const { limitUsd, estimateUsd } = budgetConfig();
  const s = await readSpend(getDb(), getEnv().APP_ENV);
  const projectedUsd = s.knownUsd + s.unknownRuns * estimateUsd;
  return { limitUsd, estimateUsd, projectedUsd, remainingUsd: limitUsd - projectedUsd, openTrip: (await getOpenTrip()) !== null };
}

/** "Sudah dilihat": menyembunyikan banner. TIDAK melepas apa pun. Idempoten. */
export async function acknowledgeTrip(ctx: Ctx, id: string): Promise<TripRow> {
  if (!ctx.user.isSuperAdmin) throw forbidden("Hanya Super Admin.");
  return getDb().transaction(async (tx) => {
    const [t] = await tx.select().from(aiBudgetTrips).where(eq(aiBudgetTrips.id, id)).for("update");
    if (!t || t.environment !== getEnv().APP_ENV) throw notFound("Catatan batas biaya tidak ditemukan.");
    if (t.acknowledgedAt) return t;
    const [u] = await tx.update(aiBudgetTrips).set({ acknowledgedAt: new Date(), acknowledgedBy: ctx.user.id }).where(eq(aiBudgetTrips.id, id)).returning();
    await writeAudit(tx, { ...auditFor(ctx), action: "ai_budget.acknowledged", objectType: "ai_budget_trip", objectId: id });
    return u!;
  });
}

/**
 * Super Admin mengizinkan panggilan AI lagi (mis. kredit ditambah/batas dinaikkan lewat konfigurasi). Catatan alasan WAJIB. TIDAK melepas kill switch `ai_reply`
 * dan TIDAK mengaktifkan AI di percakapan mana pun: keduanya tetap tindakan manusia terpisah. Bila pemakaian masih melewati batas, panggilan berikutnya memicu catatan baru.
 */
export async function resolveTrip(ctx: Ctx, id: string, note: string): Promise<TripRow> {
  if (!ctx.user.isSuperAdmin) throw forbidden("Hanya Super Admin.");
  const n = note.trim();
  if (n.length < 5) throw badRequest("Catatan alasan wajib diisi (minimal 5 karakter).", undefined, "NOTE_REQUIRED");
  return getDb().transaction(async (tx) => {
    const [t] = await tx.select().from(aiBudgetTrips).where(eq(aiBudgetTrips.id, id)).for("update");
    if (!t || t.environment !== getEnv().APP_ENV) throw notFound("Catatan batas biaya tidak ditemukan.");
    if (t.resolvedAt) throw badRequest("Catatan ini sudah diselesaikan.", undefined, "ALREADY_RESOLVED");
    const now = new Date();
    const [u] = await tx.update(aiBudgetTrips).set({ resolvedAt: now, resolvedBy: ctx.user.id, resolveNote: n.slice(0, 500), acknowledgedAt: t.acknowledgedAt ?? now, acknowledgedBy: t.acknowledgedBy ?? ctx.user.id }).where(eq(aiBudgetTrips.id, id)).returning();
    await writeAudit(tx, { ...auditFor(ctx), action: "ai_budget.resolved", objectType: "ai_budget_trip", objectId: id, metadata: { note: n.slice(0, 200), killSwitchReleased: false } });
    return u!;
  });
}
