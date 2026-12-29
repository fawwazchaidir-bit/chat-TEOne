/**
 * Tahap 5 — G5-06 (gate-5.md): izin Tahap 5 bertanda `available: true` walau flag `labels_pipelines` mati, sehingga dapat diberikan ke peran sebelum fitur menyala.
 * Perintah pemilik: di UI peran, izin Tahap 5 ditandai "Fitur belum menyala" selama flag mati — penegakan server tidak berubah (API fiturnya tetap menjawab 404) dan TIDAK ada perubahan izin.
 *
 * SIMULASI (database nyata, tanpa Meta). Data SINTETIS. Yang ditegaskan:
 *  (a) flag mati → data yang dipakai UI peran (`GET /api/v1/permissions` = `permissionsForUi()` yang dibaca halaman /peran dan /pengguna/[id]) menandai SEMUA 13 izin Tahap 5, dan hanya itu;
 *  (b) flag menyala → tidak ada penanda; dimatikan lagi → penanda kembali (dihitung server setiap permintaan); flag tahap lain tidak memengaruhi;
 *  (c) izin tetap dapat diberikan/ditolak, mesin izin tidak berubah, dan untuk SETIAP satu dari 13 izin Tahap 5 ada satu operasi API (tabel `PERM_OPS`) yang dijawab 404 FEATURE_DISABLED selama flag mati
 *      bagi pengguna yang MEMEGANG izin itu (dibuktikan dari /auth/me, jadi 404 berasal dari flag, bukan izin yang hilang); setelah flag menyala operasi yang sama tidak lagi dijawab FEATURE_DISABLED;
 *  (d) statis: teks persis "Fitur belum menyala" ada di komponen UI dan dipakai dari data server; klien tidak membaca/menebak flag; mesin izin tidak membaca metadata fitur; redaksi UI tidak mengklaim
 *      "404" untuk semua permukaan.
 * BATAS KLAIM 404: yang menjawab 404 adalah ENDPOINT API fitur. Halaman /label, /pipeline, /pipeline/definisi, /laporan menampilkan keterangan "Fitur ini mati" (bukan 404; dibaca dari kode halaman,
 * tidak dirender di tes ini), dan di inbox (jalur label.view lewat inbox) chip label kosong dengan status 200 (ditegaskan di tests/integration/tahap5-labels.test.ts, "fitur mati ..."); filter label
 * saat flag mati juga kosong menurut kode (`labelFilterSql`), tetapi belum punya tes sendiri.
 * Penurunan murni (tanpa database): tests/unit/tahap5-g5-06-izin-fitur-units.test.ts. Tampilan di browser: tests/e2e/g5-peran-fitur.spec.ts (hanya halaman /peran); halaman /pengguna/[id]
 * hanya dijaga asersi statis di bagian (d) di bawah, belum dirender di browser.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { featureOff } from "@/components/grant-initial";
import { closeDb } from "@/db/client";
import { permissionsForUi } from "@/modules/roles-permissions/feature-state";
import { PERMISSIONS, PERMISSION_META } from "@/modules/roles-permissions/registry";
import type { ApiResult } from "../helpers/api";
import { installClock, removeClock } from "../helpers/clock";
import { resetDb } from "../helpers/db";
import { loginFull, makeRole, makeSuperAdminSession, makeUser, type Client } from "../helpers/fixtures";
import { enableFlag } from "../helpers/inbox";
import { count, t5World } from "../helpers/tahap5";

beforeAll(installClock);
afterAll(async () => { removeClock(); await closeDb(); });
beforeEach(resetDb);

/** 13 izin Tahap 5 (ADR-0012 §5; docs/tahap-5/daftar-hak-akses.md). */
const T5 = ["label.view", "label.apply", "label.manage", "labelrule.view", "labelrule.manage", "labelrule.simulate", "pipeline.view", "pipeline.create", "pipeline.update", "pipeline.archive", "pipeline.manage", "report.view", "data.export"];
/** Tahap 6 PR B2 (P108-6; ADR-0048): dua izin follow-up bertanda flag `follow_up` (terpisah dari flag Tahap 5). Penanda Tahap 5 dihitung dengan `t5Marked` supaya tidak bergantung pada flag follow_up. */
const FU = ["followup.manage", "followup.control"];
/** Tahap 6 PR C (S-6): tiga izin template bertanda flag `template_whatsapp` (terpisah dari flag Tahap 5 dan follow_up). Penanda Tahap 5 tetap dihitung dengan `t5Marked`. */
const TPL = ["template.view", "template.sync", "template.send"];
const sorted = (a: string[]) => [...a].sort();
type PermItem = { key: string; label: string; channelScoped: boolean; available: boolean; superAdminOnlyGrant?: boolean; feature?: string; featureEnabled?: boolean };

