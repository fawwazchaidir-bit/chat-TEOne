import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { acknowledgeTrip, resolveTrip } from "@/modules/ai-agents";

/** Super Admin: "sudah dilihat" atau selesaikan catatan batas biaya AI (butir 8, ADR-0019). Menyelesaikan TIDAK melepas kill switch. */
export const POST = apiFull(async ({ req, ctx, params }) => {
  const id = idParam(params);
  const b = await readJson(req, z.discriminatedUnion("action", [z.object({ action: z.literal("ack") }), z.object({ action: z.literal("resolve"), note: z.string().min(1).max(500) })]));
  return b.action === "ack" ? acknowledgeTrip(ctx, id) : resolveTrip(ctx, id, b.note);
});
