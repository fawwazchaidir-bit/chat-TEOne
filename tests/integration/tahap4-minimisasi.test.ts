/**
 * @tahap-4 Minimisasi data di jalur nyata `runCompletion` (butir 9): yang diterima PROVIDER sudah disamarkan, hitungan tercatat di `ai_runs.redactions`,
 * catatan tidak menyimpan isi, dan kolom itu tidak dapat diubah setelah dicatat (TE030). Provider = penangkap tiruan (tanpa jaringan). Data SINTETIS.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { runCompletion, type AiProvider, type CompletionRequest } from "@/modules/ai-agents";
import { ownerQuery, resetDb } from "../helpers/db";

afterAll(closeDb);
const prev = { ...process.env };
beforeEach(async () => { await resetDb(); });
afterEach(() => { process.env = { ...prev }; resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const capture = () => {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = { name: "mock", complete: async (r) => { seen.push(r); return { ok: true, text: "OK", finishReason: "stop", servedModel: null, servedProvider: null, requestRef: null, usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 }; } };
  return { seen, provider };
};
const req = (messages: CompletionRequest["messages"]): CompletionRequest => ({ model: "anthropic/claude-haiku-5-5", maxTokens: 16, messages });

describe("@tahap-4 minimisasi data di runCompletion", () => {
  it("provider menerima teks tersamar (telepon, email, alamat, identitas); system utuh; hitungan tercatat; isi asli tidak ada di baris ai_runs", async () => {
    const { seen, provider } = capture();
    const raw = "Saya Ani, 0812-3456-7890, ani@contoh.test, NIK 3201234567890001, alamat saya: Jl. Melati No. 3 Bandung"; // alamat berlabel menyamarkan sampai akhir baris → diletakkan terakhir // guard-operational:allow-g3 — nomor karangan uji penyamaran
    const { runId } = await runCompletion({ purpose: "simulasi", provider, request: req([{ role: "system", content: "Instruksi CONTOH" }, { role: "user", content: raw }]) });
    expect(seen).toHaveLength(1);
    const sent = JSON.stringify(seen[0]);
    expect(sent).not.toMatch(/0812|ani@contoh|Melati|3201234567890001/);
    expect(seen[0]!.messages[0]!.content).toBe("Instruksi CONTOH");
    expect(seen[0]!.messages[1]!.content).toContain("[NOMOR_TELEPON]");
    const row = (await q("select * from ai_runs where id = $1", [runId]))[0];
    expect(row.redactions).toEqual({ telepon: 1, email: 1, alamat: 1, identitas: 1, turnDipangkas: 0, pesanDipotong: 0 });
    expect(row.prompt_chars).toBe(seen[0]!.messages.reduce((n, m) => n + m.content.length, 0)); // yang BENAR-BENAR dikirim
    expect(JSON.stringify(row)).not.toMatch(/0812|ani@contoh|Melati|3201234567890001/);
  });

  it("riwayat dipangkas ke AI_MAX_CONTEXT_TURNS pesan non-sistem terakhir; pesan yang dipangkas (beserta datanya) tidak pernah sampai ke provider", async () => {
    process.env.AI_MAX_CONTEXT_TURNS = "3"; resetEnvCacheForTests();
    const { seen, provider } = capture();
    const msgs: CompletionRequest["messages"] = [{ role: "system", content: "S" }, { role: "user", content: "no lama 0811-1111-1111" }]; // guard-operational:allow-g3 — nomor karangan uji penyamaran
    for (let i = 1; i <= 4; i++) msgs.push({ role: "user", content: `isi ${i}` });
    const { runId } = await runCompletion({ purpose: "simulasi", provider, request: req(msgs) });
    expect(seen[0]!.messages.map((m) => m.content)).toEqual(["S", "isi 2", "isi 3", "isi 4"]);
    expect(JSON.stringify(seen[0])).not.toContain("0811");
    expect((await q("select redactions from ai_runs where id = $1", [runId]))[0].redactions).toEqual({ telepon: 0, email: 0, alamat: 0, identitas: 0, turnDipangkas: 2, pesanDipotong: 0 });
  });

  it("tanpa data pribadi: hitungan nol, teks tidak berubah", async () => {
    const { seen, provider } = capture();
    const { runId } = await runCompletion({ purpose: "probe", provider, request: req([{ role: "user", content: "Apakah kelas ini ada sertifikat BNSP? Harga Rp 1.500.000?" }]) });
    expect(seen[0]!.messages[0]!.content).toBe("Apakah kelas ini ada sertifikat BNSP? Harga Rp 1.500.000?");
    expect((await q("select redactions from ai_runs where id = $1", [runId]))[0].redactions).toEqual({ telepon: 0, email: 0, alamat: 0, identitas: 0, turnDipangkas: 0, pesanDipotong: 0 });
  });

  it("kolom redactions tidak dapat diubah saat baris diselesaikan (TE030) dan baris lama (sebelum 0012) bernilai {}", async () => {
    const id = (await q("insert into ai_runs(purpose,environment,provider,requested_model,redactions) values('probe','test','mock','m','{\"telepon\":1}') returning id"))[0].id as string;
    let code: string | undefined;
    try { await ownerQuery("update ai_runs set status='ok', finished_at=now(), redactions='{}' where id=$1", [id]); } catch (e) { code = (e as { code?: string }).code; }
    expect(code).toBe("TE030");
    const old = (await q("insert into ai_runs(purpose,environment,provider,requested_model) values('probe','test','mock','m') returning redactions"))[0];
    expect(old.redactions).toEqual({});
  });
});
