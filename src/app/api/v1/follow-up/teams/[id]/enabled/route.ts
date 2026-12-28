import { z } from "zod";
import { apiFull, json, readJson } from "@/lib/http";
import { needFollowUp, setTeamFollowUpEnabled } from "@/modules/follow-up";

const body = z.object({ enabled: z.boolean() }).strict();

/** Aktifkan/nonaktifkan follow-up satu tim (D-60). Mengaktifkan butuh kedua teks sah (409 FOLLOW_UP_TEKS_BELUM_LENGKAP); menonaktifkan membatalkan jadwal aktif tim itu. Teraudit oleh layanan B1. */
export const PUT = apiFull(async ({ req, ctx, params }) => {
  await needFollowUp();
  const b = await readJson(req, body);
  return json(await setTeamFollowUpEnabled(ctx, params.id ?? "", b.enabled));
});
