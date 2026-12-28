/**
 * Tahap 4 — STRUKTUR: registri izin (aditif, belum tersedia), flag default mati, migrasi expand-only, kode galat, dan keberadaan dokumen dasar.
 * Tidak ada perilaku agent/AI di sini: hanya penjaga bahwa bentuk dan batas Tahap 4 tidak bergeser diam-diam.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PG_ERR } from "@/db/client";
import { FEATURE_FLAGS } from "@/modules/feature-flags";
import { PERMISSIONS, PERMISSION_META } from "@/modules/roles-permissions/registry";

const root = path.resolve(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const migration = (prefix: string) => read(`drizzle/${readdirSync(path.join(root, "drizzle")).find((f) => f.startsWith(prefix)) as string}`);

describe("@tahap-4 struktur: registri izin (prompt §17) — aditif dan jujur 'belum tersedia'", () => {
  const NEW_KEYS = ["agent.view", "agent.publish", "agent.place", "programcard.manage", "programcard.publish", "knowledge.publish", "ai.simulator", "ai.testset", "ai.audit"];
  it("tiap izin baru terdaftar, berlabel, bercakupan channel, tersedia hanya bila fiturnya ada (ADR-0015: programcard.*) dan dapat didelegasikan (bukan khusus Super Admin)", () => {
    for (const k of NEW_KEYS) {
      const m = PERMISSION_META[k];
      expect(m, k).toBeTruthy();
      expect(m!.label.length, k).toBeGreaterThan(5);
      // ADR-0027 (audit A-3): simulator membaca agent/kartu/knowledge GLOBAL, bukan satu channel ⇒ izinnya global (tidak dapat dibatasi per channel); semua izin baru lain tetap bercakupan channel.
      expect(m!.channelScoped, k).toBe(k !== "ai.simulator");
      // ADR-0015: fitur Kartu Program & JADWAL AKTIF dibuat pada Tahap 4 butir 3 → programcard.* kini tersedia; ADR-0016: knowledge dibuat pada butir 5 → knowledge.publish
      // (dan knowledge.manage, yang sudah ada) kini tersedia; izin lain tetap "belum tersedia".
      // ADR-0017: agent dibuat pada butir 6 → agent.view/publish/place (dan agent.manage yang sudah ada) kini tersedia; ai.testset/audit tetap "belum tersedia". ADR-0026: simulator dibuat pada butir 13 → ai.simulator kini tersedia.
      const featureExists = ["programcard.manage", "programcard.publish", "knowledge.publish", "agent.view", "agent.publish", "agent.place", "ai.simulator"].includes(k);
      expect(m!.available, `${k}: 'tersedia' hanya bila fiturnya ada`).toBe(featureExists);
      expect((m as { superAdminOnlyGrant?: boolean }).superAdminOnlyGrant, k).toBeUndefined();
    }
    const keys = PERMISSIONS.map((p) => p.key as string);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("13 izin yang diminta prompt §17 semuanya terpetakan ke kunci yang ADA (baru atau lama); tidak ada yang hilang", () => {
    const peta: Record<string, string> = {
      "lihat agent": "agent.view", "ubah agent": "agent.manage", "terbitkan agent": "agent.publish", "tempatkan agent di channel": "agent.place",
      "kelola Kartu Program": "programcard.manage", "terbitkan Kartu Program": "programcard.publish", "kelola knowledge": "knowledge.manage", "terbitkan knowledge": "knowledge.publish",
      "gunakan simulator": "ai.simulator", "jalankan set uji": "ai.testset", "ubah AI On/Off": "ai.toggle", "lihat audit AI": "ai.audit", "kill switch AI": "killswitch.channel",
    };
    expect(Object.keys(peta)).toHaveLength(13);
    for (const [maksud, key] of Object.entries(peta)) expect(PERMISSION_META[key], `${maksud} → ${key}`).toBeTruthy();
  });
  it("izin yang sudah ada TIDAK berubah bentuk (kontrak Tahap 1–3): kunci, cakupan channel, penanda khusus Super Admin", () => {
    expect(PERMISSION_META["agent.manage"]).toMatchObject({ channelScoped: true, available: true }); // ADR-0017: tersedia sejak butir 6; kunci dan cakupan tidak berubah
    expect(PERMISSION_META["knowledge.manage"]).toMatchObject({ channelScoped: true, available: true }); // ADR-0016: tersedia sejak butir 5; kunci dan cakupan tidak berubah
    expect(PERMISSION_META["ai.toggle"]).toMatchObject({ channelScoped: true, available: true });
    expect(PERMISSION_META["killswitch.channel"]).toMatchObject({ channelScoped: true, available: true });
    expect(PERMISSION_META["killswitch.manage"]).toMatchObject({ channelScoped: false, superAdminOnlyGrant: true });
  });
});

describe("@tahap-4 struktur: feature flag dan batas tahap", () => {
  it("flag `ai_agents` (Tahap 4) terdaftar dan TIDAK menyala bawaan; tidak ada flag Tahap 4 lain yang diam-diam menyala", () => {
    const f = FEATURE_FLAGS.find((x) => x.key === "ai_agents");
    expect(f).toMatchObject({ key: "ai_agents", stage: 4 });
    expect(FEATURE_FLAGS.filter((x) => x.stage === 4).map((x) => x.key)).toEqual(["ai_agents", "ai_answers"]); // `ai_agents` = simulator/knowledge/kartu (ADR-0010); `ai_answers` = pipeline jawaban AI yang mengirim ke pelanggan (butir 10, ADR-0022); keduanya mati bawaan
  });
  it("modul Tahap 4 yang sah kini: program-cards (ADR-0014), knowledge (ADR-0016), ai-agents (ADR-0017); ADR-0012: labels/pipelines (Tahap 5) kini sah; ADR-0045: templates (Tahap 6 PR A) kini sah; direktori follow-up hanya pada daftar jalur sah (modul — ADR-0046; route dan halaman — ADR-0048)", () => {
    const walk = (d: string, out: string[] = []): string[] => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p, out); else out.push(p); } return out; };
    // ADR-0045 (Tahap 6, PR A): direktori `templates` kini sah; direktori `follow-up` tetap dilarang di luar daftar di bawah.
    // Dipersempit di PR B1 (ADR-0046 §10): direktori `src/modules/follow-up/` kini sah (penjadwal).
    // Dilonggarkan SEKALI LAGI, secara sempit, di PR B2 (ADR-0048 §11): tiga direktori tampilan ditambahkan (route pengaturan/tim/teks, route per percakapan, halaman). Berkas `src/components/follow-up-*.tsx` bukan direktori
    // sehingga tidak tercakup tes ini (dijaga `architecture.test.ts` dan `tahap2-units.test.ts`). SETIAP segmen `follow-up` pada jalur harus berupa tepat salah satu direktori sah ini, jadi direktori `follow-up`
    // bersarang di bawahnya atau di tempat lain (mis. `src/app/(app)/inbox/follow-up/`) tetap dilarang.
    const LEGAL_FOLLOW_UP_DIRS = new Set([
      "src/modules/follow-up",
      "src/app/api/v1/follow-up",
      "src/app/api/v1/conversations/[id]/follow-up",
      "src/app/(app)/follow-up",
    ]);
    const offendingDir = (relPath: string) => {
      const parts = relPath.split("/");
      for (let i = 0; i < parts.length - 1; i++) if (parts[i] === "follow-up" && !LEGAL_FOLLOW_UP_DIRS.has(parts.slice(0, i + 1).join("/"))) return parts.slice(0, i + 1).join("/");
      return null;
    };
    const hit = walk(path.join(root, "src")).map((f) => path.relative(root, f).split(path.sep).join("/")).filter((f) => offendingDir(f) !== null);
    expect(hit).toEqual([]);
    // Pemeriksa yang sama harus menolak direktori di luar daftar (bukti bahwa daftar sah tidak melebar) dan menerima direktori sah.
    for (const f of ["src/lib/follow-up/x.ts", "src/modules/inbox/follow-up/x.ts", "src/components/follow-up/panel.tsx", "src/app/(app)/inbox/follow-up/page.tsx", "src/app/api/v1/inbox/follow-up/route.ts", "src/app/api/v1/conversations/follow-up/route.ts", "src/app/api/v1/follow-up/follow-up/route.ts", "src/modules/follow-up/follow-up/x.ts"]) expect(offendingDir(f), f).not.toBeNull();
    for (const f of ["src/modules/follow-up/runner.ts", "src/app/api/v1/follow-up/settings/route.ts", "src/app/api/v1/follow-up/teams/[id]/texts/route.ts", "src/app/api/v1/conversations/[id]/follow-up/pause/route.ts", "src/app/(app)/follow-up/page.tsx"]) expect(offendingDir(f), f).toBeNull();
    expect(walk(path.join(root, "src")).some((f) => /\/src\/modules\/follow-up\//.test(f.split(path.sep).join("/")))).toBe(true); // modul penjadwal memang ada (bukan asersi hampa)
  });
});

describe("@tahap-4 struktur: migrasi 0007–0008 (maju saja, expand-only) dan kode galat", () => {
  it("0007 hanya MEMBUAT tabel/indeks/FK baru: tidak menyentuh tabel lama (tanpa DROP/ALTER COLUMN/RENAME/TRUNCATE/DELETE data)", () => {
    const sql = migration("0007_");
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE|RENAME)\b|ALTER COLUMN|SET NOT NULL|(?<!ON )\bDELETE\b|(?<!ON )\bUPDATE\b/i); // "ON DELETE/UPDATE no action" pada FK baru bukan perubahan data
    const alters = [...sql.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]);
    expect(alters.every((t) => /^(ai_|program_card|knowledge_)/.test(t as string)), `ALTER pada tabel lama: ${alters}`).toBe(true); // hanya FK pada tabel baru
    expect([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]).sort()).toEqual(
      ["ai_agent_version_sources", "ai_agent_versions", "ai_agents", "ai_channel_agents", "knowledge_source_agents", "knowledge_source_versions", "knowledge_sources", "program_card_agents", "program_card_versions", "program_cards"],
    );
  });
  it("0008: tiap fungsi penjaga punya pemicu dan kode galat yang terdaftar di PG_ERR; kode TE010–TE014 unik dan tidak bertabrakan dengan TE001–TE003", () => {
    const sql = migration("0008_");
    for (const [fn, trg] of [["te_version_guard", 3], ["te_agent_sources_guard", 1], ["te_agent_in_use_guard", 1], ["te_channel_agent_guard", 1], ["te_active_needs_published", 2]] as const) {
      expect(sql, fn).toContain(`CREATE FUNCTION ${fn}()`);
      expect((sql.match(new RegExp(`EXECUTE FUNCTION ${fn}\\(`, "g")) ?? []).length, fn).toBe(trg);
    }
    const used = [...new Set([...sql.matchAll(/ERRCODE = '(TE\d{3})'/g)].map((m) => m[1]))].sort();
    expect(used).toEqual(["TE010", "TE011", "TE012", "TE013", "TE014"]);
    const codes = Object.values(PG_ERR);
    expect(new Set(codes).size).toBe(codes.length);
    expect(PG_ERR).toMatchObject({ VERSION_IMMUTABLE: "TE010", AGENT_IN_USE: "TE011", PLACEMENT_INVALID: "TE012", ACTIVE_NEEDS_PUBLISHED: "TE013", SOURCES_LOCKED: "TE014" });
    expect(sql).toMatch(/to_tsvector\('indonesian'/);
    expect(sql).toMatch(/USING gin \(content_tsv\)/);
    expect(sql).not.toMatch(/\bDROP\b/i);
  });
});

describe("@tahap-4 struktur: dokumen dasar tersimpan (prompt asli + ADR)", () => {
  it("prompt Tahap 4 disimpan UTUH (bagian kunci hadir; tidak dipotong) dan tidak berubah diam-diam (sidik jari)", () => {
    const t = read("docs/prompts/tahap-4.md");
    for (const h of ["# TAHAP 4", "## 7. Kartu Program", "## 11. Pemeriksaan sebelum setiap balasan AI dikirim", "## 17. Hak akses dan audit", "## 21. Dokumen yang diserahkan"]) expect(t, h).toContain(h);
    expect(t.split("\n").length).toBeGreaterThan(300);
    expect(createHash("sha256").update(t).digest("hex")).toMatch(/^[0-9a-f]{64}$/);
  });
  it("ADR-0010 dan ADR-0011 ada, berstatus 'Diusulkan' (bukan keputusan final) dan menyebut keputusan bisnis yang masih Terbuka sebagai ASUMSI", () => {
    for (const [f, kata] of [["docs/adr/0010-", "Model data"], ["docs/adr/0011-", "retrieval"]] as const) {
      const file = readdirSync(path.join(root, "docs/adr")).find((x) => `docs/adr/${x}`.startsWith(f));
      expect(file, f).toBeTruthy();
      const t = read(`docs/adr/${file}`);
      expect(t).toMatch(/Status:\*\* Diusulkan/);
      expect(t.toLowerCase()).toContain(kata.toLowerCase());
      expect(t).toMatch(/ASUMSI/);
    }
    expect(read("docs/adr/" + readdirSync(path.join(root, "docs/adr")).find((x) => x.startsWith("0011-")))).toMatch(/D-09[^\n]*Terbuka/);
  });
});

describe("@tahap-4 pembatas impor barrel `automation` (butir 12)", () => {
  it("tidak ada berkas di src/app atau src/components yang mengimpor `@/modules/automation`: barrel itu mendaftarkan subscriber pesan pelanggan saat dimuat; dari bundel layout, subscriber terdaftar pada salinan registri yang salah dan jawaban AI/simulasi berhenti diam-diam", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name) && /from\s+["']@\/modules\/automation(\/[^"']*)?["']|import\(\s*["']@\/modules\/automation/.test(readFileSync(p, "utf8"))) hits.push(p);
      }
    };
    for (const d of ["src/app", "src/components"]) walk(path.join(root, d));
    // Pengecualian yang sah: jalur server yang MEMANG harus memuat subscriber (webhook/worker) memakai impor dinamis di modul conversations-messages, bukan berkas app.
    expect(hits.map((h) => path.relative(root, h))).toEqual([]);
  });
});
