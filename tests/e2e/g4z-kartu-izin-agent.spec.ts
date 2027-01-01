/**
 * Golden E2E Tahap 4 (SIMULASI) — kontrol "kartu mengizinkan agent" di halaman Kartu Program (ADR-0053): server produksi sungguhan + browser sungguhan + database sungguhan.
 * TIDAK ada Meta dan TIDAK ada model AI sungguhan: simulator AI memanggil adapter OpenRouter milik aplikasi yang diarahkan ke MOCK penyedia AI lokal (tests/e2e/mock-graph-server.ts), dan yang diasersi dari simulator
 * HANYA `sources` (kartu yang MASUK konteks agent; dibangun sebelum model dipanggil), bukan isi jawaban. Flag `ai_answers` tidak disentuh (tidak ada pesan pelanggan dan tidak ada penempatan agent di spec ini).
 * Data sintetis "CONTOH". Hasil di sini tidak membuktikan perilaku dengan agent, kartu, atau model nyata pemilik.
 *
 * Yang dibuktikan (sisi kartu dari akses DUA ARAH: versi TERBIT agent memilih kartu DAN kartu mengizinkan agent; `loadAgentRuntime`):
 *  1. kartu yang dibuat lewat layar (impor .md + terbit) TIDAK mengizinkan agent mana pun; daftar menandainya; sebelum ada izin, kartu yang DIPILIH versi terbit agent pun tidak masuk konteks;
 *  2. pemegang izin terbit mengizinkan agent lewat detail kartu (centang → Simpan izin agent): baris `program_card_agents` + audit `programcard.access_changed`, daftar menampilkan jumlah;
 *  3. tiga kartu: A = dipilih + diizinkan → MASUK konteks; B = dipilih, TIDAK diizinkan → tidak masuk; C = diizinkan, TIDAK dipilih → tidak masuk;
 *  4. izin dicabut lewat layar → kartu A keluar dari konteks;
 *  5. BUTIR 5: menyimpan TIDAK menghapus diam-diam izin yang tidak dilihat layar (agent nonaktif dari data lama, izin yang ditambah orang lain sejak halaman dibuka, agent yang belum ada di daftar halaman);
 *  6. baca-saja tanpa izin terbit (kontrol dinonaktifkan, tombol simpan tidak ada) dan SERVER tetap penjaga (PUT langsung → 403, daftar tidak berubah);
 *  7. kartu diarsipkan: izin tidak dapat diubah (layar dan server: 409).
 *
 * KETERGANTUNGAN URUTAN BERKAS (Playwright `workers: 1`; urutan alfabet): berkas ini berjalan SESUDAH g4-kartu-jadwal.spec.ts (yang mengasersi hitungan ABSOLUT `program_cards`/`program_batches` = 0) dan g4z-banner-ai-flag.spec.ts,
 * dan SEBELUM g5-peran-fitur, g6, dan golden-g4-ai. Jangan mengganti nama berkas ini menjadi nama yang berurutan lebih awal daripada "g4-kartu-jadwal". Pembersihan (afterAll): izin simulator yang ditambahkan dan izin terbit yang dicabut
 * DIKEMBALIKAN persis, baris `program_card_agents` milik berkas ini dihapus, flag dikembalikan persis, mock AI di-reset. Versi kartu/agent yang sudah TERBIT dan `ai_runs` tidak dapat dihapus (trigger penjaga DB, by design), jadi
 * kartu CONTOH-IZN-* diarsipkan dan agent "Agen Izin …" dinonaktifkan agar tidak berpengaruh pada spec lain; spec baru yang berurutan SESUDAH berkas ini tidak boleh mengasersi hitungan absolut `program_cards`/`ai_agents`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_BASE_URL, E2E_CTL_URL, E2E_OWNER_URL, FIXTURE_FILE } from "./env";
import { agentConfig } from "./golden-g4-ai-data";

type Cred = { email: string; password: string };
const fx = JSON.parse(readFileSync(FIXTURE_FILE, "utf8")) as { kartu: Cred };

// ── teks persis dari layar (kontrak K3) ──
const LEGEND = "Agent yang diizinkan memakai kartu ini";
const SIMPAN = "Simpan izin agent";
const SUKSES = "Izin agent disimpan.";
const DUA_ARAH = "Izin ini baru berlaku bila versi terbit agent juga memilih kartu ini";
const BACA_SAJA = "Mengubah izin agent memerlukan izin “Terbitkan Kartu Program”.";
const DIARSIPKAN = "Kartu diarsipkan: izin agent tidak dapat diubah.";
const KOLOM = "Agent diizinkan";
const NOL = "Belum mengizinkan agent mana pun, jadi tidak dipakai AI";

const KODE = { A: "CONTOH-IZN-A", B: "CONTOH-IZN-B", C: "CONTOH-IZN-C" } as const;
const NAMA_AGENT = {
  aktif: "Agen Izin Satu (CONTOH E2E)", // agent AKTIF yang versi terbitnya memilih kartu A dan B
  nonaktif: "Agen Izin Dua Nonaktif (CONTOH E2E)", // agent NONAKTIF (simulasi data lama)
  tambahan: "Agen Izin Tiga (CONTOH E2E)", // agent aktif lain: dicentang pengguna pada butir 5
  baru: "Agen Izin Empat (CONTOH E2E)", // agent aktif yang dibuat SETELAH halaman dimuat (tidak ada di daftar halaman)
} as const;
const PERTANYAAN = `Tolong jelaskan program ${KODE.A}, ${KODE.B}, dan ${KODE.C} (CONTOH).`; // menyebut ketiga KODE agar penyebab tidak masuknya kartu bukan karena pertanyaan

const kartuMd = (kode: string, nama: string) => `# [KARTU PROGRAM] ${kode} — ${nama}\n\nKode program: ${kode} | Tipe: TERJADWAL | Aturan harga: LANGSUNG\nVersi 1.0 | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2099 | Pemilik: Tim Uji\n\nKartu fiktif CONTOH untuk uji E2E izin agent.\n`;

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
const csrfOf = async (p: Page) => ((await (await p.request.get("/api/v1/auth/me")).json()) as { csrfToken: string }).csrfToken;
/** Pemanggilan API bermetode tulis dari sesi browser yang sedang login (asal + token CSRF seperti dari layar). */
const apiTulis = async (p: Page, method: "PUT" | "POST", path: string, data: unknown) =>
  p.request.fetch(path, { method, data, headers: { origin: new URL(E2E_BASE_URL).origin, "x-csrf-token": await csrfOf(p) } });

