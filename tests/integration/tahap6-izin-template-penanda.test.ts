/**
 * @tahap-6 PR C (S-6) — penanda "Fitur belum menyala" untuk izin TEMPLATE (`template.view`, `template.sync`, `template.send`; flag `template_whatsapp`). Pola G5-06 (tests/integration/tahap5-g5-06-izin-fitur-belum-menyala.test.ts).
 *
 * SIMULASI (database nyata; tanpa Meta, tanpa MockGraph karena tidak ada panggilan ke Meta). Data SINTETIS. Yang ditegaskan:
 *  (a) flag `template_whatsapp` MATI (bawaan) → `GET /api/v1/permissions` (= `permissionsForUi()` yang dibaca halaman /peran dan /pengguna/[id]) menandai tepat tiga izin template dengan
 *      `feature: "template_whatsapp"` dan `featureEnabled: false`; field lama utuh; `template_followup.manage` (cadangan, available:false) TANPA penanda; total berpenanda 18 (13 + 2 + 3);
 *  (b) siklus flag lewat API Super Admin: menyalakan `template_whatsapp` menghapus penanda template SAJA (penanda Tahap 5 dan follow-up tetap), mematikannya mengembalikan; menyalakan `follow_up`
 *      atau `labels_pipelines` TIDAK memengaruhi penanda template (independen); setiap keadaan sama dengan `permissionsForUi()`;
 *  (c) penegakan server TIDAK berubah: izin template tetap dapat DIBERIKAN ke peran dan DITOLAK per pengguna selagi flag mati; mesin izin menyatakan izin berlaku; API fiturnya menjawab 404
 *      FEATURE_DISABLED SEBELUM izin (juga bagi pemegang izin, pengguna yang izinnya ditolak, dan pengguna tanpa izin) tanpa efek; setelah flag menyala operasi yang sama tidak lagi FEATURE_DISABLED dan
 *      izin yang menolak kembali menjadi penjaga. Matriks penuh izin → operasi → 404 ada di tests/integration/tahap6-izin-template.test.ts (tidak digandakan di sini).
 * Penurunan murni (tanpa database): tests/unit/tahap6-izin-fitur-redaksi-units.test.ts. Tampilan di browser: tests/e2e/g5-peran-fitur.spec.ts.
 * Flag `template_whatsapp`, `follow_up`, dan `labels_pipelines` dikembalikan MATI di afterEach (resetDb juga mengosongkan tabel flag di awal tiap tes).
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { featureOff } from "@/components/grant-initial";
import { closeDb } from "@/db/client";
import { permissionsForUi } from "@/modules/roles-permissions/feature-state";
import { PERMISSIONS, PERMISSION_META } from "@/modules/roles-permissions/registry";
import type { ApiResult } from "../helpers/api";
import { installClock, removeClock } from "../helpers/clock";
import { resetDb } from "../helpers/db";
import { loginFull, makeRole, makeSuperAdminSession, makeUser, type Client } from "../helpers/fixtures";
import { enableFlag } from "../helpers/inbox";
import { channelTpl, listTpl, q, syncTpl, t6World } from "../helpers/tahap6";

beforeAll(installClock);
afterAll(async () => { removeClock(); await closeDb(); });
beforeEach(resetDb);
afterEach(async () => { for (const key of ["template_whatsapp", "follow_up", "labels_pipelines"]) await enableFlag(key, false); }); // keadaan akhir: semua MATI (default)

/** Tiga izin template (ADR-0045) dan dua izin follow-up (ADR-0047); izin Tahap 5 = semua izin berflag labels_pipelines di registri (13). */
const TPL = ["template.view", "template.sync", "template.send"];
const FU = ["followup.manage", "followup.control"];
const sorted = (a: string[]) => [...a].sort();
type PermItem = { key: string; label: string; channelScoped: boolean; available: boolean; superAdminOnlyGrant?: boolean; feature?: string; featureEnabled?: boolean };

