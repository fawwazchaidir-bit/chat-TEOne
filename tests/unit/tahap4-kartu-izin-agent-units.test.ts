/**
 * @tahap-4 Kontrol "kartu mengizinkan agent" di halaman Kartu Program (ADR-0053). Unit murni (tanpa DB/jaringan/render React):
 *  (1) `agentIdsToSave`: penyimpanan izin sebagai DIFF terhadap keadaan server TERBARU, karena `PUT /api/v1/program-cards/[id]/agents` MENGGANTI SELURUH daftar.
 *      Jaminan utama (butir 5): izin agent yang TIDAK tampil di daftar (mis. agent dihapus dari daftar / tidak dimuat) tidak pernah ikut terhapus, dan izin yang ditambah
 *      orang lain sejak halaman dibuka tidak tertimpa.
 *  (2) `allowedAgentsLabel`: teks kolom "Agent diizinkan" di daftar kartu; nol izin diberi penanda jelas ("jadi tidak dipakai AI").
 *  (3) pemeriksaan statis atas komponen dan halaman: teks persis, satu-satunya pemanggilan PUT agents ada di tombol simpan, tanpa klaim terlarang (AGENTS §3.7).
 * Data: ID sintetis. Tes dibuat LEBIH DULU (modul helper belum ada ⇒ merah).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
/** Menghapus komentar agar pemeriksaan teks tampil tidak terkecoh catatan pengembang. */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "$1")).join("\n");

/** Dimuat per tes (bukan impor statis): sebelum modul ada, tiap tes gagal sendiri-sendiri. */
const load = () => import("@/components/card-agent-access");
const save = async (i: { loaded?: string[]; checked?: string[]; current?: string[]; shown?: string[] }) => (await load()).agentIdsToSave({ loaded: i.loaded ?? [], checked: i.checked ?? [], current: i.current ?? [], shown: i.shown ?? [] });

