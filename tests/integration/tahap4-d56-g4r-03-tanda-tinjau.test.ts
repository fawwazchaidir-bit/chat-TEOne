/**
 * @tahap-4 D-56 (keputusan pemilik 26 Des 2026) — temuan G4R-03 audit ulang Gate 4 (`docs/gates/audit-gate-4-ulang-2026-12-26.md` §6). ADR-0041 bagian "Tambahan 26 Desember 2026".
 * Reproduksi auditor dijadikan tes regresi lewat pipeline NYATA (webhook → antrean inbound → `recordStatusEvent`/`applyStatusesToMessage`; subscriber → job → `runAutomationJob`) dengan
 * PostgreSQL nyata, model = provider TIRUAN, Meta = mock Graph lokal. Hasil = TERBUKTI SIMULASI.
 *  (a) Meta MENERIMA kiriman (ada ID pesan), lalu webhook status `failed` datang ⇒ tanda "perlu ditinjau" terisi, AI tetap Aktif, 0 kirim ulang, juga sesudah penyapu + rekonsiliasi
 *      dan sesudah webhook `failed` dikirim dua kali. Pengantar eskalasi otomatis juga ditandai; balasan manual admin dan pesan AI tanpa asal tercatat TIDAK.
 *  (b) Job jawaban AI dibatalkan karena konfigurasi AI berubah saat pesan menunggu (`versi_agent_berubah`, `fitur_mati`, `agent_nonaktif`, `agent_diganti`) ⇒ tanda terisi, 0 balasan.
 *      Pembatalan yang sah (admin sudah membalas, echo dari HP, history) ⇒ TANPA tanda.
 * Kontrak inti #4/#5/#7 tidak berubah: status AI tidak berubah, tidak ada pengiriman ulang, tidak ada job baru.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob, runDueAutomationJobs } from "@/modules/automation";
import { listDueAiReplyJobs } from "@/modules/automation/ai-reply";
import { CONFIG_CHANGE_CANCEL_REASONS, INTENTIONAL_UNFLAGGED_CANCEL_REASONS, reviewReasonForOutcome } from "@/modules/automation/job-review";
import { reconcileUncertain, resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { AGENT_CONFIG, world, type World } from "../helpers/ai-world";
import { PHONE_ADM, convId, drain, enableFlag, inbound, reply } from "../helpers/inbox";
import { BUSINESS_DISPLAY, CUSTOMER, WABA, echoChange, envelope, historyChange, messagesChange, postWebhook, secAgo, statusObj } from "../helpers/whatsapp";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(async () => {
  resetEnvCacheForTests();
  await ownerQuery("drop trigger if exists zz_d56_conv_trg on conversations"); await ownerQuery("drop function if exists zz_d56_conv_fn()");
});

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const TIM = "Tim Admisi (CONTOH)";
const bodyOf = (s: { json?: unknown }) => (s.json as { text?: { body: string } }).text?.body ?? "";
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const jawab = (teks = "Pelatihan KPK-CONTOH berlangsung online melalui Zoom.") => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
const eskalasi = (alasan: string) => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan: "ringkasan uji sintetis" }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult | Promise<CompletionResult>) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
async function ask(_x: World, text = "Apakah pelatihan KPK-CONTOH online?") {
  await inbound({ text });
  const conv = await convId(_x.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]!.id as string;
  return { conv, job };
}
const conv = async (id: string) => (await q("select ai_status, ai_off_reason, ai_version, review_flag from conversations where id=$1", [id]))[0]!;
const jobOf = async (id: string) => (await q("select status, status_reason from automation_jobs where id=$1", [id]))[0]!;
const msgOfJob = async (id: string) => (await q("select id, status, error_category, provider_message_id from messages where id = (select outbound_message_id from automation_jobs where id=$1)", [id]))[0]!;
const jobCount = async (c: string) => (await q("select count(*)::int n from automation_jobs where conversation_id=$1 and kind='ai_reply'", [c]))[0]!.n as number;
const webhookAudit = async (c: string) => (await q("select metadata from audit_log where action='ai_reply.review_flagged' and object_id=$1 and metadata->>'jalur' = 'webhook_status' order by occurred_at, id", [c])).map((r) => r.metadata as Record<string, unknown>);
const flagAudit = async (c: string) => (await q("select metadata from audit_log where action='ai_reply.review_flagged' and object_id=$1 order by occurred_at, id", [c])).map((r) => r.metadata as Record<string, unknown>);
/** Webhook status dari Meta (envelope sah, ditandatangani) lalu antrean inbound diproses — jalur produksi, bukan pemanggilan fungsi langsung. */
async function statusWebhook(wamid: string, status: "failed" | "sent" | "delivered") {
  const extra = status === "failed" ? { errors: [{ code: 131026, title: "Message undeliverable" }] } : {};
  const r = await postWebhook(envelope([messagesChange({ phoneId: PHONE_ADM, statuses: [statusObj(wamid, status, CUSTOMER, extra)] })], WABA));
  expect(r.status, `webhook ditolak: ${r.text}`).toBe(200);
  await drain();
}
async function sweepAndReconcile() {
  await runDueAutomationJobs();
  await reconcileUncertain(new Date(Date.now() + 3600_000));
  await runDueAutomationJobs();
}
/** Jawaban AI terkirim dan DITERIMA Meta (job selesai, pesan diterima_api, ada ID pesan). */
async function answered(x: World) {
  const { conv: c, job } = await ask(x);
  await fast(job);
  expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider })).toMatchObject({ status: "selesai" });
  const m = await msgOfJob(job);
  expect(m).toMatchObject({ status: "diterima_api" });
  expect(m.provider_message_id).toBeTruthy();
  return { c, job, wamid: m.provider_message_id as string, before: await conv(c) };
}

