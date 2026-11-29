import { z } from "zod";
import { apiFull, parseQuery } from "@/lib/http";
import { exportCsv } from "@/modules/reports";

/** Ekspor CSV (izin `data.export`; teraudit; tanpa isi chat). */
export const GET = apiFull(async ({ req, ctx }) => {
  const q = parseQuery(req, z.object({ dataset: z.string().max(20), from: z.string().max(10).optional(), to: z.string().max(10).optional(), channelIds: z.string().max(400).optional() }));
  const out = await exportCsv(ctx, q.dataset, { from: q.from, to: q.to, channelIds: q.channelIds ? q.channelIds.split(",").filter(Boolean) : undefined });
  return new Response(out.csv, { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${out.filename}"`, "cache-control": "no-store", "x-export-rows": String(out.rows) } });
});