describe("@tahap-4 kartu mengizinkan agent: agentIdsToSave (simpan sebagai diff, bukan mengganti buta)", () => {
  it("menambah: agent yang baru dicentang ditambahkan ke daftar server saat ini (urutan: yang sudah ada dulu, lalu yang baru)", async () => {
    expect(await save({ loaded: ["a"], checked: ["a", "b"], current: ["a"], shown: ["a", "b", "c"] })).toEqual(["a", "b"]);
    expect(await save({ loaded: [], checked: ["c", "b"], current: [], shown: ["a", "b", "c"] })).toEqual(["c", "b"]);
  });

  it("mencabut: agent yang tampil, semula diizinkan, lalu dicentang-lepas dihapus dari daftar", async () => {
    expect(await save({ loaded: ["a", "b"], checked: ["a"], current: ["a", "b"], shown: ["a", "b"] })).toEqual(["a"]);
    expect(await save({ loaded: ["a", "b"], checked: [], current: ["a", "b"], shown: ["a", "b"] })).toEqual([]);
  });

  it("tanpa perubahan: hasil sama dengan keadaan server (urutan server dipertahankan)", async () => {
    expect(await save({ loaded: ["b", "a"], checked: ["a", "b"], current: ["b", "a"], shown: ["a", "b"] })).toEqual(["b", "a"]);
    expect(await save({ loaded: [], checked: [], current: [], shown: ["a"] })).toEqual([]);
  });

  it("BUTIR 5: ID yang tidak ada di daftar tampil TIDAK PERNAH dihapus, walau tidak dicentang (agent tidak dimuat / tersembunyi)", async () => {
    // "z" diizinkan di server tetapi tidak tampil (mis. tidak ikut dimuat): mengosongkan semua centang di layar tidak boleh menghapusnya.
    expect(await save({ loaded: ["a", "z"], checked: [], current: ["a", "z"], shown: ["a", "b"] })).toEqual(["z"]);
    expect(await save({ loaded: ["a", "z"], checked: ["a", "b"], current: ["a", "z"], shown: ["a", "b"] })).toEqual(["a", "z", "b"]);
    expect(await save({ loaded: ["z"], checked: [], current: ["z"], shown: [] })).toEqual(["z"]);
  });

  it("BUTIR 5: agent NONAKTIF yang diizinkan dan tampil tetap dipertahankan selama centangnya tidak dilepas; hanya pelepasan centang yang mencabutnya", async () => {
    const nonaktif = "n1";
    expect(await save({ loaded: ["a", nonaktif], checked: ["a", nonaktif, "b"], current: ["a", nonaktif], shown: ["a", "b", nonaktif] })).toEqual(["a", nonaktif, "b"]);
    expect(await save({ loaded: ["a", nonaktif], checked: ["a"], current: ["a", nonaktif], shown: ["a", "b", nonaktif] })).toEqual(["a"]); // pemilik sengaja melepasnya
  });

  it("izin yang ditambah ORANG LAIN sejak halaman dibuka tetap ada (tidak tertimpa); pencabutan oleh orang lain tidak dihidupkan kembali", async () => {
    // halaman dibuka saat hanya "a" diizinkan; orang lain menambah "x" (tampil maupun tidak) lalu pengguna ini menambah "b".
    expect(await save({ loaded: ["a"], checked: ["a", "b"], current: ["a", "x"], shown: ["a", "b", "x"] })).toEqual(["a", "x", "b"]);
    expect(await save({ loaded: ["a"], checked: ["a", "b"], current: ["a", "y"], shown: ["a", "b"] })).toEqual(["a", "y", "b"]);
    // orang lain sudah mencabut "a" sejak halaman dibuka; pengguna ini hanya menambah "b": "a" TIDAK dihidupkan lagi.
    expect(await save({ loaded: ["a"], checked: ["a", "b"], current: [], shown: ["a", "b"] })).toEqual(["b"]);
    // orang lain menambah "b" lebih dulu; pengguna ini juga mencentang "b": tanpa duplikat.
    expect(await save({ loaded: [], checked: ["b"], current: ["b"], shown: ["b"] })).toEqual(["b"]);
  });

  it("pencabutan yang sudah dilakukan orang lain tidak menimbulkan galat: agent yang dicabut ganda cukup hilang sekali", async () => {
    expect(await save({ loaded: ["a", "b"], checked: ["a"], current: ["a"], shown: ["a", "b"] })).toEqual(["a"]);
    expect(await save({ loaded: ["a", "b"], checked: [], current: [], shown: ["a", "b"] })).toEqual([]);
  });

  it("tanpa duplikat dan urutan stabil walau masukan berduplikat", async () => {
    expect(await save({ loaded: ["a", "a"], checked: ["a", "b", "b"], current: ["a", "a"], shown: ["a", "b"] })).toEqual(["a", "b"]);
    const i = { loaded: ["a", "b"], checked: ["b", "c", "a"], current: ["b", "a"], shown: ["a", "b", "c"] };
    expect(await save(i)).toEqual(await save(i)); // deterministik
    expect(await save(i)).toEqual(["b", "a", "c"]);
  });

  it("tidak mengubah masukan (fungsi murni)", async () => {
    const loaded = ["a"], checked = ["a", "b"], current = ["a"], shown = ["a", "b"];
    await save({ loaded, checked, current, shown });
    expect([loaded, checked, current, shown]).toEqual([["a"], ["a", "b"], ["a"], ["a", "b"]]);
  });

  it("ID yang dicentang tetapi tidak ada di daftar tampil dan tidak dimuat dianggap tambahan (server tetap memvalidasi agent tak dikenal)", async () => {
    expect(await save({ loaded: [], checked: ["q"], current: [], shown: ["a"] })).toEqual(["q"]);
  });
});

