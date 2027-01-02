/**
 * @tahap-4 Kontrol "kartu mengizinkan agent" di layar Kartu Program (ADR-0053). Database NYATA; tanpa AI, tanpa Meta, tanpa jaringan. Data SINTETIS ("CONTOH").
 * Yang dikunci di sini (API/layanan yang SUDAH ada dipakai ulang; tidak ada API baru):
 *  (i)   `listCards` memuat `allowedAgents {total, active}` per kartu (0, beberapa, campuran aktif/nonaktif);
 *  (ii)  `listAgentsForCards`: daftar SEMUA agent (termasuk nonaktif) untuk pemegang izin kelola ATAU terbit; 403 tanpa keduanya; 404 FEATURE_DISABLED saat flag mati;
 *  (iii) TANPA izin otomatis dan tanpa perubahan data kartu yang ada: createCard, importCard, publishCard, archiveCard, updateCardDraft tidak menulis `program_card_agents`;
 *  (iv)  butir 5 ujung-ke-ujung: menyimpan sebagai diff (`agentIdsToSave`) tidak menghapus izin agent yang tidak tampil, padahal PUT "hanya yang tampil" memang menghapusnya (kontras);
 *  (v)   izin terbit vs tanpa izin lewat API (server tetap penjaga);
 *  (vi)  simpan lalu hapus izin, teraudit tiap langkah, idempoten tanpa audit baru;
 *  (vii) kartu diarsipkan ⇒ 409 dan daftar tidak berubah;
 *  (viii) DUA PIHAK SETUJU dengan `loadAgentRuntime`: hanya kartu aktif + terbit yang DIPILIH versi terbit agent DAN MENGIZINKAN agent masuk `rt.cards`.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db/client";
import { AppError } from "@/lib/errors";
import { loadAgentRuntime } from "@/modules/automation/ai-context";
import { listAgentsForCards, listCards } from "@/modules/program-cards";
import { loadPermissionSet } from "@/modules/roles-permissions/loader";
import type { Ctx } from "@/modules/shared/context";
import { ownerQuery, resetDb } from "../helpers/db";
import { makeChannel, makeRole, makeUser, loginFull } from "../helpers/fixtures";
import { enableFlag, makeTeam } from "../helpers/inbox";

afterAll(closeDb);
beforeEach(resetDb);

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
type R = { status: number; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
type C = { get: (p: string) => Promise<R>; post: (p: string, b?: unknown) => Promise<R>; put: (p: string, b?: unknown) => Promise<R>; patch: (p: string, b?: unknown) => Promise<R> };
/** audit_log append-only dan TIDAK dikosongkan antar-tes: baca hanya baris SESUDAH penanda ini. */
const auditMark = async () => (await q("select coalesce(max(id), 0)::int n from audit_log"))[0].n as number;
const auditSince = (mark: number, like: string) => q("select action, metadata, actor_user_id from audit_log where id > $1 and action like $2 order by id", [mark, like]);

async function world() {
  await enableFlag("ai_agents");
  const ch = await makeChannel("Admisi — contoh", "Admisi");
  const team = await makeTeam("Tim Uji");
  const mk = async (name: string, grants: { permission: string; scopeAll?: boolean; channelIds?: string[] }[]) => loginFull(await makeUser({ roleIds: [(await makeRole(`Peran ${name}`, grants)).id], name })) as unknown as Promise<C>;
  const all = (...perms: string[]) => perms.map((permission) => ({ permission, scopeAll: true }));
  return {
    ch, team,
    mgr: await mk("Pengelola kartu", all("programcard.manage")),
    pub: await mk("Penerbit kartu", all("programcard.publish")),
    both: await mk("Kartu penuh", all("programcard.manage", "programcard.publish")),
    scoped: await mk("Kartu terbatas channel", [{ permission: "programcard.manage", channelIds: [ch.id] }, { permission: "programcard.publish", channelIds: [ch.id] }]),
    nobody: await mk("Tanpa izin", all("channel.view")),
    ag: await mk("Pengelola agent", all("agent.view", "agent.manage", "agent.publish")),
  };
}
type W = Awaited<ReturnType<typeof world>>;

