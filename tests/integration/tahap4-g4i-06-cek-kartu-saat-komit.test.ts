/**
 * @tahap-4 G4I-06 — Kartu Program yang diarsipkan (atau dinonaktifkan, berganti versi terbit, dicabut dari agent) SELAMA model berjalan tidak boleh lagi mengirim harga/tautan (ADR-0040).
 * Kontrak inti #6 (pemeriksaan ulang sebelum kirim otomatis): titik komit menilai ulang kartu yang dipakai jawaban, sama seperti baris jadwal yang sudah dibaca sesudah model.
 * Reproduksi auditor (audit Gate 4, sesi terpisah 24 Des 2026) = tes regresi permanen. Model = provider TIRUAN; Meta = mock Graph lokal; hasil = TERBUKTI SIMULASI.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { cardUnavailableReason } from "@/modules/automation/card-commit-check";
import { getDb } from "@/db/client";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { URL_PENDAFTARAN, addCard, reviseBatch, world, type World } from "../helpers/ai-world";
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
const intros = () => mock.sends().filter((s) => (s.json as { type?: string }).type !== "template" && INTRO_TEXTS.has(bodyOf(s)));
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const HARGA_DAN_TAUTAN = { program: "KPK-CONTOH", kode_batch: "B-1", sertakan_tautan: true };
const jawab = (teks: string, o: Record<string, unknown> = HARGA_DAN_TAUTAN) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult | Promise<CompletionResult>) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
async function ask(x: World, text = "Berapa biaya KPK-CONTOH dan bagaimana daftarnya?") {
  void x;
  await inbound({ text });
  const conv = await convId(x.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]!.id as string;
  return { conv, job };
}
const aiState = async (conv: string) => (await q("select ai_status, ai_off_reason from conversations where id=$1", [conv]))[0]!;
const escalations = (conv: string) => q("select reason, routed from ai_escalations where conversation_id=$1", [conv]);
/** Pesan keluar bersumber AI yang BUKAN pengantar eskalasi resmi (pengantar juga bersumber 'ai'): yaitu jawaban yang dicatat. */
const aiOutbound = async (conv: string) => (await q("select body from messages where conversation_id=$1 and direction='keluar' and source='ai'", [conv])).filter((r) => !INTRO_TEXTS.has(String(r.body))).length;
const cardId = async (kode = "KPK-CONTOH") => (await q("select p.id from program_cards p join program_card_codes c on c.program_card_id = p.id where c.kode=$1", [kode]))[0]!.id as string;

/** Satu putaran: pesan pelanggan → model berjalan; `selamaModel` dijalankan DI DALAM panggilan model (pemilik mengubah kartu pada saat itu) → hasil job. */
async function turn(x: World, selamaModel: () => Promise<void>, jawaban: CompletionResult = jawab("Investasinya Rp9.999.999, silakan daftar.")) {
  const { conv, job } = await ask(x);
  const p = prov(async () => { await selamaModel(); return jawaban; });
  await fast(job);
  const r = await runAutomationJob(job, { provider: p.provider });
  return { conv, job, r, p };
}

