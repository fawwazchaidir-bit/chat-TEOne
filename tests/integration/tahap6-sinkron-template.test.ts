/**
 * @tahap-6 PR A — sinkron daftar template WhatsApp dari Meta per WABA channel (ADR-0044; prompt tahap-6 §4; CCP 6.5).
 *
 * STATUS: DIRANCANG sebagai bukti simulasi (database nyata + MockGraph lokal, tests/helpers/mock-graph.ts); hasil eksekusi dicatat di PR/laporan Tahap 6; BUKAN bukti Meta nyata.
 * Bentuk respons `GET /{WABA}/message_templates` mengikuti dokumentasi Meta yang dibaca penulis kode (26 Des 2026), tetapi belum pernah diuji terhadap Meta sungguhan
 * (kirim/sinkron dengan nomor uji = uji nyata oleh pemilik/operator). Data SINTETIS bertanda CONTOH; tanpa data pelanggan dan tanpa nomor telepon Indonesia.
 *
 * Yang ditegaskan: (1) sinkron per WABA channel + paging (hanya kursor `after`; `paging.next` tidak pernah dikunjungi); (2) galat Meta → 409 SINKRON_TEMPLATE_GAGAL tanpa mengubah
 * data tersimpan dan tanpa menandai apa pun hilang — termasuk respons cacat (tanpa larik `data`; `paging.next` tanpa kursor `after`; kursor berulang; lebih dari 30 halaman);
 * (3) hilang/kembali = `removed_at`, bukan dihapus; perbandingan "berubah" tidak terpengaruh urutan kunci; (4) komponen yang belum didukung → `supported = false` (fail-closed);
 * (5) channel operasional/arsip, WABA yang dipakai channel operasional, dan koneksi yang belum terverifikasi ditolak tanpa panggilan ke Meta; (6) audit hanya berisi hitungan;
 * (7) kunci per WABA (dua channel satu WABA = satu set baris).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { BLOCK_MESSAGE, SYNC_MAX_PAGES } from "@/modules/templates";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { makeChannel } from "../helpers/fixtures";
import { PHONE_ADM, convId, inbound } from "../helpers/inbox";
import { WABA } from "../helpers/whatsapp";
import {
  C_HEADER, C_SAPAAN, FIXTURE, SENDABLE_KEYS, WABA_LAIN, channelTpl, connectChannel, grantedUser, keyOf, leaked, listTpl, manyTemplates, metaTemplate, q, reverseKeys, scopedUser,
  secretInAudit, syncTpl, t6World, templatesFixture,
} from "../helpers/tahap6";

const mock = new MockGraph();
let prevBase: string | undefined;
beforeAll(async () => { await mock.start(); prevBase = process.env.META_GRAPH_BASE_URL; process.env.META_GRAPH_BASE_URL = mock.url; resetEnvCacheForTests(); });
afterAll(async () => { process.env.META_GRAPH_BASE_URL = prevBase; resetEnvCacheForTests(); await mock.stop(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); });

type Row = Record<string, unknown>;
const rows = async (): Promise<Row[]> => q("select * from whatsapp_templates order by name, language");
const rowMap = async () => new Map<string, Row>((await rows()).map((r): [string, Row] => [keyOf(r as { name: string; language: string }), r]));
const auditOf = (action: string, objectId: string) => q("select action, result, object_type, actor_label, metadata from audit_log where action = $1 and object_id = $2 order by id", [action, objectId]);

describe("@tahap-6 sinkron template: pengambilan dari Meta (MockGraph) per WABA channel", () => {
  it("sinkron manual mengambil dari WABA channel dan menyimpan nama, bahasa, kategori, status, komponen, param_spec, dan supported; tidak pernah mengirim pesan", async () => {
    const w = await t6World();
    mock.templates.set(WABA, templatesFixture());
    const a = await w.login(w.adminA);
    const r = await syncTpl(a, w.chA.id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ channelId: w.chA.id, wabaId: WABA, total: FIXTURE.total, approved: FIXTURE.approved, supported: FIXTURE.supported, sendable: FIXTURE.sendable, added: FIXTURE.total, removed: 0, invalid: 0 });
    expect(typeof r.body.syncedAt).toBe("string");
    // tepat satu panggilan, ke WABA channel itu, dengan token dari environment (header; bukan URL); tidak ada pesan terkirim
    expect(mock.calls).toHaveLength(1);
    expect(mock.templateListCalls()).toHaveLength(1);
    expect(mock.calls[0]).toMatchObject({ method: "GET", auth: `Bearer ${mock.token}` });
    expect(mock.calls[0]!.path.endsWith(`/${WABA}/message_templates`)).toBe(true);
    expect(mock.sends()).toHaveLength(0);

    const m = await rowMap();
    expect(m.size).toBe(FIXTURE.total);
    expect(m.get("contoh_sapaan_peserta|id")).toMatchObject({ waba_id: WABA, category: "UTILITY", status: "APPROVED", parameter_format: "POSITIONAL", supported: true, unsupported_reason: null, removed_at: null, param_spec: { header: 0, body: 2 }, components: C_SAPAAN });
    expect(m.get("contoh_pengumuman_header|id")).toMatchObject({ supported: true, param_spec: { header: 1, body: 1 }, components: C_HEADER });
    expect(m.get("contoh_terima_kasih|id")).toMatchObject({ category: "MARKETING", supported: true, param_spec: { header: 0, body: 0 } });
    expect(m.get("contoh_terima_kasih|en")).toMatchObject({ language: "en", status: "APPROVED", supported: true }); // satu nama, dua bahasa = dua baris
    for (const [name, status] of [["contoh_menunggu_persetujuan", "PENDING"], ["contoh_ditolak_meta", "REJECTED"], ["contoh_dijeda_meta", "PAUSED"], ["contoh_dinonaktifkan_meta", "DISABLED"]] as const) {
      expect(m.get(`${name}|id`), name).toMatchObject({ status, supported: true, removed_at: null }); // status disimpan apa adanya
    }
    // nilai yang tersimpan terlihat di daftar channel: hanya APPROVED + didukung yang `sendable`
    const list = await channelTpl(a, w.chA.id);
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ configured: true, truncated: false, maxSyncAgeHours: 24 }); // 24 = bawaan TEMPLATE_MAX_SYNC_AGE_HOURS (ASUMSI ADR-0044); daftar tidak terpotong
    expect(list.body.items).toHaveLength(FIXTURE.total);
    expect(list.body.items.filter((i: { sendable: boolean }) => i.sendable).map((i: { name: string; language: string }) => keyOf(i)).sort()).toEqual([...SENDABLE_KEYS].sort());
    expect(typeof list.body.syncedAt).toBe("string");
  });

  it("paging lebih dari satu halaman: semua halaman diambil lewat kursor `after`; URL `paging.next` dari Meta TIDAK pernah dikunjungi (token tidak dikirim ke URL sembarang)", async () => {
    const w = await t6World();
    mock.templates.set(WABA, templatesFixture());
    mock.templatesPageSize = 4; // 13 entri → 4 halaman (4, 4, 4, 1); mock menyertakan `paging.next` ke URL yang bukan jalur Graph
    const a = await w.login(w.adminA);
    const r = await syncTpl(a, w.chA.id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ total: FIXTURE.total, added: FIXTURE.total });
    expect(mock.templateListCalls()).toHaveLength(4);
    expect(mock.calls).toHaveLength(4); // tidak ada panggilan lain
    expect(mock.calls.every((c) => c.method === "GET" && c.path.endsWith(`/${WABA}/message_templates`))).toBe(true);
    expect(mock.calls.some((c) => c.path.includes("next-tidak-diikuti"))).toBe(false);
    expect(mock.calls.every((c) => c.auth === `Bearer ${mock.token}`)).toBe(true);
    // kursor benar-benar diteruskan: bila tidak, halaman pertama terus diulang dan baris yang tersimpan < 13
    expect((await rows()).length).toBe(FIXTURE.total);
  });

  it("entri cacat dari Meta (nama tidak sah, tanpa nama/status, bukan objek) dilewati dan dihitung `invalid`; entri sah tetap tersimpan", async () => {
    const w = await t6World();
    const bad: unknown[] = [
      { name: "Nama-Buruk", language: "id", status: "APPROVED", category: "UTILITY", components: [] },
      { language: "id", status: "APPROVED", category: "UTILITY" },
      "bukan-objek",
      { name: "contoh_tanpa_status", language: "id", category: "UTILITY" },
    ];
    mock.templates.set(WABA, [...templatesFixture(), ...(bad as Record<string, unknown>[])]);
    const r = await syncTpl(await w.login(w.adminA), w.chA.id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ total: FIXTURE.total, invalid: 4, added: FIXTURE.total });
    // yang tersimpan PERSIS himpunan entri sah (bukan hanya jumlahnya): tidak satu pun dari empat entri cacat — nama diawali huruf besar, tanpa nama, bukan objek, tanpa status — ikut tersimpan
    const stored = (await rows()).map((x) => keyOf(x as { name: string; language: string })).sort();
    expect(stored).toEqual(templatesFixture().map((t) => keyOf(t as { name: string; language: string })).sort());
    expect(stored).not.toContain("Nama-Buruk|id");
    expect(stored).not.toContain("contoh_tanpa_status|id");
  });
});

describe("@tahap-6 sinkron template: galat Meta → 409 SINKRON_TEMPLATE_GAGAL, data tersimpan TIDAK berubah, tanpa percobaan ulang", () => {
  const FAIL_MODES: [mode: string, category: string][] = [["http429", "rate_limit"], ["http500", "server_meta"], ["http403", "izin"], ["http401", "autentikasi"], ["timeout", "timeout"]];
  it.each(FAIL_MODES)("galat %s (kategori %s): data yang sudah ada tidak berubah, tidak ada yang ditandai hilang, satu panggilan saja, audit template.sync_failed tanpa token", async (mode, category) => {
    const w = await t6World();
    const a = await w.login(w.adminA);
    mock.templates.set(WABA, templatesFixture());
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);
    const before = await rows();
    expect(before).toHaveLength(FIXTURE.total);
    // Meta kini menjawab daftar yang BERBEDA (satu template saja) tetapi gagal: bila ada yang diterapkan, 12 template akan ditandai hilang
    mock.templates.set(WABA, [metaTemplate("contoh_hanya_satu")]);
    mock.calls = [];
    mock.templatesMode = mode;
    const r = await syncTpl(a, w.chA.id);
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.error).toMatchObject({ code: "SINKRON_TEMPLATE_GAGAL", details: { category } });
    expect(r.body.error.message).toContain("tidak diubah");
    expect(mock.templateListCalls()).toHaveLength(1); // tanpa percobaan ulang otomatis
    expect(mock.calls).toHaveLength(1);
    expect(await rows()).toEqual(before);
    expect((await q("select count(*)::int n from whatsapp_templates where removed_at is not null"))[0].n).toBe(0);
    const [f, ...rest] = await auditOf("template.sync_failed", w.chA.id);
    expect(rest).toHaveLength(0);
    expect(f).toMatchObject({ result: "failure", object_type: "channel", actor_label: w.adminA.email, metadata: { wabaId: WABA, category, page: 1 } });
    expect(leaked([r.body, f])).toEqual([]);
    expect(await secretInAudit()).toBe(0);
  });

  it("halaman ke-2 gagal: tidak ada perubahan sebagian — DB kosong tetap kosong; DB terisi tidak berubah dan tidak ada yang ditandai hilang", async () => {
    const w = await t6World();
    const a = await w.login(w.adminA);
    mock.templates.set(WABA, templatesFixture());
    mock.templatesPageSize = 4;
    // (a) DB kosong: halaman 1 sah, halaman 2 gagal → 0 baris (halaman 1 tidak boleh tersimpan sebagian)
    mock.templatesMode = (n) => (n === 2 ? "http500" : "ok");
    const r1 = await syncTpl(a, w.chA.id);
    expect(r1.status).toBe(409);
    expect(r1.body.error).toMatchObject({ code: "SINKRON_TEMPLATE_GAGAL", details: { category: "server_meta" } });
    expect(mock.templateListCalls()).toHaveLength(2);
    expect((await rows()).length).toBe(0);
    expect((await auditOf("template.sync_failed", w.chA.id))[0]).toMatchObject({ result: "failure", metadata: { category: "server_meta", page: 2 } });
    // (b) DB terisi: daftar Meta kini lebih pendek (6 entri → halaman 2 diperlukan), halaman 2 gagal → tidak ada yang berubah/hilang
    mock.templatesMode = "ok"; mock.templatesCount = 0;
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);
    const before = await rows();
    expect(before).toHaveLength(FIXTURE.total);
    mock.templates.set(WABA, templatesFixture().slice(0, 6));
    mock.templatesCount = 0; mock.calls = [];
    mock.templatesMode = (n) => (n === 2 ? "http429" : "ok");
    const r2 = await syncTpl(a, w.chA.id);
    expect(r2.status).toBe(409);
    expect(r2.body.error).toMatchObject({ code: "SINKRON_TEMPLATE_GAGAL", details: { category: "rate_limit" } });
    expect(mock.templateListCalls()).toHaveLength(2);
    expect(await rows()).toEqual(before);
    expect((await q("select count(*)::int n from whatsapp_templates where removed_at is not null"))[0].n).toBe(0);
    expect((await auditOf("template.sync_failed", w.chA.id)).map((x) => (x.metadata as { page: number }).page)).toEqual([2, 2]);
  });

  const MALFORMED_MODES: [mode: string, what: string][] = [["badjson", "badan 200 bukan JSON"], ["nodata", "JSON tanpa larik `data`"], ["datanull", "`data` bernilai null"]];
  it.each(MALFORMED_MODES)("respons 200 cacat (%s: %s) diperlakukan sebagai gagal (fail-closed, kategori respons_tidak_dikenal): data tersimpan tidak berubah dan tidak ada template yang ditandai hilang", async (mode) => {
    const w = await t6World();
    const a = await w.login(w.adminA);
    mock.templates.set(WABA, templatesFixture());
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);
    const before = await rows();
    mock.calls = [];
    mock.templatesMode = mode; // bila dibaca sebagai "daftar kosong", ke-13 template akan ditandai hilang
    const r = await syncTpl(a, w.chA.id);
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.error).toMatchObject({ code: "SINKRON_TEMPLATE_GAGAL", details: { category: "respons_tidak_dikenal" } });
    expect(r.body.error.message).toContain("tidak diubah");
    expect(mock.templateListCalls()).toHaveLength(1);
    expect(await rows()).toEqual(before);
    expect((await q("select count(*)::int n from whatsapp_templates where removed_at is not null"))[0].n).toBe(0);
    const fails = await auditOf("template.sync_failed", w.chA.id);
    expect(fails).toHaveLength(1);
    expect(fails[0]).toMatchObject({ result: "failure", metadata: { wabaId: WABA, category: "respons_tidak_dikenal", page: 1 } });
  });
});

describe("@tahap-6 sinkron template: paging cacat → gagal tertutup (kursor hilang, kursor berulang, lebih dari 30 halaman)", () => {
  /** Dunia dengan 13 template tersimpan (hasil sinkron sah) sebagai pembanding "tidak berubah". */
  async function seeded() {
    const w = await t6World();
    const a = await w.login(w.adminA);
    mock.templates.set(WABA, templatesFixture());
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);
    const before = await rows();
    expect(before).toHaveLength(FIXTURE.total);
    mock.calls = []; mock.templatesCount = 0;
    return { w, a, before };
  }
  const removedCount = async () => Number((await q("select count(*)::int n from whatsapp_templates where removed_at is not null"))[0].n);

  it("`paging.next` ada tetapi `cursors.after` tidak ada → 409 respons_tidak_dikenal di halaman itu; BUKAN dianggap halaman terakhir (tidak ada template ditandai hilang); `paging.next` tidak pernah dikunjungi", async () => {
    const { w, a, before } = await seeded();
    // satu template per halaman: bila halaman pertama dianggap yang terakhir, 12 template lain akan ditandai hilang
    mock.templatesPageSize = 1; mock.templatesNoAfter = true;
    const r = await syncTpl(a, w.chA.id);
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.error).toMatchObject({ code: "SINKRON_TEMPLATE_GAGAL", details: { category: "respons_tidak_dikenal" } });
    expect(r.body.error.message).toContain("tidak diubah");
    expect(mock.templateListCalls()).toHaveLength(1); // berhenti di halaman pertama: kursor tidak ditebak, URL `next` tidak diikuti
    expect(mock.calls.some((c) => c.path.includes("next-tidak-diikuti"))).toBe(false);
    expect(await rows()).toEqual(before);
    expect(await removedCount()).toBe(0);
    expect((await auditOf("template.sync_failed", w.chA.id))[0]).toMatchObject({ result: "failure", metadata: { wabaId: WABA, category: "respons_tidak_dikenal", page: 1 } });
  });

  it("kursor berulang (`cursors.after` selalu sama dan `paging.next` selalu ada) → 409 kursor_berulang pada halaman ke-2, tanpa putaran tak berujung; data tersimpan tidak berubah", async () => {
    const { w, a, before } = await seeded();
    mock.templatesPageSize = 1; mock.templatesRepeatCursor = true;
    const r = await syncTpl(a, w.chA.id);
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.error).toMatchObject({ code: "SINKRON_TEMPLATE_GAGAL", details: { category: "kursor_berulang" } });
    expect(r.body.error.message).toContain("kursor halaman yang berulang");
    expect(mock.templateListCalls()).toHaveLength(2); // halaman 1 memberi kursor; halaman 2 memberi kursor yang SAMA ⇒ berhenti (bukan 30 putaran)
    expect(await rows()).toEqual(before);
    expect(await removedCount()).toBe(0);
    expect((await auditOf("template.sync_failed", w.chA.id))[0]).toMatchObject({ metadata: { category: "kursor_berulang", page: 2 } });
  });

  it(`lebih dari ${SYNC_MAX_PAGES} halaman (${SYNC_MAX_PAGES + 1} template, satu per halaman) → 409 terlalu_banyak_halaman; berhenti di halaman ke-${SYNC_MAX_PAGES} (tanpa mengambil halaman ke-${SYNC_MAX_PAGES + 1}); data tersimpan tidak berubah`, async () => {
    const { w, a, before } = await seeded();
    mock.templates.set(WABA, manyTemplates(SYNC_MAX_PAGES + 1));
    mock.templatesPageSize = 1;
    const r = await syncTpl(a, w.chA.id);
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.error).toMatchObject({ code: "SINKRON_TEMPLATE_GAGAL", details: { category: "terlalu_banyak_halaman" } });
    expect(r.body.error.message).toContain(`${SYNC_MAX_PAGES} halaman`);
    expect(r.body.error.message).toContain("tidak diubah");
    expect(mock.templateListCalls()).toHaveLength(SYNC_MAX_PAGES);
    expect(await rows()).toEqual(before); // tidak ada penambahan sebagian, tidak ada yang ditandai hilang
    expect(await removedCount()).toBe(0);
    expect((await auditOf("template.sync_failed", w.chA.id))[0]).toMatchObject({ metadata: { category: "terlalu_banyak_halaman", page: SYNC_MAX_PAGES } });
  });

  it(`batas sah: tepat ${SYNC_MAX_PAGES} halaman (${SYNC_MAX_PAGES} template, satu per halaman) berhasil utuh — batas ${SYNC_MAX_PAGES} tidak menolak daftar yang selesai pada halaman terakhir`, async () => {
    const w = await t6World();
    mock.templates.set(WABA, manyTemplates(SYNC_MAX_PAGES));
    mock.templatesPageSize = 1;
    const r = await syncTpl(await w.login(w.adminA), w.chA.id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ total: SYNC_MAX_PAGES, added: SYNC_MAX_PAGES, removed: 0 });
    expect(mock.templateListCalls()).toHaveLength(SYNC_MAX_PAGES);
    expect((await rows()).length).toBe(SYNC_MAX_PAGES);
  });
});

