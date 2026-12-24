/**
 * Tahap 5 — Label manual (prompt §4–§5, §25 "Label manual"; CCP 5.3 label tidak tertukar antarchannel). SIMULASI (database nyata, tanpa Meta). Data SINTETIS.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { ownerQuery, resetDb } from "../helpers/db";
import { CUSTOMER2, PHONE_ADM, PHONE_HOT, convId, enableFlag, inbound } from "../helpers/inbox";
import { CUSTOMER } from "../helpers/whatsapp";
import { count, mkLabel, q, t5World } from "../helpers/tahap5";

afterAll(closeDb);
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); });

describe("@tahap-5 label: definisi (buat, ubah, arsipkan)", () => {
  it("pengelola dapat membuat, mengubah nama/warna/keterangan; nama unik tanpa membedakan huruf besar/kecil dan spasi ganda; semuanya teraudit", async () => {
    const w = await t5World();
    const m = await w.login(w.mgr);
    const created0 = await count("audit_log", "action = 'label.created'"); // audit_log append-only: tidak dikosongkan antar tes → pakai selisih
    const id = await mkLabel(m, "Demi Chef Offline", { color: "#FF8800", description: "Minat kelas offline" });
    const list = (await m.get("/api/v1/labels")).body.items;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Demi Chef Offline", color: "#ff8800", status: "aktif", usage: { rules: 0, activeRules: 0, conversations: 0 } });
    // duplikat "membingungkan": huruf besar/kecil berbeda, spasi ganda, spasi tepi → semuanya ditolak
    for (const dup of ["demi chef offline", "Demi  Chef   Offline", "  DEMI CHEF OFFLINE  "]) {
      const r = await m.post("/api/v1/labels", { name: dup });
      expect(r.status, dup).toBe(409);
      expect(r.body.error.code).toBe("LABEL_NAME_TAKEN");
    }
    expect((await m.post("/api/v1/labels", { name: "   " })).status).toBe(400);
    expect((await m.post("/api/v1/labels", { name: "x".repeat(61) })).status).toBe(400);
    expect((await m.post("/api/v1/labels", { name: "Warna Salah", color: "merah" })).status).toBe(400);
    expect((await m.post("/api/v1/labels", { name: "Ket Panjang", description: "k".repeat(201) })).status).toBe(400);
    const up = await m.patch(`/api/v1/labels/${id}`, { name: "Demi Chef Online", color: "#00AAFF", description: null });
    expect(up.status).toBe(200);
    expect((await m.get("/api/v1/labels")).body.items[0]).toMatchObject({ name: "Demi Chef Online", color: "#00aaff", description: null });
    // mengubah tanpa perubahan nyata tidak menulis audit
    const before = await count("audit_log", "action = 'label.updated'");
    expect((await m.patch(`/api/v1/labels/${id}`, { name: "Demi Chef Online" })).body.changed).toBe(false);
    expect(await count("audit_log", "action = 'label.updated'")).toBe(before);
    expect(await count("audit_log", "action = 'label.created'")).toBe(created0 + 1);
    // nama yang sama dengan label LAIN saat mengubah → 409
    await mkLabel(m, "Tertarik");
    expect((await m.patch(`/api/v1/labels/${id}`, { name: "tertarik" })).status).toBe(409);
  });

  it("definisi label GLOBAL: hanya izin label.manage dengan cakupan SEMUA channel; admin per channel (walau punya label.view/apply) ditolak", async () => {
    const w = await t5World();
    const a = await w.login(w.adminA);
    expect((await a.post("/api/v1/labels", { name: "Coba Admin" })).status).toBe(403);
    // label.manage terbatas satu channel juga TIDAK cukup (definisi dipakai lintas channel)
    await ownerQuery("insert into role_grants(role_id, permission, scope_all, channel_ids) values($1,'label.manage',false,$2)", [w.roleA5.id, [w.chA.id]]);
    expect((await a.post("/api/v1/labels", { name: "Coba Admin" })).status).toBe(403);
    const v = await w.login(w.viewer);
    expect((await v.get("/api/v1/labels")).status).toBe(403); // tanpa izin label apa pun
    expect(await count("labels")).toBe(0);
    // admin boleh MEMBACA daftar label (untuk memasang di chat)
    const m = await w.login(w.mgr);
    await mkLabel(m, "Tertarik");
    expect((await a.get("/api/v1/labels")).body.items.map((l: { name: string }) => l.name)).toEqual(["Tertarik"]);
    expect((await a.get("/api/v1/labels")).body.items[0].usage).toBeUndefined(); // pemakaian hanya untuk pengelola
  });

  it("arsip, bukan hapus: label arsip tidak muncul di daftar bawaan, tidak dapat dipasang baru, namun riwayat dan chat lama tetap utuh; dapat dipulihkan", async () => {
    const w = await t5World();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const m = await w.login(w.mgr);
    const id = await mkLabel(m, "Sudah daftar");
    const a = await w.login(w.adminA);
    expect((await a.post(`/api/v1/conversations/${conv}/labels`, { labelId: id })).status).toBe(200);
    expect((await m.post(`/api/v1/labels/${id}/archive`, { archived: true })).status).toBe(200);
    expect((await m.get("/api/v1/labels")).body.items).toHaveLength(0);
    expect((await m.get("/api/v1/labels?includeArchived=1")).body.items[0]).toMatchObject({ status: "arsip" });
    // chat lama tetap menampilkan label (ditandai arsip) dan riwayatnya utuh
    const cl = (await a.get(`/api/v1/conversations/${conv}/labels`)).body;
    expect(cl.items).toEqual([expect.objectContaining({ name: "Sudah daftar", archived: true, origin: "manual" })]);
    expect((await a.get(`/api/v1/conversations/${conv}/label-history`)).body.items).toHaveLength(1);
    // tidak dapat dipasang pada chat lain
    await inbound({ from: CUSTOMER2, text: "halo juga" });
    const conv2 = await convId(w.chA.id, CUSTOMER2);
    const r = await a.post(`/api/v1/conversations/${conv2}/labels`, { labelId: id });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("LABEL_ARCHIVED");
    // dipulihkan → dapat dipasang lagi
    expect((await m.post(`/api/v1/labels/${id}/archive`, { archived: false })).status).toBe(200);
    expect((await a.post(`/api/v1/conversations/${conv2}/labels`, { labelId: id })).status).toBe(200);
    expect(await count("labels")).toBe(1); // tidak pernah dihapus
  });
});

describe("@tahap-5 label manual di chat: tambah, hapus, beberapa label, riwayat, izin", () => {
  it("beberapa label pada satu chat; menambah label yang sama dua kali idempoten (tanpa baris/riwayat/audit ganda); hapus mencatat riwayat lengkap", async () => {
    const w = await t5World();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const l1 = await mkLabel(m, "Tertarik"), l2 = await mkLabel(m, "Makassar"), l3 = await mkLabel(m, "Desa Wisata");
    const added0 = await count("audit_log", "action = 'conversation.label_added'");
    for (const l of [l1, l2, l3]) expect((await a.post(`/api/v1/conversations/${conv}/labels`, { labelId: l })).body.changed).toBe(true);
    expect((await a.post(`/api/v1/conversations/${conv}/labels`, { labelId: l1 })).body.changed).toBe(false); // idempoten
    expect((await a.get(`/api/v1/conversations/${conv}/labels`)).body.items.map((x: { name: string }) => x.name)).toEqual(["Desa Wisata", "Makassar", "Tertarik"]);
    expect(await count("conversation_labels", "conversation_id = $1", [conv])).toBe(3);
    expect(await count("conversation_label_events", "conversation_id = $1", [conv])).toBe(3);
    expect(await count("audit_log", "action = 'conversation.label_added'")).toBe(added0 + 3);
    // hapus
    expect((await a.delete(`/api/v1/conversations/${conv}/labels/${l2}`)).body.changed).toBe(true);
    expect((await a.delete(`/api/v1/conversations/${conv}/labels/${l2}`)).body.changed).toBe(false); // sudah terhapus
    expect((await a.get(`/api/v1/conversations/${conv}/labels`)).body.items.map((x: { name: string }) => x.name)).toEqual(["Desa Wisata", "Tertarik"]);
    // riwayat: label, aksi, asal, pengguna, waktu (+ channel)
    const h = (await a.get(`/api/v1/conversations/${conv}/label-history`)).body.items;
    expect(h).toHaveLength(4);
    expect(h[0]).toMatchObject({ action: "hapus", origin: "manual", label: "Makassar", actor: "Admin Admisi", channelId: w.chA.id });
    expect(h.filter((x: { action: string }) => x.action === "tambah")).toHaveLength(3);
    expect(typeof h[0].at).toBe("string");
    // pasang lagi setelah dihapus: baris sama dipakai ulang (satu pasangan = satu baris), riwayat bertambah
    expect((await a.post(`/api/v1/conversations/${conv}/labels`, { labelId: l2 })).body.changed).toBe(true);
    expect(await count("conversation_labels", "conversation_id = $1 and label_id = $2", [conv, l2])).toBe(1);
    expect(await count("conversation_label_events", "conversation_id = $1 and label_id = $2", [conv, l2])).toBe(3);
    // audit tidak memuat isi chat
    const audit = JSON.stringify(await q("select metadata from audit_log where action like 'conversation.label_%'"));
    expect(audit).not.toContain("halo");
  });

  it("pengguna tanpa izin ditolak: tanpa label.apply (403), tanpa label.view (403), channel lain (404 — keberadaan tidak dibocorkan)", async () => {
    const w = await t5World();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const m = await w.login(w.mgr);
    const l = await mkLabel(m, "Tertarik");
    const v = await w.login(w.viewer); // chat.view di Admisi, tanpa izin label
    expect((await v.get(`/api/v1/conversations/${conv}/labels`)).status).toBe(403);
    expect((await v.post(`/api/v1/conversations/${conv}/labels`, { labelId: l })).status).toBe(403);
    expect((await v.delete(`/api/v1/conversations/${conv}/labels/${l}`)).status).toBe(403);
    expect((await v.get(`/api/v1/conversations/${conv}/label-history`)).status).toBe(403);
    const b = await w.login(w.adminB); // Hotline saja
    expect((await b.get(`/api/v1/conversations/${conv}/labels`)).status).toBe(404);
    expect((await b.post(`/api/v1/conversations/${conv}/labels`, { labelId: l })).status).toBe(404);
    // izin dicabut → berlaku segera (dihitung ulang tiap permintaan): hanya label.view tanpa label.apply
    await ownerQuery("delete from role_grants where role_id = $1 and permission = 'label.apply'", [w.roleA5.id]);
    const a = await w.login(w.adminA);
    expect((await a.get(`/api/v1/conversations/${conv}/labels`)).body).toMatchObject({ items: [], canApply: false });
    expect((await a.post(`/api/v1/conversations/${conv}/labels`, { labelId: l })).status).toBe(403);
    expect(await count("conversation_labels")).toBe(0);
    // penolakan spesifik pengguna mengalahkan izin peran
    await ownerQuery("insert into role_grants(role_id, permission, scope_all, channel_ids) values($1,'label.apply',false,$2)", [w.roleA5.id, [w.chA.id]]);
    await ownerQuery("insert into user_grants(user_id, permission, effect, scope_all, channel_ids) values($1,'label.apply','deny',false,$2)", [w.adminA.id, [w.chA.id]]);
    expect((await (await w.login(w.adminA)).post(`/api/v1/conversations/${conv}/labels`, { labelId: l })).status).toBe(403);
  });

  it("CCP 5.3 — label melekat per percakapan: kontak yang sama di dua channel TIDAK otomatis mendapat label yang sama; database menolak channel yang tidak cocok (TE015)", async () => {
    const w = await t5World();
    await inbound({ phone: PHONE_ADM, from: CUSTOMER, text: "halo admisi" });
    await inbound({ phone: PHONE_HOT, from: CUSTOMER, text: "halo hotline" });
    const cA = await convId(w.chA.id, CUSTOMER), cB = await convId(w.chB.id, CUSTOMER);
    expect(cA).not.toBe(cB);
    expect((await q("select count(distinct contact_id)::int n from conversations where id in ($1,$2)", [cA, cB]))[0].n).toBe(1); // kontak sama
    const m = await w.login(w.mgr);
    const l = await mkLabel(m, "Tertarik");
    const a = await w.login(w.adminA);
    await a.post(`/api/v1/conversations/${cA}/labels`, { labelId: l });
    expect((await m.get(`/api/v1/conversations/${cB}/labels`)).body.items).toEqual([]); // tidak menyebar ke channel lain
    expect(await count("conversation_labels", "conversation_id = $1", [cB])).toBe(0);
    // lapis database: baris label dengan channel yang salah ditolak
    await expect(ownerQuery("insert into conversation_labels(conversation_id, label_id, channel_id, origin) values($1,$2,$3,'manual')", [cB, l, w.chA.id])).rejects.toMatchObject({ code: "TE015" });
    await expect(ownerQuery("update conversation_labels set channel_id = $2 where conversation_id = $1", [cA, w.chB.id])).rejects.toMatchObject({ code: "TE015" });
    await expect(ownerQuery("insert into conversation_label_events(conversation_id, label_id, channel_id, action, origin) values($1,$2,$3,'tambah','manual')", [cB, l, w.chA.id])).rejects.toMatchObject({ code: "TE015" });
  });

  it("fitur mati (flag labels_pipelines) ⇒ semua endpoint label berstatus 404 FEATURE_DISABLED dan daftar inbox tanpa chip", async () => {
    const w = await t5World({ flag: false });
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const m = await w.login(w.mgr);
    for (const r of [await m.get("/api/v1/labels"), await m.post("/api/v1/labels", { name: "X" }), await m.get(`/api/v1/conversations/${conv}/labels`), await m.get("/api/v1/label-rules"), await m.get("/api/v1/pipeline-items")]) {
      expect(r.status).toBe(404);
      expect(r.body.error.code).toBe("FEATURE_DISABLED");
    }
    expect((await m.get("/api/v1/inbox/conversations")).body.items[0].labels).toEqual([]);
  });
});

describe("@tahap-5 label di inbox: chip, filter, dan pembaruan tampilan", () => {
  it("daftar menampilkan chip label hanya untuk yang boleh melihatnya; filter label tidak membocorkan chat tanpa izin label.view", async () => {
    const w = await t5World();
    await inbound({ text: "satu" });
    await inbound({ from: CUSTOMER2, text: "dua" });
    const c1 = await convId(w.chA.id), c2 = await convId(w.chA.id, CUSTOMER2);
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const l = await mkLabel(m, "Tertarik", { color: "#112233" });
    await a.post(`/api/v1/conversations/${c1}/labels`, { labelId: l });
    const list = (await a.get("/api/v1/inbox/conversations")).body.items;
    expect(list.find((i: { id: string }) => i.id === c1).labels).toEqual([{ id: l, name: "Tertarik", color: "#112233", archived: false }]);
    expect(list.find((i: { id: string }) => i.id === c2).labels).toEqual([]);
    // filter
    const f = (await a.get(`/api/v1/inbox/conversations?labelId=${l}`)).body;
    expect(f.total).toBe(1);
    expect(f.items.map((i: { id: string }) => i.id)).toEqual([c1]);
    // pelihat (chat.view tanpa label.view): chip kosong DAN filter label tidak mengungkap apa pun
    const v = await w.login(w.viewer);
    expect((await v.get("/api/v1/inbox/conversations")).body.items.every((i: { labels: unknown[] }) => i.labels.length === 0)).toBe(true);
    expect((await v.get(`/api/v1/inbox/conversations?labelId=${l}`)).body).toMatchObject({ total: 0, items: [] });
    // detail chat membawa label + hak aksi
    const d = (await a.get(`/api/v1/conversations/${c1}`)).body;
    expect(d.conversation.labels).toHaveLength(1);
    expect(d.can).toMatchObject({ label: true, labelView: true, pipeline: true });
    expect(d.labelsEnabled).toBe(true);
    expect((await v.get(`/api/v1/conversations/${c1}`)).body.can).toMatchObject({ label: false, labelView: false });
    // perubahan label menaikkan change_at → muncul di umpan perubahan
    const since = (await a.get("/api/v1/inbox/changes")).body.serverTime;
    await new Promise((r) => setTimeout(r, 15));
    await a.post(`/api/v1/conversations/${c2}/labels`, { labelId: l });
    const ch = (await a.get(`/api/v1/inbox/changes?since=${encodeURIComponent(since)}`)).body;
    expect(ch.items.map((i: { id: string }) => i.id)).toContain(c2);
    expect(ch.items.find((i: { id: string }) => i.id === c2).labels).toHaveLength(1);
  });

  it("label tidak mengubah status AI, penugasan, atau pesan (hanya penanda waktu tampilan)", async () => {
    const w = await t5World();
    await enableFlag("ai_simulation");
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const before = await q("select ai_status, ai_off_reason, ai_version, team_id, assignee_id, assign_version, last_message_at from conversations where id = $1", [conv]);
    const msgs = await count("messages");
    const m = await w.login(w.mgr), a = await w.login(w.adminA);
    const l = await mkLabel(m, "Tertarik");
    await a.post(`/api/v1/conversations/${conv}/labels`, { labelId: l });
    await a.delete(`/api/v1/conversations/${conv}/labels/${l}`);
    expect(await q("select ai_status, ai_off_reason, ai_version, team_id, assignee_id, assign_version, last_message_at from conversations where id = $1", [conv])).toEqual(before);
    expect(await count("messages")).toBe(msgs);
  });
});