/** Izin Tahap 5 yang saat ini ditandai "Fitur belum menyala" (flag labels_pipelines mati); izin follow-up (flag lain) tidak dihitung. */
const t5Marked = <T extends { feature?: string; featureEnabled?: boolean }>(items: T[]): T[] => items.filter(featureOff).filter((i) => i.feature === "labels_pipelines");

/** Yang dibaca UI peran: `GET /api/v1/permissions` (sesi penuh). */
async function fetchPerms(c: Client): Promise<PermItem[]> {
  const r = await c.get("/api/v1/permissions");
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.items as PermItem[];
}
/** Pengguna biasa (bukan Super Admin) yang mengelola peran — orang yang membuka halaman "Peran & izin". */
const roleManager = async () => loginFull(await makeUser({ roleIds: [(await makeRole("Pengelola Peran (uji G5-06)", [{ permission: "role.manage", scopeAll: true }, { permission: "user.manage", scopeAll: true }])).id], name: "Pengelola Peran" }));

/**
 * Tabel izin → operasi (R3C-02): untuk SETIAP satu dari 13 izin Tahap 5, satu operasi API yang diotorisasi izin itu dan berada di balik flag `labels_pipelines` (modul labels/pipelines/reports memanggil
 * `needLabels()`/`needPipelines()` = `requireFeature` SEBELUM pemeriksaan izin dan pencarian data). Isi permintaan sah menurut skema route, sehingga 404 bukan berasal dari validasi; id acak dipakai
 * sengaja karena guard fitur dievaluasi sebelum data apa pun dicari. `data.export` memerlukan juga izin baca dataset (ringkasan ⇒ `report.view`), tetapi guard flag tetap lebih dulu.
 * Izin label.view juga punya jalur inbox (chip/filter label) yang TIDAK menjawab 404 melainkan kosong — itu bukan operasi yang dicakup tabel ini (lihat header berkas).
 */
const PERM_OPS: [permission: string, op: string, call: (c: Client) => Promise<ApiResult>][] = [
  ["label.view", "GET /conversations/:id/labels", (c) => c.get(`/api/v1/conversations/${randomUUID()}/labels`)],
  ["label.apply", "POST /conversations/:id/labels", (c) => c.post(`/api/v1/conversations/${randomUUID()}/labels`, { labelId: randomUUID() })],
  ["label.manage", "POST /labels", (c) => c.post("/api/v1/labels", { name: "Label Coba G5-06" })],
  ["labelrule.view", "GET /label-rules", (c) => c.get("/api/v1/label-rules")],
  ["labelrule.manage", "POST /label-rules", (c) => c.post("/api/v1/label-rules", { name: "Aturan Coba G5-06", labelId: randomUUID(), phrases: ["halo"] })],
  ["labelrule.simulate", "POST /label-simulations", (c) => c.post("/api/v1/label-simulations", { text: "halo kak" })],
  ["pipeline.view", "GET /pipeline-items", (c) => c.get("/api/v1/pipeline-items")],
  ["pipeline.create", "POST /pipeline-items", (c) => c.post("/api/v1/pipeline-items", { pipelineId: randomUUID(), title: "Data Coba G5-06" })],
  ["pipeline.update", "PATCH /pipeline-items/:id", (c) => c.patch(`/api/v1/pipeline-items/${randomUUID()}`, { expectedVersion: 1, title: "Judul Coba G5-06" })],
  ["pipeline.archive", "POST /pipeline-items/:id/archive", (c) => c.post(`/api/v1/pipeline-items/${randomUUID()}/archive`, { expectedVersion: 1, archived: true })],
  ["pipeline.manage", "POST /pipelines", (c) => c.post("/api/v1/pipelines", { name: "Pipeline Coba G5-06", statuses: [{ name: "Baru", category: "terbuka" }] })],
  ["report.view", "GET /reports", (c) => c.get("/api/v1/reports")],
  ["data.export", "GET /reports/export", (c) => c.get("/api/v1/reports/export?dataset=ringkasan")],
];
/** Endpoint baca tambahan (tanpa izin tunggal sendiri) yang juga dijaga flag; ikut diperiksa bersama tabel di atas. */
const OPS_EXTRA: [string, (c: Client) => Promise<ApiResult>][] = [
  ["GET label", (c) => c.get("/api/v1/labels")],
  ["GET definisi pipeline", (c) => c.get("/api/v1/pipelines")],
];
const OPS: [string, (c: Client) => Promise<ApiResult>][] = [...PERM_OPS.map(([permission, op, call]): [string, (c: Client) => Promise<ApiResult>] => [`${op} [${permission}]`, call]), ...OPS_EXTRA];
const statusAndCode = (r: ApiResult) => [r.status, r.body?.error?.code];

