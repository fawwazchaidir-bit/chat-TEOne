/**
 * Probe provider AI — dijalankan OPERATOR di staging setelah kunci API dimasukkan ke secret store (bukan ke chat/repository) dan host penyedia
 * masuk allowlist jaringan (lihat docs/tahap-4/runbook-openrouter.md):
 *   npm run ai:probe
 * Mengirim SATU permintaan kecil (maks. 16 token) ke provider terpilih (AI_PROVIDER) dan menampilkan: lingkungan, provider, apakah endpoint NYATA, model yang diminta
 * dan yang benar-benar menjawab, token, biaya (atau "belum diketahui"), latensi, kategori galat. Menulis satu baris `ai_runs` (purpose=probe). Keluaran TIDAK memuat
 * kunci. Kode keluar ≠ 0 bila gagal. Hasil berstatus "nyata" HANYA bila endpoint = host resmi penyedia (ditentukan adapter).
 */
import { closeDb } from "../src/db/client";
import { getEnv } from "../src/lib/env";
import { ERROR_LABEL, getOpenRouterConfig, getProvider, isRealOpenRouterEndpoint, resolveModel, runCompletion } from "../src/modules/ai-agents";

async function main() {
  const env = getEnv();
  const provider = getProvider();
  const real = provider.name === "openrouter" && isRealOpenRouterEndpoint(getOpenRouterConfig());
  const model = resolveModel(null);
  console.log(`Lingkungan: ${env.APP_ENV} · provider: ${provider.name} · endpoint: ${real ? "OPENROUTER ASLI" : "MOCK/BUKAN OPENROUTER (hasil = SIMULASI)"} · model diminta: ${model}`);
  const cfg = getOpenRouterConfig();
  console.log(`Kunci API penyedia: ${cfg.apiKey ? "terisi" : "KOSONG"} · data_collection: ${cfg.dataCollection}`);
  const { runId, result } = await runCompletion({ purpose: "probe", provider, request: { model, maxTokens: 16, temperature: 0, messages: [{ role: "user", content: "Balas hanya dengan satu kata: OK" }] } });
  console.log(`ai_runs: ${runId ?? "(tidak tercatat)"}`);
  if (!result.ok) {
    console.log(`✘ GAGAL — ${result.category} (${ERROR_LABEL[result.category]}) · HTTP ${result.httpStatus ?? "-"} · ${result.detail}`);
    process.exitCode = 1;
    return;
  }
  const u = result.usage;
  console.log(`✔ BERHASIL — model yang menjawab: ${result.servedModel ?? "(tidak dilaporkan)"} · penyedia: ${result.servedProvider ?? "(tidak dilaporkan)"} · latensi ${result.latencyMs} ms`);
  console.log(`  token: prompt ${u.promptTokens ?? "?"} · jawaban ${u.completionTokens ?? "?"} · total ${u.totalTokens ?? "?"} · biaya USD ${u.costUsd === null ? "belum diketahui (penyedia tidak melaporkan)" : u.costUsd.toFixed(6)}`);
  console.log(real ? "  Ini bukti NYATA bahwa kunci, model, dan format permintaan/respons dapat dipakai. Periksa juga pengaturan akun (data pelatihan/logging mati, batas kredit)." : "  Ini SIMULASI — bukan bukti koneksi ke OpenRouter.");
}
main().catch((e) => { console.error("Gagal menjalankan probe:", (e as Error).name); process.exit(1); }).finally(closeDb);