/** Ctx tingkat layanan (sama dengan yang dibangun `apiFull`): pengguna nyata di DB + izin dari peran. */
async function ctxFor(perms: string[]): Promise<Ctx> {
  const role = await makeRole(`Peran uji ${randomUUID().slice(0, 6)}`, perms.map((permission) => ({ permission, scopeAll: true })));
  const u = await makeUser({ roleIds: [role.id] });
  return {
    user: { id: u.id, email: u.email, name: "Penguji", isSuperAdmin: false, mustChangePassword: false, totpEnabled: false, totpRequired: false, requires2fa: false },
    sessionTokenHash: "x", csrfToken: "x", stage: "full", correlationId: randomUUID(), ip: null, userAgent: null,
    perms: await loadPermissionSet(getDb(), u.id, false),
  };
}

// ───────────── fixture sintetis ─────────────
const cardMd = (code: string, o: { versi?: string; extra?: string } = {}) =>
  `# [KARTU PROGRAM] ${code} — Program Fiktif ${code}\n\nKode program: ${code} | Tipe: TERJADWAL | Aturan harga: LANGSUNG\n` +
  `Versi ${o.versi ?? "1.0"} | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2027 | Pemilik: Tim Uji\n\nKartu ini TIDAK memuat jadwal, harga, atau link.\n\n1. FAKTA\n- Fakta fiktif.\n${o.extra ?? ""}\n`;
const importCard = (c: C, code: string, o: { versi?: string; extra?: string } = {}) => c.post("/api/v1/program-card-imports", { text: cardMd(code, o), fileName: "kartu-contoh.md", dryRun: false });
const idOfCard = async (code: string) => (await q("select id from program_cards where code = $1", [code]))[0].id as string;
/** Kartu TERBIT (status aktif) lewat jalur API nyata: impor → terbit. */
async function publishedCard(w: W, code: string): Promise<string> {
  expect((await importCard(w.both, code)).body, code).toMatchObject({ applied: true });
  const id = await idOfCard(code);
  expect((await w.both.post(`/api/v1/program-cards/${id}/publish`)).status, code).toBe(200);
  return id;
}
/** Agent mentah (tanpa versi): cukup untuk daftar/izin sisi kartu. */
const rawAgent = async (name: string, status: "aktif" | "nonaktif" = "aktif") => (await q("insert into ai_agents(name, status) values($1,$2) returning id", [name, status]))[0].id as string;
const putAgents = (c: C, cardId: string, agentIds: string[]) => c.put(`/api/v1/program-cards/${cardId}/agents`, { agentIds });
const allowedIds = async (cardId: string) => (await q("select agent_id from program_card_agents where program_card_id = $1 order by created_at, agent_id", [cardId])).map((r) => r.agent_id as string).sort();
const cardRows = () => q("select program_card_id, agent_id, created_by, created_at from program_card_agents order by program_card_id, agent_id");

const config = (team: string) => ({
  skema: "agent-v1", peran: "Admisi (CONTOH)", identitas: "Agen CONTOH", bahasa: "Bahasa Indonesia", nada: "Resmi dan ramah", sapaan: "Bapak/Ibu",
  emoji: { mode: "terbatas", diizinkan: ["😊", "🙏"] }, batasGaya: { maksKalimat: 2, maksKataPerKalimat: 15, maksPertanyaan: 1 },
  instruksi: "Jawab hanya dari sumber yang diizinkan; bila tidak ada, eskalasi.", eskalasi: [{ alasan: "default", timId: team }],
  teksTanyaNamaKota: "Halo Bapak/Ibu, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?", teksTanyaNamaKotaUlang: "Mohon maaf, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?",
});
/** Agent AKTIF dengan versi TERBIT v1 yang MEMILIH kartu-kartu itu (sisi agent), lewat API nyata: buat → simpan draft → pilih sumber → terbitkan. */
async function agentSelecting(w: W, name: string, cardIds: string[]): Promise<string> {
  const r = await w.ag.post("/api/v1/ai-agents", { name });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const id = r.body.id as string;
  const d = (await w.ag.get(`/api/v1/ai-agents/${id}`)).body;
  expect((await w.ag.put(`/api/v1/ai-agents/${id}/draft`, { config: config(w.team), baseSha: d.editBaseSha })).status).toBe(200);
  expect((await w.ag.put(`/api/v1/ai-agents/${id}/sources`, { programCardIds: cardIds, knowledgeSourceIds: [] })).status).toBe(200);
  const p = await w.ag.post(`/api/v1/ai-agents/${id}/publish`);
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  return id;
}
const runtimeCardIds = async (agentId: string) => ((await loadAgentRuntime(agentId))?.cards ?? []).map((c) => c.cardId).sort();

