/**
 * @tahap-6 follow-up P108-5 (audit PR #108 dan #110, 27 Des 2026, §4; ADR-0046 §6; kontrak inti #6 dan #7) — TES PENJAGA: kill switch yang menyala LALU DILEPAS di antara penyapu dan titik komit ⇒ titik komit membatalkan
 * lewat RIWAYAT (`killSwitchSince`, `src/modules/follow-up/runner.ts` fungsi `evaluate`), 0 pesan, 0 POST ke Meta.
 *
 * MAKNA "bukti tesnya bekerja" (BUKAN "gagal di main"): tes ini LULUS pada `main` karena perilakunya sudah benar. Buktinya bekerja = GAGAL bila pemeriksaan `killSwitchSince` di `evaluate` dicabut sementara;
 * pencabutan dijalankan terpisah dan dicatat di laporan, TIDAK pernah disimpan di repository.
 *
 * Mengapa tes lama tidak menjaganya (dibaca dari kode): `tahap6-followup-batal-kontrol.test.ts` dan `tahap6-followup-asap.test.ts` menyalakan lalu melepas kill switch SEBELUM `runAt`, jadi penyapu (SQL
 * `k.engaged OR k.engaged_at > s.created_at`) membatalkan lebih dulu dan titik komit tidak pernah melihat jadwal aktif; kill switch yang menyala SESUDAH klaim dan MASIH menyala di titik komit ditangkap
 * `checkAutomation` (menyala sekarang), bukan riwayat; `tahap6-followup-runner.test.ts` (RACES) menyalakan kill switch global di sela komit → `preSend` dan juga tidak melepasnya. Satu-satunya keadaan yang HANYA
 * ditangkap `killSwitchSince`: kill switch menyala lalu dilepas SESUDAH penyapu selesai dan SEBELUM titik komit. Itulah yang diuji di sini, dengan dua cara membuka sela TANPA kait di kode produksi:
 *   A. urutan fungsi yang deterministik: `sweepFollowUps` → `claimStep` → [kill switch menyala lalu dilepas] → `processStep` (persis isi `runDueFollowUps`, dengan sela di tengah);
 *   B. ujung ke ujung lewat `runDueFollowUps` (`runAt`): sebuah koneksi pemilik menahan kunci baris percakapan sehingga titik komit MENGANTRE (penyapu sudah selesai dan langkah sudah diklaim, karena `evaluate` meminta kunci
 *      percakapan sebagai pernyataan pertama di titik komit); selagi mengantre, kill switch dinyalakan lalu dilepas, kemudian kunci dilepas. Pola yang sama dengan `orderedRace` di `tahap6-followup-batal-percakapan.test.ts`.
 *
 * ATURAN JAM: kill switch dinyalakan lewat `setKill` (SQL) dengan `engagedAt` EKSPLISIT = waktu jadwal + 1 menit, BUKAN layanan `setKillSwitch` yang menulis `engaged_at` dari jam dinding (T dari `recentLocalInstant`
 * dapat beberapa menit di depan jam dinding, sehingga `engaged_at` dinding < `created_at` jadwal dan tes menjadi flaky). Semua keputusan runner memakai parameter `now` simulasi (`due1`); tidak ada tes yang bergantung
 * pada jam dinding untuk keputusan. Satu-satunya jam dinding: jendela layanan 24 jam pada kontrol yang MENGIRIM (K1–K3), aman karena T dari `recentLocalInstant` (sama dengan tes lama).
 *
 * Batas yang diakui (BUKAN ditutup tes ini): (1) riwayat kill switch pada fase `preSend` (celah komit → panggilan Meta) memakai kode `evaluate` yang SAMA tetapi tidak dijaga tes tersendiri di sini (varian opsional
 * "C" rencana R2 tidak diambil: keputusan K2); (2) perbandingan `engaged_at` (jam aplikasi) dengan `created_at` (jam basis data) tetap batas jujur ADR-0046 §9.1 butir 15; (3) bukan bukti Meta nyata.
 * Data SINTETIS bertanda CONTOH; tidak ada nomor berbentuk Indonesia, rahasia, atau data pelanggan. Hasil = TERBUKTI SIMULASI (basis data nyata, Meta tiruan).
 */
