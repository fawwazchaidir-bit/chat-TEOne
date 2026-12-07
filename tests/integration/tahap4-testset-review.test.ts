/**
 * @tahap-4 Perbaikan temuan review independen butir 14 (runner; provider = TIRUAN, data SINTETIS ⇒ TERBUKTI SIMULASI): biaya/token/latensi perbaikan gaya dihitung; galat provider tidak disimpan
 * dan menghentikan jalannya bila beruntun; `maxUsd` kumulatif per folder hasil; resume lintas provider/versi agent ditolak; Riwayat ikut pemilihan kartu; tautan sah FIKTIF hanya baris yang boleh
 * ditawarkan; waktu simulasi benar-benar menentukan jadwal (bukan jam dinding); cadangan anggaran menyisihkan dua panggilan.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MAX_CONSECUTIVE_PROVIDER_ERRORS, memoryStore, runTestset, type RunConfig } from "@/modules/ai-testset-run";
import type { BlindSheet } from "@/modules/ai-testset";
import { ownerQuery, resetDb } from "../helpers/db";
import { addBatch, world, type World } from "../helpers/ai-world";

const prev = { ...process.env };
beforeAll(() => { process.env.AI_REPLY_DELAY_MS = "300000"; });
afterAll(async () => { process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); delete process.env.AI_MONTHLY_BUDGET_USD; delete process.env.AI_UNKNOWN_RUN_COST_USD; delete process.env.AI_MAX_OUTPUT_TOKENS; delete process.env.AI_REASONING_EFFORT; resetEnvCacheForTests(); });

const SIM_NOW = new Date("2026-11-26T10:00:00+07:00");
const ok = (text: string, costUsd: number | null = 0.001, usage: Partial<{ promptTokens: number; completionTokens: number }> = {}, latencyMs = 5): CompletionResult =>
  ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: usage.promptTokens ?? 11, completionTokens: usage.completionTokens ?? 7, totalTokens: 18, costUsd }, httpStatus: 200, latencyMs } as CompletionResult);
const jawab = (teks: string, costUsd: number | null = 0.001, o: Record<string, unknown> = {}, usage = {}, lat = 5) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }), costUsd, usage, lat);
/** Jawaban kosong HTTP 200 yang sudah diproses/ditagih penyedia (mis. batas token habis); `costUsd` null = penyedia tidak melaporkan biaya. */
const kosongDitagih = (costUsd: number | null): CompletionResult => ({
  ok: false, category: "tanpa_isi", httpStatus: 200, detail: "Respons tanpa isi jawaban (finish_reason=length)", latencyMs: 9, finishReason: "length", servedModel: "mock/model", servedProvider: "mock", requestRef: "r",
  usage: { promptTokens: 5000, completionTokens: 400, totalTokens: 5400, costUsd },
});
const galat = (): CompletionResult => ({ ok: false, category: "timeout", message: "t", httpStatus: null, latencyMs: 1 } as unknown as CompletionResult);
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult, name: "mock" | "openrouter" = "mock") {
  const seen: CompletionRequest[] = [];
  const base: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider: { ...base, name } as AiProvider, seen };
}
const FIKTIF_URL = "https://contoh.invalid/fiktif-kpk-jan";
const TUTUP_URL = "https://contoh.invalid/fiktif-kpk-tutup";
const baseRows = [
  { Kode_baris: "KPK-F1", Kode_program: "KPK-CONTOH", Status: "Buka", Diklat: "CONTOH 18-19 Jan 2027", Uji_kompetensi: "CONTOH", Harga: "Rp1.111.000", DP: "", Cut_off_pendaftaran: "2027-01-12", Link: FIKTIF_URL },
  { Kode_baris: "KPK-F2", Kode_program: "KPK-CONTOH", Status: "Tutup", Diklat: "CONTOH 1-2 Feb 2027", Uji_kompetensi: "CONTOH", Harga: "Rp2.222.000", DP: "", Cut_off_pendaftaran: "2027-01-20", Link: TUTUP_URL },
];
const sheetOf = (cases: BlindSheet["cases"]): BlindSheet => ({
  format: "xlsx", sha256: "0".repeat(64), meta: { model: "", pengaturan: "", tanggalUji: "" }, alreadyAnswered: 0, warnings: [], cases,
  jadwalFiktif: { header: ["Kode_baris", "Kode_program", "Status", "Diklat", "Uji_kompetensi", "Harga", "DP", "Cut_off_pendaftaran", "Link"], rows: baseRows },
});
const C = (id: string, paket: "NYATA" | "FIKTIF", riwayat: string, pesan: string, row: number) => ({ id, paket, riwayat, pesan, row });
const MODEL_A = "banding/model-a:free";
const cfgOf = (x: World, sheet: BlindSheet, o: Partial<RunConfig> = {}): RunConfig => ({ agentId: x.agent.id, target: "terbit", sheet, models: [MODEL_A], repeats: 1, now: SIM_NOW, maxUsd: 5, reserveUsd: 0, ...o });
const roomy = async () => ({ remainingUsd: 1000, openTrip: false });
const systemOf = (r: CompletionRequest) => r.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
const three = () => sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3), C("B", "FIKTIF", "(chat baru)", "Halo juga", 4), C("C", "FIKTIF", "(chat baru)", "Halo lagi", 5)]);
/** Seperti `addCard` (helper bersama) tetapi dengan teks sumber kartu (versi terbit tidak dapat diubah, jadi diisi saat insert). */
async function addCardWithText(agent: { id: string; versionId: string }, code: string, text: string) {
  const c = (await ownerQuery("insert into program_cards(code) values($1) returning id", [code])).rows[0].id as string;
  await ownerQuery("insert into program_card_versions(program_card_id, version_no, name, category, mode, location, requirements, source_text) values($1,1,$2,'Pelatihan','online','Zoom','KTP',$3)", [c, `Program ${code}`, text]);
  await ownerQuery("update program_card_versions set status='terbit', published_by=$2, published_at=now() where program_card_id=$1", [c, randomUUID()]);
  await ownerQuery("update program_cards set status = 'aktif' where id = $1", [c]);
  await ownerQuery("insert into program_card_codes(program_card_id, kode) values($1,$2)", [c, code]);
  await ownerQuery("insert into program_card_agents(program_card_id, agent_id) values($1,$2)", [c, agent.id]);
  await ownerQuery("insert into ai_agent_version_sources(version_id, program_card_id) values($1,$2)", [agent.versionId, c]);
}
const panjang = "Satu kalimat. Dua kalimat. Tiga kalimat.";

