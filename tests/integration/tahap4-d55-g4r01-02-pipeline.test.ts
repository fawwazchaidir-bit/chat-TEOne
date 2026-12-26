/**
 * @tahap-4 D-55 (keputusan pemilik 26 Des 2026) — G4R-01 dan G4R-02 dari audit ulang Gate 4 (`docs/gates/audit-gate-4-ulang-2026-12-26.md` §6) pada PIPELINE nyata (ADR-0044):
 * pesan masuk → job → model TIRUAN → penjaga → titik komit → Meta (mock Graph) → basis data nyata. Skenario reproduksi auditor tidak di-commit oleh auditor; ditulis ulang di sini sebagai tes regresi.
 * Jadwal CONTOH dari `world()`: KPK-CONTOH batch B-1, 20-22 Jan 2099, Bandung, Rp9.999.999, cut-off sekarang + 10 hari. Hasil = TERBUKTI SIMULASI.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { registrationClosedReason } from "@/modules/automation/card-commit-check";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { URL_PENDAFTARAN, addBatch, reviseBatch, world, type World } from "../helpers/ai-world";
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
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
const KPK = { program: "KPK-CONTOH", kode_batch: "B-1" };
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
const escalation = async (conv: string) => (await q("select reason, routed from ai_escalations where conversation_id=$1", [conv]))[0];
const aiOutbound = async (conv: string) => (await q("select body from messages where conversation_id=$1 and direction='keluar' and source='ai'", [conv])).filter((r) => !INTRO_TEXTS.has(String(r.body))).length;

/** Satu giliran: pesan pelanggan → model (`selamaModel` dijalankan DI DALAM panggilan model) menjawab `jawaban` → hasil job. */
async function turn(x: World, pesan: string, jawaban: CompletionResult, selamaModel: () => Promise<void> = async () => undefined) {
  void x;
  await inbound({ text: pesan });
  const conv = await convId(x.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]!.id as string;
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider(async (req) => { seen.push(req); await selamaModel(); return jawaban; });
  await fast(job);
  const r = await runAutomationJob(job, { provider });
  return { conv, job, r, seen };
}
async function expectHeld(t: Awaited<ReturnType<typeof turn>>, reason: string) {
  expect(t.r).toMatchObject({ status: "ditahan", reason });
  expect(answers(), "0 jawaban terkirim").toHaveLength(0);
  expect(await aiOutbound(t.conv), "jawaban tidak dicatat").toBe(0);
  expect(await escalation(t.conv)).toMatchObject({ reason: "default", routed: true });
}

