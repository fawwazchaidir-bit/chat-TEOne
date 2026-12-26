/**
 * @tahap-6 PR A — kirim template WhatsApp MANUAL dari inbox (ADR-0044; prompt tahap-6 §5, §15 "Template"; CCP 6.5 dan 6.6).
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal, tests/helpers/mock-graph.ts); hasil eksekusi dicatat di PR/laporan Tahap 6; BUKAN bukti Meta nyata.
 * Yang diuji adalah keputusan dan urutan di sisi aplikasi (validasi server, titik komit, pemeriksaan terakhir, satu panggilan tanpa retry), bukan penerimaan template oleh Meta.
 * Uji nyata dengan nomor uji = tugas pemilik/operator (prompt §15). Data SINTETIS bertanda CONTOH; nilai parameter SENTINEL dipakai untuk membuktikan bahwa isi parameter tidak masuk audit_log.
 *
 * Koneksi channel dunia uji TERVERIFIKASI (mode 'simulasi', ditanam di DB): kirim template menolak koneksi yang belum terverifikasi (409 KONEKSI_BELUM_TERVERIFIKASI) dan memeriksanya lagi
 * di titik komit (409 KONEKSI_BERUBAH) dan tepat sebelum kirim (pesan 'gagal' pasti). Spesifikasi parameter dan dukungan komponen DIHITUNG ULANG dari komponen tersimpan saat kirim.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "pg";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { reconcileUncertain, resetAccessCacheForTests, runMaintenance } from "@/modules/conversations-messages";
import { checkAutomation } from "@/modules/kill-switch";
import { BLOCK_MESSAGE } from "@/modules/templates";
import { CATEGORY_LABEL } from "@/modules/whatsapp-adapter/errors";
import { acquireSendSlot, resetRateLimiterForTests } from "@/modules/whatsapp-adapter/rate-limiter";
import type { ApiResult } from "../helpers/api";
import { MockGraph, type SendMode } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { CUSTOMER2, PHONE_ADM, convId, drain, idem, inbound, reply } from "../helpers/inbox";
import { CUSTOMER, WABA, envelope, messagesChange, postWebhook, statusObj } from "../helpers/whatsapp";
import { TEST_OWNER_URL } from "../test-env";
import { C_HEADER, C_SAPAAN, C_STATIS, SENT, WABA_LAIN, grantedUser, leaked, listTpl, markVerified, q, secretInAudit, seedTemplate, sendTpl, sentinelInAudit, syncTpl, t6World, templatesFixture } from "../helpers/tahap6";

const mock = new MockGraph();
let prevBase: string | undefined;
beforeAll(async () => { await mock.start(); prevBase = process.env.META_GRAPH_BASE_URL; process.env.META_GRAPH_BASE_URL = mock.url; resetEnvCacheForTests(); });
afterAll(async () => { process.env.META_GRAPH_BASE_URL = prevBase; resetEnvCacheForTests(); await mock.stop(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); resetRateLimiterForTests(); });
afterEach(() => { delete process.env.TEMPLATE_MAX_SYNC_AGE_HOURS; resetEnvCacheForTests(); });

const S1 = SENT("p1"), S2 = SENT("p2");

/** Dunia siap kirim: percakapan Admisi dengan jendela terbuka, adminA berizin template, dan tiga template APPROVED milik WABA channel (sapaan 2 parameter, header 1+1, statis 0). */
async function ready(o: { verified?: boolean } = {}) {
  const w = await t6World({ verified: o.verified });
  await inbound({ text: "halo" });
  const conv = await convId(w.chA.id);
  const a = await w.login(w.adminA);
  const T = {
    sapaan: await seedTemplate({ name: "contoh_sapaan_peserta", components: C_SAPAAN }),
    header: await seedTemplate({ name: "contoh_pengumuman_header", components: C_HEADER }),
    statis: await seedTemplate({ name: "contoh_terima_kasih", components: C_STATIS }),
  };
  return { w, conv, a, T };
}
const outgoing = () => q("select id, status, error_category, provider_message_id, template_name from messages where direction = 'keluar' order by received_at");
const ai = async () => (await q("select ai_status, ai_off_reason, ai_version from conversations order by created_at"))[0];
const auditOf = (action: string, objectId: string) => q("select action, result, metadata from audit_log where action = $1 and object_id = $2 order by id", [action, objectId]);
async function waitUntil(pred: () => Promise<boolean>, ms = 8000) {
  const end = Date.now() + ms;
  while (!(await pred())) { if (Date.now() > end) throw new Error("waitUntil: batas waktu"); await new Promise((r) => setTimeout(r, 20)); }
}
/**
 * Menahan antrean batas kecepatan satu nomor: "pencuri token" mengambil setiap token begitu terisi, sehingga permintaan kirim yang sudah dikomit menunggu di antrean batas kecepatan
 * (SESUDAH titik komit, SEBELUM pemeriksaan terakhir) selama pencuri berjalan. Tidak bergantung pada kecepatan mesin; berhenti dengan memanggil fungsi yang dikembalikan.
 */
function starveSendSlots(phoneNumberId: string) {
  let on = true;
  const loop = (async () => { while (on) { await acquireSendSlot(phoneNumberId, 1, { maxWaitMs: 0 }); await new Promise((r) => setTimeout(r, 10)); } })();
  return async () => { on = false; await loop; };
}
/** Tidak ada efek apa pun: nol panggilan ke Meta, nol pesan keluar, status AI tidak berubah. */
async function expectNoEffect(label: string) {
  expect(mock.calls, `${label}: panggilan ke Meta`).toHaveLength(0);
  expect(await outgoing(), `${label}: pesan keluar`).toEqual([]);
  expect(await ai(), `${label}: status AI`).toEqual({ ai_status: "aktif", ai_off_reason: null, ai_version: 0 });
}

