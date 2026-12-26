/**
 * @tahap-4 label status AI (ADR-0043): label status AI dan asal pesan AI mengikuti BUKTI server, tidak teks tetap.
 * Unit murni (tanpa DB/jaringan): fungsi `describeAiServing`/`aiOriginBadge` dan `describeServingProvider` (konfigurasi provider; tidak memanggil penyedia mana pun).
 */
import { afterEach, describe, expect, it } from "vitest";
import { resetEnvCacheForTests } from "@/lib/env";
import { describeServingProvider, getProviderInfo } from "@/modules/ai-agents";
import { AI_LABEL_BELUM_TERHUBUNG, AI_NOTE_BELUM_TERSEDIA, aiOriginBadge, describeAiHeader, describeAiServing, type AiServingInput, type ProviderMode } from "@/modules/inbox/ai-status";

const READY = { agentName: "Agen CONTOH", agentActive: true, versionNo: 3 };
const base = (o: Partial<AiServingInput> = {}): AiServingInput => ({ flagOn: true, placement: READY, provider: { mode: "tiruan", notReadyReason: null }, showAgentName: true, ...o });
/** "AI sungguhan" boleh muncul HANYA sebagai penyangkalan ("BUKAN AI sungguhan" / "AI sungguhan belum tersedia"). Tidak ada keadaan, termasuk OpenRouter terkonfigurasi, yang boleh MENYATAKANNYA dari konfigurasi saja (AGENTS.md §3.7). */
const CLAIMS_REAL = /(?<!bukan )AI sungguhan(?! belum tersedia)/i; // tak peka huruf: "BUKAN"/"bukan" sama-sama penyangkalan

