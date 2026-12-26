/**
 * E2E Tahap 6 PR A (ADR-0045) — sinkron daftar template dan kirim template MANUAL dari inbox. SIMULASI: server produksi sungguhan (`next start`) + browser sungguhan + webhook bertanda tangan
 * sungguhan + database sungguhan, tetapi Meta diganti MOCK lokal (tests/e2e/mock-graph-server.ts: `GET /{waba}/message_templates` dan `POST /messages` bertipe template). Hasil di sini TIDAK
 * membuktikan integrasi Meta nyata (status: terbukti simulasi saja; uji nyata dijalankan pemilik/operator, bukan developer). Semua data = karangan sintetis "CONTOH"/"E2E".
 *
 * Yang dicakup (satu berkas, serial): (1) flag `template_whatsapp` MATI (bawaan) → tab Template nonaktif "Belum tersedia", tanpa permintaan jaringan ke .../templates, server 404 FEATURE_DISABLED, panel sinkron
 * di halaman Channel "Belum tersedia"; (2) flag `template_whatsapp` menyala (SAJA; flag `follow_up` tetap mati, diperiksa di database) + izin template.* → sinkron lewat UI (dua halaman Meta → paging `after`) → ringkasan + daftar; (3) percakapan di LUAR jendela 24 jam: teks bebas
 * diblokir, template APPROVED terkirim (parameter wajib, pratinjau, badge "Template: <nama>", AI Off, jendela tidak terbuka, tepat satu POST template dengan name/language/components yang benar);
 * (4) klik ganda → satu POST; niat baru → POST baru; replay API dengan kunci idempotensi sama → satu POST; kunci yang sama untuk percakapan lain → 409; (5) template berubah menjadi PAUSED setelah dipilih
 * → ditolak di SERVER (0 POST) dan hilang dari pemilih sesudah sinkron ulang; (6) pengguna tanpa izin template.* ditolak di server dan UI; (7) audit tanpa nilai parameter/nomor lengkap.
 *
 * KETERGANTUNGAN URUTAN BERKAS (Playwright `workers: 1`; berkas berjalan menurut urutan alfabet): berkas ini ("tahap6-template") berjalan SESUDAH golden-g4-ai.spec.ts dan golden-placeholders.spec.ts.
 * Spec ini TIDAK mengasersi hitungan absolut tabel bersama dan tidak me-reset mock: bukti kirim difilter menurut `to` (dua peserta uji khusus, env.ts) dan jenis `template`, dan jumlah dibandingkan sebagai
 * SELISIH terhadap keadaan sebelum aksi. Flag `template_whatsapp` (dan `inbox`) dinyalakan hanya selama spec ini dan DIMATIKAN lagi di `afterAll` (juga bila ada tes yang gagal) agar keadaan akhir sama dengan
 * sebelumnya ("fitur mati"). Flag `follow_up` (follow-up OTOMATIS, terpisah sejak masukan peninjauan PR #105) TIDAK PERNAH dinyalakan oleh spec ini: ia dipaksa mati di `beforeAll`/`afterAll` dan skenario 2 memeriksa bahwa tidak ada
 * baris `follow_up` berstatus menyala di database sementara template berjalan. Data spec (percakapan, template tersimpan, audit) tidak dibersihkan; tidak ada spec yang berjalan sesudahnya. Daftar template di mock dibersihkan di `afterAll`.
 */
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_BASE_URL, E2E_CTL_URL, E2E_ENV, E2E_OWNER_URL, E2E_PHONE_ID, E2E_T6_CUSTOMER_A, E2E_T6_CUSTOMER_B, E2E_WABA, FIXTURE_FILE } from "./env";

type Cred = { email: string; password: string };
const fx = JSON.parse(readFileSync(FIXTURE_FILE, "utf8")) as { template: Cred; inbox1: Cred; channels: Record<string, string> };
type Send = { wamid: string; to: string | null; type: string | null; text: string | null; template: { name?: string; language?: { code?: string }; components?: unknown[] } | null };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowSec = () => Math.floor(Date.now() / 1000);

