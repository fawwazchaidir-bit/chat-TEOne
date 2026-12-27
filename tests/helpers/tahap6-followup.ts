/**
 * Helper uji follow-up otomatis FU-1/FU-2 — Tahap 6 PR B1 (ADR-0046, ADR-0047). Dirancang untuk uji SIMULASI: database nyata + MockGraph lokal (tests/helpers/mock-graph.ts).
 * Helper ini TIDAK membuktikan apa pun tentang Meta nyata; hasil eksekusi tes yang memakainya dicatat di PR/laporan Tahap 6, bukan di sini.
 * Semua data SINTETIS dan bertanda CONTOH; nomor pelanggan memakai konstanta `1555…` (tanpa nomor berbentuk Indonesia); tanpa data pelanggan sungguhan.
 *
 * ══════════════════════════ PRINSIP SIMULASI WAKTU (WAJIB DIPAHAMI SEBELUM MENULIS TES) ══════════════════════════
 * Logika penjadwal/runner menerima `now` sebagai PARAMETER (`runAt(now)` → `runDueFollowUps({ now })`), jadi tes dapat "melompat" ke T+2 jam atau T+23 jam tanpa menunggu. TETAPI tiga jenis
 * pembanding memakai jam DATABASE (jam nyata), dan satu jalur memakai jam proses NYATA:
 *   • `follow_up_schedules.created_at`, `messages.received_at` (bawaan kolom), `kill_switches.engaged_at` (bawaan kolom) = jam database. Pembanding "pesan sesudah jadwal" dan "kill switch pernah
 *     menyala sejak jadwal dibuat" membandingkan kolom-kolom ini. Karena itu helper ini (a) menyisipkan SETIAP pesan uji dengan `received_at`/`provider_ts` EKSPLISIT (waktu simulasi), dan
 *     (b) sesudah jadwal dibuat, mengatur `follow_up_schedules.created_at` = waktu simulasi pembuatan (`scheduleNow`, UPDATE lewat koneksi pemilik). Pesan yang dibuat OLEH runner (pesan follow_up)
 *     memakai `received_at` jam database (nyata); itu tidak masalah karena pembanding hanya menghitung sumber `te_one`/`whatsapp_business_app`/`ai` dan pelanggan.
 *   • `executeSend` (pengiriman nyata ke MockGraph) memeriksa jendela layanan 24 jam dengan jam NYATA (`evaluateWindow(last_customer_message_at)`; juga menolak `last_customer_message_at` yang lebih
 *     dari 5 menit di depan jam nyata). Maka pesan pelanggan pemicu (T) HARUS berada dalam 24 jam TERAKHIR menurut jam nyata: pakai `T = recentLocalInstant(h, m)` (instan terbaru yang menit-lokalnya
 *     Asia/Jakarta = h:m). Waktu simulasi BOLEH melewati jam nyata (mis. `runAt(T + 23 jam)` pada jam nyata T + 3 jam): runner membaca `now` simulasi untuk SEMUA keputusannya; hanya pemeriksaan jendela
 *     di dalam `executeSend` memakai jam nyata, dan ia terbuka karena T < 24 jam lalu menurut jam nyata.
 *   • Tes jendela TERTUTUP: jangan bergantung pada jam nyata. Pakai `runAt(now)` dengan `now` simulasi ≥ T + 24 jam − 30 menit (runner melewati `jendela_tertutup`; tidak ada panggilan ke Meta), atau ubah
 *     `conversations.last_customer_message_at` lewat SQL. Bila T SENGAJA > 24 jam sebelum jam nyata (`recentLocalInstant(h, m, { daysAgo: 1 })`), penjadwalan tetap bekerja (jadwal dibuat dengan `now` simulasi)
 *     tetapi pengiriman nyata pasti ditolak `executeSend` (kategori `jendela_layanan`) — itu uji jendela di `executeSend`, bukan uji runner.
 *   • Tepi jam (≈ 0,3% waktu per hari): bila instan "terbaru ≤ jam nyata − 1 menit" bermenit-lokal h:m ternyata tinggal < 4 menit sebelum jendela nyatanya tutup, `recentLocalInstant` memakai kemunculan
 *     BERIKUTNYA (paling jauh 4 menit di DEPAN jam nyata, masih dalam toleransi 5 menit `evaluateWindow`). Akibatnya, tepat pada saat itu `received_at` pesan nyata yang dibuat langsung sesudah seed (mis.
 *     `inbound()` mentah) bisa lebih awal daripada pemicu/balasan seed. Pakai `customerWebhook(..., { at })`/`customerSays` dengan waktu eksplisit bila urutan pesan menentukan hasil tes.
 *   • Jam kirim (08.00–21.30) dihitung pada zona `org_settings.timezone` (Asia/Jakarta) lewat `Intl` dengan zona eksplisit; hasilnya TIDAK boleh bergantung pada `process.env.TZ` — `withTZ` ada untuk membuktikannya.
 *   • Jangan membuat T "10.00" lalu menjalankan `runAt` pada jam nyata yang sama sambil berharap jam nyata ikut berubah: jam nyata tidak dipalsukan di helper ini (tidak ada `vi.useFakeTimers`).
 *
 * ══════════════════════════ DAFTAR API (tanda tangan stabil) ══════════════════════════
 *   Waktu     : FU_TEXT_1, FU_TEXT_2, DEFAULT_CUSTOMER_TEXT, recentLocalInstant(h, m?, { daysAgo?, realNow? }), addMin(d, min), localAt(ref, h, m?, dayOffset?), jakartaHM(d), jakartaMinuteOfDay(d), withTZ(tz, fn)
 *   Dunia     : useFuHarness() (hook vitest: server MockGraph + resetDb), fuWorld({ flag?, teamReady?, verified?, mockGraph? }), makeTeamReady(teamId, o?), addFuText(teamId, step, body), ctxOf(user, o?), makeSuperCtx()
 *   Seed      : seedRepliedConversation(w, o?), scheduleSeeded(seed)
 *   Aksi      : runAt(now, { limit? }), customerSays(w, convId, o), customerWebhook(w, o?), customerWebhookRaw(w, o), echoWebhook(w, o?), statusWebhook(w, o), adminSaysDirect(convId, o), setKill(scope, o),
 *               expireLease(stepId, o?), setFuSettings(patch), setOrgTimezone(tz), makeOperational(channelId), archiveChannel(channelId), unlistRecipient(identity)
 *   Pembaca   : stepsOf(scheduleId), stepIdOf(scheduleId, step), scheduleOf(convId), scheduleRow(scheduleId), fuMessages(convId), convOf(convId), dueOf(steps, step), auditOf(action, objectId?),
 *               auditHasNoChatText(needles, { allActions? })
 *
 * ══════════════════════════ JEBAKAN DI KODE (ditemukan saat menulis helper; relevan untuk semua tes) ══════════════════════════
 *  1. `messages_direction_source`: sumber `follow_up` HANYA sah untuk arah `keluar`; pesan masuk hanya `pelanggan`/`history`. `messages_source` memuat `follow_up` sejak migrasi 0024.
 *  2. `conversations_ai_off_reason`: AI `off` mewajibkan `ai_off_reason` ∈ {admin_mengambil_alih, admin_membalas, eskalasi, balasan_dari_hp, kill_switch, manual}; `aktif` mewajibkan NULL.
 *  3. Percakapan hasil webhook mendapat `team_id` dari `channels.default_team_id` (NULL bila channel tidak punya) — `fuWorld` mengisi default tim (Admisi→teamA, Hotline→teamB); seed helper mengisi `team_id` eksplisit.
 *  4. `getConversationForAction(ctx, id, "followup")` mensyaratkan akses LIHAT (`chat.view` pada channel percakapan) SEBELUM `followup.control`: tanpa `chat.view` jawabannya 404, bukan 403. Karena itu `controller`
 *     memegang `chat.view` + `followup.control`; `controlOnly` memegang `followup.control` SAJA (untuk uji 404).
 *  5. `evaluate()` runner membandingkan `messages.received_at > follow_up_schedules.created_at` untuk pesan keluar te_one/whatsapp_business_app/ai: pesan admin uji harus punya `received_at` SESUDAH `scheduleNow`.
 *  6. `kill_switches.engaged_at` bawaan = jam nyata, sedangkan `created_at` jadwal = waktu simulasi: untuk uji RIWAYAT kill switch, beri `engagedAt` eksplisit relatif `scheduleNow` (lihat `setKill`).
 *  7. `customerSays` TIDAK memperbarui `conversations.last_customer_message_at` secara bawaan: bila pesan pelanggan simulasi berada di masa depan jam nyata, `executeSend` akan menolak jendelanya
 *     (`waktu_tidak_valid`) dan menutupi hasil uji `preSend`. Hook pembatalan (ingest) hanya terpanggil lewat webhook sungguhan (`customerWebhook*`/`echoWebhook`), tidak lewat `customerSays`/`adminSaysDirect`.
 *  8. Kolom `follow_up_steps.status = 'diproses'` hanya sah dengan `due_at` terisi (CHECK `follow_up_steps_due`); `expireLease` tidak mengubah `due_at`.
 *  9. Guard nomor operasional: baris SQL yang menandai channel operasional memuat komentar `guard-operational:allow` (lihat `makeOperational`).
 */