describe("@tahap-6 sinkron template: hilang / kembali / berubah", () => {
  it("template yang hilang pada sinkron lengkap berikutnya ditandai removed_at (tidak dihapus), tidak muncul di pemilih; muncul lagi → removed_at kosong, baris yang sama", async () => {
    const w = await t6World();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const a = await w.login(w.adminA);
    mock.templates.set(WABA, templatesFixture());
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);
    const first = await rowMap();
    expect(((await listTpl(a, conv)).body.items as { name: string; language: string }[]).map(keyOf).sort()).toEqual([...SENDABLE_KEYS].sort());

    // Meta: sapaan (APPROVED) dan dijeda dihapus; terima_kasih/en dijeda
    const shrunk = templatesFixture()
      .filter((t) => t.name !== "contoh_sapaan_peserta" && t.name !== "contoh_dijeda_meta")
      .map((t) => (t.name === "contoh_terima_kasih" && t.language === "en" ? { ...t, status: "PAUSED" } : t));
    mock.templates.set(WABA, shrunk);
    const r2 = await syncTpl(a, w.chA.id);
    expect(r2.status, JSON.stringify(r2.body)).toBe(200);
    expect(r2.body).toMatchObject({ total: FIXTURE.total - 2, added: 0, removed: 2 });
    const second = await rowMap();
    expect(second.size).toBe(FIXTURE.total); // tidak ada baris yang dihapus (pesan lama merujuk nama template)
    const removedKeys = [...second].filter(([, r]) => (r as { removed_at: Date | null }).removed_at !== null).map(([k]) => k).sort();
    expect(removedKeys).toEqual(["contoh_dijeda_meta|id", "contoh_sapaan_peserta|id"]);
    expect(second.get("contoh_terima_kasih|en")).toMatchObject({ status: "PAUSED", removed_at: null }); // perubahan status ikut tersimpan
    const view = await channelTpl(a, w.chA.id);
    const item = (n: string, l = "id") => view.body.items.find((i: { name: string; language: string }) => i.name === n && i.language === l);
    expect(item("contoh_sapaan_peserta")).toMatchObject({ removed: true, sendable: false, status: "APPROVED" });
    expect(item("contoh_terima_kasih", "en")).toMatchObject({ removed: false, sendable: false, status: "PAUSED" });
    expect(((await listTpl(a, conv)).body.items as { name: string; language: string }[]).map(keyOf).sort()).toEqual(["contoh_pengumuman_header|id", "contoh_terima_kasih|id"]);

    // kembali muncul: baris yang SAMA (id dan first_seen_at tetap), removed_at kosong, dapat dikirim lagi
    mock.templates.set(WABA, templatesFixture());
    const r3 = await syncTpl(a, w.chA.id);
    expect(r3.status, JSON.stringify(r3.body)).toBe(200);
    expect(r3.body).toMatchObject({ total: FIXTURE.total, added: 0, removed: 0 });
    const third = await rowMap();
    expect([...third.values()].every((r) => (r as { removed_at: Date | null }).removed_at === null)).toBe(true);
    for (const [k, r] of first) expect([third.get(k)!.id, third.get(k)!.first_seen_at], k).toEqual([(r as { id: string }).id, (r as { first_seen_at: Date }).first_seen_at]);
    expect(((await listTpl(a, conv)).body.items as { name: string; language: string }[]).map(keyOf).sort()).toEqual([...SENDABLE_KEYS].sort());
  });

  it("sinkron ulang tanpa perubahan di Meta melaporkan changed: 0 dan added: 0 (hanya last_synced_at yang diperbarui)", async () => {
    const w = await t6World();
    const a = await w.login(w.adminA);
    mock.templates.set(WABA, templatesFixture());
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);
    const before = await rowMap();
    await new Promise((res) => setTimeout(res, 20));
    const r = await syncTpl(a, w.chA.id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ total: FIXTURE.total, added: 0, changed: 0, removed: 0 });
    const after = await rowMap();
    for (const [k, b] of before) {
      const x = after.get(k)!;
      expect([x.id, x.status, x.components, x.param_spec, x.supported]).toEqual([b.id, b.status, b.components, b.param_spec, b.supported]);
      expect((x.last_synced_at as Date).getTime(), k).toBeGreaterThan((b.last_synced_at as Date).getTime()); // bukti sinkron terbaru (dasar batas umur salinan)
    }
  });

  it("urutan kunci komponen dari Meta tidak memengaruhi 'berubah': sinkron ulang dengan kunci setiap objek DIBALIK melaporkan changed: 0; perubahan teks sungguhan tepat satu changed", async () => {
    const w = await t6World();
    const a = await w.login(w.adminA);
    mock.templates.set(WABA, templatesFixture());
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);
    const before = await rowMap();
    // Premis uji: jsonb PostgreSQL menyimpan kunci dengan urutannya sendiri (panjang kunci, lalu bytewise), BUKAN urutan Meta. Tanpa premis ini uji ini tidak membuktikan apa pun.
    const stored = before.get("contoh_pengumuman_header|id")!.components;
    expect(JSON.stringify(stored)).not.toBe(JSON.stringify(C_HEADER));                 // urutan Meta ≠ urutan jsonb
    expect(JSON.stringify(reverseKeys(C_HEADER))).not.toBe(JSON.stringify(stored));    // urutan terbalik ≠ urutan jsonb juga
    expect(JSON.stringify(reverseKeys(C_HEADER))).not.toBe(JSON.stringify(C_HEADER));  // dan ≠ urutan sinkron pertama
    expect(stored).toEqual(C_HEADER);                                                   // isi sama; hanya urutan kunci yang berbeda

    // (a) urutan kunci terbalik → tidak ada yang berubah
    mock.templates.set(WABA, reverseKeys(templatesFixture()));
    const r1 = await syncTpl(a, w.chA.id);
    expect(r1.status, JSON.stringify(r1.body)).toBe(200);
    expect(r1.body).toMatchObject({ total: FIXTURE.total, added: 0, changed: 0, removed: 0 });
    // (b) kembali ke urutan semula → tetap tidak ada yang berubah
    mock.templates.set(WABA, templatesFixture());
    const r2 = await syncTpl(a, w.chA.id);
    expect(r2.body).toMatchObject({ added: 0, changed: 0, removed: 0 });
    expect((await rowMap()).get("contoh_pengumuman_header|id")!.components).toEqual(C_HEADER);
    // (c) kontras: perubahan isi sungguhan (footer) walau urutan kunci terbalik → TEPAT satu yang berubah, dan tersimpan
    const footerBaru = { type: "FOOTER", text: "TE One (CONTOH) v2" };
    mock.templates.set(WABA, reverseKeys(templatesFixture().map((t) => (t.name === "contoh_sapaan_peserta" ? { ...t, components: [C_SAPAAN[0]!, footerBaru] } : t))));
    const r3 = await syncTpl(a, w.chA.id);
    expect(r3.body, JSON.stringify(r3.body)).toMatchObject({ added: 0, changed: 1, removed: 0 });
    expect((await rowMap()).get("contoh_sapaan_peserta|id")!.components).toEqual([C_SAPAAN[0], footerBaru]);
  });

  it("dua sinkron BERSAMAAN untuk WABA yang sama (dua channel) tidak menggandakan baris dan tidak gagal: satu menambah, yang lain tidak", async () => {
    const w = await t6World();
    mock.templates.set(WABA, templatesFixture());
    const [a, b] = [await w.login(w.adminA), await w.login(w.adminB)];
    const [r1, r2] = await Promise.all([syncTpl(a, w.chA.id), syncTpl(b, w.chB.id)]);
    expect([r1.status, r2.status], JSON.stringify([r1.body, r2.body])).toEqual([200, 200]);
    expect([r1.body.added, r2.body.added].sort((x, y) => x - y)).toEqual([0, FIXTURE.total]);
    expect((await rows()).length).toBe(FIXTURE.total);
  });
});

