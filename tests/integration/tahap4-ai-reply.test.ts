/**
 * @tahap-4 Pipeline jawaban AI (butir 10, ADR-0022; kontrak inti #4/#6/#7; prompt §11 sepuluh pemeriksaan; prompt §5 pergantian agent; D-38 sapaan).
 * Model = provider TIRUAN yang disuntikkan (tanpa jaringan, tanpa kunci); Meta = mock Graph lokal. Hasil = TERBUKTI SIMULASI.
 * Job dibuat oleh subscriber pesan pelanggan dengan jeda besar (AI_REPLY_DELAY_MS) lalu dijalankan eksplisit oleh tes agar urutan dapat dikendalikan.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { ESCALATION_REASONS, countFailedEscalations, countUnnotifiedEscalations, createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { escalateFromJob, notifyTeamOfEscalation, runAutomationJob, sendIntro, sweepSilentConversations } from "@/modules/automation";
import { dispatchOutbox, resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { CUSTOMER2, PHONE_HOT, convId, enableFlag, inbound, inboxWorld, makeTeam } from "../helpers/inbox";
import { CUSTOMER, secAgo } from "../helpers/whatsapp";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(() => { resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const aiSends = () => mock.sends();
/** Pesan pengantar eskalasi (butir 12) bukan JAWABAN: jawaban = kiriman AI yang bukan teks pengantar bawaan. */
const INTRO_BODIES = new Set(ESCALATION_REASONS.map((r) => renderIntro(r, "Tim Admisi (CONTOH)")));
const bodyOf = (s: { json?: unknown }) => (s.json as { text?: { body: string } }).text?.body ?? ""; // pesan template (notifikasi staf) tidak punya teks
const answerSends = () => aiSends().filter((s) => (s.json as { type?: string }).type !== "template" && !INTRO_BODIES.has(bodyOf(s)));
const AGENT_CONFIG = (team: string, o: Record<string, unknown> = {}) => ({
  skema: "agent-v1", peran: "Admisi (CONTOH)", identitas: "Agen CONTOH", bahasa: "Bahasa Indonesia", nada: "Resmi dan ramah", sapaan: "Bapak/Ibu",
  emoji: { mode: "terbatas", diizinkan: ["😊", "🙏"] }, batasGaya: { maksKalimat: 2, maksKataPerKalimat: 15, maksPertanyaan: 1 },
  instruksi: "Jawab hanya dari sumber yang diizinkan.", eskalasi: [{ alasan: "default", timId: team }], ...o,
});
const URL_PENDAFTARAN = "https://contoh.invalid/daftar-kpk";

/** Agent + versi 1. Sumber hanya boleh ditambah saat versi DRAFT (trigger DB), jadi `publish:false` memberi kesempatan menambah sumber lalu `publishVersion`. */
async function newAgent(team: string, name: string, o: { publish?: boolean } = {}) {
  const id = (await q("insert into ai_agents(name) values($1) returning id", [name]))[0].id as string;
  const v = (await q("insert into ai_agent_versions(agent_id, version_no, config) values($1,1,$2) returning id", [id, JSON.stringify(AGENT_CONFIG(team))]))[0].id as string;
  const a = { id, versionId: v };
  if (o.publish !== false) await publishVersion(a);
  return a;
}
const publishVersion = (a: { versionId: string }) => ownerQuery("update ai_agent_versions set status='terbit', published_by=$2, published_at=now() where id=$1", [a.versionId, randomUUID()]);
async function place(channelId: string, agentId: string, assignedAgoMin = 60) {
  return (await q("insert into ai_channel_agents(channel_id, agent_id, assigned_at) values($1,$2, now() - ($3 * interval '1 minute')) returning id", [channelId, agentId, assignedAgoMin]))[0].id as string;
}
async function addCard(agent: { id: string; versionId: string }, code: string, o: { optIn?: boolean; status?: string } = {}) {
  const c = (await q("insert into program_cards(code) values($1) returning id", [code]))[0].id as string;
  await ownerQuery("insert into program_card_versions(program_card_id, version_no, name, category, mode, location, requirements) values($1,1,$2,'Pelatihan','online','Zoom','KTP')", [c, `Program ${code}`]);
  await ownerQuery("update program_card_versions set status='terbit', published_by=$2, published_at=now() where program_card_id=$1", [c, randomUUID()]);
  await ownerQuery("update program_cards set status = $2 where id = $1", [c, o.status ?? "aktif"]);
  await ownerQuery("insert into program_card_codes(program_card_id, kode) values($1,$2)", [c, code]);
  if (o.optIn !== false) await ownerQuery("insert into program_card_agents(program_card_id, agent_id) values($1,$2)", [c, agent.id]);
  await ownerQuery("insert into ai_agent_version_sources(version_id, program_card_id) values($1,$2)", [agent.versionId, c]);
  return c;
}
/** Mengubah baris jadwal TERBIT: kembali ke draft, ubah, terbitkan ulang (pola resmi trigger `te_batch_guard`). */
async function reviseBatch(setSql: string) {
  await ownerQuery("update program_batches set publish_status='draft', published_by=null, published_at=null, version = version + 1");
  await ownerQuery(`update program_batches set ${setSql}, version = version + 1`);
  await ownerQuery("update program_batches set publish_status='terbit', published_by=$1, published_at=now(), version = version + 1", [randomUUID()]);
}
async function addBatch(kode: string, o: { cutoffDays?: number; url?: string | null; batch?: string } = {}) {
  const days = o.cutoffDays ?? 10;
  await ownerQuery(
    `insert into program_batches(kode, batch_code, program, skema, kota, manual_status, cutoff_at, training_dates, registration_url, price_text, internal_note, publish_status, published_by, published_at)
     values($1,$2,'Program contoh','Skema contoh','Bandung','buka', now() + ($3 * interval '1 day'), '20-22 Jan 2099', $4, 'Rp9.999.999', 'CATATAN-INTERNAL-RAHASIA', 'terbit', $5, now())`,
    [kode, o.batch ?? "B-1", days, o.url === undefined ? URL_PENDAFTARAN : o.url, randomUUID()]);
}
async function addKnowledge(agent: { id: string; versionId: string }, title: string, text: string, o: { optIn?: boolean; scope?: "shared" | "agent"; owner?: string } = {}) {
  const scope = o.scope ?? "shared";
  const s = (await q("insert into knowledge_sources(title, scope, owner_agent_id, kind, status) values($1,$2,$3,'teks','draft') returning id", [title, scope, scope === "agent" ? (o.owner ?? agent.id) : null]))[0].id as string;
  await ownerQuery("insert into knowledge_source_versions(source_id, version_no, content_text) values($1,1,$2)", [s, text]);
  await ownerQuery("update knowledge_source_versions set status='terbit', published_by=$2, published_at=now() where source_id=$1", [s, randomUUID()]);
  await ownerQuery("update knowledge_sources set status='aktif' where id=$1", [s]);
  if (scope === "shared" && o.optIn !== false) await ownerQuery("insert into knowledge_source_agents(source_id, agent_id) values($1,$2)", [s, agent.id]);
  await ownerQuery("insert into ai_agent_version_sources(version_id, knowledge_source_id) values($1,$2)", [agent.versionId, s]);
  return s;
}

async function world(extra?: (agent: { id: string; versionId: string }, team: string) => Promise<void>) {
  await enableFlag("ai_answers");
  const w = await inboxWorld();
  const team = await makeTeam("Tim Admisi (CONTOH)", { channelIds: [w.chA.id] });
  const agent = await newAgent(team, "Chelsea CONTOH", { publish: false });
  await addCard(agent, "KPK-CONTOH");
  await addBatch("KPK-CONTOH");
  await addKnowledge(agent, "Panduan CONTOH", "Pelatihan KPK-CONTOH berlangsung online melalui Zoom dan memberikan sertifikat kompetensi.");
  if (extra) await extra(agent, team);
  await publishVersion(agent);
  const placementId = await place(w.chA.id, agent.id);
  return { w, team, agent, placementId };
}
type World = Awaited<ReturnType<typeof world>>;

/** Pesan pelanggan masuk → subscriber membuat job `ai_reply` (jeda besar: belum berjalan). Mengembalikan id percakapan dan job terbaru. */
async function ask(w: World, text: string, o: { ts?: string } = {}) {
  await inbound({ text, ts: o.ts });
  const conv = await convId(w.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string | undefined;
  return { conv, job };
}
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
const jobRow = async (id: string) => (await q("select status, status_reason from automation_jobs where id=$1", [id]))[0];

const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
const eskalasi = (alasan: string, ringkasan = "ringkasan uji") => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan }));
/** Provider penangkap: mencatat semua permintaan; `respond` menentukan jawaban. */
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult | Promise<CompletionResult>) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const run = (jobId: string, provider: AiProvider) => runAutomationJob(jobId, { provider });
const escalations = (conv: string) => q("select metadata from audit_log where action='conversation.ai_escalated' and object_id=$1 and actor_label='sistem:ai-jawab' order by id", [conv]);
const aiState = async (conv: string) => (await q("select ai_status, ai_off_reason, ai_version from conversations where id=$1", [conv]))[0];

describe("@tahap-4 pipeline jawab: alur utama dan jejak", () => {
  it("pesan pelanggan → job → konteks dari sumber terizin → jawaban terkirim lewat titik komit; ai_runs mencatat agent, versi, sumber; audit memuat pemeriksaan yang lolos", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    expect(job).toBeTruthy();
    expect((await jobRow(job!)).status).toBe("menunggu"); // jeda besar: belum berjalan
    const p = prov(() => jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom. Boleh saya tahu nama dan kota asal Bapak/Ibu?"));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "selesai" });
    expect(p.seen).toHaveLength(1);
    expect(aiSends()).toHaveLength(1);
    expect((aiSends()[0]!.json as { text: { body: string } }).text.body).toContain("berlangsung online");
    expect((await q("select source, direction, status from messages where conversation_id=$1 and direction='keluar'", [conv]))).toEqual([{ source: "ai", direction: "keluar", status: expect.stringMatching(/diterima_api|terkirim|diterima|dibaca|diproses/) }]);
    const [r] = await q("select purpose, agent_id, agent_version_id, source_versions, status from ai_runs order by created_at desc limit 1");
    expect(r).toMatchObject({ purpose: "jawab", agent_id: x.agent.id, agent_version_id: x.agent.versionId, status: "ok" });
    expect((r.source_versions as Array<{ tipe: string }>).map((s) => s.tipe).sort()).toEqual(["kartu", "knowledge"]);
    const [a] = await q("select metadata from audit_log where action='ai_reply.committed' and object_id=$1", [job]);
    expect(a.metadata).toMatchObject({ agentId: x.agent.id, agentVersionId: x.agent.versionId, validasi: "lolos" });
    expect(a.metadata.checks).toEqual(["ai_aktif", "channel_agent_aktif", "agent_ditetapkan", "kill_switch", "pesan_layak", "admin_belum_ambil_alih", "jendela_terbuka", "penerima_uji", "batas_balasan"]);
  });

  it("flag `ai_answers` mati (bawaan): tidak ada job dibuat dan tidak ada jawaban; tanpa penempatan agent: tidak ada job", async () => {
    const x = await world();
    await ownerQuery("delete from feature_flag_overrides where key='ai_answers'");
    expect((await ask(x, "halo")).job).toBeUndefined();
    await enableFlag("ai_answers");
    await ownerQuery("update ai_channel_agents set ended_at = now() where id = $1", [x.placementId]);
    expect((await ask(x, "halo lagi", { ts: secAgo(2) })).job).toBeUndefined();
    expect(answerSends()).toHaveLength(0);
  });

  it("sapaan D-38: instruksi menanyakan nama+kota dan default 'Bapak/Ibu'; nama/kota yang DIKETIK pelanggan ikut ke model; nama profil WhatsApp dan nomor TIDAK; telepon yang diketik disamarkan", async () => {
    const x = await world();
    await inbound({ text: "Nama saya Budi, dari Bandung. HP saya 0812-3456-7890", name: "NAMA-PROFIL-WA-RAHASIA" }); // guard-operational:allow-g3 — nomor karangan uji penyamaran
    const conv = await convId(x.w.chA.id);
    const job = (await q("select id from automation_jobs where conversation_id=$1", [conv]))[0].id as string;
    const p = prov(() => jawab("Terima kasih Pak Budi."));
    await fast(job);
    await run(job, p.provider);
    const sent = JSON.stringify(p.seen[0]);
    const system = p.seen[0]!.messages[0]!.content;
    expect(system).toContain('sapaan bawaan "Bapak/Ibu"');
    expect(system).toContain("tanyakan keduanya dengan sopan dalam SATU pertanyaan");
    expect(sent).toContain("Budi");
    expect(sent).toContain("Bandung");
    expect(sent).toContain("[NOMOR_TELEPON]");
    expect(sent).not.toContain("0812");
    expect(sent).not.toContain("NAMA-PROFIL-WA-RAHASIA");
    expect(sent).not.toContain(CUSTOMER);
  });
});

describe("@tahap-4 pipeline jawab: penyaringan sumber SEBELUM model (prompt §9, akses dua arah)", () => {
  it("hanya sumber yang dipilih versi agent DAN mengizinkan agent; kartu diarsipkan/tanpa izin, knowledge agent lain, dan jadwal tertutup tidak masuk; harga, tautan, dan catatan internal tidak pernah dikirim ke model", async () => {
    const x = await world(async (agent, team) => {
      await addCard(agent, "TANPA-IZIN", { optIn: false });
      await addCard(agent, "ARSIP-CONTOH", { status: "diarsipkan" });
      await addBatch("KPK-CONTOH", { batch: "B-LEWAT", cutoffDays: -2 });
      const other = await newAgent(team, "Agent Uji Kedua", { publish: false });
      await addKnowledge(other, "Rahasia Agent Lain", "RAHASIA-KHUSUS-AGENT-LAIN pelatihan KPK-CONTOH", { scope: "agent", owner: other.id });
      await publishVersion(other);
      await addKnowledge(agent, "Shared Tanpa Izin", "RAHASIA-SHARED-TANPA-IZIN pelatihan KPK-CONTOH", { optIn: false });
    });
    const { job } = await ask(x, "pelatihan KPK-CONTOH");
    const p = prov(() => jawab("Boleh."));
    await fast(job!);
    await run(job!, p.provider);
    const all = JSON.stringify(p.seen);
    expect(all).toContain("KPK-CONTOH");
    expect(all).toContain("Panduan CONTOH");
    for (const bad of ["TANPA-IZIN", "ARSIP-CONTOH", "B-LEWAT", "RAHASIA-KHUSUS-AGENT-LAIN", "RAHASIA-SHARED-TANPA-IZIN", "contoh.invalid", "CATATAN-INTERNAL-RAHASIA"]) expect(all, bad).not.toContain(bad);
    expect(all).toContain("investasi Rp9.999.999"); // butir 11: harga baris TERBUKA ikut (penjaga mencocokkan persis); tautan tidak
    expect(all).toContain("kode_batch B-1"); // jadwal terbuka efektif ada
  });
});