// ═════════════════════════════════════════════════════════════
describe("@tahap-4 kartu izin agent: listCards memuat jumlah agent diizinkan (allowedAgents {total, active})", () => {
  it("kartu tanpa izin = {0,0}; beberapa agent aktif = {n,n}; campuran aktif/nonaktif menghitung nonaktif terpisah; kartu lain tidak terpengaruh; hitungan baru mengikuti PUT", async () => {
    const w = await world();
    const c0 = await publishedCard(w, "CONTOH-NOL"), c1 = await publishedCard(w, "CONTOH-DUA"), c2 = await publishedCard(w, "CONTOH-CAMPUR");
    const a1 = await rawAgent("Agen Satu"), a2 = await rawAgent("Agen Dua"), n1 = await rawAgent("Agen Nonaktif", "nonaktif");
    expect((await putAgents(w.both, c1, [a1, a2])).status).toBe(200);
    expect((await putAgents(w.both, c2, [a1, n1])).status).toBe(200);
    const counts = async () => Object.fromEntries((await w.both.get("/api/v1/program-cards")).body.items.map((i: { id: string; allowedAgents: { total: number; active: number } }) => [i.id, i.allowedAgents]));
    expect(await counts()).toEqual({ [c0]: { total: 0, active: 0 }, [c1]: { total: 2, active: 2 }, [c2]: { total: 2, active: 1 } });
    // agent dinonaktifkan ⇒ hitungan aktif turun, total tetap (izin TIDAK dihapus diam-diam)
    await ownerQuery("update ai_agents set status = 'nonaktif' where id = $1", [a1]);
    expect(await counts()).toEqual({ [c0]: { total: 0, active: 0 }, [c1]: { total: 2, active: 1 }, [c2]: { total: 2, active: 0 } });
    expect(await allowedIds(c2)).toEqual([a1, n1].sort());
    // dicabut lewat API ⇒ hitungan ikut
    expect((await putAgents(w.both, c1, [])).status).toBe(200);
    expect((await counts())[c1]).toEqual({ total: 0, active: 0 });
  });

  it("listCards tetap memuat seluruh field lama (bentuk tidak berubah, hanya bertambah allowedAgents) dan dapat dipanggil pengelola saja maupun penerbit saja (gerbang 'view')", async () => {
    const w = await world();
    await publishedCard(w, "CONTOH-A");
    for (const who of [w.mgr, w.pub]) {
      const r = await who.get("/api/v1/program-cards");
      expect(r.status).toBe(200);
      expect(Object.keys(r.body.items[0]).sort()).toEqual(["allowedAgents", "batches", "codes", "draftVersionNo", "id", "isSample", "name", "placeholderCount", "priceRule", "programType", "publishedVersionNo", "code", "reviewDueOn", "reviewOverdue", "sourceVersion", "status", "updatedAt"].sort());
    }
    expect((await w.nobody.get("/api/v1/program-cards")).status).toBe(403);
    expect((await listCards(await ctxFor(["programcard.publish"])))[0]?.allowedAgents).toEqual({ total: 0, active: 0 });
  });
});

