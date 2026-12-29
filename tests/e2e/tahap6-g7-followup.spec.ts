/**
 * Golden E2E Tahap 6 — G7 versi SIMULASI (PR C; GATE-CHECKLIST bagian B: "FU-1 terjadwal; peserta membalas → jadwal lama dibatalkan; AI Off → tidak ada follow-up terkirim"). Server produksi sungguhan (`next start`) +
 * browser sungguhan + webhook bertanda tangan sungguhan + database sungguhan, tetapi: Meta = MOCK Graph lokal (tests/e2e/mock-graph-server.ts) dan WAKTU = JAM SIMULASI. Hasil di sini TIDAK membuktikan perilaku Meta nyata,
 * pengiriman follow-up nyata, maupun worker yang berdenyut (status: Terbukti simulasi; versi nyata tetap placeholder di golden-placeholders.spec.ts dan dijalankan pemilik/operator SETELAH D-50 butir (2) terpenuhi).
 * Semua data = karangan sintetis "CONTOH"/"E2E"; tanpa data pelanggan sungguhan; semua panggilan Graph menuju mock lokal dan penerima ada di daftar penerima uji (pembantu menolak berjalan terhadap yang lain).
 *
 * YANG NYATA di spec ini (kode produksi dipakai apa adanya): ingest webhook dan hook pembatalan (pelanggan membalas → jadwal batal, di transaksi ingest); tombol "Matikan AI" di UI inbox dan pembatalan jadwalnya di transaksi
 * perubahan status AI; pembuatan jadwal oleh `scheduleFollowUpAfterAiReply` (rencana waktu dari `planFollowUp`, audit `follow_up.scheduled`); runner `runDueFollowUps` (klaim, titik komit yang membaca ulang SEMUA kondisi, `preSend`,
 * `executeSend` ke mock, penutupan langkah, audit); API status dan panel follow-up di inbox.
 * YANG DISIMULASIKAN / DIBATASI (jujur): (1) balasan AI disemai lewat SQL (pesan keluar sumber `ai`, status `diterima_api`) — pipeline AI nyata → pembuatan jadwal oleh hook `ai-reply.ts` dibuktikan tes integrasi
 * `tests/integration/tahap6-followup-jadwal.test.ts`, bukan di sini; flag `ai_answers`/`ai_simulation` sengaja mati supaya tidak ada balasan lain; (2) TIDAK ada worker follow-up di lingkungan E2E: runner dijalankan eksplisit oleh pembantu
 * `tests/e2e/run-followups.ts` (proses `node --import tsx` terpisah) dengan JAM SIMULASI = jatuh tempo FU-1 dari DATABASE + 1 menit, jadi hasil tidak bergantung pada jam dinding mesin maupun zona waktu proses; jam dinding hanya
 * menentukan KAPAN jatuh tempo itu (rencana waktu dihitung pada jam nyata), dan jam simulasi selalu sah (dalam jam kirim 08.00–21.30 WIB, di dalam jendela layanan) untuk jatuh tempo mana pun yang dihasilkan perencana;
 * (3) pemeriksaan jendela layanan di dalam `executeSend` memakai jam nyata (percakapan uji baru saja menerima pesan, jadi terbuka); (4) pembantu menguras antrean masuk seperti worker (default), tetapi spec menunggu bukti
 * pembatalan di API sebelum menjalankan runner, sehingga hasilnya tidak bergantung pada pengurasan; (5) tidak ada uji kill switch/opt-out/jeda di sini (dicakup tes integrasi dan tahap6-followup-ui.spec.ts).
 *
 * Skenario (satu berkas, serial; tiga peserta uji sendiri, env.ts): 1) KONTROL POSITIF — jadwal FU-1/FU-2 terjadwal (API + panel), jam simulasi sesudah jatuh tempo FU-1 → runner → TEPAT SATU pesan follow-up ke mock, pesan
 * tercatat sumber `follow_up`, langkah FU-1 `selesai`, audit `follow_up.committed` tanpa isi chat; 2) PESERTA MEMBALAS — jadwal lain, pelanggan membalas lewat webhook → API/panel: jadwal batal "Pelanggan membalas" → runner pada jam
 * simulasi sesudah jatuh tempo → 0 follow-up; 3) AI OFF — jadwal lain, admin menekan "Matikan AI" → jadwal batal (`ai_off:manual`) → runner → 0 follow-up; 4) HITUNGAN AKHIR — total follow-up ke mock untuk ketiga peserta = 1 (hanya kontrol positif).
 *
 * KETERGANTUNGAN URUTAN BERKAS (Playwright `workers: 1`; berkas berjalan menurut urutan alfabet): "tahap6-g7-followup" berjalan SESUDAH golden-g4-ai, golden-placeholders, dan tahap6-followup-ui, dan SEBELUM tahap6-template. Konsekuensinya:
 * (a) hitungan ABSOLUT tabel bersama di spec sebelumnya tidak terpengaruh (spec ini membuat percakapan baru hanya SESUDAH mereka); (b) spec ini TIDAK mengasersi hitungan absolut tabel bersama dan semua pemeriksaan dibatasi pada tiga percakapan
 * miliknya (dan pesan mock difilter menurut `to`; mock TIDAK di-reset); (c) teks FU tim "Tim Kemitraan E2E" milik tahap6-followup-ui dipakai bila ada, bila belum ada spec ini menyisipkannya; aktivasi tim dimatikan lagi di `afterAll`;
 * (d) tahap6-template berikutnya memeriksa bahwa flag `follow_up` TIDAK menyala: spec ini mematikannya (juga bila ada tes gagal); verifikasi koneksi channel dikembalikan ke keadaan semula; jadwal yang tersisa dibatalkan.
 * Jangan mengganti nama berkas ini menjadi yang berurutan lebih awal daripada tahap6-followup-ui atau lebih akhir daripada tahap6-template. Cara menjalankan: `npm run e2e` (build produksi + PostgreSQL uji diperlukan, seperti Golden E2E lain) atau
 * `npx playwright test tests/e2e/tahap6-g7-followup.spec.ts` sesudah `npm run build`; spec ini juga sah dijalankan sendirian (menyiapkan sendiri teks tim, pengaturan bawaan, verifikasi koneksi, dan flag). Selector memakai role/label/teks, bukan kelas CSS.
 */
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_CTL_URL, E2E_ENV, E2E_G7_CUSTOMER_A, E2E_G7_CUSTOMER_B, E2E_G7_CUSTOMER_C, E2E_OWNER_URL, E2E_PHONE_ID, E2E_WABA, FIXTURE_FILE } from "./env";

