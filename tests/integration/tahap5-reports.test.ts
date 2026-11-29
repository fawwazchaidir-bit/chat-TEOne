/**
 * Tahap 5 — Laporan dasar dan ekspor (prompt §19–§20, §25 "Laporan"; CCP 5.6 laporan & ekspor mengikuti izin channel, ekspor teraudit; CCP 5.7 angka benar).
 * Data SINTETIS disusun deterministik dengan SQL sehingga SETIAP angka dapat dihitung manual (lembar pencocokan: docs/tahap-5/lembar-pencocokan-metrik.md).
 * SIMULASI (database nyata; bukan data pelanggan).
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { csvCell, toCsv } from "@/modules/reports";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { ownerQuery, resetDb } from "../helpers/db";
import type { Client } from "../helpers/fixtures";
import { count, q, t5World, type T5World } from "../helpers/tahap5";

afterAll(closeDb);
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); });

const D1 = "((now() at time zone 'Asia/Jakarta')::date - 1)"; // kemarin (Jakarta)
const D2 = "(now() at time zone 'Asia/Jakarta')::date";       // hari ini (Jakarta)
const at = (day: string, hhmmss: string) => `((${day} + time '${hhmmss}') at time zone 'Asia/Jakarta')`;

let seq = 0;
async function conv(channelId: string, createdAt: string, o: { teamId?: string } = {}) {
  const [c] = await q("insert into contacts(display_name) values('Kontak Uji') returning id");
  await ownerQuery("insert into contact_identities(contact_id, identity_type, identity_value) values($1,'wa_id',$2)", [c.id, `1555${String(++seq).padStart(7, "0")}`]);
  const [r] = await q(`insert into conversations(contact_id, channel_id, created_at, team_id) values($1,$2,${createdAt},$3) returning id`, [c.id, channelId, o.teamId ?? null]);
  return r.id as string;
}
async function msg(conversationId: string, channelId: string, o: { dir: "masuk" | "keluar"; source: string; at: string; status?: string | null; history?: boolean }) {
  const status = o.status === undefined ? (o.dir === "keluar" ? "terkirim" : null) : o.status;
  const [r] = await q(`insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, received_at, status, is_history) values($1,$2,$3,$4,'text','isi sintetis',${o.at},${o.at},$5,$6) returning id`,
    [conversationId, channelId, o.dir, o.history ? "history" : o.source, status, !!o.history]);
  return r.id as string;
}
const esc = (conversationId: string, atExpr: string, version: number) => ownerQuery(`insert into conversation_ai_events(conversation_id, from_status, to_status, reason, version, actor_label, created_at) values($1,'aktif','off','eskalasi',$2,'sistem:uji',${atExpr})`, [conversationId, version]);

async function pipelineSeed(w: T5World, m: Client) {
  await m.post("/api/v1/pipeline-defaults");
  const defs = (await m.get("/api/v1/pipelines")).body.items as { id: string; name: string; statuses: { id: string; name: string }[]; failReasons: { id: string; name: string }[]; complaintCategories: { id: string; name: string }[] }[];
  const adm = defs.find((d) => d.name === "Admisi")!, kom = defs.find((d) => d.name === "Komplain Hotline")!;
  const st = (d: typeof adm, n: string) => d.statuses.find((s) => s.name === n)!.id;
  const item = async (b: Record<string, unknown>) => { const r = await m.post("/api/v1/pipeline-items", b); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body.item.id as string; };
  return { adm, kom, st, item };
}

/** Skenario utama (dihitung manual di lembar pencocokan). */
async function seedScenario(w: T5World) {
  const m = await w.login(w.mgr);
  // — Percakapan & pesan —
  const c1 = await conv(w.chA.id, at(D1, "10:00:00")); await msg(c1, w.chA.id, { dir: "masuk", source: "pelanggan", at: at(D1, "10:00:00") }); await msg(c1, w.chA.id, { dir: "keluar", source: "te_one", at: at(D1, "10:05:00") });
  const c2 = await conv(w.chA.id, at(D1, "11:00:00"), { teamId: w.teamA }); await msg(c2, w.chA.id, { dir: "masuk", source: "pelanggan", at: at(D1, "11:00:00") });
  await msg(c2, w.chA.id, { dir: "keluar", source: "ai", at: at(D1, "11:00:20") }); await msg(c2, w.chA.id, { dir: "keluar", source: "te_one", at: at(D1, "11:10:00") });
  const c3 = await conv(w.chA.id, at(D2, "09:00:00")); await msg(c3, w.chA.id, { dir: "masuk", source: "pelanggan", at: at(D2, "09:00:00") }); await msg(c3, w.chA.id, { dir: "keluar", source: "whatsapp_business_app", at: at(D2, "09:20:00") });
  const c4 = await conv(w.chA.id, at(D2, "12:00:00")); await msg(c4, w.chA.id, { dir: "masuk", source: "pelanggan", at: at(D2, "12:00:00") });                           // tidak dibalas
  const c5 = await conv(w.chA.id, at(D2, "13:00:00")); await msg(c5, w.chA.id, { dir: "masuk", source: "pelanggan", at: at(D2, "13:00:00") }); await msg(c5, w.chA.id, { dir: "keluar", source: "te_one", at: at(D2, "13:01:00"), status: "gagal" }); // balasan GAGAL ≠ respons
  const c6 = await conv(w.chA.id, at(D2, "14:00:00")); await msg(c6, w.chA.id, { dir: "masuk", source: "pelanggan", at: at(D2, "14:00:00"), history: true });                    // hanya history: bukan percakapan baru
  const c7 = await conv(w.chB.id, at(D2, "10:00:00")); await msg(c7, w.chB.id, { dir: "masuk", source: "pelanggan", at: at(D2, "10:00:00") }); await msg(c7, w.chB.id, { dir: "keluar", source: "te_one", at: at(D2, "10:01:00") });
  const m1 = (await q("select id from messages where conversation_id = $1 and direction = 'masuk'", [c1]))[0].id;
  await ownerQuery("insert into lead_sources(conversation_id, message_id, channel_id, source_type) values($1,$2,$3,'ad')", [c1, m1, w.chA.id]);
  // — Eskalasi —
  await esc(c2, at(D1, "11:05:00"), 1); await esc(c3, at(D2, "09:10:00"), 1); await esc(c4, at(D2, "12:30:00"), 1);
  // — Pipeline —
  const { adm, kom, st, item } = await pipelineSeed(w, m);
  const p1 = await item({ pipelineId: adm.id, title: "P1", statusId: st(adm, "Closing"), valueIdr: 3_000_000, channelId: w.chA.id });
  const p2 = await item({ pipelineId: adm.id, title: "P2", statusId: st(adm, "Gagal"), failReasonId: adm.failReasons.find((f) => f.name === "Harga tidak sesuai")!.id, valueIdr: 1_000_000, channelId: w.chA.id });
  const p3 = await item({ pipelineId: adm.id, title: "P3", statusId: st(adm, "Tertarik"), valueIdr: 500_000, channelId: w.chA.id });
  const p4 = await item({ pipelineId: adm.id, title: "P4", channelId: w.chA.id });
  const p5 = await item({ pipelineId: adm.id, title: "P5 tanpa channel", valueIdr: 250_000 });
  const k1 = await item({ pipelineId: kom.id, title: "K1", statusId: st(kom, "Selesai"), complaintCategoryId: kom.complaintCategories.find((c) => c.name === "Sertifikat")!.id, channelId: w.chB.id });
  const k2 = await item({ pipelineId: kom.id, title: "K2", statusId: st(kom, "Diproses"), complaintCategoryId: kom.complaintCategories.find((c) => c.name === "Pembayaran")!.id, channelId: w.chB.id });
  const k3 = await item({ pipelineId: kom.id, title: "K3", statusId: st(kom, "Ditutup tanpa penyelesaian"), failReasonId: kom.failReasons.find((f) => f.name === "Peserta tidak merespons")!.id, channelId: w.chB.id });
  // relasi chat + waktu dibuat/ditutup dikendalikan (trigger penjaga dimatikan SEMENTARA oleh pemilik DB, hanya untuk menyiapkan data uji)
  await ownerQuery("alter table pipeline_items disable trigger pipeline_items_guard");
  await ownerQuery("alter table pipeline_items disable trigger pipeline_items_version");
  const set = (id: string, conversationId: string | null, createdAt: string, closedAt?: string) => ownerQuery(`update pipeline_items set conversation_id = $2, created_at = ${createdAt}, closed_at = ${closedAt ?? "closed_at"} where id = $1`, [id, conversationId]);
  await set(p1, c1, at(D1, "12:00:00"), at(D1, "13:00:00")); await set(p2, c2, at(D1, "12:30:00"), at(D1, "14:00:00")); await set(p3, c3, at(D2, "10:00:00")); await set(p4, null, at(D2, "10:30:00")); await set(p5, null, at(D2, "11:00:00"));
  await set(k1, c7, at(D2, "10:30:00"), at(D2, "11:30:00")); await set(k2, null, at(D2, "10:40:00")); await set(k3, null, at(D2, "10:00:00"), at(D2, "10:20:00"));
  await ownerQuery("alter table pipeline_items enable trigger pipeline_items_guard");
  await ownerQuery("alter table pipeline_items enable trigger pipeline_items_version");
  const [{ f, t }] = await q(`select to_char(${D1}, 'YYYY-MM-DD') f, to_char(${D2}, 'YYYY-MM-DD') t`);
  return { m, from: f as string, to: t as string, ids: { c1, c2, c3, c4, c5, c6, c7, p1, p2, p3, p4, p5, k1, k2, k3 } };
}

