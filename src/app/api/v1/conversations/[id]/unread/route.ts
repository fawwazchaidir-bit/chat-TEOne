import { apiFull, idParam } from "@/lib/http";
import { markUnread } from "@/modules/inbox";

/** "Tandai belum dibaca" (preferensi pribadi pengguna; ADR-0035). */
export const POST = apiFull(async ({ ctx, params }) => markUnread(ctx, idParam(params)));