describe("@tahap-6 sinkron template: komponen yang belum didukung → supported = false (fail-closed) dan tidak dapat dikirim", () => {
  it("header IMAGE, tombol URL dinamis, parameter bernama, kategori AUTHENTICATION, dan penomoran tak berurutan ditandai tidak didukung beserta alasan; tidak muncul di pemilih", async () => {
    const w = await t6World();
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const a = await w.login(w.adminA);
    mock.templates.set(WABA, templatesFixture());
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);
    const m = await rowMap();
    const unsupported: [name: string, reason: RegExp][] = [
      ["contoh_header_gambar", /IMAGE/],
      ["contoh_tombol_url_dinamis", /URL dinamis/],
      ["contoh_parameter_bernama", /bernama/i],
      ["contoh_kode_otp", /autentikasi/i],
      ["contoh_nomor_loncat", /berurutan/i],
    ];
    for (const [name, reason] of unsupported) {
      const r = m.get(`${name}|id`)!;
      expect(r, name).toMatchObject({ status: "APPROVED", supported: false }); // APPROVED di Meta, tetapi tidak dapat dikirim dari TE One
      expect(String(r.unsupported_reason), name).toMatch(reason);
    }
    expect(m.get("contoh_parameter_bernama|id")).toMatchObject({ parameter_format: "NAMED" });
    expect([...m.values()].filter((r) => r.supported === false)).toHaveLength(unsupported.length);
    // daftar channel menjelaskan alasannya; pemilih percakapan tidak memuatnya
    const view = await channelTpl(a, w.chA.id);
    for (const [name] of unsupported) expect(view.body.items.find((i: { name: string }) => i.name === name), name).toMatchObject({ supported: false, sendable: false, status: "APPROVED" });
    expect(view.body.items.find((i: { name: string }) => i.name === "contoh_kode_otp").unsupportedReason).toMatch(/autentikasi/i);
    const names = ((await listTpl(a, conv)).body.items as { name: string }[]).map((i) => i.name);
    for (const [name] of unsupported) expect(names, name).not.toContain(name);
  });
});

