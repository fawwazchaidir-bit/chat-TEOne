/**
 * @tahap-4 Simulator AI terisolasi (butir 13, ADR-0026; prompt §14): "0 efek ke WhatsApp, status chat, label, pipeline, follow-up".
 * Model = provider TIRUAN yang disuntikkan; Meta = mock Graph lokal; semua data SINTETIS. Hasil = TERBUKTI SIMULASI.
 * Bukti isolasi bersifat GENERIK: sidik jari (md5 seluruh baris) SEMUA tabel sebelum/sesudah banyak skenario; hanya `ai_runs` dan `audit_log` boleh berubah.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db/client";
import { AppError } from "@/lib/errors";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, runCompletion, tripBudget, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { loadPermissionSet } from "@/modules/roles-permissions/loader";
import { SIM_MAX_CHARS, SIM_MAX_TURNS, listSimulatable, runSimulation, type SimInput } from "@/modules/ai-simulator";
import type { Ctx } from "@/modules/shared/context";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { AGENT_CONFIG, URL_PENDAFTARAN, world, type World } from "../helpers/ai-world";
import { convId, enableFlag, grants, inbound, makeTeam } from "../helpers/inbox";
import { loginFull, makeRole, makeSuperAdminSession, makeUser } from "../helpers/fixtures";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; delete process.env.AI_SIMULATOR_DAILY_RUNS_PER_USER; delete process.env.AI_SIMULATOR_BUDGET_SHARE; resetEnvCacheForTests(); await enableFlag("ai_agents"); });
afterEach(() => { resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 11, completionTokens: 7, totalTokens: 18, costUsd: 0.001 }, httpStatus: 200, latencyMs: 5 });
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
const eskalasi = (alasan: string, ringkasan = "ringkasan uji") => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult | Promise<CompletionResult>) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const KPK_Q = "Apakah pelatihan KPK-CONTOH online?";

/** Ctx tingkat layanan (sama dengan yang dibangun `apiFull`): pengguna nyata di DB + izin dari peran. */
async function ctxFor(o: { superAdmin?: boolean; perms?: Array<{ permission: string; scopeAll?: boolean; channelIds?: string[] }> } = {}): Promise<Ctx> {
  const role = o.perms ? await makeRole(`Peran uji ${randomUUID().slice(0, 6)}`, o.perms) : null;
  const u = await makeUser({ superAdmin: o.superAdmin ?? false, roleIds: role ? [role.id] : [] });
  return {
    user: { id: u.id, email: u.email, name: "Penguji", isSuperAdmin: o.superAdmin ?? false, mustChangePassword: false, totpEnabled: false, totpRequired: false, requires2fa: false },
    sessionTokenHash: "x", csrfToken: "x", stage: "full", correlationId: randomUUID(), ip: null, userAgent: null,
    perms: await loadPermissionSet(getDb(), u.id, o.superAdmin ?? false),
  };
}
const sim = (ctx: Ctx, w: World, text: string, deps: { provider: AiProvider }, o: Partial<SimInput> = {}) => runSimulation(ctx, { agentId: w.agent.id, target: "terbit", turns: [{ role: "user", content: text }], ...o }, deps);

/** Sidik jari SEMUA tabel base di schema public (md5 seluruh baris, urut), kecuali tabel yang dikecualikan. */
async function fingerprint(except: string[] = ["ai_runs", "audit_log"]): Promise<Record<string, string>> {
  const tables = (await q("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")).map((r) => r.table_name as string).filter((t) => !except.includes(t));
  const out: Record<string, string> = {};
  for (const t of tables) out[t] = (await q(`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) h from "${t}" x`))[0].h as string;
  return out;
}

