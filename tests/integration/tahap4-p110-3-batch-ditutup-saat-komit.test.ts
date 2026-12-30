/**
 * @tahap-4 P110-3 (audit PR #108 dan #110, 27 Des 2026, §5; ADR-0044 §4.3 dan §10) — TES PENJAGA pada PIPELINE nyata: pesan masuk → job → model TIRUAN → penjaga → titik komit → Meta (mock Graph) → basis data nyata.
 *
 * Yang dijaga: PENERUSAN `disebut` dari keputusan (`ai-decide.ts`, `statusBuka.disebut`) ke titik komit (`ai-reply.ts` → `registrationClosedReason`, `card-commit-check.ts`). `disebut` = kode batch yang BOLEH ditawarkan saat
 * keputusan dan disebut pada kalimat berpernyataan buka. Bila batch yang disebut ditutup DI ANTARA keputusan dan komit, sedangkan batch lain program itu masih buka dan `kode_batch` kosong, HANYA cek `disebut`
 * (`batch_disebut_tidak_terbuka`) yang menahan jawaban. Dahulu tidak ada tes pipeline yang menutup batch pada sela itu; mencabut penerusan `disebut` tidak membuat tes mana pun gagal (baris 51 `card-commit-check.ts`
 * menjadi kode mati di jalur nyata).
 *
 * MAKNA "bukti tesnya bekerja" (BUKAN "gagal di main"): tes ini LULUS pada `main` karena perilakunya sudah benar. Buktinya bekerja = GAGAL bila penerusan `disebut` dicabut sementara (`disebut: []` di `ai-decide.ts`);
 * pencabutan dijalankan terpisah dan dicatat di laporan, TIDAK pernah disimpan di repository.
 *
 * Sela dibuka TANPA kait di kode produksi: sebuah koneksi pemilik menahan kunci baris batch yang akan diminta titik komit (`FOR SHARE`, `registrationClosedReason`) sehingga transaksi komit MENGANTRE; selagi mengantre,
 * tes menutup batch di dalam transaksi penahan lalu COMMIT. `FOR SHARE` yang menunggu membaca versi baris TERBARU (READ COMMITTED). Pola yang sama dengan `orderedRace` di `tahap6-followup-batal-percakapan.test.ts` (bagian H)
 * dan blok "tindak lanjut T1" di `tahap4-g4i-06-cek-kartu-saat-komit.test.ts`. Keputusan membaca baris jadwal dengan SELECT biasa (tidak menunggu kunci baris), jadi hanya titik komit yang antre.
 *
 * `kode_batch` pada keputusan model SENGAJA KOSONG (inti tes): bila diisi, penutupan batch itu ditangkap jalur LAMA `tidak_ada_jadwal_terbuka` dan tes menjadi vakum terhadap pencabutan `disebut` (kontrol 5 mendokumentasikannya).
 * Data CONTOH dari `world()`; tidak ada nomor, rahasia, atau data pelanggan. Hasil = TERBUKTI SIMULASI (basis data nyata; Meta dan model TIRUAN); perilaku Meta dan model nyata belum diuji.
 * Batas yang tetap diakui: yang dijaga hanya pembacaan di titik komit; celah milidetik hingga detik SESUDAH komit (sebelum panggilan Meta) tetap ada (ADR-0040 §5).
 */
import { randomUUID } from "node:crypto";
import { Client as PgClient } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, renderIntro, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { openClaimBatchMentions } from "@/modules/shared/fact-text";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { addBatch, world, type World } from "../helpers/ai-world";
import { convId, inbound } from "../helpers/inbox";
import { TEST_OWNER_URL } from "../test-env";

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
const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
const jawab = (teks: string, o: Record<string, unknown> = {}) => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o }));
const PROGRAM = { program: "KPK-CONTOH" }; // TANPA kode_batch: inti tes (lihat kepala berkas)
const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
const escalation = async (conv: string) => (await q("select reason, routed from ai_escalations where conversation_id=$1", [conv]))[0];
const aiOutbound = async (conv: string) => (await q("select body from messages where conversation_id=$1 and direction='keluar' and source='ai'", [conv])).filter((r) => !INTRO_TEXTS.has(String(r.body))).length;

const ALASAN = "status_pendaftaran_berubah:batch_disebut_tidak_terbuka";
const TEKS_B1 = "Pendaftaran batch B-1 masih dibuka, silakan mendaftar."; // kalimat yang sudah terbukti terkirim pada kontrol positif P104-1

