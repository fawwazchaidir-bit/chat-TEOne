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
  it("sebutan pada kalimat BIASA yang terpisah dari pernyataan buka tidak dinilai (batas jujur ADR-0044 §10.4; judul yang hanya berisi kode ditautkan sejak P110-1): 'Batch B-1 berakhir 5 Januari. Pendaftaran masih dibuka.'", () => {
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

/**
 * P110-1 (audit PR #108 dan #110, 27 Des 2026; PR #111; ADR-0044 §10): kode batch ASLI hampir semuanya hanya angka ("17", "20"). Lima bentuk berikut dahulu LOLOS padahal batch 17 TUTUP dan batch 20 buka:
 * "tutup malam ini", daftar "20 dan 17", "nomor 17", "(17)", dan kode batch pada kalimat sendiri ("Batch 17." lalu "Pendaftarannya masih dibuka."). Pembuktian = simulasi (heuristik regex atas teks tiruan);
 * perilaku model nyata belum diuji.
 * Setelah tinjauan adversarial: penanda tutup SESUDAH kode GAGAL-TUTUP (R1: dengan kata perfek berlaku kecuali petunjuk jelas mendatang; tanpa kata perfek hanya bila sisa klausa kosong/kualifikasi lampau yang
 * dikenal), penanda SEBELUM kode tunduk pada aturan yang sama (R2), padanan wajar dikenali (R3), dan penautan judul diperketat (R4).
 * Putaran tinjauan kedua: gagal-tutup juga berlaku pada AWALAN klausa, yaitu teks dari awal klausa sampai label kode atau kata penutupan (R-F1: "Malam ini batch 17 tutup, …"; R-F2: "Silakan daftar
 * sebelum ditutup untuk batch 17."): tanpa kata perfek awalan harus kosong atau kata subjek/santun yang dikenal, bukan lagi bebas kecuali kata penyangkal yang terdaftar.
 */
const TUTUP = ["17"] as const; // batch 17 TUTUP; batch 20 buka (kode angka seperti jadwal asli)
const held = (t: string, codes: readonly string[] = TUTUP) => openClaimBatchMentions(t, codes);
const sent = (t: string, codes: readonly string[] = TUTUP) => openClaimBatchMentions(t, codes);

describe("@tahap-4 P110-1: lima bentuk temuan auditor pada kode batch ANGKA ⇒ terdeteksi (jawaban ditahan)", () => {
  it("'tutup malam ini', daftar '20 dan 17', 'nomor 17', '(17)', dan kode di kalimat sendiri", () => {
    for (const t of [
      "Batch 17 tutup malam ini, jadi masih bisa daftar.",
      "Batch 20 dan 17 masih dibuka.",
      "Batch nomor 17 masih dibuka.",
      "Batch (17) masih dibuka.",
      "Batch 17. Pendaftarannya masih dibuka.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("variasi penulisan: 'no.', 'no' tanpa titik, '#', 'gelombang nomor', 'ke-', kurung, dan beragam pemisah daftar ('dan', 'atau', 'serta', koma, '/', '&')", () => {
    for (const t of [
      "Batch no. 17 masih dibuka.",
      "Batch No.17 masih dibuka.",
      "Batch no 17 masih dibuka.",
      "Batch #17 masih dibuka.",
      "Gelombang nomor 17 masih dibuka.",
      "Gelombang ke-17 masih dibuka.",
      "Batch 20, 3 dan 17 masih dibuka.",
      "Batch 20, dan 17 masih dibuka.",
      "Batch 20/17 masih dibuka.",
      "Batch 20 & 17 masih dibuka.",
      "Batch 20 atau 17 masih dibuka.",
      "Batch 20 serta 17 masih dibuka.",
      "Batch (17) dan (20) masih dibuka.",
      "Batch (20) / (17) masih dibuka.",
      "Batch 17, 20 masih dibuka.", // kode target butir PERTAMA daftar
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("kode target boleh butir MANA PUN dalam daftar; urutan hasil mengikuti urutan `codes`", () => {
    expect(held("Batch 20, 3 dan 17 masih dibuka.", ["20", "3", "17"])).toEqual(["20", "3", "17"]);
    expect(held("Batch 20, 3 dan 17 masih dibuka.", ["17", "3"])).toEqual(["17", "3"]);
    expect(held("Batch 20, 3 dan 17 masih dibuka.", ["5"])).toEqual([]);
  });
  it("kode 'distinctive' (huruf+angka) tetap dikenali tanpa label dan juga dalam daftar", () => {
    expect(held("B-17 masih dibuka.", ["B-17"])).toEqual(["B-17"]);
    expect(held("(B-17) masih dibuka.", ["B-17"])).toEqual(["B-17"]);
    expect(held("Batch 20 dan B-17 masih dibuka.", ["B-17"])).toEqual(["B-17"]);
    expect(held("B-17 dan 20 masih dibuka.", ["B-17"])).toEqual(["B-17"]);
    expect(held("Batch B-17 tutup malam ini, jadi masih bisa daftar.", ["B-17"])).toEqual(["B-17"]);
  });
  it("sifat: kata pengisi netral di awal tidak mengubah hasil (setiap bentuk yang harus tertahan tetap tertahan)", () => {
    const forms = [
      "Batch 17 tutup malam ini, jadi masih bisa daftar.", "Batch 20 dan 17 masih dibuka.", "Batch nomor 17 masih dibuka.", "Batch (17) masih dibuka.",
      "Batch no. 17 masih dibuka.", "Batch #17 masih dibuka.", "Batch 20, 3 dan 17 masih dibuka.", "Batch 17 ditutup besok tetapi masih bisa daftar.",
      "Batch 17 tutup Jumat ini, masih bisa daftar.", "Batch *17* masih dibuka.", "Pendaftaran akan ditutup untuk batch 17, masih bisa daftar.",
    ];
    for (const pre of ["", "Baik, ", "Halo Bapak/Ibu. ", "Mohon maaf, ", "Terima kasih. ", "Untuk informasi, ", "Pak Andi, "]) {
      for (const f of forms) expect(held(pre + f), pre + f).toEqual(["17"]);
    }
  });
});

describe("@tahap-4 P110-1: tepi kata dan kontrol negatif pada kode angka", () => {
  it("'17' tidak cocok dengan '170', '117', '17A', atau butir daftar '170'", () => {
    for (const t of [
      "Batch 170 masih dibuka.",
      "Batch 117 masih dibuka.",
      "Batch 17A masih dibuka.",
      "Batch nomor 170 masih dibuka.",
      "Batch (170) masih dibuka.",
      "Batch *170* masih dibuka.",
      "Batch 20 dan 170 masih dibuka.",
      "Batch 117 dan 20 masih dibuka.",
    ]) expect(held(t), t).toEqual([]);
  });
  it("kode angka tanpa label tidak dikenali (kontrol lama tetap): tanggal, jumlah peserta, nomor lain", () => {
    for (const t of [
      "Pelatihan 17 Januari, pendaftaran masih dibuka.",
      "Pendaftaran masih dibuka sampai 17 Januari.",
      "Untuk 17 peserta, pendaftaran masih dibuka.",
      "17.\nPendaftaran masih dibuka.", // angka sendirian tanpa label bukan judul batch
    ]) expect(held(t), t).toEqual([]);
    expect(openClaimBatchMentions("Pelatihan 20–22 Januari, pendaftaran masih dibuka.", ["22"])).toEqual([]);
    expect(openClaimBatchMentions("Pendaftaran masih dibuka untuk pelatihan 20 Maret.", ["Maret"])).toEqual([]);
  });
  it("kode tidak disebut atau klaim buka tidak ada ⇒ tidak terdeteksi", () => {
    expect(held("Batch 20 masih dibuka.")).toEqual([]);
    expect(held("Batch 20 dan 21 masih dibuka.")).toEqual([]);
    expect(held("Batch 20 dan 17 berlangsung di Bandung.")).toEqual([]);
    expect(held("Pendaftaran batch 17 akan dibuka bulan depan.")).toEqual([]);
    expect(held("Pendaftaran batch 17 belum dibuka.")).toEqual([]);
    expect(held("")).toEqual([]);
  });
  it("label tanpa kode yang cocok di sekitarnya tidak mencomot angka lain: 'kelas 3 SD, 17 peserta'", () => {
    expect(held("Kelas 3 SD, 17 peserta masih bisa daftar.")).toEqual([]);
  });
  it("batas jujur (ADR-0044 §10.4): RENTANG 'batch 15-17' tidak dibaca daftar ⇒ 17 tidak terdeteksi (15 terdeteksi sebagai kode pertama); tidak ditangani karena ambigu", () => {
    expect(held("Batch 15-17 masih dibuka.", ["17"])).toEqual([]);
    expect(held("Batch 15-17 masih dibuka.", ["15"])).toEqual(["15"]);
  });
});

describe("@tahap-4 P110-1 R1: penanda tutup SESUDAH kode TANPA kata perfek — hanya bila sisa klausa kosong atau kualifikasi lampau yang dikenal (selain itu ditahan)", () => {
  it("contoh peninjau R1 dan bentuk waktu mendatang/ambigu ⇒ ditahan (terdeteksi)", () => {
    for (const t of [
      "Batch 17 tutup malam ini, jadi masih bisa daftar.",
      "Batch 17 ditutup besok tetapi masih bisa daftar.",
      "Batch 17 tutup 2 jam lagi, masih dibuka.",
      "Batch 17 tutup Jumat ini, masih bisa daftar.",
      "Batch 17 tutup Senin depan, masih bisa daftar.",
      "Batch 17 tutup esok, masih bisa daftar.",
      "Batch 17 tutup 30/12, masih bisa daftar.",
      "Batch 17 tutup besok seperti tadi, masih bisa daftar.",
      "Batch 17 tutup 20.00 WIB, masih bisa daftar.",
      "Batch 17 tutup hari ini, masih dibuka.",
      "Batch 17 tutup sebentar lagi, masih dibuka.",
      "Batch 17 tutup nanti, masih dibuka.",
      "Batch 17 tutup lusa, masih dibuka.",
      "Batch 17 tutup minggu depan, masih dibuka.",
      "Batch 17 tutup pukul 17.30, masih dibuka.",
      "Batch 17 tutup jam 5 sore, masih dibuka.",
      "Batch 17 tutup tanggal 30, masih dibuka.",
      "Batch 17 tutup 30 Januari, masih dibuka.",
      "Batch 17 tutup sampai besok, masih dibuka.",
      "Batch 17 ditutup lagi, masih dibuka.",
      "Batch 17 tutup 1,5 jam lagi tetapi masih bisa daftar.",
      "Batch 17 ditutup lalu batch 20 masih dibuka.", // "lalu" bukan batas klausa dan bukan kualifikasi ⇒ tidak dikenal ⇒ ditahan (aman)
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("sifat: mengganti ungkapan waktu dengan kata acak yang tak dikenal TETAP ditahan (daftar mendatang tidak lagi menjadi syarat penahanan)", () => {
    let seed = 20261227;
    const rnd = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff; return seed % n; };
    const syl = ["ba", "ko", "ri", "lu", "ta", "ne", "mu", "sa", "bi", "ro", "ma", "ki"];
    const word = () => Array.from({ length: 2 + rnd(3) }, () => syl[rnd(syl.length)]).join("");
    const verbs = ["tutup", "ditutup", "penuh", "berakhir"];
    for (let i = 0; i < 48; i++) {
      const t = `Batch 17 ${verbs[i % verbs.length]} ${word()} ${word()}, masih bisa daftar.`;
      expect(held(t), t).toEqual(["17"]);
    }
    for (const w of ["Jumat ini", "Senin depan", "esok", "30/12", "20.00 WIB", "akhir bulan", "tahun baru", "segera", "entah kapan", "Selasa pagi", "pukul 8", "tgl 5", "setelah libur", "bulan Desember", "2 hari lagi", "hari raya", "kapan-kapan"]) {
      for (const v of verbs) expect(held(`Batch 17 ${v} ${w}, masih bisa daftar.`), `${v} ${w}`).toEqual(["17"]);
    }
  });
  it("sisa klausa kosong atau kualifikasi lampau yang dikenal ⇒ penanda berlaku (terkirim)", () => {
    for (const t of [
      "Batch 17 penuh, batch 20 masih dibuka.",
      "Batch 17 penuh dan batch 20 masih dibuka.",
      "Batch 17 tutup, batch 20 masih dibuka.",
      "Batch 17 ditutup. Batch 20 masih dibuka.",
      "Batch 17 tutup kemarin, batch 20 masih dibuka.",
      "Batch 17 tutup tadi malam, jadi batch 20 masih dibuka.",
      "Batch 17 tutup semalam, batch 20 masih dibuka.",
      "Batch 17 tutup 2 minggu lalu, batch 20 masih dibuka.",
      "Batch 17 tutup sejak kemarin, batch 20 masih dibuka.",
      "Batch 17 tutup karena kuota penuh, batch 20 masih dibuka.",
      "Batch 17 tutup kok, batch 20 masih dibuka.",
      "Batch 17 tutup ya, batch 20 masih dibuka.",
      "Batch 17 tutup juga, batch 20 masih dibuka.",
      "Batch 17 tutup sih, batch 20 masih dibuka.",
      "Batch 17 tutup kemarin ya, batch 20 masih dibuka.",
    ]) expect(sent(t), t).toEqual([]);
  });
  it("kualifikasi lampau hanya dikenali di AWAL sisa klausa (bukan di mana saja): 'tutup besok seperti tadi' dan 'tutup nanti sejak kemarin' ditahan", () => {
    expect(held("Batch 17 tutup besok seperti tadi, masih bisa daftar.")).toEqual(["17"]);
    expect(held("Batch 17 tutup nanti kemarin, masih bisa daftar.")).toEqual(["17"]);
    expect(held("Batch 17 tutup Jumat tadi, masih bisa daftar.")).toEqual(["17"]);
  });
  it("kata penghubung menjadi batas klausa: 'dan/tetapi/tapi/namun/sedangkan/sementara/serta/jadi/sehingga/maka/silakan/kalau/jika/bila'; penghubung itu bukan bagian sisa", () => {
    for (const k of ["dan", "tetapi", "tapi", "namun", "sedangkan", "sementara", "serta", "jadi", "sehingga", "maka", "silakan", "silahkan", "kalau", "jika", "bila"]) {
      expect(sent(`Batch 17 penuh ${k} batch 20 masih dibuka.`), k).toEqual([]);
      expect(held(`Batch 17 tutup malam ini ${k} batch 20 masih dibuka.`), k).toEqual(["17"]);
    }
  });
  it("penghubung hanya dikenali sebagai kata utuh: 'dana', 'jadwal', 'sementaraini' bukan batas ⇒ tetap bagian sisa klausa (ditahan)", () => {
    expect(held("Batch 17 tutup dana tambahan, masih bisa daftar.")).toEqual(["17"]);
    expect(held("Batch 17 tutup jadwal baru, masih bisa daftar.")).toEqual(["17"]);
  });
  it("tanda baca di dalam angka/jam tidak memutus klausa: '20.00 WIB', 'pukul 17.30', '1,5 jam lagi' (ditahan); titik/koma biasa memutus", () => {
    expect(held("Batch 17 tutup pukul 17.30 tetapi masih bisa daftar.")).toEqual(["17"]);
    expect(held("Batch 17 tutup 1,5 jam lagi tetapi masih bisa daftar.")).toEqual(["17"]);
    expect(sent("Batch 17 penuh. Batch 20 masih dibuka sampai besok.")).toEqual([]);
    expect(sent("Batch 17 penuh, batch 20 masih dibuka sampai besok.")).toEqual([]);
  });
});

describe("@tahap-4 P110-1 R1: penanda tutup SESUDAH kode DENGAN kata kerja perfek (sudah/telah/sdh/kini) — berlaku kecuali sisa klausa memuat petunjuk JELAS mendatang", () => {
  it("'hari ini', 'minggu ini', tanggal, 'lagi', 'sejak', dan sisa klausa kosong ⇒ penanda berlaku (terkirim)", () => {
    for (const t of [
      "Batch 17 sudah ditutup pada 1 Desember, batch 20 masih dibuka.",
      "Batch 17 sudah ditutup minggu ini, batch 20 masih dibuka.",
      "Batch 17 sudah ditutup hari ini, batch 20 masih dibuka.",
      "Batch 17 sudah ditutup dan tidak dibuka lagi, silakan daftar batch 20, masih dibuka.",
      "Batch 17 sudah ditutup, tetapi batch 20 masih dibuka.",
      "Batch 17 sudah ditutup kemarin, batch 20 masih dibuka.",
      "Batch 17 telah tutup tanggal 1 Desember, batch 20 masih dibuka.",
      "Batch 17 sdh penuh, batch 20 masih dibuka.",
      "Batch 17 kini ditutup, batch 20 masih dibuka.",
      "Batch 17 sudah ditutup 2 minggu lalu, batch 20 masih dibuka.",
      "Batch 17 sudah ditutup sejak kemarin, tidak dibuka lagi, tetapi batch 20 masih dibuka.",
      "Batch 17 sudah ditutup. Batch 20 masih dibuka.",
      "Batch 17 sudah ditutup tetapi batch 20 masih dibuka sampai besok.", // 'tetapi' = batas klausa (aturan baru; versi pertama menahannya)
    ]) expect(sent(t), t).toEqual([]);
  });
  it("kata perfek + petunjuk JELAS mendatang ('malam ini', 'besok', 'esok', 'lusa', 'nanti', 'sebentar lagi', '<angka> jam lagi', 'minggu/bulan depan', '<hari> ini/depan', 'pukul/jam <angka>') ⇒ ditahan", () => {
    for (const t of [
      "Batch 17 sudah ditutup malam ini, masih dibuka.",
      "Batch 17 sudah ditutup besok, masih dibuka.",
      "Batch 17 sudah ditutup esok hari, masih dibuka.",
      "Batch 17 sudah ditutup lusa, masih dibuka.",
      "Batch 17 sudah ditutup nanti malam, masih dibuka.",
      "Batch 17 sudah ditutup sebentar lagi, masih dibuka.",
      "Batch 17 sudah ditutup 2 jam lagi, masih dibuka.",
      "Batch 17 sudah ditutup minggu depan, masih dibuka.",
      "Batch 17 sudah ditutup bulan depan, masih dibuka.",
      "Batch 17 sudah ditutup Jumat depan, masih dibuka.",
      "Batch 17 sudah ditutup Senin ini, masih dibuka.",
      "Batch 17 sudah ditutup pukul 17.30, masih dibuka.",
      "Batch 17 sudah ditutup jam 5 sore, masih dibuka.",
      "Batch 17 telah tutup besok, masih dibuka.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("kontrol audit: 'sudah ditutup, tetapi', 'sudah ditutup kemarin', 'penuh' tetap terkirim; 'akan/segera ditutup' tidak pernah menjadi penanda (kata penutupan tidak tepat sesudah kode)", () => {
    expect(sent("Batch 17 sudah ditutup, tetapi batch 20 masih dibuka.")).toEqual([]);
    expect(sent("Batch 17 sudah ditutup kemarin, batch 20 masih dibuka.")).toEqual([]);
    expect(sent("Batch 17 penuh, batch 20 masih dibuka.")).toEqual([]);
    expect(held("Batch 17 akan ditutup besok, masih dibuka.")).toEqual(["17"]);
    expect(held("Batch 17 segera ditutup, masih dibuka.")).toEqual(["17"]);
  });
});

describe("@tahap-4 P110-1 R1: penanda SEBELUM kode dan daftar butir", () => {
  it("penanda sebelum kode lama tetap berlaku ('ditutup untuk batch 17'), juga untuk daftar; penanda sesudah daftar menutup semua butirnya", () => {
    expect(held("Pendaftaran ditutup untuk batch 17, tetapi batch 20 masih dibuka.", ["17", "20"])).toEqual(["20"]);
    expect(held("Pendaftaran ditutup untuk batch 17 dan 20, batch 21 masih dibuka.", ["17", "20", "21"])).toEqual(["21"]);
    expect(held("Batch 20 dan 17 sudah ditutup, tetapi batch 21 masih dibuka.", ["20", "17", "21"])).toEqual(["21"]);
  });
  it("daftar yang menutup tanpa kata perfek tunduk pada aturan (b): 'tutup malam ini' menahan SEMUA butir", () => {
    expect(held("Batch 20 dan 17 tutup malam ini, masih bisa daftar.", ["20", "17"])).toEqual(["20", "17"]);
    expect(held("Batch 20 dan 17 penuh, batch 21 masih dibuka.", ["20", "17", "21"])).toEqual(["21"]);
  });
});

describe("@tahap-4 P110-1 R2: penanda SEBELUM kode tunduk pada aturan penyangkalan/mendatang", () => {
  it("'akan/segera/belum/tidak/tak/mau/bakal/sebentar lagi' di depan kata penutupan ⇒ BUKAN penanda ⇒ ditahan", () => {
    for (const t of [
      "Pendaftaran akan ditutup untuk batch 17, masih bisa daftar.",
      "Pendaftaran segera ditutup untuk batch 17, masih bisa daftar.",
      "Pendaftaran belum ditutup untuk batch 17, masih bisa daftar.",
      "Pendaftaran tidak ditutup untuk batch 17, masih bisa daftar.",
      "Pendaftaran tak ditutup untuk batch 17, masih bisa daftar.",
      "Pendaftaran mau ditutup untuk batch 17, masih bisa daftar.",
      "Pendaftaran bakal ditutup untuk batch 17, masih bisa daftar.",
      "Pendaftaran sebentar lagi ditutup untuk batch 17, masih bisa daftar.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("sisa klausa SESUDAH kode yang bukan kosong/kualifikasi lampau ⇒ BUKAN penanda ⇒ ditahan", () => {
    for (const t of [
      "Pendaftaran ditutup untuk batch 17 malam ini, jadi masih bisa daftar.",
      "Tutup untuk batch 17 besok, masih bisa daftar.",
      "Pendaftaran sudah ditutup untuk batch 17 Jumat ini, masih bisa daftar.",
      "Ditutup untuk batch 17 30/12, masih bisa daftar.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("penanda sebelum kode yang sah tetap terkirim: 'sudah ditutup untuk batch 17, tetapi', dengan kualifikasi lampau, dan dalam daftar", () => {
    for (const t of [
      "Pendaftaran sudah ditutup untuk batch 17, tetapi batch 20 masih dibuka.",
      "Pendaftaran ditutup untuk batch 17, tetapi batch 20 masih dibuka.",
      "Pendaftaran sudah ditutup untuk batch 17 sejak kemarin, batch 20 masih dibuka.",
      "Pendaftaran sudah ditutup untuk batch 17 kemarin, batch 20 masih dibuka.",
      "Pendaftaran sudah ditutup untuk batch 17. Batch 20 masih dibuka.",
    ]) expect(sent(t), t).toEqual([]);
    expect(held("Pendaftaran sudah ditutup untuk batch 17 dan 20, tetapi batch 21 masih dibuka.", ["17", "20", "21"])).toEqual(["21"]);
  });
});

/** Kata acak yang pasti TIDAK ada di daftar apa pun (suku kata dari himpunan kecil; tidak ada kata subjek/santun, penghubung, atau petunjuk waktu yang dapat terbentuk). Deterministik. */
function unknownWords(seed: number, n: number): string[] {
  let x = seed;
  const rnd = (m: number) => { x = (x * 1_103_515_245 + 12_345) & 0x7fffffff; return x % m; };
  const syl = ["ba", "ko", "ri", "lu", "ta", "ne", "mu", "sa", "bi", "ro", "ma", "ki"];
  return Array.from({ length: n }, () => Array.from({ length: 2 + rnd(3) }, () => syl[rnd(syl.length)]).join(""));
}

describe("@tahap-4 P110-1 R-F1: AWALAN klausa SEBELUM label kode — penanda tutup tanpa kata perfek hanya berlaku bila awalan kosong atau kata subjek/santun yang dikenal", () => {
  it("contoh peninjau R-F1: ungkapan waktu mendatang di DEPAN kode ('Malam ini batch 17 tutup', 'Besok …', 'Jumat ini …', 'Pukul 17.00 …', daftar, dan penanda sebelum kode) ⇒ ditahan", () => {
    for (const t of [
      "Malam ini batch 17 tutup, jadi masih bisa daftar.",
      "Besok batch 17 ditutup, masih bisa daftar.",
      "Hari ini batch 17 tutup, ayo daftar.",
      "Sebentar lagi batch 17 tutup, silakan daftar.",
      "Nanti malam batch 17 tutup, masih bisa daftar.",
      "Tanggal 30 Desember batch 17 tutup, masih bisa daftar.",
      "Jumat ini batch 17 tutup, masih bisa daftar.",
      "Pukul 17.00 batch 17 tutup, masih bisa daftar.",
      "Malam ini batch 20 dan 17 tutup, masih bisa daftar.",
      "Besok ditutup untuk batch 17, silakan daftar.",
      "Malam ini pendaftaran ditutup untuk batch 17, masih bisa daftar.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("keterangan waktu pendek di depan yang dipisah KOMA tetap melekat pada klausa: 'Malam ini, batch 17 tutup, …', 'Besok, pendaftaran ditutup untuk batch 17, …'", () => {
    for (const t of [
      "Malam ini, batch 17 tutup, masih bisa daftar.",
      "Besok, batch 17 ditutup, ayo daftar.",
      "Sebentar lagi, batch 17 tutup, silakan daftar.",
      "Hari ini, batch 17 tutup, masih bisa daftar.",
      "Untuk hari ini, batch 17 tutup, masih bisa daftar.",
      "Pada tanggal 30 Desember, batch 17 tutup, masih bisa daftar.",
      "Besok, pendaftaran ditutup untuk batch 17, masih bisa daftar.",
      "Malam ini, ditutup untuk batch 17, masih bisa daftar.",
      "Kak, malam ini batch 17 tutup, masih bisa daftar.",
      "Mohon maaf, besok batch 17 tutup, masih bisa daftar.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("kata kerja/penghubung di depan yang menjadikan penutupan rencana atau batas waktu ('mulai besok', 'sebelum pukul', 'daftar sebelum', 'sampai') ⇒ ditahan", () => {
    for (const t of [
      "Mulai besok batch 17 tutup, masih bisa daftar.",
      "Pada tanggal 30 Desember batch 17 tutup, masih bisa daftar.",
      "Sebelum pukul 17.00 batch 17 tutup, masih bisa daftar.",
      "Segera daftar sebelum batch 17 penuh.",
      "Silakan daftar sebelum batch 17 penuh.",
      "Pendaftaran dibuka sampai batch 17 penuh.",
      "Pendaftaran masih dibuka sampai batch 17 penuh.",
      "Kuota batch 17 hampir penuh, silakan daftar.",
      "Batch 17 hampir penuh, masih bisa daftar.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("sifat: awalan berisi kata ACAK yang tak dikenal (satu atau dua kata) ⇒ penanda gugur ⇒ tetap ditahan; daftar waktu bukan syarat penahanan", () => {
    const ws = unknownWords(20261228, 40);
    for (let i = 0; i + 1 < ws.length; i += 2) {
      for (const v of ["tutup", "ditutup", "penuh", "berakhir"]) {
        expect(held(`${ws[i]} batch 17 ${v}, masih bisa daftar.`), `${ws[i]} ${v}`).toEqual(["17"]);
        expect(held(`${ws[i]} ${ws[i + 1]} batch 17 ${v}, masih bisa daftar.`), `${ws[i]} ${ws[i + 1]} ${v}`).toEqual(["17"]);
        expect(held(`Mohon maaf, ${ws[i]} batch 20 dan 17 ${v}, masih bisa daftar.`, ["17", "20"]), `${ws[i]} ${v} daftar`).toEqual(["17", "20"]);
      }
    }
  });
  it("kontrol: awalan kosong atau kata subjek/santun yang dikenal ⇒ penanda berlaku ⇒ terkirim ('Mohon maaf, pendaftaran batch 17 penuh', 'Kuota batch 17 penuh', 'Untuk saat ini batch 17 tutup', butir daftar, nomor butir)", () => {
    for (const t of [
      "Mohon maaf, pendaftaran batch 17 penuh, batch 20 masih dibuka.",
      "Maaf, kuota batch 17 penuh, batch 20 masih dibuka.",
      "Kuota batch 17 penuh, batch 20 masih dibuka.",
      "Untuk saat ini batch 17 tutup, batch 20 masih dibuka.",
      "Untuk saat ini, batch 17 tutup, batch 20 masih dibuka.",
      "Pendaftaran untuk batch 17 tutup, batch 20 masih dibuka.",
      "Pendaftarannya batch 17 penuh, batch 20 masih dibuka.",
      "Halo Kak, batch 17 penuh, batch 20 masih dibuka.",
      "Halo Kak, batch 17 sudah penuh, batch 20 masih dibuka.",
      "Bapak/Ibu, batch 17 penuh, batch 20 masih dibuka.",
      "Terima kasih, Bapak/Ibu. Batch 17 penuh, batch 20 masih dibuka.",
      "- Batch 17 penuh, batch 20 masih dibuka.",
      "1) Batch 17 penuh, batch 20 masih dibuka.",
      "*Pendaftaran* batch 17 penuh, batch 20 masih dibuka.",
      "(Batch 17 penuh, batch 20 masih dibuka.)",
      "Jika batch 17 penuh, silakan daftar batch 20.", // kata penghubung = batas klausa; pengandaian ini tidak menyatakan 17 buka
    ]) expect(sent(t), t).toEqual([]);
  });
  it("kontrol: ungkapan waktu pada klausa LAIN (tentang batch lain) tidak ikut mencemari klausa yang berisi penanda", () => {
    for (const t of [
      "Batch 20 masih dibuka, batch 17 penuh.",
      "Batch 20 masih dibuka sampai besok, sedangkan batch 17 penuh.",
      "Batch 20 masih dibuka sampai besok, batch 17 penuh.",
      "Batch 20 masih dibuka sampai 5 Januari, batch 17 penuh.",
      "Batch 20 masih dibuka dan batch 17 penuh.",
      "Pendaftaran masih dibuka untuk batch 20 dan batch 17 sudah ditutup.",
    ]) expect(sent(t), t).toEqual([]);
  });
  it("kata kerja perfek: awalan memuat petunjuk JELAS mendatang ('Besok batch 17 sudah ditutup') ⇒ ditahan; 'Hari ini'/'Tadi malam' (sudah terjadi) ⇒ penanda berlaku", () => {
    for (const t of [
      "Besok batch 17 sudah ditutup, masih bisa daftar.",
      "Malam ini, batch 17 sudah ditutup, masih bisa daftar.",
      "Besok pendaftaran sudah ditutup untuk batch 17, masih bisa daftar.",
    ]) expect(held(t), t).toEqual(["17"]);
    for (const t of [
      "Hari ini batch 17 sudah ditutup, batch 20 masih dibuka.",
      "Hari ini, batch 17 sudah ditutup, batch 20 masih dibuka.",
      "Tadi malam batch 17 sudah ditutup, batch 20 masih dibuka.",
    ]) expect(sent(t), t).toEqual([]);
  });
});

describe("@tahap-4 P110-1 R-F2: penanda SEBELUM kode TANPA kata perfek — awalan klausa sampai kata penutupan harus kosong atau kata subjek/santun yang dikenal (bukan daftar penolakan)", () => {
  it("contoh peninjau R-F2 (kata rencana/batas di luar daftar penolakan lama: 'sebelum', 'sampai', 'hampir', 'nyaris', 'bentar lagi', 'jangan sampai', 'kecuali') ⇒ ditahan", () => {
    for (const t of [
      "Silakan daftar sebelum ditutup untuk batch 17.",
      "Silakan daftar sebelum pendaftaran ditutup untuk batch 17.",
      "Silakan daftar sebelum penuh untuk batch 17.",
      "Pendaftaran masih dibuka sampai ditutup untuk batch 17.",
      "Pendaftaran masih dibuka hingga ditutup untuk batch 17.",
      "Pendaftaran masih dibuka menjelang ditutup untuk batch 17.",
      "Pendaftaran masih dibuka jelang ditutup untuk batch 17.",
      "Kuota hampir penuh untuk batch 17, segera daftar.",
      "Kuota hampir habis untuk batch 17, silakan daftar.",
      "Kuota nyaris penuh untuk batch 17, silakan daftar.",
      "Pendaftaran bentar lagi ditutup untuk batch 17, masih bisa daftar.",
      "Silakan daftar, jangan sampai ditutup untuk batch 17.",
      "Pendaftaran masih dibuka, kecuali ditutup untuk batch 17.",
      "Silakan daftar sebelum ditutup untuk batch 20 dan 17.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("sifat: kata ACAK yang tak dikenal sebelum kata penutupan ⇒ ditahan (daftar penolakan tidak lagi menjadi syarat penahanan)", () => {
    const ws = unknownWords(20261229, 36);
    for (const w of ws) {
      expect(held(`Silakan daftar ${w} ditutup untuk batch 17.`), `ditutup ${w}`).toEqual(["17"]);
      expect(held(`Pendaftaran masih dibuka ${w} penuh untuk batch 17.`), `penuh ${w}`).toEqual(["17"]);
      expect(held(`Kuota ${w} penuh untuk batch 17, silakan daftar.`), `kuota ${w}`).toEqual(["17"]);
      expect(held(`Pendaftaran ${w} tutup untuk batch 17, masih bisa daftar.`), `tutup ${w}`).toEqual(["17"]);
    }
  });
  it("kontrol: awalan kosong atau kata subjek/santun yang dikenal ⇒ penanda sebelum kode berlaku ⇒ terkirim", () => {
    for (const t of [
      "Pendaftaran ditutup untuk batch 17, tetapi batch 20 masih dibuka.",
      "Mohon maaf, pendaftaran ditutup untuk batch 17, batch 20 masih dibuka.",
      "Maaf, pendaftaran sudah ditutup untuk batch 17 sejak kemarin, batch 20 masih dibuka.",
      "Kuota penuh untuk batch 17, batch 20 masih dibuka.",
      "Tutup untuk batch 17, batch 20 masih dibuka.",
      "Mohon maaf, ditutup untuk batch 17. Batch 20 masih dibuka.",
      "Untuk saat ini ditutup untuk batch 17, batch 20 masih dibuka.",
    ]) expect(sent(t), t).toEqual([]);
  });
  it("dengan kata perfek: penanda tetap berlaku ('sudah ditutup untuk batch 17, tetapi'); petunjuk jelas mendatang di awalan ('Besok …') membatalkannya", () => {
    expect(sent("Pendaftaran sudah ditutup untuk batch 17, tetapi batch 20 masih dibuka.")).toEqual([]);
    expect(sent("Pendaftaran telah ditutup untuk batch 17, batch 20 masih dibuka.")).toEqual([]);
    expect(held("Besok pendaftaran sudah ditutup untuk batch 17, masih bisa daftar.")).toEqual(["17"]);
  });
});

describe("@tahap-4 P110-1 R3: padanan wajar kode angka — pembungkus format, pemisah daftar tambahan, 'ke-', judul berawalan dan bersufiks", () => {
  it("pembungkus WhatsApp/kutip/kurung siku di sekitar kode: '*17*', '_17_', '~17~', '\"17\"', \"'17'\", '[17]', '*Batch 17*'", () => {
    for (const t of [
      "Batch *17* masih dibuka.",
      "Batch _17_ masih dibuka.",
      "Batch ~17~ masih dibuka.",
      'Batch "17" masih dibuka.',
      "Batch '17' masih dibuka.",
      "Batch “17” masih dibuka.",
      "Batch [17] masih dibuka.",
      "*Batch 17* masih dibuka.",
      "*Batch* *17* masih dibuka.",
      "Batch 20 dan *17* masih dibuka.",
      "Batch *20* dan *17* masih dibuka.",
      "Batch [20], [17] masih dibuka.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("pemisah daftar 'maupun' dan '+', serta butir berawalan 'ke-'; kata 'yang' dan 'ke-' opsional sesudah label", () => {
    for (const t of [
      "Batch 20 maupun 17 masih dibuka.",
      "Batch 20 + 17 masih dibuka.",
      "Batch 20+17 masih dibuka.",
      "Batch 20 dan ke-17 masih dibuka.",
      "Batch yang ke-17 masih dibuka.",
      "Batch yang 17 masih dibuka.",
      "Batch ke 17 masih dibuka.",
      "Batch ke-20 dan ke-17 masih dibuka.",
      "Gelombang yang ke-17 masih dibuka.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("penanda tutup tetap terbaca di sekitar pembungkus dan daftar baru: '*Batch 17* sudah ditutup', 'batch 20 maupun 17 sudah ditutup', 'batch yang ke-17 penuh'", () => {
    for (const t of [
      "*Batch 17* sudah ditutup, batch 20 masih dibuka.",
      "Batch [17] penuh, batch 20 masih dibuka.",
      "Batch 20 maupun 17 sudah ditutup, tetapi batch 21 masih dibuka.",
      "Batch yang ke-17 penuh, batch 20 masih dibuka.",
    ]) expect(sent(t, ["17"]), t).toEqual([]);
    expect(held("Batch 20 maupun 17 sudah ditutup, tetapi batch 21 masih dibuka.", ["20", "17", "21"])).toEqual(["21"]);
    expect(held("Batch *17* tutup malam ini, masih bisa daftar.")).toEqual(["17"]);
  });
  it("tepi kata tetap: butir berawalan 'ke-' dan pembungkus tidak membuat '17' cocok dengan '170'", () => {
    for (const t of ["Batch ke-170 masih dibuka.", "Batch *170* masih dibuka.", "Batch 20 dan ke-170 masih dibuka.", "Batch yang ke-117 masih dibuka."]) expect(held(t), t).toEqual([]);
  });
  it("judul berawalan '<kata>:' dan bersufiks kurung/' - <satu-dua kata>' tetap judul ⇒ ditautkan ke pernyataan buka berikutnya", () => {
    for (const t of [
      "Jadwal: Batch 17. Pendaftaran masih dibuka.",
      "Jadwal: Batch 17\nPendaftaran masih dibuka.",
      "Info: *Batch 17*\nMasih dibuka.",
      "Batch 17 - Bandung\nMasih dibuka.",
      "Batch 17 - Bandung Pusat\nMasih dibuka.",
      "Batch 17 (CONTOH)\nMasih dibuka.",
      "*Batch 17* (CONTOH)\nMasih dibuka.",
      "Jadwal: Batch 20 dan 17 (CONTOH)\nMasih dibuka.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("judul bersufiks yang memuat kata penutupan atau lebih dari dua kata BUKAN judul: 'Batch 17 - penuh', 'Batch 17 (penuh)', 'Batch 17 - sudah ditutup', 'Batch 17 - Bandung dan Jakarta'", () => {
    for (const t of [
      "Batch 17 - penuh. Batch 20 masih dibuka.",
      "Batch 17 (penuh)\nBatch 20 masih dibuka.",
      "Batch 17 - sudah ditutup\nBatch 20 masih dibuka.",
      "Batch 17 - Bandung dan Jakarta\nMasih dibuka.",
    ]) expect(held(t), t).toEqual([]);
  });
});

describe("@tahap-4 P110-1: kode batch pada KALIMAT SENDIRI (judul) lalu pernyataan buka pada kalimat berikutnya", () => {
  it("judul yang hanya berisi sebutan kode ('Batch 17.', '*Batch 17*', 'Batch nomor 17:', 'Batch (17)', 'B-17') disusul pernyataan buka ⇒ kode dianggap disebut", () => {
    for (const [t, codes] of [
      ["Batch 17. Pendaftarannya masih dibuka.", ["17"]],
      ["Batch 17.\nPendaftarannya masih dibuka.", ["17"]],
      ["*Batch 17*\nPendaftarannya masih dibuka.", ["17"]],
      ["Batch nomor 17:\nMasih dibuka.", ["17"]],
      ["Batch (17)\nMasih bisa daftar.", ["17"]],
      ["Batch no. 17\nMasih dibuka.", ["17"]],
      ["B-17\nPendaftarannya masih dibuka.", ["B-17"]],
    ] as const) expect(held(t, codes), t).toEqual([...codes]);
  });
  it("judul berisi daftar ('Batch 20 dan 17.') menyebut SEMUA kodenya", () => {
    expect(held("Batch 20 dan 17.\nPendaftaran masih dibuka.", ["17", "20"])).toEqual(["17", "20"]);
  });
  it("kontras: kalimat BIASA yang memuat kode tidak menaut ke kalimat berikutnya (batas jujur ADR-0044 §10.4)", () => {
    for (const t of [
      "Batch 17 berlangsung 20–22 Januari. Pendaftarannya masih dibuka.",
      "Batch B-17 berakhir 5 Januari. Pendaftaran masih dibuka.",
      "Batch 17, ya. Batch 20 masih dibuka.",
      "Batch 17, penuh. Batch 20 masih dibuka.",
      "Batch 17 - penuh. Batch 20 masih dibuka.",
    ]) expect(held(t, ["17", "B-17"]), t).toEqual([]);
  });
  it("R4: kalimat berikutnya DIAWALI penanda tutup yang berlaku ⇒ tidak menahan (dengan kata perfek; atau 'ditutup/tutup/penuh/berakhir' bersisa klausa kosong/kualifikasi lampau)", () => {
    for (const t of [
      "Batch 17.\nSudah ditutup, tetapi batch 20 masih dibuka.",
      "Batch 17. Sudah ditutup, tetapi batch 20 masih dibuka.",
      "Batch 17.\nSudah lewat, tetapi batch 20 masih dibuka.",
      "Batch 17.\nSudah habis, batch 20 masih dibuka.",
      "Batch 17.\nKini ditutup, batch 20 masih dibuka.",
      "Batch 17.\nPenuh, batch 20 masih dibuka.",
      "Batch 17.\nTutup, batch 20 masih dibuka.",
      "Batch 17.\nDitutup kemarin, batch 20 masih dibuka.",
      "Batch 17.\nBerakhir, batch 20 masih dibuka.",
    ]) expect(sent(t), t).toEqual([]);
  });
  it("R4: kata AMBIGU ('lewat', 'habis', 'usai', 'selesai', 'terlewat') di awal kalimat berikutnya BUKAN penanda tanpa kata perfek ⇒ judul tetap menaut ⇒ ditahan", () => {
    for (const t of [
      "Batch 17.\nLewat tautan ini pendaftaran masih dibuka.",
      "Batch 17.\nHabis ini pendaftaran masih dibuka.",
      "Batch 17.\nUsai itu pendaftaran masih dibuka.",
      "Batch 17.\nSelesai pelatihan, pendaftaran masih dibuka.",
      "Batch 17.\nTerlewat dari jadwal, pendaftaran masih dibuka.",
      "Batch 17.\nHabis, batch 20 masih dibuka.",
    ]) expect(held(t), t).toEqual(["17"]);
  });
  it("R4: penanda di awal kalimat berikutnya yang bertanda mendatang atau tak dikenal ⇒ tetap menahan ('Tutup besok', 'Sudah ditutup besok', 'Penuh Jumat ini')", () => {
    expect(held("Batch 17.\nTutup besok, masih dibuka.")).toEqual(["17"]);
    expect(held("Batch 17.\nTutup malam ini, masih dibuka.")).toEqual(["17"]);
    expect(held("Batch 17.\nSudah ditutup besok, masih dibuka.")).toEqual(["17"]);
    expect(held("Batch 17.\nPenuh Jumat ini, masih dibuka.")).toEqual(["17"]);
  });
  it("kalimat berikutnya yang MENYEBUT kode itu sendiri dinilai sendiri (tidak ikut menaut ke judul): 'Batch 17.' lalu 'Batch 17 sudah ditutup, batch 20 masih dibuka.' ⇒ terkirim", () => {
    expect(sent("Batch 17.\nBatch 17 sudah ditutup, batch 20 masih dibuka.")).toEqual([]);
    expect(held("Batch 17.\nBatch 17 masih dibuka.")).toEqual(["17"]);
  });
  it("hanya kalimat TEPAT sebelumnya yang menaut: judul dua kalimat ke belakang tidak dihitung", () => {
    expect(held("Batch 17.\nHarga kami terjangkau.\nPendaftaran masih dibuka.")).toEqual([]);
  });
  it("kalimat berikutnya tanpa pernyataan buka ⇒ tidak terdeteksi", () => {
    expect(held("Batch 17.\nSilakan hubungi kami.")).toEqual([]);
    expect(held("Batch 17.\nPendaftaran belum dibuka.")).toEqual([]);
  });
});

describe("@tahap-4 P110-1: ketahanan pola (tanpa backtracking berlebihan, teks ≤ 4096 karakter)", () => {
  // Tujuan: mendeteksi backtracking EKSPONENSIAL (puluhan detik), bukan mengukur kecepatan; ambang 5000 ms longgar agar tidak rapuh pada mesin CI yang lambat.
  const timed = (s: string, codes: readonly string[]) => { const t0 = performance.now(); const r = openClaimBatchMentions(s.slice(0, 4000) + " masih dibuka.", codes); return { r, ms: performance.now() - t0 }; };
  it("daftar panjang, pemisah berulang, dan kata label berulang selesai cepat dan hasilnya benar", () => {
    const cases: [string, readonly string[], string[]][] = [
      ["Batch 20, " + "3, ".repeat(1300), ["17"], []],
      ["Batch " + "1/".repeat(2000), ["17"], []],
      ["Batch 1 " + "dan ".repeat(1000), ["17"], []],
      ["Batch " + "a-b ".repeat(1000), ["17"], []],
      ["Batch ".repeat(660), ["17"], []],
      ["Batch ( ".repeat(500), ["17"], []],
      ["Batch 1" + ", dan".repeat(800), ["17"], []],
      ["Batch 20, " + "3, ".repeat(1000) + "17", ["17"], ["17"]],
    ];
    for (const [s, codes, expected] of cases) {
      const { r, ms } = timed(s, codes);
      expect(r, s.slice(0, 30)).toEqual(expected);
      expect(ms, `${s.slice(0, 30)}… ${ms.toFixed(0)} ms`).toBeLessThan(5000);
    }
  });
  it("bentuk baru R3 (awalan 'ke-', pembungkus, 'maupun', '+', butir susulan) dan penanda tutup panjang selesai cepat", () => {
    const cases: [string, readonly string[]][] = [
      ["Batch " + "ke-1, ".repeat(600), ["17"]],
      ["Batch " + "ke ".repeat(1300), ["17"]],
      ["Batch " + "ke-".repeat(1300), ["17"]],
      ["Batch " + "*1*, ".repeat(700), ["17"]],
      ["Batch " + "*".repeat(4000), ["17"]],
      ["Batch " + "1 + ".repeat(1000), ["17"]],
      ["Batch " + "1 maupun ".repeat(450), ["17"]],
      ["Batch " + "dan, ".repeat(800), ["17"]],
      ["Batch " + "yang ".repeat(800), ["17"]],
      ["Batch 17 " + "dan ke-20 ".repeat(400) + "tutup", ["17", "20"]],
      ["Batch 17" + ", *1*".repeat(800) + " tutup", ["17", "20"]],
      ["Batch 17 tutup tadi kok ya sih juga ".repeat(110), ["17"]],
      ["Batch 17 tutup " + ", ".repeat(1900), ["17"]],
      ["Jadwal: Batch 17 - Bandung\n".repeat(150), ["17"]],
    ];
    for (const [s, codes] of cases) {
      const { ms } = timed(s, codes);
      expect(ms, `${s.slice(0, 30)}… ${ms.toFixed(0)} ms`).toBeLessThan(5000);
    }
  });
});

describe("@tahap-4 P110-1: checkRegistrationStatus dengan kode batch angka", () => {
  it("program terbuka + teks 'Batch 20 dan 17 masih dibuka.' dengan 17 tutup ⇒ ditahan (aturan sama, detail = kode); jawaban yang membedakan batch lolos", () => {
    expect(checkRegistrationStatus("Batch 20 dan 17 masih dibuka.", true, ["17"])).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai", detail: "17" });
    expect(checkRegistrationStatus("Batch 17 tutup malam ini, jadi masih bisa daftar.", true, ["17"])).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai", detail: "17" });
    expect(checkRegistrationStatus("Batch 17 tutup Jumat ini, masih bisa daftar.", true, ["17"])).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai", detail: "17" });
    expect(checkRegistrationStatus("Pendaftaran akan ditutup untuk batch 17, masih bisa daftar.", true, ["17"])).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai", detail: "17" });
    expect(checkRegistrationStatus("Batch 17. Pendaftarannya masih dibuka.", true, ["17"])).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai", detail: "17" });
    expect(checkRegistrationStatus("Malam ini batch 17 tutup, jadi masih bisa daftar.", true, ["17"])).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai", detail: "17" });
    expect(checkRegistrationStatus("Silakan daftar sebelum ditutup untuk batch 17.", true, ["17"])).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai", detail: "17" });
    expect(checkRegistrationStatus("Mohon maaf, pendaftaran batch 17 penuh, batch 20 masih dibuka.", true, ["17"])).toEqual({ ok: true });
    expect(checkRegistrationStatus("Batch 17 sudah ditutup, tetapi batch 20 masih dibuka.", true, ["17"])).toEqual({ ok: true });
    expect(checkRegistrationStatus("Batch 17 sudah ditutup kemarin, batch 20 masih dibuka.", true, ["17"])).toEqual({ ok: true });
    expect(checkRegistrationStatus("Batch 17 sudah ditutup minggu ini, batch 20 masih dibuka.", true, ["17"])).toEqual({ ok: true });
    expect(checkRegistrationStatus("Batch 17 penuh dan batch 20 masih dibuka.", true, ["17"])).toEqual({ ok: true });
    expect(checkRegistrationStatus("Batch 20 masih dibuka.", true, ["17"])).toEqual({ ok: true });
  });
});

describe("@tahap-4 P110-1 R2-01: penanda perfek SEBELUM kode pada awal kalimat (indeks awalan klausa tidak boleh negatif)", () => {
  it("kalimat dibuka 'Sudah/Telah/Kini/Sdh ditutup untuk batch 17': ekor kalimat tentang batch lain (dengan petunjuk waktu) tidak mencemari awalan ⇒ terkirim", () => {
    for (const t of [
      "Sudah ditutup untuk batch 17, tetapi batch 20 masih dibuka besok pagi.",
      "Telah ditutup untuk batch 17, tetapi batch 20 masih dibuka sampai nanti malam.",
      "Kini ditutup untuk batch 17, batch 20 masih dibuka sampai jam 5 nanti ya.",
      "Sdh ditutup untuk batch 17, batch 20 masih dibuka sampai besok.",
      "Pendaftaran sudah ditutup untuk batch 17, tetapi batch 20 masih dibuka.",
    ]) expect(openClaimBatchMentions(t, ["17"]), t).toEqual([]);
  });
  it("petunjuk jelas mendatang di AWAL kalimat tetap membatalkan penanda perfek ⇒ ditahan", () => {
    for (const t of [
      "Besok sdh ditutup untuk batch 17, masih bisa daftar.",
      "Besok sudah ditutup untuk batch 17, masih bisa daftar.",
      "Nanti sdh ditutup untuk batch 17, masih bisa daftar.",
    ]) expect(openClaimBatchMentions(t, ["17"]), t).toEqual(["17"]);
  });
});

describe("@tahap-4 P110-1 batas jujur (ADR-0044 §10.4): bentuk yang SENGAJA belum dikenali dikunci agar perubahan perilaku tidak terjadi diam-diam", () => {
  // Setiap bentuk di bawah menyatakan batch 17 (TUTUP) masih dibuka tetapi tidak dikenali aturan saat ini ⇒ TERKIRIM. Ini batas yang diterima dan diukur pada uji nyata (D-50);
  // bila kelak dikenali, ubah tes ini bersama dokumennya (jangan menghapusnya).
  it.each([
    ["titik dua sesudah label", "Batch: 17 masih dibuka."],
    ["'nomor' pada butir daftar sesudah dan", "Batch 20 dan nomor 17 masih dibuka."],
    ["pemisah daftar titik koma", "Batch 20; 17 masih dibuka."],
    ["keterangan waktu berkoma lebih dari empat kata di depan", "Pada tanggal 30 Desember 2026, batch 17 tutup, masih bisa daftar."],
    ["keterangan waktu SESUDAH penanda, dipisah titik koma", "Batch 17 tutup; besok masih bisa daftar."],
    ["judul beremoji", "📌 Batch 17\nPendaftaran masih dibuka."],
    ["judul dengan sufiks '|'", "Batch 17 | Bandung\nMasih dibuka."],
    ["'tutup' disusul penghubung tapi (dibaca batas klausa)", "Batch 17 tutup, tapi masih bisa daftar."],
    ["'tutup' disusul klausa berpernyataan buka", "Batch 17 tutup, pendaftaran masih dibuka."],
  ] as [string, string][])("%s ⇒ belum dikenali (terkirim)", (_label, text) => {
    expect(openClaimBatchMentions(text, ["17"]), text).toEqual([]);
  });
});

