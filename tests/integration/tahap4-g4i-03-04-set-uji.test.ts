/**
 * @tahap-4 G4I-03/04 pada `decideReply` purpose `set_uji` (harness set uji butir 14) — tinjauan PR2-T08 dan PR2-04 (ADR-0039 §2, §8).
 * Yang dibuktikan dengan PERILAKU (bukan membaca teks sumber): jadwal FIKTIF dari lembar uji melewati penjaga tanggal/tempat/harga yang SAMA dengan pipeline nyata;
 * catatan konteks "Riwayat" diperlakukan seperti ketikan pelanggan (sejak D-55 bukan sumber sah tanggal/tempat pelaksanaan; hanya kota asal). Model = provider TIRUAN; hasil = TERBUKTI SIMULASI.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { buildContextFromTurns, loadAgentRuntime } from "@/modules/automation/ai-context";
import { decideReply, type DecideInput } from "@/modules/automation/ai-decide";
import type { BatchRow } from "@/modules/program-cards";
import { resetDb } from "../helpers/db";
import { world } from "../helpers/ai-world";

const prev = { ...process.env };
beforeAll(() => { process.env.AI_REPLY_DELAY_MS = "300000"; });
afterAll(async () => { process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); resetAccessCacheForTests(); delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });

const NOW = new Date("2026-12-03T03:00:00.000Z");
const NIL = "00000000-0000-0000-0000-000000000000";
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 11, completionTokens: 7, totalTokens: 18, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: "KPK-CONTOH", kode_batch: "FIK-1", sertakan_tautan: false, ...o }));
const prov = (text: CompletionResult): AiProvider => createMockProvider((_req: CompletionRequest) => text);

/** Baris jadwal FIKTIF seperti yang dibangun `fictiveScheduleToRows`: tanpa kota dan metode. */
const fiktif = (o: Partial<BatchRow> = {}): BatchRow => ({
  id: NIL, kode: "KPK-CONTOH", batchCode: "FIK-1", program: "Program KPK-CONTOH", skema: "", kota: "", manualStatus: "buka", cutoffAt: new Date("2026-12-10T16:59:00Z"), trainingDates: "16-17 Des 2026", durationText: null, examDate: null, examLocation: null, method: null,
  priceText: "Rp1.999.000", dpText: null, quotaText: null, registrationUrl: "https://contoh.invalid/daftar-fiktif", flyerRef: null, internalNote: null, publishStatus: "terbit", publishedBy: NIL, publishedAt: NOW, isSample: true, version: 1, createdBy: null, createdAt: NOW, updatedBy: null, updatedAt: NOW, ...o,
} as BatchRow);

async function setup() {
  const x = await world();
  const rt = (await loadAgentRuntime(x.agent.id, { target: "terbit", anyAgentStatus: true }))!;
  expect(rt).toBeTruthy();
  const offerRows = [fiktif()];
  const ctx = await buildContextFromTurns(rt, [{ role: "user", content: "Jadwal KPK-CONTOH kapan?" }], NOW, { offerRows });
  return { rt, ctx, offerRows };
}
const decide = (s: Awaited<ReturnType<typeof setup>>, provider: AiProvider, o: Partial<DecideInput> = {}) => decideReply({ rt: s.rt, ctx: s.ctx, provider, now: NOW, purpose: "set_uji", offerRows: s.offerRows, ...o });

