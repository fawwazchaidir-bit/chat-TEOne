/**
 * @tahap-6 PR B1 — TES PERBAIKAN pascatinjauan (F1–F8): urutan kunci, pencabutan opt-out, kepemilikan sewa pada blok catch, audit tidak ganda, pengurasan antrean masuk,
 * galat baca flag, sumber batas D-29, dan normalisasi UUID tim (src/modules/follow-up/*, src/modules/automation/reply-limit.ts).
 *
 * STATUS: DIRANCANG sebagai bukti SIMULASI (database nyata + MockGraph lokal) dan berstatus "Dibuat, belum diuji" sampai dijalankan. Hasil eksekusi dicatat di PR/laporan Tahap 6;
 * BUKAN bukti Meta nyata. Semua data SINTETIS dan bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper; tanpa data pelanggan sungguhan.
 *
 * Cakupan:
 *  F1  urutan kunci percakapan → jadwal → langkah (`lockSchedule` di `settleStep`). Dua tes DETERMINISTIK memegang kunci baris jadwal lewat koneksi terpisah yang meniru dua pernyataan `cancelFollowUps`,
 *      lalu memastikan penutupan langkah (pasca-kirim dan penyapu) MENUNGGU kunci itu sebelum menyentuh langkah dan tidak membuat siklus tunggu. Satu tes KONKURENSI (8 putaran, webhook pelanggan nyata
 *      serentak dengan penolakan Meta) memeriksa keadaan akhir yang konsisten; tes ini TIDAK memaksa urutan tertentu (jitter), jadi hanya menaikkan peluang menemukan balapan.
 *  F2  `opt_out_revoked_at`: pencabutan admin mengisi kolom; pemindaian historis hanya memeriksa pesan SESUDAH pencabutan; pesan "stop" BARU sesudah pencabutan tetap memicu opt-out lagi.
 *  F3  kepemilikan di blok catch `processStep`: sewa lama tidak menutup langkah milik sewa baru; `dikirim` hanya ditutup bila `message_id` = pesan berkunci `fu-<id>`.
 *  F4  penutupan yang kalah balapan dari penyapu tidak menulis audit/tanda tinjau ganda.
 *  F5  `drainInboundQueue`/`runDueFollowUps`: antrean masuk dikuras SEBELUM klaim; flag mati tidak menyentuh antrean; galat pengurasan tidak menggagalkan siklus.
 *  F6  galat BACA flag ≠ flag mati: tanpa pembatalan massal, titik komit menunda, tahap sebelum kirim melewati langkah. Galat baca disimulasikan dengan `REVOKE SELECT` sementara pada peran aplikasi.
 *  F7  `evaluateReplyLimit`: bawaan HANYA `ai`; runner memakai `["ai", "follow_up"]`; jalur AI tidak memakai `follow_up`.
 *  F8  UUID tim huruf besar dan kecil memakai kunci advisory yang sama.
 *  F9/F10 (aturan teks dan frasa opt-out) tidak di sini: dicakup tes unit pada `tests/unit/tahap6-followup-*-units.test.ts`.
 *
 * ASERSI YANG BERGANTUNG PADA DETAIL IMPLEMENTASI (kebenarannya dibaca dari kode; bila gagal, periksa dulu asumsi ini):
 *  • F1/F4 menahan POST di MockGraph (`mock.hold("send")`) dan menunggu antrean kunci lewat `pg_locks` (kolom `granted = false`); keduanya hanya menyiratkan "ada transaksi menunggu kunci" di database uji serial.
 *  • F3 memakai `deps.now` yang melempar SEKALI untuk memicu blok catch tanpa menyentuh kode produksi; panggilan pertama `nowFn` di titik komit ada DI DALAM transaksi (sesudah kunci percakapan),
 *    dan panggilan pertama sesudah Meta menjawab ada pada argumen penutupan pasca-kirim (`closeWithAudit(..., nowFn(), ...)`).
 *  • F6 mencabut dan memberikan kembali `SELECT` pada `feature_flag_overrides` untuk `teone_app` (hak diberikan langsung oleh `db/grants.sql`); selalu dikembalikan di `finally`.
 *  • Pembaca flag ketat (`readFollowUpFlagStrict`) tidak diekspor; ia diuji lewat perilaku `sweepFollowUps`/`processStep`, bukan sebagai unit.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client as PgClient } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { createMockProvider, type AiProvider, type CompletionRequest, type CompletionResult } from "@/modules/ai-agents";
import { runAutomationJob } from "@/modules/automation";
import { evaluateReplyLimit, type ReplyLimitSource } from "@/modules/automation/reply-limit";
import { setFollowUpOptOut } from "@/modules/follow-up/controls";
import { claimStep, drainInboundQueue, processStep, runDueFollowUps, sweepFollowUps } from "@/modules/follow-up/runner";
import { saveFollowUpText, setTeamFollowUpEnabled } from "@/modules/follow-up/texts";
import { acquireSendSlot, resetRateLimiterForTests } from "@/modules/whatsapp-adapter/rate-limiter";
import { world as aiWorld } from "../helpers/ai-world";
import { ownerQuery } from "../helpers/db";
import { convId, inbound } from "../helpers/inbox";
import { enableFollowUp, q } from "../helpers/tahap6";
import {
  CUSTOMER2, PHONE_ADM, addMin, adminSaysDirect, auditOf, convOf, customerWebhook, dueOf, fuMessages, fuWorld, recentLocalInstant, runAt, scheduleOf, scheduleSeeded,
  seedRepliedConversation, stepIdOf, stepsOf, useFuHarness as installFuHarness,
  type FuWorld, type RunSummary, type SeedOpts, type Seeded,
} from "../helpers/tahap6-followup";
import { TEST_OWNER_URL } from "../test-env";
import { WABA, envelope, messagesChange, postWebhook, secAgo, textMsg } from "../helpers/whatsapp";

const { mock } = installFuHarness(); // alias: nama berawalan "use" memicu aturan hooks React di luar komponen

const LONG = 120_000;
const root = path.resolve(import.meta.dirname, "../..");
const T10 = () => recentLocalInstant(10, 0); // 10.00 WIB: FU-1 12.00 (T+2j), FU-2 09.00 esok hari (T+23j)
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ───────────────────────────── Penolong lokal ─────────────────────────────
const mkWorld = (o: { flag?: boolean; teamReady?: boolean; verified?: boolean } = {}) => fuWorld({ mockGraph: mock, ...o });

/** Satu percakapan berjadwal: seed (pemicu + balasan AI) → jadwal lahir lewat penjadwal NYATA; due, id langkah, dan id percakapan siap pakai. */
type Sched = { s: Seeded; id: string; conv: string; due1: Date; due2: Date; step1Id: string; step2Id: string };
async function sched(w: FuWorld, o: SeedOpts = {}): Promise<Sched> {
  const s = await seedRepliedConversation(w, o);
  if (!s.scheduleId) throw new Error(`jadwal tidak lahir (alasan: ${s.scheduleReason ?? "?"})`);
  const steps = await stepsOf(s.scheduleId);
  return { s, id: s.scheduleId, conv: s.conversationId, due1: dueOf(steps, 1), due2: dueOf(steps, 2), step1Id: await stepIdOf(s.scheduleId, 1), step2Id: await stepIdOf(s.scheduleId, 2) };
}

const stepView = async (scheduleId: string) => (await stepsOf(scheduleId)).map((x) => [x.step, x.status, x.reason]);
const posts = () => mock.sends().length;
const countOf = async (sql: string, p: unknown[] = []) => Number((await q(sql, p))[0].n);
const pendingEvents = () => countOf("select count(*)::int n from inbound_events where status = 'pending'");
const controlsRow = async (conv: string) => (await q("select * from follow_up_chat_controls where conversation_id = $1", [conv]))[0] as Record<string, unknown> | undefined;

/** AI tetap Aktif pada versi 0 dan tanda "perlu ditinjau" = `flag` (bawaan: TANPA tanda). */
async function expectAi(conv: string, label: string, flag: string | null = null) {
  expect(await convOf(conv), `${label}: status AI/tanda tinjau`).toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 0, review_flag: flag });
}

async function waitUntil(pred: () => Promise<boolean>, ms = 8000, label = "waitUntil") {
  const end = Date.now() + ms;
  while (!(await pred())) { if (Date.now() > end) throw new Error(`${label}: batas waktu`); await sleep(20); }
}

/** Pesan keluar langsung lewat SQL pemilik (tanpa hook). `n` > 1 menyisipkan n pesan berurutan (received_at = at + 1 detik, 2 detik, …). */
async function insertOutbound(conv: string, source: "follow_up" | "ai" | "te_one" | "whatsapp_business_app", o: { at: Date; status?: string; n?: number }): Promise<void> {
  await ownerQuery(
    `insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at)
     select c.id, c.channel_id, 'keluar', $2::text, 'text', 'Pesan keluar uji. (CONTOH)', $3::text, $4::timestamptz + (g * interval '1 second') from conversations c, generate_series(1, $5::int) g where c.id = $1`,
    [conv, source, o.status ?? "diterima_api", o.at, o.n ?? 1]);
}

