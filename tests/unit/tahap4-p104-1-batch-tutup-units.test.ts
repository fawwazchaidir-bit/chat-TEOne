/**
 * @tahap-4 P104-1 (audit PR #101–#104, `docs/gates/audit-pr101-104-2026-12-26.md` §4; D-55; ADR-0044 §10) — unit murni, tanpa DB/jaringan.
 * Temuan: jadwal B-1 TUTUP, B-2 buka; model menulis "Pendaftaran batch B-1 masih dibuka." tanpa mengisi `kode_batch` ⇒ status per PROGRAM terbuka ⇒ terkirim.
 * Perbaikan: kode batch program itu yang TIDAK boleh ditawarkan, bila disebut pada kalimat berpernyataan buka, menahan jawaban (`status_pendaftaran_tidak_sesuai`).
 * Hasil = TERBUKTI SIMULASI (heuristik regex atas teks tiruan; perilaku model nyata baru dapat dinilai lewat set uji D-50).
 */
import { describe, expect, it } from "vitest";
import { checkRegistrationStatus } from "@/modules/automation/output-guard";
import { closedBatchCodes, type BatchRow } from "@/modules/program-cards";
import { openClaimBatchMentions } from "@/modules/shared/fact-text";

const NOW = new Date("2026-12-27T03:00:00Z");
const DAY = 86_400_000;
const row = (o: Partial<BatchRow> & { batchCode: string }): BatchRow => ({
  kode: "KPK-CONTOH", skema: "Skema contoh", kota: "Bandung", manualStatus: "buka", cutoffAt: new Date(NOW.getTime() + 10 * DAY), publishStatus: "terbit", isSample: false, ...o,
}) as unknown as BatchRow;
const OPTS = { allowSample: false } as const;