describe("@tahap-6 sinkron template: channel operasional, arsip, dan tanpa koneksi ditolak tanpa panggilan ke Meta", () => {
  it("channel operasional → 403 CHANNEL_OPERASIONAL; channel arsip → 400 CHANNEL_ARCHIVED; channel tanpa koneksi → 409 KONEKSI_BELUM_DIKONFIGURASI; 0 panggilan ke mock dan 0 baris", async () => {
    await t6World();
    mock.templates.set(WABA, templatesFixture());
    // Channel dengan koneksi lengkap (WABA sama dengan dunia uji), sehingga HANYA penanda operasional/arsip yang dapat menjadi alasan penolakan
    const op = await makeChannel("Admisi — operasional (uji)", "Admisi", { environment: "production", isSample: false, isOperational: true }); // guard-operational:allow — uji penolakan: channel operasional tidak boleh disentuh sebelum Tahap 9
    const arsip = await makeChannel("Arsip — contoh", "Arsip", { archivedAt: new Date() });
    const tanpa = await makeChannel("Tanpa koneksi — contoh", "Tanpa koneksi");
    await connectChannel(op.id, WABA, "200000000000201");     // terverifikasi: koneksi tidak boleh menjadi alasan penolakan
    await connectChannel(arsip.id, WABA, "200000000000202");
    const { client: c } = await scopedUser("Operator semua channel", ["channel.view", "template.view", "template.sync"], [op.id, arsip.id, tanpa.id]);

    const rOp = await syncTpl(c, op.id);
    expect([rOp.status, rOp.body.error.code]).toEqual([403, "CHANNEL_OPERASIONAL"]);
    const rArsip = await syncTpl(c, arsip.id);
    expect([rArsip.status, rArsip.body.error.code]).toEqual([400, "CHANNEL_ARCHIVED"]);
    const rTanpa = await syncTpl(c, tanpa.id);
    expect([rTanpa.status, rTanpa.body.error.code]).toEqual([409, "KONEKSI_BELUM_DIKONFIGURASI"]);
    expect(mock.calls).toHaveLength(0);
    expect((await rows()).length).toBe(0);
    // daftar channel tanpa koneksi: belum dikonfigurasi (bukan galat)
    expect((await channelTpl(c, tanpa.id)).body).toMatchObject({ configured: false, items: [] });
  });
});

