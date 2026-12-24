import { apiFull, idParam } from "@/lib/http";
import { listRuleHistory } from "@/modules/labels";

export const GET = apiFull(async ({ ctx, params }) => listRuleHistory(ctx, idParam(params)));
