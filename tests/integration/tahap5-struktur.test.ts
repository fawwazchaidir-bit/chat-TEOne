/**
 * Tahap 5 — STRUKTUR & PENJAGA DATABASE (migrasi 0009–0010): hal yang tidak boleh pernah salah ditegakkan PostgreSQL itu sendiri, bukan hanya aplikasi. Data SINTETIS.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "pg";
import { closeDb, PG_ERR } from "@/db/client";
import { ownerQuery, resetDb } from "../helpers/db";
import { makeChannel } from "../helpers/fixtures";
import { TEST_APP_URL } from "../test-env";

afterAll(closeDb);
beforeEach(resetDb);

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
type PgErr = { code?: string; constraint?: string; message: string };
const err = async (sql: string, p: unknown[] = []): Promise<PgErr | null> => { try { await ownerQuery(sql, p); return null; } catch (e) { return e as PgErr; } };
const T5_TABLES = ["labels", "conversation_labels", "conversation_label_events", "label_rules", "label_rule_versions", "label_auto_runs", "pipelines", "pipeline_statuses", "pipeline_options", "pipeline_items", "pipeline_item_events"];

async function chat(ch?: { id: string }) {
  const channel = ch ?? (await makeChannel("Admisi — contoh", "Admisi"));
  const [c] = await q("insert into contacts(display_name) values('Kontak') returning id");
  const [v] = await q("insert into conversations(contact_id, channel_id) values($1,$2) returning id", [c.id, channel.id]);
  return { channel, conv: v.id as string };
}
const label = async (name = "Tertarik") => (await q("insert into labels(name) values($1) returning id", [name]))[0].id as string;
const pipe = async (name = "Admisi", kind = "umum") => (await q("insert into pipelines(name, kind) values($1,$2) returning id", [name, kind]))[0].id as string;
const status = async (pipelineId: string, name: string, category: string, pos = 0) => (await q("insert into pipeline_statuses(pipeline_id, name, category, position) values($1,$2,$3,$4) returning id", [pipelineId, name, category, pos]))[0].id as string;
const option = async (pipelineId: string, kind: string, name: string) => (await q("insert into pipeline_options(pipeline_id, kind, name) values($1,$2,$3) returning id", [pipelineId, kind, name]))[0].id as string;
const item = (pipelineId: string, statusId: string, extra = "") => q(`insert into pipeline_items(pipeline_id, status_id, title ${extra ? "," + extra.split("|")[0] : ""}) values($1,$2,'Judul' ${extra ? "," + extra.split("|")[1] : ""}) returning id`, [pipelineId, statusId]).then((r) => r[0].id as string);

describe("@tahap-5 struktur: label (nama, warna, status) dan label pada percakapan", () => {
  it("nama label: unik tanpa membedakan huruf besar/kecil, tanpa spasi tepi/ganda, 1–60 karakter; warna #RRGGBB; keterangan ≤ 200; status aktif/arsip", async () => {
    await label("Demi Chef Offline");
    expect((await err("insert into labels(name) values('demi chef offline')"))?.constraint).toBe("labels_name_unique");
    for (const bad of [" spasi tepi", "ganda  spasi", "tab\there", ""]) expect((await err("insert into labels(name) values($1)", [bad]))?.constraint, JSON.stringify(bad)).toBe("labels_name_len");
    expect((await err("insert into labels(name) values($1)", ["x".repeat(61)]))?.constraint).toBe("labels_name_len");
    expect(await err("insert into labels(name) values('Kelas Sesi Pass')")).toBeNull(); // huruf 's' ganda BUKAN spasi ganda (pola memakai kelas POSIX, bukan \\s di dalam template)
    expect((await err("insert into labels(name, color) values('W','merah')"))?.constraint).toBe("labels_color");
    expect((await err("insert into labels(name, description) values('K',$1)", ["k".repeat(201)]))?.constraint).toBe("labels_description_len");
    expect((await err("insert into labels(name, status) values('S','dihapus')"))?.constraint).toBe("labels_status");
  });

  it("label pada percakapan: satu baris per pasangan; state/asal/penghapusan konsisten; otomatis wajib punya aturan; channel HARUS = channel percakapan (TE015)", async () => {
    const { channel, conv } = await chat();
    const other = await makeChannel("Hotline — contoh", "Hotline");
    const l = await label();
    expect(await err("insert into conversation_labels(conversation_id, label_id, channel_id, origin) values($1,$2,$3,'manual')", [conv, l, channel.id])).toBeNull();
    expect((await err("insert into conversation_labels(conversation_id, label_id, channel_id, origin) values($1,$2,$3,'manual')", [conv, l, channel.id]))?.code).toBe("23505");
    expect((await err("update conversation_labels set state='dihapus'"))?.constraint).toBe("conversation_labels_removed_meta"); // dihapus tanpa waktu
    expect((await err("update conversation_labels set removed_at = now()"))?.constraint).toBe("conversation_labels_removed_meta"); // aktif tetapi punya waktu hapus
    expect((await err("update conversation_labels set origin='otomatis'"))?.constraint).toBe("conversation_labels_auto_has_rule");
    const [rule] = await q("insert into label_rules(name, label_id, phrases) values('Aturan uji',$1,array['x']) returning id", [l]);
    expect((await err("update conversation_labels set origin='gaib', rule_id=$1", [rule.id]))?.constraint).toBe("conversation_labels_origin");
    expect((await err("update conversation_labels set origin='otomatis', rule_id=$1", [randomUUID()]))?.code).toBe("23503"); // rule_id harus merujuk aturan yang ada
    expect(await err("update conversation_labels set origin='otomatis', rule_id=$1", [rule.id])).toBeNull();
    expect((await err("update conversation_labels set channel_id=$1", [other.id]))?.code).toBe(PG_ERR.LABEL_CHANNEL_MISMATCH);
    expect((await err("update conversation_labels set label_id=$1", [await label("Lain")]))?.code).toBe(PG_ERR.LABEL_CHANNEL_MISMATCH); // kunci pasangan tidak dapat dipindah
    const l2 = await label("Kedua");
    expect((await err("insert into conversation_labels(conversation_id, label_id, channel_id, origin) values($1,$2,$3,'manual')", [conv, l2, other.id]))?.code).toBe("TE015");
  });

  it("riwayat label, versi aturan, dan riwayat data pipeline APPEND-ONLY: UPDATE/DELETE ditolak untuk pemilik dan untuk peran aplikasi (trigger + hak dicabut)", async () => {
    const { channel, conv } = await chat();
    const l = await label();
    await ownerQuery("insert into conversation_label_events(conversation_id, label_id, channel_id, action, origin) values($1,$2,$3,'tambah','manual')", [conv, l, channel.id]);
    const [r] = await q("insert into label_rules(name, label_id, phrases) values('A',$1,array['x']) returning id", [l]);
    await ownerQuery("insert into label_rule_versions(rule_id, version, action, snapshot) values($1,1,'dibuat','{}')", [r.id]);
    const p = await pipe(); const s = await status(p, "Baru", "terbuka"); const it = await item(p, s);
    await ownerQuery("insert into pipeline_item_events(item_id, action, item_version) values($1,'dibuat',1)", [it]);
    for (const t of ["conversation_label_events", "label_rule_versions", "pipeline_item_events"]) {
      expect((await err(`update ${t} set id = id`))?.code, `${t} update`).toBe("42501");
      expect((await err(`delete from ${t}`))?.code, `${t} delete`).toBe("42501");
    }
    const app = new Client({ connectionString: TEST_APP_URL });
    await app.connect();
    try {
      for (const t of ["conversation_label_events", "label_rule_versions", "pipeline_item_events"]) {
        await expect(app.query(`delete from ${t}`), `${t} (peran aplikasi)`).rejects.toMatchObject({ code: "42501" });
        await expect(app.query(`update ${t} set id = id`)).rejects.toMatchObject({ code: "42501" });
        await expect(app.query(`truncate ${t}`)).rejects.toMatchObject({ code: "42501" });
        expect((await app.query(`select count(*)::int n from ${t}`)).rows[0].n).toBe(1); // tetap dapat membaca dan menambah
      }
      // peran aplikasi dapat bekerja pada tabel Tahap 5 lain
      expect((await app.query("insert into labels(name) values('Dari aplikasi') returning id")).rowCount).toBe(1);
    } finally { await app.end(); }
  });

  it("tidak ada ON DELETE CASCADE pada tabel Tahap 5 (tidak ada penghapusan berantai yang berbahaya); menghapus induk yang dipakai ditolak", async () => {
    const fks = await q(`select conrelid::regclass::text t, conname, confdeltype from pg_constraint where contype = 'f' and conrelid::regclass::text = any($1)`, [T5_TABLES]);
    expect(fks.length).toBeGreaterThan(20);
    expect(fks.filter((f) => f.confdeltype === "c")).toEqual([]);          // 'c' = cascade
    expect(fks.filter((f) => f.confdeltype === "n")).toEqual([]);          // 'n' = set null
    const { channel, conv } = await chat();
    const l = await label();
    await ownerQuery("insert into conversation_labels(conversation_id, label_id, channel_id, origin) values($1,$2,$3,'manual')", [conv, l, channel.id]);
    expect((await err("delete from labels where id = $1", [l]))?.code).toBe("23503");
    expect((await err("delete from conversations where id = $1", [conv]))?.code).toBe("23503");
    const p = await pipe(); const s = await status(p, "Baru", "terbuka"); await item(p, s);
    expect((await err("delete from pipelines where id = $1", [p]))?.code).toBe("23503");
    expect((await err("delete from pipeline_statuses where id = $1", [s]))?.code).toBe("23503");
  });
});

describe("@tahap-5 struktur: aturan label otomatis dan hasil pemrosesan", () => {
  it("aturan: 1–20 frasa; mode any/all; status aktif wajib punya waktu aktivasi; versi ≥ 1 dan HARUS naik tepat 1 (TE018); nama unik; hasil pemrosesan unik per pesan", async () => {
    const l = await label();
    expect((await err("insert into label_rules(name, label_id, phrases) values('K',$1,'{}')", [l]))?.constraint).toBe("label_rules_phrases");
    expect((await err("insert into label_rules(name, label_id, phrases) values('B',$1,$2)", [l, Array.from({ length: 21 }, (_, i) => `f${i}`)]))?.constraint).toBe("label_rules_phrases");
    expect((await err("insert into label_rules(name, label_id, phrases, match_mode) values('M',$1,array['a'],'semua')", [l]))?.constraint).toBe("label_rules_mode");
    expect((await err("insert into label_rules(name, label_id, phrases, status) values('S',$1,array['a'],'aktif')", [l]))?.constraint).toBe("label_rules_active_meta");
    const [r] = await q("insert into label_rules(name, label_id, phrases) values('Aturan',$1,array['a']) returning id", [l]);
    expect((await err("insert into label_rules(name, label_id, phrases) values('ATURAN',$1,array['a'])", [l]))?.constraint).toBe("label_rules_name_unique");
    expect((await err("update label_rules set name = 'Baru' where id = $1", [r.id]))?.code).toBe("TE018");                // tanpa kenaikan versi
    expect((await err("update label_rules set name = 'Baru', version = 3 where id = $1", [r.id]))?.code).toBe("TE018");   // loncat versi
    expect(await err("update label_rules set name = 'Baru', version = 2 where id = $1", [r.id])).toBeNull();
    // hasil pemrosesan
    const { channel, conv } = await chat();
    const [m] = await q("insert into messages(conversation_id, channel_id, direction, source, type) values($1,$2,'masuk','pelanggan','text') returning id", [conv, channel.id]);
    await ownerQuery("insert into label_auto_runs(message_id, conversation_id, channel_id) values($1,$2,$3)", [m.id, conv, channel.id]);
    expect((await err("insert into label_auto_runs(message_id, conversation_id, channel_id) values($1,$2,$3)", [m.id, conv, channel.id]))?.constraint).toBe("label_auto_runs_message_unique");
    expect((await err("update label_auto_runs set status = 'selesai'"))?.constraint).toBe("label_auto_runs_status");
  });
});

describe("@tahap-5 struktur: pipeline — definisi, rujukan sah (TE016), alasan gagal (TE017), penutupan dihitung database", () => {
  it("jenis pipeline tidak berubah; kategori keluhan hanya di pipeline komplain (dua arah); status/opsi tidak berpindah pipeline; nama unik per lingkup; kategori status valid", async () => {
    const umum = await pipe("Umum"), kom = await pipe("Komplain", "komplain");
    expect((await err("update pipelines set kind = 'komplain' where id = $1", [umum]))?.code).toBe(PG_ERR.PIPELINE_REF_INVALID);
    expect((await err("insert into pipeline_options(pipeline_id, kind, name) values($1,'kategori_keluhan','Teknis')", [umum]))?.code).toBe(PG_ERR.PIPELINE_REF_INVALID);
    expect(await err("insert into pipeline_options(pipeline_id, kind, name) values($1,'kategori_keluhan','Teknis')", [kom])).toBeNull();
    expect(await err("insert into pipeline_options(pipeline_id, kind, name) values($1,'alasan_gagal','Teknis')", [umum])).toBeNull(); // kata sama beda jenis/pipeline: boleh
    expect((await err("insert into pipeline_options(pipeline_id, kind, name) values($1,'alasan_gagal','TEKNIS')", [umum]))?.constraint).toBe("pipeline_options_name_unique");
    expect((await err("insert into pipeline_options(pipeline_id, kind, name) values($1,'lain','X')", [umum]))?.constraint).toBe("pipeline_options_kind");
    const s = await status(umum, "Baru", "terbuka");
    expect((await err("insert into pipeline_statuses(pipeline_id, name, category) values($1,'baru','menang')", [umum]))?.constraint).toBe("pipeline_statuses_name_unique");
    expect((await err("insert into pipeline_statuses(pipeline_id, name, category) values($1,'X','selesai')", [umum]))?.constraint).toBe("pipeline_statuses_category");
    expect((await err("update pipeline_statuses set pipeline_id = $2 where id = $1", [s, kom]))?.code).toBe(PG_ERR.PIPELINE_REF_INVALID);
    expect((await err("insert into pipelines(name) values('umum')"))?.constraint).toBe("pipelines_name_unique");
    expect((await err("insert into pipelines(name) values($1)", ["Dua\tKata"]))?.constraint).toBe("pipelines_name_len");          // karakter kontrol (tab) ditolak
    expect((await err("insert into pipeline_statuses(pipeline_id, name, category) values($1,$2,'terbuka')", [umum, "Dua  Spasi"]))?.constraint).toBe("pipeline_statuses_name_len");
    expect((await err("insert into pipeline_options(pipeline_id, kind, name) values($1,'alasan_gagal',$2)", [umum, "Baris\nBaru"]))?.constraint).toBe("pipeline_options_name_len");
    expect((await err("insert into pipelines(name, kind) values('Z','lain')"))?.constraint).toBe("pipelines_kind");
  });

  it("data: status HARUS milik pipeline-nya (TE016); alasan gagal WAJIB bila status Gagal dan harus sah (TE017); kategori keluhan hanya pipeline komplain; tidak dapat dipindah antar pipeline", async () => {
    const a = await pipe("A"), b = await pipe("B"), kom = await pipe("Komplain", "komplain");
    const aOpen = await status(a, "Baru", "terbuka"), aFail = await status(a, "Gagal", "gagal", 1), bOpen = await status(b, "Baru", "terbuka");
    const aReason = await option(a, "alasan_gagal", "Harga"), bReason = await option(b, "alasan_gagal", "Lain");
    expect((await err("insert into pipeline_items(pipeline_id, status_id, title) values($1,$2,'x')", [a, bOpen]))?.code).toBe(PG_ERR.PIPELINE_REF_INVALID);
    expect((await err("insert into pipeline_items(pipeline_id, status_id, title) values($1,$2,'x')", [a, aFail]))?.code).toBe(PG_ERR.FAIL_REASON_REQUIRED);
    expect((await err("insert into pipeline_items(pipeline_id, status_id, title, fail_reason_id) values($1,$2,'x',$3)", [a, aFail, bReason]))?.code).toBe(PG_ERR.FAIL_REASON_REQUIRED);
    expect(await err("insert into pipeline_items(pipeline_id, status_id, title, fail_reason_id) values($1,$2,'x',$3)", [a, aFail, aReason])).toBeNull();
    const it = await item(a, aOpen);
    expect((await err("update pipeline_items set status_id = $2, version = version + 1 where id = $1", [it, aFail]))?.code).toBe(PG_ERR.FAIL_REASON_REQUIRED);
    expect((await err("update pipeline_items set pipeline_id = $2, status_id = $3, version = version + 1 where id = $1", [it, b, bOpen]))?.code).toBe(PG_ERR.PIPELINE_REF_INVALID);
    const aCat = await option(kom, "kategori_keluhan", "Materi");
    expect((await err("update pipeline_items set complaint_category_id = $2, version = version + 1 where id = $1", [it, aCat]))?.code).toBe(PG_ERR.PIPELINE_REF_INVALID); // pipeline umum
    expect((await err("insert into pipeline_items(pipeline_id, status_id, title, priority) values($1,$2,'x','kritis')", [a, aOpen]))?.constraint).toBe("pipeline_items_priority");
    expect((await err("insert into pipeline_items(pipeline_id, status_id, title, due_time) values($1,$2,'x','10:00')", [a, aOpen]))?.constraint).toBe("pipeline_items_due_time_needs_date");
    expect((await err("insert into pipeline_items(pipeline_id, status_id, title, value_idr) values($1,$2,'x',-1)", [a, aOpen]))?.constraint).toBe("pipeline_items_value");
    expect((await err("insert into pipeline_items(pipeline_id, status_id, title) values($1,$2,'   ')", [a, aOpen]))?.constraint).toBe("pipeline_items_title_len");
    expect(await err("insert into pipeline_items(pipeline_id, status_id, title, value_idr) values($1,$2,'besar',9000000000000)", [a, aOpen])).toBeNull(); // bigint
  });

  it("chat terkait: channel data HARUS sama dengan channel percakapan (TE016); chat wajib punya channel; closed_at dan status_changed_at dihitung database dan tidak dapat diatur manual", async () => {
    const { channel, conv } = await chat();
    const other = await makeChannel("Hotline — contoh", "Hotline");
    const p = await pipe(); const open = await status(p, "Baru", "terbuka"), won = await status(p, "Menang", "menang", 1), lost = await status(p, "Gagal", "gagal", 2);
    const reason = await option(p, "alasan_gagal", "Harga");
    expect(await err("insert into pipeline_items(pipeline_id, status_id, title, conversation_id, channel_id) values($1,$2,'ok',$3,$4)", [p, open, conv, channel.id])).toBeNull();
    expect((await err("insert into pipeline_items(pipeline_id, status_id, title, conversation_id, channel_id) values($1,$2,'x',$3,$4)", [p, open, conv, other.id]))?.code).toBe(PG_ERR.PIPELINE_REF_INVALID);
    expect((await err("insert into pipeline_items(pipeline_id, status_id, title, conversation_id) values($1,$2,'x',$3)", [p, open, conv]))?.code).toBe(PG_ERR.PIPELINE_REF_INVALID); // chat tanpa channel: penjaga menolak lebih dulu (CHECK `chat_has_channel` = lapis kedua)
    const it = await item(p, open);
    const row = async () => (await q("select closed_at, status_changed_at, version from pipeline_items where id = $1", [it]))[0];
    const r0 = await row();
    expect(r0.closed_at).toBeNull();
    await ownerQuery("update pipeline_items set status_id = $2, version = 2 where id = $1", [it, won]);
    const r1 = await row();
    expect(r1.closed_at).not.toBeNull();                                                      // masuk kategori Menang → ditutup
    expect(r1.status_changed_at.getTime()).toBeGreaterThanOrEqual(r0.status_changed_at.getTime());
    await ownerQuery("update pipeline_items set closed_at = now() + interval '1 day', title = 'ubah', version = 3 where id = $1", [it]);
    expect((await row()).closed_at.getTime()).toBe(r1.closed_at.getTime());                  // tidak dapat diatur manual
    await ownerQuery("update pipeline_items set status_id = $2, fail_reason_id = $3, version = 4 where id = $1", [it, lost, reason]);
    expect((await row()).closed_at.getTime()).toBe(r1.closed_at.getTime());                  // Menang → Gagal: tetap satu penutupan (waktu penutupan awal dipertahankan)
    await ownerQuery("update pipeline_items set status_id = $2, fail_reason_id = null, version = 5 where id = $1", [it, open]);
    expect((await row()).closed_at).toBeNull();                                               // dibuka kembali
    const [ins] = await q("insert into pipeline_items(pipeline_id, status_id, title, fail_reason_id) values($1,$2,'langsung gagal',$3) returning closed_at", [p, lost, reason]);
    expect(ins.closed_at).not.toBeNull();                                                     // dibuat langsung di status penutup
  });
});
