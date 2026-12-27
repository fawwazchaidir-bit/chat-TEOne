import { apiFull, idParam } from "@/lib/http";
import { listChannelTemplates } from "@/modules/templates";

/** Daftar template WABA channel (status sinkron, dapat dikirim atau tidak beserta alasannya). Izin `template.view`/`template.sync`. */
export const GET = apiFull(async ({ ctx, params }) => listChannelTemplates(ctx, idParam(params)));
