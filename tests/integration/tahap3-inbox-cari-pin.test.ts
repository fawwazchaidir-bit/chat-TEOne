/**
 * @tahap-3 Inbox (ADR-0035): cari isi pesan di daftar, cari pesan di dalam percakapan (+ lompat ke pesan), sematkan (per pengguna), tandai belum dibaca (per pengguna).
 * Semua lewat API sebagai pengguna sungguhan (izin diperiksa server). Data SINTETIS; SIMULASI (webhook Meta tiruan).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { snippetAround } from "@/modules/inbox/list";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { CUSTOMER2, CUSTOMER3, PHONE_HOT, convId, inbound, inboxWorld } from "../helpers/inbox";
import { CUSTOMER, secAgo } from "../helpers/whatsapp";

const mock = new MockGraph();
let prevBase: string | undefined;
beforeAll(async () => { await mock.start(); prevBase = process.env.META_GRAPH_BASE_URL; process.env.META_GRAPH_BASE_URL = mock.url; resetEnvCacheForTests(); });
afterAll(async () => { process.env.META_GRAPH_BASE_URL = prevBase; resetEnvCacheForTests(); await mock.stop(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); });

type C = { get: (p: string) => Promise<{ status: number; body: any }>; post: (p: string, b?: unknown) => Promise<{ status: number; body: any }> }; // eslint-disable-line @typescript-eslint/no-explicit-any
const list = (c: C, qs = "") => c.get(`/api/v1/inbox/conversations${qs}`);
const ids = (r: { body: { items: { id: string }[] } }) => r.body.items.map((i) => i.id);
const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;

/** Tiga percakapan Admisi dengan isi berbeda; nama kontak sengaja TIDAK memuat kata kunci. */
async function seed() {
  const w = await inboxWorld();
  await inbound({ from: CUSTOMER, name: "Alfa Uji", text: "Saya tertarik pelatihan sertifikasi BNSP tata boga", ts: secAgo(300) });
  await inbound({ from: CUSTOMER2, name: "Beta Uji", text: "Kapan jadwal berikutnya? diskon 100% ada?", ts: secAgo(200) });
  await inbound({ from: CUSTOMER3, name: "Gamma Uji", text: "Terima kasih banyak", ts: secAgo(100) });
  const a = (await w.login(w.adminA)) as unknown as C;
  const c1 = await convId(w.chA.id, CUSTOMER), c2 = await convId(w.chA.id, CUSTOMER2), c3 = await convId(w.chA.id, CUSTOMER3);
  return { w, a, c1, c2, c3 };
}

describe("@tahap-3 ADR-0035 pencarian isi pesan di daftar percakapan", () => {
  it("kata kunci ≥ 3 karakter mencari ISI pesan (tidak peka huruf besar/kecil) dan menampilkan potongan yang cocok; nama/nomor tetap dicari", async () => {
    const { a, c1, c2, c3 } = await seed();
    const r = await list(a, "?q=sertifikasi");
    expect(ids(r)).toEqual([c1]);
    expect(r.body.total).toBe(1);
    expect(r.body.items[0].match).toContain("sertifikasi BNSP");
    expect(ids(await list(a, "?q=SERTIFIKASI"))).toEqual([c1]);
    expect(ids(await list(a, "?q=jadwal"))).toEqual([c2]);
    expect((await list(a, "?q=tidakadapesanini")).body.total).toBe(0);
    // nama tetap bekerja dan TIDAK membawa potongan pesan
    const byName = await list(a, "?q=Gamma");
    expect(ids(byName)).toEqual([c3]);
    expect(byName.body.items[0].match).toBeNull();
    // tanpa kata kunci: tidak ada potongan
    expect((await list(a)).body.items.every((i: { match: string | null }) => i.match === null)).toBe(true);
  });
  it("kata kunci 1–2 karakter TIDAK mencari isi pesan (hanya nama/nomor); karakter wildcard LIKE diperlakukan apa adanya", async () => {
    const { a, c2 } = await seed();
    expect((await list(a, "?q=tn")).body.total).toBe(0); // 'tn' ada di isi pesan tetapi < 3 karakter dan bukan nama
    expect(ids(await list(a, "?q=100%25"))).toEqual([c2]); // "100%" harfiah; bukan pola % (yang akan cocok dengan semuanya)
    expect((await list(a, "?q=%25%25%25")).body.total).toBe(0);
    expect((await list(a, "?q=___")).body.total).toBe(0);
  });
  it("hasil pencarian isi pesan mengikuti izin: channel lain, pengguna tanpa akses, dan pelihat hanya melihat yang berhak", async () => {
    const { w, c1 } = await seed();
    await inbound({ phone: PHONE_HOT, from: CUSTOMER, name: "Delta Hotline", text: "rahasia hotline sertifikasi", ts: secAgo(50) });
    const b = (await w.login(w.adminB)) as unknown as C; // hanya Hotline
    const v = (await w.login(w.viewer)) as unknown as C; // hanya lihat Admisi
    const a = (await w.login(w.adminA)) as unknown as C;
    const rb = await list(b, "?q=sertifikasi");
    expect(ids(rb)).toEqual([await convId(w.chB.id, CUSTOMER)]); // hanya percakapan Hotline (kontak yang sama, percakapan berbeda per channel)
    expect(JSON.stringify(rb.body)).not.toContain("BNSP"); // pesan Admisi tidak bocor ke admin Hotline
    expect(ids(await list(v, "?q=sertifikasi"))).toEqual([c1]);
    const ra = await list(a, "?q=sertifikasi");
    expect(ids(ra)).toEqual([c1]);
    expect(JSON.stringify(ra.body)).not.toContain("rahasia hotline");
  });
});

