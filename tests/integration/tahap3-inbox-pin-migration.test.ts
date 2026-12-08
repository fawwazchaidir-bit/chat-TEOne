/**
 * Migrasi 0018 (ADR-0035): tabel `conversation_pins` + kolom `conversation_reads.marked_unread`. Expand-only; diuji pada DATABASE KOSONG dan pada
 * SNAPSHOT 0000–0017 + data contoh → 0018 (data lama utuh, diulang = idempoten). Data SINTETIS.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { closeDb } from "@/db/client";
import { runMigrations } from "../../scripts/migrate";
import { ownerQuery, resetDb } from "../helpers/db";
import { TEST_ADMIN_URL, TEST_DB_HOST } from "../test-env";

afterAll(closeDb);
beforeEach(async () => { await resetDb(); });
const SNAP = "teone_snap18";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL = readFileSync("drizzle/0018_tahap3_inbox_pin_belum_dibaca.sql", "utf8");
const code = async (sql: string, args: unknown[] = []) => { try { await ownerQuery(sql, args); return "ok"; } catch (e) { return (e as { code?: string }).code ?? "?"; } };

describe("@tahap-3 migrasi 0018 (sematan + belum dibaca manual): berkas SQL", () => {
  it("expand-only: satu tabel baru + satu kolom ber-default; tanpa DROP/TRUNCATE/RENAME/ALTER COLUMN/DML", () => {
    expect([...SQL.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(["conversation_pins"]);
    expect([...SQL.matchAll(/ALTER TABLE "(\w+)" ADD COLUMN "(\w+)" boolean DEFAULT false NOT NULL/g)].map((m) => `${m[1]}.${m[2]}`)).toEqual(["conversation_reads.marked_unread"]);
    expect(SQL).not.toMatch(/DROP (TABLE|COLUMN|CONSTRAINT)|TRUNCATE|RENAME|ALTER COLUMN|\bINSERT\b|\bDELETE FROM\b|\bUPDATE\s+"/i);
  });
  it("jurnal: 0018 berurutan setelah 0017", () => {
    expect(JOURNAL.entries.find((e) => e.idx === 17)?.tag).toBe("0017_tahap4_isi_escalated_at");
    expect(JOURNAL.entries.find((e) => e.idx === 18)?.tag).toBe("0018_tahap3_inbox_pin_belum_dibaca");
  });
});

describe("@tahap-3 migrasi 0018: database kosong", () => {
  it("conversation_pins: kunci (pengguna, percakapan) unik; FK ke pengguna dan percakapan; marked_unread bawaan false", async () => {
    const ch = (await ownerQuery("insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true) returning id")).rows[0].id as string;
    const ct = (await ownerQuery("insert into contacts(display_name) values ('Peserta Uji') returning id")).rows[0].id as string;
    const cv = (await ownerQuery("insert into conversations(contact_id, channel_id) values ($1,$2) returning id", [ct, ch])).rows[0].id as string;
    const u = (await ownerQuery("insert into users(email, name, password_hash) values ('uji-pin@contoh.invalid','Uji','x') returning id")).rows[0].id as string;
    expect(await code("insert into conversation_pins(user_id, conversation_id) values ($1,$2)", [u, cv])).toBe("ok");
    expect(await code("insert into conversation_pins(user_id, conversation_id) values ($1,$2)", [u, cv])).toBe("23505");
    expect(await code("insert into conversation_pins(user_id, conversation_id) values ($1,$2)", [u, "00000000-0000-4000-8000-000000000000"])).toBe("23503");
    expect(await code("insert into conversation_pins(user_id, conversation_id) values ($1,$2)", ["00000000-0000-4000-8000-000000000000", cv])).toBe("23503");
    await ownerQuery("insert into conversation_reads(user_id, conversation_id) values ($1,$2)", [u, cv]);
    expect((await ownerQuery("select marked_unread from conversation_reads")).rows[0].marked_unread).toBe(false);
  });
});

describe("@tahap-3 migrasi 0018: snapshot 0000–0017 + data contoh → 0018", () => {
  it("data lama utuh (batas baca tidak berubah, marked_unread false); tabel/kolom baru dapat dipakai; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig18-"));
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo17 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 17) };
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo17));
      for (const e of upTo17.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(`
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true);
        insert into contacts(display_name) values ('Peserta Uji');
        insert into conversations(contact_id, channel_id) select c.id, ch.id from contacts c, channels ch;
        insert into users(email, name, password_hash) values ('uji-snap@contoh.invalid','Uji','x');
        insert into conversation_reads(user_id, conversation_id, last_read_at) select u.id, c.id, '2026-12-01T00:00:00Z' from users u, conversations c where u.email = 'uji-snap@contoh.invalid';`);
      expect((await pool.query("select to_regclass('public.conversation_pins') t")).rows[0].t).toBeNull();
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      const r = (await o.query("select last_read_at, marked_unread from conversation_reads")).rows;
      expect(r).toHaveLength(1);
      expect((r[0].last_read_at as Date).toISOString()).toBe("2026-12-01T00:00:00.000Z");
      expect(r[0].marked_unread).toBe(false);
      await o.query("insert into conversation_pins(user_id, conversation_id) select user_id, conversation_id from conversation_reads");
      await o.query("update conversation_reads set marked_unread = true");
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // idempoten
      expect((await o.query("select count(*)::int n from conversation_pins")).rows[0].n).toBe(1);
      expect((await o.query("select marked_unread from conversation_reads")).rows[0].marked_unread).toBe(true);
    } finally { await o.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
