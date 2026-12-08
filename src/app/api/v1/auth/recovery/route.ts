import { z } from "zod";
import { apiSession, json, readJson } from "@/lib/http";
import { useRecoveryCode } from "@/modules/auth/service";
import { renewedSessionCookie } from "@/modules/auth/session";

export const POST = apiSession(async ({ req, ctx }) => {
  const b = await readJson(req, z.object({ code: z.string().min(8).max(40) }));
  const { maxAgeSeconds, ...rest } = await useRecoveryCode(ctx, b.code);
  return json({ ok: true, ...rest }, 200, { "set-cookie": renewedSessionCookie(req, maxAgeSeconds) }); // umur cookie ikut umur sesi baru (ADR-0033)
});