async function expectAllDisabled(c: Client, who: string) {
  for (const [name, op] of OPS) {
    const r = await op(c);
    expect(statusAndCode(r), `${who}: ${name}`).toEqual([404, "FEATURE_DISABLED"]);
  }
}

/**
 * Untuk setiap izin Tahap 5 yang DIPEGANG pengguna ini (menurut server: /auth/me): operasinya di `PERM_OPS` dijawab 404 FEATURE_DISABLED. Mengembalikan izin yang diperiksa supaya pemanggil dapat
 * menegaskan bahwa tidak ada izin yang terlewat (tabel tidak diam-diam melewati izin) dan bahwa 404 itu bukan akibat izin yang hilang.
 */
async function expectHeldPermissionsDisabled(c: Client, who: string): Promise<string[]> {
  const held = (await c.get("/api/v1/auth/me")).body.permissions as string[];
  const checked: string[] = [];
  for (const [permission, op, call] of PERM_OPS) {
    if (!held.includes(permission)) continue;
    const r = await call(c);
    expect(statusAndCode(r), `${who}: ${permission} → ${op}`).toEqual([404, "FEATURE_DISABLED"]);
    checked.push(permission);
  }
  return checked;
}

describe("@tahap-5 G5-06 (a) flag labels_pipelines MATI: data UI peran menandai semua izin Tahap 5, dan hanya itu, sebagai fitur belum menyala", () => {
  it("GET /api/v1/permissions: tepat 13 izin Tahap 5 berpenanda (feature + featureEnabled:false) ditambah dua izin follow-up (flag follow_up, P108-6) dan tiga izin template (flag template_whatsapp, S-6); izin lain tidak berubah bentuk; sama dengan permissionsForUi() yang dibaca halaman peran", async () => {
    const m = await roleManager();
    const items = await fetchPerms(m);
    expect(items.map((i) => i.key)).toEqual(PERMISSIONS.map((p) => p.key)); // daftar dan urutan izin tidak berubah
    expect(sorted(t5Marked(items).map((i) => i.key))).toEqual(sorted(T5));
    expect(t5Marked(items)).toHaveLength(13);
    expect(sorted(items.filter(featureOff).map((i) => i.key))).toEqual(sorted([...T5, ...FU, ...TPL])); // flag follow_up dan template_whatsapp mati (bawaan) ⇒ dua izin follow-up dan tiga izin template ikut ditandai
    expect(items.filter(featureOff)).toHaveLength(18);
    for (const i of items) {
      const meta = PERMISSION_META[i.key]!;
      expect(i, i.key).toMatchObject({ label: meta.label, channelScoped: meta.channelScoped, available: meta.available }); // field lama utuh
      if (T5.includes(i.key)) expect(i, i.key).toMatchObject({ feature: "labels_pipelines", featureEnabled: false });
      else if (FU.includes(i.key)) expect(i, i.key).toMatchObject({ feature: "follow_up", featureEnabled: false });
      else if (TPL.includes(i.key)) expect(i, i.key).toMatchObject({ feature: "template_whatsapp", featureEnabled: false });
      else { expect(i.feature, i.key).toBeUndefined(); expect("featureEnabled" in i, i.key).toBe(false); }
    }
    // izin yang BUKAN Tahap 5 tidak ikut ditandai: Tahap 1, Tahap 4 (flag lain), dan izin 'Belum tersedia' Tahap 6 (izin template/follow-up bertanda flag-nya sendiri, di atas)
    for (const k of ["user.manage", "role.manage", "chat.view", "agent.view", "programcard.manage", "template_followup.manage", "killswitch.manage"]) expect(featureOff(items.find((i) => i.key === k)!), k).toBe(false);
    expect(items.find((i) => i.key === "template_followup.manage")).toMatchObject({ available: false }); // 'Belum tersedia' (fitur belum dibuat) tetap bermakna lain daripada 'fitur belum menyala'
    expect(items.find((i) => i.key === "label.view")).toMatchObject({ available: true }); // Tahap 5 tetap available:true (tidak ada perubahan izin)
    expect(JSON.parse(JSON.stringify(await permissionsForUi()))).toEqual(items);
  });

  it("penanda hanya mengikuti flag labels_pipelines: menyalakan flag tahap lain (follow_up, template_whatsapp, ai_agents, inbox, history_sync) tidak menghapus penanda Tahap 5 (penanda izin follow-up hilang karena flag follow_up-nya sendiri)", async () => {
    const sa = await makeSuperAdminSession();
    const c = sa.client;
    const marked = async () => t5Marked(await fetchPerms(c)).length;
    const fuMarked = async () => (await fetchPerms(c)).filter(featureOff).filter((i) => i.feature === "follow_up").length;
    const tplMarked = async () => (await fetchPerms(c)).filter(featureOff).filter((i) => i.feature === "template_whatsapp").length;
    expect(await marked()).toBe(13);
    expect(await fuMarked()).toBe(2);
    expect(await tplMarked()).toBe(3);
    for (const key of ["follow_up", "template_whatsapp", "ai_agents", "inbox", "history_sync"]) expect((await c.put("/api/v1/feature-flags", { key, enabled: true })).status, key).toBe(200);
    expect(await marked()).toBe(13);
    expect(await fuMarked()).toBe(0); // P108-6: izin follow-up mengikuti flag follow_up, bukan labels_pipelines
    expect(await tplMarked()).toBe(0); // S-6: izin template mengikuti flag template_whatsapp (ikut dinyalakan di atas), bukan labels_pipelines
  });
});

