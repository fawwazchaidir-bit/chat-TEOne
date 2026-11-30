/**
 * @tahap-4 Kartu Program + JADWAL AKTIF: API, izin, impor, terbit, audit (migrasi 0010; ADR-0015). Data SINTETIS ("CONTOH"); tanpa AI, tanpa Meta, tanpa jaringan.
 * Semua kemampuan di balik flag `ai_agents` dan izin GLOBAL `programcard.manage` / `programcard.publish`.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { JADWAL_HEADER } from "@/modules/program-cards";
import { batchDbError } from "@/modules/program-cards/jadwal";
import { ownerQuery, resetDb } from "../helpers/db";
import { makeChannel, makeRole, makeUser, loginFull } from "../helpers/fixtures";
import { enableFlag } from "../helpers/inbox";

afterAll(closeDb);
beforeEach(resetDb);

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
type R = { status: number; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** audit_log append-only dan TIDAK dikosongkan antar-tes: baca hanya baris SESUDAH penanda ini. */
const auditMark = async () => (await q("select coalesce(max(id), 0)::int n from audit_log"))[0].n as number;
const auditSince = (mark: number, like: string) => q("select action, metadata, actor_user_id from audit_log where id > $1 and action like $2 order by id", [mark, like]);

async function world() {
  await enableFlag("ai_agents");
  const ch = await makeChannel("Admisi — contoh", "Admisi");
  const mk = async (name: string, grants: { permission: string; scopeAll?: boolean; channelIds?: string[] }[]) => {
    const role = await makeRole(`Peran ${name}`, grants);
    const user = await makeUser({ roleIds: [role.id], name });
    return loginFull(user);
  };
  return {
    ch,
    manage: await mk("Pengelola", [{ permission: "programcard.manage", scopeAll: true }]),
    publish: await mk("Penerbit", [{ permission: "programcard.publish", scopeAll: true }]),
    both: await mk("Keduanya", [{ permission: "programcard.manage", scopeAll: true }, { permission: "programcard.publish", scopeAll: true }]),
    scoped: await mk("Terbatas channel", [{ permission: "programcard.manage", channelIds: [ch.id] }, { permission: "programcard.publish", channelIds: [ch.id] }]),
    nobody: await mk("Tanpa izin", [{ permission: "channel.view", scopeAll: true }]),
  };
}

// ───────────── fixture sintetis ─────────────
const card = (o: { code?: string; codes?: string; tipe?: string; aturan?: string; versi?: string; extra?: string; review?: string } = {}) =>
  `# [KARTU PROGRAM] ${o.code ?? "CONTOH-A"} — Program Fiktif A\n\nKode program: ${o.codes ?? o.code ?? "CONTOH-A"} | Tipe: ${o.tipe ?? "TERJADWAL"} | Aturan harga: ${o.aturan ?? "LANGSUNG"}\n` +
  `Versi ${o.versi ?? "1.0"} | Diperbarui 29 Nov 2026 | Tinjau ulang ${o.review ?? "29 Mei 2027"} | Pemilik: Tim Uji\n\nKartu ini TIDAK memuat jadwal, harga, atau link.\n\n1. FAKTA\n- Fakta fiktif.\n${o.extra ?? ""}\n`;
const job2 = `# [KARTU JOB 2] CONTOH-B2B — Kartu B2B Fiktif\n\nVersi 2.0 | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2027 | Pemilik: Tim Uji\n\nKartu fiktif untuk kelompok.\n`;

