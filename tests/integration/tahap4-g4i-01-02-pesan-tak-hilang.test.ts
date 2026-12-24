/**
 * @tahap-4 G4I-01 (pesan yang masuk saat AI menyusun jawaban tidak boleh hilang) dan G4I-02 (pesan non-teks, D-51). ADR-0038; kontrak inti #3/#6/#7 tidak berubah.
 * Reproduksi auditor (audit Gate 4, sesi terpisah 24 Des 2026) dijadikan tes regresi permanen. Model = provider TIRUAN; Meta = mock Graph lokal; hasil = TERBUKTI SIMULASI.
 *
 * INVARIAN yang diuji: setiap pesan pelanggan yang layak berakhir di TEPAT SATU keadaan yang dapat dibuktikan — (1) dijawab oleh balasan AI yang konteksnya MEMUAT pesan itu,
 * (2) dieskalasi, (3) ditahan/ditandai "perlu ditinjau", (4) dibatalkan karena tindakan manusia yang sah dengan alasan tercatat. "Sudah dijawab" oleh balasan yang tidak
 * pernah melihat pesan itu TIDAK sah.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { MAX_SUPERSEDED_BEFORE_REVIEW, createAiReplyJob, runAutomationJob } from "@/modules/automation";
import { newerAnswerableExists } from "@/modules/automation/ai-reply";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { AGENT_CONFIG, world, type World } from "../helpers/ai-world";
import { PHONE_ADM, convId, drain, inbound, makeTeam } from "../helpers/inbox";
import { CUSTOMER, JPG_BYTES, WABA, envelope, imageMsg, messagesChange, postWebhook, secAgo, sha256Hex } from "../helpers/whatsapp";

const mock = new MockGraph();
const prev = { ...process.env };
beforeAll(async () => { await mock.start(); process.env.META_GRAPH_BASE_URL = mock.url; });
afterAll(async () => { await mock.stop(); process.env = { ...prev }; resetEnvCacheForTests(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
afterEach(() => { resetEnvCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const TIM = "Tim Admisi (CONTOH)";
const bodyOf = (s: { json?: unknown }) => (s.json as { text?: { body: string } }).text?.body ?? "";
/** Semua kiriman teks ke pelanggan, dipisah: pengantar eskalasi (teks resmi) dan jawaban AI (selain itu). */
const INTRO_TEXTS = new Set(["default", "minta_manusia", "keluhan", "lampiran", "di_luar_knowledge", "bantuan_pendaftaran", "komersial", "waitlist", "lead_b2b", "tanya_identitas", "batas_balasan_ai", "haccp_akhir"].map((r) => renderIntro(r as never, TIM)));
const sends = () => mock.sends().filter((s) => (s.json as { type?: string }).type !== "template");
const answers = () => sends().filter((s) => !INTRO_TEXTS.has(bodyOf(s)));
const intros = () => sends().filter((s) => INTRO_TEXTS.has(bodyOf(s)));

