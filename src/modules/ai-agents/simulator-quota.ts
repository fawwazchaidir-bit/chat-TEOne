/**
 * Pembatas simulator AI (Tahap 4 butir 13; ADR-0027; audit PR #39 temuan A-2).
 *
 * Masalah: anggaran AI dihitung GABUNGAN (D-09/D-29). Tanpa pembatas, simulator yang dipakai berlebihan dapat memicu batas biaya, dan batas biaya yang terbuka menghentikan
 * jawaban AI ke pelanggan sampai Super Admin membukanya. Dua lapis pembatas, keduanya diperiksa SEBELUM model dipanggil:
 *  1. Jatah per pengguna per hari: jumlah panggilan model (`ai_runs`, purpose `simulasi`, `created_by` = pengguna) sejak awal hari zona waktu bisnis.
 *  2. Plafon bulanan GABUNGAN simulator: pemakaian purpose `simulasi` bulan ini (biaya diketahui + perkiraan konservatif untuk yang belum diketahui) tidak boleh melewati
 *     `AI_SIMULATOR_BUDGET_SHARE` × `AI_MONTHLY_BUDGET_USD`. Ini yang menjamin simulator tidak pernah menghabiskan seluruh anggaran, berapa pun jumlah penggunanya.
 *
 * Jujur & terbatas: (a) hitungan dari `ai_runs` — pemeriksaan ini tidak atomik terhadap permintaan simulasi yang bersamaan dari orang yang sama, sehingga kelebihan sesaat paling
 * banyak sebesar jumlah permintaan yang berjalan bersamaan (tiap simulasi ≤ 2 panggilan); penjaga biaya bersama (atomik) tetap menjadi batas keras seluruh anggaran. (b) Provider `mock`
 * tidak berbiaya sehingga tidak mengisi plafon bulanan, tetapi tetap dihitung pada jatah harian. (c) Tidak membuka/menutup apa pun otomatis; tidak menyentuh `ai_budget_trips`.
 */
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { orgSettings } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { getEnv } from "@/lib/env";
import { budgetConfig, evaluateBudget, readSpend } from "./provider/budget";

export type SimulatorQuota = {
  daily: { limit: number; used: number; remaining: number; resetAt: string };
  monthly: { capUsd: number; share: number; spentUsd: number; unknownRuns: number; exhausted: boolean };
  blocked: null | "harian" | "plafon_bulanan";
};

/** Murni: apakah satu simulasi BARU boleh dimulai? (jatah harian dahulu, lalu plafon bulanan). */
export function evaluateSimulatorQuota(p: { usedToday: number; dailyLimit: number; knownUsd: number; unknownRuns: number; estimateUsd: number; capUsd: number }): "harian" | "plafon_bulanan" | null {
  if (p.usedToday >= p.dailyLimit) return "harian";
  // Plafon: `evaluateBudget` mencadangkan satu panggilan baru (+1 × perkiraan) — sama dengan penjaga biaya bersama, tetapi terhadap bagian simulator.
  if (!evaluateBudget({ knownUsd: p.knownUsd, unknownRuns: p.unknownRuns, estimateUsd: p.estimateUsd, limitUsd: p.capUsd }).allowed) return "plafon_bulanan";
  return null;
}

export const simulatorLimits = () => {
  const e = getEnv();
  const { limitUsd, estimateUsd } = budgetConfig();
  return { dailyLimit: e.AI_SIMULATOR_DAILY_RUNS_PER_USER, share: e.AI_SIMULATOR_BUDGET_SHARE, capUsd: limitUsd * e.AI_SIMULATOR_BUDGET_SHARE, estimateUsd };
};

/** Jatah dan plafon saat ini untuk satu pengguna. Hanya membaca. */
export async function readSimulatorQuota(userId: string): Promise<SimulatorQuota> {
  const db = getDb();
  const lim = simulatorLimits();
  const env = getEnv().APP_ENV;
  const [org] = await db.select({ tz: orgSettings.timezone }).from(orgSettings).where(eq(orgSettings.id, 1));
  const tz = org?.tz ?? "Asia/Jakarta";
  const res = await db.execute(sql`
    with d as (select (date_trunc('day', now() at time zone ${tz}) at time zone ${tz}) as s)
    select d.s + interval '1 day' as reset_at,
           (select count(*)::int from ai_runs r where r.purpose = 'simulasi' and r.environment = ${env} and r.created_by = ${userId}::uuid and r.created_at >= d.s) as used
    from d`);
  const row = res.rows[0] as { reset_at: Date; used: number };
  const spend = await readSpend(db, env, "simulasi");
  const used = Number(row.used);
  const blocked = evaluateSimulatorQuota({ usedToday: used, dailyLimit: lim.dailyLimit, knownUsd: spend.knownUsd, unknownRuns: spend.unknownRuns, estimateUsd: lim.estimateUsd, capUsd: lim.capUsd });
  return {
    daily: { limit: lim.dailyLimit, used, remaining: Math.max(0, lim.dailyLimit - used), resetAt: new Date(row.reset_at).toISOString() },
    monthly: { capUsd: lim.capUsd, share: lim.share, spentUsd: spend.knownUsd, unknownRuns: spend.unknownRuns, exhausted: blocked === "plafon_bulanan" },
    blocked,
  };
}

/** Melempar 429 `SIMULATOR_QUOTA` bila jatah/plafon terlampaui; mengembalikan keadaan jatah bila masih boleh. Dipanggil SEBELUM model apa pun. */
export async function assertSimulatorQuota(userId: string, now: Date = new Date()): Promise<SimulatorQuota> {
  const q = await readSimulatorQuota(userId);
  if (q.blocked === "harian") {
    const retry = Math.max(60, Math.ceil((new Date(q.daily.resetAt).getTime() - now.getTime()) / 1000));
    throw new AppError(429, "SIMULATOR_QUOTA", `Jatah simulator harian Anda habis (${q.daily.used} dari ${q.daily.limit} panggilan model). Jatah dihitung ulang besok; jawaban AI ke pelanggan tidak terpengaruh.`, { retryAfterSeconds: retry, kind: "harian" });
  }
  if (q.blocked === "plafon_bulanan") {
    throw new AppError(429, "SIMULATOR_QUOTA", `Plafon simulator bulan ini tercapai (maks. ${(q.monthly.share * 100).toFixed(0)}% dari anggaran AI bulanan, USD ${q.monthly.capUsd.toFixed(2)}), agar anggaran jawaban AI ke pelanggan tidak terpakai. Hubungi Super Admin bila perlu.`, { retryAfterSeconds: 3600, kind: "plafon_bulanan" });
  }
  return q;
}
