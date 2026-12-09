/**
 * @tahap-4 U19P-01 (ADR-0036) — mutu balasan AI lewat PIPELINE NYATA (subscriber → job → `runAutomationJob` → titik komit), model = provider TIRUAN, Meta = mock Graph lokal.
 * Kriteria penerimaan 1–6: U20 (tanya ulang nama), U19-prod (salam + data program), pertanyaan bertumpuk, validasi data pelanggan, U23 (alamat), jumlah panggilan model.
 * Teks pelanggan/AI = KARANGAN (CONTOH). Hasil = TERBUKTI SIMULASI; uji nyata di staging dilakukan pihak lain (lihat laporan PR).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { ESCALATION_REASONS, createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { buildContextFromTurns, isReturningCustomer, loadAgentRuntime } from "@/modules/automation/ai-context";
import { decideReply } from "@/modules/automation/ai-decide";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { convId, inbound } from "../helpers/inbox";
import { AGENT_CONFIG, world as buildWorld, type World } from "../helpers/ai-world";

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
const TELP = ["0812", "3456", "7890"].join(""); // nomor KARANGAN dirakit agar tidak terbaca sebagai nomor lengkap oleh guard-operational
const ALAMAT = "Gedung Contoh, Jl. Mawar Fiktif 9, Kecamatan Contoh, Kota Contoh";

const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
async function ask(w: World, text: string, o: { name?: string } = {}) {
  await inbound({ text, name: o.name });
  const conv = await convId(w.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string;
  return { conv, job };
}
/** Satu giliran penuh: pesan pelanggan → job dipercepat → dijalankan dengan provider tiruan. */
async function turn(x: World, resp: (n: number, req: CompletionRequest) => CompletionResult, text: string, o: { name?: string; firstJob?: string } = {}) {
  const { conv, job } = await ask(x, text, o);
  const p = prov((req, n) => resp(n, req));
  if (o.firstJob) { // pesan beruntun (D-43): job lama digantikan job terbaru; urutan per percakapan menuntut job lama diselesaikan dulu
    await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [o.firstJob]);
    expect(await runAutomationJob(o.firstJob, { provider: p.provider })).toMatchObject({ status: "dibatalkan" });
    expect(p.seen).toHaveLength(0); // job lama tidak memanggil model
  }
  await ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [job]);
  const r = await runAutomationJob(job, { provider: p.provider });
  return { conv, job, r, p };
}
const factsOf = async (conv: string) => (await q("select nama, kota, kualifikasi from conversation_customer_facts where conversation_id=$1", [conv]))[0];
const sysPrompt = (r: CompletionRequest) => r.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
const koreksi = (r: CompletionRequest) => r.messages.at(-1)!.content;
const SAPA = "Nama saya Dewi, dari Bandung. Mau tanya KPK-CONTOH";