const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 } as CompletionResult);
const jawab = (teks: string) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
const eskalasi = (alasan: string, ringkasan = "ringkasan uji") => ok(JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan }));
function prov(respond: (req: CompletionRequest, n: number) => CompletionResult | Promise<CompletionResult>) {
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider((req) => { seen.push(req); return respond(req, seen.length); });
  return { provider, seen };
}
const run = (jobId: string, provider: AiProvider) => runAutomationJob(jobId, { provider });
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
const jobRow = async (id: string) => (await q("select status, status_reason, payload from automation_jobs where id=$1", [id]))[0]!;
const lastJob = async (conv: string) => (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string | undefined;
const jobsOf = (conv: string) => q("select id, status, status_reason from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at, id", [conv]);
const aiState = async (conv: string) => (await q("select ai_status, ai_off_reason, review_flag from conversations where id=$1", [conv]))[0]!;
const escalationsOf = (conv: string) => q("select reason, team_id, intro_status, job_id from ai_escalations where conversation_id=$1 order by created_at", [conv]);

/** Pesan teks pelanggan masuk dan job terbarunya. */
async function ask(w: World, text: string) {
  await inbound({ text });
  const conv = await convId(w.w.chA.id);
  return { conv, job: await lastJob(conv) };
}
/** Pesan pelanggan jenis apa pun (payload mentah Meta). Mengembalikan id pesan penyedia dan id job pemicu (bila ada). */
async function rawInbound(m: Record<string, unknown>, convHint?: string) {
  const id = (m.id as string | undefined) ?? `wamid.uji.${randomUUID().slice(0, 10)}`;
  const r = await postWebhook(envelope([messagesChange({ phoneId: PHONE_ADM, messages: [{ from: CUSTOMER, timestamp: secAgo(5), ...m, id }], contacts: [{ wa_id: CUSTOMER, profile: { name: "Peserta Uji" } }] })], WABA));
  expect(r.status, `webhook ditolak: ${r.text}`).toBe(200);
  await drain();
  const job = (await q("select j.id from automation_jobs j join messages m on m.id = j.trigger_message_id where m.provider_message_id=$1 and j.kind='ai_reply'", [id]))[0]?.id as string | undefined;
  void convHint;
  return { id, job };
}
const msgRow = async (providerId: string) => (await q("select id, type, raw_type, unread_eligible from messages where provider_message_id=$1", [providerId]))[0]!;

/** Menjalankan semua job `ai_reply` yang menunggu pada percakapan, berurutan, sampai habis (dipercepat). */
async function drainJobs(conv: string, provider: AiProvider, max = 40) {
  for (let i = 0; i < max; i++) {
    const due = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' and status='menunggu' order by created_at, id limit 1", [conv]))[0]?.id as string | undefined;
    if (!due) return;
    await fast(due);
    const r = await run(due, provider);
    if (r.status === "tidak_diklaim") return;
  }
}

/** Kiriman non-teks sintetis (payload mentah Meta) untuk G4I-02 dan G4I-01; keterangan berisi kalimat uji, bukan data pelanggan. */
const FOTO_KETERANGAN = "Ini bukti transfer saya, tolong hubungkan ke admin";
const LAMPIRAN: Array<[string, () => Record<string, unknown>]> = [
  ["foto berketerangan (reproduksi auditor)", () => imageMsg("wamid.uji.foto", CUSTOMER, "media.g4i.1", "image/jpeg", sha256Hex(JPG_BYTES), FOTO_KETERANGAN, secAgo(5))],
  ["foto tanpa keterangan", () => imageMsg("wamid.uji.foto2", CUSTOMER, "media.g4i.2", "image/jpeg", sha256Hex(JPG_BYTES), undefined, secAgo(5))],
  ["pesan suara", () => ({ type: "audio", audio: { id: "aud.1", mime_type: "audio/ogg; codecs=opus", voice: true } })],
  ["video", () => ({ type: "video", video: { id: "vid.1", mime_type: "video/mp4", caption: "lihat ini" } })],
  ["dokumen", () => ({ type: "document", document: { id: "doc.1", mime_type: "application/pdf", filename: "bukti.pdf", caption: "bukti" } })],
  ["lokasi", () => ({ type: "location", location: { latitude: -6.2, longitude: 106.8, name: "Contoh" } })],
  ["kontak", () => ({ type: "contacts", contacts: [{ name: { formatted_name: "Kontak Uji" } }] })],
  ["jenis yang belum didukung (tombol interaktif)", () => ({ type: "interactive", interactive: { type: "button_reply", button_reply: { id: "b1", title: "Ya" } } })],
];

describe("@tahap-4 G4I-01 — pesan yang masuk saat model berjalan tidak hilang", () => {
  it("reproduksi auditor 1: 'Saya mau bicara dengan manusia' masuk SELAMA model menjawab pesan 1 → jawaban basi TIDAK terkirim; job pesan 2 memproses dengan konteks lengkap dan mengeskalasi minta_manusia (bukan 'sudah_dijawab' + 0 eskalasi)", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    const p = prov(async (req, n) => {
      if (n === 1) { await inbound({ text: "Saya mau bicara dengan manusia" }); return jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom."); }
      expect(req.messages.at(-1)).toMatchObject({ role: "user", content: "Saya mau bicara dengan manusia" }); // konteks memuat pesan 2, dan pesan 2 adalah giliran TERAKHIR
      expect(req.messages.filter((m) => m.role === "user").map((m) => m.content)).toEqual(["Apakah pelatihan KPK-CONTOH online?", "Saya mau bicara dengan manusia"]);
      return eskalasi("minta_manusia");
    });
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "digantikan_pesan_baru" }); // jawaban untuk pesan 1 basi: tidak terkirim
    expect(answers()).toHaveLength(0);
    const job2 = await lastJob(conv);
    expect(job2).not.toBe(job);
    await fast(job2!);
    expect(await run(job2!, p.provider)).toMatchObject({ status: "ditahan" });
    expect((await jobRow(job2!)).status_reason).not.toBe("sudah_dijawab");
    expect(p.seen).toHaveLength(2);
    expect(await escalationsOf(conv)).toMatchObject([{ reason: "minta_manusia", intro_status: "terkirim" }]);
    expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    expect(answers()).toHaveLength(0);
    expect(intros()).toHaveLength(1);
  });

  it("reproduksi auditor 2: keluhan 'Sertifikat saya belum dikirim' yang masuk selama model berjalan → dieskalasi sebagai keluhan", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Halo, mau tanya program KPK-CONTOH");
    const p = prov(async (_req, n) => {
      if (n === 1) { await inbound({ text: "Sertifikat saya belum dikirim" }); return jawab("Baik, silakan."); }
      return eskalasi("keluhan");
    });
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "digantikan_pesan_baru" });
    const job2 = await lastJob(conv);
    await fast(job2!);
    expect(await run(job2!, p.provider)).toMatchObject({ status: "ditahan" });
    expect(await escalationsOf(conv)).toMatchObject([{ reason: "keluhan" }]);
    expect(answers()).toHaveLength(0);
  });

  it("KONDISI BALAPAN TERSIMPAN: pesan 2 diterima sebelum balasan tercatat tetapi baru terlihat sesudahnya (waktu terimanya lebih awal dari balasan) → balasan itu BUKAN jawaban pesan 2: job 2 tidak dibatalkan 'sudah_dijawab'; urutan konteks logis (balasan tepat sesudah pesan yang dicakupnya)", async () => {
    const x = await world();
    const a = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    const p1 = prov(() => jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom."));
    await fast(a.job!);
    expect(await run(a.job!, p1.provider)).toMatchObject({ status: "selesai" });
    const r = (await q("select id, received_at from messages where conversation_id=$1 and direction='keluar' and source='ai'", [a.conv]))[0]!;
    const cov = (await jobRow(a.job!)).payload as { coverageMessageId?: string };
    expect(cov.coverageMessageId).toBe((await q("select id from messages where conversation_id=$1 and direction='masuk'", [a.conv]))[0]!.id); // cakupan dicatat: pesan 1 saja
    // pesan 2: waktu terimanya DI ANTARA pesan 1 dan balasan (transaksi ingest yang mulai lebih dulu tetapi baru commit sesudah titik komit)
    const b = await ask(x, "Saya mau bicara dengan manusia");
    await ownerQuery(`update messages m2 set received_at = m1.received_at + ($2::timestamptz - m1.received_at) / 2
      from messages m1 where m2.conversation_id=$1 and m2.direction='masuk' and m2.body='Saya mau bicara dengan manusia' and m1.conversation_id=$1 and m1.direction='masuk' and m1.body='Apakah pelatihan KPK-CONTOH online?'`, [a.conv, r.received_at]);
    expect(b.job).not.toBe(a.job);
    const p2 = prov(() => eskalasi("minta_manusia"));
    await fast(b.job!);
    expect(await run(b.job!, p2.provider)).toMatchObject({ status: "ditahan" });
    expect(p2.seen).toHaveLength(1);
    expect(p2.seen[0]!.messages.filter((m) => m.role !== "system").map((m) => `${m.role}:${m.content}`)).toEqual([
      "user:Apakah pelatihan KPK-CONTOH online?", "assistant:Pelatihan KPK-CONTOH berlangsung online melalui Zoom.", "user:Saya mau bicara dengan manusia", // pesan 2 menunggu jawaban di ujung
    ]);
    expect(await escalationsOf(a.conv)).toMatchObject([{ reason: "minta_manusia" }]);
  });

  it("kontrol: pesan beruntun biasa ('Halo kak' + 'Mau tanya jadwal') — pesan 2 masuk selama model berjalan → tetap SATU jawaban, memuat kedua pesan, tanpa duplikat", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Halo kak");
    const p = prov(async (req, n) => {
      if (n === 1) { await inbound({ text: "Mau tanya jadwal KPK-CONTOH" }); return jawab("Halo, Bapak/Ibu."); }
      return jawab(`Dijawab dengan ${req.messages.filter((m) => m.role === "user").length} pesan pelanggan.`);
    });
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "digantikan_pesan_baru" });
    expect(answers()).toHaveLength(0);
    await drainJobs(conv, p.provider);
    expect(answers()).toHaveLength(1);
    expect(bodyOf(answers()[0]!)).toContain("2 pesan pelanggan");
    expect((await jobsOf(conv)).map((j) => j.status)).toEqual(["dibatalkan", "selesai"]);
    expect(p.seen).toHaveLength(2); // model 2× (satu hasil dibuang), jawaban terkirim 1×
  });

  it("kontrol: pesan 2 masuk SETELAH jawaban terkirim → diproses sebagai pesan baru (eskalasi tetap bekerja); pesan 1 tidak dijawab dua kali", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    const p = prov((_req, n) => (n === 1 ? jawab("Ya, online.") : eskalasi("minta_manusia")));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "selesai" });
    await ask(x, "Saya mau bicara dengan manusia");
    await drainJobs(conv, p.provider);
    expect(answers()).toHaveLength(1);
    expect(await escalationsOf(conv)).toMatchObject([{ reason: "minta_manusia" }]);
  });

  for (const src of ["te_one", "whatsapp_business_app"] as const) {
    it(`admin/echo (${src}) yang membalas SESUDAH pesan 2 tetap menghentikan job pesan 2 (admin_sudah_membalas) walau balasan AI yang TIDAK mencakup pesan 2 tercatat lebih akhir daripada balasan admin (kode lama: 'sudah_dijawab')`, async () => {
      const x = await world();
      const a = await ask(x, "Halo kak");
      const p1 = prov(() => jawab("Halo, Bapak/Ibu."));
      await fast(a.job!);
      await run(a.job!, p1.provider); // balasan AI mencakup pesan 1 saja
      const b = await ask(x, "Tolong dibantu ya");
      // admin membalas 1 dtk sesudah sekarang; balasan AI digeser menjadi pesan keluar TERBARU (2 dtk sesudah sekarang)
      await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at) select $1, channel_id, 'keluar',$2,'text','balasan admin','terkirim', now() + interval '1 second' from conversations where id=$1", [a.conv, src]);
      await ownerQuery("update messages set received_at = now() + interval '2 seconds' where conversation_id=$1 and source='ai' and direction='keluar'", [a.conv]);
      const p2 = prov(() => jawab("tidak boleh terkirim"));
      await fast(b.job!);
      expect(await run(b.job!, p2.provider)).toMatchObject({ status: "dibatalkan", reason: "admin_sudah_membalas" });
      expect(p2.seen).toHaveLength(0);
    });
  }

  it("kriteria G4I-01 butir 2 pada ujung penegakan: setelah balapan, pesan 2 'Sertifikat saya belum dikirim' dan model memilih alasan LEMAH (di_luar_knowledge) → KODE menaikkannya menjadi `keluhan` (U7-01), karena urutan konteks logis membuat pesan 2 terbaca sebagai pesan yang menunggu jawaban", async () => {
    const x = await world();
    const a = await ask(x, "Halo, mau tanya program KPK-CONTOH");
    const p1 = prov(async (_r, n) => { if (n === 1) await inbound({ text: "Sertifikat saya belum dikirim" }); return jawab("Baik."); });
    await fast(a.job!);
    expect(await run(a.job!, p1.provider)).toMatchObject({ status: "dibatalkan", reason: "digantikan_pesan_baru" });
    const job2 = await lastJob(a.conv);
    const p2 = prov(() => eskalasi("di_luar_knowledge"));
    await fast(job2!);
    expect(await run(job2!, p2.provider)).toMatchObject({ status: "ditahan" });
    expect(await escalationsOf(a.conv)).toMatchObject([{ reason: "keluhan" }]);
    const [h] = await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [job2]);
    expect(h!.metadata).toMatchObject({ alasanModel: "di_luar_knowledge" });
  });

  it("balasan AI lama TANPA catatan cakupan (data sebelum perbaikan) tetap dianggap menjawab: perilaku lama tidak berubah", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "halo");
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, status) select $1, channel_id, 'keluar','ai','text','balasan lama','terkirim' from conversations where id=$1", [conv]);
    const p = prov(() => jawab("Baik."));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "sudah_dijawab" });
    expect(p.seen).toHaveLength(0);
  });

  it("pesan yang lebih baru tetapi TIDAK layak (terlalu lama; sudah ditandai tinjau di ingest) tidak menggantikan jawaban: job pesan itu tidak akan ada, sehingga penggantian akan menghilangkan pesan yang layak", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    await inbound({ text: "pesan tiba terlambat dari gangguan jaringan", ts: secAgo(3600), id: "wamid.uji.telat" }); // waktu penyedia 1 jam lalu: tidak layak, tidak punya job
    expect(await jobsOf(conv)).toHaveLength(1);
    const p = prov(() => jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom."));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
    expect((await aiState(conv)).review_flag).toBe("pesan_terlambat"); // pesan terlambat tetap berakhir di keadaan "ditandai tinjau" (keadaan 3)
  });

  it("paritas TS↔SQL: pesan 'teks' yang hanya berisi spasi putih (\\n, \\t, NBSP, spasi ideografik) tidak membuat job dan TIDAK menggantikan jawaban pesan sebelumnya", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    let i = 0;
    for (const body of ["\n", "\t", "\u00a0", "\u3000", "  \n "]) {
      const r = await rawInbound({ id: `wamid.uji.ws${i++}`, type: "text", text: { body } });
      expect(r.job, JSON.stringify(body)).toBeUndefined();
    }
    expect(await jobsOf(conv)).toHaveLength(1);
    const p = prov(() => jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom."));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
  });

  it("F1 (tinjauan): baris history KELUAR yang waktu sinkronisasinya lebih baru daripada foto TIDAK memutus rentetan: foto tetap diteruskan (lampiran), model 0 kali", async () => {
    const x = await world();
    const { job } = await rawInbound(LAMPIRAN[0]![1]());
    const conv = await convId(x.w.chA.id);
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, body, is_history, provider_ts, received_at) select $1, channel_id, 'keluar','history','text','balasan lama dari riwayat', true, now() - interval '3 hours', now() + interval '1 second' from conversations where id=$1", [conv]);
    const p = prov(() => jawab("TIDAK BOLEH"));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "ditahan", reason: "lampiran" });
    expect(p.seen).toHaveLength(0);
    expect(await escalationsOf(conv)).toMatchObject([{ reason: "lampiran" }]);
  });

  it("F1b: foto yang BUKAN pemicu (pemicu = teks sesudahnya) dan baris history keluar bertanggal di antara keduanya → rentetan tidak terputus: foto tetap terdeteksi dan diteruskan, model 0 kali", async () => {
    const x = await world();
    const f = await rawInbound(LAMPIRAN[1]![1]());
    const t = await ask(x, "mohon dicek ya");
    await ownerQuery(`insert into messages(conversation_id, channel_id, direction, source, type, body, is_history, provider_ts, received_at)
      select $1, f.channel_id, 'keluar','history','text','balasan lama dari riwayat', true, now() - interval '3 hours', f.received_at + (t.received_at - f.received_at) / 2
      from messages f, messages t where f.conversation_id=$1 and f.raw_type='image' and t.conversation_id=$1 and t.body='mohon dicek ya'`, [t.conv]);
    const p = prov(() => jawab("TIDAK BOLEH"));
    await drainJobs(t.conv, p.provider);
    expect(f.job).toBeTruthy();
    expect(p.seen).toHaveLength(0);
    expect(await escalationsOf(t.conv)).toMatchObject([{ reason: "lampiran" }]);
  });

  it("newerAnswerableExists membandingkan terhadap SEMUA acuan: pesan yang lebih baru daripada pemicu tetapi sudah TERCAKUP konteks (≤ pesan terakhir di konteks) tidak menggantikan jawaban; yang melampaui cakupan menggantikan; pesan yang tidak layak tidak pernah menggantikan", async () => {
    const x = await world();
    await ask(x, "pesan satu");
    await ask(x, "pesan dua");
    const conv = await convId(x.w.chA.id);
    const [m1, m2] = (await q("select id from messages where conversation_id=$1 and direction='masuk' order by received_at, id", [conv])).map((r) => r.id as string);
    const c = { id: conv, aiStatus: "aktif", aiBoundaryAt: null };
    const db = getDb();
    expect(await newerAnswerableExists(db, c, [m1!], new Date())).toBe(true);        // acuan = pemicu saja: pesan dua lebih baru
    expect(await newerAnswerableExists(db, c, [m1!, m2!], new Date())).toBe(false);  // cakupan konteks = pesan dua: sudah tercakup
    await ask(x, "pesan tiga");
    expect(await newerAnswerableExists(db, c, [m1!, m2!], new Date())).toBe(true);   // pesan tiga melampaui cakupan
    expect(await newerAnswerableExists(db, c, [], new Date())).toBe(false);          // tanpa acuan: tidak ada pembanding
    await ownerQuery("update messages set provider_ts = now() - interval '3 hours' where conversation_id=$1 and body='pesan tiga'", [conv]);
    expect(await newerAnswerableExists(db, c, [m1!, m2!], new Date())).toBe(false);  // pesan tiga tidak layak (terlalu lama): tidak menggantikan
  });

  it("titik komit: lampiran yang tampil SESUDAH pemeriksaan pra-model tetapi bertanggal di antara pesan teks (sama sekali tidak terlihat model) → jawaban model dibuang dan lampiran diteruskan oleh KODE (bukan 'tercakup' oleh pesan teks yang lebih baru)", async () => {
    const x = await world();
    const a = await ask(x, "Saya sudah transfer ya");
    const b = await ask(x, "Mohon dicek");
    const p = prov(async (_r, n) => {
      if (n === 1) {
        // foto yang ingest-nya lebih dulu mulai tetapi baru commit sekarang: bertanggal di antara kedua pesan teks
        await rawInbound(LAMPIRAN[1]![1]());
        await ownerQuery(`update messages f set received_at = t1.received_at + (t2.received_at - t1.received_at) / 2
          from messages t1, messages t2 where f.conversation_id=$1 and f.raw_type='image' and t1.conversation_id=$1 and t1.body='Saya sudah transfer ya' and t2.conversation_id=$1 and t2.body='Mohon dicek'`, [a.conv]);
      }
      return jawab("Baik, Bapak/Ibu.");
    });
    await fast(a.job!); await fast(b.job!);
    expect(await run(a.job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "digantikan_pesan_baru" }); // pra-model: pesan 2 lebih baru
    expect(await run(b.job!, p.provider)).toMatchObject({ status: "ditahan", reason: "lampiran" });                  // komit: foto terdeteksi pada rentetan
    expect(p.seen).toHaveLength(1); // model sempat dipanggil (hasilnya dibuang)
    expect(answers()).toHaveLength(0);
    expect(await escalationsOf(a.conv)).toMatchObject([{ reason: "lampiran" }]);
    const [h] = await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [b.job]);
    expect(h!.metadata).toMatchObject({ reason: "lampiran", titik: "komit", lampiran: ["foto"] });
  });

  it("reaksi dan stiker yang masuk selama model berjalan TIDAK menggantikan jawaban (tidak ada job untuknya; jawaban terkirim, satu kali)", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    const p = prov(async () => {
      await rawInbound({ type: "sticker", sticker: { id: "stk.1", mime_type: "image/webp", animated: false } });
      await rawInbound({ type: "reaction", reaction: { message_id: "wamid.uji.dummy", emoji: "👍" } });
      return jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom.");
    });
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
    expect((await jobsOf(conv))).toHaveLength(1); // stiker dan reaksi tidak membuat job
  });

  it("anti-kelaparan: pesan terus masuk SELAMA model berjalan → setiap hasil basi dibuang; setelah MAX penggantian beruntun percakapan ditandai 'perlu ditinjau' (status AI tidak berubah, tanda lain tidak ditimpa); begitu pesan berhenti, SATU jawaban memuat semuanya", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "pesan 0");
    let n = 0;
    const p = prov(async (req) => {
      n++;
      if (n <= MAX_SUPERSEDED_BEFORE_REVIEW) { await inbound({ text: `pesan ${n}` }); return jawab(`basi ${n}`); }
      return jawab(`Dijawab dengan ${req.messages.filter((m) => m.role === "user").length} pesan.`);
    });
    await fast(job!);
    await run(job!, p.provider);
    await drainJobs(conv, p.provider);
    const st = (await jobsOf(conv)).map((j) => `${j.status}:${j.status_reason ?? ""}`);
    expect(st.filter((s) => s === "dibatalkan:digantikan_pesan_baru")).toHaveLength(MAX_SUPERSEDED_BEFORE_REVIEW);
    expect(st.at(-1)).toBe("selesai:");
    expect(answers()).toHaveLength(1);
    expect(bodyOf(answers()[0]!)).toContain(`${MAX_SUPERSEDED_BEFORE_REVIEW + 1} pesan.`);
    expect(await aiState(conv)).toMatchObject({ ai_status: "aktif", review_flag: "pesan_beruntun_berulang" });
  });

  it("anti-kelaparan: tanda 'perlu ditinjau' lain yang sudah ada tidak ditimpa", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "pesan 0");
    await ownerQuery("update conversations set review_flag='pesan_terlambat' where id=$1", [conv]);
    let n = 0;
    const p = prov(async () => { n++; if (n <= MAX_SUPERSEDED_BEFORE_REVIEW) { await inbound({ text: `pesan ${n}` }); } return jawab("x"); });
    await fast(job!);
    await run(job!, p.provider);
    await drainJobs(conv, p.provider);
    expect((await aiState(conv)).review_flag).toBe("pesan_terlambat");
  });
});

