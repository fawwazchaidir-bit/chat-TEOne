import { apiFull, idParam } from "@/lib/http";
import { publishCard } from "@/modules/program-cards";

export const POST = apiFull(async ({ ctx, params }) => publishCard(ctx, idParam(params)));
