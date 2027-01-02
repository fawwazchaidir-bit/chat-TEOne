/**
 * @tahap-4 banner halaman sumber AI (AI Agents, Knowledge, Kartu Program, Jadwal Aktif) MENGIKUTI nilai flag `ai_answers` dari server (ADR-0052).
 * Unit murni (tanpa DB/jaringan/browser): teks ada di modul murni `src/components/ai-usage-notice-text.ts`; sisanya pemeriksaan statis atas sumber dan, untuk bentuk HTML banner, render statis di server (`react-dom/server`; efek klien tidak berjalan).
 *
 * PR "kartu mengizinkan agent + banner ringkas untuk HP": teks keadaan menyala dipecah menjadi LEAD (selalu terlihat) + DETAIL (dilipat di bawah "Syarat selengkapnya") TANPA mengubah satu karakter pun; snapshot literal
 * `FULL_MENYALA`/`FULL_MATI` mengunci teks lama, dan larangan klaim (ADR-0052) berlaku pada LEAD, DETAIL, dan gabungan. Asersi lama yang berubah: (1) komponen kini memakai SATU `useEffect` (matchMedia) sehingga larangan
 * `useState|useEffect|fetch(` dipersempit menjadi larangan state React/fetch/penyimpanan browser/pembacaan flag + tepat satu efek; (2) "izin kartu belum punya kontrol" diganti "izin kartu diatur di halaman Kartu Program (...)" dan "belum punya kontrol" dilarang.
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

/**
 * SNAPSHOT LITERAL teks banner (plainText) SEBELUM dilipat (ADR-0052 + PR "banner ringkas untuk HP"): teks penuh keadaan MENYALA dipecah menjadi LEAD (selalu terlihat) + DETAIL (dilipat) TANPA mengubah satu
 * karakter pun, tanpa urutan ulang, tanpa klaim baru; keadaan MATI tidak disentuh sama sekali. SATU penambahan disengaja (review PR A): kalimat jangkar tiga halaman (knowledge, kartu-program, jadwal-aktif) kini diakhiri klausa
 * "tetapi itu belum berarti AI menjawab di sebuah chat." (sama persis dengan yang sudah ada di AI Agents), supaya kalimat yang selalu terlihat di HP tidak berdiri sebagai "menyala" polos. Klausa itu penyangkalan, bukan klaim. Salinan ini sengaja literal (bukan turunan dari modul) supaya perubahan teks yang tidak disengaja tertangkap.
 */
