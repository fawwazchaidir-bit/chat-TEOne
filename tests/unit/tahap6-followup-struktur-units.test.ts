/**
 * @tahap-6 STRUKTUR modul follow-up (PR B1; ADR-0046, ADR-0047) — pemeriksaan STATIS (membaca berkas sumber; tanpa database, tanpa menjalankan kode penjadwal/runner):
 *  • berkas daun murni (`constants`, `optout`, `timing`, `text-rules`) tidak mencapai DB/modul lain; `cancel.ts` hanya memakai tipe `Executor`;
 *  • sisi-hook (`cancel`, `hooks`, `controls`, `settings`, `texts`) tidak mencapai `schedule`/`runner`/barrel dan tidak membuat siklus muat dengan conversations-messages/automation/inbox
 *    (dihitung dari jangkauan impor transitif statis, bukan dari pengakuan di komentar);
 *  • modul lain hanya mengimpor `@/modules/follow-up/hooks` atau `/cancel`; impor dinamis hanya worker → runner dan ai-reply → schedule (dibungkus `.catch`);
 *  • logika Meta tetap di whatsapp-adapter (satu-satunya jalur kirim `executeSend`), kill switch hanya DIBACA, `timing.ts` murni (tanpa jam/zona proses), tanpa `automation_jobs`;
 *  • kosakata alasan batal/lewati, label, dan PETA titik pembatalan; label sumber/tanda tinjau di UI; izin follow-up dengan penanda `feature: follow_up` (PR B2; izin template belum, PR C); tanpa nomor telepon berbentuk Indonesia.
 * Pemeriksa impor/panggilan ditulis lokal (bukan parser TypeScript penuh): tes pertama memastikan ia bekerja pada pohon sumber nyata (tanpa rujukan tak ditemukan, bukan asersi hampa).
 * Tes ini TIDAK membuktikan perilaku runtime (itu dikerjakan tes integrasi lain) dan TIDAK membuktikan apa pun tentang Meta nyata. Status = DIRANCANG sebagai bukti simulasi/statis; hasil
 * eksekusi dicatat di PR/laporan Tahap 6 oleh pembangun, BUKAN di berkas ini. Migrasi 0024 diuji di tests/integration/tahap6-followup-migrasi.test.ts.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REVIEW_REASON } from "@/modules/conversations-messages/review-reasons";
import { CANCEL_REASONS, REASON_LABEL, SKIP_REASONS, reasonBase } from "@/modules/follow-up/constants";
import { PERMISSIONS, PERMISSION_META } from "@/modules/roles-permissions/registry";

/* ═══════════════════════════ Pembantu analisis statis (tanpa DB, tanpa menjalankan kode produksi) ═══════════════════════════ */

const root = path.resolve(import.meta.dirname, "../..");
const FU_DIR = "src/modules/follow-up";
const exists = (rel: string) => existsSync(path.join(root, rel)) && statSync(path.join(root, rel)).isFile();
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

/**
 * Kode tanpa komentar: baris komentar penuh, baris JSDoc (berawalan `*`), komentar blok sebaris, dan komentar `//` di ujung baris. Hanya mengurangi positif palsu; tidak pernah
 * menyembunyikan blok kode berikutnya (cara yang sama dipakai tes flag-terpisah PR A).
 */
const stripLine = (l: string) => {
  const t = l.trim();
  if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return "";
  return l.replace(/\/\*.*?\*\//g, "").replace(/\s\/\/ .*$/, "");
};
const codeCache = new Map<string, string>();
const code = (rel: string): string => {
  let c = codeCache.get(rel);
  if (c === undefined) { c = read(rel).split("\n").map(stripLine).join("\n"); codeCache.set(rel, c); }
  return c;
};

const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(rel, out);
    else if (/\.tsx?$/.test(e.name)) out.push(rel);
  }
  return out;
};
const SRC = walk("src").sort();
const FU_FILES = SRC.filter((f) => f.startsWith(`${FU_DIR}/`));
const fuFile = (n: string) => `${FU_DIR}/${n}.ts`;