describe("@tahap-6 kirim template manual: jalur sah (CCP 6.5)", () => {
  it("template APPROVED milik WABA channel → tepat 1 POST /messages bertipe template; pesan keluar te_one/text dengan template_name+language dan body = teks render; diterima_api; AI Off admin_membalas; teraudit tanpa isi parameter", async () => {
    const { w, conv, a, T } = await ready();
    expect(await ai()).toEqual({ ai_status: "aktif", ai_off_reason: null, ai_version: 0 });
    const picker = await listTpl(a, conv);
    expect(picker.status).toBe(200);
    expect(picker.body.items.find((i: { id: string }) => i.id === T.sapaan)).toMatchObject({ name: "contoh_sapaan_peserta", language: "id", spec: { header: 0, body: 2 } });
    expect(picker.body).toMatchObject({ truncated: false, maxSyncAgeHours: 24 }); // daftar pemilih tidak terpotong; umur maksimum salinan (ASUMSI ADR-0044) ikut dikirim ke UI

    const key = "kunci-template-happy-1";
    const r = await sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const preview = `Halo ${S1}, pendaftaran Anda untuk kelas ${S2} sudah kami terima.\nTE One (CONTOH)`;
    expect(r.body).toMatchObject({ status: "diterima_api", duplicate: false, errorCategory: null, aiStatus: "off", aiVersion: 1, templateName: "contoh_sapaan_peserta", preview });

    // tepat satu panggilan ke Meta, ke nomor channel percakapan; payload template sesuai parameter; kunci idempotensi menjadi `biz_opaque_callback_data` (dasar rekonsiliasi)
    expect(mock.calls).toHaveLength(1); // tidak ada panggilan daftar template saat kirim: keputusan memakai salinan DB yang divalidasi
    expect(mock.sends()).toHaveLength(1);
    const s = mock.sends()[0]!;
    expect(s.path.endsWith(`/${PHONE_ADM}/messages`)).toBe(true);
    expect(s.auth).toBe(`Bearer ${mock.token}`);
    expect(s.json).toEqual({
      messaging_product: "whatsapp", recipient_type: "individual", to: CUSTOMER, type: "template", biz_opaque_callback_data: key,
      template: { name: "contoh_sapaan_peserta", language: { code: "id" }, components: [{ type: "body", parameters: [{ type: "text", text: S1 }, { type: "text", text: S2 }] }] },
    });

    // pesan keluar: sumber TE One, tipe text, penanda template, body = teks render
    expect((await q("select direction, source, type, body, template_name, template_language, status, provider_message_id, idempotency_key, created_by from messages where direction = 'keluar'"))).toEqual([
      { direction: "keluar", source: "te_one", type: "text", body: preview, template_name: "contoh_sapaan_peserta", template_language: "id", status: "diterima_api", provider_message_id: "wamid.mock.1", idempotency_key: key, created_by: w.adminA.id },
    ]);
    // AI menjadi Off (sama dengan balasan manual): satu transisi teraudit
    expect(await ai()).toEqual({ ai_status: "off", ai_off_reason: "admin_membalas", ai_version: 1 });
    expect((await q("select from_status, to_status, reason, version from conversation_ai_events")).map((e) => [e.from_status, e.to_status, e.reason, e.version])).toEqual([["aktif", "off", "admin_membalas", 1]]);
    // tampil jelas di percakapan (penanda template + status) dan di detail percakapan
    const msgs = (await a.get(`/api/v1/conversations/${conv}/messages`)).body.messages.filter((m: { direction: string }) => m.direction === "keluar");
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ source: "te_one", type: "text", body: preview, templateName: "contoh_sapaan_peserta", templateLanguage: "id", status: "diterima_api" });
    const detail = (await a.get(`/api/v1/conversations/${conv}`)).body;
    expect(detail).toMatchObject({ can: { template: true }, templatesEnabled: true, ai: { status: "off", reason: "admin_membalas" } });
    // audit: nama template/bahasa/status/kategori dan nomor tersamar — tanpa nilai parameter, tanpa teks pesan, tanpa nomor lengkap, tanpa token
    const [sent] = await auditOf("inbox.message_sent", msgs[0].id);
    expect(sent).toMatchObject({ result: "success", metadata: { type: "template", templateName: "contoh_sapaan_peserta", templateLanguage: "id", status: "diterima_api", category: null, to: "••••1001" } });
    expect(JSON.stringify(sent)).not.toContain(CUSTOMER);
    expect(await sentinelInAudit()).toBe(0);
    expect(await secretInAudit()).toBe(0);
    expect(leaked([r.body, picker.body, detail])).toEqual([]);
  });

  it("template dengan header, template statis (tanpa parameter), dan parameter tepat 512 karakter: payload komponen sesuai param_spec; satu transisi AI", async () => {
    const { conv, a, T } = await ready();
    const H = SENT("h"), B = SENT("b");
    const rh = await sendTpl(a, conv, { templateId: T.header, header: [H], body: [B] });
    expect(rh.status, JSON.stringify(rh.body)).toBe(200);
    expect(rh.body.preview).toBe(`Info kelas ${H}\nKelas ${B} akan segera dimulai.`);
    expect((mock.sends()[0]!.json as { template: unknown }).template).toEqual({
      name: "contoh_pengumuman_header", language: { code: "id" },
      components: [{ type: "header", parameters: [{ type: "text", text: H }] }, { type: "body", parameters: [{ type: "text", text: B }] }],
    });
    const rs = await sendTpl(a, conv, { templateId: T.statis }); // params: {}
    expect(rs.status, JSON.stringify(rs.body)).toBe(200);
    expect(rs.body).toMatchObject({ status: "diterima_api", preview: "Terima kasih telah menghubungi kami. (CONTOH)" });
    expect((mock.sends()[1]!.json as { template: unknown }).template).toEqual({ name: "contoh_terima_kasih", language: { code: "id" }, components: [] });
    const long = "k".repeat(512);
    const rl = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, long] });
    expect(rl.status, JSON.stringify(rl.body)).toBe(200); // batas 512 inklusif
    expect(mock.sends()).toHaveLength(3);
    expect((mock.sends()[2]!.json as { template: { components: { parameters: { text: string }[] }[] } }).template.components[0]!.parameters[1]!.text).toBe(long); // tidak dipotong, tidak diubah
    expect((await q("select count(*)::int n from conversation_ai_events"))[0].n).toBe(1); // tiga pesan = satu transisi
    expect((await ai()).ai_version).toBe(1);
    expect(await sentinelInAudit()).toBe(0);
  });

  it("alur penuh: sinkron dari Meta → pilih dari pemilih → kirim; komponen payload mengikuti param_spec hasil sinkron; tidak ada panggilan daftar template saat kirim", async () => {
    const w = await t6World();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const a = await w.login(w.adminA);
    mock.templates.set(WABA, templatesFixture());
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);
    const picker = (await listTpl(a, conv)).body;
    expect(picker.maxSyncAgeHours).toBe(24);
    const item = picker.items.find((i: { name: string }) => i.name === "contoh_pengumuman_header");
    expect(item).toMatchObject({ language: "id", spec: { header: 1, body: 1 } });
    mock.calls = [];
    const r = await sendTpl(a, conv, { templateId: item.id, header: [SENT("h2")], body: [SENT("b2")] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: "diterima_api", templateName: "contoh_pengumuman_header" });
    expect(mock.calls).toHaveLength(1);
    expect(mock.sends()).toHaveLength(1);
    expect((mock.sends()[0]!.json as { template: { components: { type: string }[] } }).template.components.map((c) => c.type)).toEqual(["header", "body"]);
    expect(await sentinelInAudit()).toBe(0);
  });
});

describe("@tahap-6 kirim template manual: jendela layanan 24 jam (AGENTS §7)", () => {
  it("di luar jendela: teks bebas ditolak WINDOW_CLOSED tetapi template terkirim; template TIDAK mengubah last_customer_message_at (teks bebas sesudahnya tetap ditolak)", async () => {
    const { conv, a, T } = await ready();
    await ownerQuery("update conversations set last_customer_message_at = now() - interval '25 hours' where id = $1", [conv]);
    const lastOf = async () => (await q("select last_customer_message_at t from conversations where id = $1", [conv]))[0].t as Date | null;
    const before = await lastOf();
    expect(before).not.toBeNull();

    const free = await reply(a, conv, { text: "teks bebas di luar jendela" });
    expect([free.status, free.body.error.code, free.body.error.details.reason]).toEqual([409, "WINDOW_CLOSED", "tertutup"]);
    expect(mock.calls).toHaveLength(0);
    expect(await ai()).toEqual({ ai_status: "aktif", ai_off_reason: null, ai_version: 0 }); // penolakan teks bebas tidak mengubah AI

    const r = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.status).toBe("diterima_api");
    expect(mock.sends()).toHaveLength(1);
    expect((await lastOf())!.getTime()).toBe(before!.getTime()); // jendela tidak dibuka/diperpanjang oleh template

    const free2 = await reply(a, conv, { text: "teks bebas sesudah template" });
    expect([free2.status, free2.body.error.code]).toEqual([409, "WINDOW_CLOSED"]);
    expect(mock.sends()).toHaveLength(1);

    // belum ada pesan pelanggan sama sekali: template tetap boleh, dan dasar jendela tetap kosong
    await ownerQuery("update conversations set last_customer_message_at = null where id = $1", [conv]);
    const r2 = await sendTpl(a, conv, { templateId: T.statis });
    expect(r2.status, JSON.stringify(r2.body)).toBe(200);
    expect(mock.sends()).toHaveLength(2);
    expect(await lastOf()).toBeNull();
    expect((await reply(a, conv, { text: "masih tertutup" })).body.error.details.reason).toBe("belum_ada_pesan_pelanggan");
  });
});

