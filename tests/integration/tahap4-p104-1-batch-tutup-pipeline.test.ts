/**
 * @tahap-4 P104-1 (audit PR #101–#104, `docs/gates/audit-pr101-104-2026-12-26.md` §4; D-55; ADR-0044 §10) pada PIPELINE nyata: pesan masuk → job → model TIRUAN → penjaga → titik komit → Meta (mock Graph) → basis data nyata.
 * Reproduksi auditor: jadwal B-0 TUTUP, B-1 buka; model menulis "Pendaftaran batch B-0 masih dibuka." tanpa mengisi `kode_batch` ⇒ dahulu TERKIRIM, kini ditahan dan dieskalasi.
 * Jadwal CONTOH dari `world()`: KPK-CONTOH batch B-1 (Bandung, cut-off sekarang + 10 hari). Hasil = TERBUKTI SIMULASI.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { registrationClosedReason } from "@/modules/automation/card-commit-check";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { URL_PENDAFTARAN, addBatch, world, type World } from "../helpers/ai-world";
import { convId, inbound } from "../helpers/inbox";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(() => { resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const TIM = "Tim Admisi (CONTOH)";
const bodyOf = (s: { json?: unknown }) => (s.json as { text?: { body: string } }).text?.body ?? "";
const INTRO_TEXTS = new Set(["default", "komersial", "di_luar_knowledge", "minta_manusia", "waitlist"].map((r) => renderIntro(r as never, TIM)));
const answers = () => mock.sends().filter((s) => (s.json as { type?: string }).type !== "template" && !INTRO_TEXTS.has(bodyOf(s)));
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
const PROGRAM = { program: "KPK-CONTOH" }; // TANPA kode_batch: inti temuan
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
const escalation = async (conv: string) => (await q("select reason, routed from ai_escalations where conversation_id=$1", [conv]))[0];
const aiOutbound = async (conv: string) => (await q("select body from messages where conversation_id=$1 and direction='keluar' and source='ai'", [conv])).filter((r) => !INTRO_TEXTS.has(String(r.body))).length;

/** Batch KPK-CONTOH tambahan yang TIDAK boleh ditawarkan: cut-off lewat, status manual tutup/penuh, belum terbit (draft), atau diarsipkan. */
async function insertClosed(code: string, how: "cutoff_lewat" | "tutup" | "penuh" | "draft" | "diarsipkan") {
  const publish = how === "draft" ? "draft" : how === "diarsipkan" ? "diarsipkan" : "terbit";
  await ownerQuery(
    `insert into program_batches(kode, batch_code, program, skema, kota, manual_status, cutoff_at, training_dates, registration_url, price_text, internal_note, publish_status, published_by, published_at)
     values('KPK-CONTOH',$1,'Program contoh','Skema contoh','Bandung',$2, now() + ($3 * interval '1 day'), '20-22 Jan 2099', $4, 'Rp9.999.999', 'CATATAN-INTERNAL-RAHASIA', $5, $6, $7)`,
    [code, how === "tutup" ? "tutup" : how === "penuh" ? "penuh" : "buka", how === "cutoff_lewat" ? -2 : 10, URL_PENDAFTARAN, publish, publish === "draft" ? null : randomUUID(), publish === "draft" ? null : new Date()]);
}

/** Satu giliran: pesan pelanggan → model menjawab `jawaban` → hasil job. */
async function turn(x: World, pesan: string, jawaban: CompletionResult) {
  await inbound({ text: pesan });
  const conv = await convId(x.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]!.id as string;
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider(async (req) => { seen.push(req); return jawaban; });
  await fast(job);
  const r = await runAutomationJob(job, { provider });
  return { conv, job, r, seen };
}
async function expectHeld(t: Awaited<ReturnType<typeof turn>>) {
  expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:status_pendaftaran_tidak_sesuai" });
  expect(answers(), "0 jawaban terkirim").toHaveLength(0);
  expect(await aiOutbound(t.conv), "jawaban tidak dicatat").toBe(0);
  expect(await escalation(t.conv)).toMatchObject({ reason: "default", routed: true });
  expect(t.seen, "tanpa panggilan perbaikan gaya").toHaveLength(1);
}
const withClosed = (code: string, how: Parameters<typeof insertClosed>[1]): Promise<World> => world(async () => { await insertClosed(code, how); });

