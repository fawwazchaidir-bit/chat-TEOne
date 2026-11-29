import { z } from "zod";
import { apiFull, json, parseQuery, readJson } from "@/lib/http";
import { createLabel, listLabels } from "@/modules/labels";

const bool = z.enum(["1", "true"]).optional().transform((v) => !!v);
export const GET = apiFull(async ({ req, ctx }) => ({ items: await listLabels(ctx, { includeArchived: parseQuery(req, z.object({ includeArchived: bool })).includeArchived }) }));
export const POST = apiFull(async ({ req, ctx }) => json(await createLabel(ctx, await readJson(req, z.object({ name: z.string().max(200), color: z.string().max(20).optional(), description: z.string().max(400).nullable().optional(), isSample: z.boolean().optional() }))), 201));
