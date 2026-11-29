import { apiFull, idParam } from "@/lib/http";
import { reprocessRun } from "@/modules/labels";

export const POST = apiFull(async ({ ctx, params }) => reprocessRun(ctx, idParam(params)));
