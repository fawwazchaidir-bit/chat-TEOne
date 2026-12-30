/**
 * E2E Tahap 6 PR B2 (ADR-0048) — TAMPILAN follow-up otomatis: menu, halaman pengaturan `/follow-up`, panel di percakapan inbox, dan filter inbox. SIMULASI: server produksi sungguhan (`next start`) + browser sungguhan +
 * webhook bertanda tangan sungguhan + database sungguhan; Meta = mock lokal yang TIDAK dipanggil sama sekali di spec ini (tidak ada pengiriman follow-up: tidak ada worker follow-up di lingkungan E2E dan semua jatuh tempo
 * yang disisipkan ada di masa depan). Hasil di sini TIDAK membuktikan perilaku Meta nyata maupun pengiriman follow-up nyata (status: Terbukti simulasi (Meta tiruan); belum terbukti nyata, sejak laporan Tahap 6 ada (PR C); uji nyata dijalankan pemilik/operator, bukan developer).
 * Semua data = karangan sintetis "CONTOH"/"E2E"; tanpa data pelanggan sungguhan.
 *
 * Yang dicakup (satu berkas, serial): (1) flag `follow_up` MATI (bawaan): menu "Template & Follow-up" bertanda "Belum tersedia", `/follow-up` "Belum tersedia" tanpa komponen pengelola, panel di inbox "Belum tersedia",
 * chip filter nonaktif, TANPA permintaan jaringan ke `.../follow-up` maupun parameter `followUp`, dan server 404 FEATURE_DISABLED SEBELUM izin (juga untuk pengguna tanpa izin); (2) flag menyala + pengguna `followup.manage`:
 * halaman pengaturan (11 frasa bawaan, 08.00–21.30, FU-1 120 menit, dua badge ASUMSI), validasi jam dan simpan pengaturan (lalu dikembalikan ke bawaan), teks FU-1/FU-2 satu tim (versi 1, teks terlarang ditolak server dan tampil),
 * aktivasi tim ⇒ "Siap", versi kedua + riwayat; pengguna tanpa izin: "Akses ditolak" dan menu tanpa tautan maupun entri "Belum tersedia"; (3) panel inbox: jadwal FU-1/FU-2 (baris `follow_up_schedules`/`follow_up_steps` disisipkan lewat koneksi
 * pemilik, data CONTOH, jatuh tempo di masa depan eksplisit) tampil dengan jam WIB, filter inbox, jeda (jadwal batal), lanjutkan, opt-out dengan konfirmasi, cabut, dan pengguna tanpa `followup.control` tidak melihat tombol dan
 * ditolak server (403); (4) audit tanpa isi chat maupun isi teks follow-up.
 * Putaran perbaikan: menu tanpa entri "Belum tersedia" sesat saat flag menyala tanpa izin kelola; fokus keyboard pada konfirmasi (U-06); riwayat versi yang terbuka dimuat ulang sesudah simpan (U-04); penanda "Dimuat pukul" dan muat ulang panel
 * saat pelanggan membalas (U-03).
 * PR P115-1/P115-2 (ADR-0050): skenario 2b = REPRODUKSI P115-1 (dua sesi pengelola membuka pengaturan bersamaan; sesi kedua menyimpan dari tampilan basi ⇒ ditolak 409 dengan peringatan "sudah diubah" dan tombol "Muat ulang pengaturan";
 * frasa pengelola pertama TIDAK tertimpa; sesudah muat ulang kedua frasa tersimpan) dan skenario 2c = P115-2 (menghapus frasa BAWAAN meminta konfirmasi inline: "Batal" membiarkannya, "Ya, hapus frasa bawaan" menghapusnya dari draf; simpan ⇒ hilang di
 * server; "Pulihkan frasa bawaan (N)" mengembalikannya; frasa non-bawaan dihapus tanpa konfirmasi; server menolak 409 tanpa pengakuan). Asumsi selector (tidak dapat dijalankan oleh penulis): nama aksesibel tombol "Hapus frasa <frasa>" (aria-label),
 * grup "Konfirmasi hapus frasa bawaan", tombol "Ya, hapus frasa bawaan"/"Batal", "Pulihkan frasa bawaan (N)", "Muat ulang pengaturan", dan peringatan basi = role alert yang memuat "sudah diubah". Nilai pengaturan umum dipulihkan ke bawaan lewat SQL
 * (`set ... = default`) di akhir tiap skenario itu (finally) dan di `afterAll`, supaya spec lain tidak terpengaruh.
 * Putaran 2 (peninjauan PR P115-1/2): U-R2 = simpan SUKSES berturut-turut pada muatan halaman yang SAMA tanpa muat ulang (2b: simpan kedua pengelola B sesudah "Muat ulang pengaturan"; 2c: tiga simpan sesudah satu kali muat ulang halaman,
 * dengan penanda DOM `data-e2e-satu-muatan` pada form untuk membuktikan form tidak dibangun ulang), kegagalannya akan tampak sebagai peringatan "sudah diubah" palsu dan Simpan yang tetap aktif; U-R3 = "Pulihkan frasa bawaan (N)" sebelum menyimpan
 * mengembalikan draf IDENTIK (isi dan urutan; "stop" kembali ke posisi pertama, bukan ke akhir) sehingga Simpan nonaktif dan token versi sama dengan awal; U-R1 = teks konfirmasi menyebut tombol balasan cepat/interaktif template (D-67).
 * Asumsi selector tambahan: `form` bernama "Form pengaturan umum follow-up", daftar frasa memuat `<span>` pertama tiap `<li>` sebagai teks frasa (`li > span:first-child`), dan "Tidak ada perubahan." tampil bila draf sama dengan yang tersimpan.
 *
 * PR R2 / P115-3 dan P115-4 (ADR-0051; simulasi, tanpa pengiriman): skenario 3b = panel percakapan menulis keterangan kill switch (global, channel, fitur `follow_up`, chat; tingkat chat tidak punya spanduk di inbox) dan "Siap" tidak pernah
 * tampil sendirian; kill switch dinyalakan dan dilepas lewat JALUR NYATA (`PUT /api/v1/kill-switch` oleh pengguna `killer`), bukan SQL, dan SELALU dilepas lagi di `finally`/`afterAll` (spec ini berjalan SEBELUM tahap6-g7-followup dan tahap6-template; kill
 * switch yang tertinggal akan memblokir keduanya). Keadaan "tidak dapat diperiksa" dari server dijaga tes integrasi; di sini hanya TAMPILANNYA (jawaban GET status ditimpa di peramban). RB-2 (putaran 2): muat ulang yang GAGAL (jaringan diputus di peramban) tidak boleh meninggalkan "tidak ada yang menyala"/"Siap" dari pemuatan lama. Skenario 2 (tambahan asersi) dan 2d = kalimat "teks baru LANGSUNG
 * berlaku" di atas tombol simpan teks tim yang SUDAH diaktifkan (muncul/hilang mengikuti aktivasi dari server; tanpa menyimpan teks apa pun). Tangkapan layar = potongan wilayah (`shotEl`), lebar komputer 1280 dan HP 390 lewat `E2E_SHOT_VIEWPORT`.
 *
 * KETERGANTUNGAN URUTAN BERKAS (Playwright `workers: 1`; berkas berjalan menurut urutan alfabet): berkas ini ("tahap6-followup-ui") berjalan SESUDAH golden-g4-ai.spec.ts dan golden-placeholders.spec.ts dan SEBELUM
 * tahap6-template.spec.ts. Spec ini memakai dua peserta uji sendiri (env.ts) dan pengguna fixture `followup` (prepare-db.ts; izin followup.manage + followup.control/chat.view pada Kemitraan) serta `inbox1` (tanpa izin follow-up);
 * tidak mengasersi hitungan absolut tabel bersama (semua pemeriksaan dibatasi pada percakapan/tim milik spec ini). Flag `inbox` dan `follow_up` dinyalakan hanya selama spec ini dan DIMATIKAN lagi di `afterAll` (juga bila ada tes
 * yang gagal); aktivasi tim dimatikan lagi dan jadwal yang disisipkan dibatalkan lewat SQL. Pengaturan umum yang diubah dikembalikan ke bawaan lewat UI di skenario 2. Selector memakai role/label/teks (bukan kelas CSS); teks yang
 * bergantung pada string server: label langkah ("FU-1 terjadwal …, 12.00 WIB"), alasan batal ("Follow-up dijeda untuk chat ini"), nama tim, dan pesan galat validasi teks ("tidak boleh memuat tautan").
 */
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_BASE_URL, E2E_ENV, E2E_FU_CUSTOMER_A, E2E_FU_CUSTOMER_B, E2E_OWNER_URL, E2E_PHONE_ID, E2E_WABA, FIXTURE_FILE } from "./env";

type Cred = { email: string; password: string };
const fx = JSON.parse(readFileSync(FIXTURE_FILE, "utf8")) as { followup: Cred; inbox1: Cred; killer: Cred; channels: Record<string, string> };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowSec = () => Math.floor(Date.now() / 1000);

// ── Data sintetis (CONTOH) ──
const NAMA_A = "Peserta FU A E2E";
const NAMA_B = "Peserta FU B E2E";
const TEXT_A = "Halo, saya ingin bertanya tentang kelas CONTOH follow-up (A)";
const TEXT_B = "Halo, saya ingin bertanya tentang kelas CONTOH follow-up (B)";
const TEXT_B2 = "Terima kasih, saya masih menimbang kelas CONTOH follow-up (B, balasan)"; // balasan pelanggan yang membatalkan jadwal B (skenario 3, U-03); BUKAN frasa opt-out
const TEXT_A3 = "Baik, saya tunggu kabar berikutnya CONTOH follow-up (A, pemicu baru)"; // pemicu baru untuk jadwal AKTIF baru milik A (skenario 3b): satu pemicu = satu jadwal (indeks unik), dan jadwal skenario 3 sudah batal
const KILL_REASON = "E2E-ALASAN-BEBAS-P1153"; // sentinel alasan kill switch: spanduk inbox (perilaku lama) boleh memuatnya, PANEL dan JSON status TIDAK
const TEAM_NAME = "Tim Kemitraan E2E"; // dibuat prepare-db.ts; tim bawaan channel Kemitraan, jadi percakapan uji berada di tim ini
/** Teks FU yang lolos aturan isi (`followUpTextProblem`): tanpa harga, tanggal, tautan, atau janji waktu. Bertanda CONTOH. */
const FU_TEXT_1 = "Halo, kami ingin memastikan pertanyaan Anda sudah terjawab. (CONTOH FU-1)";
const FU_TEXT_1_V2 = "Halo, kami ingin memastikan pertanyaan Anda sudah terjawab. (CONTOH FU-1, revisi)";
const FU_TEXT_2 = "Jika masih ada yang ingin ditanyakan, silakan balas pesan ini. (CONTOH FU-2)";
const FU_TEXT_LINK = "Silakan lihat daftar lengkap di https://contoh.example/info"; // ditolak server: tautan
const NEW_PHRASE = "cukup sekian";
const PHRASE_A = "cukup dari pengelola a"; // P115-1: frasa tambahan pengelola pertama (bukan frasa bawaan; huruf dan spasi saja)
const PHRASE_B = "sudahi pesan dari b"; // P115-1: frasa tambahan pengelola kedua
const PHRASE_C = "tutup sesi dari c"; // U-R2: frasa ketiga yang disimpan pengelola kedua pada muatan halaman yang sama (simpan kedua tanpa muat ulang)
const STOP = "stop"; // frasa BAWAAN (D-61) yang dihapus/dipulihkan di skenario 2c; sengaja bukan literal di komponen (UI mengambil daftar bawaan dari server)
/** Jatuh tempo yang disisipkan: SELALU di masa depan (hari ini UTC + 2/3 hari), pada jam yang pasti menurut Asia/Jakarta (UTC+7 tetap): 05.00Z = 12.00 WIB, 02.00Z = 09.00 WIB. */
const utcDay = (plus: number, h: number, m = 0) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + plus, h, m)); };
const FU1_DUE = utcDay(2, 5);
const FU2_DUE = utcDay(3, 2);
/** Semua permintaan browser ke API follow-up (tidak boleh ada selama flag mati). */
const FU_API = /^\/api\/v1\/(?:conversations\/[^/]+\/follow-up|follow-up)(?:\/|$)/;

