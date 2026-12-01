import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { setCardAgents } from "@/modules/program-cards";

const body = z.object({ agentIds: z.array(z.uuid()).max(50) }).strict();
export const PUT = apiFull(async ({ req, ctx, params }) => setCardAgents(ctx, idParam(params), (await readJson(req, body)).agentIds));