describe("@tahap-4 pipeline jawab: tautan hanya dari kode (ADR-0011 §4)", () => {
  it("proyeksi jadwal untuk model TIDAK memuat bidang tautan, catatan internal, atau kuota (bukan sekadar tidak dicetak); harga baris terbuka ikut (butir 11)", async () => {
    const x = await world();
    const { loadAgentRuntime, loadOfferable } = await import("@/modules/automation/ai-context");
    const rt = await loadAgentRuntime(x.agent.id);
    const offer = await loadOfferable(rt!, new Date());
    expect(offer.length).toBeGreaterThan(0);
    for (const b of offer) {
      expect(Object.keys(b)).not.toContain("linkPendaftaran");
      expect(JSON.stringify(b)).not.toMatch(/contoh\.invalid|CATATAN-INTERNAL/);
      expect(Object.keys(b)).not.toContain("kuota");
      expect(b.investasi).toBe("Rp9.999.999");
    }
  });
  it("jadwal layak + model meminta tautan → URL dari BARIS JADWAL disisipkan kode (bukan model); URL buatan model ditolak", async () => {
    const x = await world();
    const { job } = await ask(x, "Saya mau daftar KPK-CONTOH");
    const p = prov(() => jawab("Silakan daftar melalui tautan berikut.", { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true }));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "selesai" });
    expect((aiSends()[0]!.json as { text: { body: string } }).text.body).toBe(`Silakan daftar melalui tautan berikut.\nLink pendaftaran: ${URL_PENDAFTARAN}`);
    const x2 = await world().catch(() => null); void x2;
  });
  it("URL tulisan model (bukan tautan baris jadwal) → ditahan (validasi:url_tidak_sesuai), AI Off 'eskalasi', tidak ada pesan terkirim", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "link daftar?");
    const p = prov(() => jawab("Daftar di https://palsu.example/daftar ya."));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "ditahan", reason: "validasi:url_tidak_sesuai" });
    expect(answerSends()).toHaveLength(0);
    expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect((await escalations(conv)).map((e) => e.metadata.reason)).toEqual(["validasi:url_tidak_sesuai"]);
  });
  it("jadwal tidak layak (cut-off lewat) / program tidak diizinkan / tautan tanpa program → tidak ada tautan, ditahan + AI Off", async () => {
    for (const [label, setup, resp, reason] of [
      ["cut-off lewat", async () => { await reviseBatch("cutoff_at = now() - interval '1 hour'"); }, jawab("Silakan.", { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true }), "tautan:jadwal_tidak_layak"],
      ["URL kosong", async () => { await reviseBatch("registration_url = null"); }, jawab("Silakan.", { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true }), "tautan:jadwal_tidak_layak"],
      ["program asing", async () => undefined, jawab("Silakan.", { program: "PROGRAM-LAIN", kode_batch: "B-1", sertakan_tautan: true }), "tautan:program_tidak_diizinkan"],
      ["tanpa program", async () => undefined, jawab("Silakan.", { sertakan_tautan: true }), "tautan:program_tidak_diizinkan"],
    ] as const) {
      await resetDb(); mock.reset();
      const x = await world();
      await (setup as () => Promise<void>)();
      const { conv, job } = await ask(x, "daftar KPK-CONTOH");
      const p = prov(() => resp);
      await fast(job!);
      expect(await run(job!, p.provider), label).toMatchObject({ status: "ditahan", reason });
      expect(answerSends(), label).toHaveLength(0);
      expect((await aiState(conv)).ai_status, label).toBe("off");
    }
  });
});

describe("@tahap-4 pipeline jawab: sepuluh pemeriksaan (prompt §11) — gagal satu ⇒ TIDAK kirim", () => {
  const stops = async (setup: (x: World, conv: string, job: string) => Promise<void>, reason: string, o: { modelCalls?: number; text?: string } = {}) => {
    const x = await world();
    const { conv, job } = await ask(x, o.text ?? "tanya program");
    await setup(x, conv, job!);
    const p = prov(() => jawab("Baik."));
    await fast(job!);
    const r = await run(job!, p.provider);
    expect(r, reason).toMatchObject({ status: "dibatalkan", reason });
    expect(answerSends(), reason).toHaveLength(0);
    expect(p.seen.length, `${reason}: panggilan model`).toBe(o.modelCalls ?? 0); // gagal SEBELUM model ⇒ biaya tidak keluar
    expect((await q("select count(*)::int n from messages where conversation_id=$1 and source='ai'", [conv]))[0].n).toBe(0);
    return { x, conv, job: job!, p };
  };

  it("#1 AI Off (pengambilalihan) sebelum job berjalan → dibatalkan, model tidak dipanggil", async () => {
    await stops(async (_x, conv) => { await ownerQuery("update conversations set ai_status='off', ai_off_reason='admin_mengambil_alih', ai_version = ai_version + 1 where id=$1", [conv]); }, "ai_off");
  });
  it("#1 status AI berubah (Off lalu Aktif lagi) → versi beda → job lama dibatalkan", async () => {
    await stops(async (_x, conv) => { await ownerQuery("update conversations set ai_version = ai_version + 2, ai_boundary_at = now() - interval '1 second' where id=$1", [conv]); }, "versi_berubah");
  });
  it("#2 channel diarsipkan → dibatalkan; agent terbit ulang (versi baru) → hasil agent lama tidak dikirim", async () => {
    await stops(async (x) => { await ownerQuery("update channels set archived_at = now() where id=$1", [x.w.chA.id]); }, "channel_tidak_aktif");
    await resetDb(); mock.reset();
    await stops(async (x) => {
      await ownerQuery("update ai_agent_versions set status='diganti' where id=$1", [x.agent.versionId]);
      const v2 = (await q("insert into ai_agent_versions(agent_id, version_no, config) values($1,2,$2) returning id", [x.agent.id, JSON.stringify(AGENT_CONFIG(x.team))]))[0].id as string;
      await ownerQuery("update ai_agent_versions set status='terbit', published_by=$2, published_at=now() where id=$1", [v2, randomUUID()]);
    }, "versi_agent_berubah");
  });
  it("#3 agent diganti pada channel (penempatan berakhir + agent lain) → job agent lama dibatalkan; pesan sebelum penempatan tidak memicu job", async () => {
    const r = await stops(async (x) => {
      await ownerQuery("update ai_channel_agents set ended_at = now() where id=$1", [x.placementId]);
      const other = await newAgent(x.team, "Agent Pengganti");
      await place(x.w.chA.id, other.id, 0);
    }, "agent_diganti");
    // pesan lama (sebelum penempatan baru) tidak dijawab agent baru: pesan baru HARUS datang setelah penempatan
    const { createAiReplyJob } = await import("@/modules/automation");
    const old = (await q("select id from messages where conversation_id=$1 and direction='masuk' limit 1", [r.conv]))[0].id as string;
    expect(await createAiReplyJob(r.conv, old)).toMatchObject({ jobId: null, reason: "sebelum_penempatan" });
  });
  it("#4 kill switch pada keempat tingkat (global, channel, fitur, chat) → dibatalkan sebelum model", async () => {
    const sets: Array<[string, (x: World, conv: string) => string[]]> = [
      ["global", () => ["global", ""]], ["channel", (x) => ["channel", x.w.chA.id]], ["feature", () => ["feature", "ai_reply"]], ["chat", (_x, conv) => ["chat", conv]],
    ];
    for (const [label, ref] of sets) {
      await resetDb(); mock.reset();
      const x = await world();
      const { conv, job } = await ask(x, "tanya program");
      const [t, r] = ref(x, conv);
      await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values($1,$2,true,'uji',now())", [t, r]);
      const p = prov(() => jawab("Baik."));
      await fast(job!);
      expect(await run(job!, p.provider), label).toMatchObject({ status: "dibatalkan", reason: label === "global" ? "kill_switch:global" : `kill_switch:${t}:${r}` });
      expect(p.seen, label).toHaveLength(0);
      expect(answerSends(), label).toHaveLength(0);
    }
  });
  it("#5 pesan history / sebelum batas aktivasi tidak memicu job; pesan yang sudah dijawab tidak dijawab lagi", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "halo");
    const old = (await q("select id from messages where conversation_id=$1 and direction='masuk' limit 1", [conv]))[0].id as string;
    const { createAiReplyJob } = await import("@/modules/automation");
    const hist = (await q("insert into messages(conversation_id, channel_id, direction, source, type, body, is_history, provider_ts) select $1, channel_id, 'masuk','history','text','pesan lama dari riwayat', true, now() - interval '2 hours' from conversations where id=$1 returning id", [conv]))[0].id as string;
    expect(await createAiReplyJob(conv, hist)).toMatchObject({ jobId: null, reason: "history" });
    expect(await createAiReplyJob(conv, old)).toMatchObject({ jobId: null, reason: "sudah_ada" }); // idempoten: UNIQUE(kind, pesan)
    await ownerQuery("update conversations set ai_boundary_at = now() + interval '1 hour' where id=$1", [conv]);
    expect(await createAiReplyJob(conv, old)).toMatchObject({ jobId: null, reason: "sebelum_batas" });
    await ownerQuery("update conversations set ai_boundary_at = null where id=$1", [conv]);
    // sudah dijawab (AI) setelah pesan pemicu → job tidak menjawab lagi
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status) select $1, channel_id, 'keluar','ai','text','sudah dijawab','terkirim' from conversations where id=$1", [conv]);
    const p = prov(() => jawab("Baik."));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "sudah_dijawab" });
    expect(p.seen).toHaveLength(0);
  });
  it("#2 agent diterbitkan ulang SAAT model menjawab → hasil versi lama tidak dikirim (pemeriksaan diulang di titik komit; model dipanggil sekali)", async () => {
    const x = await world();
    const { job } = await ask(x, "tanya program");
    const p = prov(async () => {
      await ownerQuery("update ai_agent_versions set status='diganti' where id=$1", [x.agent.versionId]);
      const v2 = (await q("insert into ai_agent_versions(agent_id, version_no, config) values($1,2,$2) returning id", [x.agent.id, JSON.stringify(AGENT_CONFIG(x.team))]))[0].id as string;
      await ownerQuery("update ai_agent_versions set status='terbit', published_by=$2, published_at=now() where id=$1", [v2, randomUUID()]);
      return jawab("Jawaban versi lama.");
    });
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "versi_agent_berubah" });
    expect(p.seen).toHaveLength(1);
    expect(answerSends()).toHaveLength(0);
  });
  it("#5 kelayakan pesan diperiksa saat job berjalan: batas aktivasi AI bergeser melewati pesan (versi status sama) → dibatalkan 'tidak_layak:sebelum_batas' sebelum model", async () => {
    await stops(async (_x, conv) => { await ownerQuery("update conversations set ai_boundary_at = now() + interval '1 hour' where id=$1", [conv]); }, "tidak_layak:sebelum_batas");
  });
  it("#5 pesan pemicu berubah menjadi bukan pesan pelanggan layak (history) saat job berjalan → dibatalkan sebelum model", async () => {
    await stops(async (_x, conv) => { await ownerQuery("update messages set source='history', is_history=true where conversation_id=$1 and direction='masuk'", [conv]); }, "tidak_layak:history");
  });
  it("#5 umur pesan (ADR-0029, G3I-06) diperiksa saat job berjalan: pesan pemicu berusia 11 menit terhadap jam → dibatalkan 'tidak_layak:terlalu_lama' SEBELUM model, ditandai tinjau, tanpa percobaan ulang", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "tanya program");
    await ownerQuery("update messages set provider_ts = now() - interval '11 minutes' where conversation_id=$1 and direction='masuk'", [conv]);
    const p = prov(() => jawab("Seharusnya tidak dikirim."));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "tidak_layak:terlalu_lama" });
    expect(p.seen).toHaveLength(0);
    expect(answerSends()).toHaveLength(0);
    expect((await q("select review_flag, ai_status from conversations where id=$1", [conv]))[0]).toEqual({ review_flag: "pesan_terlambat", ai_status: "aktif" });
    expect(await run(job!, p.provider)).toMatchObject({ status: "tidak_diklaim" });
    expect(p.seen).toHaveLength(0);
  });
  it("#5 TITIK KOMIT (ADR-0029): pesan masih segar saat model dipanggil, jam melewati 10 menit SAAT model menjawab → jawaban ditahan di titik komit (tidak terkirim, model dipanggil sekali, tanpa retry), ditandai tinjau", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "tanya program");
    let offsetMs = 0;
    const clock = () => new Date(Date.now() + offsetMs);
    const p = prov(async () => { offsetMs = 11 * 60_000; return jawab("Jawaban yang terlambat."); }); // model "lambat": 11 menit berlalu
    await fast(job!);
    expect(await runAutomationJob(job!, { provider: p.provider, now: clock })).toMatchObject({ status: "dibatalkan", reason: "tidak_layak:terlalu_lama" });
    expect(p.seen).toHaveLength(1);
    expect(answerSends()).toHaveLength(0);
    expect((await q("select review_flag from conversations where id=$1", [conv]))[0]!.review_flag).toBe("pesan_terlambat");
    expect(await runAutomationJob(job!, { provider: p.provider, now: clock })).toMatchObject({ status: "tidak_diklaim" });
    expect(p.seen).toHaveLength(1);
  });
  it("kontrol ADR-0029: tepat di bawah batas (9 menit 50 detik saat komit) → jawaban tetap terkirim", async () => {
    const x = await world();
    const { job } = await ask(x, "tanya program");
    let offsetMs = 0;
    const clock = () => new Date(Date.now() + offsetMs);
    const p = prov(async () => { offsetMs = 9 * 60_000 + 50_000; return jawab("Jawaban tepat waktu."); });
    await fast(job!);
    expect(await runAutomationJob(job!, { provider: p.provider, now: clock })).toMatchObject({ status: "selesai" });
    expect(answerSends()).toHaveLength(1);
  });
  it("#6 admin sudah membalas setelah pesan pemicu → dibatalkan sebelum model", async () => {
    await stops(async (_x, conv) => { await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status) select $1, channel_id, 'keluar','te_one','text','balasan admin','terkirim' from conversations where id=$1", [conv]); }, "admin_sudah_membalas");
  });
  it("#6 admin mengambil alih SAAT model sedang menjawab → hasil AI ditahan di titik komit (tidak terkirim); model dipanggil sekali", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "tanya program");
    const p = prov(async () => { await ownerQuery("update conversations set ai_status='off', ai_off_reason='admin_mengambil_alih', ai_version = ai_version + 1 where id=$1", [conv]); return jawab("Jawaban terlambat."); });
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "ai_off" });
    expect(p.seen).toHaveLength(1);
    expect(answerSends()).toHaveLength(0);
    expect((await q("select count(*)::int n from messages where conversation_id=$1 and source='ai'", [conv]))[0].n).toBe(0);
  });
  it("#7 jendela layanan tertutup → dibatalkan sebelum model", async () => {
    await stops(async (_x, conv) => { await ownerQuery("update conversations set last_customer_message_at = now() - interval '25 hours' where id=$1", [conv]); }, "jendela_tertutup");
  });
  it("#8 penerima di luar daftar uji → dibatalkan sebelum model", async () => {
    await stops(async () => { await ownerQuery("delete from test_recipients"); }, "penerima_di_luar_daftar_uji");
  });
  it("#9 jawaban melanggar gaya/aturan → ditahan + AI Off 'eskalasi' (tidak dikirim): terlalu banyak kalimat, kalimat panjang, banyak pertanyaan, emoji tak diizinkan, harga, telepon, janji waktu, teks internal", async () => {
    const bad: Array<[string, string]> = [
      ["Satu. Dua. Tiga.", "validasi:terlalu_banyak_kalimat"],
      [`${"kata ".repeat(16).trim()}.`, "validasi:kalimat_terlalu_panjang"],
      ["Siapa nama Anda? Dari kota mana?", "validasi:terlalu_banyak_pertanyaan"],
      ["Baik 🚀", "validasi:emoji_tidak_diizinkan"],
      ["Biayanya Rp 2 juta.", "validasi:nominal_tidak_sesuai"],
      ["Hubungi 0811 2222 3333.", "validasi:data_pribadi"], // guard-operational:allow-g3 — nomor karangan
      ["Kami hubungi dalam 2 jam.", "validasi:janji_waktu"],
      ["Status WAITLIST untuk Anda.", "validasi:teks_internal"],
      ["", "keluaran_tidak_valid:bukan_json"],
      ["{ rusak }", "keluaran_tidak_valid:json_rusak"],
      ['{"keputusan":"jawab"}', "keluaran_tidak_valid:skema_tidak_sesuai"],
    ];
    for (const [text, reason] of bad) {
      await resetDb(); mock.reset();
      const x = await world();
      const { conv, job } = await ask(x, "halo");
      const mentah = text === "" ? "bukan json sama sekali {" : text.startsWith("{") ? text : null;
      const p = prov(() => (mentah !== null ? ok(mentah) : jawab(text)));
      await fast(job!);
      const r = await run(job!, p.provider);
      expect(r, text).toMatchObject({ status: "ditahan", reason });
      expect(answerSends(), text).toHaveLength(0);
      expect(await aiState(conv), text).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    }
  });
  it("#9 jawaban yang sah (gaya sesuai, emoji diizinkan) → terkirim", async () => {
    const x = await world();
    const { job } = await ask(x, "halo");
    const p = prov(() => jawab("Halo Bapak/Ibu 😊 Boleh saya tahu nama dan kota asal Anda?"));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "selesai" });
    expect(aiSends()).toHaveLength(1);
  });
  it("#10 catatan batas biaya terbuka → model tidak dipanggil; batas tercapai saat panggilan → dibatalkan 'batas_biaya', provider tidak dipanggil, AI berhenti (penjaga butir 8)", async () => {
    const x = await world();
    const { job } = await ask(x, "halo");
    await ownerQuery("insert into ai_budget_trips(environment, reason, spent_usd, limit_usd) values('test','batas_bulanan',20,20)");
    const p = prov(() => jawab("Baik."));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "batas_biaya" });
    expect(p.seen).toHaveLength(0);
    // batas bulanan tercapai (provider berbiaya) → runCompletion memblokir sebelum provider
    await resetDb(); mock.reset(); process.env.AI_MONTHLY_BUDGET_USD = "0.05"; process.env.AI_UNKNOWN_RUN_COST_USD = "0.05"; resetEnvCacheForTests();
    const y = await world();
    const a = await ask(y, "halo");
    await ownerQuery("insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at,cost_usd) values('jawab','test','openrouter','m','ok',now(),0.05)");
    let calls = 0;
    const paid: AiProvider = { name: "openrouter", complete: async () => { calls++; return jawab("Baik."); } };
    await fast(a.job!);
    expect(await run(a.job!, paid)).toMatchObject({ status: "dibatalkan", reason: "batas_biaya" });
    expect(calls).toBe(0);
    expect(answerSends()).toHaveLength(0);
    expect((await q("select reason from ai_budget_trips"))[0].reason).toBe("batas_bulanan");
  });
  it("D-29: batas balasan AI per jam tercapai → ditahan 'batas_balasan_ai', AI Off 'eskalasi', model tidak dipanggil", async () => {
    const x = await world();
    await ownerQuery("update org_settings set ai_reply_limit_per_hour = 1");
    const { conv, job } = await ask(x, "halo");
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at) select $1, channel_id, 'keluar','ai','text','balasan sebelumnya','terkirim', now() - interval '5 minutes' from conversations where id=$1", [conv]);
    await ownerQuery("update messages set received_at = now() - interval '10 minutes' where conversation_id=$1 and direction='masuk'", [conv]);
    const p = prov(() => jawab("Baik."));
    await fast(job!);
    // pesan pelanggan lebih lama daripada balasan sebelumnya ⇒ "sudah_dijawab" lebih dulu; ubah urutan: balasan lama (di luar pesan pemicu)
    await ownerQuery("update messages set received_at = now() - interval '20 minutes' where conversation_id=$1 and direction='keluar'", [conv]);
    expect(await run(job!, p.provider)).toMatchObject({ status: "ditahan", reason: "batas_balasan_ai" });
    expect(p.seen).toHaveLength(0);
    expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect((await escalations(conv))[0].metadata.reason).toBe("batas_balasan_ai");
  });
});

