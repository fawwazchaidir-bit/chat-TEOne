/**
 * @tahap-4 label status AI (ADR-0043): status AI di inbox dan asal pesan AI mengikuti BUKTI dari server, bukan teks tetap.
 * Bukti = data yang SUDAH tersimpan (tanpa kolom/migrasi baru): flag `ai_answers`, penempatan agent aktif di channel, kesiapan agent, konfigurasi provider,
 * `automation_jobs.kind`/`outbound_message_id`/`payload.runId`, `ai_runs.provider`, `ai_escalations.intro_message_id`.
 * Hasil = TERBUKTI SIMULASI (provider tiruan disuntikkan, mock Graph, PostgreSQL nyata). TIDAK ada panggilan ke OpenRouter maupun Meta sungguhan.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, type AiProvider, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { getAiHeaderStatus } from "@/modules/inbox";
import { AI_LABEL_BELUM_TERHUBUNG, AI_NOTE_BELUM_TERSEDIA } from "@/modules/inbox/ai-status";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { world, type World } from "../helpers/ai-world";
import { convId, enableFlag, inbound, inboxWorld } from "../helpers/inbox";
import { secAgo } from "../helpers/whatsapp";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(() => { for (const k of ["AI_PROVIDER", "OPENROUTER_API_KEY", "OPENROUTER_BASE_URL", "APP_ENV"]) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; } process.env.AI_REPLY_DELAY_MS = "300000"; resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const setEnv = (e: Record<string, string>) => { Object.assign(process.env, e); resetEnvCacheForTests(); };
const KEY = ["kunci", "uji", "tiruan", "g4i12", "5566778899"].join("-"); // bukan kunci sungguhan
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
const jawab = (teks: string) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
const eskalasi = (alasan: string) => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan: "ringkasan uji" }));
const prov = (res: CompletionResult): AiProvider => createMockProvider(() => res);
/**
 * Keadaan yang NORMALNYA dicegah trigger DB (agent nonaktif/versi tidak terbit/channel diarsipkan saat masih ditempatkan) dibuat dengan mematikan trigger pengguna pada SATU tabel
 * selama satu pernyataan (pemilik tabel; dikembalikan segera). Dipakai untuk memastikan kueri bukti tetap jujur bila data tidak konsisten (pertahanan berlapis, bukan jalur normal).
 */
const forced = (table: string, stmt: string, p: unknown[] = []) => ownerQuery(`alter table ${table} disable trigger user; ${stmt}; alter table ${table} enable trigger user;`, p.length ? p : undefined as never);
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);

/** Pesan pelanggan → job `ai_reply` (jeda besar), dipercepat lalu dijalankan dengan provider tiruan yang disuntikkan. */
async function ask(x: World, text: string, res: CompletionResult, o: { ts?: string } = {}) {
  await inbound({ text, ts: o.ts });
  const conv = await convId(x.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]!.id as string;
  await fast(job);
  const r = await runAutomationJob(job, { provider: prov(res) });
  return { conv, job, r };
}
type Api = { get: (p: string) => Promise<{ status: number; body: any }> }; // eslint-disable-line @typescript-eslint/no-explicit-any
const detail = async (c: Api, conv: string) => (await c.get(`/api/v1/conversations/${conv}`)).body;
const thread = async (c: Api, conv: string) => (await c.get(`/api/v1/conversations/${conv}/messages`)).body.messages as { source: string; direction: string; body: string | null; aiOrigin: { kind: string; provider: string | null } | null }[];

