/**
 * @tahap-4 Penjaga biaya AI (butir 8, ADR-0019) dan batas balasan AI per percakapan (D-29). Provider = tiruan lokal (tanpa jaringan, tanpa kunci); hasil = TERBUKTI SIMULASI.
 * Yang diuji: batas ditegakkan SEBELUM provider dipanggil, reservasi atomik (paralel), gagal-tertutup, tidak menyala kembali sendiri, eskalasi percakapan berjalan,
 * notifikasi Super Admin, kebal ubah catatan, serta D-29 sebagai pengaturan organisasi yang teraudit dan benar-benar dipakai di titik komit pengiriman.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { getOpenTrip, runCompletion, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { SIM_TEXT, evaluateReplyLimit } from "@/modules/automation";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { checkAutomation } from "@/modules/kill-switch";
import { removeClock } from "../helpers/clock";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { loginFull, makeChannel, makeSuperAdminSession, makeUser } from "../helpers/fixtures";
import { convId, inbound, inboxWorld } from "../helpers/inbox";
import { secAgo } from "../helpers/whatsapp";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
let auditBase = 0;
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); setBudget(0.3, 0.05); auditBase = Number((await ownerQuery("select coalesce(max(id),0)::text m from audit_log")).rows[0].m); });
afterEach(() => { removeClock(); resetEnvCacheForTests(); }); // freshTotp() memajukan Date; kembalikan agar tidak bocor ke tes lain

const setBudget = (limit: number, estimate: number) => { process.env.AI_MONTHLY_BUDGET_USD = String(limit); process.env.AI_UNKNOWN_RUN_COST_USD = String(estimate); resetEnvCacheForTests(); };
const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const request = (): CompletionRequest => ({ model: "anthropic/claude-haiku-5-5", maxTokens: 16, messages: [{ role: "user", content: "halo" }] });
const okResult = (cost: number | null): CompletionResult => ({ ok: true, text: "OK", finishReason: "stop", servedModel: null, servedProvider: null, requestRef: null, usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: cost }, httpStatus: 200, latencyMs: 1 });
/** Provider tiruan bernama "openrouter" (dihitung penjaga). `calls` = berapa kali PROVIDER benar-benar dipanggil. */
const fake = (o: { cost?: number | null; delayMs?: number; result?: () => CompletionResult; name?: "openrouter" | "mock" } = {}) => {
  const state = { calls: 0 };
  const provider: AiProvider = { name: o.name ?? "openrouter", complete: async () => { state.calls++; if (o.delayMs) await new Promise((r) => setTimeout(r, o.delayMs)); return o.result ? o.result() : okResult(o.cost === undefined ? 0.1 : o.cost); } };
  return { state, provider };
};
/** Baris audit BARU (audit_log append-only dan tidak di-reset antar tes). */
const audit = (where: string, p: unknown[] = []) => q(`select * from audit_log where id > ${auditBase} and ${where}`, p);
const run = (provider: AiProvider) => runCompletion({ purpose: "probe", request: request(), provider });

async function convo(opts: { ai?: "aktif" | "off"; lastCustomerAgoMs?: number | null; channelId?: string } = {}) {
  const ch = opts.channelId ?? (await makeChannel(`Ch ${Math.random().toString(36).slice(2, 7)}`)).id;
  const contact = (await q("insert into contacts(display_name) values('Peserta Uji') returning id"))[0].id as string;
  const last = opts.lastCustomerAgoMs === undefined ? 60_000 : opts.lastCustomerAgoMs;
  const off = opts.ai === "off";
  const row = (await q(
    `insert into conversations(contact_id, channel_id, ai_status, ai_off_reason, last_customer_message_at) values($1,$2,$3,$4, ${last === null ? "null" : "now() - ($5 * interval '1 millisecond')"}) returning id`,
    last === null ? [contact, ch, off ? "off" : "aktif", off ? "manual" : null] : [contact, ch, off ? "off" : "aktif", off ? "manual" : null, last],
  ))[0];
  return { id: row.id as string, channelId: ch };
}