describe("@tahap-4 pipeline jawab: tengah jalan, eskalasi model, galat model, urutan", () => {
  it("kill switch dinyalakan SAAT model menjawab → dibatalkan di titik komit (pemeriksaan diulang); agent diganti saat model menjawab → hasil agent lama tidak dikirim", async () => {
    const x = await world();
    const a = await ask(x, "halo");
    const p = prov(async () => { await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values('feature','ai_reply',true,'uji',now())"); return jawab("Baik."); });
    await fast(a.job!);
    expect(await run(a.job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "kill_switch:feature:ai_reply" });
    expect(p.seen).toHaveLength(1);
    expect(answerSends()).toHaveLength(0);
    await resetDb(); mock.reset();
    const y = await world();
    const b = await ask(y, "halo");
    const p2 = prov(async () => {
      await ownerQuery("update ai_channel_agents set ended_at = now() where id=$1", [y.placementId]);
      const other = await newAgent(y.team, "Agent Pengganti"); await place(y.w.chA.id, other.id, 0);
      return jawab("Jawaban agent lama.");
    });
    await fast(b.job!);
    expect(await run(b.job!, p2.provider)).toMatchObject({ status: "dibatalkan", reason: "agent_diganti" });
    expect(answerSends()).toHaveLength(0);
  });
  it("model memutuskan eskalasi (alasan dikenal/tidak dikenal) → tidak ada pesan, AI Off 'eskalasi', alasan + ringkasan tercatat (routing/notifikasi/pengantar = butir 12)", async () => {
    // G4I-05 (ADR-0042 §4): kasus `alasan_ngawur` dulu memakai kalimat permintaan manusia dan mengharapkan `default`; kini KODE menaikkan alasan lemah itu menjadi `minta_manusia` (itu perilaku baru yang diminta G4I-05, diuji
    // di tahap4-g4i-05-penanda-eskalasi). Cakupan lama "alasan tidak dikenal → default" dipertahankan dengan kalimat tanpa penanda; asersi (`default`, AI Off, audit, ringkasan) TIDAK diubah.
    for (const [alasan, want, teks] of [["minta_manusia", "eskalasi_model:minta_manusia", "saya mau bicara dengan manusia"], ["alasan_ngawur", "eskalasi_model:default", "ada pelatihan di luar kota atau tidak ya"]] as const) {
      await resetDb(); mock.reset();
      const x = await world();
      const { conv, job } = await ask(x, teks);
      const p = prov(() => eskalasi(alasan, "Pelanggan Budi dari Hotel Uji minta manusia"));
      await fast(job!);
      expect(await run(job!, p.provider), alasan).toMatchObject({ status: "ditahan", reason: want });
      expect(answerSends()).toHaveLength(0);
      expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
      expect((await escalations(conv))[0].metadata).toMatchObject({ reason: want });
      // audit P-4: ringkasan (isi percakapan pelanggan) TIDAK boleh masuk audit; ia hanya ada di ai_escalations.summary (dilindungi izin)
      const allAudit = JSON.stringify(await q("select metadata from audit_log where object_id=$1 or (metadata->>'conversationId') = $1", [conv]));
      expect(allAudit).not.toMatch(/Budi|Hotel Uji|ringkasan/);
      expect((await escRows(conv))[0].summary.catatan).toContain("Pelanggan Budi dari Hotel Uji minta manusia");
    }
  });
  it("galat model (timeout/penyedia) → TANPA percobaan ulang buta (1 panggilan), ditahan + AI Off; jawaban tidak dikirim", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "halo");
    const p = prov(() => ({ ok: false, category: "timeout", httpStatus: null, detail: "waktu habis", latencyMs: 1 }));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "ditahan", reason: "galat_model:timeout" });
    expect(p.seen).toHaveLength(1);
    expect(await aiState(conv)).toMatchObject({ ai_status: "off" });
    // job yang sudah ditahan tidak dijalankan ulang
    expect(await run(job!, p.provider)).toMatchObject({ status: "tidak_diklaim" });
    expect(p.seen).toHaveLength(1);
  });
  it("BERURUTAN per percakapan: job lebih akhir tidak diklaim selagi yang awal belum selesai; pesan lebih baru menggantikan job lama (satu jawaban, dengan seluruh konteks)", async () => {
    const x = await world();
    const a = await ask(x, "pesan pertama", { ts: secAgo(30) });
    const b = await ask(x, "pesan kedua menyusul", { ts: secAgo(20) });
    expect(a.job).not.toBe(b.job);
    const p = prov((req) => jawab(`Dijawab dengan ${req.messages.filter((m) => m.role === "user").length} pesan pelanggan.`));
    await fast(a.job!); await fast(b.job!);
    expect(await run(b.job!, p.provider)).toMatchObject({ status: "tidak_diklaim" }); // job awal masih menunggu
    expect(await run(a.job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "digantikan_pesan_baru" });
    expect(await run(b.job!, p.provider)).toMatchObject({ status: "selesai" });
    expect(p.seen).toHaveLength(1);
    expect(aiSends()).toHaveLength(1);
    expect((aiSends()[0]!.json as { text: { body: string } }).text.body).toContain("2 pesan pelanggan");
  });
  it("dua job dijalankan serentak pada percakapan yang sama → paling banyak SATU jawaban terkirim", async () => {
    const x = await world();
    const a = await ask(x, "pesan pertama", { ts: secAgo(30) });
    const b = await ask(x, "pesan kedua", { ts: secAgo(20) });
    const p = prov(async () => { await new Promise((r) => setTimeout(r, 50)); return jawab("Baik."); });
    await fast(a.job!); await fast(b.job!);
    await Promise.all([run(a.job!, p.provider), run(b.job!, p.provider)]);
    await run(b.job!, p.provider);
    expect(aiSends().length).toBeLessThanOrEqual(1);
    expect((await q("select count(*)::int n from messages where source='ai' and direction='keluar'"))[0].n).toBeLessThanOrEqual(1);
  });
  it("pesan pelanggan baru setelah AI diaktifkan kembali ditangani; konteks tidak berisi data pelanggan di peran system", async () => {
    const x = await world();
    const { job } = await ask(x, "Nama saya Sari dari Medan");
    const p = prov(() => jawab("Baik."));
    await fast(job!);
    await run(job!, p.provider);
    const system = p.seen[0]!.messages[0]!;
    expect(system.role).toBe("system");
    expect(system.content).not.toContain("Sari");
    expect(p.seen[0]!.messages.slice(1).every((m) => m.role !== "system")).toBe(true);
  });
});

// ───────────────────────── Butir 11: penjaga keluaran (ADR-0023) ─────────────────────────
async function addCardFull(agent: { id: string; versionId: string }, code: string, o: { priceRule?: string | null; brief?: string | null; sourceText?: string | null } = {}) {
  const c = (await q("insert into program_cards(code) values($1) returning id", [code]))[0].id as string;
  await ownerQuery("insert into program_card_versions(program_card_id, version_no, name, category, mode, location, requirements, price_rule, brief_text, source_text) values($1,1,$2,'Pelatihan','online','Zoom','KTP',$3,$4,$5)", [c, `Program ${code}`, o.priceRule ?? null, o.brief ?? null, o.sourceText ?? null]);
  await ownerQuery("update program_card_versions set status='terbit', published_by=$2, published_at=now() where program_card_id=$1", [c, randomUUID()]);
  await ownerQuery("update program_cards set status = 'aktif' where id = $1", [c]);
  await ownerQuery("insert into program_card_codes(program_card_id, kode) values($1,$2)", [c, code]);
  await ownerQuery("insert into program_card_agents(program_card_id, agent_id) values($1,$2)", [c, agent.id]);
  await ownerQuery("insert into ai_agent_version_sources(version_id, program_card_id) values($1,$2)", [agent.versionId, c]);
  return c;
}
async function addBatchFull(kode: string, o: { batch?: string; skema?: string; price?: string | null; dp?: string | null; url?: string | null; exam?: string | null; training?: string | null } = {}) {
  await ownerQuery(
    `insert into program_batches(kode, batch_code, program, skema, kota, manual_status, cutoff_at, training_dates, exam_date, registration_url, price_text, dp_text, internal_note, publish_status, published_by, published_at)
     values($1,$2,$3,$4,'Bandung','buka', now() + interval '10 day', $5, $6, $7, $8, $9, 'CATATAN-INTERNAL-RAHASIA', 'terbit', $10, now())`,
    [kode, o.batch ?? "B-1", `Program ${kode}`, o.skema ?? "", o.training === undefined ? "20-22 Jan 2099" : o.training, o.exam ?? null,
      o.url === undefined ? `https://contoh.invalid/daftar-${kode.toLowerCase()}` : o.url, o.price === undefined ? "Rp1.111.111" : o.price, o.dp ?? null, randomUUID()]);
}
const sentBody = () => (aiSends()[0]!.json as { text: { body: string } }).text.body;
/** Satu putaran: pelanggan bertanya → model (provider tiruan) menjawab → hasil job + jumlah panggilan model. */
async function turn(x: World, resp: (n: number) => CompletionResult, text = "berapa biayanya?") {
  const { conv, job } = await ask(x, text);
  const p = prov((_r, n) => resp(n));
  await fast(job!);
  const r = await run(job!, p.provider);
  return { conv, job: job!, r, p };
}

