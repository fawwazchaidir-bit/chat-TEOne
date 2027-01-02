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
 *
 * BANNER DILIPAT UNTUK HP (blok kedua di bawah, tes BARU; tiga tes di atas tidak diubah): keadaan menyala menampilkan kalimat utama (LEAD) selalu, dan syarat rinci di `<details>` "Syarat selengkapnya" yang tertutup di layar
 * sempit (HP 390x844) dan terbuka di layar lebar (>= 641px). Tiga tes di atas berjalan di lebar bawaan Playwright (1280x720, rincian terbuka), sehingga `innerText` banner memuat teks PENUH. CATATAN: `E2E_SHOT_VIEWPORT` di bawah
 * HANYA untuk lebar >= 641px; pada lebar HP rincian tertutup dan `innerText` tidak memuat rincian. Tangkapan layar HP diambil oleh blok kedua (juga lewat `E2E_SHOT_DIR`).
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

/**
 * Banner menyala dilipat untuk HP (K4). Tes BARU; tidak mengubah tiga tes di atas. Flag `ai_answers` dinyalakan lewat database HANYA untuk blok ini (`beforeAll`) lalu dimatikan lagi (`afterAll`);
 * `afterAll` tingkat berkas di atas tetap mengembalikan keadaan semula PERSIS. Hanya membaca halaman: tidak ada data kartu/jadwal/agent yang ditulis.
 */
const HP = { width: 390, height: 844 } as const;
const DESKTOP = { width: 1280, height: 800 } as const;
/** Kata khas yang HANYA ada di rincian (DETAIL) tiap halaman: tidak boleh terlihat selama rincian dilipat. */
const RINCIAN: Record<(typeof HALAMAN)[number]["path"], string> = {
  "/ai-agents": "dua pihak setuju",
  "/knowledge": "Potongan yang dibaca ikut dikirim ke provider AI",
  "/kartu-program": "Kartu dipakai AI hanya bila kartunya",
  "/jadwal-aktif": "Mengubah data penawaran pada baris terbit",
};
const bannerMenyala = (page: Page) => page.locator(".notice.info", { hasText: MENYALA });
const rinciDi = (page: Page) => bannerMenyala(page).locator("details.ai-usage-rinci");
/** Menunggu skrip klien siap (efek memasang `data-siap`) supaya keadaan buka/tutup yang diperiksa adalah hasil logika lebar layar, bukan HTML mentah server. */
async function tungguSiap(page: Page) {
  await expect(rinciDi(page)).toHaveCount(1);
  await expect(rinciDi(page)).toHaveAttribute("data-siap", "");
}
async function bukaHalaman(page: Page, h: (typeof HALAMAN)[number]) {
  await page.goto(h.path);
  await expect(page.getByRole("heading", { level: 1, name: h.h1 })).toBeVisible();
  await expect(bannerMenyala(page), `${h.path}: tepat satu banner menyala`).toHaveCount(1);
  await tungguSiap(page);
}

