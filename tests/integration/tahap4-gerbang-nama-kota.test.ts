/**
 * @tahap-4 Gerbang nama+kota D-48 (ADR-0036 §9) lewat PIPELINE NYATA (subscriber → job → `runAutomationJob` → titik komit), model = provider TIRUAN, Meta = mock Graph lokal.
 * Kriteria penerimaan 1–6 dan 8 dokumen susulan PR #70 (kriteria 7 = harness set uji: tests/integration/tahap4-gerbang-harness.test.ts).
 * Teks pelanggan/AI = KARANGAN (CONTOH). Hasil = TERBUKTI SIMULASI; uji nyata di staging dilakukan pihak lain (lihat rencana uji revisi 6).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { ESCALATION_REASONS, createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { CHELSEA_CONTOH_BALASAN, CHELSEA_GERBANG } from "@/modules/ai-agents/service";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { convId, inbound } from "../helpers/inbox";
import { AGENT_CONFIG, world as buildWorld } from "../helpers/ai-world";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(() => { resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const INTRO_BODIES = new Set(ESCALATION_REASONS.map((r) => renderIntro(r, "Tim Admisi (CONTOH)")));
const bodyOf = (s: { json?: unknown }) => (s.json as { text?: { body: string } }).text?.body ?? "";
const answerSends = () => mock.sends().filter((s) => (s.json as { type?: string }).type !== "template" && !INTRO_BODIES.has(bodyOf(s)));
const lastBody = () => bodyOf(answerSends().at(-1)!);

const KE1 = CHELSEA_GERBANG.teksTanyaNamaKota;
const KE2 = CHELSEA_GERBANG.teksTanyaNamaKotaUlang;
const GATE_CFG = { teksTanyaNamaKota: KE1, teksTanyaNamaKotaUlang: KE2 };
const gateWorld = (o: Record<string, unknown> = {}) => buildWorld(async (a, team) => { await ownerQuery("update ai_agent_versions set config=$2 where id=$1", [a.versionId, JSON.stringify(AGENT_CONFIG(team, { ...GATE_CFG, ...o }))]); });

const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
const eskalasi = (alasan: string) => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan: "ringkasan uji" }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
/** Satu giliran penuh: pesan pelanggan → job dipercepat → dijalankan dengan provider tiruan. */
async function turn(resp: (n: number, req: CompletionRequest) => CompletionResult, text: string) {
  await inbound({ text });
  const conv = await convId((await q("select id from channels order by created_at limit 1"))[0]!.id as string);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string;
  const p = prov((req, n) => resp(n, req));
  await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [job]);
  const r = await runAutomationJob(job, { provider: p.provider });
  return { conv, job, r, p };
}
const gateCount = async (conv: string) => (await q("select gate_requests from conversation_customer_facts where conversation_id=$1", [conv]))[0]?.gate_requests as number | undefined;
const factsOf = async (conv: string) => (await q("select nama, kota, kualifikasi from conversation_customer_facts where conversation_id=$1", [conv]))[0];
const sysPrompt = (r: CompletionRequest) => r.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
const koreksi = (r: CompletionRequest) => r.messages.at(-1)!.content;
const HARGA = { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true };
const JAWAB_HARGA = "Investasi KPK-CONTOH batch B-1 adalah Rp9.999.999 dan berlangsung 20-22 Jan 2099. Silakan daftar lewat tautan.";

