/**
 * @tahap-6 P108-4 (audit PR #108; ADR-0047 §3b) — tombol balasan cepat template ("Stop", "Berhenti") tercatat sebagai opt-out pelanggan, lewat WEBHOOK ASLI (normalizer → antrean → ingest → hook).
 *
 * Sebelum perbaikan: tombol disimpan sebagai pesan `unsupported` TANPA isi; jadwal batal ('pelanggan_membalas') tetapi opt-out TIDAK tercatat, sehingga pelanggan yang menekan "Berhenti" tetap menerima
 * follow-up pada percakapan berikutnya. Kini teks tombol dibaca ke `messages.body` (type tetap `unsupported`) dan diperlakukan seperti teks pelanggan untuk deteksi opt-out (hook dan pemindaian historis).
 *
 * STATUS: Dibuat; terbukti simulasi (database nyata + MockGraph lokal; payload tombol TIRUAN) setelah dijalankan. Bentuk payload Meta untuk tombol BELUM diverifikasi pada akun nyata dan belum ada fixture
 * nyata (ASUMSI di normalize.ts; ADR-0047 §3b); hasil eksekusi dicatat di PR/laporan Tahap 6. Data SINTETIS bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper.
 *
 * CATATAN PENTING:
 *  • `audit_log` TIDAK dikosongkan oleh `resetDb()` (append-only): semua asersi audit dibatasi pada id percakapan/jadwal milik tes itu (uuid baru per tes).
 *  • Pesan webhook memakai `received_at` jam basis data SEKARANG; tes yang butuh urutan pasti memakai `at` (mengatur ulang `received_at` SESUDAH ingest) dengan waktu di MASA LALU relatif jam nyata (tidak bergantung jam dinding).
 *  • Percakapan tanpa penempatan agent AI: webhook tidak membuat job AI (tidak ada jawaban/eskalasi yang mengubah status AI); kontrol D-51 untuk tombol dengan agent ada di `tahap6-followup-tombol-d51.test.ts`.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { classifyInbound } from "@/modules/automation/inbound-kind";
import { loadLogicalWindow } from "@/modules/automation/conversation-window";
import { setFollowUpOptOut } from "@/modules/follow-up/controls";
import { CUSTOMER2, CUSTOMER3, convId, drain, inbound } from "../helpers/inbox";
import { enableFollowUp, q } from "../helpers/tahap6";
import { mkLabel, mkRule, t5World } from "../helpers/tahap5";
import {
  PHONE_ADM, addMin, auditHasNoChatText, auditOf, convOf, customerWebhookRaw, dueOf, fuMessages, fuWorld, recentLocalInstant, runAt, scheduleOf, scheduleRow, scheduleSeeded, seedRepliedConversation,
  stepsOf, useFuHarness, type FuWorld, type SeedOpts,
} from "../helpers/tahap6-followup";
import { WABA, envelope, historyChange, messagesChange, postWebhook, secAgo } from "../helpers/whatsapp";

/** Tombol balasan cepat template: `button.text` = teks yang tampil; `payload` = pengenal buatan pengembang template (TIDAK dibaca). */
const BTN = (text: string, payload = "PAYLOAD_INTERNAL_CONTOH") => ({ type: "button", button: { payload, text } });
/** Balasan tombol interaktif. */
const BTN_REPLY = (title: string, id = "tombol-uji-1") => ({ type: "interactive", interactive: { type: "button_reply", button_reply: { id, title } } });
/** Balasan daftar interaktif (`description` tidak dibaca). */
const LIST_REPLY = (title: string, id = "baris-uji-1") => ({ type: "interactive", interactive: { type: "list_reply", list_reply: { id, title, description: "Deskripsi baris. (CONTOH)" } } });

// eslint-disable-next-line react-hooks/rules-of-hooks -- bukan hook React: pembantu hook vitest (beforeAll/afterAll/beforeEach) yang dipasang di tingkat berkas supaya berlaku untuk SEMUA describe di bawah
const { mock } = useFuHarness();

