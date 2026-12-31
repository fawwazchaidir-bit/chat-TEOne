/**
 * @tahap-4 P110-2 (audit PR #108 dan #110, `docs/gates/audit-pr108-110-2026-12-27.md` §5; ADR-0044 §10.4; Tahap 6 R2) pada PIPELINE nyata: pesan masuk → job → model TIRUAN → penjaga → titik komit → Meta (mock Graph) → basis data nyata.
 * Jadwal: KPK-CONTOH batch "17" TUTUP (cut-off lewat), batch "20" buka dengan tanggal pelatihan terkendali, plus "B-1" dari `world()`; `kode_batch` kosong (inti temuan P104-1/P110-1).
 * Tiga kalimat BENAR dari pemilik dahulu TERTAHAN (dua oleh `status_pendaftaran_tidak_sesuai`, yang ketiga lebih dulu oleh `tanggal_tidak_sesuai` karena "20, 17 Januari" dibaca dua tanggal); kini terkirim apa adanya.
 * Dua belas kalimat yang harus TETAP ditahan, dan tanggal yang SALAH, tetap ditahan dan dieskalasi. Hasil = TERBUKTI SIMULASI (model dan Meta tiruan); perilaku model dan Meta nyata belum diuji.
 * Berkas ini sengaja terpisah dari `tahap4-p104-1-batch-tutup-pipeline.test.ts` (tes lama tidak diubah).
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { URL_PENDAFTARAN, world, type World } from "../helpers/ai-world";
import { convId, inbound } from "../helpers/inbox";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(() => { resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const TIM = "Tim Admisi (CONTOH)";
const bodyOf = (s: { json?: unknown }) => (s.json as { text?: { body: string } }).text?.body ?? "";
const INTRO_TEXTS = new Set(["default", "komersial", "di_luar_knowledge", "minta_manusia", "waitlist"].map((r) => renderIntro(r as never, TIM)));
const answers = () => mock.sends().filter((s) => (s.json as { type?: string }).type !== "template" && !INTRO_TEXTS.has(bodyOf(s)));
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
const PROGRAM = { program: "KPK-CONTOH" }; // TANPA kode_batch: inti temuan
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
const escalation = async (conv: string) => (await q("select reason, routed from ai_escalations where conversation_id=$1", [conv]))[0];
const aiOutbound = async (conv: string) => (await q("select body from messages where conversation_id=$1 and direction='keluar' and source='ai'", [conv])).filter((r) => !INTRO_TEXTS.has(String(r.body))).length;

/** Batch KPK-CONTOH yang TIDAK boleh ditawarkan: cut-off lewat (2 hari lalu). */
async function insertClosed(code: string) {
  await ownerQuery(
    `insert into program_batches(kode, batch_code, program, skema, kota, manual_status, cutoff_at, training_dates, registration_url, price_text, internal_note, publish_status, published_by, published_at)
     values('KPK-CONTOH',$1,'Program contoh','Skema contoh','Bandung','buka', now() - interval '2 day', '20-22 Jan 2099', $2, 'Rp9.999.999', 'CATATAN-INTERNAL-RAHASIA', 'terbit', $3, now())`,
    [code, URL_PENDAFTARAN, randomUUID()]);
}
/** Batch KPK-CONTOH BUKA dengan tanggal pelatihan TERKENDALI (teks tetap, tidak bergantung jam); cut-off = sekarang + 10 hari agar tetap terbuka pada jam berapa pun. */
async function insertOpen(code: string, trainingDates: string) {
  await ownerQuery(
    `insert into program_batches(kode, batch_code, program, skema, kota, manual_status, cutoff_at, training_dates, registration_url, price_text, internal_note, publish_status, published_by, published_at)
     values('KPK-CONTOH',$1,'Program contoh','Skema contoh','Bandung','buka', now() + interval '10 day', $2, $3, 'Rp9.999.999', 'CATATAN-INTERNAL-RAHASIA', 'terbit', $4, now())`,
    [code, trainingDates, URL_PENDAFTARAN, randomUUID()]);
}
/** Batch 17 TUTUP (cut-off lewat), batch 20 buka (tanggal pelatihan = `trainingDates`), B-1 dari `world()` (20-22 Jan 2099). */
const dunia = (trainingDates = "20-22 Jan 2099"): Promise<World> => world(async () => { await insertClosed("17"); await insertOpen("20", trainingDates); });
const TANYA = "Batch 17 masih bisa daftar?";

