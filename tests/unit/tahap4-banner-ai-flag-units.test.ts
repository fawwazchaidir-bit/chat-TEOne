/**
 * @tahap-4 banner halaman sumber AI (AI Agents, Knowledge, Kartu Program, Jadwal Aktif) MENGIKUTI nilai flag `ai_answers` dari server (ADR-0052).
 * Unit murni (tanpa DB/jaringan/render React): teks ada di modul murni `src/components/ai-usage-notice-text.ts`; sisanya pemeriksaan statis atas sumber.
 *
 * Batas jujur yang dikunci di sini (AGENTS.md §3.7): banner MENJELASKAN SYARAT pemakaian sumber, bukan bukti bahwa AI sedang menjawab. Keadaan menyala tidak boleh memuat klaim
 * "AI aktif"/"sudah menjawab"/"terbukti"/"terhubung"; kill switch, penempatan agent, dan status AI per chat tetap disebut sebagai penentu.
 *
 * Tes dibuat LEBIH DULU dan dijalankan terhadap `src` yang belum diubah (modul teks belum ada ⇒ gagal; berkas lama masih memuat teks usang ⇒ gagal).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const PAGES = ["ai-agents", "knowledge", "kartu-program", "jadwal-aktif"] as const;
type Page = (typeof PAGES)[number];
const STATES = ["mati", "menyala"] as const;

/** Dimuat per tes (bukan impor statis): sebelum modul ada, tiap tes gagal sendiri-sendiri, bukan seluruh berkas gagal dikumpulkan. */
const load = () => import("@/components/ai-usage-notice-text");
const text = async (page: Page, state: (typeof STATES)[number]) => {
  const m = await load();
  return m.plainText(m.AI_USAGE_NOTICE[page][state]);
};

/** Klaim yang TIDAK boleh muncul pada keadaan flag menyala: flag menyala bukan bukti AI aktif/menjawab di chat mana pun. */
const CLAIM_PATTERNS: Array<[string, RegExp]> = [
  ["AI aktif", /\bAI\s+(?:kini\s+|sudah\s+|sedang\s+)?aktif\b/i],
  ["sudah menjawab", /sudah\s+menjawab/i],
  ["menjawab pelanggan", /menjawab\s+pelanggan/i],
  ["sedang menjawab", /sedang\s+menjawab/i],
  ["terbukti/terverifikasi/lulus/terhubung", /terbukti|terverifikasi|\blulus\b|terhubung/i],
  ["AI sungguhan", /AI\s+sungguhan/i],
];
/** Penanda teks usang pada banner lama (hanya benar sebelum pipeline jawab ada). */
const STALE = ["Minggu 3", "belum menjawab pelanggan", "pipeline jawab dibuat", "belum dipakai AI", "dibuat pada tahap berikutnya", "AI belum memakainya", "dibuat pada butir berikutnya", "kelak dipakai AI", "yang kelak"];

