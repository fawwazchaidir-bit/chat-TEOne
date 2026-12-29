/**
 * @tahap-5 G5-06 (SIMULASI — server produksi + browser sungguhan): UI peran menandai izin Tahap 5 "Fitur belum menyala" selama feature flag `labels_pipelines` mati, dan penanda hilang
 * saat flag menyala. Hanya PENANDA: izin tetap dapat diberikan dan penegakan server tidak berubah (API fiturnya menjawab 404; ditegaskan per izin di tests/integration/tahap5-g5-06-izin-fitur-belum-menyala.test.ts).
 * Sejak PR B2 (P108-6) izin follow-up (followup.manage/followup.control) juga bertanda, dengan flag `follow_up` yang selalu mati di e2e; keduanya dihitung terpisah (FOLLOW_UP_PERMISSIONS).
 * Sejak PR C (S-6) tiga izin template (template.view/sync/send) juga bertanda, dengan flag `template_whatsapp` (terpisah dari labels_pipelines dan follow_up); dihitung terpisah (TEMPLATE_PERMISSIONS)
 * dan flag itu ikut dinyalakan sementara di spec ini lalu DIMATIKAN lagi (beforeAll/afterAll). Keterangan di editor izin menjelaskan keadaan PER fitur (kamus `src/components/feature-off-state.ts`).
 * Cakupan: HANYA halaman /peran. Halaman /pengguna/[id] (editor izin per pengguna) belum dirender di browser; ia hanya dijaga asersi statis di tes integrasi itu.
 * Berjalan sebelum g6.spec.ts (urutan alfabet): flag dinyalakan sementara oleh spec ini lalu DIMATIKAN lagi di akhir (juga bila gagal), agar G6 dan spec lain tetap memeriksa "fitur mati".
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_OWNER_URL, FIXTURE_FILE } from "./env";

type Cred = { email: string; password: string };
const fx = JSON.parse(readFileSync(FIXTURE_FILE, "utf8")) as { peran: Cred };
const T5_PERMISSIONS = 13; // label.view/apply/manage, labelrule.view/manage/simulate, pipeline.view/create/update/archive/manage, report.view, data.export (ADR-0012 §5)
// P108-6 (Tahap 6 PR B2; ADR-0048): followup.manage dan followup.control bertanda flag `follow_up`. Flag itu TIDAK pernah dinyalakan oleh spec e2e mana pun (bawaan MATI), jadi dua penanda ini
// selalu ada di editor peran; spec ini hanya menghitungnya terpisah supaya penanda Tahap 5 (yang flag-nya dinyalakan/dimatikan di sini) tetap diperiksa persis.
const FOLLOW_UP_PERMISSIONS = 2;
// S-6 (Tahap 6 PR C): template.view/template.sync/template.send bertanda flag `template_whatsapp`. Flag itu dinyalakan sementara di spec ini (lihat siklus di bawah) dan selalu dikembalikan MATI.
const TEMPLATE_PERMISSIONS = 3;

async function setFlag(on: boolean, key = "labels_pipelines") {
  const c = new Client({ connectionString: E2E_OWNER_URL });
  await c.connect();
  try { await c.query("insert into feature_flag_overrides(key, enabled) values($1,$2) on conflict (key) do update set enabled = excluded.enabled", [key, on]); } finally { await c.end(); }
}
async function login(page: Page, u: Cred) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(u.email);
  await page.getByLabel("Kata sandi").fill(u.password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}
test.beforeAll(async () => { await setFlag(false); await setFlag(false, "template_whatsapp"); });
test.afterAll(async () => { await setFlag(false); await setFlag(false, "template_whatsapp"); });
test.describe.configure({ mode: "serial" });

test.describe("@tahap-5 G5-06 (SIMULASI) izin Tahap 5 ditandai 'Fitur belum menyala' di UI peran selama flag mati", () => {
  test("flag mati: 13 izin Tahap 5 + 2 izin follow-up + 3 izin template bertanda (teks), izin lain tidak; keterangan tampil per fitur; flag menyala: penanda flag itu saja hilang; mati lagi: kembali", async ({ page }) => {
    await login(page, fx.peran);
    const open = async () => {
      await page.goto("/peran");
      await expect(page.getByRole("heading", { level: 1, name: "Peran & izin" })).toBeVisible();
      const d = page.locator("details", { hasText: "Pengelola Tahap 5 E2E" }).first(); // peran awal contoh yang memuat banyak izin; editor mencantumkan SEMUA izin
      await d.locator("summary").click();
      return d;
    };
    const badges = (d: ReturnType<Page["locator"]>) => d.locator("span.badge", { hasText: /^Fitur belum menyala$/ });

    // flag mati
    let d = await open();
    await expect(badges(d)).toHaveCount(T5_PERMISSIONS + FOLLOW_UP_PERMISSIONS + TEMPLATE_PERMISSIONS);
    await expect(d.getByRole("note")).toContainText("Fitur belum menyala");
    await expect(d.getByRole("note")).toContainText("labels_pipelines"); // keterangan menyebut feature flag yang harus menyala (nilai dari server)
    await expect(d.getByRole("note")).toContainText("follow_up"); // P108-6: flag izin follow-up disebut juga
    await expect(d.getByRole("note")).toContainText("template_whatsapp"); // S-6: flag izin template disebut juga (flag TERPISAH dari follow_up)
    // redaksi keterangan tepat per permukaan (R3C-04): bukan klaim 404 untuk semuanya
    await expect(d.getByRole("note")).toContainText("API fiturnya menjawab 404");
    await expect(d.getByRole("note")).toContainText("tampilan terkait di inbox kosong"); // kalimat labels_pipelines (chip/filter label di inbox kosong)
    await expect(d.getByRole("note")).toContainText('"Belum tersedia"'); // kalimat template_whatsapp/follow_up: permukaannya menampilkan "Belum tersedia"
    for (const key of ["label.view", "pipeline.manage", "report.view", "data.export"]) await expect(d.locator("tr", { hasText: key }).locator("span.badge", { hasText: /^Fitur belum menyala$/ })).toHaveCount(1);
    for (const key of ["followup.manage", "followup.control"]) await expect(d.locator("tr", { hasText: key }).locator("span.badge", { hasText: /^Fitur belum menyala$/ })).toHaveCount(1); // P108-6
    for (const key of ["template.view", "template.sync", "template.send"]) await expect(d.locator("tr", { hasText: key }).locator("span.badge", { hasText: /^Fitur belum menyala$/ })).toHaveCount(1); // S-6
    // izin cadangan template_followup.manage (available:false) tetap hanya "Belum tersedia", TANPA penanda flag (fitur di baliknya tidak ada sama sekali)
    await expect(d.locator("tr", { hasText: "template_followup.manage" }).locator("span.badge", { hasText: /^Fitur belum menyala$/ })).toHaveCount(0);
    await expect(d.locator("tr", { hasText: "template_followup.manage" }).locator("span.badge", { hasText: /^Belum tersedia$/ })).toHaveCount(1);
    for (const key of ["user.manage", "chat.reply", "channel.view"]) await expect(d.locator("tr", { hasText: key }).locator("span.badge", { hasText: /^Fitur belum menyala$/ })).toHaveCount(0); // izin lain tidak ditandai
    // pemberian izin tetap dimungkinkan (hanya penanda): kotak centang izin Tahap 5 tidak dinonaktifkan oleh penanda
    await expect(d.getByRole("checkbox", { name: /Berikan Lihat label/ })).toBeEnabled();

    // flag menyala → penanda Tahap 5 hilang (penanda izin follow-up dan template tetap: flag follow_up dan template_whatsapp tidak dinyalakan di sini)
    await setFlag(true);
    d = await open();
    await expect(badges(d)).toHaveCount(FOLLOW_UP_PERMISSIONS + TEMPLATE_PERMISSIONS);
    for (const key of ["label.view", "pipeline.manage", "report.view", "data.export"]) await expect(d.locator("tr", { hasText: key }).locator("span.badge", { hasText: /^Fitur belum menyala$/ })).toHaveCount(0);
    await expect(d.getByRole("note")).toHaveCount(1);
    await expect(d.getByRole("note")).not.toContainText("labels_pipelines"); // keterangan tinggal untuk flag yang masih mati
    await expect(d.getByRole("note")).not.toContainText("inbox kosong"); // kalimat labels_pipelines hilang bersama flag-nya; follow_up/template_whatsapp tidak meminjamnya (S-6)
    await expect(d.getByRole("note")).toContainText("follow_up");
    await expect(d.getByRole("note")).toContainText("template_whatsapp");
    await expect(d.getByRole("note")).toContainText('"Belum tersedia"');

    // template_whatsapp ikut menyala → hanya tiga penanda template yang hilang (independen dari follow_up); sisa: dua penanda follow-up
    await setFlag(true, "template_whatsapp");
    d = await open();
    await expect(badges(d)).toHaveCount(FOLLOW_UP_PERMISSIONS);
    for (const key of ["template.view", "template.sync", "template.send"]) await expect(d.locator("tr", { hasText: key }).locator("span.badge", { hasText: /^Fitur belum menyala$/ })).toHaveCount(0);
    for (const key of ["followup.manage", "followup.control"]) await expect(d.locator("tr", { hasText: key }).locator("span.badge", { hasText: /^Fitur belum menyala$/ })).toHaveCount(1);
    await expect(d.getByRole("note")).not.toContainText("template_whatsapp");
    await expect(d.getByRole("note")).toContainText("follow_up");

    // dimatikan lagi → kembali
    await setFlag(false);
    await setFlag(false, "template_whatsapp");
    d = await open();
    await expect(badges(d)).toHaveCount(T5_PERMISSIONS + FOLLOW_UP_PERMISSIONS + TEMPLATE_PERMISSIONS);
  });
});