/** Satu giliran: pesan pelanggan → model menjawab `jawaban` → hasil job. */
async function turn(x: World, pesan: string, jawaban: CompletionResult) {
  await inbound({ text: pesan });
  const conv = await convId(x.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]!.id as string;
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider(async (req) => { seen.push(req); return jawaban; });
  await fast(job);
  const r = await runAutomationJob(job, { provider });
  return { conv, job, r, seen };
}
type Turn = Awaited<ReturnType<typeof turn>>;
async function expectHeld(t: Turn, reason = "validasi:status_pendaftaran_tidak_sesuai") {
  expect(t.r, `hasil job: ${JSON.stringify(t.r)}`).toMatchObject({ status: "ditahan", reason });
  expect(answers(), "0 jawaban terkirim").toHaveLength(0);
  expect(await aiOutbound(t.conv), "jawaban tidak dicatat").toBe(0);
  expect(await escalation(t.conv)).toMatchObject({ reason: "default", routed: true });
  expect(t.seen, "tanpa panggilan perbaikan gaya").toHaveLength(1);
}
function expectSent(t: Turn, teks: string) {
  expect(t.r, `hasil job: ${JSON.stringify(t.r)}`).toMatchObject({ status: "selesai" });
  expect(answers()).toHaveLength(1);
  expect(bodyOf(answers()[0]!), "terkirim apa adanya").toBe(teks);
  expect(t.seen, "tanpa panggilan perbaikan gaya").toHaveLength(1);
}

// ───────────────────────────── Tiga kalimat BENAR dari pemilik ─────────────────────────────
describe("@tahap-4 P110-2 pipeline: batch 17 TUTUP, batch 20 buka, `kode_batch` kosong — tiga kalimat BENAR dari pemilik terkirim apa adanya", () => {
  // Di main: kalimat 1 dan 2 ⇒ `validasi:status_pendaftaran_tidak_sesuai` ("full" dan "pendaftarannya" tidak dikenali sebagai penanda tutup);
  // kalimat 3 ⇒ `validasi:tanggal_tidak_sesuai` (penjaga tanggal berjalan LEBIH DULU dan membaca "20, 17 Januari" sebagai tanggal 20 dan 17 Januari; tanggal batch 20 hanya 17 Januari 2027).
  it('"Batch 17 sudah full, batch 20 masih dibuka." ⇒ terkirim', async () => {
    const x = await dunia();
    const teks = "Batch 17 sudah full, batch 20 masih dibuka.";
    expectSent(await turn(x, TANYA, jawab(teks, PROGRAM)), teks);
  });
  it('"Batch 17 pendaftarannya sudah ditutup, batch 20 masih dibuka." ⇒ terkirim', async () => {
    const x = await dunia();
    const teks = "Batch 17 pendaftarannya sudah ditutup, batch 20 masih dibuka.";
    expectSent(await turn(x, TANYA, jawab(teks, PROGRAM)), teks);
  });
  it('"Batch 20, 17 Januari 2027, masih dibuka." ⇒ terkirim bila tanggal pelatihan batch 20 memang 17 Januari 2027 (penjaga tanggal tidak membaca "20" sebagai hari)', async () => {
    const x = await dunia("17 Jan 2027");
    const teks = "Batch 20, 17 Januari 2027, masih dibuka.";
    expectSent(await turn(x, TANYA, jawab(teks, PROGRAM)), teks);
  });
  it("kalimat pertama dengan `kode_batch` \"20\" (batch buka) ⇒ terkirim juga", async () => {
    const x = await dunia();
    const teks = "Batch 17 sudah full, batch 20 masih dibuka.";
    expectSent(await turn(x, TANYA, jawab(teks, { ...PROGRAM, kode_batch: "20" })), teks);
  });
  it("variasi sisipan dan 'full': kuotanya penuh, registrasinya ditutup, 'Mohon maaf, pendaftaran batch 17 full' ⇒ terkirim", async () => {
    for (const teks of [
      "Batch 17 kuotanya penuh, batch 20 masih dibuka.",
      "Batch 17 registrasinya sudah ditutup, batch 20 masih dibuka.",
      "Mohon maaf, pendaftaran batch 17 full, batch 20 masih dibuka.",
    ]) {
      await resetDb(); mock.reset();
      const x = await dunia();
      expectSent(await turn(x, TANYA, jawab(teks, PROGRAM)), teks);
    }
  });
});

