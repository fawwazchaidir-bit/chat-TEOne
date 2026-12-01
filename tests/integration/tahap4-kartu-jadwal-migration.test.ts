/**
 * Migrasi 0010 (Tahap 4 butir 3): kolom metadata kartu, tabel `program_card_codes`, dan perluasan penjaga JADWAL AKTIF (TE023).
 * Diuji pada DATABASE KOSONG dan pada SNAPSHOT 0000–0009 + data contoh → 0010. Maju saja, expand-only. Data SINTETIS.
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
const SNAP = "teone_snap10";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL_0010 = readFileSync("drizzle/0010_tahap4_kartu_jadwal.sql", "utf8");
const NEW_COLS = ["program_type", "price_rule", "source_version", "source_updated_on", "review_due_on", "source_text", "source_name"];

describe("@tahap-4 migrasi 0010: berkas SQL", () => {
  it("expand-only: kolom NULL baru + 1 tabel + indeks + penggantian fungsi penjaga; tanpa DROP/TRUNCATE/RENAME/ALTER COLUMN/SET NOT NULL/DML", () => {
    expect(SQL_0010).not.toMatch(/\b(DROP|TRUNCATE|RENAME)\b|ALTER COLUMN|SET NOT NULL|\bINSERT\b|\bDELETE FROM\b|\bUPDATE\s+"/i);
    expect([...SQL_0010.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(["program_card_codes"]);
    expect([...SQL_0010.matchAll(/ALTER TABLE "program_card_versions" ADD COLUMN "(\w+)" (\w+)/g)].map((m) => m[1])).toEqual(NEW_COLS);
    expect(SQL_0010).toContain("CREATE OR REPLACE FUNCTION te_batch_guard()");
    expect([...new Set([...SQL_0010.matchAll(/ERRCODE = '(TE\d{3})'/g)].map((m) => m[1]))].sort()).toEqual(["TE020", "TE021", "TE022", "TE023"]);
  });
  it("jurnal: 0010 berurutan setelah 0009", () => {
    expect(JOURNAL.entries.find((e) => e.idx === 9)?.tag).toBe("0009_tahap4_program_batches");
    expect(JOURNAL.entries.find((e) => e.idx === 10)?.tag).toBe("0010_tahap4_kartu_jadwal");
  });
});

describe("@tahap-4 migrasi 0010: database kosong", () => {
  it("kolom baru nullable, tabel kode ada dengan kunci unik KODE tanpa membedakan huruf, fungsi penjaga memuat TE023", async () => {
    const cols = (await ownerQuery("select column_name, is_nullable from information_schema.columns where table_name='program_card_versions' and column_name = any($1) order by column_name", [NEW_COLS])).rows;
    expect(cols).toHaveLength(NEW_COLS.length);
    expect(cols.every((c) => c.is_nullable === "YES")).toBe(true);
    expect((await ownerQuery("select to_regclass('program_card_codes') r")).rows[0].r).not.toBeNull();
    expect((await ownerQuery("select indexdef from pg_indexes where indexname = 'program_card_codes_kode_unique'")).rows[0].indexdef).toMatch(/lower/);
    expect((await ownerQuery("select prosrc from pg_proc where proname = 'te_batch_guard'")).rows[0].prosrc).toContain("TE023");
  });
});

describe("@tahap-4 migrasi 0010: snapshot 0000–0009 + data contoh → 0010", () => {
  it("0 kehilangan data (kartu, versi, jadwal); kolom baru NULL pada baris lama; penjaga TE023 berlaku pada baris lama; peran aplikasi dapat memakai; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig10-"));
    const before: Record<string, number> = {};
    const COUNTED = ["users", "channels", "contacts", "audit_log", "program_cards", "program_card_versions", "program_batches", "ai_agents"];
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo9 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 9) };
      expect(upTo9.entries).toHaveLength(10);
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo9));
      for (const e of upTo9.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(readFileSync("db/grants.sql", "utf8"));
      await pool.query(`
        insert into users(email,name,password_hash,is_super_admin,must_change_password) values ('a@contoh.test','A','x',true,false);
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true);
        insert into contacts(display_name) values ('Peserta Uji');
        insert into audit_log(actor_label, action, result) values ('uji','a.1','success');
        insert into ai_agents(name, is_sample) values ('Agen CONTOH', true);
        insert into program_cards(code, is_sample) values ('KPK-CONTOH', true);
        insert into program_card_versions(program_card_id, version_no, name) select id, 1, 'Kartu CONTOH' from program_cards;
        insert into program_batches(kode, batch_code, manual_status, cutoff_at, price_text, publish_status, published_by, published_at)
          values ('KPK-CONTOH','B-1','buka', now() + interval '10 days', 'Rp1.000.000', 'terbit', gen_random_uuid(), now());`);
      for (const t of COUNTED) before[t] = (await pool.query(`select count(*)::int n from ${t}`)).rows[0].n;
      expect((await pool.query("select to_regclass('program_card_codes') r")).rows[0].r, "belum ada sebelum 0010").toBeNull();
      // sebelum 0010: perubahan harga pada baris terbit MASIH lolos (celah yang ditutup 0010)
      await pool.query("update program_batches set price_text = 'Rp2.000.000', version = version + 1");
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      for (const t of COUNTED) expect((await o.query(`select count(*)::int n from ${t}`)).rows[0].n, t).toBe(before[t]); // 0 kehilangan data
      expect((await o.query(`select ${NEW_COLS.join(", ")} from program_card_versions`)).rows[0]).toEqual(Object.fromEntries(NEW_COLS.map((c) => [c, null])));
      expect((await o.query("select price_text from program_batches")).rows[0].price_text).toBe("Rp2.000.000");
      // penjaga baru berlaku pada baris LAMA yang terbit
      const e1 = await o.query("update program_batches set price_text = 'Rp3.000.000', version = version + 1").catch((e) => e);
      expect((e1 as { code?: string }).code).toBe("TE023");
      expect((await o.query("update program_batches set manual_status = 'tutup', version = version + 1")).rowCount).toBe(1);
      // tabel kode dan batasnya
      const card = (await o.query("select id from program_cards")).rows[0].id;
      await o.query("insert into program_card_codes(program_card_id, kode) values($1,'TOTL3')", [card]);
      expect(((await o.query("insert into program_card_codes(program_card_id, kode) values($1,'totl3')", [card]).catch((e) => e)) as { constraint?: string }).constraint).toBe("program_card_codes_kode_unique");
      expect(((await o.query("insert into program_card_codes(program_card_id, kode) values($1,'A')", [card]).catch((e) => e)) as { constraint?: string }).constraint).toBe("program_card_codes_fmt");
      expect(((await o.query("update program_card_versions set program_type = 'LAIN'").catch((e) => e)) as { constraint?: string }).constraint).toBe("program_card_versions_type");
      expect(((await o.query("update program_card_versions set price_rule = 'GRATIS'").catch((e) => e)) as { constraint?: string }).constraint).toBe("program_card_versions_price_rule");
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // idempoten
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
    } finally { await o.end(); }
    const app = new Client({ connectionString: url("teone_app", "app_test_pw") });
    await app.connect();
    try {
      const card = (await app.query("select id from program_cards")).rows[0].id;
      await app.query("insert into program_card_codes(program_card_id, kode) values($1,'TOTL4')", [card]);
      expect((await app.query("select count(*)::int n from program_card_codes")).rows[0].n).toBe(2);
    } finally { await app.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
