/**
 * @tahap-6 PR A — izin dan flag template WhatsApp (ADR-0045; kontrak inti #1; prompt tahap-6 §1, §11, §15 "Pengguna tanpa izin → ditolak di server").
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal); hasil eksekusi dicatat di PR/laporan Tahap 6; BUKAN bukti Meta nyata. Data SINTETIS bertanda CONTOH.
 * Koneksi channel dunia uji TERVERIFIKASI (mode 'simulasi', ditanam di DB) karena sinkron dan kirim template menolak koneksi yang belum terverifikasi (diuji di berkas sinkron/kirim).
 *
 * Yang ditegaskan:
 *  (a) flag `template_whatsapp` MATI (default; D-31) → SETIAP operasi template menjawab 404 FEATURE_DISABLED SEBELUM pemeriksaan izin — bagi pemegang izin, pemegang semua izin, pengguna tanpa
 *      izin, dan Super Admin — tanpa efek (0 panggilan Meta, 0 baris, 0 pesan, 0 audit template.*); setelah menyala, operasi yang sama tidak lagi FEATURE_DISABLED (pola G5-06). Perilaku Tahap 3 identik;
 *  (b) kirim template: izin `template.send` per channel diperiksa di server; tanpa izin 403 (percakapan terlihat) / 404 (tak terlihat); percakapan yang DIALIHKAN ke tim pengguna hanya terbuka
 *      untuk percakapan itu; penolakan eksplisit per pengguna mengalahkan izin peran dan akses pengalihan;
 *  (c) sinkron butuh `template.sync` pada channel itu; `template.view` cukup untuk daftar; `template.send` saja tidak cukup;
 *  (d) respons API dan audit_log tidak membocorkan token Meta.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { PERMISSIONS } from "@/modules/roles-permissions/registry";
import type { ApiResult } from "../helpers/api";
import { removeClock } from "../helpers/clock";
import { MockGraph } from "../helpers/mock-graph";
import { resetDb } from "../helpers/db";
import { addUserGrant, loginFull, makeSuperAdminSession, makeUser, type Client } from "../helpers/fixtures";
import { CUSTOMER2, CUSTOMER3, PHONE_ADM, PHONE_HOT, convId, inbound, reply } from "../helpers/inbox";
import { WABA } from "../helpers/whatsapp";
import { C_SAPAAN, SENT, channelTpl, enableTemplates, grantedUser, leaked, listTpl, q, scopedUser, secretInAudit, seedTemplate, sendTpl, syncTpl, t6World, templatesFixture } from "../helpers/tahap6";

const mock = new MockGraph();
let prevBase: string | undefined;
beforeAll(async () => { await mock.start(); prevBase = process.env.META_GRAPH_BASE_URL; process.env.META_GRAPH_BASE_URL = mock.url; resetEnvCacheForTests(); });
afterAll(async () => { process.env.META_GRAPH_BASE_URL = prevBase; resetEnvCacheForTests(); await mock.stop(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); });
afterEach(() => { removeClock(); }); // makeSuperAdminSession memajukan jam (TOTP); kembalikan

/** [status, kode galat] — `null` bila tidak ada galat. */
const st = (r: ApiResult) => [r.status, (r.body?.error?.code as string | undefined) ?? null];
const outgoingCount = async () => Number((await q("select count(*)::int n from messages where direction = 'keluar'"))[0].n);
const templateAudit = async () => Number((await q("select count(*)::int n from audit_log where action like 'template.%'"))[0].n);

type Ids = { channel: string; conv: string };
/**
 * Tabel izin → operasi (pola G5-06 PERM_OPS): untuk SETIAP izin template satu operasi API yang diotorisasi izin itu dan berada di balik flag `template_whatsapp`
 * (`needTemplateFeature()` = `requireFeature("template_whatsapp")` dipanggil SEBELUM pemeriksaan izin dan pencarian data). Isi permintaan sah menurut skema route sehingga 404 bukan berasal dari validasi
 * (`readJson` dievaluasi sebelum layanan); id percakapan/template mengacu data nyata atau acak karena guard flag mendahului pencarian data.
 */