type Imp = { spec: string; kind: "static" | "reexport" | "dynamic"; typeOnly: boolean; names: string[] };
/** Impor/re-ekspor/impor dinamis sebuah berkas (dari kode tanpa komentar). `names` = nama yang diimpor (tanpa `type`, tanpa alias). */
function importsOf(rel: string): Imp[] {
  const c = code(rel);
  const out: Imp[] = [];
  const namesOf = (clause: string) => [...clause.replace(/[{}]/g, " ").split(",")].map((x) => x.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!.trim()).filter(Boolean);
  const stmt = /(?:^|\n)\s*(import|export)\s+(type\s+)?((?:(?!\bimport\b|\bexport\b)[^;"'])*?)\s*\bfrom\s+["']([^"']+)["']/g;
  for (const m of c.matchAll(stmt)) out.push({ spec: m[4]!, kind: m[1] === "import" ? "static" : "reexport", typeOnly: m[2] !== undefined, names: namesOf(m[3]!) });
  for (const m of c.matchAll(/(?:^|\n)\s*import\s+["']([^"']+)["']/g)) out.push({ spec: m[1]!, kind: "static", typeOnly: false, names: [] });
  for (const m of c.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) out.push({ spec: m[1]!, kind: "dynamic", typeOnly: false, names: [] });
  return out;
}

/** Berkas sumber yang dirujuk `spec` dari `fromRel`; `null` = paket luar; `undefined` = rujukan internal yang tidak ditemukan (pemeriksa resolver di bawah). */
function resolveSpec(fromRel: string, spec: string): string | null | undefined {
  let base: string;
  if (spec.startsWith("@/")) base = path.posix.join("src", spec.slice(2));
  else if (spec.startsWith(".")) base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  else return null;
  return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(exists);
}

const reachMemo = new Map<string, Set<string>>();
/** Himpunan berkas yang dapat dicapai lewat impor STATIS saat runtime (impor bertipe dan impor dinamis tidak dihitung: keduanya tidak membuat siklus muat). Termasuk berkas awal. */
function reach(start: string): Set<string> {
  const hit = reachMemo.get(start);
  if (hit) return hit;
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const i of importsOf(f)) {
      if (i.typeOnly || i.kind === "dynamic") continue;
      const r = resolveSpec(f, i.spec);
      if (r) stack.push(r);
    }
  }
  reachMemo.set(start, seen);
  return seen;
}
/** Tetangga langsung (runtime, statis) di dalam repo. */
const directDeps = (rel: string) => importsOf(rel).filter((i) => !i.typeOnly && i.kind !== "dynamic").map((i) => resolveSpec(rel, i.spec)).filter((r): r is string => typeof r === "string");

