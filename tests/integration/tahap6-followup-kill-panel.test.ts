/**
 * @tahap-6 PR R2 / P115-3 (temuan pemeriksaan PR #115, `docs/gates/audit-pr115-2026-12-28.md` §4) — keterangan kill switch pada status percakapan follow-up (`GET /api/v1/conversations/[id]/follow-up`, kunci `killStatus`).
 * SIMULASI: PostgreSQL nyata + MockGraph lokal lewat helper `fuWorld`; BUKAN bukti Meta nyata. Data SINTETIS bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper; tanpa data pelanggan.
 *
 * REPRODUKSI audit §4: jadwal masih "aktif" dan tim "Siap" ketika kill switch menyala; di `main` respons status TIDAK memuat apa pun tentang kill switch, jadi panel menulis "Siap" tanpa keterangan.
 * Yang ditegaskan: (a) keempat tingkat (global, channel, fitur `follow_up`, chat) tampil tepat tingkatnya, urut tetap, tanpa bergantung urutan baris; (b) tingkat yang TIDAK berlaku (channel lain, chat lain, fitur `ai_reply`
 * dan fitur lain: D-65) tidak ikut; (c) yang sudah dilepas tidak tampil sebagai menyala; (d) pembacaan GAGAL ⇒ `tidak_terbaca`: respons tetap 200, BUKAN "menyala" dan BUKAN "tidak menyala", sisa status tetap ada;
 * (e) data minimum: alasan bebas dan id mentah tidak keluar dari server; (f) hanya membaca; (g) izin dan flag tidak berubah; (h) tampilan SEJALAN dengan penegak `checkAutomation` untuk setiap kombinasi tingkat;
 * (i) sesudah sapuan runner jadwal batal `kill_switch:<cakupan>` dan tidak hidup lagi walau kill switch dilepas. Tes menyalakan kill switch lewat SQL pemilik (`setKill`), bukan modul kill-switch.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { Executor } from "@/db/client";
import { FU_KILL_FEATURE } from "@/modules/follow-up/constants";
import { AUTOMATION_FEATURES, checkAutomation, readEngagedKillLevels } from "@/modules/kill-switch";
import { removeClock } from "../helpers/clock";
import { ownerQuery } from "../helpers/db";
import type { Client } from "../helpers/fixtures";
import { enableFollowUp } from "../helpers/tahap6";
import { addMin, fuWorld, recentLocalInstant, runAt, scheduleOf, seedRepliedConversation, setKill, useFuHarness, type FuWorld } from "../helpers/tahap6-followup";

type Level = "global" | "channel" | "fitur" | "chat";
type Scope = Parameters<typeof setKill>[0];

describe("@tahap-6 P115-3 status follow-up: keterangan kill switch (global, channel, fitur follow_up, chat) — SIMULASI", () => {
  const { mock } = useFuHarness();
  afterEach(() => { removeClock(); });
  const T = () => recentLocalInstant(10, 0);
  const ALASAN = "ALASAN-BEBAS-RAHASIA-QWERTY-P1153"; // sentinel: alasan bebas pengelola tidak boleh keluar dari server ke panel
  const path = (conv: string) => `/api/v1/conversations/${conv}/follow-up`;
  const world = () => fuWorld({ mockGraph: mock });
  /** Percakapan berbalasan AI DENGAN jadwal aktif (audit §4: jadwal masih "aktif" dan tim Siap). */
  async function scheduled(w: FuWorld) {
    const s = await seedRepliedConversation(w, { triggerAt: T() });
    expect(s.scheduleId, `seed tanpa jadwal (alasan: ${s.scheduleReason})`).toBeTruthy();
    return s;
  }
  const status = async (c: Client, conv: string) => { const r = await c.get(path(conv)); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
  const killStatusOf = async (c: Client, conv: string) => {
    const k = (await status(c, conv)).killStatus;
    expect(k, "respons status belum memuat `killStatus` (P115-3)").toBeDefined();
    return k;
  };
  const LEVELS: { name: string; level: Level; label: string; scope: (w: FuWorld, conv: string) => Scope }[] = [
    { name: "global", level: "global", label: "Kill switch menyala (global)", scope: () => ({ type: "global" }) },
    { name: "channel", level: "channel", label: "Kill switch menyala (channel)", scope: (w) => ({ type: "channel", ref: w.chA.id }) },
    { name: "fitur follow_up", level: "fitur", label: "Kill switch menyala (fitur follow-up)", scope: () => ({ type: "feature", ref: FU_KILL_FEATURE }) },
    { name: "chat", level: "chat", label: "Kill switch menyala (chat ini)", scope: (_w, conv) => ({ type: "chat", ref: conv }) },
  ];
  const snapshotKill = async () => JSON.stringify((await ownerQuery("select * from kill_switches order by scope_type, scope_ref")).rows);
  const auditCount = async () => Number((await ownerQuery("select count(*)::int n from audit_log")).rows[0].n);

  it("REPRODUKSI P115-3: kill switch fitur follow_up menyala sementara jadwal masih aktif dan tim Siap ⇒ status memuat killStatus 'menyala' (fitur); di main kunci itu tidak ada", async () => {
    const w = await world(); const s = await scheduled(w);
    await setKill({ type: "feature", ref: FU_KILL_FEATURE }, { engaged: true });
    const b = await status(w.controller.client, s.conversationId);
    expect(b.current.status, "prasyarat audit: jadwal belum dibatalkan penyapu").toBe("aktif");
    expect(b.team).toMatchObject({ enabled: true, ready: true });
    expect(b.killStatus).toMatchObject({ state: "menyala", levels: ["fitur"], levelLabels: ["Kill switch menyala (fitur follow-up)"] });
    expect(b.killStatus.label).toContain("DIHENTIKAN oleh kill switch");
    // RB-3 (putaran 2): janji pembatalan/"tidak hidup lagi" disebut bersyarat (bergantung pada pekerja dan jam server), bukan mutlak; kalimat ini dikirim server apa adanya ke panel
    expect(b.killStatus.label).toContain("Sistem dirancang membatalkan jadwal itu pada pemeriksaan berikutnya dan tidak menghidupkannya kembali walau kill switch dilepas (bergantung pada pekerja yang berjalan dan jam server yang sinkron);");
    expect(b.killStatus.label).not.toContain("Sistem membatalkan jadwal itu");
  });

  it.each(LEVELS)("tingkat $name menyala ⇒ tepat tingkat itu dan tidak ada yang lain", async (c) => {
    const w = await world(); const s = await scheduled(w);
    await setKill(c.scope(w, s.conversationId), { engaged: true });
    const k = await killStatusOf(w.controller.client, s.conversationId);
    expect(k).toMatchObject({ state: "menyala", levels: [c.level], levelLabels: [c.label] });
  });

  it("tingkat yang TIDAK berlaku tidak ikut: channel lain (Hotline), chat lain (percakapan lain di channel yang sama), fitur lain selain follow_up (termasuk ai_reply dan template_send, D-65) ⇒ tidak_menyala", async () => {
    const w = await world(); const s = await scheduled(w);
    const other = await scheduled(w); // percakapan lain di channel yang sama (pelanggan lain dari kolam `1555…`)
    await setKill({ type: "channel", ref: w.chB.id }, { engaged: true });
    await setKill({ type: "chat", ref: other.conversationId }, { engaged: true });
    for (const f of AUTOMATION_FEATURES.filter((x) => x.key !== FU_KILL_FEATURE)) await setKill({ type: "feature", ref: f.key }, { engaged: true });
    const k = await killStatusOf(w.controller.client, s.conversationId);
    expect(k).toMatchObject({ state: "tidak_menyala", levels: [], levelLabels: [] });
    // kontrol positif: penegak juga TIDAK menahan percakapan ini (tampilan dan penegak sejalan)
    expect(await checkAutomation({ channelId: w.chA.id, feature: FU_KILL_FEATURE, chatId: s.conversationId })).toEqual({ blocked: false });
  });

  it("beberapa tingkat sekaligus ⇒ semuanya, urut tetap global, channel, fitur, chat (dinyalakan dalam urutan terbalik; tidak bergantung urutan baris)", async () => {
    const w = await world(); const s = await scheduled(w);
    for (const c of [...LEVELS].reverse()) await setKill(c.scope(w, s.conversationId), { engaged: true });
    const k = await killStatusOf(w.controller.client, s.conversationId);
    expect(k.state).toBe("menyala");
    expect(k.levels).toEqual(["global", "channel", "fitur", "chat"]);
    expect(k.levelLabels).toEqual(["Kill switch menyala (global)", "Kill switch menyala (channel)", "Kill switch menyala (fitur follow-up)", "Kill switch menyala (chat ini)"]);
  });

  it("kill switch yang SUDAH DILEPAS (engaged_at lama tersimpan sebagai riwayat) tidak tampil sebagai menyala: tidak_menyala", async () => {
    const w = await world(); const s = await scheduled(w);
    for (const c of LEVELS) { await setKill(c.scope(w, s.conversationId), { engaged: true }); await setKill(c.scope(w, s.conversationId), { engaged: false }); }
    expect((await ownerQuery("select count(*)::int n from kill_switches where engaged_at is not null and not engaged")).rows[0].n, "prasyarat: riwayat engaged_at tersimpan").toBe(4);
    expect(await killStatusOf(w.controller.client, s.conversationId)).toMatchObject({ state: "tidak_menyala", levels: [], levelLabels: [] });
  });

  it("tanpa kill switch ⇒ tidak_menyala dengan kalimat 'tidak ada yang menyala … saat status dimuat'; kunci persis {label, levelLabels, levels, state}", async () => {
    const w = await world(); const s = await scheduled(w);
    const k = await killStatusOf(w.controller.client, s.conversationId);
    expect(Object.keys(k).sort()).toEqual(["label", "levelLabels", "levels", "state"]);
    expect(k).toMatchObject({ state: "tidak_menyala", levels: [], levelLabels: [] });
    expect(k.label).toContain("tidak ada yang menyala untuk follow-up chat ini saat status dimuat");
  });

  it("pembacaan GAGAL (SELECT dicabut dari role aplikasi) ⇒ 200 dan 'tidak_terbaca': BUKAN menyala walau barisnya menyala di DB; tanpa kata 'menyala'; sisa status (jadwal, tim, kendali) tetap ada; sesudah dipulihkan kembali 'menyala'", async () => {
    const w = await world(); const s = await scheduled(w);
    await setKill({ type: "global" }, { engaged: true });
    await ownerQuery("revoke select on kill_switches from teone_app");
    try {
      const r = await w.controller.client.get(path(s.conversationId));
      expect(r.status, JSON.stringify(r.body)).toBe(200); // bukan 500: pembacaan di luar transaksi snapshot
      expect(r.body.killStatus).toMatchObject({ state: "tidak_terbaca", levels: [], levelLabels: [] });
      expect(JSON.stringify(r.body.killStatus)).not.toMatch(/menyala|dihentikan oleh/i);
      expect(r.body.current).not.toBeNull();
      expect(r.body.team).toMatchObject({ enabled: true, ready: true });
      expect(r.body.controls).toMatchObject({ paused: false, optedOut: false });
      expect(r.body.can).toEqual({ control: true });
      // penegak tetap fail-closed pada kegagalan yang sama (kontrol: pembaca tampilan TIDAK menggantikan penegak)
      expect(await checkAutomation({ channelId: w.chA.id, feature: FU_KILL_FEATURE, chatId: s.conversationId })).toEqual({ blocked: true, by: "pemeriksaan_gagal" });
    } finally { await ownerQuery("grant select on kill_switches to teone_app"); }
    expect((await killStatusOf(w.controller.client, s.conversationId)).state).toBe("menyala");
  });

  it("DATA MINIMUM: alasan bebas (sentinel), id channel, dan id percakapan tidak ada di respons; killStatus hanya berisi empat kunci", async () => {
    const w = await world(); const s = await scheduled(w);
    for (const c of LEVELS) await setKill(c.scope(w, s.conversationId), { engaged: true });
    await ownerQuery("update kill_switches set reason = $1", [ALASAN]);
    const body = await status(w.controller.client, s.conversationId);
    expect(body.killStatus, "respons status belum memuat `killStatus` (P115-3)").toBeDefined();
    expect(body.killStatus.state).toBe("menyala");
    const all = JSON.stringify(body);
    for (const needle of [ALASAN, w.chA.id, s.conversationId]) expect(all, needle).not.toContain(needle);
    expect(Object.keys(body.killStatus).sort()).toEqual(["label", "levelLabels", "levels", "state"]);
    for (const l of body.killStatus.levelLabels as string[]) expect(l).toMatch(/^Kill switch menyala \((?:global|channel|fitur follow-up|chat ini)\)$/);
  });

  it("HANYA MEMBACA: dua kali GET tidak mengubah baris kill_switches (engaged, reason, engaged_at, released_at, updated_at) dan tidak menulis audit", async () => {
    const w = await world(); const s = await scheduled(w);
    for (const c of LEVELS) await setKill(c.scope(w, s.conversationId), { engaged: true });
    await setKill({ type: "feature", ref: "ai_reply" }, { engaged: true });
    await setKill({ type: "chat", ref: s.conversationId }, { engaged: false }); // satu baris dilepas: riwayat harus tetap utuh
    const before = await snapshotKill(); const auditBefore = await auditCount();
    expect((await killStatusOf(w.controller.client, s.conversationId)).state).toBe("menyala");
    expect((await killStatusOf(w.controller.client, s.conversationId)).state).toBe("menyala");
    expect(await snapshotKill()).toBe(before);
    expect(await auditCount()).toBe(auditBefore);
  });

  it("izin dan flag tidak berubah: pembaca hanya chat.view menerima killStatus yang sama (tanpa izin killswitch.*); tanpa akses ke percakapan ⇒ 404 tanpa kunci killStatus; flag follow_up mati ⇒ 404 FEATURE_DISABLED (juga bila SELECT kill_switches dicabut: bukan 500)", async () => {
    const w = await world(); const s = await scheduled(w);
    await setKill({ type: "chat", ref: s.conversationId }, { engaged: true });
    expect(await killStatusOf(w.nobody.client, s.conversationId)).toMatchObject({ state: "menyala", levels: ["chat"] });
    const denied = await w.controlOnly.client.get(path(s.conversationId));
    expect(denied.status).toBe(404);
    expect(JSON.stringify(denied.body)).not.toContain("killStatus");
    await enableFollowUp(false);
    await ownerQuery("revoke select on kill_switches from teone_app");
    try {
      const off = await w.controller.client.get(path(s.conversationId));
      expect([off.status, off.body?.error?.code]).toEqual([404, "FEATURE_DISABLED"]);
      expect(JSON.stringify(off.body)).not.toContain("killStatus");
    } finally { await ownerQuery("grant select on kill_switches to teone_app"); }
  });

  it("`readEngagedKillLevels` langsung: baris engaged=false diabaikan; cakupan = global + yang diberikan; executor rusak ⇒ { readable: false } (tidak melempar); hasil tidak memuat reason/scopeRef", async () => {
    expect(typeof readEngagedKillLevels, "`readEngagedKillLevels` belum diekspor dari @/modules/kill-switch (P115-3)").toBe("function");
    const w = await world(); const s = await scheduled(w);
    const target = { channelId: w.chA.id, feature: FU_KILL_FEATURE, chatId: s.conversationId };
    await setKill({ type: "global" }, { engaged: true }); await setKill({ type: "global" }, { engaged: false });
    await setKill({ type: "channel", ref: w.chA.id }, { engaged: true });
    await setKill({ type: "chat", ref: s.conversationId }, { engaged: true });
    const r = await readEngagedKillLevels(target);
    expect(r).toEqual({ readable: true, levels: ["channel", "chat"] });
    expect(Object.keys(r).sort()).toEqual(["levels", "readable"]);
    expect(JSON.stringify(r)).not.toMatch(new RegExp(`${w.chA.id}|${s.conversationId}|uji follow-up`));
    expect(await readEngagedKillLevels({})).toEqual({ readable: true, levels: [] }); // tanpa channel/fitur/chat: hanya tingkat global yang dipertimbangkan (seperti checkAutomation)
    const broken = { select: () => { throw new Error("db mati (uji)"); } } as unknown as Executor;
    expect(await readEngagedKillLevels(target, broken)).toEqual({ readable: false });
  });

  it("PARITAS dengan penegak: untuk 16 kombinasi tingkat, `killStatus.state === 'menyala'` ⇔ `checkAutomation({channelId, feature:'follow_up', chatId}).blocked`, dan tingkat yang tampil = tingkat yang dinyalakan", async () => {
    const w = await world(); const s = await scheduled(w);
    const target = { channelId: w.chA.id, feature: FU_KILL_FEATURE, chatId: s.conversationId };
    for (let mask = 0; mask < 16; mask++) {
      const on = LEVELS.filter((_, i) => (mask >> i) & 1);
      for (const c of LEVELS) await setKill(c.scope(w, s.conversationId), { engaged: on.includes(c) });
      const k = await killStatusOf(w.controller.client, s.conversationId);
      const guard = await checkAutomation(target);
      expect(k.state === "menyala", `mask ${mask}: tampilan menyala ⇔ penegak memblokir`).toBe(guard.blocked);
      expect(k.levels, `mask ${mask}`).toEqual(on.map((c) => c.level));
    }
  });

  it("sesudah sapuan runner: jadwal batal `kill_switch:<cakupan>`; status memuat current 'batal' dan killStatus tetap 'menyala'; sesudah dilepas ⇒ 'tidak_menyala' dan jadwal TIDAK hidup lagi", async () => {
    const w = await world(); const s = await scheduled(w);
    await setKill({ type: "chat", ref: s.conversationId }, { engaged: true });
    const before = await status(w.controller.client, s.conversationId);
    expect(before.killStatus, "respons status belum memuat `killStatus` (P115-3)").toBeDefined();
    expect([before.current.status, before.killStatus.state]).toEqual(["aktif", "menyala"]); // jendela audit: jadwal masih menunggu, panel kini menyebut kill switch
    await runAt(addMin(s.scheduleNow, 1));
    expect((await scheduleOf(s.conversationId)).map((x) => [x.status, x.cancelReason])).toEqual([["batal", `kill_switch:chat:${s.conversationId}`]]);
    const swept = await status(w.controller.client, s.conversationId);
    expect(swept.current).toMatchObject({ status: "batal", cancelReason: "kill_switch:chat", cancelReasonLabel: "Kill switch menyala (chat ini)" });
    expect(swept.killStatus).toMatchObject({ state: "menyala", levels: ["chat"] });
    await setKill({ type: "chat", ref: s.conversationId }, { engaged: false });
    expect(await killStatusOf(w.controller.client, s.conversationId)).toMatchObject({ state: "tidak_menyala", levels: [] });
    await runAt(addMin(s.scheduleNow, 2));
    expect((await scheduleOf(s.conversationId)).map((x) => x.status)).toEqual(["batal"]); // tidak dihidupkan kembali (kontrak inti #7)
  });
});
