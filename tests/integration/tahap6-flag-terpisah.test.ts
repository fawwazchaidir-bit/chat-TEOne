/**
 * @tahap-6 PR A — PEMISAHAN FLAG `template_whatsapp` dan `follow_up` (ADR-0045 §9; masukan peninjauan PR #105; D-50 butir 2; AGENTS §10.4).
 *
 * Latar belakang: satu flag `follow_up` semula dipakai untuk DUA fungsi (template manual sekarang + follow-up otomatis nanti). Template manual harus dapat diuji di staging lebih dulu, sedangkan
 * follow-up OTOMATIS baru boleh menyala setelah uji keselamatan nyata selesai (D-50 butir 2). Karena itu flag dipisah: `template_whatsapp` = sinkron daftar + kirim template MANUAL oleh admin;
 * `follow_up` = follow-up otomatis FU-1/FU-2 (belum ada kodenya pada PR A; flag kosong sampai PR B1). Keduanya default MATI.
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal); hasil eksekusi dicatat di PR/laporan Tahap 6; BUKAN bukti Meta nyata. Data SINTETIS bertanda CONTOH.
 *
 * Yang ditegaskan:
 *  (i)   registri: dua kunci berbeda, keduanya tahap 6, keduanya default MATI pada database bersih (isFeatureEnabled, baris override, dan GET /api/v1/feature-flags);
 *  (ii)  `follow_up` menyala SAJA ⇒ SETIAP operasi template (4 operasi API) tetap 404 FEATURE_DISABLED — bagi pemegang semua izin, tanpa izin, dan Super Admin — tanpa panggilan Meta, baris, pesan,
 *        maupun audit template.*; data percakapan untuk UI memuat `templatesEnabled:false`;
 *  (iii) `template_whatsapp` menyala SAJA ⇒ sinkron dan kirim template berjalan, `templatesEnabled:true`, dan `follow_up` tetap MATI (isFeatureEnabled, GET /feature-flags, tidak ada baris override);
 *  (iv)  mematikan `template_whatsapp` kembali ⇒ 404 lagi, juga ketika `follow_up` menyala; `follow_up` tidak ikut berubah; menyalakan lagi ⇒ berjalan lagi;
 *  (v)   statis (membaca src/): `follow_up` tidak dipakai oleh kode fitur template; tidak ada pemanggilan `requireFeature`/`isFeatureEnabled` untuk `follow_up` di luar modul follow-up kelak;
 *        seluruh fitur template berada di balik `template_whatsapp`.
 * Kill switch fitur `follow_up`/`template_send` (src/modules/kill-switch) adalah mekanisme otomatisasi yang BERBEDA dari flag ini dan tidak diubah (diuji di berkas lain).
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { FEATURE_FLAGS, isFeatureEnabled } from "@/modules/feature-flags";
import type { ApiResult } from "../helpers/api";
import { removeClock } from "../helpers/clock";
import { resetDb } from "../helpers/db";
import { loginFull, makeSuperAdminSession, makeUser, type Client } from "../helpers/fixtures";
import { convId, inbound, reply } from "../helpers/inbox";
import { MockGraph } from "../helpers/mock-graph";
import { WABA } from "../helpers/whatsapp";
import { FIXTURE, channelTpl, enableFollowUp, listTpl, q, sendTpl, syncTpl, t6World, templatesFixture } from "../helpers/tahap6";

const mock = new MockGraph();
let prevBase: string | undefined;
beforeAll(async () => { await mock.start(); prevBase = process.env.META_GRAPH_BASE_URL; process.env.META_GRAPH_BASE_URL = mock.url; resetEnvCacheForTests(); });
afterAll(async () => { process.env.META_GRAPH_BASE_URL = prevBase; resetEnvCacheForTests(); await mock.stop(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); });
afterEach(() => { removeClock(); }); // makeSuperAdminSession memajukan jam (TOTP); kembalikan

const root = path.resolve(import.meta.dirname, "../..");
/** [status, kode galat] — `null` bila tidak ada galat. */
const st = (r: ApiResult) => [r.status, (r.body?.error?.code as string | undefined) ?? null];
const outgoingCount = async () => Number((await q("select count(*)::int n from messages where direction = 'keluar'"))[0].n);
const templateAudit = async () => Number((await q("select count(*)::int n from audit_log where action like 'template.%'"))[0].n);
const templateRows = async () => Number((await q("select count(*)::int n from whatsapp_templates"))[0].n);
const overrideRows = async (key: string) => Number((await q("select count(*)::int n from feature_flag_overrides where key = $1", [key]))[0].n);
const overrideEnabled = async (key: string) => (await q("select enabled from feature_flag_overrides where key = $1", [key]))[0]?.enabled as boolean | undefined;
const flagItem = async (sa: Client, key: string) => ((await sa.get("/api/v1/feature-flags")).body.items as { key: string; enabled: boolean; stage: number }[]).find((f) => f.key === key);
const putFlag = (sa: Client, key: string, enabled: boolean) => sa.put("/api/v1/feature-flags", { key, enabled });