type Cred = { email: string; password: string };
const fx = JSON.parse(readFileSync(FIXTURE_FILE, "utf8")) as { inbox1: Cred };
type Send = { wamid: string; to: string | null; type: string | null; text: string | null };
type RunSummary = { swept: number; claimed: number; sent: number; skipped: number; canceled: number; failed: number; uncertain: number };
type StepView = { step: number; status: string; dueAt: string | null; reason: string | null; reasonLabel: string | null; label: string };
type FuView = {
  controls: { paused: boolean; optedOut: boolean };
  team: { id: string; name: string; enabled: boolean; ready: boolean } | null;
  current: { id: string; status: string; cancelReason: string | null; cancelReasonLabel: string | null; summary: string; steps: StepView[] } | null;
  history: unknown[];
  can: { control: boolean };
};

const nowSec = () => Math.floor(Date.now() / 1000);
const MIN_MS = 60_000;

// ── Data sintetis (CONTOH) ──
const NAMA_A = "Peserta G7 A E2E";
const NAMA_B = "Peserta G7 B E2E";
const NAMA_C = "Peserta G7 C E2E";
const TEXT_A = "Halo, saya ingin bertanya tentang kelas CONTOH G7 (A)";
const TEXT_B = "Halo, saya ingin bertanya tentang kelas CONTOH G7 (B)";
const TEXT_B2 = "Terima kasih, saya masih menimbang kelas CONTOH G7 (B, balasan)"; // bukan frasa opt-out: hanya "pelanggan membalas"
const TEXT_C = "Halo, saya ingin bertanya tentang kelas CONTOH G7 (C)";
const AI_REPLY_TEXT = "Terima kasih atas pertanyaannya, ini jawaban otomatis. (CONTOH jawaban AI G7)";
const TEAM_NAME = "Tim Kemitraan E2E"; // dibuat prepare-db.ts; tim bawaan channel Kemitraan (percakapan uji berada di tim ini)
/** Teks FU yang lolos aturan isi (`followUpTextProblem`): sama dengan yang diterima server pada tahap6-followup-ui.spec.ts. Hanya disisipkan bila tim belum punya teks. */
const FU_TEXT_1 = "Halo, kami ingin memastikan pertanyaan Anda sudah terjawab. (CONTOH FU-1)";
const FU_TEXT_2 = "Jika masih ada yang ingin ditanyakan, silakan balas pesan ini. (CONTOH FU-2)";
/** Asia/Jakarta = UTC+7 tetap (tanpa DST); dipakai hanya untuk memeriksa jam kirim hasil perencana, bukan oleh kode produksi. */
const wibMinute = (d: Date) => (d.getUTCHours() * 60 + d.getUTCMinutes() + 7 * 60) % 1440;