const PERM_OPS: [permission: string, op: string, call: (c: Client, x: Ids) => Promise<ApiResult>][] = [
  ["template.view", "GET /channels/:id/templates", (c, x) => channelTpl(c, x.channel)],
  ["template.sync", "POST /channels/:id/templates/sync", (c, x) => syncTpl(c, x.channel)],
  ["template.send", "GET /conversations/:id/templates", (c, x) => listTpl(c, x.conv)],
  ["template.send", "POST /conversations/:id/template", (c, x) => sendTpl(c, x.conv, { templateId: randomUUID(), body: ["x"] })],
];

describe("@tahap-6 izin/flag: flag template_whatsapp MATI → 404 FEATURE_DISABLED sebelum izin, tanpa efek", () => {
  it("untuk SETIAP izin template yang dipegang (view/sync/send) operasinya 404 FEATURE_DISABLED — juga bagi pemegang semua izin dan pengguna tanpa izin; 0 panggilan Meta/baris/pesan/audit; setelah flag menyala tidak lagi FEATURE_DISABLED", async () => {
    const w = await t6World({ templates: false });
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const ids: Ids = { channel: w.chA.id, conv };
    mock.templates.set(WABA, templatesFixture()); // data ada di Meta: bukti tidak ada yang mengambilnya
    const holders = new Map<string, Client>([
      ["template.view", (await scopedUser("Pemegang template.view", ["channel.view", "template.view"], [w.chA.id])).client],
      ["template.sync", (await scopedUser("Pemegang template.sync", ["channel.view", "template.sync"], [w.chA.id])).client],
      ["template.send", (await scopedUser("Pemegang template.send", ["channel.view", "chat.view", "template.send"], [w.chA.id])).client],
    ]);
    const full = await w.login(w.adminA); // memegang ketiga izin sekaligus
    const none = await loginFull(await makeUser({ name: "Tanpa izin" }));
    expect([...new Set(PERM_OPS.map(([p]) => p))].sort()).toEqual(["template.send", "template.sync", "template.view"]); // tidak ada izin template yang terlewat
    const audit0 = await templateAudit();

    for (const [permission, op, call] of PERM_OPS) {
      const c = holders.get(permission)!;
      expect((await c.get("/api/v1/auth/me")).body.permissions as string[], `${permission}: dipegang menurut server`).toContain(permission); // 404 bukan karena izin hilang
      expect(st(await call(c, ids)), `${permission} → ${op}`).toEqual([404, "FEATURE_DISABLED"]);
      expect(st(await call(full, ids)), `pemegang semua izin → ${op}`).toEqual([404, "FEATURE_DISABLED"]);
      expect(st(await call(none, ids)), `tanpa izin → ${op}`).toEqual([404, "FEATURE_DISABLED"]); // guard flag lebih dulu daripada izin
    }
    // tanpa efek samping apa pun
    expect(mock.calls).toHaveLength(0);
    expect((await q("select count(*)::int n from whatsapp_templates"))[0].n).toBe(0);
    expect(await outgoingCount()).toBe(0);
    expect((await q("select ai_status, ai_version from conversations"))[0]).toEqual({ ai_status: "aktif", ai_version: 0 });
    expect(await templateAudit()).toBe(audit0);

    // kontras: flag menyala → operasi yang SAMA tidak lagi FEATURE_DISABLED (hasilnya bergantung data/izin), sehingga 404 tadi berasal dari flag
    await enableTemplates();
    for (const [permission, op, call] of PERM_OPS) {
      const r = await call(holders.get(permission)!, ids);
      expect(r.body?.error?.code, `flag menyala: ${permission} → ${op}`).not.toBe("FEATURE_DISABLED");
    }
    expect(st(await channelTpl(holders.get("template.view")!, w.chA.id))).toEqual([200, null]);
    expect(st(await listTpl(holders.get("template.send")!, conv))).toEqual([200, null]);
    expect(st(await sendTpl(holders.get("template.send")!, conv, { templateId: randomUUID(), body: ["x"] }))).toEqual([409, "TEMPLATE_TIDAK_DITEMUKAN"]);
    for (const [, op, call] of PERM_OPS) {
      const r = await call(none, ids);
      expect([op, r.body?.error?.code === "FEATURE_DISABLED", r.status !== 200]).toEqual([op, false, true]); // sekarang izin yang menolak
    }
  });

  it("Super Admin pun mendapat 404 FEATURE_DISABLED selama flag mati; menyalakan flag lewat API mengubahnya; mematikan lagi mengembalikan 404", async () => {
    const w = await t6World({ templates: false });
    await inbound({ text: "halo" });
    const ids: Ids = { channel: w.chA.id, conv: await convId(w.chA.id) };
    mock.templates.set(WABA, templatesFixture());
    const sa = (await makeSuperAdminSession()).client;
    for (const [, op, call] of PERM_OPS) expect(st(await call(sa, ids)), `Super Admin, flag mati → ${op}`).toEqual([404, "FEATURE_DISABLED"]);
    expect(mock.calls).toHaveLength(0);
    expect((await sa.put("/api/v1/feature-flags", { key: "template_whatsapp", enabled: true })).status).toBe(200);
    for (const [, op, call] of PERM_OPS) expect((await call(sa, ids)).body?.error?.code, `Super Admin, flag menyala → ${op}`).not.toBe("FEATURE_DISABLED");
    expect(mock.templateListCalls()).toHaveLength(1); // sinkron oleh Super Admin berjalan
    expect((await sa.put("/api/v1/feature-flags", { key: "template_whatsapp", enabled: false })).status).toBe(200);
    for (const [, op, call] of PERM_OPS) expect(st(await call(sa, ids)), `Super Admin, flag dimatikan lagi → ${op}`).toEqual([404, "FEATURE_DISABLED"]);
    expect(mock.templateListCalls()).toHaveLength(1); // tidak ada sinkron baru
  });

  it("flag MATI: perilaku Tahap 3 identik — balasan teks biasa tetap terkirim; detail percakapan menandai templatesEnabled:false ('Belum tersedia' di UI); can.template mengikuti izin, bukan flag", async () => {
    const w = await t6World({ templates: false });
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const [a, a2] = [await w.login(w.adminA), await w.login(w.adminA2)];
    expect((await a.get(`/api/v1/conversations/${conv}`)).body).toMatchObject({ templatesEnabled: false, can: { reply: true, template: true } });
    expect((await a2.get(`/api/v1/conversations/${conv}`)).body).toMatchObject({ templatesEnabled: false, can: { reply: true, template: false } });
    const r = await reply(a, conv, { text: "balasan biasa" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: "diterima_api", aiStatus: "off" });
    expect(mock.sends()).toHaveLength(1);
    expect(mock.sends()[0]!.json).toMatchObject({ type: "text", text: { body: "balasan biasa" } });
    expect(mock.templateListCalls()).toHaveLength(0);
    await enableTemplates();
    expect((await a.get(`/api/v1/conversations/${conv}`)).body).toMatchObject({ templatesEnabled: true, can: { template: true } });
  });

  it("registri izin hanya bertambah: template.view/sync/send tersedia dan bercakupan channel; izin cadangan template_followup.manage TIDAK berubah (tetap 'Belum tersedia')", () => {
    for (const key of ["template.view", "template.sync", "template.send"]) expect(PERMISSIONS.find((p) => p.key === key), key).toMatchObject({ channelScoped: true, available: true });
    expect(PERMISSIONS.find((p) => p.key === "template_followup.manage")).toMatchObject({ channelScoped: true, available: false });
    expect(new Set(PERMISSIONS.map((p) => p.key)).size).toBe(PERMISSIONS.length); // tanpa duplikat
  });
});

