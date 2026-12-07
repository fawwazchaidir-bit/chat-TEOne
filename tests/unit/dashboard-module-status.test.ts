/**
 * Beranda — status modul berbukti (AGENTS.md §4). Tanpa database/jaringan.
 * Tujuan: tabel status di Beranda tidak basi diam-diam. CI gagal bila keputusan gate di `docs/gates/` berubah, bila feature flag baru
 * ditambahkan tanpa baris status, atau bila sebuah baris mengklaim bukti yang berkasnya tidak ada.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURE_FLAGS } from "@/modules/feature-flags";
import { CURRENT_STAGE, dashboardSubtitle, EVIDENCE_LABEL, FLAGS_WITHOUT_ROW, GATE_DECISIONS, lastDecidedGate, MODULE_STATUS } from "@/modules/feature-flags/module-status";

const root = path.resolve(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

/** Keputusan pemilik yang tertulis di docs/gates/gate-N.md: "**Gate N: KEPUTUSAN**" atau formulir "KEPUTUSAN: ... [x] KEPUTUSAN". */
function decisionInDocs(gate: number): string | null {
  const f = `docs/gates/gate-${gate}.md`;
  if (!existsSync(path.join(root, f))) return null;
  const t = read(f);
  const bold = [...t.matchAll(new RegExp(`\\*\\*Gate ${gate}: (LANJUT TERBATAS|LANJUT|TAHAN)\\*\\*`, "g"))].map((m) => m[1] ?? "");
  const form = [...t.matchAll(/KEPUTUSAN:[^\n]*?\[x\]\s+(LANJUT TERBATAS|LANJUT|TAHAN)/gi)].map((m) => (m[1] ?? "").toUpperCase());
  const all = [...bold, ...form];
  return all.at(-1) ?? null;
}

describe("@tahap-4 Beranda — status modul berbukti, tidak basi", () => {
  it("keputusan gate di registri sama dengan yang tercatat di docs/gates/gate-N.md (gate baru diputuskan ⇒ registri wajib diperbarui)", () => {
    for (const g of GATE_DECISIONS) expect(g.decision, `Gate ${g.gate}`).toBe(decisionInDocs(g.gate));
    // gate berikutnya yang sudah punya berkas juga harus ada di registri
    for (let n = 1; n <= 9; n++) if (decisionInDocs(n)) expect(GATE_DECISIONS.some((g) => g.gate === n), `Gate ${n} belum ada di GATE_DECISIONS`).toBe(true);
  });

  it("tag titik-kembali yang diklaim tercatat di docs/gates (tidak mengarang tag)", () => {
    const docs = readdirSync(path.join(root, "docs/gates")).filter((f) => f.endsWith(".md")).map((f) => read(`docs/gates/${f}`)).join("\n");
    for (const g of GATE_DECISIONS.filter((x) => x.tag)) expect(docs, `Gate ${g.gate}`).toContain(g.tag!);
  });

  it("setiap feature flag pengguna punya baris status; setiap flag di baris terdaftar", () => {
    const keys = new Set<string>(FEATURE_FLAGS.map((f) => f.key));
    for (const m of MODULE_STATUS) if (m.flag) expect(keys.has(m.flag), m.module).toBe(true);
    for (const f of FEATURE_FLAGS) {
      if (FLAGS_WITHOUT_ROW.includes(f.key)) continue;
      expect(MODULE_STATUS.some((m) => m.flag === f.key), `flag ${f.key} tanpa baris di MODULE_STATUS`).toBe(true);
    }
  });

  it("klaim bukti menunjuk berkas yang ada; 'Belum dibuat' tidak mengklaim bukti", () => {
    for (const m of MODULE_STATUS) {
      if (m.status === "belum") { expect(m.evidence, m.module).toEqual([]); continue; }
      expect(m.evidence.length, m.module).toBeGreaterThan(0);
      for (const e of m.evidence) expect(existsSync(path.join(root, e)), `${m.module}: ${e}`).toBe(true);
    }
  });

  it("tidak ada klaim 'Terbukti nyata' untuk tahap yang gatenya belum diputuskan; tahap setelah tahap berjalan = Belum dibuat", () => {
    const decided = new Set(GATE_DECISIONS.filter((g) => g.decision === "LANJUT" || g.decision === "LANJUT TERBATAS").map((g) => g.gate));
    for (const m of MODULE_STATUS) {
      if (m.status === "nyata" || m.status === "nyata_sebagian") expect(decided.has(m.stage), m.module).toBe(true);
      if (m.stage > CURRENT_STAGE) expect(m.status, m.module).toBe("belum");
    }
    // Gate tahap berjalan belum diputuskan ⇒ tidak ada modul Tahap 4 yang "nyata" (yang nyata baru uji sambung OpenRouter).
    expect(MODULE_STATUS.filter((m) => m.stage === CURRENT_STAGE).every((m) => m.status === "simulasi" || m.status === "dibuat" || m.status === "belum")).toBe(true);
  });

  it("label status hanya istilah AGENTS.md §4; keterangan tidak mengklaim 'terhubung'/'lulus'/'aktif'", () => {
    expect(Object.values(EVIDENCE_LABEL).sort()).toEqual(["Belum dibuat", "Dibuat, belum diuji", "Terbukti nyata", "Terbukti nyata sebagian", "Terbukti simulasi"]);
    for (const m of MODULE_STATUS) expect(m.note, m.module).not.toMatch(/\b(terhubung|lulus|aktif)\b/i);
    const page = read("src/app/(app)/dashboard/page.tsx");
    expect(page).not.toMatch(/Fondasi TE One \(Tahap 1\)/);
    expect(page).toMatch(/isFeatureEnabled/);
  });

  it("subjudul dibentuk dari gate terakhir yang diputuskan + jumlah flag menyala", () => {
    const g = lastDecidedGate();
    expect(g).not.toBeNull();
    const s = dashboardSubtitle(2, 7);
    expect(s).toContain(`Gate ${g!.gate}: ${g!.decision} (${g!.date})`);
    expect(s).toContain(`Tahap ${CURRENT_STAGE} sedang dibangun di balik feature flag`);
    expect(s).toContain("2 dari 7 fitur menyala di lingkungan ini");
    expect(s).not.toMatch(/Belum ada koneksi WhatsApp/);
  });
});