describe("@tahap-6 sinkron template: koneksi belum terverifikasi dan WABA yang dipakai channel operasional ditolak tanpa panggilan ke Meta", () => {
  const templateAudit = async () => Number((await q("select count(*)::int n from audit_log where action like 'template.%'"))[0].n);

  it("koneksi 'belum_diperiksa' maupun 'gagal' → 409 KONEKSI_BELUM_TERVERIFIKASI; 0 panggilan ke mock, 0 baris, tanpa audit template.*; sesudah terverifikasi sinkron berjalan", async () => {
    const w = await t6World({ verified: false });
    mock.templates.set(WABA, templatesFixture());
    const a = await w.login(w.adminA);
    const auditBase = await templateAudit(); // audit_log TIDAK dikosongkan antar tes (append-only): bandingkan terhadap keadaan awal, bukan terhadap 0
    const status = async () => (await q("select verification_status s from channel_connections where channel_id = $1", [w.chA.id]))[0].s;
    expect(await status()).toBe("belum_diperiksa"); // keadaan awal pemetaan yang baru disimpan (bukan "terhubung")

    const r1 = await syncTpl(a, w.chA.id);
    expect([r1.status, r1.body.error.code]).toEqual([409, "KONEKSI_BELUM_TERVERIFIKASI"]);
    expect(r1.body.error.message).toBe(BLOCK_MESSAGE.koneksi_belum_terverifikasi);
    expect(r1.body.error.message).toMatch(/Verifikasi koneksi/);
    // verifikasi yang pernah GAGAL juga tidak cukup
    await ownerQuery("update channel_connections set verification_status = 'gagal', verification_mode = 'simulasi', verified_at = null where channel_id = $1", [w.chA.id]);
    const r2 = await syncTpl(a, w.chA.id);
    expect([r2.status, r2.body.error.code]).toEqual([409, "KONEKSI_BELUM_TERVERIFIKASI"]);
    expect(mock.calls).toHaveLength(0);
    expect((await rows()).length).toBe(0);
    expect(await templateAudit()).toBe(auditBase);
    expect(leaked([r1.body, r2.body])).toEqual([]);

    // sesudah verifikasi (di sini ditanam langsung: mode 'simulasi') sinkron berjalan; kontras bahwa penolakan tadi berasal dari status verifikasi
    await ownerQuery("update channel_connections set verification_status = 'terverifikasi', verification_mode = 'simulasi', verified_at = now() where channel_id = $1", [w.chA.id]);
    const ok = await syncTpl(a, w.chA.id);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(mock.templateListCalls()).toHaveLength(1);
    expect((await rows()).length).toBe(FIXTURE.total);
  });

  it("pemetaan diubah lewat API koneksi (saveConnection) mereset verifikasi → sinkron ditolak sampai diverifikasi ulang; menyimpan pemetaan yang SAMA tidak mereset", async () => {
    const w = await t6World();
    mock.templates.set(WABA, templatesFixture());
    const a = await w.login(w.adminA);
    const { client: mgr } = await grantedUser("Pengelola koneksi Admisi", [{ permission: "channel.view", channelIds: [w.chA.id] }, { permission: "channel.manage", channelIds: [w.chA.id] }]);
    const url = `/api/v1/channels/${w.chA.id}/connection`;
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);

    const same = await mgr.put(url, { wabaId: WABA, phoneNumberId: PHONE_ADM }); // pemetaan identik
    expect(same.status, JSON.stringify(same.body)).toBe(200);
    expect(same.body).toMatchObject({ verificationStatus: "terverifikasi", verificationMode: "simulasi" });
    expect((await syncTpl(a, w.chA.id)).status).toBe(200);

    const NEW_PHONE = "200000000000999"; // nomor lain pada WABA yang sama
    const put = await mgr.put(url, { wabaId: WABA, phoneNumberId: NEW_PHONE });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(put.body).toMatchObject({ verificationStatus: "belum_diperiksa", verificationMode: null, verifiedAt: null });
    const callsBefore = mock.templateListCalls().length;
    const blocked = await syncTpl(a, w.chA.id);
    expect([blocked.status, blocked.body.error.code]).toEqual([409, "KONEKSI_BELUM_TERVERIFIKASI"]);
    expect(mock.templateListCalls()).toHaveLength(callsBefore); // tidak ada panggilan baru

    // verifikasi ulang terhadap MockGraph (bukti SIMULASI, bukan Meta) → sinkron kembali berjalan
    mock.phones.set(NEW_PHONE, { display: "15550000001", name: "Contoh Bisnis" }); mock.wabas.set(WABA, [NEW_PHONE]); mock.subscribed.add(WABA);
    const v = await mgr.post(`${url}/verify`);
    expect(v.body, JSON.stringify(v.body)).toMatchObject({ verified: true, mode: "simulasi" });
    const again = await syncTpl(a, w.chA.id);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(mock.templateListCalls()).toHaveLength(callsBefore + 1);
  });

  it("WABA yang JUGA dipakai channel operasional → 403 WABA_OPERASIONAL; 0 panggilan ke mock dan 0 baris; WABA lain tetap dapat disinkronkan; setelah penanda operasional hilang → dapat", async () => {
    const w = await t6World();
    const auditBase = await templateAudit(); // audit_log append-only: tidak dikosongkan antar tes
    mock.templates.set(WABA, templatesFixture());
    mock.templates.set(WABA_LAIN, [metaTemplate("contoh_khusus_waba_lain", { components: C_SAPAAN })]);
    // channel operasional (production, bukan sampel — constraint channels_operational_rules) yang berbagi WABA dengan Admisi dunia uji
    const op = await makeChannel("Operasional berbagi WABA — uji", "Admisi", { environment: "production", isSample: false, isOperational: true }); // guard-operational:allow — uji penolakan: WABA channel operasional tidak boleh disentuh sebelum Tahap 9
    await connectChannel(op.id, WABA, "200000000000211");
    const chC = await makeChannel("Kemitraan — contoh", "Kemitraan");
    await connectChannel(chC.id, WABA_LAIN, "200000000000303");
    const { client: ops } = await scopedUser("Operator Admisi dan Kemitraan", ["channel.view", "template.view", "template.sync"], [w.chA.id, chC.id]);

    const r = await syncTpl(ops, w.chA.id);
    expect([r.status, r.body.error.code]).toEqual([403, "WABA_OPERASIONAL"]);
    expect(r.body.error.message).toMatch(/operasional/i);
    expect(mock.calls).toHaveLength(0);
    expect((await rows()).length).toBe(0);
    expect(await templateAudit()).toBe(auditBase);

    const other = await syncTpl(ops, chC.id); // WABA berbeda, tidak dipakai channel operasional
    expect(other.status, JSON.stringify(other.body)).toBe(200);
    expect(mock.templateListCalls().map((c) => c.path.split("/").at(-2))).toEqual([WABA_LAIN]);

    await ownerQuery("update channels set is_operational = false where id = $1", [op.id]);
    const freed = await syncTpl(ops, w.chA.id);
    expect(freed.status, JSON.stringify(freed.body)).toBe(200);
    expect(mock.templateListCalls().map((c) => c.path.split("/").at(-2))).toEqual([WABA_LAIN, WABA]);
  });
});

