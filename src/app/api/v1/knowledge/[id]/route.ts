import { z } from "zod";
import { apiFull, idParam, readJson } from "@/lib/http";
import { MAX_FILE_BYTES, MAX_TEXT_CHARS, getSource, updateSource } from "@/modules/knowledge";

const B64_MAX = Math.ceil((MAX_FILE_BYTES * 4) / 3) + 8;
const patch = z.object({ title: z.string().min(1).max(160).optional(), text: z.string().max(MAX_TEXT_CHARS * 2).optional(), fileName: z.string().max(200).optional(), fileBase64: z.string().max(B64_MAX).optional() }).strict();
export const GET = apiFull(async ({ ctx, params }) => getSource(ctx, idParam(params)));
export const PATCH = apiFull(async ({ req, ctx, params }) => updateSource(ctx, idParam(params), await readJson(req, patch, B64_MAX + MAX_TEXT_CHARS * 2 + 2_000)));
