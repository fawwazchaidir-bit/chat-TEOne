import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { addNotifyContact, listNotifyContacts } from "@/modules/teams/notify-contacts";

export const GET = apiFull(async ({ ctx, params }) => listNotifyContacts(ctx, idParam(params)));
export const POST = apiFull(async ({ req, ctx, params }) => {
  const b = await readJson(req, z.object({ label: z.string().trim().min(1).max(80), number: z.string().min(7).max(30) }));
  return addNotifyContact(ctx, idParam(params), b);
});