describe("@tahap-4 penjaga biaya: ditegakkan SEBELUM provider dipanggil", () => {
  it("di bawah batas: lolos, tercatat, tidak ada catatan batas, tidak ada kill switch", async () => {
    const f = fake({ cost: 0.1 });
    const { result, runId } = await run(f.provider);
    expect(result.ok).toBe(true);
    expect(f.state.calls).toBe(1);
    expect((await q("select status, cost_usd from ai_runs where id=$1", [runId]))[0]).toMatchObject({ status: "ok" });
    expect(await q("select 1 from ai_budget_trips")).toHaveLength(0);
    expect((await checkAutomation({ feature: "ai_reply" })).blocked).toBe(false);
  });

  it("batas tercapai: panggilan berikutnya DIBLOKIR, provider TIDAK dipanggil, baris gagal/anggaran, catatan + kill switch (sistem) + eskalasi + audit", async () => {
    const live = await convo(); // percakapan berjalan: AI Aktif + jendela terbuka
    const closed = await convo({ lastCustomerAgoMs: 3 * 24 * 3600_000 }); // jendela tertutup → bukan "berjalan"
    const off = await convo({ ai: "off" }); // AI sudah Off → tidak disentuh
    const never = await convo({ lastCustomerAgoMs: null }); // belum ada pesan pelanggan
    const trig = (await q("insert into messages(conversation_id, channel_id, direction, source, type, body, status) values($1,$2,'masuk','pelanggan','text','halo','diterima') returning id", [live.id, live.channelId]))[0].id as string;
    await q("insert into automation_jobs(kind, conversation_id, channel_id, trigger_message_id, ai_version, feature, payload, status, run_after) select 'ai_sim', id, channel_id, $2, ai_version, 'ai_reply', '{}', 'menunggu', now() + interval '1 hour' from conversations where id=$1", [live.id, trig]);
    const f = fake({ cost: 0.1 });
    for (let i = 0; i < 3; i++) expect((await run(f.provider)).result.ok).toBe(true); // 3 × 0,10 = 0,30
    expect(f.state.calls).toBe(3);
    const blocked = await run(f.provider);
    expect(f.state.calls).toBe(3); // provider TIDAK dipanggil
    expect(blocked.result).toMatchObject({ ok: false, category: "anggaran" });
    expect((await q("select status, error_category, finished_at is not null as fin from ai_runs where id=$1", [blocked.runId]))[0]).toEqual({ status: "gagal", error_category: "anggaran", fin: true });

    const [trip] = await q("select * from ai_budget_trips");
    expect(trip).toMatchObject({ environment: "test", reason: "batas_bulanan", escalated_conversations: 1, resolved_at: null, acknowledged_at: null });
    expect(Number(trip.spent_usd)).toBeCloseTo(0.3, 6);
    expect(Number(trip.limit_usd)).toBeCloseTo(0.3, 2);
    // kill switch fitur ai_reply dinyalakan SISTEM (semua channel)
    const [ks] = await q("select * from kill_switches where scope_type='feature' and scope_ref='ai_reply'");
    expect(ks).toMatchObject({ engaged: true, engaged_by: null });
    expect((await checkAutomation({ channelId: live.channelId, feature: "ai_reply" })).blocked).toBe(true);
    expect((await checkAutomation({ channelId: closed.channelId, feature: "ai_reply" })).blocked).toBe(true);
    // hanya percakapan berjalan yang dieskalasi
    const st = async (id: string) => (await q("select ai_status, ai_off_reason from conversations where id=$1", [id]))[0];
    expect(await st(live.id)).toEqual({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect(await st(closed.id)).toEqual({ ai_status: "aktif", ai_off_reason: null });
    expect(await st(off.id)).toEqual({ ai_status: "off", ai_off_reason: "manual" });
    expect(await st(never.id)).toEqual({ ai_status: "aktif", ai_off_reason: null });
    expect((await q("select count(*)::int n from conversation_ai_events where conversation_id=$1 and reason='eskalasi' and actor_label='sistem:penjaga-biaya'", [live.id]))[0].n).toBe(1);
    expect((await q("select status, status_reason from automation_jobs where conversation_id=$1", [live.id]))).toEqual([{ status: "dibatalkan", status_reason: "ai_off" }]); // job menunggu dibatalkan
    // audit
    expect((await audit("action='ai_budget.tripped'")).map((r) => r.actor_label)).toEqual(["sistem:penjaga-biaya"]);
    expect((await audit("action='conversation.ai_escalated' and object_id=$1", [live.id]))[0].metadata).toMatchObject({ reason: "batas_biaya", cause: "batas_bulanan" });
    expect((await audit("action='kill_switch.engaged' and actor_label='sistem:penjaga-biaya'")).length).toBe(1);
    // notifikasi: catatan terbuka tersedia untuk banner
    expect((await getOpenTrip())?.id).toBe(trip.id);
  });

  it("panggilan terus diblokir setelah batas; catatan tidak berlipat (idempoten)", async () => {
    const f = fake({ cost: 0.3 });
    expect((await run(f.provider)).result.ok).toBe(true);
    for (let i = 0; i < 4; i++) expect((await run(f.provider)).result).toMatchObject({ category: "anggaran" });
    expect(f.state.calls).toBe(1);
    expect(await q("select 1 from ai_budget_trips")).toHaveLength(1);
    expect((await audit("action='ai_budget.tripped'")).length).toBe(1);
  });

  it("reservasi ATOMIK: 10 panggilan paralel dengan batas untuk 6 → provider dipanggil tepat 6 kali, 4 diblokir, satu catatan batas", async () => {
    await convo();
    const f = fake({ cost: 0.05, delayMs: 150 });
    const rs = await Promise.all(Array.from({ length: 10 }, () => run(f.provider)));
    expect(f.state.calls).toBe(6);
    expect(rs.filter((r) => r.result.ok)).toHaveLength(6);
    expect(rs.filter((r) => !r.result.ok && r.result.category === "anggaran")).toHaveLength(4);
    expect(await q("select 1 from ai_budget_trips")).toHaveLength(1);
    expect(await q("select 1 from kill_switches where engaged")).toHaveLength(1);
    expect((await q("select count(*)::int n from ai_runs where status='berjalan'"))[0].n).toBe(0);
  });

  it("biaya TIDAK diketahui dihitung konservatif (perkiraan per panggilan): batas 0,15 / perkiraan 0,05 → 3 lolos, ke-4 diblokir", async () => {
    setBudget(0.15, 0.05);
    const f = fake({ cost: null });
    for (let i = 0; i < 3; i++) expect((await run(f.provider)).result.ok).toBe(true);
    expect((await run(f.provider)).result).toMatchObject({ category: "anggaran" });
    expect(f.state.calls).toBe(3);
    expect((await q("select unknown_runs from ai_budget_trips"))[0].unknown_runs).toBe(3);
  });

  it("baris `berjalan` (proses mati / sedang jalan) dihitung dengan perkiraan; gagal yang mungkin ditagih (timeout) dihitung, yang pasti tidak ditagih (autentikasi) tidak", async () => {
    setBudget(0.2, 0.05);
    const ins = (status: string, cat: string | null) => q(`insert into ai_runs(purpose,environment,provider,requested_model,status,error_category,finished_at) values('probe','test','openrouter','m',$1,$2, ${status === "berjalan" ? "null" : "now()"})`, [status, cat]);
    await ins("berjalan", null); // 0,05
    await ins("gagal", "timeout"); // 0,05
    await ins("gagal", "autentikasi"); // 0
    await ins("gagal", "anggaran"); // 0
    await ins("gagal", "konfigurasi"); // 0
    // terpakai 0,10; panggilan baru memerlukan cadangan 0,05 → 0,15 ≤ 0,20 lolos
    const f = fake({ cost: 0.05 });
    expect((await run(f.provider)).result.ok).toBe(true);
    // kini: 0,10 + 0,05 (ok biaya 0,05) = 0,15 ... + cadangan 0,05 = 0,20 ≤ 0,20 lolos; berikutnya 0,25 > 0,20 diblokir
    expect((await run(f.provider)).result.ok).toBe(true);
    expect((await run(f.provider)).result).toMatchObject({ category: "anggaran" });
  });

  it("hanya bulan berjalan + lingkungan ini + bukan mock yang dihitung", async () => {
    setBudget(0.2, 0.05);
    await q("insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at,cost_usd,created_at) values('probe','test','openrouter','m','ok',now(),100, now() - interval '40 days')"); // bulan lalu
    await q("insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at,cost_usd) values('probe','staging','openrouter','m','ok',now(),100)"); // lingkungan lain
    await q("insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at,cost_usd) values('probe','test','mock','m','ok',now(),100)"); // mock
    const f = fake({ cost: 0.01 });
    expect((await run(f.provider)).result.ok).toBe(true);
    expect(await q("select 1 from ai_budget_trips")).toHaveLength(0);
  });

  it("provider mock: tidak dihitung dan tidak pernah memicu batas (bahkan batas sangat kecil)", async () => {
    setBudget(0.01, 0.05);
    const f = fake({ name: "mock", cost: 5 });
    for (let i = 0; i < 5; i++) expect((await run(f.provider)).result.ok).toBe(true);
    expect(await q("select 1 from ai_budget_trips")).toHaveLength(0);
  });

  it("kredit penyedia habis (402 → kredit_habis) = batas tercapai: catatan + kill switch + eskalasi, dan panggilan berikutnya diblokir", async () => {
    const live = await convo();
    const f = fake({ result: () => ({ ok: false, category: "kredit_habis", httpStatus: 402, detail: "kredit habis", latencyMs: 1 }) });
    const r = await run(f.provider);
    expect(r.result).toMatchObject({ ok: false, category: "kredit_habis" });
    expect((await q("select reason, escalated_conversations from ai_budget_trips"))[0]).toEqual({ reason: "kredit_provider_habis", escalated_conversations: 1 });
    expect((await q("select ai_status from conversations where id=$1", [live.id]))[0].ai_status).toBe("off");
    expect((await checkAutomation({ feature: "ai_reply" })).blocked).toBe(true);
    const ok = fake({ cost: 0 });
    expect((await run(ok.provider)).result).toMatchObject({ category: "anggaran" });
    expect(ok.state.calls).toBe(0);
  });
});

describe("@tahap-4 penjaga biaya: tidak menyala kembali sendiri; hanya Super Admin yang menyelesaikan", () => {
  async function tripped() {
    const f = fake({ cost: 0.3 });
    await run(f.provider);
    await run(f.provider);
    return (await q("select id from ai_budget_trips"))[0].id as string;
  }

  it("catatan terbuka memblokir SEMUA panggilan (termasuk bulan baru dan provider mock) sampai diselesaikan manusia", async () => {
    const id = await tripped();
    await q("update ai_budget_trips set created_at = created_at - interval '70 days' where id=$1", [id]).catch(() => undefined); // trigger menolak: identitas tidak berubah
    setBudget(1000, 0.05); // batas dinaikkan pun tidak otomatis melepas
    const after = fake({ cost: 0 });
    expect((await run(after.provider)).result).toMatchObject({ category: "anggaran" });
    expect((await run(fake({ name: "mock" }).provider)).result).toMatchObject({ category: "anggaran" });
    expect(after.state.calls).toBe(0);
    expect((await checkAutomation({ feature: "ai_reply" })).blocked).toBe(true);
  });

  it("Super Admin: lihat → 'sudah dilihat' (idempoten) → selesaikan dengan catatan wajib; kill switch TIDAK dilepas dan AI percakapan TIDAK diaktifkan kembali", async () => {
    const live = await convo();
    const id = await tripped();
    const sa = await makeSuperAdminSession();
    expect((await sa.client.post(`/api/v1/ai-budget-trips/${id}`, { action: "ack" })).status).toBe(200);
    expect((await sa.client.post(`/api/v1/ai-budget-trips/${id}`, { action: "ack" })).status).toBe(200);
    expect((await audit("action='ai_budget.acknowledged'")).length).toBe(1);
    expect((await sa.client.post(`/api/v1/ai-budget-trips/${id}`, { action: "resolve", note: "  " })).status).toBe(400); // catatan wajib
    expect((await q("select resolved_at from ai_budget_trips"))[0].resolved_at).toBeNull();
    setBudget(1000, 0.05); // kredit ditambah / batas dinaikkan lewat konfigurasi
    const res = await sa.client.post(`/api/v1/ai-budget-trips/${id}`, { action: "resolve", note: "kredit ditambah USD 20 oleh pemilik" });
    expect(res.status).toBe(200);
    expect((await sa.client.post(`/api/v1/ai-budget-trips/${id}`, { action: "resolve", note: "ulang lagi ya" })).status).toBe(400); // sekali saja
    expect((await audit("action='ai_budget.resolved'"))[0].metadata).toMatchObject({ killSwitchReleased: false });
    // panggilan AI diizinkan lagi...
    const f = fake({ cost: 0.01 });
    expect((await run(f.provider)).result.ok).toBe(true);
    // ...tetapi kill switch tetap menyala dan percakapan tetap AI Off: hanya manusia yang melepas/mengaktifkan
    expect((await checkAutomation({ channelId: live.channelId, feature: "ai_reply" })).blocked).toBe(true);
    expect((await q("select ai_status from conversations where id=$1", [live.id]))[0].ai_status).toBe("off");
    expect(await getOpenTrip()).toBeNull();
  });

  it("selain Super Admin: ditolak (403) untuk ack/selesaikan; tanpa login 401; kill switch yang sudah menyala tidak ditimpa alasannya oleh pemicu kedua", async () => {
    const id = await tripped();
    const u = await makeUser({ name: "Admin Biasa" });
    const c = await loginFull(u);
    expect((await c.post(`/api/v1/ai-budget-trips/${id}`, { action: "ack" })).status).toBe(403);
    expect((await c.post(`/api/v1/ai-budget-trips/${id}`, { action: "resolve", note: "bukan wewenang saya" })).status).toBe(403);
    expect((await q("select resolved_at, acknowledged_at from ai_budget_trips"))[0]).toEqual({ resolved_at: null, acknowledged_at: null });
    const [before] = await q("select reason, engaged_at from kill_switches where scope_ref='ai_reply'");
    const { tripBudget } = await import("@/modules/ai-agents");
    await tripBudget("kredit_provider_habis"); // catatan terbuka sudah ada → tidak membuat catatan/efek baru
    expect((await q("select reason, engaged_at from kill_switches where scope_ref='ai_reply'"))[0]).toEqual(before);
    expect(await q("select 1 from ai_budget_trips")).toHaveLength(1);
  });

  it("kill switch yang SUDAH dinyalakan manusia tidak ditimpa penjaga: alasan, pelaku, dan waktu pertama tetap; tidak ada audit 'engaged' oleh sistem", async () => {
    const sa = await makeSuperAdminSession();
    expect((await sa.client.put("/api/v1/kill-switch", { scope: { type: "feature", ref: "ai_reply" }, engaged: true, reason: "uji manual oleh pemilik" })).status).toBe(200);
    const [before] = await q("select reason, engaged_by, engaged_at from kill_switches where scope_type='feature' and scope_ref='ai_reply'");
    expect(before.engaged_by).not.toBeNull();
    await tripped();
    const [after] = await q("select reason, engaged_by, engaged_at, engaged from kill_switches where scope_type='feature' and scope_ref='ai_reply'");
    expect(after).toEqual({ ...before, engaged: true });
    expect((await audit("action='kill_switch.engaged' and actor_label='sistem:penjaga-biaya'")).length).toBe(0);
    expect((await audit("action='ai_budget.tripped'")).length).toBe(1); // catatan batas tetap dibuat
  });

  it("catatan kebal ubah di DB: tidak dapat dihapus, kolom identitas tidak berubah, 'selesai'/'dilihat' diisi sekali (TE031)", async () => {
    const id = await tripped();
    const code = async (sql: string) => { try { await ownerQuery(sql, sql.includes("$1") ? [id] : []); return null; } catch (e) { return (e as { code?: string }).code ?? "?"; } };
    expect(await code("delete from ai_budget_trips where id=$1")).toBe("TE031");
    expect(await code("update ai_budget_trips set spent_usd = 0 where id=$1")).toBe("TE031");
    expect(await code("update ai_budget_trips set reason = 'kredit_provider_habis' where id=$1")).toBe("TE031");
    expect(await code("update ai_budget_trips set resolved_at = now(), resolved_by = gen_random_uuid(), resolve_note = 'ok selesai' where id=$1")).toBeNull();
    expect(await code("update ai_budget_trips set resolve_note = 'diganti diam-diam' where id=$1")).toBe("TE031");
    expect(await code("update ai_budget_trips set resolved_at = null, resolved_by = null, resolve_note = null where id=$1")).not.toBeNull(); // tidak dapat dibuka kembali
    // selesai tanpa catatan ditolak CHECK
    expect(await code("insert into ai_budget_trips(environment,reason,spent_usd,limit_usd,resolved_at,resolved_by) values('staging','batas_bulanan',1,20,now(),gen_random_uuid())")).toBe("23514");
    // satu catatan TERBUKA per lingkungan
    await q("insert into ai_budget_trips(environment,reason,spent_usd,limit_usd) values('staging','batas_bulanan',1,20)");
    expect(await code("insert into ai_budget_trips(environment,reason,spent_usd,limit_usd) values('staging','batas_bulanan',2,20)")).toBe("23505");
  });
});

describe("@tahap-4 D-29: batas balasan AI per percakapan per jam (pengaturan organisasi)", () => {
  it("nilai awal 20 (ASUMSI D-29); hanya Super Admin yang mengubah; teraudit sebelum/sesudah; batas nilai 1–1000", async () => {
    expect((await q("select ai_reply_limit_per_hour h from org_settings"))[0].h).toBe(20);
    const sa = await makeSuperAdminSession();
    const u = await loginFull(await makeUser({ name: "Biasa" }));
    expect((await u.patch("/api/v1/org-settings", { aiReplyLimitPerHour: 5 })).status).toBe(403);
    for (const bad of [0, -1, 1001, 2.5]) expect((await sa.client.patch("/api/v1/org-settings", { aiReplyLimitPerHour: bad })).status, String(bad)).toBe(400);
    expect((await sa.client.patch("/api/v1/org-settings", { aiReplyLimitPerHour: 7 })).status).toBe(200);
    expect((await q("select ai_reply_limit_per_hour h from org_settings"))[0].h).toBe(7);
    const [a] = (await audit("action='org_settings.updated'")).slice(-1);
    expect(a.metadata).toMatchObject({ before: { aiReplyLimitPerHour: 20 }, after: { aiReplyLimitPerHour: 7 } });
    expect((await q("select h from (select ai_reply_limit_per_hour h from org_settings) x"))[0].h).toBe(7);
    expect(((await ownerQuery("update org_settings set ai_reply_limit_per_hour = 0").catch((e) => e)) as { code?: string }).code).toBe("23514");
  });

  it("penghitung: hanya balasan AI keluar, tidak gagal, dalam 1 jam terakhir, pada percakapan itu; perubahan batas langsung berlaku", async () => {
    const a = await convo(), b = await convo();
    const put = (conv: string, src: string, dir: string, status: string, agoMin: number) => q(
      "insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at) select $1, channel_id, $2, $3, 'text', 'x', $4, now() - ($5 * interval '1 minute') from conversations where id=$1", [conv, dir, src, status, agoMin]);
    await put(a.id, "ai", "keluar", "diterima_api", 5);
    await put(a.id, "ai", "keluar", "terkirim", 50);
    await put(a.id, "ai", "keluar", "gagal", 5); // tidak dihitung
    await put(a.id, "ai", "keluar", "terkirim", 70); // di luar 1 jam
    await put(a.id, "te_one", "keluar", "terkirim", 5); // balasan manusia, bukan AI
    await put(a.id, "pelanggan", "masuk", "diterima", 5);
    await put(b.id, "ai", "keluar", "terkirim", 5); // percakapan lain
    const { getDb } = await import("@/db/client");
    expect(await evaluateReplyLimit(getDb(), a.id)).toEqual({ exceeded: false, count: 2, limit: 20 });
    await q("update org_settings set ai_reply_limit_per_hour = 2");
    expect(await evaluateReplyLimit(getDb(), a.id)).toEqual({ exceeded: true, count: 2, limit: 2 });
    expect((await evaluateReplyLimit(getDb(), b.id)).exceeded).toBe(false);
    await q("update org_settings set ai_reply_limit_per_hour = 3");
    expect((await evaluateReplyLimit(getDb(), a.id)).exceeded).toBe(false);
  });

  it("DI PIPELINE (titik komit job): balasan ke-(N+1) dalam sejam tidak dikirim → AI Off + eskalasi 'batas_balasan_ai' (teraudit); Meta tidak dipanggil", async () => {
    const w = await inboxWorld({ simulation: true });
    await q("update org_settings set ai_reply_limit_per_hour = 1");
    await inbound({ text: "pesan pertama", ts: secAgo(30) });
    const aiSends = () => mock.sends().filter((s) => (s.json as { text?: { body?: string } } | undefined)?.text?.body === SIM_TEXT);
    expect(aiSends()).toHaveLength(1); // balasan ke-1 lolos
    await inbound({ text: "pesan kedua", ts: secAgo(20) });
    expect(aiSends()).toHaveLength(1); // balasan ke-2 DITAHAN
    const conv = await convId(w.chA.id);
    expect((await q("select ai_status, ai_off_reason from conversations where id=$1", [conv]))[0]).toEqual({ ai_status: "off", ai_off_reason: "eskalasi" });
    const js = await q("select status, status_reason from automation_jobs order by created_at");
    expect(js).toHaveLength(2);
    expect(js[1]).toEqual({ status: "dibatalkan", status_reason: "batas_balasan_ai" });
    expect((await audit("action='conversation.ai_escalated' and object_id=$1", [conv]))[0].metadata).toMatchObject({ reason: "batas_balasan_ai", count: 1, limit: 1 });
    expect((await q("select count(*)::int n from messages where conversation_id=$1 and source='ai' and direction='keluar'", [conv]))[0].n).toBe(1);
    // batas D-29 bukan kill switch: tidak ada kill switch yang menyala
    expect(await q("select 1 from kill_switches where engaged")).toHaveLength(0);
  });
});
