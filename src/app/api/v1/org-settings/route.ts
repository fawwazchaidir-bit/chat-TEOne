import { z } from "zod";
import { apiFull, readJson } from "@/lib/http";
import { getOrgSettings, updateOrgSettings } from "@/modules/org-settings/service";

export const GET = apiFull(async () => getOrgSettings());
export const PATCH = apiFull(async ({ req, ctx }) => {
  const b = await readJson(req, z.object({ maxChannels: z.number().int().min(1).max(100).optional(), timezone: z.string().min(3).max(60).optional(), aiReplyLimitPerHour: z.number().int().min(1).max(1000).optional(),
    escalationNotifyChannelId: z.uuid().nullable().optional(), escalationNotifyTemplate: z.string().regex(/^[a-z0-9_]{1,100}$/, "Nama template: huruf kecil, angka, garis bawah").nullable().optional(),
    escalationNotifyLanguage: z.string().regex(/^[a-z]{2}(_[A-Z]{2})?$/).optional(), escalationNotifyReasons: z.array(z.enum(["default", "tanya_identitas", "batas_balasan_ai", "minta_manusia", "keluhan", "di_luar_knowledge", "bantuan_pendaftaran", "komersial", "waitlist", "lead_b2b", "haccp_akhir"])).max(11).optional() }));
  return updateOrgSettings(ctx, b);
});
