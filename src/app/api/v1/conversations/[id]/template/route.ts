import { z } from "zod";
import { apiFull, idParam, json, readJson } from "@/lib/http";
import { sendTemplateToConversation } from "@/modules/inbox";

// Penerima TIDAK diterima dari klien (selalu dari percakapan di server). Nilai parameter diteruskan apa adanya ke validator server (tidak diubah/dipotong/diisi).
const body = z.object({
  templateId: z.string().uuid(),
  idempotencyKey: z.string().min(8).max(100),
  params: z.object({ header: z.array(z.string().max(2000)).max(10).optional(), body: z.array(z.string().max(2000)).max(30).optional() }).strict(),
}).strict();

/** Kirim template manual dari inbox (Tahap 6, ADR-0044). Kill switch tidak berlaku (manual); jendela layanan tidak disyaratkan. */
export const POST = apiFull(async ({ req, ctx, params }) => json(await sendTemplateToConversation(ctx, idParam(params), await readJson(req, body)), 200));