describe("@tahap-6 kirim template manual: template yang tidak boleh terkirim (CCP 6.5: 0 template belum disetujui / salah WABA)", () => {
  it("PENDING/REJECTED/PAUSED/DISABLED, tidak didukung, hilang di Meta, WABA lain, dan id tak dikenal → 409 dengan kode tepat; 0 POST, 0 pesan, AI tidak berubah; teraudit tanpa parameter", async () => {
    const { conv, a, T } = await ready();
    const gambar = [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Brosur kelas terlampir. (CONTOH)" }];
    const cases: [label: string, id: string, code: string, reason: string][] = [
      ["PENDING", await seedTemplate({ name: "contoh_t_pending", status: "PENDING" }), "TEMPLATE_BELUM_DISETUJUI", "template_belum_disetujui"],
      ["REJECTED", await seedTemplate({ name: "contoh_t_rejected", status: "REJECTED" }), "TEMPLATE_BELUM_DISETUJUI", "template_belum_disetujui"],
      ["PAUSED", await seedTemplate({ name: "contoh_t_paused", status: "PAUSED" }), "TEMPLATE_BELUM_DISETUJUI", "template_belum_disetujui"],
      ["DISABLED", await seedTemplate({ name: "contoh_t_disabled", status: "DISABLED" }), "TEMPLATE_BELUM_DISETUJUI", "template_belum_disetujui"],
      ["tidak didukung (header gambar)", await seedTemplate({ name: "contoh_t_gambar", components: gambar }), "TEMPLATE_TIDAK_DIDUKUNG", "template_tidak_didukung"],
      ["hilang di Meta", await seedTemplate({ name: "contoh_t_hilang", removed: true }), "TEMPLATE_DIHAPUS_DI_META", "template_dihapus_di_meta"],
      ["milik WABA lain", await seedTemplate({ name: "contoh_t_waba_lain", wabaId: WABA_LAIN }), "WABA_TIDAK_COCOK", "waba_tidak_cocok"],
      ["id tidak dikenal", "00000000-0000-4000-8000-000000000001", "TEMPLATE_TIDAK_DITEMUKAN", "template_tidak_ditemukan"],
    ];
    for (const [label, id, code, reason] of cases) {
      const r = await sendTpl(a, conv, { templateId: id, body: [S1, S2] });
      expect([label, r.status, r.body.error.code], JSON.stringify(r.body)).toEqual([label, 409, code]);
      expect(r.body.error.message, label).toBe(BLOCK_MESSAGE[reason]);
    }
    await expectNoEffect("template tidak sah");
    // pemilih tidak menawarkan satu pun dari yang ditolak (hanya tiga template sah)
    const ids = ((await listTpl(a, conv)).body.items as { id: string }[]).map((i) => i.id).sort();
    expect(ids).toEqual([T.sapaan, T.header, T.statis].sort());
    // setiap penolakan teraudit (alasan saja)
    const blocked = await auditOf("template.send_blocked", conv);
    expect(blocked.map((b) => [b.result, b.metadata.reason])).toEqual(cases.map(([, , , reason]) => ["denied", reason]));
    expect(blocked.every((b) => b.metadata.to === "••••1001")).toBe(true);
    expect(await sentinelInAudit()).toBe(0);
  });

  it("channel dipetakan ulang ke WABA lain sesudah template disinkronkan → template WABA lama ditolak (WABA_TIDAK_COCOK); dipetakan kembali → terkirim", async () => {
    const { w, conv, a, T } = await ready();
    await ownerQuery("update channel_connections set waba_id = $2 where channel_id = $1", [w.chA.id, WABA_LAIN]);
    const r = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect([r.status, r.body.error.code]).toEqual([409, "WABA_TIDAK_COCOK"]);
    expect(((await listTpl(a, conv)).body.items as unknown[])).toEqual([]); // WABA baru belum punya template tersinkron
    await expectNoEffect("WABA dipetakan ulang");
    await ownerQuery("update channel_connections set waba_id = $2 where channel_id = $1", [w.chA.id, WABA]);
    expect((await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] })).status).toBe(200);
    expect(mock.sends()).toHaveLength(1);
  });

  it("status berubah menjadi bukan APPROVED SETELAH dipilih → ditolak saat kirim (TEMPLATE_BELUM_DISETUJUI), 0 POST; kembali APPROVED → terkirim (keputusan dari data terbaru)", async () => {
    const { conv, a, T } = await ready();
    expect(((await listTpl(a, conv)).body.items as { id: string }[]).map((i) => i.id)).toContain(T.sapaan); // dipilih dari pemilih
    await ownerQuery("update whatsapp_templates set status = 'PAUSED' where id = $1", [T.sapaan]); // Meta menjeda template; sinkron berikutnya menyimpannya
    const r = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect([r.status, r.body.error.code]).toEqual([409, "TEMPLATE_BELUM_DISETUJUI"]);
    await expectNoEffect("status berubah sebelum kirim");
    expect(((await listTpl(a, conv)).body.items as { id: string }[]).map((i) => i.id)).not.toContain(T.sapaan);
    await ownerQuery("update whatsapp_templates set status = 'APPROVED' where id = $1", [T.sapaan]);
    expect((await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] })).status).toBe(200);
    expect(mock.sends()).toHaveLength(1);
  });

  it("salinan sinkron kedaluwarsa (lebih tua dari TEMPLATE_MAX_SYNC_AGE_HOURS) → 409 SINKRON_KEDALUWARSA, 0 POST; batas dapat diubah lewat environment tanpa kode", async () => {
    const { conv, a } = await ready();
    const lama = await seedTemplate({ name: "contoh_t_lama", components: C_STATIS, syncedAgoSeconds: 25 * 3600 });
    const baru = await seedTemplate({ name: "contoh_t_baru", components: C_STATIS, syncedAgoSeconds: 23 * 3600 });
    const dua = await seedTemplate({ name: "contoh_t_dua_jam", components: C_STATIS, syncedAgoSeconds: 2 * 3600 });
    const picker = async () => (await listTpl(a, conv)).body as { items: { id: string }[]; maxSyncAgeHours: number };
    let p = await picker();
    expect(p.maxSyncAgeHours).toBe(24);
    expect(p.items.map((i) => i.id)).toEqual(expect.arrayContaining([baru, dua]));
    expect(p.items.map((i) => i.id)).not.toContain(lama);
    const r = await sendTpl(a, conv, { templateId: lama });
    expect([r.status, r.body.error.code]).toEqual([409, "SINKRON_KEDALUWARSA"]);
    expect(r.body.error.message).toBe(BLOCK_MESSAGE.sinkron_kedaluwarsa);
    await expectNoEffect("salinan kedaluwarsa");
    // ASUMSI umur maksimum dapat diubah tanpa kode: 1 jam → salinan 2 jam dan 23 jam ikut ditolak
    process.env.TEMPLATE_MAX_SYNC_AGE_HOURS = "1";
    resetEnvCacheForTests();
    p = await picker();
    expect(p.maxSyncAgeHours).toBe(1);
    expect(p.items.map((i) => i.id)).not.toContain(dua);
    expect((await sendTpl(a, conv, { templateId: dua })).body.error.code).toBe("SINKRON_KEDALUWARSA");
    expect((await sendTpl(a, conv, { templateId: baru })).body.error.code).toBe("SINKRON_KEDALUWARSA");
    await expectNoEffect("batas umur diperketat");
    process.env.TEMPLATE_MAX_SYNC_AGE_HOURS = "24";
    resetEnvCacheForTests();
    expect((await sendTpl(a, conv, { templateId: baru })).status).toBe(200); // 23 jam < 24 jam: sah
    expect(mock.sends()).toHaveLength(1);
  });

  it("channel operasional → 403 CHANNEL_OPERASIONAL; channel arsip → 400 CHANNEL_ARCHIVED; 0 panggilan, 0 pesan, AI tidak berubah", async () => {
    const { w, conv, a, T } = await ready();
    await ownerQuery("update channels set is_operational = true, environment = 'production', is_sample = false where id = $1", [w.chA.id]); // guard-operational:allow — uji penolakan: channel operasional tidak boleh disentuh sebelum Tahap 9
    const rOp = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect([rOp.status, rOp.body.error.code]).toEqual([403, "CHANNEL_OPERASIONAL"]);
    await ownerQuery("update channels set is_operational = false where id = $1", [w.chA.id]);
    await ownerQuery("update channels set archived_at = now() where id = $1", [w.chA.id]);
    const rArsip = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect([rArsip.status, rArsip.body.error.code]).toEqual([400, "CHANNEL_ARCHIVED"]);
    await expectNoEffect("channel operasional/arsip");
  });

  it("kontak tanpa identitas WhatsApp (wa_id) → 409 KONTAK_TANPA_NOMOR_WA; 0 POST, 0 pesan, AI tidak berubah", async () => {
    const { conv, a, T } = await ready();
    await ownerQuery("delete from contact_identities where identity_type = 'wa_id' and contact_id = (select contact_id from conversations where id = $1)", [conv]);
    const r = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect([r.status, r.body.error.code]).toEqual([409, "KONTAK_TANPA_NOMOR_WA"]);
    await expectNoEffect("kontak tanpa wa_id");
  });
});