describe("@tahap-4 P104-1: openClaimBatchMentions — kode batch yang disebut pada kalimat berpernyataan buka", () => {
  it("reproduksi auditor: 'Pendaftaran batch B-1 masih dibuka.' menyebut B-1 ⇒ terdeteksi (dengan beragam penulisan kode dan bentuk pernyataan buka)", () => {
    for (const t of [
      "Pendaftaran batch B-1 masih dibuka.",
      "Pendaftaran batch B-1 masih dibuka, Bapak/Ibu.",
      "Batch B1 masih dibuka.",
      "Batch b 1 masih bisa daftar.",
      "Untuk batch B.1, silakan mendaftar.",
      "Kuota batch B-1 masih tersedia.",
      "Pendaftaran gelombang B-1 sedang berlangsung.",
      "B-1 masih dibuka kok.",
      "Batch B-1 belum ditutup.",
      "Baik, untuk batch B-1 pendaftaran masih dibuka, silakan mendaftar.",
    ]) expect(openClaimBatchMentions(t, ["B-1"]), t).toEqual(["B-1"]);
  });
  it("kode lain tidak ikut: 'B-1' tidak cocok dengan 'B-10' maupun 'B-12'; kode batch yang tidak disebut tidak dikembalikan", () => {
    expect(openClaimBatchMentions("Pendaftaran batch B-10 masih dibuka.", ["B-1"])).toEqual([]);
    expect(openClaimBatchMentions("Pendaftaran batch B-12 masih dibuka.", ["B-1"])).toEqual([]);
    expect(openClaimBatchMentions("Pendaftaran batch B-2 masih dibuka.", ["B-1"])).toEqual([]);
    expect(openClaimBatchMentions("Pendaftaran batch B-1 dan B-3 masih dibuka.", ["B-1", "B-2", "B-3"])).toEqual(["B-1", "B-3"]);
  });
  it("bukan klaim buka ⇒ tidak ada yang dikembalikan (penjaga lama tidak berubah): penyangkalan, 'akan dibuka', atau tanpa pernyataan buka", () => {
    for (const t of [
      "Pendaftaran batch B-1 tidak dibuka lagi.",
      "Pendaftaran batch B-1 belum dibuka.",
      "Pendaftaran batch B-1 akan dibuka bulan depan.",
      "Batch B-1 berlangsung 20–22 Januari.",
      "",
    ]) expect(openClaimBatchMentions(t, ["B-1"]), t).toEqual([]);
  });
  it("sebutan yang JELAS menyatakan batch itu tutup tidak ditahan: 'sudah ditutup', 'penuh', 'tutup untuk batch B-1' — walau batch lain masih dibuka pada kalimat yang sama", () => {
    for (const t of [
      "Batch B-1 sudah ditutup, tetapi pendaftaran batch B-2 masih dibuka.",
      "Batch B-1 penuh, sedangkan batch B-2 masih bisa daftar.",
      "Pendaftaran batch B-1 telah tutup; batch B-2 masih dibuka.",
      "Pendaftaran sudah ditutup untuk batch B-1, tetapi batch B-2 masih dibuka.",
      "Batch B-1 sudah ditutup. Batch B-2 masih dibuka.",
    ]) expect(openClaimBatchMentions(t, ["B-1"]), t).toEqual([]);
  });
  it("penanda tutup hanya berlaku untuk kode yang DEKAT dengannya: kode lain pada kalimat yang sama tetap terdeteksi", () => {
    expect(openClaimBatchMentions("Batch B-1 sudah ditutup, tetapi batch B-0 masih dibuka.", ["B-1", "B-0"])).toEqual(["B-0"]);
    expect(openClaimBatchMentions("Batch B-1 masih dibuka, batch B-0 sudah ditutup.", ["B-1", "B-0"])).toEqual(["B-1"]);
    expect(openClaimBatchMentions("Batch B-1 sudah ditutup, tetapi B-1 masih dibuka.", ["B-1"])).toEqual(["B-1"]); // sebutan kedua tidak bertanda tutup
  });
  it("batas jujur yang didokumentasikan (ADR-0044 §10.4): penanda tutup dikenali dari daftar kata; kalimat penutupan di luar daftar ditahan (aman, eskalasi)", () => {
    expect(openClaimBatchMentions("Batch B-1 sudah lewat, batch B-2 masih dibuka.", ["B-1"])).toEqual([]);
    expect(openClaimBatchMentions("Batch B-1 sudah tidak menerima peserta, batch B-2 masih dibuka.", ["B-1"])).toEqual(["B-1"]);
    expect(openClaimBatchMentions("Pendaftaran batch B-9 masih dibuka.", ["B-1"]), "kode yang tidak ada di jadwal tidak dikenal aturan ini").toEqual([]);
  });
  it("sebutan pada kalimat TERPISAH dari pernyataan buka tidak dinilai (batas jujur ADR-0044 §10): 'Batch B-1. Pendaftaran masih dibuka.'", () => {
    expect(openClaimBatchMentions("Batch B-1 berakhir 5 Januari. Pendaftaran masih dibuka.", ["B-1"])).toEqual([]);
  });
  it("kode yang hanya angka atau hanya huruf terlalu umum: dikenali hanya bila didahului kata label (batch/gelombang/angkatan/kloter/periode/kelas)", () => {
    expect(openClaimBatchMentions("Pelatihan 20–22 Januari, pendaftaran masih dibuka.", ["22"])).toEqual([]);
    expect(openClaimBatchMentions("Pendaftaran batch 22 masih dibuka.", ["22"])).toEqual(["22"]);
    expect(openClaimBatchMentions("Pendaftaran gelombang ke-3 masih dibuka.", ["3"])).toEqual(["3"]);
    expect(openClaimBatchMentions("Pendaftaran masih dibuka untuk pelatihan 20 Maret.", ["Maret"])).toEqual([]);
    expect(openClaimBatchMentions("Pendaftaran batch Maret masih dibuka.", ["Maret"])).toEqual(["Maret"]);
    expect(openClaimBatchMentions("Pendaftaran masih dibuka, kode CONTOH-001 aktif.", ["CONTOH-001"])).toEqual(["CONTOH-001"]); // huruf+angka: cukup dikenali sendiri
  });
  it("kode kosong atau tanpa huruf/angka diabaikan; huruf besar/kecil tidak membedakan; Unicode lebar penuh dinormalkan", () => {
    expect(openClaimBatchMentions("Pendaftaran masih dibuka.", ["", "  ", "---"])).toEqual([]);
    expect(openClaimBatchMentions("pendaftaran batch b-1 MASIH DIBUKA.", ["B-1"])).toEqual(["B-1"]);
    expect(openClaimBatchMentions("Pendaftaran batch Ｂ－１ masih dibuka.", ["B-1"])).toEqual(["B-1"]);
  });
});

