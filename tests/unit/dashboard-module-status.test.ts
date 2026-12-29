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

/**
 * Flag Tahap 6 dipisah (masukan peninjauan PR #105): `template_whatsapp` (sinkron daftar + kirim template MANUAL) dan `follow_up` (follow-up OTOMATIS FU-1/FU-2) = DUA baris di Beranda.
 * Asersi lama pada baris "Template & follow-up" (`row()` mencari flag `follow_up`) kini diterapkan pada baris template (flag `template_whatsapp`) atau pada kedua baris;
 * perubahan tiap asersi dijelaskan di komentar masing-masing. Tidak ada asersi lama yang dihapus.
 */
describe("@tahap-6 Beranda — baris Template WhatsApp dan baris Follow-up otomatis jujur, terpisah (ADR-0045)", () => {
  /** Baris template (dulu `row()` mencari flag `follow_up`; sejak flag dipisah = `template_whatsapp`). */
  const row = () => MODULE_STATUS.find((m) => m.flag === "template_whatsapp");
  /** Baris follow-up otomatis (flag `follow_up`): belum dibuat pada PR A. */
  const fuRow = () => MODULE_STATUS.find((m) => m.flag === "follow_up");
  const REPORT = "docs/reports/tahap-6.md";
  const hasFollowUpModule = () => existsSync(path.join(root, "src/modules/follow-up"));
  it("baris ada pada tahap 6 dan tahap 6 sudah menjadi tahap berjalan (kode template ada); gate 6 belum diputuskan ⇒ tidak ada klaim 'Terbukti nyata' (pada KEDUA baris)", () => {
    expect(row()).toBeDefined();
    expect(row()!.stage).toBe(6);
    expect(fuRow()).toBeDefined(); // ditambah: baris follow-up otomatis terpisah
    expect(fuRow()!.stage).toBe(6);
    expect(CURRENT_STAGE).toBeGreaterThanOrEqual(6);
    expect(GATE_DECISIONS.some((g) => g.gate === 6)).toBe(false);
    expect(["nyata", "nyata_sebagian"]).not.toContain(row()!.status);
    expect(["nyata", "nyata_sebagian"]).not.toContain(fuRow()!.status); // ditambah: baris follow-up pun tidak boleh mengklaim nyata
  });
  it("'Terbukti simulasi' menuntut laporan tertulis (docs/reports/tahap-6.md), bukan sekadar berkas tes: tanpa laporan statusnya hanya 'dibuat'/'belum'; dengan laporan baris boleh 'simulasi' hanya bila bukti baris MENUNJUK laporan itu (kedua baris)", () => {
    const reportExists = existsSync(path.join(root, REPORT));
    // Asersi lama untuk satu baris; kini dijalankan untuk baris template DAN baris follow-up otomatis.
    for (const r of [row()!, fuRow()!]) {
      if (r.status === "simulasi") {
        expect(reportExists, `${r.module}: status 'simulasi' tanpa laporan Tahap 6`).toBe(true);
        expect(r.evidence, `${r.module}: bukti baris 'simulasi' harus mencantumkan laporan`).toContain(REPORT);
      } else {
        expect(["dibuat", "belum"], `${r.module}: status ${r.status}`).toContain(r.status);
      }
      if (!reportExists) expect(["dibuat", "belum"], r.module).toContain(r.status); // kontras eksplisit: tanpa laporan tidak pernah naik
    }
  });
  it("keterangan baris tidak basi terhadap modul follow-up: selama src/modules/follow-up belum ada, keterangan baris FOLLOW-UP menyatakan follow-up belum dibuat; begitu modulnya ada, bukti baris follow-up wajib menunjuk berkas di dalamnya dan keterangan tidak lagi menyatakan modulnya belum ada", () => {
    // Asersi lama dipindah dari baris template ke baris follow-up otomatis: keterangan baris template kini tidak lagi membahas penjadwal (hanya menyebut pemisahan flag).
    if (!hasFollowUpModule()) {
      expect(fuRow()!.note).toMatch(/follow-up[^.]*belum dibuat/i);
    } else {
      expect(fuRow()!.evidence.some((e) => e.startsWith("src/modules/follow-up/")), "modul follow-up ada tetapi bukti baris follow-up belum menunjuknya").toBe(true);
      expect(fuRow()!.note).not.toMatch(/(?:modul|kode) follow-up[^.]*belum (?:dibuat|ada)/i);
    }
  });
  it("bukti baris menunjuk kode template yang benar-benar ada (bukan dokumen rencana)", () => {
    expect(row()!.evidence.length).toBeGreaterThan(0);
    for (const e of row()!.evidence) expect(existsSync(path.join(root, e)), e).toBe(true);
    expect(row()!.evidence).toContain("src/modules/templates/service.ts");
  });
  it("(baru) dua baris terpisah dengan flag berbeda: template_whatsapp ≠ follow_up; baris template 'dibuat' (belum ada laporan Tahap 6), baris follow-up BUKAN dibuat/simulasi/nyata dan buktinya kosong selama modul follow-up belum ada", () => {
    expect(row()).not.toBe(fuRow());
    expect(row()!.flag).toBe("template_whatsapp");
    expect(fuRow()!.flag).toBe("follow_up");
    expect(MODULE_STATUS.filter((m) => m.flag === "template_whatsapp")).toHaveLength(1);
    expect(MODULE_STATUS.filter((m) => m.flag === "follow_up")).toHaveLength(1);
    expect(row()!.module).not.toBe(fuRow()!.module);
    if (!existsSync(path.join(root, REPORT))) expect(row()!.status).toBe("dibuat"); // kode ada, laporan belum ada ⇒ tidak naik
    expect(row()!.status).not.toBe("belum"); // kodenya ada
    if (!hasFollowUpModule()) {
      expect(fuRow()!.status).toBe("belum");
      expect(fuRow()!.evidence).toEqual([]);
      expect(["dibuat", "simulasi", "nyata", "nyata_sebagian"]).not.toContain(fuRow()!.status);
    }
  });
  it("(baru) keterangan baris template menyebut pemisahannya dari follow_up (template diuji tanpa menyalakan follow-up otomatis); keterangan baris follow-up menyebut flag follow_up dan penguncian D-50", () => {
    expect(row()!.note).toMatch(/template_whatsapp/);
    expect(row()!.note).toMatch(/terpisah dari follow_up/);
    expect(row()!.note).toMatch(/tanpa menyalakan follow-up otomatis/);
    expect(fuRow()!.note).toMatch(/follow_up/);
    expect(fuRow()!.note).toMatch(/D-50/);
    expect(fuRow()!.note).toMatch(/belum dibuat/i);
  });
  it("(PR C, baru) status 'simulasi' pada kedua baris jujur: bukti menunjuk laporan Tahap 6; keterangan memakai SATU rumusan 'Terbukti simulasi (Meta tiruan); belum terbukti nyata', menyebut flag tetap mati dan belum adanya uji Meta sungguhan, tanpa 'lulus'/'terhubung'/'aktif' dan tanpa 'terbukti nyata' tak berkualifikasi; tidak ada baris Tahap 6 'nyata'", () => {
    // Asersi baru (PR C). Asersi lama pada baris-baris ini ('tanpa laporan tidak pernah naik', bukti berkas ada, penjaga kata) tetap berlaku di atas; yang ditambah hanya penjaga isi keterangan begitu baris naik ke 'simulasi'.
    for (const r of [row()!, fuRow()!]) {
      expect(["nyata", "nyata_sebagian"], r.module).not.toContain(r.status);
      if (r.status !== "simulasi") continue; // tanpa laporan baris tetap 'dibuat' (asersi di atas); aturan di bawah berlaku begitu baris naik
      expect(r.evidence, r.module).toContain(REPORT);
      expect(r.note, r.module).toMatch(/Terbukti simulasi \(Meta tiruan\); belum terbukti nyata/);
      expect(r.note, r.module).toMatch(/Meta sungguhan/); // yang belum nyata disebut terang-terangan
      expect(r.note, r.module).toMatch(new RegExp(`flag ${r.flag} yang mati`)); // kedua flag tetap mati: simulasi bukan izin menyalakan
      expect(r.note.replace(/belum terbukti nyata/gi, ""), r.module).not.toMatch(/terbukti nyata/i);
      expect(r.note, r.module).not.toMatch(/\b(terhubung|lulus|aktif)\b/i);
      expect(r.note, r.module).not.toMatch(/hasil uji simulasi belum dilaporkan|laporan Tahap 6 belum dibuat|tes simulasi (?:sudah )?ditulis/i); // sisa rumusan 'dibuat' yang kini keliru
    }
    expect(MODULE_STATUS.filter((m) => m.stage === 6 && (m.status === "nyata" || m.status === "nyata_sebagian"))).toEqual([]);
  });
  it("kedua flag bawaan MATI: tidak ada migrasi, seed, skrip, atau konfigurasi deploy yang menyalakan `follow_up` maupun `template_whatsapp` (menyalakan = keputusan operator per lingkungan, D-31/D-50)", () => {
    // Asersi lama hanya memeriksa `follow_up`; diperluas ke `template_whatsapp` (flag baru hasil pemisahan). Pemeriksaan per flag agar pesan galat menyebut flag yang bocor.
    const dirs = ["drizzle", "db", "scripts", "deploy"];
    const files: string[] = [];
    const walkDir = (d: string) => { for (const e of readdirSync(path.join(root, d), { withFileTypes: true })) { const rel = `${d}/${e.name}`; if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== "meta") walkDir(rel); } else if (/\.(sql|ts|mjs|sh|yml|yaml|json|conf|env)$/.test(e.name) || !e.name.includes(".")) files.push(rel); } };
    for (const d of dirs) if (existsSync(path.join(root, d))) walkDir(d);
    files.push("docker-compose.yml", "Dockerfile");
    expect(files.length, "pemindaian harus mencakup berkas nyata").toBeGreaterThan(2);
    // DIPERKETAT/DIUBAH di PR B1 (ADR-0046 §10): sebelumnya cukup substring `follow_up`. Migrasi 0024 kini sah memuat NAMA TABEL `follow_up_*` (substring itu muncul), jadi yang dilarang adalah KUNCI flag persis
    // (`"follow_up"`/`'follow_up'`/`` `follow_up` ``) di seed/skrip/deploy, serta setiap PENULISAN (INSERT/UPDATE) ke tabel `feature_flag_overrides` pada migrasi sesudah 0000 dan pada seed/skrip (pembacaan untuk bukti diizinkan). Keduanya tetap menangkap seed/migrasi yang menyalakan flag.
    for (const flag of ["follow_up", "template_whatsapp"]) {
      const quoted = new RegExp(`["'\`]${flag}["'\`]`);
      // Berkas `drizzle/` dikecualikan dari pencocokan kunci persis: `'follow_up'` kini juga NILAI sumber pesan pada CHECK `messages_source` (migrasi 0024), bukan kunci flag. Migrasi tetap dijaga oleh
      // pemeriksaan `feature_flag_overrides` di bawah (satu-satunya cara menyalakan flag lewat data).
      const hits = files.filter((f) => !f.startsWith("drizzle/") && existsSync(path.join(root, f)) && quoted.test(read(f)));
      expect(hits, `flag ${flag} (kunci persis) disebut/dinyalakan di berkas seed/skrip/deploy`).toEqual([]);
    }
    const overrideWriters = files.filter((f) => existsSync(path.join(root, f)) && !/^drizzle\/0000_/.test(f) && /(?:insert\s+into|update)\s+"?(?:public"?\.)?"?feature_flag_overrides/i.test(read(f)));
    expect(overrideWriters, "tidak ada migrasi/seed/skrip yang MENULIS ke tabel feature_flag_overrides (pembacaan untuk bukti, mis. scripts/bukti/q4.sql, boleh)").toEqual([]);
  });
});