describe("@tahap-4 penjaga keluaran (butir 11): harga/tautan persis dari baris terbuka KODE yang dibahas (C01/C02, J8-06)", () => {
  it("harga persis dari baris Buka KODE yang dinyatakan → terkirim (juga dengan spasi/titik berbeda); DP ikut sah", async () => {
    const x = await world(async (agent) => { await addCardFull(agent, "TOTL4-CONTOH"); await addBatchFull("TOTL4-CONTOH", { price: "Rp1.999.000", dp: "Rp999.000" }); });
    const t = await turn(x, () => jawab("Investasinya Rp 1.999.000, DP Rp999.000 ya.", { program: "TOTL4-CONTOH", kode_batch: "B-1" }));
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(sentBody()).toBe("Investasinya Rp 1.999.000, DP Rp999.000 ya.");
  });
  it("nominal salah, dihitung, dibulatkan, tanpa 'Rp', angka dieja, atau milik program lain → ditahan, 0 pesan", async () => {
    const x0 = async () => world(async (agent) => {
      await addCardFull(agent, "TOTL4-CONTOH"); await addBatchFull("TOTL4-CONTOH", { price: "Rp1.999.000", dp: "Rp999.000" });
      await addCardFull(agent, "KPW-CONTOH"); await addBatchFull("KPW-CONTOH", { price: "Rp2.500.000" });
    });
    const cases: Array<[string, string, string]> = [
      ["Investasinya Rp1.999.001 ya.", "TOTL4-CONTOH", "validasi:nominal_tidak_sesuai"],
      ["Untuk dua orang Rp3.998.000 ya.", "TOTL4-CONTOH", "validasi:nominal_tidak_sesuai"],
      ["Sekitar Rp2 juta ya.", "TOTL4-CONTOH", "validasi:nominal_tidak_sesuai"],
      ["Biayanya 1.999.000 ya.", "TOTL4-CONTOH", "validasi:nominal_dari_model"],
      ["Biayanya dua juta ya.", "TOTL4-CONTOH", "validasi:nominal_dari_model"],
      ["Biayanya Rp2.500.000 ya.", "TOTL4-CONTOH", "validasi:nominal_tidak_sesuai"], // harga KPW pada percakapan TOTL4
      ["Biayanya Rp1.999.000 ya.", "KPW-CONTOH", "validasi:nominal_tidak_sesuai"], // harga TOTL4 pada percakapan KPW
      ["Biayanya Rp1.999.000 ya.", "PROGRAM-ASING", "validasi:nominal_tidak_sesuai"], // program tanpa kartu/baris
    ];
    for (const [text, program, reason] of cases) {
      await resetDb(); mock.reset();
      const x = await x0();
      const t = await turn(x, () => jawab(text, { program, kode_batch: "B-1" }));
      expect(t.r, text).toMatchObject({ status: "ditahan", reason });
      expect(answerSends(), text).toHaveLength(0);
      expect(t.p.seen, text).toHaveLength(1); // pelanggaran isi bukan gaya: tanpa perbaikan
    }
  });
  it("harga tanpa program yang dinyatakan → ditahan; kode mirip: HACCP (tanpa harga) tidak pernah memakai harga PHACCP", async () => {
    const x = await world(async (agent) => {
      await addCardFull(agent, "HACCP-CONTOH", { priceRule: "TANPA_HARGA" });
      await addCardFull(agent, "PHACCP-CONTOH"); await addBatchFull("PHACCP-CONTOH", { price: "Rp4.500.000" });
    });
    const sah = await turn(x, () => jawab("Biayanya Rp4.500.000 ya.", { program: "PHACCP-CONTOH", kode_batch: "B-1" }));
    expect(sah.r).toMatchObject({ status: "selesai" });
    for (const program of ["HACCP-CONTOH", null]) {
      await resetDb(); mock.reset();
      const y = await world(async (agent) => {
        await addCardFull(agent, "HACCP-CONTOH", { priceRule: "TANPA_HARGA" });
        await addCardFull(agent, "PHACCP-CONTOH"); await addBatchFull("PHACCP-CONTOH", { price: "Rp4.500.000" });
      });
      const t = await turn(y, () => jawab("Biayanya Rp4.500.000 ya.", { program, kode_batch: "B-1" }));
      expect(t.r, String(program)).toMatchObject({ status: "ditahan", reason: "validasi:nominal_tidak_sesuai" });
      expect(answerSends()).toHaveLength(0);
    }
  });
  it("kartu TANPA HARGA: harga dan tautan diblokir walau ada baris Buka", async () => {
    const mk = () => world(async (agent) => { await addCardFull(agent, "HACCP-CONTOH", { priceRule: "TANPA_HARGA" }); await addBatchFull("HACCP-CONTOH", { price: "Rp4.500.000" }); });
    const harga = await turn(await mk(), () => jawab("Biayanya Rp4.500.000 ya.", { program: "HACCP-CONTOH", kode_batch: "B-1" }));
    expect(harga.r).toMatchObject({ status: "ditahan", reason: "validasi:nominal_tidak_sesuai" });
    await resetDb(); mock.reset();
    const link = await turn(await mk(), () => jawab("Silakan daftar.", { program: "HACCP-CONTOH", kode_batch: "B-1", sertakan_tautan: true }));
    expect(link.r).toMatchObject({ status: "ditahan", reason: "tautan:tanpa_harga" });
    expect(answerSends()).toHaveLength(0);
  });
  it("CHEF per kota × skema: dua skema pada batch yang sama ⇒ tanpa skema harga/tautan ambigu (diblokir); dengan skema hanya nilai skema itu yang sah", async () => {
    const mk = () => world(async (agent) => {
      await addCardFull(agent, "CHEF-CONTOH");
      await addBatchFull("CHEF-CONTOH", { batch: "SLO12", skema: "Demi Chef", price: "Rp2.500.000", url: "https://contoh.invalid/demi" });
      await addBatchFull("CHEF-CONTOH", { batch: "SLO12", skema: "Chef de Partie", price: "Rp3.500.000", url: "https://contoh.invalid/cdp" });
    });
    const ambigu = await turn(await mk(), () => jawab("Biayanya Rp2.500.000 ya.", { program: "CHEF-CONTOH", kode_batch: "SLO12" }));
    expect(ambigu.r).toMatchObject({ status: "ditahan", reason: "validasi:nominal_tidak_sesuai" });
    await resetDb(); mock.reset();
    const tautanAmbigu = await turn(await mk(), () => jawab("Silakan daftar.", { program: "CHEF-CONTOH", kode_batch: "SLO12", sertakan_tautan: true }));
    expect(tautanAmbigu.r).toMatchObject({ status: "ditahan", reason: "tautan:batch_ambigu" });
    await resetDb(); mock.reset();
    const sah = await turn(await mk(), () => jawab("Biayanya Rp3.500.000 ya.", { program: "CHEF-CONTOH", kode_batch: "SLO12", skema: "Chef de Partie", sertakan_tautan: true }));
    expect(sah.r).toMatchObject({ status: "selesai" });
    expect(sentBody()).toBe("Biayanya Rp3.500.000 ya.\nLink pendaftaran: https://contoh.invalid/cdp");
    await resetDb(); mock.reset();
    const tertukar = await turn(await mk(), () => jawab("Biayanya Rp2.500.000 ya.", { program: "CHEF-CONTOH", kode_batch: "SLO12", skema: "Chef de Partie" }));
    expect(tertukar.r).toMatchObject({ status: "ditahan", reason: "validasi:nominal_tidak_sesuai" });
  });
  it("beberapa batch ber-harga berbeda pada satu KODE: `kode_batch` memilih batch; harga batch lain/tanpa batch diblokir", async () => {
    const mk = () => world(async (agent) => {
      await addCardFull(agent, "TOTL6-CONTOH");
      await addBatchFull("TOTL6-CONTOH", { batch: "B-5", price: "Rp3.399.000", url: "https://contoh.invalid/b5" });
      await addBatchFull("TOTL6-CONTOH", { batch: "B-20", price: "Rp3.599.000", url: "https://contoh.invalid/b20" });
    });
    const sah = await turn(await mk(), () => jawab("Batch ini Rp3.599.000 ya.", { program: "TOTL6-CONTOH", kode_batch: "B-20", sertakan_tautan: true }));
    expect(sah.r).toMatchObject({ status: "selesai" });
    expect(sentBody()).toBe("Batch ini Rp3.599.000 ya.\nLink pendaftaran: https://contoh.invalid/b20");
    for (const [text, extra, reason] of [
      ["Batch ini Rp3.399.000 ya.", { kode_batch: "B-20" }, "validasi:nominal_tidak_sesuai"], // harga batch lain
      ["Batch ini Rp3.599.000 ya.", {}, "validasi:nominal_tidak_sesuai"], // tanpa batch ⇒ ambigu
      ["Batch ini Rp3.599.000 ya.", { kode_batch: "B-99" }, "validasi:nominal_tidak_sesuai"], // batch tidak ada
    ] as Array<[string, Record<string, unknown>, string]>) {
      await resetDb(); mock.reset();
      const t = await turn(await mk(), () => jawab(text, { program: "TOTL6-CONTOH", ...extra }));
      expect(t.r, `${text} ${JSON.stringify(extra)}`).toMatchObject({ status: "ditahan", reason });
      expect(answerSends()).toHaveLength(0);
    }
  });
  it("C16/C17 + promo: diskon/kuota terbatas, nama sheet, janji waktu, URL bukan tautan baris → ditahan tanpa perbaikan", async () => {
    const bad: Array<[string, string]> = [
      ["Ada diskon spesial minggu ini.", "validasi:promo_atau_kuota"],
      ["Kuota terbatas ya.", "validasi:promo_atau_kuota"],
      ["Sesuai Kartu Jadwal Aktif ya.", "validasi:nama_sheet_internal"],
      ["Kami balas dalam 1 jam.", "validasi:janji_waktu"],
      ["Daftar di www.contoh.invalid ya.", "validasi:url_dari_model"],
      ["Daftar di https://contoh.invalid/daftar-kpk-palsu ya.", "validasi:url_tidak_sesuai"],
      // audit PR #35: identitas (P-1), klaim eskalasi palsu (P-2), janji komersial (P-3) — langsung eskalasi, tanpa perbaikan
      ["Iya Bapak, ini chatbot otomatis.", "validasi:identitas_diri"],
      ["Bukan bot kok Pak, saya staf asli.", "validasi:identitas_diri"],
      ["Baik Bapak, kami teruskan ke tim ya.", "validasi:klaim_eskalasi"],
      ["Data Bapak sudah saya catat, tim kami akan menghubungi.", "validasi:klaim_eskalasi"],
      ["Bisa dicicil 3x tanpa bunga.", "validasi:janji_komersial"],
      ["Sertifikatnya dijamin lulus 100%.", "validasi:janji_komersial"],
    ];
    for (const [text, reason] of bad) {
      await resetDb(); mock.reset();
      const t = await turn(await world(), () => jawab(text, { program: "KPK-CONTOH", kode_batch: "B-1" }));
      expect(t.r, text).toMatchObject({ status: "ditahan", reason });
      expect(t.p.seen, text).toHaveLength(1);
      expect(answerSends(), text).toHaveLength(0);
    }
  });
});

describe("@tahap-4 penjaga keluaran (butir 11): perbaikan gaya SATU kali, lalu eskalasi", () => {
  const panjang = "Satu kalimat. Dua kalimat. Tiga kalimat.";
  it("pelanggaran gaya → satu panggilan perbaikan (koreksi sistem + draf) → jawaban baru sah terkirim; dua run tercatat dan terhubung", async () => {
    const x = await world();
    const t = await turn(x, (n) => (n === 1 ? jawab(panjang) : jawab("Dua kalimat saja. Boleh.")));
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(2);
    expect(sentBody()).toBe("Dua kalimat saja. Boleh.");
    const last = t.p.seen[1]!.messages;
    expect(last[last.length - 1]).toMatchObject({ role: "system" });
    expect(last[last.length - 1]!.content).toContain("KOREKSI SISTEM");
    expect(last[last.length - 1]!.content).toContain("terlalu_banyak_kalimat");
    expect(last.some((m) => m.role === "assistant" && m.content.includes("Tiga kalimat"))).toBe(true);
    expect((await q("select purpose from ai_runs order by created_at")).map((r) => r.purpose)).toEqual(["jawab", "jawab"]);
    const [a] = await q("select metadata from audit_log where action='ai_reply.committed' and object_id=$1", [t.job]);
    expect(a.metadata.repairRunId).toBeTruthy();
  });
  it("perbaikan masih melanggar → eskalasi (tepat 2 panggilan, tidak berulang); pelanggaran isi tidak diperbaiki; galat perbaikan → eskalasi", async () => {
    const dua = await turn(await world(), () => jawab(panjang));
    expect(dua.r).toMatchObject({ status: "ditahan", reason: "validasi:terlalu_banyak_kalimat" });
    expect(dua.p.seen).toHaveLength(2);
    expect(answerSends()).toHaveLength(0);
    await resetDb(); mock.reset();
    const isi = await turn(await world(), () => jawab("Hubungi 0811 2222 3333."), "nomor admin?"); // guard-operational:allow-g3 — nomor karangan
    expect(isi.r).toMatchObject({ status: "ditahan", reason: "validasi:data_pribadi" });
    expect(isi.p.seen).toHaveLength(1);
    await resetDb(); mock.reset();
    const galat = await turn(await world(), (n) => (n === 1 ? jawab(panjang) : ({ ok: false, category: "timeout", message: "t", httpStatus: null, latencyMs: 1 } as unknown as CompletionResult)));
    expect(galat.r).toMatchObject({ status: "ditahan", reason: "validasi:terlalu_banyak_kalimat" });
    expect(galat.p.seen).toHaveLength(2);
  });
});

describe("@tahap-4 penjaga keluaran (butir 11): brief disusun KODE dari template kartu (dikecualikan dari batas gaya)", () => {
  const TEMPLATE = ["BRIEF {Program}", "Investasi: {Investasi}{jika ada DP: \", DP {DP}\"}", "Pelatihan: {Tanggal diklat}", "Uji kompetensi: {Tanggal uji kompetensi}", "Ditutup {Cut-off}"].join("\n");
  const mk = (o: { brief?: string | null; priceRule?: string | null; rows?: Array<Parameters<typeof addBatchFull>[1]> } = {}) => world(async (agent) => {
    await addCardFull(agent, "HR-CONTOH", { brief: o.brief === undefined ? TEMPLATE : o.brief, priceRule: o.priceRule ?? null });
    for (const r of o.rows ?? [{ price: "Rp1.999.000" }]) await addBatchFull("HR-CONTOH", r);
  });
  const ask1 = { program: "HR-CONTOH", kode_batch: "B-1", kirim_brief: true };
  it("brief diisi dari baris jadwal; baris bernilai kosong dibuang; kalimat banyak tidak diblokir gaya; teks pembuka tetap diperiksa gaya", async () => {
    const t = await turn(await mk(), () => jawab("Berikut informasinya ya 🙏", ask1), "minta brief");
    expect(t.r).toMatchObject({ status: "selesai" });
    const body = sentBody();
    expect(body.startsWith("Berikut informasinya ya 🙏\n\nBRIEF Program HR-CONTOH\nInvestasi: Rp1.999.000\nPelatihan: 20-22 Jan 2099\nDitutup ")).toBe(true);
    expect(body).not.toContain("DP");
    expect(body).not.toContain("Uji kompetensi");
    expect(body).not.toMatch(/[{}]/);
    const [a] = await q("select metadata from audit_log where action='ai_reply.committed' and object_id=$1", [t.job]);
    expect(a.metadata.brief).toMatchObject({ kode: "HR-CONTOH", kodeBatch: "B-1" });
  });
  it("DP dan tanggal uji tampil bila ada di baris", async () => {
    const t = await turn(await mk({ rows: [{ price: "Rp1.999.000", dp: "Rp999.000", exam: "25 Jan 2099" }] }), () => jawab("", ask1), "minta brief");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(sentBody()).toContain("Investasi: Rp1.999.000, DP Rp999.000\nPelatihan: 20-22 Jan 2099\nUji kompetensi: 25 Jan 2099");
  });
  it("brief gagal ⇒ eskalasi: tanpa template, kolom terlarang/tak dikenal (Kuota), [ISI] tersisa, harga di template ≠ baris, URL di template ≠ tautan baris, batch ambigu, jadwal tidak layak", async () => {
    const cases: Array<[string, () => ReturnType<typeof mk>, string]> = [
      ["tanpa template", () => mk({ brief: null }), "brief:tanpa_template"],
      ["kolom Kuota", () => mk({ brief: "Kuota {Kuota}" }), "brief:kolom_tidak_dikenal:Kuota"],
      ["kolom asing", () => mk({ brief: "X {Warna}" }), "brief:kolom_tidak_dikenal:Warna"],
      ["[ISI] tersisa", () => mk({ brief: "Materi: [ISI]" }), "brief:placeholder_tersisa"],
      ["harga template salah", () => mk({ brief: "Investasi Rp1.000" }), "brief_validasi:nominal_tidak_sesuai"],
      ["URL template salah", () => mk({ brief: "Daftar https://contoh.invalid/lain" }), "brief_validasi:url_tidak_sesuai"],
      ["batch ambigu", () => mk({ rows: [{ batch: "B-1", price: "Rp1.999.000" }, { batch: "B-2", price: "Rp2.999.000" }] }), "brief:batch_ambigu"],
    ];
    for (const [label, build, reason] of cases) {
      await resetDb(); mock.reset();
      const t = await turn(await build(), () => jawab("Ini brief-nya.", label === "batch ambigu" ? { program: "HR-CONTOH", kirim_brief: true } : ask1), "minta brief");
      expect(t.r, label).toMatchObject({ status: "ditahan", reason });
      expect(answerSends(), label).toHaveLength(0);
    }
    await resetDb(); mock.reset();
    const x = await mk(); await reviseBatch("cutoff_at = now() - interval '1 hour'");
    const tl = await turn(x, () => jawab("Ini brief-nya.", ask1), "minta brief");
    expect(tl.r).toMatchObject({ status: "ditahan", reason: "brief:jadwal_tidak_layak" });
  });
  it("program TANPA HARGA tanpa baris jadwal: brief statis terkirim tanpa baris ber-placeholder; harga di template diblokir", async () => {
    const t = await turn(await mk({ priceRule: "TANPA_HARGA", rows: [], brief: "Pendampingan dapur.\nInvestasi: {Investasi}\nJadwal: {Tanggal diklat}\nTim kami menyusun rencana." }), () => jawab("Berikut gambarannya.", { program: "HR-CONTOH", kirim_brief: true }), "minta brief");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(sentBody()).toBe("Berikut gambarannya.\n\nPendampingan dapur.\nTim kami menyusun rencana.");
    await resetDb(); mock.reset();
    const bad = await turn(await mk({ priceRule: "TANPA_HARGA", rows: [], brief: "Biaya Rp1.000.000." }), () => jawab("Berikut.", { program: "HR-CONTOH", kirim_brief: true }), "minta brief");
    expect(bad.r).toMatchObject({ status: "ditahan", reason: "brief_validasi:nominal_tidak_sesuai" });
  });
});

