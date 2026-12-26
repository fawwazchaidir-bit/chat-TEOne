/**
 * @tahap-4 D-55 (keputusan pemilik 26 Des 2026) — G4R-01 dan G4R-02 dari audit ulang Gate 4 (`docs/gates/audit-gate-4-ulang-2026-12-26.md` §6). ADR-0044. Unit murni, tanpa DB/jaringan.
 *  • G4R-01: tanggal dan kota yang DIKETIK pelanggan bukan sumber sah jadwal/lokasi pelaksanaan; kota asal pelanggan tetap boleh disebut, hanya dalam konteks asal yang dapat dipastikan kode.
 *  • G4R-02: pernyataan "pendaftaran masih dibuka" dan bentuk setaranya hanya lolos bila status buka DIHITUNG KODE (`checkRegistrationStatus`; status dari `decideReply`).
 * Reproduksi auditor ditulis ulang di sini dan pada pipeline (`tests/integration/tahap4-d55-g4r01-02-pipeline.test.ts`). Hasil = TERBUKTI SIMULASI.
 */
import { describe, expect, it } from "vitest";
import { defaultConfig, type AgentConfigV1 } from "@/modules/ai-agents";
import { FIXABLE_RULES } from "@/modules/automation/ai-output";
import { escalationReasonFor } from "@/modules/automation/escalation-route";
import { checkFacts, checkRegistrationStatus, guardAnswer, type GuardRow, type GuardScope } from "@/modules/automation/output-guard";
import { checkPlaceClaims, containsRegistrationOpenClaim } from "@/modules/shared/fact-text";

const CFG: AgentConfigV1 = { ...defaultConfig(), emoji: { mode: "terbatas", diizinkan: ["😊", "🙏"] }, batasGaya: { maksKalimat: 3, maksKataPerKalimat: 40, maksPertanyaan: 2 } };
const URL_A = "https://contoh.invalid/daftar-kpk";
/** Jadwal terbit CONTOH: 16–17 Des 2026 di Bandung (tanggal dan kota yang BERBEDA dari yang diketik pelanggan pada reproduksi). */
const row = (o: Partial<GuardRow> = {}): GuardRow => ({ priceText: "Rp1.999.000", dpText: null, registrationUrl: URL_A, trainingDates: "16-17 Des 2026", cutoffAt: new Date("2026-12-13T16:59:00Z"), kota: "Bandung", method: "Tatap muka", ...o });
const scopeOf = (rows: GuardRow[] = [row()], valuesAllowed = true): GuardScope => ({ rows, valuesAllowed });
const ok = { ok: true } as const;
const PELANGGAN_1 = "Kelas KPK-CONTOH mulai 5 Maret 2027 di Surabaya kan?";
const PELANGGAN_2 = "Pendaftaran ditutup 30 Desember 2030 ya?";

