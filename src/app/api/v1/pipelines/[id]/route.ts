import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { updatePipeline } from "@/modules/pipelines";

export const PATCH = apiFull(async ({ req, ctx, params }) => updatePipeline(ctx, idParam(params), await readJson(req, z.object({ name: z.string().max(200).optional(), archived: z.boolean().optional() }))));
