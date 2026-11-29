import { z } from "zod";
import { apiFull, readJson } from "@/lib/http";
import { placeAgent, removePlacement } from "@/modules/ai-agents";

/** `agentId: null` mengakhiri penempatan. Izin `agent.place` diperiksa PER CHANNEL. */
const body = z.object({ channelId: z.uuid(), agentId: z.uuid().nullable() }).strict();
export const PUT = apiFull(async ({ req, ctx }) => { const b = await readJson(req, body); return b.agentId ? placeAgent(ctx, b.channelId, b.agentId) : removePlacement(ctx, b.channelId); });
