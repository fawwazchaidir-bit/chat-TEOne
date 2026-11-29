import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { updateLabel } from "@/modules/labels";

export const PATCH = apiFull(async ({ req, ctx, params }) => updateLabel(ctx, idParam(params), await readJson(req, z.object({ name: z.string().max(200).optional(), color: z.string().max(20).optional(), description: z.string().max(400).nullable().optional() }))));
