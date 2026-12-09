/** @tahap-4 Eskalasi terstruktur (butir 12; ADR-0024): unit murni — ringkasan Agent Spec, pembacaan data model, pesan pengantar per alasan, pemetaan alasan. */
import { describe, expect, it } from "vitest";
import { ESCALATION_REASONS, INTRO_DEFAULT, agentConfigV1, introProblem, publishChecks, parseConfig, renderIntro } from "@/modules/ai-agents";
import { parseModelOutput, validateContentOnly } from "@/modules/automation/ai-output";
import { NOT_GIVEN, PRIORITAS, SEGMEN, TAGS, buildSummary, cleanValue, formatSummaryLine } from "@/modules/automation/escalation-summary";
import { escalationReasonFor } from "@/modules/automation/ai-reply";
import { maskAllowed } from "@/modules/automation/output-guard";

describe("@tahap-4 eskalasi: ringkasan format Agent Spec (J8-08)", () => {
  it("tanpa data model: semua kolom 'belum diberikan'; pemicu/status/tag/prioritas ditentukan KODE", () => {
    const s = buildSummary({ reason: "minta_manusia" });
    expect(Object.values(s.fields).every((v) => v === NOT_GIVEN)).toBe(true);
    expect(s).toMatchObject({ pemicu: "Minta berbicara dengan manusia", status: "ESKALASI", tag: NOT_GIVEN, prioritas: NOT_GIVEN, catatan: NOT_GIVEN });
    expect(formatSummaryLine(s).split(" | ")).toHaveLength(15);
  });
  it("membersihkan nilai: satu baris, pemisah | diganti, karakter kontrol/tak terlihat dibuang, dipotong; kosong/'-'/null → belum diberikan", () => {
    expect(cleanValue("Budi\nSantoso | PT X​\u0007")).toBe("Budi Santoso / PT X");
    expect(cleanValue("a".repeat(500), 50)).toHaveLength(50);
    for (const v of ["", "   ", "-", "—", "null", "tidak ada", "N/A", null, undefined, 12]) expect(cleanValue(v), String(v)).toBe(NOT_GIVEN);
    const s = buildSummary({ reason: "default", data: { nama: "Budi | Santoso\n[sisipan]", kota: "Bandung" }, lastQuestion: "tidak dipakai" });
    expect(s.fields.nama).toBe("Budi / Santoso [sisipan]");
    expect(formatSummaryLine(s).split(" | ")).toHaveLength(15); // `|` dari pelanggan tidak merusak format
  });
  it("segmen/tag/prioritas hanya nilai yang dikenal Agent Spec; selain itu belum diberikan", () => {
    expect(buildSummary({ reason: "lead_b2b", data: { segmen: "hotel", tag: "lead_inhouse", prioritas: "p1" } })).toMatchObject({ tag: "LEAD_INHOUSE", prioritas: "P1" });
    expect(buildSummary({ reason: "lead_b2b", data: { segmen: "hotel" } }).fields.segmen).toBe("HOTEL");
    expect(buildSummary({ reason: "lead_b2b", data: { segmen: "ngawur", tag: "APA_SAJA", prioritas: "P9" } })).toMatchObject({ tag: NOT_GIVEN, prioritas: NOT_GIVEN });
    expect(buildSummary({ reason: "lead_b2b", data: { segmen: "ngawur" } }).fields.segmen).toBe(NOT_GIVEN);
    for (const x of [...SEGMEN, ...TAGS, ...PRIORITAS]) expect(typeof x).toBe("string");
  });
  it("tag dari alasan pasti mengalahkan usulan model (waitlist→WAITLIST, keluhan→KELUHAN); LEAD_* dan prioritas hanya untuk lead_b2b", () => {
    expect(buildSummary({ reason: "waitlist", data: { tag: "LEAD_INHOUSE" } }).tag).toBe("WAITLIST");
    expect(buildSummary({ reason: "keluhan", data: { tag: "WAITLIST" } }).tag).toBe("KELUHAN");
    expect(buildSummary({ reason: "komersial", data: { tag: "LEAD_INHOUSE", prioritas: "P1" } })).toMatchObject({ tag: NOT_GIVEN, prioritas: NOT_GIVEN });
    expect(buildSummary({ reason: "lead_b2b", data: { tag: "WAITLIST" } }).tag).toBe(NOT_GIVEN);
    // audit P-8: akhir alur HACCP dapur mewajibkan LEAD_INHOUSE (+ prioritas)
    expect(buildSummary({ reason: "haccp_akhir", data: { tag: "LEAD_INHOUSE", prioritas: "P2" } })).toMatchObject({ tag: "LEAD_INHOUSE", prioritas: "P2" });
    expect(buildSummary({ reason: "haccp_akhir", data: { tag: "WAITLIST", prioritas: "P9" } })).toMatchObject({ tag: NOT_GIVEN, prioritas: NOT_GIVEN });
    expect(buildSummary({ reason: "haccp_akhir" })).toMatchObject({ tag: NOT_GIVEN, prioritas: NOT_GIVEN });
  });
  it("pertanyaan terakhir: dari model; bila kosong memakai pesan pelanggan terakhir (dipotong 300)", () => {
    expect(buildSummary({ reason: "default", data: { pertanyaanTerakhir: "Berapa biayanya?" }, lastQuestion: "lain" }).fields.pertanyaanTerakhir).toBe("Berapa biayanya?");
    expect(buildSummary({ reason: "default", lastQuestion: "x".repeat(900) }).fields.pertanyaanTerakhir).toHaveLength(300);
  });
  it("pelanggan diam (D-31): status TIDAK_ADA_RESPON, prioritas P3, tanpa tag", () => {
    expect(buildSummary({ reason: "tidak_ada_respon", status: "TIDAK_ADA_RESPON" })).toMatchObject({ status: "TIDAK_ADA_RESPON", prioritas: "P3", tag: NOT_GIVEN, pemicu: expect.stringContaining("24 jam") });
  });
});

