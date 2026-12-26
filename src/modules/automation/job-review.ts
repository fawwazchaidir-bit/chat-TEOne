/**
 * G4I-07 (ADR-0041): penandaan "perlu ditinjau" untuk job `ai_reply` yang berakhir TANPA jawaban terkirim (kill switch, kirim gagal, hasil kirim tidak pasti).
 *
 * Satu tempat untuk SEMUA jalur yang menutup job, supaya tidak ada jalur yang terlewat (temuan G4I07-R01): pekerja (`ai-reply.ts`) dan penyapu pemulihan (`jobs.ts`,
 * `runDueAutomationJobs`) sama-sama memanggil berkas ini. Berkas ini hanya mengimpor `job-util.ts` dan modul lain di luar `automation/`, sehingga `ai-reply.ts` dan `jobs.ts`
 * dapat memakainya tanpa siklus impor.
 *
 * Aturan (tidak berubah): tanda hanya ditulis bila AI masih Aktif dan belum ada tanda lain; status AI TIDAK berubah; TIDAK ada pengiriman ulang; kegagalan menulis tanda
 * TIDAK mengubah status job (tanda hanya pelengkap) dan terekam di audit dengan `error: true` (dibedakan dari no-op yang sah, `flagged: false` + `error: false`). Audit tanpa isi chat.
 */
import { getDb } from "@/db/client";
import { writeAudit } from "@/modules/audit";
import { REVIEW_REASON, markConversationForReview, type ReviewReason } from "@/modules/conversations-messages";
import { AI_ACTOR, type Job } from "./job-util";

/** Bagian job yang dibutuhkan penandaan (baris `automation_jobs` penuh maupun hasil `returning` penyapu). */
export type JobRef = Pick<Job, "id" | "conversationId" | "kind">;
/** Jalur yang menutup job: `pekerja` = `runAiReplyJob`; `penyapu` = `runDueAutomationJobs` (pemulihan sesudah proses mati). Dicatat di audit. */
export type FlagJalur = "pekerja" | "penyapu";

/**
 * Menulis tanda `reason` pada percakapan job (bila AI Aktif dan belum ada tanda lain) lalu mencatat audit `ai_reply.review_flagged`
 * (`reason`, `detail` singkat, `jobId`, `jalur`, `flagged`, `error`). Tidak pernah melempar galat. Mengembalikan true bila tanda ditulis.
 */
export async function flagUnanswered(job: JobRef, reason: ReviewReason, detail: string, jalur: FlagJalur = "pekerja"): Promise<boolean> {
  const db = getDb();
  let flagged = false;
  let error = false;
  try { flagged = await markConversationForReview(db, job.conversationId, reason); } catch { error = true; }
  await writeAudit(db, { ...AI_ACTOR, action: "ai_reply.review_flagged", objectType: "conversation", objectId: job.conversationId, metadata: { reason, detail: detail.slice(0, 120), jobId: job.id, jalur, flagged, error } }).catch(() => undefined);
  return flagged;
}

/**
 * Alasan tinjau untuk akhir job `ai_reply` (status job + kategori galat/alasan), atau null bila akhir itu bukan "pelanggan belum dijawab" yang ditandai:
 * `belum_pasti` → kirim_belum_pasti · `gagal` kategori kill_switch → tidak_terjawab_kill_switch · `gagal` lain → kirim_gagal · `dibatalkan` `kill_switch*` → tidak_terjawab_kill_switch.
 */
export function reviewReasonForOutcome(status: string, category: string | null): ReviewReason | null {
  if (status === "belum_pasti") return REVIEW_REASON.kirimBelumPasti;
  if (status === "gagal") return category === "kill_switch" ? REVIEW_REASON.tidakTerjawabKillSwitch : REVIEW_REASON.kirimGagal;
  if (status === "dibatalkan" && category?.startsWith("kill_switch")) return REVIEW_REASON.tidakTerjawabKillSwitch;
  return null;
}

/** Menandai percakapan sesuai akhir job (hanya job `ai_reply`; job simulasi tidak ditandai). `category` = alasan/kategori yang sama dengan `automation_jobs.status_reason`. */
export async function flagAiReplyOutcome(job: JobRef, status: string, category: string | null, jalur: FlagJalur): Promise<void> {
  if (job.kind !== "ai_reply") return;
  const reason = reviewReasonForOutcome(status, category);
  if (reason) await flagUnanswered(job, reason, category ?? status, jalur);
}
