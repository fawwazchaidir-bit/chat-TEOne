import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { PRIORITIES, getItem, updateItem } from "@/modules/pipelines";

export const GET = apiFull(async ({ ctx, params }) => ({ item: await getItem(ctx, idParam(params)) }));
/** Relasi chat TIDAK dapat diubah lewat endpoint ini (lihat /chat). `expectedVersion` wajib: versi tidak cocok ⇒ 409 VERSION_CONFLICT beserta data terbaru. */
export const PATCH = apiFull(async ({ req, ctx, params }) => {
  const { expectedVersion, ...patch } = await readJson(req, z.object({
    expectedVersion: z.number().int().min(1), title: z.string().max(400).optional(), description: z.string().max(4000).nullable().optional(), statusId: z.uuid().optional(), priority: z.enum(PRIORITIES).optional(),
    dueDate: z.string().max(10).nullable().optional(), dueTime: z.string().max(5).nullable().optional(), assigneeId: z.uuid().nullable().optional(), valueIdr: z.number().int().nullable().optional(),
    failReasonId: z.uuid().nullable().optional(), complaintCategoryId: z.uuid().nullable().optional(),
  }).strict());
  return updateItem(ctx, idParam(params), expectedVersion, patch);
});
