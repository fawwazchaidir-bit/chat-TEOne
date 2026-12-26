/**
 * @tahap-6 Migrasi 0023 (PR A; ADR-0044): tabel `whatsapp_templates` + kolom `messages.template_name/template_language` + CHECK `messages_template_shape`.
 * Diuji pada DATABASE KOSONG (database uji dibuat dari nol) DAN pada SNAPSHOT data contoh sebagian: skema 0000–0022 ditanami baris SINTETIS pada tabel yang tercantum di `SEEDED`
 * (di bawah), lalu 0023 diterapkan. Hanya MAJU dan EXPAND-ONLY: tabel baru, dua kolom nullable tanpa nilai bawaan, satu CHECK yang sah untuk semua baris lama;
 * tidak ada DROP/RENAME/TRUNCATE/DELETE/UPDATE/CASCADE.
 *
 * YANG DITANAM (terbukti oleh asersi `before[t] > 0`): Tahap 1 (pengguna, channel, flag fitur, kill switch, audit), Tahap 2 (koneksi channel, kontak + identitas, percakapan, pesan
 * masuk/keluar TE One/AI/echo/history/gambar, sumber lead), Tahap 3 (event AI, catatan internal, balasan cepat), Tahap 4 (satu agent AI dan satu catatan eskalasi AI), Tahap 5 (satu label,
 * satu pipeline, satu status pipeline).
 * YANG TIDAK DITANAM: versi agent AI, Kartu Program, knowledge, job otomatisasi/outbox, penugasan label pada percakapan, aturan label, item pipeline, media, penerima uji, dsb.
 * Tabel tersebut (mis. automation_jobs, domain_outbox, ai_agent_versions) ikut DIHITUNG sebelum/sesudah, tetapi berisi 0 baris sehingga hanya membuktikan "migrasi tidak menambah baris",
 * BUKAN bahwa data nyata di tabel itu selamat. Snapshot dari data produksi/staging yang sebenarnya = di luar uji ini.
 * Status = DIRANCANG sebagai bukti simulasi (database uji nyata, data SINTETIS); hasil eksekusi dicatat di PR/laporan Tahap 6; BUKAN bukti Meta nyata.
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
const SNAP = "teone_snap23";
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
const TAG = "0023_tahap6_template_whatsapp";
const statements = (sql: string) => sql.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);

describe("@tahap-6 migrasi 0023: berkas SQL (expand-only) dan jurnal", () => {
  it("0023 ada di jurnal tanpa celah pada indeks 23; tanpa pernyataan destruktif (DROP, RENAME, TRUNCATE, DELETE, UPDATE, CASCADE, ALTER COLUMN, NOT NULL baru, FK)", () => {
    expect(JOURNAL.entries.map((e) => e.idx)).toEqual(JOURNAL.entries.map((_, i) => i));
    expect(JOURNAL.entries[23]?.tag).toBe(TAG); // ditambatkan pada INDEKS: migrasi sesudahnya tidak menggeser makna asersi ini
    const whens = JOURNAL.entries.map((e) => (e as unknown as { when: number }).when);
    expect(whens, "urutan waktu jurnal harus naik (drizzle menerapkan migrasi berdasarkan waktu)").toEqual([...whens].sort((a, b) => a - b));
    const sql = readFileSync(`drizzle/${TAG}.sql`, "utf8");
    expect(sql).not.toMatch(/\bDROP\b|\bRENAME\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+"|\bCASCADE\b|\bALTER\s+COLUMN\b|\bSET\s+NOT\s+NULL\b|\bREFERENCES\b|\bFOREIGN\s+KEY\b/i);
  });

  it("isi migrasi tepat: satu CREATE TABLE (whatsapp_templates), dua ADD COLUMN nullable tanpa DEFAULT pada messages, satu ADD CONSTRAINT messages_template_shape, dua indeks pada tabel baru — tidak ada yang lain", () => {
    const st = statements(readFileSync(`drizzle/${TAG}.sql`, "utf8"));
    const creates = st.filter((s) => /^CREATE TABLE\b/i.test(s));
    expect(creates).toHaveLength(1);
    expect(creates[0]).toMatch(/^CREATE TABLE "whatsapp_templates" \(/);
    const alters = st.filter((s) => /^ALTER TABLE\b/i.test(s));
    expect(alters.map((a) => a.match(/^ALTER TABLE "(\w+)" (ADD COLUMN|ADD CONSTRAINT) "(\w+)"/)?.slice(1))).toEqual([
      ["messages", "ADD COLUMN", "template_name"], ["messages", "ADD COLUMN", "template_language"], ["messages", "ADD CONSTRAINT", "messages_template_shape"],
    ]);
    for (const a of alters.filter((x) => /ADD COLUMN/.test(x))) {
      expect(a).toMatch(/ADD COLUMN "\w+" text;?$/);   // text, nullable
      expect(a).not.toMatch(/NOT NULL|DEFAULT/i);
    }
    const idx = st.filter((s) => /^CREATE (UNIQUE )?INDEX\b/i.test(s));
    expect(idx.map((i) => i.match(/^CREATE (?:UNIQUE )?INDEX "(\w+)" ON "(\w+)"/)?.slice(1))).toEqual([["whatsapp_templates_unique", "whatsapp_templates"], ["whatsapp_templates_waba_idx", "whatsapp_templates"]]);
    expect(st.length).toBe(creates.length + alters.length + idx.length); // tidak ada pernyataan jenis lain
  });
});

describe("@tahap-6 migrasi 0023: database kosong", () => {
  it("tabel baru ada dan kosong; kolom pesan ada; constraint dan indeks bernama; constraint pesan tervalidasi", async () => {
    await resetDb(); // database uji bersama: mulai dari keadaan kosong (berkas tes lain dapat meninggalkan baris)
    expect((await ownerQuery("select to_regclass('whatsapp_templates') r")).rows[0].r).not.toBeNull();
    expect((await ownerQuery("select count(*)::int n from whatsapp_templates")).rows[0].n).toBe(0);
    const cols = (await ownerQuery("select column_name from information_schema.columns where table_name = 'messages' and column_name like 'template\\_%' order by 1")).rows.map((r) => r.column_name);
    expect(cols).toEqual(["template_language", "template_name"]);
    const cons = (await ownerQuery("select conname, convalidated from pg_constraint where conname in ('messages_template_shape','whatsapp_templates_name','whatsapp_templates_language','whatsapp_templates_format') order by conname")).rows;
    expect(cons).toEqual([
      { conname: "messages_template_shape", convalidated: true }, { conname: "whatsapp_templates_format", convalidated: true },
      { conname: "whatsapp_templates_language", convalidated: true }, { conname: "whatsapp_templates_name", convalidated: true },
    ]);
    const idx = (await ownerQuery("select indexname from pg_indexes where tablename = 'whatsapp_templates' and indexname in ('whatsapp_templates_unique','whatsapp_templates_waba_idx') order by 1")).rows.map((r) => r.indexname);
    expect(idx).toEqual(["whatsapp_templates_unique", "whatsapp_templates_waba_idx"]);
  });
});

describe("@tahap-6 migrasi 0023: snapshot data contoh SEBAGIAN (tabel di SEEDED) 0000–0022 → 0023", () => {
  it("0 kehilangan data pada tabel yang ditanam (jumlah baris dan isi pesan identik); pesan lama berpenanda NULL; tabel template mulai KOSONG; constraint baru berlaku pada data hasil migrasi; peran aplikasi dapat memakainya; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig23-"));
    const before: Record<string, number> = {};
    let messagesBefore = "";
    // Tabel yang BENAR-BENAR ditanam (baris > 0 diasersi di bawah) — daftar ini yang dimaksud header berkas.
    const SEEDED = ["users", "channels", "channel_connections", "contacts", "contact_identities", "conversations", "messages", "conversation_ai_events", "conversation_notes", "quick_replies", "ai_agents", "audit_log", "feature_flag_overrides", "kill_switches", "lead_sources", "ai_escalations", "labels", "pipelines", "pipeline_statuses"];
    // Tabel yang ikut dihitung tetapi KOSONG pada snapshot ini: hanya membuktikan 0 baris tertambah, bukan keselamatan data.
    const EMPTY_ONLY = ["automation_jobs", "domain_outbox", "ai_agent_versions"];
    const COUNTED = [...SEEDED, ...EMPTY_ONLY];
    const FINGERPRINT = "select id, conversation_id, channel_id, direction, source, type, body, status, is_history from messages order by id";
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo22 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 22) };
      expect(upTo22.entries).toHaveLength(23);
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo22));
      for (const e of upTo22.entries) cpSync(`drizzle/${e.tag}.sql`, path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(readFileSync("db/grants.sql", "utf8"));
      await pool.query(`
        insert into users(email,name,password_hash,is_super_admin,must_change_password) values ('a@contoh.test','A','x',true,false);
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Kemitraan — contoh','Kemitraan','cloud_api_only','development',true);
        insert into channel_connections(channel_id, waba_id, phone_number_id, verification_status, verification_mode, verified_at) select id, '100000000000010', '200000000000010', 'terverifikasi', 'simulasi', now() from channels;
        insert into contacts(display_name) values ('Peserta Uji');
        insert into contact_identities(contact_id, identity_type, identity_value) select id, 'wa_id', '15550010001' from contacts;
        insert into conversations(contact_id, channel_id, ai_status, ai_off_reason, ai_version) select c.id, ch.id, 'off', 'manual', 3 from contacts c, channels ch;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'masuk', 'pelanggan', 'text', 'halo sintetis', now(), null from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'keluar', 'te_one', 'text', 'balasan sintetis', now(), 'terkirim' from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'keluar', 'ai', 'text', 'balasan ai sintetis', now(), 'terkirim' from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'keluar', 'whatsapp_business_app', 'text', 'echo sintetis', now(), 'terkirim' from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status, is_history) select id, channel_id, 'masuk', 'history', 'text', 'riwayat sintetis', now(), null, true from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'masuk', 'pelanggan', 'image', 'gambar sintetis', now(), null from conversations;
        insert into lead_sources(conversation_id, message_id, channel_id, source_type) select m.conversation_id, m.id, m.channel_id, 'ad' from messages m where m.direction = 'masuk' and m.source = 'pelanggan' and m.type = 'text';
        insert into conversation_ai_events(conversation_id, from_status, to_status, reason, version) select id, 'aktif', 'off', 'manual', 3 from conversations;
        insert into conversation_notes(conversation_id, channel_id, author_id, body) select id, channel_id, gen_random_uuid(), 'catatan sintetis' from conversations;
        insert into quick_replies(title, body) values ('Salam','Halo {nama}');
        insert into ai_agents(name) values ('Agen Snapshot');
        insert into feature_flag_overrides(key, enabled) values ('inbox', true);
        insert into kill_switches(scope_type, scope_ref, engaged, reason) values ('global','',false,'uji');
        insert into audit_log(actor_label, action, result) values ('uji','a.1','success'), ('uji','a.2','failure');
        insert into ai_escalations(conversation_id, channel_id, reason, summary) select id, channel_id, 'minta_manusia', '{}'::jsonb from conversations;
        insert into labels(name) values ('Label Snapshot');
        insert into pipelines(name) values ('Pipeline Snapshot');
        insert into pipeline_statuses(pipeline_id, name, category, position) select id, 'Baru', 'terbuka', 0 from pipelines;`);
      for (const t of COUNTED) before[t] = (await pool.query(`select count(*)::int n from ${t}`)).rows[0].n;
      for (const t of SEEDED) expect(before[t], `${t}: snapshot harus benar-benar berisi baris`).toBeGreaterThan(0);
      for (const t of EMPTY_ONLY) expect(before[t], `${t}: kosong pada snapshot ini (tidak diklaim sebagai bukti)`).toBe(0);
      expect(before.messages).toBe(6);
      messagesBefore = JSON.stringify((await pool.query(FINGERPRINT)).rows);
      // belum ada sebelum 0023
      expect((await pool.query("select to_regclass('whatsapp_templates') r")).rows[0].r).toBeNull();
      await expect(pool.query("select template_name from messages")).rejects.toThrow(/template_name/);
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // jalur operasional yang sama; menerapkan 0023 (dan hak runtime)
    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // diulang = idempoten
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect(JOURNAL.entries.length).toBeGreaterThanOrEqual(24);
      for (const t of COUNTED) expect((await o.query(`select count(*)::int n from ${t}`)).rows[0].n, t).toBe(before[t]); // 0 kehilangan data
      expect(JSON.stringify((await o.query(FINGERPRINT)).rows)).toBe(messagesBefore);                                  // isi pesan lama tidak berubah sedikit pun
      // baris lama tetap valid: penanda template kosong di semua pesan lama; constraint baru sudah tervalidasi pada seluruh data
      expect((await o.query("select count(*)::int n from messages where template_name is not null or template_language is not null")).rows[0].n).toBe(0);
      expect((await o.query("select convalidated from pg_constraint where conname = 'messages_template_shape'")).rows[0].convalidated).toBe(true);
      // tabel template mulai KOSONG (tidak ada data yang dibuat diam-diam)
      expect((await o.query("select count(*)::int n from whatsapp_templates")).rows[0].n).toBe(0);
      expect((await o.query("select ai_status, ai_off_reason, ai_version from conversations")).rows[0]).toEqual({ ai_status: "off", ai_off_reason: "manual", ai_version: 3 }); // status AI utuh

      // constraint baru berlaku pada data hasil migrasi
      const [{ id: conv, channel_id: ch }] = (await o.query("select id, channel_id from conversations")).rows;
      const ins = (direction: string, source: string, name: string | null, lang: string | null) => o.query(
        "insert into messages(conversation_id, channel_id, direction, source, type, body, template_name, template_language) values($1,$2,$3,$4,'text','isi sintetis',$5,$6)", [conv, ch, direction, source, name, lang]).then(() => null, (e: { constraint?: string }) => e.constraint ?? "error");
      expect(await ins("keluar", "te_one", "contoh_salam", "id")).toBeNull();
      expect(await ins("keluar", "te_one", "contoh_salam", null)).toBe("messages_template_shape");
      expect(await ins("masuk", "pelanggan", "contoh_salam", "id")).toBe("messages_template_shape");
      expect(await ins("keluar", "ai", "contoh_salam", "id")).toBe("messages_template_shape");
      await o.query("insert into whatsapp_templates(waba_id, name, language, category, status) values('100000000000010','contoh_salam','id','UTILITY','APPROVED')");
      expect(((await o.query("insert into whatsapp_templates(waba_id, name, language, category, status) values('100000000000010','contoh_salam','id','UTILITY','APPROVED')").catch((e) => e)) as { constraint?: string }).constraint).toBe("whatsapp_templates_unique");
      // pengaman tahap sebelumnya tetap berlaku
      expect((await o.query("update audit_log set action = 'x'").catch((e) => e)).code).toBe("42501");
      expect((await o.query("update conversation_notes set body = 'x'").catch((e) => e)).code).toBe("42501");
      expect((await o.query("update conversation_ai_events set reason = 'x'").catch((e) => e)).code).toBe("42501");
    } finally { await o.end(); }

    const app = new Client({ connectionString: url("teone_app", "app_test_pw") });
    await app.connect();
    try {
      expect((await app.query("select count(*)::int n from whatsapp_templates")).rows[0].n).toBe(1);
      await app.query("insert into whatsapp_templates(waba_id, name, language, category, status) values('100000000000010','contoh_lain','id','UTILITY','PENDING')");
      expect((await app.query("select count(*)::int n from whatsapp_templates")).rows[0].n).toBe(2);
      await expect(app.query("delete from audit_log")).rejects.toMatchObject({ code: "42501" });
      expect(((await app.query("create table z(a int)").catch((e) => e)) as { code?: string }).code).toBe("42501");
    } finally { await app.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  });
});