/** Batas waktu klien Meta dinaikkan selama berkas/blok ini: penahanan POST di MockGraph tidak boleh berubah menjadi timeout klien (bawaan uji 1500 ms). */
function installLongMetaTimeout() {
  let prev: string | undefined;
  beforeAll(() => { prev = process.env.META_HTTP_TIMEOUT_MS; process.env.META_HTTP_TIMEOUT_MS = "20000"; resetEnvCacheForTests(); });
  afterAll(() => { if (prev === undefined) delete process.env.META_HTTP_TIMEOUT_MS; else process.env.META_HTTP_TIMEOUT_MS = prev; resetEnvCacheForTests(); });
}

/** Koneksi pemilik terpisah dengan transaksi terbuka: meniru transaksi lain (mis. hook ingest) yang memegang kunci baris. WAJIB ditutup lewat `closeOwnerTx` di `finally`. */
async function openOwnerTx(): Promise<PgClient> {
  const c = new PgClient({ connectionString: TEST_OWNER_URL });
  await c.connect();
  await c.query("begin");
  return c;
}
async function closeOwnerTx(c: PgClient): Promise<void> {
  try { await c.query("rollback"); } catch { /* koneksi sudah ditutup atau transaksi sudah selesai: abaikan */ }
  await c.end().catch(() => undefined);
}
/** Meniru pernyataan PERTAMA `cancelFollowUps` (jadwal) milik hook yang sudah memegang kunci percakapan. Mengembalikan id jadwal yang dibatalkan. */
async function hookCancelSchedule(c: PgClient, conv: string): Promise<string> {
  const r = await c.query("update follow_up_schedules set status = 'batal', cancel_reason = 'pelanggan_membalas', canceled_at = now(), updated_at = now() where conversation_id = $1 and status = 'aktif' returning id", [conv]);
  expect(r.rowCount, "hook (tiruan) harus mengunci tepat satu jadwal aktif").toBe(1);
  return r.rows[0].id as string;
}
/** Meniru pernyataan KEDUA `cancelFollowUps` (langkah `terjadwal`/`diproses`). Mengembalikan jumlah langkah yang dibatalkan. */
async function hookCancelSteps(c: PgClient, scheduleId: string): Promise<number> {
  const r = await c.query("update follow_up_steps set status = 'batal', reason = 'pelanggan_membalas', lease_id = null, locked_until = null, updated_at = now() where schedule_id = $1 and status in ('terjadwal','diproses')", [scheduleId]);
  return r.rowCount ?? 0;
}
/**
 * Apakah baris langkah BEBAS dari kunci transaksi lain? `FOR UPDATE NOWAIT` pada koneksi terpisah: galat 55P03 (`lock_not_available`) = ada transaksi yang memegang kunci baris itu. Perubahan yang belum dikomit TIDAK terlihat
 * dari koneksi lain, jadi inilah satu-satunya cara membedakan "penutup sudah mengunci langkah" (urutan lama: langkah dulu) dari "penutup masih menunggu kunci jadwal tanpa memegang apa pun" (urutan baru: jadwal dulu).
 */
async function stepRowIsFree(stepId: string): Promise<boolean> {
  const c = await openOwnerTx();
  try {
    await c.query("select id from follow_up_steps where id = $1 for update nowait", [stepId]);
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "55P03") return false;
    throw e;
  } finally {
    await closeOwnerTx(c);
  }
}
/** Menunggu sampai ada transaksi yang MENUNGGU kunci (`pg_locks.granted = false`). Pada database uji serial itu adalah transaksi runner/penyapu yang sedang diuji. */
const waitForLockWait = (label: string) => waitUntil(async () => (await countOf("select count(*)::int n from pg_locks where not granted")) > 0, 8000, `${label}: tidak ada transaksi yang menunggu kunci`);
const deadlockCount = () => countOf("select deadlocks::int n from pg_stat_database where datname = current_database()");

/**
 * Menahan antrean batas kecepatan satu nomor ("pencuri token", pola tahap6-followup-runner): permintaan kirim yang SUDAH melewati titik komit menunggu di antrean batas kecepatan —
 * SESUDAH komit dan SEBELUM `preSend`. Berhenti dengan memanggil fungsi yang dikembalikan.
 */
function starveSendSlots(phoneNumberId: string) {
  let on = true;
  const loop = (async () => { while (on) { await acquireSendSlot(phoneNumberId, 1, { maxWaitMs: 0 }); await sleep(10); } })();
  return async () => { on = false; await loop; };
}

/** Mencabut hak `privs` peran aplikasi pada `table` selama `fn`, dan SELALU mengembalikannya (hak diberikan langsung oleh `db/grants.sql`). Hanya nama tetap dari tes ini yang dipakai. */
async function withRevoked<T>(table: "feature_flag_overrides" | "inbound_events", privs: "select", fn: () => Promise<T>): Promise<T> {
  await ownerQuery(`revoke ${privs} on ${table} from teone_app`);
  try { return await fn(); } finally { await ownerQuery(`grant ${privs} on ${table} to teone_app`); }
}

/** Webhook pelanggan yang DISIMPAN di `inbound_events` (balasan 200) tetapi BELUM di-ingest (tanpa `drain`; `WORKER_INLINE=false` di uji). Mengembalikan wamid. */
async function postPendingCustomer(from: string, text: string): Promise<string> {
  const id = `wamid.uji.fu-antre.${randomUUID().slice(0, 10)}`;
  const r = await postWebhook(envelope([messagesChange({ phoneId: PHONE_ADM, messages: [textMsg(id, from, text, secAgo(5))], contacts: [{ wa_id: from, profile: { name: "Peserta Uji" } }] })], WABA));
  expect(r.status, `webhook ditolak: ${r.text}`).toBe(200);
  return id;
}

const errorLines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => c.map(String).join(" "));
const DEADLOCK_RE = /deadlock|40P01|galat tak tertangani|gagal ditutup/i;