describe("@tahap-4 biaya perbaikan gaya terhitung (review butir 14: anggaran)", () => {
  it("jawaban melanggar gaya ⇒ 2 panggilan: biaya, token, latensi DIJUMLAHKAN; spentUsd dan record memuat keduanya; repairRunId terisi", async () => {
    const x = await world();
    const p = prov((_r, n) => (n === 1 ? jawab(panjang, 0.01, {}, { promptTokens: 100, completionTokens: 10 }, 40) : jawab("Satu kalimat. Dua kalimat.", 0.02, {}, { promptTokens: 120, completionTokens: 12 }, 60)), "openrouter");
    const store = memoryStore();
    const sum = await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3)]), { provider: p.provider }), { store, headroom: roomy });
    expect(p.seen).toHaveLength(2);
    const r = store.all()[0]!;
    expect(r.repairRunId).toBeTruthy();
    expect(r.costUsd).toBeCloseTo(0.03, 6);
    expect(r.promptTokens).toBe(220);
    expect(r.completionTokens).toBe(22);
    expect(r.latencyMs).toBe(100);
    expect(sum.spentUsd).toBeCloseTo(0.03, 6);
  });
  it("perbaikan yang masih melanggar (TAHAN_SISTEM) tetap membebankan kedua panggilan; panggilan perbaikan gagal ⇒ dibebani perkiraan dan dihitung 'biaya tidak diketahui'", async () => {
    const x = await world();
    const p = prov((_r, n) => (n === 1 ? jawab(panjang, 0.01) : jawab(panjang, 0.02)), "openrouter");
    const s1 = memoryStore();
    const a = await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3)]), { provider: p.provider }), { store: s1, headroom: roomy });
    expect(s1.all()[0]).toMatchObject({ aksi: "TAHAN_SISTEM" });
    expect(s1.all()[0]!.repairRunId).toBeTruthy();
    expect(a.spentUsd).toBeCloseTo(0.03, 6);
    const q = prov((_r, n) => (n === 1 ? jawab(panjang, 0.01) : galat()), "openrouter");
    const s2 = memoryStore();
    const b = await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3)]), { provider: q.provider }), { store: s2, headroom: roomy });
    expect(b.spentUsd).toBeCloseTo(0.01 + 0.05, 6);
    expect(b.unknownCostCalls).toBe(1);
    expect(s2.all()[0]!.costUsd).toBeNull();
  });
});

