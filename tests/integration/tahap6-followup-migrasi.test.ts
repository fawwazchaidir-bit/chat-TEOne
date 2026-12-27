/**
 * @tahap-6 Migrasi 0024 (PR B1; ADR-0046, ADR-0047): enam tabel `follow_up_*`, pelebaran dua CHECK `messages_source` / `messages_direction_source` (sumber pesan keluar `follow_up`)
 * dan trigger append-only `follow_up_text_versions`. Berkas ini menguji (1) berkas SQL + jurnal + snapshot drizzle SECARA STATIS, (2) skema pada DATABASE KOSONG (database uji dibuat dari nol oleh
 * `tests/global-setup.ts`), dan (3) SNAPSHOT data contoh sebagian: skema 0000–0023 ditanami baris SINTETIS (tabel di `SEEDED`), lalu 0024 diterapkan lewat jalur operasional yang sama (`runMigrations`).
 *
 * BATAS JUJUR snapshot (sama dengan tes migrasi PR A): yang ditanam hanya tabel di `SEEDED` (dibuktikan oleh asersi `before[t] > 0`); tabel di `EMPTY_ONLY` (mis. automation_jobs, ai_agent_versions)
 * ikut dihitung tetapi KOSONG sehingga hanya membuktikan "migrasi tidak menambah baris", BUKAN bahwa data nyata di tabel itu selamat. Snapshot dari data produksi/staging yang sebenarnya = di luar uji ini.
 * Yang TIDAK diklaim: perilaku penjadwal/runner (agen tes lain), bukti Meta nyata, dan tidak ada flag yang dinyalakan oleh berkas ini.
 *
 * Aturan yang ditegakkan database (bukan hanya aplikasi) diuji SATU PER SATU di sini: CHECK, unik (termasuk indeks unik parsial "satu jadwal aktif per percakapan"), FK tanpa CASCADE, nilai bawaan,
 * trigger append-only teks (juga bagi peran aplikasi), dan hak runtime peran aplikasi. Data SINTETIS bertanda CONTOH; tanpa nomor telepon berbentuk Indonesia; tanpa isi chat asli.
 * Status = DIRANCANG sebagai bukti simulasi (database uji nyata, data SINTETIS); hasil eksekusi dicatat di PR/laporan Tahap 6 oleh pembangun, BUKAN di berkas ini; BUKAN bukti Meta nyata.
 * Bagian 4 di akhir berkas (P108-3): migrasi 0025 menaikkan DEFAULT kolom `optout_phrases` dari tiga ke 11 frasa dan memperbarui baris tunggal yang masih berisi tiga frasa lama; diuji pada snapshot 0000–0024 + satu baris sintetis.
 */
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { closeDb } from "@/db/client";
import { DEFAULT_SETTINGS } from "@/modules/follow-up/constants";
import { runMigrations } from "../../scripts/migrate";
import { ownerQuery, resetDb } from "../helpers/db";
import { makeChannel } from "../helpers/fixtures";
import { TEST_ADMIN_URL, TEST_APP_URL, TEST_DB_HOST } from "../test-env";

