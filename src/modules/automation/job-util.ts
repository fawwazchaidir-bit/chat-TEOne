/** Utilitas job otomatisasi bersama (sim + jawaban AI): pembaruan status dan pembatalan teraudit. Dipisah agar `jobs.ts` dan `ai-reply.ts` tidak saling mengimpor. */
import { eq } from "drizzle-orm";
import { automationJobs } from "@/db/schema";
import { getDb } from "@/db/client";
import { writeAudit } from "@/modules/audit";

export const ACTOR = { actorLabel: "sistem:ai-simulasi" } as const;
export const AI_ACTOR = { actorLabel: "sistem:ai-jawab" } as const;
export type Job = typeof automationJobs.$inferSelect;

export async function setJob(id: string, patch: Partial<Pick<Job, "status" | "statusReason" | "outboundMessageId">>) {
  await getDb().update(automationJobs).set({ ...patch, updatedAt: new Date(), lockedUntil: null }).where(eq(automationJobs.id, id));
}

export async function cancelJob(job: Job, reason: string, result: "denied" | "failure" = "denied") {
  await setJob(job.id, { status: "dibatalkan", statusReason: reason });
  await writeAudit(getDb(), { ...(job.kind === "ai_reply" ? AI_ACTOR : ACTOR), action: "automation.job_cancelled", objectType: "automation_job", objectId: job.id, result, metadata: { reason, conversationId: job.conversationId, kind: job.kind } });
  return { status: "dibatalkan" as const, reason };
}