describe("@tahap-6 kirim template manual: pemeriksaan terakhir tepat sebelum kirim (kontrak #6; CCP 6.5)", () => {
  /**
   * Cara membuat celah: kecepatan kirim nomor dibatasi 1/detik dan token diambil terus oleh "pencuri" (`starveSendSlots`), sehingga permintaan yang SUDAH melewati titik komit (baris pesan
   * `diproses` ada) menunggu di antrean batas kecepatan — SESUDAH komit dan SEBELUM pemeriksaan terakhir (`preSend`). Pada celah itu keadaan diubah lewat DB (seperti Meta/sinkron/pemetaan WABA
   * yang berubah di tengah permintaan). Hasil yang benar: tidak ada panggilan ke Meta, pesan `gagal` PASTI dengan alasan, bukan `belum_pasti`.
   */
  const RACES: { label: string; sql: string; on: "template" | "channel"; reason: string }[] = [
    { label: "status berubah menjadi PAUSED", sql: "update whatsapp_templates set status = 'PAUSED' where id = $1", on: "template", reason: "template_belum_disetujui" },
    { label: "template hilang dari Meta", sql: "update whatsapp_templates set removed_at = now() where id = $1", on: "template", reason: "template_dihapus_di_meta" },
    { label: "komponen menjadi tidak didukung", sql: "update whatsapp_templates set supported = false where id = $1", on: "template", reason: "template_tidak_didukung" },
    { label: "salinan menjadi kedaluwarsa", sql: "update whatsapp_templates set last_synced_at = now() - interval '25 hours' where id = $1", on: "template", reason: "sinkron_kedaluwarsa" },
    { label: `channel dipetakan ke WABA lain`, sql: `update channel_connections set waba_id = '${WABA_LAIN}' where channel_id = $1`, on: "channel", reason: "waba_tidak_cocok" },
    { label: "koneksi menjadi tidak terverifikasi (verifikasi dicabut)", sql: "update channel_connections set verification_status = 'belum_diperiksa', verification_mode = null, verified_at = null where channel_id = $1", on: "channel", reason: "koneksi_belum_terverifikasi" },
  ];
  it.each(RACES)("balapan: $label SETELAH komit dan SEBELUM kirim → 0 POST, pesan 'gagal' pasti ($reason), AI tetap Off", async ({ sql, on, reason }) => {
    const { w, conv, a, T } = await ready();
    await ownerQuery("update channel_connections set rate_limit_per_sec = 1 where channel_id = $1", [w.chA.id]);
    resetRateLimiterForTests();
    const release = starveSendSlots(PHONE_ADM); // permintaan berikut menunggu di antrean batas kecepatan sampai `release()`
    const key = idem();
    const pending = sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] });
    await waitUntil(async () => (await q("select 1 from messages where idempotency_key = $1", [key])).length > 0);
    expect((await q("select status from messages where idempotency_key = $1", [key]))).toEqual([{ status: "diproses" }]); // sudah dikomit, belum dikirim
    await ownerQuery(sql, [on === "template" ? T.sapaan : w.chA.id]);
    await release(); // token terisi kembali (≤ 1 detik) → permintaan lanjut ke pemeriksaan terakhir
    const r = await pending;
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: "gagal", errorCategory: reason, duplicate: false, aiStatus: "off", detail: BLOCK_MESSAGE[reason] });
    expect(mock.calls).toHaveLength(0);
    expect((await q("select status, error_category, provider_message_id from messages where idempotency_key = $1", [key]))).toEqual([{ status: "gagal", error_category: reason, provider_message_id: null }]);
    expect(await ai()).toEqual({ ai_status: "off", ai_off_reason: "admin_membalas", ai_version: 1 }); // komit sudah terjadi; AI Off seperti balasan manual yang gagal
    const [blocked] = await auditOf("inbox.send_blocked", r.body.messageId);
    expect(blocked).toMatchObject({ result: "denied", metadata: { reason, stage: "sebelum_kirim", to: "••••1001" } });
    expect(await sentinelInAudit()).toBe(0);
  });
});

