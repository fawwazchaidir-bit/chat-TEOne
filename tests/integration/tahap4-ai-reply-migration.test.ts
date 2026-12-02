/**
 * Migrasi 0014 (Tahap 4 butir 10): jenis job `ai_reply` diizinkan pada `automation_jobs` (CHECK diperluas, data lama tidak tersentuh). Diuji pada DATABASE KOSONG dan pada
 * SNAPSHOT 0000–0013 + job `ai_sim` lama → 0014. Maju saja. Data SINTETIS.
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
const SNAP = "teone_snap14";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL = readFileSync("drizzle/0014_tahap4_ai_reply_job.sql", "utf8");

describe("@tahap-4 migrasi 0014 (jenis job ai_reply): berkas SQL", () => {
  it("hanya mengganti satu CHECK pada automation_jobs; tanpa menghapus tabel/kolom/data; tanpa DML", () => {
    expect([...SQL.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(["automation_jobs", "automation_jobs"]);
    expect(SQL).toContain('DROP CONSTRAINT "automation_jobs_kind"');
    expect(SQL).toContain("CHECK (\"automation_jobs\".\"kind\" IN ('ai_sim','ai_reply'))");
    expect(SQL).not.toMatch(/DROP (TABLE|COLUMN)|TRUNCATE|RENAME|\bINSERT\b|\bDELETE FROM\b|\bUPDATE\s+"/i);
  });
  it("jurnal: 0014 berurutan setelah 0013", () => {
    expect(JOURNAL.entries.find((e) => e.idx === 13)?.tag).toBe("0013_tahap4_minimisasi_data");
    expect(JOURNAL.entries.find((e) => e.idx === 14)?.tag).toBe("0014_tahap4_ai_reply_job");
  });
});

describe("@tahap-4 migrasi 0014: database kosong", () => {
  it("CHECK menerima 'ai_sim' dan 'ai_reply' dan menolak jenis lain", async () => {
    const def = (await ownerQuery("select pg_get_constraintdef(oid) d from pg_constraint where conname = 'automation_jobs_kind'")).rows[0].d as string;
    expect(def).toContain("ai_sim");
    expect(def).toContain("ai_reply");
    const code = async (kind: string) => { try { await ownerQuery("insert into automation_jobs(kind, conversation_id, channel_id, trigger_message_id, ai_version) values($1, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 0)", [kind]); return null; } catch (e) { return (e as { code?: string }).code ?? "?"; } };
    expect(await code("jenis_lain")).toBe("23514"); // CHECK ditolak sebelum FK
  });
});

describe("@tahap-4 migrasi 0014: snapshot 0000–0013 + data contoh → 0014", () => {
  it("job ai_sim lama tetap utuh; 'ai_reply' kini sah; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig14-"));
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo13 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 13) };
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo13));
      for (const e of upTo13.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(`
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true);
        insert into contacts(display_name) values ('Peserta Uji');
        insert into conversations(contact_id, channel_id) select c.id, ch.id from contacts c, channels ch;
        insert into messages(conversation_id, channel_id, direction, source, type, body) select id, channel_id, 'masuk','pelanggan','text','halo' from conversations;
        insert into automation_jobs(kind, conversation_id, channel_id, trigger_message_id, ai_version, payload) select 'ai_sim', m.conversation_id, m.channel_id, m.id, 0, '{}' from messages m;`);
      expect((await pool.query("select pg_get_constraintdef(oid) d from pg_constraint where conname = 'automation_jobs_kind'")).rows[0].d).not.toContain("ai_reply");
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect((await o.query("select kind, status from automation_jobs")).rows).toEqual([{ kind: "ai_sim", status: "menunggu" }]);
      const j = (await o.query("select conversation_id, channel_id, trigger_message_id from automation_jobs")).rows[0];
      await o.query("insert into messages(conversation_id, channel_id, direction, source, type, body) values($1,$2,'masuk','pelanggan','text','halo lagi')", [j.conversation_id, j.channel_id]);
      const m2 = (await o.query("select id from messages where body='halo lagi'")).rows[0].id;
      await o.query("insert into automation_jobs(kind, conversation_id, channel_id, trigger_message_id, ai_version, payload) values('ai_reply',$1,$2,$3,0,'{}')", [j.conversation_id, j.channel_id, m2]);
      expect((await o.query("select kind from automation_jobs order by kind")).rows.map((r) => r.kind)).toEqual(["ai_reply", "ai_sim"]);
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // idempoten
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
    } finally { await o.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
