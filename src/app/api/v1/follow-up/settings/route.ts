import { z } from "zod";
import { apiFull, json, readJson } from "@/lib/http";
import { getFollowUpSettingsView, needFollowUp, settingsVersion, updateFollowUpSettings } from "@/modules/follow-up";

/**
 * Isi dibiarkan longgar pada tipe dasar (angka/teks) supaya rentang, bilangan bulat, dan aturan frasa dinilai oleh `validateSettingsPatch` (B1) yang melaporkan SEMUA masalah sekaligus dalam bahasa
 * Indonesia (400 FOLLOW_UP_SETTINGS_INVALID). Kunci di luar daftar (mis. `timezone`, yang mengikuti Pengaturan Organisasi) ditolak `.strict()`.
 *
 * P115-1 (ADR-0050): `expectedVersion` WAJIB (1–64 karakter): token `settings.version` dari GET yang dilihat penyimpan. UI mengirim SELURUH daftar frasa dari tampilannya, jadi tanpa token penyimpan kedua
 * menimpa frasa pengelola pertama tanpa peringatan; dengan token, simpan dari tampilan basi ditolak 409 `FOLLOW_UP_SETTINGS_STALE` oleh layanan. P115-2: `acknowledgeRemovedDefaults` (≤ 30 butir @ ≤ 100 karakter)
 * = frasa berhenti BAWAAN yang admin sadar akan hilang; tanpanya penghapusan frasa bawaan ditolak 409 `FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED`. Keduanya BUKAN pengaturan: dipisahkan dari isi patch.
 */
const patch = z.object({
  expectedVersion: z.string().min(1).max(64),
  acknowledgeRemovedDefaults: z.array(z.string().max(100)).max(30).optional(),
  sendStartMinute: z.number().optional(), sendEndMinute: z.number().optional(), fu1OffsetMinutes: z.number().optional(),
  optOutPhrases: z.array(z.string().max(1000)).max(500).optional(),
}).strict();

/** Pengaturan follow-up beserta bawaan, batas, dan nilai tetap (izin `followup.manage` GLOBAL; Tahap 6 PR B2; ADR-0048). `settings.version` = token konkurensi untuk PATCH (P115-1). */
export const GET = apiFull(async ({ ctx }) => json(await getFollowUpSettingsView(ctx)));

/**
 * Ubah pengaturan (jam kirim, FU-1, kata opt-out). Teraudit oleh layanan B1 (before/after). Mengembalikan pengaturan yang berlaku DATAR beserta `version` baru (token untuk simpan berikutnya).
 * Urutan: flag → validasi tipe dasar (termasuk `expectedVersion` wajib) → izin → pekerjaan (ADR-0048 §2); pemeriksaan versi dan konfirmasi frasa bawaan terjadi di layanan, di dalam transaksi sesudah kunci baris.
 */
export const PATCH = apiFull(async ({ req, ctx }) => {
  await needFollowUp();
  const { expectedVersion, acknowledgeRemovedDefaults, ...fields } = await readJson(req, patch);
  const settings = await updateFollowUpSettings(ctx, fields, { expectedVersion, acknowledgeRemovedDefaults });
  return json({ ...settings, version: settingsVersion(settings) });
});