describe("@tahap-4 label AI describeAiServing: keadaan nyata satu per satu", () => {
  it("tanpa penempatan + flag mati = teks Tahap 3 PERSIS (perilaku skenario tanpa agent dipertahankan)", () => {
    const r = describeAiServing(base({ flagOn: false, placement: null }));
    expect(r).toMatchObject({ state: "belum_tersedia", connected: false, realConfigured: false, label: "AI disiapkan — agent belum terhubung", tone: "na" });
    expect(r.label).toBe(AI_LABEL_BELUM_TERHUBUNG);
    expect(r.note).toBe(AI_NOTE_BELUM_TERSEDIA);
    expect(r.note).toBe("AI sungguhan belum tersedia (Tahap 4). Pada tahap ini hanya simulasi untuk menguji pengambilalihan dan kill switch.");
  });

  it("flag menyala tetapi tidak ada agent di channel → tidak terhubung dan penjelasannya menyebut channel ini (bukan klaim Tahap 3)", () => {
    const r = describeAiServing(base({ placement: null }));
    expect(r).toMatchObject({ state: "tanpa_agent", connected: false, realConfigured: false, label: AI_LABEL_BELUM_TERHUBUNG });
    expect(r.note).toContain("Belum ada agent yang ditempatkan di channel ini");
    expect(r.note).not.toBe(AI_NOTE_BELUM_TERSEDIA);
  });

  it("agent ditempatkan tetapi flag `ai_answers` mati → tidak terhubung; penjelasan menyebut flag", () => {
    const r = describeAiServing(base({ flagOn: false }));
    expect(r).toMatchObject({ state: "fitur_mati", connected: false, label: AI_LABEL_BELUM_TERHUBUNG });
    expect(r.note).toContain("ai_answers");
    expect(r.note).toContain("«Agen CONTOH»");
  });

  it("agent nonaktif atau tanpa versi terbit → tidak terhubung (sama dengan `createAiReplyJob`: tidak membuat job)", () => {
    for (const placement of [{ ...READY, agentActive: false }, { ...READY, versionNo: null }]) {
      const r = describeAiServing(base({ placement }));
      expect(r).toMatchObject({ state: "agent_belum_siap", connected: false, label: AI_LABEL_BELUM_TERHUBUNG });
      expect(r.note).toContain("belum siap");
    }
  });

  it("provider tidak siap (tiap alasan) → tidak terhubung dan alasan disebut", () => {
    const want: Record<string, string> = { kunci_belum_diisi: "kunci provider AI belum diisi", mock_dilarang_production: "tidak diizinkan di production", endpoint_tidak_diizinkan: "tidak diizinkan di lingkungan ini" };
    for (const [reason, text] of Object.entries(want)) {
      const r = describeAiServing(base({ provider: { mode: "tidak_siap", notReadyReason: reason } }));
      expect(r).toMatchObject({ state: "provider_belum_siap", connected: false, realConfigured: false });
      expect(r.note).toContain(text);
    }
  });

  it("provider TIRUAN atau endpoint bukan resmi → terhubung tetapi BUKAN sungguhan: label bertanda TIRUAN, tone 'sample', penjelasan menyangkal 'AI sungguhan'", () => {
    for (const mode of ["tiruan", "bukan_asli"] as const) {
      const r = describeAiServing(base({ provider: { mode, notReadyReason: null } }));
      expect(r).toMatchObject({ state: "agent_tiruan", connected: true, realConfigured: false, tone: "sample" });
      expect(r.label).toContain("TIRUAN");
      expect(r.label).not.toMatch(/sungguhan|OpenRouter/);
      expect(r.note).toContain("BUKAN AI sungguhan");
      expect(`${r.label} ${r.note}`).not.toMatch(CLAIMS_REAL);
    }
  });

  it("OpenRouter resmi TERKONFIGURASI → hanya 'dikonfigurasi': tidak menyatakan AI sungguhan, tidak mengaku pernah berhasil menjawab, tidak berwarna 'ok'", () => {
    const r = describeAiServing(base({ provider: { mode: "nyata", notReadyReason: null } }));
    expect(r).toMatchObject({ state: "agent_nyata", connected: true, realConfigured: true });
    expect(r.tone).toBeUndefined(); // netral: hijau akan menyiratkan keberhasilan yang tidak dibuktikan
    expect(r.label).toBe("AI aktif — agent «Agen CONTOH» terpasang · dikonfigurasi memakai OpenRouter");
    expect(r.note).toBe("Dikonfigurasi memakai provider OpenRouter (endpoint resmi, kunci terisi); belum tentu pernah berhasil menjawab. Keterangan ini dibaca dari konfigurasi server, bukan bukti uji nyata.");
    expect(`${r.label} ${r.note}`).not.toMatch(/sungguhan/i);
    expect(`${r.label} ${r.note}`).not.toMatch(/terbukti|terverifikasi|lulus/i);
  });

  it("nama agent hanya tampil bila `showAgentName` (daftar dan pengguna tanpa hak AI tidak melihatnya), dan tidak mengubah keadaan", () => {
    const withName = describeAiServing(base());
    const without = describeAiServing(base({ showAgentName: false }));
    expect(withName.label).toContain("«Agen CONTOH»");
    expect(without.label).not.toContain("Agen CONTOH");
    expect(without.label).toBe("AI aktif — agent terpasang · provider TIRUAN");
    expect(without.note).not.toContain("Agen CONTOH");
    expect({ ...without, label: "", note: "" }).toEqual({ ...withName, label: "", note: "" });
  });

  it("INVARIAN atas semua kombinasi bukti: connected ⇔ flag ∧ agent siap ∧ provider dapat melayani; realConfigured ⇔ connected ∧ provider OpenRouter resmi; TIDAK ADA kombinasi yang menyatakan 'AI sungguhan' atau berwarna 'ok'", () => {
    const placements = [null, READY, { ...READY, agentActive: false }, { ...READY, versionNo: null }];
    const modes: ProviderMode[] = ["nyata", "tiruan", "bukan_asli", "tidak_siap"];
    let n = 0;
    for (const flagOn of [true, false]) for (const placement of placements) for (const mode of modes) for (const showAgentName of [true, false]) {
      const r = describeAiServing({ flagOn, placement, provider: { mode, notReadyReason: mode === "tidak_siap" ? "kunci_belum_diisi" : null }, showAgentName });
      const ready = flagOn && !!placement && placement.agentActive && placement.versionNo !== null && mode !== "tidak_siap";
      expect(r.connected, JSON.stringify({ flagOn, placement, mode })).toBe(ready);
      expect(r.realConfigured, JSON.stringify({ flagOn, placement, mode })).toBe(ready && mode === "nyata");
      if (!r.connected) expect(r.label, "tidak terhubung ⇒ label netral Tahap 3").toBe(AI_LABEL_BELUM_TERHUBUNG);
      expect(`${r.label} ${r.note}`, JSON.stringify({ flagOn, placement, mode })).not.toMatch(CLAIMS_REAL);
      expect(r.tone, JSON.stringify({ flagOn, placement, mode })).not.toBe("ok"); // tanpa bukti panggilan sukses tidak ada warna "ok"
      n++;
    }
    expect(n).toBe(2 * 4 * 4 * 2);
  });
});

