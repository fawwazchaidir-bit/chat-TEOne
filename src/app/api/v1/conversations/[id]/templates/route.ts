import { apiFull, idParam } from "@/lib/http";
import { listSendableTemplates } from "@/modules/templates";

/** Template yang boleh dikirim pada percakapan ini (Tahap 6, ADR-0045). Flag `template_whatsapp` mati ⇒ 404 FEATURE_DISABLED. Penjaga sebenarnya tetap pemeriksaan saat kirim. */
export const GET = apiFull(async ({ ctx, params }) => listSendableTemplates(ctx, idParam(params)));