describe("@tahap-6 sinkron template: daftar template channel dibatasi 500 dan menandai terpotong", () => {
  const plant = (n: number, from = 1) => ownerQuery(
    `insert into whatsapp_templates(waba_id, name, language, category, status, parameter_format, components, param_spec, supported, last_synced_at)
     select $1::text, 'contoh_batas_' || lpad(g::text, 4, '0'), 'id', 'UTILITY', 'APPROVED', 'POSITIONAL', '[{"type":"BODY","text":"Isi CONTOH"}]'::jsonb, '{"header":0,"body":0}'::jsonb, true, now()
     from generate_series($2::int, $3::int) g`, [WABA, from, from + n - 1]);
  it("tepat 500 baris → truncated:false; 501 baris → truncated:true dengan 500 item pertama (urut nama); maxSyncAgeHours ikut dikirim", async () => {
    const w = await t6World();
    const a = await w.login(w.adminA);
    await plant(500);
    const at500 = (await channelTpl(a, w.chA.id)).body;
    expect(at500).toMatchObject({ configured: true, truncated: false, maxSyncAgeHours: 24 });
    expect(at500.items).toHaveLength(500);
    await plant(1, 501);
    const over = (await channelTpl(a, w.chA.id)).body;
    expect(over).toMatchObject({ configured: true, truncated: true, maxSyncAgeHours: 24 });
    expect(over.items).toHaveLength(500);
    expect(over.items.at(-1).name).toBe("contoh_batas_0500"); // baris ke-501 yang terpotong
    expect(typeof over.syncedAt).toBe("string");
  });
  it("channel tanpa koneksi: configured:false, tidak terpotong, maxSyncAgeHours tetap ada", async () => {
    const w = await t6World();
    const tanpa = await makeChannel("Tanpa koneksi — contoh", "Tanpa koneksi");
    const { client: c } = await scopedUser("Pelihat template tanpa koneksi", ["channel.view", "template.view"], [w.chA.id, tanpa.id]);
    expect((await channelTpl(c, tanpa.id)).body).toEqual({ configured: false, items: [], syncedAt: null, truncated: false, maxSyncAgeHours: 24 });
  });
});