describe("@tahap-4 kartu izin agent: listAgentsForCards (daftar agent untuk kontrol di detail kartu)", () => {
  it("memuat SEMUA agent termasuk nonaktif, urut tanpa peduli huruf besar/kecil, hanya {id, name, status} (tanpa konfigurasi)", async () => {
    await enableFlag("ai_agents");
    const b = await rawAgent("bravo"), a = await rawAgent("Alfa"), n = await rawAgent("Charlie Nonaktif", "nonaktif");
    const r = await listAgentsForCards(await ctxFor(["programcard.publish"]));
    expect(r).toEqual([{ id: a, name: "Alfa", status: "aktif" }, { id: b, name: "bravo", status: "aktif" }, { id: n, name: "Charlie Nonaktif", status: "nonaktif" }]);
    expect(Object.keys(r[0]!).sort()).toEqual(["id", "name", "status"]);
  });

  it("dapat dipanggil pemegang izin kelola ATAU terbit; tanpa keduanya (atau hanya per channel / izin lain) → 403", async () => {
    await enableFlag("ai_agents");
    await rawAgent("Agen A");
    expect(await listAgentsForCards(await ctxFor(["programcard.manage"]))).toHaveLength(1);
    expect(await listAgentsForCards(await ctxFor(["programcard.publish"]))).toHaveLength(1);
    for (const perms of [[], ["channel.view"], ["agent.view", "agent.manage", "knowledge.manage", "knowledge.publish"]]) {
      await expect(listAgentsForCards(await ctxFor(perms)), perms.join(",")).rejects.toMatchObject({ status: 403 });
    }
    // izin hanya pada satu channel (izin kartu GLOBAL) ditolak
    const ch = await makeChannel("Admisi — contoh", "Admisi");
    const role = await makeRole("Terbatas", [{ permission: "programcard.manage", channelIds: [ch.id] }, { permission: "programcard.publish", channelIds: [ch.id] }]);
    const u = await makeUser({ roleIds: [role.id] });
    const scoped: Ctx = { user: { id: u.id, email: u.email, name: "Penguji", isSuperAdmin: false, mustChangePassword: false, totpEnabled: false, totpRequired: false, requires2fa: false }, sessionTokenHash: "x", csrfToken: "x", stage: "full", correlationId: randomUUID(), ip: null, userAgent: null, perms: await loadPermissionSet(getDb(), u.id, false) };
    await expect(listAgentsForCards(scoped)).rejects.toMatchObject({ status: 403 });
  });

  it("flag ai_agents mati → 404 FEATURE_DISABLED (diperiksa lebih dulu dari izin); tidak membocorkan daftar agent", async () => {
    await enableFlag("ai_agents");
    await rawAgent("Agen A");
    const ok = await ctxFor(["programcard.publish"]);
    const none = await ctxFor([]);
    await enableFlag("ai_agents", false);
    for (const ctx of [ok, none]) {
      const e = await listAgentsForCards(ctx).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(AppError);
      expect([(e as AppError).status, (e as AppError).code]).toEqual([404, "FEATURE_DISABLED"]);
    }
  });
});

describe("@tahap-4 kartu izin agent: TANPA izin otomatis dan tanpa mengubah data kartu yang ada", () => {
  it("kartu dibuat (manual dan impor), versi baru diimpor, diterbitkan, diubah drafnya, diarsipkan: program_card_agents tidak pernah ditulis walau ada agent aktif; tanpa audit access_changed", async () => {
    const w = await world();
    await rawAgent("Agen Aktif Satu"); await rawAgent("Agen Aktif Dua"); // bila ada pemberian izin otomatis, ia akan terlihat
    const mark = await auditMark();
    // manual
    const made = await w.both.post("/api/v1/program-cards", { code: "CONTOH-MANUAL", name: "Program Manual", programType: "TERJADWAL", priceRule: "LANGSUNG" });
    expect(made.status).toBe(201);
    const manualId = made.body.id as string;
    expect((await w.both.patch(`/api/v1/program-cards/${manualId}`, { sourceText: "Isi fiktif manual." })).status).toBe(200);
    expect((await w.both.post(`/api/v1/program-cards/${manualId}/publish`)).status).toBe(200);
    // impor: kartu baru → terbit → versi baru (draft) → terbit lagi
    expect((await importCard(w.both, "CONTOH-IMPOR")).body).toMatchObject({ action: "kartu_baru" });
    const imporId = await idOfCard("CONTOH-IMPOR");
    expect((await w.both.post(`/api/v1/program-cards/${imporId}/publish`)).status).toBe(200);
    expect((await importCard(w.both, "CONTOH-IMPOR", { versi: "1.1", extra: "- Fakta baru.\n" })).body).toMatchObject({ action: "versi_baru" });
    expect((await w.both.post(`/api/v1/program-cards/${imporId}/publish`)).status).toBe(200);
    // arsip
    expect((await w.both.post(`/api/v1/program-cards/${manualId}/archive`)).status).toBe(200);
    expect(await q("select * from program_card_agents")).toEqual([]);
    for (const id of [manualId, imporId]) expect((await w.both.get(`/api/v1/program-cards/${id}`)).body.allowedAgentIds, id).toEqual([]);
    expect(await auditSince(mark, "programcard.access_changed")).toHaveLength(0);
  });

  it("izin yang sudah ada TIDAK berubah oleh ubah draft, impor versi baru, terbit ulang, dan arsip: baris (termasuk pembuat dan waktu) identik; audit access_changed hanya dari PUT eksplisit", async () => {
    const w = await world();
    const id = await publishedCard(w, "CONTOH-A");
    const a = await rawAgent("Agen A"), b = await rawAgent("Agen B");
    const mark = await auditMark();
    expect((await putAgents(w.both, id, [a, b])).body).toMatchObject({ added: 2, removed: 0 });
    const before = await cardRows();
    expect(before).toHaveLength(2);
    expect((await w.both.patch(`/api/v1/program-cards/${id}`, { name: "Nama Baru", sourceText: "Isi baru fiktif." })).status).toBe(200); // draf baru dari versi terbit
    expect((await importCard(w.both, "CONTOH-A", { versi: "2.0", extra: "- Fakta v2.\n" })).body).toMatchObject({ action: "draft_diperbarui" });
    expect((await w.both.post(`/api/v1/program-cards/${id}/publish`)).status).toBe(200);
    expect(await cardRows()).toEqual(before);
    expect((await w.both.get(`/api/v1/program-cards/${id}`)).body.allowedAgentIds.sort()).toEqual([a, b].sort());
    expect((await w.both.post(`/api/v1/program-cards/${id}/archive`)).status).toBe(200);
    expect(await cardRows()).toEqual(before); // diarsipkan: izin tetap tercatat (tidak dihapus diam-diam)
    expect(await auditSince(mark, "programcard.access_changed")).toHaveLength(1);
  });
});