// ── Mock Meta (SIMULASI) ──
const ctlPost = (path: string, body: unknown) => fetch(`${E2E_CTL_URL}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const allSends = async (): Promise<Send[]> => (await fetch(`${E2E_CTL_URL}/sends`)).json() as Promise<Send[]>;
const textSendsTo = async (to: string) => (await allSends()).filter((s) => s.to === to && s.type === "text");

// ── Database E2E (koneksi pemilik; pola spec lain) ──
async function owner<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: E2E_OWNER_URL });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
type Row = Record<string, unknown>;
const q = (sql: string, args: unknown[] = []) => owner(async (c) => (await c.query(sql, args)).rows as Row[]);
async function setFlags(flags: Record<string, boolean>) {
  await owner(async (c) => { for (const [key, on] of Object.entries(flags)) await c.query("insert into feature_flag_overrides(key, enabled) values($1,$2) on conflict (key) do update set enabled = excluded.enabled", [key, on]); });
}
type ConnRow = { verification_status: string; verification_mode: string | null; verified_at: Date | null };
/** Keadaan yang diubah spec ini dan dikembalikan di `afterAll`. Objek (bukan `let`) supaya TypeScript tidak mempersempit nilai yang diisi di dalam closure. */
const state = { prevConn: null as ConnRow | null, teamId: "", fu1Text: "", fu2Text: "" };
const touched: string[] = []; // id percakapan milik spec ini (jadwal yang tersisa dibatalkan di afterAll)

/**
 * Menyiapkan dunia spec: koneksi channel Kemitraan TERVERIFIKASI (mode simulasi; follow-up mensyaratkan pemetaan terverifikasi, ADR-0045/0046; keadaan semula disimpan), teks FU-1/FU-2 untuk tim bawaan channel (HANYA bila belum ada;
 * teks append-only), follow-up tim DIAKTIFKAN, dan pengaturan umum = bawaan (08.00–21.30, FU-1 120 menit; tahap6-followup-ui mengembalikannya ke bawaan, di sini dipastikan ulang agar spec ini tidak bergantung padanya).
 */
async function prepareWorld() {
  await owner(async (c) => {
    state.prevConn = ((await c.query("select verification_status, verification_mode, verified_at from channel_connections where waba_id = $1", [E2E_WABA])).rows[0] as ConnRow | undefined) ?? null;
    await c.query("update channel_connections set verification_status = 'terverifikasi', verification_mode = 'simulasi', verified_at = now() where waba_id = $1", [E2E_WABA]);
    const t = await c.query("select id from teams where name = $1", [TEAM_NAME]);
    state.teamId = String(t.rows[0]?.id ?? "");
    if (!state.teamId) throw new Error(`tim ${TEAM_NAME} tidak ada (prepare-db.ts)`);
    for (const [step, body] of [[1, FU_TEXT_1], [2, FU_TEXT_2]] as const) {
      await c.query(
        "insert into follow_up_text_versions(team_id, step, version_no, body) select $1::uuid, $2::smallint, 1, $3::text where not exists (select 1 from follow_up_text_versions where team_id = $1::uuid and step = $2::smallint)",
        [state.teamId, step, body]);
    }
    await c.query("insert into follow_up_team_settings(team_id, enabled) values($1, true) on conflict (team_id) do update set enabled = true, updated_at = now()", [state.teamId]);
    await c.query("insert into follow_up_settings(id) values(1) on conflict (id) do update set send_start_minute = 480, send_end_minute = 1290, fu1_offset_minutes = 120, updated_at = now()");
    const active = (await c.query("select distinct on (step) step, body from follow_up_text_versions where team_id = $1 order by step, version_no desc", [state.teamId])).rows as { step: number; body: string }[];
    state.fu1Text = active.find((r) => r.step === 1)?.body ?? "";
    state.fu2Text = active.find((r) => r.step === 2)?.body ?? "";
    if (!state.fu1Text || !state.fu2Text) throw new Error("teks FU-1/FU-2 tim tidak tersedia");
  });
}

const convByCustomer = async (waId: string) =>
  (await q("select c.id, c.team_id from conversations c join contact_identities i on i.contact_id = c.contact_id where i.identity_value = $1", [waId]))[0] as { id: string; team_id: string | null } | undefined;
const triggerOf = async (convId: string, text: string) =>
  (await q("select id from messages where conversation_id = $1 and direction = 'masuk' and source = 'pelanggan' and body = $2 order by received_at desc, id desc limit 1", [convId, text]))[0]?.id as string | undefined;
const convState = async (convId: string) =>
  (await q("select ai_status, ai_off_reason, ai_version, last_customer_message_at from conversations where id = $1", [convId]))[0] as { ai_status: string; ai_off_reason: string | null; ai_version: number; last_customer_message_at: Date | null };
const fuMessages = (convId: string) =>
  q("select id, direction, source, type, body, status, idempotency_key from messages where conversation_id = $1 and source = 'follow_up' order by received_at, id", [convId]);
const stepsOf = async (scheduleId: string) =>
  (await q("select id, step, status, reason, due_at, message_id, sent_at from follow_up_steps where schedule_id = $1 order by step", [scheduleId])) as { id: string; step: number; status: string; reason: string | null; due_at: Date | null; message_id: string | null; sent_at: Date | null }[];
/** Baris audit `follow_up*` yang terkait percakapan (objek = id percakapan, atau metadata.conversationId). */
const fuAudit = (convIds: string[]) =>
  q("select to_jsonb(a) as r from audit_log a where a.action like 'follow_up%' and (a.object_id = any($1::text[]) or a.metadata->>'conversationId' = any($1::text[])) order by a.id", [convIds])
    .then((rows) => rows.map((x) => x.r as { action: string; object_id: string; metadata: Record<string, unknown> }));
/** Balasan AI yang disemai (SIMULASI): pesan keluar sumber `ai`, status `diterima_api` — bentuk yang sama dengan balasan AI yang diterima penyedia (pola tests/helpers/tahap6-followup.ts). */
async function seedAiReply(convId: string): Promise<string> {
  const r = await q(
    `insert into messages(conversation_id, channel_id, direction, source, type, body, provider_message_id, status, status_rank, status_updated_at, idempotency_key)
     select id, channel_id, 'keluar', 'ai', 'text', $2::text, $3::text, 'diterima_api', 1, now(), $4::text from conversations where id = $1 returning id`,
    [convId, AI_REPLY_TEXT, `wamid.e2e.g7.ai.${randomUUID().slice(0, 12)}`, `ai-e2e-g7-${randomUUID()}`]);
  if (!r[0]) throw new Error("percakapan tidak ditemukan saat menyemai balasan AI");
  return String(r[0].id);
}
/** Membatalkan sisa jadwal aktif satu percakapan (pola afterAll tahap6-followup-ui): kebersihan agar jam simulasi skenario berikutnya tidak menyentuhnya. */
const cancelRemaining = (convIds: string[]) => owner(async (c) => {
  await c.query("update follow_up_steps set status = 'batal', reason = 'flag_dimatikan', updated_at = now() where status = 'terjadwal' and conversation_id = any($1::uuid[])", [convIds]);
  await c.query("update follow_up_schedules set status = 'batal', cancel_reason = 'flag_dimatikan', canceled_at = now(), updated_at = now() where status = 'aktif' and conversation_id = any($1::uuid[])", [convIds]);
});

// ── Pembantu runner/penjadwal (proses terpisah; JAM SIMULASI) ──
function helper(args: string[]): string {
  try {
    return execFileSync(process.execPath, ["--import", "tsx", "tests/e2e/run-followups.ts", ...args], {
      // Lingkungan = server E2E (DB E2E, kunci enkripsi uji, basis Graph = MOCK lokal) + NODE_ENV production seperti `next start`; WORKER_INLINE mati: pembantu tidak menyalakan pengurasan inline sendiri.
      env: { ...process.env, ...E2E_ENV, NODE_ENV: "production", WORKER_INLINE: "false" } as NodeJS.ProcessEnv,
      encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    const err = e as { stderr?: string | Buffer; message?: string };
    throw new Error(`run-followups gagal: ${String(err.stderr ?? err.message ?? e).slice(0, 1500)}`);
  }
}
function jsonLine<T>(out: string): T {
  const line = out.trim().split("\n").reverse().find((l) => l.startsWith("{"));
  if (!line) throw new Error(`keluaran pembantu tanpa JSON: ${out.slice(0, 300)}`);
  return JSON.parse(line) as T;
}
/** Satu siklus runner pada JAM SIMULASI `at` (bukan jam dinding). */
const runAt = (at: Date): RunSummary => jsonLine<RunSummary>(helper([at.toISOString()]));
/** Jam simulasi = jatuh tempo FU-1 (dari DATABASE) + 1 menit; harus sah: di dalam jam kirim 08.00–21.30 WIB (batas sebenarnya [S, E)). */
function simAfter(due: Date): Date {
  const at = new Date(due.getTime() + MIN_MS);
  expect(wibMinute(at), "jam simulasi harus di dalam jam kirim 08.00–21.30 WIB").toBeGreaterThanOrEqual(480);
  expect(wibMinute(at), "jam simulasi harus di dalam jam kirim 08.00–21.30 WIB").toBeLessThan(1290);
  return at;
}

// ── Webhook bertanda tangan (pola tahap6-followup-ui/tahap6-template) ──
const sign = (raw: string) => `sha256=${createHmac("sha256", E2E_ENV.META_APP_SECRET).update(raw).digest("hex")}`;
const meta = { display_phone_number: "15550000009", phone_number_id: E2E_PHONE_ID };
const wrap = (value: Record<string, unknown>) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: E2E_WABA, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: meta, ...value } }] }] });
async function customerSays(request: APIRequestContext, o: { waId: string; name: string; text: string }) {
  const id = `wamid.e2e.t6g7.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
  const raw = wrap({ contacts: [{ profile: { name: o.name }, wa_id: o.waId }], messages: [{ from: o.waId, id, timestamp: String(nowSec()), type: "text", text: { body: o.text } }] });
  const r = await request.post("/api/webhooks/whatsapp", { data: raw, headers: { "content-type": "application/json", "x-hub-signature-256": sign(raw) } });
  expect(r.status()).toBe(200);
  expect(await r.json()).toMatchObject({ stored: 1 });
}
/** Pesan pelanggan pertama → percakapan terbentuk (diproses asinkron oleh proses web) → id percakapan dan pesan pemicu. */
async function startConversation(request: APIRequestContext, o: { waId: string; name: string; text: string }): Promise<{ convId: string; triggerId: string }> {
  await customerSays(request, o);
  await expect.poll(async () => (await convByCustomer(o.waId))?.id ?? "", { timeout: 40_000, message: "percakapan peserta uji harus terbentuk dari webhook" }).not.toBe("");
  const conv = (await convByCustomer(o.waId)) as { id: string; team_id: string | null };
  await expect.poll(async () => (await triggerOf(conv.id, o.text)) ?? "", { timeout: 20_000, message: "pesan pemicu harus tercatat" }).not.toBe("");
  touched.push(conv.id);
  expect(conv.team_id, "percakapan uji berada di tim bawaan channel Kemitraan").toBe(state.teamId);
  return { convId: conv.id, triggerId: (await triggerOf(conv.id, o.text)) as string };
}
/**
 * Jadwal untuk satu balasan AI lewat fungsi PRODUKSI `scheduleFollowUpAfterAiReply` (balasan AI disemai SQL). Memeriksa bentuk rencana yang SAH apa pun jam dinding saat spec berjalan: FU-1 ≥ T + 120 menit dan di dalam jam kirim
 * (08.00–21.25 WIB), FU-2 ≤ T + 23 jam dan di dalam jam kirim, jarak FU-1 → FU-2 ≥ 3 jam (D-06/D-07/D-58/D-59).
 */
