import { z } from "zod";
import { apiFull, readJson } from "@/lib/http";
import { importCard } from "@/modules/program-cards";

/** `dryRun` bawaan TRUE: tanpa menyebut `dryRun:false` secara eksplisit, tidak ada yang ditulis. */
const body = z.object({ fileName: z.string().max(200).optional(), text: z.string().min(1).max(300_000), dryRun: z.boolean().default(true) }).strict();
export const POST = apiFull(async ({ req, ctx }) => importCard(ctx, await readJson(req, body, 420_000)));