const cols = JADWAL_HEADER.split(",");
type Row = Partial<Record<(typeof cols)[number], string>>;
const csvRow = (r: Row) => cols.map((c) => { const v = r[c] ?? ""; return /[",\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(",");
const base = (o: Row = {}): Row => ({
  KODE: "CONTOH-A", "Kode batch": "CONTOH-001", Program: "Program Fiktif A", Skema: "", Kota: "", Status: "Buka", "Cut-off": "2099-01-15 23:59 WIB", "Tanggal diklat": "20–21 Jan 2099",
  "Durasi & jam diklat": "2 hari · 08.00–16.00 WIB", "Tanggal uji kompetensi": "22 Jan 2099", "Lokasi uji": "CONTOH Lokasi", Metode: "Online via Zoom", Investasi: "Rp1.000.000", DP: "Rp500.000",
  Kuota: "20", "Link pendaftaran": "https://contoh.invalid/daftar", Flyer: "-", "Catatan internal": "Baris CONTOH", ...o,
});
const csv = (rows: Row[]) => [JADWAL_HEADER, ...rows.map(csvRow)].join("\n");

const importBatches = (c: { post: (p: string, b?: unknown) => Promise<R> }, text: string, o: { dryRun?: boolean; acceptPartial?: boolean } = {}) =>
  c.post("/api/v1/program-batch-imports", { text, dryRun: o.dryRun ?? false, ...(o.acceptPartial ? { acceptPartial: true } : {}) });
const importCard = (c: { post: (p: string, b?: unknown) => Promise<R> }, text: string, o: { dryRun?: boolean; fileName?: string } = {}) =>
  c.post("/api/v1/program-card-imports", { text, fileName: o.fileName ?? "kartu-contoh.md", dryRun: o.dryRun ?? false });

describe("@tahap-4 kartu & jadwal: flag dan izin (GLOBAL, dua izin terpisah)", () => {
  it("flag ai_agents mati → seluruh API 404 FEATURE_DISABLED, tanpa membocorkan data", async () => {
    const w = await world();
    await enableFlag("ai_agents", false);
    for (const p of ["/api/v1/program-cards", "/api/v1/program-batches"]) {
      const r = await w.both.get(p);
      expect(r.status, p).toBe(404);
      expect(r.body.error.code).toBe("FEATURE_DISABLED");
    }
    expect((await importBatches(w.both, csv([base()]))).status).toBe(404);
    expect((await importCard(w.both, card())).status).toBe(404);
    expect((await q("select count(*)::int n from program_batches"))[0].n).toBe(0);
  });

  it("tanpa izin atau izin hanya per channel (sumber ini GLOBAL) → 403 di semua endpoint", async () => {
    const w = await world();
    await importCard(w.both, card()); // ada data agar 403 bukan karena kosong
    const card1 = (await q("select id from program_cards"))[0].id as string;
    for (const who of [w.nobody, w.scoped]) {
      expect((await who.get("/api/v1/program-cards")).status).toBe(403);
      expect((await who.get(`/api/v1/program-cards/${card1}`)).status).toBe(403);
      expect((await who.get("/api/v1/program-batches")).status).toBe(403);
      expect((await importCard(who, card({ code: "CONTOH-Z" }))).status).toBe(403);
      expect((await importBatches(who, csv([base()]))).status).toBe(403);
      expect((await who.post(`/api/v1/program-cards/${card1}/publish`)).status).toBe(403);
      expect((await who.post("/api/v1/program-batch-publications", { ids: [card1] })).status).toBe(403);
    }
    expect((await q("select count(*)::int n from program_cards"))[0].n).toBe(1);
  });

  it("pengelola (manage) dapat melihat dan mengimpor tetapi TIDAK menerbitkan/mengarsipkan; penerbit (publish) dapat melihat dan menerbitkan tetapi TIDAK mengimpor", async () => {
    const w = await world();
    expect((await w.manage.get("/api/v1/program-cards")).status).toBe(200);
    expect((await w.publish.get("/api/v1/program-batches")).status).toBe(200);
    expect((await importCard(w.manage, card())).body.applied).toBe(true);
    expect((await importBatches(w.manage, csv([base()]))).body.applied).toBe(true);
    expect((await importCard(w.publish, card({ code: "CONTOH-Y" }))).status).toBe(403);
    expect((await importBatches(w.publish, csv([base({ "Kode batch": "CONTOH-002" })]))).status).toBe(403);
    const cid = (await q("select id from program_cards"))[0].id as string;
    const bid = (await q("select id from program_batches"))[0].id as string;
    expect((await w.manage.post(`/api/v1/program-cards/${cid}/publish`)).status).toBe(403);
    expect((await w.manage.post("/api/v1/program-batch-publications", { ids: [bid] })).status).toBe(403);
    expect((await w.manage.post(`/api/v1/program-batches/${bid}/archive`)).status).toBe(403);
    expect((await w.publish.post(`/api/v1/program-cards/${cid}/publish`)).status).toBe(200);
    expect((await w.publish.post("/api/v1/program-batch-publications", { ids: [bid] })).body.published).toBe(1);
  });
});

describe("@tahap-4 impor kartu .md: tanpa menebak, dry-run bawaan, idempoten, versi", () => {
  it("tanpa menyebut dryRun:false tidak ada yang ditulis (dry-run bawaan); laporan memuat rencana dan peringatan", async () => {
    const w = await world();
    const mark = await auditMark();
    const r = await w.manage.post("/api/v1/program-card-imports", { text: card(), fileName: "kartu-contoh.md" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, applied: false, action: "kartu_baru", card: { code: "CONTOH-A", programType: "TERJADWAL", priceRule: "LANGSUNG", codes: ["CONTOH-A"], sourceVersion: "1.0", reviewDueOn: "2027-05-29" } });
    expect((await q("select count(*)::int n from program_cards"))[0].n).toBe(0);
    expect(await auditSince(mark, "programcard.%")).toHaveLength(0);
  });

  it("terapkan: kartu draft + KODE + versi 1 berisi teks sumber; audit tanpa isi kartu; impor ulang identik setelah terbit = tidak_berubah; teks berubah = versi baru; draft ada = draft diperbarui", async () => {
    const w = await world();
    const mark = await auditMark();
    const r1 = await importCard(w.both, card({ extra: "- RAHASIA-ISI-KARTU\n" }));
    expect(r1.body).toMatchObject({ ok: true, applied: true, action: "kartu_baru", versionNo: 1 });
    const v1 = (await q("select v.status, v.version_no, v.program_type, v.price_rule, v.source_version, v.source_name, v.source_text, c.status cs, c.is_sample from program_card_versions v join program_cards c on c.id = v.program_card_id"))[0];
    expect(v1).toMatchObject({ status: "draft", version_no: 1, program_type: "TERJADWAL", price_rule: "LANGSUNG", source_version: "1.0", source_name: "kartu-contoh.md", cs: "draft", is_sample: true });
    expect(v1.source_text).toContain("RAHASIA-ISI-KARTU");
    expect((await q("select kode from program_card_codes")).map((x) => x.kode)).toEqual(["CONTOH-A"]);
    const audit = await auditSince(mark, "programcard.imported");
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0]!.metadata)).not.toContain("RAHASIA-ISI-KARTU");
    const cid = (await q("select id from program_cards"))[0].id as string;
    // draft sudah ada → diperbarui (nomor versi tetap)
    expect((await importCard(w.both, card({ versi: "1.1", extra: "- RAHASIA-ISI-KARTU\n" }))).body).toMatchObject({ action: "draft_diperbarui", versionNo: 1 });
    expect((await q("select count(*)::int n from program_card_versions"))[0].n).toBe(1);
    expect((await w.both.post(`/api/v1/program-cards/${cid}/publish`)).status).toBe(200);
    // identik setelah terbit → tidak berubah, tanpa draft baru
    expect((await importCard(w.both, card({ versi: "1.1", extra: "- RAHASIA-ISI-KARTU\n" }))).body).toMatchObject({ applied: true, action: "tidak_berubah" });
    expect((await q("select count(*)::int n from program_card_versions"))[0].n).toBe(1);
    // berubah → versi 2 (draft), versi 1 tetap terbit dan tidak berubah
    expect((await importCard(w.both, card({ versi: "1.2" }))).body).toMatchObject({ action: "versi_baru", versionNo: 2 });
    expect((await q("select version_no, status from program_card_versions order by version_no"))).toEqual([{ version_no: 1, status: "terbit" }, { version_no: 2, status: "draft" }]);
  });

  it("kartu tidak sah DITOLAK dengan alasan (tanpa menebak) dan tidak menulis apa pun", async () => {
    const w = await world();
    const bad: [string, string][] = [
      ["kosong", ""],
      ["tanpa judul kartu", "Halo ini bukan kartu\nKode program: X1 | Tipe: TERJADWAL | Aturan harga: LANGSUNG"],
      ["tipe tak dikenal", card({ tipe: "REGULER" })],
      ["aturan harga tak dikenal", card({ aturan: "GRATIS" })],
      ["kode tidak sah", card({ code: "A", codes: "A" })],
      ["tanpa Kode program", "# [KARTU PROGRAM] CONTOH-Q — Fiktif\n\nTipe: TERJADWAL | Aturan harga: LANGSUNG\n"],
      ["terlalu besar", card({ extra: "x".repeat(300_001) })],
    ];
    for (const [name, text] of bad) {
      const r = await importCard(w.both, text, { dryRun: name === "terlalu besar" });
      expect([200, 400, 413], name).toContain(r.status);
      if (r.status === 200) expect(r.body, name).toMatchObject({ ok: false, applied: false });
    }
    expect((await q("select count(*)::int n from program_cards"))[0].n).toBe(0);
  });

  it("kartu multi-KODE (satu kartu melayani beberapa KODE jadwal) dan kartu Job 2 (tanpa KODE/aturan harga) diimpor; satu KODE hanya milik satu kartu", async () => {
    const w = await world();
    const tot = card({ code: "CONTOH-TOT", codes: "CONTOHL3 (Level 3, Instruktur Junior), CONTOHL4 (Level 4, Instruktur)", aturan: "GERBANG SYARAT" });
    const r = await importCard(w.both, tot);
    expect(r.body.card.codes).toEqual(["CONTOHL3", "CONTOHL4"]);
    expect(r.body.card.priceRule).toBe("GERBANG_SYARAT");
    expect((await q("select kode from program_card_codes order by kode")).map((x) => x.kode)).toEqual(["CONTOHL3", "CONTOHL4"]);
    // kartu lain mengklaim KODE yang sama → konflik; apply tidak menulis
    const dup = await importCard(w.both, card({ code: "CONTOH-LAIN", codes: "CONTOHL4" }));
    expect(dup.body).toMatchObject({ ok: true, applied: false });
    expect(dup.body.conflicts.join(" ")).toContain("CONTOHL4");
    expect((await q("select count(*)::int n from program_cards"))[0].n).toBe(1);
    // Job 2
    const j = await importCard(w.both, job2);
    expect(j.body).toMatchObject({ applied: true, card: { code: "CONTOH-B2B", programType: "JOB_B2B", priceRule: null, codes: [] } });
  });

  it("peringatan: tinjau ulang lewat, sel [ISI], harga/tanggal pada kartu (D-25), janji waktu (J8-11), kerangka", async () => {
    const w = await world();
    const r = await importCard(w.both, card({ review: "1 Jan 2020", extra: "- Biaya Rp1.500.000 pada 5 Desember 2026.\n- Eskalasi maksimal 2 jam kerja.\n- Skema [ISI]\n" }), { dryRun: true });
    const joined = (r.body.warnings as string[]).join(" | ");
    expect(joined).toContain("sudah lewat");
    expect(joined).toContain("[ISI]");
    expect(joined).toContain("D-25");
    expect(joined).toContain("janji waktu");
  });
});

