import { and, eq, isNull } from "drizzle-orm";
import { aiEscalations, automationJobs, conversations } from "@/db/schema";
import type { Executor } from "@/db/client";
import { writeAudit } from "@/modules/audit";
import { REVIEW_REASON, type ReviewReason } from "./review-reasons";

/**
 * Menandai percakapan "perlu ditinjau" karena pesan pemicu terlalu lama saat otomatisasi hendak memprosesnya (ADR-0029; D-26; G3I-06).
 * Predikat sama dengan penandaan di ingest: hanya bila AI Aktif dan belum ada tanda lain (tanda yang sudah ada TIDAK ditimpa).
 * Dipanggil dengan executor yang sama dengan pemeriksaan: di titik komit berarti di dalam transaksi (ikut commit). Tidak mengirim apa pun.
 */
export async function markMessageTooOldForReview(ex: Executor, conversationId: string): Promise<void> {
  await markConversationForReview(ex, conversationId, REVIEW_REASON.pesanTerlambat);
}

/**
 * Menandai percakapan "perlu ditinjau" dengan alasan tertentu (G4I-07; ADR-0041): hanya bila AI masih Aktif dan belum ada tanda lain (tanda yang sudah ada TIDAK ditimpa; status AI TIDAK berubah).
 * Mengembalikan true bila tanda ditulis. Tidak mengirim apa pun dan tidak membuat job.
 */
export async function markConversationForReview(ex: Executor, conversationId: string, reason: ReviewReason): Promise<boolean> {
  const r = await ex.update(conversations).set({ reviewFlag: reason })
    .where(and(eq(conversations.id, conversationId), eq(conversations.aiStatus, "aktif"), isNull(conversations.reviewFlag))).returning({ id: conversations.id });
  return r.length > 0;
}

/** Pesan keluar yang statusnya baru saja menjadi `gagal` karena bukti penyedia (webhook status `failed`), sebagaimana dibaca `applyStatusesToMessage`. */
export type FailedOutbound = { id: string; conversationId: string; direction: string; source: string };
/** Hasil penandaan D-56 (untuk uji/audit). `kind: "tidak_ditandai"` = pesan yang menurut keputusan tidak diberi tanda AI (balasan admin, job simulasi, asal tidak tercatat). */
export type FailedOutboundFlag = { kind: "jawaban_ai" | "pengantar_eskalasi" | "tidak_ditandai"; reason: ReviewReason | null; flagged: boolean; error: boolean };

/**
 * D-56 (26 Des 2026; G4R-03 butir a; ADR-0041 Tambahan): Meta MENERIMA kiriman otomatis (ada ID pesan), lalu webhook status `failed` datang. Dipanggil oleh `applyStatusesToMessage`
 * TEPAT SEKALI per pesan, yaitu pada perpindahan status ke `gagal` (webhook duplikat tidak mengubah status, sehingga tidak memanggil ini lagi), di dalam transaksi yang sama dengan
 * perubahan status. Logika status Meta tetap di `status.ts` (`deriveStatus`); berkas ini hanya memutuskan tanda tinjau dari JENIS pesan yang tersimpan:
 *   • jawaban AI (baris `automation_jobs` kind `ai_reply` dengan `outbound_message_id` = pesan ini) → `kirim_gagal_sesudah_diterima`, hanya bila AI masih Aktif dan belum ada tanda lain;
 *   • pengantar eskalasi otomatis (`ai_escalations.intro_message_id` = pesan ini) → `pengantar_gagal_sesudah_diterima`, hanya bila percakapan masih AI Off `eskalasi` pada versi
 *     eskalasi itu (admin belum mengambil alih) dan belum ada tanda lain;
 *   • lainnya (balasan manual admin `te_one`, job simulasi `ai_sim`, pesan AI tanpa asal tercatat) → TIDAK ditandai.
 * Tidak mengirim apa pun, tidak membuat job, tidak mengubah status AI maupun status job (kontrak inti #4/#5). Penandaan dijalankan dalam SAVEPOINT: kegagalannya tidak membatalkan
 * pencatatan status dari Meta (status tetap tersimpan), hanya tercatat di audit dengan `error: true`. Audit tanpa isi chat.
 */
export async function flagFailedAfterAccept(ex: Executor, m: FailedOutbound): Promise<FailedOutboundFlag> {
  if (m.direction !== "keluar" || m.source !== "ai") return { kind: "tidak_ditandai", reason: null, flagged: false, error: false };
  let kind: FailedOutboundFlag["kind"] = "tidak_ditandai";
  let reason: ReviewReason | null = null;
  let ref: { jobId?: string; escalationId?: string } = {};
  let flagged = false;
  let error = false;
  try {
    await ex.transaction(async (sp) => {
      const [job] = await sp.select({ id: automationJobs.id }).from(automationJobs).where(and(eq(automationJobs.outboundMessageId, m.id), eq(automationJobs.kind, "ai_reply"))).limit(1);
      if (job) {
        kind = "jawaban_ai"; reason = REVIEW_REASON.kirimGagalSesudahDiterima; ref = { jobId: job.id };
        flagged = await markConversationForReview(sp, m.conversationId, reason);
        return;
      }
      const [esc] = await sp.select({ id: aiEscalations.id, v: aiEscalations.aiVersionAfter }).from(aiEscalations).where(eq(aiEscalations.introMessageId, m.id)).limit(1);
      if (esc && esc.v !== null) {
        kind = "pengantar_eskalasi"; reason = REVIEW_REASON.pengantarGagalSesudahDiterima; ref = { escalationId: esc.id };
        const r = await sp.update(conversations).set({ reviewFlag: reason })
          .where(and(eq(conversations.id, m.conversationId), eq(conversations.aiStatus, "off"), eq(conversations.aiOffReason, "eskalasi"), eq(conversations.aiVersion, esc.v), isNull(conversations.reviewFlag)))
          .returning({ id: conversations.id });
        flagged = r.length > 0;
      }
    });
  } catch { error = true; flagged = false; }
  if (kind === "tidak_ditandai" && !error) return { kind, reason, flagged, error };
  try {
    await ex.transaction(async (sp) => {
      await writeAudit(sp, { actorLabel: "sistem:status-penyedia", action: "ai_reply.review_flagged", objectType: "conversation", objectId: m.conversationId, metadata: { reason, detail: "status_failed_sesudah_diterima", kind, messageId: m.id, jobId: ref.jobId ?? null, escalationId: ref.escalationId ?? null, jalur: "webhook_status", flagged, error } });
    });
  } catch { /* audit hanya pelengkap: status dari Meta tetap tersimpan */ }
  return { kind, reason, flagged, error };
}
