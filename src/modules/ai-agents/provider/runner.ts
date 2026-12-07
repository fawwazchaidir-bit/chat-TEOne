/**
 * Pelari panggilan model: catat dulu (`ai_runs` berstatus `berjalan`), BARU memanggil penyedia, lalu selesaikan baris sekali (`ok`/`gagal`).
 * - Gagal mencatat ⇒ TIDAK ada panggilan (kategori `pencatatan`): tidak boleh ada biaya tanpa jejak.
 * - Proses mati setelah panggilan ⇒ baris tetap `berjalan` = biaya BELUM DIKETAHUI (penjaga biaya butir 8 menghitungnya konservatif).
 * - Tidak menyimpan isi prompt maupun jawaban (hanya jumlah karakter). Tidak ada percobaan ulang.
 * Minimisasi data (butir 9) selalu diterapkan DI SINI (tidak dapat dilewati pemanggil): telepon/email/alamat/identitas disamarkan dan riwayat dipangkas ke N pesan terakhir; hanya HITUNGAN yang dicatat.
 * Penjaga biaya (butir 8, ADR-0019): pencatatan = reservasi atomik terhadap batas bulanan (`budget.ts`). Diblokir ⇒ provider TIDAK dipanggil (baris `gagal`/`anggaran`)
 * dan `tripBudget` menghentikan AI. Penolakan kredit oleh penyedia (402 → `kredit_habis`) diperlakukan sebagai batas tercapai.
 */
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { aiRuns } from "@/db/schema";
import { tripBudget } from "../budget-trip";
import { POSSIBLY_BILLED_FAILURES, reserveRun } from "./budget";
import { getEnv } from "@/lib/env";
import { minimizeRequest } from "../privacy";
import { getProvider } from "./index";
import type { AiProvider, CompletionRequest, CompletionResult, ProviderErrorCategory } from "./types";

export type SourceVersionRef = { tipe: "kartu" | "knowledge"; id: string; versionNo: number };
export type RunInput = {
  purpose: "jawab" | "simulasi" | "set_uji" | "probe";
  request: CompletionRequest;
  agentId?: string | null;
  agentVersionId?: string | null;
  sourceVersions?: SourceVersionRef[];
  createdBy?: string | null;
  /** Hanya untuk tes/skrip; bawaan = `getProvider()` sesuai lingkungan. */
  provider?: AiProvider;
};
export type RunOutcome = { runId: string | null; result: CompletionResult };

const fail = (category: ProviderErrorCategory, detail: string): CompletionResult => ({ ok: false, category, httpStatus: null, detail, latencyMs: 0 });

