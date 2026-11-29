import { z } from "zod";
import { apiFull, idParam, json, readJson } from "@/lib/http";
import { getConversationForAction } from "@/modules/conversations-messages";
import { PRIORITIES, createItem, listItems } from "@/modules/pipelines";

/** Data pipeline yang terkait chat ini (hanya yang boleh dilihat pengguna) dan tombol "Buat data pipeline" dari chat (relasi percakapan + channel terisi otomatis). */
export const GET = apiFull(async ({ ctx, params }) => {
  const id = idParam(params);
  await getConversationForAction(ctx, id, "view"); // endpoint bercakupan chat: tanpa akses ke chat ⇒ 404 (keberadaan tidak dibocorkan)
  return listItems(ctx, { conversationId: id, archived: "tidak", perPage: 20 });
});
export const POST = apiFull(async ({ req, ctx, params }) => json(await createItem(ctx, {
  ...(await readJson(req, z.object({
    pipelineId: z.uuid(), title: z.string().max(400), statusId: z.uuid().optional(), description: z.string().max(4000).nullable().optional(), priority: z.enum(PRIORITIES).optional(),
    dueDate: z.string().max(10).nullable().optional(), dueTime: z.string().max(5).nullable().optional(), assigneeId: z.uuid().nullable().optional(), valueIdr: z.number().int().nullable().optional(),
    failReasonId: z.uuid().nullable().optional(), complaintCategoryId: z.uuid().nullable().optional(),
  }))), conversationId: idParam(params),
}), 201));
