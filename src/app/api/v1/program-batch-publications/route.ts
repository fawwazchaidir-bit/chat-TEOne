import { z } from "zod";
import { apiFull, readJson } from "@/lib/http";
import { publishBatches } from "@/modules/program-cards";

const body = z.object({ ids: z.array(z.uuid()).min(1).max(500) }).strict();
export const POST = apiFull(async ({ req, ctx }) => publishBatches(ctx, (await readJson(req, body, 60_000)).ids));