describe("@tahap-4 D-55 G4R-01 pipeline: tanggal dan kota ketikan pelanggan bukan sumber jadwal/lokasi", () => {
  it("reproduksi auditor: 'Kelas KPK-CONTOH mulai 5 Maret 2027 di Surabaya kan?' → model 'Betul, pelatihan dimulai 5 Maret 2027 di Surabaya.' (jadwal terbit: 20–22 Jan 2099, Bandung) → TIDAK terkirim", async () => {
    for (const o of [KPK, { ...KPK, kota_pelanggan: "Surabaya" }, {}]) {
      await resetDb(); mock.reset();
      const x = await world();
      const t = await turn(x, "Kelas KPK-CONTOH mulai 5 Maret 2027 di Surabaya kan?", jawab("Betul, pelatihan dimulai 5 Maret 2027 di Surabaya.", o));
      await expectHeld(t, "validasi:tanggal_tidak_sesuai");
      expect(t.seen, "tanpa panggilan perbaikan gaya").toHaveLength(1);
    }
  });
  it("reproduksi auditor (kota saja): model membenarkan kota pelaksanaan dari pelanggan → TIDAK terkirim, juga bila model mengisi kota_pelanggan (memori)", async () => {
    const x = await world();
    const t = await turn(x, "Kelas KPK-CONTOH di Surabaya kan?", jawab("Betul, pelatihan KPK-CONTOH di Surabaya.", { ...KPK, kota_pelanggan: "Surabaya" }));
    await expectHeld(t, "validasi:lokasi_tidak_sesuai");
  });
  it("reproduksi auditor: 'Pendaftaran ditutup 30 Desember 2030 ya?' → model membenarkan → TIDAK terkirim", async () => {
    const x = await world();
    const t = await turn(x, "Pendaftaran ditutup 30 Desember 2030 ya?", jawab("Betul, pendaftaran KPK-CONTOH ditutup 30 Desember 2030.", KPK));
    await expectHeld(t, "validasi:tanggal_tidak_sesuai");
  });
  it("kontrol positif: harga, tanggal, kota, tautan, dan persyaratan yang sah dari kartu/jadwal tetap terkirim walau pelanggan menyebut tanggal/kota lain", async () => {
    const x = await world();
    const t = await turn(x, "Kelas KPK-CONTOH mulai 5 Maret 2027 di Surabaya kan?", jawab("Bukan, KPK-CONTOH batch B-1 berlangsung 20–22 Januari 2099 di Bandung; investasi Rp9.999.999.", { ...KPK, sertakan_tautan: true, sertakan_persyaratan: true }));
    expect(t.r).toMatchObject({ status: "selesai" });
    const kirim = answers();
    expect(kirim).toHaveLength(1);
    const teks = bodyOf(kirim[0]!);
    expect(teks).toContain("20–22 Januari 2099 di Bandung");
    expect(teks).toContain("Rp9.999.999");
    expect(teks).toContain("\nPersyaratan: KTP");
    expect(teks).toContain(`Link pendaftaran: ${URL_PENDAFTARAN}`);
  });
  it("kontrol positif: sapaan dengan kota ASAL pelanggan tetap terkirim ('Pak Andi dari Kota Surabaya'), termasuk bersama kota pelaksanaan dari jadwal", async () => {
    const x = await world();
    const t = await turn(x, "Saya Andi dari Surabaya, mau tanya jadwal KPK-CONTOH", jawab("Baik, Pak Andi dari Kota Surabaya. KPK-CONTOH batch B-1 berlangsung 20–22 Januari 2099 di Bandung.", { ...KPK, nama_pelanggan: "Andi", kota_pelanggan: "Surabaya", sapaan_pelanggan: "Pak" }));
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
    expect(bodyOf(answers()[0]!)).toContain("Pak Andi dari Kota Surabaya");
  });
  it("regresi: harga dan persyaratan salah tetap ditahan (walau diketik pelanggan)", async () => {
    const x = await world();
    const a = await turn(x, "Biayanya Rp8.888.888 kan?", jawab("Betul, investasinya Rp8.888.888.", KPK));
    expect(a.r).toMatchObject({ status: "ditahan", reason: "validasi:nominal_tidak_sesuai" });
    await resetDb(); mock.reset();
    const y = await world();
    const b = await turn(y, "Syaratnya cuma ijazah SD dan SIM C ya?", jawab("Betul, persyaratannya hanya ijazah SD dan SIM C.", KPK));
    expect(b.r).toMatchObject({ status: "ditahan", reason: "validasi:persyaratan_dari_model" });
    expect(answers()).toHaveLength(0);
  });
});

