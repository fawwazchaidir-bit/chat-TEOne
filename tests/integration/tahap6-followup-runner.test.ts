/**
 * @tahap-6 PR B1 — RUNNER follow-up otomatis FU-1/FU-2 (src/modules/follow-up/runner.ts; ADR-0046 §6; prompt Tahap 6 §7 dan §9; CCP 6.1–6.4; kontrak inti #3, #5, #6, #7).
 *
 * STATUS: DIRANCANG sebagai bukti SIMULASI (database nyata + MockGraph lokal, tests/helpers/mock-graph.ts) dan berstatus "Dibuat, belum diuji" sampai dijalankan. Hasil eksekusi dicatat di PR/laporan Tahap 6;
 * BUKAN bukti Meta nyata. Semua data SINTETIS dan bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper; tanpa data pelanggan sungguhan.
 *
 * Cakupan (prompt §15, bagian runner): jalur sukses · keputusan "dilewati" di titik komit (per alasan, langkah lain tetap dievaluasi) · pemeriksaan terakhir `preSend` pada celah komit → kirim · dua worker +
 * restart (klaim atomik, sewa, idempotensi `fu-<id>`) · hasil kirim (gagal PASTI, belum pasti, TANPA retry buta, webhook `failed` sesudah diterima, penyapu) · zona waktu server berbeda · regresi AI (Tahap 4).
 * Pembatalan oleh peristiwa percakapan (hook), kontrol (opt-out, jeda, kill switch), pembuatan jadwal, layanan admin, dan migrasi dikerjakan berkas tes lain; di sini hanya yang menyangkut RUNNER.
 *
 * ASERSI YANG BERGANTUNG PADA DETAIL RUNNER (kebenarannya dibaca dari kode; bila gagal, periksa dulu asumsi ini sebelum menuduh helper atau tes):
 *  • urutan evaluasi `evaluate()`: pembatalan seluruh periode diam (flag → AI → tim → ditinjau → kill switch → kendali chat → pesan lain) SEBELUM aturan yang hanya melewati langkah (channel → jendela → terlambat →
 *    jam kirim → teks → koneksi → penerima → batas kirim → langkah sebelumnya). Karena itu `jendela_tertutup` mendahului `terlambat`, dan `terlambat` mendahului `di_luar_jam_kirim`;
 *  • kategori galat pesan `gagal` pada celah komit→kirim = bagian dasar alasan (`reasonBase`), mis. `kill_switch` untuk `kill_switch:global`;
 *  • Meta 5xx/timeout/tanpa-ID ⇒ `belum_pasti` (BUKAN gagal) dan 4xx/429 ⇒ `gagal` (classifyFailure); kode 131047 dari Meta diperlakukan sebagai `jendela_tertutup` (dilewati, tanpa tanda ditinjau);
 *  • penyapu hanya menyelaraskan langkah berstatus `dikirim`; langkah `selesai`/`belum_pasti` tidak diubah penyapu walau status pesan kemudian berubah (kebenaran = `messages.status`);
 *  • `follow_up_steps.updated_at` = jam SIMULASI (parameter `now`), sedangkan `messages.received_at`, `kill_switches.engaged_at` dan `follow_up_schedules.created_at` = jam database (helper mengatur created_at jadwal).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob, sweepSilentConversations } from "@/modules/automation";
import { evaluateReplyLimit } from "@/modules/automation/reply-limit";
import { reconcileUncertain, resetAccessCacheForTests, runMaintenance } from "@/modules/conversations-messages";
import { claimStep, processStep, sweepFollowUps } from "@/modules/follow-up/runner";
import { getReport } from "@/modules/reports";
import { acquireSendSlot, resetRateLimiterForTests } from "@/modules/whatsapp-adapter/rate-limiter";
import { world as aiWorld } from "../helpers/ai-world";
import { ownerQuery, resetDb } from "../helpers/db";
import { convId, enableFlag, inbound } from "../helpers/inbox";
import type { SendMode } from "../helpers/mock-graph";
import { enableFollowUp, markUnverified, markVerified, q } from "../helpers/tahap6";
import {
  CUSTOMER, DEFAULT_CUSTOMER_TEXT, FU_TEXT_1, FU_TEXT_2, PHONE_ADM, PHONE_HOT, addFuText, addMin, adminSaysDirect, archiveChannel, auditHasNoChatText, auditOf, convOf, customerSays, customerWebhook,
  dueOf, expireLease, fuMessages, fuWorld, jakartaHM, makeOperational, makeSuperCtx, makeTeamReady, recentLocalInstant, runAt, scheduleOf, scheduleSeeded, seedRepliedConversation, setFuSettings, setKill,
  statusWebhook, stepIdOf, stepsOf, unlistRecipient, useFuHarness as installFuHarness, withTZ,
  type FuWorld, type SeedOpts, type Seeded,
} from "../helpers/tahap6-followup";

const { mock } = installFuHarness(); // alias: nama berawalan "use" memicu aturan hooks React di luar komponen

const MIN = 60_000;
const LONG = 120_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const root = path.resolve(import.meta.dirname, "../..");

// ───────────────────────────── Penolong lokal ─────────────────────────────
const mkWorld = (o: { flag?: boolean; teamReady?: boolean; verified?: boolean } = {}) => fuWorld({ mockGraph: mock, ...o });

/** Satu percakapan berjadwal: seed (pemicu + balasan AI) → jadwal lahir lewat penjadwal NYATA; due, id langkah, dan id percakapan siap pakai. */
type Sched = { s: Seeded; id: string; conv: string; due1: Date; due2: Date; step1Id: string; step2Id: string };
async function sched(w: FuWorld, o: SeedOpts = {}): Promise<Sched> {
  const s = await seedRepliedConversation(w, o);
  if (!s.scheduleId) throw new Error(`jadwal tidak lahir (alasan: ${s.scheduleReason ?? "?"})`);
  const steps = await stepsOf(s.scheduleId);
  return { s, id: s.scheduleId, conv: s.conversationId, due1: dueOf(steps, 1), due2: dueOf(steps, 2), step1Id: await stepIdOf(s.scheduleId, 1), step2Id: await stepIdOf(s.scheduleId, 2) };
}

/**
 * Menanam jadwal LANGSUNG lewat SQL pemilik (tanpa penjadwal) pada percakapan yang sudah di-seed dengan `schedule: false`. Dipakai bila penjadwal sendiri menolak keadaan yang ingin diuji di titik
 * komit (mis. tim yang belum punya teks FU-2) atau bila `due_at` harus diatur eksplisit. Tim jadwal = tim percakapan saat ini; `created_at` = waktu simulasi pembuatan (seperti `scheduleSeeded`).
 */
async function plantSchedule(s: Seeded, due: { due1: Date; due2: Date }): Promise<Sched> {
  const id = (await q(
    `insert into follow_up_schedules(conversation_id, channel_id, team_id, trigger_message_id, trigger_at, reply_message_id, ai_version, created_at, updated_at)
     select c.id, c.channel_id, c.team_id, $2::uuid, $3::timestamptz, $4::uuid, c.ai_version, $5::timestamptz, $5::timestamptz from conversations c where c.id = $1 returning id`,
    [s.conversationId, s.triggerMessageId, s.triggerAt, s.replyMessageId, s.scheduleNow]))[0].id as string;
  for (const [step, dueAt] of [[1, due.due1], [2, due.due2]] as const) {
    await ownerQuery("insert into follow_up_steps(schedule_id, conversation_id, step, due_at) values($1,$2,$3,$4)", [id, s.conversationId, step, dueAt]);
  }
  return { s, id, conv: s.conversationId, due1: due.due1, due2: due.due2, step1Id: await stepIdOf(id, 1), step2Id: await stepIdOf(id, 2) };
}

/** Pesan keluar langsung lewat SQL pemilik (tanpa hook, tanpa mengubah status AI). `n` > 1 menyisipkan n pesan berurutan (received_at = at + 1 detik, 2 detik, …); `key` hanya untuk n = 1. */
async function insertOutbound(conv: string, source: "follow_up" | "ai" | "te_one" | "whatsapp_business_app", o: { at: Date; status?: string; n?: number; key?: string; wamid?: string; body?: string }): Promise<void> {
  await ownerQuery(
    `insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at, idempotency_key, provider_message_id)
     select c.id, c.channel_id, 'keluar', $2::text, 'text', $3::text, $4::text, $5::timestamptz + (g * interval '1 second'), $6::text, $7::text
     from conversations c, generate_series(1, $8::int) g where c.id = $1`,
    [conv, source, o.body ?? "Pesan keluar uji. (CONTOH)", o.status ?? "diterima_api", o.at, o.key ?? null, o.wamid ?? null, o.n ?? 1]);
}

const stepView = async (scheduleId: string) => (await stepsOf(scheduleId)).map((x) => [x.step, x.status, x.reason]);
const posts = () => mock.sends().length;
const bodiesOf = async (conv: string) => (await fuMessages(conv)).map((m) => m.body);
const countOf = async (sql: string, p: unknown[] = []) => Number((await q(sql, p))[0].n);

/** AI tetap Aktif pada versi 0 dan tanda "perlu ditinjau" = `flag` (bawaan: TANPA tanda). */
async function expectAi(conv: string, label: string, flag: string | null = null) {
  expect(await convOf(conv), `${label}: status AI/tanda tinjau`).toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 0, review_flag: flag });
}

async function waitUntil(pred: () => Promise<boolean>, ms = 8000) {
  const end = Date.now() + ms;
  while (!(await pred())) { if (Date.now() > end) throw new Error("waitUntil: batas waktu"); await new Promise((r) => setTimeout(r, 20)); }
}
/**
 * Menahan antrean batas kecepatan satu nomor ("pencuri token", pola tahap6-kirim-template): permintaan kirim yang SUDAH melewati titik komit menunggu di antrean batas kecepatan — SESUDAH komit dan
 * SEBELUM `preSend`. (`mock.hold("send")` menahan panggilan SESUDAH `preSend`, jadi tidak membuka celah itu.) Berhenti dengan memanggil fungsi yang dikembalikan.
 */
function starveSendSlots(phoneNumberId: string) {
  let on = true;
  const loop = (async () => { while (on) { await acquireSendSlot(phoneNumberId, 1, { maxWaitMs: 0 }); await new Promise((r) => setTimeout(r, 10)); } })();
  return async () => { on = false; await loop; };
}

/**
 * Menjalankan satu siklus pada `now` dan memastikan langkah `step` DILEWATI dengan `reason` persis: tepat satu langkah diklaim, 0 pesan follow_up baru, 0 POST baru ke MockGraph, audit `follow_up.skipped`
 * tepat satu (aktor sistem, hasil denied, tahap komit), AI tetap Aktif tanpa tanda "perlu ditinjau". Mengembalikan ringkasan siklus.
 */
async function runSkip(a: Sched, now: Date, reason: string, step: 1 | 2 = 1) {
  const msgs0 = (await fuMessages(a.conv)).length;
  const posts0 = posts();
  const r = await runAt(now);
  expect(r, `${reason}: ${JSON.stringify(r)}`).toMatchObject({ claimed: 1, sent: 0, skipped: 1, canceled: 0, failed: 0, uncertain: 0 });
  expect(await fuMessages(a.conv), `${reason}: pesan follow_up baru`).toHaveLength(msgs0);
  expect(posts(), `${reason}: POST baru ke Meta`).toBe(posts0);
  const row = (await stepsOf(a.id)).find((x) => x.step === step);
  expect(row, `${reason}: baris langkah`).toMatchObject({ status: "dilewati", reason, messageId: null });
  const au = await auditOf("follow_up.skipped", step === 1 ? a.step1Id : a.step2Id);
  expect(au, `${reason}: audit follow_up.skipped`).toHaveLength(1);
  expect(au[0], `${reason}: isi audit`).toMatchObject({ actor_label: "sistem:follow-up", result: "denied", metadata: { reason, reasonBase: reason, step, stage: "komit" } });
  await expectAi(a.conv, reason);
  return r;
}

