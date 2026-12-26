/**
 * @tahap-4 G4I-05 (ADR-0042, bagian "Tinjauan multi-agen 25 Des 2026"; BUKAN audit independen): pengujian perbaikan temuan tinjauan lewat PIPELINE NYATA (subscriber → job → `runAutomationJob` → eskalasi),
 * mesin keputusan set uji (`decideReply` purpose `set_uji` + pemetaan jawaban), dan gerbang D-48. Model = provider TIRUAN, Meta = mock Graph lokal. Seluruh kalimat = KARANGAN sintetis. Hasil = TERBUKTI SIMULASI.
 *  - F4  pesan yang tidak layak (history / sebelum batas aktivasi ulang / terlalu lama, D-26) tidak dihitung sebagai "pesan yang sedang dijawab";
 *  - F5  eskalasi paksa KODE atas keputusan `jawab` dipetakan TAHAN_SISTEM (bukan ESKALASI) pada harness set uji;
 *  - F7  jumlah peserta yang sudah dihitung kode ikut ke ringkasan eskalasi paksa;
 *  - F3  "bisa gak daftar 12 orang?" tetap dieskalasi (partikel tanya bukan negasi); F1/F2/F8 positif palsu tetap dijawab biasa; gerbang D-48 tidak mengubah hal itu.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, ESCALATION_REASONS, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { CHELSEA_GERBANG } from "@/modules/ai-agents/service";
import { mapDecision } from "@/modules/ai-testset/answer-map";
import { runAutomationJob } from "@/modules/automation";
import { buildContextFromTurns, loadAgentRuntime } from "@/modules/automation/ai-context";
import { decideReply } from "@/modules/automation/ai-decide";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { convId, inbound } from "../helpers/inbox";
import { AGENT_CONFIG, world as buildWorld } from "../helpers/ai-world";
import { secAgo } from "../helpers/whatsapp";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(() => { resetEnvCacheForTests(); });

const TIM = "Tim Admisi (CONTOH)";
const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const INTRO_BODIES = new Set(ESCALATION_REASONS.map((r) => renderIntro(r, TIM)));
const bodyOf = (s: { json?: unknown }) => (s.json as { text?: { body: string } }).text?.body ?? "";
const allBodies = () => mock.sends().map(bodyOf);
const introBodies = () => allBodies().filter((b) => INTRO_BODIES.has(b));
const answerBodies = () => allBodies().filter((b) => !INTRO_BODIES.has(b));

const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const eskalasi = (alasan: string) => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan: "ringkasan uji sintetis" }));
const JAWAB_BIASA = "Pelatihan KPK-CONTOH berlangsung online melalui Zoom.";
const jawabBiasa = (teks = JAWAB_BIASA) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
/** Satu giliran: pesan pelanggan (waktu penyedia = `agoSec` detik lalu; bawaan 5 detik) → `beforeRun` (menyiapkan keadaan) → job dipercepat dan dijalankan dengan provider tiruan. */
async function turn(resp: (n: number, req: CompletionRequest) => CompletionResult, text: string, o: { agoSec?: number; beforeRun?: (conv: string) => Promise<unknown> } = {}) {
  await inbound({ text, ...(o.agoSec !== undefined ? { ts: secAgo(o.agoSec) } : {}) });
  const conv = await convId((await q("select id from channels order by created_at limit 1"))[0]!.id as string);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string;
  await o.beforeRun?.(conv);
  const p = prov((req, n) => resp(n, req));
  await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [job]);
  const r = await runAutomationJob(job, { provider: p.provider });
  return { conv, job, r, p };
}
const escRows = (conv: string) => q("select reason, summary, routed, intro_status from ai_escalations where conversation_id=$1 order by created_at", [conv]);
const heldAudit = async (job: string) => (await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [job]))[0]?.metadata as Record<string, unknown> | undefined;
const convRow = async (c: string) => (await q("select ai_status, ai_off_reason from conversations where id=$1", [c]))[0]!;
const userTurns = (req: CompletionRequest) => req.messages.filter((m) => m.role === "user").map((m) => m.content);

/** Baris riwayat/pesan lama pada percakapan: `history` = history sinkronisasi (tidak layak); selain itu pesan pelanggan langsung. Waktu terima 10 menit lalu (sebelum pesan langsung yang sedang dijawab). */
const insertEarlier = (conv: string, body: string, o: { history: boolean; providerAgo: string }) => ownerQuery(
  `insert into messages(conversation_id, channel_id, direction, source, type, body, is_history, provider_ts, received_at)
   select $1::uuid, channel_id, 'masuk', $2::text, 'text', $3::text, $4::boolean, now() - $5::interval, now() - interval '10 minutes' from conversations where id=$1::uuid`,
  [conv, o.history ? "history" : "pelanggan", body, o.history, o.providerAgo]);

