/**
 * @tahap-6 PR B1 — PEMBUATAN JADWAL follow-up FU-1/FU-2 (`scheduleFollowUpAfterAiReply`; ADR-0046 §5; prompt tahap-6 §6 dan §9; D-06, D-07, D-58, D-59, D-60, D-61).
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal + provider AI tiruan); berstatus "Dibuat, belum diuji" sampai dijalankan. Hasil eksekusi dicatat di PR/laporan
 * Tahap 6; BUKAN bukti Meta nyata dan BUKAN bukti provider AI nyata. Semua data SINTETIS dan bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper.
 *
 * Yang diuji (sisi PEMBUATAN jadwal; pengiriman = tes runner, pembatalan = tes K1/K2, layanan admin = tes V):
 *  1. flag `follow_up` mati ⇒ tidak ada jadwal (perilaku Tahap 1–5 identik); template_whatsapp saja tidak membukanya;
 *  2. TANPA backfill: percakapan lama yang sudah dibalas AI sebelum flag menyala tidak pernah dijadwalkan; jadwal hanya lahir dari balasan AI BERIKUTNYA;
 *  3. jadwal lahir hanya dari jawaban AI yang berstatus berhasil lewat PIPELINE NYATA (webhook pelanggan → job `ai_reply` dengan provider tiruan → pesan AI diterima MockGraph → jadwal);
 *     job yang gagal/ditahan/dibatalkan/dieskalasi/hasil tidak pasti ⇒ 0 jadwal; kegagalan membuat jadwal tidak mengubah hasil job AI;
 *  4. setiap alasan tanpa jadwal (satu tes per alasan, `reason` persis);
 *  5. idempoten (`sudah_ada`), penggantian jadwal (`digantikan`), indeks unik parsial satu jadwal aktif per percakapan;
 *  6. rencana tersimpan: `plan_snapshot`, dua baris langkah, aturan waktu (4 pasangan T, pengaturan kustom, `now` simulasi, zona waktu organisasi), jadwal `selesai` bila kedua langkah dilewati;
 *  7. audit `follow_up.scheduled` tepat satu per jadwal, aktor `sistem:follow-up`, tanpa isi chat/teks FU/nomor; penjadwalan tidak mengirim/mengubah apa pun selain baris follow_up_*.
 *
 * PRINSIP WAKTU (lihat kepala `tests/helpers/tahap6-followup.ts`): `scheduleFollowUpAfterAiReply` menerima `now` (parameter) sehingga rencana dihitung pada waktu SIMULASI; jam database tetap jam nyata
 * (`created_at` jadwal diatur helper = waktu simulasi). Pada tes PIPELINE tidak ada `now` simulasi: pemicu = cap waktu webhook (±5 detik lalu) dan jadwal dihitung pada jam nyata, sehingga asersinya
 * berupa INVARIAN (jam kirim, urutan, jarak), bukan jam tertentu.
 *
 * ASERSI YANG PALING BERGANTUNG PADA DETAIL KODE (periksa dulu asumsi ini sebelum menuduh produksi bila ada yang gagal):
 *  • `kill_switch:<cakupan>` berbentuk "kill_switch:global" | "kill_switch:channel:<id>" | "kill_switch:feature:follow_up" | "kill_switch:chat:<id>" (checkAutomation memberi `by`);
 *  • tanpa jadwal tidak ada audit follow_up apa pun KECUALI `follow_up.opt_out_set` pada jalur opt-out historis;
 *  • urutan pemeriksaan di schedule.ts: sudah_ada → ai_tidak_aktif → perlu_ditinjau → channel → tim → opt_out → dijeda → kill switch → pemicu → waktu terbukti → balasan → sudah_berubah.
 */
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { setFollowUpOptOut } from "@/modules/follow-up/controls";
import { scheduleFollowUpAfterAiReply } from "@/modules/follow-up/schedule";
import { updateFollowUpSettings } from "@/modules/follow-up/settings";
import { world as aiWorld } from "../helpers/ai-world";
import { ownerQuery } from "../helpers/db";
import { convId, inbound, makeTeam } from "../helpers/inbox";
import type { SendMode } from "../helpers/mock-graph";
import { enableFollowUp, enableTemplates, markVerified, q } from "../helpers/tahap6";
import {
  CUSTOMER, DEFAULT_CUSTOMER_TEXT, FU_TEXT_1, FU_TEXT_2, addFuText, addMin, adminSaysDirect, archiveChannel, auditHasNoChatText, auditOf, convOf, customerSays, dueOf, fuMessages, fuWorld, jakartaHM,
  jakartaMinuteOfDay, localAt, makeOperational, makeTeamReady, recentLocalInstant, runAt, scheduleOf, scheduleRow, scheduleSeeded, seedRepliedConversation, setFuSettings, setKill, setOrgTimezone,
  stepIdOf, stepsOf, useFuHarness as installFuHarness, type FuWorld, type Seeded, type StepRow,
} from "../helpers/tahap6-followup";

const MIN = 60_000;
/** Jawaban AI yang dipakai tes pipeline Tahap 4 pada dunia uji AI yang sama (pertanyaan program KPK-CONTOH). */
const ANSWER = "Pelatihan KPK-CONTOH berlangsung online melalui Zoom. Boleh saya tahu nama dan kota asal Bapak/Ibu?";
/** Jawaban AI umum (tanpa menyebut program) untuk pesan pelanggan yang BUKAN pertanyaan program; pola yang sama dengan tes pipeline Tahap 4 ("halo" → sapaan). */
const GENERIC = "Halo Bapak/Ibu 😊 Boleh saya tahu nama dan kota asal Anda?";
/** Kalimat pelanggan unik: tidak boleh muncul di audit, plan_snapshot, atau log. Bukan frasa opt-out. */
const SENTINEL = "Kalimat pelanggan SENTINEL-FU-S1 untuk uji kebocoran (CONTOH)";
/** Teks FU yang melanggar aturan isi (tautan + nominal). Disisipkan lewat SQL, melewati `saveFollowUpText`. */
const BAD_TEXT = "Daftar sekarang di https://contoh.test/daftar hanya Rp 500.000 (CONTOH)";

// Alias non-"use…": pemasang hook vitest (bukan hook React); aturan rules-of-hooks akan menolak pemanggilan `useFuHarness` di tingkat berkas.
const { mock } = installFuHarness();
const fu = (o: { flag?: boolean; teamReady?: boolean } = {}): Promise<FuWorld> => fuWorld({ mockGraph: mock, ...o });
const T10 = () => recentLocalInstant(10, 0); // 10.00 WIB: FU-1 12.00 WIB (T+2j), FU-2 09.00 WIB esok hari (T+23j)

// ───────────────────────────── Pembaca/penegas lokal ─────────────────────────────
const count = async (sql: string, p: unknown[] = []): Promise<number> => Number((await q(sql, p))[0]!.n);
const countSchedules = () => count("select count(*)::int n from follow_up_schedules");
const countSteps = () => count("select count(*)::int n from follow_up_steps");
/** Nama aksi audit `follow_up*` yang terkait percakapan (objek = id percakapan, atau metadata.conversationId), urut id. audit_log TIDAK dikosongkan antar tes, jadi selalu dibatasi id percakapan. */
const fuAudit = async (convIds: string[]): Promise<string[]> =>
  (await q(
    "select action from audit_log where starts_with(action, 'follow_up') and (object_id = any($1::text[]) or metadata->>'conversationId' = any($1::text[])) order by id", [convIds],
  )).map((r) => r.action as string);
const controlsOf = async (conversationId: string) => (await q("select * from follow_up_chat_controls where conversation_id = $1", [conversationId]))[0] as Record<string, unknown> | undefined;

/** Tidak ada jadwal, baris langkah, pesan follow_up, maupun audit follow_up untuk percakapan itu (`audit` = aksi yang DIIZINKAN ada, mis. catatan opt-out historis). */
async function expectNoSchedule(conv: string, label: string, o: { audit?: string[] } = {}): Promise<void> {
  expect(await scheduleOf(conv), `${label}: jadwal`).toEqual([]);
  expect(await count("select count(*)::int n from follow_up_steps where conversation_id = $1", [conv]), `${label}: baris langkah`).toBe(0);
  expect(await fuMessages(conv), `${label}: pesan follow_up`).toEqual([]);
  expect(await fuAudit([conv]), `${label}: audit follow_up`).toEqual(o.audit ?? []);
}
/** Hasil seed (yang sudah memanggil penjadwal) harus tanpa jadwal dengan alasan persis. */
function expectSeedReason(s: Seeded, reason: string, label: string): void {
  expect({ scheduleId: s.scheduleId, reason: s.scheduleReason }, `${label}: hasil penjadwalan`).toEqual({ scheduleId: null, reason });
}
/** Jadwal BARU lahir (bukan sudah_ada, bukan tanpa jadwal): `{ scheduleId }` tanpa alasan. */
function expectCreated(r: { scheduleId: string | null; reason?: string | undefined }, label: string): string {
  expect(r.reason, `${label}: alasan (harus tidak ada)`).toBeUndefined();
  expect(r.scheduleId, `${label}: scheduleId`).toBeTruthy();
  return r.scheduleId as string;
}

/** Seed (yang sudah memanggil penjadwal) menghasilkan jadwal BARU: `scheduleId` terisi dan tanpa alasan. Mengembalikan id jadwal. */
const createdOf = (s: Seeded, label: string): string => expectCreated({ scheduleId: s.scheduleId, reason: s.scheduleReason }, label);

type StepSpec = { at: [h: number, m: number, dayOffset: number] } | { skip: string };
/** Langkah `step` terjadwal tepat pada jam-lokal (Asia/Jakarta) `at` relatif hari T, atau dilewati dengan alasan persis (due_at NULL). Bandingkan ISO supaya pesan gagal terbaca. */
function expectStep(steps: StepRow[], step: 1 | 2, spec: StepSpec, T: Date, label: string): void {
  const s = steps.find((x) => x.step === step);
  if (!s) throw new Error(`${label}: langkah ${step} tidak ada`);
  if ("at" in spec) {
    const want = localAt(T, spec.at[0], spec.at[1], spec.at[2]);
    expect({ status: s.status, reason: s.reason, due: s.dueAt?.toISOString() ?? null }, `${label}: FU-${step}`).toEqual({ status: "terjadwal", reason: null, due: want.toISOString() });
  } else {
    expect({ status: s.status, reason: s.reason, due: s.dueAt }, `${label}: FU-${step}`).toEqual({ status: "dilewati", reason: spec.skip, due: null });
  }
}

type RawMsg = { direction: "masuk" | "keluar"; source: "pelanggan" | "te_one" | "whatsapp_business_app" | "history" | "ai"; at: Date; status?: string | null; body?: string };
/** Menyisipkan satu pesan mentah (tanpa hook). Pesan masuk membawa `provider_ts` = `at`; `status` hanya untuk pesan keluar. `source: history` ⇒ `is_history` (CHECK konsistensi). */
async function insertMsg(conversationId: string, o: RawMsg): Promise<string> {
  const r = await ownerQuery(
    `insert into messages(conversation_id, channel_id, direction, source, type, body, provider_message_id, provider_ts, received_at, status, is_history)
     select id, channel_id, $2::text, $3::text, 'text', $4::text, $5::text, case when $2::text = 'masuk' then $6::timestamptz else null end, $6::timestamptz, $7::text, $8::boolean from conversations where id = $1 returning id`,
    [conversationId, o.direction, o.source, o.body ?? "Pesan uji (CONTOH)", `wamid.uji.fu-s.${randomUUID().slice(0, 12)}`, o.at, o.status ?? null, o.source === "history"]);
  if (!r.rows[0]) throw new Error("insertMsg: percakapan tidak ditemukan");
  return r.rows[0].id as string;
}