describe("@tahap-4 label AI skenario Tahap 3 dipertahankan: AI Aktif tanpa agent", () => {
  it("simulasi tanpa agent: label dan penjelasan Tahap 3 PERSIS, connected=false; pesan simulasi bertanda asal `simulasi`; daftar memakai label yang sama", async () => {
    const w = await inboxWorld({ simulation: true });
    await inbound({ text: "halo, tanya pelatihan" });
    const conv = await convId(w.chA.id);
    expect(await q("select kind, status from automation_jobs")).toEqual([{ kind: "ai_sim", status: "selesai" }]);
    const a = await w.login(w.adminA);
    const d = await detail(a, conv);
    expect(d.ai).toMatchObject({ status: "aktif", connected: false, realConfigured: false, state: "belum_tersedia", label: "AI disiapkan — agent belum terhubung", note: "AI sungguhan belum tersedia (Tahap 4). Pada tahap ini hanya simulasi untuk menguji pengambilalihan dan kill switch.", tone: "na" });
    expect(d.ai.label).toBe(AI_LABEL_BELUM_TERHUBUNG);
    expect(d.ai.note).toBe(AI_NOTE_BELUM_TERSEDIA);
    expect(d.conversation.aiLabel).toBe(AI_LABEL_BELUM_TERHUBUNG);
    const msgs = await thread(a, conv);
    expect(msgs.filter((m) => m.source === "ai")).toEqual([expect.objectContaining({ direction: "keluar", aiOrigin: { kind: "simulasi", provider: null } })]);
    expect(msgs.filter((m) => m.source !== "ai").every((m) => m.aiOrigin === null)).toBe(true); // sumber lain tidak membawa asal AI
    const list = (await a.get("/api/v1/inbox/conversations")).body;
    expect(list.items.map((i: { aiLabel: string }) => i.aiLabel)).toEqual([AI_LABEL_BELUM_TERHUBUNG]);
  });
});