describe("@tahap-4 kartu: draft → terbit → arsip", () => {
  it("terbit memerlukan kelengkapan; versi lama menjadi 'diganti'; mengubah kartu terbit membuat DRAFT baru (versi terbit tidak pernah diubah)", async () => {
    const w = await world();
    // kartu manual tidak lengkap (tanpa aturan harga dan tanpa isi) → tidak dapat terbit
    const c = await w.manage.post("/api/v1/program-cards", { code: "CONTOH-M", name: "Kartu Manual Fiktif", programType: "TERJADWAL", priceRule: null });
    expect(c.status).toBe(201);
    const bad = await w.publish.post(`/api/v1/program-cards/${c.body.id}/publish`);
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("BELUM_LENGKAP");
    expect(JSON.stringify(bad.body.error.details)).toContain("Aturan harga belum dipilih");
    expect((await w.manage.patch(`/api/v1/program-cards/${c.body.id}`, { priceRule: "TANPA_HARGA", sourceText: "Isi kartu fiktif." })).status).toBe(200);
    expect((await w.publish.post(`/api/v1/program-cards/${c.body.id}/publish`)).status).toBe(200);
    expect((await q("select status from program_cards"))[0].status).toBe("aktif");
    // ubah kartu terbit → draft baru (v2) dari salinan; v1 tetap terbit & tak berubah
    expect((await w.manage.patch(`/api/v1/program-cards/${c.body.id}`, { sourceText: "Isi kartu fiktif, diubah." })).body.draftVersionNo).toBe(2);
    expect((await q("select version_no, status, source_text from program_card_versions order by version_no"))).toEqual([
      { version_no: 1, status: "terbit", source_text: "Isi kartu fiktif." }, { version_no: 2, status: "draft", source_text: "Isi kartu fiktif, diubah." },
    ]);
    expect((await w.publish.post(`/api/v1/program-cards/${c.body.id}/publish`)).body.versionNo).toBe(2);
    expect((await q("select version_no, status from program_card_versions order by version_no"))).toEqual([{ version_no: 1, status: "diganti" }, { version_no: 2, status: "terbit" }]);
    const detail = (await w.both.get(`/api/v1/program-cards/${c.body.id}`)).body;
    expect(detail.published.versionNo).toBe(2);
    expect(detail.draft).toBeNull();
    expect(detail.history).toHaveLength(2);
    // tanpa draft → terbit ulang ditolak
    expect((await w.publish.post(`/api/v1/program-cards/${c.body.id}/publish`)).body.error.code).toBe("TANPA_DRAFT");
  });

  it("arsip: kartu diarsipkan tidak dapat diubah, diterbitkan, atau menerima impor; semua tindakan teraudit", async () => {
    const w = await world();
    const mark = await auditMark();
    await importCard(w.both, card());
    const cid = (await q("select id from program_cards"))[0].id as string;
    expect((await w.both.post(`/api/v1/program-cards/${cid}/archive`)).body).toMatchObject({ changed: true });
    expect((await w.both.post(`/api/v1/program-cards/${cid}/archive`)).body).toMatchObject({ changed: false });
    expect((await w.both.patch(`/api/v1/program-cards/${cid}`, { name: "x" })).body.error.code).toBe("KARTU_DIARSIPKAN");
    expect((await w.both.post(`/api/v1/program-cards/${cid}/publish`)).body.error.code).toBe("KARTU_DIARSIPKAN");
    expect((await importCard(w.both, card({ versi: "9.9" }))).body).toMatchObject({ applied: false });
    expect((await auditSince(mark, "programcard.%")).map((x) => x.action)).toEqual(["programcard.imported", "programcard.archived"]);
  });

  it("daftar kartu: peringatan tinjau ulang lewat, hitungan sel [ISI], dan jumlah baris jadwal per KODE", async () => {
    const w = await world();
    await importCard(w.both, card({ review: "1 Jan 2020", extra: "- [ISI]\n- [ISI]\n" }));
    await importBatches(w.both, csv([base(), base({ "Kode batch": "CONTOH-002" }), base({ KODE: "LAIN-X", "Kode batch": "L-1" })]));
    const items = (await w.both.get("/api/v1/program-cards")).body.items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ code: "CONTOH-A", reviewOverdue: true, placeholderCount: 2, draftVersionNo: 1, publishedVersionNo: null, codes: ["CONTOH-A"], batches: { total: 2, terbit: 0 } });
  });
});