describe("@tahap-6 kirim template manual: koneksi channel harus TERVERIFIKASI (CCP 6.5: 'WABA cocok' hanya bermakna bila pemetaan channel↔WABA↔nomor terbukti)", () => {
  it("koneksi 'belum_diperiksa' atau 'gagal' → 409 KONEKSI_BELUM_TERVERIFIKASI; 0 POST, 0 pesan, AI tidak berubah; teraudit template.send_blocked (alasan saja); sesudah terverifikasi → terkirim", async () => {
    const { w, conv, a, T } = await ready({ verified: false });
    const r1 = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect([r1.status, r1.body.error.code], JSON.stringify(r1.body)).toEqual([409, "KONEKSI_BELUM_TERVERIFIKASI"]);
    expect(r1.body.error.message).toBe(BLOCK_MESSAGE.koneksi_belum_terverifikasi);
    await ownerQuery("update channel_connections set verification_status = 'gagal', verification_mode = 'simulasi', verified_at = null where channel_id = $1", [w.chA.id]); // verifikasi yang pernah GAGAL pun tidak cukup
    const r2 = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect([r2.status, r2.body.error.code]).toEqual([409, "KONEKSI_BELUM_TERVERIFIKASI"]);
    await expectNoEffect("koneksi belum terverifikasi");
    const blocked = await auditOf("template.send_blocked", conv);
    expect(blocked.map((b) => [b.result, b.metadata.reason, b.metadata.type])).toEqual([["denied", "koneksi_belum_terverifikasi", "template"], ["denied", "koneksi_belum_terverifikasi", "template"]]);
    expect(JSON.stringify(blocked)).not.toContain(CUSTOMER);
    expect(await sentinelInAudit()).toBe(0);
    expect(leaked([r1.body, r2.body])).toEqual([]);
    // kontras: setelah verifikasi (ditanam; mode 'simulasi') permintaan yang sama terkirim — penolakan tadi berasal dari status verifikasi
    await markVerified([w.chA.id]);
    const ok = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.status).toBe("diterima_api");
    expect(mock.sends()).toHaveLength(1);
  });

  it("pemetaan diubah lewat API koneksi (saveConnection) mereset verifikasi → kirim ditolak 409 KONEKSI_BELUM_TERVERIFIKASI sampai diverifikasi ulang; sesudahnya terkirim lewat nomor BARU", async () => {
    const { w, conv, a, T } = await ready();
    const { client: mgr } = await grantedUser("Pengelola koneksi Admisi", [{ permission: "channel.view", channelIds: [w.chA.id] }, { permission: "channel.manage", channelIds: [w.chA.id] }]);
    const url = `/api/v1/channels/${w.chA.id}/connection`;
    expect((await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] })).status).toBe(200);
    expect(mock.sends()).toHaveLength(1);
    expect(mock.sends()[0]!.path.endsWith(`/${PHONE_ADM}/messages`)).toBe(true);

    const NEW_PHONE = "200000000000998";
    const put = await mgr.put(url, { wabaId: WABA, phoneNumberId: NEW_PHONE });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(put.body).toMatchObject({ verificationStatus: "belum_diperiksa", verificationMode: null });
    const blocked = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect([blocked.status, blocked.body.error.code]).toEqual([409, "KONEKSI_BELUM_TERVERIFIKASI"]);
    expect(mock.sends()).toHaveLength(1);                       // tidak ada POST baru
    expect(await outgoing()).toHaveLength(1);                   // tidak ada pesan baru

    // verifikasi ulang terhadap MockGraph (bukti SIMULASI, bukan Meta nyata) → terkirim lewat nomor yang baru
    mock.phones.set(NEW_PHONE, { display: "15550000001", name: "Contoh Bisnis" }); mock.wabas.set(WABA, [NEW_PHONE]); mock.subscribed.add(WABA);
    const v = await mgr.post(`${url}/verify`);
    expect(v.body, JSON.stringify(v.body)).toMatchObject({ verified: true, mode: "simulasi" });
    const ok = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(mock.sends()).toHaveLength(2);
    expect(mock.sends()[1]!.path.endsWith(`/${NEW_PHONE}/messages`)).toBe(true);
  });

  /**
   * Titik komit (kontrak #6): koneksi dibaca ULANG di dalam transaksi. Celahnya dibuat tanpa bergantung pada kecepatan mesin: satu koneksi database lain memegang kunci baris percakapan,
   * sehingga permintaan kirim yang SUDAH lolos pemeriksaan awal tertahan tepat di awal transaksi komit; pada saat itu koneksi diubah lewat DB, lalu kunci dilepas.
   */
  const COMMIT_RACES: { label: string; sql: string }[] = [
    { label: "verifikasi dicabut", sql: "update channel_connections set verification_status = 'belum_diperiksa', verification_mode = null, verified_at = null where channel_id = $1" },
    { label: "dipetakan ke WABA lain", sql: `update channel_connections set waba_id = '${WABA_LAIN}' where channel_id = $1` },
  ];
  it.each(COMMIT_RACES)("koneksi berubah ($label) SETELAH pemeriksaan awal tetapi SEBELUM komit → 409 KONEKSI_BERUBAH; 0 POST, 0 pesan, AI tidak berubah", async ({ sql }) => {
    const { w, conv, a, T } = await ready();
    const holder = new Client({ connectionString: TEST_OWNER_URL });
    await holder.connect();
    let pending: Promise<ApiResult> | undefined;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT id FROM conversations WHERE id = $1 FOR UPDATE", [conv]);
      pending = sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
      // permintaan tertahan menunggu transaksi pemegang kunci (pemeriksaan awal sudah lewat). Dibaca dari `pg_locks` (terlihat oleh semua peran); `pg_stat_activity.query` TIDAK dapat dipakai
      // karena sesi aplikasi (peran lain) tampil "<insufficient privilege>" bagi pemilik. Tidak ada kunci lain yang boleh menunggu pada uji ini, jadi satu kunci yang belum diberikan = permintaan kirim.
      await waitUntil(async () => Number((await q("select count(*)::int n from pg_locks where not granted and locktype in ('transactionid', 'tuple')"))[0].n) > 0);
      await holder.query(sql, [w.chA.id]);
      await holder.query("COMMIT");
      const r = await pending;
      expect([r.status, r.body.error?.code], JSON.stringify(r.body)).toEqual([409, "KONEKSI_BERUBAH"]);
    } finally {
      await holder.end().catch(() => undefined); // melepas kunci bila uji gagal di tengah
      await pending?.catch(() => undefined);
    }
    await expectNoEffect("koneksi berubah sebelum komit");
  });
});

describe("@tahap-6 kirim template manual: spesifikasi dihitung ULANG dari komponen tersimpan saat kirim (param_spec dan supported tersimpan tidak dipercaya)", () => {
  it("param_spec dimanipulasi KECIL (body 1 padahal komponen memuat 2 parameter): 1 parameter ditolak 400 walau cocok dengan param_spec palsu; 2 parameter terkirim dengan DUA parameter di payload", async () => {
    const { conv, a, T } = await ready();
    await ownerQuery(`update whatsapp_templates set param_spec = '{"header":0,"body":1}'::jsonb where id = $1`, [T.sapaan]);
    const r1 = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1] });
    expect([r1.status, r1.body.error.code], JSON.stringify(r1.body)).toEqual([400, "TEMPLATE_PARAMETER_TIDAK_VALID"]);
    expect(r1.body.error.message).toContain("dibutuhkan 2, diterima 1"); // jumlah dari komponen ("{{1}}" dan "{{2}}"), bukan dari param_spec palsu
    await expectNoEffect("jumlah parameter mengikuti param_spec palsu");
    const r2 = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect(r2.status, JSON.stringify(r2.body)).toBe(200);
    expect(r2.body.preview).toBe(`Halo ${S1}, pendaftaran Anda untuk kelas ${S2} sudah kami terima.\nTE One (CONTOH)`); // tidak ada "{{2}}" tersisa
    expect(mock.sends()).toHaveLength(1);
    expect((mock.sends()[0]!.json as { template: { components: unknown[] } }).template.components).toEqual([{ type: "body", parameters: [{ type: "text", text: S1 }, { type: "text", text: S2 }] }]);
  });

  it("param_spec dimanipulasi BESAR (body 3 header 1 padahal komponen memuat body 2 tanpa header): tiga parameter ditolak; yang sesuai komponen (2) terkirim tanpa komponen header", async () => {
    const { conv, a, T } = await ready();
    await ownerQuery(`update whatsapp_templates set param_spec = '{"header":1,"body":3}'::jsonb where id = $1`, [T.sapaan]);
    const r1 = await sendTpl(a, conv, { templateId: T.sapaan, header: [SENT("h")], body: [S1, S2, SENT("p3")] });
    expect([r1.status, r1.body.error.code]).toEqual([400, "TEMPLATE_PARAMETER_TIDAK_VALID"]);
    await expectNoEffect("param_spec palsu lebih besar");
    const r2 = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect(r2.status, JSON.stringify(r2.body)).toBe(200);
    expect((mock.sends()[0]!.json as { template: { components: { type: string }[] } }).template.components.map((c) => c.type)).toEqual(["body"]);
  });

  it("supported=true dimanipulasi padahal komponen memuat header GAMBAR → 409 TEMPLATE_TIDAK_DIDUKUNG (analisis ulang); 0 POST, 0 pesan, AI tidak berubah; teraudit alasan saja", async () => {
    const { conv, a } = await ready();
    const gambar = [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Brosur kelas terlampir. (CONTOH)" }];
    const palsu = await seedTemplate({ name: "contoh_t_gambar_palsu", components: gambar, supported: true }); // baris DB mengaku didukung
    expect((await q("select supported, unsupported_reason from whatsapp_templates where id = $1", [palsu]))[0]).toEqual({ supported: true, unsupported_reason: null });
    const r = await sendTpl(a, conv, { templateId: palsu });
    expect([r.status, r.body.error.code], JSON.stringify(r.body)).toEqual([409, "TEMPLATE_TIDAK_DIDUKUNG"]);
    expect(r.body.error).toMatchObject({ message: BLOCK_MESSAGE.template_tidak_didukung, details: { reason: "template_tidak_didukung" } });
    await expectNoEffect("supported palsu");
    const [b, ...rest] = await auditOf("template.send_blocked", conv);
    expect(rest).toHaveLength(0);
    expect(b).toMatchObject({ result: "denied", metadata: { reason: "template_tidak_didukung", templateName: "contoh_t_gambar_palsu", templateLanguage: "id", to: "••••1001" } });
    expect(await sentinelInAudit()).toBe(0);
  });

  it("komponen tombol URL dinamis dan parameter bernama yang ditandai supported=true di DB → tetap 409 TEMPLATE_TIDAK_DIDUKUNG (analisis ulang memakai komponen DAN parameter_format tersimpan)", async () => {
    const { conv, a } = await ready();
    const dinamis = await seedTemplate({ name: "contoh_t_url_palsu", supported: true, components: [{ type: "BODY", text: "Lihat jadwal kelas. (CONTOH)" }, { type: "BUTTONS", buttons: [{ type: "URL", text: "Buka", url: "https://contoh.test/{{1}}" }] }] });
    const bernama = await seedTemplate({ name: "contoh_t_bernama_palsu", supported: true, parameterFormat: "NAMED", components: [{ type: "BODY", text: "Halo {{nama_peserta}}. (CONTOH)" }] });
    for (const id of [dinamis, bernama]) {
      const r = await sendTpl(a, conv, { templateId: id });
      expect([r.status, r.body.error.code], JSON.stringify(r.body)).toEqual([409, "TEMPLATE_TIDAK_DIDUKUNG"]);
    }
    await expectNoEffect("tombol dinamis / parameter bernama palsu");
  });
});