// ── keadaan yang dibuat berkas ini (dipakai afterAll) ──
const id = { A: "", B: "", C: "", aktif: "", nonaktif: "", tambahan: "", baru: "" };
const semulaFlag: { ai_agents: boolean | null } = { ai_agents: null };
let simulatorGrantId: string | null = null; // baris role_grants `ai.simulator` yang DITAMBAHKAN berkas ini (dihapus di afterAll)
let grantTerbit: { roleId: string; permission: string; scopeAll: boolean; channelIds: string[] } | null = null; // izin terbit yang sedang dicabut (dikembalikan di finally/afterAll)

const allowedOf = (cardId: string) => owner(async (c) => (await c.query("select agent_id from program_card_agents where program_card_id = $1", [cardId])).rows.map((r) => r.agent_id as string).sort());
const auditAkses = (cardId: string) => owner(async (c) => (await c.query("select metadata from audit_log where action = 'programcard.access_changed' and object_id = $1 order by id", [cardId])).rows.map((r) => r.metadata as { added: string[]; removed: string[]; total: number }));
const sorted = (...ids: string[]) => [...ids].sort();

async function cabutIzinTerbit() {
  grantTerbit = await owner(async (c) => {
    const r = (await c.query("select g.role_id, g.permission, g.scope_all, g.channel_ids from role_grants g join roles r on r.id = g.role_id where r.name = 'Pengelola Kartu, Jadwal, Knowledge & Agent E2E' and g.permission = 'programcard.publish'")).rows[0];
    if (!r) throw new Error("izin programcard.publish tidak ditemukan pada peran pengelola kartu E2E");
    await c.query("delete from role_grants where role_id = $1 and permission = 'programcard.publish'", [r.role_id]);
    return { roleId: r.role_id as string, permission: r.permission as string, scopeAll: r.scope_all as boolean, channelIds: r.channel_ids as string[] };
  });
}
async function pulihkanIzinTerbit() {
  const g = grantTerbit;
  if (!g) return;
  await owner((c) => c.query("insert into role_grants(role_id, permission, scope_all, channel_ids) values ($1,$2,$3,$4::uuid[]) on conflict (role_id, permission) do nothing", [g.roleId, g.permission, g.scopeAll, g.channelIds]));
  grantTerbit = null;
}