async function fetchPerms(c: Client): Promise<PermItem[]> {
  const r = await c.get("/api/v1/permissions");
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.items as PermItem[];
}
/** Kunci izin yang saat ini ditandai "Fitur belum menyala" untuk satu flag (menurut data server yang dibaca UI peran). */
const markedKeys = (items: PermItem[], feature: string) => sorted(items.filter(featureOff).filter((i) => i.feature === feature).map((i) => i.key));
const st = (r: ApiResult) => [r.status, (r.body?.error?.code as string | undefined) ?? null];

describe("@tahap-6 S-6 (a) flag template_whatsapp MATI: data UI peran menandai tepat tiga izin template", () => {
  it("GET /api/v1/permissions: template.view/sync/send berpenanda (feature template_whatsapp + featureEnabled:false); template_followup.manage TANPA penanda; total 18 berpenanda; field lama utuh; sama dengan permissionsForUi()", async () => {
    const m = await loginFull(await makeUser({ roleIds: [(await makeRole("Pengelola Peran (uji S-6)", [{ permission: "role.manage", scopeAll: true }, { permission: "user.manage", scopeAll: true }])).id], name: "Pengelola Peran" }));
    const items = await fetchPerms(m);
    expect(items.map((i) => i.key)).toEqual(PERMISSIONS.map((p) => p.key)); // daftar dan urutan izin tidak berubah
    expect(markedKeys(items, "template_whatsapp")).toEqual(sorted(TPL));
    for (const k of TPL) expect(items.find((i) => i.key === k), k).toMatchObject({ feature: "template_whatsapp", featureEnabled: false, available: true, channelScoped: true });
    // izin cadangan: 'Belum tersedia' (fitur tidak ada) ≠ 'Fitur belum menyala' (fitur ada, flag mati) → tanpa penanda dan tanpa field flag
    const cadangan = items.find((i) => i.key === "template_followup.manage")!;
    expect(cadangan).toMatchObject({ available: false });
    expect(cadangan.feature).toBeUndefined();
    expect("featureEnabled" in cadangan).toBe(false);
    expect(featureOff(cadangan)).toBe(false);
    // total: 13 (labels_pipelines) + 2 (follow_up) + 3 (template_whatsapp)
    expect(items.filter(featureOff)).toHaveLength(18);
    expect(markedKeys(items, "follow_up")).toEqual(sorted(FU));
    expect(items.filter((i) => i.feature === "labels_pipelines" && featureOff(i))).toHaveLength(13);
    for (const i of items) {
      const meta = PERMISSION_META[i.key]!;
      expect(i, i.key).toMatchObject({ label: meta.label, channelScoped: meta.channelScoped, available: meta.available }); // field lama utuh
    }
    expect(JSON.parse(JSON.stringify(await permissionsForUi()))).toEqual(items);
  });
});