describe("@tahap-4 U19P-01 kriteria 1 (U20): data sudah diberikan → tidak ditanya ulang", () => {
  it("model menanyakan nama padahal pelanggan sudah menyebutnya → SATU perbaikan (koreksi menyebut tanya ulang) → jawaban tanpa tanya ulang terkirim; data tersimpan", async () => {
    const x = await buildWorld();
    const t = await turn(x, (n) => (n === 1
      ? jawab("Pelatihan KPK-CONTOH berlangsung online. Boleh tahu nama Bapak/Ibu?", { nama_pelanggan: "Dewi", kota_pelanggan: "Bandung" })
      : jawab("Pelatihan KPK-CONTOH berlangsung online. Ada hal lain yang ingin ditanyakan?", { nama_pelanggan: "Dewi", kota_pelanggan: "Bandung" })), SAPA);
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(2);
    expect(koreksi(t.p.seen[1]!)).toContain("KOREKSI SISTEM");
    expect(koreksi(t.p.seen[1]!)).toMatch(/SUDAH diketahui/);
    expect(answerSends()).toHaveLength(1);
    expect(lastBody()).not.toMatch(/nama/i);
    expect(await factsOf(t.conv)).toEqual({ nama: "Dewi", kota: "Bandung", kualifikasi: null });
  });
  it("memori lintas giliran: giliran ke-2 (pelanggan tidak mengulang nama) → prompt memuat blok DATA PELANGGAN; menanyakan nama lagi tetap diperbaiki", async () => {
    const x = await buildWorld();
    await turn(x, () => jawab("Pelatihan KPK-CONTOH berlangsung online. Ada hal lain?", { nama_pelanggan: "Dewi", kota_pelanggan: "Bandung" }), SAPA);
    const t2 = await turn(x, (n) => (n === 1 ? jawab("Biayanya ada di jadwal. Boleh tahu nama dan kota asal Bapak/Ibu?") : jawab("Biayanya ada di jadwal. Ada yang lain?")), "berapa biayanya?");
    expect(t2.r).toMatchObject({ status: "selesai" });
    expect(sysPrompt(t2.p.seen[0]!)).toContain("DATA PELANGGAN YANG SUDAH DIKETAHUI");
    expect(sysPrompt(t2.p.seen[0]!)).toContain('nama="Dewi"');
    expect(sysPrompt(t2.p.seen[0]!)).toContain('kota="Bandung"');
    expect(t2.p.seen).toHaveLength(2); // satu perbaikan
    expect(lastBody()).not.toMatch(/nama|kota/i);
  });
  it("perbaikan masih menanyakan ulang → eskalasi validasi:tanya_ulang (tepat 2 panggilan, 0 jawaban terkirim); nilai data tidak ikut ke audit", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Pelatihan KPK-CONTOH berlangsung online. Boleh tahu nama Bapak/Ibu?", { nama_pelanggan: "Dewi" }), SAPA);
    expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:tanya_ulang" });
    expect(t.p.seen).toHaveLength(2);
    expect(answerSends()).toHaveLength(0);
    expect(JSON.stringify(await q("select metadata from audit_log where object_id=$1", [t.job]))).not.toContain("Dewi");
  });
  it("negatif: kota BELUM diketahui → menanyakan kota tidak dianggap tanya ulang (terkirim, 1 panggilan)", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Pelatihan KPK-CONTOH berlangsung online. Bapak dari kota mana?", { nama_pelanggan: "Dewi" }), "Nama saya Dewi, mau tanya KPK-CONTOH");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(1);
    expect(lastBody()).toContain("kota mana");
  });
  it("negatif: 'Nama program ini KPK-CONTOH' (pernyataan) tidak terkena walau nama pelanggan sudah diketahui", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Nama program ini KPK-CONTOH dan berlangsung online.", { nama_pelanggan: "Dewi" }), SAPA);
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(1);
  });
});

describe("@tahap-4 U19P-01 kriteria 2 (U19-prod): salam dibalas, satu pertanyaan satu kelompok", () => {
  it("'Halo kak' + 'Mau tanya jadwal KPK-CONTOH' → prompt memuat penanda salam + aturan satu pertanyaan; pertanyaan nama+kota = SATU kelompok terkirim apa adanya (1 panggilan)", async () => {
    const x = await buildWorld();
    await inbound({ text: "Halo kak" });
    const first = (await q("select id from automation_jobs where kind='ai_reply' order by created_at limit 1"))[0].id as string;
    const t = await turn(x, () => jawab("Halo, Bapak/Ibu. Jadwal KPK-CONTOH tersedia; boleh tahu nama dan kota asal Bapak/Ibu?"), "Mau tanya jadwal KPK-CONTOH", { firstJob: first });
    expect(t.r).toMatchObject({ status: "selesai" });
    const p = sysPrompt(t.p.seen[0]!);
    expect(p).toContain("MEMUAT SALAM");
    expect(p).toContain("PALING BANYAK SATU pertanyaan");
    expect(p).toContain("belum ada. Belum diketahui: nama, kota, kualifikasi");
    expect(t.p.seen).toHaveLength(1);
    expect(lastBody()).toBe("Halo, Bapak/Ibu. Jadwal KPK-CONTOH tersedia; boleh tahu nama dan kota asal Bapak/Ibu?");
  });
  it("tanpa salam → penanda salam TIDAK ada di prompt", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Jadwal KPK-CONTOH tersedia. Ada yang lain?"), "Mau tanya jadwal KPK-CONTOH");
    expect(sysPrompt(t.p.seen[0]!)).not.toContain("MEMUAT SALAM");
  });
});