describe("@tahap-4 G4I-02 / D-51 — reaksi, stiker, dan lampiran", () => {
  for (const [label, make] of LAMPIRAN) {
    it(`${label} → KODE mengeskalasi 'lampiran' ke tim + pengantar resmi, AI Off, model dipanggil 0 kali`, async () => {
      const x = await world();
      const { job } = await rawInbound(make());
      expect(job, "job pemicu dibuat").toBeTruthy();
      const conv = await convId(x.w.chA.id);
      const p = prov(() => jawab("TIDAK BOLEH dipanggil"));
      await fast(job!);
      expect(await run(job!, p.provider)).toMatchObject({ status: "ditahan", reason: "lampiran" });
      expect(p.seen).toHaveLength(0); // 0 panggilan model
      expect(await escalationsOf(conv)).toMatchObject([{ reason: "lampiran", intro_status: "terkirim", job_id: job }]);
      expect(await aiState(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
      expect(sends()).toHaveLength(1); // hanya pengantar
      expect(bodyOf(sends()[0]!)).toBe(`Terima kasih, Bapak/Ibu 🙏 Kiriman Bapak/Ibu kami teruskan ke tim ${TIM} untuk dicek.`);
      expect((await q("select count(*)::int n from ai_runs"))[0]!.n).toBe(0); // 0 pemakaian provider tercatat
    });
  }

  it("ringkasan eskalasi: catatan memuat JENIS kiriman; keterangan media hanya pada kolom Pertanyaan terakhir untuk staf; audit job_held tidak memuat isi chat", async () => {
    const x = await world();
    const { job } = await rawInbound(LAMPIRAN[0]![1]());
    const conv = await convId(x.w.chA.id);
    const p = prov(() => jawab("x"));
    await fast(job!);
    await run(job!, p.provider);
    const [e] = await q("select summary from ai_escalations where conversation_id=$1", [conv]);
    const sm = e!.summary as { catatan: string; pemicu: string };
    expect(sm.catatan).toContain("foto");
    expect(sm.catatan).not.toContain("bukti transfer"); // catatan = jenis kiriman, tanpa isi
    // KETERANGAN media tetap terlihat staf pada kolom "Pertanyaan terakhir" ringkasan (bukan audit, bukan provider AI) — berguna bagi tim, dikunci di sini agar perilakunya eksplisit
    expect((e!.summary as { fields: { pertanyaanTerakhir: string } }).fields.pertanyaanTerakhir).toBe(FOTO_KETERANGAN);
    expect(sm.pemicu).toMatch(/non-teks|Kiriman/);
    const [a] = await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [job]);
    expect(JSON.stringify(a!.metadata)).not.toContain("bukti transfer");
    expect(a!.metadata).toMatchObject({ reason: "lampiran", lampiran: ["foto"] });
  });

  it("stiker dan reaksi → 0 job, 0 pesan AI, status AI tetap aktif; pesan tetap tercatat dan unread mengikuti aturan Tahap 3 (tidak diubah)", async () => {
    const x = await world();
    const s = await rawInbound({ id: "wamid.uji.stk", type: "sticker", sticker: { id: "stk.1", mime_type: "image/webp", animated: false } });
    const r = await rawInbound({ id: "wamid.uji.rx", type: "reaction", reaction: { message_id: "wamid.uji.stk", emoji: "👍" } });
    expect(s.job).toBeUndefined();
    expect(r.job).toBeUndefined();
    const conv = await convId(x.w.chA.id);
    expect(await jobsOf(conv)).toHaveLength(0);
    expect(sends()).toHaveLength(0);
    expect(await aiState(conv)).toMatchObject({ ai_status: "aktif", review_flag: null });
    expect(await msgRow("wamid.uji.stk")).toMatchObject({ type: "unsupported", raw_type: "sticker", unread_eligible: true });
    expect(await msgRow("wamid.uji.rx")).toMatchObject({ type: "unsupported", raw_type: "reaction", unread_eligible: true });
    // createAiReplyJob langsung: alasan jelas, idempoten
    const mid = (await msgRow("wamid.uji.stk")).id as string;
    expect(await createAiReplyJob(conv, mid)).toMatchObject({ jobId: null, reason: "reaksi_atau_stiker" });
  });

  it("pembuatan job untuk stiker/reaksi LAMA (umur > 10 menit) tidak menandai 'perlu ditinjau': bukan pesan yang menunggu jawaban (penandaan umur di ingest Tahap 3 tidak diubah)", async () => {
    const x = await world();
    const a = await ask(x, "halo");
    await ownerQuery("update conversations set review_flag = null where id=$1", [a.conv]);
    const id = (await q("insert into messages(conversation_id, channel_id, direction, source, type, raw_type, provider_ts) select $1, channel_id, 'masuk','pelanggan','unsupported','sticker', now() - interval '1 hour' from conversations where id=$1 returning id", [a.conv]))[0]!.id as string;
    expect(await createAiReplyJob(a.conv, id)).toMatchObject({ jobId: null, reason: "reaksi_atau_stiker" });
    expect(await aiState(a.conv)).toMatchObject({ review_flag: null });
  });

  it("teks biasa sesudah eskalasi lampiran dan aktivasi ulang oleh admin diproses normal (jawaban terkirim)", async () => {
    const x = await world();
    const { job } = await rawInbound(LAMPIRAN[0]![1]());
    const conv = await convId(x.w.chA.id);
    const p0 = prov(() => jawab("x"));
    await fast(job!);
    await run(job!, p0.provider);
    await ownerQuery("update conversations set ai_status='aktif', ai_off_reason=null, ai_version = ai_version + 1, ai_boundary_at = now() - interval '30 seconds' where id=$1", [conv]);
    const t = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    const p = prov(() => jawab("Pelatihan KPK-CONTOH berlangsung online melalui Zoom."));
    await fast(t.job!);
    expect(await run(t.job!, p.provider)).toMatchObject({ status: "selesai" });
    expect(p.seen).toHaveLength(1);
    expect(answers()).toHaveLength(1);
  });

  it("rentetan beruntun: teks LALU foto (pemicu foto) → aturan lampiran; model 0 kali", async () => {
    const x = await world();
    const a = await ask(x, "Saya sudah transfer ya");
    const f = await rawInbound(LAMPIRAN[1]![1]());
    const p = prov(() => jawab("TIDAK BOLEH"));
    await drainJobs(a.conv, p.provider);
    expect(p.seen).toHaveLength(0);
    expect(await escalationsOf(a.conv)).toMatchObject([{ reason: "lampiran" }]);
    expect(f.job).toBeTruthy();
    expect((await jobsOf(a.conv)).map((j) => `${j.status}:${j.status_reason}`)).toEqual(["dibatalkan:digantikan_pesan_baru", "ditahan:lampiran"]);
  });

  it("rentetan beruntun: foto LALU teks (pemicu teks) → media tidak hilang: aturan lampiran tetap berlaku; model 0 kali", async () => {
    const x = await world();
    await rawInbound(LAMPIRAN[1]![1]());
    const t = await ask(x, "mohon dicek ya");
    const p = prov(() => jawab("TIDAK BOLEH"));
    await drainJobs(t.conv, p.provider);
    expect(p.seen).toHaveLength(0);
    expect(await escalationsOf(t.conv)).toMatchObject([{ reason: "lampiran" }]);
    expect((await jobsOf(t.conv)).map((j) => `${j.status}:${j.status_reason}`)).toEqual(["dibatalkan:digantikan_pesan_baru", "ditahan:lampiran"]);
  });

  it("foto yang masuk SELAMA model menjawab teks → jawaban basi dibuang; job foto mengeskalasi 'lampiran' (G4I-01 + G4I-02 bersama)", async () => {
    const x = await world();
    const { conv, job } = await ask(x, "Apakah pelatihan KPK-CONTOH online?");
    const p = prov(async () => { await rawInbound(LAMPIRAN[0]![1]()); return jawab("Pelatihan KPK-CONTOH berlangsung online."); });
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "digantikan_pesan_baru" });
    await drainJobs(conv, p.provider);
    expect(p.seen).toHaveLength(1);
    expect(answers()).toHaveLength(0);
    expect(await escalationsOf(conv)).toMatchObject([{ reason: "lampiran" }]);
  });

  it("pesan history berisi lampiran tidak membuat job dan tidak memicu eskalasi (kontrak inti #3)", async () => {
    const x = await world();
    const a = await ask(x, "halo");
    await ownerQuery("insert into messages(conversation_id, channel_id, direction, source, type, raw_type, body, is_history, provider_ts) select $1, channel_id, 'masuk','history','image','image','foto lama', true, now() - interval '3 hours' from conversations where id=$1", [a.conv]);
    const p = prov(() => jawab("Halo, Bapak/Ibu."));
    await fast(a.job!);
    expect(await run(a.job!, p.provider)).toMatchObject({ status: "selesai" });
    expect(await escalationsOf(a.conv)).toHaveLength(0);
  });

  it("kill switch aktif → job lampiran dibatalkan SEBELUM apa pun terkirim (kontrak inti #7); jendela layanan tertutup → pengantar tidak terkirim (kontrak #6)", async () => {
    const x = await world();
    const { job } = await rawInbound(LAMPIRAN[0]![1]());
    const conv = await convId(x.w.chA.id);
    await ownerQuery("insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at) values('global','',true,'uji',now())");
    const p = prov(() => jawab("x"));
    await fast(job!);
    expect(await run(job!, p.provider)).toMatchObject({ status: "dibatalkan", reason: "kill_switch:global" });
    expect(sends()).toHaveLength(0);
    expect(p.seen).toHaveLength(0);
    expect(await aiState(conv)).toMatchObject({ ai_status: "aktif" });
  });

  it("lampiran melewati SEMUA pemeriksaan sebelum kirim (kontrak #6): jendela layanan tertutup, penerima di luar daftar uji, dan AI Off → job dibatalkan, 0 eskalasi, 0 pengantar, model 0 kali", async () => {
    const cases: Array<[string, (conv: string) => Promise<unknown>, string]> = [
      ["jendela tertutup", (c) => ownerQuery("update conversations set last_customer_message_at = now() - interval '25 hours' where id=$1", [c]), "jendela_tertutup"],
      ["penerima di luar daftar uji", () => ownerQuery("delete from test_recipients"), "penerima_di_luar_daftar_uji"],
      ["AI Off (admin mengambil alih)", (c) => ownerQuery("update conversations set ai_status='off', ai_off_reason='manual', ai_version = ai_version + 1 where id=$1", [c]), "ai_off"],
    ];
    for (const [label, mutate, reason] of cases) {
      await resetDb(); mock.reset();
      const x = await world();
      const { job } = await rawInbound(LAMPIRAN[0]![1]());
      const conv = await convId(x.w.chA.id);
      await mutate(conv);
      const p = prov(() => jawab("x"));
      await fast(job!);
      expect(await run(job!, p.provider), label).toMatchObject({ status: "dibatalkan", reason });
      expect(sends(), label).toHaveLength(0);
      expect(await escalationsOf(conv), label).toHaveLength(0);
      expect(p.seen, label).toHaveLength(0);
    }
  });

  it("pesan pengantar lampiran dapat diubah per agent (konfigurasi `eskalasi[].pesan`; kolom form tersedia) dan tim tujuan dapat dipetakan khusus untuk alasan 'lampiran' (tanpa kode)", async () => {
    let teamB = "";
    const x = await world(async (agent, team) => {
      teamB = await makeTeam("Tim Berkas (CONTOH)");
      const cfg = AGENT_CONFIG(team, { eskalasi: [{ alasan: "default", timId: team }, { alasan: "lampiran", timId: teamB, pesan: "Baik Bapak/Ibu, kiriman diteruskan ke tim {tim}." }] });
      await ownerQuery("update ai_agent_versions set config=$2 where id=$1", [agent.versionId, JSON.stringify(cfg)]);
    });
    const { job } = await rawInbound(LAMPIRAN[0]![1]());
    const conv = await convId(x.w.chA.id);
    const p = prov(() => jawab("x"));
    await fast(job!);
    await run(job!, p.provider);
    expect(await escalationsOf(conv)).toMatchObject([{ reason: "lampiran", team_id: teamB }]);
    expect(bodyOf(sends()[0]!)).toBe("Baik Bapak/Ibu, kiriman diteruskan ke tim Tim Berkas (CONTOH).");
  });
});

