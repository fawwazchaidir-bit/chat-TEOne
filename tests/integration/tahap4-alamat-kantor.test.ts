/**
 * @tahap-4 Alamat kantor resmi disisipkan KODE (ADR-0030). Model TIDAK menulis/menerima alamat: ia hanya memilih `sertakan_alamat`.
 * Provider = TIRUAN; alamat SINTETIS. Hasil = TERBUKTI SIMULASI. Penjaga `data_pribadi` terhadap teks model TIDAK dilonggarkan.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { agentConfigV1, createMockProvider, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { buildContextFromTurns, loadAgentRuntime } from "@/modules/automation/ai-context";
import { decideReply } from "@/modules/automation/ai-decide";
import { ownerQuery, resetDb } from "../helpers/db";
import { AGENT_CONFIG, world } from "../helpers/ai-world";

const prev = { ...process.env };
afterAll(async () => { process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); resetEnvCacheForTests(); });

const NOW = new Date("2026-12-03T03:00:00.000Z");
const ALAMAT = "Gedung Contoh, Jl. Mawar Fiktif 9, Kecamatan Contoh, Kota Contoh";
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 11, completionTokens: 7, totalTokens: 18, costUsd: 0 }, httpStatus: 200, latencyMs: 5 });
const out = (o: Record<string, unknown>) => ok(JSON.stringify({ keputusan: "jawab", program: null, kode_batch: null, sertakan_tautan: false, ...o }));
function prov(respond: () => CompletionResult) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(); });
  return { provider, seen };
}
async function run(alamatKantor: string | undefined, respond: () => CompletionResult) {
  const x = await world(async (a, team) => { await ownerQuery("update ai_agent_versions set config=$2 where id=$1", [a.versionId, JSON.stringify(AGENT_CONFIG(team, alamatKantor === undefined ? {} : { alamatKantor }))]); });
  const rt = await loadAgentRuntime(x.agent.id, { target: "terbit", anyAgentStatus: true });
  const ctx = await buildContextFromTurns(rt!, [{ role: "user", content: "Kantornya di mana ya?" }], NOW);
  const p = prov(respond);
  const d = await decideReply({ rt: rt!, ctx, provider: p.provider, now: NOW, purpose: "set_uji" });
  return { d, seen: p.seen };
}
const allText = (r: CompletionRequest) => JSON.stringify(r.messages);

describe("@tahap-4 alamat kantor resmi disisipkan kode (ADR-0030)", () => {
  it("alamat terkonfigurasi + model memilih sertakan_alamat ⇒ teks akhir = kalimat model + alamat persis dari konfigurasi", async () => {
    const { d } = await run(ALAMAT, () => out({ teks: "Baik Bapak/Ibu, berikut alamat kantor kami.", sertakan_alamat: true }));
    expect(d.kind).toBe("jawab");
    if (d.kind === "jawab") expect(d.text).toBe(`Baik Bapak/Ibu, berikut alamat kantor kami.\nAlamat kantor: ${ALAMAT}`);
  });

  it("alamat TIDAK dikirim ke model (bukan di prompt sistem, bukan di sumber), tetapi model diberi tahu opsi sertakan_alamat", async () => {
    const { seen } = await run(ALAMAT, () => out({ teks: "Baik Bapak/Ibu, berikut alamat kantor kami.", sertakan_alamat: true }));
    expect(seen).toHaveLength(1);
    expect(allText(seen[0]!)).not.toContain("Mawar Fiktif");
    expect(allText(seen[0]!)).toContain("sertakan_alamat");
  });

  it("tanpa alamat terkonfigurasi: prompt TIDAK menawarkan sertakan_alamat, dan model yang tetap memintanya ⇒ ditahan (alamat:belum_diatur), tidak ada teks terkirim", async () => {
    const { d, seen } = await run(undefined, () => out({ teks: "Baik Bapak/Ibu, berikut alamat kantor kami.", sertakan_alamat: true }));
    expect(allText(seen[0]!)).not.toContain("sertakan_alamat");
    expect(d.kind).toBe("tahan");
    if (d.kind === "tahan") expect(d.reason).toBe("alamat:belum_diatur");
  });

  it("model menulis alamat SENDIRI di teks ⇒ tetap ditolak penjaga data_pribadi (penjaga tidak dilonggarkan), meski alamat terkonfigurasi", async () => {
    const { d } = await run(ALAMAT, () => out({ teks: "Kantor kami di Jl. Mawar Fiktif 9, Kecamatan Contoh.", sertakan_alamat: false }));
    expect(d.kind).toBe("tahan");
    if (d.kind === "tahan") expect(d.reason).toBe("validasi:data_pribadi");
  });

  it("tanpa sertakan_alamat, alamat tidak pernah ditambahkan walau terkonfigurasi", async () => {
    const { d } = await run(ALAMAT, () => out({ teks: "Baik Bapak/Ibu, ada yang bisa kami bantu?" }));
    expect(d.kind).toBe("jawab");
    if (d.kind === "jawab") expect(d.text).not.toContain("Alamat kantor");
  });

  it("skema konfigurasi: alamat dengan URL, email, nominal Rp, atau baris baru ditolak; alamat biasa dan kosong sah", () => {
    const base = { skema: "agent-v1" as const };
    expect(agentConfigV1.safeParse({ ...base, alamatKantor: ALAMAT }).success).toBe(true);
    expect(agentConfigV1.safeParse(base).success).toBe(true);
    for (const bad of ["Jl. A 1 https://contoh.invalid", "Jl. A 1 www.contoh.invalid", "kantor@contoh.invalid", "Jl. A 1 Rp 100", "Jl. A 1\nLantai 2", "x".repeat(301)]) {
      expect(agentConfigV1.safeParse({ ...base, alamatKantor: bad }).success, bad).toBe(false);
    }
  });
});
