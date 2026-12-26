/**
 * @tahap-4 G4I-06 — Kartu Program yang diarsipkan (atau dinonaktifkan, berganti versi terbit, dicabut dari agent) SELAMA model berjalan tidak boleh lagi mengirim harga/tautan (ADR-0040).
 * Kontrak inti #6 (pemeriksaan ulang sebelum kirim otomatis): titik komit menilai ulang kartu yang dipakai jawaban. Baris jadwal dibaca `decideReply` sesudah panggilan model pertama
 * dan DIBACA ULANG sesudah panggilan perbaikan gaya (tindak lanjut tinjauan R1; ADR-0040 bagian "Tambahan 25 Des 2026").
 * Reproduksi auditor (audit Gate 4, sesi terpisah 24 Des 2026) = tes regresi permanen. Model = provider TIRUAN; Meta = mock Graph lokal; hasil = TERBUKTI SIMULASI.
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { cardUnavailableReason } from "@/modules/automation/card-commit-check";
import { escalationReasonFor } from "@/modules/automation/escalation-route";
import { getDb } from "@/db/client";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { TEST_OWNER_URL } from "../test-env";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { URL_PENDAFTARAN, addBatch, addCard, reviseBatch, world, type World } from "../helpers/ai-world";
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
async function turn(x: World, selamaModel: () => Promise<void>, jawaban: CompletionResult = jawab("Investasinya Rp9.999.999, silakan daftar."), text?: string) {
  const { conv, job } = await ask(x, text);
  const p = prov(async () => { await selamaModel(); return jawaban; });
  await fast(job);
  const r = await runAutomationJob(job, { provider: p.provider });
  return { conv, job, r, p };
}
/** Seperti `turn`, tetapi jawaban model per NOMOR panggilan (panggilan ke-2 = perbaikan gaya) dan `selama(n)` dijalankan DI DALAM panggilan ke-n. */
async function turnBerurutan(x: World, respond: (n: number) => CompletionResult, selama: (n: number) => Promise<void> = async () => undefined) {
  const { conv, job } = await ask(x);
  const p = prov(async (_req, n) => { await selama(n); return respond(n); });
  await fast(job);
  const r = await runAutomationJob(job, { provider: p.provider });
  return { conv, job, r, p };
}
/** Menunggu kondisi DB terpenuhi (bukan tidur tetap): gagal dengan pesan jelas bila melewati batas. */
async function until(cond: () => Promise<boolean>, apa: string, ms = 10_000) {
  const t0 = Date.now();
  while (!(await cond())) {
    if (Date.now() - t0 > ms) throw new Error(`Batas waktu menunggu: ${apa}`);
    await new Promise((r) => setTimeout(r, 25));
  }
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
    // Isi audit (ADR-0040 §2.3): alasan + cardId + versi kartu, tanpa isi chat (tidak ada harga/tautan/teks jawaban).
    const [held] = await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [t.job]);
    expect(held!.metadata).toMatchObject({ reason: "kartu_tidak_aktif:diarsipkan", cardId: id, kartuVersi: 1, conversationId: t.conv });
    const [esc] = await q("select metadata from audit_log where action='conversation.ai_escalated' and object_id=$1", [t.conv]);
    expect(esc!.metadata).toMatchObject({ reason: "kartu_tidak_aktif:diarsipkan", escalationReason: "default", cardId: id, kartuVersi: 1, jobId: t.job });
    expect(JSON.stringify([held!.metadata, esc!.metadata])).not.toMatch(/Rp9\.999\.999|daftar-kpk|Silakan daftar/);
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
  it("pemeriksaan tidak mengubah kartu: null untuk kartu yang sah, alasan tepat untuk versi lain / kartu tidak ada (urutan kunci FOR SHARE dibuktikan oleh dua tes urutan, bukan tes ini)", async () => {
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

describe("@tahap-4 G4I-06 tindak lanjut T1 — pemeriksaan kartu memakai TRANSAKSI KOMIT sungguhan (runAiReplyJob), bukan hanya fungsi pembantu", () => {
  const KUNCI = 7_406_001; // kunci advisory khusus tes ini
  /** Meniru `archiveCard` (SELECT … FOR UPDATE lalu UPDATE dalam satu transaksi) lewat koneksi sendiri; fungsi aslinya butuh konteks izin + audit. Penanda `te_uji_arsip` untuk pg_stat_activity. */
  async function arsipkanSeperti(id: string) {
    const c = new Client({ connectionString: TEST_OWNER_URL });
    await c.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT id FROM program_cards WHERE id = $1 FOR UPDATE /* te_uji_arsip */", [id]);
      await c.query("UPDATE program_cards SET status = 'diarsipkan' WHERE id = $1", [id]);
      await c.query("COMMIT");
    } finally { await c.end(); }
  }
  const dropHook = async () => { await ownerQuery("DROP TRIGGER IF EXISTS te_uji_tahan_komit ON messages"); await ownerQuery("DROP FUNCTION IF EXISTS te_uji_tahan_komit()"); };

  it("arsip yang DIMULAI selama transaksi komit tertahan di insert pesan menunggu komit selesai; sesudah komit: pesan tercatat + terkirim, kartu baru diarsipkan sesudahnya", async () => {
    // Pemicu sementara pada insert pesan jawaban AI: menunggu kunci advisory yang dipegang tes. Pada saat itu transaksi komit SUDAH melewati pemeriksaan kartu dan memegang kunci bersama kartu.
    // Mutan "cardUnavailableReason(getDb(), …)" / "tanpa FOR SHARE" / "pemeriksaan dipindah ke luar atau sesudah insert" melepas (atau tidak pernah memegang) kunci itu ⇒ arsip SELESAI saat komit masih tertahan ⇒ tes ini gagal.
    const x = await world();
    const id = await cardId();
    const { conv, job } = await ask(x);
    await fast(job);
    await dropHook();
    await ownerQuery(`CREATE FUNCTION te_uji_tahan_komit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.source = 'ai' AND NEW.direction = 'keluar' THEN PERFORM pg_advisory_xact_lock(${KUNCI}); END IF; RETURN NEW; END $$`);
    await ownerQuery("CREATE TRIGGER te_uji_tahan_komit BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION te_uji_tahan_komit()");
    const penahan = new Client({ connectionString: TEST_OWNER_URL });
    let run: Promise<{ status: string; reason?: string }> | undefined;
    let arsip: Promise<void> | undefined;
    try {
      await penahan.connect();
      await penahan.query("SELECT pg_advisory_lock($1)", [KUNCI]);
      const p = prov(() => jawab("Investasinya Rp9.999.999, silakan daftar."));
      run = runAutomationJob(job, { provider: p.provider });
      // transaksi komit tertahan di pemicu (sudah melewati pemeriksaan kartu)
      await until(async () => Number((await q("SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND objid::bigint = $1", [KUNCI]))[0]!.n) > 0, "transaksi komit tertahan di insert pesan");
      let selesaiArsip = false;
      arsip = arsipkanSeperti(id).then(() => { selesaiArsip = true; });
      // sampai TERBUKTI: pengarsipan menunggu kunci (benar) ATAU sudah selesai (mutan)
      await until(async () => selesaiArsip || Number((await q("SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query LIKE '%te_uji_arsip%'"))[0]!.n) > 0, "pengarsipan menunggu kunci atau selesai");
      expect(selesaiArsip, "pengarsipan tidak boleh selesai selama transaksi komit memegang kartu").toBe(false);
      expect((await q("SELECT status FROM program_cards WHERE id = $1", [id]))[0]!.status).toBe("aktif");
      // lepaskan: komit selesai → arsip berjalan SESUDAHNYA
      await penahan.query("SELECT pg_advisory_unlock($1)", [KUNCI]);
      const r = await run;
      await arsip;
      expect(r).toMatchObject({ status: "selesai" });
      expect(await aiOutbound(conv)).toBe(1); // arsip sesudah komit ⇒ pesan sudah tercatat (celah yang diakui ADR-0040 §5)
      expect(answers()).toHaveLength(1);
      expect((await q("SELECT status FROM program_cards WHERE id = $1", [id]))[0]!.status).toBe("diarsipkan");
    } finally {
      await penahan.end().catch(() => undefined); // melepas kunci sesi bila tes gagal di tengah
      await run?.catch(() => undefined);
      await arsip?.catch(() => undefined);
      await dropHook();
    }
  });
});

describe("@tahap-4 G4I-06 tindak lanjut T2 — alasan tanpa_versi_terbit", () => {
  it("fungsi pembantu: kartu aktif tetapi TANPA versi terbit → 'tanpa_versi_terbit' (bukan galat)", async () => {
    const x = await world();
    void x;
    const id = await cardId();
    const agent = (await q("select agent_id from program_card_agents where program_card_id=$1", [id]))[0]!.agent_id as string;
    await ownerQuery("update program_card_versions set status='diganti' where program_card_id=$1", [id]);
    expect(await getDb().transaction((tx) => cardUnavailableReason(tx, agent, { cardId: id, versionNo: 1 }))).toBe("tanpa_versi_terbit");
  });

  it("pipeline: semua versi kartu bukan 'terbit' selama model berjalan → ditahan kartu_tidak_aktif:tanpa_versi_terbit, dieskalasi, 0 harga/tautan (bukan job gagal)", async () => {
    const x = await world();
    const id = await cardId();
    const t = await turn(x, async () => { await ownerQuery("update program_card_versions set status='diganti' where program_card_id=$1", [id]); });
    expect(t.r).toMatchObject({ status: "ditahan", reason: "kartu_tidak_aktif:tanpa_versi_terbit" });
    expect(answers()).toHaveLength(0);
    expect(await aiOutbound(t.conv)).toBe(0);
    expect(await aiState(t.conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect((await q("select status, status_reason from automation_jobs where id=$1", [t.job]))[0]).toMatchObject({ status: "ditahan", status_reason: "kartu_tidak_aktif:tanpa_versi_terbit" });
    const [held] = await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [t.job]);
    expect(held!.metadata).toMatchObject({ reason: "kartu_tidak_aktif:tanpa_versi_terbit", cardId: id, kartuVersi: 1 });
  });
});

describe("@tahap-4 G4I-06 tindak lanjut B1 — data pelanggan tervalidasi tersimpan walau kartu diarsipkan di titik komit", () => {
  const SAPA = "Saya Dewi dari Bandung, berapa biaya KPK-CONTOH dan bagaimana daftarnya?";
  const factsOf = async (conv: string) => (await q("select nama, kota, kualifikasi from conversation_customer_facts where conversation_id=$1", [conv]))[0];
  it("nama dan kota yang diketik pelanggan tersimpan walau jawaban ditahan (kartu diarsipkan); tetap ditahan dan dieskalasi", async () => {
    const x = await world();
    const id = await cardId();
    const t = await turn(x, async () => { await ownerQuery("update program_cards set status='diarsipkan' where id=$1", [id]); }, jawab("Investasinya Rp9.999.999, silakan daftar.", { ...HARGA_DAN_TAUTAN, nama_pelanggan: "Dewi", kota_pelanggan: "Bandung" }), SAPA);
    expect(t.r).toMatchObject({ status: "ditahan", reason: "kartu_tidak_aktif:diarsipkan" });
    expect(answers()).toHaveLength(0);
    expect(await aiState(t.conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect(await factsOf(t.conv)).toEqual({ nama: "Dewi", kota: "Bandung", kualifikasi: null });
  });
  it("nama/kota yang TIDAK diketik pelanggan tidak tersimpan (penyaringan kode tetap berlaku di jalur ini)", async () => {
    const x = await world();
    const id = await cardId();
    const t = await turn(x, async () => { await ownerQuery("update program_cards set status='diarsipkan' where id=$1", [id]); }, jawab("Investasinya Rp9.999.999, silakan daftar.", { ...HARGA_DAN_TAUTAN, kota_pelanggan: "Surabaya" }), SAPA);
    expect(t.r).toMatchObject({ status: "ditahan", reason: "kartu_tidak_aktif:diarsipkan" });
    expect(await factsOf(t.conv)).toBeUndefined();
  });
});

describe("@tahap-4 G4I-06 tindak lanjut R1 — baris jadwal dibaca ULANG sesudah panggilan perbaikan gaya", () => {
  const PANJANG = "Investasinya Rp9.999.999. Silakan daftar. Terima kasih."; // 3 kalimat > batas 2 ⇒ pelanggaran gaya yang dapat diperbaiki
  const PERBAIKAN = "Investasinya Rp9.999.999, silakan daftar.";
  const respond = (n: number) => (n === 1 ? jawab(PANJANG) : jawab(PERBAIKAN));

  it("KONTROL: jadwal tidak berubah selama perbaikan → harga dan tautan resmi terkirim (2 panggilan model)", async () => {
    const x = await world();
    const t = await turnBerurutan(x, respond);
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(t.p.seen).toHaveLength(2);
    expect(answers()).toHaveLength(1);
    expect(bodyOf(answers()[0]!)).toContain("Rp9.999.999");
    expect(bodyOf(answers()[0]!)).toContain(`Link pendaftaran: ${URL_PENDAFTARAN}`);
  });

  it("KONTROL: baris LAIN (batch lain) ditambahkan selama perbaikan → tidak menahan (hanya baris terpilih yang dibandingkan)", async () => {
    const x = await world();
    const t = await turnBerurutan(x, respond, async (n) => { if (n === 2) await addBatch("KPK-CONTOH", { batch: "B-2" }); });
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
    expect(bodyOf(answers()[0]!)).toContain(`Link pendaftaran: ${URL_PENDAFTARAN}`);
  });

  it("baris terpilih ditutup / cut-off lewat / harga diubah / tautan diubah / diterbitkan ulang SELAMA panggilan perbaikan → ditahan jadwal_berubah_saat_perbaikan: 0 harga/tautan terkirim, dieskalasi, tanpa panggilan model ketiga", async () => {
    const kasus: Array<[string, string]> = [
      ["batch ditutup", "manual_status = 'tutup'"],
      ["cut-off lewat", "cutoff_at = now() - interval '1 hour'"],
      ["harga diubah", "price_text = 'Rp8.888.888'"],
      ["tautan diubah", "registration_url = 'https://contoh.invalid/daftar-baru'"],
      ["diterbitkan ulang tanpa perubahan isi (versi baris naik; konservatif)", "price_text = price_text"],
    ];
    for (const [label, set] of kasus) {
      await resetDb(); mock.reset();
      const x = await world();
      const t = await turnBerurutan(x, respond, async (n) => { if (n === 2) await reviseBatch(set); });
      expect(t.r, label).toMatchObject({ status: "ditahan", reason: "jadwal_berubah_saat_perbaikan" });
      expect(t.p.seen, label).toHaveLength(2);
      expect(answers(), label).toHaveLength(0);
      const semua = mock.sends().map(bodyOf).join("\n");
      expect(semua, label).not.toContain("Rp9.999.999");
      expect(semua, label).not.toContain("Rp8.888.888");
      expect(semua, label).not.toContain("contoh.invalid");
      expect(await aiOutbound(t.conv), label).toBe(0);
      expect(await aiState(t.conv), label).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
      expect(await escalations(t.conv), label).toMatchObject([{ reason: "default", routed: true }]);
      expect((await q("select status, status_reason from automation_jobs where id=$1", [t.job]))[0], label).toMatchObject({ status: "ditahan", status_reason: "jadwal_berubah_saat_perbaikan" });
    }
  });

  it("jadwal berubah selama panggilan PERTAMA (tanpa perbaikan gaya) tetap ditahan oleh jalur lama dengan SATU panggilan model", async () => {
    const x = await world();
    const t = await turn(x, async () => { await reviseBatch("cutoff_at = now() - interval '1 hour'"); }, jawab("Silakan daftar, Bapak/Ibu."));
    expect(t.r).toMatchObject({ status: "ditahan", reason: "tautan:jadwal_tidak_layak" });
    expect(t.p.seen).toHaveLength(1);
  });

  it("pemetaan eskalasi: jadwal_berubah_saat_perbaikan dan kartu_tidak_aktif:* → alasan default (pengantar netral, bukan waitlist)", () => {
    expect(escalationReasonFor("jadwal_berubah_saat_perbaikan")).toBe("default");
    for (const a of ["diarsipkan", "nonaktif", "tanpa_versi_terbit", "versi_berubah", "dicabut_dari_agent", "tidak_ada"]) expect(escalationReasonFor(`kartu_tidak_aktif:${a}`), a).toBe("default");
    expect(escalationReasonFor("tautan:jadwal_tidak_layak")).toBe("waitlist"); // yang sudah ada tidak berubah
  });
});
