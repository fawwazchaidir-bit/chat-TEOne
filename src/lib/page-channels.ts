import { isNull } from "drizzle-orm";
import { channels } from "@/db/schema";
import { getDb } from "@/db/client";
import type { Ctx } from "@/modules/shared/context";

/** Channel aktif (id + nama) di mana pengguna memegang SALAH SATU izin dalam `perms` — untuk pilihan di halaman Tahap 5 (tanpa mensyaratkan `channel.view`). */
export async function channelsWith(ctx: Ctx, perms: string[]) {
  const rows = await getDb().select({ id: channels.id, name: channels.name }).from(channels).where(isNull(channels.archivedAt)).orderBy(channels.createdAt);
  return rows.filter((c) => perms.some((p) => ctx.perms.can(p, c.id)));
}
