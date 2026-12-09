import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { setPinned } from "@/modules/inbox";

/** Sematkan / lepas sematan percakapan (preferensi pribadi pengguna; ADR-0035). */
export const POST = apiFull(async ({ req, ctx, params }) => {
  const b = await readJson(req, z.object({ pinned: z.boolean() }));
  return setPinned(ctx, idParam(params), b.pinned);
});
