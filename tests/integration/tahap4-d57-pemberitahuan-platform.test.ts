/**
 * @tahap-4 D-57 (Diputuskan 26 Des 2026; revisi D-51; ADR-0038 "Tambahan 26 Desember 2026"). Rujukan: audit ulang Gate 4 (26 Des 2026) §8 butir 4.
 * Pesan WhatsApp bertipe `system` (mis. pelanggan mengganti nomor) dan `request_welcome` DIABAIKAN AI: tanpa job, tanpa balasan, status AI tetap aktif, BUKAN lampiran.
 * Pesan tetap tercatat apa adanya; tidak membuka/memperpanjang jendela layanan, tidak menambah unread, tidak memancarkan event otomatisasi (outbox).
 *
 * Pipeline asli: webhook bertanda tangan → antrean event → ingest → outbox → subscriber → job → runner; DB asli; Meta = mock Graph lokal; model = provider TIRUAN.
 * Hasil = TERBUKTI SIMULASI. Semua payload sintetis (CONTOH); bentuk `system`/`request_welcome` di luar `type` TIDAK dibaca kode (ASUMSI dicatat di ADR-0038).
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { createAiReplyJob, runAutomationJob } from "@/modules/automation";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { normalizePayload } from "@/modules/whatsapp-adapter";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { world } from "../helpers/ai-world";
import { PHONE_ADM, convId, drain, inbound } from "../helpers/inbox";
import { CUSTOMER, JPG_BYTES, WABA, envelope, imageMsg, messagesChange, postWebhook, secAgo, sha256Hex } from "../helpers/whatsapp";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(() => { resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const TIM = "Tim Admisi (CONTOH)";
const bodyOf = (s: { json?: unknown }) => (s.json as { text?: { body: string } }).text?.body ?? "";
const sends = () => mock.sends().filter((s) => (s.json as { type?: string }).type !== "template");
const LAMPIRAN_INTRO = renderIntro("lampiran", TIM);

const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const jawab = (teks: string) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult | Promise<CompletionResult>) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
const jobsOf = (conv: string) => q("select id, status, status_reason, trigger_message_id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at, id", [conv]);
const aiState = async (conv: string) => (await q("select ai_status, ai_off_reason, ai_version, review_flag, last_customer_message_at from conversations where id=$1", [conv]))[0]!;
const escalationsOf = (conv: string) => q("select reason from ai_escalations where conversation_id=$1 order by created_at", [conv]);
const msgRow = async (providerId: string) => (await q("select id, type, raw_type, source, direction, is_history, unread_eligible, body from messages where provider_message_id=$1", [providerId]))[0];
const outboxFor = async (messageId: string) => (await q("select count(*)::int n from domain_outbox where payload->>'messageId' = $1", [messageId]))[0]!.n as number;

/** Kiriman mentah Meta (sintetis). Payload yang SAMA persis dapat dikirim ulang untuk uji duplikat. */
function rawBody(m: Record<string, unknown>) {
  return envelope([messagesChange({ phoneId: PHONE_ADM, messages: [{ from: CUSTOMER, timestamp: secAgo(5), ...m }], contacts: [{ wa_id: CUSTOMER, profile: { name: "Peserta Uji" } }] })], WABA);
}
async function post(body: unknown) {
  const r = await postWebhook(body);
  expect(r.status, `webhook ditolak: ${r.text}`).toBe(200);
  await drain();
}
async function rawInbound(m: Record<string, unknown>) {
  const id = (m.id as string | undefined) ?? `wamid.uji.${randomUUID().slice(0, 10)}`;
  await post(rawBody({ ...m, id }));
  const job = (await q("select j.id from automation_jobs j join messages m on m.id = j.trigger_message_id where m.provider_message_id=$1 and j.kind='ai_reply'", [id]))[0]?.id as string | undefined;
  return { id, job };
}
/** Menjalankan semua job `ai_reply` yang menunggu pada percakapan, berurutan, sampai habis (dipercepat). */
async function drainJobs(conv: string, provider: AiProvider, max = 20) {
  for (let i = 0; i < max; i++) {
    const due = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' and status='menunggu' order by created_at, id limit 1", [conv]))[0]?.id as string | undefined;
    if (!due) return;
    await fast(due);
    const r = await runAutomationJob(due, { provider });
    if (r.status === "tidak_diklaim") return;
  }
}