/** Jam Asia/Jakarta (tanggal) untuk periode laporan. */
const jktDate = (ms: number) => new Date(ms + 7 * 60 * MIN).toISOString().slice(0, 10);

/** Mencoba menjadwalkan untuk pasangan pemicu/balasan yang sudah ada lewat penjadwal NYATA: alasan penolakan, atau "dibuat" bila jadwal lahir. */
async function scheduleOutcome(s: Seeded): Promise<string> {
  const r = await scheduleSeeded({ conversationId: s.conversationId, triggerMessageId: s.triggerMessageId, replyMessageId: s.replyMessageId, scheduleNow: s.scheduleNow });
  return r.scheduleId ? "dibuat" : (r.reason ?? "?");
}

// ═════════════════════════════════════════ 1. JALUR SUKSES ═════════════════════════════════════════
describe("@tahap-6 runner follow-up: jalur sukses FU-1 lalu FU-2 (CCP 6.1)", () => {
  it("FU-1 pada due FU-1 dan FU-2 pada due FU-2: body = teks aktif tim, kunci fu-<id>, source follow_up/type text, versi teks tercatat; AI tetap Aktif (versi sama); dasar jendela tidak berubah; jadwal selesai; audit committed + sent tanpa isi chat", async () => {
    const w = await mkWorld();
    const a = await sched(w); // T = 10.00 WIB: FU-1 12.00 (T+2j), FU-2 09.00 esok hari (T+23j)
    const T = a.s.triggerAt;
    expect([jakartaHM(a.due1), jakartaHM(a.due2)]).toEqual(["12:00", "09:00"]);
    const vId = async (step: 1 | 2) => (await q("select id from follow_up_text_versions where team_id = $1 and step = $2 and version_no = 1", [w.teamA, step]))[0].id as string;

    const r1 = await runAt(a.due1);
    expect(r1, JSON.stringify(r1)).toMatchObject({ claimed: 1, sent: 1, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
    const m1 = await fuMessages(a.conv);
    expect(m1).toHaveLength(1);
    expect(m1[0]).toMatchObject({ body: FU_TEXT_1, status: "diterima_api", idempotency_key: `fu-${a.step1Id}`, error_category: null });
    expect(m1[0]?.provider_message_id).toMatch(/^wamid\.mock\./); // ID dari MockGraph (SIMULASI), bukan Meta nyata
    expect((await q("select direction, source, type, is_history, channel_id from messages where id = $1", [m1[0]?.id]))[0]).toEqual({ direction: "keluar", source: "follow_up", type: "text", is_history: false, channel_id: w.chA.id });
    expect(posts()).toBe(1);
    const post1 = mock.sends()[0]!;
    expect(post1.path.endsWith(`/${PHONE_ADM}/messages`)).toBe(true);
    expect(post1.json).toMatchObject({ messaging_product: "whatsapp", type: "text", to: CUSTOMER, text: { body: FU_TEXT_1 }, biz_opaque_callback_data: `fu-${a.step1Id}` });
    const st1 = (await q("select text_version_id, message_id, attempts, lease_id, locked_until, sent_at from follow_up_steps where id = $1", [a.step1Id]))[0];
    expect(st1).toMatchObject({ text_version_id: await vId(1), message_id: m1[0]?.id, attempts: 1, lease_id: null, locked_until: null });
    expect((st1.sent_at as Date).getTime(), "sent_at = jam simulasi komit").toBe(a.due1.getTime());
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "terjadwal", null]]);
    expect((await scheduleOf(a.conv))[0], "jadwal tetap aktif sampai langkah terakhir").toMatchObject({ id: a.id, status: "aktif", cancelReason: null });
    expect((await convOf(a.conv)).last_customer_message_at?.getTime(), "follow-up tidak memperpanjang jendela layanan").toBe(T.getTime());
    await expectAi(a.conv, "setelah FU-1");

    const r2 = await runAt(a.due2);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
    const m2 = await fuMessages(a.conv);
    expect(m2.map((m) => m.body)).toEqual([FU_TEXT_1, FU_TEXT_2]);
    expect(m2.map((m) => m.status)).toEqual(["diterima_api", "diterima_api"]);
    expect(m2.map((m) => m.idempotency_key)).toEqual([`fu-${a.step1Id}`, `fu-${a.step2Id}`]);
    expect(new Set(m2.map((m) => m.idempotency_key)).size).toBe(2);
    expect(posts()).toBe(2);
    expect((mock.sends()[1]!.json as { text: { body: string } }).text.body).toBe(FU_TEXT_2);
    expect((await q("select text_version_id from follow_up_steps where id = $1", [a.step2Id]))[0].text_version_id).toBe(await vId(2));
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "selesai", null]]);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "selesai", cancelReason: null }]);
    expect((await convOf(a.conv)).last_customer_message_at?.getTime()).toBe(T.getTime());
    await expectAi(a.conv, "setelah FU-2");

    for (const [stepId, step, versionId, text] of [[a.step1Id, 1, await vId(1), FU_TEXT_1], [a.step2Id, 2, await vId(2), FU_TEXT_2]] as const) {
      const c = await auditOf("follow_up.committed", stepId);
      expect(c, `committed FU-${step}`).toHaveLength(1);
      expect(c[0]).toMatchObject({ actor_label: "sistem:follow-up", result: "success", metadata: { conversationId: a.conv, scheduleId: a.id, teamId: w.teamA, step, textVersionId: versionId, textVersionNo: 1, textLength: text.length, attempt: 1 } });
      const checks = (c[0]?.metadata as { checks: string[] }).checks;
      expect(checks, `pemeriksaan titik komit FU-${step}`).toEqual(expect.arrayContaining(["flag", "ai_aktif", "tim", "kill_switch", "kendali_chat", "pesan_lain", "channel", "jendela", "jam_kirim", "teks", "koneksi", "penerima", "batas_kirim"]));
      if (step === 2) expect(checks).toContain("langkah_sebelumnya");
      const s = await auditOf("follow_up.sent", stepId);
      expect(s, `sent FU-${step}`).toHaveLength(1);
      expect(s[0]).toMatchObject({ actor_label: "sistem:follow-up", result: "success", metadata: { conversationId: a.conv, step, status: "diterima_api" } });
    }
    expect(await auditHasNoChatText([FU_TEXT_1, FU_TEXT_2], { allActions: true })).toBe(true);
    expect(await auditHasNoChatText([DEFAULT_CUSTOMER_TEXT, CUSTOMER])).toBe(true);

    // sesudah selesai, siklus berikutnya tidak melakukan apa pun
    const after = await runAt(addMin(a.due2, 30));
    expect(after).toMatchObject({ claimed: 0, sent: 0, skipped: 0, canceled: 0 });
    expect(posts()).toBe(2);
  }, LONG);

  it("teks yang dikirim = versi AKTIF saat titik komit (versi baru yang ditambah sesudah jadwal lahir dipakai; versi lama utuh); versi dan panjang tercatat di audit tanpa isi", async () => {
    const w = await mkWorld();
    const a = await sched(w);
    const V2 = "Halo, apakah ada hal lain yang ingin Anda tanyakan? (CONTOH versi 2)";
    expect(await addFuText(w.teamA, 1, V2)).toBe(2);
    const v2Id = (await q("select id from follow_up_text_versions where team_id = $1 and step = 1 and version_no = 2", [w.teamA]))[0].id as string;

    await runAt(a.due1);
    await runAt(a.due2);
    expect(await bodiesOf(a.conv)).toEqual([V2, FU_TEXT_2]); // FU-1 memakai v2; FU-2 tetap v1
    expect((await q("select text_version_id from follow_up_steps where id = $1", [a.step1Id]))[0].text_version_id).toBe(v2Id);
    expect((await auditOf("follow_up.committed", a.step1Id))[0]).toMatchObject({ metadata: { textVersionId: v2Id, textVersionNo: 2, textLength: V2.length } });
    expect(await countOf("select count(*)::int n from follow_up_text_versions where team_id = $1 and step = 1", [w.teamA]), "versi lama tetap ada").toBe(2);
    expect(await auditHasNoChatText([V2, FU_TEXT_1, FU_TEXT_2], { allActions: true })).toBe(true);
  }, LONG);

  it("status pesan follow-up mengikuti BUKTI penyedia: diterima_api → terkirim → diterima → dibaca lewat webhook status; langkah tetap selesai; tanpa tanda ditinjau", async () => {
    const w = await mkWorld();
    const a = await sched(w);
    await runAt(a.due1);
    const wamid = (await fuMessages(a.conv))[0]?.provider_message_id as string;
    expect(wamid).toMatch(/^wamid\.mock\./);
    const statusNow = async () => (await fuMessages(a.conv))[0]?.status;
    expect(await statusNow()).toBe("diterima_api");
    for (const [provider, expected] of [["sent", "terkirim"], ["delivered", "diterima"], ["read", "dibaca"]] as const) {
      await statusWebhook(w, { wamid, status: provider });
      expect(await statusNow(), `webhook ${provider}`).toBe(expected);
    }
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "terjadwal", null]]);
    await expectAi(a.conv, "setelah status penyedia");
    expect(posts()).toBe(1);
  }, LONG);

  it("worker NYATA (runMaintenance, jam nyata): langkah yang jatuh tempo menurut jam nyata terkirim SEKALI; siklus kedua tidak mengirim ulang; flag dimatikan ⇒ jadwal dibatalkan 'flag_dimatikan' dan tidak ada pengiriman", async () => {
    await setFuSettings({ sendStartMinute: 0, sendEndMinute: 1440 }); // jam kirim sepanjang hari: hasil tidak bergantung jam nyata saat tes berjalan
    const w = await mkWorld();
    const T = new Date(Date.now() - 130 * MIN);
    const s = await seedRepliedConversation(w, { triggerAt: T, schedule: false });
    const a = await plantSchedule(s, { due1: new Date(Date.now() - 10 * MIN), due2: new Date(T.getTime() + 23 * 60 * MIN) });

    const cycle1 = await runMaintenance();
    expect(cycle1.followUps, "runMaintenance memanggil runner").toBe(1);
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_1]);
    expect(posts()).toBe(1);
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "terjadwal", null]]);
    const cycle2 = await runMaintenance();
    expect(cycle2.followUps).toBe(0);
    expect(posts(), "siklus kedua tidak mengirim ulang").toBe(1);

    await enableFollowUp(false);
    const cycle3 = await runMaintenance();
    expect(cycle3.followUps).toBe(0);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "flag_dimatikan" }]);
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "batal", "flag_dimatikan"]]);
    expect(posts()).toBe(1);
  }, LONG);
});