// ═════════════════════════════════════════ F1. URUTAN KUNCI ═════════════════════════════════════════
describe("@tahap-6 perbaikan F1: urutan kunci percakapan → jadwal → langkah; penutupan langkah tidak berpapasan terbalik dengan pembatalan (KRM-01/R-01/DAI-02)", () => {
  installLongMetaTimeout();

  it("DETERMINISTIK, jalur pasca-kirim: hook (tiruan) memegang kunci JADWAL; FU-1 ditolak Meta ⇒ penutupan MENUNGGU kunci jadwal (belum menyentuh langkah), hook mengubah FU-2 lalu komit tanpa deadlock; hasil 'failed' dengan kategori Meta (bukan galat), FU-1 'gagal', FU-2 'batal'", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    mock.sendMode = "http400";
    const release = mock.hold("send");
    const blocker = await openOwnerTx();
    try {
      const claimed = await claimStep(a.step1Id, a.due1);
      expect(claimed, "FU-1 diklaim").not.toBeNull();
      const pending = processStep(claimed!, { now: () => a.due1 });
      await mock.waitFor(() => mock.sends().length === 1); // POST sudah tiba di mock: titik komit dan preSend sudah lewat, langkah 'dikirim'
      const scheduleId = await hookCancelSchedule(blocker, a.conv); // kunci baris jadwal dipegang transaksi lain (urutan hook: jadwal dulu)
      expect(scheduleId).toBe(a.id);
      release(); // Meta menolak (400): runner masuk penutupan pasca-kirim
      await waitForLockWait("pasca-kirim");
      expect(await stepRowIsFree(a.step1Id), "selama menunggu kunci jadwal, penutup TIDAK memegang kunci baris FU-1 (urutan lama mengunci langkah lebih dulu)").toBe(true);
      expect(await stepRowIsFree(a.step2Id), "penutup juga tidak memegang kunci baris FU-2").toBe(true);
      expect(await hookCancelSteps(blocker, a.id), "hook membatalkan FU-2 (satu-satunya langkah terjadwal) TANPA menunggu runner").toBe(1);
      await blocker.query("commit");
      const outcome = await pending;
      expect(outcome, "penutupan pasca-kirim tidak menjadi galat/ketidakpastian akibat deadlock").toBe("failed");
      expect(await stepView(a.id)).toEqual([[1, "gagal", "parameter"], [2, "batal", "pelanggan_membalas"]]);
      expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "pelanggan_membalas" }]);
      expect(await auditOf("follow_up.failed", a.step1Id), "audit kegagalan tepat satu").toHaveLength(1);
      expect(await auditOf("follow_up.uncertain", a.step1Id)).toHaveLength(0);
      expect(posts(), "hanya FU-1 yang dikirim").toBe(1);
      expect((await fuMessages(a.conv))[0]).toMatchObject({ status: "gagal", error_category: "parameter" });
      await expectAi(a.conv, "pasca-kirim", "follow_up_gagal");
    } finally {
      release();
      await closeOwnerTx(blocker);
    }
  }, LONG);

  it("DETERMINISTIK, jalur penyapu: hook (tiruan) memegang kunci JADWAL; penyapu menyelaraskan FU-1 'dikirim' (pesan 'gagal') ⇒ MENUNGGU kunci jadwal, lalu menutup FU-1 tanpa deadlock; FU-2 tetap 'batal' dari hook; sekali audit dan sekali tanda", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await runAt(a.due1); // FU-1 terkirim nyata (1 POST); "proses mati sebelum menutup langkah" disimulasikan lewat SQL (pola penyapu tes runner)
    const m = (await fuMessages(a.conv))[0]!;
    await ownerQuery("update messages set status = 'gagal', error_category = 'ditolak_penyedia' where id = $1", [m.id]);
    await ownerQuery("update follow_up_steps set status = 'dikirim', reason = null, updated_at = $2 where id = $1", [a.step1Id, a.due1]);
    const later = addMin(a.due1, 5);
    const blocker = await openOwnerTx();
    try {
      await hookCancelSchedule(blocker, a.conv);
      const sweeping = sweepFollowUps(later);
      await waitForLockWait("penyapu");
      expect(await stepRowIsFree(a.step1Id), "selama menunggu kunci jadwal, penyapu TIDAK memegang kunci baris FU-1 (urutan lama mengunci langkah lebih dulu)").toBe(true);
      expect(await stepRowIsFree(a.step2Id), "penyapu juga tidak memegang kunci baris FU-2").toBe(true);
      expect(await hookCancelSteps(blocker, a.id), "hook membatalkan FU-2 TANPA menunggu penyapu").toBe(1);
      await blocker.query("commit");
      const sw = await sweeping; // bila terjadi deadlock, promise ini menolak dengan galat basis data
      expect(sw, JSON.stringify(sw)).toMatchObject({ flagEnabled: true, flagUnreadable: false, reconciledFailed: 1, reconciledSent: 0, reconciledUncertain: 0, canceledSchedules: 0 });
      expect(await stepView(a.id)).toEqual([[1, "gagal", "ditolak_penyedia"], [2, "batal", "pelanggan_membalas"]]);
      expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "pelanggan_membalas" }]);
      const au = await auditOf("follow_up.failed", a.step1Id);
      expect(au).toHaveLength(1);
      expect(au[0]).toMatchObject({ metadata: { jalur: "penyapu" } });
      expect(await auditOf("follow_up.review_flagged", a.conv)).toHaveLength(1);
      await expectAi(a.conv, "penyapu", "follow_up_gagal");
      expect(posts(), "penyapu tidak pernah mengirim").toBe(1);
    } finally {
      await closeOwnerTx(blocker);
    }
  }, LONG);

  it("KONKURENSI: FU-1 ditolak Meta SERENTAK dengan pesan pelanggan lewat WEBHOOK nyata, 8 putaran pada percakapan berbeda ⇒ tanpa deadlock/galat tak tertangani; keadaan akhir konsisten (jadwal batal ATAU jadwal selesai dengan FU-2 dilewati); tak ada langkah menggantung; tak ada pesan follow-up sesudah pesan pelanggan", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const w = await mkWorld();
      mock.sendMode = "http400";
      await sleep(1100); // statistik basis data dari tes sebelumnya terkirim dulu, supaya pembacaan awal `deadlocks` tidak bergeser ke dalam jendela ini
      const deadlocks0 = await deadlockCount();
      const finals = { batal: 0, selesai: 0 };
      let firstDue2: Date | null = null;
      for (let round = 1; round <= 8; round++) {
        const a = await sched(w, { triggerAt: T10() });
        firstDue2 ??= a.due2;
        const label = `putaran ${round}`;
        const release = mock.hold("send");
        let wamid = "";
        try {
          const run = runAt(a.due1);
          await mock.waitFor(() => mock.sends().length === round); // POST FU-1 tiba di mock (ditahan): komit dan preSend sudah lewat
          const fire = async () => { wamid = await customerWebhook(w, { from: a.s.customerId, text: `Pesan lanjutan ${round}. (CONTOH)` }); };
          const jitter = (round % 4) * 12;
          let wh: Promise<void>;
          if (round % 2 === 0) { wh = fire(); await sleep(jitter); release(); } else { release(); await sleep(jitter); wh = fire(); } // urutan webhook/penutupan sengaja divariasikan
          const [r] = await Promise.all([run, wh]);
          expect(r, `${label}: ${JSON.stringify(r)}`).toMatchObject({ claimed: 1, sent: 0, failed: 1, uncertain: 0 });
        } finally {
          release();
        }
        expect(posts(), `${label}: hanya FU-1 yang dikirim`).toBe(round);
        const msgs = await fuMessages(a.conv);
        expect(msgs, `${label}: satu pesan follow-up`).toHaveLength(1);
        expect(msgs[0], label).toMatchObject({ status: "gagal", idempotency_key: `fu-${a.step1Id}` });
        const steps = await stepsOf(a.id);
        const [s1, s2] = [steps[0]!, steps[1]!];
        expect(s1, `${label}: FU-1`).toMatchObject({ status: "gagal" });
        expect(["terjadwal", "diproses", "dikirim"], `${label}: tak ada langkah menggantung (${JSON.stringify(steps)})`).not.toContain(s2.status);
        const sc = (await scheduleOf(a.conv))[0]!;
        if (s2.status === "batal") {
          expect(s2.reason, label).toBe("pelanggan_membalas");
          expect(sc, `${label}: jadwal batal bila FU-2 batal`).toMatchObject({ status: "batal", cancelReason: "pelanggan_membalas" });
          finals.batal++;
        } else {
          expect(s2, `${label}: urutan lain — penutupan lebih dulu`).toMatchObject({ status: "dilewati", reason: "langkah_sebelumnya_gagal" });
          expect(sc, `${label}: jadwal selesai bila FU-2 dilewati`).toMatchObject({ status: "selesai" });
          finals.selesai++;
        }
        expect(await auditOf("follow_up.failed", a.step1Id), `${label}: audit kegagalan tepat satu`).toHaveLength(1);
        expect(await countOf("select count(*)::int n from messages where conversation_id = $1 and direction = 'masuk' and provider_message_id = $2", [a.conv, wamid]), `${label}: pesan pelanggan tersimpan`).toBe(1);
        expect(await countOf(
          `select count(*)::int n from messages f where f.conversation_id = $1 and f.source = 'follow_up'
             and exists (select 1 from messages c where c.conversation_id = f.conversation_id and c.provider_message_id = $2 and (c.received_at, c.id) < (f.received_at, f.id))`, [a.conv, wamid]),
          `${label}: tidak ada pesan follow-up SESUDAH pesan pelanggan`).toBe(0);
      }
      expect(finals.batal + finals.selesai, JSON.stringify(finals)).toBe(8);
      const later = await runAt(firstDue2!); // FU-2 semua percakapan tidak pernah dikirim
      expect(later, JSON.stringify(later)).toMatchObject({ claimed: 0, sent: 0 });
      expect(posts(), "tidak ada FU-2").toBe(8);
      expect(await countOf("select count(*)::int n from inbound_events where status in ('pending','processing','failed')"), "tidak ada event masuk yang gagal diproses").toBe(0);
      expect(errorLines(errSpy).filter((l) => DEADLOCK_RE.test(l)), "tidak ada galat deadlock/tak tertangani pada log").toEqual([]);
      await sleep(1500); // beri waktu statistik basis data terkirim sebelum dibaca
      expect(await deadlockCount(), "pg_stat_database.deadlocks tidak bertambah (BATAS: statistik dapat tertunda; ketiadaan kenaikan bukan bukti tunggal)").toBe(deadlocks0);
    } finally {
      errSpy.mockRestore();
    }
  }, LONG * 2);
});

