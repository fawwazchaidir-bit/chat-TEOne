import { execSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getEnv, resetEnvCacheForTests } from "@/lib/env";

const root = path.resolve(import.meta.dirname, "../..");
function walk(dir: string, out: string[] = []) {
  for (const f of readdirSync(dir)) {
    if (["node_modules", ".next", ".git"].includes(f)) continue;
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const srcFiles = walk(path.join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f));
const rel = (f: string) => path.relative(root, f);

describe("@tahap-1 arsitektur & kontrol statis", () => {
  it("portabilitas DB uji (audit ulang Gate 1): tidak ada koneksi PostgreSQL berpatok pada port bawaan di tests/ (selain definisi default) maupun di scripts/ (selain default drill)", () => {
    // Pola dibangun saat runtime agar berkas ini sendiri tidak cocok. Server uji di port nonstandar harus cukup dikonfigurasi lewat
    // TEST_ADMIN_DATABASE_URL (TEST_DB_HOST diturunkan darinya) — test lain memakai TEST_DB_HOST/TEST_ADMIN_URL dari tests/test-env.ts.
    const fixed = new RegExp(["(?:localhost|127\\.0\\.0\\.1)", ":", "5432"].join(""));
    const allowed = new Set(["tests/test-env.ts", "tests/e2e/env.ts", "scripts/backup-restore-drill.sh", "scripts/verify-all.sh"]);
    const offenders = [...walk(path.join(root, "tests")), ...walk(path.join(root, "scripts"))]
      .filter((f) => /\.(ts|mjs|sh)$/.test(f) && !allowed.has(rel(f)) && fixed.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(offenders).toEqual([]);
    // dan definisi default itu sendiri tetap memberi jalan keluar lewat variabel lingkungan
    expect(readFileSync(path.join(root, "tests/test-env.ts"), "utf8")).toMatch(/process\.env\.TEST_DB_HOST \?\? new URL\(TEST_ADMIN_URL\)\.host/);
    expect(readFileSync(path.join(root, "tests/e2e/env.ts"), "utf8")).toMatch(/process\.env\.TEST_DB_HOST \?\? new URL\(E2E_ADMIN_URL\)\.host/);
  });

  it("hanya modul kill-switch yang menulis tabel kill_switches (tidak ada jalur lain yang dapat 'menyalakan kembali')", () => {
    const writers = srcFiles.filter((f) => /\.(insert|update|delete)\(\s*killSwitches\s*\)/.test(readFileSync(f, "utf8"))).map(rel);
    expect(writers).toEqual(["src/modules/kill-switch/index.ts"]);
  });

  it("modul kill-switch tidak memiliki timer/penjadwal/pemulihan otomatis", () => {
    const code = readFileSync(path.join(root, "src/modules/kill-switch/index.ts"), "utf8");
    expect(code).not.toMatch(/setTimeout|setInterval|cron|schedule|expires|ttl/i);
  });

  it("tidak ada konektor WhatsApp tidak resmi (WAHA/Baileys/whatsapp-web.js) di dependensi atau kode — AGENTS.md §3.3", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).join(" ");
    expect(deps).not.toMatch(/baileys|whatsapp-web|waha|venom|wppconnect/i);
    for (const f of srcFiles) expect(readFileSync(f, "utf8"), rel(f)).not.toMatch(/baileys|whatsapp-web\.js|wppconnect/i);
  });

  it("tidak ada tombol/label 'Hubungkan WhatsApp' atau status 'Terhubung' pada UI (Tahap 1 tanpa koneksi nyata)", () => {
    for (const f of srcFiles.filter((x) => x.includes("/app/") && x.endsWith(".tsx"))) {
      const t = readFileSync(f, "utf8");
      expect(t, rel(f)).not.toMatch(/Hubungkan WhatsApp/i);
      expect(t, rel(f)).not.toMatch(/["'>]\s*Terhubung\s*["'<]/);
    }
  });

  it("modul tahap berikutnya belum ada (jangan membangun fitur sebelum waktunya) — ADR-0004: whatsapp-adapter, contacts, conversations-messages kini sah (Tahap 2); ADR-0007/0008: inbox dan automation kini sah (Tahap 3); ADR-0045: `templates` kini sah (Tahap 6 PR A); `follow-up` sah HANYA pada daftar jalur eksplisit (ADR-0046 modul, ADR-0048 tampilan)", () => {
    // Larangan modul tahap yang belum dibangun TETAP; asersi di bawah memeriksa satu hal: berkas dengan `follow-up` pada jalurnya di src HANYA boleh berada pada daftar jalur sah di bawah.
    // Sah sejak: `inbox`/`automation` (Tahap 3); ADR-0014 `program-cards`, ADR-0016 `knowledge`, ADR-0017 `ai-agents` (Tahap 4); ADR-0012 `labels`, `pipelines`, `reports` (Tahap 5).
    // ADR-0045 (Tahap 6, PR A): modul `templates` (AGENTS §5) dan route `.../templates/...` kini sah — `templates` TIDAK lagi dilarang; tes ini tidak dihapus, hanya dipersempit.
    // Dipersempit di PR B1 (ADR-0046 §10): sebelumnya SEMUA jalur `follow-up` dilarang; kini modul `src/modules/follow-up/` sah.
    // Dilonggarkan SEKALI LAGI, secara sempit, di PR B2 (ADR-0048 §11): hanya empat jalur tampilan di bawah (route API, halaman, komponen) ditambahkan ke daftar sah; jalur lain yang memuat `follow-up` TETAP dilarang
    // (mis. `src/lib/follow-up.ts`, `src/modules/inbox/follow-up-*.ts`, `src/components/follow-up/…`, `src/app/(app)/inbox/follow-up/…`, `src/app/api/v1/follow-up-x/…`). Tidak ada modul `src/modules/*` lain yang menjadi sah karena PR ini.
    const LEGAL_FOLLOW_UP_PATHS: RegExp[] = [
      /^src\/modules\/follow-up\//, // modul penjadwal (ADR-0046/0047)
      /^src\/app\/api\/v1\/follow-up\//, // route pengaturan, tim, teks (ADR-0048 §1)
      /^src\/app\/api\/v1\/conversations\/\[id\]\/follow-up\//, // route status, jeda, opt-out per percakapan (ADR-0048 §1)
      /^src\/app\/\(app\)\/follow-up\//, // halaman `/follow-up` (ADR-0048 §6)
      /^src\/components\/follow-up-[^/]+\.tsx$/, // komponen klien panel percakapan dan pengaturan (ADR-0048 §5–§6)
    ];
    const isLegalFollowUpPath = (f: string) => LEGAL_FOLLOW_UP_PATHS.some((re) => re.test(f));
    expect(srcFiles.map(rel).filter((f) => /follow-up/.test(f) && !isLegalFollowUpPath(f))).toEqual([]);
    expect(srcFiles.some((f) => rel(f).startsWith("src/modules/follow-up/"))).toBe(true); // modul penjadwal memang ada (bukan asersi hampa)
    // Daftar sah tidak boleh terlalu lebar: jalur berikut HARUS tetap ditolak oleh pemeriksa yang sama (bukti bahwa larangan di luar daftar tidak ikut longgar).
    const mustStayForbidden = [
      "src/lib/follow-up.ts",
      "src/modules/inbox/follow-up-filter.ts",
      "src/modules/templates/follow-up/x.ts",
      "src/components/follow-up/panel.tsx", // direktori, bukan berkas follow-up-*.tsx
      "src/components/follow-up-panel.ts", // bukan .tsx
      "src/components/ui/follow-up-panel.tsx", // bukan langsung di src/components/
      "src/app/(app)/inbox/follow-up/page.tsx",
      "src/app/(app)/follow-up-lama/page.tsx",
      "src/app/api/v1/follow-up-x/route.ts",
      "src/app/api/v1/inbox/follow-up/route.ts",
      "src/app/api/v1/conversations/follow-up/route.ts", // tanpa segmen [id]
      "src/app/api/v1/channels/[id]/follow-up/route.ts",
      "src/app/follow-up/page.tsx",
    ];
    for (const f of mustStayForbidden) expect(isLegalFollowUpPath(f), f).toBe(false);
    for (const f of ["src/modules/follow-up/runner.ts", "src/app/api/v1/follow-up/settings/route.ts", "src/app/api/v1/follow-up/teams/[id]/texts/route.ts", "src/app/api/v1/conversations/[id]/follow-up/pause/route.ts", "src/app/(app)/follow-up/page.tsx", "src/components/follow-up-panel.tsx"]) expect(isLegalFollowUpPath(f), f).toBe(true);
  });

  it("semua route /api/v1 memakai pembungkus apiFull/apiSession/apiPublic (tidak ada handler tanpa pemeriksaan sesi)", () => {
    const routes = srcFiles.filter((f) => f.endsWith("route.ts") && f.includes("/api/v1/"));
    expect(routes.length).toBeGreaterThan(20);
    for (const f of routes) {
      const t = readFileSync(f, "utf8");
      const exported = [...t.matchAll(/export (?:const|async function) (GET|POST|PUT|PATCH|DELETE)\b/g)];
      expect(exported.length, rel(f)).toBeGreaterThan(0);
      for (const m of exported) {
        const after = t.slice(m.index!, m.index! + 120);
        expect(/apiFull|apiSession|apiPublic/.test(after), `${rel(f)} ${m[1]}`).toBe(true);
      }
      // hanya login yang boleh publik pada /api/v1
      if (/apiPublic/.test(t)) expect(rel(f)).toBe("src/app/api/v1/auth/login/route.ts");
    }
  });

  it("layanan berizin menolak default: setiap fungsi ekspor di service memeriksa izin/peran", () => {
    for (const f of ["users", "teams", "channels", "roles-permissions", "org-settings"].map((m) => path.join(root, `src/modules/${m}/service.ts`))) {
      const t = readFileSync(f, "utf8");
      expect(t, rel(f)).toMatch(/perms\.can|isSuperAdmin|need\(/);
    }
  });

  it("konfigurasi lingkungan: kunci enkripsi wajib 32 byte dan pesan error tidak membocorkan nilainya", () => {
    const saved = { ...process.env };
    try {
      process.env.APP_ENCRYPTION_KEY = Buffer.from("terlalu-pendek-rahasia").toString("base64");
      resetEnvCacheForTests();
      let msg = "";
      try { getEnv(); } catch (e) { msg = (e as Error).message; }
      expect(msg).toContain("APP_ENCRYPTION_KEY");
      expect(msg).not.toContain(process.env.APP_ENCRYPTION_KEY);
      delete process.env.DATABASE_URL;
      resetEnvCacheForTests();
      expect(() => getEnv()).toThrow(/DATABASE_URL/);
    } finally {
      process.env = saved;
      resetEnvCacheForTests();
    }
  });

  it("next.config: header keamanan terpasang (CSP, frame, nosniff, referrer, no-store)", async () => {
    const mod = await import("../../next.config");
    const rules = await mod.default.headers!();
    const h = Object.fromEntries(rules[0]!.headers.map((x) => [x.key, x.value]));
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["Content-Security-Policy"]).toContain("default-src 'self'");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBeTruthy();
    expect(h["Cache-Control"]).toBe("no-store");
    expect(mod.default.poweredByHeader).toBe(false);
  });

  it("gitleaks: aturan bawaan dipakai; allowlist HANYA untuk aturan generic-api-key di tests/ (tidak boleh melebar)", () => {
    const toml = readFileSync(path.join(root, ".gitleaks.toml"), "utf8").replace(/^\s*#.*$/gm, "");
    expect(toml).toMatch(/useDefault\s*=\s*true/);
    expect((toml.match(/\[\[rules\]\]/g) ?? []).length).toBe(1); // hanya satu aturan yang diubah
    expect(toml).toMatch(/id\s*=\s*"generic-api-key"/);
    expect((toml.match(/\[\[rules\.allowlists\]\]/g) ?? []).length).toBe(1);
    expect(toml).not.toMatch(/\[\[?allowlists?\]\]/); // tidak ada allowlist global (akan mengecualikan SEMUA aturan)
    expect(toml).not.toMatch(/\b(regexes|stopwords|commits)\s*=/); // hanya path
    expect([...toml.matchAll(/paths\s*=\s*\[([^\]]*)\]/g)].map((m) => m[1]!.trim())).toEqual(["'''^tests/'''"]);
  });

  it("CI: gitleaks memakai biner ber-pin checksum (bukan action berbasis rentang commit yang gagal pada root commit)", () => {
    const ci = readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
    expect(ci).toMatch(/GITLEAKS_SHA256:\s*"[0-9a-f]{64}"/);
    expect(ci).toContain("sha256sum --check --strict");
    expect(ci).toContain("gitleaks detect --source .");
    expect(ci).not.toMatch(/uses:\s*gitleaks\/gitleaks-action/);
    expect(ci).toMatch(/fetch-depth:\s*0/); // riwayat penuh agar seluruh commit dipindai
    expect(ci).toContain("test-tag-report.mjs --require-e2e"); // E2E tidak boleh diam-diam hilang
  });

  it("skrip pemasang gitleaks lokal memakai versi + checksum yang SAMA dengan CI (tidak boleh menyimpang)", () => {
    const ci = readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
    const sh = readFileSync(path.join(root, "scripts/install-gitleaks.sh"), "utf8");
    const pick = (t: string, re: RegExp) => re.exec(t)?.[1];
    expect(pick(sh, /GITLEAKS_SHA256="([0-9a-f]{64})"/)).toBe(pick(ci, /GITLEAKS_SHA256:\s*"([0-9a-f]{64})"/));
    expect(pick(sh, /GITLEAKS_VERSION="([\d.]+)"/)).toBe(pick(ci, /GITLEAKS_VERSION:\s*"([\d.]+)"/));
    expect(sh).toContain("sha256sum --check --strict");
  });

  it(".env tidak ter-commit dan .gitignore mencakupnya", () => {
    expect(readFileSync(path.join(root, ".gitignore"), "utf8")).toMatch(/^\.env$/m);
    let tracked = "";
    try { tracked = execSync("git ls-files", { cwd: root, encoding: "utf8" }); } catch { /* repo tanpa git */ }
    expect(tracked.split("\n").filter((f) => /^\.env(\..*)?$/.test(f) && f !== ".env.example")).toEqual([]);
  });
});