async function createSchedule(convId: string, triggerId: string): Promise<{ scheduleId: string; due1: Date; due2: Date }> {
  const replyId = await seedAiReply(convId);
  const r = jsonLine<{ scheduleId: string | null; reason?: string }>(helper(["jadwalkan", convId, triggerId, replyId]));
  expect(r.reason, "jadwal baru harus lahir (tanpa alasan penolakan)").toBeUndefined();
  expect(r.scheduleId, "jadwal baru harus lahir").toBeTruthy();
  const scheduleId = r.scheduleId as string;
  const steps = await stepsOf(scheduleId);
  expect(steps.map((s) => [s.step, s.status])).toEqual([[1, "terjadwal"], [2, "terjadwal"]]);
  const due1 = steps[0]!.due_at as Date;
  const due2 = steps[1]!.due_at as Date;
  const T = ((await q("select trigger_at from follow_up_schedules where id = $1", [scheduleId]))[0]?.trigger_at as Date).getTime();
  expect(due1.getTime() - T, "FU-1 tidak lebih awal dari T + 120 menit").toBeGreaterThanOrEqual(120 * MIN_MS);
  expect(due2.getTime() - T, "FU-2 tidak lebih lambat dari T + 23 jam (batas kirim T + 23,5 jam)").toBeLessThanOrEqual(23 * 60 * MIN_MS);
  expect(due2.getTime() - due1.getTime(), "jarak FU-1 → FU-2 minimal 3 jam (D-07)").toBeGreaterThanOrEqual(3 * 60 * MIN_MS);
  for (const d of [due1, due2]) { expect(wibMinute(d)).toBeGreaterThanOrEqual(480); expect(wibMinute(d)).toBeLessThanOrEqual(1285); } // slot sah: [S, E − 5 menit]
  return { scheduleId, due1, due2 };
}