/** Argumen tingkat-atas panggilan fungsi; `open` = indeks karakter SESUDAH tanda kurung buka. Penanganan string/templat dan kurung bersarang secukupnya (bukan parser TypeScript penuh). */
function callArgs(src: string, open: number): string[] {
  const args: string[] = [];
  let depth = 0, cur = "", quote: string | null = null;
  for (let i = open; i < src.length; i++) {
    const ch = src[i]!;
    if (quote) { cur += ch; if (ch === "\\") cur += src[++i] ?? ""; else if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; cur += ch; continue; }
    if ("([{".includes(ch)) { depth++; cur += ch; continue; }
    if (")]}".includes(ch)) { if (depth === 0) { args.push(cur.trim()); return args; } depth--; cur += ch; continue; }
    if (ch === "," && depth === 0) { args.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  throw new Error("kurung tidak seimbang pada panggilan");
}
/** Dasar alasan (sebelum `:`) dari literal string yang menjadi NILAI ekspresi (awal, sesudah `?` atau `:`); perbandingan (`=== "x"`) diabaikan. */
function reasonBasesIn(expr: string): string[] {
  const noCompare = expr.replace(/[!=]==?\s*(["'`])[^"'`]*\1/g, "");
  return [...noCompare.matchAll(/(?:^|\?|:)\s*(["'`])([a-z_]+)(?=[:"'`$])/g)].map((m) => m[2]!);
}
/** Semua pemanggilan `fn(...)` pada kode tanpa komentar (definisi `function fn(` dilewati) → daftar argumen. */
function callsOf(rel: string, fn: string): string[][] {
  const c = code(rel);
  const out: string[][] = [];
  for (const m of c.matchAll(new RegExp(`(?<!function\\s)\\b${fn}\\(`, "g"))) out.push(callArgs(c, m.index! + m[0].length));
  return out;
}

/* ═══════════════════════════ 0. Pemeriksa statis itu sendiri tidak hampa ═══════════════════════════ */

describe("@tahap-6 struktur follow-up (statis): pemeriksa impor/panggilan bekerja pada pohon sumber nyata", () => {
  it("resolver impor menemukan SEMUA rujukan internal (satu-satunya yang tidak berupa berkas .ts/.tsx adalah aset CSS); modul follow-up berisi berkas yang diharapkan; titik panggilan pembatalan terbaca", () => {
    expect(SRC.length).toBeGreaterThan(300);
    const unresolved: string[] = [];
    for (const f of SRC) for (const i of importsOf(f)) if (resolveSpec(f, i.spec) === undefined && !/\.css$/.test(i.spec)) unresolved.push(`${f} → ${i.spec}`);
    expect(unresolved, "rujukan internal yang tidak ditemukan resolver (resolver salah atau berkas hilang)").toEqual([]);
    const names = FU_FILES.map((f) => f.slice(FU_DIR.length + 1)).sort();
    expect(names).toEqual(expect.arrayContaining(["cancel.ts", "constants.ts", "controls.ts", "hooks.ts", "index.ts", "optout.ts", "runner.ts", "schedule.ts", "settings.ts", "text-rules.ts", "texts.ts", "timing.ts"]));
    expect(importsOf(fuFile("hooks")).map((i) => i.spec)).toEqual(expect.arrayContaining(["./cancel", "./controls", "./settings", "./optout"]));
    expect(importsOf(fuFile("cancel")).find((i) => i.spec === "@/db/client")).toMatchObject({ typeOnly: true, names: ["Executor"] });
    expect(callsOf("src/modules/inbox/actions.ts", "cancelFollowUps").length).toBeGreaterThanOrEqual(4);
    expect(reach(fuFile("hooks")).has(fuFile("controls"))).toBe(true);
    expect(reach(fuFile("runner")).has("src/modules/conversations-messages/index.ts")).toBe(true); // runner memang berat (mengimpor barrel): pemeriksa jangkauan melihat impor bertingkat
  });
});

/* ═══════════════════════════ 1. Berkas daun murni, batas impor, tanpa siklus ═══════════════════════════ */

describe("@tahap-6 struktur follow-up (statis): berkas daun murni dan batas impor antarmodul", () => {
  it("`constants`, `optout`, `timing`, `text-rules` adalah DAUN MURNI: tanpa paket luar, tanpa DB, tanpa conversations-messages/automation/inbox/whatsapp-adapter — jangkauan impor statisnya tepat sebesar yang diharapkan", () => {
    const EXPECT_REACH: Record<string, string[]> = {
      constants: [fuFile("constants")],
      optout: [fuFile("optout")],
      timing: [fuFile("constants"), fuFile("timing")],
      "text-rules": [fuFile("text-rules"), "src/modules/shared/fact-text.ts"],
    };
    for (const [n, expected] of Object.entries(EXPECT_REACH)) {
      expect(importsOf(fuFile(n)).filter((i) => resolveSpec(fuFile(n), i.spec) === null), `${n}: paket luar`).toEqual([]);
      expect([...reach(fuFile(n))].sort(), `${n}: jangkauan impor statis`).toEqual([...expected].sort());
      expect(importsOf(fuFile(n)).filter((i) => /^@\/(db|modules\/(conversations-messages|automation|inbox|whatsapp-adapter|kill-switch|templates|audit))\b/.test(i.spec)), `${n}: impor terlarang`).toEqual([]);
    }
  });

  it("`cancel.ts` hanya mengimpor drizzle, skema, tipe `Executor` (impor BERTIPE dari @/db/client), audit, dan ./constants; tidak mencapai conversations-messages/automation/inbox/whatsapp-adapter/kill-switch/templates", () => {
    const specs = importsOf(fuFile("cancel")).map((i) => i.spec).sort();
    expect(specs).toEqual(["./constants", "@/db/client", "@/db/schema", "@/modules/audit", "drizzle-orm"]);
    expect(importsOf(fuFile("cancel")).find((i) => i.spec === "@/db/client")!.typeOnly, "@/db/client hanya untuk tipe Executor").toBe(true);
    const r = [...reach(fuFile("cancel"))];
    expect(r.filter((f) => /^src\/modules\/(conversations-messages|automation|inbox|whatsapp-adapter|kill-switch|templates)\//.test(f))).toEqual([]);
  });

  it("sisi-hook (`cancel`, `hooks`, `controls`, `settings`, `texts`) TIDAK mencapai `schedule`, `runner`, barrel `index`, maupun automation/inbox/whatsapp-adapter/templates/kill-switch; dari conversations-messages hanya `access.ts` (daun) yang terjangkau — dan hanya oleh `hooks`/`controls`", () => {
    const FORBIDDEN = /^src\/modules\/(automation|inbox|whatsapp-adapter|templates|kill-switch)\//;
    const CM_ACCESS = ["src/modules/conversations-messages/access.ts"];
    const CM_EXPECT: Record<string, string[]> = { cancel: [], hooks: CM_ACCESS, controls: CM_ACCESS, settings: [], texts: [] };
    for (const [n, cm] of Object.entries(CM_EXPECT)) {
      const r = [...reach(fuFile(n))];
      expect(r.filter((f) => [fuFile("schedule"), fuFile("runner"), fuFile("index")].includes(f)), `${n}: mencapai schedule/runner/barrel`).toEqual([]);
      expect(r.filter((f) => FORBIDDEN.test(f)), `${n}: mencapai modul terlarang`).toEqual([]);
      expect(r.filter((f) => f.startsWith("src/modules/conversations-messages/")), `${n}: conversations-messages`).toEqual(cm);
    }
    // arah sebaliknya: hooks.ts hanya mengimpor sesama berkas ringan modul ini
    expect([...new Set(importsOf(fuFile("hooks")).filter((i) => i.spec.startsWith(".")).map((i) => i.spec))].sort()).toEqual(["./cancel", "./constants", "./controls", "./optout", "./settings"]);
  });

  it("titik masuk di modul LAIN (conversations-messages, automation, inbox) tidak mencapai `schedule`/`runner`/`texts`/`timing`/`index` follow-up lewat impor statis — hanya enam berkas ringan (cancel, constants, controls, hooks, optout, settings)", () => {
    const ENTRIES = [
      "src/modules/conversations-messages/index.ts", "src/modules/conversations-messages/ingest.ts", "src/modules/conversations-messages/ai-state.ts", "src/modules/conversations-messages/review.ts",
      "src/modules/inbox/actions.ts", "src/modules/automation/escalation.ts", "src/modules/automation/ai-reply.ts",
    ];
    const LIGHT = ["cancel", "constants", "controls", "hooks", "optout", "settings"].map(fuFile);
    for (const e of ENTRIES) {
      const inFu = [...reach(e)].filter((f) => f.startsWith(`${FU_DIR}/`));
      expect(inFu.filter((f) => !LIGHT.includes(f)), `${e} mencapai berkas follow-up berat`).toEqual([]);
      expect(inFu.length, `${e} memang memakai hook follow-up (bukan asersi hampa)`).toBeGreaterThan(0);
    }
  });

  it("TANPA siklus impor statis yang melewati modul follow-up: untuk setiap berkas modul dan setiap tetangga langsungnya, tetangga itu tidak dapat kembali mencapai berkas tersebut", () => {
    let pairs = 0;
    for (const f of FU_FILES) for (const d of directDeps(f)) {
      pairs++;
      expect(reach(d).has(f), `siklus muat: ${f} → ${d} → … → ${f}`).toBe(false);
    }
    expect(pairs).toBeGreaterThan(40); // 12 berkas dengan puluhan impor internal: bukan asersi hampa
  });

  it("modul LAIN di src/modules hanya mengimpor `@/modules/follow-up/hooks` atau `/cancel` secara statis (bukan barrel); impor dinamis hanya `worker.ts` → runner dan `ai-reply.ts` → schedule, dan keduanya dibungkus `.catch(` (galat penjadwal tidak mengubah hasil job/pemeliharaan lain)", () => {
    const others = SRC.filter((f) => f.startsWith("src/modules/") && !f.startsWith(`${FU_DIR}/`));
    const statics: Record<string, string[]> = {}, dynamics: Record<string, string[]> = {};
    for (const f of others) for (const i of importsOf(f)) {
      if (!i.spec.startsWith("@/modules/follow-up")) continue;
      if (i.kind === "dynamic") (dynamics[f] ??= []).push(i.spec);
      else if (!i.typeOnly) (statics[f] ??= []).push(i.spec);
    }
    for (const [f, specs] of Object.entries(statics)) for (const s of specs) expect(["@/modules/follow-up/hooks", "@/modules/follow-up/cancel"], `${f} mengimpor ${s}`).toContain(s);
    expect(Object.keys(statics).sort()).toEqual([
      "src/modules/automation/escalation.ts", "src/modules/conversations-messages/ai-state.ts", "src/modules/conversations-messages/ingest.ts", "src/modules/conversations-messages/review.ts", "src/modules/inbox/actions.ts",
    ]);
    expect(dynamics).toEqual({ "src/modules/automation/ai-reply.ts": ["@/modules/follow-up/schedule"], "src/modules/conversations-messages/worker.ts": ["@/modules/follow-up/runner"] });
    for (const [f, spec] of [["src/modules/automation/ai-reply.ts", "@/modules/follow-up/schedule"], ["src/modules/conversations-messages/worker.ts", "@/modules/follow-up/runner"]] as const) {
      const c = code(f);
      const stmt = c.slice(c.indexOf(`import("${spec}")`)).split(";")[0]!;
      expect(stmt, `${f}: pemanggilan dinamis ${spec} harus dibungkus .catch(`).toContain(".catch(");
      expect(c, `${f}: bukan impor statis`).not.toContain(`from "${spec}"`);
    }
  });

  it("modul follow-up hanya bergantung pada modul yang disetujui; `automation` hanya lewat `reply-limit`; barrel conversations-messages hanya dipakai `runner.ts` dan `schedule.ts` (`controls.ts` hanya `/access`); tidak ada ketergantungan ke inbox/labels/pipelines/reports/ai-agents/knowledge/program-cards", () => {
    const ALLOWED = ["audit", "automation", "conversations-messages", "feature-flags", "kill-switch", "shared", "templates", "whatsapp-adapter"];
    const used = new Set<string>();
    const barrelUsers: string[] = [];
    for (const f of FU_FILES) for (const i of importsOf(f)) {
      const m = i.spec.match(/^@\/modules\/([a-z-]+)/);
      if (!m) continue;
      used.add(m[1]!);
      if (m[1] === "automation") expect(i.spec, `${f}: automation hanya lewat reply-limit`).toBe("@/modules/automation/reply-limit");
      if (i.spec === "@/modules/conversations-messages" && !i.typeOnly) barrelUsers.push(f);
    }
    for (const m of used) expect(ALLOWED, `modul ${m} tidak disetujui sebagai ketergantungan follow-up`).toContain(m);
    expect(barrelUsers.sort()).toEqual([fuFile("runner"), fuFile("schedule")]);
    expect(importsOf(fuFile("controls")).filter((i) => i.spec.startsWith("@/modules/conversations-messages")).map((i) => i.spec)).toEqual(["@/modules/conversations-messages/access"]);
  });

  it("barrel `index.ts` (untuk route/worker/UI, bukan untuk modul jalur-ingest) mengekspor semua berkas modul KECUALI `hooks` (hooks berbagi nama `cancelFollowUps`; antarmuka modul lain itu terpisah)", () => {
    const specs = importsOf(fuFile("index")).map((i) => i.spec);
    for (const n of ["constants", "cancel", "timing", "optout", "text-rules", "settings", "texts", "controls", "schedule", "runner"]) expect(specs, `barrel harus mengekspor ./${n}`).toContain(`./${n}`);
    expect(specs).not.toContain("./hooks");
  });
});

/* ═══════════════════════════ 2. Logika Meta, kill switch, kemurnian waktu, tanpa automation_jobs ═══════════════════════════ */

describe("@tahap-6 struktur follow-up (statis): logika Meta hanya di whatsapp-adapter, kill switch hanya dibaca, waktu murni, tanpa automation_jobs", () => {
  it("modul follow-up tidak memanggil Graph API sendiri: tanpa `postMessage`/`fetch(`/`graph.facebook`/`META_GRAPH`; dari whatsapp-adapter hanya BARREL dan hanya nama non-pengirim; SATU-satunya jalur kirim = `executeSend(` (sekali, di runner.ts)", () => {
    for (const f of FU_FILES) {
      expect(code(f), `${f}: pemanggilan Meta langsung`).not.toMatch(/\bpostMessage\b|\bfetch\(|graph\.facebook|META_GRAPH|\bsendOutbound\b|\bsendTemplateToStaff\b|\baxios\b|node:https?|\bundici\b/);
      for (const i of importsOf(f).filter((x) => x.spec.startsWith("@/modules/whatsapp-adapter"))) {
        expect(i.spec, `${f}: whatsapp-adapter hanya lewat barrel (bukan /client dst.)`).toBe("@/modules/whatsapp-adapter");
        for (const n of i.names) expect(n, `${f}: nama ${n} dari whatsapp-adapter bukan fungsi pengiriman`).not.toMatch(/post|send|request|upload|download|graph|fetch|client|webhook|notify/i);
      }
    }
    const calls = FU_FILES.map((f) => [f, (code(f).match(/\bexecuteSend\(/g) ?? []).length] as const).filter(([, n]) => n > 0);
    expect(calls).toEqual([[fuFile("runner"), 1]]);
  });

  it("kill switch hanya DIBACA oleh follow-up: modul follow-up tidak MENULIS tabel `kill_switches` (membaca lewat SQL pada sapuan runner diperbolehkan), tidak mengimpor penulis (`setKillSwitch`, `setChannelKillSwitch`, `engageKillSwitchBySystem`) — hanya `checkAutomation`, `killSwitchSince`, dan (sejak PR R2/P115-3, khusus pembaca TAMPILAN `readEngagedKillLevels`) — dan `killSwitchSince` di modul kill-switch tidak berisi penulisan", () => {
    const WRITE = /\.(insert|update|delete)\(\s*killSwitches\s*\)|\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?(public"?\.)?"?kill_switches\b/i;
    for (const f of FU_FILES) {
      expect(code(f), `${f}: menulis tabel kill switch`).not.toMatch(WRITE);
      const keKillSwitch = importsOf(f).filter((x) => (resolveSpec(f, x.spec) ?? "").startsWith("src/modules/kill-switch/")); // diselesaikan ke berkas (alias `@/…` DAN jalur relatif), bukan hanya awalan teks (R2B-3)
      expect(keKillSwitch.filter((x) => x.kind === "dynamic"), `${f}: impor dinamis ke kill-switch (daftar nama tak dapat diperiksa)`).toEqual([]);
      for (const i of keKillSwitch) for (const n of i.names) expect(["checkAutomation", "killSwitchSince", "readEngagedKillLevels"], `${f}: ${n} dari kill-switch`).toContain(n); // diubah di PR R2 (P115-3): + `readEngagedKillLevels` (pembaca tampilan; hanya membaca; dijaga tahap6-followup-kill-units.test.ts S1-S3)
    }
    expect(code(fuFile("runner")), "sapuan runner membaca kill_switches (bukan asersi hampa)").toMatch(/FROM kill_switches/);
    const ks = code("src/modules/kill-switch/index.ts");
    const start = ks.indexOf("export async function killSwitchSince(");
    expect(start, "killSwitchSince ada").toBeGreaterThanOrEqual(0);
    const body = ks.slice(start, ks.indexOf("\n}\n", start));
    expect(body.length).toBeGreaterThan(200);
    expect(body, "killSwitchSince hanya membaca").not.toMatch(/\.(insert|update|delete|set)\(|\bsetKillSwitch\b|\bengageKillSwitchBySystem\b/);
    expect(body).toMatch(/gt\(killSwitches\.engagedAt, since\)/); // riwayat: `engaged_at > since` (kill switch pernah menyala sejak jadwal dibuat)
  });

  it("`timing.ts` murni dan tak bergantung pada zona proses: tanpa `Date.now()`, `new Date()` tanpa argumen, `process.env`, getter zona lokal (`getHours`, `getDate`, dst.), `toLocale*`, konstruktor `Date` multi-argumen, `Math.random`; pembantu murni lain tanpa jam/acak/lingkungan", () => {
    const BAD = /\bDate\.now\(|new Date\(\s*\)|\bprocess\.env\b|\.get(Hours|Minutes|Seconds|Date|Day|Month|FullYear|TimezoneOffset)\(|\.toLocale\w*\(|new Date\(\s*[^()]*,|Math\.random|\bsetTimeout\b|\bsetInterval\b/;
    for (const n of ["timing", "optout", "text-rules", "constants"]) expect(code(fuFile(n)), `${n}.ts`).not.toMatch(BAD);
    expect(code(fuFile("timing"))).toMatch(/timeZone/); // zona dikirim EKSPLISIT ke Intl (bukan zona proses)
    expect(code(fuFile("timing"))).toMatch(/Intl\.DateTimeFormat/);
  });

  it("follow-up TIDAK memakai antrean `automation_jobs`: `jobs.ts` tidak menyebut follow-up, dan modul follow-up tidak menyebut `automationJobs`/`automation_jobs`/`domain_outbox`; migrasi 0024 tidak menyentuhnya", () => {
    expect(code("src/modules/automation/jobs.ts")).not.toMatch(/follow[_-]?up/i);
    for (const f of FU_FILES) expect(code(f), f).not.toMatch(/\bautomationJobs\b|automation_jobs|domainOutbox|domain_outbox|\bdispatchOutbox\b/);
    expect(read("drizzle/0024_tahap6_followup_penjadwal.sql")).not.toMatch(/automation_jobs|domain_outbox/);
  });
});

/* ═══════════════════════════ 3. Kosakata alasan dan peta titik pembatalan ═══════════════════════════ */

describe("@tahap-6 struktur follow-up (statis): kosakata alasan, label, dan peta titik pembatalan", () => {
  it("`CANCEL_REASONS` dan `SKIP_REASONS`: huruf kecil + garis bawah, tanpa duplikat, saling lepas; `REASON_LABEL` memetakan SEMUA dan HANYA kosakata itu dengan label Bahasa Indonesia yang unik, ber-huruf-besar-awal, tanpa garis bawah", () => {
    const all = [...CANCEL_REASONS, ...SKIP_REASONS] as string[];
    for (const r of all) expect(r, r).toMatch(/^[a-z][a-z0-9_]*$/);
    expect(new Set(all).size, "kosakata batal dan lewati saling lepas dan tanpa duplikat").toBe(all.length);
    expect(CANCEL_REASONS.length).toBeGreaterThanOrEqual(13);
    expect(SKIP_REASONS.length).toBeGreaterThanOrEqual(15);
    expect(Object.keys(REASON_LABEL).sort()).toEqual([...all].sort());
    const labels = Object.values(REASON_LABEL);
    for (const l of labels) { expect(l.length, l).toBeGreaterThanOrEqual(8); expect(l, l).toMatch(/^[A-Z]/); expect(l, l).not.toContain("_"); }
    expect(new Set(labels).size, "label unik (tanpa salin-tempel)").toBe(labels.length);
  });

  it("`reasonBase` mengambil bagian sebelum `:` pertama (alasan berakhiran detail: `ai_off:eskalasi`, `kill_switch:channel:abc`); alasan tanpa detail tidak berubah", () => {
    expect(reasonBase("ai_off:eskalasi")).toBe("ai_off");
    expect(reasonBase("kill_switch:channel:abc")).toBe("kill_switch");
    expect(reasonBase("opt_out")).toBe("opt_out");
    expect(reasonBase("")).toBe("");
    for (const r of CANCEL_REASONS) expect(REASON_LABEL[reasonBase(`${r}:detail`) as keyof typeof REASON_LABEL], r).toBeTruthy(); // akhiran detail tidak merusak pencarian label
  });

  it("PETA TITIK PEMBATALAN: tepat berkas-berkas ini yang memanggil `cancelFollowUps(...)` dengan alasan literal ini; seluruh 13 alasan batal punya setidaknya satu titik pemanggil dan tidak ada alasan di luar kosakata", () => {
    const found: Record<string, string[]> = {};
    for (const f of SRC) {
      const calls = callsOf(f, "cancelFollowUps");
      if (calls.length === 0) continue;
      for (const a of calls) expect(a.length, `${f}: cancelFollowUps(ex, conversationId, alasan, opsi?)`).toBeGreaterThanOrEqual(3);
      found[f] = [...new Set(calls.flatMap((a) => reasonBasesIn(a[2]!)))].sort();
    }
    expect(found).toEqual({
      "src/modules/automation/escalation.ts": ["dialihkan_tim"],
      "src/modules/conversations-messages/ai-state.ts": ["ai_berubah", "ai_off"],
      "src/modules/conversations-messages/ingest.ts": ["echo_hp"], // pesan pelanggan ditangani `onCustomerMessageIngested` (hooks.ts)
      "src/modules/conversations-messages/review.ts": ["perlu_ditinjau"],
      "src/modules/follow-up/controls.ts": ["jeda_chat", "opt_out"],
      "src/modules/follow-up/hooks.ts": ["opt_out", "pelanggan_membalas"],
      "src/modules/follow-up/runner.ts": ["flag_dimatikan", "kill_switch"],
      "src/modules/follow-up/schedule.ts": ["digantikan"],
      "src/modules/follow-up/texts.ts": ["tim_dinonaktifkan"],
      "src/modules/inbox/actions.ts": ["admin_membalas", "dialihkan_tim"],
    });
    const bases = new Set(Object.values(found).flat());
    for (const b of bases) expect(CANCEL_REASONS as readonly string[], `alasan ${b} di luar kosakata`).toContain(b);
    for (const r of CANCEL_REASONS) expect(bases.has(r), `alasan batal ${r} tidak punya titik pemanggil`).toBe(true);
    expect(code("src/modules/conversations-messages/ingest.ts")).toMatch(/\bonCustomerMessageIngested\(/); // pelanggan_membalas/opt_out lewat hook pesan pelanggan
  });

  it("alasan literal pada evaluasi runner (`kind: \"batal\"` / `\"dilewati\"`), pada `planFollowUp` (`skipped(n, ...)`), dan pada penutupan langkah ada di kosakata yang BENAR; alasan lewati yang tidak dipancarkan sebagai alasan langkah hanya `tim_tidak_aktif` (itu kode hasil penjadwalan, bukan alasan langkah)", () => {
    const runner = code(fuFile("runner")), timing = code(fuFile("timing"));
    const grab = (src: string, re: RegExp) => [...src.matchAll(re)].map((m) => m[1]!);
    const batal = grab(runner, /kind:\s*"batal",\s*reason:\s*["'`]([a-z0-9_]+)/g);
    const lewati = [
      ...grab(runner, /kind:\s*"dilewati",\s*reason:\s*["'`]([a-z0-9_]+)/g),
      ...grab(runner, /status:\s*"dilewati",\s*reason:\s*"([a-z0-9_]+)"/g),
      ...grab(timing, /skipped\(\s*[12]\s*,\s*"([a-z0-9_]+)"/g),
    ];
    expect(batal.length, "alasan batal literal pada evaluasi runner terbaca").toBeGreaterThanOrEqual(10);
    expect(lewati.length, "alasan lewati literal terbaca").toBeGreaterThanOrEqual(14);
    for (const b of batal) expect(CANCEL_REASONS as readonly string[], `runner batal: ${b}`).toContain(b);
    for (const s of lewati) expect(SKIP_REASONS as readonly string[], `lewati: ${s}`).toContain(s);
    const unused = (SKIP_REASONS as readonly string[]).filter((r) => !lewati.includes(r));
    expect(unused.filter((r) => r !== "tim_tidak_aktif"), "alasan lewati dalam kosakata yang tidak pernah dipancarkan").toEqual([]);
    // pemakai alasan `tim_tidak_aktif` adalah hasil `scheduleFollowUpAfterAiReply` (tidak ada jadwal), bukan langkah
    expect(code(fuFile("schedule"))).toMatch(/reason:\s*"tim_tidak_aktif"/);
  });
});

/* ═══════════════════════════ 4. Label UI, izin, dan jejak lain ═══════════════════════════ */

describe("@tahap-6 struktur follow-up (statis): label sumber/tanda tinjau di UI, izin tanpa penanda fitur, tanpa nomor telepon berbentuk Indonesia", () => {
  it("setiap pembaca `messages.source` di komponen (peta SOURCE di inbox-app.tsx dan integration-tool.tsx) menangani `follow_up` dengan label yang menyebut follow-up, tanpa menghilangkan sumber lama", () => {
    for (const f of ["src/components/inbox-app.tsx", "src/components/integration-tool.tsx"]) {
      const body = read(f).match(/const SOURCE:[^=]*=\s*\{([\s\S]*?)\}\s*;/)?.[1];
      expect(body, `${f}: peta SOURCE terbaca`).toBeTruthy();
      const keys = [...body!.matchAll(/(?:^|[\s,{])(\w+):\s*\[/g)].map((m) => m[1]!);
      for (const k of ["pelanggan", "te_one", "whatsapp_business_app", "history", "follow_up"]) expect(keys, `${f}: SOURCE.${k}`).toContain(k);
      expect(body!.match(/follow_up:\s*\["([^"]+)"/)?.[1] ?? "", `${f}: label follow_up`).toMatch(/follow-?up/i);
    }
  });

  it("setiap nilai `REVIEW_REASON` (termasuk `follow_up_gagal` dan `follow_up_belum_pasti`) punya teks penjelasan di `reviewReasonText` (inbox-app.tsx): tidak ada tanda tinjau yang tampil dengan teks umum \"ditandai untuk ditinjau\"", () => {
    const ui = read("src/components/inbox-app.tsx");
    const values = Object.values(REVIEW_REASON) as string[];
    expect(values).toEqual(expect.arrayContaining(["follow_up_gagal", "follow_up_belum_pasti"]));
    for (const v of values) expect(ui, `inbox-app.tsx: teks untuk tanda "${v}"`).toContain(`flag === "${v}"`);
  });

  it("izin follow-up (`followup.manage`, `followup.control`) tersedia DAN bertanda `feature: follow_up` sejak PR B2 (P108-6; \"Fitur belum menyala\" di UI peran); izin template bertanda `feature: template_whatsapp` sejak PR C (S-6); jumlah izin berpenanda fitur = 13 (Tahap 5) + 2 (follow-up) + 3 (template)", () => {
    for (const k of ["followup.manage", "followup.control"]) {
      expect(PERMISSION_META[k], k).toMatchObject({ available: true });
      expect((PERMISSION_META[k] as { feature?: string }).feature, `${k}: penanda feature ditambahkan di PR B2 (P108-6)`).toBe("follow_up");
    }
    // Asersi lama: 15 izin berpenanda (13 + 2) dan izin template tanpa penanda (menunggu PR C). Diubah di PR C (S-6): izin template kini bertanda flag template_whatsapp ⇒ 18 (13 + 2 + 3).
    expect(PERMISSIONS.filter((p) => (p as { feature?: string }).feature !== undefined)).toHaveLength(18);
    expect(PERMISSIONS.filter((p) => (p as { feature?: string }).feature === "labels_pipelines")).toHaveLength(13); // tes G5-06 tidak bergeser
    expect(PERMISSIONS.filter((p) => (p as { feature?: string }).feature === "follow_up")).toHaveLength(2);
    for (const k of ["template.view", "template.sync", "template.send"]) expect((PERMISSION_META[k] as { feature?: string }).feature, `${k}: penanda izin template = PR C (flag template_whatsapp, bukan follow_up)`).toBe("template_whatsapp");
    expect(PERMISSION_META["template_followup.manage"], "izin cadangan lama tidak diubah").toBeTruthy();
  });

  it("tidak ada nomor telepon berbentuk Indonesia (62…/08…) di modul follow-up, migrasi 0024, dan berkas uji/helper `tahap6-followup*` (AGENTS §3.5: data sintetis `1555…` saja)", () => {
    const PHONE = /(?<![\w.])(?:\+?62|0)8\d{8,11}(?!\d)/;
    const testFiles = ["tests/helpers", "tests/unit", "tests/integration"].flatMap((d) => readdirSync(path.join(root, d)).filter((n) => /^tahap6-followup.*\.ts$/.test(n)).map((n) => `${d}/${n}`));
    const files = [...FU_FILES, "drizzle/0024_tahap6_followup_penjadwal.sql", ...testFiles];
    expect(files.length).toBeGreaterThan(14);
    for (const f of files) expect(read(f).match(PHONE)?.[0] ?? null, f).toBeNull();
  });
});