describe("@tahap-4 label AI agent terpasang: status mengikuti bukti penempatan, flag, dan provider", () => {
  it("agent aktif di channel + flag menyala + provider tiruan: connected=true, realConfigured=false, label TIRUAN; nama agent hanya untuk yang berhak mengelola AI; daftar tanpa nama; tanpa klaim 'sungguhan'", async () => {
    const x = await world();
    await inbound({ text: "halo" });
    const conv = await convId(x.w.chA.id);
    const a = await x.w.login(x.w.adminA); // punya `ai.toggle`
    const v = await x.w.login(x.w.viewer); // hanya lihat
    const da = await detail(a, conv);
    expect(da.can.ai).toBe(true);
    expect(da.ai).toMatchObject({ status: "aktif", connected: true, realConfigured: false, state: "agent_tiruan", tone: "sample" });
    expect(da.ai.label).toBe("AI aktif — agent «Chelsea CONTOH» terpasang · provider TIRUAN");
    expect(da.ai.note).toContain("BUKAN AI sungguhan");
    expect(`${da.ai.label} ${da.ai.note}`).not.toMatch(/(?<!BUKAN )AI sungguhan(?! belum tersedia)/);
    const dv = await detail(v, conv);
    expect(dv.can.ai).toBe(false);
    expect(dv.ai).toMatchObject({ connected: true, realConfigured: false, state: "agent_tiruan", label: "AI aktif — agent terpasang · provider TIRUAN" });
    expect(JSON.stringify(dv.ai)).not.toContain("Chelsea"); // nama agent tidak bocor ke yang tidak berhak
    const list = (await v.get("/api/v1/inbox/conversations")).body;
    expect(list.items[0].aiLabel).toBe("AI aktif — agent terpasang · provider TIRUAN");
    expect(JSON.stringify(list)).not.toContain("Chelsea");
    // jalur pembaruan tampilan (polling) memakai label yang sama
    const ch = (await a.get("/api/v1/inbox/changes?since=1970-01-01T00:00:00.000Z")).body;
    expect(ch.resync === true || ch.items.every((i: { aiLabel: string }) => !/belum terhubung/.test(i.aiLabel))).toBe(true);
  });

  it("keadaan TIDAK terhubung satu per satu: flag mati, penempatan berakhir, agent nonaktif, versi tidak terbit → label netral Tahap 3 dan penjelasan sesuai sebab", async () => {
    const x = await world();
    await inbound({ text: "halo" });
    const conv = await convId(x.w.chA.id);
    const a = await x.w.login(x.w.adminA);
    const expectOff = async (state: string, noteHas: string) => {
      const d = await detail(a, conv);
      expect(d.ai, state).toMatchObject({ status: "aktif", connected: false, realConfigured: false, state, label: AI_LABEL_BELUM_TERHUBUNG });
      expect(d.ai.note, state).toContain(noteHas);
      expect(d.conversation.aiLabel, state).toBe(AI_LABEL_BELUM_TERHUBUNG);
    };
    await ownerQuery("delete from feature_flag_overrides where key='ai_answers'");
    await expectOff("fitur_mati", "ai_answers");
    await enableFlag("ai_answers");
    expect((await detail(a, conv)).ai.connected).toBe(true); // kontrol: kembali terhubung
    // Trigger DB normalnya mencegah dua keadaan berikut selama agent masih ditempatkan; kueri bukti tetap harus jujur bila data demikian ada.
    await forced("ai_agents", `update ai_agents set status='nonaktif' where id='${x.agent.id}'`);
    await expectOff("agent_belum_siap", "belum siap");
    await forced("ai_agents", `update ai_agents set status='aktif' where id='${x.agent.id}'`);
    await forced("ai_agent_versions", `update ai_agent_versions set status='diganti' where id='${x.agent.versionId}'`);
    await expectOff("agent_belum_siap", "versi terbit");
    await forced("ai_agent_versions", `update ai_agent_versions set status='terbit' where id='${x.agent.versionId}'`);
    expect((await detail(a, conv)).ai.connected).toBe(true);
    await ownerQuery("update ai_channel_agents set ended_at = now() where id=$1", [x.placementId]);
    await expectOff("tanpa_agent", "Belum ada agent yang ditempatkan di channel ini");
  });

  it("penempatan di channel LAIN tidak membuat percakapan ini 'terhubung' (bukti per channel)", async () => {
    const x = await world();
    await ownerQuery("update ai_channel_agents set ended_at = now() where id = $1", [x.placementId]); // riwayat penempatan tidak boleh dipindah; akhiri lalu tempatkan di channel lain
    await ownerQuery("insert into ai_channel_agents(channel_id, agent_id, assigned_at) values($1,$2, now() - interval '60 minutes')", [x.w.chB.id, x.agent.id]);
    await inbound({ text: "halo" });
    const conv = await convId(x.w.chA.id);
    const a = await x.w.login(x.w.adminA);
    expect((await detail(a, conv)).ai).toMatchObject({ connected: false, state: "tanpa_agent" });
  });

  it("provider: tanpa kunci → tidak terhubung; OpenRouter resmi terkonfigurasi → realConfigured=true tetapi TIDAK menyatakan 'AI sungguhan'; mock + host resmi → tetap tiruan", async () => {
    const x = await world();
    await inbound({ text: "halo" });
    const conv = await convId(x.w.chA.id);
    const a = await x.w.login(x.w.adminA);
    setEnv({ AI_PROVIDER: "openrouter" });
    delete process.env.OPENROUTER_API_KEY;
    expect((await detail(a, conv)).ai).toMatchObject({ connected: false, realConfigured: false, state: "provider_belum_siap" });
    expect((await detail(a, conv)).ai.note).toContain("kunci provider AI belum diisi");
    setEnv({ OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: "http://127.0.0.1:9/api/v1" }); // mock server lokal
    expect((await detail(a, conv)).ai).toMatchObject({ connected: true, realConfigured: false, state: "agent_tiruan" });
    delete process.env.OPENROUTER_BASE_URL; setEnv({}); // host resmi bawaan
    const nyata = (await detail(a, conv)).ai;
    expect(nyata).toMatchObject({ connected: true, realConfigured: true, state: "agent_nyata" });
    expect(nyata.tone).toBeUndefined(); // tanpa bukti panggilan sukses tidak ada warna "ok"
    expect(nyata.label).toBe("AI aktif — agent «Chelsea CONTOH» terpasang · dikonfigurasi memakai OpenRouter");
    expect(nyata.note).toContain("belum tentu pernah berhasil menjawab");
    expect(nyata.note).toContain("bukan bukti uji nyata");
    expect(`${nyata.label} ${nyata.note}`).not.toMatch(/sungguhan/i); // konfigurasi saja tidak pernah menyatakan AI sungguhan (AGENTS.md §3.7)
    setEnv({ AI_PROVIDER: "mock" }); // PERANGKAP: host bawaan resmi (isReal=true) tetapi provider tiruan ⇒ tidak boleh dianggap sungguhan (mock di production: lihat tes unit)
    expect((await detail(a, conv)).ai).toMatchObject({ connected: true, realConfigured: false, state: "agent_tiruan" });
  });

  it("AI Off: label AI Off dan tanpa penjelasan 'terhubung'; status agent tetap dilaporkan sebagai bukti, bukan klaim", async () => {
    const x = await world();
    await inbound({ text: "halo" });
    const conv = await convId(x.w.chA.id);
    const a = await x.w.login(x.w.adminA);
    expect((await a.post(`/api/v1/conversations/${conv}/ai`, { action: "ambil_alih" })).status).toBe(200);
    const d = await detail(a, conv);
    expect(d.ai).toMatchObject({ status: "off", reason: "admin_mengambil_alih", note: null, tone: "na" });
    expect(d.ai.label).toMatch(/^AI Off — /);
    expect(d.conversation.aiLabel).toMatch(/^AI Off — /);
  });
});