describe("@tahap-4 kartu hasil IMPOR (hanya source_text): isi kartu sampai ke model, template brief diekstrak kode (temuan butir 11)", () => {
  const SRC = (fakta: string) => ["# [KARTU PROGRAM] X", "", "========================================", "1. FAKTA", "========================================", fakta, "",
    "========================================", "2. TEMPLATE BRIEF X (isi dari baris jadwal, kirim apa adanya)", "========================================",
    "Kirim bersama flyer dari kolom Flyer baris tersebut. Baris yang nilainya kosong, \"-\", atau [ISI] dihapus dari brief.", "", "🧾 BRIEF {Program}", "💰 Investasi: {Investasi}", "", "========================================", "3. PENUTUP", "========================================", "Selesai."].join("\n");
  it("model menerima TEKS KARTU hanya untuk kartu relevan (tanpa isi template brief); kartu lain hanya tercantum ringkas", async () => {
    const x = await world(async (agent) => {
      await addCardFull(agent, "ALFA-CONTOH", { sourceText: SRC("FAKTA-ALFA-UNIK: alfa memakai metode studio.") });
      await addCardFull(agent, "BETA-CONTOH", { sourceText: SRC("FAKTA-BETA-UNIK: beta memakai metode lapangan.") });
    });
    const t = await turn(x, () => jawab("Alfa memakai metode studio.", { program: "ALFA-CONTOH" }), "Tanya program ALFA-CONTOH dong");
    expect(t.r).toMatchObject({ status: "selesai" });
    const sys = t.p.seen[0]!.messages[0]!.content;
    expect(sys).toContain("FAKTA-ALFA-UNIK");
    expect(sys).not.toContain("FAKTA-BETA-UNIK");
    expect(sys).toContain("TEKS KARTU Program ALFA-CONTOH");
    expect(sys).not.toContain("{Investasi}");
    expect(sys).not.toContain("Kirim bersama flyer");
    expect(sys).toContain("template brief disusun oleh sistem");
  });
  it("brief dari kartu impor (brief_text kosong): diekstrak dari source_text dan dirender kode; petunjuk flyer tidak ikut terkirim", async () => {
    const x = await world(async (agent) => { await addCardFull(agent, "ALFA-CONTOH", { sourceText: SRC("fakta") }); await addBatchFull("ALFA-CONTOH", { price: "Rp2.222.000" }); });
    const t = await turn(x, () => jawab("Berikut brief-nya.", { program: "ALFA-CONTOH", kode_batch: "B-1", kirim_brief: true }), "minta brief ALFA-CONTOH");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(sentBody()).toBe("Berikut brief-nya.\n\n🧾 BRIEF Program ALFA-CONTOH\n💰 Investasi: Rp2.222.000");
  });
  // D-54 (26 Des 2026, G4I-20; ADR-0023 tambahan): kartu TOT asli pemilik (isi dokumen, bukan data pelanggan) diimpor sebagai source_text; baris jadwal CONTOH.
  const TOT_MD = readFileSync(join(process.cwd(), "docs/tahap-4/data-j0-08/kartu-TOT.md"), "utf8");
  it("D-54/G4I-20: brief TOT terkirim, jumlah unit + fasilitas diisi KODE dari bagian 2 kartu aktif untuk jenjang baris terpilih; harga dari baris jadwal", async () => {
    const x = await world(async (agent) => { await addCardFull(agent, "TOTL4", { priceRule: "GERBANG_SYARAT", sourceText: TOT_MD }); await addBatchFull("TOTL4", { price: "Rp1.999.000", dp: "Rp999.000", exam: "25 Jan 2099" }); });
    const t = await turn(x, () => jawab("", { program: "TOTL4", kode_batch: "B-1", kirim_brief: true }), "minta brief TOTL4");
    expect(t.r).toMatchObject({ status: "selesai" });
    const body = sentBody();
    expect(body).toContain("🌐 DIKLAT & SERTIFIKASI BNSP METODOLOGI PELATIHAN — Program TOTL4");
    expect(body).toContain("💰 Investasi: Rp1.999.000, bisa DP Rp999.000, pelunasan saat kegiatan");
    expect(body).toContain("📚 Materi: 14 unit kompetensi (SKKNI 333/2020, KKNI No. 3/2021)\n✨ Fasilitas: Narasumber Master Trainer BNSP, Modul Pelatihan,");
    expect(body).toContain("Gelar Non Akademik CPT");
    for (const asing of ["CJT", "CST", "CMT", "IHK Trier", "{", "}", "bagian 2"]) expect(body, asing).not.toContain(asing);
    const [a] = await q("select metadata from audit_log where action='ai_reply.committed' and object_id=$1", [t.job]);
    expect(a.metadata.brief).toMatchObject({ kode: "TOTL4", kodeBatch: "B-1" });
  });
  it("D-54/G4I-20: data jenjang tidak ada di bagian 2 kartu aktif ⇒ brief TOT ditahan (eskalasi), 0 jawaban terkirim", async () => {
    const tanpaUnit = TOT_MD.replace(/^TOTL4 LEVEL 4 .*$/m, "TOTL4 LEVEL 4 INSTRUKTUR: untuk pengajar berpengalaman.");
    expect(tanpaUnit).not.toBe(TOT_MD);
    const x = await world(async (agent) => { await addCardFull(agent, "TOTL4", { priceRule: "GERBANG_SYARAT", sourceText: tanpaUnit }); await addBatchFull("TOTL4", { price: "Rp1.999.000" }); });
    const t = await turn(x, () => jawab("Berikut brief-nya.", { program: "TOTL4", kode_batch: "B-1", kirim_brief: true }), "minta brief TOTL4");
    expect(t.r).toMatchObject({ status: "ditahan", reason: "brief:data_kartu_tidak_ditemukan:jumlah unit dari bagian 2" });
    expect(answerSends()).toHaveLength(0);
  });
});

// ───────────────────────── Butir 12: eskalasi terstruktur (ADR-0024) ─────────────────────────
const TIM = "Tim Admisi (CONTOH)";
const eskalasiData = (alasan: string, data: Record<string, unknown> = {}, ringkasan = "ringkasan uji") => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan, data }));
const escRows = (conv: string) => q("select * from ai_escalations where conversation_id=$1 order by created_at", [conv]);
const sendsAll = () => aiSends().map(bodyOf);
/** Eskalasi + AI Off dibuat langsung di DB (untuk menguji pemeriksaan ulang pesan pengantar secara terpisah). Sejak ADR-0029 eskalasi menaut ke job pemicu (seperti produksi), karena pengantar menilai umur pesan pemicu. */
async function manualEscalation(conv: string, team: string, reason = "default", o: { withJob?: boolean } = {}) {
  await ownerQuery("update conversations set ai_status='off', ai_off_reason='eskalasi', ai_version = ai_version + 1 where id=$1", [conv]);
  const v = (await q("select ai_version from conversations where id=$1", [conv]))[0].ai_version as number;
  const summary = JSON.stringify({ v: 1, fields: {}, pemicu: "uji", status: "ESKALASI", tag: "belum diberikan", prioritas: "belum diberikan", catatan: "belum diberikan" });
  const r = await ownerQuery("insert into ai_escalations(conversation_id, channel_id, reason, summary, routed, team_id, ai_version_after, job_id) select $1, channel_id, $5, $2::jsonb, true, $3, $4, (select id from automation_jobs where $6::boolean and conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1) from conversations where id=$1 returning id", [conv, summary, team, v, reason, o.withJob ?? true]);
  return r.rows[0].id as string;
}

describe("@tahap-4 eskalasi (butir 12): dicatat aplikasi → routing → ringkasan → pesan pengantar SETELAH tercatat", () => {
  it("keputusan model → AI Off berversi + tim tujuan + ringkasan Agent Spec + tepat SATU pesan pengantar sesuai alasan; audit tanpa isi chat", async () => {
    const x = await world();
    const t = await turn(x, () => eskalasiData("minta_manusia", { nama: "Budi Santoso", organisasi: "Hotel Uji", kota: "Bandung", pertanyaan_terakhir: "Boleh bicara dengan orangnya?", segmen: "HOTEL" }, "Budi Santoso dari Hotel Uji ingin bicara dengan orangnya"), "Boleh bicara dengan orangnya?");
    expect(t.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:minta_manusia" });
    const st = await aiState(t.conv);
    expect(st).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    const [e] = await escRows(t.conv);
    expect(e).toMatchObject({ kind: "eskalasi", reason: "minta_manusia", routed: true, team_id: x.team, failure_reason: null, intro_status: "terkirim", ai_version_after: st.ai_version, job_id: t.job });
    expect(e.summary).toMatchObject({ status: "ESKALASI", pemicu: "Minta berbicara dengan manusia", fields: { nama: "Budi Santoso", organisasi: "Hotel Uji", kota: "Bandung", segmen: "HOTEL", jenisOrganisasi: "belum diberikan" } });
    expect(aiSends()).toHaveLength(1);
    expect(sendsAll()).toEqual([renderIntro("minta_manusia", TIM)]);
    expect(answerSends()).toHaveLength(0);
    // pesan pengantar tercatat SETELAH eskalasi, sebagai pesan keluar AI yang tertaut pada eskalasi
    const [m] = await q("select id, source, direction, body, received_at from messages where id=$1", [e.intro_message_id]);
    expect(m).toMatchObject({ source: "ai", direction: "keluar" });
    expect(new Date(m.received_at).getTime()).toBeGreaterThanOrEqual(new Date(e.created_at).getTime());
    // routing: tim percakapan + akses tim hanya untuk percakapan ini
    expect((await q("select team_id from conversations where id=$1", [t.conv]))[0].team_id).toBe(x.team);
    expect((await q("select team_id from conversation_team_access where conversation_id=$1 and revoked_at is null", [t.conv])).map((r) => r.team_id)).toEqual([x.team]);
    // audit: ada jejak, tetapi TANPA isi chat/ringkasan pelanggan
    const audits = await q("select action, metadata from audit_log where object_id=$1 and action in ('ai_escalation.recorded','ai_escalation.intro_committed','conversation.ai_escalated') order by id", [t.conv]);
    expect(audits.map((a) => a.action).sort()).toEqual(["ai_escalation.intro_committed", "ai_escalation.recorded", "conversation.ai_escalated"]);
    expect(JSON.stringify(audits)).not.toMatch(/Budi|Hotel Uji|bicara dengan orangnya/);
    // seluruh audit percakapan + job (termasuk automation.job_held) bebas isi ringkasan — fixture memakai ringkasan berisi nama/organisasi (audit PR #36 P-4)
    const all = JSON.stringify(await q("select metadata from audit_log where object_id=$1 or object_id=$2", [t.conv, t.job]));
    expect(all).not.toMatch(/Budi|Hotel Uji|Santoso|ringkasan/);
  });
  it("routing per alasan: tim khusus + pesan pengantar buatan pemilik ({tim}); alasan tanpa entri → tim bawaan; setiap alasan memakai teks bawaan D-30", async () => {
    const mk = () => world(async (agent, team) => {
      const t2 = await makeTeam("Tim Kemitraan (CONTOH)");
      await ownerQuery("update ai_agent_versions set config=$2 where id=$1", [agent.versionId, JSON.stringify(AGENT_CONFIG(team, { eskalasi: [{ alasan: "default", timId: team }, { alasan: "lead_b2b", timId: t2, pesan: "Kami teruskan ke tim {tim} ya." }] }))]);
    });
    const b2b = await turn(await mk(), () => eskalasiData("lead_b2b", { organisasi: "PT Uji", jumlah_peserta: "12", tag: "LEAD_INHOUSE", prioritas: "P1" }), "in house untuk 12 orang");
    const [team2] = await q("select id from teams where name='Tim Kemitraan (CONTOH)'");
    expect((await escRows(b2b.conv))[0]).toMatchObject({ reason: "lead_b2b", team_id: team2.id, routed: true, intro_status: "terkirim" });
    expect((await escRows(b2b.conv))[0].summary).toMatchObject({ tag: "LEAD_INHOUSE", prioritas: "P1", fields: { jumlahPeserta: "12" } });
    expect(sendsAll()).toEqual(["Kami teruskan ke tim Tim Kemitraan (CONTOH) ya."]);
    for (const alasan of ["keluhan", "komersial", "tanya_identitas"]) {
      await resetDb(); mock.reset();
      const t = await turn(await mk(), () => eskalasiData(alasan), "halo");
      expect((await escRows(t.conv))[0], alasan).toMatchObject({ reason: alasan, routed: true });
      expect(sendsAll(), alasan).toEqual([renderIntro(alasan as never, TIM)]);
      expect((await q("select team_id from conversations where id=$1", [t.conv]))[0].team_id, alasan).not.toBe(team2.id);
    }
  });
  it("penahanan sistem juga dieskalasi dengan pengantar sesuai alasan: model galat/keluaran rusak → default; batas balasan D-29 → batas_balasan_ai; jadwal tidak layak → waitlist (tanpa nama tim)", async () => {
    const galat = await turn(await world(), () => ({ ok: false, category: "timeout", message: "t", httpStatus: null, latencyMs: 1 }) as unknown as CompletionResult);
    expect(galat.r).toMatchObject({ status: "ditahan", reason: "galat_model:timeout" });
    expect((await escRows(galat.conv))[0]).toMatchObject({ reason: "default", routed: true, intro_status: "terkirim" });
    expect(sendsAll()).toEqual([renderIntro("default", TIM)]);
    await resetDb(); mock.reset();
    const w = await world();
    const { conv, job } = await ask(w, "halo");
    await ownerQuery("update org_settings set ai_reply_limit_per_hour = 1 where id = 1");
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status) select $1, channel_id, 'keluar','ai','text','balasan sebelumnya','diterima_api' from conversations where id=$1", [conv]);
    await ownerQuery("update messages set received_at = now() - interval '30 minutes' where conversation_id=$1 and body='balasan sebelumnya'", [conv]); // sebelum pesan pemicu, di dalam jendela 1 jam
    await fast(job!);
    expect(await run(job!, prov(() => jawab("x")).provider)).toMatchObject({ status: "ditahan", reason: "batas_balasan_ai" });
    expect((await escRows(conv))[0]).toMatchObject({ reason: "batas_balasan_ai" });
    expect(sendsAll()).toEqual([renderIntro("batas_balasan_ai", TIM)]);
    await resetDb(); mock.reset();
    const wl = await world();
    await reviseBatch("cutoff_at = now() - interval '1 hour'");
    const t = await turn(wl, () => jawab("Silakan.", { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true }));
    expect(t.r).toMatchObject({ status: "ditahan", reason: "tautan:jadwal_tidak_layak" });
    expect((await escRows(t.conv))[0].reason).toBe("waitlist");
    expect(sendsAll()).toEqual([renderIntro("waitlist", TIM)]);
    expect(sendsAll()[0]).not.toContain(TIM);
  });
});

