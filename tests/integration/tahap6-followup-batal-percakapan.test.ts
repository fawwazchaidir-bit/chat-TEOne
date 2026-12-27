/**
 * @tahap-6 PR B1 — pembatalan jadwal follow-up oleh PERISTIWA PERCAKAPAN lewat HOOK NYATA (ADR-0046 §6; prompt tahap-6 §7 dan §15 "Setiap pemicu pembatalan di §7 → 0 follow-up terkirim, masing-masing satu tes" serta
 * "History, echo, dan webhook duplikat tidak membuat jadwal"; CCP 6.2; kontrak inti #3 dan #6).
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal, tests/helpers/mock-graph.ts); berstatus "Dibuat, belum diuji" sampai dijalankan. Hasil eksekusi dicatat di
 * PR/laporan Tahap 6; BUKAN bukti Meta nyata. Data SINTETIS bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` dari helper (tanpa nomor berbentuk Indonesia).
 *
 * POLA SETIAP KASUS: jadwal `aktif` (dibuat helper lewat `scheduleFollowUpAfterAiReply`) → peristiwa lewat jalur NYATA (webhook + antrean + ingest, API inbox, layanan) bukan SQL langsung → jadwal `batal`
 * dengan `cancel_reason` persis, kedua langkah `terjadwal` → `batal` dengan alasan yang sama, audit `follow_up.cancelled` (objek = jadwal) TEPAT SATU, lalu `runAt(due)` ⇒ 0 klaim, 0 pesan
 * bersumber `follow_up`, 0 POST follow-up ke MockGraph. Pasangan kontras (peristiwa yang TIDAK boleh membatalkan) memakai `expectAlive`: jadwal tetap aktif dan FU-1 benar-benar terkirim sekali.
 *
 * CATATAN PENTING UNTUK PEMBACA HASIL UJI:
 *  • Tabel `audit_log` TIDAK dikosongkan oleh `resetDb` (append-only) ⇒ semua pembacaan audit di berkas ini dibatasi `object_id` (id jadwal/langkah/percakapan unik per tes), tidak pernah hitungan global.
 *  • Pembanding "ada pesan lebih baru" memakai `messages.received_at` (jam database = awal transaksi). Karena itu invarian konkurensi di bawah BUKAN "received_at pesan follow-up > received_at pesan pelanggan"
 *    (urutan awal transaksi ≠ urutan komit); invarian yang dipakai: urutan komit DIPAKSA lewat antrean kunci baris percakapan (`orderedRace`), lalu hasil akhir diperiksa.
 *  • Hook pembatalan hanya terpanggil lewat jalur nyata. `customerSays`/`adminSaysDirect` (SQL langsung) sengaja TIDAK dipakai di sini: itu ranah tabel kasus titik komit (agen K2).
 *  • Peristiwa pelanggan nyata memajukan `conversations.last_customer_message_at` ke jam NYATA; untuk jadwal kedua pada percakapan yang sama, `turn2` mengembalikannya ke waktu pemicu giliran kedua supaya
 *    simulasi waktu (`runAt(due)` pada jam yang bisa mendahului jam nyata) tidak tertolak jendela layanan (`waktu_tidak_valid`) dan menutupi hasil uji.
 */