// ═════════════════════════════════════════ F2. PENCABUTAN OPT-OUT ═════════════════════════════════════════
describe("@tahap-6 perbaikan F2: opt_out_revoked_at — pencabutan admin tidak dibatalkan pesan lama; pesan \"stop\" BARU tetap berlaku (KRM-02/DAI-01/T6-R1)", () => {
  /** Pelanggan menulis "stop" lewat webhook nyata (pesan diberi received_at = T+5 menit), admin mencabut, lalu giliran baru (T+60 menit) dibuat. Mengembalikan keadaan untuk asersi lanjutan. */
  async function stopRevokeNewTurn(w: FuWorld) {
    const T = T10();
    const a = await sched(w, { triggerAt: T });
    const stopWamid = await customerWebhook(w, { from: a.s.customerId, text: "stop", at: addMin(T, 5) }); // hook (flag menyala) mencatat opt-out dan membatalkan jadwal a
    const stopMsg = (await q("select id from messages where provider_message_id = $1", [stopWamid]))[0].id as string;
    expect(await controlsRow(a.conv), "hook mencatat opt-out pelanggan").toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: stopMsg, opt_out_phrase: "stop", opt_out_revoked_at: null });
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "opt_out" }]);
    expect(await setFollowUpOptOut(w.controller.ctx, a.conv, false), "admin berizin mencabut").toMatchObject({ optedOut: false, changed: true });
    const cleared = (await controlsRow(a.conv))!;
    expect(cleared, "kolom opt-out kosong sesudah dicabut").toMatchObject({ opted_out_at: null, opt_out_source: null, opt_out_message_id: null, opt_out_phrase: null });
    expect(cleared.opt_out_revoked_at, "pencabutan mengisi opt_out_revoked_at").toBeInstanceOf(Date);
    return { T, a, stopMsg, revokedAt: cleared.opt_out_revoked_at as Date };
  }

  it("opt-out pelanggan (webhook) → dicabut admin → balasan AI berikutnya MELAHIRKAN jadwal baru; pesan \"stop\" lama (sebelum pencabutan) tidak menghidupkan opt-out lagi", async () => {
    const w = await mkWorld();
    const { T, a } = await stopRevokeNewTurn(w);
    const turn = await seedRepliedConversation(w, { conversationId: a.conv, triggerAt: addMin(T, 60) });
    expect({ scheduleId: turn.scheduleId === null ? null : "ada", reason: turn.scheduleReason }, "jadwal baru sesudah pencabutan").toEqual({ scheduleId: "ada", reason: undefined });
    expect(await scheduleOf(a.conv)).toEqual([{ id: turn.scheduleId, status: "aktif", cancelReason: null }, { id: a.id, status: "batal", cancelReason: "opt_out" }]);
    expect((await controlsRow(a.conv))!.opted_out_at, "opt-out tidak dicatat ulang dari pesan lama").toBeNull();
    expect(await auditOf("follow_up.opt_out_set", a.conv), "audit opt-out hanya yang sebelum pencabutan").toHaveLength(1);
    expect(await auditOf("follow_up.opt_out_revoked", a.conv)).toHaveLength(1);
  }, LONG);

  it("pesan \"Stop.\" BARU lewat webhook SESUDAH pencabutan ⇒ opt-out `pelanggan` dicatat lagi dengan pesan yang BARU, jadwal giliran berjalan batal 'opt_out', opt_out_revoked_at TIDAK berubah (pencatatan opt-out pelanggan tidak menyentuh kolom itu)", async () => {
    const w = await mkWorld();
    const { T, a, stopMsg, revokedAt } = await stopRevokeNewTurn(w);
    const turn = await seedRepliedConversation(w, { conversationId: a.conv, triggerAt: addMin(T, 60) });
    expect(turn.scheduleId).not.toBeNull();
    const again = await customerWebhook(w, { from: a.s.customerId, text: "Stop." }); // received_at = jam basis data SEKARANG: sesudah pencabutan
    const againMsg = (await q("select id from messages where provider_message_id = $1", [again]))[0].id as string;
    expect(againMsg).not.toBe(stopMsg);
    const ctl = (await controlsRow(a.conv))!;
    expect(ctl, "opt-out dicatat lagi").toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: againMsg, opt_out_phrase: "stop" });
    expect((ctl.opt_out_revoked_at as Date).getTime(), "opt_out_revoked_at tidak berubah").toBe(revokedAt.getTime());
    expect(await scheduleOf(a.conv)).toEqual([{ id: turn.scheduleId, status: "batal", cancelReason: "opt_out" }, { id: a.id, status: "batal", cancelReason: "opt_out" }]);
    expect(await auditOf("follow_up.opt_out_set", a.conv), "dua audit: sebelum dan sesudah pencabutan").toHaveLength(2);
  }, LONG);

  it("pemindaian HISTORIS: pesan \"stop\" yang diterima SESUDAH pencabutan (tanpa hook) tetap memicu opt-out saat jadwal akan dibuat, dengan id pesan yang BARU; pesan lama sebelum pencabutan tidak dipindai", async () => {
    const w = await mkWorld();
    const T = T10();
    const s = await seedRepliedConversation(w, { text: "stop", triggerAt: T, schedule: false });
    expect(await scheduleSeeded(s), "opt-out historis tercatat oleh pemindaian").toEqual({ scheduleId: null, reason: "opt_out" });
    await setFollowUpOptOut(w.controller.ctx, s.conversationId, false);
    const revokedAt = (await controlsRow(s.conversationId))!.opt_out_revoked_at as Date;
    expect(revokedAt).toBeInstanceOf(Date);
    const again = await seedRepliedConversation(w, { conversationId: s.conversationId, triggerAt: new Date(Date.now() + 3000), text: "Stop.", schedule: false }); // diterima SESUDAH pencabutan menurut jam aplikasi
    expect(await scheduleSeeded(again)).toEqual({ scheduleId: null, reason: "opt_out" });
    const ctl = (await controlsRow(s.conversationId))!;
    expect(ctl).toMatchObject({ opt_out_source: "pelanggan", opt_out_message_id: again.triggerMessageId, opt_out_phrase: "stop" });
    expect(ctl.opt_out_message_id, "pesan yang menjadi dasar = pesan BARU, bukan yang lama").not.toBe(s.triggerMessageId);
    expect((ctl.opt_out_revoked_at as Date).getTime()).toBe(revokedAt.getTime());
    expect(await scheduleOf(s.conversationId)).toEqual([]);
  }, LONG);

  it("penandaan manual admin TIDAK mengosongkan opt_out_revoked_at; pencabutan berikutnya memperbaruinya (yang menentukan = pencabutan TERAKHIR)", async () => {
    const w = await mkWorld();
    const s = await seedRepliedConversation(w, { text: "stop", triggerAt: T10(), schedule: false });
    expect(await scheduleSeeded(s)).toEqual({ scheduleId: null, reason: "opt_out" });
    await setFollowUpOptOut(w.controller.ctx, s.conversationId, false);
    const first = (await controlsRow(s.conversationId))!.opt_out_revoked_at as Date;
    await sleep(15);
    expect(await setFollowUpOptOut(w.controller.ctx, s.conversationId, true), "ditandai manual").toMatchObject({ optedOut: true, changed: true });
    const marked = (await controlsRow(s.conversationId))!;
    expect(marked).toMatchObject({ opt_out_source: "admin" });
    expect((marked.opt_out_revoked_at as Date).getTime(), "penandaan manual tidak menyentuh opt_out_revoked_at").toBe(first.getTime());
    await sleep(15);
    expect(await setFollowUpOptOut(w.controller.ctx, s.conversationId, false)).toMatchObject({ optedOut: false, changed: true });
    const second = (await controlsRow(s.conversationId))!.opt_out_revoked_at as Date;
    expect(second.getTime(), "pencabutan kedua memperbarui kolom").toBeGreaterThan(first.getTime());
  }, LONG);
});