describe("@tahap-4 G4I-05 tinjauan F4: pesan yang tidak layak tidak dihitung sebagai 'pesan yang sedang dijawab' (AGENTS §6.3: history tidak memicu otomatisasi)", () => {
  it("history pelanggan 'mau komplain' + pesan live netral + model `jawab` ⇒ dijawab biasa, 0 eskalasi; history tetap menjadi KONTEKS model; giliran yang dikirim ke provider hanya role+content", async () => {
    await buildWorld();
    const t = await turn(() => jawabBiasa(), "Jadwal KPK-CONTOH kapan?", { beforeRun: (conv) => insertEarlier(conv, "mau komplain", { history: true, providerAgo: "2 hours" }) });
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answerBodies()).toEqual([JAWAB_BIASA]);
    expect(introBodies()).toEqual([]);
    expect(await escRows(t.conv)).toEqual([]);
    expect(await convRow(t.conv)).toMatchObject({ ai_status: "aktif" });
    expect(userTurns(t.p.seen[0]!)).toEqual(["mau komplain", "Jadwal KPK-CONTOH kapan?"]); // history ikut sebagai konteks (bukan dibuang)
    for (const m of t.p.seen[0]!.messages) expect(Object.keys(m).sort(), m.content.slice(0, 20)).toEqual(["content", "role"]); // penanda `ineligible` tidak bocor ke provider
  });
  it("pembanding: pesan yang SAMA tetapi pesan pelanggan langsung (bukan history) yang belum dijawab ⇒ memang dieskalasi KODE (penanda bekerja pada pesan yang layak)", async () => {
    await buildWorld();
    const t = await turn(() => jawabBiasa(), "Jadwal KPK-CONTOH kapan?", { beforeRun: (conv) => insertEarlier(conv, "mau komplain", { history: false, providerAgo: "5 minutes" }) });
    expect(t.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:keluhan" });
    expect(await heldAudit(t.job)).toMatchObject({ alasanModel: "jawab", penandaEskalasi: ["komplain"] });
    expect(answerBodies()).toEqual([]);
  });
  it("pesan lebih tua dari batas D-26 (10 menit) 'mau komplain' + pesan live netral ⇒ tidak dihitung; dijawab biasa", async () => {
    await buildWorld();
    await inbound({ text: "mau komplain", ts: secAgo(11 * 60) }); // terlambat: ditandai tinjau, tidak membuat job
    const t = await turn(() => jawabBiasa(), "Jadwal KPK-CONTOH kapan?");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answerBodies()).toEqual([JAWAB_BIASA]);
    expect(await escRows(t.conv)).toEqual([]);
    expect(userTurns(t.p.seen[0]!)).toEqual(["mau komplain", "Jadwal KPK-CONTOH kapan?"]);
  });
  it("eskalasi TANPA pengantar (tim tujuan nonaktif ⇒ routed=false, 0 pesan) + AI diaktifkan kembali (batas aktivasi dicatat) + pesan netral ⇒ TIDAK dieskalasi ulang; dijawab biasa", async () => {
    const x = await buildWorld();
    const t1 = await turn(() => jawabBiasa(), "mau komplain", { agoSec: 120, beforeRun: () => ownerQuery("update teams set is_active=false where id=$1", [x.team]) });
    expect(t1.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:keluhan" });
    expect((await escRows(t1.conv))[0]).toMatchObject({ reason: "keluhan", routed: false, intro_status: "dilewati" });
    expect(mock.sends()).toHaveLength(0); // tanpa pengantar: tidak ada giliran assistant pemisah
    await ownerQuery("update teams set is_active=true where id=$1", [x.team]);
    await ownerQuery("update conversations set ai_status='aktif', ai_off_reason=null, ai_version = ai_version + 1, ai_boundary_at = now() - interval '60 seconds' where id=$1", [t1.conv]);
    const t2 = await turn(() => jawabBiasa(), "Jadwal KPK-CONTOH kapan?");
    expect(t2.r).toMatchObject({ status: "selesai" });
    expect(answerBodies()).toEqual([JAWAB_BIASA]);
    expect(await escRows(t1.conv)).toHaveLength(1); // hanya eskalasi pertama
    expect(userTurns(t2.p.seen[0]!)).toEqual(["mau komplain", "Jadwal KPK-CONTOH kapan?"]); // pesan lama tetap konteks
  });
  it("pembanding: batas aktivasi ulang SEBELUM pesan lama (pesan lama layak dan belum dijawab) ⇒ dieskalasi ulang (batas aktivasi, bukan data lain, yang menentukan)", async () => {
    const x = await buildWorld();
    const t1 = await turn(() => jawabBiasa(), "mau komplain", { agoSec: 120, beforeRun: () => ownerQuery("update teams set is_active=false where id=$1", [x.team]) });
    expect(t1.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:keluhan" });
    await ownerQuery("update teams set is_active=true where id=$1", [x.team]);
    await ownerQuery("update conversations set ai_status='aktif', ai_off_reason=null, ai_version = ai_version + 1, ai_boundary_at = now() - interval '300 seconds' where id=$1", [t1.conv]);
    const t2 = await turn(() => jawabBiasa(), "Jadwal KPK-CONTOH kapan?");
    expect(t2.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:keluhan" });
    expect(await escRows(t1.conv)).toHaveLength(2);
  });
});

describe("@tahap-4 G4I-05 tinjauan F5: harness set uji membedakan eskalasi pilihan MODEL dan eskalasi paksa KODE", () => {
  const NOW = new Date("2026-12-03T03:00:00.000Z");
  async function decideOn(text: string, respond: () => CompletionResult) {
    const x = await buildWorld();
    const rt = await loadAgentRuntime(x.agent.id, { target: "terbit", anyAgentStatus: true });
    expect(rt).toBeTruthy();
    const ctx = await buildContextFromTurns(rt!, [{ role: "user", content: text }], NOW);
    return decideReply({ rt: rt!, ctx, provider: prov(respond).provider, now: NOW, purpose: "set_uji" });
  }
  it("model memutuskan `jawab` + 'mau komplain' ⇒ keputusan tahan `eskalasi_model:keluhan` dengan alasanModel 'jawab' ⇒ dipetakan TAHAN_SISTEM (tag = alasan kode), BUKAN ESKALASI", async () => {
    const d = await decideOn("mau komplain", () => jawabBiasa());
    expect(d).toMatchObject({ kind: "tahan", reason: "eskalasi_model:keluhan", extra: { alasanModel: "jawab" } });
    expect(mapDecision(d)).toEqual({ jawaban: "[TIDAK ADA BALASAN KE PELANGGAN]", aksi: "TAHAN_SISTEM", tag: "keluhan" });
  });
  it("model SENDIRI memilih eskalasi (juga alasan lemah yang dinaikkan KODE) ⇒ tetap ESKALASI + alasan akhir", async () => {
    const a = await decideOn("mau komplain", () => eskalasi("default"));
    expect(a).toMatchObject({ kind: "tahan", reason: "eskalasi_model:keluhan", extra: { alasanModel: "default" } });
    expect(mapDecision(a)).toMatchObject({ aksi: "ESKALASI", tag: "keluhan" });
    await resetDb(); mock.reset();
    const b = await decideOn("Apakah ada batch baru bulan depan?", () => eskalasi("waitlist"));
    expect(mapDecision(b)).toMatchObject({ aksi: "ESKALASI", tag: "waitlist" });
  });
  it("model menjawab pertanyaan netral ⇒ JAWAB (tidak berubah)", async () => {
    const d = await decideOn("Apakah pelatihan KPK-CONTOH online?", () => jawabBiasa());
    expect(mapDecision(d)).toMatchObject({ aksi: "JAWAB", tag: "" });
  });
});

describe("@tahap-4 G4I-05 tinjauan F7: fakta yang sudah dihitung kode ikut ke ringkasan eskalasi paksa", () => {
  it("'mau daftar 12 orang dari koperasi' + model `jawab` ⇒ ringkasan memuat Jumlah peserta '12'; data yang tidak dihitung kode tetap 'belum diberikan' (batas jujur ADR-0042 §6)", async () => {
    await buildWorld();
    const t = await turn(() => jawabBiasa(), "mau daftar 12 orang dari koperasi");
    expect(t.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:lead_b2b" });
    const [e] = await escRows(t.conv);
    expect(e!.summary).toMatchObject({ fields: { jumlahPeserta: "12", organisasi: "belum diberikan", kota: "belum diberikan" }, tag: "belum diberikan", prioritas: "belum diberikan" });
    expect(JSON.stringify(await q("select metadata from audit_log where object_id=$1 or object_id=$2", [t.conv, t.job]))).not.toMatch(/koperasi/); // ringkasan hanya di ai_escalations, bukan audit
  });
  it("tanpa jumlah (rombongan/keluhan) ⇒ Jumlah peserta tetap 'belum diberikan'", async () => {
    await buildWorld();
    const t = await turn(() => jawabBiasa(), "rombongan kami mau ikut kelas");
    expect(t.r).toMatchObject({ reason: "eskalasi_model:lead_b2b" });
    expect((await escRows(t.conv))[0]!.summary).toMatchObject({ fields: { jumlahPeserta: "belum diberikan" } });
  });
});

describe("@tahap-4 G4I-05 tinjauan F3: partikel tanya informal ('bisa gak ...?') tetap dieskalasi lewat pipeline", () => {
  for (const c of [
    { text: "bisa gak daftar 12 orang?", reason: "lead_b2b", ids: ["peserta_banyak"] },
    { text: "bisa ga ngomong sama CS", reason: "minta_manusia", ids: ["bicara_manusia"] },
  ] as const) {
    it(`'${c.text}' + model menjawab ⇒ eskalasi ${c.reason}; pengantar D-30; 0 jawaban`, async () => {
      await buildWorld();
      const t = await turn(() => jawabBiasa(), c.text);
      expect(t.r).toMatchObject({ status: "ditahan", reason: `eskalasi_model:${c.reason}` });
      expect(await heldAudit(t.job)).toMatchObject({ alasanModel: "jawab", penandaEskalasi: c.ids });
      expect(introBodies()).toEqual([renderIntro(c.reason, TIM)]);
      expect(answerBodies()).toEqual([]);
    });
  }
});

describe("@tahap-4 G4I-05 tinjauan F1/F2/F8: positif palsu yang direproduksi tinjauan tetap dijawab biasa (0 eskalasi)", () => {
  for (const pesan of [
    // F1: menolak sebuah PROGRAM, bukan bot
    "saya tidak mau ikut program yang online", "gak mau program yang mahal",
    // F2: atasan/tim/pimpinan milik pelanggan, penerusan oleh pelanggan sendiri
    "Saya diskusikan dulu dengan atasan saya ya", "Nanti saya oper ke tim HR", "Keputusan akhir kami serahkan ke pimpinan",
    // F8: penanda keluhan lemah pada pertanyaan biasa
    "Responnya lama banget ya kak, tapi gapapa. Jadwal HACCP kapan?", "Saya tidak puas dengan harganya, ada yang lebih murah?", "Link zoom nya tidak bisa dibuka di HP saya, apa harus pakai laptop?",
  ]) {
    it(`'${pesan}' + model menjawab ⇒ jawaban terkirim, tanpa eskalasi`, async () => {
      await buildWorld();
      const t = await turn(() => jawabBiasa(), pesan);
      expect(t.r).toMatchObject({ status: "selesai" });
      expect(answerBodies()).toEqual([JAWAB_BIASA]);
      expect(introBodies()).toEqual([]);
      expect(await escRows(t.conv)).toEqual([]);
      expect(await convRow(t.conv)).toMatchObject({ ai_status: "aktif" });
    });
  }
});

describe("@tahap-4 G4I-05 tinjauan: berdampingan dengan gerbang nama+kota D-48 (pelanggan baru)", () => {
  const KE1 = CHELSEA_GERBANG.teksTanyaNamaKota;
  const gateWorld = () => buildWorld(async (a, team) => { await ownerQuery("update ai_agent_versions set config=$2 where id=$1", [a.versionId, JSON.stringify(AGENT_CONFIG(team, { teksTanyaNamaKota: KE1, teksTanyaNamaKotaUlang: CHELSEA_GERBANG.teksTanyaNamaKotaUlang }))]); });
  const gateCount = async (conv: string) => (await q("select gate_requests from conversation_customer_facts where conversation_id=$1", [conv]))[0]?.gate_requests as number | undefined;
  it("pertanyaan netral + gerbang aktif ⇒ teks permintaan resmi dari KODE (bukan eskalasi); hitungan gerbang = 1", async () => {
    await gateWorld();
    const t = await turn(() => ok(JSON.stringify({ keputusan: "jawab", teks: "Investasi KPK-CONTOH batch B-1 adalah Rp9.999.999 dan berlangsung 20-22 Jan 2099. Silakan daftar lewat tautan.", program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true })), "Berapa harga KPK-CONTOH?");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answerBodies()).toEqual([KE1]);
    expect(await escRows(t.conv)).toEqual([]);
    expect(await gateCount(t.conv)).toBe(1);
  });
  it("permintaan manusia ('bisa gak bicara dengan admin langsung') + gerbang aktif + model `jawab` ⇒ KODE mengeskalasi SEBELUM gerbang: pengantar D-30, teks permintaan nama+kota TIDAK terkirim, hitungan gerbang tidak naik", async () => {
    await gateWorld();
    const t = await turn(() => jawabBiasa(), "bisa gak bicara dengan admin langsung");
    expect(t.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:minta_manusia" });
    expect(allBodies()).toEqual([renderIntro("minta_manusia", TIM)]);
    expect(allBodies()).not.toContain(KE1);
    expect(await gateCount(t.conv)).toBeUndefined();
  });
});