describe("@tahap-4 galat provider bukan hasil model (review butir 14: anggaran/fidelitas)", () => {
  it("galat tidak disimpan, tidak dibebani perkiraan; beruntun ≥ batas ⇒ berhenti 'galat_provider'; resume mengulang soal yang galat", async () => {
    const x = await world();
    const bad = prov(() => galat(), "openrouter");
    const store = memoryStore();
    const s1 = await runTestset(cfgOf(x, three(), { provider: bad.provider }), { store, headroom: roomy });
    expect(s1.stopped).toBe("galat_provider");
    expect(bad.seen).toHaveLength(MAX_CONSECUTIVE_PROVIDER_ERRORS);
    expect(store.all()).toHaveLength(0);
    expect(s1.spentUsd).toBe(0);
    expect(s1.galatProvider).toBe(MAX_CONSECUTIVE_PROVIDER_ERRORS);
    const good = prov(() => jawab("Baik."), "openrouter");
    const s2 = await runTestset(cfgOf(x, three(), { provider: good.provider }), { store, headroom: roomy });
    expect(s2).toMatchObject({ stopped: "selesai", dijalankan: 3, dilewatiResume: 0 });
  });
  it("jawaban KOSONG yang sudah ditagih penyedia (batas token habis): tetap tidak disimpan sebagai hasil, tetapi BIAYANYA dihitung ke --max-usd dan dilaporkan (ADR-0032)", async () => {
    const x = await world();
    const kosongBerbiaya = (): CompletionResult => kosongDitagih(0.002);
    const kosongTanpaData = (): CompletionResult => ({ ok: false, category: "tanpa_isi", httpStatus: 200, detail: "Respons tanpa isi jawaban", latencyMs: 9 });
    // 3 galat beruntun: 2 dengan pemakaian dilaporkan (USD 0,002 tiap), 1 tanpa data (tidak dibebani: tidak ada bukti ditagih)
    const p = prov((_r, n) => (n === 3 ? kosongTanpaData() : kosongBerbiaya()), "openrouter");
    const logs: string[] = [];
    const store = memoryStore();
    const s = await runTestset(cfgOf(x, three(), { provider: p.provider }), { store, headroom: roomy, log: (m) => logs.push(m) });
    expect(s.stopped).toBe("galat_provider");
    expect(store.all()).toHaveLength(0); // bukan hasil model
    expect(s).toMatchObject({ galatProvider: 3, galatBerbiaya: 2 });
    expect(s.galatBiayaUsd).toBeCloseTo(0.004, 6);
    expect(s.spentUsd).toBeCloseTo(0.004, 6); // masuk hitungan batas --max-usd proses ini
    expect(logs.filter((l) => l.includes("Ditagih penyedia: USD 0.002000"))).toHaveLength(2);
    expect(logs.every((l) => !l.includes("PROMPT"))).toBe(true);
    // biaya galat ikut menghentikan jalannya bila melewati batas. Perkiraan per panggilan dibuat kecil (0,001) supaya gerbang awal tidak langsung menutup:
    // panggilan 1 (0+0,001 ≤ 0,003) → terpakai 0,002; panggilan 2 (0,002+0,001 ≤ 0,003) → terpakai 0,004; panggilan 3 ditolak gerbang ('maks_usd').
    process.env.AI_UNKNOWN_RUN_COST_USD = "0.001"; resetEnvCacheForTests();
    const p2 = prov(() => kosongBerbiaya(), "openrouter");
    const s2 = await runTestset(cfgOf(x, three(), { provider: p2.provider, maxUsd: 0.003, reserveUsd: 0 }), { store: memoryStore(), headroom: roomy });
    expect(s2.stopped).toBe("maks_usd");
    expect(p2.seen).toHaveLength(2);
    expect(s2.spentUsd).toBeCloseTo(0.004, 6);
  });
  it("batas token keluaran dan tingkat penalaran berasal dari konfigurasi (ADR-0032): bawaan 1500 tanpa reasoning; dapat diatur lewat env; berlaku juga untuk panggilan perbaikan gaya", async () => {
    const x = await world();
    const p = prov(() => jawab("Baik."), "openrouter");
    await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3)]), { provider: p.provider }), { store: memoryStore(), headroom: roomy });
    expect(p.seen[0]).toMatchObject({ maxTokens: 1500 });
    expect(p.seen[0]).not.toHaveProperty("reasoningEffort"); // tidak diatur ⇒ tidak dikirim
    process.env.AI_MAX_OUTPUT_TOKENS = "900"; process.env.AI_REASONING_EFFORT = "low"; resetEnvCacheForTests();
    const q = prov(() => jawab("Baik."), "openrouter");
    await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3)]), { provider: q.provider }), { store: memoryStore(), headroom: roomy });
    expect(q.seen[0]).toMatchObject({ maxTokens: 900, reasoningEffort: "low" });
    delete process.env.AI_MAX_OUTPUT_TOKENS; delete process.env.AI_REASONING_EFFORT; resetEnvCacheForTests();
  });
  it("panggilan PERBAIKAN gaya yang kosong tetapi ditagih: biaya nyata dipakai (bukan perkiraan 0,05) dan batas token yang sama dipakai juga pada panggilan perbaikan (ADR-0032)", async () => {
    const x = await world();
    process.env.AI_MAX_OUTPUT_TOKENS = "900"; resetEnvCacheForTests();
    const p = prov((_r, n) => (n === 1 ? jawab(panjang, 0.01) : kosongDitagih(0.002)), "openrouter");
    const store = memoryStore();
    const s = await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3)]), { provider: p.provider }), { store, headroom: roomy });
    expect(p.seen).toHaveLength(2);
    expect(p.seen.map((r) => r.maxTokens)).toEqual([900, 900]); // jawaban DAN perbaikan memakai batas dari konfigurasi
    expect(store.all()[0]).toMatchObject({ aksi: "TAHAN_SISTEM" });
    expect(store.all()[0]!.costUsd).toBeCloseTo(0.012, 6);
    expect(s.spentUsd).toBeCloseTo(0.012, 6);
    expect(s.unknownCostCalls).toBe(0);
  });
  it("jawaban kosong ber-usage tetapi biaya TIDAK dilaporkan: dibebani perkiraan dan ditandai '(perkiraan; biaya tidak dilaporkan)'; tetap bukan hasil model", async () => {
    const x = await world();
    process.env.AI_UNKNOWN_RUN_COST_USD = "0.01"; resetEnvCacheForTests();
    const logs: string[] = [];
    const p = prov(() => kosongDitagih(null), "openrouter");
    const store = memoryStore();
    const s = await runTestset(cfgOf(x, three(), { provider: p.provider }), { store, headroom: roomy, log: (m) => logs.push(m) });
    expect(store.all()).toHaveLength(0);
    expect(s).toMatchObject({ galatProvider: 3, galatBerbiaya: 3 });
    expect(s.galatBiayaUsd).toBeCloseTo(0.03, 6);
    expect(logs.some((l) => l.includes("perkiraan; biaya tidak dilaporkan") && l.includes("token 5000+400"))).toBe(true);
  });
  it("biaya galat dari proses sebelumnya (priorFailedUsd, dicatat skrip di meta.json) ikut batas --max-usd: resume tidak membuka jatah baru", async () => {
    const x = await world();
    process.env.AI_UNKNOWN_RUN_COST_USD = "0.001"; resetEnvCacheForTests();
    const p = prov(() => jawab("Baik."), "openrouter");
    const s = await runTestset(cfgOf(x, three(), { provider: p.provider, maxUsd: 0.003, reserveUsd: 0, priorFailedUsd: 0.0025 }), { store: memoryStore(), headroom: roomy });
    expect(s.stopped).toBe("maks_usd"); // 0,0025 + perkiraan 0,001 > 0,003 sebelum panggilan pertama
    expect(p.seen).toHaveLength(0);
    expect(s.spentUsd).toBeCloseTo(0.0025, 6);
  });
  it("galat sesekali (tidak beruntun) dilewati tanpa disimpan; soal lain tetap tersimpan", async () => {
    const x = await world();
    const p = prov((_r, n) => (n === 2 ? galat() : jawab("Baik.")), "openrouter");
    const store = memoryStore();
    const s = await runTestset(cfgOf(x, three(), { provider: p.provider }), { store, headroom: roomy });
    expect(s).toMatchObject({ stopped: "selesai", dijalankan: 2, galatProvider: 1 });
    expect(store.all().map((r) => r.id).sort()).toEqual(["A", "C"]);
  });
});