describe("@tahap-5 CCP 5.7 — angka laporan cocok dengan hitungan manual (≥ 3 metrik; di sini SEMUA metrik)", () => {
  it("pengelola (semua channel): percakapan baru, waktu respons pertama AI vs admin, eskalasi, lead per sumber, pipeline per status, konversi per sumber, alasan gagal, komplain", async () => {
    const w = await t5World();
    const { m, from, to } = await seedScenario(w);
    const r = (await m.get(`/api/v1/reports?from=${from}&to=${to}`)).body;
    expect(r.period).toEqual({ from, to });
    expect(r.includesDataWithoutChannel).toBe(true);
    // 1) Percakapan baru: hitungan manual → Admisi: kemarin 2 (C1,C2), hari ini 3 (C3,C4,C5); C6 hanya history ⇒ tidak dihitung. Hotline: hari ini 1 (C7). Total 6.
    expect(r.newConversations.total).toBe(6);
    const byDay = (name: string) => r.newConversations.rows.filter((x: { channelName: string }) => x.channelName === name).map((x: { day: string; count: number }) => [x.day, x.count]);
    expect(byDay("Admisi — contoh")).toEqual([[from, 2], [to, 3]]);
    expect(byDay("Hotline — contoh")).toEqual([[to, 1]]);
    // 2) Waktu respons pertama. Admin: C1=300 dtk, C3=1200 dtk, C7=60 dtk → median 300, p90 = 1200·0,… ⇒ percentile_cont: urut [60,300,1200] → median 300; p90 = 300 + 0,8·(1200−300) = 1020. AI: C2=20 dtk. Belum dibalas: C4 dan C5 (balasan GAGAL tidak dihitung).
    expect(r.firstResponse.admin).toEqual({ count: 3, medianSeconds: 300, p90Seconds: 1020 });
    expect(r.firstResponse.ai).toEqual({ count: 1, medianSeconds: 20, p90Seconds: 20 });
    expect(r.firstResponse.unanswered).toBe(2);
    // 3) Eskalasi: C2 (tim Tim Admisi), C3 & C4 (tanpa tim) = 3. Sampai admin membalas: C2 11:05→11:10 = 300; C3 09:10→09:20 = 600; C4 tidak dibalas → answered 2, median 450, p90 = 300 + 0,9·300 = 570.
    expect(r.escalations.total).toBe(3);
    expect(r.escalations.perTeam).toEqual([{ team: "Tanpa tim", count: 2 }, { team: "Tim Admisi", count: 1 }]);
    expect(r.escalations.toAdminReply).toEqual({ count: 3, answered: 2, medianSeconds: 450, p90Seconds: 570 });
    expect(r.escalations.perReason).toMatchObject({ available: false }); // jujur: alasan eskalasi belum dicatat (Tahap 4)
    // 4) Lead per sumber (percakapan baru): referral 1 (C1), tanpa referral 5.
    expect(r.leads).toEqual({ total: 6, perSource: [{ source: "referral", count: 1 }, { source: "tanpa_referral", count: 5 }] });
    // 5) Pipeline per status (data dibuat pada periode, tidak diarsipkan): Admisi: Lead Baru 2 (P4,P5 = Rp250.000), Tertarik 1 (Rp500.000), Closing 1 (Rp3.000.000), Gagal 1 (Rp1.000.000); Komplain: Diproses 1, Selesai 1, Ditutup 1.
    const row = (p: string, s: string) => r.pipeline.rows.find((x: { pipeline: string; status: string }) => x.pipeline === p && x.status === s);
    expect(row("Admisi", "Lead Baru")).toMatchObject({ count: 2, totalValueIdr: 250_000, category: "terbuka" });
    expect(row("Admisi", "Tertarik")).toMatchObject({ count: 1, totalValueIdr: 500_000 });
    expect(row("Admisi", "Closing")).toMatchObject({ count: 1, totalValueIdr: 3_000_000, category: "menang" });
    expect(row("Admisi", "Gagal")).toMatchObject({ count: 1, totalValueIdr: 1_000_000, category: "gagal" });
    for (const s of ["Diproses", "Selesai", "Ditutup tanpa penyelesaian"]) expect(row("Komplain Hotline", s)).toMatchObject({ count: 1, totalValueIdr: 0 });
    expect(r.pipeline.rows).toHaveLength(7);
    expect(r.pipeline.totalItems).toBe(8);
    expect(r.pipeline.totalValueIdr).toBe(4_750_000);
    // 6) Konversi Lead → Menang per sumber (pipeline umum): referral {P1 menang} 1/1; tanpa referral {P2 gagal, P3 terbuka} 0/2; tanpa chat {P4,P5 terbuka} 0/2.
    const cv = (s: string) => r.conversion.find((x: { source: string }) => x.source === s);
    expect(cv("referral")).toEqual({ source: "referral", total: 1, won: 1, lost: 0, open: 0, rate: 1 });
    expect(cv("tanpa_referral")).toEqual({ source: "tanpa_referral", total: 2, won: 0, lost: 1, open: 1, rate: 0 });
    expect(cv("tanpa_chat")).toEqual({ source: "tanpa_chat", total: 2, won: 0, lost: 0, open: 2, rate: 0 });
    // 7) Alasan gagal teratas: Admisi/"Harga tidak sesuai" 1; Komplain Hotline/"Peserta tidak merespons" 1.
    expect(r.topFailReasons).toEqual([{ pipeline: "Admisi", reason: "Harga tidak sesuai", count: 1 }, { pipeline: "Komplain Hotline", reason: "Peserta tidak merespons", count: 1 }]);
    // 8) Komplain: 3 data (Sertifikat 1, Pembayaran 1, tanpa kategori 1); terbuka 1, selesai 1, ditutup tanpa penyelesaian 1. Waktu penyelesaian: K1 3600 dtk, K3 1200 dtk → median 2400, rata-rata 2400, p90 = 1200 + 0,9·2400 = 3360.
    expect(r.complaints.total).toBe(3);
    expect(r.complaints.perCategory).toEqual([{ category: "Pembayaran", count: 1 }, { category: "Sertifikat", count: 1 }, { category: "Tanpa kategori", count: 1 }]);
    expect([r.complaints.open, r.complaints.resolved, r.complaints.closedWithoutResolution]).toEqual([1, 1, 1]);
    expect(r.complaints.resolutionTime).toEqual({ count: 2, medianSeconds: 2400, averageSeconds: 2400, p90Seconds: 3360 });
    // definisi metrik dibawa bersama hasil (dan didokumentasikan)
    expect(Object.keys(r.definitions)).toEqual(expect.arrayContaining(["percakapan_baru", "waktu_respons_pertama", "eskalasi", "lead_per_sumber", "pipeline_per_status", "konversi_lead_menang", "alasan_gagal_teratas", "komplain"]));
  });

  it("periode: hanya data dalam rentang tanggal Asia/Jakarta (inklusif) yang dihitung; periode yang salah ditolak; bawaan = 30 hari terakhir", async () => {
    const w = await t5World();
    const { m, from, to } = await seedScenario(w);
    const only1 = (await m.get(`/api/v1/reports?from=${from}&to=${from}`)).body; // hanya kemarin
    expect(only1.newConversations.total).toBe(2);
    expect(only1.pipeline.totalItems).toBe(2); // P1, P2
    expect(only1.firstResponse.admin.count).toBe(1);
    expect(only1.escalations.total).toBe(1);
    expect((await m.get(`/api/v1/reports?from=${to}&to=${from}`)).status).toBe(400);
    expect((await m.get("/api/v1/reports?from=2027-02-30&to=2027-03-01")).status).toBe(400);
    expect((await m.get("/api/v1/reports?from=2026-01-01&to=2027-12-31")).status).toBe(400); // > 366 hari
    const def = (await m.get("/api/v1/reports")).body;
    expect(def.newConversations.total).toBe(6);       // bawaan mencakup data uji (hari ini & kemarin)
    expect(def.period.to).toBe(to);
  });
});

