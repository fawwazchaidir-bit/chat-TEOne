import { z } from "zod";
import { apiFull, readJson } from "@/lib/http";
import { importJadwal } from "@/modules/program-cards";

/** `dryRun` bawaan TRUE: tanpa menyebut `dryRun:false` secara eksplisit, tidak ada yang ditulis. `acceptPartial` bawaan FALSE: satu baris ditolak → tidak ada yang diterapkan. */
const body = z.object({ text: z.string().min(1).max(1_000_000), dryRun: z.boolean().default(true), acceptPartial: z.boolean().default(false) }).strict();
export const POST = apiFull(async ({ req, ctx }) => importJadwal(ctx, await readJson(req, body, 1_100_000)));
