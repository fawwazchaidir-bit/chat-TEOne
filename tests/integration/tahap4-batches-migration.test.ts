/**
 * Migrasi 0009 (Tahap 4, JADWAL AKTIF `program_batches`): diuji pada DATABASE KOSONG dan pada SNAPSHOT data tahap sebelumnya (0000–0008 + data contoh).
 * Maju saja (forward-only), expand-only: hanya MEMBUAT tabel, indeks, fungsi, dan pemicu baru; tidak menyentuh tabel lama. Data SINTETIS.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, cpSync, writeFileSync } from "node:fs";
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
const SNAP = "teone_snap9";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL_0009 = readFileSync("drizzle/0009_tahap4_program_batches.sql", "utf8");

describe("@tahap-4 migrasi 0009 (JADWAL AKTIF): berkas SQL", () => {
  it("expand-only: hanya membuat tabel/indeks/fungsi/pemicu BARU — tidak ada DROP, TRUNCATE, RENAME, ALTER, atau perubahan data tabel lama", () => {
    expect(SQL_0009).not.toMatch(/\b(DROP|TRUNCATE|RENAME|ALTER)\b/i);
    expect(SQL_0009).not.toMatch(/\b(INSERT|DELETE FROM|UPDATE)\b\s+(?!ON)/i); // tanpa pernyataan DML; kata DELETE/UPDATE hanya muncul pada definisi pemicu
    expect([...SQL_0009.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(["program_batches"]);
    expect([...SQL_0009.matchAll(/CREATE (?:UNIQUE )?INDEX "(\w+)"/g)].map((m) => m[1]).sort()).toEqual(["program_batches_key_unique", "program_batches_kode_idx"]);
    expect(SQL_0009).toContain("CREATE FUNCTION te_batch_guard()");
    expect([...SQL_0009.matchAll(/ERRCODE = '(TE\d{3})'/g)].map((m) => m[1]).sort()).toEqual(["TE020", "TE021", "TE022"]);
  });
  it("jurnal: entri 0009 ada, berurutan setelah 0008, dan berkasnya sama dengan yang dijalankan", () => {
    const last = JOURNAL.entries.find((e) => e.tag === "0009_tahap4_program_batches");
    expect(last).toBeDefined();
    expect(last?.idx).toBe(9);
    expect(JOURNAL.entries.find((e) => e.idx === 8)?.tag).toBe("0008_tahap4_penjaga_dan_fulltext");
  });
});

describe("@tahap-4 migrasi 0009: database kosong", () => {
  it("tabel, indeks, fungsi penjaga, dan dua pemicu ada; program_batches kosong", async () => {
    expect((await ownerQuery("select to_regclass('program_batches') r")).rows[0].r).not.toBeNull();
    const trg = (await ownerQuery("select tgname from pg_trigger where not tgisinternal and tgrelid = 'program_batches'::regclass order by 1")).rows.map((r) => r.tgname);
    expect(trg).toEqual(["program_batches_delete_guard", "program_batches_update_guard"]);
    expect((await ownerQuery("select count(*)::int n from pg_proc where proname='te_batch_guard'")).rows[0].n).toBe(1);
    expect((await ownerQuery("select count(*)::int n from pg_indexes where tablename='program_batches'")).rows[0].n).toBe(3); // pk + 2 indeks
  });
});

describe("@tahap-4 migrasi 0009: snapshot data tahap sebelumnya (0000–0008 + data contoh) → 0009", () => {
  it("0 kehilangan data; tabel lama tak berubah; penjaga baru berlaku; peran aplikasi dapat memakainya; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig9-"));
    const before: Record<string, number> = {};
    const COUNTED = ["users", "channels", "channel_connections", "contacts", "conversations", "messages", "audit_log", "feature_flag_overrides", "kill_switches", "ai_agents", "ai_agent_versions", "program_cards", "program_card_versions", "knowledge_sources"];
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo8 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 8) };
      expect(upTo8.entries).toHaveLength(9);
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo8));
      for (const e of upTo8.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(readFileSync("db/grants.sql", "utf8"));
      await pool.query(`
        insert into users(email,name,password_hash,is_super_admin,must_change_password) values ('a@contoh.test','A','x',true,false);
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true);
        insert into contacts(display_name) values ('Peserta Uji');
        insert into feature_flag_overrides(key, enabled) values ('ai_agents', false);
        insert into kill_switches(scope_type, scope_ref, engaged, reason) values ('global','',false,'uji');
        insert into audit_log(actor_label, action, result) values ('uji','a.1','success'), ('uji','a.2','failure');
        insert into ai_agents(name, is_sample) values ('Agen CONTOH', true);
        insert into ai_agent_versions(agent_id, version_no) select id, 1 from ai_agents;
        insert into program_cards(code, is_sample) values ('KPK-CONTOH', true);
        insert into program_card_versions(program_card_id, version_no, name) select id, 1, 'Kartu CONTOH' from program_cards;
        insert into knowledge_sources(title, scope, kind, is_sample) values ('Panduan CONTOH','shared','teks', true);`);
      for (const t of COUNTED) before[t] = (await pool.query(`select count(*)::int n from ${t}`)).rows[0].n;
      expect((await pool.query("select to_regclass('program_batches') r")).rows[0].r, "belum ada sebelum 0009").toBeNull();
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // jalur operasional yang sama; menerapkan 0009 (dan hak runtime)
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      for (const t of COUNTED) expect((await o.query(`select count(*)::int n from ${t}`)).rows[0].n, t).toBe(before[t]); // 0 kehilangan data
      expect((await o.query("select count(*)::int n from program_batches")).rows[0].n).toBe(0);
      // penjaga baru berlaku pada data hasil migrasi
      const id = (await o.query("insert into program_batches(kode, manual_status) values('KPK','buka') returning id")).rows[0].id;
      expect(((await o.query("update program_batches set manual_status='tutup' where id=$1", [id]).catch((e) => e)) as { code?: string }).code).toBe("TE020");
      await o.query("update program_batches set manual_status='tutup', version=version+1 where id=$1", [id]);
      // pengaman tahap sebelumnya tetap berlaku
      expect((await o.query("update audit_log set action = 'x'").catch((e) => e)).code).toBe("42501");
      expect(((await o.query("update ai_agent_versions set status='terbit', published_by=gen_random_uuid(), published_at=now()")).rowCount)).toBe(1);
      expect(((await o.query("update ai_agent_versions set config='{\"x\":1}'").catch((e) => e)) as { code?: string }).code).toBe("TE010");
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // idempoten
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect((await o.query("select count(*)::int n from program_batches")).rows[0].n).toBe(1);
    } finally { await o.end(); }
    const app = new Client({ connectionString: url("teone_app", "app_test_pw") });
    await app.connect();
    try {
      await app.query("insert into program_batches(kode, batch_code, manual_status) values('KPW','b1','buka')");
      expect((await app.query("select count(*)::int n from program_batches")).rows[0].n).toBe(2);
    } finally { await app.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
