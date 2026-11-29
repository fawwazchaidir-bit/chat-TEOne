import { apiFull, idParam } from "@/lib/http";
import { listItemHistory } from "@/modules/pipelines";

export const GET = apiFull(async ({ ctx, params }) => listItemHistory(ctx, idParam(params)));