// ═════════════════════════════════════ 1. Flag mati ═════════════════════════════════════
describe("@tahap-6 follow-up jadwal: flag follow_up MATI ⇒ tidak ada jadwal (perilaku Tahap 1–5 identik)", () => {
  it("flag mati (eksplisit) ⇒ {scheduleId:null, reason:'flag_mati'}; 0 jadwal, 0 langkah, 0 audit follow_up, pesan percakapan tidak bertambah, 0 panggilan ke Meta; gerbang flag mendahului pembacaan percakapan", async () => {
    const w = await fu({ flag: false });
    const s = await seedRepliedConversation(w); // seed memanggil penjadwal dengan flag mati
    expectSeedReason(s, "flag_mati", "seed");
    const msgBefore = await count("select count(*)::int n from messages where conversation_id = $1", [s.conversationId]);
    const r = await scheduleFollowUpAfterAiReply({ conversationId: s.conversationId, coverageMessageId: s.triggerMessageId, replyMessageId: s.replyMessageId, now: s.scheduleNow });
    expect(r).toEqual({ scheduleId: null, reason: "flag_mati" });
    // gerbang flag keluar SEBELUM membaca percakapan: id acak pun menghasilkan alasan yang sama (bukan percakapan_tidak_ada)
    expect(await scheduleFollowUpAfterAiReply({ conversationId: randomUUID(), coverageMessageId: randomUUID(), replyMessageId: randomUUID() })).toEqual({ scheduleId: null, reason: "flag_mati" });
    expect(await countSchedules(), "baris jadwal").toBe(0);
    expect(await countSteps(), "baris langkah").toBe(0);
    await expectNoSchedule(s.conversationId, "flag mati");
    expect(await count("select count(*)::int n from messages where conversation_id = $1", [s.conversationId]), "jumlah pesan").toBe(msgBefore);
    expect(await controlsOf(s.conversationId), "tidak ada baris kendali").toBeUndefined();
    expect(mock.calls, "panggilan ke Meta").toHaveLength(0);
    expect(await convOf(s.conversationId)).toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 0, review_flag: null });
  });

  it("tanpa baris override sama sekali (keadaan bawaan) flag MATI; jadwal baru lahir tepat setelah flag dinyalakan eksplisit — satu-satunya gerbangnya adalah flag", async () => {
    const w = await fu({ flag: false });
    await ownerQuery("delete from feature_flag_overrides where key = 'follow_up'");
    expect(await count("select count(*)::int n from feature_flag_overrides where key = 'follow_up'")).toBe(0);
    const s = await seedRepliedConversation(w, { schedule: false });
    expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: "flag_mati" });
    await enableFollowUp(true);
    const id = expectCreated(await scheduleSeeded(s), "setelah flag menyala");
    expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "aktif", cancelReason: null }]);
  });

  it("flag template_whatsapp yang menyala SENDIRIAN tidak membuka penjadwalan follow-up (dua flag terpisah, masukan peninjauan PR #105)", async () => {
    const w = await fu({ flag: false });
    await enableTemplates(true);
    const s = await seedRepliedConversation(w);
    expectSeedReason(s, "flag_mati", "template saja");
    expect(await countSchedules()).toBe(0);
    await expectNoSchedule(s.conversationId, "template_whatsapp saja");
  });
});

