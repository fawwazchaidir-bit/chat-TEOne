import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { setItemChat } from "@/modules/pipelines";

/** Satu-satunya jalan mengubah relasi chat: `conversationId` (kaitkan) atau null (lepas), eksplisit. */
export const PUT = apiFull(async ({ req, ctx, params }) => {
  const b = await readJson(req, z.object({ expectedVersion: z.number().int().min(1), conversationId: z.uuid().nullable() }));
  return setItemChat(ctx, idParam(params), b.expectedVersion, b.conversationId);
});
