import { z } from "zod";
import { apiFull, json, parseQuery, readJson } from "@/lib/http";
import { MAX_FILE_BYTES, MAX_TEXT_CHARS, createSource, listSources } from "@/modules/knowledge";

const B64_MAX = Math.ceil((MAX_FILE_BYTES * 4) / 3) + 8;
const body = z.object({
  title: z.string().min(1).max(160), scope: z.enum(["shared", "agent"]), ownerAgentId: z.uuid().nullable().optional(), kind: z.enum(["teks", "txt", "pdf", "docx"]),
  text: z.string().max(MAX_TEXT_CHARS * 2).optional(), fileName: z.string().max(200).optional(), fileBase64: z.string().max(B64_MAX).optional(),
}).strict();
const query = z.object({ status: z.enum(["draft", "diproses", "siap_ditinjau", "aktif", "gagal", "diarsipkan"]).optional(), scope: z.enum(["shared", "agent"]).optional(), q: z.string().max(100).optional() });
export const GET = apiFull(async ({ req, ctx }) => ({ items: await listSources(ctx, parseQuery(req, query)) }));
/** Kegagalan memproses berkas BUKAN galat HTTP: sumber tetap dibuat berstatus `gagal` beserta kategorinya (201). */
export const POST = apiFull(async ({ req, ctx }) => json(await createSource(ctx, await readJson(req, body, B64_MAX + MAX_TEXT_CHARS * 2 + 2_000)), 201));
