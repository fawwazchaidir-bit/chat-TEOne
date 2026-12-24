import { z } from "zod";
import { apiFull, json, parseQuery, readJson } from "@/lib/http";
import { PRIORITIES, SORT_KEYS, createItem, listItems } from "@/modules/pipelines";

const q = z.object({
  pipelineId: z.string().max(40).optional(), statusId: z.string().max(40).optional(), category: z.enum(["terbuka", "menang", "gagal"]).optional(), priority: z.enum(PRIORITIES).optional(),
  assignee: z.string().max(40).optional(), channelId: z.string().max(40).optional(), due: z.enum(["lewat", "hari_ini", "7_hari", "kosong"]).optional(), dueFrom: z.string().max(10).optional(), dueTo: z.string().max(10).optional(),
  q: z.string().max(100).optional(), archived: z.enum(["tidak", "ya", "semua"]).optional(), hasChat: z.enum(["ya", "tidak"]).optional(),
  sort: z.enum(SORT_KEYS as [string, ...string[]]).optional(), dir: z.enum(["asc", "desc"]).optional(), page: z.coerce.number().int().min(1).max(10000).optional(), perPage: z.coerce.number().int().min(1).max(100).optional(),
});
export const GET = apiFull(async ({ req, ctx }) => listItems(ctx, parseQuery(req, q) as Parameters<typeof listItems>[1]));
export const POST = apiFull(async ({ req, ctx }) => json(await createItem(ctx, await readJson(req, z.object({
  pipelineId: z.uuid(), title: z.string().max(400), statusId: z.uuid().optional(), description: z.string().max(4000).nullable().optional(), priority: z.enum(PRIORITIES).optional(),
  dueDate: z.string().max(10).nullable().optional(), dueTime: z.string().max(5).nullable().optional(), assigneeId: z.uuid().nullable().optional(), valueIdr: z.number().int().nullable().optional(),
  failReasonId: z.uuid().nullable().optional(), complaintCategoryId: z.uuid().nullable().optional(), channelId: z.uuid().nullable().optional(),
}))), 201));