describe("@tahap-6 izin kirim template: diperiksa di server per aksi dan per channel (kontrak #1; prompt §15)", () => {
  const S2 = [SENT("a"), SENT("b")];
  async function permWorld() {
    const w = await t6World();
    await inbound({ text: "halo dari admisi" });
    await inbound({ phone: PHONE_HOT, from: CUSTOMER2, text: "halo hotline" });
    await inbound({ phone: PHONE_HOT, from: CUSTOMER3, text: "hotline lain" });
    const convA = await convId(w.chA.id), convB = await convId(w.chB.id, CUSTOMER2), convB2 = await convId(w.chB.id, CUSTOMER3);
    const tpl = await seedTemplate({ name: "contoh_sapaan_peserta", components: C_SAPAAN }); // WABA dibagi Admisi dan Hotline pada dunia uji
    const [a, a2, b, v] = [await w.login(w.adminA), await w.login(w.adminA2), await w.login(w.adminB), await w.login(w.viewer)];
    return { w, convA, convB, convB2, tpl, a, a2, b, v };
  }
  const send = (c: Client, conv: string, tpl: string) => sendTpl(c, conv, { templateId: tpl, body: S2 });

  it("tanpa izin template.send → 403 (percakapan terlihat): daftar dan kirim ditolak, 0 panggilan Meta; can.template di detail mencerminkan izin; pengguna berizin tetap dapat", async () => {
    const { convA, tpl, a, a2, v } = await permWorld();
    for (const [who, c] of [["adminA2 (izin chat, tanpa izin template)", a2], ["viewer (hanya melihat)", v]] as const) {
      expect(st(await listTpl(c, convA)), who).toEqual([403, "FORBIDDEN"]);
      expect(st(await send(c, convA, tpl)), who).toEqual([403, "FORBIDDEN"]);
    }
    expect(mock.calls).toHaveLength(0);
    expect(await outgoingCount()).toBe(0);
    expect((await a2.get(`/api/v1/conversations/${convA}`)).body.can.template).toBe(false);
    expect((await a.get(`/api/v1/conversations/${convA}`)).body.can.template).toBe(true);
    expect(st(await listTpl(a, convA))).toEqual([200, null]);
    expect(st(await send(a, convA, tpl))).toEqual([200, null]);
    expect(mock.sends()).toHaveLength(1);
  });

  it("percakapan tidak terlihat → 404 (tidak membocorkan keberadaan): template.send tanpa chat.view, pengguna tanpa peran, dan id acak", async () => {
    const { w, convA, tpl } = await permWorld();
    const sendOnly = (await scopedUser("template.send tanpa chat.view", ["channel.view", "template.send"], [w.chA.id])).client;
    const none = await loginFull(await makeUser({ name: "Tanpa peran" }));
    for (const [who, c] of [["template.send tanpa chat.view", sendOnly], ["tanpa peran", none]] as const) {
      expect(st(await listTpl(c, convA)), who).toEqual([404, "NOT_FOUND"]);
      expect(st(await send(c, convA, tpl)), who).toEqual([404, "NOT_FOUND"]);
    }
    expect(st(await listTpl(await w.login(w.adminA), randomUUID()))).toEqual([404, "NOT_FOUND"]);
    expect(st(await send(await w.login(w.adminA), randomUUID(), tpl))).toEqual([404, "NOT_FOUND"]);
    expect(mock.calls).toHaveLength(0);
    expect(await outgoingCount()).toBe(0);
  });

  it("izin di channel A tidak berlaku untuk percakapan channel B (dan sebaliknya): 404; masing-masing berfungsi di channelnya dan mengirim lewat nomor channel itu", async () => {
    const { convA, convB, tpl, a, b } = await permWorld();
    expect(st(await listTpl(a, convB))).toEqual([404, "NOT_FOUND"]);
    expect(st(await send(a, convB, tpl))).toEqual([404, "NOT_FOUND"]);
    expect(st(await listTpl(b, convA))).toEqual([404, "NOT_FOUND"]);
    expect(st(await send(b, convA, tpl))).toEqual([404, "NOT_FOUND"]);
    expect(mock.calls).toHaveLength(0);
    expect(st(await send(a, convA, tpl))).toEqual([200, null]);
    expect(st(await send(b, convB, tpl))).toEqual([200, null]);
    expect(mock.sends().map((s) => s.path.split("/").at(-2))).toEqual([PHONE_ADM, PHONE_HOT]);
  });

  it("percakapan channel B yang DIALIHKAN ke tim adminA: adminA dapat melihat daftar dan mengirim template HANYA pada percakapan itu (lewat nomor channel B); percakapan B lain tetap 404; anggota tim tanpa izin template tetap 403; izin sinkron tidak ikut", async () => {
    const { w, convB, convB2, tpl, a, a2, b } = await permWorld();
    expect(st(await listTpl(a, convB))).toEqual([404, "NOT_FOUND"]); // sebelum dialihkan
    const t = await b.post(`/api/v1/conversations/${convB}/transfer`, { teamId: w.teamA, strayLead: true, note: "uji alih tim", expectedVersion: 0 });
    expect(t.status, JSON.stringify(t.body)).toBe(200);
    expect(st(await listTpl(a, convB))).toEqual([200, null]);
    const r = await send(a, convB, tpl);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.status).toBe("diterima_api");
    expect(mock.sends()).toHaveLength(1);
    expect(mock.sends()[0]!.path.endsWith(`/${PHONE_HOT}/messages`)).toBe(true); // lewat channel yang BENAR (Hotline), bukan channel tim tujuan
    // akses pengalihan hanya untuk percakapan itu
    expect(st(await listTpl(a, convB2))).toEqual([404, "NOT_FOUND"]);
    expect(st(await send(a, convB2, tpl))).toEqual([404, "NOT_FOUND"]);
    // anggota tim yang sama tetapi TANPA izin template.send: dapat melihat percakapan, tidak dapat mengirim template
    expect((await a2.get(`/api/v1/conversations/${convB}`)).status).toBe(200);
    expect(st(await listTpl(a2, convB))).toEqual([403, "FORBIDDEN"]);
    expect(st(await send(a2, convB, tpl))).toEqual([403, "FORBIDDEN"]);
    // izin sinkron/daftar channel B tidak ikut terbuka
    expect(st(await syncTpl(a, w.chB.id))).toEqual([404, "NOT_FOUND"]);
    expect(st(await channelTpl(a, w.chB.id))).toEqual([404, "NOT_FOUND"]);
    expect(mock.templateListCalls()).toHaveLength(0);
    expect(mock.sends()).toHaveLength(1);
  });

  it("penolakan eksplisit per pengguna MENGALAHKAN izin peran: deny template.send di channel A → 403 walau peran mengizinkan (melihat tetap boleh)", async () => {
    const { w, convA, tpl, a } = await permWorld();
    expect(st(await send(a, convA, tpl))).toEqual([200, null]); // sebelum deny: boleh
    await addUserGrant(w.adminA.id, { permission: "template.send", effect: "deny", channelIds: [w.chA.id] });
    expect(st(await listTpl(a, convA))).toEqual([403, "FORBIDDEN"]);
    expect(st(await send(a, convA, tpl))).toEqual([403, "FORBIDDEN"]);
    const detail = await a.get(`/api/v1/conversations/${convA}`);
    expect(detail.status).toBe(200);
    expect(detail.body.can).toMatchObject({ reply: true, template: false });
    expect(mock.sends()).toHaveLength(1); // hanya kiriman sebelum deny
  });

  it("penolakan per pengguna di channel B MENGALAHKAN akses pengalihan: percakapan B yang dialihkan ke tim adminA tetap terlihat tetapi daftar/kirim template 403", async () => {
    const { w, convB, tpl, a, b } = await permWorld();
    expect((await b.post(`/api/v1/conversations/${convB}/transfer`, { teamId: w.teamA, strayLead: true, note: "uji alih tim", expectedVersion: 0 })).status).toBe(200);
    expect(st(await listTpl(a, convB))).toEqual([200, null]); // akses pengalihan berlaku
    await addUserGrant(w.adminA.id, { permission: "template.send", effect: "deny", channelIds: [w.chB.id] });
    expect(st(await listTpl(a, convB))).toEqual([403, "FORBIDDEN"]);
    expect(st(await send(a, convB, tpl))).toEqual([403, "FORBIDDEN"]);
    expect((await a.get(`/api/v1/conversations/${convB}`)).status).toBe(200); // chat.view tidak ditolak
    expect(mock.calls).toHaveLength(0);
    expect(await outgoingCount()).toBe(0);
  });
});