describe("@tahap-4 simulator: isolasi generik (0 efek di luar ai_runs dan audit_log)", () => {
  it("banyak skenario (jawab, tautan, eskalasi model per alasan, keluaran tidak valid, galat model, pelanggaran penjaga, versi draft) TIDAK mengubah satu baris pun di tabel lain; Graph 0 panggilan", async () => {
    const x = await world();
    await enableFlag("ai_simulation");
    await inbound({ text: KPK_Q }); // percakapan nyata + job `ai_reply` menunggu: harus tetap persis sama
    const conv = await convId(x.w.chA.id);
    const ctx = await ctxFor({ superAdmin: true });
    const before = await fingerprint();
    const convBefore = (await q("select ai_status, ai_version, team_id from conversations where id=$1", [conv]))[0]!;
    const runsBefore = Number((await q("select count(*)::int n from ai_runs"))[0].n);
    expect(Object.keys(before).length).toBeGreaterThan(30); // benar-benar menyapu seluruh skema, bukan beberapa tabel

    const scripts: Array<[string, CompletionResult | ((n: number) => CompletionResult)]> = [
      [KPK_Q, jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom. Boleh saya tahu nama dan kota asal Bapak/Ibu?")],
      ["Mau daftar KPK-CONTOH", jawab("Silakan daftar lewat tautan berikut.", { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true })],
      ["Saya mau komplain", eskalasi("keluhan")],
      ["Kami perusahaan, mau in-house", eskalasi("lead_b2b")],
      ["Mau bicara dengan orang", eskalasi("minta_manusia")],
      ["Apakah kamu AI?", jawab("Saya adalah AI asisten.")], // pelanggaran identitas → eskalasi oleh penjaga
      ["Berapa harganya?", jawab("Harganya Rp1.234.567.", { program: "KPK-CONTOH" })], // harga tidak dari jadwal → penjaga
      ["ngawur", ok("bukan json")],
      ["galat", { ok: false, category: "timeout", httpStatus: null, detail: "tes", latencyMs: 1 }],
    ];
    for (const [text, res] of scripts) {
      const p = prov(() => (typeof res === "function" ? res(1) : res));
      const r = await sim(ctx, x, text, { provider: p.provider });
      expect(r.simulasi).toBe(true);
      expect(p.seen.length).toBeGreaterThanOrEqual(1);
    }
    // versi draft juga tanpa efek
    await ownerQuery("insert into ai_agent_versions(agent_id, version_no, status, config) values($1,2,'draft',$2)", [x.agent.id, JSON.stringify(AGENT_CONFIG(x.team, { instruksi: "DRAFT" }))]);
    const fpBefore2 = await fingerprint();
    const pd = prov(() => jawab("Halo dari draft."));
    expect((await sim(ctx, x, "Halo", { provider: pd.provider }, { target: "draft" })).version.status).toBe("draft");
    expect(await fingerprint()).toEqual(fpBefore2);

    const after = await fingerprint();
    expect(after).toEqual({ ...before, ai_agent_versions: after.ai_agent_versions }); // satu-satunya perbedaan = baris draft yang ditambahkan SENDIRI oleh tes
    for (const t of Object.keys(before)) if (t !== "ai_agent_versions") expect(after[t], `tabel ${t} tidak boleh berubah`).toBe(before[t]);
    expect(mock.sends()).toHaveLength(0);
    // yang BOLEH berubah: ai_runs (purpose 'simulasi', biaya terhitung) + audit_log (tanpa isi chat)
    const runs = await q("select purpose from ai_runs order by created_at");
    expect(runs.length).toBeGreaterThan(runsBefore);
    expect(new Set(runs.slice(runsBefore).map((r) => r.purpose))).toEqual(new Set(["simulasi"]));
    // percakapan nyata utuh: AI masih aktif, versi tidak berubah, tidak ada pesan keluar, tidak ada eskalasi
    expect((await q("select ai_status, ai_version, team_id from conversations where id=$1", [conv]))[0]).toEqual(convBefore);
    expect(convBefore.ai_status).toBe("aktif");
    expect(await q("select 1 from messages where direction='keluar'")).toHaveLength(0);
    expect(await q("select 1 from ai_escalations")).toHaveLength(0);
    expect(await q("select status from automation_jobs where conversation_id=$1 and kind='ai_reply'", [conv])).toEqual([{ status: "menunggu" }]);
  });

  it("kill switch global menyala: simulator tetap berjalan (bukan otomatisasi) dan tidak menyentuh status kill switch; flag ai_answers mati tidak berpengaruh", async () => {
    const x = await world();
    await ownerQuery("insert into feature_flag_overrides(key, enabled) values('ai_answers', false) on conflict (key) do update set enabled=false");
    const ks = await q("select * from kill_switches").catch(() => []);
    const ctx = await ctxFor({ superAdmin: true });
    const before = await fingerprint();
    const r = await sim(ctx, x, KPK_Q, { provider: prov(() => jawab("Online lewat Zoom.")).provider });
    expect(r.outcome.kind).toBe("jawab");
    expect(await fingerprint()).toEqual(before);
    expect(await q("select * from kill_switches").catch(() => [])).toEqual(ks);
  });

  it("anggaran BERSAMA terlampaui (dihabiskan lalu lintas pelanggan): hasil batas_biaya; tabel lain tidak berubah selain efek penjaga biaya bersama (catatan ai_budget_trips + kill switch ai_reply) — jujur dan terbatas", async () => {
    const x = await world();
    // ADR-0027: plafon simulator (25% anggaran) diperiksa LEBIH DULU. Agar yang diuji tetap penjaga biaya BERSAMA, anggaran dihabiskan oleh lalu lintas pelanggan (purpose 'jawab'), bukan simulator.
    process.env.AI_MONTHLY_BUDGET_USD = "1"; process.env.AI_UNKNOWN_RUN_COST_USD = "0.05"; resetEnvCacheForTests();
    await q("insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at,cost_usd) values('jawab','test','openrouter','m','ok',now(),0.99)");
    const p = prov(() => jawab("tidak boleh sampai sini"));
    const counted: AiProvider = { ...p.provider, name: "openrouter" };
    const ctx = await ctxFor({ superAdmin: true });
    const before = await fingerprint(["ai_runs", "audit_log", "ai_budget_trips", "kill_switches"]);
    const r = await sim(ctx, x, KPK_Q, { provider: counted });
    expect(r.outcome).toMatchObject({ kind: "batas_biaya" });
    expect(p.seen).toHaveLength(0); // penjaga biaya menolak SEBELUM provider dipanggil
    // Efek penjaga biaya bersama (mekanisme yang sama untuk semua pemanggil, BUKAN efek simulator): catatan batas + kill switch fitur ai_reply. Percakapan tidak ada yang AI Aktif di dunia uji ini.
    expect(await fingerprint(["ai_runs", "audit_log", "ai_budget_trips", "kill_switches"])).toEqual(before);
    expect(await q("select reason from ai_budget_trips where resolved_at is null")).toEqual([{ reason: "batas_bulanan" }]);
    expect((await q("select engaged from kill_switches where scope_type='feature' and scope_ref='ai_reply'"))[0]).toMatchObject({ engaged: true });
    expect((await q("select purpose, status, error_category from ai_runs where purpose='simulasi'"))[0]).toMatchObject({ purpose: "simulasi", status: "gagal", error_category: "anggaran" });
  });

  it("catatan batas biaya terbuka: model TIDAK dipanggil sama sekali; hasil batas_biaya; tabel lain utuh", async () => {
    const x = await world();
    await tripBudget("batas_bulanan");
    const p = prov(() => jawab("x"));
    const ctx = await ctxFor({ superAdmin: true });
    const before = await fingerprint();
    const r = await sim(ctx, x, KPK_Q, { provider: p.provider });
    expect(r.outcome.kind).toBe("batas_biaya");
    expect(p.seen).toHaveLength(0);
    expect(await fingerprint()).toEqual(before);
    // pemeriksaan AWAL (bukan hanya penjaga di dalam runCompletion): tidak ada panggilan sama sekali ⇒ tidak ada baris ai_runs, run id kosong, audit menandai model:false
    expect(await q("select 1 from ai_runs")).toHaveLength(0);
    expect(r.runId).toBeNull();
    expect((await q("select metadata from audit_log where action='ai_simulator.run' and object_id=$1", [x.agent.id]))[0]!.metadata).toMatchObject({ outcome: "batas_biaya", model: false });
  });
});

describe("@tahap-4 simulator: hasil dan sumber", () => {
  it("jawab: teks, tautan oleh KODE dari jadwal terbuka, sumber (kartu + knowledge, versi), agent+versi+waktu, model/token/biaya, penanda SIMULASI; audit TANPA isi chat", async () => {
    const x = await world();
    const ctx = await ctxFor({ superAdmin: true });
    const SECRET_TEXT = "PESAN-RAHASIA-UJI-12345";
    const r = await sim(ctx, x, `Mau daftar KPK-CONTOH ${SECRET_TEXT}`, { provider: prov(() => jawab("Silakan daftar lewat tautan berikut.", { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true })).provider });
    expect(r).toMatchObject({ simulasi: true, agent: { id: x.agent.id, name: "Chelsea CONTOH", status: "aktif" }, version: { id: x.agent.versionId, no: 1, status: "terbit" }, turns: 1 });
    expect(r.label).toMatch(/^SIMULASI/);
    expect(Number.isNaN(Date.parse(r.at))).toBe(false);
    expect(r.outcome).toMatchObject({ kind: "jawab", link: { kode: "KPK-CONTOH", kodeBatch: "B-1" }, brief: null });
    if (r.outcome.kind === "jawab") expect(r.outcome.text).toContain(URL_PENDAFTARAN);
    expect(r.sources.map((s) => s.tipe).sort()).toEqual(["kartu", "knowledge"]);
    expect(r.sources.find((s) => s.tipe === "kartu")).toMatchObject({ nama: "Program KPK-CONTOH", kode: ["KPK-CONTOH"], versionNo: 1 });
    expect(r.sources.find((s) => s.tipe === "knowledge")).toMatchObject({ nama: "Panduan CONTOH", versionNo: 1 });
    expect(r.served).toMatchObject({ model: "mock/model", provider: "mock", promptTokens: 11, completionTokens: 7, costUsd: 0.001 });
    const audit = await q("select actor_label, metadata, object_id from audit_log where action='ai_simulator.run' and object_id=$1", [x.agent.id]);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.object_id).toBe(x.agent.id);
    expect(audit[0]!.metadata).toMatchObject({ target: "terbit", versionNo: 1, outcome: "jawab", turns: 1, runId: r.runId });
    expect(JSON.stringify(audit)).not.toContain(SECRET_TEXT);
    expect(JSON.stringify(await q("select * from ai_runs"))).not.toContain(SECRET_TEXT); // ai_runs tidak menyimpan isi prompt
  });

  it("eskalasi: alasan, tim tujuan, pesan pengantar (sama dengan yang dikirim pipeline), ringkasan pratinjau, rencana notifikasi (tanpa mengirim); ringkasan model TIDAK masuk audit", async () => {
    const x = await world();
    const ctx = await ctxFor({ superAdmin: true });
    const r = await sim(ctx, x, "Kami hotel, mau in-house", { provider: prov(() => eskalasi("lead_b2b", "RINGKASAN-MODEL-UNIK")).provider });
    expect(r.outcome).toMatchObject({ kind: "eskalasi", reason: "lead_b2b", trigger: "eskalasi_model:lead_b2b", routed: true, team: { id: x.team, name: "Tim Admisi (CONTOH)", active: true } });
    if (r.outcome.kind !== "eskalasi") throw new Error("harus eskalasi");
    expect(r.outcome.intro).toBe(renderIntro("lead_b2b", "Tim Admisi (CONTOH)"));
    expect(JSON.stringify(r.outcome.summary)).toContain("RINGKASAN-MODEL-UNIK");
    // org_settings bawaan: lead_b2b wajib tetapi channel/template belum dikonfigurasi → rencana jujur (PERINGATAN), tidak ada pengiriman
    expect(r.outcome.notify).toMatchObject({ required: true, configured: false, wouldSend: false });
    expect(r.outcome.notify.note).toMatch(/PERINGATAN/);
    expect(JSON.stringify(await q("select metadata from audit_log where action='ai_simulator.run' and object_id=$1", [x.agent.id]))).not.toContain("RINGKASAN-MODEL-UNIK");
    expect(mock.sends()).toHaveLength(0);
  });

  it("U7-01 (ADR-0037): keluhan yang dipilih model sebagai bantuan_pendaftaran → simulator memakai kode yang SAMA: alasan akhir keluhan, alasan pilihan model + ID penanda tampil dan masuk audit (tanpa isi chat)", async () => {
    const x = await world();
    const ctx = await ctxFor({ superAdmin: true });
    const r = await sim(ctx, x, "Link kelas belum saya terima", { provider: prov(() => eskalasi("bantuan_pendaftaran", "RINGKASAN-UNIK-U7")).provider });
    if (r.outcome.kind !== "eskalasi") throw new Error("harus eskalasi");
    expect(r.outcome).toMatchObject({ reason: "keluhan", trigger: "eskalasi_model:keluhan", alasanModel: "bantuan_pendaftaran", penandaKeluhan: ["belum_terima"] });
    expect(r.outcome.intro).toBe(renderIntro("keluhan", "Tim Admisi (CONTOH)"));
    const audit = JSON.stringify(await q("select metadata from audit_log where action='ai_simulator.run' and object_id=$1", [x.agent.id]));
    expect(audit).toContain("bantuan_pendaftaran");
    expect(audit).toContain("belum_terima");
    expect(audit).not.toMatch(/Link kelas|RINGKASAN-UNIK-U7/);
    const neg = await sim(ctx, x, "Saya belum daftar, caranya bagaimana?", { provider: prov(() => eskalasi("bantuan_pendaftaran")).provider });
    if (neg.outcome.kind !== "eskalasi") throw new Error("harus eskalasi");
    expect(neg.outcome.reason).toBe("bantuan_pendaftaran");
    expect(neg.outcome).not.toHaveProperty("alasanModel");
  });

  it("rencana notifikasi menghitung penerima aktif tim tujuan dan konfigurasi (tanpa mengirim)", async () => {
    const x = await world();
    const ch = x.w.chA.id;
    await ownerQuery("update org_settings set escalation_notify_channel_id=$1, escalation_notify_template='eskalasi_tim' where id=1", [ch]);
    await ownerQuery("insert into team_notify_contacts(team_id, label, identity_value, active) values($1,'A','6281290000101',true),($1,'B','6281290000102',false)", [x.team]); // guard-operational:allow-g3 — nomor karangan
    const r = await sim(await ctxFor({ superAdmin: true }), x, "Saya komplain", { provider: prov(() => eskalasi("keluhan")).provider });
    if (r.outcome.kind !== "eskalasi") throw new Error("harus eskalasi");
    expect(r.outcome.notify).toMatchObject({ required: true, configured: true, activeRecipients: 1, wouldSend: true });
    expect(await q("select 1 from ai_escalation_notifications")).toHaveLength(0);
    expect(mock.sends()).toHaveLength(0);
  });

  it("rencana notifikasi: terkonfigurasi tetapi tim TANPA penerima aktif ⇒ tidak akan dikirim dan ada PERINGATAN penerima", async () => {
    const x = await world();
    await ownerQuery("update org_settings set escalation_notify_channel_id=$1, escalation_notify_template='eskalasi_tim' where id=1", [x.w.chA.id]);
    await ownerQuery("insert into team_notify_contacts(team_id, label, identity_value, active) values($1,'Nonaktif','6281290000103',false)", [x.team]); // guard-operational:allow-g3 — nomor karangan
    const r = await sim(await ctxFor({ superAdmin: true }), x, "Saya komplain", { provider: prov(() => eskalasi("keluhan")).provider });
    if (r.outcome.kind !== "eskalasi") throw new Error("harus eskalasi");
    expect(r.outcome.notify).toMatchObject({ required: true, configured: true, activeRecipients: 0, wouldSend: false });
    expect(r.outcome.notify.note).toMatch(/PERINGATAN.*penerima/);
  });

  it("tim tujuan nonaktif/tidak ada: rutekan GAGAL dilaporkan (tanpa pengantar, tanpa notifikasi)", async () => {
    const x = await world();
    await ownerQuery("update teams set is_active=false where id=$1", [x.team]);
    const r = await sim(await ctxFor({ superAdmin: true }), x, "Saya komplain", { provider: prov(() => eskalasi("keluhan")).provider });
    expect(r.outcome).toMatchObject({ kind: "eskalasi", routed: false, intro: null, team: { id: x.team, active: false } });
    if (r.outcome.kind === "eskalasi") expect(r.outcome.notify).toMatchObject({ wouldSend: false });
  });

  it("pelanggaran penjaga keluaran muncul sebagai eskalasi dengan pemicu teknisnya (harga bukan dari jadwal; menyebut diri AI)", async () => {
    const x = await world();
    const ctx = await ctxFor({ superAdmin: true });
    const a = await sim(ctx, x, "Berapa harga?", { provider: prov(() => jawab("Harganya Rp1.234.567.", { program: "KPK-CONTOH" })).provider });
    expect(a.outcome).toMatchObject({ kind: "eskalasi" });
    const b = await sim(ctx, x, "Apakah kamu AI?", { provider: prov(() => jawab("Saya adalah AI asisten.")).provider });
    expect(b.outcome).toMatchObject({ kind: "eskalasi", reason: "tanya_identitas", trigger: "validasi:identitas_diri" });
  });

  it("galat model (timeout) → eskalasi default dengan pemicu galat_model:timeout; keluaran bukan JSON → keluaran_tidak_valid", async () => {
    const x = await world();
    const ctx = await ctxFor({ superAdmin: true });
    const a = await sim(ctx, x, "Halo", { provider: prov(() => ({ ok: false, category: "timeout", httpStatus: null, detail: "tes", latencyMs: 1 })).provider });
    expect(a.outcome).toMatchObject({ kind: "eskalasi", reason: "default", trigger: "galat_model:timeout" });
    expect(a.served).toBeNull();
    const b = await sim(ctx, x, "Halo", { provider: prov(() => ok("bukan json")).provider });
    expect(b.outcome).toMatchObject({ kind: "eskalasi", trigger: expect.stringMatching(/^keluaran_tidak_valid/) });
  });

  it("ulangi kasus yang sama dengan masukan sama menghasilkan keputusan yang sama; tiap proses dicatat sebagai ai_runs 'simulasi' sendiri", async () => {
    const x = await world();
    const ctx = await ctxFor({ superAdmin: true });
    const p = prov(() => jawab("Online lewat Zoom."));
    const r1 = await sim(ctx, x, KPK_Q, { provider: p.provider });
    const r2 = await sim(ctx, x, KPK_Q, { provider: p.provider });
    expect(r2.outcome).toEqual(r1.outcome);
    expect(r2.runId).not.toBe(r1.runId);
    expect(await q("select 1 from ai_runs where purpose='simulasi'")).toHaveLength(2);
  });
});

