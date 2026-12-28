import { z } from "zod";
import { apiFull, idParam, json, readJson } from "@/lib/http";
import { needFollowUp, setFollowUpOptOut } from "@/modules/follow-up";

const body = z.object({ optedOut: z.boolean() }).strict();

/** Tandai/cabut opt-out follow-up SECARA MANUAL oleh admin untuk satu percakapan (D-61; Tahap 6 PR B2; ADR-0048). Izin `followup.control` + akses percakapan diperiksa di layanan B1 (teraudit di sana). */
export const PUT = apiFull(async ({ req, ctx, params }) => {
  await needFollowUp();
  const id = idParam(params);
  return json(await setFollowUpOptOut(ctx, id, (await readJson(req, body)).optedOut));
});