describe("@tahap-4 eskalasi: keluaran model", () => {
  it("data ringkasan dibaca (kunci snake_case → camelCase); bentuk data yang salah TIDAK membatalkan eskalasi", () => {
    const ok = parseModelOutput('{"keputusan":"eskalasi","alasan":"lead_b2b","ringkasan":"in house","data":{"nama":"Budi","jenis_organisasi":"Hotel","kode_program":"HR","pertanyaan_terakhir":"in house?","tag":"LEAD_INHOUSE","prioritas":"P2"}}');
    expect(ok).toMatchObject({ kind: "eskalasi", alasan: "lead_b2b", data: { nama: "Budi", jenisOrganisasi: "Hotel", kodeProgram: "HR", pertanyaanTerakhir: "in house?", tag: "LEAD_INHOUSE", prioritas: "P2" } });
    for (const bad of ['"data":"bukan objek"', '"data":{"nama":123}', '"data":[1,2]', '"data":{"nama":"' + "x".repeat(500) + '"}']) {
      expect(parseModelOutput(`{"keputusan":"eskalasi","alasan":"keluhan",${bad}}`), bad).toMatchObject({ kind: "eskalasi", alasan: "keluhan" });
    }
  });
  it("pemetaan alasan teknis → alasan eskalasi (menentukan tim dan teks pengantar)", () => {
    expect(escalationReasonFor("eskalasi_model:keluhan")).toBe("keluhan");
    expect(escalationReasonFor("eskalasi_model:tanya_identitas")).toBe("tanya_identitas");
    expect(escalationReasonFor("eskalasi_model:ngawur")).toBe("default");
    expect(escalationReasonFor("batas_balasan_ai")).toBe("batas_balasan_ai");
    expect(escalationReasonFor("validasi:identitas_diri")).toBe("tanya_identitas");
    expect(escalationReasonFor("validasi:janji_komersial")).toBe("komersial");
    expect(escalationReasonFor("tautan:jadwal_tidak_layak")).toBe("waitlist");
    expect(escalationReasonFor("brief:jadwal_tidak_layak")).toBe("waitlist");
    for (const r of ["validasi:terlalu_banyak_kalimat", "galat_model:timeout", "keluaran_tidak_valid:bukan_json", "tautan:batch_ambigu", "brief:tanpa_template"]) expect(escalationReasonFor(r), r).toBe("default");
  });
});