describe("@tahap-3 ADR-0035 cari pesan di dalam percakapan + lompat ke pesan", () => {
  async function chat() {
    const w = await inboxWorld();
    const texts = Array.from({ length: 30 }, (_, i) => `pesan nomor ${i + 1}${i === 2 || i === 20 ? " kata-sandi-uji" : ""}`);
    for (let i = 0; i < texts.length; i++) await inbound({ from: CUSTOMER, text: texts[i], ts: secAgo(3000 - i * 60) });
    const a = (await w.login(w.adminA)) as unknown as C;
    return { w, a, conv: await convId(w.chA.id, CUSTOMER) };
  }
  it("mengembalikan semua kecocokan terbaru-dulu dengan total dan potongan; kata kunci < 2 karakter ditolak; tanpa hasil → kosong", async () => {
    const { a, conv } = await chat();
    const r = await a.get(`/api/v1/conversations/${conv}/messages/search?q=kata-sandi-uji`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ query: "kata-sandi-uji", total: 2 });
    expect(r.body.matches.map((m: { snippet: string }) => m.snippet.includes("nomor 21") ? 21 : 3)).toEqual([21, 3]); // terbaru dulu
    expect(r.body.matches[0]).toMatchObject({ direction: "masuk" });
    expect((await a.get(`/api/v1/conversations/${conv}/messages/search?q=x`)).status).toBe(400);
    expect((await a.get(`/api/v1/conversations/${conv}/messages/search?q=%25%25`)).body.total).toBe(0); // wildcard harfiah
    expect((await a.get(`/api/v1/conversations/${conv}/messages/search?q=tidak-ada-sama-sekali`)).body).toMatchObject({ total: 0, matches: [] });
  });
  it("percakapan di luar izin → 404 (tidak bocor lewat pencarian maupun lompat)", async () => {
    const { w, conv } = await chat();
    const b = (await w.login(w.adminB)) as unknown as C;
    expect((await b.get(`/api/v1/conversations/${conv}/messages/search?q=pesan`)).status).toBe(404);
    expect((await b.get(`/api/v1/conversations/${conv}/messages?around=${(await q("select id from messages limit 1"))[0].id}`)).status).toBe(404);
  });
  it("'around' memuat jendela di sekitar pesan yang dipilih (urut naik), menandai masih ada pesan lebih lama/baru; pesan milik percakapan lain → 404; id tidak sah → 400", async () => {
    const { w, a, conv } = await chat();
    const hit = (await a.get(`/api/v1/conversations/${conv}/messages/search?q=kata-sandi-uji`)).body.matches.at(-1); // pesan ke-3 (paling lama)
    const r = await a.get(`/api/v1/conversations/${conv}/messages?limit=10&around=${hit.id}`);
    expect(r.status).toBe(200);
    expect(r.body.around).toBe(hit.id);
    const texts = r.body.messages.map((m: { body: string }) => m.body);
    expect(texts).toContain("pesan nomor 3 kata-sandi-uji");
    expect(texts).toEqual([...texts].sort((x: string, y: string) => Number(x.match(/nomor (\d+)/)![1]) - Number(y.match(/nomor (\d+)/)![1]))); // urut naik
    expect(r.body.hasNewer).toBe(true);
    expect(r.body.hasMore).toBe(false); // hanya 2 pesan di sebelum pesan ke-3 (≤ setengah jendela)
    expect(texts.length).toBeLessThanOrEqual(11);
    // pesan terbaru: tidak ada yang lebih baru
    const last = (await a.get(`/api/v1/conversations/${conv}/messages/search?q=nomor 30`)).body.matches[0];
    expect((await a.get(`/api/v1/conversations/${conv}/messages?limit=10&around=${last.id}`)).body).toMatchObject({ hasNewer: false, hasMore: true });
    // tanpa 'around': perilaku lama (pesan terbaru)
    const latest = await a.get(`/api/v1/conversations/${conv}/messages?limit=5`);
    expect(latest.body).toMatchObject({ around: null, hasNewer: false, hasMore: true });
    expect(latest.body.messages.at(-1).body).toBe("pesan nomor 30");
    // percakapan lain milik pengguna yang sama
    await inbound({ from: CUSTOMER2, text: "percakapan lain", ts: secAgo(10) });
    const other = (await a.get(`/api/v1/conversations/${await convId(w.chA.id, CUSTOMER2)}/messages/search?q=percakapan lain`)).body.matches[0];
    expect((await a.get(`/api/v1/conversations/${conv}/messages?around=${other.id}`)).status).toBe(404);
    expect((await a.get(`/api/v1/conversations/${conv}/messages?around=bukan-uuid`)).status).toBe(400);
  });
});

