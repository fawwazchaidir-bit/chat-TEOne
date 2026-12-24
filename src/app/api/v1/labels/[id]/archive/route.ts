import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { setLabelArchived } from "@/modules/labels";

export const POST = apiFull(async ({ req, ctx, params }) => setLabelArchived(ctx, idParam(params), (await readJson(req, z.object({ archived: z.boolean() }))).archived));