const FULL_MATI: Record<Page, string> = {
  "ai-agents": "AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan (flag ai_answers mati; hanya Super Admin yang dapat menyalakannya di Kill switch & flag). Halaman ini tetap mengatur agent, sumber yang boleh dibaca, dan penempatannya, tetapi pesan pelanggan baru tidak dijawab AI selama flag itu mati (job yang sudah berjalan saat flag dimatikan dapat selesai). Sumber dibaca hanya bila dua pihak setuju: versi agent memilih sumber dan sumber mengizinkan agent. Harga, jadwal, dan link hanya dari Jadwal Aktif.",
  "knowledge": "AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan (flag ai_answers mati), jadi knowledge ini tidak dibaca AI untuk pelanggan. Bila fitur dinyalakan, hanya versi terbit dari sumber aktif yang boleh dibaca, dan hanya oleh agent yang dipilih versi terbit agent itu dan diizinkan sumbernya. Harga, jadwal, dan link tidak diambil dari sini (hanya dari Jadwal Aktif). Jangan unggah data pelanggan atau rahasia.",
  "kartu-program": "Sumber harga/jadwal/link adalah JADWAL AKTIF, bukan kartu (D-25). Kartu berisi fakta, syarat, alur, dan jawaban cepat. AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan (flag ai_answers mati), jadi kartu tidak dipakai AI untuk pelanggan. Bila fitur dinyalakan, hanya versi terbit dari kartu yang Aktif yang boleh dipakai.",
  "jadwal-aktif": "JADWAL AKTIF adalah satu-satunya sumber tanggal, cut-off, harga, DP, dan link (D-25). Status efektif dihitung sistem: terbuka hanya bila Status = Buka dan cut-off belum lewat (WIB; tepat pada cut-off sudah tutup). AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan (flag ai_answers mati), jadi tidak ada baris yang ditawarkan AI kepada pelanggan. Bila fitur dinyalakan, hanya baris Terbit dengan status efektif terbuka yang boleh ditawarkan. Mengubah data penawaran pada baris terbit mengembalikannya ke draft; menutup (Tutup/Penuh) tidak.",
};
const FULL_MENYALA: Record<Page, string> = {
  "ai-agents": "Fitur Jawaban AI menyala (flag ai_answers), tetapi itu belum berarti AI menjawab di sebuah chat. AI hanya menjawab chat bila channel-nya punya penempatan agent (agent berstatus aktif dan punya versi terbit; draft tidak dipakai), status AI chat itu Aktif, dan kill switch (chat, channel, fitur, atau global) tidak menyala; pemeriksaan lain sebelum kirim (pesan layak, jendela layanan, batas balasan dan biaya) tetap berlaku. Di lingkungan non-production atau channel mode uji, jawaban hanya dikirim ke nomor di daftar Penerima uji (menu Alat uji integrasi). Sumber dibaca hanya bila dua pihak setuju: versi terbit agent memilih sumber dan sumber mengizinkan agent. Harga, jadwal, dan link hanya dari Jadwal Aktif. Halaman ini bukan bukti bahwa sebuah chat sedang dijawab AI.",
  "knowledge": "Fitur Jawaban AI menyala (flag ai_answers), tetapi itu belum berarti AI menjawab di sebuah chat. Knowledge dibaca AI hanya bila sumbernya aktif, yang dibaca adalah versi terbit (draft tidak pernah dibaca), sumber itu dipilih oleh versi terbit agent yang berstatus aktif, dan sumbernya diizinkan untuk agent itu (knowledge khusus agent hanya untuk agent pemiliknya). Potongan yang dibaca ikut dikirim ke provider AI. Dibaca tidak sama dengan menjawab: kill switch, penempatan agent di channel, dan status AI tiap chat tetap menentukan apakah sebuah chat dijawab. Harga, jadwal, dan link tidak diambil dari sini (hanya dari Jadwal Aktif). Jangan unggah data pelanggan atau rahasia.",
  "kartu-program": "Sumber harga/jadwal/link adalah JADWAL AKTIF, bukan kartu (D-25). Kartu berisi fakta, syarat, alur, dan jawaban cepat. Fitur Jawaban AI menyala (flag ai_answers), tetapi itu belum berarti AI menjawab di sebuah chat. Kartu dipakai AI hanya bila kartunya Aktif, yang dipakai adalah versi terbit (draft tidak pernah dipakai), versi terbit agent memilih kartu itu, dan kartu mengizinkan agent itu. Ringkasan kartu yang diizinkan dan teks kartu yang relevan ikut dikirim ke provider AI. Dipakai tidak sama dengan menjawab: kill switch, penempatan agent di channel, dan status AI tiap chat tetap menentukan apakah sebuah chat dijawab.",
  "jadwal-aktif": "JADWAL AKTIF adalah satu-satunya sumber tanggal, cut-off, harga, DP, dan link (D-25). Status efektif dihitung sistem: terbuka hanya bila Status = Buka dan cut-off belum lewat (WIB; tepat pada cut-off sudah tutup). Fitur Jawaban AI menyala (flag ai_answers), tetapi itu belum berarti AI menjawab di sebuah chat. AI hanya boleh menawarkan baris yang Terbit dan berstatus efektif terbuka saat itu, hanya untuk KODE dari kartu yang dipakai agent (kartu Aktif, terbit, dipilih agent, dan mengizinkan agent); harga, tanggal, dan link dalam jawaban diperiksa kode terhadap baris ini, dan link disisipkan sistem. Baris terbuka (tanpa link) ikut dikirim ke provider AI. Itu bukan bukti bahwa sebuah chat sedang dijawab AI: kill switch, penempatan agent di channel, dan status AI tiap chat tetap menentukan. Mengubah data penawaran pada baris terbit mengembalikannya ke draft (termasuk membuka kembali baris yang sudah ditutup), dan baris itu tidak ditawarkan sampai diterbitkan ulang; menutup (Tutup/Penuh) tidak.",
};
/** Batas panjang LEAD (karakter polos): cukup untuk beberapa baris di layar HP 390px tanpa menggulir jauh. */
const LEAD_MAKS = 340;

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

  it("larangan klaim yang sama berlaku pada LEAD (bagian yang selalu terlihat di HP), pada DETAIL (bagian yang dilipat), dan pada gabungan keduanya", async () => {
    const m = await load();
    expect(m.AI_USAGE_LEAD, "AI_USAGE_LEAD harus diekspor").toBeDefined();
    expect(m.AI_USAGE_DETAIL, "AI_USAGE_DETAIL harus diekspor").toBeDefined();
    for (const p of PAGES) {
      const bagian: Array<[string, string]> = [
        ["LEAD", m.plainText(m.AI_USAGE_LEAD[p])],
        ["DETAIL", m.plainText(m.AI_USAGE_DETAIL[p])],
        ["LEAD+DETAIL", m.plainText([...m.AI_USAGE_LEAD[p], ...m.AI_USAGE_DETAIL[p]])],
      ];
      for (const [nama, t] of bagian) for (const [klaim, re] of CLAIM_PATTERNS) expect(re.test(t), `${p} ${nama}: memuat klaim terlarang "${klaim}"`).toBe(false);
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

describe("@tahap-4 banner AI menyala dilipat untuk HP: teks dipecah LEAD (selalu terlihat) + DETAIL (dilipat) TANPA mengubah satu karakter pun (K4)", () => {
  /** Dimuat per tes; sebelum ekspor baru ada, tiap tes gagal dengan pesan yang jelas. */
  const parts = async (p: Page) => {
    const m = await load();
    expect(m.AI_USAGE_LEAD, "AI_USAGE_LEAD harus diekspor").toBeDefined();
    expect(m.AI_USAGE_DETAIL, "AI_USAGE_DETAIL harus diekspor").toBeDefined();
    return { m, lead: m.AI_USAGE_LEAD[p], detail: m.AI_USAGE_DETAIL[p] };
  };

  it("label ringkasan <summary> adalah 'Syarat selengkapnya' dan LEAD/DETAIL ada untuk KEEMPAT halaman", async () => {
    const m = await load();
    expect(m.AI_USAGE_SUMMARY_LABEL).toBe("Syarat selengkapnya");
    expect(Object.keys(m.AI_USAGE_LEAD ?? {}).sort()).toEqual([...PAGES].sort());
    expect(Object.keys(m.AI_USAGE_DETAIL ?? {}).sort()).toEqual([...PAGES].sort());
  });

  it("INVARIAN: plainText(LEAD + DETAIL) sama PERSIS dengan teks keadaan menyala yang lama (snapshot literal) dan dengan AI_USAGE_NOTICE[...].menyala; tanpa urutan ulang (LEAD adalah awalan teks penuh)", async () => {
    for (const p of PAGES) {
      const { m, lead, detail } = await parts(p);
      const gabungan = m.plainText([...lead, ...detail]);
      expect(gabungan, `${p}: LEAD+DETAIL berbeda dari teks lama`).toBe(FULL_MENYALA[p]);
      expect(gabungan, `${p}: LEAD+DETAIL berbeda dari AI_USAGE_NOTICE`).toBe(m.plainText(m.AI_USAGE_NOTICE[p].menyala));
      expect(FULL_MENYALA[p].startsWith(m.plainText(lead)), `${p}: LEAD bukan awalan teks penuh`).toBe(true);
      expect(FULL_MENYALA[p].endsWith(m.plainText(detail)), `${p}: DETAIL bukan akhiran teks penuh`).toBe(true);
    }
  });

  it("keadaan MATI TIDAK berubah satu karakter pun (snapshot literal) dan tetap satu teks utuh tanpa pemecahan", async () => {
    const m = await load();
    for (const p of PAGES) expect(m.plainText(m.AI_USAGE_NOTICE[p].mati), p).toBe(FULL_MATI[p]);
  });

  it("LEAD: memuat jangkar 'Fitur Jawaban AI menyala' di TEPAT SATU segmen tebal, panjang polos <= 340 karakter, diakhiri titik (kalimat utuh), dan tanpa markup; DETAIL tidak kosong dan tidak memuat jangkar lagi", async () => {
    for (const p of PAGES) {
      const { m, lead, detail } = await parts(p);
      const t = m.plainText(lead);
      const jangkar = lead.filter((x) => typeof x === "object" && "b" in x && x.b === m.AI_USAGE_ANCHOR.menyala);
      expect(jangkar, `${p}: jangkar di LEAD`).toHaveLength(1);
      expect(t, p).toContain(m.AI_USAGE_ANCHOR.menyala);
      expect(t.length, `${p}: LEAD ${t.length} karakter`).toBeLessThanOrEqual(LEAD_MAKS);
      expect(t.trimEnd().endsWith("."), `${p}: LEAD harus berakhir di akhir kalimat`).toBe(true);
      expect(t, p).not.toMatch(/[<>]|&amp;|\{b:|\[object/);
      const d = m.plainText(detail);
      expect(d.trim().length, `${p}: DETAIL kosong`).toBeGreaterThan(0);
      expect(d, p).not.toContain(m.AI_USAGE_ANCHOR.menyala);
      expect(d, p).not.toMatch(/[<>]|&amp;|\{b:|\[object/);
    }
  });

  it("LEAD menyebut flag ai_answers (bukti asal keadaan) dan halaman Jadwal Aktif serta Kartu Program tetap membawa aturan D-25 di LEAD; syarat rinci (kill switch, penempatan agent, status AI, provider AI) ada di DETAIL", async () => {
    for (const p of PAGES) {
      const { m, lead, detail } = await parts(p);
      expect(m.plainText(lead), p).toContain("ai_answers");
      const d = m.plainText(detail);
      expect(d, p).toMatch(/kill switch/i);
      expect(d, p).toContain("penempatan agent");
      expect(d, p).toMatch(/status AI/);
    }
    for (const p of ["kartu-program", "jadwal-aktif"] as const) {
      const { m, lead } = await parts(p);
      expect(m.plainText(lead), p).toContain("(D-25)");
    }
    const { m, lead } = await parts("jadwal-aktif");
    expect(lead.filter((x) => typeof x === "object" && "b" in x && x.b.includes("Status efektif dihitung sistem")), "jadwal-aktif: 'Status efektif dihitung sistem' di LEAD (bukan dilipat)").toHaveLength(1);
    expect(m.plainText(lead)).toContain("tepat pada cut-off sudah tutup");
  });

  it("KEEMPAT halaman: LEAD menyertakan klausa 'tetapi itu belum berarti AI menjawab di sebuah chat' tepat di kalimat jangkar (flag menyala bukan bukti AI menjawab), sehingga bagian yang selalu terlihat di HP tidak pernah berdiri sebagai kalimat 'menyala' polos", async () => {
    for (const p of PAGES) {
      const { m, lead } = await parts(p);
      const l = m.plainText(lead);
      expect(l, p).toContain("Fitur Jawaban AI menyala (flag ai_answers), tetapi itu belum berarti AI menjawab di sebuah chat.");
    }
  });

});

/** Render statis (react-dom/server): efek klien tidak berjalan, jadi ini memeriksa HTML yang dikirim server, yaitu bentuk yang dilihat pengguna sebelum skrip klien siap. */
const renderBanner = async (page: Page, aiAnswersOn: boolean) => {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { AiUsageNotice } = await import("@/components/ai-usage-notice");
  return renderToStaticMarkup(React.createElement(AiUsageNotice, { page, aiAnswersOn }));
};
const htmlKeTeks = (h: string) => h.replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const rapat = (s: string) => s.replace(/\s+/g, " ").trim();

describe("@tahap-4 banner AI menyala dilipat untuk HP: bentuk HTML komponen (render statis di server)", () => {
  it("keadaan MENYALA: LEAD di LUAR <details> dan persis sama dengan LEAD; <details> memuat <summary> berlabel 'Syarat selengkapnya' lalu DETAIL; satu <details> per banner; tetap <div class='notice info' role='status'>", async () => {
    const m = await load();
    expect(m.AI_USAGE_LEAD, "AI_USAGE_LEAD harus diekspor").toBeDefined();
    for (const p of PAGES) {
      const html = await renderBanner(p, true);
      expect(html, p).toMatch(/^<div class="notice info" role="status">/);
      expect(html.match(/<details[\s>]/g) ?? [], p).toHaveLength(1);
      expect(html.match(/<summary[\s>]/g) ?? [], p).toHaveLength(1);
      const iDetails = html.indexOf("<details");
      const luar = html.slice(0, iDetails);
      const dalam = html.slice(iDetails);
      expect(rapat(htmlKeTeks(luar)), `${p}: teks di luar <details> harus persis LEAD`).toBe(rapat(m.plainText(m.AI_USAGE_LEAD[p])));
      const summary = /<summary[^>]*>([\s\S]*?)<\/summary>/.exec(dalam);
      expect(summary, `${p}: <summary>`).not.toBeNull();
      expect(htmlKeTeks(summary![1]!), p).toBe(m.AI_USAGE_SUMMARY_LABEL);
      expect(rapat(htmlKeTeks(dalam.replace(/<summary[\s\S]*?<\/summary>/, ""))), `${p}: isi <details> harus persis DETAIL`).toBe(rapat(m.plainText(m.AI_USAGE_DETAIL[p])));
      // jangkar hanya di LEAD (terlihat tanpa membuka apa pun)
      expect(luar, p).toContain(`<strong>${m.AI_USAGE_ANCHOR.menyala}</strong>`);
      expect(dalam, p).not.toContain(m.AI_USAGE_ANCHOR.menyala);
    }
  });

  it("keadaan MENYALA: keluaran server sudah memuat TEKS PENUH (LEAD + DETAIL) di HTML sehingga pembaca tanpa skrip/indeks/pengujian tidak kehilangan syarat; <details> dirender terbuka di server (ditutup di layar sempit oleh klien)", async () => {
    const m = await load();
    expect(m.AI_USAGE_LEAD, "AI_USAGE_LEAD harus diekspor").toBeDefined();
    for (const p of PAGES) {
      const html = await renderBanner(p, true);
      expect(htmlKeTeks(html).replace(m.AI_USAGE_SUMMARY_LABEL, "").replace(/\s+/g, " ").trim(), p).toBe(rapat(FULL_MENYALA[p]));
      expect(html, p).toMatch(/<details[^>]*\sopen(=""|\s|>)/);
    }
  });

  it("keadaan MATI: tetap SATU paragraf utuh tanpa <details>/<summary> dan teksnya persis snapshot lama", async () => {
    for (const p of PAGES) {
      const html = await renderBanner(p, false);
      expect(html, p).toMatch(/^<div class="notice info" role="status">/);
      expect(html, p).not.toMatch(/<details|<summary/);
      expect(rapat(htmlKeTeks(html)), p).toBe(rapat(FULL_MATI[p]));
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

  it("komponen banner dan modul teks murni: tanpa React di modul teks, tanpa @/modules atau @/db di keduanya, dan tanpa state/pembacaan flag di komponen (teks dan nilai flag datang dari server lewat prop; satu-satunya efek klien hanya mengatur buka/tutup rincian menurut lebar layar)", () => {
    const txt = stripComments(read("src/components/ai-usage-notice-text.ts"));
    const cmp = stripComments(read("src/components/ai-usage-notice.tsx"));
    expect(txt).not.toMatch(/from\s+["'](?:react|@\/modules|@\/db|@\/lib)/);
    expect(cmp).not.toMatch(/from\s+["'](?:@\/modules|@\/db|@\/lib)/);
    // Dulu: tanpa useState/useEffect/fetch sama sekali. Kini komponen memakai SATU useEffect (matchMedia untuk lipat/buka rincian); state React, fetch, penyimpanan browser, dan pembacaan flag tetap DILARANG.
    expect(cmp).not.toMatch(/useState|useReducer|fetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie|isFeatureEnabled|ai_answers/);
    expect(cmp.match(/useEffect\(/g) ?? []).toHaveLength(1);
    expect(cmp).toMatch(/useEffect\(\(\) => \{[\s\S]*matchMedia[\s\S]*\}, \[\]\)/);
    expect(cmp).toContain('<div className="notice info" role="status">');
    expect(cmp).not.toMatch(/text\/csv|new Blob/); // tahap5-units mengunci satu-satunya `text/csv` di komponen
  });

  it("komponen banner: client component ('use client'), LEAD dirender di luar <details> dan DETAIL di dalamnya, <summary> berlabel AI_USAGE_SUMMARY_LABEL, lebar layar lewat matchMedia('(min-width: 641px)') dengan pendengar perubahan yang dibersihkan, dan pilihan pengguna (klik summary) tidak ditimpa", () => {
    const raw = read("src/components/ai-usage-notice.tsx");
    const cmp = stripComments(raw);
    expect(cmp.trimStart().startsWith('"use client"')).toBe(true);
    expect(cmp).toMatch(/window\.matchMedia\(\s*[A-Z_]+\s*\)|window\.matchMedia\(\s*"\(min-width: 641px\)"\s*\)/);
    expect(cmp).toMatch(/\(min-width:\s*641px\)/);
    expect(cmp).toMatch(/addEventListener\("change"/);
    expect(cmp).toMatch(/removeEventListener\("change"/);
    const iLead = cmp.indexOf("AI_USAGE_LEAD[");
    const iOpen = cmp.indexOf("<details");
    const iDetail = cmp.indexOf("AI_USAGE_DETAIL[");
    const iClose = cmp.indexOf("</details>");
    expect(iLead).toBeGreaterThan(-1);
    expect(iOpen).toBeGreaterThan(iLead);
    expect(iDetail).toBeGreaterThan(iOpen);
    expect(iClose).toBeGreaterThan(iDetail);
    expect(cmp.match(/<details/g) ?? []).toHaveLength(1);
    expect(cmp).toMatch(/<summary[^>]*onClick=/);
    expect(cmp).toContain("AI_USAGE_SUMMARY_LABEL");
  });

  it("CSS banner dilipat: batas lebar di globals.css SAMA dengan LAYAR_LEBAR di komponen; rincian tanpa data-siap hanya disembunyikan di layar SEMPIT dan HANYA bila skrip aktif (pembaca tanpa skrip tetap melihat teks penuh), tidak pernah di layar lebar; efek komponen memasang data-siap", () => {
    const css = read("src/app/globals.css");
    const cmp = stripComments(read("src/components/ai-usage-notice.tsx"));
    const lebar = /LAYAR_LEBAR = "\(min-width: (\d+)px\)"/.exec(cmp);
    expect(lebar, "LAYAR_LEBAR di komponen").not.toBeNull();
    const media = `@media not all and (min-width: ${lebar![1]}px)`;
    expect(css, "media query CSS harus komplemen persis dari LAYAR_LEBAR").toContain(media);
    const aturan = /\.ai-usage-rinci:not\(\[data-siap\]\) > div \{ display: none; \}/;
    // aturan penyembunyi hanya ada SATU kali dan berada di dalam blok (scripting: enabled) → layar sempit
    expect(css.match(new RegExp(aturan.source, "g")), "tepat satu aturan penyembunyi").toHaveLength(1);
    const iScript = css.indexOf("@media (scripting: enabled)");
    expect(iScript, "pembungkus @media (scripting: enabled)").toBeGreaterThan(-1);
    const blokScript = css.slice(iScript, css.indexOf("\n}\n", iScript) + 3);
    expect(blokScript, "aturan penyembunyi di dalam pembungkus skrip aktif").toMatch(aturan);
    expect(blokScript, "di dalam pembungkus skrip, hanya untuk layar sempit").toContain(media);
    const luarBlok = css.slice(0, iScript) + css.slice(iScript + blokScript.length);
    expect(luarBlok, "tidak ada aturan yang menyembunyikan rincian di luar pembungkus skrip aktif + layar sempit").not.toMatch(/\.ai-usage-rinci[^{]*\{[^}]*display:\s*none/);
    expect(cmp).toContain("el.dataset.siap");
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
    expect(agents).toContain("izin kartu diatur di halaman Kartu Program (detail kartu, bagian Agent yang diizinkan)");
    expect(agents).not.toContain("belum punya kontrol");
  });

  it("guard statis: empat teks usang kecil di luar banner diperbaiki (subjudul Kartu Program, 'Belum ada agent' di Knowledge, teks ID chat di panel Kill switch) dan lencana halaman Kill switch tidak lagi menyatakan otomatisasi nyata 'belum ada'", () => {
    expect(stripComments(read("src/app/(app)/kartu-program/page.tsx"))).not.toMatch(/yang kelak dipakai AI/);
    expect(stripComments(read("src/components/knowledge-manager.tsx"))).toContain("Belum ada agent. Buat agent di halaman AI Agents.");
    expect(stripComments(read("src/components/admin-forms.tsx"))).not.toMatch(/Belum ada chat di Tahap 1/);
    expect(stripComments(read("src/app/(app)/kill-switch/page.tsx"))).not.toMatch(/otomatisasi nyata \(AI sungguhan, follow-up\) belum ada/);
  });
});