describe("@tahap-4 G4I-06 — kartu yang berubah selama model berjalan", () => {
  it("KONTROL: kartu tetap aktif → harga dan tautan resmi terkirim", async () => {
    const x = await world();
    const t = await turn(x, async () => undefined);
    expect(t.r).toMatchObject({ status: "selesai" });
    const kirim = answers();
    expect(kirim).toHaveLength(1);
    expect(bodyOf(kirim[0]!)).toContain("Rp9.999.999");
    expect(bodyOf(kirim[0]!)).toContain(`Link pendaftaran: ${URL_PENDAFTARAN}`);
    expect(await aiState(t.conv)).toMatchObject({ ai_status: "aktif" });
  });

  it("reproduksi auditor: kartu DIARSIPKAN selama model berjalan → 0 harga/tautan terkirim, jawaban tidak dicatat, job ditahan, dieskalasi ke tim (AI Off), tanpa panggilan model kedua", async () => {
    const x = await world();
    const id = await cardId();
    const t = await turn(x, async () => { await ownerQuery("update program_cards set status='diarsipkan' where id=$1", [id]); });
    expect(t.r).toMatchObject({ status: "ditahan", reason: "kartu_tidak_aktif:diarsipkan" });
    expect(answers()).toHaveLength(0);
    expect(mock.sends().map(bodyOf).join("\n")).not.toContain("Rp9.999.999");
    expect(mock.sends().map(bodyOf).join("\n")).not.toContain(URL_PENDAFTARAN);
    expect(await aiOutbound(t.conv)).toBe(0); // pesan jawaban tidak pernah dicatat
    expect(t.p.seen).toHaveLength(1); // tanpa retry buta
    expect(await aiState(t.conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect(await escalations(t.conv)).toMatchObject([{ reason: "default", routed: true }]);
    expect(intros()).toHaveLength(1); // pengantar resmi, bukan jawaban tentang program
    expect((await q("select status, status_reason from automation_jobs where id=$1", [t.job]))[0]).toMatchObject({ status: "ditahan", status_reason: "kartu_tidak_aktif:diarsipkan" });
  });

  it("kartu DINONAKTIFKAN (kembali ke draft), versi terbit DIGANTI, atau DICABUT dari agent selama model berjalan → ditahan dengan alasan masing-masing", async () => {
    const kasus: Array<[string, (id: string) => Promise<void>, string]> = [
      ["nonaktif", async (id) => { await ownerQuery("update program_cards set status='draft' where id=$1", [id]); }, "kartu_tidak_aktif:nonaktif"],
      ["versi terbit berganti", async (id) => {
        await ownerQuery("update program_card_versions set status='diganti' where program_card_id=$1 and status='terbit'", [id]);
        await ownerQuery("insert into program_card_versions(program_card_id, version_no, name, category, mode, location, requirements) values($1,2,'Program KPK-CONTOH','Pelatihan','online','Zoom','KTP')", [id]);
        await ownerQuery("update program_card_versions set status='terbit', published_by=$2, published_at=now() where program_card_id=$1 and version_no=2", [id, randomUUID()]); // pola resmi: versi baru lahir draft, lalu diterbitkan
      }, "kartu_tidak_aktif:versi_berubah"],
      ["dicabut dari agent", async (id) => { await ownerQuery("delete from program_card_agents where program_card_id=$1", [id]); }, "kartu_tidak_aktif:dicabut_dari_agent"],
    ];
    for (const [label, ubah, alasan] of kasus) {
      await resetDb(); mock.reset();
      const x = await world();
      const id = await cardId();
      const t = await turn(x, () => ubah(id));
      expect(t.r, label).toMatchObject({ status: "ditahan", reason: alasan });
      expect(answers(), label).toHaveLength(0);
      expect(await aiOutbound(t.conv), label).toBe(0);
      expect((await aiState(t.conv)).ai_status, label).toBe("off");
    }
  });

  it("kartu LAIN yang diarsipkan, atau jawaban yang tidak menyebut program, tidak menahan jawaban (hanya kartu yang DIPAKAI jawaban dinilai)", async () => {
    const x = await world(async (agent) => { await addCard(agent, "LAIN-CONTOH"); });
    const lain = await cardId("LAIN-CONTOH");
    const a = await turn(x, async () => { await ownerQuery("update program_cards set status='diarsipkan' where id=$1", [lain]); });
    expect(a.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
    await resetDb(); mock.reset();
    const x2 = await world();
    const id = await cardId();
    const b = await turn(x2, async () => { await ownerQuery("update program_cards set status='diarsipkan' where id=$1", [id]); }, jawab("Terima kasih, Bapak/Ibu. Ada yang bisa kami bantu?", { program: null, sertakan_tautan: false }));
    expect(b.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
  });

  it("KONTROL jadwal: baris jadwal yang ditutup pada saat yang sama sudah ditahan (perilaku lama tidak berubah)", async () => {
    const x = await world();
    const t = await turn(x, async () => { await reviseBatch("cutoff_at = now() - interval '1 hour'"); }, jawab("Silakan daftar, Bapak/Ibu."));
    expect(t.r).toMatchObject({ status: "ditahan", reason: "tautan:jadwal_tidak_layak" });
    expect(answers()).toHaveLength(0);
  });

  it("urutan tegas: selama transaksi komit memegang kartu (FOR SHARE), pengarsipan MENUNGGU sampai komit selesai (arsip sebelum komit ⇒ ditahan; arsip sesudah komit ⇒ pesan sudah tercatat)", async () => {
    const x = await world();
    void x;
    const id = await cardId();
    const agent = (await q("select agent_id from program_card_agents where program_card_id=$1", [id]))[0]!.agent_id as string;
    const v = (await q("select version_no from program_card_versions where program_card_id=$1 and status='terbit'", [id]))[0]!.version_no as number;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let held!: () => void;
    const holding = new Promise<void>((r) => { held = r; });
    const tx = getDb().transaction(async (t) => { expect(await cardUnavailableReason(t, agent, { cardId: id, versionNo: v })).toBeNull(); held(); await gate; });
    await holding;
    let archived = false;
    const arsip = ownerQuery("update program_cards set status='diarsipkan' where id=$1", [id]).then(() => { archived = true; });
    await new Promise((r) => setTimeout(r, 400));
    expect(archived).toBe(false); // pengarsipan tertahan oleh kunci bersama transaksi komit
    release();
    await tx; await arsip;
    expect(archived).toBe(true);
    expect(await getDb().transaction((t) => cardUnavailableReason(t, agent, { cardId: id, versionNo: v }))).toBe("diarsipkan");
  });
  it("pemeriksaan tidak mengubah kartu: dibaca dengan kunci bersama (FOR SHARE) dan mengembalikan null untuk kartu yang sah", async () => {
    const x = await world();
    void x;
    const id = await cardId();
    const agent = (await q("select agent_id from program_card_agents where program_card_id=$1", [id]))[0]!.agent_id as string;
    const v = (await q("select version_no from program_card_versions where program_card_id=$1 and status='terbit'", [id]))[0]!.version_no as number;
    const db = getDb();
    expect(await db.transaction((tx) => cardUnavailableReason(tx, agent, { cardId: id, versionNo: v }))).toBeNull();
    expect(await db.transaction((tx) => cardUnavailableReason(tx, agent, { cardId: id, versionNo: v + 1 }))).toBe("versi_berubah");
    expect(await db.transaction((tx) => cardUnavailableReason(tx, agent, { cardId: randomUUID(), versionNo: 1 }))).toBe("tidak_ada");
    expect((await q("select status from program_cards where id=$1", [id]))[0]!.status).toBe("aktif");
  });
});
