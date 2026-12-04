/**
 * Kelayakan pesan untuk diproses otomatisasi (kontrak inti #4; AGENTS.md §8: ragu → jangan proses). Fungsi MURNI (`now` = parameter).
 * Hanya pesan pelanggan LANGSUNG yang waktunya TERBUKTI dan SETELAH batas aktivasi ulang yang layak. Pesan lama, history, duplikat,
 * dan event terlambat sebelum batas TIDAK layak. Waktu tak terbukti saat AI Aktif ⇒ `review` (ditandai untuk ditinjau, tidak diproses).
 */
import { automationEligible } from "./events";

export type EligibilityInput = {
  aiStatus: string;
  aiBoundaryAt: Date | null;
  message: { source: string; direction: string; isHistory: boolean; providerTs: Date | null };
  /** Waktu server saat pemeriksaan. Pemanggil di pembuatan job dan titik komit WAJIB mengirimnya (ADR-0029); bawaan hanya untuk kenyamanan uji murni. */
  now?: Date;
};
export type EligibilityResult =
  | { eligible: true }
  | { eligible: false; reason: "ai_off" | "bukan_pesan_pelanggan" | "history" | "waktu_tidak_terbukti" | "sebelum_batas" | "terlalu_lama"; review: boolean };

const SKEW_MS = 5 * 60_000;

export function evaluateEligibility(i: EligibilityInput): EligibilityResult {
  const now = i.now ?? new Date();
  if (i.message.isHistory || i.message.source === "history") return { eligible: false, reason: "history", review: false };
  if (i.message.direction !== "masuk" || i.message.source !== "pelanggan") return { eligible: false, reason: "bukan_pesan_pelanggan", review: false };
  if (i.aiStatus !== "aktif") return { eligible: false, reason: "ai_off", review: false };
  const ts = i.message.providerTs;
  if (!ts || Number.isNaN(ts.getTime()) || ts.getTime() > now.getTime() + SKEW_MS) return { eligible: false, reason: "waktu_tidak_terbukti", review: true };
  if (i.aiBoundaryAt && ts.getTime() <= i.aiBoundaryAt.getTime()) return { eligible: false, reason: "sebelum_batas", review: false };
  // ADR-0029 (G3I-06; D-26): umur pesan dinilai ULANG terhadap `now` di setiap titik pembuatan job dan titik komit, bukan hanya saat ingest.
  // Aturan yang sama dengan ingest (`automationEligible`, diukur dari waktu provider): tepat batas masih layak; lewat batas → tinjau, tidak dikirim.
  if (!automationEligible(ts, now)) return { eligible: false, reason: "terlalu_lama", review: true };
  return { eligible: true };
}
