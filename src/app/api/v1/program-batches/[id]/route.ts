import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { deleteDraftBatch, updateBatch } from "@/modules/program-cards";

const cell = z.string().max(2000).nullable().optional();
const body = z.object({
  expectedVersion: z.number().int().min(1),
  batchCode: cell, program: cell, skema: cell, kota: cell, manualStatus: z.string().max(40).optional(), cutoff: cell, trainingDates: cell, durationText: cell, examDate: cell, examLocation: cell,
  method: cell, priceText: cell, dpText: cell, quotaText: cell, registrationUrl: cell, flyerRef: cell, internalNote: cell,
}).strict();
export const PATCH = apiFull(async ({ req, ctx, params }) => {
  const { expectedVersion, ...patch } = await readJson(req, body);
  return updateBatch(ctx, idParam(params), expectedVersion, patch);
});
export const DELETE = apiFull(async ({ ctx, params }) => deleteDraftBatch(ctx, idParam(params)));
