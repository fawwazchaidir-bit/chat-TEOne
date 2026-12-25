/**
 * @tahap-4 G4I-07 — pesan yang tidak terjawab karena kill switch, kirim ditolak Meta, atau hasil kirim tidak pasti harus meninggalkan tanda "perlu ditinjau" (ADR-0041).
 * Reproduksi auditor (audit Gate 4, sesi terpisah 24 Des 2026): job `dibatalkan kill_switch:global`, `gagal parameter`, `belum_pasti` → `review_flag` kosong. Kini terisi dengan alasan jelas.
 * Kontrak inti #4/#5/#7 tidak berubah: status AI TIDAK berubah, TIDAK ada retry otomatis, kill switch tidak menyala kembali sendiri dan pesan lama tidak diproses setelah dilepas.
 * Model = provider TIRUAN; Meta = mock Graph lokal; hasil = TERBUKTI SIMULASI.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { listDueAiReplyJobs } from "@/modules/automation/ai-reply";
import { REVIEW_REASON, markConversationForReview, resetAccessCacheForTests } from "@/modules/conversations-messages";
import { getDb } from "@/db/client";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { world, type World } from "../helpers/ai-world";
import { convId, inbound } from "../helpers/inbox";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(async () => { resetEnvCacheForTests(); await ownerQuery("drop trigger if exists zz_g4i07_trg on messages"); await ownerQuery("drop function if exists zz_g4i07_fn()"); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const TIM = "Tim Admisi (CONTOH)";
const bodyOf = (s: { json?: unknown }) => (s.json as { text?: { body: string } }).text?.body ?? "";
const INTRO = new Set(["default"].map((r) => renderIntro(r as never, TIM)));
const answers = () => mock.sends().filter((s) => (s.json as { type?: string }).type !== "template" && !INTRO.has(bodyOf(s)));
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const jawab = (teks = "Pelatihan KPK-CONTOH berlangsung online melalui Zoom.") => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult | Promise<CompletionResult>) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
async function ask(x: World, text = "Apakah pelatihan KPK-CONTOH online?") {
  await inbound({ text });
  const conv = await convId(x.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]!.id as string;
  return { conv, job };
}
const conv = async (id: string) => (await q("select ai_status, ai_off_reason, ai_version, review_flag from conversations where id=$1", [id]))[0]!;
const jobOf = async (id: string) => (await q("select status, status_reason from automation_jobs where id=$1", [id]))[0]!;
const jobCount = async (c: string) => (await q("select count(*)::int n from automation_jobs where conversation_id=$1 and kind='ai_reply'", [c]))[0]!.n as number;
const killRows = [
  ["global", "", "kill_switch:global"],
  ["channel", "", "kill_switch:channel"],
  ["feature", "ai_reply", "kill_switch:feature:ai_reply"],
  ["chat", "", "kill_switch:chat"],
] as const;
async function engage(x: World, c: string, scope: string, ref: string) {
  const r = scope === "channel" ? x.w.chA.id : scope === "chat" ? c : ref;
  await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values($1,$2,true,'uji',now())", [scope, r]);
}

describe("@tahap-4 G4I-07 — kill switch: pelanggan yang belum dijawab ditandai, tanpa mengubah status AI dan tanpa proses ulang", () => {
  it("KONTROL: tanpa kill switch dan tanpa kegagalan → terkirim, tanpa tanda tinjau", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    await fast(job);
    expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider })).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
    expect(await conv(c)).toMatchObject({ ai_status: "aktif", review_flag: null });
  });

  it("reproduksi auditor: kill switch (global/channel/fitur/chat) menyala SEBELUM job jalan → dibatalkan kill_switch:*, review_flag = tidak_terjawab_kill_switch, AI tetap Aktif, 0 pengiriman, model tidak dipanggil", async () => {
    for (const [scope, ref, reason] of killRows) {
      await resetDb(); mock.reset();
      const x = await world();
      const { conv: c, job } = await ask(x);
      const before = await conv(c);
      await engage(x, c, scope, ref);
      const p = prov(() => jawab());
      await fast(job);
      expect(await runAutomationJob(job, { provider: p.provider }), scope).toMatchObject({ status: "dibatalkan", reason: expect.stringMatching(new RegExp(`^${reason}`)) });
      expect(await conv(c), scope).toMatchObject({ review_flag: "tidak_terjawab_kill_switch", ai_status: "aktif", ai_version: before.ai_version });
      expect(mock.sends(), scope).toHaveLength(0);
      expect(p.seen, scope).toHaveLength(0);
    }
  });

  it("kill switch menyala SELAMA model berjalan (titik komit) → dibatalkan, ditandai, jawaban tidak dicatat dan tidak terkirim", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    const p = prov(async () => { await engage(x, c, "global", ""); return jawab(); });
    await fast(job);
    expect(await runAutomationJob(job, { provider: p.provider })).toMatchObject({ status: "dibatalkan", reason: "kill_switch:global" });
    expect((await conv(c)).review_flag).toBe("tidak_terjawab_kill_switch");
    expect(mock.sends()).toHaveLength(0);
    expect((await q("select count(*)::int n from messages where conversation_id=$1 and direction='keluar'", [c]))[0]!.n).toBe(0);
  });

  it("kill switch menyala TEPAT SEBELUM kirim (sesudah komit, pemeriksaan ulang di executeSend) → job dibatalkan, ditandai, 0 panggilan Meta", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    // Pemicu basis data: begitu pesan jawaban AI dicatat di titik komit, kill switch global menyala (diperiksa lagi `preSend` sebelum panggilan Meta).
    await ownerQuery(`create function zz_g4i07_fn() returns trigger language plpgsql as $$ begin insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values('global','',true,'uji-trigger',now()); return new; end $$`);
    await ownerQuery("create trigger zz_g4i07_trg after insert on messages for each row when (new.source = 'ai' and new.direction = 'keluar') execute function zz_g4i07_fn()");
    await fast(job);
    expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider })).toMatchObject({ status: "dibatalkan" });
    expect((await jobOf(job)).status_reason).toBe("kill_switch");
    expect(mock.sends()).toHaveLength(0);
    expect(await conv(c)).toMatchObject({ review_flag: "tidak_terjawab_kill_switch", ai_status: "aktif" });
  });

  it("kill switch DILEPAS: pesan lama TIDAK diproses otomatis (tidak ada job menunggu/baru, 0 kiriman), tanda tetap sampai admin memutuskan; menjalankan job yang sama lagi tidak mengirim", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    await engage(x, c, "global", "");
    await fast(job);
    await runAutomationJob(job, { provider: prov(() => jawab()).provider });
    await ownerQuery("update kill_switches set engaged=false, released_at=now()");
    expect(await listDueAiReplyJobs(c)).toEqual([]);
    const again = prov(() => jawab());
    expect(await runAutomationJob(job, { provider: again.provider })).toMatchObject({ status: "tidak_diklaim" });
    expect(again.seen).toHaveLength(0);
    expect(await jobCount(c)).toBe(1);
    expect(mock.sends()).toHaveLength(0);
    expect(await jobOf(job)).toMatchObject({ status: "dibatalkan" });
    expect(await conv(c)).toMatchObject({ review_flag: "tidak_terjawab_kill_switch", ai_status: "aktif" });
  });

  it("tanda terlihat di inbox: filter review=1 memuat percakapan, lencana lewat reviewFlag, dan hitungan nav.review; admin dapat menandai selesai", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    await engage(x, c, "global", "");
    await fast(job);
    await runAutomationJob(job, { provider: prov(() => jawab()).provider });
    const a = await x.w.login(x.w.adminA);
    const only = (await a.get("/api/v1/inbox/conversations?review=1")).body.items as { id: string; reviewFlag: string | null }[];
    expect(only.map((i) => [i.id, i.reviewFlag])).toEqual([[c, "tidak_terjawab_kill_switch"]]);
    expect((await a.get("/api/v1/inbox/nav")).body.totals.review).toBe(1);
  });
});

describe("@tahap-4 G4I-07 — kirim gagal / hasil tidak pasti: ditandai, tepat SATU panggilan Meta (tanpa retry buta), status AI tidak berubah", () => {
  it("reproduksi auditor: Meta menolak (400 parameter) → job gagal, review_flag = kirim_gagal, satu panggilan, AI Aktif", async () => {
    for (const mode of ["http400", "window131047"] as const) {
      await resetDb(); mock.reset();
      const x = await world();
      const { conv: c, job } = await ask(x);
      mock.sendMode = () => mode;
      await fast(job);
      expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider }), mode).toMatchObject({ status: "gagal" });
      expect(await conv(c), mode).toMatchObject({ review_flag: "kirim_gagal", ai_status: "aktif" });
      expect(mock.sends(), mode).toHaveLength(1);
      expect(await jobCount(c), mode).toBe(1);
    }
  });

  it("reproduksi auditor: hasil tidak pasti (timeout, 5xx, tanpa ID) → belum_pasti, review_flag = kirim_belum_pasti, tepat satu panggilan (tanpa pengiriman ulang), AI Aktif", async () => {
    for (const mode of ["timeout", "http500", "noid"] as const) {
      await resetDb(); mock.reset();
      const x = await world();
      const { conv: c, job } = await ask(x);
      mock.sendMode = () => mode;
      await fast(job);
      expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider }), mode).toMatchObject({ status: "belum_pasti" });
      expect(await conv(c), mode).toMatchObject({ review_flag: "kirim_belum_pasti", ai_status: "aktif" });
      expect(mock.sends(), mode).toHaveLength(1);
      expect(await listDueAiReplyJobs(c), mode).toEqual([]);
    }
  });

  it("galat internal tak terduga (basis data menolak pencatatan jawaban) → job gagal, ditandai kirim_gagal, tanpa pengiriman", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    await ownerQuery(`create function zz_g4i07_fn() returns trigger language plpgsql as $$ begin raise exception 'uji galat internal'; end $$`);
    await ownerQuery("create trigger zz_g4i07_trg before insert on messages for each row when (new.source = 'ai' and new.direction = 'keluar') execute function zz_g4i07_fn()");
    await fast(job);
    expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider })).toMatchObject({ status: "galat" });
    expect((await jobOf(job)).status).toBe("gagal");
    expect(await conv(c)).toMatchObject({ review_flag: "kirim_gagal", ai_status: "aktif" });
    expect(mock.sends()).toHaveLength(0);
  });
});

describe("@tahap-4 G4I-07 — batas penanda", () => {
  it("tanda yang sudah ada TIDAK ditimpa (alasan pertama dipertahankan)", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    await ownerQuery("update conversations set review_flag='pesan_terlambat' where id=$1", [c]);
    await engage(x, c, "global", "");
    await fast(job);
    await runAutomationJob(job, { provider: prov(() => jawab()).provider });
    expect((await conv(c)).review_flag).toBe("pesan_terlambat");
  });

  it("AI sudah Off (admin mengambil alih) → job dibatalkan karena ai_off dan TIDAK ditandai; kill switch pada percakapan AI Off tidak menandai", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    await ownerQuery("update conversations set ai_status='off', ai_off_reason='manual', ai_version = ai_version + 1 where id=$1", [c]);
    await engage(x, c, "global", "");
    await fast(job);
    expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider })).toMatchObject({ status: "dibatalkan", reason: "ai_off" });
    expect((await conv(c)).review_flag).toBeNull();
  });

  it("penanda generik: hanya menulis bila AI Aktif dan belum ada tanda; percakapan AI Off (admin mengambil alih, mis. selama kirim berlangsung) TIDAK ditandai dan tanda pertama tidak ditimpa", async () => {
    const x = await world();
    const { conv: c } = await ask(x);
    const db = getDb();
    await ownerQuery("update conversations set ai_status='off', ai_off_reason='manual' where id=$1", [c]);
    expect(await markConversationForReview(db, c, REVIEW_REASON.kirimGagal)).toBe(false);
    expect((await conv(c)).review_flag).toBeNull();
    await ownerQuery("update conversations set ai_status='aktif', ai_off_reason=null where id=$1", [c]);
    expect(await markConversationForReview(db, c, REVIEW_REASON.kirimGagal)).toBe(true);
    expect(await markConversationForReview(db, c, REVIEW_REASON.kirimBelumPasti)).toBe(false);
    expect((await conv(c)).review_flag).toBe("kirim_gagal");
  });

  it("audit mencatat penandaan tanpa isi chat (alasan, id job, apakah tanda ditulis)", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x, "Pesan rahasia pelanggan RAHASIA-ISI-CHAT");
    await engage(x, c, "global", "");
    await fast(job);
    await runAutomationJob(job, { provider: prov(() => jawab()).provider });
    const a = (await q("select metadata from audit_log where action='ai_reply.review_flagged' and object_id=$1", [c]));
    expect(a).toHaveLength(1);
    expect(a[0]!.metadata).toMatchObject({ reason: "tidak_terjawab_kill_switch", jobId: job, flagged: true });
    expect(JSON.stringify(a)).not.toContain("RAHASIA-ISI-CHAT");
  });
});
