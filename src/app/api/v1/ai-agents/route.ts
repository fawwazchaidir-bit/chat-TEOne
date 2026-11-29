import { z } from "zod";
import { apiFull, json, readJson } from "@/lib/http";
import { createAgent, listAgents } from "@/modules/ai-agents";

const body = z.object({ name: z.string().min(1).max(200) }).strict();
export const GET = apiFull(async ({ ctx }) => ({ items: await listAgents(ctx) }));
export const POST = apiFull(async ({ req, ctx }) => json(await createAgent(ctx, await readJson(req, body)), 201));
