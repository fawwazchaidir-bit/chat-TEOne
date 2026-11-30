import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { saveDraft } from "@/modules/ai-agents";

/** `baseSha` WAJIB ada (boleh null): sidik jari isi yang dibaca penyunting; berbeda → 409 BENTROK_VERSI. */
const body = z.object({ config: z.unknown(), baseSha: z.string().regex(/^[0-9a-f]{64}$/).nullable(), changeNote: z.string().max(300).optional() }).strict();
export const PUT = apiFull(async ({ req, ctx, params }) => saveDraft(ctx, idParam(params), await readJson(req, body, 80_000)));