describe("@tahap-4 impor CSV JADWAL AKTIF: laporan per baris, tanpa menebak, idempoten", () => {
  it("dry-run (bawaan) tidak menulis; laporan per baris dengan alasan; pemisah titik koma dan tab dikenali; sel [ISI]/kosong/'-' → NULL", async () => {
    const w = await world();
    const text = csv([base({ Kuota: "[ISI]", DP: "-", Metode: "" }), base({ "Kode batch": "CONTOH-002", "Cut-off": "15/01/2099 23:59" }), base({ "Kode batch": "CONTOH-003", Status: "Dibuka" }),
      base({ "Kode batch": "CONTOH-004", "Link pendaftaran": "https://contoh.invalid/" }), base({ "Kode batch": "CONTOH-005", "Link pendaftaran": "http://contoh.invalid/daftar" })]);
    const r = await w.manage.post("/api/v1/program-batch-imports", { text });
    expect(r.body).toMatchObject({ ok: true, applied: false, counts: { diterima: 1, ditolak: 4, baru: 1 } });
    expect(r.body.rows.map((x: { outcome: string }) => x.outcome)).toEqual(["diterima", "ditolak", "ditolak", "ditolak", "ditolak"]);
    expect(r.body.rows[1].reasons.join(" ")).toContain("Cut-off");
    expect(r.body.rows[2].reasons.join(" ")).toContain("Status");
    expect(r.body.rows[3].reasons.join(" ")).toContain("halaman utama");
    expect(r.body.rows[4].reasons.join(" ")).toContain("https");
    expect(r.body.rows[0].line).toBe(2);
    expect((await q("select count(*)::int n from program_batches"))[0].n).toBe(0);
    // titik koma (Excel lokal) dan tab (tempel dari spreadsheet)
    const one = [base({ "Kode batch": "CONTOH-010", Kuota: "[ISI]", DP: "-", Metode: "" })];
    for (const [delim, name] of [[";", ";"], ["\t", "\t"]] as const) {
      const alt = [cols.join(delim), ...one.map((r) => cols.map((c) => (r[c] ?? "")).join(delim))].join("\n");
      const ar = await w.manage.post("/api/v1/program-batch-imports", { text: alt, dryRun: false });
      expect(ar.body, JSON.stringify(name)).toMatchObject({ ok: true, applied: true, delimiter: delim });
      await q("delete from program_batches");
    }
    await importBatches(w.manage, csv(one));
    expect((await q("select quota_text, dp_text, method, flyer_ref, is_sample from program_batches"))[0]).toEqual({ quota_text: null, dp_text: null, method: null, flyer_ref: null, is_sample: true });
  });

  it("judul kolom harus persis; berkas kosong/terlalu besar ditolak seluruhnya; sel bertanda kutip boleh memuat koma dan kutip", async () => {
    const w = await world();
    for (const text of ["", "KODE,Program\nX1,Y", JADWAL_HEADER.replace("Kode batch", "Kode Batch")]) {
      const r = await w.manage.post("/api/v1/program-batch-imports", { text: text || " ", dryRun: false });
      expect(r.body, text).toMatchObject({ ok: false, applied: false });
    }
    const quoted = csv([base({ Investasi: "Rp1.000.000, termasuk \"modul\"" })]);
    expect((await importBatches(w.manage, quoted)).body.applied).toBe(true);
    expect((await q("select price_text from program_batches"))[0].price_text).toBe('Rp1.000.000, termasuk "modul"');
    expect((await w.manage.post("/api/v1/program-batch-imports", { text: "x".repeat(1_000_001), dryRun: true })).status).toBe(400);
  });

  it("satu baris ditolak → tidak ada yang diterapkan, kecuali pengelola secara eksplisit menerapkan baris yang diterima saja (acceptPartial)", async () => {
    const w = await world();
    const text = csv([base(), base({ "Kode batch": "CONTOH-002", Status: "???" })]);
    const strict = await importBatches(w.manage, text);
    expect(strict.body).toMatchObject({ ok: true, applied: false, counts: { diterima: 1, ditolak: 1 } });
    expect(strict.body.message).toContain("1 baris ditolak");
    expect((await q("select count(*)::int n from program_batches"))[0].n).toBe(0);
    const partial = await importBatches(w.manage, text, { acceptPartial: true });
    expect(partial.body).toMatchObject({ applied: true, counts: { baru: 1, ditolak: 1 } });
    expect((await q("select batch_code, publish_status, version from program_batches"))).toEqual([{ batch_code: "CONTOH-001", publish_status: "draft", version: 1 }]);
    // duplikat dalam berkas yang sama ditolak (baris kedua)
    const dup = await w.manage.post("/api/v1/program-batch-imports", { text: csv([base({ "Kode batch": "CONTOH-777" }), base({ "Kode batch": "contoh-777" })]), dryRun: true });
    expect(dup.body.rows[1]).toMatchObject({ outcome: "ditolak" });
    expect(dup.body.rows[1].reasons.join(" ")).toContain("Duplikat");
  });

  it("idempoten: impor ulang yang sama = tidak_berubah (versi tidak naik); perubahan pada draft = diperbarui (+1); CHEF multi-kota × skema = baris terpisah", async () => {
    const w = await world();
    const rows = [base({ KODE: "CONTOH-CHEF", "Kode batch": "CH-01", Skema: "Demi Chef", Kota: "Jakarta" }), base({ KODE: "CONTOH-CHEF", "Kode batch": "CH-01", Skema: "Demi Chef", Kota: "Yogyakarta" }), base({ KODE: "CONTOH-CHEF", "Kode batch": "CH-01", Skema: "Chef de Partie", Kota: "Jakarta" })];
    expect((await importBatches(w.both, csv(rows))).body.counts).toMatchObject({ baru: 3 });
    const again = await importBatches(w.both, csv(rows));
    expect(again.body.counts).toMatchObject({ baru: 0, tidak_berubah: 3, diperbarui: 0 });
    expect((await q("select version from program_batches")).every((x) => x.version === 1)).toBe(true);
    const changed = await importBatches(w.both, csv([{ ...rows[0]!, Investasi: "Rp2.500.000" }, rows[1]!, rows[2]!]));
    expect(changed.body.counts).toMatchObject({ diperbarui: 1, tidak_berubah: 2 });
    expect((await q("select price_text, version from program_batches where kota = 'Jakarta' and skema = 'Demi Chef'"))[0]).toEqual({ price_text: "Rp2.500.000", version: 2 });
    expect((await q("select count(*)::int n from program_batches"))[0].n).toBe(3);
  });

  it("audit impor: hitungan saja, tanpa isi sel", async () => {
    const w = await world();
    const mark = await auditMark();
    await importBatches(w.both, csv([base({ Investasi: "Rp7.777.777" })]));
    const a = await auditSince(mark, "programbatch.imported");
    expect(a).toHaveLength(1);
    expect(JSON.stringify(a[0]!.metadata)).not.toContain("7.777.777");
    expect(a[0]!.metadata).toMatchObject({ rows: 1, diterima: 1, baru: 1 });
    expect(a[0]!.actor_user_id).toBeTruthy();
  });
});