/** Pesan `system` CONTOH (pelanggan mengganti nomor). Kode hanya membaca `type`; objek `system` disertakan agar payload menyerupai bentuk umum, TIDAK dibaca. */
const systemMsg = (id: string, ts = secAgo(5)) => ({ id, timestamp: ts, type: "system", system: { body: "CONTOH: nomor pelanggan berubah", type: "user_changed_number" } });
/** `request_welcome` CONTOH: hanya `type` (bentuk lain tidak terdokumentasi di repo; ASUMSI ADR-0038). */
const welcomeMsg = (id: string, ts = secAgo(5)) => ({ id, timestamp: ts, type: "request_welcome" });

const NOTICES: Array<[string, (id: string, ts?: string) => Record<string, unknown>, string]> = [
  ["system (ganti nomor)", systemMsg, "system"],
  ["request_welcome", welcomeMsg, "request_welcome"],
];

describe("@tahap-4 D-57 — pemberitahuan platform Meta (`system`, `request_welcome`) diabaikan AI", () => {
  it("normalizer: keduanya tetap menjadi event `message` biasa (type `unsupported`, raw_type asli, isi null) — tidak dikarantina, tidak ada field baru yang dibaca", () => {
    for (const [, make, raw] of NOTICES) {
      const ev = normalizePayload(rawBody(make(`wamid.uji.n-${raw}`)));
      expect(ev).toHaveLength(1);
      expect(ev[0]).toMatchObject({ kind: "message", eventKey: `msg:wamid.uji.n-${raw}`, message: { type: "unsupported", rawType: raw, text: null, media: null, from: CUSTOMER } });
    }
  });

  for (const [label, make, raw] of NOTICES) {
    it(`${label} → 0 job, 0 balasan, model 0 kali, AI tetap aktif, tanpa eskalasi 'lampiran'; pesan tercatat; unread tidak bertambah; jendela layanan TIDAK dibuka; tanpa event outbox`, async () => {
      const x = await world();
      const n = await rawInbound(make(`wamid.uji.${raw}`));
      const conv = await convId(x.w.chA.id);
      expect(n.job).toBeUndefined();
      expect(await jobsOf(conv)).toHaveLength(0);
      const p = prov(() => jawab("TIDAK BOLEH dipanggil"));
      await drainJobs(conv, p.provider);
      expect(p.seen).toHaveLength(0);
      expect(sends()).toHaveLength(0);
      expect(await escalationsOf(conv)).toHaveLength(0);
      const st = await aiState(conv);
      expect(st).toMatchObject({ ai_status: "aktif", ai_off_reason: null, review_flag: null, last_customer_message_at: null });
      // pesan tercatat apa adanya, tetapi bukan pesan pelanggan yang menambah unread
      const m = await msgRow(`wamid.uji.${raw}`);
      expect(m).toMatchObject({ type: "unsupported", raw_type: raw, source: "pelanggan", direction: "masuk", is_history: false, unread_eligible: false, body: null });
      expect(await outboxFor(m!.id as string)).toBe(0);
      expect((await q("select count(*)::int n from ai_runs"))[0]!.n).toBe(0);
      // jalur langsung createAiReplyJob (mis. event outbox lama): alasan jelas, tanpa job, tanpa penanda tinjau
      expect(await createAiReplyJob(conv, m!.id as string)).toMatchObject({ jobId: null, reason: "pemberitahuan_platform" });
      expect(await jobsOf(conv)).toHaveLength(0);
      expect((await aiState(conv)).ai_version).toBe(st.ai_version);
      // ingest tidak menulis audit perubahan status AI apa pun untuk percakapan ini
      expect((await q("select count(*)::int n from audit_log where object_id=$1 and action like 'conversation.ai%'", [conv]))[0]!.n).toBe(0);
    });
  }

  it("pemberitahuan platform SESUDAH teks pelanggan tidak memperpanjang jendela layanan dan tidak menambah unread (cap waktu `last_customer_message_at` = waktu teks)", async () => {
    const x = await world();
    await inbound({ text: "Halo, mau tanya program KPK-CONTOH", ts: secAgo(600) });
    const conv = await convId(x.w.chA.id);
    const before = (await aiState(conv)).last_customer_message_at as Date;
    expect(before).toBeTruthy();
    await rawInbound(systemMsg("wamid.uji.sys-late", secAgo(5)));
    await rawInbound(welcomeMsg("wamid.uji.wel-late", secAgo(4)));
    expect(new Date((await aiState(conv)).last_customer_message_at as Date).getTime()).toBe(new Date(before).getTime());
    expect((await q("select count(*)::int n from messages where conversation_id=$1 and unread_eligible", [conv]))[0]!.n).toBe(1); // hanya teks
  });

  it("rentetan: teks LALU `system` → teks dijawab normal SATU kali (job teks tidak digantikan), `system` tidak memicu apa pun", async () => {
    const x = await world();
    await inbound({ text: "Apakah pelatihan KPK-CONTOH online?" });
    const conv = await convId(x.w.chA.id);
    const s = await rawInbound(systemMsg("wamid.uji.sys-burst"));
    expect(s.job).toBeUndefined();
    const p = prov(() => jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom."));
    await drainJobs(conv, p.provider);
    expect(p.seen).toHaveLength(1);
    expect(p.seen[0]!.messages.filter((m) => m.role === "user").map((m) => m.content)).toEqual(["Apakah pelatihan KPK-CONTOH online?"]); // `system` tidak masuk konteks model
    expect((await jobsOf(conv)).map((j) => `${j.status}:${j.status_reason ?? ""}`)).toEqual(["selesai:"]);
    expect(sends().map(bodyOf)).toEqual(["Pelatihan KPK-CONTOH berlangsung online melalui Zoom."]);
    expect(await escalationsOf(conv)).toHaveLength(0);
    expect(await aiState(conv)).toMatchObject({ ai_status: "aktif", review_flag: null });
  });

  it("`system` dan `request_welcome` yang masuk SELAMA model menjawab teks TIDAK menggantikan jawaban (tidak ada job untuknya; jawaban terkirim, satu kali)", async () => {
    const x = await world();
    await inbound({ text: "Apakah pelatihan KPK-CONTOH online?" });
    const conv = await convId(x.w.chA.id);
    const p = prov(async (_req, n) => {
      if (n === 1) { await rawInbound(systemMsg("wamid.uji.sys-during")); await rawInbound(welcomeMsg("wamid.uji.wel-during")); }
      return jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom.");
    });
    await drainJobs(conv, p.provider);
    expect(p.seen).toHaveLength(1);
    expect((await jobsOf(conv)).map((j) => j.status)).toEqual(["selesai"]);
    expect(sends()).toHaveLength(1);
    expect(await escalationsOf(conv)).toHaveLength(0);
  });

  it("webhook duplikat (`system` dan `request_welcome`, payload identik dikirim ulang) tidak menggandakan pesan, job, event outbox, atau kiriman", async () => {
    const x = await world();
    const bodies = [rawBody(systemMsg("wamid.uji.sys-dup")), rawBody(welcomeMsg("wamid.uji.wel-dup"))];
    for (let i = 0; i < 3; i++) for (const b of bodies) await post(b);
    const conv = await convId(x.w.chA.id);
    expect((await q("select raw_type, count(*)::int n from messages where conversation_id=$1 group by raw_type order by raw_type", [conv]))).toEqual([{ raw_type: "request_welcome", n: 1 }, { raw_type: "system", n: 1 }]);
    expect(await jobsOf(conv)).toHaveLength(0);
    expect((await q("select count(*)::int n from domain_outbox"))[0]!.n).toBe(0);
    expect(sends()).toHaveLength(0);
    expect(await aiState(conv)).toMatchObject({ ai_status: "aktif", review_flag: null, last_customer_message_at: null });
  });

  it("eskalasi sesudah `system`: kolom 'Pertanyaan terakhir' tetap teks pelanggan, bukan pemberitahuan platform (isi null)", async () => {
    const x = await world();
    await inbound({ text: "Saya mau bicara dengan manusia" });
    const conv = await convId(x.w.chA.id);
    await rawInbound(systemMsg("wamid.uji.sys-esc"));
    const p = prov(() => ok(JSON.stringify({ keputusan: "eskalasi", alasan: "minta_manusia", ringkasan: "ringkasan uji" })));
    await drainJobs(conv, p.provider);
    const [e] = await q("select reason, summary from ai_escalations where conversation_id=$1", [conv]);
    expect(e!.reason).toBe("minta_manusia");
    expect((e!.summary as { fields: { pertanyaanTerakhir: string } }).fields.pertanyaanTerakhir).toBe("Saya mau bicara dengan manusia");
  });
});

describe("@tahap-4 D-57 — regresi D-51 tidak berubah (butir lain D-51 tetap)", () => {
  it("stiker dan reaksi tetap diabaikan (0 job, 0 kiriman, AI aktif; unread mengikuti aturan Tahap 3 — tidak diubah D-57)", async () => {
    const x = await world();
    const s = await rawInbound({ id: "wamid.uji.d57-stk", type: "sticker", sticker: { id: "stk.1", mime_type: "image/webp", animated: false } });
    const r = await rawInbound({ id: "wamid.uji.d57-rx", type: "reaction", reaction: { message_id: "wamid.uji.d57-stk", emoji: "👍" } });
    const conv = await convId(x.w.chA.id);
    expect(s.job).toBeUndefined();
    expect(r.job).toBeUndefined();
    expect(sends()).toHaveLength(0);
    expect(await aiState(conv)).toMatchObject({ ai_status: "aktif" });
    expect(await msgRow("wamid.uji.d57-stk")).toMatchObject({ raw_type: "sticker", unread_eligible: true });
    expect(await msgRow("wamid.uji.d57-rx")).toMatchObject({ raw_type: "reaction", unread_eligible: true });
  });

  const LAMPIRAN: Array<[string, () => Record<string, unknown>]> = [
    ["foto", () => imageMsg("wamid.uji.d57-foto", CUSTOMER, "media.d57.1", "image/jpeg", sha256Hex(JPG_BYTES), undefined, secAgo(5))],
    ["pesan suara", () => ({ id: "wamid.uji.d57-aud", type: "audio", audio: { id: "aud.d57", mime_type: "audio/ogg; codecs=opus", voice: true } })],
    ["jenis belum didukung (unsupported)", () => ({ id: "wamid.uji.d57-uns", type: "unsupported", errors: [{ code: 131051, title: "Message type unknown" }] })],
  ];
  for (const [label, make] of LAMPIRAN) {
    it(`${label} tetap eskalasi 'lampiran' oleh KODE, model 0 kali — juga bila didahului \`system\``, async () => {
      const x = await world();
      await rawInbound(systemMsg(`wamid.uji.d57-pre-${label.length}`));
      const { job } = await rawInbound(make());
      expect(job, "job pemicu dibuat").toBeTruthy();
      const conv = await convId(x.w.chA.id);
      const p = prov(() => jawab("TIDAK BOLEH dipanggil"));
      await drainJobs(conv, p.provider);
      expect(p.seen).toHaveLength(0);
      expect(await escalationsOf(conv)).toEqual([{ reason: "lampiran" }]);
      expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
      expect(sends().map(bodyOf)).toEqual([LAMPIRAN_INTRO]);
      const [h] = await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [job]);
      expect((h!.metadata as { lampiran: string[] }).lampiran).not.toContain("jenis lain:system"); // `system` tidak ikut dihitung sebagai lampiran
      expect((h!.metadata as { lampiran: string[] }).lampiran).toHaveLength(1);
    });
  }
});