import { randomUUID } from "node:crypto";
import { Client as PgClient } from "pg";
import { describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { escalateFromJob } from "@/modules/automation";
import { REVIEW_REASON, markConversationForReview, processInboundBatch } from "@/modules/conversations-messages";
import { ownerQuery } from "../helpers/db";
import { assignRole, makeRole } from "../helpers/fixtures";
import { drain, grants, reply } from "../helpers/inbox";
import { C_STATIS, TPL_PERMS, enableTemplates, q, seedTemplate, sendTpl } from "../helpers/tahap6";
import {
  FU_TEXT_1, FU_TEXT_2, PHONE_ADM, addMin, auditHasNoChatText, auditOf, convOf, customerWebhook, customerWebhookRaw, dueOf, echoWebhook, fuMessages, fuWorld, recentLocalInstant, runAt,
  scheduleOf, scheduleRow, seedRepliedConversation, stepIdOf, stepsOf, useFuHarness, type FuWorld, type RunSummary, type SeedOpts, type Seeded,
} from "../helpers/tahap6-followup";
import { BUSINESS_DISPLAY, PNG_BYTES, WABA, echoChange, envelope, historyChange, messagesChange, postWebhook, secAgo, sha256Hex, textMsg } from "../helpers/whatsapp";
import { TEST_OWNER_URL } from "../test-env";

// eslint-disable-next-line react-hooks/rules-of-hooks -- bukan hook React: pembantu hook vitest (beforeAll/afterAll/beforeEach) yang dipasang di tingkat berkas supaya berlaku untuk SEMUA describe di bawah
const { mock } = useFuHarness();

/** T = 10.00 WIB pada hari terakhir yang sudah lewat menurut jam nyata: FU-1 = 12.00 WIB (T+2j) dan FU-2 = 09.00 WIB esok hari (T+23j); keduanya di dalam jam kirim 08.00–21.30. */
const T = () => recentLocalInstant(10, 0);

type Armed = { w: FuWorld; t: Date; s: Seeded; id: string; cust: string; due1: Date; due2: Date };

/** Percakapan baru pada dunia `w` dengan jadwal aktif (pemicu pada `T()` kecuali ditimpa `o.triggerAt`). */
async function armWith(w: FuWorld, o: SeedOpts = {}): Promise<Armed> {
  const t = o.triggerAt ?? T();
  const s = await seedRepliedConversation(w, { ...o, triggerAt: t });
  expect(s.scheduleId, `seed tidak menghasilkan jadwal (alasan: ${s.scheduleReason})`).toBeTruthy();
  const id = s.scheduleId as string;
  const steps = await stepsOf(id);
  return { w, t, s, id, cust: s.customerId, due1: dueOf(steps, 1), due2: dueOf(steps, 2) };
}
const arm = async (o: SeedOpts = {}): Promise<Armed> => armWith(await fuWorld({ mockGraph: mock }), o);

/**
 * Giliran KEDUA pada percakapan yang sama (pemicu T+1 menit, balasan AI 30 detik kemudian) ⇒ jadwal baru. Untuk membuktikan bahwa peristiwa yang tidak boleh membatalkan (duplikat, history, dst.) memang
 * tidak menyentuh jadwal yang masih hidup. `last_customer_message_at` dikembalikan ke waktu pemicu giliran ini (lihat catatan di kepala berkas).
 */
async function turn2(x: Armed): Promise<Armed> {
  const t2 = addMin(x.t, 1);
  const s2 = await seedRepliedConversation(x.w, { conversationId: x.s.conversationId, triggerAt: t2 });
  expect(s2.scheduleId, `jadwal giliran kedua tidak lahir (alasan: ${s2.scheduleReason})`).toBeTruthy();
  await ownerQuery("update conversations set last_customer_message_at = $2::timestamptz where id = $1", [x.s.conversationId, t2]);
  const id = s2.scheduleId as string;
  const steps = await stepsOf(id);
  return { w: x.w, t: t2, s: s2, id, cust: x.cust, due1: dueOf(steps, 1), due2: dueOf(steps, 2) };
}

const FU_BODIES = new Set<string>([FU_TEXT_1, FU_TEXT_2]);
/** POST ke MockGraph yang membawa teks follow-up (FU-1/FU-2). Tidak menghitung POST lain (balasan admin, pengantar eskalasi, dst.). */
const fuPosts = (to?: string) => mock.sends().filter((c) => FU_BODIES.has((c.json as { text?: { body?: string } } | undefined)?.text?.body ?? "") && (to === undefined || (c.json as { to?: string }).to === to));

/**
 * Bukti pembatalan: jadwal `batal` dengan alasan persis, kedua langkah `batal` dengan alasan yang sama, audit `follow_up.cancelled` tepat satu, dan `runAt(due FU-2)` — saat KEDUA langkah sudah jatuh tempo —
 * tidak mengklaim, tidak membuat pesan follow_up, tidak mengirim POST follow-up, dan tidak menulis audit pembatalan/komit/kirim tambahan. `postsBefore` = jumlah POST sah yang sudah ada (mis. balasan admin).
 */
async function expectStopped(x: Armed, reason: string, o: { postsBefore?: number } = {}) {
  const conv = x.s.conversationId;
  const label = `jadwal ${x.id} (alasan harapan: ${reason})`;
  const row = await scheduleRow(x.id);
  expect({ status: row.status, cancel_reason: row.cancel_reason }, `${label}: status jadwal`).toEqual({ status: "batal", cancel_reason: reason });
  expect(row.canceled_at, `${label}: canceled_at terisi`).toBeInstanceOf(Date);
  expect((await stepsOf(x.id)).map((r) => [r.step, r.status, r.reason]), `${label}: kedua langkah batal dengan alasan yang sama`).toEqual([[1, "batal", reason], [2, "batal", reason]]);
  const cancelled = await auditOf("follow_up.cancelled", x.id);
  expect(cancelled, `${label}: audit follow_up.cancelled tepat satu`).toHaveLength(1);
  expect(cancelled[0], `${label}: isi audit`).toMatchObject({ result: "success", metadata: { conversationId: conv, reason, reasonBase: reason.split(":")[0], stepsCanceled: 2 } });

  const postsBefore = o.postsBefore ?? 0;
  const r = await runAt(x.due2);
  expect(r, `${label}: runAt sesudah pembatalan ${JSON.stringify(r)}`).toMatchObject({ claimed: 0, sent: 0, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
  expect(await fuMessages(conv), `${label}: tidak ada pesan follow_up`).toEqual([]);
  expect(fuPosts(), `${label}: tidak ada POST follow-up ke MockGraph`).toHaveLength(0);
  expect(mock.sends(), `${label}: jumlah POST tidak bertambah`).toHaveLength(postsBefore);
  expect(await auditOf("follow_up.cancelled", x.id), `${label}: runAt tidak menambah audit pembatalan`).toHaveLength(1);
  for (const step of [1, 2] as const) {
    const sid = await stepIdOf(x.id, step);
    expect(await auditOf("follow_up.committed", sid), `${label}: FU-${step} tidak pernah dikomit`).toHaveLength(0);
    expect(await auditOf("follow_up.sent", sid), `${label}: FU-${step} tidak pernah dikirim`).toHaveLength(0);
  }
}

/**
 * Kontras: peristiwa TIDAK membatalkan. Jadwal masih `aktif`, kedua langkah `terjadwal`, tidak ada audit pembatalan, dan `runAt(due FU-1)` benar-benar mengirim FU-1 (satu pesan bersumber `follow_up`,
 * satu POST ke MockGraph berisi teks FU-1 tim) — supaya "tidak membatalkan" tidak dapat lolos hanya karena jadwal kebetulan rusak.
 */
async function expectAlive(x: Armed, o: { postsBefore?: number } = {}) {
  const conv = x.s.conversationId;
  const row = await scheduleRow(x.id);
  expect({ status: row.status, cancel_reason: row.cancel_reason }, `jadwal ${x.id} masih aktif`).toEqual({ status: "aktif", cancel_reason: null });
  expect((await stepsOf(x.id)).map((r) => [r.step, r.status, r.reason]), "kedua langkah masih terjadwal").toEqual([[1, "terjadwal", null], [2, "terjadwal", null]]);
  expect(await auditOf("follow_up.cancelled", x.id), "tidak ada audit pembatalan").toHaveLength(0);
  const before = o.postsBefore ?? 0;
  const r = await runAt(x.due1);
  expect(r, `runAt(FU-1) ${JSON.stringify(r)}`).toMatchObject({ claimed: 1, sent: 1, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });
  const msgs = await fuMessages(conv);
  expect(msgs, "tepat satu pesan follow_up").toHaveLength(1);
  expect(msgs[0], "pesan FU-1").toMatchObject({ body: FU_TEXT_1, status: "diterima_api", idempotency_key: `fu-${await stepIdOf(x.id, 1)}`, error_category: null });
  expect(fuPosts(), "tepat satu POST follow-up").toHaveLength(1);
  expect(mock.sends(), "jumlah POST total").toHaveLength(before + 1);
}

const aiPath = (x: Armed) => `/api/v1/conversations/${x.s.conversationId}/ai`;

// ═══════════════════════════════════════════════ A. Pesan pelanggan (webhook → antrean → ingest nyata) ═══════════════════════════════════════════════
describe("@tahap-6 follow-up batal oleh peristiwa percakapan: pesan pelanggan lewat webhook NYATA (hook ingest `onCustomerMessageIngested`)", () => {
  type Kind = { label: string; row: { type: string; raw_type: string }; review: string | null; send: (x: Armed) => Promise<string> };
  const lateTs = () => String(Math.floor(Date.now() / 1000) - 3600);
  const KINDS: Kind[] = [
    { label: "teks biasa", row: { type: "text", raw_type: "text" }, review: null, send: (x) => customerWebhook(x.w, { from: x.cust, text: "Terima kasih, saya pertimbangkan dulu. (CONTOH)" }) },
    {
      label: "gambar dengan keterangan", row: { type: "image", raw_type: "image" }, review: null,
      send: (x) => {
        mock.media.set("media.fu.k1", { bytes: PNG_BYTES, mime: "image/png", sha256: sha256Hex(PNG_BYTES) });
        return customerWebhookRaw(x.w, { from: x.cust, message: { type: "image", image: { id: "media.fu.k1", mime_type: "image/png", sha256: sha256Hex(PNG_BYTES), caption: "Foto kartu peserta (CONTOH)" } } });
      },
    },
    { label: "reaksi", row: { type: "unsupported", raw_type: "reaction" }, review: null, send: (x) => customerWebhookRaw(x.w, { from: x.cust, message: { type: "reaction", reaction: { message_id: "wamid.uji.fu-ai.rujukan", emoji: "👍" } } }) },
    { label: "stiker", row: { type: "unsupported", raw_type: "sticker" }, review: null, send: (x) => customerWebhookRaw(x.w, { from: x.cust, message: { type: "sticker", sticker: { id: "stiker.fu.k1", mime_type: "image/webp", animated: false } } }) },
    {
      // Cap waktu 1 jam lalu = lebih dari 10 menit (AUTOMATION_MAX_AGE_MS): outbox TIDAK memancarkan event dan ingest menandai "perlu ditinjau" (D-26), tetapi pelanggan jelas menulis ⇒ jadwal tetap batal.
      label: "pesan TERLAMBAT tiba (cap waktu penyedia 1 jam lalu)", row: { type: "text", raw_type: "text" }, review: "pesan_terlambat",
      send: (x) => customerWebhook(x.w, { from: x.cust, text: "Maaf baru sempat membalas. (CONTOH)", ts: lateTs() }),
    },
    {
      // Tanpa field `timestamp` (pola tes Tahap 3): dasar jendela tidak diperbarui, pesan ditandai urutan_tidak_pasti — pelanggan tetap menulis ⇒ jadwal batal.
      // `timestamp: undefined` menimpa nilai bawaan helper; JSON.stringify membuang field itu sehingga payload tidak memuat cap waktu.
      label: "pesan tanpa cap waktu penyedia", row: { type: "text", raw_type: "text" }, review: "urutan_tidak_pasti",
      send: (x) => customerWebhookRaw(x.w, { from: x.cust, message: { type: "text", text: { body: "Halo, apakah masih ada tempat? (CONTOH)" }, timestamp: undefined } }),
    },
  ];

  it.each(KINDS)("pelanggan mengirim $label ⇒ jadwal batal 'pelanggan_membalas', langkah batal, satu audit, runAt(due) = 0 pesan dan 0 POST", async (k) => {
    const x = await arm();
    const wamid = await k.send(x);
    expect(await q("select direction, source, type, raw_type, is_history from messages where provider_message_id = $1", [wamid]), "pesan tercatat lewat ingest (bukan dikarantina)")
      .toEqual([{ direction: "masuk", source: "pelanggan", is_history: false, ...k.row }]);
    expect((await convOf(x.s.conversationId)).review_flag, "penanda tinjau ingest tidak menimpa alasan batal").toBe(k.review);
    await expectStopped(x, "pelanggan_membalas");
    expect(await auditHasNoChatText(["Terima kasih, saya pertimbangkan", "Maaf baru sempat", "Halo, apakah masih ada tempat", FU_TEXT_1, FU_TEXT_2, x.cust])).toBe(true);
  });

  it("history lalu pesan LANGSUNG bernomor sama (klasifikasi ulang history→langsung): history saja tidak membatalkan; reklasifikasi membatalkan 'pelanggan_membalas'", async () => {
    const x = await arm();
    const hid = `wamid.uji.fu-reklas.${randomUUID().slice(0, 8)}`;
    const hist = envelope([historyChange([{ id: x.cust, messages: [{ from: x.cust, id: hid, timestamp: secAgo(30), type: "text", text: { body: "Riwayat yang sama. (CONTOH)" }, history_context: { status: "READ" } }] }], { phase: 0, chunk_order: 1, progress: 10 }, PHONE_ADM)], WABA);
    expect((await postWebhook(hist)).status).toBe(200);
    await drain();
    expect(await q("select source, is_history from messages where provider_message_id = $1", [hid]), "history tercatat sebagai history").toEqual([{ source: "history", is_history: true }]);
    expect((await scheduleRow(x.id)).status, "history saja TIDAK membatalkan").toBe("aktif");
    expect(await auditOf("follow_up.cancelled", x.id)).toHaveLength(0);

    await customerWebhook(x.w, { from: x.cust, id: hid, text: "Riwayat yang sama. (CONTOH)", ts: secAgo(30) });
    expect(await q("select source, is_history from messages where provider_message_id = $1", [hid]), "diklasifikasi ulang menjadi pesan langsung").toEqual([{ source: "pelanggan", is_history: false }]);
    await expectStopped(x, "pelanggan_membalas");
  });
});

// ═══════════════════════════════════════════════ B. Admin membalas dari inbox (API nyata) ═══════════════════════════════════════════════
describe("@tahap-6 follow-up batal oleh peristiwa percakapan: admin membalas dari inbox (hook di transaksi balasan, SEBELUM setAiState)", () => {
  it("admin membalas TEKS ⇒ 'admin_membalas' (BUKAN 'ai_off:admin_membalas'); balasan admin terkirim sekali; AI Off 'admin_membalas'; runAt(due) = 0 pesan follow_up", async () => {
    const x = await arm();
    const a = await x.w.login(x.w.adminA);
    const r = await reply(a, x.s.conversationId, { text: "Halo, ini admin yang membalas. (CONTOH)" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(mock.sends(), "hanya balasan admin yang terkirim").toHaveLength(1);
    expect(await convOf(x.s.conversationId)).toMatchObject({ ai_status: "off", ai_off_reason: "admin_membalas" });
    await expectStopped(x, "admin_membalas", { postsBefore: 1 });
    expect(await auditHasNoChatText(["Halo, ini admin yang membalas", FU_TEXT_1, FU_TEXT_2])).toBe(true);
  });

  it("admin membalas MEDIA (gambar) ⇒ 'admin_membalas'; berkas terunggah sekali dan satu POST gambar; runAt(due) = 0 pesan follow_up", async () => {
    const x = await arm();
    const a = await x.w.login(x.w.adminA);
    const r = await reply(a, x.s.conversationId, { kind: "image", file: { bytes: PNG_BYTES, mime: "image/png", name: "brosur.png" } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(mock.uploaded, "satu berkas terunggah").toHaveLength(1);
    expect(mock.sends().map((s) => (s.json as { type: string }).type), "satu POST bertipe gambar").toEqual(["image"]);
    await expectStopped(x, "admin_membalas", { postsBefore: 1 });
  });

  it("admin mengirim TEMPLATE (sendTemplateToConversation lewat API; flag template_whatsapp + koneksi terverifikasi) ⇒ 'admin_membalas'; runAt(due) = 0 pesan follow_up", async () => {
    const x = await arm();
    await enableTemplates(); // flag `template_whatsapp` TERPISAH dari `follow_up` (PR A): dinyalakan hanya untuk pengiriman manual ini
    const role = await makeRole("Operator Template (uji pembatalan)", grants([...TPL_PERMS], [x.w.chA.id]));
    await assignRole(x.w.adminA.id, role.id);
    const tpl = await seedTemplate({ name: "contoh_terima_kasih", components: C_STATIS });
    const a = await x.w.login(x.w.adminA);
    const r = await sendTpl(a, x.s.conversationId, { templateId: tpl });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: "diterima_api", templateName: "contoh_terima_kasih" });
    expect(mock.sends(), "hanya template admin yang terkirim").toHaveLength(1);
    expect((mock.sends()[0]!.json as { type: string }).type).toBe("template");
    expect(await convOf(x.s.conversationId)).toMatchObject({ ai_status: "off", ai_off_reason: "admin_membalas" });
    await expectStopped(x, "admin_membalas", { postsBefore: 1 });
  });
});

// ═══════════════════════════════════════════════ C. Echo dari WhatsApp Business App ═══════════════════════════════════════════════
describe("@tahap-6 follow-up batal oleh peristiwa percakapan: echo dari HP (D-05)", () => {
  it("echo BARU (webhook echo nyata) ⇒ 'echo_hp' (BUKAN 'ai_off:balasan_dari_hp'); AI Off 'balasan_dari_hp' tetap terjadi (D-05); runAt(due) = 0 pesan follow_up", async () => {
    const x = await arm();
    const id = await echoWebhook(x.w, { to: x.cust });
    expect(await q("select direction, source from messages where provider_message_id = $1", [id]), "echo tercatat sebagai pesan keluar WhatsApp Business App").toEqual([{ direction: "keluar", source: "whatsapp_business_app" }]);
    expect(await convOf(x.s.conversationId)).toMatchObject({ ai_status: "off", ai_off_reason: "balasan_dari_hp" });
    const ai = await auditOf("conversation.ai_changed", x.s.conversationId);
    expect(ai, "hook tidak menggantikan perpindahan status AI D-05").toHaveLength(1);
    expect(ai[0]!.metadata).toMatchObject({ from: "aktif", to: "off", reason: "balasan_dari_hp" });
    await expectStopped(x, "echo_hp");
  });

  it("echo BARU ketika AI sudah Off lewat SQL langsung (keadaan buatan: jadwal masih aktif): tetap 'echo_hp'; AI Off semula tidak diubah", async () => {
    const x = await arm();
    await ownerQuery("update conversations set ai_status = 'off', ai_off_reason = 'manual', ai_version = ai_version + 1 where id = $1", [x.s.conversationId]);
    expect((await scheduleRow(x.id)).status, "SQL langsung tidak melewati hook").toBe("aktif");
    await echoWebhook(x.w, { to: x.cust });
    expect(await convOf(x.s.conversationId)).toMatchObject({ ai_status: "off", ai_off_reason: "manual" });
    await expectStopped(x, "echo_hp");
  });
});

// ═══════════════════════════════════════════════ D. Status AI ═══════════════════════════════════════════════
describe("@tahap-6 follow-up batal oleh peristiwa percakapan: perubahan status AI (hook di setAiState, di transaksi yang sama)", () => {
  const AI_OFF = [["ambil_alih", "admin_mengambil_alih"], ["matikan", "manual"], ["eskalasi", "eskalasi"], ["kill_switch", "kill_switch"]] as const;
  it.each(AI_OFF)("AI Off oleh admin (aksi '%s') ⇒ 'ai_off:%s'; AI Off dengan alasan yang sama; runAt(due) = 0 pesan follow_up", async (action, why) => {
    const x = await arm();
    const a = await x.w.login(x.w.adminA);
    const r = await a.post(aiPath(x), { action });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ changed: true });
    expect(await convOf(x.s.conversationId)).toMatchObject({ ai_status: "off", ai_off_reason: why, ai_version: 1 });
    await expectStopped(x, `ai_off:${why}`);
  });

  it("AI dimatikan lalu DIHIDUPKAN KEMBALI: alasan batal pertama dipertahankan (satu audit), jadwal lama tidak hidup lagi (runAt = 0 pesan); HANYA jadwal baru dari balasan AI berikutnya yang terkirim", async () => {
    const x = await arm();
    const conv = x.s.conversationId;
    const a = await x.w.login(x.w.adminA);
    expect((await a.post(aiPath(x), { action: "ambil_alih" })).status).toBe(200);
    expect((await a.post(aiPath(x), { action: "aktifkan" })).status).toBe(200);
    expect(await convOf(conv)).toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 2 });
    await expectStopped(x, "ai_off:admin_mengambil_alih"); // 'aktifkan' tidak menimpa alasan dan tidak menulis audit pembatalan kedua; runAt(due2) = 0 pesan

    // balasan AI berikutnya ⇒ jadwal BARU (ai_version = 2) yang hidup; jadwal lama tetap batal
    const x2 = await turn2(x);
    expect(await scheduleOf(conv)).toEqual([{ id: x2.id, status: "aktif", cancelReason: null }, { id: x.id, status: "batal", cancelReason: "ai_off:admin_mengambil_alih" }]);
    await expectAlive(x2);
    expect((await stepsOf(x.id)).map((r) => r.status), "langkah jadwal lama tidak tersentuh").toEqual(["batal", "batal"]);
  });

  it("AI Off yang dilewatkan hook (SQL langsung; keadaan buatan) lalu 'aktifkan' lewat API ⇒ alasan persis 'ai_berubah'", async () => {
    const x = await arm();
    await ownerQuery("update conversations set ai_status = 'off', ai_off_reason = 'manual', ai_version = ai_version + 1 where id = $1", [x.s.conversationId]);
    expect((await scheduleRow(x.id)).status, "SQL langsung tidak melewati hook").toBe("aktif");
    const a = await x.w.login(x.w.adminA);
    const r = await a.post(aiPath(x), { action: "aktifkan" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ changed: true });
    expect(await convOf(x.s.conversationId)).toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 2 });
    await expectStopped(x, "ai_berubah");
  });
});

