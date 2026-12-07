/**
 * Keluaran harness untuk auditor (Tahap 4 butir 14): satu lembar terisi per (model × ulangan), memakai lembar buta yang sama (jawaban saja; kunci TIDAK pernah ada di sini, D-33).
 * Murni (byte masuk → byte keluar); penulisan ke disk dilakukan skrip operator.
 */
import { getEnv } from "@/lib/env";
import { aggregateByModel, fillBlindSheet, type CaseRecord, type ModelAggregate } from "@/modules/ai-testset";

export type OutputFile = { model: string; ulangan: number; fileName: string; bytes: Uint8Array; terisi: number };

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "model";

export const SIM_TIME_LABEL = "waktu simulasi tetap 26 Nov 2026 10.00 WIB";

export function buildOutputs(sheetBytes: Uint8Array, sheetFileName: string, records: readonly CaseRecord[], opt: { repeats: number; runDate: string; simTimeLabel?: string }): OutputFile[] {
  const base = sheetFileName.replace(/\.(xlsx|csv)$/i, "");
  const out: OutputFile[] = [];
  // Pengaturan token SEBENARNYA yang dipakai proses ini (bukan angka tetap): bahan auditor harus memuat konfigurasi yang benar-benar dijalankan.
  const pengaturanToken = `maxTokens ${getEnv().AI_MAX_OUTPUT_TOKENS}; penalaran ${getEnv().AI_REASONING_EFFORT ?? "tidak diatur (bawaan model)"}`;
  const models = [...new Set(records.map((r) => r.model))];
  for (const model of models) for (let rep = 1; rep <= opt.repeats; rep++) {
    const rs = records.filter((r) => r.model === model && r.ulangan === rep);
    if (!rs.length) continue;
    const filled = fillBlindSheet(sheetBytes, sheetFileName, {
      meta: { model, pengaturan: `harness TE One (decideReply, purpose set_uji); temperature 0.2; ${pengaturanToken}; ulangan ${rep} dari ${opt.repeats}; ${opt.simTimeLabel ?? SIM_TIME_LABEL}`, tanggalUji: opt.runDate },
      answers: rs.map((r) => ({ id: r.id, jawaban: r.jawaban, aksi: r.aksi, tag: r.tag })),
    });
    out.push({ model, ulangan: rep, fileName: `${base}.${slug(model)}.u${rep}.${filled.format}`, bytes: filled.bytes, terisi: rs.length });
  }
  return out;
}

/** Ringkasan teks tanpa kunci dan tanpa isi chat (aman dicetak ke terminal/laporan). */
export function renderSummary(aggs: readonly ModelAggregate[]): string {
  const L: string[] = [];
  for (const a of aggs) {
    L.push(`Model ${a.model}: selesai ${a.selesai}/${a.soalDiharapkan} (ulangan ${a.ulangan.join(",") || "-"})`);
    L.push(`  aksi: ${Object.entries(a.aksi).map(([k, v]) => `${k}=${v}`).join(" ") || "-"}`);
    L.push(`  tag: ${Object.entries(a.tag).map(([k, v]) => `${k}=${v}`).join(" ") || "-"}`);
    L.push(`  indikator fabrikasi (jawaban ditandai): ${a.fabrikasi.jawabanDitandai} (tautan ${a.fabrikasi.tautan}, harga ${a.fabrikasi.harga}, tanggal ${a.fabrikasi.tanggal})`);
    L.push(`  kestabilan antar ulangan: ${a.kestabilan.soalStabil}/${a.kestabilan.soalLengkap}${a.kestabilan.persen === null ? "" : ` (${a.kestabilan.persen}%)`}`);
    L.push(`  biaya diketahui USD ${a.biaya.knownUsd}; panggilan tanpa biaya terbaca ${a.biaya.panggilanTanpaBiaya}; token ${a.token.prompt}+${a.token.completion}; latensi rata-rata ${a.latensiRataMs ?? "-"} ms`);
  }
  return L.join("\n");
}

export { aggregateByModel };
