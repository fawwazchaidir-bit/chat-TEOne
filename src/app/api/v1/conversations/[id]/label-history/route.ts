import { apiFull, idParam } from "@/lib/http";
import { listConversationLabelHistory } from "@/modules/labels";

export const GET = apiFull(async ({ ctx, params }) => listConversationLabelHistory(ctx, idParam(params)));