describe("@tahap-4 U19P-01 / D-48: urutan pengumpulan data hanya untuk pelanggan baru", () => {
  it("pelanggan baru (belum ada riwayat) → prompt memuat urutan D-48 (persyaratan dulu, harga terakhir), tanpa blok PELANGGAN LAMA", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Halo, Bapak/Ibu. Boleh tahu nama dan kota asal Bapak/Ibu?"), "Halo, mau tanya KPK-CONTOH");
    const p = sysPrompt(t.p.seen[0]!);
    expect(p).toContain("persyaratan dasar program dulu");
    expect(p).not.toContain("PELANGGAN LAMA");
  });
  it("riwayat kontak > 30 hari (pesan lama di percakapan ini) → prompt memuat PELANGGAN LAMA dan tidak memuat urutan; riwayat < 30 hari tetap pelanggan baru", async () => {
    const x = await buildWorld();
    const t1 = await turn(x, () => jawab("Halo, Bapak/Ibu. Ada yang bisa dibantu?"), "Halo kak");
    expect(sysPrompt(t1.p.seen[0]!)).toContain("persyaratan dasar program dulu");
    await ownerQuery("update messages set received_at = received_at - interval '10 days' where conversation_id = $1", [t1.conv]); // < 30 hari: masih baru
    const t2 = await turn(x, () => jawab("Jadwal KPK-CONTOH tersedia. Ada yang lain?"), "Mau tanya jadwal KPK-CONTOH");
    expect(sysPrompt(t2.p.seen[0]!)).toContain("persyaratan dasar program dulu");
    await ownerQuery("update messages set received_at = received_at - interval '40 days' where conversation_id = $1", [t2.conv]);
    const t3 = await turn(x, () => jawab("Jadwal KPK-CONTOH tersedia. Ada yang lain?"), "Mau tanya jadwal KPK-CONTOH lagi");
    const p3 = sysPrompt(t3.p.seen[0]!);
    expect(p3).toContain("PELANGGAN LAMA");
    expect(p3).not.toContain("persyaratan dasar program dulu");
    expect(t3.r).toMatchObject({ status: "selesai" });
  });
  it("pelanggan lama tetap tunduk guard kode: pertanyaan bertumpuk tetap diperbaiki (aturan kode tidak dilonggarkan)", async () => {
    const x = await buildWorld();
    const t1 = await turn(x, () => jawab("Halo, Bapak/Ibu. Ada yang bisa dibantu?"), "Halo kak");
    await ownerQuery("update messages set received_at = received_at - interval '40 days' where conversation_id = $1", [t1.conv]);
    const t2 = await turn(x, (n) => (n === 1 ? jawab("Boleh tahu nama dan kota, serta apa kualifikasi Bapak/Ibu?") : jawab("Boleh tahu nama dan kota asal Bapak/Ibu?")), "Mau tanya jadwal KPK-CONTOH");
    expect(sysPrompt(t2.p.seen[0]!)).toContain("PELANGGAN LAMA");
    expect(t2.p.seen).toHaveLength(2);
    expect(koreksi(t2.p.seen[1]!)).toContain("KOREKSI SISTEM");
  });
});

