import { apiFull, idParam } from "@/lib/http";
import { publishSource } from "@/modules/knowledge";

export const POST = apiFull(async ({ ctx, params }) => publishSource(ctx, idParam(params)));
