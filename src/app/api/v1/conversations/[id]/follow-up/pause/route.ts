import { z } from "zod";
import { apiFull, idParam, json, readJson } from "@/lib/http";
import { needFollowUp, setFollowUpPaused } from "@/modules/follow-up";

const body = z.object({ paused: z.boolean() }).strict();

/** Jeda/lanjutkan follow-up SATU percakapan (Tahap 6 PR B2; ADR-0048). Izin `followup.control` + akses percakapan diperiksa di layanan B1 (teraudit di sana; route tidak mengaudit lagi). */
export const PUT = apiFull(async ({ req, ctx, params }) => {
  await needFollowUp();
  const id = idParam(params);
  return json(await setFollowUpPaused(ctx, id, (await readJson(req, body)).paused));
});