test.describe("@tahap-4 g4z-banner-ai-flag (SIMULASI) banner menyala dilipat di HP, terbuka di layar lebar, pilihan pengguna tidak ditimpa", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeAll(async () => { await setFlag("ai_answers", true); });
  test.afterAll(async () => { await setFlag("ai_answers", false); });

  test("HP 390x844, keempat halaman: kalimat utama (jangkar) terlihat, rincian tertutup dan tidak terlihat; klik ringkasan membukanya; klik lagi menutup; teks penuh tetap bebas klaim terlarang", async ({ page }) => {
    const shotDir = process.env.E2E_SHOT_DIR;
    await page.setViewportSize(HP);
    await login(page, fx.kartu);
    for (const h of HALAMAN) {
      await bukaHalaman(page, h);
      const banner = bannerMenyala(page);
      const rinci = rinciDi(page);
      const ringkasan = banner.locator("summary");
      const slug = h.path.slice(1);

      // tertutup: kalimat utama terlihat, rincian tidak
      await expect(banner.locator("strong", { hasText: MENYALA }), `${h.path}: jangkar terlihat`).toBeVisible();
      await expect(rinci, `${h.path}: tertutup di HP`).toHaveJSProperty("open", false);
      await expect(banner.getByText(RINCIAN[h.path]), `${h.path}: rincian tidak terlihat`).not.toBeVisible();
      await expect(ringkasan, h.path).toBeVisible();
      await expect(ringkasan, h.path).toHaveText("Syarat selengkapnya");
      const teksTertutup = (await banner.innerText()).replace(/\s+/g, " ");
      expect(teksTertutup, `${h.path}: teks terlihat memuat label`).toContain("Syarat selengkapnya");
      expect(teksTertutup, `${h.path}: teks terlihat tidak memuat rincian`).not.toContain(RINCIAN[h.path]);
      for (const re of KLAIM) expect(re.test(teksTertutup), `${h.path}: klaim terlarang pada bagian terlihat ${re}`).toBe(false);
      const tertutup = (await banner.boundingBox())!.height;
      if (shotDir) { mkdirSync(shotDir, { recursive: true }); await page.screenshot({ path: `${shotDir}/hp-${slug}-menyala-tertutup.png` }); }

      // terbuka lewat klik
      await ringkasan.click();
      await expect(rinci, `${h.path}: terbuka setelah klik`).toHaveJSProperty("open", true);
      await expect(banner.getByText(RINCIAN[h.path]), `${h.path}: rincian terlihat`).toBeVisible();
      const terbuka = (await banner.boundingBox())!.height;
      if (shotDir) await page.screenshot({ path: `${shotDir}/hp-${slug}-menyala-terbuka.png` });
      // ringkas: tertutup jauh lebih pendek daripada terbuka dan tidak lebih dari ~1/3 tinggi layar HP
      expect(tertutup, `${h.path}: tinggi tertutup ${tertutup}px vs terbuka ${terbuka}px`).toBeLessThan(terbuka * 0.75);
      expect(tertutup, `${h.path}: banner tertutup ${tertutup}px terlalu tinggi untuk HP`).toBeLessThan(HP.height / 3);

      // semua syarat tetap ada di teks penuh (tanpa mengubah teks) dan bebas klaim terlarang (AGENTS §3.7)
      const teksPenuh = (await banner.innerText()).replace(/\s+/g, " ");
      expect(teksPenuh, h.path).toMatch(/kill switch/i);
      expect(teksPenuh, h.path).toContain("penempatan agent");
      expect(teksPenuh, h.path).toMatch(/status AI/);
      expect(teksPenuh, h.path).toContain(RINCIAN[h.path]);
      for (const re of KLAIM) expect(re.test(teksPenuh), `${h.path}: klaim terlarang ${re}`).toBe(false);
      const seluruh = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      expect(seluruh, `${h.path}: seluruh halaman`).not.toContain("Kartu Program/Jadwal Aktif");
      for (const re of KLAIM) expect(re.test(seluruh), `${h.path}: klaim terlarang di seluruh halaman ${re}`).toBe(false);

      // klik lagi: menutup
      await ringkasan.click();
      await expect(rinci, `${h.path}: tertutup lagi`).toHaveJSProperty("open", false);
      await expect(banner.getByText(RINCIAN[h.path]), `${h.path}: rincian tidak terlihat lagi`).not.toBeVisible();
    }
  });

  test("HP: ringkasan dapat difokus dan dibuka/ditutup dengan papan ketik (Enter)", async ({ page }) => {
    await page.setViewportSize(HP);
    await login(page, fx.kartu);
    await bukaHalaman(page, HALAMAN[0]);
    const ringkasan = bannerMenyala(page).locator("summary");
    await ringkasan.focus();
    await expect(ringkasan).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(rinciDi(page)).toHaveJSProperty("open", true);
    await expect(bannerMenyala(page).getByText(RINCIAN["/ai-agents"])).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(rinciDi(page)).toHaveJSProperty("open", false);
  });

  test("Desktop 1280x800, keempat halaman: rincian terbuka otomatis (teks penuh terlihat tanpa klik); bebas klaim terlarang", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await login(page, fx.kartu);
    for (const h of HALAMAN) {
      await bukaHalaman(page, h);
      const banner = bannerMenyala(page);
      await expect(rinciDi(page), `${h.path}: terbuka di layar lebar`).toHaveJSProperty("open", true);
      await expect(banner.locator("strong", { hasText: MENYALA }), h.path).toBeVisible();
      await expect(banner.getByText(RINCIAN[h.path]), `${h.path}: rincian terlihat tanpa klik`).toBeVisible();
      const teks = (await banner.innerText()).replace(/\s+/g, " ");
      expect(teks, h.path).toMatch(/kill switch/i);
      expect(teks, h.path).toContain("penempatan agent");
      expect(teks, h.path).toMatch(/status AI/);
      for (const re of KLAIM) expect(re.test(teks), `${h.path}: klaim terlarang ${re}`).toBe(false);
    }
  });

  test("mengikuti lebar layar selama pengguna belum menyentuh ringkasan: layar lebar terbuka, menyempit (HP diputar/jendela diperkecil) menutup, melebar lagi membuka", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await login(page, fx.kartu);
    await bukaHalaman(page, HALAMAN[0]);
    await expect(rinciDi(page)).toHaveJSProperty("open", true);
    await page.setViewportSize(HP);
    await expect(rinciDi(page), "menyempit: menutup sendiri").toHaveJSProperty("open", false);
    await page.setViewportSize(DESKTOP);
    await expect(rinciDi(page), "melebar lagi: membuka sendiri").toHaveJSProperty("open", true);
  });

  test("pilihan pengguna TIDAK ditimpa: ditutup sendiri di layar lebar tetap tertutup saat layar berubah; dibuka sendiri di HP tetap terbuka saat layar berubah", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await login(page, fx.kartu);
    await bukaHalaman(page, HALAMAN[2]);
    const ringkasan = bannerMenyala(page).locator("summary");
    // layar lebar: pengguna menutup sendiri, lalu layar menyempit dan melebar lagi: tetap tertutup (bukan dibuka otomatis)
    await ringkasan.click();
    await expect(rinciDi(page)).toHaveJSProperty("open", false);
    await page.setViewportSize(HP);
    await page.setViewportSize(DESKTOP);
    await expect(rinciDi(page), "pilihan menutup tidak ditimpa").toHaveJSProperty("open", false);
    await expect(bannerMenyala(page).getByText(RINCIAN["/kartu-program"])).not.toBeVisible();
    // pengguna membuka sendiri, lalu layar menyempit: tetap terbuka (bukan ditutup otomatis)
    await ringkasan.click();
    await expect(rinciDi(page)).toHaveJSProperty("open", true);
    await page.setViewportSize(HP);
    await expect(rinciDi(page), "pilihan membuka tidak ditimpa di HP").toHaveJSProperty("open", true);
    await expect(bannerMenyala(page).getByText(RINCIAN["/kartu-program"])).toBeVisible();
  });

  test("tanpa galat hidrasi React (ketidakcocokan HTML server dan klien) pada keempat halaman, di HP maupun desktop", async ({ page }) => {
    const galat: string[] = [];
    page.on("pageerror", (e) => galat.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") galat.push(`console: ${m.text()}`); });
    await login(page, fx.kartu);
    for (const ukuran of [HP, DESKTOP]) {
      await page.setViewportSize(ukuran);
      for (const h of HALAMAN) {
        await bukaHalaman(page, h); // menunggu efek klien (data-siap) = hidrasi selesai
        await expect(bannerMenyala(page).locator("summary")).toBeVisible();
      }
    }
    const hidrasi = galat.filter((g) => /hydrat|Minified React error #(418|419|422|423|425)|did not match|text content does not match/i.test(g));
    expect(hidrasi, `galat hidrasi: ${hidrasi.join(" | ")}`).toEqual([]);
  });

  test("keadaan MATI tidak berubah: di HP tetap satu paragraf tanpa <details> dan tanpa 'Syarat selengkapnya'", async ({ page }) => {
    await setFlag("ai_answers", false);
    await page.setViewportSize(HP);
    await login(page, fx.kartu);
    for (const h of HALAMAN) {
      await page.goto(h.path);
      await expect(page.getByRole("heading", { level: 1, name: h.h1 })).toBeVisible();
      const banner = page.locator(".notice.info", { hasText: MATI });
      await expect(banner, h.path).toHaveCount(1);
      await expect(banner.locator("details, summary"), h.path).toHaveCount(0);
      await expect(page.getByText("Syarat selengkapnya"), h.path).toHaveCount(0);
      await expect(banner, `${h.path}: teks mati terlihat penuh`).toContainText("ai_answers");
      await expect(banner.locator("strong", { hasText: MATI }), h.path).toBeVisible();
    }
  });
});