// ═════════════════════════════════════════ F3 + F4. KEPEMILIKAN DI BLOK CATCH DAN AUDIT TIDAK GANDA ═════════════════════════════════════════
describe("@tahap-6 perbaikan F3/F4: penutupan di blok catch hanya oleh pemilik sewa/pesan; penutupan yang kalah balapan tidak menulis audit dan tanda tinjau (KRM-03, DAI-04)", () => {
  installLongMetaTimeout();

  /** Fungsi jam yang melempar SEKALI pada panggilan pertama (memicu blok catch tanpa mengubah kode produksi); panggilan berikutnya mengembalikan `at`. */
  const throwOnce = (at: Date) => { let n = 0; return () => { if (n++ === 0) throw new Error("uji: galat tak terduga"); return at; }; };

  it("KONTROL: pemilik sewa yang SAH mengalami galat sebelum pesan tercatat ⇒ langkah 'gagal' (galat:Error), FU-2 dilewati, audit follow_up.failed tepat satu, tanda 'follow_up_gagal'; tanpa pesan/POST", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    const claimed = await claimStep(a.step1Id, a.due1);
    expect(await processStep(claimed!, { now: throwOnce(a.due1) })).toBe("failed");
    expect(await stepView(a.id)).toEqual([[1, "gagal", "galat:Error"], [2, "dilewati", "langkah_sebelumnya_gagal"]]);
    expect(await auditOf("follow_up.failed", a.step1Id)).toHaveLength(1);
    expect(await auditOf("follow_up.review_flagged", a.conv)).toHaveLength(1);
    await expectAi(a.conv, "pemilik sah", "follow_up_gagal");
    expect(await fuMessages(a.conv)).toEqual([]);
    expect(posts()).toBe(0);
  }, LONG);

  it("F3: pemilik sewa LAMA mengalami galat SESUDAH sewanya direbut pekerja lain ⇒ 'lost' (tanpa audit, tanpa tanda tinjau); langkah milik sewa BARU tetap 'diproses' dan kemudian terkirim tepat sekali", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    const old = await claimStep(a.step1Id, a.due1); // pekerja lama (tersendat): sewa L_A, attempts 1
    const later = addMin(a.due1, 3); // sewa 2 menit sudah lewat menurut jam simulasi
    expect((await sweepFollowUps(later)).recovered, "penyapu memulihkan sewa kedaluwarsa").toBe(1);
    const fresh = await claimStep(a.step1Id, later); // pekerja baru: sewa L_B, attempts 2
    expect(fresh).toMatchObject({ status: "diproses", attempts: 2 });
    expect(fresh?.leaseId).not.toBe(old?.leaseId);

    // pekerja lama bangun dan mengalami galat tak terduga di titik komit (jam melempar di dalam transaksi): blok catch dijalankan dengan `claimed` yang usang
    expect(await processStep(old!, { now: throwOnce(later) }), "pemilik sewa lama").toBe("lost");
    expect((await q("select status, lease_id, attempts, message_id from follow_up_steps where id = $1", [a.step1Id]))[0], "langkah milik sewa baru tidak berubah").toEqual({ status: "diproses", lease_id: fresh?.leaseId, attempts: 2, message_id: null });
    expect(await auditOf("follow_up.failed", a.step1Id), "tidak ada audit kegagalan oleh pemilik lama").toHaveLength(0);
    expect(await auditOf("follow_up.review_flagged", a.conv), "tidak ada tanda tinjau oleh pemilik lama").toHaveLength(0);
    await expectAi(a.conv, "setelah galat pemilik lama");
    expect(await stepView(a.id)).toEqual([[1, "diproses", null], [2, "terjadwal", null]]);

    expect(await processStep(fresh!, { now: () => later }), "pemilik sewa baru").toBe("sent");
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "terjadwal", null]]);
    expect(await fuMessages(a.conv)).toHaveLength(1);
    expect(posts()).toBe(1);
  }, LONG);

  /** Meminta POST FU-1 tiba di mock (ditahan), lalu memberi kesempatan `during` mengubah keadaan, lalu melepas dengan `jam` yang melempar pada penutupan pasca-kirim. */
  async function sendThenThrowAfterAccept(a: Sched, during: () => Promise<void>) {
    const release = mock.hold("send");
    try {
      const claimed = await claimStep(a.step1Id, a.due1);
      let armed = false;
      const nowFn = () => { if (armed) { armed = false; throw new Error("uji: galat sesudah pencatatan"); } return a.due1; };
      const pending = processStep(claimed!, { now: nowFn });
      await mock.waitFor(() => mock.sends().length === 1);
      await during();
      armed = true; // jam yang dibaca pertama kali sesudah Meta menjawab = argumen penutupan pasca-kirim: melempar ⇒ blok catch
      release();
      return await pending;
    } finally {
      release();
    }
  }

  it("F3: galat SESUDAH pesan tercatat dan diterima Meta, pesan berkunci fu-<id> = pesan yang tertaut ⇒ ditutup 'belum_pasti' (galat_sesudah_pencatatan), audit follow_up.uncertain tepat satu, tanda 'follow_up_belum_pasti'; TIDAK kirim ulang", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    expect(await sendThenThrowAfterAccept(a, async () => undefined)).toBe("uncertain");
    expect(await stepView(a.id)).toEqual([[1, "belum_pasti", "galat_sesudah_pencatatan:Error"], [2, "dilewati", "langkah_sebelumnya_gagal"]]);
    expect((await fuMessages(a.conv))[0], "Meta sudah menerima pesan").toMatchObject({ status: "diterima_api", idempotency_key: `fu-${a.step1Id}` });
    expect(await auditOf("follow_up.uncertain", a.step1Id)).toHaveLength(1);
    expect(await auditOf("follow_up.review_flagged", a.conv)).toHaveLength(1);
    await expectAi(a.conv, "pemilik pesan", "follow_up_belum_pasti");
    expect(posts(), "tanpa pengiriman ulang").toBe(1);
  }, LONG);

  it("F3: langkah 'dikirim' yang menunjuk pesan LAIN (bukan pesan berkunci fu-<id>) tidak ditutup oleh blok catch ⇒ 'lost': langkah tetap 'dikirim' dengan pesan itu, tanpa audit dan tanpa tanda tinjau. CATATAN: keadaan disusun lewat SQL; tidak menggambarkan urutan yang terjadi sendiri di produksi", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    let decoy = "";
    const outcome = await sendThenThrowAfterAccept(a, async () => {
      decoy = await adminSaysDirect(a.conv, { at: addMin(a.s.scheduleNow, 1) });
      await ownerQuery("update follow_up_steps set message_id = $2 where id = $1", [a.step1Id, decoy]);
    });
    expect(outcome).toBe("lost");
    expect((await q("select status, message_id from follow_up_steps where id = $1", [a.step1Id]))[0], "langkah tidak diubah").toEqual({ status: "dikirim", message_id: decoy });
    expect(await auditOf("follow_up.uncertain", a.step1Id)).toHaveLength(0);
    expect(await auditOf("follow_up.review_flagged", a.conv)).toHaveLength(0);
    await expectAi(a.conv, "pesan bukan milik langkah");
  }, LONG);

  const RACE_CLOSE: { label: string; mode: "ok" | "http400" | "http500"; msgStatus: string; msgCategory: string | null; action: string; sweep: Record<string, number>; flag: string | null; reviewAudits: number }[] = [
    { label: "penyapu menutup 'gagal'", mode: "http400", msgStatus: "gagal", msgCategory: "ditolak_penyedia", action: "follow_up.failed", sweep: { reconciledFailed: 1 }, flag: "follow_up_gagal", reviewAudits: 1 },
    { label: "penyapu menutup 'belum_pasti'", mode: "http500", msgStatus: "belum_pasti", msgCategory: "proses_terhenti", action: "follow_up.uncertain", sweep: { reconciledUncertain: 1 }, flag: "follow_up_belum_pasti", reviewAudits: 1 },
    { label: "penyapu menutup 'selesai'", mode: "ok", msgStatus: "diterima_api", msgCategory: null, action: "follow_up.sent", sweep: { reconciledSent: 1 }, flag: null, reviewAudits: 0 },
  ];
  it.each(RACE_CLOSE)("F4: $label LEBIH DULU daripada pekerja yang menunggu jawaban Meta ⇒ pekerja 'lost'; audit hasil TEPAT satu (jalur penyapu) dan tanda tinjau tidak ganda; siklus berikutnya tidak menambah apa pun", async ({ mode, msgStatus, msgCategory, action, sweep, flag, reviewAudits }) => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    mock.sendMode = mode;
    const release = mock.hold("send");
    try {
      const claimed = await claimStep(a.step1Id, a.due1);
      const pending = processStep(claimed!, { now: () => a.due1 });
      await mock.waitFor(() => mock.sends().length === 1);
      const m = (await fuMessages(a.conv))[0]!;
      await ownerQuery("update messages set status = $2, error_category = $3 where id = $1", [m.id, msgStatus, msgCategory]); // keadaan "penyapu sudah melihat bukti pesan"
      const sw = await sweepFollowUps(addMin(a.due1, 5)); // langkah 'dikirim' berumur > 30 detik: penyapu menutupnya LEBIH DULU
      expect(sw, JSON.stringify(sw)).toMatchObject(sweep);
      release(); // Meta menjawab; pekerja mencoba menutup langkah yang sudah ditutup penyapu
      expect(await pending, "pekerja yang kalah balapan").toBe("lost");
    } finally {
      release();
    }
    const au = await auditOf(action, a.step1Id);
    expect(au, `audit ${action}`).toHaveLength(1);
    expect(au[0], "audit berasal dari penyapu").toMatchObject({ metadata: { jalur: "penyapu" } });
    const fl = await auditOf("follow_up.review_flagged", a.conv);
    expect(fl, "tanda tinjau tidak ganda").toHaveLength(reviewAudits);
    if (reviewAudits > 0) expect(fl[0]).toMatchObject({ metadata: { jalur: "penyapu", reason: flag } });
    await expectAi(a.conv, "setelah balapan penutupan", flag);
    const again = await sweepFollowUps(addMin(a.due1, 6));
    expect(again, "siklus berikutnya").toMatchObject({ reconciledFailed: 0, reconciledUncertain: 0, reconciledSent: 0 });
    expect(await auditOf(action, a.step1Id), "audit tetap satu").toHaveLength(1);
    expect(await auditOf("follow_up.review_flagged", a.conv), "tanda tetap sama").toHaveLength(reviewAudits);
    expect(posts(), "tanpa pengiriman ulang").toBe(1);
  }, LONG);
});