describe("@tahap-4 D-56 G4R-03 (a): Meta menerima kiriman, lalu webhook status `failed` datang ⇒ ditandai, tanpa kirim ulang", () => {
  it("KONTROL: jawaban AI diterima Meta lalu `sent`/`delivered` ⇒ tanpa tanda", async () => {
    const x = await world();
    const { c, wamid } = await answered(x);
    await statusWebhook(wamid, "sent");
    await statusWebhook(wamid, "delivered");
    expect(await conv(c)).toMatchObject({ review_flag: null, ai_status: "aktif" });
    expect(await webhookAudit(c)).toEqual([]);
  });

  it("reproduksi auditor: jawaban AI diterima Meta, lalu `failed` ⇒ pesan gagal, review_flag = kirim_gagal_sesudah_diterima, AI tetap Aktif (versi sama), job tetap `selesai`, 0 kirim ulang; tetap begitu sesudah penyapu + rekonsiliasi dan sesudah `failed` dikirim DUA kali", async () => {
    const x = await world();
    const { c, job, wamid, before } = await answered(x);
    expect(mock.sendCount).toBe(1);
    await statusWebhook(wamid, "failed");
    expect(await msgOfJob(job)).toMatchObject({ status: "gagal", error_category: "ditolak_penyedia" });
    expect(await conv(c)).toMatchObject({ review_flag: "kirim_gagal_sesudah_diterima", ai_status: "aktif", ai_version: before.ai_version, ai_off_reason: before.ai_off_reason });
    expect(await jobOf(job)).toMatchObject({ status: "selesai" }); // status job tidak ditulis ulang (ADR-0041 Tambahan §T2)
    // penyapu pekerja + rekonsiliasi: tidak menambah panggilan Meta, tidak membuat job, tanda tetap
    await sweepAndReconcile();
    expect(mock.sendCount).toBe(1);
    expect(mock.sends()).toHaveLength(1);
    expect(await jobCount(c)).toBe(1);
    expect(await listDueAiReplyJobs(c)).toEqual([]);
    expect(await conv(c)).toMatchObject({ review_flag: "kirim_gagal_sesudah_diterima", ai_status: "aktif", ai_version: before.ai_version });
    // webhook `failed` DUPLIKAT: idempoten (satu audit penandaan, tanpa kirim ulang)
    await statusWebhook(wamid, "failed");
    await sweepAndReconcile();
    expect(mock.sendCount).toBe(1);
    expect(await conv(c)).toMatchObject({ review_flag: "kirim_gagal_sesudah_diterima", ai_status: "aktif", ai_version: before.ai_version });
    const audits = await webhookAudit(c);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ reason: "kirim_gagal_sesudah_diterima", kind: "jawaban_ai", jobId: job, jalur: "webhook_status", flagged: true, error: false });
    expect(JSON.stringify(audits)).not.toMatch(/Zoom|KPK-CONTOH online/); // tanpa isi chat
  });

  it("idempoten: sesudah admin menandai selesai, webhook `failed` duplikat TIDAK memunculkan tanda lagi", async () => {
    const x = await world();
    const { c, wamid } = await answered(x);
    await statusWebhook(wamid, "failed");
    expect((await conv(c)).review_flag).toBe("kirim_gagal_sesudah_diterima");
    await ownerQuery("update conversations set review_flag = null where id=$1", [c]); // setara tombol "Tandai sudah ditinjau"
    await statusWebhook(wamid, "failed");
    expect((await conv(c)).review_flag).toBeNull();
    expect(await webhookAudit(c)).toHaveLength(1);
    expect(mock.sendCount).toBe(1);
  });

  it("`failed` yang datang SESUDAH bukti diterima (`delivered`) tidak mengubah status (bukti penerimaan menang) ⇒ tanpa tanda", async () => {
    const x = await world();
    const { c, job, wamid } = await answered(x);
    await statusWebhook(wamid, "delivered");
    await statusWebhook(wamid, "failed");
    expect((await msgOfJob(job)).status).toBe("diterima");
    expect((await conv(c)).review_flag).toBeNull();
  });

  it("tanda lain yang sudah ada TIDAK ditimpa (alasan pertama dipertahankan); audit mencatat no-op", async () => {
    const x = await world();
    const { c, wamid } = await answered(x);
    await ownerQuery("update conversations set review_flag='pesan_terlambat' where id=$1", [c]);
    await statusWebhook(wamid, "failed");
    expect((await conv(c)).review_flag).toBe("pesan_terlambat");
    expect(await webhookAudit(c)).toEqual([expect.objectContaining({ reason: "kirim_gagal_sesudah_diterima", flagged: false, error: false })]);
  });

  it("KEGAGALAN menulis tanda tidak membatalkan pencatatan status dari Meta (savepoint): pesan tetap gagal, event tidak macet di antrean, audit error: true, 0 kirim ulang", async () => {
    const x = await world();
    const { c, job, wamid } = await answered(x);
    await ownerQuery(`create function zz_d56_conv_fn() returns trigger language plpgsql as $$ begin if new.review_flag is distinct from old.review_flag then raise exception 'uji: tanda ditolak'; end if; return new; end $$`);
    await ownerQuery("create trigger zz_d56_conv_trg before update on conversations for each row execute function zz_d56_conv_fn()");
    await statusWebhook(wamid, "failed"); // drain() memastikan tidak ada event tersisa/gagal di antrean
    expect(await msgOfJob(job)).toMatchObject({ status: "gagal" });
    expect((await conv(c)).review_flag).toBeNull();
    expect(await webhookAudit(c)).toEqual([expect.objectContaining({ reason: "kirim_gagal_sesudah_diterima", flagged: false, error: true })]);
    expect(mock.sendCount).toBe(1);
  });

  it("pengantar eskalasi otomatis diterima Meta, lalu `failed` ⇒ review_flag = pengantar_gagal_sesudah_diterima; AI tetap Off 'eskalasi' (versi sama); 0 kirim ulang; membalas dari inbox TIDAK menghapus tanda (AI sudah Off)", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x, "Saya ingin menanyakan sesuatu yang rumit.");
    await fast(job);
    expect(await runAutomationJob(job, { provider: prov(() => eskalasi("minta_manusia")).provider })).toMatchObject({ status: "ditahan" });
    const [esc] = await q("select id, intro_status, intro_message_id from ai_escalations where conversation_id=$1", [c]);
    expect(esc).toMatchObject({ intro_status: "terkirim" });
    expect(mock.sends().map(bodyOf)).toEqual([renderIntro("minta_manusia", TIM)]);
    const before = await conv(c);
    expect(before).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi", review_flag: null });
    const [im] = await q("select provider_message_id from messages where id=$1", [esc!.intro_message_id]);
    await statusWebhook(im!.provider_message_id as string, "failed");
    expect(await conv(c)).toMatchObject({ review_flag: "pengantar_gagal_sesudah_diterima", ai_status: "off", ai_off_reason: "eskalasi", ai_version: before.ai_version });
    await statusWebhook(im!.provider_message_id as string, "failed");
    await sweepAndReconcile();
    expect(mock.sendCount).toBe(1);
    expect(await webhookAudit(c)).toEqual([expect.objectContaining({ reason: "pengantar_gagal_sesudah_diterima", kind: "pengantar_eskalasi", escalationId: esc!.id, flagged: true, error: false })]);
    // admin membalas: AI sudah Off ⇒ setAiState no-op ⇒ tanda tetap sampai ditandai selesai (sesuai teks UI)
    const admin = await x.w.login(x.w.adminA);
    expect((await reply(admin, c, { text: "Halo, kami dari tim admisi." })).status).toBe(200);
    expect((await conv(c)).review_flag).toBe("pengantar_gagal_sesudah_diterima");
  });

  it("pengantar eskalasi gagal SESUDAH admin mengambil alih (AI Off alasan lain) ⇒ tidak ditandai (manusia sudah memegang)", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x, "Saya ingin menanyakan sesuatu yang rumit.");
    await fast(job);
    await runAutomationJob(job, { provider: prov(() => eskalasi("minta_manusia")).provider });
    const [esc] = await q("select intro_message_id from ai_escalations where conversation_id=$1", [c]);
    await ownerQuery("update conversations set ai_off_reason='admin_mengambil_alih', ai_version = ai_version + 1 where id=$1", [c]);
    const [im] = await q("select provider_message_id from messages where id=$1", [esc!.intro_message_id]);
    await statusWebhook(im!.provider_message_id as string, "failed");
    expect((await conv(c)).review_flag).toBeNull();
    expect(await webhookAudit(c)).toEqual([expect.objectContaining({ reason: "pengantar_gagal_sesudah_diterima", flagged: false, error: false })]);
  });

  it("NEGATIF: balasan manual admin (TE One) yang gagal lewat webhook TIDAK diberi tanda AI dan tidak diaudit sebagai penandaan", async () => {
    const x = await world();
    const { conv: c } = await ask(x);
    const admin = await x.w.login(x.w.adminA);
    expect((await reply(admin, c, { text: "Balasan admin uji." })).status).toBe(200);
    const [m] = await q("select provider_message_id from messages where conversation_id=$1 and source='te_one'", [c]);
    await ownerQuery("update conversations set ai_status='aktif', ai_off_reason=null where id=$1", [c]); // walau AI Aktif lagi: balasan manual tidak ditandai
    await statusWebhook(m!.provider_message_id as string, "failed");
    expect((await q("select status from messages where provider_message_id=$1", [m!.provider_message_id]))[0]!.status).toBe("gagal");
    expect((await conv(c)).review_flag).toBeNull();
    expect(await flagAudit(c)).toEqual([]);
  });

  it("NEGATIF: pesan AI tanpa asal tercatat (bukan job ai_reply, bukan pengantar) yang gagal lewat webhook ⇒ tidak ditandai", async () => {
    const x = await world();
    const { conv: c } = await ask(x);
    const wamid = `wamid.uji.${randomUUID().slice(0, 8)}`;
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status, provider_message_id) select $1, channel_id, 'keluar', 'ai', 'text', 'pesan AI tanpa asal (uji)', 'diterima_api', $2 from conversations where id=$1", [c, wamid]);
    await statusWebhook(wamid, "failed");
    expect((await q("select status from messages where provider_message_id=$1", [wamid]))[0]!.status).toBe("gagal");
    expect((await conv(c)).review_flag).toBeNull();
    expect(await flagAudit(c)).toEqual([]);
  });
});