/* ───────────────────────── INVARIAN: rangkaian terencana/acak ───────────────────────── */

type Kind = "teks" | "minta" | "keluhan" | "stiker" | "reaksi" | "foto";
type Injection = { kind: Kind; at: "awal" | number };
const BODY: Record<"teks" | "minta" | "keluhan", string> = { teks: "Apakah pelatihan KPK-CONTOH online?", minta: "Saya mau bicara dengan manusia", keluhan: "Sertifikat saya belum dikirim" };
async function send(kind: Kind, i: number) {
  if (kind === "stiker") return rawInbound({ id: `wamid.uji.s${i}`, type: "sticker", sticker: { id: `stk.${i}`, mime_type: "image/webp", animated: false } });
  if (kind === "reaksi") return rawInbound({ id: `wamid.uji.r${i}`, type: "reaction", reaction: { message_id: "wamid.uji.x", emoji: "👍" } });
  if (kind === "foto") return rawInbound(imageMsg(`wamid.uji.f${i}`, CUSTOMER, `media.g4i.${i}`, "image/jpeg", sha256Hex(JPG_BYTES), "bukti", secAgo(5)));
  await inbound({ text: `${BODY[kind]} (${i})`, id: `wamid.uji.t${i}` });
  return { id: `wamid.uji.t${i}`, job: undefined };
}

