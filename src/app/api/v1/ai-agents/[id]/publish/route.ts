import { apiFull, idParam } from "@/lib/http";
import { publishAgent } from "@/modules/ai-agents";

export const POST = apiFull(async ({ ctx, params }) => publishAgent(ctx, idParam(params)));
