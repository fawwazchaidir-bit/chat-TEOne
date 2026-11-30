/**
 * @tahap-4 D-26 (T3-F04; Diputuskan 28 Nov 2026): pesan pelanggan yang tiba > 10 menit setelah waktunya (waktu TERBUKTI) tidak diproses otomatisasi
 * dan ditandai "perlu ditinjau" di inbox. Semua job otomatisasi di sini SIMULASI (mock Graph; tanpa AI nyata). Data sintetis.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { AUTOMATION_MAX_AGE_MS, REVIEW_REASON, automationEligible, resetAccessCacheForTests } from "@/modules/conversations-messages";
import { SIM_TEXT } from "@/modules/automation";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { CUSTOMER2, PHONE_ADM, convId, drain, inbound, inboxWorld } from "../helpers/inbox";
import { CUSTOMER, WABA, envelope, historyChange, messagesChange, postWebhook, secAgo } from "../helpers/whatsapp";

const mock = new MockGraph();
let prevBase: string | undefined;
beforeAll(async () => { await mock.start(); prevBase = process.env.META_GRAPH_BASE_URL; process.env.META_GRAPH_BASE_URL = mock.url; process.env.AI_SIM_DELAY_MS = "0"; resetEnvCacheForTests(); });
afterAll(async () => { process.env.META_GRAPH_BASE_URL = prevBase; delete process.env.AI_SIM_DELAY_MS; resetEnvCacheForTests(); await mock.stop(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const aiSends = () => mock.sends().filter((s) => (s.json as { text?: { body?: string } } | undefined)?.text?.body === SIM_TEXT);
const flag = async (conv: string) => (await q("select review_flag from conversations where id = $1", [conv]))[0].review_flag as string | null;
const MIN = 60;

describe("@tahap-4 D-26 batas 10 menit", () => {
  it("fungsi kelayakan: tepat 10 menit masih layak; 1 ms lebih lama tidak; waktu tidak terbukti tidak", () => {
    const now = new Date("2027-01-10T03:00:00.000Z");
    expect(AUTOMATION_MAX_AGE_MS).toBe(10 * 60_000);
    expect(automationEligible(new Date(now.getTime() - AUTOMATION_MAX_AGE_MS), now)).toBe(true);
    expect(automationEligible(new Date(now.getTime() - AUTOMATION_MAX_AGE_MS - 1), now)).toBe(false);
    expect(automationEligible(new Date(now.getTime() - 5_000), now)).toBe(true);
    expect(automationEligible(null, now)).toBe(false);
  });

  it("pesan 9 menit lalu: diproses (job otomatisasi + balasan simulasi), TIDAK ditandai; pesan 11 menit lalu: TIDAK diproses, ditandai 'perlu ditinjau'", async () => {
    const w = await inboxWorld({ simulation: true });
    await inbound({ text: "masih baru", ts: secAgo(9 * MIN) });
    const conv = await convId(w.chA.id);
    expect((await q("select kind, status from automation_jobs"))).toEqual([{ kind: "ai_sim", status: "selesai" }]);
    expect(aiSends()).toHaveLength(1);
    expect(await flag(conv)).toBeNull();

    await inbound({ text: "terlambat", ts: secAgo(11 * MIN) });
    expect((await q("select count(*)::int n from automation_jobs"))[0].n).toBe(1); // tidak ada job baru
    expect(aiSends()).toHaveLength(1); // tidak ada pengiriman baru
    expect(await flag(conv)).toBe(REVIEW_REASON.pesanTerlambat);
    expect((await q("select count(*)::int n from messages where direction = 'masuk' and source = 'pelanggan'"))[0].n).toBe(2); // pesan tetap tersimpan dan terlihat
  });

  it("tampil di inbox: lencana lewat reviewFlag, filter review=1, dan hitungan nav.review", async () => {
    const w = await inboxWorld();
    await inbound({ text: "terlambat", ts: secAgo(15 * MIN) });
    await inbound({ from: CUSTOMER2, text: "baru", ts: secAgo(5) });
    const a = await w.login(w.adminA);
    const all = (await a.get("/api/v1/inbox/conversations")).body.items as { reviewFlag: string | null }[];
    expect(all).toHaveLength(2);
    expect(all.map((i) => i.reviewFlag).sort()).toEqual([REVIEW_REASON.pesanTerlambat, null].sort());
    const only = (await a.get("/api/v1/inbox/conversations?review=1")).body.items as { reviewFlag: string | null }[];
    expect(only).toHaveLength(1);
    expect(only[0]?.reviewFlag).toBe("pesan_terlambat");
    expect((await a.get("/api/v1/inbox/nav")).body.totals.review).toBe(1);
  });
});

describe("@tahap-4 D-26 batas penandaan", () => {
  it("AI Off → tidak ditandai (manusia yang menangani); tanda hanya muncul saat AI Aktif", async () => {
    const w = await inboxWorld();
    await inbound({ text: "halo", ts: secAgo(5) });
    const conv = await convId(w.chA.id);
    const a = await w.login(w.adminA);
    expect((await a.post(`/api/v1/conversations/${conv}/ai`, { action: "ambil_alih", expectedVersion: 0 })).status).toBe(200);
    await inbound({ text: "terlambat saat AI Off", ts: secAgo(20 * MIN) });
    expect(await flag(conv)).toBeNull();
    expect((await q("select ai_status from conversations where id = $1", [conv]))[0].ai_status).toBe("off");
  });

  it("tanda yang sudah ada TIDAK ditimpa ('urutan_tidak_pasti' tetap); setelah ditinjau, pesan terlambat berikutnya menandai lagi", async () => {
    const w = await inboxWorld();
    // pesan tanpa cap waktu → urutan tidak pasti
    const r = await postWebhook(envelope([messagesChange({ phoneId: PHONE_ADM, messages: [{ from: CUSTOMER, id: "wamid.uji.d26.tanpawaktu", type: "text", text: { body: "tanpa waktu" } }] })], WABA));
    expect(r.status).toBe(200);
    await drain();
    const conv = await convId(w.chA.id);
    expect(await flag(conv)).toBe(REVIEW_REASON.urutanTidakPasti);
    await inbound({ text: "terlambat", ts: secAgo(30 * MIN) });
    expect(await flag(conv)).toBe(REVIEW_REASON.urutanTidakPasti); // tidak ditimpa
    const a = await w.login(w.adminA);
    expect((await a.post(`/api/v1/conversations/${conv}/review`)).status).toBe(200);
    expect(await flag(conv)).toBeNull();
    expect((await q("select 1 from audit_log where action = 'conversation.review_cleared' and object_id = $1", [conv]))).toHaveLength(1);
    await inbound({ text: "terlambat lagi", ts: secAgo(25 * MIN) });
    expect(await flag(conv)).toBe(REVIEW_REASON.pesanTerlambat);
  });

  it("pengiriman ulang pesan yang sama (event ganda) tidak menandai ulang setelah ditinjau; menandai/memproses sekali saja", async () => {
    const w = await inboxWorld();
    const id = await inbound({ text: "terlambat", ts: secAgo(12 * MIN) });
    const conv = await convId(w.chA.id);
    expect(await flag(conv)).toBe(REVIEW_REASON.pesanTerlambat);
    const a = await w.login(w.adminA);
    await a.post(`/api/v1/conversations/${conv}/review`);
    expect(await flag(conv)).toBeNull();
    await inbound({ id, text: "terlambat", ts: secAgo(12 * MIN) }); // webhook yang sama dikirim ulang
    expect(await flag(conv)).toBeNull();
    expect((await q("select count(*)::int n from messages where direction = 'masuk'"))[0].n).toBe(1);
  });

  it("pengambilalihan membersihkan tanda; mengaktifkan AI kembali tidak membawa tanda lama", async () => {
    const w = await inboxWorld();
    await inbound({ text: "terlambat", ts: secAgo(12 * MIN) });
    const conv = await convId(w.chA.id);
    expect(await flag(conv)).toBe(REVIEW_REASON.pesanTerlambat);
    const a = await w.login(w.adminA);
    expect((await a.post(`/api/v1/conversations/${conv}/ai`, { action: "ambil_alih" })).status).toBe(200);
    expect(await flag(conv)).toBeNull();
  });

  const hist = (id: string, ts: string) => envelope([historyChange([{ id: CUSTOMER, messages: [{ from: CUSTOMER, id, timestamp: ts, type: "text", text: { body: "riwayat lama" }, history_context: { status: "READ" } }] }], undefined, PHONE_ADM)]);
  const live = (id: string, ts: string) => envelope([messagesChange({ phoneId: PHONE_ADM, messages: [{ from: CUSTOMER, id, timestamp: ts, type: "text", text: { body: "riwayat lama" } }] })], WABA);

  it("pesan history (impor riwayat) yang lama TIDAK pernah menandai dan tidak memicu otomatisasi (dibuktikan: pesan history benar-benar masuk)", async () => {
    await inboxWorld({ simulation: true });
    const r = await postWebhook(hist("wamid.uji.d26.hist", String(Math.floor(Date.now() / 1000) - 3 * 24 * 3600)));
    expect(r.status).toBe(200);
    await drain();
    expect((await q("select source, is_history from messages"))).toEqual([{ source: "history", is_history: true }]); // bukan lulus kosong: pesan ada
    expect((await q("select review_flag from conversations")).map((x) => x.review_flag)).toEqual([null]);
    expect((await q("select count(*)::int n from automation_jobs"))[0].n).toBe(0);
    expect(aiSends()).toHaveLength(0);
  });

  it("history → langsung LAMA (reklasifikasi, bukan pesan baru): data diperbarui tetapi TIDAK ditandai dan TIDAK diproses (G2-A03 tetap berlaku)", async () => {
    const w = await inboxWorld({ simulation: true });
    const ts = String(Math.floor(Date.now() / 1000) - 3 * 24 * 3600);
    await postWebhook(hist("wamid.uji.d26.reklas", ts));
    await drain();
    expect((await postWebhook(live("wamid.uji.d26.reklas", ts))).status).toBe(200);
    await drain();
    expect((await q("select source, is_history from messages"))).toEqual([{ source: "pelanggan", is_history: false }]); // sudah menjadi pesan langsung
    expect(await flag(await convId(w.chA.id))).toBeNull();
    expect((await q("select count(*)::int n from automation_jobs"))[0].n).toBe(0);
    expect(aiSends()).toHaveLength(0);
  });
});

describe("@tahap-4 D-26 UI jujur", () => {
  it("setiap alasan tinjauan punya teks penjelasan di komponen inbox (tidak ada tanda tanpa alasan yang terbaca)", () => {
    const src = readFileSync("src/components/inbox-app.tsx", "utf8");
    for (const v of Object.values(REVIEW_REASON)) expect(src, v).toContain(`"${v}"`);
    expect(src).toContain("lebih dari 10 menit");
    expect(src).toContain("D-26");
  });
});