/** Menyelesaikan keadaan akhir setiap pesan pelanggan menurut invarian; mengembalikan pelanggaran (kosong = invarian terpenuhi). */
async function invariantViolations(conv: string): Promise<string[]> {
  const bad: string[] = [];
  const msgs = await q("select id, body, type, raw_type, received_at from messages where conversation_id=$1 and direction='masuk' and source='pelanggan' and is_history=false order by received_at, id", [conv]);
  const jobs = await q("select id, trigger_message_id, outbound_message_id, status, status_reason, payload, created_at from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at, id", [conv]);
  const escs = await q("select id, job_id, created_at from ai_escalations where conversation_id=$1", [conv]);
  const flagged = (await q("select review_flag from conversations where id=$1", [conv]))[0]!.review_flag != null;
  const idx = new Map(msgs.map((m, i) => [m.id as string, i]));
  const covers = async (coverId: string | undefined, msgId: string) =>
    !!coverId && (await q("select ((c.received_at, c.id) >= (m.received_at, m.id)) as ok from messages c, messages m where c.id=$1 and m.id=$2", [coverId, msgId]))[0]?.ok === true;
  const HUMAN = /^(ai_off|admin_sudah_membalas|versi_berubah|kill_switch:)/; // tindakan manusia yang sah (ADR-0038 §2 butir 4); alasan lain TIDAK sah di rangkaian ini
  async function resolve(msgId: string, depth = 0): Promise<string> {
    if (depth > 30) return "rantai terlalu panjang";
    const m = msgs[idx.get(msgId)!]!;
    const kind = m.raw_type === "sticker" || m.raw_type === "reaction" ? "abaikan" : "jawab";
    const job = jobs.find((j) => j.trigger_message_id === msgId);
    if (!job) {
      if (kind === "abaikan") return "ok:diabaikan";
      // tanpa job hanya sah bila AI sudah Off oleh eskalasi sebelum pesan ini tiba (ditangani manusia) atau pesan ditandai tinjau
      const after = escs.some((e) => new Date(e.created_at as string).getTime() <= new Date(m.received_at as string).getTime()); // AI sudah Off karena eskalasi sebelum pesan ini tiba ⇒ ditangani manusia
      return after ? "ok:tanpa_job_sesudah_eskalasi" : "TANPA JOB dan tidak ditangani";
    }
    if (kind === "abaikan") return "pesan abaikan tetapi punya job";
    if (job.status === "dikirim" || job.status === "selesai") return (await covers((job.payload as { coverageMessageId?: string }).coverageMessageId, msgId)) ? "ok:dijawab" : "DIJAWAB TANPA CAKUPAN";
    if (job.status === "ditahan") return escs.some((e) => e.job_id === job.id) ? "ok:dieskalasi" : "DITAHAN tanpa eskalasi";
    if (job.status === "dibatalkan") {
      if (job.status_reason === "digantikan_pesan_baru") {
        const next = msgs.slice(idx.get(msgId)! + 1).find((n) => jobs.some((j) => j.trigger_message_id === n.id));
        return next ? resolve(next.id as string, depth + 1) : "DIGANTIKAN tanpa pengganti";
      }
      if (job.status_reason === "sudah_dijawab") {
        // sah hanya bila ada balasan AI yang cakupannya memuat pesan ini (G4I-01: "sudah dijawab" oleh balasan yang tidak pernah melihatnya TIDAK sah)
        for (const j of jobs) if (j.outbound_message_id && (await covers((j.payload as { coverageMessageId?: string }).coverageMessageId, msgId))) return "ok:dijawab_balasan_lain";
        return "SUDAH_DIJAWAB TIDAK SAH (tidak ada balasan yang mencakup)";
      }
      if (/^tidak_layak:/.test(job.status_reason as string)) return flagged ? "ok:ditandai_tinjau" : "TIDAK LAYAK tanpa penanda tinjau"; // keadaan 3
      return HUMAN.test(job.status_reason as string) ? "ok:dibatalkan_sah" : `BATAL dengan alasan tak sah: ${job.status_reason}`;
    }
    return `BELUM SELESAI: ${job.status}`;
  }
  for (const m of msgs) { const r = await resolve(m.id as string); if (!r.startsWith("ok:")) bad.push(`${m.body ?? m.raw_type}: ${r}`); }
  return bad;
}

