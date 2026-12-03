/**
 * Migrasi 0015 (Tahap 4 butir 12): tabel `ai_escalations` + penjaga TE032 (tidak dihapus; identitas/ringkasan tetap; status pengantar hanya maju). Diuji pada DATABASE KOSONG dan pada
 * SNAPSHOT 0000–0014 + data contoh → 0015. Maju saja (expand-only). Data SINTETIS.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { closeDb } from "@/db/client";
import { runMigrations } from "../../scripts/migrate";
import { ownerQuery } from "../helpers/db";
import { TEST_ADMIN_URL, TEST_DB_HOST } from "../test-env";

afterAll(closeDb);
const SNAP = "teone_snap15";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL = readFileSync("drizzle/0015_tahap4_eskalasi_ai.sql", "utf8");

describe("@tahap-4 migrasi 0015 (ai_escalations): berkas SQL", () => {
  it("expand-only: satu tabel baru + trigger penjaga; tanpa DROP TABLE/COLUMN, TRUNCATE, RENAME, ALTER COLUMN, atau DML; kode galat TE032", () => {
    expect([...SQL.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(["ai_escalations"]);
    expect(SQL).not.toMatch(/DROP (TABLE|COLUMN|CONSTRAINT)|TRUNCATE|RENAME|ALTER COLUMN|\bINSERT\b|\bDELETE FROM\b|\bUPDATE\s+"/i);
    expect([...new Set([...SQL.matchAll(/ERRCODE = '(TE\d{3})'/g)].map((m) => m[1]))]).toEqual(["TE032"]);
    expect(SQL).toContain("CREATE TRIGGER ai_escalations_guard BEFORE UPDATE OR DELETE");
  });
  it("jurnal: 0015 berurutan setelah 0014", () => {
    expect(JOURNAL.entries.find((e) => e.idx === 14)?.tag).toBe("0014_tahap4_ai_reply_job");
    expect(JOURNAL.entries.find((e) => e.idx === 15)?.tag).toBe("0015_tahap4_eskalasi_ai");
  });
});

async function seedConversation() {
  const ch = (await ownerQuery("insert into channels(name,function_label,integration_kind,environment,is_sample) values ($1,'Admisi','cloud_api_coexistence','development',true) returning id", [`Admisi — contoh ${Math.random().toString(36).slice(2, 8)}`])).rows[0].id as string;
  const ct = (await ownerQuery("insert into contacts(display_name) values ('Peserta Uji') returning id")).rows[0].id as string;
  const cv = (await ownerQuery("insert into conversations(contact_id, channel_id) values ($1,$2) returning id", [ct, ch])).rows[0].id as string;
  return { ch, cv };
}
const SUMMARY = JSON.stringify({ v: 1, fields: {}, pemicu: "x", status: "ESKALASI", tag: "-", prioritas: "-", catatan: "-" });
const code = async (sql: string, args: unknown[] = []) => { try { await ownerQuery(sql, args); return "ok"; } catch (e) { return (e as { code?: string }).code ?? "?"; } };

describe("@tahap-4 migrasi 0015: database kosong", () => {
  it("CHECK menolak jenis/alasan/status tak dikenal, tidak_ada_respon yang mengirim pesan, dan pesan pada eskalasi yang gagal dirutekan", async () => {
    const { ch, cv } = await seedConversation();
    const ins = (cols: string, vals: string) => code(`insert into ai_escalations(conversation_id, channel_id, summary, ${cols}) values ($1,$2,$3::jsonb, ${vals})`, [cv, ch, SUMMARY]);
    expect(await ins("kind, reason", "'eskalasi','default'")).toBe("ok");
    expect(await ins("kind, reason", "'lain','default'")).toBe("23514");
    expect(await ins("kind, reason", "'eskalasi','ngawur'")).toBe("23514");
    expect(await ins("kind, reason, intro_status", "'eskalasi','default','aneh'")).toBe("23514");
    expect(await ins("kind, reason, intro_status", "'tidak_ada_respon','tidak_ada_respon','belum'")).toBe("23514"); // pelanggan diam: tanpa pesan (D-31)
    expect(await ins("kind, reason, intro_status", "'tidak_ada_respon','tidak_ada_respon','dilewati'")).toBe("ok");
  });
  it("penjaga TE032: tidak dapat dihapus; identitas/ringkasan tetap; status pengantar hanya maju dan final tidak berubah; pesan pengantar tidak diganti; indeks unik per job/pemicu", async () => {
    const { ch, cv } = await seedConversation();
    const row = (await ownerQuery("insert into ai_escalations(conversation_id, channel_id, reason, summary, routed) values ($1,$2,'keluhan',$3::jsonb, true) returning id", [cv, ch, SUMMARY])).rows[0].id as string;
    expect(await code("delete from ai_escalations where id=$1", [row])).toBe("TE032");
    for (const set of ["reason='default'", "kind='tidak_ada_respon'", "routed=false", "summary='{}'::jsonb", "ai_version_after=9", "conversation_id=gen_random_uuid()", "created_at=now()-interval '1 day'"]) {
      expect(await code(`update ai_escalations set ${set} where id=$1`, [row]), set).toMatch(/TE032|23503|23514/);
    }
    expect(await code("update ai_escalations set intro_status='diproses' where id=$1", [row])).toBe("ok");
    expect(await code("update ai_escalations set intro_status='belum' where id=$1", [row])).toBe("TE032");
    const msg = (await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status, idempotency_key) values ($1,$2,'keluar','ai','text','x','diproses','esc-uji') returning id", [cv, ch])).rows[0].id as string;
    expect(await code("update ai_escalations set intro_message_id=$2 where id=$1", [row, msg])).toBe("ok");
    expect(await code("update ai_escalations set intro_message_id=null where id=$1", [row])).toBe("TE032");
    expect(await code("update ai_escalations set intro_status='terkirim' where id=$1", [row])).toBe("ok");
    expect(await code("update ai_escalations set intro_status='gagal' where id=$1", [row])).toBe("TE032"); // final
    // indeks unik parsial: satu eskalasi per job; satu catatan diam per pesan pemicu
    const job = (await ownerQuery("insert into automation_jobs(kind, conversation_id, channel_id, trigger_message_id, ai_version, payload) values ('ai_reply',$1,$2,$3,0,'{}') returning id", [cv, ch, msg])).rows[0].id as string;
    expect(await code("insert into ai_escalations(conversation_id, channel_id, reason, summary, job_id) values ($1,$2,'default',$3::jsonb,$4)", [cv, ch, SUMMARY, job])).toBe("ok");
    expect(await code("insert into ai_escalations(conversation_id, channel_id, reason, summary, job_id) values ($1,$2,'default',$3::jsonb,$4)", [cv, ch, SUMMARY, job])).toBe("23505");
    const silent = "insert into ai_escalations(conversation_id, channel_id, kind, reason, summary, trigger_message_id, intro_status) values ($1,$2,'tidak_ada_respon','tidak_ada_respon',$3::jsonb,$4,'dilewati')";
    expect(await code(silent, [cv, ch, SUMMARY, msg])).toBe("ok");
    expect(await code(silent, [cv, ch, SUMMARY, msg])).toBe("23505");
  });
});

describe("@tahap-4 migrasi 0015: snapshot 0000–0014 + data contoh → 0015", () => {
  it("data lama utuh; tabel baru dapat dipakai; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig15-"));
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo14 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 14) };
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo14));
      for (const e of upTo14.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(`
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true);
        insert into contacts(display_name) values ('Peserta Uji');
        insert into conversations(contact_id, channel_id) select c.id, ch.id from contacts c, channels ch;
        insert into messages(conversation_id, channel_id, direction, source, type, body) select id, channel_id, 'masuk','pelanggan','text','halo' from conversations;
        insert into automation_jobs(kind, conversation_id, channel_id, trigger_message_id, ai_version, payload) select 'ai_reply', m.conversation_id, m.channel_id, m.id, 0, '{}' from messages m;`);
      expect((await pool.query("select to_regclass('public.ai_escalations') t")).rows[0].t).toBeNull();
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect((await o.query("select kind, status from automation_jobs")).rows).toEqual([{ kind: "ai_reply", status: "menunggu" }]);
      const j = (await o.query("select id, conversation_id, channel_id from automation_jobs")).rows[0];
      await o.query("insert into ai_escalations(conversation_id, channel_id, reason, summary, job_id) values($1,$2,'default',$3::jsonb,$4)", [j.conversation_id, j.channel_id, SUMMARY, j.id]);
      expect((await o.query("select count(*)::int n from ai_escalations")).rows[0].n).toBe(1);
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // idempoten
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect((await o.query("select count(*)::int n from ai_escalations")).rows[0].n).toBe(1);
    } finally { await o.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
