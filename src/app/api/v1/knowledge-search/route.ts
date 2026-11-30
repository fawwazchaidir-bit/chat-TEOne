import { z } from "zod";
import { apiFull, parseQuery } from "@/lib/http";
import { testSearch } from "@/modules/knowledge";

const query = z.object({ agentId: z.uuid(), q: z.string().min(1).max(300) });
/** Uji pencarian untuk pengelola: apa yang AKAN ditemukan agent itu (akses dua arah). Bukan jalur AI. */
export const GET = apiFull(async ({ req, ctx }) => { const p = parseQuery(req, query); return { hits: await testSearch(ctx, p.agentId, p.q) }; });
