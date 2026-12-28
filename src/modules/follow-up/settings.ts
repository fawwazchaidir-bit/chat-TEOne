/**
 * Pengaturan follow-up otomatis (Tahap 6 PR B1; ADR-0046, ADR-0047): jam kirim (D-59), waktu FU-1 (D-58), dan daftar kata opt-out (D-61).
 * Nilai bawaan = keputusan pemilik (constants.ts `DEFAULT_SETTINGS`) dan dapat diubah TANPA kode oleh pemegang izin `followup.manage`; setiap perubahan teraudit (before/after).
 * Zona waktu BUKAN pengaturan di sini: ia mengikuti `org_settings.timezone` (bawaan Asia/Jakarta) supaya hanya ada satu sumber kebenaran zona bisnis.
 *
 * Gerbang fungsi admin (pola G5-06 / PR A): flag `follow_up` mati ⇒ 404 FEATURE_DISABLED SEBELUM pemeriksaan izin (`needFollowUp`), lalu izin, lalu pekerjaan.
 * Pembacaan (`getFollowUpSettings`) tanpa gerbang: dipakai worker/penjadwal yang sudah memeriksa flag sendiri.
 */
import { eq } from "drizzle-orm";
import { followUpSettings, orgSettings } from "@/db/schema";
import { getDb, type Executor } from "@/db/client";
import { badRequest, forbidden } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import { requireFeature } from "@/modules/feature-flags";
import type { Ctx } from "@/modules/shared/context";
import { mapDbError } from "@/modules/shared/db-errors";
import { DEFAULT_SETTINGS, SEND_END_MARGIN_MIN } from "./constants";
import { normalizeForOptOut } from "./optout";

/** Gerbang flag fitur follow-up: mati ⇒ 404 FEATURE_DISABLED (sebelum izin). Dipakai semua fungsi admin follow-up (settings, texts, controls). */
export const needFollowUp = () => requireFeature("follow_up");

export type FollowUpSettings = { sendStartMinute: number; sendEndMinute: number; fu1OffsetMinutes: number; optOutPhrases: string[]; timezone: string };
/** Bagian yang boleh diubah admin. Zona waktu sengaja tidak termasuk (mengikuti Pengaturan Organisasi). */
export type FollowUpSettingsPatch = Partial<Pick<FollowUpSettings, "sendStartMinute" | "sendEndMinute" | "fu1OffsetMinutes" | "optOutPhrases">>;

/** Batas validasi (sama dengan CHECK `follow_up_settings_*` di database; database tetap penjaga terakhir). */
export const SETTINGS_LIMITS = {
  startMin: 0, startMax: 1439, endMin: 1, endMax: 1440,
  fu1Min: 15, fu1Max: 1320,
  phrasesMin: 1, phrasesMax: 30, phraseLenMin: 2, phraseLenMax: 40,
} as const;

const PATCHABLE = ["sendStartMinute", "sendEndMinute", "fu1OffsetMinutes", "optOutPhrases"] as const;
/** Frasa opt-out sesudah normalisasi: hanya huruf, angka, dan spasi tunggal (D-61: daftar sempit, dicocokkan terhadap SELURUH pesan, bukan substring). */
const PHRASE_RE = /^[\p{L}\p{N}]+(?: [\p{L}\p{N}]+)*$/u;
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

type SettingsRow = typeof followUpSettings.$inferSelect;
const toSettings = (row: SettingsRow | undefined, timezone: string): FollowUpSettings =>
  row
    ? { sendStartMinute: row.sendStartMinute, sendEndMinute: row.sendEndMinute, fu1OffsetMinutes: row.fu1OffsetMinutes, optOutPhrases: [...row.optOutPhrases], timezone }
    : { sendStartMinute: DEFAULT_SETTINGS.sendStartMinute, sendEndMinute: DEFAULT_SETTINGS.sendEndMinute, fu1OffsetMinutes: DEFAULT_SETTINGS.fu1OffsetMinutes, optOutPhrases: [...DEFAULT_SETTINGS.optOutPhrases], timezone };

async function readTimezone(ex: Executor): Promise<string> {
  const [o] = await ex.select({ timezone: orgSettings.timezone }).from(orgSettings).where(eq(orgSettings.id, 1));
  return o?.timezone ?? DEFAULT_SETTINGS.timezone;
}

/**
 * Pengaturan berlaku: baris `follow_up_settings` id = 1 (atau nilai bawaan bila belum ada) + zona waktu organisasi.
 * Baris belum ada = nilai bawaan yang SAMA dengan DEFAULT kolom, jadi menyalakan flag tidak memerlukan langkah penyemaian.
 */
export async function getFollowUpSettings(ex: Executor = getDb()): Promise<FollowUpSettings> {
  const [row] = await ex.select().from(followUpSettings).where(eq(followUpSettings.id, 1));
  return toSettings(row, await readTimezone(ex));
}