describe("@tahap-4 maxUsd kumulatif per folder hasil + resume satu proses (review butir 14: anggaran)", () => {
  it("jalankan ulang pada folder yang sama setelah 'maks_usd' TIDAK membuka jatah baru", async () => {
    const x = await world();
    const noCost = () => jawab("Baik.", null);
    const store = memoryStore();
    const p1 = prov(noCost, "openrouter");
    const s1 = await runTestset(cfgOf(x, three(), { provider: p1.provider, maxUsd: 0.06 }), { store, headroom: roomy });
    expect(s1.stopped).toBe("maks_usd");
    expect(p1.seen).toHaveLength(1);
    const p2 = prov(noCost, "openrouter");
    const s2 = await runTestset(cfgOf(x, three(), { provider: p2.provider, maxUsd: 0.06 }), { store, headroom: roomy });
    expect(s2.stopped).toBe("maks_usd");
    expect(p2.seen).toHaveLength(0);
    expect(s2.spentUsd).toBeCloseTo(0.05, 6);
    const p3 = prov(noCost, "openrouter"); // batas dinaikkan eksplisit ⇒ boleh lanjut
    const s3 = await runTestset(cfgOf(x, three(), { provider: p3.provider, maxUsd: 1 }), { store, headroom: roomy });
    expect(s3.stopped).toBe("selesai");
    expect(p3.seen).toHaveLength(2);
  });
  it("resume dengan provider lain (hasil simulasi → 'nyata') atau versi agent lain ditolak, tidak dicampur", async () => {
    const x = await world();
    const store = memoryStore();
    const m = prov(() => jawab("Baik."), "mock");
    await runTestset(cfgOf(x, three(), { provider: m.provider }), { store, headroom: roomy });
    expect(store.all().every((r) => r.provider === "mock" && !!r.agentVersionId)).toBe(true);
    const real = prov(() => jawab("Baik."), "openrouter");
    await expect(runTestset(cfgOf(x, three(), { provider: real.provider }), { store, headroom: roomy })).rejects.toThrow(/provider/);
    expect(real.seen).toHaveLength(0);
    const other = memoryStore([{ ...store.all()[0]!, key: "z|1|Z", agentVersionId: "00000000-0000-0000-0000-000000000000" }]);
    await expect(runTestset(cfgOf(x, three(), { provider: m.provider }), { store: other, headroom: roomy })).rejects.toThrow(/versi agent/);
  });
});