// ═════════════════════════════════════ 2. Tanpa backfill ═════════════════════════════════════
describe("@tahap-6 follow-up jadwal: TANPA backfill (event-driven; CCP: menyalakan flag tidak membuat jadwal untuk percakapan lama)", () => {
  it("empat percakapan sudah dibalas AI SEBELUM flag menyala (tim siap, AI aktif) ⇒ setelah flag dinyalakan dan runAt berulang pada banyak waktu: 0 jadwal, 0 langkah, 0 pesan follow_up, 0 panggilan Meta", async () => {
    const w = await fu({ flag: false });
    const T = T10();
    const seeds = [
      await seedRepliedConversation(w, { triggerAt: T }),
      await seedRepliedConversation(w, { triggerAt: addMin(T, 5) }),
      await seedRepliedConversation(w, { channel: "B", team: w.teamK, triggerAt: T }), // tim siap: ketiadaan jadwal BUKAN karena tim belum siap
      await seedRepliedConversation(w, { team: w.teamK, triggerAt: addMin(T, 10) }),
    ];
    seeds.forEach((s, i) => expectSeedReason(s, "flag_mati", `percakapan lama #${i + 1}`));
    await enableFollowUp(true);
    for (const mins of [119, 120, 121, 150, 23 * 60, 25 * 60]) {
      const r = await runAt(addMin(T, mins));
      expect(r, `runAt(T+${mins} menit): ${JSON.stringify(r)}`).toMatchObject({ claimed: 0, sent: 0, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
    }
    expect(await countSchedules(), "jadwal").toBe(0);
    expect(await countSteps(), "langkah").toBe(0);
    for (const s of seeds) await expectNoSchedule(s.conversationId, `percakapan ${s.customerId}`);
    expect(mock.calls, "panggilan Meta").toHaveLength(0);
  });

  it("sesudah flag menyala, jadwal lahir HANYA dari balasan AI berikutnya pada percakapan lama: giliran baru ⇒ jadwal dihitung dari pemicu giliran baru; percakapan lama lain tetap tanpa jadwal", async () => {
    const w = await fu({ flag: false });
    const T = T10();
    const old1 = await seedRepliedConversation(w, { triggerAt: T });
    const old2 = await seedRepliedConversation(w, { triggerAt: T });
    expectSeedReason(old1, "flag_mati", "lama #1");
    expectSeedReason(old2, "flag_mati", "lama #2");
    await enableFollowUp(true);
    const turn = await seedRepliedConversation(w, { conversationId: old1.conversationId, triggerAt: addMin(T, 90) });
    const id = createdOf(turn, "giliran baru");
    expect(await scheduleOf(old1.conversationId)).toEqual([{ id, status: "aktif", cancelReason: null }]);
    expect(await scheduleOf(old2.conversationId)).toEqual([]);
    const row = await scheduleRow(id);
    expect(row.trigger_message_id, "pemicu = pesan giliran BARU, bukan pesan lama").toBe(turn.triggerMessageId);
    expect(row.trigger_message_id).not.toBe(old1.triggerMessageId);
    expect((row.trigger_at as Date).getTime()).toBe(addMin(T, 90).getTime());
    expect(await count("select count(*)::int n from follow_up_schedules where trigger_message_id = $1", [old1.triggerMessageId]), "tidak ada jadwal untuk pemicu lama").toBe(0);
    await expectNoSchedule(old2.conversationId, "percakapan lama lain");
  });
});

// ═════════════════════════════════════ 3. Pipeline nyata (webhook → job AI → pesan AI → jadwal) ═════════════════════════════════════
describe("@tahap-6 follow-up jadwal: jadwal lahir hanya dari jawaban AI berhasil lewat PIPELINE nyata (provider AI tiruan + MockGraph)", () => {
  type AiX = Awaited<ReturnType<typeof aiFuWorld>>;
  beforeEach(() => { process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
  afterEach(() => { delete process.env.AI_REPLY_DELAY_MS; resetEnvCacheForTests(); });

  /** Dunia AI (agent + kartu + knowledge SINTETIS di channel Admisi contoh) + follow-up: flag menyala, tim agent = tim default channel dan siap (diaktifkan + teks FU-1/FU-2). */
  async function aiFuWorld(o: { flag?: boolean; teamEnabled?: boolean } = {}) {
    const x = await aiWorld();
    await markVerified([x.w.chA.id, x.w.chB.id]);
    await enableFollowUp(o.flag !== false);
    await ownerQuery("update channels set default_team_id = $2 where id = $1", [x.w.chA.id, x.team]); // percakapan hasil webhook mendapat tim ini
    await makeTeamReady(x.team, { enabled: o.teamEnabled !== false });
    return x;
  }
  /** Pesan pelanggan masuk lewat webhook → subscriber membuat job `ai_reply` (jeda besar: belum berjalan). */
  async function ask(x: AiX, text: string, o: { ts?: string } = {}) {
    await inbound({ text, ts: o.ts });
    const conv = await convId(x.w.chA.id);
    const job = (await q("select id from automation_jobs where conversation_id = $1 and kind = 'ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string | undefined;
    if (!job) throw new Error("ask: job ai_reply tidak terbentuk");
    return { conv, job };
  }
  const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
  const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
  const jawab = (teks: string): CompletionResult => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
  const eskalasi = (alasan: string): CompletionResult => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan: "ringkasan uji (CONTOH)" }));
  function prov(respond: (req: CompletionRequest, n: number) => CompletionResult | Promise<CompletionResult>) {
    const seen: CompletionRequest[] = [];
    const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
    return { provider, seen };
  }
  const run = (jobId: string, provider: AiProvider) => runAutomationJob(jobId, { provider });
  const lastCustomerMsg = async (conv: string) => (await q("select id, provider_ts from messages where conversation_id = $1 and direction = 'masuk' order by received_at desc, id desc limit 1", [conv]))[0] as { id: string; provider_ts: Date };
  const aiMsgs = (conv: string) => q("select id, status from messages where conversation_id = $1 and direction = 'keluar' and source = 'ai'", [conv]);

  it("ujung-ke-ujung: webhook pelanggan → job ai_reply → pesan AI diterima MockGraph → jadwal aktif dengan pemicu = pesan pelanggan, balasan = pesan AI, dua langkah di jam kirim; ai-reply.ts memanggil penjadwal HANYA sesudah job selesai", async () => {
    const x = await aiFuWorld();
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    expect(await scheduleOf(conv), "belum ada jadwal sebelum jawaban AI").toEqual([]);
    const p = prov(() => jawab(ANSWER));
    await fast(job);
    expect(await run(job, p.provider)).toMatchObject({ status: "selesai" });
    expect(p.seen, "model dipanggil sekali").toHaveLength(1);
    expect(mock.sends(), "tepat satu POST (jawaban AI); penjadwalan tidak mengirim apa pun").toHaveLength(1);

    const trig = await lastCustomerMsg(conv);
    const [reply] = await aiMsgs(conv);
    expect(reply, "pesan AI tercatat").toMatchObject({ status: expect.stringMatching(/diterima_api|terkirim|diterima|dibaca/) });
    const scheds = await scheduleOf(conv);
    expect(scheds, "tepat satu jadwal aktif").toEqual([{ id: expect.any(String), status: "aktif", cancelReason: null }]);
    const id = scheds[0]!.id;
    const row = await scheduleRow(id);
    expect(row).toMatchObject({ conversation_id: conv, channel_id: x.w.chA.id, team_id: x.team, trigger_message_id: trig.id, reply_message_id: reply!.id, status: "aktif" });
    expect(row.ai_version, "ai_version = versi status AI percakapan saat ini").toBe((await convOf(conv)).ai_version);
    const T = row.trigger_at as Date;
    expect(T.getTime(), "T = cap waktu PENYEDIA pesan pelanggan (bukan waktu kedatangan)").toBe(trig.provider_ts.getTime());

    const steps = await stepsOf(id);
    for (const st of steps) {
      expect({ step: st.step, status: st.status, reason: st.reason, dueNotNull: st.dueAt !== null }, `T=${T.toISOString()}`).toEqual({ step: st.step, status: "terjadwal", reason: null, dueNotNull: true });
      const m = jakartaMinuteOfDay(st.dueAt!);
      expect(m, `FU-${st.step} due ${st.dueAt!.toISOString()} (${jakartaHM(st.dueAt!)} WIB) harus di dalam jam kirim 08.00–21.25 (batas 21.30 dikurangi margin)`).toBeGreaterThanOrEqual(480);
      expect(m, `FU-${st.step} jam kirim`).toBeLessThanOrEqual(1285);
    }
    expect(dueOf(steps, 1).getTime(), "FU-1 tidak lebih awal dari T+2 jam").toBeGreaterThanOrEqual(addMin(T, 120).getTime());
    expect(dueOf(steps, 2).getTime(), "FU-2 tidak lebih lambat dari T+23 jam").toBeLessThanOrEqual(addMin(T, 23 * 60).getTime());
    expect(dueOf(steps, 2).getTime() - dueOf(steps, 1).getTime(), "jarak FU-1→FU-2 ≥ 3 jam (D-07)").toBeGreaterThanOrEqual(3 * 60 * MIN);

    const sched = await auditOf("follow_up.scheduled", id);
    expect(sched).toHaveLength(1);
    expect(sched[0]).toMatchObject({ actor_label: "sistem:follow-up", result: "success" });
    expect(await auditHasNoChatText(["Apakah pelatihan KPK-CONTOH online?", ANSWER, FU_TEXT_1, FU_TEXT_2, CUSTOMER])).toBe(true);
    // belum jatuh tempo ⇒ runner tidak mengirim apa pun; status AI tidak berubah oleh penjadwalan
    expect(await runAt(addMin(T, 119)), "sebelum FU-1 jatuh tempo").toMatchObject({ claimed: 0, sent: 0 });
    expect(await fuMessages(conv)).toEqual([]);
    expect(mock.sends()).toHaveLength(1);
    expect(await convOf(conv)).toMatchObject({ ai_status: "aktif", ai_off_reason: null, review_flag: null });
  });

  it("dua pesan pelanggan berurutan dijawab SATU jawaban: job awal digantikan (0 jadwal), job akhir selesai ⇒ SATU jadwal dengan pemicu = pesan pelanggan TERAKHIR yang tercakup", async () => {
    const x = await aiFuWorld();
    const a = await ask(x, "pesan pertama", { ts: String(Math.floor(Date.now() / 1000) - 30) });
    const b = await ask(x, "pesan kedua menyusul", { ts: String(Math.floor(Date.now() / 1000) - 20) });
    expect(a.job).not.toBe(b.job);
    const p = prov(() => jawab(GENERIC));
    await fast(a.job); await fast(b.job);
    expect(await run(a.job, p.provider)).toMatchObject({ status: "dibatalkan", reason: "digantikan_pesan_baru" });
    expect(await scheduleOf(a.conv), "job yang digantikan tidak membuat jadwal").toEqual([]);
    expect(await run(b.job, p.provider)).toMatchObject({ status: "selesai" });
    const scheds = await scheduleOf(a.conv);
    expect(scheds).toHaveLength(1);
    const second = (await q("select id from messages where conversation_id = $1 and body = 'pesan kedua menyusul'", [a.conv]))[0]!.id as string;
    expect((await scheduleRow(scheds[0]!.id)).trigger_message_id, "pemicu = pesan terakhir yang tercakup jawaban").toBe(second);
    expect(await countSchedules()).toBe(1);
  });

  const FAIL_CASES: { label: string; jobStatus: string; text?: string; mode?: SendMode; sends?: number; provider: () => CompletionResult; arrange?: (x: AiX, conv: string) => Promise<void> }[] = [
    { label: "galat model (timeout) ⇒ ditahan (eskalasi sistem boleh mengirim pengantar, bukan jawaban)", jobStatus: "ditahan", provider: () => ({ ok: false, category: "timeout", httpStatus: null, detail: "waktu habis", latencyMs: 1 }) },
    { label: "model memutuskan eskalasi ⇒ ditahan (AI Off eskalasi)", jobStatus: "ditahan", text: "saya mau bicara dengan manusia", provider: () => eskalasi("minta_manusia") },
    {
      label: "AI Off sebelum job berjalan ⇒ dibatalkan", jobStatus: "dibatalkan", sends: 0, provider: () => jawab(ANSWER),
      arrange: async (_x, conv) => { await ownerQuery("update conversations set ai_status = 'off', ai_off_reason = 'admin_mengambil_alih', ai_version = ai_version + 1 where id = $1", [conv]); },
    },
    {
      label: "kill switch fitur ai_reply menyala ⇒ dibatalkan", jobStatus: "dibatalkan", sends: 0, provider: () => jawab(ANSWER),
      arrange: async () => { await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values('feature','ai_reply',true,'uji follow-up (CONTOH)',now())"); },
    },
    { label: "Meta menolak (HTTP 400) ⇒ gagal", jobStatus: "gagal", mode: "http400", sends: 1, provider: () => jawab(ANSWER) },
    { label: "hasil kirim tidak pasti (respons tanpa ID) ⇒ belum_pasti", jobStatus: "belum_pasti", mode: "noid", sends: 1, provider: () => jawab(ANSWER) },
  ];
  it.each(FAIL_CASES)("job AI TIDAK berhasil: $label ⇒ 0 jadwal, 0 langkah, 0 pesan follow_up, 0 audit follow_up (jadwal hanya lahir dari balasan yang benar-benar diterima penyedia)", async (c) => {
    const x = await aiFuWorld();
    const { conv, job } = await ask(x, c.text ?? "Apakah pelatihan KPK-CONTOH online?");
    if (c.arrange) await c.arrange(x, conv);
    if (c.mode) { const m = c.mode; mock.sendMode = () => m; }
    await fast(job);
    expect(await run(job, prov(c.provider).provider), c.label).toMatchObject({ status: c.jobStatus });
    if (c.sends !== undefined) expect(mock.sends(), `${c.label}: jumlah POST ke Meta`).toHaveLength(c.sends);
    expect(await countSchedules(), `${c.label}: jadwal`).toBe(0);
    await expectNoSchedule(conv, c.label);
  });

  it("tim channel belum diaktifkan follow-up ⇒ jawaban AI TETAP terkirim, job selesai, tetapi 0 jadwal (tim_tidak_aktif tidak mengganggu pipeline AI)", async () => {
    const x = await aiFuWorld({ teamEnabled: false });
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    await fast(job);
    expect(await run(job, prov(() => jawab(ANSWER)).provider)).toMatchObject({ status: "selesai" });
    expect(mock.sends()).toHaveLength(1);
    await expectNoSchedule(conv, "tim belum diaktifkan");
    expect(await convOf(conv)).toMatchObject({ ai_status: "aktif" });
  });

  it("flag follow_up MATI: pipeline AI berjalan identik (job selesai, satu POST, AI tetap aktif) tanpa jadwal, tanpa baris kendali, tanpa audit follow_up", async () => {
    const x = await aiFuWorld({ flag: false });
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    await fast(job);
    expect(await run(job, prov(() => jawab(ANSWER)).provider)).toMatchObject({ status: "selesai" });
    expect(mock.sends()).toHaveLength(1);
    expect(await aiMsgs(conv)).toHaveLength(1);
    await expectNoSchedule(conv, "flag mati");
    expect(await controlsOf(conv)).toBeUndefined();
    expect(await countSchedules()).toBe(0);
    expect(await convOf(conv)).toMatchObject({ ai_status: "aktif", ai_off_reason: null, review_flag: null });
  });

  it("opt-out HISTORIS lewat pipeline nyata: pelanggan menulis \"Stop.\" saat flag MATI (hook tidak mencatat), flag dinyalakan, AI menjawab ⇒ penjadwal memindai riwayat: opt-out `pelanggan` tercatat, 0 jadwal; AI TETAP aktif dan tidak ada pesan konfirmasi tambahan", async () => {
    const x = await aiFuWorld();
    await enableFollowUp(false);
    const { conv, job } = await ask(x, "Stop.");
    expect(await controlsOf(conv), "flag mati saat pesan masuk ⇒ tidak ada penulisan kendali").toBeUndefined();
    await enableFollowUp(true);
    await fast(job);
    expect(await run(job, prov(() => jawab(GENERIC)).provider)).toMatchObject({ status: "selesai" });
    expect(mock.sends(), "hanya jawaban AI (tanpa pesan konfirmasi opt-out)").toHaveLength(1);
    const trig = await lastCustomerMsg(conv);
    expect(await controlsOf(conv)).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: trig.id, opt_out_phrase: "stop" });
    expect(await auditOf("follow_up.opt_out_set", conv)).toEqual([expect.objectContaining({ actor_label: "sistem:follow-up", metadata: expect.objectContaining({ source: "pelanggan", phrase: "stop", messageId: trig.id }) })]);
    await expectNoSchedule(conv, "opt-out historis", { audit: ["follow_up.opt_out_set"] });
    expect(await convOf(conv), "opt-out tidak mematikan AI").toMatchObject({ ai_status: "aktif", ai_off_reason: null });
    expect(await auditHasNoChatText(["Stop."])).toBe(true);
  });

  it("kegagalan MEMBUAT jadwal tidak mengubah hasil job AI: pembuatan jadwal digagalkan di database ⇒ job tetap `selesai`, jawaban AI tetap terkirim, tidak ada jadwal, galat hanya dicatat (tanpa isi chat), AI tetap aktif tanpa tanda tinjau", async () => {
    const x = await aiFuWorld();
    const { conv, job } = await ask(x, SENTINEL);
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await ownerQuery("drop trigger if exists zz_s_fu_gagal_trg on follow_up_schedules");
    await ownerQuery("drop function if exists zz_s_fu_gagal_fn()");
    await ownerQuery(`create function zz_s_fu_gagal_fn() returns trigger language plpgsql as $$ begin raise exception 'uji: pembuatan jadwal follow-up digagalkan'; end $$`);
    await ownerQuery("create trigger zz_s_fu_gagal_trg before insert on follow_up_schedules for each row execute function zz_s_fu_gagal_fn()");
    try {
      await fast(job);
      expect(await run(job, prov(() => jawab(GENERIC)).provider)).toEqual({ status: "selesai" });
      expect((await q("select status from automation_jobs where id = $1", [job]))[0]).toMatchObject({ status: "selesai" });
      expect(mock.sends(), "jawaban AI tetap terkirim").toHaveLength(1);
      expect(await aiMsgs(conv)).toHaveLength(1);
      expect(await countSchedules(), "tidak ada jadwal").toBe(0);
      expect(await convOf(conv)).toMatchObject({ ai_status: "aktif", ai_off_reason: null, review_flag: null });
      const logged = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(logged.some((l) => l.includes("[ai-reply] jadwal follow-up gagal dibuat untuk job")), `galat dicatat: ${JSON.stringify(logged)}`).toBe(true);
      expect(logged.join("\n"), "log tanpa isi chat").not.toContain(SENTINEL);
    } finally {
      spy.mockRestore();
      await ownerQuery("drop trigger if exists zz_s_fu_gagal_trg on follow_up_schedules");
      await ownerQuery("drop function if exists zz_s_fu_gagal_fn()");
    }
  });
});

// ═════════════════════════════════════ 4. Alasan tanpa jadwal (satu tes per alasan) ═════════════════════════════════════
describe("@tahap-6 follow-up jadwal: alasan TANPA jadwal (reason persis; 0 jadwal/langkah/pesan/audit)", () => {
  it("ai_tidak_aktif: AI Off apa pun (6 alasan) ⇒ tidak ada jadwal (§7: AI Off apa pun membatalkan; batas jujur ADR-0046 §9); AI aktif kembali ⇒ jadwal lahir dengan ai_version TERBARU", async () => {
    const w = await fu();
    const off = await seedRepliedConversation(w, { aiStatus: "off" });
    expectSeedReason(off, "ai_tidak_aktif", "seed AI off");
    await expectNoSchedule(off.conversationId, "seed AI off");
    for (const why of ["admin_mengambil_alih", "admin_membalas", "eskalasi", "balasan_dari_hp", "kill_switch", "manual"]) {
      const s = await seedRepliedConversation(w, { schedule: false });
      await ownerQuery("update conversations set ai_status = 'off', ai_off_reason = $2, ai_version = ai_version + 1 where id = $1", [s.conversationId, why]);
      expect(await scheduleSeeded(s), why).toEqual({ scheduleId: null, reason: "ai_tidak_aktif" });
      await expectNoSchedule(s.conversationId, `AI Off ${why}`);
    }
    const back = await seedRepliedConversation(w, { schedule: false });
    await ownerQuery("update conversations set ai_status = 'off', ai_off_reason = 'manual', ai_version = ai_version + 1 where id = $1", [back.conversationId]);
    await ownerQuery("update conversations set ai_status = 'aktif', ai_off_reason = null, ai_version = ai_version + 1 where id = $1", [back.conversationId]);
    const id = expectCreated(await scheduleSeeded(back), "AI aktif kembali");
    expect((await scheduleRow(id)).ai_version, "versi saat jadwal dibuat").toBe(2);
  });

  it("perlu_ditinjau: percakapan bertanda review_flag tidak dijadwalkan; tanda dihapus ⇒ jadwal lahir", async () => {
    const w = await fu();
    const s = await seedRepliedConversation(w, { schedule: false });
    await ownerQuery("update conversations set review_flag = 'kirim_gagal' where id = $1", [s.conversationId]);
    expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: "perlu_ditinjau" });
    await expectNoSchedule(s.conversationId, "perlu ditinjau");
    await ownerQuery("update conversations set review_flag = null where id = $1", [s.conversationId]);
    expectCreated(await scheduleSeeded(s), "tanda dihapus");
  });

  it("channel_tidak_aktif: channel diarsipkan ⇒ tidak ada jadwal; channel lain yang aktif tetap mendapat jadwal", async () => {
    const w = await fu();
    await archiveChannel(w.chA.id);
    const a = await seedRepliedConversation(w);
    expectSeedReason(a, "channel_tidak_aktif", "channel diarsipkan");
    await expectNoSchedule(a.conversationId, "channel diarsipkan");
    const b = await seedRepliedConversation(w, { channel: "B", team: w.teamK }); // Hotline contoh tidak diarsipkan; tim siap
    createdOf(b, "channel lain");
  });

  it("channel_operasional: channel bertanda operasional tidak pernah dijadwalkan (AGENTS §3.1); channel non-operasional dengan tim siap tetap mendapat jadwal", async () => {
    const w = await fu();
    await makeOperational(w.chA.id);
    const a = await seedRepliedConversation(w);
    expectSeedReason(a, "channel_operasional", "channel operasional");
    await expectNoSchedule(a.conversationId, "channel operasional");
    const b = await seedRepliedConversation(w, { channel: "B", team: w.teamK });
    createdOf(b, "channel non-operasional");
  });

  it("tim_tidak_aktif: tanpa tim; tim tidak diaktifkan; teks FU-1 atau FU-2 kosong; tim tanpa pengaturan; versi teks TERBARU tidak valid; tim nonaktif di tabel teams; Hotline (tim belum siap) — semuanya tanpa jadwal; tim lain yang siap tetap berjadwal", async () => {
    const w = await fu();
    const mkTeam = async (label: string, o?: Parameters<typeof makeTeamReady>[1]) => { const t = await makeTeam(`Tim uji ${label} (CONTOH)`); if (o) await makeTeamReady(t, o); return t; };
    const noTexts = await mkTeam("tanpa pengaturan");
    const disabled = await mkTeam("dimatikan", { enabled: false });
    const noText2 = await mkTeam("tanpa FU-2", { text2: null });
    const noText1 = await mkTeam("tanpa FU-1", { text1: null });
    const badNewest = await mkTeam("versi terbaru tidak valid", {});
    await addFuText(badNewest, 2, BAD_TEXT); // versi 2 = teks yang kini melanggar aturan isi; versi 1 yang lama sah TIDAK dipakai
    const inactive = await mkTeam("nonaktif", {});
    await ownerQuery("update teams set is_active = false where id = $1", [inactive]);
    const cases: [string, Seeded][] = [
      ["tanpa tim (team_id NULL)", await seedRepliedConversation(w, { team: null })],
      ["tim tanpa baris pengaturan dan tanpa teks", await seedRepliedConversation(w, { team: noTexts })],
      ["tim tidak diaktifkan (enabled=false)", await seedRepliedConversation(w, { team: disabled })],
      ["teks FU-2 kosong", await seedRepliedConversation(w, { team: noText2 })],
      ["teks FU-1 kosong", await seedRepliedConversation(w, { team: noText1 })],
      ["versi teks terbaru tidak valid (tautan + nominal)", await seedRepliedConversation(w, { team: badNewest })],
      ["tim nonaktif di tabel teams", await seedRepliedConversation(w, { team: inactive })],
      ["Hotline: tim default belum diaktifkan", await seedRepliedConversation(w, { channel: "B" })],
    ];
    for (const [label, s] of cases) {
      expectSeedReason(s, "tim_tidak_aktif", label);
      await expectNoSchedule(s.conversationId, label);
    }
    expect(await countSchedules()).toBe(0);
    for (const t of [w.teamA, w.teamK]) { // kontrol: tim siap = tim channel default dan tim lain, keduanya berjadwal
      const s = await seedRepliedConversation(w, { team: t });
      createdOf(s, `tim siap ${t}`);
    }
  });

  it("opt_out: opt-out yang sudah tercatat (admin) ⇒ tanpa jadwal dan baris kendali tidak berubah; dicabut ⇒ jadwal lahir", async () => {
    const w = await fu();
    const s = await seedRepliedConversation(w, { schedule: false });
    await ownerQuery("insert into follow_up_chat_controls(conversation_id, opted_out_at, opt_out_source) values($1, now(), 'admin')", [s.conversationId]);
    expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: "opt_out" });
    await expectNoSchedule(s.conversationId, "opt-out admin");
    expect(await controlsOf(s.conversationId)).toMatchObject({ opt_out_source: "admin", opt_out_message_id: null, opt_out_phrase: null });
    await ownerQuery("update follow_up_chat_controls set opted_out_at = null, opt_out_source = null where conversation_id = $1", [s.conversationId]);
    expectCreated(await scheduleSeeded(s), "opt-out dicabut");
  });

  it("opt-out DICABUT admin (setFollowUpOptOut false) ⇒ balasan AI BERIKUTNYA dapat membuat jadwal baru walau pesan \"stop\" lama masih ada di riwayat (D-61: berlaku sampai dicabut eksplisit; pencabutan tidak boleh dibatalkan diam-diam oleh pemindaian riwayat) — KONTRAK; lihat laporan bila gagal dengan reason 'opt_out'", async () => {
    const w = await fu();
    const T = T10();
    const s = await seedRepliedConversation(w, { text: "stop", triggerAt: T, schedule: false });
    expect(await scheduleSeeded(s), "opt-out historis tercatat").toEqual({ scheduleId: null, reason: "opt_out" });
    const revoked = await setFollowUpOptOut(w.controller.ctx, s.conversationId, false); // admin berizin followup.control + chat.view pada channel itu
    expect(revoked).toMatchObject({ optedOut: false, changed: true });
    expect(await controlsOf(s.conversationId), "kolom opt-out kosong sesudah dicabut").toMatchObject({ opted_out_at: null, opt_out_source: null, opt_out_message_id: null, opt_out_phrase: null });
    expect(await auditOf("follow_up.opt_out_revoked", s.conversationId)).toHaveLength(1);
    // giliran baru: pelanggan menulis kalimat biasa dan AI menjawab. Pesan "stop" lama TIDAK ditulis ulang oleh pelanggan.
    const turn = await seedRepliedConversation(w, { conversationId: s.conversationId, triggerAt: addMin(T, 60) });
    expect({ scheduleId: turn.scheduleId === null ? null : "ada", reason: turn.scheduleReason }, "jadwal baru sesudah pencabutan").toEqual({ scheduleId: "ada", reason: undefined });
    expect((await controlsOf(s.conversationId))!.opted_out_at, "opt-out tidak dicatat ulang dari pesan lama").toBeNull();
    expect(await scheduleOf(s.conversationId)).toEqual([{ id: turn.scheduleId, status: "aktif", cancelReason: null }]);
  });

  it("opt-out dicabut lalu pelanggan menulis \"Stop.\" LAGI ⇒ balasan AI berikutnya: opt-out `pelanggan` dicatat ulang dengan pesan yang BARU, tanpa jadwal", async () => {
    const w = await fu();
    const T = T10();
    const s = await seedRepliedConversation(w, { text: "stop", triggerAt: T, schedule: false });
    expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: "opt_out" });
    await setFollowUpOptOut(w.controller.ctx, s.conversationId, false);
    // P108-1 (audit PR #108): `setFollowUpOptOut(..., false)` mencatat `opt_out_revoked_at` dengan JAM NYATA, sedangkan pesan uji memakai waktu SIMULASI (T + 60 menit). Pemindaian historis hanya menghitung pesan
    // yang diterima SESUDAH pencabutan, jadi tanpa penyamaan jam tes ini lulus hanya bila jam nyata < T + 60 menit (10.30 WIB lulus, 13.00 WIB gagal). Pencabutan dipasang EKSPLISIT di antara pesan
    // lama (T) dan pesan baru (T + 60): urutannya tetap sama pada jam mesin mana pun. Perilaku aplikasi tidak berubah; yang diperbaiki hanya penyiapan tes.
    const REVOKED_AT = addMin(T, 30);
    await ownerQuery("update follow_up_chat_controls set opt_out_revoked_at = $2 where conversation_id = $1", [s.conversationId, REVOKED_AT]);
    expect(((await controlsOf(s.conversationId))!.opt_out_revoked_at as Date).getTime(), "pencabutan terpasang eksplisit di antara pesan lama dan baru").toBe(REVOKED_AT.getTime());
    const again = await seedRepliedConversation(w, { conversationId: s.conversationId, triggerAt: addMin(T, 60), text: "Stop." });
    expect({ scheduleId: again.scheduleId, reason: again.scheduleReason }).toEqual({ scheduleId: null, reason: "opt_out" });
    expect(await controlsOf(s.conversationId)).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: again.triggerMessageId, opt_out_phrase: "stop" });
    expect(((await controlsOf(s.conversationId))!.opt_out_revoked_at as Date).getTime(), "pencatatan ulang tidak menyentuh batas pencabutan").toBe(REVOKED_AT.getTime());
    expect(await scheduleOf(s.conversationId)).toEqual([]);
  });

  const OPTOUT_ROWS: [string, string][] = [["stop", "stop"], ["Stop.", "stop"], ["berhenti ya", "berhenti"], ["jangan kirim lagi", "jangan kirim lagi"]];
  it.each(OPTOUT_ROWS)(
    "opt_out HISTORIS: pesan pelanggan %j yang diterima SEBELUM penjadwalan ⇒ baris kendali source `pelanggan` (pesan + frasa daftar), tanpa jadwal; AI tetap aktif; audit tanpa isi pesan; panggilan kedua tetap opt_out dengan satu audit",
    async (text, phrase) => {
      const w = await fu();
      const s = await seedRepliedConversation(w, { text, schedule: false });
      const msgBefore = await count("select count(*)::int n from messages where conversation_id = $1", [s.conversationId]);
      expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: "opt_out" });
      const ctl = await controlsOf(s.conversationId);
      expect(ctl).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: s.triggerMessageId, opt_out_phrase: phrase, opt_out_by: null, paused_at: null });
      expect(ctl!.opted_out_at, "waktu opt-out terisi").toBeInstanceOf(Date);
      expect(await auditOf("follow_up.opt_out_set", s.conversationId)).toEqual([expect.objectContaining({ actor_label: "sistem:follow-up", result: "success", metadata: expect.objectContaining({ source: "pelanggan", phrase, messageId: s.triggerMessageId }) })]);
      expect(await scheduleSeeded(s), "panggilan kedua").toEqual({ scheduleId: null, reason: "opt_out" });
      expect(await auditOf("follow_up.opt_out_set", s.conversationId), "audit tetap satu").toHaveLength(1);
      await expectNoSchedule(s.conversationId, text, { audit: ["follow_up.opt_out_set"] });
      expect(await convOf(s.conversationId), "opt-out tidak mematikan AI").toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 0 });
      expect(await count("select count(*)::int n from messages where conversation_id = $1", [s.conversationId]), "tidak ada pesan konfirmasi").toBe(msgBefore);
      expect(mock.calls, "tidak ada panggilan Meta").toHaveLength(0);
      if (text !== phrase) expect(await auditHasNoChatText([text]), "isi pesan tidak masuk audit").toBe(true);
    },
  );

  // P108-3 (audit PR #108): permintaan berhenti yang lazim ("stop kirim pesan", "Jangan chat saya lagi ya") semula dibalas AI lalu FU-1 tetap terkirim. Kini keduanya masuk daftar bawaan (11 frasa; D-61 + D-66),
  // jadi pemindaian historis mencatat opt-out dengan frasa DAFTAR (bukan isi pesan) dan jadwal tidak lahir. Pengaturan tidak diubah: ini daftar bawaan (tanpa baris `follow_up_settings`).
  const OPTOUT_BAWAAN_P108_3: [string, string][] = [["stop kirim pesan", "stop kirim pesan"], ["Jangan chat saya lagi ya", "jangan chat saya lagi"]];
  it.each(OPTOUT_BAWAAN_P108_3)(
    "P108-3 opt_out HISTORIS dengan frasa bawaan baru: pesan %j ⇒ baris kendali `pelanggan` dengan frasa daftar, tanpa jadwal; AI tetap aktif; audit tanpa isi pesan; panggilan kedua tetap opt_out dengan satu audit",
    async (text, phrase) => {
      const w = await fu();
      expect(await count("select count(*)::int n from follow_up_settings"), "daftar bawaan dipakai: tidak ada baris pengaturan").toBe(0);
      const s = await seedRepliedConversation(w, { text, schedule: false });
      const msgBefore = await count("select count(*)::int n from messages where conversation_id = $1", [s.conversationId]);
      expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: "opt_out" });
      expect(await controlsOf(s.conversationId)).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: s.triggerMessageId, opt_out_phrase: phrase, opt_out_by: null, paused_at: null });
      expect(await auditOf("follow_up.opt_out_set", s.conversationId)).toEqual([expect.objectContaining({ actor_label: "sistem:follow-up", result: "success", metadata: expect.objectContaining({ source: "pelanggan", phrase, messageId: s.triggerMessageId }) })]);
      expect(await scheduleSeeded(s), "panggilan kedua").toEqual({ scheduleId: null, reason: "opt_out" });
      expect(await auditOf("follow_up.opt_out_set", s.conversationId), "audit tetap satu").toHaveLength(1);
      await expectNoSchedule(s.conversationId, text, { audit: ["follow_up.opt_out_set"] });
      expect(await convOf(s.conversationId), "opt-out tidak mematikan AI").toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 0 });
      expect(await count("select count(*)::int n from messages where conversation_id = $1", [s.conversationId]), "tidak ada pesan konfirmasi").toBe(msgBefore);
      expect(mock.calls, "tidak ada panggilan Meta").toHaveLength(0);
      if (text !== phrase) expect(await auditHasNoChatText([text]), "isi pesan tidak masuk audit").toBe(true);
    },
  );

  it("opt_out HISTORIS lewat siklus nyata: pesan \"stop\" masuk saat flag MATI (tidak ada penulisan kendali), flag dinyalakan, penjadwal dipanggil ⇒ opt-out `pelanggan` dicatat dan tidak ada jadwal", async () => {
    const w = await fu({ flag: false });
    const s = await seedRepliedConversation(w, { text: "stop" });
    expectSeedReason(s, "flag_mati", "flag mati");
    expect(await controlsOf(s.conversationId), "flag mati ⇒ tidak ada penulisan kendali").toBeUndefined();
    await enableFollowUp(true);
    expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: "opt_out" });
    expect(await controlsOf(s.conversationId)).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: s.triggerMessageId, opt_out_phrase: "stop" });
    await expectNoSchedule(s.conversationId, "opt-out historis", { audit: ["follow_up.opt_out_set"] });
  });

  it("opt-out historis pada pesan yang LEBIH AWAL dari pemicu tetap menghalangi (pemindaian riwayat, bukan hanya pemicu)", async () => {
    const w = await fu();
    const s = await seedRepliedConversation(w, { schedule: false });
    const earlier = await customerSays(w, s.conversationId, { at: addMin(s.triggerAt, -10), text: "berhenti" });
    expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: "opt_out" });
    expect(await controlsOf(s.conversationId)).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: earlier, opt_out_phrase: "berhenti" });
    await expectNoSchedule(s.conversationId, "opt-out lebih awal", { audit: ["follow_up.opt_out_set"] });
  });

  it("NEGATIF opt-out: \"tidak mau stop belajar\", \"bus stop\", \"kenapa harus berhenti\" bukan opt-out ⇒ jadwal lahir dan tidak ada baris kendali; pesan history/keluar admin berisi \"stop\" juga diabaikan", async () => {
    const w = await fu();
    for (const text of ["tidak mau stop belajar", "bus stop", "kenapa harus berhenti"]) {
      const s = await seedRepliedConversation(w, { text });
      createdOf(s, text);
      expect(await controlsOf(s.conversationId), `${text}: tidak ada baris kendali`).toBeUndefined();
    }
    const s = await seedRepliedConversation(w, { schedule: false });
    await insertMsg(s.conversationId, { direction: "masuk", source: "history", at: addMin(s.triggerAt, -60), body: "stop" }); // riwayat impor: bukan pernyataan pelanggan saat ini
    await insertMsg(s.conversationId, { direction: "keluar", source: "te_one", at: addMin(s.triggerAt, 0.1), body: "stop", status: "diterima_api" }); // keluar: bukan pelanggan (sebelum balasan AI)
    expectCreated(await scheduleSeeded(s), "history/keluar bukan opt-out");
    expect(await controlsOf(s.conversationId)).toBeUndefined();
  });

  it("daftar frasa opt-out berasal dari PENGATURAN (tanpa ubah kode): frasa kustom dikenali, frasa bawaan yang dihapus dari daftar tidak lagi dikenali", async () => {
    const w = await fu();
    await setFuSettings({ optOutPhrases: ["cukup sekian"] });
    const a = await seedRepliedConversation(w, { text: "cukup sekian", schedule: false });
    expect(await scheduleSeeded(a)).toEqual({ scheduleId: null, reason: "opt_out" });
    expect(await controlsOf(a.conversationId)).toMatchObject({ opt_out_source: "pelanggan", opt_out_phrase: "cukup sekian" });
    const b = await seedRepliedConversation(w, { text: "stop" });
    createdOf(b, "\"stop\" tidak lagi dalam daftar");
    expect(await controlsOf(b.conversationId)).toBeUndefined();
  });

  it("dijeda: jeda per chat ⇒ tanpa jadwal; jeda dilepas ⇒ jadwal lahir (jeda tidak menghalangi percakapan lain)", async () => {
    const w = await fu();
    const s = await seedRepliedConversation(w, { schedule: false });
    await ownerQuery("insert into follow_up_chat_controls(conversation_id, paused_at) values($1, now())", [s.conversationId]);
    expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: "dijeda" });
    await expectNoSchedule(s.conversationId, "dijeda");
    const other = await seedRepliedConversation(w);
    createdOf(other, "percakapan lain tidak terpengaruh jeda");
    await ownerQuery("update follow_up_chat_controls set paused_at = null where conversation_id = $1", [s.conversationId]);
    expectCreated(await scheduleSeeded(s), "jeda dilepas");
  });

  type KillCase = { label: string; reason: (w: FuWorld, s: Seeded) => string; scope: (w: FuWorld, s: Seeded) => Parameters<typeof setKill>[0] };
  const KILL_CASES: KillCase[] = [
    { label: "global", reason: () => "kill_switch:global", scope: () => ({ type: "global" }) },
    { label: "channel", reason: (w) => `kill_switch:channel:${w.chA.id}`, scope: (w) => ({ type: "channel", ref: w.chA.id }) },
    { label: "fitur follow_up", reason: () => "kill_switch:feature:follow_up", scope: () => ({ type: "feature", ref: "follow_up" }) },
    { label: "chat", reason: (_w, s) => `kill_switch:chat:${s.conversationId}`, scope: (_w, s) => ({ type: "chat", ref: s.conversationId }) },
  ];
  it.each(KILL_CASES)("kill_switch:$label menyala ⇒ jadwal baru TIDAK lahir (alasan kill_switch:<cakupan>); dilepas ⇒ jadwal baru boleh lahir (pelepasan hanya oleh manusia, bukan modul follow-up)", async (c) => {
    const w = await fu();
    const s = await seedRepliedConversation(w, { schedule: false });
    const scope = c.scope(w, s);
    await setKill(scope, { engaged: true });
    expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: c.reason(w, s) });
    await expectNoSchedule(s.conversationId, `kill switch ${c.label}`);
    await setKill(scope, { engaged: false });
    expectCreated(await scheduleSeeded(s), `kill switch ${c.label} dilepas`);
  });

  it("kill switch yang BUKAN untuk follow-up ini tidak menghalangi: fitur ai_reply, fitur template_send, channel lain, chat lain", async () => {
    const w = await fu();
    const other = await seedRepliedConversation(w, { schedule: false });
    const s = await seedRepliedConversation(w, { schedule: false });
    await setKill({ type: "feature", ref: "ai_reply" }, { engaged: true });
    await setKill({ type: "feature", ref: "template_send" }, { engaged: true });
    await setKill({ type: "channel", ref: w.chB.id }, { engaged: true });
    await setKill({ type: "chat", ref: other.conversationId }, { engaged: true });
    expectCreated(await scheduleSeeded(s), "kill switch fitur/channel/chat lain");
    expect(await scheduleSeeded(other), "chat yang kill switch-nya menyala").toEqual({ scheduleId: null, reason: `kill_switch:chat:${other.conversationId}` });
  });

  it("pemicu_tidak_sah: pemicu = pesan history, pesan keluar admin, balasan AI sendiri, pesan percakapan LAIN, atau id yang tidak ada ⇒ tanpa jadwal; pasangan sah kemudian tetap bisa dijadwalkan (percobaan gagal tidak meninggalkan efek)", async () => {
    const w = await fu();
    const base = await seedRepliedConversation(w, { schedule: false });
    const other = await seedRepliedConversation(w, { schedule: false });
    const hist = await insertMsg(base.conversationId, { direction: "masuk", source: "history", at: addMin(base.triggerAt, -60) });
    const adminOut = await adminSaysDirect(base.conversationId, { at: new Date(base.triggerAt.getTime() + 10_000) }); // sebelum balasan AI (T+30 detik): tidak membuat sudah_berubah
    const cases: [string, string][] = [
      ["pemicu = pesan history", hist], ["pemicu = pesan keluar admin", adminOut], ["pemicu = balasan AI itu sendiri", base.replyMessageId],
      ["pemicu milik percakapan lain", other.triggerMessageId], ["pemicu tidak ada", randomUUID()],
    ];
    for (const [label, triggerMessageId] of cases) {
      expect(await scheduleSeeded({ ...base, triggerMessageId }), label).toEqual({ scheduleId: null, reason: "pemicu_tidak_sah" });
    }
    await expectNoSchedule(base.conversationId, "pemicu tidak sah");
    expectCreated(await scheduleSeeded(base), "pasangan sah");
  });

  it("tanpa_waktu_terbukti: pemicu tanpa provider_ts, atau provider_ts di masa depan > 5 menit dari `now` ⇒ tanpa jadwal (waktu kedatangan server BUKAN bukti); 4 menit di depan masih diterima (toleransi jam)", async () => {
    const w = await fu();
    const base = await seedRepliedConversation(w, { schedule: false });
    const noProof = await customerSays(w, base.conversationId, { at: addMin(base.triggerAt, -5), noProof: true }); // lebih awal dari pemicu ⇒ tidak menjadi sudah_berubah
    expect(await scheduleSeeded({ ...base, triggerMessageId: noProof }), "provider_ts NULL").toEqual({ scheduleId: null, reason: "tanpa_waktu_terbukti" });
    const fut = await seedRepliedConversation(w, { schedule: false });
    await ownerQuery("update messages set provider_ts = $2 where id = $1", [fut.triggerMessageId, addMin(fut.scheduleNow, 10)]);
    expect(await scheduleSeeded(fut), "provider_ts +10 menit").toEqual({ scheduleId: null, reason: "tanpa_waktu_terbukti" });
    await expectNoSchedule(base.conversationId, "tanpa waktu terbukti (NULL)");
    await expectNoSchedule(fut.conversationId, "tanpa waktu terbukti (masa depan)");
    const edge = await seedRepliedConversation(w, { schedule: false });
    await ownerQuery("update messages set provider_ts = $2 where id = $1", [edge.triggerMessageId, addMin(edge.scheduleNow, 4)]);
    const id = expectCreated(await scheduleSeeded(edge), "provider_ts +4 menit");
    expect(((await scheduleRow(id)).trigger_at as Date).getTime(), "T = cap waktu penyedia apa adanya").toBe(addMin(edge.scheduleNow, 4).getTime());
  });

  it("balasan_tidak_sah: balasan = pesan pelanggan, pesan admin (te_one), echo HP, balasan AI percakapan LAIN, atau id yang tidak ada ⇒ tanpa jadwal; pasangan sah kemudian lahir", async () => {
    const w = await fu();
    const base = await seedRepliedConversation(w, { schedule: false });
    const other = await seedRepliedConversation(w, { schedule: false });
    const adminOut = await adminSaysDirect(base.conversationId, { at: new Date(base.triggerAt.getTime() + 10_000) });
    const echoOut = await adminSaysDirect(base.conversationId, { at: new Date(base.triggerAt.getTime() + 11_000), source: "whatsapp_business_app" });
    const cases: [string, string][] = [
      ["balasan = pesan pelanggan", base.triggerMessageId], ["balasan = pesan admin te_one", adminOut], ["balasan = echo HP", echoOut],
      ["balasan = balasan AI percakapan lain", other.replyMessageId], ["balasan tidak ada", randomUUID()],
    ];
    for (const [label, replyMessageId] of cases) {
      expect(await scheduleSeeded({ ...base, replyMessageId }), label).toEqual({ scheduleId: null, reason: "balasan_tidak_sah" });
    }
    await expectNoSchedule(base.conversationId, "balasan tidak sah");
    expectCreated(await scheduleSeeded(base), "pasangan sah");
  });

  it("sudah_berubah: pelanggan menulis lagi sesudah pemicu (teks, reaksi, stiker, gambar, tanpa waktu terbukti) atau admin/echo membalas sesudah balasan AI ⇒ tanpa jadwal", async () => {
    const w = await fu();
    const cases: [string, (s: Seeded) => Promise<unknown>][] = [
      ["pelanggan menulis teks", (s) => customerSays(w, s.conversationId, { at: addMin(s.triggerAt, 1) })],
      ["pelanggan mengirim reaksi", (s) => customerSays(w, s.conversationId, { at: addMin(s.triggerAt, 1), type: "reaction" })],
      ["pelanggan mengirim stiker", (s) => customerSays(w, s.conversationId, { at: addMin(s.triggerAt, 1), type: "sticker" })],
      ["pelanggan mengirim gambar", (s) => customerSays(w, s.conversationId, { at: addMin(s.triggerAt, 1), type: "image" })],
      ["pelanggan menulis tanpa waktu terbukti", (s) => customerSays(w, s.conversationId, { at: addMin(s.triggerAt, 1), noProof: true })],
      ["admin membalas sesudah AI (te_one)", (s) => adminSaysDirect(s.conversationId, { at: addMin(s.scheduleNow, 1) })],
      ["echo HP sesudah AI", (s) => adminSaysDirect(s.conversationId, { at: addMin(s.scheduleNow, 1), source: "whatsapp_business_app" })],
    ];
    for (const [label, act] of cases) {
      const s = await seedRepliedConversation(w, { schedule: false });
      await act(s);
      expect(await scheduleSeeded(s), label).toEqual({ scheduleId: null, reason: "sudah_berubah" });
      await expectNoSchedule(s.conversationId, label);
    }
  });

  it("KONTRAS sudah_berubah (jadwal tetap lahir): pemberitahuan platform system/request_welcome, pesan history lebih baru, pesan admin berstatus gagal, admin membalas SEBELUM balasan AI, dan pesan AI lain sesudah balasan AI", async () => {
    const w = await fu();
    const cases: [string, (s: Seeded) => Promise<unknown>][] = [
      ["pemberitahuan platform system", (s) => customerSays(w, s.conversationId, { at: addMin(s.triggerAt, 1), rawType: "system" })],
      ["pemberitahuan platform request_welcome", (s) => customerSays(w, s.conversationId, { at: addMin(s.triggerAt, 1), rawType: "request_welcome" })],
      ["pesan history lebih baru", (s) => insertMsg(s.conversationId, { direction: "masuk", source: "history", at: addMin(s.triggerAt, 1) })],
      ["pesan admin gagal sesudah AI", (s) => insertMsg(s.conversationId, { direction: "keluar", source: "te_one", at: addMin(s.scheduleNow, 1), status: "gagal" })],
      ["admin membalas sebelum balasan AI", (s) => adminSaysDirect(s.conversationId, { at: new Date(s.triggerAt.getTime() + 10_000) })],
      ["pesan AI lain sesudah balasan AI", (s) => adminSaysDirect(s.conversationId, { at: addMin(s.scheduleNow, 1), source: "ai" })],
    ];
    for (const [label, act] of cases) {
      const s = await seedRepliedConversation(w, { schedule: false });
      await act(s);
      expectCreated(await scheduleSeeded(s), label);
    }
  });

  it("percakapan_tidak_ada: id percakapan yang tidak ada (flag menyala) ⇒ {scheduleId:null, reason:'percakapan_tidak_ada'} tanpa galat dan tanpa baris apa pun", async () => {
    await fu();
    expect(await scheduleFollowUpAfterAiReply({ conversationId: randomUUID(), coverageMessageId: randomUUID(), replyMessageId: randomUUID() })).toEqual({ scheduleId: null, reason: "percakapan_tidak_ada" });
    expect(await countSchedules()).toBe(0);
    expect(await countSteps()).toBe(0);
  });
});

