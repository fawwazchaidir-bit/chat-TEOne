import { apiFull, idParam } from "@/lib/http";
import { archiveBatch } from "@/modules/program-cards";

export const POST = apiFull(async ({ ctx, params }) => archiveBatch(ctx, idParam(params)));