export type SettingsValidation = { ok: true; merged: FollowUpSettings } | { ok: false; problems: string[] };

/**
 * Validasi MURNI (tanpa DB/jam): menggabungkan `patch` ke `current` lalu memeriksa hasilnya. Mengembalikan SEMUA masalah sekaligus supaya admin tidak memperbaiki satu per satu.
 * Aturan: jam mulai 0–1439, akhir 1–1440, mulai < akhir, dan akhir − SEND_END_MARGIN_MIN > mulai (supaya masih ada slot sah, lihat timing.ts); offset FU-1 15–1320 menit;
 * frasa opt-out 1–30, tiap frasa 2–40 karakter sesudah normalisasi, unik, hanya huruf/angka/spasi. Frasa disimpan dalam bentuk TERNORMALISASI (huruf kecil) agar pencocokan deterministik.
 */
export function validateSettingsPatch(patch: FollowUpSettingsPatch, current: FollowUpSettings): SettingsValidation {
  const problems: string[] = [];
  const given = patch as Record<string, unknown>;
  let provided = 0;
  for (const k of Object.keys(given)) {
    if (given[k] === undefined) continue;
    if ((PATCHABLE as readonly string[]).includes(k)) provided++;
    else if (k === "timezone") problems.push("Zona waktu mengikuti Pengaturan Organisasi dan tidak dapat diubah di sini.");
    else problems.push(`Pengaturan tidak dikenal: ${k.slice(0, 40)}.`);
  }
  if (provided === 0 && problems.length === 0) problems.push("Tidak ada pengaturan yang diubah.");

  const merged: FollowUpSettings = { ...current, optOutPhrases: [...current.optOutPhrases] };
  let hoursTypeOk = true;
  if (patch.sendStartMinute !== undefined) {
    if (!isInt(patch.sendStartMinute) || patch.sendStartMinute < SETTINGS_LIMITS.startMin || patch.sendStartMinute > SETTINGS_LIMITS.startMax) {
      problems.push("Jam mulai kirim harus bilangan bulat 0–1439 (menit sejak 00.00).");
      hoursTypeOk = false;
    } else merged.sendStartMinute = patch.sendStartMinute;
  }
  if (patch.sendEndMinute !== undefined) {
    if (!isInt(patch.sendEndMinute) || patch.sendEndMinute < SETTINGS_LIMITS.endMin || patch.sendEndMinute > SETTINGS_LIMITS.endMax) {
      problems.push("Jam berakhir kirim harus bilangan bulat 1–1440 (menit sejak 00.00).");
      hoursTypeOk = false;
    } else merged.sendEndMinute = patch.sendEndMinute;
  }
  if (hoursTypeOk) {
    if (merged.sendStartMinute >= merged.sendEndMinute) problems.push("Jam mulai kirim harus lebih awal dari jam berakhir.");
    else if (merged.sendEndMinute - SEND_END_MARGIN_MIN <= merged.sendStartMinute) problems.push(`Rentang jam kirim terlalu pendek: harus lebih dari ${SEND_END_MARGIN_MIN} menit (margin keterlambatan worker).`);
  }
  if (patch.fu1OffsetMinutes !== undefined) {
    if (!isInt(patch.fu1OffsetMinutes) || patch.fu1OffsetMinutes < SETTINGS_LIMITS.fu1Min || patch.fu1OffsetMinutes > SETTINGS_LIMITS.fu1Max) {
      problems.push(`Waktu FU-1 harus bilangan bulat ${SETTINGS_LIMITS.fu1Min}–${SETTINGS_LIMITS.fu1Max} menit setelah pesan pelanggan.`);
    } else merged.fu1OffsetMinutes = patch.fu1OffsetMinutes;
  }
  if (patch.optOutPhrases !== undefined) {
    const raw: unknown = patch.optOutPhrases;
    if (!Array.isArray(raw)) problems.push("Daftar kata opt-out harus berupa daftar teks.");
    else if (raw.length < SETTINGS_LIMITS.phrasesMin || raw.length > SETTINGS_LIMITS.phrasesMax) {
      problems.push(`Daftar kata opt-out harus berisi ${SETTINGS_LIMITS.phrasesMin}–${SETTINGS_LIMITS.phrasesMax} frasa.`);
    } else {
      const seen = new Set<string>();
      const out: string[] = [];
      raw.forEach((p: unknown, i: number) => {
        const n = i + 1;
        if (typeof p !== "string") { problems.push(`Frasa opt-out ke-${n} bukan teks.`); return; }
        const norm = normalizeForOptOut(p);
        const len = [...norm].length;
        if (len < SETTINGS_LIMITS.phraseLenMin || len > SETTINGS_LIMITS.phraseLenMax) problems.push(`Frasa opt-out ke-${n} harus ${SETTINGS_LIMITS.phraseLenMin}–${SETTINGS_LIMITS.phraseLenMax} karakter.`);
        else if (!PHRASE_RE.test(norm)) problems.push(`Frasa opt-out ke-${n} hanya boleh berisi huruf, angka, dan spasi.`);
        else if (seen.has(norm)) problems.push(`Frasa opt-out ke-${n} kembar dengan frasa lain.`);
        else { seen.add(norm); out.push(norm); }
      });
      merged.optOutPhrases = out;
    }
  }
  return problems.length ? { ok: false, problems } : { ok: true, merged };
}