describe("@tahap-4 kartu izin agent: BUTIR 5 ujung-ke-ujung (menyimpan tidak diam-diam menghapus izin yang tidak tampil)", () => {
  /** Simulasi klien layar: (1) GET detail SEGAR, (2) hitung `agentIdsToSave`, (3) PUT. `shown` = agent yang ada di daftar layar. */
  async function clientSave(c: C, cardId: string, i: { loaded: string[]; checked: string[]; shown: string[] }) {
    const { agentIdsToSave } = await import("@/components/card-agent-access"); // dimuat per pemanggilan: tiap tes gagal sendiri-sendiri bila modul belum ada
    const current = (await c.get(`/api/v1/program-cards/${cardId}`)).body.allowedAgentIds as string[];
    const agentIds = agentIdsToSave({ ...i, current });
    return { agentIds, res: await putAgents(c, cardId, agentIds) };
  }

  it("agent nonaktif yang diizinkan dan TIDAK tampil di daftar tetap diizinkan setelah simpan diff; PUT 'hanya yang tampil' memang menghapusnya (kontras)", async () => {
    const w = await world();
    const id = await publishedCard(w, "CONTOH-A");
    const a = await rawAgent("Agen A"), b = await rawAgent("Agen B"), n = await rawAgent("Agen Nonaktif", "nonaktif");
    expect((await putAgents(w.pub, id, [a, n])).status).toBe(200);
    const mark = await auditMark();
    // KLIEN BENAR: daftar layar hanya memuat agent aktif [a, b] (n tidak tampil); pengguna mencentang b.
    const ok = await clientSave(w.pub, id, { loaded: [a, n], checked: [a, b], shown: [a, b] });
    expect(ok.res.status).toBe(200);
    expect(ok.res.body).toMatchObject({ added: 1, removed: 0 });
    expect(await allowedIds(id)).toEqual([a, b, n].sort());
    expect((await auditSince(mark, "programcard.access_changed"))[0]!.metadata).toMatchObject({ added: [b], removed: [] });
    // KONTRAS: PUT yang mengirim hanya yang tampil+dicentang MENGHAPUS n diam-diam (inilah yang dicegah oleh penyimpanan diff).
    const naif = await putAgents(w.pub, id, [a, b]);
    expect(naif.body).toMatchObject({ added: 0, removed: 1 });
    expect(await allowedIds(id)).toEqual([a, b].sort());
    expect((await auditSince(mark, "programcard.access_changed")).at(-1)!.metadata).toMatchObject({ removed: [n] });
  });

  it("mengosongkan semua centang di layar hanya mencabut agent yang TAMPIL; yang tersembunyi tetap; pencabutan agent yang tampil (termasuk nonaktif) bekerja bila dilepas sengaja", async () => {
    const w = await world();
    const id = await publishedCard(w, "CONTOH-A");
    const a = await rawAgent("Agen A"), hidden = await rawAgent("Agen Tersembunyi"), n = await rawAgent("Agen Nonaktif", "nonaktif");
    expect((await putAgents(w.pub, id, [a, hidden, n])).status).toBe(200);
    // layar memuat [a, n] (hidden tidak dimuat); semua centang dilepas ⇒ a dan n (tampil) dicabut, hidden tetap
    const r = await clientSave(w.pub, id, { loaded: [a, hidden, n], checked: [], shown: [a, n] });
    expect(r.agentIds).toEqual([hidden]);
    expect(r.res.body).toMatchObject({ added: 0, removed: 2 });
    expect(await allowedIds(id)).toEqual([hidden]);
  });

  it("izin yang ditambah ORANG LAIN sejak halaman dibuka tidak tertimpa; pencabutan orang lain tidak dihidupkan kembali; PUT tanpa perubahan → tanpa audit baru", async () => {
    const w = await world();
    const id = await publishedCard(w, "CONTOH-A");
    const a = await rawAgent("Agen A"), b = await rawAgent("Agen B"), x = await rawAgent("Agen X"), y = await rawAgent("Agen Y");
    expect((await putAgents(w.pub, id, [a, y])).status).toBe(200);
    // halaman dibuka saat izin = [a, y]; sesudahnya orang lain menambah x dan mencabut y
    expect((await putAgents(w.both, id, [a, x])).status).toBe(200);
    const mark = await auditMark();
    const r = await clientSave(w.pub, id, { loaded: [a, y], checked: [a, y, b], shown: [a, b, x, y] });
    expect(r.agentIds.sort()).toEqual([a, b, x].sort()); // x (orang lain) tetap; y (dicabut orang lain) tidak muncul lagi; b ditambah
    expect(await allowedIds(id)).toEqual([a, b, x].sort());
    // simpan lagi tanpa perubahan apa pun: idempoten, tanpa audit baru
    const again = await clientSave(w.pub, id, { loaded: [a, b, x], checked: [a, b, x], shown: [a, b, x, y] });
    expect(again.res.body).toMatchObject({ added: 0, removed: 0 });
    expect(await auditSince(mark, "programcard.access_changed")).toHaveLength(1);
  });

  it("batas API: lebih dari 50 agent → 400 (klien memeriksa lebih dulu dan tidak memanggil PUT); tepat 50 agent nyata diterima", async () => {
    const w = await world();
    const id = await publishedCard(w, "CONTOH-A");
    expect((await putAgents(w.pub, id, Array.from({ length: 51 }, () => randomUUID()))).status).toBe(400);
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) ids.push(await rawAgent(`Agen ${String(i).padStart(2, "0")}`));
    const r = await putAgents(w.pub, id, ids);
    expect([r.status, r.body.added]).toEqual([200, 50]);
  });
});