describe("@tahap-6 S-6 (b) siklus flag: penanda template hanya mengikuti template_whatsapp (independen dari follow_up dan labels_pipelines)", () => {
  it("menyalakan template_whatsapp lewat API menghapus penanda template SAJA; mematikan mengembalikan; follow_up/labels_pipelines tidak memengaruhi penanda template; tiap keadaan sama dengan permissionsForUi()", async () => {
    const sa = await makeSuperAdminSession();
    const c = sa.client;
    const setFlag = async (key: string, enabled: boolean) => expect((await c.put("/api/v1/feature-flags", { key, enabled })).status, `${key}=${enabled}`).toBe(200);
    const view = async () => {
      const items = await fetchPerms(c);
      expect(JSON.parse(JSON.stringify(await permissionsForUi()))).toEqual(items);
      const tpl = items.filter((i) => i.feature === "template_whatsapp");
      return {
        labels: markedKeys(items, "labels_pipelines").length,
        followUp: markedKeys(items, "follow_up").length,
        template: markedKeys(items, "template_whatsapp").length,
        templateStates: [...new Set(tpl.map((i) => i.featureEnabled))],
      };
    };
    expect(await view()).toEqual({ labels: 13, followUp: 2, template: 3, templateStates: [false] });

    await setFlag("template_whatsapp", true); // hanya penanda template yang hilang
    expect(await view()).toEqual({ labels: 13, followUp: 2, template: 0, templateStates: [true] });
    await setFlag("template_whatsapp", false);
    expect(await view()).toEqual({ labels: 13, followUp: 2, template: 3, templateStates: [false] });

    await setFlag("follow_up", true); // follow_up menyala: penanda follow-up hilang, penanda template TETAP
    expect(await view()).toEqual({ labels: 13, followUp: 0, template: 3, templateStates: [false] });
    await setFlag("labels_pipelines", true); // labels_pipelines menyala: penanda Tahap 5 hilang, penanda template TETAP
    expect(await view()).toEqual({ labels: 0, followUp: 0, template: 3, templateStates: [false] });

    await setFlag("template_whatsapp", true); // template menyala belakangan: kini tidak ada penanda sama sekali
    expect(await view()).toEqual({ labels: 0, followUp: 0, template: 0, templateStates: [true] });

    await setFlag("follow_up", false); // mematikan flag lain TIDAK mengembalikan penanda template
    await setFlag("labels_pipelines", false);
    expect(await view()).toEqual({ labels: 13, followUp: 2, template: 0, templateStates: [true] });
    await setFlag("template_whatsapp", false);
    expect(await view()).toEqual({ labels: 13, followUp: 2, template: 3, templateStates: [false] });
  });
});