// ═════════════════════════════════════ 5. Idempoten, penggantian, indeks unik ═════════════════════════════════════
describe("@tahap-6 follow-up jadwal: idempoten, penggantian (digantikan), satu jadwal aktif per percakapan", () => {
  it("panggilan kedua untuk pemicu yang SAMA ⇒ reason 'sudah_ada' dengan jadwal yang sama; satu jadwal, dua langkah tidak berubah, satu audit; 'sudah_ada' didahulukan atas pemeriksaan kelayakan sehingga pengulangan tidak membatalkan jadwalnya sendiri", async () => {
    const w = await fu();
    const s = await seedRepliedConversation(w);
    const id = s.scheduleId as string;
    expect(id).toBeTruthy();
    const stepsBefore = await stepsOf(id);
    const stepIds = [await stepIdOf(id, 1), await stepIdOf(id, 2)];
    expect(await scheduleSeeded(s)).toEqual({ scheduleId: id, reason: "sudah_ada" });
    await ownerQuery("update conversations set ai_status = 'off', ai_off_reason = 'manual', ai_version = ai_version + 1 where id = $1", [s.conversationId]); // kini tidak layak
    expect(await scheduleSeeded(s), "tetap sudah_ada walau percakapan kini tidak layak").toEqual({ scheduleId: id, reason: "sudah_ada" });
    expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "aktif", cancelReason: null }]);
    expect(await stepsOf(id)).toEqual(stepsBefore);
    expect([await stepIdOf(id, 1), await stepIdOf(id, 2)], "baris langkah tidak dibuat ulang").toEqual(stepIds);
    expect(await countSteps()).toBe(2);
    expect(await auditOf("follow_up.scheduled", id)).toHaveLength(1);
  });

  it("panggilan SERENTAK (4 sekaligus) untuk pemicu yang sama ⇒ tepat satu pembuat; sisanya 'sudah_ada' dengan id yang sama; satu jadwal, dua langkah, satu audit", async () => {
    const w = await fu();
    const s = await seedRepliedConversation(w, { schedule: false });
    const rs = await Promise.all([1, 2, 3, 4].map(() => scheduleSeeded(s)));
    expect(rs.filter((r) => r.reason === undefined), JSON.stringify(rs)).toHaveLength(1);
    expect(rs.filter((r) => r.reason === "sudah_ada"), JSON.stringify(rs)).toHaveLength(3);
    const ids = new Set(rs.map((r) => r.scheduleId));
    expect(ids.size, "satu id jadwal").toBe(1);
    const id = rs[0]!.scheduleId as string;
    expect(await countSchedules()).toBe(1);
    expect(await countSteps()).toBe(2);
    expect(await auditOf("follow_up.scheduled", id)).toHaveLength(1);
    expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "aktif", cancelReason: null }]);
  });

  it("pemicu BARU pada percakapan yang sama ⇒ jadwal lama `batal` dengan cancel_reason 'digantikan' (langkahnya batal 'digantikan'), hanya SATU jadwal aktif; rantai tiga giliran ⇒ [aktif, batal, batal]; satu audit follow_up.cancelled per jadwal yang digantikan", async () => {
    const w = await fu();
    const T = T10();
    const a = await seedRepliedConversation(w, { triggerAt: T });
    const idA = a.scheduleId as string;
    const b = await seedRepliedConversation(w, { conversationId: a.conversationId, triggerAt: addMin(T, 60) });
    const idB = createdOf(b, "giliran 2");
    expect(idB).not.toBe(idA);
    expect(await scheduleOf(a.conversationId)).toEqual([{ id: idB, status: "aktif", cancelReason: null }, { id: idA, status: "batal", cancelReason: "digantikan" }]);
    expect((await stepsOf(idA)).map((s) => [s.step, s.status, s.reason]), "langkah jadwal lama").toEqual([[1, "batal", "digantikan"], [2, "batal", "digantikan"]]);
    expect((await stepsOf(idB)).map((s) => [s.step, s.status]), "langkah jadwal baru").toEqual([[1, "terjadwal"], [2, "terjadwal"]]);
    expect((await scheduleRow(idA)).canceled_at, "waktu batal = waktu simulasi pembuatan jadwal baru").toEqual(b.scheduleNow);
    const cancels = await auditOf("follow_up.cancelled", idA);
    expect(cancels).toHaveLength(1);
    expect(cancels[0]).toMatchObject({ actor_label: "sistem:follow-up", metadata: expect.objectContaining({ conversationId: a.conversationId, reason: "digantikan", reasonBase: "digantikan", stepsCanceled: 2 }) });

    const c = await seedRepliedConversation(w, { conversationId: a.conversationId, triggerAt: addMin(T, 120) });
    const idC = createdOf(c, "giliran 3");
    expect((await scheduleOf(a.conversationId)).map((s) => [s.id, s.status, s.cancelReason])).toEqual([[idC, "aktif", null], [idB, "batal", "digantikan"], [idA, "batal", "digantikan"]]);
    expect(await count("select count(*)::int n from follow_up_schedules where conversation_id = $1 and status = 'aktif'", [a.conversationId]), "satu jadwal aktif").toBe(1);
    expect(await auditOf("follow_up.cancelled", idB)).toHaveLength(1);
    expect(await auditOf("follow_up.scheduled", idC)).toHaveLength(1);
  });

  it("indeks unik PARSIAL (uji lewat SQL): dua jadwal 'aktif' pada satu percakapan ditolak (23505 follow_up_schedules_one_active); jadwal 'selesai'/'batal' tidak dibatasi; satu pemicu tidak boleh dua jadwal (follow_up_schedules_trigger_unique)", async () => {
    const w = await fu();
    const s = await seedRepliedConversation(w);
    expect(s.scheduleId).toBeTruthy();
    const extra = await customerSays(w, s.conversationId, { at: addMin(s.scheduleNow, 5) });
    const extra2 = await customerSays(w, s.conversationId, { at: addMin(s.scheduleNow, 6) });
    const extra3 = await customerSays(w, s.conversationId, { at: addMin(s.scheduleNow, 7) });
    const ins = (trigger: string, status: string, cancelReason: string | null) => ownerQuery(
      "insert into follow_up_schedules(conversation_id, channel_id, team_id, trigger_message_id, trigger_at, ai_version, status, cancel_reason) values($1,$2,$3,$4,$5,0,$6,$7)",
      [s.conversationId, w.chA.id, w.teamA, trigger, s.scheduleNow, status, cancelReason]);
    await expect(ins(extra, "aktif", null)).rejects.toMatchObject({ code: "23505", constraint: "follow_up_schedules_one_active" });
    await expect(ins(s.triggerMessageId, "selesai", null)).rejects.toMatchObject({ code: "23505", constraint: "follow_up_schedules_trigger_unique" });
    await ins(extra, "selesai", null);
    await ins(extra2, "batal", "digantikan");
    await ins(extra3, "selesai", null);
    expect(await count("select count(*)::int n from follow_up_schedules where conversation_id = $1", [s.conversationId])).toBe(4);
    expect(await count("select count(*)::int n from follow_up_schedules where conversation_id = $1 and status = 'aktif'", [s.conversationId]), "tetap satu aktif").toBe(1);
  });
});

