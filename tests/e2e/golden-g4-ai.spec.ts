/**
 * Golden E2E Tahap 4 — G4 dan G5 (bagian JAWABAN AI) — SIMULASI (G4I-11). Server produksi sungguhan (`next start`) + browser sungguhan + webhook bertanda tangan sungguhan + database sungguhan,
 * tetapi: Meta diganti MOCK Graph (tests/e2e/mock-graph-server.ts) dan model AI diganti MOCK penyedia AI di proses yang sama. Adapter OpenRouter milik aplikasi DIPAKAI APA ADANYA dan
 * diarahkan ke mock lokal (localhost hanya diizinkan di non-production). Jadi yang diuji di sini: pipeline jawaban AI (konteks, gerbang nama+kota D-48, penjaga keluaran, tautan dari Jadwal Aktif,
 * eskalasi, routing tim, pesan pengantar, AI Off, aktivasi ulang, batas waktu) dan tampilannya di inbox. Yang TIDAK terbukti: perilaku model sungguhan dan integrasi Meta/OpenRouter nyata
 * (placeholder "NYATA" tetap ada di golden-placeholders.spec.ts). Data = karangan sintetis "CONTOH"/"E2E".
 *
 * Alur kontak pertama (agent seed = agent yang MUNGKIN diterbitkan di produk: kedua teks gerbang terisi, lihat golden-g4-ai-data.ts):
 *   1) kontak BARU bertanya program → yang terkirim HANYA permintaan nama+kota dari KODE (D-48); jawaban model (yang sebenarnya memuat harga dan tautan) DIBUANG; model tetap dipanggil sekali;
 *   2) pelanggan menjawab nama + kota (karangan; nama diketik pelanggan, D-38) → jawaban dari Kartu Program: HARGA ditulis MODEL lalu DIVALIDASI KODE terhadap jadwal terbit (persis sama, atau ditahan),
 *      TAUTAN pendaftaran DISISIPKAN KODE dari jadwal terbit (model tidak pernah menulis URL);
 *   3) kasus NEGATIF (akhir berkas): model menulis harga yang BERBEDA dari jadwal ⇒ ditahan KODE (`validasi:nominal_tidak_sesuai`), tidak ada jawaban ke pelanggan, eskalasi tercatat, AI Off.
 * Bukti minimisasi data diambil dari sisi PENERIMA (mock mencatat badan permintaan; tests/e2e/ai-mock-detect.ts): nomor telepon berformat pada pesan pelanggan sampai ke model hanya sebagai
 * "[NOMOR_TELEPON]", wa_id tidak tampil, dan catatan internal jadwal tidak ada pada badan permintaan.
 * Belum diuji di E2E ini: permintaan nama+kota ke-2 (ulang), templat sebagian (nama saja / kota saja), dan pelanggan lama (melewati gerbang).
 *
 * KETERGANTUNGAN URUTAN BERKAS (Playwright `workers: 1`; berkas berjalan menurut urutan alfabet): berkas ini SENGAJA berjalan SESUDAH g6.spec.ts (KPI "Percakapan baru" = 1 hanya benar sebelum
 * percakapan peserta G4 dibuat) dan g4-kartu-jadwal.spec.ts (hitungan ABSOLUT program_cards/program_batches = 0 → 1). Seed berkas ini (kartu, jadwal, tim, agent, kontak, percakapan) TIDAK dibersihkan:
 * spec baru yang namanya berurutan SESUDAH "golden-g4-ai" akan melihat data ini dan tidak boleh mengasersi hitungan absolut tabel bersama; jangan mengganti nama berkas ini menjadi nama yang berurutan
 * lebih awal daripada g6/g4-kartu-jadwal. ID pesan keluar mock (`wamid.mock.<n>`) monoton lintas `/reset` sehingga tidak bentrok dengan ID spec lama (lihat mock-graph-server.ts).
 */
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { Client } from "pg";
import { INTERNAL_NOTE_MARKER } from "./ai-mock-detect";
import { E2E_CTL_URL, E2E_ENV, E2E_G4_CUSTOMER, E2E_OWNER_URL, E2E_PHONE_ID, E2E_WABA, FIXTURE_FILE } from "./env";
import { GATE_KE1, agentConfig } from "./golden-g4-ai-data";

