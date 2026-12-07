import { z } from "zod";
import { apiSession, json, readJson } from "@/lib/http";
import { confirmTotpSetup } from "@/modules/auth/service";
import { renewedSessionCookie } from "@/modules/auth/session";

export const POST = apiSession(async ({ req, ctx }) => {
  const b = await readJson(req, z.object({ code: z.string().min(6).max(8) }));
  const { maxAgeSeconds, ...rest } = await confirmTotpSetup(ctx, b.code);
  return json({ ok: true, ...rest }, 200, { "set-cookie": renewedSessionCookie(req, maxAgeSeconds) }); // umur cookie ikut umur sesi baru (ADR-0032)
});