// ═════════════════════════════════════ 6. Rencana tersimpan dan aturan waktu ═════════════════════════════════════
describe("@tahap-6 follow-up jadwal: rencana tersimpan (plan_snapshot, dua baris langkah) dan aturan waktu (D-06, D-07, D-58, D-59)", () => {
  it("jadwal menyimpan pengaturan + rencana: trigger_at, tim, channel, ai_version, plan_snapshot (pengaturan, due per langkah, closesAt, deadlineAt, computedAt = now simulasi) dan DUA baris langkah belum diklaim, tanpa isi chat", async () => {
    const w = await fu();
    const T = T10();
    const s = await seedRepliedConversation(w, { triggerAt: T, text: SENTINEL, schedule: false });
    await ownerQuery("update conversations set ai_version = 3 where id = $1", [s.conversationId]);
    const id = expectCreated(await scheduleSeeded(s), "jadwal");
    const row = await scheduleRow(id);
    expect(row).toMatchObject({ status: "aktif", cancel_reason: null, canceled_at: null, conversation_id: s.conversationId, channel_id: w.chA.id, team_id: w.teamA, trigger_message_id: s.triggerMessageId, reply_message_id: s.replyMessageId, ai_version: 3 });
    expect((row.trigger_at as Date).getTime()).toBe(T.getTime());
    expect((row.created_at as Date).getTime(), "created_at diatur helper = waktu simulasi").toBe(s.scheduleNow.getTime());
    const steps = await stepsOf(id);
    expect(steps).toHaveLength(2);
    expect(steps.map((x) => [x.step, x.status, x.reason, x.messageId])).toEqual([[1, "terjadwal", null, null], [2, "terjadwal", null, null]]);
    expect(dueOf(steps, 1).getTime()).toBe(addMin(T, 120).getTime());
    expect(dueOf(steps, 2).getTime()).toBe(addMin(T, 23 * 60).getTime());
    const raw = await q("select conversation_id, attempts, lease_id, locked_until, message_id, text_version_id, sent_at from follow_up_steps where schedule_id = $1 order by step", [id]);
    expect(raw.map((r) => [r.conversation_id, r.attempts, r.lease_id, r.locked_until, r.message_id, r.text_version_id, r.sent_at])).toEqual([[s.conversationId, 0, null, null, null, null, null], [s.conversationId, 0, null, null, null, null, null]]);

    const snap = row.plan_snapshot as { settings: Record<string, unknown>; plan: { steps: { step: number; dueAt: string | null; skipReason: string | null }[]; closesAt: string; deadlineAt: string }; computedAt: string };
    expect(snap.settings).toEqual({ sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, timezone: "Asia/Jakarta" });
    expect(snap.plan.steps).toEqual([
      { step: 1, dueAt: dueOf(steps, 1).toISOString(), skipReason: null },
      { step: 2, dueAt: dueOf(steps, 2).toISOString(), skipReason: null },
    ]);
    expect(snap.plan.closesAt, "jendela layanan menutup T+24 jam").toBe(addMin(T, 24 * 60).toISOString());
    expect(snap.plan.deadlineAt, "batas kirim T+24 jam − 30 menit").toBe(addMin(T, 24 * 60 - 30).toISOString());
    expect(snap.computedAt, "dihitung pada now simulasi").toBe(s.scheduleNow.toISOString());
    const dump = JSON.stringify(row.plan_snapshot);
    for (const needle of [SENTINEL, FU_TEXT_1, FU_TEXT_2, DEFAULT_CUSTOMER_TEXT, s.customerId]) expect(dump, "plan_snapshot tanpa isi chat/teks FU/nomor").not.toContain(needle);
  });

  const PAIRS: { label: string; h: number; m: number; fu1: StepSpec; fu2: StepSpec }[] = [
    { label: "pagi 10.00", h: 10, m: 0, fu1: { at: [12, 0, 0] }, fu2: { at: [9, 0, 1] } },
    { label: "siang 14.30", h: 14, m: 30, fu1: { at: [16, 30, 0] }, fu2: { at: [13, 30, 1] } },
    { label: "malam 20.30 (FU-1 jatuh 22.30 > batas ⇒ ditunda ke jam buka; FU-2 sah)", h: 20, m: 30, fu1: { at: [8, 0, 1] }, fu2: { at: [19, 30, 1] } },
    { label: "dini hari 03.00 (FU-1 ditunda ke 08.00; FU-2 digeser MUNDUR ke 21.25 hari yang sama)", h: 3, m: 0, fu1: { at: [8, 0, 0] }, fu2: { at: [21, 25, 0] } },
    { label: "malam 22.00 (FU-1 ke 08.00 esok; FU-2 21.00 sah)", h: 22, m: 0, fu1: { at: [8, 0, 1] }, fu2: { at: [21, 0, 1] } },
    { label: "batas atas FU-1: T 19.25 ⇒ T+2j = 21.25 TEPAT E′ masih sah", h: 19, m: 25, fu1: { at: [21, 25, 0] }, fu2: { at: [18, 25, 1] } },
    { label: "satu menit lewat batas: T 19.26 ⇒ T+2j = 21.26 > E′ ⇒ ditunda ke 08.00 esok", h: 19, m: 26, fu1: { at: [8, 0, 1] }, fu2: { at: [18, 26, 1] } },
  ];
  it.each(PAIRS)("aturan waktu bawaan (08.00–21.30, FU-1 = T+2j): $label", async (c) => {
    const w = await fu();
    const T = recentLocalInstant(c.h, c.m);
    expect(jakartaHM(T)).toBe(`${String(c.h).padStart(2, "0")}:${String(c.m).padStart(2, "0")}`);
    const s = await seedRepliedConversation(w, { triggerAt: T });
    const id = createdOf(s, c.label);
    const steps = await stepsOf(id);
    expectStep(steps, 1, c.fu1, T, c.label);
    expectStep(steps, 2, c.fu2, T, c.label);
    const d1 = dueOf(steps, 1).getTime();
    const d2 = dueOf(steps, 2).getTime();
    expect(d1, "FU-1 ≥ T+2 jam").toBeGreaterThanOrEqual(addMin(T, 120).getTime());
    expect(d2, "FU-2 ≤ T+23 jam (sebelum batas kirim)").toBeLessThanOrEqual(addMin(T, 23 * 60).getTime());
    expect(d2 - d1, "jarak ≥ 3 jam").toBeGreaterThanOrEqual(3 * 60 * MIN);
    expect((await scheduleOf(s.conversationId))[0]).toMatchObject({ status: "aktif" });
  });

  const CUSTOM: { label: string; arrange: (w: FuWorld) => Promise<unknown>; h: number; m: number; fu1: StepSpec; fu2: StepSpec; status: "aktif" | "selesai"; reason?: string }[] = [
    {
      label: "offset FU-1 = 1200 menit (lewat updateFollowUpSettings) ⇒ FU-1 jatuh 08.00 esok, 1 jam dari FU-2 ⇒ dilewati jarak_kurang_dari_3_jam; FU-2 tetap", h: 10, m: 0, status: "aktif",
      arrange: async (w) => { await updateFollowUpSettings(w.manager.ctx, { fu1OffsetMinutes: 1200 }); }, fu1: { skip: "jarak_kurang_dari_3_jam" }, fu2: { at: [9, 0, 1] },
    },
    { label: "jam kirim 09.00–17.00 (T 15.30) ⇒ FU-1 ditunda ke 09.00 esok; FU-2 14.30 esok", h: 15, m: 30, status: "aktif", arrange: () => setFuSettings({ sendStartMinute: 540, sendEndMinute: 1020 }), fu1: { at: [9, 0, 1] }, fu2: { at: [14, 30, 1] } },
    { label: "offset FU-1 = 60 menit ⇒ FU-1 11.00", h: 10, m: 0, status: "aktif", arrange: () => setFuSettings({ fu1OffsetMinutes: 60 }), fu1: { at: [11, 0, 0] }, fu2: { at: [9, 0, 1] } },
    {
      label: "offset FU-1 = 1320 menit, T 05.00 ⇒ FU-1 jatuh 08.00 esok (T+27j) > batas kirim ⇒ dilewati jendela_tertutup; FU-2 21.25 hari yang sama", h: 5, m: 0, status: "aktif",
      arrange: () => setFuSettings({ fu1OffsetMinutes: 1320 }), fu1: { skip: "jendela_tertutup" }, fu2: { at: [21, 25, 0] },
    },
    {
      label: "jam kirim 08.00–08.04 (tidak menyisakan slot sah setelah margin 5 menit) ⇒ kedua langkah dilewati tanpa_slot_sah ⇒ jadwal langsung `selesai`", h: 10, m: 0, status: "selesai", reason: "tanpa_langkah_terjadwal",
      arrange: () => setFuSettings({ sendEndMinute: 484 }), fu1: { skip: "tanpa_slot_sah" }, fu2: { skip: "tanpa_slot_sah" },
    },
  ];
  it.each(CUSTOM)("pengaturan kustom: $label", async (c) => {
    const w = await fu();
    await c.arrange(w);
    const T = recentLocalInstant(c.h, c.m);
    const s = await seedRepliedConversation(w, { triggerAt: T });
    expect(s.scheduleId, `alasan: ${s.scheduleReason}`).toBeTruthy();
    expect(s.scheduleReason, "alasan hasil").toBe(c.reason);
    const id = s.scheduleId as string;
    const steps = await stepsOf(id);
    expectStep(steps, 1, c.fu1, T, c.label);
    expectStep(steps, 2, c.fu2, T, c.label);
    expect((await scheduleOf(s.conversationId))[0], "status jadwal").toMatchObject({ id, status: c.status, cancelReason: null });
    expect(await auditOf("follow_up.scheduled", id), "audit tetap satu walau langkah dilewati").toHaveLength(1);
    if (c.status === "selesai") { // jadwal tanpa langkah terjadwal tidak pernah diklaim runner
      expect(await runAt(addMin(T, 24 * 60)), "runAt").toMatchObject({ claimed: 0, sent: 0 });
      expect(mock.calls).toHaveLength(0);
    }
  });

  const LATE: { label: string; nowMin: number; fu1: StepSpec; fu2: StepSpec; status: "aktif" | "selesai"; reason?: string }[] = [
    { label: "now = T+3 jam (FU-1 terlambat tepat 60 menit = batas toleransi) ⇒ FU-1 masih terjadwal", nowMin: 180, fu1: { at: [12, 0, 0] }, fu2: { at: [9, 0, 1] }, status: "aktif" },
    { label: "now = T+3 jam 1 menit (terlambat 61 menit) ⇒ FU-1 dilewati slot_sudah_lewat; FU-2 tetap", nowMin: 181, fu1: { skip: "slot_sudah_lewat" }, fu2: { at: [9, 0, 1] }, status: "aktif" },
    { label: "now = T+22 jam 59 menit (1 menit sebelum due FU-2) ⇒ FU-2 masih terjadwal", nowMin: 23 * 60 - 1, fu1: { skip: "slot_sudah_lewat" }, fu2: { at: [9, 0, 1] }, status: "aktif" },
    { label: "now = T+23 jam (due FU-2 sudah/tepat tiba) ⇒ kedua langkah dilewati slot_sudah_lewat ⇒ jadwal `selesai`", nowMin: 23 * 60, fu1: { skip: "slot_sudah_lewat" }, fu2: { skip: "slot_sudah_lewat" }, status: "selesai", reason: "tanpa_langkah_terjadwal" },
  ];
  it.each(LATE)("`now` SIMULASI dipakai perencana dan hasilnya disimpan apa adanya: $label", async (c) => {
    const w = await fu();
    const T = T10();
    const s = await seedRepliedConversation(w, { triggerAt: T, schedule: false });
    const r = await scheduleSeeded({ ...s, scheduleNow: addMin(T, c.nowMin) });
    expect(r.scheduleId, JSON.stringify(r)).toBeTruthy();
    expect(r.reason).toBe(c.reason);
    const id = r.scheduleId as string;
    const steps = await stepsOf(id);
    expectStep(steps, 1, c.fu1, T, c.label);
    expectStep(steps, 2, c.fu2, T, c.label);
    expect((await scheduleOf(s.conversationId))[0]).toMatchObject({ id, status: c.status });
    const snap = (await scheduleRow(id)).plan_snapshot as { computedAt: string; plan: { steps: { step: number; skipReason: string | null }[] } };
    expect(snap.computedAt, "computedAt = now simulasi").toBe(addMin(T, c.nowMin).toISOString());
    expect(snap.plan.steps.map((x) => x.skipReason), "plan_snapshot memuat alasan lewati yang sama dengan baris langkah").toEqual(steps.map((x) => x.reason));
  });

  it("zona waktu ORGANISASI (org_settings.timezone) menentukan jam kirim: UTC ⇒ T 10.00 WIB (03.00 UTC) memberi FU-1 = 08.00 UTC (T+5j) dan FU-2 = 21.25 UTC (T+18j25m); pengaturan tersimpan memuat zona itu", async () => {
    const w = await fu();
    await setOrgTimezone("UTC");
    const T = T10();
    const s = await seedRepliedConversation(w, { triggerAt: T });
    const id = createdOf(s, "zona UTC");
    const steps = await stepsOf(id);
    expect(dueOf(steps, 1).toISOString()).toBe(addMin(T, 5 * 60).toISOString());
    expect(dueOf(steps, 2).toISOString()).toBe(addMin(T, 18 * 60 + 25).toISOString());
    expect(dueOf(steps, 1).getUTCHours() * 60 + dueOf(steps, 1).getUTCMinutes()).toBe(480);
    expect(dueOf(steps, 2).getUTCHours() * 60 + dueOf(steps, 2).getUTCMinutes()).toBe(1285);
    expect(((await scheduleRow(id)).plan_snapshot as { settings: { timezone: string } }).settings.timezone).toBe("UTC");
  });
});