// ───────────────────────────── Penahan kunci baris (koneksi pemilik) ─────────────────────────────
type Penahan = {
  /** SQL tambahan DI DALAM transaksi penahan (mis. UPDATE yang menutup batch); baru terlihat pihak lain sesudah `lepas()`. */
  jalan: (sql: string, params?: unknown[]) => Promise<void>;
  /** COMMIT lalu tutup koneksi (kunci lepas; perubahan `jalan` berlaku). Idempoten. */
  lepas: () => Promise<void>;
  /** Tutup koneksi TANPA COMMIT (ROLLBACK otomatis). Wajib di `finally`: tanpa ini `resetDb()` (TRUNCATE) menggantung bila tes gagal di tengah. Idempoten. */
  tinggalkan: () => Promise<void>;
};
async function tahan(lockSql: string, params: unknown[] = []): Promise<Penahan> {
  const c = new PgClient({ connectionString: TEST_OWNER_URL });
  await c.connect();
  let selesai = false;
  try { await c.query("BEGIN"); await c.query(lockSql, params); } catch (e) { await c.end().catch(() => undefined); throw e; }
  return {
    jalan: async (sql, p = []) => { await c.query(sql, p); },
    lepas: async () => { if (selesai) return; selesai = true; try { await c.query("COMMIT"); } finally { await c.end(); } },
    tinggalkan: async () => { if (selesai) return; selesai = true; await c.end().catch(() => undefined); }, // koneksi putus ⇒ transaksi dibatalkan ⇒ kunci lepas
  };
}
/**
 * Menunggu sampai >= n sesi menunggu kunci baris. Dibaca dari `pg_locks` (terlihat oleh semua peran); `pg_stat_activity.query` TIDAK dapat dipakai karena sesi aplikasi tampil "<insufficient privilege>" bagi pemilik.
 * Satu-satunya penunggu yang sah pada tes ini = transaksi komit pada `FOR SHARE` `registrationClosedReason` (penahan hanya memegang baris batch).
 */
async function tungguPenunggu(n: number, ms = 10_000): Promise<void> {
  const batas = Date.now() + ms;
  for (;;) {
    const r = await q("select count(distinct pid)::int n from pg_locks where not granted and locktype in ('transactionid', 'tuple')");
    if (Number(r[0].n) >= n) return;
    if (Date.now() > batas) throw new Error(`tungguPenunggu: batas waktu menunggu ${n} sesi yang menunggu kunci baris`);
    await new Promise((res) => setTimeout(res, 20));
  }
}

/** Cara menutup SATU batch di dalam transaksi penahan (`te_batch_guard` mensyaratkan version + 1; menutup baris terbit tidak perlu kembali ke draft). */
const DI = "where kode = 'KPK-CONTOH' and lower(batch_code) = lower($1)";
const CARA_TUTUP: Record<string, (h: Penahan, kb: string) => Promise<void>> = {
  "status manual Tutup": (h, kb) => h.jalan(`update program_batches set manual_status = 'tutup', version = version + 1 ${DI}`, [kb]),
  "status manual Penuh": (h, kb) => h.jalan(`update program_batches set manual_status = 'penuh', version = version + 1 ${DI}`, [kb]),
  "diarsipkan": (h, kb) => h.jalan(`update program_batches set publish_status = 'diarsipkan', version = version + 1 ${DI}`, [kb]),
  // cut-off lewat lewat jalur resmi: draft → ubah → terbit ulang (trigger TE023 melarang mengubah data penawaran baris terbit); satu transaksi, tiga kali version + 1; cut-off lampau memakai `now() - 2 hari` (bukan jam mesin)
  "cut-off lewat (draft, ubah, terbit; satu transaksi)": async (h, kb) => {
    await h.jalan(`update program_batches set publish_status = 'draft', published_by = null, published_at = null, version = version + 1 ${DI}`, [kb]);
    await h.jalan(`update program_batches set cutoff_at = now() - interval '2 days', version = version + 1 ${DI}`, [kb]);
    await h.jalan(`update program_batches set publish_status = 'terbit', published_by = $2, published_at = now(), version = version + 1 ${DI}`, [kb, randomUUID()]);
  },
};