export async function runCompletion(input: RunInput): Promise<RunOutcome> {
  const env = getEnv().APP_ENV;
  let provider: AiProvider;
  try { provider = input.provider ?? getProvider(); } catch (e) { return { runId: null, result: fail("konfigurasi", (e as Error).message.slice(0, 200)) }; }
  const { request, report } = minimizeRequest(input.request, { maxTurns: getEnv().AI_MAX_CONTEXT_TURNS });
  const promptChars = request.messages.reduce((n, m) => n + m.content.length, 0); // yang BENAR-BENAR dikirim, bukan masukan mentah
  const db = getDb();
  let runId: string;
  try {
    const gate = await reserveRun({
      purpose: input.purpose, environment: env, provider: provider.name, requestedModel: request.model.slice(0, 160), agentId: input.agentId ?? null,
      agentVersionId: input.agentVersionId ?? null, sourceVersions: input.sourceVersions ?? [], promptChars, createdBy: input.createdBy ?? null, redactions: report,
    });
    if (gate.kind === "blocked") {
      // Penyedia TIDAK dipanggil. Batas bulanan tercapai ⇒ hentikan AI (catatan terbuka sudah ada bila `penjaga_terbuka`).
      if (gate.reason === "batas_bulanan") { try { await tripBudget("batas_bulanan"); } catch { /* dicoba lagi pada panggilan berikutnya; panggilan ini tetap diblokir */ } }
      return { runId: gate.runId, result: fail("anggaran", gate.reason === "penjaga_terbuka" ? "AI dihentikan oleh penjaga biaya; menunggu Super Admin" : "Batas biaya bulanan tercapai; panggilan tidak dilakukan") };
    }
    runId = gate.runId;
  } catch {
    return { runId: null, result: fail("pencatatan", "Gagal mencatat pemakaian AI; panggilan tidak dilakukan") };
  }
  let result: CompletionResult;
  try { result = await provider.complete(request); } catch { result = { ok: false, category: "galat_internal", httpStatus: null, detail: "Adapter provider melempar galat tak terduga", latencyMs: 0 }; }
  try {
    const base = { finishedAt: new Date(), latencyMs: result.latencyMs };
    if (result.ok) {
      await db.update(aiRuns).set({
        ...base, status: "ok", servedModel: result.servedModel, servedProvider: result.servedProvider, httpStatus: result.httpStatus, requestRef: result.requestRef,
        promptTokens: result.usage.promptTokens, completionTokens: result.usage.completionTokens, totalTokens: result.usage.totalTokens,
        costUsd: result.usage.costUsd === null ? null : result.usage.costUsd.toFixed(6), responseChars: result.text.length,
      }).where(and(eq(aiRuns.id, runId), eq(aiRuns.status, "berjalan")));
    } else {
      // Jawaban kosong dari penyedia (`tanpa_isi`) tetap ditagih: pakai pemakaian yang dilaporkan agar token/biaya tercatat (bukan hilang diam-diam).
      const u = result.usage;
      await db.update(aiRuns).set({
        ...base, status: "gagal", errorCategory: result.category, httpStatus: result.httpStatus,
        ...(u ? {
          servedModel: result.servedModel ?? null, servedProvider: result.servedProvider ?? null, requestRef: result.requestRef ?? null,
          promptTokens: u.promptTokens, completionTokens: u.completionTokens, totalTokens: u.totalTokens, costUsd: u.costUsd === null ? null : u.costUsd.toFixed(6), responseChars: 0,
        } : {}),
      }).where(and(eq(aiRuns.id, runId), eq(aiRuns.status, "berjalan")));
    }
  } catch {
    // Baris tetap `berjalan` (konservatif untuk biaya). Hasil tetap dikembalikan agar jawaban yang sudah dibayar tidak hilang; pemanggil melihat runId untuk telusur.
  }
  if (!result.ok && result.category === "kredit_habis") { try { await tripBudget("kredit_provider_habis"); } catch { /* panggilan berikutnya dicoba lagi */ } }
  return { runId, result };
}

export type RunSummary = { total: number; ok: number; gagal: number; berjalan: number; costUsdKnown: number; costUnknownRuns: number; promptTokens: number; completionTokens: number };

/** Ringkasan pemakaian pada rentang waktu [from, to). `costUnknownRuns` = panggilan ok tanpa data biaya + panggilan `berjalan`/gagal-setelah-terkirim yang biayanya belum diketahui. */
export async function summarizeRuns(from: Date, to: Date, opts: { environment?: string } = {}): Promise<RunSummary> {
  const conds = [gte(aiRuns.createdAt, from), lt(aiRuns.createdAt, to), ...(opts.environment ? [eq(aiRuns.environment, opts.environment)] : [])];
  const [r] = await getDb().select({
    total: sql<number>`count(*)::int`,
    ok: sql<number>`count(*) filter (where ${aiRuns.status} = 'ok')::int`,
    gagal: sql<number>`count(*) filter (where ${aiRuns.status} = 'gagal')::int`,
    berjalan: sql<number>`count(*) filter (where ${aiRuns.status} = 'berjalan')::int`,
    costKnown: sql<string>`coalesce(sum(${aiRuns.costUsd}), 0)::text`,
    costUnknown: sql<number>`count(*) filter (where ${aiRuns.costUsd} is null and (${aiRuns.status} in ('berjalan','ok') or (${aiRuns.status} = 'gagal' and ${aiRuns.errorCategory} in (${sql.join(POSSIBLY_BILLED_FAILURES.map((c) => sql`${c}`), sql`, `)}))))::int`,
    pt: sql<number>`coalesce(sum(${aiRuns.promptTokens}), 0)::int`,
    ct: sql<number>`coalesce(sum(${aiRuns.completionTokens}), 0)::int`,
  }).from(aiRuns).where(and(...conds));
  return { total: r!.total, ok: r!.ok, gagal: r!.gagal, berjalan: r!.berjalan, costUsdKnown: Number(r!.costKnown), costUnknownRuns: r!.costUnknown, promptTokens: r!.pt, completionTokens: r!.ct };
}
