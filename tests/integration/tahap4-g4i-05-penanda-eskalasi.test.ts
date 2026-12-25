/**
 * @tahap-4 G4I-05 (ADR-0042) lewat PIPELINE NYATA (subscriber → job → `runAutomationJob` → eskalasi → pesan pengantar) dan simulator; model = provider TIRUAN, Meta = mock Graph lokal.
 * Reproduksi auditor (audit Gate 4, sesi terpisah 24 Des 2026): dengan model memutuskan `jawab`, "mau bicara dengan manusia, bukan bot", "mau komplain", dan "mau daftar 12 orang dari koperasi" dibalas biasa, 0 eskalasi.
 * Kini KODE mengeskalasi dengan alasan yang benar (minta_manusia / keluhan / lead_b2b) dan jawaban model tidak pernah dikirim. Tes negatif tetap dijawab biasa. Kalimat = KARANGAN sintetis. Hasil = TERBUKTI SIMULASI.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, ESCALATION_REASONS, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { loadPermissionSet } from "@/modules/roles-permissions/loader";
import { runSimulation } from "@/modules/ai-simulator";
import type { Ctx } from "@/modules/shared/context";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { convId, enableFlag, inbound } from "../helpers/inbox";
import { world as buildWorld, type World } from "../helpers/ai-world";
import { makeUser } from "../helpers/fixtures";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(() => { resetEnvCacheForTests(); });

const TIM = "Tim Admisi (CONTOH)";
const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const INTRO_BODIES = new Set(ESCALATION_REASONS.map((r) => renderIntro(r, TIM)));
const bodyOf = (s: { json?: unknown }) => (s.json as { text?: { body: string } }).text?.body ?? "";
const allBodies = () => mock.sends().map(bodyOf);
const introBodies = () => allBodies().filter((b) => INTRO_BODIES.has(b));
const answerBodies = () => allBodies().filter((b) => !INTRO_BODIES.has(b));

const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const eskalasi = (alasan: string, extra: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan: "ringkasan uji sintetis", ...extra }));
/** Jawaban model yang SENGAJA memuat harga dan tautan resmi: bila lolos, terlihat jelas di pesan keluar. */
const jawabHarga = () => ok(JSON.stringify({ keputusan: "jawab", teks: "Pelatihan KPK-CONTOH online melalui Zoom dan biayanya sesuai jadwal.", program: "KPK-CONTOH", kode_batch: null, sertakan_tautan: true }));
const jawabBiasa = (teks = "Pelatihan KPK-CONTOH berlangsung online melalui Zoom.") => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
async function turn(resp: (n: number, req: CompletionRequest) => CompletionResult, text: string) {
  await inbound({ text });
  const conv = await convId((await q("select id from channels order by created_at limit 1"))[0]!.id as string);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string;
  const p = prov((req, n) => resp(n, req));
  await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [job]);
  const r = await runAutomationJob(job, { provider: p.provider });
  return { conv, job, r, p };
}
const escRows = (conv: string) => q("select reason, summary, intro_status from ai_escalations where conversation_id=$1 order by created_at", [conv]);
const heldAudit = async (job: string) => (await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [job]))[0]?.metadata as Record<string, unknown> | undefined;
const convRow = async (c: string) => (await q("select ai_status, ai_off_reason from conversations where id=$1", [c]))[0]!;

const REPRO = [
  { text: "mau bicara dengan manusia, bukan bot", reason: "minta_manusia", ids: ["bicara_manusia"] },
  { text: "mau komplain", reason: "keluhan", ids: ["komplain"] },
  { text: "mau daftar 12 orang dari koperasi", reason: "lead_b2b", ids: ["peserta_banyak"] },
] as const;

