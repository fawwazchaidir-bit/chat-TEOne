/** Kontrak adapter provider AI (ADR-0018). Hanya berkas di folder ini yang boleh tahu cara berbicara dengan penyedia; modul lain memakai `runCompletion`. */
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export type CompletionRequest = { model: string; messages: ChatMessage[]; maxTokens: number; temperature?: number };

/** `null` = BELUM DIKETAHUI (penyedia tidak melaporkannya) — bukan nol. */
export type Usage = { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null; costUsd: number | null };

/** Kategori galat yang disimpan di `ai_runs.error_category` (CHECK di DB). `anggaran` dicadangkan untuk penjaga biaya (butir 8); adapter tidak menghasilkannya. */
export const PROVIDER_ERRORS = ["konfigurasi", "pencatatan", "autentikasi", "kredit_habis", "rate_limit", "timeout", "jaringan", "server", "permintaan_ditolak", "respons_tidak_valid", "tanpa_isi", "anggaran", "galat_internal"] as const;
export type ProviderErrorCategory = (typeof PROVIDER_ERRORS)[number];

export type CompletionResult =
  | { ok: true; text: string; finishReason: string | null; servedModel: string | null; servedProvider: string | null; requestRef: string | null; usage: Usage; httpStatus: number; latencyMs: number }
  | { ok: false; category: ProviderErrorCategory; httpStatus: number | null; /** Singkat, tanpa rahasia, tanpa isi prompt. */ detail: string; latencyMs: number };

export interface AiProvider {
  readonly name: "openrouter" | "mock";
  /** TIDAK PERNAH melempar: semua kegagalan menjadi `{ ok:false }`. TIDAK ada percobaan ulang di sini (pemanggil memutuskan). */
  complete(req: CompletionRequest): Promise<CompletionResult>;
}

export const ERROR_LABEL: Record<ProviderErrorCategory, string> = {
  konfigurasi: "Konfigurasi provider AI belum lengkap",
  pencatatan: "Gagal mencatat pemakaian; panggilan tidak dilakukan",
  autentikasi: "Kunci API ditolak",
  kredit_habis: "Kredit akun penyedia habis",
  rate_limit: "Batas kecepatan penyedia tercapai",
  timeout: "Waktu tunggu habis",
  jaringan: "Gangguan jaringan ke penyedia",
  server: "Gangguan di sisi penyedia",
  permintaan_ditolak: "Permintaan ditolak penyedia (model/parameter tidak sah)",
  respons_tidak_valid: "Respons penyedia tidak dapat dibaca",
  tanpa_isi: "Penyedia tidak mengembalikan jawaban",
  anggaran: "Batas biaya tercapai",
  galat_internal: "Galat internal",
};