/** PRNG deterministik (mulberry32) agar rangkaian "acak" selalu sama dan dapat diulang auditor. */
const rng = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const KINDS: Kind[] = ["teks", "teks", "minta", "keluhan", "stiker", "reaksi", "foto"];
const KINDS_AWAL: Kind[] = ["teks", "minta", "keluhan", "stiker", "reaksi"]; // tanpa foto: foto di awal meneruskan sebelum model dipanggil, sehingga tidak ada panggilan model untuk disuntiki
const KINDS_MODEL: Kind[] = ["teks", "minta", "keluhan", "foto"]; // jenis yang MENGGANTIKAN/menyela jawaban (bukan stiker/reaksi)

async function playScenario(seed: number, plan: Injection[]) {
  const x = await world();
  await inbound({ text: "Halo, mau tanya program KPK-CONTOH", id: `wamid.uji.awal${seed}` });
  const conv = await convId(x.w.chA.id);
  const pending = plan.map((p, i) => ({ ...p, i }));
  const sendNow = async (e: { kind: Kind; i: number }) => { await send(e.kind, e.i); };
  for (const e of pending.filter((p) => p.at === "awal")) await sendNow(e);
  let duringModel = 0;
  const p = prov(async (req, n) => {
    for (const e of pending.filter((q2) => q2.at === n)) { await sendNow(e); duringModel++; }
    const last = [...req.messages].reverse().find((m) => m.role === "user")?.content ?? "";
    if (/manusia/.test(last)) return eskalasi("minta_manusia");
    if (/Sertifikat/.test(last)) return eskalasi("keluhan");
    return jawab(`Jawaban untuk ${req.messages.filter((m) => m.role === "user").length} pesan.`);
  });
  await drainJobs(conv, p.provider);
  let after = 0;
  for (const e of pending.filter((q2) => typeof q2.at === "number" && (q2.at as number) > p.seen.length)) { await sendNow(e); after++; } // panggilan model yang dijanjikan tak terjadi: kirim sesudahnya
  await drainJobs(conv, p.provider);
  return { conv, p, plan, duringModel, after };
}

