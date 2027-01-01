/**
 * E2E Tahap 4 (ADR-0052) — banner halaman sumber AI MENGIKUTI flag `ai_answers` dari server (SIMULASI): server produksi sungguhan + browser sungguhan + database sungguhan.
 * TIDAK ada Meta, TIDAK ada AI, TIDAK ada pesan masuk, TIDAK ada agent ditempatkan, TIDAK ada seed kartu/jadwal: spec ini hanya MEMBACA keempat halaman (AI Agents, Knowledge, Kartu Program, Jadwal Aktif)
 * pada tiga keadaan flag (MATI → MENYALA → MATI lagi, dibalik lewat database pemilik lalu halaman dimuat ulang; flag dibaca server pada setiap permintaan, tanpa restart).
 *
 * Batas jujur: banner menyala MENJELASKAN SYARAT pemakaian sumber; ia bukan bukti bahwa AI menjawab di sebuah chat (AGENTS.md §3.7). Karena itu keadaan menyala juga diasersi TIDAK memuat klaim "AI aktif",
 * "sudah menjawab", "terbukti", "terhubung". Bukti nyata (Meta/AI sungguhan) ada di rencana uji nyata Gate 4, bukan di sini.
 *
 * URUTAN BERKAS (Playwright `workers: 1`; alfabet): "g4z-" berjalan SESUDAH ketiga spec g4-* (hitungan absolut `program_cards`/`program_batches` di g4-kartu-jadwal tidak terganggu: spec ini tidak menulis kartu/jadwal) dan
 * SEBELUM g5-peran-fitur dan golden-g4-ai (yang menyalakan `ai_answers` sendiri). Keadaan awal flag `ai_agents` dan `ai_answers` DISIMPAN lalu DIKEMBALIKAN PERSIS (baris dihapus bila semula tidak ada) di `afterAll`.
 */
import { mkdirSync, readFileSync } from "node:fs";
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
const setFlag = (key: string, on: boolean) => owner((c) => c.query("insert into feature_flag_overrides(key, enabled) values($1,$2) on conflict (key) do update set enabled = $2", [key, on]));
const readFlag = (key: string) => owner(async (c) => { const r = await c.query("select enabled from feature_flag_overrides where key = $1", [key]); return r.rows.length ? (r.rows[0].enabled as boolean) : null; });

const FLAGS = ["ai_agents", "ai_answers"] as const;
const semula: Record<string, boolean | null> = {};

test.beforeAll(async () => {
  for (const k of FLAGS) semula[k] = await readFlag(k);
  await setFlag("ai_agents", true);
  await setFlag("ai_answers", false);
});
test.afterAll(async () => {
  // Kembalikan PERSIS keadaan semula (juga bila tes gagal): baris yang semula tidak ada dihapus, bukan dibiarkan bernilai false.
  for (const k of FLAGS) {
    if (semula[k] === null || semula[k] === undefined) await owner((c) => c.query("delete from feature_flag_overrides where key = $1", [k]));
    else await setFlag(k, semula[k]!);
  }
});
test.describe.configure({ mode: "serial" });

const MATI = "AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan";
const MENYALA = "Fitur Jawaban AI menyala";
const HALAMAN = [
  { path: "/ai-agents", h1: "AI Agents" },
  { path: "/knowledge", h1: "Knowledge" },
  { path: "/kartu-program", h1: "Kartu Program" },
  { path: "/jadwal-aktif", h1: "Jadwal Aktif" },
] as const;
/** Penanda teks banner lama (benar hanya sebelum pipeline jawab ada): tidak boleh tampil pada keadaan apa pun. */
const USANG = ["Minggu 3", "belum menjawab pelanggan", "belum dipakai AI", "dibuat pada tahap berikutnya", "AI belum memakainya", "kelak", "pipeline jawab dibuat"];
/** Klaim yang tidak boleh ada pada keadaan menyala: flag menyala bukan bukti AI aktif/menjawab (AGENTS §3.7). */
const KLAIM = [/\bAI\s+(?:kini\s+|sudah\s+|sedang\s+)?aktif\b/i, /sudah\s+menjawab/i, /menjawab\s+pelanggan/i, /terbukti|terverifikasi|\blulus\b|terhubung/i, /AI\s+sungguhan/i];