describe("@tahap-5 G5-06 (b) flag labels_pipelines MENYALA: penanda hilang; dimatikan lagi: penanda kembali", () => {
  it("Super Admin menyalakan flag lewat API → 0 penanda (featureEnabled:true untuk 13 izin); mematikannya lagi → 13 penanda; setiap siklus sama dengan permissionsForUi()", async () => {
    const sa = await makeSuperAdminSession();
    const c = sa.client;
    const view = async () => {
      const items = await fetchPerms(c);
      expect(JSON.parse(JSON.stringify(await permissionsForUi()))).toEqual(items);
      const t5 = items.filter((i) => i.feature === "labels_pipelines"); // izin follow-up (flag lain) tidak ikut dihitung di sini
      return { marked: t5.filter(featureOff).length, states: [...new Set(t5.map((i) => i.featureEnabled))] };
    };
    expect(await view()).toEqual({ marked: 13, states: [false] });
    expect((await c.put("/api/v1/feature-flags", { key: "labels_pipelines", enabled: true })).status).toBe(200);
    expect(await view()).toEqual({ marked: 0, states: [true] });
    expect((await c.put("/api/v1/feature-flags", { key: "labels_pipelines", enabled: false })).status).toBe(200);
    expect(await view()).toEqual({ marked: 13, states: [false] });
    expect((await c.put("/api/v1/feature-flags", { key: "labels_pipelines", enabled: true })).status).toBe(200);
    expect(await view()).toEqual({ marked: 0, states: [true] });
  });
});