describe("@tahap-6 P108-4: tombol balasan cepat template sebagai opt-out pelanggan (webhook asli; flag follow_up menyala)", () => {
  /** T = 10.00 WIB (instan terbaru ≤ jam nyata − 1 menit): FU-1 = 12.00 WIB (T+2j), FU-2 = 09.00 WIB esok hari (T+23j); keduanya di dalam jam kirim 08.00–21.30. */
  const T = () => recentLocalInstant(10, 0);
  const world = (o: { flag?: boolean } = {}) => fuWorld({ mockGraph: mock, ...o });

  /** Seed percakapan yang sudah dibalas AI + jadwal aktif. Gagal dengan pesan jelas bila jadwal tidak lahir. */
  async function sched(w: FuWorld, o: SeedOpts = {}) {
    const s = await seedRepliedConversation(w, { triggerAt: T(), ...o });
    expect(s.scheduleId, `seed tidak menghasilkan jadwal (alasan: ${s.scheduleReason ?? "-"})`).toBeTruthy();
    const id = s.scheduleId as string;
    const steps = await stepsOf(id);
    return { s, id, conv: s.conversationId, due1: dueOf(steps, 1), due2: dueOf(steps, 2) };
  }
  type Armed = Awaited<ReturnType<typeof sched>>;

  /** Jadwal TUNGGAL percakapan itu batal dengan `reason` persis; kedua langkah batal dengan alasan yang sama; tepat satu audit `follow_up.cancelled` (tingkat jadwal). */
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
  const controlsOf = (conv: string) => q("select paused_at, opted_out_at, opt_out_source, opt_out_message_id, opt_out_phrase, opt_out_by, opt_out_revoked_at from follow_up_chat_controls where conversation_id = $1", [conv]);
  const outboundCount = async (conv: string) => Number((await q("select count(*)::int n from messages where conversation_id = $1 and direction = 'keluar'", [conv]))[0].n);
  const scheduleCount = async (conv: string) => Number((await q("select count(*)::int n from follow_up_schedules where conversation_id = $1", [conv]))[0].n);
  /** Jumlah baris audit `follow_up*` yang menyangkut percakapan itu (id objek atau `metadata.conversationId`). */
  const fuAuditCount = async (conv: string) => Number((await q("select count(*)::int n from audit_log where starts_with(action, 'follow_up') and (object_id = $1 or metadata->>'conversationId' = $1)", [conv]))[0].n);
  const msgIdOf = async (wamid: string): Promise<string> => {
    const r = await q("select id from messages where provider_message_id = $1", [wamid]);
    expect(r, `pesan ${wamid} harus tersimpan oleh ingest`).toHaveLength(1);
    return r[0].id as string;
  };
  const storedOf = async (msgId: string) => (await q("select type, raw_type, body, direction, source, is_history from messages where id = $1", [msgId]))[0];

  /** Bukti opt-out pelanggan dari tombol: baris kendali (sumber, id pesan, frasa), audit tanpa isi pesan, jadwal batal 'opt_out', AI tetap aktif, tanpa konfirmasi, tanpa pengiriman follow-up. */
  async function expectOptedOut(x: Armed, msgId: string, phrase: string, label: string) {
    const ctl = await controlsOf(x.conv);
    expect(ctl, `${label}: tepat satu baris kendali`).toHaveLength(1);
    expect(ctl[0], label).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: msgId, opt_out_phrase: phrase, opt_out_by: null, paused_at: null });
    expect(ctl[0].opted_out_at, `${label}: waktu opt-out terisi`).toBeInstanceOf(Date);
    await expectCancelled(x, "opt_out", label);
    const set = await auditOf("follow_up.opt_out_set", x.conv);
    expect(set, `${label}: audit follow_up.opt_out_set tepat satu`).toHaveLength(1);
    expect(set[0], label).toMatchObject({ actor_label: "sistem:follow-up", result: "success" });
    expect(Object.keys(set[0]!.metadata).sort(), `${label}: metadata hanya kunci yang diharapkan (tanpa isi pesan)`).toEqual(["conversationId", "messageId", "phrase", "source"]);
    expect(set[0]!.metadata, label).toMatchObject({ conversationId: x.conv, source: "pelanggan", phrase, messageId: msgId });
    expect(await convOf(x.conv), `${label}: opt-out tidak mematikan AI dan tidak menandai tinjau`).toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 0, review_flag: null });
    expect(await outboundCount(x.conv), `${label}: tidak ada pesan konfirmasi ke pelanggan (D-61)`).toBe(1);
    expect(mock.sends(), `${label}: tidak ada pengiriman ke Meta`).toHaveLength(0);
    expect(await runAt(x.due1), `${label}: FU-1 tidak hidup`).toMatchObject({ claimed: 0, sent: 0, canceled: 0 });
    expect(await runAt(x.due2), `${label}: FU-2 tidak hidup`).toMatchObject({ claimed: 0, sent: 0 });
    await expectNoSend(x.conv, label);
  }

  /* ═══════════════════════════ 1. Opt-out lewat tombol ═══════════════════════════ */

  it("pelanggan menekan tombol 'Stop' pada template (button, payload 'Stop') ⇒ pesan tersimpan type 'unsupported', raw_type 'button', body 'Stop'; opt-out `pelanggan` tercatat (id pesan, frasa 'stop'); jadwal batal 'opt_out' (BUKAN 'pelanggan_membalas'); audit tanpa isi pesan; runAt(due) = 0 pesan dan 0 POST; AI tetap aktif", async () => {
    const w = await world();
    const x = await sched(w);
    expect(await outboundCount(x.conv), "sebelum webhook: hanya balasan AI seed").toBe(1);

    const wamid = await customerWebhookRaw(w, { from: x.s.customerId, message: BTN("Stop", "Stop") });
    const msgId = await msgIdOf(wamid);
    expect(await storedOf(msgId), "pesan tersimpan lewat ingest: type tidak berubah, teks tombol di body").toEqual({ type: "unsupported", raw_type: "button", body: "Stop", direction: "masuk", source: "pelanggan", is_history: false });

    await expectOptedOut(x, msgId, "stop", "tombol Stop");
    expect(await auditHasNoChatText([x.s.customerId])).toBe(true);
  });

  const SHAPES: [string, string, string, Record<string, unknown>][] = [
    // [label, teks tombol, frasa daftar yang tercatat, pesan mentah]; teks "Stop ya kak" = frasa + dua kata pengisi (bukan sama dengan frasa ⇒ asersi audit-tanpa-isi bermakna)
    ["button (tombol balasan cepat template) berteks 'Stop ya kak'", "Stop ya kak", "stop", BTN("Stop ya kak", "KODE_PAYLOAD_INTERNAL_77")],
    ["interactive button_reply berjudul 'Berhenti'", "Berhenti", "berhenti", BTN_REPLY("Berhenti", "KODE_TOMBOL_INTERNAL_88")],
    ["interactive list_reply berjudul 'Stop' (id dan description bukan teks yang dibaca)", "Stop", "stop", LIST_REPLY("Stop", "KODE_BARIS_INTERNAL_99")],
  ];
  it.each(SHAPES)("%s ⇒ opt-out tercatat dari TEKS tombol (payload/id/description tidak dibaca); jadwal batal 'opt_out'; tanpa konfirmasi; AI aktif; audit tanpa isi tombol", async (label, title, phrase, message) => {
    const w = await world();
    const x = await sched(w);
    const wamid = await customerWebhookRaw(w, { from: x.s.customerId, message });
    const msgId = await msgIdOf(wamid);
    expect(await storedOf(msgId)).toEqual({ type: "unsupported", raw_type: message.type, body: title, direction: "masuk", source: "pelanggan", is_history: false });
    await expectOptedOut(x, msgId, phrase, label);
    // Pengenal buatan (sentinel unik) tidak boleh ada di audit MANA PUN; teks tombol dan nomor pelanggan tidak boleh ada di audit follow_up* (teks tombol yang sama dengan frasa hanya berbeda huruf besar/kecil, jadi diperiksa
    // hanya bila bukan frasa itu sendiri: pencocokan `strpos` peka huruf besar/kecil dan frasa daftar tercatat huruf kecil).
    expect(await auditHasNoChatText(["KODE_PAYLOAD_INTERNAL_77", "KODE_TOMBOL_INTERNAL_88", "KODE_BARIS_INTERNAL_99", "Deskripsi baris"], { allActions: true }), "pengenal/description tombol tidak ada di audit mana pun").toBe(true);
    expect(await auditHasNoChatText([...(title.toLowerCase() === phrase ? [] : [title]), x.s.customerId]), "teks tombol dan nomor pelanggan tidak ada di audit follow-up").toBe(true);
  });

  /* ═══════════════════════════ 2. Tombol yang BUKAN opt-out ═══════════════════════════ */

  const NEGATIF: [string, Record<string, unknown>][] = [
    ["button 'Daftar sekarang' ber-payload 'stop' (payload tidak dibaca)", BTN("Daftar sekarang", "stop")],
    ["button 'Lihat jadwal'", BTN("Lihat jadwal", "LIHAT_JADWAL")],
    ["interactive button_reply 'Ya'", BTN_REPLY("Ya", "stop")],
    ["interactive list_reply 'Pilih program lain' (description berbunyi stop tidak dibaca)", { type: "interactive", interactive: { type: "list_reply", list_reply: { id: "baris-2", title: "Pilih program lain", description: "stop" } } }],
    ["button tanpa teks (hanya payload 'stop')", { type: "button", button: { payload: "stop" } }],
  ];
  it.each(NEGATIF)("%s ⇒ BUKAN opt-out: hanya 'pelanggan_membalas'; tidak ada baris kendali, tidak ada audit opt-out; AI aktif; 0 follow-up", async (label, message) => {
    const w = await world();
    const x = await sched(w);
    const wamid = await customerWebhookRaw(w, { from: x.s.customerId, message });
    const msgId = await msgIdOf(wamid);
    expect(await storedOf(msgId), "pesan tombol tersimpan sebagai pesan pelanggan biasa").toMatchObject({ type: "unsupported", direction: "masuk", source: "pelanggan", is_history: false });

    await expectCancelled(x, "pelanggan_membalas", label);
    expect(await controlsOf(x.conv), `${label}: tidak ada baris kendali`).toEqual([]);
    expect(await auditOf("follow_up.opt_out_set", x.conv), `${label}: tidak ada audit opt-out`).toEqual([]);
    expect(await convOf(x.conv)).toMatchObject({ ai_status: "aktif", ai_version: 0, review_flag: null });
    expect(await outboundCount(x.conv)).toBe(1);
    expect(await runAt(x.due2)).toMatchObject({ claimed: 0, sent: 0 });
    await expectNoSend(x.conv, label);
  });

  /* ═══════════════════════════ 3. Flag mati / pemindaian historis ═══════════════════════════ */

  it("flag follow_up MATI + tombol 'Stop': ingest Tahap 1–5 identik (pesan tersimpan; body terisi; TIDAK ada baris kendali/audit/jadwal); lalu flag dinyalakan ⇒ pemindaian historis menemukan tombol itu ⇒ { scheduleId: null, reason: 'opt_out' } (paritas dengan teks)", async () => {
    const w = await world({ flag: false });
    const t = T();
    const s = await seedRepliedConversation(w, { triggerAt: t });
    expect(s.scheduleReason, "flag mati ⇒ penjadwalan menolak").toBe("flag_mati");

    const wamid = await customerWebhookRaw(w, { from: s.customerId, message: BTN("Stop"), at: addMin(t, -30) });
    const msgId = await msgIdOf(wamid);
    expect(await storedOf(msgId)).toEqual({ type: "unsupported", raw_type: "button", body: "Stop", direction: "masuk", source: "pelanggan", is_history: false });
    expect(await controlsOf(s.conversationId), "flag mati ⇒ tidak ada penulisan kendali").toEqual([]);
    expect(await fuAuditCount(s.conversationId), "flag mati ⇒ tidak ada audit follow_up").toBe(0);
    expect(await scheduleCount(s.conversationId)).toBe(0);
    expect(await convOf(s.conversationId)).toMatchObject({ ai_status: "aktif", ai_version: 0, review_flag: null });
    expect(await outboundCount(s.conversationId), "tanpa pesan konfirmasi").toBe(1);
    expect(mock.sends(), "tidak ada pengiriman ke Meta").toHaveLength(0);

    await enableFollowUp(true);
    expect(await scheduleSeeded(s), "pemindaian historis: tombol 'Stop' = permintaan berhenti").toEqual({ scheduleId: null, reason: "opt_out" });
    const ctl = await controlsOf(s.conversationId);
    expect(ctl).toHaveLength(1);
    expect(ctl[0]).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: msgId, opt_out_phrase: "stop", opt_out_by: null, paused_at: null });
    const set = await auditOf("follow_up.opt_out_set", s.conversationId);
    expect(set).toEqual([expect.objectContaining({ actor_label: "sistem:follow-up", result: "success", metadata: expect.objectContaining({ source: "pelanggan", phrase: "stop", messageId: msgId }) })]);
    expect(await scheduleCount(s.conversationId), "tanpa jadwal").toBe(0);
    expect(await scheduleSeeded(s), "panggilan kedua tetap opt_out").toEqual({ scheduleId: null, reason: "opt_out" });
    expect(await auditOf("follow_up.opt_out_set", s.conversationId), "audit tetap satu").toHaveLength(1);
    expect(await convOf(s.conversationId), "opt-out tidak mematikan AI").toMatchObject({ ai_status: "aktif", ai_off_reason: null });
    expect(await outboundCount(s.conversationId)).toBe(1);
    expect(await auditHasNoChatText([s.customerId])).toBe(true);
  });

  it("flag MATI + tombol 'Daftar sekarang' lalu flag menyala ⇒ pemindaian historis TIDAK mencatat opt-out: jadwal lahir seperti biasa", async () => {
    const w = await world({ flag: false });
    const t = T();
    const s = await seedRepliedConversation(w, { triggerAt: t });
    expect(s.scheduleReason).toBe("flag_mati");
    await customerWebhookRaw(w, { from: s.customerId, message: BTN("Daftar sekarang", "stop"), at: addMin(t, -30) }); // diterima SEBELUM pemicu ⇒ bukan 'sudah_berubah'
    await enableFollowUp(true);
    const r = await scheduleSeeded(s);
    expect(r.reason, "bukan opt_out").toBeUndefined();
    expect(r.scheduleId, "jadwal lahir").toBeTruthy();
    expect(await controlsOf(s.conversationId), "tidak ada baris kendali").toEqual([]);
    expect(await auditOf("follow_up.opt_out_set", s.conversationId)).toEqual([]);
    expect(await scheduleOf(s.conversationId)).toEqual([{ id: r.scheduleId, status: "aktif", cancelReason: null }]);
  });

  it("pemindaian historis tidak peka huruf besar pada raw_type (paritas dengan hook): pesan tombol 'Stop' tersimpan dengan raw_type 'BUTTON' tetap ditemukan (R-P108-4-2; normalizer menyimpan raw_type apa adanya dari Meta)", async () => {
    const w = await world({ flag: false });
    const t = T();
    const s = await seedRepliedConversation(w, { triggerAt: t });
    expect(s.scheduleReason).toBe("flag_mati");
    const wamid = await customerWebhookRaw(w, { from: s.customerId, message: BTN("Stop"), at: addMin(t, -30) });
    const msgId = await msgIdOf(wamid);
    await q("update messages set raw_type = 'BUTTON' where id = $1", [msgId]); // bentuk huruf besar: hanya `lower(raw_type)` di schedule.ts yang menemukannya
    expect(await storedOf(msgId)).toMatchObject({ type: "unsupported", raw_type: "BUTTON", body: "Stop" });
    await enableFollowUp(true);
    expect(await scheduleSeeded(s), "pemindaian historis menemukan tombol walau raw_type berhuruf besar").toEqual({ scheduleId: null, reason: "opt_out" });
    expect((await controlsOf(s.conversationId))[0]).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: msgId, opt_out_phrase: "stop" });
  });

  /* ═══════════════════════════ 4. Pencabutan ═══════════════════════════ */

  it("pencabutan: tombol 'Stop' → admin mencabut → jadwal baru lahir (tombol lama yang sudah dicabut TIDAK dipindai ulang) → tombol 'Stop' LAGI ⇒ opt-out dicatat ulang dengan id pesan BARU; opt_out_revoked_at tidak berubah", async () => {
    const w = await world();
    const t = T();
    const a = await sched(w, { triggerAt: addMin(t, -60) });
    const first = await customerWebhookRaw(w, { from: a.s.customerId, message: BTN("Stop"), at: addMin(t, -30) }); // received_at di masa lalu: sebelum pencabutan menurut jam nyata
    const firstMsg = await msgIdOf(first);
    expect((await controlsOf(a.conv))[0], "hook mencatat opt-out dari tombol pertama").toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: firstMsg, opt_out_phrase: "stop", opt_out_revoked_at: null });
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "opt_out" }]);

    expect(await setFollowUpOptOut(w.controller.ctx, a.conv, false), "admin berizin mencabut").toEqual({ optedOut: false, changed: true, canceled: 0 });
    const cleared = (await controlsOf(a.conv))[0];
    expect(cleared, "kolom opt-out kosong sesudah dicabut").toMatchObject({ opted_out_at: null, opt_out_source: null, opt_out_message_id: null, opt_out_phrase: null });
    const revokedAt = cleared.opt_out_revoked_at as Date;
    expect(revokedAt, "pencabutan mengisi opt_out_revoked_at").toBeInstanceOf(Date);

    // Giliran baru sesudah pencabutan: pemindaian historis hanya melihat pesan SESUDAH `opt_out_revoked_at`; tombol lama (received_at sebelum pencabutan) tidak menghidupkan opt-out lagi.
    const turn = await seedRepliedConversation(w, { conversationId: a.conv, triggerAt: t });
    expect({ scheduleId: turn.scheduleId === null ? null : "ada", reason: turn.scheduleReason }, "jadwal baru sesudah pencabutan").toEqual({ scheduleId: "ada", reason: undefined });
    expect((await controlsOf(a.conv))[0].opted_out_at, "opt-out tidak dicatat ulang dari tombol lama").toBeNull();
    expect(await auditOf("follow_up.opt_out_set", a.conv), "audit opt-out hanya yang sebelum pencabutan").toHaveLength(1);

    const again = await customerWebhookRaw(w, { from: a.s.customerId, message: BTN("Stop") }); // received_at = jam basis data SEKARANG: sesudah pencabutan; hook tidak bergantung pada jam
    const againMsg = await msgIdOf(again);
    expect(againMsg).not.toBe(firstMsg);
    const ctl = (await controlsOf(a.conv))[0];
    expect(ctl, "opt-out dicatat lagi dengan pesan baru").toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: againMsg, opt_out_phrase: "stop" });
    expect((ctl.opt_out_revoked_at as Date).getTime(), "opt_out_revoked_at tidak berubah").toBe(revokedAt.getTime());
    expect(await scheduleOf(a.conv)).toEqual([{ id: turn.scheduleId, status: "batal", cancelReason: "opt_out" }, { id: a.id, status: "batal", cancelReason: "opt_out" }]);
    expect(await auditOf("follow_up.opt_out_set", a.conv), "dua audit: sebelum dan sesudah pencabutan").toHaveLength(2);
    expect(mock.sends(), "tidak ada pengiriman ke Meta").toHaveLength(0);
  }, 60_000);

  /* ═══════════════════════════ 5. History → langsung (G2-A03) ═══════════════════════════ */

  it("tombol 'Stop' sebagai HISTORY tidak opt-out dan tidak membatalkan (kontrak inti #3); pesan LANGSUNG bernomor sama (klasifikasi ulang history→langsung) membawa raw_type ke hook ⇒ opt-out tercatat dengan id pesan yang sama", async () => {
    const w = await world();
    const x = await sched(w);
    const hid = `wamid.uji.fu-tombol-reklas.${randomUUID().slice(0, 8)}`;
    const hist = envelope([historyChange([{ id: x.s.customerId, messages: [{ from: x.s.customerId, id: hid, timestamp: secAgo(30), type: "button", button: { payload: "Stop", text: "Stop" }, history_context: { status: "READ" } }] }], { phase: 0, chunk_order: 1, progress: 10 }, PHONE_ADM)], WABA);
    expect((await postWebhook(hist)).status).toBe(200);
    await drain();
    expect(await q("select source, is_history, type, raw_type, body from messages where provider_message_id = $1", [hid]), "history tercatat sebagai history").toEqual([{ source: "history", is_history: true, type: "unsupported", raw_type: "button", body: "Stop" }]);
    expect(await controlsOf(x.conv), "history tidak mencatat opt-out").toEqual([]);
    expect((await scheduleRow(x.id)).status, "history saja TIDAK membatalkan").toBe("aktif");
    expect(await auditOf("follow_up.opt_out_set", x.conv)).toEqual([]);
    expect(await auditOf("follow_up.cancelled", x.id)).toHaveLength(0);

    await customerWebhookRaw(w, { from: x.s.customerId, message: { id: hid, timestamp: secAgo(30), ...BTN("Stop", "Stop") } });
    expect(await q("select id, source, is_history, type, raw_type, body from messages where provider_message_id = $1", [hid]), "diklasifikasi ulang menjadi pesan langsung")
      .toEqual([{ id: expect.any(String), source: "pelanggan", is_history: false, type: "unsupported", raw_type: "button", body: "Stop" }]);
    const msgId = await msgIdOf(hid);
    await expectOptedOut(x, msgId, "stop", "history→langsung");
  });

  /* ═══════════════════════════ 6. Regresi D-51 dan penggunaan `body` ═══════════════════════════ */

  it("D-51 tidak berubah: pesan tombol yang kini punya body tetap 'lampiran' bagi klasifikasi AI dan TIDAK masuk konteks model (jendela teks-saja); jendela penuh tetap memuatnya sebagai pesan masuk", async () => {
    const w = await world();
    const x = await sched(w);
    const wamid = await customerWebhookRaw(w, { from: x.s.customerId, message: BTN("Stop") });
    const msgId = await msgIdOf(wamid);
    const row = await storedOf(msgId);
    expect(classifyInbound({ type: row.type as string, rawType: row.raw_type as string, body: row.body as string | null }), "klasifikasi dari baris yang BENAR-BENAR tersimpan").toBe("lampiran");

    const textOnly = await loadLogicalWindow(getDb(), x.conv, { limit: 24, textOnly: true });
    expect(textOnly.map((r) => r.id), "konteks model (teks-saja) tidak memuat teks tombol").not.toContain(msgId);
    const full = await loadLogicalWindow(getDb(), x.conv, { limit: 24, excludeHistory: true });
    expect(full.map((r) => r.id), "jendela penuh memuat pesan tombol").toContain(msgId);
    expect(full.find((r) => r.id === msgId)).toMatchObject({ type: "unsupported", rawType: "button", direction: "masuk", source: "pelanggan" });
  });
});

