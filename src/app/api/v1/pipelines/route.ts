import { z } from "zod";
import { apiFull, json, parseQuery, readJson } from "@/lib/http";
import { createPipeline, listPipelines } from "@/modules/pipelines";

const bool = z.enum(["1", "true"]).optional().transform((v) => !!v);
export const GET = apiFull(async ({ req, ctx }) => ({ items: await listPipelines(ctx, { includeArchived: parseQuery(req, z.object({ includeArchived: bool })).includeArchived }) }));
export const POST = apiFull(async ({ req, ctx }) => json(await createPipeline(ctx, await readJson(req, z.object({
  name: z.string().max(200), kind: z.enum(["umum", "komplain"]).optional(), statuses: z.array(z.object({ name: z.string().max(200), category: z.enum(["terbuka", "menang", "gagal"]) })).max(30),
  failReasons: z.array(z.string().max(200)).max(40).optional(), complaintCategories: z.array(z.string().max(200)).max(40).optional(),
}))), 201));