describe("@tahap-6 kirim template manual: parameter divalidasi di server (CCP 6.5: 0 parameter kurang/kosong terkirim)", () => {
  it("parameter kurang/lebih/kosong/spasi di tepi/baris baru/tab/4 spasi berurutan/>512/header tak sesuai/karakter kontrol & tak terlihat → 400 TEMPLATE_PARAMETER_TIDAK_VALID (bukan 500); 0 POST; nilai TIDAK masuk audit", async () => {
    const { conv, a, T } = await ready();
    const cases: [label: string, body: string[] | undefined, header?: string[]][] = [
      ["tanpa parameter sama sekali", undefined],
      ["kurang satu", [S1]],
      ["lebih satu", [S1, S2, SENT("p3")]],
      ["kosong", [S1, ""]],
      ["hanya spasi", [S1, "   "]],
      ["spasi di awal", [S1, ` ${S2}`]],
      ["spasi di akhir", [S1, `${S2} `]],
      ["baris baru", [S1, `${S2}\nbaris`]],
      ["tab", [S1, `${S2}\tkolom`]],
      ["empat spasi berurutan", [S1, `${S2}    kata`]],
      ["lebih dari 512 karakter", [S1, `${S2}${"k".repeat(513)}`]],
      ["header diberikan padahal template tanpa header", [S1, S2], [SENT("h")]],
      // karakter kontrol dan karakter format tak terlihat: ditolak sebelum menyentuh database (PostgreSQL menolak NUL pada teks ⇒ dahulu berpotensi 500)
      ["karakter NUL (U+0000)", [S1, `${S2}\u0000x`]],
      ["karakter kontrol BEL (U+0007)", [S1, `${S2}\u0007x`]],
      ["karakter kontrol NEL (U+0085)", [S1, `${S2}\u0085x`]],
      ["zero-width space (U+200B)", [S1, `${S2}\u200Bx`]],
      ["zero-width joiner (U+200D)", [S1, `${S2}\u200Dx`]],
      ["BOM / zero-width no-break space (U+FEFF) di dalam", [S1, `${S2}\uFEFFx`]],
      ["soft hyphen (U+00AD)", [S1, `${S2}\u00ADx`]],
      ["pengarah teks kanan-ke-kiri (U+202E)", [S1, `${S2}\u202Ex`]],
    ];
    for (const [label, body, header] of cases) {
      const r = await sendTpl(a, conv, { templateId: T.sapaan, body, header });
      expect([label, r.status, r.body.error?.code], JSON.stringify(r.body)).toEqual([label, 400, "TEMPLATE_PARAMETER_TIDAK_VALID"]);
    }
    // template dengan header: header kurang, dan karakter NUL / tak terlihat pada nilai HEADER (template yang benar-benar punya parameter header)
    const headerCases: [label: string, header: string[] | undefined][] = [
      ["header kurang", undefined], ["NUL pada header", [`${SENT("h")}\u0000x`]], ["zero-width pada header", [`${SENT("h")}\u200Bx`]],
    ];
    for (const [label, header] of headerCases) {
      const rh = await sendTpl(a, conv, { templateId: T.header, header, body: [S1] });
      expect([label, rh.status, rh.body.error?.code], JSON.stringify(rh.body)).toEqual([label, 400, "TEMPLATE_PARAMETER_TIDAK_VALID"]);
    }
    await expectNoEffect("parameter tidak valid");
    // setiap penolakan teraudit dengan alasan saja (tanpa nilai)
    const blocked = await auditOf("template.send_blocked", conv);
    expect(blocked).toHaveLength(cases.length + headerCases.length);
    expect(blocked.every((b) => b.result === "denied" && b.metadata.reason === "parameter_tidak_valid" && b.metadata.to === "••••1001")).toBe(true);
    expect(await sentinelInAudit()).toBe(0);
  });

  it("bentuk permintaan yang salah ditolak 400 VALIDATION_ERROR sebelum apa pun: bukan teks, terlalu banyak, kunci salah, templateId bukan UUID, bidang asing (termasuk penerima `to` dari klien)", async () => {
    const { conv, a, T } = await ready();
    const bad: [label: string, call: () => ReturnType<typeof sendTpl>][] = [
      ["parameter bukan teks", () => sendTpl(a, conv, { templateId: T.sapaan, params: { body: [1, 2] } })],
      ["terlalu banyak parameter isi", () => sendTpl(a, conv, { templateId: T.sapaan, params: { body: Array.from({ length: 31 }, () => "x") } })],
      ["bidang params asing", () => sendTpl(a, conv, { templateId: T.sapaan, params: { footer: ["x"] } })],
      ["kunci terlalu pendek", () => sendTpl(a, conv, { templateId: T.sapaan, key: "abc", body: [S1, S2] })],
      ["kunci berisi spasi", () => sendTpl(a, conv, { templateId: T.sapaan, key: "kunci dengan spasi 123", body: [S1, S2] })],
      ["templateId bukan UUID", () => sendTpl(a, conv, { templateId: "bukan-uuid", body: [S1, S2] })],
      ["penerima dari klien", () => sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2], extra: { to: CUSTOMER2 } })],
    ];
    for (const [label, call] of bad) {
      const r = await call();
      expect([label, r.status, r.body.error?.code], JSON.stringify(r.body)).toEqual([label, 400, "VALIDATION_ERROR"]);
    }
    await expectNoEffect("bentuk permintaan salah");
  });
});