// ═════════════════════════════════════════ F5. PENGURASAN ANTREAN MASUK ═════════════════════════════════════════
describe("@tahap-6 perbaikan F5: antrean event masuk dikuras SEBELUM follow-up memilih langkah (R-02/T6-R7)", () => {
  it("webhook pelanggan SUDAH tersimpan di inbound_events tetapi BELUM di-ingest ⇒ runAt(due) mengurasnya lebih dulu: hook membatalkan jadwal 'pelanggan_membalas', FU-1 TIDAK terkirim (0 POST, 0 pesan follow-up)", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    const wamid = await postPendingCustomer(a.s.customerId, "Saya masih ingin bertanya. (CONTOH)");
    expect(await pendingEvents(), "event tersimpan, belum diproses").toBe(1);
    expect(await countOf("select count(*)::int n from messages where provider_message_id = $1", [wamid]), "belum ada pesan").toBe(0);
    const r = await runAt(a.due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, skipped: 0, failed: 0, uncertain: 0 });
    expect(await pendingEvents(), "antrean terkuras").toBe(0);
    expect(await countOf("select count(*)::int n from messages where provider_message_id = $1 and direction = 'masuk' and source = 'pelanggan'", [wamid]), "pesan pelanggan tersimpan").toBe(1);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "pelanggan_membalas" }]);
    expect(await stepView(a.id)).toEqual([[1, "batal", "pelanggan_membalas"], [2, "batal", "pelanggan_membalas"]]);
    expect(await fuMessages(a.conv)).toEqual([]);
    expect(posts(), "tidak ada panggilan ke Meta").toBe(0);
  }, LONG);

  it("KONTRAS: dengan `drainInbound: false` event yang sama TIDAK terlihat ⇒ FU-1 terkirim dan event tetap pending; siklus berikutnya (dengan pengurasan) mengurasnya dan membatalkan FU-2. Membuktikan bahwa pengurasan, bukan hal lain, yang menutup celah", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await postPendingCustomer(a.s.customerId, "Saya masih ingin bertanya. (CONTOH)");
    const r = await runDueFollowUps({ now: a.due1, drainInbound: false });
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1 });
    expect(await pendingEvents(), "antrean tidak disentuh").toBe(1);
    expect(posts()).toBe(1);
    const r2 = await runAt(addMin(a.due1, 1));
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 0, sent: 0 });
    expect(await pendingEvents()).toBe(0);
    expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "batal", "pelanggan_membalas"]]);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "pelanggan_membalas" }]);
  }, LONG);

  it("flag follow_up MATI ⇒ antrean masuk TIDAK disentuh (perilaku Tahap 1–5 identik): jadwal aktif dibatalkan 'flag_dimatikan', event tetap pending, tanpa pesan pelanggan baru", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await enableFollowUp(false);
    const wamid = await postPendingCustomer(a.s.customerId, "Saya masih ingin bertanya. (CONTOH)");
    const r = await runAt(a.due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, canceled: 1 });
    expect(await pendingEvents(), "event tetap pending").toBe(1);
    expect(await countOf("select count(*)::int n from messages where provider_message_id = $1", [wamid])).toBe(0);
    expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "flag_dimatikan" }]);
    expect(posts()).toBe(0);
  }, LONG);

  it("drainInboundQueue: antrean kosong ⇒ 1 putaran, 0 klaim; 21 event ⇒ 2 putaran (batch 20 penuh lalu sisa 1), semua diklaim dan antrean kosong", async () => {
    await mkWorld();
    expect(await drainInboundQueue(), "antrean kosong").toEqual({ rounds: 1, claimed: 0 });
    for (let i = 1; i <= 21; i++) await postPendingCustomer(CUSTOMER2, `Pesan antre ${i}. (CONTOH)`);
    const before = await pendingEvents();
    expect(before, "21 event tersimpan (satu per pesan)").toBe(21);
    const r = await drainInboundQueue();
    expect(r, JSON.stringify(r)).toEqual({ rounds: 2, claimed: before });
    expect(await pendingEvents()).toBe(0);
    expect(await countOf("select count(*)::int n from messages where direction = 'masuk' and source = 'pelanggan'"), "semua pesan masuk tersimpan").toBe(21);
  }, LONG);

  it("galat saat menguras antrean (SELECT pada inbound_events dicabut sementara) TIDAK menggagalkan siklus: drainInboundQueue mengembalikan 0 klaim tanpa melempar, dan FU-1 yang jatuh tempo tetap terkirim", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const w = await mkWorld();
      const a = await sched(w, { triggerAt: T10() });
      await withRevoked("inbound_events", "select", async () => {
        const d = await drainInboundQueue();
        expect(d, "galat ditelan; tidak ada klaim").toMatchObject({ claimed: 0 });
        const r = await runAt(a.due1);
        expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, failed: 0 });
      });
      expect(errorLines(errSpy).some((l) => l.includes("pengurasan antrean masuk gagal")), "galat tercatat di log (tanpa isi pesan)").toBe(true);
      expect(posts()).toBe(1);
      expect(await stepView(a.id)).toEqual([[1, "selesai", null], [2, "terjadwal", null]]);
    } finally {
      errSpy.mockRestore();
    }
  }, LONG);
});

// ═════════════════════════════════════════ F6. GALAT BACA FLAG ═════════════════════════════════════════
describe("@tahap-6 perbaikan F6: galat BACA flag follow_up ≠ flag mati — tanpa pembatalan massal dan tanpa pengiriman (R-03/DAI-05)", () => {
  installLongMetaTimeout();
  afterEach(async () => { await ownerQuery("grant select on feature_flag_overrides to teone_app"); }); // jaring pengaman bila tes berhenti di tengah pencabutan

  it("penyapu + runner: baris flag TIDAK TERBACA ⇒ siklus dilewati (flagUnreadable), jadwal tetap 'aktif', langkah tetap 'terjadwal', 0 POST; setelah dapat dibaca ⇒ FU-1 terkirim (tidak hilang); flag dimatikan BETULAN ⇒ dibatalkan 'flag_dimatikan'", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const w = await mkWorld();
      const a = await sched(w, { triggerAt: T10() });
      await withRevoked("feature_flag_overrides", "select", async () => {
        const sw = await sweepFollowUps(a.due1);
        expect(sw, JSON.stringify(sw)).toMatchObject({ flagEnabled: false, flagUnreadable: true, swept: 0, canceledSchedules: 0 });
        expect(await scheduleOf(a.conv), "tidak ada pembatalan massal").toEqual([{ id: a.id, status: "aktif", cancelReason: null }]);
        expect(await stepView(a.id)).toEqual([[1, "terjadwal", null], [2, "terjadwal", null]]);
        const r = await runAt(a.due1);
        expect(r, "tidak ada klaim, kirim, atau pembatalan").toEqual({ swept: 0, claimed: 0, sent: 0, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
        expect(posts()).toBe(0);
        expect(await auditOf("follow_up.cancelled", a.id), "tanpa audit pembatalan").toHaveLength(0);
      });
      expect(errorLines(errSpy).some((l) => l.includes("flag follow_up tidak terbaca")), "galat baca tercatat di log").toBe(true);

      const ok = await sweepFollowUps(a.due1);
      expect(ok, JSON.stringify(ok)).toMatchObject({ flagEnabled: true, flagUnreadable: false, canceledSchedules: 0 });
      const r = await runAt(a.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1 });
      expect(posts(), "FU-1 terkirim sesudah flag dapat dibaca").toBe(1);

      await enableFollowUp(false); // kontras: flag mati BETULAN (baris terbaca enabled = false)
      const off = await sweepFollowUps(a.due2);
      expect(off, JSON.stringify(off)).toMatchObject({ flagEnabled: false, flagUnreadable: false, canceledSchedules: 1 });
      expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "batal", cancelReason: "flag_dimatikan" }]);
    } finally {
      errSpy.mockRestore();
    }
  }, LONG);

  it("titik komit: flag tidak terbaca ⇒ langkah DITUNDA (kembali 'terjadwal', jatah percobaan tidak habis, lease dilepas), tanpa pesan/POST/audit; sesudah dapat dibaca langkah terkirim pada percobaan ke-1", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const w = await mkWorld();
      const a = await sched(w, { triggerAt: T10() });
      const claimed = await claimStep(a.step1Id, a.due1); // klaim tidak membaca flag; attempts 1
      expect(claimed).toMatchObject({ attempts: 1 });
      const outcome = await withRevoked("feature_flag_overrides", "select", () => processStep(claimed!, { now: () => a.due1 }));
      expect(outcome).toBe("deferred");
      expect((await q("select status, reason, attempts, lease_id, locked_until, message_id from follow_up_steps where id = $1", [a.step1Id]))[0]).toEqual({ status: "terjadwal", reason: null, attempts: 0, lease_id: null, locked_until: null, message_id: null });
      expect(await fuMessages(a.conv)).toEqual([]);
      expect(posts()).toBe(0);
      expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "aktif", cancelReason: null }]);
      expect(await auditOf("follow_up.skipped", a.step1Id)).toHaveLength(0);
      expect(await auditOf("follow_up.cancelled", a.id)).toHaveLength(0);
      const r = await runAt(a.due1);
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1 });
      expect((await q("select attempts from follow_up_steps where id = $1", [a.step1Id]))[0].attempts, "jatah percobaan tidak habis oleh penundaan").toBe(1);
      expect(posts()).toBe(1);
    } finally {
      errSpy.mockRestore();
    }
  }, LONG);

  it("tahap sebelum kirim: flag tidak terbaca pada preSend ⇒ langkah DILEWATI 'flag_tidak_terbaca' (pesan 'gagal' pasti, 0 POST, tanpa tanda 'gagal kirim'); FU-2 tidak terpengaruh dan terkirim setelah flag dapat dibaca", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const w = await mkWorld();
      const a = await sched(w, { triggerAt: T10() });
      await ownerQuery("update channel_connections set rate_limit_per_sec = 1 where channel_id = $1", [w.chA.id]);
      resetRateLimiterForTests();
      const stop = starveSendSlots(PHONE_ADM);
      let pending: Promise<RunSummary> | undefined;
      try {
        pending = runAt(a.due1);
        await waitUntil(async () => (await fuMessages(a.conv)).length === 1, 8000, "komit FU-1");
        expect(await stepView(a.id), "sudah dikomit, belum dikirim").toEqual([[1, "dikirim", null], [2, "terjadwal", null]]);
        expect(posts()).toBe(0);
        await ownerQuery("revoke select on feature_flag_overrides from teone_app"); // flag menjadi tidak terbaca TEPAT pada celah komit → kirim
        await stop(); // token terisi kembali (≤ 1 detik) → permintaan lanjut ke preSend
        const r = await pending;
        expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 0, skipped: 1, failed: 0, uncertain: 0 });
      } finally {
        await stop();
        await ownerQuery("grant select on feature_flag_overrides to teone_app");
        await pending?.catch(() => undefined);
      }
      expect(posts(), "TIDAK ADA panggilan ke Meta").toBe(0);
      expect((await fuMessages(a.conv))[0]).toMatchObject({ status: "gagal", error_category: "flag_tidak_terbaca", provider_message_id: null });
      expect(await stepView(a.id)).toEqual([[1, "dilewati", "flag_tidak_terbaca"], [2, "terjadwal", null]]);
      const sk = await auditOf("follow_up.skipped", a.step1Id);
      expect(sk).toHaveLength(1);
      expect(sk[0]).toMatchObject({ metadata: { reason: "flag_tidak_terbaca", stage: "sebelum_kirim" } });
      expect(await auditOf("follow_up.failed", a.step1Id), "bukan kegagalan pengiriman").toHaveLength(0);
      await expectAi(a.conv, "preSend tidak terbaca");
      expect(await scheduleOf(a.conv)).toEqual([{ id: a.id, status: "aktif", cancelReason: null }]);
      const r2 = await runAt(a.due2);
      expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1 });
      expect(posts()).toBe(1);
    } finally {
      errSpy.mockRestore();
    }
  }, LONG);
});