describe("@tahap-4 label AI describeAiHeader: spanduk halaman Inbox", () => {
  const H = (o: Partial<Parameters<typeof describeAiHeader>[0]> = {}) => describeAiHeader({ flagOn: true, readyChannels: 2, provider: { mode: "tiruan", canServe: true }, ...o });

  it("flag jawaban AI mati → null (halaman memakai teks Tahap 3 sendiri: simulasi atau 'AI belum terhubung (Tahap 4)')", () => {
    expect(H({ flagOn: false })).toBeNull();
    expect(H({ flagOn: false, readyChannels: 5, provider: { mode: "nyata", canServe: true } })).toBeNull();
  });

  it("tiap keadaan satu per satu", () => {
    expect(H({ readyChannels: 0 })).toEqual({ text: "Jawaban AI menyala, tetapi belum ada agent yang siap di channel mana pun", tone: "na" });
    expect(H({ provider: { mode: "tidak_siap", canServe: false } })).toEqual({ text: "Jawaban AI menyala di 2 channel, tetapi provider AI belum siap", tone: "warn" });
    expect(H()).toEqual({ text: "Jawaban AI menyala di 2 channel · provider TIRUAN — bukan AI sungguhan", tone: "sample" });
    expect(H({ provider: { mode: "bukan_asli", canServe: true } })?.tone).toBe("sample");
    expect(H({ provider: { mode: "nyata", canServe: true } })).toEqual({ text: "Jawaban AI menyala di 2 channel · dikonfigurasi memakai OpenRouter (belum tentu pernah berhasil menjawab)", tone: undefined });
  });

  it("INVARIAN atas semua kombinasi: tidak pernah menyatakan 'AI sungguhan' (hanya penyangkalan), tidak pernah berwarna 'ok', tidak mengaku 'terbukti'", () => {
    let n = 0;
    for (const flagOn of [true, false]) for (const readyChannels of [0, 1, 3]) for (const mode of ["nyata", "tiruan", "bukan_asli", "tidak_siap"] as ProviderMode[]) {
      const r = describeAiHeader({ flagOn, readyChannels, provider: { mode, canServe: mode !== "tidak_siap" } });
      if (r) {
        expect(r.text, JSON.stringify({ readyChannels, mode })).not.toMatch(CLAIMS_REAL);
        expect(r.text).not.toMatch(/terbukti|terverifikasi|lulus/i);
        expect(r.tone).not.toBe("ok");
      } else expect(flagOn).toBe(false);
      n++;
    }
    expect(n).toBe(2 * 3 * 4);
  });
});

describe("@tahap-4 label AI aiOriginBadge: asal pesan AI", () => {
  it("simulasi Tahap 3 tetap 'AI (simulasi)'; jawaban pipeline dibedakan; provider tiruan ditandai; pengantar eskalasi dan asal tak tercatat jujur", () => {
    expect(aiOriginBadge({ kind: "simulasi", provider: null })).toEqual(["AI (simulasi)", "sample"]);
    expect(aiOriginBadge({ kind: "jawaban", provider: "mock" })).toEqual(["AI (agent · provider tiruan)", "sample"]);
    expect(aiOriginBadge({ kind: "jawaban", provider: "openrouter" })).toEqual(["AI (agent)", undefined]);
    expect(aiOriginBadge({ kind: "jawaban", provider: null })).toEqual(["AI (agent)", undefined]);
    expect(aiOriginBadge({ kind: "pengantar_eskalasi", provider: null })).toEqual(["AI (pesan pengantar eskalasi)", undefined]);
    expect(aiOriginBadge({ kind: "tidak_tercatat", provider: null })).toEqual(["AI (asal tidak tercatat)", "na"]);
  });

  it("tanpa bukti asal (null/undefined: respons lama atau pesan tak tertaut) TIDAK diaku sungguhan maupun simulasi", () => {
    expect(aiOriginBadge(null)).toEqual(["AI (asal tidak tercatat)", "na"]);
    expect(aiOriginBadge(undefined)).toEqual(["AI (asal tidak tercatat)", "na"]);
  });

  it("tidak ada lencana asal yang memakai kata 'sungguhan'", () => {
    for (const kind of ["simulasi", "jawaban", "pengantar_eskalasi", "tidak_tercatat"] as const) for (const provider of [null, "mock", "openrouter"] as const) {
      expect(aiOriginBadge({ kind, provider })[0]).not.toMatch(/sungguhan/i);
    }
  });
});

