/** Antarmuka adapter provider AI (ADR-0018). Modul lain HANYA memakai `runCompletion`/`resolveModel`/`getProvider`; tidak pernah memanggil penyedia langsung. */
import { getEnv, MODEL_ID_RE } from "@/lib/env";
import { createMockProvider } from "./mock";
import { createOpenRouterProvider } from "./openrouter";
import type { AiProvider } from "./types";

export { createMockProvider } from "./mock";
export { categorizeHttp, createOpenRouterProvider, describeServingProvider, getProviderInfo, assertSafeBaseUrl } from "./openrouter";
export type { ProviderInfo, ServingProvider } from "./openrouter";
export { runCompletion, summarizeRuns } from "./runner";
export type { RunInput, RunOutcome, RunSummary, SourceVersionRef } from "./runner";
export { ERROR_LABEL, PROVIDER_ERRORS } from "./types";
export type { AiProvider, ChatMessage, CompletionRequest, CompletionResult, ProviderErrorCategory, Usage } from "./types";

/**
 * Pemilihan provider per lingkungan (konfigurasi, bukan kode). `mock` tidak diizinkan di production (gagal-tertutup: jangan pernah menjawab pelanggan nyata dengan tiruan);
 * di lingkungan lain `mock` adalah bawaan agar pengembangan/tes tidak memakai jaringan atau biaya.
 */
export function getProvider(): AiProvider {
  const e = getEnv();
  if (e.AI_PROVIDER === "openrouter") return createOpenRouterProvider();
  if (e.APP_ENV === "production") throw new Error("AI_PROVIDER=mock tidak diizinkan di production");
  return createMockProvider();
}

/** Model yang dipakai: konfigurasi agent (bila diisi dan sah) → bawaan lingkungan (`AI_DEFAULT_MODEL`). Tidak ada nama model di kode selain bawaan skema env. */
export function resolveModel(agentModel?: string | null): string {
  const m = agentModel?.trim();
  if (m && m.length <= 120 && MODEL_ID_RE.test(m)) return m;
  return getEnv().AI_DEFAULT_MODEL;
}