describe("@tahap-6 sinkron template: audit hanya berisi hitungan; kunci per WABA (satu set baris per WABA)", () => {
  it("audit template.synced berisi hanya wabaId dan hitungan — tanpa nama template, teks komponen, atau token", async () => {
    const w = await t6World();
    mock.templates.set(WABA, templatesFixture());
    const r = await syncTpl(await w.login(w.adminA), w.chA.id);
    expect(r.status).toBe(200);
    const [s, ...rest] = await auditOf("template.synced", w.chA.id);
    expect(rest).toHaveLength(0);
    expect(s).toMatchObject({ result: "success", object_type: "channel", actor_label: w.adminA.email });
    const meta = s!.metadata as Record<string, unknown>;
    expect(Object.keys(meta).sort()).toEqual(["added", "approved", "changed", "invalid", "removed", "sendable", "supported", "total", "wabaId"]);
    expect(meta).toMatchObject({ wabaId: WABA, total: FIXTURE.total, approved: FIXTURE.approved, supported: FIXTURE.supported, sendable: FIXTURE.sendable, added: FIXTURE.total, changed: 0, removed: 0, invalid: 0 });
    const json = JSON.stringify(s);
    for (const t of templatesFixture()) expect(json, String(t.name)).not.toContain(String(t.name));
    for (const frag of ["Halo", "pendaftaran", "Terima kasih", "BODY", "FOOTER", "components"]) expect(json, frag).not.toContain(frag);
    expect(leaked([r.body, s])).toEqual([]);
    expect(await secretInAudit()).toBe(0);
    expect((await auditOf("template.sync_failed", w.chA.id))).toHaveLength(0);
  });

  it("dua channel berbagi satu WABA → SATU set baris (kunci per WABA); WABA lain → set terpisah yang tidak bocor ke channel berWABA berbeda", async () => {
    const w = await t6World();
    const chC = await makeChannel("Kemitraan — contoh", "Kemitraan");
    await connectChannel(chC.id, WABA_LAIN, "200000000000303");
    mock.templates.set(WABA, templatesFixture());
    mock.templates.set(WABA_LAIN, [metaTemplate("contoh_khusus_waba_lain", { components: C_SAPAAN })]);
    const { client: ops } = await scopedUser("Operator semua channel", ["channel.view", "template.view", "template.sync"], [w.chA.id, w.chB.id, chC.id]);

    const rA = await syncTpl(ops, w.chA.id);
    const rB = await syncTpl(ops, w.chB.id); // channel kedua dengan WABA yang sama
    const rC = await syncTpl(ops, chC.id);
    expect([rA.status, rB.status, rC.status]).toEqual([200, 200, 200]);
    expect(rA.body).toMatchObject({ wabaId: WABA, added: FIXTURE.total });
    expect(rB.body).toMatchObject({ wabaId: WABA, added: 0, total: FIXTURE.total }); // tidak menggandakan
    expect(rC.body).toMatchObject({ wabaId: WABA_LAIN, added: 1, total: 1 });
    expect((await q("select waba_id, count(*)::int n from whatsapp_templates group by waba_id order by waba_id")).map((x) => [x.waba_id, x.n])).toEqual([[WABA, FIXTURE.total], [WABA_LAIN, 1]]);
    // setiap sinkron memanggil WABA channel-nya sendiri
    expect(mock.templateListCalls().map((c) => c.path.split("/").at(-2))).toEqual([WABA, WABA, WABA_LAIN]);
    // daftar channel mengikuti WABA-nya
    expect(((await channelTpl(ops, w.chA.id)).body.items as unknown[]).length).toBe(FIXTURE.total);
    expect(((await channelTpl(ops, w.chB.id)).body.items as unknown[]).length).toBe(FIXTURE.total);
    expect(((await channelTpl(ops, chC.id)).body.items as { name: string }[]).map((i) => i.name)).toEqual(["contoh_khusus_waba_lain"]);
    // template WABA lain TIDAK muncul di pemilih percakapan channel ber-WABA berbeda
    await inbound({ text: "halo" });
    const conv = await convId(w.chA.id);
    const names = ((await listTpl(await w.login(w.adminA), conv)).body.items as { name: string }[]).map((i) => i.name);
    expect(names).not.toContain("contoh_khusus_waba_lain");
    expect(names.length).toBe(FIXTURE.sendable);
  });
});