describe("@tahap-4 gerbang D-48 kriteria 1: pelanggan baru tanya harga tanpa nama → teks ke-1 persis dari KODE", () => {
  it("teks ke-1 terkirim UTUH (18 kata, tidak ditahan batas gaya), 0 harga/tanggal/tautan, model dipanggil TEPAT 1×, hitungan gerbang = 1", async () => {
    const x = await gateWorld(); void x;
    const t = await turn(() => jawab(JAWAB_HARGA, HARGA), "Berapa harga KPK-CONTOH?");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(1); // klasifikasi sekali, tanpa perbaikan
    expect(answerSends()).toHaveLength(1);
    expect(lastBody()).toBe(KE1);
    expect(KE1.split(/\s+/)).toHaveLength(18);
    expect(lastBody()).not.toMatch(/Rp|\d|https?:|brief|contoh\.invalid/i);
    expect(await gateCount(t.conv)).toBe(1);
    const au = JSON.stringify(await q("select metadata from audit_log where object_id=$1", [t.job]));
    expect(au).toContain("ke1");
  });
  it("model membaca prompt keadaan 'terbuka': sistem yang meminta nama+kota, jawaban pertanyaan awal tetap ditulis model (dibuang bila data belum lengkap)", async () => {
    const x = await gateWorld(); void x;
    const t = await turn(() => jawab("Halo.", {}), "Halo, berapa harga KPK-CONTOH?");
    const p = sysPrompt(t.p.seen[0]!);
    expect(p).toContain("GERBANG NAMA+KOTA (D-48)");
    expect(p).not.toContain("GERBANG SELESAI");
    expect(p).not.toContain("PELANGGAN LAMA");
  });
  it("teks gerbang tidak memuat brief, tautan, atau alamat walau model meminta kirim_brief/alamat (kode membuang keluaran model pada giliran gerbang)", async () => {
    const x = await gateWorld({ alamatKantor: "Gedung Contoh, Jl. Mawar Fiktif 9" }); void x;
    const t = await turn(() => jawab("Alamat kami ada di bawah.", { ...HARGA, kirim_brief: true, sertakan_alamat: true }), "Alamat dan harga KPK-CONTOH di mana?");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(lastBody()).toBe(KE1);
    expect(answerSends()).toHaveLength(1); // tidak ada brief/lampiran/alamat terpisah
  });
});

describe("@tahap-4 gerbang D-48 kriteria 2: mengulang tanpa nama → teks ke-2; ke-3 dijawab 'Bapak/Ibu', tidak ada permintaan ke-3", () => {
  it("giliran 1 = teks ke-1, giliran 2 = teks ke-2 persis, giliran 3 = jawaban model (prompt GERBANG SELESAI); hitungan berhenti di 2", async () => {
    const x = await gateWorld(); void x;
    const t1 = await turn(() => jawab(JAWAB_HARGA, HARGA), "Berapa harga KPK-CONTOH?");
    expect(lastBody()).toBe(KE1);
    const t2 = await turn(() => jawab(JAWAB_HARGA, HARGA), "Berapa harganya?");
    expect(t2.r).toMatchObject({ status: "selesai" });
    expect(t2.p.seen).toHaveLength(1);
    expect(lastBody()).toBe(KE2);
    expect(await gateCount(t1.conv)).toBe(2);
    const t3 = await turn(() => jawab("Baik, Bapak/Ibu, KPK-CONTOH berlangsung online via Zoom. Apakah Bapak/Ibu pengurus koperasi?"), "Berapa harganya, ya?");
    expect(t3.r).toMatchObject({ status: "selesai" });
    expect(t3.p.seen).toHaveLength(1);
    expect(sysPrompt(t3.p.seen[0]!)).toContain("GERBANG SELESAI (D-48)");
    expect(lastBody()).toBe("Baik, Bapak/Ibu, KPK-CONTOH berlangsung online via Zoom. Apakah Bapak/Ibu pengurus koperasi?");
    expect(answerSends().map(bodyOf)).toEqual([KE1, KE2, lastBody()]);
    expect(await gateCount(t1.conv)).toBe(2); // tidak ada permintaan ke-3
  });
  it("setelah gerbang selesai, model yang MEMINTA nama/kota lagi diperbaiki sekali lalu ditahan (tidak pernah terkirim permintaan ke-3)", async () => {
    const x = await gateWorld(); void x;
    await turn(() => jawab("x", HARGA), "Berapa harga KPK-CONTOH?");
    await turn(() => jawab("x", HARGA), "Berapa harganya?");
    const t3 = await turn(() => jawab("Jadwal KPK-CONTOH tersedia. Boleh tahu nama dan kota Bapak/Ibu?"), "Mohon jawab saja");
    expect(t3.r).toMatchObject({ status: "ditahan", reason: "validasi:tanya_ulang" });
    expect(t3.p.seen).toHaveLength(2);
    expect(koreksi(t3.p.seen[1]!)).toContain("KOREKSI SISTEM");
    expect(answerSends().map(bodyOf)).toEqual([KE1, KE2]);
    expect(await gateCount(t3.conv)).toBe(2);
  });
});

