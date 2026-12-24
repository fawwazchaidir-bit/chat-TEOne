import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { getCard, updateCardDraft } from "@/modules/program-cards";

const patch = z.object({
  name: z.string().min(1).max(200).optional(), programType: z.enum(["TERJADWAL", "SESUAI_PERMINTAAN", "JOB_B2B"]).optional(),
  priceRule: z.enum(["LANGSUNG", "GERBANG_SYARAT", "TANPA_HARGA"]).nullable().optional(), reviewDueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  sourceText: z.string().max(300_000).nullable().optional(), sourceVersion: z.string().max(60).nullable().optional(), requirements: z.string().max(4000).nullable().optional(),
}).strict();
export const GET = apiFull(async ({ ctx, params }) => getCard(ctx, idParam(params)));
export const PATCH = apiFull(async ({ req, ctx, params }) => updateCardDraft(ctx, idParam(params), await readJson(req, patch, 420_000)));