test.beforeAll(async () => {
  await owner(async (c) => {
    const f = await c.query("select enabled from feature_flag_overrides where key = 'ai_agents'");
    semulaFlag.ai_agents = f.rows.length ? (f.rows[0].enabled as boolean) : null;
    await c.query("insert into feature_flag_overrides(key, enabled) values('ai_agents', true) on conflict (key) do update set enabled = true");
    // Izin simulator AI (GLOBAL) untuk peran pengelola kartu E2E: hanya untuk mengamati konteks agent lewat simulator; dicabut lagi di afterAll.
    const role = (await c.query("select id from roles where name = 'Pengelola Kartu, Jadwal, Knowledge & Agent E2E'")).rows[0]?.id as string | undefined;
    if (!role) throw new Error("peran pengelola kartu E2E tidak ditemukan");
    const ins = await c.query("insert into role_grants(role_id, permission, scope_all, channel_ids) values ($1,'ai.simulator',true,'{}') on conflict (role_id, permission) do nothing returning id", [role]);
    simulatorGrantId = ins.rows[0]?.id ?? null; // null = sudah ada sebelumnya: TIDAK dihapus di afterAll
  });
  await fetch(`${E2E_CTL_URL}/ai-reset`, { method: "POST" });
});
test.afterAll(async () => {
  const langkah: Array<[string, () => Promise<unknown>]> = [
    ["kembalikan izin terbit", pulihkanIzinTerbit],
    ["cabut izin simulator", () => (simulatorGrantId ? owner((c) => c.query("delete from role_grants where id = $1", [simulatorGrantId])) : Promise.resolve())],
    ["hapus izin kartu-agent milik berkas ini", () => owner((c) => c.query("delete from program_card_agents where program_card_id in (select id from program_cards where code = any($1))", [Object.values(KODE)]))],
    ["arsipkan kartu CONTOH-IZN-*", () => owner((c) => c.query("update program_cards set status = 'diarsipkan' where code = any($1) and status <> 'diarsipkan'", [Object.values(KODE)]))],
    ["nonaktifkan agent Agen Izin", () => owner((c) => c.query("update ai_agents set status = 'nonaktif' where name = any($1) and status <> 'nonaktif'", [Object.values(NAMA_AGENT)]))],
    // Kembalikan flag PERSIS (baris dihapus bila semula tidak ada).
    ["kembalikan flag ai_agents", () => owner((c) => (semulaFlag.ai_agents === null
      ? c.query("delete from feature_flag_overrides where key = 'ai_agents'")
      : c.query("insert into feature_flag_overrides(key, enabled) values('ai_agents', $1) on conflict (key) do update set enabled = $1", [semulaFlag.ai_agents])))],
    ["reset mock AI", () => fetch(`${E2E_CTL_URL}/ai-reset`, { method: "POST" })],
  ];
  for (const [nama, fn] of langkah) {
    try { await fn(); } catch (e) { console.error(`[g4z-kartu-izin-agent] pembersihan "${nama}" gagal: ${(e as Error).message}`); }
  }
});
test.describe.configure({ mode: "serial", timeout: 120_000 });

// ── pembantu layar ──
const baris = (p: Page, kode: string) => p.locator("tbody tr", { hasText: kode });
/** Sel kolom "Agent diizinkan" pada baris kartu; indeks kolom dibaca dari kepala tabel (tidak bergantung urutan kolom). */
async function selAgent(p: Page, kode: string): Promise<Locator> {
  const heads = (await p.locator("thead th").allTextContents()).map((t) => t.trim());
  const i = heads.indexOf(KOLOM);
  expect(i, `kolom "${KOLOM}" ada di kepala tabel`).toBeGreaterThanOrEqual(0);
  return baris(p, kode).locator("td").nth(i);
}
/** Bukti visual OPSIONAL (data CONTOH/E2E, tanpa data asli): hanya bila `E2E_SHOT_DIR` diisi; lebar lewat `E2E_SHOT_VIEWPORT` (mis. `1280x800` atau `390x844`). Tidak memengaruhi asersi. */
const SHOT_DIR = process.env.E2E_SHOT_DIR;
const SHOT_VP = /^(\d{3,4})x(\d{3,4})$/.exec(process.env.E2E_SHOT_VIEWPORT ?? "");
async function shot(loc: Locator, nama: string) {
  if (!SHOT_DIR) return;
  mkdirSync(SHOT_DIR, { recursive: true });
  await loc.screenshot({ path: `${SHOT_DIR}/${nama}.png` });
}
async function masuk(p: Page) {
  if (SHOT_VP) await p.setViewportSize({ width: Number(SHOT_VP[1]), height: Number(SHOT_VP[2]) });
  await login(p, fx.kartu);
  await p.goto("/kartu-program");
  await expect(p.getByRole("heading", { level: 1, name: "Kartu Program" })).toBeVisible();
  await expect(p.getByRole("columnheader", { name: KOLOM })).toBeVisible();
}
/** Membuka detail kartu (tombol Buka) dan mengembalikan kelompok izin agent di dalamnya. */
async function bukaDetail(p: Page, kode: string): Promise<Locator> {
  await baris(p, kode).getByRole("button", { name: "Buka" }).click();
  await expect(p.getByLabel(`Kartu ${kode}`)).toBeVisible();
  const grup = p.getByLabel(`Kartu ${kode}`).getByRole("group", { name: LEGEND });
  await expect(grup).toBeVisible();
  return grup;
}
const cb = (grup: Locator, nama: string) => grup.getByRole("checkbox", { name: nama });
const labelAgent = (grup: Locator, nama: string) => grup.locator("label", { hasText: nama });