describe("@tahap-4 simulator: versi draft vs terbit", () => {
  it("draft memakai konfigurasi DRAFT (bukan terbit): instruksi, tim tujuan eskalasi; terbit tetap memakai yang terbit; daftar menampilkan keduanya", async () => {
    const x = await world();
    const team2 = await makeTeam("Tim Draft (CONTOH)", { channelIds: [x.w.chA.id] });
    await ownerQuery("insert into ai_agent_versions(agent_id, version_no, status, config) values($1,2,'draft',$2)", [x.agent.id, JSON.stringify(AGENT_CONFIG(team2, { instruksi: "INSTRUKSI-DRAFT-UNIK" }))]);
    const ctx = await ctxFor({ superAdmin: true });
    const pd = prov(() => eskalasi("default"));
    const d = await sim(ctx, x, "Halo", { provider: pd.provider }, { target: "draft" });
    expect(d.version).toMatchObject({ no: 2, status: "draft" });
    expect(pd.seen[0]!.messages.map((m) => m.content).join("\n")).toContain("INSTRUKSI-DRAFT-UNIK");
    expect(d.outcome).toMatchObject({ kind: "eskalasi", team: { id: team2, name: "Tim Draft (CONTOH)" } });
    const pt = prov(() => eskalasi("default"));
    const t = await sim(ctx, x, "Halo", { provider: pt.provider });
    expect(t.version).toMatchObject({ no: 1, status: "terbit" });
    expect(pt.seen[0]!.messages.map((m) => m.content).join("\n")).not.toContain("INSTRUKSI-DRAFT-UNIK");
    expect(t.outcome).toMatchObject({ team: { id: x.team } });
    const list = await listSimulatable(ctx);
    expect(list.find((a) => a.id === x.agent.id)).toMatchObject({ versions: expect.arrayContaining([{ target: "terbit", no: 1 }, { target: "draft", no: 2 }]) });
  });

  it("agent NONAKTIF tetap dapat disimulasikan (tanpa efek); versi yang tidak ada → 404", async () => {
    const x = await world();
    const ctx = await ctxFor({ superAdmin: true });
    await ownerQuery("update ai_channel_agents set ended_at = now() where agent_id=$1", [x.agent.id]);
    await ownerQuery("update ai_agents set status='nonaktif' where id=$1", [x.agent.id]);
    const r = await sim(ctx, x, "Halo", { provider: prov(() => jawab("Halo juga.")).provider });
    expect(r.agent.status).toBe("nonaktif");
    await expect(sim(ctx, x, "Halo", { provider: prov(() => jawab("x")).provider }, { target: "draft" })).rejects.toMatchObject({ status: 404 });
    await expect(runSimulation(ctx, { agentId: randomUUID(), target: "terbit", turns: [{ role: "user", content: "x" }] })).rejects.toMatchObject({ status: 404 });
  });
});

