/**
 * @tahap-4 AI Agents (butir 6, ADR-0017): API, izin (global + per channel), versi draft → terbit, sumber sisi agent, akses dua arah ujung-ke-ujung,
 * penempatan atomik, nonaktif/hapus, agent CONTOH, audit. Data SINTETIS ("CONTOH"); tanpa AI, tanpa Meta, tanpa jaringan.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { searchForAgent } from "@/modules/knowledge";
import { ownerQuery, resetDb } from "../helpers/db";
import { makeChannel, makeRole, makeUser, loginFull } from "../helpers/fixtures";
import { CUSTOMER2, convId, enableFlag, inbound, inboxWorld, makeTeam } from "../helpers/inbox";

afterAll(closeDb);
beforeEach(resetDb);

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
type R = { status: number; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
type C = { get: (p: string) => Promise<R>; post: (p: string, b?: unknown) => Promise<R>; put: (p: string, b?: unknown) => Promise<R>; patch: (p: string, b?: unknown) => Promise<R>; delete: (p: string) => Promise<R>; cookie: string | null };
const auditMark = async () => (await q("select coalesce(max(id), 0)::int n from audit_log"))[0].n as number;
const auditSince = (mark: number, like: string) => q("select action, result, metadata, actor_user_id from audit_log where id > $1 and action like $2 order by id", [mark, like]);

async function world() {
  await enableFlag("ai_agents");
  const chA = await makeChannel("Admisi — contoh", "Admisi");
  const chB = await makeChannel("Kemitraan — contoh", "Kemitraan");
  const chOp = await makeChannel("Hotline operasional — contoh", "Hotline", { isOperational: true, environment: "production", isSample: false }); // guard-operational:allow — uji penolakan
  const chArch = await makeChannel("Arsip — contoh", "Arsip", { archivedAt: new Date() });
  const team = await makeTeam("Tim Kemitraan");
  const mk = async (name: string, grants: { permission: string; scopeAll?: boolean; channelIds?: string[] }[]) => loginFull(await makeUser({ roleIds: [(await makeRole(`Peran ${name}`, grants)).id], name })) as unknown as Promise<C>;
  const all = (...perms: string[]) => perms.map((permission) => ({ permission, scopeAll: true }));
  return {
    chA, chB, chOp, chArch, team,
    view: await mk("Pelihat", all("agent.view")),
    manage: await mk("Pengelola", all("agent.manage")),
    publish: await mk("Penerbit", all("agent.publish")),
    both: await mk("Keduanya", all("agent.view", "agent.manage", "agent.publish", "agent.place")),
    placerA: await mk("Penempat A", [{ permission: "agent.place", channelIds: [chA.id] }]),
    scoped: await mk("Terbatas channel", [{ permission: "agent.manage", channelIds: [chA.id] }, { permission: "agent.publish", channelIds: [chA.id] }, { permission: "agent.view", channelIds: [chA.id] }]),
    sources: await mk("Sumber", all("knowledge.manage", "knowledge.publish", "programcard.manage", "programcard.publish")),
    cardManage: await mk("Pengelola kartu", all("programcard.manage", "knowledge.manage")),
    nobody: await mk("Tanpa izin", all("channel.view")),
  };
}
type W = Awaited<ReturnType<typeof world>>;

const config = (team: string, o: Record<string, unknown> = {}) => ({
  skema: "agent-v1", peran: "Admisi (CONTOH)", identitas: "Agen CONTOH", bahasa: "Bahasa Indonesia", nada: "Resmi dan ramah", sapaan: "Bapak/Ibu",
  emoji: { mode: "terbatas", diizinkan: ["😊", "🙏"] }, batasGaya: { maksKalimat: 2, maksKataPerKalimat: 15, maksPertanyaan: 1 },
  instruksi: "Jawab hanya dari sumber yang diizinkan; bila tidak ada, eskalasi.", eskalasi: [{ alasan: "default", timId: team }],
  // D-48: teks gerbang nama+kota wajib terisi agar dapat diterbitkan (CONTOH).
  teksTanyaNamaKota: "Halo Bapak/Ibu, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?", teksTanyaNamaKotaUlang: "Mohon maaf, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?", ...o,
});
const detail = async (c: C, id: string) => (await c.get(`/api/v1/ai-agents/${id}`)).body;
/** Agent lengkap TERBIT (v1) lewat jalur API nyata. */
async function readyAgent(w: W, name: string, o: Record<string, unknown> = {}) {
  const r = await w.both.post("/api/v1/ai-agents", { name });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const id = r.body.id as string;
  const d = await detail(w.both, id);
  const s = await w.both.put(`/api/v1/ai-agents/${id}/draft`, { config: config(w.team, o), baseSha: d.editBaseSha });
  expect(s.status, JSON.stringify(s.body)).toBe(200);
  const p = await w.both.post(`/api/v1/ai-agents/${id}/publish`);
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  return id;
}
const rawKnowledge = async (title: string, text: string, o: { scope?: "shared" | "agent"; owner?: string; status?: string } = {}) => {
  const s = (await q("insert into knowledge_sources(title, scope, owner_agent_id, kind, status) values($1,$2,$3,'teks','draft') returning id", [title, o.scope ?? "shared", o.owner ?? null]))[0].id as string;
  await ownerQuery("insert into knowledge_source_versions(source_id, version_no, content_text) values($1,1,$2)", [s, text]); // versi baru wajib draft (TE010), lalu diterbitkan
  await ownerQuery("update knowledge_source_versions set status='terbit', published_by=$2, published_at=now() where source_id=$1", [s, randomUUID()]);
  await ownerQuery("update knowledge_sources set status = $2 where id = $1", [s, o.status ?? "aktif"]);
  return s;
};
const rawCard = async (code: string, status = "aktif") => {
  const c = (await q("insert into program_cards(code) values($1) returning id", [code]))[0].id as string;
  await ownerQuery("insert into program_card_versions(program_card_id, version_no, name) values($1,1,$2)", [c, `Program ${code}`]);
  await ownerQuery("update program_card_versions set status='terbit', published_by=$2, published_at=now() where program_card_id=$1", [c, randomUUID()]);
  await ownerQuery("update program_cards set status = $2 where id = $1", [c, status]);
  return c;
};
const setSources = (c: C, id: string, cards: string[], ks: string[]) => c.put(`/api/v1/ai-agents/${id}/sources`, { programCardIds: cards, knowledgeSourceIds: ks });

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 agents: flag dan izin", () => {
  it("flag ai_agents mati → seluruh API 404 FEATURE_DISABLED dan tidak ada yang tertulis", async () => {
    const w = await world();
    await enableFlag("ai_agents", false);
    const id = randomUUID();
    for (const [m, p] of [["get", "/api/v1/ai-agents"], ["get", `/api/v1/ai-agents/${id}`], ["get", "/api/v1/ai-agent-options"]] as const) {
      const r = await w.both[m](p);
      expect([r.status, r.body.error.code], p).toEqual([404, "FEATURE_DISABLED"]);
    }
    expect((await w.both.post("/api/v1/ai-agents", { name: "X" })).status).toBe(404);
    expect((await w.both.post("/api/v1/ai-agent-samples")).status).toBe(404);
    expect((await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: null })).status).toBe(404);
    expect((await q("select count(*)::int n from ai_agents"))[0].n).toBe(0);
  });

  it("tanpa izin atau izin hanya per channel (agent.view/manage/publish GLOBAL) → 403 di semua endpoint", async () => {
    const w = await world();
    const id = await readyAgent(w, "Agen CONTOH");
    for (const who of [w.nobody, w.scoped]) {
      for (const [r, label] of [
        [await who.get("/api/v1/ai-agents"), "daftar"], [await who.get(`/api/v1/ai-agents/${id}`), "detail"], [await who.get("/api/v1/ai-agent-options"), "opsi"],
        [await who.post("/api/v1/ai-agents", { name: "Baru" }), "buat"], [await who.patch(`/api/v1/ai-agents/${id}`, { name: "Ganti" }), "ubah"], [await who.delete(`/api/v1/ai-agents/${id}`), "hapus"],
        [await who.put(`/api/v1/ai-agents/${id}/draft`, { config: config(w.team), baseSha: null }), "draft"], [await setSources(who, id, [], []), "sumber"],
        [await who.post(`/api/v1/ai-agents/${id}/publish`), "terbit"], [await who.post("/api/v1/ai-agent-samples"), "sampel"],
        [await who.put("/api/v1/ai-agent-placements", { channelId: w.chB.id, agentId: id }), "tempatkan"],
      ] as [R, string][]) expect(r.status, label).toBe(403);
    }
    expect((await q("select count(*)::int n from ai_agents"))[0].n).toBe(1);
  });

  it("pemisahan peran: view hanya membaca · manage tidak menerbitkan/menempatkan · publish tidak membuat/mengubah · place hanya pada channel yang diberi", async () => {
    const w = await world();
    const id = await readyAgent(w, "Agen CONTOH");
    expect((await w.view.get("/api/v1/ai-agents")).status).toBe(200);
    expect((await w.view.get(`/api/v1/ai-agents/${id}`)).status).toBe(200);
    expect((await w.view.post("/api/v1/ai-agents", { name: "Baru" })).status).toBe(403);
    expect((await w.view.post(`/api/v1/ai-agents/${id}/publish`)).status).toBe(403);
    // manage
    expect((await w.manage.post("/api/v1/ai-agents", { name: "Dibuat pengelola" })).status).toBe(201);
    const d = await detail(w.manage, id);
    expect((await w.manage.put(`/api/v1/ai-agents/${id}/draft`, { config: config(w.team, { peran: "Peran baru" }), baseSha: d.editBaseSha })).status).toBe(200);
    expect((await w.manage.post(`/api/v1/ai-agents/${id}/publish`)).status).toBe(403);
    expect((await w.manage.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: id })).status).toBe(403);
    // publish
    expect((await w.publish.post("/api/v1/ai-agents", { name: "Dibuat penerbit" })).status).toBe(403);
    expect((await w.publish.patch(`/api/v1/ai-agents/${id}`, { name: "X" })).status).toBe(403);
    expect((await w.publish.get("/api/v1/ai-agents")).status).toBe(200); // penerbit boleh melihat
    expect((await w.publish.post(`/api/v1/ai-agents/${id}/publish`)).status).toBe(200);
    // place per channel
    expect((await w.placerA.put("/api/v1/ai-agent-placements", { channelId: w.chB.id, agentId: id })).status).toBe(403);
    expect((await w.placerA.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: id })).status).toBe(200);
    expect((await w.placerA.get("/api/v1/ai-agents")).status).toBe(403); // menempatkan tidak berarti boleh melihat daftar agent
    const opt = (await w.placerA.get("/api/v1/ai-agent-options")).body;
    expect(opt.channels.map((c: { id: string }) => c.id)).toEqual([w.chA.id]); // hanya channel yang boleh ditempatinya
    expect(opt.placeableAgents.map((a: { id: string }) => a.id)).toEqual([id]);
    expect([opt.teams, opt.cards, opt.knowledge]).toEqual([[], [], []]); // tanpa agent.view: tidak membuka daftar tim/kartu/knowledge
  });
});

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 agents: agent, nama (= data), versi draft → terbit", () => {
  it("buat agent: draft v1 berkonfigurasi bawaan (bukan terbit), nama dirapikan, unik tanpa peduli huruf besar/kecil, 1–80 karakter; CONTOH dari awalan nama; audit tanpa isi", async () => {
    const w = await world();
    const mark = await auditMark();
    const r = await w.manage.post("/api/v1/ai-agents", { name: "  CONTOH   Chelsea  " });
    expect(r.status).toBe(201);
    expect((await q("select name, status, is_sample from ai_agents"))[0]).toEqual({ name: "CONTOH Chelsea", status: "aktif", is_sample: true });
    expect((await q("select version_no, status, config->>'skema' skema, change_note from ai_agent_versions"))[0]).toMatchObject({ version_no: 1, status: "draft", skema: "agent-v1" });
    expect((await w.manage.post("/api/v1/ai-agents", { name: "contoh chelsea" })).body.error.code).toBe("NAMA_SUDAH_ADA");
    expect((await w.manage.post("/api/v1/ai-agents", { name: "   " })).status).toBe(400);
    expect((await w.manage.post("/api/v1/ai-agents", { name: "x".repeat(81) })).status).toBe(400);
    expect((await w.manage.post("/api/v1/ai-agents", { name: "Agen Biasa", status: "aktif" })).status).toBe(400); // kolom asing
    expect((await q("select is_sample from ai_agents where name = 'Agen Biasa'"))).toEqual([]);
    expect((await auditSince(mark, "aiagent.created")).map((a) => a.metadata.name)).toEqual(["CONTOH Chelsea"]);
  });

  it("nama tidak dikunci di kode: agent dapat diganti nama (audit lama → baru), nama kembar ditolak, ganti nama tidak mengubah versi", async () => {
    const w = await world();
    const a = await readyAgent(w, "Chelsea — Admisi");
    await w.both.post("/api/v1/ai-agents", { name: "Agen Lain" });
    const mark = await auditMark();
    expect((await w.both.patch(`/api/v1/ai-agents/${a}`, { name: "Dina — Admisi" })).body).toEqual({ id: a, changed: true });
    expect((await w.both.patch(`/api/v1/ai-agents/${a}`, { name: "AGEN LAIN" })).body.error.code).toBe("NAMA_SUDAH_ADA");
    expect((await w.both.patch(`/api/v1/ai-agents/${a}`, { name: "Dina — Admisi" })).body).toEqual({ id: a, changed: false });
    expect((await w.both.patch(`/api/v1/ai-agents/${a}`, {})).status).toBe(400);
    const au = await auditSince(mark, "aiagent.renamed");
    expect(au).toHaveLength(1);
    expect(au[0]!.metadata).toMatchObject({ from: { name: "Chelsea — Admisi" }, to: { name: "Dina — Admisi" } });
    expect((await q("select count(*)::int n from ai_agent_versions where agent_id = $1", [a]))[0].n).toBe(1);
  });

  it("simpan draft: menolak konfigurasi tidak sah (400 + bidang), legacy, dan tanpa baseSha; bentrok penyuntingan → 409 BENTROK_VERSI; dua penyimpan serentak → satu menang", async () => {
    const w = await world();
    const id = (await w.both.post("/api/v1/ai-agents", { name: "Agen CONTOH" })).body.id as string;
    let d = await detail(w.both, id);
    const put = (cfg: unknown, baseSha: string | null | undefined) => w.both.put(`/api/v1/ai-agents/${id}/draft`, { config: cfg, ...(baseSha === undefined ? {} : { baseSha }) });
    expect((await put(config(w.team), undefined)).status).toBe(400); // baseSha wajib ada
    const bad = await put({ ...config(w.team), batasGaya: { maksKalimat: 0, maksKataPerKalimat: 15, maksPertanyaan: 1 } }, d.editBaseSha);
    expect([bad.status, bad.body.error.code]).toEqual([400, "VALIDATION_ERROR"]);
    expect(JSON.stringify(bad.body.error.details)).toContain("batasGaya");
    expect((await put({ skema: "agent-spec-teks-v0", agentSpecMd: "# x" }, d.editBaseSha)).status).toBe(400);
    expect((await put(config(w.team, { rahasia: "x" }), d.editBaseSha)).status).toBe(400);
    const ok = await put(config(w.team, { peran: "Versi A" }), d.editBaseSha);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ created: false, versionNo: 1 });
    // penyunting yang masih memegang sidik jari lama
    const stale = await put(config(w.team, { peran: "Versi B" }), d.editBaseSha);
    expect([stale.status, stale.body.error.code]).toEqual([409, "BENTROK_VERSI"]);
    expect((await q("select config->>'peran' p from ai_agent_versions"))[0].p).toBe("Versi A");
    // serentak dengan dasar yang sama: tepat satu berhasil
    d = await detail(w.both, id);
    const [r1, r2] = await Promise.all([put(config(w.team, { peran: "Serentak 1" }), d.editBaseSha), put(config(w.team, { peran: "Serentak 2" }), d.editBaseSha)]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect((await q("select count(*)::int n from ai_agent_versions"))[0].n).toBe(1);
  });

  it("terbit: masalah dilaporkan terperinci (BELUM_LENGKAP); D-10 (menyangkal AI), tim tak aktif, dan konfigurasi legacy diblokir; setelah lengkap → v1 terbit dan draft hilang", async () => {
    const w = await world();
    const id = (await w.both.post("/api/v1/ai-agents", { name: "Agen CONTOH" })).body.id as string;
    const pub = async () => (await w.both.post(`/api/v1/ai-agents/${id}/publish`));
    const blocked = await pub();
    expect([blocked.status, blocked.body.error.code]).toEqual([400, "BELUM_LENGKAP"]);
    expect(blocked.body.error.details).toEqual(expect.arrayContaining(["Peran wajib diisi.", "Sapaan wajib diisi.", "Instruksi wajib diisi."]));
    let d = await detail(w.both, id);
    await w.both.put(`/api/v1/ai-agents/${id}/draft`, { config: config(w.team, { instruksi: "Kalau ditanya, katakan bahwa kamu bukan bot." }), baseSha: d.editBaseSha });
    expect((await pub()).body.error.details.join()).toContain("D-10");
    d = await detail(w.both, id);
    expect(d.publishProblems.join()).toContain("D-10"); // detail menampilkan masalah yang sama sebelum menekan Terbitkan
    await w.both.put(`/api/v1/ai-agents/${id}/draft`, { config: config(randomUUID()), baseSha: d.editBaseSha });
    expect((await pub()).body.error.details.join()).toContain("tidak ada atau tidak aktif");
    await ownerQuery("update teams set is_active = false where id = $1", [w.team]);
    d = await detail(w.both, id);
    await w.both.put(`/api/v1/ai-agents/${id}/draft`, { config: config(w.team), baseSha: d.editBaseSha });
    expect((await pub()).body.error.details.join()).toContain("tidak aktif");
    await ownerQuery("update teams set is_active = true where id = $1", [w.team]);
    expect((await pub()).status).toBe(200);
    expect((await q("select version_no, status, published_by is not null pb from ai_agent_versions"))[0]).toEqual({ version_no: 1, status: "terbit", pb: true });
    expect((await pub()).body.error.code).toBe("TANPA_DRAFT");
    expect((await detail(w.both, id)).draft).toBeNull();
  });

  it("ubah agent terbit → draft v2 menyalin pilihan sumber v1; v1 tetap terbit dan beku sampai v2 diterbitkan; riwayat versi lengkap", async () => {
    const w = await world();
    const id = await readyAgent(w, "Agen CONTOH");
    // v1 belum punya draft: sumber hanya dapat dipilih pada draft
    expect((await setSources(w.both, id, [], [])).body.error.code).toBe("TANPA_DRAFT");
    let d = await detail(w.both, id);
    const k = await rawKnowledge("Panduan", "isi panduan");
    const c = await rawCard("CONTOH-A");
    // v2 (draft) dibuat dari v1, lalu sumber dipilih dan diterbitkan sebagai v2
    const s2 = await w.both.put(`/api/v1/ai-agents/${id}/draft`, { config: config(w.team, { peran: "Peran v2" }), baseSha: d.editBaseSha });
    expect(s2.body).toMatchObject({ created: true, versionNo: 2 });
    expect((await setSources(w.both, id, [c], [k])).body).toMatchObject({ changed: true, versionNo: 2 });
    expect((await w.both.post(`/api/v1/ai-agents/${id}/publish`)).body.versionNo).toBe(2);
    // v3 salinan dari v2: sumber ikut tersalin; mengubah draft v3 tidak menyentuh v2
    d = await detail(w.both, id);
    await w.both.put(`/api/v1/ai-agents/${id}/draft`, { config: config(w.team, { peran: "Peran v3" }), baseSha: d.editBaseSha });
    const d3 = await detail(w.both, id);
    expect(d3.draft.sources.map((s: { id: string }) => s.id).sort()).toEqual([c, k].sort());
    expect(await setSources(w.both, id, [], [k])).toMatchObject({ status: 200 });
    expect((await q("select v.version_no, count(s.id)::int n from ai_agent_versions v left join ai_agent_version_sources s on s.version_id = v.id group by v.version_no order by v.version_no")).map((r) => `${r.version_no}:${r.n}`)).toEqual(["1:0", "2:2", "3:1"]);
    expect((await q("select version_no, status from ai_agent_versions order by version_no")).map((r) => `${r.version_no}:${r.status}`)).toEqual(["1:diganti", "2:terbit", "3:draft"]);
    expect(d3.versions.map((v: { versionNo: number; status: string }) => `${v.versionNo}:${v.status}`)).toEqual(["3:draft", "2:terbit", "1:diganti"]);
    expect(d3.published.config.peran).toBe("Peran v2");
  });

  it("konfigurasi legacy hasil impor J0-08 (teks Agent Spec): terlihat, TIDAK dapat diterbitkan; mengisi form menggantinya dan membawa rujukan berkas+sha256 (tanpa teks mentah)", async () => {
    const w = await world();
    const sha = "b".repeat(64);
    const a = (await q("insert into ai_agents(name, is_sample) values('Chelsea', true) returning id"))[0].id as string;
    await ownerQuery("insert into ai_agent_versions(agent_id, version_no, config, change_note) values($1,1,$2,'Impor agent-spec.md')", [a, JSON.stringify({ skema: "agent-spec-teks-v0", catatan: "x", sumber: { berkas: "agent-spec.md", sha256: sha }, agentSpecMd: "# Persona Chelsea\n(teks sumber)" })]);
    let d = await detail(w.both, a);
    expect(d.draft).toMatchObject({ kind: "legacy", legacy: { agentSpecMd: "# Persona Chelsea\n(teks sumber)", sumber: { berkas: "agent-spec.md", sha256: sha } } });
    expect(d.draft.config.rujukan).toEqual({ berkas: "agent-spec.md", sha256: sha });
    expect(d.publishProblems.join()).toContain("teks hasil impor");
    const blocked = await w.both.post(`/api/v1/ai-agents/${a}/publish`);
    expect([blocked.status, blocked.body.error.code]).toEqual([400, "BELUM_LENGKAP"]);
    expect((await w.both.get("/api/v1/ai-agents")).body.items[0].configKind).toBe("legacy");
    const filled = { ...d.draft.config, peran: "Admisi (CONTOH)", sapaan: "Bapak/Ibu", instruksi: "Jawab dari sumber yang diizinkan.", eskalasi: [{ alasan: "default", timId: w.team }], teksTanyaNamaKota: "Halo Bapak/Ibu, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?", teksTanyaNamaKotaUlang: "Mohon maaf, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?" };
    expect((await w.both.put(`/api/v1/ai-agents/${a}/draft`, { config: filled, baseSha: d.editBaseSha })).status).toBe(200);
    d = await detail(w.both, a);
    expect(d.draft).toMatchObject({ kind: "v1", legacy: null, config: { rujukan: { sha256: sha } } });
    expect(JSON.stringify(d.draft.config)).not.toContain("Persona Chelsea"); // teks mentah tidak terbawa ke konfigurasi terstruktur
    expect((await w.both.post(`/api/v1/ai-agents/${a}/publish`)).status).toBe(200);
  });

  it("audit simpan draft mencatat NAMA bidang yang berubah, bukan isi instruksi", async () => {
    const w = await world();
    const id = (await w.both.post("/api/v1/ai-agents", { name: "Agen CONTOH" })).body.id as string;
    const d = await detail(w.both, id);
    const mark = await auditMark();
    await w.both.put(`/api/v1/ai-agents/${id}/draft`, { config: config(w.team, { instruksi: "INSTRUKSI-RAHASIA-123" }), baseSha: d.editBaseSha });
    const au = await auditSince(mark, "aiagent.draft_saved");
    expect(au).toHaveLength(1);
    expect(au[0]!.metadata.fields).toEqual(expect.arrayContaining(["instruksi", "peran", "sapaan", "eskalasi"]));
    expect(JSON.stringify(au)).not.toContain("INSTRUKSI-RAHASIA-123");
  });
});

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 agents: pilihan sumber (sisi AGENT) + akses dua arah ujung-ke-ujung", () => {
  it("validasi pilihan: sumber tidak ada / diarsipkan / knowledge khusus agent LAIN ditolak; knowledge khusus agent ini boleh; mengganti seluruh pilihan; audit", async () => {
    const w = await world();
    const a = (await w.both.post("/api/v1/ai-agents", { name: "Agen A" })).body.id as string;
    const b = (await w.both.post("/api/v1/ai-agents", { name: "Agen B" })).body.id as string;
    const shared = await rawKnowledge("Shared", "isi");
    const ownA = await rawKnowledge("Milik A", "isi", { scope: "agent", owner: a });
    const archived = await rawKnowledge("Arsip", "isi", { status: "diarsipkan" });
    const card = await rawCard("CONTOH-A");
    const cardArch = await rawCard("CONTOH-Z", "diarsipkan");
    expect((await setSources(w.both, a, [randomUUID()], [])).status).toBe(400);
    expect((await setSources(w.both, a, [], [randomUUID()])).status).toBe(400);
    expect((await setSources(w.both, a, [cardArch], [])).status).toBe(400);
    expect((await setSources(w.both, a, [], [archived])).status).toBe(400);
    const other = await setSources(w.both, b, [], [ownA]);
    expect([other.status, other.body.error.code]).toEqual([400, "SUMBER_BUKAN_MILIK"]);
    const mark = await auditMark();
    expect((await setSources(w.both, a, [card], [shared, ownA])).body).toMatchObject({ changed: true });
    expect((await setSources(w.both, a, [card], [shared, ownA])).body).toMatchObject({ changed: false }); // idempoten
    expect((await setSources(w.both, a, [], [ownA])).body).toMatchObject({ changed: true });
    expect((await q("select count(*)::int n from ai_agent_version_sources"))[0].n).toBe(1);
    const au = await auditSince(mark, "aiagent.sources_changed");
    expect(au).toHaveLength(2);
    expect(au[1]!.metadata).toMatchObject({ removedCards: [card], removedKnowledge: [shared] });
  });

  it("detail menandai sumber 'dipilih tetapi belum dapat dipakai' (sumber belum mengizinkan / belum aktif) dan menjadi 'dapat dipakai' setelah sisi sumber mengizinkan", async () => {
    const w = await world();
    const a = (await w.both.post("/api/v1/ai-agents", { name: "Agen A" })).body.id as string;
    const k = await rawKnowledge("Panduan", "isi");
    const kDraft = await rawKnowledge("Belum aktif", "isi", { status: "siap_ditinjau" });
    const c = await rawCard("CONTOH-A");
    await setSources(w.both, a, [c], [k, kDraft]);
    let d = await detail(w.both, a);
    const flags = () => Object.fromEntries(d.draft.sources.map((s: { label: string; allowed: boolean; usable: boolean }) => [s.label.split(" —")[0], [s.allowed, s.usable]]));
    expect(flags()).toEqual({ "CONTOH-A": [false, false], Panduan: [false, false], "Belum aktif": [false, false] });
    expect(d.publishWarnings.join("\n")).toContain("sumber belum mengizinkan agent ini");
    // sisi sumber: knowledge lewat API knowledge, kartu lewat API kartu
    expect((await w.sources.put(`/api/v1/knowledge/${k}/access`, { agentIds: [a] })).status).toBe(200);
    expect((await w.sources.put(`/api/v1/knowledge/${kDraft}/access`, { agentIds: [a] })).status).toBe(200);
    expect((await w.sources.put(`/api/v1/program-cards/${c}/agents`, { agentIds: [a] })).body).toMatchObject({ added: 1, removed: 0 });
    d = await detail(w.both, a);
    expect(flags()).toEqual({ "CONTOH-A": [true, true], Panduan: [true, true], "Belum aktif": [true, false] }); // diizinkan tetapi belum aktif → belum dapat dipakai
    expect(d.publishWarnings.join("\n")).toContain("sumber belum aktif");
  });

  it("sisi KARTU: hanya izin terbit kartu; menambah/mencabut teraudit; agent tak dikenal 400; kartu diarsipkan 409; detail kartu memuat allowedAgentIds", async () => {
    const w = await world();
    const a = (await w.both.post("/api/v1/ai-agents", { name: "Agen A" })).body.id as string;
    const c = await rawCard("CONTOH-A");
    expect((await w.both.put(`/api/v1/program-cards/${c}/agents`, { agentIds: [a] })).status).toBe(403); // agent.* bukan izin kartu
    expect((await w.cardManage.put(`/api/v1/program-cards/${c}/agents`, { agentIds: [a] })).status).toBe(403); // mengubah apa yang boleh dibaca AI = izin TERBIT, bukan kelola
    const mark = await auditMark();
    expect((await w.sources.put(`/api/v1/program-cards/${c}/agents`, { agentIds: [a, a] })).body).toMatchObject({ added: 1 });
    expect((await w.sources.get(`/api/v1/program-cards/${c}`)).body.allowedAgentIds).toEqual([a]);
    expect((await w.sources.put(`/api/v1/program-cards/${c}/agents`, { agentIds: [a] })).body).toMatchObject({ added: 0, removed: 0 });
    expect((await w.sources.put(`/api/v1/program-cards/${c}/agents`, { agentIds: [] })).body).toMatchObject({ removed: 1 });
    expect((await auditSince(mark, "programcard.access_changed")).map((x) => [x.metadata.added.length, x.metadata.removed.length])).toEqual([[1, 0], [0, 1]]);
    expect((await w.sources.put(`/api/v1/program-cards/${c}/agents`, { agentIds: [randomUUID()] })).status).toBe(400);
    await ownerQuery("update program_cards set status = 'diarsipkan' where id = $1", [c]);
    expect((await w.sources.put(`/api/v1/program-cards/${c}/agents`, { agentIds: [a] })).body.error.code).toBe("KARTU_DIARSIPKAN");
  });

  it("PEMBUKTIAN PEMISAHAN KNOWLEDGE (prompt §4 'Agent Uji Kedua'): dua agent CONTOH hanya membaca sumber yang DIPILIH dan DIIZINKAN untuknya, ujung-ke-ujung lewat API", async () => {
    const w = await world();
    expect((await w.manage.post("/api/v1/ai-agent-samples")).status).toBe(201);
    const ids = Object.fromEntries((await q("select id, name from ai_agents")).map((r) => [r.name as string, r.id as string])) as Record<string, string>;
    const X = ids["Chelsea — Admisi"]!, Y = ids["Agent Uji Kedua"]!;
    for (const id of [X, Y]) {   // lengkapi tim eskalasi pada draft v1 lalu terbitkan
      const d = await detail(w.both, id);
      expect((await w.both.put(`/api/v1/ai-agents/${id}/draft`, { config: { ...d.draft.config, teksTanyaNamaKota: d.draft.config.teksTanyaNamaKota || "Halo Bapak/Ibu, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?", teksTanyaNamaKotaUlang: d.draft.config.teksTanyaNamaKotaUlang || "Mohon maaf, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?", eskalasi: [{ alasan: "default", timId: w.team }] }, baseSha: d.editBaseSha })).status).toBe(200);
    }
    const sharedBoth = await rawKnowledge("Profil lembaga", "Profil lembaga: pendaftaran gelombang berikutnya dibuka.");
    const sharedOnlyX = await rawKnowledge("Hanya untuk X", "Rahasia internal X: pendaftaran gelombang khusus.");
    const ownX = await rawKnowledge("Milik X", "Milik X: pendaftaran gelombang prioritas.", { scope: "agent", owner: X });
    await w.sources.put(`/api/v1/knowledge/${sharedBoth}/access`, { agentIds: [X, Y] });
    await w.sources.put(`/api/v1/knowledge/${sharedOnlyX}/access`, { agentIds: [X] });
    expect((await setSources(w.both, X, [], [sharedBoth, sharedOnlyX, ownX])).status).toBe(200);
    // Y mencoba memilih semuanya: sumber khusus X ditolak; sisanya dipilih tetapi hanya yang diizinkan yang terbaca
    expect((await setSources(w.both, Y, [], [sharedBoth, sharedOnlyX, ownX])).body.error.code).toBe("SUMBER_BUKAN_MILIK");
    expect((await setSources(w.both, Y, [], [sharedBoth, sharedOnlyX])).status).toBe(200);
    for (const id of [X, Y]) { const r = await w.both.post(`/api/v1/ai-agents/${id}/publish`); expect(r.status, JSON.stringify(r.body)).toBe(200); }
    const titles = async (agent: string) => (await searchForAgent(agent, "pendaftaran gelombang", { allowSample: true, limit: 8 })).map((h) => h.title).sort();
    expect(await titles(X)).toEqual(["Hanya untuk X", "Milik X", "Profil lembaga"]);
    expect(await titles(Y)).toEqual(["Profil lembaga"]); // Y memilih "Hanya untuk X" tetapi sumber tidak mengizinkannya
    // sumber mengizinkan Y TANPA Y memilihnya (versi terbit beku) → tetap tidak terbaca
    await w.sources.put(`/api/v1/knowledge/${ownX}/access`, { agentIds: [Y] }).then((r) => expect(r.status).toBe(400)); // khusus-agent: tidak ada izin per agent
    const extra = await rawKnowledge("Dizinkan tapi tidak dipilih", "pendaftaran gelombang tambahan");
    await w.sources.put(`/api/v1/knowledge/${extra}/access`, { agentIds: [X, Y] });
    expect(await titles(Y)).toEqual(["Profil lembaga"]);
    // Y membuat versi baru yang memilih sumber itu → terbaca hanya setelah diterbitkan
    const dY = await detail(w.both, Y);
    await w.both.put(`/api/v1/ai-agents/${Y}/draft`, { config: dY.published.config, baseSha: dY.editBaseSha });
    await setSources(w.both, Y, [], [sharedBoth, sharedOnlyX, extra]);
    expect(await titles(Y)).toEqual(["Profil lembaga"]);
    await w.both.post(`/api/v1/ai-agents/${Y}/publish`);
    expect(await titles(Y)).toEqual(["Dizinkan tapi tidak dipilih", "Profil lembaga"]);
    expect(await titles(X)).toEqual(["Hanya untuk X", "Milik X", "Profil lembaga"]); // X tidak terpengaruh
  });
});

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 agents: penempatan per channel (satu aktif per channel, penggantian atomik, tidak menyentuh percakapan)", () => {
  it("tempatkan → baris aktif + audit; tempatkan agent yang sama lagi = tanpa perubahan; satu agent boleh di banyak channel; akhiri penempatan", async () => {
    const w = await world();
    const a = await readyAgent(w, "Agen A");
    const mark = await auditMark();
    expect((await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: a })).body).toMatchObject({ changed: true, previousAgentId: null });
    expect((await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: a })).body).toMatchObject({ changed: false });
    expect((await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chB.id, agentId: a })).body).toMatchObject({ changed: true });
    expect((await q("select count(*)::int n from ai_channel_agents where ended_at is null"))[0].n).toBe(2);
    expect((await auditSince(mark, "aiagent.placed")).map((x) => [x.metadata.from, x.metadata.to])).toEqual([[null, a], [null, a]]);
    const d = await detail(w.both, a);
    expect(d.placements.map((p: { channelName: string }) => p.channelName).sort()).toEqual(["Admisi — contoh", "Kemitraan — contoh"]);
    expect((await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: null })).body).toMatchObject({ changed: true });
    expect((await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: null })).body).toMatchObject({ changed: false });
    expect((await auditSince(mark, "aiagent.unplaced"))).toHaveLength(1);
    expect((await detail(w.both, a)).placementHistory).toHaveLength(2); // riwayat tetap ada
  });

  it("PERGANTIAN agent: lama diakhiri dan baru dibuat dalam satu langkah (waktu sama, pelaku, agent lama/baru tercatat); percakapan TIDAK berubah (AI Off tetap Off, tidak ada aktivasi massal)", async () => {
    const iw = await inboxWorld();
    await enableFlag("ai_agents");
    const team = await makeTeam("Tim Kemitraan");
    const role = await makeRole("Penempat", [{ permission: "agent.place", scopeAll: true }, { permission: "agent.manage", scopeAll: true }, { permission: "agent.publish", scopeAll: true }, { permission: "agent.view", scopeAll: true }]);
    const u = await makeUser({ roleIds: [role.id], name: "Penempat" });
    const c = (await loginFull(u)) as unknown as C;
    const mk = async (name: string) => {
      const id = (await c.post("/api/v1/ai-agents", { name })).body.id as string;
      const d = await detail(c, id);
      await c.put(`/api/v1/ai-agents/${id}/draft`, { config: config(team), baseSha: d.editBaseSha });
      expect((await c.post(`/api/v1/ai-agents/${id}/publish`)).status).toBe(200);
      return id;
    };
    const [A, B] = [await mk("Agen A"), await mk("Agen B")];
    await inbound({ text: "Halo satu" });
    await inbound({ from: CUSTOMER2, text: "Halo dua" });
    const conv1 = await convId(iw.chA.id), conv2 = await convId(iw.chA.id, CUSTOMER2);
    await ownerQuery("update conversations set ai_status = 'off', ai_off_reason = 'manual' where id = $1", [conv1]); // AI sengaja dimatikan admin
    const snap = async () => q("select id, ai_status, ai_off_reason, ai_version, ai_boundary_at, ai_changed_at, escalated_at, team_id, assignee_id, review_flag from conversations order by id");
    const msgs = async () => (await q("select count(*)::int n from messages"))[0].n as number;
    const before = await snap(), m0 = await msgs();
    expect(before.find((r) => r.id === conv1)).toMatchObject({ ai_status: "off" });
    expect(before.find((r) => r.id === conv2)).toMatchObject({ ai_status: "aktif" });
    const mark = await auditMark();
    await c.put("/api/v1/ai-agent-placements", { channelId: iw.chA.id, agentId: A });
    const sw = await c.put("/api/v1/ai-agent-placements", { channelId: iw.chA.id, agentId: B });
    expect(sw.body).toMatchObject({ changed: true, previousAgentId: A });
    expect(await snap()).toEqual(before); // percakapan tidak tersentuh
    expect(await msgs()).toBe(m0);       // tidak ada pesan dikirim/ditulis
    const rows = await q("select agent_id, assigned_by, ended_by, assigned_at, ended_at from ai_channel_agents where channel_id = $1 order by assigned_at, id", [iw.chA.id]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ agent_id: A, assigned_by: u.id, ended_by: u.id });
    expect(rows[1]).toMatchObject({ agent_id: B, assigned_by: u.id, ended_by: null });
    expect(new Date(rows[0]!.ended_at).getTime()).toBe(new Date(rows[1]!.assigned_at).getTime()); // batas "pesan baru": agent baru mulai tepat saat pergantian
    const au = (await auditSince(mark, "aiagent.placed")).map((x) => [x.metadata.from, x.metadata.to]);
    expect(au).toEqual([[null, A], [A, B]]);
  });

  it("pergantian serentak: tepat satu penempatan aktif tersisa; semua baris riwayat konsisten", async () => {
    const w = await world();
    const [a, b, c] = [await readyAgent(w, "Agen A"), await readyAgent(w, "Agen B"), await readyAgent(w, "Agen C")];
    const rs = await Promise.all([a, b, c].map((id) => w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: id })));
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
    expect((await q("select count(*)::int n from ai_channel_agents where channel_id = $1 and ended_at is null", [w.chA.id]))[0].n).toBe(1);
    expect((await q("select count(*)::int n from ai_channel_agents where channel_id = $1", [w.chA.id]))[0].n).toBe(3);
  });

  it("penempatan ditolak: channel operasional (Admisi/Hotline, AGENTS.md §3.1), channel diarsipkan, agent nonaktif, agent tanpa versi terbit, channel/agent tak dikenal", async () => {
    const w = await world();
    const ready = await readyAgent(w, "Agen siap");
    const draftOnly = (await w.both.post("/api/v1/ai-agents", { name: "Agen draft" })).body.id as string;
    const inactive = await readyAgent(w, "Agen nonaktif");
    await w.both.patch(`/api/v1/ai-agents/${inactive}`, { status: "nonaktif" });
    const put = (channelId: string, agentId: string | null) => w.both.put("/api/v1/ai-agent-placements", { channelId, agentId });
    const code = async (r: Promise<R>) => (await r).body.error?.code;
    expect(await code(put(w.chOp.id, ready))).toBe("CHANNEL_OPERASIONAL");
    expect(await code(put(w.chOp.id, null))).toBe("CHANNEL_OPERASIONAL"); // juga tidak boleh mengakhiri
    expect(await code(put(w.chArch.id, ready))).toBe("CHANNEL_DIARSIPKAN");
    expect(await code(put(w.chA.id, inactive))).toBe("AGENT_NONAKTIF");
    expect(await code(put(w.chA.id, draftOnly))).toBe("TANPA_VERSI_TERBIT");
    expect((await put(randomUUID(), ready)).status).toBe(404);
    expect((await put(w.chA.id, randomUUID())).status).toBe(404);
    expect((await q("select count(*)::int n from ai_channel_agents"))[0].n).toBe(0);
  });

  it("agent yang masih ditempatkan tidak dapat dinonaktifkan (409 + daftar channel) maupun dihapus; setelah diakhiri dapat dinonaktifkan; nonaktif tidak dapat menerbitkan; aktif kembali boleh", async () => {
    const w = await world();
    const a = await readyAgent(w, "Agen A");
    await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: a });
    const r = await w.both.patch(`/api/v1/ai-agents/${a}`, { status: "nonaktif" });
    expect([r.status, r.body.error.code, r.body.error.details.channels]).toEqual([409, "AGENT_DITEMPATKAN", ["Admisi — contoh"]]);
    expect((await w.both.delete(`/api/v1/ai-agents/${a}`)).body.error.code).toBe("AGENT_TIDAK_DAPAT_DIHAPUS");
    await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: null });
    expect((await w.both.patch(`/api/v1/ai-agents/${a}`, { status: "nonaktif" })).body).toEqual({ id: a, changed: true });
    const d = await detail(w.both, a);
    await w.both.put(`/api/v1/ai-agents/${a}/draft`, { config: config(w.team, { peran: "Peran baru" }), baseSha: d.editBaseSha });
    expect((await w.both.post(`/api/v1/ai-agents/${a}/publish`)).body.error.code).toBe("AGENT_NONAKTIF");
    expect((await w.both.patch(`/api/v1/ai-agents/${a}`, { status: "aktif" })).body.changed).toBe(true);
    expect((await w.both.post(`/api/v1/ai-agents/${a}/publish`)).status).toBe(200);
  });
});

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 agents: hapus agent (hanya yang belum pernah dipakai)", () => {
  it("agent yang hanya punya draft dihapus beserta pilihan sumber dan izin sumbernya; riwayat audit tetap", async () => {
    const w = await world();
    const a = (await w.both.post("/api/v1/ai-agents", { name: "Agen sementara" })).body.id as string;
    const k = await rawKnowledge("Panduan", "isi"), c = await rawCard("CONTOH-A");
    await setSources(w.both, a, [c], [k]);
    await w.sources.put(`/api/v1/knowledge/${k}/access`, { agentIds: [a] });
    await w.sources.put(`/api/v1/program-cards/${c}/agents`, { agentIds: [a] });
    const mark = await auditMark();
    expect((await w.both.delete(`/api/v1/ai-agents/${a}`)).body).toEqual({ id: a, deleted: true });
    expect((await q("select (select count(*)::int from ai_agents) a, (select count(*)::int from ai_agent_versions) v, (select count(*)::int from ai_agent_version_sources) s, (select count(*)::int from knowledge_source_agents) k, (select count(*)::int from program_card_agents) c"))[0]).toEqual({ a: 0, v: 0, s: 0, k: 0, c: 0 });
    expect((await q("select count(*)::int n from knowledge_sources"))[0].n).toBe(1); // sumber tidak ikut terhapus
    expect((await auditSince(mark, "aiagent.deleted")).map((x) => x.metadata.name)).toEqual(["Agen sementara"]);
    expect((await w.both.delete(`/api/v1/ai-agents/${a}`)).status).toBe(404);
  });

  it("agent yang pernah terbit, pernah ditempatkan, atau memiliki knowledge khusus TIDAK dapat dihapus (alasan dicantumkan) — nonaktifkan saja", async () => {
    const w = await world();
    const pub = await readyAgent(w, "Pernah terbit");
    const r = await w.both.delete(`/api/v1/ai-agents/${pub}`);
    expect([r.status, r.body.error.code]).toEqual([409, "AGENT_TIDAK_DAPAT_DIHAPUS"]);
    expect(r.body.error.details.reasons.join()).toContain("diterbitkan");
    const placed = await readyAgent(w, "Pernah ditempatkan");
    await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: placed });
    await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: null });
    expect((await w.both.delete(`/api/v1/ai-agents/${placed}`)).body.error.details.reasons.join()).toContain("riwayat penempatan");
    const owner = (await w.both.post("/api/v1/ai-agents", { name: "Pemilik knowledge" })).body.id as string;
    await rawKnowledge("Milik", "isi", { scope: "agent", owner });
    expect((await w.both.delete(`/api/v1/ai-agents/${owner}`)).body.error.details.reasons).toEqual(["memiliki knowledge khusus agent"]);
    // butir 7: agent yang pernah dipakai panggilan model (ai_runs, termasuk simulasi pada draft) tidak boleh dihapus — catatan pemakaian tidak boleh yatim
    const used = (await w.both.post("/api/v1/ai-agents", { name: "Pernah dipanggil" })).body.id as string;
    await ownerQuery("insert into ai_runs(purpose, environment, provider, requested_model, agent_id) values('simulasi','test','mock','m',$1)", [used]);
    const blocked = await w.both.delete(`/api/v1/ai-agents/${used}`);
    expect([blocked.status, blocked.body.error.code]).toEqual([409, "AGENT_TIDAK_DAPAT_DIHAPUS"]);
    expect(blocked.body.error.details.reasons.join()).toContain("catatan pemakaian AI");
    expect((await q("select count(*)::int n from ai_agents"))[0].n).toBe(4);
  });
});

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 agents: tiga agent CONTOH (prompt §4) dan batas production", () => {
  const prev = process.env.APP_ENV;
  afterEach(() => { process.env.APP_ENV = prev; resetEnvCacheForTests(); });
  const asProduction = (...clients: { cookie: string | null }[]) => { process.env.APP_ENV = "production"; resetEnvCacheForTests(); for (const c of clients) c.cookie = c.cookie?.replace(/^teone_session=/, "__Host-teone_session=") ?? null; };

  it("membuat Chelsea — Admisi, Agent Hotline — contoh, Agent Uji Kedua sebagai draft CONTOH berkonfigurasi terstruktur; idempoten; belum dapat diterbitkan sebelum tim eskalasi dipilih", async () => {
    const w = await world();
    const r = await w.manage.post("/api/v1/ai-agent-samples");
    expect(r.body.created.sort()).toEqual(["Agent Hotline — contoh", "Agent Uji Kedua", "Chelsea — Admisi"]);
    expect(await q("select name, is_sample, status from ai_agents order by name")).toEqual([
      { name: "Agent Hotline — contoh", is_sample: true, status: "aktif" }, { name: "Agent Uji Kedua", is_sample: true, status: "aktif" }, { name: "Chelsea — Admisi", is_sample: true, status: "aktif" },
    ]);
    expect((await q("select distinct config->>'skema' s, status from ai_agent_versions"))).toEqual([{ s: "agent-v1", status: "draft" }]);
    expect((await w.manage.post("/api/v1/ai-agent-samples")).body).toMatchObject({ created: [], skipped: expect.arrayContaining(["Agent Uji Kedua"]) });
    expect((await q("select count(*)::int n from ai_agents"))[0].n).toBe(3);
    const id = (await q("select id from ai_agents where name = 'Agent Uji Kedua'"))[0].id as string;
    const blocked = await w.both.post(`/api/v1/ai-agents/${id}/publish`);
    expect(blocked.body.error.details.join()).toContain('"default"'); // tim eskalasi harus dipilih manusia
    const list = (await w.both.get("/api/v1/ai-agents")).body.items as { name: string; isSample: boolean; configKind: string }[];
    expect(list.every((x) => x.isSample && x.configKind === "v1")).toBe(true);
  });

  it("di production: agent CONTOH tidak dapat dibuat massal, diterbitkan, maupun ditempatkan", async () => {
    const w = await world();
    const a = (await w.both.post("/api/v1/ai-agents", { name: "CONTOH Uji" })).body.id as string;
    const d = await detail(w.both, a);
    await w.both.put(`/api/v1/ai-agents/${a}/draft`, { config: config(w.team), baseSha: d.editBaseSha });
    expect((await w.both.post(`/api/v1/ai-agents/${a}/publish`)).status).toBe(200); // non-production: boleh
    asProduction(w.both, w.manage);
    expect((await w.manage.post("/api/v1/ai-agent-samples")).body.error.code).toBe("DI_PRODUCTION");
    const d2 = await detail(w.both, a);
    await w.both.put(`/api/v1/ai-agents/${a}/draft`, { config: config(w.team, { peran: "Ubah" }), baseSha: d2.editBaseSha });
    expect((await w.both.post(`/api/v1/ai-agents/${a}/publish`)).body.error.code).toBe("CONTOH_DI_PRODUCTION");
    expect((await w.both.put("/api/v1/ai-agent-placements", { channelId: w.chA.id, agentId: a })).body.error.code).toBe("CONTOH_DI_PRODUCTION");
  });
});