describe("@tahap-4 kartu mengizinkan agent: allowedAgentsLabel (kolom 'Agent diizinkan' di daftar kartu)", () => {
  it("kartu diarsipkan ⇒ kind arsip dan teks '—' (izin tidak dapat diubah; tidak dipakai AI), apa pun hitungannya", async () => {
    const { allowedAgentsLabel } = await load();
    expect(allowedAgentsLabel({ total: 0, active: 0 }, true)).toEqual({ kind: "arsip", text: "—" });
    expect(allowedAgentsLabel({ total: 3, active: 2 }, true)).toEqual({ kind: "arsip", text: "—" });
  });

  it("nol izin ⇒ kind nol dengan penanda jelas 'Belum mengizinkan agent mana pun, jadi tidak dipakai AI'", async () => {
    const { allowedAgentsLabel } = await load();
    expect(allowedAgentsLabel({ total: 0, active: 0 }, false)).toEqual({ kind: "nol", text: "Belum mengizinkan agent mana pun, jadi tidak dipakai AI" });
  });

  it("ada izin, semua agent aktif ⇒ kind ada dengan '<N> agent' tanpa keterangan nonaktif", async () => {
    const { allowedAgentsLabel } = await load();
    expect(allowedAgentsLabel({ total: 1, active: 1 }, false)).toEqual({ kind: "ada", text: "1 agent" });
    expect(allowedAgentsLabel({ total: 3, active: 3 }, false)).toEqual({ kind: "ada", text: "3 agent" });
  });

  it("ada izin, sebagian agent nonaktif ⇒ kind ada dengan '(N nonaktif)'", async () => {
    const { allowedAgentsLabel } = await load();
    expect(allowedAgentsLabel({ total: 3, active: 2 }, false)).toEqual({ kind: "ada", text: "3 agent (1 nonaktif)" });
    expect(allowedAgentsLabel({ total: 5, active: 1 }, false)).toEqual({ kind: "ada", text: "5 agent (4 nonaktif)" });
  });

  it("ada izin tetapi SEMUA agent nonaktif ⇒ kind semua_nonaktif: jujur bahwa kartu itu tidak dipakai AI", async () => {
    const { allowedAgentsLabel } = await load();
    expect(allowedAgentsLabel({ total: 2, active: 0 }, false)).toEqual({ kind: "semua_nonaktif", text: "2 agent, semuanya nonaktif, jadi tidak dipakai AI" });
    expect(allowedAgentsLabel({ total: 1, active: 0 }, false)).toEqual({ kind: "semua_nonaktif", text: "1 agent, semuanya nonaktif, jadi tidak dipakai AI" });
  });

  it("teks tidak mengklaim AI aktif/menjawab/terbukti/terhubung (AGENTS §3.7): izin bukan bukti", async () => {
    const { allowedAgentsLabel } = await load();
    const all = [allowedAgentsLabel({ total: 0, active: 0 }, false), allowedAgentsLabel({ total: 2, active: 2 }, false), allowedAgentsLabel({ total: 2, active: 1 }, false), allowedAgentsLabel({ total: 2, active: 0 }, false), allowedAgentsLabel({ total: 2, active: 2 }, true)].map((x) => x.text).join("\n");
    expect(all).not.toMatch(/\bAI\s+(?:kini\s+|sudah\s+|sedang\s+)?aktif\b|sudah\s+menjawab|sedang\s+menjawab|terbukti|terverifikasi|\blulus\b|terhubung/i);
  });
});