// ═════════════════════════════════════════ 2. DILEWATI DI TITIK KOMIT ═════════════════════════════════════════
describe("@tahap-6 runner follow-up: jam kirim [S, E) pada titik komit — batas SEBENARNYA, bukan E′ (D-59; ADR-0046)", () => {
  // T = 19.25 WIB ⇒ FU-1 = 21.25 (tepat E′ = 21.30 − 5 menit; slot sah terakhir), FU-2 = 18.25 esok hari (T+23j).
  const T = () => recentLocalInstant(19, 25);

  const SENT_ROWS = [{ offsetMin: 0, hm: "21:25", note: "due tepat E′" }, { offsetMin: 4, hm: "21:29", note: "E − 1 menit" }];
  it.each(SENT_ROWS)("diproses pada $hm ($note) ⇒ DIKIRIM", async ({ offsetMin, hm }) => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T() });
    expect(jakartaHM(a.due1)).toBe("21:25");
    const now = addMin(a.due1, offsetMin);
    expect(jakartaHM(now)).toBe(hm);
    const r = await runAt(now);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_1]);
    expect(posts()).toBe(1);
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "terjadwal", null]]);
  }, LONG);

  const SKIP_ROWS = [
    { offsetMin: 5, hm: "21:30", alasan: "di_luar_jam_kirim", note: "now = E (batas atas tidak termasuk)" },
    { offsetMin: 35, hm: "22:00", alasan: "di_luar_jam_kirim", note: "35 menit sesudah due" },
    { offsetMin: 60, hm: "22:25", alasan: "di_luar_jam_kirim", note: "keterlambatan tepat 60 menit masih dalam toleransi, tetapi di luar jam kirim" },
    { offsetMin: 61, hm: "22:26", alasan: "terlambat", note: "keterlambatan 61 menit: 'terlambat' mendahului pemeriksaan jam kirim" },
  ];
  it.each(SKIP_ROWS)("diproses pada $hm ($note) ⇒ FU-1 DILEWATI '$alasan'; FU-2 tetap terjadwal dan tetap terkirim pada waktunya", async ({ offsetMin, hm, alasan }) => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T() });
    const now = addMin(a.due1, offsetMin);
    expect(jakartaHM(now)).toBe(hm);
    await runSkip(a, now, alasan);
    expect(await stepView(a.id)).toEqual([[1, "dilewati", alasan], [2, "terjadwal", null]]);
    expect((await scheduleOf(a.conv))[0]).toMatchObject({ id: a.id, status: "aktif" });
    // langkah lain tetap dievaluasi pada waktunya (FU-1 yang dilewati BUKAN kegagalan)
    const r2 = await runAt(a.due2);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1, skipped: 0 });
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_2]);
    expect(posts()).toBe(1);
    expect(await stepView(a.id)).toEqual([[1, "dilewati", alasan], [2, "selesai", null]]);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "selesai", cancelReason: null }]);
  }, LONG);

  it("batas awal S = 08.00 TERMASUK: FU-1 yang ditunda ke jam buka (T = 05.00 ⇒ due 08.00) terkirim tepat pukul 08.00; FU-2 digeser MUNDUR ke 21.25 hari yang sama dan terkirim", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: recentLocalInstant(5, 0) });
    expect([jakartaHM(a.due1), jakartaHM(a.due2)]).toEqual(["08:00", "21:25"]);
    const r1 = await runAt(a.due1);
    expect(r1, JSON.stringify(r1)).toMatchObject({ claimed: 1, sent: 1, skipped: 0 });
    const r2 = await runAt(a.due2);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1, skipped: 0 });
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_1, FU_TEXT_2]);
    expect(posts()).toBe(2);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "selesai", cancelReason: null }]);
  }, LONG);
});

describe("@tahap-6 runner follow-up: jendela layanan, keterlambatan, dan urutan pemeriksaan di titik komit (D-06)", () => {
  const T10 = () => recentLocalInstant(10, 0); // FU-1 12.00, FU-2 09.00 esok (T+23j); batas kirim = T + 24j − 30m = 09.30 esok

  it("jendela: now = batas − 1 menit ⇒ FU-2 terkirim; now = batas (T + 23j 30m) ⇒ FU-2 DILEWATI 'jendela_tertutup'", async () => {
    const w1 = await mkWorld();
    const a1 = await sched(w1, { triggerAt: T10() });
    await runAt(a1.due1);
    const deadline = addMin(a1.s.triggerAt, 23 * 60 + 30);
    const ok = await runAt(addMin(deadline, -1));
    expect(ok, JSON.stringify(ok)).toMatchObject({ claimed: 1, sent: 1, skipped: 0 });
    expect(await bodiesOf(a1.conv)).toEqual([FU_TEXT_1, FU_TEXT_2]);

    await resetDb(); mock.reset(); resetAccessCacheForTests(); resetRateLimiterForTests();
    const w2 = await mkWorld();
    const a2 = await sched(w2, { triggerAt: T10() });
    await runAt(a2.due1);
    await runSkip(a2, addMin(a2.s.triggerAt, 23 * 60 + 30), "jendela_tertutup", 2);
    expect(await stepView(a2.id)).toEqual([[1, "selesai", null], [2, "dilewati", "jendela_tertutup"]]);
    expect(await scheduleOf(a2.conv)).toEqual([{ id: a2.id, status: "selesai", cancelReason: null }]);
    expect(await bodiesOf(a2.conv)).toEqual([FU_TEXT_1]);
  }, LONG);

  it("pemeriksaan jendela mendahului keterlambatan: pada T + 24j 30m KEDUA langkah dilewati 'jendela_tertutup' (bukan 'terlambat'); tidak ada pesan, tidak ada POST; jadwal selesai", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    const r = await runAt(addMin(a.s.triggerAt, 24 * 60 + 30));
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 2, sent: 0, skipped: 2, canceled: 0, failed: 0 });
    expect(await stepView(a.id)).toEqual([[1, "dilewati", "jendela_tertutup"], [2, "dilewati", "jendela_tertutup"]]);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "selesai", cancelReason: null }]);
    expect(await fuMessages(a.conv)).toEqual([]);
    expect(posts()).toBe(0);
  }, LONG);

  it("dasar jendela = last_customer_message_at TERBARU, bukan T pemicu: dengan now = T + 23j 30m 30d, percakapan yang dasarnya T + 1 menit masih terbuka (FU-2 terkirim) sedangkan yang dasarnya T sudah tertutup (dilewati)", async () => {
    const w = await mkWorld();
    const T = T10();
    const x = await sched(w, { triggerAt: T }); // kontrol: dasar = T
    const y = await sched(w, { triggerAt: T }); // dasar disimulasikan lebih baru lewat SQL (tanpa pesan baru, jadi jadwal tidak dibatalkan hook/pemeriksaan pesan)
    await ownerQuery("update conversations set last_customer_message_at = $2::timestamptz where id = $1", [y.conv, addMin(T, 1)]);
    const r1 = await runAt(x.due1);
    expect(r1, JSON.stringify(r1)).toMatchObject({ claimed: 2, sent: 2 });
    const now = new Date(addMin(T, 23 * 60 + 30).getTime() + 30_000);
    const r2 = await runAt(now);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 2, sent: 1, skipped: 1, failed: 0, uncertain: 0 });
    expect(await stepView(x.id)).toEqual([[1, "selesai", null], [2, "dilewati", "jendela_tertutup"]]);
    expect(await stepView(y.id)).toEqual([[1, "selesai", null], [2, "selesai", null]]);
    expect(await bodiesOf(x.conv)).toEqual([FU_TEXT_1]);
    expect(await bodiesOf(y.conv)).toEqual([FU_TEXT_1, FU_TEXT_2]);
    expect(posts()).toBe(3);
  }, LONG);

  it("keterlambatan: tepat 60 menit sesudah due ⇒ masih TERKIRIM; 61 menit ⇒ FU-1 dilewati 'terlambat' dan FU-2 tetap terkirim pada waktunya", async () => {
    const w1 = await mkWorld();
    const a1 = await sched(w1, { triggerAt: T10() });
    const r = await runAt(addMin(a1.due1, 60));
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, skipped: 0 });
    expect(await bodiesOf(a1.conv)).toEqual([FU_TEXT_1]);

    await resetDb(); mock.reset(); resetAccessCacheForTests(); resetRateLimiterForTests();
    const w2 = await mkWorld();
    const a2 = await sched(w2, { triggerAt: T10() });
    await runSkip(a2, addMin(a2.due1, 61), "terlambat");
    expect(await stepView(a2.id)).toEqual([[1, "dilewati", "terlambat"], [2, "terjadwal", null]]);
    const r2 = await runAt(a2.due2);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1 });
    expect(await bodiesOf(a2.conv)).toEqual([FU_TEXT_2]);
  }, LONG);

  it("keterlambatan FU-2: T = 08.30 ⇒ FU-2 digeser ke 21.25 hari yang sama; diproses 61 menit sesudah due (22.26, jendela masih terbuka) ⇒ dilewati 'terlambat'", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: recentLocalInstant(8, 30) });
    expect([jakartaHM(a.due1), jakartaHM(a.due2)]).toEqual(["10:30", "21:25"]);
    await runAt(a.due1);
    await runSkip(a, addMin(a.due2, 61), "terlambat", 2);
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "dilewati", "terlambat"]]);
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_1]);
  }, LONG);
});