describe("@tahap-4 kartu izin agent: izin terbit vs tanpa izin (server tetap penjaga)", () => {
  it("pemegang programcard.manage saja: GET detail dan daftar 200 (allowedAgentIds terbaca), PUT agents 403 dan daftar izin tidak berubah, tanpa audit", async () => {
    const w = await world();
    const id = await publishedCard(w, "CONTOH-A");
    const a = await rawAgent("Agen A"), b = await rawAgent("Agen B");
    expect((await putAgents(w.pub, id, [a])).status).toBe(200);
    const mark = await auditMark();
    expect((await w.mgr.get(`/api/v1/program-cards/${id}`)).body.allowedAgentIds).toEqual([a]);
    expect((await w.mgr.get("/api/v1/program-cards")).status).toBe(200);
    const denied = await putAgents(w.mgr, id, [a, b]);
    expect([denied.status, denied.body.error.code]).toEqual([403, "FORBIDDEN"]);
    expect((await putAgents(w.mgr, id, [])).status).toBe(403);
    expect(await allowedIds(id)).toEqual([a]);
    expect(await auditSince(mark, "programcard.access_changed")).toHaveLength(0);
  });

  it("tanpa izin kartu sama sekali atau izin hanya per channel → PUT 403 (dan GET 403); agent.* bukan izin kartu", async () => {
    const w = await world();
    const id = await publishedCard(w, "CONTOH-A");
    const a = await rawAgent("Agen A");
    for (const who of [w.nobody, w.scoped, w.ag]) {
      expect((await putAgents(who, id, [a])).status).toBe(403);
      expect((await who.get(`/api/v1/program-cards/${id}`)).status).toBe(403);
    }
    expect(await allowedIds(id)).toEqual([]);
  });

  it("pemegang programcard.publish: 200, teraudit programcard.access_changed dengan added/removed/total (tanpa isi kartu), pelaku tercatat", async () => {
    const w = await world();
    const id = await publishedCard(w, "CONTOH-A");
    const a = await rawAgent("Agen A"), b = await rawAgent("Agen B");
    const mark = await auditMark();
    const r = await putAgents(w.pub, id, [a, b]);
    expect([r.status, r.body]).toEqual([200, expect.objectContaining({ id, added: 2, removed: 0 })]);
    const au = await auditSince(mark, "programcard.access_changed");
    expect(au).toHaveLength(1);
    expect(au[0]!.metadata).toMatchObject({ code: "CONTOH-A", total: 2 });
    expect([...au[0]!.metadata.added].sort()).toEqual([a, b].sort());
    expect(au[0]!.metadata.removed).toEqual([]);
    expect(au[0]!.actor_user_id).toBeTruthy();
    expect(JSON.stringify(au[0]!.metadata)).not.toContain("Fakta fiktif");
  });
});

