/**
 * Penjaga biaya (Tahap 4 butir 8; ADR-0019; D-09). Hanya akses DB + env (tidak mengimpor modul lain) agar tetap di dalam batas folder provider.
 *
 * Aturan:
 *  - Batas GABUNGAN staging + production (USD 20) dijaga di akun OpenRouter (keputusan pemilik 30 Nov 2026). Di sini aplikasi menegakkan batas yang SAMA
 *    untuk lingkungan ini sebelum provider dipanggil (lapis kedua), dan `runner.ts` menganggap penolakan kredit penyedia (402) sebagai batas tercapai.
 *  - Reservasi ATOMIK: kunci advisory transaksi + hitung pemakaian + catat baris `berjalan` dalam satu transaksi; panggilan paralel tidak dapat sama-sama
 *    lolos hanya karena belum ada yang selesai (baris `berjalan` dihitung dengan perkiraan konservatif).
 *  - Gagal-tertutup: catatan terbuka (`ai_budget_trips`) memblokir SEMUA panggilan di lingkungan ini sampai Super Admin menyelesaikannya, termasuk setelah
 *    bulan berganti. Tidak ada pemulihan otomatis.
 *  - Panggilan yang diblokir TIDAK pernah mencapai provider; dicatat sebagai baris `gagal` kategori `anggaran`.
 *  - Provider `mock` tidak berbiaya dan tidak dihitung.
 *  - Tidak ada batas biaya per percakapan (D-09).
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { aiBudgetTrips, aiRuns, orgSettings } from "@/db/schema";
import { getEnv } from "@/lib/env";

/** Panggilan gagal yang MUNGKIN sudah ditagih penyedia (permintaan sempat diproses): dihitung dengan perkiraan, bukan nol. */
export const POSSIBLY_BILLED_FAILURES = ["timeout", "jaringan", "respons_tidak_valid", "tanpa_isi"] as const;
const LOCK_NAME = "teone:ai_budget";

export type SpendSnapshot = { knownUsd: number; unknownRuns: number; periodStart: Date; periodEnd: Date; timezone: string };

/** Murni: apakah satu panggilan BARU boleh dicadangkan? `unknownRuns` = panggilan lain yang biayanya belum diketahui/sedang berjalan. */
export function evaluateBudget(p: { knownUsd: number; unknownRuns: number; estimateUsd: number; limitUsd: number }): { allowed: boolean; projectedUsd: number } {
  const projectedUsd = p.knownUsd + (p.unknownRuns + 1) * p.estimateUsd; // +1 = cadangan untuk panggilan ini
  return { allowed: projectedUsd <= p.limitUsd + 1e-9, projectedUsd };
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type Exec = Pick<Tx, "execute" | "select">;

/**
 * Pemakaian bulan berjalan (zona waktu bisnis dari `org_settings`) untuk lingkungan ini, dari `ai_runs`.
 * `purpose` (opsional) menyaring satu tujuan saja — dipakai plafon simulator (ADR-0027); penjaga biaya bersama TIDAK memakainya (menghitung semua tujuan).
 */
export async function readSpend(ex: Exec, environment: string, purpose?: string): Promise<SpendSnapshot> {
  const onlyPurpose = purpose ? sql`and r.purpose = ${purpose}` : sql``;
  const [org] = await ex.select({ tz: orgSettings.timezone }).from(orgSettings).where(eq(orgSettings.id, 1));
  const tz = org?.tz ?? "Asia/Jakarta";
  const billedFail = sql.join(POSSIBLY_BILLED_FAILURES.map((c) => sql`${c}`), sql`, `);
  const res = await ex.execute(sql`
    with p as (
      select (date_trunc('month', now() at time zone ${tz}) at time zone ${tz}) as s,
             ((date_trunc('month', now() at time zone ${tz}) + interval '1 month') at time zone ${tz}) as e
    )
    select p.s as period_start, p.e as period_end,
           coalesce(sum(r.cost_usd), 0)::text as known,
           (count(*) filter (where r.cost_usd is null and (r.status in ('berjalan','ok') or (r.status = 'gagal' and r.error_category in (${billedFail}))))::int) as unknown
    from p left join ai_runs r
      on r.environment = ${environment} and r.provider <> 'mock' and r.created_at >= p.s and r.created_at < p.e ${onlyPurpose}
    group by p.s, p.e`);
  const row = res.rows[0] as { period_start: Date; period_end: Date; known: string; unknown: number };
  return { knownUsd: Number(row.known), unknownRuns: Number(row.unknown), periodStart: new Date(row.period_start), periodEnd: new Date(row.period_end), timezone: tz };
}

export const budgetConfig = () => ({ limitUsd: getEnv().AI_MONTHLY_BUDGET_USD, estimateUsd: getEnv().AI_UNKNOWN_RUN_COST_USD });

export type RunFields = {
  purpose: string; environment: string; provider: string; requestedModel: string; agentId: string | null; agentVersionId: string | null;
  sourceVersions: unknown; promptChars: number; createdBy: string | null; redactions: unknown;
};
export type Reservation =
  | { kind: "reserved"; runId: string }
  | { kind: "blocked"; runId: string | null; reason: "batas_bulanan" | "penjaga_terbuka"; spend: SpendSnapshot | null };

/**
 * Mencadangkan satu panggilan. Berhasil ⇒ baris `berjalan` tercatat (DB menjamin ada jejak sebelum provider dipanggil). Diblokir ⇒ baris `gagal`/`anggaran`.
 * Melempar bila DB gagal (pemanggil memetakan ke kategori `pencatatan`: tanpa catatan tidak ada panggilan).
 */
export async function reserveRun(f: RunFields): Promise<Reservation> {
  const { limitUsd, estimateUsd } = budgetConfig();
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${LOCK_NAME}))`);
    const base = {
      purpose: f.purpose, environment: f.environment, provider: f.provider, requestedModel: f.requestedModel, agentId: f.agentId, agentVersionId: f.agentVersionId,
      sourceVersions: f.sourceVersions, promptChars: f.promptChars, createdBy: f.createdBy, redactions: f.redactions,
    };
    const blocked = async (reason: "batas_bulanan" | "penjaga_terbuka", spend: SpendSnapshot | null): Promise<Reservation> => {
      const [row] = await tx.insert(aiRuns).values({ ...base, status: "gagal", errorCategory: "anggaran", finishedAt: new Date(), latencyMs: 0 }).returning({ id: aiRuns.id });
      return { kind: "blocked", runId: row!.id, reason, spend };
    };
    const [open] = await tx.select({ id: aiBudgetTrips.id }).from(aiBudgetTrips).where(and(eq(aiBudgetTrips.environment, f.environment), isNull(aiBudgetTrips.resolvedAt))).limit(1);
    if (open) return blocked("penjaga_terbuka", null);
    const spend = f.provider === "mock" ? null : await readSpend(tx, f.environment);
    if (spend && !evaluateBudget({ knownUsd: spend.knownUsd, unknownRuns: spend.unknownRuns, estimateUsd, limitUsd }).allowed) return blocked("batas_bulanan", spend);
    const [row] = await tx.insert(aiRuns).values(base).returning({ id: aiRuns.id });
    return { kind: "reserved", runId: row!.id };
  });
}
