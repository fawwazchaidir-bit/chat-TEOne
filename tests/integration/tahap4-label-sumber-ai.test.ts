/**
 * Tahap 4 — label sumber pesan AI dan status "terhubung" di inbox harus jujur (AGENTS §3.7, §4).
 * Temuan staging 8 Des 2026: pesan pengantar eskalasi NYATA (terkirim lewat Meta, status "Diterima") berlabel "AI (simulasi)" karena label itu dibuat
 * tetap pada Tahap 3. Sekarang "simulasi" hanya untuk pesan keluaran job `ai_sim`; selebihnya berlabel "AI".
 * Hasil: terbukti simulasi (mock Graph); tampilan UI-nya diperiksa terpisah di staging.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { enableFlag, inbound, inboxWorld, convId } from "../helpers/inbox";
import { newAgent, place } from "../helpers/ai-world";

const mock = new MockGraph();
let prevBase: string | undefined;
beforeAll(async () => { await mock.start(); prevBase = process.env.META_GRAPH_BASE_URL; process.env.META_GRAPH_BASE_URL = mock.url; process.env.AI_SIM_DELAY_MS = "0"; resetEnvCacheForTests(); });
afterAll(async () => { process.env.META_GRAPH_BASE_URL = prevBase; delete process.env.AI_SIM_DELAY_MS; resetEnvCacheForTests(); await mock.stop(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
type AiMsg = { source: string; simulated: boolean; body: string | null };

describe("@tahap-4 label sumber pesan AI: 'simulasi' hanya untuk keluaran job simulasi", () => {
  it("pesan keluaran job ai_sim bertanda simulated=true", async () => {
    const w = await inboxWorld({ simulation: true });
    await inbound({ text: "halo, tanya pelatihan" });
    const conv = await convId(w.chA.id);
    expect((await q("select kind from automation_jobs"))).toEqual([{ kind: "ai_sim" }]);
    const a = await w.login(w.adminA);
    const msgs = (await a.get(`/api/v1/conversations/${conv}/messages`)).body.messages as AiMsg[];
    const ai = msgs.filter((m) => m.source === "ai");
    expect(ai).toHaveLength(1);
    expect(ai[0]!.simulated).toBe(true);
    // pesan pelanggan tidak pernah bertanda simulasi
    expect(msgs.filter((m) => m.source === "pelanggan").every((m) => m.simulated === false)).toBe(true);
  });

  it("pesan sumber ai TANPA job ai_sim (jalur pipeline nyata: jawaban atau pengantar eskalasi) bertanda simulated=false", async () => {
    const w = await inboxWorld();
    await inbound({ text: "halo, tanya pelatihan" });
    const conv = await convId(w.chA.id);
    await ownerQuery(
      "insert into messages(conversation_id, channel_id, direction, source, type, body, status, idempotency_key) select $1, channel_id, 'keluar', 'ai', 'text', 'pengantar contoh', 'diterima', 'uji-label-nyata' from conversations where id = $1",
      [conv],
    );
    expect((await q("select count(*)::int n from automation_jobs"))[0].n).toBe(0);
    const a = await w.login(w.adminA);
    const ai = ((await a.get(`/api/v1/conversations/${conv}/messages`)).body.messages as AiMsg[]).filter((m) => m.source === "ai");
    expect(ai).toHaveLength(1);
    expect(ai[0]).toMatchObject({ body: "pengantar contoh", simulated: false });
  });
});

describe("@tahap-4 status AI 'terhubung' di detail percakapan hanya bila flag ai_answers menyala DAN agent ditempatkan di channel", () => {
  it("tanpa flag dan tanpa agent → belum terhubung (perilaku Tahap 3 tetap)", async () => {
    const w = await inboxWorld();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const a = await w.login(w.adminA);
    expect((await a.get(`/api/v1/conversations/${conv}`)).body.ai).toMatchObject({ status: "aktif", connected: false, label: "AI disiapkan — agent belum terhubung" });
  });

  it("flag menyala tetapi tidak ada agent → belum terhubung; agent ditempatkan tetapi flag mati → belum terhubung", async () => {
    const w = await inboxWorld();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const a = await w.login(w.adminA);
    await enableFlag("ai_answers");
    expect((await a.get(`/api/v1/conversations/${conv}`)).body.ai).toMatchObject({ connected: false, label: "AI disiapkan — agent belum terhubung" });
    await enableFlag("ai_answers", false);
    const agent = await newAgent(w.teamA, "Agent uji label");
    await place(w.chA.id, agent.id);
    expect((await a.get(`/api/v1/conversations/${conv}`)).body.ai).toMatchObject({ connected: false, label: "AI disiapkan — agent belum terhubung" });
  });

  it("flag menyala DAN agent ditempatkan → terhubung; AI Off tetap berlabel Off; penempatan diakhiri → kembali belum terhubung", async () => {
    const w = await inboxWorld();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const a = await w.login(w.adminA);
    await enableFlag("ai_answers");
    const agent = await newAgent(w.teamA, "Agent uji label");
    const placement = await place(w.chA.id, agent.id);
    expect((await a.get(`/api/v1/conversations/${conv}`)).body.ai).toMatchObject({ status: "aktif", connected: true, label: "AI Aktif" });
    // AI Off tetap berlabel Off (tidak pernah "AI Aktif")
    await ownerQuery("update conversations set ai_status = 'off', ai_off_reason = 'eskalasi' where id = $1", [conv]);
    const off = (await a.get(`/api/v1/conversations/${conv}`)).body.ai;
    expect(off).toMatchObject({ status: "off" });
    expect(off.label).toMatch(/^AI Off/);
    await ownerQuery("update conversations set ai_status = 'aktif', ai_off_reason = null where id = $1", [conv]);
    // penempatan diakhiri (riwayat penempatan hanya boleh diakhiri sekali) → kembali belum terhubung
    await ownerQuery("update ai_channel_agents set ended_at = now() where id = $1", [placement]);
    expect((await a.get(`/api/v1/conversations/${conv}`)).body.ai).toMatchObject({ status: "aktif", connected: false, label: "AI disiapkan — agent belum terhubung" });
  });
});