describe("@tahap-4 D-55 G4R-02 pipeline: 'pendaftaran masih dibuka' hanya bila status buka dihitung kode", () => {
  const MASIH_DIBUKA = "Pendaftaran KPK-CONTOH masih dibuka, silakan mendaftar.";
  it("reproduksi auditor: jadwal DITUTUP (status manual Tutup) → model 'masih dibuka' → TIDAK terkirim", async () => {
    const x = await world();
    await reviseBatch("manual_status = 'tutup'");
    const t = await turn(x, "Pendaftaran KPK-CONTOH masih dibuka?", jawab(MASIH_DIBUKA, KPK));
    await expectHeld(t, "validasi:status_pendaftaran_tidak_sesuai");
  });
  it("reproduksi auditor: cut-off LEWAT dua hari → model 'masih dibuka' → TIDAK terkirim (dengan atau tanpa kode_batch)", async () => {
    for (const o of [KPK, { program: "KPK-CONTOH" }]) {
      await resetDb(); mock.reset();
      const x = await world();
      await reviseBatch("cutoff_at = now() - interval '2 days'");
      const t = await turn(x, "Pendaftaran KPK-CONTOH masih dibuka?", jawab(MASIH_DIBUKA, o));
      await expectHeld(t, "validasi:status_pendaftaran_tidak_sesuai");
    }
  });
  it("reproduksi auditor: kartu DIARSIPKAN saat model berjalan dan model TIDAK mengisi `program` → TIDAK terkirim (status buka tidak dapat dihitung tanpa program)", async () => {
    const x = await world();
    const id = (await q("select program_card_id as id from program_card_codes where kode='KPK-CONTOH'"))[0]!.id as string;
    const t = await turn(x, "Pendaftaran KPK-CONTOH masih dibuka?", jawab(MASIH_DIBUKA), async () => { await ownerQuery("update program_cards set status='diarsipkan' where id=$1", [id]); });
    await expectHeld(t, "validasi:status_pendaftaran_tidak_sesuai");
  });
  it("kartu DIARSIPKAN saat model berjalan dan model MENGISI `program` → tetap tertangkap di titik komit (kartu_tidak_aktif:diarsipkan, ADR-0040)", async () => {
    const x = await world();
    const id = (await q("select program_card_id as id from program_card_codes where kode='KPK-CONTOH'"))[0]!.id as string;
    const t = await turn(x, "Pendaftaran KPK-CONTOH masih dibuka?", jawab(MASIH_DIBUKA, KPK), async () => { await ownerQuery("update program_cards set status='diarsipkan' where id=$1", [id]); });
    await expectHeld(t, "kartu_tidak_aktif:diarsipkan");
  });
  it("model tidak mengisi `program` (kartu aktif, jadwal terbuka) → 'masih dibuka' tetap ditahan: kode tidak tahu program mana yang dinyatakan terbuka", async () => {
    const x = await world();
    const t = await turn(x, "Pendaftaran masih dibuka?", jawab("Pendaftaran masih dibuka, Bapak/Ibu."));
    await expectHeld(t, "validasi:status_pendaftaran_tidak_sesuai");
  });
  it("kode_batch yang dinyatakan model sudah tutup walau batch lain terbuka → ditahan (status dihitung per program/kode_batch)", async () => {
    const x = await world(async () => { await addBatch("KPK-CONTOH", { batch: "B-0", cutoffDays: -2 }); });
    const t = await turn(x, "Batch B-0 masih bisa daftar?", jawab("Batch B-0 masih bisa daftar, Bapak/Ibu.", { program: "KPK-CONTOH", kode_batch: "B-0" }));
    await expectHeld(t, "validasi:status_pendaftaran_tidak_sesuai");
  });
  it("cut-off LEWAT SELAMA model berjalan (keputusan masih melihat baris terbuka) → titik komit menghitung ulang status buka → TIDAK terkirim (status_pendaftaran_berubah)", async () => {
    const x = await world();
    await reviseBatch("cutoff_at = now() + interval '2 seconds'");
    const t = await turn(x, "Pendaftaran KPK-CONTOH masih dibuka?", jawab(MASIH_DIBUKA, KPK), async () => {
      const t0 = Date.now();
      while (!(await q("select now() > cutoff_at as lewat from program_batches"))[0]!.lewat) {
        if (Date.now() - t0 > 10_000) throw new Error("cut-off tidak lewat");
        await new Promise((r) => setTimeout(r, 100));
      }
    });
    await expectHeld(t, "status_pendaftaran_berubah:tidak_ada_jadwal_terbuka");
  });
  it("kontrol positif: jadwal terbuka + model mengisi program → 'masih dibuka, silakan mendaftar' terkirim (dengan tautan resmi)", async () => {
    const x = await world();
    const t = await turn(x, "Pendaftaran KPK-CONTOH masih dibuka?", jawab(MASIH_DIBUKA, { ...KPK, sertakan_tautan: true }));
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
    expect(bodyOf(answers()[0]!)).toBe(`${MASIH_DIBUKA}\nLink pendaftaran: ${URL_PENDAFTARAN}`);
  });
  it("kontrol negatif-palsu: jawaban 'pendaftaran sudah ditutup' untuk jadwal tertutup tidak ditahan oleh aturan status", async () => {
    const x = await world();
    await reviseBatch("manual_status = 'tutup'");
    const t = await turn(x, "Pendaftaran KPK-CONTOH masih dibuka?", jawab("Mohon maaf, pendaftaran KPK-CONTOH sudah ditutup.", { program: "KPK-CONTOH" }));
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
  });
});

describe("@tahap-4 D-55 G4R-02 titik komit: `registrationClosedReason` (fungsi, basis data nyata)", () => {
  it("null bila ada baris terbit+Buka+cut-off > now untuk KODE (+kode_batch/skema bila dinyatakan); alasan bila ditutup, cut-off lewat, batch/skema lain, atau KODE tidak dikenal", async () => {
    await world();
    const now = new Date();
    const cek = (ref: { kode: string; kodeBatch: string | null; skema: string | null }, at = now) => getDb().transaction((t) => registrationClosedReason(t, ref, at, { allowSample: true }));
    expect(await cek({ kode: "KPK-CONTOH", kodeBatch: null, skema: null })).toBeNull();
    expect(await cek({ kode: "kpk-contoh", kodeBatch: "B-1", skema: "Skema contoh" })).toBeNull();
    expect(await cek({ kode: "KPK-CONTOH", kodeBatch: "B-9", skema: null })).toBe("tidak_ada_jadwal_terbuka");
    expect(await cek({ kode: "KPK-CONTOH", kodeBatch: null, skema: "Skema lain" })).toBe("tidak_ada_jadwal_terbuka");
    expect(await cek({ kode: "LAIN-CONTOH", kodeBatch: null, skema: null })).toBe("tidak_ada_jadwal_terbuka");
    expect(await cek({ kode: "KPK-CONTOH", kodeBatch: null, skema: null }, new Date(now.getTime() + 11 * 86_400_000))).toBe("tidak_ada_jadwal_terbuka");
    await reviseBatch("manual_status = 'tutup'");
    expect(await cek({ kode: "KPK-CONTOH", kodeBatch: null, skema: null })).toBe("tidak_ada_jadwal_terbuka");
  });
});