describe("@tahap-3 ADR-0035 sematkan percakapan (per pengguna)", () => {
  it("disematkan tampil paling atas HANYA untuk pengguna itu; lepas sematan mengembalikan urutan; idempoten", async () => {
    const { w, a, c1, c2, c3 } = await seed();
    const a2 = (await w.login(w.adminA2)) as unknown as C;
    expect(ids(await list(a))).toEqual([c3, c2, c1]); // terbaru dulu
    expect((await a.post(`/api/v1/conversations/${c1}/pin`, { pinned: true })).body).toMatchObject({ ok: true, pinned: true });
    expect((await a.post(`/api/v1/conversations/${c1}/pin`, { pinned: true })).status).toBe(200); // idempoten
    const r = await list(a);
    expect(ids(r)).toEqual([c1, c3, c2]);
    expect(r.body.items.map((i: { pinned: boolean }) => i.pinned)).toEqual([true, false, false]);
    expect(ids(await list(a2))).toEqual([c3, c2, c1]); // pengguna lain tidak terpengaruh
    expect((await list(a2)).body.items.every((i: { pinned: boolean }) => !i.pinned)).toBe(true);
    expect((await a.post(`/api/v1/conversations/${c1}/pin`, { pinned: false })).body).toMatchObject({ pinned: false });
    expect((await a.post(`/api/v1/conversations/${c1}/pin`, { pinned: false })).status).toBe(200);
    expect(ids(await list(a))).toEqual([c3, c2, c1]);
    expect((await a.post(`/api/v1/conversations/${c1}/pin`, {})).status).toBe(400);
  });
  it("paginasi kursor melewati batas disematkan/tidak tanpa duplikat atau hilang (limit 1), dan total tidak berubah", async () => {
    const { a, c1, c2, c3 } = await seed();
    await a.post(`/api/v1/conversations/${c1}/pin`, { pinned: true });
    await a.post(`/api/v1/conversations/${c2}/pin`, { pinned: true });
    const seen: string[] = []; let cursor: string | null = null; let pages = 0;
    do {
      const r: { body: { items: { id: string }[]; nextCursor: string | null; total: number } } = await list(a, `?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      expect(r.body.total).toBe(3);
      seen.push(...r.body.items.map((i) => i.id)); cursor = r.body.nextCursor; pages++;
    } while (cursor && pages < 10);
    expect(seen).toEqual([c2, c1, c3]); // disematkan (terbaru dulu), lalu sisanya
  });
  it("tanpa hak lihat percakapan → 404 dan tidak ada baris tersimpan; sematan tidak membuka akses", async () => {
    const { w, c1 } = await seed();
    const b = (await w.login(w.adminB)) as unknown as C;
    expect((await b.post(`/api/v1/conversations/${c1}/pin`, { pinned: true })).status).toBe(404);
    expect((await q("select count(*)::int n from conversation_pins"))[0].n).toBe(0);
    // sematan yang tersisa setelah akses dicabut tidak memunculkan percakapan itu
    const a = (await w.login(w.adminA)) as unknown as C;
    await a.post(`/api/v1/conversations/${c1}/pin`, { pinned: true });
    await ownerQuery("update conversations set channel_id = $1 where id = $2", [(await q("select id from channels where name like 'Hotline%'"))[0].id, c1]);
    resetAccessCacheForTests();
    expect(ids(await list(a))).not.toContain(c1);
  });
});

describe("@tahap-3 ADR-0035 tandai belum dibaca (per pengguna)", () => {
  it("menyalakan penanda tanpa mengubah hitungan pesan baru; terhitung di filter 'Belum dibaca' dan navigasi; membuka percakapan (markRead) menghapusnya", async () => {
    const { w, a, c1 } = await seed();
    const a2 = (await w.login(w.adminA2)) as unknown as C;
    await a.post(`/api/v1/conversations/${c1}/read`);
    await a2.post(`/api/v1/conversations/${c1}/read`);
    const item = async (c: C) => (await list(c)).body.items.find((i: { id: string }) => i.id === c1);
    expect(await item(a)).toMatchObject({ unread: 0, markedUnread: false });
    const before = (await a.get("/api/v1/inbox/nav")).body.totals.unread;
    expect((await a.post(`/api/v1/conversations/${c1}/unread`)).body).toMatchObject({ ok: true, markedUnread: true });
    expect(await item(a)).toMatchObject({ unread: 0, markedUnread: true }); // hitungan pesan baru TIDAK dipalsukan
    expect(ids(await list(a, "?unread=1"))).toContain(c1);
    expect((await a.get("/api/v1/inbox/nav")).body.totals.unread).toBe(before + 1);
    expect((await a.get("/api/v1/inbox/nav")).body.channels[0].unread).toBeGreaterThanOrEqual(1);
    expect(await item(a2)).toMatchObject({ markedUnread: false }); // pengguna lain tidak terpengaruh
    expect(ids(await list(a2, "?unread=1"))).not.toContain(c1);
    expect((await a.post(`/api/v1/conversations/${c1}/unread`)).status).toBe(200); // idempoten
    await a.post(`/api/v1/conversations/${c1}/read`);
    expect(await item(a)).toMatchObject({ unread: 0, markedUnread: false });
    expect(ids(await list(a, "?unread=1"))).not.toContain(c1);
  });
  it("percakapan yang belum pernah dibuka: penanda tidak menghapus hitungan pesan baru yang sebenarnya", async () => {
    const { a, c2 } = await seed();
    const item = async () => (await list(a)).body.items.find((i: { id: string }) => i.id === c2);
    expect((await item()).unread).toBe(1);
    await a.post(`/api/v1/conversations/${c2}/unread`);
    expect(await item()).toMatchObject({ unread: 1, markedUnread: true });
    await inbound({ from: CUSTOMER2, text: "pesan baru lagi", ts: secAgo(5) });
    expect((await item()).unread).toBe(2);
  });
  it("tanpa hak lihat percakapan → 404 dan tidak ada baris tersimpan", async () => {
    const { w, c1 } = await seed();
    const b = (await w.login(w.adminB)) as unknown as C;
    expect((await b.post(`/api/v1/conversations/${c1}/unread`)).status).toBe(404);
    expect((await q("select count(*)::int n from conversation_reads where marked_unread"))[0].n).toBe(0);
  });
});

describe("@tahap-3 ADR-0035 potongan hasil pencarian (snippetAround)", () => {
  it("tidak memotong pasangan surrogate (emoji) dan tetap memuat kata kunci", () => {
    const body = "q😀" + "x".repeat(39) + "kata" + "y".repeat(200) + "😀z";
    const out = snippetAround(body, "kata");
    expect(out).toContain("kata");
    expect(/[\udc00-\udfff]/.test(out.replace(/\p{Extended_Pictographic}/gu, ""))).toBe(false); // tidak ada low-surrogate yatim
    expect(out.startsWith("…")).toBe(true);
  });
  it("indeks tidak meleset pada huruf yang panjangnya berubah saat diturunkan (İ) dan tidak peka huruf besar/kecil", () => {
    const out = snippetAround("İ".repeat(60) + "KATA penting", "kata");
    expect(out).toContain("KATA");
    expect(snippetAround("halo Dunia", "dunia")).toBe("halo Dunia");
  });
  it("karakter khusus regex pada kata kunci diperlakukan sebagai teks biasa", () => {
    expect(snippetAround("harga (100%) + [promo] a.b", "(100%)")).toContain("(100%)");
    expect(snippetAround("abc axc", "a.c")).not.toBe("");
    expect(snippetAround("tidak cocok", "a.c").length).toBeGreaterThan(0);
  });
});
