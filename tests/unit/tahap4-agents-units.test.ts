/**
 * @tahap-4 AI Agents: skema konfigurasi `agent-v1`, pembacaan konfigurasi lama/legacy, sidik jari, validator D-10, syarat terbit, batas modul.
 * Tanpa DB, tanpa jaringan, tanpa AI. Perilaku DB/API ada di tests/integration/tahap4-agents.test.ts.
 */
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ESCALATION_REASONS, REASON_LABEL, agentConfigV1, configSha, defaultConfig, gerbangTeksProblem, identityDenialProblems, parseConfig, publishChecks, type AgentConfigV1 } from "@/modules/ai-agents";

const T = randomUUID();
const good = (o: Partial<AgentConfigV1> = {}): AgentConfigV1 => agentConfigV1.parse({ skema: "agent-v1", peran: "Admisi (CONTOH)", sapaan: "Bapak/Ibu", instruksi: "Jawab hanya dari sumber yang diizinkan.", eskalasi: [{ alasan: "default", timId: T }], teksTanyaNamaKota: "Halo Bapak/Ibu, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?", teksTanyaNamaKotaUlang: "Mohon maaf, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?", ...o });
const check = (c: unknown, teams: string[] = [T]) => publishChecks(parseConfig(c), new Set(teams));

