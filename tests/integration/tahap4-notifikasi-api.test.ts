/**
 * @tahap-4 D-42 (ADR-0025): pengelolaan notifikasi eskalasi — penerima per tim (`team.manage`, nomor tersamar, teraudit tanpa nomor lengkap) dan pengaturan organisasi
 * (Super Admin; alasan wajib minimal lead_b2b + keluhan; nama template/bahasa tervalidasi). Hasil = TERBUKTI SIMULASI (DB nyata, tanpa Meta).
 */
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { removeClock } from "../helpers/clock";
import { ownerQuery, resetDb } from "../helpers/db";
import { loginFull, makeChannel, makeRole, makeSuperAdminSession, makeUser } from "../helpers/fixtures";
import { makeTeam } from "../helpers/inbox";
// Nomor KARANGAN (bukan nomor nyata); satu baris per nilai agar pengecualian guard G3 tetap per baris dan hanya di tests/.
const A = "6281290000001"; // guard-operational:allow-g3 — nomor karangan
const A_FMT = "+62 812-9000-0001"; // guard-operational:allow-g3 — nomor karangan
const B = "6281290000002"; // guard-operational:allow-g3 — nomor karangan
const C = "6281290000011"; // guard-operational:allow-g3 — nomor karangan
const LOCAL0 = "081290000001"; // guard-operational:allow-g3 — nomor karangan
const TOO_LONG2 = "6281290000001234567"; // guard-operational:allow-g3 — nomor karangan


afterAll(closeDb);
beforeEach(async () => { await resetDb(); });
afterEach(() => { removeClock(); resetEnvCacheForTests(); });
const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;

async function managers() {
  const role = await makeRole("Pengelola tim (uji)", [{ permission: "team.manage", scopeAll: true }]);
  const mgr = await loginFull(await makeUser({ name: "Pengelola", roleIds: [role.id] }));
  const plain = await loginFull(await makeUser({ name: "Biasa" }));
  return { mgr, plain };
}

describe("@tahap-4 D-42 penerima notifikasi per tim", () => {
  it("hanya `team.manage`; nomor dinormalisasi (62…), disimpan hanya digit, tampil tersamar; audit tanpa nomor lengkap; duplikat 409; 0xxx dan non-digit 400", async () => {
    const { mgr, plain } = await managers();
    const team = await makeTeam("Tim Kemitraan (CONTOH)");
    const base = `/api/v1/teams/${team}/notify-contacts`;
    for (const r of [await plain.get(base), await plain.post(base, { label: "X", number: A }), await plain.patch(`${base}/00000000-0000-4000-8000-000000000000`, { active: false })]) expect(r.status).toBe(403);
    const add = await mgr.post(base, { label: "Staf Kemitraan", number: A_FMT });
    expect(add.status).toBe(200);
    expect(add.body).toMatchObject({ label: "Staf Kemitraan", number: "••••0001", active: true });
    expect(JSON.stringify(add.body)).not.toContain(A);
    expect((await q("select identity_value from team_notify_contacts"))[0].identity_value).toBe(A);
    const list = await mgr.get(base);
    expect(list.body).toEqual([expect.objectContaining({ number: "••••0001" })]);
    expect(JSON.stringify(list.body)).not.toContain(A);
    expect(JSON.stringify(await q("select metadata from audit_log where action like 'team.notify_contact%'"))).not.toMatch(new RegExp(`${A}|81290000`));
    expect((await mgr.post(base, { label: "Dobel", number: A })).status).toBe(409);
    for (const bad of [LOCAL0, "abc", "62", TOO_LONG2]) expect((await mgr.post(base, { label: "Salah", number: bad }), (await mgr.post(base, { label: "Salah", number: bad })).status), bad).toBe(400);
    expect((await mgr.post(`/api/v1/teams/00000000-0000-4000-8000-000000000000/notify-contacts`, { label: "T", number: B })).status).toBe(404);
  });
  it("dinonaktifkan (bukan dihapus), dapat diaktifkan lagi; teraudit; kontak tim lain tidak dapat diubah lewat tim ini", async () => {
    const base0 = Number((await q("select coalesce(max(id),0) m from audit_log"))[0].m); // audit_log append-only: tidak direset antar tes
    const { mgr } = await managers();
    const a = await makeTeam("Tim A (CONTOH)"), b = await makeTeam("Tim B (CONTOH)");
    const c = (await mgr.post(`/api/v1/teams/${a}/notify-contacts`, { label: "Staf A", number: C })).body as { id: string };
    expect((await mgr.patch(`/api/v1/teams/${b}/notify-contacts/${c.id}`, { active: false })).status).toBe(404);
    expect((await mgr.patch(`/api/v1/teams/${a}/notify-contacts/${c.id}`, { active: false })).status).toBe(200);
    expect((await q("select active from team_notify_contacts"))[0].active).toBe(false);
    expect((await mgr.patch(`/api/v1/teams/${a}/notify-contacts/${c.id}`, { active: true })).status).toBe(200);
    expect((await q("select action from audit_log where action like 'team.notify_contact_%' and id > $1 order by id", [base0])).map((r) => r.action)).toEqual(["team.notify_contact_added", "team.notify_contact_disabled", "team.notify_contact_enabled"]);
  });
});

