/**
 * @tahap-6 PR P115-1 + P115-2 (ADR-0050; audit PR #115, docs/gates/audit-pr115-2026-12-28.md §4; D-61, D-66) — simpan pengaturan follow-up tidak boleh menimpa perubahan orang lain,
 * dan menghapus frasa berhenti BAWAAN harus dikonfirmasi.
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal lewat helper `fuWorld`); belum dijalankan oleh penulis tes ini ("Dibuat, belum diuji" sampai dijalankan). Hasil eksekusi dicatat di
 * PR/laporan Tahap 6; BUKAN bukti Meta nyata. Data SINTETIS bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper; tanpa data pelanggan sungguhan.
 * Kecuali bagian "layanan langsung", semuanya lewat HTTP (`Client`): keputusan flag, izin, dan versi SELALU dari server. audit_log append-only dan TIDAK direset antar tes: asersi audit memakai SELISIH.
 *
 * Yang ditegaskan:
 *  (a) P115-1, reproduksi lewat HTTP: dua pengelola membuka halaman (versi V0); A menambah satu frasa (200, versi V1); B menyimpan dari tampilan basi (V0) ⇒ 409 `FOLLOW_UP_SETTINGS_STALE` TANPA tulis dan TANPA audit;
 *      frasa A utuh dan frasa B tidak masuk; B memuat ulang (V1) lalu menyimpan ⇒ 200 dan KEDUA frasa ada; kedua frasa sungguh dikenali pada pesan pelanggan;
 *  (b) versi: patch tanpa perubahan nyata tetap 409 bila versi basi; perubahan bagian lain (jam) oleh orang lain membuat versi basi; versi benar + patch tanpa perubahan ⇒ 200 tanpa audit dan versi tetap; versi
 *      mendahului validasi dan konfirmasi; 409 pada database tanpa baris tidak meninggalkan baris; dua PATCH SERENTAK dengan versi sama ⇒ tepat satu 200 dan satu 409 (siapa pemenangnya tidak diasumsikan), tanpa penimpaan;
 *  (c) kontrak route: `expectedVersion` wajib (hilang/kosong/terlalu panjang/bukan teks ⇒ 400 VALIDATION_ERROR), `acknowledgeRemovedDefaults` dibatasi; respons PATCH datar memuat `version` = `settingsVersion` = GET;
 *      izin dan flag tidak berubah (403 tanpa `followup.manage` walau versi benar; flag mati ⇒ 404);
 *  (d) P115-2: menghapus frasa bawaan tanpa pengakuan ⇒ 409 `FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED` (details.removedDefaults) tanpa tulis/audit; pengakuan lengkap ⇒ 200 + audit `removedDefaults`/`acknowledged`;
 *      pengakuan sebagian ⇒ 409; berlebih/ternormalisasi ⇒ 200; frasa non-bawaan, frasa bawaan yang sudah hilang lebih dulu, penambahan kembali, dan hapus+tambah dalam satu patch ⇒ tanpa pengakuan; validasi mendahului konfirmasi;
 *  (e) AKIBAT NYATA (alasan konfirmasi ada): sebelum "stop" dihapus, pesan "stop" pelanggan lewat webhook tercatat opt-out; sesudah dihapus (dengan pengakuan) pesan yang sama TIDAK tercatat dan jadwal baru tetap lahir;
 *  (f) layanan langsung: panggilan tanpa `opts` = perilaku lama (tanpa pemeriksaan versi) namun penghapusan frasa bawaan tetap menuntut pengakuan; `expectedVersion` basi pada layanan ⇒ AppError 409.
 */
import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import { DEFAULT_SETTINGS } from "@/modules/follow-up/constants";
import { getFollowUpSettings, settingsVersion, updateFollowUpSettings } from "@/modules/follow-up/settings";
import type { ApiResult } from "../helpers/api";
import type { Client } from "../helpers/fixtures";
import { enableFollowUp, grantedUser, q } from "../helpers/tahap6";
import { addMin, auditOf, customerWebhook, fuWorld, recentLocalInstant, scheduleOf, seedRepliedConversation, useFuHarness, type FuWorld, type SeedOpts } from "../helpers/tahap6-followup";

