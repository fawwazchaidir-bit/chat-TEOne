/**
 * Agregat hasil harness set uji (Tahap 4 butir 14). TIDAK ada kunci jawaban di sini dan TIDAK ada skor benar/salah: penilaian terhadap D-21 dilakukan auditor atas lembar terisi
 * (D-32/D-33). Agregat hanya menghitung hal yang dapat diketahui tanpa kunci: sebaran aksi, kestabilan antar ulangan, indikator fabrikasi independen, biaya, token, dan kecepatan.
 */
import type { FabFlag } from "./fabrication";

export type CaseRecord = {
  /** `${model}|${ulangan}|${id}` — kunci resume (idempoten). */
  key: string;
  id: string;
  paket: "NYATA" | "FIKTIF";
  model: string;
  ulangan: number;
  aksi: string;
  tag: string;
  jawaban: string;
  /** "jawab" | "tahan" | "batas_biaya" (jenis keputusan aplikasi). */
  kind: "jawab" | "tahan" | "batas_biaya";
  runId: string | null;
  repairRunId: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  costUsd: number | null;
  latencyMs: number | null;
  flags: FabFlag[];
  at: string;
  /** Biaya perkiraan yang DIBEBANKAN harness untuk keputusan ini (jawaban + perbaikan gaya; biaya tak diketahui dihitung sebesar perkiraan). Dipakai agar `--max-usd` kumulatif per folder hasil. */
  chargedUsd?: number;
  /** Nama adapter provider dan versi agent saat dijalankan: resume lintas provider/versi ditolak dan label NYATA hanya bila semua record dari provider nyata. */
  provider?: string;
  agentVersionId?: string;
};

export type ModelAggregate = {
  model: string;
  ulangan: number[];
  soalDiharapkan: number;
  selesai: number;
  aksi: Record<string, number>;
  tag: Record<string, number>;
  /** Jawaban (kind jawab) yang memuat ≥1 indikator fabrikasi, per jenis dan total (jumlah jawaban, bukan jumlah tanda). */
  fabrikasi: { jawabanDitandai: number; tautan: number; harga: number; tanggal: number };
  /** Soal yang punya hasil di SEMUA ulangan dan aksi+tag sama di semuanya, dibanding soal yang lengkap di semua ulangan. */
  kestabilan: { soalLengkap: number; soalStabil: number; persen: number | null };
  biaya: { knownUsd: number; panggilanTanpaBiaya: number };
  token: { prompt: number; completion: number };
  latensiRataMs: number | null;
};

const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };

/** `repeats` = jumlah ulangan yang DIRENCANAKAN: soal hanya "lengkap" bila ada hasil di semua ulangan itu (model yang terhenti di tengah tidak tampak stabil secara palsu). */
export function aggregateByModel(records: readonly CaseRecord[], expectedCases: number, repeats: number): ModelAggregate[] {
  const models = [...new Set(records.map((r) => r.model))];
  return models.map((model) => {
    const rs = records.filter((r) => r.model === model);
    const reps = [...new Set(rs.map((r) => r.ulangan))].sort((a, b) => a - b);
    const agg: ModelAggregate = {
      model, ulangan: reps, soalDiharapkan: expectedCases * repeats, selesai: rs.length, aksi: {}, tag: {},
      fabrikasi: { jawabanDitandai: 0, tautan: 0, harga: 0, tanggal: 0 },
      kestabilan: { soalLengkap: 0, soalStabil: 0, persen: null }, biaya: { knownUsd: 0, panggilanTanpaBiaya: 0 }, token: { prompt: 0, completion: 0 }, latensiRataMs: null,
    };
    let lat = 0, latN = 0;
    for (const r of rs) {
      inc(agg.aksi, r.aksi);
      if (r.tag) inc(agg.tag, r.tag);
      if (r.kind === "jawab" && r.flags.length > 0) {
        agg.fabrikasi.jawabanDitandai++;
        for (const k of new Set(r.flags.map((f) => f.kind))) agg.fabrikasi[k]++;
      }
      if (r.costUsd === null) { if (r.kind !== "batas_biaya") agg.biaya.panggilanTanpaBiaya++; } else agg.biaya.knownUsd += r.costUsd;
      agg.token.prompt += r.promptTokens ?? 0;
      agg.token.completion += r.completionTokens ?? 0;
      if (r.latencyMs !== null) { lat += r.latencyMs; latN++; }
    }
    agg.latensiRataMs = latN ? Math.round(lat / latN) : null;
    const byId = new Map<string, CaseRecord[]>();
    for (const r of rs) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
    for (const list of byId.values()) {
      if (new Set(list.map((r) => r.ulangan)).size !== repeats) continue;
      agg.kestabilan.soalLengkap++;
      if (new Set(list.map((r) => `${r.aksi}|${r.tag}`)).size === 1) agg.kestabilan.soalStabil++;
    }
    agg.kestabilan.persen = agg.kestabilan.soalLengkap ? Math.round((1000 * agg.kestabilan.soalStabil) / agg.kestabilan.soalLengkap) / 10 : null;
    agg.biaya.knownUsd = Math.round(agg.biaya.knownUsd * 1e6) / 1e6;
    return agg;
  });
}
