import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { setSources } from "@/modules/ai-agents";

const body = z.object({ programCardIds: z.array(z.uuid()).max(100), knowledgeSourceIds: z.array(z.uuid()).max(100) }).strict();
export const PUT = apiFull(async ({ req, ctx, params }) => setSources(ctx, idParam(params), await readJson(req, body)));