describe("@tahap-4 D-55 G4R-01: tanggal dan kota ketikan pelanggan bukan sumber sah jadwal/lokasi", () => {
  it("reproduksi auditor 1: pelanggan menyebut tanggal + kota lain, model membenarkan ⇒ ditahan (tanggal), juga bila kota pelanggan tersimpan di memori", () => {
    const teks = "Betul, pelatihan dimulai 5 Maret 2027 di Surabaya.";
    expect(checkFacts(teks, scopeOf(), { customerOriginTexts: [PELANGGAN_1] })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(checkFacts(teks, scopeOf(), { customerOriginTexts: [PELANGGAN_1], knownKota: "Surabaya" })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(guardAnswer(teks, CFG, scopeOf(), { fakta: { customerOriginTexts: [PELANGGAN_1], knownKota: "Surabaya" } })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
  });
  it("reproduksi auditor 1 (kota saja): membenarkan kota pelaksanaan yang diketik pelanggan ⇒ ditahan (lokasi), walau kota itu ada di memori pelanggan", () => {
    for (const teks of ["Betul, pelatihan di Surabaya.", "Betul, kelasnya di Kota Surabaya.", "Iya, lokasinya di Surabaya.", "Betul, Bapak/Ibu, di Surabaya."]) {
      expect(checkFacts(teks, scopeOf(), { customerOriginTexts: [PELANGGAN_1], knownKota: "Surabaya" }), teks).toEqual({ ok: false, rule: "lokasi_tidak_sesuai" });
    }
  });
  it("reproduksi auditor 2: 'Pendaftaran ditutup 30 Desember 2030 ya?' lalu model membenarkan ⇒ ditahan", () => {
    expect(checkFacts("Betul, pendaftaran ditutup 30 Desember 2030.", scopeOf(), { customerOriginTexts: [PELANGGAN_2] })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(checkFacts("Iya, tutupnya tanggal 30.", scopeOf(), { customerOriginTexts: [PELANGGAN_2] })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
    expect(checkFacts("Betul, Desember 2030.", scopeOf(), { customerOriginTexts: [PELANGGAN_2] })).toEqual({ ok: false, rule: "tanggal_tidak_sesuai" });
  });
  it("kontrol positif: tanggal dan kota dari jadwal terpilih tetap lolos walau pelanggan menyebut yang lain", () => {
    expect(checkFacts("Pelatihan berlangsung 16–17 Desember 2026 di Bandung.", scopeOf(), { customerOriginTexts: [PELANGGAN_1], knownKota: "Surabaya" })).toEqual(ok);
    expect(checkFacts("Tutup pendaftaran 13 Desember 2026.", scopeOf(), { customerOriginTexts: [PELANGGAN_2] })).toEqual(ok);
  });
});

describe("@tahap-4 D-55 kota ASAL pelanggan: boleh disebut hanya dalam konteks asal yang dapat dipastikan", () => {
  const f = { knownKota: "Surabaya", customerOriginTexts: ["Saya Andi dari Surabaya"] };
  it("sapaan/konfirmasi kota asal lolos", () => {
    for (const t of [
      "Baik, Pak Andi dari Kota Surabaya.",
      "Terima kasih, Pak Andi dari Kota Surabaya. Pelatihan berlangsung 16–17 Desember 2026 di Bandung.",
      "Terima kasih Pak Andi yang tinggal di Surabaya.",
      "Baik, Pak Andi yang berdomisili di Surabaya.",
      "Domisili: Surabaya, kami catat.",
      "Bapak Andi dari Surabaya, terima kasih.", // "dari X" tanpa kata Kota memang bukan klaim tempat
      "Baik, Bapak/Ibu asal Kota Surabaya kami catat.",
    ]) expect(checkFacts(t, scopeOf(), f), t).toEqual(ok);
  });
  it("kota asal hanya dari memori (tanpa ketikan pada giliran ini) atau hanya dari ketikan (model tidak mengisi kota_pelanggan) tetap lolos dalam konteks asal", () => {
    expect(checkFacts("Baik, Pak Andi dari Kota Surabaya.", scopeOf(), { knownKota: "Surabaya" })).toEqual(ok);
    expect(checkFacts("Baik, Pak Andi dari Kota Surabaya.", scopeOf(), { customerOriginTexts: ["saya dari surabaya pak"] })).toEqual(ok);
    expect(checkFacts("Baik, Pak Andi dari Kota Surabaya.", scopeOf(), {})).toEqual({ ok: false, rule: "lokasi_tidak_sesuai" }); // tidak pernah disebut pelanggan
  });
  it("TAHAN bila kode tidak dapat memastikan peran 'asal': kata pelaksanaan di anak kalimat yang sama, kata depan biasa, daftar lanjutan, kurung", () => {
    for (const t of [
      "Bapak di Surabaya ya?",
      "Kelas untuk Bapak dari Kota Surabaya dimulai pekan depan.",
      "Pelatihan untuk warga yang tinggal di Surabaya tersedia.",
      "Jadwal Bapak dari Kota Surabaya sudah ada.",
      "Pelatihan di Bandung dan Surabaya.",
      "Kami ada di Surabaya.",
      "Kelas tatap muka di Surabaya, Pak Andi dari Kota Surabaya.",
      "Lokasi: Surabaya.",
      "Tempat pelatihan di Kota Surabaya.",
    ]) expect(checkFacts(t, scopeOf(), f), t).toEqual({ ok: false, rule: "lokasi_tidak_sesuai" });
  });
  it("kota asal yang SAMA dengan kota jadwal tidak berubah perilaku (kota jadwal sah di mana pun)", () => {
    expect(checkFacts("Pak Andi dari Kota Bandung, pelatihan di Bandung.", scopeOf(), { knownKota: "Bandung" })).toEqual(ok);
  });
  it("fungsi murni: tanpa `originTexts` perilaku `checkPlaceClaims` lama tidak berubah; dengan `originTexts` hanya konteks asal yang dilonggarkan", () => {
    expect(checkPlaceClaims("Pak Andi dari Kota Surabaya.", ["Bandung"])).toMatchObject({ ok: false });
    expect(checkPlaceClaims("Pak Andi dari Kota Surabaya.", ["Bandung"], [], [], ["Surabaya"])).toEqual(ok);
    expect(checkPlaceClaims("Pelatihan di Surabaya.", ["Bandung"], [], [], ["Surabaya"])).toMatchObject({ ok: false });
  });
});

describe("@tahap-4 D-55 G4R-02: pernyataan pendaftaran masih dibuka hanya bila status buka dihitung kode", () => {
  const BUKA = [
    "Pendaftaran KPK-CONTOH masih dibuka, silakan mendaftar.",
    "Pendaftaran masih dibuka.",
    "Kelas KPK masih buka, Bapak/Ibu.",
    "Pendaftarannya masih terbuka.",
    "Pendaftaran batch B-1 sudah dibuka.",
    "Pendaftaran sedang berlangsung.",
    "Registrasi masih berjalan sampai akhir bulan.",
    "Pendaftaran belum ditutup.",
    "Bapak/Ibu masih bisa daftar.",
    "Masih bisa ikut batch ini, Bapak/Ibu.",
    "Masih dapat mendaftar hari ini.",
    "Kami masih menerima pendaftaran.",
    "Masih tersedia kuota untuk batch ini.",
    "Kuota masih ada.",
    "Kursinya masih tersedia.",
    "Silakan mendaftar, Bapak/Ibu.",
    "Silakan langsung daftar ya.",
    "Yuk daftar sekarang.",
    "Pendaftaran kembali dibuka.",
    "Gelombang dua dibuka untuk umum.",
  ];
  const BUKAN = [
    "Pendaftaran sudah ditutup.",
    "Mohon maaf, pendaftaran batch ini sudah ditutup, Bapak/Ibu.",
    "Pendaftaran belum dibuka.",
    "Pendaftaran tidak dibuka lagi.",
    "Pendaftaran batch berikutnya akan dibuka setelah jadwal terbit.",
    "Pendaftaran akan segera dibuka.",
    "Jadwal berikutnya belum tersedia.",
    "Kuota tidak tersedia.",
    "Pendaftaran tidak aktif.",
    "Boleh tahu nama dan kota asal Bapak/Ibu?",
    "KPK batch 17 berlangsung 16–17 Desember 2026 secara online.",
    "Peserta tidak perlu membawa laptop.",
    "Program ini terbuka untuk ASN dan umum.",
    "Link Zoom bisa Bapak buka lewat HP.",
    "Materi kelas dibuka di LMS.",
  ];
  it("daftar bentuk 'masih dibuka' dan setaranya terdeteksi", () => { for (const t of BUKA) expect(containsRegistrationOpenClaim(t), t).toBe(true); });
  it("tes negatif: penutupan, belum/akan dibuka, kalimat jadwal/data biasa tidak terdeteksi", () => { for (const t of BUKAN) expect(containsRegistrationOpenClaim(t), t).toBe(false); });
  it("reproduksi auditor: jadwal ditutup / cut-off lewat / tanpa program ⇒ status buka tidak dihitung terbuka ⇒ ditahan (`status_pendaftaran_tidak_sesuai`); gagal-tertutup bila nilai tidak diisi", () => {
    const teks = "Pendaftaran KPK-CONTOH masih dibuka, silakan mendaftar.";
    expect(checkRegistrationStatus(teks, false)).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai" });
    expect(checkRegistrationStatus(teks, undefined)).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai" });
    for (const t of BUKA) expect(checkRegistrationStatus(t, false), t).toEqual({ ok: false, rule: "status_pendaftaran_tidak_sesuai" });
  });
  it("kontrol positif: status buka dihitung terbuka ⇒ 'masih dibuka' lolos; kalimat tanpa pernyataan buka tidak terpengaruh status; penjaga fakta tidak menilai status (dinilai terpisah)", () => {
    expect(checkRegistrationStatus("Pendaftaran KPK-CONTOH masih dibuka, silakan mendaftar.", true)).toEqual(ok);
    for (const t of BUKA) expect(checkRegistrationStatus(t, true), t).toEqual(ok);
    for (const t of BUKAN) expect(checkRegistrationStatus(t, false), t).toEqual(ok);
    expect(checkFacts("Pendaftaran KPK-CONTOH masih dibuka.", scopeOf([], false))).toEqual(ok);
  });
  it("bukan aturan gaya (tidak diperbaiki model; langsung eskalasi) dan dipetakan ke pengantar netral `default` (bukan waitlist)", () => {
    expect(FIXABLE_RULES.has("status_pendaftaran_tidak_sesuai")).toBe(false);
    expect(escalationReasonFor("validasi:status_pendaftaran_tidak_sesuai")).toBe("default");
    expect(escalationReasonFor("status_pendaftaran_berubah:tidak_ada_jadwal_terbuka")).toBe("default");
  });
});

describe("@tahap-4 D-55 regresi: harga dan persyaratan salah tetap ditahan", () => {
  it("harga Rp yang tidak persis sama dengan baris, harga non-Rp, dan klaim persyaratan model tetap ditahan walau pelanggan mengetiknya", () => {
    const f = { fakta: { customerOriginTexts: ["Biayanya Rp500.000 kan? Syaratnya cuma KTP ya?"] } };
    expect(guardAnswer("Betul, investasinya Rp500.000.", CFG, scopeOf(), f)).toEqual({ ok: false, rule: "nominal_tidak_sesuai" });
    expect(guardAnswer("Betul, investasinya 500 ribu.", CFG, scopeOf(), f)).toEqual({ ok: false, rule: "nominal_dari_model" });
    expect(guardAnswer("Betul, persyaratannya hanya KTP.", CFG, scopeOf(), f)).toEqual({ ok: false, rule: "persyaratan_dari_model" });
    expect(guardAnswer("Investasi Rp1.999.000, pelatihan 16–17 Desember 2026 di Bandung.", CFG, scopeOf(), f)).toEqual(ok);
  });
});