import { randomUUID } from "node:crypto";
import { Client as PgClient } from "pg";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import { closeDb, getDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { DEFAULT_SETTINGS } from "@/modules/follow-up/constants";
import { runDueFollowUps, type RunSummary } from "@/modules/follow-up/runner";
import { scheduleFollowUpAfterAiReply } from "@/modules/follow-up/schedule";
import { loadPermissionSet } from "@/modules/roles-permissions/loader";
import type { Ctx } from "@/modules/shared/context";
import { resetRateLimiterForTests } from "@/modules/whatsapp-adapter/rate-limiter";
import { TEST_OWNER_URL } from "../test-env";
import { ownerQuery, resetDb } from "./db";
import { makeUser, type Client } from "./fixtures";
import { CUSTOMER2, CUSTOMER3, PHONE_ADM, PHONE_HOT, drain, inbound, inboxWorld, makeTeam } from "./inbox";
import { MockGraph } from "./mock-graph";
import { enableFollowUp, grantedUser, markVerified } from "./tahap6";
import { BUSINESS_DISPLAY, CUSTOMER, WABA, echoChange, envelope, listRecipient, messagesChange, postWebhook, statusObj } from "./whatsapp";

export { CUSTOMER, CUSTOMER2, CUSTOMER3, PHONE_ADM, PHONE_HOT };
export type { RunSummary };

// ───────────────────────────── Teks follow-up contoh ─────────────────────────────
/** Teks FU-1 contoh. Lolos `followUpTextProblem` (dicek dengan fungsi murni yang sama dengan produksi saat helper ditulis); bertanda CONTOH. */
export const FU_TEXT_1 = "Halo, kami ingin memastikan pertanyaan Anda sudah terjawab. (CONTOH FU-1)";
/** Teks FU-2 contoh. Lolos `followUpTextProblem`; bertanda CONTOH. */
export const FU_TEXT_2 = "Jika masih ada yang ingin ditanyakan, silakan balas pesan ini. (CONTOH FU-2)";
/** Isi bawaan pesan pelanggan pemicu pada seed (bukan opt-out; bukan data pelanggan). */
export const DEFAULT_CUSTOMER_TEXT = "Halo, saya ingin bertanya tentang pelatihan. (CONTOH)";
const AI_REPLY_TEXT = "Terima kasih atas pertanyaannya, ini jawaban otomatis. (CONTOH jawaban AI)";
const ADMIN_TEXT = "Balasan admin. (CONTOH)";

// ───────────────────────────── Waktu ─────────────────────────────
const MIN_MS = 60_000;
const DAY_MS = 24 * 60 * MIN_MS;
/** Asia/Jakarta = UTC+7 TETAP (tanpa DST). Dipakai hanya oleh helper tes ini; kode produksi memakai `Intl` dengan zona eksplisit. */
const JKT_OFFSET_MS = 7 * 60 * MIN_MS;
/** Sisa umur jendela layanan nyata minimum yang dijaga `recentLocalInstant` (menutup tes yang berjalan beberapa detik sampai beberapa menit). */
const WINDOW_SAFE_MS = 4 * MIN_MS;
/** Pemicu tidak pernah dipilih lebih baru daripada (jam nyata − 1 menit) pada kasus normal. */
const LAST_MINUTE_MS = MIN_MS;

export const addMin = (d: Date, min: number): Date => new Date(d.getTime() + min * MIN_MS);

/** Menit sejak 00.00 pada zona Asia/Jakarta (0–1439). */
export function jakartaMinuteOfDay(d: Date): number {
  const s = d.getTime() + JKT_OFFSET_MS;
  return Math.floor((((s % DAY_MS) + DAY_MS) % DAY_MS) / MIN_MS);
}
/** "HH:MM" pada zona Asia/Jakarta (untuk asersi yang mudah dibaca). */
export function jakartaHM(d: Date): string {
  const m = jakartaMinuteOfDay(d);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
/** Instan pada jam-lokal `h:m` (Asia/Jakarta, detik 0) di hari lokal `ref` digeser `dayOffset` hari. Mis. `localAt(T, 21, 25)` = 21.25 pada hari yang sama dengan T. */
export function localAt(ref: Date, h: number, m = 0, dayOffset = 0): Date {
  const shifted = ref.getTime() + JKT_OFFSET_MS;
  const dayStart = Math.floor(shifted / DAY_MS) * DAY_MS;
  return new Date(dayStart + dayOffset * DAY_MS + (h * 60 + m) * MIN_MS - JKT_OFFSET_MS);
}

/**
 * T untuk seed: instan TERBARU yang ≤ (jam nyata − 1 menit) dan menit-lokalnya (Asia/Jakarta) = `h:m` (detik 0), sehingga T selalu dalam 24 jam terakhir menurut jam nyata.
 * `daysAgo` menggeser mundur N hari penuh (T > 24 jam lalu ⇒ jendela nyata tertutup; lihat kepala berkas). `realNow` hanya untuk menguji fungsi ini (bawaan: jam nyata).
 * Pengaman tepi: bila hasil di atas tinggal < 4 menit dari penutupan jendela nyata (T + 24 jam − jam nyata < 4 menit), dipakai kemunculan berikutnya (T + 24 jam; paling jauh 4 menit di depan jam nyata)
 * supaya tes yang kebetulan berjalan tepat pada jam itu tidak flaky. Melempar RangeError untuk jam/menit/`daysAgo` tidak sah.
 */
export function recentLocalInstant(h: number, m = 0, o: { daysAgo?: number; realNow?: Date } = {}): Date {
  if (!Number.isInteger(h) || h < 0 || h > 23 || !Number.isInteger(m) || m < 0 || m > 59) throw new RangeError(`recentLocalInstant: jam/menit tidak sah (${h}:${m})`);
  const days = o.daysAgo ?? 0;
  if (!Number.isInteger(days) || days < 0) throw new RangeError(`recentLocalInstant: daysAgo tidak sah (${days})`);
  const real = (o.realNow ?? new Date()).getTime();
  const wall = (h * 60 + m) * MIN_MS; // jam-lokal sebagai milidetik sejak 00.00 lokal
  // Instan t terbesar ≤ limit dengan (t + offset) ≡ wall (mod 1 hari).
  const latestAtOrBefore = (limit: number) => wall + DAY_MS * Math.floor((limit + JKT_OFFSET_MS - wall) / DAY_MS) - JKT_OFFSET_MS;
  let t = latestAtOrBefore(real - LAST_MINUTE_MS);
  if (real - t > DAY_MS - WINDOW_SAFE_MS) t += DAY_MS;
  return new Date(t - days * DAY_MS);
}

/**
 * Menjalankan `fn` dengan `process.env.TZ` = `tz`, lalu mengembalikan nilai semula (juga bila `fn` melempar). Node membaca ulang TZ saat env ini diubah, jadi `new Date().getHours()` berubah;
 * kode follow-up TIDAK boleh terpengaruh (CCP 6.4). Dipakai bersama `runAt`/`seedRepliedConversation` untuk membuktikan due_at dan keputusan kirim/lewati identik di zona berbeda.
 */
export async function withTZ<T>(tz: string, fn: () => Promise<T>): Promise<T> {
  const prev = process.env.TZ;
  process.env.TZ = tz;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
}

// ───────────────────────────── Akses DB tingkat rendah ─────────────────────────────
/** Satu transaksi di koneksi pemilik (untuk seed beberapa baris yang harus konsisten). Rollback bila `fn` melempar. */
async function ownerTx<T>(fn: (c: PgClient) => Promise<T>): Promise<T> {
  const c = new PgClient({ connectionString: TEST_OWNER_URL });
  await c.connect();
  try {
    await c.query("begin");
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) {
    try { await c.query("rollback"); } catch { /* koneksi sudah putus: abaikan, galat asli yang dilempar */ }
    throw e;
  } finally {
    await c.end();
  }
}

// ───────────────────────────── Pengguna dan Ctx tingkat layanan ─────────────────────────────
/**
 * Ctx tingkat layanan (sama bentuknya dengan yang dibangun route): izin dibaca dari DB SAAT FUNGSI INI DIPANGGIL. Bila tes mengubah izin/peran sesudahnya, panggil lagi untuk Ctx baru.
 * Dipakai untuk memanggil layanan admin (`setFollowUpPaused`, `saveFollowUpText`, …) langsung: PR B1 belum punya route HTTP follow-up (route = PR B2).
 */
export async function ctxOf(user: { id: string; email: string }, o: { superAdmin?: boolean; name?: string } = {}): Promise<Ctx> {
  const superAdmin = o.superAdmin ?? false;
  return {
    user: { id: user.id, email: user.email, name: o.name ?? "Penguji", isSuperAdmin: superAdmin, mustChangePassword: false, totpEnabled: false, totpRequired: false, requires2fa: false },
    sessionTokenHash: "x", csrfToken: "x", stage: "full", correlationId: randomUUID(), ip: null, userAgent: null,
    perms: await loadPermissionSet(getDb(), user.id, superAdmin),
  };
}
/** Ctx Super Admin (semua izin; TANPA login/2FA — hanya untuk panggilan layanan langsung). */
export async function makeSuperCtx(): Promise<Ctx> {
  const u = await makeUser({ superAdmin: true, name: "Super Admin (uji)" });
  return ctxOf(u, { superAdmin: true, name: "Super Admin (uji)" });
}

export type FuActor = { client: Client; user: { id: string; email: string; password: string }; ctx: Ctx };
async function fuActor(label: string, roleGrants: { permission: string; channelIds?: string[]; scopeAll?: boolean }[]): Promise<FuActor> {
  const { user, client } = await grantedUser(label, roleGrants);
  return { client, user, ctx: await ctxOf(user, { name: label }) };
}

// ───────────────────────────── Teks tim, pengaturan, channel ─────────────────────────────
/**
 * Menyiapkan satu tim agar siap mendapat follow-up: baris `follow_up_team_settings` (enabled) + teks versi 1 untuk langkah 1 dan 2 — lewat SQL pemilik (BUKAN layanan `saveFollowUpText`/
 * `setTeamFollowUpEnabled`), supaya tes layanan tetap terpisah dari penyiapan dunia. `text1`/`text2` = `null` ⇒ langkah itu tidak diberi teks (uji `teks_belum_diisi`). `enabled: false` ⇒ baris ada tetapi mati.
 */
export async function makeTeamReady(teamId: string, o: { enabled?: boolean; text1?: string | null; text2?: string | null } = {}): Promise<void> {
  await ownerQuery("insert into follow_up_team_settings(team_id, enabled) values($1,$2) on conflict (team_id) do update set enabled = excluded.enabled, updated_at = now()", [teamId, o.enabled ?? true]);
  const text1 = o.text1 === undefined ? FU_TEXT_1 : o.text1;
  const text2 = o.text2 === undefined ? FU_TEXT_2 : o.text2;
  if (text1 !== null) await ownerQuery("insert into follow_up_text_versions(team_id, step, version_no, body) values($1,1,1,$2) on conflict do nothing", [teamId, text1]);
  if (text2 !== null) await ownerQuery("insert into follow_up_text_versions(team_id, step, version_no, body) values($1,2,1,$2) on conflict do nothing", [teamId, text2]);
}
/** Menambah versi teks BARU (nomor = terbesar + 1) untuk satu langkah tim lewat SQL pemilik — mis. teks yang kini TIDAK lolos validasi (harga/tautan) untuk uji `teks_tidak_valid`. Mengembalikan nomor versi. */
export async function addFuText(teamId: string, step: 1 | 2, body: string): Promise<number> {
  const r = await ownerQuery(
    "insert into follow_up_text_versions(team_id, step, version_no, body) select $1::uuid, $2::smallint, coalesce(max(version_no), 0) + 1, $3::text from follow_up_text_versions where team_id = $1::uuid and step = $2::smallint returning version_no",
    [teamId, step, body]);
  return r.rows[0].version_no as number;
}
/** Menimpa pengaturan follow-up (baris tunggal `follow_up_settings`) lewat SQL pemilik. Panggil SEBELUM seed: jadwal menyimpan rencana yang dihitung dari pengaturan saat dibuat. Yang tidak diberikan = nilai bawaan. */
export async function setFuSettings(p: { sendStartMinute?: number; sendEndMinute?: number; fu1OffsetMinutes?: number; optOutPhrases?: string[] }): Promise<void> {
  await ownerQuery(
    `insert into follow_up_settings(id, send_start_minute, send_end_minute, fu1_offset_minutes, optout_phrases) values(1,$1,$2,$3,$4::text[])
     on conflict (id) do update set send_start_minute = excluded.send_start_minute, send_end_minute = excluded.send_end_minute, fu1_offset_minutes = excluded.fu1_offset_minutes, optout_phrases = excluded.optout_phrases, updated_at = now()`,
    [p.sendStartMinute ?? 480, p.sendEndMinute ?? 1290, p.fu1OffsetMinutes ?? 120, p.optOutPhrases ?? [...DEFAULT_SETTINGS.optOutPhrases]]); // bawaan = daftar bawaan produksi (11 frasa sejak P108-3), bukan salinan literal yang bisa tertinggal
}
/** Zona waktu organisasi (`org_settings.timezone`, bawaan Asia/Jakarta). Perhatian: helper waktu di berkas ini (`jakartaHM`, `localAt`, `recentLocalInstant`) tetap memakai Asia/Jakarta. */
export const setOrgTimezone = (tz: string) => ownerQuery("update org_settings set timezone = $1 where id = 1", [tz]);
/** Menandai channel operasional (hanya sah di production non-contoh: CHECK `channels_operational_rules`; lingkungan DB uji tidak mempermasalahkan). Tes memakai ini untuk membuktikan `channel_operasional`. */
export const makeOperational = (channelId: string) => ownerQuery("update channels set environment = 'production', is_sample = false, is_operational = true where id = $1", [channelId]); // guard-operational:allow — uji penolakan
/** Mengarsipkan channel (`archived_at` terisi): uji `channel_tidak_aktif` (penjadwal) dan `koneksi_tidak_siap` (titik komit). */
export const archiveChannel = (channelId: string) => ownerQuery("update channels set archived_at = now() where id = $1", [channelId]);
/** Menghapus penerima uji (non-production: pengiriman hanya ke daftar uji ⇒ langkah `penerima_tidak_diizinkan`). */
export const unlistRecipient = (identity: string) => ownerQuery("delete from test_recipients where identity_value = $1", [identity]);

// ───────────────────────────── Harness vitest dan dunia uji ─────────────────────────────
/**
 * Memasang hook vitest standar untuk berkas tes follow-up (panggil SEKALI di dalam `describe` atau di tingkat berkas): satu server MockGraph, `META_GRAPH_BASE_URL` diarahkan ke sana,
 * `resetDb()` + `mock.reset()` + reset cache akses + reset pembatas kecepatan sebelum SETIAP tes, dan penutupan server + koneksi DB sesudah semua tes. Mengembalikan `{ mock }`.
 */
export function useFuHarness(): { mock: MockGraph } {
  const mock = new MockGraph();
  let prevBase: string | undefined;
  beforeAll(async () => {
    await mock.start();
    prevBase = process.env.META_GRAPH_BASE_URL;
    process.env.META_GRAPH_BASE_URL = mock.url;
    resetEnvCacheForTests();
  });
  afterAll(async () => {
    if (prevBase === undefined) delete process.env.META_GRAPH_BASE_URL;
    else process.env.META_GRAPH_BASE_URL = prevBase;
    resetEnvCacheForTests();
    await mock.stop();
    await closeDb();
  });
  beforeEach(async () => {
    await resetDb();
    mock.reset();
    resetAccessCacheForTests();
    resetRateLimiterForTests();
  });
  return { mock };
}

let ownMock: MockGraph | null = null;
async function prepareMock(given: MockGraph | undefined): Promise<MockGraph> {
  const mock = given ?? (ownMock ??= new MockGraph());
  if (!mock.url) await mock.start();
  if (!given) mock.reset();
  if (process.env.META_GRAPH_BASE_URL !== mock.url) {
    process.env.META_GRAPH_BASE_URL = mock.url;
    resetEnvCacheForTests();
  }
  return mock;
}
/** Menutup MockGraph milik helper (hanya terbentuk bila `fuWorld` dipanggil tanpa `mockGraph`). Dipanggil di `afterAll` tes yang tidak memakai `useFuHarness`. */
export async function stopOwnFuMock(): Promise<void> {
  const m = ownMock;
  ownMock = null;
  if (m?.url) await m.stop();
}

export type FuWorld = Awaited<ReturnType<typeof fuWorld>>;

/**
 * Dunia uji follow-up. Semua dari `inboxWorld()` (chA Admisi "…contoh", chB Hotline "…contoh", teamA, teamB, adminA, adminA2, adminB, viewer, login, peran) ditambah:
 *  • flag `follow_up` DINYALAKAN (`flag: false` ⇒ ditulis MATI secara eksplisit); flag `template_whatsapp` TIDAK disentuh (mati);
 *  • koneksi chA/chB TERVERIFIKASI mode 'simulasi' (`verified: false` ⇒ dibiarkan 'belum diperiksa');
 *  • `mock`: MockGraph (yang diberikan, atau milik helper bila tidak diberikan — lihat `stopOwnFuMock`); `META_GRAPH_BASE_URL` diarahkan ke sana;
 *  • `teamK`: tim kedua "Tim Kemitraan (uji)" tanpa channel (target pengalihan); tim siap bila `teamReady` (bawaan true) = `makeTeamReady` untuk teamA dan teamK (BUKAN teamB: Hotline sengaja belum siap);
 *  • default tim channel: chA → teamA, chB → teamB (percakapan hasil webhook mendapat `team_id`);
 *  • pelaku bersertifikat login penuh + Ctx layanan: `manager` (followup.manage GLOBAL + followup.control + chat.view + channel.view pada chA), `controller` (followup.control + chat.view + channel.view pada chA),
 *    `controlOnly` (followup.control SAJA pada chA, tanpa chat.view ⇒ percakapan tidak terlihat: 404), `nobody` (chat.view + channel.view pada chA; tanpa izin follow-up).
 */
export async function fuWorld(o: { flag?: boolean; teamReady?: boolean; verified?: boolean; mockGraph?: MockGraph } = {}) {
  const mock = await prepareMock(o.mockGraph);
  resetAccessCacheForTests();
  resetRateLimiterForTests();
  const w = await inboxWorld();
  if (o.verified !== false) await markVerified([w.chA.id, w.chB.id]);
  await enableFollowUp(o.flag !== false);
  const teamK = await makeTeam("Tim Kemitraan (uji)");
  await ownerQuery("update channels set default_team_id = $2 where id = $1", [w.chA.id, w.teamA]);
  await ownerQuery("update channels set default_team_id = $2 where id = $1", [w.chB.id, w.teamB]);
  if (o.teamReady !== false) {
    await makeTeamReady(w.teamA);
    await makeTeamReady(teamK);
  }
  const A = [w.chA.id];
  const manager = await fuActor("Pengelola follow-up", [
    { permission: "followup.manage", scopeAll: true }, { permission: "followup.control", channelIds: A },
    { permission: "chat.view", channelIds: A }, { permission: "channel.view", channelIds: A },
  ]);
  const controller = await fuActor("Pengendali follow-up", [
    { permission: "followup.control", channelIds: A }, { permission: "chat.view", channelIds: A }, { permission: "channel.view", channelIds: A },
  ]);
  const controlOnly = await fuActor("Pengendali tanpa lihat", [{ permission: "followup.control", channelIds: A }]);
  const nobody = await fuActor("Tanpa izin follow-up", [{ permission: "chat.view", channelIds: A }, { permission: "channel.view", channelIds: A }]);
  return { ...w, mock, teamK, manager, controller, controlOnly, nobody, flagOn: o.flag !== false };
}

// ───────────────────────────── Seed percakapan yang sudah dibalas AI ─────────────────────────────
const CUSTOMER_POOL = [CUSTOMER, CUSTOMER2, CUSTOMER3, ...Array.from({ length: 40 }, (_, i) => `1555000${String(4000 + i).padStart(4, "0")}`)];

/** Pelanggan pertama dari kolam `1555…` yang BELUM punya percakapan di channel itu. */
async function pickCustomer(channelId: string): Promise<string> {
  const rows = (await ownerQuery("select i.identity_value v from contact_identities i join conversations cv on cv.contact_id = i.contact_id where cv.channel_id = $1", [channelId])).rows;
  const used = new Set(rows.map((r) => r.v as string));
  const free = CUSTOMER_POOL.find((c) => !used.has(c));
  if (!free) throw new Error("seedRepliedConversation: kolam pelanggan uji habis");
  return free;
}

export type SeedOpts = {
  channel?: "A" | "B";
  /** `undefined` ⇒ tim default channel (A → teamA, B → teamB); `null` ⇒ tanpa tim; string ⇒ id tim. */
  team?: string | null;
  /** T: waktu terbukti pesan pelanggan pemicu. Bawaan `recentLocalInstant(10, 0)` (10.00 WIB). */
  triggerAt?: Date;
  /** Jeda pemicu → balasan AI (detik). Bawaan 30. */
  replyDelaySec?: number;
  /** Isi pesan pelanggan pemicu. Bawaan `DEFAULT_CUSTOMER_TEXT`. Mis. "stop" untuk uji opt-out HISTORIS. */
  text?: string;
  /** Nomor pelanggan `1555…`. Bawaan: yang pertama dari kolam yang belum punya percakapan di channel itu. Didaftarkan sebagai penerima uji. */
  customerId?: string;
  /** Status AI percakapan saat seed (hanya untuk percakapan BARU). "off" ⇒ `ai_off_reason = 'manual'`, `ai_version = 1`. */
  aiStatus?: "aktif" | "off";
  /** Bawaan true: panggil `scheduleFollowUpAfterAiReply` (now = waktu balasan) lalu atur `created_at` jadwal = waktu balasan. */
  schedule?: boolean;
  /** Menambah giliran (pemicu + balasan AI) ke percakapan yang SUDAH ada, bukan membuat percakapan baru (mis. untuk uji `digantikan`). `channel`/`team`/`customerId`/`aiStatus` diabaikan. */
  conversationId?: string;
};
export type Seeded = {
  conversationId: string; triggerMessageId: string; replyMessageId: string; triggerAt: Date;
  /** Waktu simulasi pembuatan jadwal = waktu balasan AI (T + replyDelaySec). `follow_up_schedules.created_at` diatur sama dengan ini. */
  scheduleNow: Date;
  scheduleId: string | null; scheduleReason?: string; customerId: string;
};

/**
 * Menyisipkan kontak + identitas `wa_id` + percakapan (team_id, ai_status aktif, `last_customer_message_at` = T, `last_message_at` = waktu balasan, penerima uji terdaftar), pesan pelanggan pemicu
 * (masuk, source pelanggan, `provider_ts` = `received_at` = T), dan balasan AI (keluar, source ai, status `diterima_api`, `received_at` = T + replyDelaySec); lalu (bila `schedule`) menjadwalkan dengan
 * `now = waktu balasan` dan mengatur `created_at` jadwal = waktu balasan. Semua lewat SQL pemilik — TIDAK melewati webhook/ingest/AI sungguhan (tidak ada hook yang terpanggil; tidak ada job AI).
 * Mengembalikan id-id, T, `scheduleNow`, `scheduleId` (null bila tidak ada jadwal) dan `scheduleReason` (alasan dari `scheduleFollowUpAfterAiReply`, mis. "flag_mati", "tim_tidak_aktif").
 */
export async function seedRepliedConversation(w: FuWorld, o: SeedOpts = {}): Promise<Seeded> {
  const T = o.triggerAt ?? recentLocalInstant(10, 0);
  const replyAt = new Date(T.getTime() + (o.replyDelaySec ?? 30) * 1000);
  const triggerWamid = `wamid.uji.fu.${randomUUID().slice(0, 12)}`;
  const replyWamid = `wamid.uji.fu-ai.${randomUUID().slice(0, 12)}`;

  let customerId = o.customerId ?? "";
  let channelId: string;
  if (o.conversationId) {
    const r = await ownerQuery("select cv.channel_id, i.identity_value from conversations cv left join contact_identities i on i.contact_id = cv.contact_id and i.identity_type = 'wa_id' where cv.id = $1", [o.conversationId]);
    if (!r.rows[0]) throw new Error("seedRepliedConversation: percakapan tidak ditemukan");
    channelId = r.rows[0].channel_id as string;
    customerId = (r.rows[0].identity_value as string | null) ?? "";
  } else {
    channelId = (o.channel ?? "A") === "A" ? w.chA.id : w.chB.id;
    if (!customerId) customerId = await pickCustomer(channelId);
    await listRecipient(customerId);
  }
  const teamId = o.team !== undefined ? o.team : (o.channel ?? "A") === "A" ? w.teamA : w.teamB;

  const ids = await ownerTx(async (c) => {
    let conversationId = o.conversationId ?? "";
    if (conversationId) {
      await c.query(
        "update conversations set last_customer_message_at = greatest(coalesce(last_customer_message_at, 'epoch'::timestamptz), $2::timestamptz), last_message_at = greatest(coalesce(last_message_at, 'epoch'::timestamptz), $3::timestamptz) where id = $1",
        [conversationId, T, replyAt]);
    } else {
      const ex = await c.query("select contact_id from contact_identities where provider = 'whatsapp' and identity_type = 'wa_id' and identity_value = $1", [customerId]);
      let contactId = ex.rows[0]?.contact_id as string | undefined;
      if (!contactId) {
        contactId = (await c.query("insert into contacts(display_name) values($1) returning id", ["Peserta Uji (CONTOH)"])).rows[0].id as string;
        await c.query("insert into contact_identities(contact_id, provider, identity_type, identity_value) values($1,'whatsapp','wa_id',$2)", [contactId, customerId]);
      }
      const dup = await c.query("select id from conversations where contact_id = $1 and channel_id = $2", [contactId, channelId]);
      if (dup.rows[0]) throw new Error("seedRepliedConversation: pelanggan itu sudah punya percakapan di channel ini; beri `customerId` lain atau pakai `conversationId`");
      const off = o.aiStatus === "off";
      conversationId = (await c.query(
        "insert into conversations(contact_id, channel_id, team_id, ai_status, ai_off_reason, ai_version, last_customer_message_at, last_message_at) values($1,$2,$3,$4,$5,$6,$7,$8) returning id",
        [contactId, channelId, teamId, off ? "off" : "aktif", off ? "manual" : null, off ? 1 : 0, T, replyAt])).rows[0].id as string;
    }
    const trigger = (await c.query(
      `insert into messages(conversation_id, channel_id, direction, source, type, raw_type, body, provider_message_id, provider_ts, received_at, unread_eligible)
       values($1,$2,'masuk','pelanggan','text','text',$3,$4,$5,$5,true) returning id`,
      [conversationId, channelId, o.text ?? DEFAULT_CUSTOMER_TEXT, triggerWamid, T])).rows[0].id as string;
    const reply = (await c.query(
      `insert into messages(conversation_id, channel_id, direction, source, type, body, provider_message_id, received_at, status, status_rank, status_updated_at, idempotency_key)
       values($1,$2,'keluar','ai','text',$3,$4,$5,'diterima_api',1,$5,$6) returning id`,
      [conversationId, channelId, AI_REPLY_TEXT, replyWamid, replyAt, `ai-uji-fu-${randomUUID()}`])).rows[0].id as string;
    return { conversationId, trigger, reply };
  });

  const base = { conversationId: ids.conversationId, triggerMessageId: ids.trigger, replyMessageId: ids.reply, triggerAt: T, scheduleNow: replyAt, customerId };
  if (o.schedule === false) return { ...base, scheduleId: null };
  const r = await scheduleSeeded(base);
  return { ...base, scheduleId: r.scheduleId, ...(r.reason === undefined ? {} : { scheduleReason: r.reason }) };
}

/**
 * Menjadwalkan untuk pasangan (pemicu, balasan AI) yang sudah ada, dengan `now = scheduleNow`; bila jadwal BARU lahir (bukan "sudah_ada"), `created_at` jadwal diatur = `scheduleNow`
 * (simulasi) supaya pembanding "pesan sesudah jadwal"/"kill switch sejak jadwal dibuat" konsisten. Dipakai langsung oleh tes yang menyeed dengan `schedule: false` lalu mengubah keadaan lebih dulu.
 */
export async function scheduleSeeded(s: { conversationId: string; triggerMessageId: string; replyMessageId: string; scheduleNow: Date }): Promise<{ scheduleId: string | null; reason?: string }> {
  const r = await scheduleFollowUpAfterAiReply({ conversationId: s.conversationId, coverageMessageId: s.triggerMessageId, replyMessageId: s.replyMessageId, now: s.scheduleNow });
  if (r.scheduleId && (r.reason === undefined || r.reason === "tanpa_langkah_terjadwal")) {
    await ownerQuery("update follow_up_schedules set created_at = $2::timestamptz, updated_at = $2::timestamptz where id = $1", [r.scheduleId, s.scheduleNow]);
  }
  return r;
}

// ───────────────────────────── Pembaca ─────────────────────────────
export type StepRow = { step: number; status: string; reason: string | null; dueAt: Date | null; messageId: string | null };
/** Dua langkah jadwal (urut langkah 1, 2). `dueAt` null untuk langkah yang dilewati sejak perencanaan. */
export async function stepsOf(scheduleId: string): Promise<StepRow[]> {
  const rows = (await ownerQuery("select step, status, reason, due_at, message_id from follow_up_steps where schedule_id = $1 order by step", [scheduleId])).rows;
  return rows.map((r) => ({ step: Number(r.step), status: r.status as string, reason: (r.reason as string | null) ?? null, dueAt: (r.due_at as Date | null) ?? null, messageId: (r.message_id as string | null) ?? null }));
}
/** Id baris langkah (`follow_up_steps.id`); kunci idempotensi pesan = `fu-<id>`. */
export async function stepIdOf(scheduleId: string, step: 1 | 2): Promise<string> {
  const r = await ownerQuery("select id from follow_up_steps where schedule_id = $1 and step = $2", [scheduleId, step]);
  if (!r.rows[0]) throw new Error(`stepIdOf: langkah ${step} jadwal ${scheduleId} tidak ada`);
  return r.rows[0].id as string;
}
/** `due_at` langkah; melempar bila langkah tidak ada atau tidak terjadwal (due null). */
export const dueOf = (steps: StepRow[], step: 1 | 2): Date => {
  const s = steps.find((x) => x.step === step);
  if (!s || !s.dueAt) throw new Error(`dueOf: langkah ${step} tidak punya due_at (status: ${s?.status ?? "tidak ada"}, alasan: ${s?.reason ?? "-"})`);
  return s.dueAt;
};
/** Semua jadwal percakapan, TERBARU DULU (urut `trigger_at`, lalu `created_at`, lalu id turun). */
export async function scheduleOf(conversationId: string): Promise<{ id: string; status: string; cancelReason: string | null }[]> {
  const rows = (await ownerQuery("select id, status, cancel_reason from follow_up_schedules where conversation_id = $1 order by trigger_at desc, created_at desc, id desc", [conversationId])).rows;
  return rows.map((r) => ({ id: r.id as string, status: r.status as string, cancelReason: (r.cancel_reason as string | null) ?? null }));
}
/** Satu baris jadwal lengkap (kolom mentah snake_case). */
export async function scheduleRow(scheduleId: string): Promise<Record<string, unknown>> {
  const r = await ownerQuery("select * from follow_up_schedules where id = $1", [scheduleId]);
  if (!r.rows[0]) throw new Error(`scheduleRow: jadwal ${scheduleId} tidak ada`);
  return r.rows[0] as Record<string, unknown>;
}
/** Pesan keluar bersumber `follow_up` pada percakapan, urut `received_at` (jam database), lalu id. */
export async function fuMessages(conversationId: string): Promise<{ id: string; body: string | null; status: string | null; idempotency_key: string | null; error_category: string | null; provider_message_id: string | null }[]> {
  const rows = (await ownerQuery(
    "select id, body, status, idempotency_key, error_category, provider_message_id from messages where conversation_id = $1 and direction = 'keluar' and source = 'follow_up' order by received_at, id", [conversationId])).rows;
  return rows.map((r) => ({
    id: r.id as string, body: (r.body as string | null) ?? null, status: (r.status as string | null) ?? null, idempotency_key: (r.idempotency_key as string | null) ?? null,
    error_category: (r.error_category as string | null) ?? null, provider_message_id: (r.provider_message_id as string | null) ?? null,
  }));
}
/** Keadaan percakapan yang relevan: status AI, versi, tanda tinjau, tim, dan dasar jendela layanan. */
export async function convOf(conversationId: string): Promise<{ ai_status: string; ai_off_reason: string | null; ai_version: number; review_flag: string | null; team_id: string | null; last_customer_message_at: Date | null }> {
  const r = await ownerQuery("select ai_status, ai_off_reason, ai_version, review_flag, team_id, last_customer_message_at from conversations where id = $1", [conversationId]);
  if (!r.rows[0]) throw new Error(`convOf: percakapan ${conversationId} tidak ada`);
  return r.rows[0] as { ai_status: string; ai_off_reason: string | null; ai_version: number; review_flag: string | null; team_id: string | null; last_customer_message_at: Date | null };
}

// ───────────────────────────── Aksi ─────────────────────────────
/** Satu siklus worker follow-up pada waktu simulasi `now` (= `runDueFollowUps({ now })`): penyapuan → klaim → komit → kirim ke MockGraph. */
/**
 * `drainInbound` (bawaan true, seperti worker nyata): runner MENGURAS antrean masuk lebih dulu (perbaikan R-02: webhook pelanggan yang sudah tersimpan tetapi belum di-ingest tidak boleh terlewat). Tes yang sengaja
 * menahan event di antrean (urutan komit dipaksa) memakai `drainInbound: false` supaya runner tidak meng-ingest-nya sendiri.
 */
export const runAt = (now: Date, o: { limit?: number; drainInbound?: boolean } = {}): Promise<RunSummary> =>
  runDueFollowUps({ now, ...(o.limit === undefined ? {} : { limit: o.limit }), ...(o.drainInbound === undefined ? {} : { drainInbound: o.drainInbound }) });

/**
 * Menyisipkan pesan pelanggan LANGSUNG ke DB tanpa hook (ingest tidak dipanggil), untuk uji pemeriksaan ulang di titik komit/preSend. `received_at` = `at`; `provider_ts` = `at`, kecuali
 * `late: true` (pelanggan menulis 30 menit sebelum `at`, mis. pesan terlambat tiba) atau `noProof: true` (`provider_ts` NULL: waktu tidak terbukti). `type`: text (bawaan; `raw_type` "text"),
 * image (`type` image), reaction/sticker (`type` unsupported dengan `raw_type` itu); `rawType` menimpa `raw_type` (mis. "system"/"request_welcome" = pemberitahuan platform, BUKAN pesan pelanggan).
 * `touchWindow: true` ikut memajukan `last_customer_message_at` ke `provider_ts` (bawaan TIDAK: lihat jebakan 7 di kepala berkas). Mengembalikan id pesan.
 */
export async function customerSays(_w: FuWorld, conversationId: string, o: { at: Date; text?: string; type?: "text" | "image" | "reaction" | "sticker"; rawType?: string; late?: boolean; noProof?: boolean; touchWindow?: boolean }): Promise<string> {
  const kind = o.type ?? "text";
  const dbType = kind === "text" ? "text" : kind === "image" ? "image" : "unsupported";
  const raw = o.rawType ?? kind;
  const body = kind === "text" ? (o.text ?? "Pesan lanjutan pelanggan. (CONTOH)") : kind === "image" ? (o.text ?? null) : null;
  const providerTs = o.noProof ? null : o.late ? addMin(o.at, -30) : o.at;
  const r = await ownerQuery(
    `insert into messages(conversation_id, channel_id, direction, source, type, raw_type, body, provider_message_id, provider_ts, received_at)
     select id, channel_id, 'masuk', 'pelanggan', $2::text, $3::text, $4::text, $5::text, $6::timestamptz, $7::timestamptz from conversations where id = $1 returning id`,
    [conversationId, dbType, raw, body, `wamid.uji.fu-cs.${randomUUID().slice(0, 12)}`, providerTs, o.at]);
  if (!r.rows[0]) throw new Error("customerSays: percakapan tidak ditemukan");
  if (o.touchWindow && providerTs) {
    await ownerQuery("update conversations set last_customer_message_at = greatest(coalesce(last_customer_message_at, 'epoch'::timestamptz), $2::timestamptz) where id = $1", [conversationId, providerTs]);
  }
  return r.rows[0].id as string;
}

/**
 * Pesan teks pelanggan lewat WEBHOOK sungguhan + drain antrean (= `inbound()` helper inbox): ingest berjalan penuh, SEHINGGA hook follow-up terpanggil (pembatalan, opt-out). Mengembalikan wamid.
 * `ts` = cap waktu provider (detik-epoch string; bawaan 5 detik lalu). `at`: bila diberikan, `messages.received_at` diatur ulang ke `at` SESUDAH ingest (untuk urutan simulasi yang deterministik).
 */
export async function customerWebhook(_w: FuWorld, o: { channel?: "A" | "B"; from?: string; text?: string; ts?: string; id?: string; at?: Date } = {}): Promise<string> {
  const wamid = await inbound({ phone: (o.channel ?? "A") === "A" ? PHONE_ADM : PHONE_HOT, from: o.from, text: o.text, ts: o.ts, id: o.id });
  if (o.at) await ownerQuery("update messages set received_at = $2::timestamptz where provider_message_id = $1", [wamid, o.at]);
  return wamid;
}
/** Seperti `customerWebhook` tetapi dengan objek pesan mentah bentuk Meta (mis. `{ type: "reaction", reaction: {...} }`, `{ type: "sticker", ... }`, `{ type: "system", ... }`, gambar). `id`, `from`, `timestamp` diisi bila kosong. */
export async function customerWebhookRaw(_w: FuWorld, o: { channel?: "A" | "B"; from?: string; message: Record<string, unknown>; at?: Date }): Promise<string> {
  const from = o.from ?? CUSTOMER;
  const id = (o.message.id as string | undefined) ?? `wamid.uji.fu-raw.${randomUUID().slice(0, 10)}`;
  const phone = (o.channel ?? "A") === "A" ? PHONE_ADM : PHONE_HOT;
  const message = { from, id, timestamp: String(Math.floor(Date.now() / 1000) - 5), ...o.message };
  const r = await postWebhook(envelope([messagesChange({ phoneId: phone, messages: [message], contacts: [{ wa_id: from, profile: { name: "Peserta Uji" } }] })], WABA));
  expect(r.status, `webhook ditolak: ${r.text}`).toBe(200);
  await drain();
  if (o.at) await ownerQuery("update messages set received_at = $2::timestamptz where provider_message_id = $1", [id, o.at]);
  return id;
}
/** Echo dari WhatsApp Business App (pesan keluar baru dari HP admin) lewat webhook sungguhan + drain ⇒ hook `echo_hp`. Mengembalikan wamid echo. */
export async function echoWebhook(_w: FuWorld, o: { channel?: "A" | "B"; to?: string; text?: string; ts?: string; id?: string } = {}): Promise<string> {
  const id = o.id ?? `wamid.uji.fu-echo.${randomUUID().slice(0, 10)}`;
  const phone = (o.channel ?? "A") === "A" ? PHONE_ADM : PHONE_HOT;
  const ts = o.ts ?? String(Math.floor(Date.now() / 1000) - 5);
  const r = await postWebhook(envelope([echoChange([{ from: BUSINESS_DISPLAY, to: o.to ?? CUSTOMER, id, timestamp: ts, type: "text", text: { body: o.text ?? "Balasan dari HP. (CONTOH)" } }], phone)], WABA));
  expect(r.status, `webhook echo ditolak: ${r.text}`).toBe(200);
  await drain();
  return id;
}
/** Webhook STATUS pesan keluar (mis. `failed` sesudah Meta menerima ⇒ penyapu/penanda `follow_up_gagal`). `extra` = field tambahan objek status (mis. `{ errors: [{ code: 131026 }] }`). */
export async function statusWebhook(_w: FuWorld, o: { channel?: "A" | "B"; wamid: string; status: "sent" | "delivered" | "read" | "failed"; recipient?: string; extra?: Record<string, unknown> }): Promise<void> {
  const phone = (o.channel ?? "A") === "A" ? PHONE_ADM : PHONE_HOT;
  const r = await postWebhook(envelope([messagesChange({ phoneId: phone, statuses: [statusObj(o.wamid, o.status, o.recipient ?? CUSTOMER, o.extra ?? {})] })], WABA));
  expect(r.status, `webhook status ditolak: ${r.text}`).toBe(200);
  await drain();
}

/**
 * Menyisipkan pesan KELUAR langsung (tanpa hook; tidak mengubah status AI): `source` te_one (bawaan; status `diterima_api`), whatsapp_business_app (echo; status `terkirim`), atau ai. `received_at` = `at`.
 * Untuk pembanding runner "pesan keluar sesudah jadwal", `at` harus SESUDAH `scheduleNow`. Mengembalikan id pesan.
 */
export async function adminSaysDirect(conversationId: string, o: { at: Date; source?: "te_one" | "whatsapp_business_app" | "ai" }): Promise<string> {
  const source = o.source ?? "te_one";
  const r = await ownerQuery(
    `insert into messages(conversation_id, channel_id, direction, source, type, body, provider_message_id, received_at, status, status_rank, status_updated_at)
     select id, channel_id, 'keluar', $2::text, 'text', $3::text, $4::text, $5::timestamptz, $6::text, $7::int, $5::timestamptz from conversations where id = $1 returning id`,
    [conversationId, source, ADMIN_TEXT, `wamid.uji.fu-out.${randomUUID().slice(0, 12)}`, o.at, source === "whatsapp_business_app" ? "terkirim" : "diterima_api", source === "whatsapp_business_app" ? 2 : 1]);
  if (!r.rows[0]) throw new Error("adminSaysDirect: percakapan tidak ditemukan");
  return r.rows[0].id as string;
}

/**
 * Mengatur kill switch lewat SQL pemilik (bukan modul kill-switch, supaya uji tidak bergantung pada izin/audit). `engaged: true` ⇒ menyala dengan `engaged_at` = `engagedAt`; BAWAAN `engagedAt` =
 * paling lambat antara jam nyata dan (jadwal terakhir `created_at` + 1 detik), sehingga kill switch yang menyala "sekarang" SELALU tercatat sesudah jadwal yang ada (aman terhadap jebakan 6).
 * `engaged: false` ⇒ dilepas; `engaged_at` lama dipertahankan sebagai RIWAYAT (`engagedAt` eksplisit menimpa; bila baris belum ada, dibuat dengan engaged=false dan engaged_at = `engagedAt` atau NULL).
 * Uji "menyala lalu dilepas sebelum jadwal dibuat": panggil `engaged: false, engagedAt: <lebih awal dari scheduleNow>` SEBELUM seed. Cakupan: global | channel (ref = id channel) | feature (ref = "follow_up", "ai_reply") | chat (ref = id percakapan).
 */
export async function setKill(scope: { type: "global" } | { type: "channel" | "feature" | "chat"; ref: string }, o: { engaged: boolean; engagedAt?: Date }): Promise<void> {
  const ref = scope.type === "global" ? "" : scope.ref;
  if (o.engaged) {
    await ownerQuery(
      `insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at, released_at, updated_at)
       values($1, $2, true, 'uji follow-up (CONTOH)', coalesce($3::timestamptz, greatest(now(), coalesce((select max(created_at) from follow_up_schedules), 'epoch'::timestamptz) + interval '1 second')), null, now())
       on conflict (scope_type, scope_ref) do update set engaged = true, reason = excluded.reason, engaged_at = excluded.engaged_at, released_at = null, updated_at = now()`,
      [scope.type, ref, o.engagedAt ?? null]);
  } else {
    await ownerQuery(
      `insert into kill_switches(scope_type, scope_ref, engaged, reason, engaged_at, released_at, updated_at)
       values($1, $2, false, 'uji follow-up (CONTOH)', $3::timestamptz, now(), now())
       on conflict (scope_type, scope_ref) do update set engaged = false, engaged_at = coalesce($3::timestamptz, kill_switches.engaged_at), released_at = now(), updated_at = now()`,
      [scope.type, ref, o.engagedAt ?? null]);
  }
}

/**
 * Memaksa langkah ke keadaan "diproses dengan sewa kedaluwarsa" (proses mati sebelum titik komit): status `diproses`, `lease_id` acak, `locked_until` = epoch, tanpa `message_id`, `attempts` = `attempts`
 * (bawaan 1). `due_at` TIDAK diubah. Penyapu `runAt` lalu memulihkan ke `terjadwal` (attempts < MAX_ATTEMPTS) atau menutup `gagal` `terlalu_banyak_percobaan` (attempts ≥ MAX_ATTEMPTS).
 */
export async function expireLease(stepId: string, o: { attempts?: number } = {}): Promise<void> {
  await ownerQuery("update follow_up_steps set status = 'diproses', lease_id = gen_random_uuid(), locked_until = 'epoch'::timestamptz, message_id = null, attempts = $2, updated_at = now() where id = $1", [stepId, o.attempts ?? 1]);
}

// ───────────────────────────── Audit ─────────────────────────────
export type AuditRow = { action: string; result: string; object_id: string; metadata: Record<string, unknown>; actor_label: string };
/** Baris audit (urut id naik) untuk satu aksi, opsional dibatasi `object_id`. */
export async function auditOf(action: string, objectId?: string): Promise<AuditRow[]> {
  const rows = objectId === undefined
    ? (await ownerQuery("select action, result, object_id, metadata, actor_label from audit_log where action = $1 order by id", [action])).rows
    : (await ownerQuery("select action, result, object_id, metadata, actor_label from audit_log where action = $1 and object_id = $2 order by id", [action, objectId])).rows;
  return rows as AuditRow[];
}
/**
 * `true` bila TIDAK ada baris audit `follow_up*` (aksi berawalan "follow_up": scheduled, cancelled, skipped, committed, sent, failed, uncertain, paused, opt_out_set, follow_up_settings.updated,
 * follow_up_text.saved, follow_up_team.*) yang memuat salah satu `needles` (isi chat/teks FU/nomor lengkap) di baris mana pun (seluruh kolom, termasuk metadata). `allActions: true` memeriksa SELURUH tabel audit.
 */
export const auditHasNoChatText = async (needles: string[], o: { allActions?: boolean } = {}): Promise<boolean> => {
  for (const n of needles) {
    if (n.length === 0) continue;
    const r = await ownerQuery(
      `select count(*)::int n from audit_log a where ($2::boolean or starts_with(a.action, 'follow_up')) and strpos(a::text, $1) > 0`, [n, o.allActions === true]);
    if (Number(r.rows[0].n) > 0) return false;
  }
  return true;
};
