/**
 * @tahap-6 PR B2 — API tampilan follow-up (ADR-0048; kontrak inti #1; prompt tahap-6 §15 "Pengguna tanpa izin → ditolak di server"): tujuh route di bawah
 * `/api/v1/follow-up/**` dan `/api/v1/conversations/[id]/follow-up/**`.
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal lewat helper `fuWorld`); belum dijalankan oleh penulis tes ini ("Dibuat, belum diuji" sampai dijalankan). Hasil eksekusi dicatat di
 * PR/laporan Tahap 6; BUKAN bukti Meta nyata. Data SINTETIS bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper; tanpa data pelanggan sungguhan.
 * Hanya lewat HTTP (`Client` dari helper api): keputusan flag dan izin SELALU dari server. Waktu: `T` = `recentLocalInstant(10, 0)` (10.00 WIB terbaru) dan waktu simulasi eksplisit; tanpa bergantung jam dinding.
 *
 * Yang ditegaskan:
 *  (a) flag `follow_up` MATI ⇒ SETIAP route menjawab 404 FEATURE_DISABLED SEBELUM validasi id/body dan izin — bagi pemegang izin penuh, pengendali, tanpa izin, tanpa peran, dan Super Admin — tanpa efek
 *      (0 baris/0 audit follow-up/0 panggilan Meta); setelah flag menyala operasi yang sama dijawab izin/validasi, bukan FEATURE_DISABLED;
 *  (b) izin: `followup.manage` GLOBAL (grant satu channel TIDAK cukup; pengendali dan pelihat saja ditolak; deny per pengguna menang); status percakapan = akses LIHAT; jeda/opt-out = `followup.control` + akses
 *      percakapan (channel lain 403/404; percakapan yang DIALIHKAN ke tim pengguna terbuka HANYA untuk percakapan itu; deny per pengguna mengalahkan akses pengalihan); `can.control` mencerminkan keputusan itu;
 *  (c) bentuk respons persis tipe `view-types.ts` (kunci lengkap, label Indonesia): percakapan tanpa jadwal, jadwal aktif (dua langkah), langkah dilewati, jadwal batal berbagai alasan, gagal/belum pasti netral,
 *      riwayat ≤ 5, "terakhir bila tidak ada yang aktif", zona organisasi (WITA) dan tidak bergantung pada zona proses; pengaturan (bawaan, batas, nilai tetap ASUMSI); tim; riwayat versi teks (≤ 20);
 *  (d) validasi: body tak sah/kunci ekstra/id tak sah ⇒ 400 dengan kode; teks terlarang ⇒ 400 FOLLOW_UP_TEXT_INVALID dengan KATEGORI tanpa isi; tanpa efek;
 *  (e) CSRF dan Origin untuk PUT/POST/PATCH; tanpa sesi ⇒ 401;
 *  (f) audit: mutasi menulis audit B1 yang benar TANPA isi teks/pesan; bacaan tidak menulis audit apa pun;
 *  (g) data minimum: respons status tidak memuat isi pesan pelanggan, jawaban AI, nomor lengkap, nama kontak, id mentah dari alasan, maupun teks galat kirim (string sentinel);
 *  (h) alur jeda/opt-out lewat HTTP: status berubah, jadwal aktif batal `jeda_chat`/`opt_out`, idempoten, dicabut; opt-out PELANGGAN (webhook "stop") tampil dengan sumber `pelanggan`.
 */
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { DEFAULT_SETTINGS } from "@/modules/follow-up/constants";
import { cancelFollowUps } from "@/modules/follow-up/cancel";
import { settingsVersion } from "@/modules/follow-up/settings";
import { KILL_CLEAR_LABEL } from "@/modules/follow-up/view-format";
import { transferConversation } from "@/modules/inbox";
import type { ApiResult } from "../helpers/api";
import { removeClock } from "../helpers/clock";
import { ownerQuery } from "../helpers/db";
import { Client, addUserGrant, loginFull, makeSuperAdminSession, makeUser } from "../helpers/fixtures";
import { makeTeam } from "../helpers/inbox";
import { enableFollowUp, grantedUser, leaked, q } from "../helpers/tahap6";
import {
  FU_TEXT_1, FU_TEXT_2, addFuText, addMin, auditHasNoChatText, auditOf, convOf, ctxOf, customerWebhook, dueOf, fuWorld, jakartaHM, makeTeamReady, recentLocalInstant, seedRepliedConversation, setFuSettings,
  setOrgTimezone, stepsOf, useFuHarness, withTZ, type FuWorld, type SeedOpts,
} from "../helpers/tahap6-followup";