describe("@tahap-5 G5-06 (c) penegakan server tidak berubah (API fitur tetap menjawab 404 selama flag mati) dan TIDAK ada perubahan izin", () => {
  it("izin Tahap 5 tetap dapat DIBERIKAN ke peran dan DITOLAK per pengguna selagi flag mati; mesin izin menyatakan izin berlaku, tetapi operasi API untuk setiap izin yang dipegang (tabel PERM_OPS) dijawab 404 FEATURE_DISABLED; begitu flag menyala izin yang sama bekerja", async () => {
    const sa = await makeSuperAdminSession();
    const c = sa.client;
    const audited0 = await count("audit_log", "action = 'role.grants_changed'"); // audit_log append-only: tidak dikosongkan antar tes → pakai selisih
    const role = (await c.post("/api/v1/roles", { name: "Peran Tahap 5 (uji G5-06)" })).body;
    // pemberian izin ke peran TETAP diizinkan walau flag mati (tidak ada perubahan pada siapa boleh diberi izin)
    const put = await c.put(`/api/v1/roles/${role.id}/grants`, { grants: T5.map((permission) => ({ permission, scopeAll: true, channelIds: [] })) });
    expect([put.status, put.body]).toEqual([200, { ok: true }]);
    expect(await count("audit_log", "action = 'role.grants_changed'")).toBe(audited0 + 1);
    const listed = ((await c.get("/api/v1/roles")).body.items as { id: string; grants: { permission: string; scopeAll: boolean; channelIds: string[] }[] }[]).find((r) => r.id === role.id)!;
    expect(sorted(listed.grants.map((g) => g.permission))).toEqual(sorted(T5));
    for (const g of listed.grants) expect(g, g.permission).toEqual({ permission: g.permission, scopeAll: true, channelIds: [] }); // bentuk respons peran tidak berubah

    const u = await makeUser({ roleIds: [role.id], name: "Pemegang Peran Tahap 5" });
    const uc = await loginFull(u);
    // mesin izin tidak mengenal flag: ke-13 izin berlaku bagi pemegang peran
    expect(sorted((await uc.get("/api/v1/auth/me")).body.permissions)).toEqual(sorted(T5));
    // penolakan per pengguna tetap mengalahkan peran (semantik deny tidak berubah oleh flag)
    expect((await c.put(`/api/v1/users/${u.id}/grants`, { grants: [{ permission: "report.view", effect: "deny", scopeAll: true, channelIds: [] }] })).status).toBe(200);
    expect(sorted((await uc.get("/api/v1/auth/me")).body.permissions)).toEqual(sorted(T5.filter((k) => k !== "report.view")));
    // …namun API fiturnya menjawab 404 FEATURE_DISABLED selama flag mati, tanpa efek samping: setiap izin yang DIPEGANG pengguna ini (12 izin; report.view ditolak) lewat satu operasi di PERM_OPS,
    // lalu seluruh tabel (termasuk operasi izin yang ditolak: guard flag mendahului pemeriksaan izin) dan endpoint baca tambahan
    expect(sorted(await expectHeldPermissionsDisabled(uc, "pemegang peran (flag mati)"))).toEqual(sorted(T5.filter((k) => k !== "report.view")));
    await expectAllDisabled(uc, "pemegang peran (flag mati)");
    for (const table of ["labels", "label_rules", "pipelines", "pipeline_items"]) expect(await count(table), table).toBe(0);
    // penanda tetap ada di data UI untuk pengguna ini juga (izin diberikan, fitur belum menyala)
    expect(t5Marked(await fetchPerms(uc))).toHaveLength(13);

    // flag menyala → izin yang SAMA langsung bekerja (tidak ada yang berubah pada izin) dan penanda hilang
    expect((await c.put("/api/v1/feature-flags", { key: "labels_pipelines", enabled: true })).status).toBe(200);
    expect((await uc.get("/api/v1/labels")).status).toBe(200);
    expect((await uc.post("/api/v1/labels", { name: "Label Coba G5-06" })).status).toBe(201);
    expect((await uc.get("/api/v1/pipelines")).status).toBe(200);
    expect((await uc.get("/api/v1/reports")).status).toBe(403); // report.view ditolak per pengguna di atas: deny tetap mengalahkan peran setelah flag menyala
    expect(t5Marked(await fetchPerms(uc))).toEqual([]);
  });

  it("peran Tahap 5 yang sudah ada di dunia uji: SETIAP izin yang dipegang Manajer (13, semua channel) dan Admin Admisi (11, per channel) punya operasi API yang dijawab 404 FEATURE_DISABLED selama flag mati; setelah flag menyala operasi yang sama tidak lagi dijawab FEATURE_DISABLED; admin per channel tidak mendapat izin baru", async () => {
    const w = await t5World({ flag: false });
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    // izin pemegang peran tidak berubah oleh flag: manajer memegang ke-13 izin Tahap 5, admin per channel 11 (tanpa dua izin definisi global)
    expect(sorted(((await m.get("/api/v1/auth/me")).body.permissions as string[]).filter((k) => T5.includes(k)))).toEqual(sorted(T5));
    expect(sorted(((await a.get("/api/v1/auth/me")).body.permissions as string[]).filter((k) => T5.includes(k)))).toEqual(sorted(T5.filter((k) => k !== "label.manage" && k !== "pipeline.manage")));
    // tabel izin → operasi: tepat satu baris per izin Tahap 5 (tidak ada izin yang terlewat atau ganda), dan setiap izin yang dipegang diperiksa
    expect(sorted(PERM_OPS.map(([k]) => k))).toEqual(sorted(T5));
    expect(sorted(await expectHeldPermissionsDisabled(m, "manajer"))).toEqual(sorted(T5));
    expect(sorted(await expectHeldPermissionsDisabled(a, "admin Admisi"))).toEqual(sorted(T5.filter((k) => k !== "label.manage" && k !== "pipeline.manage")));
    await expectAllDisabled(m, "manajer");
    await expectAllDisabled(a, "admin Admisi");
    for (const table of ["labels", "label_rules", "pipelines", "pipeline_items"]) expect(await count(table), table).toBe(0);
    // pengguna tanpa izin Tahap 5 sama sekali: tidak pernah 200
    const v = await w.login(w.viewer);
    for (const [name, op] of OPS) expect((await op(v)).status, `pelihat: ${name}`).not.toBe(200);
    // kontras: flag menyala → operasi yang sama TIDAK lagi dijawab FEATURE_DISABLED (hasil lain — 200/201/403/404 NOT_FOUND/400 — bergantung data dan izin), jadi 404 tadi berasal dari flag
    await enableFlag("labels_pipelines");
    for (const [permission, op, call] of PERM_OPS) expect((await call(m)).body?.error?.code, `manajer, flag menyala: ${permission} → ${op}`).not.toBe("FEATURE_DISABLED");
  });
});

