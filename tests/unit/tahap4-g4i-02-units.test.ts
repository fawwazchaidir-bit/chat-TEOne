/**
 * @tahap-4 G4I-02 / D-51 — penggolongan pesan masuk (reaksi, stiker, teks, lampiran) dan alasan eskalasi `lampiran`. Murni (tanpa DB/jaringan). ADR-0038.
 */
import { describe, expect, it } from "vitest";
import { ESCALATION_REASONS, INTRO_DEFAULT, MODEL_ESCALATION_REASONS, REASON_LABEL, defaultConfig, eskalasiFromForm, eskalasiToForm, introProblem, renderIntro, type AgentConfigV1 } from "@/modules/ai-agents";
import { buildSystemPrompt, type AgentRuntime } from "@/modules/automation/ai-context";
import { parseModelOutput } from "@/modules/automation/ai-output";
import { escalationReasonFor } from "@/modules/automation/escalation-route";
import { classifyInbound, lampiranLabel } from "@/modules/automation/inbound-kind";
import { buildSummary } from "@/modules/automation/escalation-summary";

describe("@tahap-4 D-51 penggolongan pesan masuk (classifyInbound)", () => {
  const cases: Array<[string, { type: string; rawType: string | null; body?: string | null }, "teks" | "abaikan" | "lampiran"]> = [
    ["teks biasa", { type: "text", rawType: "text", body: "halo" }, "teks"],
    ["teks tanpa raw_type (data lama)", { type: "text", rawType: null, body: "halo" }, "teks"],
    ["teks kosong / spasi / null → tidak ada yang dijawab", { type: "text", rawType: "text", body: "  \n " }, "abaikan"],
    ["teks null", { type: "text", rawType: "text", body: null }, "abaikan"],
    ["reaksi", { type: "unsupported", rawType: "reaction", body: null }, "abaikan"],
    ["stiker", { type: "unsupported", rawType: "sticker", body: null }, "abaikan"],
    ["reaksi huruf besar (ketahanan)", { type: "unsupported", rawType: "REACTION", body: null }, "abaikan"],
    ["foto berketerangan", { type: "image", rawType: "image", body: "bukti transfer" }, "lampiran"],
    ["foto tanpa keterangan", { type: "image", rawType: "image", body: null }, "lampiran"],
    ["dokumen", { type: "document", rawType: "document", body: null }, "lampiran"],
    ["pesan suara", { type: "unsupported", rawType: "audio", body: null }, "lampiran"],
    ["video", { type: "unsupported", rawType: "video", body: "lihat" }, "lampiran"],
    ["lokasi", { type: "unsupported", rawType: "location", body: null }, "lampiran"],
    ["kontak", { type: "unsupported", rawType: "contacts", body: null }, "lampiran"],
    ["interaktif / jenis belum didukung", { type: "unsupported", rawType: "interactive", body: null }, "lampiran"],
    ["jenis tak dikenal tanpa raw_type", { type: "unsupported", rawType: null, body: null }, "lampiran"],
    ["stiker dengan type gambar (ketahanan: raw_type menang)", { type: "image", rawType: "sticker", body: null }, "abaikan"],
    // D-57 (revisi D-51, 26 Des 2026): pemberitahuan platform Meta diabaikan AI — BUKAN lampiran
    ["D-57: system (mis. ganti nomor)", { type: "unsupported", rawType: "system", body: null }, "abaikan"],
    ["D-57: request_welcome", { type: "unsupported", rawType: "request_welcome", body: null }, "abaikan"],
    ["D-57: SYSTEM huruf besar (ketahanan)", { type: "unsupported", rawType: "SYSTEM", body: null }, "abaikan"],
  ];
  for (const [label, m, want] of cases) it(label, () => expect(classifyInbound(m)).toBe(want));

  it("lampiranLabel: nama jenis tanpa isi", () => {
    expect(lampiranLabel({ type: "image", rawType: "image" })).toBe("foto");
    expect(lampiranLabel({ type: "document", rawType: "document" })).toBe("dokumen");
    expect(lampiranLabel({ type: "unsupported", rawType: "audio" })).toBe("pesan suara");
    expect(lampiranLabel({ type: "unsupported", rawType: "video" })).toBe("video");
    expect(lampiranLabel({ type: "unsupported", rawType: "location" })).toBe("lokasi");
    expect(lampiranLabel({ type: "unsupported", rawType: "contacts" })).toBe("kontak");
    expect(lampiranLabel({ type: "unsupported", rawType: "interactive" })).toBe("jenis lain");
  });
});