// ── Data sintetis ──
const TPL_OK_NAME = "pengingat_kelas_contoh";
const TPL_PENDING_NAME = "promo_ditinjau_contoh";
const OPTION_LABEL = `${TPL_OK_NAME} · id · Utility`; // format opsi pemilih: `${nama} · ${bahasa} · ${kategori}` (template-sender.tsx)
const BODY_TEXT = (nilai: string) => `Halo ${nilai}, ini pengingat kelas CONTOH dari TE One.`;
const tplOk = (status = "APPROVED") => ({
  id: "e2e-tpl-ok", name: TPL_OK_NAME, language: "id", status, category: "UTILITY", parameter_format: "POSITIONAL",
  components: [
    { type: "HEADER", format: "TEXT", text: "Pengingat CONTOH" },
    { type: "BODY", text: "Halo {{1}}, ini pengingat kelas CONTOH dari TE One." },
    { type: "FOOTER", text: "Pesan uji — SIMULASI" },
  ],
});
const TPL_PENDING = { id: "e2e-tpl-pending", name: TPL_PENDING_NAME, language: "id", status: "PENDING", category: "MARKETING", parameter_format: "POSITIONAL", components: [{ type: "BODY", text: "Promo CONTOH untuk {{1}}." }] };
const NAMA_A = "Peserta Template A E2E";
const NAMA_B = "Peserta Template B E2E";
const TEXT_A = "Halo, saya ingin bertanya tentang kelas CONTOH (A)";
const TEXT_B = "Halo, saya ingin bertanya tentang kelas CONTOH (B)";
const OLD_SEC = 50 * 3600; // pesan pelanggan A berumur 50 jam → jendela layanan 24 jam sudah tertutup
const PARAM_A = "Peserta Contoh A";
const PARAM_B1 = "Peserta Contoh B1";
const PARAM_B2 = "Peserta Contoh B2";
const PARAM_B3 = "Peserta Contoh B3";
const PARAM_STALE = "Peserta Contoh B4";
const TPL_API = /^\/api\/v1\/(?:conversations|channels)\/[^/]+\/templates?(?:\/|$)/;
const KEMITRAAN = "Kemitraan — contoh";

// ── Mock Meta (SIMULASI) ──
const ctlPost = (path: string, body: unknown) => fetch(`${E2E_CTL_URL}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const setTemplates = (templates: unknown[], pageSize?: number) => ctlPost("/templates-set", { waba: E2E_WABA, templates, pageSize });
const allSends = async (): Promise<Send[]> => (await fetch(`${E2E_CTL_URL}/sends`)).json() as Promise<Send[]>;
const templateSends = async (to: string) => (await allSends()).filter((s) => s.type === "template" && s.to === to);
const templateCalls = async () => ((await (await fetch(`${E2E_CTL_URL}/template-calls`)).json()) as unknown[]).length;

// ── Database E2E (koneksi pemilik; pola spec lain) ──
async function owner<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: E2E_OWNER_URL });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
async function setFlags(flags: Record<string, boolean>) {
  await owner(async (c) => { for (const [key, on] of Object.entries(flags)) await c.query("insert into feature_flag_overrides(key, enabled) values($1,$2) on conflict (key) do update set enabled = excluded.enabled", [key, on]); });
}
/** Jumlah baris `feature_flag_overrides` untuk `follow_up` yang berstatus MENYALA (harus 0 sepanjang spec ini: flag follow-up otomatis terpisah dari template). */
const followUpEnabledRows = () => owner(async (c) => Number((await c.query("select count(*)::int as n from feature_flag_overrides where key = 'follow_up' and enabled = true")).rows[0].n));
const aiState = (id: string) => owner(async (c) => (await c.query("select ai_status, ai_off_reason from conversations where id = $1", [id])).rows[0] as { ai_status: string; ai_off_reason: string | null });
const lastCustomerAt = (id: string) => owner(async (c) => ((await c.query("select last_customer_message_at as t from conversations where id = $1", [id])).rows[0] as { t: Date | null }).t?.getTime() ?? null);
const templateMessages = (conversationId: string) => owner(async (c) => (await c.query("select direction, source, type, template_name, template_language, status, idempotency_key, provider_message_id from messages where conversation_id = $1 and template_name is not null order by received_at", [conversationId])).rows as { direction: string; source: string; type: string; template_name: string; template_language: string; status: string; idempotency_key: string; provider_message_id: string | null }[]);

// ── Webhook bertanda tangan (pola g3/golden-g4) ──
const sign = (raw: string) => `sha256=${createHmac("sha256", E2E_ENV.META_APP_SECRET).update(raw).digest("hex")}`;
const meta = { display_phone_number: "15550000009", phone_number_id: E2E_PHONE_ID };
const wrap = (value: Record<string, unknown>) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: E2E_WABA, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: meta, ...value } }] }] });
async function customerSays(request: APIRequestContext, o: { waId: string; name: string; text: string; ts?: number }) {
  const id = `wamid.e2e.t6.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
  const raw = wrap({ contacts: [{ profile: { name: o.name }, wa_id: o.waId }], messages: [{ from: o.waId, id, timestamp: String(o.ts ?? nowSec()), type: "text", text: { body: o.text } }] });
  const r = await request.post("/api/webhooks/whatsapp", { data: raw, headers: { "content-type": "application/json", "x-hub-signature-256": sign(raw) } });
  expect(r.status()).toBe(200);
  expect(await r.json()).toMatchObject({ stored: 1 });
}

// ── Browser ──
async function login(page: Page, u: Cred) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(u.email);
  await page.getByLabel("Kata sandi").fill(u.password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}
