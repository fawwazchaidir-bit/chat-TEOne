/**
 * @tahap-4 U7-01 (ADR-0037) lewat PIPELINE NYATA (subscriber → job → `runAutomationJob` → eskalasi → pesan pengantar), model = provider TIRUAN, Meta = mock Graph lokal.
 * Kriteria penerimaan (dokumen susulan): (1) "Link kelas belum saya terima" + model memilih `bantuan_pendaftaran` ⇒ eskalasi tercatat `keluhan`, pengantar = teks D-30 keluhan persis, alasan asli di audit;
 * (2) tes negatif tetap bantuan_pendaftaran; (3) alasan prioritas tidak pernah ditimpa. Kalimat pelanggan/AI = KARANGAN sintetis. Hasil = TERBUKTI SIMULASI; model nyata belum diuji (rencana uji, U7).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, ESCALATION_REASONS, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { convId, inbound } from "../helpers/inbox";
import { world as buildWorld } from "../helpers/ai-world";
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

const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
const eskalasi = (alasan: string, extra: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan: "ringkasan uji sintetis", ...extra }));
const jawab = (teks: string) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
/** Satu giliran penuh: pesan pelanggan (boleh beberapa, beruntun) → job lama digantikan (D-43) → job terbaru dipercepat dan dijalankan dengan provider tiruan. */
async function turn(resp: (n: number, req: CompletionRequest) => CompletionResult, ...texts: string[]) {
  const older: string[] = [];
  for (const [i, text] of texts.entries()) {
    await inbound({ text });
    if (i < texts.length - 1) older.push((await q("select id from automation_jobs where kind='ai_reply' order by created_at desc, id desc limit 1"))[0]!.id as string);
  }
  const conv = await convId((await q("select id from channels order by created_at limit 1"))[0]!.id as string);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string;
  const p = prov((req, n) => resp(n, req));
  for (const o of [...new Set(older)].filter((id) => id !== job)) { // job lama: digantikan pesan baru, tanpa memanggil model
    await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [o]);
    expect(await runAutomationJob(o, { provider: p.provider })).toMatchObject({ status: "dibatalkan" });
  }
  expect(p.seen).toHaveLength(0);
  await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [job]);
  const r = await runAutomationJob(job, { provider: p.provider });
  return { conv, job, r, p };
}
/** Seperti `turn` untuk SATU pesan, dengan waktu penyedia eksplisit (detik lalu): memisahkan pesan lama dari batas aktivasi ulang AI pada tes yang menggeser `ai_boundary_at`. */
async function turnAt(agoSec: number, resp: (n: number, req: CompletionRequest) => CompletionResult, text: string) {
  await inbound({ text, ts: secAgo(agoSec) });
  const conv = await convId((await q("select id from channels order by created_at limit 1"))[0]!.id as string);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string;
  const p = prov((req, n) => resp(n, req));
  await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [job]);
  const r = await runAutomationJob(job, { provider: p.provider });
  return { conv, job, r, p };
}
const escRows = (conv: string) => q("select reason, summary, routed, intro_status from ai_escalations where conversation_id=$1 order by created_at", [conv]);
const heldAudit = async (job: string) => (await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [job]))[0]?.metadata as Record<string, unknown> | undefined;

const KELUHAN = "Link kelas belum saya terima";