describe("@tahap-4 G4I-01 — invarian: setiap pesan pelanggan yang layak berakhir di tepat satu keadaan yang terbukti (rangkaian terencana + acak berbenih)", () => {
  const SCRIPTED: Array<[string, Injection[]]> = [
    ["permintaan manusia masuk saat model pertama berjalan", [{ kind: "minta", at: 1 }]],
    ["keluhan masuk saat model pertama berjalan, lalu stiker saat model kedua", [{ kind: "keluhan", at: 1 }, { kind: "stiker", at: 2 }]],
    ["dua pesan teks beruntun saat model berjalan, satu reaksi di awal", [{ kind: "reaksi", at: "awal" }, { kind: "teks", at: 1 }, { kind: "teks", at: 2 }]],
    ["foto saat model berjalan, lalu teks", [{ kind: "foto", at: 1 }, { kind: "teks", at: 2 }]],
    ["semua jenis di awal", [{ kind: "teks", at: "awal" }, { kind: "stiker", at: "awal" }, { kind: "minta", at: "awal" }, { kind: "reaksi", at: "awal" }]],
  ];
  for (const [label, plan] of SCRIPTED) {
    it(`terencana: ${label}`, async () => {
      const r = await playScenario(1000 + plan.length, plan);
      expect(await invariantViolations(r.conv)).toEqual([]);
      expect((await q("select count(*)::int n from automation_jobs where conversation_id=$1 and status in ('menunggu','diproses')", [r.conv]))[0]!.n).toBe(0);
    });
  }
  for (const seed of [11, 23, 37, 41, 59, 73, 89, 97]) {
    it(`acak berbenih ${seed}: 2–4 pesan, jenis dan waktu masuk (awal / selama model ke-n) diundi; ≥ 1 pesan benar-benar masuk SELAMA panggilan model; invarian terpenuhi`, async () => {
      const rnd = rng(seed);
      const count = 2 + Math.floor(rnd() * 3);
      const plan: Injection[] = [{ kind: KINDS_MODEL[Math.floor(rnd() * KINDS_MODEL.length)]!, at: 1 }]; // pesan pertama SELALU menyela panggilan model pertama
      while (plan.length < count) {
        const awal = rnd() < 0.3;
        plan.push(awal ? { kind: KINDS_AWAL[Math.floor(rnd() * KINDS_AWAL.length)]!, at: "awal" } : { kind: KINDS[Math.floor(rnd() * KINDS.length)]!, at: 1 + Math.floor(rnd() * 3) });
      }
      const r = await playScenario(seed, plan);
      expect(r.duringModel, `rangkaian ${JSON.stringify(plan)} harus menyela panggilan model`).toBeGreaterThanOrEqual(1);
      expect(await invariantViolations(r.conv), JSON.stringify(plan)).toEqual([]);
      expect((await q("select count(*)::int n from automation_jobs where conversation_id=$1 and status in ('menunggu','diproses')", [r.conv]))[0]!.n, JSON.stringify(plan)).toBe(0);
      // tidak pernah ada dua jawaban AI untuk pesan yang sama: setiap job terkirim punya cakupan unik
      const cov = (await q("select payload->>'coverageMessageId' c from automation_jobs where conversation_id=$1 and outbound_message_id is not null order by created_at", [r.conv])).map((j) => j.c);
      expect(new Set(cov).size).toBe(cov.length);
    });
  }
});
