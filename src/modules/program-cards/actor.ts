/**
 * Aktor sebuah perubahan data: pengguna berizin (lewat `Ctx`) atau alat operator (skrip impor, label eksplisit). Dipakai agar jalur HTTP dan skrip memakai
 * fungsi terap (`apply*`) yang SAMA dan menulis audit yang sama. Pengguna `by` NULL hanya untuk skrip; penerbitan selalu membutuhkan pengguna nyata.
 */
import { auditFor, type AuditEntry } from "@/modules/audit";
import type { Ctx } from "@/modules/shared/context";

export type Actor = { by: string | null; audit: Pick<AuditEntry, "actor" | "actorLabel" | "correlationId" | "ip"> };
export const actorOf = (ctx: Ctx): Actor => ({ by: ctx.user.id, audit: auditFor(ctx) });
export const operatorActor = (label: string): Actor => ({ by: null, audit: { actorLabel: label } });