// ═════════════════════════════════════ 7. Audit dan tanpa efek samping ═════════════════════════════════════
describe("@tahap-6 follow-up jadwal: audit follow_up.scheduled dan batas efek penjadwalan", () => {
  it("audit follow_up.scheduled: TEPAT satu per jadwal (juga jadwal yang langsung selesai), aktor sistem:follow-up, metadata rencana; tanpa isi chat, teks FU, atau nomor pelanggan", async () => {
    const w = await fu();
    const T = T10();
    const a = await seedRepliedConversation(w, { triggerAt: T, text: SENTINEL });
    const idA = a.scheduleId as string;
    await setFuSettings({ sendEndMinute: 484 }); // tidak menyisakan slot sah ⇒ jadwal berikutnya langsung selesai
    const b = await seedRepliedConversation(w, { triggerAt: T, text: SENTINEL });
    const idB = b.scheduleId as string;
    expect(b.scheduleReason).toBe("tanpa_langkah_terjadwal");
    const [rowA] = await auditOf("follow_up.scheduled", idA);
    expect(await auditOf("follow_up.scheduled", idA)).toHaveLength(1);
    expect(rowA).toMatchObject({ actor_label: "sistem:follow-up", result: "success", object_id: idA });
    const steps = await stepsOf(idA);
    expect(rowA!.metadata).toMatchObject({
      conversationId: a.conversationId, teamId: w.teamA, aiVersion: 0, triggerMessageId: a.triggerMessageId, replyMessageId: a.replyMessageId, triggerAt: T.toISOString(), timezone: "Asia/Jakarta",
      deadlineAt: addMin(T, 24 * 60 - 30).toISOString(),
      steps: [{ step: 1, dueAt: dueOf(steps, 1).toISOString(), skipReason: null }, { step: 2, dueAt: dueOf(steps, 2).toISOString(), skipReason: null }],
    });
    const [rowB] = await auditOf("follow_up.scheduled", idB);
    expect(await auditOf("follow_up.scheduled", idB)).toHaveLength(1);
    expect(rowB!.metadata).toMatchObject({ conversationId: b.conversationId, steps: [{ step: 1, dueAt: null, skipReason: "tanpa_slot_sah" }, { step: 2, dueAt: null, skipReason: "tanpa_slot_sah" }] });
    expect(await auditHasNoChatText([SENTINEL, FU_TEXT_1, FU_TEXT_2, DEFAULT_CUSTOMER_TEXT, a.customerId, b.customerId]), "audit follow_up* bebas isi chat/teks FU/nomor").toBe(true);
    expect(await fuAudit([a.conversationId])).toEqual(["follow_up.scheduled"]);
    expect(await fuAudit([b.conversationId])).toEqual(["follow_up.scheduled"]);
  });

  it("penjadwalan TIDAK mengirim dan TIDAK mengubah apa pun selain baris follow_up_*: jumlah pesan, status AI, versi, tim, dasar jendela layanan, penerima, dan panggilan Meta tidak berubah", async () => {
    const w = await fu();
    const s = await seedRepliedConversation(w, { schedule: false });
    const snapshot = async () => ({
      messages: await count("select count(*)::int n from messages where conversation_id = $1", [s.conversationId]),
      conv: await convOf(s.conversationId),
      lastMessageAt: (await q("select last_message_at from conversations where id = $1", [s.conversationId]))[0].last_message_at as Date,
      killSwitches: await count("select count(*)::int n from kill_switches"),
      calls: mock.calls.length,
    });
    const before = await snapshot();
    expectCreated(await scheduleSeeded(s), "jadwal");
    expect(await snapshot()).toEqual(before);
    expect(mock.calls).toHaveLength(0);
  });
});

