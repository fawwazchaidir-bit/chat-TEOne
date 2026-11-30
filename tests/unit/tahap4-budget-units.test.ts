/**
 * @tahap-4 Penjaga biaya (butir 8, ADR-0019): keputusan murni + sifat struktural kode (tanpa DB, tanpa jaringan).
 * Perilaku terhadap DB/provider ada di tests/integration/tahap4-budget.test.ts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluateBudget } from "@/modules/ai-agents/provider/budget";

const root = join(import.meta.dirname, "../..");
const src = (f: string) => readFileSync(join(root, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("@tahap-4 evaluateBudget (murni)", () => {
  const base = { knownUsd: 0, unknownRuns: 0, estimateUsd: 0.05, limitUsd: 20 };
  it("lolos selama pemakaian + cadangan (panggilan ini + panggilan belum diketahui) ≤ batas; tepat di batas masih lolos", () => {
    expect(evaluateBudget(base)).toEqual({ allowed: true, projectedUsd: 0.05 });
    expect(evaluateBudget({ ...base, knownUsd: 19.95 }).allowed).toBe(true); // 19,95 + 0,05 = 20,00
    expect(evaluateBudget({ ...base, knownUsd: 19.96 }).allowed).toBe(false);
  });
  it("panggilan yang biayanya belum diketahui/berjalan dihitung dengan perkiraan (bukan nol)", () => {
    expect(evaluateBudget({ ...base, knownUsd: 19.8, unknownRuns: 3 }).allowed).toBe(true); // 19,8 + 4×0,05 = 20,0 → tepat di batas
    expect(evaluateBudget({ ...base, knownUsd: 19.85, unknownRuns: 3 }).allowed).toBe(false); // 20,05 > 20
    expect(evaluateBudget({ ...base, knownUsd: 19.8, unknownRuns: 3 }).allowed).not.toBe(evaluateBudget({ ...base, knownUsd: 19.8, unknownRuns: 4 }).allowed); // satu panggilan berjalan lagi → ditolak
  });
  it("angka mengambang tidak membuat tepat-di-batas salah ditolak", () => {
    expect(evaluateBudget({ knownUsd: 0.1 + 0.2, unknownRuns: 0, estimateUsd: 0.7, limitUsd: 1 }).allowed).toBe(true); // 0,3 + 0,7 = 1,0000000000000002 di IEEE
  });
  it("batas terlampaui → ditolak; semakin banyak panggilan berjalan semakin cepat ditolak", () => {
    expect(evaluateBudget({ ...base, knownUsd: 20 }).allowed).toBe(false);
    expect(evaluateBudget({ ...base, knownUsd: 10, unknownRuns: 199 }).allowed).toBe(true); // 10 + 200×0,05 = 20
    expect(evaluateBudget({ ...base, knownUsd: 10, unknownRuns: 200 }).allowed).toBe(false);
  });
  it("tidak ada batas per percakapan: fungsi tidak menerima identitas percakapan (D-09)", () => {
    expect(evaluateBudget.length).toBe(1);
    expect(Object.keys(base).sort()).toEqual(["estimateUsd", "knownUsd", "limitUsd", "unknownRuns"]);
  });
});

describe("@tahap-4 penjaga biaya: sifat struktural kode", () => {
  const runner = src("src/modules/ai-agents/provider/runner.ts");
  it("runner: reservasi (reserveRun) mendahului provider.complete; jalur diblokir keluar SEBELUM provider; hanya satu pemanggilan provider", () => {
    const iReserve = runner.indexOf("reserveRun(");
    const iBlocked = runner.indexOf('gate.kind === "blocked"');
    const iReturn = runner.indexOf("return { runId: gate.runId", iBlocked);
    const iCall = runner.indexOf("provider.complete(");
    expect(iReserve).toBeGreaterThan(-1);
    expect(iBlocked).toBeGreaterThan(iReserve);
    expect(iReturn).toBeGreaterThan(iBlocked);
    expect(iCall).toBeGreaterThan(iReturn);
    expect(runner.match(/provider\.complete\(/g)).toHaveLength(1);
  });
  it("runner: penolakan kredit penyedia (kredit_habis) memicu tripBudget", () => {
    expect(runner).toMatch(/category === "kredit_habis"[\s\S]{0,120}tripBudget\("kredit_provider_habis"\)/);
  });
  it("reservasi: kunci advisory transaksi + catatan terbuka diperiksa + baris dicatat dalam transaksi yang sama", () => {
    const b = src("src/modules/ai-agents/provider/budget.ts");
    expect(b).toContain("pg_advisory_xact_lock");
    expect(b.indexOf("pg_advisory_xact_lock")).toBeLessThan(b.indexOf(".from(aiBudgetTrips)"));
    expect(b.indexOf("readSpend(tx")).toBeLessThan(b.indexOf("insert(aiRuns).values(base)"));
    expect(b).toMatch(/provider === "mock"/); // mock tidak berbiaya
  });
  it("tidak ada kode yang MELEPAS/menyelesaikan otomatis: budget & budget-trip tanpa penjadwal, tanpa melepas kill switch, tanpa mengubah catatan terbuka selain oleh Super Admin", () => {
    for (const f of ["src/modules/ai-agents/provider/budget.ts", "src/modules/ai-agents/budget-trip.ts"]) {
      const c = src(f);
      expect(c, f).not.toMatch(/setInterval|setTimeout|cron|schedule/i);
      expect(c, f).not.toMatch(/engaged\s*:\s*false|releasedAt|releasedBy|setKillSwitch|setChannelKillSwitch/);
    }
    const trip = src("src/modules/ai-agents/budget-trip.ts");
    expect(trip.match(/resolvedAt:\s*now/g)).toHaveLength(1); // satu-satunya penyelesaian = resolveTrip
    expect(trip.indexOf("resolvedAt: now")).toBeGreaterThan(trip.indexOf("export async function resolveTrip"));
    expect(trip).toMatch(/export async function resolveTrip[\s\S]{0,200}isSuperAdmin/);
    expect(trip).toMatch(/export async function acknowledgeTrip[\s\S]{0,200}isSuperAdmin/);
  });
  it("jalur kill switch SISTEM hanya menyalakan (tidak ada argumen engaged, tidak ada pelepasan)", () => {
    const ks = src("src/modules/kill-switch/index.ts");
    const fn = ks.slice(ks.indexOf("export async function engageKillSwitchBySystem"), ks.indexOf("export async function getEngagedKillSwitches"));
    expect(fn).toContain("engaged: true");
    expect(fn).not.toMatch(/engaged:\s*false|engaged:\s*engaged|releasedAt/);
  });
  it("eskalasi lewat mesin status AI (kontrak #4): setAiState ke 'off' alasan 'eskalasi', tidak menulis tabel percakapan langsung", () => {
    const trip = src("src/modules/ai-agents/budget-trip.ts");
    expect(trip).toMatch(/setAiState\(tx, c\.id, \{ to: "off", reason: "eskalasi" \}/);
    expect(trip).not.toMatch(/update\(conversations\)/);
  });
  it("budget-trip.ts hanya memakai dua fungsi status dari conversations-messages (setAiState, evaluateWindow) dan satu dari kill-switch — tanpa jalur kirim/outbox/Meta", () => {
    const code = readFileSync(join(root, "src/modules/ai-agents/budget-trip.ts"), "utf8");
    const named = (mod: string) => [...code.matchAll(new RegExp(`import \\{([^}]*)\\} from "${mod.replace(/[/]/g, "\\/")}"`, "g"))].flatMap((m) => m[1]!.split(",").map((x) => x.trim()).filter(Boolean)).sort();
    expect(named("@/modules/conversations-messages")).toEqual(["evaluateWindow", "setAiState"]);
    expect(named("@/modules/kill-switch")).toEqual(["engageKillSwitchBySystem"]);
    expect(code).not.toMatch(/sendOutbound|executeSend|dispatchOutbox|whatsapp-adapter|fetch\(/);
  });
  it("D-29: pemeriksaan batas balasan ada di titik komit job dan SEBELUM pesan dicatat", () => {
    const j = src("src/modules/automation/jobs.ts");
    const iRl = j.indexOf("evaluateReplyLimit(tx, conv.id)");
    const iIns = j.indexOf("tx.insert(messages)");
    expect(iRl).toBeGreaterThan(-1);
    expect(iIns).toBeGreaterThan(iRl);
    expect(j).toContain('cancel: "batas_balasan_ai"');
  });
});