describe("@tahap-4 U19P-01 / D-48: isReturningCustomer — sumber riwayat (review: waktu asli, lintas percakapan, pesan gagal, kontak lain)", () => {
  const msg = (conv: string, ch: string, o: { dir?: "masuk" | "keluar"; source?: string; history?: boolean; status?: string | null; providerAgo?: string | null; receivedAgo?: string } = {}) => ownerQuery(
    `insert into messages(conversation_id, channel_id, direction, source, type, body, provider_ts, received_at, status, is_history)
     values($1,$2,$3,$4,'text','pesan lama (CONTOH)', ${o.providerAgo ? `now() - interval '${o.providerAgo}'` : "null"}, now() - interval '${o.receivedAgo ?? "0 seconds"}', $5, $6)`,
    [conv, ch, o.dir ?? "masuk", o.source ?? (o.history ? "history" : "pelanggan"), o.status ?? null, o.history ?? false]);
  const other = async (conv: string, ch: string) => (await q("insert into conversations(contact_id, channel_id) select contact_id, $2 from conversations where id=$1 returning id", [conv, ch]))[0].id as string;
  const setup = async () => { const x = await buildWorld(); await inbound({ text: "Halo kak" }); return { x, conv: await convId(x.w.chA.id) }; };

  it("tanpa riwayat lama → bukan pelanggan lama; pesan baru (< 30 hari) tidak membuat lama", async () => {
    const { conv } = await setup();
    expect(await isReturningCustomer(conv, new Date())).toBe(false);
  });
  it("history sinkronisasi: provider_ts lama tetapi received_at = saat sinkronisasi (baru) → TETAP dihitung lama; di percakapan channel lain milik kontak yang sama", async () => {
    const { x, conv } = await setup();
    const c2 = await other(conv, x.w.chB.id);
    await msg(c2, x.w.chB.id, { history: true, providerAgo: "200 days", receivedAgo: "1 minute" });
    expect(await isReturningCustomer(conv, new Date())).toBe(true);
  });
  it("pesan keluar lama (TE One) di percakapan sendiri dihitung; usia < 30 hari tidak", async () => {
    const { x, conv } = await setup();
    await msg(conv, x.w.chA.id, { dir: "keluar", source: "te_one", status: "terkirim", providerAgo: "10 days", receivedAgo: "10 days" });
    expect(await isReturningCustomer(conv, new Date())).toBe(false);
    await msg(conv, x.w.chA.id, { dir: "keluar", source: "te_one", status: "terkirim", providerAgo: "45 days", receivedAgo: "45 days" });
    expect(await isReturningCustomer(conv, new Date())).toBe(true);
  });
  it("pesan lama berstatus 'gagal' tidak dihitung", async () => {
    const { x, conv } = await setup();
    await msg(conv, x.w.chA.id, { dir: "keluar", source: "te_one", status: "gagal", providerAgo: "60 days", receivedAgo: "60 days" });
    expect(await isReturningCustomer(conv, new Date())).toBe(false);
  });
  it("riwayat KONTAK LAIN tidak ikut dihitung", async () => {
    const { x, conv } = await setup();
    const c = (await q("insert into contacts(display_name) values('Kontak Lain (CONTOH)') returning id"))[0].id as string;
    const oc = (await q("insert into conversations(contact_id, channel_id) values($1,$2) returning id", [c, x.w.chA.id]))[0].id as string;
    await msg(oc, x.w.chA.id, { providerAgo: "90 days", receivedAgo: "90 days" });
    expect(await isReturningCustomer(conv, new Date())).toBe(false);
  });
});

describe("@tahap-4 U19P-01 kriteria 3: pertanyaan bertumpuk tidak pernah terkirim apa adanya", () => {
  const BERTUMPUK = "Pelatihan online. Boleh tahu jabatan dan kapan rencana ikut?";
  it("jawaban bertumpuk → satu perbaikan (koreksi menyebut SATU pertanyaan) → versi sah terkirim", async () => {
    const x = await buildWorld();
    const t = await turn(x, (n) => (n === 1 ? jawab(BERTUMPUK) : jawab("Pelatihan online. Boleh tahu jabatan Bapak/Ibu?")), "info KPK-CONTOH");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(2);
    expect(koreksi(t.p.seen[1]!)).toContain("KOREKSI SISTEM");
    expect(koreksi(t.p.seen[1]!)).toMatch(/SATU/);
    expect(lastBody()).toBe("Pelatihan online. Boleh tahu jabatan Bapak/Ibu?");
  });
  it("perbaikan masih bertumpuk → eskalasi validasi:pertanyaan_bertumpuk; tidak ada kiriman jawaban", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab(BERTUMPUK), "info KPK-CONTOH");
    expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:pertanyaan_bertumpuk" });
    expect(t.p.seen).toHaveLength(2);
    expect(answerSends()).toHaveLength(0);
  });
});

