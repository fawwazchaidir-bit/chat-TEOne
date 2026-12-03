/**
 * Penerima notifikasi eskalasi per tim (D-42; ADR-0025): nomor WhatsApp staf. Data pribadi staf — hanya `team.manage`; daftar menampilkan nomor TERSAMAR; audit hanya memuat
 * nomor tersamar. Tidak dihapus (catatan notifikasi merujuknya): dinonaktifkan.
 */
import { and, eq } from "drizzle-orm";
import { teamNotifyContacts, teams } from "@/db/schema";
import { getDb } from "@/db/client";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import type { Ctx } from "@/modules/shared/context";
import { mapDbError } from "@/modules/shared/db-errors";

const need = (ctx: Ctx) => { if (!ctx.perms.can("team.manage")) throw forbidden(); };
const mask = (d: string) => `••••${d.slice(-4)}`;

/** Spasi, tanda hubung, kurung, dan "+" dibuang ("+62 812 …" → "62812…"). Hanya digit; 7–16 digit; awalan 0 lokal TIDAK ditebak (wajib kode negara). */
export function normalizeStaffNumber(raw: string): string {
  const d = raw.replace(/[\s().+-]/g, "");
  if (!/^[0-9]{7,16}$/.test(d)) throw badRequest("Nomor WhatsApp harus 7–16 digit dengan kode negara (mis. 62812…).", undefined, "VALIDATION_ERROR");
  if (d.startsWith("0")) throw badRequest("Awali dengan kode negara (62…), bukan 0.", undefined, "VALIDATION_ERROR");
  return d;
}

export async function listNotifyContacts(ctx: Ctx, teamId: string) {
  need(ctx);
  const rows = await getDb().select().from(teamNotifyContacts).where(eq(teamNotifyContacts.teamId, teamId)).orderBy(teamNotifyContacts.createdAt);
  return rows.map((r) => ({ id: r.id, label: r.label, number: mask(r.identityValue), active: r.active, createdAt: r.createdAt.toISOString() }));
}

export async function addNotifyContact(ctx: Ctx, teamId: string, input: { label: string; number: string }) {
  need(ctx);
  const number = normalizeStaffNumber(input.number);
  const [t] = await getDb().select({ id: teams.id }).from(teams).where(eq(teams.id, teamId));
  if (!t) throw notFound("Tim tidak ditemukan.");
  try {
    return await getDb().transaction(async (tx) => {
      const [row] = await tx.insert(teamNotifyContacts).values({ teamId, label: input.label.trim(), identityValue: number, createdBy: ctx.user.id }).returning();
      await writeAudit(tx, { ...auditFor(ctx), action: "team.notify_contact_added", objectType: "team", objectId: teamId, metadata: { contactId: row!.id, number: mask(number) } });
      return { id: row!.id, label: row!.label, number: mask(number), active: row!.active };
    });
  } catch (e) {
    return mapDbError(e, { unique: { team_notify_contacts_unique: ["NOTIFY_CONTACT_EXISTS", "Nomor itu sudah terdaftar pada tim ini."] } });
  }
}

export async function setNotifyContactActive(ctx: Ctx, teamId: string, contactId: string, active: boolean) {
  need(ctx);
  return getDb().transaction(async (tx) => {
    const [row] = await tx.update(teamNotifyContacts).set({ active }).where(and(eq(teamNotifyContacts.id, contactId), eq(teamNotifyContacts.teamId, teamId))).returning();
    if (!row) throw notFound("Penerima tidak ditemukan.");
    await writeAudit(tx, { ...auditFor(ctx), action: active ? "team.notify_contact_enabled" : "team.notify_contact_disabled", objectType: "team", objectId: teamId, metadata: { contactId, number: mask(row.identityValue) } });
    return { id: row.id, active: row.active };
  });
}