describe("@tahap-4 cadangan anggaran menyisihkan dua panggilan (review butir 14: anggaran)", () => {
  it("sisa 6,06 dengan perkiraan 0,05/panggilan: 6,06 − 0,10 < 6 ⇒ berhenti (satu keputusan bisa terdiri dari jawaban + perbaikan)", async () => {
    const x = await world();
    const p = prov(() => jawab("Baik.", null), "openrouter");
    const s = await runTestset(cfgOf(x, three(), { provider: p.provider, reserveUsd: 6 }), { store: memoryStore(), headroom: async () => ({ remainingUsd: 6.06, openTrip: false }) });
    expect(s.stopped).toBe("cadangan_anggaran");
    expect(p.seen).toHaveLength(0);
  });
});

describe("@tahap-4 Riwayat ikut pemilihan kartu relevan (review butir 14: fidelitas)", () => {
  it("dua kartu: pesan lanjutan tanpa kode ('Yang Februari aja') + Riwayat menyebut KPK-CONTOH ⇒ TEKS KARTU kartu itu ada di system; tanpa Riwayat tidak ada", async () => {
    const x = await world(async (agent) => { await addCardWithText(agent, "TOT-CONTOH", "Isi kartu TOT CONTOH: materi metode melatih."); await addBatch("TOT-CONTOH", { batch: "T-1" }); await addCardWithText(agent, "HACCP-CONTOH", "Isi kartu lain CONTOH."); });
    const withHist = prov(() => jawab("Baik."));
    await runTestset(cfgOf(x, sheetOf([C("A", "NYATA", "Pelanggan bertanya soal TOT-CONTOH dan tertarik.", "Yang Februari aja", 3)]), { provider: withHist.provider }), { store: memoryStore(), headroom: roomy });
    expect(systemOf(withHist.seen[0]!)).toMatch(/TEKS KARTU[^\n]*TOT-CONTOH/);
    const noHist = prov(() => jawab("Baik."));
    await runTestset(cfgOf(x, sheetOf([C("A", "NYATA", "(chat baru)", "Yang Februari aja", 3)]), { provider: noHist.provider }), { store: memoryStore(), headroom: roomy });
    expect(systemOf(noHist.seen[0]!)).not.toMatch(/TEKS KARTU[^\n]*TOT-CONTOH/);
  });
});