describe("@tahap-4 D-42 pengaturan notifikasi eskalasi (organisasi)", () => {
  it("nilai awal: belum dikonfigurasi, bahasa id, alasan wajib lead_b2b + keluhan; hanya Super Admin yang mengubah; teraudit sebelum/sesudah", async () => {
    const s = (await q("select escalation_notify_channel_id c, escalation_notify_template t, escalation_notify_language l, escalation_notify_reasons r from org_settings"))[0];
    expect(s).toEqual({ c: null, t: null, l: "id", r: ["lead_b2b", "keluhan"] });
    const sa = await makeSuperAdminSession();
    const { mgr } = await managers();
    const ch = await makeChannel("Kemitraan — contoh", "Kemitraan");
    const body = { escalationNotifyChannelId: ch.id, escalationNotifyTemplate: "eskalasi_tim", escalationNotifyLanguage: "id", escalationNotifyReasons: ["lead_b2b", "keluhan", "minta_manusia", "minta_manusia"] };
    expect((await mgr.patch("/api/v1/org-settings", body)).status).toBe(403);
    expect((await sa.client.patch("/api/v1/org-settings", body)).status).toBe(200);
    const after = (await q("select escalation_notify_channel_id c, escalation_notify_template t, escalation_notify_reasons r from org_settings"))[0];
    expect(after).toEqual({ c: ch.id, t: "eskalasi_tim", r: ["lead_b2b", "keluhan", "minta_manusia"] });
    const au = (await q("select metadata from audit_log where action='org_settings.updated' order by id desc limit 1"))[0].metadata;
    expect(au.before.escalationNotify).toMatchObject({ channelId: null, template: null }); expect(au.after.escalationNotifyTemplate).toBe("eskalasi_tim");
  });
  it("validasi: alasan wajib tidak boleh dikurangi; template huruf kecil/angka/_ (≤100); bahasa; channel harus ada dan aktif; DB menolak juga lewat SQL langsung", async () => {
    const sa = await makeSuperAdminSession();
    const ch = await makeChannel("Kemitraan — contoh", "Kemitraan");
    const arch = await makeChannel("Lama — contoh", "Lama", { archivedAt: new Date() });
    const bad: Array<[Record<string, unknown>, string]> = [
      [{ escalationNotifyReasons: ["lead_b2b"] }, "tanpa keluhan"], [{ escalationNotifyReasons: ["keluhan"] }, "tanpa lead_b2b"], [{ escalationNotifyReasons: ["lead_b2b", "keluhan", "ngawur"] }, "alasan asing"],
      [{ escalationNotifyTemplate: "Eskalasi Tim" }, "huruf besar/spasi"], [{ escalationNotifyTemplate: "a".repeat(101) }, "terlalu panjang"], [{ escalationNotifyLanguage: "indonesia" }, "bahasa"],
      [{ escalationNotifyChannelId: arch.id }, "channel diarsipkan"], [{ escalationNotifyChannelId: "00000000-0000-4000-8000-000000000000" }, "channel tak ada"],
    ];
    for (const [b, label] of bad) expect((await sa.client.patch("/api/v1/org-settings", b)).status, label).toBe(400);
    expect((await sa.client.patch("/api/v1/org-settings", { escalationNotifyChannelId: ch.id, escalationNotifyTemplate: "eskalasi_tim_2", escalationNotifyLanguage: "id_ID" })).status).toBe(200);
    expect((await sa.client.patch("/api/v1/org-settings", { escalationNotifyChannelId: null, escalationNotifyTemplate: null })).status).toBe(200); // dikosongkan = BELUM dikonfigurasi (peringatan, bukan diam)
    // N-1: channel operasional (Admisi/Hotline) ditolak sebagai pengirim; dan channel pengirim tidak dapat ditandai operasional
    const op = await makeChannel("Admisi — operasional (uji)", "Admisi", { environment: "production", isSample: false, isOperational: true }); // guard-operational:allow — uji penolakan: channel operasional tidak boleh menjadi pengirim notifikasi (D-42/ADR-0025; disetujui pemilik)
    const rej = await sa.client.patch("/api/v1/org-settings", { escalationNotifyChannelId: op.id });
    expect(rej.status).toBe(400);
    expect(JSON.stringify(rej.body)).toContain("OPERATIONAL_CHANNEL_FORBIDDEN");
    expect((await q("select escalation_notify_channel_id c from org_settings"))[0].c).toBeNull();
    expect((await sa.client.patch("/api/v1/org-settings", { escalationNotifyChannelId: ch.id })).status).toBe(200);
    const mark = await sa.client.patch(`/api/v1/channels/${ch.id}`, { isOperational: true }); // guard-operational:allow — uji penolakan: channel operasional tidak boleh menjadi pengirim notifikasi (D-42/ADR-0025; disetujui pemilik)
    expect(mark.status).toBe(409);
    expect(JSON.stringify(mark.body)).toContain("CHANNEL_IS_NOTIFY_SENDER");
    expect((await q("select is_operational o from channels where id=$1", [ch.id]))[0].o).toBe(false);
    await sa.client.patch("/api/v1/org-settings", { escalationNotifyChannelId: null });
    for (const sql of ["update org_settings set escalation_notify_reasons = ARRAY['lead_b2b']::text[]", "update org_settings set escalation_notify_template = 'Besar'", "update org_settings set escalation_notify_language = 'x'"]) {
      await expect(ownerQuery(sql), sql).rejects.toMatchObject({ code: "23514" });
    }
  });
});