// ═════════════════════════════════════════ F7. SUMBER BATAS D-29 ═════════════════════════════════════════
describe("@tahap-6 perbaikan F7: evaluateReplyLimit — bawaan HANYA `ai`; follow-up menghitung `ai` + `follow_up`; jalur AI tidak terpengaruh (R-04/DAI-03)", () => {
  const dbx = () => getDb();

  it("evaluateReplyLimit: bawaan dan [\"ai\"] hanya menghitung ai (20 pesan follow_up ⇒ count 0, tidak melampaui); [\"ai\",\"follow_up\"] melampaui; [\"follow_up\"] hanya follow_up; 'gagal' dan di luar 1 jam tidak dihitung", async () => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    const now = a.due1; // balasan AI seed berumur ≈ 2 jam ⇒ di luar jendela hitung
    await insertOutbound(a.conv, "follow_up", { at: addMin(now, -30), n: 20 });
    expect(await evaluateReplyLimit(dbx(), a.conv, now), "bawaan: hanya ai").toEqual({ exceeded: false, count: 0, limit: 20 });
    expect(await evaluateReplyLimit(dbx(), a.conv, now, ["ai"])).toEqual({ exceeded: false, count: 0, limit: 20 });
    expect(await evaluateReplyLimit(dbx(), a.conv, now, ["ai", "follow_up"])).toEqual({ exceeded: true, count: 20, limit: 20 });
    expect(await evaluateReplyLimit(dbx(), a.conv, now, ["follow_up"])).toEqual({ exceeded: true, count: 20, limit: 20 });
    await insertOutbound(a.conv, "ai", { at: addMin(now, -20), n: 4 });
    expect(await evaluateReplyLimit(dbx(), a.conv, now), "bawaan: 4 pesan ai").toEqual({ exceeded: false, count: 4, limit: 20 });
    expect(await evaluateReplyLimit(dbx(), a.conv, now, ["ai", "follow_up"])).toEqual({ exceeded: true, count: 24, limit: 20 });
    await insertOutbound(a.conv, "ai", { at: addMin(now, -10), n: 5, status: "gagal" });
    await insertOutbound(a.conv, "ai", { at: addMin(now, -61), n: 5 });
    expect((await evaluateReplyLimit(dbx(), a.conv, now)).count, "gagal dan > 1 jam tidak dihitung").toBe(4);
    const sources: readonly ReplyLimitSource[] = Object.freeze(["ai", "follow_up"] as const);
    expect((await evaluateReplyLimit(dbx(), a.conv, now, sources)).count, "daftar sumber hanya-baca diterima").toBe(24);
  }, LONG);

  const MIXED: { ai: number; fu: number; terkirim: boolean; note: string }[] = [
    { ai: 12, fu: 8, terkirim: false, note: "12 ai + 8 follow_up = 20 ⇒ FU-1 dilewati 'batas_kirim_otomatis' (hanya gabungan keduanya yang mencapai batas 20)" },
    { ai: 12, fu: 7, terkirim: true, note: "12 ai + 7 follow_up = 19 ⇒ FU-1 terkirim (kontrol)" },
  ];
  it.each(MIXED)("runner memakai [\"ai\",\"follow_up\"]: $note", async ({ ai, fu, terkirim }) => {
    const w = await mkWorld();
    const a = await sched(w, { triggerAt: T10() });
    await ownerQuery("update follow_up_schedules set created_at = $2::timestamptz where id = $1", [a.id, addMin(a.due1, -5)]); // pesan ai sisipan lebih tua daripada jadwal: bukan "AI membalas sesudah jadwal"
    await insertOutbound(a.conv, "ai", { at: addMin(a.due1, -40), n: ai });
    await insertOutbound(a.conv, "follow_up", { at: addMin(a.due1, -30), n: fu });
    const r = await runAt(a.due1);
    if (terkirim) {
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, skipped: 0 });
      expect((await stepsOf(a.id))[0]).toMatchObject({ status: "selesai" });
      expect(posts()).toBe(1);
    } else {
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 0, skipped: 1 });
      expect((await stepsOf(a.id))[0]).toMatchObject({ status: "dilewati", reason: "batas_kirim_otomatis" });
      expect(posts()).toBe(0);
    }
    await expectAi(a.conv, "tanpa eskalasi dan tanpa mematikan AI");
    expect(await countOf("select count(*)::int n from ai_escalations where conversation_id = $1", [a.conv])).toBe(0);
  }, LONG);

  describe("jalur AI (Tahap 4) TIDAK menghitung follow_up", () => {
    beforeEach(() => { process.env.AI_REPLY_DELAY_MS = "300000"; delete process.env.AI_MONTHLY_BUDGET_USD; resetEnvCacheForTests(); });
    afterEach(() => { delete process.env.AI_REPLY_DELAY_MS; resetEnvCacheForTests(); });

    const ok = (text: string): CompletionResult => ({ ok: true, text, finishReason: "stop", servedModel: "mock/model", servedProvider: "mock", requestRef: "r", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 }, httpStatus: 200, latencyMs: 1 });
    const jawab = (teks: string): CompletionResult => ok(JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false }));
    function prov() {
      const seen: CompletionRequest[] = [];
      const provider: AiProvider = createMockProvider((req) => { seen.push(req); return jawab("Pelatihan berlangsung online."); });
      return { provider, seen };
    }
    type AiX = Awaited<ReturnType<typeof aiWorld>>;
    async function ask(x: AiX) {
      await inbound({ text: "apakah online?" });
      const conv = await convId(x.w.chA.id);
      const job = (await q("select id from automation_jobs where conversation_id = $1 and kind = 'ai_reply' order by created_at desc, id desc limit 1", [conv]))[0]?.id as string | undefined;
      expect(job, "job ai_reply dibuat oleh subscriber").toBeTruthy();
      return { conv, job: job as string };
    }
    const fast = (jobId: string) => ownerQuery("update automation_jobs set run_after = now() - interval '1 second' where id = $1", [jobId]);
    /** Pesan keluar `source` tepat 2 detik SESUDAH pesan pelanggan pertama percakapan. */
    const outboundAfterCustomer = (conv: string, source: string) => ownerQuery(
      `insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at)
       select c.id, c.channel_id, 'keluar', $2::text, 'text', 'pesan keluar uji (CONTOH)', 'diterima_api',
         (select t.received_at from messages t where t.conversation_id = c.id and t.direction = 'masuk' order by t.received_at limit 1) + interval '2 seconds' from conversations c where c.id = $1`,
      [conv, source]);

    it("batas 1 per jam + TIGA pesan follow_up sesudah pesan pelanggan ⇒ job AI TIDAK ditahan dan TIDAK dieskalasi: menjawab ('selesai', 1 POST), AI tetap Aktif, tanpa baris eskalasi", async () => {
      const x = await aiWorld();
      await ownerQuery("update org_settings set ai_reply_limit_per_hour = 1");
      const a = await ask(x);
      for (let i = 0; i < 3; i++) await outboundAfterCustomer(a.conv, "follow_up");
      const p = prov();
      await fast(a.job);
      expect(await runAutomationJob(a.job, { provider: p.provider })).toMatchObject({ status: "selesai" });
      expect(p.seen, "model dipanggil").toHaveLength(1);
      expect(posts(), "jawaban AI terkirim").toBe(1);
      expect(await convOf(a.conv)).toMatchObject({ ai_status: "aktif", ai_off_reason: null });
      expect(await countOf("select count(*)::int n from ai_escalations where conversation_id = $1", [a.conv]), "tanpa eskalasi").toBe(0);
    }, LONG);

    it("KONTRAS (jalur AI tetap menghitung jawaban AI): batas 1 per jam + SATU pesan ai 30 menit SEBELUM pesan pelanggan ⇒ job ditahan 'batas_balasan_ai' dan dieskalasi (AI Off 'eskalasi')", async () => {
      const x = await aiWorld();
      await ownerQuery("update org_settings set ai_reply_limit_per_hour = 1");
      const a = await ask(x);
      await ownerQuery(
        `insert into messages(conversation_id, channel_id, direction, source, type, body, status, received_at)
         select id, channel_id, 'keluar', 'ai', 'text', 'jawaban AI sebelumnya (CONTOH)', 'diterima_api', now() - interval '30 minutes' from conversations where id = $1`, [a.conv]);
      const p = prov();
      await fast(a.job);
      expect(await runAutomationJob(a.job, { provider: p.provider })).toMatchObject({ status: "ditahan", reason: "batas_balasan_ai" });
      expect(await convOf(a.conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi" });
    }, LONG);
  });

  it("STATIS (isi kode; bukan bukti perilaku): runner memanggil evaluateReplyLimit dengan [\"ai\", \"follow_up\"], sedangkan ai-reply.ts dan jobs.ts memanggilnya TANPA argumen sumber dan tanpa menyebut follow_up pada pemanggilan itu", () => {
    const runner = readFileSync(path.join(root, "src/modules/follow-up/runner.ts"), "utf8");
    expect(runner).toContain('evaluateReplyLimit(ex, conv.id, now, ["ai", "follow_up"])');
    for (const f of ["src/modules/automation/ai-reply.ts", "src/modules/automation/jobs.ts"]) {
      const calls = readFileSync(path.join(root, f), "utf8").split("\n").filter((l) => /evaluateReplyLimit\(/.test(l) && !/^\s*(import|export)\b/.test(l));
      expect(calls.length, `${f}: pemanggilan evaluateReplyLimit ada`).toBeGreaterThan(0);
      for (const l of calls) expect(l, `${f}: tanpa argumen sumber`).not.toMatch(/follow_up|\[\s*"ai"/);
    }
  });
});

