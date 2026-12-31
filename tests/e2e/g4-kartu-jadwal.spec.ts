/**
 * Golden E2E Tahap 4 butir 3 — Kartu Program & Jadwal Aktif (SIMULASI): server produksi sungguhan + browser sungguhan + database sungguhan.
 * TIDAK ada Meta, TIDAK ada AI: flag `ai_answers` MATI di spec ini, jadi banner Kartu Program dan Jadwal Aktif diasersi pada keadaan MATI (keadaan MENYALA diuji g4z-banner-ai-flag.spec.ts, ADR-0052). Data sintetis "CONTOH". Hasil di sini tidak membuktikan perilaku dengan data nyata pemilik.
 *
 * KETERGANTUNGAN URUTAN BERKAS (Playwright `workers: 1`; urutan alfabet): berkas ini mengasersi hitungan ABSOLUT tabel `program_cards` (0) dan `program_batches` (0 → 1) pada database E2E yang dipakai bersama.
 * Spec yang menyemai kartu/jadwal (golden-g4-ai.spec.ts, G4I-11) HARUS berjalan SESUDAH berkas ini dan seed-nya tidak dibersihkan; jangan mengganti nama spec penyemai menjadi nama yang berurutan lebih awal
 * daripada "g4-kartu-jadwal", dan jangan menambah spec penyemai kartu/jadwal yang berurutan sebelumnya.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_OWNER_URL, FIXTURE_FILE } from "./env";

type Cred = { email: string; password: string };
const fx = JSON.parse(readFileSync(FIXTURE_FILE, "utf8")) as { kartu: Cred };
// Salinan judul kolom template pemilik (unit test tahap4-batches-units mengunci kesamaannya dengan kode).
const HEADER = "KODE,Kode batch,Program,Skema,Kota,Status,Cut-off,Tanggal diklat,Durasi & jam diklat,Tanggal uji kompetensi,Lokasi uji,Metode,Investasi,DP,Kuota,Link pendaftaran,Flyer,Catatan internal";
const row = (o: Record<string, string>) => HEADER.split(",").map((c) => o[c] ?? "").join(",");
const CARD = "# [KARTU PROGRAM] CONTOH-E2E — Program Fiktif E2E\n\nKode program: CONTOH-E2E | Tipe: TERJADWAL | Aturan harga: LANGSUNG\nVersi 1.0 | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2099 | Pemilik: Tim Uji\n\nKartu fiktif untuk uji E2E.\n";
const GOOD = row({ KODE: "CONTOH-E2E", "Kode batch": "CONTOH-001", Program: "Program Fiktif E2E", Status: "Buka", "Cut-off": "2099-01-15 23:59 WIB", "Tanggal diklat": "20-21 Jan 2099", Investasi: "Rp1.000.000", DP: "Rp500.000", "Link pendaftaran": "https://contoh.invalid/daftar" });
const BAD = row({ KODE: "CONTOH-E2E", "Kode batch": "CONTOH-002", Status: "Dibuka", "Cut-off": "15/01/2099" });

async function owner<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: E2E_OWNER_URL });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
const count = (table: string) => owner(async (c) => (await c.query(`select count(*)::int n from ${table}`)).rows[0].n as number);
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

test.describe("@tahap-4 G4-kartu (SIMULASI) impor kartu dan jadwal: pratinjau, penolakan baris, terbit, tutup", () => {
  test("kartu: periksa tanpa menyimpan → terapkan sebagai draft → terbitkan; jadwal: baris salah ditolak dengan alasan, terapkan yang diterima saja, terbitkan (Terbuka), lalu Penuh", async ({ page }) => {
    await login(page, fx.kartu);
    // menu: Kartu Program, Jadwal Aktif, dan Knowledge tersedia (butir 5); tidak ada lagi entri gabungan "belum tersedia" untuk ketiganya
    await expect(page.getByRole("link", { name: "Kartu Program", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Jadwal Aktif" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Knowledge", exact: true })).toBeVisible();
    await expect(page.locator(".disabled-module", { hasText: "Knowledge" })).toHaveCount(0);

    // ── kartu ──
    await page.goto("/kartu-program");
    await expect(page.getByRole("heading", { level: 1, name: "Kartu Program" })).toBeVisible();
    await expect(page.getByText("AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan")).toBeVisible(); // kejujuran: flag ai_answers MATI di spec ini (ADR-0052; sebelumnya "belum dipakai AI")
    await expect(page.getByText("Fitur Jawaban AI menyala")).toHaveCount(0);
    await page.getByLabel("Isi kartu (tempel atau pilih berkas)").fill(CARD);
    await page.getByRole("button", { name: "Periksa (tidak menyimpan)" }).click();
    await expect(page.getByText("Pratinjau: Kartu baru (disimpan sebagai draft)")).toBeVisible();
    // Hitungan ABSOLUT pada tabel bersama: bergantung pada urutan berkas (lihat komentar di atas berkas).
    expect(await count("program_cards")).toBe(0); // pratinjau tidak menulis
    await page.getByRole("button", { name: "Terapkan impor" }).click();
    await expect(page.getByText("Impor diterapkan.")).toBeVisible();
    const kartuRow = page.locator("tr", { hasText: "CONTOH-E2E" });
    await expect(kartuRow).toContainText("Draft");
    await expect(kartuRow).toContainText("CONTOH"); // penanda CONTOH
    await kartuRow.getByRole("button", { name: "Terbitkan v1" }).click();
    await expect(kartuRow).toContainText("Aktif");
    await expect(kartuRow).toContainText("terbit v1");

    // ── jadwal ──
    await page.goto("/jadwal-aktif");
    await expect(page.getByRole("heading", { level: 1, name: "Jadwal Aktif" })).toBeVisible();
    await expect(page.locator("strong", { hasText: "Status efektif dihitung sistem" })).toBeVisible();
    await expect(page.getByText("AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan")).toBeVisible(); // ADR-0052: banner Jadwal Aktif juga mengikuti flag (MATI di spec ini; sebelumnya tidak diasersi)
    await page.getByLabel("Isi CSV (tempel atau pilih berkas)").fill(`${HEADER}\n${GOOD}\n${BAD}\n`);
    await page.getByRole("button", { name: "Periksa (tidak menyimpan)" }).click();
    await expect(page.getByText("Diterima 1 · ditolak 1")).toBeVisible();
    await expect(page.locator("tr", { hasText: "CONTOH-002" })).toContainText("Ditolak");
    await expect(page.locator("tr", { hasText: "CONTOH-002" })).toContainText("Status");
    expect(await count("program_batches")).toBe(0);
    // satu baris ditolak → tanpa persetujuan eksplisit tidak ada yang diterapkan
    await page.getByRole("button", { name: "Terapkan impor" }).click();
    await expect(page.getByText("1 baris ditolak; tidak ada yang diterapkan")).toBeVisible();
    expect(await count("program_batches")).toBe(0);
    await page.getByLabel(/terapkan hanya baris yang diterima/).check();
    await page.getByRole("button", { name: "Terapkan impor" }).click();
    await expect.poll(() => count("program_batches")).toBe(1);
    const jRow = page.locator("tbody tr", { hasText: "CONTOH-001" }).last();
    await expect(jRow).toContainText("Draft");
    await expect(jRow).toContainText("CONTOH");
    await expect(jRow).toContainText("2099-01-15 23:59 WIB");
    await expect(jRow).toContainText("Terbuka"); // status efektif dihitung sistem …
    await expect(jRow).not.toContainText("ditawarkan"); // … tetapi draft TIDAK ditawarkan
    // terbitkan
    await jRow.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Terbitkan terpilih (1)" }).click();
    await expect(page.getByText("1 baris diterbitkan")).toBeVisible();
    await expect(jRow).toContainText("Terbit");
    await expect(jRow).toContainText("ditawarkan");
    // tutup cepat: Penuh tetap terbit, tidak lagi ditawarkan
    await jRow.getByRole("button", { name: "Penuh" }).click();
    await expect(jRow).toContainText("Penuh");
    await expect(jRow).toContainText("Terbit");
    await expect(jRow).not.toContainText("ditawarkan");
    // pembuktian di database: penerbit tercatat dan audit tidak memuat isi sel
    const db = await owner(async (c) => ({
      b: (await c.query("select publish_status, manual_status, published_by is not null as pb from program_batches")).rows[0],
      a: (await c.query("select action from audit_log where action like 'programbatch.%' or action like 'programcard.%' order by id desc limit 8")).rows.map((r) => r.action as string),
    }));
    expect(db.b).toEqual({ publish_status: "terbit", manual_status: "penuh", pb: true });
    expect(db.a).toEqual(expect.arrayContaining(["programbatch.imported", "programbatch.published", "programbatch.updated", "programcard.imported", "programcard.published"]));
  });
});
