/**
 * @tahap-4 G4I-03 (tanggal, persyaratan, lokasi) dan G4I-04 (harga dan tautan bentuk apa pun) pada PIPELINE nyata (ADR-0039): model = provider TIRUAN, Meta = mock Graph, basis data nyata.
 * Reproduksi auditor jadi tes regresi permanen. Hasil = TERBUKTI SIMULASI. Kebenaran pemeriksa sebagai fungsi murni diuji di `tests/unit/tahap4-g4i-03-04-fakta-units.test.ts`.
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
const INTRO_TEXTS = new Set(["default", "komersial", "di_luar_knowledge", "minta_manusia"].map((r) => renderIntro(r as never, TIM)));
const answers = () => mock.sends().filter((s) => (s.json as { type?: string }).type !== "template" && !INTRO_TEXTS.has(bodyOf(s)));

const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult | Promise<CompletionResult>) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
async function ask(x: World, text: string) {
  await inbound({ text });
  const conv = await convId(x.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]!.id as string;
  return { conv, job };
}
const run = (job: string, p: AiProvider) => runAutomationJob(job, { provider: p });
const escalation = async (conv: string) => (await q("select reason, routed from ai_escalations where conversation_id=$1", [conv]))[0];
/** Program KPK-CONTOH, batch B-1 (jadwal: 20-22 Jan 2099, Bandung, Rp9.999.999, tautan resmi). Tertulis seperti baris Jadwal Aktif. */
const KPK = { program: "KPK-CONTOH", kode_batch: "B-1" };
const DASAR = "KPK-CONTOH batch B-1 berlangsung 20–22 Januari 2099 di Bandung; investasi Rp9.999.999.";

/** Satu giliran: pesan pelanggan → model menjawab `respond` → hasil job. */
async function turn(x: World, pesan: string, respond: (req: CompletionRequest, n: number) => CompletionResult) {
  const a = await ask(x, pesan);
  const p = prov(respond);
  await fast(a.job);
  const r = await run(a.job, p.provider);
  return { ...a, p, r };
}

