/**
 * E2E (ADR-0035, SIMULASI): cari isi pesan dari kolom pencarian daftar, cari pesan di dalam percakapan (sorotan + penghitung), sematkan, dan tandai belum dibaca —
 * di server produksi sungguhan + browser sungguhan. Meta = MOCK; tidak membuktikan integrasi Meta/AI nyata. Dijalankan SETELAH g3.spec.ts dan membersihkan
 * penanda pribadinya di akhir agar spec lain tidak terpengaruh.
 */
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Browser } from "@playwright/test";
import { Client } from "pg";
import { E2E_CUSTOMER, E2E_ENV, E2E_OWNER_URL, E2E_PHONE_ID, E2E_WABA, FIXTURE_FILE } from "./env";

type Cred = { email: string; password: string };
const fx = JSON.parse(readFileSync(FIXTURE_FILE, "utf8")) as { inbox1: Cred; inbox2: Cred };
const sign = (raw: string) => `sha256=${createHmac("sha256", E2E_ENV.META_APP_SECRET).update(raw).digest("hex")}`;
const meta = { display_phone_number: "15550000009", phone_number_id: E2E_PHONE_ID };
async function customerSays(request: APIRequestContext, text: string) {
  const id = `wamid.e2e.g3z.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: E2E_WABA, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: meta, contacts: [{ profile: { name: "Peserta Uji" }, wa_id: E2E_CUSTOMER }], messages: [{ from: E2E_CUSTOMER, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }] } }] }] });
  const r = await request.post("/api/webhooks/whatsapp", { data: raw, headers: { "content-type": "application/json", "x-hub-signature-256": sign(raw) } });
  expect(r.status()).toBe(200);
}
async function openAs(browser: Browser, u: Cred) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(u.email);
  await page.getByLabel("Kata sandi").fill(u.password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/inbox");
  return { ctx, page };
}
async function setFlag(on: boolean) {
  const c = new Client({ connectionString: E2E_OWNER_URL });
  await c.connect();
  try { await c.query("insert into feature_flag_overrides(key, enabled) values('inbox',$1) on conflict (key) do update set enabled = excluded.enabled", [on]); } finally { await c.end(); }
}
test.beforeAll(async () => { await setFlag(true); });
test.afterAll(async () => { await setFlag(false); });

test.describe("@tahap-3 ADR-0035 (SIMULASI) cari isi pesan, cari di percakapan, sematkan, tandai belum dibaca", () => {
  test("alur lengkap di browser; penanda bersifat pribadi", async ({ browser }) => {
    const a1 = await openAs(browser, fx.inbox1), a2 = await openAs(browser, fx.inbox2);
    const p = a1.page;
    await customerSays(p.request, "Saya tertarik sertifikasi tata-boga BNSP gelombang e2e");
    await customerSays(p.request, "Terima kasih, sampai jumpa");
    await expect(p.locator(".conv").first()).toBeVisible({ timeout: 25_000 });

    // 1) kolom pencarian daftar mencari ISI pesan dan menampilkan potongan yang cocok (disorot)
    const box = p.getByLabel("Cari nama, nomor, atau isi pesan");
    await box.fill("tata-boga");
    await expect(p.locator(".conv .match")).toContainText("Cocok di pesan:", { timeout: 10_000 });
    await expect(p.locator(".conv .match mark.hl").first()).toHaveText(/tata-boga/i);
    await box.fill("");
    await expect(p.locator(".conv .match")).toHaveCount(0);

    // 2) buka percakapan → cari pesan di dalamnya: penghitung, sorotan, dan tombol tutup
    await p.locator(".conv").first().click();
    await expect(p.getByRole("log", { name: "Pesan" })).toContainText("Terima kasih, sampai jumpa");
    await p.getByRole("button", { name: "Cari pesan di percakapan ini" }).click();
    await p.getByLabel("Kata kunci pesan").fill("gelombang");
    await expect(p.locator(".msgsearch .count")).toHaveText(/1 dari \d+/, { timeout: 10_000 });
    await expect(p.locator(".thread-body mark.hl").first()).toHaveText(/gelombang/i);
    await expect(p.locator(".thread-body .msg.focus")).toHaveCount(1);
    await p.getByLabel("Kata kunci pesan").fill("tidak-ada-di-percakapan-ini");
    await expect(p.locator(".msgsearch .count")).toHaveText("Tidak ada hasil", { timeout: 10_000 });
    await p.getByRole("button", { name: "Tutup pencarian" }).click();
    await expect(p.locator(".msgsearch")).toHaveCount(0);
    await expect(p.locator(".thread-body mark.hl")).toHaveCount(0);

    // 3) sematkan: tombol berubah, ikon sematan di daftar
    await p.getByRole("button", { name: "Sematkan percakapan", exact: true }).click();
    await expect(p.getByRole("button", { name: "Sematkan percakapan", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(p.locator(".conv").first().locator(".pin-ic")).toBeVisible();

    // 4) tandai belum dibaca: percakapan ditutup, daftar memberi penanda; bertahan setelah muat ulang
    await p.getByRole("button", { name: "Tandai belum dibaca" }).click();
    await expect(p.getByText("Pilih percakapan untuk mulai")).toBeVisible();
    await expect(p.locator(".conv").first()).toContainText("Belum dibaca");
    await p.reload();
    await expect(p.locator(".conv").first()).toContainText("Belum dibaca", { timeout: 15_000 });
    await expect(p.locator(".conv").first().locator(".pin-ic")).toBeVisible();

    // 5) pribadi: admin lain tidak melihat sematan/penanda itu
    await expect(a2.page.locator(".conv").first()).toBeVisible({ timeout: 25_000 });
    await expect(a2.page.locator(".conv .pin-ic")).toHaveCount(0);
    await expect(a2.page.locator(".conv").first()).not.toContainText("Belum dibaca");

    // 6) membuka percakapan menghapus penanda belum dibaca; sematan dilepas (bersihkan agar spec lain tidak terpengaruh)
    await p.locator(".conv").first().click();
    await expect(p.getByRole("button", { name: "Sematkan percakapan", exact: true })).toHaveAttribute("aria-pressed", "true");
    await p.getByRole("button", { name: "Sematkan percakapan", exact: true }).click();
    await expect(p.getByRole("button", { name: "Sematkan percakapan", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(p.locator(".conv .pin-ic")).toHaveCount(0);
    await expect(p.locator(".conv").first()).not.toContainText("Belum dibaca");
    await a1.ctx.close(); await a2.ctx.close();
  });
});