describe("@tahap-4 JADWAL AKTIF: terbit/draft — data penawaran pada baris TERBIT tidak berubah diam-diam", () => {
  const publishAll = async (c: { post: (p: string, b?: unknown) => Promise<R> }) => { const ids = (await q("select id from program_batches where publish_status = 'draft'")).map((x) => x.id); return c.post("/api/v1/program-batch-publications", { ids }); };

  it("terbitkan baris draft; yang bukan draft dilewati dengan alasan; audit mencatat jumlah dan KODE", async () => {
    const w = await world();
    const mark = await auditMark();
    await importBatches(w.both, csv([base(), base({ "Kode batch": "CONTOH-002" })]));
    const r = await publishAll(w.publish);
    expect(r.body).toMatchObject({ published: 2, skipped: [] });
    const again = await w.publish.post("/api/v1/program-batch-publications", { ids: (await q("select id from program_batches")).map((x) => x.id) });
    expect(again.body.published).toBe(0);
    expect(again.body.skipped).toHaveLength(2);
    expect((await q("select publish_status, published_by is not null as pb, version from program_batches order by batch_code"))).toEqual([{ publish_status: "terbit", pb: true, version: 2 }, { publish_status: "terbit", pb: true, version: 2 }]);
    expect((await auditSince(mark, "programbatch.published"))[0]!.metadata).toMatchObject({ jumlah: 2, kode: ["CONTOH-A"] });
  });

  it("impor/ubah data penawaran pada baris terbit → KEMBALI KE DRAFT (tidak ditawarkan) dan harus diterbitkan ulang; hanya menutup tetap terbit; membuka kembali → draft", async () => {
    const w = await world();
    await importBatches(w.both, csv([base()]));
    await publishAll(w.both);
    const id = (await q("select id from program_batches"))[0].id as string;
    // 1) menutup (Tutup) tetap terbit
    const close = await w.manage.patch(`/api/v1/program-batches/${id}`, { expectedVersion: 2, manualStatus: "Penuh" });
    expect(close.body).toMatchObject({ publishStatus: "terbit", kembaliKeDraft: false, version: 3 });
    // 2) membuka kembali → draft
    const reopen = await w.manage.patch(`/api/v1/program-batches/${id}`, { expectedVersion: 3, manualStatus: "Buka" });
    expect(reopen.body).toMatchObject({ publishStatus: "draft", kembaliKeDraft: true });
    expect((await q("select publish_status, published_by, published_at from program_batches"))[0]).toEqual({ publish_status: "draft", published_by: null, published_at: null });
    await publishAll(w.both);
    // 3) impor dengan harga berubah → draft; impor dengan hanya catatan internal berubah → tetap terbit
    const priced = await importBatches(w.both, csv([base({ Investasi: "Rp9.999.000" })]));
    expect(priced.body.counts).toMatchObject({ kembali_ke_draft: 1 });
    expect((await q("select publish_status, price_text from program_batches"))[0]).toEqual({ publish_status: "draft", price_text: "Rp9.999.000" });
    await publishAll(w.both);
    const note = await importBatches(w.both, csv([base({ Investasi: "Rp9.999.000", "Catatan internal": "Catatan baru" })]));
    expect(note.body.counts).toMatchObject({ diperbarui: 1, kembali_ke_draft: 0 });
    expect((await q("select publish_status, internal_note from program_batches"))[0]).toEqual({ publish_status: "terbit", internal_note: "Catatan baru" });
  });

  it("penjaga database TE023 menahan jalur MANA PUN yang mengubah data penawaran baris terbit atau membuka kembali baris tutup", async () => {
    const w = await world();
    await importBatches(w.both, csv([base()]));
    await publishAll(w.both);
    const code = async (sql: string) => { try { await ownerQuery(sql); return null; } catch (e) { return (e as { code?: string }).code ?? "?"; } };
    expect(await code("update program_batches set price_text = 'Rp1', version = version + 1")).toBe("TE023");
    expect(await code("update program_batches set cutoff_at = cutoff_at + interval '1 day', version = version + 1")).toBe("TE023");
    expect(await code("update program_batches set registration_url = 'https://lain.invalid/x', version = version + 1")).toBe("TE023");
    expect(await code("update program_batches set manual_status = 'tutup', version = version + 1")).toBeNull(); // menutup boleh
    expect(await code("update program_batches set manual_status = 'buka', version = version + 1")).toBe("TE023"); // membuka kembali tidak boleh
    expect(await code("update program_batches set internal_note = 'x', flyer_ref = 'y', version = version + 1")).toBeNull();
    expect(await code("update program_batches set publish_status = 'diarsipkan', version = version + 1")).toBeNull(); // arsip boleh
  });

  it("ubah satu baris: konflik versi → 409 dengan versi terbaru; kunci identitas ganda → 409; cut-off '-' mengosongkan; format salah → 400", async () => {
    const w = await world();
    await importBatches(w.manage, csv([base(), base({ "Kode batch": "CONTOH-002" })]));
    const [a, b] = (await q("select id, batch_code from program_batches order by batch_code")) as { id: string; batch_code: string }[];
    const stale = await w.manage.patch(`/api/v1/program-batches/${a!.id}`, { expectedVersion: 5, priceText: "Rp1" });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("VERSION_CONFLICT");
    expect(stale.body.error.details).toMatchObject({ currentVersion: 1 });
    expect((await w.manage.patch(`/api/v1/program-batches/${b!.id}`, { expectedVersion: 1, batchCode: "CONTOH-001" })).body.error.code).toBe("BARIS_SUDAH_ADA");
    expect((await w.manage.patch(`/api/v1/program-batches/${a!.id}`, { expectedVersion: 1, cutoff: "-" })).body).toMatchObject({ version: 2 });
    expect((await q("select cutoff_at from program_batches where id = $1", [a!.id]))[0].cutoff_at).toBeNull();
    expect((await w.manage.patch(`/api/v1/program-batches/${a!.id}`, { expectedVersion: 2, cutoff: "besok sore" })).status).toBe(400);
    expect((await w.manage.patch(`/api/v1/program-batches/${a!.id}`, { expectedVersion: 2, registrationUrl: "http://x.invalid/a" })).status).toBe(400);
    expect((await w.manage.patch(`/api/v1/program-batches/${a!.id}`, { expectedVersion: 2, kode: "LAIN" })).status).toBe(400); // KODE tidak dapat diubah (skema ketat)
    expect((await w.manage.patch(`/api/v1/program-batches/${a!.id}`, { expectedVersion: 2 })).status).toBe(400); // tanpa perubahan
  });

  it("arsip hanya untuk baris terbit; hapus hanya untuk draft; baris arsip tidak dapat diubah; semuanya teraudit", async () => {
    const w = await world();
    const mark = await auditMark();
    await importBatches(w.both, csv([base(), base({ "Kode batch": "CONTOH-002" })]));
    const [d, t] = (await q("select id from program_batches order by batch_code")) as { id: string }[];
    expect((await w.both.post("/api/v1/program-batch-publications", { ids: [t!.id] })).body.published).toBe(1);
    expect((await w.both.post(`/api/v1/program-batches/${d!.id}/archive`)).body.error.code).toBe("BARIS_DRAFT"); // draft tidak diarsipkan
    expect((await w.both.delete(`/api/v1/program-batches/${t!.id}`)).body.error.code).toBe("BARIS_BUKAN_DRAFT");
    expect((await w.both.delete(`/api/v1/program-batches/${d!.id}`)).status).toBe(200);
    expect((await w.both.post(`/api/v1/program-batches/${t!.id}/archive`)).body).toMatchObject({ changed: true });
    expect((await w.both.patch(`/api/v1/program-batches/${t!.id}`, { expectedVersion: 3, priceText: "Rp1" })).body.error.code).toBe("BARIS_DIARSIPKAN");
    const actions = (await auditSince(mark, "programbatch.%")).map((x) => x.action);
    expect(actions).toEqual(["programbatch.imported", "programbatch.published", "programbatch.deleted", "programbatch.archived"]);
  });

  it("daftar baris: status efektif dihitung kode (cut-off lewat → tidak ditawarkan), draft/CONTOH tidak 'offerable' di production-semantik, KODE tanpa kartu ditandai", async () => {
    const w = await world();
    await importBatches(w.both, csv([base(), base({ "Kode batch": "CONTOH-LAMA", "Cut-off": "2020-01-15 23:59 WIB" }), base({ KODE: "TANPA-KARTU", "Kode batch": "T-1" }), base({ "Kode batch": "CONTOH-KURANG", Investasi: "-", "Link pendaftaran": "" })]));
    await importCard(w.both, card());
    const ids = (await q("select id from program_batches where batch_code in ('CONTOH-001','CONTOH-LAMA','T-1')")).map((x) => x.id);
    await w.both.post("/api/v1/program-batch-publications", { ids });
    const items = (await w.both.get("/api/v1/program-batches")).body.items as { batchCode: string; statusEfektif: string; offerable: boolean; publishStatus: string; kodeTanpaKartu: boolean; kelengkapan: string[]; cutoffWib: string | null }[];
    const by = Object.fromEntries(items.map((i) => [i.batchCode, i]));
    expect(by["CONTOH-001"]).toMatchObject({ statusEfektif: "terbuka", publishStatus: "terbit", kodeTanpaKartu: false, cutoffWib: "2099-01-15 23:59 WIB" });
    expect(by["CONTOH-LAMA"]).toMatchObject({ statusEfektif: "cutoff_lewat", offerable: false, publishStatus: "terbit" });
    expect(by["T-1"]).toMatchObject({ kodeTanpaKartu: true });
    expect(by["CONTOH-KURANG"]).toMatchObject({ publishStatus: "draft", offerable: false });
    expect(by["CONTOH-KURANG"]!.kelengkapan).toEqual(["investasi", "link pendaftaran"]);
    const filtered = (await w.both.get("/api/v1/program-batches?kode=contoh-a&publish=draft")).body.items as { batchCode: string }[];
    expect(filtered.map((i) => i.batchCode)).toEqual(["CONTOH-KURANG"]);
  });
});

