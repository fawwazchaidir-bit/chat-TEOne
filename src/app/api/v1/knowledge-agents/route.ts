import { apiFull } from "@/lib/http";
import { listAgentsBrief } from "@/modules/knowledge";

export const GET = apiFull(async ({ ctx }) => ({ items: await listAgentsBrief(ctx) }));
