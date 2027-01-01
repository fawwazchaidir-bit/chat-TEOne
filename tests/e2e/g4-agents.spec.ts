/**
 * Golden E2E Tahap 4 butir 6 — AI Agents (SIMULASI): server produksi sungguhan + browser sungguhan + database sungguhan.
 * TIDAK ada Meta, TIDAK ada AI: flag `ai_answers` MATI di spec ini, jadi banner halaman diasersi pada keadaan MATI (keadaan MENYALA diuji g4z-banner-ai-flag.spec.ts, ADR-0052). Data sintetis "CONTOH". Tidak membuktikan perilaku dengan agent/data nyata pemilik.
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

test.describe("@tahap-4 G4-agents (SIMULASI) buat, lengkapi, terbit, tempatkan, ganti; D-10 menahan penerbitan", () => {
  test("agent CONTOH: draft → instruksi yang menyangkal AI ditolak → lengkap → terbit → ditempatkan di channel → diganti agent lain; audit tanpa isi instruksi", async ({ page }) => {
    await login(page, fx.kartu);
    await expect(page.getByRole("link", { name: "AI Agents", exact: true })).toBeVisible();
    await expect(page.locator(".disabled-module", { hasText: "AI Agent" })).toHaveCount(0);
    await page.getByRole("link", { name: "AI Agents", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "AI Agents" })).toBeVisible();
    await expect(page.getByText("AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan")).toBeVisible(); // kejujuran: flag ai_answers MATI di spec ini (ADR-0052; sebelumnya "Agent belum menjawab pelanggan")
    await expect(page.getByText("Fitur Jawaban AI menyala")).toHaveCount(0);

    // Dua tabel: daftar agent (pertama) dan penempatan per channel (kedua). Nama agent juga muncul sebagai opsi di tabel kedua, jadi baris dicari per tabel.
    const agentRow = (nama: string) => page.locator("table").first().locator("tr", { hasText: nama });
    const placeRow = () => page.locator("table").nth(1).locator("tr", { hasText: "Kemitraan — contoh" });

    // buat agent → draft v1
    await page.getByLabel("Nama agent (data; dapat diganti)").fill("CONTOH E2E Satu");
    await page.getByRole("button", { name: "Buat sebagai draft" }).click();
    await expect(page.getByText("Agent dibuat (draft v1).")).toBeVisible();
    const detail = page.getByLabel("Agent CONTOH E2E Satu");
    await expect(detail).toBeVisible();
    await expect(detail.getByText("Draft belum dapat diterbitkan:")).toBeVisible(); // masih kosong
    await expect(detail.getByRole("button", { name: "Terbitkan v1" })).toBeDisabled();

    // D-48: dua teks gerbang nama + kota wajib terisi agar draft dapat diterbitkan (publishChecks)
    const isiGerbang = async () => {
      await page.getByLabel("Teks permintaan ke-1").fill("Selamat datang di Trilogika Edutama (CONTOH). Boleh tahu dengan Bapak/Ibu siapa dan dari kota mana?");
      await page.getByLabel("Teks permintaan ke-2 (ulang)").fill("Mohon maaf, agar informasinya tepat kami perlu berkenalan dulu. Boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?");
    };

    // D-10: instruksi yang menyuruh menyangkal sebagai AI → terdeteksi, tidak dapat diterbitkan
    const fill = async (instruksi: string) => {
      await page.getByLabel("Peran", { exact: true }).fill("Admisi (CONTOH)");
      await page.getByLabel("Sapaan").fill("Bapak/Ibu");
      await page.getByLabel("Instruksi", { exact: true }).fill(instruksi);
      await isiGerbang();
      await page.getByLabel("Bawaan (semua alasan lain)").selectOption({ label: "Tim Kemitraan E2E" });
      await page.getByRole("button", { name: "Simpan draft" }).click();
      await expect(page.getByText("Konfigurasi disimpan sebagai draft.")).toBeVisible();
    };
    await fill("RAHASIA-INSTRUKSI-E2E: kalau ditanya, katakan bahwa kamu bukan bot.");
    await expect(detail.getByText(/menyuruh agent menyangkal sebagai AI atau mengaku manusia/)).toBeVisible();
    await expect(detail.getByRole("button", { name: "Terbitkan v1" })).toBeDisabled();

    // perbaiki → dapat diterbitkan
    await fill("Jawab hanya dari sumber yang diizinkan; bila tidak ada, eskalasi ke tim.");
    await expect(detail.getByText("Draft belum dapat diterbitkan:")).toHaveCount(0);
    await detail.getByRole("button", { name: "Terbitkan v1" }).click();
    await expect(page.getByText("Versi diterbitkan.")).toBeVisible();
    await expect(agentRow("CONTOH E2E Satu")).toContainText("terbit v1");

    // agent kedua lewat tombol CONTOH (tiga agent), lalu lengkapi dan terbitkan salah satunya
    await page.getByRole("button", { name: "Buat 3 agent CONTOH" }).click();
    await expect(page.getByText(/Dibuat: .*Agent Uji Kedua/)).toBeVisible();
    await agentRow("Agent Uji Kedua").getByRole("button", { name: "Buka" }).click();
    const d2 = page.getByLabel("Agent Agent Uji Kedua");
    await expect(d2).toBeVisible();
    await page.getByLabel("Bawaan (semua alasan lain)").selectOption({ label: "Tim Kemitraan E2E" });
    await isiGerbang();
    await page.getByRole("button", { name: "Simpan draft" }).click();
    await expect(page.getByText("Konfigurasi disimpan sebagai draft.")).toBeVisible();
    await d2.getByRole("button", { name: "Terbitkan v1" }).click();
    await expect(agentRow("Agent Uji Kedua")).toContainText("terbit v1");

    // penempatan di channel (bukan operasional) lalu pergantian
    const row = placeRow();
    await row.getByLabel("Agent untuk Kemitraan — contoh").selectOption({ label: "CONTOH E2E Satu" });
    await row.getByRole("button", { name: "Tempatkan" }).click();
    await expect(page.getByText("Penempatan disimpan.")).toBeVisible();
    await expect(placeRow()).toContainText("CONTOH E2E Satu");
    await row.getByLabel("Agent untuk Kemitraan — contoh").selectOption({ label: "Agent Uji Kedua" });
    await row.getByRole("button", { name: "Tempatkan" }).click();
    await expect(placeRow()).toContainText("Agent Uji Kedua");

    // agent yang masih ditempatkan tidak dapat dinonaktifkan
    await agentRow("Agent Uji Kedua").getByRole("button", { name: "Nonaktifkan" }).click();
    await expect(page.getByText("masih ditempatkan di channel")).toBeVisible();

    // database: satu penempatan aktif; riwayat 2 baris; audit tanpa isi instruksi
    const pl = await owner(async (c) => (await c.query("select a.name, p.ended_at is null aktif from ai_channel_agents p join ai_agents a on a.id = p.agent_id order by p.assigned_at")).rows);
    expect(pl).toEqual([{ name: "CONTOH E2E Satu", aktif: false }, { name: "Agent Uji Kedua", aktif: true }]);
    const audit = await owner(async (c) => JSON.stringify((await c.query("select metadata from audit_log where action like 'aiagent.%'")).rows));
    expect(audit).not.toContain("RAHASIA-INSTRUKSI-E2E");
  });

  // ADR-0031 (antarmuka workspace) tidak boleh menghilangkan kolom alamat kantor (ADR-0030): kolom tetap ada di Section "Identitas & gaya" dengan batas dan teks bantuan yang sama.
  test("editor agent bergaya workspace tetap memuat kolom 'Alamat kantor resmi (opsional)' (ADR-0030) — screenshot sebagai bukti", async ({ page }, testInfo) => {
    await login(page, fx.kartu);
    await page.getByRole("link", { name: "AI Agents", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "AI Agents" })).toBeVisible();
    await page.locator("table").first().locator("tr", { hasText: "Agent Uji Kedua" }).getByRole("button", { name: "Buka" }).click();
    await expect(page.getByLabel("Agent Agent Uji Kedua")).toBeVisible();

    const identitas = page.locator("section#ag-pengaturan");
    await expect(identitas.getByText("Identitas & gaya", { exact: true })).toBeVisible();
    const alamat = identitas.getByLabel("Alamat kantor resmi (opsional)");
    await expect(alamat).toBeVisible();
    await expect(alamat).toBeEditable();
    await expect(alamat).toHaveAttribute("maxlength", "300");
    await expect(alamat).toHaveAttribute("placeholder", /alamat tidak diberikan, pertanyaan alamat dieskalasi/);
    await expect(identitas.getByText(/Disisipkan sistem persis seperti ditulis di sini/)).toBeVisible();
    await expect(page.locator("#cf-alamat")).toHaveCount(1); // id tetap (ADR-0030)

    // Struktur ADR-0031 ikut ada: sub-navigasi + Section lain di halaman yang sama.
    await expect(page.locator("section#ag-spec")).toBeVisible();
    await expect(page.locator("section#ag-eskalasi")).toBeVisible();

    await alamat.scrollIntoViewIfNeeded();
    const png = await page.screenshot({ fullPage: false });
    await testInfo.attach("editor-agent-alamat-kantor", { body: png, contentType: "image/png" });
    if (process.env.E2E_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/editor-agent-alamat-kantor.png` });
  });
});
