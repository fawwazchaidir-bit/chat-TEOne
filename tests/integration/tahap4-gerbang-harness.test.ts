/**
 * @tahap-4 Gerbang nama+kota D-48 — kriteria 7: opsi harness set uji `dataPelangganContoh` (ADR-0036 §9). Provider = TIRUAN; semua data SINTETIS (CONTOH). Hasil = TERBUKTI SIMULASI.
 * Dijaga: (1) opsi mengisi nama+kota sintetis yang SAMA sebagai data yang sudah diketahui di setiap butir; (2) opsi TERCATAT di ringkasan run (dan CLI: meta.json, audit, konsol);
 * (3) butir set uji tidak pernah terkena gerbang walau agent memiliki teks gerbang; (4) lembar/kunci tidak diubah (D-33); (5) tanpa opsi, perilaku lama tidak berubah.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { DATA_PELANGGAN_CONTOH, memoryStore, runTestset, type RunConfig } from "@/modules/ai-testset-run";
import type { BlindSheet } from "@/modules/ai-testset";
import { ownerQuery, resetDb } from "../helpers/db";
import { AGENT_CONFIG, world, type World } from "../helpers/ai-world";

const prev = { ...process.env };
beforeAll(() => { process.env.AI_REPLY_DELAY_MS = "300000"; });
afterAll(async () => { process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); delete process.env.AI_MONTHLY_BUDGET_USD; delete process.env.AI_UNKNOWN_RUN_COST_USD; resetEnvCacheForTests(); });

const SIM_NOW = new Date("2026-11-26T10:00:00+07:00");
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 11, completionTokens: 7, totalTokens: 18, costUsd: 0.001 }, httpStatus: 200, latencyMs: 1 });
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const sheetOf = (cases: BlindSheet["cases"]): BlindSheet => ({ format: "xlsx", sha256: "0".repeat(64), meta: { model: "", pengaturan: "", tanggalUji: "" }, alreadyAnswered: 0, warnings: [], cases, jadwalFiktif: null as never });
const C = (id: string, riwayat: string, pesan: string, row: number) => ({ id, paket: "NYATA" as const, riwayat, pesan, row });
const MODEL = "banding/model-a:free";
const cfgOf = (x: World, sheet: BlindSheet, o: Partial<RunConfig> = {}): RunConfig => ({ agentId: x.agent.id, target: "terbit", sheet, models: [MODEL], repeats: 1, now: SIM_NOW, maxUsd: 5, reserveUsd: 0, ...o });
const roomy = async () => ({ remainingUsd: 1000, openTrip: false });
const systemOf = (r: CompletionRequest) => r.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
const KE1 = "Halo Bapak/Ibu, perkenalkan saya Chelsea dari Admisi Trilogika Edutama, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?";
const gateWorld = () => world(async (a, team) => { await ownerQuery("update ai_agent_versions set config=$2 where id=$1", [a.versionId, JSON.stringify(AGENT_CONFIG(team, { teksTanyaNamaKota: KE1, teksTanyaNamaKotaUlang: "Mohon maaf, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?" }))]); });
const cases = () => [C("U-001", "(chat baru)", "Berapa harga KPK-CONTOH?", 3), C("U-002", "(chat baru)", "Kapan jadwal KPK-CONTOH?", 4)];

describe("@tahap-4 harness set uji D-48: opsi nama+kota sintetis", () => {
  it("opsi AKTIF: data sintetis bertanda CONTOH masuk ke blok DATA PELANGGAN setiap butir; tercatat di ringkasan run", async () => {
    const x = await world();
    const p = prov(() => jawab("Jadwal KPK-CONTOH tersedia. Apakah Pak Andi pengurus koperasi?", { nama_pelanggan: "Andi" }));
    const sum = await runTestset(cfgOf(x, sheetOf(cases()), { provider: p.provider, dataPelangganContoh: true }), { store: memoryStore(), headroom: roomy });
    expect(sum.stopped).toBe("selesai");
    expect(sum.dataPelangganContoh).toEqual({ nama: "Andi", kota: "Bandung", label: "CONTOH" });
    expect(DATA_PELANGGAN_CONTOH.label).toBe("CONTOH");
    expect(p.seen).toHaveLength(2);
    for (const r of p.seen) {
      expect(systemOf(r)).toContain("DATA PELANGGAN YANG SUDAH DIKETAHUI");
      expect(systemOf(r)).toContain('nama="Andi"');
      expect(systemOf(r)).toContain('kota="Bandung"');
      expect(systemOf(r)).not.toContain("belum ada. Belum diketahui");
    }
  });
  it("data yang SAMA di setiap butir (tidak berubah antar soal/ulangan/model)", async () => {
    const x = await world();
    const p = prov(() => jawab("Jadwal KPK-CONTOH tersedia. Ada yang lain?"));
    await runTestset(cfgOf(x, sheetOf(cases()), { provider: p.provider, dataPelangganContoh: true, models: [MODEL, "banding/model-b:free"], repeats: 2 }), { store: memoryStore(), headroom: roomy });
    expect(p.seen).toHaveLength(8);
    const blocks = new Set(p.seen.map((r) => systemOf(r).split("\n").find((l) => l.startsWith("DATA PELANGGAN YANG SUDAH DIKETAHUI"))));
    expect(blocks.size).toBe(1);
  });
  it("model yang menanyakan nama/kota pada butir berdata sintetis tetap ditahan guard (tanya_ulang) — data memang dianggap diketahui", async () => {
    const x = await world();
    const p = prov(() => jawab("Jadwal KPK-CONTOH tersedia. Boleh tahu nama Bapak/Ibu?"));
    const store = memoryStore();
    await runTestset(cfgOf(x, sheetOf([C("U-001", "(chat baru)", "Kapan jadwal KPK-CONTOH?", 3)]), { provider: p.provider, dataPelangganContoh: true }), { store, headroom: roomy });
    expect(p.seen).toHaveLength(2); // satu perbaikan
    expect(store.all()[0]!.kind).toBe("tahan");
  });
  it("opsi MATI (default): ringkasan mencatat null, prompt tanpa data pelanggan — perilaku lama tidak berubah", async () => {
    const x = await world();
    const p = prov(() => jawab("Jadwal KPK-CONTOH tersedia. Ada yang lain?"));
    const sum = await runTestset(cfgOf(x, sheetOf(cases()), { provider: p.provider }), { store: memoryStore(), headroom: roomy });
    expect(sum.dataPelangganContoh).toBeNull();
    for (const r of p.seen) expect(systemOf(r)).toContain("belum ada. Belum diketahui: nama, kota, kualifikasi");
  });
  it("butir set uji TIDAK terkena gerbang walau agent memiliki teks gerbang: jawaban model yang dikirim (bukan teks permintaan), baik dengan maupun tanpa opsi; prompt tanpa aturan GERBANG", async () => {
    const x = await gateWorld();
    for (const dataPelangganContoh of [false, true]) {
      const p = prov(() => jawab("Jadwal KPK-CONTOH tersedia. Apakah Bapak/Ibu pengurus koperasi?"));
      const store = memoryStore();
      await runTestset(cfgOf(x, sheetOf(cases()), { provider: p.provider, dataPelangganContoh }), { store, headroom: roomy });
      for (const rec of store.all()) {
        expect(rec.kind).toBe("jawab");
        expect(rec.jawaban).toBe("Jadwal KPK-CONTOH tersedia. Apakah Bapak/Ibu pengurus koperasi?");
        expect(rec.jawaban).not.toBe(KE1);
      }
      for (const r of p.seen) expect(systemOf(r)).not.toMatch(/GERBANG (NAMA\+KOTA|SELESAI)/);
      expect(p.seen).toHaveLength(2);
    }
  });
  it("lembar tidak diubah oleh opsi (D-33): objek soal identik sebelum dan sesudah run; tidak ada kolom/kunci baru", async () => {
    const x = await world();
    const sheet = sheetOf(cases());
    const snapshot = JSON.stringify(sheet);
    const p = prov(() => jawab("Jadwal KPK-CONTOH tersedia. Ada yang lain?"));
    await runTestset(cfgOf(x, sheet, { provider: p.provider, dataPelangganContoh: true }), { store: memoryStore(), headroom: roomy });
    expect(JSON.stringify(sheet)).toBe(snapshot);
  });
  it("CLI: opsi --data-pelanggan-contoh dicatat di konsol, meta.json (folder hasil tidak boleh tercampur), audit started, dan diteruskan ke runner (pemeriksaan statis)", () => {
    const src = readFileSync("scripts/ai-testset.ts", "utf8");
    expect(src).toContain('"--data-pelanggan-contoh"');
    expect(src).toMatch(/Opsi data pelanggan:/);
    expect(src).toMatch(/dataPelangganContoh: a\.dataPelangganContoh, galatBiayaUsd: 0/); // meta.json
    expect(src).toMatch(/ai_testset\.started[\s\S]{0,400}dataPelangganContoh: a\.dataPelangganContoh/); // audit
    expect(src).toMatch(/only: a\.only, dataPelangganContoh: a\.dataPelangganContoh/); // runner
    expect(src).toMatch(/\(prev\.dataPelangganContoh \?\? false\) !== a\.dataPelangganContoh/); // resume tidak boleh mencampur
  });
});
