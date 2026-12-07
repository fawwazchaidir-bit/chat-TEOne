import { z } from "zod";
import { apiSession, json, readJson } from "@/lib/http";
import { verifyTotpLogin } from "@/modules/auth/service";
import { renewedSessionCookie } from "@/modules/auth/session";

export const POST = apiSession(async ({ req, ctx }) => {
  const b = await readJson(req, z.object({ code: z.string().min(6).max(8) }));
  const { maxAgeSeconds } = await verifyTotpLogin(ctx, b.code);
  return json({ ok: true }, 200, { "set-cookie": renewedSessionCookie(req, maxAgeSeconds) }); // umur cookie ikut umur sesi baru (ADR-0032)
});