/* ═══════════════════════════ 7. Aturan label otomatis tidak menilai teks tombol ═══════════════════════════ */

describe("@tahap-6 P108-4: aturan label otomatis TIDAK menilai teks tombol (perilaku Tahap 5 tidak berubah walau body tombol kini terisi)", () => {
  /** Pesan pelanggan jenis apa pun (payload mentah Meta) lewat webhook asli + drain. Mengembalikan id pesan penyedia. */
  async function rawFrom(from: string, message: Record<string, unknown>): Promise<string> {
    const id = `wamid.uji.tombol-lbl.${randomUUID().slice(0, 10)}`;
    const r = await postWebhook(envelope([messagesChange({ phoneId: PHONE_ADM, messages: [{ from, id, timestamp: secAgo(5), ...message }], contacts: [{ wa_id: from, profile: { name: "Peserta Uji" } }] })], WABA));
    expect(r.status, `webhook ditolak: ${r.text}`).toBe(200);
    await drain();
    return id;
  }
  const activeLabelNames = async (conv: string) => (await q("select l.name from conversation_labels cl join labels l on l.id = cl.label_id where cl.conversation_id = $1 and cl.state = 'aktif' order by l.name", [conv])).map((r) => r.name as string);
  const runsOf = (conv: string) => q("select r.status, r.reason, r.outcome from label_auto_runs r join messages m on m.id = r.message_id where m.conversation_id = $1", [conv]);

  it("aturan frasa 'daftar sekarang': TEKS 'Daftar sekarang' memasang label; tombol 'Daftar sekarang' (button dan interactive) TIDAK — dinilai 'pesan_tanpa_teks' seperti sebelum teks tombol disimpan", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const lbl = await mkLabel(m, "Minat Daftar Uji");
    await mkRule(m, { name: "Aturan daftar sekarang", labelId: lbl, phrases: ["daftar sekarang"], channelId: w.chA.id });
    await new Promise((r) => setTimeout(r, 20)); // aturan aktif SEBELUM pesan diterima (tanpa backfill)

    await inbound({ text: "Daftar sekarang" }); // kontrol positif: teks biasa memasang label
    await rawFrom(CUSTOMER2, BTN("Daftar sekarang"));
    await rawFrom(CUSTOMER3, BTN_REPLY("Daftar sekarang"));
    const c1 = await convId(w.chA.id), c2 = await convId(w.chA.id, CUSTOMER2), c3 = await convId(w.chA.id, CUSTOMER3);

    expect(await activeLabelNames(c1), "kontrol positif: teks memasang label").toEqual(["Minat Daftar Uji"]);
    expect(await activeLabelNames(c2), "tombol button TIDAK memasang label").toEqual([]);
    expect(await activeLabelNames(c3), "tombol interactive TIDAK memasang label").toEqual([]);
    for (const c of [c2, c3]) {
      const runs = await runsOf(c);
      expect(runs, "satu hasil pemrosesan per pesan tombol").toHaveLength(1);
      expect(runs[0]).toMatchObject({ status: "tidak_cocok", reason: "tidak_ada_aturan_cocok" });
      expect(runs[0].outcome, "dinilai sebagai pesan tanpa teks").toEqual([expect.objectContaining({ result: "tidak_cocok", reason: "pesan_tanpa_teks" })]);
    }
    // body tombol tetap tersimpan (untuk opt-out), hanya penilaian label yang tidak memakainya
    expect((await q("select body from messages where conversation_id = $1 and direction = 'masuk'", [c2]))[0].body).toBe("Daftar sekarang");
  });
});