describe("@tahap-4 simulator: kode yang SAMA dengan pipeline nyata (paritas)", () => {
  it("jawaban: teks simulator = teks yang benar-benar dikirim pipeline untuk masukan setara (tautan dari kode)", async () => {
    const x = await world();
    const script = () => jawab("Silakan daftar lewat tautan berikut.", { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true });
    const s = await sim(await ctxFor({ superAdmin: true }), x, "Mau daftar KPK-CONTOH", { provider: prov(script).provider });
    await inbound({ text: "Mau daftar KPK-CONTOH" });
    const conv = await convId(x.w.chA.id);
    const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply'", [conv]))[0].id as string;
    await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id=$1", [job]);
    expect(await runAutomationJob(job, { provider: prov(script).provider })).toMatchObject({ status: "selesai" });
    const sent = (mock.sends()[0]!.json as { text: { body: string } }).text.body;
    if (s.outcome.kind !== "jawab") throw new Error("harus jawab");
    expect(s.outcome.text).toBe(sent);
    expect(s.outcome.link).toMatchObject({ kode: "KPK-CONTOH", kodeBatch: "B-1" });
  });

  it("eskalasi: alasan, tim, dan pesan pengantar simulator = ai_escalations + pesan yang benar-benar dikirim pipeline", async () => {
    const x = await world();
    const script = () => eskalasi("lead_b2b", "Hotel contoh");
    const s = await sim(await ctxFor({ superAdmin: true }), x, "Kami hotel, mau in-house", { provider: prov(script).provider });
    await inbound({ text: "Kami hotel, mau in-house" });
    const conv = await convId(x.w.chA.id);
    const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply'", [conv]))[0].id as string;
    await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id=$1", [job]);
    await runAutomationJob(job, { provider: prov(script).provider });
    const [e] = await q("select reason, team_id, routed from ai_escalations where conversation_id=$1", [conv]);
    if (s.outcome.kind !== "eskalasi") throw new Error("harus eskalasi");
    expect(s.outcome).toMatchObject({ reason: e.reason, routed: e.routed, team: { id: e.team_id } });
    const intro = mock.sends().map((m) => (m.json as { text?: { body: string } }).text?.body).filter(Boolean);
    expect(intro).toContain(s.outcome.intro);
    const [stored] = await q("select summary from ai_escalations where conversation_id=$1", [conv]);
    expect(s.outcome.summary).toEqual(stored.summary); // pratinjau ringkasan = ringkasan yang benar-benar disimpan
  });
});