type Cred = { email: string; password: string };
const fx = JSON.parse(readFileSync(FIXTURE_FILE, "utf8")) as { inbox1: Cred };
type Send = { wamid: string; to: string | null; type: string | null; text: string | null };
type AiCall = { n: number; model: string; messages: number; lastUser: string; bearerOk: boolean; sawPhone: boolean; sawRedaction: boolean; sawWaId: boolean; sawInternalNote: boolean };

const KODE = "KPK-G4E";
const URL_DAFTAR = "https://contoh.invalid/daftar-g4e";
const HARGA = "Rp9.999.999"; // harga di jadwal terbit
const HARGA_SALAH = "Rp1.000.000"; // BUKAN harga jadwal: kasus negatif
const CATATAN_INTERNAL = `${INTERNAL_NOTE_MARKER}-G4E`;
const NOMOR_UJI = "0812-0000-0000"; // guard-operational:allow-g3 — nomor KARANGAN untuk menguji penyamaran data; tidak pernah boleh sampai ke model
const NOMOR_UJI_DIGIT = NOMOR_UJI.replace(/\D/g, "");
const NAMA_UJI = "Budi"; // nama karangan yang DIKETIK pelanggan (D-38)
const KOTA_UJI = "Bandung";
const TIM_ESKALASI = "Tim Eskalasi G4 E2E";
const TIM_KEMITRAAN = "Tim Kemitraan E2E";
const NAMA_PROFIL = "Peserta G4 E2E";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowSec = () => Math.floor(Date.now() / 1000);

const sends = async (): Promise<Send[]> => (await fetch(`${E2E_CTL_URL}/sends`)).json() as Promise<Send[]>;
const toCustomer = async () => (await sends()).filter((s) => s.to === E2E_G4_CUSTOMER && s.type === "text");
const aiCalls = async (): Promise<AiCall[]> => (await fetch(`${E2E_CTL_URL}/ai-calls`)).json() as Promise<AiCall[]>;
const script = (...content: string[]) => fetch(`${E2E_CTL_URL}/ai-script`, { method: "POST", body: JSON.stringify({ content }) });
const jawab = (teks: string, o: Record<string, unknown> = {}) => JSON.stringify({ keputusan: "jawab", teks, program: null, kode_batch: null, sertakan_tautan: false, ...o });
const eskalasi = (alasan: string, ringkasan: string) => JSON.stringify({ keputusan: "eskalasi", alasan, ringkasan, data: {} });