describe("@tahap-6 Beranda — baris Tahap 5 tidak naik ke 'nyata' tanpa bukti nyata G5-02", () => {
  const T5 = "Label, pipeline & laporan";
  const row = () => MODULE_STATUS.find((m) => m.module === T5);
  /** Berkas bukti uji NYATA Golden G6 / CCP 5.x (G5-02) yang di-commit pemilik/operator di docs/reports/bukti. Belum ada saat uji ini ditulis. */
  const proof = () => readdirSync(path.join(root, "docs/reports/bukti")).filter((f) => /g5-02|gate-5-uji-nyata|golden-g6-nyata/i.test(f)).map((f) => `docs/reports/bukti/${f}`);
  it("baris ada (Tahap 5, flag labels_pipelines) dan Gate 5 sudah diputuskan LANJUT TERBATAS — keputusan gate saja BUKAN bukti nyata (pemeriksaan umum 'tahap yang gatenya diputuskan' meloloskan 'nyata' tanpa bukti)", () => {
    expect(row()).toBeDefined();
    expect(row()).toMatchObject({ stage: 5, flag: "labels_pipelines" });
    expect(GATE_DECISIONS.find((g) => g.gate === 5)?.decision).toBe("LANJUT TERBATAS");
  });
  it("selama berkas bukti nyata G5-02 belum ada, baris BUKAN 'nyata'/'nyata_sebagian' (dan tidak lebih tinggi dari 'simulasi'); bila bukti ada, status nyata wajib mencantumkan berkas itu di evidence", () => {
    const p = proof();
    if (p.length === 0) {
      expect(["nyata", "nyata_sebagian"], `status ${row()!.status}`).not.toContain(row()!.status);
      expect(["simulasi", "dibuat", "belum"]).toContain(row()!.status);
    } else if (row()!.status === "nyata" || row()!.status === "nyata_sebagian") {
      expect(p.some((f) => row()!.evidence.includes(f)), "status nyata tanpa merujuk berkas bukti G5-02").toBe(true);
    } else {
      expect(["simulasi", "dibuat", "belum"]).toContain(row()!.status);
    }
  });
  it("keterangan baris Tahap 5 mengakui uji nyata belum dilakukan (G5-02) selama bukti nyata belum ada", () => {
    if (proof().length === 0) expect(row()!.note).toMatch(/G5-02/);
    else expect(row()!.note.length).toBeGreaterThan(0);
  });
});