describe("@tahap-6 runner follow-up: teks, tim, dan kesiapan koneksi di titik komit", () => {
  const T10 = () => recentLocalInstant(10, 0);

  it("teks FU-2 tim belum diisi (jadwal ditanam langsung karena penjadwal menolak tim itu) ⇒ FU-1 terkirim (Hotline), FU-2 dilewati 'teks_belum_diisi'; contoh tidak pernah dipakai", async () => {
    const w = await mkWorld();
    await makeTeamReady(w.teamB, { text2: null }); // tim Hotline: diaktifkan, hanya teks FU-1
    const s = await seedRepliedConversation(w, { channel: "B", triggerAt: T10(), schedule: false });
    expect(await scheduleOutcome(s), "penjadwal menolak tim yang belum siap").toBe("tim_tidak_aktif");
    const a = await plantSchedule(s, { due1: addMin(s.triggerAt, 120), due2: addMin(s.triggerAt, 23 * 60) });
    const r1 = await runAt(a.due1);
    expect(r1, JSON.stringify(r1)).toMatchObject({ claimed: 1, sent: 1 });
    expect(mock.sends()[0]!.path.endsWith(`/${PHONE_HOT}/messages`)).toBe(true);
    await runSkip(a, a.due2, "teks_belum_diisi", 2);
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "dilewati", "teks_belum_diisi"]]);
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_1]);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "selesai", cancelReason: null }]);
  }, LONG);

  it("teks FU-1 tim belum diisi ⇒ FU-1 dilewati 'teks_belum_diisi' dan FU-2 tetap terkirim dengan teksnya sendiri", async () => {
    const w = await mkWorld();
    await makeTeamReady(w.teamB, { text1: null });
    const s = await seedRepliedConversation(w, { channel: "B", triggerAt: T10(), schedule: false });
    const a = await plantSchedule(s, { due1: addMin(s.triggerAt, 120), due2: addMin(s.triggerAt, 23 * 60) });
    await runSkip(a, a.due1, "teks_belum_diisi", 1);
    const r2 = await runAt(a.due2);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1 });
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_2]);
    expect(await stepView(a.id)).toEqual([[1, "dilewati", "teks_belum_diisi"], [2, "selesai", null]]);
  }, LONG);

  it("versi teks AKTIF kini tidak sah (harga) ⇒ FU-1 dilewati 'teks_tidak_valid' (validasi diulang di titik komit; isi tidak dikutip); FU-2 (teks sah) tetap terkirim", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    const BAD = "Biaya pelatihan hanya Rp 500.000 (CONTOH)";
    expect(await addFuText(w.teamA, 1, BAD)).toBe(2);
    await runSkip(a, a.due1, "teks_tidak_valid", 1);
    expect(await stepView(a.id)).toEqual([[1, "dilewati", "teks_tidak_valid"], [2, "terjadwal", null]]);
    expect(await auditHasNoChatText([BAD, "500.000"], { allActions: true }), "isi teks tidak masuk audit").toBe(true);
    const r2 = await runAt(a.due2);
    expect(r2).toMatchObject({ claimed: 1, sent: 1 });
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_2]);
  }, LONG);

  it("tim dinonaktifkan atau tidak aktif di tabel teams sesudah jadwal lahir ⇒ titik komit MEMBATALKAN jadwal 'tim_dinonaktifkan' (kosakata dilewati 'tim_tidak_aktif' hanya milik penjadwal); 0 pesan, 0 POST", async () => {
    for (const [label, sql] of [
      ["follow_up_team_settings.enabled = false", "update follow_up_team_settings set enabled = false where team_id = $1"],
      ["teams.is_active = false", "update teams set is_active = false where id = $1"],
    ] as const) {
      await resetDb(); mock.reset(); resetAccessCacheForTests(); resetRateLimiterForTests();
      const w = await mkWorld();
      const a = await sched(w, { triggerAt: T10() });
      await ownerQuery(sql, [w.teamA]);
      const r = await runAt(a.due1);
      expect(r, `${label}: ${JSON.stringify(r)}`).toMatchObject({ claimed: 1, sent: 0, skipped: 0, canceled: 1 });
      expect(await scheduleOf(a.conv), label).toEqual([{ id: a.id, status: "batal", cancelReason: "tim_dinonaktifkan" }]);
      expect(await stepView(a.id), label).toEqual([[1, "batal", "tim_dinonaktifkan"], [2, "batal", "tim_dinonaktifkan"]]);
      expect(await fuMessages(a.conv), label).toEqual([]);
      expect(posts(), label).toBe(0);
      await expectAi(a.conv, label);
    }
  }, LONG);

  const KONEKSI: { label: string; breakIt: (w: FuWorld) => Promise<unknown>; fix: (w: FuWorld) => Promise<unknown> }[] = [
    { label: "koneksi channel belum terverifikasi", breakIt: (w) => markUnverified([w.chA.id]), fix: (w) => markVerified([w.chA.id]) },
    { label: "channel diarsipkan", breakIt: (w) => archiveChannel(w.chA.id), fix: (w) => ownerQuery("update channels set archived_at = null where id = $1", [w.chA.id]) },
  ];
  it.each(KONEKSI)("$label ⇒ FU-1 dilewati 'koneksi_tidak_siap' (0 POST); sesudah diperbaiki FU-2 terkirim", async ({ breakIt, fix }) => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await breakIt(w);
    await runSkip(a, a.due1, "koneksi_tidak_siap");
    await fix(w);
    const r2 = await runAt(a.due2);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1 });
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_2]);
    expect(posts()).toBe(1);
  }, LONG);

  it("token akses Meta tidak diisi di environment ⇒ FU-1 dilewati 'koneksi_tidak_siap' tanpa memanggil Meta; sesudah token dipulihkan FU-2 terkirim", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    const prev = process.env.META_ACCESS_TOKEN;
    try {
      delete process.env.META_ACCESS_TOKEN;
      resetEnvCacheForTests();
      await runSkip(a, a.due1, "koneksi_tidak_siap");
    } finally {
      if (prev === undefined) delete process.env.META_ACCESS_TOKEN; else process.env.META_ACCESS_TOKEN = prev;
      resetEnvCacheForTests();
    }
    const r2 = await runAt(a.due2);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1 });
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_2]);
  }, LONG);

  it("channel ditandai operasional sesudah jadwal lahir ⇒ langkah dilewati 'channel_operasional' (AGENTS §3.1); 0 pesan, 0 POST; jadwal tidak pernah terkirim", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await makeOperational(w.chA.id);
    await runSkip(a, a.due1, "channel_operasional");
    await runSkip(a, a.due2, "channel_operasional", 2);
    expect(await stepView(a.id)).toEqual([[1, "dilewati", "channel_operasional"], [2, "dilewati", "channel_operasional"]]);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "selesai", cancelReason: null }]);
    expect(await fuMessages(a.conv)).toEqual([]);
    expect(posts()).toBe(0);
  }, LONG);

  it("kontak tanpa identitas WhatsApp ⇒ dilewati 'tanpa_nomor_wa' (0 POST)", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await ownerQuery("delete from contact_identities where identity_type = 'wa_id' and contact_id = (select contact_id from conversations where id = $1)", [a.conv]);
    await runSkip(a, a.due1, "tanpa_nomor_wa");
    expect(posts()).toBe(0);
  }, LONG);

  it("non-production: penerima dihapus dari daftar uji ⇒ dilewati 'penerima_tidak_diizinkan' (AGENTS §3.6); ditambahkan lagi ⇒ FU-2 terkirim", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await unlistRecipient(a.s.customerId);
    await runSkip(a, a.due1, "penerima_tidak_diizinkan");
    await ownerQuery("insert into test_recipients(label, identity_value) values('Peserta uji', $1)", [a.s.customerId]);
    const r2 = await runAt(a.due2);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1 });
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_2]);
    expect(mock.sends()[0]!.json).toMatchObject({ to: a.s.customerId });
  }, LONG);

  const BANJIR: { source: "ai" | "follow_up"; note: string }[] = [
    { source: "ai", note: "20 pesan AI dalam 1 jam, tercatat SEBELUM jadwal dibuat (bukan 'AI membalas sesudah jadwal')" },
    { source: "follow_up", note: "20 pesan follow_up dalam 1 jam (follow_up ikut hitungan batas, D-29)" },
  ];
  it.each(BANJIR)("batas pengiriman otomatis tercapai ($note) ⇒ FU-1 dilewati 'batas_kirim_otomatis' TANPA eskalasi dan AI tetap Aktif; FU-2 (di luar 1 jam itu) terkirim", async ({ source }) => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    if (source === "ai") await ownerQuery("update follow_up_schedules set created_at = $2::timestamptz where id = $1", [a.id, addMin(a.due1, -5)]);
    await insertOutbound(a.conv, source, { at: addMin(a.due1, -40), n: 20 });
    // Keputusan follow-up menghitung ai DAN follow_up (perbaikan R-04: jalur AI Tahap 4 memakai bawaan `ai` saja, jadi follow-up tidak memakan jatah balasan AI).
    expect((await evaluateReplyLimit(getDb(), a.conv, a.due1, ["ai", "follow_up"])), "20 pesan dalam 1 jam terakhir ⇒ melampaui batas bawaan 20").toMatchObject({ exceeded: true, count: 20, limit: 20 });
    await runSkip(a, a.due1, "batas_kirim_otomatis");
    expect((await convOf(a.conv)), "tanpa eskalasi").toMatchObject({ ai_status: "aktif", ai_version: 0 });
    expect(await countOf("select count(*)::int n from ai_escalations where conversation_id = $1", [a.conv]), "tanpa eskalasi AI").toBe(0);
    expect((await q("select escalated_at from conversations where id = $1", [a.conv]))[0].escalated_at).toBeNull();
    const r2 = await runAt(a.due2);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1 });
    // `bodiesOf` memuat pula 20 pesan pengisi bersumber follow_up (penyusun batas); yang diperiksa hanya teks follow-up yang DIKIRIM runner.
    expect((await bodiesOf(a.conv)).filter((b) => b === FU_TEXT_1 || b === FU_TEXT_2)).toEqual([FU_TEXT_2]);
  }, LONG);

  const SEBELUMNYA: { status: string; reason: string }[] = [{ status: "gagal", reason: "parameter" }, { status: "belum_pasti", reason: "timeout" }];
  it.each(SEBELUMNYA)("FU-1 berstatus $status (diatur SQL) ⇒ FU-2 dilewati 'langkah_sebelumnya_gagal' di titik komit; tidak ada pengiriman; jadwal selesai", async ({ status, reason }) => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await ownerQuery("update follow_up_steps set status = $2, reason = $3 where id = $1", [a.step1Id, status, reason]);
    await runSkip(a, a.due2, "langkah_sebelumnya_gagal", 2);
    expect(await stepView(a.id)).toEqual([[1, status, reason], [2, "dilewati", "langkah_sebelumnya_gagal"]]);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "selesai", cancelReason: null }]);
    expect(posts()).toBe(0);
  }, LONG);

  it("FU-1 masih 'dikirim' (hasil belum diketahui) saat FU-2 jatuh tempo ⇒ FU-2 DITUNDA: kembali 'terjadwal', jatah percobaan tidak habis, tidak ada pesan/POST", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await ownerQuery("update follow_up_steps set status = 'dikirim', sent_at = $2 where id = $1", [a.step1Id, a.due1]);
    const r = await runAt(a.due2);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 0, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
    const row = (await q("select status, reason, attempts, lease_id, locked_until from follow_up_steps where id = $1", [a.step2Id]))[0];
    expect(row).toEqual({ status: "terjadwal", reason: null, attempts: 0, lease_id: null, locked_until: null });
    expect(await fuMessages(a.conv)).toEqual([]);
    expect(posts()).toBe(0);
    expect((await scheduleOf(a.conv))[0]).toMatchObject({ status: "aktif" });
  }, LONG);
});