const SNAP = "teone_snap24";
afterAll(async () => {
  // Pengaman: database snapshot dibuang walau tes snapshot gagal di tengah jalan.
  const adm = new Client({ connectionString: TEST_ADMIN_URL });
  await adm.connect().then(() => adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`)).catch(() => undefined);
  await adm.end().catch(() => undefined);
  await closeDb();
});

const root = path.resolve(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const url = (user: string, pw: string) => `postgres://${user}:${pw}@${TEST_DB_HOST}/${SNAP}`;
const JOURNAL = JSON.parse(read("drizzle/meta/_journal.json")) as { entries: { idx: number; tag: string; when: number }[] };
const TAG = "0024_tahap6_followup_penjadwal";
/** Pernyataan SQL tanpa baris komentar `-- ...` (penanda `--> statement-breakpoint` sudah menjadi pemisah). */
const statements = (sql: string) => sql.split("--> statement-breakpoint").map((s) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n").trim()).filter(Boolean);

const FU_TABLES = ["follow_up_chat_controls", "follow_up_schedules", "follow_up_settings", "follow_up_steps", "follow_up_team_settings", "follow_up_text_versions"];
const CHECK = "23514", UNIQUE = "23505", FK = "23503", NOTNULL = "23502";
/** Urutan menurut nama = urutan byte (sama dengan collation `name` PostgreSQL untuk ASCII); sengaja BUKAN `localeCompare`. */
const byName = (a: readonly string[], b: readonly string[]) => (a[0]! < b[0]! ? -1 : a[0]! > b[0]! ? 1 : 0);

/** [nama FK, tabel, kolom, tabel rujukan]: 13 kunci asing, SEMUA `ON DELETE no action ON UPDATE no action` (tanpa CASCADE). */
const FKS: [string, string, string, string][] = [
  ["follow_up_chat_controls_conversation_id_conversations_id_fk", "follow_up_chat_controls", "conversation_id", "conversations"],
  ["follow_up_chat_controls_opt_out_message_id_messages_id_fk", "follow_up_chat_controls", "opt_out_message_id", "messages"],
  ["follow_up_schedules_conversation_id_conversations_id_fk", "follow_up_schedules", "conversation_id", "conversations"],
  ["follow_up_schedules_channel_id_channels_id_fk", "follow_up_schedules", "channel_id", "channels"],
  ["follow_up_schedules_team_id_teams_id_fk", "follow_up_schedules", "team_id", "teams"],
  ["follow_up_schedules_trigger_message_id_messages_id_fk", "follow_up_schedules", "trigger_message_id", "messages"],
  ["follow_up_schedules_reply_message_id_messages_id_fk", "follow_up_schedules", "reply_message_id", "messages"],
  ["follow_up_steps_schedule_id_follow_up_schedules_id_fk", "follow_up_steps", "schedule_id", "follow_up_schedules"],
  ["follow_up_steps_conversation_id_conversations_id_fk", "follow_up_steps", "conversation_id", "conversations"],
  ["follow_up_steps_message_id_messages_id_fk", "follow_up_steps", "message_id", "messages"],
  ["follow_up_steps_text_version_id_follow_up_text_versions_id_fk", "follow_up_steps", "text_version_id", "follow_up_text_versions"],
  ["follow_up_team_settings_team_id_teams_id_fk", "follow_up_team_settings", "team_id", "teams"],
  ["follow_up_text_versions_team_id_teams_id_fk", "follow_up_text_versions", "team_id", "teams"],
];
/** 12 CHECK tabel baru + 2 CHECK `messages` yang dilebarkan. */
const NEW_CHECKS = [
  "follow_up_chat_controls_optout", "follow_up_schedules_cancel", "follow_up_schedules_status", "follow_up_settings_hours", "follow_up_settings_offset", "follow_up_settings_singleton",
  "follow_up_steps_due", "follow_up_steps_reason", "follow_up_steps_status", "follow_up_steps_step", "follow_up_text_versions_body", "follow_up_text_versions_step",
];
const NEW_INDEXES: [string, string, boolean][] = [ // [nama, tabel, unik]
  ["follow_up_schedules_trigger_unique", "follow_up_schedules", true], ["follow_up_schedules_one_active", "follow_up_schedules", true],
  ["follow_up_schedules_conversation_idx", "follow_up_schedules", false], ["follow_up_schedules_team_idx", "follow_up_schedules", false],
  ["follow_up_steps_unique", "follow_up_steps", true], ["follow_up_steps_queue_idx", "follow_up_steps", false], ["follow_up_steps_conversation_idx", "follow_up_steps", false],
  ["follow_up_text_versions_unique", "follow_up_text_versions", true],
];

/* ═══════════════════════════ 1. Berkas SQL, jurnal, snapshot drizzle (statis) ═══════════════════════════ */

describe("@tahap-6 migrasi 0024: berkas SQL (expand-only), jurnal, dan snapshot drizzle", () => {
  const sql24 = read(`drizzle/${TAG}.sql`);
  const st24 = statements(sql24);
  const snap = (n: string) => JSON.parse(read(`drizzle/meta/${n}_snapshot.json`)) as {
    id: string; prevId: string; tables: Record<string, { columns: Record<string, { type: string; notNull: boolean }>; indexes: Record<string, unknown>; foreignKeys: Record<string, unknown>; checkConstraints: Record<string, { name: string; value: string }> }>;
  };

  it("0024 ada di jurnal pada INDEKS 24 tanpa celah, urutan waktu jurnal naik, tiap entri punya berkas SQL, dan rantai snapshot drizzle tidak putus (prevId 0024 = id 0023)", () => {
    expect(JOURNAL.entries.map((e) => e.idx)).toEqual(JOURNAL.entries.map((_, i) => i));
    expect(JOURNAL.entries[24]?.tag).toBe(TAG); // ditambatkan pada INDEKS: migrasi sesudahnya tidak menggeser makna asersi ini
    expect(JOURNAL.entries[23]?.tag).toBe("0023_tahap6_template_whatsapp");
    expect(JOURNAL.entries.length).toBeGreaterThanOrEqual(25);
    for (let i = 1; i < JOURNAL.entries.length; i++) expect(JOURNAL.entries[i]!.when, `when[${i}] harus lebih besar dari when[${i - 1}] (drizzle menerapkan migrasi menurut waktu)`).toBeGreaterThan(JOURNAL.entries[i - 1]!.when);
    for (const e of JOURNAL.entries) expect(existsSync(path.join(root, `drizzle/${e.tag}.sql`)), `berkas SQL ${e.tag}`).toBe(true);
    const s23 = snap("0023"), s24 = snap("0024");
    expect(s24.prevId).toBe(s23.id);
    expect(s24.id).not.toBe(s23.id);
  });

  it("tanpa pernyataan destruktif: tidak ada DROP TABLE/COLUMN/INDEX/FUNCTION/TRIGGER, TRUNCATE, RENAME, ALTER COLUMN, SET NOT NULL, ADD COLUMN, DELETE/UPDATE/INSERT data, atau CASCADE; satu-satunya DROP = dua CHECK `messages` yang dilebarkan", () => {
    const body = st24.join("\n");
    expect(body).not.toMatch(/\bDROP\s+(TABLE|COLUMN|INDEX|FUNCTION|TRIGGER|SCHEMA|TYPE)\b|\bTRUNCATE\b|\bRENAME\b|\bALTER\s+COLUMN\b|\bSET\s+NOT\s+NULL\b|\bADD\s+COLUMN\b|\bDELETE\s+FROM\b|\bUPDATE\s+"|\bINSERT\s+INTO\b|\bCASCADE\b/i);
    const drops = st24.filter((s) => /\bDROP\b/i.test(s));
    expect(drops.map((d) => d.match(/^ALTER TABLE "(\w+)" DROP CONSTRAINT "(\w+)";?$/)?.slice(1))).toEqual([["messages", "messages_source"], ["messages", "messages_direction_source"]]);
  });

  it("isi tepat 33 pernyataan: 6 CREATE TABLE, 2 DROP CONSTRAINT, 13 FK, 8 indeks, 2 ADD CONSTRAINT CHECK (messages), 1 fungsi, 1 trigger — tidak ada jenis lain", () => {
    const kind = (s: string) =>
      /^CREATE TABLE "/.test(s) ? "create_table" : /^CREATE (UNIQUE )?INDEX "/.test(s) ? "index" : /^ALTER TABLE "\w+" DROP CONSTRAINT "/.test(s) ? "drop_constraint"
        : /^ALTER TABLE "\w+" ADD CONSTRAINT "\w+" FOREIGN KEY/.test(s) ? "fk" : /^ALTER TABLE "\w+" ADD CONSTRAINT "\w+" CHECK/.test(s) ? "check"
          : /^CREATE FUNCTION /.test(s) ? "function" : /^CREATE TRIGGER /.test(s) ? "trigger" : "lain";
    const counts: Record<string, number> = {};
    for (const s of st24) counts[kind(s)] = (counts[kind(s)] ?? 0) + 1;
    expect(counts).toEqual({ create_table: 6, drop_constraint: 2, fk: 13, index: 8, check: 2, function: 1, trigger: 1 });
    expect(st24).toHaveLength(33);
    expect(st24.filter((s) => /^CREATE TABLE "/.test(s)).map((s) => s.match(/^CREATE TABLE "(\w+)"/)![1]).sort()).toEqual(FU_TABLES);
  });

  it("13 kunci asing persis sesuai daftar dan SEMUA `ON DELETE no action ON UPDATE no action` merujuk kolom id; hanya tabel baru yang diberi FK (tabel lama tidak diubah)", () => {
    const found = st24.filter((s) => /FOREIGN KEY/.test(s)).map((s) => {
      const m = s.match(/^ALTER TABLE "(\w+)" ADD CONSTRAINT "(\w+)" FOREIGN KEY \("(\w+)"\) REFERENCES "public"\."(\w+)"\("id"\) ON DELETE no action ON UPDATE no action;?$/);
      expect(m, `bentuk FK tidak dikenali (CASCADE/SET NULL?): ${s.slice(0, 120)}`).not.toBeNull();
      return [m![2]!, m![1]!, m![3]!, m![4]!] as [string, string, string, string];
    });
    expect(found.sort(byName)).toEqual([...FKS].sort(byName));
    for (const [, table] of found) expect(FU_TABLES, `FK pada tabel lama ${table}`).toContain(table);
  });

  it("delapan indeks: nama, tabel, dan sifat unik persis; indeks unik parsial `follow_up_schedules_one_active` bersyarat status = 'aktif'", () => {
    const idx = st24.filter((s) => /^CREATE (UNIQUE )?INDEX "/.test(s)).map((s) => {
      const m = s.match(/^CREATE (UNIQUE )?INDEX "(\w+)" ON "(\w+)" USING btree \(([^)]*)\)( WHERE [^;]*)?;?$/);
      expect(m, `bentuk indeks tidak dikenali: ${s.slice(0, 100)}`).not.toBeNull();
      return { name: m![2]!, table: m![3]!, unique: m![1] !== undefined, cols: m![4]!, where: m![5] ?? null };
    });
    expect(idx.map((i) => [i.name, i.table, i.unique])).toEqual(NEW_INDEXES);
    expect(idx.find((i) => i.name === "follow_up_schedules_one_active")).toMatchObject({ cols: '"conversation_id"', where: ` WHERE "follow_up_schedules"."status" = 'aktif'` });
    expect(idx.filter((i) => i.where !== null).map((i) => i.name)).toEqual(["follow_up_schedules_one_active"]); // hanya satu indeks parsial
  });

  it("dua CHECK `messages` HANYA DILEBARKAN: nilai sumber lama (0004) tetap ada, satu-satunya tambahan adalah 'follow_up' pada pesan KELUAR; pesan masuk tetap hanya pelanggan/history", () => {
    const old = read("drizzle/0004_tahap3_inbox_schema.sql"), neu = sql24;
    const lits = (s: string) => [...s.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!);
    const srcOf = (sql: string) => lits(sql.match(/ADD CONSTRAINT "messages_source" CHECK \(([^;]*)\);/)![1]!);
    const dirOf = (sql: string, dir: "masuk" | "keluar") => lits(sql.match(new RegExp(`'${dir}' AND "messages"\\."source" IN \\(([^)]*)\\)`))![1]!);
    expect(srcOf(old).sort()).toEqual(["ai", "history", "pelanggan", "te_one", "whatsapp_business_app"]); // bukan hasil regex kosong
    expect(srcOf(neu).sort()).toEqual([...srcOf(old), "follow_up"].sort());
    expect(dirOf(old, "masuk").sort()).toEqual(["history", "pelanggan"]);
    expect(dirOf(neu, "masuk").sort()).toEqual(dirOf(old, "masuk").sort()); // pesan masuk TIDAK pernah bersumber follow_up
    expect(dirOf(old, "keluar").sort()).toEqual(["ai", "history", "te_one", "whatsapp_business_app"]);
    expect(dirOf(neu, "keluar").sort()).toEqual([...dirOf(old, "keluar"), "follow_up"].sort());
    // DROP mendahului ADD untuk nama yang sama (satu migrasi = satu transaksi; tidak ada celah tanpa CHECK setelah migrasi)
    for (const n of ["messages_source", "messages_direction_source"]) {
      const iDrop = st24.findIndex((s) => s.includes(`DROP CONSTRAINT "${n}"`)), iAdd = st24.findIndex((s) => s.includes(`ADD CONSTRAINT "${n}" CHECK`));
      expect(iDrop, `${n}: DROP ada`).toBeGreaterThanOrEqual(0);
      expect(iAdd, `${n}: ADD sesudah DROP`).toBeGreaterThan(iDrop);
    }
  });

  it("trigger append-only: fungsi `follow_up_text_versions_immutable` melempar ERRCODE 42501 dan dipasang BEFORE UPDATE OR DELETE FOR EACH ROW hanya pada `follow_up_text_versions`", () => {
    const fn = st24.find((s) => /^CREATE FUNCTION /.test(s))!;
    expect(fn).toMatch(/^CREATE FUNCTION follow_up_text_versions_immutable\(\) RETURNS trigger LANGUAGE plpgsql/);
    expect(fn).toMatch(/RAISE EXCEPTION '[^']*append-only[^']*', TG_OP USING ERRCODE = '42501'/);
    const trg = st24.find((s) => /^CREATE TRIGGER /.test(s))!;
    expect(trg).toMatch(/^CREATE TRIGGER follow_up_text_versions_no_update_delete BEFORE UPDATE OR DELETE ON follow_up_text_versions\s+FOR EACH ROW EXECUTE FUNCTION follow_up_text_versions_immutable\(\);?$/);
  });

  it("snapshot drizzle 0024 EXPAND-ONLY terhadap 0023: tabel lama tidak berubah (kolom, indeks, FK, unik, CHECK) kecuali dua CHECK `messages`; tabel baru = tepat enam `follow_up_*`", () => {
    const a = snap("0023"), b = snap("0024");
    const newNames = Object.keys(b.tables).filter((t) => !(t in a.tables)).sort();
    expect(newNames).toEqual(FU_TABLES.map((t) => `public.${t}`));
    for (const t of Object.keys(a.tables)) {
      expect(b.tables[t], `tabel ${t} hilang dari snapshot 0024`).toBeDefined();
      const { checkConstraints: ca, ...restA } = a.tables[t]!;
      const { checkConstraints: cb, ...restB } = b.tables[t]!;
      expect(restB, `tabel lama ${t}: kolom/indeks/FK/unik berubah`).toEqual(restA);
      if (t !== "public.messages") expect(cb, `tabel lama ${t}: CHECK berubah`).toEqual(ca);
      else {
        const changed = Object.keys({ ...ca, ...cb }).filter((n) => JSON.stringify(ca[n]) !== JSON.stringify(cb[n])).sort();
        expect(changed).toEqual(["messages_direction_source", "messages_source"]);
      }
    }
  });

  it("SQL migrasi, snapshot drizzle, dan skema Drizzle (src/db/schema.ts) KONSISTEN: kolom + tipe + NOT NULL tiap tabel baru, nama CHECK/indeks/FK, dan dua CHECK messages sama persis (pengganti `drizzle-kit generate` yang tidak dijalankan di sini)", () => {
    const b = snap("0024");
    const sqlAll = st24.join("\n");
    for (const s of st24.filter((x) => /^CREATE TABLE "/.test(x))) {
      const t = s.match(/^CREATE TABLE "(\w+)"/)![1]!;
      const cols = [...s.matchAll(/^\t"(\w+)" (uuid|timestamp with time zone|integer|smallint|text\[\]|text|jsonb|boolean)(?=[ ,]|$)/gm)].map((m) => [m[1]!, m[2]!] as const);
      const sc = b.tables[`public.${t}`]!.columns;
      expect(cols.map((c) => c[0]).sort(), `kolom ${t}`).toEqual(Object.keys(sc).sort());
      for (const [n, ty] of cols) {
        expect(sc[n]!.type, `${t}.${n}: tipe`).toBe(ty);
        const line = s.split("\n").find((l) => l.startsWith(`\t"${n}" `))!;
        expect(sc[n]!.notNull, `${t}.${n}: NOT NULL`).toBe(/NOT NULL/.test(line));
      }
    }
    const namesIn = (re: RegExp, text: string) => [...text.matchAll(re)].map((m) => m[1]!).sort();
    const fuTables = Object.entries(b.tables).filter(([k]) => k.startsWith("public.follow_up_")).map(([, v]) => v);
    expect(namesIn(/CONSTRAINT "(follow_up_\w+)" CHECK/g, sqlAll)).toEqual(fuTables.flatMap((t) => Object.keys(t.checkConstraints)).sort());
    expect(namesIn(/CREATE (?:UNIQUE )?INDEX "(\w+)"/g, sqlAll)).toEqual(fuTables.flatMap((t) => Object.keys(t.indexes)).sort());
    expect(namesIn(/ADD CONSTRAINT "(\w+)" FOREIGN KEY/g, sqlAll)).toEqual(fuTables.flatMap((t) => Object.keys(t.foreignKeys)).sort());
    for (const n of ["messages_source", "messages_direction_source"]) {
      const inner = st24.find((s) => s.includes(`ADD CONSTRAINT "${n}" CHECK`))!.match(/CHECK \((.*)\);?$/s)![1];
      expect(inner, `${n}: SQL = snapshot`).toBe(b.tables["public.messages"]!.checkConstraints[n]!.value);
    }
    // skema Drizzle: bagian PR B1 mendefinisikan tabel, CHECK, dan indeks yang sama dengan SQL
    const schema = read("src/db/schema.ts");
    const sec = schema.slice(schema.indexOf("Tahap 6 PR B1 (ADR-0046"));
    expect(sec.length, "bagian skema PR B1 ditemukan").toBeGreaterThan(500);
    expect(namesIn(/pgTable\(\s*"(follow_up_\w+)"/g, sec)).toEqual(FU_TABLES);
    expect(namesIn(/check\("(\w+)"/g, sec)).toEqual([...NEW_CHECKS].sort());
    expect(namesIn(/(?:uniqueIndex|index)\("(\w+)"\)/g, sec)).toEqual(NEW_INDEXES.map((i) => i[0]).sort());
    expect(schema).toMatch(/check\("messages_source", sql`\$\{t\.source\} IN \('pelanggan','te_one','whatsapp_business_app','history','ai','follow_up'\)`\)/);
  });
});

/* ═══════════════════════════ 2. Database kosong: skema, constraint, trigger, hak ═══════════════════════════ */

type PgErr = { code?: string; constraint?: string; message: string; column?: string };
const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const err = async (sql: string, p: unknown[] = []): Promise<PgErr | null> => { try { await ownerQuery(sql, p); return null; } catch (e) { return e as PgErr; } };
const ins = async (sql: string, p: unknown[] = []): Promise<{ e: PgErr | null; id: string | null }> => {
  try { const r = await ownerQuery(sql, p); return { e: null, id: (r.rows[0]?.id as string | undefined) ?? null }; } catch (e) { return { e: e as PgErr, id: null }; }
};
const countOf = async (t: string, where = "true") => Number((await q(`select count(*)::int n from ${t} where ${where}`))[0].n);
/** Asersi: penolakan oleh database dengan kode dan NAMA constraint tertentu (pesan menunjuk penyebab). */
const rejected = (e: PgErr | null, code: string, constraint: string, label: string) => {
  expect(e, `${label}: seharusnya DITOLAK database`).not.toBeNull();
  expect(e?.code, `${label}: kode galat (${e?.message})`).toBe(code);
  expect(e?.constraint, `${label}: nama constraint`).toBe(constraint);
};

type W = { channelId: string; teamId: string; conv: string; trigger: string };
const newConv = async (channelId: string, teamId: string | null) => {
  const [c] = await q("insert into contacts(display_name) values('Kontak CONTOH') returning id");
  const [v] = await q("insert into conversations(contact_id, channel_id, team_id) values($1,$2,$3) returning id", [c.id, channelId, teamId]);
  return v.id as string;
};
const newMsg = async (conv: string, channelId: string, direction = "masuk", source = "pelanggan") =>
  (await q("insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts) values($1,$2,$3,$4,'text','isi sintetis', now()) returning id", [conv, channelId, direction, source]))[0].id as string;
const newTeam = async (name: string) => (await q("insert into teams(name) values($1) returning id", [name]))[0].id as string;
async function world(): Promise<W> {
  const channel = await makeChannel("Kemitraan — contoh", "Kemitraan");
  const teamId = await newTeam("Tim Contoh A");
  const conv = await newConv(channel.id, teamId);
  return { channelId: channel.id, teamId, conv, trigger: await newMsg(conv, channel.id) };
}
type SchedOpts = { conv?: string; triggerConv?: string; channel?: string; team?: string; trigger?: string; reply?: string | null; status?: string; cancel?: string | null; aiVersion?: number };
/**
 * Menyisipkan jadwal; pemicu baru dibuat otomatis (indeks unik pemicu) kecuali diberikan. Pesan pemicu dibuat pada `triggerConv` (bawaan: percakapan dunia uji) supaya `conv` boleh sengaja tidak ada
 * (uji FK) tanpa membuat pembuatan pesan pemicu itu sendiri gagal.
 */
async function insSchedule(w: W, o: SchedOpts = {}) {
  const conv = o.conv ?? w.conv;
  const trigger = o.trigger ?? (await newMsg(o.triggerConv ?? w.conv, w.channelId));
  return ins(
    `insert into follow_up_schedules(conversation_id, channel_id, team_id, trigger_message_id, trigger_at, reply_message_id, ai_version, status, cancel_reason)
     values($1,$2,$3,$4, now(), $5, $6, $7, $8) returning id`,
    [conv, o.channel ?? w.channelId, o.team ?? w.teamId, trigger, o.reply ?? null, o.aiVersion ?? 0, o.status ?? "selesai", o.cancel ?? null],
  );
}
const DUE = "2026-01-05T03:00:00Z";
async function insStep(scheduleId: string, conv: string, o: { step?: number; status: string; due?: string | null; reason?: string | null; message?: string | null; text?: string | null }) {
  return ins(
    "insert into follow_up_steps(schedule_id, conversation_id, step, due_at, status, reason, message_id, text_version_id) values($1,$2,$3,$4::timestamptz,$5,$6,$7,$8) returning id",
    [scheduleId, conv, o.step ?? 1, o.due === undefined ? DUE : o.due, o.status, o.reason ?? null, o.message ?? null, o.text ?? null],
  );
}
const insVersion = (team: string, step: number, ver: number, body: string) => ins("insert into follow_up_text_versions(team_id, step, version_no, body) values($1,$2,$3,$4) returning id", [team, step, ver, body]);
async function withApp<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const app = new Client({ connectionString: TEST_APP_URL });
  await app.connect();
  try { return await fn(app); } finally { await app.end(); }
}
const appErr = async (c: Client, sql: string, p: unknown[] = []): Promise<PgErr | null> => { try { await c.query(sql, p); return null; } catch (e) { return e as PgErr; } };

describe("@tahap-6 migrasi 0024: database kosong — tabel, constraint bernama, indeks, trigger, FK tanpa CASCADE, hak runtime", () => {
  beforeEach(resetDb);

  it("enam tabel `follow_up_*` ada dan KOSONG (tidak ada data yang dibuat diam-diam, termasuk baris pengaturan); tidak ada tabel `follow_up_*` lain di database", async () => {
    for (const t of FU_TABLES) {
      expect((await q("select to_regclass($1::text) r", [t]))[0].r, `${t} ada`).not.toBeNull();
      expect(await countOf(t), `${t} kosong`).toBe(0);
    }
    const all = (await q("select table_name from information_schema.tables where table_schema = 'public' and table_name like 'follow\\_up\\_%' order by 1")).map((r) => r.table_name);
    expect(all).toEqual(FU_TABLES);
  });

  it("14 CHECK bernama ada dan TERVALIDASI (12 tabel baru + messages_source + messages_direction_source); indeks bernama ada dengan sifat unik/biasa yang benar dan kolom yang benar", async () => {
    const expected = [...NEW_CHECKS, "messages_direction_source", "messages_source"].sort();
    const cons = await q("select conname, contype, convalidated from pg_constraint where conname = any($1::text[]) order by conname", [expected]);
    expect(cons.map((r) => r.conname)).toEqual(expected);
    for (const c of cons) expect([c.contype, c.convalidated], c.conname).toEqual(["c", true]);
    const idx = await q("select indexname, tablename, indexdef from pg_indexes where indexname = any($1::text[]) order by indexname", [NEW_INDEXES.map((i) => i[0])]);
    expect(idx.map((r) => r.indexname)).toEqual(NEW_INDEXES.map((i) => i[0]).sort());
    for (const [name, table, unique] of NEW_INDEXES) {
      const r = idx.find((x) => x.indexname === name)!;
      expect(r.tablename, name).toBe(table);
      expect(r.indexdef.startsWith(unique ? "CREATE UNIQUE INDEX" : "CREATE INDEX"), `${name}: ${r.indexdef}`).toBe(true);
    }
    const def = (n: string) => idx.find((x) => x.indexname === n)!.indexdef as string;
    expect(def("follow_up_schedules_trigger_unique")).toMatch(/\(trigger_message_id\)/);
    expect(def("follow_up_schedules_one_active")).toMatch(/\(conversation_id\) WHERE \(status = 'aktif'::text\)/);
    expect(def("follow_up_steps_unique")).toMatch(/\(schedule_id, step\)/);
    expect(def("follow_up_steps_queue_idx")).toMatch(/\(status, due_at\)/);
    expect(def("follow_up_text_versions_unique")).toMatch(/\(team_id, step, version_no\)/);
  });

  it("trigger append-only terpasang dan aktif: BEFORE UPDATE OR DELETE, per baris, TANPA INSERT dan TANPA TRUNCATE; fungsinya bertipe trigger", async () => {
    const trg = await q(`select tgname, tgenabled, (tgtype & 1) <> 0 per_row, (tgtype & 2) <> 0 before, (tgtype & 4) <> 0 on_insert, (tgtype & 8) <> 0 on_delete, (tgtype & 16) <> 0 on_update, (tgtype & 32) <> 0 on_truncate
      from pg_trigger where tgrelid = 'follow_up_text_versions'::regclass and not tgisinternal`);
    expect(trg).toEqual([{ tgname: "follow_up_text_versions_no_update_delete", tgenabled: "O", per_row: true, before: true, on_insert: false, on_delete: true, on_update: true, on_truncate: false }]);
    const fn = await q("select prorettype::regtype::text ret from pg_proc where proname = 'follow_up_text_versions_immutable'");
    expect(fn).toEqual([{ ret: "trigger" }]);
  });

  it("13 FK persis sesuai daftar, semuanya NO ACTION (tanpa CASCADE/SET NULL), dan TIDAK ada FK dari tabel lama ke tabel `follow_up_*` (tabel lama tidak bergantung pada fitur baru)", async () => {
    const fks = await q(`select c.conname, c.conrelid::regclass::text rel, c.confrelid::regclass::text ref, c.confdeltype, c.confupdtype
      from pg_constraint c where c.contype = 'f' and (c.conrelid::regclass::text like 'follow\\_up\\_%' or c.confrelid::regclass::text like 'follow\\_up\\_%') order by c.conname`);
    expect(fks.map((f) => [f.conname, f.rel, f.ref])).toEqual([...FKS].sort(byName).map(([n, t, , r]) => [n, t, r]));
    for (const f of fks) {
      expect([f.confdeltype, f.confupdtype], `${f.conname} (a = NO ACTION)`).toEqual(["a", "a"]);
      expect(f.rel, `${f.conname}: FK hanya boleh berasal dari tabel baru`).toMatch(/^follow_up_/);
    }
  });

  it("tabel yang dirujuk tidak dapat dihapus selagi dirujuk (NO ACTION): tim yang dirujuk `follow_up_team_settings` dan pesan yang dirujuk `follow_up_chat_controls.opt_out_message_id` tetap ada setelah DELETE ditolak", async () => {
    const team = await newTeam("Tim Contoh Rujukan");
    await ownerQuery("insert into follow_up_team_settings(team_id, enabled) values($1,true)", [team]);
    rejected(await err("delete from teams where id = $1", [team]), FK, "follow_up_team_settings_team_id_teams_id_fk", "hapus tim yang dirujuk");
    expect(await countOf("teams", `id = '${team}'`)).toBe(1);
    const w = await world();
    const opt = await newMsg(w.conv, w.channelId);
    await ownerQuery("insert into follow_up_chat_controls(conversation_id, opted_out_at, opt_out_source, opt_out_message_id, opt_out_phrase) values($1, now(), 'pelanggan', $2, 'stop')", [w.conv, opt]);
    rejected(await err("delete from messages where id = $1", [opt]), FK, "follow_up_chat_controls_opt_out_message_id_messages_id_fk", "hapus pesan opt-out yang dirujuk");
    expect(await countOf("messages", `id = '${opt}'`)).toBe(1);
  });

  it("`resetDb` mengosongkan SEMUA tabel `follow_up_*` (rantai penuh enam tabel) dan daftar TRUNCATE di tests/helpers/db.ts mencakup setiap tabel `follow_up_*` yang ada di database (tabel baru kelak tidak lolos tanpa ditambahkan)", async () => {
    const w = await world();
    await ownerQuery("insert into follow_up_settings default values");
    await ownerQuery("insert into follow_up_team_settings(team_id, enabled) values($1,true)", [w.teamId]);
    const v = await insVersion(w.teamId, 1, 1, "Teks CONTOH");
    await ownerQuery("insert into follow_up_chat_controls(conversation_id, paused_at) values($1, now())", [w.conv]);
    const s = await insSchedule(w, { status: "aktif" });
    expect(s.e).toBeNull();
    expect((await insStep(s.id!, w.conv, { status: "terjadwal", text: v.id })).e).toBeNull();
    for (const t of FU_TABLES) expect(await countOf(t), `${t} terisi sebelum reset`).toBe(1);
    await resetDb();
    for (const t of FU_TABLES) expect(await countOf(t), `${t} kosong sesudah reset`).toBe(0);
    const helper = read("tests/helpers/db.ts");
    const truncate = helper.match(/TRUNCATE([\s\S]*?)RESTART IDENTITY/)![1]!;
    const dbTables = (await q("select table_name from information_schema.tables where table_schema = 'public' and table_name like 'follow\\_up\\_%'")).map((r) => r.table_name as string);
    for (const t of dbTables) expect(truncate, `${t} harus ada di TRUNCATE resetDb`).toMatch(new RegExp(`\\b${t}\\b`));
  });

  it("peran APLIKASI: dapat membaca/menambah/mengubah/menghapus tabel baru (hak runtime tanpa perubahan grants.sql) tetapi TIDAK dapat TRUNCATE (opt-out tidak dapat dihapus massal) dan tidak dapat membuat tabel; UPDATE/DELETE teks tetap ditolak trigger", async () => {
    const w = await world();
    await withApp(async (app) => {
      await app.query("insert into follow_up_settings default values");
      await app.query("update follow_up_settings set fu1_offset_minutes = 90");
      expect((await app.query("select fu1_offset_minutes from follow_up_settings")).rows[0].fu1_offset_minutes).toBe(90);
      await app.query("insert into follow_up_team_settings(team_id, enabled) values($1,false)", [w.teamId]);
      await app.query("update follow_up_team_settings set enabled = true where team_id = $1", [w.teamId]);
      await app.query("insert into follow_up_chat_controls(conversation_id, paused_at) values($1, now())", [w.conv]);
      await app.query("delete from follow_up_chat_controls where conversation_id = $1", [w.conv]);
      await app.query("insert into follow_up_text_versions(team_id, step, version_no, body) values($1,1,1,'Teks CONTOH')", [w.teamId]);
      expect((await appErr(app, "update follow_up_text_versions set body = 'ubah'"))?.code, "UPDATE teks oleh peran aplikasi").toBe("42501");
      expect((await appErr(app, "delete from follow_up_text_versions"))?.code, "DELETE teks oleh peran aplikasi").toBe("42501");
      expect((await app.query("select body from follow_up_text_versions")).rows).toEqual([{ body: "Teks CONTOH" }]);
      for (const t of ["follow_up_chat_controls", "follow_up_schedules"]) expect((await appErr(app, `truncate ${t}`))?.code, `TRUNCATE ${t} oleh peran aplikasi`).toBe("42501");
      expect((await appErr(app, "create table z24(a int)"))?.code).toBe("42501");
    });
  });
});

describe("@tahap-6 migrasi 0024: messages — sumber `follow_up` (pesan keluar) dan CHECK yang dilebarkan", () => {
  beforeEach(resetDb);
  type M = { direction?: string; source?: string; history?: boolean; tname?: string | null; tlang?: string | null; key?: string | null };
  const insMsg = (w: W, o: M = {}) => ins(
    `insert into messages(conversation_id, channel_id, direction, source, type, body, is_history, template_name, template_language, idempotency_key)
     values($1,$2,$3,$4,'text','isi sintetis',$5,$6,$7,$8) returning id`,
    [w.conv, w.channelId, o.direction ?? "keluar", o.source ?? "follow_up", o.history ?? false, o.tname ?? null, o.tlang ?? null, o.key ?? null],
  );

  it("pesan KELUAR bersumber `follow_up` DITERIMA (type text, status diproses, kunci idempotensi `fu-<id>`) dan terbaca kembali utuh", async () => {
    const w = await world();
    const key = `fu-${randomUUID()}`;
    const r = await ins(`insert into messages(conversation_id, channel_id, direction, source, type, body, status, idempotency_key) values($1,$2,'keluar','follow_up','text','Teks follow-up CONTOH','diproses',$3) returning id`, [w.conv, w.channelId, key]);
    expect(r.e, r.e?.message).toBeNull();
    expect((await q("select direction, source, type, body, status, is_history, idempotency_key, template_name from messages where id = $1", [r.id])).at(0)).toEqual(
      { direction: "keluar", source: "follow_up", type: "text", body: "Teks follow-up CONTOH", status: "diproses", is_history: false, idempotency_key: key, template_name: null });
  });

  it("pesan MASUK bersumber `follow_up` DITOLAK (`messages_direction_source`), baik pada INSERT maupun UPDATE pesan masuk yang sudah ada; pelanggan tidak pernah 'mengirim follow-up'", async () => {
    const w = await world();
    rejected((await insMsg(w, { direction: "masuk" })).e, CHECK, "messages_direction_source", "INSERT masuk/follow_up");
    rejected(await err("update messages set source = 'follow_up' where id = $1", [w.trigger]), CHECK, "messages_direction_source", "UPDATE pesan masuk menjadi follow_up");
    expect(await countOf("messages", "source = 'follow_up'")).toBe(0);
    expect((await q("select source, direction from messages where id = $1", [w.trigger]))[0]).toEqual({ source: "pelanggan", direction: "masuk" }); // pesan lama utuh
  });

  it("matriks arah × sumber: kombinasi lama tetap sah (masuk: pelanggan/history; keluar: te_one/whatsapp_business_app/history/ai) dan kombinasi tak sah tetap ditolak `messages_direction_source` (tidak ada pelonggaran selain follow_up keluar)", async () => {
    const w = await world();
    const valid: [string, string, boolean][] = [["masuk", "pelanggan", false], ["masuk", "history", true], ["keluar", "te_one", false], ["keluar", "whatsapp_business_app", false], ["keluar", "history", true], ["keluar", "ai", false], ["keluar", "follow_up", false]];
    for (const [direction, source, history] of valid) { const r = await insMsg(w, { direction, source, history }); expect(r.e, `${direction}/${source} harus sah: ${r.e?.message}`).toBeNull(); }
    const invalid: [string, string][] = [["masuk", "te_one"], ["masuk", "whatsapp_business_app"], ["masuk", "ai"], ["masuk", "follow_up"], ["keluar", "pelanggan"]];
    for (const [direction, source] of invalid) rejected((await insMsg(w, { direction, source })).e, CHECK, "messages_direction_source", `${direction}/${source}`);
    expect(await countOf("messages", "conversation_id = '" + w.conv + "'")).toBe(1 + valid.length); // 1 pesan pemicu dari world() + 7 yang sah
  });

  it("nilai sumber yang tidak dikenal ditolak (CHECK `messages_source` atau `messages_direction_source`): 'follow-up', 'FOLLOW_UP', 'system', 'admin', kosong — tidak ada baris yang masuk", async () => {
    const w = await world();
    const before = await countOf("messages");
    for (const source of ["follow-up", "FOLLOW_UP", "Follow_up", "system", "admin", ""]) {
      const e = (await insMsg(w, { source })).e;
      expect(e, `source=${JSON.stringify(source)} harus ditolak`).not.toBeNull();
      expect(e?.code, `source=${JSON.stringify(source)}`).toBe(CHECK);
      expect(["messages_source", "messages_direction_source"], `source=${JSON.stringify(source)}: constraint ${e?.constraint}`).toContain(e?.constraint);
    }
    expect(await countOf("messages")).toBe(before);
  });

  it("`follow_up` tidak boleh bertanda history (`messages_history_consistent`) dan tidak boleh membawa penanda template (`messages_template_shape`: template hanya untuk te_one) — follow-up selalu teks bebas biasa", async () => {
    const w = await world();
    rejected((await insMsg(w, { history: true })).e, CHECK, "messages_history_consistent", "follow_up + is_history");
    rejected((await insMsg(w, { tname: "contoh_salam", tlang: "id" })).e, CHECK, "messages_template_shape", "follow_up + penanda template");
    expect((await insMsg(w, { source: "te_one", tname: "contoh_salam", tlang: "id" })).e, "template te_one (PR A) tetap sah").toBeNull();
  });

  it("kunci idempotensi `fu-<stepId>` unik di seluruh pesan: sisipan kedua ditolak `messages_idempotency_unique`, dan `ON CONFLICT DO NOTHING` (pola runner) tidak menambah baris dan tidak melempar", async () => {
    const w = await world();
    const key = `fu-${randomUUID()}`;
    expect((await insMsg(w, { key })).e).toBeNull();
    rejected((await insMsg(w, { key })).e, UNIQUE, "messages_idempotency_unique", "kunci ganda");
    const again = await q(`insert into messages(conversation_id, channel_id, direction, source, type, body, idempotency_key) values($1,$2,'keluar','follow_up','text','isi sintetis',$3) on conflict do nothing returning id`, [w.conv, w.channelId, key]);
    expect(again).toEqual([]);
    expect(await countOf("messages", `idempotency_key = '${key}'`)).toBe(1);
    expect((await insMsg(w, { key: `fu-${randomUUID()}` })).e, "kunci lain tetap sah").toBeNull();
  });
});

describe("@tahap-6 migrasi 0024: follow_up_settings (singleton), follow_up_team_settings, follow_up_text_versions (append-only)", () => {
  beforeEach(resetDb);

  it("baris pengaturan bawaan: 480–1290 (08.00–21.30), FU-1 = 120 menit, frasa opt-out bawaan, tanpa pembaruan oleh siapa pun; `id` bawaan 1", async () => {
    const [r] = await q("insert into follow_up_settings default values returning *");
    expect(r).toMatchObject({ id: 1, send_start_minute: 480, send_end_minute: 1290, fu1_offset_minutes: 120, optout_phrases: [...DEFAULT_SETTINGS.optOutPhrases], updated_by: null });
    expect(r.updated_at).toBeInstanceOf(Date);
  });

  it("P108-3: DEFAULT kolom `optout_phrases` pada DATABASE NYATA (setelah semua migrasi, termasuk 0025) = 11 frasa = `DEFAULT_SETTINGS.optOutPhrases` (isi DAN urutan): tiga frasa awal D-61 tetap di depan, delapan frasa P108-3 sesudahnya", async () => {
    const [r] = await q("insert into follow_up_settings default values returning optout_phrases");
    expect(r.optout_phrases, "default kolom harus sama dengan konstanta kode (dua salinan: constants.ts dan src/db/schema.ts; migrasi 0025 menaikkannya dari tiga frasa)").toEqual([...DEFAULT_SETTINGS.optOutPhrases]);
    expect(r.optout_phrases).toHaveLength(11);
    expect((r.optout_phrases as string[]).slice(0, 3), "urutan tiga frasa awal tidak berubah").toEqual(["stop", "berhenti", "jangan kirim lagi"]);
  });

  it("singleton: baris kedua (id = 1 lagi) ditolak kunci primer; id selain 1 ditolak CHECK `follow_up_settings_singleton`", async () => {
    await ownerQuery("insert into follow_up_settings default values");
    rejected(await err("insert into follow_up_settings default values"), UNIQUE, "follow_up_settings_pkey", "baris kedua");
    rejected(await err("insert into follow_up_settings(id) values (2)"), CHECK, "follow_up_settings_singleton", "id = 2");
    rejected(await err("insert into follow_up_settings(id) values (0)"), CHECK, "follow_up_settings_singleton", "id = 0");
    expect(await countOf("follow_up_settings")).toBe(1);
  });

  it("jam kirim (`follow_up_settings_hours`): mulai 0–1439, akhir 1–1440, mulai < akhir; nilai tak sah ditolak dan baris TIDAK berubah", async () => {
    await ownerQuery("insert into follow_up_settings default values");
    const set = (s: number, e: number) => err("update follow_up_settings set send_start_minute = $1, send_end_minute = $2", [s, e]);
    const now = async () => (await q("select send_start_minute s, send_end_minute e from follow_up_settings"))[0];
    const VALID_HOURS: [number, number][] = [[0, 1], [0, 1440], [1438, 1439], [1439, 1440], [600, 601], [480, 1290]];
    const INVALID_HOURS: [number, number][] = [[-1, 600], [1440, 1441], [600, 600], [700, 600], [480, 0], [480, 1441], [0, 0], [1440, 1440]];
    for (const [s, e] of VALID_HOURS) {
      expect(await set(s, e), `sah ${s}–${e}`).toBeNull();
      expect(await now()).toEqual({ s, e });
    }
    for (const [s, e] of INVALID_HOURS) {
      rejected(await set(s, e), CHECK, "follow_up_settings_hours", `tak sah ${s}–${e}`);
      expect(await now(), `baris tetap setelah penolakan ${s}–${e}`).toEqual({ s: 480, e: 1290 });
    }
  });

  it("offset FU-1 (`follow_up_settings_offset`): 15–1320 menit; 14 dan 1321 ditolak, batas 15 dan 1320 diterima", async () => {
    await ownerQuery("insert into follow_up_settings default values");
    const set = (n: number) => err("update follow_up_settings set fu1_offset_minutes = $1", [n]);
    for (const n of [15, 120, 1320]) expect(await set(n), `sah ${n}`).toBeNull();
    for (const n of [14, 1321, 0, -5, 100000]) rejected(await set(n), CHECK, "follow_up_settings_offset", `tak sah ${n}`);
    expect((await q("select fu1_offset_minutes n from follow_up_settings"))[0].n).toBe(1320);
  });

  it("kolom pengaturan wajib terisi: `optout_phrases`, `send_start_minute`, `send_end_minute`, `fu1_offset_minutes` tidak boleh NULL (23502)", async () => {
    await ownerQuery("insert into follow_up_settings default values");
    for (const col of ["optout_phrases", "send_start_minute", "send_end_minute", "fu1_offset_minutes"]) {
      const e = await err(`update follow_up_settings set ${col} = null`);
      expect(e?.code, col).toBe(NOTNULL);
      expect(e?.column, col).toBe(col);
    }
  });

  it("follow_up_team_settings: bawaan `enabled = false` (tim tanpa aktivasi eksplisit TIDAK mendapat follow-up), satu baris per tim (PK), FK ke teams", async () => {
    const team = await newTeam("Tim Contoh B");
    const [r] = await q("insert into follow_up_team_settings(team_id) values($1) returning *", [team]);
    expect(r).toMatchObject({ team_id: team, enabled: false, updated_by: null });
    rejected(await err("insert into follow_up_team_settings(team_id) values($1)", [team]), UNIQUE, "follow_up_team_settings_pkey", "tim ganda");
    rejected(await err("insert into follow_up_team_settings(team_id) values($1)", [randomUUID()]), FK, "follow_up_team_settings_team_id_teams_id_fk", "tim tak ada");
    expect(await countOf("follow_up_team_settings")).toBe(1);
  });

  it("teks: `step` hanya 1 atau 2 (`follow_up_text_versions_step`); 0, 3, -1 ditolak; `version_no`, `body`, `team_id` wajib terisi", async () => {
    const team = await newTeam("Tim Contoh C");
    expect((await insVersion(team, 1, 1, "Teks FU-1 CONTOH")).e).toBeNull();
    expect((await insVersion(team, 2, 1, "Teks FU-2 CONTOH")).e).toBeNull();
    for (const step of [0, 3, -1, 10]) rejected((await insVersion(team, step, 1, "Teks CONTOH")).e, CHECK, "follow_up_text_versions_step", `step ${step}`);
    for (const col of ["version_no", "body", "team_id", "step"]) {
      const cols = ["team_id", "step", "version_no", "body"].filter((c) => c !== col);
      const vals: Record<string, unknown> = { team_id: team, step: 1, version_no: 9, body: "Teks CONTOH" };
      const e = await err(`insert into follow_up_text_versions(${cols.join(",")}) values(${cols.map((_, i) => `$${i + 1}`).join(",")})`, cols.map((c) => vals[c]));
      expect(e?.code, `${col} wajib`).toBe(NOTNULL);
      expect(e?.column, `${col} wajib`).toBe(col);
    }
    expect(await countOf("follow_up_text_versions")).toBe(2);
  });

  it("panjang teks (`follow_up_text_versions_body`): hasil `btrim` 1–600 karakter; kosong dan spasi saja ditolak; 600 diterima, 601 ditolak; spasi di tepi tidak dihitung", async () => {
    const team = await newTeam("Tim Contoh D");
    let ver = 0;
    const put = (body: string) => insVersion(team, 1, ++ver, body);
    for (const [label, body] of [["kosong", ""], ["spasi saja", "   "], ["601 karakter", "x".repeat(601)], ["601 + spasi tepi", `  ${"x".repeat(601)}  `]] as const) rejected((await put(body)).e, CHECK, "follow_up_text_versions_body", label);
    for (const [label, body] of [["1 karakter", "a"], ["600 karakter", "x".repeat(600)], ["600 + 40 spasi tepi", `${"x".repeat(600)}${" ".repeat(40)}`], ["spasi tepi", " a "]] as const) expect((await put(body)).e, label).toBeNull();
    expect((await q("select length(body) n from follow_up_text_versions where length(body) > 600"))[0].n).toBe(640); // CHECK memakai btrim, bukan panjang mentah
    expect(await countOf("follow_up_text_versions")).toBe(4);
  });

  it("versi teks unik per (tim, langkah, nomor versi) — `follow_up_text_versions_unique`: duplikat ditolak; nomor sama pada langkah lain atau tim lain diterima; FK ke teams", async () => {
    const t1 = await newTeam("Tim Contoh E"), t2 = await newTeam("Tim Contoh F");
    expect((await insVersion(t1, 1, 1, "Teks CONTOH")).e).toBeNull();
    rejected((await insVersion(t1, 1, 1, "Teks lain CONTOH")).e, UNIQUE, "follow_up_text_versions_unique", "versi ganda");
    expect((await insVersion(t1, 2, 1, "Teks FU-2 CONTOH")).e, "langkah lain").toBeNull();
    expect((await insVersion(t2, 1, 1, "Teks tim lain CONTOH")).e, "tim lain").toBeNull();
    expect((await insVersion(t1, 1, 2, "Teks versi 2 CONTOH")).e, "versi berikutnya").toBeNull();
    rejected((await insVersion(randomUUID(), 1, 1, "Teks CONTOH")).e, FK, "follow_up_text_versions_team_id_teams_id_fk", "tim tak ada");
    expect(await countOf("follow_up_text_versions")).toBe(4);
  });

  it("APPEND-ONLY di database: UPDATE (termasuk yang tidak mengubah isi) dan DELETE ditolak 42501 untuk PEMILIK maupun peran APLIKASI; baris lama utuh; INSERT versi baru tetap boleh", async () => {
    const team = await newTeam("Tim Contoh G");
    const v1 = await insVersion(team, 1, 1, "Teks versi 1 CONTOH");
    const dump = async () => JSON.stringify(await q("select id, team_id, step, version_no, body, created_at from follow_up_text_versions order by version_no"));
    const before = await dump();
    const attempts: [string, string, RegExp][] = [
      ["update follow_up_text_versions set body = 'diubah'", "UPDATE isi", /append-only: UPDATE ditolak/],
      ["update follow_up_text_versions set body = body", "UPDATE tanpa perubahan nilai", /append-only: UPDATE ditolak/],
      ["update follow_up_text_versions set version_no = 99", "UPDATE nomor versi", /append-only: UPDATE ditolak/],
      ["delete from follow_up_text_versions", "DELETE", /append-only: DELETE ditolak/],
    ];
    for (const [sql, label, msg] of attempts) {
      const e = await err(sql);
      expect(e?.code, `pemilik: ${label}`).toBe("42501");
      expect(e?.message, `pemilik: ${label}`).toMatch(msg);
      expect(await dump(), `pemilik: baris utuh setelah ${label}`).toBe(before);
    }
    await withApp(async (app) => {
      for (const [sql, label, msg] of attempts) {
        const e = await appErr(app, sql);
        expect(e?.code, `aplikasi: ${label}`).toBe("42501");
        expect(e?.message, `aplikasi: ${label}`).toMatch(msg);
      }
    });
    expect(await dump(), "baris utuh setelah semua percobaan").toBe(before);
    expect((await insVersion(team, 1, 2, "Teks versi 2 CONTOH")).e, "INSERT versi baru").toBeNull();
    expect(await countOf("follow_up_text_versions")).toBe(2);
    expect(v1.id).not.toBeNull();
  });

  it("langkah menunjuk versi teks lewat FK `follow_up_steps.text_version_id`: versi yang dirujuk langkah tetap ada (DELETE ditolak trigger), dan FK menolak versi teks yang tidak ada", async () => {
    const w = await world();
    const v = await insVersion(w.teamId, 1, 1, "Teks CONTOH");
    const s = await insSchedule(w, { status: "aktif" });
    expect((await insStep(s.id!, w.conv, { status: "dikirim", text: v.id })).e).toBeNull();
    expect((await err("delete from follow_up_text_versions where id = $1", [v.id]))?.code).toBe("42501");
    expect(await countOf("follow_up_text_versions")).toBe(1);
    rejected((await insStep(s.id!, w.conv, { step: 2, status: "dikirim", text: randomUUID() })).e, FK, "follow_up_steps_text_version_id_follow_up_text_versions_id_fk", "versi tak ada");
  });
});

describe("@tahap-6 migrasi 0024: follow_up_chat_controls (jeda dan opt-out per percakapan)", () => {
  beforeEach(resetDb);
  const ctl = (conv: string, optedOutAt: string | null, source: string | null, paused = false) => err(
    "insert into follow_up_chat_controls(conversation_id, paused_at, opted_out_at, opt_out_source) values($1, $2::timestamptz, $3::timestamptz, $4)", [conv, paused ? "2026-01-05T03:00:00Z" : null, optedOutAt, source]);

  it("satu baris kendali per percakapan (PK) dengan FK ke conversations dan ke messages (pesan opt-out); percakapan atau pesan yang tidak ada ditolak", async () => {
    const w = await world();
    expect(await ctl(w.conv, null, null, true)).toBeNull();
    rejected(await ctl(w.conv, null, null, true), UNIQUE, "follow_up_chat_controls_pkey", "kendali ganda");
    rejected(await ctl(randomUUID(), null, null, true), FK, "follow_up_chat_controls_conversation_id_conversations_id_fk", "percakapan tak ada");
    const c2 = await newConv(w.channelId, w.teamId);
    rejected(await err("insert into follow_up_chat_controls(conversation_id, opted_out_at, opt_out_source, opt_out_message_id) values($1, now(), 'pelanggan', $2)", [c2, randomUUID()]), FK, "follow_up_chat_controls_opt_out_message_id_messages_id_fk", "pesan opt-out tak ada");
    expect(await countOf("follow_up_chat_controls")).toBe(1);
  });

  it("CHECK `follow_up_chat_controls_optout`: waktu opt-out dan sumber terisi BERSAMA atau kosong bersama; sumber hanya 'pelanggan' atau 'admin' — enam kombinasi tak sah ditolak, tiga kombinasi sah diterima", async () => {
    const w = await world();
    const valid: [string | null, string | null, boolean][] = [[null, null, true], ["2026-01-05T03:00:00Z", "pelanggan", false], ["2026-01-05T03:00:00Z", "admin", false]];
    for (const [at, src, paused] of valid) expect(await ctl(await newConv(w.channelId, w.teamId), at, src, paused), `sah (${at}, ${src})`).toBeNull();
    const invalid: [string | null, string | null][] = [["2026-01-05T03:00:00Z", null], [null, "pelanggan"], [null, "admin"], ["2026-01-05T03:00:00Z", "sistem"], ["2026-01-05T03:00:00Z", ""], ["2026-01-05T03:00:00Z", "Pelanggan"]];
    for (const [at, src] of invalid) rejected(await ctl(await newConv(w.channelId, w.teamId), at, src), CHECK, "follow_up_chat_controls_optout", `tak sah (${at}, ${src})`);
    expect(await countOf("follow_up_chat_controls")).toBe(3);
  });

  it("pencabutan opt-out: mengosongkan KEDUA sisi (waktu dan sumber) diterima; mengosongkan satu sisi saja ditolak; jeda tetap independen dari opt-out", async () => {
    const w = await world();
    await ownerQuery("insert into follow_up_chat_controls(conversation_id, paused_at, opted_out_at, opt_out_source, opt_out_phrase) values($1, now(), now(), 'pelanggan', 'stop')", [w.conv]);
    rejected(await err("update follow_up_chat_controls set opted_out_at = null"), CHECK, "follow_up_chat_controls_optout", "hanya waktu dikosongkan");
    rejected(await err("update follow_up_chat_controls set opt_out_source = null"), CHECK, "follow_up_chat_controls_optout", "hanya sumber dikosongkan");
    expect(await err("update follow_up_chat_controls set opted_out_at = null, opt_out_source = null, opt_out_phrase = null"), "cabut keduanya").toBeNull();
    expect((await q("select opted_out_at, opt_out_source, paused_at is not null paused from follow_up_chat_controls"))[0]).toEqual({ opted_out_at: null, opt_out_source: null, paused: true });
  });

  it("opt-out admin tidak butuh pesan/frasa (kolom pesan dan frasa boleh NULL); opt-out pelanggan menyimpan id pesan dan frasa DAFTAR (bukan isi pesan)", async () => {
    const w = await world();
    const c2 = await newConv(w.channelId, w.teamId);
    expect(await err("insert into follow_up_chat_controls(conversation_id, opted_out_at, opt_out_source, opt_out_by) values($1, now(), 'admin', $2)", [w.conv, randomUUID()]), "admin: opt_out_by tanpa FK (jejak saja)").toBeNull();
    expect(await err("insert into follow_up_chat_controls(conversation_id, opted_out_at, opt_out_source, opt_out_message_id, opt_out_phrase) values($1, now(), 'pelanggan', $2, 'stop')", [c2, w.trigger])).toBeNull();
    const rows = await q("select conversation_id, opt_out_source s, opt_out_message_id m, opt_out_phrase p from follow_up_chat_controls order by opt_out_source desc");
    expect(rows).toEqual([{ conversation_id: c2, s: "pelanggan", m: w.trigger, p: "stop" }, { conversation_id: w.conv, s: "admin", m: null, p: null }]);
  });
});

describe("@tahap-6 migrasi 0024: follow_up_schedules (satu jadwal per periode diam) dan follow_up_steps (FU-1/FU-2)", () => {
  beforeEach(resetDb);

  it("nilai bawaan jadwal: status `aktif`, `plan_snapshot` = {}, tanpa alasan/waktu batal/balasan, waktu pembuatan terisi; kolom wajib (ai_version, trigger_at, tim, pemicu) tidak boleh NULL", async () => {
    const w = await world();
    const [r] = await q("insert into follow_up_schedules(conversation_id, channel_id, team_id, trigger_message_id, trigger_at, ai_version) values($1,$2,$3,$4, now(), 3) returning *", [w.conv, w.channelId, w.teamId, w.trigger]);
    expect(r).toMatchObject({ status: "aktif", cancel_reason: null, canceled_at: null, reply_message_id: null, ai_version: 3 });
    expect(r.plan_snapshot).toEqual({}); // toMatchObject({}) cocok dengan objek apa pun; persamaan penuh diasersi terpisah
    expect(r.created_at).toBeInstanceOf(Date);
    expect(r.updated_at).toBeInstanceOf(Date);
    const all: Record<string, unknown> = { conversation_id: w.conv, channel_id: w.channelId, team_id: w.teamId, trigger_message_id: await newMsg(w.conv, w.channelId), trigger_at: "2026-01-05T03:00:00Z", ai_version: 1 };
    for (const col of Object.keys(all)) {
      const cols = Object.keys(all).filter((c) => c !== col);
      const e = await err(`insert into follow_up_schedules(${cols.join(",")}) values(${cols.map((_, i) => `$${i + 1}`).join(",")})`, cols.map((c) => all[c]));
      expect(e?.code, `${col} wajib`).toBe(NOTNULL);
      expect(e?.column, `${col} wajib`).toBe(col);
    }
  });

  it("status jadwal (`follow_up_schedules_status`): hanya aktif/selesai/batal; nilai lain ditolak", async () => {
    const w = await world();
    expect((await insSchedule(w, { status: "selesai" })).e).toBeNull();
    expect((await insSchedule(w, { status: "batal", cancel: "opt_out" })).e).toBeNull();
    expect((await insSchedule(w, { status: "aktif" })).e).toBeNull();
    for (const status of ["dibatalkan", "AKTIF", "", "diproses", "terjadwal"]) rejected((await insSchedule(w, { status })).e, CHECK, "follow_up_schedules_status", `status ${JSON.stringify(status)}`);
    expect(await countOf("follow_up_schedules")).toBe(3);
  });

  it("alasan batal (`follow_up_schedules_cancel`): status `batal` WAJIB beralasan dan hanya `batal` yang beralasan; alasan berakhiran detail (`ai_off:eskalasi`, `kill_switch:global`) diterima", async () => {
    const w = await world();
    rejected((await insSchedule(w, { status: "batal", cancel: null })).e, CHECK, "follow_up_schedules_cancel", "batal tanpa alasan");
    rejected((await insSchedule(w, { status: "aktif", cancel: "opt_out" })).e, CHECK, "follow_up_schedules_cancel", "aktif beralasan");
    rejected((await insSchedule(w, { status: "selesai", cancel: "opt_out" })).e, CHECK, "follow_up_schedules_cancel", "selesai beralasan");
    for (const cancel of ["pelanggan_membalas", "ai_off:eskalasi", "kill_switch:global"]) expect((await insSchedule(w, { status: "batal", cancel })).e, cancel).toBeNull();
    expect(await countOf("follow_up_schedules")).toBe(3);
    // jalur UPDATE: menghapus alasan dari jadwal yang sudah batal ditolak (alasan batal tidak dapat "dihapus diam-diam")
    rejected(await err("update follow_up_schedules set cancel_reason = null where cancel_reason = 'pelanggan_membalas'"), CHECK, "follow_up_schedules_cancel", "UPDATE alasan menjadi NULL pada jadwal batal");
    expect(await countOf("follow_up_schedules", "cancel_reason = 'pelanggan_membalas'")).toBe(1);
  });

  it("satu pemicu = satu jadwal (`follow_up_schedules_trigger_unique`): jadwal kedua atas pesan pemicu yang sama ditolak walau jadwal pertama sudah batal; pemicu berbeda diterima", async () => {
    const w = await world();
    expect((await insSchedule(w, { trigger: w.trigger, status: "batal", cancel: "digantikan" })).e).toBeNull();
    rejected((await insSchedule(w, { trigger: w.trigger, status: "aktif" })).e, UNIQUE, "follow_up_schedules_trigger_unique", "pemicu ganda");
    rejected((await insSchedule(w, { trigger: w.trigger, status: "selesai" })).e, UNIQUE, "follow_up_schedules_trigger_unique", "pemicu ganda (selesai)");
    expect((await insSchedule(w, { status: "aktif" })).e, "pemicu lain").toBeNull();
  });

  it("SATU jadwal AKTIF per percakapan (indeks unik parsial `follow_up_schedules_one_active`): aktif kedua ditolak; aktif di percakapan lain, serta banyak jadwal selesai/batal pada percakapan yang sama, diterima; sesudah yang lama batal, jadwal aktif baru diterima; menghidupkan kembali jadwal batal saat sudah ada yang aktif ditolak", async () => {
    const w = await world();
    const a1 = await insSchedule(w, { status: "aktif" });
    expect(a1.e).toBeNull();
    rejected((await insSchedule(w, { status: "aktif" })).e, UNIQUE, "follow_up_schedules_one_active", "aktif kedua pada percakapan yang sama");
    const other = await newConv(w.channelId, w.teamId);
    expect((await insSchedule(w, { conv: other, triggerConv: other, status: "aktif" })).e, "aktif pada percakapan lain").toBeNull();
    for (const n of [1, 2, 3]) expect((await insSchedule(w, { status: n === 1 ? "selesai" : "batal", cancel: n === 1 ? null : `alasan_contoh_${n}` })).e, `riwayat ke-${n}`).toBeNull();
    // "digantikan": yang lama dibatalkan dulu, lalu yang baru boleh aktif (pola schedule.ts)
    expect(await err("update follow_up_schedules set status = 'batal', cancel_reason = 'digantikan', canceled_at = now() where id = $1", [a1.id])).toBeNull();
    const a2 = await insSchedule(w, { status: "aktif" });
    expect(a2.e, "aktif baru sesudah yang lama batal").toBeNull();
    // menghidupkan kembali yang batal ketika a2 aktif ⇒ ditolak (database menjaga invarian, bukan hanya aplikasi)
    rejected(await err("update follow_up_schedules set status = 'aktif', cancel_reason = null, canceled_at = null where id = $1", [a1.id]), UNIQUE, "follow_up_schedules_one_active", "hidupkan kembali saat ada aktif");
    expect(await countOf("follow_up_schedules", `conversation_id = '${w.conv}' and status = 'aktif'`)).toBe(1);
  });

  it("FK jadwal: percakapan, channel, tim, pesan pemicu, dan pesan balasan yang tidak ada ditolak dengan nama FK masing-masing; balasan boleh NULL; balasan menunjuk pesan nyata diterima", async () => {
    const w = await world();
    const cases: [string, SchedOpts, string][] = [
      ["percakapan", { conv: randomUUID() }, "follow_up_schedules_conversation_id_conversations_id_fk"],
      ["channel", { channel: randomUUID() }, "follow_up_schedules_channel_id_channels_id_fk"],
      ["tim", { team: randomUUID() }, "follow_up_schedules_team_id_teams_id_fk"],
      ["pesan pemicu", { trigger: randomUUID() }, "follow_up_schedules_trigger_message_id_messages_id_fk"],
      ["pesan balasan", { reply: randomUUID() }, "follow_up_schedules_reply_message_id_messages_id_fk"],
    ];
    for (const [label, o, constraint] of cases) rejected((await insSchedule(w, o)).e, FK, constraint, `${label} tak ada`);
    const reply = await newMsg(w.conv, w.channelId, "keluar", "ai");
    const ok = await insSchedule(w, { reply, status: "aktif" });
    expect(ok.e, ok.e?.message).toBeNull();
    expect((await q("select reply_message_id from follow_up_schedules where id = $1", [ok.id]))[0].reply_message_id).toBe(reply);
    expect(await countOf("follow_up_schedules")).toBe(1);
  });

  it("nilai bawaan langkah: status `terjadwal`, percobaan 0, tanpa sewa/pesan/versi teks/waktu kirim/alasan; waktu pembuatan terisi", async () => {
    const w = await world();
    const s = await insSchedule(w, { status: "aktif" });
    const [r] = await q("insert into follow_up_steps(schedule_id, conversation_id, step, due_at) values($1,$2,1,$3::timestamptz) returning *", [s.id, w.conv, DUE]);
    expect(r).toMatchObject({ status: "terjadwal", attempts: 0, lease_id: null, locked_until: null, message_id: null, text_version_id: null, sent_at: null, reason: null });
    expect(r.created_at).toBeInstanceOf(Date);
    expect(r.updated_at).toBeInstanceOf(Date);
  });

  it("nomor langkah (`follow_up_steps_step`): hanya 1 atau 2; 0, 3, -1 ditolak; satu jadwal memuat paling banyak satu baris per langkah (`follow_up_steps_unique`), langkah yang sama di jadwal lain diterima", async () => {
    const w = await world();
    const s = await insSchedule(w, { status: "aktif" });
    for (const step of [0, 3, -1, 99]) rejected((await insStep(s.id!, w.conv, { step, status: "terjadwal" })).e, CHECK, "follow_up_steps_step", `step ${step}`);
    expect((await insStep(s.id!, w.conv, { step: 1, status: "terjadwal" })).e).toBeNull();
    expect((await insStep(s.id!, w.conv, { step: 2, status: "terjadwal" })).e).toBeNull();
    rejected((await insStep(s.id!, w.conv, { step: 1, status: "terjadwal" })).e, UNIQUE, "follow_up_steps_unique", "FU-1 ganda");
    rejected((await insStep(s.id!, w.conv, { step: 2, status: "dilewati", reason: "terlambat", due: null })).e, UNIQUE, "follow_up_steps_unique", "FU-2 ganda");
    const s2 = await insSchedule(w);
    expect((await insStep(s2.id!, w.conv, { step: 1, status: "terjadwal" })).e, "langkah sama di jadwal lain").toBeNull();
    expect(await countOf("follow_up_steps")).toBe(3);
  });

  it("status langkah (`follow_up_steps_status`): delapan nilai sah diterima (dengan pendamping wajibnya) dan nilai lain ditolak (aktif, terkirim, huruf besar, kosong)", async () => {
    const w = await world();
    const valid: [string, { due?: string | null; reason?: string | null }][] = [
      ["terjadwal", {}], ["diproses", {}], ["dikirim", {}], ["selesai", {}], ["gagal", {}], ["belum_pasti", {}],
      ["dilewati", { reason: "terlambat", due: null }], ["batal", { reason: "opt_out", due: null }],
    ];
    for (const [status, o] of valid) {
      const s = await insSchedule(w);
      const r = await insStep(s.id!, w.conv, { status, ...o });
      expect(r.e, `${status} harus sah: ${r.e?.message}`).toBeNull();
    }
    for (const status of ["aktif", "terkirim", "DILEWATI", "Batal", "", "ditunda"]) {
      const s = await insSchedule(w);
      rejected((await insStep(s.id!, w.conv, { status, reason: "alasan_contoh", due: DUE })).e, CHECK, "follow_up_steps_status", `status ${JSON.stringify(status)}`);
    }
    expect(await countOf("follow_up_steps")).toBe(8);
  });

  it("alasan wajib untuk `dilewati` dan `batal` (`follow_up_steps_reason`); status lain boleh tanpa alasan; `dilewati`/`batal` boleh tanpa waktu jatuh tempo", async () => {
    const w = await world();
    for (const status of ["dilewati", "batal"]) {
      const s = await insSchedule(w);
      rejected((await insStep(s.id!, w.conv, { status, reason: null, due: null })).e, CHECK, "follow_up_steps_reason", `${status} tanpa alasan`);
      rejected((await insStep(s.id!, w.conv, { status, reason: null, due: DUE })).e, CHECK, "follow_up_steps_reason", `${status} tanpa alasan walau ada due`);
      expect((await insStep(s.id!, w.conv, { status, reason: "alasan_contoh", due: null })).e, `${status} beralasan tanpa due`).toBeNull();
    }
    for (const status of ["terjadwal", "diproses", "dikirim", "selesai", "gagal", "belum_pasti"]) {
      const s = await insSchedule(w);
      expect((await insStep(s.id!, w.conv, { status, reason: null, due: DUE })).e, `${status} tanpa alasan`).toBeNull();
    }
  });

  it("waktu jatuh tempo wajib untuk status selain `dilewati`/`batal` (`follow_up_steps_due`): terjadwal, diproses, dikirim, selesai, gagal, belum_pasti tanpa `due_at` ditolak; mengosongkan `due_at` pada langkah terjadwal lewat UPDATE ditolak", async () => {
    const w = await world();
    for (const status of ["terjadwal", "diproses", "dikirim", "selesai", "gagal", "belum_pasti"]) {
      const s = await insSchedule(w);
      rejected((await insStep(s.id!, w.conv, { status, due: null })).e, CHECK, "follow_up_steps_due", `${status} tanpa due_at`);
    }
    const s = await insSchedule(w, { status: "aktif" });
    const ok = await insStep(s.id!, w.conv, { status: "terjadwal" });
    expect(ok.e).toBeNull();
    rejected(await err("update follow_up_steps set due_at = null where id = $1", [ok.id]), CHECK, "follow_up_steps_due", "UPDATE due_at menjadi NULL");
    expect((await q("select due_at is not null ada from follow_up_steps where id = $1", [ok.id]))[0].ada).toBe(true);
  });

  it("FK langkah: jadwal, percakapan, pesan, dan versi teks yang tidak ada ditolak dengan nama FK masing-masing; pesan dan versi teks nyata diterima", async () => {
    const w = await world();
    const s = await insSchedule(w, { status: "aktif" });
    const msg = await newMsg(w.conv, w.channelId, "keluar", "follow_up");
    const v = await insVersion(w.teamId, 1, 1, "Teks CONTOH");
    rejected((await insStep(randomUUID(), w.conv, { status: "terjadwal" })).e, FK, "follow_up_steps_schedule_id_follow_up_schedules_id_fk", "jadwal tak ada");
    rejected((await insStep(s.id!, randomUUID(), { status: "terjadwal" })).e, FK, "follow_up_steps_conversation_id_conversations_id_fk", "percakapan tak ada");
    rejected((await insStep(s.id!, w.conv, { status: "dikirim", message: randomUUID() })).e, FK, "follow_up_steps_message_id_messages_id_fk", "pesan tak ada");
    rejected((await insStep(s.id!, w.conv, { status: "dikirim", text: randomUUID() })).e, FK, "follow_up_steps_text_version_id_follow_up_text_versions_id_fk", "versi teks tak ada");
    const ok = await insStep(s.id!, w.conv, { status: "dikirim", message: msg, text: v.id });
    expect(ok.e, ok.e?.message).toBeNull();
    expect((await q("select message_id, text_version_id from follow_up_steps where id = $1", [ok.id]))[0]).toEqual({ message_id: msg, text_version_id: v.id });
  });

  it("jadwal yang dirujuk langkah tidak dapat dihapus (NO ACTION): DELETE jadwal ditolak FK dan langkah tetap ada", async () => {
    const w = await world();
    const s = await insSchedule(w, { status: "aktif" });
    expect((await insStep(s.id!, w.conv, { status: "terjadwal" })).e).toBeNull();
    rejected(await err("delete from follow_up_schedules where id = $1", [s.id]), FK, "follow_up_steps_schedule_id_follow_up_schedules_id_fk", "hapus jadwal yang dirujuk langkah");
    expect(await countOf("follow_up_schedules")).toBe(1);
    expect(await countOf("follow_up_steps")).toBe(1);
  });
});

/* ═══════════════════════════ 3. Snapshot data contoh 0000–0023 → 0024 ═══════════════════════════ */

describe("@tahap-6 migrasi 0024: snapshot data contoh SEBAGIAN (tabel di SEEDED) 0000–0023 → 0024", () => {
  it("0 kehilangan data pada tabel yang ditanam (jumlah baris dan isi pesan identik termasuk penanda template PR A); tabel baru mulai KOSONG dan tidak ada flag yang menyala; sumber follow_up baru berlaku sesudah migrasi; peran aplikasi dapat memakainya; diulang = idempoten", async () => {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig24-"));
    const before: Record<string, number> = {};
    let messagesBefore = "";
    let teamBefore = "";
    // Tabel yang BENAR-BENAR ditanam (baris > 0 diasersi di bawah): Tahap 1 (pengguna, channel, flag, kill switch, audit, tim), Tahap 2 (koneksi, kontak, identitas, percakapan, pesan masuk/keluar
    // TE One/AI/echo/history/gambar/template, sumber lead), Tahap 3 (event AI, catatan, balasan cepat), Tahap 4 (agent AI, eskalasi AI), Tahap 5 (label, pipeline, status pipeline), Tahap 6 PR A (template).
    const SEEDED = ["users", "teams", "channels", "channel_connections", "contacts", "contact_identities", "conversations", "messages", "conversation_ai_events", "conversation_notes", "quick_replies", "ai_agents", "audit_log", "feature_flag_overrides", "kill_switches", "lead_sources", "ai_escalations", "labels", "pipelines", "pipeline_statuses", "whatsapp_templates"];
    // Tabel yang ikut dihitung tetapi KOSONG pada snapshot ini: hanya membuktikan 0 baris tertambah, bukan keselamatan data.
    const EMPTY_ONLY = ["automation_jobs", "domain_outbox", "ai_agent_versions"];
    const COUNTED = [...SEEDED, ...EMPTY_ONLY];
    const FINGERPRINT = "select id, conversation_id, channel_id, direction, source, type, body, status, is_history, template_name, template_language from messages order by id";
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo23 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 23) };
      expect(upTo23.entries).toHaveLength(24);
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo23));
      for (const e of upTo23.entries) cpSync(path.join(root, `drizzle/${e.tag}.sql`), path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(read("db/grants.sql"));
      await pool.query(`
        insert into users(email,name,password_hash,is_super_admin,must_change_password) values ('a@contoh.test','A','x',true,false);
        insert into teams(name) values ('Tim Contoh Snapshot');
        insert into channels(name,function_label,integration_kind,environment,is_sample) values ('Kemitraan — contoh','Kemitraan','cloud_api_only','development',true);
        insert into channel_connections(channel_id, waba_id, phone_number_id, verification_status, verification_mode, verified_at) select id, '100000000000010', '200000000000010', 'terverifikasi', 'simulasi', now() from channels;
        insert into contacts(display_name) values ('Peserta Uji');
        insert into contact_identities(contact_id, identity_type, identity_value) select id, 'wa_id', '15550010001' from contacts;
        insert into conversations(contact_id, channel_id, team_id, ai_status, ai_off_reason, ai_version) select c.id, ch.id, (select id from teams limit 1), 'off', 'manual', 3 from contacts c, channels ch;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'masuk', 'pelanggan', 'text', 'halo sintetis', now(), null from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'keluar', 'te_one', 'text', 'balasan sintetis', now(), 'terkirim' from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'keluar', 'ai', 'text', 'balasan ai sintetis', now(), 'terkirim' from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'keluar', 'whatsapp_business_app', 'text', 'echo sintetis', now(), 'terkirim' from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status, is_history) select id, channel_id, 'masuk', 'history', 'text', 'riwayat sintetis', now(), null, true from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status) select id, channel_id, 'masuk', 'pelanggan', 'image', 'gambar sintetis', now(), null from conversations;
        insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, status, template_name, template_language) select id, channel_id, 'keluar', 'te_one', 'text', 'templat sintetis CONTOH', now(), 'terkirim', 'contoh_salam', 'id' from conversations;
        insert into whatsapp_templates(waba_id, name, language, category, status) values ('100000000000010','contoh_salam','id','UTILITY','APPROVED');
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
      expect(before.messages).toBe(7);
      messagesBefore = JSON.stringify((await pool.query(FINGERPRINT)).rows);
      teamBefore = (await pool.query("select team_id from conversations")).rows[0].team_id;
      expect(teamBefore).toMatch(/^[0-9a-f-]{36}$/);
      // SEBELUM 0024: tabel follow_up_* belum ada dan sumber `follow_up` ditolak (CHECK lama)
      for (const t of FU_TABLES) expect((await pool.query("select to_regclass($1::text) r", [t])).rows[0].r, `${t} belum ada sebelum 0024`).toBeNull();
      const preErr = await pool.query("insert into messages(conversation_id, channel_id, direction, source, type, body) select id, channel_id, 'keluar', 'follow_up', 'text', 'x' from conversations").then(() => null, (e: PgErr) => e);
      expect(preErr?.code, "sumber follow_up harus ditolak CHECK lama").toBe(CHECK);
      expect((await pool.query("select count(*)::int n from messages")).rows[0].n).toBe(before.messages);
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // jalur operasional yang sama; menerapkan 0024 (dan hak runtime)
    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // diulang = idempoten
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n).toBe(JOURNAL.entries.length);
      expect(JOURNAL.entries.length).toBeGreaterThanOrEqual(25);
      for (const t of COUNTED) expect((await o.query(`select count(*)::int n from ${t}`)).rows[0].n, t).toBe(before[t]); // 0 kehilangan data
      expect(JSON.stringify((await o.query(FINGERPRINT)).rows)).toBe(messagesBefore);                                  // isi pesan lama (termasuk penanda template PR A) tidak berubah sedikit pun
      expect((await o.query("select ai_status, ai_off_reason, ai_version, team_id from conversations")).rows[0]).toEqual({ ai_status: "off", ai_off_reason: "manual", ai_version: 3, team_id: teamBefore }); // status AI dan tim utuh
      expect((await o.query("select count(*)::int n from whatsapp_templates")).rows[0].n).toBe(1);
      for (const n of ["messages_source", "messages_direction_source"]) expect((await o.query("select convalidated from pg_constraint where conname = $1", [n])).rows[0].convalidated, `${n} tervalidasi pada seluruh data lama`).toBe(true);

      // tabel baru ada dan KOSONG (tidak ada data yang dibuat diam-diam); TIDAK ada flag yang menyala; kill switch lama utuh
      for (const t of FU_TABLES) expect((await o.query(`select count(*)::int n from ${t}`)).rows[0].n, `${t} mulai kosong`).toBe(0);
      expect((await o.query("select count(*)::int n from feature_flag_overrides where key in ('follow_up','template_whatsapp','ai_answers')")).rows[0].n, "migrasi tidak menyalakan flag apa pun").toBe(0);
      expect((await o.query("select key, enabled from feature_flag_overrides")).rows).toEqual([{ key: "inbox", enabled: true }]);
      expect((await o.query("select scope_type, engaged from kill_switches")).rows).toEqual([{ scope_type: "global", engaged: false }]);

      // CHECK yang dilebarkan berlaku pada data hasil migrasi
      const [{ id: conv, channel_id: ch }] = (await o.query("select id, channel_id from conversations")).rows;
      const insMsg = (direction: string, source: string, history = false) => o.query(
        "insert into messages(conversation_id, channel_id, direction, source, type, body, is_history) values($1,$2,$3,$4,'text','isi sintetis',$5)", [conv, ch, direction, source, history]).then(() => null, (e: PgErr) => e.constraint ?? "error");
      expect(await insMsg("keluar", "follow_up")).toBeNull();
      expect(await insMsg("masuk", "follow_up")).toBe("messages_direction_source");
      for (const [d, s, h] of [["masuk", "pelanggan", false], ["masuk", "history", true], ["keluar", "te_one", false], ["keluar", "whatsapp_business_app", false], ["keluar", "ai", false], ["keluar", "history", true]] as const) expect(await insMsg(d, s, h), `${d}/${s}`).toBeNull();
      expect(await insMsg("masuk", "te_one")).toBe("messages_direction_source");

      // rantai follow-up yang merujuk BARIS LAMA hasil snapshot (percakapan, tim, pesan masuk lama) berfungsi
      const [{ id: trig }] = (await o.query("select id from messages where direction = 'masuk' and source = 'pelanggan' and type = 'text' limit 1")).rows;
      const [{ id: sched }] = (await o.query(
        "insert into follow_up_schedules(conversation_id, channel_id, team_id, trigger_message_id, trigger_at, ai_version) values($1,$2,$3,$4, now(), 3) returning id", [conv, ch, teamBefore, trig])).rows;
      await o.query("insert into follow_up_steps(schedule_id, conversation_id, step, due_at) values($1,$2,1, now() + interval '2 hours'), ($1,$2,2, now() + interval '23 hours')", [sched, conv]);
      expect(((await o.query("insert into follow_up_schedules(conversation_id, channel_id, team_id, trigger_message_id, trigger_at, ai_version) values($1,$2,$3,$4, now(), 3)", [conv, ch, teamBefore, (await o.query("select id from messages where type = 'image' limit 1")).rows[0].id]).catch((e) => e)) as PgErr).constraint, "satu aktif per percakapan pada data hasil snapshot").toBe("follow_up_schedules_one_active");
      expect((await o.query("select count(*)::int n from follow_up_steps")).rows[0].n).toBe(2);

      // pengaman tahap sebelumnya tetap berlaku
      expect((await o.query("update audit_log set action = 'x'").catch((e) => e)).code).toBe("42501");
      expect((await o.query("update conversation_notes set body = 'x'").catch((e) => e)).code).toBe("42501");
      expect((await o.query("update conversation_ai_events set reason = 'x'").catch((e) => e)).code).toBe("42501");
      const tmpl = (await o.query("insert into messages(conversation_id, channel_id, direction, source, type, body, template_name, template_language) values($1,$2,'keluar','follow_up','text','x','contoh_salam','id')", [conv, ch]).catch((e) => e)) as PgErr;
      expect(tmpl.constraint, "penanda template PR A tetap hanya untuk te_one").toBe("messages_template_shape");
    } finally { await o.end(); }

    const app = new Client({ connectionString: url("teone_app", "app_test_pw") });
    await app.connect();
    try {
      await app.query("insert into follow_up_settings default values");
      await app.query("update follow_up_settings set fu1_offset_minutes = 90");
      expect((await app.query("select fu1_offset_minutes n from follow_up_settings")).rows[0].n).toBe(90);
      const team = teamBefore;
      await app.query("insert into follow_up_text_versions(team_id, step, version_no, body) values($1,1,1,'Teks CONTOH')", [team]);
      expect(((await app.query("update follow_up_text_versions set body = 'x'").catch((e) => e)) as PgErr).code, "UPDATE teks oleh aplikasi ditolak trigger").toBe("42501");
      expect((await app.query("select count(*)::int n from follow_up_schedules")).rows[0].n).toBe(1);
      await expect(app.query("delete from audit_log")).rejects.toMatchObject({ code: "42501" });
      expect(((await app.query("create table z(a int)").catch((e) => e)) as { code?: string }).code).toBe("42501");
    } finally { await app.end(); }
    const adm = new Client({ connectionString: TEST_ADMIN_URL });
    await adm.connect();
    await adm.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await adm.end();
  }, 180_000);
});

/* ═══════════════════════════ 4. Migrasi 0025 (P108-3): daftar frasa opt-out bawaan 3 → 11 pada data yang sudah ada ═══════════════════════════ */

describe("@tahap-6 migrasi 0025 (P108-3): baris tunggal `follow_up_settings` yang MASIH berisi tiga frasa lama naik ke 11 frasa bawaan; yang sudah diubah admin tidak disentuh; tanpa baris tetap tanpa baris", () => {
  const OLD_THREE = ["stop", "berhenti", "jangan kirim lagi"];

  /**
   * Database baru pada skema 0000–0024 (jurnal disaring `idx <= 24`), opsional ditanami SATU baris `follow_up_settings` berisi `seedPhrases` (data sintetis), lalu SELURUH jurnal diterapkan lewat jalur operasional
   * (`runMigrations`, yang juga menerapkan 0025). Mengembalikan daftar frasa tiap baris `follow_up_settings` sesudah migrasi. Memakai nama database `SNAP` yang sama dengan uji snapshot di atas (dibuang `afterAll`).
   */
  async function upgradedSettings(seedPhrases: string[] | null): Promise<string[][]> {
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SNAP} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${SNAP} OWNER teone_owner`);
    await admin.end();
    const sup = new Client({ connectionString: TEST_ADMIN_URL.replace(/\/[^/]*$/, `/${SNAP}`) });
    await sup.connect();
    await sup.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
    await sup.end();

    const tmp = mkdtempSync(path.join(os.tmpdir(), "teone-mig25-"));
    try {
      mkdirSync(path.join(tmp, "meta"), { recursive: true });
      const upTo24 = { ...JOURNAL, entries: JOURNAL.entries.filter((e) => e.idx <= 24) };
      expect(upTo24.entries).toHaveLength(25);
      expect(upTo24.entries[24]?.tag).toBe(TAG); // migrasi terakhir sebelum 0025 adalah 0024
      writeFileSync(path.join(tmp, "meta/_journal.json"), JSON.stringify(upTo24));
      for (const e of upTo24.entries) cpSync(path.join(root, `drizzle/${e.tag}.sql`), path.join(tmp, `${e.tag}.sql`));
      const pool = new Pool({ connectionString: url("teone_owner", "owner_test_pw"), max: 1 });
      await migrate(drizzle(pool), { migrationsFolder: tmp });
      await pool.query(read("db/grants.sql"));
      if (seedPhrases !== null) await pool.query("insert into follow_up_settings(id, optout_phrases) values (1, $1::text[])", [seedPhrases]);
      await pool.end();
    } finally { rmSync(tmp, { recursive: true, force: true }); }

    await runMigrations(url("teone_owner", "owner_test_pw"), { quiet: true }); // menerapkan 0025 (dan semua yang sesudahnya) pada data yang sudah ada
    const o = new Client({ connectionString: url("teone_owner", "owner_test_pw") });
    await o.connect();
    try {
      expect((await o.query("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n, "seluruh jurnal terterap").toBe(JOURNAL.entries.length);
      expect(JOURNAL.entries.length, "0025 harus sudah ada di jurnal").toBeGreaterThanOrEqual(26);
      return (await o.query("select optout_phrases from follow_up_settings order by id")).rows.map((r) => r.optout_phrases as string[]);
    } finally { await o.end(); }
  }

  it.each([
    ["baris berisi TEPAT tiga frasa lama ⇒ diperbarui menjadi 11 frasa bawaan (urutan = DEFAULT_SETTINGS)", OLD_THREE, [...DEFAULT_SETTINGS.optOutPhrases]],
    ["baris yang sudah diubah admin (daftar kustom) ⇒ tidak disentuh", ["selesai", "cukup ya"], ["selesai", "cukup ya"]],
    ["baris berisi tiga frasa lama ditambah satu frasa admin ⇒ tidak disentuh", [...OLD_THREE, "selesai"], [...OLD_THREE, "selesai"]],
  ] as [string, string[], string[]][])("%s", async (_label, seeded, expected) => {
    expect(await upgradedSettings(seeded)).toEqual([expected]);
  }, 180_000);

  it("tanpa baris pengaturan ⇒ tetap TANPA baris sesudah migrasi (migrasi tidak menyisipkan data; baris belum ada = nilai bawaan kode)", async () => {
    expect(await upgradedSettings(null)).toEqual([]);
  }, 180_000);
});