describe("@tahap-6 izin sinkron dan daftar template per channel (kontrak #1)", () => {
  it("sinkron butuh template.sync pada channel itu; template.view cukup untuk daftar; template.send saja tidak cukup; tanpa channel.view → 403; di luar cakupan → 404; penolakan per pengguna menang", async () => {
    const w = await t6World();
    mock.templates.set(WABA, templatesFixture());
    const [A, B] = [w.chA.id, w.chB.id];
    const ro = await scopedUser("Pelihat template", ["channel.view", "template.view"], [A]);
    const sy = await scopedUser("Penyinkron", ["channel.view", "template.sync"], [A]);
    const snd = await scopedUser("Pengirim", ["channel.view", "chat.view", "template.send"], [A]);
    const noCh = await scopedUser("Sinkron tanpa lihat channel", ["template.sync", "template.view"], [A]);
    const two = await grantedUser("Lihat dua channel, sinkron A", [{ permission: "channel.view", channelIds: [A, B] }, { permission: "template.sync", channelIds: [A] }]);

    // template.view: daftar saja
    expect(st(await channelTpl(ro.client, A))).toEqual([200, null]);
    expect(st(await syncTpl(ro.client, A))).toEqual([403, "FORBIDDEN"]);
    expect(mock.calls).toHaveLength(0);
    // template.sync: sinkron, dan daftar
    expect(st(await syncTpl(sy.client, A))).toEqual([200, null]);
    expect(mock.templateListCalls()).toHaveLength(1);
    expect(st(await channelTpl(sy.client, A))).toEqual([200, null]);
    // template.send saja: tidak membuka daftar channel maupun sinkron
    expect(st(await channelTpl(snd.client, A))).toEqual([403, "FORBIDDEN"]);
    expect(st(await syncTpl(snd.client, A))).toEqual([403, "FORBIDDEN"]);
    // tanpa channel.view sama sekali
    expect(st(await channelTpl(noCh.client, A))).toEqual([403, "FORBIDDEN"]);
    expect(st(await syncTpl(noCh.client, A))).toEqual([403, "FORBIDDEN"]);
    // channel terlihat tetapi izin template hanya di A: B ditolak 403; A boleh
    expect(st(await syncTpl(two.client, B))).toEqual([403, "FORBIDDEN"]);
    expect(st(await channelTpl(two.client, B))).toEqual([403, "FORBIDDEN"]);
    expect(st(await syncTpl(two.client, A))).toEqual([200, null]);
    expect(mock.templateListCalls()).toHaveLength(2);
    // di luar cakupan channel.view → 404; id acak → 404
    expect(st(await syncTpl(sy.client, B))).toEqual([404, "NOT_FOUND"]);
    expect(st(await channelTpl(ro.client, B))).toEqual([404, "NOT_FOUND"]);
    expect(st(await syncTpl(await w.login(w.adminA), B))).toEqual([404, "NOT_FOUND"]); // izin template A tidak berlaku di B
    expect(st(await channelTpl(await w.login(w.adminB), A))).toEqual([404, "NOT_FOUND"]);
    expect(st(await syncTpl(sy.client, randomUUID()))).toEqual([404, "NOT_FOUND"]);
    expect(mock.templateListCalls()).toHaveLength(2);
    // penolakan eksplisit per pengguna mengalahkan peran
    await addUserGrant(sy.user.id, { permission: "template.sync", effect: "deny", channelIds: [A] });
    expect(st(await syncTpl(sy.client, A))).toEqual([403, "FORBIDDEN"]);
    expect(st(await channelTpl(sy.client, A))).toEqual([403, "FORBIDDEN"]);
    expect(mock.templateListCalls()).toHaveLength(2); // tidak ada sinkron baru
  });
});