describe("@tahap-6 follow-up API (B2): route status, jeda/opt-out, pengaturan, tim, teks", () => {
  const { mock } = useFuHarness();
  afterEach(() => { removeClock(); }); // makeSuperAdminSession memajukan jam (TOTP); kembalikan

  // ───────────────────────────── Alat bantu lokal ─────────────────────────────
  const T = () => recentLocalInstant(10, 0); // 10.00 WIB terbaru: FU-1 12.00 WIB (T+2 jam), FU-2 09.00 WIB esok hari (T+23 jam), keduanya di dalam jam kirim bawaan
  const world = (o: { flag?: boolean; teamReady?: boolean } = {}) => fuWorld({ mockGraph: mock, ...o });
  const seed = (w: FuWorld, o: SeedOpts = {}) => seedRepliedConversation(w, { triggerAt: T(), ...o });
  /** Percakapan berbalasan AI DENGAN jadwal aktif (memastikan jadwal lahir). */
  async function scheduled(w: FuWorld, o: SeedOpts = {}) {
    const s = await seed(w, o);
    expect(s.scheduleId, `seed tanpa jadwal (alasan: ${s.scheduleReason})`).toBeTruthy();
    return { s, id: s.scheduleId as string, conv: s.conversationId };
  }
  const st = (r: ApiResult): [number, string | null] => [r.status, (r.body?.error?.code as string | undefined) ?? null];
  const sorted = (a: string[]) => [...a].sort();
  const keys = (o: object) => sorted(Object.keys(o));
  const count = async (table: string, where = "true", params: unknown[] = []): Promise<number> => Number((await q(`select count(*)::int n from ${table} where ${where}`, params))[0].n);
  const auditCount = (): Promise<number> => count("audit_log", "action like 'follow_up%'");
  /** Keadaan seluruh tabel follow-up + audit follow-up: dua potret yang sama = tidak ada efek samping apa pun. */
  const snapshot = async () => ({
    settings: await count("follow_up_settings"), texts: await count("follow_up_text_versions"), teams: await count("follow_up_team_settings"), teamsEnabled: await count("follow_up_team_settings", "enabled"),
    controls: await count("follow_up_chat_controls"), schedules: await count("follow_up_schedules"), activeSchedules: await count("follow_up_schedules", "status = 'aktif'"), steps: await count("follow_up_steps"),
    activeSteps: await count("follow_up_steps", "status in ('terjadwal','diproses')"), fuMessages: await count("messages", "source = 'follow_up'"), audit: await auditCount(),
  });
  /** Super Admin dengan 2FA terdaftar. Jam dikembalikan oleh `afterEach`. */
  const superClient = async (): Promise<Client> => (await makeSuperAdminSession()).client;
  const plainClient = async (): Promise<Client> => loginFull(await makeUser({ name: "Tanpa peran (uji B2)" }));

  /** Token versi sembarang yang sah menurut skema (16 heks): dipakai hanya pada permintaan yang ditolak sebelum versi dinilai (lihat OPS). */
  const ANY_VERSION = "ffffffffffffffff";
  const P = {
    status: (c: string) => `/api/v1/conversations/${c}/follow-up`,
    pause: (c: string) => `/api/v1/conversations/${c}/follow-up/pause`,
    optout: (c: string) => `/api/v1/conversations/${c}/follow-up/opt-out`,
    settings: "/api/v1/follow-up/settings",
    teams: "/api/v1/follow-up/teams",
    texts: (t: string, step?: string | number) => `/api/v1/follow-up/teams/${t}/texts${step === undefined ? "" : `?step=${step}`}`,
    enabled: (t: string) => `/api/v1/follow-up/teams/${t}/enabled`,
  };
  /** Teks SAH (tanpa angka, tautan, nominal, tanggal, atau janji waktu); dipakai FU_TEXT_1/2 dan tiga teks ini. */
  const TXT = [
    "Halo Bapak/Ibu, kami ingin memastikan semua sudah jelas. Silakan balas bila ada pertanyaan. (CONTOH B2-1)",
    "Selamat siang. Apakah masih ada hal yang bisa kami bantu? Kami senang membantu. (CONTOH B2-2)",
    "Terima kasih telah menghubungi kami. Bila ada pertanyaan lain, silakan tulis di sini. (CONTOH B2-3)",
  ] as const;

  type Ids = { conv: string; team: string };
  type Op = { name: string; scope: "conv" | "manage"; method: "GET" | "PUT" | "PATCH" | "POST"; path: (x: Ids) => string; body?: unknown };
  /** Tabel operasi: SETIAP route (sembilan metode+path) dengan isi permintaan yang SAH menurut skema (404 bukan berasal dari validasi). */
  const OPS: Op[] = [
    { name: "GET /conversations/:id/follow-up", scope: "conv", method: "GET", path: (x) => P.status(x.conv) },
    { name: "PUT /conversations/:id/follow-up/pause", scope: "conv", method: "PUT", path: (x) => P.pause(x.conv), body: { paused: true } },
    { name: "PUT /conversations/:id/follow-up/opt-out", scope: "conv", method: "PUT", path: (x) => P.optout(x.conv), body: { optedOut: true } },
    { name: "GET /follow-up/settings", scope: "manage", method: "GET", path: () => P.settings },
    // DIUBAH (P115-1): body kini WAJIB memuat `expectedVersion` (tanpanya 400 VALIDATION_ERROR menutupi 403/404/401 yang diuji tabel ini). Token ini tidak pernah dinilai sebagai versi: setiap operasi tabel ini
    // ditolak SEBELUM layanan memeriksanya (flag, CSRF/Origin, sesi, izin); perilaku versi sungguhan diuji di tahap6-followup-pengaturan-konkurensi.test.ts.
    { name: "PATCH /follow-up/settings", scope: "manage", method: "PATCH", path: () => P.settings, body: { sendStartMinute: 420, expectedVersion: ANY_VERSION } },
    { name: "GET /follow-up/teams", scope: "manage", method: "GET", path: () => P.teams },
    { name: "GET /follow-up/teams/:id/texts", scope: "manage", method: "GET", path: (x) => P.texts(x.team, 1) },
    { name: "POST /follow-up/teams/:id/texts", scope: "manage", method: "POST", path: (x) => P.texts(x.team), body: { step: 1, body: TXT[0] } },
    { name: "PUT /follow-up/teams/:id/enabled", scope: "manage", method: "PUT", path: (x) => P.enabled(x.team), body: { enabled: false } },
  ];
  const run = (c: Client, op: Op, x: Ids, o: { csrf?: boolean; origin?: string | null } = {}) => c.request(op.method, op.path(x), op.body, o);
  const MANAGE_OPS = OPS.filter((o) => o.scope === "manage");
  const CONV_OPS = OPS.filter((o) => o.scope === "conv");

  // ═════════════════════════════ (a) Gerbang flag ═════════════════════════════
  describe("@tahap-6 B2 API: flag `follow_up` MATI ⇒ 404 FEATURE_DISABLED sebelum validasi dan izin; tanpa efek", () => {
    it("SEMBILAN operasi menjawab 404 FEATURE_DISABLED untuk pengelola, pengendali, tanpa chat.view, hanya chat.view, tanpa peran, dan Super Admin; id/body tak sah pun dijawab FEATURE_DISABLED; 0 baris/audit/Meta; flag menyala ⇒ izin/validasi yang menjawab", async () => {
      const w = await world({ flag: false });
      const s = await seed(w, { schedule: false }); // flag mati ⇒ memang tidak ada jadwal; percakapan ada untuk dijadikan sasaran
      const x: Ids = { conv: s.conversationId, team: w.teamA };
      const plain = await plainClient();
      const sa = await superClient();
      const actors: [string, Client][] = [
        ["pengelola (followup.manage + followup.control)", w.manager.client], ["pengendali (followup.control)", w.controller.client], ["pengendali tanpa chat.view", w.controlOnly.client],
        ["hanya chat.view", w.nobody.client], ["tanpa peran", plain], ["Super Admin", sa],
      ];
      const before = await snapshot();
      expect(before.teamsEnabled, "dunia uji: tim A dan K diaktifkan").toBe(2);
      for (const [who, c] of actors) for (const op of OPS) expect(st(await run(c, op, x)), `${op.name} / ${who}`).toEqual([404, "FEATURE_DISABLED"]);

      // gerbang flag mendahului validasi: id bukan UUID, body tak sah, kunci ekstra, langkah tak sah — tetap FEATURE_DISABLED
      const m = w.manager.client;
      const bad: [string, Promise<ApiResult>][] = [
        ["GET status id bukan UUID", m.get(P.status("bukan-uuid"))],
        ["PUT pause id bukan UUID + body kosong", m.put(P.pause("bukan-uuid"), {})],
        ["PUT opt-out body bertipe salah", m.put(P.optout(x.conv), { optedOut: "ya" })],
        ["PATCH settings kosong", m.patch(P.settings, {})],
        ["PATCH settings kunci ekstra", m.patch(P.settings, { timezone: "UTC" })],
        ["GET texts tanpa langkah + tim bukan UUID", m.get(P.texts("bukan-uuid"))],
        ["POST texts langkah 9 + isi kosong", m.post(P.texts(randomUUID()), { step: 9, body: "" })],
        ["PUT enabled body kosong", m.put(P.enabled(randomUUID()), {})],
      ];
      for (const [label, p] of bad) expect(st(await p), label).toEqual([404, "FEATURE_DISABLED"]);
      expect(await snapshot(), "tanpa efek samping: tabel follow-up dan audit follow-up tidak berubah").toEqual(before);
      expect(mock.calls, "tanpa panggilan Meta").toHaveLength(0);
      expect((await convOf(x.conv)).ai_status).toBe("aktif");

      // kontras: flag menyala ⇒ operasi yang SAMA dijawab izin/akses/validasi (bukan FEATURE_DISABLED), jadi 404 tadi memang berasal dari flag
      await enableFollowUp(true);
      for (const op of MANAGE_OPS) expect(st(await run(w.nobody.client, op, x)), `flag menyala: ${op.name} / hanya chat.view`).toEqual([403, "FORBIDDEN"]);
      expect(st(await plain.get(P.status(x.conv))), "tanpa peran: percakapan tidak terlihat").toEqual([404, "NOT_FOUND"]);
      expect(st(await m.get(P.status("bukan-uuid"))), "id tak sah kini dinilai validasi").toEqual([400, "VALIDATION_ERROR"]);
      expect(st(await m.put(P.optout(x.conv), { optedOut: "ya" })), "body tak sah kini dinilai validasi").toEqual([400, "VALIDATION_ERROR"]);
      expect(st(await m.get(P.texts(w.teamA))), "langkah tak sah kini dinilai layanan").toEqual([400, "FOLLOW_UP_STEP_INVALID"]);
      expect(await snapshot(), "penolakan izin/validasi pun tanpa efek").toEqual(before);
    });

    it("Super Admin tidak melewati gerbang: 404 selama flag mati; menyalakan flag lewat API membuka route; mematikan lagi mengembalikan 404 — pengaturan yang sudah tersimpan tidak berubah oleh penolakan", async () => {
      const w = await world({ flag: false });
      const sa = await superClient();
      expect(st(await sa.get(P.settings)), "Super Admin, flag mati").toEqual([404, "FEATURE_DISABLED"]);
      expect((await sa.put("/api/v1/feature-flags", { key: "follow_up", enabled: true })).status).toBe(200);
      const v0 = (await sa.get(P.settings)).body.settings.version as string; // DIUBAH (P115-1): PATCH butuh `expectedVersion` dari GET
      const on = await sa.patch(P.settings, { sendStartMinute: 420, expectedVersion: v0 });
      expect([on.status, on.body.sendStartMinute]).toEqual([200, 420]);
      expect(st(await sa.get(P.teams)), "Super Admin, flag menyala").toEqual([200, null]);
      expect((await sa.put("/api/v1/feature-flags", { key: "follow_up", enabled: false })).status).toBe(200);
      const mark = await auditCount();
      expect(st(await sa.patch(P.settings, { sendStartMinute: 600, expectedVersion: on.body.version })), "Super Admin, flag dimatikan lagi").toEqual([404, "FEATURE_DISABLED"]);
      expect(st(await sa.get(P.status(w.teamA))), "GET status juga").toEqual([404, "FEATURE_DISABLED"]);
      expect((await q("select send_start_minute from follow_up_settings where id = 1"))[0].send_start_minute, "penolakan tidak mengubah nilai tersimpan").toBe(420);
      expect(await auditCount(), "penolakan tanpa audit").toBe(mark);
    });
  });

  // ═════════════════════════════ (b) Izin ═════════════════════════════
  describe("@tahap-6 B2 API: izin diperiksa di server (kontrak inti #1)", () => {
    it("operasi pengelola (pengaturan, tim, teks, aktivasi) butuh `followup.manage` GLOBAL: pengendali, hanya chat.view, tanpa chat.view, dan followup.manage hanya SATU channel ⇒ 403 tanpa efek; pengelola dapat; deny per pengguna menang", async () => {
      const w = await world();
      const s = await seed(w, { schedule: false });
      const x: Ids = { conv: s.conversationId, team: w.teamB };
      const scoped = await grantedUser("Pengelola satu channel", [
        { permission: "followup.manage", channelIds: [w.chA.id] }, { permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] },
      ]);
      const before = await snapshot();
      const denied: [string, Client][] = [["pengendali (followup.control + chat.view)", w.controller.client], ["hanya chat.view", w.nobody.client], ["followup.control tanpa chat.view", w.controlOnly.client], ["followup.manage hanya satu channel", scoped.client]];
      for (const [who, c] of denied) for (const op of MANAGE_OPS) expect(st(await run(c, op, x)), `${op.name} / ${who}`).toEqual([403, "FORBIDDEN"]);
      expect(await snapshot(), "semua penolakan tanpa efek").toEqual(before);

      const m = w.manager.client;
      expect(st(await m.get(P.settings))).toEqual([200, null]);
      expect(st(await m.get(P.teams))).toEqual([200, null]);
      expect(st(await m.get(P.texts(w.teamA, 1)))).toEqual([200, null]);
      expect(st(await m.post(P.texts(w.teamB), { step: 1, body: TXT[0] }))).toEqual([201, null]);

      // penolakan spesifik pengguna MENGALAHKAN izin peran, berlaku segera pada permintaan berikutnya (tanpa login ulang)
      await addUserGrant(w.manager.user.id, { permission: "followup.manage", effect: "deny", scopeAll: true });
      for (const op of MANAGE_OPS) expect(st(await run(m, op, x)), `${op.name} / pengelola dengan deny`).toEqual([403, "FORBIDDEN"]);
      expect((await count("follow_up_text_versions", "team_id = $1", [w.teamB])), "hanya satu versi (dari POST sebelum deny)").toBe(1);
    });

    it("S-4 urutan pada route TULIS dikunci: flag → validasi tipe dasar → izin. PATCH settings oleh pengguna TANPA followup.manage: kunci ekstra ⇒ 400 VALIDATION_ERROR (skema dinilai sebelum izin; pola repo), body sah ⇒ 403 FORBIDDEN; flag mati ⇒ 404 FEATURE_DISABLED untuk keduanya; tanpa efek", async () => {
      const w = await world({ flag: false });
      const before = await snapshot();
      const actors: [string, Client][] = [["hanya chat.view", w.nobody.client], ["pengendali (followup.control, tanpa followup.manage)", w.controller.client]];
      const extra = { timezone: "UTC" }; // kunci di luar skema: `.strict()` menolaknya
      const valid = { sendStartMinute: 420, expectedVersion: ANY_VERSION }; // sah menurut skema (sejak P115-1 `expectedVersion` wajib): yang menjawab izin
      for (const [who, c] of actors) {
        expect(st(await c.patch(P.settings, extra)), `flag mati, kunci ekstra / ${who}`).toEqual([404, "FEATURE_DISABLED"]);
        expect(st(await c.patch(P.settings, valid)), `flag mati, body sah / ${who}`).toEqual([404, "FEATURE_DISABLED"]);
      }
      await enableFollowUp(true);
      for (const [who, c] of actors) {
        const bad = await c.patch(P.settings, extra);
        expect(st(bad), `flag menyala, kunci ekstra / ${who}: validasi tipe dasar mendahului izin`).toEqual([400, "VALIDATION_ERROR"]);
        expect(st(await c.patch(P.settings, valid)), `flag menyala, body sah / ${who}: izin`).toEqual([403, "FORBIDDEN"]);
      }
      expect(await snapshot(), "semua penolakan tanpa efek (0 baris pengaturan, 0 audit)").toEqual(before);
    });

    it("status percakapan = akses LIHAT (200 bagi pelihat; `can.control` mencerminkan followup.control); tidak terlihat ⇒ 404; jeda/opt-out: terlihat tanpa izin ⇒ 403, tidak terlihat ⇒ 404; followup.manage TIDAK membuka kendali chat", async () => {
      const w = await world();
      const convA = (await seed(w, { channel: "A", schedule: false })).conversationId;
      const convB = (await seed(w, { channel: "B", schedule: false })).conversationId;
      const plain = await plainClient();
      const manageOnly = await grantedUser("Pengelola tanpa kendali", [
        { permission: "followup.manage", scopeAll: true }, { permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] },
      ]);
      const before = await snapshot();
      const x: Ids = { conv: convA, team: w.teamA };
      // pelihat: terlihat
      for (const [who, c, control] of [["pengendali", w.controller.client, true], ["hanya chat.view", w.nobody.client, false], ["followup.manage tanpa followup.control", manageOnly.client, false]] as const) {
        const r = await c.get(P.status(convA));
        expect([r.status, r.body.can], `${who}: GET status`).toEqual([200, { control }]);
      }
      // tidak terlihat: 404 (keberadaan tidak dibocorkan)
      for (const [who, c] of [["followup.control tanpa chat.view", w.controlOnly.client], ["tanpa peran", plain], ["pengendali Admisi, percakapan Hotline", w.controller.client]] as const) {
        const conv = who.includes("Hotline") ? convB : convA;
        expect(st(await c.get(P.status(conv))), `${who}: GET status`).toEqual([404, "NOT_FOUND"]);
        for (const op of CONV_OPS.filter((o) => o.method === "PUT")) expect(st(await c.request("PUT", op.path({ conv, team: x.team }), op.body)), `${who}: ${op.name}`).toEqual([404, "NOT_FOUND"]);
      }
      // terlihat tetapi tanpa followup.control ⇒ 403
      for (const [who, c] of [["hanya chat.view", w.nobody.client], ["followup.manage tanpa followup.control", manageOnly.client]] as const) {
        for (const op of CONV_OPS.filter((o) => o.method === "PUT")) expect(st(await run(c, op, x)), `${who}: ${op.name}`).toEqual([403, "FORBIDDEN"]);
      }
      expect(await snapshot(), "semua penolakan tanpa efek (tanpa baris kendali, tanpa audit)").toEqual(before);
      expect(st(await w.controller.client.put(P.pause(convA), { paused: true }))).toEqual([200, null]); // pemegang followup.control + chat.view pada channel percakapan dapat
    });

    it("izin di channel LAIN tidak berlaku: followup.control hanya di Hotline ⇒ percakapan Admisi 403 (can.control false), percakapan Hotline berhasil (can.control true); pengendali Admisi ⇒ percakapan Hotline 404", async () => {
      const w = await world();
      const convA = (await seed(w, { channel: "A", schedule: false })).conversationId;
      const convB = (await seed(w, { channel: "B", schedule: false })).conversationId;
      const hotline = await grantedUser("Pengendali Hotline", [
        { permission: "followup.control", channelIds: [w.chB.id] }, { permission: "chat.view", channelIds: [w.chA.id, w.chB.id] }, { permission: "channel.view", channelIds: [w.chA.id, w.chB.id] },
      ]);
      expect((await hotline.client.get(P.status(convA))).body.can, "Admisi: terlihat, tanpa izin").toEqual({ control: false });
      expect((await hotline.client.get(P.status(convB))).body.can, "Hotline: izin ada").toEqual({ control: true });
      expect(st(await hotline.client.put(P.pause(convA), { paused: true })), "Hotline→Admisi pause").toEqual([403, "FORBIDDEN"]);
      expect(st(await hotline.client.put(P.optout(convA), { optedOut: true })), "Hotline→Admisi opt-out").toEqual([403, "FORBIDDEN"]);
      expect(await count("follow_up_chat_controls"), "penolakan tidak menulis baris kendali").toBe(0);
      expect(st(await hotline.client.put(P.pause(convB), { paused: true })), "di channel yang diizinkan berhasil").toEqual([200, null]);
      expect(st(await w.controller.client.put(P.pause(convA), { paused: true })), "pengendali Admisi di Admisi berhasil").toEqual([200, null]);
      expect((await q("select paused_by from follow_up_chat_controls where conversation_id = $1", [convB]))[0].paused_by).toBe(hotline.user.id);
    });

    it("percakapan Hotline yang DIALIHKAN ke tim anggota (kontrak #1): status dan kendali hanya untuk percakapan itu; percakapan Hotline lain tetap 404; anggota tanpa followup.control 403; deny di Hotline mengalahkan akses pengalihan", async () => {
      const w = await world();
      const convB = (await seed(w, { channel: "B", schedule: false })).conversationId;
      const convB2 = (await seed(w, { channel: "B", schedule: false })).conversationId;
      const member = await grantedUser("Anggota tim penerima", [{ permission: "followup.control", channelIds: [w.chA.id] }, { permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] }]);
      const viewer = await grantedUser("Anggota tim hanya melihat", [{ permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] }]);
      for (const u of [member, viewer]) await ownerQuery("insert into team_members(team_id, user_id) values($1,$2)", [w.teamA, u.user.id]);
      expect(st(await member.client.get(P.status(convB))), "sebelum alih: tidak terlihat").toEqual([404, "NOT_FOUND"]);
      expect(st(await member.client.put(P.pause(convB), { paused: true })), "sebelum alih: pause").toEqual([404, "NOT_FOUND"]);

      await transferConversation(await ctxOf(w.adminB), convB, { teamId: w.teamA, strayLead: true, note: "uji alih tim (CONTOH)", expectedVersion: 0 });
      const r = await member.client.get(P.status(convB));
      expect([r.status, r.body.can, r.body.team?.id], "setelah dialihkan ke tim anggota: status terbuka untuk percakapan itu").toEqual([200, { control: true }, w.teamA]);
      expect((await member.client.put(P.pause(convB), { paused: true })).body, "kendali terbuka").toEqual({ paused: true, changed: true, canceled: 0 });
      expect((await member.client.put(P.optout(convB), { optedOut: true })).body).toEqual({ optedOut: true, changed: true, canceled: 0 });
      expect((await q("select paused_by from follow_up_chat_controls where conversation_id = $1", [convB]))[0].paused_by).toBe(member.user.id);
      expect(st(await member.client.get(P.status(convB2))), "percakapan Hotline lain tidak ikut terbuka").toEqual([404, "NOT_FOUND"]);
      expect(st(await member.client.put(P.pause(convB2), { paused: true })), "pause percakapan lain").toEqual([404, "NOT_FOUND"]);
      expect(st(await member.client.put(P.optout(convB2), { optedOut: true })), "opt-out percakapan lain").toEqual([404, "NOT_FOUND"]);
      expect(await count("follow_up_chat_controls", "conversation_id = $1", [convB2])).toBe(0);
      const v = await viewer.client.get(P.status(convB));
      expect([v.status, v.body.can], "anggota tanpa izin: terlihat, tidak boleh").toEqual([200, { control: false }]);
      expect(st(await viewer.client.put(P.pause(convB), { paused: false })), "anggota tanpa izin").toEqual([403, "FORBIDDEN"]);

      await addUserGrant(member.user.id, { permission: "followup.control", effect: "deny", channelIds: [w.chB.id] });
      const d = await member.client.get(P.status(convB));
      expect([d.status, d.body.can], "deny di channel percakapan mengalahkan akses pengalihan (status tetap terlihat)").toEqual([200, { control: false }]);
      expect(st(await member.client.put(P.pause(convB), { paused: false })), "deny Hotline").toEqual([403, "FORBIDDEN"]);
      expect((await q("select paused_at from follow_up_chat_controls where conversation_id = $1", [convB]))[0].paused_at, "penolakan tidak melanjutkan jeda").toBeInstanceOf(Date);
    });

    it("Super Admin (flag menyala): semua route berjalan; `can.control` true", async () => {
      const w = await world();
      const conv = (await scheduled(w)).conv;
      const sa = await superClient();
      const r = await sa.get(P.status(conv));
      expect([r.status, r.body.can]).toEqual([200, { control: true }]);
      expect(st(await sa.get(P.settings))).toEqual([200, null]);
      expect(st(await sa.get(P.teams))).toEqual([200, null]);
      expect(st(await sa.get(P.texts(w.teamA, 2)))).toEqual([200, null]);
      expect((await sa.put(P.pause(conv), { paused: true })).body).toEqual({ paused: true, changed: true, canceled: 1 });
    });
  });

  // ═════════════════════════════ (c) Bentuk respons: status percakapan ═════════════════════════════
  describe("@tahap-6 B2 API: GET status percakapan — bentuk, label Indonesia, zona organisasi", () => {
    const VIEW_KEYS = ["can", "controls", "current", "history", "killStatus", "team", "timezone"]; // P115-3 (ADR-0051, PR R2): satu kunci baru `killStatus` (keterangan kill switch); maksud tes sama: hanya kunci yang dirancang
    const CONTROL_KEYS = ["optOutSource", "optedOut", "optedOutAt", "optedOutAtLabel", "paused", "pausedAt", "pausedAtLabel"];
    const SCHEDULE_KEYS = ["canceledAt", "canceledAtLabel", "cancelReason", "cancelReasonLabel", "createdAt", "createdAtLabel", "id", "status", "steps", "summary", "triggerAt", "triggerAtLabel"];
    const STEP_KEYS = ["dueAt", "dueAtLabel", "label", "reason", "reasonLabel", "sentAt", "sentAtLabel", "status", "step"];
    const WIB_DATE = String.raw`\d{1,2} (?:Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agu|Sep|Okt|Nov|Des) \d{4}`;
    const get = async (c: Client, conv: string) => {
      const r = await c.get(P.status(conv));
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body;
    };

    it("percakapan TANPA jadwal: current null, history kosong, kendali bawaan, tim siap, can.control, zona; kunci persis kontrak; tim Hotline belum siap menyebut masalahnya; tanpa tim ⇒ team null", async () => {
      const w = await world();
      const convA = (await seed(w, { schedule: false })).conversationId;
      const b = await get(w.controller.client, convA);
      expect(keys(b)).toEqual(VIEW_KEYS);
      expect(keys(b.controls)).toEqual(sorted(CONTROL_KEYS));
      expect(b).toEqual({
        controls: { paused: false, pausedAt: null, pausedAtLabel: null, optedOut: false, optedOutAt: null, optedOutAtLabel: null, optOutSource: null },
        team: { id: w.teamA, name: "Tim Admisi", enabled: true, ready: true, problem: null },
        current: null, history: [], can: { control: true }, timezone: "Asia/Jakarta",
        killStatus: { state: "tidak_menyala", levels: [], levelLabels: [], label: KILL_CLEAR_LABEL }, // P115-3 (PR R2): dunia uji tanpa kill switch menyala ⇒ "tidak_menyala"; teks literalnya dipatok terpisah di tahap6-followup-kill-units.test.ts (U1)
      });
      // Hotline: tim belum diaktifkan/tanpa teks (dunia uji hanya menyiapkan tim A dan K)
      const convB = (await seed(w, { channel: "B", schedule: false })).conversationId;
      const hb = await get(await w.login(w.adminB), convB);
      expect(hb.team).toEqual({ id: w.teamB, name: "Tim Hotline", enabled: false, ready: false, problem: "Follow-up belum diaktifkan untuk tim ini." });
      expect(hb.can, "adminB tanpa izin follow-up").toEqual({ control: false });
      // percakapan tanpa tim
      const noTeam = (await seed(w, { team: null, schedule: false })).conversationId;
      expect((await get(w.nobody.client, noTeam)).team).toBeNull();
    });

    it("jadwal AKTIF: dua langkah terjadwal dengan jam WIB benar (FU-1 12.00, FU-2 09.00 esok hari), kalimat langkah dan ringkasan Indonesia, kunci persis kontrak, ISO UTC cocok dengan basis data", async () => {
      const w = await world();
      const { s, id, conv } = await scheduled(w);
      const steps = await stepsOf(id);
      expect([jakartaHM(dueOf(steps, 1)), jakartaHM(dueOf(steps, 2))], "prasyarat: rencana B1").toEqual(["12:00", "09:00"]);
      const b = await get(w.nobody.client, conv);
      const cur = b.current;
      expect(keys(cur)).toEqual(sorted(SCHEDULE_KEYS));
      expect(cur).toMatchObject({ id, status: "aktif", cancelReason: null, cancelReasonLabel: null, canceledAt: null, canceledAtLabel: null, triggerAt: s.triggerAt.toISOString(), createdAt: s.scheduleNow.toISOString() });
      expect(cur.triggerAtLabel).toMatch(new RegExp(`^${WIB_DATE}, 10\\.00 WIB$`));
      expect(cur.createdAtLabel).toMatch(new RegExp(`^${WIB_DATE}, 10\\.00 WIB$`)); // 30 detik sesudah T: menit yang sama
      expect(cur.summary).toMatch(new RegExp(`^Aktif: FU-1 12\\.00 WIB, FU-2 \\d{1,2} (?:Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agu|Sep|Okt|Nov|Des) 09\\.00 WIB$`));
      expect(cur.steps.map((x: { step: number }) => x.step)).toEqual([1, 2]);
      for (const [i, step] of cur.steps.entries()) {
        const due = dueOf(steps, (i + 1) as 1 | 2);
        expect(keys(step), `langkah ${i + 1}`).toEqual(sorted(STEP_KEYS));
        expect(step).toMatchObject({ step: i + 1, status: "terjadwal", dueAt: due.toISOString(), sentAt: null, sentAtLabel: null, reason: null, reasonLabel: null });
        expect(step.dueAtLabel).toMatch(new RegExp(`^${WIB_DATE}, ${i === 0 ? "12" : "09"}\\.00 WIB$`));
        expect(step.label).toBe(`FU-${i + 1} terjadwal ${step.dueAtLabel}`);
      }
      expect(b.history).toEqual([]);
      expect(b.team).toMatchObject({ id: w.teamA, ready: true });
    });

    it("langkah DILEWATI sejak perencanaan (FU-1 offset 22 jam ⇒ jarak ke FU-2 < 3 jam): dueAt null, alasan dan kalimat Indonesia, ringkasan 'FU-1 dilewati'", async () => {
      const w = await world();
      await setFuSettings({ fu1OffsetMinutes: 1320 }); // sebelum seed: rencana dihitung dari pengaturan saat jadwal dibuat
      const { conv } = await scheduled(w);
      const [s1, s2] = (await get(w.controller.client, conv)).current.steps;
      expect(s1).toEqual({
        step: 1, status: "dilewati", dueAt: null, dueAtLabel: null, sentAt: null, sentAtLabel: null,
        reason: "jarak_kurang_dari_3_jam", reasonLabel: "Jarak ke FU-2 kurang dari 3 jam", label: "FU-1 dilewati: Jarak ke FU-2 kurang dari 3 jam",
      });
      expect(s2).toMatchObject({ step: 2, status: "terjadwal", reason: null });
      expect((await get(w.controller.client, conv)).current.summary).toMatch(/^Aktif: FU-1 dilewati, FU-2 \d{1,2} [A-Z][a-z]{2} 09\.00 WIB$/);
    });

    it("jadwal BATAL oleh berbagai alasan: kode, label Indonesia, kalimat langkah, ringkasan, waktu batal; detail kill switch tanpa id mentah", async () => {
      const w = await world();
      const table: { reason: string; code: string; label: string; idLeak?: (w: FuWorld, conv: string) => string[] }[] = [
        { reason: "pelanggan_membalas", code: "pelanggan_membalas", label: "Pelanggan membalas" },
        { reason: "ai_off:eskalasi", code: "ai_off:eskalasi", label: "AI dimatikan (eskalasi)" },
        { reason: "ai_off:admin_membalas", code: "ai_off:admin_membalas", label: "AI dimatikan (admin membalas)" },
        { reason: "kill_switch:global", code: "kill_switch:global", label: "Kill switch menyala (global)" },
        { reason: "kill_switch:channel:CHANNEL_ID", code: "kill_switch:channel", label: "Kill switch menyala (channel)", idLeak: (ww) => [ww.chA.id] },
        { reason: "kill_switch:chat:CHAT_ID", code: "kill_switch:chat", label: "Kill switch menyala (chat ini)", idLeak: (_ww, conv) => [conv] },
        { reason: "kill_switch:feature:follow_up", code: "kill_switch:fitur", label: "Kill switch menyala (fitur follow-up)" },
        { reason: "kill_switch:pemeriksaan_gagal", code: "kill_switch:pemeriksaan_gagal", label: "Pemeriksaan kill switch gagal (dihentikan demi keamanan)" }, // S-1: jalur fail-closed, BUKAN kill switch menyala ⇒ tanpa kata "menyala"
        { reason: "opt_out", code: "opt_out", label: "Opt-out follow-up (pelanggan atau admin)" }, // S-2: label netral; opt-out MANUAL admin (tes (h)) dan pelanggan memakai kode yang sama
        { reason: "jeda_chat", code: "jeda_chat", label: "Follow-up dijeda untuk chat ini" },
        { reason: "admin_membalas", code: "admin_membalas", label: "Admin membalas" },
        { reason: "dialihkan_tim", code: "dialihkan_tim", label: "Percakapan dialihkan ke tim lain" },
        { reason: "tim_dinonaktifkan", code: "tim_dinonaktifkan", label: "Follow-up tim dinonaktifkan" },
        { reason: "perlu_ditinjau", code: "perlu_ditinjau", label: "Percakapan ditandai perlu ditinjau" },
      ];
      for (const t of table) {
        const { conv } = await scheduled(w);
        const raw = t.reason.replace("CHANNEL_ID", w.chA.id).replace("CHAT_ID", conv);
        expect((await cancelFollowUps(getDb(), conv, raw as never)).canceled, t.reason).toBe(1);
        const body = await get(w.controller.client, conv);
        const cur = body.current;
        expect(cur, t.reason).toMatchObject({ status: "batal", cancelReason: t.code, cancelReasonLabel: t.label, summary: `Dibatalkan karena: ${t.label}` });
        expect(cur.canceledAt, t.reason).toEqual(expect.any(String));
        expect(cur.canceledAtLabel, t.reason).toMatch(new RegExp(`^${WIB_DATE}, \\d{2}\\.\\d{2} WIB$`));
        expect(cur.steps.map((x: { step: number; status: string; reason: string }) => [x.step, x.status, x.reason]), t.reason).toEqual([[1, "batal", t.code], [2, "batal", t.code]]);
        expect(cur.steps.map((x: { label: string }) => x.label), t.reason).toEqual([`FU-1 dibatalkan: ${t.label}`, `FU-2 dibatalkan: ${t.label}`]);
        for (const id of t.idLeak?.(w, conv) ?? []) expect(JSON.stringify(body), `${t.reason}: id mentah`).not.toContain(id);
        expect(JSON.stringify(body), `${t.reason}: tanpa CHANNEL_ID/CHAT_ID`).not.toMatch(/CHANNEL_ID|CHAT_ID/);
      }
    });

    it("langkah GAGAL/BELUM PASTI: label netral, tidak ada teks galat kirim (kolom alasan berisi teks galat di basis data)", async () => {
      const w = await world();
      const { id, conv } = await scheduled(w);
      await ownerQuery("update follow_up_steps set status = 'gagal', reason = $2 where schedule_id = $1 and step = 1", [id, "galat:SENTINEL-GALAT-MENTAH-ABC"]);
      await ownerQuery("update follow_up_steps set status = 'belum_pasti', reason = $2 where schedule_id = $1 and step = 2", [id, "jendela_layanan"]);
      const body = await get(w.controller.client, conv);
      const [s1, s2] = body.current.steps;
      expect(s1).toMatchObject({ status: "gagal", reason: "gagal", reasonLabel: "Gagal terkirim", label: "FU-1 gagal terkirim" });
      expect(s2).toMatchObject({ status: "belum_pasti", reason: "belum_pasti", reasonLabel: "Hasil tidak pasti (jangan dikirim ulang; periksa di Meta)", label: "FU-2 hasil tidak pasti (jangan dikirim ulang; periksa di Meta)" });
      expect(body.current.summary).toBe("Aktif: FU-1 gagal, FU-2 tidak pasti");
      const json = JSON.stringify(body);
      for (const s of ["SENTINEL-GALAT-MENTAH-ABC", "galat:", "jendela_layanan"]) expect(json, s).not.toContain(s);
    });

    it("riwayat: paling banyak 5 jadwal sebelumnya (terbaru dulu, tanpa `current`) dari 7 giliran; tanpa jadwal aktif ⇒ `current` = jadwal terakhir dan riwayat tanpa duplikat", async () => {
      const w = await world();
      const t0 = T(); // satu nilai untuk semua giliran (jam nyata terus berjalan)
      const base = await scheduled(w, { triggerAt: t0 });
      const ids = [base.id];
      for (let i = 1; i < 7; i++) {
        const next = await seed(w, { conversationId: base.conv, triggerAt: addMin(t0, 10 * i) });
        expect(next.scheduleId, `giliran ${i + 1}`).toBeTruthy();
        ids.push(next.scheduleId as string);
      }
      const b = await get(w.controller.client, base.conv);
      expect(b.current).toMatchObject({ id: ids[6], status: "aktif" });
      expect(b.history.map((h: { id: string }) => h.id), "lima sebelumnya, terbaru dulu").toEqual([ids[5], ids[4], ids[3], ids[2], ids[1]]);
      expect(b.history.map((h: { status: string; cancelReason: string }) => [h.status, h.cancelReason])).toEqual(Array.from({ length: 5 }, () => ["batal", "digantikan"]));
      expect(b.history[0].summary).toBe("Dibatalkan karena: Digantikan jadwal yang lebih baru");
      expect(JSON.stringify(b)).not.toContain(ids[0]!); // jadwal tertua (giliran 1) di luar batas

      // tanpa jadwal aktif: yang terakhir menjadi `current`
      expect((await cancelFollowUps(getDb(), base.conv, "jeda_chat")).canceled).toBe(1);
      const c = await get(w.controller.client, base.conv);
      expect(c.current).toMatchObject({ id: ids[6], status: "batal", cancelReason: "jeda_chat", cancelReasonLabel: "Follow-up dijeda untuk chat ini" });
      expect(c.history.map((h: { id: string }) => h.id)).toEqual([ids[5], ids[4], ids[3], ids[2], ids[1]]);
    });

    it("zona waktu mengikuti organisasi dan TIDAK bergantung pada zona proses: Asia/Makassar ⇒ 'WITA' (+1 jam); label dan seluruh badan respons identik pada TZ proses berbeda", async () => {
      const w = await world();
      const { conv } = await scheduled(w);
      const base = await get(w.controller.client, conv);
      for (const tz of ["America/Los_Angeles", "Pacific/Kiritimati", "Asia/Tokyo"]) {
        expect(await withTZ(tz, () => get(w.controller.client, conv)), `TZ proses ${tz}`).toEqual(base);
      }
      expect(base.current.steps[0].dueAtLabel).toMatch(/12\.00 WIB$/);
      await setOrgTimezone("Asia/Makassar");
      const mk = await get(w.controller.client, conv);
      expect(mk.timezone).toBe("Asia/Makassar");
      expect(mk.current.steps[0].dueAtLabel).toMatch(new RegExp(`^${WIB_DATE}, 13\\.00 WITA$`)); // instan yang sama (ISO tidak berubah), label zona baru
      expect(mk.current.steps[0].dueAt).toBe(base.current.steps[0].dueAt);
      expect(mk.current.summary).toMatch(/^Aktif: FU-1 13\.00 WITA, FU-2 .* 10\.00 WITA$/);
    });

    it("DATA MINIMUM: respons status tidak memuat isi pesan pelanggan, jawaban AI, nomor pelanggan, nama kontak, id mentah pesan, maupun rahasia; hanya kunci yang dirancang", async () => {
      const w = await world();
      const SENT = "SENTINEL-ISI-PESAN-PELANGGAN-QWERTY";
      const s = await seed(w, { text: SENT });
      expect(s.scheduleId).toBeTruthy();
      const body = await get(w.controller.client, s.conversationId);
      const json = JSON.stringify(body);
      for (const needle of [SENT, "jawaban otomatis", s.customerId, s.customerId.slice(-8), "Peserta Uji", s.triggerMessageId, s.replyMessageId, "wamid"]) expect(json, `memuat ${needle}`).not.toContain(needle);
      expect(leaked(body), "tanpa rahasia").toEqual([]);
      expect(keys(body)).toEqual(VIEW_KEYS);
    });
  });

  // ═════════════════════════════ (h) Alur jeda/opt-out lewat HTTP ═════════════════════════════
  describe("@tahap-6 B2 API: PUT pause dan PUT opt-out — alur, idempotensi, audit", () => {
    it("jeda: PUT pause ⇒ status Dijeda + jadwal aktif batal `jeda_chat`; ulang idempoten (tanpa audit ganda); lanjutkan ⇒ tidak menghidupkan jadwal yang batal; audit oleh pelaku TANPA isi chat; bacaan tidak menulis audit", async () => {
      const w = await world();
      const { conv, id } = await scheduled(w);
      const c = w.controller.client;
      const audit0 = await auditCount();
      expect((await c.get(P.status(conv))).body.controls.paused).toBe(false);
      expect(await auditCount(), "bacaan tidak menulis audit").toBe(audit0);

      const r1 = await c.put(P.pause(conv), { paused: true });
      expect([r1.status, r1.body], JSON.stringify(r1.body)).toEqual([200, { paused: true, changed: true, canceled: 1 }]);
      const s1 = (await c.get(P.status(conv))).body;
      expect(s1.controls).toMatchObject({ paused: true, optedOut: false, optOutSource: null });
      expect(s1.controls.pausedAt).toEqual(expect.any(String));
      expect(s1.controls.pausedAtLabel).toMatch(/ WIB$/);
      expect(s1.current).toMatchObject({ id, status: "batal", cancelReason: "jeda_chat", cancelReasonLabel: "Follow-up dijeda untuk chat ini", summary: "Dibatalkan karena: Follow-up dijeda untuk chat ini" });

      const r2 = await c.put(P.pause(conv), { paused: true });
      expect(r2.body, "idempoten").toEqual({ paused: true, changed: false, canceled: 0 });
      expect(await auditOf("follow_up.paused", conv), "satu audit jeda").toHaveLength(1);
      expect((await auditOf("follow_up.paused", conv))[0]).toMatchObject({ actor_label: w.controller.user.email, result: "success", metadata: { conversationId: conv, channelId: w.chA.id } });
      const cancels = await auditOf("follow_up.cancelled", id);
      expect(cancels, "satu audit pembatalan jadwal").toHaveLength(1);
      expect(cancels[0]).toMatchObject({ actor_label: w.controller.user.email, metadata: { reason: "jeda_chat", reasonBase: "jeda_chat", stepsCanceled: 2 } });

      const r3 = await c.put(P.pause(conv), { paused: false });
      expect(r3.body).toEqual({ paused: false, changed: true, canceled: 0 });
      const s3 = (await c.get(P.status(conv))).body;
      expect(s3.controls).toMatchObject({ paused: false, pausedAt: null, pausedAtLabel: null });
      expect(s3.current, "melanjutkan TIDAK menghidupkan jadwal yang batal").toMatchObject({ id, status: "batal", cancelReason: "jeda_chat" });
      expect(await auditOf("follow_up.resumed", conv)).toHaveLength(1);
      expect((await c.put(P.pause(conv), { paused: false })).body, "idempoten").toEqual({ paused: false, changed: false, canceled: 0 });
      expect(await auditOf("follow_up.resumed", conv)).toHaveLength(1);
      expect(await auditHasNoChatText([FU_TEXT_1, FU_TEXT_2, "jawaban otomatis", "Halo, saya ingin bertanya"]), "audit tanpa isi chat/teks FU").toBe(true);
    });

    it("opt-out admin: PUT opt-out ⇒ `optedOut` + sumber `admin` + jadwal batal `opt_out` (label netral pelanggan-atau-admin, S-2); ulang idempoten; cabut ⇒ opt-out hilang tetapi jadwal lama tidak hidup lagi; audit di tiap perubahan, tanpa isi chat", async () => {
      const w = await world();
      const { conv, id } = await scheduled(w);
      const c = w.controller.client;
      const r1 = await c.put(P.optout(conv), { optedOut: true });
      expect([r1.status, r1.body], JSON.stringify(r1.body)).toEqual([200, { optedOut: true, changed: true, canceled: 1 }]);
      const s1 = (await c.get(P.status(conv))).body;
      expect(s1.controls).toMatchObject({ optedOut: true, optOutSource: "admin", paused: false });
      expect(s1.controls.optedOutAt).toEqual(expect.any(String));
      expect(s1.controls.optedOutAtLabel).toMatch(/ WIB$/);
      expect(s1.current).toMatchObject({ id, status: "batal", cancelReason: "opt_out", cancelReasonLabel: "Opt-out follow-up (pelanggan atau admin)" });
      expect((await c.put(P.optout(conv), { optedOut: true })).body, "idempoten").toEqual({ optedOut: true, changed: false, canceled: 0 });
      expect(await auditOf("follow_up.opt_out_set", conv)).toHaveLength(1);
      expect((await auditOf("follow_up.opt_out_set", conv))[0]).toMatchObject({ actor_label: w.controller.user.email, metadata: { conversationId: conv, channelId: w.chA.id, source: "admin" } });

      const r3 = await c.put(P.optout(conv), { optedOut: false });
      expect(r3.body).toEqual({ optedOut: false, changed: true, canceled: 0 });
      const s3 = (await c.get(P.status(conv))).body;
      expect(s3.controls).toMatchObject({ optedOut: false, optedOutAt: null, optedOutAtLabel: null, optOutSource: null });
      expect(s3.current, "mencabut opt-out TIDAK menghidupkan jadwal yang batal").toMatchObject({ id, status: "batal", cancelReason: "opt_out" });
      expect((await auditOf("follow_up.opt_out_revoked", conv))[0]).toMatchObject({ metadata: { previousSource: "admin" } });
      expect((await c.put(P.optout(conv), { optedOut: false })).body, "idempoten").toEqual({ optedOut: false, changed: false, canceled: 0 });
      expect(await auditOf("follow_up.opt_out_revoked", conv)).toHaveLength(1);
      expect(await auditHasNoChatText([FU_TEXT_1, FU_TEXT_2, "jawaban otomatis", "Halo, saya ingin bertanya"])).toBe(true);
    });

    it("opt-out PELANGGAN (pesan 'stop' lewat webhook): status menampilkan sumber `pelanggan`, jadwal batal `opt_out`; admin dapat mencabutnya lewat HTTP", async () => {
      const w = await world();
      const { s, conv, id } = await scheduled(w);
      await customerWebhook(w, { text: "stop", from: s.customerId });
      const c = w.controller.client;
      const b = (await c.get(P.status(conv))).body;
      expect(b.controls).toMatchObject({ optedOut: true, optOutSource: "pelanggan" });
      expect(b.current).toMatchObject({ id, status: "batal", cancelReason: "opt_out", cancelReasonLabel: "Opt-out follow-up (pelanggan atau admin)" }); // label yang sama dengan opt-out admin (S-2)
      expect(JSON.stringify(b), "frasa/isi pesan pelanggan tidak ikut").not.toContain("stop");
      expect((await c.put(P.optout(conv), { optedOut: false })).body).toEqual({ optedOut: false, changed: true, canceled: 0 });
      expect((await c.get(P.status(conv))).body.controls).toMatchObject({ optedOut: false, optOutSource: null });
    });

    it("validasi PUT: body kosong/bertipe salah/kunci ekstra ⇒ 400 VALIDATION_ERROR; id bukan UUID ⇒ 400; UUID tak dikenal ⇒ 404; tanpa efek", async () => {
      const w = await world();
      const { conv } = await scheduled(w);
      const c = w.controller.client;
      const before = await snapshot();
      for (const [path, bodies] of [[P.pause(conv), [{}, { paused: "ya" }, { paused: true, ekstra: 1 }, { optedOut: true }, null]], [P.optout(conv), [{}, { optedOut: 1 }, { optedOut: false, ekstra: "x" }, { paused: true }, []]]] as const) {
        for (const body of bodies) expect(st(await c.put(path, body as unknown)), `${path} ${JSON.stringify(body)}`).toEqual([400, "VALIDATION_ERROR"]);
      }
      expect(st(await c.put(P.pause("bukan-uuid"), { paused: true }))).toEqual([400, "VALIDATION_ERROR"]);
      expect(st(await c.put(P.optout("bukan-uuid"), { optedOut: true }))).toEqual([400, "VALIDATION_ERROR"]);
      expect(st(await c.get(P.status("bukan-uuid")))).toEqual([400, "VALIDATION_ERROR"]);
      expect(st(await c.put(P.pause(randomUUID()), { paused: true }))).toEqual([404, "NOT_FOUND"]);
      expect(st(await c.put(P.optout(randomUUID()), { optedOut: true }))).toEqual([404, "NOT_FOUND"]);
      expect(st(await c.get(P.status(randomUUID())))).toEqual([404, "NOT_FOUND"]);
      expect(await snapshot(), "tanpa efek").toEqual(before);
    });
  });

  // ═════════════════════════════ Pengaturan ═════════════════════════════
  describe("@tahap-6 B2 API: pengaturan (GET/PATCH /follow-up/settings)", () => {
    const DEFAULT_PHRASES = [...DEFAULT_SETTINGS.optOutPhrases];
    it("GET: bentuk persis kontrak; pengaturan = bawaan (480/1290/120 + 11 frasa + zona organisasi); batas; nilai tetap bertanda ASUMSI; zona organisasi mengikuti org_settings", async () => {
      const w = await world();
      const m = w.manager.client;
      const r = await m.get(P.settings);
      expect(r.status).toBe(200);
      expect(keys(r.body)).toEqual(["defaults", "fixed", "limits", "settings"]);
      const defaults = { sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: DEFAULT_PHRASES, timezone: "Asia/Jakarta" };
      // DIUBAH (P115-1): `settings` kini memuat `version` (token konkurensi 16 heks = `settingsVersion` nilai berlaku); `defaults` tidak.
      expect(r.body.settings).toEqual({ ...defaults, version: settingsVersion(defaults) });
      expect(r.body.settings.version).toMatch(/^[0-9a-f]{16}$/);
      expect(r.body.defaults).toEqual(defaults);
      expect(r.body.settings.optOutPhrases).toHaveLength(11);
      expect(r.body.limits).toEqual({ startMin: 0, startMax: 1439, endMin: 1, endMax: 1440, fu1Min: 15, fu1Max: 1320, phrasesMin: 1, phrasesMax: 30, phraseLenMin: 2, phraseLenMax: 40 });
      expect(r.body.fixed).toEqual({ marginMinutes: { value: 5, assumption: true }, lateToleranceMinutes: { value: 60, assumption: true } });
      expect(await count("follow_up_settings"), "membaca tidak membuat baris").toBe(0);
      await setOrgTimezone("Asia/Makassar");
      const r2 = await m.get(P.settings);
      expect([r2.body.settings.timezone, r2.body.defaults.timezone], "pengaturan mengikuti zona organisasi; bawaan tetap").toEqual(["Asia/Makassar", "Asia/Jakarta"]);
    });

    it("PATCH: patch parsial ⇒ nilai berlaku; GET mencerminkan; audit before/after/changed oleh pelaku; patch tanpa perubahan tidak mengaudit; frasa disimpan ternormalisasi (huruf kecil)", async () => {
      const w = await world();
      const m = w.manager.client;
      const audit0 = await auditCount();
      const updated0 = (await auditOf("follow_up_settings.updated")).length; // audit_log append-only dan TIDAK direset antar tes: dibandingkan sebagai selisih
      let version = (await m.get(P.settings)).body.settings.version as string; // DIUBAH (P115-1): setiap PATCH membawa `expectedVersion` dari tampilan terakhir
      const p1 = await m.patch(P.settings, { sendStartMinute: 420, fu1OffsetMinutes: 90, expectedVersion: version });
      expect(p1.status, JSON.stringify(p1.body)).toBe(200);
      const after1 = { sendStartMinute: 420, sendEndMinute: 1290, fu1OffsetMinutes: 90, optOutPhrases: DEFAULT_PHRASES, timezone: "Asia/Jakarta" };
      expect(p1.body, "respons PATCH datar: nilai berlaku + `version` baru").toEqual({ ...after1, version: settingsVersion(after1) });
      expect(p1.body.version, "nilai berubah ⇒ versi berubah").not.toBe(version);
      version = p1.body.version;
      const g = (await m.get(P.settings)).body;
      expect(g.settings).toEqual(p1.body);
      expect(g.defaults, "bawaan tidak ikut berubah").toMatchObject({ sendStartMinute: 480, fu1OffsetMinutes: 120 });
      const rows = (await auditOf("follow_up_settings.updated")).slice(updated0);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ actor_label: w.manager.user.email, result: "success", metadata: { changed: ["sendStartMinute", "fu1OffsetMinutes"], before: { sendStartMinute: 480, fu1OffsetMinutes: 120 }, after: { sendStartMinute: 420, fu1OffsetMinutes: 90 } } });
      expect((await q("select updated_by from follow_up_settings where id = 1"))[0].updated_by).toBe(w.manager.user.id);

      const same = await m.patch(P.settings, { sendStartMinute: 420, expectedVersion: version });
      expect([same.status, same.body.version], "tanpa perubahan nyata: 200 dan versi tetap").toEqual([200, version]);
      expect((await auditOf("follow_up_settings.updated")).length - updated0, "tanpa audit baru").toBe(1);

      // DIUBAH (P115-2): daftar baru ini menghapus frasa bawaan, jadi penghapusan harus diakui; isi hasil tetap sama.
      const p3 = await m.patch(P.settings, { optOutPhrases: ["Stop", "BERHENTI kirim", "udahan saja"], expectedVersion: version, acknowledgeRemovedDefaults: DEFAULT_PHRASES });
      expect(p3.status, JSON.stringify(p3.body)).toBe(200);
      expect(p3.body.optOutPhrases).toEqual(["stop", "berhenti kirim", "udahan saja"]);
      expect(await auditCount()).toBe(audit0 + 2);
    });

    it("PATCH tak sah: patch kosong, rentang, mulai ≥ akhir, bukan bilangan bulat, daftar frasa tak sah ⇒ 400 FOLLOW_UP_SETTINGS_INVALID dengan SEMUA masalah; tipe salah/kunci ekstra (timezone) ⇒ 400 VALIDATION_ERROR; tanpa efek", async () => {
      const w = await world();
      const m = w.manager.client;
      const version = (await m.get(P.settings)).body.settings.version as string; // DIUBAH (P115-1): tanpa `expectedVersion` yang sah, 400 VALIDATION_ERROR akan menutupi 400 FOLLOW_UP_SETTINGS_INVALID yang diuji
      const before = await snapshot();
      const invalid: [string, unknown][] = [
        ["kosong", {}],
        ["jam mulai di luar rentang", { sendStartMinute: 1500 }],
        ["jam akhir di luar rentang", { sendEndMinute: 1441 }],
        ["mulai ≥ akhir", { sendStartMinute: 600, sendEndMinute: 540 }],
        ["rentang terlalu pendek", { sendStartMinute: 600, sendEndMinute: 604 }],
        ["FU-1 di bawah batas", { fu1OffsetMinutes: 5 }],
        ["FU-1 di atas batas", { fu1OffsetMinutes: 1321 }],
        ["FU-1 bukan bilangan bulat", { fu1OffsetMinutes: 90.5 }],
        ["frasa: daftar kosong", { optOutPhrases: [] }],
        ["frasa: terlalu pendek", { optOutPhrases: ["x"] }],
        ["frasa: kembar", { optOutPhrases: ["stop", "STOP"] }],
        ["frasa: hanya tanda baca (kosong setelah normalisasi)", { optOutPhrases: ["!!!"] }],
        ["frasa: lebih dari 40 karakter", { optOutPhrases: ["a".repeat(41)] }],
        ["frasa: lebih dari 30 frasa", { optOutPhrases: Array.from({ length: 31 }, (_, i) => `frasa nomor ${i}`) }],
        ["frasa: tidak ada yang sah, banyak masalah", { sendStartMinute: 1500, fu1OffsetMinutes: 1, optOutPhrases: ["x"] }],
      ];
      for (const [label, body] of invalid) {
        const r = await m.patch(P.settings, { ...(body as object), expectedVersion: version });
        expect(st(r), label).toEqual([400, "FOLLOW_UP_SETTINGS_INVALID"]);
        expect(r.body.error.details.problems, label).toEqual(expect.arrayContaining([expect.any(String)]));
      }
      const many = await m.patch(P.settings, { sendStartMinute: 1500, fu1OffsetMinutes: 1, optOutPhrases: ["x"], expectedVersion: version });
      expect(many.body.error.details.problems.length, "semua masalah sekaligus").toBeGreaterThanOrEqual(3);
      for (const [label, body] of [["timezone (kunci ekstra)", { timezone: "UTC" }], ["kunci tak dikenal", { sendStartMinute: 420, ekstra: 1 }], ["angka bertipe teks", { sendStartMinute: "420" }], ["frasa bukan daftar", { optOutPhrases: "stop" }], ["frasa bukan teks", { optOutPhrases: [1] }], ["null", { sendStartMinute: null }]] as [string, unknown][]) {
        expect(st(await m.patch(P.settings, { ...(body as object), expectedVersion: version })), label).toEqual([400, "VALIDATION_ERROR"]);
      }
      expect(await snapshot(), "tanpa efek (0 baris pengaturan, 0 audit)").toEqual(before);
    });
  });

  // ═════════════════════════════ Tim dan teks ═════════════════════════════
  describe("@tahap-6 B2 API: tim (GET /follow-up/teams), teks (GET/POST …/texts), aktivasi (PUT …/enabled)", () => {
    const TEAM_KEYS = ["active", "enabled", "name", "problem", "ready", "teamId", "textProblems", "texts"];
    const TEXT_KEYS = ["body", "createdAt", "createdAtLabel", "id", "versionNo"];

    it("GET teams: semua tim (aktif dulu, urut nama), kesiapan, teks aktif LENGKAP dengan versi dan label waktu, masalah per langkah; kunci persis kontrak", async () => {
      const w = await world();
      const arsip = await makeTeam("Tim Arsip (uji)", { active: false });
      const r = await w.manager.client.get(P.teams);
      expect(r.status).toBe(200);
      expect(keys(r.body)).toEqual(["items"]);
      const items = r.body.items as { teamId: string; name: string; active: boolean; enabled: boolean; ready: boolean; problem: string | null; texts: Record<string, { id: string; versionNo: number; body: string; createdAt: string; createdAtLabel: string } | null>; textProblems: Record<string, string | null> }[];
      expect(items.map((i) => i.name), "aktif dulu, lalu urut nama; yang nonaktif terakhir").toEqual(["Tim Admisi", "Tim Hotline", "Tim Kemitraan (uji)", "Tim Arsip (uji)"]);
      for (const i of items) expect(keys(i), i.name).toEqual(sorted(TEAM_KEYS));
      const byName = Object.fromEntries(items.map((i) => [i.name, i]));
      const a = byName["Tim Admisi"]!;
      expect(a).toMatchObject({ teamId: w.teamA, active: true, enabled: true, ready: true, problem: null, textProblems: { 1: null, 2: null } });
      expect(keys(a.texts[1]!)).toEqual(sorted(TEXT_KEYS));
      expect(a.texts[1]).toMatchObject({ versionNo: 1, body: FU_TEXT_1 });
      expect(a.texts[2]).toMatchObject({ versionNo: 1, body: FU_TEXT_2 });
      expect(a.texts[1]!.createdAtLabel).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}\.\d{2} WIB$/);
      expect(new Date(a.texts[1]!.createdAt).toISOString()).toBe(a.texts[1]!.createdAt);
      expect(byName["Tim Hotline"]).toMatchObject({
        teamId: w.teamB, active: true, enabled: false, ready: false, problem: "Follow-up belum diaktifkan untuk tim ini.", texts: { 1: null, 2: null },
        textProblems: { 1: "Teks FU-1 belum diisi.", 2: "Teks FU-2 belum diisi." },
      });
      expect(byName["Tim Arsip (uji)"]).toMatchObject({ teamId: arsip, active: false, enabled: false, ready: false, problem: "Tim nonaktif." });
    });

    it("tim yang teksnya tidak lagi lolos validasi: teks aktif tetap ditampilkan, `textProblems` menyebut KATEGORI (bukan isi) dan tim tidak siap", async () => {
      const w = await world();
      await addFuText(w.teamA, 1, "Daftar sekarang di https://contoh.test/daftar ya. (CONTOH)"); // versi aktif tidak sah (aturan isi diperketat setelah disimpan)
      const t = (await w.manager.client.get(P.teams)).body.items.find((i: { teamId: string }) => i.teamId === w.teamA);
      expect(t).toMatchObject({ enabled: true, ready: false, texts: { 1: { versionNo: 2 } } });
      expect(t.textProblems[1]).toMatch(/^Teks FU-1 tidak lolos validasi: .*tautan/);
      expect(t.textProblems[2]).toBeNull();
      expect(t.problem).toBe(t.textProblems[1]);
    });

    it("POST teks ⇒ 201 {id, teamId, step, versionNo, body}; versi naik per (tim, langkah); GET texts: terbaru dulu dengan nama pembuat dan label waktu; langkah lain/tim lain terpisah; versi 1 awal tanpa pembuat", async () => {
      const w = await world();
      const m = w.manager.client;
      expect((await m.get(P.texts(w.teamB, 1))).body, "belum ada versi").toEqual({ items: [] });
      const p1 = await m.post(P.texts(w.teamB), { step: 1, body: TXT[0] });
      expect(p1.status, JSON.stringify(p1.body)).toBe(201);
      expect(p1.body).toEqual({ id: expect.any(String), teamId: w.teamB, step: 1, versionNo: 1, body: TXT[0] });
      const p2 = await m.post(P.texts(w.teamB), { step: 1, body: `  ${TXT[1]}\r\n` }); // spasi tepi dan CRLF dirapikan oleh layanan
      expect([p2.status, p2.body.versionNo, p2.body.body]).toEqual([201, 2, TXT[1]]);
      expect((await m.post(P.texts(w.teamB), { step: 2, body: TXT[2] })).body.versionNo, "langkah 2 mulai dari versi 1").toBe(1);
      const l1 = (await m.get(P.texts(w.teamB, 1))).body.items as { id: string; versionNo: number; body: string; createdAt: string; createdAtLabel: string; createdByName: string | null }[];
      expect(l1.map((v) => [v.versionNo, v.body])).toEqual([[2, TXT[1]], [1, TXT[0]]]);
      for (const v of l1) {
        expect(keys(v)).toEqual(sorted(["body", "createdAt", "createdAtLabel", "createdByName", "id", "versionNo"]));
        expect(v.createdByName).toBe("Pengelola follow-up");
        expect(v.createdAtLabel).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}\.\d{2} WIB$/);
      }
      expect((await m.get(P.texts(w.teamB, 2))).body.items.map((v: { versionNo: number }) => v.versionNo)).toEqual([1]);
      const seeded = (await m.get(P.texts(w.teamA, 1))).body.items;
      expect(seeded).toHaveLength(1);
      expect(seeded[0]).toMatchObject({ versionNo: 1, body: FU_TEXT_1, createdByName: null }); // versi dari penyiapan dunia uji (tanpa pembuat)
      expect(await count("follow_up_text_versions", "team_id = $1 and step = 1", [w.teamB])).toBe(2);
      // audit: tanpa isi teks (hanya tim, langkah, nomor versi, panjang)
      expect((await auditOf("follow_up_text.saved", p1.body.id))[0]).toMatchObject({ actor_label: w.manager.user.email, metadata: { teamId: w.teamB, step: 1, versionNo: 1, length: [...TXT[0]].length } });
      expect(await auditHasNoChatText([TXT[0], TXT[1], TXT[2]]), "audit tanpa isi teks FU").toBe(true);
    });

    it("GET texts membatasi 20 versi terbaru; tim nonaktif tetap dapat dilihat riwayatnya (hanya membaca) tetapi tidak dapat diberi versi baru", async () => {
      const w = await world();
      for (let i = 0; i < 22; i++) await addFuText(w.teamA, 1, TXT[i % 3]!);
      const items = (await w.manager.client.get(P.texts(w.teamA, 1))).body.items as { versionNo: number }[];
      expect(items).toHaveLength(20);
      expect([items[0]!.versionNo, items[19]!.versionNo], "versi 1 + 22 tambahan = 23; yang ditampilkan 23 … 4").toEqual([23, 4]);
      const arsip = await makeTeam("Tim Arsip (uji)", { active: false });
      await makeTeamReady(arsip, { enabled: false });
      expect((await w.manager.client.get(P.texts(arsip, 1))).body.items).toHaveLength(1);
      expect(st(await w.manager.client.post(P.texts(arsip), { step: 1, body: TXT[0] })), "tim nonaktif").toEqual([400, "TEAM_INVALID"]);
    });

    it("validasi teks: langkah/tim/UUID tak sah ⇒ 400 dengan kode B1; body tak sah/kunci ekstra ⇒ 400 VALIDATION_ERROR; teks terlarang ⇒ 400 FOLLOW_UP_TEXT_INVALID dengan KATEGORI tanpa mengutip isi; tanpa efek", async () => {
      const w = await world();
      const m = w.manager.client;
      const before = await snapshot();
      const t = w.teamB;
      expect(st(await m.post(P.texts(t), { step: 3, body: TXT[0] })), "langkah 3").toEqual([400, "FOLLOW_UP_STEP_INVALID"]);
      expect(st(await m.post(P.texts(t), { step: 0, body: TXT[0] })), "langkah 0").toEqual([400, "FOLLOW_UP_STEP_INVALID"]);
      expect(st(await m.post(P.texts("bukan-uuid"), { step: 1, body: TXT[0] })), "tim bukan UUID").toEqual([400, "TEAM_INVALID"]);
      expect(st(await m.post(P.texts(randomUUID()), { step: 1, body: TXT[0] })), "tim tak ada").toEqual([400, "TEAM_INVALID"]);
      for (const [label, body] of [["tanpa body", { step: 1 }], ["tanpa langkah", { body: TXT[0] }], ["langkah bertipe teks", { step: "1", body: TXT[0] }], ["body bukan teks", { step: 1, body: 5 }], ["kunci ekstra", { step: 1, body: TXT[0], teamId: w.teamA }], ["kosong", {}]] as [string, unknown][]) {
        expect(st(await m.post(P.texts(t), body)), label).toEqual([400, "VALIDATION_ERROR"]);
      }
      expect(st(await m.post(P.texts(t), { step: 1, body: "" })), "isi kosong").toEqual([400, "FOLLOW_UP_TEXT_INVALID"]);
      expect(st(await m.post(P.texts(t), { step: 1, body: "   \n  " })), "isi spasi saja").toEqual([400, "FOLLOW_UP_TEXT_INVALID"]);
      const forbidden: [string, string, RegExp, string][] = [
        ["tautan", "Silakan buka https://contoh.test/daftar-rahasia untuk informasinya. (CONTOH)", /tautan/, "contoh.test"],
        ["harga", "Biaya pelatihan Rp 1.500.000 per orang. (CONTOH)", /harga atau nominal/, "1.500.000"],
        ["tanggal", "Kelas dimulai pada 12 Januari 2027 ya. (CONTOH)", /tanggal atau jadwal/, "Januari"],
        ["janji waktu", "Kami akan segera menghubungi Anda kembali. (CONTOH)", /menjanjikan waktu/, "segera"],
        ["penanda isian", "Halo {nama}, apa kabar? (CONTOH)", /penanda isian/, "{nama}"],
      ];
      for (const [label, body, category, needle] of forbidden) {
        const r = await m.post(P.texts(t), { step: 2, body });
        expect(st(r), label).toEqual([400, "FOLLOW_UP_TEXT_INVALID"]);
        expect(r.body.error.details.problem, `${label}: kategori`).toMatch(category);
        expect(r.body.error.details.step).toBe(2);
        expect(JSON.stringify(r.body), `${label}: isi tidak dikutip`).not.toContain(needle);
      }
      // GET texts: langkah/tim tak sah
      for (const [label, path] of [["tanpa langkah", P.texts(t)], ["langkah 3", P.texts(t, 3)], ["langkah 0", P.texts(t, 0)], ["langkah huruf", P.texts(t, "a")], ["langkah 1.0", P.texts(t, "1.0")], ["langkah ganda", `${P.texts(t, 1)}&step=2`]] as [string, string][]) {
        const r = await m.get(path);
        // "langkah ganda": Object.fromEntries tidak dipakai; layanan membaca nilai pertama (`step=1`) ⇒ sah
        if (label === "langkah ganda") expect(r.status, label).toBe(200);
        else expect(st(r), label).toEqual([400, "FOLLOW_UP_STEP_INVALID"]);
      }
      expect(st(await m.get(P.texts("bukan-uuid", 1))), "tim bukan UUID").toEqual([400, "TEAM_INVALID"]);
      expect(st(await m.get(P.texts(randomUUID(), 1))), "tim tak ada").toEqual([400, "TEAM_INVALID"]);
      expect(await snapshot(), "tanpa efek (0 versi teks baru, 0 audit)").toEqual(before);
    });

    it("aktivasi tim: tanpa kedua teks sah ⇒ 409 FOLLOW_UP_TEKS_BELUM_LENGKAP (menyebut masalah per langkah); setelah keduanya disimpan ⇒ aktif; idempoten; nonaktifkan membatalkan jadwal aktif tim itu (terlihat di status percakapan); audit tanpa isi", async () => {
      const w = await world();
      const m = w.manager.client;
      const { conv, id } = await scheduled(w); // tim A (siap) punya jadwal aktif
      // tim Hotline: belum ada teks
      const e1 = await m.put(P.enabled(w.teamB), { enabled: true });
      expect(st(e1)).toEqual([409, "FOLLOW_UP_TEKS_BELUM_LENGKAP"]);
      expect(e1.body.error.details.problems).toEqual(["Teks FU-1 belum diisi.", "Teks FU-2 belum diisi."]);
      await m.post(P.texts(w.teamB), { step: 1, body: TXT[0] });
      const e2 = await m.put(P.enabled(w.teamB), { enabled: true });
      expect(e2.body.error.details.problems, "FU-1 sudah ada; tinggal FU-2").toEqual(["Teks FU-2 belum diisi."]);
      await m.post(P.texts(w.teamB), { step: 2, body: TXT[1] });
      const e3 = await m.put(P.enabled(w.teamB), { enabled: true });
      expect([e3.status, e3.body], JSON.stringify(e3.body)).toEqual([200, { teamId: w.teamB, enabled: true, changed: true, canceledSchedules: 0 }]);
      expect((await m.put(P.enabled(w.teamB), { enabled: true })).body, "idempoten").toEqual({ teamId: w.teamB, enabled: true, changed: false, canceledSchedules: 0 });
      expect(await auditOf("follow_up_team.enabled", w.teamB), "satu audit aktivasi").toHaveLength(1);
      const hotline = (await m.get(P.teams)).body.items.find((i: { teamId: string }) => i.teamId === w.teamB);
      expect(hotline).toMatchObject({ enabled: true, ready: true, problem: null });

      // nonaktifkan tim A: jadwal aktif batal `tim_dinonaktifkan`
      const d = await m.put(P.enabled(w.teamA), { enabled: false });
      expect(d.body).toEqual({ teamId: w.teamA, enabled: false, changed: true, canceledSchedules: 1 });
      const status = (await w.controller.client.get(P.status(conv))).body;
      expect(status.current).toMatchObject({ id, status: "batal", cancelReason: "tim_dinonaktifkan", cancelReasonLabel: "Follow-up tim dinonaktifkan" });
      expect(status.team).toMatchObject({ id: w.teamA, enabled: false, ready: false, problem: "Follow-up belum diaktifkan untuk tim ini." });
      expect((await auditOf("follow_up_team.disabled", w.teamA))[0]).toMatchObject({ actor_label: w.manager.user.email, metadata: { teamId: w.teamA, canceledSchedules: 1 } });
      expect(await auditHasNoChatText([TXT[0], TXT[1], FU_TEXT_1, FU_TEXT_2])).toBe(true);
    });

    it("validasi aktivasi: body kosong/bertipe salah/kunci ekstra ⇒ 400 VALIDATION_ERROR; tim bukan UUID atau tak ada ⇒ 400 TEAM_INVALID; tim nonaktif tidak dapat diaktifkan; tanpa efek", async () => {
      const w = await world();
      const m = w.manager.client;
      const arsip = await makeTeam("Tim Arsip (uji)", { active: false });
      const before = await snapshot();
      for (const [label, body] of [["kosong", {}], ["bertipe teks", { enabled: "ya" }], ["kunci ekstra", { enabled: true, ekstra: 1 }], ["kunci lain", { paused: true }]] as [string, unknown][]) {
        expect(st(await m.put(P.enabled(w.teamB), body)), label).toEqual([400, "VALIDATION_ERROR"]);
      }
      expect(st(await m.put(P.enabled("bukan-uuid"), { enabled: true })), "tim bukan UUID").toEqual([400, "TEAM_INVALID"]);
      expect(st(await m.put(P.enabled(randomUUID()), { enabled: true })), "tim tak ada").toEqual([400, "TEAM_INVALID"]);
      expect(st(await m.put(P.enabled(arsip), { enabled: true })), "tim nonaktif").toEqual([400, "TEAM_INVALID"]);
      expect(await snapshot(), "tanpa efek").toEqual(before);
    });
  });

  // ═════════════════════════════ (e) CSRF, Origin, sesi ═════════════════════════════
  describe("@tahap-6 B2 API: CSRF, Origin, dan sesi", () => {
    it("PUT/POST/PATCH tanpa token CSRF ⇒ 403 BAD_CSRF, dari Origin asing ⇒ 403 BAD_ORIGIN, tanpa efek; bacaan (GET) tidak butuh token; tanpa sesi ⇒ 401 untuk SEMUA operasi", async () => {
      const w = await world();
      const { conv } = await scheduled(w);
      const x: Ids = { conv, team: w.teamB };
      const m = w.manager.client;
      const before = await snapshot();
      const mutating = OPS.filter((o) => o.method !== "GET");
      expect(mutating.map((o) => o.method).sort(), "ada PUT, POST, dan PATCH").toEqual(["PATCH", "POST", "PUT", "PUT", "PUT"]);
      for (const op of mutating) {
        expect(st(await run(m, op, x, { csrf: false })), `${op.name} tanpa CSRF`).toEqual([403, "BAD_CSRF"]);
        expect(st(await run(m, op, x, { origin: "http://asal-asing.contoh.test" })), `${op.name} Origin asing`).toEqual([403, "BAD_ORIGIN"]);
        expect(st(await run(m, op, x, { origin: null })), `${op.name} tanpa Origin`).toEqual([403, "BAD_ORIGIN"]);
      }
      expect(await snapshot(), "penolakan CSRF/Origin tanpa efek").toEqual(before);
      for (const op of OPS.filter((o) => o.method === "GET")) expect((await run(m, op, x, { csrf: false })).status, `${op.name} tanpa CSRF (baca)`).toBe(200);
      const anon = new Client();
      for (const op of OPS) expect(st(await run(anon, op, x)), `${op.name} tanpa sesi`).toEqual([401, "UNAUTHENTICATED"]);
      expect(await snapshot(), "tanpa sesi tanpa efek").toEqual(before);
    });
  });

  // ═════════════════════════════ (f) Audit bacaan ═════════════════════════════
  describe("@tahap-6 B2 API: bacaan tidak menulis apa pun", () => {
    it("semua operasi BACA (status, pengaturan, tim, riwayat teks) tidak menambah baris/audit follow-up dan tidak membuat baris pengaturan; berulang pun sama", async () => {
      const w = await world();
      const { conv } = await scheduled(w);
      const x: Ids = { conv, team: w.teamA };
      const before = await snapshot();
      for (let i = 0; i < 2; i++) {
        for (const op of OPS.filter((o) => o.method === "GET")) expect((await run(w.manager.client, op, x)).status, op.name).toBe(200);
      }
      expect(await snapshot()).toEqual(before);
      expect(await count("follow_up_settings"), "GET settings tidak membuat baris").toBe(0);
    });
  });
});