describe("@tahap-4 D-56 G4R-03 (b): job jawaban AI gugur karena konfigurasi AI berubah saat pesan menunggu ⇒ ditandai, 0 balasan", () => {
  async function publishNewVersion(x: World) {
    await ownerQuery("update ai_agent_versions set status='diganti' where id=$1", [x.agent.versionId]);
    const v2 = (await q("insert into ai_agent_versions(agent_id, version_no, config) values($1,2,$2) returning id", [x.agent.id, JSON.stringify(AGENT_CONFIG(x.team))]))[0]!.id as string;
    await ownerQuery("update ai_agent_versions set status='terbit', published_by=$2, published_at=now() where id=$1", [v2, randomUUID()]);
  }
  async function expectFlaggedCancel(x: World, c: string, job: string, reason: string, modelCalls: number, p: { seen: unknown[] }, r: unknown, before: Record<string, unknown>) {
    expect(r, reason).toMatchObject({ status: "dibatalkan", reason });
    expect(await conv(c), reason).toMatchObject({ review_flag: "tidak_terjawab_konfigurasi_berubah", ai_status: "aktif", ai_version: before.ai_version });
    expect(mock.sends(), reason).toHaveLength(0);
    expect(p.seen, reason).toHaveLength(modelCalls);
    expect((await q("select count(*)::int n from messages where conversation_id=$1 and direction='keluar'", [c]))[0]!.n, reason).toBe(0);
    expect(await flagAudit(c), reason).toEqual([expect.objectContaining({ reason: "tidak_terjawab_konfigurasi_berubah", detail: reason, jobId: job, jalur: "pekerja", flagged: true, error: false })]);
    // tanpa proses ulang: job yang sama tidak diklaim lagi, penyapu tidak menjalankan apa pun, tidak ada job baru
    expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider })).toMatchObject({ status: "tidak_diklaim" });
    expect((await runDueAutomationJobs()).ran).toBe(0);
    expect(await jobCount(c)).toBe(1);
    expect(mock.sendCount).toBe(0);
    expect(await jobOf(job)).toMatchObject({ status: "dibatalkan", status_reason: reason });
  }

  it("reproduksi auditor: versi agent baru DITERBITKAN saat pesan menunggu ⇒ dibatalkan versi_agent_berubah, tidak_terjawab_konfigurasi_berubah, 0 balasan, model tidak dipanggil", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    const before = await conv(c);
    await publishNewVersion(x);
    const p = prov(() => jawab());
    await fast(job);
    await expectFlaggedCancel(x, c, job, "versi_agent_berubah", 0, p, await runAutomationJob(job, { provider: p.provider }), before);
  });

  it("reproduksi auditor: flag `ai_answers` DIMATIKAN saat pesan menunggu ⇒ dibatalkan fitur_mati, ditandai, 0 balasan", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    const before = await conv(c);
    await enableFlag("ai_answers", false);
    const p = prov(() => jawab());
    await fast(job);
    await expectFlaggedCancel(x, c, job, "fitur_mati", 0, p, await runAutomationJob(job, { provider: p.provider }), before);
  });

  it("setara: versi terbit agent DICABUT (agent tanpa versi terbit) / penempatan agent DIGANTI saat pesan menunggu ⇒ agent_nonaktif / agent_diganti, ditandai, 0 balasan", async () => {
    for (const [reason, change] of [
      // Penjaga DB menolak menonaktifkan agent yang masih ditempatkan; `agent_nonaktif` juga berarti agent tanpa versi terbit (versi terbit dicabut tanpa pengganti).
      ["agent_nonaktif", (x: World) => ownerQuery("update ai_agent_versions set status='diganti' where id=$1", [x.agent.versionId])],
      ["agent_diganti", (x: World) => ownerQuery("update ai_channel_agents set ended_at = now() where id=$1", [x.placementId])],
    ] as const) {
      await resetDb(); mock.reset();
      const x = await world();
      const { conv: c, job } = await ask(x);
      const before = await conv(c);
      await change(x);
      const p = prov(() => jawab());
      await fast(job);
      await expectFlaggedCancel(x, c, job, reason, 0, p, await runAutomationJob(job, { provider: p.provider }), before);
    }
  });

  it("versi agent baru diterbitkan SELAMA model berjalan (titik komit) ⇒ jawaban versi lama tidak dicatat/dikirim, ditandai; model dipanggil sekali", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    const before = await conv(c);
    const p = prov(async () => { await publishNewVersion(x); return jawab("Jawaban versi lama."); });
    await fast(job);
    await expectFlaggedCancel(x, c, job, "versi_agent_berubah", 1, p, await runAutomationJob(job, { provider: p.provider }), before);
  });

  it("NEGATIF: admin SUDAH membalas (pesan TE One sesudah pesan pemicu, status AI belum berubah) ⇒ dibatalkan admin_sudah_membalas, TANPA tanda", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status) select $1, channel_id, 'keluar','te_one','text','balasan admin (uji)','terkirim' from conversations where id=$1", [c]);
    await fast(job);
    expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider })).toMatchObject({ status: "dibatalkan", reason: "admin_sudah_membalas" });
    expect((await conv(c)).review_flag).toBeNull();
    expect(await flagAudit(c)).toEqual([]);
    expect(mock.sends()).toHaveLength(0);
  });

  it("NEGATIF: admin membalas dari inbox saat pesan menunggu (AI Off admin_membalas) ⇒ job dibatalkan, TANPA tanda", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    const admin = await x.w.login(x.w.adminA);
    expect((await reply(admin, c, { text: "Balasan admin uji." })).status).toBe(200);
    await fast(job);
    await runAutomationJob(job, { provider: prov(() => jawab()).provider });
    expect((await jobOf(job)).status).toBe("dibatalkan");
    expect(INTENTIONAL_UNFLAGGED_CANCEL_REASONS as readonly string[]).toContain((await jobOf(job)).status_reason);
    expect(await conv(c)).toMatchObject({ ai_status: "off", review_flag: null });
    expect(await flagAudit(c)).toEqual([]);
  });

  it("NEGATIF: echo balasan dari HP (WhatsApp Business App) saat pesan menunggu ⇒ AI Off balasan_dari_hp, job dibatalkan, TANPA tanda, 0 jawaban AI", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    const r = await postWebhook(envelope([echoChange([{ from: BUSINESS_DISPLAY, to: CUSTOMER, id: `wamid.uji.echo.${randomUUID().slice(0, 8)}`, timestamp: secAgo(1), type: "text", text: { body: "dari HP" } }], PHONE_ADM)], WABA));
    expect(r.status).toBe(200);
    await drain();
    await fast(job);
    await runAutomationJob(job, { provider: prov(() => jawab()).provider });
    expect((await jobOf(job)).status).toBe("dibatalkan");
    expect(INTENTIONAL_UNFLAGGED_CANCEL_REASONS as readonly string[]).toContain((await jobOf(job)).status_reason);
    expect(await conv(c)).toMatchObject({ ai_status: "off", ai_off_reason: "balasan_dari_hp", review_flag: null });
    expect(await flagAudit(c)).toEqual([]);
    expect(mock.sends()).toHaveLength(0);
  });

  it("NEGATIF: pesan history tidak membuat job dan tidak ditandai; pesan pemicu yang menjadi history saat menunggu ⇒ tidak_layak:history, TANPA tanda", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    const r = await postWebhook(envelope([historyChange([{ id: CUSTOMER, messages: [{ from: CUSTOMER, id: `wamid.uji.hist.${randomUUID().slice(0, 8)}`, timestamp: secAgo(3600), type: "text", text: { body: "riwayat lama" }, history_context: { status: "READ" } }] }], undefined, PHONE_ADM)], WABA));
    expect(r.status).toBe(200);
    await drain();
    expect(await jobCount(c)).toBe(1);
    await ownerQuery("update messages set source='history', is_history=true where conversation_id=$1 and direction='masuk'", [c]);
    await fast(job);
    expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider })).toMatchObject({ status: "dibatalkan", reason: "tidak_layak:history" });
    expect((await conv(c)).review_flag).toBeNull();
    expect(await flagAudit(c)).toEqual([]);
  });

  it("daftar alasan eksplisit: alasan konfigurasi → tidak_terjawab_konfigurasi_berubah; alasan sengaja-tanpa-tanda → null; kedua daftar tidak beririsan", () => {
    expect([...CONFIG_CHANGE_CANCEL_REASONS].sort()).toEqual(["agent_diganti", "agent_nonaktif", "fitur_mati", "versi_agent_berubah"]);
    for (const r of CONFIG_CHANGE_CANCEL_REASONS) expect(reviewReasonForOutcome("dibatalkan", r), r).toBe("tidak_terjawab_konfigurasi_berubah");
    for (const r of INTENTIONAL_UNFLAGGED_CANCEL_REASONS) expect(reviewReasonForOutcome("dibatalkan", r), r).toBeNull();
    for (const r of CONFIG_CHANGE_CANCEL_REASONS) expect(INTENTIONAL_UNFLAGGED_CANCEL_REASONS as readonly string[]).not.toContain(r);
    // alasan konfigurasi hanya untuk status `dibatalkan`; job `selesai` dengan kategori yang kebetulan sama tidak ditandai
    expect(reviewReasonForOutcome("selesai", "fitur_mati")).toBeNull();
  });
});