describe("@tahap-4 simulator: izin, flag, validasi (API)", () => {
  const url = "/api/v1/ai-simulator";
  const turn = (t: string) => ({ role: "user" as const, content: t });

  it("tanpa sesi 401; tanpa izin `ai.simulator` 403 (juga bila hanya dicakup satu channel); flag ai_agents mati 404; Super Admin dan peran berizin cakupan SEMUA lolos", async () => {
    const x = await world();
    const body = { agentId: x.agent.id, target: "terbit", turns: [turn("Halo")] };
    expect((await (await import("../helpers/api")).rawCall("POST", url, { body, headers: { origin: "http://localhost:3000" } })).status).toBe(401);
    const none = await loginFull(await makeUser({ name: "Tanpa izin" }));
    await none.refresh();
    expect((await none.get(url)).status).toBe(403);
    expect((await none.post(url, body)).status).toBe(403);
    const scoped = await loginFull(await makeUser({ roleIds: [(await makeRole("Simulator satu channel", grants(["ai.simulator"], [x.w.chA.id]))).id] }));
    await scoped.refresh();
    expect((await scoped.post(url, body)).status).toBe(403); // baris LAMA "per channel" (sebelum ADR-0027) tidak pernah memberi akses: gagal-tertutup, bukan "tampak aktif"
    const allowed = await loginFull(await makeUser({ roleIds: [(await makeRole("Simulator semua", [{ permission: "ai.simulator", scopeAll: true }])).id] }));
    await allowed.refresh();
    const ok1 = await allowed.post(url, body);
    expect(ok1.status).toBe(200);
    expect(ok1.body).toMatchObject({ simulasi: true, agent: { id: x.agent.id }, version: { status: "terbit" } });
    expect((await allowed.get(url)).body.items[0]).toMatchObject({ id: x.agent.id });
    await ownerQuery("insert into feature_flag_overrides(key, enabled) values('ai_agents', false) on conflict (key) do update set enabled=false");
    expect((await allowed.post(url, body)).status).toBe(404);
    expect((await allowed.get(url)).status).toBe(404);
  });

  it("izin kembali ditolak bila ada penolakan spesifik pengguna (default menolak; penolakan mengalahkan izin peran)", async () => {
    const x = await world();
    const u = await makeUser({ roleIds: [(await makeRole("Simulator semua 2", [{ permission: "ai.simulator", scopeAll: true }])).id] });
    await ownerQuery("insert into user_grants(user_id, permission, effect, scope_all, channel_ids) values($1,'ai.simulator','deny',false,$2)", [u.id, `{${x.w.chA.id}}`]);
    const c = await loginFull(u);
    await c.refresh();
    expect((await c.post(url, { agentId: x.agent.id, target: "terbit", turns: [turn("Halo")] })).status).toBe(403);
  });

  it("validasi masukan: giliran terakhir harus pelanggan; maks giliran dan karakter; kunci asing; ID/target tidak sah → 400", async () => {
    const x = await world();
    const c = await loginFull(await makeUser({ roleIds: [(await makeRole("Simulator semua 3", [{ permission: "ai.simulator", scopeAll: true }])).id] }));
    await c.refresh();
    const base = { agentId: x.agent.id, target: "terbit" };
    const bad = async (b: unknown) => (await c.post(url, b)).status;
    expect(await bad({ ...base, turns: [] })).toBe(400);
    expect(await bad({ ...base, turns: [{ role: "assistant", content: "Halo" }] })).toBe(400);
    expect(await bad({ ...base, turns: [turn("   ")] })).toBe(400);
    expect(await bad({ ...base, turns: [turn("x".repeat(SIM_MAX_CHARS + 1))] })).toBe(400);
    expect(await bad({ ...base, turns: Array.from({ length: SIM_MAX_TURNS + 1 }, () => turn("a")) })).toBe(400);
    expect(await bad({ ...base, turns: [turn("a")], extra: 1 })).toBe(400);
    expect(await bad({ ...base, agentId: "bukan-uuid", turns: [turn("a")] })).toBe(400);
    expect(await bad({ ...base, target: "lain", turns: [turn("a")] })).toBe(400);
    expect(await q("select 1 from ai_runs")).toHaveLength(0); // masukan tidak sah tidak pernah memanggil model
  });

  it("konfigurasi agent bukan format agent-v1 ditolak (400) tanpa memanggil model", async () => {
    await world();
    const ctx = await ctxFor({ superAdmin: true });
    const id = (await q("insert into ai_agents(name) values('Agent lama (CONTOH)') returning id"))[0].id as string;
    await ownerQuery("insert into ai_agent_versions(agent_id, version_no, status, config) values($1,1,'draft',$2)", [id, JSON.stringify({ skema: "agent-spec-teks-v0", agentSpecMd: "teks" })]);
    const p = prov(() => jawab("x"));
    await expect(runSimulation(ctx, { agentId: id, target: "draft", turns: [turn("a")] }, { provider: p.provider })).rejects.toMatchObject({ status: 400 });
    expect(p.seen).toHaveLength(0);
  });
});