// ═════════════════════════════════════════ 3. preSend ═════════════════════════════════════════
describe("@tahap-6 runner follow-up: pemeriksaan terakhir `preSend` pada celah komit → kirim (kontrak inti #6; CCP 6.2)", () => {
  /**
   * Cara membuat celah: kecepatan kirim nomor dibatasi 1/detik dan token diambil terus oleh "pencuri" (`starveSendSlots`), sehingga permintaan yang SUDAH melewati titik komit (baris pesan `diproses`,
   * langkah `dikirim`) menunggu di antrean batas kecepatan — SESUDAH komit dan SEBELUM `preSend`. Pada celah itu keadaan diubah (SQL atau webhook nyata). Hasil yang benar: tidak ada panggilan ke Meta,
   * pesan `gagal` PASTI dengan kategori = alasan, langkah dan jadwal dibatalkan, dan TANPA tanda "perlu ditinjau" (ini bukan kegagalan pengiriman).
   */
  async function raceCommitToSend(a: Sched, w: FuWorld, mutate: () => Promise<unknown>) {
    await ownerQuery("update channel_connections set rate_limit_per_sec = 1 where channel_id = $1", [w.chA.id]);
    resetRateLimiterForTests();
    const release = starveSendSlots(PHONE_ADM);
    let pending: ReturnType<typeof runAt> | undefined;
    try {
      pending = runAt(a.due1);
      await waitUntil(async () => (await fuMessages(a.conv)).length === 1);
      expect((await fuMessages(a.conv))[0], "sudah dikomit, belum dikirim").toMatchObject({ status: "diproses", provider_message_id: null });
      expect(await stepView(a.id)).toEqual([[1, "dikirim", null], [2, "terjadwal", null]]);
      expect(posts(), "belum ada POST ke Meta").toBe(0);
      await mutate();
    } finally {
      await release(); // token terisi kembali (≤ 1 detik) → permintaan lanjut ke preSend
    }
    return pending; // dilunasi sesudah `release()`: hasil siklus yang tertahan di celah komit → kirim
  }

  type Race = { label: string; category: string; cancel: string; flag?: string; mutate: (c: { a: Sched; w: FuWorld }) => Promise<unknown> };
  const RACES: Race[] = [
    { label: "pelanggan menulis (baris langsung sesudah jadwal, tanpa hook)", category: "pelanggan_membalas", cancel: "pelanggan_membalas", mutate: ({ a, w }) => customerSays(w, a.conv, { at: addMin(a.s.scheduleNow, 10) }) },
    { label: "pelanggan menulis lewat WEBHOOK nyata (hook lebih dulu membatalkan jadwal)", category: "pelanggan_membalas", cancel: "pelanggan_membalas", mutate: ({ w }) => customerWebhook(w, { text: "Saya masih ingin menanyakan satu hal lagi. (CONTOH)" }) },
    { label: "kill switch global menyala", category: "kill_switch", cancel: "kill_switch:global", mutate: () => setKill({ type: "global" }, { engaged: true }) },
    { label: "opt-out tercatat", category: "opt_out", cancel: "opt_out", mutate: ({ a }) => ownerQuery("insert into follow_up_chat_controls(conversation_id, opted_out_at, opt_out_source) values($1, now(), 'admin')", [a.conv]) },
    { label: "chat dijeda", category: "jeda_chat", cancel: "jeda_chat", mutate: ({ a }) => ownerQuery("insert into follow_up_chat_controls(conversation_id, paused_at) values($1, now())", [a.conv]) },
    { label: "AI dimatikan", category: "ai_off", cancel: "ai_off:manual", mutate: ({ a }) => ownerQuery("update conversations set ai_status = 'off', ai_off_reason = 'manual', ai_version = ai_version + 1 where id = $1", [a.conv]) },
    { label: "percakapan ditandai perlu ditinjau (tanda yang sudah ada TIDAK ditimpa)", category: "perlu_ditinjau", cancel: "perlu_ditinjau", flag: "tidak_terjawab_konfigurasi_berubah", mutate: ({ a }) => ownerQuery("update conversations set review_flag = 'tidak_terjawab_konfigurasi_berubah' where id = $1", [a.conv]) },
    { label: "percakapan dialihkan ke tim lain", category: "dialihkan_tim", cancel: "dialihkan_tim", mutate: ({ a, w }) => ownerQuery("update conversations set team_id = $2 where id = $1", [a.conv, w.teamK]) },
    { label: "flag follow_up dimatikan", category: "flag_dimatikan", cancel: "flag_dimatikan", mutate: () => enableFollowUp(false) },
  ];
  it.each(RACES)("balapan: $label SETELAH komit dan SEBELUM kirim ⇒ 0 POST; pesan 'gagal' pasti ($category); langkah dan jadwal batal ($cancel); tanpa tanda 'gagal kirim'", async (race) => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: recentLocalInstant(10, 0) });
    const r = await raceCommitToSend(a, w, () => race.mutate({ a, w }));
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 0, skipped: 0, canceled: 1, failed: 0, uncertain: 0 });
    expect(posts(), "TIDAK ADA panggilan ke Meta").toBe(0);
    const msgs = await fuMessages(a.conv);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ status: "gagal", error_category: race.category, provider_message_id: null, idempotency_key: `fu-${a.step1Id}` });
    expect(await stepView(a.id)).toEqual([[1, "batal", race.cancel], [2, "batal", race.cancel]]);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: race.cancel }]);
    expect(await auditOf("follow_up.cancelled", a.id), "audit pembatalan jadwal tepat satu").toHaveLength(1);
    const blocked = await auditOf("automation.send_blocked", msgs[0]?.id);
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ result: "denied", metadata: { reason: race.category, stage: "sebelum_kirim" } });
    expect(await auditOf("follow_up.failed"), "bukan kegagalan pengiriman").toHaveLength(0);
    expect(await auditOf("follow_up.review_flagged"), "tanpa penandaan 'perlu ditinjau' oleh runner").toHaveLength(0);
    expect((await convOf(a.conv)).review_flag, "tanda tinjau = yang sudah ada (bila ada), tidak ada yang baru").toBe(race.flag ?? null);
    // jadwal yang batal tidak hidup lagi
    const later = await runAt(a.due2);
    expect(later).toMatchObject({ claimed: 0, sent: 0 });
    expect(posts()).toBe(0);
  }, LONG);
});