describe("@tahap-4 label AI describeServingProvider: konfigurasi provider yang melayani (tanpa memanggil penyedia)", () => {
  const prev = { ...process.env };
  const setEnv = (e: Record<string, string | undefined>) => { for (const [k, v] of Object.entries(e)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } resetEnvCacheForTests(); };
  afterEach(() => { process.env = { ...prev }; resetEnvCacheForTests(); });
  const KEY = ["kunci", "uji", "tiruan", "g4i12", "1122334455"].join("-"); // bukan kunci sungguhan

  it("AI_PROVIDER=mock → tiruan; PERANGKAP: `getProviderInfo().isReal` bernilai true (host bawaan resmi) padahal provider tiruan — keadaan melayani tetap tidak nyata", () => {
    setEnv({ AI_PROVIDER: "mock", APP_ENV: "test", OPENROUTER_BASE_URL: undefined, OPENROUTER_API_KEY: KEY });
    expect(getProviderInfo().isReal).toBe(true); // yang menjebak: hanya memeriksa host
    expect(describeServingProvider()).toEqual({ mode: "tiruan", real: false, canServe: true, notReadyReason: null });
  });

  it("AI_PROVIDER=mock di production → tidak siap (getProvider melarangnya)", () => {
    setEnv({ AI_PROVIDER: "mock", APP_ENV: "production" });
    expect(describeServingProvider()).toEqual({ mode: "tidak_siap", real: false, canServe: false, notReadyReason: "mock_dilarang_production" });
  });

  it("openrouter tanpa kunci → tidak siap; dengan kunci + host resmi → nyata", () => {
    setEnv({ AI_PROVIDER: "openrouter", APP_ENV: "staging", OPENROUTER_BASE_URL: undefined, OPENROUTER_API_KEY: undefined });
    expect(describeServingProvider()).toEqual({ mode: "tidak_siap", real: false, canServe: false, notReadyReason: "kunci_belum_diisi" });
    setEnv({ OPENROUTER_API_KEY: KEY });
    expect(describeServingProvider()).toEqual({ mode: "nyata", real: true, canServe: true, notReadyReason: null });
  });

  it("openrouter ke mock server lokal (non-production) → bukan asli; ke host asing → tidak siap (tidak diizinkan)", () => {
    setEnv({ AI_PROVIDER: "openrouter", APP_ENV: "test", OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: "http://127.0.0.1:9/api/v1" });
    expect(describeServingProvider()).toEqual({ mode: "bukan_asli", real: false, canServe: true, notReadyReason: null });
    setEnv({ OPENROUTER_BASE_URL: "https://evil.example/api/v1" });
    expect(describeServingProvider()).toEqual({ mode: "tidak_siap", real: false, canServe: false, notReadyReason: "endpoint_tidak_diizinkan" });
    setEnv({ APP_ENV: "production", OPENROUTER_BASE_URL: "http://127.0.0.1:9/api/v1" });
    expect(describeServingProvider().mode).toBe("tidak_siap"); // localhost tidak boleh di production
  });

  it("hasilnya tidak memuat kunci (nilai maupun nama bidang)", () => {
    setEnv({ AI_PROVIDER: "openrouter", APP_ENV: "staging", OPENROUTER_BASE_URL: undefined, OPENROUTER_API_KEY: KEY });
    const s = describeServingProvider();
    expect(JSON.stringify(s)).not.toContain(KEY);
    expect(Object.keys(s).sort()).toEqual(["canServe", "mode", "notReadyReason", "real"]);
  });
});
