/** @tahap-4 D-42 (ADR-0025): unit murni — normalisasi nomor staf, parameter template (tanpa data pelanggan), bentuk payload Meta. */
import { describe, expect, it } from "vitest";
import { notifyParams, shortRef } from "@/modules/automation/escalation-notify";
import { normalizeStaffNumber } from "@/modules/teams/notify-contacts";
import { buildStaffTemplate, templateParam } from "@/modules/whatsapp-adapter";

describe("@tahap-4 notifikasi eskalasi: nomor staf", () => {
  it("menerima spasi/tanda hubung/kurung/+; menolak awalan 0, non-digit, terlalu pendek/panjang", () => {
    expect(normalizeStaffNumber("+62 812-9000-0001")).toBe("6281290000001");
    expect(normalizeStaffNumber("(62) 812 9000 0002")).toBe("6281290000002");
    for (const bad of ["081290000001", "abc", "62", "62812900000012345678", "", "+0", "62812x900001"]) expect(() => normalizeStaffNumber(bad), bad).toThrow();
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
    const j = buildStaffTemplate({ to: "6281290000001", name: "eskalasi_tim", language: "id", bodyParams: ["Keluhan", "Tim Admisi", "0A1B2C3D"], opaque: "ntf-1" }) as Record<string, unknown>;
    expect(j).toMatchObject({ to: "6281290000001", type: "template", template: { name: "eskalasi_tim", language: { code: "id" }, components: [{ type: "body", parameters: [{ type: "text", text: "Keluhan" }, { type: "text", text: "Tim Admisi" }, { type: "text", text: "0A1B2C3D" }] }] } });
    expect((buildStaffTemplate({ to: "1", name: "n", language: "id", bodyParams: [] }) as { template: { components: unknown[] } }).template.components).toEqual([]);
  });
});