describe("@tahap-4 banner AI mengikuti flag ai_answers: teks murni per halaman dan keadaan", () => {
  it("modul murni mengekspor jangkar dan tabel teks untuk KEEMPAT halaman × DUA keadaan (mati, menyala)", async () => {
    const m = await load();
    expect(m.AI_USAGE_ANCHOR.mati).toBe("AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan");
    expect(m.AI_USAGE_ANCHOR.menyala).toBe("Fitur Jawaban AI menyala");
    expect(Object.keys(m.AI_USAGE_NOTICE).sort()).toEqual([...PAGES].sort());
    for (const p of PAGES) expect(Object.keys(m.AI_USAGE_NOTICE[p]).sort(), p).toEqual(["mati", "menyala"]);
  });

  it("keadaan MATI: tiap halaman memuat jangkar 'AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan' dan menyebut flag ai_answers mati; tidak memuat jangkar keadaan menyala", async () => {
    const m = await load();
    for (const p of PAGES) {
      const t = await text(p, "mati");
      expect(t, p).toContain(m.AI_USAGE_ANCHOR.mati);
      expect(t, p).toContain("ai_answers");
      expect(t, p).not.toContain(m.AI_USAGE_ANCHOR.menyala);
    }
  });

  it("keadaan MENYALA: tiap halaman memuat jangkar 'Fitur Jawaban AI menyala' dan menyebut flag ai_answers; tidak memuat jangkar keadaan mati", async () => {
    const m = await load();
    for (const p of PAGES) {
      const t = await text(p, "menyala");
      expect(t, p).toContain(m.AI_USAGE_ANCHOR.menyala);
      expect(t, p).toContain("ai_answers");
      expect(t, p).not.toContain(m.AI_USAGE_ANCHOR.mati);
    }
  });

  it("keadaan MENYALA tidak mengklaim AI aktif/menjawab/terbukti/terhubung (AGENTS §3.7): flag menyala hanyalah syarat, bukan bukti", async () => {
    for (const p of PAGES) {
      const t = await text(p, "menyala");
      for (const [nama, re] of CLAIM_PATTERNS) expect(re.test(t), `${p}: memuat klaim terlarang "${nama}"`).toBe(false);
    }
  });

  it("uji diri pola klaim: menangkap contoh terlarang (klaim AI aktif/menjawab/terbukti) dan tidak menangkap kalimat sah (syarat, penyangkalan)", () => {
    const kena = (s: string) => CLAIM_PATTERNS.some(([, re]) => re.test(s));
    for (const buruk of ["AI aktif di semua chat.", "AI sudah aktif di channel ini.", "AI sudah menjawab pelanggan.", "AI sedang menjawab chat.", "Channel terhubung dan terverifikasi.", "Lulus uji nyata.", "Memakai AI sungguhan."]) expect(kena(buruk), buruk).toBe(true);
    for (const sah of ["status AI chat itu Aktif.", "Halaman ini bukan bukti bahwa sebuah chat sedang dijawab AI.", "AI hanya menjawab chat bila channel-nya punya penempatan agent.", "kartu Aktif, terbit, dipilih agent."]) expect(kena(sah), sah).toBe(false);
  });

  it("keadaan MENYALA tetap menyebut penentu per chat: kill switch, penempatan agent, dan status AI tiap chat (KEEMPAT halaman)", async () => {
    for (const p of PAGES) {
      const t = await text(p, "menyala");
      expect(t, p).toMatch(/kill switch/i);
      expect(t, p).toContain("penempatan agent");
      expect(t, p).toMatch(/status AI/);
    }
  });

  it("keadaan MENYALA: Agents memuat 'dua pihak setuju' dan penegasan bukan bukti; Knowledge, Kartu Program, dan Jadwal Aktif menyebut potongan/teks/baris yang dibaca ikut dikirim ke provider AI (AGENTS §9)", async () => {
    const agents = await text("ai-agents", "menyala");
    expect(agents).toContain("dua pihak setuju");
    expect(agents).toContain("bukan bukti");
    for (const p of ["knowledge", "kartu-program", "jadwal-aktif"] as const) expect(await text(p, "menyala"), p).toContain("provider AI");
  });

  it("kedua keadaan: syarat dua arah dan syarat terbit/aktif disebut per sumber (dibaca dari kode: searchForAgent, loadAgentRuntime, bolehDitawarkan)", async () => {
    for (const s of STATES) {
      const k = await text("knowledge", s);
      expect(k, `knowledge ${s}`).toMatch(/terbit/);
      expect(k, `knowledge ${s}`).toMatch(/aktif/);
      expect(k, `knowledge ${s}`).toMatch(/dipilih/);
      expect(k, `knowledge ${s}`).toMatch(/diizinkan/);
      const c = await text("kartu-program", s);
      expect(c, `kartu ${s}`).toMatch(/terbit/);
      expect(c, `kartu ${s}`).toMatch(/Aktif/);
      const j = await text("jadwal-aktif", s);
      expect(j, `jadwal ${s}`).toMatch(/Terbit/);
      expect(j, `jadwal ${s}`).toMatch(/terbuka/);
    }
    const kartuMenyala = await text("kartu-program", "menyala");
    expect(kartuMenyala).toMatch(/memilih/);
    expect(kartuMenyala).toMatch(/mengizinkan/);
    const knMenyala = await text("knowledge", "menyala");
    expect(knMenyala).toContain("draft tidak pernah dibaca");
  });

  it("kedua keadaan: harga, jadwal, dan link HANYA dari Jadwal Aktif (diperketat dari 'Kartu Program/Jadwal Aktif'; D-25); Kartu Program tetap menyebut JADWAL AKTIF dan (D-25)", async () => {
    for (const p of PAGES) for (const s of STATES) expect(await text(p, s), `${p} ${s}`).not.toContain("Kartu Program/Jadwal Aktif");
    for (const p of ["ai-agents", "knowledge"] as const) for (const s of STATES) expect(await text(p, s), `${p} ${s}`).toMatch(/hanya dari Jadwal Aktif/);
    for (const s of STATES) {
      const k = await text("kartu-program", s);
      expect(k).toContain("JADWAL AKTIF");
      expect(k).toContain("(D-25)");
      const j = await text("jadwal-aktif", s);
      expect(j).toContain("JADWAL AKTIF adalah satu-satunya sumber");
      expect(j).toContain("(D-25)");
    }
  });

  it("Jadwal Aktif, kedua keadaan: 'Status efektif dihitung sistem' ada di TEPAT SATU segmen tebal (dibutuhkan E2E g4-kartu-jadwal) dan 'mengembalikannya ke draft' dipertahankan", async () => {
    const m = await load();
    for (const s of STATES) {
      const segs = m.AI_USAGE_NOTICE["jadwal-aktif"][s];
      const bold = segs.filter((x): x is { b: string } => typeof x === "object" && "b" in x && x.b.includes("Status efektif dihitung sistem"));
      expect(bold, s).toHaveLength(1);
      const t = m.plainText(segs);
      expect(t, s).toContain("mengembalikannya ke draft");
      expect(t, s).toContain("tepat pada cut-off sudah tutup");
    }
  });

  it("jangkar keadaan hanya di segmen tebal (satu per teks) dan plainText meratakan segmen tanpa penanda markup", async () => {
    const m = await load();
    for (const p of PAGES) for (const s of STATES) {
      const segs = m.AI_USAGE_NOTICE[p][s];
      const anchorBold = segs.filter((x) => typeof x === "object" && "b" in x && x.b === m.AI_USAGE_ANCHOR[s]);
      expect(anchorBold, `${p} ${s}`).toHaveLength(1);
      expect(m.plainText(segs), `${p} ${s}`).not.toMatch(/[<>]|&amp;|\{b:|\[object/);
    }
    expect(m.plainText(["a ", { b: "b" }, " c ", { i: "d" }, " ", { code: "e" }])).toBe("a b c d e");
  });

  it("penerima uji disebut SEKALI, hanya pada keadaan MENYALA di halaman Agents (P1); tiga halaman lain tidak membawanya", async () => {
    const agents = await text("ai-agents", "menyala");
    expect(agents.match(/Penerima uji/g) ?? []).toHaveLength(1);
    expect(await text("ai-agents", "mati")).not.toMatch(/Penerima uji/);
    for (const p of ["knowledge", "kartu-program", "jadwal-aktif"] as const) for (const s of STATES) expect(await text(p, s), `${p} ${s}`).not.toMatch(/Penerima uji/i);
  });

  it("tidak ada penanda teks usang pada teks baru (kedua keadaan, keempat halaman) dan tidak ada lencana 'Belum tersedia' (fitur sudah ada)", async () => {
    for (const p of PAGES) for (const s of STATES) {
      const t = await text(p, s);
      for (const w of STALE) expect(t, `${p} ${s}: "${w}"`).not.toContain(w);
      expect(t, `${p} ${s}`).not.toContain("Belum tersedia");
    }
  });
});

/** Menghapus komentar kode agar pemeriksaan teks tampil tidak terkecoh oleh catatan pengembang (komentar sejarah boleh menyebut istilah lama). */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "$1")).join("\n");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = path.join(dir, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : []; });

