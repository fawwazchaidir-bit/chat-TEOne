import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { setRuleActive } from "@/modules/labels";

export const POST = apiFull(async ({ req, ctx, params }) => {
  const b = await readJson(req, z.object({ active: z.boolean(), expectedVersion: z.number().int().min(1).optional() }));
  return setRuleActive(ctx, idParam(params), b.active, b.expectedVersion);
});