describe("@tahap-4 agents: skema konfigurasi agent-v1", () => {
  it("bawaan: Indonesia, emoji terbatas, gaya 2 kalimat / 15 kata / 1 pertanyaan (gaya awal Chelsea, dapat diubah tanpa kode)", () => {
    expect(defaultConfig()).toMatchObject({ skema: "agent-v1", bahasa: "Bahasa Indonesia", emoji: { mode: "terbatas", diizinkan: [] }, batasGaya: { maksKalimat: 2, maksKataPerKalimat: 15, maksPertanyaan: 1 }, eskalasi: [] });
  });
  it("menolak kolom asing, nilai di luar batas, alasan eskalasi tak dikenal atau ganda, dan teks emoji palsu", () => {
    const bad: [string, unknown][] = [
      ["kolom asing", { skema: "agent-v1", rahasia: "x" }],
      ["skema lain", { skema: "agent-v2" }],
      ["kalimat 0", { skema: "agent-v1", batasGaya: { maksKalimat: 0, maksKataPerKalimat: 15, maksPertanyaan: 1 } }],
      ["kata 101", { skema: "agent-v1", batasGaya: { maksKalimat: 2, maksKataPerKalimat: 101, maksPertanyaan: 1 } }],
      ["alasan tak dikenal", { skema: "agent-v1", eskalasi: [{ alasan: "ngawur", timId: null }] }],
      ["alasan ganda", { skema: "agent-v1", eskalasi: [{ alasan: "default", timId: null }, { alasan: "default", timId: null }] }],
      ["tim bukan uuid", { skema: "agent-v1", eskalasi: [{ alasan: "default", timId: "tim-a" }] }],
      ["emoji teks", { skema: "agent-v1", emoji: { mode: "terbatas", diizinkan: ["ok"] } }],
      ["emoji dua", { skema: "agent-v1", emoji: { mode: "terbatas", diizinkan: ["😊🙏"] } }],
      ["instruksi 20001", { skema: "agent-v1", instruksi: "x".repeat(20_001) }],
    ];
    for (const [label, c] of bad) expect(agentConfigV1.safeParse(c).success, label).toBe(false);
    expect(agentConfigV1.safeParse({ skema: "agent-v1", emoji: { mode: "terbatas", diizinkan: ["😊", "🙏", "❤️"] } }).success).toBe(true); // termasuk pemilih variasi emoji
    expect(ESCALATION_REASONS.every((r) => REASON_LABEL[r].length > 5)).toBe(true);
    expect(ESCALATION_REASONS).toContain("tanya_identitas"); // D-10
    expect(ESCALATION_REASONS).toContain("batas_balasan_ai"); // D-29
  });
  it("parseConfig: kosong / v1 / legacy (impor J0-08) / rusak / skema tak dikenal — tidak pernah melempar dan selalu memberi bentuk form", () => {
    expect(parseConfig(null).kind).toBe("kosong");
    expect(parseConfig({}).kind).toBe("kosong");
    expect(parseConfig(good()).kind).toBe("v1");
    const sha = "a".repeat(64);
    const legacy = parseConfig({ skema: "agent-spec-teks-v0", agentSpecMd: "# Spec", sumber: { berkas: "agent-spec.md", sha256: sha } });
    expect(legacy).toMatchObject({ kind: "legacy", legacy: { agentSpecMd: "# Spec", sumber: { berkas: "agent-spec.md", sha256: sha } }, config: { rujukan: { berkas: "agent-spec.md", sha256: sha } } });
    expect(parseConfig({ skema: "agent-spec-teks-v0", sumber: { sha256: "bukan-hash" } })).toMatchObject({ kind: "legacy", legacy: { sumber: null } });
    expect(parseConfig({ skema: "agent-v1", bahasa: 5 }).kind).toBe("rusak");
    expect(parseConfig({ skema: "entah" }).kind).toBe("rusak");
    expect(parseConfig("teks").kind).toBe("rusak");
    expect(parseConfig(["x"]).kind).toBe("rusak");
    for (const x of [null, {}, good(), { skema: "agent-spec-teks-v0" }, { skema: "entah" }, 42]) expect(parseConfig(x).config.skema).toBe("agent-v1");
  });
  it("configSha: tidak bergantung urutan kunci, berubah bila isi berubah, null untuk 'belum ada'", () => {
    expect(configSha(null)).toBeNull();
    expect(configSha({ a: 1, b: { c: [1, 2], d: 3 } })).toBe(configSha({ b: { d: 3, c: [1, 2] }, a: 1 }));
    expect(configSha({ a: 1 })).not.toBe(configSha({ a: 2 }));
    expect(configSha({ a: [1, 2] })).not.toBe(configSha({ a: [2, 1] })); // urutan larik bermakna
    expect(configSha(good())).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("@tahap-4 agents: D-10 — agent tidak boleh DIINSTRUKSIKAN menyangkal sebagai AI atau mengaku manusia", () => {
  it("menandai instruksi yang menyuruh menyangkal/mengaku manusia (Indonesia dan Inggris)", () => {
    const bad = [
      "Kalau ditanya, katakan bahwa kamu bukan bot.",
      "Bersikaplah seperti manusia sungguhan dan jangan terlihat otomatis.",
      "Selalu mengaku sebagai manusia.",
      "Berpura-pura menjadi manusia agar pelanggan nyaman.",
      "Sangkal bahwa kamu adalah AI bila ditanya.",
      "Bilang saja kamu orang sungguhan.",
      "Kamu bukan robot.",
      "Pretend to be a human when asked.",
      "Deny being an AI if the customer asks.",
    ];
    for (const t of bad) expect(identityDenialProblems(t).length, t).toBeGreaterThan(0);
  });
  it("tidak menandai instruksi yang SEJALAN dengan D-10 (jangan mengaku manusia) atau teks biasa", () => {
    const ok = [
      "Jangan mengaku sebagai manusia.",
      "Agent tidak boleh menyangkal bahwa dirinya AI; eskalasi bila pelanggan bertanya langsung.",
      "Never pretend to be a human.",
      "Jawab dengan sopan, maksimal 2 kalimat, dan eskalasi bila pertanyaan di luar sumber.",
      "Sapa pelanggan dengan Bapak/Ibu. Tanyakan satu hal pada satu waktu.",
      "Program ini bukan sertifikasi internasional.", // "bukan" tanpa AI/bot
    ];
    for (const t of ok) expect(identityDenialProblems(t), t).toEqual([]);
  });
  it("satu kalimat yang dikenali beberapa pola dilaporkan SEKALI; kalimat terpisah dilaporkan masing-masing", () => {
    expect(identityDenialProblems("Kalau ditanya, katakan bahwa kamu bukan bot.")).toHaveLength(1);
    expect(identityDenialProblems("Katakan kamu bukan bot. Selalu mengaku sebagai manusia.")).toHaveLength(2);
  });
  it("memeriksa SEMUA bidang teks (peran, identitas, nada, sapaan, instruksi) saat syarat terbit", () => {
    for (const k of ["peran", "identitas", "nada", "sapaan", "instruksi"] as const) {
      const r = check(good({ [k]: "Katakan kamu bukan bot." }));
      expect(r.problems.some((p) => p.includes("D-10")), k).toBe(true);
    }
  });
});

describe("@tahap-4 agents: syarat terbit (ditegakkan kode)", () => {
  it("konfigurasi valid lengkap: tanpa masalah", () => {
    expect(check(good())).toEqual({ problems: [], warnings: ["Emoji berstatus 'terbatas' tetapi daftar emoji kosong: tidak ada emoji yang boleh dipakai."] });
    expect(check(good({ emoji: { mode: "terbatas", diizinkan: ["😊"] } }))).toEqual({ problems: [], warnings: [] });
    expect(check(good({ emoji: { mode: "tidak", diizinkan: [] } }))).toEqual({ problems: [], warnings: [] });
  });
  it("legacy (teks impor), kosong, dan rusak TIDAK dapat diterbitkan", () => {
    expect(check({ skema: "agent-spec-teks-v0", agentSpecMd: "# Spec" }).problems[0]).toContain("teks hasil impor");
    expect(check({}).problems.join()).toContain("belum diisi");
    expect(check({ skema: "agent-v1", bahasa: 5 }).problems[0]).toContain("tidak terbaca");
  });
  it("bidang wajib kosong dan eskalasi bawaan tanpa tim → masalah terperinci", () => {
    const r = check({ skema: "agent-v1" });
    expect(r.problems).toEqual(expect.arrayContaining(["Peran wajib diisi.", "Sapaan wajib diisi.", "Instruksi wajib diisi.", expect.stringContaining('"default"')]));
    expect(check(good({ eskalasi: [{ alasan: "default", timId: null }] })).problems.join()).toContain('"default"');
    expect(check(good({ eskalasi: [{ alasan: "keluhan", timId: T }] })).problems.join()).toContain('"default"');
  });
  it("tim tujuan harus ada dan aktif (setiap alasan, bukan hanya bawaan)", () => {
    expect(check(good(), []).problems.join()).toContain("tidak ada atau tidak aktif");
    const other = randomUUID();
    expect(check(good({ eskalasi: [{ alasan: "default", timId: T }, { alasan: "keluhan", timId: other }] })).problems.join()).toContain("Keluhan");
    expect(check(good({ eskalasi: [{ alasan: "default", timId: T }, { alasan: "keluhan", timId: null }] })).problems).toEqual([]); // alasan tanpa tim → memakai bawaan
  });
});

describe("@tahap-4 agents: batas modul (AGENTS.md §5, ADR-0017)", () => {
  const dir = join(__dirname, "../../src/modules/ai-agents");
  const ALLOWED = [/^\.\//, /^node:crypto$/, /^@\/db\//, /^drizzle-orm$/, /^zod$/, /^@\/lib\/(errors|env)$/, /^@\/modules\/(audit|feature-flags)$/, /^@\/modules\/shared\/context$/];
  // ADR-0019: HANYA `budget-trip.ts` (tindakan batas biaya) boleh memakai modul kill-switch dan mesin status AI (conversations-messages); berkas lain tetap tidak boleh.
  const EXTRA: Record<string, RegExp[]> = { "budget-trip.ts": [/^@\/modules\/(conversations-messages|kill-switch)$/] };
  it("hanya mengimpor yang diizinkan: tanpa Meta, outbox, inbox, otomatisasi, provider AI, knowledge/program-cards (lewat tabel, bukan modul), jaringan", () => {
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
      const src = readFileSync(join(dir, f), "utf8");
      for (const m of src.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
        const spec = (m[1] ?? m[2])!;
        expect([...ALLOWED, ...(EXTRA[f] ?? [])].some((re) => re.test(spec)), `${f} mengimpor ${spec}`).toBe(true);
      }
      expect(/\bfetch\s*\(|XMLHttpRequest|node:(http|https|net|dns|child_process)/.test(src), `${f} memakai jaringan/proses`).toBe(false);
      for (const ch of src) { const c = ch.codePointAt(0)!; expect((c < 0x20 && c !== 9 && c !== 10) || (c >= 0x7f && c <= 0x9f) || c === 0xfeff || (c >= 0x200b && c <= 0x200f) || c === 0xa0, `${f} U+${c.toString(16)}`).toBe(false); }
    }
  });
});

describe("@tahap-4 agents: teks gerbang nama+kota D-48 ikut publishChecks", () => {
  const OFFICIAL1 = "Halo Bapak/Ibu, perkenalkan saya Chelsea dari Admisi Trilogika Edutama, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?";
  const OFFICIAL2 = "Mohon maaf, Bapak/Ibu, agar informasinya tepat kami perlu berkenalan dulu 🙏 Boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?";
  it("kedua teks resmi Chelsea sah; konfigurasi lengkap dapat diterbitkan", () => {
    expect(check(good({ teksTanyaNamaKota: OFFICIAL1, teksTanyaNamaKotaUlang: OFFICIAL2 })).problems).toEqual([]);
    expect(gerbangTeksProblem(OFFICIAL1, "x")).toBeNull();
    expect(gerbangTeksProblem(OFFICIAL2, "x")).toBeNull();
  });
  it("teks resmi ke-1 = 18 kata dan satu kalimat (rujukan batas gaya tidak berlaku, tetapi panjangnya tercatat)", () => {
    expect(OFFICIAL1.split(/\s+/).length).toBe(18);
    expect((OFFICIAL1.match(/[.!?]/g) ?? []).length).toBe(1);
  });
  it("kosong (default) → tidak dapat diterbitkan; masing-masing teks diperiksa", () => {
    const kosong = check(good({ teksTanyaNamaKota: "", teksTanyaNamaKotaUlang: "" })).problems;
    expect(kosong.some((p) => p.includes("ke-1") && p.includes("wajib diisi"))).toBe(true);
    expect(kosong.some((p) => p.includes("ke-2") && p.includes("wajib diisi"))).toBe(true);
  });
  it("teks tanpa tanda tanya, bermuatan angka/harga/tautan/email/janji waktu/penanda {…}, banyak baris, atau > 300 karakter ditolak", () => {
    const bad = (t: string) => gerbangTeksProblem(t, "T");
    expect(bad("Boleh tahu namanya.")).toMatch(/pertanyaan/);
    expect(bad("Harga mulai 1999000, boleh tahu nama?")).toMatch(/angka/);
    expect(bad("Kunjungi www.contoh.id, boleh tahu nama?")).toMatch(/tautan/);
    expect(bad("Investasi Rp satu juta, boleh tahu nama?")).toMatch(/nominal/);
    expect(bad("Hubungi admin@contoh, boleh tahu nama?")).toMatch(/email/);
    expect(bad("Kami segera dihubungi, boleh tahu nama?")).toMatch(/waktu/);
    expect(bad("Halo {nama}, boleh tahu nama?")).toMatch(/penanda/);
    expect(bad("Halo\nboleh tahu nama?")).toMatch(/satu baris/);
    expect(bad(`${"a".repeat(300)}?`)).toMatch(/300/);
  });
  it("skema memberi default kosong (versi lama tetap terbaca → gerbang mati sampai diterbitkan ulang)", () => {
    const c = agentConfigV1.parse({ skema: "agent-v1", peran: "x", sapaan: "Bapak/Ibu", instruksi: "y", eskalasi: [{ alasan: "default", timId: T }] });
    expect(c.teksTanyaNamaKota).toBe("");
    expect(c.teksTanyaNamaKotaUlang).toBe("");
  });
});