describe("@tahap-4 audit B-1: mengubah KOTA / SKEMA / KODE BATCH pada baris TERBIT → kembali ke draft (bukan HTTP 500)", () => {
  const publishAll = async (c: { post: (p: string, b?: unknown) => Promise<R> }) => { const ids = (await q("select id from program_batches where publish_status = 'draft'")).map((x) => x.id); return c.post("/api/v1/program-batch-publications", { ids }); };
  const fields: [string, string, string, string][] = [["kota", "Kota", "Bandung", "city"], ["skema", "Skema", "Skema Baru", "skema"], ["batchCode", "Kode batch", "CONTOH-777", "batch_code"]];

  for (const [field, , value, column] of fields) {
    it(`PATCH ${field} pada baris terbit → 200, kembaliKeDraft true, nilai berubah, versi naik 1, tidak ditawarkan sampai terbit ulang`, async () => {
      const w = await world();
      await importBatches(w.both, csv([base({ Kota: "Jakarta", Skema: "Skema Lama" })]));
      await publishAll(w.both);
      const row = (await q("select id, version from program_batches"))[0];
      const r = await w.manage.patch(`/api/v1/program-batches/${row.id}`, { expectedVersion: row.version, [field]: value });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body).toMatchObject({ publishStatus: "draft", kembaliKeDraft: true, version: row.version + 1 });
      const after = (await q(`select publish_status, published_by, published_at, ${column === "city" ? "kota" : column} as v from program_batches`))[0];
      expect(after).toEqual({ publish_status: "draft", published_by: null, published_at: null, v: value });
      const item = (await w.manage.get("/api/v1/program-batches")).body.items.find((i: { id: string }) => i.id === row.id);
      expect(item).toMatchObject({ publishStatus: "draft", offerable: false });
      expect((await publishAll(w.both)).body.published).toBe(1); // dapat diterbitkan ulang
    });
  }

  it("ketiga bidang itu pada baris DRAFT tetap diubah biasa (tanpa 'kembali ke draft'); nilai yang sama = tidak ada perubahan penawaran", async () => {
    const w = await world();
    await importBatches(w.both, csv([base({ Kota: "Jakarta" })]));
    const row = (await q("select id, version from program_batches"))[0];
    const r = await w.manage.patch(`/api/v1/program-batches/${row.id}`, { expectedVersion: row.version, kota: "Bandung" });
    expect(r.body).toMatchObject({ publishStatus: "draft", kembaliKeDraft: false });
    await publishAll(w.both);
    const row2 = (await q("select id, version from program_batches"))[0];
    const same = await w.manage.patch(`/api/v1/program-batches/${row2.id}`, { expectedVersion: row2.version, kota: "Bandung", internalNote: "catatan baru" });
    expect(same.body).toMatchObject({ publishStatus: "terbit", kembaliKeDraft: false }); // kota sama; catatan internal bukan data penawaran
  });

  it("identitas baris bentrok dengan baris lain → 409 BARIS_SUDAH_ADA (bukan 500)", async () => {
    const w = await world();
    await importBatches(w.both, csv([base({ Kota: "Jakarta" }), base({ Kota: "Bandung" })]));
    await publishAll(w.both);
    const rows = await q("select id, version, kota from program_batches order by kota");
    const r = await w.manage.patch(`/api/v1/program-batches/${rows[0].id}`, { expectedVersion: rows[0].version, kota: "Jakarta" });
    expect([r.status, r.body.error.code]).toEqual([409, "BARIS_SUDAH_ADA"]);
  });

  it("penjaga DB TE020–TE023 dipetakan ke 409 yang jelas (lapisan kedua), galat lain tidak ikut dipetakan", () => {
    const e = (code: string) => Object.assign(new Error("x"), { code });
    const code = (c: string) => batchDbError(e(c));
    expect([code("TE020")?.status, code("TE020")?.code]).toEqual([409, "VERSION_CONFLICT"]);
    expect([code("TE021")?.status, code("TE021")?.code]).toEqual([409, "KODE_TIDAK_DAPAT_DIUBAH"]);
    expect([code("TE022")?.status, code("TE022")?.code]).toEqual([409, "BARIS_BUKAN_DRAFT"]);
    expect([code("TE023")?.status, code("TE023")?.code]).toEqual([409, "BARIS_TERBIT_TERKUNCI"]);
    expect(batchDbError(e("23505"))).toBeNull();
    expect(batchDbError(e("TE010"))).toBeNull(); // penjaga versi agent/kartu bukan urusan batch
    expect(batchDbError(new Error("bukan galat DB"))).toBeNull();
    expect(batchDbError(Object.assign(new Error("dibungkus"), { cause: { code: "TE023" } }))?.code).toBe("BARIS_TERBIT_TERKUNCI"); // drizzle membungkus galat driver
  });
});

