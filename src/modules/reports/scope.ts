/** Cakupan data laporan/ekspor: channel yang lolos IZIN (dan filter pengguna), ditambah data tanpa channel hanya bila izin berlaku di semua channel. */
import { sql, type SQL } from "drizzle-orm";
import { channels } from "@/db/schema";
import { getDb } from "@/db/client";
import { badRequest } from "@/lib/errors";
import type { Ctx } from "@/modules/shared/context";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type Scope = { channelIds: string[]; includeNoChannel: boolean };

/** Channel yang boleh dilihat untuk SEMUA izin dalam `perms` (irisan). `requested` mempersempit; id yang bukan miliknya diam-diam tidak ikut (tanpa membocorkan keberadaan). */
export async function resolveScope(ctx: Ctx, perms: string[], requested?: string[]): Promise<Scope> {
  const all = (await getDb().select({ id: channels.id }).from(channels)).map((c) => c.id);
  const permitted = all.filter((id) => perms.every((p) => ctx.perms.can(p, id)));
  const want = requested?.length ? new Set(requested.filter((r) => UUID.test(r))) : null;
  const channelIds = want ? permitted.filter((id) => want.has(id)) : permitted;
  return { channelIds, includeNoChannel: !want && perms.every((p) => ctx.perms.can(p)) };
}

export const inList = (col: SQL, ids: string[]): SQL => (ids.length ? sql`${col} IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})` : sql`false`);

export type Period = { from: string; to: string };
const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Periode inklusif dalam tanggal Asia/Jakarta → batas [mulai, akhir) sebagai timestamptz. Maks. 366 hari. */
export function periodBounds(p: Period): { from: string; to: string; start: SQL; end: SQL } {
  if (!validDate(p.from) || !validDate(p.to)) throw badRequest("Periode harus berformat YYYY-MM-DD.", undefined, "VALIDATION_ERROR");
  const days = (Date.parse(`${p.to}T00:00:00Z`) - Date.parse(`${p.from}T00:00:00Z`)) / 86_400_000;
  if (days < 0) throw badRequest("Tanggal akhir tidak boleh sebelum tanggal awal.", undefined, "VALIDATION_ERROR");
  if (days > 365) throw badRequest("Periode maksimal 366 hari.", undefined, "VALIDATION_ERROR");
  return { from: p.from, to: p.to, start: sql`((${p.from}::date)::timestamp AT TIME ZONE 'Asia/Jakarta')`, end: sql`((${p.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')` };
}

/** 30 hari terakhir (tanggal Jakarta) bila periode tidak diberikan. */
export async function defaultPeriod(): Promise<Period> {
  const [r] = (await getDb().execute(sql`SELECT ((now() AT TIME ZONE 'Asia/Jakarta')::date - 29)::text AS f, (now() AT TIME ZONE 'Asia/Jakarta')::date::text AS t`)).rows as { f: string; t: string }[];
  return { from: r!.f, to: r!.t };
}