describe("@tahap-5 G5-06 (d) statis: penanda memakai data server; klien tidak menebak flag; mesin izin tidak membaca metadata fitur", () => {
  const root = path.resolve(import.meta.dirname, "../..");
  const read = (f: string) => readFileSync(path.join(root, f), "utf8");

  it("komponen editor izin memuat teks persis 'Fitur belum menyala' sebagai penanda TEKS dan memakainya hanya bila featureOff(data dari server); redaksi keterangannya menyebut tiap permukaan dengan tepat (API 404, halaman 'Fitur ini mati', inbox kosong)", () => {
    const f = read("src/components/admin-forms.tsx");
    expect(f).toMatch(/>Fitur belum menyala<\/span>/);
    expect(f).toContain("{featureOff(p) && <> <FeatureOffBadge feature={p.feature} /></>}");
    expect(f).toMatch(/feature\?: string; featureEnabled\?: boolean/); // bentuk data dari server
    // halaman peran (daftar baca-saja untuk pengguna tanpa role.manage) ikut menandai
    expect(read("src/app/(app)/peran/page.tsx")).toContain("<FeatureOffBadge");
    // predikat: hanya 'mati' bila server berkata featureEnabled === false
    expect(read("src/components/grant-initial.ts")).toContain("p.featureEnabled === false");

    // redaksi (R3C-04): tidak mengklaim 404 untuk semua permukaan — API fitur menjawab 404, halaman fitur menampilkan 'Fitur ini mati' (bukan 404), tampilan terkait di inbox kosong.
    // Redaksi lama ('server menolak operasi fiturnya (404)') tidak boleh kembali; redaksi baru menyebut tiap permukaan.
    // S-6 (PR C): kalimat Tahap 5 dipindahkan PERSIS ke kamus per fitur `src/components/feature-off-state.ts` (kunci labels_pipelines; template dan follow-up punya kalimat sendiri), dan admin-forms.tsx memakainya
    // lewat `featureOffState(...)`; asersi isi kalimat membaca kamus itu (kalimatnya tidak berubah).
    expect(f).not.toMatch(/server menolak operasi/);
    expect(f).toContain("featureOffState(feature)"); // penanda
    expect(f).toContain("featureOffState(f)"); // keterangan di editor izin (satu baris per fitur yang mati)
    const dict = read("src/components/feature-off-state.ts");
    expect(dict).toContain("API fiturnya menjawab 404");
    expect(dict).toContain('halaman fiturnya menampilkan "Fitur ini mati"');
    expect(dict).toContain("tampilan terkait di inbox kosong");
    // klaim tentang halaman benar menurut kode: flag mati ⇒ keterangan 'Fitur ini mati', bukan notFound()
    for (const page of ["label", "pipeline", "pipeline/definisi", "laporan"]) {
      const t = read(`src/app/(app)/${page}/page.tsx`);
      expect(t, page).toContain('isFeatureEnabled("labels_pipelines")');
      expect(t, page).toContain("Fitur ini <strong>mati</strong>");
      expect(t, page).not.toMatch(/notFound\(/);
    }
    // klaim tentang inbox benar menurut kode: chip label kosong dan filter label tanpa hasil saat flag mati (chip juga ditegaskan secara perilaku di tahap5-labels.test.ts)
    const svc = read("src/modules/labels/service.ts");
    expect(svc).toMatch(/labelChipsFor[\s\S]*?!\(await isFeatureEnabled\(LABELS_FLAG\)\)\) return out;/);
    expect(svc).toMatch(/labelFilterSql[\s\S]*?!\(await isFeatureEnabled\(LABELS_FLAG\)\)\) return sql`false`;/);
  });

  it("klien tidak mengimpor modul server dan tidak menyebut/membaca feature flag sendiri (nilai hanya dari server)", () => {
    for (const file of ["src/components/admin-forms.tsx", "src/components/grant-initial.ts"]) {
      const t = read(file);
      expect(t, file).not.toMatch(/@\/modules\//);
      expect(t, file).not.toMatch(/isFeatureEnabled|requireFeature|labels_pipelines/);
    }
  });

  it("halaman /peran, /pengguna/[id], dan API /permissions mengambil daftar izin dari permissionsForUi() (server), bukan registri mentah", () => {
    for (const f of ["src/app/(app)/peran/page.tsx", "src/app/(app)/pengguna/[id]/page.tsx"]) {
      const t = read(f);
      expect(t, f).toContain("await permissionsForUi()");
      expect(t, f).not.toContain("[...PERMISSIONS]");
      expect(t, f).not.toMatch(/@\/modules\/automation/);
    }
    const api = read("src/app/api/v1/permissions/route.ts");
    expect(api).toContain("await permissionsForUi()");
    expect(api).not.toMatch(/items: PERMISSIONS\b/);
  });

  it("mesin izin, pemberian izin, layanan peran, dan pemuat izin TIDAK membaca metadata fitur/flag (tidak ada perubahan penegakan); flag mati tetap 404 lewat requireFeature", () => {
    for (const f of ["engine.ts", "grants.ts", "service.ts", "loader.ts"]) {
      const t = read(`src/modules/roles-permissions/${f}`);
      expect(t, f).not.toMatch(/featureEnabled|feature-state|\.feature\b|isFeatureEnabled|requireFeature/);
    }
    expect(read("src/modules/feature-flags/index.ts")).toContain('throw new AppError(404, "FEATURE_DISABLED"');
  });
});
