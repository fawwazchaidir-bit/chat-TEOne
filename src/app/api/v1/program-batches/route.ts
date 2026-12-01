import { z } from "zod";
import { apiFull, parseQuery } from "@/lib/http";
import { listBatches } from "@/modules/program-cards";

const query = z.object({ kode: z.string().max(40).optional(), publish: z.enum(["draft", "terbit", "diarsipkan"]).optional(), q: z.string().max(80).optional() });
export const GET = apiFull(async ({ req, ctx }) => ({ items: await listBatches(ctx, parseQuery(req, query)) }));