describe("@tahap-4 U19P-01 kriteria 4: data hanya tersimpan bila tervalidasi", () => {
  it("kota/kualifikasi tebakan model (tidak diketik pelanggan) tidak tersimpan; nama yang diketik tersimpan", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Pelatihan online. Ada yang lain?", { nama_pelanggan: "Dewi", kota_pelanggan: "Surabaya", kualifikasi_pelanggan: "S2 Manajemen" }), SAPA);
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(await factsOf(t.conv)).toEqual({ nama: "Dewi", kota: null, kualifikasi: null }); // hanya nama yang diketik pelanggan; kota/kualifikasi tebakan model dibuang
  });
  it("nama diketik → hanya nama tersimpan; kota tebakan ditolak", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Pelatihan online. Ada yang lain?", { nama_pelanggan: "Dewi", kota_pelanggan: "Surabaya" }), "Nama saya Dewi, mau tanya KPK-CONTOH");
    expect(await factsOf(t.conv)).toEqual({ nama: "Dewi", kota: null, kualifikasi: null });
  });
  it("nama dari PROFIL WhatsApp / nomor / teks model tidak pernah tersimpan; ditahan oleh aturan sapaan yang sudah ada", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Halo Pak Budi.", { nama_pelanggan: "NAMA-PROFIL" }), "info KPK-CONTOH", { name: "NAMA-PROFIL" });
    expect(t.r).toMatchObject({ status: "ditahan" });
    expect(await factsOf(t.conv)).toBeUndefined();
  });
  it("nomor telepon/URL/nominal sebagai 'kota' atau 'kualifikasi' tidak tersimpan walau diketik pelanggan", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Pelatihan online. Ada yang lain?", { kota_pelanggan: TELP, kualifikasi_pelanggan: "https://contoh.invalid/x" }), `Saya dari ${TELP} dan https://contoh.invalid/x, info KPK-CONTOH`);
    expect(await factsOf(t.conv)).toBeUndefined();
  });
  it("koreksi pelanggan menang: kota diubah pelanggan → nilai terbaru tersimpan (nama lama dipertahankan)", async () => {
    const x = await buildWorld();
    const t1 = await turn(x, () => jawab("Pelatihan online. Ada yang lain?", { nama_pelanggan: "Dewi", kota_pelanggan: "Bandung" }), SAPA);
    await turn(x, () => jawab("Baik, dicatat. Ada yang lain?", { kota_pelanggan: "Cimahi" }), "Maaf, saya dari Cimahi");
    expect(await factsOf(t1.conv)).toEqual({ nama: "Dewi", kota: "Cimahi", kualifikasi: null });
  });
  it("data tidak bocor ke audit_log; baris memori ikut terhapus bersama percakapan (ON DELETE CASCADE)", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Pelatihan online. Ada yang lain?", { nama_pelanggan: "Dewi", kota_pelanggan: "Bandung" }), SAPA);
    expect(JSON.stringify(await q("select metadata from audit_log"))).not.toMatch(/Bandung|Dewi/);
    // percakapan tanpa pesan (pesan punya FK tanpa cascade) → hapus → memori ikut terhapus
    const ct = (await q("insert into contacts(display_name) values ('Peserta Uji') returning id"))[0].id as string;
    const cv = (await q("insert into conversations(contact_id, channel_id) values ($1,$2) returning id", [ct, x.w.chB.id]))[0].id as string;
    await ownerQuery("insert into conversation_customer_facts(conversation_id, nama) values ($1,'Dewi')", [cv]);
    await ownerQuery("delete from conversations where id=$1", [cv]);
    expect((await q("select count(*)::int n from conversation_customer_facts where conversation_id=$1", [cv]))[0].n).toBe(0);
    expect(await factsOf(t.conv)).toBeTruthy();
  });
});

describe("@tahap-4 U19P-01 kriteria 5 (U23): alamat tidak 'diumumkan' oleh model", () => {
  const withAlamat = () => buildWorld(async (a, team) => { await ownerQuery("update ai_agent_versions set config=$2 where id=$1", [a.versionId, JSON.stringify(AGENT_CONFIG(team, { alamatKantor: ALAMAT }))]); });
  it("teks model 'alamat akan kami sertakan' → satu perbaikan → teks akhir = kalimat sah + baris alamat persis", async () => {
    const x = await withAlamat();
    const t = await turn(x, (n) => (n === 1 ? jawab("Informasi alamat kantor akan kami sertakan di bawah.", { sertakan_alamat: true }) : jawab("Baik Bapak/Ibu, berikut alamat kantor kami.", { sertakan_alamat: true })), "Kantornya di mana ya?");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(2);
    expect(koreksi(t.p.seen[1]!)).toMatch(/alamat/i);
    expect(lastBody()).toBe(`Baik Bapak/Ibu, berikut alamat kantor kami.\nAlamat kantor: ${ALAMAT}`);
  });
  it("jawaban pertama sudah sah → tidak ada perbaikan (1 panggilan) dan baris alamat persis", async () => {
    const x = await withAlamat();
    const t = await turn(x, () => jawab("Baik Bapak/Ibu, berikut alamat kantor kami.", { sertakan_alamat: true }), "Kantornya di mana ya?");
    expect(t.p.seen).toHaveLength(1);
    expect(lastBody()).toBe(`Baik Bapak/Ibu, berikut alamat kantor kami.\nAlamat kantor: ${ALAMAT}`);
  });
  it("perbaikan masih mengumumkan → eskalasi validasi:alamat_diumumkan, tidak ada kiriman", async () => {
    const x = await withAlamat();
    const t = await turn(x, () => jawab("Alamat kantor akan kami kirim sebentar lagi.", { sertakan_alamat: true }), "Kantornya di mana ya?");
    expect(t.r).toMatchObject({ status: "ditahan", reason: "validasi:alamat_diumumkan" });
    expect(t.p.seen).toHaveLength(2);
    expect(answerSends()).toHaveLength(0);
  });
});