import { randomUUID } from "node:crypto";
import { Client as PgClient } from "pg";
import { describe, expect, it } from "vitest";
import { claimStep, processStep, sweepFollowUps } from "@/modules/follow-up/runner";
import type { KillScope } from "@/modules/kill-switch";
import { q } from "../helpers/tahap6";
import {
  addMin, auditOf, dueOf, fuMessages, fuWorld, recentLocalInstant, runAt, scheduleOf, seedRepliedConversation, setKill, stepIdOf, stepsOf, useFuHarness,
  type FuWorld, type SeedOpts,
} from "../helpers/tahap6-followup";
import { TEST_OWNER_URL } from "../test-env";

type Penahan = {
  /** COMMIT lalu tutup koneksi (kunci lepas). Idempoten. */
  lepas: () => Promise<void>;
  /** Tutup koneksi TANPA COMMIT (ROLLBACK otomatis). Wajib di `finally`: tanpa ini `resetDb()` (TRUNCATE) pada tes berikutnya menggantung bila tes gagal di tengah. Idempoten. */
  tinggalkan: () => Promise<void>;
};
/** Memegang kunci baris percakapan (koneksi pemilik) sehingga pihak yang kemudian memintanya MENGANTRE. */
async function tahanPercakapan(conversationId: string): Promise<Penahan> {
  const c = new PgClient({ connectionString: TEST_OWNER_URL });
  await c.connect();
  let selesai = false;
  try { await c.query("BEGIN"); await c.query("SELECT id FROM conversations WHERE id = $1 FOR UPDATE", [conversationId]); } catch (e) { await c.end().catch(() => undefined); throw e; }
  return {
    lepas: async () => { if (selesai) return; selesai = true; try { await c.query("COMMIT"); } finally { await c.end(); } },
    tinggalkan: async () => { if (selesai) return; selesai = true; await c.end().catch(() => undefined); }, // koneksi putus ⇒ transaksi dibatalkan ⇒ kunci lepas
  };
}
/**
 * Menunggu sampai >= n sesi menunggu kunci baris (dari `pg_locks`, terlihat oleh semua peran; `pg_stat_activity.query` tidak dapat dipakai karena sesi aplikasi tampil "<insufficient privilege>" bagi pemilik).
 * Satu-satunya penunggu yang sah pada tes B = transaksi titik komit pada kunci percakapan.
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

describe("@tahap-6 follow-up P108-5: kill switch menyala LALU DILEPAS di antara penyapu dan titik komit ⇒ titik komit membatalkan lewat RIWAYAT; 0 pesan, 0 POST", () => {
  const { mock } = useFuHarness();
  /** T = 10.00 WIB (instan terbaru ≤ jam dinding − 1 menit): FU-1 = 12.00 WIB (T+2j), FU-2 = 09.00 esok hari; keduanya di dalam jam kirim 08.00–21.30. */
  const T = () => recentLocalInstant(10, 0);
  const world = () => fuWorld({ mockGraph: mock });

  /** Seed percakapan yang sudah dibalas AI + jadwal aktif (salinan helper `sched` di tahap6-followup-batal-kontrol.test.ts). */
  async function sched(w: FuWorld, o: SeedOpts = {}) {
    const s = await seedRepliedConversation(w, { triggerAt: T(), ...o });
    expect(s.scheduleId, `seed tidak menghasilkan jadwal (alasan: ${s.scheduleReason ?? "-"})`).toBeTruthy();
    const id = s.scheduleId as string;
    const steps = await stepsOf(id);
    return { s, id, conv: s.conversationId, due1: dueOf(steps, 1), due2: dueOf(steps, 2) };
  }
  type Sched = Awaited<ReturnType<typeof sched>>;

  type KillCase = { name: string; scope: (x: { conv: string; channelId: string }) => KillScope; reason: (x: { conv: string; channelId: string }) => string };
  const KILL_CASES: KillCase[] = [
    { name: "global", scope: () => ({ type: "global" }), reason: () => "kill_switch:global" },
    { name: "channel", scope: (x) => ({ type: "channel", ref: x.channelId }), reason: (x) => `kill_switch:channel:${x.channelId}` },
    { name: "fitur follow_up", scope: () => ({ type: "feature", ref: "follow_up" }), reason: () => "kill_switch:feature:follow_up" },
    { name: "chat", scope: (x) => ({ type: "chat", ref: x.conv }), reason: (x) => `kill_switch:chat:${x.conv}` },
  ];
  const refOf = (scope: KillScope) => (scope.type === "global" ? "" : scope.ref);
  const isEngaged = async (scope: KillScope) => (await q("select engaged from kill_switches where scope_type = $1 and scope_ref = $2", [scope.type, refOf(scope)]))[0]?.engaged as boolean | undefined;

  /** Jadwal TUNGGAL percakapan itu batal dengan `reason` persis; kedua langkah batal dengan alasan sama; tepat satu audit `follow_up.cancelled` (salinan `expectCancelled` di tahap6-followup-batal-kontrol.test.ts). */
  async function expectCancelled(x: { id: string; conv: string }, reason: string, label: string) {
    expect(await scheduleOf(x.conv), `${label}: jadwal`).toEqual([{ id: x.id, status: "batal", cancelReason: reason }]);
    expect((await stepsOf(x.id)).map((r) => [r.step, r.status, r.reason]), `${label}: langkah`).toEqual([[1, "batal", reason], [2, "batal", reason]]);
    const au = await auditOf("follow_up.cancelled", x.id);
    expect(au, `${label}: audit follow_up.cancelled`).toHaveLength(1);
    expect(au[0]!.metadata, `${label}: metadata audit`).toMatchObject({ conversationId: x.conv, reason, reasonBase: reason.split(":")[0], stepsCanceled: 2 });
  }
  /** ASERSI UTAMA: tidak ada pesan follow_up dan tidak ada POST /messages ke Meta. */
  async function expectNoSend(conv: string, label: string) {
    expect(await fuMessages(conv), `${label}: pesan follow_up`).toEqual([]);
    expect(mock.sends(), `${label}: POST /messages ke Meta`).toHaveLength(0);
  }
  /** Tepat satu FU-1 terkirim: satu pesan follow_up berstatus `diterima_api`, satu POST, jadwal tetap aktif. */
  async function expectSentOnce(x: Sched, label: string) {
    expect(await fuMessages(x.conv), `${label}: pesan follow_up`).toHaveLength(1);
    expect(mock.sends(), `${label}: POST /messages ke Meta`).toHaveLength(1);
    expect(await scheduleOf(x.conv), `${label}: jadwal tetap aktif`).toEqual([{ id: x.id, status: "aktif", cancelReason: null }]);
  }

  /** Kill switch PERNAH menyala sesudah jadwal dibuat, lalu DILEPAS. Menegaskan prasyarat uji: kini tidak menyala, tetapi `engaged_at` > `created_at` jadwal (hanya RIWAYAT yang dapat menangkapnya). */
  async function menyalaLaluDilepas(scope: KillScope, x: { id: string; s: { scheduleNow: Date } }) {
    await setKill(scope, { engaged: true, engagedAt: addMin(x.s.scheduleNow, 1) });
    await setKill(scope, { engaged: false });
    expect(await isEngaged(scope), "prasyarat: sudah dilepas (pemeriksaan 'menyala sekarang' tidak akan memblokir)").toBe(false);
    const [r] = await q("select (k.engaged_at > s.created_at) as sesudah from kill_switches k, follow_up_schedules s where k.scope_type = $1 and k.scope_ref = $2 and s.id = $3", [scope.type, refOf(scope), x.id]);
    expect(r.sesudah, "prasyarat: engaged_at lebih baru daripada created_at jadwal (hanya RIWAYAT yang dapat menangkapnya)").toBe(true);
  }

  // ───────────────────────────── A. urutan fungsi deterministik ─────────────────────────────
  it.each(KILL_CASES)("A. kill switch $name: penyapu lewat (0 dibatalkan), langkah diklaim, kill switch menyala LALU DILEPAS, titik komit membatalkan lewat riwayat; 0 pesan, 0 POST", async (c) => {
    const w = await world();
    const x = await sched(w);
    const target = { conv: x.conv, channelId: w.chA.id };
    const scope = c.scope(target);
    const sw = await sweepFollowUps(x.due1); // 1. penyapu DULU: kill switch belum pernah menyala
    expect(sw, JSON.stringify(sw)).toMatchObject({ flagEnabled: true, canceledSchedules: 0 });
    expect(await scheduleOf(x.conv), "penyapu tidak membatalkan apa pun").toEqual([{ id: x.id, status: "aktif", cancelReason: null }]);
    const claimed = await claimStep(await stepIdOf(x.id, 1), x.due1); // 2. klaim (urutan `runDueFollowUps`)
    expect(claimed, "langkah 1 harus berhasil diklaim").not.toBeNull();
    expect(claimed!.status).toBe("diproses");
    await menyalaLaluDilepas(scope, x); // 3. SELA: menyala lalu dilepas, sesudah penyapu dan sebelum titik komit
    expect(await processStep(claimed!, { now: () => x.due1 })).toBe("canceled"); // 4. titik komit
    await expectCancelled(x, c.reason(target), `riwayat di titik komit, kill switch ${c.name}`);
    expect((await stepsOf(x.id))[0]!.messageId, "tidak ada pesan tertaut").toBeNull();
    await expectNoSend(x.conv, `riwayat di titik komit, kill switch ${c.name}`);
    expect(await isEngaged(scope), "modul follow-up tidak menyalakan kembali kill switch").toBe(false);
    for (const at of [x.due1, x.due2]) expect(await runAt(at), `runAt ${at.toISOString()}`).toMatchObject({ claimed: 0, sent: 0, canceled: 0 }); // jadwal batal tidak hidup lagi
    await expectNoSend(x.conv, `sesudah runAt, kill switch ${c.name}`);
  }, 60_000);

  // ───────────────────────────── B. runAt utuh dengan penahan kunci percakapan ─────────────────────────────
  it.each(KILL_CASES)("B. runAt utuh, kill switch $name menyala LALU DILEPAS selagi titik komit menunggu kunci percakapan (penyapu sudah selesai) ⇒ dibatalkan lewat riwayat; 0 pesan, 0 POST", async (c) => {
    const w = await world();
    const x = await sched(w);
    const target = { conv: x.conv, channelId: w.chA.id };
    const scope = c.scope(target);
    const h = await tahanPercakapan(x.conv);
    let run: ReturnType<typeof runAt> | undefined;
    try {
      run = runAt(x.due1, { drainInbound: false }); // runner tidak menguras antrean masuk: tidak ada event yang sengaja ditahan, hanya kunci percakapan
      run.catch(() => undefined);
      await tungguPenunggu(1); // titik komit mengantre ⇒ penyapu SUDAH selesai dan langkah SUDAH diklaim
      expect((await stepsOf(x.id)).map((r) => [r.step, r.status]), "langkah 1 diklaim, belum dikomit").toEqual([[1, "diproses"], [2, "terjadwal"]]);
      expect(await scheduleOf(x.conv), "penyapu tidak membatalkan apa pun").toEqual([{ id: x.id, status: "aktif", cancelReason: null }]);
      await expectNoSend(x.conv, "sebelum sela");
      await menyalaLaluDilepas(scope, x);
      await h.lepas();
      const r = await run;
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 0, skipped: 0, canceled: 1, failed: 0, uncertain: 0 });
    } finally { await h.tinggalkan(); await run?.catch(() => undefined); }
    await expectCancelled(x, c.reason(target), `runAt utuh, kill switch ${c.name}`);
    await expectNoSend(x.conv, `runAt utuh, kill switch ${c.name}`);
    expect(await isEngaged(scope), "modul follow-up tidak menyalakan kembali kill switch").toBe(false);
  }, 60_000);

  // ───────────────────────────── Kontrol (BUKAN bukti; menjaga tes tidak vakum) ─────────────────────────────
  it("K1 (jalur A tanpa menyalakan kill switch): penyapu → klaim → titik komit ⇒ FU-1 TERKIRIM tepat satu kali (kontrol positif: urutan fungsi sendiri tidak menyebabkan pembatalan)", async () => {
    const w = await world();
    const x = await sched(w);
    const sw = await sweepFollowUps(x.due1);
    expect(sw, JSON.stringify(sw)).toMatchObject({ flagEnabled: true, canceledSchedules: 0 });
    const claimed = await claimStep(await stepIdOf(x.id, 1), x.due1);
    expect(claimed, "langkah 1 harus berhasil diklaim").not.toBeNull();
    expect(await processStep(claimed!, { now: () => x.due1 })).toBe("sent");
    await expectSentOnce(x, "K1");
  }, 60_000);

  it("K2 (jalur B dengan penahan kunci tanpa menyalakan kill switch): runAt utuh ⇒ claimed 1, sent 1 (kontrol positif: penahan kunci percakapan sendiri tidak menyebabkan pembatalan)", async () => {
    const w = await world();
    const x = await sched(w);
    const h = await tahanPercakapan(x.conv);
    let run: ReturnType<typeof runAt> | undefined;
    try {
      run = runAt(x.due1, { drainInbound: false });
      run.catch(() => undefined);
      await tungguPenunggu(1);
      expect((await stepsOf(x.id)).map((r) => [r.step, r.status]), "langkah 1 diklaim, belum dikomit").toEqual([[1, "diproses"], [2, "terjadwal"]]);
      await expectNoSend(x.conv, "sebelum kunci dilepas");
      await h.lepas();
      const r = await run;
      expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
    } finally { await h.tinggalkan(); await run?.catch(() => undefined); }
    await expectSentOnce(x, "K2");
  }, 60_000);

  // Riwayat hanya berlaku untuk cakupan yang BERLAKU pada percakapan ini (global, channel ini, fitur follow_up, chat ini): kill switch lain yang menyala lalu dilepas pada sela yang sama TIDAK membatalkan.
  it.each([
    { name: "fitur ai_reply", scope: (): KillScope => ({ type: "feature", ref: "ai_reply" }) },
    { name: "channel LAIN (Hotline)", scope: (w: FuWorld): KillScope => ({ type: "channel", ref: w.chB.id }) },
    { name: "chat LAIN", scope: (): KillScope => ({ type: "chat", ref: randomUUID() }) },
  ])("K3 kill switch pada $name menyala lalu dilepas di antara klaim dan titik komit ⇒ TIDAK membatalkan (riwayat hanya untuk cakupan yang berlaku): FU-1 terkirim tepat satu kali", async (c) => {
    const w = await world();
    const x = await sched(w);
    const scope = c.scope(w);
    expect((await sweepFollowUps(x.due1)).canceledSchedules).toBe(0);
    const claimed = await claimStep(await stepIdOf(x.id, 1), x.due1);
    expect(claimed, "langkah 1 harus berhasil diklaim").not.toBeNull();
    await menyalaLaluDilepas(scope, x); // prasyarat yang sama dengan A: pernah menyala sesudah jadwal dibuat, kini dilepas
    expect(await processStep(claimed!, { now: () => x.due1 })).toBe("sent");
    await expectSentOnce(x, `K3 ${c.name}`);
  }, 60_000);
});
