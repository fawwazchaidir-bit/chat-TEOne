/**
 * @tahap-6 PR B1 — pembatalan follow-up oleh KONTROL dan SAPUAN (agen K2; ADR-0046 §6, ADR-0047; prompt tahap-6 §7, §8, §9, §15; kontrak inti #3, #6, #7).
 * Cakupan: opt-out pelanggan (webhook nyata) dan opt-out/jeda manual admin; kill switch (global, channel, fitur `follow_up`, chat) lewat penyapu DAN titik komit; flag `follow_up` dimatikan;
 * tim dinonaktifkan; history/echo/webhook ganda tidak membuat atau memperpanjang jadwal; tabel kasus pembatalan di TITIK KOMIT tanpa hook (keadaan diubah lewat SQL tepat sebelum `runAt`).
 * Pembatalan oleh peristiwa percakapan lewat hook nyata = berkas K1; pembuatan jadwal = berkas S; runner/hasil kirim = berkas R; layanan/izin/pengaturan = berkas V.
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal); berstatus "Dibuat, belum diuji" sampai dijalankan. Hasil eksekusi dicatat di PR/laporan Tahap 6; BUKAN bukti Meta nyata.
 * Data SINTETIS bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper.
 *
 * CATATAN PENTING (dibaca dari kode, belum dijalankan):
 *  • `audit_log` TIDAK dikosongkan oleh `resetDb()` (append-only): SEMUA asersi audit di berkas ini dibatasi pada id jadwal/langkah/percakapan milik tes itu (uuid baru per tes), tidak pernah menghitung seluruh tabel.
 *  • Hook webhook (`customerWebhook`) mengisi `last_customer_message_at` dengan jam NYATA. Tes yang sesudahnya masih harus MENGIRIM (jendela dihitung dari jam nyata) hanya dipakai bila tidak ada webhook pelanggan
 *    pada percakapan itu; tes yang memakai webhook dan jadwal berikutnya hanya mengasersi keadaan jadwal, bukan pengiriman.
 *  • Giliran kedua pada percakapan yang sama memakai pemicu T (10.00 WIB) dan giliran pertama T − 60 menit supaya urutan (received_at, id) pesan jelas dan tidak ada waktu di masa depan jam nyata.
 */
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { setFollowUpOptOut, setFollowUpPaused } from "@/modules/follow-up/controls";
import { claimStep, processStep, sweepFollowUps } from "@/modules/follow-up/runner";
import { setTeamFollowUpEnabled } from "@/modules/follow-up/texts";
import { setChannelKillSwitch, setKillSwitch, type KillScope } from "@/modules/kill-switch";
import { drain } from "../helpers/inbox";
import { histMsg, histThread, historyFull } from "../helpers/s12";
import { enableFollowUp, q } from "../helpers/tahap6";
import {
  FU_TEXT_1, PHONE_ADM, addMin, adminSaysDirect, auditOf, convOf, customerSays, customerWebhook, dueOf, echoWebhook, fuMessages, fuWorld, makeSuperCtx, makeTeamReady,
  recentLocalInstant, runAt, scheduleOf, scheduleRow, scheduleSeeded, seedRepliedConversation, setKill, stepIdOf, stepsOf, useFuHarness,
  type FuWorld, type SeedOpts, type Seeded,
} from "../helpers/tahap6-followup";
import { ownerQuery } from "../helpers/db";
import { WABA, envelope, postWebhook, secAgo } from "../helpers/whatsapp";

