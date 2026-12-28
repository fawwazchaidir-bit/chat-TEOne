/**
 * @tahap-6 P108-4 (audit PR #108; ADR-0047 §3b; regresi D-51, ADR-0038) — pesan TOMBOL (balasan cepat template / balasan interaktif) tetap diperlakukan sebagai kiriman non-teks oleh AI, walau `messages.body`
 * kini berisi teks tombol (untuk deteksi opt-out follow-up): job pemicu dibuat seperti sebelumnya, KODE meneruskannya ke tim sebagai `lampiran`, model dipanggil 0 kali, tidak ada pemakaian provider.
 * Jalur nyata: webhook → antrean → ingest → outbox → `createAiReplyJob` → `runAutomationJob`, dengan agent TERBIT yang ditempatkan di channel (`world()` dari tests/helpers/ai-world.ts; pola sama dengan
 * tests/integration/tahap4-g4i-01-02-pesan-tak-hilang.test.ts). Model = provider TIRUAN; Meta = mock Graph lokal; hasil = TERBUKTI SIMULASI setelah dijalankan (bukan model/Meta nyata).
 *
 * Yang SENGAJA tidak diubah oleh P108-4 dan hanya dikunci di sini: pelanggan yang menekan tombol "Stop" pada percakapan ber-AI tetap memicu perilaku D-51 untuk kiriman non-teks (teruskan ke tim + pengantar
 * resmi, AI Off 'eskalasi') — itu perilaku Tahap 4 yang sudah ada, bukan akibat perbaikan opt-out; opt-out follow-up (hook) dan klasifikasi AI (D-51) berjalan terpisah dan tidak saling mengubah.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { world } from "../helpers/ai-world";
import { PHONE_ADM, convId, drain } from "../helpers/inbox";
import { CUSTOMER, WABA, envelope, messagesChange, postWebhook, secAgo } from "../helpers/whatsapp";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(() => { resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const jawab = (teks: string) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult | Promise<CompletionResult>) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const run = (jobId: string, provider: AiProvider) => runAutomationJob(jobId, { provider });
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
const aiState = async (conv: string) => (await q("select ai_status, ai_off_reason from conversations where id=$1", [conv]))[0]!;
const escalationsOf = (conv: string) => q("select reason, job_id from ai_escalations where conversation_id=$1 order by created_at", [conv]);

/** Pesan pelanggan jenis apa pun (payload mentah Meta). Mengembalikan id pesan penyedia dan id job pemicu (bila ada). */
async function rawInbound(m: Record<string, unknown>) {
  const id = `wamid.uji.tombol-d51.${Math.random().toString(36).slice(2, 12)}`;
  const r = await postWebhook(envelope([messagesChange({ phoneId: PHONE_ADM, messages: [{ from: CUSTOMER, timestamp: secAgo(5), ...m, id }], contacts: [{ wa_id: CUSTOMER, profile: { name: "Peserta Uji" } }] })], WABA));
  expect(r.status, `webhook ditolak: ${r.text}`).toBe(200);
  await drain();
  const job = (await q("select j.id from automation_jobs j join messages m on m.id = j.trigger_message_id where m.provider_message_id=$1 and j.kind='ai_reply'", [id]))[0]?.id as string | undefined;
  return { id, job };
}

const TOMBOL: [string, string, string, Record<string, unknown>][] = [
  // [label, raw_type, teks tombol, pesan mentah]
  ["tombol balasan cepat template 'Stop' (button)", "button", "Stop", { type: "button", button: { payload: "Stop", text: "Stop" } }],
  ["balasan tombol interaktif 'Berhenti' (button_reply)", "interactive", "Berhenti", { type: "interactive", interactive: { type: "button_reply", button_reply: { id: "tombol-uji-1", title: "Berhenti" } } }],
  ["balasan daftar interaktif 'Daftar sekarang' (list_reply)", "interactive", "Daftar sekarang", { type: "interactive", interactive: { type: "list_reply", list_reply: { id: "baris-uji-1", title: "Daftar sekarang", description: "Deskripsi baris. (CONTOH)" } } }],
];

describe("@tahap-6 P108-4 regresi D-51: pesan tombol dengan teks tersimpan TETAP lampiran — model dipanggil 0 kali, KODE meneruskan ke tim", () => {
  for (const [label, rawType, title, message] of TOMBOL) {
    it(`${label} ⇒ tersimpan unsupported/${rawType} dengan body '${title}'; job pemicu dibuat; job ditahan alasan 'lampiran'; model 0 panggilan; 0 pemakaian provider; eskalasi 'lampiran'; tidak pernah dijawab sebagai teks`, async () => {
      const x = await world();
      const { id, job } = await rawInbound(message);
      expect(await q("select type, raw_type, body from messages where provider_message_id = $1", [id]), "tersimpan: type tidak berubah, teks tombol di body").toEqual([{ type: "unsupported", raw_type: rawType, body: title }]);
      expect(job, "job pemicu dibuat (sama seperti sebelum teks tombol disimpan)").toBeTruthy();
      const conv = await convId(x.w.chA.id);

      const p = prov(() => jawab("TIDAK BOLEH dipanggil"));
      await fast(job!);
      expect(await run(job!, p.provider)).toMatchObject({ status: "ditahan", reason: "lampiran" });
      expect(p.seen, "model dipanggil 0 kali").toHaveLength(0);
      expect(await escalationsOf(conv)).toMatchObject([{ reason: "lampiran", job_id: job }]);
      expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
      expect((await q("select count(*)::int n from ai_runs"))[0]!.n, "0 pemakaian provider tercatat").toBe(0);
      const sent = mock.sends().filter((s) => (s.json as { type?: string }).type !== "template");
      expect(sent, "hanya pengantar resmi eskalasi yang terkirim (bukan jawaban model)").toHaveLength(1);
      expect((sent[0]!.json as { text?: { body?: string } }).text?.body, "pengantar resmi D-51, bukan teks tombol/jawaban").toBe("Terima kasih, Bapak/Ibu 🙏 Kiriman Bapak/Ibu kami teruskan ke tim Tim Admisi (CONTOH) untuk dicek.");
    });
  }
});
