/**
 * @tahap-4 Mesin keputusan untuk harness set uji (butir 14, B14-1): purpose `set_uji` + penimpaan model per keputusan.
 * Model = provider TIRUAN yang disuntikkan; semua data SINTETIS. Hasil = TERBUKTI SIMULASI (tidak ada panggilan ke penyedia nyata).
 * Yang dijaga: (1) `jawab`/`simulasi` TIDAK berubah (model agent tetap dipakai); (2) `set_uji` tercatat sebagai purpose sendiri di `ai_runs`;
 * (3) penimpaan model sampai ke penyedia DAN ke `ai_runs.requested_model`, termasuk panggilan perbaikan gaya; (4) penimpaan hanya sah untuk `set_uji` dan ID tidak sah
 * ditolak (bukan diam-diam jatuh ke model lain); (5) satu-satunya efek tulis = `ai_runs`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { getEnv, resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { buildContextFromTurns, loadAgentRuntime } from "@/modules/automation/ai-context";
import { decideReply, type DecideInput } from "@/modules/automation/ai-decide";
import { ownerQuery, resetDb } from "../helpers/db";
import { AGENT_CONFIG, world, type World } from "../helpers/ai-world";

const prev = { ...process.env };
beforeAll(() => { process.env.AI_REPLY_DELAY_MS = "300000"; });
afterAll(async () => { process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); delete process.env.AI_MONTHLY_BUDGET_USD; delete process.env.AI_UNKNOWN_RUN_COST_USD; resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const NOW = new Date("2026-12-03T03:00:00.000Z");
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 11, completionTokens: 7, totalTokens: 18, costUsd: 0.001 }, httpStatus: 200, latencyMs: 5 });
const jawab = (teks: string) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const MODEL_AGENT = "agent/model-agent";
const MODEL_BANDING = "banding/model-murah:free";

async function setup(agentModel?: string): Promise<{ x: World; rt: NonNullable<Awaited<ReturnType<typeof loadAgentRuntime>>>; ctx: Awaited<ReturnType<typeof buildContextFromTurns>> }> {
  // versi terbit tidak dapat diubah (trigger DB): model agent diisi saat versi masih draft, sebelum `world` menerbitkannya
  const x = await world(async (a, team) => { if (agentModel) await ownerQuery("update ai_agent_versions set config=$2 where id=$1", [a.versionId, JSON.stringify(AGENT_CONFIG(team, { model: agentModel }))]); });
  const rt = await loadAgentRuntime(x.agent.id, { target: "terbit", anyAgentStatus: true });
  expect(rt).toBeTruthy();
  const ctx = await buildContextFromTurns(rt!, [{ role: "user", content: "Apakah pelatihan KPK-CONTOH online?" }], NOW);
  return { x, rt: rt!, ctx };
}
const decide = (s: Awaited<ReturnType<typeof setup>>, provider: AiProvider, o: Partial<DecideInput>) => decideReply({ rt: s.rt, ctx: s.ctx, provider, now: NOW, purpose: "set_uji", ...o });

describe("@tahap-4 decideReply set_uji (butir 14 / B14-1): purpose sendiri + penimpaan model", () => {
  it("purpose set_uji dicatat di ai_runs sebagai 'set_uji' (bukan jawab/simulasi); tanpa penimpaan memakai model agent", async () => {
    const s = await setup(MODEL_AGENT);
    const p = prov(() => jawab("Pelatihan KPK-CONTOH berlangsung online lewat Zoom."));
    const d = await decide(s, p.provider, {});
    expect(d.kind).toBe("jawab");
    expect(p.seen).toHaveLength(1);
    expect(p.seen[0]!.model).toBe(MODEL_AGENT);
    const runs = await q("select purpose, requested_model, status, created_by from ai_runs");
    expect(runs).toEqual([{ purpose: "set_uji", requested_model: MODEL_AGENT, status: "ok", created_by: null }]);
  });

  it("penimpaan model: yang dikirim ke penyedia DAN yang dicatat sebagai requested_model = model penimpa; model agent tidak dipakai", async () => {
    const s = await setup(MODEL_AGENT);
    const p = prov(() => jawab("Pelatihan KPK-CONTOH berlangsung online lewat Zoom."));
    const d = await decide(s, p.provider, { model: MODEL_BANDING });
    expect(d.kind).toBe("jawab");
    expect(p.seen.map((r) => r.model)).toEqual([MODEL_BANDING]);
    expect((await q("select requested_model, purpose from ai_runs"))).toEqual([{ requested_model: MODEL_BANDING, purpose: "set_uji" }]);
  });

  it("panggilan perbaikan gaya memakai model penimpa yang SAMA (2 panggilan, 2 baris ai_runs set_uji, model sama)", async () => {
    const s = await setup(MODEL_AGENT);
    // jawaban pertama melanggar batas gaya (maks 2 kalimat; pelanggaran yang dapat diperbaiki) → SATU perbaikan; keduanya wajib memakai model penimpa
    const p = prov((_req, n) => jawab(n === 1 ? "Satu kalimat. Dua kalimat. Tiga kalimat." : "Dua kalimat saja. Boleh."));
    await decide(s, p.provider, { model: MODEL_BANDING });
    expect(p.seen).toHaveLength(2); // jawaban + SATU perbaikan gaya (bukan lolos kosong)
    expect(new Set(p.seen.map((r) => r.model))).toEqual(new Set([MODEL_BANDING]));
    const runs = await q("select requested_model, purpose from ai_runs");
    expect(runs).toHaveLength(p.seen.length);
    expect(new Set(runs.map((r) => `${r.purpose}|${r.requested_model}`))).toEqual(new Set([`set_uji|${MODEL_BANDING}`]));
  });

  it("penimpaan model HANYA sah untuk set_uji: jawab/simulasi + model ⇒ galat SEBELUM penyedia dipanggil; 0 baris ai_runs", async () => {
    const s = await setup(MODEL_AGENT);
    const p = prov(() => jawab("x"));
    for (const purpose of ["jawab", "simulasi"] as const) {
      await expect(decide(s, p.provider, { purpose, model: MODEL_BANDING }), purpose).rejects.toThrow(/hanya sah untuk purpose "set_uji"/);
    }
    expect(p.seen).toHaveLength(0);
    expect(await q("select 1 from ai_runs")).toHaveLength(0);
  });

  it("ID model penimpa tidak sah (kosong, spasi, karakter ilegal, terlalu panjang) ⇒ galat; BUKAN diam-diam jatuh ke model agent/bawaan; 0 panggilan", async () => {
    const s = await setup(MODEL_AGENT);
    const p = prov(() => jawab("x"));
    for (const bad of ["", "   ", "model dengan spasi", "model;drop", "m/".repeat(80), "<script>", "model\nbaris"]) {
      await expect(decide(s, p.provider, { model: bad }), JSON.stringify(bad)).rejects.toThrow(/ID model penimpa tidak sah/);
    }
    expect(p.seen).toHaveLength(0);
    expect(await q("select 1 from ai_runs")).toHaveLength(0);
  });

  it("paritas: jawab dan simulasi TANPA penimpaan tetap memakai model agent dan purpose masing-masing (tidak ada perubahan perilaku)", async () => {
    const s = await setup(MODEL_AGENT);
    for (const purpose of ["jawab", "simulasi"] as const) {
      const p = prov(() => jawab("Pelatihan KPK-CONTOH berlangsung online lewat Zoom."));
      const d = await decide(s, p.provider, { purpose });
      expect(d.kind, purpose).toBe("jawab");
      expect(p.seen[0]!.model, purpose).toBe(MODEL_AGENT);
    }
    expect((await q("select purpose, requested_model from ai_runs order by created_at")).map((r) => `${r.purpose}|${r.requested_model}`)).toEqual([`jawab|${MODEL_AGENT}`, `simulasi|${MODEL_AGENT}`]);
  });

  it("set_uji tidak punya efek tulis selain ai_runs: tabel percakapan, pesan, job, eskalasi, kill switch, audit tidak berubah (keputusan eskalasi dari model juga hanya data)", async () => {
    const s = await setup();
    const tables = ["conversations", "messages", "automation_jobs", "ai_escalations", "kill_switches", "audit_log", "ai_budget_trips"];
    const snap = async () => { const o: Record<string, string> = {}; for (const t of tables) o[t] = (await q(`select md5(coalesce(string_agg(x::text,'|' order by x::text),'')) h from "${t}" x`))[0]!.h as string; return o; };
    const before = await snap();
    const p = prov(() => ok(JSON.stringify({ keputusan: "eskalasi", alasan: "keluhan", ringkasan: "ringkasan uji" })));
    const d = await decide(s, p.provider, { model: MODEL_BANDING });
    expect(d.kind).toBe("tahan");
    expect(await snap()).toEqual(before);
    expect(await q("select purpose from ai_runs")).toEqual([{ purpose: "set_uji" }]);
  });

  it("anggaran bersama tetap berlaku untuk set_uji: batas habis ⇒ kind 'batas_biaya', penyedia tidak dipanggil (reservasi atomik yang sama dengan jawab)", async () => {
    const s = await setup();
    process.env.AI_MONTHLY_BUDGET_USD = "1"; process.env.AI_UNKNOWN_RUN_COST_USD = "0.05"; resetEnvCacheForTests();
    await ownerQuery("insert into ai_runs(purpose, environment, provider, requested_model, status, finished_at, cost_usd) values('jawab', $1, 'openrouter', 'm', 'ok', now(), 0.99)", [getEnv().APP_ENV]);
    const p = prov(() => jawab("x"));
    const counted: AiProvider = { ...p.provider, name: "openrouter" }; // provider `mock` tidak berbiaya; yang berbayar dihitung penjaga
    const d = await decide(s, counted, { model: MODEL_BANDING });
    expect(d.kind).toBe("batas_biaya");
    expect(p.seen).toHaveLength(0);
  });
});

describe("@tahap-4 decideReply set_uji (B14-3): jadwal di memori (offerRows) hanya untuk set_uji", () => {
  it("offerRows pada purpose jawab/simulasi ⇒ galat, 0 panggilan (jalur nyata dan simulator selalu membaca jadwal DB)", async () => {
    const s = await setup();
    const p = prov(() => jawab("x"));
    for (const purpose of ["jawab", "simulasi"] as const) await expect(decide(s, p.provider, { purpose, offerRows: [] })).rejects.toThrow(/hanya sah untuk purpose "set_uji"/);
    expect(p.seen).toHaveLength(0);
  });
  it("offerRows kosong pada set_uji: jadwal DB DIABAIKAN (tidak ada baris terbuka ⇒ tautan tidak dapat disisipkan ⇒ ditahan), tanpa menyentuh DB jadwal", async () => {
    const s = await setup();
    const p = prov(() => ok(JSON.stringify({ keputusan: "jawab", teks: "Silakan daftar lewat tautan berikut.", program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true })));
    const d = await decide(s, p.provider, { offerRows: [] });
    expect(d.kind).toBe("tahan");
  });
});