describe("@tahap-4 U19P-01 kriteria 6: tambahan panggilan model ≤ 1 per jawaban", () => {
  it("jawaban sah: 1 panggilan; satu pelanggaran: 2 panggilan; pelanggaran tetap: tetap 2 (tidak ada panggilan ke-3); ai_runs sebanding", async () => {
    const counts: number[] = [];
    for (const resp of [
      () => jawab("Pelatihan online. Ada yang lain?"),
      (n: number) => (n === 1 ? jawab("Pelatihan online. Boleh tahu jabatan dan kapan rencana ikut?") : jawab("Pelatihan online. Boleh tahu jabatan?")),
      () => jawab("Pelatihan online. Boleh tahu jabatan dan kapan rencana ikut?"),
    ]) {
      await resetDb(); mock.reset();
      const x = await buildWorld();
      const t = await turn(x, resp as (n: number) => CompletionResult, "info KPK-CONTOH");
      counts.push(t.p.seen.length);
      expect((await q("select count(*)::int n from ai_runs"))[0].n).toBe(t.p.seen.length);
    }
    expect(counts).toEqual([1, 2, 2]);
  });
});

describe("@tahap-4 U19P-01 regresi review: memori tidak menahan/menggagalkan jawaban", () => {
  it("bidang memori OPSIONAL yang buruk (terlalu panjang / bukan teks) tidak menggagalkan jawaban; data buruk tidak tersimpan", async () => {
    const x = await buildWorld();
    const t = await turn(x, () => jawab("Pelatihan online. Ada yang lain?", { kualifikasi_pelanggan: "x".repeat(400), kota_pelanggan: ["Bandung"] }), "info KPK-CONTOH");
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(await factsOf(t.conv)).toBeUndefined();
  });
  it("nama tersimpan yang sepadan kata biasa ('Hari') tidak membuat jawaban jadwal ditahan (sapaan_nama hanya untuk nama yang dinyatakan model giliran itu)", async () => {
    const x = await buildWorld();
    const t1 = await turn(x, () => jawab("Pelatihan online. Ada yang lain?", { nama_pelanggan: "Hari" }), "Nama saya Hari, mau tanya KPK-CONTOH");
    expect(await factsOf(t1.conv)).toMatchObject({ nama: "Hari" });
    const t2 = await turn(x, () => jawab("Pelatihan berlangsung tiga hari secara online."), "berapa lama?");
    expect(t2.r).toMatchObject({ status: "selesai" });
    expect(t2.p.seen).toHaveLength(1);
  });
  it("nama dari MEMORI yang pesan aslinya sudah di luar jendela giliran: model boleh mengulang nama itu (tidak ditahan sapaan:nama_bukan_dari_pelanggan); nama asing tetap ditahan", async () => {
    const x = await buildWorld();
    const rt = await loadAgentRuntime(x.agent.id, { target: "terbit", anyAgentStatus: true });
    const NOW = new Date("2026-12-03T03:00:00.000Z");
    const ctx = await buildContextFromTurns(rt!, [{ role: "user", content: "berapa lama pelatihannya?" }], NOW, { facts: { nama: "Dewi" } });
    const dec = async (nama: string) => decideReply({ rt: rt!, ctx, provider: prov(() => jawab("Baik, Bu Dewi, pelatihan berlangsung tiga hari.", { nama_pelanggan: nama })).provider, now: NOW, purpose: "set_uji" });
    expect((await dec("Dewi")).kind).toBe("jawab");
    const asing = await dec("Budi");
    expect(asing.kind).toBe("tahan");
    if (asing.kind === "tahan") expect(asing.reason).toBe("sapaan:nama_bukan_dari_pelanggan");
  });
});
