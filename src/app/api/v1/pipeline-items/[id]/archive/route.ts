import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { setItemArchived } from "@/modules/pipelines";

export const POST = apiFull(async ({ req, ctx, params }) => {
  const b = await readJson(req, z.object({ expectedVersion: z.number().int().min(1), archived: z.boolean() }));
  return setItemArchived(ctx, idParam(params), b.expectedVersion, b.archived);
});
