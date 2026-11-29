/**
 * @tahap-4 Knowledge (butir 5, ADR-0016): API, izin, status, versi, ekstraksi berkas, akses DUA ARAH, pencarian FTS, audit.
 * Data SINTETIS ("CONTOH"); tanpa AI, tanpa Meta, tanpa jaringan. Flag `ai_agents` + izin GLOBAL `knowledge.manage` / `knowledge.publish`.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { MAX_CONTEXT_CHARS, searchForAgent } from "@/modules/knowledge";
import { finishProcessing } from "@/modules/knowledge/service";
import { ownerQuery, resetDb } from "../helpers/db";
import { makeChannel, makeRole, makeUser, loginFull } from "../helpers/fixtures";
import { enableFlag } from "../helpers/inbox";
import { b64, docx, pdf, zip } from "../helpers/office";

afterAll(closeDb);
beforeEach(resetDb);

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
type R = { status: number; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
type C = { get: (p: string) => Promise<R>; post: (p: string, b?: unknown) => Promise<R>; put: (p: string, b?: unknown) => Promise<R>; patch: (p: string, b?: unknown) => Promise<R> };
const auditMark = async () => (await q("select coalesce(max(id), 0)::int n from audit_log"))[0].n as number;
const auditSince = (mark: number, like: string) => q("select action, result, metadata, actor_user_id from audit_log where id > $1 and action like $2 order by id", [mark, like]);

async function world() {
  await enableFlag("ai_agents");
  const ch = await makeChannel("Admisi — contoh", "Admisi");
  const mk = async (name: string, grants: { permission: string; scopeAll?: boolean; channelIds?: string[] }[]) => loginFull(await makeUser({ roleIds: [(await makeRole(`Peran ${name}`, grants)).id], name }));
  return {
    ch,
    manage: await mk("Pengelola", [{ permission: "knowledge.manage", scopeAll: true }]),
    publish: await mk("Penerbit", [{ permission: "knowledge.publish", scopeAll: true }]),
    both: await mk("Keduanya", [{ permission: "knowledge.manage", scopeAll: true }, { permission: "knowledge.publish", scopeAll: true }]),
    scoped: await mk("Terbatas channel", [{ permission: "knowledge.manage", channelIds: [ch.id] }, { permission: "knowledge.publish", channelIds: [ch.id] }]),
    nobody: await mk("Tanpa izin", [{ permission: "channel.view", scopeAll: true }]),
  };
}

// ───────────── fixture ─────────────
const USER = randomUUID();
const mkAgent = async (name: string, status: "aktif" | "nonaktif" = "aktif") => (await q("insert into ai_agents(name, status) values($1,$2) returning id", [name, status]))[0].id as string;
/** Agent dengan versi TERBIT yang MEMILIH `sourceIds` (sisi agent). Pilihan hanya dapat ditulis selama versi draft; baru kemudian diterbitkan. */
async function publishedAgent(name: string, sourceIds: string[], opts: { publish?: boolean; agent?: string } = {}) {
  const a = opts.agent ?? (await mkAgent(name));
  const v = (await q("insert into ai_agent_versions(agent_id, version_no, config) values($1,1,'{}') returning id", [a]))[0].id as string;
  for (const s of sourceIds) await ownerQuery("insert into ai_agent_version_sources(version_id, knowledge_source_id) values($1,$2)", [v, s]);
  if (opts.publish !== false) await ownerQuery("update ai_agent_versions set status='terbit', published_by=$2, published_at=now() where id=$1", [v, USER]);
  return { agent: a, version: v };
}
const create = (c: C, o: { title: string; text?: string; scope?: "shared" | "agent"; ownerAgentId?: string; kind?: "teks" | "txt" | "pdf" | "docx"; fileName?: string; fileBase64?: string }) =>
  c.post("/api/v1/knowledge", { scope: "shared", kind: "teks", ...o });
