import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { setNotifyContactActive } from "@/modules/teams/notify-contacts";

export const PATCH = apiFull(async ({ req, ctx, params }) => {
  const b = await readJson(req, z.object({ active: z.boolean() }));
  return setNotifyContactActive(ctx, idParam(params), idParam(params, "contactId"), b.active);
});
