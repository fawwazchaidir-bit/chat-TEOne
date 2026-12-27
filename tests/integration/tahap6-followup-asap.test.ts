/**
 * @tahap-6 PR B1 — tes ASAP helper follow-up (`tests/helpers/tahap6-followup.ts`) dan jalur utama penjadwal + runner (ADR-0046; prompt tahap-6 §6–§9).
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal); berstatus "Dibuat, belum diuji" sampai dijalankan. Hasil eksekusi dicatat di PR/laporan Tahap 6; BUKAN bukti Meta nyata.
 * Tujuan: membuktikan (a) helper bekerja sesuai dokumentasinya (waktu, seed, aksi, pembaca) dan (b) jalur utama berfungsi pada keadaan nyata: jadwal lahir → FU-1 terkirim sekali → tidak terkirim ulang →
 * FU-2 terkirim → jadwal selesai; flag mati ⇒ tidak ada jadwal. Tes lain (jadwal, pembatalan, runner, layanan) memakai helper yang sama dan tidak diulang di sini.
 *
 * ASERSI YANG BERGANTUNG PADA DETAIL RUNNER (kebenarannya dibaca dari kode, belum dijalankan; bila gagal, periksa dulu asumsi ini sebelum menuduh helper):
 *  • kunci idempotensi pesan `fu-<stepId>` dan status akhir `diterima_api` (runner.ts `processStep`/`executeSend`);
 *  • nama aksi audit `follow_up.scheduled`/`follow_up.committed`/`follow_up.sent`/`follow_up.cancelled` dan aktor `sistem:follow-up`;
 *  • angka ringkasan `RunSummary` (`claimed`/`sent`/`canceled`/`failed`); `swept` sengaja TIDAK diasersikan kecuali di uji sewa kedaluwarsa (≥ 1);
 *  • uji sewa kedaluwarsa dan kill switch bergantung pada urutan penyapu (sweepFollowUps) yang berjalan SEBELUM klaim.
 */
import { describe, expect, it } from "vitest";
import { PHONE_ADM } from "../helpers/inbox";
import { enableFollowUp, q } from "../helpers/tahap6";
import {
  CUSTOMER, DEFAULT_CUSTOMER_TEXT, FU_TEXT_1, FU_TEXT_2, addMin, adminSaysDirect, auditHasNoChatText, auditOf, convOf, customerSays, customerWebhook, dueOf, expireLease, fuMessages, fuWorld,
  jakartaHM, localAt, recentLocalInstant, runAt, scheduleOf, scheduleRow, seedRepliedConversation, setKill, stepIdOf, stepsOf, useFuHarness, withTZ,
} from "../helpers/tahap6-followup";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

