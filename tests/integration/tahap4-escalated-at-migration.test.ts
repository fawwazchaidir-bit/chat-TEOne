/**
 * Migrasi 0017 (U17-09): mengisi ulang `conversations.escalated_at` untuk percakapan yang sudah dieskalasi AI sebelum perbaikan. Hanya DML, idempoten, tanpa perubahan skema.
 * Diuji pada DATABASE KOSONG (tanpa efek) dan pada SNAPSHOT 0000–0016 + data contoh → 0017. Data SINTETIS.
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
const SNAP = "teone_snap17";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL = readFileSync("drizzle/0017_tahap4_isi_escalated_at.sql", "utf8");
const code = SQL.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

describe("@tahap-4 migrasi 0017 (isi ulang escalated_at): berkas SQL", () => {
  it("hanya satu UPDATE pada conversations.escalated_at, hanya baris kosong; tanpa DDL/DROP/DELETE/TRUNCATE; sumber = conversation_ai_events (Off 'eskalasi')", () => {
    expect(code.match(/\bUPDATE\b/gi)).toHaveLength(1);
    expect(code).toMatch(/UPDATE "conversations"/);
    expect(code).toMatch(/c\."escalated_at" IS NULL/);
    expect(code).toMatch(/"to_status" = 'off' AND "reason" = 'eskalasi'/);
    expect(code).not.toMatch(/\b(CREATE|ALTER|DROP|TRUNCATE|DELETE|INSERT|RENAME)\b/i);
  });
  it("jurnal: 0017 berurutan setelah 0016", () => {
    expect(JOURNAL.entries.find((e) => e.idx === 16)?.tag).toBe("0016_tahap4_notifikasi_eskalasi");
    expect(JOURNAL.entries.find((e) => e.idx === 17)?.tag).toBe("0017_tahap4_isi_escalated_at");
  });
});

describe("@tahap-4 migrasi 0017: database kosong", () => {
  it("tanpa data: tidak melakukan apa pun", async () => {
    await resetDb();
    expect((await ownerQuery("select count(*)::int n from conversations where escalated_at is not null")).rows[0].n).toBe(0);
  });
});

describe("@tahap-4 migrasi 0017: snapshot 0000–0016 + data contoh → 0017", () => {
  it("percakapan yang pernah Off 'eskalasi' terisi (waktu PERTAMA); yang lain, termasuk Off alasan lain, tetap kosong; nilai yang sudah ada tidak diubah; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const ids: Record<string, string> = {};
    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig17-"));
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo16 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 16) };
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo16));
      for (const e of upTo16.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query("insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true)");
      // v: pembuat percakapan sintetis. ai_events: [from, to, reason, version, umur-menit]
      const mk = async (key: string, o: { events?: [string, string, string | null, number, number][]; escalatedAt?: string } = {}) => {
        await pool.query("insert into contacts(display_name) values ($1)", [`Peserta Uji ${key}`]);
        const r = await pool.query("insert into conversations(contact_id, channel_id) select c.id, ch.id from contacts c, channels ch where c.display_name = $1 returning id", [`Peserta Uji ${key}`]);
        ids[key] = r.rows[0].id as string;
        if (o.escalatedAt) await pool.query("update conversations set escalated_at = $2 where id = $1", [ids[key], o.escalatedAt]);
        for (const [f, t, why, ver, ago] of o.events ?? []) await pool.query("insert into conversation_ai_events(conversation_id, from_status, to_status, reason, version, created_at) values ($1,$2,$3,$4,$5, now() - ($6 * interval '1 minute'))", [ids[key], f, t, why, ver, ago]);
      };
      await mk("ai_dua_kali", { events: [["aktif", "off", "eskalasi", 1, 300], ["off", "aktif", null, 2, 200], ["aktif", "off", "eskalasi", 3, 100]] });
      await mk("ai_sekali", { events: [["aktif", "off", "eskalasi", 1, 50]] });
      await mk("ambil_alih", { events: [["aktif", "off", "admin_mengambil_alih", 1, 50]] });
      await mk("manual_off", { events: [["aktif", "off", "manual", 1, 50], ["off", "aktif", null, 2, 40]] });
      await mk("tanpa_event");
      await mk("sudah_terisi", { escalatedAt: "2026-01-02T03:04:05Z", events: [["aktif", "off", "eskalasi", 1, 50]] });
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    const before = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await before.connect();
    const firstAt = Object.fromEntries((await before.query("select conversation_id, min(created_at) t from conversation_ai_events where to_status='off' and reason='eskalasi' group by 1")).rows.map((r) => [r.conversation_id, (r.t as Date).toISOString()]));
    expect((await before.query("select count(*)::int n from conversations where escalated_at is not null")).rows[0].n).toBe(1); // hanya 'sudah_terisi'
    await before.end();

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      const at = async () => Object.fromEntries((await o.query("select id, escalated_at from conversations")).rows.map((r) => [r.id, r.escalated_at ? (r.escalated_at as Date).toISOString() : null]));
      const got = await at();
      expect(got[ids.ai_dua_kali!]).toBe(firstAt[ids.ai_dua_kali!]); // eskalasi PERTAMA
      expect(got[ids.ai_sekali!]).toBe(firstAt[ids.ai_sekali!]);
      expect(got[ids.ambil_alih!]).toBeNull();
      expect(got[ids.manual_off!]).toBeNull();
      expect(got[ids.tanpa_event!]).toBeNull();
      expect(got[ids.sudah_terisi!]).toBe("2026-01-02T03:04:05.000Z"); // tidak ditimpa
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      await o.query(SQL.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n")); // dijalankan ulang secara langsung = tanpa perubahan
      expect(await at()).toEqual(got);
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
      expect(await at()).toEqual(got);
    } finally { await o.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