describe("@tahap-4 gerbang D-48 kriteria 3: eskalasi langsung tanpa teks permintaan", () => {
  for (const [alasan, teks] of [["keluhan", "Saya kecewa, admin tidak membalas."], ["minta_manusia", "Tolong sambungkan ke manusia."], ["tanya_identitas", "Ini bot ya?"]] as const) {
    it(`pesan pertama '${alasan}' → eskalasi biasa; tidak ada teks permintaan nama+kota; hitungan gerbang tidak naik`, async () => {
      const x = await gateWorld(); void x;
      const t = await turn(() => eskalasi(alasan), teks);
      expect(t.r).toMatchObject({ status: "ditahan", reason: `eskalasi_model:${alasan}` });
      expect(t.p.seen).toHaveLength(1);
      expect(answerSends().map(bodyOf)).not.toContain(KE1);
      expect(mock.sends().map(bodyOf)).not.toContain(KE1);
      expect(await gateCount(t.conv)).toBeUndefined();
    });
  }
});

describe("@tahap-4 gerbang D-48 kriteria 4: nama+kota diberikan → pertanyaan awal yang tertunda dijawab dengan data persis + satu pertanyaan persyaratan", () => {
  it("giliran 1 (tanya harga) = teks ke-1; giliran 2 (nama+kota) = jawaban harga+tanggal dari JADWAL TERBUKA + SATU pertanyaan; data tersimpan; hitungan tetap 1", async () => {
    const x = await gateWorld(); void x;
    const t1 = await turn(() => jawab(JAWAB_HARGA, HARGA), "Berapa harga KPK-CONTOH?");
    expect(lastBody()).toBe(KE1);
    const t2 = await turn(() => jawab("Terima kasih, Bu Dewi, KPK-CONTOH batch B-1 berlangsung 20-22 Jan 2099. Investasinya Rp9.999.999; Bu Dewi pengurus koperasi?", { ...HARGA, sertakan_tautan: false, nama_pelanggan: "Dewi", kota_pelanggan: "Bandung" }), "Bu Dewi dari Bandung");
    expect(t2.r).toMatchObject({ status: "selesai" });
    expect(t2.p.seen).toHaveLength(1);
    const p = sysPrompt(t2.p.seen[0]!);
    expect(p).toContain("pertanyaan awal yang tertunda");
    expect(p).toContain("persyaratan dasar program dulu");
    expect(lastBody()).toBe("Terima kasih, Bu Dewi, KPK-CONTOH batch B-1 berlangsung 20-22 Jan 2099. Investasinya Rp9.999.999; Bu Dewi pengurus koperasi?");
    expect((lastBody().match(/\?/g) ?? []).length).toBe(1);
    expect(await factsOf(t1.conv)).toEqual({ nama: "Dewi", kota: "Bandung", kualifikasi: null });
    expect(await gateCount(t1.conv)).toBe(1);
  });
  it("harga yang dikarang model (tidak sama dengan JADWAL TERBUKA) tetap ditahan guard setelah gerbang lewat (kode, bukan prompt)", async () => {
    const x = await gateWorld(); void x;
    await turn(() => jawab("x", HARGA), "Berapa harga KPK-CONTOH?");
    const t2 = await turn(() => jawab("Terima kasih, Bu Dewi, investasinya Rp1.234.567. Bu Dewi pengurus koperasi?", { ...HARGA, sertakan_tautan: false, nama_pelanggan: "Dewi", kota_pelanggan: "Bandung" }), "Bu Dewi dari Bandung");
    expect(t2.r.status).toBe("ditahan");
    expect(answerSends().map(bodyOf)).toEqual([KE1]);
  });
});