describe("@tahap-5 CCP 5.6 — laporan mengikuti izin channel (0 kebocoran)", () => {
  it("admin per channel hanya melihat angka channel-nya; tidak ada data channel lain ataupun data tanpa channel; sama persis dengan pengelola yang menyaring ke channel itu", async () => {
    const w = await t5World();
    const { m, from, to } = await seedScenario(w);
    const a = await w.login(w.adminA), b = await w.login(w.adminB);
    const ra = (await a.get(`/api/v1/reports?from=${from}&to=${to}`)).body;
    expect(ra.channels.map((c: { name: string }) => c.name)).toEqual(["Admisi — contoh"]);
    expect(ra.includesDataWithoutChannel).toBe(false);
    expect(ra.newConversations.total).toBe(5);
    expect(ra.pipeline.totalItems).toBe(3 + 1);                          // P1–P4; tanpa P5 (tanpa channel) dan tanpa komplain Hotline
    expect(ra.pipeline.rows.some((x: { pipeline: string }) => x.pipeline === "Komplain Hotline")).toBe(false);
    expect(ra.complaints).toMatchObject({ total: 0, perCategory: [] });
    expect(ra.firstResponse.admin.count).toBe(2);                         // C1 dan C3; C7 (Hotline) tidak ikut
    expect(JSON.stringify(ra)).not.toContain("Hotline");
    const filtered = (await m.get(`/api/v1/reports?from=${from}&to=${to}&channelIds=${w.chA.id}`)).body;
    expect({ ...filtered, channels: undefined }).toEqual({ ...ra, channels: undefined });
    // admin Hotline: hanya komplain & C7
    const rb = (await b.get(`/api/v1/reports?from=${from}&to=${to}`)).body;
    expect(rb.newConversations.total).toBe(1);
    expect(rb.complaints.total).toBe(3);
    expect(rb.pipeline.rows.every((x: { pipeline: string }) => x.pipeline === "Komplain Hotline")).toBe(true);
    // meminta channel yang bukan miliknya → kosong, bukan galat, bukan data channel itu
    const probe = (await a.get(`/api/v1/reports?from=${from}&to=${to}&channelIds=${w.chB.id}`)).body;
    expect(probe.newConversations.total).toBe(0);
    expect(probe.pipeline.totalItems).toBe(0);
    expect(probe.channels).toEqual([]);
    // tanpa izin report.view → 403
    expect((await (await w.login(w.viewer)).get(`/api/v1/reports?from=${from}&to=${to}`)).status).toBe(403);
    // izin dicabut → berlaku segera; penolakan per pengguna pada channel mengeluarkannya dari angka
    await ownerQuery("insert into user_grants(user_id, permission, effect, scope_all, channel_ids) values($1,'report.view','deny',false,$2)", [w.adminA.id, [w.chA.id]]);
    expect((await (await w.login(w.adminA)).get(`/api/v1/reports?from=${from}&to=${to}`)).status).toBe(403);
  });
});