describe("@tahap-4 label AI asal pesan AI dibuktikan dari job/run/eskalasi yang tersimpan", () => {
  it("jawaban pipeline Tahap 4 (job ai_reply, provider tiruan) ≠ simulasi Tahap 3: asal `jawaban` + provider `mock`", async () => {
    const x = await world();
    const { conv, r } = await ask(x, "Apakah pelatihan KPK-CONTOH online?", jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom."));
    expect(r).toMatchObject({ status: "selesai" });
    expect((await q("select kind from automation_jobs where conversation_id=$1", [conv])).map((j) => j.kind)).toEqual(["ai_reply"]); // bukan ai_sim
    const a = await x.w.login(x.w.adminA);
    const ai = (await thread(a, conv)).filter((m) => m.source === "ai");
    expect(ai).toHaveLength(1);
    expect(ai[0]).toMatchObject({ direction: "keluar", aiOrigin: { kind: "jawaban", provider: "mock" } });
    expect(ai[0]!.body).toContain("berlangsung online");
  });

  it("run yang tercatat provider `openrouter` ⇒ asal `jawaban` + provider `openrouter`; tanpa tautan run ⇒ provider null (tidak ditebak)", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?", jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom."));
    const [run] = await q("insert into ai_runs(purpose, environment, provider, requested_model) values('jawab','test','openrouter','vendor/model') returning id");
    await ownerQuery("update automation_jobs set payload = payload || jsonb_build_object('runId', $2::text) where id = $1", [job, run!.id]);
    const a = await x.w.login(x.w.adminA);
    const pick = async () => (await thread(a, conv)).find((m) => m.source === "ai")!.aiOrigin;
    expect(await pick()).toEqual({ kind: "jawaban", provider: "openrouter" });
    await ownerQuery("update automation_jobs set payload = payload - 'runId' where id = $1", [job]);
    expect(await pick()).toEqual({ kind: "jawaban", provider: null });
    await ownerQuery("update automation_jobs set payload = payload || jsonb_build_object('runId', 'bukan-uuid') where id = $1", [job]); // runId rusak tidak boleh membuat kueri gagal
    expect(await pick()).toEqual({ kind: "jawaban", provider: null });
  });

  it("pesan pengantar eskalasi (teks dari KODE) ditandai `pengantar_eskalasi`, bukan jawaban model; asal pesan lain tak berubah", async () => {
    const x = await world();
    const { conv, r } = await ask(x, "Saya mau komplain", eskalasi("keluhan"));
    expect(r).toMatchObject({ status: "ditahan" });
    const a = await x.w.login(x.w.adminA);
    const ai = (await thread(a, conv)).filter((m) => m.source === "ai");
    expect(ai.map((m) => m.aiOrigin)).toEqual([{ kind: "pengantar_eskalasi", provider: null }]);
    const [esc] = await q("select intro_message_id from ai_escalations where conversation_id=$1", [conv]);
    expect(esc!.intro_message_id).toBeTruthy();
  });

  it("pesan bersumber `ai` yang tidak tertaut job maupun eskalasi dilaporkan `tidak_tercatat` (tidak diaku simulasi atau sungguhan)", async () => {
    const x = await world();
    await inbound({ text: "halo" });
    const conv = await convId(x.w.chA.id);
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status, idempotency_key) values($1,$2,'keluar','ai','text','uji tanpa tautan','diterima_api','kunci-uji-g4i12-tanpa-tautan')", [conv, x.w.chA.id]);
    const a = await x.w.login(x.w.adminA);
    expect((await thread(a, conv)).filter((m) => m.source === "ai").map((m) => m.aiOrigin)).toEqual([{ kind: "tidak_tercatat", provider: null }]);
  });

  it("simulasi dan jawaban pipeline dalam SATU percakapan dibedakan per pesan (jalur `around` ikut membawa asal)", async () => {
    const x = await world();
    await enableFlag("ai_simulation");
    // 1) pesan saat tak ada penempatan aktif → simulasi (job ai_sim)
    await ownerQuery("update ai_channel_agents set ended_at = now() where id=$1", [x.placementId]);
    await inbound({ text: "pertama", ts: secAgo(40) });
    const conv = await convId(x.w.chA.id);
    expect((await q("select kind from automation_jobs where conversation_id=$1 order by created_at", [conv])).map((j) => j.kind)).toEqual(["ai_sim"]);
    // 2) agent ditempatkan kembali → pipeline Tahap 4 (pesan sesudah penempatan)
    await ownerQuery("insert into ai_channel_agents(channel_id, agent_id, assigned_at) values($1,$2, now() - interval '60 minutes')", [x.w.chA.id, x.agent.id]);
    await ask(x, "kedua", jawab("Baik, terima kasih."), { ts: secAgo(20) });
    const a = await x.w.login(x.w.adminA);
    const ai = (await thread(a, conv)).filter((m) => m.source === "ai");
    expect(ai.map((m) => m.aiOrigin?.kind)).toEqual(["simulasi", "jawaban"]);
    const around = (await a.get(`/api/v1/conversations/${conv}/messages?around=${(await q("select id from messages where conversation_id=$1 and source='ai' order by received_at limit 1", [conv]))[0]!.id}`)).body.messages as { source: string; aiOrigin: { kind: string } | null }[];
    expect(around.filter((m) => m.source === "ai").map((m) => m.aiOrigin?.kind)).toEqual(["simulasi", "jawaban"]);
  });
});