describe("@tahap-4 gerbang D-48 kriteria 5: data sebagian → hanya yang kurang ditanyakan", () => {
  it("hanya nama (pelanggan menulis 'Bu Rina') → 'Terima kasih, Bu Rina 🙏 Boleh tahu Bu Rina dari kota mana?' (pola contoh C); dihitung permintaan berikutnya", async () => {
    const x = await gateWorld(); void x;
    const t1 = await turn(() => jawab(JAWAB_HARGA, HARGA), "Berapa harga KPK-CONTOH?");
    expect(lastBody()).toBe(KE1);
    const t2 = await turn(() => jawab("x", { nama_pelanggan: "Rina" }), "Saya Bu Rina");
    expect(lastBody()).toBe("Terima kasih, Bu Rina 🙏 Boleh tahu Bu Rina dari kota mana?");
    expect(lastBody()).toBe(CHELSEA_CONTOH_BALASAN[2]!.replaceAll("{nama}", "Rina"));
    expect(await gateCount(t1.conv)).toBe(2);
    const t3 = await turn(() => jawab("Terima kasih, Bu Rina, KPK-CONTOH berlangsung online via Zoom. Bu Rina bekerja di usaha pangan apa?", { kota_pelanggan: "Jakarta", nama_pelanggan: "Rina" }), "Dari Jakarta");
    expect(t3.r).toMatchObject({ status: "selesai" });
    expect(await factsOf(t1.conv)).toMatchObject({ nama: "Rina", kota: "Jakarta" });
    expect(await gateCount(t1.conv)).toBe(2);
    void t2;
  });
  it("hanya kota → 'Terima kasih 🙏 Boleh tahu dengan Bapak/Ibu siapa?'; nama tanpa Pak/Bu dari pelanggan → 'Bapak/Ibu <nama>' (tidak menebak jenis kelamin)", async () => {
    const x = await gateWorld(); void x;
    await turn(() => jawab("x", { kota_pelanggan: "Bandung" }), "Saya dari Bandung, harga KPK-CONTOH berapa?");
    expect(lastBody()).toBe("Terima kasih 🙏 Boleh tahu dengan Bapak/Ibu siapa?");
    await resetDb(); mock.reset(); resetAccessCacheForTests();
    const y = await gateWorld(); void y;
    await turn(() => jawab("x", { nama_pelanggan: "Dewi" }), "Nama saya Dewi, harga KPK-CONTOH?");
    expect(lastBody()).toBe("Terima kasih, Bapak/Ibu Dewi 🙏 Boleh tahu Bapak/Ibu Dewi dari kota mana?");
  });
  it("nilai yang tidak diketik pelanggan (halusinasi model) tidak dianggap data: gerbang tetap meminta teks ke-1", async () => {
    const x = await gateWorld(); void x;
    const t = await turn(() => jawab("x", { nama_pelanggan: "Andi", kota_pelanggan: "Surabaya" }), "Berapa harga KPK-CONTOH?");
    expect(lastBody()).toBe(KE1);
    expect(await factsOf(t.conv)).toEqual({ nama: null, kota: null, kualifikasi: null }); // hanya hitungan gerbang yang tercatat; tidak ada data palsu
  });
});

describe("@tahap-4 gerbang D-48 kriteria 6: pelanggan lama (riwayat > 30 hari) → gerbang dan urutan dilewati", () => {
  it("fixture riwayat sintetis > 30 hari → model menjawab langsung, tanpa teks permintaan; prompt PELANGGAN LAMA; hitungan gerbang tidak naik; guard kode tetap berlaku", async () => {
    const x = await gateWorld(); void x;
    const t1 = await turn(() => jawab("x", HARGA), "Halo kak");
    expect(lastBody()).toBe(KE1);
    await ownerQuery("update messages set received_at = received_at - interval '40 days' where conversation_id = $1", [t1.conv]);
    await ownerQuery("update conversation_customer_facts set gate_requests = 0 where conversation_id = $1", [t1.conv]);
    const t2 = await turn((n) => (n === 1 ? jawab("Boleh tahu nama dan kota, serta kualifikasi Bapak/Ibu?") : jawab("Jadwal KPK-CONTOH tersedia. Apakah Bapak/Ibu pengurus koperasi?")), "Mau tanya jadwal KPK-CONTOH");
    const p = sysPrompt(t2.p.seen[0]!);
    expect(p).toContain("PELANGGAN LAMA");
    expect(p).not.toContain("GERBANG NAMA+KOTA");
    expect(t2.p.seen).toHaveLength(2); // guard pertanyaan bertumpuk tetap memperbaiki
    expect(koreksi(t2.p.seen[1]!)).toContain("KOREKSI SISTEM");
    expect(lastBody()).toBe("Jadwal KPK-CONTOH tersedia. Apakah Bapak/Ibu pengurus koperasi?");
    expect(answerSends().map(bodyOf)).not.toContain(KE2);
  });
  it("riwayat hanya 10 hari → tetap pelanggan baru (gerbang berlaku)", async () => {
    const x = await gateWorld(); void x;
    const t1 = await turn(() => jawab("x", HARGA), "Halo kak");
    await ownerQuery("update messages set received_at = received_at - interval '10 days' where conversation_id = $1", [t1.conv]);
    await turn(() => jawab("x", HARGA), "Berapa harga KPK-CONTOH?");
    expect(answerSends().map(bodyOf)).toEqual([KE1, KE2]);
  });
});

