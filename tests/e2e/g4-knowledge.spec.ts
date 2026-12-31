/**
 * Golden E2E Tahap 4 butir 5 — Knowledge (SIMULASI): server produksi sungguhan + browser sungguhan + database sungguhan.
 * TIDAK ada Meta, TIDAK ada AI: flag `ai_answers` MATI di spec ini, jadi banner halaman diasersi pada keadaan MATI (keadaan MENYALA diuji g4z-banner-ai-flag.spec.ts, ADR-0052). Data sintetis "CONTOH". Tidak membuktikan perilaku dengan dokumen nyata pemilik.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_OWNER_URL, FIXTURE_FILE } from "./env";

type Cred = { email: string; password: string };
const fx = JSON.parse(readFileSync(FIXTURE_FILE, "utf8")) as { kartu: Cred };

async function owner<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: E2E_OWNER_URL });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
async function login(page: Page, u: Cred) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(u.email);
  await page.getByLabel("Kata sandi").fill(u.password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test.beforeAll(async () => { await owner((c) => c.query("insert into feature_flag_overrides(key, enabled) values('ai_agents', true) on conflict (key) do update set enabled = true")); });
test.afterAll(async () => { await owner((c) => c.query("insert into feature_flag_overrides(key, enabled) values('ai_agents', false) on conflict (key) do update set enabled = false")); });
test.describe.configure({ mode: "serial" });

test.describe("@tahap-4 G4-knowledge (SIMULASI) teks, berkas, penolakan berkas rusak, terbit, arsip", () => {
  test("teks langsung → siap ditinjau → terbit (Aktif); unggah TXT berhasil; PDF rusak tersimpan sebagai 'Gagal diproses' dengan alasan; arsip", async ({ page }) => {
    await login(page, fx.kartu);
    await page.getByRole("link", { name: "Knowledge", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Knowledge" })).toBeVisible();
    await expect(page.getByText("AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan")).toBeVisible(); // kejujuran: flag ai_answers MATI di spec ini (ADR-0052; sebelumnya "Knowledge belum dipakai AI")
    await expect(page.getByText("Fitur Jawaban AI menyala")).toHaveCount(0);

    // teks langsung
    await page.getByLabel("Judul").first().fill("CONTOH E2E Panduan");
    await page.getByLabel("Isi", { exact: true }).fill("Panduan fiktif untuk uji E2E.\n\nPendaftaran gelombang berikutnya akan dibuka.");
    await page.getByRole("button", { name: "Simpan sebagai draft" }).click();
    const row = page.locator("tr", { hasText: "CONTOH E2E Panduan" });
    await expect(row).toContainText("Siap ditinjau");
    await expect(row).toContainText("CONTOH"); // penanda CONTOH
    await row.getByRole("button", { name: "Terbitkan v1" }).click();
    await expect(row).toContainText("Aktif");
    await expect(row).toContainText("terbit v1");

    // TXT
    await page.getByLabel("Judul").first().fill("CONTOH E2E Berkas TXT");
    await page.getByLabel("Jenis").selectOption("txt");
    await page.getByLabel(/^Berkas TXT/).setInputFiles({ name: "panduan.txt", mimeType: "text/plain", buffer: Buffer.from("Isi berkas TXT fiktif.", "utf8") });
    await page.getByRole("button", { name: "Simpan sebagai draft" }).click();
    await expect(page.locator("tr", { hasText: "CONTOH E2E Berkas TXT" })).toContainText("Siap ditinjau");

    // PDF rusak: bukan galat halaman; tersimpan sebagai gagal dengan alasan yang dapat dibaca
    await page.getByLabel("Judul").first().fill("CONTOH E2E PDF Rusak");
    await page.getByLabel("Jenis").selectOption("pdf");
    await page.getByLabel(/^Berkas PDF/).setInputFiles({ name: "rusak.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nbukan pdf sungguhan", "utf8") });
    await page.getByRole("button", { name: "Simpan sebagai draft" }).click();
    const bad = page.locator("tr", { hasText: "CONTOH E2E PDF Rusak" });
    await expect(bad).toContainText("Gagal diproses");
    await expect(bad).toContainText("tidak sesuai jenisnya");
    await expect(bad.getByRole("button", { name: /Terbitkan/ })).toHaveCount(0); // yang gagal tidak dapat diterbitkan

    // arsip
    await page.locator("tr", { hasText: "CONTOH E2E Berkas TXT" }).getByRole("button", { name: "Arsipkan" }).click();
    await expect(page.locator("tr", { hasText: "CONTOH E2E Berkas TXT" })).toContainText("Diarsipkan");

    // database: status akhir, isi hanya pada yang berhasil, audit tanpa isi dokumen
    const rows = await owner(async (c) => (await c.query("select s.title, s.status, v.status vs, v.content_text is not null has_text, v.error_category from knowledge_sources s join knowledge_source_versions v on v.source_id = s.id order by s.title collate \"C\"")).rows);
    expect(rows).toEqual([
      { title: "CONTOH E2E Berkas TXT", status: "diarsipkan", vs: "draft", has_text: true, error_category: null },
      { title: "CONTOH E2E PDF Rusak", status: "gagal", vs: "draft", has_text: false, error_category: "format_tidak_valid" },
      { title: "CONTOH E2E Panduan", status: "aktif", vs: "terbit", has_text: true, error_category: null },
    ]);
    const audit = await owner(async (c) => JSON.stringify((await c.query("select metadata from audit_log where action like 'knowledge.%'")).rows));
    expect(audit).not.toContain("Pendaftaran gelombang");
    expect(audit).not.toContain("Isi berkas TXT");
  });
});