const sign = (raw: string) => `sha256=${createHmac("sha256", E2E_ENV.META_APP_SECRET).update(raw).digest("hex")}`;
const meta = { display_phone_number: "15550000009", phone_number_id: E2E_PHONE_ID };
const wrap = (value: Record<string, unknown>) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: E2E_WABA, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: meta, ...value } }] }] });
async function customerSays(request: APIRequestContext, text: string, o: { ts?: number } = {}) {
  const id = `wamid.e2e.g4ai.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
  const raw = wrap({ contacts: [{ profile: { name: NAMA_PROFIL }, wa_id: E2E_G4_CUSTOMER }], messages: [{ from: E2E_G4_CUSTOMER, id, timestamp: String(o.ts ?? nowSec()), type: "text", text: { body: text } }] });
  const r = await request.post("/api/webhooks/whatsapp", { data: raw, headers: { "content-type": "application/json", "x-hub-signature-256": sign(raw) } });
  expect(r.status()).toBe(200);
  return { id, raw };
}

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
async function openAs(browser: Browser, u: Cred, path = "/inbox"): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, u);
  await page.goto(path);
  return { ctx, page };
}
const convState = () => owner(async (c) => (await c.query("select c.id, c.ai_status, c.ai_off_reason, t.name as team from conversations c join contact_identities i on i.contact_id = c.contact_id left join teams t on t.id = c.team_id where i.identity_value = $1", [E2E_G4_CUSTOMER])).rows[0] as { id: string; ai_status: string; ai_off_reason: string | null; team: string | null } | undefined);
/** Memori percakapan G4: hitungan permintaan gerbang (D-48) + data pelanggan yang tervalidasi KODE. */
const factsRow = () => owner(async (c) => (await c.query("select f.gate_requests, f.nama, f.kota from conversation_customer_facts f join conversations cv on cv.id = f.conversation_id join contact_identities i on i.contact_id = cv.contact_id where i.identity_value = $1", [E2E_G4_CUSTOMER])).rows[0] as { gate_requests: number; nama: string | null; kota: string | null } | undefined);
const escalationRows = (conversationId: string) => owner(async (c) => (await c.query("select reason, routed, intro_status from ai_escalations where conversation_id=$1 order by created_at", [conversationId])).rows as { reason: string; routed: boolean; intro_status: string }[]);

/** Item percakapan G4 pada DAFTAR inbox, dan pil AI MILIKNYA saja (bukan pil percakapan lain di daftar; temuan 3a-05). */
const convItem = (p: Page) => p.locator(".conv", { hasText: NAMA_PROFIL });
const aiPill = (p: Page, on: boolean) => convItem(p).locator(on ? ".pill.ai-on" : ".pill.ai-off", { hasText: on ? "AI Aktif" : "AI Off" });

let agentId = "";
/**
 * Data sintetis: Kartu Program + jadwal terbit (dengan catatan internal yang TIDAK boleh sampai ke model), agent terbit dengan routing eskalasi dan KEDUA teks gerbang (agent yang dapat diterbitkan
 * lewat produk; konfigurasi dikunci tes unit terhadap `publishChecks`), penempatan di channel Kemitraan. Pola sama dengan tests/helpers/ai-world.ts.
 */
async function seed() {
  await owner(async (c) => {
    const q = async (sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows;
    for (const key of ["inbox", "ai_agents", "ai_answers"]) await c.query("insert into feature_flag_overrides(key, enabled) values($1,true) on conflict (key) do update set enabled = true", [key]);
    const kem = (await q("select id from channels where name = 'Kemitraan — contoh'"))[0].id as string;
    const timKem = (await q("select id from teams where name = $1", [TIM_KEMITRAAN]))[0].id as string;
    const timEsk = (await q("insert into teams(name) values($1) returning id", [TIM_ESKALASI]))[0].id as string;
    await c.query("insert into team_channels(team_id, channel_id) values($1,$2)", [timEsk, kem]);
    const admin1 = (await q("select id from users where email = $1", [fx.inbox1.email]))[0].id as string;
    await c.query("insert into team_members(team_id, user_id) values($1,$2)", [timEsk, admin1]);
    // Kartu Program (versi 1 draft → terbit; trigger DB mewajibkan jalur ini) + jadwal terbuka berisi harga & tautan RESMI + catatan internal rahasia
    const card = (await q("insert into program_cards(code) values($1) returning id", [KODE]))[0].id as string;
    await c.query("insert into program_card_versions(program_card_id, version_no, name, category, mode, location, requirements) values($1,1,'Program G4E (CONTOH)','Pelatihan','online','Zoom','KTP')", [card]);
    await c.query("update program_card_versions set status='terbit', published_by=$2, published_at=now() where program_card_id=$1", [card, randomUUID()]);
    await c.query("update program_cards set status='aktif' where id=$1", [card]);
    await c.query("insert into program_card_codes(program_card_id, kode) values($1,$2)", [card, KODE]);
    await c.query(
      `insert into program_batches(kode, batch_code, program, skema, kota, manual_status, cutoff_at, training_dates, registration_url, price_text, internal_note, publish_status, published_by, published_at)
       values($1,'B-1','Program contoh','Skema contoh','Bandung','buka', now() + interval '10 days', '20-22 Jan 2099', $2, $3, $4, 'terbit', $5, now())`, [KODE, URL_DAFTAR, HARGA, CATATAN_INTERNAL, randomUUID()]);
    // Agent + versi 1 (draft: sumber ditambah dulu) → terbit; eskalasi `minta_manusia` → tim eskalasi G4, selebihnya → tim Kemitraan; gerbang nama+kota AKTIF (dua teks resmi terisi)
    agentId = (await q("insert into ai_agents(name) values('Agen G4 E2E CONTOH') returning id"))[0].id as string;
    const config = agentConfig({ bawaan: timKem, mintaManusia: timEsk });
    const ver = (await q("insert into ai_agent_versions(agent_id, version_no, config) values($1,1,$2) returning id", [agentId, JSON.stringify(config)]))[0].id as string;
    await c.query("insert into program_card_agents(program_card_id, agent_id) values($1,$2)", [card, agentId]);
    await c.query("insert into ai_agent_version_sources(version_id, program_card_id) values($1,$2)", [ver, card]);
    await c.query("update ai_agent_versions set status='terbit', published_by=$2, published_at=now() where id=$1", [ver, randomUUID()]);
    // penempatan: satu agent aktif per channel → akhiri penempatan lama (spec lain), pasang agent ini sejak 1 jam lalu
    await c.query("update ai_channel_agents set ended_at = now() where channel_id=$1 and ended_at is null", [kem]);
    await c.query("insert into ai_channel_agents(channel_id, agent_id, assigned_at) values($1,$2, now() - interval '1 hour')", [kem, agentId]);
  });
}
async function cleanup() {
  await owner(async (c) => {
    if (agentId) await c.query("update ai_channel_agents set ended_at = now() where agent_id=$1 and ended_at is null", [agentId]);
    for (const key of ["inbox", "ai_agents", "ai_answers"]) await c.query("insert into feature_flag_overrides(key, enabled) values($1,false) on conflict (key) do update set enabled = false", [key]);
  });
}
// Catatan: mock Graph TIDAK di-reset di sini (spec lain tidak terganggu). ID pesan keluar mock monoton lintas `/reset` oleh spec sebelumnya (g3, g6), jadi ID baru tidak bentrok dengan ID pesan yang sudah
// tersimpan (batas unik provider_message_id). Seed TIDAK dibersihkan di afterAll: lihat "KETERGANTUNGAN URUTAN BERKAS" pada komentar di atas berkas.
test.beforeAll(async () => {
  await fetch(`${E2E_CTL_URL}/ai-reset`, { method: "POST" });
  await seed();
});
test.afterAll(async () => { await cleanup(); });
test.describe.configure({ mode: "serial" });

test.describe("@tahap-4 G4 (SIMULASI) AI menjawab dari Kartu Program; peserta minta manusia → eskalasi ke tim yang benar; AI Off", () => {
  test("kontak BARU bertanya program → yang terkirim HANYA permintaan nama+kota dari KODE (D-48; jawaban model dibuang); model dipanggil sekali; nomor telepon pelanggan sampai ke model hanya sebagai penanda", async ({ request }) => {
    // Skrip model sengaja memuat harga dan tautan: bila gerbang tidak bekerja, teks itulah yang terkirim; dengan gerbang, teks ini DIBUANG kode.
    await script(jawab(`Pelatihan KPK-G4E online lewat Zoom. Investasinya ${HARGA}, silakan daftar.`, { program: KODE, kode_batch: "B-1", sertakan_tautan: true }));
    await customerSays(request, `Halo, apakah pelatihan KPK-G4E online dan berapa biayanya? Nomor saya ${NOMOR_UJI}`);
    await expect.poll(async () => (await toCustomer()).length, { timeout: 25_000 }).toBe(1);
    const [gate] = await toCustomer();
    expect(gate!.text).toBe(GATE_KE1); // teks resmi dari konfigurasi agent, dikirim persis
    expect(gate!.text).not.toContain(HARGA);
    expect(gate!.text).not.toContain("Link pendaftaran");
    expect(gate!.text).not.toContain(URL_DAFTAR);
    await sleep(1500);
    expect((await toCustomer()).length).toBe(1); // tepat satu pesan

    const calls = await aiCalls();
    expect(calls).toHaveLength(1); // model tetap dipanggil tepat sekali lewat adapter OpenRouter (mock)
    // minimisasi data dari sisi PENERIMA: nomor berformat tidak sampai (hanya penandanya), wa_id tidak tampil, catatan internal jadwal tidak ada
    expect(calls[0]).toMatchObject({ bearerOk: true, sawPhone: false, sawRedaction: true, sawWaId: false, sawInternalNote: false });
    expect(calls[0]!.lastUser).toContain("apakah pelatihan KPK-G4E online");
    expect(calls[0]!.lastUser).toContain("[NOMOR_TELEPON]");
    expect(calls[0]!.lastUser).not.toContain(NOMOR_UJI);
    expect(calls[0]!.lastUser).not.toContain(NOMOR_UJI_DIGIT);

    // hitungan permintaan gerbang tercatat oleh KODE (1×); belum ada nama/kota; percakapan tetap AI Aktif
    expect(await factsRow()).toMatchObject({ gate_requests: 1, nama: null, kota: null });
    expect(await convState()).toMatchObject({ ai_status: "aktif", ai_off_reason: null });
  });

  test("pelanggan menjawab nama + kota → jawaban dari Kartu Program: harga ditulis MODEL dan DIVALIDASI kode terhadap jadwal terbit, tautan DISISIPKAN kode dari jadwal terbit; catatan internal tidak sampai ke model", async ({ browser }) => {
    await script(jawab(`Terima kasih, Pak ${NAMA_UJI}, pelatihan KPK-G4E online lewat Zoom. Investasinya ${HARGA}, silakan daftar.`, { program: KODE, kode_batch: "B-1", sertakan_tautan: true, nama_pelanggan: NAMA_UJI, kota_pelanggan: KOTA_UJI, sapaan_pelanggan: "Pak" }));
    const a = await openAs(browser, fx.inbox1);
    const p = a.page;
    await customerSays(p.request, `Saya ${NAMA_UJI} dari ${KOTA_UJI}`);
    await expect.poll(async () => (await toCustomer()).length, { timeout: 25_000 }).toBe(2);
    const answer = (await toCustomer())[1]!;
    expect(answer.text).not.toBe(GATE_KE1); // gerbang selesai: yang terkirim bukan permintaan nama+kota lagi
    expect(answer.text).toContain(`Investasinya ${HARGA}`); // harga ditulis model; lolos hanya karena PERSIS sama dengan jadwal terbit (harga lain: kasus negatif di akhir berkas)
    expect(answer.text).toContain(`Link pendaftaran: ${URL_DAFTAR}`); // tautan disisipkan KODE dari jadwal terbit (skrip model tidak memuat URL apa pun)
    expect(answer.text).not.toContain(CATATAN_INTERNAL);
    await sleep(1500);
    expect((await toCustomer()).length).toBe(2); // tidak ada jawaban ganda

    const calls = await aiCalls();
    expect(calls).toHaveLength(2); // satu panggilan untuk permintaan gerbang + satu untuk jawaban (tanpa perbaikan gaya/panggilan ulang)
    expect(calls[1]).toMatchObject({ bearerOk: true, sawPhone: false, sawRedaction: true, sawWaId: false, sawInternalNote: false }); // pesan pertama (bernomor) masih ada di konteks: tetap hanya penanda
    expect(calls[1]!.lastUser).toContain(`Saya ${NAMA_UJI} dari ${KOTA_UJI}`);
    // nama + kota yang diketik pelanggan tervalidasi KODE dan tersimpan; permintaan gerbang tidak bertambah
    expect(await factsRow()).toMatchObject({ gate_requests: 1, nama: NAMA_UJI, kota: KOTA_UJI });

    // tampil di inbox: percakapan G4 AI Aktif (pil MILIK percakapan ini), pesan bersumber AI; belum ada eskalasi
    await expect(convItem(p)).toBeVisible({ timeout: 25_000 });
    await convItem(p).click();
    const log = p.getByRole("log", { name: "Pesan" });
    await expect(log).toContainText(HARGA, { timeout: 15_000 });
    await expect(log).toContainText(GATE_KE1);
    // Asal pesan AI mengikuti BUKTI server (ADR-0043, PR #95): jawaban pipeline Tahap 4 TIDAK lagi berlabel "AI (simulasi)" (itu hanya job simulasi Tahap 3). Provider yang tercatat pada ai_runs = "openrouter"
    // (adapter asli aplikasi; endpoint-nya mock lokal pada E2E — label tidak membuktikan endpoint asli) ⇒ "AI (agent)".
    await expect(log.locator(".badge", { hasText: /^AI \(agent\)$/ }).first()).toBeVisible();
    await expect(log.locator(".badge", { hasText: "AI (simulasi)" })).toHaveCount(0);
    await expect(aiPill(p, true)).toBeVisible({ timeout: 15_000 });
    await expect(aiPill(p, false)).toHaveCount(0);
    await expect(convItem(p).locator(".badge.bad", { hasText: /^Eskalasi$/ })).toHaveCount(0);
    const st = await convState();
    expect(st).toMatchObject({ ai_status: "aktif", ai_off_reason: null });
    expect(await escalationRows(st!.id)).toEqual([]); // belum ada eskalasi
    await a.ctx.close();
  });

  test("peserta minta manusia → eskalasi alasan minta_manusia ke TIM YANG BENAR (bukan tim bawaan); pesan pengantar resmi terkirim sekali; AI Off 'Eskalasi'; tidak ada jawaban lain", async ({ browser }) => {
    await script(eskalasi("minta_manusia", "Peserta uji meminta berbicara dengan staf (simulasi)"));
    const a = await openAs(browser, fx.inbox1);
    const p = a.page;
    const before = (await toCustomer()).length;
    const callsBefore = (await aiCalls()).length;
    await customerSays(p.request, "Saya mau bicara dengan manusia");
    await expect.poll(async () => (await toCustomer()).length, { timeout: 25_000 }).toBe(before + 1);
    const intro = (await toCustomer()).at(-1)!;
    expect(intro.text).toBe(`Baik Bapak/Ibu, saya hubungkan dengan rekan kami di tim ${TIM_ESKALASI} 🙏 Mohon kesediaannya menunggu.`); // D-30: pengantar minta_manusia + nama tim tujuan
    expect(intro.text).not.toContain(TIM_KEMITRAAN); // bukan tim bawaan
    await sleep(1500);
    expect((await toCustomer()).length).toBe(before + 1); // tepat satu pesan (tidak ada jawaban/pengantar ganda)
    expect(await aiCalls()).toHaveLength(callsBefore + 1);

    await p.reload();
    await convItem(p).click();
    await expect(convItem(p).locator(".badge.bad", { hasText: /^Eskalasi$/ })).toBeVisible({ timeout: 25_000 });
    await expect(p.locator(".inbox-info").getByText("AI Off — Eskalasi")).toBeVisible({ timeout: 15_000 });
    await expect(p.getByRole("button", { name: "Aktifkan kembali AI" })).toBeVisible();
    await expect(p.getByLabel("Eskalasi AI").getByText(`Eskalasi AI → ${TIM_ESKALASI}`)).toBeVisible();
    await expect(p.getByLabel("Eskalasi AI")).toContainText("Pesan pengantar ke pelanggan: terkirim");
    const st = await convState();
    expect(st).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi", team: TIM_ESKALASI });
    expect(await escalationRows(st!.id)).toEqual([{ reason: "minta_manusia", routed: true, intro_status: "terkirim" }]);
    await a.ctx.close();
  });
});

test.describe("@tahap-4 G5 (SIMULASI — bagian JAWABAN AI) admin mengaktifkan AI kembali: pesan lama tidak dijawab; pesan baru dijawab OLEH pipeline AI (provider tiruan)", () => {
  test("AI Off (eskalasi) → pesan pelanggan tidak memanggil model; diaktifkan manual → pesan lama/terlambat/duplikat tidak dijawab; pesan baru setelah batas dijawab sekali", async ({ browser }) => {
    const a = await openAs(browser, fx.inbox1);
    const p = a.page;
    await convItem(p).click();
    const log = p.getByRole("log", { name: "Pesan" });
    await expect(p.locator(".inbox-info").getByText("AI Off — Eskalasi")).toBeVisible({ timeout: 15_000 });
    await expect(aiPill(p, false)).toBeVisible({ timeout: 15_000 }); // sebelum aktivasi: pil percakapan G4 'AI Off' (bukan 'AI Aktif')
    await expect(aiPill(p, true)).toHaveCount(0);

    const baseSends = (await toCustomer()).length;
    const baseCalls = (await aiCalls()).length;
    // 1) saat AI Off: tidak ada panggilan model dan tidak ada balasan
    const m2 = await customerSays(p.request, "m2 saat AI sedang Off");
    await expect(log).toContainText("m2 saat AI sedang Off", { timeout: 20_000 });
    await sleep(2500);
    expect((await toCustomer()).length).toBe(baseSends);
    expect((await aiCalls()).length).toBe(baseCalls);

    // 2) aktifkan kembali — manual, dengan konfirmasi; batas dicatat
    await p.getByRole("button", { name: "Aktifkan kembali AI" }).click();
    await expect(p.getByText(/AI tidak menyala sendiri/)).toBeVisible();
    await p.getByRole("button", { name: "Ya, aktifkan kembali AI" }).click();
    await expect(aiPill(p, true)).toBeVisible({ timeout: 20_000 }); // pil MILIK percakapan G4 berganti ke 'AI Aktif'
    await expect(aiPill(p, false)).toHaveCount(0);
    await expect(p.getByText(/Batas aktivasi ulang/)).toBeVisible();
    expect(await convState()).toMatchObject({ ai_status: "aktif", ai_off_reason: null });

    // 3) pesan lama/terlambat/duplikat → TIDAK dijawab dan model TIDAK dipanggil
    await customerSays(p.request, "m3 terlambat (waktunya sebelum aktivasi)", { ts: nowSec() - 120 });
    await p.request.post("/api/webhooks/whatsapp", { data: m2.raw, headers: { "content-type": "application/json", "x-hub-signature-256": sign(m2.raw) } }); // duplikat m2
    await expect(log).toContainText("m3 terlambat", { timeout: 20_000 });
    await sleep(2500);
    expect((await toCustomer()).length).toBe(baseSends);
    expect((await aiCalls()).length).toBe(baseCalls);

    // 4) pesan BARU setelah batas → dijawab oleh pipeline AI (provider tiruan), tepat satu
    await script(jawab("Pelatihan KPK-G4E berlangsung online lewat Zoom."));
    await sleep(1300);
    await customerSays(p.request, "m4 pesan baru setelah aktivasi");
    await expect.poll(async () => (await toCustomer()).length, { timeout: 25_000 }).toBe(baseSends + 1);
    expect((await toCustomer()).at(-1)!.text).toBe("Pelatihan KPK-G4E berlangsung online lewat Zoom.");
    expect(await aiCalls()).toHaveLength(baseCalls + 1);
    await expect(log.locator(".msg", { hasText: "Pelatihan KPK-G4E berlangsung online lewat Zoom." }).last()).toBeVisible({ timeout: 20_000 });
    await sleep(1500);
    expect((await toCustomer()).length).toBe(baseSends + 1); // tidak ada jawaban ganda
    expect(await convState()).toMatchObject({ ai_status: "aktif" });
    await a.ctx.close();
  });
});

test.describe("@tahap-4 G4 (SIMULASI — kasus NEGATIF) model menulis harga yang BERBEDA dari jadwal terbit → ditahan KODE: tidak ada jawaban ke pelanggan, eskalasi tercatat, AI Off", () => {
  test("harga salah dari model (bukan harga jadwal) tidak pernah sampai ke pelanggan; hanya pengantar eskalasi resmi; alasan teknis validasi:nominal_tidak_sesuai; seluruh permintaan ke model bebas nomor/wa_id/catatan internal", async ({ browser }) => {
    expect(await convState()).toMatchObject({ ai_status: "aktif" }); // prasyarat: sesudah aktivasi ulang pada spec G5 di atas
    const baseSends = (await toCustomer()).length;
    const baseCalls = (await aiCalls()).length;
    // Gerbang sudah selesai (nama + kota diketahui): jawaban model diteruskan ke penjaga keluaran. Harga yang ditulis model BUKAN harga jadwal terbit, dan tautan diminta.
    await script(jawab(`Pelatihan KPK-G4E online lewat Zoom. Investasinya ${HARGA_SALAH}, silakan daftar.`, { program: KODE, kode_batch: "B-1", sertakan_tautan: true }));
    const a = await openAs(browser, fx.inbox1);
    const p = a.page;
    await customerSays(p.request, "Berapa investasi KPK-G4E sekarang?");
    await expect.poll(async () => (await toCustomer()).length, { timeout: 25_000 }).toBe(baseSends + 1);
    const baru = (await toCustomer()).slice(baseSends);
    expect(baru).toHaveLength(1);
    // satu-satunya pesan baru ke pelanggan = pengantar eskalasi resmi (alasan default → tim bawaan), BUKAN jawaban model
    expect(baru[0]!.text).toBe(`Baik Bapak/Ibu, pertanyaan ini akan dibantu langsung oleh rekan kami di tim ${TIM_KEMITRAAN}. Mohon kesediaannya menunggu.`);
    for (const s of baru) for (const terlarang of [HARGA_SALAH, HARGA, "Rp", "Link pendaftaran", URL_DAFTAR]) expect(s.text, terlarang).not.toContain(terlarang);
    await sleep(1500);
    expect((await toCustomer()).length).toBe(baseSends + 1); // tidak ada pesan lain
    expect(await aiCalls()).toHaveLength(baseCalls + 1); // model dipanggil sekali; pelanggaran isi (bukan gaya) tidak diperbaiki/diulang

    // eskalasi tercatat dan dirutekan ke tim bawaan; AI Off; alasan teknis penahanan tercatat di audit
    const st = (await convState())!;
    expect(st).toMatchObject({ ai_status: "off", ai_off_reason: "eskalasi", team: TIM_KEMITRAAN });
    await expect.poll(() => escalationRows(st.id), { timeout: 15_000 }).toEqual([{ reason: "minta_manusia", routed: true, intro_status: "terkirim" }, { reason: "default", routed: true, intro_status: "terkirim" }]);
    const tahan = await owner(async (c) => (await c.query("select count(*)::int as n from audit_log where action = 'conversation.ai_escalated' and object_id = $1 and metadata->>'reason' = 'validasi:nominal_tidak_sesuai'", [st.id])).rows[0].n as number);
    expect(tahan).toBe(1);

    // tampilan inbox: percakapan bertanda Eskalasi dan AI Off; harga salah tidak tampil di percakapan
    await p.reload();
    await convItem(p).click();
    await expect(convItem(p).locator(".badge.bad", { hasText: /^Eskalasi$/ })).toBeVisible({ timeout: 25_000 });
    await expect(p.locator(".inbox-info").getByText("AI Off — Eskalasi")).toBeVisible({ timeout: 15_000 });
    await expect(aiPill(p, false)).toBeVisible({ timeout: 15_000 });
    const log = p.getByRole("log", { name: "Pesan" });
    await expect(log).toContainText("Berapa investasi KPK-G4E sekarang?", { timeout: 20_000 });
    await expect(log).not.toContainText(HARGA_SALAH);

    // sepanjang berkas ini TIDAK ADA permintaan ke model yang memuat nomor telepon (mentah/berformat), wa_id, atau catatan internal jadwal
    for (const c of await aiCalls()) expect(c, `panggilan model #${c.n}`).toMatchObject({ bearerOk: true, sawPhone: false, sawWaId: false, sawInternalNote: false });
    await a.ctx.close();
  });
});