// ── Browser ──
async function login(page: Page, u: Cred) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(u.email);
  await page.getByLabel("Kata sandi").fill(u.password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}
async function openAs(browser: Browser, u: Cred, path: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, u);
  await page.goto(path);
  return { ctx, page };
}
const convItem = (p: Page, name: string) => p.locator(".conv", { hasText: name });
/** Membuka percakapan dari daftar inbox (menunggu muncul) dan mengembalikan id-nya. */
async function openConversation(p: Page, name: string, text: string): Promise<string> {
  const item = convItem(p, name).first();
  await expect(item).toBeVisible({ timeout: 30_000 });
  const id = await item.getAttribute("data-cid");
  expect(id).toBeTruthy();
  await item.click();
  await expect(p.getByRole("log", { name: "Pesan" })).toContainText(text, { timeout: 20_000 });
  return id as string;
}
const fuPanel = (p: Page) => p.getByRole("region", { name: "Follow-up otomatis" });
const fuRow = (p: Page, re: RegExp) => fuPanel(p).getByRole("listitem").filter({ hasText: re });
/** Status follow-up satu percakapan dari API (dibaca dengan sesi pengguna; tanpa menunggu polling 4 detik panel). */
async function fuView(p: Page, convId: string): Promise<FuView> {
  const r = await p.request.get(`/api/v1/conversations/${convId}/follow-up`);
  expect(r.status()).toBe(200);
  return (await r.json()) as FuView;
}

test.beforeAll(async () => {
  // `ai_answers`/`ai_simulation` MATI: tidak ada balasan AI/otomatis selain yang disemai spec; `follow_up` dan `inbox` menyala hanya selama spec ini.
  await setFlags({ inbox: true, follow_up: true, ai_answers: false, ai_simulation: false });
  await prepareWorld();
  await ctlPost("/mode", { sendMode: "ok" });
});
test.afterAll(async () => {
  try {
    await owner(async (c) => {
      if (state.teamId) await c.query("update follow_up_team_settings set enabled = false, updated_at = now() where team_id = $1", [state.teamId]); // aktivasi tim yang dinyalakan spec ini dimatikan lagi
      if (touched.length) {
        await c.query("update follow_up_steps set status = 'batal', reason = 'flag_dimatikan', updated_at = now() where status = 'terjadwal' and conversation_id = any($1::uuid[])", [touched]);
        await c.query("update follow_up_schedules set status = 'batal', cancel_reason = 'flag_dimatikan', canceled_at = now(), updated_at = now() where status = 'aktif' and conversation_id = any($1::uuid[])", [touched]);
      }
      const p = state.prevConn;
      if (p) await c.query("update channel_connections set verification_status = $2, verification_mode = $3, verified_at = $4 where waba_id = $1", [E2E_WABA, p.verification_status, p.verification_mode, p.verified_at]);
    });
  } finally {
    await setFlags({ inbox: false, follow_up: false, ai_answers: false, ai_simulation: false });
  }
});
test.describe.configure({ mode: "serial" });

