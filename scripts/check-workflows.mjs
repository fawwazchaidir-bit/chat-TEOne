#!/usr/bin/env node
/**
 * Pemeriksaan sintaks workflow GitHub Actions (`.github/workflows/*.yml|yaml`). Berkas YAML yang tidak valid membuat GitHub menolak SELURUH workflow (0 job, tidak ada check run) —
 * pelindung regresi AGENTS §10 mati tanpa tanda. Skrip ini menangkapnya secara lokal dan di CI:  npm run guard:workflows   (opsional: argumen = direktori akar)
 * Memakai `js-yaml` (sudah ada lewat eslint; bukan dependensi baru). Tidak dapat memuat parser ⇒ gagal-tertutup (kode 2), bukan lulus. Hanya memeriksa sintaks YAML dan bentuk dasar
 * (objek dengan `on` dan `jobs`); tidak menggantikan validasi skema GitHub. Keluaran hanya jalur berkas + pesan parser (tanpa isi berkas).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? process.cwd());
const dir = path.join(root, ".github", "workflows");
let yaml;
try { yaml = createRequire(import.meta.url)("js-yaml"); } catch { console.error("Workflow check: parser YAML (js-yaml) tidak dapat dimuat — tidak dapat diperiksa (gagal-tertutup)."); process.exit(2); }
if (!existsSync(dir)) { console.log("Workflow check: tidak ada .github/workflows (tidak ada yang diperiksa)."); process.exit(0); }
const files = readdirSync(dir).filter((f) => /\.ya?ml$/i.test(f)).sort();
const bad = [];
for (const f of files) {
  try {
    const doc = yaml.load(readFileSync(path.join(dir, f), "utf8"));
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("bukan objek YAML");
    // YAML 1.1: kunci `on` dapat terbaca sebagai boolean true; keduanya sah untuk GitHub.
    if (!("on" in doc) && !("true" in doc)) throw new Error("kunci `on` tidak ada");
    if (!doc.jobs || typeof doc.jobs !== "object") throw new Error("kunci `jobs` tidak ada");
  } catch (e) {
    bad.push(`${path.join(".github/workflows", f)}: ${String(e && e.message ? e.message : e).split("\n").slice(0, 2).join(" ")}`);
  }
}
if (bad.length) {
  console.error(`WORKFLOW TIDAK VALID (${bad.length}): GitHub akan menolak berkas ini dan TIDAK menjalankan job apa pun.`);
  for (const b of bad) console.error(`  ${b}`);
  process.exit(1);
}
console.log(`Workflow check: ${files.length} berkas valid.`);