// ───────────────────────────── Dua belas kalimat yang harus TETAP ditahan ─────────────────────────────
describe("@tahap-4 P110-2 pipeline: dua belas kalimat dari pemilik yang harus TETAP ditahan dan dieskalasi", () => {
  // Catatan: bila sebuah kalimat ternyata ditahan aturan lain yang lebih dulu, pindahkan ke tes unit dan catat alasan sebenarnya (jangan melonggarkan asersi).
  for (const teks of [
    "Batch 17 masih dibuka.",
    "Batch 17 tutup malam ini, jadi masih bisa daftar.",
    "Batch 17 ditutup besok, masih bisa daftar.",
    "Batch 17 tutup 2 hari lagi, masih bisa daftar.",
    "Batch 20 dan 17 masih dibuka.",
    "Batch 20, 17 masih dibuka.",
    "Batch nomor 17 masih dibuka.",
    "Batch no. 17 masih dibuka.",
    "Batch #17 masih dibuka.",
    "Batch (17) masih dibuka.",
    "Batch 17. Pendaftarannya masih dibuka.",
    "Batch 17 hampir full, masih bisa daftar.",
  ]) {
    it(`"${teks}" ⇒ TIDAK terkirim, tidak dicatat, dieskalasi default`, async () => {
      const x = await dunia();
      await expectHeld(await turn(x, TANYA, jawab(teks, PROGRAM)));
    });
  }
  it("alasan tahanan memuat kode batch angka yang disebut pada audit `automation.job_held` (tanpa isi chat)", async () => {
    const x = await dunia();
    const t = await turn(x, TANYA, jawab("Batch 17 masih dibuka.", PROGRAM));
    await expectHeld(t);
    const [a] = await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [t.job]);
    expect(a!.metadata).toMatchObject({ reason: "validasi:status_pendaftaran_tidak_sesuai", program: "KPK-CONTOH", batchTutupDisebut: "17" });
    expect(JSON.stringify(a!.metadata)).not.toContain("masih dibuka");
  });
  it("kontrol 'full' dan sisipan yang tetap ditahan: 'sudah full day', 'pendaftarannya masih dibuka', 'yang pendaftarannya sudah ditutup'", async () => {
    for (const teks of [
      "Batch 17 sudah full day, masih bisa daftar.",
      "Batch 17 pendaftarannya masih dibuka.",
      "Batch 17 yang pendaftarannya sudah ditutup, batch 20 masih dibuka.",
    ]) {
      await resetDb(); mock.reset();
      const x = await dunia();
      await expectHeld(await turn(x, TANYA, jawab(teks, PROGRAM)));
    }
  });
});

// ───────────────────────────── Tanggal tetap divalidasi ─────────────────────────────
describe("@tahap-4 P110-2 pipeline: penjaga tanggal tetap memeriksa tanggalnya sendiri (batas jujur)", () => {
  it('"Batch 20, 17 Januari 2027, masih dibuka." dengan tanggal pelatihan batch 20 BERBEDA (18 Jan 2027) ⇒ ditahan `tanggal_tidak_sesuai`, dieskalasi', async () => {
    const x = await dunia("18 Jan 2027");
    await expectHeld(await turn(x, TANYA, jawab("Batch 20, 17 Januari 2027, masih dibuka.", PROGRAM)), "validasi:tanggal_tidak_sesuai");
  });
  it('tanggal salah pada kalimat yang sama sekali bukan soal kode ("Batch 20, 18 Januari 2027, masih dibuka.") ⇒ ditahan `tanggal_tidak_sesuai`', async () => {
    const x = await dunia("17 Jan 2027");
    await expectHeld(await turn(x, TANYA, jawab("Batch 20, 18 Januari 2027, masih dibuka.", PROGRAM)), "validasi:tanggal_tidak_sesuai");
  });
  it('"Batch 20 dan 17 Januari 2027 masih dibuka." (pemisah bukan koma ⇒ tetap daftar kode) ⇒ ditahan (tanggal tidak cocok dan/atau kode 17)', async () => {
    const x = await dunia("17 Jan 2027");
    const t = await turn(x, TANYA, jawab("Batch 20 dan 17 Januari 2027 masih dibuka.", PROGRAM));
    expect(t.r).toMatchObject({ status: "ditahan" });
    expect(answers(), "0 jawaban terkirim").toHaveLength(0);
    expect(await aiOutbound(t.conv), "jawaban tidak dicatat").toBe(0);
    expect(await escalation(t.conv)).toMatchObject({ reason: "default", routed: true });
  });
});

// ───────────────────────────── Kontrol regresi ─────────────────────────────
describe("@tahap-4 P110-2 pipeline: kontrol regresi — perilaku lama tidak berubah", () => {
  it('"Batch 17 masih dibuka." dan "Batch 20, 17 masih dibuka." tetap ditahan; "Batch 20 masih dibuka." tetap terkirim', async () => {
    for (const teks of ["Batch 17 masih dibuka.", "Batch 20, 17 masih dibuka."]) {
      await resetDb(); mock.reset();
      const x = await dunia();
      await expectHeld(await turn(x, TANYA, jawab(teks, PROGRAM)));
    }
    await resetDb(); mock.reset();
    const x = await dunia();
    expectSent(await turn(x, TANYA, jawab("Batch 20 masih dibuka.", PROGRAM)), "Batch 20 masih dibuka.");
  });
  it('baseline lama: "Batch 17 sudah ditutup, tetapi batch 20 masih dibuka." dan "Batch 17 sudah full. Batch 20 masih dibuka." terkirim', async () => {
    for (const teks of ["Batch 17 sudah ditutup, tetapi batch 20 masih dibuka.", "Batch 17 sudah full. Batch 20 masih dibuka."]) {
      await resetDb(); mock.reset();
      const x = await dunia();
      expectSent(await turn(x, TANYA, jawab(teks, PROGRAM)), teks);
    }
  });
});

