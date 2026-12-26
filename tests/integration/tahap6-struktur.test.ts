/**
 * @tahap-6 PR A — STRUKTUR & PENJAGA DATABASE migrasi 0023 (ADR-0044): tabel `whatsapp_templates`, kolom `messages.template_name/template_language`, constraint
 * `messages_template_shape`. Hal yang harus ditegakkan PostgreSQL sendiri, bukan hanya aplikasi. Status = DIRANCANG sebagai bukti simulasi (database uji nyata, data SINTETIS,
 * tanpa Meta); hasil eksekusi dicatat di PR/laporan Tahap 6; BUKAN bukti Meta nyata. Nama template CONTOH; tidak ada data pelanggan.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "pg";
import { closeDb } from "@/db/client";
import { ownerQuery, resetDb } from "../helpers/db";
import { makeChannel } from "../helpers/fixtures";
import { WABA } from "../helpers/whatsapp";
import { TEST_APP_URL } from "../test-env";

afterAll(closeDb);
beforeEach(resetDb);

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
type PgErr = { code?: string; constraint?: string; message: string };
const err = async (sql: string, p: unknown[] = []): Promise<PgErr | null> => { try { await ownerQuery(sql, p); return null; } catch (e) { return e as PgErr; } };
const WABA_2 = "100000000000002";

type Tpl = { waba: string; name: string; language: string; category: string; status: string; format: string };
const insTpl = (o: Partial<Tpl> = {}) => err(
  "insert into whatsapp_templates(waba_id, name, language, category, status, parameter_format) values($1,$2,$3,$4,$5,$6)",
  [o.waba ?? WABA, o.name ?? "contoh_salam", o.language ?? "id", o.category ?? "UTILITY", o.status ?? "APPROVED", o.format ?? "POSITIONAL"],
);

describe("@tahap-6 struktur: whatsapp_templates — kunci, bentuk, nilai bawaan yang aman (fail-closed)", () => {
  it("unik per (waba_id, name, language): duplikat ditolak; nama sama beda bahasa atau beda WABA diterima (template milik WABA, bukan channel)", async () => {
    expect(await insTpl()).toBeNull();
    const dup = await insTpl();
    expect(dup?.code).toBe("23505");
    expect(dup?.constraint).toBe("whatsapp_templates_unique");
    expect(await insTpl({ language: "en_US" })).toBeNull();          // bahasa lain
    expect(await insTpl({ waba: WABA_2 })).toBeNull();               // WABA lain
    expect(await insTpl({ name: "contoh_lain" })).toBeNull();        // nama lain
    expect((await insTpl({ status: "REJECTED", category: "MARKETING" }))?.constraint).toBe("whatsapp_templates_unique"); // status/kategori TIDAK ikut kunci
    expect((await q("select count(*)::int n from whatsapp_templates"))[0].n).toBe(4);
  });

  it("nama: hanya huruf kecil, angka, garis bawah, 1–512 karakter (CHECK whatsapp_templates_name)", async () => {
    for (const bad of ["Halo", "halo dunia", "halo-dunia", "", "halo.dunia", "halo\n", "salam!", "a".repeat(513)]) {
      expect((await insTpl({ name: bad }))?.constraint, JSON.stringify(bad).slice(0, 24)).toBe("whatsapp_templates_name");
    }
    for (const ok of ["halo", "halo_1", "0_awal", "a".repeat(512)]) expect(await insTpl({ name: ok }), ok.slice(0, 12)).toBeNull();
  });

  it("bahasa: 2–16 karakter (CHECK whatsapp_templates_language)", async () => {
    for (const bad of ["i", "", "x".repeat(17)]) expect((await insTpl({ language: bad }))?.constraint, JSON.stringify(bad).slice(0, 24)).toBe("whatsapp_templates_language");
    for (const ok of ["id", "en_US", "x".repeat(16)]) expect(await insTpl({ language: ok }), ok).toBeNull();
  });

  it("parameter_format hanya POSITIONAL atau NAMED (CHECK whatsapp_templates_format); nilai lain, huruf kecil, atau kosong ditolak", async () => {
    for (const bad of ["positional", "named", "LAINNYA", ""]) expect((await insTpl({ name: `contoh_${bad.length}_${bad.slice(0, 3).toLowerCase()}`, format: bad }))?.constraint, JSON.stringify(bad)).toBe("whatsapp_templates_format");
    expect(await insTpl({ name: "contoh_pos", format: "POSITIONAL" })).toBeNull();
    expect(await insTpl({ name: "contoh_named", format: "NAMED" })).toBeNull();
  });

  it("kolom wajib: waba_id, name, language, category, status tidak boleh NULL (23502)", async () => {
    const base = { waba_id: WABA, name: "contoh_salam", language: "id", category: "UTILITY", status: "APPROVED" };
    for (const col of Object.keys(base) as (keyof typeof base)[]) {
      const cols = Object.keys(base).filter((c) => c !== col);
      const e = await err(`insert into whatsapp_templates(${cols.join(",")}) values(${cols.map((_, i) => `$${i + 1}`).join(",")})`, cols.map((c) => base[c as keyof typeof base]));
      expect(e?.code, col).toBe("23502");
    }
  });

  it("nilai bawaan AMAN: supported = false (tidak dapat dikirim sampai dianalisis kode), parameter_format POSITIONAL, components [] , param_spec {}, tanpa alasan/penghapusan, waktu terisi", async () => {
    await ownerQuery("insert into whatsapp_templates(waba_id, name, language, category, status) values($1,'contoh_polos','id','UTILITY','PENDING')", [WABA]);
    const [r] = await q("select * from whatsapp_templates");
    expect(r).toMatchObject({ supported: false, parameter_format: "POSITIONAL", components: [], param_spec: {}, unsupported_reason: null, removed_at: null, meta_template_id: null, status: "PENDING" });
    expect(r.components).toEqual([]);
    expect(r.param_spec).toEqual({});
    for (const c of ["first_seen_at", "last_synced_at", "updated_at"]) expect(r[c], c).toBeInstanceOf(Date);
    expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("status disimpan teks mentah (himpunan nilai Meta terbuka); komponen JSON disimpan dan dibaca utuh", async () => {
    const components = [{ type: "HEADER", format: "TEXT", text: "Info {{1}}" }, { type: "BODY", text: "Halo {{1}} (CONTOH)" }, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Ya" }] }];
    for (const s of ["APPROVED", "PENDING", "REJECTED", "PAUSED", "DISABLED", "IN_APPEAL", "STATUS_BARU_DARI_META"]) {
      expect(await err("insert into whatsapp_templates(waba_id, name, language, category, status, components, param_spec, supported) values($1,$2,'id','UTILITY',$3,$4::jsonb,$5::jsonb,true)",
        [WABA, `contoh_${s.toLowerCase()}`, s, JSON.stringify(components), JSON.stringify({ header: 1, body: 1 })]), s).toBeNull();
    }
    const rows = await q("select status, components, param_spec, supported from whatsapp_templates order by name");
    expect(rows).toHaveLength(7);
    for (const r of rows) expect(r).toMatchObject({ components, param_spec: { header: 1, body: 1 }, supported: true });
  });

  it("indeks: unik (waba_id, name, language) dan pencarian (waba_id, status)", async () => {
    const idx = await q("select indexname, indexdef from pg_indexes where tablename = 'whatsapp_templates' and indexname like 'whatsapp_templates_%' order by indexname");
    const byName = Object.fromEntries(idx.map((i) => [i.indexname as string, i.indexdef as string]));
    expect(byName["whatsapp_templates_unique"]).toMatch(/UNIQUE INDEX .*\(waba_id, name, language\)/);
    expect(byName["whatsapp_templates_waba_idx"]).toMatch(/\(waba_id, status\)/);
    expect(byName["whatsapp_templates_waba_idx"]).not.toMatch(/UNIQUE/);
  });

  it("resetDb mengosongkan tabel baru (pembantu uji ikut mencakup Tahap 6; tes lain tidak mewarisi baris)", async () => {
    expect(await insTpl()).toBeNull();
    expect((await q("select count(*)::int n from whatsapp_templates"))[0].n).toBe(1);
    await resetDb();
    expect((await q("select count(*)::int n from whatsapp_templates"))[0].n).toBe(0);
  });

  it("peran aplikasi dapat membaca/menambah/mengubah template (hak runtime) tetapi tidak dapat membuat tabel", async () => {
    const app = new Client({ connectionString: TEST_APP_URL });
    await app.connect();
    try {
      await app.query("insert into whatsapp_templates(waba_id, name, language, category, status) values($1,'contoh_aplikasi','id','UTILITY','APPROVED')", [WABA]);
      expect((await app.query("select count(*)::int n from whatsapp_templates")).rows[0].n).toBe(1);
      await app.query("update whatsapp_templates set status = 'PAUSED', updated_at = now() where name = 'contoh_aplikasi'");
      expect((await app.query("select status from whatsapp_templates")).rows[0].status).toBe("PAUSED");
      expect(((await app.query("create table z6(a int)").catch((e) => e)) as { code?: string }).code).toBe("42501");
    } finally { await app.end(); }
  });
});

describe("@tahap-6 struktur: messages.template_name/template_language + CHECK messages_template_shape", () => {
  async function chat() {
    const channel = await makeChannel("Kemitraan — contoh", "Kemitraan");
    const [c] = await q("insert into contacts(display_name) values('Kontak') returning id");
    const [v] = await q("insert into conversations(contact_id, channel_id) values($1,$2) returning id", [c.id, channel.id]);
    return { channel, conv: v.id as string };
  }
  type M = { direction: string; source: string; type: string; name: string | null; lang: string | null; history: boolean };
  const insMsg = (ctx: { channel: { id: string }; conv: string }, o: Partial<M> = {}) => err(
    `insert into messages(conversation_id, channel_id, direction, source, type, body, is_history, template_name, template_language) values($1,$2,$3,$4,$5,'isi sintetis',$6,$7,$8)`,
    [ctx.conv, ctx.channel.id, o.direction ?? "keluar", o.source ?? "te_one", o.type ?? "text", o.history ?? false, o.name ?? null, o.lang ?? null],
  );
  const SHAPE = "messages_template_shape";

  it("kolom ada, bertipe text, boleh NULL, tanpa nilai bawaan; pesan lama/biasa tetap sah (keduanya NULL)", async () => {
    const cols = await q("select column_name, data_type, is_nullable, column_default from information_schema.columns where table_name = 'messages' and column_name in ('template_name','template_language') order by column_name");
    expect(cols).toEqual([
      { column_name: "template_language", data_type: "text", is_nullable: "YES", column_default: null },
      { column_name: "template_name", data_type: "text", is_nullable: "YES", column_default: null },
    ]);
    const ctx = await chat();
    expect(await insMsg(ctx)).toBeNull();                                               // keluar/te_one/text biasa
    expect(await insMsg(ctx, { direction: "masuk", source: "pelanggan" })).toBeNull();  // masuk biasa
    expect(await insMsg(ctx, { source: "ai" })).toBeNull();                             // balasan AI biasa
    expect(await insMsg(ctx, { source: "whatsapp_business_app" })).toBeNull();          // echo biasa
    expect(await insMsg(ctx, { direction: "masuk", source: "history", history: true })).toBeNull(); // history biasa
    expect(await insMsg(ctx, { type: "image" })).toBeNull();                            // media biasa
  });

  it("kombinasi SAH diterima: pesan keluar TE One bertipe text dengan nama DAN bahasa template", async () => {
    const ctx = await chat();
    expect(await insMsg(ctx, { name: "contoh_salam", lang: "id" })).toBeNull();
    expect(await insMsg(ctx, { name: "contoh_salam", lang: "en_US" })).toBeNull();
    const rows = await q("select template_name, template_language, type, source, direction from messages where template_name is not null order by template_language");
    expect(rows).toEqual([
      { template_name: "contoh_salam", template_language: "en_US", type: "text", source: "te_one", direction: "keluar" },
      { template_name: "contoh_salam", template_language: "id", type: "text", source: "te_one", direction: "keluar" },
    ]);
  });

  it("nama tanpa bahasa ditolak; bahasa tanpa nama ditolak (berpasangan)", async () => {
    const ctx = await chat();
    expect((await insMsg(ctx, { name: "contoh_salam", lang: null }))?.constraint).toBe(SHAPE);
    expect((await insMsg(ctx, { name: null, lang: "id" }))?.constraint).toBe(SHAPE);
    expect((await q("select count(*)::int n from messages"))[0].n).toBe(0);
  });

  it("penanda template pada pesan MASUK ditolak (pelanggan maupun history); pelanggan tidak pernah 'mengirim template'", async () => {
    const ctx = await chat();
    expect((await insMsg(ctx, { direction: "masuk", source: "pelanggan", name: "contoh_salam", lang: "id" }))?.constraint).toBe(SHAPE);
    expect((await insMsg(ctx, { direction: "masuk", source: "history", history: true, name: "contoh_salam", lang: "id" }))?.constraint).toBe(SHAPE);
  });

  it("penanda template pada sumber selain TE One ditolak: ai, whatsapp_business_app (echo), history keluar", async () => {
    const ctx = await chat();
    expect((await insMsg(ctx, { source: "ai", name: "contoh_salam", lang: "id" }))?.constraint).toBe(SHAPE);
    expect((await insMsg(ctx, { source: "whatsapp_business_app", name: "contoh_salam", lang: "id" }))?.constraint).toBe(SHAPE);
    expect((await insMsg(ctx, { source: "history", history: true, name: "contoh_salam", lang: "id" }))?.constraint).toBe(SHAPE);
  });

  it("penanda template pada tipe selain text ditolak: image, document, unsupported (isi template selalu teks hasil render)", async () => {
    const ctx = await chat();
    for (const type of ["image", "document", "unsupported"]) expect((await insMsg(ctx, { type, name: "contoh_salam", lang: "id" }))?.constraint, type).toBe(SHAPE);
  });

  it("aturan yang sama berlaku pada UPDATE: pesan masuk/AI/media yang sudah ada tidak dapat diberi penanda template belakangan; menghapus salah satu sisi pasangan ditolak", async () => {
    const ctx = await chat();
    await insMsg(ctx, { direction: "masuk", source: "pelanggan" });
    await insMsg(ctx, { source: "ai" });
    await insMsg(ctx, { type: "image" });
    await insMsg(ctx, { name: "contoh_salam", lang: "id" });
    expect((await err("update messages set template_name = 'contoh_salam', template_language = 'id' where direction = 'masuk'"))?.constraint).toBe(SHAPE);
    expect((await err("update messages set template_name = 'contoh_salam', template_language = 'id' where source = 'ai'"))?.constraint).toBe(SHAPE);
    expect((await err("update messages set template_name = 'contoh_salam', template_language = 'id' where type = 'image'"))?.constraint).toBe(SHAPE);
    expect((await err("update messages set template_language = null where template_name is not null"))?.constraint).toBe(SHAPE);
    expect((await err("update messages set template_name = null where template_language is not null"))?.constraint).toBe(SHAPE);
    expect(await err("update messages set template_name = null, template_language = null where template_name is not null")).toBeNull(); // melepas keduanya sekaligus sah
  });
});

describe("@tahap-6 struktur: tanpa ON DELETE CASCADE pada tabel baru dan pada messages", () => {
  it("whatsapp_templates tidak punya FK sama sekali dan tidak dirujuk tabel lain; FK pada messages tidak ada yang CASCADE", async () => {
    const fks = await q("select conrelid::regclass::text rel, confrelid::regclass::text ref from pg_constraint where contype = 'f' and (conrelid = 'whatsapp_templates'::regclass or confrelid = 'whatsapp_templates'::regclass)");
    expect(fks).toEqual([]);
    const msgFks = await q("select conname, confdeltype from pg_constraint where contype = 'f' and conrelid = 'messages'::regclass");
    expect(msgFks.length).toBeGreaterThan(0);
    for (const f of msgFks) expect(f.confdeltype, f.conname).not.toBe("c"); // 'c' = CASCADE; 'a' = NO ACTION
  });
});