describe("@tahap-4 D-56 regresi G4I-07: Meta 400/429/500/timeout dan kill switch di titik komit TIDAK berubah", () => {
  it("Meta 400 → gagal/kirim_gagal; 429 → gagal/kirim_gagal; 500 dan timeout → belum_pasti/kirim_belum_pasti; selalu tepat satu panggilan, AI Aktif, sesudah penyapu + rekonsiliasi tetap", async () => {
    for (const [mode, status, flag] of [["http400", "gagal", "kirim_gagal"], ["http429", "gagal", "kirim_gagal"], ["http500", "belum_pasti", "kirim_belum_pasti"], ["timeout", "belum_pasti", "kirim_belum_pasti"]] as const) {
      await resetDb(); mock.reset();
      const x = await world();
      const { conv: c, job } = await ask(x);
      mock.sendMode = () => mode;
      await fast(job);
      expect(await runAutomationJob(job, { provider: prov(() => jawab()).provider }), mode).toMatchObject({ status });
      expect(await conv(c), mode).toMatchObject({ review_flag: flag, ai_status: "aktif" });
      await sweepAndReconcile();
      expect(mock.sendCount, mode).toBe(1);
      expect(await jobOf(job), mode).toMatchObject({ status });
      expect(await webhookAudit(c), mode).toEqual([]); // jalur webhook D-56 tidak ikut campur pada kegagalan langsung
    }
  });

  it("kill switch menyala SELAMA model berjalan (titik komit) → dibatalkan kill_switch:global, tidak_terjawab_kill_switch, 0 pengiriman", async () => {
    const x = await world();
    const { conv: c, job } = await ask(x);
    const p = prov(async () => { await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values('global','',true,'uji',now())"); return jawab(); });
    await fast(job);
    expect(await runAutomationJob(job, { provider: p.provider })).toMatchObject({ status: "dibatalkan", reason: "kill_switch:global" });
    expect(await conv(c)).toMatchObject({ review_flag: "tidak_terjawab_kill_switch", ai_status: "aktif" });
    expect(mock.sends()).toHaveLength(0);
  });
});
