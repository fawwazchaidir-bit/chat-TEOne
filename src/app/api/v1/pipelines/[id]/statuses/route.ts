import { z } from "zod";
import { apiFull, idParam, json, readJson } from "@/lib/http";
import { addStatus } from "@/modules/pipelines";

export const POST = apiFull(async ({ req, ctx, params }) => json(await addStatus(ctx, idParam(params), await readJson(req, z.object({ name: z.string().max(200), category: z.enum(["terbuka", "menang", "gagal"]), position: z.number().int().min(0).optional() }))), 201));
