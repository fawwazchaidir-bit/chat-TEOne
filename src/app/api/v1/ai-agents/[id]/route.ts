import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { deleteAgent, getAgent, updateAgent } from "@/modules/ai-agents";

const patch = z.object({ name: z.string().min(1).max(200).optional(), status: z.enum(["aktif", "nonaktif"]).optional() }).strict();
export const GET = apiFull(async ({ ctx, params }) => getAgent(ctx, idParam(params)));
export const PATCH = apiFull(async ({ req, ctx, params }) => updateAgent(ctx, idParam(params), await readJson(req, patch)));
export const DELETE = apiFull(async ({ ctx, params }) => deleteAgent(ctx, idParam(params)));