describe("@tahap-4 kartu izin agent: simpan lalu hapus izin (teraudit), dan kartu diarsipkan", () => {
  it("set [A,B] → [A] → [] : tiap langkah mengubah tabel dan menulis satu audit (added/removed benar); set daftar yang sama → tanpa audit baru", async () => {
    const w = await world();
    const id = await publishedCard(w, "CONTOH-A");
    const a = await rawAgent("Agen A"), b = await rawAgent("Agen B");
    const mark = await auditMark();
    expect((await putAgents(w.pub, id, [a, b])).body).toMatchObject({ added: 2, removed: 0 });
    expect((await putAgents(w.pub, id, [b, a])).body).toMatchObject({ added: 0, removed: 0 }); // urutan berbeda = daftar sama
    expect((await putAgents(w.pub, id, [a])).body).toMatchObject({ added: 0, removed: 1 });
    expect(await allowedIds(id)).toEqual([a]);
    expect((await putAgents(w.pub, id, [])).body).toMatchObject({ added: 0, removed: 1 });
    expect(await allowedIds(id)).toEqual([]);
    expect((await putAgents(w.pub, id, [])).body).toMatchObject({ added: 0, removed: 0 }); // sudah kosong: idempoten
    const au = await auditSince(mark, "programcard.access_changed");
    expect(au.map((x) => [x.metadata.added.length, x.metadata.removed.length, x.metadata.total])).toEqual([[2, 0, 2], [0, 1, 1], [0, 1, 0]]);
    expect(au[1]!.metadata.removed).toEqual([b]);
    expect(au[2]!.metadata.removed).toEqual([a]);
  });

  it("kartu diarsipkan → 409 KARTU_DIARSIPKAN untuk tambah maupun cabut; daftar izin tidak berubah; tanpa audit", async () => {
    const w = await world();
    const id = await publishedCard(w, "CONTOH-A");
    const a = await rawAgent("Agen A"), b = await rawAgent("Agen B");
    expect((await putAgents(w.pub, id, [a])).status).toBe(200);
    expect((await w.pub.post(`/api/v1/program-cards/${id}/archive`)).status).toBe(200);
    const mark = await auditMark();
    for (const ids of [[a, b], [], [b]]) {
      const r = await putAgents(w.pub, id, ids);
      expect([r.status, r.body.error.code], JSON.stringify(ids)).toEqual([409, "KARTU_DIARSIPKAN"]);
    }
    expect(await allowedIds(id)).toEqual([a]);
    expect(await auditSince(mark, "programcard.access_changed")).toHaveLength(0);
    // detail kartu diarsipkan tetap terbaca (layar menampilkannya baca-saja)
    expect((await w.pub.get(`/api/v1/program-cards/${id}`)).body).toMatchObject({ card: { status: "diarsipkan" }, allowedAgentIds: [a] });
  });
});

