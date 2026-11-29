/**
 * @tahap-4 JADWAL AKTIF per batch (migrasi 0009; G4-A01, J8-05; D-25, D-27): batas integritas di DATABASE dan pembacaan lewat peran aplikasi.
 * Data SINTETIS ("CONTOH"); tanpa data pelanggan, tanpa nomor, tanpa jaringan.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "pg";
import { PG_ERR, closeDb } from "@/db/client";
import { listBatchesByKode, listOfferableBatches, parseCutoffWib, proyeksiUntukModel } from "@/modules/program-cards";
import { ownerQuery, resetDb } from "../helpers/db";
import { TEST_APP_URL } from "../test-env";

afterAll(closeDb);
beforeEach(resetDb);

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
type PgErr = { code?: string; constraint?: string; message: string };
const err = async (sql: string, p: unknown[] = []): Promise<PgErr | null> => { try { await ownerQuery(sql, p); return null; } catch (e) { return e as PgErr; } };
const U = randomUUID(); // pengguna sintetis (kolom *_by tanpa FK)
const wib = (s: string) => { const r = parseCutoffWib(s); if (!r.ok || !r.value) throw new Error(s); return r.value; };

type Opt = { kode?: string; batch?: string; skema?: string; kota?: string; status?: string; cutoff?: string | null; publish?: "draft" | "terbit" | "diarsipkan"; sample?: boolean; url?: string | null; price?: string | null; note?: string | null };
async function batch(o: Opt = {}): Promise<string> {
  const publish = o.publish ?? "terbit";
  const r = await q(
    `insert into program_batches(kode, batch_code, skema, kota, manual_status, cutoff_at, registration_url, price_text, internal_note, publish_status, published_by, published_at, is_sample)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
    [o.kode ?? "KPK", o.batch ?? "B-001", o.skema ?? "", o.kota ?? "", o.status ?? "buka", o.cutoff === undefined ? "2027-01-15T16:59:00Z" : o.cutoff,
      o.url === undefined ? "https://contoh.invalid/daftar" : o.url, o.price === undefined ? "Rp1.000.000" : o.price, o.note ?? null,
      publish, publish === "draft" ? null : U, publish === "draft" ? null : new Date().toISOString(), o.sample ?? false],
  );
  return r[0].id as string;
}

describe("@tahap-4 program_batches: bentuk data yang tak boleh pernah salah ditegakkan PostgreSQL", () => {
  it("tabel ada dengan semua kolom template; status manual hanya buka/tutup/penuh/belum_ada_jadwal; KODE berformat sah", async () => {
    const cols = (await q("select column_name from information_schema.columns where table_name='program_batches'")).map((r) => r.column_name as string);
    for (const c of ["kode", "batch_code", "program", "skema", "kota", "manual_status", "cutoff_at", "training_dates", "duration_text", "exam_date", "exam_location", "method", "price_text", "dp_text", "quota_text", "registration_url", "flyer_ref", "internal_note", "version"]) expect(cols, c).toContain(c);
    for (const s of ["buka", "tutup", "penuh", "belum_ada_jadwal"]) expect(await err("insert into program_batches(kode, batch_code, manual_status) values('K1',$1,$2)", [`b-${s}`, s]), s).toBeNull();
    for (const s of ["Buka", "dibuka", "", "open"]) expect((await err("insert into program_batches(kode, batch_code, manual_status) values('K2',$1,$2)", [`b-${s}`, s]))?.constraint, s).toBe("program_batches_manual_status");
    for (const k of ["A", "-KPK", "KP K", "KPK;drop", "x".repeat(41)]) expect((await err("insert into program_batches(kode, manual_status) values($1,'buka')", [k]))?.constraint, k).toBe("program_batches_kode_fmt");
  });

  it("satu baris = KODE × Kode batch × Skema × Kota (tanpa membedakan huruf besar/kecil): CHEF multi-kota/skema boleh, duplikat ditolak", async () => {
    await batch({ kode: "CHEF", batch: "CH-01", skema: "Demi Chef", kota: "Jakarta" });
    await batch({ kode: "CHEF", batch: "CH-01", skema: "Demi Chef", kota: "Yogyakarta" });
    await batch({ kode: "CHEF", batch: "CH-01", skema: "Chef de Partie", kota: "Jakarta" });
    expect((await err("insert into program_batches(kode, batch_code, skema, kota, manual_status) values('chef','ch-01','DEMI CHEF','jakarta','tutup')"))?.constraint).toBe("program_batches_key_unique");
    expect((await q("select count(*)::int n from program_batches where lower(kode)='chef'"))[0].n).toBe(3);
    // satu batch lain dengan KODE berbeda tidak bertabrakan (TOTL3 vs TOTL4 sama-sama 'B-001')
    await batch({ kode: "TOTL3", batch: "B-001" });
    await batch({ kode: "TOTL4", batch: "B-001" });
  });

  it("link pendaftaran: hanya https spesifik — http, halaman utama, kredensial, spasi ditolak; kosong (NULL) boleh", async () => {
    expect(await err("insert into program_batches(kode, batch_code, manual_status, registration_url) values('U0','a','buka',null)")).toBeNull();
    expect(await err("insert into program_batches(kode, batch_code, manual_status, registration_url) values('U1','a','buka','https://situs.id/daftar')")).toBeNull();
    expect(await err("insert into program_batches(kode, batch_code, manual_status, registration_url) values('U2','a','buka','https://situs.id/?id=1')")).toBeNull();
    for (const u of ["http://situs.id/daftar", "https://situs.id", "https://situs.id/", "https://user:pw@situs.id/daftar", "https://situs.id/da ftar", "ftp://situs.id/x", `https://situs.id/${"a".repeat(2001)}`]) {
      expect((await err("insert into program_batches(kode, batch_code, manual_status, registration_url) values('U9',$1,'buka',$2)", [`b${u.length}`, u]))?.constraint, u).toBe("program_batches_url");
    }
  });

  it("metadata terbit konsisten (draft tanpa penerbit; terbit/diarsipkan wajib punya penerbit dan waktu); versi ≥ 1; panjang sel dibatasi", async () => {
    expect((await err("insert into program_batches(kode, manual_status, publish_status) values('M1','buka','terbit')"))?.constraint).toBe("program_batches_published_meta");
    expect((await err("insert into program_batches(kode, manual_status, publish_status, published_by, published_at) values('M2','buka','draft',$1,now())", [U]))?.constraint).toBe("program_batches_published_meta");
    expect((await err("insert into program_batches(kode, manual_status, publish_status) values('M3','buka','sembarang')"))?.constraint).toBe("program_batches_publish_status");
    expect((await err("insert into program_batches(kode, manual_status, version) values('M4','buka',0)"))?.constraint).toBe("program_batches_version");
    expect((await err("insert into program_batches(kode, manual_status, price_text) values('M5','buka',$1)", ["x".repeat(301)]))?.constraint).toBe("program_batches_cells_len");
    expect((await err("insert into program_batches(kode, manual_status, internal_note) values('M6','buka',$1)", ["x".repeat(1001)]))?.constraint).toBe("program_batches_cells_len");
  });
});

describe("@tahap-4 program_batches: penjaga pemicu (TE020–TE022)", () => {
  it("setiap UPDATE wajib menaikkan versi tepat 1 (tanpa naik, naik 2, atau turun ditolak)", async () => {
    const id = await batch({ publish: "draft" });
    expect(PG_ERR.BATCH_VERSION_BUMP).toBe("TE020");
    expect((await err("update program_batches set price_text='Rp2.000.000' where id=$1", [id]))?.code).toBe("TE020"); // tanpa menaikkan versi
    expect((await err("update program_batches set price_text='Rp2.000.000', version = version + 2 where id=$1", [id]))?.code).toBe("TE020");
    expect((await err("update program_batches set price_text='Rp2.000.000', version = version - 1 where id=$1", [id]))?.code).toBe("TE020");
    expect(await err("update program_batches set price_text='Rp2.000.000', version = version + 1 where id=$1", [id])).toBeNull();
    const r = (await q("select version, price_text from program_batches where id=$1", [id]))[0];
    expect(r).toEqual({ version: 2, price_text: "Rp2.000.000" });
  });

  it("KODE program tidak dapat diubah (identitas baris) — huruf besar/kecil boleh diseragamkan", async () => {
    const id = await batch({ kode: "KPK", publish: "draft" });
    expect(PG_ERR.BATCH_KODE_IMMUTABLE).toBe("TE021");
    expect((await err("update program_batches set kode='KPW', version = version + 1 where id=$1", [id]))?.code).toBe("TE021");
    expect(await err("update program_batches set kode='kpk', version = version + 1 where id=$1", [id])).toBeNull();
  });

  it("hanya baris draft yang dapat dihapus; terbit dan diarsipkan adalah riwayat", async () => {
    expect(PG_ERR.BATCH_ONLY_DRAFT_DELETE).toBe("TE022");
    const d = await batch({ batch: "D", publish: "draft" });
    const t = await batch({ batch: "T", publish: "terbit" });
    const a = await batch({ batch: "A", publish: "diarsipkan" });
    expect((await err("delete from program_batches where id=$1", [t]))?.code).toBe("TE022");
    expect((await err("delete from program_batches where id=$1", [a]))?.code).toBe("TE022");
    expect(await err("delete from program_batches where id=$1", [d])).toBeNull();
    expect((await q("select count(*)::int n from program_batches"))[0].n).toBe(2);
  });

  it("peran aplikasi (teone_app) dapat menulis dan membaca, tetapi tidak dapat membuat tabel dan tetap tunduk pada penjaga", async () => {
    const app = new Client({ connectionString: TEST_APP_URL });
    await app.connect();
    try {
      const id = (await app.query("insert into program_batches(kode, manual_status) values('APP','buka') returning id")).rows[0].id as string;
      expect((await app.query("update program_batches set manual_status='tutup' where id=$1", [id]).catch((e) => e)).code).toBe("TE020");
      await app.query("update program_batches set manual_status='tutup', version=version+1 where id=$1", [id]);
      expect((await app.query("select manual_status from program_batches where id=$1", [id])).rows[0].manual_status).toBe("tutup");
      expect(((await app.query("create table z(a int)").catch((e) => e)) as { code?: string }).code).toBe("42501");
    } finally { await app.end(); }
  });
});

describe("@tahap-4 listOfferableBatches: hanya terbit + terbuka efektif (D-25/D-27), lewat peran aplikasi", () => {
  const NOW = wib("2027-01-10 10:00 WIB");

  it("menyaring: draft, diarsipkan, Tutup, Penuh, cut-off lewat, dan cut-off kosong TIDAK ditawarkan; KODE lain tidak ikut", async () => {
    const ok1 = await batch({ batch: "A-OK", cutoff: "2027-01-15T16:59:00Z" });
    const ok2 = await batch({ batch: "B-OK", cutoff: "2027-02-20T16:59:00Z" });
    await batch({ batch: "C-draft", publish: "draft" });
    await batch({ batch: "D-arsip", publish: "diarsipkan" });
    await batch({ batch: "E-tutup", status: "tutup" });
    await batch({ batch: "F-penuh", status: "penuh" });
    await batch({ batch: "G-lewat", cutoff: "2027-01-09T16:59:00Z" });
    await batch({ batch: "H-kosong", cutoff: null });
    await batch({ batch: "I-belum", status: "belum_ada_jadwal", cutoff: null });
    await batch({ kode: "KPW", batch: "J-lain" });
    const got = await listOfferableBatches("KPK", NOW, { allowSample: false });
    expect(got.map((b) => b.id)).toEqual([ok1, ok2]); // urut cut-off terdekat dulu
    expect((await listBatchesByKode("KPK")).length).toBe(9); // admin melihat semuanya
  });

  it("KODE dicocokkan persis: HACCP tidak pernah menarik baris PHACCP; awalan/substring tidak cocok; huruf besar/kecil dan spasi tepi diabaikan", async () => {
    await batch({ kode: "PHACCP", batch: "P-1" });
    await batch({ kode: "HACCP", batch: "H-1", status: "tutup" });
    expect(await listOfferableBatches("HACCP", NOW, { allowSample: false })).toEqual([]);
    expect((await listOfferableBatches(" phaccp ", NOW, { allowSample: false })).length).toBe(1);
    expect(await listOfferableBatches("PHAC", NOW, { allowSample: false })).toEqual([]);
    expect(await listOfferableBatches("%", NOW, { allowSample: false })).toEqual([]);
    expect(await listOfferableBatches("HACCP' OR '1'='1", NOW, { allowSample: false })).toEqual([]);
  });

  it("baris CONTOH hanya muncul bila allowSample=true (production tidak pernah menawarkan CONTOH)", async () => {
    const real = await batch({ batch: "REAL" });
    const sample = await batch({ batch: "CONTOH-001", sample: true });
    expect((await listOfferableBatches("KPK", NOW, { allowSample: false })).map((b) => b.id)).toEqual([real]);
    expect((await listOfferableBatches("KPK", NOW, { allowSample: true })).map((b) => b.id).sort()).toEqual([real, sample].sort());
  });

  it("batas cut-off lewat database: 23:58:59.999 WIB masih terbuka; tepat 23:59:00.000 WIB sudah tutup; H+1 tutup", async () => {
    const cutoff = parseCutoffWib("2027-01-15 23:59 WIB");
    expect(cutoff.ok && cutoff.value).toBeInstanceOf(Date);
    await q("insert into program_batches(kode, batch_code, manual_status, cutoff_at, publish_status, published_by, published_at) values('KPK','B',$1,$2,'terbit',$3,now())", ["buka", (cutoff as { value: Date }).value.toISOString(), U]);
    const c = (cutoff as { value: Date }).value.getTime();
    expect((await listOfferableBatches("KPK", new Date(c - 1), { allowSample: false })).length).toBe(1);
    expect((await listOfferableBatches("KPK", new Date(c), { allowSample: false })).length).toBe(0);
    expect((await listOfferableBatches("KPK", new Date(c + 1), { allowSample: false })).length).toBe(0);
    expect((await listOfferableBatches("KPK", wib("2027-01-16 00:00 WIB"), { allowSample: false })).length).toBe(0);
    expect((await listOfferableBatches("KPK", wib("2027-01-14 23:59 WIB"), { allowSample: false })).length).toBe(1); // H-1
    expect((await listOfferableBatches("KPK", wib("2027-01-15 08:00 WIB"), { allowSample: false })).length).toBe(1); // hari H
  });

  it("proyeksi untuk model: catatan internal dari database tidak pernah ikut", async () => {
    await batch({ note: "CATATAN-INTERNAL-RAHASIA", price: "Rp1.999.000" });
    const [b] = await listOfferableBatches("KPK", NOW, { allowSample: false });
    expect(b?.internalNote).toBe("CATATAN-INTERNAL-RAHASIA"); // tersimpan untuk admin…
    const json = JSON.stringify(proyeksiUntukModel(b as NonNullable<typeof b>));
    expect(json).not.toContain("CATATAN-INTERNAL");
    expect(json).toContain("Rp1.999.000");
  });
});