describe("@tahap-6 jawaban API tidak membocorkan rahasia", () => {
  it("respons sinkron (sukses, ditolak Meta 401, galat 500), daftar channel, dan pemilih bebas dari token/app secret Meta; audit_log pun bersih", async () => {
    const w = await t6World();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const a = await w.login(w.adminA);
    const out: unknown[] = [];
    mock.templates.set(WABA, templatesFixture());
    out.push((await syncTpl(a, w.chA.id)).body); // sukses
    mock.templatesMode = "http401"; // Meta menolak token
    const r401 = await syncTpl(a, w.chA.id);
    expect(st(r401)).toEqual([409, "SINKRON_TEMPLATE_GAGAL"]);
    out.push(r401.body);
    mock.templatesMode = "http500";
    out.push((await syncTpl(a, w.chA.id)).body);
    mock.templatesMode = "ok";
    out.push((await channelTpl(a, w.chA.id)).body, (await listTpl(a, conv)).body, (await a.get(`/api/v1/conversations/${conv}`)).body);
    expect(leaked(out)).toEqual([]);
    expect(await secretInAudit()).toBe(0);
    // token dikirim hanya sebagai header Authorization ke mock (bukan di jalur/URL)
    expect(mock.templateListCalls().every((c) => c.auth === `Bearer ${mock.token}` && !c.path.includes(mock.token))).toBe(true);
  });
});
