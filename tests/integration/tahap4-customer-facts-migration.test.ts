/**
 * Migrasi 0019 (Tahap 4 U19P-01, ADR-0036): `conversation_customer_facts` (memori data pelanggan per percakapan). Diuji pada DATABASE KOSONG dan pada
 * SNAPSHOT 0000–0018 + data contoh → 0019. Maju saja (expand-only: hanya CREATE TABLE + FK). Data SINTETIS.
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
const SNAP = "teone_snap17";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL = readFileSync("drizzle/0019_tahap4_data_pelanggan_percakapan.sql", "utf8");

describe("@tahap-4 migrasi 0019 (data pelanggan per percakapan): berkas SQL", () => {
  it("expand-only: SATU tabel baru + FK; tanpa DROP/TRUNCATE/RENAME/ALTER COLUMN/DML", () => {
    expect([...SQL.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(["conversation_customer_facts"]);
    expect(SQL).not.toMatch(/DROP (TABLE|COLUMN|CONSTRAINT)|TRUNCATE|RENAME|ALTER COLUMN|\bINSERT\b|\bDELETE FROM\b|\bUPDATE\s+"/i);
    expect([...SQL.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(["conversation_customer_facts"]); // tidak menyentuh tabel lama
  });
  it("jurnal: 0019 berurutan setelah 0018", () => {
    expect(JOURNAL.entries.find((e) => e.idx === 18)?.tag).toBe("0018_tahap3_inbox_pin_belum_dibaca");
    expect(JOURNAL.entries.find((e) => e.idx === 19)?.tag).toBe("0019_tahap4_data_pelanggan_percakapan");
  });
});

const code = async (sql: string, args: unknown[] = []) => { try { await ownerQuery(sql, args); return "ok"; } catch (e) { return (e as { code?: string }).code ?? "?"; } };
async function seedConversation() {
  const ch = (await ownerQuery("insert into channels(name,function_label,integration_kind,environment,is_sample) values ($1,'Admisi','cloud_api_coexistence','development',true) returning id", [`Admisi — contoh ${Math.random().toString(36).slice(2, 8)}`])).rows[0].id as string;
  const ct = (await ownerQuery("insert into contacts(display_name) values ('Peserta Uji') returning id")).rows[0].id as string;
  return (await ownerQuery("insert into conversations(contact_id, channel_id) values ($1,$2) returning id", [ct, ch])).rows[0].id as string;
}

describe("@tahap-4 migrasi 0019: database kosong", () => {
  it("satu baris per percakapan; panjang nilai dibatasi (nama ≤120, kota ≤60, kualifikasi ≤120; kosong ditolak); percakapan harus ada; cascade saat percakapan dihapus", async () => {
    const cv = await seedConversation();
    expect(await code("insert into conversation_customer_facts(conversation_id, nama, kota) values ($1,'Dewi','Bandung')", [cv])).toBe("ok");
    expect(await code("insert into conversation_customer_facts(conversation_id, nama) values ($1,'Lain')", [cv])).toBe("23505");
    expect(await code("insert into conversation_customer_facts(conversation_id, nama) values (gen_random_uuid(),'Dewi')")).toBe("23503");
    expect(await code("update conversation_customer_facts set nama = $2 where conversation_id=$1", [cv, "a".repeat(121)])).toBe("23514");
    expect(await code("update conversation_customer_facts set kota = $2 where conversation_id=$1", [cv, "a".repeat(61)])).toBe("23514");
    expect(await code("update conversation_customer_facts set kualifikasi = $2 where conversation_id=$1", [cv, "a".repeat(121)])).toBe("23514");
    expect(await code("update conversation_customer_facts set nama = '' where conversation_id=$1", [cv])).toBe("23514");
    expect(await code("update conversation_customer_facts set nama = null, kota = null where conversation_id=$1", [cv])).toBe("ok"); // null = belum diketahui
    // gerbang nama+kota (D-48): hitungan permintaan default 0, hanya 0–2
    expect((await ownerQuery("select gate_requests from conversation_customer_facts where conversation_id=$1", [cv])).rows[0].gate_requests).toBe(0);
    expect(await code("update conversation_customer_facts set gate_requests = 2 where conversation_id=$1", [cv])).toBe("ok");
    expect(await code("update conversation_customer_facts set gate_requests = 3 where conversation_id=$1", [cv])).toBe("23514");
    expect(await code("update conversation_customer_facts set gate_requests = -1 where conversation_id=$1", [cv])).toBe("23514");
    await ownerQuery("delete from conversations where id=$1", [cv]);
    expect((await ownerQuery("select count(*)::int n from conversation_customer_facts")).rows[0].n).toBe(0);
  });
  it("hak aplikasi: teone_app boleh baca/tulis tabel baru", async () => {
    const r = (await ownerQuery("select has_table_privilege('teone_app','conversation_customer_facts','SELECT') s, has_table_privilege('teone_app','conversation_customer_facts','INSERT') i, has_table_privilege('teone_app','conversation_customer_facts','UPDATE') u")).rows[0];
    expect(r).toEqual({ s: true, i: true, u: true });
  });
});

describe("@tahap-4 migrasi 0019: snapshot 0000–0018 + data contoh → 0019", () => {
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

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig19-"));
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo18 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 18) };
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo18));
      for (const e of upTo18.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(`
        update org_settings set max_channels = 7, timezone = 'Asia/Makassar', ai_reply_limit_per_hour = 11 where id = 1;
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true);
        insert into contacts(display_name) values ('Peserta Uji');
        insert into conversations(contact_id, channel_id) select c.id, ch.id from contacts c, channels ch;`);
      expect((await pool.query("select to_regclass('public.conversation_customer_facts') t")).rows[0].t).toBeNull();
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect((await o.query("select max_channels, timezone, ai_reply_limit_per_hour h from org_settings")).rows[0]).toEqual({ max_channels: 7, timezone: "Asia/Makassar", h: 11 });
      expect((await o.query("select count(*)::int n from conversations")).rows[0].n).toBe(1);
      expect((await o.query("select count(*)::int n from conversation_customer_facts")).rows[0].n).toBe(0); // expand-only: tidak ada isi awal
      const cv = (await o.query("select id from conversations")).rows[0].id as string;
      await o.query("insert into conversation_customer_facts(conversation_id, nama, kota) values($1,'Dewi','Bandung')", [cv]);
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // idempoten
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect((await o.query("select nama, kota from conversation_customer_facts")).rows[0]).toEqual({ nama: "Dewi", kota: "Bandung" });
    } finally { await o.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