type Ids = { channel: string; conv: string };
/** Empat operasi API fitur template (satu untuk setiap jalur masuk; semuanya berada di balik `template_whatsapp`). Isi permintaan sah menurut skema route sehingga 404 berasal dari flag, bukan validasi. */
const OPS: [op: string, call: (c: Client, x: Ids) => Promise<ApiResult>][] = [
  ["GET /channels/:id/templates", (c, x) => channelTpl(c, x.channel)],
  ["POST /channels/:id/templates/sync", (c, x) => syncTpl(c, x.channel)],
  ["GET /conversations/:id/templates", (c, x) => listTpl(c, x.conv)],
  ["POST /conversations/:id/template", (c, x) => sendTpl(c, x.conv, { templateId: randomUUID(), body: ["x"] })],
];
const expectAllDisabled = async (label: string, c: Client, ids: Ids) => {
  for (const [op, call] of OPS) expect(st(await call(c, ids)), `${label} → ${op}`).toEqual([404, "FEATURE_DISABLED"]);
};

describe("@tahap-6 flag terpisah (i): registri — dua kunci berbeda, tahap 6, default MATI", () => {
  it("FEATURE_FLAGS memuat `template_whatsapp` dan `follow_up` sebagai dua kunci berbeda (tanpa kunci ganda), keduanya tahap 6, dengan label yang membedakan template manual dari follow-up otomatis", () => {
    const keys = FEATURE_FLAGS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length); // tanpa duplikat
    const tpl = FEATURE_FLAGS.find((f) => f.key === "template_whatsapp");
    const fu = FEATURE_FLAGS.find((f) => f.key === "follow_up");
    expect(tpl, "template_whatsapp terdaftar").toBeDefined();
    expect(fu, "follow_up masih terdaftar").toBeDefined();
    expect(tpl!.key).not.toBe(fu!.key);
    expect(tpl!.stage).toBe(6);
    expect(fu!.stage).toBe(6);
    expect(tpl!.label).not.toBe(fu!.label);
    expect(tpl!.label).toMatch(/manual/i);
    expect(tpl!.label).toMatch(/bukan otomatisasi/i);
    expect(fu!.label).toMatch(/otomatis/i);
    expect(fu!.label).not.toMatch(/template/i); // label follow_up tidak lagi menyebut template (dulu "Template & follow-up")
  });

  it("pada database bersih keduanya MATI: isFeatureEnabled false, tidak ada baris override, dan GET /api/v1/feature-flags (Super Admin) menunjukkan enabled=false dengan stage 6", async () => {
    expect(await isFeatureEnabled("template_whatsapp")).toBe(false);
    expect(await isFeatureEnabled("follow_up")).toBe(false);
    expect(await overrideRows("template_whatsapp")).toBe(0);
    expect(await overrideRows("follow_up")).toBe(0);
    const sa = (await makeSuperAdminSession()).client;
    expect(await flagItem(sa, "template_whatsapp")).toMatchObject({ enabled: false, stage: 6 });
    expect(await flagItem(sa, "follow_up")).toMatchObject({ enabled: false, stage: 6 });
    // menyalakan satu TIDAK menyalakan yang lain (independen), lewat API yang sama dengan UI Super Admin
    expect((await putFlag(sa, "template_whatsapp", true)).status).toBe(200);
    expect(await isFeatureEnabled("template_whatsapp")).toBe(true);
    expect(await isFeatureEnabled("follow_up")).toBe(false);
    expect((await putFlag(sa, "template_whatsapp", false)).status).toBe(200);
    expect((await putFlag(sa, "follow_up", true)).status).toBe(200);
    expect(await isFeatureEnabled("follow_up")).toBe(true);
    expect(await isFeatureEnabled("template_whatsapp")).toBe(false);
  });
});