describe("@tahap-6 P115-1/P115-2: konkurensi simpan pengaturan follow-up dan konfirmasi hapus frasa bawaan", () => {
  const { mock } = useFuHarness();

  // ───────────────────────────── Alat bantu lokal ─────────────────────────────
  const T = () => recentLocalInstant(10, 0); // 10.00 WIB terbaru (FU-1 12.00 WIB, FU-2 09.00 WIB esok hari: di dalam jam kirim bawaan)
  const world = (o: { flag?: boolean } = {}) => fuWorld({ mockGraph: mock, ...o });
  const PATH = "/api/v1/follow-up/settings";
  /** Frasa bawaan produksi (11, D-61 + D-66). Salinan baru supaya aman dari mutasi. */
  const D = (): string[] => [...DEFAULT_SETTINGS.optOutPhrases];
  const without = (...drop: string[]): string[] => D().filter((p) => !drop.includes(p));
  const st = (r: ApiResult): [number, string | null] => [r.status, (r.body?.error?.code as string | undefined) ?? null];
  const settingsGet = async (c: Client) => {
    const r = await c.get(PATH);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.settings as { sendStartMinute: number; sendEndMinute: number; fu1OffsetMinutes: number; optOutPhrases: string[]; timezone: string; version: string };
  };
  type Row = { send_start_minute: number; send_end_minute: number; fu1_offset_minutes: number; optout_phrases: string[]; updated_at: Date; updated_by: string | null };
  const settingsRow = async (): Promise<Row | undefined> =>
    (await q("select send_start_minute, send_end_minute, fu1_offset_minutes, optout_phrases, updated_at, updated_by from follow_up_settings where id = 1"))[0] as Row | undefined;
  const rowCount = async (): Promise<number> => Number((await q("select count(*)::int n from follow_up_settings"))[0].n);
  const updatedCount = async (): Promise<number> => (await auditOf("follow_up_settings.updated")).length;
  /** Semua audit `follow_up*` (aksi apa pun): dua nilai yang sama = tidak ada audit baru dari jenis apa pun. */
  const fuAuditCount = async (): Promise<number> => Number((await q("select count(*)::int n from audit_log where starts_with(action, 'follow_up')"))[0].n);
  const manageGrants = (w: FuWorld) => [{ permission: "followup.manage", scopeAll: true }, { permission: "chat.view", channelIds: [w.chA.id] }, { permission: "channel.view", channelIds: [w.chA.id] }];
  /** Pengelola KEDUA (followup.manage global) dengan sesi sendiri: dua orang di dua peramban. */
  const secondManager = async (w: FuWorld): Promise<Client> => (await grantedUser("Pengelola kedua (uji P115)", manageGrants(w))).client;
  /** Keadaan tersimpan + audit: dua potret yang sama = penolakan benar-benar tanpa efek (termasuk `updated_at`/`updated_by`). */
  const snapshot = async () => ({ row: await settingsRow(), rows: await rowCount(), updated: await updatedCount(), fuAudit: await fuAuditCount() });
  const seed = (w: FuWorld, o: SeedOpts = {}) => seedRepliedConversation(w, { triggerAt: T(), ...o });
  /** Percakapan berbalasan AI DENGAN jadwal aktif (gagal dengan pesan jelas bila jadwal tidak lahir). */
  async function sched(w: FuWorld, o: SeedOpts = {}) {
    const s = await seed(w, o);
    expect(s.scheduleId, `seed tanpa jadwal (alasan: ${s.scheduleReason ?? "-"})`).toBeTruthy();
    return { s, id: s.scheduleId as string, conv: s.conversationId };
  }
  const controlsOf = (conv: string) => q("select opted_out_at, opt_out_source, opt_out_phrase, opt_out_by from follow_up_chat_controls where conversation_id = $1", [conv]);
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

  // ═════════════════════════════ (a) P115-1: reproduksi dua pengelola ═════════════════════════════
  describe("@tahap-6 P115-1: dua pengelola menyimpan dari tampilan yang sama", () => {
    it("REPRODUKSI lewat HTTP: A menambah frasa (200, V1); B menyimpan dari V0 ⇒ 409 STALE tanpa tulis dan tanpa audit, frasa A utuh dan frasa B tidak masuk; B memuat ulang (V1) lalu menyimpan ⇒ 200 dan KEDUA frasa ada dan berlaku pada pesan pelanggan", async () => {
      const w = await world();
      const a = w.manager.client;
      const b = await secondManager(w);
      const viewA = await settingsGet(a);
      const viewB = await settingsGet(b);
      const v0 = viewA.version;
      expect(v0).toMatch(/^[0-9a-f]{16}$/);
      expect(viewB.version, "kedua pengelola membuka nilai yang sama ⇒ token sama").toBe(v0);
      expect(viewB.optOutPhrases).toEqual(D());

      // A menambah "tutup layanan" (UI mengirim SELURUH daftar dari tampilannya)
      const updated0 = await updatedCount();
      const pa = await a.patch(PATH, { optOutPhrases: [...viewA.optOutPhrases, "tutup layanan"], expectedVersion: v0 });
      expect(pa.status, JSON.stringify(pa.body)).toBe(200);
      expect(pa.body.optOutPhrases).toEqual([...D(), "tutup layanan"]);
      const v1 = pa.body.version as string;
      expect(v1, "nilai berubah ⇒ versi berubah").not.toBe(v0);
      expect((await settingsGet(a)).version, "versi di respons PATCH = versi GET berikutnya").toBe(v1);
      expect(await updatedCount() - updated0, "satu audit untuk perubahan A").toBe(1);

      // B (tampilan basi: tidak melihat "tutup layanan") menambah "cukup sekian" dan menyimpan seluruh daftar dari tampilannya
      const before = await snapshot();
      const pb = await b.patch(PATH, { optOutPhrases: [...viewB.optOutPhrases, "cukup sekian"], expectedVersion: v0 });
      expect(st(pb), JSON.stringify(pb.body)).toEqual([409, "FOLLOW_UP_SETTINGS_STALE"]);
      expect(pb.body.error.details, "details hanya memuat versi terkini (tanpa nama pengguna lain)").toEqual({ currentVersion: v1 });
      expect(pb.body.error.message).toMatch(/sudah diubah pengguna lain/);
      expect(pb.body.error.message).toMatch(/TIDAK disimpan/);
      expect(pb.body.error.message).toMatch(/[Mm]uat ulang/);
      expect(pb.body.error.message, "nama/surel pengguna lain tidak bocor").not.toContain(w.manager.user.email);
      expect(await snapshot(), "409 tanpa tulis dan tanpa audit (updated_at/updated_by utuh)").toEqual(before);
      const stored = (await settingsRow())!.optout_phrases;
      expect(stored, "frasa A tetap ada").toContain("tutup layanan");
      expect(stored, "frasa B tidak masuk").not.toContain("cukup sekian");
      expect(stored).toEqual([...D(), "tutup layanan"]);

      // B memuat ulang: melihat frasa A dan versi V1, lalu menyimpan
      const viewB2 = await settingsGet(b);
      expect(viewB2.version).toBe(v1);
      expect(viewB2.optOutPhrases).toContain("tutup layanan");
      const pb2 = await b.patch(PATH, { optOutPhrases: [...viewB2.optOutPhrases, "cukup sekian"], expectedVersion: viewB2.version });
      expect(pb2.status, JSON.stringify(pb2.body)).toBe(200);
      expect(pb2.body.optOutPhrases, "KEDUA frasa ada").toEqual([...D(), "tutup layanan", "cukup sekian"]);
      expect((await settingsRow())!.optout_phrases).toEqual([...D(), "tutup layanan", "cukup sekian"]);
      expect(pb2.body.version).not.toBe(v1);
      const audits = (await auditOf("follow_up_settings.updated")).slice(updated0);
      expect(audits, "dua audit (A lalu B); penolakan tidak diaudit").toHaveLength(2);
      expect((audits[1]!.metadata.before as { optOutPhrases: string[] }).optOutPhrases, "audit B mencatat daftar SESUDAH A sebagai nilai lama").toContain("tutup layanan");
      expect(audits[1]!.metadata).not.toHaveProperty("removedDefaults");

      // akibat nyata: kedua frasa sungguh dikenali (kedua pelanggan memakai frasa yang ditulis pengelola yang berbeda)
      const x = await sched(w);
      const y = await sched(w);
      await customerWebhook(w, { text: "tutup layanan", from: x.s.customerId });
      await customerWebhook(w, { text: "cukup sekian", from: y.s.customerId });
      expect(await controlsOf(x.conv)).toMatchObject([{ opt_out_source: "pelanggan", opt_out_phrase: "tutup layanan" }]);
      expect(await controlsOf(y.conv)).toMatchObject([{ opt_out_source: "pelanggan", opt_out_phrase: "cukup sekian" }]);
      expect(await scheduleOf(x.conv)).toEqual([{ id: x.id, status: "batal", cancelReason: "opt_out" }]);
      expect(await scheduleOf(y.conv)).toEqual([{ id: y.id, status: "batal", cancelReason: "opt_out" }]);
    }, 90_000);

    it("respons PATCH datar `{ ...nilai berlaku, version }`; `version` PATCH = GET = `settingsVersion` dari nilai tersimpan (dihitung ulang dari layanan baca) dan bergantung pada nilai, bukan waktu", async () => {
      const w = await world();
      const m = w.manager.client;
      const v0 = (await settingsGet(m)).version;
      const p = await m.patch(PATH, { sendStartMinute: 420, fu1OffsetMinutes: 90, expectedVersion: v0 });
      expect(p.status, JSON.stringify(p.body)).toBe(200);
      expect(Object.keys(p.body).sort(), "datar: nilai pengaturan + version (tanpa pembungkus)").toEqual(["fu1OffsetMinutes", "optOutPhrases", "sendEndMinute", "sendStartMinute", "timezone", "version"]);
      const stored = await getFollowUpSettings();
      expect(p.body.version).toBe(settingsVersion(stored));
      expect((await settingsGet(m)).version).toBe(p.body.version);
      // nilai kembali ke semula ⇒ token semula (token = fungsi nilai)
      const back = await m.patch(PATH, { sendStartMinute: 480, fu1OffsetMinutes: 120, expectedVersion: p.body.version });
      expect([back.status, back.body.version]).toEqual([200, v0]);
      expect((await settingsGet(m)).version).toBe(v0);
    });
  });

  // ═════════════════════════════ (b) Versi: basi, tanpa perubahan, urutan pemeriksaan, serentak ═════════════════════════════
  describe("@tahap-6 P115-1: pemeriksaan versi", () => {
    it("patch yang kebetulan TIDAK mengubah apa pun tetap 409 bila versi basi; versi benar + patch tanpa perubahan ⇒ 200 tanpa audit, tanpa tulis, versi tetap", async () => {
      const w = await world();
      const a = w.manager.client;
      const b = await secondManager(w);
      const v0 = (await settingsGet(a)).version;
      expect((await settingsGet(b)).version).toBe(v0);
      const pa = await a.patch(PATH, { sendStartMinute: 420, expectedVersion: v0 });
      expect(pa.status).toBe(200);
      const v1 = pa.body.version as string;

      const before = await snapshot();
      // B mengirim nilai yang kebetulan SAMA dengan yang kini tersimpan (420), tetapi dari tampilan basi
      const stale = await b.patch(PATH, { sendStartMinute: 420, expectedVersion: v0 });
      expect(st(stale)).toEqual([409, "FOLLOW_UP_SETTINGS_STALE"]);
      expect(stale.body.error.details).toEqual({ currentVersion: v1 });
      expect(await snapshot(), "409 tanpa efek").toEqual(before);

      // versi benar + tanpa perubahan nyata ⇒ 200, tanpa tulis/audit, versi tetap
      const same = await b.patch(PATH, { sendStartMinute: 420, expectedVersion: v1 });
      expect([same.status, same.body.version, same.body.sendStartMinute]).toEqual([200, v1, 420]);
      expect(await snapshot(), "tanpa perubahan nyata ⇒ tanpa tulis dan tanpa audit").toEqual(before);
    });

    it("bagian LAIN yang diubah orang lain membuat versi basi: A mengubah jam; B menyimpan frasa dengan V0 ⇒ 409; jam A utuh dan daftar frasa tidak tersentuh", async () => {
      const w = await world();
      const a = w.manager.client;
      const b = await secondManager(w);
      const v0 = (await settingsGet(a)).version;
      expect((await a.patch(PATH, { sendStartMinute: 420, sendEndMinute: 1200, expectedVersion: v0 })).status).toBe(200);
      const before = await snapshot();
      const r = await b.patch(PATH, { optOutPhrases: [...D(), "cukup sekian"], expectedVersion: v0 });
      expect(st(r)).toEqual([409, "FOLLOW_UP_SETTINGS_STALE"]);
      expect(await snapshot()).toEqual(before);
      expect(await settingsRow()).toMatchObject({ send_start_minute: 420, send_end_minute: 1200, optout_phrases: D() });
    });

    it("database TANPA baris pengaturan: versi salah ⇒ 409 dan TIDAK meninggalkan baris bawaan (transaksi dibatalkan); `currentVersion` = versi nilai bawaan = versi GET", async () => {
      const w = await world();
      const m = w.manager.client;
      expect(await rowCount()).toBe(0);
      const v0 = (await settingsGet(m)).version;
      expect(await rowCount(), "membaca tidak membuat baris").toBe(0);
      const before = await snapshot();
      const r = await m.patch(PATH, { sendStartMinute: 420, expectedVersion: "ffffffffffffffff" });
      expect(st(r)).toEqual([409, "FOLLOW_UP_SETTINGS_STALE"]);
      expect(r.body.error.details).toEqual({ currentVersion: v0 });
      expect(r.body.error.details.currentVersion).toBe(settingsVersion({ sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: D() }));
      expect(await rowCount(), "tanpa baris").toBe(0);
      expect(await snapshot()).toEqual(before);
    });

    it("URUTAN: versi basi mendahului validasi (patch tak sah + versi basi ⇒ 409, bukan 400) dan konfirmasi frasa bawaan (hapus tanpa pengakuan + versi basi ⇒ 409 STALE); validasi mendahului konfirmasi (versi benar + frasa tak sah ⇒ 400)", async () => {
      const w = await world();
      const m = w.manager.client;
      const v0 = (await settingsGet(m)).version;
      expect((await m.patch(PATH, { fu1OffsetMinutes: 90, expectedVersion: v0 })).status).toBe(200);
      const before = await snapshot();
      const stale = "ffffffffffffffff";
      expect(st(await m.patch(PATH, { sendStartMinute: 1500, expectedVersion: stale })), "tak sah + basi").toEqual([409, "FOLLOW_UP_SETTINGS_STALE"]);
      expect(st(await m.patch(PATH, { optOutPhrases: ["selesai"], expectedVersion: stale })), "hapus bawaan tanpa pengakuan + basi").toEqual([409, "FOLLOW_UP_SETTINGS_STALE"]);
      const current = (await settingsGet(m)).version;
      expect(st(await m.patch(PATH, { sendStartMinute: 1500, expectedVersion: current })), "tak sah + versi benar").toEqual([400, "FOLLOW_UP_SETTINGS_INVALID"]);
      expect(st(await m.patch(PATH, { optOutPhrases: ["x"], expectedVersion: current })), "frasa tak sah (terlalu pendek, menghapus semua bawaan) tanpa pengakuan + versi benar").toEqual([400, "FOLLOW_UP_SETTINGS_INVALID"]);
      expect(await snapshot(), "semua penolakan tanpa efek").toEqual(before);
    });

    it("dua PATCH SERENTAK dengan versi yang sama (tiga putaran, termasuk bagian yang BERBEDA): tepat satu 200 dan satu 409 STALE (pemenang tidak diasumsikan); tanpa penimpaan; satu audit per putaran; versi di respons pemenang = GET", async () => {
      const w = await world();
      const a = w.manager.client;
      const b = await secondManager(w);
      type View = Awaited<ReturnType<typeof settingsGet>>;
      const rounds: { label: string; a: (v: View) => Record<string, unknown>; b: (v: View) => Record<string, unknown> }[] = [
        { label: "frasa vs frasa", a: (v) => ({ optOutPhrases: [...v.optOutPhrases, "ronde satu aaa"] }), b: (v) => ({ optOutPhrases: [...v.optOutPhrases, "ronde satu bbb"] }) },
        { label: "jam vs FU-1 (bagian berbeda)", a: () => ({ sendStartMinute: 400 }), b: () => ({ fu1OffsetMinutes: 60 }) },
        { label: "jam vs jam", a: () => ({ sendStartMinute: 410 }), b: () => ({ sendStartMinute: 430 }) },
      ];
      const COL = { sendStartMinute: "send_start_minute", sendEndMinute: "send_end_minute", fu1OffsetMinutes: "fu1_offset_minutes", optOutPhrases: "optout_phrases" } as const;
      type Key = keyof typeof COL;
      for (const round of rounds) {
        const view = await settingsGet(a);
        // nilai SEBELUM balapan (database tanpa baris pada putaran pertama = nilai bawaan)
        const base: Record<string, unknown> = (await settingsRow()) ?? { send_start_minute: 480, send_end_minute: 1290, fu1_offset_minutes: 120, optout_phrases: D() };
        const updated0 = await updatedCount();
        const bodyA: Record<string, unknown> = { ...round.a(view), expectedVersion: view.version };
        const bodyB: Record<string, unknown> = { ...round.b(view), expectedVersion: view.version };
        const [ra, rb] = await Promise.all([a.patch(PATH, bodyA), b.patch(PATH, bodyB)]);
        expect([ra.status, rb.status].sort(), `${round.label}: tepat satu 200 dan satu 409 — ${JSON.stringify([ra.body?.error, rb.body?.error])}`).toEqual([200, 409]);
        const aWins = ra.status === 200;
        const [winner, loser] = aWins ? [ra, rb] : [rb, ra];
        const [winBody, loseBody] = aWins ? [bodyA, bodyB] : [bodyB, bodyA];
        expect(st(loser), `${round.label}: yang kalah`).toEqual([409, "FOLLOW_UP_SETTINGS_STALE"]);
        expect(loser.body.error.details, `${round.label}: versi terkini = versi pemenang`).toEqual({ currentVersion: winner.body.version });
        expect(await updatedCount() - updated0, `${round.label}: satu audit`).toBe(1);
        const after = (await settingsRow())! as unknown as Record<string, unknown>;
        // nilai pemenang berlaku; bagian milik yang kalah TIDAK diterapkan (tidak ada penimpaan maupun penggabungan diam-diam)
        for (const k of Object.keys(COL) as Key[]) {
          if (k in winBody) expect(after[COL[k]], `${round.label}: ${k} dari pemenang berlaku`).toEqual(winBody[k]);
          else if (k in loseBody) expect(after[COL[k]], `${round.label}: ${k} milik yang kalah TIDAK diterapkan`).toEqual(base[COL[k]]);
          else expect(after[COL[k]], `${round.label}: ${k} tidak tersentuh`).toEqual(base[COL[k]]);
        }
        expect((await settingsGet(a)).version, `${round.label}: versi GET = versi respons pemenang`).toBe(winner.body.version);
      }
    }, 90_000);
  });

  // ═════════════════════════════ (c) Kontrak route, izin, flag ═════════════════════════════
  describe("@tahap-6 P115-1: kontrak route PATCH, izin, dan flag", () => {
    it("`expectedVersion` WAJIB: hilang, kosong, 65 karakter, bukan teks ⇒ 400 VALIDATION_ERROR (kolom disebut) tanpa efek; 64 karakter lolos skema lalu ditolak versi (409); `acknowledgeRemovedDefaults` salah bentuk/terlalu banyak/terlalu panjang ⇒ 400", async () => {
      const w = await world();
      const m = w.manager.client;
      const v0 = (await settingsGet(m)).version;
      const before = await snapshot();
      const bad: [string, Record<string, unknown>][] = [
        ["tanpa expectedVersion", { sendStartMinute: 420 }],
        ["expectedVersion kosong", { sendStartMinute: 420, expectedVersion: "" }],
        ["expectedVersion 65 karakter", { sendStartMinute: 420, expectedVersion: "a".repeat(65) }],
        ["expectedVersion angka", { sendStartMinute: 420, expectedVersion: 1 }],
        ["expectedVersion null", { sendStartMinute: 420, expectedVersion: null }],
        ["ack bukan daftar", { sendStartMinute: 420, expectedVersion: v0, acknowledgeRemovedDefaults: "stop" }],
        ["ack berisi bukan teks", { sendStartMinute: 420, expectedVersion: v0, acknowledgeRemovedDefaults: [1] }],
        ["ack 31 butir", { sendStartMinute: 420, expectedVersion: v0, acknowledgeRemovedDefaults: Array.from({ length: 31 }, (_, i) => `frasa ${i}`) }],
        ["ack butir 101 karakter", { sendStartMinute: 420, expectedVersion: v0, acknowledgeRemovedDefaults: ["a".repeat(101)] }],
        ["kunci ekstra", { sendStartMinute: 420, expectedVersion: v0, ekstra: 1 }],
        ["timezone", { sendStartMinute: 420, expectedVersion: v0, timezone: "UTC" }],
      ];
      for (const [label, body] of bad) {
        const r = await m.patch(PATH, body);
        expect(st(r), `${label}: ${JSON.stringify(r.body)}`).toEqual([400, "VALIDATION_ERROR"]);
      }
      const missing = await m.patch(PATH, { sendStartMinute: 420 });
      expect(JSON.stringify(missing.body.error.details), "kolom yang kurang disebut").toContain("expectedVersion");
      expect(await snapshot(), "semua penolakan tanpa efek").toEqual(before);
      // batas atas sah: 64 karakter lolos skema (lalu basi), 30 butir pengakuan lolos skema
      expect(st(await m.patch(PATH, { sendStartMinute: 420, expectedVersion: "a".repeat(64) })), "64 karakter lolos skema, ditolak versi").toEqual([409, "FOLLOW_UP_SETTINGS_STALE"]);
      const ok = await m.patch(PATH, { sendStartMinute: 420, expectedVersion: v0, acknowledgeRemovedDefaults: Array.from({ length: 30 }, (_, i) => `frasa ${i}`) });
      expect(ok.status, "30 butir pengakuan lolos skema; pengakuan yang tidak relevan diabaikan").toBe(200);
    });

    it("izin tidak berubah: tanpa `followup.manage` ⇒ 403 walau `expectedVersion` BENAR (tanpa efek, versi tidak diperiksa/tidak bocor); pengelola dapat (penolakan per pengguna dibuktikan di tahap6-followup-layanan dan tahap6-followup-api, bukan di sini)", async () => {
      const w = await world();
      const m = w.manager.client;
      const v0 = (await settingsGet(m)).version;
      const before = await snapshot();
      for (const [who, c] of [["pengendali (followup.control + chat.view)", w.controller.client], ["hanya chat.view", w.nobody.client], ["followup.control tanpa chat.view", w.controlOnly.client]] as [string, Client][]) {
        const r = await c.patch(PATH, { sendStartMinute: 420, expectedVersion: v0 });
        expect(st(r), who).toEqual([403, "FORBIDDEN"]);
        expect(JSON.stringify(r.body), `${who}: respons tidak memuat versi`).not.toContain(v0);
        // versi SALAH pun dijawab 403 oleh izin (versi tidak menjadi saluran informasi bagi yang tidak berhak)
        expect(st(await c.patch(PATH, { sendStartMinute: 420, expectedVersion: "ffffffffffffffff" })), `${who}: versi salah`).toEqual([403, "FORBIDDEN"]);
      }
      expect(await snapshot(), "penolakan izin tanpa efek").toEqual(before);
      expect((await m.patch(PATH, { sendStartMinute: 420, expectedVersion: v0 })).status, "pengelola dapat").toBe(200);
    });

    it("flag `follow_up` MATI ⇒ 404 FEATURE_DISABLED untuk PATCH (walau `expectedVersion` benar) dan GET, tanpa efek; flag dikembalikan MATI di akhir tes", async () => {
      const w = await world();
      const m = w.manager.client;
      const v0 = (await settingsGet(m)).version;
      expect((await m.patch(PATH, { sendStartMinute: 420, expectedVersion: v0 })).status).toBe(200);
      const v1 = (await settingsGet(m)).version;
      const before = await snapshot();
      await enableFollowUp(false);
      expect(st(await m.patch(PATH, { sendStartMinute: 600, expectedVersion: v1 })), "PATCH, flag mati").toEqual([404, "FEATURE_DISABLED"]);
      expect(st(await m.patch(PATH, { sendStartMinute: 600 })), "PATCH tanpa versi, flag mati: gerbang flag mendahului validasi").toEqual([404, "FEATURE_DISABLED"]);
      expect(st(await m.get(PATH)), "GET, flag mati").toEqual([404, "FEATURE_DISABLED"]);
      expect(await snapshot(), "tanpa efek").toEqual(before);
      expect(await settingsRow()).toMatchObject({ send_start_minute: 420 });
    });
  });

  // ═════════════════════════════ (d) P115-2: konfirmasi hapus frasa bawaan ═════════════════════════════
  describe("@tahap-6 P115-2: konfirmasi penghapusan frasa bawaan", () => {
    it("hapus satu frasa bawaan ('stop') TANPA pengakuan ⇒ 409 UNCONFIRMED dengan `details.removedDefaults` dan pesan yang menyebut frasa dan akibatnya; tanpa tulis/audit; DENGAN pengakuan lengkap ⇒ 200, frasa hilang, audit memuat `removedDefaults` dan `acknowledged: true`", async () => {
      const w = await world();
      const m = w.manager.client;
      const v0 = (await settingsGet(m)).version;
      const before = await snapshot();
      const r = await m.patch(PATH, { optOutPhrases: without("stop"), expectedVersion: v0 });
      expect(st(r), JSON.stringify(r.body)).toEqual([409, "FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED"]);
      expect(r.body.error.details).toEqual({ removedDefaults: ["stop"] });
      expect(r.body.error.message, "menyebut frasa yang akan dihapus").toContain('"stop"');
      expect(r.body.error.message, "menyebut akibat: tidak lagi tercatat berhenti otomatis").toMatch(/tidak lagi tercatat berhenti/);
      expect(r.body.error.message, "menyebut akibat: tetap dapat menerima follow-up").toMatch(/tetap dapat menerima follow-up/);
      expect(await snapshot(), "409 tanpa tulis dan tanpa audit; database tanpa baris tetap tanpa baris").toEqual(before);
      expect(before.rows).toBe(0);
      expect((await settingsGet(m)).version, "versi tidak berubah oleh penolakan").toBe(v0);

      const updated0 = await updatedCount();
      const ok = await m.patch(PATH, { optOutPhrases: without("stop"), expectedVersion: v0, acknowledgeRemovedDefaults: ["stop"] });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.optOutPhrases).toEqual(without("stop"));
      expect((await settingsRow())!.optout_phrases).toEqual(without("stop"));
      const audits = (await auditOf("follow_up_settings.updated")).slice(updated0);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({ actor_label: w.manager.user.email, result: "success" });
      expect(audits[0]!.metadata).toEqual({
        before: { sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: D() },
        after: { sendStartMinute: 480, sendEndMinute: 1290, fu1OffsetMinutes: 120, optOutPhrases: without("stop") },
        changed: ["optOutPhrases"], removedDefaults: ["stop"], acknowledged: true,
      });
    });

    it("SEMUA frasa bawaan diganti daftar baru: tanpa pengakuan ⇒ 409 dengan kesebelas frasa; pengakuan SEBAGIAN ⇒ 409 (daftar lengkap tetap dilaporkan); pengakuan LENGKAP ⇒ 200 dan audit memuat kesebelas frasa", async () => {
      const w = await world();
      const m = w.manager.client;
      const v0 = (await settingsGet(m)).version;
      const body = { optOutPhrases: ["selesai", "cukup ya"], expectedVersion: v0 };
      const none = await m.patch(PATH, body);
      expect(st(none)).toEqual([409, "FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED"]);
      expect(none.body.error.details.removedDefaults, "urutan = urutan daftar lama").toEqual(D());
      expect(D()).toHaveLength(11);
      for (const p of D()) expect(none.body.error.message, `pesan menyebut '${p}'`).toContain(`"${p}"`);

      const partial = await m.patch(PATH, { ...body, acknowledgeRemovedDefaults: D().slice(0, 10) });
      expect(st(partial), "sepuluh dari sebelas diakui").toEqual([409, "FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED"]);
      expect(partial.body.error.details.removedDefaults).toEqual(D());
      expect(await rowCount(), "tanpa tulis").toBe(0);

      const updated0 = await updatedCount();
      const full = await m.patch(PATH, { ...body, acknowledgeRemovedDefaults: D() });
      expect(full.status, JSON.stringify(full.body)).toBe(200);
      expect(full.body.optOutPhrases).toEqual(["selesai", "cukup ya"]);
      const audits = (await auditOf("follow_up_settings.updated")).slice(updated0);
      expect(audits).toHaveLength(1);
      expect(audits[0]!.metadata).toMatchObject({ removedDefaults: D(), acknowledged: true, changed: ["optOutPhrases"] });
    });

    it("pengakuan BERLEBIH diabaikan (butir yang tidak dihapus/bukan bawaan), pengakuan dinormalisasi ('STOP!' = 'stop'); audit hanya mencatat yang BENAR-BENAR dihapus", async () => {
      const w = await world();
      const m = w.manager.client;
      const v0 = (await settingsGet(m)).version;
      const updated0 = await updatedCount();
      const r = await m.patch(PATH, { optOutPhrases: without("stop"), expectedVersion: v0, acknowledgeRemovedDefaults: ["  STOP!! ", "berhenti", "frasa yang tidak ada", "jangan kirim lagi"] });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const audits = (await auditOf("follow_up_settings.updated")).slice(updated0);
      expect(audits[0]!.metadata).toMatchObject({ removedDefaults: ["stop"], acknowledged: true });
      expect((await settingsRow())!.optout_phrases, "butir berlebih (berhenti, jangan kirim lagi) tidak ikut terhapus").toEqual(without("stop"));
    });

    it("frasa NON-bawaan dihapus TANPA pengakuan ⇒ 200 dan audit tanpa `removedDefaults`/`acknowledged`; pengakuan pada patch yang tidak menyentuh daftar frasa (jam saja) diabaikan", async () => {
      const w = await world();
      const m = w.manager.client;
      let v = (await settingsGet(m)).version;
      const add = await m.patch(PATH, { optOutPhrases: [...D(), "tutup layanan", "cukup sekian"], expectedVersion: v });
      expect(add.status).toBe(200);
      v = add.body.version;
      const updated0 = await updatedCount();
      const rm = await m.patch(PATH, { optOutPhrases: [...D(), "cukup sekian"], expectedVersion: v });
      expect(rm.status, JSON.stringify(rm.body)).toBe(200);
      expect(rm.body.optOutPhrases).toEqual([...D(), "cukup sekian"]);
      const hours = await m.patch(PATH, { sendStartMinute: 420, expectedVersion: rm.body.version, acknowledgeRemovedDefaults: ["stop", "berhenti"] });
      expect(hours.status, "pengakuan tak relevan tidak memengaruhi patch jam").toBe(200);
      const audits = (await auditOf("follow_up_settings.updated")).slice(updated0);
      expect(audits).toHaveLength(2);
      for (const a of audits) {
        expect(a.metadata, "tanpa penghapusan bawaan ⇒ tanpa kunci tambahan").not.toHaveProperty("removedDefaults");
        expect(a.metadata).not.toHaveProperty("acknowledged");
      }
      expect((await settingsRow())!.optout_phrases, "frasa bawaan utuh").toEqual([...D(), "cukup sekian"]);
    });

    it("frasa bawaan yang SUDAH hilang lebih dulu (dikonfirmasi saat itu) tidak diminta lagi pada simpan berikutnya; hanya frasa bawaan BARU yang hilang yang diminta; menambah KEMBALI frasa bawaan tidak butuh pengakuan", async () => {
      const w = await world();
      const m = w.manager.client;
      const first = await m.patch(PATH, { optOutPhrases: without("stop"), expectedVersion: (await settingsGet(m)).version, acknowledgeRemovedDefaults: ["stop"] });
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      let v = first.body.version as string;

      // simpan lain tanpa pengakuan: menambah frasa non-bawaan, jam, FU-1 — daftar tanpa 'stop' berlanjut
      const addOne = await m.patch(PATH, { optOutPhrases: [...without("stop"), "tutup layanan"], expectedVersion: v });
      expect(addOne.status, "'stop' sudah hilang sebelumnya: tidak diminta lagi").toBe(200);
      v = addOne.body.version;
      const hours = await m.patch(PATH, { sendStartMinute: 420, fu1OffsetMinutes: 90, expectedVersion: v });
      expect(hours.status).toBe(200);
      v = hours.body.version;

      // frasa bawaan LAIN yang masih ada tetap dijaga
      const more = await m.patch(PATH, { optOutPhrases: without("stop", "berhenti"), expectedVersion: v });
      expect(st(more)).toEqual([409, "FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED"]);
      expect(more.body.error.details, "hanya 'berhenti': 'stop' sudah hilang lebih dulu dan 'tutup layanan' bukan frasa bawaan").toEqual({ removedDefaults: ["berhenti"] });

      // menambah kembali 'stop' (di mana saja) tanpa pengakuan
      const updated0 = await updatedCount();
      const back = await m.patch(PATH, { optOutPhrases: ["stop", ...without("stop"), "tutup layanan"], expectedVersion: v });
      expect(back.status, JSON.stringify(back.body)).toBe(200);
      expect(back.body.optOutPhrases).toContain("stop");
      const audits = (await auditOf("follow_up_settings.updated")).slice(updated0);
      expect(audits).toHaveLength(1);
      expect(audits[0]!.metadata).not.toHaveProperty("removedDefaults");
    });

    it("hapus + tambah KEMBALI frasa bawaan dalam SATU patch (urutan diubah) ⇒ tidak dihitung hilang: 200 tanpa pengakuan, perubahan urutan tetap tersimpan dan teraudit tanpa `removedDefaults`", async () => {
      const w = await world();
      const m = w.manager.client;
      const v0 = (await settingsGet(m)).version;
      const updated0 = await updatedCount();
      const moved = [...without("stop"), "stop"]; // 'stop' dipindah ke akhir daftar
      const r = await m.patch(PATH, { optOutPhrases: moved, expectedVersion: v0 });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.optOutPhrases).toEqual(moved);
      expect((await settingsRow())!.optout_phrases).toEqual(moved);
      expect(r.body.version, "urutan frasa ikut menentukan versi").not.toBe(v0);
      const audits = (await auditOf("follow_up_settings.updated")).slice(updated0);
      expect(audits).toHaveLength(1);
      expect(audits[0]!.metadata).toMatchObject({ changed: ["optOutPhrases"] });
      expect(audits[0]!.metadata).not.toHaveProperty("removedDefaults");
      expect(audits[0]!.metadata).not.toHaveProperty("acknowledged");
    });

    it("huruf besar/tanda baca saja yang berbeda ('STOP!', 'Berhenti') bukan penghapusan: 200 tanpa pengakuan, daftar tersimpan ternormalisasi dan IDENTIK ⇒ tanpa audit dan versi tetap", async () => {
      const w = await world();
      const m = w.manager.client;
      // baris pengaturan dibuat lebih dulu oleh perubahan nyata: pada database tanpa baris, patch tanpa perubahan pun meninggalkan baris bawaan (perilaku lama; tidak diasersikan)
      const seeded = await m.patch(PATH, { fu1OffsetMinutes: 90, expectedVersion: (await settingsGet(m)).version });
      expect(seeded.status).toBe(200);
      const v0 = seeded.body.version as string;
      const before = await snapshot();
      const r = await m.patch(PATH, { optOutPhrases: D().map((p) => `${p.toUpperCase()}!`), expectedVersion: v0 });
      expect([r.status, r.body.version]).toEqual([200, v0]);
      expect(r.body.optOutPhrases).toEqual(D());
      expect(await snapshot(), "tanpa perubahan nyata ⇒ tanpa tulis dan tanpa audit").toEqual(before);
    });
  });

  // ═════════════════════════════ (e) Akibat nyata ═════════════════════════════
  describe("@tahap-6 P115-2: akibat nyata penghapusan 'stop' (mengapa konfirmasi perlu)", () => {
    it("sebelum dihapus 'stop' pelanggan tercatat opt-out; penghapusan tanpa pengakuan ditolak (efek nol); sesudah dihapus dengan pengakuan pesan 'stop' TIDAK tercatat, jadwal hanya batal 'pelanggan_membalas', dan jadwal baru tetap lahir — percakapan yang sudah opt-out tetap opt-out", async () => {
      const w = await world();
      const m = w.manager.client;
      const t2 = T();

      // 1. sebelum: 'stop' dikenali (daftar bawaan)
      const a = await sched(w, { triggerAt: addMin(t2, -60) });
      await customerWebhook(w, { text: "stop", from: a.s.customerId, at: addMin(a.s.scheduleNow, 5) });
      expect(await controlsOf(a.conv)).toMatchObject([{ opt_out_source: "pelanggan", opt_out_phrase: "stop" }]);
      expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "opt_out" }]);

      // 2. penghapusan TANPA pengakuan ditolak: 'stop' tetap dikenali (belum ada efek)
      const v0 = (await settingsGet(m)).version;
      const refused = await m.patch(PATH, { optOutPhrases: without("stop"), expectedVersion: v0 });
      expect(st(refused)).toEqual([409, "FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED"]);
      expect(await rowCount(), "tanpa efek: tidak ada baris tertulis").toBe(0);
      const c0 = await sched(w, { triggerAt: addMin(t2, -60) });
      await customerWebhook(w, { text: "stop", from: c0.s.customerId, at: addMin(c0.s.scheduleNow, 5) });
      expect(await controlsOf(c0.conv), "setelah penghapusan DITOLAK 'stop' masih dikenali").toMatchObject([{ opt_out_source: "pelanggan", opt_out_phrase: "stop" }]);

      // 3. dengan pengakuan: 'stop' hilang dari daftar
      const ok = await m.patch(PATH, { optOutPhrases: without("stop"), expectedVersion: v0, acknowledgeRemovedDefaults: ["stop"] });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      const b = await sched(w, { triggerAt: addMin(t2, -60) });
      await customerWebhook(w, { text: "stop", from: b.s.customerId, at: addMin(b.s.scheduleNow, 5) });
      expect(await controlsOf(b.conv), "'stop' sesudah dihapus TIDAK tercatat opt-out").toEqual([]);
      expect(await scheduleOf(b.conv), "jadwal hanya batal karena pelanggan membalas, bukan opt-out").toEqual([{ id: b.id, status: "batal", cancelReason: "pelanggan_membalas" }]);
      const nextB = await seedRepliedConversation(w, { conversationId: b.conv, triggerAt: t2 });
      expect(nextB.scheduleReason, "pelanggan itu tetap dapat menerima follow-up berikutnya").toBeUndefined();
      expect(nextB.scheduleId).toBeTruthy();

      // 4. kontras: percakapan yang SUDAH tercatat opt-out sebelum penghapusan tetap opt-out (hanya pesan BARU yang tidak dikenali)
      const nextA = await seedRepliedConversation(w, { conversationId: a.conv, triggerAt: t2 });
      expect([nextA.scheduleId, nextA.scheduleReason]).toEqual([null, "opt_out"]);
      // frasa bawaan LAIN tetap bekerja sesudah 'stop' dihapus
      const d = await sched(w, { triggerAt: addMin(t2, -60) });
      await customerWebhook(w, { text: "berhenti", from: d.s.customerId, at: addMin(d.s.scheduleNow, 5) });
      expect(await controlsOf(d.conv)).toMatchObject([{ opt_out_source: "pelanggan", opt_out_phrase: "berhenti" }]);
    }, 120_000);
  });

  // ═════════════════════════════ (f) Layanan langsung ═════════════════════════════
  describe("@tahap-6 P115-1/P115-2: layanan `updateFollowUpSettings` dipanggil langsung", () => {
    it("tanpa `opts` = perilaku lama (tanpa pemeriksaan versi: dua panggilan berurutan sama-sama berhasil); `expectedVersion` basi pada layanan ⇒ AppError 409 STALE dengan `currentVersion`; versi benar ⇒ berhasil", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      const r1 = await updateFollowUpSettings(ctx, { sendStartMinute: 420 });
      const r2 = await updateFollowUpSettings(ctx, { fu1OffsetMinutes: 90 });
      expect([r1.sendStartMinute, r2.sendStartMinute, r2.fu1OffsetMinutes], "tanpa opts: tidak ada penolakan versi; patch parsial digabung").toEqual([420, 420, 90]);

      const current = settingsVersion(await getFollowUpSettings());
      const before = await snapshot();
      const e = await appErr(updateFollowUpSettings(ctx, { sendStartMinute: 450 }, { expectedVersion: "ffffffffffffffff" }), "versi basi");
      expect([e.status, e.code]).toEqual([409, "FOLLOW_UP_SETTINGS_STALE"]);
      expect(e.details).toEqual({ currentVersion: current });
      expect(await snapshot(), "tanpa efek").toEqual(before);
      const ok = await updateFollowUpSettings(ctx, { sendStartMinute: 450 }, { expectedVersion: current });
      expect(ok.sendStartMinute).toBe(450);
      expect(settingsVersion(ok), "versi hasil layanan = versi nilai tersimpan").toBe(settingsVersion(await getFollowUpSettings()));
    });

    it("tanpa `opts` penghapusan frasa bawaan TETAP menuntut pengakuan (409 UNCONFIRMED dengan `details.removedDefaults`); dengan `acknowledgeRemovedDefaults` lengkap berhasil; tanpa efek pada penolakan", async () => {
      const w = await world();
      const ctx = w.manager.ctx;
      const before = await snapshot();
      const e = await appErr(updateFollowUpSettings(ctx, { optOutPhrases: ["selesai", "cukup ya"] }), "hapus bawaan tanpa pengakuan");
      expect([e.status, e.code]).toEqual([409, "FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED"]);
      expect(e.details).toEqual({ removedDefaults: D() });
      expect(await snapshot(), "tanpa efek (tanpa baris, tanpa audit)").toEqual(before);
      const partial = await appErr(updateFollowUpSettings(ctx, { optOutPhrases: ["selesai"] }, { acknowledgeRemovedDefaults: ["stop", "berhenti"] }), "pengakuan sebagian");
      expect(partial.code).toBe("FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED");
      const ok = await updateFollowUpSettings(ctx, { optOutPhrases: ["selesai", "cukup ya"] }, { acknowledgeRemovedDefaults: D() });
      expect(ok.optOutPhrases).toEqual(["selesai", "cukup ya"]);
      expect((await settingsRow())!.optout_phrases).toEqual(["selesai", "cukup ya"]);
    });
  });
});
