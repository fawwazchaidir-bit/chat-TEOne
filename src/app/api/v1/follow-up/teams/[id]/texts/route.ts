import { z } from "zod";
import { apiFull, json, readJson } from "@/lib/http";
import { listFollowUpTextVersions, needFollowUp, saveFollowUpText } from "@/modules/follow-up";

/** `step` bertipe angka apa pun: nilai di luar 1/2 dijawab layanan sebagai 400 FOLLOW_UP_STEP_INVALID (kode yang sama dengan B1). Isi teks dinilai layanan (kategori masalah, tanpa mengutip isi). */
const body = z.object({ step: z.number(), body: z.string().max(10_000) }).strict();

/**
 * Riwayat versi teks satu langkah satu tim (`?step=1|2`; paling banyak 20, terbaru dulu). Id tim dan langkah tidak divalidasi di route: gerbang flag lebih dulu, lalu layanan
 * menjawab 400 TEAM_INVALID / FOLLOW_UP_STEP_INVALID (Tahap 6 PR B2; ADR-0048).
 */
export const GET = apiFull(async ({ req, ctx, params }) => {
  await needFollowUp();
  return json({ items: await listFollowUpTextVersions(ctx, params.id ?? "", new URL(req.url).searchParams.get("step")) });
});

/** Simpan teks FU-1/FU-2 sebagai VERSI BARU (201). Audit oleh layanan B1 tanpa isi teks (hanya tim, langkah, nomor versi, panjang). */
export const POST = apiFull(async ({ req, ctx, params }) => {
  await needFollowUp();
  const b = await readJson(req, body);
  return json(await saveFollowUpText(ctx, { teamId: params.id ?? "", step: b.step, body: b.body }), 201);
});
