import { apiFull, idParam } from "@/lib/http";
import { archiveCard } from "@/modules/program-cards";

export const POST = apiFull(async ({ ctx, params }) => archiveCard(ctx, idParam(params)));
