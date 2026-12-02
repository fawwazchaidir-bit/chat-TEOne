import { eq } from "drizzle-orm";
import { channels, orgSettings } from "@/db/schema";
import { getDb } from "@/db/client";
import { badRequest, forbidden } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import type { Ctx } from "@/modules/shared/context";
import { mapDbError } from "@/modules/shared/db-errors";

export async function getOrgSettings() {
  const [s] = await getDb().select().from(orgSettings).where(eq(orgSettings.id, 1));
  if (!s) throw new Error("Baris org_settings tidak ada (migrasi belum dijalankan?)");
  return s;
}

const validTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("id-ID", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** Pengaturan organisasi adalah pengaturan keamanan/bisnis: hanya Super Admin. */
export const ESCALATION_NOTIFY_MIN_REASONS = ["lead_b2b", "keluhan"] as const;
export type OrgPatch = {
  maxChannels?: number; timezone?: string; aiReplyLimitPerHour?: number;
  /** D-42 (ADR-0025): channel pengirim, nama template Meta (huruf kecil/angka/_), bahasa template, dan alasan wajib-notifikasi (minimal lead_b2b + keluhan). */
  escalationNotifyChannelId?: string | null; escalationNotifyTemplate?: string | null; escalationNotifyLanguage?: string; escalationNotifyReasons?: string[];
};
export async function updateOrgSettings(ctx: Ctx, patch: OrgPatch) {
  if (!ctx.user.isSuperAdmin) throw forbidden("Hanya Super Admin yang dapat mengubah pengaturan organisasi.");
  if (patch.timezone !== undefined && !validTimezone(patch.timezone)) throw badRequest("Zona waktu tidak dikenal.", undefined, "VALIDATION_ERROR");
  if (patch.escalationNotifyChannelId) {
    const [ch] = await getDb().select({ id: channels.id, archivedAt: channels.archivedAt, isOperational: channels.isOperational }).from(channels).where(eq(channels.id, patch.escalationNotifyChannelId));
    if (!ch || ch.archivedAt) throw badRequest("Channel pengirim notifikasi tidak ditemukan atau sudah diarsipkan.", undefined, "VALIDATION_ERROR");
    // ADR-0025 §1 / AGENTS.md §3.1: channel operasional (Admisi/Hotline) tidak boleh disentuh sebelum Tahap 9 + GO tertulis — termasuk sebagai pengirim notifikasi.
    if (ch.isOperational) throw badRequest("Channel operasional (Admisi/Hotline) tidak boleh menjadi pengirim notifikasi sebelum Tahap 9 dan keputusan GO tertulis. Pilih channel non-operasional (mis. Kemitraan).", undefined, "OPERATIONAL_CHANNEL_FORBIDDEN");
  }
  if (patch.escalationNotifyReasons) {
    const set = new Set(patch.escalationNotifyReasons);
    if (!ESCALATION_NOTIFY_MIN_REASONS.every((r) => set.has(r))) throw badRequest("Alasan wajib-notifikasi minimal lead_b2b dan keluhan (D-42); boleh ditambah, tidak boleh dikurangi.", undefined, "VALIDATION_ERROR");
    patch = { ...patch, escalationNotifyReasons: [...set] };
  }
  const before = await getOrgSettings();
  try {
    return await getDb().transaction(async (tx) => {
      const [s] = await tx.update(orgSettings).set({ ...patch, updatedAt: new Date(), updatedBy: ctx.user.id }).where(eq(orgSettings.id, 1)).returning();
      await writeAudit(tx, { ...auditFor(ctx), action: "org_settings.updated", objectType: "org_settings", objectId: "1", metadata: { before: { maxChannels: before.maxChannels, timezone: before.timezone, aiReplyLimitPerHour: before.aiReplyLimitPerHour, escalationNotify: { channelId: before.escalationNotifyChannelId, template: before.escalationNotifyTemplate, language: before.escalationNotifyLanguage, reasons: before.escalationNotifyReasons } }, after: patch } });
      return s!;
    });
  } catch (e) {
    return mapDbError(e);
  }
}