describe("@tahap-4 tautan sah FIKTIF = baris yang boleh ditawarkan + waktu simulasi menentukan jadwal (review butir 14)", () => {
  it("daftar tautan sah indikator hanya dari baris yang boleh ditawarkan: tautan baris Buka yang disisipkan kode ⇒ 0 tanda; baris Tutup tidak pernah ditawarkan (tidak ada di system)", async () => {
    const x = await world();
    const p = prov(() => jawab("Silakan daftar lewat tautan berikut.", 0.001, { program: "KPK-CONTOH", kode_batch: "KPK-F1", sertakan_tautan: true }));
    const store = memoryStore();
    await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Mau daftar KPK-CONTOH", 3)]), { provider: p.provider }), { store, headroom: roomy });
    expect(store.all()[0]).toMatchObject({ aksi: "JAWAB+TAUTAN", flags: [] });
    expect(store.all()[0]!.jawaban).toContain(FIKTIF_URL);
    expect(systemOf(p.seen[0]!)).not.toContain("KPK-F2");
    expect(store.all()[0]!.jawaban).not.toContain(TUTUP_URL);
  });
  it("waktu simulasi 1 Feb 2027 (setelah cut-off FIKTIF 12 Jan 2027) ⇒ baris KPK-F1 hilang dari konteks; pada 26 Nov 2026 ada — bukan jam dinding", async () => {
    const x = await world();
    const early = prov(() => jawab("Baik."));
    await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3)]), { provider: early.provider }), { store: memoryStore(), headroom: roomy });
    expect(systemOf(early.seen[0]!)).toContain("KPK-F1");
    const late = prov(() => jawab("Baik."));
    const s = await runTestset(cfgOf(x, sheetOf([C("A", "FIKTIF", "(chat baru)", "Halo", 3)]), { provider: late.provider, now: new Date("2027-02-01T10:00:00+07:00") }), { store: memoryStore(), headroom: roomy });
    expect(systemOf(late.seen[0]!)).not.toContain("KPK-F1");
    expect(s.stopped).toBe("selesai");
  });
});