describe("@tahap-4 kartu mengizinkan agent: pemeriksaan statis atas komponen dan halaman", () => {
  const comp = () => stripComments(read("src/components/program-cards-manager.tsx"));
  const page = () => stripComments(read("src/app/(app)/kartu-program/page.tsx"));

  it("komponen memuat teks persis: legend, tombol, pesan sukses, kalimat dua arah, pesan baca-saja, pesan arsip, dan kepala kolom", () => {
    const t = comp();
    expect(t).toContain("Agent yang diizinkan memakai kartu ini");
    expect(t).toContain("Simpan izin agent");
    expect(t).toContain("Izin agent disimpan.");
    expect(t).toContain("Izin ini baru berlaku bila versi terbit agent juga memilih kartu ini");
    expect(t).toContain("Mengubah izin agent memerlukan izin “Terbitkan Kartu Program”.");
    expect(t).toContain("Kartu diarsipkan: izin agent tidak dapat diubah.");
    expect(t).toContain("<th>Agent diizinkan</th>");
  });

  it("komponen memuat catatan jujur: 0 agent dicentang ⇒ tidak dipakai AI; kartu tanpa versi terbit ⇒ tidak dipakai AI walau diizinkan; izin TIDAK diberikan otomatis; tanpa perubahan ⇒ tidak memanggil server", () => {
    const t = comp();
    expect(t).toContain("Belum ada agent yang diizinkan, jadi kartu ini tidak dipakai AI.");
    expect(t).toContain("Kartu belum punya versi terbit, jadi tidak dipakai AI walau diizinkan.");
    expect(t).toMatch(/tidak diberikan otomatis/i);
    expect(t).toContain("Tidak ada perubahan izin.");
  });

  it("komponen memakai helper murni (agentIdsToSave, allowedAgentsLabel) dari ./card-agent-access dan TIDAK mengimpor @/modules atau @/db (bundel klien)", () => {
    const t = comp();
    expect(t).toMatch(/from\s+["']\.\/card-agent-access["']/);
    expect(t).toContain("agentIdsToSave(");
    expect(t).toContain("allowedAgentsLabel(");
    expect(t).not.toMatch(/from\s+["'](?:@\/modules|@\/db|@\/lib)/);
  });

  it("satu-satunya pemanggilan PUT …/agents ada di fungsi simpan yang dipicu tombol 'Simpan izin agent' (tanpa efek/otomatis), dan sebelum PUT detail terbaru dibaca (GET)", () => {
    const t = comp();
    expect((t.match(/\/agents/g) ?? []).length).toBe(1);
    expect(t).toMatch(/"PUT",\s*`\/api\/v1\/program-cards\/\$\{[^}]+\}\/agents`/);
    expect((t.match(/\bsaveAgents\b/g) ?? []).length).toBe(2); // definisi + satu pemanggilan tombol
    expect(t).toMatch(/onClick=\{\(\) => void saveAgents\(\)\}/);
    expect(t).not.toMatch(/useEffect/);
    const body = t.slice(t.indexOf("const saveAgents"));
    expect(body.indexOf('"GET"')).toBeGreaterThan(-1);
    expect(body.indexOf('"GET"')).toBeLessThan(body.indexOf('"PUT"'));
    expect(body).toMatch(/\.length\s*>\s*50/); // batas 50 diperiksa sebelum PUT (API menolak > 50)
  });

  it("tanpa izin otomatis di layar: centang awal hanya berasal dari allowedAgentIds server; tidak ada 'pilih semua'", () => {
    const t = comp();
    expect(t).toContain("allowedAgentIds");
    expect(t).not.toMatch(/pilih semua|centang semua|setChecked\w*\(\s*agents\b/i);
  });

  it("urutan kolom: 'Agent diizinkan' TIDAK tepat sebelum 'Status' (sel penanda berakhir dengan 'AI' dan sel status berawal 'Aktif' akan terbaca 'AI Aktif' pada teks halaman, benturan dengan larangan klaim ADR-0052 yang dipindai E2E)", () => {
    const t = comp();
    expect(t).toContain("<th>Agent diizinkan</th><th>Jadwal (terbit/total)</th><th>Status</th>");
    expect(t).not.toMatch(/<th>Agent diizinkan<\/th>\s*<th>Status<\/th>/);
    const iSel = t.indexOf("<AllowedCell ");
    expect(iSel, "sel AllowedCell dirender di baris daftar").toBeGreaterThan(-1);
    expect(t.indexOf("{c.batches.terbit}/{c.batches.total}"), "sel Jadwal dirender SESUDAH sel Agent diizinkan dan sebelum sel Status").toBeGreaterThan(iSel);
    expect(t.indexOf("{c.status === \"aktif\" ? \"Aktif\"")).toBeGreaterThan(t.indexOf("{c.batches.terbit}/{c.batches.total}"));
  });

  it("simpan gagal karena keadaan server berubah (400/404/409): detail dan daftar dimuat ulang dan galat asal tetap tampil; centang yang diubah membersihkan pesan lama; ada catatan untuk penyimpan bersamaan", () => {
    const t = comp();
    const body = t.slice(t.indexOf("const saveAgents"), t.indexOf("const publish"));
    expect(body).toMatch(/!res\.ok && \(res\.status === 400 \|\| res\.status === 404 \|\| res\.status === 409\)/);
    expect(body.indexOf("await open(detail.card.id)")).toBeGreaterThan(-1);
    expect(body.indexOf("ac.setError(pesan)"), "galat dipasang SESUDAH open() (open mengosongkannya)").toBeGreaterThan(body.indexOf("await open(detail.card.id)"));
    expect(body).toContain("router.refresh()");
    expect(t).toMatch(/onChange=\{\(e\) => \{ ac\.setOk\(null\); ac\.setError\(null\); setAccessInfo\(null\); setChecked\(/);
    expect(t).toContain("Bila orang lain mengubah izin kartu ini pada saat yang sama, periksa daftar sesudah menyimpan.");
  });

  it("kalimat 'otomatis' akurat: dibatasi pada layar (skrip operator impor dev/staging memang dapat memberi izin ke agent CONTOH), bukan 'sistem tidak pernah'", () => {
    const t = comp();
    expect(t).toContain("Izin tidak diberikan otomatis oleh layar ini: kartu baru dan kartu hasil impor lewat layar dimulai tanpa izin.");
    for (const f of ["src/components/program-cards-manager.tsx", "docs/tahap-4/panduan-kartu-dan-jadwal.md", "docs/tahap-4/panduan-agents.md"]) expect(read(f), f).not.toMatch(/sistem tidak pernah memberi izin otomatis/i);
  });

  it("kontrol mengikuti izin terbit di layar (disabled bila !canPublish atau kartu diarsipkan) dan memakai fieldset + legend + label terkait input (aksesibilitas)", () => {
    const t = comp();
    expect(t).toMatch(/<fieldset[\s\S]*<legend>Agent yang diizinkan memakai kartu ini<\/legend>/);
    expect(t).toMatch(/disabled=\{!canPublish \|\| [^}]*\}/);
    expect(t).toMatch(/<label key=\{x\.id\}[^>]*><input type="checkbox"/);
    expect(t).toMatch(/\(nonaktif\)/);
  });

  it("komponen tidak memuat klaim terlarang (AGENTS §3.7): 'AI aktif', 'sedang menjawab', 'sudah menjawab', 'terhubung', 'terbukti', 'lulus'", () => {
    const t = comp();
    for (const [nama, re] of [["AI aktif", /\bAI\s+(?:kini\s+|sudah\s+|sedang\s+)?aktif\b/i], ["menjawab", /sudah\s+menjawab|sedang\s+menjawab|menjawab\s+pelanggan/i], ["terhubung/terbukti/terverifikasi/lulus", /terbukti|terverifikasi|\blulus\b|terhubung/i]] as const) {
      expect(re.test(t), `memuat klaim terlarang "${nama}"`).toBe(false);
    }
  });

  it("halaman Kartu Program memanggil listAgentsForCards di server (sesudah gerbang izin) dan meneruskan prop agents; tidak memanggil PUT/izin di server component", () => {
    const t = page();
    expect(t).toContain("listAgentsForCards");
    expect(t).toMatch(/agents=\{/);
    expect(t.indexOf("return <Denied")).toBeGreaterThan(-1);
    expect(t.indexOf("return <Denied")).toBeLessThan(t.indexOf("listAgentsForCards(ctx)")); // daftar agent dibaca sesudah gerbang izin halaman
    expect(t).not.toContain("setCardAgents");
  });

  it("teks petunjuk di halaman AI Agents memuat kalimat baru yang persis dan tidak lagi menyebut 'belum punya kontrol'", () => {
    const t = stripComments(read("src/components/ai-agents-manager.tsx"));
    expect(t).toContain("Kartu Program: izin kartu diatur di halaman Kartu Program (detail kartu, bagian Agent yang diizinkan)");
    expect(t).not.toContain("belum punya kontrol");
  });

  it("dokumen tahap-4 tidak lagi menyebut kontrol ini 'hanya lewat API oleh operator' / 'belum ada kontrolnya', dan memuat bagian cara memakai", () => {
    const agents = read("docs/tahap-4/panduan-agents.md");
    const kartu = read("docs/tahap-4/panduan-kartu-dan-jadwal.md");
    expect(agents).not.toMatch(/belum ada kontrolnya/i);
    expect(agents).not.toMatch(/hanya lewat API oleh operator/i);
    expect(kartu).not.toMatch(/hanya lewat API oleh operator/i);
    expect(kartu).toMatch(/Agent yang diizinkan memakai kartu ini/);
    expect(kartu).toMatch(/Terbitkan Kartu Program/);
    expect(kartu).toMatch(/Belum mengizinkan agent mana pun/);
  });
});
