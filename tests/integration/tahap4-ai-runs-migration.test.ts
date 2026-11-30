/**
 * Migrasi 0011 (Tahap 4 butir 7): tabel `ai_runs` + penjaga append-only (TE030). Diuji pada DATABASE KOSONG dan pada SNAPSHOT 0000–0010 + data contoh → 0011.
 * Maju saja, expand-only. Data SINTETIS.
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
const SNAP = "teone_snap11";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL_0011 = readFileSync("drizzle/0011_tahap4_ai_runs.sql", "utf8");

describe("@tahap-4 migrasi 0011: berkas SQL", () => {
  it("expand-only: tepat satu tabel baru + FK + indeks + satu fungsi/pemicu; tanpa DROP/TRUNCATE/RENAME/ALTER COLUMN/DML; kode galat TE030", () => {
    expect(SQL_0011).not.toMatch(/\b(DROP|TRUNCATE|RENAME)\b|ALTER COLUMN|SET NOT NULL|\bINSERT\b|\bDELETE FROM\b|\bUPDATE\s+"/i);
    expect([...SQL_0011.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(["ai_runs"]);
    expect([...SQL_0011.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]).every((t) => t === "ai_runs")).toBe(true); // hanya FK pada tabel baru
    expect([...new Set([...SQL_0011.matchAll(/ERRCODE = '(TE\d{3})'/g)].map((m) => m[1]))]).toEqual(["TE030"]);
    expect(SQL_0011).toContain("CREATE TRIGGER ai_runs_guard BEFORE UPDATE OR DELETE ON ai_runs");
  });
  it("jurnal: 0011 berurutan setelah 0010", () => {
    expect(JOURNAL.entries.find((e) => e.idx === 10)?.tag).toBe("0010_tahap4_kartu_jadwal");
    expect(JOURNAL.entries.find((e) => e.idx === 11)?.tag).toBe("0011_tahap4_ai_runs");
  });
  it("grants.sql mencabut DELETE/TRUNCATE ai_runs dari peran aplikasi (dibungkus agar aman pada skema lama)", () => {
    const g = readFileSync("db/grants.sql", "utf8");
    expect(g).toMatch(/to_regclass\('public\.ai_runs'\) IS NOT NULL THEN REVOKE DELETE, TRUNCATE ON ai_runs FROM teone_app/);
  });
});

describe("@tahap-4 migrasi 0011: database kosong", () => {
  it("tabel ada, nilai bawaan status 'berjalan', penjaga terpasang, kunci asing ke agent dan versi agent", async () => {
    expect((await ownerQuery("select to_regclass('ai_runs') r")).rows[0].r).not.toBeNull();
    expect((await ownerQuery("select column_default d from information_schema.columns where table_name='ai_runs' and column_name='status'")).rows[0].d).toContain("berjalan");
    expect((await ownerQuery("select tgname from pg_trigger where tgrelid = 'ai_runs'::regclass and not tgisinternal")).rows.map((r) => r.tgname)).toEqual(["ai_runs_guard"]);
    expect((await ownerQuery("select prosrc from pg_proc where proname = 'te_ai_run_guard'")).rows[0].prosrc).toContain("TE030");
    expect((await ownerQuery("select conname from pg_constraint where conrelid = 'ai_runs'::regclass and contype = 'f' order by conname")).rows.map((r) => r.conname)).toEqual(["ai_runs_agent_id_ai_agents_id_fk", "ai_runs_agent_version_id_ai_agent_versions_id_fk"]);
  });
});

describe("@tahap-4 migrasi 0011: snapshot 0000–0010 + data contoh → 0011", () => {
  it("0 kehilangan data; tabel baru kosong; tabel lama tidak berubah; peran aplikasi dapat menambah/menyelesaikan tetapi tidak menghapus; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig11-"));
    const before: Record<string, number> = {};
    const COUNTED = ["users", "channels", "contacts", "audit_log", "ai_agents", "ai_agent_versions", "program_cards", "program_batches", "knowledge_sources"];
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo10 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 10) };
      expect(upTo10.entries).toHaveLength(11);
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo10));
      for (const e of upTo10.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(readFileSync("db/grants.sql", "utf8")); // grants versi BARU pada skema lama: bagian ai_runs tidak boleh gagal (dibungkus)
      await pool.query(`
        insert into users(email,name,password_hash,is_super_admin,must_change_password) values ('a@contoh.test','A','x',true,false);
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true);
        insert into contacts(display_name) values ('Peserta Uji');
        insert into audit_log(actor_label, action, result) values ('uji','a.1','success');
        insert into ai_agents(name, is_sample) values ('Agen CONTOH', true);
        insert into ai_agent_versions(agent_id, version_no, config) select id, 1, '{}' from ai_agents;
        insert into program_cards(code, is_sample) values ('KPK-CONTOH', true);
        insert into program_batches(kode, batch_code, manual_status) values ('KPK-CONTOH','B-1','buka');
        insert into knowledge_sources(title, scope, kind, is_sample) values ('Panduan CONTOH','shared','teks', true);`);
      for (const t of COUNTED) before[t] = (await pool.query(`select count(*)::int n from ${t}`)).rows[0].n;
      expect((await pool.query("select to_regclass('ai_runs') r")).rows[0].r, "belum ada sebelum 0011").toBeNull();
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      for (const t of COUNTED) expect((await o.query(`select count(*)::int n from ${t}`)).rows[0].n, t).toBe(before[t]); // 0 kehilangan data
      expect((await o.query("select count(*)::int n from ai_runs")).rows[0].n).toBe(0);
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // idempoten
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      await o.query(readFileSync("db/grants.sql", "utf8")); // grants dijalankan ulang setelah migrasi: kini ai_runs ada
    } finally { await o.end(); }
    const app = new Client({ connectionString: url("teone_app", "app_test_pw") });
    await app.connect();
    try {
      const id = (await app.query("insert into ai_runs(purpose,environment,provider,requested_model) values('probe','test','mock','m') returning id")).rows[0].id;
      expect((await app.query("update ai_runs set status='ok', finished_at=now() where id=$1", [id])).rowCount).toBe(1);
      expect(((await app.query("delete from ai_runs where id=$1", [id]).catch((e) => e)) as { code?: string }).code).toBe("42501"); // hak DELETE dicabut
      expect(((await app.query("update ai_runs set total_tokens=1 where id=$1", [id]).catch((e) => e)) as { code?: string }).code).toBe("TE030"); // sudah selesai
    } finally { await app.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