async function periksa(page: Page, keadaan: "mati" | "menyala") {
  const [ini, lawan] = keadaan === "mati" ? [MATI, MENYALA] : [MENYALA, MATI];
  // Bukti visual OPSIONAL (data CONTOH/E2E, tanpa data asli): hanya bila `E2E_SHOT_DIR` diisi; lebar lewat `E2E_SHOT_VIEWPORT` (mis. `1280x800` atau `390x844`). Tidak memengaruhi asersi.
  const shotDir = process.env.E2E_SHOT_DIR;
  const vp = /^(\d{3,4})x(\d{3,4})$/.exec(process.env.E2E_SHOT_VIEWPORT ?? "");
  if (vp) await page.setViewportSize({ width: Number(vp[1]), height: Number(vp[2]) });
  for (const h of HALAMAN) {
    await page.goto(h.path);
    await expect(page.getByRole("heading", { level: 1, name: h.h1 })).toBeVisible();
    // tepat satu banner yang memuat jangkar keadaan ini; jangkar keadaan lawan tidak ada di halaman
    const banner = page.locator(".notice.info", { hasText: ini });
    await expect(banner, `${h.path}: banner ${keadaan}`).toHaveCount(1);
    await expect(page.getByText(lawan), `${h.path}: tanpa jangkar keadaan lawan`).toHaveCount(0);
    if (shotDir) { mkdirSync(shotDir, { recursive: true }); await banner.screenshot({ path: `${shotDir}/banner-${h.path.slice(1)}-${keadaan}.png` }); }
    // flag ai_answers disebut sebagai penyebab/syarat
    await expect(banner, h.path).toContainText("ai_answers");
    const teks = (await banner.innerText()).replace(/\s+/g, " ");
    for (const w of USANG) expect(teks, `${h.path} ${keadaan}: penanda usang "${w}"`).not.toContain(w);
    expect(teks, h.path).not.toContain("Belum tersedia"); // fitur ada: tanpa lencana "Belum tersedia"
    if (keadaan === "menyala") {
      // syarat dan penentu per chat disebut; tanpa klaim aktif/menjawab/terbukti
      expect(teks, h.path).toMatch(/kill switch/i);
      expect(teks, h.path).toContain("penempatan agent");
      expect(teks, h.path).toMatch(/status AI/);
      for (const re of KLAIM) expect(re.test(teks), `${h.path}: klaim terlarang ${re}`).toBe(false);
    }
    // kalimat harga/jadwal/link: hanya dari Jadwal Aktif (diperketat; kalimat lama "Kartu Program/Jadwal Aktif" tidak ada lagi)
    expect(teks, h.path).not.toContain("Kartu Program/Jadwal Aktif");
    if (h.path === "/ai-agents" || h.path === "/knowledge") expect(teks, h.path).toContain("hanya dari Jadwal Aktif");
    // seluruh halaman (bukan hanya banner): kalimat longgar lama tidak boleh tersisa di bagian lain halaman (mis. sub "Agent Spec")
    expect((await page.locator("body").innerText()).replace(/\s+/g, " "), `${h.path}: seluruh halaman`).not.toContain("Kartu Program/Jadwal Aktif");
    if (h.path === "/ai-agents") {
      expect(teks).toContain("dua pihak setuju");
      if (keadaan === "menyala") { expect(teks).toContain("bukan bukti"); expect(teks).toContain("Penerima uji"); } else expect(teks).not.toContain("Penerima uji");
    }
    if (h.path === "/kartu-program") { expect(teks).toContain("JADWAL AKTIF"); expect(teks).toContain("(D-25)"); }
    if (h.path === "/jadwal-aktif") {
      // dikunci juga oleh g4-kartu-jadwal: tepat satu <strong> "Status efektif dihitung sistem"; aturan kembali-ke-draft dipertahankan
      await expect(page.locator("strong", { hasText: "Status efektif dihitung sistem" })).toHaveCount(1);
      expect(teks).toContain("mengembalikannya ke draft");
    }
    if (keadaan === "menyala" && h.path !== "/ai-agents") expect(teks, h.path).toContain("provider AI");
  }
}

test.describe("@tahap-4 g4z-banner-ai-flag (SIMULASI) banner sumber AI mengikuti flag ai_answers di keempat halaman", () => {
  test("flag ai_answers MATI: keempat halaman menyatakan AI tidak menjawab pelanggan karena fitur dimatikan; tanpa teks usang", async ({ page }) => {
    expect(await readFlag("ai_answers")).toBe(false);
    await login(page, fx.kartu);
    await periksa(page, "mati");
  });

  test("flag ai_answers dinyalakan lewat database lalu halaman dimuat ulang: banner menyala menjelaskan syarat (bukan klaim AI aktif) dan tetap menyebut kill switch, penempatan agent, status AI per chat", async ({ page }) => {
    await setFlag("ai_answers", true);
    expect(await readFlag("ai_answers")).toBe(true);
    await login(page, fx.kartu);
    await periksa(page, "menyala");
  });

  test("flag ai_answers dimatikan kembali: banner kembali ke keadaan mati tanpa restart server (dibaca server pada setiap permintaan)", async ({ page }) => {
    await setFlag("ai_answers", false);
    expect(await readFlag("ai_answers")).toBe(false);
    await login(page, fx.kartu);
    await periksa(page, "mati");
  });
});