describe("@tahap-4 P104-1: checkRegistrationStatus(teks, terbuka, batchTutup)", () => {
  it("program terbuka + teks menyebut batch tutup sebagai buka ⇒ ditahan dengan aturan yang SAMA (`status_pendaftaran_tidak_sesuai`) dan kode batch pada detail", () => {
    expect(checkRegistrationStatus("Pendaftaran batch B-1 masih dibuka.", true, ["B-1"])).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai", detail: "B-1" });
  });
  it("kontrol positif: batch yang dibuka tidak ada di daftar tutup ⇒ lolos; daftar tutup kosong atau tidak diberikan ⇒ perilaku lama persis", () => {
    const t = "Pendaftaran batch B-2 masih dibuka.";
    expect(checkRegistrationStatus(t, true, ["B-1"])).toEqual({ ok: true });
    expect(checkRegistrationStatus(t, true, [])).toEqual({ ok: true });
    expect(checkRegistrationStatus(t, true)).toEqual({ ok: true });
    expect(checkRegistrationStatus("Batch B-1 sudah ditutup, tetapi batch B-2 masih dibuka.", true, ["B-1"])).toEqual({ ok: true });
  });
  it("tanpa pernyataan buka tidak dinilai (walau batch tutup disebut); status program tidak terbuka tetap ditahan tanpa detail (perilaku G4R-02 tidak berubah)", () => {
    expect(checkRegistrationStatus("Mohon maaf, pendaftaran batch B-1 sudah ditutup.", true, ["B-1"])).toEqual({ ok: true });
    expect(checkRegistrationStatus("Batch B-1 berlangsung 20–22 Januari.", true, ["B-1"])).toEqual({ ok: true });
    expect(checkRegistrationStatus("Pendaftaran batch B-1 masih dibuka.", false, ["B-1"])).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai" });
    expect(checkRegistrationStatus("Pendaftaran masih dibuka.", undefined, [])).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai" });
  });
});

describe("@tahap-4 P104-1: closedBatchCodes — kode batch yang tidak boleh ditawarkan", () => {
  it("memuat batch tutup/penuh/belum ada jadwal, cut-off lewat atau kosong, draft, dan diarsipkan; tidak memuat batch yang boleh ditawarkan", () => {
    const rows = [
      row({ batchCode: "B-1" }),
      row({ batchCode: "B-0", cutoffAt: new Date(NOW.getTime() - 2 * DAY) }),
      row({ batchCode: "B-T", manualStatus: "tutup" }),
      row({ batchCode: "B-P", manualStatus: "penuh" }),
      row({ batchCode: "B-N", manualStatus: "belum_ada_jadwal" }),
      row({ batchCode: "B-C", cutoffAt: null }),
      row({ batchCode: "B-D", publishStatus: "draft" }),
      row({ batchCode: "B-A", publishStatus: "diarsipkan" }),
    ];
    expect(closedBatchCodes(rows, "KPK-CONTOH", NOW, OPTS).sort()).toEqual(["B-0", "B-A", "B-C", "B-D", "B-N", "B-P", "B-T"]);
  });
  it("baris CONTOH (isSample) tidak boleh ditawarkan di production ⇒ tercatat tutup; di non-production dihitung seperti baris biasa", () => {
    const rows = [row({ batchCode: "B-1" }), row({ batchCode: "CONTOH-001", isSample: true })];
    expect(closedBatchCodes(rows, "KPK-CONTOH", NOW, { allowSample: false })).toEqual(["CONTOH-001"]);
    expect(closedBatchCodes(rows, "KPK-CONTOH", NOW, { allowSample: true })).toEqual([]);
  });
  it("kode batch yang SAMA dengan milik baris yang boleh ditawarkan (skema/kota lain) tidak dihitung tutup; duplikat dan huruf besar/kecil digabung; kode kosong dilewati; program lain diabaikan", () => {
    const rows = [
      row({ batchCode: "B-1", kota: "Bandung" }),
      row({ batchCode: "b-1", kota: "Surabaya", manualStatus: "tutup" }), // batch yang sama, kota lain tutup: tidak dapat dibuktikan salah
      row({ batchCode: "B-0", manualStatus: "tutup" }),
      row({ batchCode: "b-0", kota: "Jakarta", manualStatus: "tutup" }),
      row({ batchCode: "", manualStatus: "tutup" }),
      row({ batchCode: "X-9", kode: "LAIN-CONTOH", manualStatus: "tutup" }),
    ];
    expect(closedBatchCodes(rows, "kpk-contoh", NOW, OPTS)).toEqual(["B-0"]);
  });
  it("tanpa baris ⇒ daftar kosong", () => { expect(closedBatchCodes([], "KPK-CONTOH", NOW, OPTS)).toEqual([]); });
});
