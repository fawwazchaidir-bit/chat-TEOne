import { apiFull, json } from "@/lib/http";
import { listFollowUpTeams } from "@/modules/follow-up";

/** Semua tim beserta kesiapan follow-up dan teks aktif FU-1/FU-2 (izin `followup.manage` GLOBAL; Tahap 6 PR B2; ADR-0048). Aktif dulu, urut nama. */
export const GET = apiFull(async ({ ctx }) => json({ items: await listFollowUpTeams(ctx) }));
