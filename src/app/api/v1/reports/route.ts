import { z } from "zod";
import { apiFull, parseQuery } from "@/lib/http";
import { getReport } from "@/modules/reports";

const reportQuery = z.object({ from: z.string().max(10).optional(), to: z.string().max(10).optional(), channelIds: z.string().max(400).optional() });
export const GET = apiFull(async ({ req, ctx }) => {
  const q = parseQuery(req, reportQuery);
  return getReport(ctx, { from: q.from, to: q.to, channelIds: q.channelIds ? q.channelIds.split(",").filter(Boolean) : undefined });
});