describe("@tahap-4 D-51 alasan eskalasi `lampiran` (ditetapkan KODE, bukan model)", () => {
  it("terdaftar di daftar alasan, label, dan teks pengantar bawaan; teks pengantar persis sesuai D-51 dan lolos aturan isi pengantar", () => {
    expect(ESCALATION_REASONS).toContain("lampiran");
    expect(REASON_LABEL.lampiran).toMatch(/non-teks/i);
    expect(INTRO_DEFAULT.lampiran).toBe("Terima kasih, Bapak/Ibu 🙏 Kiriman Bapak/Ibu kami teruskan ke tim {tim} untuk dicek.");
    expect(renderIntro("lampiran", "Tim Admisi")).toBe("Terima kasih, Bapak/Ibu 🙏 Kiriman Bapak/Ibu kami teruskan ke tim Tim Admisi untuk dicek.");
    expect(introProblem(INTRO_DEFAULT.lampiran)).toBeNull();
  });
  it("model TIDAK diberi pilihan `lampiran`: tidak ada di menu alasan prompt maupun format keluaran; jawaban model yang menyebutnya dibaca sebagai `tidak_dikenal` (bukan lampiran)", () => {
    expect(MODEL_ESCALATION_REASONS).not.toContain("lampiran");
    expect(MODEL_ESCALATION_REASONS).toHaveLength(ESCALATION_REASONS.length - 1);
    const rt = { agentId: "a", versionId: "v", config: { ...defaultConfig(), emoji: { mode: "terbatas", diizinkan: ["😊"] } } as AgentConfigV1, cards: [], knowledge: [] } as unknown as AgentRuntime;
    const sys = buildSystemPrompt(rt, [], []);
    expect(sys).not.toMatch(/lampiran/i);
    expect(sys).toContain("minta_manusia");
    expect(parseModelOutput('{"keputusan":"eskalasi","alasan":"lampiran","ringkasan":"x"}')).toMatchObject({ kind: "eskalasi", alasan: "tidak_dikenal" });
  });
  it("alasan teknis `lampiran` dipetakan ke alasan eskalasi `lampiran` (tim tujuan dan pengantar per alasan)", () => {
    expect(escalationReasonFor("lampiran")).toBe("lampiran");
    expect(escalationReasonFor("eskalasi_model:minta_manusia")).toBe("minta_manusia");
  });
  it("ringkasan eskalasi memuat pemicu 'Kiriman non-teks' dan tanpa tag/prioritas yang dikarang", () => {
    const s = buildSummary({ reason: "lampiran", ringkasan: "Pelanggan mengirim foto. Isi kiriman tidak dibaca AI; mohon dicek oleh tim.", lastQuestion: null });
    expect(s.pemicu).toBe(REASON_LABEL.lampiran);
    expect(s.catatan).toContain("foto");
    expect(s.tag).toBe("belum diberikan");
    expect(s.prioritas).toBe("belum diberikan");
  });
});

describe("@tahap-4 form agent: pemetaan tim dan pesan pengantar per alasan (D-51: teks pengantar dapat diubah pemilik tanpa kode)", () => {
  const T1 = "11111111-1111-4111-8111-111111111111", T2 = "22222222-2222-4222-8222-222222222222";
  it("bolak-balik form ↔ config mempertahankan tim DAN pesan pengantar (sebelumnya form membuang `pesan` saat disimpan), termasuk untuk `lampiran`", () => {
    const cfg: AgentConfigV1["eskalasi"] = [
      { alasan: "default", timId: T1 },
      { alasan: "keluhan", timId: T2, pesan: "Mohon maaf, kami teruskan ke tim {tim}." },
      { alasan: "lampiran", timId: T2, pesan: "Terima kasih, kiriman diteruskan ke tim {tim}." },
    ];
    const f = eskalasiToForm(cfg);
    expect(f.team).toMatchObject({ default: T1, keluhan: T2, lampiran: T2 });
    expect(f.pesan).toEqual({ keluhan: "Mohon maaf, kami teruskan ke tim {tim}.", lampiran: "Terima kasih, kiriman diteruskan ke tim {tim}." });
    expect(eskalasiFromForm(f.team, f.pesan)).toEqual(cfg);
  });
  it("alasan tanpa tim tetapi dengan pesan pengantar tetap ditulis (memakai tim bawaan); tanpa tim dan tanpa pesan tidak ditulis; pesan dipangkas dan pesan kosong dibuang", () => {
    const out = eskalasiFromForm({ default: T1, minta_manusia: "" }, { lampiran: "  Kiriman diteruskan ke {tim}.  ", keluhan: "   " });
    expect(out).toEqual([{ alasan: "default", timId: T1 }, { alasan: "lampiran", timId: null, pesan: "Kiriman diteruskan ke {tim}." }]);
  });
  it("`default` hanya ditulis bila dipilih di form (perilaku lama: tim bawaan wajib dicek saat publikasi)", () => {
    expect(eskalasiFromForm({}, {})).toEqual([]);
    expect(eskalasiFromForm({ default: "" }, {})).toEqual([{ alasan: "default", timId: null }]);
  });
});