describe("@tahap-6 kirim template manual: penerima di luar daftar uji (AGENTS §3.6)", () => {
  it("penerima di luar daftar penerima uji (non-production) → 403 RECIPIENT_NOT_ALLOWED; 0 POST; 0 pesan; AI tidak berubah; nomor tersamar di audit; dipulihkan → terkirim", async () => {
    const { conv, a, T } = await ready();
    await ownerQuery("delete from test_recipients where identity_value = $1", [CUSTOMER]);
    const r = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
    expect([r.status, r.body.error.code]).toEqual([403, "RECIPIENT_NOT_ALLOWED"]);
    await expectNoEffect("penerima tidak terdaftar");
    const [blocked] = await auditOf("inbox.send_blocked", conv);
    expect(blocked).toMatchObject({ result: "denied", metadata: { reason: "penerima_di_luar_daftar_uji", type: "template", to: "••••1001" } });
    expect(JSON.stringify(blocked)).not.toContain(CUSTOMER);
    // dinonaktifkan (bukan dihapus) pun ditolak; mode uji channel dimatikan tidak melonggarkan (APP_ENV bukan production)
    await ownerQuery("insert into test_recipients(label, identity_value, active) values('Peserta uji', $1, false)", [CUSTOMER]);
    await ownerQuery("update channel_connections set test_mode = false");
    expect((await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] })).body.error.code).toBe("RECIPIENT_NOT_ALLOWED");
    await expectNoEffect("penerima dinonaktifkan");
    await ownerQuery("update test_recipients set active = true where identity_value = $1", [CUSTOMER]);
    expect((await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] })).status).toBe(200);
    expect(mock.sends()).toHaveLength(1);
  });
});

describe("@tahap-6 kirim template manual: kirim ganda → satu pesan (kontrak #5; CCP 6.6)", () => {
  it("klik ganda: 8 permintaan paralel dengan kunci sama → TEPAT 1 POST dan 1 pesan; pengulangan sesudah selesai dan sesudah template berubah → hasil sama tanpa kirim; kunci sama untuk percakapan lain → 409 IDEMPOTENCY_KEY_REUSED", async () => {
    const { w, conv, a, T } = await ready();
    const key = "kunci-ganda-template-1";
    const rs = await Promise.all(Array.from({ length: 8 }, () => sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] })));
    expect(rs.map((r) => r.status), JSON.stringify(rs.map((r) => r.body))).toEqual(Array(8).fill(200));
    expect(new Set(rs.map((r) => r.body.messageId)).size).toBe(1);
    expect(rs.filter((r) => r.body.duplicate === false)).toHaveLength(1);
    expect(mock.sends()).toHaveLength(1);
    expect((await outgoing())).toHaveLength(1);
    expect((await q("select count(*)::int n from conversation_ai_events"))[0].n).toBe(1);
    expect((await ai()).ai_version).toBe(1);
    // retry jaringan sesudah selesai
    const again = await sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] });
    expect(again.body).toMatchObject({ duplicate: true, messageId: rs[0]!.body.messageId, status: "diterima_api" });
    expect(mock.sends()).toHaveLength(1);
    // template kemudian dijeda: pengulangan kunci yang SAMA tetap mengembalikan hasil pertama (bukan penolakan baru), tanpa kirim
    await ownerQuery("update whatsapp_templates set status = 'PAUSED' where id = $1", [T.sapaan]);
    const again2 = await sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] });
    expect(again2.body).toMatchObject({ duplicate: true, messageId: rs[0]!.body.messageId });
    expect(mock.sends()).toHaveLength(1);
    // kunci yang sama untuk percakapan LAIN ditolak
    await ownerQuery("update whatsapp_templates set status = 'APPROVED' where id = $1", [T.sapaan]);
    await inbound({ from: CUSTOMER2, text: "lain" });
    const conv2 = await convId(w.chA.id, CUSTOMER2);
    const other = await sendTpl(a, conv2, { templateId: T.sapaan, key, body: [S1, S2] });
    expect([other.status, other.body.error.code]).toEqual([409, "IDEMPOTENCY_KEY_REUSED"]);
    expect(mock.sends()).toHaveLength(1);
    expect((await outgoing())).toHaveLength(1);
  });
});

describe("@tahap-6 kirim template manual: kunci idempotensi yang sama dipakai SERENTAK untuk dua percakapan berbeda", () => {
  it("tidak ada 500: satu permintaan terkirim (200), yang lain 409 IDEMPOTENCY_KEY_REUSED; tepat satu POST dan satu pesan per putaran; AI percakapan yang kalah tidak berubah", async () => {
    const { w, conv, a, T } = await ready();
    await inbound({ from: CUSTOMER2, text: "lain" });
    const conv2 = await convId(w.chA.id, CUSTOMER2);
    const ROUNDS = 4; // beberapa putaran: pemenang bergantung penjadwalan, hasil yang diwajibkan sama
    for (let round = 0; round < ROUNDS; round++) {
      const key = idem();
      const rs = await Promise.all([sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] }), sendTpl(a, conv2, { templateId: T.sapaan, key, body: [S1, S2] })]);
      expect(rs.map((r) => r.status).sort(), JSON.stringify(rs.map((r) => r.body))).toEqual([200, 409]);
      const loser = rs.find((r) => r.status === 409)!;
      expect(loser.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
      expect(rs.find((r) => r.status === 200)!.body).toMatchObject({ status: "diterima_api", duplicate: false });
      expect(mock.sends()).toHaveLength(round + 1);
      expect(await outgoing()).toHaveLength(round + 1);
      expect(Number((await q("select count(*)::int n from messages where idempotency_key = $1", [key]))[0].n)).toBe(1);
      if (round === 0) {
        // yang kalah dibatalkan utuh: hanya SATU percakapan yang AI-nya menjadi Off (satu transisi), percakapan lain tetap Aktif
        expect((await q("select count(*)::int n from conversations where ai_status = 'off'"))[0].n).toBe(1);
        expect((await q("select count(*)::int n from conversation_ai_events"))[0].n).toBe(1);
      }
    }
    expect(await sentinelInAudit()).toBe(0);
  });
});