const valuesOf = (s: FollowUpSettings) => ({ sendStartMinute: s.sendStartMinute, sendEndMinute: s.sendEndMinute, fu1OffsetMinutes: s.fu1OffsetMinutes, optOutPhrases: s.optOutPhrases });
const changedKeys = (a: FollowUpSettings, b: FollowUpSettings): string[] => [
  ...(a.sendStartMinute !== b.sendStartMinute ? ["sendStartMinute"] : []),
  ...(a.sendEndMinute !== b.sendEndMinute ? ["sendEndMinute"] : []),
  ...(a.fu1OffsetMinutes !== b.fu1OffsetMinutes ? ["fu1OffsetMinutes"] : []),
  ...(a.optOutPhrases.join("\u0000") !== b.optOutPhrases.join("\u0000") ? ["optOutPhrases"] : []),
];

/**
 * Ubah pengaturan (pemegang izin `followup.manage`, GLOBAL). Urutan: flag (404 sebelum izin) → izin → transaksi (kunci baris singleton, gabung patch, validasi, tulis, audit).
 * Baris singleton dibuat dengan nilai bawaan bila belum ada; kunci baris membuat dua admin yang menyimpan serentak tidak saling menimpa diam-diam (yang kedua menggabung ke hasil yang pertama).
 * Patch tidak sah ⇒ 400 `FOLLOW_UP_SETTINGS_INVALID`. Tidak ada perubahan nyata ⇒ mengembalikan pengaturan berlaku tanpa menulis maupun mengaudit.
 * Penerapan (U-01; ADR-0048): waktu FU-1 dan batas akhir jam kirim (dikurangi margin) memengaruhi perhitungan jadwal BARU; jadwal yang sudah ada menyimpan pengaturan perencanaannya di `plan_snapshot`
 * (bukti/audit) dan waktu jatuh tempo langkahnya TIDAK dihitung ulang. Tetapi JAM KIRIM diperiksa ulang tepat sebelum kirim dengan pengaturan HIDUP (`runner.ts`: `getFollowUpSettings` lalu `isWithinSendHours`
 * di titik komit), jadi mengubah jam kirim juga memengaruhi langkah yang SUDAH terjadwal: menyempit ⇒ langkah di luar jam baru dilewati (`di_luar_jam_kirim`); melebar ⇒ langsung berlaku.
 * Frasa opt-out dibaca hidup pada setiap pesan pelanggan yang masuk.
 */
export async function updateFollowUpSettings(ctx: Ctx, patch: FollowUpSettingsPatch): Promise<FollowUpSettings> {
  await needFollowUp();
  if (!ctx.perms.can("followup.manage")) throw forbidden();
  try {
    return await getDb().transaction(async (tx) => {
      await tx.insert(followUpSettings).values({ id: 1 }).onConflictDoNothing();
      const [row] = await tx.select().from(followUpSettings).where(eq(followUpSettings.id, 1)).for("update");
      const before = toSettings(row, await readTimezone(tx));
      const v = validateSettingsPatch(patch, before);
      if (!v.ok) throw badRequest(`Pengaturan follow-up tidak sah: ${v.problems.join(" ")}`, { problems: v.problems }, "FOLLOW_UP_SETTINGS_INVALID");
      const changed = changedKeys(before, v.merged);
      if (changed.length === 0) return before;
      const after = v.merged;
      await tx.update(followUpSettings)
        .set({ sendStartMinute: after.sendStartMinute, sendEndMinute: after.sendEndMinute, fu1OffsetMinutes: after.fu1OffsetMinutes, optOutPhrases: after.optOutPhrases, updatedAt: new Date(), updatedBy: ctx.user.id })
        .where(eq(followUpSettings.id, 1));
      // Audit: nilai pengaturan saja (konfigurasi admin, bukan isi chat pelanggan).
      await writeAudit(tx, { ...auditFor(ctx), action: "follow_up_settings.updated", objectType: "follow_up_settings", objectId: "1", metadata: { before: valuesOf(before), after: valuesOf(after), changed } });
      return after;
    });
  } catch (e) {
    return mapDbError(e);
  }
}