describe("@tahap-4 kartu izin agent: dua pihak setuju dengan loadAgentRuntime (ujung-ke-ujung, tanpa AI/Meta)", () => {
  it("hanya kartu aktif + terbit yang DIPILIH versi terbit agent dan MENGIZINKAN agent masuk rt.cards; salah satu pihak saja atau kartu belum terbit → tidak masuk", async () => {
    const w = await world();
    const ok = await publishedCard(w, "CONTOH-OK");              // dipilih + diizinkan
    const tanpaIzin = await publishedCard(w, "CONTOH-TANPA-IZIN"); // dipilih, TIDAK diizinkan
    const tanpaPilih = await publishedCard(w, "CONTOH-TANPA-PILIH"); // diizinkan, TIDAK dipilih
    expect((await importCard(w.both, "CONTOH-DRAFT")).body).toMatchObject({ applied: true }); // masih draft (belum terbit)
    const draft = await idOfCard("CONTOH-DRAFT");
    const agent = await agentSelecting(w, "Agen Uji", [ok, tanpaIzin, draft]);
    // awal: TIDAK ada izin sisi kartu ⇒ tidak ada kartu yang masuk konteks (inilah keadaan kartu yang dibuat lewat layar sebelum kontrol ada)
    expect(await runtimeCardIds(agent)).toEqual([]);
    // sisi kartu mengizinkan lewat API yang sama dengan yang dipakai layar
    expect((await putAgents(w.pub, ok, [agent])).status).toBe(200);
    expect((await putAgents(w.pub, tanpaPilih, [agent])).status).toBe(200);
    expect((await putAgents(w.pub, draft, [agent])).status).toBe(200);
    expect(await runtimeCardIds(agent)).toEqual([ok]); // tanpaIzin (tidak diizinkan), tanpaPilih (tidak dipilih), draft (belum terbit/aktif) ⇒ tidak masuk
    // kartu kedua diizinkan ⇒ kini masuk
    expect((await putAgents(w.pub, tanpaIzin, [agent])).status).toBe(200);
    expect(await runtimeCardIds(agent)).toEqual([ok, tanpaIzin].sort());
    // cabut izin lewat API ⇒ keluar dari rt.cards (izin dipantau langsung di titik baca)
    expect((await putAgents(w.pub, ok, [])).status).toBe(200);
    expect(await runtimeCardIds(agent)).toEqual([tanpaIzin]);
    // diizinkan kembali ⇒ masuk lagi
    expect((await putAgents(w.pub, ok, [agent])).status).toBe(200);
    expect(await runtimeCardIds(agent)).toEqual([ok, tanpaIzin].sort());
  });

  it("agent lain yang tidak diizinkan tidak melihat kartu itu; kartu diarsipkan sesudah dipilih+diizinkan keluar dari rt.cards walau baris izin tetap tercatat; kartu diterbitkan belakangan masuk", async () => {
    const w = await world();
    const kartu = await publishedCard(w, "CONTOH-A");
    const agent1 = await agentSelecting(w, "Agen Satu", [kartu]);
    const agent2 = await agentSelecting(w, "Agen Dua", [kartu]);
    expect((await putAgents(w.pub, kartu, [agent1])).status).toBe(200); // hanya agent1 yang diizinkan
    expect(await runtimeCardIds(agent1)).toEqual([kartu]);
    expect(await runtimeCardIds(agent2)).toEqual([]); // agent2 MEMILIH tetapi tidak diizinkan
    // arsip ⇒ tidak dipakai, izin tetap tercatat
    expect((await w.pub.post(`/api/v1/program-cards/${kartu}/archive`)).status).toBe(200);
    expect(await runtimeCardIds(agent1)).toEqual([]);
    expect(await allowedIds(kartu)).toEqual([agent1]);
    // kartu yang dipilih + diizinkan saat masih draft, lalu diterbitkan ⇒ masuk setelah terbit (tanpa mengubah izin)
    expect((await importCard(w.both, "CONTOH-B")).body).toMatchObject({ applied: true });
    const b = await idOfCard("CONTOH-B");
    const agent3 = await agentSelecting(w, "Agen Tiga", [b]);
    expect((await putAgents(w.pub, b, [agent3])).status).toBe(200);
    expect(await runtimeCardIds(agent3)).toEqual([]);
    expect((await w.pub.post(`/api/v1/program-cards/${b}/publish`)).status).toBe(200);
    expect(await runtimeCardIds(agent3)).toEqual([b]);
  });
});
