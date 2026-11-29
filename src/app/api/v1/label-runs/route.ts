import { z } from "zod";
import { apiFull, parseQuery } from "@/lib/http";
import { listRuns } from "@/modules/labels";

export const GET = apiFull(async ({ req, ctx }) => listRuns(ctx, parseQuery(req, z.object({ status: z.string().max(30).optional(), limit: z.coerce.number().int().min(1).max(200).optional(), beforeCreatedAt: z.string().max(40).optional() }))));