async function openAs(browser: Browser, u: Cred, path = "/inbox"): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, u);
  await page.goto(path);
  return { ctx, page };
}
const csrfOf = async (p: Page) => ((await (await p.request.get("/api/v1/auth/me")).json()) as { csrfToken: string }).csrfToken;
const apiPost = async (p: Page, path: string, data?: unknown, csrf?: string) => p.request.post(path, { data, headers: { origin: new URL(E2E_BASE_URL).origin, "x-csrf-token": csrf ?? (await csrfOf(p)) } });
const errCode = async (r: { json: () => Promise<unknown> }) => ((await r.json()) as { error?: { code?: string } }).error?.code;

const convItem = (p: Page, name: string) => p.locator(".conv", { hasText: name });
/** Membuka percakapan dari daftar inbox (menunggu muncul; pesan masuk diproses asinkron) dan mengembalikan id-nya. */
async function openConversation(p: Page, name: string, text: string): Promise<string> {
  const item = convItem(p, name).first();
  await expect(item).toBeVisible({ timeout: 30_000 });
  const id = await item.getAttribute("data-cid");
  expect(id).toBeTruthy();
  await item.click();
  await expect(p.getByRole("log", { name: "Pesan" })).toContainText(text, { timeout: 20_000 });
  return id as string;
}
const log = (p: Page) => p.getByRole("log", { name: "Pesan" });
const windowBar = (p: Page) => p.locator(".window-bar");
/** Pesan bebas di luar jendela 24 jam: pemberitahuan tampil dan tombol "Kirim" tetap nonaktif walau teks terisi (tab "Balas pelanggan" = bawaan). */
async function expectFreeTextBlocked(p: Page) {
  await p.getByLabel("Isi balasan").fill("tes teks bebas di luar jendela");
  await expect(p.getByText(/pesan bebas diblokir \(gunakan template/)).toBeVisible();
  await expect(p.getByRole("button", { name: "Kirim", exact: true })).toBeDisabled();
  await p.getByLabel("Isi balasan").fill("");
}
/** Gelembung pesan keluar bertanda template (nama) pada percakapan yang sedang terbuka. */
const templateBubbles = (p: Page) => log(p).locator(".msg.out", { hasText: `Template: ${TPL_OK_NAME}` });
async function openTemplateTab(p: Page) {
  await p.getByRole("tab", { name: "Template", exact: true }).click();
  const g = p.getByRole("group", { name: "Kirim template WhatsApp" });
  await expect(g).toBeVisible();
  return { g, picker: g.getByRole("combobox", { name: "Template", exact: true }), send: g.getByRole("button", { name: "Kirim template", exact: true }), param: g.getByLabel("Parameter isi {{1}}", { exact: true }), preview: g.locator('[aria-label="Pratinjau template"]') };
}
async function pickOk(picker: Locator) {
  await expect(picker.locator("option", { hasText: TPL_OK_NAME })).toHaveCount(1, { timeout: 15_000 }); // daftar dimuat dari server
  await picker.selectOption({ label: OPTION_LABEL });
}
/** Panel "Template WhatsApp" pada halaman Channel untuk channel Kemitraan (pengguna uji hanya melihat channel ini). */
async function openChannelPanel(p: Page) {
  await p.goto("/channel");
  const panel = p.locator("details", { hasText: `Koneksi WhatsApp — ${KEMITRAAN}` });
  await panel.locator("summary").first().click(); // summary milik details itu sendiri (urutan dokumen)
  return { panel, tpl: panel.locator('[aria-label="Template WhatsApp"]'), list: panel.locator('[aria-label="Daftar template tersimpan"]') };
}

/** Koneksi channel uji: kirim/sinkron template mensyaratkan pemetaan WABA TERVERIFIKASI (ADR-0045). Hanya selama spec ini; dikembalikan ke 'belum_diperiksa' di afterAll. */
async function setVerified(on: boolean) {
  await owner(async (c) => {
    if (on) await c.query("update channel_connections set verification_status = 'terverifikasi', verification_mode = 'simulasi', verified_at = now() where waba_id = $1", [E2E_WABA]);
    else await c.query("update channel_connections set verification_status = 'belum_diperiksa', verification_mode = null, verified_at = null where waba_id = $1", [E2E_WABA]);
  });
}
test.beforeAll(async () => {
  await setVerified(true);
  await setFlags({ inbox: true, template_whatsapp: false, follow_up: false }); // template_whatsapp MATI = keadaan bawaan (skenario 1); follow_up MATI sepanjang spec
  await ctlPost("/mode", { sendMode: "ok" });
  await ctlPost("/templates-clear", {});
});
test.afterAll(async () => {
  try { await setFlags({ inbox: false, template_whatsapp: false, follow_up: false }); } finally { await ctlPost("/templates-clear", {}); await setVerified(false); }
});
test.describe.configure({ mode: "serial" });

test.describe("@tahap-6 Template manual PR A (SIMULASI — Meta = mock lokal, BUKAN bukti Meta nyata): sinkron daftar template dan kirim template dari inbox", () => {
  let idA = ""; // percakapan A: pelanggan terakhir menulis 50 jam lalu (jendela 24 jam tertutup)
  let idB = ""; // percakapan B: jendela terbuka

  test("1) flag template_whatsapp MATI (bawaan): tab Template nonaktif 'Belum tersedia', tanpa permintaan ke .../templates, server 404 FEATURE_DISABLED, panel sinkron di Channel 'Belum tersedia' tanpa tombol aktif", async ({ browser, request }) => {
    test.setTimeout(120_000);
    await customerSays(request, { waId: E2E_T6_CUSTOMER_A, name: NAMA_A, text: TEXT_A, ts: nowSec() - OLD_SEC });
    await customerSays(request, { waId: E2E_T6_CUSTOMER_B, name: NAMA_B, text: TEXT_B });
    const callsBefore = await templateCalls();

    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    const seen: string[] = []; // semua permintaan browser ke .../template(s): TIDAK boleh ada selama flag mati
    p.on("request", (r) => { const u = new URL(r.url()); if (TPL_API.test(u.pathname)) seen.push(`${r.method()} ${u.pathname}`); });
    await login(p, fx.template);
    await p.goto("/inbox");
    await expect(p.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();

    // percakapan A (di luar jendela): tab "Template" ADA tetapi nonaktif dan bertanda "Belum tersedia"; teks bebas diblokir
    idA = await openConversation(p, NAMA_A, TEXT_A);
    const off = p.getByRole("tab", { name: /^Template\s+Belum tersedia$/ });
    await expect(off).toBeVisible();
    await expect(off).toBeDisabled();
    await expect(off).toHaveAttribute("aria-disabled", "true");
    await expect(p.getByRole("tab", { name: "Template", exact: true })).toHaveCount(0); // tidak ada tab Template yang aktif
    await expect(windowBar(p)).toContainText("Jendela layanan tertutup");
    await expect(windowBar(p)).toContainText("Pesan bebas diblokir. Template: Belum tersedia.");
    await expectFreeTextBlocked(p);

    // percakapan B (di dalam jendela): tab tetap nonaktif
    idB = await openConversation(p, NAMA_B, TEXT_B);
    await expect(windowBar(p)).toContainText("Pesan bebas boleh dikirim.");
    await expect(p.getByRole("tab", { name: /^Template\s+Belum tersedia$/ })).toBeDisabled();
    expect(idB).not.toBe(idA);

    // server: flag mati ⇒ 404 FEATURE_DISABLED (sebelum pemeriksaan izin) untuk daftar dan kirim — walau pengguna berizin
    const get = await p.request.get(`/api/v1/conversations/${idA}/templates`);
    expect(get.status()).toBe(404);
    expect(await errCode(get)).toBe("FEATURE_DISABLED");
    const post = await apiPost(p, `/api/v1/conversations/${idA}/template`, { templateId: randomUUID(), idempotencyKey: "kunci-flag-mati-uji-0001", params: { body: ["x"] } });
    expect(post.status()).toBe(404);
    expect(await errCode(post)).toBe("FEATURE_DISABLED");

    // halaman Channel: panel sinkron template "Belum tersedia" tanpa tombol aktif
    const { panel } = await openChannelPanel(p);
    await expect(panel.getByText("Template WhatsApp (sinkron daftar dari Meta):")).toBeVisible();
    await expect(panel.getByText("Belum tersedia · Tahap 6")).toBeVisible();
    await expect(panel.getByText(/feature flag template_whatsapp masih mati/)).toBeVisible();
    await expect(panel.getByRole("button", { name: "Sinkronkan daftar template" })).toHaveCount(0);
    await expect(panel.getByRole("button", { name: "Tampilkan daftar template" })).toHaveCount(0);

    await sleep(1500); // beri waktu bila ada permintaan yang tertunda
    expect(seen).toEqual([]); // browser tidak pernah meminta daftar/kirim template selama flag mati
    expect(await templateCalls()).toBe(callsBefore); // dan tidak ada panggilan GET message_templates ke Meta
    expect(await templateSends(E2E_T6_CUSTOMER_A)).toHaveLength(0);
    await ctx.close();
  });

  test("2) flag template_whatsapp (follow_up tetap mati) + izin template.* aktif: halaman Channel menyinkronkan daftar (2 halaman Meta) → ringkasan total 2 / disetujui 1 → daftar dimuat (APPROVED dapat dikirim, PENDING tidak)", async ({ browser }) => {
    test.setTimeout(120_000);
    await setFlags({ template_whatsapp: true }); // HANYA template_whatsapp; follow_up tidak disentuh
    expect(await followUpEnabledRows(), "follow_up tidak boleh menyala saat template dinyalakan").toBe(0);
    await setTemplates([tplOk(), TPL_PENDING], 1); // satu template per halaman mock → sinkron wajib mengikuti kursor `after`
    const before = await templateCalls();

    const a = await openAs(browser, fx.template, "/channel");
    const p = a.page;
    let { tpl, list } = await openChannelPanel(p);
    await expect(tpl.getByRole("heading", { name: /^Template WhatsApp/ })).toBeVisible();
    await expect(tpl.getByText("Belum terbukti nyata")).toBeVisible(); // kejujuran status (AGENTS.md §4)
    await expect(tpl.getByText(/Belum ada uji dengan Meta sungguhan/)).toBeVisible();
    const sync = tpl.getByRole("button", { name: "Sinkronkan daftar template" });
    await expect(sync).toBeEnabled();
    await sync.click();

    const summary = tpl.getByRole("status").filter({ hasText: "Sinkron selesai" });
    await expect(summary).toContainText(/Total 2\s*·\s*disetujui Meta 1\s*·\s*didukung TE One 2/, { timeout: 20_000 });
    await expect(summary).toContainText(/baru 2\s*·\s*berubah 0/);
    await expect(summary).toContainText(/dapat dikirim sekarang 1/);
    expect((await templateCalls()) - before).toBe(2); // dua halaman → tepat dua GET (kursor `after` diikuti; tanpa percobaan ulang)

    // daftar terbuka otomatis setelah sinkron: APPROVED = "Dapat dikirim"; PENDING = alasan jelas
    const okRow = list.getByRole("row", { name: new RegExp(TPL_OK_NAME) });
    const pendingRow = list.getByRole("row", { name: new RegExp(TPL_PENDING_NAME) });
    await expect(okRow.locator(".badge", { hasText: /^Dapat dikirim$/ })).toBeVisible();
    await expect(okRow).toContainText("APPROVED");
    await expect(pendingRow).toContainText("PENDING");
    await expect(pendingRow).toContainText("Belum disetujui (status PENDING)");
    await expect(pendingRow.locator(".badge", { hasText: /^Dapat dikirim$/ })).toHaveCount(0);

    // muat ulang halaman: daftar dimuat malas lewat tombol "Tampilkan daftar template"
    await p.reload();
    ({ tpl, list } = await openChannelPanel(p));
    const show = tpl.getByRole("button", { name: "Tampilkan daftar template" });
    await expect(show).toHaveAttribute("aria-expanded", "false");
    await expect(list).toHaveCount(0);
    await show.click();
    await expect(list.getByRole("row", { name: new RegExp(TPL_OK_NAME) })).toBeVisible({ timeout: 15_000 });
    await expect(list.getByRole("row", { name: new RegExp(TPL_PENDING_NAME) })).toBeVisible();
    await expect(tpl.getByText(/2 template tersimpan/)).toBeVisible();
    expect(await followUpEnabledRows(), "follow_up masih mati sesudah sinkron dan pemuatan daftar template").toBe(0); // template berjalan TANPA menyalakan follow-up otomatis
    await a.ctx.close();
  });

  test("3) percakapan di LUAR jendela 24 jam: teks bebas diblokir; tab Template → hanya APPROVED di pemilih → parameter wajib → pratinjau → kirim → badge 'Template: <nama>', AI Off, jendela tetap tertutup, tepat satu POST template", async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await openAs(browser, fx.template);
    const p = a.page;
    await openConversation(p, NAMA_A, TEXT_A);
    await expect(windowBar(p)).toContainText("Jendela layanan tertutup");
    await expect(windowBar(p)).toContainText("Pesan bebas diblokir. Gunakan tab Template.");
    await expectFreeTextBlocked(p); // teks bebas ditolak di luar jendela
    expect(await aiState(idA)).toEqual({ ai_status: "aktif", ai_off_reason: null });
    const windowBefore = await lastCustomerAt(idA);
    expect(windowBefore).not.toBeNull();
    const before = (await templateSends(E2E_T6_CUSTOMER_A)).length;

    const { g, picker, send, param, preview } = await openTemplateTab(p);
    await expect(send).toBeDisabled(); // belum ada template yang dipilih
    // pemilih: hanya template APPROVED milik WABA channel; yang PENDING tidak ada
    await expect(picker.locator("option", { hasText: TPL_OK_NAME })).toHaveCount(1, { timeout: 15_000 });
    await expect(picker.locator("option", { hasText: TPL_PENDING_NAME })).toHaveCount(0);
    await pickOk(picker);
    await expect(preview).toContainText("Pengingat CONTOH");
    await expect(preview).toContainText("Halo {{1}}, ini pengingat kelas CONTOH dari TE One."); // parameter belum diisi tampil sebagai {{1}}
    await expect(preview).toContainText("Pesan uji — SIMULASI");

    // parameter wajib: kosong, spasi saja, dan nilai tidak sah (≥4 spasi berurutan) → tombol tetap nonaktif
    await expect(send).toBeDisabled();
    await param.fill("   ");
    await expect(send).toBeDisabled();
    await param.fill("a    b");
    await expect(g.getByText(/Nilai tidak sah: berisi 4 spasi berurutan atau lebih/)).toBeVisible();
    await expect(send).toBeDisabled();
    await param.fill(PARAM_A);
    await expect(send).toBeEnabled();
    await expect(preview).toContainText(BODY_TEXT(PARAM_A)); // pratinjau memuat nilai
    await expect(preview).not.toContainText("{{1}}");

    await send.click();
    const bubbles = templateBubbles(p);
    await expect(bubbles).toHaveCount(1, { timeout: 20_000 });
    await expect(bubbles).toContainText(BODY_TEXT(PARAM_A)); // isi pesan = teks hasil render
    await expect(bubbles.locator(".badge", { hasText: `Template: ${TPL_OK_NAME}` })).toBeVisible();
    await expect(bubbles.locator(".badge", { hasText: /^TE One$/ })).toBeVisible(); // sumber TE One
    await expect(bubbles.locator(".badge", { hasText: "Diterima Meta" })).toBeVisible({ timeout: 20_000 }); // status = bukti API (mock), bukan "terkirim"
    await expect(g.getByRole("status").filter({ hasText: "Template diterima Meta (belum berarti sudah sampai ke pelanggan)" })).toBeVisible();

    // bukti dari sisi Meta (mock): TEPAT satu POST bertipe template ke peserta A, name/language/components benar
    const mine = await templateSends(E2E_T6_CUSTOMER_A);
    expect(mine.length - before).toBe(1);
    const s = mine.at(-1)!;
    expect(s.to).toBe(E2E_T6_CUSTOMER_A);
    expect(s.template).toEqual({ name: TPL_OK_NAME, language: { code: "id" }, components: [{ type: "body", parameters: [{ type: "text", text: PARAM_A }] }] });

    // AI Off (admin membalas); template tidak membuka jendela layanan
    await expect(p.locator(".inbox-info").getByText("AI Off — Admin membalas")).toBeVisible({ timeout: 15_000 });
    expect(await aiState(idA)).toEqual({ ai_status: "off", ai_off_reason: "admin_membalas" });
    expect(await lastCustomerAt(idA)).toBe(windowBefore);
    await expect(windowBar(p)).toContainText("Jendela layanan tertutup");

    // tercatat di database sebagai pesan keluar TE One bertanda template (type tetap text), status mengikuti bukti API
    const rows = await templateMessages(idA);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ direction: "keluar", source: "te_one", type: "text", template_name: TPL_OK_NAME, template_language: "id", status: "diterima_api", provider_message_id: s.wamid });

    // tetap ada dan tunggal setelah memuat ulang halaman
    await p.reload();
    await openConversation(p, NAMA_A, TEXT_A);
    await expect(templateBubbles(p)).toHaveCount(1);
    await a.ctx.close();
  });

  test("4) klik kirim dua kali cepat → satu POST; niat baru (parameter baru) → POST baru; replay API dengan kunci idempotensi sama → tetap satu POST; kunci yang sama untuk percakapan lain → 409", async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await openAs(browser, fx.template);
    const p = a.page;
    await openConversation(p, NAMA_B, TEXT_B);
    await expect(windowBar(p)).toContainText("Pesan bebas boleh dikirim."); // template boleh juga di dalam jendela
    const base = (await templateSends(E2E_T6_CUSTOMER_B)).length;
    const { g, picker, send, param } = await openTemplateTab(p);
    await pickOk(picker);

    // (a) dblclick pada satu niat → tepat satu POST dan satu pesan
    await param.fill(PARAM_B1);
    await expect(send).toBeEnabled();
    await send.dblclick();
    await expect(templateBubbles(p)).toHaveCount(1, { timeout: 20_000 });
    await expect(g.getByRole("status").filter({ hasText: "Template diterima Meta" })).toBeVisible();
    await sleep(1500); // beri waktu bila ada kiriman kedua yang menyusul
    expect((await templateSends(E2E_T6_CUSTOMER_B)).length - base).toBe(1);
    await expect(templateBubbles(p)).toHaveCount(1);

    // (b) niat BARU dengan parameter baru pada panel yang sama → kiriman baru yang sah (kunci idempotensi dirotasi setelah sukses; tidak tertelan sebagai duplikat)
    await expect(picker).toHaveValue(""); // pilihan template dikosongkan setelah sukses: klik kedua tidak mengirim ulang (temuan tinjauan UI-01)
    await expect(send).toBeDisabled();
    await pickOk(picker); // niat baru yang DISENGAJA: pilih template lagi
    await expect(param).toHaveValue(""); // isian kosong lagi
    await param.fill(PARAM_B2);
    await expect(send).toBeEnabled();
    await send.click();
    await expect(templateBubbles(p)).toHaveCount(2, { timeout: 20_000 });
    expect((await templateSends(E2E_T6_CUSTOMER_B)).length - base).toBe(2);

    // (c) server: dua permintaan API DENGAN kunci yang sama (bersamaan) → satu pesan, satu POST ke Meta; satu menjawab duplicate:true
    const csrf = await csrfOf(p);
    const listed = await p.request.get(`/api/v1/conversations/${idB}/templates`);
    expect(listed.status()).toBe(200);
    const templateId = ((await listed.json()) as { items: { id: string; name: string }[] }).items.find((t) => t.name === TPL_OK_NAME)!.id;
    const key = `t6-api-${randomUUID()}`;
    const body = { templateId, idempotencyKey: key, params: { body: [PARAM_B3] } };
    const [r1, r2] = await Promise.all([apiPost(p, `/api/v1/conversations/${idB}/template`, body, csrf), apiPost(p, `/api/v1/conversations/${idB}/template`, body, csrf)]);
    expect([r1.status(), r2.status()]).toEqual([200, 200]);
    const j1 = (await r1.json()) as { messageId: string; duplicate: boolean };
    const j2 = (await r2.json()) as { messageId: string; duplicate: boolean };
    expect(j1.messageId).toBe(j2.messageId);
    expect([j1.duplicate, j2.duplicate].sort()).toEqual([false, true]);
    expect((await templateSends(E2E_T6_CUSTOMER_B)).length - base).toBe(3);

    // (d) kunci yang sama untuk percakapan LAIN ditolak (409), tanpa kiriman baru
    const reuse = await apiPost(p, `/api/v1/conversations/${idA}/template`, body, csrf);
    expect(reuse.status()).toBe(409);
    expect(await errCode(reuse)).toBe("IDEMPOTENCY_KEY_REUSED");
    await sleep(500);
    expect((await templateSends(E2E_T6_CUSTOMER_B)).length - base).toBe(3);
    expect(await templateSends(E2E_T6_CUSTOMER_A)).toHaveLength(1); // percakapan A tetap satu kiriman (skenario 3)

    // database: tiga pesan template pada B dengan kunci berbeda; AI Off
    const rows = await templateMessages(idB);
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((r) => r.idempotency_key)).size).toBe(3);
    expect(rows.every((r) => r.template_name === TPL_OK_NAME && r.source === "te_one" && r.direction === "keluar")).toBe(true);
    expect(await aiState(idB)).toEqual({ ai_status: "off", ai_off_reason: "admin_membalas" });

    // setelah memuat ulang: tiga gelembung bertanda template (tidak ada yang berlipat)
    await p.reload();
    await openConversation(p, NAMA_B, TEXT_B);
    await expect(templateBubbles(p)).toHaveCount(3);
    await a.ctx.close();
  });

  test("5) status template berubah setelah dipilih (PAUSED di Meta, disinkronkan admin lain) → kirim ditolak SERVER (0 POST); sinkron ulang → pemilih tidak lagi menampilkannya", async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await openAs(browser, fx.template);
    const p = a.page;
    await openConversation(p, NAMA_B, TEXT_B);
    const bubblesBefore = await templateBubbles(p).count();
    const base = (await templateSends(E2E_T6_CUSTOMER_B)).length;
    const { g, picker, send, param } = await openTemplateTab(p);
    await pickOk(picker);
    await param.fill(PARAM_STALE);
    await expect(send).toBeEnabled(); // di sisi klien template ini masih "sah" (daftar dimuat sebelum perubahan)

    // di Meta (mock) template dijeda; admin yang sama menyinkronkan ulang dari tab lain
    await setTemplates([tplOk("PAUSED"), TPL_PENDING]);
    const p2 = await a.ctx.newPage();
    const { tpl, list } = await openChannelPanel(p2);
    await tpl.getByRole("button", { name: "Sinkronkan daftar template" }).click();
    const summary = tpl.getByRole("status").filter({ hasText: "Sinkron selesai" });
    await expect(summary).toContainText(/Total 2\s*·\s*disetujui Meta 0/, { timeout: 20_000 });
    await expect(summary).toContainText(/baru 0\s*·\s*berubah 1/);
    await expect(summary).toContainText(/dapat dikirim sekarang 0/);
    const pausedRow = list.getByRole("row", { name: new RegExp(TPL_OK_NAME) });
    await expect(pausedRow).toContainText("PAUSED");
    await expect(pausedRow).toContainText("Belum disetujui (status PAUSED)");
    await expect(pausedRow.locator(".badge", { hasText: /^Dapat dikirim$/ })).toHaveCount(0);
    await p2.close();

    // kembali ke panel lama: klik "Kirim template" → ditolak di server (CCP 6.5), tidak ada panggilan ke Meta, tidak ada pesan baru
    await send.click();
    const alert = g.getByRole("alert");
    await expect(alert).toContainText("TEMPLATE_BELUM_DISETUJUI", { timeout: 15_000 });
    await expect(alert).toContainText("Template tidak berstatus APPROVED di Meta");
    await expect(g.getByText(/Template yang dipilih tidak lagi ada di daftar yang dapat dikirim/)).toBeVisible({ timeout: 15_000 }); // daftar dimuat ulang otomatis
    await expect(picker.locator("option", { hasText: TPL_OK_NAME })).toHaveCount(0); // pemilih tidak lagi menampilkannya
    await expect(g.getByText("Belum ada template yang dapat dikirim.")).toBeVisible();
    await sleep(1000);
    expect((await templateSends(E2E_T6_CUSTOMER_B)).length - base).toBe(0);
    await expect(templateBubbles(p)).toHaveCount(bubblesBefore);
    const denied = await owner(async (c) => (await c.query("select metadata from audit_log where action = 'template.send_blocked' and object_id = $1 and metadata->>'reason' = 'template_belum_disetujui'", [idB])).rows as { metadata: Record<string, unknown> }[]);
    expect(denied.length).toBeGreaterThanOrEqual(1); // penolakan teraudit (alasan saja)
    expect(JSON.stringify(denied)).not.toContain(PARAM_STALE);

    // muat ulang penuh: keadaan server yang sama — pemilih kosong
    await p.reload();
    await openConversation(p, NAMA_B, TEXT_B);
    const again = await openTemplateTab(p);
    await expect(again.g.getByText("Belum ada template yang dapat dikirim.")).toBeVisible({ timeout: 15_000 });
    await expect(again.picker.locator("option", { hasText: TPL_OK_NAME })).toHaveCount(0);
    await expect(again.picker.locator("option", { hasText: TPL_PENDING_NAME })).toHaveCount(0);
    await a.ctx.close();
  });

  test("6) pengguna TANPA izin template.* (admin inbox biasa): tab Template tidak ada; server menolak (403) daftar, kirim, dan sinkron; tidak ada panggilan ke Meta", async ({ browser }) => {
    test.setTimeout(120_000);
    const callsBefore = await templateCalls();
    const sendsBefore = (await templateSends(E2E_T6_CUSTOMER_A)).length;
    const a = await openAs(browser, fx.inbox1); // punya chat.view/chat.reply pada Kemitraan, tanpa template.view/sync/send
    const p = a.page;
    await openConversation(p, NAMA_A, TEXT_A);
    await expect(p.getByRole("tab", { name: "Balas pelanggan" })).toBeVisible(); // komposer sudah tampil
    await expect(p.getByRole("tab", { name: /^Template/ })).toHaveCount(0); // flag menyala tetapi tanpa izin: tab disembunyikan (bukan "Belum tersedia")
    await expect(windowBar(p)).toContainText("Pesan bebas diblokir. Anda tidak berizin mengirim template.");

    const get = await p.request.get(`/api/v1/conversations/${idA}/templates`);
    expect(get.status()).toBe(403);
    const post = await apiPost(p, `/api/v1/conversations/${idA}/template`, { templateId: randomUUID(), idempotencyKey: "kunci-tanpa-izin-uji-0001", params: { body: ["x"] } });
    expect(post.status()).toBe(403);
    const kemId = fx.channels[KEMITRAAN]!;
    expect((await p.request.get(`/api/v1/channels/${kemId}/templates`)).status()).toBe(403);
    expect((await apiPost(p, `/api/v1/channels/${kemId}/templates/sync`)).status()).toBe(403);

    // halaman Channel: tanpa tombol sinkron / tampilkan daftar; alasan izin tampil
    const { tpl } = await openChannelPanel(p);
    await expect(tpl.getByRole("button", { name: "Sinkronkan daftar template" })).toHaveCount(0);
    await expect(tpl.getByRole("button", { name: "Tampilkan daftar template" })).toHaveCount(0);
    await expect(tpl.getByText(/Menyinkronkan daftar memerlukan izin/)).toBeVisible();
    await expect(tpl.getByText(/Anda tidak berizin melihat daftar template channel ini/)).toBeVisible();

    expect(await templateCalls()).toBe(callsBefore);
    expect((await templateSends(E2E_T6_CUSTOMER_A)).length).toBe(sendsBefore);
    await a.ctx.close();
  });

  test("7) audit: pengiriman template tercatat tanpa nilai parameter, teks template, atau nomor lengkap; sinkron hanya hitungan", async () => {
    const sent = await owner(async (c) => (await c.query("select metadata from audit_log where action = 'inbox.message_sent' and metadata->>'type' = 'template' and metadata->>'templateName' = $1", [TPL_OK_NAME])).rows as { metadata: Record<string, unknown> }[]);
    expect(sent).toHaveLength(4); // A: 1 (skenario 3); B: 3 (skenario 4) — penolakan skenario 5 dan 6 tidak mengirim apa pun
    const sentBlob = JSON.stringify(sent);
    expect(sentBlob).toContain(TPL_OK_NAME);
    for (const secret of [PARAM_A, PARAM_B1, PARAM_B2, PARAM_B3, PARAM_STALE, E2E_T6_CUSTOMER_A, E2E_T6_CUSTOMER_B, "pengingat kelas CONTOH"]) expect(sentBlob, secret).not.toContain(secret);

    const synced = await owner(async (c) => (await c.query("select metadata from audit_log where action = 'template.synced' and metadata->>'wabaId' = $1", [E2E_WABA])).rows as { metadata: Record<string, unknown> }[]);
    expect(synced.length).toBeGreaterThanOrEqual(2); // skenario 2 dan 5
    for (const r of synced) expect(Object.keys(r.metadata).sort()).toEqual(["added", "approved", "changed", "invalid", "removed", "sendable", "supported", "total", "wabaId"]);
    expect(JSON.stringify(synced)).not.toContain("Halo {{1}}");
  });
});