describe("@tahap-6 flag terpisah (ii): follow_up menyala SAJA ⇒ operasi template tetap 404 FEATURE_DISABLED", () => {
  it("template_whatsapp mati dan follow_up menyala (lewat API Super Admin) ⇒ keempat operasi template 404 FEATURE_DISABLED untuk pemegang semua izin, tanpa izin, dan Super Admin; 0 panggilan Meta/baris/pesan/audit; templatesEnabled:false di data UI", async () => {
    const w = await t6World({ templates: false }); // inbox + whatsapp_connector menyala, izin template ada; HANYA template_whatsapp yang mati
    await inbound({ text: "halo" });
    const ids: Ids = { channel: w.chA.id, conv: await convId(w.chA.id) };
    mock.templates.set(WABA, templatesFixture()); // data ada di Meta: bukti tidak ada yang mengambilnya
    const sa = (await makeSuperAdminSession()).client;
    expect((await putFlag(sa, "follow_up", true)).status).toBe(200);
    expect(await flagItem(sa, "follow_up")).toMatchObject({ enabled: true });
    expect(await flagItem(sa, "template_whatsapp")).toMatchObject({ enabled: false });
    expect(await isFeatureEnabled("follow_up")).toBe(true);
    expect(await isFeatureEnabled("template_whatsapp")).toBe(false);
    expect(await isFeatureEnabled("inbox")).toBe(true); // flag lain yang dibutuhkan jalur kirim/sinkron menyala: 404 di bawah berasal dari template_whatsapp
    expect(await isFeatureEnabled("whatsapp_connector")).toBe(true);

    const a = await w.login(w.adminA); // memegang template.view/sync/send pada Admisi
    const none = await loginFull(await makeUser({ name: "Tanpa izin" }));
    expect((await a.get("/api/v1/auth/me")).body.permissions as string[]).toEqual(expect.arrayContaining(["template.view", "template.sync", "template.send"])); // 404 bukan karena izin hilang
    const audit0 = await templateAudit();

    await expectAllDisabled("pemegang semua izin", a, ids);
    await expectAllDisabled("tanpa izin (guard flag lebih dulu daripada izin)", none, ids);
    await expectAllDisabled("Super Admin", sa, ids);

    // tanpa efek samping apa pun
    expect(mock.calls).toHaveLength(0);
    expect(await templateRows()).toBe(0);
    expect(await outgoingCount()).toBe(0);
    expect((await q("select ai_status, ai_version from conversations"))[0]).toEqual({ ai_status: "aktif", ai_version: 0 });
    expect(await templateAudit()).toBe(audit0);

    // data percakapan untuk UI: templatesEnabled mengikuti template_whatsapp (BUKAN follow_up); izin tetap dihitung dari peran
    expect((await a.get(`/api/v1/conversations/${ids.conv}`)).body).toMatchObject({ templatesEnabled: false, can: { reply: true, template: true } });
    expect(mock.templateListCalls()).toHaveLength(0);
    // balasan teks biasa tidak terpengaruh oleh flag template maupun follow_up (perilaku Tahap 3 identik)
    const r = await reply(a, ids.conv, { text: "balasan biasa" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(mock.sends()).toHaveLength(1);
    expect(mock.sends()[0]!.json).toMatchObject({ type: "text", text: { body: "balasan biasa" } });
  });

  it("follow_up dinyalakan lewat baris override langsung (jalur yang sama dengan helper uji lain) juga tidak membuka template; pengguna berizin tetap mendapat 404 FEATURE_DISABLED", async () => {
    const w = await t6World({ templates: false });
    await inbound({ text: "halo" });
    const ids: Ids = { channel: w.chA.id, conv: await convId(w.chA.id) };
    await enableFollowUp();
    expect(await overrideEnabled("follow_up")).toBe(true);
    expect(await overrideRows("template_whatsapp")).toBe(0); // t6World({ templates:false }) tidak menyentuh template_whatsapp
    await expectAllDisabled("pemegang semua izin", await w.login(w.adminA), ids);
    expect(mock.calls).toHaveLength(0);
  });
});

describe("@tahap-6 flag terpisah (iii): template_whatsapp menyala SAJA ⇒ sinkron dan kirim berjalan; follow_up tetap MATI", () => {
  it("sinkron daftar dan kirim template manual berjalan dengan hanya template_whatsapp; isFeatureEnabled('follow_up') tetap false, GET /feature-flags menunjukkan follow_up enabled=false, dan tidak ada baris override follow_up", async () => {
    const w = await t6World(); // template_whatsapp menyala; follow_up TIDAK disentuh
    expect(await isFeatureEnabled("template_whatsapp")).toBe(true);
    expect(await isFeatureEnabled("follow_up")).toBe(false);
    expect(await overrideRows("follow_up")).toBe(0);
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    mock.templates.set(WABA, templatesFixture());
    const a = await w.login(w.adminA);
    const sa = (await makeSuperAdminSession()).client;

    // sinkron manual (admin berizin)
    const sync = await syncTpl(a, w.chA.id);
    expect(sync.status, JSON.stringify(sync.body)).toBe(200);
    expect(sync.body).toMatchObject({ channelId: w.chA.id, total: FIXTURE.total, sendable: FIXTURE.sendable });
    expect(mock.templateListCalls()).toHaveLength(1);
    expect(await templateRows()).toBe(FIXTURE.total);
    expect(st(await channelTpl(a, w.chA.id))).toEqual([200, null]);

    // kirim template manual dari inbox
    const picker = await listTpl(a, conv);
    expect(picker.status, JSON.stringify(picker.body)).toBe(200);
    const tpl = (picker.body.items as { id: string; name: string }[]).find((i) => i.name === "contoh_sapaan_peserta");
    expect(tpl, "template contoh_sapaan_peserta ada di pemilih").toBeDefined();
    const sent = await sendTpl(a, conv, { templateId: tpl!.id, body: ["Peserta Contoh", "Kelas Contoh"] });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(sent.body).toMatchObject({ status: "diterima_api", templateName: "contoh_sapaan_peserta" });
    expect(mock.sends()).toHaveLength(1);
    expect(mock.sends()[0]!.json).toMatchObject({ type: "template" });
    expect(await outgoingCount()).toBe(1);
    expect((await a.get(`/api/v1/conversations/${conv}`)).body).toMatchObject({ templatesEnabled: true, can: { template: true } });

    // follow_up tetap MATI sesudah seluruh jalur template: tidak ada yang menyalakannya diam-diam
    expect(await isFeatureEnabled("follow_up")).toBe(false);
    expect(await flagItem(sa, "follow_up")).toMatchObject({ enabled: false, stage: 6 });
    expect(await flagItem(sa, "template_whatsapp")).toMatchObject({ enabled: true, stage: 6 });
    expect(await overrideRows("follow_up")).toBe(0);
    expect(await overrideEnabled("follow_up")).toBeUndefined();
    expect((await q("select count(*)::int n from feature_flag_overrides where enabled = true and key = 'follow_up'"))[0].n).toBe(0);
  });
});

describe("@tahap-6 flag terpisah (iv): mematikan template_whatsapp kembali ⇒ 404 lagi (independen dari follow_up)", () => {
  it("template_whatsapp dimatikan lewat API ⇒ keempat operasi 404 FEATURE_DISABLED (juga untuk Super Admin) tanpa panggilan Meta baru; dinyalakan lagi ⇒ operasi berjalan lagi", async () => {
    const w = await t6World();
    await inbound({ text: "halo" });
    const ids: Ids = { channel: w.chA.id, conv: await convId(w.chA.id) };
    mock.templates.set(WABA, templatesFixture());
    const a = await w.login(w.adminA);
    const sa = (await makeSuperAdminSession()).client;
    expect(st(await syncTpl(a, ids.channel))).toEqual([200, null]); // menyala: berjalan
    expect(mock.templateListCalls()).toHaveLength(1);

    expect((await putFlag(sa, "template_whatsapp", false)).status).toBe(200);
    expect(await isFeatureEnabled("template_whatsapp")).toBe(false);
    await expectAllDisabled("pemegang semua izin, template_whatsapp dimatikan", a, ids);
    await expectAllDisabled("Super Admin, template_whatsapp dimatikan", sa, ids);
    expect(mock.templateListCalls()).toHaveLength(1); // tidak ada sinkron baru
    expect((await a.get(`/api/v1/conversations/${ids.conv}`)).body).toMatchObject({ templatesEnabled: false });
    expect(await isFeatureEnabled("follow_up")).toBe(false); // mematikan template tidak menyentuh follow_up

    expect((await putFlag(sa, "template_whatsapp", true)).status).toBe(200);
    expect(st(await syncTpl(a, ids.channel))).toEqual([200, null]); // dinyalakan lagi: berjalan lagi
    expect(mock.templateListCalls()).toHaveLength(2);
    expect((await a.get(`/api/v1/conversations/${ids.conv}`)).body).toMatchObject({ templatesEnabled: true });
  });

  it("keduanya menyala lalu HANYA template_whatsapp dimatikan ⇒ operasi 404 walau follow_up masih menyala; follow_up tidak ikut berubah", async () => {
    const w = await t6World();
    await enableFollowUp(); // follow_up menyala juga
    await inbound({ text: "halo" });
    const ids: Ids = { channel: w.chA.id, conv: await convId(w.chA.id) };
    mock.templates.set(WABA, templatesFixture());
    const a = await w.login(w.adminA);
    const sa = (await makeSuperAdminSession()).client;
    expect(await isFeatureEnabled("follow_up")).toBe(true);
    expect(st(await syncTpl(a, ids.channel))).toEqual([200, null]); // keduanya menyala: template berjalan
    expect(mock.templateListCalls()).toHaveLength(1);

    expect((await putFlag(sa, "template_whatsapp", false)).status).toBe(200);
    await expectAllDisabled("template_whatsapp mati, follow_up menyala", a, ids);
    await expectAllDisabled("Super Admin, template_whatsapp mati, follow_up menyala", sa, ids);
    expect(mock.templateListCalls()).toHaveLength(1);
    expect(await isFeatureEnabled("follow_up")).toBe(true); // tidak ikut mati
    expect(await flagItem(sa, "follow_up")).toMatchObject({ enabled: true });
  });
});

describe("@tahap-6 flag terpisah (v): bukti statis pada kode — follow_up tidak dipakai fitur template", () => {
  /** Kode tanpa komentar: baris komentar penuh, blok JSDoc (baris berawalan `*`), komentar sebaris dan komentar `//` di ujung baris. Hanya mengurangi false positive; tidak pernah menyembunyikan blok kode berikutnya. */
  const stripLine = (l: string) => {
    const t = l.trim();
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return "";
    return l.replace(/\/\*.*?\*\//g, "").replace(/\s\/\/ .*$/, "");
  };
  const code = (rel: string) => readFileSync(path.join(root, rel), "utf8").split("\n").map(stripLine).join("\n");
  const srcFiles: string[] = [];
  const walk = (d: string) => { for (const e of readdirSync(path.join(root, d), { withFileTypes: true })) { const rel = `${d}/${e.name}`; if (e.isDirectory()) walk(rel); else if (/\.tsx?$/.test(e.name)) srcFiles.push(rel); } };
  walk("src");
  const LIT = /["'`]follow_up["'`]/;

  /**
   * Berkas KHUSUS fitur template (hanya berisi kode template): di sini literal "follow_up" dilarang. Berkas bersama (inbox/actions.ts, inbox/list.ts, inbox-app.tsx, channel/page.tsx) TIDAK
   * dilarang memuat "follow_up": PR B1/B2/C wajib menambah panel/status follow-up di sana secara sah, sehingga larangan literal di berkas bersama akan memaksa pelonggaran tes di PR berikutnya.
   * Untuk berkas bersama yang ditegakkan adalah asersi POSITIF pada baris penjaga template (tes berikutnya).
   */
  const TEMPLATE_FILES = [
    "src/modules/templates/service.ts", "src/modules/templates/index.ts", "src/app/api/v1/conversations/[id]/templates/route.ts",
    "src/app/api/v1/conversations/[id]/template/route.ts", "src/app/api/v1/channels/[id]/templates/route.ts", "src/app/api/v1/channels/[id]/templates/sync/route.ts",
    "src/components/template-sender.tsx", "src/components/template-sync-panel.tsx",
  ];

  it("berkas fitur template ada dan TIDAK memuat literal \"follow_up\" maupun `needFollowUp` (kode saja; komentar yang menjelaskan pemisahan flag diperbolehkan)", () => {
    for (const f of TEMPLATE_FILES) {
      expect(existsSync(path.join(root, f)), f).toBe(true);
      expect(code(f), f).not.toMatch(LIT);
      expect(code(f), f).not.toMatch(/needFollowUp/);
    }
  });

  it("penjaga fitur template = `needTemplateFeature` → requireFeature(\"template_whatsapp\"); dipakai pada sinkron, daftar channel, daftar pemilih, dan kirim", () => {
    const svc = code("src/modules/templates/service.ts");
    expect(svc).toMatch(/export const needTemplateFeature = \(\) => requireFeature\("template_whatsapp"\);/);
    expect((svc.match(/await needTemplateFeature\(\);/g) ?? []).length).toBe(3); // syncTemplates, listChannelTemplates, listSendableTemplates
    expect(code("src/modules/inbox/actions.ts")).toMatch(/await needTemplateFeature\(\);/); // sendTemplateToConversation
    expect(code("src/modules/inbox/list.ts")).toMatch(/templatesEnabled: await isFeatureEnabled\("template_whatsapp"\)/);
    expect(code("src/app/(app)/channel/page.tsx")).toMatch(/isFeatureEnabled\("template_whatsapp"\)/);
  });

  it("tidak ada pemanggilan requireFeature/isFeatureEnabled untuk \"follow_up\" di berkas khusus template, dan di luar modul follow-up hanya tiga berkas tampilan PR B2 (inbox/list.ts, halaman /follow-up, menu) yang memanggilnya; pemanggil sah = modul/UI follow-up, bukan kode template", () => {
    const calls = srcFiles.filter((f) => /(?:requireFeature|isFeatureEnabled)\(\s*["'`]follow_up["'`]/.test(code(f)));
    expect(calls.filter((f) => TEMPLATE_FILES.includes(f)), "pemanggil follow_up di berkas template").toEqual([]);
    // Keadaan PR A: belum ada pemanggil sama sekali. DIUBAH di PR B2 (ADR-0048), sesuai petunjuk di atas: daftar yang sah = modul follow-up (di luar daftar ini) ditambah TIGA berkas tampilan — filter/detail/navigasi inbox
    // (`inbox/list.ts`), halaman `/follow-up`, dan menu aplikasi (`(app)/layout.tsx`). Larangan pada berkas template di atas TIDAK dilonggarkan; pemanggil di luar daftar ini tetap gagal.
    const LEGAL_VIEW_CALLERS = ["src/app/(app)/follow-up/page.tsx", "src/app/(app)/layout.tsx", "src/modules/inbox/list.ts"];
    expect(calls.filter((f) => !f.startsWith("src/modules/follow-up/") && !LEGAL_VIEW_CALLERS.includes(f)), "pemanggil follow_up di luar modul follow-up dan tiga berkas tampilan (PR B2)").toEqual([]);
  });

  it("registri: flag `follow_up` dan `template_whatsapp` terdaftar sebagai dua kunci; kill switch fitur otomatisasi `follow_up`/`template_send` tetap ada; berkas khusus template tidak memuat literal follow_up (sudah dijaga tes di atas)", () => {
    // DIUBAH di PR B1 (ADR-0046 §10): sebelumnya tes ini mengunci DAFTAR TEPAT tiga berkas ber-literal "follow_up" (keadaan PR A, ketika follow_up belum dipakai kode apa pun). Sejak PR B1 literal itu sah muncul di
    // skema/migrasi (nilai sumber pesan `follow_up`), modul follow-up, hook, alasan tinjau, dan pipeline AI; larangan yang TETAP berlaku (dan lebih tepat) adalah: tidak ada di berkas KHUSUS template (TEMPLATE_FILES).
    expect(code("src/modules/feature-flags/index.ts")).toMatch(/key: "template_whatsapp"/);
    expect(code("src/modules/feature-flags/index.ts")).toMatch(/key: "follow_up"/);
    expect(code("src/modules/kill-switch/index.ts")).toMatch(/key: "follow_up"/);
    expect(code("src/modules/kill-switch/index.ts")).toMatch(/key: "template_send"/);
    for (const f of TEMPLATE_FILES) expect(code(f), f).not.toMatch(LIT);
  });
});
