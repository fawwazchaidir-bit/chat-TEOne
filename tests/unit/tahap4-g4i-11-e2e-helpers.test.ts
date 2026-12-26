/**
 * @tahap-4 Penjaga alat uji Golden E2E G4 (G4I-11; SIMULASI): data seed agent dan deteksi bukti-minimisasi pada mock penyedia AI. Tanpa DB, tanpa jaringan, tanpa Playwright — E2E sungguhan ada di
 * tests/e2e/golden-g4-ai.spec.ts. Yang dikunci di sini adalah APA YANG DIPERCAYAKAN E2E pada kedua alat itu:
 *  - agent seed = agent yang MUNGKIN diterbitkan di produk (lolos `publishChecks`, gerbang D-48 aktif) — bukan konfigurasi yang hanya hidup lewat SQL (temuan 3a-02);
 *  - mock AI dapat MELIHAT nomor berformat, wa_id, dan catatan internal pada badan permintaan (temuan 3a-03/3a-04): deteksi lama (`\b\d{10,15}\b`) buta terhadap nomor berformat.
 * Semua nomor di sini KARANGAN.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { gerbangTeksProblem, minimizeRequest, parseConfig, publishChecks, redactText, type CompletionRequest } from "@/modules/ai-agents";
import { PLACEHOLDER } from "@/modules/ai-agents/privacy";
import { composeGate, gateConfigured } from "@/modules/automation/gerbang";
import { INTERNAL_NOTE_MARKER, PHONE_PLACEHOLDER, hasPhoneLike, inspectAiRequest, type AiRequestBody } from "../e2e/ai-mock-detect";
import { GATE_KE1, GATE_KE2, agentConfig } from "../e2e/golden-g4-ai-data";

const T1 = randomUUID();
const T2 = randomUUID();
const OLD_PHONE_RE = /\b\d{10,15}\b/; // deteksi mock sebelum perbaikan 3a-03
const WA_ID = "15550007004"; // wa_id peserta uji sintetis (sama dengan E2E_G4_CUSTOMER)

describe("@tahap-4 G4I-11 E2E: agent seed dapat diterbitkan lewat produk dan mengaktifkan gerbang D-48", () => {
  const cfg = agentConfig({ bawaan: T1, mintaManusia: T2 });
  it("konfigurasi seed lolos publishChecks tanpa masalah; kedua teks gerbang lolos gerbangTeksProblem; gerbang aktif", () => {
    const parsed = parseConfig(cfg);
    expect(parsed.kind).toBe("v1");
    expect(publishChecks(parsed, new Set([T1, T2])).problems).toEqual([]);
    expect(gerbangTeksProblem(GATE_KE1, "ke-1")).toBeNull();
    expect(gerbangTeksProblem(GATE_KE2, "ke-2")).toBeNull();
    if (parsed.kind === "v1") expect(gateConfigured(parsed.config)).toBe(true);
  });
  it("kontrol negatif: seed LAMA (tanpa kedua teks gerbang) tidak dapat diterbitkan dan gerbangnya mati", () => {
    const lama = parseConfig({ ...cfg, teksTanyaNamaKota: "", teksTanyaNamaKotaUlang: "" });
    const chk = publishChecks(lama, new Set([T1, T2]));
    expect(chk.problems.length).toBeGreaterThanOrEqual(2);
    expect(chk.problems.join(" ")).toContain("gerbang nama+kota D-48");
    if (lama.kind === "v1") expect(gateConfigured(lama.config)).toBe(false);
  });
  it("teks yang dikirim KODE pada gerbang = teks seed: permintaan ke-1 untuk kontak baru, ke-2 sesudahnya, tidak ada lagi bila nama + kota lengkap", () => {
    const parsed = parseConfig(cfg);
    if (parsed.kind !== "v1") throw new Error("konfigurasi seed tidak terbaca");
    const c = parsed.config;
    expect(composeGate({ config: c, known: {}, requests: 0, customerTexts: [] })).toMatchObject({ text: GATE_KE1, info: { kind: "ke1", request: 1 } });
    expect(composeGate({ config: c, known: {}, requests: 1, customerTexts: [] })).toMatchObject({ text: GATE_KE2, info: { kind: "ke2", request: 2 } });
    expect(composeGate({ config: c, known: { nama: "Budi", kota: "Bandung" }, requests: 1, customerTexts: [] })).toBeNull();
  });
});

describe("@tahap-4 G4I-11 E2E: deteksi mock AI atas badan permintaan (minimisasi data dari sisi penerima)", () => {
  const FORMATTED = ["0812-0000-0000", "+62 812 0000 0000", "(0812) 0000 0000", "0812.0000.0000", "0812 0000 0000"]; // guard-operational:allow-g3 — nomor KARANGAN uji deteksi
  const body = (...messages: { role: string; content: string }[]): AiRequestBody => ({ model: "mock/model", messages });
  const inspect = (b: AiRequestBody) => inspectAiRequest(JSON.stringify(b), b, { waIds: [WA_ID] });
  const SYSTEM = { role: "system" as const, content: "SUMBER: KPK-G4E · tutup pendaftaran 2099-01-15 23:59 WIB · tanggal diklat 20-22 Jan 2099 · investasi Rp9.999.999 · DP -" };

  it("hasPhoneLike: nomor berformat (tanda hubung, spasi, titik, kurung, +62) dan tanpa pemisah terdeteksi; harga, tanggal, dan penanda penyamaran tidak", () => {
    for (const n of [...FORMATTED, "081200000000", WA_ID]) expect(hasPhoneLike(`Nomor saya ${n} ya`), n).toBe(true); // guard-operational:allow-g3 — nomor KARANGAN uji deteksi
    for (const t of ["Investasinya Rp9.999.999, silakan daftar.", "Rp1.000.000", "Tutup pendaftaran 2099-01-15 23:59 WIB, diklat 20-22 Jan 2099", `Nomor saya ${PHONE_PLACEHOLDER}`, "m2 saat AI sedang Off", "KPK-G4E online lewat Zoom"]) {
      expect(hasPhoneLike(t), t).toBe(false);
    }
  });
  it("kontrol: deteksi lama TIDAK melihat nomor berformat (alasan perbaikan 3a-03), deteksi baru melihatnya", () => {
    for (const n of FORMATTED) {
      const b = body(SYSTEM, { role: "user", content: `Halo, nomor saya ${n}` });
      expect(OLD_PHONE_RE.test(JSON.stringify(b)), n).toBe(false);
      expect(inspect(b).sawPhone, n).toBe(true);
    }
  });
  it("badan permintaan bersih (penanda penyamaran, tanpa wa_id/catatan internal): sawPhone/sawWaId/sawInternalNote false, sawRedaction true", () => {
    const b = body(SYSTEM, { role: "user", content: `Halo, apakah pelatihan KPK-G4E online? Nomor saya ${PHONE_PLACEHOLDER}` }, { role: "assistant", content: "Mohon izin, boleh tahu dengan Bapak/Ibu siapa dan dari kota mana?" });
    expect(inspect(b)).toEqual({ sawPhone: false, sawRedaction: true, sawWaId: false, sawInternalNote: false });
    expect(inspect(body(SYSTEM, { role: "user", content: "Saya Budi dari Bandung" })).sawRedaction).toBe(false); // tanpa nomor: tidak ada penanda
  });
  it("nomor berformat hanya di pesan system (instruksi pemilik; memang tidak disamarkan) tidak dihitung; wa_id dan catatan internal dihitung di mana pun, termasuk system", () => {
    expect(inspect(body({ role: "system", content: "Hubungi kantor di 0812-0000-0000" }, { role: "user", content: "Halo" })).sawPhone).toBe(false); // guard-operational:allow-g3 — nomor KARANGAN uji deteksi
    expect(inspect(body({ role: "system", content: `x ${WA_ID} y` }, { role: "user", content: "Halo" }))).toMatchObject({ sawWaId: true, sawPhone: true }); // deretan 11 digit: terlihat juga oleh pola tanpa pemisah
    expect(inspect(body({ role: "user", content: `Peserta ${WA_ID}` })).sawWaId).toBe(true);
    expect(inspect(body({ role: "system", content: `CATATAN: ${INTERNAL_NOTE_MARKER}-G4E` }, { role: "user", content: "Halo" })).sawInternalNote).toBe(true);
    expect(inspect(body(SYSTEM, { role: "user", content: "Halo" })).sawInternalNote).toBe(false);
  });
  it("sinkron dengan penyamaran produk: penanda sama dengan PLACEHOLDER.telepon; nomor berformat disamarkan `minimizeRequest` sehingga tidak lagi terdeteksi, dan penandanya tampil", () => {
    expect(PHONE_PLACEHOLDER).toBe(PLACEHOLDER.telepon);
    for (const n of FORMATTED) expect(redactText(`Nomor saya ${n}`).text, n).toBe(`Nomor saya ${PHONE_PLACEHOLDER}`);
    const req: CompletionRequest = { model: "mock/model", maxTokens: 100, messages: [SYSTEM, { role: "user", content: `Halo, nomor saya ${FORMATTED[0]}` }] };
    const sent = minimizeRequest(req).request;
    const b: AiRequestBody = { model: sent.model, messages: sent.messages };
    expect(inspect(b)).toEqual({ sawPhone: false, sawRedaction: true, sawWaId: false, sawInternalNote: false });
    expect(inspect({ model: req.model, messages: req.messages }).sawPhone).toBe(true); // tanpa penyamaran, mock akan melihatnya
  });
});
