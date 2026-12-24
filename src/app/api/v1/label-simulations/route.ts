import { z } from "zod";
import { apiFull, readJson } from "@/lib/http";
import { simulate } from "@/modules/labels";

/** Simulasi: hanya MEMBACA (tidak menulis label, hasil, pesan, job, atau audit). */
export const POST = apiFull(async ({ req, ctx }) => simulate(ctx, await readJson(req, z.object({
  text: z.string().max(4096), ruleId: z.uuid().optional(), draft: z.object({ phrases: z.array(z.string().max(400)).max(60), matchMode: z.enum(["any", "all"]).optional() }).optional(),
}))));