describe("@tahap-6 S-6 (c) penegakan server tidak berubah oleh penanda: izin template tetap dapat diberikan/ditolak selagi flag mati; API 404 FEATURE_DISABLED sebelum izin", () => {
  it("izin template diberikan ke peran (flag mati) dan ditolak per pengguna; mesin izin berlaku; operasi API dijawab 404 FEATURE_DISABLED (juga untuk izin yang ditolak dan pengguna tanpa izin) tanpa efek; flag menyala → izin yang menolak kembali menjadi penjaga", async () => {
    const w = await t6World({ templates: false }); // channel + koneksi terverifikasi; flag template_whatsapp dan follow_up MATI
    const sa = await makeSuperAdminSession();
    const c = sa.client;
    const grantsChanged = async () => Number((await q("select count(*)::int n from audit_log where action = 'role.grants_changed'"))[0].n); // audit_log append-only: pakai selisih
    const audited0 = await grantsChanged();

    // pemberian izin ke peran TETAP diizinkan walau flag mati (penanda bukan perubahan siapa boleh diberi izin)
    const role = (await c.post("/api/v1/roles", { name: "Peran Template (uji S-6)" })).body;
    const put = await c.put(`/api/v1/roles/${role.id}/grants`, { grants: ["channel.view", ...TPL].map((permission) => ({ permission, scopeAll: true, channelIds: [] as string[] })) });
    expect([put.status, put.body]).toEqual([200, { ok: true }]);
    expect(await grantsChanged()).toBe(audited0 + 1);
    const listed = ((await c.get("/api/v1/roles")).body.items as { id: string; grants: { permission: string; scopeAll: boolean; channelIds: string[] }[] }[]).find((r) => r.id === role.id)!;
    expect(sorted(listed.grants.map((g) => g.permission))).toEqual(sorted(["channel.view", ...TPL]));
    for (const g of listed.grants) expect(g, g.permission).toEqual({ permission: g.permission, scopeAll: true, channelIds: [] }); // bentuk respons peran tidak berubah

    const holder = await makeUser({ roleIds: [role.id], name: "Pemegang Peran Template" });
    const hc = await loginFull(holder);
    // mesin izin tidak mengenal flag: ketiga izin berlaku bagi pemegang peran, dan penanda tetap tampil di data UI untuk pengguna ini
    const held = async () => (await hc.get("/api/v1/auth/me")).body.permissions as string[];
    expect(sorted((await held()).filter((k) => TPL.includes(k)))).toEqual(sorted(TPL));
    expect(markedKeys(await fetchPerms(hc), "template_whatsapp")).toEqual(sorted(TPL));
    // penolakan per pengguna tetap mengalahkan peran (semantik deny tidak berubah oleh flag)
    expect((await c.put(`/api/v1/users/${holder.id}/grants`, { grants: [{ permission: "template.send", effect: "deny", scopeAll: true, channelIds: [] }] })).status).toBe(200);
    expect(sorted((await held()).filter((k) => TPL.includes(k)))).toEqual(sorted(["template.view", "template.sync"]));

    // flag MATI → 404 FEATURE_DISABLED SEBELUM izin: pemegang izin, pemilik izin yang ditolak (template.send), dan pengguna tanpa izin; tanpa efek samping
    const none = await loginFull(await makeUser({ name: "Tanpa izin (uji S-6)" }));
    // audit_log append-only dan TIDAK direset antar berkas tes (S-R1): dibandingkan sebagai selisih, bukan 0 mutlak
    const tplAudit0 = Number((await q("select count(*)::int n from audit_log where action like 'template.%'"))[0].n);
    const ops: [string, (cl: Client) => Promise<ApiResult>][] = [
      ["template.view → GET /channels/:id/templates", (cl) => channelTpl(cl, w.chA.id)],
      ["template.sync → POST /channels/:id/templates/sync", (cl) => syncTpl(cl, w.chA.id)],
      ["template.send → GET /conversations/:id/templates", (cl) => listTpl(cl, randomUUID())], // id acak: guard flag dievaluasi sebelum data dicari
    ];
    for (const [name, op] of ops) {
      expect(st(await op(hc)), `pemegang izin: ${name}`).toEqual([404, "FEATURE_DISABLED"]);
      expect(st(await op(none)), `tanpa izin: ${name}`).toEqual([404, "FEATURE_DISABLED"]);
    }
    expect((await q("select count(*)::int n from whatsapp_templates"))[0].n).toBe(0);
    expect(Number((await q("select count(*)::int n from audit_log where action like 'template.%'"))[0].n), "flag mati ⇒ 0 audit template baru").toBe(tplAudit0);

    // kontras: flag menyala (lewat API Super Admin) → penanda hilang; GET daftar template channel tidak lagi FEATURE_DISABLED dan berhasil bagi pemegang template.view;
    // pengguna tanpa izin kini ditolak OLEH IZIN (bukan flag)
    expect((await c.put("/api/v1/feature-flags", { key: "template_whatsapp", enabled: true })).status).toBe(200);
    expect(markedKeys(await fetchPerms(hc), "template_whatsapp")).toEqual([]);
    expect(st(await channelTpl(hc, w.chA.id))).toEqual([200, null]);
    const denied = await channelTpl(none, w.chA.id);
    expect(denied.status).not.toBe(200);
    expect(denied.body?.error?.code).not.toBe("FEATURE_DISABLED");
    expect(sorted((await held()).filter((k) => TPL.includes(k)))).toEqual(sorted(["template.view", "template.sync"])); // izin pemegang tidak berubah oleh flag

    // dimatikan lagi → 404 FEATURE_DISABLED kembali, penanda kembali, izin tetap sama
    expect((await c.put("/api/v1/feature-flags", { key: "template_whatsapp", enabled: false })).status).toBe(200);
    expect(st(await channelTpl(hc, w.chA.id))).toEqual([404, "FEATURE_DISABLED"]);
    expect(markedKeys(await fetchPerms(hc), "template_whatsapp")).toEqual(sorted(TPL));
    expect(sorted((await held()).filter((k) => TPL.includes(k)))).toEqual(sorted(["template.view", "template.sync"]));
  });
});
