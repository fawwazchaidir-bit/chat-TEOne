/**
 * Alat operator: impor data J0-08 (kartu, Agent Spec, Informasi Bisnis, opsional jadwal-aktif.csv) ke development/staging sebagai DRAFT.
 *   npm run db:import:j0-08 -- [folder]            → DRY-RUN (laporan saja; tidak menulis)
 *   npm run db:import:j0-08 -- [folder] --apply    → menerapkan SEMUA dalam satu transaksi (satu galat → tidak ada yang diterapkan)
 * Bawaan folder: docs/tahap-4/data-j0-08. Menolak berjalan di production.
 */
import { closeDb } from "../src/db/client";
import { importJ008 } from "./lib/j0-08";

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const dir = args.find((a) => !a.startsWith("--")) ?? "docs/tahap-4/data-j0-08";
  const r = await importJ008({ dir, apply });
  console.log(`Folder: ${r.dir}\nMode: ${r.apply ? "TERAPKAN" : "DRY-RUN (tidak menulis)"}\n`);
  for (const c of r.cards) {
    console.log(`${c.ok ? "OK    " : "GALAT "} ${c.file}${c.code ? ` → ${c.code}` : ""}${c.action ? ` [${c.action}]` : ""}`);
    for (const e of c.errors ?? []) console.log(`        ✗ ${e}`);
    for (const e of c.conflicts ?? []) console.log(`        ✗ ${e}`);
    for (const w of c.warnings ?? []) console.log(`        ⚠ ${w}`);
  }
  if (r.jadwal) console.log(`${r.jadwal.ok ? "OK    " : "GALAT "} ${r.jadwal.file}${r.jadwal.error ? ` — ${r.jadwal.error}` : ` (diterima ${r.jadwal.diterima}, ditolak ${r.jadwal.ditolak})`}`);
  console.log(`Agent: ${r.agent.status}${r.agent.name ? ` (${r.agent.name})` : ""}${r.agent.detail ? ` — ${r.agent.detail}` : ""}`);
  console.log(`Knowledge: ${r.knowledge.status}${r.knowledge.title ? ` (${r.knowledge.title})` : ""}`);
  console.log(r.applied ? "\nDiterapkan (semua berstatus DRAFT)." : r.ok ? "\nDry-run selesai; tidak ada yang ditulis. Tambahkan --apply untuk menerapkan." : "\nADA GALAT — tidak ada yang diterapkan.");
  process.exitCode = r.ok ? 0 : 1;
}
main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; }).finally(closeDb);