describe("@tahap-4 simulator: izin GLOBAL (ADR-0027; audit A-3)", () => {
  it("izin `ai.simulator` hanya dapat diberikan untuk SEMUA channel: per channel ditolak saat disimpan (400 SCOPE_NOT_SUPPORTED), bukan diterima lalu selalu 403", async () => {
    const x = await world();
    const sa = (await makeSuperAdminSession()).client;
    const role = (await sa.post("/api/v1/roles", { name: "Peran simulator global" })).body;
    const perChannel = await sa.put(`/api/v1/roles/${role.id}/grants`, { grants: [{ permission: "ai.simulator", scopeAll: false, channelIds: [x.w.chA.id] }] });
    expect(perChannel.status).toBe(400);
    expect(perChannel.body.error.code).toBe("SCOPE_NOT_SUPPORTED");
    const global = await sa.put(`/api/v1/roles/${role.id}/grants`, { grants: [{ permission: "ai.simulator", scopeAll: true, channelIds: [] }] });
    expect(global.status).toBe(200);
    // yang diterima server = yang benar-benar berfungsi
    const u = await makeUser({ roleIds: [role.id] });
    const c = await loginFull(u);
    await c.refresh();
    expect((await c.get("/api/v1/ai-simulator")).status).toBe(200);
  });

  it("penolakan spesifik pengguna pada izin global mengalahkan peran (juga bila baris lama bercakupan channel)", async () => {
    const x = await world();
    const u = await makeUser({ roleIds: [(await makeRole("Simulator global 2", [{ permission: "ai.simulator", scopeAll: true }])).id] });
    await ownerQuery("insert into user_grants(user_id, permission, effect, scope_all, channel_ids) values($1,'ai.simulator','deny',true,'{}')", [u.id]);
    const c = await loginFull(u);
    await c.refresh();
    expect((await c.get("/api/v1/ai-simulator")).status).toBe(403);
    const u2 = await makeUser({ roleIds: [(await makeRole("Simulator global 3", [{ permission: "ai.simulator", scopeAll: true }])).id] });
    await ownerQuery("insert into user_grants(user_id, permission, effect, scope_all, channel_ids) values($1,'ai.simulator','deny',false,$2)", [u2.id, `{${x.w.chA.id}}`]); // baris lama
    const c2 = await loginFull(u2);
    await c2.refresh();
    expect((await c2.get("/api/v1/ai-simulator")).status).toBe(403); // izin global ⇒ penolakan per channel dibaca sebagai penolakan menyeluruh (lebih ketat, aman)
  });
});