describe("@tahap-4 label AI spanduk halaman inbox (getAiHeaderStatus)", () => {
  it("menghitung channel dengan agent AKTIF berversi terbit hanya bila flag menyala; penempatan berakhir/agent nonaktif/channel diarsipkan tidak dihitung", async () => {
    await resetDb();
    expect(await getAiHeaderStatus()).toMatchObject({ flagOn: false, readyChannels: 0 });
    const x = await world();
    expect(await getAiHeaderStatus()).toMatchObject({ flagOn: true, readyChannels: 1, provider: { mode: "tiruan", real: false, canServe: true } });
    await forced("ai_agents", `update ai_agents set status='nonaktif' where id='${x.agent.id}'`);
    expect((await getAiHeaderStatus()).readyChannels).toBe(0);
    await forced("ai_agents", `update ai_agents set status='aktif' where id='${x.agent.id}'`);
    await forced("channels", `update channels set archived_at = now() where id='${x.w.chA.id}'`);
    expect((await getAiHeaderStatus()).readyChannels).toBe(0);
    await forced("channels", `update channels set archived_at = null where id='${x.w.chA.id}'`);
    await ownerQuery("update ai_channel_agents set ended_at = now() where id=$1", [x.placementId]);
    expect((await getAiHeaderStatus()).readyChannels).toBe(0);
    await ownerQuery("delete from feature_flag_overrides where key='ai_answers'");
    expect(await getAiHeaderStatus()).toMatchObject({ flagOn: false, readyChannels: 0 });
  });
});