/** Mulai satu giliran: pesan masuk, job, model TIRUAN yang menjawab `jawaban` (dicatat di `seen`). Belum dijalankan. */
async function siapkan(x: World, pesan: string, jawaban: CompletionResult) {
  await inbound({ text: pesan });
  const conv = await convId(x.w.chA.id);
  const job = (await q("select id from automation_jobs where conversation_id=$1 and kind='ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]!.id as string;
  const seen: CompletionRequest[] = [];
  const provider: AiProvider = createMockProvider(async (req) => { seen.push(req); return jawaban; });
  await fast(job);
  return { conv, job, seen, jalankan: () => runAutomationJob(job, { provider }) };
}

/**
 * Satu giliran dengan SELA di antara keputusan dan komit. `kunci` = kode batch yang barisnya ditahan (`FOR UPDATE`) SEBELUM job jalan; `tutup` dijalankan di dalam transaksi penahan ketika titik komit SUDAH mengantre di
 * `registrationClosedReason`; `null` = kontrol (kunci dilepas tanpa perubahan).
 */
async function giliranDenganSela(x: World, pesan: string, jawaban: CompletionResult, kunci: string, tutup: ((h: Penahan) => Promise<void>) | null) {
  const t = await siapkan(x, pesan, jawaban);
  const h = await tahan("select id from program_batches where kode = 'KPK-CONTOH' and lower(batch_code) = lower($1) for update", [kunci]);
  let run: ReturnType<typeof t.jalankan> | undefined;
  try {
    run = t.jalankan(); run.catch(() => undefined);
    await tungguPenunggu(1);
    // BUKTI SELA: keputusan selesai (model dipanggil 1x), jawaban belum tercatat/terkirim, job masih diproses (titik komit menunggu kunci baris batch)
    expect(t.seen, "keputusan selesai: model dipanggil tepat 1x").toHaveLength(1);
    expect(await aiOutbound(t.conv), "belum ada jawaban tercatat").toBe(0);
    expect(answers(), "belum ada jawaban terkirim").toHaveLength(0);
    expect((await q("select status from automation_jobs where id=$1", [t.job]))[0]!.status, "titik komit sedang menunggu").toBe("diproses");
    if (tutup) await tutup(h);
    await h.lepas();
    return { ...t, r: await run };
  } finally { await h.tinggalkan(); await run?.catch(() => undefined); }
}

async function expectDitahanDiKomit(t: { conv: string; job: string; seen: CompletionRequest[]; r: { status: string; reason?: string } }) {
  expect(t.r).toMatchObject({ status: "ditahan", reason: ALASAN });
  expect(answers(), "0 jawaban terkirim").toHaveLength(0);
  expect(await aiOutbound(t.conv), "jawaban tidak dicatat").toBe(0);
  expect(t.seen, "tanpa panggilan model kedua").toHaveLength(1);
  expect(await escalation(t.conv), "eskalasi tercatat dan dirutekan").toMatchObject({ reason: "default", routed: true });
  expect((await q("select ai_status, ai_off_reason from conversations where id=$1", [t.conv]))[0]).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
  expect(intros(), "hanya pengantar resmi, bukan jawaban tentang program").toHaveLength(1);
  expect((await q("select status, status_reason from automation_jobs where id=$1", [t.job]))[0]).toMatchObject({ status: "ditahan", status_reason: ALASAN });
  // audit_log tidak dikosongkan `resetDb()` (append-only): SEMUA asersi audit dibatasi `object_id` milik tes ini
  const [held] = await q("select metadata from audit_log where action='automation.job_held' and object_id=$1", [t.job]);
  expect(held!.metadata).toMatchObject({ reason: ALASAN, program: "KPK-CONTOH", conversationId: t.conv });
  const [esc] = await q("select metadata from audit_log where action='conversation.ai_escalated' and object_id=$1", [t.conv]);
  expect(esc!.metadata).toMatchObject({ reason: ALASAN, escalationReason: "default", jobId: t.job });
  expect(JSON.stringify([held!.metadata, esc!.metadata]), "isi jawaban tidak ikut audit (AGENTS §9)").not.toContain("masih dibuka");
}

describe("@tahap-4 P110-3 pipeline: batch yang DISEBUT teks model ditutup di antara keputusan dan komit ⇒ ditahan dan dieskalasi", () => {
  // Dunia: B-1 (bawaan `world()`) dan B-2 buka; model menyebut B-1 buka tanpa `kode_batch`. Sesudah keputusan, B-1 ditutup; B-2 tetap buka ⇒ `open` tidak kosong ⇒ HANYA cek `disebut` yang menahan.
  it.each(Object.keys(CARA_TUTUP))("B-1 disebut 'masih dibuka', B-2 tetap buka, B-1 ditutup di sela (%s) ⇒ TIDAK terkirim, tidak dicatat, dieskalasi default; 0 jawaban", async (cara) => {
    const x = await world(async () => { await addBatch("KPK-CONTOH", { batch: "B-2", cutoffDays: 20 }); });
    expect(openClaimBatchMentions(TEKS_B1, ["B-1", "B-2"]), "prasyarat diagnostik: pencocok kalimat menyebut B-1 saja").toEqual(["B-1"]);
    const t = await giliranDenganSela(x, "Batch B-1 masih bisa daftar?", jawab(TEKS_B1, PROGRAM), "B-1", (h) => CARA_TUTUP[cara]!(h, "B-1"));
    await expectDitahanDiKomit(t);
  }, 60_000);

  it("bentuk angka (P110-1): batch 17, 20, dan B-1 buka; 'Batch 17 masih dibuka.' tanpa `kode_batch`; batch 17 ditutup di sela ⇒ ditahan di titik komit", async () => {
    const x = await world(async () => { await addBatch("KPK-CONTOH", { batch: "17" }); await addBatch("KPK-CONTOH", { batch: "20" }); });
    const teks = "Batch 17 masih dibuka.";
    expect(openClaimBatchMentions(teks, ["B-1", "17", "20"]), "prasyarat diagnostik: pencocok kalimat menyebut 17 saja").toEqual(["17"]);
    const t = await giliranDenganSela(x, "Batch 17 masih bisa daftar?", jawab(teks, PROGRAM), "17", (h) => CARA_TUTUP["status manual Tutup"]!(h, "17"));
    await expectDitahanDiKomit(t);
  }, 60_000);
});

describe("@tahap-4 P110-3 kontrol (BUKAN bukti P110-3): sela yang sama, jawaban sah tetap terkirim atau jalur lama tetap menahan", () => {
  it("kontrol positif tanpa penutupan: kunci B-1 ditahan lalu dilepas TANPA perubahan ⇒ jawaban sah terkirim tepat satu kali (sela dan penahan kunci sendiri tidak membuat tes menahan)", async () => {
    const x = await world(async () => { await addBatch("KPK-CONTOH", { batch: "B-2", cutoffDays: 20 }); });
    const t = await giliranDenganSela(x, "Batch B-1 masih bisa daftar?", jawab(TEKS_B1, PROGRAM), "B-1", null);
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
    expect(bodyOf(answers()[0]!)).toBe(TEKS_B1);
    expect(await aiOutbound(t.conv), "jawaban tercatat satu kali").toBe(1);
    expect(intros(), "tanpa eskalasi").toHaveLength(0);
  }, 60_000);

  it("kontrol positif: batch LAIN yang ditutup di sela (B-2 ditutup, teks menyebut B-1 yang tetap buka) ⇒ terkirim; cek `disebut` hanya menilai batch yang disebut", async () => {
    const x = await world(async () => { await addBatch("KPK-CONTOH", { batch: "B-2", cutoffDays: 20 }); });
    const t = await giliranDenganSela(x, "Batch B-1 masih bisa daftar?", jawab(TEKS_B1, PROGRAM), "B-2", (h) => CARA_TUTUP["status manual Tutup"]!(h, "B-2"));
    expect(t.r).toMatchObject({ status: "selesai" });
    expect(answers()).toHaveLength(1);
    expect(bodyOf(answers()[0]!)).toBe(TEKS_B1);
    expect((await q("select manual_status from program_batches where kode='KPK-CONTOH' and batch_code='B-2'"))[0]).toMatchObject({ manual_status: "tutup" }); // prasyarat: B-2 memang tertutup pada sela
    expect(intros(), "tanpa eskalasi").toHaveLength(0);
  }, 60_000);

  // `kode_batch` DIISI model ⇒ penutupan batch itu ditangkap jalur LAMA `tidak_ada_jadwal_terbuka` (tidak ada baris terbuka untuk kode_batch itu), TANPA membutuhkan `disebut`. Tes ini tetap LULUS saat `disebut`
  // dicabut: pola yang sama dengan label "kontrol regresi jalur status lama, bukan bukti P110-1" di tahap4-p104-1-batch-tutup-pipeline.test.ts. Ia mendokumentasikan mengapa tes bukti memakai `kode_batch` kosong.
  it("kontrol jalur LAMA, BUKAN bukti P110-3: model mengisi `kode_batch` 'B-1' dan B-1 ditutup di sela ⇒ ditahan dengan alasan lama 'tidak_ada_jadwal_terbuka' (bukan 'batch_disebut_tidak_terbuka')", async () => {
    const x = await world(async () => { await addBatch("KPK-CONTOH", { batch: "B-2", cutoffDays: 20 }); });
    const t = await giliranDenganSela(x, "Batch B-1 masih bisa daftar?", jawab(TEKS_B1, { ...PROGRAM, kode_batch: "B-1" }), "B-1", (h) => CARA_TUTUP["status manual Tutup"]!(h, "B-1"));
    expect(t.r).toMatchObject({ status: "ditahan", reason: "status_pendaftaran_berubah:tidak_ada_jadwal_terbuka" });
    expect(answers(), "0 jawaban terkirim").toHaveLength(0);
    expect(await aiOutbound(t.conv), "jawaban tidak dicatat").toBe(0);
    expect(await escalation(t.conv)).toMatchObject({ reason: "default", routed: true });
  }, 60_000);
});
