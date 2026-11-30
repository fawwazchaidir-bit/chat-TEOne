/**
 * Migrasi 0012 (Tahap 4 butir 8): tabel `ai_budget_trips` + penjaga TE031 + kolom `org_settings.ai_reply_limit_per_hour` (D-29).
 * Diuji pada DATABASE KOSONG dan pada SNAPSHOT 0000–0011 + data contoh → 0012. Maju saja, expand-only. Data SINTETIS.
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
const SNAP = "teone_snap12b";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL = readFileSync("drizzle/0012_tahap4_penjaga_biaya.sql", "utf8");

describe("@tahap-4 migrasi 0012 (penjaga biaya): berkas SQL", () => {
  it("expand-only: satu tabel baru + satu kolom ber-default + satu CHECK pada org_settings; tanpa DROP/TRUNCATE/RENAME/ALTER COLUMN/DML; kode galat TE031", () => {
    expect(SQL).not.toMatch(/\b(DROP|TRUNCATE|RENAME)\b|ALTER COLUMN|\bINSERT\b|\bDELETE FROM\b|\bUPDATE\s+"/i);
    expect([...SQL.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(["ai_budget_trips"]);
    expect([...SQL.matchAll(/ALTER TABLE "(\w+)" ADD COLUMN "(\w+)"/g)].map((m) => `${m[1]}.${m[2]}`)).toEqual(["org_settings.ai_reply_limit_per_hour"]);
    expect(SQL).toContain('"ai_reply_limit_per_hour" integer DEFAULT 20 NOT NULL');
    expect([...new Set([...SQL.matchAll(/ERRCODE = '(TE\d{3})'/g)].map((m) => m[1]))]).toEqual(["TE031"]);
    expect(SQL).toContain("CREATE TRIGGER ai_budget_trips_guard BEFORE UPDATE OR DELETE ON ai_budget_trips");
  });
  it("jurnal: 0012 berurutan setelah 0011; grants mencabut DELETE/TRUNCATE dari peran aplikasi (dibungkus agar aman pada skema lama)", () => {
    expect(JOURNAL.entries.find((e) => e.idx === 11)?.tag).toBe("0011_tahap4_ai_runs");
    expect(JOURNAL.entries.find((e) => e.idx === 12)?.tag).toBe("0012_tahap4_penjaga_biaya");
    expect(readFileSync("db/grants.sql", "utf8")).toMatch(/to_regclass\('public\.ai_budget_trips'\) IS NOT NULL THEN REVOKE DELETE, TRUNCATE ON ai_budget_trips FROM teone_app/);
  });
});

describe("@tahap-4 migrasi 0012: database kosong", () => {
  it("tabel + indeks unik parsial (satu catatan terbuka per lingkungan) + penjaga; org_settings.ai_reply_limit_per_hour bawaan 20 dengan CHECK 1–1000", async () => {
    expect((await ownerQuery("select to_regclass('ai_budget_trips') r")).rows[0].r).not.toBeNull();
    expect((await ownerQuery("select indexdef from pg_indexes where indexname='ai_budget_trips_open_idx'")).rows[0].indexdef).toMatch(/UNIQUE.*\(environment\).*WHERE \(resolved_at IS NULL\)/);
    expect((await ownerQuery("select tgname from pg_trigger where tgrelid='ai_budget_trips'::regclass and not tgisinternal")).rows.map((r) => r.tgname)).toEqual(["ai_budget_trips_guard"]);
    expect((await ownerQuery("select ai_reply_limit_per_hour h from org_settings")).rows[0].h).toBe(20);
    expect((await ownerQuery("select conname from pg_constraint where conrelid='org_settings'::regclass and conname='org_settings_ai_reply_limit'")).rows).toHaveLength(1);
  });
});

describe("@tahap-4 migrasi 0012: snapshot 0000–0011 + data contoh → 0012", () => {
  it("0 kehilangan data; org_settings lama memperoleh 20; tabel baru kosong; peran aplikasi dapat menambah/memperbarui tetapi tidak menghapus; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig12b-"));
    let before = 0;
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo11 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 11) };
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo11));
      for (const e of upTo11.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query("update org_settings set max_channels = 7, timezone = 'Asia/Makassar'");
      await pool.query("insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at) values('probe','test','mock','m','ok',now())");
      before = (await pool.query("select count(*)::int n from ai_runs")).rows[0].n;
      expect((await pool.query("select to_regclass('ai_budget_trips') r")).rows[0].r, "belum ada sebelum 0012").toBeNull();
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect((await o.query("select max_channels, timezone, ai_reply_limit_per_hour from org_settings")).rows[0]).toEqual({ max_channels: 7, timezone: "Asia/Makassar", ai_reply_limit_per_hour: 20 });
      expect((await o.query("select count(*)::int n from ai_runs")).rows[0].n).toBe(before);
      expect((await o.query("select count(*)::int n from ai_budget_trips")).rows[0].n).toBe(0);
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      await o.query(readFileSync("db/grants.sql", "utf8"));
    } finally { await o.end(); }
    const app = new Client({ connectionString: url("teone_app", "app_test_pw") });
    await app.connect();
    try {
      const id = (await app.query("insert into ai_budget_trips(environment,reason,spent_usd,limit_usd) values('test','batas_bulanan',20,20) returning id")).rows[0].id;
      expect((await app.query("update ai_budget_trips set acknowledged_at = now(), acknowledged_by = gen_random_uuid() where id=$1", [id])).rowCount).toBe(1);
      expect(((await app.query("delete from ai_budget_trips where id=$1", [id]).catch((e) => e)) as { code?: string }).code).toBe("42501"); // hak DELETE dicabut
      expect(((await app.query("update ai_budget_trips set spent_usd = 1 where id=$1", [id]).catch((e) => e)) as { code?: string }).code).toBe("TE031");
    } finally { await app.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