// ── Database E2E (koneksi pemilik; pola spec lain) ──
async function owner<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: E2E_OWNER_URL });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
async function setFlags(flags: Record<string, boolean>) {
  await owner(async (c) => { for (const [key, on] of Object.entries(flags)) await c.query("insert into feature_flag_overrides(key, enabled) values($1,$2) on conflict (key) do update set enabled = excluded.enabled", [key, on]); });
}
type Row = Record<string, unknown>;
const q = (sql: string, args: unknown[] = []) => owner(async (c) => (await c.query(sql, args)).rows as Row[]);
const teamIdOf = async () => String((await q("select id from teams where name = $1", [TEAM_NAME]))[0]?.id);
/** Sisipkan satu jadwal AKTIF (FU-1 dan FU-2 `terjadwal`, jatuh tempo di masa depan) untuk percakapan uji; pemicu = pesan pelanggan terakhir. Data CONTOH; tidak ada pengiriman. */
async function seedSchedule(convId: string): Promise<string> {
  return owner(async (c) => {
    const conv = (await c.query("select channel_id, team_id from conversations where id = $1", [convId])).rows[0] as { channel_id: string; team_id: string | null };
    expect(conv.team_id, "percakapan uji harus berada di tim (default channel Kemitraan)").toBeTruthy();
    const trig = (await c.query("select id, received_at from messages where conversation_id = $1 and direction = 'masuk' order by received_at desc limit 1", [convId])).rows[0] as { id: string; received_at: Date };
    const s = (await c.query("insert into follow_up_schedules(conversation_id, channel_id, team_id, trigger_message_id, trigger_at, ai_version, status) values ($1,$2,$3,$4,$5,1,'aktif') returning id", [convId, conv.channel_id, conv.team_id, trig.id, trig.received_at])).rows[0] as { id: string };
    await c.query("insert into follow_up_steps(schedule_id, conversation_id, step, due_at, status) values ($1,$2,1,$3,'terjadwal'), ($1,$2,2,$4,'terjadwal')", [s.id, convId, FU1_DUE, FU2_DUE]);
    return s.id;
  });
}
const scheduleState = async (id: string) => {
  const s = (await q("select status, cancel_reason from follow_up_schedules where id = $1", [id]))[0] as { status: string; cancel_reason: string | null };
  const steps = (await q("select step, status, reason from follow_up_steps where schedule_id = $1 order by step", [id])) as { step: number; status: string; reason: string | null }[];
  return { status: s.status, cancelReason: s.cancel_reason, steps };
};
/** Pengaturan umum kembali ke nilai bawaan KOLOM (jam kirim, FU-1, 11 frasa; `default` memakai bawaan skema, jadi tidak ada daftar frasa yang ditulis ulang di spec). Tanpa baris ⇒ tidak berbuat apa-apa. Pembersihan uji, bukan jalur aplikasi. */
const resetSettings = () => q("update follow_up_settings set send_start_minute = default, send_end_minute = default, fu1_offset_minutes = default, optout_phrases = default, updated_at = now() where id = 1");
/** Pengaturan berlaku menurut SERVER (API GET), bukan menurut tampilan: dipakai untuk memastikan apa yang benar-benar tersimpan. */
const readSettings = async (p: Page) => ((await (await p.request.get("/api/v1/follow-up/settings")).json()) as { settings: { optOutPhrases: string[]; fu1OffsetMinutes: number; version: string } }).settings;
const controlsOf = async (convId: string) => (await q("select paused_at, opted_out_at, opt_out_source from follow_up_chat_controls where conversation_id = $1", [convId]))[0] as { paused_at: Date | null; opted_out_at: Date | null; opt_out_source: string | null } | undefined;

