import { apiFull, idParam, json } from "@/lib/http";
import { getConversationFollowUp, needFollowUp } from "@/modules/follow-up";

/**
 * Status follow-up satu percakapan (Tahap 6 PR B2; ADR-0048): kendali (jeda/opt-out), tim, jadwal saat ini, dan riwayat. Hanya membaca; tanpa audit baca.
 * Gerbang flag `follow_up` lebih dulu (mati ⇒ 404 FEATURE_DISABLED, sebelum validasi id dan izin); izin = akses LIHAT percakapan, diperiksa di layanan.
 */
export const GET = apiFull(async ({ ctx, params }) => {
  await needFollowUp();
  return json(await getConversationFollowUp(ctx, idParam(params)));
});
