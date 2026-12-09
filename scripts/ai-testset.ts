/**
 * Harness set uji AI — dijalankan OPERATOR di staging (Tahap 4 butir 14; docs/tahap-4/runbook-set-uji.md). Hanya membaca LEMBAR UJI BUTA (tanpa kunci jawaban; D-33) dan menulis jawaban:
 *   npm run ai:testset -- --agent <id-agent> --sheet <lembar-buta.xlsx> --model <id-model> [--model …] [--repeat 3] [--now 2026-11-26T10:00:00+07:00]
 *                         [--max-usd 8] [--reserve-usd 6] [--only U-001,T-002] [--target terbit|draft] [--out .hasil-uji/<nama>] [--yes]
 * DEFAULT = DRY-RUN: mencetak rencana (jumlah panggilan, provider, sisa anggaran, catatan jadwal) dan TIDAK memanggil model. `--yes` menjalankan sungguhan. Dengan provider NYATA, `--max-usd`
 * wajib eksplisit. ID model pembanding berasal dari operator (tidak ada nama model di kode). Hasil: `.hasil-uji/` (diabaikan Git): hasil.jsonl (resume), satu lembar terisi per model × ulangan,
 * ringkasan.json. Skrip TIDAK membaca berkas kunci (nama berkas kunci ditolak sebelum dibaca), TIDAK memanggil provider langsung (hanya `decideReply` lewat runner), TIDAK mengirim WhatsApp.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { closeDb, getDb } from "../src/db/client";
import { getEnv } from "../src/lib/env";
import { getBudgetHeadroom, getProviderInfo } from "../src/modules/ai-agents";
import { writeAudit } from "../src/modules/audit";
import { TestsetError, aggregateByModel, assertNotKeyFileName, parseBlindSheet, type CaseRecord } from "../src/modules/ai-testset";
import { DATA_PELANGGAN_CONTOH, buildOutputs, renderSummary, runTestset, type ResultStore } from "../src/modules/ai-testset-run";

const ACTOR = "cli:set-uji";
const SIM_NOW_DEFAULT = "2026-11-26T10:00:00+07:00";

function parseArgs(argv: string[]) {
  const o: { agent?: string; sheet?: string; models: string[]; repeat: number; now: string; maxUsd?: number; reserveUsd: number; only?: string[]; target: "terbit" | "draft"; out?: string; yes: boolean; dataPelangganContoh: boolean } =
    { models: [], repeat: 3, now: SIM_NOW_DEFAULT, reserveUsd: 6, target: "terbit", yes: false, dataPelangganContoh: false };
  const need = (i: number, f: string) => { const v = argv[i + 1]; if (v === undefined || v.startsWith("--")) throw new Error(`Opsi ${f} butuh nilai.`); return v; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--yes") o.yes = true;
    else if (a === "--data-pelanggan-contoh") o.dataPelangganContoh = true;
    else if (a === "--agent") o.agent = need(i++, a);
    else if (a === "--sheet") o.sheet = need(i++, a);
    else if (a === "--model") o.models.push(need(i++, a));
    else if (a === "--repeat") o.repeat = Number(need(i++, a));
    else if (a === "--now") o.now = need(i++, a);
    else if (a === "--max-usd") o.maxUsd = Number(need(i++, a));
    else if (a === "--reserve-usd") o.reserveUsd = Number(need(i++, a));
    else if (a === "--only") o.only = need(i++, a).split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--target") { const t = need(i++, a); if (t !== "terbit" && t !== "draft") throw new Error("--target harus terbit atau draft."); o.target = t; }
    else if (a === "--out") o.out = need(i++, a);
    else throw new Error(`Opsi tidak dikenal: ${a}`);
  }
  return o;
}

function jsonlStore(file: string): ResultStore {
  const m = new Map<string, CaseRecord>();
  if (existsSync(file)) for (const line of readFileSync(file, "utf8").split("\n")) if (line.trim()) { const r = JSON.parse(line) as CaseRecord; m.set(r.key, r); }
  return { has: (k) => m.has(k), put: (r) => { m.set(r.key, r); appendFileSync(file, `${JSON.stringify(r)}\n`); }, all: () => [...m.values()] };
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.agent || !a.sheet || a.models.length === 0) throw new Error("Wajib: --agent, --sheet, dan minimal satu --model.");
  const now = new Date(a.now);
  if (!Number.isFinite(now.getTime()) || !/(?:Z|[+-]\d{2}:\d{2})$/.test(a.now)) throw new Error("--now harus instan ISO dengan zona (mis. 2026-11-26T10:00:00+07:00).");
  assertNotKeyFileName(path.basename(a.sheet)); // tolak berkas kunci SEBELUM dibaca (G4-A05)
  const bytes = readFileSync(a.sheet);
  const sheet = parseBlindSheet(bytes, path.basename(a.sheet));
  const env = getEnv();
  if (env.APP_ENV === "production") throw new Error("Harness set uji tidak boleh dijalankan di production.");
  const info = getProviderInfo();
  const real = env.AI_PROVIDER === "openrouter" && info.isReal;
  if (real && a.maxUsd === undefined) throw new Error("Provider NYATA: --max-usd wajib eksplisit (anggaran bulanan dibagi dengan jalur nyata dan simulator).");
  const maxUsd = a.maxUsd ?? 0;
  const headroom = await getBudgetHeadroom();
  const cases = sheet.cases.filter((c) => !a.only || a.only.includes(c.id));
  const calls = cases.length * a.models.length * a.repeat;

  console.log(`Lingkungan: ${env.APP_ENV} · provider: ${env.AI_PROVIDER} · endpoint: ${real ? "OPENROUTER ASLI" : "MOCK/BUKAN OPENROUTER (hasil = SIMULASI)"}`);
  console.log(`Lembar: ${path.basename(a.sheet)} (${sheet.format}, sha256 ${sheet.sha256.slice(0, 12)}…) · soal ${cases.length} (NYATA ${cases.filter((c) => c.paket === "NYATA").length}, FIKTIF ${cases.filter((c) => c.paket === "FIKTIF").length}) · sudah berisi jawaban: ${sheet.alreadyAnswered}`);
  console.log(`Model: ${a.models.join(", ")} · ulangan ${a.repeat} · waktu simulasi ${now.toISOString()} · agent ${a.agent} (${a.target})`);
  console.log(`Opsi data pelanggan: ${a.dataPelangganContoh ? `AKTIF — setiap butir memakai nama "${DATA_PELANGGAN_CONTOH.nama}" dan kota "${DATA_PELANGGAN_CONTOH.kota}" (${DATA_PELANGGAN_CONTOH.label}, sintetis) sebagai data yang sudah diketahui` : "mati (tanpa data pelanggan; perilaku bawaan)"} · gerbang nama+kota tidak berlaku di set uji`);
  console.log(`Rencana: ${calls} keputusan (masing-masing 1 panggilan model, +1 bila ada perbaikan gaya) · batas harness USD ${maxUsd} (KUMULATIF per folder hasil) · cadangan bersama USD ${a.reserveUsd}`);
  console.log(`Anggaran bersama bulan ini: batas USD ${headroom.limitUsd} · perkiraan terpakai USD ${headroom.projectedUsd.toFixed(4)} · sisa USD ${headroom.remainingUsd.toFixed(4)} · penjaga ${headroom.openTrip ? "TERBUKA (semua panggilan diblokir)" : "tertutup"}`);
  for (const w of sheet.warnings) console.log(`Peringatan lembar: ${w}`);
  if (!a.yes) { console.log("\nDRY-RUN: tidak ada panggilan model. Tambahkan --yes untuk menjalankan."); return; }

  const outDir = path.resolve(a.out ?? path.join(".hasil-uji", `${now.toISOString().slice(0, 10)}-${sheet.sha256.slice(0, 8)}`));
  const root = path.resolve(".hasil-uji");
  if (outDir !== root && !outDir.startsWith(root + path.sep)) throw new Error("--out harus berada di dalam .hasil-uji/ (diabaikan Git) agar hasil tidak ikut ter-commit.");
  mkdirSync(outDir, { recursive: true });
  const metaFile = path.join(outDir, "meta.json");
  if (existsSync(metaFile)) {
    const prev = JSON.parse(readFileSync(metaFile, "utf8")) as { dataPelangganContoh?: boolean; sheetSha256?: string; agent?: string; now?: string; provider?: string; target?: string; repeat?: number; maxOutputTokens?: number; reasoningEffort?: string | null; galatBiayaUsd?: number };
    if (prev.sheetSha256 !== sheet.sha256 || prev.agent !== a.agent || prev.now !== now.toISOString() || prev.provider !== env.AI_PROVIDER || prev.target !== a.target || prev.repeat !== a.repeat || (prev.dataPelangganContoh ?? false) !== a.dataPelangganContoh)
      throw new Error("Folder hasil berisi proses lain (lembar/agent/waktu/provider/target/ulangan berbeda): pakai --out baru agar hasil tidak tercampur.");
    // Konfigurasi token/penalaran (ADR-0032) harus SAMA: folder dari sebelum perubahan ini tidak mencatatnya dan berjalan dengan batas 400 tanpa pengaturan penalaran.
    if ((prev.maxOutputTokens ?? 400) !== env.AI_MAX_OUTPUT_TOKENS || (prev.reasoningEffort ?? null) !== (env.AI_REASONING_EFFORT ?? null))
      throw new Error(`Folder hasil dibuat dengan batas token ${prev.maxOutputTokens ?? 400} dan penalaran ${prev.reasoningEffort ?? "tidak diatur"}, sekarang ${env.AI_MAX_OUTPUT_TOKENS} dan ${env.AI_REASONING_EFFORT ?? "tidak diatur"}: pakai --out baru agar jawaban dari dua konfigurasi tidak tercampur.`);
  } else writeFileSync(metaFile, JSON.stringify({ sheetSha256: sheet.sha256, agent: a.agent, now: now.toISOString(), provider: env.AI_PROVIDER, target: a.target, models: a.models, repeat: a.repeat, maxOutputTokens: env.AI_MAX_OUTPUT_TOKENS, reasoningEffort: env.AI_REASONING_EFFORT ?? null, dataPelangganContoh: a.dataPelangganContoh, galatBiayaUsd: 0 }, null, 1));
  const store = jsonlStore(path.join(outDir, "hasil.jsonl"));

  await writeAudit(getDb(), { actorLabel: ACTOR, action: "ai_testset.started", objectType: "ai_agent", objectId: a.agent, metadata: { sheetSha256: sheet.sha256, models: a.models, repeat: a.repeat, now: now.toISOString(), maxUsd, calls, provider: env.AI_PROVIDER, dataPelangganContoh: a.dataPelangganContoh } });
  let sum;
  try {
    sum = await runTestset({ agentId: a.agent, target: a.target, sheet, models: a.models, repeats: a.repeat, now, maxUsd, reserveUsd: a.reserveUsd, only: a.only, dataPelangganContoh: a.dataPelangganContoh, priorFailedUsd: (JSON.parse(readFileSync(metaFile, "utf8")) as { galatBiayaUsd?: number }).galatBiayaUsd ?? 0 }, { store, log: (m) => console.log(m), onProgress: (d, t) => { if (d % 10 === 0) console.log(`  … ${d}/${t}`); } });
  } finally { /* audit akhir di bawah hanya bila selesai tanpa galat; galat dipropagasi */ }
  // Biaya panggilan gagal-tetapi-ditagih tidak ada di hasil tersimpan: catat akumulasinya di meta.json agar --max-usd tetap kumulatif pada resume berikutnya.
  { const m = JSON.parse(readFileSync(metaFile, "utf8")) as Record<string, unknown>; m.galatBiayaUsd = Number(((Number(m.galatBiayaUsd) || 0) + sum.galatBiayaUsd).toFixed(6)); writeFileSync(metaFile, JSON.stringify(m, null, 1)); }
  const aggs = aggregateByModel(store.all(), cases.length, a.repeat);
  const simTimeLabel = `waktu simulasi tetap ${new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "long", timeStyle: "short" }).format(now)} WIB`;
  const outputs = buildOutputs(bytes, path.basename(a.sheet), store.all(), { repeats: a.repeat, runDate: new Date().toISOString().slice(0, 10), simTimeLabel });
  // Label NYATA hanya bila SEMUA record berasal dari provider nyata dan satu versi agent; campuran/tak diketahui ⇒ bukan bukti model nyata.
  const providers = new Set(store.all().map((r) => r.provider ?? "tidak_diketahui"));
  const versions = new Set(store.all().map((r) => r.agentVersionId ?? "tidak_diketahui"));
  const labelNyata = real && providers.size === 1 && providers.has("openrouter") && versions.size === 1 && !versions.has("tidak_diketahui");
  const label = labelNyata ? "NYATA (provider asli)" : providers.size > 1 || versions.size > 1 ? "CAMPURAN (lebih dari satu provider/versi agent: bukan bukti model nyata)" : "SIMULASI (provider tiruan/bukan OpenRouter atau asal record tidak terbukti)";
  for (const f of outputs) writeFileSync(path.join(outDir, f.fileName), f.bytes);
  writeFileSync(path.join(outDir, "ringkasan.json"), JSON.stringify({ ringkasan: sum, agregat: aggs, label, dataJadwalNyata: sum.belumDataNyata ? "belum data nyata (CONTOH/kosong)" : "data jadwal aktif bukan CONTOH ada" }, null, 1));
  await writeAudit(getDb(), { actorLabel: ACTOR, action: "ai_testset.finished", objectType: "ai_agent", objectId: a.agent, metadata: { sheetSha256: sheet.sha256, stopped: sum.stopped, dijalankan: sum.dijalankan, dilewatiResume: sum.dilewatiResume, expected: sum.expected, spentUsd: sum.spentUsd, unknownCostCalls: sum.unknownCostCalls, galatProvider: sum.galatProvider, galatBerbiaya: sum.galatBerbiaya, galatBiayaUsd: sum.galatBiayaUsd } });

  console.log(`\nSelesai: ${sum.stopped} · dijalankan ${sum.dijalankan} · dilewati (resume) ${sum.dilewatiResume} · diharapkan ${sum.expected} · biaya harness ≈ USD ${sum.spentUsd.toFixed(4)} (panggilan biaya tidak diketahui: ${sum.unknownCostCalls}) · galat provider tidak disimpan: ${sum.galatProvider} (ditagih penyedia: ${sum.galatBerbiaya} panggilan, USD ${sum.galatBiayaUsd.toFixed(6)}; sudah termasuk dalam biaya harness proses ini)`);
  console.log(`Status hasil: ${label} · jadwal NYATA: ${sum.belumDataNyata ? "belum data nyata (CONTOH/kosong)" : "data aktif ada"} (${sum.nyataBarisTerbuka} baris terbuka)`);
  for (const n of sum.scheduleNotes) console.log(`  catatan jadwal FIKTIF: ${n}`);
  console.log(renderSummary(aggs));
  console.log(`\nBerkas di ${path.relative(process.cwd(), outDir)}: kirim lembar terisi ke auditor (tanpa kunci); penilaian terhadap D-21 oleh auditor, bukan oleh harness.`);
  if (sum.stopped !== "selesai") process.exitCode = 2;
}
main().catch((e) => { console.error("Gagal:", e instanceof TestsetError ? `${e.code}: ${e.message}` : (e as Error).message); process.exitCode = 1; }).finally(closeDb);