// ── Webhook bertanda tangan (pola tahap6-template/g3) ──
const sign = (raw: string) => `sha256=${createHmac("sha256", E2E_ENV.META_APP_SECRET).update(raw).digest("hex")}`;
const meta = { display_phone_number: "15550000009", phone_number_id: E2E_PHONE_ID };
const wrap = (value: Record<string, unknown>) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: E2E_WABA, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: meta, ...value } }] }] });
async function customerSays(request: APIRequestContext, o: { waId: string; name: string; text: string }) {
  const id = `wamid.e2e.t6fu.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
  const raw = wrap({ contacts: [{ profile: { name: o.name }, wa_id: o.waId }], messages: [{ from: o.waId, id, timestamp: String(nowSec()), type: "text", text: { body: o.text } }] });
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
/** Bukti visual OPSIONAL (data CONTOH/E2E, tanpa data asli): hanya bila `E2E_SHOT_DIR` diisi; lebar lewat `E2E_SHOT_VIEWPORT` (mis. `1440x900` atau `390x844`). Tidak memengaruhi asersi. */
async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.E2E_SHOT_DIR;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}
function shotViewport(): { viewport: { width: number; height: number }; deviceScaleFactor: 1 } | Record<string, never> {
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(process.env.E2E_SHOT_VIEWPORT ?? "");
  return m ? { viewport: { width: Number(m[1]), height: Number(m[2]) }, deviceScaleFactor: 1 } : {};
}
/** Potongan WILAYAH (bukan halaman penuh): kecil dan bebas banner tetap. Hanya bila `E2E_SHOT_DIR` diisi; data CONTOH/E2E; tidak memengaruhi asersi. */
async function shotEl(el: Locator, name: string): Promise<void> {
  const dir = process.env.E2E_SHOT_DIR;
  if (!dir) return;
  // Wilayah yang lebih tinggi daripada layar terpotong oleh kolom yang dapat digulir dan tertutup header lengket: layar DITINGGIKAN sementara (lebar tidak diubah), gulungan dikembalikan ke atas, lalu dikembalikan.
  const page = el.page();
  const vp = page.viewportSize();
  if (vp) await page.setViewportSize({ width: vp.width, height: Math.max(vp.height, 2000) });
  try {
    await el.evaluate((n) => { window.scrollTo(0, 0); for (let e: HTMLElement | null = n.parentElement; e; e = e.parentElement) e.scrollTop = 0; });
    await el.screenshot({ path: `${dir}/${name}.png`, animations: "disabled", caret: "hide" });
  } finally { if (vp) await page.setViewportSize(vp); }
}
/** Wilayah harus muat di lebar layar dan tanpa geser samping di dalamnya (dipakai pada komputer 1280 dan HP 390). */
async function expectFitsViewport(p: Page, el: Locator, what: string): Promise<void> {
  const vw = p.viewportSize()!.width;
  const box = await el.boundingBox();
  expect(box, `${what}: terlihat`).not.toBeNull();
  expect(box!.x + box!.width, `${what}: tidak melebihi lebar layar`).toBeLessThanOrEqual(vw + 1);
  expect(await el.evaluate((n) => n.scrollWidth - n.clientWidth), `${what}: tanpa geser samping di dalam wilayah`).toBeLessThanOrEqual(1);
}
/** Tanpa `E2E_SHOT_VIEWPORT`: periksa wilayah pada HP 390 DAN komputer 1280 (lalu kembali ke 1280). Dengan variabel itu lebar sudah ditentukan penangkap gambar dan TIDAK diubah (hanya diperiksa pada lebar itu). */
async function fitsAtBothWidths(p: Page, el: Locator, what: string): Promise<void> {
  if (process.env.E2E_SHOT_VIEWPORT) { await expectFitsViewport(p, el, `${what} (${p.viewportSize()!.width} px)`); return; }
  for (const [w, h] of [[390, 844], [1280, 800]] as const) { await p.setViewportSize({ width: w, height: h }); await expectFitsViewport(p, el, `${what} (${w} px)`); }
}
async function openAs(browser: Browser, u: Cred, path: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext(shotViewport());
  const page = await ctx.newPage();
  await login(page, u);
  await page.goto(path);
  return { ctx, page };
}
const csrfOf = async (p: Page) => ((await (await p.request.get("/api/v1/auth/me")).json()) as { csrfToken: string }).csrfToken;
/** Permintaan mengubah data (PUT/PATCH/POST) dengan asal dan token CSRF yang benar. */
const send = async (p: Page, method: "PUT" | "PATCH" | "POST", path: string, data?: unknown) =>
  p.request.fetch(path, { method, data, headers: { origin: new URL(E2E_BASE_URL).origin, "x-csrf-token": await csrfOf(p) } });
const errCode = async (r: { json: () => Promise<unknown> }) => ((await r.json()) as { error?: { code?: string } }).error?.code;

/** Menambah satu frasa lewat kolom "Tambah frasa opt-out" pada wilayah "Pengaturan umum" `g` (belum menyimpan). */
async function addPhraseUi(g: Locator, text: string) {
  await g.getByLabel("Tambah frasa opt-out").fill(text);
  await g.getByRole("button", { name: "Tambah frasa", exact: true }).click();
}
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
const fuPanel = (p: Page) => p.getByRole("region", { name: "Follow-up otomatis" });
const chipTerjadwal = (p: Page) => p.getByRole("button", { name: "Follow-up terjadwal", exact: true });
const chipOptOut = (p: Page) => p.getByRole("button", { name: "Opt-out follow-up", exact: true });

let idA = ""; // percakapan peserta A
let idB = ""; // percakapan peserta B
let scheduleA = "";
let scheduleB = "";
const touched: string[] = []; // id percakapan yang jadwalnya disisipkan spec ini (dibatalkan di afterAll)

test.beforeAll(async () => {
  await setFlags({ inbox: true, follow_up: false }); // follow_up MATI = keadaan bawaan (skenario 1)
});
test.afterAll(async () => {
  try {
    await owner(async (c) => {
      await c.query("update follow_up_team_settings set enabled = false"); // tim yang diaktifkan spec ini dimatikan lagi
      await c.query("update kill_switches set engaged = false, released_at = now(), updated_at = now() where engaged and reason = $1", [KILL_REASON]); // P115-3: kill switch milik skenario 3b dilepas (juga bila skenario berhenti di tengah)
      await c.query("update follow_up_settings set send_start_minute = default, send_end_minute = default, fu1_offset_minutes = default, optout_phrases = default, updated_at = now() where id = 1"); // pengaturan umum kembali ke bawaan (juga bila skenario 2b/2c berhenti di tengah)
      if (touched.length) {
        await c.query("update follow_up_steps set status = 'batal', reason = 'flag_dimatikan', updated_at = now() where status = 'terjadwal' and conversation_id = any($1::uuid[])", [touched]);
        await c.query("update follow_up_schedules set status = 'batal', cancel_reason = 'flag_dimatikan', canceled_at = now(), updated_at = now() where status = 'aktif' and conversation_id = any($1::uuid[])", [touched]);
      }
    });
  } finally {
    await setFlags({ inbox: false, follow_up: false });
  }
});
test.describe.configure({ mode: "serial" });

test.describe("@tahap-6 Tampilan follow-up PR B2 (SIMULASI — tanpa pengiriman, Meta tidak dipanggil, BUKAN bukti Meta nyata): menu, halaman pengaturan, panel percakapan, filter inbox", () => {
  test("1) flag follow_up MATI (bawaan): menu 'Belum tersedia', /follow-up 'Belum tersedia' tanpa pengelola, panel dan chip filter di inbox 'Belum tersedia', TANPA permintaan jaringan ke .../follow-up atau parameter followUp, server 404 FEATURE_DISABLED sebelum izin", async ({ browser, request }) => {
    test.setTimeout(150_000);
    await customerSays(request, { waId: E2E_FU_CUSTOMER_A, name: NAMA_A, text: TEXT_A });
    await customerSays(request, { waId: E2E_FU_CUSTOMER_B, name: NAMA_B, text: TEXT_B });

    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    const seen: string[] = []; // semua permintaan browser ke API follow-up: TIDAK boleh ada selama flag mati
    const listSearches: string[] = []; // query daftar inbox: TIDAK boleh memuat followUp
    p.on("request", (r) => {
      const u = new URL(r.url());
      if (FU_API.test(u.pathname)) seen.push(`${r.method()} ${u.pathname}`);
      if (u.pathname === "/api/v1/inbox/conversations") listSearches.push(u.search);
    });
    await login(p, fx.followup);

    // halaman pengaturan: hanya penjelasan flag; komponen pengelola tidak dirender
    await p.goto("/follow-up");
    const main = p.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "Follow-up otomatis" })).toBeVisible();
    await expect(main.getByText("Belum tersedia · Tahap 6")).toBeVisible();
    await expect(main.getByText(/feature flag follow_up/)).toBeVisible();
    await expect(main.getByRole("region", { name: "Pengaturan umum" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Simpan pengaturan" })).toHaveCount(0);
    // menu: entri lama "Template & Follow-up" bertanda "Belum tersedia"; tidak ada tautan nyata ke /follow-up
    await expect(p.getByRole("link", { name: /Template & Follow-up\s+Belum tersedia/ }).first()).toBeVisible();
    await expect(p.getByRole("link", { name: "Follow-up otomatis" })).toHaveCount(0);

    // inbox: panel "Belum tersedia" (percakapan A dan B), chip filter nonaktif bertanda "Belum tersedia"
    await p.goto("/inbox");
    await expect(p.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();
    idA = await openConversation(p, NAMA_A, TEXT_A);
    const panel = fuPanel(p);
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Belum tersedia · Tahap 6")).toBeVisible();
    await expect(panel.getByText(/feature flag follow_up mati/)).toBeVisible();
    await expect(panel.getByRole("button")).toHaveCount(0); // tanpa tombol jeda/opt-out
    await expect(p.getByRole("button", { name: /^Follow-up terjadwal · Belum tersedia$/ })).toBeDisabled();
    await expect(p.getByRole("button", { name: /^Opt-out follow-up · Belum tersedia$/ })).toBeDisabled();
    idB = await openConversation(p, NAMA_B, TEXT_B);
    await expect(panel.getByText("Belum tersedia · Tahap 6")).toBeVisible();
    expect(idB).not.toBe(idA);

    // server: flag mati ⇒ 404 FEATURE_DISABLED untuk status, jeda, opt-out, pengaturan, tim, perubahan pengaturan, dan filter inbox — walau pengguna berizin
    for (const path of [`/api/v1/conversations/${idA}/follow-up`, "/api/v1/follow-up/settings", "/api/v1/follow-up/teams", "/api/v1/inbox/conversations?followUp=terjadwal"]) {
      const r = await p.request.get(path);
      expect(r.status(), path).toBe(404);
      expect(await errCode(r), path).toBe("FEATURE_DISABLED");
    }
    for (const [method, path, body] of [
      ["PUT", `/api/v1/conversations/${idA}/follow-up/pause`, { paused: true }],
      ["PUT", `/api/v1/conversations/${idA}/follow-up/opt-out`, { optedOut: true }],
      ["PATCH", "/api/v1/follow-up/settings", { fu1OffsetMinutes: 130 }],
    ] as const) {
      const r = await send(p, method, path, body);
      expect(r.status(), `${method} ${path}`).toBe(404);
      expect(await errCode(r), `${method} ${path}`).toBe("FEATURE_DISABLED");
    }

    await sleep(1500); // beri waktu bila ada permintaan yang tertunda
    expect(seen).toEqual([]); // browser tidak pernah memanggil API follow-up selama flag mati
    expect(listSearches.length).toBeGreaterThan(0);
    expect(listSearches.some((s) => s.includes("followUp"))).toBe(false); // parameter filter tidak pernah dikirim
    expect(await q("select 1 from follow_up_schedules where conversation_id = any($1::uuid[])", [[idA, idB]])).toHaveLength(0);
    await ctx.close();

    // flag mati ⇒ 404 SEBELUM izin: pengguna tanpa izin follow-up pun mendapat 404 (bukan 403)
    const b = await openAs(browser, fx.inbox1, "/dashboard");
    const noPerm = await b.page.request.get("/api/v1/follow-up/settings");
    expect(noPerm.status()).toBe(404);
    expect(await errCode(noPerm)).toBe("FEATURE_DISABLED");
    await b.ctx.close();
  });

  test("2) flag follow_up menyala + izin followup.manage: halaman pengaturan (11 frasa bawaan, 08.00–21.30, FU-1 120 menit, dua ASUMSI) → validasi dan simpan pengaturan (dikembalikan ke bawaan) → teks FU-1/FU-2 satu tim (versi 1; teks bertautan ditolak) → aktifkan tim ⇒ Siap → versi 2 + riwayat; tanpa izin: Akses ditolak", async ({ browser }) => {
    test.setTimeout(240_000);
    await setFlags({ follow_up: true });
    const a = await openAs(browser, fx.followup, "/follow-up");
    const p = a.page;
    const main = p.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "Follow-up otomatis" })).toBeVisible();
    // status modul (AGENTS §4) tampil dengan satu rumusan yang sama dengan Beranda dan entri "Belum tersedia" (PR C): simulasi, BUKAN nyata
    await expect(main).toContainText("Terbukti simulasi (Meta tiruan); belum terbukti nyata");
    // menu: tautan nyata "Follow-up otomatis" (halaman aktif); entri "Template & Follow-up" tidak lagi ada
    await expect(p.getByRole("navigation", { name: "Navigasi utama" }).getByRole("link", { name: "Follow-up otomatis" })).toHaveAttribute("aria-current", "page");
    await expect(p.getByRole("link", { name: /Template & Follow-up/ })).toHaveCount(0);

    // pengaturan umum: nilai bawaan dari server
    const gen = p.getByRole("region", { name: "Pengaturan umum" });
    const start = gen.getByLabel("Jam mulai kirim (HH.MM)");
    const end = gen.getByLabel("Jam berakhir kirim (HH.MM)");
    const fu1 = gen.getByLabel("Waktu FU-1 (menit setelah pesan pelanggan)");
    const phrases = gen.getByRole("list", { name: "Frasa opt-out" });
    const saveSettings = gen.getByRole("button", { name: "Simpan pengaturan" });
    await expect(start).toHaveValue("08.00", { timeout: 20_000 });
    await expect(end).toHaveValue("21.30");
    await expect(fu1).toHaveValue("120");
    await expect(phrases.getByRole("listitem")).toHaveCount(11);
    await expect(phrases.getByText("bawaan", { exact: true })).toHaveCount(11); // semua frasa awal bertanda "bawaan"
    await expect(gen.getByText("Asia/Jakarta")).toBeVisible();
    await expect(saveSettings).toBeDisabled(); // belum ada perubahan
    const fixed = p.getByRole("region", { name: "Nilai tetap dan ASUMSI" });
    await expect(fixed.getByText("ASUMSI", { exact: true })).toHaveCount(2); // margin 5 menit + toleransi 60 menit belum diputuskan pemilik
    await expect(fixed).toContainText("5 menit");
    await expect(fixed).toContainText("60 menit");
    for (const d of ["D-63", "D-64", "D-65", "D-67"]) await expect(fixed).toContainText(d);

    // validasi dini: jam mulai ≥ jam berakhir ⇒ pesan, tombol simpan nonaktif; "Kembalikan ke bawaan" memulihkan
    await start.fill("22.00");
    await expect(gen.getByRole("alert").filter({ hasText: "Jam mulai harus lebih awal dari jam berakhir." })).toBeVisible();
    await expect(saveSettings).toBeDisabled();
    await gen.getByRole("button", { name: /^Kembalikan jam kirim ke bawaan/ }).click();
    await expect(start).toHaveValue("08.00");

    // ubah FU-1 dan tambah satu frasa dalam SATU simpan (PATCH hanya field yang berubah) → tersimpan dan bertahan setelah muat ulang
    await fu1.fill("150");
    await expect(gen.getByText(/150 menit = 2 jam 30 menit/)).toBeVisible();
    await gen.getByLabel("Tambah frasa opt-out").fill(NEW_PHRASE);
    await gen.getByRole("button", { name: "Tambah frasa", exact: true }).click();
    await expect(phrases.getByRole("listitem")).toHaveCount(12);
    await expect(phrases.getByRole("listitem").filter({ hasText: NEW_PHRASE }).getByText("bawaan", { exact: true })).toHaveCount(0); // frasa tambahan tidak bertanda bawaan
    // U-06: "Hapus" menghilangkan tombolnya sendiri ⇒ fokus pindah ke kolom "Tambah frasa" (tidak jatuh ke body); frasa ditambahkan lagi agar alur berikutnya tidak berubah
    await gen.getByRole("button", { name: `Hapus frasa ${NEW_PHRASE}` }).click();
    await expect(phrases.getByRole("listitem")).toHaveCount(11);
    await expect(gen.getByLabel("Tambah frasa opt-out")).toBeFocused();
    await gen.getByLabel("Tambah frasa opt-out").fill(NEW_PHRASE);
    await gen.getByRole("button", { name: "Tambah frasa", exact: true }).click();
    await expect(phrases.getByRole("listitem")).toHaveCount(12);
    await expect(saveSettings).toBeEnabled();
    await saveSettings.click();
    await expect(gen.getByRole("status").filter({ hasText: "Pengaturan disimpan." })).toBeVisible({ timeout: 15_000 });
    const saved = (await q("select fu1_offset_minutes, send_start_minute, send_end_minute, optout_phrases from follow_up_settings where id = 1"))[0] as { fu1_offset_minutes: number; send_start_minute: number; send_end_minute: number; optout_phrases: string[] };
    expect(saved.fu1_offset_minutes).toBe(150);
    expect([saved.send_start_minute, saved.send_end_minute]).toEqual([480, 1290]); // jam kirim tidak berubah (tidak dikirim)
    expect(saved.optout_phrases).toContain(NEW_PHRASE);
    await p.reload();
    await expect(fu1).toHaveValue("150", { timeout: 20_000 });
    await expect(phrases.getByRole("listitem")).toHaveCount(12);

    // kembalikan ke bawaan lewat UI (kolom FU-1 dan daftar frasa) dan simpan; keadaan akhir = bawaan
    await gen.getByRole("button", { name: /^Kembalikan waktu FU-1 ke bawaan/ }).click();
    await gen.getByRole("button", { name: "Kembalikan daftar frasa ke bawaan" }).click();
    await expect(fu1).toHaveValue("120");
    await expect(phrases.getByRole("listitem")).toHaveCount(11);
    await saveSettings.click();
    await expect(gen.getByRole("status").filter({ hasText: "Pengaturan disimpan." })).toBeVisible({ timeout: 15_000 });
    await p.reload();
    await expect(fu1).toHaveValue("120", { timeout: 20_000 });
    await expect(phrases.getByRole("listitem")).toHaveCount(11);

    // tim: awalnya belum ada teks ⇒ tidak dapat diaktifkan (D-60, tanpa teks contoh bawaan)
    const team = p.getByRole("article", { name: TEAM_NAME });
    const step1 = team.getByRole("group", { name: "Langkah FU-1" });
    const step2 = team.getByRole("group", { name: "Langkah FU-2" });
    const activate = team.getByRole("button", { name: "Aktifkan follow-up tim" });
    await expect(team.getByText("Follow-up belum diaktifkan", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(team.getByText("Teks belum diisi — follow-up tim ini tidak dapat diaktifkan.")).toHaveCount(2);
    await expect(step1.getByLabel("Teks FU-1", { exact: true })).toHaveValue(""); // tidak ada teks contoh bawaan
    await expect(activate).toBeDisabled();
    await expect(team.getByText(/Belum dapat diaktifkan: Teks FU-1 belum diisi\./)).toBeVisible();

    // simpan teks FU-1 (versi 1) dan FU-2 (teks bertautan ditolak SERVER dan pesannya tampil di bawah textarea; tidak ada versi tersimpan)
    await step1.getByLabel("Teks FU-1", { exact: true }).fill(FU_TEXT_1);
    await step1.getByRole("button", { name: "Simpan sebagai versi baru" }).click();
    await expect(team.getByText("Teks FU-1 tersimpan sebagai versi 1.")).toBeVisible({ timeout: 15_000 });
    await expect(step1.getByText(/versi berlaku v1/)).toBeVisible();
    await step2.getByLabel("Teks FU-2", { exact: true }).fill(FU_TEXT_LINK);
    await step2.getByRole("button", { name: "Simpan sebagai versi baru" }).click();
    await expect(step2.getByRole("alert")).toContainText("tidak boleh memuat tautan", { timeout: 15_000 });
    await expect(step2.getByText(/versi berlaku/)).toHaveCount(0);
    const teamId = await teamIdOf();
    expect(await q("select 1 from follow_up_text_versions where team_id = $1 and step = 2", [teamId])).toHaveLength(0);
    await step2.getByLabel("Teks FU-2", { exact: true }).fill(FU_TEXT_2);
    await step2.getByRole("button", { name: "Simpan sebagai versi baru" }).click();
    await expect(team.getByText("Teks FU-2 tersimpan sebagai versi 1.")).toBeVisible({ timeout: 15_000 });
    await expect(step2.getByRole("alert")).toHaveCount(0); // galat lama hilang setelah simpan sah
    // P115-4: tim BELUM diaktifkan ⇒ tanpa kalimat "teks baru LANGSUNG berlaku" (teks yang disimpan belum dipakai mengirim apa pun)
    await expect(team.getByRole("note")).toHaveCount(0);
    await shotEl(team, "p115-4-tim-belum-diaktifkan");

    // aktifkan tim ⇒ "Siap"
    await expect(activate).toBeEnabled();
    await activate.click();
    await expect(team.getByRole("status").filter({ hasText: "Follow-up tim diaktifkan." })).toBeVisible({ timeout: 15_000 });
    await expect(team.getByText("Follow-up diaktifkan", { exact: true })).toBeVisible();
    await expect(team.getByText("Siap", { exact: true })).toBeVisible();
    await expect(team.getByRole("button", { name: "Nonaktifkan follow-up tim" })).toBeVisible();
    expect((await q("select enabled from follow_up_team_settings where team_id = $1", [teamId]))[0]?.enabled).toBe(true);
    // P115-4: tim SUDAH diaktifkan ⇒ tepat di atas tombol simpan tiap langkah tertulis bahwa teks baru LANGSUNG berlaku untuk langkah yang belum dikirim; kalimatnya menjadi deskripsi aksesibel tombol simpan
    for (const [n, st] of [[1, step1], [2, step2]] as const) {
      const note = st.getByRole("note");
      await expect(note).toHaveCount(1);
      await expect(note).toContainText(`teks FU-${n} yang Anda simpan LANGSUNG berlaku untuk langkah FU-${n} tim ini yang belum dikirim`);
      await expect(st.getByRole("button", { name: "Simpan sebagai versi baru" })).toHaveAccessibleDescription(/LANGSUNG berlaku/);
    }
    await fitsAtBothWidths(p, team, "kartu tim yang diaktifkan");
    await shotEl(team, "p115-4-kartu-tim-aktif-catatan");

    // U-06: konfirmasi nonaktifkan tim — fokus pada tombol konfirmasi pertama; Batal mengembalikan fokus ke tombol pemicu; tim tetap aktif (tidak ada permintaan yang dikirim)
    await team.getByRole("button", { name: "Nonaktifkan follow-up tim" }).click();
    await expect(team.getByRole("button", { name: "Ya, nonaktifkan" })).toBeFocused();
    await team.getByRole("button", { name: "Batal" }).click();
    await expect(team.getByRole("button", { name: "Nonaktifkan follow-up tim" })).toBeFocused();
    expect((await q("select enabled from follow_up_team_settings where team_id = $1", [teamId]))[0]?.enabled).toBe(true);

    // U-04: riwayat FU-1 dibuka SEBELUM menyimpan versi kedua (daftar v1), lalu tetap terbuka dan dimuat ulang sesudah simpan (2 item, terbaru dulu; tidak macet pada "Memuat riwayat…")
    await step1.getByText("Riwayat versi FU-1").click();
    await expect(step1.getByRole("listitem")).toHaveCount(1, { timeout: 15_000 });
    await expect(step1.getByRole("listitem").first()).toContainText("v1");
    await step1.getByLabel("Teks FU-1", { exact: true }).fill(FU_TEXT_1_V2);
    await step1.getByRole("button", { name: "Simpan sebagai versi baru" }).click();
    await expect(team.getByText("Teks FU-1 tersimpan sebagai versi 2.")).toBeVisible({ timeout: 15_000 });
    await expect(step1.getByRole("listitem")).toHaveCount(2, { timeout: 15_000 });
    await expect(step1.getByRole("listitem").first()).toContainText("v2");
    await expect(step1.getByRole("listitem").last()).toContainText("v1");
    await expect(step1.getByText("Memuat riwayat…")).toHaveCount(0);
    await expect(team.getByRole("note")).toHaveCount(2); // P115-4: sesudah simpan daftar tim dimuat ulang; kalimat tetap ada pada kedua langkah
    await a.ctx.close();

    // pengguna TANPA izin followup.manage: "Akses ditolak", menu tanpa entri apa pun untuk follow-up, server 403 (flag menyala ⇒ izin diperiksa)
    const b = await openAs(browser, fx.inbox1, "/follow-up");
    await expect(b.page.getByRole("heading", { name: "Akses ditolak" })).toBeVisible();
    await expect(b.page.getByRole("region", { name: "Pengaturan umum" })).toHaveCount(0);
    // flag menyala tetapi pengguna tidak berizin kelola: tidak ada tautan nyata dan TIDAK ada entri "Template & Follow-up — Belum tersedia" (fitur sudah menyala; entri itu menyesatkan)
    await expect(b.page.getByRole("link", { name: /Template & Follow-up/ })).toHaveCount(0);
    await expect(b.page.getByRole("link", { name: "Follow-up otomatis" })).toHaveCount(0);
    expect((await b.page.request.get("/api/v1/follow-up/settings")).status()).toBe(403);
    // PR P115-1/2: body PATCH kini WAJIB memuat `expectedVersion` (validasi tipe dasar mendahului izin; ADR-0048 §2). Token sembarang dipakai agar permintaan sampai ke pemeriksaan izin: yang diuji tetap penolakan 403 (bukan 400).
    expect((await send(b.page, "PATCH", "/api/v1/follow-up/settings", { expectedVersion: "token-basi-e2e", fu1OffsetMinutes: 130 })).status()).toBe(403);
    expect((await send(b.page, "POST", `/api/v1/follow-up/teams/${teamId}/texts`, { step: 1, body: FU_TEXT_1 })).status()).toBe(403);
    expect(await q("select 1 from follow_up_text_versions where team_id = $1", [teamId])).toHaveLength(3); // tepat tiga versi yang disimpan skenario ini (FU-1 v1, FU-2 v1, FU-1 v2)
    await b.ctx.close();
  });

  test("2b) P115-1 (reproduksi): dua sesi pengelola membuka pengaturan bersamaan; sesi kedua menyimpan dari tampilan basi ⇒ ditolak dengan peringatan 'sudah diubah' dan tombol 'Muat ulang pengaturan'; frasa pengelola pertama TIDAK tertimpa; sesudah muat ulang kedua frasa tersimpan", async ({ browser }) => {
    test.setTimeout(240_000);
    await setFlags({ follow_up: true });
    await resetSettings(); // mulai dari bawaan: 11 frasa, FU-1 120 menit
    const a = await openAs(browser, fx.followup, "/follow-up");
    const b = await openAs(browser, fx.followup, "/follow-up");
    try {
      const genA = a.page.getByRole("region", { name: "Pengaturan umum" });
      const genB = b.page.getByRole("region", { name: "Pengaturan umum" });
      const listB = genB.getByRole("list", { name: "Frasa opt-out" });
      const saveA = genA.getByRole("button", { name: "Simpan pengaturan" });
      const saveB = genB.getByRole("button", { name: "Simpan pengaturan" });
      const staleB = genB.getByRole("alert").filter({ hasText: "sudah diubah" });
      const savedFlash = (g: Locator) => g.getByRole("status").filter({ hasText: "Pengaturan disimpan." });
      const updatedAudits = async () => Number((await q("select count(*)::int as n from audit_log where action = 'follow_up_settings.updated'"))[0]?.n);

      // KEDUA sesi sudah memuat versi awal yang SAMA (11 frasa) sebelum ada yang menyimpan
      for (const g of [genA, genB]) {
        await expect(g.getByLabel("Jam mulai kirim (HH.MM)")).toHaveValue("08.00", { timeout: 20_000 });
        await expect(g.getByRole("list", { name: "Frasa opt-out" }).getByRole("listitem")).toHaveCount(11);
      }
      const v0 = (await readSettings(a.page)).version;

      // kontrak HTTP: tanpa expectedVersion ⇒ 400 VALIDATION_ERROR; token yang tidak cocok ⇒ 409 FOLLOW_UP_SETTINGS_STALE; keduanya tanpa perubahan
      const noToken = await send(a.page, "PATCH", "/api/v1/follow-up/settings", { fu1OffsetMinutes: 130 });
      expect(noToken.status()).toBe(400);
      expect(await errCode(noToken)).toBe("VALIDATION_ERROR");
      const badToken = await send(a.page, "PATCH", "/api/v1/follow-up/settings", { expectedVersion: "token-basi-e2e", fu1OffsetMinutes: 130 });
      expect(badToken.status()).toBe(409);
      expect(await errCode(badToken)).toBe("FOLLOW_UP_SETTINGS_STALE");
      expect((await readSettings(a.page)).version).toBe(v0);

      // pengelola A menambah frasa lalu menyimpan ⇒ berhasil
      await addPhraseUi(genA, PHRASE_A);
      await expect(saveA).toBeEnabled();
      await saveA.click();
      await expect(savedFlash(genA)).toBeVisible({ timeout: 15_000 });
      const afterA = await readSettings(a.page);
      expect(afterA.optOutPhrases).toContain(PHRASE_A);
      expect(afterA.version).not.toBe(v0);

      // pengelola B (tampilan basi: tanpa frasa A) menambah frasa lain lalu menyimpan ⇒ DITOLAK: peringatan role=alert, tidak ada pesan sukses, tidak ada yang tertulis di server
      const auditsBefore = await updatedAudits();
      await addPhraseUi(genB, PHRASE_B);
      await expect(saveB).toBeEnabled();
      await saveB.click();
      await expect(staleB).toBeVisible({ timeout: 15_000 });
      await expect(staleB).toContainText("TIDAK disimpan");
      await expect(staleB).toContainText("DIBUANG");
      await shot(b.page, "p115-1-simpan-ditolak-basi");
      await expect(staleB).toContainText(`tambah frasa "${PHRASE_B}"`); // P115-1: ketikan pengelola kedua tidak hilang tanpa jejak (ringkasan di peringatan)
      await expect(savedFlash(genB)).toHaveCount(0);
      const afterStale = await readSettings(b.page);
      expect(afterStale.optOutPhrases).toContain(PHRASE_A); // frasa pengelola pertama tidak tertimpa
      expect(afterStale.optOutPhrases).not.toContain(PHRASE_B); // frasa B tidak tersimpan diam-diam
      expect(afterStale.version).toBe(afterA.version);
      expect(await updatedAudits()).toBe(auditsBefore); // penolakan tidak menulis audit perubahan
      await expect(listB.getByRole("listitem").filter({ hasText: PHRASE_B })).toHaveCount(1); // draf B tetap tampak sampai pengelola memutuskan memuat ulang

      // "Muat ulang pengaturan" ⇒ form dibangun ulang dari nilai server: frasa A muncul, draf B dibuang (dengan catatan jujur), fokus di kolom "Tambah frasa"
      await genB.getByRole("button", { name: "Muat ulang pengaturan", exact: true }).click();
      await expect(staleB).toHaveCount(0, { timeout: 15_000 });
      await expect(listB.getByRole("listitem").filter({ hasText: PHRASE_A })).toHaveCount(1, { timeout: 15_000 });
      await expect(listB.getByRole("listitem").filter({ hasText: PHRASE_B })).toHaveCount(0);
      await expect(listB.getByRole("listitem")).toHaveCount(12);
      await expect(genB.getByRole("status").filter({ hasText: "sudah DIBUANG" })).toBeVisible();
      await expect(genB.getByRole("status").filter({ hasText: "sudah DIBUANG" })).toContainText(`tambah frasa "${PHRASE_B}"`); // ringkasan perubahan yang dibuang dibawa ke catatan sesudah muat ulang
      await expect(genB.getByLabel("Tambah frasa opt-out")).toBeFocused();
      await shot(b.page, "p115-1-sesudah-muat-ulang");
      await expect(saveB).toBeDisabled(); // tidak ada perubahan lokal sesudah muat ulang

      // B mengulang perubahannya dari tampilan yang segar ⇒ berhasil, dan server memuat KEDUA frasa
      await addPhraseUi(genB, PHRASE_B);
      await saveB.click();
      await expect(savedFlash(genB)).toBeVisible({ timeout: 15_000 });
      const finalS = await readSettings(b.page);
      expect(finalS.optOutPhrases).toHaveLength(13);
      expect(finalS.optOutPhrases).toEqual(expect.arrayContaining([PHRASE_A, PHRASE_B]));
      expect(finalS.version).not.toBe(afterA.version);

      // U-R2: simpan SUKSES KEDUA pada muatan halaman yang SAMA (form B hanya dibangun ulang oleh "Muat ulang pengaturan", bukan oleh simpan): `version` diperbarui dari jawaban PATCH, jadi simpan kedua memakai
      // token baru. Bila tidak, simpan kedua ditolak 409 palsu ("sudah diubah") padahal tidak ada pengelola lain yang menyimpan. Sukses = Simpan kembali nonaktif ("Tidak ada perubahan.") tanpa peringatan apa pun.
      const auditsBeforeC = await updatedAudits();
      await addPhraseUi(genB, PHRASE_C);
      await expect(saveB).toBeEnabled();
      await saveB.click();
      await expect(saveB).toBeDisabled({ timeout: 15_000 });
      await expect(genB.getByText("Tidak ada perubahan.")).toBeVisible();
      await expect(savedFlash(genB)).toBeVisible();
      await expect(staleB).toHaveCount(0);
      await expect(genB.getByRole("alert")).toHaveCount(0);
      const afterC = await readSettings(b.page);
      expect(afterC.optOutPhrases).toHaveLength(14);
      expect(afterC.optOutPhrases).toEqual(expect.arrayContaining([PHRASE_A, PHRASE_B, PHRASE_C]));
      expect(afterC.version).not.toBe(finalS.version);
      expect(await updatedAudits()).toBe(auditsBeforeC + 1); // tepat satu audit untuk simpan kedua (tanpa penolakan yang menulis, tanpa simpan ganda)

      // sesi A kini yang basi (B sudah menyimpan): perubahan non-frasa pun ditolak (tidak ada jalan pintas "tidak menyentuh daftar")
      await genA.getByLabel("Waktu FU-1 (menit setelah pesan pelanggan)").fill("130");
      await saveA.click();
      await expect(genA.getByRole("alert").filter({ hasText: "sudah diubah" })).toBeVisible({ timeout: 15_000 });
      expect((await readSettings(a.page)).fu1OffsetMinutes).toBe(120);
    } finally {
      await a.ctx.close();
      await b.ctx.close();
      await resetSettings();
    }
  });

  test("2c) P115-2: menghapus frasa BAWAAN meminta konfirmasi inline (Batal = tetap; Ya = hilang dari draf; simpan = hilang di server dan tercatat di audit); 'Pulihkan frasa bawaan (N)' mengembalikannya ke POSISINYA (sebelum simpan: draf identik, Simpan nonaktif); frasa non-bawaan dihapus tanpa konfirmasi; tiga simpan sukses berturut-turut pada satu muatan halaman tidak stale; server menolak tanpa pengakuan", async ({ browser }) => {
    test.setTimeout(240_000);
    await setFlags({ follow_up: true });
    await resetSettings();
    const a = await openAs(browser, fx.followup, "/follow-up");
    try {
      const p = a.page;
      const gen = p.getByRole("region", { name: "Pengaturan umum" });
      const phrases = gen.getByRole("list", { name: "Frasa opt-out" });
      const save = gen.getByRole("button", { name: "Simpan pengaturan" });
      const confirm = gen.getByRole("group", { name: "Konfirmasi hapus frasa bawaan" });
      const yes = confirm.getByRole("button", { name: "Ya, hapus frasa bawaan", exact: true });
      const cancel = confirm.getByRole("button", { name: "Batal", exact: true });
      const del = (phrase: string) => gen.getByRole("button", { name: `Hapus frasa ${phrase}`, exact: true });
      const restore = (n: number) => gen.getByRole("button", { name: `Pulihkan frasa bawaan (${n})`, exact: true });
      const missingNote = gen.getByText(/Frasa bawaan yang TIDAK ada di daftar ini: stop\./);
      const savedFlash = gen.getByRole("status").filter({ hasText: "Pengaturan disimpan." });
      const form = gen.getByRole("form", { name: "Form pengaturan umum follow-up" });
      const noChange = gen.getByText("Tidak ada perubahan.");
      const stale = gen.getByRole("alert").filter({ hasText: "sudah diubah" });
      /** Urutan frasa MENURUT TAMPILAN (teks `<span>` pertama tiap butir), untuk dibandingkan dengan urutan di server. */
      const orderOf = () => phrases.locator("li > span:first-child").allTextContents();

      await expect(phrases.getByRole("listitem")).toHaveCount(11, { timeout: 20_000 });
      const v0 = (await readSettings(p)).version; // token keadaan awal (bawaan): kembali ke nilai ini bila daftar dikembalikan persis (isi dan urutan)
      await expect(phrases.getByText(STOP, { exact: true })).toHaveCount(1);
      await expect(gen.getByRole("button", { name: /^Pulihkan frasa bawaan/ })).toHaveCount(0); // tidak ada frasa bawaan yang hilang ⇒ tidak ada tombol
      await expect(confirm).toHaveCount(0);

      // Hapus frasa bawaan ⇒ konfirmasi (fokus ke "Ya", akibat disebut jujur, belum ada yang dihapus); Batal ⇒ frasa tetap, fokus kembali ke tombol "Hapus" frasa itu
      await del(STOP).click();
      await expect(confirm).toBeVisible();
      await expect(confirm).toContainText(`Frasa "${STOP}" termasuk permintaan berhenti yang wajib dikenali secara bawaan`);
      await expect(confirm).toContainText("TIDAK lagi tercatat berhenti secara otomatis");
      await expect(confirm).toContainText("tetap dapat menerima follow-up");
      await expect(yes).toBeFocused();
      await shot(p, "p115-2-konfirmasi-hapus-frasa-bawaan");
      await expect(phrases.getByRole("listitem")).toHaveCount(11);
      await expect(save).toBeDisabled();
      await cancel.click();
      await expect(confirm).toHaveCount(0);
      await expect(phrases.getByRole("listitem")).toHaveCount(11);
      await expect(phrases.getByText(STOP, { exact: true })).toHaveCount(1);
      await expect(del(STOP)).toBeFocused();
      await expect(save).toBeDisabled();
      expect((await readSettings(p)).optOutPhrases).toContain(STOP);

      // satu konfirmasi pada satu waktu: memilih frasa bawaan lain mengganti konfirmasi, bukan menambah
      await del(STOP).click();
      await del("berhenti").click();
      await expect(confirm).toHaveCount(1);
      await expect(confirm).toContainText('Frasa "berhenti" termasuk');
      await cancel.click();
      await expect(confirm).toHaveCount(0);
      await expect(del("berhenti")).toBeFocused();
      await expect(phrases.getByRole("listitem")).toHaveCount(11);

      // U-R3: hapus (dikonfirmasi) DUA frasa bawaan lalu "Pulihkan frasa bawaan (2)" SEBELUM menyimpan ⇒ draf kembali IDENTIK dengan yang tersimpan, isi DAN urutan ("stop" kembali ke posisi pertama, bukan ke akhir):
      // Simpan nonaktif dan "Tidak ada perubahan." (dulu: himpunan sama, urutan beda ⇒ "dirty" palsu; simpan menulis ulang urutan, membuat audit, dan menaikkan token versi)
      const auditsBeforeR3 = Number((await q("select count(*)::int as n from audit_log where action = 'follow_up_settings.updated'"))[0]?.n);
      await del("berhenti").click();
      await yes.click();
      await del(STOP).click();
      await yes.click();
      await expect(phrases.getByRole("listitem")).toHaveCount(9);
      await expect(save).toBeEnabled();
      await expect(restore(2)).toBeVisible();
      await restore(2).click();
      await expect(phrases.getByRole("listitem")).toHaveCount(11);
      expect(await orderOf()).toEqual((await readSettings(p)).optOutPhrases); // urutan di layar = urutan di server
      await expect(save).toBeDisabled();
      await expect(noChange).toBeVisible();
      await expect(gen.getByRole("button", { name: /^Pulihkan frasa bawaan/ })).toHaveCount(0);
      await expect(missingNote).toHaveCount(0);
      expect(Number((await q("select count(*)::int as n from audit_log where action = 'follow_up_settings.updated'"))[0]?.n)).toBe(auditsBeforeR3); // tidak ada simpan, tidak ada audit
      expect((await readSettings(p)).version).toBe(v0);

      // ulangi dan konfirmasi ⇒ frasa hilang dari DRAF (server belum berubah), catatan tetap dan tombol "Pulihkan frasa bawaan (1)" muncul, fokus ke kolom "Tambah frasa"
      await del(STOP).click();
      await yes.click();
      await expect(confirm).toHaveCount(0);
      await expect(phrases.getByRole("listitem")).toHaveCount(10);
      await expect(phrases.getByText(STOP, { exact: true })).toHaveCount(0);
      await expect(gen.getByLabel("Tambah frasa opt-out")).toBeFocused();
      await expect(missingNote).toBeVisible();
      await expect(restore(1)).toBeVisible();
      await expect(save).toBeEnabled();
      expect((await readSettings(p)).optOutPhrases).toContain(STOP);

      // simpan ⇒ hilang di server (pengakuan dikirim UI); audit mencatat penghapusan sadar; catatan bertahan sesudah muat ulang halaman
      await save.click();
      await expect(savedFlash).toBeVisible({ timeout: 15_000 });
      const saved = await readSettings(p);
      expect(saved.optOutPhrases).not.toContain(STOP);
      expect(saved.optOutPhrases).toHaveLength(10);
      const audits = (await q("select to_jsonb(a) as r from audit_log a where action = 'follow_up_settings.updated'")) as { r: { metadata: Record<string, unknown> } }[];
      expect(audits.some((x) => Array.isArray(x.r.metadata.removedDefaults) && (x.r.metadata.removedDefaults as string[]).includes(STOP) && x.r.metadata.acknowledged === true)).toBe(true);
      await p.reload();
      await expect(phrases.getByRole("listitem")).toHaveCount(10, { timeout: 20_000 });
      await expect(missingNote).toBeVisible();
      await expect(missingNote).toContainText("tombol balasan cepat atau tombol interaktif"); // U-R1: catatan tetap jujur soal tombol template (D-67)
      // penanda DOM pada form: bila sesudah ini halaman dimuat ulang atau form dibangun ulang, penanda hilang (U-R2: semua simpan di bawah memakai SATU muatan halaman dan SATU form)
      await form.evaluate((el) => el.setAttribute("data-e2e-satu-muatan", "ya"));

      // "Pulihkan frasa bawaan (1)" ⇒ kembali ke DRAF (tanpa menyimpan; tanpa konfirmasi); simpan ⇒ server memuat frasa itu lagi
      await restore(1).click();
      await expect(phrases.getByText(STOP, { exact: true })).toHaveCount(1);
      await expect(phrases.getByRole("listitem")).toHaveCount(11);
      expect((await orderOf())[0]).toBe(STOP); // U-R3: kembali ke posisi bawaannya (paling depan), bukan ke akhir daftar
      await expect(gen.getByRole("button", { name: /^Pulihkan frasa bawaan/ })).toHaveCount(0);
      await expect(gen.getByText(/Frasa bawaan yang TIDAK ada di daftar ini/)).toHaveCount(0);
      expect((await readSettings(p)).optOutPhrases).not.toContain(STOP);
      await expect(save).toBeEnabled();
      await save.click();
      await expect(savedFlash).toBeVisible({ timeout: 15_000 });
      const restored = await readSettings(p);
      expect(restored.optOutPhrases).toContain(STOP);
      expect(restored.optOutPhrases).toHaveLength(11);
      expect(restored.optOutPhrases[0]).toBe(STOP);
      expect(restored.version).toBe(v0); // daftar kembali PERSIS ke keadaan awal (isi dan urutan) ⇒ token sama dengan awal

      // frasa NON-bawaan dihapus TANPA konfirmasi
      await addPhraseUi(gen, NEW_PHRASE);
      await expect(phrases.getByRole("listitem")).toHaveCount(12);
      await del(NEW_PHRASE).click();
      await expect(confirm).toHaveCount(0);
      await expect(phrases.getByRole("listitem")).toHaveCount(11);
      await expect(save).toBeDisabled(); // draf kembali sama dengan yang tersimpan

      // U-R2: simpan SUKSES KEDUA dan KETIGA pada muatan halaman yang SAMA (halaman hanya dimuat ulang sekali, sebelum "Pulihkan"; simpan "Pulihkan" di atas adalah yang pertama). `version` diperbarui dari jawaban
      // PATCH tiap kali, jadi simpan berikutnya tidak ditolak 409 palsu ("sudah diubah"). Sukses = Simpan kembali nonaktif ("Tidak ada perubahan.") dan tidak ada peringatan sama sekali.
      const saveOk = async () => {
        await expect(save).toBeEnabled();
        await save.click();
        await expect(save).toBeDisabled({ timeout: 15_000 });
        await expect(noChange).toBeVisible();
        await expect(stale).toHaveCount(0);
        await expect(gen.getByRole("alert")).toHaveCount(0);
        await expect(savedFlash).toBeVisible();
      };
      await addPhraseUi(gen, NEW_PHRASE);
      await expect(phrases.getByRole("listitem")).toHaveCount(12);
      await saveOk();
      const second = await readSettings(p);
      expect(second.optOutPhrases).toContain(NEW_PHRASE);
      expect(second.optOutPhrases).toHaveLength(12);
      expect(second.version).not.toBe(restored.version);
      await del(NEW_PHRASE).click(); // frasa non-bawaan ⇒ tanpa konfirmasi, lalu disimpan
      await expect(confirm).toHaveCount(0);
      await expect(phrases.getByRole("listitem")).toHaveCount(11);
      await saveOk();
      const third = await readSettings(p);
      expect(third.optOutPhrases).not.toContain(NEW_PHRASE);
      expect(third.optOutPhrases).toHaveLength(11);
      expect(third.version).toBe(v0); // kembali ke keadaan awal lagi ⇒ token awal
      await expect(form).toHaveAttribute("data-e2e-satu-muatan", "ya"); // form yang sama sejak muat ulang (tidak dibangun ulang oleh simpan)

      // pagar di SERVER: permintaan langsung yang menghapus frasa bawaan tanpa pengakuan ⇒ 409, tanpa perubahan
      const cur = await readSettings(p);
      const noAck = await send(p, "PATCH", "/api/v1/follow-up/settings", { expectedVersion: cur.version, optOutPhrases: cur.optOutPhrases.filter((x) => x !== "berhenti") });
      expect(noAck.status()).toBe(409);
      expect(await errCode(noAck)).toBe("FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED");
      const unchanged = await readSettings(p);
      expect(unchanged.optOutPhrases).toContain("berhenti");
      expect(unchanged.version).toBe(cur.version);
    } finally {
      await a.ctx.close();
      await resetSettings();
    }
  });

  test("2d) P115-4: kalimat 'teks baru LANGSUNG berlaku' hanya pada tim yang follow-up-nya sudah diaktifkan: hilang saat dinonaktifkan lewat UI, kembali saat diaktifkan lagi; tidak ada teks yang disimpan; tanpa geser samping", async ({ browser }) => {
    test.setTimeout(120_000);
    await setFlags({ follow_up: true });
    const teamId = await teamIdOf();
    expect((await q("select enabled from follow_up_team_settings where team_id = $1", [teamId]))[0]?.enabled, "prasyarat: tim diaktifkan oleh skenario 2").toBe(true);
    const a = await openAs(browser, fx.followup, "/follow-up");
    const p = a.page;
    try {
      const team = p.getByRole("article", { name: TEAM_NAME });
      await expect(team.getByRole("note")).toHaveCount(2, { timeout: 20_000 }); // FU-1 dan FU-2
      await team.getByRole("button", { name: "Nonaktifkan follow-up tim" }).click();
      await team.getByRole("button", { name: "Ya, nonaktifkan" }).click();
      await expect(team.getByText("Follow-up belum diaktifkan", { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(team.getByRole("note")).toHaveCount(0); // belum diaktifkan ⇒ tanpa kalimat
      await shotEl(team, "p115-4-sesudah-dinonaktifkan");
      await team.getByRole("button", { name: "Aktifkan follow-up tim" }).click(); // pulihkan keadaan untuk skenario 3 dan 4
      await expect(team.getByText("Follow-up diaktifkan", { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(team.getByRole("note")).toHaveCount(2);
      await fitsAtBothWidths(p, team, "kartu tim yang diaktifkan lagi");
      expect((await q("select enabled from follow_up_team_settings where team_id = $1", [teamId]))[0]?.enabled).toBe(true);
      expect(await q("select 1 from follow_up_text_versions where team_id = $1", [teamId])).toHaveLength(3); // tidak ada teks baru yang disimpan (skenario 4 menuntut tepat tiga follow_up_text.saved)
    } finally {
      await a.ctx.close();
      await q("update follow_up_team_settings set enabled = true, updated_at = now() where team_id = $1", [teamId]); // jaring pengaman: keadaan awal skenario 3 dan 4 (diaktifkan)
    }
  });

  test("3) panel percakapan: jadwal FU-1/FU-2 + jam WIB, filter inbox, jeda (jadwal batal) dan lanjutkan, opt-out dengan konfirmasi dan cabut; pengguna tanpa followup.control tidak melihat tombol dan ditolak server (403); balasan pelanggan memuat ulang panel", async ({ browser, request }) => {
    test.setTimeout(240_000);
    scheduleA = await seedSchedule(idA);
    touched.push(idA);
    const a = await openAs(browser, fx.followup, "/inbox");
    const p = a.page;
    await expect(chipTerjadwal(p)).toBeEnabled({ timeout: 20_000 }); // nav dimuat: flag menyala ⇒ chip aktif
    await expect(chipOptOut(p)).toBeEnabled();
    await openConversation(p, NAMA_A, TEXT_A);
    const panel = fuPanel(p);

    // jadwal: FU-1 dan FU-2 terjadwal dengan jam WIB; tim pemegang siap; tombol tampil (berizin followup.control)
    const fu1Row = panel.getByRole("listitem").filter({ hasText: /FU-1 terjadwal/ });
    const fu2Row = panel.getByRole("listitem").filter({ hasText: /FU-2 terjadwal/ });
    await expect(fu1Row).toBeVisible({ timeout: 20_000 });
    await expect(fu1Row).toContainText(/12[.:]00 WIB/);
    await expect(fu2Row).toBeVisible();
    await expect(fu2Row).toContainText(/09[.:]00 WIB/);
    await expect(panel.getByText(/Dimuat pukul \d{2}\.\d{2}\./)).toBeVisible(); // U-03: penanda kesegaran (jam perangkat dalam zona organisasi)
    await expect(panel.getByText(TEAM_NAME)).toBeVisible();
    await expect(panel.getByText("Siap", { exact: true })).toBeVisible();
    await expect(panel.getByText("Tidak dijeda dan tidak opt-out.")).toBeVisible();
    const pauseBtn = panel.getByRole("button", { name: "Jeda follow-up chat ini" });
    const optBtn = panel.getByRole("button", { name: "Tandai berhenti (opt-out)" });
    await expect(pauseBtn).toBeVisible();
    await expect(optBtn).toBeVisible();

    // API status: tanpa isi pesan pelanggan dan tanpa nomor lengkap; cermin izin (`can.control`) = true untuk pengguna ini
    const status = await p.request.get(`/api/v1/conversations/${idA}/follow-up`);
    expect(status.status()).toBe(200);
    const statusText = await status.text();
    expect(statusText).not.toContain(TEXT_A);
    expect(statusText).not.toContain(E2E_FU_CUSTOMER_A);
    expect((JSON.parse(statusText) as { can: { control: boolean } }).can.control).toBe(true);

    // filter inbox "Follow-up terjadwal": hanya percakapan dengan jadwal menunggu (A), bukan B
    await chipTerjadwal(p).click();
    await expect(chipTerjadwal(p)).toHaveAttribute("aria-pressed", "true");
    await expect(convItem(p, NAMA_B)).toHaveCount(0, { timeout: 15_000 });
    await expect(convItem(p, NAMA_A)).toHaveCount(1);
    await chipTerjadwal(p).click();
    await expect(convItem(p, NAMA_B)).toHaveCount(1, { timeout: 15_000 });

    // percakapan B belum punya jadwal; panel berganti mengikuti percakapan (tidak menampilkan keadaan A)
    idB = await openConversation(p, NAMA_B, TEXT_B);
    await expect(panel.getByText(/Belum ada jadwal follow-up untuk chat ini/)).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByRole("listitem").filter({ hasText: /FU-1 terjadwal/ })).toHaveCount(0);
    await openConversation(p, NAMA_A, TEXT_A);
    await expect(fu1Row).toBeVisible({ timeout: 15_000 });

    // JEDA: jadwal menunggu dibatalkan dengan alasan "Follow-up dijeda untuk chat ini"; penanda Dijeda; tombol berganti
    await pauseBtn.click();
    await expect(panel.getByText("Dijeda", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByText(/Jeda dicatat untuk chat ini\./)).toBeVisible();
    await expect(panel).toContainText("Follow-up dijeda untuk chat ini"); // alasan batal dari server (ringkasan jadwal dan baris langkah)
    await expect(panel.getByRole("listitem").filter({ hasText: /FU-1 terjadwal/ })).toHaveCount(0);
    const afterPause = await scheduleState(scheduleA);
    expect(afterPause).toMatchObject({ status: "batal", cancelReason: "jeda_chat" });
    expect(afterPause.steps.map((s) => s.status)).toEqual(["batal", "batal"]);
    expect((await controlsOf(idA))?.paused_at).toBeTruthy();
    const resume = panel.getByRole("button", { name: "Lanjutkan follow-up" });
    await expect(resume).toBeVisible();
    await expect(panel.getByRole("button", { name: "Jeda follow-up chat ini" })).toHaveCount(0);
    await expect(resume).toBeFocused(); // U-06: sesudah aksi fokus tetap di tombol yang sama (kini berlabel "Lanjutkan"), tidak jatuh ke body

    // LANJUTKAN: penanda hilang; jadwal yang sudah batal TIDAK hidup kembali
    await resume.click();
    await expect(panel.getByText("Dijeda", { exact: true })).toHaveCount(0, { timeout: 15_000 });
    await expect(panel.getByText(/Jeda dicabut\./)).toBeVisible();
    expect((await scheduleState(scheduleA)).status).toBe("batal");
    expect((await controlsOf(idA))?.paused_at).toBeNull();

    // OPT-OUT dengan konfirmasi: "Batal" tidak mencatat apa pun; "Ya" mencatat (sumber admin), penanda Opt-out, tombol berganti
    await panel.getByRole("button", { name: "Tandai berhenti (opt-out)" }).click();
    await expect(panel.getByText(/Menandai opt-out membatalkan jadwal yang menunggu/)).toBeVisible(); // penjelasan konfirmasi (D-61): AI tidak dimatikan, tanpa pesan konfirmasi ke pelanggan
    await expect(panel.getByRole("button", { name: "Ya, tandai opt-out" })).toBeFocused(); // U-06: fokus pindah ke tombol konfirmasi pertama
    await panel.getByRole("button", { name: "Batal" }).click();
    await expect(panel.getByRole("button", { name: "Tandai berhenti (opt-out)" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Tandai berhenti (opt-out)" })).toBeFocused(); // U-06: Batal mengembalikan fokus ke tombol pemicu
    expect((await controlsOf(idA))?.opted_out_at ?? null).toBeNull();
    await panel.getByRole("button", { name: "Tandai berhenti (opt-out)" }).click();
    await panel.getByRole("button", { name: "Ya, tandai opt-out" }).click();
    await expect(panel.getByText("Opt-out", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByText(/Ditandai oleh admin \(manual\)/)).toBeVisible();
    await expect(panel.getByRole("button", { name: "Cabut opt-out" })).toBeVisible();
    const ctl = await controlsOf(idA);
    expect(ctl?.opt_out_source).toBe("admin");
    expect(ctl?.opted_out_at).toBeTruthy();

    // filter "Opt-out follow-up": hanya percakapan A
    await chipOptOut(p).click();
    await expect(convItem(p, NAMA_B)).toHaveCount(0, { timeout: 15_000 });
    await expect(convItem(p, NAMA_A)).toHaveCount(1);

    // CABUT dengan konfirmasi: penanda hilang, database kosong lagi; filter tidak lagi memuat A
    await panel.getByRole("button", { name: "Cabut opt-out" }).click();
    await panel.getByRole("button", { name: "Ya, cabut opt-out" }).click();
    await expect(panel.getByText("Opt-out", { exact: true })).toHaveCount(0, { timeout: 15_000 });
    await expect(panel.getByText("Tidak dijeda dan tidak opt-out.")).toBeVisible();
    expect((await controlsOf(idA))?.opted_out_at ?? null).toBeNull();
    await chipOptOut(p).click(); // matikan lalu nyalakan lagi ⇒ daftar dimuat ulang dengan filter
    await chipOptOut(p).click();
    await expect(convItem(p, NAMA_A)).toHaveCount(0, { timeout: 15_000 });
    await a.ctx.close();

    // pengguna TANPA followup.control (admin inbox biasa): panel hanya-baca, tanpa tombol; server 403 pada jeda dan opt-out; keadaan database tidak berubah
    scheduleB = await seedSchedule(idB);
    touched.push(idB);
    const nb = await openAs(browser, fx.inbox1, "/inbox");
    const q1 = nb.page;
    await openConversation(q1, NAMA_B, TEXT_B);
    const panelB = fuPanel(q1);
    await expect(panelB.getByRole("listitem").filter({ hasText: /FU-1 terjadwal/ })).toBeVisible({ timeout: 20_000 });
    await expect(panelB.getByText(/Anda tidak berizin menjeda atau menandai opt-out/)).toBeVisible();
    await expect(panelB.getByRole("button", { name: "Jeda follow-up chat ini" })).toHaveCount(0);
    await expect(panelB.getByRole("button", { name: "Tandai berhenti (opt-out)" })).toHaveCount(0);
    const roStatus = await q1.request.get(`/api/v1/conversations/${idB}/follow-up`);
    expect(roStatus.status()).toBe(200);
    expect(((await roStatus.json()) as { can: { control: boolean } }).can.control).toBe(false);
    const pr = await send(q1, "PUT", `/api/v1/conversations/${idB}/follow-up/pause`, { paused: true });
    expect(pr.status()).toBe(403);
    const or = await send(q1, "PUT", `/api/v1/conversations/${idB}/follow-up/opt-out`, { optedOut: true });
    expect(or.status()).toBe(403);
    expect((await scheduleState(scheduleB)).status).toBe("aktif"); // jadwal B tetap menunggu
    expect(await controlsOf(idB)).toBeUndefined(); // tidak ada baris kendali dibuat

    // U-03: pelanggan B membalas (BUKAN frasa opt-out) ⇒ jadwal batal di server; detail percakapan menyegarkan diri lewat polling dan panel yang sedang terbuka ikut memuat ulang (tanpa menekan "Muat ulang")
    await customerSays(request, { waId: E2E_FU_CUSTOMER_B, name: NAMA_B, text: TEXT_B2 });
    await expect(panelB.getByRole("listitem").filter({ hasText: /FU-1 terjadwal/ })).toHaveCount(0, { timeout: 45_000 });
    await expect(panelB).toContainText("Pelanggan membalas");
    expect(await scheduleState(scheduleB)).toMatchObject({ status: "batal", cancelReason: "pelanggan_membalas" });
    await nb.ctx.close();
  });

  test("3b) P115-3: panel menulis keterangan kill switch (global, channel, fitur follow_up, chat) dan 'Siap' tidak pernah sendirian; tanpa data mentah; 'tidak dapat diperiksa' ditampilkan netral; kill switch dilepas lagi; komputer dan HP", async ({ browser, request }) => {
    test.setTimeout(240_000);
    // jadwal AKTIF baru untuk A: jadwal skenario 3 sudah batal (jeda) dan satu pemicu hanya boleh punya satu jadwal ⇒ pemicu BARU (pesan pelanggan baru), lalu jadwal disisipkan seperti di skenario 3
    await customerSays(request, { waId: E2E_FU_CUSTOMER_A, name: NAMA_A, text: TEXT_A3 });
    await expect.poll(async () => (await q("select 1 from messages where conversation_id = $1 and body = $2", [idA, TEXT_A3])).length, { timeout: 30_000 }).toBe(1);
    await seedSchedule(idA);
    const channelA = String((await q("select channel_id from conversations where id = $1", [idA]))[0]!.channel_id);
    const a = await openAs(browser, fx.followup, "/inbox");
    const k = await openAs(browser, fx.killer, "/kill-switch");
    const p = a.page;
    const setKillApi = async (scope: { type: "global" } | { type: "channel" | "feature" | "chat"; ref: string }, engaged: boolean) => {
      const r = await send(k.page, "PUT", "/api/v1/kill-switch", { scope, engaged, reason: engaged ? KILL_REASON : "" }); // jalur nyata: izin killswitch.manage + audit
      expect(r.status(), `kill switch ${scope.type} ${engaged ? "dinyalakan" : "dilepas"}`).toBe(200);
    };
    const levels = [{ type: "global" }, { type: "channel", ref: channelA }, { type: "feature", ref: "follow_up" }, { type: "chat", ref: idA }] as const;
    const releaseAll = async () => { for (const l of levels) await setKillApi(l, false); };
    try {
      await openConversation(p, NAMA_A, TEXT_A);
      const panel = fuPanel(p);
      const reload = () => panel.getByRole("button", { name: "Muat ulang" }).click();
      const siap = panel.getByText("Siap", { exact: true });
      const stopped = panel.getByRole("alert").filter({ hasText: "DIHENTIKAN oleh kill switch" });

      // bersih: jadwal menunggu, "Siap" persis, dan SATU baris yang menyatakan bahwa kill switch diperiksa (bukan "Siap" tanpa keterangan)
      await expect(panel.getByRole("listitem").filter({ hasText: /FU-1 terjadwal/ })).toBeVisible({ timeout: 20_000 });
      await expect(siap).toBeVisible();
      await expect(panel.getByText(/tidak ada yang menyala untuk follow-up chat ini saat status dimuat/)).toBeVisible();
      await expect(stopped).toHaveCount(0);
      await shotEl(panel, "p115-3-panel-tanpa-kill-switch");

      // tingkat CHAT saja (tidak punya spanduk di inbox): sesudah "Muat ulang" blok merah + lencana berubah; "Siap" persis hilang; jadwal masih tertulis menunggu (penyapu/worker tidak berjalan di E2E)
      await setKillApi(levels[3], true);
      await reload();
      await expect(stopped).toBeVisible({ timeout: 15_000 });
      await expect(panel.getByText("Kill switch menyala (chat ini)")).toBeVisible();
      await expect(panel.getByText("Siap, tetapi ditahan kill switch")).toBeVisible();
      await expect(siap).toHaveCount(0);
      await expect(panel.getByText(/tidak ada yang menyala untuk follow-up chat ini/)).toHaveCount(0);
      await expect(panel.getByRole("listitem").filter({ hasText: /FU-1 terjadwal/ })).toBeVisible();

      // keempat tingkat sekaligus ⇒ empat butir dengan urutan tetap global, channel, fitur, chat
      for (const l of levels.slice(0, 3)) await setKillApi(l, true);
      await reload();
      await expect(panel.getByRole("listitem").filter({ hasText: /^Kill switch menyala/ })).toHaveText(["Kill switch menyala (global)", "Kill switch menyala (channel)", "Kill switch menyala (fitur follow-up)", "Kill switch menyala (chat ini)"], { timeout: 15_000 });
      await expect(siap).toHaveCount(0);

      // alasan bebas dan id mentah TIDAK ada di panel maupun di JSON status (spanduk inbox lama boleh memuat alasan; panel tidak)
      const text = await panel.innerText();
      for (const needle of [KILL_REASON, idA, channelA]) expect(text, `panel memuat ${needle}`).not.toContain(needle);
      const raw = await (await p.request.get(`/api/v1/conversations/${idA}/follow-up`)).text();
      for (const needle of [KILL_REASON, idA, channelA]) expect(raw, `JSON status memuat ${needle}`).not.toContain(needle);
      await fitsAtBothWidths(p, panel, "panel dengan keempat tingkat");
      await shotEl(panel, "p115-3-panel-kill-switch-global");

      // dilepas oleh manusia ⇒ keterangan bersih kembali dan "Siap" persis kembali
      await releaseAll();
      await reload();
      await expect(siap).toBeVisible({ timeout: 15_000 });
      await expect(stopped).toHaveCount(0);
      await expect(panel.getByText(/tidak ada yang menyala untuk follow-up chat ini saat status dimuat/)).toBeVisible();

      // "tidak dapat diperiksa": BENTUK server dijaga tes integrasi; di sini TAMPILANNYA (jawaban GET status ditimpa di peramban): netral, bukan merah, tanpa kata "menyala", dan ada "Coba lagi"
      await p.route(`**/api/v1/conversations/${idA}/follow-up`, async (route) => {
        const res = await route.fetch();
        const body = (await res.json()) as Record<string, unknown>;
        await route.fulfill({ response: res, json: { ...body, killStatus: { state: "tidak_terbaca", levels: [], levelLabels: [], label: "Kill switch: tidak dapat diperiksa saat ini, jadi panel belum dapat memastikan apakah follow-up chat ini sedang dihentikan. Coba muat ulang." } } });
      });
      await reload();
      await expect(panel.getByText("Siap, kill switch tidak dapat diperiksa")).toBeVisible({ timeout: 15_000 });
      await expect(panel.getByRole("status").filter({ hasText: "tidak dapat diperiksa saat ini" })).toBeVisible();
      await expect(panel.getByRole("button", { name: "Coba lagi" })).toBeVisible();
      await expect(stopped).toHaveCount(0);
      await expect(siap).toHaveCount(0);
      expect((await panel.innerText()).toLowerCase()).not.toContain("menyala");
      await shotEl(panel, "p115-3-panel-tidak-terbaca");
      await p.unroute(`**/api/v1/conversations/${idA}/follow-up`);

      // RB-2 (putaran 2): muat ulang GAGAL padahal panel sudah memuat keadaan bersih ⇒ panel TIDAK boleh terus menulis "tidak ada yang menyala" dan "Siap" (keadaan sebenarnya tidak diketahui). Di sini kill switch chat
      // dinyalakan di server (lewat jalur nyata) SEMENTARA jaringan ke status putus; sesudah jaringan pulih, "Coba lagi" memuat keadaan sebenarnya.
      await reload();
      await expect(siap).toBeVisible({ timeout: 15_000 });
      await expect(panel.getByText(/tidak ada yang menyala untuk follow-up chat ini saat status dimuat/)).toBeVisible();
      await setKillApi(levels[3], true);
      await p.route(`**/api/v1/conversations/${idA}/follow-up`, (route) => route.abort("connectionreset"));
      await reload();
      await expect(panel.getByRole("alert").filter({ hasText: "Koneksi terputus. Status follow-up belum dimuat." })).toBeVisible({ timeout: 15_000 });
      await expect(panel.getByText(/Kill switch: tidak dapat diperiksa karena status gagal dimuat ulang/)).toBeVisible();
      await expect(panel.getByText("Siap, kill switch tidak dapat diperiksa")).toBeVisible();
      await expect(panel.getByText(/tidak ada yang menyala/)).toHaveCount(0); // keadaan lama TIDAK dinyatakan pasti: bukan "bersih"
      await expect(siap).toHaveCount(0);
      await expect(stopped).toHaveCount(0); // dan bukan "dihentikan" pula: keadaannya tidak diketahui
      expect((await panel.innerText()).toLowerCase()).not.toContain("menyala");
      await expect(panel.getByRole("button", { name: "Coba lagi" })).toHaveCount(1); // satu tombol (milik galat muat), bukan dua berdampingan
      await fitsAtBothWidths(p, panel, "panel saat muat ulang gagal");
      await shotEl(panel, "p115-3-panel-muat-ulang-gagal");
      await p.unroute(`**/api/v1/conversations/${idA}/follow-up`);
      await panel.getByRole("button", { name: "Coba lagi" }).click();
      await expect(stopped).toBeVisible({ timeout: 15_000 });
      await expect(panel.getByText("Siap, tetapi ditahan kill switch")).toBeVisible();
      await expect(panel.getByText(/tidak dapat diperiksa karena status gagal dimuat ulang/)).toHaveCount(0);
      await expect(panel.getByRole("alert").filter({ hasText: "Koneksi terputus" })).toHaveCount(0);
    } finally {
      await releaseAll();
      await a.ctx.close();
      await k.ctx.close();
    }
    expect(await q("select 1 from kill_switches where engaged and reason = $1", [KILL_REASON]), "kill switch milik skenario ini sudah dilepas semua").toHaveLength(0);
  });

  test("4) audit: aksi follow-up tercatat tanpa isi chat, nama, nomor, maupun isi teks follow-up", async () => {
    const teamId = await teamIdOf();
    const rows = (await q("select to_jsonb(a) as r from audit_log a where action like 'follow_up%'")) as { r: { action: string; object_id: string; metadata: Record<string, unknown> } }[];
    const by = (action: string) => rows.map((x) => x.r).filter((r) => r.action === action);
    // setiap aksi yang dilakukan lewat UI tercatat (dibatasi pada data milik spec ini)
    expect(by("follow_up_text.saved").filter((r) => r.metadata.teamId === teamId)).toHaveLength(3); // FU-1 v1, FU-2 v1, FU-1 v2; teks bertautan yang ditolak TIDAK tercatat sebagai tersimpan
    expect(by("follow_up_team.enabled").filter((r) => r.metadata.teamId === teamId).length).toBeGreaterThanOrEqual(1);
    expect(by("follow_up_settings.updated").length).toBeGreaterThanOrEqual(2); // ubah + kembalikan ke bawaan
    expect(by("follow_up.paused").filter((r) => r.object_id === idA)).toHaveLength(1);
    expect(by("follow_up.resumed").filter((r) => r.object_id === idA)).toHaveLength(1);
    expect(by("follow_up.opt_out_set").filter((r) => r.object_id === idA)).toHaveLength(1);
    expect(by("follow_up.opt_out_revoked").filter((r) => r.object_id === idA)).toHaveLength(1);
    // aksi yang DITOLAK server (tanpa izin) tidak membuat catatan perubahan untuk percakapan B
    expect(by("follow_up.paused").filter((r) => r.object_id === idB)).toHaveLength(0);
    expect(by("follow_up.opt_out_set").filter((r) => r.object_id === idB)).toHaveLength(0);
    // tanpa isi chat/teks FU/nama/nomor di baris audit mana pun (seluruh baris, bukan hanya metadata)
    const all = JSON.stringify(rows);
    for (const needle of [TEXT_A, TEXT_B, TEXT_B2, FU_TEXT_1, FU_TEXT_1_V2, FU_TEXT_2, FU_TEXT_LINK, NAMA_A, NAMA_B, E2E_FU_CUSTOMER_A, E2E_FU_CUSTOMER_B]) expect(all, needle).not.toContain(needle);
  });
});