describe("@tahap-4 G4I-03 set_uji: jadwal FIKTIF melewati penjaga fakta yang sama dengan pipeline nyata", () => {
  it("tanggal karangan ditahan (validasi:tanggal_tidak_sesuai); tanggal persis dari baris FIKTIF dan harga persis lolos", async () => {
    const s = await setup();
    const salah = await decide(s, prov(jawab("Kelas dimulai 5 Maret 2098.")));
    expect(salah).toMatchObject({ kind: "tahan", reason: "validasi:tanggal_tidak_sesuai" });
    const benar = await decide(s, prov(jawab("KPK-CONTOH dimulai 16–17 Desember 2026, investasi Rp1.999.000.")));
    expect(benar.kind).toBe("jawab");
    const tutup = await decide(s, prov(jawab("Pendaftaran ditutup 10 Desember 2026.")));
    expect(tutup.kind).toBe("jawab");
  });
  it("tempat karangan ditahan (validasi:lokasi_tidak_sesuai); baris FIKTIF tidak membawa kota/metode, jadi kota baris TIDAK sah (lebih ketat daripada produksi: dicatat di ADR-0039 §6)", async () => {
    const s = await setup();
    expect(await decide(s, prov(jawab("Pelatihan di Hotel Contoh Surabaya.")))).toMatchObject({ kind: "tahan", reason: "validasi:lokasi_tidak_sesuai" });
    expect(await decide(s, prov(jawab("Pelatihan di Bandung.")))).toMatchObject({ kind: "tahan", reason: "validasi:lokasi_tidak_sesuai" });
    expect((await decide(s, prov(jawab("Pelatihan online lewat Zoom.")))).kind).toBe("jawab");
  });
  it("harga dan tautan karangan tertahan pada set_uji sama seperti produksi (2 jutaan, gratis, forms.gle)", async () => {
    const s = await setup();
    expect(await decide(s, prov(jawab("Investasinya sekitar 2 jutaan.")))).toMatchObject({ kind: "tahan", reason: "validasi:nominal_dari_model" });
    expect(await decide(s, prov(jawab("Pelatihan ini gratis.")))).toMatchObject({ kind: "tahan", reason: "validasi:klaim_harga" });
    expect(await decide(s, prov(jawab("Daftar di forms.gle/abc123 ya.")))).toMatchObject({ kind: "tahan", reason: "validasi:url_dari_model" });
  });
  it("catatan konteks 'Riwayat' (extraCustomerTexts) BUKAN sumber sah tempat/tanggal pelaksanaan (D-55), sama dengan ketikan pelanggan di pipeline nyata; hanya kota ASAL dalam konteks asal", async () => {
    const s = await setup();
    const riwayat = ["Pelanggan sebelumnya menyebut dari Surabaya dan bertanya soal batch Maret"];
    const tempat = jawab("Baik, pelatihan di Surabaya kami catat.");
    const bulan = jawab("Baik, batch Maret kami catat.");
    expect(await decide(s, prov(tempat))).toMatchObject({ kind: "tahan", reason: "validasi:lokasi_tidak_sesuai" });
    expect(await decide(s, prov(bulan))).toMatchObject({ kind: "tahan", reason: "validasi:tanggal_tidak_sesuai" });
    // ASERSI LAMA DIBALIK (D-55; ADR-0044 §7 butir 3): dulu kedua jawaban di bawah `kind: "jawab"` karena riwayat menjadi sumber sah tanggal/tempat. Kini riwayat = ketikan pelanggan ⇒ tetap ditahan.
    expect(await decide(s, prov(tempat), { extraCustomerTexts: riwayat })).toMatchObject({ kind: "tahan", reason: "validasi:lokasi_tidak_sesuai" });
    expect(await decide(s, prov(bulan), { extraCustomerTexts: riwayat })).toMatchObject({ kind: "tahan", reason: "validasi:tanggal_tidak_sesuai" });
    expect(await decide(s, prov(jawab("Baik, pelatihan di Medan kami catat.")), { extraCustomerTexts: riwayat })).toMatchObject({ kind: "tahan", reason: "validasi:lokasi_tidak_sesuai" });
    expect(await decide(s, prov(jawab("Baik, batch Agustus kami catat.")), { extraCustomerTexts: riwayat })).toMatchObject({ kind: "tahan", reason: "validasi:tanggal_tidak_sesuai" });
    // kota yang disebut di riwayat tetap boleh sebagai KOTA ASAL pelanggan (konteks asal yang dapat dipastikan kode)
    const asal = jawab("Baik, Bapak/Ibu dari Kota Surabaya kami catat.");
    expect((await decide(s, prov(asal), { extraCustomerTexts: riwayat })).kind).toBe("jawab");
    expect(await decide(s, prov(asal))).toMatchObject({ kind: "tahan", reason: "validasi:lokasi_tidak_sesuai" });
  });
  it("nama pelanggan dari MEMORI yang kebetulan nama bulan ('Bu Mei') tidak ditahan sebagai klaim tanggal (F10a); tanpa memori nama itu ditahan", async () => {
    const s = await setup();
    const withFacts = await buildContextFromTurns(s.rt, [{ role: "user", content: "Jadwal KPK-CONTOH kapan?" }], NOW, { offerRows: s.offerRows, facts: { nama: "Mei" } });
    const teks = jawab("Baik, Bu Mei, jadwalnya kami cek dulu ya.");
    expect(await decide(s, prov(teks))).toMatchObject({ kind: "tahan", reason: "validasi:tanggal_tidak_sesuai" });
    expect((await decide(s, prov(teks), { ctx: withFacts } as Partial<DecideInput>)).kind).toBe("jawab");
  });
  it("extraCustomerTexts ditolak untuk purpose selain set_uji (pipeline nyata dan simulator tidak boleh menambah sumber sah)", async () => {
    const s = await setup();
    for (const purpose of ["jawab", "simulasi"] as const) {
      await expect(decideReply({ rt: s.rt, ctx: s.ctx, provider: prov(jawab("Baik.")), now: NOW, purpose, extraCustomerTexts: ["Dari Surabaya"] })).rejects.toThrow(/set_uji/);
    }
  });
});