describe("@tahap-4 U7-01 kriteria 1: keluhan yang diklasifikasi model sebagai alasan lemah → KODE menaikkan menjadi `keluhan`", () => {
  for (const alasanModel of ["bantuan_pendaftaran", "default", "di_luar_knowledge"]) {
    it(`'${KELUHAN}' + model memilih ${alasanModel} ⇒ eskalasi tercatat keluhan; pengantar = teks D-30 keluhan persis; alasan asli + penanda tercatat di audit (tanpa isi chat); tag KELUHAN`, async () => {
      await buildWorld();
      const t = await turn(() => eskalasi(alasanModel), KELUHAN);
      expect(t.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:keluhan" });
      const [e] = await escRows(t.conv);
      expect(e).toMatchObject({ reason: "keluhan", intro_status: "terkirim" });
      expect(e!.summary).toMatchObject({ tag: "KELUHAN", pemicu: "Keluhan" });
      expect(introBodies()).toEqual([renderIntro("keluhan", TIM)]);
      expect(allBodies()).toEqual([renderIntro("keluhan", TIM)]); // tidak ada pesan lain ke pelanggan
      const audit = await heldAudit(t.job);
      expect(audit).toMatchObject({ reason: "eskalasi_model:keluhan", alasanModel, penandaKeluhan: ["belum_terima"] });
      expect(JSON.stringify(await q("select metadata from audit_log where object_id=$1 or object_id=$2", [t.conv, t.job]))).not.toMatch(/Link kelas|ringkasan uji|belum saya terima/);
    });
  }
  it("alasan di luar daftar (tidak_dikenal → default) + penanda ⇒ keluhan; alasan asli dicatat sebagai default", async () => {
    await buildWorld();
    const t = await turn(() => eskalasi("alasan_ngawur"), KELUHAN);
    expect(t.r).toMatchObject({ reason: "eskalasi_model:keluhan" });
    expect(await heldAudit(t.job)).toMatchObject({ alasanModel: "default", penandaKeluhan: ["belum_terima"] });
  });
  it("model SUDAH memilih keluhan ⇒ tidak ada perubahan dan tidak ada catatan override", async () => {
    await buildWorld();
    const t = await turn(() => eskalasi("keluhan"), KELUHAN);
    expect(t.r).toMatchObject({ reason: "eskalasi_model:keluhan" });
    const audit = await heldAudit(t.job);
    expect(audit).toMatchObject({ reason: "eskalasi_model:keluhan" });
    expect(audit).not.toHaveProperty("alasanModel");
    expect(introBodies()).toEqual([renderIntro("keluhan", TIM)]);
  });
  it("pesan beruntun (D-43): keluhan ada di salah satu pesan yang SEDANG dijawab → terdeteksi", async () => {
    await buildWorld();
    const t = await turn(() => eskalasi("bantuan_pendaftaran"), "Halo kak", "selamat siang", "sudah bayar tapi belum dapat link kelas");
    expect(t.r).toMatchObject({ reason: "eskalasi_model:keluhan" });
    expect(await heldAudit(t.job)).toMatchObject({ alasanModel: "bantuan_pendaftaran", penandaKeluhan: ["belum_terima", "sudah_bayar_tapi"] });
  });
});

describe("@tahap-4 U7-01 kriteria 2: tes negatif — pertanyaan pendaftaran tetap bantuan_pendaftaran", () => {
  for (const pesan of ["Saya belum daftar, caranya bagaimana?", "Link pendaftarannya mana?", "Tolong bantu isi formulir pendaftarannya"]) {
    it(`'${pesan}' + model memilih bantuan_pendaftaran ⇒ tetap bantuan_pendaftaran (pengantar D-30 bantuan pendaftaran); tanpa catatan override`, async () => {
      await buildWorld();
      const t = await turn(() => eskalasi("bantuan_pendaftaran"), pesan);
      expect(t.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:bantuan_pendaftaran" });
      expect((await escRows(t.conv))[0]).toMatchObject({ reason: "bantuan_pendaftaran" });
      expect(introBodies()).toEqual([renderIntro("bantuan_pendaftaran", TIM)]);
      expect(await heldAudit(t.job)).not.toHaveProperty("alasanModel");
    });
  }
});

describe("@tahap-4 U7-01 kriteria 3: alasan prioritas tidak pernah ditimpa walau ada penanda keluhan", () => {
  for (const alasan of ["minta_manusia", "tanya_identitas", "lead_b2b", "komersial", "waitlist", "haccp_akhir"]) {
    it(`${alasan} dipertahankan`, async () => {
      await buildWorld();
      const t = await turn(() => eskalasi(alasan), "Saya kecewa, link kelas belum saya terima. Mau bicara dengan staf");
      expect(t.r).toMatchObject({ status: "ditahan", reason: `eskalasi_model:${alasan}` });
      expect((await escRows(t.conv))[0]).toMatchObject({ reason: alasan });
      expect(await heldAudit(t.job)).not.toHaveProperty("alasanModel");
    });
  }
});

describe("@tahap-4 U7-01 GA-02: klasifikasi hanya berdasarkan pesan yang SEDANG dijawab, bukan riwayat lama", () => {
  it("keluhan di pesan LAMA yang sudah dijawab + pesan baru tanpa keluhan ⇒ alasan model tidak ditimpa", async () => {
    await buildWorld();
    // G4I-05 (ADR-0042 §4): keluhan + model `jawab` kini dieskalasi KODE (dulu dijawab biasa: status "selesai"). Setup riwayat diubah agar tetap membuktikan hal yang sama: keluhan LAMA yang sudah ditangani (eskalasi),
    // admin mengaktifkan AI kembali, lalu pesan baru TANPA keluhan; klasifikasi hanya memakai pesan yang SEDANG dijawab. Asersi inti (tanpa `alasanModel`, `bantuan_pendaftaran` tetap, prompt) TIDAK diubah.
    const t1 = await turn(() => jawab("Mohon maaf atas ketidaknyamanannya. Boleh sebutkan nama kelasnya?"), KELUHAN);
    expect(t1.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:keluhan" });
    // F10 (tinjauan 25 Des 2026; hanya MENAMBAH asersi): yang memisahkan keluhan lama dari pesan baru adalah pengantar eskalasi yang TERCATAT sebagai giliran assistant, bukan kebetulan penyiapan.
    expect((await escRows(t1.conv))[0]).toMatchObject({ reason: "keluhan", intro_status: "terkirim" });
    expect(introBodies()).toEqual([renderIntro("keluhan", TIM)]);
    await ownerQuery("update conversations set ai_status='aktif', ai_off_reason=null, ai_version = ai_version + 1, ai_boundary_at = now() - interval '10 minutes' where id=$1", [t1.conv]);
    mock.reset();
    const t2 = await turn(() => eskalasi("bantuan_pendaftaran"), "Boleh minta link pendaftarannya?");
    expect(t2.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:bantuan_pendaftaran" });
    expect(await heldAudit(t2.job)).not.toHaveProperty("alasanModel");
    // konteks yang dilihat model memuat riwayat lama, tetapi prompt menegaskan klasifikasi memakai pesan terbaru
    const sys = t2.p.seen[0]!.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
    expect(sys).toContain("PESAN PELANGGAN YANG SEDANG DIJAWAB");
    expect(sys).toContain("JANGAN membawa topik pesan lama");
    expect(t2.p.seen[0]!.messages.some((m) => m.role === "assistant" && m.content === renderIntro("keluhan", TIM))).toBe(true); // F10: pengantar tercatat ikut sebagai pemisah pada konteks model
  });
  it("GA-02 varian F10: pengantar DILEWATI (tim tujuan nonaktif ⇒ routed=false, 0 pesan) + AI diaktifkan kembali (batas aktivasi sesudah keluhan lama) + pesan baru tanpa keluhan ⇒ keluhan lama tidak dihitung; alasan model tidak ditimpa", async () => {
    const x = await buildWorld();
    await ownerQuery("update teams set is_active=false where id=$1", [x.team]);
    const t1 = await turnAt(120, () => jawab("Mohon maaf atas ketidaknyamanannya. Boleh sebutkan nama kelasnya?"), KELUHAN);
    expect(t1.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:keluhan" });
    expect((await escRows(t1.conv))[0]).toMatchObject({ reason: "keluhan", routed: false, intro_status: "dilewati" });
    expect(allBodies()).toEqual([]); // tanpa pengantar: TIDAK ada giliran assistant yang memisahkan pesan lama dari pesan baru
    await ownerQuery("update teams set is_active=true where id=$1", [x.team]);
    await ownerQuery("update conversations set ai_status='aktif', ai_off_reason=null, ai_version = ai_version + 1, ai_boundary_at = now() - interval '60 seconds' where id=$1", [t1.conv]);
    mock.reset();
    const t2 = await turn(() => eskalasi("bantuan_pendaftaran"), "Boleh minta link pendaftarannya?");
    expect(t2.r).toMatchObject({ status: "ditahan", reason: "eskalasi_model:bantuan_pendaftaran" });
    expect(await heldAudit(t2.job)).not.toHaveProperty("alasanModel");
    expect(introBodies()).toEqual([renderIntro("bantuan_pendaftaran", TIM)]);
  });
});