describe("@tahap-4 banner AI mengikuti flag ai_answers: pemeriksaan statis atas sumber", () => {
  const PAGE_FILE: Record<Page, string> = {
    "ai-agents": "src/app/(app)/ai-agents/page.tsx", knowledge: "src/app/(app)/knowledge/page.tsx", "kartu-program": "src/app/(app)/kartu-program/page.tsx", "jadwal-aktif": "src/app/(app)/jadwal-aktif/page.tsx",
  };
  const COMP_FILE: Record<Page, string> = {
    "ai-agents": "src/components/ai-agents-manager.tsx", knowledge: "src/components/knowledge-manager.tsx", "kartu-program": "src/components/program-cards-manager.tsx", "jadwal-aktif": "src/components/jadwal-aktif-manager.tsx",
  };

  it("tiap page.tsx membaca flag ai_answers di SERVER, SESUDAH gerbang ai_agents (hanya dihitung bila halaman dirender), dan meneruskannya sebagai prop aiAnswersOn", () => {
    for (const p of PAGES) {
      const t = stripComments(read(PAGE_FILE[p]));
      const iGate = t.indexOf('isFeatureEnabled("ai_agents")');
      const iFlag = t.indexOf('isFeatureEnabled("ai_answers")');
      expect(iGate, p).toBeGreaterThan(-1);
      expect(iFlag, p).toBeGreaterThan(iGate);
      expect(t, p).toMatch(/const aiAnswersOn = await isFeatureEnabled\("ai_answers"\);/);
      expect(t, p).toMatch(/aiAnswersOn=\{aiAnswersOn\}/);
      expect(t.match(/isFeatureEnabled\("ai_answers"\)/g) ?? [], p).toHaveLength(1);
    }
  });

  it("tiap komponen klien menerima aiAnswersOn: boolean (WAJIB, bukan opsional), memakai <AiUsageNotice page=… aiAnswersOn={aiAnswersOn}/>, dan TIDAK membaca flag sendiri (tanpa @/modules, tanpa isFeatureEnabled)", () => {
    for (const p of PAGES) {
      const t = stripComments(read(COMP_FILE[p]));
      expect(t, p).toMatch(/aiAnswersOn: boolean/);
      expect(t, p).not.toMatch(/aiAnswersOn\?:/);
      expect(t, p).toContain(`<AiUsageNotice page="${p}" aiAnswersOn={aiAnswersOn} />`);
      expect(t, p).not.toMatch(/isFeatureEnabled|from\s+["']@\/db/);
    }
  });

  it("komponen banner dan modul teks murni: tanpa React di modul teks, tanpa @/modules atau @/db di keduanya, dan tanpa state/efek di komponen (teks datang dari server lewat prop)", () => {
    const txt = stripComments(read("src/components/ai-usage-notice-text.ts"));
    const cmp = stripComments(read("src/components/ai-usage-notice.tsx"));
    expect(txt).not.toMatch(/from\s+["'](?:react|@\/modules|@\/db|@\/lib)/);
    expect(cmp).not.toMatch(/from\s+["'](?:@\/modules|@\/db|@\/lib)/);
    expect(cmp).not.toMatch(/useState|useEffect|fetch\(/);
    expect(cmp).toContain('<div className="notice info" role="status">');
    expect(cmp).not.toMatch(/text\/csv|new Blob/); // tahap5-units mengunci satu-satunya `text/csv` di komponen
  });

  it("guard teks usang: tidak ada lagi 'Minggu 3', 'belum menjawab pelanggan', 'pipeline jawab dibuat', 'belum dipakai AI', 'dibuat pada tahap/butir berikutnya', 'AI belum memakainya', 'kelak dipakai AI' pada teks tampil di src/app dan src/components", () => {
    const hits: string[] = [];
    for (const d of ["src/app", "src/components"]) for (const f of walk(path.join(root, d))) {
      const t = stripComments(readFileSync(f, "utf8"));
      for (const w of STALE) if (t.includes(w)) hits.push(`${path.relative(root, f)}: "${w}"`);
    }
    expect(hits).toEqual([]);
  });

  it("guard statis: kalimat longgar 'Kartu Program/Jadwal Aktif' (harga/jadwal/link) tidak ada di SELURUH src/app dan src/components; sub 'Agent Spec' menyebut 'hanya dari Jadwal Aktif (D-25)'; petunjuk izin kartu tidak menunjuk kontrol yang tidak ada (peninjau BRA-01, BRA-04)", () => {
    const hits: string[] = [];
    for (const d of ["src/app", "src/components"]) for (const f of walk(path.join(root, d))) {
      if (stripComments(readFileSync(f, "utf8")).includes("Kartu Program/Jadwal Aktif")) hits.push(path.relative(root, f));
    }
    expect(hits).toEqual([]);
    const agents = stripComments(read("src/components/ai-agents-manager.tsx"));
    expect(agents).toContain("hanya dari Jadwal Aktif (D-25)");
    expect(agents).not.toContain("diatur di Kartu Program / Knowledge");
    expect(agents).toContain("izin kartu belum punya kontrol di halaman Kartu Program");
  });

  it("guard statis: empat teks usang kecil di luar banner diperbaiki (subjudul Kartu Program, 'Belum ada agent' di Knowledge, teks ID chat di panel Kill switch) dan lencana halaman Kill switch tidak lagi menyatakan otomatisasi nyata 'belum ada'", () => {
    expect(stripComments(read("src/app/(app)/kartu-program/page.tsx"))).not.toMatch(/yang kelak dipakai AI/);
    expect(stripComments(read("src/components/knowledge-manager.tsx"))).toContain("Belum ada agent. Buat agent di halaman AI Agents.");
    expect(stripComments(read("src/components/admin-forms.tsx"))).not.toMatch(/Belum ada chat di Tahap 1/);
    expect(stripComments(read("src/app/(app)/kill-switch/page.tsx"))).not.toMatch(/otomatisasi nyata \(AI sungguhan, follow-up\) belum ada/);
  });
});
