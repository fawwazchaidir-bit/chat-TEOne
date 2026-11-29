import { z } from "zod";
import { apiFull, json, readJson } from "@/lib/http";
import { createRule, listRules } from "@/modules/labels";

const RULE_BODY = z.object({
  name: z.string().max(200), labelId: z.uuid(), channelId: z.uuid().nullable().optional(), agentId: z.uuid().nullable().optional(),
  phrases: z.array(z.string().max(400)).max(60), matchMode: z.enum(["any", "all"]).optional(), runWhenAiOff: z.boolean().optional(),
});
export const GET = apiFull(async ({ ctx }) => listRules(ctx));
export const POST = apiFull(async ({ req, ctx }) => json(await createRule(ctx, await readJson(req, RULE_BODY)), 201));
