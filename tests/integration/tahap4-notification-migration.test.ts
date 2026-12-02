/**
 * Migrasi 0016 (Tahap 4 D-42, ADR-0025): `team_notify_contacts`, `ai_escalation_notifications` (+ penjaga TE033) dan kolom notifikasi eskalasi pada `org_settings`. Diuji pada DATABASE KOSONG dan pada
 * SNAPSHOT 0000–0015 + data contoh → 0016. Maju saja (expand-only). Data SINTETIS.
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
// Nomor KARANGAN (bukan nomor nyata); satu baris per nilai agar pengecualian guard G3 tetap per baris dan hanya di tests/.
const A = "6281290000001"; // guard-operational:allow-g3 — nomor karangan
const D = "6281290000003"; // guard-operational:allow-g3 — nomor karangan
const TOO_LONG = "62812900000012345678"; // guard-operational:allow-g3 — nomor karangan
const PLUS_B = "+6281290000002"; // guard-operational:allow-g3 — nomor karangan


afterAll(closeDb);
beforeEach(async () => { await resetDb(); }); // org_settings dikembalikan ke nilai awal (tes lain mengubah kolom notifikasi)
const SNAP = "teone_snap16";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const SQL = readFileSync("drizzle/0016_tahap4_notifikasi_eskalasi.sql", "utf8");

describe("@tahap-4 migrasi 0016 (notifikasi eskalasi): berkas SQL", () => {
  it("expand-only: dua tabel baru + kolom ber-default pada org_settings + trigger penjaga; tanpa DROP/TRUNCATE/RENAME/ALTER COLUMN/DML; kode galat TE033", () => {
    expect([...SQL.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]).sort()).toEqual(["ai_escalation_notifications", "team_notify_contacts"]);
    expect([...SQL.matchAll(/ALTER TABLE "org_settings" ADD COLUMN "(\w+)"/g)].map((m) => m[1])).toEqual(["escalation_notify_channel_id", "escalation_notify_template", "escalation_notify_language", "escalation_notify_reasons"]);
    expect(SQL).not.toMatch(/DROP (TABLE|COLUMN|CONSTRAINT)|TRUNCATE|RENAME|ALTER COLUMN|\bINSERT\b|\bDELETE FROM\b|\bUPDATE\s+"/i);
    expect([...new Set([...SQL.matchAll(/ERRCODE = '(TE\d{3})'/g)].map((m) => m[1]))]).toEqual(["TE033"]);
    expect(SQL).not.toMatch(/\{1,512\}/); // batas pengulangan regex PostgreSQL = 255 (ditemukan oleh tes integrasi)
  });
  it("jurnal: 0016 berurutan setelah 0015", () => {
    expect(JOURNAL.entries.find((e) => e.idx === 15)?.tag).toBe("0015_tahap4_eskalasi_ai");
    expect(JOURNAL.entries.find((e) => e.idx === 16)?.tag).toBe("0016_tahap4_notifikasi_eskalasi");
  });
});

const code = async (sql: string, args: unknown[] = []) => { try { await ownerQuery(sql, args); return "ok"; } catch (e) { return (e as { code?: string }).code ?? "?"; } };
async function seedEscalation() {
  const ch = (await ownerQuery("insert into channels(name,function_label,integration_kind,environment,is_sample) values ($1,'Admisi','cloud_api_coexistence','development',true) returning id", [`Admisi — contoh ${Math.random().toString(36).slice(2, 8)}`])).rows[0].id as string;
  const ct = (await ownerQuery("insert into contacts(display_name) values ('Peserta Uji') returning id")).rows[0].id as string;
  const cv = (await ownerQuery("insert into conversations(contact_id, channel_id) values ($1,$2) returning id", [ct, ch])).rows[0].id as string;
  const team = (await ownerQuery("insert into teams(name) values ($1) returning id", [`Tim ${Math.random().toString(36).slice(2, 8)}`])).rows[0].id as string;
  const esc = (await ownerQuery("insert into ai_escalations(conversation_id, channel_id, reason, summary, routed, team_id) values ($1,$2,'lead_b2b','{}'::jsonb,true,$3) returning id", [cv, ch, team])).rows[0].id as string;
  return { ch, team, esc };
}

describe("@tahap-4 migrasi 0016: database kosong", () => {
  it("org_settings: nilai awal; CHECK menolak alasan wajib berkurang/asing, template tidak sah, bahasa tidak sah", async () => {
    const r = (await ownerQuery("select escalation_notify_channel_id c, escalation_notify_template t, escalation_notify_language l, escalation_notify_reasons r from org_settings")).rows[0];
    expect(r).toEqual({ c: null, t: null, l: "id", r: ["lead_b2b", "keluhan"] });
    expect(await code("update org_settings set escalation_notify_reasons = ARRAY['lead_b2b']::text[]")).toBe("23514");
    expect(await code("update org_settings set escalation_notify_reasons = ARRAY['lead_b2b','keluhan','ngawur']::text[]")).toBe("23514");
    expect(await code("update org_settings set escalation_notify_reasons = ARRAY['lead_b2b','keluhan','waitlist']::text[]")).toBe("ok");
    expect(await code("update org_settings set escalation_notify_template = 'Huruf Besar'")).toBe("23514");
    expect(await code("update org_settings set escalation_notify_template = $1", ["a".repeat(101)])).toBe("23514");
    expect(await code("update org_settings set escalation_notify_template = 'eskalasi_tim'")).toBe("ok");
    expect(await code("update org_settings set escalation_notify_language = 'indonesia'")).toBe("23514");
    expect(await code("update org_settings set escalation_notify_language = 'id_ID'")).toBe("ok");
  });
  it("team_notify_contacts: nomor 7–16 digit; label wajib; unik per (tim, nomor)", async () => {
    const { team } = await seedEscalation();
    const ins = (num: string, label = "Staf") => code("insert into team_notify_contacts(team_id, label, identity_value) values ($1,$2,$3)", [team, label, num]);
    expect(await ins(A)).toBe("ok");
    expect(await ins(A)).toBe("23505");
    for (const bad of ["12345", TOO_LONG, PLUS_B, "62812x"]) expect(await ins(bad), bad).toBe("23514");
    expect(await ins(D, "   ")).toBe("23514");
  });
  it("ai_escalation_notifications: peringatan tingkat eskalasi wajib 'dilewati' + alasan; satu per eskalasi/penerima; penjaga TE033 (tidak dihapus, identitas tetap, status hanya maju, final tetap)", async () => {
    const { team, esc } = await seedEscalation();
    const contact = (await ownerQuery("insert into team_notify_contacts(team_id, label, identity_value) values ($1,'Staf',$2) returning id", [team, A])).rows[0].id as string;
    expect(await code("insert into ai_escalation_notifications(escalation_id, contact_id, status) values ($1, null, 'belum')", [esc])).toBe("23514"); // peringatan tanpa alasan/status salah
    expect(await code("insert into ai_escalation_notifications(escalation_id, contact_id, status, skip_reason) values ($1, null, 'dilewati', 'notifikasi_belum_dikonfigurasi')", [esc])).toBe("ok");
    expect(await code("insert into ai_escalation_notifications(escalation_id, contact_id, status, skip_reason) values ($1, null, 'dilewati', 'lagi')", [esc])).toBe("23505");
    expect(await code("insert into ai_escalation_notifications(escalation_id, contact_id, status) values ($1, $2, 'aneh')", [esc, contact])).toBe("23514");
    const n = (await ownerQuery("insert into ai_escalation_notifications(escalation_id, contact_id) values ($1,$2) returning id", [esc, contact])).rows[0].id as string;
    expect(await code("insert into ai_escalation_notifications(escalation_id, contact_id) values ($1,$2)", [esc, contact])).toBe("23505");
    expect(await code("delete from ai_escalation_notifications where id=$1", [n])).toBe("TE033");
    expect(await code("update ai_escalation_notifications set contact_id = null, status='dilewati', skip_reason='x' where id=$1", [n])).toMatch(/TE033|23505/);
    expect(await code("update ai_escalation_notifications set status='diproses' where id=$1", [n])).toBe("ok");
    expect(await code("update ai_escalation_notifications set status='belum' where id=$1", [n])).toBe("TE033");
    expect(await code("update ai_escalation_notifications set status='belum_pasti' where id=$1", [n])).toBe("ok");
    expect(await code("update ai_escalation_notifications set status='dilewati', skip_reason='x' where id=$1", [n])).toBe("TE033"); // belum_pasti hanya → terkirim/gagal
    expect(await code("update ai_escalation_notifications set status='terkirim', provider_message_id='wamid.uji' where id=$1", [n])).toBe("ok");
    expect(await code("update ai_escalation_notifications set status='gagal' where id=$1", [n])).toBe("TE033"); // final
  });
});

describe("@tahap-4 migrasi 0016: snapshot 0000–0015 + data contoh → 0016", () => {
  it("data lama utuh (org_settings, eskalasi); kolom/tabel baru dapat dipakai; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig16-"));
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo15 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 15) };
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo15));
      for (const e of upTo15.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(`
        update org_settings set max_channels = 7, timezone = 'Asia/Makassar', ai_reply_limit_per_hour = 11 where id = 1;
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true);
        insert into contacts(display_name) values ('Peserta Uji');
        insert into conversations(contact_id, channel_id) select c.id, ch.id from contacts c, channels ch;
        insert into ai_escalations(conversation_id, channel_id, reason, summary) select id, channel_id, 'default', '{}'::jsonb from conversations;`);
      expect((await pool.query("select to_regclass('public.team_notify_contacts') t")).rows[0].t).toBeNull();
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true });
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect((await o.query("select max_channels, timezone, ai_reply_limit_per_hour h, escalation_notify_template t, escalation_notify_language l, escalation_notify_reasons r from org_settings")).rows[0]).toEqual({ max_channels: 7, timezone: "Asia/Makassar", h: 11, t: null, l: "id", r: ["lead_b2b", "keluhan"] });
      expect((await o.query("select count(*)::int n from ai_escalations")).rows[0].n).toBe(1);
      const e = (await o.query("select id, channel_id from ai_escalations")).rows[0];
      await o.query("update org_settings set escalation_notify_channel_id = $1, escalation_notify_template = 'eskalasi_tim'", [e.channel_id]);
      await o.query("insert into ai_escalation_notifications(escalation_id, status, skip_reason) values($1,'dilewati','notifikasi_belum_dikonfigurasi')", [e.id]);
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // idempoten
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect((await o.query("select escalation_notify_template t from org_settings")).rows[0].t).toBe("eskalasi_tim");
      expect((await o.query("select count(*)::int n from ai_escalation_notifications")).rows[0].n).toBe(1);
    } finally { await o.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
