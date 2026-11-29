import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { getRule, updateRule } from "@/modules/labels";

export const GET = apiFull(async ({ ctx, params }) => getRule(ctx, idParam(params)));
export const PATCH = apiFull(async ({ req, ctx, params }) => updateRule(ctx, idParam(params), await readJson(req, z.object({
  name: z.string().max(200).optional(), labelId: z.uuid().optional(), channelId: z.uuid().nullable().optional(), agentId: z.uuid().nullable().optional(),
  phrases: z.array(z.string().max(400)).max(60).optional(), matchMode: z.enum(["any", "all"]).optional(), runWhenAiOff: z.boolean().optional(), expectedVersion: z.number().int().min(1).optional(),
}))));
