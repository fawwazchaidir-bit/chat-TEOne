/**
 * @tahap-6 PR B1 — layanan admin follow-up: gerbang flag, izin (kontrak inti #1), pengaturan, teks FU-1/FU-2 per tim, aktivasi tim, dan kendali per chat (jeda, opt-out)
 * (ADR-0046, ADR-0047; D-15, D-58, D-59, D-60, D-61; prompt tahap-6 §6–§7 dan §15 "Pengguna tanpa izin → ditolak di server").
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal); belum dijalankan oleh penulis tes ini ("Dibuat, belum diuji" sampai dijalankan). Hasil eksekusi dicatat di PR/laporan Tahap 6;
 * BUKAN bukti Meta nyata. Data SINTETIS bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper (tanpa nomor berbentuk Indonesia); tanpa data pelanggan sungguhan.
 * PR B1 belum punya route HTTP follow-up (PR B2), jadi fungsi layanan dipanggil langsung dengan `Ctx` yang dibangun dari izin DATABASE saat pemanggilan (`ctxOf`) — keputusan izin tetap dari server.
 *
 * Yang ditegaskan:
 *  (a) flag `follow_up` MATI ⇒ SETIAP fungsi admin menjawab 404 FEATURE_DISABLED SEBELUM izin, validasi isi, maupun pencarian data — bagi pemegang izin penuh, tanpa izin, tanpa peran, dan Super Admin — tanpa efek
 *      (0 baris, 0 audit, 0 panggilan Meta); setelah flag menyala operasi yang sama dijawab izin (403/404), bukan FEATURE_DISABLED;
 *  (b) izin: `followup.manage` GLOBAL (cakupan semua channel; grant satu channel tidak cukup) untuk pengaturan/teks/aktivasi tim; `followup.control` PER CHANNEL untuk jeda/opt-out, lewat akses percakapan
 *      (terlihat tetapi tanpa izin ⇒ 403; tidak terlihat ⇒ 404); izin channel LAIN tidak berlaku; percakapan yang DIALIHKAN ke tim pengguna terbuka HANYA untuk percakapan itu; penolakan per pengguna menang;
 *  (c) pengaturan: bawaan 480/1290/120 + 11 frasa opt-out (P108-3) + zona organisasi; upsert teraudit before/after; patch tanpa perubahan tidak menulis/mengaudit; patch tak sah ⇒ 400 `FOLLOW_UP_SETTINGS_INVALID` tanpa efek;
 *      dua pembaruan parsial serentak tidak saling menimpa; jadwal lama membawa rencana (snapshot) pengaturan saat dibuat;
 *  (d) teks: versi 1,2,… per (tim, langkah); serentak ⇒ versi berbeda tanpa pelanggaran unik; isi terlarang (harga/tautan/tanggal/janji waktu/…) ⇒ 400 `FOLLOW_UP_TEXT_INVALID` dengan KATEGORI (bukan isi);
 *      trigger DB menolak UPDATE/DELETE (42501); audit tanpa isi teks; langkah tak sah/tim tak ada/nonaktif ⇒ 400;
 *  (e) aktivasi tim: tanpa kedua teks sah ⇒ 409 `FOLLOW_UP_TEKS_BELUM_LENGKAP`; idempoten; menonaktifkan membatalkan jadwal tim itu saja; mengaktifkan lagi tidak menghidupkan jadwal batal; `isTeamFollowUpReady` pada berbagai keadaan;
 *  (f) kendali chat: jeda/lanjut dan opt-out manual/cabut idempoten dan teraudit hanya saat berubah; `recordCustomerOptOut` idempoten, berjalan walau flag mati, dan hanya satu `recorded` pada panggilan serentak;
 *  (g) tidak ada teks follow-up maupun isi pesan pelanggan di audit mana pun.
 * Pembatalan oleh peristiwa percakapan, kill switch, dan runner diuji di berkas lain (tahap6-followup-batal-*.test.ts, tahap6-followup-runner.test.ts); di sini hanya yang menjadi efek langsung fungsi admin.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { AppError } from "@/lib/errors";
import { setFlag } from "@/modules/feature-flags";
import { DEFAULT_SETTINGS } from "@/modules/follow-up/constants";
import { getChatControls, recordCustomerOptOut, setFollowUpOptOut, setFollowUpPaused } from "@/modules/follow-up/controls";
import { getFollowUpSettings, updateFollowUpSettings } from "@/modules/follow-up/settings";
import { getActiveTexts, getTeamFollowUpState, isTeamFollowUpReady, saveFollowUpText, setTeamFollowUpEnabled } from "@/modules/follow-up/texts";
import { transferConversation } from "@/modules/inbox";
import type { Ctx } from "@/modules/shared/context";
import { ownerQuery } from "../helpers/db";
import { addUserGrant, makeRole, makeUser } from "../helpers/fixtures";
import { makeTeam } from "../helpers/inbox";
import { enableFollowUp, q } from "../helpers/tahap6";
import {
  FU_TEXT_1, FU_TEXT_2, addFuText, addMin, auditHasNoChatText, convOf, ctxOf, customerWebhook, dueOf, fuMessages, fuWorld, makeSuperCtx, makeTeamReady, recentLocalInstant, runAt, scheduleOf, scheduleRow,
  scheduleSeeded, seedRepliedConversation, setOrgTimezone, stepsOf, useFuHarness, type FuWorld, type SeedOpts,
} from "../helpers/tahap6-followup";

describe("@tahap-6 follow-up layanan (uji V: gerbang flag, izin, pengaturan, teks, aktivasi tim, kendali chat)", () => {
  const { mock } = useFuHarness();

  // ───────────────────────────── Alat bantu lokal ─────────────────────────────
  /** T = 10.00 WIB terbaru: FU-1 12.00 WIB (T+2 jam) dan FU-2 09.00 WIB esok hari (T+23 jam), keduanya di dalam jam kirim bawaan. */
  const T = () => recentLocalInstant(10, 0);
  const world = (o: { flag?: boolean; teamReady?: boolean } = {}) => fuWorld({ mockGraph: mock, ...o });
  /** Frasa opt-out bawaan = `DEFAULT_SETTINGS.optOutPhrases` (P108-3: 11 frasa; isi dan urutan persisnya dipin di tests/unit/tahap6-followup-optout-units.test.ts). Salinan baru supaya aman dari mutasi. */
  const DEFAULT_PHRASES = [...DEFAULT_SETTINGS.optOutPhrases];
  const seed = (w: FuWorld, o: SeedOpts = {}) => seedRepliedConversation(w, { triggerAt: T(), ...o });
  /** Percakapan berbalasan AI DENGAN jadwal aktif; mengembalikan id jadwal dan due FU-1/FU-2. */
  async function scheduled(w: FuWorld, o: SeedOpts = {}) {
    const s = await seed(w, o);
    expect(s.scheduleId, `seed tanpa jadwal (alasan: ${s.scheduleReason})`).toBeTruthy();
    const id = s.scheduleId as string;
    const steps = await stepsOf(id);
    return { s, id, due1: dueOf(steps, 1), due2: dueOf(steps, 2) };
  }

  /** Pengguna dengan satu peran khusus + Ctx layanan tanpa login HTTP (hanya untuk memanggil fungsi layanan). */
  async function svcUser(label: string, roleGrants: { permission: string; channelIds?: string[]; scopeAll?: boolean }[]) {
    const role = await makeRole(`Peran ${label} ${randomUUID().slice(0, 6)} (uji V)`, roleGrants);
    const user = await makeUser({ roleIds: [role.id], name: label });
    return { user, ctx: await ctxOf(user, { name: label }) };
  }

  /** Galat aplikasi yang dilempar `p` (gagal dengan pesan jelas bila tidak melempar atau galatnya bukan `AppError`). */
  async function appErr(p: Promise<unknown>, label: string): Promise<AppError> {
    try {
      await p;
    } catch (e) {
      if (e instanceof AppError) return e;
      throw new Error(`${label}: galat BUKAN AppError — ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
    }
    throw new Error(`${label}: diharapkan melempar AppError, tetapi berhasil`);
  }
  const statusCode = async (p: Promise<unknown>, label: string): Promise<[number, string]> => {
    const e = await appErr(p, label);
    return [e.status, e.code];
  };

  type AuditRowV = { id: string; actor_user_id: string | null; actor_label: string; action: string; object_type: string; object_id: string; result: string; metadata: Record<string, unknown> };
  /** audit_log TIDAK dikosongkan antar-tes (append-only), jadi asersi memakai penanda id sebelum aksi. */
  const auditMark = async (): Promise<number> => Number((await q("select coalesce(max(id), 0)::text n from audit_log"))[0].n);
  const auditSince = async (mark: number, action: string, objectId?: string): Promise<AuditRowV[]> =>
    (await q(
      "select id::text, actor_user_id, actor_label, action, object_type, object_id, result, metadata from audit_log where id > $1::bigint and action = $2 and ($3::text is null or object_id = $3::text) order by id",
      [mark, action, objectId ?? null])) as AuditRowV[];
  const count = async (table: string, where = "true", params: unknown[] = []): Promise<number> => Number((await q(`select count(*)::int n from ${table} where ${where}`, params))[0].n);
  /** Keadaan seluruh tabel follow-up + penanda audit: dua potret yang sama = tidak ada efek samping apa pun. */
  const snapshot = async () => ({
    settings: await count("follow_up_settings"), texts: await count("follow_up_text_versions"), teams: await count("follow_up_team_settings"), teamsEnabled: await count("follow_up_team_settings", "enabled"),
    controls: await count("follow_up_chat_controls"), schedules: await count("follow_up_schedules"), activeSchedules: await count("follow_up_schedules", "status = 'aktif'"), steps: await count("follow_up_steps"),
    activeSteps: await count("follow_up_steps", "status in ('terjadwal','diproses')"), fuMessages: await count("messages", "source = 'follow_up'"), audit: await auditMark(),
  });
  const settingsRow = async () => (await q("select send_start_minute, send_end_minute, fu1_offset_minutes, optout_phrases, updated_at, updated_by from follow_up_settings where id = 1"))[0] as
    { send_start_minute: number; send_end_minute: number; fu1_offset_minutes: number; optout_phrases: string[]; updated_at: Date; updated_by: string | null } | undefined;
  const controlsRow = async (conv: string) => (await q(
    "select paused_at, paused_by, opted_out_at, opt_out_source, opt_out_message_id, opt_out_phrase, opt_out_by from follow_up_chat_controls where conversation_id = $1", [conv]))[0] as
    { paused_at: Date | null; paused_by: string | null; opted_out_at: Date | null; opt_out_source: string | null; opt_out_message_id: string | null; opt_out_phrase: string | null; opt_out_by: string | null } | undefined;
  /** Jumlah baris kendali yang melanggar CHECK `follow_up_chat_controls_optout` (harus selalu 0). */
  const controlsInconsistent = async () => count("follow_up_chat_controls", "(opted_out_at is null) <> (opt_out_source is null) or (opt_out_source is not null and opt_out_source not in ('pelanggan','admin'))");

  /** Teks SAH (dipastikan `followUpTextProblem` ⇒ null saat tes ditulis): tanpa angka, tautan, nominal, tanggal, atau janji waktu. */
  const TXT = [
    FU_TEXT_1,
    "Halo Bapak/Ibu, kami ingin memastikan semua sudah jelas. Silakan balas bila ada pertanyaan. (CONTOH V1)",
    "Selamat siang. Apakah masih ada hal yang bisa kami bantu? Kami senang membantu. (CONTOH V2)",
    "Halo, kami hanya ingin menanyakan apakah penjelasan sebelumnya sudah cukup. (CONTOH V3)",
    "Terima kasih telah menghubungi kami. Bila ada pertanyaan lain, silakan tulis di sini. (CONTOH V4)",
  ] as const;
  /** Deretan huruf acak (a–p) tanpa angka/spasi: penanda unik per eksekusi yang tidak memicu aturan isi (angka, tautan, kata janji waktu). */
  const letters = (n: number) => Array.from(randomUUID().replace(/-/g, ""), (c) => String.fromCharCode(97 + parseInt(c, 16))).join("").slice(0, n);

  // ═════════════════════════════ (a) Gerbang flag ═════════════════════════════
  describe("@tahap-6 follow-up layanan: flag `follow_up` MATI ⇒ 404 FEATURE_DISABLED sebelum izin, validasi, dan pencarian data; tanpa efek", () => {
    it("kelima fungsi admin menjawab 404 FEATURE_DISABLED untuk pemegang izin penuh, pengendali, tanpa izin, tanpa peran, dan Super Admin (juga dengan masukan tak sah/id acak); 0 baris/audit/Meta; flag menyala ⇒ izin yang menjawab", async () => {
      const w = await world({ flag: false });
      const s = await seed(w, { schedule: false }); // flag mati ⇒ memang tidak ada jadwal; percakapan ada untuk dijadikan sasaran
      const conv = s.conversationId;
      const plain = await ctxOf(await makeUser({ name: "Tanpa peran (uji V)" }));
      const superCtx = await makeSuperCtx();
      const actors: [string, Ctx][] = [
        ["pengelola (followup.manage + followup.control)", w.manager.ctx], ["pengendali (followup.control)", w.controller.ctx], ["pengendali tanpa chat.view", w.controlOnly.ctx],
        ["hanya chat.view", w.nobody.ctx], ["tanpa peran", plain], ["Super Admin", superCtx],
      ];
      const ops: [string, (c: Ctx) => Promise<unknown>][] = [
        ["updateFollowUpSettings", (c) => updateFollowUpSettings(c, { sendStartMinute: 420 })],
        ["saveFollowUpText", (c) => saveFollowUpText(c, { teamId: w.teamB, step: 1, body: TXT[1] })],
        ["setTeamFollowUpEnabled", (c) => setTeamFollowUpEnabled(c, w.teamA, false)],
        ["setFollowUpPaused", (c) => setFollowUpPaused(c, conv, true)],
        ["setFollowUpOptOut", (c) => setFollowUpOptOut(c, conv, true)],
      ];
      const before = await snapshot();
      expect(before.teamsEnabled, "dunia uji: tim A dan K diaktifkan").toBe(2);
      for (const [who, ctx] of actors) {
        for (const [op, call] of ops) expect(await statusCode(call(ctx), `${op} / ${who}`), `${op} / ${who}`).toEqual([404, "FEATURE_DISABLED"]);
      }
      // gerbang flag mendahului validasi dan pencarian data: masukan tak sah dan id yang tidak ada pun dijawab FEATURE_DISABLED
      const extra: [string, () => Promise<unknown>][] = [
        ["pause id acak, tanpa izin", () => setFollowUpPaused(w.nobody.ctx, randomUUID(), true)],
        ["opt-out id acak, tanpa peran", () => setFollowUpOptOut(plain, randomUUID(), true)],
        ["opt-out id bukan UUID", () => setFollowUpOptOut(w.controller.ctx, "bukan-uuid", true)],
        ["teks: langkah 9, isi kosong, tim acak, tanpa izin", () => saveFollowUpText(w.nobody.ctx, { teamId: randomUUID(), step: 9, body: "" })],
        ["pengaturan: patch kosong", () => updateFollowUpSettings(w.manager.ctx, {})],
        ["pengaturan: kunci tak dikenal", () => updateFollowUpSettings(w.manager.ctx, { timezone: "UTC" } as never)],
        ["aktivasi: tim acak", () => setTeamFollowUpEnabled(w.manager.ctx, randomUUID(), true)],
      ];
      for (const [label, call] of extra) expect(await statusCode(call(), label), label).toEqual([404, "FEATURE_DISABLED"]);
      expect(await snapshot(), "tanpa efek samping: tabel follow-up dan audit tidak berubah").toEqual(before);
      expect(mock.calls, "tanpa panggilan Meta").toHaveLength(0);
      expect((await convOf(conv)).ai_status).toBe("aktif");

      // kontras: flag menyala ⇒ operasi yang SAMA dijawab izin/akses (bukan FEATURE_DISABLED), jadi 404 tadi memang berasal dari flag
      await enableFollowUp(true);
      for (const [op, call] of ops) expect(await statusCode(call(w.nobody.ctx), `${op} / hanya chat.view`), `flag menyala: ${op} / hanya chat.view`).toEqual([403, "FORBIDDEN"]);
      for (const [op, call] of ops.slice(3)) {
        expect(await statusCode(call(w.controlOnly.ctx), `${op} / tanpa chat.view`), `flag menyala: ${op} / tanpa chat.view`).toEqual([404, "NOT_FOUND"]);
        expect(await statusCode(call(plain), `${op} / tanpa peran`), `flag menyala: ${op} / tanpa peran`).toEqual([404, "NOT_FOUND"]);
      }
      for (const [op, call] of ops.slice(0, 3)) expect(await statusCode(call(plain), `${op} / tanpa peran`), `flag menyala: ${op} / tanpa peran`).toEqual([403, "FORBIDDEN"]);
      expect(await snapshot(), "penolakan izin pun tanpa efek").toEqual(before);
    });

    it("Super Admin tidak melewati gerbang: 404 selama flag mati; menyalakan flag (setFlag) membuka fungsi; mematikan lagi mengembalikan 404 — pengaturan yang sudah tersimpan tidak berubah oleh penolakan", async () => {
      const w = await world({ flag: false });
      const superCtx = await makeSuperCtx();
      expect(await statusCode(updateFollowUpSettings(superCtx, { sendStartMinute: 420 }), "super, flag mati"), "Super Admin, flag mati").toEqual([404, "FEATURE_DISABLED"]);
      await setFlag(superCtx, "follow_up", true);
      const on = await updateFollowUpSettings(superCtx, { sendStartMinute: 420 });
      expect(on.sendStartMinute).toBe(420);
      expect((await settingsRow())?.send_start_minute).toBe(420);
      await setFlag(superCtx, "follow_up", false);
      const mark = await auditMark();
      expect(await statusCode(updateFollowUpSettings(superCtx, { sendStartMinute: 600 }), "super, flag dimatikan lagi"), "Super Admin, flag dimatikan lagi").toEqual([404, "FEATURE_DISABLED"]);
      expect((await settingsRow())?.send_start_minute, "penolakan tidak mengubah nilai tersimpan").toBe(420);
      expect(await auditSince(mark, "follow_up_settings.updated")).toHaveLength(0);
      expect(await statusCode(saveFollowUpText(superCtx, { teamId: w.teamB, step: 1, body: TXT[0] }), "super, teks"), "Super Admin, flag mati: teks").toEqual([404, "FEATURE_DISABLED"]);
    });

    it("fungsi BACA tanpa gerbang (dipakai worker/penjadwal yang memeriksa flag sendiri) tetap menjawab saat flag mati: pengaturan bawaan, teks aktif, keadaan tim, kendali chat kosong", async () => {
      const w = await world({ flag: false });
      const s = await seed(w, { schedule: false });
      expect(await getFollowUpSettings()).toEqual({ sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: DEFAULT_PHRASES, timezone: "Asia/Jakarta" });
      const texts = await getActiveTexts(getDb(), w.teamA);
      expect(texts[1]).toMatchObject({ versionNo: 1, body: FU_TEXT_1 });
      expect(texts[2]).toMatchObject({ versionNo: 1, body: FU_TEXT_2 });
      expect(await getTeamFollowUpState(getDb(), w.teamA)).toMatchObject({ exists: true, active: true, enabled: true, ready: true });
      expect(await getChatControls(getDb(), s.conversationId)).toEqual({ paused: false, pausedAt: null, optedOut: false, optedOutAt: null, optOutSource: null, optOutRevokedAt: null });
      expect(await count("follow_up_settings"), "membaca tidak membuat baris").toBe(0);
    });
  });

  // ═════════════════════════════ (b) Izin ═════════════════════════════
  describe("@tahap-6 follow-up layanan: izin diperiksa di server (kontrak inti #1)", () => {
    it("tanpa `followup.manage` GLOBAL ⇒ 403 untuk pengaturan, simpan teks, dan aktivasi tim — juga bagi pemegang followup.control, hanya chat.view, dan followup.manage yang hanya satu channel; tanpa efek; pengelola tetap dapat", async () => {
      const w = await world();
      const sch = await scheduled(w); // jadwal aktif tim A: penolakan aktivasi TIDAK boleh membatalkannya
      const scoped = await svcUser("Pengelola satu channel", [{ permission: "followup.manage", channelIds: [w.chA.id] }, { permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] }]);
      expect(scoped.ctx.perms.can("followup.manage"), "grant satu channel pada izin global tidak berlaku").toBe(false);
      expect(w.manager.ctx.perms.can("followup.manage")).toBe(true);
      const denied: [string, Ctx][] = [["followup.control + chat.view", w.controller.ctx], ["hanya chat.view", w.nobody.ctx], ["followup.manage hanya satu channel", scoped.ctx], ["followup.control tanpa chat.view", w.controlOnly.ctx]];
      const before = await snapshot();
      for (const [who, ctx] of denied) {
        expect(await statusCode(updateFollowUpSettings(ctx, { sendStartMinute: 420 }), who), `pengaturan / ${who}`).toEqual([403, "FORBIDDEN"]);
        expect(await statusCode(saveFollowUpText(ctx, { teamId: w.teamB, step: 1, body: TXT[1] }), who), `simpan teks / ${who}`).toEqual([403, "FORBIDDEN"]);
        expect(await statusCode(setTeamFollowUpEnabled(ctx, w.teamA, false), who), `aktivasi tim / ${who}`).toEqual([403, "FORBIDDEN"]);
      }
      expect(await snapshot(), "penolakan tanpa efek (jadwal aktif tidak dibatalkan, tim tetap aktif)").toEqual(before);
      expect((await scheduleOf(sch.s.conversationId))[0]).toMatchObject({ id: sch.id, status: "aktif", cancelReason: null });
      expect(await updateFollowUpSettings(w.manager.ctx, { sendStartMinute: 420 }), "pengelola dengan cakupan semua channel dapat").toMatchObject({ sendStartMinute: 420 });
    });

    it("penolakan spesifik pengguna MENGALAHKAN izin peran: deny followup.manage ⇒ pengelola 403; deny followup.control di channel A ⇒ pengendali 403 walau percakapan tetap terlihat", async () => {
      const w = await world();
      const sch = await scheduled(w);
      expect(await updateFollowUpSettings(w.manager.ctx, { fu1OffsetMinutes: 90 }), "sebelum deny: boleh").toMatchObject({ fu1OffsetMinutes: 90 });
      expect(await setFollowUpPaused(w.controller.ctx, sch.s.conversationId, false), "sebelum deny: boleh (tanpa perubahan)").toMatchObject({ changed: false });
      await addUserGrant(w.manager.user.id, { permission: "followup.manage", effect: "deny", scopeAll: true });
      await addUserGrant(w.controller.user.id, { permission: "followup.control", effect: "deny", channelIds: [w.chA.id] });
      const m = await ctxOf(w.manager.user); // izin dibaca ulang dari DB: Ctx lama tidak dipakai
      const c = await ctxOf(w.controller.user);
      expect(m.perms.can("followup.manage")).toBe(false);
      expect(c.perms.can("followup.control", w.chA.id)).toBe(false);
      expect(c.perms.can("chat.view", w.chA.id), "chat.view tidak ditolak").toBe(true);
      const before = await snapshot();
      expect(await statusCode(updateFollowUpSettings(m, { fu1OffsetMinutes: 60 }), "pengaturan"), "pengelola dengan deny").toEqual([403, "FORBIDDEN"]);
      expect(await statusCode(saveFollowUpText(m, { teamId: w.teamB, step: 1, body: TXT[1] }), "teks"), "pengelola dengan deny: teks").toEqual([403, "FORBIDDEN"]);
      expect(await statusCode(setTeamFollowUpEnabled(m, w.teamA, false), "aktivasi"), "pengelola dengan deny: aktivasi").toEqual([403, "FORBIDDEN"]);
      expect(await statusCode(setFollowUpPaused(c, sch.s.conversationId, true), "jeda"), "pengendali dengan deny").toEqual([403, "FORBIDDEN"]);
      expect(await statusCode(setFollowUpOptOut(c, sch.s.conversationId, true), "opt-out"), "pengendali dengan deny: opt-out").toEqual([403, "FORBIDDEN"]);
      expect(await snapshot()).toEqual(before);
      expect((await getFollowUpSettings()).fu1OffsetMinutes, "nilai tersimpan sebelum deny utuh").toBe(90);
    });

    it("kendali chat (jeda dan opt-out): terlihat tetapi tanpa followup.control ⇒ 403; tidak terlihat atau id tak dikenal ⇒ 404; followup.manage TIDAK membuka kendali chat; tanpa efek pada penolakan; pengendali dapat", async () => {
      const w = await world();
      const sch = await scheduled(w);
      const conv = sch.s.conversationId;
      const manageOnly = await svcUser("Pengelola tanpa kendali", [{ permission: "followup.manage", scopeAll: true }, { permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] }]);
      expect(manageOnly.ctx.perms.can("followup.manage")).toBe(true);
      expect(manageOnly.ctx.perms.can("followup.control", w.chA.id)).toBe(false);
      const plain = await ctxOf(await makeUser({ name: "Tanpa peran (uji V)" }));
      const before = await snapshot();
      const cases: [string, Ctx, [number, string]][] = [
        ["hanya chat.view (terlihat, tanpa izin aksi)", w.nobody.ctx, [403, "FORBIDDEN"]],
        ["followup.manage tanpa followup.control", manageOnly.ctx, [403, "FORBIDDEN"]],
        ["followup.control tanpa chat.view (tidak terlihat)", w.controlOnly.ctx, [404, "NOT_FOUND"]],
        ["tanpa peran", plain, [404, "NOT_FOUND"]],
      ];
      for (const [who, ctx, expected] of cases) {
        expect(await statusCode(setFollowUpPaused(ctx, conv, true), who), `jeda / ${who}`).toEqual(expected);
        expect(await statusCode(setFollowUpOptOut(ctx, conv, true), who), `opt-out / ${who}`).toEqual(expected);
      }
      for (const bad of [randomUUID(), "bukan-uuid", ""]) {
        expect(await statusCode(setFollowUpPaused(w.controller.ctx, bad, true), `id ${bad}`), `jeda, id ${JSON.stringify(bad)}`).toEqual([404, "NOT_FOUND"]);
        expect(await statusCode(setFollowUpOptOut(w.controller.ctx, bad, false), `id ${bad}`), `opt-out, id ${JSON.stringify(bad)}`).toEqual([404, "NOT_FOUND"]);
      }
      expect(await snapshot(), "semua penolakan tanpa efek (jadwal aktif utuh, tanpa baris kendali, tanpa audit)").toEqual(before);
      expect((await scheduleOf(conv))[0]).toMatchObject({ id: sch.id, status: "aktif", cancelReason: null });
      expect(await setFollowUpPaused(w.controller.ctx, conv, true), "pemegang followup.control + chat.view pada channel percakapan dapat").toMatchObject({ paused: true, changed: true });
    });

    it("izin di channel LAIN tidak berlaku: followup.control hanya di Hotline ⇒ percakapan Admisi 403, percakapan Hotline berhasil; pengendali Admisi ⇒ percakapan Hotline 404", async () => {
      const w = await world();
      const convA = (await seed(w, { channel: "A", schedule: false })).conversationId;
      const convB = (await seed(w, { channel: "B", schedule: false })).conversationId;
      const hotline = await svcUser("Pengendali Hotline", [
        { permission: "followup.control", channelIds: [w.chB.id] }, { permission: "chat.view", channelIds: [w.chA.id, w.chB.id] }, { permission: "channel.view", channelIds: [w.chA.id, w.chB.id] },
      ]);
      expect(await statusCode(setFollowUpPaused(hotline.ctx, convA, true), "Hotline→Admisi"), "followup.control hanya Hotline, percakapan Admisi").toEqual([403, "FORBIDDEN"]);
      expect(await statusCode(setFollowUpOptOut(hotline.ctx, convA, true), "Hotline→Admisi opt-out"), "opt-out percakapan Admisi").toEqual([403, "FORBIDDEN"]);
      expect(await statusCode(setFollowUpPaused(w.controller.ctx, convB, true), "Admisi→Hotline"), "pengendali Admisi, percakapan Hotline (tidak terlihat)").toEqual([404, "NOT_FOUND"]);
      expect(await statusCode(setFollowUpOptOut(w.controller.ctx, convB, true), "Admisi→Hotline opt-out"), "opt-out percakapan Hotline").toEqual([404, "NOT_FOUND"]);
      expect(await count("follow_up_chat_controls"), "penolakan tidak menulis baris kendali").toBe(0);
      expect(await setFollowUpPaused(hotline.ctx, convB, true), "di channel yang diizinkan berhasil").toMatchObject({ paused: true, changed: true });
      expect(await setFollowUpPaused(w.controller.ctx, convA, true), "pengendali Admisi di Admisi berhasil").toMatchObject({ paused: true, changed: true });
      expect((await controlsRow(convB))?.paused_by).toBe(hotline.user.id);
      expect((await controlsRow(convA))?.paused_by).toBe(w.controller.user.id);
    });

    it("percakapan Hotline yang DIALIHKAN ke tim anggota (kontrak #1): kendali chat hanya untuk percakapan itu; percakapan Hotline lain tetap 404; anggota tanpa followup.control 403; deny di Hotline mengalahkan akses pengalihan", async () => {
      const w = await world();
      const convB = (await seed(w, { channel: "B", schedule: false })).conversationId;
      const convB2 = (await seed(w, { channel: "B", schedule: false })).conversationId;
      const member = await svcUser("Anggota tim penerima", [{ permission: "followup.control", channelIds: [w.chA.id] }, { permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] }]);
      const viewer = await svcUser("Anggota tim hanya melihat", [{ permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] }]);
      for (const u of [member, viewer]) await ownerQuery("insert into team_members(team_id, user_id) values($1,$2)", [w.teamA, u.user.id]);
      expect(await statusCode(setFollowUpPaused(member.ctx, convB, true), "sebelum alih"), "sebelum dialihkan").toEqual([404, "NOT_FOUND"]);

      const moved = await transferConversation(await ctxOf(w.adminB), convB, { teamId: w.teamA, strayLead: true, note: "uji alih tim (CONTOH)", expectedVersion: 0 });
      expect(moved).toMatchObject({ teamId: w.teamA });
      const r = await setFollowUpPaused(member.ctx, convB, true);
      expect(r, "setelah dialihkan ke tim anggota: kendali terbuka untuk percakapan itu").toMatchObject({ paused: true, changed: true });
      expect(await setFollowUpOptOut(member.ctx, convB, true)).toMatchObject({ optedOut: true, changed: true });
      expect((await controlsRow(convB))?.paused_by).toBe(member.user.id);
      expect(await statusCode(setFollowUpPaused(member.ctx, convB2, true), "percakapan lain"), "percakapan Hotline lain tidak ikut terbuka").toEqual([404, "NOT_FOUND"]);
      expect(await statusCode(setFollowUpOptOut(member.ctx, convB2, true), "percakapan lain opt-out"), "opt-out percakapan Hotline lain").toEqual([404, "NOT_FOUND"]);
      expect(await count("follow_up_chat_controls", "conversation_id = $1", [convB2])).toBe(0);
      expect(await statusCode(setFollowUpPaused(viewer.ctx, convB, false), "anggota tanpa izin"), "anggota tim tanpa followup.control: terlihat, tidak boleh").toEqual([403, "FORBIDDEN"]);

      await addUserGrant(member.user.id, { permission: "followup.control", effect: "deny", channelIds: [w.chB.id] });
      const denied = await ctxOf(member.user);
      expect(await statusCode(setFollowUpPaused(denied, convB, false), "deny Hotline"), "deny di channel percakapan mengalahkan akses pengalihan").toEqual([403, "FORBIDDEN"]);
      expect((await controlsRow(convB))?.paused_at, "penolakan tidak melanjutkan jeda").toBeInstanceOf(Date);
    });
  });

  // ═════════════════════════════ (c) Pengaturan ═════════════════════════════
  describe("@tahap-6 follow-up layanan: pengaturan (jam kirim, FU-1, kata opt-out)", () => {
    it("getFollowUpSettings bawaan = 480/1290/120 + 11 frasa opt-out + zona organisasi (tanpa baris); zona mengikuti org_settings.timezone", async () => {
      await world();
      expect(await getFollowUpSettings()).toEqual({ sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: DEFAULT_PHRASES, timezone: "Asia/Jakarta" });
      expect(await getFollowUpSettings()).toEqual({ ...DEFAULT_SETTINGS, optOutPhrases: [...DEFAULT_SETTINGS.optOutPhrases] });
      expect(await count("follow_up_settings"), "membaca bawaan tidak membuat baris").toBe(0);
      await setOrgTimezone("Asia/Makassar");
      expect((await getFollowUpSettings()).timezone).toBe("Asia/Makassar");
    });

    it("updateFollowUpSettings: upsert patch parsial, hasil = nilai berlaku; baris tunggal terisi (updated_by); audit before/after/changed oleh pelaku; frasa disimpan ternormalisasi; zona tidak berubah", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      const mark = await auditMark();
      const defaults = { sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: DEFAULT_PHRASES, timezone: "Asia/Jakarta" };
      const r1 = await updateFollowUpSettings(ctx, { sendStartMinute: 420, fu1OffsetMinutes: 90 });
      expect(r1).toEqual({ ...defaults, sendStartMinute: 420, fu1OffsetMinutes: 90 });
      expect(await settingsRow()).toMatchObject({ send_start_minute: 420, send_end_minute: 1290, fu1_offset_minutes: 90, optout_phrases: defaults.optOutPhrases, updated_by: w.manager.user.id });
      expect(await getFollowUpSettings()).toEqual(r1);
      const a1 = await auditSince(mark, "follow_up_settings.updated");
      expect(a1).toHaveLength(1);
      expect(a1[0]).toMatchObject({ actor_user_id: w.manager.user.id, actor_label: w.manager.user.email, object_type: "follow_up_settings", object_id: "1", result: "success" });
      expect(a1[0]!.metadata).toEqual({
        before: { sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: defaults.optOutPhrases },
        after: { sendStartMinute: 420, sendEndMinute: 1290, fu1OffsetMinutes: 90, optOutPhrases: defaults.optOutPhrases },
        changed: ["sendStartMinute", "fu1OffsetMinutes"],
      });

      // DIUBAH (P115-2): mengganti seluruh daftar menghapus 11 frasa bawaan, jadi kini WAJIB diakui eksplisit (`acknowledgeRemovedDefaults`); isi hasil dan audit before/after/changed tetap sama.
      const r2 = await updateFollowUpSettings(ctx, { optOutPhrases: ["  Selesai!! ", "CUKUP ya"] }, { acknowledgeRemovedDefaults: DEFAULT_PHRASES });
      expect(r2).toEqual({ ...defaults, sendStartMinute: 420, fu1OffsetMinutes: 90, optOutPhrases: ["selesai", "cukup ya"] });
      expect((await settingsRow())?.optout_phrases).toEqual(["selesai", "cukup ya"]);
      const a2 = await auditSince(mark, "follow_up_settings.updated");
      expect(a2).toHaveLength(2);
      expect(a2[1]!.metadata.changed).toEqual(["optOutPhrases"]);
      expect((a2[1]!.metadata.before as { optOutPhrases: string[] }).optOutPhrases).toEqual(defaults.optOutPhrases);
      expect((a2[1]!.metadata.after as { optOutPhrases: string[] }).optOutPhrases).toEqual(["selesai", "cukup ya"]);
      expect((await getFollowUpSettings()).timezone, "zona waktu tidak tersentuh").toBe("Asia/Jakarta");
      expect(await count("follow_up_settings"), "baris tunggal").toBe(1);
    });

    it("patch TANPA perubahan nyata (nilai sama, frasa hanya beda huruf/tanda baca) tidak menulis dan tidak mengaudit; nilai dan updated_at/updated_by utuh", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      // belum ada baris: patch yang sama dengan nilai bawaan mengembalikan nilai bawaan dan tidak diaudit (apakah baris bawaan ikut dibuat sengaja TIDAK diasersikan)
      const mark0 = await auditMark();
      expect(await updateFollowUpSettings(ctx, { fu1OffsetMinutes: 120 }), "patch = nilai bawaan").toEqual({ sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: DEFAULT_PHRASES, timezone: "Asia/Jakarta" });
      expect(await auditSince(mark0, "follow_up_settings.updated"), "tanpa perubahan nyata ⇒ tanpa audit").toHaveLength(0);
      await updateFollowUpSettings(ctx, { sendStartMinute: 420 });
      const row0 = await settingsRow();
      expect(row0).toBeTruthy();
      const mark = await auditMark();
      const same = await updateFollowUpSettings(ctx, { sendStartMinute: 420, optOutPhrases: DEFAULT_PHRASES.map((p) => `${p.toUpperCase()}!`) }); // daftar bawaan yang sama, hanya beda huruf besar dan tanda baca
      expect(same).toEqual({ sendStartMinute: 420, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: DEFAULT_PHRASES, timezone: "Asia/Jakarta" });
      const row1 = await settingsRow();
      expect(row1?.updated_at.getTime(), "updated_at tidak berubah").toBe(row0?.updated_at.getTime());
      expect(row1?.updated_by).toBe(row0?.updated_by);
      expect(await auditSince(mark, "follow_up_settings.updated")).toHaveLength(0);
      // pengguna lain mengulang nilai yang sama: tetap tanpa tulisan/audit, updated_by tidak berpindah
      const other = await svcUser("Pengelola lain", [{ permission: "followup.manage", scopeAll: true }]);
      await updateFollowUpSettings(other.ctx, { fu1OffsetMinutes: 120 });
      expect((await settingsRow())?.updated_by).toBe(w.manager.user.id);
      expect(await auditSince(mark, "follow_up_settings.updated")).toHaveLength(0);
    });

    it("patch tak sah ⇒ 400 FOLLOW_UP_SETTINGS_INVALID dengan daftar masalah; tanpa efek (juga tidak meninggalkan baris bawaan bila belum ada baris); nilai tersimpan utuh", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      const bad: [string, unknown][] = [
        ["patch kosong", {}], ["zona waktu", { timezone: "UTC" }], ["kunci tak dikenal", { fu2OffsetMinutes: 5 }], ["mulai ≥ berakhir", { sendStartMinute: 1300, sendEndMinute: 600 }],
        ["FU-1 di bawah batas", { fu1OffsetMinutes: 14 }], ["FU-1 di atas batas", { fu1OffsetMinutes: 1321 }], ["frasa terlalu pendek", { optOutPhrases: ["a"] }], ["frasa kembar", { optOutPhrases: ["Stop", "stop!"] }],
        ["daftar frasa kosong", { optOutPhrases: [] }], ["jam bukan bilangan bulat", { sendStartMinute: 480.5 }],
      ];
      const before = await snapshot();
      for (const [label, patch] of bad) {
        const e = await appErr(updateFollowUpSettings(ctx, patch as never), label);
        expect([e.status, e.code], label).toEqual([400, "FOLLOW_UP_SETTINGS_INVALID"]);
        const problems = (e.details as { problems?: unknown } | undefined)?.problems;
        expect(Array.isArray(problems) && problems.length >= 1 && problems.every((p) => typeof p === "string" && p.length > 0), `${label}: details.problems`).toBe(true);
        expect(e.message, label).toContain("Pengaturan follow-up tidak sah");
      }
      expect(await snapshot(), "penolakan sebelum ada baris: tidak meninggalkan baris bawaan maupun audit").toEqual(before);
      expect(await settingsRow()).toBeUndefined();
      // dengan baris yang sudah ada: nilai tersimpan utuh sesudah penolakan
      await updateFollowUpSettings(ctx, { sendStartMinute: 420, fu1OffsetMinutes: 90 });
      const row0 = await settingsRow();
      const mark = await auditMark();
      expect((await appErr(updateFollowUpSettings(ctx, { sendStartMinute: 1300, fu1OffsetMinutes: 60 }), "tak sah gabungan")).code).toBe("FOLLOW_UP_SETTINGS_INVALID");
      const row1 = await settingsRow();
      expect(row1).toMatchObject({ send_start_minute: 420, fu1_offset_minutes: 90 });
      expect(row1?.updated_at.getTime()).toBe(row0?.updated_at.getTime());
      expect(await auditSince(mark, "follow_up_settings.updated")).toHaveLength(0);
    });

    // Catatan (P115-1): tes ini menguji PENGGABUNGAN patch parsial tanpa `expectedVersion` (panggilan layanan lama: kunci baris menserialkan, patch yang tidak menyentuh field yang sama tidak saling menghapus).
    // Perlindungan terhadap simpan dari tampilan BASI (daftar frasa utuh dari halaman lama) ada di tests/integration/tahap6-followup-pengaturan-konkurensi.test.ts.
    it("dua pembaruan serentak yang berbeda bagian TIDAK saling menimpa (4 putaran): nilai akhir memuat keduanya; satu audit per perubahan; audit kedua menggabung ke hasil yang pertama", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      for (let round = 0; round < 4; round++) {
        const start = 400 + round * 10;
        const fu1 = 60 + round * 5;
        const mark = await auditMark();
        const [x, y] = await Promise.all([updateFollowUpSettings(ctx, { sendStartMinute: start }), updateFollowUpSettings(ctx, { fu1OffsetMinutes: fu1 })]);
        const final = await getFollowUpSettings();
        expect(final, `putaran ${round}: nilai akhir memuat kedua perubahan`).toMatchObject({ sendStartMinute: start, fu1OffsetMinutes: fu1, sendEndMinute: 1290 });
        const audits = await auditSince(mark, "follow_up_settings.updated");
        expect(audits, `putaran ${round}: dua audit`).toHaveLength(2);
        expect(audits.flatMap((a) => a.metadata.changed as string[]).sort(), `putaran ${round}`).toEqual(["fu1OffsetMinutes", "sendStartMinute"]);
        const afters = audits.map((a) => a.metadata.after as { sendStartMinute: number; fu1OffsetMinutes: number });
        expect(afters.filter((a) => a.sendStartMinute === start && a.fu1OffsetMinutes === fu1), `putaran ${round}: tepat satu audit berisi hasil gabungan`).toHaveLength(1);
        // hasil yang dikembalikan: yang terakhir menyimpan memuat keduanya
        expect([x, y].filter((r) => r.sendStartMinute === start && r.fu1OffsetMinutes === fu1), `putaran ${round}: satu hasil = gabungan`).toHaveLength(1);
      }
      expect(await count("follow_up_settings")).toBe(1);
    });

    it("jadwal yang sudah ada membawa rencana (snapshot) pengaturan saat dibuat dan TIDAK berubah oleh pembaruan sesudahnya; jadwal BARU memakai pengaturan baru (FU-1 = T+90 menit)", async () => {
      const w = await world();
      const t = T();
      const old = await scheduled(w, { triggerAt: t });
      const snapOld = (await scheduleRow(old.id)).plan_snapshot as { settings: { fu1OffsetMinutes: number; sendStartMinute: number; sendEndMinute: number } };
      expect(snapOld.settings).toMatchObject({ fu1OffsetMinutes: 120, sendStartMinute: 480, sendEndMinute: 1290 });
      await updateFollowUpSettings(w.manager.ctx, { fu1OffsetMinutes: 90 });
      expect(((await scheduleRow(old.id)).plan_snapshot as { settings: { fu1OffsetMinutes: number } }).settings.fu1OffsetMinutes, "snapshot jadwal lama utuh").toBe(120);
      expect(dueOf(await stepsOf(old.id), 1).getTime(), "due FU-1 jadwal lama utuh").toBe(addMin(t, 120).getTime());
      const fresh = await scheduled(w, { triggerAt: t });
      expect(dueOf(await stepsOf(fresh.id), 1).getTime(), "jadwal baru memakai offset baru").toBe(addMin(t, 90).getTime());
      expect(((await scheduleRow(fresh.id)).plan_snapshot as { settings: { fu1OffsetMinutes: number } }).settings.fu1OffsetMinutes).toBe(90);
    });
  });

  // ═════════════════════════════ (d) Teks FU-1/FU-2 ═════════════════════════════
  describe("@tahap-6 follow-up layanan: teks FU-1/FU-2 per tim (berversi, append-only)", () => {
    it("versi 1,2,… per (tim, langkah): terpisah antarlangkah dan antartim; versi lama utuh; versi aktif = nomor terbesar; teks dikembalikan = teks tersimpan", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      const a1 = await saveFollowUpText(ctx, { teamId: w.teamB, step: 1, body: TXT[1] });
      expect(a1).toMatchObject({ teamId: w.teamB, step: 1, versionNo: 1, body: TXT[1] });
      const b1 = await saveFollowUpText(ctx, { teamId: w.teamB, step: 2, body: TXT[2] });
      expect(b1, "langkah 2 mulai dari versi 1 (nomor terpisah per langkah)").toMatchObject({ step: 2, versionNo: 1 });
      const a2 = await saveFollowUpText(ctx, { teamId: w.teamB, step: 1, body: TXT[3] });
      expect(a2).toMatchObject({ step: 1, versionNo: 2, body: TXT[3] });
      const k2 = await saveFollowUpText(ctx, { teamId: w.teamK, step: 1, body: TXT[4] });
      expect(k2, "tim K sudah punya versi 1 dari penyiapan dunia ⇒ simpan berikutnya = versi 2 (nomor per tim)").toMatchObject({ teamId: w.teamK, step: 1, versionNo: 2 });
      expect([a1.id, b1.id, a2.id, k2.id].every((id) => /^[0-9a-f-]{36}$/.test(id))).toBe(true);
      expect(new Set([a1.id, b1.id, a2.id, k2.id]).size).toBe(4);

      const active = await getActiveTexts(getDb(), w.teamB);
      expect(active[1]).toEqual({ id: a2.id, versionNo: 2, body: TXT[3] });
      expect(active[2]).toEqual({ id: b1.id, versionNo: 1, body: TXT[2] });
      expect((await q("select body from follow_up_text_versions where id = $1", [a1.id]))[0].body, "versi lama utuh").toBe(TXT[1]);
      const rows = await q("select team_id, step, version_no from follow_up_text_versions where team_id = any($1::uuid[]) order by team_id, step, version_no", [[w.teamB, w.teamK]]);
      const key = (r: { team_id: string; step: number; version_no: number }) => `${r.team_id === w.teamB ? "B" : "K"}-${r.step}-${r.version_no}`;
      expect(rows.map(key).sort()).toEqual(["B-1-1", "B-1-2", "B-2-1", "K-1-1", "K-1-2", "K-2-1"]);
      expect((await getActiveTexts(getDb(), w.teamK))[1]?.versionNo, "versi aktif tim K langkah 1").toBe(2);
    });

    it("isi dinormalkan SEBELUM divalidasi dan disimpan: CRLF → LF dan spasi tepi dibuang; yang dikembalikan, disimpan, dan diaudit (panjang) sama", async () => {
      const w = await world();
      const mark = await auditMark();
      const raw = "  Halo,\r\nkami ingin memastikan semua sudah jelas.  ";
      const saved = await saveFollowUpText(w.manager.ctx, { teamId: w.teamB, step: 1, body: raw });
      expect(saved.body).toBe("Halo,\nkami ingin memastikan semua sudah jelas.");
      expect((await q("select body from follow_up_text_versions where id = $1", [saved.id]))[0].body).toBe(saved.body);
      const audit = await auditSince(mark, "follow_up_text.saved", saved.id);
      expect(audit).toHaveLength(1);
      expect(audit[0]!.metadata).toEqual({ teamId: w.teamB, step: 1, versionNo: 1, length: [...saved.body].length });
    });

    it("audit follow_up_text.saved: aktor pengelola, objek teks, metadata hanya teamId/step/versionNo/panjang — TANPA isi teks; juga tanpa isi di baris audit mana pun", async () => {
      const w = await world();
      const tag = letters(16);
      const body = `Halo, kami ingin memastikan semua sudah jelas. Kode uji ${tag}. (CONTOH)`;
      const mark = await auditMark();
      const saved = await saveFollowUpText(w.manager.ctx, { teamId: w.teamB, step: 2, body });
      const rows = await auditSince(mark, "follow_up_text.saved");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ actor_user_id: w.manager.user.id, actor_label: w.manager.user.email, object_type: "follow_up_text", object_id: saved.id, result: "success" });
      expect(Object.keys(rows[0]!.metadata).sort()).toEqual(["length", "step", "teamId", "versionNo"]);
      expect(JSON.stringify(rows[0]).includes(tag), "isi teks tidak ada di baris audit").toBe(false);
      expect(await auditHasNoChatText([tag, body], { allActions: true }), "isi teks tidak ada di audit mana pun").toBe(true);
    });

    it("append-only DI DATABASE: UPDATE dan DELETE versi ditolak trigger (42501) walau oleh pemilik tabel; INSERT versi baru boleh; nomor versi yang sama ditolak unik; baris utuh", async () => {
      const w = await world();
      const v1 = await saveFollowUpText(w.manager.ctx, { teamId: w.teamB, step: 1, body: TXT[1] });
      await expect(ownerQuery("update follow_up_text_versions set body = $2 where id = $1", [v1.id, "diubah paksa"])).rejects.toMatchObject({ code: "42501" });
      await expect(ownerQuery("update follow_up_text_versions set version_no = 9 where id = $1", [v1.id])).rejects.toMatchObject({ code: "42501" });
      await expect(ownerQuery("delete from follow_up_text_versions where id = $1", [v1.id])).rejects.toMatchObject({ code: "42501" });
      await expect(ownerQuery("delete from follow_up_text_versions where team_id = $1", [w.teamB])).rejects.toMatchObject({ code: "42501" });
      expect((await q("select version_no, body from follow_up_text_versions where id = $1", [v1.id]))[0]).toEqual({ version_no: 1, body: TXT[1] });
      await ownerQuery("insert into follow_up_text_versions(team_id, step, version_no, body) values($1, 1, 2, $2)", [w.teamB, TXT[2]]); // menambah versi = boleh
      await expect(ownerQuery("insert into follow_up_text_versions(team_id, step, version_no, body) values($1, 1, 2, $2)", [w.teamB, TXT[3]])).rejects.toMatchObject({ code: "23505" });
      expect((await getActiveTexts(getDb(), w.teamB))[1]).toMatchObject({ versionNo: 2, body: TXT[2] });
      expect(await count("follow_up_text_versions", "team_id = $1", [w.teamB])).toBe(2);
    });

    it("dua simpan serentak untuk (tim, langkah) yang sama ⇒ versi berbeda berurutan tanpa pelanggaran unik (4 putaran, kedua langkah)", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      for (let round = 0; round < 4; round++) {
        const step = round % 2 === 0 ? 1 : 2;
        const [x, y] = await Promise.all([
          saveFollowUpText(ctx, { teamId: w.teamB, step, body: TXT[1 + (round % 2)]! }),
          saveFollowUpText(ctx, { teamId: w.teamB, step, body: TXT[3 + (round % 2)]! }),
        ]);
        const [lo, hi] = [x.versionNo, y.versionNo].sort((a, b) => a - b);
        expect(hi! - lo!, `putaran ${round}: dua versi berurutan`).toBe(1);
        expect(x.id).not.toBe(y.id);
      }
      for (const step of [1, 2]) {
        const rows = await q("select version_no from follow_up_text_versions where team_id = $1 and step = $2 order by version_no", [w.teamB, step]);
        expect(rows.map((r) => r.version_no), `langkah ${step}: nomor 1..4 tanpa celah`).toEqual([1, 2, 3, 4]);
      }
    });

    describe("@tahap-6 isi terlarang ⇒ 400 FOLLOW_UP_TEXT_INVALID menyebut KATEGORI, bukan isi (D-15; satu tes per kategori)", () => {
      const CASES: [kategori: string, body: string, pola: RegExp, bocor: string][] = [
        ["harga", "Biayanya Rp 1.500.000 ya", /harga|nominal/, "1.500.000"],
        ["tautan", "Daftar di https://contoh.invalid/daftar ya", /tautan/, "contoh.invalid"],
        ["tanggal", "Pelatihan mulai 20 Januari 2027", /tanggal/, "Januari"],
        ["janji waktu", "Kami hubungi dalam 5 menit", /waktu/, "5 menit"],
        ["promo", "Program ini ada diskon spesial", /promo/, "diskon"],
        ["nomor telepon", "Hubungi 15550100123 ya", /telepon/, "15550100123"],
        ["penanda isian", "Halo {nama}, apa kabar", /penanda isian/, "{nama}"],
      ];
      for (const [kategori, body, pola, bocor] of CASES) {
        it(`kategori ${kategori}: ditolak 400, pesan menyebut kategori dan tidak mengutip isi; tidak ada versi/audit baru (langkah 1 dan 2)`, async () => {
          const w = await world();
          const before = await snapshot();
          for (const step of [1, 2]) {
            const e = await appErr(saveFollowUpText(w.manager.ctx, { teamId: w.teamB, step, body }), `${kategori} / langkah ${step}`);
            expect([e.status, e.code], `${kategori} / langkah ${step}`).toEqual([400, "FOLLOW_UP_TEXT_INVALID"]);
            expect(e.message, "pesan menyebut kategori").toMatch(pola);
            expect(e.message.includes(bocor), `pesan galat tidak boleh mengutip isi (${bocor})`).toBe(false);
            const d = e.details as { step: number; problem: string };
            expect(d.step).toBe(step);
            expect(d.problem).toMatch(pola);
            expect(d.problem.includes(bocor)).toBe(false);
          }
          expect(await snapshot(), "tanpa versi, tanpa audit").toEqual(before);
          expect(await count("follow_up_text_versions", "team_id = $1", [w.teamB])).toBe(0);
        });
      }
    });

    it("teks kosong/spasi saja, bukan teks, dan melebihi 400 karakter ⇒ 400 FOLLOW_UP_TEXT_INVALID; tepat 400 karakter diterima", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      for (const [label, body] of [["kosong", ""], ["spasi dan baris baru", "  \r\n \t "], ["bukan teks", undefined as unknown as string], ["null", null as unknown as string]] as const) {
        const e = await appErr(saveFollowUpText(ctx, { teamId: w.teamB, step: 1, body }), label);
        expect([e.status, e.code], label).toEqual([400, "FOLLOW_UP_TEXT_INVALID"]);
        expect(e.message, label).toMatch(/kosong/);
      }
      const tooLong = await appErr(saveFollowUpText(ctx, { teamId: w.teamB, step: 1, body: "a".repeat(401) }), "401 karakter");
      expect([tooLong.status, tooLong.code]).toEqual([400, "FOLLOW_UP_TEXT_INVALID"]);
      expect(tooLong.message).toMatch(/400/);
      expect(await count("follow_up_text_versions", "team_id = $1", [w.teamB]), "belum ada versi yang tersimpan").toBe(0);
      const ok = await saveFollowUpText(ctx, { teamId: w.teamB, step: 1, body: "a".repeat(400) });
      expect([...ok.body]).toHaveLength(400);
      expect(ok.versionNo).toBe(1);
    });

    it("langkah selain 1 atau 2 ⇒ 400 FOLLOW_UP_STEP_INVALID (0, 3, -1, 1.5, \"1\", null, undefined, NaN); tanpa versi/audit", async () => {
      const w = await world();
      const before = await snapshot();
      for (const step of [0, 3, -1, 1.5, "1", null, undefined, Number.NaN]) {
        const e = await appErr(saveFollowUpText(w.manager.ctx, { teamId: w.teamB, step: step as unknown as number, body: TXT[1] }), `langkah ${String(step)}`);
        expect([e.status, e.code], `langkah ${String(step)}`).toEqual([400, "FOLLOW_UP_STEP_INVALID"]);
      }
      expect(await snapshot()).toEqual(before);
    });

    it("tim tidak ada, id bukan UUID, atau tim nonaktif ⇒ 400 TEAM_INVALID; tanpa versi/audit", async () => {
      const w = await world();
      const before = await snapshot();
      for (const teamId of [randomUUID(), "bukan-uuid", ""]) {
        const e = await appErr(saveFollowUpText(w.manager.ctx, { teamId, step: 1, body: TXT[1] }), `tim ${teamId}`);
        expect([e.status, e.code], `tim ${JSON.stringify(teamId)}`).toEqual([400, "TEAM_INVALID"]);
      }
      await ownerQuery("update teams set is_active = false where id = $1", [w.teamB]);
      const e = await appErr(saveFollowUpText(w.manager.ctx, { teamId: w.teamB, step: 1, body: TXT[1] }), "tim nonaktif");
      expect([e.status, e.code], "tim nonaktif").toEqual([400, "TEAM_INVALID"]);
      expect(await snapshot()).toEqual(before);
    });
  });

  // ═════════════════════════════ (e) Aktivasi tim ═════════════════════════════
  describe("@tahap-6 follow-up layanan: aktivasi follow-up per tim (D-60)", () => {
    it("mengaktifkan tanpa kedua teks sah ⇒ 409 FOLLOW_UP_TEKS_BELUM_LENGKAP (menyebut langkah yang kurang); hanya setelah FU-1 DAN FU-2 tersimpan berhasil (audit dengan nomor versi); idempoten", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      const mark = await auditMark();
      const e0 = await appErr(setTeamFollowUpEnabled(ctx, w.teamB, true), "tanpa teks");
      expect([e0.status, e0.code]).toEqual([409, "FOLLOW_UP_TEKS_BELUM_LENGKAP"]);
      expect((e0.details as { problems: string[] }).problems).toEqual(["Teks FU-1 belum diisi.", "Teks FU-2 belum diisi."]);
      expect(e0.message).toContain("Teks FU-1 belum diisi.");
      expect(e0.message).toContain("Teks FU-2 belum diisi.");
      expect(await count("follow_up_team_settings", "team_id = $1", [w.teamB]), "penolakan tidak menulis baris tim").toBe(0);

      await saveFollowUpText(ctx, { teamId: w.teamB, step: 1, body: TXT[1] });
      const e1 = await appErr(setTeamFollowUpEnabled(ctx, w.teamB, true), "hanya FU-1");
      expect([e1.status, e1.code]).toEqual([409, "FOLLOW_UP_TEKS_BELUM_LENGKAP"]);
      expect((e1.details as { problems: string[] }).problems).toEqual(["Teks FU-2 belum diisi."]);
      expect(await auditSince(mark, "follow_up_team.enabled")).toHaveLength(0);
      expect((await isTeamFollowUpReady(getDb(), w.teamB)).ready).toBe(false);

      await saveFollowUpText(ctx, { teamId: w.teamB, step: 2, body: TXT[2] });
      const on = await setTeamFollowUpEnabled(ctx, w.teamB, true);
      expect(on).toEqual({ teamId: w.teamB, enabled: true, changed: true, canceledSchedules: 0 });
      expect((await q("select enabled, updated_by from follow_up_team_settings where team_id = $1", [w.teamB]))[0]).toEqual({ enabled: true, updated_by: w.manager.user.id });
      const audit = await auditSince(mark, "follow_up_team.enabled", w.teamB);
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ actor_user_id: w.manager.user.id, object_type: "follow_up_team", result: "success" });
      expect(audit[0]!.metadata).toEqual({ teamId: w.teamB, versions: { 1: 1, 2: 1 } });
      expect(await isTeamFollowUpReady(getDb(), w.teamB)).toMatchObject({ ready: true, enabled: true });

      const again = await setTeamFollowUpEnabled(ctx, w.teamB, true);
      expect(again).toEqual({ teamId: w.teamB, enabled: true, changed: false, canceledSchedules: 0 });
      expect(await auditSince(mark, "follow_up_team.enabled"), "idempoten: tidak diaudit ulang").toHaveLength(1);
    });

    it("teks tersimpan yang KINI tidak lolos validasi (versi terbaru lewat SQL) menghalangi aktivasi dengan 409 dan menyebut langkahnya; versi sah berikutnya membukanya lagi", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      await saveFollowUpText(ctx, { teamId: w.teamB, step: 1, body: TXT[1] });
      await saveFollowUpText(ctx, { teamId: w.teamB, step: 2, body: TXT[2] });
      expect(await addFuText(w.teamB, 1, "Biayanya Rp 1.500.000 ya"), "versi aktif FU-1 menjadi tak sah (aturan diperketat/data lama)").toBe(2);
      const e = await appErr(setTeamFollowUpEnabled(ctx, w.teamB, true), "teks tak sah");
      expect([e.status, e.code]).toEqual([409, "FOLLOW_UP_TEKS_BELUM_LENGKAP"]);
      const problems = (e.details as { problems: string[] }).problems;
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/^Teks FU-1 tidak lolos validasi: /);
      expect(e.message.includes("1.500.000"), "pesan tidak mengutip isi teks").toBe(false);
      expect(await count("follow_up_team_settings", "team_id = $1", [w.teamB])).toBe(0);
      const fixed = await saveFollowUpText(ctx, { teamId: w.teamB, step: 1, body: TXT[3] });
      expect(fixed.versionNo).toBe(3);
      expect(await setTeamFollowUpEnabled(ctx, w.teamB, true)).toMatchObject({ enabled: true, changed: true });
    });

    it("menonaktifkan membatalkan SEMUA jadwal aktif tim itu saja (tim_dinonaktifkan; langkah ikut batal; audit follow_up.cancelled oleh pengelola) dan tim lain tidak tersentuh; teks utuh; tidak terkirim ke tim yang dimatikan", async () => {
      const w = await world();
      const a = await scheduled(w); // tim A
      const k1 = await scheduled(w, { team: w.teamK }); // tim K
      const k2 = await scheduled(w, { team: w.teamK });
      const textsBefore = await count("follow_up_text_versions");
      const mark = await auditMark();
      const off = await setTeamFollowUpEnabled(w.manager.ctx, w.teamK, false);
      expect(off).toEqual({ teamId: w.teamK, enabled: false, changed: true, canceledSchedules: 2 });
      for (const x of [k1, k2]) {
        expect(await scheduleOf(x.s.conversationId), "jadwal tim K").toEqual([{ id: x.id, status: "batal", cancelReason: "tim_dinonaktifkan" }]);
        expect((await stepsOf(x.id)).map((st) => [st.status, st.reason]), "langkah ikut batal").toEqual([["batal", "tim_dinonaktifkan"], ["batal", "tim_dinonaktifkan"]]);
        const cancelled = await auditSince(mark, "follow_up.cancelled", x.id);
        expect(cancelled).toHaveLength(1);
        expect(cancelled[0]).toMatchObject({ actor_user_id: w.manager.user.id, actor_label: w.manager.user.email });
        expect(cancelled[0]!.metadata).toMatchObject({ conversationId: x.s.conversationId, reason: "tim_dinonaktifkan", reasonBase: "tim_dinonaktifkan" });
      }
      expect(await scheduleOf(a.s.conversationId), "tim A tidak tersentuh").toEqual([{ id: a.id, status: "aktif", cancelReason: null }]);
      expect((await stepsOf(a.id)).map((st) => st.status)).toEqual(["terjadwal", "terjadwal"]);
      expect((await q("select enabled from follow_up_team_settings where team_id = $1", [w.teamK]))[0].enabled).toBe(false);
      expect((await q("select enabled from follow_up_team_settings where team_id = $1", [w.teamA]))[0].enabled).toBe(true);
      expect(await count("follow_up_text_versions"), "teks tidak dihapus").toBe(textsBefore);
      const audit = await auditSince(mark, "follow_up_team.disabled", w.teamK);
      expect(audit).toHaveLength(1);
      expect(audit[0]!.metadata).toEqual({ teamId: w.teamK, canceledSchedules: 2 });

      // dampaknya nyata: pada waktu jatuh tempo hanya tim A yang mengirim
      const r = await runAt(a.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1 });
      expect(await fuMessages(a.s.conversationId)).toHaveLength(1);
      expect(await fuMessages(k1.s.conversationId)).toEqual([]);
      expect(await fuMessages(k2.s.conversationId)).toEqual([]);
      expect(mock.sends()).toHaveLength(1);

      // idempoten: dimatikan lagi ⇒ tidak berubah dan tidak diaudit ulang
      const again = await setTeamFollowUpEnabled(w.manager.ctx, w.teamK, false);
      expect(again).toEqual({ teamId: w.teamK, enabled: false, changed: false, canceledSchedules: 0 });
      expect(await auditSince(mark, "follow_up_team.disabled")).toHaveLength(1);
    });

    it("mengaktifkan KEMBALI tidak menghidupkan jadwal yang sudah batal dan tidak membuat jadwal untuk percakapan lama (tanpa backfill): 0 jadwal baru, 0 pesan follow_up", async () => {
      const w = await world();
      const k = await scheduled(w, { team: w.teamK });
      await setTeamFollowUpEnabled(w.manager.ctx, w.teamK, false);
      expect((await scheduleOf(k.s.conversationId))[0]).toMatchObject({ status: "batal", cancelReason: "tim_dinonaktifkan" });
      const on = await setTeamFollowUpEnabled(w.manager.ctx, w.teamK, true);
      expect(on).toMatchObject({ enabled: true, changed: true, canceledSchedules: 0 });
      expect(await scheduleOf(k.s.conversationId), "jadwal lama tetap batal; tidak ada jadwal baru").toEqual([{ id: k.id, status: "batal", cancelReason: "tim_dinonaktifkan" }]);
      expect(await count("follow_up_schedules")).toBe(1);
      const r = await runAt(addMin(k.due1, 1));
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0 });
      expect(await fuMessages(k.s.conversationId)).toEqual([]);
      expect(mock.sends()).toHaveLength(0);
    });

    it("menonaktifkan tim yang belum punya baris: tanpa perubahan, tanpa baris baru, tanpa audit; tim tak ada ⇒ 400 TEAM_INVALID; mengaktifkan tim nonaktif ⇒ 400, tetapi tim nonaktif tetap dapat dimatikan follow-upnya", async () => {
      const w = await world();
      const mark = await auditMark();
      expect(await setTeamFollowUpEnabled(w.manager.ctx, w.teamB, false)).toEqual({ teamId: w.teamB, enabled: false, changed: false, canceledSchedules: 0 });
      expect(await count("follow_up_team_settings", "team_id = $1", [w.teamB])).toBe(0);
      for (const enabled of [true, false]) {
        const e = await appErr(setTeamFollowUpEnabled(w.manager.ctx, randomUUID(), enabled), `tim acak enabled=${enabled}`);
        expect([e.status, e.code], `tim acak enabled=${enabled}`).toEqual([400, "TEAM_INVALID"]);
      }
      expect((await appErr(setTeamFollowUpEnabled(w.manager.ctx, "bukan-uuid", true), "bukan UUID")).code).toBe("TEAM_INVALID");
      await ownerQuery("update teams set is_active = false where id = $1", [w.teamK]);
      const inactive = await appErr(setTeamFollowUpEnabled(w.manager.ctx, w.teamK, true), "tim nonaktif");
      expect([inactive.status, inactive.code]).toEqual([400, "TEAM_INVALID"]);
      expect(await setTeamFollowUpEnabled(w.manager.ctx, w.teamK, false), "tim nonaktif tetap dapat dimatikan").toMatchObject({ enabled: false, changed: true });
      expect(await auditSince(mark, "follow_up_team.enabled")).toHaveLength(0);
      expect(await auditSince(mark, "follow_up_team.disabled")).toHaveLength(1);
    });

    it("isTeamFollowUpReady/getTeamFollowUpState pada berbagai keadaan: siap; tim tak ada; belum diaktifkan; baris mati; teks FU-2 kosong; teks tersimpan kini tak sah", async () => {
      const w = await world();
      // siap (tim A dari dunia uji)
      const ok = await isTeamFollowUpReady(getDb(), w.teamA);
      expect(ok).toMatchObject({ ready: true, enabled: true });
      expect("problem" in ok, "siap ⇒ tanpa alasan").toBe(false);
      expect(ok.texts[1]).toMatchObject({ versionNo: 1, body: FU_TEXT_1 });
      expect(ok.texts[2]).toMatchObject({ versionNo: 1, body: FU_TEXT_2 });
      expect(await getTeamFollowUpState(getDb(), w.teamA)).toMatchObject({ teamId: w.teamA, exists: true, active: true, enabled: true, ready: true, textProblems: { 1: null, 2: null } });
      // tim tidak ada
      const ghost = await isTeamFollowUpReady(getDb(), randomUUID());
      expect(ghost).toMatchObject({ ready: false, enabled: false, problem: "Tim tidak ditemukan." });
      expect(ghost.texts).toEqual({ 1: null, 2: null });
      // tim B: tanpa baris pengaturan dan tanpa teks ⇒ "belum diaktifkan" didahulukan sebelum alasan teks
      expect(await isTeamFollowUpReady(getDb(), w.teamB)).toMatchObject({ ready: false, enabled: false, problem: "Follow-up belum diaktifkan untuk tim ini." });
      // baris ada tetapi mati, teks lengkap
      await makeTeamReady(w.teamB, { enabled: false });
      const off = await isTeamFollowUpReady(getDb(), w.teamB);
      expect(off).toMatchObject({ ready: false, enabled: false, problem: "Follow-up belum diaktifkan untuk tim ini." });
      expect(off.texts[1]?.versionNo).toBe(1);
      expect(off.texts[2]?.versionNo).toBe(1);
      // diaktifkan, teks FU-1 ada tetapi FU-2 tidak ada (tim baru)
      const teamC = await makeTeam("Tim Uji Tanpa FU-2");
      await makeTeamReady(teamC, { text2: null });
      const noFu2 = await isTeamFollowUpReady(getDb(), teamC);
      expect(noFu2).toMatchObject({ ready: false, enabled: true, problem: "Teks FU-2 belum diisi." });
      expect(noFu2.texts[1]).not.toBeNull();
      expect(noFu2.texts[2]).toBeNull();
      expect(await getTeamFollowUpState(getDb(), teamC)).toMatchObject({ ready: false, textProblems: { 1: null, 2: "Teks FU-2 belum diisi." } });
      // teks FU-1 versi terbaru kini tak sah (data lama/aturan diperketat): divalidasi ULANG, FU-2 tetap sah
      expect(await addFuText(w.teamA, 1, "Biayanya Rp 1.500.000 ya")).toBe(2);
      const stale = await isTeamFollowUpReady(getDb(), w.teamA);
      expect(stale).toMatchObject({ ready: false, enabled: true });
      expect(stale.problem).toMatch(/^Teks FU-1 tidak lolos validasi: /);
      expect(stale.texts[1]?.versionNo).toBe(2);
      const state = await getTeamFollowUpState(getDb(), w.teamA);
      expect(state).toMatchObject({ ready: false, enabled: true, textProblems: { 2: null } });
      expect(state.textProblems[1]).toMatch(/^Teks FU-1 tidak lolos validasi: /);
    });

    it("tim dinonaktifkan di tabel teams (is_active=false) ⇒ enabled EFEKTIF false dan ready false walau baris follow-up masih enabled dan teks lengkap", async () => {
      const w = await world();
      expect((await isTeamFollowUpReady(getDb(), w.teamA)).ready).toBe(true);
      await ownerQuery("update teams set is_active = false where id = $1", [w.teamA]);
      const r = await isTeamFollowUpReady(getDb(), w.teamA);
      expect(r).toMatchObject({ ready: false, enabled: false, problem: "Tim nonaktif." });
      expect((await q("select enabled from follow_up_team_settings where team_id = $1", [w.teamA]))[0].enabled, "baris follow-up tidak diubah oleh status tim").toBe(true);
      expect(await getTeamFollowUpState(getDb(), w.teamA)).toMatchObject({ exists: true, active: false, enabled: true, ready: false });
      // jadwal baru untuk tim nonaktif tidak lahir (bukti efek ke penjadwal)
      const s = await seed(w, { team: w.teamA });
      expect(s.scheduleId).toBeNull();
      expect(s.scheduleReason).toBe("tim_tidak_aktif");
    });
  });

  // ═════════════════════════════ (f) Kendali chat ═════════════════════════════
  describe("@tahap-6 follow-up layanan: kendali per chat — jeda dan opt-out (D-61)", () => {
    it("jeda: membatalkan jadwal aktif (jeda_chat; langkah ikut batal); audit hanya saat berubah; ulang = idempoten; melanjutkan TIDAK menghidupkan jadwal batal; melanjutkan tanpa jeda tidak membuat baris", async () => {
      const w = await world();
      const x = await scheduled(w);
      const conv = x.s.conversationId;
      const c = w.controller;
      const mark = await auditMark();

      const r1 = await setFollowUpPaused(c.ctx, conv, true);
      expect(r1).toEqual({ paused: true, changed: true, canceled: 1 });
      expect(await scheduleOf(conv)).toEqual([{ id: x.id, status: "batal", cancelReason: "jeda_chat" }]);
      expect((await stepsOf(x.id)).map((st) => [st.status, st.reason])).toEqual([["batal", "jeda_chat"], ["batal", "jeda_chat"]]);
      expect(await getChatControls(getDb(), conv)).toMatchObject({ paused: true, optedOut: false, optOutSource: null });
      expect((await controlsRow(conv))?.paused_by).toBe(c.user.id);
      const paused = await auditSince(mark, "follow_up.paused", conv);
      expect(paused).toHaveLength(1);
      expect(paused[0]).toMatchObject({ actor_user_id: c.user.id, actor_label: c.user.email, object_type: "conversation", result: "success" });
      expect(paused[0]!.metadata).toEqual({ conversationId: conv, channelId: w.chA.id });
      const cancelled = await auditSince(mark, "follow_up.cancelled", x.id);
      expect(cancelled).toHaveLength(1);
      expect(cancelled[0]).toMatchObject({ actor_user_id: c.user.id });
      expect(cancelled[0]!.metadata).toMatchObject({ reason: "jeda_chat", reasonBase: "jeda_chat", conversationId: conv });

      const r2 = await setFollowUpPaused(c.ctx, conv, true);
      expect(r2, "jeda yang sama: idempoten").toEqual({ paused: true, changed: false, canceled: 0 });
      expect(await auditSince(mark, "follow_up.paused")).toHaveLength(1);
      expect(await auditSince(mark, "follow_up.cancelled")).toHaveLength(1);

      const r3 = await setFollowUpPaused(c.ctx, conv, false);
      expect(r3).toEqual({ paused: false, changed: true, canceled: 0 });
      expect(await getChatControls(getDb(), conv)).toMatchObject({ paused: false, pausedAt: null });
      expect((await controlsRow(conv))?.paused_by).toBeNull();
      const resumed = await auditSince(mark, "follow_up.resumed", conv);
      expect(resumed).toHaveLength(1);
      expect(resumed[0]).toMatchObject({ actor_user_id: c.user.id });
      expect(await scheduleOf(conv), "melanjutkan jeda TIDAK menghidupkan jadwal yang batal").toEqual([{ id: x.id, status: "batal", cancelReason: "jeda_chat" }]);
      const run = await runAt(x.due1);
      expect(run, JSON.stringify(run)).toMatchObject({ claimed: 0, sent: 0 });
      expect(await fuMessages(conv)).toEqual([]);
      expect(mock.sends()).toHaveLength(0);

      expect(await setFollowUpPaused(c.ctx, conv, false), "lanjut yang sama: idempoten").toEqual({ paused: false, changed: false, canceled: 0 });
      expect(await auditSince(mark, "follow_up.resumed")).toHaveLength(1);
      // percakapan tanpa baris kendali: "lanjut" tidak membuat baris dan tidak mengaudit
      const other = await seed(w, { schedule: false });
      expect(await setFollowUpPaused(c.ctx, other.conversationId, false)).toEqual({ paused: false, changed: false, canceled: 0 });
      expect(await controlsRow(other.conversationId)).toBeUndefined();
      expect(await auditSince(mark, "follow_up.resumed")).toHaveLength(1);
      expect(await controlsInconsistent()).toBe(0);
    });

    it("jeda pada percakapan TANPA jadwal: berubah tetapi tidak ada yang dibatalkan (canceled 0, tanpa audit follow_up.cancelled); getChatControls mencerminkan; pelaku tercatat", async () => {
      const w = await world();
      const s = await seed(w, { schedule: false });
      const mark = await auditMark();
      expect(await getChatControls(getDb(), s.conversationId)).toEqual({ paused: false, pausedAt: null, optedOut: false, optedOutAt: null, optOutSource: null, optOutRevokedAt: null });
      expect(await setFollowUpPaused(w.manager.ctx, s.conversationId, true)).toEqual({ paused: true, changed: true, canceled: 0 });
      const ctl = await getChatControls(getDb(), s.conversationId);
      expect(ctl.paused).toBe(true);
      expect(ctl.pausedAt).toBeInstanceOf(Date);
      expect((await controlsRow(s.conversationId))?.paused_by).toBe(w.manager.user.id);
      expect(await auditSince(mark, "follow_up.paused", s.conversationId)).toHaveLength(1);
      expect(await auditSince(mark, "follow_up.cancelled")).toHaveLength(0);
      expect(await count("follow_up_schedules")).toBe(0);
    });

    it("opt-out manual admin: sumber admin (message/phrase kosong, opt_out_by = pelaku), jadwal batal 'opt_out', AI TETAP aktif, audit follow_up.opt_out_set; idempoten; dicabut ⇒ kolom kosong + audit opt_out_revoked, jadwal lama TIDAK hidup, idempoten", async () => {
      const w = await world();
      const x = await scheduled(w);
      const conv = x.s.conversationId;
      const c = w.controller;
      const mark = await auditMark();

      const r1 = await setFollowUpOptOut(c.ctx, conv, true);
      expect(r1).toEqual({ optedOut: true, changed: true, canceled: 1 });
      const row = await controlsRow(conv);
      expect(row).toMatchObject({ opt_out_source: "admin", opt_out_message_id: null, opt_out_phrase: null, opt_out_by: c.user.id, paused_at: null });
      expect(row?.opted_out_at).toBeInstanceOf(Date);
      expect(await getChatControls(getDb(), conv)).toMatchObject({ optedOut: true, optOutSource: "admin", paused: false });
      expect(await scheduleOf(conv)).toEqual([{ id: x.id, status: "batal", cancelReason: "opt_out" }]);
      expect(await convOf(conv), "opt-out tidak mematikan AI (D-61)").toMatchObject({ ai_status: "aktif", ai_version: 0, ai_off_reason: null });
      const set = await auditSince(mark, "follow_up.opt_out_set", conv);
      expect(set).toHaveLength(1);
      expect(set[0]).toMatchObject({ actor_user_id: c.user.id, actor_label: c.user.email });
      expect(set[0]!.metadata).toEqual({ conversationId: conv, channelId: w.chA.id, source: "admin" });
      expect(await controlsInconsistent()).toBe(0);

      const at0 = row?.opted_out_at?.getTime();
      expect(await setFollowUpOptOut(c.ctx, conv, true), "opt-out yang sama: idempoten").toEqual({ optedOut: true, changed: false, canceled: 0 });
      expect((await controlsRow(conv))?.opted_out_at?.getTime(), "waktu semula tidak ditimpa").toBe(at0);
      expect(await auditSince(mark, "follow_up.opt_out_set")).toHaveLength(1);

      const r2 = await setFollowUpOptOut(c.ctx, conv, false);
      expect(r2).toEqual({ optedOut: false, changed: true, canceled: 0 });
      expect(await controlsRow(conv)).toMatchObject({ opted_out_at: null, opt_out_source: null, opt_out_message_id: null, opt_out_phrase: null, opt_out_by: null });
      expect(await getChatControls(getDb(), conv)).toMatchObject({ optedOut: false, optedOutAt: null, optOutSource: null, optOutRevokedAt: expect.any(Date) }); // pencabutan eksplisit tercatat (perbaikan KRM-02)
      const revoked = await auditSince(mark, "follow_up.opt_out_revoked", conv);
      expect(revoked).toHaveLength(1);
      expect(revoked[0]).toMatchObject({ actor_user_id: c.user.id });
      expect(revoked[0]!.metadata).toMatchObject({ conversationId: conv, channelId: w.chA.id, previousSource: "admin" });
      expect(typeof revoked[0]!.metadata.previousOptedOutAt).toBe("string");
      expect(await scheduleOf(conv), "pencabutan TIDAK menghidupkan jadwal lama").toEqual([{ id: x.id, status: "batal", cancelReason: "opt_out" }]);
      const run = await runAt(x.due1);
      expect(run, JSON.stringify(run)).toMatchObject({ claimed: 0, sent: 0 });
      expect(mock.sends()).toHaveLength(0);
      expect(await controlsInconsistent()).toBe(0);

      expect(await setFollowUpOptOut(c.ctx, conv, false), "cabut yang sama: idempoten").toEqual({ optedOut: false, changed: false, canceled: 0 });
      expect(await auditSince(mark, "follow_up.opt_out_revoked")).toHaveLength(1);
      // dicabut ⇒ balasan AI BERIKUTNYA (pemicu baru; pemicu lama tetap terikat ke jadwal batal) dapat membuat jadwal baru
      const turn2 = await seedRepliedConversation(w, { conversationId: conv, triggerAt: addMin(x.s.triggerAt, 200) });
      expect(turn2.scheduleId, `jadwal baru sesudah pencabutan (alasan: ${turn2.scheduleReason})`).toBeTruthy();
      expect(turn2.scheduleId).not.toBe(x.id);
      const all = await scheduleOf(conv);
      expect(all).toHaveLength(2);
      expect(all[0]).toEqual({ id: turn2.scheduleId, status: "aktif", cancelReason: null }); // terbaru dulu
      expect(all[1]).toEqual({ id: x.id, status: "batal", cancelReason: "opt_out" });
    });

    it("opt-out PELANGGAN (recordCustomerOptOut) dapat dicabut admin (previousSource pelanggan); opt-out admin atas yang sudah opt-out pelanggan tidak menimpa sumber/waktu dan tidak mengaudit ulang tetapi tetap membatalkan sisa jadwal", async () => {
      const w = await world();
      const x = await scheduled(w);
      const conv = x.s.conversationId;
      const mark = await auditMark();
      const rec = await recordCustomerOptOut(getDb(), { conversationId: conv, messageId: x.s.triggerMessageId, phrase: "stop" });
      expect(rec).toEqual({ recorded: true });
      const row = await controlsRow(conv);
      expect(row).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: x.s.triggerMessageId, opt_out_phrase: "stop", opt_out_by: null });
      expect((await scheduleOf(conv))[0], "recordCustomerOptOut sendiri tidak membatalkan (hook yang membatalkan)").toMatchObject({ status: "aktif" });
      const sysAudit = await auditSince(mark, "follow_up.opt_out_set", conv);
      expect(sysAudit).toHaveLength(1);
      expect(sysAudit[0]).toMatchObject({ actor_label: "sistem:follow-up", actor_user_id: null });
      expect(sysAudit[0]!.metadata).toEqual({ conversationId: conv, source: "pelanggan", phrase: "stop", messageId: x.s.triggerMessageId });

      const adminOn = await setFollowUpOptOut(w.controller.ctx, conv, true);
      expect(adminOn, "sudah opt-out ⇒ tidak berubah; sisa jadwal tetap dibatalkan").toEqual({ optedOut: true, changed: false, canceled: 1 });
      expect(await scheduleOf(conv)).toEqual([{ id: x.id, status: "batal", cancelReason: "opt_out" }]);
      const row2 = await controlsRow(conv);
      expect(row2).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: x.s.triggerMessageId, opt_out_by: null });
      expect(row2?.opted_out_at?.getTime(), "waktu opt-out pelanggan tidak ditimpa").toBe(row?.opted_out_at?.getTime());
      expect(await auditSince(mark, "follow_up.opt_out_set"), "tidak diaudit ulang").toHaveLength(1);

      const revoke = await setFollowUpOptOut(w.controller.ctx, conv, false);
      expect(revoke).toEqual({ optedOut: false, changed: true, canceled: 0 });
      const revoked = await auditSince(mark, "follow_up.opt_out_revoked", conv);
      expect(revoked).toHaveLength(1);
      expect(revoked[0]!.metadata).toMatchObject({ previousSource: "pelanggan", conversationId: conv });
      expect(await controlsRow(conv)).toMatchObject({ opted_out_at: null, opt_out_source: null, opt_out_message_id: null, opt_out_phrase: null, opt_out_by: null });
      expect(await controlsInconsistent()).toBe(0);
    });

    it("jeda dan opt-out saling bebas: opt-out tetap berlaku sesudah jeda dilanjutkan; opt-out pelanggan pada chat yang dijeda tidak menghapus jeda; CHECK konsisten", async () => {
      const w = await world();
      const a = await seed(w, { schedule: false });
      const b = await seed(w, { schedule: false });
      const ctx = w.controller.ctx;
      await setFollowUpOptOut(ctx, a.conversationId, true);
      await setFollowUpPaused(ctx, a.conversationId, true);
      expect(await getChatControls(getDb(), a.conversationId)).toMatchObject({ paused: true, optedOut: true, optOutSource: "admin" });
      await setFollowUpPaused(ctx, a.conversationId, false);
      expect(await getChatControls(getDb(), a.conversationId), "lanjut jeda tidak mencabut opt-out").toMatchObject({ paused: false, optedOut: true, optOutSource: "admin" });
      await setFollowUpOptOut(ctx, a.conversationId, false);
      expect(await getChatControls(getDb(), a.conversationId)).toMatchObject({ paused: false, optedOut: false });

      await setFollowUpPaused(ctx, b.conversationId, true);
      expect(await recordCustomerOptOut(getDb(), { conversationId: b.conversationId, messageId: b.triggerMessageId, phrase: "berhenti" })).toEqual({ recorded: true });
      expect(await getChatControls(getDb(), b.conversationId), "opt-out pelanggan sesudah jeda: keduanya berlaku").toMatchObject({ paused: true, optedOut: true, optOutSource: "pelanggan" });
      expect(await controlsInconsistent()).toBe(0);
    });

    it("serentak: dua jeda yang sama ⇒ tepat satu `changed` dan satu audit; jeda + opt-out serentak ⇒ keduanya berlaku tanpa deadlock dan jadwal dibatalkan tepat sekali (oleh yang lebih dulu)", async () => {
      const w = await world();
      const a = await scheduled(w);
      const [p1, p2] = await Promise.all([setFollowUpPaused(w.controller.ctx, a.s.conversationId, true), setFollowUpPaused(w.manager.ctx, a.s.conversationId, true)]);
      expect([p1, p2].filter((r) => r.changed), "tepat satu yang mengubah").toHaveLength(1);
      expect(p1.canceled + p2.canceled, "jadwal dibatalkan tepat sekali").toBe(1);
      expect(await auditSince(0, "follow_up.paused", a.s.conversationId)).toHaveLength(1);

      const b = await scheduled(w);
      const [pp, oo] = await Promise.all([setFollowUpPaused(w.controller.ctx, b.s.conversationId, true), setFollowUpOptOut(w.manager.ctx, b.s.conversationId, true)]);
      expect(await getChatControls(getDb(), b.s.conversationId)).toMatchObject({ paused: true, optedOut: true, optOutSource: "admin" });
      expect(pp.canceled + oo.canceled, "tepat satu yang membatalkan").toBe(1);
      const sched = (await scheduleOf(b.s.conversationId))[0]!;
      expect(sched.status).toBe("batal");
      expect(sched.cancelReason, "alasan = milik pembatal yang menang").toBe(pp.canceled === 1 ? "jeda_chat" : "opt_out");
      expect(await controlsInconsistent()).toBe(0);
    });

    it("recordCustomerOptOut: berjalan walau flag MATI (pernyataan pelanggan tetap tercatat; audit oleh sistem tanpa isi pesan); idempoten tanpa menimpa sumber/waktu/frasa; frasa dipotong 40 karakter; setelah flag menyala percakapan itu TIDAK dapat dijadwalkan", async () => {
      const w = await world({ flag: false });
      const s = await seed(w, { schedule: false, text: "Mohon berhenti dulu ya (CONTOH)" });
      const mark = await auditMark();
      const r1 = await recordCustomerOptOut(getDb(), { conversationId: s.conversationId, messageId: s.triggerMessageId, phrase: "berhenti" });
      expect(r1).toEqual({ recorded: true });
      const row = await controlsRow(s.conversationId);
      expect(row).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: s.triggerMessageId, opt_out_phrase: "berhenti", opt_out_by: null, paused_at: null });
      expect(row?.opted_out_at).toBeInstanceOf(Date);
      const audit = await auditSince(mark, "follow_up.opt_out_set", s.conversationId);
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ actor_label: "sistem:follow-up", actor_user_id: null, result: "success" });
      expect(audit[0]!.metadata).toEqual({ conversationId: s.conversationId, source: "pelanggan", phrase: "berhenti", messageId: s.triggerMessageId });
      expect(JSON.stringify(audit[0]).includes("Mohon berhenti"), "isi pesan pelanggan tidak ada di audit").toBe(false);

      // panggilan kedua (frasa dan pesan berbeda): idempoten, tanpa menimpa dan tanpa audit ganda
      const other = await seed(w, { schedule: false });
      const r2 = await recordCustomerOptOut(getDb(), { conversationId: s.conversationId, messageId: s.triggerMessageId, phrase: "stop" });
      expect(r2).toEqual({ recorded: false });
      expect(await controlsRow(s.conversationId)).toMatchObject({ opt_out_phrase: "berhenti", opt_out_source: "pelanggan" });
      expect((await controlsRow(s.conversationId))?.opted_out_at?.getTime()).toBe(row?.opted_out_at?.getTime());
      expect(await auditSince(mark, "follow_up.opt_out_set")).toHaveLength(1);
      expect(await count("follow_up_chat_controls", "conversation_id = $1", [other.conversationId])).toBe(0);

      // frasa dipotong 40 karakter (batas kolom/ audit)
      const r3 = await recordCustomerOptOut(getDb(), { conversationId: other.conversationId, messageId: other.triggerMessageId, phrase: "x".repeat(60) });
      expect(r3).toEqual({ recorded: true });
      expect((await controlsRow(other.conversationId))?.opt_out_phrase).toBe("x".repeat(40));

      // flag menyala: percakapan yang sudah opt-out tidak dapat dijadwalkan kelak (alasan opt_out), 0 jadwal
      await enableFollowUp(true);
      const later = await scheduleSeeded(s);
      expect(later).toEqual({ scheduleId: null, reason: "opt_out" });
      expect(await count("follow_up_schedules")).toBe(0);
      expect(await controlsInconsistent()).toBe(0);
    });

    it("recordCustomerOptOut serentak (5 putaran, dua transaksi pada percakapan yang sama): tepat SATU `recorded`, satu audit, sumber/frasa milik pemenang", async () => {
      const w = await world();
      for (let round = 0; round < 5; round++) {
        const s = await seed(w, { schedule: false });
        const mark = await auditMark();
        const run = (phrase: string) => getDb().transaction((tx) => recordCustomerOptOut(tx, { conversationId: s.conversationId, messageId: s.triggerMessageId, phrase }));
        const [x, y] = await Promise.all([run("stop"), run("berhenti")]);
        expect([x, y].filter((r) => r.recorded), `putaran ${round}: tepat satu recorded`).toHaveLength(1);
        expect((await controlsRow(s.conversationId))?.opt_out_phrase, `putaran ${round}: frasa pemenang`).toBe(x.recorded ? "stop" : "berhenti");
        expect(await auditSince(mark, "follow_up.opt_out_set", s.conversationId), `putaran ${round}: satu audit`).toHaveLength(1);
      }
      expect(await controlsInconsistent()).toBe(0);
    });

    /**
     * P108-2 (audit PR #108): `recordCustomerOptOut` dirancang dipanggil DENGAN baris percakapan sudah terkunci (`FOR UPDATE`) — kontrak `follow-up/hooks.ts`; jalur asli (ingest pesan pelanggan) mengunci percakapan lebih
     * dulu. `setFollowUpOptOut` (admin) juga mengunci percakapan lebih dulu. Tes lama memanggil fungsi ini langsung TANPA kunci itu, sehingga urutan kunci tes terbalik terhadap admin dan memicu deadlock acak
     * (diukur auditor: 6 dari 60 putaran; 0 dari 60 lewat jalur asli). Penjaga ini meniru hook: kunci percakapan, baru panggil fungsi. Yang diperbaiki hanya tes; kode produksi tidak berubah.
     */
    const customerOptOutAsHook = (conversationId: string, messageId: string) => getDb().transaction(async (tx) => {
      await tx.execute(sql`select id from conversations where id = ${conversationId} for update`);
      return recordCustomerOptOut(tx, { conversationId, messageId, phrase: "stop" });
    });

    it("opt-out admin serentak dengan pernyataan pelanggan (8 putaran; percakapan dikunci seperti hook ingest): tepat satu pemenang, satu audit opt_out_set, sumber baris = pemenang, tanpa deadlock", async () => {
      const w = await world();
      for (let round = 0; round < 8; round++) {
        const s = await seed(w, { schedule: false });
        const mark = await auditMark();
        const [adm, cus] = await Promise.all([
          setFollowUpOptOut(w.controller.ctx, s.conversationId, true),
          customerOptOutAsHook(s.conversationId, s.triggerMessageId),
        ]);
        expect((adm.changed ? 1 : 0) + (cus.recorded ? 1 : 0), `putaran ${round}: tepat satu pemenang`).toBe(1);
        expect((await controlsRow(s.conversationId))?.opt_out_source, `putaran ${round}: sumber = pemenang`).toBe(adm.changed ? "admin" : "pelanggan");
        expect(await auditSince(mark, "follow_up.opt_out_set", s.conversationId), `putaran ${round}: satu audit`).toHaveLength(1);
      }
      expect(await controlsInconsistent()).toBe(0);
    });

    it("opt-out admin serentak dengan pesan \"stop\" pelanggan lewat WEBHOOK ASLI (6 putaran; jalur yang dipakai produksi): tepat satu pemenang, satu audit opt_out_set, sumber baris = pemenang, tanpa deadlock atau galat", async () => {
      const w = await world();
      for (let round = 0; round < 6; round++) {
        const s = await seed(w, { schedule: false });
        const mark = await auditMark();
        const [adm] = await Promise.all([
          setFollowUpOptOut(w.controller.ctx, s.conversationId, true),
          customerWebhook(w, { from: s.customerId, text: "stop" }),
        ]);
        const row = await controlsRow(s.conversationId);
        expect(row?.opt_out_source, `putaran ${round}: sumber = pemenang`).toBe(adm.changed ? "admin" : "pelanggan");
        expect(await auditSince(mark, "follow_up.opt_out_set", s.conversationId), `putaran ${round}: satu audit`).toHaveLength(1);
        expect(row?.opted_out_at, `putaran ${round}: opt-out tercatat`).toBeInstanceOf(Date);
      }
      expect(await controlsInconsistent()).toBe(0);
    });
  });

  // ═════════════════════════════ (g) Audit tanpa isi chat ═════════════════════════════
  describe("@tahap-6 follow-up layanan: audit tidak memuat teks follow-up maupun isi pesan pelanggan", () => {
    it("alur lengkap (simpan teks baru → aktivasi → penjadwalan → opt-out/jeda → kirim FU-1): teks FU, isi pesan pelanggan, dan nomor pelanggan tidak ada di audit follow_up*; teks FU/pesan tidak ada di audit mana pun; langkah memakai versi teks terbaru", async () => {
      const w = await world();
      const tagFu = letters(18);
      const tagCustomer = letters(18);
      const fuBody = `Halo, kami ingin memastikan semua sudah jelas. Kode uji ${tagFu}. (CONTOH FU-1)`;
      const customerBody = `Pertanyaan peserta kode ${tagCustomer} (CONTOH)`;
      const saved = await saveFollowUpText(w.manager.ctx, { teamId: w.teamA, step: 1, body: fuBody });
      expect(saved.versionNo, "versi 2 sesudah versi 1 dari penyiapan dunia").toBe(2);
      expect(await setTeamFollowUpEnabled(w.manager.ctx, w.teamA, true)).toMatchObject({ enabled: true, changed: false }); // sudah aktif: idempoten
      const x = await scheduled(w, { text: customerBody });
      // kirim FU-1: versi aktif saat titik komit = versi baru; tercatat di langkah
      const r = await runAt(x.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1 });
      const msgs = await fuMessages(x.s.conversationId);
      expect(msgs).toHaveLength(1);
      expect(msgs[0]!.body, "isi pesan = versi aktif tim saat titik komit").toBe(fuBody);
      const stepRow = (await q("select text_version_id from follow_up_steps where schedule_id = $1 and step = 1", [x.id]))[0];
      expect(stepRow.text_version_id, "langkah mencatat versi teks yang dikirim").toBe(saved.id);
      expect((mock.sends()[0]!.json as { text: { body: string } }).text.body).toBe(fuBody);
      // kendali chat dan opt-out pelanggan pada percakapan lain
      const y = await seed(w, { schedule: false, text: customerBody });
      await setFollowUpPaused(w.controller.ctx, y.conversationId, true);
      await setFollowUpOptOut(w.controller.ctx, y.conversationId, true);
      await setFollowUpOptOut(w.controller.ctx, y.conversationId, false);
      await recordCustomerOptOut(getDb(), { conversationId: y.conversationId, messageId: y.triggerMessageId, phrase: "stop" });
      await updateFollowUpSettings(w.manager.ctx, { sendStartMinute: 450 });

      expect(await auditHasNoChatText([fuBody, tagFu, customerBody, tagCustomer], { allActions: true }), "teks FU dan isi pesan pelanggan tidak ada di audit mana pun").toBe(true);
      expect(await auditHasNoChatText([x.s.customerId, y.customerId], { allActions: false }), "nomor pelanggan lengkap tidak ada di audit follow_up*").toBe(true);
      expect(await auditHasNoChatText([FU_TEXT_1, FU_TEXT_2, TXT[1]]), "teks FU lain pun tidak ada di audit follow_up*").toBe(true);
    });
  });
});