describe("@tahap-5 CCP 5.6 — ekspor CSV: izin khusus, cakupan channel, teraudit, tanpa isi chat", () => {
  const csvOf = async (c: Client, qs: string) => { const r = await c.request("GET", `/api/v1/reports/export?${qs}`); return r; };

  it("ekspor pipeline: hanya data channel yang berizin; audit mencatat dataset/periode/channel/jumlah baris (tanpa isi); tanpa isi chat, nama pelanggan, atau deskripsi", async () => {
    const w = await t5World();
    const { m, from, to, ids } = await seedScenario(w);
    await ownerQuery("update pipeline_items set description = 'DESKRIPSI-RAHASIA', version = version + 1 where id = $1", [ids.p1]); // versi ikut naik (penjaga TE018)
    const a = await w.login(w.adminA);
    const audit0 = await count("audit_log", "action = 'data.exported'");
    const res = await csvOf(a, `dataset=pipeline&from=${from}&to=${to}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain(`teone-pipeline-${from}_${to}.csv`);
    const text = typeof res.body === "string" ? res.body : "";
    const lines = text.trim().split("\r\n");
    expect(lines[0]).toBe("id,pipeline,status,kategori_status,judul,prioritas,tenggat,jam_tenggat,pic,channel,nilai_rp,alasan_gagal,kategori_keluhan,terkait_chat,sumber_lead,dibuat,ditutup,diarsipkan");
    expect(lines).toHaveLength(1 + 4);                                    // P1–P4 saja
    for (const forbidden of ["P5 tanpa channel", "K1", "K2", "K3", "DESKRIPSI-RAHASIA", "Kontak Uji", "isi sintetis", "1555"]) expect(text, forbidden).not.toContain(forbidden);
    expect(res.headers.get("x-export-rows")).toBe("4");
    // teraudit: dataset, periode, channel, jumlah baris — tanpa isi
    const [row] = await q("select actor_label, metadata from audit_log where action = 'data.exported' order by id desc limit 1");
    expect(await count("audit_log", "action = 'data.exported'")).toBe(audit0 + 1);
    expect(row.actor_label).toBe(w.adminA.email);
    expect(row.metadata).toMatchObject({ dataset: "pipeline", from, to, rows: 4, channelIds: [w.chA.id], includesDataWithoutChannel: false, includesChatContent: false });
    expect(JSON.stringify(row.metadata)).not.toContain("P1");
    // pengelola (semua channel) mendapat data tanpa channel + komplain
    const all = await csvOf(m, `dataset=pipeline&from=${from}&to=${to}`);
    expect((all.body as string).trim().split("\r\n")).toHaveLength(1 + 8);
    // meminta channel lain → 0 baris, tetap teraudit dengan channelIds kosong
    const none = await csvOf(a, `dataset=pipeline&from=${from}&to=${to}&channelIds=${w.chB.id}`);
    expect((none.body as string).trim().split("\r\n")).toHaveLength(1);
    expect((await q("select metadata from audit_log where action = 'data.exported' order by id desc limit 1"))[0].metadata).toMatchObject({ rows: 0, channelIds: [] });
  });

  it("izin khusus data.export: tanpa izin ⇒ 403 dan TIDAK ada audit/ data; izin lihat saja tidak cukup, begitu pula izin ekspor saja", async () => {
    const w = await t5World();
    const { from, to } = await seedScenario(w);
    const a = await w.login(w.adminA);
    const audit0 = await count("audit_log", "action = 'data.exported'");
    await ownerQuery("delete from role_grants where role_id = $1 and permission = 'data.export'", [w.roleA5.id]);
    const r1 = await csvOf(await w.login(w.adminA), `dataset=pipeline&from=${from}&to=${to}`);
    expect(r1.status).toBe(403);
    expect(typeof r1.body === "string" ? r1.body : JSON.stringify(r1.body)).not.toContain("P1");
    expect((await csvOf(await w.login(w.viewer), `dataset=percakapan&from=${from}&to=${to}`)).status).toBe(403);
    // izin ekspor tetapi tanpa izin lihat dataset itu (pipeline.view dicabut) ⇒ ditolak
    await ownerQuery("insert into role_grants(role_id, permission, scope_all, channel_ids) values($1,'data.export',false,$2)", [w.roleA5.id, [w.chA.id]]);
    await ownerQuery("delete from role_grants where role_id = $1 and permission = 'pipeline.view'", [w.roleA5.id]);
    expect((await csvOf(await w.login(w.adminA), `dataset=pipeline&from=${from}&to=${to}`)).status).toBe(403);
    expect((await csvOf(await w.login(w.adminA), `dataset=percakapan&from=${from}&to=${to}`)).status).toBe(200); // chat.view + data.export ⇒ boleh
    expect(await count("audit_log", "action = 'data.exported'")).toBe(audit0 + 1);
    expect((await csvOf(a, `dataset=tidak-ada&from=${from}&to=${to}`)).status).toBeGreaterThanOrEqual(400);
  });

  it("ekspor percakapan: hanya metadata (tanpa nama, nomor, atau isi pesan); label hanya bila boleh dilihat; ekspor ringkasan memuat angka laporan", async () => {
    const w = await t5World();
    const { m, from, to, ids } = await seedScenario(w);
    const lbl = (await m.post("/api/v1/labels", { name: "Tertarik" })).body.id;
    await m.post(`/api/v1/conversations/${ids.c1}/labels`, { labelId: lbl });
    const a = await w.login(w.adminA);
    const res = await csvOf(a, `dataset=percakapan&from=${from}&to=${to}`);
    const text = res.body as string;
    const lines = text.trim().split("\r\n");
    expect(lines[0]).toBe("id_percakapan,channel,dibuat,status_ai,dieskalasi,sumber_lead,label,waktu_respons_pertama_detik,punya_data_pipeline");
    expect(lines).toHaveLength(1 + 5);                                    // C1–C5 (C6 hanya history; C7 channel lain)
    for (const forbidden of ["Kontak Uji", "isi sintetis", "1555"]) expect(text, forbidden).not.toContain(forbidden);
    const c1 = lines.find((l) => l.startsWith(ids.c1))!;
    expect(c1).toContain(",referral,Tertarik,300,true");                  // label + respons pertama 300 dtk + punya data pipeline
    expect(lines.find((l) => l.startsWith(ids.c4))!).toMatch(/,tanpa_referral,,,false$/);   // tidak dibalas ⇒ kosong
    // tanpa label.view pada channel: kolom label kosong
    await ownerQuery("delete from role_grants where role_id = $1 and permission = 'label.view'", [w.roleA5.id]);
    const noLabel = (await csvOf(await w.login(w.adminA), `dataset=percakapan&from=${from}&to=${to}`)).body as string;
    expect(noLabel).not.toContain("Tertarik");
    // ringkasan
    const sum = (await csvOf(m, `dataset=ringkasan&from=${from}&to=${to}`)).body as string;
    expect(sum.split("\r\n")[0]).toBe("metrik,rincian,nilai");
    expect(sum).toContain("percakapan_baru,total,6");
    expect(sum).toContain("respons_pertama_admin,median_detik,300");
    expect(sum).toContain("komplain_waktu_penyelesaian,median_detik,2400");
  });
});

describe("@tahap-5 ekspor CSV: pelindung injeksi rumus dan kutip standar", () => {
  it("sel yang diawali = + - @ diberi apostrof; koma/kutip/baris baru dikutip RFC 4180; nilai null kosong", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell("+62812")).toBe("'+62812");
    expect(csvCell("-1+1")).toBe("'-1+1");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\tcmd")).toBe("'\tcmd");
    expect(csvCell("biasa")).toBe("biasa");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell("baris1\nbaris2")).toBe('"baris1\nbaris2"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(0)).toBe("0");
    expect(csvCell(false)).toBe("false");
    expect(toCsv(["a", "b"], [[1, "=x"], [null, "y,z"]])).toBe("a,b\r\n1,'=x\r\n,\"y,z\"\r\n");
  });

  it("judul data berisi rumus muncul ter-escape di berkas ekspor", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    await m.post("/api/v1/pipeline-defaults");
    const adm = ((await m.get("/api/v1/pipelines")).body.items as { id: string; name: string }[]).find((p) => p.name === "Admisi")!;
    const r = await m.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "=HYPERLINK(\"http://jahat\",\"klik\")", channelId: w.chA.id });
    expect(r.status).toBe(201);
    const [{ f, t }] = await q("select to_char((now() at time zone 'Asia/Jakarta')::date - 1, 'YYYY-MM-DD') f, to_char((now() at time zone 'Asia/Jakarta')::date, 'YYYY-MM-DD') t");
    const csv = (await m.request("GET", `/api/v1/reports/export?dataset=pipeline&from=${f}&to=${t}`)).body as string;
    expect(csv).toContain(`"'=HYPERLINK(""http://jahat"",""klik"")"`);
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});
