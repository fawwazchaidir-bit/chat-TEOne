import { z } from "zod";
import { apiFull, idParam, json, readJson } from "@/lib/http";
import { addOption } from "@/modules/pipelines";

export const POST = apiFull(async ({ req, ctx, params }) => json(await addOption(ctx, idParam(params), await readJson(req, z.object({ kind: z.enum(["alasan_gagal", "kategori_keluhan"]), name: z.string().max(200) }))), 201));
