import { z } from "zod";
import { apiFull, idParam, parseQuery } from "@/lib/http";
import { searchConversationMessages } from "@/modules/inbox";

/** Cari pesan di dalam satu percakapan (ADR-0035). Kata kunci minimal 2 karakter; izin lihat percakapan diperiksa. */
export const GET = apiFull(async ({ req, ctx, params }) => {
  const q = parseQuery(req, z.object({ q: z.string().min(1).max(100), limit: z.coerce.number().int().min(1).max(500).optional() }));
  return searchConversationMessages(ctx, idParam(params), q.q, { limit: q.limit });
});