describe("@tahap-4 baris CONTOH tidak pernah diterbitkan atau ditawarkan di production", () => {
  const prev = process.env.APP_ENV;
  afterEach(() => { process.env.APP_ENV = prev; resetEnvCacheForTests(); });
  /** Di production nama cookie sesi berawalan __Host- (isSecureCookies); klien uji yang sudah login disesuaikan agar sesinya tetap terbaca. */
  const asProduction = (...clients: { cookie: string | null }[]) => {
    process.env.APP_ENV = "production"; resetEnvCacheForTests();
    for (const c of clients) c.cookie = c.cookie?.replace(/^teone_session=/, "__Host-teone_session=") ?? null;
  };

  it("di production: penerbitan baris CONTOH dilewati dengan alasan; baris CONTOH yang sudah terbit tidak 'offerable'; baris nyata tetap bisa", async () => {
    const w = await world();
    await importBatches(w.both, csv([base({ "Kode batch": "CONTOH-LAMA" }), base({ KODE: "NYATA-X", "Kode batch": "N-1", Program: "Program Nyata Fiktif" })]));
    const [sampleId, realId] = (await q("select id from program_batches order by is_sample desc")).map((x) => x.id as string);
    // di lingkungan non-production keduanya dapat terbit; di production hanya yang nyata yang ditawarkan
    expect((await w.both.post("/api/v1/program-batch-publications", { ids: [sampleId] })).body.published).toBe(1);
    asProduction(w.both);
    const items = (await w.both.get("/api/v1/program-batches")).body.items as { id: string; offerable: boolean; isSample: boolean; publishStatus: string }[];
    expect(items.find((i) => i.id === sampleId)).toMatchObject({ isSample: true, publishStatus: "terbit", offerable: false });
    const r = await w.both.post("/api/v1/program-batch-publications", { ids: [realId, sampleId] });
    expect(r.body.published).toBe(1);
    await importBatches(w.both, csv([base({ "Kode batch": "CONTOH-BARU" })]));
    const newId = (await q("select id from program_batches where batch_code = 'CONTOH-BARU'"))[0].id as string;
    const blocked = await w.both.post("/api/v1/program-batch-publications", { ids: [newId] });
    expect(blocked.body.published).toBe(0);
    expect(blocked.body.skipped[0].reason).toContain("production");
    expect((await q("select publish_status from program_batches where id = $1", [newId]))[0].publish_status).toBe("draft");
    expect((await w.both.get("/api/v1/program-batches")).body.items.find((i: { id: string }) => i.id === realId)).toMatchObject({ offerable: true });
  });
});
