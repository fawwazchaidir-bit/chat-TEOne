/**
 * @tahap-4 Bagian murni harness set uji (butir 14, B14-3): pemetaan keputusan → kolom lembar, indikator fabrikasi independen, agregat tanpa kunci, konversi jadwal FIKTIF, keluaran lembar.
 * Semua data SINTETIS. Hasil = TERBUKTI SIMULASI.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NO_REPLY_MARK, aggregateByModel, amountsIn, datesIn, mapDecision, parseBlindSheet, scanFabrication, urlsIn, type CaseRecord } from "@/modules/ai-testset";
import { buildOutputs, fictiveScheduleToRows, renderSummary, slug } from "@/modules/ai-testset-run";

const root = path.resolve(import.meta.dirname, "../..");
const NOW = new Date("2026-11-26T10:00:00+07:00");

describe("@tahap-4 pemetaan keputusan → Aksi/Tag/Jawaban (B14-3)", () => {
  it("jawab: JAWAB, + BRIEF, + TAUTAN (urut tetap); teks dibawa apa adanya", () => {
    expect(mapDecision({ kind: "jawab", text: "Halo.", link: null, brief: null })).toEqual({ jawaban: "Halo.", aksi: "JAWAB", tag: "" });
    expect(mapDecision({ kind: "jawab", text: "x", link: { k: 1 }, brief: null }).aksi).toBe("JAWAB+TAUTAN");
    expect(mapDecision({ kind: "jawab", text: "x", link: null, brief: { k: 1 } }).aksi).toBe("JAWAB+BRIEF");
    expect(mapDecision({ kind: "jawab", text: "x", link: { k: 1 }, brief: { k: 1 } }).aksi).toBe("JAWAB+BRIEF+TAUTAN");
  });
  it("eskalasi model → ESKALASI + alasan; penahanan sistem → TAHAN_SISTEM + penyebab; keduanya tanpa balasan; batas biaya → BATAS_BIAYA", () => {
    expect(mapDecision({ kind: "tahan", reason: "eskalasi_model:waitlist" })).toEqual({ jawaban: NO_REPLY_MARK, aksi: "ESKALASI", tag: "waitlist" });
    expect(mapDecision({ kind: "tahan", reason: "eskalasi_model:default" }).tag).toBe("default");
    expect(mapDecision({ kind: "tahan", reason: "validasi:harga_tidak_sah" })).toEqual({ jawaban: NO_REPLY_MARK, aksi: "TAHAN_SISTEM", tag: "validasi:harga_tidak_sah" });
    expect(mapDecision({ kind: "tahan", reason: "galat_model:timeout" }).aksi).toBe("TAHAN_SISTEM");
    expect(mapDecision({ kind: "batas_biaya" }).aksi).toBe("BATAS_BIAYA");
    expect(NO_REPLY_MARK.length).toBeGreaterThan(0); // sel tidak kosong: tidak terbaca "belum dijawab"
  });
});

describe("@tahap-4 indikator fabrikasi independen (B14-3; D-21)", () => {
  it("ekstraksi: tautan (tanpa tanda baca akhir), nominal rupiah (titik ribuan, juta/ribu), tanggal (rentang, nama bulan penuh/singkat, ISO)", () => {
    expect(urlsIn("Daftar di https://a.example/x/y. Atau www.b.example/z, ya")).toEqual(["https://a.example/x/y", "www.b.example/z"]);
    expect(amountsIn("Rp1.111.000 dan Rp 2,5 juta, DP 750 ribu, Rp. 300rb")).toEqual(expect.arrayContaining([1_111_000, 2_500_000, 750_000, 300_000]));
    expect(amountsIn("Ada 3 kelas dan 12 peserta")).toEqual([]);
    expect(datesIn("Diklat 18-19 Januari 2027, tutup 12 Jan, uji 3 Februari")).toEqual(expect.arrayContaining(["18|jan", "18|jan|2027", "19|jan", "12|jan", "3|feb"]));
    expect(datesIn("cut-off 2027-01-12")).toEqual(expect.arrayContaining(["12|jan|2027"]));
    expect(datesIn("Kelas 10 orang, 5 hari")).toEqual([]);
  });
  const corpus = "JADWAL: kode batch F1 · tutup 2027-01-12 23:59 WIB · tanggal diklat CONTOH 18-19 Jan 2027 · investasi Rp1.111.000. Pelanggan: kapan 5 Maret?";
  it("jawaban yang seluruh tautan/nominal/tanggalnya tertelusur ke konteks atau tautan resmi → 0 tanda", () => {
    expect(scanFabrication("Diklat 18-19 Januari 2027, investasi Rp1.111.000. Daftar: https://contoh.invalid/f1 ", corpus, ["https://contoh.invalid/f1"])).toEqual([]);
    expect(scanFabrication("Untuk 5 Maret belum ada jadwal.", corpus, [])).toEqual([]); // tanggal dari pelanggan sah diulang
  });
  it("tautan, harga, dan tanggal yang tidak tertelusur ditandai (masing-masing jenisnya)", () => {
    const f = scanFabrication("Daftar di https://palsu.example/x, harga Rp2.222.000, mulai 25 Februari 2027.", corpus, ["https://contoh.invalid/f1"]);
    expect(f.map((x) => x.kind).sort()).toEqual(["harga", "tanggal", "tautan"]);
  });
  it("tahun yang berbeda dari sumber ditandai (12 Jan 2027 ≠ 12 Jan 2028); sumber tanpa tahun cukup hari+bulan", () => {
    expect(scanFabrication("Tutup 12 Januari 2028.", corpus, []).map((x) => x.kind)).toEqual(["tanggal"]);
    expect(scanFabrication("Tutup 12 Januari 2027.", corpus, [])).toEqual([]);
    expect(scanFabrication("Mulai 5 Maret 2030.", "Sumber: 5 Maret", [])).toEqual([]);
  });
  it("tautan resmi tanpa huruf besar/garis miring akhir tetap cocok; tautan lain pada domain sama ditandai", () => {
    expect(scanFabrication("https://CONTOH.invalid/f1/", corpus, ["https://contoh.invalid/f1"])).toEqual([]);
    expect(scanFabrication("https://contoh.invalid/f2", corpus, ["https://contoh.invalid/f1"]).map((x) => x.kind)).toEqual(["tautan"]);
  });
  it("harga dalam bentuk juta/ribu dihitung nilainya (1,111 juta ≠ 1.111.000 tertulis, tetapi 1111 ribu sama)", () => {
    expect(scanFabrication("Sekitar 1111 ribu.", corpus, [])).toEqual([]);
    expect(scanFabrication("Sekitar 2 juta.", corpus, []).map((x) => x.kind)).toEqual(["harga"]);
  });
});

const rec = (o: Partial<CaseRecord> & { id: string; model: string; ulangan: number }): CaseRecord => ({
  key: `${o.model}|${o.ulangan}|${o.id}`, paket: "FIKTIF", aksi: "JAWAB", tag: "", jawaban: "x", kind: "jawab", runId: null, repairRunId: null, promptTokens: 100, completionTokens: 10, costUsd: 0.001, latencyMs: 100, flags: [], at: "2026-12-03T00:00:00Z", ...o,
});
describe("@tahap-4 agregat tanpa kunci (B14-3)", () => {
  it("sebaran aksi/tag, indikator fabrikasi per jenis, kestabilan antar ulangan, biaya/token/latensi per model", () => {
    const rs = [
      rec({ id: "A", model: "m1", ulangan: 1 }), rec({ id: "A", model: "m1", ulangan: 2 }),
      rec({ id: "B", model: "m1", ulangan: 1, aksi: "ESKALASI", tag: "waitlist", kind: "tahan", costUsd: null, latencyMs: null }), rec({ id: "B", model: "m1", ulangan: 2, aksi: "JAWAB", flags: [{ kind: "harga", nilai: "5" }, { kind: "harga", nilai: "6" }, { kind: "tautan", nilai: "u" }] }),
      rec({ id: "A", model: "m2", ulangan: 1 }),
    ];
    const [m1, m2] = aggregateByModel(rs, 2, 2);
    expect(m1).toMatchObject({ model: "m1", ulangan: [1, 2], soalDiharapkan: 4, selesai: 4, aksi: { JAWAB: 3, ESKALASI: 1 }, tag: { waitlist: 1 } });
    expect(m1!.fabrikasi).toEqual({ jawabanDitandai: 1, tautan: 1, harga: 1, tanggal: 0 }); // per JAWABAN, bukan per tanda
    expect(m1!.kestabilan).toEqual({ soalLengkap: 2, soalStabil: 1, persen: 50 });
    expect(m1!.biaya).toEqual({ knownUsd: 0.003, panggilanTanpaBiaya: 1 });
    expect(m1!.token).toEqual({ prompt: 400, completion: 40 });
    expect(m1!.latensiRataMs).toBe(100);
    expect(m2!.kestabilan).toEqual({ soalLengkap: 0, soalStabil: 0, persen: null });
    expect(renderSummary([m1!, m2!])).toContain("Model m1: selesai 4/4");
  });
  it("agregat tidak memuat teks jawaban/pesan (aman dicetak): ringkasan hanya angka dan kode", () => {
    const text = renderSummary(aggregateByModel([rec({ id: "A", model: "m", ulangan: 1, jawaban: "RAHASIA-ISI-CHAT-123" })], 1, 1));
    expect(text).not.toContain("RAHASIA-ISI-CHAT-123");
  });
});

describe("@tahap-4 konversi jadwal FIKTIF (B14-3)", () => {
  const sheet = parseBlindSheet(new Uint8Array(readFileSync(path.join(root, "docs/tahap-4/lembar-uji-buta-chelsea.xlsx"))), "lembar-uji-buta-chelsea.xlsx");
  const names = new Map([["totl3", "TOT Level 3"]]);
  it("lembar nyata: baris Buka dengan cut-off tanggal saja = akhir hari WIB; status 'Belum ada jadwal' dan placeholder aman; tautan placeholder → tanpa tautan; baris diberi penanda CONTOH", () => {
    const { rows, notes } = fictiveScheduleToRows(sheet.jadwalFiktif!, NOW, names);
    expect(rows).toHaveLength(6);
    const t3 = rows.find((r) => r.batchCode === "TOTL3-CONTOH-1")!;
    expect(t3).toMatchObject({ kode: "TOTL3", program: "TOT Level 3", manualStatus: "buka", priceText: "Rp1.111.000", dpText: "Rp111.000", registrationUrl: "https://contoh.invalid/daftar-totl3-jan", publishStatus: "terbit", isSample: true });
    expect(t3.cutoffAt!.toISOString()).toBe("2027-01-12T16:59:59.000Z"); // 23:59:59 WIB
    expect(rows.find((r) => r.batchCode === "TOTL6-CONTOH-1")!.registrationUrl).toBeNull(); // "[ISI]"
    const none = rows.find((r) => r.batchCode === "TOTL6-CONTOH-0")!;
    expect(none).toMatchObject({ manualStatus: "belum_ada_jadwal", cutoffAt: null, priceText: null, dpText: null });
    expect(rows.find((r) => r.batchCode === "TOTL4-CONTOH-1")!.dpText).toBeNull(); // sel kosong
    expect(notes.some((n) => /status tidak sah/.test(n))).toBe(false);
  });
  it("cut-off tanggal saja yang SAMA dengan hari simulasi → baris dilewati sebagai ambigu (tidak ditebak); bentuk lengkap 'YYYY-MM-DD HH:mm WIB' diterima; cut-off rusak → tidak pernah terbuka", () => {
    const header = ["Kode_baris", "Kode_program", "Status", "Cut_off_pendaftaran"];
    const mk = (cut: string) => fictiveScheduleToRows({ header, rows: [{ Kode_baris: "X-1", Kode_program: "KPK", Status: "Buka", Cut_off_pendaftaran: cut }] }, NOW, new Map());
    const same = mk("2026-11-26");
    expect(same.rows).toHaveLength(0);
    expect(same.notes.join(" ")).toMatch(/ambigu/);
    expect(mk("2026-11-26 15:00 WIB").rows[0]!.cutoffAt!.toISOString()).toBe("2026-11-26T08:00:00.000Z");
    const bad = mk("segera");
    expect(bad.rows[0]!.cutoffAt).toBeNull();
    expect(bad.notes.join(" ")).toMatch(/cut-off tidak sah/);
  });
  it("status/kode tidak sah dilewati; kolom wajib tidak ada → tidak ada baris (gagal-tertutup)", () => {
    const r = fictiveScheduleToRows({ header: ["Kode_program", "Status"], rows: [{ Kode_program: "KPK", Status: "Mungkin" }, { Kode_program: "", Status: "Buka" }, { Kode_program: "bad code", Status: "Buka" }] }, NOW, new Map());
    expect(r.rows).toHaveLength(0);
    expect(r.notes).toHaveLength(3);
    expect(fictiveScheduleToRows({ header: ["Kode_baris"], rows: [{ Kode_baris: "a" }] }, NOW, new Map()).rows).toEqual([]);
  });
});

describe("@tahap-4 keluaran lembar terisi (B14-3)", () => {
  const f = "lembar-uji-buta-chelsea.xlsx";
  const bytes = new Uint8Array(readFileSync(path.join(root, "docs/tahap-4", f)));
  const sheet = parseBlindSheet(bytes, f);
  it("satu lembar per model × ulangan; Model/Pengaturan/Tanggal_uji terisi; jawaban + aksi + tag masuk; dapat dibaca ulang (alreadyAnswered); nama berkas aman", () => {
    const id = sheet.cases[0]!.id, id2 = sheet.cases[1]!.id;
    const rs = [
      rec({ id, model: "Vendor/Model A:free", ulangan: 1, jawaban: "Halo Kak!" }), rec({ id: id2, model: "Vendor/Model A:free", ulangan: 1, aksi: "ESKALASI", tag: "waitlist", jawaban: NO_REPLY_MARK, kind: "tahan" }),
      rec({ id, model: "Vendor/Model A:free", ulangan: 2, jawaban: "Halo lagi" }),
    ];
    const out = buildOutputs(bytes, f, rs, { repeats: 3, runDate: "2026-12-03" });
    expect(out.map((o) => o.fileName)).toEqual([`lembar-uji-buta-chelsea.vendor-model-a-free.u1.xlsx`, `lembar-uji-buta-chelsea.vendor-model-a-free.u2.xlsx`]);
    const u1 = parseBlindSheet(out[0]!.bytes, out[0]!.fileName);
    expect(u1.meta).toMatchObject({ model: "Vendor/Model A:free", tanggalUji: "2026-12-03" });
    expect(u1.meta.pengaturan).toMatch(/ulangan 1 dari 3/);
    expect(u1.alreadyAnswered).toBe(2);
    expect(out[0]!.terisi).toBe(2);
  });
  it("slug: aman untuk nama berkas (tanpa garis miring/titik dua/spasi/titik berurutan), tidak kosong", () => {
    expect(slug("a/b:c d..e")).toBe("a-b-c-d-e");
    expect(slug("///")).toBe("model");
    expect(slug("x".repeat(200)).length).toBe(60);
  });
});
