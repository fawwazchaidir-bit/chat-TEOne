import { apiFull, idParam } from "@/lib/http";
import { archiveSource } from "@/modules/knowledge";

export const POST = apiFull(async ({ ctx, params }) => archiveSource(ctx, idParam(params)));