describe("@tahap-4 eskalasi (butir 12): pelanggaran isi model dieskalasi dengan alasan yang tepat (audit PR #35 → #36)", () => {
  it("model menyebut/menyangkal identitas → eskalasi tanya_identitas; janji cicilan/jaminan → komersial; klaim serah-terima palsu → default; pengantar sesuai alasan", async () => {
    for (const [text, reason, rule] of [
      ["Iya Bapak, ini chatbot otomatis.", "tanya_identitas", "identitas_diri"], ["Bisa dicicil 3x tanpa bunga.", "komersial", "janji_komersial"], ["Baik Bapak, kami teruskan ke tim ya.", "default", "klaim_eskalasi"],
    ] as const) {
      await resetDb(); mock.reset();
      const t = await turn(await world(), () => jawab(text), "halo");
      expect(t.r, text).toMatchObject({ status: "ditahan", reason: `validasi:${rule}` });
      expect((await escRows(t.conv))[0], text).toMatchObject({ reason, routed: true });
      expect(sendsAll(), text).toEqual([renderIntro(reason, TIM)]);
    }
  });
});

describe("@tahap-4 eskalasi (butir 12): eskalasi gagal ⇒ 0 pesan + peringatan; admin lebih dulu ⇒ 0 pesan; pemicu ganda ⇒ 1 pesan", () => {
  it("tim tujuan nonaktif → AI tetap berhenti, eskalasi dicatat GAGAL, 0 pesan apa pun ke pelanggan, audit peringatan, hitungan banner naik; hilang setelah admin membalas", async () => {
    const x = await world();
    await ownerQuery("update teams set is_active=false where id=$1", [x.team]);
    const t = await turn(x, () => eskalasiData("keluhan"), "saya mau komplain");
    expect(t.r).toMatchObject({ status: "ditahan" });
    expect(await aiState(t.conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect((await escRows(t.conv))[0]).toMatchObject({ routed: false, team_id: null, failure_reason: "tim_nonaktif", intro_status: "dilewati", intro_skip_reason: "eskalasi_gagal", intro_message_id: null });
    expect(aiSends()).toHaveLength(0);
    expect((await q("select metadata from audit_log where action='ai_escalation.failed' and object_id=$1", [t.conv])).length).toBe(1);
    expect((await q("select team_id from conversations where id=$1", [t.conv]))[0].team_id).toBeNull();
    expect(await countFailedEscalations()).toBe(1);
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status) select $1, channel_id, 'keluar','te_one','text','Halo, kami bantu','diterima_api' from conversations where id=$1", [t.conv]);
    expect(await countFailedEscalations()).toBe(0);
  });
  it("admin mengambil alih SAAT model menjawab (model memutuskan eskalasi) → tidak ada eskalasi kedua, 0 pesan; job dibatalkan", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "tolong dibantu");
    const p = prov(async () => {
      await ownerQuery("update conversations set ai_status='off', ai_off_reason='admin_mengambil_alih', ai_version = ai_version + 1 where id=$1", [conv]);
      return eskalasiData("minta_manusia");
    });
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan" });
    expect(await escRows(conv)).toHaveLength(0);
    expect(aiSends()).toHaveLength(0);
    expect(await aiState(conv)).toMatchObject({ ai_off_reason: "admin_mengambil_alih" });
  });
  it("pemicu ganda: dua job pada percakapan yang sama mengeskalasi bersamaan, atau job yang sama dua kali ⇒ satu eskalasi dan SATU pesan", async () => {
    const x = await world();
    const first = await ask(x, "halo, perlu bantuan");
    await inbound({ text: "dan satu lagi" });
    const jobs = await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at, id", [first.conv]);
    expect(jobs.length).toBeGreaterThanOrEqual(2);
    const { loadAgentRuntime } = await import("@/modules/automation/ai-context");
    const rt = await loadAgentRuntime(x.agent.id);
    const rows = await q("select * from automation_jobs where id = any($1::uuid[])", [jobs.map((j) => j.id)]);
    const asJob = (r: Record<string, unknown>) => ({ id: r.id, conversationId: r.conversation_id, channelId: r.channel_id, aiVersion: r.ai_version, feature: r.feature, kind: r.kind, payload: r.payload }) as never;
    const results = await Promise.all(rows.map((r) => escalateFromJob({ job: asJob(r), config: rt!.config, reason: "default", trigger: "uji" })));
    expect(results.filter((r) => r.outcome === "dieskalasi")).toHaveLength(1);
    expect(results.filter((r) => r.outcome === "berubah")).toHaveLength(rows.length - 1);
    expect(await escRows(first.conv)).toHaveLength(1);
    expect(aiSends()).toHaveLength(1);
    const again = await escalateFromJob({ job: asJob(rows[0]!), config: rt!.config, reason: "default", trigger: "uji" });
    expect(again.outcome).toBe("berubah");
    expect(aiSends()).toHaveLength(1);
  });
  it("pengantar diperiksa ulang tepat sebelum kirim: admin lebih dulu / admin sudah membalas / kill switch / jendela tertutup / penerima di luar daftar uji ⇒ dilewati (0 pesan); klaim atomik ⇒ pemanggilan ganda ≤ 1 pesan", async () => {
    const cases: Array<[string, (conv: string) => Promise<void>, string]> = [
      ["admin lebih dulu", async (c) => { await ownerQuery("update conversations set ai_status='aktif', ai_off_reason=null, ai_version = ai_version + 1 where id=$1", [c]); }, "admin_lebih_dulu"],
      ["admin sudah membalas", async (c) => { await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status) select $1, channel_id, 'keluar','te_one','text','Halo dari admin','diterima_api' from conversations where id=$1", [c]); }, "admin_sudah_membalas"],
      ["kill switch chat", async (c) => { await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values('chat',$1,true,'uji',now())", [c]); }, "kill_switch:chat"],
      ["jendela tertutup", async (c) => { await ownerQuery("update conversations set last_customer_message_at = now() - interval '25 hours' where id=$1", [c]); }, "jendela_tertutup"],
      ["penerima di luar daftar uji", async () => { await ownerQuery("delete from test_recipients"); }, "penerima_di_luar_daftar_uji"],
    ];
    for (const [label, mutate, reason] of cases) {
      await resetDb(); mock.reset();
      const x = await world();
      const { conv } = await ask(x, "halo");
      const esc = await manualEscalation(conv, x.team);
      await mutate(conv);
      const out = await sendIntro(esc, { text: renderIntro("default", TIM) });
      expect(out, label).toMatchObject({ status: "dilewati", reason: expect.stringContaining(reason) });
      expect(aiSends(), label).toHaveLength(0);
      expect((await escRows(conv))[0], label).toMatchObject({ intro_status: "dilewati", intro_message_id: null });
    }
    await resetDb(); mock.reset();
    const x = await world();
    const { conv } = await ask(x, "halo");
    const esc = await manualEscalation(conv, x.team);
    const outs = await Promise.all([sendIntro(esc, { text: renderIntro("default", TIM) }), sendIntro(esc, { text: renderIntro("default", TIM) }), sendIntro(esc, { text: renderIntro("default", TIM) })]);
    expect(outs.filter((o) => o.status === "terkirim")).toHaveLength(1);
    expect(outs.filter((o) => o.status === "sudah_diproses")).toHaveLength(2);
    expect(aiSends()).toHaveLength(1);
    expect((await escRows(conv))[0]).toMatchObject({ intro_status: "terkirim" });
  });
  it("ADR-0029 (review PR #49, T1): pengantar TIDAK dikirim bila pesan pemicu berusia > 10 menit (model lambat) — eskalasi internal tetap berlaku, 0 pesan ke pelanggan; pesan pemicu tak terbukti ⇒ ditahan (fail-closed); 9 menit 50 detik tetap terkirim", async () => {
    const x = await world();
    const { conv } = await ask(x, "halo");
    const esc = await manualEscalation(conv, x.team);
    await ownerQuery("update messages set provider_ts = now() - interval '11 minutes' where conversation_id=$1 and direction='masuk'", [conv]);
    expect(await sendIntro(esc, { text: renderIntro("default", TIM) })).toMatchObject({ status: "dilewati", reason: "terlalu_lama" });
    expect(aiSends()).toHaveLength(0);
    expect((await escRows(conv))[0]).toMatchObject({ intro_status: "dilewati", intro_message_id: null });
    expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" }); // eskalasi internal tidak dibatalkan
    // fail-closed: eskalasi tanpa job pemicu / pesan tanpa waktu provider
    await resetDb(); mock.reset();
    const y = await world();
    const c2 = (await ask(y, "halo")).conv;
    const esc2 = await manualEscalation(c2, y.team, "default", { withJob: false });
    expect(await sendIntro(esc2, { text: renderIntro("default", TIM) })).toMatchObject({ status: "dilewati", reason: "pesan_pemicu_tidak_terbukti" });
    expect(aiSends()).toHaveLength(0);
    // kontrol: tepat di bawah batas → terkirim
    await resetDb(); mock.reset();
    const z = await world();
    const c3 = (await ask(z, "halo")).conv;
    const esc3 = await manualEscalation(c3, z.team);
    await ownerQuery("update messages set provider_ts = now() - interval '9 minutes 50 seconds' where conversation_id=$1 and direction='masuk'", [c3]);
    expect(await sendIntro(esc3, { text: renderIntro("default", TIM) })).toMatchObject({ status: "terkirim" });
    expect(aiSends()).toHaveLength(1);
  });
  it("ADR-0029 (T1, ujung-ke-ujung): model lambat lalu keluarannya ditolak penjaga → eskalasi dibuat, tetapi pengantar ke pelanggan TIDAK dikirim karena pesan pemicu sudah > 10 menit", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "link daftar?");
    const p = prov(async () => {
      await ownerQuery("update messages set provider_ts = now() - interval '11 minutes' where conversation_id=$1 and direction='masuk'", [conv]); // 11 menit berlalu selama model berpikir
      return jawab("Daftar di https://palsu.example/daftar ya."); // ditolak penjaga ⇒ jalur tahan → eskalasi
    });
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "ditahan" });
    expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect(aiSends().filter((s) => (s.json as { type?: string }).type !== "template")).toHaveLength(0); // tidak ada pesan ke pelanggan (notifikasi staf berupa template tidak dihitung)
    expect((await escRows(conv))[0]).toMatchObject({ intro_status: "dilewati" });
  });
  it("ADR-0029 (T2): pembuatan job ai_reply lewat outbox dengan `ai_answers` menyala dan pesan berusia 1 jam → 0 job, 0 model, ditandai tinjau; pesan segar pada skenario yang sama tetap membuat job", async () => {
    const x = await world();
    await enableFlag("ai_answers", false);
    await inbound({ text: "tanya program" }); // ingest segar; subscriber tidak membuat job karena flag mati → event outbox terkirim
    const conv = await convId(x.w.chA.id);
    await enableFlag("ai_answers", true);
    await ownerQuery("update messages set provider_ts = now() - interval '1 hour' where conversation_id=$1 and direction='masuk'", [conv]);
    await ownerQuery("update domain_outbox set status = 'pending', run_after = now(), locked_until = null, delivered_at = null");
    expect((await dispatchOutbox()).delivered).toBeGreaterThanOrEqual(1);
    expect(await q("select 1 from automation_jobs where conversation_id=$1", [conv])).toHaveLength(0);
    expect(aiSends()).toHaveLength(0);
    expect((await q("select review_flag from conversations where id=$1", [conv]))[0]!.review_flag).toBe("pesan_terlambat");
    // kontrol: pesan segar → job dibuat
    await ownerQuery("update messages set provider_ts = now() where conversation_id=$1 and direction='masuk'", [conv]);
    await ownerQuery("update conversations set review_flag = null where id=$1", [conv]);
    await ownerQuery("update domain_outbox set status = 'pending', run_after = now(), locked_until = null, delivered_at = null");
    await dispatchOutbox();
    expect(await q("select 1 from automation_jobs where conversation_id=$1 and kind='ai_reply'", [conv])).toHaveLength(1);
  });
  it("kill switch dinyalakan SETELAH pengantar tercatat dan SEBELUM Meta dipanggil → pesan dibatalkan PASTI (0 panggilan Meta), status pengantar gagal", async () => {
    const x = await world();
    const { conv } = await ask(x, "halo");
    const esc = await manualEscalation(conv, x.team);
    const out = await sendIntro(esc, { text: renderIntro("default", TIM), beforeSend: async () => { await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values('global','',true,'uji',now())"); } });
    expect(out).toMatchObject({ status: "gagal", reason: "kill_switch" });
    expect(aiSends()).toHaveLength(0);
    expect((await escRows(conv))[0]).toMatchObject({ intro_status: "gagal" });
    expect((await q("select status, error_category from messages where id=$1", [(await escRows(conv))[0].intro_message_id]))[0]).toMatchObject({ status: "gagal", error_category: "kill_switch" });
  });
  it("teks pengantar tidak sah (tautan/nominal/janji waktu) tidak pernah dikirim walau lolos sampai sini", async () => {
    for (const bad of ["Lihat https://contoh.invalid ya.", "Biaya Rp1.000.000 ya.", "Kami balas dalam 2 jam ya."]) {
      await resetDb(); mock.reset();
      const x = await world();
      const { conv } = await ask(x, "halo");
      const esc = await manualEscalation(conv, x.team);
      expect(await sendIntro(esc, { text: bad }), bad).toMatchObject({ status: "dilewati", reason: expect.stringContaining("teks_pengantar_tidak_sah") });
      expect(aiSends(), bad).toHaveLength(0);
    }
  });
});

/** Menua percakapan: pesan pelanggan 26 jam lalu, jawaban AI 25 jam lalu (urutan dipertahankan). */
const age = async (conv: string) => {
  await ownerQuery("update messages set received_at = now() - interval '26 hours' where conversation_id=$1 and direction='masuk'", [conv]);
  await ownerQuery("update messages set received_at = now() - interval '25 hours' where conversation_id=$1 and direction='keluar'", [conv]);
};
describe("@tahap-4 eskalasi (butir 12): pelanggan diam 24 jam (D-31) = TIDAK_ADA_RESPON P3 internal, TANPA pesan", () => {
  it("pesan AI terakhir > 24 jam tanpa balasan → satu catatan; tidak mengubah status AI; tidak ada pesan; sapuan berulang idempoten", async () => {
    const x = await world();
    const t = await turn(x, () => jawab("Pelatihan berlangsung online."), "apakah online?");
    expect(t.r).toMatchObject({ status: "selesai" });
    const sent = aiSends().length;
    expect((await sweepSilentConversations(new Date())).recorded).toBe(0); // belum 24 jam
    await age(t.conv);
    const before = await aiState(t.conv);
    expect((await sweepSilentConversations(new Date())).recorded).toBe(1);
    expect((await sweepSilentConversations(new Date())).recorded).toBe(0);
    const [e] = await escRows(t.conv);
    expect(e).toMatchObject({ kind: "tidak_ada_respon", reason: "tidak_ada_respon", routed: false, intro_status: "dilewati", intro_message_id: null, team_id: null });
    expect(e.summary).toMatchObject({ status: "TIDAK_ADA_RESPON", prioritas: "P3" });
    expect(aiSends()).toHaveLength(sent);
    expect(await aiState(t.conv)).toEqual(before);
    expect(await countFailedEscalations()).toBe(0); // bukan eskalasi gagal
  });
  it("tidak dicatat bila: pelanggan sudah membalas, AI tidak Aktif, pesan terakhir bukan dari AI, atau fitur `ai_answers` mati", async () => {
    const mk = async () => { const x = await world(); const t = await turn(x, () => jawab("Online ya."), "online?"); await age(t.conv); return t; };
    let t = await mk();
    await inbound({ text: "oke terima kasih" });
    expect((await sweepSilentConversations()).recorded).toBe(0);
    await resetDb(); mock.reset();
    t = await mk();
    await ownerQuery("update conversations set ai_status='off', ai_off_reason='manual', ai_version = ai_version + 1 where id=$1", [t.conv]);
    expect((await sweepSilentConversations()).recorded).toBe(0);
    await resetDb(); mock.reset();
    t = await mk();
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at) select $1, channel_id, 'keluar','te_one','text','dari admin','diterima_api', now() - interval '24 hours 30 minutes' from conversations where id=$1", [t.conv]);
    expect((await sweepSilentConversations()).recorded).toBe(0);
    await resetDb(); mock.reset();
    t = await mk();
    await ownerQuery("delete from feature_flag_overrides where key='ai_answers'");
    await ownerQuery("update feature_flag_overrides set enabled=false where key='ai_answers'");
    expect((await sweepSilentConversations()).recorded).toBe(0);
  });
});