// ═════════════════════════════════════════ F8. NORMALISASI UUID TIM ═════════════════════════════════════════
describe("@tahap-6 perbaikan F8: UUID tim huruf besar dan kecil memakai kunci advisory yang sama (DAI-08)", () => {
  /** Hasil sebuah panggilan layanan yang dikumpulkan tanpa menolak (menghindari penolakan tak tertangani selama menunggu). */
  const collect = <T>(p: Promise<T>) => { const o: { done: boolean; value?: T; error?: unknown } = { done: false }; return { o, p: p.then((v) => { o.done = true; o.value = v; }, (e: unknown) => { o.done = true; o.error = e; }) }; };
  const bodyV = (letter: string) => `Halo, kami ingin memastikan pertanyaan Anda sudah terjawab. Revisi ${letter}. (CONTOH)`;

  const CALLS: { label: string; call: (w: FuWorld, upper: string) => Promise<unknown>; expected: Record<string, unknown> }[] = [
    { label: "saveFollowUpText", call: (w, upper) => saveFollowUpText(w.manager.ctx, { teamId: upper, step: 1, body: bodyV("Z") }), expected: { step: 1, versionNo: 2 } },
    { label: "setTeamFollowUpEnabled", call: (w, upper) => setTeamFollowUpEnabled(w.manager.ctx, upper, false), expected: { enabled: false, changed: true } },
  ];
  it.each(CALLS)("DETERMINISTIK: $label dengan UUID HURUF BESAR MENUNGGU kunci advisory yang dihitung dari UUID huruf kecil (sebelum perbaikan: kunci berbeda ⇒ tidak menunggu); sesudah kunci dilepas ⇒ selesai dengan teamId huruf kecil", async ({ call, expected }) => {
    const w = await mkWorld();
    const lower = w.teamA;
    const upper = lower.toUpperCase();
    expect(upper, "UUID uji memuat huruf (bila tidak, tes ini hampa)").not.toBe(lower);
    const holder = await openOwnerTx();
    try {
      // Format kunci = `follow_up_team:<uuid huruf kecil>` (texts.ts `lockTeam`): tes ini bergantung pada format itu.
      await holder.query("select pg_advisory_xact_lock(hashtext($1::text))", [`follow_up_team:${lower}`]);
      const c = collect(call(w, upper));
      await sleep(700);
      expect(c.o.done, "panggilan berhuruf besar menunggu kunci yang sama").toBe(false);
      await holder.query("commit");
      await c.p;
      expect(c.o.error, "tanpa galat").toBeUndefined();
      expect(c.o.value).toMatchObject({ teamId: lower, ...expected });
    } finally {
      await closeOwnerTx(holder);
    }
  }, LONG);

  it("SERENTAK: 6 penyimpanan teks FU-1 (huruf besar dan kecil bergantian) + satu aktivasi tim ⇒ semuanya berhasil, versi 2…7 berurutan tanpa pelanggaran unik, audit dengan teamId huruf kecil", async () => {
    const w = await mkWorld();
    const lower = w.teamA;
    const upper = lower.toUpperCase();
    const letters = ["A", "B", "C", "D", "E", "F"];
    const results = await Promise.allSettled([
      ...letters.map((l, i) => saveFollowUpText(w.manager.ctx, { teamId: i % 2 === 0 ? lower : upper, step: 1, body: bodyV(l) })),
      setTeamFollowUpEnabled(w.manager.ctx, upper, true),
    ]);
    const rejected = results.filter((r) => r.status === "rejected").map((r) => (r as PromiseRejectedResult).reason as { code?: string; message?: string });
    expect(rejected.map((e) => e.code ?? e.message), "tidak ada penolakan (mis. DUPLICATE akibat versi ganda)").toEqual([]);
    const versions = results.slice(0, 6).map((r) => (r as PromiseFulfilledResult<{ versionNo: number; teamId: string }>).value);
    expect(versions.map((v) => v.versionNo).sort((x, y) => x - y)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(versions.every((v) => v.teamId === lower), "teamId hasil selalu huruf kecil").toBe(true);
    expect((await q("select version_no from follow_up_text_versions where team_id = $1 and step = 1 order by version_no", [lower])).map((r) => r.version_no)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const audits = await q("select metadata from audit_log where action = 'follow_up_text.saved' and metadata ->> 'teamId' = $1", [lower]);
    expect(audits.length, "audit penyimpanan memakai teamId huruf kecil (UUID tim unik per tes)").toBe(6);
  }, LONG);

  it("UUID yang tidak sah ditolak 400 TEAM_INVALID SEBELUM kunci/database disentuh (tanpa versi baru)", async () => {
    const w = await mkWorld();
    await expect(saveFollowUpText(w.manager.ctx, { teamId: "bukan-uuid", step: 1, body: bodyV("Y") })).rejects.toMatchObject({ status: 400, code: "TEAM_INVALID" });
    await expect(setTeamFollowUpEnabled(w.manager.ctx, "bukan-uuid", true)).rejects.toMatchObject({ status: 400, code: "TEAM_INVALID" });
    expect(await countOf("select count(*)::int n from follow_up_text_versions where step = 1 and team_id = $1", [w.teamA]), "tidak ada versi baru").toBe(1);
  }, LONG);
});