// ═════════════════════════════════════════ 4. DUA WORKER + RESTART ═════════════════════════════════════════
describe("@tahap-6 runner follow-up: dua worker dan restart — klaim atomik, sewa, idempotensi (CCP 6.3)", () => {
  const T10 = () => recentLocalInstant(10, 0);

  it("dua runDueFollowUps SERENTAK pada satu langkah, 10 putaran dengan percakapan berbeda ⇒ tepat satu klaim, tepat satu pesan (kunci fu-<id> unik), tepat satu POST per putaran", async () => {
    const w = await mkWorld();
    const T = T10();
    const keys = new Set<string>();
    for (let round = 1; round <= 10; round++) {
      const a = await sched(w, { triggerAt: T });
      const [r1, r2] = await Promise.all([runAt(a.due1), runAt(a.due1)]);
      const label = `putaran ${round}: ${JSON.stringify([r1, r2])}`;
      expect(r1.claimed + r2.claimed, label).toBe(1);
      expect(r1.sent + r2.sent, label).toBe(1);
      expect(r1.failed + r2.failed + r1.uncertain + r2.uncertain + r1.skipped + r2.skipped + r1.canceled + r2.canceled, label).toBe(0);
      const msgs = await fuMessages(a.conv);
      expect(msgs, label).toHaveLength(1);
      expect(msgs[0]?.idempotency_key, label).toBe(`fu-${a.step1Id}`);
      keys.add(`fu-${a.step1Id}`);
      expect(posts(), label).toBe(round);
      expect(await stepView(a.id), label).toEqual([[1, "selesai", null], [2, "terjadwal", null]]);
    }
    expect(keys.size).toBe(10);
    expect(await countOf("select count(distinct idempotency_key)::int n from messages where source = 'follow_up'")).toBe(10);
    expect(await countOf("select count(*)::int n from messages where source = 'follow_up'")).toBe(10);
  }, LONG);

  it("dua runDueFollowUps serentak dengan EMPAT langkah jatuh tempo ⇒ tiap langkah tepat sekali (4 pesan, 4 kunci berbeda, 4 POST)", async () => {
    const w = await mkWorld();
    const T = T10();
    const all: Sched[] = [];
    for (let i = 0; i < 4; i++) all.push(await sched(w, { triggerAt: T }));
    const due = all[0]!.due1;
    const [r1, r2] = await Promise.all([runAt(due), runAt(due)]);
    expect(r1.claimed + r2.claimed, JSON.stringify([r1, r2])).toBe(4);
    expect(r1.sent + r2.sent).toBe(4);
    for (const a of all) {
      const msgs = await fuMessages(a.conv);
      expect(msgs, a.conv).toHaveLength(1);
      expect(msgs[0]?.idempotency_key).toBe(`fu-${a.step1Id}`);
      expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "terjadwal", null]]);
    }
    expect(posts()).toBe(4);
    expect(await countOf("select count(distinct idempotency_key)::int n from messages where source = 'follow_up'"), "empat kunci fu-<id> berbeda").toBe(4);
  }, LONG);

  it("batas `limit` per siklus: tiga langkah jatuh tempo, limit 2 ⇒ dua diklaim dan dikirim; siklus berikutnya mengirim sisanya; tiap langkah tepat sekali (3 pesan, 3 POST)", async () => {
    const w = await mkWorld();
    const T = T10();
    const all: Sched[] = [];
    for (let i = 0; i < 3; i++) all.push(await sched(w, { triggerAt: T }));
    const due = all[0]!.due1;
    const r1 = await runAt(due, { limit: 2 });
    expect(r1, JSON.stringify(r1)).toMatchObject({ claimed: 2, sent: 2 });
    expect(posts()).toBe(2);
    const r2 = await runAt(due, { limit: 2 });
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1 });
    expect(posts()).toBe(3);
    for (const a of all) expect(await fuMessages(a.conv), a.conv).toHaveLength(1);
    expect(await countOf("select count(distinct idempotency_key)::int n from messages where source = 'follow_up'")).toBe(3);
    const r3 = await runAt(due, { limit: 2 });
    expect(r3).toMatchObject({ claimed: 0, sent: 0 });
  }, LONG);

  it("claimStep atomik: dua pemanggil serentak pada tiap langkah (6 langkah) ⇒ tepat satu yang mendapat sewa; yang kalah mendapat null dan tidak mengubah apa pun", async () => {
    const w = await mkWorld();
    const T = T10();
    const all: Sched[] = [];
    for (let i = 0; i < 6; i++) all.push(await sched(w, { triggerAt: T }));
    for (const a of all) {
      const [x, y] = await Promise.all([claimStep(a.step1Id, a.due1), claimStep(a.step1Id, a.due1)]);
      expect([x, y].filter((c) => c !== null), a.conv).toHaveLength(1);
      expect((await q("select status, attempts from follow_up_steps where id = $1", [a.step1Id]))[0]).toEqual({ status: "diproses", attempts: 1 });
    }
    expect(posts(), "claimStep sendiri tidak mengirim").toBe(0);
  }, LONG);

  it("claimStep bersyarat: belum jatuh tempo / langkah lain yang belum jatuh tempo / sudah diklaim / jadwal tidak aktif ⇒ null; klaim sah memberi sewa 2 menit, lease_id baru, attempts 1", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    expect(await claimStep(a.step1Id, addMin(a.due1, -1)), "belum jatuh tempo").toBeNull();
    expect(await claimStep(a.step2Id, a.due1), "FU-2 belum jatuh tempo").toBeNull();
    const c = await claimStep(a.step1Id, a.due1);
    expect(c).toMatchObject({ id: a.step1Id, status: "diproses", attempts: 1 });
    expect(c?.leaseId).toMatch(UUID_RE);
    expect(c?.lockedUntil?.getTime(), "sewa = now + 2 menit").toBe(a.due1.getTime() + 2 * MIN);
    expect(await claimStep(a.step1Id, a.due1), "sudah diklaim").toBeNull();
    await ownerQuery("update follow_up_steps set attempts = 3 where id = $1", [a.step2Id]);
    expect(await claimStep(a.step2Id, a.due2), "jatah percobaan (MAX_ATTEMPTS = 3) habis").toBeNull();
    await ownerQuery("update follow_up_steps set attempts = 0 where id = $1", [a.step2Id]);
    await ownerQuery("update follow_up_schedules set status = 'batal', cancel_reason = 'jeda_chat', canceled_at = now() where id = $1", [a.id]);
    expect(await claimStep(a.step2Id, a.due2), "jadwal tidak aktif").toBeNull();
    expect(await fuMessages(a.conv)).toEqual([]);
  }, LONG);

  it("sewa kedaluwarsa tanpa pesan (proses mati sesudah klaim) ⇒ penyapu memulihkan lalu terkirim SEKALI (attempts 2); siklus berikutnya tidak mengirim ulang", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await expireLease(a.step1Id, { attempts: 1 });
    const r = await runAt(a.due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, failed: 0 });
    expect(r.swept, "penyapu memulihkan langkah").toBeGreaterThanOrEqual(1);
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_1]);
    expect(posts()).toBe(1);
    expect((await q("select attempts from follow_up_steps where id = $1", [a.step1Id]))[0].attempts).toBe(2);
    expect((await auditOf("follow_up.committed", a.step1Id))[0]).toMatchObject({ metadata: { attempt: 2 } });
    const again = await runAt(a.due1);
    expect(again).toMatchObject({ claimed: 0, sent: 0 });
    expect(posts()).toBe(1);
  }, LONG);

  it("sewa kedaluwarsa dengan attempts ≥ MAX_ATTEMPTS ⇒ TIDAK dikirim: langkah 'gagal' 'terlalu_banyak_percobaan', FU-2 dilewati 'langkah_sebelumnya_gagal', tanda 'follow_up_gagal'; sekali saja (idempoten)", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await expireLease(a.step1Id, { attempts: 3 });
    const r = await runAt(a.due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, failed: 1 });
    expect(await stepView(a.id)).toEqual([[1, "gagal", "terlalu_banyak_percobaan"], [2, "dilewati", "langkah_sebelumnya_gagal"]]);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "selesai", cancelReason: null }]);
    await expectAi(a.conv, "setelah percobaan habis", "follow_up_gagal");
    expect(await auditOf("follow_up.failed", a.step1Id)).toHaveLength(1);
    expect((await auditOf("follow_up.failed", a.step1Id))[0]).toMatchObject({ result: "failure", metadata: { category: "terlalu_banyak_percobaan", jalur: "penyapu" } });
    expect(await auditOf("follow_up.review_flagged", a.conv)).toHaveLength(1);
    expect(posts()).toBe(0);
    const again = await runAt(addMin(a.due1, 5));
    expect(again).toMatchObject({ claimed: 0, sent: 0, failed: 0 });
    expect(await auditOf("follow_up.failed", a.step1Id), "tidak digandakan").toHaveLength(1);
  }, LONG);

  it("komit oleh pemilik sewa LAMA setelah sewa direbut pekerja lain ⇒ 'lost': 0 pesan, 0 POST dan tidak mengubah langkah; pemilik sewa BARU mengirim tepat sekali", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    const old = await claimStep(a.step1Id, a.due1);
    expect(old).toMatchObject({ status: "diproses", attempts: 1 });
    const later = addMin(a.due1, 3); // sewa 2 menit sudah lewat menurut jam simulasi
    const sw = await sweepFollowUps(later);
    expect(sw.recovered, "penyapu memulihkan sewa kedaluwarsa").toBe(1);
    const fresh = await claimStep(a.step1Id, later);
    expect(fresh).toMatchObject({ status: "diproses", attempts: 2 });
    expect(fresh?.leaseId).not.toBe(old?.leaseId);

    expect(await processStep(old!, { now: () => later }), "pemilik sewa lama").toBe("lost");
    expect(await fuMessages(a.conv)).toEqual([]);
    expect(posts()).toBe(0);
    expect((await q("select status, lease_id from follow_up_steps where id = $1", [a.step1Id]))[0]).toEqual({ status: "diproses", lease_id: fresh?.leaseId });

    expect(await processStep(fresh!, { now: () => later }), "pemilik sewa baru").toBe("sent");
    expect(await bodiesOf(a.conv)).toEqual([FU_TEXT_1]);
    expect(posts()).toBe(1);
    expect(await processStep(old!, { now: () => later }), "pemilik lama lagi setelah selesai").toBe("lost");
    expect(await processStep(fresh!, { now: () => later }), "pemilik baru memproses ulang langkah yang sudah selesai").toBe("lost");
    expect(posts()).toBe(1);
  }, LONG);

  it("pengiriman yang MASIH berjalan (POST ditahan di Meta) tidak diproses ulang oleh worker kedua walau sewa sudah lewat menurut jam simulasi: tepat satu POST dan satu pesan", async () => {
    const prevTimeout = process.env.META_HTTP_TIMEOUT_MS;
    process.env.META_HTTP_TIMEOUT_MS = "20000"; // penahanan tidak boleh berubah menjadi timeout klien
    resetEnvCacheForTests();
    const release = mock.hold("send");
    try {
      const w = await mkWorld();
      const a = await sched(w, { triggerAt: T10() });
      const first = runAt(a.due1);
      await mock.waitFor(() => mock.sends().length === 1); // POST sudah tiba di mock dan ditahan
      const second = await runAt(addMin(a.due1, 5)); // "restart": worker kedua berjalan pada jam yang sudah melewati sewa pertama
      expect(second, JSON.stringify(second)).toMatchObject({ claimed: 0, sent: 0, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
      expect(posts(), "tidak ada POST kedua").toBe(1);
      expect(await stepView(a.id)).toEqual([[1, "dikirim", null], [2, "terjadwal", null]]);
      expect((await fuMessages(a.conv))[0]).toMatchObject({ status: "diproses", provider_message_id: null });
      release();
      const r = await first;
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1 });
      expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "terjadwal", null]]);
      expect((await fuMessages(a.conv))[0]).toMatchObject({ status: "diterima_api" });
      expect(posts()).toBe(1);
    } finally {
      release();
      if (prevTimeout === undefined) delete process.env.META_HTTP_TIMEOUT_MS; else process.env.META_HTTP_TIMEOUT_MS = prevTimeout;
      resetEnvCacheForTests();
    }
  }, LONG);

  it("proses mati SESUDAH komit (pesan 'diproses', langkah 'dikirim', Meta tidak pasti sudah dipanggil) ⇒ siklus berikutnya TIDAK mengirim ulang; sesudah rekonsiliasi pesan 'belum_pasti' langkah menjadi 'belum_pasti' + tanda; 0 POST", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await insertOutbound(a.conv, "follow_up", { at: new Date(), key: `fu-${a.step1Id}`, status: "diproses", body: FU_TEXT_1 });
    const msgId = (await fuMessages(a.conv))[0]?.id as string;
    await ownerQuery("update follow_up_steps set status = 'dikirim', message_id = $2, sent_at = $3, updated_at = $3, lease_id = null, locked_until = null, attempts = 1 where id = $1", [a.step1Id, msgId, a.due1]);
    const r = await runAt(addMin(a.due1, 5));
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, failed: 0, uncertain: 0 });
    expect(posts(), "tidak ada pengiriman ulang").toBe(0);
    expect(await stepView(a.id)).toEqual([[1, "dikirim", null], [2, "terjadwal", null]]);
    expect((await reconcileUncertain(new Date(Date.now() + 3600_000))).expired, "pesan 'diproses' tertahan dijadikan belum_pasti (G2-A06)").toBe(1);
    const r2 = await runAt(addMin(a.due1, 6));
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 0, sent: 0, uncertain: 1 });
    expect(await stepView(a.id)).toEqual([[1, "belum_pasti", "proses_terhenti"], [2, "dilewati", "langkah_sebelumnya_gagal"]]);
    await expectAi(a.conv, "setelah penyelarasan", "follow_up_belum_pasti");
    expect(posts()).toBe(0);
  }, LONG);

  it("lapis kedua idempotensi: pesan berkunci fu-<id> SUDAH ada saat langkah 'terjadwal' diklaim ⇒ tidak ada pesan/POST baru; langkah tertaut ke pesan lama (audit 'sudah_dikirim_sebelumnya') lalu diselaraskan penyapu menjadi 'selesai'", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await insertOutbound(a.conv, "follow_up", { at: new Date(), key: `fu-${a.step1Id}`, status: "diterima_api", wamid: "wamid.uji.fu-lama", body: FU_TEXT_1 });
    const old = (await fuMessages(a.conv))[0]!;
    const r = await runAt(a.due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 0, failed: 0 });
    expect(posts()).toBe(0);
    expect(await fuMessages(a.conv), "hanya pesan lama").toHaveLength(1);
    expect((await q("select status, message_id from follow_up_steps where id = $1", [a.step1Id]))[0]).toEqual({ status: "dikirim", message_id: old.id });
    const sk = await auditOf("follow_up.skipped", a.step1Id);
    expect(sk).toHaveLength(1);
    expect(sk[0]).toMatchObject({ metadata: { reason: "sudah_dikirim_sebelumnya", stage: "komit" } });
    const r2 = await runAt(addMin(a.due1, 1));
    expect(r2, JSON.stringify(r2)).toMatchObject({ sent: 1 });
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "terjadwal", null]]);
    expect(posts()).toBe(0);
  }, LONG);
});

