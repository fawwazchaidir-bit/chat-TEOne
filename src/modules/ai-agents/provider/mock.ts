import type { AiProvider, CompletionRequest, CompletionResult } from "./types";

/**
 * Provider tiruan (tanpa jaringan) untuk semua tes dan pengembangan. Deterministik; biaya dilaporkan 0 dan model/penyedia yang menjawab ditandai `mock`.
 * `respond` memungkinkan tes menyuntikkan jawaban/galat tertentu.
 */
export function createMockProvider(respond?: (req: CompletionRequest) => CompletionResult | Promise<CompletionResult>): AiProvider {
  return {
    name: "mock",
    async complete(req) {
      if (respond) return respond(req);
      const prompt = req.messages.reduce((n, m) => n + m.content.length, 0);
      const text = "[MOCK] jawaban simulasi";
      const pt = Math.ceil(prompt / 4), ct = Math.ceil(text.length / 4);
      return { ok: true, text, finishReason: "stop", servedModel: `mock/${req.model}`.slice(0, 160), servedProvider: "mock", requestRef: "mock-run", usage: { promptTokens: pt, completionTokens: ct, totalTokens: pt + ct, costUsd: 0 }, httpStatus: 200, latencyMs: 0 };
    },
  };
}