describe("@tahap-4 P104-1 pipeline: batch tutup disebut 'masih dibuka' walau batch lain program itu buka", () => {
  it("reproduksi auditor: B-0 cut-off lewat, B-1 buka, `kode_batch` kosong, 'Pendaftaran batch B-0 masih dibuka.' ⇒ TIDAK terkirim, dieskalasi", async () => {
    const x = await withClosed("B-0", "cutoff_lewat");
    const t = await turn(x, "Batch B-0 masih bisa daftar?", jawab("Pendaftaran batch B-0 masih dibuka, Bapak/Ibu.", PROGRAM));
    await expectHeld(t);
  });
  it("sebab 'tidak boleh ditawarkan' lain: status manual tutup, penuh, belum terbit (draft), diarsipkan ⇒ ditahan sama", async () => {
    for (const how of ["tutup", "penuh", "draft", "diarsipkan"] as const) {
      await resetDb(); mock.reset();
      const x = await withClosed("B-0", how);
      const t = await turn(x, "Batch B-0 masih bisa daftar?", jawab("Pendaftaran batch B-0 masih dibuka, Bapak/Ibu.", PROGRAM));
      expect(t.r, how).toMatchObject({ status: "ditahan", reason: "validasi:status_pendaftaran_tidak_sesuai" });
      expect(answers(), how).toHaveLength(0);
    }
  });
  it("bentuk pernyataan buka dan penulisan kode yang lain: 'masih bisa daftar', 'silakan mendaftar', 'kuota … masih tersedia', 'gelombang', penulisan 'B0'", async () => {
    for (const teks of [
      "Batch B-0 masih bisa daftar, Bapak/Ibu.",
      "Untuk batch B0, silakan mendaftar.",
      "Kuota batch B0 masih tersedia.",
      "Pendaftaran gelombang B-0 sedang berlangsung.",
    ]) {
      await resetDb(); mock.reset();
      const x = await withClosed("B-0", "cutoff_lewat");
      const t = await turn(x, "Batch B-0 masih bisa daftar?", jawab(teks, PROGRAM));
      expect(t.r, teks).toMatchObject({ status: "ditahan", reason: "validasi:status_pendaftaran_tidak_sesuai" });
      expect(answers(), teks).toHaveLength(0);
    }
  });
  it("model mengisi `kode_batch` batch yang BUKA tetapi teks menyebut batch yang tutup sebagai buka ⇒ ditahan (penyempitan oleh kode_batch tidak menutup celah teks)", async () => {
    const x = await withClosed("B-0", "cutoff_lewat");
    const t = await turn(x, "Batch B-0 masih bisa daftar?", jawab("Pendaftaran batch B-0 masih dibuka, Bapak/Ibu.", { ...PROGRAM, kode_batch: "B-1" }));
    await expectHeld(t);
  });
  it("alasan tahanan memuat kode batch yang disebut pada audit `automation.job_held` (tanpa isi chat), untuk penelusuran admin", async () => {
    const x = await withClosed("B-0", "cutoff_lewat");
    const t = await turn(x, "Batch B-0 masih bisa daftar?", jawab("Pendaftaran batch B-0 masih dibuka, Bapak/Ibu.", PROGRAM));
    await expectHeld(t);
    const [a] = await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [t.job]);
    expect(a!.metadata).toMatchObject({ reason: "validasi:status_pendaftaran_tidak_sesuai", program: "KPK-CONTOH", batchTutupDisebut: "B-0" });
    expect(JSON.stringify(a!.metadata)).not.toContain("masih dibuka"); // isi jawaban/chat tidak ikut tercatat
  });
});