const draftOnly = async (title: string, text: string, status: "draft" | "siap_ditinjau" = "siap_ditinjau") => {
  const s = (await q("insert into knowledge_sources(title, scope, kind, status) values($1,'shared','teks',$2) returning id", [title, status]))[0].id as string;
  await ownerQuery("insert into knowledge_source_versions(source_id, version_no, content_text, content_sha256, byte_size) values($1,1,$2,repeat('a',64),$3)", [s, text, text.length]);
  return s;
};
/** Sumber aktif lewat jalur nyata (API) dengan akses dua arah penuh ke `agentId`. */
async function activeSource(w: Awaited<ReturnType<typeof world>>, title: string, text: string) {
  const r = await create(w.both, { title, text });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  expect((await w.both.post(`/api/v1/knowledge/${r.body.id}/publish`)).status).toBe(200);
  return r.body.id as string;
}

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 knowledge: flag dan izin (GLOBAL, dua izin terpisah)", () => {
  it("flag ai_agents mati → seluruh API 404 FEATURE_DISABLED dan tidak ada yang tertulis", async () => {
    const w = await world();
    await enableFlag("ai_agents", false);
    const a = randomUUID();
    for (const p of ["/api/v1/knowledge", "/api/v1/knowledge-agents", `/api/v1/knowledge-search?agentId=${a}&q=x`, `/api/v1/knowledge/${a}`]) {
      const r = await w.both.get(p);
      expect([r.status, r.body.error.code], p).toEqual([404, "FEATURE_DISABLED"]);
    }
    expect((await create(w.both, { title: "CONTOH", text: "isi" })).status).toBe(404);
    expect((await q("select count(*)::int n from knowledge_sources"))[0].n).toBe(0);
  });

  it("tanpa izin atau izin hanya per channel (sumber ini GLOBAL) → 403 di semua endpoint", async () => {
    const w = await world();
    const a = randomUUID();
    for (const who of [w.nobody, w.scoped]) {
      expect((await who.get("/api/v1/knowledge")).status).toBe(403);
      expect((await who.get("/api/v1/knowledge-agents")).status).toBe(403);
      expect((await who.get(`/api/v1/knowledge-search?agentId=${a}&q=x`)).status).toBe(403);
      expect((await create(who, { title: "CONTOH", text: "isi" })).status).toBe(403);
      expect((await who.get(`/api/v1/knowledge/${a}`)).status).toBe(403);
      expect((await who.patch(`/api/v1/knowledge/${a}`, { title: "x" })).status).toBe(403);
      expect((await who.post(`/api/v1/knowledge/${a}/publish`)).status).toBe(403);
      expect((await who.post(`/api/v1/knowledge/${a}/archive`)).status).toBe(403);
      expect((await who.put(`/api/v1/knowledge/${a}/access`, { agentIds: [] })).status).toBe(403);
    }
    expect((await q("select count(*)::int n from knowledge_sources"))[0].n).toBe(0);
  });

  it("pengelola (manage) membuat/mengubah draft tetapi TIDAK menerbitkan/mengarsipkan/mengubah akses; penerbit (publish) sebaliknya tidak membuat", async () => {
    const w = await world();
    const ag = await mkAgent("Agen CONTOH");
    const r = await create(w.manage, { title: "CONTOH Panduan", text: "Isi panduan fiktif." });
    expect(r.status).toBe(201);
    const id = r.body.id;
    expect((await w.manage.patch(`/api/v1/knowledge/${id}`, { text: "Isi panduan fiktif revisi." })).status).toBe(200);
    expect((await w.manage.get("/api/v1/knowledge")).status).toBe(200);
    expect((await w.manage.post(`/api/v1/knowledge/${id}/publish`)).status).toBe(403);
    expect((await w.manage.post(`/api/v1/knowledge/${id}/archive`)).status).toBe(403);
    expect((await w.manage.put(`/api/v1/knowledge/${id}/access`, { agentIds: [ag] })).status).toBe(403);
    // penerbit
    expect((await create(w.publish, { title: "CONTOH Lain", text: "x" })).status).toBe(403);
    expect((await w.publish.patch(`/api/v1/knowledge/${id}`, { text: "ubah" })).status).toBe(403);
    expect((await w.publish.get("/api/v1/knowledge")).status).toBe(200); // melihat daftar sah untuk penerbit
    expect((await w.publish.get(`/api/v1/knowledge/${id}`)).status).toBe(200);
    expect((await w.publish.put(`/api/v1/knowledge/${id}/access`, { agentIds: [ag] })).status).toBe(200);
    expect((await w.publish.post(`/api/v1/knowledge/${id}/publish`)).status).toBe(200); // D-34: penerbit boleh orang lain; (sama dengan pengimpor pun boleh — lihat test 'both')
    expect((await w.publish.post(`/api/v1/knowledge/${id}/archive`)).status).toBe(200);
    expect((await w.manage.get("/api/v1/knowledge-search?agentId=" + ag + "&q=panduan")).status).toBe(200); // uji pencarian: izin manage
    expect((await w.publish.get("/api/v1/knowledge-search?agentId=" + ag + "&q=panduan")).status).toBe(403);
  });
});

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 knowledge: teks langsung, status, versi, penerbitan", () => {
  it("membuat teks langsung → siap_ditinjau; draft v1 berisi teks bersih (karakter tersembunyi dibuang), sha256 dan ukuran sesuai; audit tanpa isi dokumen", async () => {
    const w = await world();
    const mark = await auditMark();
    const raw = `CONTOH Informasi${String.fromCodePoint(0x200b)} Bisnis\r\n\r\n\r\n\r\nPendaftaran dibuka\u0000.`;
    const r = await create(w.manage, { title: "  CONTOH   Informasi Bisnis ", text: raw });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ ok: true, status: "siap_ditinjau", errorCategory: null });
    const [s] = await q("select title, scope, kind, status, is_sample, owner_agent_id from knowledge_sources");
    expect(s).toMatchObject({ title: "CONTOH Informasi Bisnis", scope: "shared", kind: "teks", status: "siap_ditinjau", is_sample: true, owner_agent_id: null });
    const [v] = await q("select version_no, status, content_text, content_sha256, byte_size, error_category, created_by from knowledge_source_versions");
    expect(v).toMatchObject({ version_no: 1, status: "draft", content_text: "CONTOH Informasi Bisnis\n\nPendaftaran dibuka.", error_category: null });
    expect(v.content_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(v.byte_size).toBe(Buffer.byteLength(raw, "utf8"));
    const rows = await auditSince(mark, "knowledge.%");
    expect(rows.map((x) => x.action)).toEqual(["knowledge.created", "knowledge.processed"]);
    expect(JSON.stringify(rows)).not.toContain("Pendaftaran dibuka"); // isi dokumen TIDAK masuk audit
    expect(rows[1]!.metadata).toMatchObject({ chars: 44, hiddenCharsRemoved: 2 });
    expect(rows.every((x) => x.actor_user_id)).toBe(true);
  });

  it("validasi: ruang lingkup/pemilik tidak konsisten, kombinasi jenis↔isi salah, judul kosong, kolom asing → 400 TANPA menulis apa pun; judul kembar → 409", async () => {
    const w = await world();
    const ag = await mkAgent("Agen CONTOH");
    const bad: [string, unknown][] = [
      ["agent tanpa pemilik", { title: "A", scope: "agent", kind: "teks", text: "x" }],
      ["shared dengan pemilik", { title: "A", scope: "shared", ownerAgentId: ag, kind: "teks", text: "x" }],
      ["pemilik tidak ada", { title: "A", scope: "agent", ownerAgentId: randomUUID(), kind: "teks", text: "x" }],
      ["teks dengan berkas", { title: "A", scope: "shared", kind: "teks", fileBase64: b64("x") }],
      ["pdf dengan teks", { title: "A", scope: "shared", kind: "pdf", text: "x" }],
      ["docx tanpa apa pun", { title: "A", scope: "shared", kind: "docx" }],
      ["judul kosong", { title: "   ", scope: "shared", kind: "teks", text: "x" }],
      ["kolom asing", { title: "A", scope: "shared", kind: "teks", text: "x", status: "aktif" }],
      ["jenis asing", { title: "A", scope: "shared", kind: "xls", text: "x" }],
    ];
    for (const [label, body] of bad) {
      const r = await w.both.post("/api/v1/knowledge", body);
      expect(r.status, label).toBe(400);
    }
    expect((await q("select (select count(*)::int from knowledge_sources) s, (select count(*)::int from knowledge_source_versions) v"))[0]).toEqual({ s: 0, v: 0 });
    expect((await create(w.both, { title: "Panduan A", text: "satu" })).status).toBe(201);
    expect((await create(w.both, { title: "  panduan a ", text: "dua" })).body.error.code).toBe("JUDUL_SUDAH_ADA");
    expect((await create(w.both, { title: "Panduan A", scope: "agent", ownerAgentId: ag, text: "tiga" })).status).toBe(201); // cakupan lain: boleh
  });

  it("teks hanya karakter tersembunyi/kosong → sumber dibuat berstatus gagal (tanpa_teks) dan TIDAK dapat diterbitkan; ganti isi → pulih pada draft yang sama", async () => {
    const w = await world();
    const r = await create(w.both, { title: "CONTOH Kosong", text: `  ${String.fromCodePoint(0x200b)}\n ` });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ ok: false, status: "gagal", errorCategory: "tanpa_teks" });
    expect((await q("select content_text, error_category from knowledge_source_versions"))[0]).toEqual({ content_text: null, error_category: "tanpa_teks" });
    expect((await w.both.post(`/api/v1/knowledge/${r.body.id}/publish`)).body.error.code).toBe("DRAFT_GAGAL");
    const fix = await w.both.patch(`/api/v1/knowledge/${r.body.id}`, { text: "Sekarang berisi." });
    expect(fix.body).toMatchObject({ ok: true, status: "siap_ditinjau" });
    expect((await q("select count(*)::int n from knowledge_source_versions"))[0].n).toBe(1); // draft dipakai ulang, bukan versi baru
    expect((await w.both.post(`/api/v1/knowledge/${r.body.id}/publish`)).status).toBe(200);
  });

  it("terbit: siap_ditinjau → aktif; versi draft → terbit (dengan pelaku & waktu); terbit ulang tanpa draft → 409; terbit bersamaan → tepat satu berhasil", async () => {
    const w = await world();
    const id = (await create(w.both, { title: "Panduan A", text: "Isi satu." })).body.id;
    const [r1, r2] = await Promise.all([w.both.post(`/api/v1/knowledge/${id}/publish`), w.both.post(`/api/v1/knowledge/${id}/publish`)]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect([r1, r2].find((r) => r.status === 409)!.body.error.code).toBe("TANPA_DRAFT");
    expect((await q("select status from knowledge_sources"))[0].status).toBe("aktif");
    const v = (await q("select status, published_by, published_at from knowledge_source_versions"))[0];
    expect(v.status).toBe("terbit");
    expect(v.published_by).toBeTruthy();
    expect(v.published_at).toBeTruthy();
    const d = (await w.both.get(`/api/v1/knowledge/${id}`)).body;
    expect(d).toMatchObject({ publishedText: "Isi satu.", draftText: null });
    expect(d.source.status).toBe("aktif");
  });

  it("penerbit boleh orang yang sama dengan pengunggah (D-34)", async () => {
    const w = await world();
    const id = (await create(w.both, { title: "Panduan B", text: "Isi." })).body.id;
    expect((await w.both.post(`/api/v1/knowledge/${id}/publish`)).status).toBe(200);
    const au = await q("select a.actor_user_id from audit_log a where a.action in ('knowledge.created','knowledge.published') and a.object_id = $1 order by a.id", [id]);
    expect(au[0]!.actor_user_id).toBe(au[1]!.actor_user_id);
  });

  it("ubah sumber AKTIF: draft v2 lahir, sumber tetap aktif dan versi terbit v1 TETAP yang dilayani sampai v2 diterbitkan; ubah lagi memakai ulang draft (tanpa v3)", async () => {
    const w = await world();
    const id = await activeSource(w, "Panduan C", "Versi satu mengenai alpha.");
    const { agent } = await publishedAgent("Agen CONTOH", [id]);
    await w.both.put(`/api/v1/knowledge/${id}/access`, { agentIds: [agent] });
    const hit = async (term: string) => (await searchForAgent(agent, term, { allowSample: true })).map((h) => h.versionNo);
    expect(await hit("alpha")).toEqual([1]);
    const p = await w.both.patch(`/api/v1/knowledge/${id}`, { text: "Versi dua mengenai bravo." });
    expect(p.body).toMatchObject({ ok: true, status: "aktif" });
    expect((await q("select status from knowledge_sources"))[0].status).toBe("aktif");
    expect(await hit("bravo")).toEqual([]); // draft TIDAK pernah dilayani
    expect(await hit("alpha")).toEqual([1]);
    await w.both.patch(`/api/v1/knowledge/${id}`, { text: "Versi dua revisi mengenai charlie." });
    expect((await q("select version_no, status from knowledge_source_versions order by version_no")).map((x) => `${x.version_no}:${x.status}`)).toEqual(["1:terbit", "2:draft"]);
    await w.both.post(`/api/v1/knowledge/${id}/publish`);
    expect((await q("select version_no, status from knowledge_source_versions order by version_no")).map((x) => `${x.version_no}:${x.status}`)).toEqual(["1:diganti", "2:terbit"]);
    expect(await hit("alpha")).toEqual([]);
    expect(await hit("charlie")).toEqual([2]);
    const d = (await w.both.get(`/api/v1/knowledge/${id}`)).body;
    expect(d.versions.map((v: { versionNo: number; status: string }) => `${v.versionNo}:${v.status}`)).toEqual(["2:terbit", "1:diganti"]);
  });

  it("ganti judul saja: teraudit; judul kembar ditolak; arsip → tidak dapat diubah/terbit/diatur akses (409), arsip ulang idempoten", async () => {
    const w = await world();
    const a = (await create(w.both, { title: "Panduan A", text: "satu" })).body.id;
    await create(w.both, { title: "Panduan B", text: "dua" });
    const mark = await auditMark();
    expect((await w.both.patch(`/api/v1/knowledge/${a}`, { title: "Panduan Baru" })).status).toBe(200);
    expect((await auditSince(mark, "knowledge.renamed"))[0]!.metadata).toMatchObject({ from: "Panduan A", to: "Panduan Baru" });
    expect((await w.both.patch(`/api/v1/knowledge/${a}`, { title: "panduan b" })).body.error.code).toBe("JUDUL_SUDAH_ADA");
    expect((await w.both.patch(`/api/v1/knowledge/${a}`, {})).status).toBe(400);
    expect((await w.both.post(`/api/v1/knowledge/${a}/archive`)).body).toMatchObject({ changed: true });
    expect((await w.both.post(`/api/v1/knowledge/${a}/archive`)).body).toMatchObject({ changed: false });
    for (const r of [await w.both.patch(`/api/v1/knowledge/${a}`, { text: "x" }), await w.both.post(`/api/v1/knowledge/${a}/publish`), await w.both.put(`/api/v1/knowledge/${a}/access`, { agentIds: [] })]) {
      expect([r.status, r.body.error.code]).toEqual([409, "DIARSIPKAN"]);
    }
    expect((await create(w.both, { title: "Panduan Baru", text: "boleh dipakai lagi setelah arsip" })).status).toBe(201);
  });

  it("jalur impor J0-08: sumber berstatus 'draft' (belum ditinjau) dengan isi dapat diterbitkan; id tak dikenal → 404", async () => {
    const w = await world();
    const id = await draftOnly("Informasi Bisnis", "Informasi bisnis fiktif.", "draft");
    expect((await w.both.get("/api/v1/knowledge")).body.items[0]).toMatchObject({ status: "draft", draftState: "siap" });
    expect((await w.both.post(`/api/v1/knowledge/${id}/publish`)).status).toBe(200);
    expect((await q("select status from knowledge_sources"))[0].status).toBe("aktif");
    expect((await w.both.post(`/api/v1/knowledge/${randomUUID()}/publish`)).status).toBe(404);
    expect((await w.both.get(`/api/v1/knowledge/${randomUUID()}`)).status).toBe(404);
    expect((await w.both.get("/api/v1/knowledge/bukan-uuid")).status).toBe(400);
  });

  it("daftar: filter status/cakupan/judul (LIKE aman terhadap % dan _), ringkasan versi terbit/draft, tanpa isi dokumen", async () => {
    const w = await world();
    const ag = await mkAgent("Agen CONTOH");
    const a = await activeSource(w, "Panduan Alpha", "isi-rahasia-alpha");
    await create(w.both, { title: "Panduan Beta", text: "isi beta" });
    await create(w.both, { title: "100% Khusus_Agen", scope: "agent", ownerAgentId: ag, text: "isi khusus" });
    await w.both.patch(`/api/v1/knowledge/${a}`, { text: "isi alpha dua" });
    const all = (await w.both.get("/api/v1/knowledge")).body.items as any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(all.map((i) => i.title)).toEqual(["100% Khusus_Agen", "Panduan Alpha", "Panduan Beta"]);
    expect(all.find((i) => i.title === "Panduan Alpha")).toMatchObject({ status: "aktif", publishedVersionNo: 1, draftVersionNo: 2, draftState: "siap" });
    expect(all.find((i) => i.title === "100% Khusus_Agen")).toMatchObject({ scope: "agent", ownerAgentName: "Agen CONTOH" });
    expect(JSON.stringify(all)).not.toContain("isi-rahasia-alpha");
    const f = async (qs: string) => ((await w.both.get(`/api/v1/knowledge?${qs}`)).body.items as { title: string }[]).map((i) => i.title);
    expect(await f("scope=agent")).toEqual(["100% Khusus_Agen"]);
    expect(await f("status=siap_ditinjau")).toEqual(["100% Khusus_Agen", "Panduan Beta"]);
    expect(await f("q=beta")).toEqual(["Panduan Beta"]);
    expect(await f("q=%25")).toEqual(["100% Khusus_Agen"]); // % dicari sebagai karakter, bukan wildcard
    expect(await f("q=_")).toEqual(["100% Khusus_Agen"]);
    expect((await w.both.get("/api/v1/knowledge?status=ngawur")).status).toBe(400);
  });
});

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 knowledge: berkas TXT / DOCX / PDF lewat API", () => {
  it("TXT, DOCX, dan PDF berbasis teks berhasil diekstrak → siap_ditinjau; ukuran = ukuran berkas; catatan versi memuat jenis, nama berkas, dan halaman", async () => {
    const w = await world();
    const files: [string, "txt" | "docx" | "pdf", Buffer, string][] = [
      ["CONTOH TXT", "txt", Buffer.from("Baris satu fiktif\nBaris dua", "utf8"), "Baris satu fiktif\nBaris dua"],
      ["CONTOH DOCX", "docx", docx(["Paragraf satu fiktif", "Paragraf dua"]), "Paragraf satu fiktif\nParagraf dua"],
      ["CONTOH PDF", "pdf", pdf(["Halaman satu fiktif", "Halaman dua"]), "Halaman satu fiktif\n\nHalaman dua"],
    ];
    for (const [title, kind, bytes, expected] of files) {
      const r = await create(w.both, { title, kind, fileName: `C:\\unduhan\\berkas ${kind}.${kind}`, fileBase64: b64(bytes) });
      expect(r.body, title).toMatchObject({ ok: true, status: "siap_ditinjau" });
      const v = (await q("select content_text, byte_size, change_note from knowledge_source_versions v join knowledge_sources s on s.id = v.source_id where s.title = $1", [title]))[0];
      expect(v.content_text).toBe(expected);
      expect(v.byte_size).toBe(bytes.length);
      expect(v.change_note).toContain(`Unggah ${kind.toUpperCase()}: berkas ${kind}.${kind}`); // jalur direktori dibuang dari nama berkas
    }
    expect((await q("select change_note from knowledge_source_versions v join knowledge_sources s on s.id = v.source_id where s.title = 'CONTOH PDF'"))[0].change_note).toContain("(2 halaman)");
  });

  it("berkas bermasalah TIDAK menjadi galat HTTP: sumber dibuat berstatus gagal dengan KATEGORI saja (tanpa isi); tidak dapat diterbitkan; unggah ulang yang benar memulihkannya", async () => {
    const w = await world();
    const bomb = zip([{ name: "word/document.xml", data: Buffer.alloc(9 * 1024 * 1024, 0x61), declaredSize: 5 }]);
    const cases: [string, "pdf" | "docx" | "txt", Buffer, string][] = [
      ["PDF rusak", "pdf", Buffer.from("%PDF-1.4\nsampah"), "format_tidak_valid"],
      ["PDF scan", "pdf", pdf([""]), "tanpa_teks"],
      ["PDF terenkripsi", "pdf", pdf(["x"], { encrypt: true }), "terenkripsi"],
      ["DOCX bukan zip", "docx", Buffer.from("bukan docx"), "format_tidak_valid"],
      ["DOCX zip bomb", "docx", bomb, "terlalu_besar"],
      ["TXT biner", "txt", Buffer.from([0x61, 0, 0x62]), "format_tidak_valid"],
    ];
    const mark = await auditMark();
    for (const [title, kind, bytes, category] of cases) {
      const r = await create(w.both, { title, kind, fileBase64: b64(bytes) });
      expect(r.status, title).toBe(201);
      expect(r.body, title).toMatchObject({ ok: false, status: "gagal", errorCategory: category });
      expect((await w.both.post(`/api/v1/knowledge/${r.body.id}/publish`)).body.error.code, title).toBe("DRAFT_GAGAL");
    }
    expect(await q("select content_text from knowledge_source_versions where content_text is not null")).toHaveLength(0);
    const failed = await auditSince(mark, "knowledge.failed");
    expect(failed.map((f) => f.metadata.category)).toEqual(cases.map((c) => c[3]));
    expect(failed.every((f) => f.result === "failure")).toBe(true);
    expect(JSON.stringify(failed)).not.toMatch(/sampah|bukan docx/);
    // pemulihan: berkas yang benar pada sumber yang sama
    const id = (await q("select id from knowledge_sources where title = 'PDF scan'"))[0].id;
    const fix = await w.both.patch(`/api/v1/knowledge/${id}`, { fileBase64: b64(pdf(["Kini berteks"])) });
    expect(fix.body).toMatchObject({ ok: true, status: "siap_ditinjau" });
    expect((await w.both.post(`/api/v1/knowledge/${id}/publish`)).status).toBe(200);
  });

  it("base64 tidak sah → sumber gagal (format_tidak_valid); muatan melebihi batas → ditolak sebelum diproses (tidak ada baris)", async () => {
    const w = await world();
    const r = await create(w.both, { title: "Base64 rusak", kind: "txt", fileBase64: "abc$" });
    expect(r.body).toMatchObject({ ok: false, errorCategory: "format_tidak_valid" });
    const n = (await q("select count(*)::int n from knowledge_sources"))[0].n;
    const huge = await create(w.both, { title: "Besar", kind: "pdf", fileBase64: "A".repeat(7_400_000) });
    expect([400, 413]).toContain(huge.status);
    expect((await q("select count(*)::int n from knowledge_sources"))[0].n).toBe(n);
  });

  it("jenis tidak boleh berubah saat ganti isi: sumber 'teks' menolak berkas dan sebaliknya (400, draft lama utuh)", async () => {
    const w = await world();
    const t = (await create(w.both, { title: "Teks", text: "isi teks" })).body.id;
    const f = (await create(w.both, { title: "Berkas", kind: "txt", fileBase64: b64("isi berkas") })).body.id;
    expect((await w.both.patch(`/api/v1/knowledge/${t}`, { fileBase64: b64("x") })).status).toBe(400);
    expect((await w.both.patch(`/api/v1/knowledge/${f}`, { text: "x" })).status).toBe(400);
    expect((await q("select content_text from knowledge_source_versions order by content_text")).map((x) => x.content_text)).toEqual(["isi berkas", "isi teks"]);
  });
});

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 knowledge: status 'diproses' dan pemulihan proses yang macet", () => {
  it("sumber yang sedang diproses tidak dapat diubah/diterbitkan (409); yang macet > batas ditandai gagal 'terhenti' saat daftar dibuka; yang baru tidak disentuh", async () => {
    const w = await world();
    const mark = await auditMark();
    const mkStuck = async (title: string, ageMin: number) => {
      const s = (await q("insert into knowledge_sources(title, scope, kind, status, updated_at) values($1,'shared','teks','diproses', now() - make_interval(mins => $2)) returning id", [title, ageMin]))[0].id as string;
      await ownerQuery("insert into knowledge_source_versions(source_id, version_no) values($1,1)", [s]);
      return s;
    };
    const fresh = await mkStuck("Baru diproses", 1);
    const old = await mkStuck("Sudah lama", 30);
    expect((await w.both.patch(`/api/v1/knowledge/${fresh}`, { text: "x" })).body.error.code).toBe("SEDANG_DIPROSES");
    expect((await w.both.post(`/api/v1/knowledge/${fresh}/publish`)).body.error.code).toBe("SEDANG_DIPROSES");
    const items = (await w.both.get("/api/v1/knowledge")).body.items as { id: string; status: string; draftState: string; draftError: string | null }[];
    expect(items.find((i) => i.id === fresh)).toMatchObject({ status: "diproses", draftState: "diproses" });
    expect(items.find((i) => i.id === old)).toMatchObject({ status: "gagal", draftState: "gagal", draftError: "terhenti" });
    expect((await auditSince(mark, "knowledge.stuck")).map((a) => a.metadata.title)).toEqual(["Sudah lama"]);
    // sumber yang macet dapat dipulihkan dengan mengganti isi
    expect((await w.both.patch(`/api/v1/knowledge/${old}`, { text: "Pulih." })).body).toMatchObject({ ok: true, status: "siap_ditinjau" });
  });
});