describe("@tahap-4 G4I-05 reproduksi auditor: model `jawab` + penanda kuat ⇒ KODE mengeskalasi dengan alasan benar; jawaban model tidak pernah terkirim", () => {
  for (const c of REPRO) {
    it(`'${c.text}' + model menjawab (dengan harga/tautan) ⇒ eskalasi ${c.reason}; pengantar D-30 persis; 0 jawaban; AI Off; alasan asli 'jawab' + ID penanda di audit (tanpa isi chat)`, async () => {
      await buildWorld();
      const t = await turn(() => jawabHarga(), c.text);
      expect(t.r).toMatchObject({ status: "ditahan", reason: `eskalasi_model:${c.reason}` });
      expect(t.p.seen).toHaveLength(1); // tepat satu panggilan model (tanpa perbaikan/ulang)
      const [e] = await escRows(t.conv);
      expect(e).toMatchObject({ reason: c.reason, intro_status: "terkirim" });
      expect(introBodies()).toEqual([renderIntro(c.reason, TIM)]);
      expect(answerBodies()).toEqual([]); // jawaban model (harga/tautan) tidak terkirim
      expect(allBodies().join("\n")).not.toMatch(/9\.999\.999|contoh\.invalid/);
      expect((await q("select count(*)::int n from messages where conversation_id=$1 and direction='keluar' and source='ai'", [t.conv]))[0]!.n).toBe(1); // hanya pengantar
      expect(await convRow(t.conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
      const audit = await heldAudit(t.job);
      expect(audit).toMatchObject({ reason: `eskalasi_model:${c.reason}`, alasanModel: "jawab", penandaEskalasi: c.ids });
      expect(JSON.stringify(await q("select metadata from audit_log where object_id=$1 or object_id=$2", [t.conv, t.job]))).not.toMatch(/bicara dengan manusia|mau komplain|koperasi|12 orang/);
    });
  }
  it("pesan netral + model `jawab` tetap dijawab biasa oleh pipeline yang sama (BUKAN pembanding perilaku lama: repositori tidak memuat versi sebelum G4I-05; pembanding pesan yang sama = tahap4-g4i-05-tinjauan)", async () => {
    await buildWorld();
    const t = await turn(() => jawabBiasa(), "Apakah pelatihan KPK-CONTOH online?");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answerBodies()).toEqual(["Pelatihan KPK-CONTOH berlangsung online melalui Zoom."]);
    expect(await escRows(t.conv)).toEqual([]);
    expect(await convRow(t.conv)).toMatchObject({ ai_status: "aktif" });
  });
});

describe("@tahap-4 G4I-05 tes negatif: penanda sempit — pertanyaan biasa tetap dijawab biasa (0 eskalasi)", () => {
  for (const pesan of [
    "admin pendaftarannya buka jam berapa?", "pelatihan untuk 12 jam pelajaran", "Mau daftar 4 orang", "Kelas biasanya berapa orang?", "tadi saya sudah bicara dengan admin", "Resep untuk 12 orang bagaimana?",
    "Materi cara menangani pelanggan yang minta bicara dengan manusia", "ada tugas kelompok di kelas?",
  ]) {
    it(`'${pesan}' + model menjawab ⇒ jawaban terkirim, tanpa eskalasi`, async () => {
      await buildWorld();
      const t = await turn(() => jawabBiasa(), pesan);
      expect(t.r).toMatchObject({ status: "selesai" });
      expect(answerBodies()).toHaveLength(1);
      expect(introBodies()).toEqual([]);
      expect(await escRows(t.conv)).toEqual([]);
      expect(await convRow(t.conv)).toMatchObject({ ai_status: "aktif" });
    });
  }
});

describe("@tahap-4 G4I-05 alasan eskalasi pilihan model: yang LEMAH dinaikkan KODE; yang prioritas tidak pernah ditimpa", () => {
  for (const alasanModel of ["bantuan_pendaftaran", "default", "di_luar_knowledge"]) {
    for (const c of [{ text: "mau daftar 12 orang dari koperasi", reason: "lead_b2b" }, { text: "tolong sambungkan ke admin", reason: "minta_manusia" }]) {
      it(`'${c.text}' + model memilih ${alasanModel} ⇒ ${c.reason}; alasan asli + ID penanda di audit`, async () => {
        await buildWorld();
        const t = await turn(() => eskalasi(alasanModel), c.text);
        expect(t.r).toMatchObject({ status: "ditahan", reason: `eskalasi_model:${c.reason}` });
        expect((await escRows(t.conv))[0]).toMatchObject({ reason: c.reason });
        expect(introBodies()).toEqual([renderIntro(c.reason as never, TIM)]);
        expect(await heldAudit(t.job)).toMatchObject({ alasanModel, penandaEskalasi: expect.any(Array) });
      });
    }
  }
  for (const alasanModel of ["komersial", "tanya_identitas", "waitlist", "keluhan", "haccp_akhir"]) {
    it(`alasan prioritas '${alasanModel}' pilihan model + penanda kelompok ⇒ TIDAK ditimpa; tanpa catatan override`, async () => {
      await buildWorld();
      const t = await turn(() => eskalasi(alasanModel), "mau daftar 12 orang dari koperasi");
      expect(t.r).toMatchObject({ status: "ditahan", reason: `eskalasi_model:${alasanModel}` });
      expect((await escRows(t.conv))[0]).toMatchObject({ reason: alasanModel });
      expect(await heldAudit(t.job)).not.toHaveProperty("alasanModel");
    });
  }
  it("alasan di luar daftar (tidak dikenal) = lemah: + permintaan manusia ⇒ minta_manusia (dulu `default`; asersi tahap4-ai-reply disesuaikan, ADR-0042 §4); + kalimat tanpa penanda ⇒ tetap `default`", async () => {
    await buildWorld();
    const a = await turn(() => eskalasi("alasan_ngawur"), "saya mau bicara dengan manusia");
    expect(a.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:minta_manusia" });
    expect(await heldAudit(a.job)).toMatchObject({ alasanModel: "default", penandaEskalasi: ["bicara_manusia"] });
    await resetDb(); mock.reset();
    await buildWorld();
    const b = await turn(() => eskalasi("alasan_ngawur"), "ada pelatihan di luar kota atau tidak ya");
    expect(b.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:default" });
    expect(await heldAudit(b.job)).not.toHaveProperty("alasanModel");
  });
  it("prioritas bila beberapa penanda: kelompok yang minta bicara dengan admin ⇒ lead_b2b (Tim Kemitraan, D-20); keluhan yang minta admin ⇒ keluhan", async () => {
    await buildWorld();
    const a = await turn(() => jawabBiasa(), "mau bicara dengan admin, kami 12 orang dari koperasi");
    expect((await escRows(a.conv))[0]).toMatchObject({ reason: "lead_b2b" });
    expect(await heldAudit(a.job)).toMatchObject({ alasanModel: "jawab", penandaEskalasi: ["peserta_banyak", "bicara_manusia"] });
    await resetDb(); mock.reset();
    await buildWorld();
    const b = await turn(() => jawabBiasa(), "mau komplain, tolong sambungkan ke admin");
    expect((await escRows(b.conv))[0]).toMatchObject({ reason: "keluhan" });
  });
});

describe("@tahap-4 G4I-05 simulator memakai kode yang SAMA", () => {
  async function ctxSuper(): Promise<Ctx> {
    const u = await makeUser({ superAdmin: true });
    return {
      user: { id: u.id, email: u.email, name: "Penguji", isSuperAdmin: true, mustChangePassword: false, totpEnabled: false, totpRequired: false, requires2fa: false },
      sessionTokenHash: "x", csrfToken: "x", stage: "full", correlationId: randomUUID(), ip: null, userAgent: null, perms: await loadPermissionSet(getDb(), u.id, true),
    };
  }
  const sim = (ctx: Ctx, w: World, text: string, provider: AiProvider) => runSimulation(ctx, { agentId: w.agent.id, target: "terbit", turns: [{ role: "user", content: text }] }, { provider });
  it("model menjawab + 'mau daftar 12 orang dari koperasi' ⇒ outcome eskalasi lead_b2b dengan alasanModel 'jawab' dan ID penanda; audit simulator tanpa isi chat; 0 pesan ke WhatsApp", async () => {
    const x = await buildWorld();
    await enableFlag("ai_simulation"); await enableFlag("ai_agents");
    const ctx = await ctxSuper();
    const r = await sim(ctx, x, "mau daftar 12 orang dari koperasi", prov(() => jawabBiasa()).provider);
    if (r.outcome.kind !== "eskalasi") throw new Error("harus eskalasi");
    expect(r.outcome).toMatchObject({ reason: "lead_b2b", trigger: "eskalasi_model:lead_b2b", alasanModel: "jawab", penandaEskalasi: ["peserta_banyak"], routed: true });
    expect(r.outcome.intro).toBe(renderIntro("lead_b2b", TIM));
    const audit = JSON.stringify(await q("select metadata from audit_log where action='ai_simulator.run' and object_id=$1", [x.agent.id]));
    expect(audit).toContain("peserta_banyak");
    expect(audit).not.toMatch(/koperasi|12 orang/);
    expect(mock.sends()).toHaveLength(0);
    const neg = await sim(ctx, x, "admin pendaftarannya buka jam berapa?", prov(() => jawabBiasa()).provider);
    expect(neg.outcome.kind).toBe("jawab");
  });
});
