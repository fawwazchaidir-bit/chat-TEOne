import { apiFull, idParam, json } from "@/lib/http";
import { syncTemplates } from "@/modules/templates";

/** Sinkron MANUAL daftar template dari Meta (Tahap 6, ADR-0044). Izin `template.sync` pada channel; teraudit; tanpa percobaan ulang otomatis. */
export const POST = apiFull(async ({ ctx, params }) => json(await syncTemplates(ctx, idParam(params)), 200));