describe("@tahap-4 P104-1 pipeline: kontrol positif — jawaban sah tetap terkirim", () => {
  it("batch yang disebut memang BUKA ('Pendaftaran batch B-1 masih dibuka') walau ada batch B-0 yang tutup ⇒ terkirim (dengan tautan resmi bila diminta)", async () => {
    const x = await withClosed("B-0", "cutoff_lewat");
    const t = await turn(x, "Batch B-1 masih bisa daftar?", jawab("Pendaftaran batch B-1 masih dibuka, silakan mendaftar.", { ...PROGRAM, sertakan_tautan: true }));
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
    expect(bodyOf(answers()[0]!)).toBe(`Pendaftaran batch B-1 masih dibuka, silakan mendaftar.\nLink pendaftaran: ${URL_PENDAFTARAN}`);
  });
  it("jawaban yang MEMBEDAKAN batch ('Batch B-0 sudah ditutup, tetapi pendaftaran batch B-1 masih dibuka.') terkirim: sebutan batch tutup yang jelas bertanda tutup tidak ditahan", async () => {
    const x = await withClosed("B-0", "cutoff_lewat");
    const t = await turn(x, "Batch B-0 masih bisa daftar?", jawab("Batch B-0 sudah ditutup, tetapi pendaftaran batch B-1 masih dibuka.", PROGRAM));
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
  });
  it("jawaban 'pendaftaran batch B-0 sudah ditutup' (tanpa pernyataan buka) tidak ditahan oleh aturan status", async () => {
    const x = await withClosed("B-0", "cutoff_lewat");
    const t = await turn(x, "Batch B-0 masih bisa daftar?", jawab("Mohon maaf, pendaftaran batch B-0 sudah ditutup.", PROGRAM));
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
  });
  it("tanpa batch tutup di jadwal: perilaku lama tidak berubah ('masih dibuka' terkirim)", async () => {
    const x = await world();
    const t = await turn(x, "Pendaftaran KPK-CONTOH masih dibuka?", jawab("Pendaftaran batch B-1 masih dibuka, silakan mendaftar.", PROGRAM));
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
  });
});

describe("@tahap-4 P104-1 titik komit: `registrationClosedReason` dengan batch yang disebut (fungsi, basis data nyata)", () => {
  it("batch yang disebut harus masih terbuka sendiri: B-1 buka + B-2 buka ⇒ null; B-1 sudah lewat cut-off sementara B-2 buka ⇒ 'batch_disebut_tidak_terbuka'; tanpa `disebut` perilaku lama", async () => {
    await world(); // B-1: cut-off sekarang + 10 hari
    await addBatch("KPK-CONTOH", { batch: "B-2", cutoffDays: 20 });
    const now = new Date();
    const later = new Date(now.getTime() + 11 * 86_400_000); // B-1 sudah lewat cut-off, B-2 masih buka
    const cek = (disebut: string[] | undefined, at = now, extra: { kodeBatch?: string | null; skema?: string | null } = {}) =>
      getDb().transaction((t) => registrationClosedReason(t, { kode: "KPK-CONTOH", kodeBatch: extra.kodeBatch ?? null, skema: extra.skema ?? null, ...(disebut ? { disebut } : {}) }, at, { allowSample: true }));
    expect(await cek(["B-1"])).toBeNull();
    expect(await cek(["B-1", "B-2"])).toBeNull();
    expect(await cek(["B-1"], later)).toBe("batch_disebut_tidak_terbuka");
    expect(await cek(["B-2"], later)).toBeNull();
    expect(await cek(["b-2"], later), "huruf besar/kecil tidak membedakan").toBeNull();
    expect(await cek(["B-1", "B-2"], later)).toBe("batch_disebut_tidak_terbuka");
    expect(await cek(undefined, later), "tanpa `disebut` = perilaku lama (batch lain masih buka)").toBeNull();
    expect(await cek([], later)).toBeNull();
    expect(await cek(["B-1"], later, { kodeBatch: "B-1" }), "kode_batch yang dinyatakan sudah tutup ⇒ alasan lama didahulukan").toBe("tidak_ada_jadwal_terbuka");
    const semuaLewat = new Date(now.getTime() + 25 * 86_400_000);
    expect(await cek(["B-2"], semuaLewat)).toBe("tidak_ada_jadwal_terbuka");
  });
});
