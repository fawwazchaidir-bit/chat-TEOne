/**
 * Pembatalan jadwal follow-up (ADR-0046 §6). Dipanggil DI DALAM transaksi yang mengubah keadaan pemicunya (pesan pelanggan masuk, balasan admin, AI Off,
 * pengalihan tim, penanda "perlu ditinjau", opt-out, jeda) sehingga pembatalan dan penyebabnya atomik. Tanpa jadwal aktif = tidak melakukan apa pun
 * (satu UPDATE berindeks) dan tidak menulis audit, jadi aman dipasang di jalur panas dan tidak mengubah perilaku saat flag `follow_up` mati (tidak ada jadwal).
 *
 * Langkah berstatus `dikirim`/`selesai`/`gagal`/`belum_pasti` TIDAK diubah (pesan sudah tercatat/terkirim); hanya `terjadwal` dan `diproses` yang dibatalkan.
 * Jadwal yang dibatalkan TIDAK PERNAH dihidupkan lagi (kill switch dilepas, AI diaktifkan kembali, dan seterusnya): jadwal baru hanya lahir dari balasan AI berikutnya.
 */
import { and, eq, inArray } from "drizzle-orm";
import { followUpSchedules, followUpSteps } from "@/db/schema";
import type { Executor } from "@/db/client";
import { writeAudit, type AuditEntry } from "@/modules/audit";
import { FU_ACTOR_LABEL, reasonBase, type CancelReason } from "./constants";

export type CancelOpts = { now?: Date; audit?: Pick<AuditEntry, "actor" | "actorLabel" | "correlationId" | "ip"> };

export async function cancelFollowUps(ex: Executor, conversationId: string, reason: CancelReason | `${CancelReason}:${string}`, opts: CancelOpts = {}): Promise<{ canceled: number }> {
  const now = opts.now ?? new Date();
  const scheds = await ex.update(followUpSchedules)
    .set({ status: "batal", cancelReason: reason, canceledAt: now, updatedAt: now })
    .where(and(eq(followUpSchedules.conversationId, conversationId), eq(followUpSchedules.status, "aktif")))
    .returning({ id: followUpSchedules.id });
  if (scheds.length === 0) return { canceled: 0 };
  const ids = scheds.map((s) => s.id);
  const steps = await ex.update(followUpSteps)
    .set({ status: "batal", reason, leaseId: null, lockedUntil: null, updatedAt: now })
    .where(and(inArray(followUpSteps.scheduleId, ids), inArray(followUpSteps.status, ["terjadwal", "diproses"])))
    .returning({ id: followUpSteps.id });
  for (const id of ids) {
    await writeAudit(ex, {
      ...(opts.audit ?? { actorLabel: FU_ACTOR_LABEL }),
      action: "follow_up.cancelled", objectType: "follow_up_schedule", objectId: id,
      metadata: { conversationId, reason, reasonBase: reasonBase(reason), stepsCanceled: steps.length },
    });
  }
  return { canceled: ids.length };
}
