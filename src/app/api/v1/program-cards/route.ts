import { z } from "zod";
import { apiFull, json, readJson } from "@/lib/http";
import { createCard, listCards } from "@/modules/program-cards";

const body = z.object({
  code: z.string().min(2).max(40), name: z.string().min(1).max(200), programType: z.enum(["TERJADWAL", "SESUAI_PERMINTAAN", "JOB_B2B"]),
  priceRule: z.enum(["LANGSUNG", "GERBANG_SYARAT", "TANPA_HARGA"]).nullable().default(null), codes: z.array(z.string().min(2).max(40)).max(20).optional(),
}).strict();
export const GET = apiFull(async ({ ctx }) => ({ items: await listCards(ctx) }));
export const POST = apiFull(async ({ req, ctx }) => json(await createCard(ctx, await readJson(req, body)), 201));
