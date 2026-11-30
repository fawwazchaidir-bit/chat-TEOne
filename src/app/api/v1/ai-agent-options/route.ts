import { apiFull } from "@/lib/http";
import { getOptions } from "@/modules/ai-agents";

export const GET = apiFull(async ({ ctx }) => getOptions(ctx));