/** Satu simulasi terisolasi sebagai pengguna pengelola kartu; yang diasersi HANYA `sources` (konteks), bukan jawaban. */
type Sim = { simulasi: boolean; agent: { id: string }; version: { status: string }; outcome: { kind: string }; sources: Array<{ tipe: string; id: string; nama: string | null; kode?: string[] }> };
async function simulasi(p: Page): Promise<Sim> {
  const r = await apiTulis(p, "POST", "/api/v1/ai-simulator", { agentId: id.aktif, target: "terbit", turns: [{ role: "user", content: PERTANYAAN }] });
  expect(r.status(), await r.text()).toBe(200);
  const j = (await r.json()) as Sim;
  expect(j.simulasi).toBe(true);
  expect(j.agent.id).toBe(id.aktif);
  expect(j.version.status).toBe("terbit");
  expect(j.outcome.kind, "simulator tidak boleh tertahan batas biaya (sources kosong karena itu akan menyamarkan hasil)").not.toBe("batas_biaya");
  return j;
}
const kartuDalamKonteks = (j: Sim) => j.sources.filter((s) => s.tipe === "kartu").map((s) => s.id).sort();

test.describe("@tahap-4 G4z-kartu-izin-agent (SIMULASI) kartu mengizinkan agent: layar, server sebagai penjaga, dan konteks agent dua arah", () => {
  test("kartu dibuat lewat layar TIDAK mengizinkan agent mana pun: daftar menandainya (kolom Agent diizinkan), tanpa baris izin dan tanpa audit; kartu yang dipilih agent pun belum masuk konteks", async ({ page }) => {
    await masuk(page);
    for (const kode of Object.values(KODE)) {
      await page.getByLabel("Isi kartu (tempel atau pilih berkas)").fill(kartuMd(kode, `Program Izin ${kode.slice(-1)} (CONTOH)`));
      await page.getByRole("button", { name: "Periksa (tidak menyimpan)" }).click();
      await expect(page.getByText("Pratinjau: Kartu baru (disimpan sebagai draft)")).toBeVisible();
      await page.getByRole("button", { name: "Terapkan impor" }).click();
      await expect(page.getByText("Impor diterapkan.")).toBeVisible();
      const b = baris(page, kode);
      await expect(b).toContainText("Draft");
      await expect(b).toContainText("CONTOH");
      await b.getByRole("button", { name: "Terbitkan v1" }).click();
      await expect(b).toContainText("Aktif");
      await expect(b).toContainText("terbit v1");
    }
    // Butir 2 + 4: jumlah agent di daftar; ketiga kartu baru = 0 izin, dengan penanda jelas (bukan kosong/strip yang dapat dikira "beres").
    for (const kode of Object.values(KODE)) {
      const sel = await selAgent(page, kode);
      await expect(sel).toContainText(NOL);
      await expect(sel).toContainText("Tidak dipakai AI");
    }
    await shot(page.locator(".card.tablewrap"), "daftar-kartu-nol-izin");
    for (const k of ["A", "B", "C"] as const) id[k] = await owner(async (c) => (await c.query("select id from program_cards where code = $1", [KODE[k]])).rows[0].id as string);
    // Tidak ada izin otomatis dan tidak ada perubahan data kartu lain: impor + terbit tidak menulis program_card_agents dan tidak menulis audit izin.
    for (const k of ["A", "B", "C"] as const) {
      expect(await allowedOf(id[k]), `izin kartu ${k} sesudah impor + terbit`).toEqual([]);
      expect(await auditAkses(id[k]), `audit izin kartu ${k}`).toEqual([]);
    }

    // Data agent lewat SQL (seperti golden-g4-ai): agent AKTIF dengan versi TERBIT yang MEMILIH kartu A dan B (bukan C); agent nonaktif; dua agent aktif lain. TANPA program_card_agents: itu pekerjaan layar yang diuji di sini.
    await owner(async (c) => {
      const tim = (await c.query("select id from teams where name = 'Tim Kemitraan E2E'")).rows[0].id as string;
      id.aktif = (await c.query("insert into ai_agents(name) values ($1) returning id", [NAMA_AGENT.aktif])).rows[0].id;
      id.nonaktif = (await c.query("insert into ai_agents(name, status) values ($1, 'nonaktif') returning id", [NAMA_AGENT.nonaktif])).rows[0].id;
      id.tambahan = (await c.query("insert into ai_agents(name) values ($1) returning id", [NAMA_AGENT.tambahan])).rows[0].id;
      const ver = (await c.query("insert into ai_agent_versions(agent_id, version_no, config) values ($1, 1, $2) returning id", [id.aktif, JSON.stringify(agentConfig({ bawaan: tim, mintaManusia: tim }))])).rows[0].id as string;
      await c.query("insert into ai_agent_version_sources(version_id, program_card_id) values ($1,$2), ($1,$3)", [ver, id.A, id.B]); // sumber hanya dapat berubah selama versi masih draft
      await c.query("update ai_agent_versions set status = 'terbit', published_by = gen_random_uuid(), published_at = now() where id = $1", [ver]);
    });

    // Sebelum ada izin: A dan B DIPILIH versi terbit agent, tetapi tanpa izin dari kartu → tidak satu pun masuk konteks. Inilah masalah yang diperbaiki kontrol di layar.
    expect(kartuDalamKonteks(await simulasi(page))).toEqual([]);
  });

  test("pemegang izin terbit mengizinkan agent lewat detail kartu: A dipilih + diizinkan → masuk konteks; B dipilih tetapi tidak diizinkan, dan C diizinkan tetapi tidak dipilih → tidak masuk", async ({ page }) => {
    await masuk(page);
    const grupA = await bukaDetail(page, KODE.A);
    // penjelasan dua arah + keadaan awal: tidak ada yang dicentang (tidak ada izin otomatis), agent nonaktif diberi label
    await expect(grupA).toContainText(DUA_ARAH);
    await expect(grupA.getByText("Belum ada agent yang diizinkan, jadi kartu ini tidak dipakai AI.")).toBeVisible();
    for (const n of [NAMA_AGENT.aktif, NAMA_AGENT.nonaktif, NAMA_AGENT.tambahan]) {
      await expect(cb(grupA, n), n).toBeVisible();
      await expect(cb(grupA, n), n).toBeEnabled();
      await expect(cb(grupA, n), n).not.toBeChecked();
    }
    await expect(labelAgent(grupA, NAMA_AGENT.nonaktif)).toContainText("(nonaktif)");
    await expect(labelAgent(grupA, NAMA_AGENT.aktif)).not.toContainText("(nonaktif)");
    // centang agent aktif → simpan
    await cb(grupA, NAMA_AGENT.aktif).check();
    await grupA.getByRole("button", { name: SIMPAN }).click();
    await expect(grupA.getByText(SUKSES)).toBeVisible();
    await expect.poll(() => allowedOf(id.A)).toEqual([id.aktif]);
    const audit = await auditAkses(id.A);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ added: [id.aktif], removed: [], total: 1 });
    await expect(cb(grupA, NAMA_AGENT.aktif)).toBeChecked();
    // daftar: A = "1 agent"; B dan C (belum diubah) tetap bertanda 0 izin
    await expect(await selAgent(page, KODE.A)).toHaveText("1 agent");
    await expect(await selAgent(page, KODE.B)).toContainText(NOL);
    await expect(await selAgent(page, KODE.C)).toContainText(NOL);
    await shot(grupA, "detail-kartu-izin-tersimpan"); // kelompok izin saja (elemen lebih pendek dari layar: tangkapan elemen tinggi dirusak header lengket)
    await shot(page.locator(".card.tablewrap"), "daftar-kartu-1-agent");

    // C: diizinkan, tetapi TIDAK dipilih versi terbit agent
    const grupC = await bukaDetail(page, KODE.C);
    await cb(grupC, NAMA_AGENT.aktif).check();
    await grupC.getByRole("button", { name: SIMPAN }).click();
    await expect(grupC.getByText(SUKSES)).toBeVisible();
    await expect.poll(() => allowedOf(id.C)).toEqual([id.aktif]);
    await expect(await selAgent(page, KODE.C)).toHaveText("1 agent");
    expect(await allowedOf(id.B), "B tidak pernah diizinkan").toEqual([]);
    await expect(await selAgent(page, KODE.B)).toContainText(NOL);

    // PENGAMATAN KONTEKS (simulator): hanya A (dipilih DAN diizinkan). B (dipilih, tidak diizinkan) dan C (diizinkan, tidak dipilih) tidak masuk.
    const j = await simulasi(page);
    expect(kartuDalamKonteks(j)).toEqual([id.A]);
    const a = j.sources.find((s) => s.id === id.A)!;
    expect(a.kode).toEqual([KODE.A]);
    expect(a.nama).toContain("Program Izin A");
    expect(kartuDalamKonteks(j)).not.toContain(id.B);
    expect(kartuDalamKonteks(j)).not.toContain(id.C);
  });

  test("izin dicabut lewat layar → kartu A keluar dari konteks; baris izin terhapus dan audit kedua mencatat pencabutan", async ({ page }) => {
    await masuk(page);
    const grupA = await bukaDetail(page, KODE.A);
    await expect(cb(grupA, NAMA_AGENT.aktif)).toBeChecked();
    await cb(grupA, NAMA_AGENT.aktif).uncheck();
    await grupA.getByRole("button", { name: SIMPAN }).click();
    await expect(grupA.getByText(SUKSES)).toBeVisible();
    await expect.poll(() => allowedOf(id.A)).toEqual([]);
    const audit = await auditAkses(id.A);
    expect(audit).toHaveLength(2);
    expect(audit[1]).toMatchObject({ added: [], removed: [id.aktif], total: 0 });
    await expect(await selAgent(page, KODE.A)).toContainText(NOL); // penanda 0 kembali
    expect(kartuDalamKonteks(await simulasi(page))).toEqual([]); // A tidak lagi masuk; C tetap diizinkan tetapi tidak dipilih; B tidak diizinkan
    expect(await allowedOf(id.C), "izin kartu lain tidak tersentuh").toEqual([id.aktif]);
  });

  test("BUTIR 5: menyimpan tidak menghapus diam-diam izin yang tidak dilihat layar (agent nonaktif dari data lama, izin baru dari orang lain, agent yang belum ada di daftar halaman)", async ({ page }) => {
    // Data lama: kartu A mengizinkan agent NONAKTIF (dibuat lewat SQL, bukan lewat layar ini).
    await owner((c) => c.query("insert into program_card_agents(program_card_id, agent_id) values ($1,$2)", [id.A, id.nonaktif]));
    await masuk(page);
    await expect(await selAgent(page, KODE.A)).toContainText("1 agent, semuanya nonaktif, jadi tidak dipakai AI"); // izin hanya pada agent nonaktif = tidak dipakai AI
    const grup = await bukaDetail(page, KODE.A);
    await expect(cb(grup, NAMA_AGENT.nonaktif)).toBeChecked(); // tampil dan tercentang, berlabel (nonaktif)
    await expect(labelAgent(grup, NAMA_AGENT.nonaktif)).toContainText("(nonaktif)");
    await expect(grup.getByText("Semua agent yang diizinkan nonaktif, jadi kartu ini tidak dipakai AI.")).toBeVisible();
    await expect(cb(grup, NAMA_AGENT.aktif)).not.toBeChecked();
    await expect(cb(grup, NAMA_AGENT.tambahan)).not.toBeChecked();

    // TANPA memuat ulang halaman, "orang lain" mengubah server: (a) mengizinkan agent aktif, (b) membuat agent BARU dan mengizinkannya. Halaman ini masih memegang keadaan lama (tidak tahu (a) dan tidak punya (b) di daftarnya).
    await owner(async (c) => {
      await c.query("insert into program_card_agents(program_card_id, agent_id) values ($1,$2)", [id.A, id.aktif]);
      id.baru = (await c.query("insert into ai_agents(name) values ($1) returning id", [NAMA_AGENT.baru])).rows[0].id;
      await c.query("insert into program_card_agents(program_card_id, agent_id) values ($1,$2)", [id.A, id.baru]);
    });
    await expect(cb(grup, NAMA_AGENT.aktif)).not.toBeChecked(); // layar memang belum tahu
    await expect(grup.getByRole("checkbox", { name: NAMA_AGENT.baru })).toHaveCount(0); // dan agent baru belum ada di daftarnya

    // Pengguna hanya mencentang agent LAIN (tambahan), lalu menyimpan. Penyimpanan buta (kirim hanya yang dicentang) akan menghapus agent aktif dan agent baru.
    await cb(grup, NAMA_AGENT.tambahan).check();
    await grup.getByRole("button", { name: SIMPAN }).click();
    await expect(grup.getByText(SUKSES)).toBeVisible();
    await expect.poll(() => allowedOf(id.A)).toEqual(sorted(id.nonaktif, id.aktif, id.baru, id.tambahan));
    const audit = await auditAkses(id.A);
    expect(audit.at(-1), "hanya penambahan dari pengguna ini yang tercatat; tidak ada yang dicabut").toMatchObject({ added: [id.tambahan], removed: [], total: 4 });
    // sesudah simpan layar mengikuti server: agent aktif (dari orang lain) dan agent baru tercentang
    await expect(cb(grup, NAMA_AGENT.aktif)).toBeChecked();
    await expect(cb(grup, NAMA_AGENT.baru)).toBeChecked();

    // Pencabutan yang DISENGAJA tetap bekerja dan hanya mengenai yang dilepas: lepas agent nonaktif dan agent tambahan.
    await cb(grup, NAMA_AGENT.nonaktif).uncheck();
    await cb(grup, NAMA_AGENT.tambahan).uncheck();
    await grup.getByRole("button", { name: SIMPAN }).click();
    await expect.poll(() => allowedOf(id.A)).toEqual(sorted(id.aktif, id.baru));
    const terakhir = (await auditAkses(id.A)).at(-1)!;
    expect([...terakhir.removed].sort()).toEqual(sorted(id.nonaktif, id.tambahan));
    expect(terakhir).toMatchObject({ added: [], total: 2 });
    // Tanpa perubahan centang → tidak ada PUT dan tidak ada audit baru.
    const jumlahAudit = (await auditAkses(id.A)).length;
    await grup.getByRole("button", { name: SIMPAN }).click();
    await expect(grup.getByText("Tidak ada perubahan izin.")).toBeVisible();
    expect(await auditAkses(id.A)).toHaveLength(jumlahAudit);
  });

  test("baca-saja: tanpa izin terbit kontrol dinonaktifkan dan tombol simpan tidak ada; SERVER tetap penjaga (PUT langsung → 403, daftar izin tidak berubah)", async ({ page }) => {
    const sebelum = await allowedOf(id.C);
    expect(sebelum).toEqual([id.aktif]);
    await cabutIzinTerbit();
    try {
      await masuk(page);
      const grup = await bukaDetail(page, KODE.C);
      await expect(grup.getByText(BACA_SAJA)).toBeVisible();
      await expect(grup).toContainText(DUA_ARAH); // penjelasan tetap terlihat oleh yang hanya membaca
      await shot(grup, "detail-kartu-baca-saja");
      await expect(grup.getByRole("button", { name: SIMPAN })).toHaveCount(0);
      await expect(cb(grup, NAMA_AGENT.aktif)).toBeChecked(); // izin yang ada tetap terlihat
      for (const n of [NAMA_AGENT.aktif, NAMA_AGENT.nonaktif, NAMA_AGENT.tambahan, NAMA_AGENT.baru]) await expect(cb(grup, n), n).toBeDisabled();
      await expect(await selAgent(page, KODE.C)).toHaveText("1 agent"); // jumlah di daftar tetap terlihat
      // Server sebagai penjaga: kontrol dinonaktifkan di layar BUKAN pengaman. Permintaan langsung ditolak, baik yang mencabut maupun yang menambah.
      const cabut = await apiTulis(page, "PUT", `/api/v1/program-cards/${id.C}/agents`, { agentIds: [] });
      expect(cabut.status(), await cabut.text()).toBe(403);
      const tambah = await apiTulis(page, "PUT", `/api/v1/program-cards/${id.C}/agents`, { agentIds: [id.aktif, id.tambahan] });
      expect(tambah.status(), await tambah.text()).toBe(403);
      expect(await allowedOf(id.C)).toEqual(sebelum);
    } finally {
      await pulihkanIzinTerbit();
    }
    // pulih: izin terbit kembali, kontrol aktif lagi (bukti pemulihan, sekaligus prasyarat tes berikutnya)
    await page.reload();
    const grup = await bukaDetail(page, KODE.C);
    await expect(grup.getByRole("button", { name: SIMPAN })).toBeVisible();
    await expect(cb(grup, NAMA_AGENT.aktif)).toBeEnabled();
    await expect(grup.getByText(BACA_SAJA)).toHaveCount(0);
  });

  test("kartu diarsipkan: layar tidak dapat mengubah izin (kontrol dinonaktifkan, tanpa tombol simpan, daftar menampilkan \"—\") dan server menolak PUT langsung dengan 409", async ({ page }) => {
    await masuk(page);
    await baris(page, KODE.B).getByRole("button", { name: "Arsipkan" }).click();
    await expect(page.getByText(`Kartu ${KODE.B} diarsipkan.`)).toBeVisible();
    await expect(baris(page, KODE.B)).toContainText("Diarsipkan");
    await expect(await selAgent(page, KODE.B)).toHaveText("—");
    const grup = await bukaDetail(page, KODE.B);
    await expect(grup.getByText(DIARSIPKAN)).toBeVisible();
    await expect(grup.getByRole("button", { name: SIMPAN })).toHaveCount(0);
    for (const n of [NAMA_AGENT.aktif, NAMA_AGENT.nonaktif, NAMA_AGENT.tambahan, NAMA_AGENT.baru]) await expect(cb(grup, n), n).toBeDisabled();
    const r = await apiTulis(page, "PUT", `/api/v1/program-cards/${id.B}/agents`, { agentIds: [id.aktif] });
    expect(r.status(), await r.text()).toBe(409);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("KARTU_DIARSIPKAN");
    expect(await allowedOf(id.B), "daftar izin kartu diarsipkan tidak berubah").toEqual([]);
    expect(await auditAkses(id.B)).toEqual([]);
  });

  test("simpan gagal karena orang lain mengarsipkan kartu sejak halaman dibuka: galat tampil, detail dan daftar dimuat ulang (kontrol dinonaktifkan, baris 'Diarsipkan'), izin di server tidak berubah", async ({ page }) => {
    const sebelum = await allowedOf(id.C);
    await masuk(page);
    const grup = await bukaDetail(page, KODE.C);
    await cb(grup, NAMA_AGENT.tambahan).check();
    // "orang lain" mengarsipkan kartu C lewat SQL tanpa memuat ulang halaman ini: layar masih memegang keadaan lama
    await owner((c) => c.query("update program_cards set status = 'diarsipkan' where id = $1", [id.C]));
    await grup.getByRole("button", { name: SIMPAN }).click();
    await expect(grup.getByText("Kartu sudah diarsipkan.")).toBeVisible(); // galat asal tetap tampil (open() mengosongkannya, lalu dipasang lagi)
    await expect(grup.getByText(DIARSIPKAN)).toBeVisible(); // detail dimuat ulang: tidak usang
    await expect(grup.getByRole("button", { name: SIMPAN })).toHaveCount(0);
    await expect(cb(grup, NAMA_AGENT.aktif)).toBeDisabled();
    await expect(baris(page, KODE.C)).toContainText("Diarsipkan"); // daftar disegarkan (router.refresh)
    await expect(await selAgent(page, KODE.C)).toHaveText("—");
    expect(await allowedOf(id.C), "PUT ditolak 409: izin tidak berubah").toEqual(sebelum);
  });

  test("centang izin yang belum disimpan bertahan saat DRAFT kartu disimpan; pesan sukses hilang begitu centang diubah lagi", async ({ page }) => {
    const sebelum = await allowedOf(id.A);
    await masuk(page);
    const grup = await bukaDetail(page, KODE.A);
    await cb(grup, NAMA_AGENT.tambahan).check();
    const BELUM = "Ada perubahan centang yang belum disimpan.";
    await expect(grup.getByText(BELUM)).toBeVisible();
    // simpan DRAFT kartu (bukan izin): centang yang belum disimpan tidak boleh terbuang oleh muat ulang detail
    const formDraft = page.getByLabel("Ubah draft kartu"); // pesan "Draft disimpan." juga muncul di kartu impor (umpan balik bersama); batasi ke formulir draft
    await formDraft.getByRole("button", { name: "Simpan draft" }).click();
    await expect(formDraft.getByText("Draft disimpan.")).toBeVisible();
    await expect(cb(grup, NAMA_AGENT.tambahan)).toBeChecked();
    await expect(grup.getByText(BELUM)).toBeVisible();
    expect(await allowedOf(id.A), "simpan draft tidak menyentuh izin").toEqual(sebelum);
    // simpan izin → sukses; lalu mengubah centang menghapus pesan sukses lama (tidak terbaca seolah perubahan terakhir sudah tersimpan)
    await grup.getByRole("button", { name: SIMPAN }).click();
    await expect(grup.getByText(SUKSES)).toBeVisible();
    await expect.poll(() => allowedOf(id.A)).toEqual(sorted(...sebelum, id.tambahan));
    await cb(grup, NAMA_AGENT.tambahan).uncheck();
    await expect(grup.getByText(SUKSES)).toHaveCount(0);
    await expect(grup.getByText(BELUM)).toBeVisible();
  });
});