describe("@tahap-6 kirim template manual: hasil tidak pasti → rekonsiliasi, TANPA retry buta (CCP 6.6)", () => {
  const OUTCOMES: { mode: SendMode; status: string; category: string }[] = [
    { mode: "timeout", status: "belum_pasti", category: "timeout" },
    { mode: "http500", status: "belum_pasti", category: "server_meta" },
    { mode: "noid", status: "belum_pasti", category: "respons_tidak_dikenal" },
    { mode: "http400", status: "gagal", category: "parameter" },
    { mode: "http429", status: "gagal", category: "rate_limit" },
    { mode: "window131047", status: "gagal", category: "jendela_layanan" },
  ];
  it.each(OUTCOMES)("Meta: $mode → status $status ($category); TEPAT 1 POST; klik ulang, pemeliharaan, dan rekonsiliasi tidak mengirim lagi; AI tetap Off", async ({ mode, status, category }) => {
    const { conv, a, T } = await ready();
    mock.sendMode = mode;
    const key = idem();
    const r = await sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect([r.body.status, r.body.errorCategory, r.body.duplicate]).toEqual([status, category, false]);
    expect(mock.sends()).toHaveLength(1);
    expect((mock.sends()[0]!.json as { biz_opaque_callback_data: string }).biz_opaque_callback_data).toBe(key); // dasar rekonsiliasi lewat webhook status
    // Meta pulih; operator mengklik ulang / jaringan mengulang dengan kunci yang sama; pemeliharaan dan rekonsiliasi berjalan
    mock.sendMode = "ok";
    await new Promise((res) => setTimeout(res, 300));
    await runMaintenance();
    await reconcileUncertain(new Date(Date.now() + 3600_000));
    const again = await sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] });
    expect(again.body).toMatchObject({ duplicate: true, status });
    expect(mock.sends()).toHaveLength(1); // tidak ada retry buta
    expect((await outgoing()).map((m) => [m.status, m.error_category, m.provider_message_id])).toEqual([[status, category, null]]);
    expect(await ai()).toEqual({ ai_status: "off", ai_off_reason: "admin_membalas", ai_version: 1 }); // AI tetap Off walau gagal/belum pasti
    expect(await sentinelInAudit()).toBe(0);
  });

  const LIMITS: { mode: SendMode; category: string }[] = [{ mode: "http131049", category: "pemasaran_dibatasi" }, { mode: "http130497", category: "pembatasan_negara" }];
  it.each(LIMITS)("Meta menolak karena pembatasan ($category): pesan 'gagal' PASTI dengan alasan berlabel jelas; TEPAT 1 POST; klik ulang dengan kunci sama tidak mengirim lagi (jangan diulang buta)", async ({ mode, category }) => {
    const { conv, a, T } = await ready();
    mock.sendMode = mode;
    const key = idem();
    const r = await sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: "gagal", errorCategory: category, duplicate: false });
    expect(r.body.detail).toBe(CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL]);
    expect(typeof r.body.detail).toBe("string");
    mock.sendMode = "ok";
    const again = await sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] });
    expect(again.body).toMatchObject({ duplicate: true, status: "gagal", errorCategory: category });
    expect(mock.sends()).toHaveLength(1);
    expect((await outgoing()).map((m) => [m.status, m.error_category, m.provider_message_id])).toEqual([["gagal", category, null]]);
    expect(await ai()).toEqual({ ai_status: "off", ai_off_reason: "admin_membalas", ai_version: 1 });
  });

  it("rekonsiliasi: status webhook yang membawa kunci idempotensi (biz_opaque_callback_data) menautkan ID provider ke pesan template 'belum pasti' — tanpa kirim ulang", async () => {
    const { conv, a, T } = await ready();
    mock.sendMode = "timeout";
    const key = idem();
    const r = await sendTpl(a, conv, { templateId: T.sapaan, key, body: [S1, S2] });
    expect(r.body).toMatchObject({ status: "belum_pasti", errorCategory: "timeout" });
    expect((await outgoing())[0]).toMatchObject({ status: "belum_pasti", provider_message_id: null });
    await postWebhook(envelope([messagesChange({ phoneId: PHONE_ADM, statuses: [
      statusObj("wamid.sebenarnya.t6", "sent", CUSTOMER, { biz_opaque_callback_data: key }),
      statusObj("wamid.sebenarnya.t6", "delivered", CUSTOMER, { biz_opaque_callback_data: key }),
    ] })], WABA));
    await drain();
    expect((await outgoing())[0]).toMatchObject({ status: "diterima", provider_message_id: "wamid.sebenarnya.t6", error_category: null, template_name: "contoh_sapaan_peserta" });
    expect(mock.sends()).toHaveLength(1);
  });
});

describe("@tahap-6 kirim template manual: kill switch tidak berlaku untuk pengiriman MANUAL (prompt §5); berlaku untuk otomatisasi", () => {
  it("kill switch global, channel, fitur follow_up/template_send, dan chat menyala → template manual TETAP terkirim; pemeriksaan otomatisasi pada target yang sama terblokir (kontras)", async () => {
    const { w, conv, a, T } = await ready();
    const scopes: [label: string, type: string, ref: string][] = [
      ["global", "global", ""], ["channel", "channel", w.chA.id], ["fitur follow_up", "feature", "follow_up"], ["fitur template_send", "feature", "template_send"], ["chat", "chat", conv],
    ];
    expect((await checkAutomation({ channelId: w.chA.id, feature: "follow_up", chatId: conv })).blocked).toBe(false); // sebelum: otomatisasi boleh
    for (const [, type, ref] of scopes) await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values($1,$2,true,'uji T6', now()) on conflict (scope_type, scope_ref) do update set engaged = true", [type, ref]);
    // kontras: pemeriksaan untuk otomatisasi pada target yang sama terblokir oleh tiap tingkat
    for (const [label, type, ref] of scopes) {
      const target = { channelId: type === "channel" ? ref : undefined, feature: type === "feature" ? ref : undefined, chatId: type === "chat" ? ref : undefined };
      expect((await checkAutomation(target)).blocked, `otomatisasi diblokir oleh ${label}`).toBe(true);
    }
    // manual: tetap terkirim, satu panggilan per pengiriman
    for (const [i, label] of ["pertama", "kedua"].entries()) {
      const r = await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] });
      expect(r.status, `${label}: ${JSON.stringify(r.body)}`).toBe(200);
      expect(r.body.status).toBe("diterima_api");
      expect(mock.sends()).toHaveLength(i + 1);
    }
    expect((await q("select count(*)::int n from kill_switches where engaged"))[0].n).toBe(scopes.length); // tidak ada yang dilepas atau dihidupkan kembali oleh pengiriman
  });
});

describe("@tahap-6 kirim template manual: jawaban API tidak membocorkan rahasia dan audit tidak menyimpan isi", () => {
  it("respons sukses/gagal/ditolak dan seluruh audit_log bebas token Meta dan nilai parameter; hanya send.ts yang memanggil Meta (payload membawa kunci idempotensi)", async () => {
    const { conv, a, T } = await ready();
    const out: unknown[] = [];
    out.push((await sendTpl(a, conv, { templateId: T.sapaan, body: [S1, S2] })).body); // sukses
    mock.sendMode = "http400";
    out.push((await sendTpl(a, conv, { templateId: T.sapaan, body: [SENT("p7"), SENT("p8")] })).body); // gagal pasti
    mock.sendMode = "http500";
    out.push((await sendTpl(a, conv, { templateId: T.sapaan, body: [SENT("p9"), SENT("p10")] })).body); // belum pasti
    mock.sendMode = "ok";
    out.push((await sendTpl(a, conv, { templateId: T.sapaan, body: [SENT("p11")] })).body); // parameter kurang → ditolak
    out.push((await listTpl(a, conv)).body, (await a.get(`/api/v1/conversations/${conv}`)).body, (await a.get(`/api/v1/conversations/${conv}/messages`)).body);
    expect(leaked(out)).toEqual([]);
    expect(await secretInAudit()).toBe(0);
    expect(await sentinelInAudit()).toBe(0);
    expect(mock.sends()).toHaveLength(3); // sukses + gagal + belum pasti; yang kurang parameter tidak pernah sampai ke Meta
    for (const s of mock.sends()) expect((s.json as { biz_opaque_callback_data: string; type: string }).type).toBe("template");
    expect(new Set(mock.sends().map((s) => (s.json as { biz_opaque_callback_data: string }).biz_opaque_callback_data)).size).toBe(3);
  });
});

describe("@tahap-6 kirim template manual: daftar pemilih dibatasi 200 dan menandai terpotong", () => {
  /** Menanam `n` template APPROVED yang didukung dan baru disinkronkan pada WABA dunia uji (nama `contoh_batas_0001`, ...). */
  const plant = (n: number, from = 1) => ownerQuery(
    `insert into whatsapp_templates(waba_id, name, language, category, status, parameter_format, components, param_spec, supported, last_synced_at)
     select $1::text, 'contoh_batas_' || lpad(g::text, 4, '0'), 'id', 'UTILITY', 'APPROVED', 'POSITIONAL', '[{"type":"BODY","text":"Isi CONTOH"}]'::jsonb, '{"header":0,"body":0}'::jsonb, true, now()
     from generate_series($2::int, $3::int) g`, [WABA, from, from + n - 1]);
  it("tepat 200 template sah → truncated:false dan 200 item; 201 → truncated:true dan tetap 200 item (pemilih tidak memuat tanpa batas)", async () => {
    const { conv, a } = await ready(); // sudah ada 3 template sah
    await plant(197);
    const at200 = (await listTpl(a, conv)).body;
    expect(at200.items).toHaveLength(200);
    expect(at200.truncated).toBe(false);
    await plant(1, 198);
    const over = (await listTpl(a, conv)).body;
    expect(over.items).toHaveLength(200);
    expect(over.truncated).toBe(true);
    expect(over.maxSyncAgeHours).toBe(24);
  });
});