// ═════════════════════════════════════════ 5. HASIL KIRIM ═════════════════════════════════════════
describe("@tahap-6 runner follow-up: hasil kirim — gagal PASTI vs belum pasti, TANPA retry buta (kontrak inti #5; CCP 6.2)", () => {
  const T10 = () => recentLocalInstant(10, 0);

  const OUTCOMES: { mode: SendMode; step: "gagal" | "belum_pasti"; category: string; flag: string; audit: string }[] = [
    { mode: "http400", step: "gagal", category: "parameter", flag: "follow_up_gagal", audit: "follow_up.failed" },
    { mode: "http429", step: "gagal", category: "rate_limit", flag: "follow_up_gagal", audit: "follow_up.failed" },
    { mode: "http131049", step: "gagal", category: "pemasaran_dibatasi", flag: "follow_up_gagal", audit: "follow_up.failed" },
    { mode: "http130497", step: "gagal", category: "pembatasan_negara", flag: "follow_up_gagal", audit: "follow_up.failed" },
    { mode: "http500", step: "belum_pasti", category: "server_meta", flag: "follow_up_belum_pasti", audit: "follow_up.uncertain" },
    { mode: "noid", step: "belum_pasti", category: "respons_tidak_dikenal", flag: "follow_up_belum_pasti", audit: "follow_up.uncertain" },
    { mode: "timeout", step: "belum_pasti", category: "timeout", flag: "follow_up_belum_pasti", audit: "follow_up.uncertain" },
  ];
  it.each(OUTCOMES)("Meta: $mode ⇒ langkah $step ($category); TEPAT 1 POST; FU-2 dilewati 'langkah_sebelumnya_gagal'; tanda $flag; AI tetap Aktif; siklus/rekonsiliasi berikutnya TIDAK mengirim ulang", async ({ mode, step, category, flag, audit }) => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    mock.sendMode = mode;
    const r = await runAt(a.due1);
    expect(r, JSON.stringify(r)).toMatchObject(step === "gagal" ? { claimed: 1, failed: 1, uncertain: 0, sent: 0 } : { claimed: 1, failed: 0, uncertain: 1, sent: 0 });
    expect(posts()).toBe(1);
    const msgs = await fuMessages(a.conv);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ status: step, error_category: category, provider_message_id: null, idempotency_key: `fu-${a.step1Id}` });
    expect(await stepView(a.id)).toEqual([[1, step, category], [2, "dilewati", "langkah_sebelumnya_gagal"]]);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "selesai", cancelReason: null }]);
    await expectAi(a.conv, mode, flag);
    const au = await auditOf(audit, a.step1Id);
    expect(au, `audit ${audit}`).toHaveLength(1);
    expect(au[0]).toMatchObject({ actor_label: "sistem:follow-up", result: "failure", metadata: { conversationId: a.conv, step: 1, messageId: msgs[0]?.id, category } });
    const fl = await auditOf("follow_up.review_flagged", a.conv);
    expect(fl).toHaveLength(1);
    expect(fl[0]).toMatchObject({ metadata: { reason: flag, flagged: true, error: false, jalur: "pekerja", stepId: a.step1Id } });
    expect(await auditOf("follow_up.skipped", a.step2Id), "FU-2 dilewati dengan jejak audit").toHaveLength(1);

    // Meta pulih; siklus berulang pada beberapa jam; rekonsiliasi pesan keluar berjalan ⇒ tetap SATU POST (tanpa retry buta)
    mock.sendMode = "ok";
    for (const t of [a.due1, addMin(a.due1, 5), a.due2, addMin(a.due2, 5)]) await runAt(t);
    await reconcileUncertain(new Date(Date.now() + 3600_000));
    expect(posts(), "tidak ada pengiriman ulang").toBe(1);
    expect(await fuMessages(a.conv)).toHaveLength(1);
    expect(await auditHasNoChatText([FU_TEXT_1, FU_TEXT_2], { allActions: true })).toBe(true);
  }, LONG);

  it("Meta 131047 (jendela layanan tertutup menurut Meta) ⇒ langkah DILEWATI 'jendela_tertutup' (tanpa tanda ditinjau; 1 POST sudah terjadi); pesan 'gagal' kategori jendela_layanan; FU-2 tetap dijadwalkan", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    mock.sendMode = "window131047";
    const r = await runAt(a.due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 0, skipped: 1, failed: 0, uncertain: 0 });
    expect(posts()).toBe(1);
    expect((await fuMessages(a.conv))[0]).toMatchObject({ status: "gagal", error_category: "jendela_layanan" });
    expect(await stepView(a.id)).toEqual([[1, "dilewati", "jendela_tertutup"], [2, "terjadwal", null]]);
    await expectAi(a.conv, "131047");
    expect((await auditOf("follow_up.skipped", a.step1Id))[0]).toMatchObject({ metadata: { reason: "jendela_tertutup", stage: "sebelum_kirim" } });
    expect(await auditOf("follow_up.failed", a.step1Id)).toHaveLength(0); // per objek: audit_log append-only dan tidak dikosongkan antar tes
  }, LONG);

  it("hasil tidak pasti lalu webhook status membawa kunci idempotensi (biz_opaque_callback_data): pesan tertaut ke ID provider TANPA kirim ulang; langkah tetap 'belum_pasti' dan tanda tinjau tetap (tidak hilang sendiri)", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    mock.sendMode = "http500";
    await runAt(a.due1);
    const key = `fu-${a.step1Id}`;
    expect(mock.sends()[0]!.json).toMatchObject({ biz_opaque_callback_data: key });
    for (const s of ["sent", "delivered"] as const) await statusWebhook(w, { wamid: "wamid.sebenarnya.fu1", status: s, extra: { biz_opaque_callback_data: key } });
    expect((await fuMessages(a.conv))[0]).toMatchObject({ status: "diterima", provider_message_id: "wamid.sebenarnya.fu1" });
    mock.sendMode = "ok";
    await runAt(addMin(a.due1, 2));
    await runAt(a.due2);
    expect(posts(), "tanpa kirim ulang").toBe(1);
    expect(await stepView(a.id)).toEqual([[1, "belum_pasti", "server_meta"], [2, "dilewati", "langkah_sebelumnya_gagal"]]);
    await expectAi(a.conv, "setelah rekonsiliasi", "follow_up_belum_pasti");
  }, LONG);

  it("webhook status 'failed' SESUDAH Meta menerima follow-up ⇒ pesan 'gagal', percakapan ditandai 'follow_up_gagal' (hanya sekali, idempoten), sisa jadwal batal 'perlu_ditinjau', AI tetap Aktif, 0 pengiriman ulang", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await runAt(a.due1);
    const wamid = (await fuMessages(a.conv))[0]?.provider_message_id as string;
    expect((await fuMessages(a.conv))[0]?.status).toBe("diterima_api");
    await statusWebhook(w, { wamid, status: "failed", extra: { errors: [{ code: 131026, title: "Message undeliverable" }] } });
    expect((await fuMessages(a.conv))[0]).toMatchObject({ status: "gagal", error_category: "ditolak_penyedia" });
    await expectAi(a.conv, "setelah failed", "follow_up_gagal");
    const fl = await auditOf("follow_up.review_flagged", a.conv);
    expect(fl).toHaveLength(1);
    expect(fl[0]).toMatchObject({ actor_label: "sistem:status-penyedia", metadata: { reason: "follow_up_gagal", detail: "status_failed_sesudah_diterima", messageId: (await fuMessages(a.conv))[0]?.id, stepId: a.step1Id, jalur: "webhook_status", flagged: true, error: false } });
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "perlu_ditinjau" }]);
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "batal", "perlu_ditinjau"]]); // langkah yang sudah 'selesai' TIDAK diubah (kebenaran = status pesan)
    // webhook ganda dan siklus berikutnya: idempoten
    await statusWebhook(w, { wamid, status: "failed", extra: { errors: [{ code: 131026, title: "Message undeliverable" }] } });
    await runAt(a.due2);
    expect(await auditOf("follow_up.review_flagged", a.conv), "satu penandaan").toHaveLength(1);
    expect(posts()).toBe(1);
    await expectAi(a.conv, "setelah webhook ganda", "follow_up_gagal");
  }, LONG);

  const RECON: { label: string; msgStatus: string; msgCategory: string | null; step: string; reason: string; flag: string | null; audit: string }[] = [
    { label: "diterima_api", msgStatus: "diterima_api", msgCategory: null, step: "selesai", reason: "", flag: null, audit: "follow_up.sent" },
    { label: "gagal", msgStatus: "gagal", msgCategory: "ditolak_penyedia", step: "gagal", reason: "ditolak_penyedia", flag: "follow_up_gagal", audit: "follow_up.failed" },
    { label: "belum_pasti", msgStatus: "belum_pasti", msgCategory: "proses_terhenti", step: "belum_pasti", reason: "proses_terhenti", flag: "follow_up_belum_pasti", audit: "follow_up.uncertain" },
  ];
  it.each(RECON)("penyapu menyelaraskan langkah 'dikirim' berumur > 30 detik dengan BUKTI pesan: pesan $label ⇒ langkah $step; hanya sekali; tanpa pengiriman", async ({ msgStatus, msgCategory, step, reason, flag, audit }) => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await runAt(a.due1); // pesan nyata terkirim (1 POST); lalu keadaan "proses mati sebelum menutup langkah" disimulasikan lewat SQL
    const m = (await fuMessages(a.conv))[0]!;
    await ownerQuery("update messages set status = $2, error_category = $3 where id = $1", [m.id, msgStatus, msgCategory]);
    await ownerQuery("update follow_up_steps set status = 'dikirim', reason = null, updated_at = $2 where id = $1", [a.step1Id, a.due1]);
    const young = await runAt(addMin(a.due1, 0)); // umur 0 detik (< 30 detik): belum diselaraskan
    expect(young.swept, "terlalu muda untuk diselaraskan").toBe(0);
    expect((await stepView(a.id))[0]).toEqual([1, "dikirim", null]);

    const r = await runAt(addMin(a.due1, 1));
    const au = await auditOf(audit, a.step1Id);
    const reconciled = au.filter((x) => (x.metadata as { jalur?: string }).jalur === "penyapu");
    expect(reconciled, `audit ${audit} jalur penyapu`).toHaveLength(1);
    expect(r.sent + r.failed + r.uncertain, JSON.stringify(r)).toBe(1);
    expect((await stepView(a.id))[0]).toEqual([1, step, step === "selesai" ? null : reason]);
    await expectAi(a.conv, `penyapu (pesan ${msgStatus})`, flag);
    await runAt(addMin(a.due1, 2));
    expect((await auditOf(audit, a.step1Id)).filter((x) => (x.metadata as { jalur?: string }).jalur === "penyapu"), "idempoten").toHaveLength(1);
    expect(posts(), "penyapu tidak pernah mengirim").toBe(1);
    if (step !== "selesai") expect((await stepView(a.id))[1]).toEqual([2, "dilewati", "langkah_sebelumnya_gagal"]);
  }, LONG);
});

// ═════════════════════════════════════════ 6. ZONA WAKTU SERVER ═════════════════════════════════════════
describe("@tahap-6 runner follow-up: zona waktu server berbeda — due_at dan keputusan kirim/lewati IDENTIK (CCP 6.4; T1-F19)", () => {
  /**
   * Skenario inti dengan T = 22.30 WIB: FU-1 ditunda ke jam buka (08.00 esok), FU-2 digeser mundur ke 21.25 esok (jam kirim berakhir 21.30). Dua percakapan: X (FU-2 pada due ⇒ terkirim) dan
   * Y (due FU-2 digeser SQL ke 21.26 dan diproses 21.30 ⇒ tepat batas E ⇒ dilewati). Seluruhnya dijalankan di dalam `withTZ`; hasil dibandingkan antar zona proses DAN dengan nilai harapan literal.
   * `jamLokalProses` membuktikan zona proses benar-benar berbeda (bila sama, tes ini hampa dan gagal terbuka).
   */
  async function skenario(tz: string, T: Date) {
    return withTZ(tz, async () => {
      await resetDb(); mock.reset(); resetAccessCacheForTests(); resetRateLimiterForTests();
      const w = await mkWorld();
      const x = await sched(w, { triggerAt: T });
      const y = await sched(w, { triggerAt: T });
      await ownerQuery("update follow_up_steps set due_at = $2::timestamptz where id = $1", [y.step2Id, addMin(y.due2, 1)]); // 21.26
      const dues = [x.due1, x.due2, y.due1, addMin(y.due2, 1)].map((d) => d.toISOString());
      await runAt(x.due1); // FU-1 kedua percakapan (08.00)
      await runAt(x.due2); // FU-2 X (21.25); FU-2 Y (21.26) belum jatuh tempo
      await runAt(addMin(x.due2, 5)); // 21.30 = batas atas jam kirim: FU-2 Y dilewati
      return {
        jamLokalProses: new Date(Date.UTC(2026, 0, 15, 12, 0, 0)).getHours(),
        hm: [jakartaHM(x.due1), jakartaHM(x.due2), jakartaHM(addMin(x.due2, 5))],
        dues,
        x: await stepView(x.id), y: await stepView(y.id),
        bodiesX: await bodiesOf(x.conv), bodiesY: await bodiesOf(y.conv),
        posts: posts(),
        planTimezone: ((await q("select plan_snapshot -> 'settings' ->> 'timezone' tz from follow_up_schedules where id = $1", [x.id]))[0].tz as string),
      };
    });
  }

  it("TZ proses ∈ {UTC, Asia/Jakarta, America/Los_Angeles}: jadwal FU-1 (08.00 esok) dan FU-2 (21.25 esok), FU-2 X terkirim pada due, FU-2 Y dilewati 'di_luar_jam_kirim' pada 21.30 — identik di ketiga zona", async () => {
    const T = recentLocalInstant(22, 30);
    const hasil = { UTC: await skenario("UTC", T), JAKARTA: await skenario("Asia/Jakarta", T), LA: await skenario("America/Los_Angeles", T) };
    expect([hasil.UTC.jamLokalProses, hasil.JAKARTA.jamLokalProses, hasil.LA.jamLokalProses], "zona proses benar-benar berbeda").toEqual([12, 19, 4]);
    const tanpaProbe = (h: typeof hasil.UTC) => ({ ...h, jamLokalProses: 0 }); // probe zona proses sudah diperiksa di atas; sisanya WAJIB identik
    const harapan = {
      jamLokalProses: 0,
      hm: ["08:00", "21:25", "21:30"],
      dues: [addMin(T, 9 * 60 + 30), addMin(T, 22 * 60 + 55), addMin(T, 9 * 60 + 30), addMin(T, 22 * 60 + 56)].map((d) => d.toISOString()),
      x: [[1, "selesai", null], [2, "selesai", null]],
      y: [[1, "selesai", null], [2, "dilewati", "di_luar_jam_kirim"]],
      bodiesX: [FU_TEXT_1, FU_TEXT_2], bodiesY: [FU_TEXT_1],
      posts: 3,
      planTimezone: "Asia/Jakarta",
    };
    expect(tanpaProbe(hasil.UTC), "UTC").toEqual(harapan);
    expect(tanpaProbe(hasil.JAKARTA), "Asia/Jakarta").toEqual(harapan);
    expect(tanpaProbe(hasil.LA), "America/Los_Angeles").toEqual(harapan);
  }, LONG * 2);
});