test.describe("@tahap-6 G7 (SIMULASI — Meta tiruan, jam simulasi) FU-1 terjadwal; peserta membalas → jadwal lama dibatalkan; AI Off → tidak ada follow-up terkirim", () => {
  let idA = "", idB = "", idC = "";
  let scheduleA = "", scheduleB = "", scheduleC = "";

  test("1) KONTROL POSITIF: balasan AI → jadwal FU-1/FU-2 terjadwal (API + panel) → jam simulasi sesudah jatuh tempo FU-1 → runner → TEPAT SATU follow-up ke mock; pesan sumber follow_up, FU-1 selesai, audit committed tanpa isi chat", async ({ browser, request }) => {
    test.setTimeout(240_000);
    const started = await startConversation(request, { waId: E2E_G7_CUSTOMER_A, name: NAMA_A, text: TEXT_A });
    idA = started.convId;
    const sched = await createSchedule(idA, started.triggerId);
    scheduleA = sched.scheduleId;
    expect(await textSendsTo(E2E_G7_CUSTOMER_A), "belum ada pesan teks ke peserta A sebelum jatuh tempo").toHaveLength(0); // balasan AI hanya disemai (tidak dikirim lewat mock)
    const lastCustomerBefore = (await convState(idA)).last_customer_message_at;
    expect(lastCustomerBefore, "dasar jendela layanan terbukti dari pesan pelanggan").toBeTruthy();

    // API status: jadwal aktif, FU-1 dan FU-2 terjadwal; tim siap; tanpa isi pesan pelanggan dan tanpa nomor lengkap
    const a = await openAs(browser, fx.inbox1, "/inbox");
    const p = a.page;
    const before = await fuView(p, idA);
    expect(before.current).toMatchObject({ status: "aktif" });
    expect(before.current!.steps.map((s) => [s.step, s.status])).toEqual([[1, "terjadwal"], [2, "terjadwal"]]);
    expect(before.team).toMatchObject({ name: TEAM_NAME, enabled: true, ready: true });
    const beforeText = JSON.stringify(before);
    expect(beforeText).not.toContain(TEXT_A);
    expect(beforeText).not.toContain(E2E_G7_CUSTOMER_A);
    // panel di inbox menampilkan jadwal yang sama
    await openConversation(p, NAMA_A, TEXT_A);
    await expect(fuRow(p, /FU-1 terjadwal/)).toBeVisible({ timeout: 20_000 });
    await expect(fuRow(p, /FU-2 terjadwal/)).toBeVisible();

    // JAM SIMULASI sesudah jatuh tempo FU-1 → runner: tepat satu langkah diklaim dan dikirim; FU-2 belum jatuh tempo
    const sim = simAfter(sched.due1);
    expect(sim.getTime(), "FU-2 belum jatuh tempo pada jam simulasi").toBeLessThan(sched.due2.getTime());
    const sum = runAt(sim);
    expect(sum).toMatchObject({ claimed: 1, sent: 1, skipped: 0, canceled: 0, failed: 0, uncertain: 0 });

    // mock Meta: TEPAT satu pesan teks ke peserta A dan isinya = teks FU-1 aktif tim
    const sent = await textSendsTo(E2E_G7_CUSTOMER_A);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toBe(state.fu1Text);

    // database: satu pesan sumber follow_up (keluar, kunci idempotensi fu-<langkah>), FU-1 selesai terhubung ke pesan itu, FU-2 masih terjadwal, status AI dan dasar jendela layanan tidak berubah
    const fuMsgs = await fuMessages(idA);
    expect(fuMsgs).toHaveLength(1);
    expect(fuMsgs[0]).toMatchObject({ direction: "keluar", source: "follow_up", type: "text", body: state.fu1Text });
    expect(String(fuMsgs[0]!.idempotency_key)).toMatch(/^fu-[0-9a-f-]{36}$/);
    expect(["diterima_api", "terkirim", "diterima", "dibaca"]).toContain(String(fuMsgs[0]!.status));
    const steps = await stepsOf(scheduleA);
    expect(steps.map((s) => [s.step, s.status])).toEqual([[1, "selesai"], [2, "terjadwal"]]);
    expect(steps[0]!.message_id).toBe(fuMsgs[0]!.id);
    expect(steps[0]!.sent_at).toBeTruthy();
    expect(fuMsgs[0]!.idempotency_key).toBe(`fu-${steps[0]!.id}`);
    const after = await convState(idA);
    expect(after).toMatchObject({ ai_status: "aktif", ai_off_reason: null, ai_version: 0 });
    expect(after.last_customer_message_at?.getTime()).toBe(lastCustomerBefore?.getTime()); // follow-up bukan pesan pelanggan: jendela layanan tidak diperpanjang

    // audit: satu scheduled, satu committed (kondisi diperiksa ulang di titik komit), satu sent; tanpa isi chat, nama, nomor, maupun isi teks FU
    const audit = await fuAudit([idA]);
    const by = (action: string) => audit.filter((r) => r.action === action);
    expect(by("follow_up.scheduled")).toHaveLength(1);
    expect(by("follow_up.committed")).toHaveLength(1);
    expect(by("follow_up.sent")).toHaveLength(1);
    expect(by("follow_up.committed")[0]!.metadata).toMatchObject({ conversationId: idA, step: 1, textLength: state.fu1Text.length });
    expect(by("follow_up.committed")[0]!.metadata.checks).toEqual(expect.arrayContaining(["flag", "ai_aktif", "kill_switch", "jendela", "jam_kirim", "penerima"]));
    const auditText = JSON.stringify(audit);
    for (const needle of [TEXT_A, NAMA_A, E2E_G7_CUSTOMER_A, state.fu1Text, state.fu2Text, AI_REPLY_TEXT]) expect(auditText, needle).not.toContain(needle);

    // tampilan: panel (muat ulang) menunjukkan FU-1 selesai; pesan follow-up tampil di percakapan dengan sumber "Follow-up otomatis"
    await p.reload();
    await openConversation(p, NAMA_A, TEXT_A);
    await expect(fuRow(p, /FU-1 selesai/)).toBeVisible({ timeout: 20_000 });
    const bubble = p.getByRole("log", { name: "Pesan" }).locator(".msg.out", { hasText: state.fu1Text });
    await expect(bubble).toBeVisible({ timeout: 20_000 });
    await expect(bubble.locator(".badge", { hasText: "Follow-up otomatis" })).toBeVisible();
    await a.ctx.close();

    // kebersihan: FU-2 yang tersisa dibatalkan agar jam simulasi skenario berikutnya (jatuh tempo FU-1 mereka) tidak pernah menyentuhnya
    await cancelRemaining([idA]);
  });

  test("2) PESERTA MEMBALAS: jadwal FU-1/FU-2 → pelanggan membalas lewat webhook → jadwal dibatalkan 'Pelanggan membalas' (API + panel) → runner pada jam simulasi sesudah jatuh tempo FU-1 → 0 follow-up", async ({ browser, request }) => {
    test.setTimeout(240_000);
    const started = await startConversation(request, { waId: E2E_G7_CUSTOMER_B, name: NAMA_B, text: TEXT_B });
    idB = started.convId;
    const sched = await createSchedule(idB, started.triggerId);
    scheduleB = sched.scheduleId;
    const a = await openAs(browser, fx.inbox1, "/inbox");
    const p = a.page;
    expect((await fuView(p, idB)).current).toMatchObject({ status: "aktif" });

    // pelanggan membalas (BUKAN frasa opt-out) → hook ingest membatalkan jadwal di transaksi ingest; ditunggu lewat API (bukan polling panel)
    await customerSays(request, { waId: E2E_G7_CUSTOMER_B, name: NAMA_B, text: TEXT_B2 });
    await expect.poll(async () => (await fuView(p, idB)).current?.status, { timeout: 40_000, message: "jadwal harus dibatalkan oleh pesan pelanggan" }).toBe("batal");
    const view = await fuView(p, idB);
    expect(view.current).toMatchObject({ status: "batal", cancelReason: "pelanggan_membalas", cancelReasonLabel: "Pelanggan membalas" });
    expect(view.current!.steps.map((s) => [s.step, s.status, s.reason])).toEqual([[1, "batal", "pelanggan_membalas"], [2, "batal", "pelanggan_membalas"]]);
    expect(await scheduleStateOf(scheduleB)).toMatchObject({ status: "batal", cancel_reason: "pelanggan_membalas" });
    expect(await fuMessages(idB), "belum ada follow-up").toHaveLength(0);

    // panel di inbox menampilkan pembatalan beserta alasannya
    await p.reload();
    await openConversation(p, NAMA_B, TEXT_B2);
    await expect(fuPanel(p)).toContainText("Pelanggan membalas", { timeout: 20_000 });
    await expect(fuRow(p, /FU-1 terjadwal/)).toHaveCount(0);
    await a.ctx.close();

    // jam simulasi SESUDAH jatuh tempo FU-1 yang asli (tanpa pembatalan, FU-1 akan terkirim pada jam ini; kontrol positif di skenario 1 membuktikan jalurnya hidup) → tidak ada yang diklaim/dikirim
    const sum = runAt(simAfter(sched.due1));
    expect(sum).toMatchObject({ claimed: 0, sent: 0, failed: 0, uncertain: 0 });
    expect(await textSendsTo(E2E_G7_CUSTOMER_B), "0 follow-up ke mock").toHaveLength(0);
    expect(await fuMessages(idB), "0 pesan follow_up di database").toHaveLength(0);
    expect((await stepsOf(scheduleB)).map((s) => s.status)).toEqual(["batal", "batal"]); // runner tidak menghidupkan jadwal yang batal
  });

  test("3) AI OFF: jadwal FU-1/FU-2 → admin menekan 'Matikan AI' → jadwal dibatalkan 'AI dimatikan' (API + panel) → runner pada jam simulasi sesudah jatuh tempo FU-1 → 0 follow-up", async ({ browser, request }) => {
    test.setTimeout(240_000);
    const started = await startConversation(request, { waId: E2E_G7_CUSTOMER_C, name: NAMA_C, text: TEXT_C });
    idC = started.convId;
    const sched = await createSchedule(idC, started.triggerId);
    scheduleC = sched.scheduleId;
    const a = await openAs(browser, fx.inbox1, "/inbox");
    const p = a.page;
    await openConversation(p, NAMA_C, TEXT_C);
    await expect(fuRow(p, /FU-1 terjadwal/)).toBeVisible({ timeout: 20_000 }); // keadaan sebelum: jadwal aktif, AI Aktif
    expect(await convState(idC)).toMatchObject({ ai_status: "aktif", ai_off_reason: null });

    // admin mematikan AI pada percakapan ini lewat UI (pola g3.spec.ts)
    await p.getByRole("button", { name: "Matikan AI", exact: true }).click();
    await expect(p.getByRole("button", { name: "Aktifkan kembali AI", exact: true })).toBeVisible({ timeout: 20_000 }); // AI Off terlihat di UI
    expect(await convState(idC)).toMatchObject({ ai_status: "off", ai_off_reason: "manual", ai_version: 1 });
    await expect.poll(async () => (await fuView(p, idC)).current?.status, { timeout: 40_000, message: "jadwal harus dibatalkan oleh AI Off" }).toBe("batal");
    const view = await fuView(p, idC);
    expect(view.current).toMatchObject({ status: "batal", cancelReason: "ai_off:manual", cancelReasonLabel: "AI dimatikan (dimatikan manual)" });
    expect(view.current!.steps.map((s) => [s.step, s.status, s.reason])).toEqual([[1, "batal", "ai_off:manual"], [2, "batal", "ai_off:manual"]]);
    expect(await scheduleStateOf(scheduleC)).toMatchObject({ status: "batal", cancel_reason: "ai_off:manual" });
    await expect(fuPanel(p)).toContainText("AI dimatikan", { timeout: 20_000 });
    await expect(fuRow(p, /FU-1 terjadwal/)).toHaveCount(0);
    await a.ctx.close();

    // jam simulasi sesudah jatuh tempo FU-1 → tidak ada yang diklaim/dikirim; AI tetap Off (follow-up tidak menyalakan AI)
    const sum = runAt(simAfter(sched.due1));
    expect(sum).toMatchObject({ claimed: 0, sent: 0, failed: 0, uncertain: 0 });
    expect(await textSendsTo(E2E_G7_CUSTOMER_C), "0 follow-up ke mock").toHaveLength(0);
    expect(await fuMessages(idC), "0 pesan follow_up di database").toHaveLength(0);
    expect((await stepsOf(scheduleC)).map((s) => s.status)).toEqual(["batal", "batal"]);
    expect(await convState(idC)).toMatchObject({ ai_status: "off", ai_off_reason: "manual", ai_version: 1 });
  });

  test("4) HITUNGAN AKHIR: total follow-up yang diterima mock untuk ketiga peserta = 1 (hanya kontrol positif); semua penerima ada di daftar uji; audit pembatalan tanpa isi chat", async () => {
    expect(idA && idB && idC, "skenario 1–3 harus sudah berjalan").toBeTruthy();
    const mine = [E2E_G7_CUSTOMER_A, E2E_G7_CUSTOMER_B, E2E_G7_CUSTOMER_C];
    const toMine = (await allSends()).filter((s) => s.type === "text" && s.to !== null && mine.includes(s.to));
    expect(toMine, "tepat satu pesan teks ke peserta uji selama spec ini").toHaveLength(1);
    expect(toMine[0]).toMatchObject({ to: E2E_G7_CUSTOMER_A, text: state.fu1Text });
    expect(await q("select identity_value from test_recipients where active and identity_value = any($1::text[]) order by identity_value", [mine]), "penerima uji terdaftar di daftar penerima uji").toHaveLength(3);
    const msgs = await q("select conversation_id from messages where source = 'follow_up' and conversation_id = any($1::uuid[])", [[idA, idB, idC]]);
    expect(msgs.map((m) => m.conversation_id)).toEqual([idA]);

    // pembatalan tercatat per percakapan (alasan dari kosakata baku), tanpa isi chat/teks FU/nama/nomor di baris audit mana pun
    const audit = await fuAudit([idA, idB, idC]);
    const cancelled = (id: string) => audit.filter((r) => r.action === "follow_up.cancelled" && r.metadata.conversationId === id);
    expect(cancelled(idB).map((r) => r.metadata.reasonBase)).toEqual(["pelanggan_membalas"]);
    expect(cancelled(idC).map((r) => r.metadata.reasonBase)).toEqual(["ai_off"]);
    expect(audit.filter((r) => r.action === "follow_up.committed")).toHaveLength(1); // hanya kontrol positif yang sampai titik komit
    const all = JSON.stringify(audit);
    for (const needle of [TEXT_A, TEXT_B, TEXT_B2, TEXT_C, NAMA_A, NAMA_B, NAMA_C, ...mine, state.fu1Text, state.fu2Text, AI_REPLY_TEXT]) expect(all, needle).not.toContain(needle);
  });
});

/** Baris jadwal (status dan alasan batal mentah). */
async function scheduleStateOf(scheduleId: string) {
  return (await q("select status, cancel_reason from follow_up_schedules where id = $1", [scheduleId]))[0] as { status: string; cancel_reason: string | null };
}
