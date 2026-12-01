/**
 * @tahap-4 alat operator impor J0-08 (kartu, Agent Spec, Informasi Bisnis, jadwal-aktif.csv). Folder fixture SINTETIS dibuat saat uji (bukan data pemilik).
 * Semua hasil berstatus DRAFT; tidak ada penerbitan, penempatan di channel, atau pemakaian AI.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { JADWAL_HEADER } from "@/modules/program-cards";
import { importJ008 } from "../../scripts/lib/j0-08";
import { ownerQuery, resetDb } from "../helpers/db";

afterAll(closeDb);
beforeEach(resetDb);
const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true }); });

const card = (code: string, codes = code, extra = "") =>
  `# [KARTU PROGRAM] ${code} — Program Fiktif ${code}\n\nKode program: ${codes} | Tipe: TERJADWAL | Aturan harga: LANGSUNG\nVersi 1.0 | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2099 | Pemilik: Tim Uji\n\nKartu fiktif.\n${extra}`;
const SPEC = `# Agent Spec — Fiktif\n\n\`\`\`xml\n<agent_behavior_spec>\n<identity_and_style>\n<agent_name>Chelsea</agent_name>\n<additional_instruction>Bantuan lanjutan lewat /escalate. SLA: maksimal 2 jam kerja.</additional_instruction>\n</identity_and_style>\n</agent_behavior_spec>\n\`\`\`\n`;
const INFO = "# Informasi Bisnis\n\nNama Bisnis: Bisnis Fiktif\nAlamat: Jalan Fiktif 1\n";
const csvRow = (o: Record<string, string>) => JADWAL_HEADER.split(",").map((c) => o[c] ?? "").join(",");
const CSV = `${JADWAL_HEADER}\n${csvRow({ KODE: "CONTOH-A", "Kode batch": "B-1", Status: "Buka", "Cut-off": "2099-01-15 23:59 WIB", Investasi: "Rp1.000.000", DP: "Rp500.000", "Link pendaftaran": "https://contoh.invalid/daftar", "Tanggal diklat": "20 Jan 2099" })}\n`;

function mkdir(files: Record<string, string>) {
  const d = mkdtempSync(path.join(os.tmpdir(), "teone-j008-"));
  dirs.push(d);
  for (const [n, t] of Object.entries(files)) writeFileSync(path.join(d, n), t, "utf8");
  return d;
}
const full = () => ({ "kartu-a.md": card("CONTOH-A"), "kartu-tot.md": card("CONTOH-TOT", "CONTOHL3 (Level 3, Junior), CONTOHL4 (Level 4)"), "agent-spec.md": SPEC, "informasi-bisnis.md": INFO, "jadwal-aktif.csv": CSV });
const counts = async () => (await q(`select (select count(*)::int from program_cards) c, (select count(*)::int from program_batches) b, (select count(*)::int from ai_agents) a, (select count(*)::int from knowledge_sources) k`))[0];

describe("@tahap-4 alat impor J0-08", () => {
  it("DRY-RUN (bawaan) melaporkan rencana dan peringatan tanpa menulis apa pun", async () => {
    const r = await importJ008({ dir: mkdir(full()), apply: false });
    expect(r).toMatchObject({ ok: true, apply: false, applied: false, agent: { status: "akan_diproses", name: "Chelsea" }, knowledge: { status: "akan_diproses", title: "Informasi Bisnis" } }); // berkas ADA → bukan "tidak ada berkas"
    expect((await importJ008({ dir: mkdir({ "kartu-a.md": card("CONTOH-A") }), apply: false })).agent).toEqual({ status: "tidak_ada_berkas" });
    expect(r.cards.map((c) => [c.file, c.ok, c.action])).toEqual([["kartu-a.md", true, "kartu_baru"], ["kartu-tot.md", true, "kartu_baru"]]);
    expect(await counts()).toEqual({ c: 0, b: 0, a: 0, k: 0 });
  });

  it("terapkan: kartu + KODE + jadwal + agent 'Chelsea' (CONTOH) + knowledge shared — SEMUA draft, saling terhubung dua arah, teraudit dengan label operator", async () => {
    const r = await importJ008({ dir: mkdir(full()), apply: true, actorLabel: "cli:uji" });
    expect(r).toMatchObject({ ok: true, applied: true, agent: { status: "baru", name: "Chelsea" }, knowledge: { status: "baru", title: "Informasi Bisnis" }, jadwal: { ok: true, counts: { baru: 1 } } });
    expect(await counts()).toEqual({ c: 2, b: 1, a: 1, k: 1 });
    expect((await q("select code, status from program_cards order by code"))).toEqual([{ code: "CONTOH-A", status: "draft" }, { code: "CONTOH-TOT", status: "draft" }]);
    expect((await q("select kode from program_card_codes order by kode")).map((x) => x.kode)).toEqual(["CONTOH-A", "CONTOHL3", "CONTOHL4"]);
    expect((await q("select publish_status, is_sample from program_batches"))).toEqual([{ publish_status: "draft", is_sample: true }]);
    const ag = (await q("select a.name, a.is_sample, v.status, v.version_no, v.config from ai_agents a join ai_agent_versions v on v.agent_id = a.id"))[0];
    expect(ag).toMatchObject({ name: "Chelsea", is_sample: true, status: "draft", version_no: 1 });
    expect(ag.config).toMatchObject({ skema: "agent-spec-teks-v0" });
    expect(ag.config.catatan).toContain("BELUM boleh dikirim ke model"); // eskalasi/SLA mentah dari spec tidak dibawa sebagai konfigurasi siap pakai
    expect(ag.config.agentSpecMd).toContain("/escalate");
    expect((await q("select s.title, s.scope, s.status, s.is_sample, v.status vs, v.content_sha256 is not null as hashed from knowledge_sources s join knowledge_source_versions v on v.source_id = s.id"))[0]).toEqual({ title: "Informasi Bisnis", scope: "shared", status: "draft", is_sample: false, vs: "draft", hashed: true });
    // akses dua arah: kartu mengizinkan agent, knowledge mengizinkan agent, draft versi agent memilih sumbernya
    expect((await q("select count(*)::int n from program_card_agents"))[0].n).toBe(2);
    expect((await q("select count(*)::int n from knowledge_source_agents"))[0].n).toBe(1);
    expect((await q("select count(*) filter (where program_card_id is not null)::int c, count(*) filter (where knowledge_source_id is not null)::int k from ai_agent_version_sources"))[0]).toEqual({ c: 2, k: 1 });
    // tidak ada penerbitan atau penempatan
    expect((await q("select count(*)::int n from ai_channel_agents"))[0].n).toBe(0);
    expect((await q("select count(*)::int n from program_card_versions where status <> 'draft'"))[0].n).toBe(0);
    const audit = await q("select action, actor_label from audit_log where actor_label = 'cli:uji' order by id");
    expect(audit.map((x) => x.action)).toEqual(expect.arrayContaining(["programcard.imported", "programbatch.imported", "knowledge.imported", "aiagent.imported"]));
  });

  it("idempoten: menjalankan ulang tidak membuat versi/baris baru", async () => {
    const dir = mkdir(full());
    await importJ008({ dir, apply: true });
    const before = await q("select (select count(*)::int from program_card_versions) cv, (select count(*)::int from ai_agent_versions) av, (select count(*)::int from knowledge_source_versions) kv, (select count(*)::int from ai_agent_version_sources) s, (select count(*)::int from program_batches) b");
    const r = await importJ008({ dir, apply: true });
    expect(r.cards.map((c) => c.action)).toEqual(["draft_diperbarui", "draft_diperbarui"]); // draft yang sama ditimpa dengan isi yang sama
    expect(r).toMatchObject({ agent: { status: "tidak_berubah" }, knowledge: { status: "tidak_berubah" }, jadwal: { counts: { tidak_berubah: 1, baru: 0 } } });
    expect(await q("select (select count(*)::int from program_card_versions) cv, (select count(*)::int from ai_agent_versions) av, (select count(*)::int from knowledge_source_versions) kv, (select count(*)::int from ai_agent_version_sources) s, (select count(*)::int from program_batches) b")).toEqual(before);
  });

  it("satu galat di berkas mana pun → TIDAK ada yang diterapkan (kartu rusak, KODE bentrok, jadwal ditolak, <agent_name> hilang)", async () => {
    const bad: [string, Record<string, string>][] = [
      ["kartu rusak", { ...full(), "kartu-rusak.md": "bukan kartu" }],
      ["KODE bentrok antar kartu", { ...full(), "kartu-x.md": card("CONTOH-X", "CONTOHL3") }],
      ["jadwal ditolak", { ...full(), "jadwal-aktif.csv": CSV.replace("Buka", "Dibuka") }],
      ["tanpa agent_name", { ...full(), "agent-spec.md": "# Agent Spec tanpa tag nama" }],
    ];
    for (const [name, files] of bad) {
      const r = await importJ008({ dir: mkdir(files), apply: true });
      expect(r, name).toMatchObject({ ok: false, applied: false });
      expect(await counts(), name).toEqual({ c: 0, b: 0, a: 0, k: 0 });
    }
  });

  it("template CONTOH tidak diimpor sebagai jadwal; hanya berkas bernama jadwal-aktif.csv; folder salah → galat jelas", async () => {
    const r = await importJ008({ dir: mkdir({ "template-jadwal-aktif.csv": CSV, "kartu-a.md": card("CONTOH-A") }), apply: true });
    expect(r.jadwal).toBeNull();
    expect((await counts()).b).toBe(0);
    await expect(importJ008({ dir: "/tidak/ada/folder", apply: false })).rejects.toThrow(/Folder tidak ditemukan/);
  });

  it("DATA NYATA J0-08 di repository: dry-run lalu terapkan → 11 kartu draft, 13 KODE, agent Chelsea (CONTOH), knowledge shared, 13 baris Jadwal Aktif dari pemilik (30 Nov), semua draft", async () => {
    const dir = path.resolve(__dirname, "../../docs/tahap-4/data-j0-08");
    const dry = await importJ008({ dir, apply: false });
    expect(dry).toMatchObject({ ok: true, applied: false, agent: { status: "akan_diproses", name: "Chelsea" }, knowledge: { status: "akan_diproses" }, jadwal: { file: "jadwal-aktif.csv", ok: true, diterima: 13, ditolak: 0 } }); // kartu jadwal dari pemilik 30 Nov kini ada di repository (sebelumnya hanya template CONTOH → jadwal: null)
    expect(dry.cards.filter((c) => c.ok)).toHaveLength(dry.cards.length);
    expect(await counts()).toEqual({ c: 0, b: 0, a: 0, k: 0 });
    const r = await importJ008({ dir, apply: true, actorLabel: "cli:uji-nyata" });
    expect(r).toMatchObject({ ok: true, applied: true, agent: { status: "baru", name: "Chelsea" }, knowledge: { status: "baru" }, jadwal: { ok: true, diterima: 13, ditolak: 0, counts: { baru: 13, diperbarui: 0, kembali_ke_draft: 0, tidak_berubah: 0 } } });
    expect(await counts()).toEqual({ c: 11, b: 13, a: 1, k: 1 }); // 13 baris Jadwal Aktif masuk sebagai DRAFT; tidak ada yang terbit otomatis
    expect((await q("select count(*)::int n from program_card_codes"))[0].n).toBe(13);
    expect((await q("select count(*)::int n from program_card_versions where status = 'draft'"))[0].n).toBe(11);
    expect((await q("select count(*)::int n from program_card_versions where status <> 'draft'"))[0].n).toBe(0);
    expect((await q("select publish_status, count(*)::int n from program_batches group by 1"))).toEqual([{ publish_status: "draft", n: 13 }]); // tidak ada baris jadwal yang terbit otomatis
    expect((await q("select count(*)::int n from program_batches where kode ilike 'CONTOH%' or batch_code ilike 'CONTOH%'"))[0].n).toBe(0); // baris/ template CONTOH tidak ikut diimpor (audit PR #23)
    expect((await q("select a.is_sample, v.status from ai_agents a join ai_agent_versions v on v.agent_id = a.id"))[0]).toEqual({ is_sample: true, status: "draft" });
    expect((await q("select count(*)::int n from ai_agent_version_sources"))[0].n).toBe(12); // 11 kartu + 1 knowledge
    expect((await q("select count(*)::int n from ai_channel_agents"))[0].n).toBe(0); // tidak ditempatkan di channel mana pun
    const again = await importJ008({ dir, apply: true });
    expect(again).toMatchObject({ ok: true, agent: { status: "tidak_berubah" }, knowledge: { status: "tidak_berubah" }, jadwal: { counts: { baru: 0, tidak_berubah: 13 } } });
    expect((await q("select count(*)::int n from program_batches"))[0].n).toBe(13); // idempoten: tidak ada baris jadwal baru
    expect((await q("select count(*)::int n from program_card_versions"))[0].n).toBe(11); // idempoten: tidak ada versi baru
  });

  describe("production", () => {
    const prev = process.env.APP_ENV;
    afterEach(() => { process.env.APP_ENV = prev; resetEnvCacheForTests(); });
    it("DITOLAK di production (di sana pemilik memakai layar Kartu Program dan Jadwal Aktif)", async () => {
      process.env.APP_ENV = "production";
      resetEnvCacheForTests();
      await expect(importJ008({ dir: mkdir(full()), apply: true })).rejects.toThrow(/DITOLAK di production/);
      process.env.APP_ENV = prev;
      resetEnvCacheForTests();
      expect(await counts()).toEqual({ c: 0, b: 0, a: 0, k: 0 });
    });
  });
});