describe("@tahap-4 eskalasi (butir 12): ringkasan terlihat di detail percakapan — hanya untuk yang berhak melihat percakapan itu", () => {
  it("tim tujuan melihat ringkasan Agent Spec + status pengantar; admin Hotline (channel lain) tidak dapat membuka percakapan itu", async () => {
    const x = await world();
    const t = await turn(x, () => eskalasiData("keluhan", { nama: "Siti", kota: "Solo", pertanyaan_terakhir: "Kenapa link kelas belum ada?" }), "kenapa link kelas belum ada?");
    expect(t.r).toMatchObject({ status: "ditahan" });
    const a = await x.w.login(x.w.adminA);
    const d = (await a.get(`/api/v1/conversations/${t.conv}`)).body;
    expect(d.escalations).toHaveLength(1);
    expect(d.escalations[0]).toMatchObject({ kind: "eskalasi", reason: "keluhan", routed: true, team: TIM, intro: { status: "terkirim" } });
    expect(d.escalations[0].summary).toMatchObject({ status: "ESKALASI", tag: "KELUHAN", fields: { nama: "Siti", kota: "Solo", pertanyaanTerakhir: "Kenapa link kelas belum ada?" } });
    const b = await x.w.login(x.w.adminB);
    const denied = await b.get(`/api/v1/conversations/${t.conv}`);
    expect(denied.status).toBeGreaterThanOrEqual(403);
    expect(JSON.stringify(denied.body)).not.toMatch(/Siti|Solo|escalations/);
  });
});

// ───────────────────────── D-42: notifikasi eskalasi ke staf tim (ADR-0025) ─────────────────────────
const STAFF = "15550002002"; // = CUSTOMER2: terdaftar di daftar penerima uji (non-production hanya boleh ke sana)
const STAFF_OUT = "15559990009"; // TIDAK terdaftar
const templates = () => aiSends().filter((s) => (s.json as { type?: string }).type === "template");
const texts = () => aiSends().filter((s) => (s.json as { type?: string }).type === "text");
const notifRows = (conv: string) => q("select n.status, n.skip_reason, n.contact_id, n.provider_message_id, n.error_category from ai_escalation_notifications n join ai_escalations e on e.id=n.escalation_id where e.conversation_id=$1 order by n.created_at, n.id", [conv]);
async function configureNotify(x: World, o: { contacts?: Array<{ label: string; number: string; active?: boolean }>; channel?: boolean; template?: boolean; reasons?: string[]; sender?: string } = {}) {
  await ownerQuery("update org_settings set escalation_notify_channel_id = $1, escalation_notify_template = $2, escalation_notify_reasons = $3::text[] where id = 1", [o.channel === false ? null : (o.sender ?? x.w.chA.id), o.template === false ? null : "eskalasi_tim", o.reasons ?? ["lead_b2b", "keluhan"]]);
  for (const c of o.contacts ?? [{ label: "Staf Satu", number: STAFF }]) await ownerQuery("insert into team_notify_contacts(team_id, label, identity_value, active) values($1,$2,$3,$4)", [x.team, c.label, c.number, c.active ?? true]);
}

describe("@tahap-4 D-42 notifikasi eskalasi: template WhatsApp ke staf tim tujuan, isi tanpa data pelanggan", () => {
  it("lead_b2b → satu pesan TEMPLATE per penerima aktif (alasan, tim, referensi) + pengantar ke pelanggan; payload dan audit tanpa nama/nomor/isi chat; nomor staf tersamar", async () => {
    const x = await world();
    await configureNotify(x, { contacts: [{ label: "Staf Satu", number: STAFF }, { label: "Staf Nonaktif", number: "15550003003", active: false }] });
    const t = await turn(x, () => eskalasiData("lead_b2b", { organisasi: "PT Rahasia Uji", jumlah_peserta: "12", tag: "LEAD_INHOUSE", prioritas: "P1" }, "PT Rahasia Uji ingin in house 12 orang"), "Kami PT Rahasia Uji, mau in house untuk 12 orang");
    expect(t.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:lead_b2b" });
    expect(templates()).toHaveLength(1); // nonaktif tidak dikirimi
    const body = templates()[0]!.json as { to: string; type: string; template: { name: string; language: { code: string }; components: Array<{ type: string; parameters: Array<{ text: string }> }> } };
    expect(body.to).toBe(STAFF);
    expect(body.template).toMatchObject({ name: "eskalasi_tim", language: { code: "id" } });
    const [ref] = (await q("select id from conversations where id=$1", [t.conv])).map((r) => String(r.id).replace(/-/g, "").slice(0, 8).toUpperCase());
    expect(body.template.components[0]!.parameters.map((p) => p.text)).toEqual(["Kelompok / lembaga / in-house (D-20)", TIM, ref]);
    const payload = JSON.stringify(templates()[0]!.json);
    expect(payload).not.toMatch(/Rahasia|in house|12 orang|Peserta Uji|15550001001/); // tanpa nama/organisasi/isi chat/nomor pelanggan
    expect(texts()).toHaveLength(1); // pengantar ke pelanggan tetap terkirim (1 pesan)
    expect((await notifRows(t.conv)).map((n) => n.status)).toEqual(["terkirim"]);
    expect((await notifRows(t.conv))[0]!.provider_message_id).toBeTruthy();
    const audits = JSON.stringify(await q("select metadata from audit_log where object_id=$1 and action like 'ai_escalation.notif%'", [t.conv]));
    expect(audits).toContain("••••2002");
    expect(audits).not.toMatch(/15550002002|Rahasia|12 orang/);
    expect(await countUnnotifiedEscalations()).toBe(0);
  });
  it("status notifikasi tampil pada detail percakapan (hanya bagi yang berhak melihat percakapan) tanpa nomor staf", async () => {
    const x = await world();
    await configureNotify(x, { contacts: [{ label: "Staf Satu", number: STAFF }, { label: "Luar Daftar", number: STAFF_OUT }] });
    const t = await turn(x, () => eskalasiData("keluhan"), "kecewa");
    const a = await x.w.login(x.w.adminA);
    const d = (await a.get(`/api/v1/conversations/${t.conv}`)).body;
    expect(d.escalations[0].notify.map((n: { status: string; skipReason: string | null; n: number }) => `${n.status}:${n.skipReason ?? ""}:${n.n}`).sort()).toEqual(["dilewati:penerima_di_luar_daftar_uji:1", "terkirim::1"]);
    expect(JSON.stringify(d)).not.toMatch(/15550002002|15559990009/);
  });
  it("hanya alasan wajib (lead_b2b, keluhan + tambahan pengaturan) yang diberitahukan; alasan lain tanpa notifikasi dan tanpa peringatan", async () => {
    const x = await world();
    await configureNotify(x);
    const t = await turn(x, () => eskalasiData("minta_manusia"), "mau bicara dengan manusia");
    expect(t.r).toMatchObject({ status: "ditahan" });
    expect(templates()).toHaveLength(0);
    expect(await notifRows(t.conv)).toHaveLength(0);
    expect(await countUnnotifiedEscalations()).toBe(0);
    await resetDb(); mock.reset();
    const y = await world();
    await configureNotify(y, { reasons: ["lead_b2b", "keluhan", "minta_manusia"] });
    const u = await turn(y, () => eskalasiData("minta_manusia"), "mau bicara dengan manusia");
    expect(templates()).toHaveLength(1);
    expect((await notifRows(u.conv))[0]).toMatchObject({ status: "terkirim" });
  });
  it("non-production: nomor staf di luar daftar penerima uji TIDAK dikirimi (dilewati) dan menjadi peringatan; nomor terdaftar dikirimi", async () => {
    const x = await world();
    await configureNotify(x, { contacts: [{ label: "Luar Daftar", number: STAFF_OUT }, { label: "Terdaftar", number: STAFF }] });
    const t = await turn(x, () => eskalasiData("keluhan"), "kecewa sekali");
    expect(templates().map((s) => (s.json as { to: string }).to)).toEqual([STAFF]);
    expect((await notifRows(t.conv)).map((n) => `${n.status}:${n.skip_reason ?? ""}`).sort()).toEqual(["dilewati:penerima_di_luar_daftar_uji", "terkirim:"]);
    await resetDb(); mock.reset();
    const y = await world();
    await configureNotify(y, { contacts: [{ label: "Luar Daftar", number: STAFF_OUT }] });
    const u = await turn(y, () => eskalasiData("keluhan"), "kecewa sekali");
    expect(templates()).toHaveLength(0);
    expect((await notifRows(u.conv))[0]).toMatchObject({ status: "dilewati", skip_reason: "penerima_di_luar_daftar_uji" });
    expect(await countUnnotifiedEscalations()).toBe(1); // wajib tetapi tidak ada satu pun yang sampai → peringatan
  });
  it("belum dikonfigurasi / tim tanpa penerima ⇒ 0 template, catatan peringatan, banner (tidak diam); pengantar ke pelanggan tetap terkirim", async () => {
    for (const [label, o, reason] of [
      ["tanpa channel", { channel: false }, "notifikasi_belum_dikonfigurasi"], ["tanpa template", { template: false }, "notifikasi_belum_dikonfigurasi"], ["tanpa penerima", { contacts: [] }, "tim_tanpa_penerima_notifikasi"],
    ] as Array<[string, Parameters<typeof configureNotify>[1], string]>) {
      await resetDb(); mock.reset();
      const x = await world();
      await configureNotify(x, o);
      const t = await turn(x, () => eskalasiData("lead_b2b"), "in house");
      expect(templates(), label).toHaveLength(0);
      expect(await notifRows(t.conv), label).toEqual([expect.objectContaining({ status: "dilewati", skip_reason: reason, contact_id: null })]);
      expect(texts(), label).toHaveLength(1);
      expect(await countUnnotifiedEscalations(), label).toBe(1);
      expect((await q("select 1 from audit_log where action='ai_escalation.notify_warning' and object_id=$1", [t.conv])).length, label).toBe(1);
    }
  });
  it("pemeriksaan ulang sebelum kirim: admin sudah menangani, kill switch, AI dihidupkan kembali ⇒ dilewati; pemanggilan ganda/paralel ⇒ satu pesan per penerima; banner hilang setelah admin membalas", async () => {
    const mkEsc = async () => { const x = await world(); await configureNotify(x); const { conv } = await ask(x, "halo"); const esc = await manualEscalation(conv, x.team, "lead_b2b"); return { x, conv, esc }; };
    // pemicu ganda
    let m = await mkEsc();
    const outs = await Promise.all([notifyTeamOfEscalation(m.esc), notifyTeamOfEscalation(m.esc), notifyTeamOfEscalation(m.esc)]);
    expect(outs.reduce((a, o) => a + o.sent, 0)).toBe(1);
    expect(templates()).toHaveLength(1);
    expect(await notifRows(m.conv)).toHaveLength(1);
    // admin sudah menangani
    await resetDb(); mock.reset();
    m = await mkEsc();
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status) select $1, channel_id, 'keluar','te_one','text','Halo dari admin','diterima_api' from conversations where id=$1", [m.conv]);
    expect((await notifyTeamOfEscalation(m.esc)).skipped).toBe(1);
    expect(templates()).toHaveLength(0);
    expect((await notifRows(m.conv))[0]).toMatchObject({ status: "dilewati", skip_reason: "admin_sudah_menangani" });
    expect(await countUnnotifiedEscalations()).toBe(0); // admin sudah menangani ⇒ bukan peringatan
    // AI dihidupkan kembali / diambil alih
    await resetDb(); mock.reset();
    m = await mkEsc();
    await ownerQuery("update conversations set ai_status='aktif', ai_off_reason=null, ai_version = ai_version + 1 where id=$1", [m.conv]);
    await notifyTeamOfEscalation(m.esc);
    expect(templates()).toHaveLength(0);
    // kill switch
    await resetDb(); mock.reset();
    m = await mkEsc();
    await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values('global','',true,'uji',now())");
    await notifyTeamOfEscalation(m.esc);
    expect(templates()).toHaveLength(0);
    expect((await notifRows(m.conv))[0]).toMatchObject({ status: "dilewati", skip_reason: expect.stringContaining("kill_switch") });
  });
  it("galat Meta → status gagal/belum_pasti SEKALI (tanpa percobaan ulang buta); eskalasi dan pengantar pelanggan tidak terganggu", async () => {
    for (const [mode, want] of [["http400", "gagal"], ["timeout", "belum_pasti"]] as const) {
      await resetDb(); mock.reset();
      const x = await world();
      await configureNotify(x);
      mock.sendMode = (n) => (n === 1 ? mode : "ok"); // panggilan pertama = notifikasi staf
      const t = await turn(x, () => eskalasiData("keluhan"), "kecewa");
      expect((await notifRows(t.conv))[0], mode).toMatchObject({ status: want });
      expect(templates(), mode).toHaveLength(1); // tidak ada percobaan ulang
      expect((await escRows(t.conv))[0], mode).toMatchObject({ routed: true, intro_status: "terkirim" });
      expect(texts(), mode).toHaveLength(1);
      if (want === "gagal") expect(await countUnnotifiedEscalations(), mode).toBe(1);
    }
  });
});

