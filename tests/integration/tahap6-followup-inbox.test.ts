/**
 * @tahap-6 PR B2 — inbox: filter follow-up (`?followUp=terjadwal|optout`), field detail percakapan (`followUpEnabled`, `can.followup`), dan navigasi inbox (`followUpEnabled`) (ADR-0048; kontrak inti #1).
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal lewat helper `fuWorld`); belum dijalankan oleh penulis tes ini ("Dibuat, belum diuji" sampai dijalankan). Hasil eksekusi dicatat di
 * PR/laporan Tahap 6; BUKAN bukti Meta nyata. Data SINTETIS bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper; tanpa data pelanggan sungguhan.
 *
 * Yang ditegaskan:
 *  (a) `terjadwal` = hanya percakapan dengan jadwal follow-up AKTIF (jadwal batal/selesai tidak dihitung); `optout` = hanya opt-out tercatat; `total` dan daftar dari kueri yang sama dengan fragmen akses
 *      (channel lain tidak bocor; pelihat hanya melihat yang terlihat; tanpa chat.view ⇒ kosong); digabung dengan filter lain; kursor/halaman konsisten; berubah mengikuti jeda/opt-out/cabut;
 *  (b) percakapan yang DIALIHKAN ke tim pengguna ikut filter HANYA untuk percakapan itu;
 *  (c) flag `follow_up` MATI ⇒ 404 FEATURE_DISABLED untuk parameter itu (juga untuk pengguna tanpa akses), sedangkan daftar TANPA parameter tidak berubah; nilai tak sah ⇒ 400 VALIDATION_ERROR;
 *  (d) detail percakapan memuat `followUpEnabled` (flag, server) dan `can.followup` (izin + akses percakapan: benar/salah menurut izin, percakapan dialihkan, deny per pengguna); navigasi memuat `followUpEnabled`;
 *      field lama tidak berubah.
 */
import { describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { cancelFollowUps } from "@/modules/follow-up/cancel";
import { transferConversation } from "@/modules/inbox";
import type { ApiResult } from "../helpers/api";
import { ownerQuery } from "../helpers/db";
import { Client, addUserGrant, loginFull, makeUser } from "../helpers/fixtures";
import { enableFollowUp, grantedUser, q } from "../helpers/tahap6";
import { ctxOf, fuWorld, makeTeamReady, recentLocalInstant, seedRepliedConversation, useFuHarness, type FuWorld, type SeedOpts } from "../helpers/tahap6-followup";

describe("@tahap-6 B2 inbox: filter follow-up, detail percakapan, navigasi", () => {
  const { mock } = useFuHarness();

  const T = () => recentLocalInstant(10, 0);
  const world = (o: { flag?: boolean } = {}) => fuWorld({ mockGraph: mock, ...o });
  const seed = (w: FuWorld, o: SeedOpts = {}) => seedRepliedConversation(w, { triggerAt: T(), ...o });
  const sorted = (a: string[]) => [...a].sort();
  const st = (r: ApiResult): [number, string | null] => [r.status, (r.body?.error?.code as string | undefined) ?? null];
  const optOutSql = (conv: string) => ownerQuery("insert into follow_up_chat_controls(conversation_id, opted_out_at, opt_out_source) values($1, now(), 'admin')", [conv]);

  /**
   * Data uji (flag menyala saat membuat):
   *  Admisi: c1 dan c1b = jadwal AKTIF; c2 = opt-out (tanpa jadwal); c3 = netral; c6 = jadwal BATAL (jeda_chat); c7 = jadwal SELESAI.
   *  Hotline (tim Hotline disiapkan supaya jadwal dapat lahir): cB = jadwal aktif; c5 = opt-out.
   */
  async function data(w: FuWorld) {
    await makeTeamReady(w.teamB);
    const sched = async (o: SeedOpts = {}) => {
      const s = await seed(w, o);
      expect(s.scheduleId, `seed tanpa jadwal (alasan: ${s.scheduleReason})`).toBeTruthy();
      return s;
    };
    const c1 = (await sched()).conversationId;
    const c1b = (await sched()).conversationId;
    const c2 = (await seed(w, { schedule: false })).conversationId;
    await optOutSql(c2);
    const c3 = (await seed(w, { schedule: false })).conversationId;
    const s6 = await sched();
    await cancelFollowUps(getDb(), s6.conversationId, "jeda_chat");
    const s7 = await sched();
    await ownerQuery("update follow_up_schedules set status = 'selesai', updated_at = now() where id = $1", [s7.scheduleId]);
    const cB = (await sched({ channel: "B" })).conversationId;
    const c5 = (await seed(w, { channel: "B", schedule: false })).conversationId;
    await optOutSql(c5);
    return { c1, c1b, c2, c3, c6: s6.conversationId, c7: s7.conversationId, cB, c5 };
  }
  const list = (c: Client, qs = "") => c.get(`/api/v1/inbox/conversations${qs}`);
  const idsOf = (r: ApiResult): string[] => sorted((r.body.items as { id: string }[]).map((i) => i.id));
  /** Satu panggilan daftar yang HARUS sah ⇒ [id terurut, total]. */
  async function got(c: Client, qs: string): Promise<[string[], number]> {
    const r = await list(c, qs);
    expect(r.status, `${qs}: ${JSON.stringify(r.body)}`).toBe(200);
    return [idsOf(r), r.body.total as number];
  }

  // ═════════════════════════════ (a) Filter ═════════════════════════════
  describe("@tahap-6 B2 inbox: filter `followUp` (flag menyala)", () => {
    it("`terjadwal` = hanya jadwal AKTIF (batal/selesai tidak dihitung); `optout` = hanya opt-out; total benar; ikut channel dan akses: Admisi, Hotline, pelihat, tanpa chat.view", async () => {
      const w = await world();
      const d = await data(w);
      const adminA = await w.login(w.adminA);
      const adminB = await w.login(w.adminB);
      const viewer = await w.login(w.viewer);
      const plain = await loginFull(await makeUser({ name: "Tanpa peran (uji B2)" }));

      expect(await got(adminA, ""), "tanpa parameter: semua percakapan Admisi (kontras)").toEqual([sorted([d.c1, d.c1b, d.c2, d.c3, d.c6, d.c7]), 6]);
      expect(await got(adminA, "?followUp=terjadwal")).toEqual([sorted([d.c1, d.c1b]), 2]);
      expect(await got(adminA, "?followUp=optout")).toEqual([[d.c2], 1]);
      expect(await got(adminB, "?followUp=terjadwal"), "Hotline hanya melihat Hotline").toEqual([[d.cB], 1]);
      expect(await got(adminB, "?followUp=optout")).toEqual([[d.c5], 1]);
      expect(await got(viewer, "?followUp=terjadwal"), "pelihat Admisi: yang terlihat saja").toEqual([sorted([d.c1, d.c1b]), 2]);
      expect(await got(viewer, "?followUp=optout")).toEqual([[d.c2], 1]);
      for (const f of ["terjadwal", "optout"]) expect(await got(plain, `?followUp=${f}`), `tanpa chat.view: kosong (${f})`).toEqual([[], 0]);
      // jadwal batal dan selesai TIDAK dihitung "terjadwal"; mereka juga tidak opt-out
      for (const hidden of [d.c3, d.c6, d.c7]) {
        expect((await got(adminA, "?followUp=terjadwal"))[0], hidden).not.toContain(hidden);
        expect((await got(adminA, "?followUp=optout"))[0], hidden).not.toContain(hidden);
      }
    });

    it("digabung dengan filter lain (channel, status AI, penugasan, eskalasi, pencarian): hasil = irisan; channel di luar akses tetap kosong", async () => {
      const w = await world();
      const d = await data(w);
      const adminA = await w.login(w.adminA);
      expect(await got(adminA, `?followUp=terjadwal&channelId=${w.chA.id}`)).toEqual([sorted([d.c1, d.c1b]), 2]);
      expect(await got(adminA, `?followUp=terjadwal&channelId=${w.chB.id}`), "Hotline di luar akses adminA").toEqual([[], 0]);
      expect(await got(adminA, `?followUp=optout&channelId=${w.chB.id}`)).toEqual([[], 0]);
      expect(await got(adminA, "?followUp=optout&aiStatus=aktif")).toEqual([[d.c2], 1]);
      expect(await got(adminA, "?followUp=optout&aiStatus=off")).toEqual([[], 0]);
      expect(await got(adminA, "?followUp=terjadwal&assignee=none")).toEqual([sorted([d.c1, d.c1b]), 2]);
      expect(await got(adminA, "?followUp=terjadwal&assignee=me")).toEqual([[], 0]);
      expect(await got(adminA, "?followUp=terjadwal&escalated=1")).toEqual([[], 0]);
      expect(await got(adminA, `?followUp=terjadwal&teamId=${w.teamA}`)).toEqual([sorted([d.c1, d.c1b]), 2]);
      expect(await got(adminA, `?followUp=terjadwal&teamId=${w.teamB}`)).toEqual([[], 0]);
      expect(await got(adminA, "?followUp=terjadwal&q=Peserta"), "pencarian nama kontak").toEqual([sorted([d.c1, d.c1b]), 2]);
      expect(await got(adminA, "?followUp=terjadwal&q=kata-kunci-yang-tidak-ada")).toEqual([[], 0]);
    });

    it("kursor dan jumlah: halaman berukuran 1 menelusuri semua percakapan 'terjadwal' tanpa tumpang tindih; `total` tetap sama di setiap halaman (filter ikut kueri jumlah)", async () => {
      const w = await world();
      const d = await data(w);
      const adminA = await w.login(w.adminA);
      const p1 = await list(adminA, "?followUp=terjadwal&limit=1");
      expect(p1.status, JSON.stringify(p1.body)).toBe(200);
      expect([p1.body.items.length, p1.body.total]).toEqual([1, 2]);
      expect(p1.body.nextCursor, "masih ada halaman berikutnya").toEqual(expect.any(String));
      const p2 = await list(adminA, `?followUp=terjadwal&limit=1&cursor=${encodeURIComponent(p1.body.nextCursor)}`);
      expect(p2.status, JSON.stringify(p2.body)).toBe(200);
      expect([p2.body.items.length, p2.body.total, p2.body.nextCursor]).toEqual([1, 2, null]);
      expect(sorted([p1.body.items[0].id, p2.body.items[0].id])).toEqual(sorted([d.c1, d.c1b]));
    });

    it("hasil mengikuti perubahan keadaan lewat HTTP: jeda membatalkan jadwal (keluar dari 'terjadwal'); opt-out admin masuk 'optout' dan mengeluarkan dari 'terjadwal'; mencabut opt-out mengeluarkan dari 'optout' (jadwal tidak hidup lagi)", async () => {
      const w = await world();
      const d = await data(w);
      const adminA = await w.login(w.adminA);
      const ctl = w.controller.client;
      expect((await ctl.put(`/api/v1/conversations/${d.c1}/follow-up/pause`, { paused: true })).status).toBe(200);
      expect(await got(adminA, "?followUp=terjadwal")).toEqual([[d.c1b], 1]);
      expect((await ctl.put(`/api/v1/conversations/${d.c1b}/follow-up/opt-out`, { optedOut: true })).status).toBe(200);
      expect(await got(adminA, "?followUp=terjadwal")).toEqual([[], 0]);
      expect(await got(adminA, "?followUp=optout")).toEqual([sorted([d.c2, d.c1b]), 2]);
      expect((await ctl.put(`/api/v1/conversations/${d.c1b}/follow-up/opt-out`, { optedOut: false })).status).toBe(200);
      expect(await got(adminA, "?followUp=optout")).toEqual([[d.c2], 1]);
      expect(await got(adminA, "?followUp=terjadwal"), "jadwal yang batal tidak hidup lagi").toEqual([[], 0]);
      // jeda saja (tanpa jadwal aktif) bukan opt-out
      expect((await q("select count(*)::int n from follow_up_chat_controls where paused_at is not null"))[0].n).toBe(1);
      expect(await got(adminA, "?followUp=optout")).toEqual([[d.c2], 1]);
    });

    it("percakapan yang DIALIHKAN ke tim pengguna ikut filter HANYA untuk percakapan itu: anggota tim Admisi (tanpa izin Hotline) melihat opt-out Hotline yang dialihkan, bukan percakapan Hotline lain", async () => {
      const w = await world();
      const d = await data(w);
      const member = await grantedUser("Anggota tim penerima", [{ permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] }]);
      await ownerQuery("insert into team_members(team_id, user_id) values($1,$2)", [w.teamA, member.user.id]);
      expect(await got(member.client, "?followUp=optout"), "sebelum alih: hanya opt-out Admisi").toEqual([[d.c2], 1]);
      expect(await got(member.client, "?followUp=terjadwal"), "jadwal Hotline tidak terlihat").toEqual([sorted([d.c1, d.c1b]), 2]);
      await transferConversation(await ctxOf(w.adminB), d.c5, { teamId: w.teamA, strayLead: true, note: "uji alih tim (CONTOH)", expectedVersion: 0 });
      expect(await got(member.client, "?followUp=optout"), "sesudah alih: percakapan itu ikut").toEqual([sorted([d.c2, d.c5]), 2]);
      expect((await got(member.client, "?followUp=terjadwal"))[0], "percakapan Hotline berjadwal yang TIDAK dialihkan tetap tidak terlihat").not.toContain(d.cB);
    });
  });

  // ═════════════════════════════ (c) Flag mati dan nilai tak sah ═════════════════════════════
  describe("@tahap-6 B2 inbox: flag `follow_up` mati dan nilai tak sah", () => {
    it("flag MATI: parameter `followUp` ⇒ 404 FEATURE_DISABLED (juga bagi pengguna tanpa akses dan digabung filter lain), sedangkan daftar TANPA parameter sama persis seperti sebelumnya; flag menyala lagi ⇒ filter bekerja", async () => {
      const w = await world();
      const d = await data(w);
      const adminA = await w.login(w.adminA);
      const adminB = await w.login(w.adminB);
      const plain = await loginFull(await makeUser({ name: "Tanpa peran (uji B2)" }));
      const baseline = await list(adminA);
      expect(baseline.status).toBe(200);
      expect(baseline.body.total).toBe(6);

      await enableFollowUp(false);
      for (const c of [adminA, adminB, plain, w.manager.client]) {
        for (const f of ["terjadwal", "optout"]) {
          expect(st(await list(c, `?followUp=${f}`)), `flag mati: ${f}`).toEqual([404, "FEATURE_DISABLED"]);
          expect(st(await list(c, `?followUp=${f}&channelId=${w.chA.id}&limit=5`)), `flag mati: ${f} + filter lain`).toEqual([404, "FEATURE_DISABLED"]);
        }
      }
      const after = await list(adminA);
      expect(after.status).toBe(200);
      expect(after.body, "daftar tanpa parameter tidak berubah").toEqual(baseline.body);
      expect((await got(adminB, ""))[1], "Hotline pun sama").toBe(2);
      expect(await got(adminA, `?channelId=${w.chA.id}&unread=1`), "filter lama tidak terpengaruh").toEqual([expect.any(Array), expect.any(Number)]);

      await enableFollowUp(true);
      expect(await got(adminA, "?followUp=terjadwal")).toEqual([sorted([d.c1, d.c1b]), 2]);
    });

    it("nilai tak sah ⇒ 400 VALIDATION_ERROR (flag menyala maupun mati); tidak mengubah hasil daftar", async () => {
      const w = await world();
      await data(w);
      const adminA = await w.login(w.adminA);
      const bad = ["semua", "", "TERJADWAL", "terjadwal,optout", "optout%20", "1", "true", "null"];
      for (const flag of [true, false]) {
        await enableFollowUp(flag);
        for (const v of bad) expect(st(await list(adminA, `?followUp=${v}`)), `flag ${flag ? "menyala" : "mati"}: followUp=${v}`).toEqual([400, "VALIDATION_ERROR"]);
      }
      await enableFollowUp(true);
      expect((await got(adminA, ""))[1]).toBe(6);
    });
  });

  // ═════════════════════════════ (d) Detail dan navigasi ═════════════════════════════
  describe("@tahap-6 B2 inbox: detail percakapan (`followUpEnabled`, `can.followup`) dan navigasi", () => {
    const CAN_KEYS = ["ai", "assign", "followup", "label", "labelView", "note", "pipeline", "reply", "template", "transfer"];
    const detail = async (c: Client, conv: string) => {
      const r = await c.get(`/api/v1/conversations/${conv}`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body;
    };

    it("flag menyala: `followUpEnabled` true dan `can.followup` mengikuti izin + akses percakapan (pengendali true; hanya chat.view/admin tanpa izin follow-up false); kunci `can` lama utuh", async () => {
      const w = await world();
      const d = await data(w);
      const adminA = await w.login(w.adminA);
      const dc = await detail(w.controller.client, d.c1);
      expect(dc.followUpEnabled).toBe(true);
      expect(dc.can.followup).toBe(true);
      expect(Object.keys(dc.can).sort(), "kunci lama utuh + followup").toEqual(CAN_KEYS);
      expect(dc.templatesEnabled, "flag template tidak terpengaruh").toBe(false);
      for (const [who, c] of [["hanya chat.view", w.nobody.client], ["admin Admisi tanpa izin follow-up", adminA], ["pelihat", await w.login(w.viewer)]] as const) {
        const r = await detail(c, d.c1);
        expect([r.followUpEnabled, r.can.followup], who).toEqual([true, false]);
      }
      expect(st(await w.controlOnly.client.get(`/api/v1/conversations/${d.c1}`)), "tanpa chat.view: percakapan tidak terlihat").toEqual([404, "NOT_FOUND"]);
      expect((await detail(w.manager.client, d.c1)).can.followup, "followup.manage + followup.control").toBe(true);
    });

    it("izin follow-up di channel LAIN tidak berlaku (`can.followup` false); percakapan DIALIHKAN ke tim anggota ⇒ true hanya untuk percakapan itu; deny per pengguna di channel percakapan ⇒ false", async () => {
      const w = await world();
      const d = await data(w);
      const hotline = await grantedUser("Pengendali Hotline", [
        { permission: "followup.control", channelIds: [w.chB.id] }, { permission: "chat.view", channelIds: [w.chA.id, w.chB.id] }, { permission: "channel.view", channelIds: [w.chA.id, w.chB.id] },
      ]);
      expect((await detail(hotline.client, d.c1)).can.followup, "Admisi: izin hanya di Hotline").toBe(false);
      expect((await detail(hotline.client, d.cB)).can.followup, "Hotline").toBe(true);

      const member = await grantedUser("Anggota tim penerima", [{ permission: "followup.control", channelIds: [w.chA.id] }, { permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] }]);
      await ownerQuery("insert into team_members(team_id, user_id) values($1,$2)", [w.teamA, member.user.id]);
      expect(st(await member.client.get(`/api/v1/conversations/${d.c5}`)), "sebelum alih: tidak terlihat").toEqual([404, "NOT_FOUND"]);
      await transferConversation(await ctxOf(w.adminB), d.c5, { teamId: w.teamA, strayLead: true, note: "uji alih tim (CONTOH)", expectedVersion: 0 });
      expect((await detail(member.client, d.c5)).can.followup, "setelah dialihkan ke tim anggota").toBe(true);
      expect(st(await member.client.get(`/api/v1/conversations/${d.cB}`)), "percakapan Hotline lain tetap tidak terlihat").toEqual([404, "NOT_FOUND"]);
      await addUserGrant(member.user.id, { permission: "followup.control", effect: "deny", channelIds: [w.chB.id] });
      const denied = await detail(member.client, d.c5);
      expect([denied.followUpEnabled, denied.can.followup], "deny di channel percakapan mengalahkan akses pengalihan").toEqual([true, false]);
    });

    it("flag MATI: `followUpEnabled` false (UI menandai 'Belum tersedia'); `can.followup` tetap mengikuti izin, bukan flag (pola `can.template`); navigasi inbox ikut menyatakan flag", async () => {
      const w = await world();
      const d = await data(w);
      const ctl = w.controller.client;
      const nav1 = (await ctl.get("/api/v1/inbox/nav")).body;
      expect(nav1.followUpEnabled).toBe(true);
      await enableFollowUp(false);
      const dc = await detail(ctl, d.c1);
      expect([dc.followUpEnabled, dc.can.followup]).toEqual([false, true]);
      expect((await detail(w.nobody.client, d.c1)).can.followup).toBe(false);
      const nav0 = (await ctl.get("/api/v1/inbox/nav")).body;
      expect(nav0.followUpEnabled).toBe(false);
      // bentuk navigasi lama utuh: hanya satu kunci baru
      expect(Object.keys(nav0).sort()).toEqual(["channels", "followUpEnabled", "killSwitches", "teams", "totals"]);
      expect(nav0.totals).toEqual(nav1.totals);
      expect(nav0.channels).toEqual(nav1.channels);
      await enableFollowUp(true);
      expect((await ctl.get("/api/v1/inbox/nav")).body.followUpEnabled).toBe(true);
    });
  });
});