// ═══════════════════════════════════════════════ E. Pengalihan tim ═══════════════════════════════════════════════
describe("@tahap-6 follow-up batal oleh peristiwa percakapan: tim pemegang berubah (D-60)", () => {
  it("assignConversation mengganti tim (teamA → teamK yang terhubung ke channel) ⇒ 'dialihkan_tim'; teks tim BARU (siap) TIDAK dikirim atas jadwal lama; runAt(due) = 0 pesan", async () => {
    const x = await arm();
    await ownerQuery("insert into team_channels(team_id, channel_id) values($1,$2)", [x.w.teamK, x.w.chA.id]); // assign hanya ke tim yang terhubung ke channel
    const a = await x.w.login(x.w.adminA);
    const r = await a.post(`/api/v1/conversations/${x.s.conversationId}/assign`, { teamId: x.w.teamK, expectedVersion: 0 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await convOf(x.s.conversationId)).team_id).toBe(x.w.teamK);
    await expectStopped(x, "dialihkan_tim");
  });

  it("assignConversation melepas tim (teamId null = tanpa tim) ⇒ 'dialihkan_tim'", async () => {
    const x = await arm();
    const a = await x.w.login(x.w.adminA);
    const r = await a.post(`/api/v1/conversations/${x.s.conversationId}/assign`, { teamId: null, expectedVersion: 0 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await convOf(x.s.conversationId)).team_id).toBeNull();
    await expectStopped(x, "dialihkan_tim");
  });

  it("transferConversation ke tim lain (D-22) ⇒ 'dialihkan_tim'; percakapan kini milik tim tujuan yang siap, tetapi jadwal lama tidak mengirim apa pun", async () => {
    const x = await arm();
    const a = await x.w.login(x.w.adminA);
    const r = await a.post(`/api/v1/conversations/${x.s.conversationId}/transfer`, { teamId: x.w.teamK, expectedVersion: 0 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await convOf(x.s.conversationId)).team_id).toBe(x.w.teamK);
    await expectStopped(x, "dialihkan_tim");
  });

  it("routing eskalasi nyata (escalateFromJob memindah ke teamK): jadwal batal; alasan tercatat 'ai_off:eskalasi' karena AI Off lebih dulu daripada routing (hook 'dialihkan_tim' di escalation.ts = lapis pengaman); tim berpindah; 0 pesan follow_up", async () => {
    const x = await arm();
    const conv = x.s.conversationId;
    const [job] = await q(
      "insert into automation_jobs(kind, conversation_id, channel_id, trigger_message_id, ai_version) values('ai_reply',$1,$2,$3,0) returning id, conversation_id, channel_id, ai_version, feature, kind, payload",
      [conv, x.w.chA.id, x.s.triggerMessageId]);
    const res = await escalateFromJob({
      job: { id: job.id, conversationId: job.conversation_id, channelId: job.channel_id, aiVersion: job.ai_version, feature: job.feature, kind: job.kind, payload: job.payload } as never,
      config: { eskalasi: [{ alasan: "default" as const, timId: x.w.teamK }] },
      reason: "default", trigger: "uji-pembatalan-follow-up",
    });
    expect(res.outcome, JSON.stringify(res)).toBe("dieskalasi");
    expect(await convOf(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi", team_id: x.w.teamK });
    expect(await q("select routed, team_id from ai_escalations where conversation_id = $1", [conv])).toEqual([{ routed: true, team_id: x.w.teamK }]);
    await expectStopped(x, "ai_off:eskalasi", { postsBefore: mock.sends().length }); // pesan pengantar eskalasi (bila terkirim) bukan follow-up; hanya POST follow-up yang dihitung nol
  });
});

// ═══════════════════════════════════════════════ F. Penanda "perlu ditinjau" ═══════════════════════════════════════════════
describe("@tahap-6 follow-up batal oleh peristiwa percakapan: penanda 'perlu ditinjau' (markConversationForReview)", () => {
  it("tanda BENAR-BENAR ditulis (mengembalikan true) ⇒ 'perlu_ditinjau'; pemanggilan kedua (tanda sudah ada, false) tidak menulis audit kedua; runAt(due) = 0 pesan", async () => {
    const x = await arm();
    const conv = x.s.conversationId;
    expect(await markConversationForReview(getDb(), conv, REVIEW_REASON.pesanTerlambat)).toBe(true);
    expect((await convOf(conv)).review_flag).toBe("pesan_terlambat");
    await expectStopped(x, "perlu_ditinjau");
    expect(await markConversationForReview(getDb(), conv, REVIEW_REASON.kirimGagal), "tanda yang sudah ada tidak ditimpa").toBe(false);
    expect((await convOf(conv)).review_flag).toBe("pesan_terlambat");
    expect(await auditOf("follow_up.cancelled", x.id), "tidak ada pembatalan ulang").toHaveLength(1);
  });

  it.each([
    { label: "tanda lain sudah ada (SQL langsung)", prepare: "update conversations set review_flag = 'pesan_terlambat' where id = $1", flag: "pesan_terlambat" },
    { label: "AI sudah Off (SQL langsung; tanda hanya untuk AI Aktif)", prepare: "update conversations set ai_status = 'off', ai_off_reason = 'manual', ai_version = ai_version + 1 where id = $1", flag: null },
  ])("tanda TIDAK ditulis ($label) ⇒ markConversationForReview false dan jadwal TIDAK dibatalkan oleh hook ini", async ({ prepare, flag }) => {
    const x = await arm();
    const conv = x.s.conversationId;
    await ownerQuery(prepare, [conv]);
    expect(await markConversationForReview(getDb(), conv, REVIEW_REASON.kirimGagal)).toBe(false);
    expect((await convOf(conv)).review_flag, "tanda tidak ditimpa/ditulis").toBe(flag);
    const row = await scheduleRow(x.id);
    expect({ status: row.status, cancel_reason: row.cancel_reason }, "jadwal tidak disentuh hook").toEqual({ status: "aktif", cancel_reason: null });
    expect(await auditOf("follow_up.cancelled", x.id)).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════ G. Kontras: TIDAK membatalkan ═══════════════════════════════════════════════
describe("@tahap-6 follow-up TIDAK batal oleh peristiwa yang bukan balasan/pemicu (kontras): jadwal tetap hidup dan FU-1 terkirim sekali", () => {
  it("catatan internal admin (bukan pesan ke pelanggan) ⇒ jadwal tetap aktif; FU-1 terkirim", async () => {
    const x = await arm();
    const a = await x.w.login(x.w.adminA);
    const r = await a.post(`/api/v1/conversations/${x.s.conversationId}/notes`, { body: "Catatan internal tim. (CONTOH)" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(mock.sends()).toHaveLength(0);
    await expectAlive(x);
  });

  it("mengganti PIC saja (assigneeId, tim tetap) ⇒ jadwal tetap aktif; FU-1 terkirim dengan teks tim yang sama", async () => {
    const x = await arm();
    const a = await x.w.login(x.w.adminA);
    const r = await a.post(`/api/v1/conversations/${x.s.conversationId}/assign`, { assigneeId: x.w.adminA2.id, expectedVersion: 0 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await convOf(x.s.conversationId)).toMatchObject({ team_id: x.w.teamA });
    await expectAlive(x);
  });

  it("'aktifkan' AI ketika sudah Aktif (perubahan idempoten, changed=false) ⇒ jadwal tetap aktif; AI dan versinya tidak berubah", async () => {
    const x = await arm();
    const a = await x.w.login(x.w.adminA);
    const r = await a.post(aiPath(x), { action: "aktifkan" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ changed: false });
    expect(await convOf(x.s.conversationId)).toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 0 });
    await expectAlive(x);
  });

  it("pesan pelanggan DUPLIKAT (webhook bernomor sama dikirim ulang) ⇒ pesan pertama membatalkan jadwal 1 (satu audit); duplikatnya TIDAK menyentuh jadwal 2 yang hidup", async () => {
    const x = await arm();
    const wamid = await customerWebhook(x.w, { from: x.cust, text: "Terima kasih, saya pertimbangkan dulu. (CONTOH)", at: addMin(x.t, 0.75) }); // received_at = T+45 detik: sebelum pemicu giliran kedua
    await expectStopped(x, "pelanggan_membalas");
    const x2 = await turn2(x);
    expect((await scheduleRow(x2.id)).status, "jadwal giliran kedua aktif sebelum duplikat tiba").toBe("aktif");

    await customerWebhook(x.w, { from: x.cust, id: wamid, text: "Terima kasih, saya pertimbangkan dulu. (CONTOH)" }); // duplikat persis: tidak ada efek samping
    expect(await q("select count(*)::int n from messages where provider_message_id = $1", [wamid]), "tetap satu baris pesan").toEqual([{ n: 1 }]);
    expect(await auditOf("follow_up.cancelled", x.id), "audit jadwal 1 tetap satu").toHaveLength(1);
    expect(await auditOf("follow_up.cancelled", x2.id), "duplikat tidak membatalkan jadwal 2").toHaveLength(0);
    await expectAlive(x2);
  });

  it.each(["system", "request_welcome"] as const)("pemberitahuan platform '%s' (D-57; bukan kiriman pelanggan) ⇒ tercatat tetapi TIDAK membatalkan dan tidak memajukan jendela layanan; FU-1 terkirim", async (rawType) => {
    const x = await arm();
    // hanya `type` yang dibaca kode (ASUMSI ADR-0038: bentuk lain belum terdokumentasi di repo)
    const wamid = await customerWebhookRaw(x.w, { from: x.cust, message: { type: rawType } });
    expect(await q("select raw_type, type, unread_eligible from messages where provider_message_id = $1", [wamid]), "pemberitahuan tercatat apa adanya").toEqual([{ raw_type: rawType, type: "unsupported", unread_eligible: false }]);
    expect((await convOf(x.s.conversationId)).last_customer_message_at?.getTime(), "jendela layanan tidak berubah").toBe(x.t.getTime());
    await expectAlive(x);
  });

  it("echo DUPLIKAT (wamid sama dikirim ulang) ⇒ echo pertama membatalkan jadwal 1 ('echo_hp'); duplikatnya TIDAK menyentuh jadwal 2 yang hidup", async () => {
    const x = await arm();
    const id = await echoWebhook(x.w, { to: x.cust });
    await ownerQuery("update messages set received_at = $2::timestamptz where provider_message_id = $1", [id, addMin(x.t, 0.75)]); // sebelum balasan AI giliran kedua (agar jadwal 2 dapat lahir)
    const a = await x.w.login(x.w.adminA);
    expect((await a.post(aiPath(x), { action: "aktifkan" })).status, "AI Off oleh echo diaktifkan kembali").toBe(200);
    await expectStopped(x, "echo_hp");
    const x2 = await turn2(x);
    expect((await scheduleRow(x2.id)).status).toBe("aktif");

    await echoWebhook(x.w, { to: x.cust, id }); // duplikat persis
    expect(await q("select count(*)::int n from messages where provider_message_id = $1", [id]), "tetap satu baris echo").toEqual([{ n: 1 }]);
    expect(await auditOf("follow_up.cancelled", x2.id), "duplikat tidak membatalkan jadwal 2").toHaveLength(0);
    expect(await convOf(x.s.conversationId), "echo duplikat tidak mematikan AI lagi").toMatchObject({ ai_status: "aktif" });
    await expectAlive(x2);
  });

  it("history MASUK (kontrak inti #3) ⇒ tercatat sebagai history; TIDAK membatalkan, TIDAK membuat jadwal baru, TIDAK memajukan jendela; FU-1 terkirim", async () => {
    const x = await arm();
    const conv = x.s.conversationId;
    const hid = `wamid.uji.fu-history.${randomUUID().slice(0, 8)}`;
    const hist = envelope([historyChange([{ id: x.cust, messages: [{ from: x.cust, id: hid, timestamp: secAgo(30), type: "text", text: { body: "Riwayat lama. (CONTOH)" }, history_context: { status: "READ" } }] }], { phase: 0, chunk_order: 1, progress: 10 }, PHONE_ADM)], WABA);
    expect((await postWebhook(hist)).status).toBe(200);
    await drain();
    expect(await q("select source, is_history, direction from messages where provider_message_id = $1", [hid]), "history tercatat").toEqual([{ source: "history", is_history: true, direction: "masuk" }]);
    expect(await scheduleOf(conv), "tidak ada jadwal baru").toEqual([{ id: x.id, status: "aktif", cancelReason: null }]);
    expect((await convOf(conv)).last_customer_message_at?.getTime(), "history tidak memajukan jendela").toBe(x.t.getTime());
    await expectAlive(x);
  });

  it("tanpa jadwal aktif (flag follow_up mati): pesan pelanggan dan echo tidak menulis apa pun milik follow-up (0 audit, 0 jadwal/langkah/kendali); perilaku Tahap 1–5 tetap (pesan tercatat, AI Off oleh echo)", async () => {
    const w = await fuWorld({ mockGraph: mock, flag: false });
    const s = await seedRepliedConversation(w, { triggerAt: T() });
    expect(s, "flag mati ⇒ tanpa jadwal").toMatchObject({ scheduleId: null, scheduleReason: "flag_mati" });
    const wamid = await customerWebhook(w, { from: s.customerId, text: "Halo lagi. (CONTOH)" });
    const echo = await echoWebhook(w, { to: s.customerId });
    const conv = s.conversationId;
    expect(await q("select count(*)::int n from messages where provider_message_id = any($1::text[])", [[wamid, echo]]), "kedua pesan tercatat").toEqual([{ n: 2 }]);
    expect(await convOf(conv)).toMatchObject({ ai_status: "off", ai_off_reason: "balasan_dari_hp" });
    expect(await q("select count(*)::int n from audit_log where starts_with(action, 'follow_up') and (object_id = $1 or metadata->>'conversationId' = $1)", [conv]), "tanpa audit follow-up untuk percakapan ini").toEqual([{ n: 0 }]);
    for (const table of ["follow_up_schedules", "follow_up_steps", "follow_up_chat_controls"]) {
      expect(await q(`select count(*)::int n from ${table}`), `${table} kosong`).toEqual([{ n: 0 }]);
    }
  });
});

// ═══════════════════════════════════════════════ H. Konkurensi: pelanggan/echo serentak dengan titik komit runner ═══════════════════════════════════════════════
describe("@tahap-6 follow-up: peristiwa percakapan SERENTAK dengan titik komit runner (kunci baris percakapan; tanpa deadlock)", () => {
  /** Memegang kunci baris percakapan (koneksi pemilik) sehingga dua pihak yang kemudian menunggunya antre sesuai urutan kedatangan. */
  async function hold(conversationId: string) {
    const c = new PgClient({ connectionString: TEST_OWNER_URL });
    await c.connect();
    await c.query("BEGIN");
    await c.query("SELECT id FROM conversations WHERE id = $1 FOR UPDATE", [conversationId]);
    let done = false;
    return {
      release: async () => { if (done) return; done = true; try { await c.query("COMMIT"); } finally { await c.end(); } },
      abandon: async () => { if (done) return; done = true; await c.end().catch(() => undefined); }, // koneksi putus ⇒ transaksi dibatalkan ⇒ kunci lepas (pembersihan bila tes gagal di tengah)
    };
  }
  async function waitUntil(pred: () => Promise<boolean>, what: string, ms = 8000) {
    const end = Date.now() + ms;
    while (!(await pred())) { if (Date.now() > end) throw new Error(`waitUntil: batas waktu (${what})`); await new Promise((r) => setTimeout(r, 20)); }
  }
  /**
   * Sesi yang sedang menunggu kunci baris (dibaca dari `pg_locks`, terlihat oleh semua peran; `pg_stat_activity.query` TIDAK dapat dipakai karena sesi aplikasi tampil "<insufficient privilege>" bagi pemilik).
   * Penunggu pertama menunggu transaksi pemegang (`transactionid`), penunggu kedua antre pada kunci tuple milik penunggu pertama (`tuple`); satu sesi menunggu paling banyak satu kunci, jadi `count(distinct pid)`
   * = jumlah penunggu. Pola yang sama dengan tes kirim template (PR A); tidak ada kunci lain yang boleh menunggu pada uji ini.
   */
  const waitWaiters = (n: number) => waitUntil(
    async () => Number((await q("select count(distinct pid)::int n from pg_locks where not granted and locktype in ('transactionid', 'tuple')"))[0].n) >= n, `${n} sesi menunggu kunci percakapan`);

  /** Menyimpan event webhook TANPA memprosesnya (WORKER_INLINE=false ⇒ tidak ada pemicu otomatis); pemrosesan dijalankan eksplisit oleh `orderedRace`. */
  async function storeCustomerEvent(x: Armed): Promise<void> {
    const id = `wamid.uji.fu-balap.${randomUUID().slice(0, 10)}`;
    const r = await postWebhook(envelope([messagesChange({ phoneId: PHONE_ADM, messages: [textMsg(id, x.cust, "Balasan pelanggan saat komit. (CONTOH)", secAgo(5))], contacts: [{ wa_id: x.cust, profile: { name: "Peserta Uji" } }] })], WABA));
    expect(r.status, `webhook ditolak: ${r.text}`).toBe(200);
  }
  async function storeEchoEvent(x: Armed): Promise<void> {
    const id = `wamid.uji.fu-balap-echo.${randomUUID().slice(0, 10)}`;
    const r = await postWebhook(envelope([echoChange([{ from: BUSINESS_DISPLAY, to: x.cust, id, timestamp: secAgo(5), type: "text", text: { body: "Balasan dari HP saat komit. (CONTOH)" } }], PHONE_ADM)], WABA));
    expect(r.status, `webhook echo ditolak: ${r.text}`).toBe(200);
  }

  /**
   * Hasil akhir yang SAH untuk urutan komit mana pun: jadwal batal oleh peristiwa itu; paling banyak SATU pesan follow_up (FU-1; FU-2 tidak pernah); setiap pesan berstatus diterima_api
   * (satu POST) atau `gagal` dengan kategori = alasan batal (pemeriksaan ulang tepat sebelum kirim; 0 POST); jumlah POST follow-up = jumlah pesan diterima; langkah 1 `selesai`/`batal` sesuai; langkah 2 `batal`;
   * tidak ada tanda "perlu ditinjau" (batal oleh peristiwa bukan kegagalan kirim); audit pembatalan jadwal tepat satu.
   */
  async function expectRaceConsistent(x: Armed, reason: "pelanggan_membalas" | "echo_hp", label: string) {
    const conv = x.s.conversationId;
    const sched = await scheduleRow(x.id);
    expect({ status: sched.status, cancel_reason: sched.cancel_reason }, `${label}: jadwal`).toEqual({ status: "batal", cancel_reason: reason });
    const steps = await stepsOf(x.id);
    const msgs = await fuMessages(conv);
    expect(msgs.length, `${label}: jumlah pesan follow_up`).toBeLessThanOrEqual(1);
    const step1 = await stepIdOf(x.id, 1);
    for (const m of msgs) expect(m.idempotency_key, `${label}: kunci idempotensi`).toBe(`fu-${step1}`);
    const accepted = msgs.filter((m) => m.status === "diterima_api");
    for (const m of msgs.filter((m2) => m2.status !== "diterima_api")) expect(m, `${label}: pesan yang dibatalkan di preSend`).toMatchObject({ status: "gagal", error_category: reason });
    expect(fuPosts(x.cust).length, `${label}: jumlah POST follow-up ke pelanggan ini = pesan diterima (mock tidak di-reset antarputaran)`).toBe(accepted.length);
    expect(steps[1], `${label}: FU-2 tidak pernah dikirim`).toMatchObject({ step: 2, status: "batal", reason });
    expect(steps[0], `${label}: FU-1`).toMatchObject(accepted.length === 1 ? { step: 1, status: "selesai", reason: null } : { step: 1, status: "batal", reason });
    expect((await convOf(conv)).review_flag, `${label}: tanpa tanda perlu ditinjau`).toBeNull();
    expect(await auditOf("follow_up.cancelled", x.id), `${label}: audit pembatalan jadwal tepat satu`).toHaveLength(1);
  }

  /**
   * Urutan komit DIPAKSA: satu koneksi memegang kunci baris percakapan; pihak pertama dan kedua dimulai satu per satu dan ditunggu sampai MENGANTRE di kunci itu; kunci dilepas ⇒ yang antre lebih dulu
   * mendapat kunci lebih dulu. `first = "ingest"` ⇒ pesan pelanggan/echo ter-commit SEBELUM titik komit runner; `first = "runner"` ⇒ titik komit runner lebih dulu.
   */
  async function orderedRace(x: Armed, kind: "pelanggan" | "echo", first: "ingest" | "runner") {
    const holder = await hold(x.s.conversationId);
    let runP: Promise<RunSummary> | null = null;
    let ingP: Promise<unknown> | null = null;
    try {
      await (kind === "pelanggan" ? storeCustomerEvent(x) : storeEchoEvent(x));
      // `.catch` pada salinan mencegah peringatan penolakan tak tertangani selagi menunggu; `await runP`/`await ingP` di bawah tetap melempar bila benar-benar gagal
      if (first === "runner") {
        runP = runAt(x.due1, { drainInbound: false }); // urutan komit DIPAKSA: runner tidak boleh meng-ingest event yang sengaja ditahan
        runP.catch(() => undefined);
        await waitWaiters(1);
        ingP = processInboundBatch({ limit: 50 });
        ingP.catch(() => undefined);
        await waitWaiters(2);
      } else {
        ingP = processInboundBatch({ limit: 50 });
        ingP.catch(() => undefined);
        await waitWaiters(1);
        runP = runAt(x.due1, { drainInbound: false }); // urutan komit DIPAKSA: runner tidak boleh meng-ingest event yang sengaja ditahan
        runP.catch(() => undefined);
        await waitWaiters(2);
      }
      await holder.release();
      const summary = await runP;
      await ingP;
      await drain();
      return summary;
    } finally {
      await holder.abandon();
      await Promise.allSettled([runP, ingP]);
    }
  }

  const ORDERED = [
    { kind: "pelanggan", first: "ingest", reason: "pelanggan_membalas" },
    { kind: "pelanggan", first: "runner", reason: "pelanggan_membalas" },
    { kind: "echo", first: "ingest", reason: "echo_hp" },
    { kind: "echo", first: "runner", reason: "echo_hp" },
  ] as const;
  it.each(ORDERED)("urutan komit dipaksa: $kind masuk, yang ter-commit lebih dulu = $first ⇒ tanpa deadlock; ingest lebih dulu = 0 pesan follow_up; runner lebih dulu ⇒ paling banyak satu FU-1 dan FU-2 batal", async ({ kind, first, reason }) => {
    const x = await arm();
    const summary = await orderedRace(x, kind, first);
    expect(summary.claimed, `langkah sempat diklaim sebelum menunggu kunci: ${JSON.stringify(summary)}`).toBe(1);
    expect(summary.failed + summary.uncertain, `tidak ada kegagalan/ketidakpastian: ${JSON.stringify(summary)}`).toBe(0);
    await expectRaceConsistent(x, reason, `${kind}/${first}`);
    const msgs = await fuMessages(x.s.conversationId);
    if (first === "ingest") {
      // pesan pelanggan/echo ter-commit LEBIH DULU ⇒ titik komit menemukan jadwal sudah batal ('hilang': 0 baris ditulis) ⇒ tidak ada pesan, tidak ada POST
      expect(msgs, "ingest lebih dulu: 0 pesan follow_up").toEqual([]);
      expect(fuPosts(x.cust), "ingest lebih dulu: 0 POST follow-up").toHaveLength(0);
      expect(summary, "ingest lebih dulu: langkah hilang, bukan terkirim").toMatchObject({ sent: 0, skipped: 0, canceled: 0 });
      expect((await stepsOf(x.id))[0], "FU-1 dibatalkan oleh hook").toMatchObject({ step: 1, status: "batal", reason });
    } else {
      // runner lebih dulu ⇒ titik komit mencatat FU-1 (tidak ada pesan pelanggan ter-commit saat itu); sesudahnya pesan pelanggan/echo membatalkan sisanya
      expect(msgs, "runner lebih dulu: tepat satu pesan FU-1 tercatat").toHaveLength(1);
    }
  }, 90_000);

  it("balapan bebas (tanpa urutan paksaan): 6 putaran runAt(due FU-1) serentak dengan webhook pesan pelanggan ⇒ tanpa deadlock/galat; setiap putaran berakhir pada hasil yang sah", async () => {
    const w = await fuWorld({ mockGraph: mock });
    for (let i = 0; i < 6; i++) {
      const x = await armWith(w);
      const [summary] = await Promise.all([runAt(x.due1), customerWebhook(w, { from: x.cust, text: `Balasan pelanggan putaran ${i}. (CONTOH)` })]); // customerWebhook memastikan antrean event bersih (tanpa event gagal)
      expect(summary.failed + summary.uncertain, `putaran ${i}: ${JSON.stringify(summary)}`).toBe(0);
      await expectRaceConsistent(x, "pelanggan_membalas", `putaran ${i}`);
    }
  }, 120_000);

  it("balapan bebas: 4 putaran runAt(due FU-1) serentak dengan webhook ECHO ⇒ tanpa deadlock/galat; setiap putaran berakhir pada hasil yang sah ('echo_hp')", async () => {
    const w = await fuWorld({ mockGraph: mock });
    for (let i = 0; i < 4; i++) {
      const x = await armWith(w);
      const [summary] = await Promise.all([runAt(x.due1), echoWebhook(w, { to: x.cust })]);
      expect(summary.failed + summary.uncertain, `putaran ${i}: ${JSON.stringify(summary)}`).toBe(0);
      await expectRaceConsistent(x, "echo_hp", `putaran ${i}`);
    }
  }, 120_000);
});
