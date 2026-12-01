/**
 * Migrasi 0013 (Tahap 4 butir 9): kolom `ai_runs.redactions` + penjaga TE030 diperluas. Diuji pada DATABASE KOSONG dan pada SNAPSHOT 0000–0012 + baris `ai_runs` lama → 0012.
 * Maju saja, expand-only (satu kolom dengan nilai bawaan). Data SINTETIS.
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
const SNAP = "teone_snap13";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL_0013 = readFileSync("drizzle/0013_tahap4_minimisasi_data.sql", "utf8");

describe("@tahap-4 migrasi 0013: berkas SQL", () => {
  it("expand-only: hanya menambah satu kolom ber-default pada ai_runs + mengganti fungsi penjaga; tanpa DROP/TRUNCATE/RENAME/ALTER COLUMN/DML", () => {
    expect(SQL_0013).not.toMatch(/\b(DROP|TRUNCATE|RENAME)\b|ALTER COLUMN|\bINSERT\b|\bDELETE FROM\b|\bUPDATE\s+"/i);
    expect([...SQL_0013.matchAll(/ALTER TABLE "(\w+)" ADD COLUMN "(\w+)"/g)].map((m) => `${m[1]}.${m[2]}`)).toEqual(["ai_runs.redactions"]);
    expect(SQL_0013).toContain("DEFAULT '{}'::jsonb NOT NULL");
    expect([...new Set([...SQL_0013.matchAll(/ERRCODE = '(TE\d{3})'/g)].map((m) => m[1]))]).toEqual(["TE030"]);
    expect(SQL_0013).toContain("NEW.redactions <> OLD.redactions");
  });
  it("jurnal: 0013 berurutan setelah 0012", () => {
    expect(JOURNAL.entries.find((e) => e.idx === 12)?.tag).toBe("0012_tahap4_penjaga_biaya");
    expect(JOURNAL.entries.find((e) => e.idx === 13)?.tag).toBe("0013_tahap4_minimisasi_data");
  });
});

describe("@tahap-4 migrasi 0013: database kosong", () => {
  it("kolom ada, bertipe jsonb, NOT NULL, bawaan '{}'; penjaga memuat perbandingan redactions", async () => {
    const c = (await ownerQuery("select data_type, is_nullable, column_default from information_schema.columns where table_name='ai_runs' and column_name='redactions'")).rows[0];
    expect(c).toMatchObject({ data_type: "jsonb", is_nullable: "NO" });
    expect(c.column_default).toContain("'{}'");
    expect((await ownerQuery("select prosrc from pg_proc where proname = 'te_ai_run_guard'")).rows[0].prosrc).toContain("redactions");
  });
});

describe("@tahap-4 migrasi 0013: snapshot 0000–0012 + data contoh → 0013", () => {
  it("baris ai_runs lama tetap (0 kehilangan data) dan memperoleh redactions = {}; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig12-"));
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo12 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 12) };
      expect(upTo12.entries).toHaveLength(13);
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo12));
      for (const e of upTo12.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query("insert into ai_runs(purpose,environment,provider,requested_model,status,finished_at,total_tokens) values('probe','test','mock','m','ok',now(),7)");
      expect((await pool.query("select count(*)::int n from information_schema.columns where table_name='ai_runs' and column_name='redactions'")).rows[0].n, "belum ada sebelum 0013").toBe(0);
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      const r = (await o.query("select total_tokens, redactions from ai_runs")).rows;
      expect(r).toEqual([{ total_tokens: 7, redactions: {} }]);
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
    } finally { await o.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
