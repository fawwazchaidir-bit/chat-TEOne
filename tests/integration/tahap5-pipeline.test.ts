/**
 * Tahap 5 — Pipeline (prompt §11–§18, §25 "Pipeline"; CCP 5.4 konflik edit terdeteksi, CCP 5.5 relasi pipeline–chat utuh). SIMULASI (database nyata). Data SINTETIS.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { ownerQuery, resetDb } from "../helpers/db";
import { CUSTOMER2, PHONE_HOT, convId, inbound } from "../helpers/inbox";
import { makeRole, makeUser, type Client } from "../helpers/fixtures";
import { count, q, t5World } from "../helpers/tahap5";

afterAll(closeDb);
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); });

type Def = { id: string; name: string; statuses: { id: string; name: string; category: string }[]; failReasons: { id: string; name: string }[]; complaintCategories: { id: string; name: string }[] };
async function defaults(m: Client) {
  expect((await m.post("/api/v1/pipeline-defaults")).status).toBe(200);
  const items = (await m.get("/api/v1/pipelines")).body.items as Def[];
  const by = (n: string) => items.find((p) => p.name === n) as Def;
  return { adm: by("Admisi"), kem: by("Kemitraan"), kom: by("Komplain Hotline") };
}
const sid = (p: Def, name: string) => (p.statuses.find((s) => s.name === name) as { id: string }).id;
const mk = async (c: Client, body: Record<string, unknown>) => { const r = await c.post("/api/v1/pipeline-items", body); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body.item as Item; };
type Item = { id: string; version: number; statusName: string; statusCategory: string; title: string; channelId: string | null; dueDate: string | null; dueTime: string | null; overdue: boolean; assigneeId: string | null; assigneeName: string | null; valueIdr: number | null; failReason: string | null; chat: { linked: boolean; accessible: boolean; conversationId: string | null; contactName: string | null }; leadSource: string | null; archivedAt: string | null; priority: string };

describe("@tahap-5 pipeline: definisi (D-11 ASUMSI) — tiga pipeline, status berkategori, alasan gagal, kategori keluhan", () => {
  it("tiga pipeline default dengan status dan kategori sesuai D-11; kategori keluhan D-23 hanya di Komplain; idempoten; hanya pengelola (semua channel) dan teraudit", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    expect((await a.post("/api/v1/pipeline-defaults")).status).toBe(403);    // admin per channel tidak boleh mengelola definisi GLOBAL
    expect((await a.get("/api/v1/pipelines")).body.items).toEqual([]);       // belum ada: tidak ada data yang dibuat diam-diam
    const audit0 = await count("audit_log", "action = 'pipeline.created'");
    const { adm, kem, kom } = await defaults(m);
    expect(adm.statuses.map((s) => [s.name, s.category])).toEqual([["Lead Baru", "terbuka"], ["Tertarik", "terbuka"], ["Penawaran Dikirim", "terbuka"], ["Menunggu Bayar", "terbuka"], ["Closing", "menang"], ["Gagal", "gagal"]]);
    expect(kem.statuses.map((s) => [s.name, s.category])).toEqual([["Lead", "terbuka"], ["Kebutuhan Digali", "terbuka"], ["Proposal", "terbuka"], ["Negosiasi", "terbuka"], ["Deal", "menang"], ["Gagal", "gagal"]]);
    expect(kom.statuses.map((s) => [s.name, s.category])).toEqual([["Baru", "terbuka"], ["Diproses", "terbuka"], ["Menunggu Peserta", "terbuka"], ["Selesai", "menang"], ["Ditutup tanpa penyelesaian", "gagal"]]);
    expect(kom.complaintCategories.map((c) => c.name)).toEqual(["Teknis kelas", "Materi", "Sertifikat", "Pembayaran", "Trainer", "Lainnya"]);
    expect(adm.complaintCategories).toEqual([]);
    expect(adm.failReasons.length).toBeGreaterThan(0);
    expect(await count("audit_log", "action = 'pipeline.created'")).toBe(audit0 + 3);
    // idempoten
    expect((await m.post("/api/v1/pipeline-defaults")).body.created).toEqual([]);
    expect(await count("pipelines")).toBe(3);
    // admin per channel boleh MELIHAT definisi (untuk memilih status), tanpa jumlah per status
    const seen = (await a.get("/api/v1/pipelines")).body.items as { statuses: { items?: number }[] }[];
    expect(seen).toHaveLength(3);
    expect(seen[0]!.statuses[0]!.items).toBeUndefined();
    expect((await w.login(w.viewer).then((c) => c.get("/api/v1/pipelines"))).status).toBe(403);
  });

  it("pipeline kustom + status/kategori dapat diatur; kategori status dan arsip dikunci selama ada data aktif; status Terbuka terakhir dilindungi; alasan gagal terakhir dilindungi", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    expect((await m.post("/api/v1/pipelines", { name: "Tanpa terbuka", statuses: [{ name: "Menang", category: "menang" }] })).status).toBe(400);
    expect((await m.post("/api/v1/pipelines", { name: "Gagal tanpa alasan", statuses: [{ name: "Baru", category: "terbuka" }, { name: "Gagal", category: "gagal" }] })).status).toBe(400);
    expect((await m.post("/api/v1/pipelines", { name: "Kembar", statuses: [{ name: "A", category: "terbuka" }, { name: "a", category: "menang" }] })).status).toBe(400);
    expect((await m.post("/api/v1/pipelines", { name: "Umum", statuses: [{ name: "Baru", category: "terbuka" }], complaintCategories: ["X"] })).status).toBe(400); // kategori keluhan hanya komplain
    const created = await m.post("/api/v1/pipelines", { name: "Pelatihan In-house", statuses: [{ name: "Baru", category: "terbuka" }, { name: "Lanjut", category: "terbuka" }, { name: "Menang", category: "menang" }, { name: "Batal", category: "gagal" }], failReasons: ["Tidak jadi"] });
    expect(created.status).toBe(201);
    expect((await m.post("/api/v1/pipelines", { name: "pelatihan in-house", statuses: [{ name: "Baru", category: "terbuka" }] })).status).toBe(409);
    const p = ((await m.get("/api/v1/pipelines")).body.items as Def[]).find((x) => x.name === "Pelatihan In-house") as Def;
    const baru = sid(p, "Baru"), lanjut = sid(p, "Lanjut"), batal = sid(p, "Batal");
    // data aktif pada 'Baru' → kategori & arsip dikunci
    await m.post("/api/v1/pipeline-items", { pipelineId: p.id, title: "Satu", channelId: w.chA.id });
    expect((await m.patch(`/api/v1/pipeline-statuses/${baru}`, { category: "menang" })).body.error.code).toBe("STATUS_IN_USE");
    expect((await m.patch(`/api/v1/pipeline-statuses/${baru}`, { archived: true })).body.error.code).toBe("STATUS_IN_USE");
    expect((await m.patch(`/api/v1/pipeline-statuses/${baru}`, { name: "Lead baru" })).body.changed).toBe(true); // ganti nama bebas
    // status tanpa data dapat diarsipkan; Terbuka aktif TERAKHIR dilindungi
    expect((await m.patch(`/api/v1/pipeline-statuses/${lanjut}`, { archived: true })).body.changed).toBe(true);
    await m.post(`/api/v1/pipelines/${p.id}/statuses`, { name: "Cadangan", category: "gagal" });
    const items = await m.get(`/api/v1/pipeline-items?pipelineId=${p.id}`);
    await m.patch(`/api/v1/pipeline-items/${items.body.items[0].id}`, { expectedVersion: 1, statusId: sid(p, "Menang") }); // pindahkan data → 'Lead baru' kosong
    expect((await m.patch(`/api/v1/pipeline-statuses/${baru}`, { archived: true })).body.error.code).toBe("LAST_OPEN_STATUS");
    // alasan gagal terakhir dilindungi selama masih ada status Gagal aktif
    const reason = p.failReasons[0]!.id;
    expect((await m.patch(`/api/v1/pipeline-options/${reason}`, { archived: true })).body.error.code).toBe("LAST_FAIL_REASON");
    expect((await m.post(`/api/v1/pipelines/${p.id}/options`, { kind: "alasan_gagal", name: "Lain-lain" })).status).toBe(201);
    expect((await m.patch(`/api/v1/pipeline-options/${reason}`, { archived: true })).body.changed).toBe(true);
    expect((await m.post(`/api/v1/pipelines/${p.id}/options`, { kind: "kategori_keluhan", name: "X" })).status).toBe(400); // bukan pipeline komplain
    expect(batal).toBeTruthy();
    // arsip pipeline: data baru ditolak, data lama tetap
    expect((await m.patch(`/api/v1/pipelines/${p.id}`, { archived: true })).body.changed).toBe(true);
    expect((await m.post("/api/v1/pipeline-items", { pipelineId: p.id, title: "Dua" })).body.error.code).toBe("PIPELINE_ARCHIVED");
    expect((await m.get(`/api/v1/pipeline-items?pipelineId=${p.id}`)).body.total).toBe(1);
  });
});

describe("@tahap-5 pipeline: kolom, alasan gagal wajib, tenggat, PIC, nilai", () => {
  it("buat data dengan tujuh kolom + nilai/sumber lead; status awal = status Terbuka pertama; riwayat 'dibuat'; tanpa chat ditandai jelas", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const { adm } = await defaults(m);
    const it1 = await mk(a, { pipelineId: adm.id, title: "Prospek Demi Chef", description: "Minta brosur", priority: "tinggi", dueDate: "2027-01-20", assigneeId: w.adminA2.id, valueIdr: 3_500_000, channelId: w.chA.id });
    expect(it1).toMatchObject({ statusName: "Lead Baru", statusCategory: "terbuka", priority: "tinggi", dueDate: "2027-01-20", dueTime: null, assigneeName: "Admin Admisi 2", valueIdr: 3_500_000, version: 1, channelId: w.chA.id, leadSource: null });
    expect(it1.chat).toEqual({ linked: false, accessible: false, conversationId: null, contactName: null }); // data tanpa chat ditandai jelas
    // judul wajib; status wajib milik pipeline; prioritas dikenal
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "   ", channelId: w.chA.id })).status).toBe(400);
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "X", priority: "kritis", channelId: w.chA.id })).status).toBe(400);
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "X", valueIdr: -1, channelId: w.chA.id })).status).toBe(400);
    const other = await defaults(m);
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "X", statusId: sid(other.kem, "Lead"), channelId: w.chA.id })).body.error.code).toBe("STATUS_INVALID");
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: "bukan-uuid", title: "X" })).status).toBe(400);
    const h = (await a.get(`/api/v1/pipeline-items/${it1.id}/history`)).body.items;
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ action: "dibuat", version: 1, actor: "Admin Admisi" });
    expect(await count("audit_log", "action = 'pipeline_item.created' and object_id = $1", [it1.id])).toBe(1);
  });

  it("alasan gagal WAJIB saat status berkategori Gagal (buat dan ubah); keluar dari Gagal membersihkannya; alasan harus aktif dan milik pipeline itu", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const { adm, kem } = await defaults(m);
    const base = await mk(a, { pipelineId: adm.id, title: "Calon", channelId: w.chA.id });
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "Langsung gagal", statusId: sid(adm, "Gagal"), channelId: w.chA.id })).body.error.code).toBe("FAIL_REASON_REQUIRED");
    const bad = await a.patch(`/api/v1/pipeline-items/${base.id}`, { expectedVersion: 1, statusId: sid(adm, "Gagal") });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("FAIL_REASON_REQUIRED");
    expect((await a.get(`/api/v1/pipeline-items/${base.id}`)).body.item.version).toBe(1); // tidak ada perubahan setengah jalan
    expect((await a.patch(`/api/v1/pipeline-items/${base.id}`, { expectedVersion: 1, statusId: sid(adm, "Gagal"), failReasonId: kem.failReasons[0]!.id })).body.error.code).toBe("OPTION_INVALID"); // alasan pipeline lain
    const ok = await a.patch(`/api/v1/pipeline-items/${base.id}`, { expectedVersion: 1, statusId: sid(adm, "Gagal"), failReasonId: adm.failReasons[0]!.id });
    expect(ok.status).toBe(200);
    expect(ok.body.item).toMatchObject({ statusName: "Gagal", statusCategory: "gagal", failReason: adm.failReasons[0]!.name, version: 2 });
    expect((await q("select closed_at from pipeline_items where id = $1", [base.id]))[0].closed_at).not.toBeNull(); // dihitung database
    // alasan gagal yang diarsipkan tidak dapat dipilih baru
    await m.post(`/api/v1/pipelines/${adm.id}/options`, { kind: "alasan_gagal", name: "Cadangan" });
    await m.patch(`/api/v1/pipeline-options/${adm.failReasons[1]!.id}`, { archived: true });
    const c2 = await mk(a, { pipelineId: adm.id, title: "Calon 2", channelId: w.chA.id });
    expect((await a.patch(`/api/v1/pipeline-items/${c2.id}`, { expectedVersion: 1, statusId: sid(adm, "Gagal"), failReasonId: adm.failReasons[1]!.id })).body.error.code).toBe("OPTION_ARCHIVED");
    // kembali ke Terbuka → alasan gagal dibersihkan & closed_at dikosongkan
    const back = await a.patch(`/api/v1/pipeline-items/${base.id}`, { expectedVersion: 2, statusId: sid(adm, "Tertarik") });
    expect(back.body.item).toMatchObject({ statusName: "Tertarik", failReason: null, version: 3 });
    expect((await q("select closed_at, fail_reason_id from pipeline_items where id = $1", [base.id]))[0]).toEqual({ closed_at: null, fail_reason_id: null });
  });

  it("tenggat: tanggal tanpa waktu tidak berubah makna; jam opsional (WIB); jam tanpa tanggal diabaikan; kosong ditandai; terlambat dihitung di Asia/Jakarta", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const { adm } = await defaults(m);
    const dateOnly = await mk(a, { pipelineId: adm.id, title: "Tanggal saja", dueDate: "2027-03-31", channelId: w.chA.id });
    expect(dateOnly).toMatchObject({ dueDate: "2027-03-31", dueTime: null });
    const withTime = await mk(a, { pipelineId: adm.id, title: "Dengan jam", dueDate: "2027-03-31", dueTime: "09:30", channelId: w.chA.id });
    expect(withTime).toMatchObject({ dueDate: "2027-03-31", dueTime: "09:30" });
    const timeOnly = await mk(a, { pipelineId: adm.id, title: "Jam tanpa tanggal", dueTime: "09:30", channelId: w.chA.id });
    expect(timeOnly).toMatchObject({ dueDate: null, dueTime: null }); // tidak ada tanggal ⇒ tidak ada jam
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "x", dueDate: "2027-02-30", channelId: w.chA.id })).status).toBe(400); // tanggal tidak ada
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "x", dueDate: "31-03-2027", channelId: w.chA.id })).status).toBe(400);
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "x", dueDate: "2027-03-31", dueTime: "24:00", channelId: w.chA.id })).status).toBe(400);
    // makna tanggal tidak bergeser setelah dibaca-ulang, diurutkan, dan disaring
    const got = (await a.get(`/api/v1/pipeline-items/${dateOnly.id}`)).body.item;
    expect(got.dueDate).toBe("2027-03-31");
    // terlambat: kemarin (Jakarta) → terlambat; hari ini tanpa jam → belum; item gagal/menang tidak ditandai terlambat; tanpa tenggat → tidak
    const [d] = await q("select (now() at time zone 'Asia/Jakarta')::date - 1 as y, (now() at time zone 'Asia/Jakarta')::date as t, (now() at time zone 'Asia/Jakarta')::date + 3 as n");
    const ymd = (v: Date) => `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
    const yday = ymd(d.y), today = ymd(d.t), soon = ymd(d.n);
    const late = await mk(a, { pipelineId: adm.id, title: "Telat", dueDate: yday, channelId: w.chA.id });
    const todayItem = await mk(a, { pipelineId: adm.id, title: "Hari ini", dueDate: today, channelId: w.chA.id });
    const soonItem = await mk(a, { pipelineId: adm.id, title: "Segera", dueDate: soon, channelId: w.chA.id });
    expect([late.overdue, todayItem.overdue, soonItem.overdue, timeOnly.overdue]).toEqual([true, false, false, false]);
    const f = async (qs: string) => ((await a.get(`/api/v1/pipeline-items?${qs}`)).body.items as Item[]).map((i) => i.title).sort();
    expect(await f("due=lewat")).toEqual(["Telat"]);
    expect(await f("due=hari_ini")).toEqual(["Hari ini"]);
    expect(await f("due=7_hari")).toEqual(["Hari ini", "Segera"]);
    expect(await f("due=kosong")).toEqual(["Jam tanpa tanggal"]);
    expect(await f(`dueFrom=2027-03-31&dueTo=2027-03-31`)).toEqual(["Dengan jam", "Tanggal saja"]);
    await a.patch(`/api/v1/pipeline-items/${late.id}`, { expectedVersion: 1, statusId: sid(adm, "Closing") });
    expect((await a.get(`/api/v1/pipeline-items/${late.id}`)).body.item.overdue).toBe(false); // sudah Menang
    // ubah tenggat: kosongkan tanggal ⇒ jam ikut hilang
    const cleared = await a.patch(`/api/v1/pipeline-items/${withTime.id}`, { expectedVersion: 1, dueDate: null });
    expect(cleared.body.item).toMatchObject({ dueDate: null, dueTime: null });
  });

  it("PIC hanya pengguna AKTIF; riwayat PIC lama tetap dapat diperiksa; PIC pipeline berbeda dari PIC chat; nilai Rp tidak negatif dan mendukung angka besar", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const { adm } = await defaults(m);
    const off = await makeUser({ name: "Non Aktif", status: "disabled" });
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "X", assigneeId: off.id, channelId: w.chA.id })).body.error.code).toBe("ASSIGNEE_INVALID");
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "X", assigneeId: "bukan-uuid", channelId: w.chA.id })).status).toBe(400);
    const it1 = await mk(a, { pipelineId: adm.id, title: "PIC", assigneeId: w.adminA.id, valueIdr: 9_000_000_000, channelId: w.chA.id });
    expect(it1.valueIdr).toBe(9_000_000_000);
    await a.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: 1, assigneeId: w.adminA2.id });
    await a.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: 2, assigneeId: null });
    expect((await a.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: 3, assigneeId: off.id })).body.error.code).toBe("ASSIGNEE_INVALID");
    expect((await a.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: 3, valueIdr: -5 })).status).toBe(400);
    const h = (await a.get(`/api/v1/pipeline-items/${it1.id}/history`)).body.items as { action: string; changes: { pic?: { from: { name: string } | null; to: { name: string } | null } } }[];
    const pics = h.filter((x) => x.changes.pic).map((x) => [x.changes.pic!.from?.name ?? null, x.changes.pic!.to?.name ?? null]).reverse();
    expect(pics).toEqual([["Admin Admisi", "Admin Admisi 2"], ["Admin Admisi 2", null]]); // PIC lama tetap terbaca
    // PIC chat (conversations.assignee_id) terpisah dari PIC pipeline
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    await ownerQuery("update conversations set assignee_id = $2 where id = $1", [conv, w.adminA.id]);
    const fromChat = await a.post(`/api/v1/conversations/${conv}/pipeline-items`, { pipelineId: adm.id, title: "Dari chat", assigneeId: w.adminA2.id });
    expect(fromChat.body.item.assigneeId).toBe(w.adminA2.id);
    expect((await q("select assignee_id from conversations where id = $1", [conv]))[0].assignee_id).toBe(w.adminA.id);
  });
});

describe("@tahap-5 pipeline ↔ chat: buat dari chat, buka chat, CCP 5.5 relasi tidak hilang", () => {
  it("'Buat data pipeline' dari chat mengisi relasi percakapan + channel otomatis, sumber lead hanya-baca; chat dapat dibuka dari data; data tanpa chat ditandai", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const { adm } = await defaults(m);
    await inbound({ text: "halo", name: "Budi Peserta" });
    const conv = await convId(w.chA.id);
    await ownerQuery("insert into lead_sources(conversation_id, message_id, channel_id, source_type) select $1, id, channel_id, 'ad' from messages where conversation_id = $1 limit 1", [conv]);
    const r = await a.post(`/api/v1/conversations/${conv}/pipeline-items`, { pipelineId: adm.id, title: "Lead dari iklan" });
    expect(r.status).toBe(201);
    const it1 = r.body.item as Item;
    expect(it1.channelId).toBe(w.chA.id);
    expect(it1.leadSource).toBe("referral");
    expect(it1.chat).toEqual({ linked: true, accessible: true, conversationId: conv, contactName: "Budi Peserta" });
    expect((await q("select conversation_id, channel_id from pipeline_items where id = $1", [it1.id]))[0]).toEqual({ conversation_id: conv, channel_id: w.chA.id });
    // relasi memakai ID percakapan, bukan salinan nama pelanggan
    expect(JSON.stringify(await q("select * from pipeline_items where id = $1", [it1.id]))).not.toContain("Budi");
    // dari sisi chat: daftar data pipeline terkait
    expect((await a.get(`/api/v1/conversations/${conv}/pipeline-items`)).body.items.map((i: Item) => i.id)).toEqual([it1.id]);
    // izin: tanpa pipeline.create ⇒ 403; channel lain ⇒ 404; pelihat tanpa izin pipeline ⇒ 403
    expect((await (await w.login(w.viewer)).post(`/api/v1/conversations/${conv}/pipeline-items`, { pipelineId: adm.id, title: "x" })).status).toBe(403);
    expect((await (await w.login(w.adminB)).post(`/api/v1/conversations/${conv}/pipeline-items`, { pipelineId: adm.id, title: "x" })).status).toBe(404);
    expect(await count("pipeline_items")).toBe(1);
  });

  it("CCP 5.5 — relasi chat TIDAK hilang setelah perubahan status, PIC, prioritas, tenggat, nilai, arsip, pulih; endpoint ubah menolak bidang relasi; hanya PUT /chat yang mengubahnya", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const { adm } = await defaults(m);
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const it1 = (await a.post(`/api/v1/conversations/${conv}/pipeline-items`, { pipelineId: adm.id, title: "Relasi" })).body.item as Item;
    const rel = async () => (await q("select conversation_id, channel_id from pipeline_items where id = $1", [it1.id]))[0];
    const expected = { conversation_id: conv, channel_id: w.chA.id };
    let v = 1;
    const patch = async (b: Record<string, unknown>) => { const r = await a.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: v, ...b }); expect(r.status, JSON.stringify(r.body)).toBe(200); v = r.body.item.version; };
    await patch({ statusId: sid(adm, "Tertarik") }); expect(await rel()).toEqual(expected);
    await patch({ assigneeId: w.adminA2.id }); expect(await rel()).toEqual(expected);
    await patch({ assigneeId: null, priority: "sedang", dueDate: "2027-02-01", valueIdr: 1000 }); expect(await rel()).toEqual(expected);
    await patch({ statusId: sid(adm, "Gagal"), failReasonId: adm.failReasons[0]!.id }); expect(await rel()).toEqual(expected);
    await patch({ statusId: sid(adm, "Lead Baru") }); expect(await rel()).toEqual(expected);
    const ar = await a.post(`/api/v1/pipeline-items/${it1.id}/archive`, { expectedVersion: v, archived: true }); v = ar.body.item.version;
    expect(await rel()).toEqual(expected);
    const un = await a.post(`/api/v1/pipeline-items/${it1.id}/archive`, { expectedVersion: v, archived: false }); v = un.body.item.version;
    expect(await rel()).toEqual(expected);
    expect((await a.get(`/api/v1/pipeline-items/${it1.id}`)).body.item.chat).toMatchObject({ linked: true, accessible: true, conversationId: conv });
    // PATCH tidak menerima bidang relasi (skema ketat) — tidak ada jalan diam-diam untuk mengosongkannya
    for (const bad of [{ conversationId: null }, { conversationId: conv }, { channelId: w.chB.id }]) {
      expect((await a.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: v, ...bad })).status).toBe(400);
    }
    expect(await rel()).toEqual(expected);
    // melepas chat: eksplisit, tercatat; channel data tetap (izin tidak melonggar)
    const un2 = await a.put(`/api/v1/pipeline-items/${it1.id}/chat`, { expectedVersion: v, conversationId: null });
    expect(un2.body.item.chat).toEqual({ linked: false, accessible: false, conversationId: null, contactName: null });
    expect(await rel()).toEqual({ conversation_id: null, channel_id: w.chA.id });
    const relink = await a.put(`/api/v1/pipeline-items/${it1.id}/chat`, { expectedVersion: un2.body.item.version, conversationId: conv });
    expect(relink.body.item.chat.conversationId).toBe(conv);
    // mengaitkan chat di channel LAIN ditolak (data tetap utuh)
    await inbound({ phone: PHONE_HOT, from: CUSTOMER2, text: "hotline" });
    const other = await convId(w.chB.id, CUSTOMER2);
    const mis = await m.put(`/api/v1/pipeline-items/${it1.id}/chat`, { expectedVersion: relink.body.item.version, conversationId: other });
    expect(mis.status).toBe(409);
    expect(mis.body.error.code).toBe("CHANNEL_MISMATCH");
    expect((await q("select conversation_id from pipeline_items where id = $1", [it1.id]))[0].conversation_id).toBe(conv);
    const hist = (await a.get(`/api/v1/pipeline-items/${it1.id}/history`)).body.items as { action: string }[];
    expect(hist.filter((h) => h.action === "relasi_chat")).toHaveLength(2);
  });
});

describe("@tahap-5 CCP 5.4 — pembaruan bersamaan: konflik terdeteksi, tidak ada penimpaan diam-diam", () => {
  it("dua admin mengubah data yang sama: yang kedua menerima 409 VERSION_CONFLICT + data terbaru + siapa yang mengubah; perubahan pertama utuh", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a1 = await w.login(w.adminA), a2 = await w.login(w.adminA2);
    const { adm } = await defaults(m);
    const it1 = await mk(a1, { pipelineId: adm.id, title: "Rebutan", channelId: w.chA.id });
    // keduanya membuka versi 1
    const first = await a1.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: 1, priority: "tinggi", statusId: sid(adm, "Tertarik") });
    expect(first.status).toBe(200);
    const second = await a2.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: 1, priority: "rendah", valueIdr: 5 });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("VERSION_CONFLICT");
    expect(second.body.error.details).toMatchObject({ currentVersion: 2, yourVersion: 1, updatedBy: "Admin Admisi", current: { priority: "tinggi", statusName: "Tertarik", version: 2 } });
    const now = (await a2.get(`/api/v1/pipeline-items/${it1.id}`)).body.item;
    expect(now).toMatchObject({ priority: "tinggi", statusName: "Tertarik", valueIdr: null, version: 2 }); // perubahan pertama utuh; yang kedua TIDAK tersimpan sebagian
    // setelah memuat ulang, perubahan kedua berhasil
    expect((await a2.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: 2, valueIdr: 5 })).status).toBe(200);
    // arsip dan relasi chat juga memeriksa versi
    expect((await a1.post(`/api/v1/pipeline-items/${it1.id}/archive`, { expectedVersion: 2, archived: true })).body.error.code).toBe("VERSION_CONFLICT");
    expect((await a1.put(`/api/v1/pipeline-items/${it1.id}/chat`, { expectedVersion: 2, conversationId: null })).body.error.code).toBe("VERSION_CONFLICT");
    // expectedVersion wajib
    expect((await a1.patch(`/api/v1/pipeline-items/${it1.id}`, { priority: "rendah" })).status).toBe(400);
  });

  it("balapan sungguhan: dua perubahan serentak dengan versi sama ⇒ tepat SATU berhasil; versi database naik 1; lapis database menolak UPDATE tanpa kenaikan versi (TE018)", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr), a1 = await w.login(w.adminA), a2 = await w.login(w.adminA2);
    const { adm } = await defaults(m);
    const it1 = await mk(a1, { pipelineId: adm.id, title: "Balapan", channelId: w.chA.id });
    for (let round = 0; round < 5; round++) {
      const v = (await a1.get(`/api/v1/pipeline-items/${it1.id}`)).body.item.version;
      const [r1, r2] = await Promise.all([
        a1.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: v, valueIdr: 100 + round }),
        a2.patch(`/api/v1/pipeline-items/${it1.id}`, { expectedVersion: v, valueIdr: 900 + round }),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      expect((await q("select version from pipeline_items where id = $1", [it1.id]))[0].version).toBe(v + 1);
    }
    await expect(ownerQuery("update pipeline_items set title = 'curang' where id = $1", [it1.id])).rejects.toMatchObject({ code: "TE018" });
    await expect(ownerQuery("update pipeline_items set title = 'curang', version = version + 2 where id = $1", [it1.id])).rejects.toMatchObject({ code: "TE018" });
  });
});

describe("@tahap-5 pipeline: izin dan TIDAK ada kebocoran chat (prompt §17; berlaku pada daftar, pencarian, jumlah, dan API)", () => {
  async function leakWorld() {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const { adm, kom } = await defaults(m);
    await inbound({ text: "rahasia: nomor kartu saya", name: "Rahasia Pelanggan" });
    const conv = await convId(w.chA.id);
    const withChat = (await m.post(`/api/v1/conversations/${conv}/pipeline-items`, { pipelineId: adm.id, title: "Lead A", description: "tindak lanjut hari ini" })).body.item as Item;
    const noChat = await mk(m, { pipelineId: adm.id, title: "Lead tanpa chat", channelId: w.chA.id });
    const global = await mk(m, { pipelineId: adm.id, title: "Data tanpa channel" });
    await inbound({ phone: PHONE_HOT, from: CUSTOMER2, text: "keluhan sertifikat", name: "Citra Hotline" });
    const convB = await convId(w.chB.id, CUSTOMER2);
    const komplain = (await m.post(`/api/v1/conversations/${convB}/pipeline-items`, { pipelineId: kom.id, title: "Sertifikat belum terbit" })).body.item as Item;
    // pengguna yang boleh melihat pipeline Admisi TETAPI tidak berizin chat di channel Admisi
    const roleP = await makeRole("Pipeline saja (uji)", [{ permission: "pipeline.view", channelIds: [w.chA.id] }, { permission: "pipeline.update", channelIds: [w.chA.id] }]);
    const pOnly = await makeUser({ roleIds: [roleP.id], name: "Pipeline Saja" });
    return { w, m, adm, kom, conv, convB, withChat, noChat, global, komplain, pOnly: await w.login(pOnly) };
  }

  it("pengguna dengan pipeline.view tanpa izin chat melihat data pipeline-nya TANPA ID percakapan, nama pelanggan, atau isi/ringkasan pesan — di daftar, detail, pencarian, riwayat, dan jumlah", async () => {
    const { withChat, pOnly, m, conv } = await leakWorld();
    const list = await pOnly.get("/api/v1/pipeline-items");
    expect(list.body.total).toBe(2);                                       // 'Lead A' + 'Lead tanpa chat' (channel Admisi); bukan data tanpa channel/Hotline
    const row = (list.body.items as Item[]).find((i) => i.id === withChat.id) as Item;
    expect(row.chat).toEqual({ linked: true, accessible: false, conversationId: null, contactName: null });
    const raw = JSON.stringify([list.body, (await pOnly.get(`/api/v1/pipeline-items/${withChat.id}`)).body, (await pOnly.get(`/api/v1/pipeline-items/${withChat.id}/history`)).body]);
    for (const s of ["Rahasia Pelanggan", "nomor kartu", conv, "15550001001"]) expect(raw, s).not.toContain(s);
    // pencarian: hanya judul/deskripsi data itu sendiri — nama pelanggan/isi chat tidak dapat dipakai untuk "menggali"
    expect((await pOnly.get("/api/v1/pipeline-items?q=Rahasia")).body).toMatchObject({ total: 0, items: [] });
    expect((await pOnly.get("/api/v1/pipeline-items?q=kartu")).body.total).toBe(0);
    expect((await pOnly.get("/api/v1/pipeline-items?q=tindak%20lanjut")).body.total).toBe(1);
    // jumlah mengikuti kondisi yang sama dengan daftar
    expect((await pOnly.get("/api/v1/pipeline-items?hasChat=ya")).body.total).toBe(1);
    // endpoint chat tetap tertutup
    expect((await pOnly.get(`/api/v1/conversations/${conv}`)).status).toBe(404);              // kontrak inbox: di luar akses ⇒ 404 (keberadaan tidak dibocorkan)
    expect((await pOnly.get(`/api/v1/conversations/${conv}/pipeline-items`)).status).toBe(404);
    expect((await pOnly.get(`/api/v1/conversations/${conv}/labels`)).status).toBe(404);
    // pembanding: pengelola melihat identitas penuh
    expect(((await m.get(`/api/v1/pipeline-items/${withChat.id}`)).body.item as Item).chat).toMatchObject({ accessible: true, conversationId: conv, contactName: "Rahasia Pelanggan" });
  });

  it("data channel lain dan data tanpa channel TIDAK terlihat oleh admin per channel: daftar, jumlah, detail (404), riwayat, ubah, arsip, relasi; admin channel lain tidak dapat menyentuhnya", async () => {
    const { w, withChat, noChat, global, komplain } = await leakWorld();
    const a = await w.login(w.adminA), b = await w.login(w.adminB);
    const la = (await a.get("/api/v1/pipeline-items")).body;
    expect((la.items as Item[]).map((i) => i.title).sort()).toEqual(["Lead A", "Lead tanpa chat"]);
    expect(la.total).toBe(2);
    expect((await b.get("/api/v1/pipeline-items")).body.items.map((i: Item) => i.title)).toEqual(["Sertifikat belum terbit"]);
    for (const [c, id] of [[a, komplain.id], [b, withChat.id], [a, global.id], [b, noChat.id]] as const) {
      expect((await c.get(`/api/v1/pipeline-items/${id}`)).status).toBe(404);
      expect((await c.get(`/api/v1/pipeline-items/${id}/history`)).status).toBe(404);
      expect((await c.patch(`/api/v1/pipeline-items/${id}`, { expectedVersion: 1, priority: "tinggi" })).status).toBe(404);
      expect((await c.post(`/api/v1/pipeline-items/${id}/archive`, { expectedVersion: 1, archived: true })).status).toBe(404);
      expect((await c.put(`/api/v1/pipeline-items/${id}/chat`, { expectedVersion: 1, conversationId: null })).status).toBe(404);
    }
    // filter ke channel/pipeline yang bukan miliknya → kosong (bukan galat yang membocorkan)
    expect((await a.get(`/api/v1/pipeline-items?channelId=${w.chB.id}`)).body).toMatchObject({ total: 0, items: [] });
    expect((await a.get(`/api/v1/pipeline-items?statusId=${komplain.id}`)).body.total).toBe(0);
    // membuat data di channel lain / tanpa channel ditolak
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: withChat.id, title: "x", channelId: w.chB.id })).status).toBeGreaterThanOrEqual(400);
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: (await a.get("/api/v1/pipelines")).body.items[0].id, title: "x", channelId: w.chB.id })).status).toBe(403);
    expect((await a.post("/api/v1/pipeline-items", { pipelineId: (await a.get("/api/v1/pipelines")).body.items[0].id, title: "x" })).status).toBe(403); // tanpa channel butuh semua channel
    // mengaitkan chat milik channel lain ditolak
    expect((await a.put(`/api/v1/pipeline-items/${noChat.id}/chat`, { expectedVersion: 1, conversationId: (await q("select id from conversations where channel_id = $1", [w.chB.id]))[0].id })).status).toBe(404);
    // pelihat tanpa izin pipeline sama sekali
    const v = await w.login(w.viewer);
    expect((await v.get("/api/v1/pipeline-items")).status).toBe(403);
    expect((await v.post("/api/v1/pipeline-items", { pipelineId: withChat.id, title: "x" })).status).toBe(403);
  });

  it("izin dihitung ulang tiap permintaan: mencabut pipeline.update/archive menutup akses segera; penolakan per pengguna mengalahkan peran; tanpa izin ubah ⇒ 403 dan data tak berubah", async () => {
    const { w, noChat } = await leakWorld();
    const a = await w.login(w.adminA);
    expect((await a.patch(`/api/v1/pipeline-items/${noChat.id}`, { expectedVersion: 1, priority: "rendah" })).status).toBe(200);
    await ownerQuery("delete from role_grants where role_id = $1 and permission = 'pipeline.update'", [w.roleA5.id]);
    const r = await (await w.login(w.adminA)).patch(`/api/v1/pipeline-items/${noChat.id}`, { expectedVersion: 2, priority: "tinggi" });
    expect(r.status).toBe(403);
    expect((await q("select priority, version from pipeline_items where id = $1", [noChat.id]))[0]).toEqual({ priority: "rendah", version: 2 });
    await ownerQuery("insert into user_grants(user_id, permission, effect, scope_all, channel_ids) values($1,'pipeline.archive','deny',false,$2)", [w.adminA.id, [w.chA.id]]);
    expect((await (await w.login(w.adminA)).post(`/api/v1/pipeline-items/${noChat.id}/archive`, { expectedVersion: 2, archived: true })).status).toBe(403);
    // izin lihat tanpa izin buat
    expect((await (await w.login(w.adminA)).post("/api/v1/pipeline-items", { pipelineId: (await a.get("/api/v1/pipelines")).body.items[0].id, title: "baru", channelId: w.chA.id })).status).toBe(201);
    await ownerQuery("delete from role_grants where role_id = $1 and permission = 'pipeline.create'", [w.roleA5.id]);
    expect((await (await w.login(w.adminA)).post("/api/v1/pipeline-items", { pipelineId: (await a.get("/api/v1/pipelines")).body.items[0].id, title: "baru2", channelId: w.chA.id })).status).toBe(403);
  });
});

describe("@tahap-5 pipeline: tabel — pencarian, filter, urut, halaman, arsip, tiga pipeline berbeda", () => {
  it("tiga pipeline dengan status berbeda dalam satu tabel; filter status/prioritas/PIC/channel/kategori/pipeline; pencarian; pengurutan; pagination; arsip tersembunyi", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const { adm, kem, kom } = await defaults(m);
    await mk(m, { pipelineId: adm.id, title: "Alfa", priority: "tinggi", dueDate: "2027-01-10", valueIdr: 300, assigneeId: w.adminA.id, channelId: w.chA.id, description: "bahan brosur" });
    await mk(m, { pipelineId: adm.id, title: "Bravo", priority: "rendah", dueDate: "2027-01-05", valueIdr: 100, channelId: w.chA.id, statusId: sid(adm, "Menunggu Bayar") });
    await mk(m, { pipelineId: kem.id, title: "Charlie", priority: "sedang", valueIdr: 200, channelId: w.chB.id, statusId: sid(kem, "Proposal") });
    await mk(m, { pipelineId: kom.id, title: "Delta komplain", channelId: w.chB.id, complaintCategoryId: kom.complaintCategories[0]!.id });
    const closed = await mk(m, { pipelineId: adm.id, title: "Echo menang", channelId: w.chA.id, statusId: sid(adm, "Closing") });
    const arch = await mk(m, { pipelineId: adm.id, title: "Foxtrot arsip", channelId: w.chA.id });
    await m.post(`/api/v1/pipeline-items/${arch.id}/archive`, { expectedVersion: 1, archived: true });
    const t = async (qs: string) => ((await m.get(`/api/v1/pipeline-items?${qs}`)).body.items as Item[]).map((i) => i.title);
    expect((await m.get("/api/v1/pipeline-items")).body.total).toBe(5);                                   // arsip tersembunyi
    expect(await t("archived=ya")).toEqual(["Foxtrot arsip"]);
    expect((await m.get("/api/v1/pipeline-items?archived=semua")).body.total).toBe(6);
    expect((await t(`pipelineId=${kem.id}`))).toEqual(["Charlie"]);
    expect((await t(`pipelineId=${adm.id}&statusId=${sid(adm, "Menunggu Bayar")}`))).toEqual(["Bravo"]);
    expect((await t("category=menang"))).toEqual(["Echo menang"]);
    expect((await t("priority=tinggi"))).toEqual(["Alfa"]);
    expect((await t(`assignee=${w.adminA.id}`))).toEqual(["Alfa"]);
    expect((await t("assignee=me")).length).toBe(0);
    expect((await t("assignee=none")).length).toBe(4);
    expect((await t(`channelId=${w.chB.id}`)).sort()).toEqual(["Charlie", "Delta komplain"]);
    expect((await t("q=brosur"))).toEqual(["Alfa"]);                                                      // deskripsi
    expect((await t("q=komplain"))).toEqual(["Delta komplain"]);                                          // judul
    expect((await t("q=%25"))).toEqual([]);                                                               // karakter khusus LIKE tidak menjadi wildcard
    expect((await t("sort=judul&dir=asc"))).toEqual(["Alfa", "Bravo", "Charlie", "Delta komplain", "Echo menang"]);
    expect((await t("sort=judul&dir=desc"))[0]).toBe("Echo menang");
    expect((await t("sort=prioritas&dir=desc")).slice(0, 3)).toEqual(["Alfa", "Charlie", "Bravo"]);
    expect((await t("sort=tenggat&dir=asc")).slice(0, 2)).toEqual(["Bravo", "Alfa"]);                     // tanpa tenggat di akhir
    expect((await t("sort=nilai&dir=desc")).slice(0, 3)).toEqual(["Alfa", "Charlie", "Bravo"]);
    // pagination: total tetap, halaman terpotong
    const p1 = (await m.get("/api/v1/pipeline-items?sort=judul&dir=asc&perPage=2&page=1")).body;
    const p3 = (await m.get("/api/v1/pipeline-items?sort=judul&dir=asc&perPage=2&page=3")).body;
    expect([p1.total, p1.items.length, p3.items.length, p3.items[0].title]).toEqual([5, 2, 1, "Echo menang"]);
    expect((await m.get("/api/v1/pipeline-items?perPage=1000")).status).toBe(400);
    expect((await m.get("/api/v1/pipeline-items?sort=bukan_kolom")).status).toBe(400);
    // masukan aneh tidak menimbulkan galat server
    for (const qs of ["pipelineId=%27%3B--", "statusId=zzz", "assignee=%27", "dueFrom=bukan-tanggal", "channelId=1"]) expect((await m.get(`/api/v1/pipeline-items?${qs}`)).status, qs).toBeLessThan(500);
    // kategori keluhan hanya pipeline komplain
    expect((await m.post("/api/v1/pipeline-items", { pipelineId: adm.id, title: "x", complaintCategoryId: kom.complaintCategories[0]!.id, channelId: w.chA.id })).status).toBe(400);
    expect((await m.get(`/api/v1/pipeline-items?pipelineId=${kom.id}`)).body.items[0]).toMatchObject({ complaintCategory: "Teknis kelas", pipelineKind: "komplain" });
    expect(closed.statusCategory).toBe("menang");
    // arsip/pulihkan mengikuti izin; arsip tidak menghapus
    const un = await m.post(`/api/v1/pipeline-items/${arch.id}/archive`, { expectedVersion: 2, archived: false });
    expect(un.body.item.archivedAt).toBeNull();
    expect(await count("pipeline_items")).toBe(6);
  });
});