describe("@tahap-4 eskalasi: pesan pengantar per alasan (D-15/D-30)", () => {
  it("setiap alasan punya teks bawaan yang lolos aturan sendiri: tanpa janji waktu, tautan, nominal, kontak; hanya {tim}", () => {
    expect(Object.keys(INTRO_DEFAULT).sort()).toEqual([...ESCALATION_REASONS].sort());
    for (const r of ESCALATION_REASONS) {
      const t = INTRO_DEFAULT[r];
      expect(introProblem(t), r).toBeNull();
      const out = renderIntro(r, "Tim Admisi");
      expect(out, r).not.toMatch(/[{}]/);
      expect(maskAllowed(out, { rows: [], valuesAllowed: false }).ok, r).toBe(true);
      expect(validateContentOnly(out, { trustedTemplate: true }).ok, r).toBe(true);
    }
    expect(renderIntro("default", "Tim Kemitraan")).toContain("tim Tim Kemitraan");
    expect(renderIntro("waitlist", "Tim Admisi")).not.toContain("Tim Admisi");
  });
  it("pesan buatan pemilik: sah dipakai; tidak sah (janji waktu, tautan, nominal, kontak, penanda asing) → bawaan", () => {
    expect(renderIntro("default", "Tim A", "Baik, kami teruskan ke tim {tim} ya.")).toBe("Baik, kami teruskan ke tim Tim A ya.");
    for (const bad of ["Dibalas dalam 2 jam", "Maksimal 2 jam kerja", "Segera dihubungi", "Lihat https://x.id", "Biaya Rp1.000", "Hubungi 0811 2222 3333", "a@b.co", "Halo {nama}", "x".repeat(301), "  "]) { // guard-operational:allow-g3 — nomor karangan
      expect(introProblem(bad), bad).not.toBeNull();
      expect(renderIntro("default", "Tim A", bad), bad).toBe(INTRO_DEFAULT.default.replace("{tim}", "Tim A"));
    }
  });
  it("konfigurasi agent: pesan per alasan opsional; pesan tidak sah menghalangi penerbitan", () => {
    const team = "11111111-1111-4111-8111-111111111111";
    const base = { skema: "agent-v1", peran: "Admisi", bahasa: "Bahasa Indonesia", sapaan: "Bapak/Ibu", instruksi: "Jawab dari sumber.", eskalasi: [{ alasan: "default", timId: team }], teksTanyaNamaKota: "Halo Bapak/Ibu, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?", teksTanyaNamaKotaUlang: "Mohon maaf, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?" };
    expect(agentConfigV1.safeParse({ ...base, eskalasi: [{ alasan: "default", timId: team, pesan: "Kami teruskan ke tim {tim}." }] }).success).toBe(true);
    expect(agentConfigV1.safeParse({ ...base, eskalasi: [{ alasan: "default", timId: team, pesan: "x".repeat(301) }] }).success).toBe(false);
    const parsed = parseConfig({ ...base, eskalasi: [{ alasan: "default", timId: team }, { alasan: "keluhan", timId: team, pesan: "Dibalas dalam 1 jam." }] });
    expect(publishChecks(parsed, new Set([team])).problems.some((p) => p.includes("Keluhan") && p.includes("menjanjikan waktu"))).toBe(true);
  });
});
