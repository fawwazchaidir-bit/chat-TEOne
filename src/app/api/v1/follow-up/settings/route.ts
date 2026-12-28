import { z } from "zod";
import { apiFull, json, readJson } from "@/lib/http";
import { getFollowUpSettingsView, needFollowUp, updateFollowUpSettings } from "@/modules/follow-up";

/**
 * Isi dibiarkan longgar pada tipe dasar (angka/teks) supaya rentang, bilangan bulat, dan aturan frasa dinilai oleh `validateSettingsPatch` (B1) yang melaporkan SEMUA masalah sekaligus dalam bahasa
 * Indonesia (400 FOLLOW_UP_SETTINGS_INVALID). Kunci di luar daftar (mis. `timezone`, yang mengikuti Pengaturan Organisasi) ditolak `.strict()`.
 */
const patch = z.object({
  sendStartMinute: z.number().optional(), sendEndMinute: z.number().optional(), fu1OffsetMinutes: z.number().optional(),
  optOutPhrases: z.array(z.string().max(1000)).max(500).optional(),
}).strict();

/** Pengaturan follow-up beserta bawaan, batas, dan nilai tetap (izin `followup.manage` GLOBAL; Tahap 6 PR B2; ADR-0048). */
export const GET = apiFull(async ({ ctx }) => json(await getFollowUpSettingsView(ctx)));

/** Ubah pengaturan (jam kirim, FU-1, kata opt-out). Teraudit oleh layanan B1 (before/after). Mengembalikan pengaturan yang berlaku. */
export const PATCH = apiFull(async ({ req, ctx }) => {
  await needFollowUp();
  return json(await updateFollowUpSettings(ctx, await readJson(req, patch)));
});