describe("@tahap-4 simulator: pembatas per pengguna dan plafon bulanan (ADR-0027; audit A-2)", () => {
  const simRuns = async (userId?: string) => Number((await q(`select count(*)::int n from ai_runs where purpose='simulasi'${userId ? " and created_by=$1" : ""}`, userId ? [userId] : []))[0].n);
  const simAudits = async () => Number((await q("select count(*)::int n from audit_log where action='ai_simulator.run'"))[0].n);
  const tryRun = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as AppError);
  const insertRun = (o: { purpose?: string; env?: string; provider?: string; cost?: number | null; status?: string; createdBy?: string | null; ago?: string }) => q(
    `insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at,cost_usd,created_by,created_at) values($1,$7,$2,'m',$3,now(),$4,$5, now() - $6::interval)`,
    [o.purpose ?? "simulasi", o.provider ?? "mock", o.status ?? "ok", o.cost ?? null, o.createdBy ?? null, o.ago ?? "0 seconds", o.env ?? "test"]);
  const limits = (daily: number, o: { budget?: number; share?: number; estimate?: number } = {}) => {
    process.env.AI_SIMULATOR_DAILY_RUNS_PER_USER = String(daily);
    if (o.budget !== undefined) process.env.AI_MONTHLY_BUDGET_USD = String(o.budget);
    if (o.share !== undefined) process.env.AI_SIMULATOR_BUDGET_SHARE = String(o.share);
    if (o.estimate !== undefined) process.env.AI_UNKNOWN_RUN_COST_USD = String(o.estimate);
    resetEnvCacheForTests();
  };

  it("jatah harian per pengguna: setelah jatah habis ditolak 429 SEBELUM model dipanggil (0 panggilan provider, 0 baris ai_runs, 0 audit baru); pengguna lain tidak terpengaruh; sisa jatah dilaporkan; ai_runs mencatat siapa", async () => {
    const x = await world();
    limits(3);
    const p = prov(() => jawab("Online lewat Zoom."));
    const a = await ctxFor({ superAdmin: true });
    const b = await ctxFor({ superAdmin: true });
    for (const [i, remaining] of [2, 1, 0].entries()) {
      const r = await sim(a, x, KPK_Q, { provider: p.provider });
      expect(r.quota.daily).toMatchObject({ limit: 3, used: i + 1, remaining });
      expect(r.quota.blocked).toBe(remaining === 0 ? "harian" : null);
    }
    const runsBefore = await simRuns(); const auditsBefore = await simAudits(); const calls = p.seen.length;
    const err = await tryRun(sim(a, x, KPK_Q, { provider: p.provider }));
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ status: 429, code: "SIMULATOR_QUOTA", details: { kind: "harian" } });
    expect((err!.details as { retryAfterSeconds: number }).retryAfterSeconds).toBeGreaterThanOrEqual(60);
    expect(p.seen).toHaveLength(calls); // model tidak dipanggil
    expect(await simRuns()).toBe(runsBefore); // tidak ada baris ai_runs baru
    expect(await simAudits()).toBe(auditsBefore);
    // pengguna lain punya jatah sendiri
    const rb = await sim(b, x, KPK_Q, { provider: p.provider });
    expect(rb.quota.daily).toMatchObject({ used: 1, remaining: 2 });
    expect((await q("select distinct created_by from ai_runs where purpose='simulasi' order by 1")).map((r) => r.created_by).sort()).toEqual([a.user.id, b.user.id].sort());
    expect(await simRuns(a.user.id)).toBe(3);
  });

  it("yang dihitung hanya panggilan simulasi pengguna itu pada hari berjalan: hari lain, pengguna lain, dan purpose lain (jawaban pelanggan) tidak mengurangi jatah", async () => {
    const x = await world();
    limits(2);
    const a = await ctxFor({ superAdmin: true });
    const other = randomUUID();
    await insertRun({ createdBy: a.user.id, ago: "2 days" }); // kemarin-lusa
    await insertRun({ purpose: "jawab", createdBy: a.user.id }); // bukan simulasi
    await insertRun({ purpose: "set_uji", createdBy: a.user.id });
    await insertRun({ env: "staging", createdBy: a.user.id }); // lingkungan lain
    await insertRun({ createdBy: other }); await insertRun({ createdBy: other }); await insertRun({ createdBy: null });
    const p = prov(() => jawab("ok"));
    expect((await sim(a, x, KPK_Q, { provider: p.provider })).quota.daily).toMatchObject({ used: 1, remaining: 1 });
    expect((await sim(a, x, KPK_Q, { provider: p.provider })).quota.daily).toMatchObject({ used: 2, remaining: 0 });
    expect(await tryRun(sim(a, x, KPK_Q, { provider: p.provider }))).toMatchObject({ code: "SIMULATOR_QUOTA", details: { kind: "harian" } });
  });

  it("plafon bulanan simulator (bagian dari anggaran): terlampaui ⇒ 429 SEBELUM model dipanggil; batas dinaikkan ⇒ jalan lagi; biaya purpose lain tidak mengisi plafon; panggilan blokir tidak menambah ai_runs", async () => {
    const x = await world();
    limits(100, { budget: 1, share: 0.25, estimate: 0.05 });
    const a = await ctxFor({ superAdmin: true });
    await insertRun({ provider: "openrouter", cost: 0.24, createdBy: randomUUID() }); // pemakaian simulator oleh orang lain
    await insertRun({ purpose: "jawab", provider: "openrouter", cost: 0.5 }); // lalu lintas pelanggan: bukan bagian plafon simulator
    const p = prov(() => jawab("ok"));
    const runs = await simRuns();
    const err = await tryRun(sim(a, x, KPK_Q, { provider: p.provider }));
    expect(err).toMatchObject({ status: 429, code: "SIMULATOR_QUOTA", details: { kind: "plafon_bulanan" } });
    expect(p.seen).toHaveLength(0);
    expect(await simRuns()).toBe(runs);
    limits(100, { budget: 1, share: 0.5, estimate: 0.05 }); // 0,24 + 0,05 ≤ 0,5
    const r = await sim(a, x, KPK_Q, { provider: p.provider });
    expect(r.outcome.kind).toBe("jawab");
    expect(r.quota.monthly).toMatchObject({ capUsd: 0.5, share: 0.5, exhausted: false });
  });

  it("simulator TIDAK dapat menghabiskan anggaran bersama: setelah plafon simulator tercapai, jawaban AI ke pelanggan (purpose 'jawab') tetap dilayani penjaga biaya bersama", async () => {
    const x = await world();
    limits(100, { budget: 1, share: 0.25, estimate: 0.05 });
    const a = await ctxFor({ superAdmin: true });
    await insertRun({ provider: "openrouter", cost: 0.2, createdBy: randomUUID() }); // 0,20 + cadangan 0,05 = 0,25 ≤ plafon: satu simulasi masih boleh
    const p = prov(() => jawab("ok"));
    const counted: AiProvider = { ...p.provider, name: "openrouter" };
    const first = await sim(a, x, KPK_Q, { provider: counted });
    expect(first.outcome.kind).toBe("jawab"); // biaya tercatat 0,001 ⇒ 0,201 + 0,05 > 0,25
    expect(first.quota).toMatchObject({ blocked: "plafon_bulanan" });
    expect(await tryRun(sim(a, x, KPK_Q, { provider: counted }))).toMatchObject({ code: "SIMULATOR_QUOTA", details: { kind: "plafon_bulanan" } });
    // anggaran bersama masih lapang (≈ 0,2 dari 1): jawaban pelanggan tidak terhenti dan tidak ada catatan batas biaya
    const reply = await runCompletion({ purpose: "jawab", provider: counted, request: { model: "anthropic/claude-haiku-5-5", maxTokens: 50, temperature: 0, messages: [{ role: "user", content: "Halo" }] } });
    expect(reply.result.ok).toBe(true);
    expect(await q("select 1 from ai_budget_trips")).toHaveLength(0);
  });

  it("API: GET memuat jatah; POST melewati jatah ⇒ 429 SIMULATOR_QUOTA + Retry-After; UI tahu sisa jatah dari hasil", async () => {
    const x = await world();
    limits(1);
    const c = (await makeSuperAdminSession()).client;
    const url = "/api/v1/ai-simulator";
    const g = await c.get(url);
    expect(g.status).toBe(200);
    expect(g.body.quota).toMatchObject({ daily: { limit: 1, used: 0, remaining: 1 }, blocked: null });
    const body = { agentId: x.agent.id, target: "terbit", turns: [{ role: "user", content: KPK_Q }] };
    const first = await c.post(url, body);
    expect(first.status).toBe(200);
    expect(first.body.quota.daily).toMatchObject({ used: 1, remaining: 0 });
    expect(first.body.quota.blocked).toBe("harian");
    const second = await c.post(url, body);
    expect(second.status).toBe(429);
    expect(second.body.error).toMatchObject({ code: "SIMULATOR_QUOTA", details: { kind: "harian" } });
    expect(Number(second.headers.get("retry-after"))).toBeGreaterThanOrEqual(60);
    expect((await c.get(url)).body.quota).toMatchObject({ daily: { remaining: 0 }, blocked: "harian" });
  });
});
