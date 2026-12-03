/**
 * @tahap-4 Simulator AI — pembatas pemakaian (ADR-0027; audit PR #39 temuan A-2) dan izin global (A-3): keputusan MURNI + bukti statis + keadaan awal editor izin.
 * Perilaku terhadap DB/provider ada di tests/integration/tahap4-simulator.test.ts. Hasil = TERBUKTI SIMULASI.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initialGrantState, isUsableGrant } from "@/components/grant-initial";
import { getEnv, resetEnvCacheForTests } from "@/lib/env";
import { evaluateSimulatorQuota } from "@/modules/ai-agents/simulator-quota";
import { PermissionSet } from "@/modules/roles-permissions/engine";
import { PERMISSION_META } from "@/modules/roles-permissions/registry";

const root = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");

describe("@tahap-4 simulator: evaluateSimulatorQuota (murni)", () => {
  const base = { usedToday: 0, dailyLimit: 40, knownUsd: 0, unknownRuns: 0, estimateUsd: 0.05, capUsd: 5 };
  it("jatah harian: boleh selama terpakai < jatah; tepat habis ⇒ 'harian'; jatah mengalahkan plafon bila keduanya terlampaui", () => {
    expect(evaluateSimulatorQuota(base)).toBeNull();
    expect(evaluateSimulatorQuota({ ...base, usedToday: 39 })).toBeNull();
    expect(evaluateSimulatorQuota({ ...base, usedToday: 40 })).toBe("harian");
    expect(evaluateSimulatorQuota({ ...base, usedToday: 41, knownUsd: 99 })).toBe("harian");
  });
  it("plafon bulanan: pemakaian + cadangan satu panggilan baru ≤ plafon; tepat di plafon masih lolos; sedikit di atas ditolak", () => {
    expect(evaluateSimulatorQuota({ ...base, knownUsd: 4.95 })).toBeNull(); // 4,95 + 0,05 = 5,00
    expect(evaluateSimulatorQuota({ ...base, knownUsd: 4.96 })).toBe("plafon_bulanan");
  });
  it("panggilan yang biayanya BELUM diketahui dihitung dengan perkiraan (bukan nol)", () => {
    expect(evaluateSimulatorQuota({ ...base, knownUsd: 4.7, unknownRuns: 5 })).toBeNull(); // 4,7 + 6×0,05 = 5,00 → tepat di plafon
    expect(evaluateSimulatorQuota({ ...base, knownUsd: 4.7, unknownRuns: 6 })).toBe("plafon_bulanan"); // 4,7 + 7×0,05 = 5,05
    expect(evaluateSimulatorQuota({ ...base, knownUsd: 0, unknownRuns: 100 })).toBe("plafon_bulanan"); // 101×0,05 = 5,05 > 5
  });
});

describe("@tahap-4 simulator: konfigurasi pembatas (env)", () => {
  const prev = { d: process.env.AI_SIMULATOR_DAILY_RUNS_PER_USER, s: process.env.AI_SIMULATOR_BUDGET_SHARE };
  afterEach(() => {
    if (prev.d === undefined) delete process.env.AI_SIMULATOR_DAILY_RUNS_PER_USER; else process.env.AI_SIMULATOR_DAILY_RUNS_PER_USER = prev.d;
    if (prev.s === undefined) delete process.env.AI_SIMULATOR_BUDGET_SHARE; else process.env.AI_SIMULATOR_BUDGET_SHARE = prev.s;
    resetEnvCacheForTests();
  });
  it("bawaan (ASUMSI): 40 panggilan model/pengguna/hari dan plafon 25% dari anggaran bulanan", () => {
    delete process.env.AI_SIMULATOR_DAILY_RUNS_PER_USER; delete process.env.AI_SIMULATOR_BUDGET_SHARE; resetEnvCacheForTests();
    expect(getEnv()).toMatchObject({ AI_SIMULATOR_DAILY_RUNS_PER_USER: 40, AI_SIMULATOR_BUDGET_SHARE: 0.25 });
  });
  it("nilai tidak sah ditolak saat memuat konfigurasi (tidak ada 'tanpa batas' lewat nilai 0 atau di atas 100%)", () => {
    for (const [k, v] of [["AI_SIMULATOR_DAILY_RUNS_PER_USER", "0"], ["AI_SIMULATOR_DAILY_RUNS_PER_USER", "501"], ["AI_SIMULATOR_DAILY_RUNS_PER_USER", "2.5"], ["AI_SIMULATOR_BUDGET_SHARE", "0"], ["AI_SIMULATOR_BUDGET_SHARE", "1.01"], ["AI_SIMULATOR_BUDGET_SHARE", "-1"]] as const) {
      delete process.env.AI_SIMULATOR_DAILY_RUNS_PER_USER; delete process.env.AI_SIMULATOR_BUDGET_SHARE;
      process.env[k] = v; resetEnvCacheForTests();
      expect(() => getEnv(), `${k}=${v}`).toThrow();
    }
  });
});

describe("@tahap-4 simulator: pembatas dipasang SEBELUM model dan tidak menyentuh penjaga biaya bersama (statis)", () => {
  const svc = strip(read("src/modules/ai-simulator/service.ts"));
  it("runSimulation: gate → validasi masukan → assertSimulatorQuota → baru memuat agent/memanggil model; jatah dibaca lagi untuk hasil", () => {
    const i = svc.indexOf("export async function runSimulation");
    const body = svc.slice(i);
    const order = ["await gate(ctx)", "cleanTurns(", "await assertSimulatorQuota(ctx.user.id", "await simulate("].map((m) => body.indexOf(m));
    expect(order.every((x) => x > -1), order.join()).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(svc.indexOf("loadAgentRuntime(")).toBeGreaterThan(svc.indexOf("async function simulate"));
    expect(svc.indexOf("decideReply(")).toBeGreaterThan(svc.indexOf("async function simulate"));
    expect(body).toMatch(/quota: await readSimulatorQuota\(ctx\.user\.id\)/);
  });
  it("pengguna pemicu dicatat pada ai_runs.created_by (purpose simulasi) — dan pipeline nyata TIDAK mengisinya", () => {
    expect(svc).toMatch(/purpose: "simulasi", createdBy: ctx\.user\.id/);
    const decide = strip(read("src/modules/automation/ai-decide.ts"));
    expect(decide).toMatch(/createdBy: i\.createdBy \?\? null/);
    expect(strip(read("src/modules/automation/ai-reply.ts"))).not.toMatch(/createdBy/);
  });
  it("hitungan: jatah harian memfilter purpose 'simulasi' + created_by + lingkungan + hari zona waktu bisnis; plafon memanggil readSpend dengan purpose 'simulasi'; penjaga biaya bersama TIDAK menyaring purpose", () => {
    const q = strip(read("src/modules/ai-agents/simulator-quota.ts"));
    expect(q).toMatch(/r\.purpose = 'simulasi'/);
    expect(q).toMatch(/r\.environment = \$\{env\}/);
    expect(q).toMatch(/r\.created_by = \$\{userId\}::uuid/);
    expect(q).toMatch(/date_trunc\('day', now\(\) at time zone \$\{tz\}\)/);
    expect(q).toMatch(/readSpend\(db, env, "simulasi"\)/);
    const budget = strip(read("src/modules/ai-agents/provider/budget.ts"));
    expect(budget).toMatch(/readSpend\(tx, f\.environment\)/); // reservasi: semua purpose
    expect(strip(read("src/modules/ai-agents/budget-trip.ts"))).toMatch(/readSpend\(tx, env\)/);
  });
  it("pembatas hanya MEMBACA: tanpa insert/update/delete, tanpa menyentuh ai_budget_trips/kill switch; galat 429 dengan kode SIMULATOR_QUOTA dan Retry-After", () => {
    const q = strip(read("src/modules/ai-agents/simulator-quota.ts"));
    expect(q).not.toMatch(/\.insert\(|\.update\(|\.delete\(|insert into|update ai_|delete from|tripBudget|killSwitch|engage/i);
    expect(q).toMatch(/new AppError\(429, "SIMULATOR_QUOTA"/);
    expect(q.match(/retryAfterSeconds/g)!.length).toBeGreaterThanOrEqual(2);
  });
  it("API dan UI: GET memuat jatah; halaman meneruskannya; panel menampilkan sisa jatah dan menonaktifkan tombol saat habis", () => {
    expect(strip(read("src/app/api/v1/ai-simulator/route.ts"))).toMatch(/quota: await getSimulatorQuota\(ctx\)/);
    expect(strip(read("src/app/(app)/simulator/page.tsx"))).toMatch(/getSimulatorQuota\(ctx\)[\s\S]*quota=\{/);
    const panel = read("src/components/simulator-panel.tsx");
    expect(panel).toContain('data-testid="sim-quota"');
    expect(panel).toMatch(/Jatah simulator hari ini habis/);
    expect(panel).toMatch(/Plafon simulator bulan ini tercapai/);
    expect((panel.match(/!!quota\.blocked/g) ?? []).length).toBeGreaterThanOrEqual(2); // tombol jalankan + ulangi
  });
});

describe("@tahap-4 simulator: izin GLOBAL (A-3)", () => {
  it("registri: `ai.simulator` tidak bercakupan channel; mesin izin hanya memberi akses untuk 'semua channel' tanpa penolakan", () => {
    expect(PERMISSION_META["ai.simulator"]!.channelScoped).toBe(false);
    const g = (scopeAll: boolean, ids: string[] = []) => ({ permission: "ai.simulator", scopeAll, channelIds: ids });
    expect(new PermissionSet(false, [g(true)]).can("ai.simulator")).toBe(true);
    expect(new PermissionSet(false, [g(false, ["c1"])]).can("ai.simulator")).toBe(false); // baris lama per channel: tidak memberi akses
    expect(new PermissionSet(false, [g(false, ["c1"])]).canAny("ai.simulator")).toBe(false); // menu tidak tampil untuk izin yang tidak berfungsi
    expect(new PermissionSet(false, [g(true)], [g(false, ["c1"])]).can("ai.simulator")).toBe(false); // penolakan (juga baris lama) mengalahkan peran
  });
  it("editor izin: baris lama 'per channel' pada izin yang kini global TIDAK ditampilkan sebagai diberikan (agar menyimpan ulang tidak memperluasnya menjadi semua channel); penolakan lama tetap tampil; izin per channel lain tak berubah", () => {
    const perms = [{ key: "ai.simulator", channelScoped: false }, { key: "agent.view", channelScoped: true }];
    const state = initialGrantState(perms, [
      { permission: "ai.simulator", scopeAll: false, channelIds: ["c1"] },
      { permission: "agent.view", scopeAll: false, channelIds: ["c1", "c2"] },
    ]);
    expect(state["ai.simulator"]).toEqual({ effect: "none", scopeAll: true, channelIds: [] });
    expect(state["agent.view"]).toEqual({ effect: "allow", scopeAll: false, channelIds: ["c1", "c2"] });
    const sah = initialGrantState(perms, [{ permission: "ai.simulator", scopeAll: true, channelIds: [] }]);
    expect(sah["ai.simulator"]).toEqual({ effect: "allow", scopeAll: true, channelIds: [] });
    const deny = initialGrantState(perms, [{ permission: "ai.simulator", effect: "deny", scopeAll: false, channelIds: ["c1"] }]);
    expect(deny["ai.simulator"]!.effect).toBe("deny");
    expect(isUsableGrant(perms[0]!, { permission: "ai.simulator", effect: "allow", scopeAll: false, channelIds: ["c1"] })).toBe(false);
    expect(isUsableGrant(perms[0]!, { permission: "ai.simulator", effect: "allow", scopeAll: true, channelIds: [] })).toBe(true);
  });
  it("editor memakai helper (bukan salinan logika) dan menghitung 'multi' dari baris yang masih bermakna", () => {
    const f = strip(read("src/components/admin-forms.tsx"));
    expect(f).toMatch(/useState<Record<string, GS>>\(\(\) => initialGrantState\(permissions, initial\)\)/);
    expect(f).toMatch(/initial\.filter\(\(x\) => isUsableGrant\(p, x\)\)\.length > 1/);
  });
});
