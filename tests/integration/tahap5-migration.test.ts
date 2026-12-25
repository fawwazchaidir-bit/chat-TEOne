/**
 * Migrasi 0020–0021 (Tahap 5): diuji pada DATABASE KOSONG (database uji dibuat dari nol) DAN pada SNAPSHOT data Tahap 1–4 (0000–0019 + data contoh).
 * Migrasi hanya MAJU dan bersifat expand (tabel baru, trigger baru, satu indeks); tidak ada perubahan destruktif pada data lama.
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
const SNAP = "teone_snap21";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const TABLES = ["labels", "conversation_labels", "conversation_label_events", "label_rules", "label_rule_versions", "label_auto_runs", "pipelines", "pipeline_statuses", "pipeline_options", "pipeline_items", "pipeline_item_events"];
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };

describe("@tahap-5 migrasi 0020–0021: database kosong", () => {
  it("11 tabel baru + penjaga (trigger/fungsi) + indeks laporan ada; hanya migrasi maju (urutan jurnal 0000–0021 tanpa celah)", async () => {
    for (const t of TABLES) expect((await ownerQuery("select to_regclass($1) r", [t])).rows[0].r, t).not.toBeNull();
    const trg = (await ownerQuery("select tgname from pg_trigger where not tgisinternal and tgrelid::regclass::text = any($1) order by 1", [TABLES])).rows.map((r) => r.tgname);
    expect(trg).toEqual([
      "conversation_label_events_guard", "conversation_label_events_immutable", "conversation_labels_bump_conversation", "conversation_labels_guard", "label_rule_versions_immutable", "label_rules_version",
      "pipeline_item_events_immutable", "pipeline_items_guard", "pipeline_items_version", "pipeline_options_guard", "pipeline_statuses_guard", "pipelines_guard",
    ]);
    expect((await ownerQuery("select to_regclass('conversations_created_idx') r")).rows[0].r).not.toBeNull();
    expect(JOURNAL.entries.map((e) => e.idx)).toEqual(JOURNAL.entries.map((_, i) => i));
    // ditambatkan pada INDEKS (bukan "dua terakhir"): migrasi sesudahnya (0022, dst.) tidak boleh menggeser makna asersi ini; urutan tanpa celah sudah diperiksa di atas
    expect(JOURNAL.entries[20]?.tag).toBe("0020_tahap5_label_pipeline_laporan");
    expect(JOURNAL.entries[21]?.tag).toBe("0021_tahap5_penjaga_integritas");
    // tidak ada pernyataan destruktif pada tabel lama
    for (const f of ["0020_tahap5_label_pipeline_laporan", "0021_tahap5_penjaga_integritas"]) {
      const sql = readFileSync(`drizzle/${f}.sql`, "utf8");
      expect(sql, f).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|ALTER\s+TABLE\s+"?(users|channels|contacts|conversations|messages|audit_log)"?\s+(DROP|ALTER\s+COLUMN)/i);
    }
  });
});

describe("@tahap-5 migrasi 0020–0021: snapshot data Tahap 1–4 (0000–0019 + data contoh) → 0020–0021", () => {
  it("0 kehilangan data; tabel Tahap 5 mulai KOSONG (tidak ada data yang dibuat diam-diam); penjaga berlaku pada data hasil migrasi; peran aplikasi dapat memakainya; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig21-"));
    const before: Record<string, number> = {};
    const COUNTED = ["users", "channels", "channel_connections", "contacts", "conversations", "messages", "conversation_ai_events", "conversation_notes", "quick_replies", "automation_jobs", "domain_outbox", "ai_agents", "ai_agent_versions", "audit_log", "feature_flag_overrides", "kill_switches", "lead_sources"];
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo19 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 19) };
      expect(upTo19.entries).toHaveLength(20);
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo19));
      for (const e of upTo19.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(readFileSync("db/grants.sql", "utf8"));
      await pool.query(`
        insert into users(email,name,password_hash,is_super_admin,must_change_password) values ('a@contoh.test','A','x',true,false);
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Admisi — contoh','Admisi','cloud_api_coexistence','development',true);
        insert into channel_connections(channel_id, waba_id, phone_number_id, verification_status, verification_mode, verified_at) select id, '100000000000010', '200000000000010', 'terverifikasi', 'simulasi', now() from channels;
        insert into contacts(display_name) values ('Peserta Uji');
        insert into contact_identities(contact_id, identity_type, identity_value) select id, 'wa_id', '15550010001' from contacts;
        insert into conversations(contact_id, channel_id, ai_status, ai_off_reason, ai_version) select c.id, ch.id, 'off', 'manual', 3 from contacts c, channels ch;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'masuk', 'pelanggan', 'text', 'halo sintetis', now(), null from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'keluar', 'te_one', 'text', 'balasan sintetis', now(), 'terkirim' from conversations;
        insert into lead_sources(conversation_id, message_id, channel_id, source_type) select m.conversation_id, m.id, m.channel_id, 'ad' from messages m where m.direction = 'masuk';
        insert into conversation_ai_events(conversation_id, from_status, to_status, reason, version) select id, 'aktif', 'off', 'manual', 3 from conversations;
        insert into conversation_notes(conversation_id, channel_id, author_id, body) select id, channel_id, gen_random_uuid(), 'catatan sintetis' from conversations;
        insert into quick_replies(title, body) values ('Salam','Halo {nama}');
        insert into ai_agents(name) values ('Agen Snapshot');
        insert into feature_flag_overrides(key, enabled) values ('inbox', true);
        insert into kill_switches(scope_type, scope_ref, engaged, reason) values ('global','',false,'uji');
        insert into audit_log(actor_label, action, result) values ('uji','a.1','success'), ('uji','a.2','failure');`);
      for (const t of COUNTED) before[t] = (await pool.query(`select count(*)::int n from ${t}`)).rows[0].n;
      for (const t of TABLES) expect((await pool.query("select to_regclass($1) r", [t])).rows[0].r, t).toBeNull(); // belum ada sebelum 0020
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // jalur operasional yang sama; menerapkan 0020–0021 (dan hak runtime)
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      for (const t of COUNTED) expect((await o.query(`select count(*)::int n from ${t}`)).rows[0].n, t).toBe(before[t]); // 0 kehilangan data
      for (const t of TABLES) expect((await o.query(`select count(*)::int n from ${t}`)).rows[0].n, t).toBe(0);         // tabel baru kosong
      expect((await o.query("select ai_status, ai_off_reason, ai_version from conversations")).rows[0]).toEqual({ ai_status: "off", ai_off_reason: "manual", ai_version: 3 }); // status AI utuh
      // penjaga Tahap 5 berlaku pada percakapan hasil migrasi
      const [{ id: conv, channel_id: ch }] = (await o.query("select id, channel_id from conversations")).rows;
      const other = (await o.query("insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Hotline — contoh','Hotline','cloud_api_only','development',true) returning id")).rows[0].id;
      const lbl = (await o.query("insert into labels(name) values('Tertarik') returning id")).rows[0].id;
      expect(((await o.query("insert into conversation_labels(conversation_id, label_id, channel_id, origin) values($1,$2,$3,'manual')", [conv, lbl, other]).catch((e) => e)) as { code?: string }).code).toBe("TE015");
      await o.query("insert into conversation_labels(conversation_id, label_id, channel_id, origin) values($1,$2,$3,'manual')", [conv, lbl, ch]);
      // label tidak mengubah status AI; kolom change_at percakapan naik (untuk pembaruan tampilan)
      expect((await o.query("select ai_status, ai_version from conversations where id = $1", [conv])).rows[0]).toEqual({ ai_status: "off", ai_version: 3 });
      // pengaman tahap sebelumnya tetap berlaku
      expect((await o.query("update audit_log set action = 'x'").catch((e) => e)).code).toBe("42501");
      expect((await o.query("update conversation_notes set body = 'x'").catch((e) => e)).code).toBe("42501");
      expect((await o.query("update conversation_ai_events set reason = 'x'").catch((e) => e)).code).toBe("42501");
      expect(((await o.query("update ai_agents set name = 'Agen Snapshot 2' where name = 'Agen Snapshot'").catch((e) => e)) as { code?: string }).code).toBeUndefined();
      await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // idempoten
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
    } finally { await o.end(); }
    const app = new Client({ connectionString: url("teone_app", "app_test_pw") });
    await app.connect();
    try {
      const l2 = (await app.query("insert into labels(name) values('Dari aplikasi') returning id")).rows[0].id;
      expect(l2).toBeTruthy();
      expect((await app.query("select count(*)::int n from labels")).rows[0].n).toBe(2);
      await expect(app.query("delete from conversation_label_events")).rejects.toMatchObject({ code: "42501" });
      expect(((await app.query("create table z(a int)").catch((e) => e)) as { code?: string }).code).toBe("42501");
    } finally { await app.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