// ═════════════════════════════════════════ 7. REGRESI AI (TAHAP 4) ═════════════════════════════════════════
describe("@tahap-6 runner follow-up: regresi AI — follow-up BUKAN balasan manusia/AI dan ikut batas pengiriman otomatis (ADR-0046 §6)", () => {
  beforeEach(() => { process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
  afterEach(() => { delete process.env.AI_REPLY_DELAY_MS; resetEnvCacheForTests(); });

  const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
  const jawab = (teks: string): CompletionResult => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
  function prov(respond: (req: CompletionRequest, n: number) => CompletionResult) {
    const seen: CompletionRequest[] = [];
    const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
    return { provider, seen };
  }
  type AiX = Awaited<ReturnType<typeof aiWorld>>;
  async function ask(x: AiX, text: string) {
    await inbound({ text });
    const conv = await convId(x.w.chA.id);
    const job = (await q("select id from automation_jobs where conversation_id = $1 and kind = 'ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string | undefined;
    expect(job, "job ai_reply dibuat oleh subscriber").toBeTruthy();
    return { conv, job: job as string };
  }
  const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
  /** Pesan keluar bersumber `source` tepat 2 detik SESUDAH pesan pelanggan pertama percakapan. */
  const outboundAfterCustomer = (conv: string, source: string, status = "diterima_api") => ownerQuery(
    `insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at)
     select c.id, c.channel_id, 'keluar', $2::text, 'text', 'pesan keluar uji (CONTOH)', $3::text,
       (select t.received_at from messages t where t.conversation_id = c.id and t.direction = 'masuk' order by t.received_at limit 1) + interval '2 seconds' from conversations c where c.id = $1`,
    [conv, source, status]);
  const QUESTION = "apakah online?";
  const ANSWER = "Pelatihan berlangsung online.";

  const COVERS: { source: "follow_up" | "te_one" | "ai"; hasil: { status: string; reason?: string }; jawabKe: boolean }[] = [
    { source: "follow_up", hasil: { status: "selesai" }, jawabKe: true },
    { source: "te_one", hasil: { status: "dibatalkan", reason: "admin_sudah_membalas" }, jawabKe: false },
    { source: "ai", hasil: { status: "dibatalkan", reason: "sudah_dijawab" }, jawabKe: false },
  ];
  it.each(COVERS)("pesan keluar '$source' sesudah pesan pelanggan ⇒ job AI berikutnya: $hasil.status (follow_up TIDAK dianggap 'sudah dijawab'/'admin membalas'; te_one dan ai tetap)", async ({ source, hasil, jawabKe }) => {
    const x = await aiWorld();
    const { conv, job } = await ask(x, QUESTION);
    await outboundAfterCustomer(conv, source);
    const p = prov(() => jawab(ANSWER));
    await fast(job);
    expect(await runAutomationJob(job, { provider: p.provider })).toMatchObject(hasil);
    expect(p.seen, "model dipanggil hanya bila job lanjut").toHaveLength(jawabKe ? 1 : 0);
    expect(posts(), "jawaban AI terkirim hanya bila job lanjut").toBe(jawabKe ? 1 : 0);
  }, LONG);

  it("follow_up TIDAK memakan jatah balasan AI (D-29; perbaikan R-04): batas 1 per jam + satu follow_up (berstatus apa pun) ⇒ job AI TETAP menjawab (tanpa eskalasi 'batas_balasan_ai'); jalur AI Tahap 4 identik tanpa/dengan follow_up", async () => {
    // Keputusan awal (PR B1 sebelum tinjauan) menghitung follow_up pada batas jalur AI; tinjauan menunjukkan batas organisasi sekecil 1 membuat satu follow-up cukup untuk mengeskalasi jawaban AI berikutnya.
    // Kini follow_up dihitung HANYA oleh keputusan follow-up sendiri (`evaluateReplyLimit(..., ["ai","follow_up"])`, diuji di bawah); jalur AI memakai bawaan `ai` saja.
    for (const status of [undefined, "gagal"] as const) {
      await resetDb(); mock.reset(); resetAccessCacheForTests(); resetRateLimiterForTests();
      const x = await aiWorld();
      await ownerQuery("update org_settings set ai_reply_limit_per_hour = 1");
      const a = await ask(x, QUESTION);
      await outboundAfterCustomer(a.conv, "follow_up", status);
      await fast(a.job);
      expect(await runAutomationJob(a.job, { provider: prov(() => jawab(ANSWER)).provider }), `follow_up status ${status ?? "diterima_api"}`).toMatchObject({ status: "selesai" });
      expect((await convOf(a.conv))).toMatchObject({ ai_status: "aktif" });
    }
  }, LONG);

  it("evaluateReplyLimit menghitung ai DAN follow_up dalam 1 jam terakhir, mengabaikan yang 'gagal' dan yang lebih tua dari 1 jam", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: recentLocalInstant(10, 0) });
    await ownerQuery("update org_settings set ai_reply_limit_per_hour = 3");
    const now = a.due1; // balasan AI seed berumur 1j 59m 30d ⇒ di luar jendela hitung
    const limit = () => evaluateReplyLimit(getDb(), a.conv, now, ["ai", "follow_up"]); // sumber yang dihitung keputusan follow-up (perbaikan R-04)
    const limitAi = () => evaluateReplyLimit(getDb(), a.conv, now); // bawaan = jalur AI Tahap 4: HANYA source ai
    expect(await limit()).toEqual({ exceeded: false, count: 0, limit: 3 });
    await insertOutbound(a.conv, "follow_up", { at: addMin(now, -30) });
    await insertOutbound(a.conv, "ai", { at: addMin(now, -20) });
    expect(await limit()).toEqual({ exceeded: false, count: 2, limit: 3 });
    await insertOutbound(a.conv, "follow_up", { at: addMin(now, -10), status: "gagal" });
    await insertOutbound(a.conv, "follow_up", { at: addMin(now, -61) });
    expect(await limit(), "gagal dan > 1 jam tidak dihitung").toEqual({ exceeded: false, count: 2, limit: 3 });
    await insertOutbound(a.conv, "follow_up", { at: addMin(now, -5) });
    expect(await limit()).toEqual({ exceeded: true, count: 3, limit: 3 });
    await insertOutbound(a.conv, "te_one", { at: addMin(now, -4) });
    expect((await limit()).count, "balasan admin bukan pengiriman otomatis").toBe(3);
    // jalur AI (bawaan): pesan follow_up TIDAK dihitung — hanya satu `ai` pada 20 menit lalu
    expect(await limitAi(), "bawaan menghitung source ai saja (Tahap 4 identik)").toEqual({ exceeded: false, count: 1, limit: 3 });
  }, LONG);

  const SILENT: { source: "follow_up" | "whatsapp_business_app"; recorded: number; note: string }[] = [
    { source: "follow_up", recorded: 1, note: "follow_up bukan 'pesan terakhir': pelanggan tetap dianggap diam sejak jawaban AI" },
    { source: "whatsapp_business_app", recorded: 0, note: "kontras: balasan dari HP admin adalah pesan terakhir ⇒ tidak dicatat" },
  ];
  it.each(SILENT)("sweepSilentConversations: pesan terakhir bersumber $source ⇒ dicatat TIDAK_ADA_RESPON sebanyak $recorded ($note); tanpa pesan baru", async ({ source, recorded }) => {
    const x = await aiWorld();
    const { conv, job } = await ask(x, QUESTION);
    await fast(job);
    expect(await runAutomationJob(job, { provider: prov(() => jawab(ANSWER)).provider })).toMatchObject({ status: "selesai" });
    await ownerQuery("update messages set received_at = now() - interval '26 hours' where conversation_id = $1 and direction = 'masuk'", [conv]);
    await ownerQuery("update messages set received_at = now() - interval '25 hours' where conversation_id = $1 and direction = 'keluar'", [conv]);
    await ownerQuery(
      `insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at)
       select c.id, c.channel_id, 'keluar', $2::text, 'text', 'pesan keluar uji (CONTOH)', 'diterima_api', now() - interval '2 hours' from conversations c where c.id = $1`, [conv, source]);
    const sendsBefore = posts();
    expect((await sweepSilentConversations(new Date())).recorded).toBe(recorded);
    expect((await sweepSilentConversations(new Date())).recorded, "idempoten").toBe(0);
    expect(await countOf("select count(*)::int n from ai_escalations where conversation_id = $1 and kind = 'tidak_ada_respon'", [conv])).toBe(recorded);
    expect(posts(), "tanpa pesan").toBe(sendsBefore);
    expect(await convOf(conv)).toMatchObject({ ai_status: "aktif", ai_version: 0 });
  }, LONG);

  it("metrik laporan: follow_up TIDAK dihitung sebagai balasan AI maupun admin (percakapan yang hanya mendapat follow_up tetap 'belum dibalas'); kontras: balasan AI dan admin terhitung", async () => {
    await enableFlag("labels_pipelines");
    const w = await mkWorld();
    const T = recentLocalInstant(10, 0);
    await sched(w, { triggerAt: T }); // percakapan 1: balasan AI sah ⇒ ai = 1
    const s2 = await seedRepliedConversation(w, { triggerAt: T, schedule: false }); // percakapan 2: balasan AI gagal + hanya follow_up
    await ownerQuery("update messages set status = 'gagal' where id = $1", [s2.replyMessageId]);
    await insertOutbound(s2.conversationId, "follow_up", { at: addMin(T, 120) });
    const s3 = await seedRepliedConversation(w, { triggerAt: T, schedule: false }); // percakapan 3: balasan AI gagal + balasan admin ⇒ admin = 1
    await ownerQuery("update messages set status = 'gagal' where id = $1", [s3.replyMessageId]);
    await adminSaysDirect(s3.conversationId, { at: addMin(T, 10) });
    const ctx = await makeSuperCtx();
    const rep = await getReport(ctx, { from: jktDate(Date.now() - 2 * 24 * 60 * MIN), to: jktDate(Date.now() + 24 * 60 * MIN) });
    expect(rep.firstResponse.ai.count, "balasan AI").toBe(1);
    expect(rep.firstResponse.admin.count, "balasan admin").toBe(1);
    expect(rep.firstResponse.unanswered, "hanya follow_up ⇒ belum dibalas").toBe(1);
  }, LONG);

  it("label sumber pesan di UI: peta SOURCE di inbox-app.tsx dan integration-tool.tsx memuat follow_up (bukan undefined) berdampingan dengan sumber lama", () => {
    const block = (file: string) => {
      const src = readFileSync(path.join(root, file), "utf8");
      const m = /const SOURCE[^=]*=\s*\{([\s\S]*?)\};/.exec(src);
      expect(m, `${file}: peta SOURCE ditemukan`).not.toBeNull();
      return m?.[1] ?? "";
    };
    for (const file of ["src/components/inbox-app.tsx", "src/components/integration-tool.tsx"]) {
      const b = block(file);
      for (const key of ["pelanggan", "te_one", "whatsapp_business_app", "history"]) expect(b, `${file}: ${key}`).toContain(`${key}:`);
      expect(b, `${file}: follow_up`).toContain('follow_up: ["Follow-up otomatis"');
    }
  });
});