describe("@tahap-4 knowledge: hasil pemrosesan usang tidak menimpa pekerjaan yang lebih baru", () => {
  it("bila sumber diubah pihak lain di antara fase 1 dan fase 2 → hasil dibuang (409 DIGANTIKAN); draft tidak terisi hasil usang", async () => {
    const w = await world();
    const s = (await q("insert into knowledge_sources(title, scope, kind, status) values('Usang','shared','teks','diproses') returning id, updated_at"))[0];
    const v = (await q("insert into knowledge_source_versions(source_id, version_no) values($1,1) returning id", [s.id]))[0].id as string;
    const actor = { by: randomUUID(), audit: { actorLabel: "uji" } } as never;
    const stale = finishProcessing(s.id, v, s.updated_at, async () => {
      expect((await w.both.patch(`/api/v1/knowledge/${s.id}`, { title: "Diubah selagi diproses" })).status).toBe(409); // fase 1 menolak: masih diproses
      await ownerQuery("update knowledge_sources set updated_at = now() + interval '1 second' where id = $1", [s.id]); // pihak lain mengubah sumber
      return { ex: { text: "HASIL-USANG", pages: null, removedHidden: 0 }, byteSize: 11, note: "x" };
    }, actor, "Usang");
    await expect(stale).rejects.toMatchObject({ code: "DIGANTIKAN", status: 409 });
    expect((await q("select content_text, error_category from knowledge_source_versions"))[0]).toEqual({ content_text: null, error_category: null });
    // token sama → hasil diterima
    const [{ updated_at }] = await q("select updated_at from knowledge_sources where id = $1", [s.id]);
    await expect(finishProcessing(s.id, v, updated_at, async () => ({ ex: { text: "HASIL-BARU", pages: null, removedHidden: 0 }, byteSize: 10, note: "x" }), actor, "Usang")).resolves.toMatchObject({ ok: true, status: "siap_ditinjau" });
    expect((await q("select content_text from knowledge_source_versions"))[0].content_text).toBe("HASIL-BARU");
  });
});

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 knowledge: akses DUA ARAH (sumber mengizinkan agent DAN versi agent memilih sumber) + pencarian FTS", () => {
  const WORD = "gelombang";
  const text = (label: string) => `${label}: pendaftaran ${WORD} berikutnya dibuka.`;
  const hitTitles = async (agent: string, term = WORD, allowSample = true) => (await searchForAgent(agent, term, { allowSample, limit: 8 })).map((h) => h.title.slice(0, 2)).sort();
  const publishNew = async (w: Awaited<ReturnType<typeof world>>, title: string, body: string, o: { scope?: "agent"; owner?: string } = {}) => {
    const r = await create(w.both, { title, text: body, ...(o.scope ? { scope: "agent", ownerAgentId: o.owner } : {}) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await w.both.post(`/api/v1/knowledge/${r.body.id}/publish`)).status).toBe(200);
    return r.body.id as string;
  };

  it("matriks akses: hanya sumber yang DIPILIH agent DAN mengizinkan agent (atau milik agent itu) yang ditemukan", async () => {
    const w = await world();
    const A = await mkAgent("Agen A"); const B = await mkAgent("Agen B");
    const s1 = await publishNew(w, "S1 shared dipilih+diizinkan", text("S1"));
    const s2 = await publishNew(w, "S2 shared dipilih tanpa izin", text("S2"));
    const s3 = await publishNew(w, "S3 shared diizinkan tanpa dipilih", text("S3"));
    const s4 = await publishNew(w, "S4 milik B dipilih A", text("S4"), { scope: "agent", owner: B });
    const s5 = await publishNew(w, "S5 milik A dipilih A", text("S5"), { scope: "agent", owner: A });
    const s6 = await publishNew(w, "S6 milik A tidak dipilih", text("S6"), { scope: "agent", owner: A });
    const s7 = await publishNew(w, "S7 shared diarsipkan", text("S7"));
    await w.both.put(`/api/v1/knowledge/${s1}/access`, { agentIds: [A] });
    await w.both.put(`/api/v1/knowledge/${s3}/access`, { agentIds: [A, B] });
    await w.both.put(`/api/v1/knowledge/${s7}/access`, { agentIds: [A] });
    await w.both.post(`/api/v1/knowledge/${s7}/archive`);
    await publishedAgent("A", [s1, s2, s4, s5, s7], { agent: A });
    await publishedAgent("B", [s3, s6], { agent: B }); // B memilih S3 (diizinkan) dan S6 (milik A: B bukan pemilik)
    expect(await hitTitles(A)).toEqual(["S1", "S5"]);
    expect(await hitTitles(B)).toEqual(["S3"]);
  });

  it("hanya versi TERBIT yang dilayani: draft baru, versi lama (diganti), dan sumber tanpa versi terbit tidak pernah keluar", async () => {
    const w = await world();
    const A = await mkAgent("Agen A");
    const s = await publishNew(w, "Panduan", "versi pertama alpha");
    const draftOnlyId = await draftOnly("Belum terbit", "isi-rahasia-draft gelombang", "siap_ditinjau");
    await w.both.put(`/api/v1/knowledge/${s}/access`, { agentIds: [A] });
    await w.both.put(`/api/v1/knowledge/${draftOnlyId}/access`, { agentIds: [A] });
    await publishedAgent("A", [s, draftOnlyId], { agent: A });
    await w.both.patch(`/api/v1/knowledge/${s}`, { text: "versi kedua bravo-draft" });
    expect(await hitTitles(A, "alpha")).toEqual(["Pa"]);
    expect(await hitTitles(A, "bravo")).toEqual([]);
    expect(await hitTitles(A, "gelombang")).toEqual([]); // sumber tanpa versi terbit
  });

  it("agent harus AKTIF dan punya versi TERBIT yang memilih sumber: nonaktif, tanpa versi terbit, atau pilihan hanya di versi draft → kosong", async () => {
    const w = await world();
    const s = await publishNew(w, "Panduan", text("P"));
    const mkAllowed = async (name: string, status: "aktif" | "nonaktif" = "aktif") => { const a = await mkAgent(name, status); await w.both.put(`/api/v1/knowledge/${s}/access`, { agentIds: [...((await w.both.get(`/api/v1/knowledge/${s}`)).body.allowedAgentIds as string[]), a] }); return a; };
    const nonaktif = await mkAllowed("Nonaktif", "nonaktif");
    const tanpaVersi = await mkAllowed("Tanpa versi");
    const draftSaja = await mkAllowed("Draft saja");
    const normal = await mkAllowed("Normal");
    await publishedAgent("x", [s], { agent: nonaktif });
    await publishedAgent("x", [s], { agent: draftSaja, publish: false }); // pilihan baru ada di versi draft
    await publishedAgent("x", [s], { agent: normal });
    expect(await hitTitles(nonaktif)).toEqual([]);
    expect(await hitTitles(tanpaVersi)).toEqual([]);
    expect(await hitTitles(draftSaja)).toEqual([]);
    expect(await hitTitles(normal)).toEqual(["Pa"]);
  });

  it("mencabut izin sumber (atau mengarsipkan) langsung menghentikan akses; mengembalikan izin memulihkannya; perubahan akses teraudit dan idempoten", async () => {
    const w = await world();
    const A = await mkAgent("Agen A"); const B = await mkAgent("Agen B");
    const s = await publishNew(w, "Panduan", text("P"));
    await publishedAgent("A", [s], { agent: A }); await publishedAgent("B", [s], { agent: B });
    const mark = await auditMark();
    expect((await w.both.put(`/api/v1/knowledge/${s}/access`, { agentIds: [A, B, A] })).body).toMatchObject({ added: 2, removed: 0 });
    expect([await hitTitles(A), await hitTitles(B)]).toEqual([["Pa"], ["Pa"]]);
    expect((await w.both.put(`/api/v1/knowledge/${s}/access`, { agentIds: [B] })).body).toMatchObject({ added: 0, removed: 1 });
    expect([await hitTitles(A), await hitTitles(B)]).toEqual([[], ["Pa"]]);
    expect((await w.both.put(`/api/v1/knowledge/${s}/access`, { agentIds: [B] })).body).toMatchObject({ added: 0, removed: 0 }); // tanpa perubahan → tanpa audit baru
    const au = await auditSince(mark, "knowledge.access_changed");
    expect(au).toHaveLength(2);
    expect(au[1]!.metadata).toMatchObject({ removed: [A], added: [], total: 1 });
    await w.both.post(`/api/v1/knowledge/${s}/archive`);
    expect(await hitTitles(B)).toEqual([]);
    expect((await w.both.get(`/api/v1/knowledge/${s}`)).body.allowedAgentIds).toEqual([B]); // data izin tetap (riwayat), tetapi arsip menutup akses
  });

  it("akses per agent hanya untuk shared (khusus-agent → 400); agent tidak dikenal → 400 dan tidak ada yang berubah", async () => {
    const w = await world();
    const A = await mkAgent("Agen A");
    const own = await publishNew(w, "Khusus", text("K"), { scope: "agent", owner: A });
    const sh = await publishNew(w, "Shared", text("S"));
    const r = await w.both.put(`/api/v1/knowledge/${own}/access`, { agentIds: [A] });
    expect([r.status, r.body.error.code]).toEqual([400, "BUKAN_SHARED"]);
    expect((await w.both.put(`/api/v1/knowledge/${sh}/access`, { agentIds: [A, randomUUID()] })).status).toBe(400);
    expect((await w.both.put(`/api/v1/knowledge/${sh}/access`, { agentIds: ["bukan-uuid"] })).status).toBe(400);
    expect((await q("select count(*)::int n from knowledge_source_agents"))[0].n).toBe(0);
  });

  it("CONTOH: ditemukan hanya di non-production; di production tidak ditemukan dan TIDAK dapat diterbitkan", async () => {
    const w = await world();
    const A = await mkAgent("Agen A");
    const s = await publishNew(w, "CONTOH Panduan", text("C"));
    await w.both.put(`/api/v1/knowledge/${s}/access`, { agentIds: [A] });
    await publishedAgent("A", [s], { agent: A });
    expect(await hitTitles(A, WORD, true)).toEqual(["CO"]);
    expect(await hitTitles(A, WORD, false)).toEqual([]);
    expect(await q("select is_sample from knowledge_sources")).toEqual([{ is_sample: true }]);
    const prev = process.env.APP_ENV;
    try {
      process.env.APP_ENV = "production"; resetEnvCacheForTests();
      w.both.cookie = w.both.cookie?.replace(/^teone_session=/, "__Host-teone_session=") ?? null;
      const n = (await create(w.both, { title: "CONTOH Baru", text: "isi baru" })).body.id;
      const r = await w.both.post(`/api/v1/knowledge/${n}/publish`);
      expect([r.status, r.body.error.code]).toEqual([409, "CONTOH_DI_PRODUCTION"]);
      expect((await w.both.get(`/api/v1/knowledge-search?agentId=${A}&q=${WORD}`)).body.hits).toEqual([]); // sudah terbit sebelumnya, tetap tidak ditawarkan di production
    } finally { process.env.APP_ENV = prev; resetEnvCacheForTests(); }
  });

  it("FTS bahasa Indonesia: stemming (mendaftar ↔ pendaftaran), peringkat menurut kemunculan, batas jumlah, potongan konteks dibatasi", async () => {
    const w = await world();
    const A = await mkAgent("Agen A");
    const ids = [
      await publishNew(w, "Satu", "Cara mendaftar program sangat mudah."),
      await publishNew(w, "Dua", "Pendaftaran pendaftaran pendaftaran: daftar lewat formulir, daftar sekarang."),
      await publishNew(w, "Tiga", "Materi tidak terkait sama sekali."),
      await publishNew(w, "Empat", `${"pendaftaran ".repeat(10)}${"x".repeat(MAX_CONTEXT_CHARS + 500)}`),
    ];
    for (const id of ids) await w.both.put(`/api/v1/knowledge/${id}/access`, { agentIds: [A] });
    await publishedAgent("A", ids, { agent: A });
    const hits = await searchForAgent(A, "mendaftar", { allowSample: true, limit: 8 });
    expect(hits.map((h) => h.title).sort()).toEqual(["Dua", "Empat", "Satu"]); // "Tiga" tidak cocok
    expect(hits[0]!.rank).toBeGreaterThanOrEqual(hits[1]!.rank);
    const empat = hits.find((h) => h.title === "Empat")!;
    expect(empat.excerpt.length).toBe(MAX_CONTEXT_CHARS);
    expect(empat.truncated).toBe(true);
    expect(hits.find((h) => h.title === "Satu")!.truncated).toBe(false);
    expect(await searchForAgent(A, "mendaftar", { allowSample: true, limit: 1 })).toHaveLength(1);
    expect(await searchForAgent(A, "mendaftar", { allowSample: true, limit: 999 })).toHaveLength(3); // dibatasi ke MAX_SEARCH_RESULTS (8) dan jumlah cocok
    // batas jujur FTS (ADR-0011): tidak semantik — sinonim tidak ditemukan
    expect(await searchForAgent(A, "biaya", { allowSample: true })).toEqual([]);
  });

  it("jumlah hasil dibatasi MAX_SEARCH_RESULTS (8) walau diminta lebih banyak; limit minimum 1", async () => {
    const A = await mkAgent("Agen A");
    const ids: string[] = [];
    for (let i = 0; i < 11; i++) {
      const s = await draftOnly(`Sumber ${String(i).padStart(2, "0")}`, `pendaftaran nomor ${i}`);
      await ownerQuery("update knowledge_source_versions set status='terbit', published_by=$2, published_at=now() where source_id=$1", [s, USER]);
      await ownerQuery("update knowledge_sources set status='aktif' where id=$1", [s]);
      await ownerQuery("insert into knowledge_source_agents(source_id, agent_id) values($1,$2)", [s, A]);
      ids.push(s);
    }
    await publishedAgent("A", ids, { agent: A });
    expect(await searchForAgent(A, "pendaftaran", { allowSample: true, limit: 999 })).toHaveLength(8);
    expect(await searchForAgent(A, "pendaftaran", { allowSample: true, limit: 0 })).toHaveLength(1);
    expect(await searchForAgent(A, "pendaftaran", { allowSample: true })).toHaveLength(5); // bawaan
  });

  it("kueri jahat atau kosong aman: operator tsquery, kutip, titik koma, panjang berlebih → tanpa galat dan tanpa kebocoran", async () => {
    const w = await world();
    const A = await mkAgent("Agen A");
    const s = await publishNew(w, "Panduan", "Isi tentang pendaftaran.");
    await w.both.put(`/api/v1/knowledge/${s}/access`, { agentIds: [A] });
    await publishedAgent("A", [s], { agent: A });
    for (const evil of ["", "   ", "'; DROP TABLE knowledge_sources; --", "pendaftaran & | ! ( ) :* <->", "\\", '"', "a".repeat(5000), "pendaftaran' OR '1'='1"]) {
      await expect(searchForAgent(A, evil, { allowSample: true })).resolves.toBeInstanceOf(Array);
    }
    expect(await hitTitles(A, "pendaftaran' OR '1'='1")).toEqual(["Pa"]); // dikutip sebagai kata, bukan SQL/tsquery
    expect((await q("select count(*)::int n from knowledge_sources"))[0].n).toBe(1);
    expect(await searchForAgent(randomUUID(), "pendaftaran", { allowSample: true })).toEqual([]);
  });

  it("API uji pencarian (izin manage) mengembalikan persis apa yang dilihat agent; daftar agent ringkas tersedia", async () => {
    const w = await world();
    const A = await mkAgent("Agen A");
    const s = await publishNew(w, "Panduan", text("P"));
    await w.both.put(`/api/v1/knowledge/${s}/access`, { agentIds: [A] });
    await publishedAgent("A", [s], { agent: A });
    const r = await w.manage.get(`/api/v1/knowledge-search?agentId=${A}&q=${WORD}`);
    expect(r.status).toBe(200);
    expect(r.body.hits).toHaveLength(1);
    expect(r.body.hits[0]).toMatchObject({ title: "Panduan", versionNo: 1, scope: "shared", truncated: false });
    expect((await w.manage.get("/api/v1/knowledge-agents")).body.items).toEqual([{ id: A, name: "Agen A", status: "aktif" }]);
    expect((await w.manage.get(`/api/v1/knowledge-search?agentId=bukan&q=x`)).status).toBe(400);
    expect((await w.manage.get(`/api/v1/knowledge-search?agentId=${A}`)).status).toBe(400);
  });
});