// ═════════════════════════════════════ 8. Asersi statis (tanpa database) ═════════════════════════════════════
describe("@tahap-6 follow-up jadwal: asersi statis pada kode (event-driven, dibungkus try/catch, tanpa efek di luar tabel follow-up)", () => {
  const SRC = join(process.cwd(), "src");
  const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(dir, e.name)] : []));

  it("ai-reply.ts memanggil penjadwal lewat impor DINAMIS, hanya pada cabang status === 'selesai' SESUDAH status job ditulis, dibungkus .catch (kegagalan membuat jadwal tidak mengubah hasil job); tidak ada impor statis follow-up di ai-reply.ts", () => {
    const src = read("modules/automation/ai-reply.ts");
    const setJobAt = src.indexOf("await setJob(job.id, { status, statusReason: res.errorCategory ?? null });");
    const callAt = src.indexOf("scheduleFollowUpAfterAiReply(");
    expect(setJobAt, "penulisan status job ditemukan").toBeGreaterThan(-1);
    expect(callAt, "pemanggilan penjadwal ditemukan").toBeGreaterThan(setJobAt);
    expect(src.split("scheduleFollowUpAfterAiReply(").length - 1, "tepat satu pemanggilan di ai-reply.ts").toBe(1);
    const gateAt = src.lastIndexOf('if (status === "selesai")', callAt);
    expect(gateAt, "pemanggilan berada di dalam cabang status selesai").toBeGreaterThan(setJobAt);
    const block = src.slice(gateAt, callAt + 400);
    expect(block).toContain('await import("@/modules/follow-up/schedule")');
    expect(block, "dibungkus penangkap galat").toMatch(/\.catch\(\s*\(err\)\s*=>/);
    expect(block, "galat tanpa isi chat: memakai safeErrorLabel").toContain("safeErrorLabel(err)");
    expect(src, "tidak ada impor statis follow-up (hindari siklus modul)").not.toMatch(/^import[^\n]*from "@\/modules\/follow-up/m);
  });

  it("TANPA backfill secara struktur: satu-satunya pemanggil scheduleFollowUpAfterAiReply di seluruh src/ adalah ai-reply.ts (selain definisinya di schedule.ts); runner/worker/route tidak memindai percakapan lama untuk membuat jadwal", () => {
    const hits = walk(SRC).filter((f) => readFileSync(f, "utf8").includes("scheduleFollowUpAfterAiReply")).map((f) => f.slice(SRC.length + 1).replace(/\\/g, "/")).sort();
    expect(hits).toEqual(["modules/automation/ai-reply.ts", "modules/follow-up/schedule.ts"]);
    const runner = read("modules/follow-up/runner.ts");
    expect(runner, "runner tidak membuat jadwal").not.toMatch(/insert\(followUpSchedules\)/);
    expect(runner, "runner tidak memanggil penjadwal").not.toContain("scheduleFollowUpAfterAiReply");
  });

  it("schedule.ts hanya MEMBACA tabel lain dan menulis tabel follow_up_*: tidak menyisipkan/mengubah/menghapus messages, conversations, channels, kill_switches; tidak memanggil pengiriman, setAiState, atau klien Meta", () => {
    const src = read("modules/follow-up/schedule.ts");
    expect(src).not.toMatch(/\.(insert|update|delete)\(\s*(messages|conversations|channels|killSwitches|orgSettings)\b/);
    expect(src).not.toMatch(/executeSend|sendOutbound|setAiState|postMessage|whatsapp-adapter\/client|markConversationForReview/);
    expect(src, "satu transaksi dengan percakapan dikunci").toContain('.for("update")');
    expect(src, "waktu rencana memakai parameter now, bukan zona proses").not.toMatch(/getHours\(|getTimezoneOffset\(|toLocaleString\(/);
  });
});