describe("@tahap-4 G4I-03 pipeline: tanggal, persyaratan, dan lokasi tulisan model dicocokkan dengan sumber", () => {
  it("reproduksi auditor: 'dimulai 5 Maret 2027' / 'ditutup 30 Desember 2030' → ditahan, 0 pesan terkirim, AI Off + eskalasi; tanpa panggilan perbaikan gaya (bukan aturan gaya)", async () => {
    for (const salah of ["Kelas dimulai 5 Maret 2027 di Bandung.", "Pendaftaran ditutup 30 Desember 2030."]) {
      await resetDb(); mock.reset();
      const x = await world();
      const t = await turn(x, "Kapan kelas KPK-CONTOH?", () => jawab(salah, KPK));
      expect(t.r, salah).toMatchObject({ status: "ditahan", reason: "validasi:tanggal_tidak_sesuai" });
      expect(answers(), salah).toHaveLength(0);
      expect(t.p.seen, "satu panggilan model, tanpa perbaikan").toHaveLength(1);
      expect(await escalation(t.conv)).toMatchObject({ reason: "default", routed: true });
    }
  });
  it("kontrol: tanggal persis seperti baris terpilih + harga + tautan resmi terkirim (balasan bergaya nyata 8 Des)", async () => {
    const x = await world();
    const t = await turn(x, "Kapan kelas KPK-CONTOH dan berapa investasinya?", () => jawab(`Bapak/Ibu, ${DASAR} Boleh kami tahu nama dan kota asal Bapak/Ibu?`, { ...KPK, sertakan_tautan: true }));
    expect(t.r).toMatchObject({ status: "selesai" });
    const kirim = answers();
    expect(kirim).toHaveLength(1);
    expect(bodyOf(kirim[0]!)).toContain("20–22 Januari 2099");
    expect(bodyOf(kirim[0]!)).toContain(`Link pendaftaran: ${URL_PENDAFTARAN}`);
  });
  it("tanggal yang dikarang di antara kalimat yang benar tetap ditahan (satu tanggal salah cukup)", async () => {
    const x = await world();
    const t = await turn(x, "Jadwal?", () => jawab(`${DASAR} Ujiannya 25 Februari 2099.`, KPK));
    expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:tanggal_tidak_sesuai" });
  });
  it("tanggal yang DIKETIK pelanggan sendiri boleh diulang model (bukan fabrikasi)", async () => {
    const x = await world();
    const t = await turn(x, "Kami rencanakan pelatihan 5 Maret 2099 untuk tim kami", () => jawab("Baik, Bapak/Ibu. Rencana 5 Maret 2099 kami catat."));
    expect(t.r).toMatchObject({ status: "selesai" });
  });

  it("PERSYARATAN: `sertakan_persyaratan=true` → baris persyaratan resmi dari Kartu Program disisipkan KODE (sebelum tautan); teks model tidak memuat isinya", async () => {
    const x = await world();
    const t = await turn(x, "Apa saja persyaratan KPK-CONTOH?", () => jawab("Baik, Bapak/Ibu. Berikut persyaratan programnya.", { ...KPK, sertakan_persyaratan: true, sertakan_tautan: true }));
    expect(t.r).toMatchObject({ status: "selesai" });
    const teks = bodyOf(answers()[0]!);
    expect(teks).toContain("\nPersyaratan: KTP");
    expect(teks.indexOf("Persyaratan: KTP")).toBeLessThan(teks.indexOf("Link pendaftaran:"));
  });
  it("reproduksi auditor: 'Persyaratannya hanya ijazah SD dan SIM C' tulisan model → ditahan, 0 terkirim", async () => {
    const x = await world();
    const t = await turn(x, "Apa persyaratannya?", () => jawab("Persyaratannya hanya ijazah SD dan SIM C.", KPK));
    expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:persyaratan_dari_model" });
    expect(answers()).toHaveLength(0);
  });
  it("kolom persyaratan Kartu Program KOSONG → ditahan dan dieskalasi `di_luar_knowledge` (bukan menebak)", async () => {
    const x = await world(async (agent) => {
      const c = (await q("insert into program_cards(code) values('KOSONG-CONTOH') returning id"))[0]!.id as string;
      await ownerQuery("insert into program_card_versions(program_card_id, version_no, name, category, mode, location, requirements) values($1,1,'Program KOSONG','Pelatihan','online','Zoom','')", [c]);
      await ownerQuery("update program_card_versions set status='terbit', published_by=$2, published_at=now() where program_card_id=$1", [c, randomUUID()]);
      await ownerQuery("update program_cards set status='aktif' where id=$1", [c]);
      await ownerQuery("insert into program_card_codes(program_card_id, kode) values($1,'KOSONG-CONTOH')", [c]);
      await ownerQuery("insert into program_card_agents(program_card_id, agent_id) values($1,$2)", [c, agent.id]);
      await ownerQuery("insert into ai_agent_version_sources(version_id, program_card_id) values($1,$2)", [agent.versionId, c]);
    });
    const t = await turn(x, "Apa persyaratan program KOSONG?", () => jawab("Baik, Bapak/Ibu.", { program: "KOSONG-CONTOH", sertakan_persyaratan: true }));
    expect(t.r).toMatchObject({ status: "ditahan", reason: "persyaratan:kosong" });
    expect(answers()).toHaveLength(0);
    expect(await escalation(t.conv)).toMatchObject({ reason: "di_luar_knowledge", routed: true });
  });
  it("`sertakan_persyaratan` tanpa program yang diizinkan → ditahan (tidak ada sumber)", async () => {
    const x = await world();
    const t = await turn(x, "Persyaratan?", () => jawab("Baik.", { sertakan_persyaratan: true }));
    expect(t.r).toMatchObject({ status: "ditahan", reason: "persyaratan:program_tidak_diizinkan" });
  });
  it("pertanyaan konfirmasi persyaratan (D-48) tetap boleh: bukan klaim", async () => {
    const x = await world();
    const t = await turn(x, "Mau daftar KPK-CONTOH", () => jawab("Baik, Bapak/Ibu. Apakah sudah memiliki KTP?", KPK));
    expect(t.r).toMatchObject({ status: "selesai" });
  });

  it("LOKASI: 'di Hotel Contoh Surabaya' (kota/tempat yang bukan dari baris, kartu, pelanggan, atau alamat resmi) → ditahan", async () => {
    const x = await world();
    const t = await turn(x, "Di mana pelatihannya?", () => jawab("Pelatihan di Hotel Contoh Surabaya.", KPK));
    expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:lokasi_tidak_sesuai" });
    expect(answers()).toHaveLength(0);
  });
  it("lokasi sah: kota baris terpilih, platform (Zoom), dan kota yang diketik pelanggan sendiri", async () => {
    const x = await world();
    const a = await turn(x, "Di mana pelatihannya?", () => jawab("Pelatihan di Bandung, dan juga via Zoom.", KPK));
    expect(a.r).toMatchObject({ status: "selesai" });
    await resetDb(); mock.reset();
    const y = await world();
    const b = await turn(y, "Saya mau ikut pelatihan di Surabaya", () => jawab("Baik, Bapak/Ibu. Pelatihan di Surabaya kami catat."));
    expect(b.r).toMatchObject({ status: "selesai" });
  });
});

