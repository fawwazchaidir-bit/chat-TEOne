/**
 * @tahap-4 Migrasi 0022 (G4I-02 / D-51): CHECK `ai_escalations_reason` menerima alasan baru `lampiran`. Expand-only: hanya MELONGGARKAN constraint (semua nilai lama tetap sah);
 * diuji pada DATABASE KOSONG dan pada SNAPSHOT 0000–0021 yang sudah berisi eskalasi (0 kehilangan data, nilai lama tetap utuh, diulang = idempoten).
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
import { ownerQuery, resetDb } from "../helpers/db";
import { TEST_ADMIN_URL, TEST_DB_HOST } from "../test-env";

afterAll(closeDb);
const SNAP = "teone_snap22";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const OLD_REASONS = ["default", "tanya_identitas", "batas_balasan_ai", "minta_manusia", "keluhan", "di_luar_knowledge", "bantuan_pendaftaran", "komersial", "waitlist", "lead_b2b", "haccp_akhir"];

describe("@tahap-4 migrasi 0022: database kosong", () => {
  it("0022 ada di jurnal tanpa celah; hanya mengubah CHECK alasan (tanpa DROP TABLE/COLUMN, DELETE, TRUNCATE); constraint menerima 'lampiran' dan semua alasan lama, menolak nilai lain", async () => {
    expect(JOURNAL.entries.map((e) => e.idx)).toEqual(JOURNAL.entries.map((_, i) => i));
    expect(JOURNAL.entries[22]?.tag).toBe("0022_tahap4_alasan_lampiran");
    const sql = readFileSync("drizzle/0022_tahap4_alasan_lampiran.sql", "utf8");
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+"/i);
    expect(sql.match(/ALTER TABLE/g)).toHaveLength(2); // DROP CONSTRAINT + ADD CONSTRAINT, satu tabel
    const def = (await ownerQuery("select pg_get_constraintdef(oid) d from pg_constraint where conname='ai_escalations_reason'")).rows[0].d as string;
    for (const r of [...OLD_REASONS, "lampiran", "tidak_ada_respon"]) expect(def, r).toContain(`'${r}'`);
    await resetDb(); // database uji bersama: mulai dari keadaan kosong (berkas tes lain dapat meninggalkan baris)
    const ins = async (reason: string) => ownerQuery(
      `insert into ai_escalations(conversation_id, channel_id, kind, reason, summary) select c.id, c.channel_id, case when $1 = 'tidak_ada_respon' then 'tidak_ada_respon' else 'eskalasi' end, $1, '{}'::jsonb from conversations c limit 1`, [reason]);
    await ownerQuery("insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true)");
    await ownerQuery("insert into contacts(display_name) values ('Peserta Uji')");
    await ownerQuery("insert into conversations(contact_id, channel_id) select c.id, ch.id from contacts c, channels ch");
    await expect(ins("lampiran")).resolves.toBeTruthy();
    await expect(ins("ngawur")).rejects.toThrow(/ai_escalations_reason/);
  });
});

describe("@tahap-4 migrasi 0022: snapshot 0000–0021 berisi eskalasi → 0022", () => {
  it("0 kehilangan data: baris eskalasi lama utuh; 'lampiran' ditolak SEBELUM 0022 dan diterima SESUDAH; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig22-"));
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo21 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 21) };
      expect(upTo21.entries).toHaveLength(22);
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo21));
      for (const e of upTo21.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(readFileSync("db/grants.sql", "utf8"));
      await pool.query(`
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true);
        insert into contacts(display_name) values ('Peserta Uji');
        insert into conversations(contact_id, channel_id) select c.id, ch.id from contacts c, channels ch;`);
      for (const r of OLD_REASONS) await pool.query(`insert into ai_escalations(conversation_id, channel_id, kind, reason, summary) select id, channel_id, 'eskalasi', $1, '{"v":1}'::jsonb from conversations`, [r]);
      await expect(pool.query(`insert into ai_escalations(conversation_id, channel_id, kind, reason, summary) select id, channel_id, 'eskalasi', 'lampiran', '{}'::jsonb from conversations`)).rejects.toThrow(/ai_escalations_reason/);
      expect((await pool.query("select count(*)::int n from ai_escalations")).rows[0].n).toBe(OLD_REASONS.length);
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // jalur operasional yang sama; menerapkan 0022
    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // diulang = idempoten
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect((await o.query("select array_agg(reason order by reason) r from ai_escalations")).rows[0].r).toEqual([...OLD_REASONS].sort());
      await o.query(`insert into ai_escalations(conversation_id, channel_id, kind, reason, summary) select id, channel_id, 'eskalasi', 'lampiran', '{}'::jsonb from conversations`);
      expect((await o.query("select count(*)::int n from ai_escalations")).rows[0].n).toBe(OLD_REASONS.length + 1);
    } finally { await o.end(); }
  });
});