describe("@tahap-6 follow-up asap: helper waktu (murni, tanpa database)", () => {
  const REAL = new Date("2026-12-27T05:30:00.000Z"); // 12.30 WIB

  it("recentLocalInstant: instan terbaru ≤ (jam nyata − 1 menit) yang menit-lokalnya (Asia/Jakarta) = h:m; hari ini bila sudah lewat, kemarin bila belum", () => {
    expect(recentLocalInstant(10, 0, { realNow: REAL }).toISOString()).toBe("2026-12-27T03:00:00.000Z"); // 10.00 WIB hari ini sudah lewat
    expect(recentLocalInstant(15, 30, { realNow: REAL }).toISOString()).toBe("2026-12-26T08:30:00.000Z"); // 15.30 WIB hari ini belum tiba ⇒ kemarin
    expect(jakartaHM(recentLocalInstant(15, 30, { realNow: REAL }))).toBe("15:30");
    expect(recentLocalInstant(10, 0, { realNow: REAL, daysAgo: 2 }).toISOString()).toBe("2026-12-25T03:00:00.000Z"); // daysAgo menggeser mundur N hari penuh
  });

  it("pengaman tepi jendela: tepat 4 menit tersisa ⇒ kemunculan lama dipertahankan; kurang dari itu ⇒ kemunculan berikutnya (≤ 4 menit di depan jam nyata); sesaat sesudah h:m ⇒ hari ini", () => {
    // jam nyata 02.56.00Z = 09.56 WIB: kemunculan kemarin (03.00Z) tinggal tepat 4 menit sebelum jendelanya tutup ⇒ dipertahankan
    expect(recentLocalInstant(10, 0, { realNow: new Date("2026-12-27T02:56:00.000Z") }).toISOString()).toBe("2026-12-26T03:00:00.000Z");
    // 02.57.00Z: tinggal 3 menit ⇒ kemunculan berikutnya, 3 menit di depan jam nyata
    const ahead = recentLocalInstant(10, 0, { realNow: new Date("2026-12-27T02:57:00.000Z") });
    expect(ahead.toISOString()).toBe("2026-12-27T03:00:00.000Z");
    expect(ahead.getTime() - new Date("2026-12-27T02:57:00.000Z").getTime()).toBe(3 * MIN);
    // 03.00.30Z = 10.00.30 WIB: "terbaru ≤ jam nyata − 1 menit" jatuh kemarin (24 jam 30 detik lalu, jendela tertutup) ⇒ diganti hari ini (30 detik lalu)
    expect(recentLocalInstant(10, 0, { realNow: new Date("2026-12-27T03:00:30.000Z") }).toISOString()).toBe("2026-12-27T03:00:00.000Z");
  });

  it("sifat umum: untuk jam nyata yang disapu sepanjang hari, hasil selalu menit-lokal h:m (detik 0), tidak lebih dari 4 menit di depan jam nyata, dan jendela nyatanya masih ≥ 4 menit", () => {
    const base = new Date("2026-12-27T00:00:17.000Z").getTime();
    const targets: [number, number][] = [[0, 0], [3, 30], [8, 0], [10, 0], [21, 29], [23, 59]];
    let checked = 0;
    for (let k = 0; k < 1440; k += 7) {
      const real = new Date(base + k * MIN);
      for (const [h, m] of targets) {
        const t = recentLocalInstant(h, m, { realNow: real });
        const label = `real=${real.toISOString()} target=${h}:${m} → ${t.toISOString()}`;
        expect(jakartaHM(t), label).toBe(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
        expect(t.getTime() % MIN, label).toBe(0);
        const age = real.getTime() - t.getTime(); // umur T menurut jam nyata
        expect(age, `${label}: T lebih dari 4 menit di depan jam nyata`).toBeGreaterThan(-4 * MIN);
        expect(age, `${label}: jendela nyata tinggal < 4 menit`).toBeLessThanOrEqual(DAY - 4 * MIN);
        checked++;
      }
    }
    expect(checked).toBe(Math.ceil(1440 / 7) * targets.length); // sapuan benar-benar berjalan (bukan lingkaran kosong)
  });

  it("argumen tidak sah ditolak (RangeError); localAt/jakartaHM konsisten", () => {
    expect(() => recentLocalInstant(24, 0)).toThrow(RangeError);
    expect(() => recentLocalInstant(10, 60)).toThrow(RangeError);
    expect(() => recentLocalInstant(10, 0, { daysAgo: -1 })).toThrow(RangeError);
    const t = recentLocalInstant(10, 0, { realNow: REAL });
    expect(localAt(t, 21, 25).toISOString()).toBe("2026-12-27T14:25:00.000Z"); // 21.25 WIB pada hari lokal yang sama dengan T
    expect(jakartaHM(localAt(t, 21, 25))).toBe("21:25");
    expect(localAt(t, 8, 0, 1).toISOString()).toBe("2026-12-28T01:00:00.000Z"); // 08.00 WIB esok hari
  });

  it("withTZ: process.env.TZ benar-benar berubah selama fn (jam lokal proses bergeser) dan dipulihkan sesudahnya, juga bila fn melempar", async () => {
    const before = process.env.TZ;
    const probe = new Date(Date.UTC(2026, 0, 15, 12, 0, 0));
    const hourIn = (tz: string) => withTZ(tz, async () => probe.getHours());
    expect(await hourIn("UTC")).toBe(12);
    expect(await hourIn("Asia/Jakarta")).toBe(19);
    expect(await hourIn("America/Los_Angeles")).toBe(4); // 15 Jan = UTC−8
    expect(process.env.TZ).toBe(before);
    await expect(withTZ("UTC", async () => { throw new Error("galat uji"); })).rejects.toThrow("galat uji");
    expect(process.env.TZ).toBe(before);
  });
});

describe("@tahap-6 follow-up asap: jalur utama (helper + penjadwal + runner + MockGraph)", () => {
  const { mock } = useFuHarness();
  const T = () => recentLocalInstant(10, 0); // 10.00 WIB: FU-1 12.00 WIB (T+2j), FU-2 09.00 WIB esok hari (T+23j); keduanya di dalam jam kirim 08.00–21.30

  /** Dunia + seed standar; mengembalikan juga due dan id langkah. */
  async function ready(o: { flag?: boolean } = {}) {
    const w = await fuWorld({ mockGraph: mock, ...(o.flag === undefined ? {} : { flag: o.flag }) });
    const t = T();
    const s = await seedRepliedConversation(w, { triggerAt: t });
    return { w, t, s };
  }
  async function readySched() {
    const x = await ready();
    expect(x.s.scheduleReason, "seed tidak menghasilkan jadwal").toBeUndefined();
    const id = x.s.scheduleId as string;
    expect(id).toBeTruthy();
    const steps = await stepsOf(id);
    return { ...x, id, steps, due1: dueOf(steps, 1), due2: dueOf(steps, 2) };
  }
  const outboundCount = async (conv: string) => Number((await q("select count(*)::int n from messages where conversation_id = $1 and direction = 'keluar'", [conv]))[0].n);

  it("(1) fuWorld + seedRepliedConversation pada T = 10.00 WIB ⇒ jadwal aktif; FU-1 = T+2j dan FU-2 = T+23j berstatus terjadwal; created_at jadwal = waktu simulasi; audit follow_up.scheduled tepat satu tanpa isi chat", async () => {
    const { w, t, s } = await ready();
    expect(jakartaHM(t)).toBe("10:00");
    expect(s.scheduleReason, `alasan tanpa jadwal: ${s.scheduleReason}`).toBeUndefined();
    const id = s.scheduleId as string;
    expect(id).toBeTruthy();
    expect(s.scheduleNow.getTime()).toBe(t.getTime() + 30_000); // balasan AI 30 detik sesudah T (bawaan)
    expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "aktif", cancelReason: null }]);

    const steps = await stepsOf(id);
    expect(steps.map((x) => [x.step, x.status, x.reason, x.messageId])).toEqual([[1, "terjadwal", null, null], [2, "terjadwal", null, null]]);
    expect(dueOf(steps, 1).getTime()).toBe(addMin(t, 120).getTime());
    expect(dueOf(steps, 2).getTime()).toBe(addMin(t, 23 * 60).getTime());
    expect(jakartaHM(dueOf(steps, 1))).toBe("12:00");
    expect(jakartaHM(dueOf(steps, 2))).toBe("09:00");

    const row = await scheduleRow(id);
    expect((row.trigger_at as Date).getTime()).toBe(t.getTime());
    expect((row.created_at as Date).getTime(), "helper harus mengatur created_at = waktu simulasi").toBe(s.scheduleNow.getTime());
    expect(row).toMatchObject({ status: "aktif", team_id: w.teamA, channel_id: w.chA.id, conversation_id: s.conversationId, trigger_message_id: s.triggerMessageId, reply_message_id: s.replyMessageId, ai_version: 0 });
    expect(await convOf(s.conversationId)).toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 0, review_flag: null, team_id: w.teamA });

    const sched = await auditOf("follow_up.scheduled", id);
    expect(sched).toHaveLength(1);
    expect(sched[0]).toMatchObject({ actor_label: "sistem:follow-up", result: "success" });
    expect(await auditHasNoChatText([DEFAULT_CUSTOMER_TEXT, FU_TEXT_1, FU_TEXT_2, CUSTOMER])).toBe(true);
    expect(mock.calls, "seed tidak boleh memanggil Meta").toHaveLength(0);
    expect(await fuMessages(s.conversationId)).toEqual([]);
  });

  it("(2) runAt(due FU-1) mengirim tepat satu pesan source follow_up (body = FU_TEXT_1) dan MockGraph menerima tepat satu POST teks; runAt sebelum jatuh tempo tidak mengirim apa pun", async () => {
    const { s, t, id, due1 } = await readySched();
    const step1 = await stepIdOf(id, 1);

    const early = await runAt(addMin(due1, -1));
    expect(early, JSON.stringify(early)).toMatchObject({ claimed: 0, sent: 0, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
    expect(mock.sends()).toHaveLength(0);

    const r = await runAt(due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
    const msgs = await fuMessages(s.conversationId);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ body: FU_TEXT_1, status: "diterima_api", idempotency_key: `fu-${step1}`, error_category: null });
    expect(msgs[0]?.provider_message_id).toMatch(/^wamid\.mock\./); // ID dari MockGraph (SIMULASI), bukan Meta nyata

    expect(mock.sends()).toHaveLength(1);
    const post = mock.sends()[0]!;
    expect(post.path.endsWith(`/${PHONE_ADM}/messages`)).toBe(true);
    expect(post.json).toMatchObject({ messaging_product: "whatsapp", type: "text", to: CUSTOMER, text: { body: FU_TEXT_1 } });

    // langkah 1 selesai dan bertaut ke pesan; langkah 2 masih terjadwal; jadwal masih aktif
    const steps = await stepsOf(id);
    expect(steps[0]).toMatchObject({ step: 1, status: "selesai", reason: null, messageId: msgs[0]?.id });
    expect(steps[1]).toMatchObject({ step: 2, status: "terjadwal" });
    expect((await scheduleOf(s.conversationId))[0]).toMatchObject({ status: "aktif", cancelReason: null });
    // follow-up tidak mengubah status AI maupun dasar jendela layanan
    const conv = await convOf(s.conversationId);
    expect(conv).toMatchObject({ ai_status: "aktif", ai_version: 0, review_flag: null });
    expect(conv.last_customer_message_at?.getTime()).toBe(t.getTime());
    // audit sistem tanpa isi chat
    expect(await auditOf("follow_up.committed", step1)).toHaveLength(1);
    expect(await auditOf("follow_up.sent", step1)).toHaveLength(1);
    expect(await auditHasNoChatText([FU_TEXT_1, FU_TEXT_2, DEFAULT_CUSTOMER_TEXT])).toBe(true);
  });

  it("(3) runAt lagi pada waktu yang sama tidak mengirim ulang: 0 klaim, 0 pesan baru, tetap satu POST", async () => {
    const { s, due1 } = await readySched();
    await runAt(due1);
    expect(await fuMessages(s.conversationId)).toHaveLength(1);
    const again = await runAt(due1);
    expect(again, JSON.stringify(again)).toMatchObject({ claimed: 0, sent: 0, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
    expect(await fuMessages(s.conversationId)).toHaveLength(1);
    expect(mock.sends()).toHaveLength(1);
    expect(await outboundCount(s.conversationId), "balasan AI seed + satu follow-up").toBe(2);
  });

  it("(4) FU-2 dikirim pada runAt(due FU-2) dengan teksnya sendiri; kedua langkah selesai dan jadwal selesai", async () => {
    const { s, id, due1, due2 } = await readySched();
    await runAt(due1);
    const r2 = await runAt(due2);
    expect(r2, JSON.stringify(r2)).toMatchObject({ claimed: 1, sent: 1, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });

    const msgs = await fuMessages(s.conversationId);
    expect(msgs.map((m) => m.body)).toEqual([FU_TEXT_1, FU_TEXT_2]);
    expect(msgs.map((m) => m.status)).toEqual(["diterima_api", "diterima_api"]);
    expect(msgs.map((m) => m.idempotency_key)).toEqual([`fu-${await stepIdOf(id, 1)}`, `fu-${await stepIdOf(id, 2)}`]);
    expect(mock.sends()).toHaveLength(2);
    expect((mock.sends()[1]!.json as { text: { body: string } }).text.body).toBe(FU_TEXT_2);

    const steps = await stepsOf(id);
    expect(steps.map((x) => [x.step, x.status, x.reason])).toEqual([[1, "selesai", null], [2, "selesai", null]]);
    expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "selesai", cancelReason: null }]);
    // audit_log bersifat append-only dan TIDAK dikosongkan antar tes (bahkan antar berkas): hitung per objek (id langkah), bukan total.
    for (const k of [1, 2] as const) expect(await auditOf("follow_up.sent", await stepIdOf(id, k)), `audit follow_up.sent langkah ${k}`).toHaveLength(1);

    // sesudah selesai, runAt berikutnya tidak melakukan apa pun
    const after = await runAt(addMin(due2, 5));
    expect(after).toMatchObject({ claimed: 0, sent: 0 });
    expect(mock.sends()).toHaveLength(2);
  });

  it("(5) flag mati ⇒ seedRepliedConversation tidak membuat jadwal (scheduleReason 'flag_mati'): 0 baris jadwal/langkah, 0 audit follow_up, runAt tidak mengirim", async () => {
    const { s, t } = await ready({ flag: false });
    expect(s.scheduleId).toBeNull();
    expect(s.scheduleReason).toBe("flag_mati");
    expect(Number((await q("select count(*)::int n from follow_up_schedules"))[0].n)).toBe(0);
    expect(Number((await q("select count(*)::int n from follow_up_steps"))[0].n)).toBe(0);
    // audit_log append-only (tidak dikosongkan): periksa hanya baris yang menyangkut percakapan ini.
    expect(Number((await q("select count(*)::int n from audit_log where starts_with(action, 'follow_up') and (object_id = $1 or metadata->>'conversationId' = $1)", [s.conversationId]))[0].n)).toBe(0);
    const r = await runAt(addMin(t, 125));
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, canceled: 0 });
    expect(mock.calls).toHaveLength(0);
    expect(await fuMessages(s.conversationId)).toEqual([]);
  });

  it("fuWorld: tim siap (teamA dan teamK, bukan teamB), default tim channel, dan empat pelaku dengan izin berbeda", async () => {
    const w = await fuWorld({ mockGraph: mock });
    const teamRows = (await q("select team_id, enabled from follow_up_team_settings order by team_id")).map((r) => [r.team_id, r.enabled]);
    expect(teamRows.sort()).toEqual([[w.teamA, true], [w.teamK, true]].sort());
    expect(Number((await q("select count(*)::int n from follow_up_text_versions"))[0].n)).toBe(4); // 2 tim × 2 langkah
    expect((await q("select default_team_id from channels where id = $1", [w.chA.id]))[0].default_team_id).toBe(w.teamA);
    expect((await q("select default_team_id from channels where id = $1", [w.chB.id]))[0].default_team_id).toBe(w.teamB);
    expect(w.manager.ctx.perms.can("followup.manage")).toBe(true);
    expect(w.manager.ctx.perms.can("followup.control", w.chA.id)).toBe(true);
    expect(w.controller.ctx.perms.can("followup.manage")).toBe(false);
    expect(w.controller.ctx.perms.can("followup.control", w.chA.id)).toBe(true);
    expect(w.controller.ctx.perms.can("chat.view", w.chA.id)).toBe(true);
    expect(w.controlOnly.ctx.perms.can("followup.control", w.chA.id)).toBe(true);
    expect(w.controlOnly.ctx.perms.can("chat.view", w.chA.id)).toBe(false);
    expect(w.nobody.ctx.perms.can("followup.control", w.chA.id)).toBe(false);
    expect(w.nobody.ctx.perms.can("chat.view", w.chA.id)).toBe(true);
    expect((await w.manager.client.get("/api/v1/auth/me")).status).toBe(200); // klien benar-benar login penuh
  });

  it("seed dengan tim belum siap (teamReady: false) ⇒ tanpa jadwal, alasan tim_tidak_aktif", async () => {
    const w = await fuWorld({ mockGraph: mock, teamReady: false });
    const s = await seedRepliedConversation(w, { triggerAt: T() });
    expect(s.scheduleId).toBeNull();
    expect(s.scheduleReason).toBe("tim_tidak_aktif");
  });

  it("customerSays: pesan pelanggan LANGSUNG sesudah pemicu (tanpa hook) ⇒ titik komit membatalkan 'pelanggan_membalas'; 0 pesan follow_up dan 0 POST", async () => {
    const { w, s, id, due1 } = await readySched();
    await customerSays(w, s.conversationId, { at: addMin(s.scheduleNow, 10), text: "Saya ingin menambah pertanyaan. (CONTOH)" });
    const r = await runAt(due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 0, canceled: 1 });
    expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "batal", cancelReason: "pelanggan_membalas" }]);
    expect((await stepsOf(id)).map((x) => [x.status, x.reason])).toEqual([["batal", "pelanggan_membalas"], ["batal", "pelanggan_membalas"]]);
    expect(await fuMessages(s.conversationId)).toEqual([]);
    expect(mock.sends()).toHaveLength(0);
  });

  it("adminSaysDirect: balasan admin (te_one) sesudah jadwal tanpa hook ⇒ titik komit membatalkan 'admin_membalas'", async () => {
    const { s, id, due1 } = await readySched();
    await adminSaysDirect(s.conversationId, { at: addMin(s.scheduleNow, 5) });
    const r = await runAt(due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 0, canceled: 1 });
    expect((await scheduleOf(s.conversationId))[0]).toEqual({ id, status: "batal", cancelReason: "admin_membalas" });
    expect(await fuMessages(s.conversationId)).toEqual([]);
    expect(mock.sends()).toHaveLength(0);
  });

  it("setKill: kill switch yang menyala sesudah jadwal lalu DILEPAS sebelum jatuh tempo ⇒ jadwal tetap batal 'kill_switch:global' (riwayat) dan tidak hidup lagi", async () => {
    const { s, id, due1 } = await readySched();
    await setKill({ type: "global" }, { engaged: true, engagedAt: addMin(s.scheduleNow, 1) });
    await setKill({ type: "global" }, { engaged: false });
    const r = await runAt(due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, canceled: 1 });
    expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "batal", cancelReason: "kill_switch:global" }]);
    expect(mock.sends()).toHaveLength(0);
    const again = await runAt(addMin(due1, 1)); // tidak dihidupkan lagi
    expect(again).toMatchObject({ claimed: 0, sent: 0 });
    expect(mock.sends()).toHaveLength(0);
  });

  it("setKill: kill switch yang pernah menyala dan sudah dilepas SEBELUM jadwal dibuat ⇒ tidak membatalkan; FU-1 terkirim", async () => {
    const w = await fuWorld({ mockGraph: mock });
    const t = T();
    await setKill({ type: "global" }, { engaged: false, engagedAt: addMin(t, -30) });
    const s = await seedRepliedConversation(w, { triggerAt: t });
    const id = s.scheduleId as string;
    expect(id, `alasan tanpa jadwal: ${s.scheduleReason}`).toBeTruthy();
    const r = await runAt(dueOf(await stepsOf(id), 1));
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, canceled: 0 });
    expect(mock.sends()).toHaveLength(1);
  });

  it("customerWebhook (ingest nyata, hook terpanggil): pesan teks biasa ⇒ jadwal batal 'pelanggan_membalas' dengan tepat satu audit follow_up.cancelled", async () => {
    const { w, s, id, due1 } = await readySched();
    await customerWebhook(w, { text: "Terima kasih, saya masih mempertimbangkan. (CONTOH)" });
    expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "batal", cancelReason: "pelanggan_membalas" }]);
    expect(await auditOf("follow_up.cancelled", id)).toHaveLength(1);
    const r = await runAt(due1);
    expect(r).toMatchObject({ claimed: 0, sent: 0 });
    expect(mock.sends()).toHaveLength(0);
  });

  it("customerWebhook 'Stop.' (frasa opt-out bawaan) ⇒ opt-out pelanggan tercatat, jadwal batal 'opt_out', AI tetap aktif, tanpa pesan konfirmasi", async () => {
    const { w, s, id } = await readySched();
    await customerWebhook(w, { text: "Stop." });
    expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "batal", cancelReason: "opt_out" }]);
    expect(await q("select opt_out_source, opt_out_phrase from follow_up_chat_controls where conversation_id = $1", [s.conversationId])).toEqual([{ opt_out_source: "pelanggan", opt_out_phrase: "stop" }]);
    expect(await convOf(s.conversationId)).toMatchObject({ ai_status: "aktif", ai_version: 0 });
    expect(await outboundCount(s.conversationId), "hanya balasan AI seed; tanpa pesan konfirmasi").toBe(1);
    expect(await auditHasNoChatText(["Stop."])).toBe(true);
  });

  it("expireLease: sewa kedaluwarsa tanpa pesan (attempts < batas) dipulihkan penyapu lalu terkirim SEKALI (satu pesan, satu POST)", async () => {
    const a = await readySched();
    await expireLease(await stepIdOf(a.id, 1), { attempts: 1 });
    const r = await runAt(a.due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 1, sent: 1, failed: 0 });
    expect(r.swept).toBeGreaterThanOrEqual(1); // penyapu memulihkan langkah ke terjadwal
    expect(await fuMessages(a.s.conversationId)).toHaveLength(1);
    expect(mock.sends()).toHaveLength(1);
  });

  it("expireLease dengan attempts ≥ batas: tidak ada pengiriman; langkah gagal 'terlalu_banyak_percobaan'; FU-2 dilewati 'langkah_sebelumnya_gagal'; jadwal selesai; review_flag follow_up_gagal", async () => {
    const a = await readySched();
    await expireLease(await stepIdOf(a.id, 1), { attempts: 3 });
    const r = await runAt(a.due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, failed: 1 });
    expect((await stepsOf(a.id)).map((x) => [x.step, x.status, x.reason])).toEqual([[1, "gagal", "terlalu_banyak_percobaan"], [2, "dilewati", "langkah_sebelumnya_gagal"]]);
    expect((await scheduleOf(a.s.conversationId))[0]).toMatchObject({ id: a.id, status: "selesai" });
    expect((await convOf(a.s.conversationId)).review_flag).toBe("follow_up_gagal");
    expect(mock.sends()).toHaveLength(0);
  });

  it("flag follow_up dimatikan sesudah jadwal lahir ⇒ runAt membatalkan 'flag_dimatikan' dan tidak mengirim", async () => {
    const { s, id, due1 } = await readySched();
    await enableFollowUp(false);
    const r = await runAt(due1);
    expect(r, JSON.stringify(r)).toMatchObject({ claimed: 0, sent: 0, canceled: 1 });
    expect(await scheduleOf(s.conversationId)).toEqual([{ id, status: "batal", cancelReason: "flag_dimatikan" }]);
    expect((await stepsOf(id)).map((x) => [x.status, x.reason])).toEqual([["batal", "flag_dimatikan"], ["batal", "flag_dimatikan"]]);
    expect(mock.calls).toHaveLength(0);
  });
});