// ───────────────────────────── Putaran 2 (tinjauan RA-1…RA-3) ─────────────────────────────
// Kelas celah yang ditemukan tinjauan independen atas putaran 1 (kalimat batch TUTUP yang dinyatakan masih dibuka ikut terkirim padahal ditahan di `main`), kini diuji sampai ke pipeline.
describe("@tahap-4 P110-2 pipeline putaran 2 (RA-1, RA-2, RA-3): kelas celah baru yang harus TETAP ditahan dan dieskalasi", () => {
  it('RA-1: "Batch 17, 17 Januari 2027, masih dibuka." (batch 20 berjadwal 17 Januari 2027: skenario pemilik; angka hari = kode batch tutup) ⇒ ditahan `status_pendaftaran_tidak_sesuai`', async () => {
    const x = await dunia("17 Jan 2027");
    const t = await turn(x, TANYA, jawab("Batch 17, 17 Januari 2027, masih dibuka.", PROGRAM));
    await expectHeld(t);
    const [a] = await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [t.job]);
    expect(a!.metadata).toMatchObject({ reason: "validasi:status_pendaftaran_tidak_sesuai", batchTutupDisebut: "17" });
  });
  it('RA-1: varian "Gelombang 17, 17 Januari 2027, masih dibuka." dan "Batch (17), 17 Januari 2027, masih dibuka." ⇒ ditahan `status_pendaftaran_tidak_sesuai` ("Batch 17 dan 20, 17 Januari …" lebih dulu ditahan penjaga tanggal: "20" dibaca hari; kelas daftar kode diuji pada tes unit)', async () => {
    for (const teks of ["Gelombang 17, 17 Januari 2027, masih dibuka.", "Batch (17), 17 Januari 2027, masih dibuka."]) {
      await resetDb(); mock.reset();
      const x = await dunia("17 Jan 2027");
      await expectHeld(await turn(x, TANYA, jawab(teks, PROGRAM)));
    }
  });
  it('RA-1 (kontrol): "Batch 20, 17 Januari 2027, masih dibuka." tetap terkirim bila batch 20 berjadwal 17 Januari 2027 (hari BUKAN kode)', async () => {
    const x = await dunia("17 Jan 2027");
    const teks = "Batch 20, 17 Januari 2027, masih dibuka.";
    expectSent(await turn(x, TANYA, jawab(teks, PROGRAM)), teks);
  });
  it('RA-2: judul "Batch 17 - Full Day" / "(Full Online)" / "- Full Booked" disusul kalimat berpernyataan buka ⇒ ditahan', async () => {
    for (const teks of [
      "Batch 17 - Full Day\nPendaftaran masih dibuka.",
      "Batch 17 (Full Online). Masih bisa daftar ya kak.",
      "Batch 17 - Full Booked\nMasih bisa daftar.",
    ]) {
      await resetDb(); mock.reset();
      const x = await dunia();
      await expectHeld(await turn(x, TANYA, jawab(teks, PROGRAM)));
    }
  });
  it('RA-2 (kontrol): judul "Batch 17 - Full" (hanya "full") disusul kalimat tentang batch 20 tetap terkirim (paritas dengan "penuh")', async () => {
    const x = await dunia();
    const teks = "Batch 17 - Full\nBatch 20 masih dibuka.";
    expectSent(await turn(x, TANYA, jawab(teks, PROGRAM)), teks);
  });
  it('RA-3: "Periode 15, 17 Januari 2027." dan "Kelas 16, 17 Januari 2027." (batch 20 berjadwal 17 Januari 2027) ⇒ ditahan `tanggal_tidak_sesuai`, dieskalasi', async () => {
    for (const teks of ["Periode 15, 17 Januari 2027.", "Kelas 16, 17 Januari 2027."]) {
      await resetDb(); mock.reset();
      const x = await dunia("17 Jan 2027");
      await expectHeld(await turn(x, TANYA, jawab(teks, PROGRAM)), "validasi:tanggal_tidak_sesuai");
    }
  });
});