describe("@tahap-4 gerbang D-48 kriteria 8 dan kendali konfigurasi", () => {
  it("agent TANPA teks gerbang (versi lama / dikosongkan) = gerbang mati: perilaku sebelum D-48, 0 hitungan", async () => {
    const x = await buildWorld(); void x;
    const t = await turn(() => jawab("Jadwal KPK-CONTOH tersedia. Boleh tahu nama dan kota asal Bapak/Ibu?"), "Mau tanya jadwal KPK-CONTOH");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(lastBody()).toBe("Jadwal KPK-CONTOH tersedia. Boleh tahu nama dan kota asal Bapak/Ibu?");
    expect(sysPrompt(t.p.seen[0]!)).not.toContain("GERBANG");
    expect(await gateCount(t.conv)).toBeUndefined();
  });
  it("hanya SATU teks terisi → gerbang tetap mati (kedua teks wajib)", async () => {
    const x = await buildWorld(async (a, team) => { await ownerQuery("update ai_agent_versions set config=$2 where id=$1", [a.versionId, JSON.stringify(AGENT_CONFIG(team, { teksTanyaNamaKota: KE1 }))]); }); void x;
    const t = await turn(() => jawab("Jadwal KPK-CONTOH tersedia. Ada yang lain?"), "Mau tanya jadwal KPK-CONTOH");
    expect(lastBody()).toBe("Jadwal KPK-CONTOH tersedia. Ada yang lain?");
    expect(await gateCount(t.conv)).toBeUndefined();
  });
  it("teks resmi yang melanggar penjaga akhir (mis. memuat tautan; versi disisipkan langsung) → ditahan gerbang:teks_ditolak, tidak terkirim", async () => {
    const x = await gateWorld({ teksTanyaNamaKota: "Halo, daftar di https://contoh.invalid/x ya, boleh tahu nama dan kota?" }); void x;
    const t = await turn(() => jawab("x", HARGA), "Berapa harga KPK-CONTOH?");
    expect(t.r.status).toBe("ditahan");
    expect(String((t.r as { reason?: string }).reason)).toMatch(/^gerbang:teks_ditolak:/);
    expect(answerSends()).toHaveLength(0);
    expect(await gateCount(t.conv)).toBeUndefined();
  });
});

describe("@tahap-4 contohBalasan Chelsea (disetujui pemilik): contoh berpenanda lolos SEMUA guard; versi buruk U19-prod/U20 tertahan", () => {
  const fill = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? `{${k}}`);
  const V = { program: "KPK-CONTOH", kode_batch: "B-1", tanggal: "20-22 Jan 2099", metode: "secara online via Zoom", investasi: "Rp9.999.999" };
  it("contoh A (pelanggan baru sudah memberi nama+kota): isi penanda dari data resmi → terkirim UTUH oleh pipeline (tanpa perbaikan)", async () => {
    const x = await gateWorld(); void x;
    await turn(() => jawab("x", HARGA), "Berapa harga KPK-CONTOH?");
    const teks = fill(CHELSEA_CONTOH_BALASAN[0]!, { ...V, nama: "Andi" }).replace("Pak Andi", "Pak Andi");
    const t = await turn(() => jawab(teks, { program: "KPK-CONTOH", kode_batch: "B-1", nama_pelanggan: "Andi", kota_pelanggan: "Bandung" }), "Pak Andi dari Bandung");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(1);
    expect(lastBody()).toBe(teks);
  });
  it("contoh E (pelanggan tidak memberi nama setelah 2× diminta, sapaan 'Bapak/Ibu') → terkirim UTUH", async () => {
    const x = await gateWorld(); void x;
    await turn(() => jawab("x", HARGA), "Berapa harga KPK-CONTOH?");
    await turn(() => jawab("x", HARGA), "Harganya?");
    const teks = fill(CHELSEA_CONTOH_BALASAN[3]!, V);
    const t = await turn(() => jawab(teks, { program: "KPK-CONTOH", kode_batch: "B-1" }), "Harganya berapa?");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(1);
    expect(lastBody()).toBe(teks);
  });
  it("contoh C = templat sebagian dari KODE (identik dengan contohBalasan C bila nama diisi)", () => {
    expect(CHELSEA_CONTOH_BALASAN[2]!.replaceAll("{nama}", "Rina")).toBe("Terima kasih, Bu Rina 🙏 Boleh tahu Bu Rina dari kota mana?");
  });
  it("versi BURUK U20 (menanyakan nama padahal sudah diketahui) → ditahan validasi:tanya_ulang setelah SATU perbaikan", async () => {
    const x = await gateWorld(); void x;
    await turn(() => jawab("x", HARGA), "Berapa harga KPK-CONTOH?");
    const t = await turn(() => jawab("Terima kasih, Pak Andi. Boleh tahu nama Bapak/Ibu?", { nama_pelanggan: "Andi", kota_pelanggan: "Bandung" }), "Pak Andi dari Bandung");
    expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:tanya_ulang" });
    expect(t.p.seen).toHaveLength(2);
  });
  it("versi BURUK U19-prod (pertanyaan bertumpuk: nama, kota, dan kualifikasi) → ditahan validasi:pertanyaan_bertumpuk setelah SATU perbaikan", async () => {
    const x = await buildWorld(); void x; // tanpa gerbang: jalur jawaban biasa
    const t = await turn(() => jawab("Halo, Bapak/Ibu. Jadwal KPK-CONTOH tersedia; boleh tahu nama, kota, dan kualifikasi Bapak/Ibu?"), "Halo, mau tanya jadwal KPK-CONTOH");
    expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:pertanyaan_bertumpuk" });
    expect(t.p.seen).toHaveLength(2);
  });
});

