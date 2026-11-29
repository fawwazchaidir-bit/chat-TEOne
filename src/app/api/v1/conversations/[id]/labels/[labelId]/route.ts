import { apiFull, idParam } from "@/lib/http";
import { removeConversationLabel } from "@/modules/labels";

export const DELETE = apiFull(async ({ ctx, params }) => removeConversationLabel(ctx, idParam(params), idParam(params, "labelId")));
