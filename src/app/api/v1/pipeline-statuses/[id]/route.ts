import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { updateStatus } from "@/modules/pipelines";

export const PATCH = apiFull(async ({ req, ctx, params }) => updateStatus(ctx, idParam(params), await readJson(req, z.object({ name: z.string().max(200).optional(), category: z.enum(["terbuka", "menang", "gagal"]).optional(), position: z.number().int().min(0).optional(), archived: z.boolean().optional() }))));
