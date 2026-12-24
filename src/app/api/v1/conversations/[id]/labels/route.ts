import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { addConversationLabel, listConversationLabels } from "@/modules/labels";

export const GET = apiFull(async ({ ctx, params }) => listConversationLabels(ctx, idParam(params)));
export const POST = apiFull(async ({ req, ctx, params }) => addConversationLabel(ctx, idParam(params), (await readJson(req, z.object({ labelId: z.uuid() }))).labelId));
