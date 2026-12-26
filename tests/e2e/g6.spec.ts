/**
 * Golden E2E Tahap 5 — G6 (SIMULASI): label kata kunci diterapkan TANPA mengirim pesan; data pipeline dibuat dari chat dan terhubung benar; konflik dua admin
 * terdeteksi; chat dibuka kembali dari pipeline; semua perubahan tercatat di audit. Server produksi sungguhan + browser sungguhan + webhook bertanda tangan
 * sungguhan, tetapi Meta diganti MOCK (tests/e2e/mock-graph-server.ts). Ini BUKAN uji nyata dengan nomor uji (CCP 5 "uji nyata" = Belum dapat diuji di sini).
 *
 * KETERGANTUNGAN URUTAN BERKAS (Playwright `workers: 1`; urutan alfabet): KPI "Percakapan baru" = 1 di bawah hanya benar selama spec-spec sebelumnya memakai SATU percakapan (peserta E2E_CUSTOMER) di database
 * E2E bersama. golden-g4-ai.spec.ts (G4I-11) membuat percakapan peserta G4 (E2E_G4_CUSTOMER) sehingga HARUS berjalan SESUDAH berkas ini; jangan mengganti nama berkas itu (atau menambah spec yang membuat
 * percakapan peserta lain) menjadi nama yang berurutan lebih awal daripada "g6".
 */
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_CTL_URL, E2E_CUSTOMER, E2E_ENV, E2E_OWNER_URL, E2E_PHONE_ID, E2E_WABA, FIXTURE_FILE } from "./env";

type Cred = { email: string; password: string };
const fx = JSON.parse(readFileSync(FIXTURE_FILE, "utf8")) as { pengelola: Cred; inbox1: Cred & { name: string } };
const sends = async () => (await (await fetch(`${E2E_CTL_URL}/sends`)).json()) as { wamid: string; text: string | null }[];

