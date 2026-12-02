/** @tahap-4 D-42 (ADR-0025): unit murni — normalisasi nomor staf, parameter template (tanpa data pelanggan), bentuk payload Meta. */
import { describe, expect, it } from "vitest";
import { notifyParams, shortRef } from "@/modules/automation/escalation-notify";
import { normalizeStaffNumber } from "@/modules/teams/notify-contacts";
import { buildStaffTemplate, templateParam } from "@/modules/whatsapp-adapter";
// Nomor KARANGAN (bukan nomor nyata); satu baris per nilai agar pengecualian guard G3 tetap per baris dan hanya di tests/.
const A = "6281290000001"; // guard-operational:allow-g3 — nomor karangan
const A_FMT = "+62 812-9000-0001"; // guard-operational:allow-g3 — nomor karangan
const B = "6281290000002"; // guard-operational:allow-g3 — nomor karangan
const B_FMT = "(62) 812 9000 0002"; // guard-operational:allow-g3 — nomor karangan
const LOCAL0 = "081290000001"; // guard-operational:allow-g3 — nomor karangan
const TOO_LONG = "62812900000012345678"; // guard-operational:allow-g3 — nomor karangan
const SHORT_X = "62812x900001"; // guard-operational:allow-g3 — nomor karangan


describe("@tahap-4 notifikasi eskalasi: nomor staf", () => {
  it("menerima spasi/tanda hubung/kurung/+; menolak awalan 0, non-digit, terlalu pendek/panjang", () => {
    expect(normalizeStaffNumber(A_FMT)).toBe(A);
    expect(normalizeStaffNumber(B_FMT)).toBe(B);
    for (const bad of [LOCAL0, "abc", "62", TOO_LONG, "", "+0", SHORT_X]) expect(() => normalizeStaffNumber(bad), bad).toThrow();
  });
});

describe("@tahap-4 notifikasi eskalasi: parameter dan payload template", () => {
  it("parameter = alasan (label), nama tim, referensi pendek percakapan; TIDAK memuat nama/nomor/isi pelanggan", () => {
    const conv = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    expect(shortRef(conv)).toBe("0A1B2C3D");
    const p = notifyParams("keluhan", "Tim Admisi", conv);
    expect(p).toEqual(["Keluhan", "Tim Admisi", "0A1B2C3D"]);
    expect(notifyParams("alasan_tak_dikenal", "Tim", conv)[0]).toBe("alasan_tak_dikenal");
  });
  it("templateParam: satu baris, tanpa tab/baris baru (aturan Meta), dipotong 120, kosong → '-'", () => {
    expect(templateParam("a\nb\t c   d")).toBe("a b c d");
    expect(templateParam("x".repeat(500))).toHaveLength(120);
    expect(templateParam("   ")).toBe("-");
  });
  it("payload: type template, nama + kode bahasa, komponen badan berisi parameter teks berurutan; tanpa parameter → tanpa komponen", () => {
    const j = buildStaffTemplate({ to: A, name: "eskalasi_tim", language: "id", bodyParams: ["Keluhan", "Tim Admisi", "0A1B2C3D"], opaque: "ntf-1" }) as Record<string, unknown>;
    expect(j).toMatchObject({ to: A, type: "template", template: { name: "eskalasi_tim", language: { code: "id" }, components: [{ type: "body", parameters: [{ type: "text", text: "Keluhan" }, { type: "text", text: "Tim Admisi" }, { type: "text", text: "0A1B2C3D" }] }] } });
    expect((buildStaffTemplate({ to: "1", name: "n", language: "id", bodyParams: [] }) as { template: { components: unknown[] } }).template.components).toEqual([]);
  });
});