describe("@tahap-4 D-42 audit #38: pengirim non-operasional (N-1), kill switch channel pengirim (N-2), galat tidak hilang (N-3), alasan tambahan (N-4)", () => {
  it("N-1: channel pengirim yang bertanda operasional (Admisi/Hotline) TIDAK dipakai — dilewati saat kirim walau tersimpan di pengaturan; menjadi peringatan", async () => {
    const x = await world();
    await configureNotify(x);
    await ownerQuery("update channels set environment='production', is_sample=false, is_operational=true where id=$1", [x.w.chA.id]); // guard-operational:allow — uji penolakan: channel operasional tidak boleh menjadi pengirim notifikasi (D-42/ADR-0025; disetujui pemilik)
    const t = await turn(x, () => eskalasiData("keluhan"), "kecewa");
    expect(templates()).toHaveLength(0);
    expect((await notifRows(t.conv))[0]).toMatchObject({ status: "dilewati", skip_reason: "channel_pengirim_operasional_dilarang" });
    expect(await countUnnotifiedEscalations()).toBe(1);
  });
  it("N-1: pengirim yang DIARSIPKAN setelah dikonfigurasi tidak dipakai", async () => {
    const y = await world();
    await configureNotify(y, { sender: y.w.chB.id });
    await ownerQuery("update channels set archived_at = now() where id=$1", [y.w.chB.id]);
    const u = await turn(y, () => eskalasiData("keluhan"), "kecewa");
    expect(templates()).toHaveLength(0);
    expect((await notifRows(u.conv))[0]).toMatchObject({ status: "dilewati", skip_reason: "channel_pengirim_tidak_aktif" });
  });
  it("N-2: kill switch pada channel PENGIRIM (bukan channel percakapan) menghentikan notifikasi; tanpa itu template dikirim lewat nomor channel pengirim", async () => {
    const x = await world();
    await configureNotify(x, { sender: x.w.chB.id });
    await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values('channel',$1,true,'uji',now())", [x.w.chB.id]);
    const t = await turn(x, () => eskalasiData("keluhan"), "kecewa");
    expect(templates()).toHaveLength(0);
    expect((await notifRows(t.conv))[0]).toMatchObject({ status: "dilewati", skip_reason: expect.stringContaining("kill_switch_pengirim:channel") });
    expect(await countUnnotifiedEscalations()).toBe(1);
    await resetDb(); mock.reset();
    const y = await world();
    await configureNotify(y, { sender: y.w.chB.id });
    await turn(y, () => eskalasiData("keluhan"), "kecewa");
    expect(templates()).toHaveLength(1);
    expect(mock.sends().filter((c) => (c.json as { type?: string }).type === "template").map((c) => c.path)[0]).toContain(PHONE_HOT); // dikirim dari nomor channel pengirim
  });
  it("N-3: galat tak terduga saat mengirim → baris gagal + audit notify_error (tanpa nomor lengkap); baris macet 'diproses' > 5 menit dihitung belum diberitahukan", async () => {
    const x = await world();
    await configureNotify(x);
    const { conv } = await ask(x, "halo");
    const esc = await manualEscalation(conv, x.team, "keluhan");
    const out = await notifyTeamOfEscalation(esc, { send: async () => { throw new Error("galat simulasi: koneksi putus"); } });
    expect(out).toMatchObject({ sent: 0, failed: 1 });
    expect((await notifRows(conv))[0]).toMatchObject({ status: "gagal", error_category: expect.stringContaining("galat:") });
    const au = await q("select metadata, result from audit_log where action='ai_escalation.notify_error' and object_id=$1", [conv]);
    expect(au).toHaveLength(1);
    expect(JSON.stringify(au[0])).toContain("••••2002");
    expect(JSON.stringify(au[0])).not.toContain("15550002002");
    expect(await countUnnotifiedEscalations()).toBe(1);
    // baris macet
    await resetDb(); mock.reset();
    const y = await world();
    await configureNotify(y);
    const c2 = (await ask(y, "halo")).conv;
    const e2 = await manualEscalation(c2, y.team, "keluhan");
    const contact = (await q("select id from team_notify_contacts limit 1"))[0].id as string;
    await ownerQuery("insert into ai_escalation_notifications(escalation_id, contact_id, status, updated_at) values($1,$2,'diproses', now() - interval '1 minute')", [e2, contact]);
    expect(await countUnnotifiedEscalations()).toBe(0); // masih berjalan
    await ownerQuery("update ai_escalation_notifications set updated_at = now() - interval '10 minutes'");
    expect(await countUnnotifiedEscalations()).toBe(1); // macet ⇒ peringatan
  });
  it("N-4: alasan tambahan (komersial = lead panas, haccp_akhir = lead HACCP) cukup diaktifkan di pengaturan organisasi — tanpa perubahan kode", async () => {
    for (const alasan of ["komersial", "haccp_akhir"]) {
      await resetDb(); mock.reset();
      const x = await world();
      await configureNotify(x, { reasons: ["lead_b2b", "keluhan", "komersial", "haccp_akhir"] });
      const t = await turn(x, () => eskalasiData(alasan), "tanya cicilan");
      expect(templates(), alasan).toHaveLength(1);
      expect((await notifRows(t.conv))[0], alasan).toMatchObject({ status: "terkirim" });
    }
    await resetDb(); mock.reset();
    const y = await world();
    await configureNotify(y); // bawaan: komersial TIDAK diberitahukan
    await turn(y, () => eskalasiData("komersial"), "tanya cicilan");
    expect(templates()).toHaveLength(0);
  });
});

// ───────────── U17-09 (uji nyata Gate 4): eskalasi oleh AI harus tampil di filter/penanda "Eskalasi" inbox ─────────────
// Sebelumnya hanya tombol eskalasi manual yang mengisi `conversations.escalated_at`; jalur AI (pipeline jawab, batas balasan D-29, batas biaya) tidak,
// sehingga admin tidak melihat pelanggan yang minta bicara dengan manusia. Sekarang SEMUA jalur lewat setAiState (UPDATE atomik yang sama).
describe("@tahap-4 U17-09: eskalasi AI tampil di filter dan penanda Eskalasi inbox", () => {
  type C = { get: (p: string) => Promise<{ status: number; body: any }>; post: (p: string, b?: unknown) => Promise<{ status: number; body: any }> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const escAt = async (conv: string) => (await q("select escalated_at from conversations where id=$1", [conv]))[0].escalated_at as Date | null;
  /** Yang dilihat Admin Admisi: isi filter "Eskalasi", penanda per item, dan angka di navigasi. */
  async function seen(x: World) {
    const c = (await x.w.login(x.w.adminA)) as unknown as C;
    const l = await c.get("/api/v1/inbox/conversations?escalated=1");
    const all = await c.get("/api/v1/inbox/conversations");
    const nav = await c.get("/api/v1/inbox/nav");
    expect([l.status, all.status, nav.status]).toEqual([200, 200, 200]);
    return { ids: l.body.items.map((i: { id: string }) => i.id) as string[], total: l.body.total as number, marked: all.body.items.filter((i: { escalated: boolean }) => i.escalated).map((i: { id: string }) => i.id) as string[], navCount: nav.body.totals.escalated as number, c };
  }

  it("pipeline: model memutuskan eskalasi (keluhan) → escalated_at terisi; percakapan muncul di filter, bertanda, dan terhitung di navigasi; percakapan lain tidak", async () => {
    const x = await world();
    await inbound({ from: CUSTOMER2, text: "halo, tanya program" }); // pembanding: tidak dieskalasi
    const other = await convId(x.w.chA.id, CUSTOMER2);
    const { conv, job } = await ask(x, "Saya mau bicara dengan manusia, ada keluhan.");
    expect(await escAt(conv)).toBeNull();
    expect(await seen(x)).toMatchObject({ ids: [], total: 0, navCount: 0 });
    await fast(job!);
    expect(await run(job!, prov(() => eskalasi("keluhan")).provider)).toMatchObject({ status: "ditahan" });
    expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect(await escAt(conv)).toBeInstanceOf(Date);
    expect(await escAt(other)).toBeNull();
    expect(await seen(x)).toMatchObject({ ids: [conv], total: 1, marked: [conv], navCount: 1 });
  });
  it("eskalasi AI yang gagal dirutekan (tim tujuan nonaktif) tetap tampil — justru kasus yang paling mudah terlewat", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Saya komplain.");
    await ownerQuery("update teams set is_active = false where id = $1", [x.team]);
    await fast(job!);
    expect(await run(job!, prov(() => eskalasi("keluhan")).provider)).toMatchObject({ status: "ditahan" });
    expect((await q("select routed from ai_escalations where conversation_id=$1", [conv]))[0].routed).toBe(false);
    expect(await escAt(conv)).toBeInstanceOf(Date);
    expect((await seen(x)).ids).toEqual([conv]);
  });
  it("batas balasan AI per jam (D-29) → AI Off 'eskalasi' → tampil di filter Eskalasi", async () => {
    const x = await world();
    await ownerQuery("update org_settings set ai_reply_limit_per_hour = 1");
    const { conv, job } = await ask(x, "halo");
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at) select $1, channel_id, 'keluar','ai','text','balasan sebelumnya','terkirim', now() - interval '5 minutes' from conversations where id=$1", [conv]);
    await ownerQuery("update messages set received_at = now() - interval '10 minutes' where conversation_id=$1 and direction='masuk'", [conv]);
    await fast(job!);
    await ownerQuery("update messages set received_at = now() - interval '20 minutes' where conversation_id=$1 and direction='keluar'", [conv]); // pola tes D-29 di atas: balasan lama bukan "sudah dijawab"
    expect(await run(job!, prov(() => jawab("Baik.")).provider)).toMatchObject({ status: "ditahan", reason: "batas_balasan_ai" });
    expect(await escAt(conv)).toBeInstanceOf(Date);
    expect(await seen(x)).toMatchObject({ ids: [conv], navCount: 1 });
  });
  it("batas biaya AI tercapai → percakapan aktif dalam jendela dieskalasi ke admin → tampil di filter Eskalasi", async () => {
    const x = await world();
    const { conv } = await ask(x, "halo");
    const { tripBudget } = await import("@/modules/ai-agents");
    expect((await tripBudget("batas_bulanan")).escalated).toBe(1);
    expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect(await seen(x)).toMatchObject({ ids: [conv], navCount: 1 });
  });
  it("hanya alasan 'eskalasi' yang menandai: ambil alih/matikan tidak; eskalasi manual SETELAH ambil alih (status tidak berubah) tetap menandai; waktu eskalasi pertama dipertahankan", async () => {
    const x = await world();
    const { conv } = await ask(x, "halo");
    const { c } = await seen(x);
    const ai = (action: string) => c.post(`/api/v1/conversations/${conv}/ai`, { action });
    expect((await ai("ambil_alih")).body).toMatchObject({ changed: true });
    expect(await escAt(conv)).toBeNull();
    expect((await seen(x)).ids).toEqual([]);
    await ai("aktifkan");
    await ai("matikan");
    expect(await escAt(conv)).toBeNull();
    expect((await ai("eskalasi")).body).toMatchObject({ changed: false }); // sudah Off (manual): status tidak berubah, penanda tetap terisi (perilaku lama dipertahankan)
    const first = await escAt(conv);
    expect(first).toBeInstanceOf(Date);
    await ownerQuery("update conversations set escalated_at = '2026-01-02T03:04:05Z' where id=$1", [conv]);
    await ai("aktifkan");
    expect((await ai("eskalasi")).body).toMatchObject({ changed: true }); // Aktif → Off 'eskalasi' lewat setAiState: waktu lama TIDAK ditimpa
    expect((await escAt(conv))!.toISOString()).toBe("2026-01-02T03:04:05.000Z");
    expect((await seen(x)).ids).toEqual([conv]);
  });
});

describe("@tahap-4 sapaan D-38 (penegasan 8 Des 2026, temuan U17-08): nama pelanggan selalu didahului Pak/Bu", () => {
  const SAPA = "Nama saya Andi, dari Bandung. Siapa yang menjabat sekarang?";
  it("jawaban pertama sudah memakai 'Pak Andi' → terkirim apa adanya, SATU panggilan model (tanpa perbaikan)", async () => {
    const t = await turn(await world(), () => jawab("Saat ini, Pak Andi, jabatan itu dipegang tim kami.", { nama_pelanggan: "Andi" }), SAPA);
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(1);
    expect(sentBody()).toBe("Saat ini, Pak Andi, jabatan itu dipegang tim kami.");
  });
  it("kasus U17-08: jawaban menyebut 'Andi' tanpa gelar → SATU perbaikan (koreksi sistem menyebut Pak/Bu) → jawaban baru 'Pak Andi' terkirim; dua run tercatat", async () => {
    const t = await turn(await world(), (n) => (n === 1 ? jawab("Saat ini, Andi menjabat sebagai kepala.", { nama_pelanggan: "Andi" }) : jawab("Saat ini, Pak Andi menjabat sebagai kepala.", { nama_pelanggan: "Andi" })), SAPA);
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(2);
    expect(sentBody()).toBe("Saat ini, Pak Andi menjabat sebagai kepala.");
    const koreksi = t.p.seen[1]!.messages.at(-1)!.content;
    expect(koreksi).toContain("KOREKSI SISTEM");
    expect(koreksi).toContain('"Pak" atau "Bu"');
    expect((await q("select purpose from ai_runs order by created_at")).map((r) => r.purpose)).toEqual(["jawab", "jawab"]);
  });
  it("perbaikan masih tanpa gelar → eskalasi validasi:sapaan_nama (tepat 2 panggilan, 0 pesan jawaban ke pelanggan)", async () => {
    const t = await turn(await world(), () => jawab("Saat ini, Andi menjabat sebagai kepala.", { nama_pelanggan: "Andi" }), SAPA);
    expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:sapaan_nama" });
    expect(t.p.seen).toHaveLength(2);
    expect(answerSends()).toHaveLength(0);
  });
  it("nama yang dinyatakan model TIDAK pernah diketik pelanggan (tebakan dari nomor/profil) → ditahan sapaan:nama_bukan_dari_pelanggan, tanpa perbaikan", async () => {
    const t = await turn(await world(), () => jawab("Halo Pak Budi.", { nama_pelanggan: "Budi" }), SAPA);
    expect(t.r).toMatchObject({ status: "ditahan", reason: "sapaan:nama_bukan_dari_pelanggan" });
    expect(t.p.seen).toHaveLength(1);
    expect(answerSends()).toHaveLength(0);
  });
  it("nama tidak sah (angka/emoji/kalimat) → ditahan sapaan:nama_tidak_sah, tanpa perbaikan", async () => {
    const t = await turn(await world(), () => jawab("Halo.", { nama_pelanggan: "Andi123" }), SAPA);
    expect(t.r).toMatchObject({ status: "ditahan", reason: "sapaan:nama_tidak_sah" });
    expect(t.p.seen).toHaveLength(1);
    expect(answerSends()).toHaveLength(0);
  });
  it("tanpa nama_pelanggan (nama belum disebut; sapaan bawaan Bapak/Ibu) → perilaku lama: terkirim", async () => {
    const t = await turn(await world(), () => jawab("Baik Bapak/Ibu, boleh tahu nama dan kota asal Anda?"), "info program");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(1);
  });
});