const sign = (raw: string) => `sha256=${createHmac("sha256", E2E_ENV.META_APP_SECRET).update(raw).digest("hex")}`;
const meta = { display_phone_number: "15550000009", phone_number_id: E2E_PHONE_ID };
async function customerSays(request: APIRequestContext, text: string) {
  const id = `wamid.e2e.g6.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: E2E_WABA, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: meta, contacts: [{ profile: { name: "Peserta Uji" }, wa_id: E2E_CUSTOMER }], messages: [{ from: E2E_CUSTOMER, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }] } }] }] });
  const r = await request.post("/api/webhooks/whatsapp", { data: raw, headers: { "content-type": "application/json", "x-hub-signature-256": sign(raw) } });
  expect(r.status()).toBe(200);
}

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

/** Flag Tahap 3 + 5 dinyalakan hanya selama spec ini, lalu dimatikan lagi agar spec lain tetap memeriksa "fitur mati". `ai_simulation` SENGAJA tidak dinyalakan (label tidak boleh memicu balasan apa pun). */
async function setFlags(on: boolean) {
  const c = new Client({ connectionString: E2E_OWNER_URL });
  await c.connect();
  try { for (const key of ["inbox", "labels_pipelines"]) await c.query("insert into feature_flag_overrides(key, enabled) values($1,$2) on conflict (key) do update set enabled = excluded.enabled", [key, on]); } finally { await c.end(); }
}
test.beforeAll(async () => { await setFlags(true); await fetch(`${E2E_CTL_URL}/reset`, { method: "POST" }); });
test.afterAll(async () => { await setFlags(false); });
test.describe.configure({ mode: "serial" });

test.describe("@tahap-5 G6 (SIMULASI) label otomatis tanpa kirim pesan; pipeline dari chat; konflik; audit", () => {
  test("alur lengkap: definisi → label → aturan → simulasi → pesan pelanggan → label terpasang di chat yang benar (0 pesan terkirim) → pipeline dari chat → ubah status/PIC → konflik dua admin → buka chat dari pipeline → laporan/ekspor → audit", async ({ browser }) => {
    const A = await openAs(browser, fx.pengelola, "/pipeline/definisi");
    const p = A.page;

    // 0) menu nyata (bukan "Belum tersedia") karena flag menyala; definisi pipeline default (ASUMSI D-11) dibuat atas tindakan eksplisit
    const nav = p.getByRole("navigation", { name: "Navigasi utama" });
    for (const t of ["Pipeline", "Label & aturan", "Laporan"]) await expect(nav.getByRole("link", { name: t, exact: true })).toBeVisible();
    await expect(nav.getByText("Belum tersedia · Tahap 5")).toHaveCount(0);
    await expect(p.getByText("ASUMSI D-11 · D-23").first()).toBeVisible();
    await p.getByRole("button", { name: /Buat tiga pipeline default/ }).click();
    await expect(p.getByText("Pipeline default yang belum ada sudah dibuat.").first()).toBeVisible();
    for (const n of ["Admisi", "Kemitraan", "Komplain Hotline"]) await expect(p.getByRole("heading", { level: 2, name: new RegExp(`^${n}`) })).toBeVisible();

    // 1) label
    await p.goto("/label");
    await p.locator("#lb-name").fill("Demi Chef Offline");
    await p.getByRole("form", { name: "Buat label" }).getByRole("button", { name: "Simpan" }).click();
    await expect(p.getByText("Label dibuat.")).toBeVisible();
    await p.locator("#lb-name").fill("demi  chef OFFLINE"); // nama kembar (huruf besar/kecil + spasi ganda) ditolak
    await p.getByRole("form", { name: "Buat label" }).getByRole("button", { name: "Simpan" }).click();
    await expect(p.getByRole("alert").filter({ hasText: "Nama label sudah dipakai" })).toBeVisible();

    // 2) aturan kata kunci: dibuat NONAKTIF lalu diaktifkan
    await p.getByRole("tab", { name: "Aturan otomatis" }).click();
    await expect(p.getByText("TIDAK memahami maksud atau penyangkalan").first()).toBeVisible(); // kejujuran: pencocokan literal
    await p.locator("#ru-name").fill("Minat Demi Chef");
    await p.locator("#ru-label").selectOption({ label: "Demi Chef Offline" });
    await p.locator("#ru-ch").selectOption({ label: "Kemitraan — contoh" });
    await p.locator("#ru-phr").fill("demi chef");
    await p.getByRole("form", { name: "Buat aturan" }).getByRole("button", { name: "Simpan" }).click();
    await expect(p.getByText(/Aturan dibuat \(nonaktif\)/)).toBeVisible();
    const row = p.getByRole("row", { name: /Minat Demi Chef/ });
    await expect(row).toContainText("Nonaktif");
    await row.getByRole("button", { name: "Aktifkan" }).click();
    await expect(p.getByText(/Aturan diaktifkan: hanya pesan baru/)).toBeVisible();
    await expect(p.getByRole("row", { name: /Minat Demi Chef/ })).toContainText("Aktif");

    // 3) simulasi: tidak berdampak; penyangkalan tetap "cocok" (literal)
    await p.getByRole("tab", { name: "Simulasi" }).click();
    await p.locator("#sim-text").fill("Saya TIDAK jadi ikut demi chef");
    await p.locator("#sim-rule").selectOption({ label: "Minat Demi Chef" });
    await p.getByRole("button", { name: "Jalankan simulasi" }).click();
    await expect(p.getByText("Cocok", { exact: true })).toBeVisible();
    await expect(p.getByText("Simulasi tidak berdampak apa pun")).toBeVisible();

    // 4) pesan pelanggan baru yang cocok → label terpasang pada chat yang benar; TIDAK ada pesan terkirim (mock Meta tidak menerima apa pun)
    await customerSays(p.request, "Halo, saya mau daftar Demi Chef kelas offline");
    const B = await openAs(browser, fx.pengelola, "/inbox");
    const q = B.page;
    await expect(q.locator(".conv").first()).toBeVisible({ timeout: 25_000 });
    await expect(q.locator(".conv .label-chip", { hasText: "Demi Chef Offline" }).first()).toBeVisible({ timeout: 25_000 });
    expect(await sends()).toHaveLength(0);
    await q.locator(".conv").first().click();
    const info = q.getByRole("complementary", { name: "Informasi percakapan" });
    const lbl = info.getByRole("region", { name: "Label chat" });
    await expect(lbl.getByText("Demi Chef Offline · otomatis")).toBeVisible();
    await expect(lbl.getByText(/tidak dikirim ke WhatsApp Business App maupun Halo AI/)).toBeVisible();
    await lbl.getByRole("button", { name: "Lihat riwayat label" }).click();
    await expect(lbl.getByText(/otomatis \(aturan "Minat Demi Chef" v\d+\)/)).toBeVisible();

    // 5) buat data pipeline DARI CHAT (relasi + channel terisi otomatis)
    const pl = info.getByRole("region", { name: "Data pipeline terkait chat" });
    await expect(pl.getByText("Belum ada data pipeline untuk chat ini.")).toBeVisible();
    await pl.getByRole("button", { name: "Buat data pipeline" }).click();
    await pl.locator("#cp-pl").selectOption({ label: "Kemitraan" });
    await pl.locator("#cp-title").fill("Tindak lanjut minat kelas offline");
    await pl.getByRole("button", { name: "Simpan" }).click();
    await expect(pl.getByText("Data pipeline dibuat.")).toBeVisible();
    await expect(pl.getByRole("link", { name: "Tindak lanjut minat kelas offline" })).toBeVisible();

    // 6) halaman pipeline: data tampil dengan tautan "Buka chat"; dua admin membuka data yang sama
    const list = await p.request.get("/api/v1/pipeline-items");
    const item = (await list.json()).items[0] as { id: string; version: number; chat: { linked: boolean; accessible: boolean; conversationId: string } };
    expect(item.chat).toMatchObject({ linked: true, accessible: true });
    await p.goto(`/pipeline?item=${item.id}`);
    await expect(p.getByRole("form", { name: "Ubah data pipeline" })).toBeVisible();
    await expect(p.getByRole("link", { name: "Buka chat" }).first()).toBeVisible();
    const A2 = await openAs(browser, fx.pengelola, `/pipeline?item=${item.id}`);
    const p2 = A2.page;
    await expect(p2.getByRole("form", { name: "Ubah data pipeline" })).toBeVisible();

    // 7) admin 1 mengubah status + PIC → tersimpan (v2); relasi chat tetap
    await p.locator("#pe-st").selectOption({ label: "Kebutuhan Digali (terbuka)" });
    await p.locator("#pe-pic").selectOption({ label: fx.inbox1.name });
    await p.getByRole("button", { name: "Simpan perubahan" }).click();
    await expect(p.getByText("Perubahan disimpan.")).toBeVisible();
    await expect(p.getByRole("heading", { name: /Data pipeline · v2/ })).toBeVisible();
    await expect(p.getByRole("link", { name: /Buka chat/ }).first()).toBeVisible();

    // 8) admin 2 (masih memegang v1) mengubah prioritas → KONFLIK terdeteksi, tidak ada penimpaan diam-diam
    await p2.locator("#pe-pr").selectOption({ label: "Tinggi" });
    await p2.getByRole("button", { name: "Simpan perubahan" }).click();
    const warn = p2.getByRole("status").filter({ hasText: "Konflik: data ini sudah diubah" });
    await expect(warn).toBeVisible();
    await expect(warn).toContainText("belum tersimpan");
    await expect(warn).toContainText("Kebutuhan Digali");
    const now = (await (await p.request.get(`/api/v1/pipeline-items/${item.id}`)).json()).item;
    expect(now).toMatchObject({ priority: "tidak_ada", statusName: "Kebutuhan Digali", assigneeName: fx.inbox1.name, version: 2 }); // perubahan admin 2 TIDAK tersimpan
    await p2.getByRole("button", { name: "Muat versi terbaru" }).click();
    await expect(p2.getByRole("heading", { name: /Data pipeline · v2/ })).toBeVisible();
    await expect(p2.locator("#pe-st")).toHaveValue(now.statusId);

    // 9) buka chat dari pipeline → inbox menampilkan percakapan yang benar
    await p.getByRole("link", { name: /Buka chat/ }).first().click();
    await expect(p).toHaveURL(new RegExp(`/inbox\\?c=${item.chat.conversationId}`));
    await expect(p.getByRole("log", { name: "Pesan" })).toContainText("Demi Chef kelas offline", { timeout: 25_000 });

    // 10) laporan + ekspor (teraudit; tanpa isi chat)
    await p.goto("/laporan");
    await p.getByRole("button", { name: "Tampilkan laporan" }).click();
    // Hitungan ABSOLUT: bergantung pada urutan berkas (lihat komentar di atas berkas) — golden-g4-ai.spec.ts menambah percakapan dan berjalan sesudah berkas ini.
    await expect(p.locator(".kpi", { hasText: "Percakapan baru" }).locator(".v")).toHaveText("1");
    await expect(p.getByText("Belum tersedia").first()).toBeVisible(); // eskalasi per alasan: jujur "Belum tersedia"
    const ymd = (x: Date) => x.toISOString().slice(0, 10);
    const f = ymd(new Date(Date.now() - 86_400_000)), t = ymd(new Date(Date.now() + 86_400_000));
    const csv = await p.request.get(`/api/v1/reports/export?dataset=pipeline&from=${f}&to=${t}`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    const body = await csv.text();
    expect(body).toContain("Tindak lanjut minat kelas offline");
    for (const secret of ["Peserta Uji", "Demi Chef kelas offline", E2E_CUSTOMER]) expect(body, secret).not.toContain(secret); // tanpa nama pelanggan, isi chat, atau nomor

    // 11) semua perubahan tercatat di audit
    await p.goto("/audit");
    for (const a of ["label.created", "label_rule.created", "label_rule.activated", "conversation.label_added", "pipeline_item.created", "pipeline_item.updated", "data.exported"]) await expect(p.getByText(a, { exact: true }).first()).toBeVisible();

    // sepanjang alur: tidak ada pesan keluar sama sekali (label tidak mengirim apa pun)
    expect(await sends()).toHaveLength(0);
    await A.ctx.close(); await A2.ctx.close(); await B.ctx.close();
  });
});