describe("@tahap-4 gerbang D-48 — perbaikan temuan review (kompensasi hitungan, pesan baru saat model berjalan, sapaan terakhir)", () => {
  it("kirim GAGAL PASTI (Meta menolak, http400) → jatah dikembalikan: hitungan kembali 0 dan permintaan berikutnya tetap teks ke-1 (bukan ke-2)", async () => {
    const x = await gateWorld(); void x;
    mock.sendMode = "http400";
    const t1 = await turn(() => jawab("x", HARGA), "Berapa harga KPK-CONTOH?");
    expect(t1.r.status).toBe("gagal");
    expect((await q("select status from messages where conversation_id=$1 and direction='keluar'", [t1.conv])).map((r) => r.status)).toEqual(["gagal"]);
    expect(await gateCount(t1.conv)).toBe(0);
    mock.sendMode = "ok";
    await turn(() => jawab("x", HARGA), "Halo, ada yang bisa bantu?");
    expect(lastBody()).toBe(KE1);
    expect(await gateCount(t1.conv)).toBe(1);
  });
  it("kirim BELUM PASTI (timeout; mungkin sudah diterima) → hitungan TETAP naik (kontrak #5: tanpa retry buta, tidak diulang sebagai permintaan baru)", async () => {
    const x = await gateWorld(); void x;
    mock.sendMode = "timeout";
    const t1 = await turn(() => jawab("x", HARGA), "Berapa harga KPK-CONTOH?");
    expect(t1.r.status).toBe("belum_pasti");
    expect(await gateCount(t1.conv)).toBe(1);
  });
  it("pesan pelanggan baru masuk SELAMA model berjalan (mis. nama+kota) → teks permintaan basi dibatalkan (digantikan_pesan_baru): 0 pesan terkirim, hitungan tidak naik; job pesan baru lalu dijawab dengan keadaan terbaru", async () => {
    const x = await gateWorld(); void x;
    await inbound({ text: "Berapa harga KPK-CONTOH?" });
    const conv = await convId((await q("select id from channels order by created_at limit 1"))[0]!.id as string);
    const job1 = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc limit 1", [conv]))[0]!.id as string;
    await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [job1]);
    const base = createMockProvider(() => jawab("x", HARGA));
    let injected = false;
    const slow: AiProvider = { ...base, complete: async (req: CompletionRequest) => { if (!injected) { injected = true; await inbound({ text: "Saya Budi dari Medan" }); } return base.complete(req); } } as AiProvider;
    const r = await runAutomationJob(job1, { provider: slow });
    expect(r).toMatchObject({ status: "dibatalkan" });
    expect((await q("select status_reason from automation_jobs where id=$1", [job1]))[0]!.status_reason).toBe("digantikan_pesan_baru");
    expect(answerSends()).toHaveLength(0);
    expect(await gateCount(conv)).toBeUndefined();
    const job2 = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' and id<>$2 order by created_at desc limit 1", [conv, job1]))[0]!.id as string;
    await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [job2]);
    const p2 = prov(() => jawab("Terima kasih, Pak Budi, KPK-CONTOH batch B-1 berlangsung 20-22 Jan 2099. Investasinya Rp9.999.999; Pak Budi pengurus koperasi?", { ...HARGA, sertakan_tautan: false, nama_pelanggan: "Budi", kota_pelanggan: "Medan" }));
    expect(await runAutomationJob(job2, { provider: p2.provider })).toMatchObject({ status: "selesai" });
    expect(answerSends().map(bodyOf)).toEqual(["Terima kasih, Pak Budi, KPK-CONTOH batch B-1 berlangsung 20-22 Jan 2099. Investasinya Rp9.999.999; Pak Budi pengurus koperasi?"]);
  });
  it("sapaan: penyebutan TERAKHIR menang ('Saya Pak Rina' lalu 'Maaf, saya Bu Rina' → Bu)", async () => {
    const { salutationFor } = await import("@/modules/automation/gerbang");
    expect(salutationFor("Rina", ["Saya Pak Rina", "Maaf, saya Bu Rina"])).toBe("Bu");
    expect(salutationFor("Rina", ["Saya Bu Rina, eh Pak Rina"])).toBe("Pak");
    expect(salutationFor("Rina", ["Nama saya Rina"])).toBe("Bapak/Ibu");
  });
});