describe("@tahap-6 follow-up K2: pembatalan oleh kontrol dan sapuan (opt-out, jeda, kill switch, flag, tim, kontrak #3, titik komit)", () => {
  const { mock } = useFuHarness();

  /** T = 10.00 WIB (instan terbaru ≤ jam nyata − 1 menit): FU-1 = 12.00 WIB (T+2j), FU-2 = 09.00 WIB esok hari (T+23j); keduanya di dalam jam kirim 08.00–21.30. */
  const T = () => recentLocalInstant(10, 0);
  const world = (o: { flag?: boolean } = {}) => fuWorld({ mockGraph: mock, ...o });

  /** Seed percakapan yang sudah dibalas AI + jadwal aktif (T = 10.00 WIB kecuali `triggerAt` diberikan). Gagal dengan pesan jelas bila jadwal tidak lahir. */
  async function sched(w: FuWorld, o: SeedOpts = {}) {
    const s = await seedRepliedConversation(w, { triggerAt: T(), ...o });
    expect(s.scheduleId, `seed tidak menghasilkan jadwal (alasan: ${s.scheduleReason ?? "-"})`).toBeTruthy();
    const id = s.scheduleId as string;
    const steps = await stepsOf(id);
    return { s, id, conv: s.conversationId, due1: dueOf(steps, 1), due2: dueOf(steps, 2) };
  }

  /** Jadwal TUNGGAL percakapan itu batal dengan `reason` persis; kedua langkah batal dengan alasan yang sama; tepat satu audit `follow_up.cancelled` (tingkat jadwal) dengan alasan yang sama. */
  async function expectCancelled(x: { id: string; conv: string }, reason: string, label: string) {
    expect(await scheduleOf(x.conv), `${label}: jadwal`).toEqual([{ id: x.id, status: "batal", cancelReason: reason }]);
    expect((await stepsOf(x.id)).map((r) => [r.step, r.status, r.reason]), `${label}: langkah`).toEqual([[1, "batal", reason], [2, "batal", reason]]);
    const au = await auditOf("follow_up.cancelled", x.id);
    expect(au, `${label}: audit follow_up.cancelled`).toHaveLength(1);
    expect(au[0]!.metadata, `${label}: metadata audit`).toMatchObject({ conversationId: x.conv, reason, reasonBase: reason.split(":")[0], stepsCanceled: 2 });
  }
  /** Tidak ada pesan follow_up dan tidak ada POST /messages ke Meta. */
  async function expectNoSend(conv: string, label: string) {
    expect(await fuMessages(conv), `${label}: pesan follow_up`).toEqual([]);
    expect(mock.sends(), `${label}: POST /messages ke Meta`).toHaveLength(0);
  }
  const controlsOf = (conv: string) => q("select paused_at, paused_by, opted_out_at, opt_out_source, opt_out_message_id, opt_out_phrase, opt_out_by from follow_up_chat_controls where conversation_id = $1", [conv]);
  const outboundCount = async (conv: string) => Number((await q("select count(*)::int n from messages where conversation_id = $1 and direction = 'keluar'", [conv]))[0].n);
  const scheduleCount = async (conv: string) => Number((await q("select count(*)::int n from follow_up_schedules where conversation_id = $1", [conv]))[0].n);
  /** Jumlah baris audit `follow_up*` yang menyangkut percakapan itu (id objek atau `metadata.conversationId`). */
  const fuAuditCount = async (conv: string) => Number((await q("select count(*)::int n from audit_log where starts_with(action, 'follow_up') and (object_id = $1 or metadata->>'conversationId' = $1)", [conv]))[0].n);
  /** Apakah ada baris audit percakapan itu (aksi apa pun) yang memuat `needle` di kolom/metadata mana pun? */
  async function auditHas(conv: string, needle: string): Promise<boolean> {
    const r = await q("select count(*)::int n from audit_log a where (a.object_id = $1 or a.metadata->>'conversationId' = $1) and strpos(a::text, $2) > 0", [conv, needle]);
    return Number(r[0].n) > 0;
  }
  const msgIdOf = async (wamid: string): Promise<string> => {
    const r = await q("select id from messages where provider_message_id = $1", [wamid]);
    expect(r, `pesan ${wamid} harus tersimpan oleh ingest`).toHaveLength(1);
    return r[0].id as string;
  };

  /* ═══════════════════════════ 1. Opt-out pelanggan lewat webhook nyata ═══════════════════════════ */

  describe("@tahap-6 follow-up K2: opt-out pelanggan lewat webhook nyata (flag menyala; D-61)", () => {
    const POSITIF: [string, string][] = [
      ["stop", "stop"], ["Stop.", "stop"], ["berhenti ya", "berhenti"], ["jangan kirim lagi", "jangan kirim lagi"],
      // P108-3 (audit PR #108): permintaan berhenti yang lazim sebelumnya dibalas AI lalu FU-1 tetap terkirim; kini masuk daftar bawaan (11 frasa; D-61 + D-66) dan dibatalkan lewat webhook NYATA dengan alasan `opt_out`.
      ["stop kirim pesan", "stop kirim pesan"], ["Jangan chat saya lagi ya", "jangan chat saya lagi"],
    ];

    it.each(POSITIF)("pesan %j ⇒ opt-out tercatat (sumber pelanggan, id pesan, frasa), jadwal batal 'opt_out', 0 follow-up, AI tetap aktif, tanpa pesan konfirmasi, audit tanpa isi pesan", async (text, phrase) => {
      const w = await world();
      const x = await sched(w);
      expect(await outboundCount(x.conv), "sebelum webhook: hanya balasan AI seed").toBe(1);

      const wamid = await customerWebhook(w, { text, from: x.s.customerId });
      const msgId = await msgIdOf(wamid);

      const ctl = await controlsOf(x.conv);
      expect(ctl, "tepat satu baris kendali percakapan").toHaveLength(1);
      expect(ctl[0]).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: msgId, opt_out_phrase: phrase, opt_out_by: null, paused_at: null });
      expect(ctl[0].opted_out_at).toBeInstanceOf(Date);

      await expectCancelled(x, "opt_out", `pesan ${JSON.stringify(text)}`);
      const set = await auditOf("follow_up.opt_out_set", x.conv);
      expect(set, "audit follow_up.opt_out_set tepat satu").toHaveLength(1);
      expect(set[0]).toMatchObject({ actor_label: "sistem:follow-up", result: "success" });
      expect(Object.keys(set[0]!.metadata).sort(), "metadata hanya kunci yang diharapkan (tanpa isi pesan)").toEqual(["conversationId", "messageId", "phrase", "source"]);
      expect(set[0]!.metadata).toMatchObject({ conversationId: x.conv, source: "pelanggan", phrase, messageId: msgId });
      // Isi pesan tidak boleh ada di audit mana pun milik percakapan ini. (Bila isi pesan = frasa, frasa itu sendiri memang tercatat sebagai pemicu; kunci metadata di atas sudah membuktikan tidak ada kolom isi.)
      if (text !== phrase) expect(await auditHas(x.conv, text), `isi pesan ${JSON.stringify(text)} tidak boleh ada di audit`).toBe(false);

      expect(await convOf(x.conv), "opt-out tidak mematikan AI dan tidak menandai tinjau").toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 0, review_flag: null });
      expect(await outboundCount(x.conv), "tidak ada pesan konfirmasi ke pelanggan (D-61)").toBe(1);
      expect(mock.sends(), "tidak ada pengiriman ke Meta (tidak ada konfirmasi opt-out)").toHaveLength(0);

      const r = await runAt(x.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, canceled: 0 });
      await expectNoSend(x.conv, "sesudah opt-out");
      expect((await runAt(x.due2)), "FU-2 juga tidak hidup").toMatchObject({ claimed: 0, sent: 0 });
      await expectNoSend(x.conv, "FU-2 sesudah opt-out");
    });

    it.each([
      "tidak mau stop belajar", "bus stop", "kenapa harus berhenti",
      "tolong jangan berhenti menghubungi saya", "Cara unsubscribe newsletter gimana?", // P108-3: mengandung frasa bawaan baru tetapi BUKAN permintaan berhenti
    ])("NEGATIF %j ⇒ hanya 'pelanggan_membalas': tidak ada opt-out, tidak ada baris kendali, tidak ada audit opt-out", async (text) => {
      const w = await world();
      const x = await sched(w);
      const wamid = await customerWebhook(w, { text, from: x.s.customerId });
      await msgIdOf(wamid); // pesan tersimpan sebagai pesan pelanggan biasa

      await expectCancelled(x, "pelanggan_membalas", `pesan ${JSON.stringify(text)}`);
      expect(await controlsOf(x.conv), "tidak ada baris kendali").toEqual([]);
      expect(await auditOf("follow_up.opt_out_set", x.conv), "tidak ada audit opt-out").toEqual([]);
      expect(await convOf(x.conv)).toMatchObject({ ai_status: "aktif", ai_version: 0 });
      expect(await outboundCount(x.conv)).toBe(1);
      await expectNoSend(x.conv, "pesan negatif");
    });

    it("flag follow_up MATI + pesan 'stop': ingest Tahap 1–5 identik — pesan tersimpan, TIDAK ada baris kendali, TIDAK ada audit follow_up, TIDAK ada jadwal", async () => {
      const w = await world({ flag: false });
      const s = await seedRepliedConversation(w, { triggerAt: T() });
      expect(s.scheduleReason, "flag mati ⇒ penjadwalan menolak").toBe("flag_mati");

      const wamid = await customerWebhook(w, { text: "stop", from: s.customerId });
      const m = await q("select source, direction, is_history from messages where provider_message_id = $1", [wamid]);
      expect(m, "pesan 'stop' tersimpan seperti pesan pelanggan biasa").toEqual([{ source: "pelanggan", direction: "masuk", is_history: false }]);
      expect(await controlsOf(s.conversationId), "flag mati ⇒ tidak ada penulisan kendali").toEqual([]);
      expect(await fuAuditCount(s.conversationId), "flag mati ⇒ tidak ada audit follow_up").toBe(0);
      expect(await scheduleCount(s.conversationId)).toBe(0);
      expect(await convOf(s.conversationId)).toMatchObject({ ai_status: "aktif", ai_version: 0, review_flag: null });
      expect(await outboundCount(s.conversationId), "tanpa pesan konfirmasi").toBe(1);
      expect(mock.sends(), "tidak ada pengiriman ke Meta").toHaveLength(0);
    });

    it("kontrak #3: pesan history 'stop' TIDAK mencatat opt-out dan TIDAK membatalkan jadwal; sesudahnya jadwal baru tetap lahir (history tidak dianggap opt-out oleh pemindaian penjadwal)", async () => {
      const w = await world();
      const t2 = T();
      const a = await sched(w, { triggerAt: addMin(t2, -60) });
      const before = { row: await scheduleRow(a.id), steps: await stepsOf(a.id) };

      const hid = `wamid.uji.fu-hist.${randomUUID().slice(0, 10)}`;
      const thread = histThread({ id: a.s.customerId, messages: [histMsg(hid, { from: a.s.customerId, text: "stop", ts: secAgo(7200) })] });
      const r = await postWebhook(envelope([historyFull([thread], { phase: 0, chunk_order: 1, progress: 10 }, PHONE_ADM)], WABA));
      expect(r.status, `webhook history ditolak: ${r.text}`).toBe(200);
      await drain();

      const h = await q("select source, direction, is_history from messages where provider_message_id = $1", [hid]);
      expect(h, "kontrol positif: pesan history benar-benar masuk lewat ingest").toEqual([{ source: "history", direction: "masuk", is_history: true }]);
      expect(await controlsOf(a.conv), "history tidak mencatat opt-out").toEqual([]);
      expect(await auditOf("follow_up.opt_out_set", a.conv)).toEqual([]);
      expect(await scheduleOf(a.conv), "jadwal tidak dibatalkan history").toEqual([{ id: a.id, status: "aktif", cancelReason: null }]);
      expect(await scheduleRow(a.id), "jadwal tidak diubah/diperpanjang").toEqual(before.row);
      expect(await stepsOf(a.id)).toEqual(before.steps);

      // Giliran berikutnya: pemindaian historis penjadwal hanya melihat pesan pelanggan langsung, jadi 'stop' history tidak menghalangi.
      const b = await seedRepliedConversation(w, { conversationId: a.conv, triggerAt: t2 });
      expect(b.scheduleReason, "history 'stop' bukan opt-out").toBeUndefined();
      expect(b.scheduleId).toBeTruthy();
      expect(await scheduleOf(a.conv)).toEqual([{ id: b.scheduleId, status: "aktif", cancelReason: null }, { id: a.id, status: "batal", cancelReason: "digantikan" }]);
      expect(await controlsOf(a.conv)).toEqual([]);
    }, 60_000);
  });

  /* ═══════════════════════════ 2. Opt-out manual admin ═══════════════════════════ */

  describe("@tahap-6 follow-up K2: opt-out manual admin (setFollowUpOptOut; D-61)", () => {
    it("menandai ⇒ batal 'opt_out' (sumber admin, tanpa id pesan/frasa), audit opt_out_set; idempoten; mencabut ⇒ audit opt_out_revoked, jadwal lama TIDAK hidup, balasan AI berikutnya membuat jadwal BARU yang terkirim", async () => {
      const w = await world();
      const t2 = T();
      const a = await sched(w, { triggerAt: addMin(t2, -60) });
      const ctx = w.controller.ctx;

      const r1 = await setFollowUpOptOut(ctx, a.conv, true);
      expect(r1).toEqual({ optedOut: true, changed: true, canceled: 1 });
      const ctl = await controlsOf(a.conv);
      expect(ctl).toHaveLength(1);
      expect(ctl[0]).toMatchObject({ opt_out_source: "admin", opt_out_by: w.controller.user.id, opt_out_message_id: null, opt_out_phrase: null, paused_at: null });
      await expectCancelled(a, "opt_out", "opt-out manual");
      const set = await auditOf("follow_up.opt_out_set", a.conv);
      expect(set).toHaveLength(1);
      expect(set[0]!.metadata).toMatchObject({ conversationId: a.conv, source: "admin" });
      expect(set[0]!.actor_label, "pelaku = pengguna, bukan sistem").not.toBe("sistem:follow-up");

      const again = await setFollowUpOptOut(ctx, a.conv, true);
      expect(again, "idempoten").toEqual({ optedOut: true, changed: false, canceled: 0 });
      expect(await auditOf("follow_up.opt_out_set", a.conv), "audit tidak ganda").toHaveLength(1);
      expect(await runAt(a.due1), "tidak ada langkah jatuh tempo").toMatchObject({ claimed: 0, sent: 0 });
      await expectNoSend(a.conv, "sesudah opt-out manual");

      // Pencabutan eksplisit dan teraudit; jadwal lama TIDAK dihidupkan.
      const rev = await setFollowUpOptOut(ctx, a.conv, false);
      expect(rev).toEqual({ optedOut: false, changed: true, canceled: 0 });
      const cleared = await controlsOf(a.conv);
      expect(cleared[0], "semua kolom opt-out dikosongkan (CHECK follow_up_chat_controls_optout)").toMatchObject({ opted_out_at: null, opt_out_source: null, opt_out_message_id: null, opt_out_phrase: null, opt_out_by: null });
      const revoked = await auditOf("follow_up.opt_out_revoked", a.conv);
      expect(revoked).toHaveLength(1);
      expect(revoked[0]!.metadata).toMatchObject({ conversationId: a.conv, previousSource: "admin" });
      expect(await setFollowUpOptOut(ctx, a.conv, false), "mencabut lagi: tidak berubah").toEqual({ optedOut: false, changed: false, canceled: 0 });
      expect(await auditOf("follow_up.opt_out_revoked", a.conv), "audit pencabutan tidak ganda").toHaveLength(1);
      await expectCancelled(a, "opt_out", "sesudah pencabutan (jadwal lama tetap batal)");
      expect(await runAt(addMin(a.due1, 1))).toMatchObject({ claimed: 0, sent: 0 });
      await expectNoSend(a.conv, "sesudah pencabutan, jadwal lama");

      // Balasan AI berikutnya ⇒ jadwal BARU yang hidup dan terkirim.
      const b = await seedRepliedConversation(w, { conversationId: a.conv, triggerAt: t2 });
      expect(b.scheduleReason, "setelah dicabut, jadwal baru boleh lahir").toBeUndefined();
      const bid = b.scheduleId as string;
      expect(bid).toBeTruthy();
      expect(await scheduleOf(a.conv)).toEqual([{ id: bid, status: "aktif", cancelReason: null }, { id: a.id, status: "batal", cancelReason: "opt_out" }]);
      const due1b = dueOf(await stepsOf(bid), 1);
      expect(await runAt(due1b)).toMatchObject({ claimed: 1, sent: 1, canceled: 0, failed: 0 });
      const sent = await fuMessages(a.conv);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ body: FU_TEXT_1, status: "diterima_api", idempotency_key: `fu-${await stepIdOf(bid, 1)}` });
      expect(mock.sends()).toHaveLength(1);
      expect((await stepsOf(a.id)).map((r) => r.status), "langkah jadwal lama tetap batal").toEqual(["batal", "batal"]);
    }, 60_000);

    it("opt-out berlaku SAMPAI dicabut walau pelanggan menulis lagi (webhook nyata) dan AI membalas: tidak ada jadwal baru ('opt_out'); baris kendali tidak berubah", async () => {
      const w = await world();
      const t2 = T();
      const a = await sched(w, { triggerAt: addMin(t2, -60) });
      await setFollowUpOptOut(w.controller.ctx, a.conv, true);
      const before = (await controlsOf(a.conv))[0];

      // pelanggan menulis lagi (teks biasa) — diatur sebelum pemicu giliran berikutnya supaya urutan pesan jelas
      await customerWebhook(w, { text: "Baik, terima kasih informasinya. (CONTOH)", from: a.s.customerId, at: addMin(a.s.scheduleNow, 5) });
      expect(await controlsOf(a.conv), "pesan biasa tidak mengubah kendali").toEqual([before]);

      const b = await seedRepliedConversation(w, { conversationId: a.conv, triggerAt: t2 });
      expect(b.scheduleId, "opt-out masih berlaku ⇒ tidak ada jadwal baru").toBeNull();
      expect(b.scheduleReason).toBe("opt_out");
      expect(await scheduleCount(a.conv), "hanya jadwal lama (batal)").toBe(1);
      expect((await controlsOf(a.conv))[0], "sumber/waktu opt-out admin tidak ditimpa").toEqual(before);
    }, 60_000);

    it("DICURIGAI GAGAL (bug produksi?): opt-out PELANGGAN yang dicabut admin tidak boleh dicatat ulang oleh pemindaian historis pada penjadwalan berikutnya (prompt §8: 'sampai admin mencabut')", async () => {
      // schedule.ts memindai 200 pesan teks pelanggan terbaru TANPA batas waktu pencabutan; pesan 'stop' lama masih ada ⇒ opt-out dicatat ulang dan jadwal ditolak ('opt_out'),
      // sehingga pencabutan oleh admin tidak pernah efektif selama pesan itu masih dalam 200 pesan terbaru. Tes ini menyatakan perilaku yang BENAR menurut prompt §8.
      const w = await world();
      const t2 = T();
      const a = await sched(w, { triggerAt: addMin(t2, -60) });
      await customerWebhook(w, { text: "stop", from: a.s.customerId, at: addMin(a.s.scheduleNow, 5) });
      await expectCancelled(a, "opt_out", "opt-out pelanggan");
      expect((await controlsOf(a.conv))[0]).toMatchObject({ opt_out_source: "pelanggan" });

      expect(await setFollowUpOptOut(w.controller.ctx, a.conv, false)).toEqual({ optedOut: false, changed: true, canceled: 0 });
      const b = await seedRepliedConversation(w, { conversationId: a.conv, triggerAt: t2 });
      expect(b.scheduleReason, "sesudah dicabut admin, jadwal baru harus dapat lahir").toBeUndefined();
      expect(b.scheduleId).toBeTruthy();
      expect((await controlsOf(a.conv))[0], "opt-out tidak boleh tercatat ulang").toMatchObject({ opted_out_at: null, opt_out_source: null });
    }, 60_000);
  });

  /* ═══════════════════════════ 3. Jeda per chat ═══════════════════════════ */

  describe("@tahap-6 follow-up K2: jeda per chat (setFollowUpPaused)", () => {
    it("menjeda ⇒ batal 'jeda_chat'; audit paused/resumed HANYA saat berubah; melanjutkan TIDAK menghidupkan jadwal lama; balasan AI berikutnya membuat jadwal baru yang terkirim", async () => {
      const w = await world();
      const t2 = T();
      const a = await sched(w, { triggerAt: addMin(t2, -60) });
      const ctx = w.controller.ctx;

      expect(await setFollowUpPaused(ctx, a.conv, true)).toEqual({ paused: true, changed: true, canceled: 1 });
      const ctl = await controlsOf(a.conv);
      expect(ctl[0]).toMatchObject({ paused_by: w.controller.user.id, opted_out_at: null, opt_out_source: null });
      expect(ctl[0].paused_at).toBeInstanceOf(Date);
      await expectCancelled(a, "jeda_chat", "jeda");
      expect(await auditOf("follow_up.paused", a.conv), "audit paused tepat satu").toHaveLength(1);

      expect(await setFollowUpPaused(ctx, a.conv, true), "menjeda lagi: tidak berubah, tidak ada yang dibatalkan").toEqual({ paused: true, changed: false, canceled: 0 });
      expect(await auditOf("follow_up.paused", a.conv), "audit paused tidak ganda").toHaveLength(1);
      expect(await runAt(a.due1), "dijeda ⇒ tidak ada langkah jatuh tempo").toMatchObject({ claimed: 0, sent: 0 });
      await expectNoSend(a.conv, "saat dijeda");

      expect(await setFollowUpPaused(ctx, a.conv, false)).toEqual({ paused: false, changed: true, canceled: 0 });
      expect((await controlsOf(a.conv))[0]).toMatchObject({ paused_at: null, paused_by: null });
      expect(await auditOf("follow_up.resumed", a.conv), "audit resumed tepat satu").toHaveLength(1);
      expect(await setFollowUpPaused(ctx, a.conv, false), "melanjutkan lagi: tidak berubah").toEqual({ paused: false, changed: false, canceled: 0 });
      expect(await auditOf("follow_up.resumed", a.conv), "audit resumed tidak ganda").toHaveLength(1);
      expect(await auditOf("follow_up.paused", a.conv), "audit paused tetap satu").toHaveLength(1);

      // melanjutkan jeda TIDAK menghidupkan jadwal lama
      await expectCancelled(a, "jeda_chat", "sesudah melanjutkan (jadwal lama tetap batal)");
      expect(await runAt(addMin(a.due1, 1))).toMatchObject({ claimed: 0, sent: 0 });
      await expectNoSend(a.conv, "sesudah melanjutkan, jadwal lama");

      // jadwal BARU hanya lahir dari balasan AI berikutnya
      const b = await seedRepliedConversation(w, { conversationId: a.conv, triggerAt: t2 });
      expect(b.scheduleReason, "setelah dilanjutkan, jadwal baru boleh lahir").toBeUndefined();
      const bid = b.scheduleId as string;
      expect(bid).toBeTruthy();
      expect(await runAt(dueOf(await stepsOf(bid), 1))).toMatchObject({ claimed: 1, sent: 1, canceled: 0 });
      expect(await fuMessages(a.conv)).toHaveLength(1);
      expect(mock.sends()).toHaveLength(1);
    }, 60_000);
  });

  /* ═══════════════════════════ 4. Kill switch ═══════════════════════════ */

  type KillCase = { name: string; scope: (x: { conv: string; channelId: string }) => KillScope; reason: (x: { conv: string; channelId: string }) => string };
  const KILL_CASES: KillCase[] = [
    { name: "global", scope: () => ({ type: "global" }), reason: () => "kill_switch:global" },
    { name: "channel", scope: (x) => ({ type: "channel", ref: x.channelId }), reason: (x) => `kill_switch:channel:${x.channelId}` },
    { name: "fitur follow_up", scope: () => ({ type: "feature", ref: "follow_up" }), reason: () => "kill_switch:feature:follow_up" },
    { name: "chat", scope: (x) => ({ type: "chat", ref: x.conv }), reason: (x) => `kill_switch:chat:${x.conv}` },
  ];
  const isEngaged = async (scope: KillScope) => (await q("select engaged from kill_switches where scope_type = $1 and scope_ref = $2", [scope.type, scope.type === "global" ? "" : scope.ref]))[0]?.engaged as boolean | undefined;

  describe("@tahap-6 follow-up K2: kill switch (kontrak #7) — penyapu, riwayat, titik komit", () => {
    it.each(KILL_CASES)("kill switch $name MENYALA lewat layanan ⇒ runAt membatalkan 'kill_switch:<cakupan>', 0 pesan, 0 POST; dilepas ⇒ jadwal TETAP batal dan tidak hidup lagi; modul follow-up tidak melepas sendiri", async (c) => {
      const w = await world();
      const x = await sched(w);
      const ctx = await makeSuperCtx();
      const target = { conv: x.conv, channelId: w.chA.id };
      const scope = c.scope(target);
      const reason = c.reason(target);
      if (scope.type === "channel") await setChannelKillSwitch(ctx, scope.ref, true, "uji kill switch (CONTOH)");
      else await setKillSwitch(ctx, scope, true, "uji kill switch (CONTOH)");

      const r = await runAt(x.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, canceled: 1 });
      await expectCancelled(x, reason, `kill switch ${c.name}`);
      await expectNoSend(x.conv, `kill switch ${c.name}`);
      expect(await isEngaged(scope), "kill switch tetap menyala: modul follow-up tidak pernah melepasnya").toBe(true);
      expect((await runAt(addMin(x.due1, 1))), "siklus berikutnya tidak mengubah apa pun").toMatchObject({ claimed: 0, sent: 0, canceled: 0 });
      expect(await isEngaged(scope)).toBe(true);

      // dilepas MANUSIA ⇒ jadwal yang sudah batal tidak hidup lagi
      if (scope.type === "channel") await setChannelKillSwitch(ctx, scope.ref, false, "");
      else await setKillSwitch(ctx, scope, false, "");
      expect(await isEngaged(scope)).toBe(false);
      for (const at of [addMin(x.due1, 2), x.due2]) expect(await runAt(at), `runAt ${at.toISOString()} sesudah dilepas`).toMatchObject({ claimed: 0, sent: 0, canceled: 0 });
      await expectCancelled(x, reason, `kill switch ${c.name} dilepas`);
      await expectNoSend(x.conv, `kill switch ${c.name} dilepas`);
    }, 60_000);

    it.each(KILL_CASES)("kill switch $name menyala LALU DILEPAS sebelum jatuh tempo (engaged_at > created_at jadwal) ⇒ penyapu tetap membatalkan; tidak hidup lagi", async (c) => {
      const w = await world();
      const x = await sched(w);
      const target = { conv: x.conv, channelId: w.chA.id };
      const scope = c.scope(target);
      await setKill(scope, { engaged: true, engagedAt: addMin(x.s.scheduleNow, 1) });
      await setKill(scope, { engaged: false });
      expect(await isEngaged(scope), "kontrol positif: sudah dilepas").toBe(false);

      const sw = await sweepFollowUps(x.due1);
      expect(sw, JSON.stringify(sw)).toMatchObject({ flagEnabled: true, canceledSchedules: 1 });
      await expectCancelled(x, c.reason(target), `riwayat kill switch ${c.name}`);
      await expectNoSend(x.conv, `riwayat kill switch ${c.name}`);
      for (const at of [x.due1, x.due2]) expect(await runAt(at), `runAt ${at.toISOString()}`).toMatchObject({ claimed: 0, sent: 0, canceled: 0 });
      await expectNoSend(x.conv, `riwayat kill switch ${c.name}, sesudah runAt`);
    }, 60_000);

    it.each(KILL_CASES)("kill switch $name menyala dan dilepas SEBELUM jadwal dibuat (engaged_at lebih tua) ⇒ TIDAK membatalkan: FU-1 terkirim tepat satu kali", async (c) => {
      const w = await world();
      const s = await seedRepliedConversation(w, { triggerAt: T(), schedule: false }); // percakapan ada; jadwal belum
      const scope = c.scope({ conv: s.conversationId, channelId: w.chA.id });
      await setKill(scope, { engaged: false, engagedAt: addMin(s.triggerAt, -30) }); // pernah menyala (30 menit sebelum pemicu) lalu dilepas
      const made = await scheduleSeeded(s);
      expect(made.scheduleId, `jadwal harus lahir (alasan: ${made.reason ?? "-"})`).toBeTruthy();
      expect(made.reason).toBeUndefined();
      const id = made.scheduleId as string;
      const r = await runAt(dueOf(await stepsOf(id), 1));
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, canceled: 0, failed: 0 });
      expect(await fuMessages(s.conversationId)).toHaveLength(1);
      expect(mock.sends()).toHaveLength(1);
      expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "aktif", cancelReason: null }]);
    }, 60_000);

    it.each([
      { name: "channel LAIN (Hotline)", scope: (w: FuWorld): KillScope => ({ type: "channel", ref: w.chB.id }) },
      { name: "chat LAIN", scope: (): KillScope => ({ type: "chat", ref: randomUUID() }) },
      { name: "fitur ai_reply", scope: (): KillScope => ({ type: "feature", ref: "ai_reply" }) },
      { name: "fitur template_send", scope: (): KillScope => ({ type: "feature", ref: "template_send" }) },
    ])("kill switch pada $name menyala ⇒ TIDAK membatalkan follow-up percakapan ini: FU-1 terkirim", async (c) => {
      const w = await world();
      const x = await sched(w);
      await setKill(c.scope(w), { engaged: true });
      const r = await runAt(x.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, canceled: 0 });
      expect(await fuMessages(x.conv)).toHaveLength(1);
      expect(mock.sends()).toHaveLength(1);
      expect(await scheduleOf(x.conv)).toEqual([{ id: x.id, status: "aktif", cancelReason: null }]);
    });

    it.each(KILL_CASES)("TITIK KOMIT memeriksa kill switch $name sendiri (tanpa penyapu): langkah sudah diklaim, kill switch menyala, processStep ⇒ batal PASTI, 0 pesan, 0 POST", async (c) => {
      const w = await world();
      const x = await sched(w);
      const target = { conv: x.conv, channelId: w.chA.id };
      const scope = c.scope(target);
      const claimed = await claimStep(await stepIdOf(x.id, 1), x.due1);
      expect(claimed, "langkah 1 harus berhasil diklaim").not.toBeNull();
      expect(claimed!.status).toBe("diproses");
      await setKill(scope, { engaged: true }); // menyala SESUDAH klaim, SEBELUM titik komit
      const outcome = await processStep(claimed!, { now: () => x.due1 });
      expect(outcome).toBe("canceled");
      await expectCancelled(x, c.reason(target), `titik komit, kill switch ${c.name}`);
      expect((await stepsOf(x.id))[0]!.messageId, "tidak ada pesan tertaut").toBeNull();
      await expectNoSend(x.conv, `titik komit, kill switch ${c.name}`);
      expect(await isEngaged(scope), "tetap menyala (tidak dilepas modul follow-up)").toBe(true);
    }, 60_000);

    it("statis: modul follow-up TIDAK menulis tabel kill_switches dan tidak memanggil fungsi yang menyala/melepas kill switch (hanya checkAutomation/killSwitchSince dan satu SELECT penyapu)", () => {
      const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/.*$/gm, "");
      const dir = "src/modules/follow-up";
      const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
      expect(files, "kontrol positif: berkas modul terbaca").toEqual(expect.arrayContaining(["runner.ts", "schedule.ts", "cancel.ts", "controls.ts", "hooks.ts", "texts.ts", "settings.ts"]));
      for (const f of files) {
        const src = stripComments(readFileSync(`${dir}/${f}`, "utf8"));
        expect(src, `${f}: tidak boleh memakai tabel kill_switches lewat ORM`).not.toMatch(/\bkillSwitches\b/);
        expect(src, `${f}: tidak boleh menulis kill_switches lewat SQL`).not.toMatch(/\b(insert\s+into|update|delete\s+from)\s+kill_switches\b/i);
        expect(src, `${f}: tidak boleh menyalakan/melepas kill switch`).not.toMatch(/\b(setKillSwitch|setChannelKillSwitch|engageKillSwitchBySystem|applyKillSwitch)\b/);
      }
      const runner = stripComments(readFileSync(`${dir}/runner.ts`, "utf8"));
      expect(runner, "kontrol positif: penyapu memang membaca kill_switches").toMatch(/FROM kill_switches/);
      expect(runner).toMatch(/checkAutomation/);
      expect(runner).toMatch(/killSwitchSince/);
      const mentions = [...runner.matchAll(/kill_switches/g)];
      for (const m of mentions) expect(runner.slice(Math.max(0, (m.index ?? 0) - 6), m.index), "setiap penyebutan tabel kill_switches di runner adalah pembacaan (FROM)").toMatch(/FROM\s*$/);
    });
  });

  /* ═══════════════════════════ 5. Flag follow_up dimatikan ═══════════════════════════ */

  describe("@tahap-6 follow-up K2: flag follow_up dimatikan", () => {
    it("flag dimatikan ⇒ runAt membatalkan SEMUA jadwal aktif (lintas channel) 'flag_dimatikan' dan 0 pesan; dinyalakan lagi ⇒ jadwal batal tidak hidup dan tidak ada jadwal baru untuk percakapan lama", async () => {
      const w = await world();
      await makeTeamReady(w.teamB); // Hotline juga siap supaya ada jadwal di channel kedua
      const a = await sched(w);
      const b = await sched(w);
      const c = await sched(w, { channel: "B" });
      const all = [a, b, c];
      expect(new Set(all.map((x) => x.conv)).size, "tiga percakapan berbeda").toBe(3);
      const scheduledBefore = await Promise.all(all.map((x) => auditOf("follow_up.scheduled", x.id)));
      for (const [i, rows] of scheduledBefore.entries()) expect(rows, `audit scheduled #${i}`).toHaveLength(1);

      await enableFollowUp(false);
      const r = await runAt(a.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, canceled: 3 });
      for (const x of all) await expectCancelled(x, "flag_dimatikan", `flag mati, percakapan ${x.conv}`);
      for (const x of all) await expectNoSend(x.conv, `flag mati, percakapan ${x.conv}`);
      expect(mock.calls, "tidak ada panggilan ke Meta").toHaveLength(0);

      await enableFollowUp(true);
      for (const at of [a.due1, c.due1, a.due2]) expect(await runAt(at), `runAt ${at.toISOString()} sesudah flag menyala lagi`).toMatchObject({ claimed: 0, sent: 0, canceled: 0 });
      for (const x of all) {
        await expectCancelled(x, "flag_dimatikan", `flag menyala lagi, percakapan ${x.conv}`);
        expect(await scheduleCount(x.conv), "tidak ada jadwal baru untuk percakapan lama").toBe(1);
        expect(await auditOf("follow_up.scheduled", x.id), "audit scheduled tidak bertambah").toHaveLength(1);
      }
      for (const x of all) await expectNoSend(x.conv, `flag menyala lagi, percakapan ${x.conv}`);
    }, 60_000);

    it("flag dimatikan SESUDAH langkah diklaim (titik komit, bukan penyapu) ⇒ processStep membatalkan 'flag_dimatikan': 0 pesan, 0 POST", async () => {
      const w = await world();
      const x = await sched(w);
      const claimed = await claimStep(await stepIdOf(x.id, 1), x.due1);
      expect(claimed, "langkah 1 harus berhasil diklaim").not.toBeNull();
      await enableFollowUp(false);
      expect(await processStep(claimed!, { now: () => x.due1 })).toBe("canceled");
      await expectCancelled(x, "flag_dimatikan", "titik komit, flag mati");
      await expectNoSend(x.conv, "titik komit, flag mati");
    });
  });

  /* ═══════════════════════════ 6. Tim dinonaktifkan ═══════════════════════════ */

  describe("@tahap-6 follow-up K2: tim dinonaktifkan", () => {
    it("setTeamFollowUpEnabled(false) ⇒ SEMUA jadwal aktif tim itu batal 'tim_dinonaktifkan'; jadwal tim LAIN tidak tersentuh dan tetap terkirim", async () => {
      const w = await world();
      const a1 = await sched(w); // tim Admisi
      const a2 = await sched(w); // tim Admisi
      const k = await sched(w, { team: w.teamK }); // tim Kemitraan (channel yang sama)
      expect(k.s.customerId, "pelanggan berbeda").not.toBe(a1.s.customerId);

      const res = await setTeamFollowUpEnabled(w.manager.ctx, w.teamA, false);
      expect(res).toEqual({ teamId: w.teamA, enabled: false, changed: true, canceledSchedules: 2 });
      await expectCancelled(a1, "tim_dinonaktifkan", "tim Admisi #1");
      await expectCancelled(a2, "tim_dinonaktifkan", "tim Admisi #2");
      const dis = await auditOf("follow_up_team.disabled", w.teamA);
      expect(dis).toHaveLength(1);
      expect(dis[0]!.metadata).toMatchObject({ teamId: w.teamA, canceledSchedules: 2 });
      expect(await scheduleOf(k.conv), "jadwal tim Kemitraan tidak tersentuh").toEqual([{ id: k.id, status: "aktif", cancelReason: null }]);
      expect((await stepsOf(k.id)).map((r) => r.status)).toEqual(["terjadwal", "terjadwal"]);

      const r = await runAt(k.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, canceled: 0 });
      expect(await fuMessages(k.conv)).toHaveLength(1);
      expect(await fuMessages(a1.conv)).toEqual([]);
      expect(await fuMessages(a2.conv)).toEqual([]);
      expect(mock.sends(), "tepat satu POST (milik tim Kemitraan)").toHaveLength(1);
      expect(mock.sends()[0]!.json).toMatchObject({ to: k.s.customerId });
    }, 60_000);

    it("tim is_active=false di tabel teams (tanpa hook) ⇒ TITIK KOMIT membatalkan 'tim_dinonaktifkan': 0 pesan, 0 POST", async () => {
      const w = await world();
      const x = await sched(w);
      await q("update teams set is_active = false where id = $1", [w.teamA]);
      const r = await runAt(x.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 0, canceled: 1 });
      await expectCancelled(x, "tim_dinonaktifkan", "tim nonaktif di tabel teams");
      await expectNoSend(x.conv, "tim nonaktif di tabel teams");
    });
  });

  /* ═══════════════════════════ 7. History, echo, dan webhook ganda (kontrak #3) ═══════════════════════════ */

  describe("@tahap-6 follow-up K2: history, echo, dan webhook ganda tidak membuat atau memperpanjang jadwal (kontrak #3)", () => {
    it("history masuk: jadwal aktif TIDAK berubah sama sekali (baris jadwal dan langkah identik) dan tidak ada jadwal/audit scheduled baru", async () => {
      const w = await world();
      const a = await sched(w);
      const before = { row: await scheduleRow(a.id), steps: await stepsOf(a.id), audit: await fuAuditCount(a.conv) };
      const hid = `wamid.uji.fu-hist.${randomUUID().slice(0, 10)}`;
      const thread = histThread({ id: a.s.customerId, messages: [histMsg(hid, { from: a.s.customerId, text: "Pertanyaan lama dari riwayat. (CONTOH)", ts: secAgo(7200) })] });
      const r = await postWebhook(envelope([historyFull([thread], { phase: 0, chunk_order: 1, progress: 10 }, PHONE_ADM)], WABA));
      expect(r.status, `webhook history ditolak: ${r.text}`).toBe(200);
      await drain();
      expect(await q("select is_history from messages where provider_message_id = $1", [hid]), "kontrol positif: pesan history masuk lewat ingest").toEqual([{ is_history: true }]);
      expect(await scheduleCount(a.conv), "jumlah jadwal tidak berubah").toBe(1);
      expect(await scheduleRow(a.id)).toEqual(before.row);
      expect(await stepsOf(a.id)).toEqual(before.steps);
      expect(await fuAuditCount(a.conv), "tidak ada audit follow_up baru").toBe(before.audit);
    });

    it("echo dari HP: tidak membuat jadwal baru (jumlah jadwal/langkah/audit scheduled tetap); jadwal yang ada hanya DIBATALKAN 'echo_hp'", async () => {
      const w = await world();
      const a = await sched(w);
      await echoWebhook(w, { to: a.s.customerId });
      expect(await scheduleCount(a.conv), "jumlah jadwal tidak berubah").toBe(1);
      expect(Number((await q("select count(*)::int n from follow_up_steps where conversation_id = $1", [a.conv]))[0].n)).toBe(2);
      expect(await auditOf("follow_up.scheduled", a.id), "audit scheduled tetap satu").toHaveLength(1);
      expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "echo_hp" }]);
      expect(await runAt(a.due1)).toMatchObject({ claimed: 0, sent: 0 });
      await expectNoSend(a.conv, "sesudah echo");
    });

    it("webhook pelanggan GANDA (wamid sama dikirim dua kali): pengiriman kedua tidak membatalkan jadwal BARU yang lahir sesudahnya dan tidak membuat jadwal", async () => {
      const w = await world();
      const t2 = T();
      const a = await sched(w, { triggerAt: addMin(t2, -60) });
      const wamid = `wamid.uji.fu-dup.${randomUUID().slice(0, 10)}`;
      const ts = secAgo(5); // sama pada kedua pengiriman (payload identik)
      const at = addMin(a.s.scheduleNow, 5);
      await customerWebhook(w, { id: wamid, ts, text: "Saya masih mempertimbangkan. (CONTOH)", from: a.s.customerId, at });
      expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "pelanggan_membalas" }]);
      expect(await auditOf("follow_up.cancelled", a.id), "pembatalan pertama: tepat satu audit").toHaveLength(1);

      const b = await seedRepliedConversation(w, { conversationId: a.conv, triggerAt: t2 }); // balasan AI berikutnya ⇒ jadwal baru
      const bid = b.scheduleId as string;
      expect(bid, `jadwal baru harus lahir (alasan: ${b.scheduleReason ?? "-"})`).toBeTruthy();
      const bAudit = await fuAuditCount(a.conv);

      await customerWebhook(w, { id: wamid, ts, text: "Saya masih mempertimbangkan. (CONTOH)", from: a.s.customerId, at }); // pengiriman ulang yang sama
      expect(Number((await q("select count(*)::int n from messages where provider_message_id = $1", [wamid]))[0].n), "tetap satu pesan").toBe(1);
      expect(await scheduleOf(a.conv), "jadwal baru TIDAK dibatalkan oleh duplikat").toEqual([{ id: bid, status: "aktif", cancelReason: null }, { id: a.id, status: "batal", cancelReason: "pelanggan_membalas" }]);
      expect((await stepsOf(bid)).map((r) => r.status)).toEqual(["terjadwal", "terjadwal"]);
      expect(await auditOf("follow_up.cancelled", bid), "jadwal baru tanpa audit pembatalan").toEqual([]);
      expect(await auditOf("follow_up.cancelled", a.id), "pembatalan lama tidak ganda").toHaveLength(1);
      expect(await fuAuditCount(a.conv), "duplikat tidak menambah audit follow_up").toBe(bAudit);
      expect(await scheduleCount(a.conv), "tidak ada jadwal tambahan").toBe(2);
    }, 60_000);
  });

  /* ═══════════════════════════ 8. Titik komit: keadaan diubah lewat SQL (tanpa hook) ═══════════════════════════ */

  type CommitCase = { name: string; reason: string; mutate: (x: { w: FuWorld; s: Seeded }) => Promise<unknown> };
  const AT = (s: Seeded, min: number) => addMin(s.scheduleNow, min);
  const COMMIT_CASES: CommitCase[] = [
    { name: "pelanggan menulis teks (insert langsung)", reason: "pelanggan_membalas", mutate: ({ w, s }) => customerSays(w, s.conversationId, { at: AT(s, 10) }) },
    { name: "pelanggan mengirim gambar", reason: "pelanggan_membalas", mutate: ({ w, s }) => customerSays(w, s.conversationId, { at: AT(s, 10), type: "image" }) },
    { name: "pelanggan bereaksi", reason: "pelanggan_membalas", mutate: ({ w, s }) => customerSays(w, s.conversationId, { at: AT(s, 10), type: "reaction" }) },
    { name: "pelanggan mengirim stiker", reason: "pelanggan_membalas", mutate: ({ w, s }) => customerSays(w, s.conversationId, { at: AT(s, 10), type: "sticker" }) },
    { name: "pesan pelanggan terlambat tiba (waktu provider 30 menit sebelum kedatangan)", reason: "pelanggan_membalas", mutate: ({ w, s }) => customerSays(w, s.conversationId, { at: AT(s, 40), late: true }) },
    { name: "pesan pelanggan tanpa waktu terbukti (provider_ts kosong)", reason: "pelanggan_membalas", mutate: ({ w, s }) => customerSays(w, s.conversationId, { at: AT(s, 10), noProof: true }) },
    { name: "admin membalas dari inbox (keluar te_one)", reason: "admin_membalas", mutate: ({ s }) => adminSaysDirect(s.conversationId, { at: AT(s, 5) }) },
    { name: "balasan dari HP (keluar whatsapp_business_app)", reason: "echo_hp", mutate: ({ s }) => adminSaysDirect(s.conversationId, { at: AT(s, 5), source: "whatsapp_business_app" }) },
    { name: "pesan AI lain sesudah jadwal dibuat", reason: "digantikan", mutate: ({ s }) => adminSaysDirect(s.conversationId, { at: AT(s, 5), source: "ai" }) },
    { name: "AI dimatikan (status off, alasan manual)", reason: "ai_off:manual", mutate: ({ s }) => q("update conversations set ai_status = 'off', ai_off_reason = 'manual' where id = $1", [s.conversationId]) },
    { name: "versi AI berubah (dimatikan lalu dinyalakan lagi)", reason: "ai_berubah", mutate: ({ s }) => q("update conversations set ai_version = ai_version + 1 where id = $1", [s.conversationId]) },
    { name: "percakapan dialihkan ke tim lain", reason: "dialihkan_tim", mutate: ({ w, s }) => q("update conversations set team_id = $2 where id = $1", [s.conversationId, w.teamB]) },
    { name: "ditandai perlu ditinjau", reason: "perlu_ditinjau", mutate: ({ s }) => q("update conversations set review_flag = 'pesan_terlambat' where id = $1", [s.conversationId]) },
    { name: "opt-out tercatat (SQL)", reason: "opt_out", mutate: ({ s }) => q("insert into follow_up_chat_controls(conversation_id, opted_out_at, opt_out_source) values($1, now(), 'admin')", [s.conversationId]) },
    { name: "dijeda (SQL)", reason: "jeda_chat", mutate: ({ s }) => q("insert into follow_up_chat_controls(conversation_id, paused_at) values($1, now())", [s.conversationId]) },
  ];

  describe("@tahap-6 follow-up K2: tabel kasus pembatalan di TITIK KOMIT (keadaan diubah lewat SQL tepat sebelum runAt; tanpa hook)", () => {
    it.each(COMMIT_CASES)("$name ⇒ FU-1 diklaim lalu dibatalkan di titik komit dengan alasan tepat; 0 pesan follow_up, 0 POST; FU-2 juga tidak hidup", async (c) => {
      const w = await world();
      const x = await sched(w);
      await c.mutate({ w, s: x.s });

      const r = await runAt(x.due1);
      expect(r, `${c.name}: ${JSON.stringify(r)}`).toMatchObject({ claimed: 1, sent: 0, skipped: 0, canceled: 1, failed: 0, uncertain: 0 });
      await expectCancelled(x, c.reason, c.name);
      expect((await stepsOf(x.id)).map((s) => s.messageId), `${c.name}: tidak ada pesan tertaut`).toEqual([null, null]);
      await expectNoSend(x.conv, c.name);
      expect(mock.calls, `${c.name}: tidak ada panggilan ke Meta`).toHaveLength(0);

      const later = await runAt(x.due2);
      expect(later, `${c.name}, FU-2: ${JSON.stringify(later)}`).toMatchObject({ claimed: 0, sent: 0 });
      await expectNoSend(x.conv, `${c.name}, FU-2`);
    });

    type Contrast = { name: string; mutate: (x: { w: FuWorld; s: Seeded }) => Promise<unknown> };
    const CONTRAST: Contrast[] = [
      { name: "pemberitahuan platform 'system' dari Meta (bukan pesan pelanggan)", mutate: ({ w, s }) => customerSays(w, s.conversationId, { at: AT(s, 10), rawType: "system" }) },
      { name: "pemberitahuan platform 'request_welcome'", mutate: ({ w, s }) => customerSays(w, s.conversationId, { at: AT(s, 10), rawType: "request_welcome" }) },
      {
        name: "pesan history masuk (is_history)",
        mutate: ({ s }) => ownerQuery(
          `insert into messages(conversation_id, channel_id, direction, source, type, raw_type, body, provider_message_id, provider_ts, received_at, is_history)
           select id, channel_id, 'masuk', 'history', 'text', 'text', 'Pesan riwayat. (CONTOH)', $2::text, $3::timestamptz, $3::timestamptz, true from conversations where id = $1`,
          [s.conversationId, `wamid.uji.fu-hist.${randomUUID().slice(0, 10)}`, AT(s, 10)]),
      },
    ];
    it.each(CONTRAST)("KONTRAS: $name sesudah jadwal TIDAK membatalkan di titik komit ⇒ FU-1 terkirim tepat satu kali", async (c) => {
      const w = await world();
      const x = await sched(w);
      await c.mutate({ w, s: x.s });
      const r = await runAt(x.due1);
      expect(r, `${c.name}: ${JSON.stringify(r)}`).toMatchObject({ claimed: 1, sent: 1, canceled: 0, skipped: 0, failed: 0 });
      const msgs = await fuMessages(x.conv);
      expect(msgs, c.name).toHaveLength(1);
      expect(msgs[0]).toMatchObject({ body: FU_TEXT_1, status: "diterima_api" });
      expect(mock.sends()).toHaveLength(1);
      expect(await scheduleOf(x.conv)).toEqual([{ id: x.id, status: "aktif", cancelReason: null }]);
    });

    it("kontrol: tanpa perubahan keadaan, FU-1 yang SAMA terkirim (tabel kasus di atas tidak lolos karena alasan lain, mis. seed rusak)", async () => {
      const w = await world();
      const x = await sched(w);
      const r = await runAt(x.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, canceled: 0, skipped: 0 });
      expect(await fuMessages(x.conv)).toHaveLength(1);
      expect(mock.sends()).toHaveLength(1);
    });
  });
});
