import { apiFull, json } from "@/lib/http";
import { createSampleAgents } from "@/modules/ai-agents";

/** Tiga agent CONTOH (prompt Tahap 4 §4). Hanya non-production. */
export const POST = apiFull(async ({ ctx }) => json(await createSampleAgents(ctx), 201));