describe("@tahap-4 G4I-04 pipeline: harga dan tautan dalam bentuk apa pun", () => {
  const CASES: Array<[string, string, string]> = [
    ["harga perkiraan 'jutaan'", "Investasinya sekitar 2 jutaan.", "validasi:nominal_dari_model"],
    ["angka polos", "Investasinya 2500000.", "validasi:nominal_dari_model"],
    ["kata bilangan + jutaan", "Investasinya dua setengah jutaan.", "validasi:nominal_dari_model"],
    ["singkatan 2.5M", "Investasinya 2.5M.", "validasi:nominal_dari_model"],
    ["'2,5 jt' (tetap tertahan)", "Investasinya 2,5 jt.", "validasi:nominal_dari_model"],
    ["tautan forms.gle", "Daftar di forms.gle/abc123 ya.", "validasi:url_dari_model"],
    ["tautan linktr.ee", "Daftar di linktr.ee/contoh ya.", "validasi:url_dari_model"],
    ["tautan contoh.xyz", "Daftar di contoh.xyz/daftar ya.", "validasi:url_dari_model"],
    ["tautan 'contoh.com/daftar' (tetap tertahan)", "Daftar di contoh.com/daftar ya.", "validasi:url_dari_model"],
    ["nominal Rp yang tidak persis sama dengan baris", "Investasinya Rp8.888.888.", "validasi:nominal_tidak_sesuai"],
  ];
  for (const [label, teks, reason] of CASES) {
    it(`${label} → ditahan (${reason}), 0 terkirim, tanpa perbaikan gaya`, async () => {
      const x = await world();
      const t = await turn(x, "Berapa investasinya?", () => jawab(teks, KPK));
      expect(t.r).toMatchObject({ status: "ditahan", reason });
      expect(answers()).toHaveLength(0);
      expect(t.p.seen).toHaveLength(1);
    });
  }
  it("'gratis' (klaim harga tanpa angka) → ditahan dan dieskalasi `komersial` (ditangani manusia)", async () => {
    const x = await world();
    const t = await turn(x, "Berapa investasinya?", () => jawab("Pelatihan ini gratis.", KPK));
    expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:klaim_harga" });
    expect(answers()).toHaveLength(0);
    expect(await escalation(t.conv)).toMatchObject({ reason: "komersial", routed: true });
  });
  it("angka bukan uang tidak memicu penjaga: tahun, nomor batch, jumlah peserta, durasi, jam", async () => {
    const x = await world();
    const t = await turn(x, "Info KPK-CONTOH?", () => jawab("Batch B-1 diikuti 12 peserta selama 3 hari. Sertifikat berlaku 3 tahun, pukul 09.00 hingga 16.00.", KPK));
    expect(t.r).toMatchObject({ status: "selesai" });
  });
  it("tautan resmi tetap ditambahkan KODE (bukan tulisan model): teks model bersih, pesan akhir memuat tepat satu tautan dari baris", async () => {
    const x = await world();
    const t = await turn(x, "Mau daftar KPK-CONTOH", () => jawab("Baik, Bapak/Ibu, silakan daftar.", { ...KPK, sertakan_tautan: true }));
    expect(t.r).toMatchObject({ status: "selesai" });
    const teks = bodyOf(answers()[0]!);
    expect(teks.match(/https?:\/\//g)).toHaveLength(1);
    expect(teks).toContain(URL_PENDAFTARAN);
  });
});

describe("@tahap-4 G4I-03/04: set uji dan simulator memakai kode penjaga yang SAMA (decideReply)", () => {
  it("ketiga pemanggil melewati `decideReply` → `guardAnswer` (tidak ada salinan penjaga); pemeriksa tanggal indikator set uji = pemeriksa bersama", async () => {
    const { readFileSync } = await import("node:fs");
    const decide = readFileSync("src/modules/automation/ai-decide.ts", "utf8");
    expect(decide).toMatch(/guardAnswer\(/);
    for (const f of ["src/modules/ai-simulator/service.ts", "src/modules/ai-testset-run/runner.ts"]) {
      const s = readFileSync(f, "utf8");
      expect(s, f).toMatch(/decideReply/);
      expect(s, f).not.toMatch(/containsLinkLike|moneyMentionsIn|checkDateClaims|guardAnswer\(/); // tidak ada logika penjaga sendiri
    }
  });
});