describe("@tahap-4 R70-05 (keputusan pemilik 12 Des 2026, D-38 pilihan (i)): sapaan pada teks gerbang sebagian = tebakan model dari nama, KODE yang menyusun teks", () => {
  const sapa = async (nama: string, tebakan: unknown, pesan: string) => {
    await gateWorld();
    await turn(() => jawab("x", { nama_pelanggan: nama, sapaan_pelanggan: tebakan }), pesan);
    return lastBody();
  };
  it("kriteria 1: 'Saya Rina' + model \"Bu\" → 'Terima kasih, Bu Rina 🙏 Boleh tahu Bu Rina dari kota mana?' persis", async () => {
    expect(await sapa("Rina", "Bu", "Saya Rina, harga KPK-CONTOH berapa?")).toBe("Terima kasih, Bu Rina 🙏 Boleh tahu Bu Rina dari kota mana?");
  });
  it("kriteria 2: 'Saya Andi' + model \"Pak\" → 'Terima kasih, Pak Andi 🙏 Boleh tahu Pak Andi dari kota mana?'", async () => {
    expect(await sapa("Andi", "Pak", "Saya Andi, harga KPK-CONTOH berapa?")).toBe("Terima kasih, Pak Andi 🙏 Boleh tahu Pak Andi dari kota mana?");
  });
  it("kriteria 3: model null / nilai tidak sah (huruf kecil, 'Bapak/Ibu', kalimat, angka, objek) → 'Bapak/Ibu <nama>'", async () => {
    const bapakIbu = "Terima kasih, Bapak/Ibu Dewi 🙏 Boleh tahu Bapak/Ibu Dewi dari kota mana?";
    for (const v of [null, undefined, "pak", "bu", "BU", "Bapak/Ibu", "Ibu", "Pak Andi", "Bu\nPak", 1, true, { a: "Bu" }, ["Bu"], ""]) {
      await resetDb(); mock.reset(); resetAccessCacheForTests();
      expect(await sapa("Dewi", v, "Nama saya Dewi, harga KPK-CONTOH?"), `nilai ${JSON.stringify(v)}`).toBe(bapakIbu);
    }
  });
  it("kriteria 4: pelanggan menulis 'Bu Andi' sendiri, model menebak \"Pak\" → sebutan pelanggan menang: 'Bu Andi'", async () => {
    expect(await sapa("Andi", "Pak", "Saya Bu Andi, harga KPK-CONTOH berapa?")).toBe("Terima kasih, Bu Andi 🙏 Boleh tahu Bu Andi dari kota mana?");
  });
  it("kriteria 4b: koreksi pelanggan di pesan berikutnya ('Maaf, saya Pak Rina') mengalahkan tebakan model dan sebutan sebelumnya", async () => {
    await gateWorld();
    await turn(() => jawab("x", { nama_pelanggan: "Rina", sapaan_pelanggan: "Bu" }), "Saya Rina, harga KPK-CONTOH berapa?");
    expect(lastBody()).toBe("Terima kasih, Bu Rina 🙏 Boleh tahu Bu Rina dari kota mana?");
    await turn(() => jawab("x", { nama_pelanggan: "Rina", sapaan_pelanggan: "Bu" }), "Maaf, saya Pak Rina");
    expect(lastBody()).toBe("Terima kasih, Pak Rina 🙏 Boleh tahu Pak Rina dari kota mana?");
  });
  it("kriteria 5: teks resmi ke-1/ke-2, batas 2×, dan pengecualian eskalasi tidak berubah walau model menebak sapaan", async () => {
    await gateWorld();
    const t1 = await turn(() => jawab(JAWAB_HARGA, { ...HARGA, sapaan_pelanggan: "Bu" }), "Berapa harga KPK-CONTOH?");
    expect(lastBody()).toBe(KE1); // tanpa nama: sapaan_pelanggan tidak dipakai
    await turn(() => jawab(JAWAB_HARGA, { ...HARGA, sapaan_pelanggan: "Pak" }), "Berapa sih harganya?");
    expect(lastBody()).toBe(KE2);
    expect(await gateCount(t1.conv)).toBe(2);
    const t3 = await turn(() => jawab("Baik, Bapak/Ibu, KPK-CONTOH berlangsung online via Zoom. Apakah Bapak/Ibu pengurus koperasi?", { sapaan_pelanggan: "Bu" }), "Mohon jawab saja");
    expect(t3.r).toMatchObject({ status: "selesai" });
    expect(lastBody()).toBe("Baik, Bapak/Ibu, KPK-CONTOH berlangsung online via Zoom. Apakah Bapak/Ibu pengurus koperasi?");
    expect(await gateCount(t1.conv)).toBe(2); // tidak ada permintaan ke-3
    await resetDb(); mock.reset(); resetAccessCacheForTests();
    await gateWorld();
    const te = await turn(() => ok(JSON.stringify({ keputusan: "eskalasi", alasan: "minta_manusia", ringkasan: "r", sapaan_pelanggan: "Bu" })), "Saya mau bicara dengan staf");
    expect(te.r).toMatchObject({ status: "ditahan" });
    expect(answerSends()).toHaveLength(0); // eskalasi berjalan biasa, gerbang tidak mengirim apa pun
  });
  it("teks tetap disusun KODE: tebakan hanya mengganti satu kata; teks model dibuang dan nama tanpa kata 'Bu'/'Pak' di luar templat tidak muncul", async () => {
    await gateWorld();
    await turn(() => jawab("Halo Bu Rina, harga KPK-CONTOH Rp9.999.999.", { ...HARGA, nama_pelanggan: "Rina", sapaan_pelanggan: "Bu" }), "Saya Rina, harga KPK-CONTOH berapa?");
    expect(lastBody()).not.toMatch(/Rp|KPK-CONTOH/);
    expect(answerSends()).toHaveLength(1);
  });
  it("jalur jawaban biasa: perbaikan sapaan_nama memakai sapaan KODE (tebakan model, atau sebutan pelanggan bila ada) sebagai petunjuk", async () => {
    await buildWorld(async () => undefined); // agent tanpa teks gerbang: gerbang mati
    const SAPA = "Nama saya Rina, dari Bandung. Siapa yang menjabat sekarang?";
    const t = await turn((n) => (n === 1 ? jawab("Saat ini, Rina menjabat sebagai kepala.", { nama_pelanggan: "Rina", sapaan_pelanggan: "Bu" }) : jawab("Saat ini, Bu Rina menjabat sebagai kepala.", { nama_pelanggan: "Rina", sapaan_pelanggan: "Bu" })), SAPA);
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(koreksi(t.p.seen[1]!)).toContain('"Pak" atau "Bu"');
    expect(koreksi(t.p.seen[1]!)).toContain('gunakan "Bu Rina"');
    expect(lastBody()).toBe("Saat ini, Bu Rina menjabat sebagai kepala.");
  });
  it("petunjuk perbaikan: nama model yang berawalan gelar ('Bu Rina') tidak menghasilkan 'Bu Bu Rina'", async () => {
    await buildWorld(async () => undefined);
    const t = await turn((n) => (n === 1 ? jawab("Saat ini, Rina menjabat sebagai kepala.", { nama_pelanggan: "Bu Rina", sapaan_pelanggan: "Bu" }) : jawab("Saat ini, Bu Rina menjabat sebagai kepala.", { nama_pelanggan: "Rina", sapaan_pelanggan: "Bu" })), "Nama saya Bu Rina, dari Bandung. Siapa yang menjabat sekarang?");
    expect(t.p.seen).toHaveLength(2); // jawaban pertama menyebut nama tanpa gelar ⇒ satu perbaikan
    expect(koreksi(t.p.seen[1]!)).toContain('gunakan "Bu Rina"');
    expect(koreksi(t.p.seen[1]!)).not.toContain("Bu Bu");
  });
});
