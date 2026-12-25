/**
 * Tahap 5 — Label otomatis berbasis kata/frasa (prompt §6–§10, §25 "Label otomatis"; CCP 5.1 tidak memicu pesan/AI/follow-up, CCP 5.2 tanpa backfill & history/echo/pesan keluar tidak dievaluasi).
 * SIMULASI (database nyata + webhook sah; tanpa Meta). Data SINTETIS.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { handleCustomerMessageForLabels, processRun, runPendingLabelRuns } from "@/modules/labels";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { ownerQuery, resetDb } from "../helpers/db";
import { CUSTOMER2, PHONE_ADM, PHONE_HOT, convId, drain, enableFlag, inbound } from "../helpers/inbox";
import { BUSINESS_DISPLAY, CUSTOMER, echoChange, envelope, historyChange, postWebhook, secAgo } from "../helpers/whatsapp";
import { aiOff, count, mkLabel, mkRule, placeAgent, q, sideEffectSnapshot, t5World } from "../helpers/tahap5";

afterAll(closeDb);
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); });

const runs = () => q("select id, message_id, status, reason, outcome, attempts from label_auto_runs order by created_at, id");
const labelsOf = async (conv: string) => (await q("select l.name, cl.state, cl.origin, cl.rule_id, cl.rule_version from conversation_labels cl join labels l on l.id = cl.label_id where cl.conversation_id = $1 order by l.name", [conv]));
const activeLabelNames = async (conv: string) => (await labelsOf(conv)).filter((r) => r.state === "aktif").map((r) => r.name as string);
const waitTick = () => new Promise((r) => setTimeout(r, 20));

describe("@tahap-5 label otomatis: kata kunci cocok / tidak cocok, tanpa label ganda", () => {
  it("kata kunci cocok ⇒ label dipasang pada chat yang benar (asal otomatis, ID+versi aturan tercatat); tidak cocok ⇒ tidak ada label; normalisasi huruf besar/kecil dan spasi", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const lbl = await mkLabel(m, "Demi Chef Offline");
    const rule = await mkRule(m, { name: "Minat Demi Chef", labelId: lbl, phrases: ["demi chef"], channelId: w.chA.id });
    await waitTick();
    await inbound({ text: "Halo, saya   MAU daftar  Demi\nChef kelas offline" });
    await inbound({ from: CUSTOMER2, text: "tanya jadwal digital marketing" });
    const c1 = await convId(w.chA.id), c2 = await convId(w.chA.id, CUSTOMER2);
    expect(await labelsOf(c1)).toEqual([expect.objectContaining({ name: "Demi Chef Offline", state: "aktif", origin: "otomatis", rule_id: rule.id, rule_version: rule.version })]);
    expect(await labelsOf(c2)).toEqual([]);
    const r = await runs();
    expect(r.map((x) => [x.status, x.reason]).sort()).toEqual([["diterapkan", "diterapkan"], ["tidak_cocok", "tidak_ada_aturan_cocok"]]);
    // riwayat + audit mencatat asal otomatis beserta ID & versi aturan (tanpa isi pesan)
    const ev = await q("select origin, actor_label, rule_id, rule_version from conversation_label_events where conversation_id = $1", [c1]);
    expect(ev).toEqual([{ origin: "otomatis", actor_label: "sistem:label-otomatis", rule_id: rule.id, rule_version: rule.version }]);
    const au = await q("select actor_label, metadata from audit_log where action = 'conversation.label_added' and object_id = $1", [c1]);
    expect(au[0].actor_label).toBe("sistem:label-otomatis");
    expect(au[0].metadata).toMatchObject({ origin: "otomatis", ruleId: rule.id, ruleVersion: rule.version, label: "Demi Chef Offline" });
    expect(JSON.stringify(au)).not.toContain("kelas offline");
    // chip tampil di inbox untuk yang berizin
    const a = await w.login(w.adminA);
    expect((await a.get(`/api/v1/conversations/${c1}/label-history`)).body.items[0]).toMatchObject({ origin: "otomatis", ruleId: rule.id, ruleVersion: rule.version, ruleName: "Minat Demi Chef", actor: "sistem:label-otomatis" });
  });

  it("mode 'semua frasa' vs 'salah satu'; pencocokan literal TIDAK memahami penyangkalan (disebut jelas di API)", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const l1 = await mkLabel(m, "Ingin segera daftar"), l2 = await mkLabel(m, "TOT Instruktur");
    await mkRule(m, { name: "Semua frasa", labelId: l1, phrases: ["daftar", "segera"], matchMode: "all", channelId: w.chA.id });
    await mkRule(m, { name: "Salah satu", labelId: l2, phrases: ["tot", "instruktur"], matchMode: "any", channelId: w.chA.id });
    await waitTick();
    await inbound({ text: "mau daftar" });                                   // hanya 1 dari 2 frasa 'semua'
    await inbound({ from: CUSTOMER2, text: "TIDAK jadi daftar segera, nanti dulu" }); // literal: tetap cocok walau menyangkal
    const c1 = await convId(w.chA.id), c2 = await convId(w.chA.id, CUSTOMER2);
    expect(await activeLabelNames(c1)).toEqual([]);
    expect(await activeLabelNames(c2)).toEqual(["Ingin segera daftar"]);
    const rules = (await m.get("/api/v1/label-rules")).body;
    expect(rules.notice).toMatch(/literal/i);
    expect(rules.notice).toMatch(/penyangkalan/i);
  });

  it("beberapa aturan cocok ⇒ satu label hanya tampil SEKALI pada satu chat (satu baris, satu riwayat); aturan lain ke label berbeda tetap terpasang", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const same = await mkLabel(m, "Tertarik"), other = await mkLabel(m, "Makassar");
    await mkRule(m, { name: "Aturan 1", labelId: same, phrases: ["daftar"], channelId: w.chA.id });
    await mkRule(m, { name: "Aturan 2", labelId: same, phrases: ["kelas"], channelId: w.chA.id });
    await mkRule(m, { name: "Aturan 3 (semua channel)", labelId: same, phrases: ["mau"], channelId: null });
    await mkRule(m, { name: "Kota", labelId: other, phrases: ["makassar"], channelId: w.chA.id });
    await waitTick();
    await inbound({ text: "mau daftar kelas di Makassar" });
    const conv = await convId(w.chA.id);
    expect(await activeLabelNames(conv)).toEqual(["Makassar", "Tertarik"]);
    expect(await count("conversation_labels", "conversation_id = $1", [conv])).toBe(2);
    expect(await count("conversation_label_events", "conversation_id = $1 and label_id = $2", [conv, same])).toBe(1);
    const [run] = await runs();
    expect(run.status).toBe("diterapkan");
    const results = (run.outcome as { ruleName: string; result: string }[]).map((o) => `${o.ruleName}:${o.result}`).sort();
    expect(results).toEqual(["Aturan 1:diterapkan", "Aturan 2:sudah_ada", "Aturan 3 (semua channel):sudah_ada", "Kota:diterapkan"]);
  });

  it("webhook/event DUPLIKAT tidak menimbulkan perubahan ganda (satu hasil per pesan; handler dipanggil berulang pun idempoten)", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    await mkRule(m, { name: "Daftar", labelId: await mkLabel(m, "Tertarik"), phrases: ["daftar"], channelId: w.chA.id });
    await waitTick();
    const id = await inbound({ text: "mau daftar" });
    // G5-04 (audit Gate 5; mutan M05a): hasil pertama = SATU baris dengan status/alasan/percobaan yang pasti; event ganda TIDAK boleh menyentuhnya sama sekali (bukan hanya tidak menambah baris).
    const runRow = async () => (await q("select id, message_id, status, reason, outcome, attempts, created_at, processed_at, updated_at from label_auto_runs"));
    const first = await runRow();
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ status: "diterapkan", reason: "diterapkan", attempts: 1 });
    expect((first[0].outcome as { result: string }[]).map((o) => o.result)).toEqual(["diterapkan"]);
    expect(first[0].processed_at).not.toBeNull();
    await inbound({ id, text: "mau daftar" }); // webhook yang sama dikirim ulang
    const conv = await convId(w.chA.id);
    expect(await count("label_auto_runs")).toBe(1);
    expect(await runRow()).toEqual(first); // tidak ada perubahan: reason, attempts, outcome, processed_at, updated_at
    expect(await count("conversation_label_events", "conversation_id = $1", [conv])).toBe(1);
    // event outbox yang sama dikirim ulang ke subscriber (at-least-once)
    const [msg] = await q("select m.id, c.contact_id from messages m join conversations c on c.id = m.conversation_id where m.provider_message_id = $1", [id]);
    const ev = { channelId: w.chA.id, conversationId: conv, messageId: msg.id, contactId: msg.contact_id, providerTs: new Date().toISOString(), receivedAt: new Date().toISOString() };
    await handleCustomerMessageForLabels(ev); await handleCustomerMessageForLabels(ev);
    expect(await count("label_auto_runs")).toBe(1);
    expect(await runRow()).toEqual(first); // event outbox ganda (at-least-once): baris hasil tetap utuh — reason tidak tertimpa "sudah_ada", attempts tetap 1, outcome dan cap waktu tetap
    expect(await count("conversation_label_events", "conversation_id = $1", [conv])).toBe(1);
    expect(await count("audit_log", "action = 'conversation.label_added' and object_id = $1", [conv])).toBe(1);
  });
});

describe("@tahap-5 CCP 5.2 — hanya pesan pelanggan BARU setelah aturan aktif; tanpa backfill", () => {
  it("history, echo dari HP, dan pesan keluar TE One TIDAK dievaluasi (tidak ada hasil pemrosesan, tidak ada label)", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    // Echo dari HP mematikan AI pada chat itu (D-05) → aturan dibuat 'berjalan saat AI Off' (D-17) supaya evaluasi pesan BARU di akhir tes dapat dibuktikan.
    await mkRule(m, { name: "Daftar", labelId: await mkLabel(m, "Tertarik"), phrases: ["daftar"], channelId: w.chA.id, runWhenAiOff: true });
    await waitTick();
    // history: pesan pelanggan lama berisi kata kunci
    await postWebhook(envelope([historyChange([{ id: CUSTOMER, messages: [{ from: CUSTOMER, id: "wamid.uji.h1", timestamp: secAgo(86400 * 2), type: "text", text: { body: "mau daftar dulu" }, history_context: { status: "READ" } }] }], { phase: 0, chunk_order: 1, progress: 10 }, PHONE_ADM)]));
    await drain();
    // echo: admin membalas dari HP dengan kata kunci
    await postWebhook(envelope([echoChange([{ from: BUSINESS_DISPLAY, to: CUSTOMER, id: "wamid.uji.e1", timestamp: secAgo(3), type: "text", text: { body: "silakan daftar di sini" } }], PHONE_ADM)]));
    await drain();
    const conv = await convId(w.chA.id);
    expect(await count("messages", "conversation_id = $1", [conv])).toBe(2); // keduanya tersimpan sebagai data…
    expect(await count("label_auto_runs")).toBe(0);                          // …tetapi tidak dievaluasi
    expect(await labelsOf(conv)).toEqual([]);
    // pesan keluar dari TE One (balasan manual) juga tidak
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status) values($1,$2,'keluar','te_one','text','silakan daftar','terkirim')", [conv, w.chA.id]);
    expect(await count("label_auto_runs")).toBe(0);
    // pertahanan berlapis: walau event PALSU untuk pesan history/keluar sampai ke handler, tidak ada yang dicatat
    for (const mm of await q("select id from messages where conversation_id = $1", [conv])) {
      await handleCustomerMessageForLabels({ channelId: w.chA.id, conversationId: conv, messageId: mm.id, contactId: "x", providerTs: new Date().toISOString(), receivedAt: new Date().toISOString() });
    }
    expect(await count("label_auto_runs")).toBe(0);
    expect(await labelsOf(conv)).toEqual([]);
    // sesudah itu pesan pelanggan BARU yang cocok tetap dievaluasi
    await inbound({ text: "oke saya daftar sekarang" });
    expect(await activeLabelNames(conv)).toEqual(["Tertarik"]);
    expect(await count("label_auto_runs")).toBe(1);
  });

  it("pertahanan LAPIS KEDUA (G5-07, mutan M04b): hasil pemrosesan yang dibuat LANGSUNG untuk pesan history/echo/keluar (melewati handler) tetap TIDAK dievaluasi oleh processRun", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    await mkRule(m, { name: "Daftar L2", labelId: await mkLabel(m, "Tertarik L2"), phrases: ["daftar"], channelId: w.chA.id, runWhenAiOff: true });
    await waitTick();
    await postWebhook(envelope([historyChange([{ id: CUSTOMER, messages: [{ from: CUSTOMER, id: "wamid.uji.h2", timestamp: secAgo(86400 * 2), type: "text", text: { body: "mau daftar dulu" }, history_context: { status: "READ" } }] }], { phase: 0, chunk_order: 1, progress: 10 }, PHONE_ADM)]));
    await drain();
    await postWebhook(envelope([echoChange([{ from: BUSINESS_DISPLAY, to: CUSTOMER, id: "wamid.uji.e2", timestamp: secAgo(3), type: "text", text: { body: "silakan daftar di sini" } }], PHONE_ADM)]));
    await drain();
    const conv = await convId(w.chA.id);
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status) values($1,$2,'keluar','te_one','text','silakan daftar','terkirim')", [conv, w.chA.id]);
    const ids = (await q("select id from messages where conversation_id = $1", [conv])).map((r) => r.id as string);
    expect(ids).toHaveLength(3); // history + echo + keluar
    expect(await count("label_auto_runs")).toBe(0); // lapis pertama (handler) tidak mencatat apa pun
    for (const id of ids) {
      // baris hasil dimasukkan LANGSUNG (melewati handler) — hanya lapis kedua (evaluateAndApply) yang tersisa sebagai penjaga
      const run = (await q("insert into label_auto_runs(message_id, conversation_id, channel_id) values($1,$2,$3) returning id", [id, conv, w.chA.id]))[0]!;
      expect(await processRun(run.id as string)).toMatchObject({ status: "tidak_cocok", reason: "bukan_pesan_pelanggan_baru" });
    }
    expect(await labelsOf(conv)).toEqual([]);
  });

  it("tanpa backfill: pesan lama (sebelum aturan diaktifkan) tidak dievaluasi — juga tidak lewat pemrosesan ulang atau pemulihan; fitur dinyalakan belakangan pun tidak mem-backfill", async () => {
    const w = await t5World({ flag: false });
    await inbound({ text: "mau daftar" });                 // diterima saat fitur MATI → tidak ada hasil pemrosesan
    const conv = await convId(w.chA.id);
    expect(await count("label_auto_runs")).toBe(0);
    await enableFlag("labels_pipelines");
    const m = await w.login(w.mgr);
    await mkRule(m, { name: "Daftar", labelId: await mkLabel(m, "Tertarik"), phrases: ["daftar"], channelId: w.chA.id });
    await waitTick();
    expect((await runPendingLabelRuns()).ran).toBe(0);      // pemulihan tidak mengambil apa pun
    expect(await labelsOf(conv)).toEqual([]);
    // pesan yang diterima SEBELUM aktivasi aturan, dipaksa diproses (mis. event lama/job lama): dilewati karena `sebelum_aktivasi`
    await enableFlag("labels_pipelines", false);
    await inbound({ from: CUSTOMER2, text: "mau daftar juga" });
    await enableFlag("labels_pipelines");
    const c2 = await convId(w.chA.id, CUSTOMER2);
    const [msg] = await q("select id from messages where conversation_id = $1", [c2]);
    await waitTick();
    await expect(ownerQuery("update label_rules set activated_at = clock_timestamp()")).rejects.toMatchObject({ code: "TE018" }); // penjaga DB: UPDATE tanpa kenaikan versi ditolak
    await ownerQuery("update label_rules set activated_at = clock_timestamp() + interval '1 second', version = version + 1"); // aturan baru diaktifkan SETELAH pesan itu diterima
    await ownerQuery("insert into label_auto_runs(message_id, conversation_id, channel_id) values($1,$2,$3)", [msg.id, c2, w.chA.id]);
    const [run] = await q("select id from label_auto_runs");
    expect(await processRun(run.id)).toMatchObject({ status: "tidak_cocok" });
    expect(await labelsOf(c2)).toEqual([]);
    expect((await q("select outcome from label_auto_runs"))[0].outcome).toEqual([expect.objectContaining({ result: "dilewati", reason: "sebelum_aktivasi" })]);
  });

  it("aturan NONAKTIF tidak menerapkan label, termasuk dari job lama yang dibuat saat aturan masih aktif; menonaktifkan lalu mengaktifkan lagi tidak mem-backfill pesan di antaranya", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const rule = await mkRule(m, { name: "Daftar", labelId: await mkLabel(m, "Tertarik"), phrases: ["daftar"], channelId: w.chA.id, active: false });
    await waitTick();
    await inbound({ text: "mau daftar" });                              // aturan nonaktif
    let conv = await convId(w.chA.id);
    expect(await labelsOf(conv)).toEqual([]);
    expect((await runs())[0]).toMatchObject({ status: "tidak_cocok", reason: "tidak_ada_aturan_aktif" });
    // aktifkan; pesan lama tetap tidak dievaluasi ulang; pesan baru ya
    expect((await m.post(`/api/v1/label-rules/${rule.id}/active`, { active: true })).status).toBe(200);
    await waitTick();
    await inbound({ from: CUSTOMER2, text: "saya mau daftar" });
    const c2 = await convId(w.chA.id, CUSTOMER2);
    expect(await activeLabelNames(c2)).toEqual(["Tertarik"]);
    // JOB LAMA: hasil 'menunggu' dibuat saat aturan aktif, lalu aturan dinonaktifkan sebelum diproses
    await m.post(`/api/v1/label-rules/${rule.id}/active`, { active: false });
    await ownerQuery("delete from conversation_labels"); // bersihkan agar efeknya terlihat
    const [msg] = await q("select id from messages where conversation_id = $1 and direction = 'masuk'", [c2]);
    await ownerQuery("update label_auto_runs set status = 'menunggu', outcome = '[]' where message_id = $1", [msg.id]);
    const [old] = await q("select id from label_auto_runs where message_id = $1", [msg.id]);
    expect(await processRun(old.id)).toMatchObject({ status: "tidak_cocok", reason: "tidak_ada_aturan_aktif" });
    expect(await count("conversation_labels")).toBe(0);
    conv = c2; expect(await labelsOf(conv)).toEqual([]);
  });

  it("label yang DIHAPUS admin tidak dipasang kembali oleh pemrosesan pesan lama; pesan BARU setelah penghapusan tetap dievaluasi dan memasangnya lagi", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const lbl = await mkLabel(m, "Tertarik");
    await mkRule(m, { name: "Daftar", labelId: lbl, phrases: ["daftar"], channelId: w.chA.id });
    await waitTick();
    await inbound({ text: "mau daftar" });
    const conv = await convId(w.chA.id);
    expect(await activeLabelNames(conv)).toEqual(["Tertarik"]);
    // admin menghapus label
    expect((await a.delete(`/api/v1/conversations/${conv}/labels/${lbl}`)).body.changed).toBe(true);
    expect(await activeLabelNames(conv)).toEqual([]);
    // event/job LAMA (pemrosesan ulang pesan yang sama) tidak boleh memasangnya kembali
    const [run] = await runs();
    const re = await m.post(`/api/v1/label-runs/${run.id}/reprocess`);
    expect(re.status).toBe(200);
    expect(await activeLabelNames(conv)).toEqual([]);
    expect(re.body).toMatchObject({ status: "tidak_cocok", reason: "dihapus_admin" });
    expect((await runs())[0].outcome).toEqual([expect.objectContaining({ result: "dilewati", reason: "dihapus_admin" })]);
    // pesan pelanggan BARU setelah penghapusan → dievaluasi, label kembali (asal otomatis)
    await waitTick();
    await inbound({ text: "saya daftar kelas lain" });
    expect(await activeLabelNames(conv)).toEqual(["Tertarik"]);
    expect((await labelsOf(conv))[0]).toMatchObject({ origin: "otomatis" });
    expect(await count("conversation_labels", "conversation_id = $1", [conv])).toBe(1); // tetap satu baris per pasangan
  });
});

describe("@tahap-5 label otomatis: channel, agent, AI Off (D-17)", () => {
  it("aturan khusus channel tidak berlaku di channel lain; label masuk ke chat yang benar (tidak tertukar antarnomor/channel)", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const lbl = await mkLabel(m, "Tertarik");
    await mkRule(m, { name: "Admisi saja", labelId: lbl, phrases: ["daftar"], channelId: w.chA.id });
    await waitTick();
    await inbound({ phone: PHONE_ADM, from: CUSTOMER, text: "mau daftar" });
    await inbound({ phone: PHONE_HOT, from: CUSTOMER, text: "mau daftar" }); // kontak SAMA di channel Hotline
    const cA = await convId(w.chA.id, CUSTOMER), cB = await convId(w.chB.id, CUSTOMER);
    expect(await activeLabelNames(cA)).toEqual(["Tertarik"]);
    expect(await labelsOf(cB)).toEqual([]);
    expect(await count("conversation_labels", "channel_id = $1", [w.chB.id])).toBe(0);
    expect((await q("select channel_id from conversation_labels"))[0].channel_id).toBe(w.chA.id);
  });

  it("aturan dengan agent: hanya berlaku bila agent itu menempati channel; pergantian agent sebelum label diterapkan ⇒ diperiksa ulang dan TIDAK diterapkan", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const agentX = await placeAgent(w.chA.id, "Agen X");
    const lbl = await mkLabel(m, "Tertarik");
    await mkRule(m, { name: "Khusus Agen X", labelId: lbl, phrases: ["daftar"], channelId: w.chA.id, agentId: agentX });
    await waitTick();
    await inbound({ text: "mau daftar" });
    const c1 = await convId(w.chA.id);
    expect(await activeLabelNames(c1)).toEqual(["Tertarik"]);
    // penempatan diganti ke agent lain; pesan baru dari kontak lain
    await ownerQuery("update ai_channel_agents set ended_at = now(), ended_by = $2 where channel_id = $1 and ended_at is null", [w.chA.id, "00000000-0000-4000-8000-000000000001"]);
    await placeAgent(w.chA.id, "Agen Y");
    await inbound({ from: CUSTOMER2, text: "mau daftar juga" });
    const c2 = await convId(w.chA.id, CUSTOMER2);
    expect(await labelsOf(c2)).toEqual([]);
    expect((await runs()).find((r) => r.status === "tidak_cocok")?.outcome).toEqual([expect.objectContaining({ result: "dilewati", reason: "agent_tidak_sama" })]);
    // channel tanpa agent sama sekali → juga tidak berlaku
    await ownerQuery("update ai_channel_agents set ended_at = now(), ended_by = $2 where channel_id = $1 and ended_at is null", [w.chA.id, "00000000-0000-4000-8000-000000000001"]);
    const [run2] = await q("select id from label_auto_runs where conversation_id = $1", [c2]);
    expect((await m.post(`/api/v1/label-runs/${run2.id}/reprocess`)).body).toMatchObject({ status: "tidak_cocok" });
    expect(await labelsOf(c2)).toEqual([]);
  });

  it("D-17 (ASUMSI, default mati): saat AI Off aturan DILEWATI (status 'dilewati AI Off'); aturan dengan 'berjalan saat AI Off' menerapkan label — kedua kondisi diuji", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const l1 = await mkLabel(m, "Tertarik"), l2 = await mkLabel(m, "Sudah daftar");
    await mkRule(m, { name: "Default", labelId: l1, phrases: ["daftar"], channelId: w.chA.id });                          // runWhenAiOff = false (default)
    await mkRule(m, { name: "Tetap jalan saat AI Off", labelId: l2, phrases: ["bayar"], channelId: w.chA.id, runWhenAiOff: true });
    await waitTick();
    await inbound({ text: "halo awal" });
    const conv = await convId(w.chA.id);
    await aiOff(conv);
    await waitTick();
    await inbound({ text: "mau daftar" });                       // AI Off + aturan default → dilewati
    expect(await labelsOf(conv)).toEqual([]);
    expect((await runs()).at(-1)).toMatchObject({ status: "dilewati_ai_off", reason: "ai_off" });
    await inbound({ text: "sudah bayar ya" });                   // AI Off + aturan runWhenAiOff → diterapkan
    expect(await activeLabelNames(conv)).toEqual(["Sudah daftar"]);
    expect((await runs()).at(-1)).toMatchObject({ status: "diterapkan" });
    // AI Aktif: aturan default berjalan normal
    await ownerQuery("update conversations set ai_status = 'aktif', ai_off_reason = null where id = $1", [conv]);
    await inbound({ text: "oke saya daftar" });
    expect(await activeLabelNames(conv)).toEqual(["Sudah daftar", "Tertarik"]);
  });
});

describe("@tahap-5 CCP 5.1 — pemrosesan label TIDAK mengirim pesan, TIDAK menyalakan AI, TIDAK membuat job/follow-up", () => {
  it("label diterapkan, dilewati, dan diproses ulang: pesan keluar, job otomatisasi, status AI, dan peristiwa AI tidak berubah sedikit pun", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    await mkRule(m, { name: "Daftar", labelId: await mkLabel(m, "Tertarik"), phrases: ["daftar"], channelId: w.chA.id, runWhenAiOff: true });
    await waitTick();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    await aiOff(conv); // AI Off: pemrosesan label (berjalan saat AI Off) tidak boleh menyalakannya
    // Simulasi AI (Tahap 3) DINYALAKAN: chat AI Off ⇒ jalur AI tidak membuat job apa pun, sehingga job/pesan keluar yang muncul hanya mungkin berasal dari pemrosesan label — dan harus nol.
    await enableFlag("ai_simulation");
    const before = await sideEffectSnapshot();
    await inbound({ text: "mau daftar" });   // pesan baru ⇒ +1 pesan masuk; yang dijaga adalah efek KELUAR/AI
    const after = await sideEffectSnapshot();
    expect(await activeLabelNames(conv)).toEqual(["Tertarik"]);
    expect(after.outboundMessages).toBe(before.outboundMessages);
    expect(after.jobs).toBe(before.jobs);
    expect(after.ai).toEqual(before.ai);
    expect(after.aiEvents).toBe(before.aiEvents);
    expect(after.outbox).toBe(0);
    // memproses ulang berkali-kali: tetap tidak ada efek keluar
    const [run] = await runs();
    for (let i = 0; i < 3; i++) await m.post(`/api/v1/label-runs/${(await runs()).at(-1)!.id}/reprocess`);
    const again = await sideEffectSnapshot();
    expect(again.outboundMessages).toBe(before.outboundMessages);
    expect(again.jobs).toBe(before.jobs);
    expect(again.ai).toEqual(before.ai);
    expect(run.status).toBeDefined();
  });
});

describe("@tahap-5 label otomatis: hasil pemrosesan, proses ulang, pemulihan, versi aturan, izin", () => {
  it("status hasil: diterapkan · tidak cocok · perlu ditinjau (label diarsipkan diam-diam) · gagal → dapat diproses ulang oleh pengguna berizin (teraudit); tanpa izin ditolak", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA), b = await w.login(w.adminB);
    const lbl = await mkLabel(m, "Tertarik");
    await mkRule(m, { name: "Daftar", labelId: lbl, phrases: ["daftar"], channelId: w.chA.id });
    await waitTick();
    await inbound({ text: "mau daftar" });
    const [run] = await runs();
    expect(run.status).toBe("diterapkan");
    // 'gagal': dipaksa lalu diproses ulang
    await ownerQuery("update label_auto_runs set status = 'gagal', reason = 'galat:uji' where id = $1", [run.id]);
    const list = (await a.get("/api/v1/label-runs")).body;
    expect(list.items[0]).toMatchObject({ status: "gagal", statusLabel: "Gagal diproses", canReprocess: true, channelName: "Admisi — contoh" });
    expect(JSON.stringify(list)).not.toContain("mau daftar"); // tanpa isi pesan
    expect((await b.get("/api/v1/label-runs")).body.items).toEqual([]);          // channel lain tidak terlihat
    expect((await b.post(`/api/v1/label-runs/${run.id}/reprocess`)).status).toBe(404);
    const v = await w.login(w.viewer);
    expect((await v.post(`/api/v1/label-runs/${run.id}/reprocess`)).status).toBe(404);
    expect((await v.get("/api/v1/label-runs")).status).toBe(403);
    // izin lihat tanpa izin kelola → 403 pada proses ulang
    await ownerQuery("delete from role_grants where role_id = $1 and permission = 'labelrule.manage'", [w.roleA5.id]);
    expect((await (await w.login(w.adminA)).post(`/api/v1/label-runs/${run.id}/reprocess`)).status).toBe(403);
    const re = await m.post(`/api/v1/label-runs/${run.id}/reprocess`);
    expect(re.status).toBe(200);
    expect(re.body.status).toBe("diterapkan"); // label sudah ada → 'sudah_ada'
    expect(await count("audit_log", "action = 'label_run.reprocessed' and object_id = $1", [run.id])).toBe(1);
    // 'perlu ditinjau': label tujuan diarsipkan LANGSUNG di database (jalur normal menolak mengarsipkan label yang dipakai aturan aktif)
    expect((await m.post(`/api/v1/labels/${lbl}/archive`, { archived: true })).body.error.code).toBe("LABEL_USED_BY_ACTIVE_RULES");
    await ownerQuery("update labels set status = 'arsip' where id = $1", [lbl]);
    await ownerQuery("delete from conversation_labels");
    await inbound({ from: CUSTOMER2, text: "saya mau daftar" });
    const last = (await runs()).at(-1)!;
    expect(last).toMatchObject({ status: "perlu_ditinjau", reason: "label_diarsipkan" });
    expect(await count("conversation_labels")).toBe(0); // label tidak diterapkan
  });

  it("pemulihan: hasil 'menunggu' yang tertahan diproses oleh pemeliharaan worker; hasil yang baru dibuat tidak diganggu", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    await mkRule(m, { name: "Daftar", labelId: await mkLabel(m, "Tertarik"), phrases: ["daftar"], channelId: w.chA.id });
    await waitTick();
    await enableFlag("labels_pipelines", false);
    await inbound({ text: "mau daftar" });
    await enableFlag("labels_pipelines");
    const conv = await convId(w.chA.id);
    const [msg] = await q("select id from messages where conversation_id = $1", [conv]);
    // simulasi proses mati setelah hasil dicatat tetapi sebelum diproses
    await ownerQuery("insert into label_auto_runs(message_id, conversation_id, channel_id) values($1,$2,$3)", [msg.id, conv, w.chA.id]);
    expect((await runPendingLabelRuns()).ran).toBe(0); // masih baru (< 2 menit)
    await ownerQuery("update label_auto_runs set created_at = now() - interval '3 minutes'");
    expect((await runPendingLabelRuns()).ran).toBe(1);
    expect((await runs())[0].status).not.toBe("menunggu");
    expect((await runs())[0].attempts).toBe(1);
  });

  it("aturan berversi: setiap perubahan = versi baru + riwayat (append-only); suntingan bersamaan terdeteksi; izin per channel; aturan semua-channel butuh cakupan semua channel", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA), b = await w.login(w.adminB);
    const lbl = await mkLabel(m, "Tertarik");
    const created = await a.post("/api/v1/label-rules", { name: "Aturan A", labelId: lbl, phrases: ["Daftar", " daftar ", "KELAS"], channelId: w.chA.id });
    expect(created.status).toBe(201);
    const id = created.body.id;
    expect((await a.get(`/api/v1/label-rules/${id}`)).body).toMatchObject({ phrases: ["daftar", "kelas"], status: "nonaktif", version: 1, activatedAt: null }); // dinormalisasi + tanpa duplikat
    expect((await a.patch(`/api/v1/label-rules/${id}`, { phrases: ["daftar", "kelas", "jadwal"], expectedVersion: 1 })).body).toMatchObject({ version: 2, changed: true });
    expect((await a.patch(`/api/v1/label-rules/${id}`, { phrases: ["x"], expectedVersion: 1 })).status).toBe(409); // basi
    expect((await a.post(`/api/v1/label-rules/${id}/active`, { active: true, expectedVersion: 2 })).body).toMatchObject({ version: 3, status: "aktif" });
    expect((await a.post(`/api/v1/label-rules/${id}/active`, { active: false })).body).toMatchObject({ version: 4, status: "nonaktif" });
    const hist = (await a.get(`/api/v1/label-rules/${id}/history`)).body.items;
    expect(hist.map((h: { version: number; action: string }) => `${h.version}:${h.action}`)).toEqual(["4:dinonaktifkan", "3:diaktifkan", "2:diubah", "1:dibuat"]);
    await expect(ownerQuery("update label_rule_versions set action = 'dibuat' where version = 1")).rejects.toMatchObject({ code: "42501" });
    await expect(ownerQuery("delete from label_rule_versions")).rejects.toMatchObject({ code: "42501" });
    expect(await count("audit_log", "action like 'label_rule.%' and object_id = $1", [id])).toBe(4);
    // izin: admin Hotline tidak dapat melihat/mengubah/mensimulasikan aturan channel Admisi; membuat aturan untuk channel Admisi pun ditolak
    expect((await b.get(`/api/v1/label-rules/${id}`)).status).toBe(404);
    expect((await b.patch(`/api/v1/label-rules/${id}`, { name: "Ubah" })).status).toBe(404);
    expect((await b.post("/api/v1/label-simulations", { text: "daftar", ruleId: id })).status).toBe(403);
    expect((await b.post("/api/v1/label-rules", { name: "Curang", labelId: lbl, phrases: ["x"], channelId: w.chA.id })).status).toBe(403);
    expect((await b.get("/api/v1/label-rules")).body.items).toEqual([]);
    // aturan untuk SEMUA channel butuh cakupan semua channel
    expect((await a.post("/api/v1/label-rules", { name: "Global", labelId: lbl, phrases: ["x"], channelId: null })).status).toBe(403);
    expect((await m.post("/api/v1/label-rules", { name: "Global", labelId: lbl, phrases: ["x"], channelId: null })).status).toBe(201);
    // validasi
    expect((await m.post("/api/v1/label-rules", { name: "Kosong", labelId: lbl, phrases: ["   "] })).status).toBe(400);
    expect((await m.post("/api/v1/label-rules", { name: "Panjang", labelId: lbl, phrases: ["k".repeat(101)] })).status).toBe(400);
    expect((await m.post("/api/v1/label-rules", { name: "Banyak", labelId: lbl, phrases: Array.from({ length: 21 }, (_, i) => `f${i}`) })).status).toBe(400);
    expect((await m.post("/api/v1/label-rules", { name: "aturan a", labelId: lbl, phrases: ["x"] })).status).toBe(409);
  });
});

describe("@tahap-5 simulasi aturan: cocok / tidak cocok / perlu ditinjau — tanpa dampak apa pun", () => {
  it("hasil + alasan; tidak mengubah label, hasil pemrosesan, pesan, job, antrean, status AI, maupun audit", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const l1 = await mkLabel(m, "Tertarik"), l2 = await mkLabel(m, "Lama");
    const r1 = await mkRule(m, { name: "Daftar", labelId: l1, phrases: ["daftar", "ikut"], channelId: w.chA.id, matchMode: "any" });
    const r2 = await mkRule(m, { name: "Dua frasa", labelId: l2, phrases: ["jadwal", "harga"], channelId: w.chA.id, matchMode: "all", active: false });
    await waitTick();
    await inbound({ text: "halo" });
    const snap = async () => ({ ...(await sideEffectSnapshot()), labels: await count("conversation_labels"), events: await count("conversation_label_events"), runs: await count("label_auto_runs"), audit: await count("audit_log"), versions: await count("label_rule_versions"), outbox: await count("domain_outbox") });
    const before = await snap();
    const one = (await a.post("/api/v1/label-simulations", { text: "Saya MAU ikut kelas", ruleId: r1.id })).body;
    expect(one.results).toEqual([expect.objectContaining({ ruleName: "Daftar", verdict: "cocok", hits: ["ikut"], reason: "frasa_ditemukan" })]);
    expect(one.notice).toMatch(/literal/i);
    const all = (await a.post("/api/v1/label-simulations", { text: "berapa harga saja?" })).body.results;
    expect(all.find((x: { ruleName: string }) => x.ruleName === "Dua frasa")).toMatchObject({ verdict: "tidak_cocok", reason: "sebagian_frasa_saja", hits: ["harga"] });
    expect(all.find((x: { ruleName: string }) => x.ruleName === "Dua frasa").notes.join(" ")).toMatch(/nonaktif/i);
    expect(all.find((x: { ruleName: string }) => x.ruleName === "Daftar").verdict).toBe("tidak_cocok");
    expect((await a.post("/api/v1/label-simulations", { text: "   ", ruleId: r1.id })).body.results[0]).toMatchObject({ verdict: "tidak_cocok", reason: "pesan_tanpa_teks" });
    // perlu ditinjau: label tujuan diarsipkan
    await ownerQuery("update labels set status = 'arsip' where id = $1", [l2]);
    expect((await a.post("/api/v1/label-simulations", { text: "jadwal dan harga", ruleId: r2.id })).body.results[0]).toMatchObject({ verdict: "perlu_ditinjau", reason: "label_diarsipkan" });
    // draf yang sedang disunting (belum disimpan)
    expect((await a.post("/api/v1/label-simulations", { text: "Mau Daftar", draft: { phrases: ["daftar"] } })).body.results[0]).toMatchObject({ verdict: "cocok", ruleId: null });
    expect(await snap()).toEqual(before); // NOL dampak
    // izin: tanpa labelrule.simulate ditolak
    const v = await w.login(w.viewer);
    expect((await v.post("/api/v1/label-simulations", { text: "x", draft: { phrases: ["x"] } })).status).toBe(403);
    expect((await a.post("/api/v1/label-simulations", { text: "x".repeat(4097), ruleId: r1.id })).status).toBe(400);
  });
});

describe("@tahap-5 fitur mati: pemrosesan label tidak berjalan sama sekali", () => {
  it("flag labels_pipelines mati ⇒ pesan baru tidak menghasilkan hasil pemrosesan maupun label, walau aturan aktif ada di database", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    await mkRule(m, { name: "Daftar", labelId: await mkLabel(m, "Tertarik"), phrases: ["daftar"], channelId: w.chA.id });
    await waitTick();
    await enableFlag("labels_pipelines", false);
    await inbound({ text: "mau daftar" });
    expect(await count("label_auto_runs")).toBe(0);
    expect(await count("conversation_labels")).toBe(0);
  });
});
