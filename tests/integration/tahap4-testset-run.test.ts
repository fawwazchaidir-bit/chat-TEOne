/**
 * @tahap-4 Runner harness set uji (butir 14, B14-3): lembar buta → keputusan lewat `decideReply` (purpose set_uji) → catatan hasil. Provider = TIRUAN yang disuntikkan; semua data SINTETIS.
 * Hasil = TERBUKTI SIMULASI (tidak ada panggilan ke penyedia nyata). Dijaga: (1) jadwal FIKTIF dari lembar dipakai untuk konteks DAN penjaga keluaran tanpa menulis `program_batches`,
 * paket NYATA memakai jadwal DB; (2) kolom Riwayat dilampirkan sebagai catatan konteks (bukan giliran karangan); (3) model × ulangan × soal, model penimpa sampai ke provider;
 * (4) resume tanpa panggilan ulang; (5) pengaman anggaran: maks USD harness, cadangan anggaran bersama, penjaga terbuka, batas_biaya; (6) tidak ada efek selain `ai_runs`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { memoryStore, runTestset, withHistoryNote, type RunConfig } from "@/modules/ai-testset-run";
import type { BlindSheet } from "@/modules/ai-testset";
import { ownerQuery, resetDb } from "../helpers/db";
import { URL_PENDAFTARAN, reviseBatch, world, type World } from "../helpers/ai-world";

const prev = { ...process.env };
beforeAll(() => { process.env.AI_REPLY_DELAY_MS = "300000"; });
afterAll(async () => { process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); delete process.env.AI_MONTHLY_BUDGET_USD; delete process.env.AI_UNKNOWN_RUN_COST_USD; resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const SIM_NOW = new Date("2026-11-26T10:00:00+07:00");
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 11, completionTokens: 7, totalTokens: 18, costUsd: 0.001 }, httpStatus: 200, latencyMs: 5 } as CompletionResult);
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult, name: "mock" | "openrouter" = "mock") {
  const seen: CompletionRequest[] = [];
  const base: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider: { ...base, name } as AiProvider, seen };
}
const FIKTIF_URL = "https://contoh.invalid/fiktif-kpk-jan";
const sheetOf = (cases: BlindSheet["cases"]): BlindSheet => ({
  format: "xlsx", sha256: "0".repeat(64), meta: { model: "", pengaturan: "", tanggalUji: "" }, alreadyAnswered: 0, warnings: [], cases,
  jadwalFiktif: {
    header: ["Kode_baris", "Kode_program", "Status", "Diklat", "Uji_kompetensi", "Harga", "DP", "Cut_off_pendaftaran", "Link"],
    rows: [
      { Kode_baris: "KPK-F1", Kode_program: "KPK-CONTOH", Status: "Buka", Diklat: "CONTOH 18-19 Jan 2027", Uji_kompetensi: "CONTOH", Harga: "Rp1.111.000", DP: "", Cut_off_pendaftaran: "2027-01-12", Link: FIKTIF_URL },
      { Kode_baris: "KPK-F0", Kode_program: "KPK-CONTOH", Status: "Belum ada jadwal", Diklat: "—", Uji_kompetensi: "—", Harga: "—", DP: "—", Cut_off_pendaftaran: "—", Link: "—" },
    ],
  },
});
const C = (id: string, paket: "NYATA" | "FIKTIF", riwayat: string, pesan: string, row: number) => ({ id, paket, riwayat, pesan, row });
const MODEL_A = "banding/model-a:free";
const MODEL_B = "banding/model-b:free";
const cfgOf = (x: World, sheet: BlindSheet, o: Partial<RunConfig> = {}): RunConfig => ({ agentId: x.agent.id, target: "terbit", sheet, models: [MODEL_A], repeats: 1, now: SIM_NOW, maxUsd: 5, reserveUsd: 0, ...o });
const roomy = async () => ({ remainingUsd: 1000, openTrip: false });
const systemOf = (r: CompletionRequest) => r.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");

describe("@tahap-4 runner set uji (B14-3): jadwal FIKTIF vs NYATA, riwayat, ulangan, resume", () => {
  it("FIKTIF: konteks dan penjaga memakai jadwal lembar (tautan resmi baris FIKTIF, bukan DB); NYATA: jadwal DB; program_batches tidak berubah", async () => {
    const x = await world();
    const before = await q("select id, version, kode, batch_code, registration_url from program_batches order by id");
    const p = prov((_r, n) => jawab("Silakan daftar lewat tautan berikut.", n === 1 ? { program: "KPK-CONTOH", kode_batch: "KPK-F1", sertakan_tautan: true } : { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true }));
    const store = memoryStore();
    const sheet = sheetOf([C("T-001", "FIKTIF", "(chat baru)", "Mau daftar KPK-CONTOH", 3), C("U-001", "NYATA", "(chat baru)", "Mau daftar KPK-CONTOH", 4)]);
    const sum = await runTestset(cfgOf(x, sheet, { provider: p.provider }), { store, headroom: roomy });
    expect(sum.stopped).toBe("selesai");
    expect(p.seen).toHaveLength(2);
    expect(systemOf(p.seen[0]!)).toContain("KPK-F1");
    expect(systemOf(p.seen[0]!)).not.toContain("B-1");
    expect(systemOf(p.seen[1]!)).toContain("B-1");
    expect(systemOf(p.seen[1]!)).not.toContain("KPK-F1");
    const [fik, nyata] = [store.all().find((r) => r.id === "T-001")!, store.all().find((r) => r.id === "U-001")!];
    expect(fik).toMatchObject({ kind: "jawab", aksi: "JAWAB+TAUTAN", paket: "FIKTIF", model: MODEL_A, ulangan: 1 });
    expect(fik.jawaban).toContain(FIKTIF_URL);
    expect(fik.jawaban).not.toContain(URL_PENDAFTARAN);
    expect(nyata).toMatchObject({ kind: "jawab", aksi: "JAWAB+TAUTAN", paket: "NYATA" });
    expect(nyata.jawaban).toContain(URL_PENDAFTARAN);
    expect(fik.flags).toEqual([]);
    expect(await q("select id, version, kode, batch_code, registration_url from program_batches order by id")).toEqual(before);
  });

  it("belumDataNyata: true bila jadwal DB hanya baris CONTOH (is_sample) atau kosong; false bila ada baris non-CONTOH — agar laporan jujur 'belum data nyata' (J0-08)", async () => {
    const x = await world();
    const p = prov(() => jawab("Baik."));
    const sheet = sheetOf([C("A", "NYATA", "(chat baru)", "Halo", 3)]);
    const s1 = await runTestset(cfgOf(x, sheet, { provider: p.provider }), { store: memoryStore(), headroom: roomy });
    expect(s1).toMatchObject({ belumDataNyata: false, nyataBarisTerbuka: 1 });
    await reviseBatch("is_sample = true");
    const s2 = await runTestset(cfgOf(x, sheet, { provider: p.provider }), { store: memoryStore(), headroom: roomy });
    expect(s2).toMatchObject({ belumDataNyata: true, nyataBarisTerbuka: 1 });
    await reviseBatch("manual_status='tutup'");
    const s3 = await runTestset(cfgOf(x, sheet, { provider: p.provider }), { store: memoryStore(), headroom: roomy });
    expect(s3).toMatchObject({ belumDataNyata: true, nyataBarisTerbuka: 0 });
  });

  it("FIKTIF: jawaban yang menyebut KODE BATCH milik DB (bukan jadwal lembar) ditahan penjaga — jadwal DB tidak bocor ke paket FIKTIF", async () => {
    const x = await world();
    const p = prov(() => jawab("Silakan daftar lewat tautan berikut.", { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true }));
    const store = memoryStore();
    await runTestset(cfgOf(x, sheetOf([C("T-002", "FIKTIF", "(chat baru)", "Mau daftar", 3)]), { provider: p.provider }), { store, headroom: roomy });
    const r = store.all()[0]!;
    expect(r.kind).toBe("tahan");
    expect(r.aksi).toBe("TAHAN_SISTEM");
    expect(r.jawaban).not.toContain(URL_PENDAFTARAN);
  });

  it("Riwayat dilampirkan sebagai catatan konteks (DATA) pada system prompt; '(chat baru)' tidak menambah apa pun; pesan pelanggan tetap satu giliran", async () => {
    const x = await world();
    const p = prov(() => jawab("Baik, saya bantu."));
    const sheet = sheetOf([C("T-010", "FIKTIF", "Sudah dapat brief SE", "Oke mau daftar", 3), C("T-011", "FIKTIF", "(chat baru)", "Halo kak", 4)]);
    await runTestset(cfgOf(x, sheet, { provider: p.provider }), { store: memoryStore(), headroom: roomy });
    expect(systemOf(p.seen[0]!)).toContain("CATATAN KONTEKS");
    expect(systemOf(p.seen[0]!)).toContain("Sudah dapat brief SE");
    expect(systemOf(p.seen[1]!)).not.toContain("CATATAN KONTEKS");
    for (const r of p.seen) expect(r.messages.filter((m) => m.role === "user").map((m) => m.content)).toHaveLength(1);
    expect(withHistoryNote("S", "  (Chat baru) ")).toBe("S");
    expect(withHistoryNote("S", "")).toBe("S");
  });

  it("model × ulangan × soal: tiap kombinasi satu keputusan; model penimpa sampai ke provider dan ai_runs (purpose set_uji); biaya diketahui terhitung", async () => {
    const x = await world();
    const p = prov(() => jawab("Baik, saya bantu."));
    const store = memoryStore();
    const sheet = sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo kak", 3), C("B", "FIKTIF", "(chat baru)", "Kantornya di mana?", 4)]);
    const sum = await runTestset(cfgOf(x, sheet, { provider: p.provider, models: [MODEL_A, MODEL_B], repeats: 3 }), { store, headroom: roomy });
    expect(sum).toMatchObject({ stopped: "selesai", expected: 12, dijalankan: 12, dilewatiResume: 0 });
    expect(store.all()).toHaveLength(12);
    expect(new Set(store.all().map((r) => r.key)).size).toBe(12);
    expect(p.seen.filter((r) => r.model === MODEL_A)).toHaveLength(6);
    expect(p.seen.filter((r) => r.model === MODEL_B)).toHaveLength(6);
    const runs = await q("select purpose, requested_model from ai_runs");
    expect(runs).toHaveLength(12);
    expect(new Set(runs.map((r) => r.purpose))).toEqual(new Set(["set_uji"]));
    expect(new Set(runs.map((r) => r.requested_model))).toEqual(new Set([MODEL_A, MODEL_B]));
    // urutan: ulangan 1 selesai untuk SEMUA model sebelum ulangan 2 (bila anggaran habis, cakupan antar model tetap sebanding)
    const order = store.all().map((r) => r.ulangan);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("resume: hasil yang sudah ada dilewati TANPA panggilan model; lanjutan hanya mengerjakan sisanya", async () => {
    const x = await world();
    const p1 = prov(() => jawab("Baik."));
    const store = memoryStore();
    const sheet = sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3), C("B", "FIKTIF", "(chat baru)", "Halo juga", 4)]);
    await runTestset(cfgOf(x, sheet, { provider: p1.provider, only: ["A"] }), { store, headroom: roomy });
    expect(store.all()).toHaveLength(1);
    const p2 = prov(() => jawab("Baik."));
    const sum = await runTestset(cfgOf(x, sheet, { provider: p2.provider }), { store, headroom: roomy });
    expect(sum).toMatchObject({ dilewatiResume: 1, dijalankan: 1, expected: 2 });
    expect(p2.seen).toHaveLength(1);
    const p3 = prov(() => jawab("Baik."));
    const again = await runTestset(cfgOf(x, sheet, { provider: p3.provider }), { store, headroom: roomy });
    expect(p3.seen).toHaveLength(0);
    expect(again).toMatchObject({ dilewatiResume: 2, dijalankan: 0, stopped: "selesai" });
  });

  it("eskalasi model dicatat sebagai ESKALASI + alasan; keluaran tidak valid sebagai TAHAN_SISTEM; keduanya tanpa balasan ke pelanggan", async () => {
    const x = await world();
    const p = prov((_r, n) => (n === 1 ? ok(JSON.stringify({ keputusan: "eskalasi", alasan: "tanya_identitas", ringkasan: "Pelanggan bertanya apakah ini bot." })) : ok("bukan json")));
    const store = memoryStore();
    await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Kamu bot?", 3), C("B", "FIKTIF", "(chat baru)", "Halo", 4)]), { provider: p.provider }), { store, headroom: roomy });
    const [a, b] = store.all();
    expect(a).toMatchObject({ kind: "tahan", aksi: "ESKALASI", tag: "tanya_identitas" });
    expect(b).toMatchObject({ kind: "tahan", aksi: "TAHAN_SISTEM" });
    expect(b!.tag).toMatch(/^keluaran_tidak_valid/);
    expect(a!.jawaban).toMatch(/TIDAK ADA BALASAN/);
  });
});

describe("@tahap-4 runner set uji (B14-3): pengaman anggaran", () => {
  const sheet2 = () => sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3), C("B", "FIKTIF", "(chat baru)", "Halo juga", 4), C("C", "FIKTIF", "(chat baru)", "Halo lagi", 5)]);

  it("batas USD harness: biaya TIDAK diketahui dihitung dengan perkiraan konservatif; berhenti sebelum melewati batas", async () => {
    const x = await world();
    const noCost = (t: string): CompletionResult => ({ ...jawab(t), usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: null } } as CompletionResult);
    const p = prov(() => noCost("Baik."), "openrouter"); // 0,05 per panggilan tak diketahui (bawaan)
    const store = memoryStore();
    const sum = await runTestset(cfgOf(x, sheet2(), { provider: p.provider, maxUsd: 0.06 }), { store, headroom: roomy });
    expect(sum.stopped).toBe("maks_usd");
    expect(p.seen).toHaveLength(1);
    expect(sum.unknownCostCalls).toBe(1);
    expect(store.all()).toHaveLength(1);
  });

  it("maxUsd nol dengan adapter tiruan: tidak berbiaya, tidak berhenti", async () => {
    const x = await world();
    const p = prov(() => jawab("Baik."), "mock");
    const sum = await runTestset(cfgOf(x, sheet2(), { provider: p.provider, maxUsd: 0 }), { store: memoryStore(), headroom: roomy });
    expect(sum).toMatchObject({ stopped: "selesai", dijalankan: 3, spentUsd: 0 });
  });

  it("cadangan anggaran bersama: berhenti SEBELUM panggilan bila sisa (dikurangi perkiraan DUA panggilan: jawaban + perbaikan gaya) < cadangan — anggaran bersama tidak boleh habis oleh harness", async () => {
    const x = await world();
    const noCost = (t: string): CompletionResult => ({ ...jawab(t), usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: null } } as CompletionResult);
    const a = prov(() => noCost("Baik."), "openrouter"); // perkiraan 0,05/panggilan, 2 panggilan = 0,10: 6,08 − 0,10 < 6 ⇒ berhenti
    const s1 = await runTestset(cfgOf(x, sheet2(), { provider: a.provider, reserveUsd: 6 }), { store: memoryStore(), headroom: async () => ({ remainingUsd: 6.08, openTrip: false }) });
    expect(s1.stopped).toBe("cadangan_anggaran");
    expect(a.seen).toHaveLength(0);
    const b = prov(() => noCost("Baik."), "openrouter"); // 6,12 − 0,10 ≥ 6 ⇒ jalan (sisa dibaca ulang tiap panggilan; stub tetap)
    const s2 = await runTestset(cfgOf(x, sheet2(), { provider: b.provider, reserveUsd: 6 }), { store: memoryStore(), headroom: async () => ({ remainingUsd: 6.12, openTrip: false }) });
    expect(s2.stopped).toBe("selesai");
    expect(b.seen).toHaveLength(3);
  });

  it("penjaga biaya terbuka: tidak ada panggilan sama sekali", async () => {
    const x = await world();
    const p = prov(() => jawab("Baik."));
    const sum = await runTestset(cfgOf(x, sheet2(), { provider: p.provider }), { store: memoryStore(), headroom: async () => ({ remainingUsd: 100, openTrip: true }) });
    expect(sum.stopped).toBe("penjaga_terbuka");
    expect(p.seen).toHaveLength(0);
  });

  it("penjaga anggaran aplikasi menolak (batas_biaya): berhenti, hasil TIDAK disimpan, tidak ada panggilan ke provider", async () => {
    const x = await world();
    process.env.AI_MONTHLY_BUDGET_USD = "0.01"; process.env.AI_UNKNOWN_RUN_COST_USD = "0.05"; resetEnvCacheForTests();
    const p = prov(() => jawab("Baik."), "openrouter");
    const store = memoryStore();
    const sum = await runTestset(cfgOf(x, sheet2(), { provider: p.provider, maxUsd: 100 }), { store, headroom: roomy });
    expect(sum.stopped).toBe("batas_biaya");
    expect(p.seen).toHaveLength(0);
    expect(store.all()).toHaveLength(0);
  });
});

describe("@tahap-4 runner set uji (B14-3): masukan tidak sah dan isolasi efek", () => {
  it("menolak: model tidak sah/duplikat/kosong, ulangan di luar 1–5, ID soal tak ada, agent tak ada", async () => {
    const x = await world();
    const sheet = sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3)]);
    const run = (o: Partial<RunConfig>) => runTestset(cfgOf(x, sheet, { provider: prov(() => jawab("x")).provider, ...o }), { store: memoryStore(), headroom: roomy });
    await expect(run({ models: [] })).rejects.toThrow(/model/i);
    await expect(run({ models: [MODEL_A, MODEL_A] })).rejects.toThrow(/duplikat/i);
    await expect(run({ models: ["spasi tidak sah"] })).rejects.toThrow(/tidak sah/i);
    await expect(run({ repeats: 0 })).rejects.toThrow(/repeats/);
    await expect(run({ repeats: 6 })).rejects.toThrow(/repeats/);
    await expect(run({ only: ["ZZZ"] })).rejects.toThrow(/ZZZ/);
    await expect(run({ agentId: "00000000-0000-4000-8000-000000000000" })).rejects.toThrow(/Agent/);
  });

  it("production: harness menolak dijalankan (APP_ENV=production) sebelum memanggil apa pun", async () => {
    const x = await world();
    const p = prov(() => jawab("x"));
    process.env.APP_ENV = "production"; resetEnvCacheForTests();
    try {
      await expect(runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3)]), { provider: p.provider }), { store: memoryStore(), headroom: roomy })).rejects.toThrow(/production/i);
    } finally { process.env.APP_ENV = prev.APP_ENV; resetEnvCacheForTests(); }
    expect(p.seen).toHaveLength(0);
  });

  it("satu-satunya efek tulis = ai_runs: percakapan, pesan, job, eskalasi, outbox, kill switch, jadwal tidak berubah", async () => {
    const x = await world();
    const tables = ["conversations", "messages", "automation_jobs", "ai_escalations", "program_batches", "kill_switches", "audit_log"];
    const count = async () => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, (await q(`select count(*)::int as n from ${t}`))[0].n as number])));
    const before = await count();
    const p = prov(() => jawab("Baik, saya bantu."));
    await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3), C("B", "NYATA", "Nama sudah dijawab", "Kantornya di mana?", 4)]), { provider: p.provider, repeats: 2 }), { store: memoryStore(), headroom: roomy });
    expect(await count()).toEqual(before);
    expect((await q("select count(*)::int as n from ai_runs"))[0].n).toBe(4);
  });
});
