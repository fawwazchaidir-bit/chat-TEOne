/**
 * @tahap-6 PR A (ADR-0044) — unit MURNI `template-spec.ts` (normalisasi daftar Meta, analisis "dapat dikirim?", validasi nilai parameter, komponen kirim, pratinjau)
 * + bukti STATIS bahwa bentuk payload Meta hanya dibangun di satu tempat (adapter) dan dipakai bersama oleh jalur notifikasi staf (D-42) dan template ke pelanggan.
 * Status = DIRANCANG sebagai bukti simulasi (fungsi murni + analisis sumber; tanpa DB, tanpa jaringan); hasil eksekusi dicatat di PR/laporan Tahap 6; BUKAN bukti perilaku Meta nyata:
 * aturan karakter/panjang parameter di sini adalah ASUMSI konservatif (ADR-0044), bukan batas Meta yang terverifikasi. Semua nama template CONTOH dan semua identitas sintetis
 * (tanpa data pelanggan).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildTemplate } from "@/modules/whatsapp-adapter/client";
import { CATEGORY_LABEL, categorizeMetaError, TEMPLATE_BLOCK_LABEL, type TemplateBlockReason } from "@/modules/whatsapp-adapter/errors";
import { buildStaffTemplate, templateParam } from "@/modules/whatsapp-adapter/notify";
import {
  analyzeTemplate, buildSendComponents, countPositional, normalizeTemplateList, PARAM_MAX_LEN, paramProblem, renderTemplatePreview,
  TEMPLATE_APPROVED, templateButtonLabels, validateParamValues,
} from "@/modules/whatsapp-adapter/template-spec";
import { CUSTOMER } from "../helpers/whatsapp";

const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(path.join(root, dir))) {
    const rel = `${dir}/${n}`;
    if (statSync(path.join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(n)) out.push(rel);
  }
  return out;
}

// Entri template CONTOH bentuk Meta (GET /{WABA}/message_templates). Nama/isi sintetis.
const entry = (o: Record<string, unknown> = {}) => ({
  id: "900000000000001", name: "contoh_salam", language: "id", status: "APPROVED", category: "UTILITY", parameter_format: "POSITIONAL",
  components: [{ type: "BODY", text: "Halo {{1}}, ini CONTOH." }], ...o,
});

describe("@tahap-6 konstanta kontrak template", () => {
  it("TEMPLATE_APPROVED = 'APPROVED' dan batas parameter 512 (ASUMSI konservatif); syarat status 'boleh dikirim' di kode hanya membandingkan dengan konstanta itu (tanpa literal status lain)", () => {
    expect(TEMPLATE_APPROVED).toBe("APPROVED");
    expect(PARAM_MAX_LEN).toBe(512);
    // Pemeriksaan status berada di dua tempat dan keduanya memakai konstanta: penjaga kirim (sendBlockReason) dan penyaring pemilih (listSendableTemplates).
    const svc = strip(read("src/modules/templates/service.ts"));
    expect(svc).toMatch(/if \(t\.status !== TEMPLATE_APPROVED\) return "template_belum_disetujui";/);
    expect(svc).toMatch(/eq\(whatsappTemplates\.status, TEMPLATE_APPROVED\)/);
    // Tidak ada status Meta yang ditulis sebagai literal di jalur sinkron/kirim: tidak mungkin ada status kedua yang diam-diam "boleh".
    for (const f of ["src/modules/templates/service.ts", "src/modules/inbox/actions.ts"]) {
      expect(strip(read(f)), f).not.toMatch(/["'`](?:APPROVED|PENDING|REJECTED|PAUSED|DISABLED|IN_APPEAL)["'`]/);
    }
  });
});

describe("@tahap-6 normalizeTemplateList: daftar dari Meta → entri bersih (tidak pernah melempar)", () => {
  it("entri sah dipetakan; id angka menjadi string; id hilang/bukan string-angka = null; status & kategori dibesarkan; parameter_format selain NAMED = POSITIONAL", () => {
    const r = normalizeTemplateList({ data: [entry(), entry({ id: 12345, name: "contoh_dua", status: "approved", category: "marketing" }), entry({ id: undefined, name: "contoh_tiga" }), entry({ id: { x: 1 }, name: "contoh_empat" }), entry({ name: "contoh_lima", parameter_format: "NAMED" }), entry({ name: "contoh_enam", parameter_format: "ngawur" })] });
    expect(r.invalid).toBe(0);
    expect(r.nextCursor).toBeNull();
    expect(r.templates.map((t) => t.name)).toEqual(["contoh_salam", "contoh_dua", "contoh_tiga", "contoh_empat", "contoh_lima", "contoh_enam"]);
    expect(r.templates[0]).toEqual({ metaId: "900000000000001", name: "contoh_salam", language: "id", category: "UTILITY", status: "APPROVED", parameterFormat: "POSITIONAL", components: [{ type: "BODY", text: "Halo {{1}}, ini CONTOH." }] });
    expect(r.templates[1]).toMatchObject({ metaId: "12345", status: "APPROVED", category: "MARKETING" });
    expect(r.templates[2]!.metaId).toBeNull();
    expect(r.templates[3]!.metaId).toBeNull();
    expect(r.templates[4]!.parameterFormat).toBe("NAMED");
    expect(r.templates[5]!.parameterFormat).toBe("POSITIONAL");
  });

  it("status selain APPROVED tetap disimpan apa adanya (dibesarkan) — penyaringan 'boleh dikirim' BUKAN tugas normalisasi", () => {
    const r = normalizeTemplateList({ data: ["PENDING", "REJECTED", "PAUSED", "DISABLED", "in_appeal"].map((s, i) => entry({ name: `contoh_${i}`, status: s })) });
    expect(r.templates.map((t) => t.status)).toEqual(["PENDING", "REJECTED", "PAUSED", "DISABLED", "IN_APPEAL"]);
  });

  it("panjang id dipotong 64; status/kategori dipotong 40; komponen non-objek dibuang; components bukan larik = []", () => {
    const r = normalizeTemplateList({ data: [entry({ id: "9".repeat(200), status: "S".repeat(100), category: "K".repeat(100), components: [null, "x", 5, [], { type: "BODY", text: "a" }] }), entry({ name: "contoh_dua", components: "bukan larik" }), entry({ name: "contoh_tiga", components: undefined })] });
    expect(r.templates[0]!.metaId).toHaveLength(64);
    expect(r.templates[0]!.status).toHaveLength(40);
    expect(r.templates[0]!.category).toHaveLength(40);
    expect(r.templates[0]!.components).toEqual([{ type: "BODY", text: "a" }]);
    expect(r.templates[1]!.components).toEqual([]);
    expect(r.templates[2]!.components).toEqual([]);
  });

  it("entri cacat DILEWATI dan DIHITUNG (invalid), tidak melempar, entri sah di sebelahnya tetap terbaca", () => {
    const bad: unknown[] = [
      null, undefined, 5, "x", [], {},                                // bukan objek / tanpa isi
      entry({ name: "Huruf_Besar" }), entry({ name: "ada spasi" }), entry({ name: "strip-minus" }), entry({ name: "" }), entry({ name: "a".repeat(513) }), entry({ name: 7 }),
      entry({ language: "i" }), entry({ language: "x".repeat(17) }), entry({ language: undefined }), entry({ language: 5 }),
      entry({ status: undefined }), entry({ status: "" }), entry({ category: undefined }), entry({ category: "" }),
    ];
    const r = normalizeTemplateList({ data: [entry({ name: "contoh_awal" }), ...bad, entry({ name: "contoh_akhir" })] });
    expect(r.invalid).toBe(bad.length);
    expect(r.templates.map((t) => t.name)).toEqual(["contoh_awal", "contoh_akhir"]);
  });

  it("batas sah: nama 512 karakter dan bahasa 2 s.d. 16 karakter diterima; 513 / 1 / 17 ditolak", () => {
    const ok = normalizeTemplateList({ data: [entry({ name: "a".repeat(512) }), entry({ name: "contoh_a", language: "id" }), entry({ name: "contoh_b", language: "x".repeat(16) })] });
    expect(ok.invalid).toBe(0);
    expect(ok.templates).toHaveLength(3);
    const no = normalizeTemplateList({ data: [entry({ name: "a".repeat(513) }), entry({ language: "i" }), entry({ language: "x".repeat(17) })] });
    expect(no.templates).toEqual([]);
    expect(no.invalid).toBe(3);
  });

  it("masukan bukan bentuk Meta (null, angka, string, larik, data bukan larik) → ditandai CACAT (malformed), BUKAN daftar kosong sah, dan tidak melempar", () => {
    // Fail-closed (temuan tinjauan PR A): respons 200 berbadan bukan-JSON/tanpa larik `data` tidak boleh dibaca sebagai "tidak ada template" (itu akan menandai semua template hilang).
    for (const raw of [undefined, null, 0, 1, "x", true, [], {}, { data: null }, { data: {} }, { data: "x" }, { data: 5 }, { paging: 5 }, { paging: [] }]) {
      expect(() => normalizeTemplateList(raw), JSON.stringify(raw)).not.toThrow();
      expect(normalizeTemplateList(raw), JSON.stringify(raw)).toEqual({ templates: [], invalid: 0, nextCursor: null, malformed: true });
    }
    // Daftar kosong yang SAH ({data: []}) tetap bukan cacat.
    expect(normalizeTemplateList({ data: [] })).toEqual({ templates: [], invalid: 0, nextCursor: null, malformed: false });
    expect(normalizeTemplateList({ data: [], paging: { cursors: "x" } }).malformed).toBe(false);
  });

  it("nextCursor HANYA bila paging.next ada DAN cursors.after ada; yang dikembalikan selalu cursors.after, tidak pernah URL paging.next", () => {
    const page = (paging: unknown) => normalizeTemplateList({ data: [], paging }).nextCursor;
    expect(page({ cursors: { after: "abc" }, next: "https://graph.contoh.test/v0/halaman-berikut?after=zzz&access_token=RAHASIA" })).toBe("abc");
    expect(page({ cursors: { before: "0", after: "abc" } })).toBeNull();                      // tanpa next ⇒ halaman terakhir (kursor `after` tetap ada di Meta)
    expect(page({ cursors: { after: "abc" }, next: "" })).toBeNull();                         // next kosong = tidak ada
    expect(page({ cursors: { after: "abc" }, next: 5 })).toBeNull();                          // next bukan string
    expect(page({ next: "https://graph.contoh.test/halaman-berikut" })).toBeNull();           // next tanpa kursor: URL TIDAK dipakai sebagai kursor
    expect(page({ cursors: {}, next: "https://graph.contoh.test/halaman-berikut" })).toBeNull();
    expect(page({ cursors: { after: 5 }, next: "https://graph.contoh.test/halaman-berikut" })).toBeNull();
    expect(page({ cursors: { after: "" }, next: "https://graph.contoh.test/halaman-berikut" })).toBeNull();
    expect(page({ cursors: { after: "k".repeat(900) }, next: "https://graph.contoh.test/halaman-berikut" })).toHaveLength(500);
    const r = normalizeTemplateList({ data: [entry()], paging: { cursors: { after: "kursor-1" }, next: "https://graph.contoh.test/halaman-berikut?access_token=RAHASIA" } });
    expect(JSON.stringify(r)).not.toContain("RAHASIA");
    expect(JSON.stringify(r)).not.toContain("graph.contoh.test");
  });

  it("`paging.next` ada tetapi kursor `after` tidak dapat dipakai (hilang, kosong, bukan string, `cursors` bukan objek) → malformed: daftar BELUM selesai dan tidak dapat dilanjutkan (fail-closed), bukan halaman terakhir", () => {
    const NEXT = "https://graph.contoh.test/halaman-berikut";
    for (const paging of [{ next: NEXT }, { cursors: {}, next: NEXT }, { cursors: { before: "0" }, next: NEXT }, { cursors: { after: "" }, next: NEXT }, { cursors: { after: 5 }, next: NEXT }, { cursors: "x", next: NEXT }, { cursors: null, next: NEXT }]) {
      const r = normalizeTemplateList({ data: [entry()], paging });
      expect(r.malformed, JSON.stringify(paging)).toBe(true);
      expect(r.nextCursor, JSON.stringify(paging)).toBeNull();                       // URL `next` TIDAK dijadikan kursor
      expect(r.templates.map((t) => t.name), JSON.stringify(paging)).toEqual(["contoh_salam"]); // entri halaman ini tetap terbaca; pemanggil yang memutuskan membuangnya
      expect(JSON.stringify(r)).not.toContain("graph.contoh.test");
    }
  });
  it("kontras: tanpa `paging.next` (halaman terakhir) atau `next` kosong/bukan string → TIDAK malformed walau tanpa kursor; dengan `next` dan `after` sah → malformed false + kursor", () => {
    for (const paging of [undefined, {}, { cursors: {} }, { cursors: { before: "0" } }, { next: "" }, { next: 5 }, { cursors: { after: "k" } }]) {
      const r = normalizeTemplateList({ data: [entry()], paging });
      expect(r.malformed, JSON.stringify(paging)).toBe(false);
      expect(r.nextCursor, JSON.stringify(paging)).toBeNull();
    }
    expect(normalizeTemplateList({ data: [entry()], paging: { cursors: { after: "k" }, next: "https://graph.contoh.test/halaman-berikut" } })).toMatchObject({ malformed: false, nextCursor: "k" });
  });
});

describe("@tahap-6 countPositional: variabel {{n}} harus berurutan 1..N", () => {
  it("tanpa variabel = 0; berurutan = jumlah; spasi di dalam kurung diterima", () => {
    expect(countPositional("")).toEqual({ count: 0 });
    expect(countPositional("Halo CONTOH")).toEqual({ count: 0 });
    expect(countPositional("{1} bukan variabel")).toEqual({ count: 0 });
    expect(countPositional("{{1}}")).toEqual({ count: 1 });
    expect(countPositional("A {{1}} B {{2}} C {{3}}")).toEqual({ count: 3 });
    expect(countPositional("A {{ 1 }} B {{2 }}")).toEqual({ count: 2 });
  });
  it("lompat/tidak mulai dari 1 → galat 'tidak berurutan' (tidak ditebak)", () => {
    for (const t of ["{{2}}", "{{1}} {{3}}", "{{0}}", "{{0}} {{1}}", "{{1}} {{2}} {{4}}"]) expect(countPositional(t), t).toEqual({ error: expect.stringContaining("tidak berurutan") });
  });
  it("variabel ganda → galat 'lebih dari sekali'", () => {
    for (const t of ["{{1}} {{1}}", "{{1}} {{2}} {{2}}"]) expect(countPositional(t), t).toEqual({ error: expect.stringContaining("lebih dari sekali") });
  });
  it("variabel bernama / bukan angka / kosong → galat 'bukan angka' (parameter bernama)", () => {
    for (const t of ["{{nama}}", "{{1}} {{nama}}", "{{}}", "{{ }}", "{{1a}}", "{{-1}}"]) expect(countPositional(t), t).toEqual({ error: expect.stringContaining("bukan angka") });
  });
});

describe("@tahap-6 analyzeTemplate: dapat dikirim dari TE One? (fail-closed)", () => {
  const T = (components: unknown[], o: { category?: string; parameterFormat?: "POSITIONAL" | "NAMED" } = {}) =>
    analyzeTemplate({ category: o.category ?? "UTILITY", parameterFormat: o.parameterFormat ?? "POSITIONAL", components: components as Record<string, unknown>[] });
  const BODY1 = { type: "BODY", text: "Halo {{1}}" };

  it("didukung: BODY saja tanpa/dengan n parameter", () => {
    expect(T([{ type: "BODY", text: "Halo CONTOH" }])).toEqual({ supported: true, reason: null, spec: { header: 0, body: 0 } });
    expect(T([BODY1])).toEqual({ supported: true, reason: null, spec: { header: 0, body: 1 } });
    expect(T([{ type: "BODY", text: "{{1}} {{2}} {{3}}" }]).spec).toEqual({ header: 0, body: 3 });
  });
  it("didukung: HEADER TEXT 1 parameter + BODY n parameter + FOOTER statis + tombol statis (QUICK_REPLY, PHONE_NUMBER, URL tanpa variabel)", () => {
    const a = T([
      { type: "HEADER", format: "TEXT", text: "Info {{1}}" },
      { type: "BODY", text: "Halo {{1}}, kelas {{2}} dimulai." },
      { type: "FOOTER", text: "Terima kasih (CONTOH)" },
      { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Ya" }, { type: "PHONE_NUMBER", text: "Telepon", phone_number: "15550000001" }, { type: "URL", text: "Buka", url: "https://contoh.test/daftar" }] },
    ]);
    expect(a).toEqual({ supported: true, reason: null, spec: { header: 1, body: 2 } });
  });
  it("didukung: HEADER TEXT tanpa parameter; tipe komponen/format huruf kecil tetap dikenali; BUTTONS kosong; kategori MARKETING tidak menghalangi", () => {
    expect(T([{ type: "HEADER", format: "TEXT", text: "Judul statis" }, BODY1]).spec).toEqual({ header: 0, body: 1 });
    expect(T([{ type: "header", format: "text", text: "Judul {{1}}" }, { type: "body", text: "Isi {{1}}" }, { type: "footer", text: "Kaki" }, { type: "buttons", buttons: [] }])).toEqual({ supported: true, reason: null, spec: { header: 1, body: 1 } });
    expect(T([BODY1, { type: "BUTTONS" }]).supported).toBe(true);
    expect(T([BODY1], { category: "MARKETING" }).supported).toBe(true);
  });

  it("TIDAK didukung: parameter bernama (parameter_format NAMED), kategori AUTHENTICATION", () => {
    const named = T([BODY1], { parameterFormat: "NAMED" });
    expect(named.supported).toBe(false);
    expect(named.reason).toContain("bernama");
    expect(named.spec).toEqual({ header: 0, body: 0 });
    const auth = T([BODY1], { category: "AUTHENTICATION" });
    expect(auth.supported).toBe(false);
    expect(auth.reason).toMatch(/autentikasi|OTP/);
  });
  it("TIDAK didukung: variabel bernama di BODY/HEADER walau parameter_format tertulis POSITIONAL; penomoran lompat/ganda", () => {
    for (const body of ["Halo {{nama}}", "{{1}} {{3}}", "{{2}}", "{{1}} {{1}}"]) {
      const r = T([{ type: "BODY", text: body }]);
      expect(r.supported, body).toBe(false);
      expect(r.reason, body).toMatch(/^BODY: /);
    }
    const h = T([{ type: "HEADER", format: "TEXT", text: "Info {{nama}}" }, BODY1]);
    expect(h.supported).toBe(false);
    expect(h.reason).toMatch(/^HEADER: /);
  });
  it("TIDAK didukung: BODY tanpa teks; tanpa BODY; lebih dari satu BODY", () => {
    expect(T([{ type: "BODY" }])).toMatchObject({ supported: false, reason: expect.stringContaining("tanpa teks") });
    expect(T([{ type: "BODY", text: 5 }])).toMatchObject({ supported: false });
    expect(T([])).toMatchObject({ supported: false, reason: expect.stringContaining("tepat satu komponen BODY") });
    expect(T([{ type: "HEADER", format: "TEXT", text: "Saja" }])).toMatchObject({ supported: false, reason: expect.stringContaining("tepat satu komponen BODY") });
    expect(T([BODY1, { type: "BODY", text: "Kedua" }])).toMatchObject({ supported: false, reason: expect.stringContaining("tepat satu komponen BODY") });
  });
  it("TIDAK didukung: HEADER media/lokasi/tanpa format; HEADER dengan lebih dari satu parameter", () => {
    for (const format of ["IMAGE", "VIDEO", "DOCUMENT", "LOCATION", "PRODUCT"]) {
      const r = T([{ type: "HEADER", format, example: { header_handle: ["https://contoh.test/x"] } }, BODY1]);
      expect(r.supported, format).toBe(false);
      expect(r.reason, format).toContain(format);
    }
    expect(T([{ type: "HEADER", text: "Tanpa format" }, BODY1])).toMatchObject({ supported: false, reason: expect.stringContaining("tanpa format") });
    expect(T([{ type: "HEADER", format: "TEXT", text: "{{1}} {{2}}" }, BODY1])).toMatchObject({ supported: false, reason: expect.stringContaining("lebih dari satu parameter") });
  });
  it("TIDAK didukung: FOOTER dengan variabel", () => {
    expect(T([BODY1, { type: "FOOTER", text: "Kaki {{1}}" }])).toMatchObject({ supported: false, reason: expect.stringContaining("Footer") });
  });
  it("TIDAK didukung: tombol URL dinamis, URL tanpa alamat, COPY_CODE, OTP, FLOW, MPM, CATALOG, SPM, tipe tak dikenal, entri tombol bukan objek", () => {
    const btn = (b: unknown) => T([BODY1, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Ya" }, b] }]);
    const dyn = btn({ type: "URL", text: "Buka", url: "https://contoh.test/{{1}}" });
    expect(dyn.supported).toBe(false);
    expect(dyn.reason).toContain("URL dinamis");
    expect(btn({ type: "URL", text: "Buka" }).supported).toBe(false); // alamat tak terbaca = ditolak, bukan dianggap statis
    for (const type of ["COPY_CODE", "OTP", "FLOW", "MPM", "CATALOG", "SPM", "VOICE_CALL", "BARU_DARI_META"]) {
      const r = btn({ type, text: "X" });
      expect(r.supported, type).toBe(false);
      expect(r.reason, type).toContain(type);
    }
    for (const b of [{ text: "tanpa tipe" }, "string", null, 5]) expect(btn(b), JSON.stringify(b)).toMatchObject({ supported: false, reason: expect.stringContaining("tak dikenal") });
  });
  it("TIDAK didukung: komponen tak dikenal (CAROUSEL, LIMITED_TIME_OFFER, tanpa tipe) — tidak ada yang lolos diam-diam", () => {
    for (const type of ["CAROUSEL", "LIMITED_TIME_OFFER", "ORDER_DETAILS", "TIDAK_ADA"]) {
      const r = T([BODY1, { type }]);
      expect(r.supported, type).toBe(false);
      expect(r.reason, type).toContain(type);
    }
    expect(T([BODY1, { text: "tanpa tipe" }])).toMatchObject({ supported: false, reason: expect.stringContaining("tak dikenal") });
  });
  it("setiap hasil tidak didukung membawa alasan tertulis; setiap hasil didukung tidak memuat alasan", () => {
    const cases: [unknown[], { category?: string; parameterFormat?: "POSITIONAL" | "NAMED" }][] = [[[BODY1], {}], [[], {}], [[BODY1], { parameterFormat: "NAMED" }], [[BODY1, { type: "CAROUSEL" }], {}], [[{ type: "HEADER", format: "IMAGE" }, BODY1], {}]];
    for (const [c, o] of cases) {
      const r = T(c, o);
      if (r.supported) expect(r.reason).toBeNull(); else expect(r.reason).toBeTruthy();
    }
  });
});

describe("@tahap-6 paramProblem + validateParamValues: nilai parameter ditolak, tidak pernah dipotong/diisi/diubah", () => {
  it("nilai sah apa adanya: teks satu baris, spasi tunggal/ganda/tiga di dalam, Unicode, tepat 512 karakter", () => {
    for (const v of ["Budi", "Kelas HACCP 2027", "a", "dua  spasi", "tiga   spasi", "Dewi Ñandú", "x".repeat(PARAM_MAX_LEN), "1.500.000", "https://contoh.test/jadwal"]) expect(paramProblem(v), v.slice(0, 20)).toBeNull();
  });
  it("kosong: string kosong, hanya spasi, bukan string (null/undefined/angka/larik/objek)", () => {
    for (const v of ["", " ", "   ", "\t", "\n", null, undefined, 0, 5, true, [], ["a"], {}]) expect(paramProblem(v), JSON.stringify(v)).toBe("kosong");
  });
  it("spasi di tepi (depan/belakang/tab di tepi) ditolak", () => {
    for (const v of [" Budi", "Budi ", " Budi ", "\tBudi", "Budi\t", "\nBudi"]) expect(paramProblem(v), JSON.stringify(v)).toBe("diawali/diakhiri spasi");
  });
  it("baris baru atau tab di dalam ditolak", () => {
    for (const v of ["Baris\nbaru", "Baris\r\nbaru", "a\rb", "a\tb"]) expect(paramProblem(v), JSON.stringify(v)).toBe("berisi baris baru atau tab");
  });
  it("empat spasi berurutan atau lebih ditolak (tiga masih sah)", () => {
    for (const v of ["a    b", "a     b", "a        b"]) expect(paramProblem(v), v).toBe("berisi 4 spasi berurutan atau lebih");
    expect(paramProblem("a   b")).toBeNull();
  });
  it("lebih dari 512 karakter ditolak (bukan dipotong)", () => {
    expect(paramProblem("x".repeat(PARAM_MAX_LEN + 1))).toBe(`lebih dari ${PARAM_MAX_LEN} karakter`);
    expect(paramProblem("x".repeat(5000))).toBe(`lebih dari ${PARAM_MAX_LEN} karakter`);
  });
  it("karakter kontrol (NUL, BEL, ESC, DEL, NEL) dan karakter format tak terlihat (zero-width space/joiner/non-joiner, word joiner, BOM di dalam, soft hyphen, pengarah teks RTL/LTR) ditolak — bukan dibuang", () => {
    const WHY = "berisi karakter kontrol atau karakter tak terlihat";
    const bad: [label: string, value: string][] = [
      ["NUL U+0000", "a\u0000b"], ["BEL U+0007", "a\u0007b"], ["ESC U+001B", "a\u001Bb"], ["DEL U+007F", "a\u007Fb"], ["NEL U+0085", "a\u0085b"], ["NUL di tengah teks panjang", `${"x".repeat(100)}\u0000${"y".repeat(100)}`],
      ["zero-width space U+200B", "a\u200Bb"], ["zero-width non-joiner U+200C", "a\u200Cb"], ["zero-width joiner U+200D", "a\u200Db"], ["word joiner U+2060", "a\u2060b"],
      ["BOM / ZWNBSP U+FEFF di dalam", "a\uFEFFb"], ["soft hyphen U+00AD", "a\u00ADb"], ["RLO U+202E", "a\u202Eb"], ["LRM U+200E", "a\u200Eb"], ["isolasi arah U+2066", "a\u2066b"],
    ];
    for (const [label, v] of bad) expect(paramProblem(v), label).toBe(WHY);
    // hanya karakter tak terlihat: bukan "kosong" karena trim() JS tidak membuang zero-width (kecuali BOM di tepi, yang tertangkap sebagai spasi tepi)
    expect(paramProblem("\u200B")).toBe(WHY);
    expect(paramProblem("a\uFEFF")).toBe("diawali/diakhiri spasi");
    // urutan pemeriksaan tetap: baris baru/tab dilaporkan sebagai itu (bukan "karakter kontrol")
    for (const v of ["a\nb", "a\tb", "a\rb"]) expect(paramProblem(v), JSON.stringify(v)).toBe("berisi baris baru atau tab");
    // yang BUKAN karakter kontrol/format tetap sah: huruf beraksen, emoji, tanda baca, spasi biasa, tanda hubung, ZWJ-bebas
    for (const v of ["Dewi Ñandú", "Kelas A-1 (pagi)", "Rp 1.500.000", "Halo 👋", "日本語", "a b  c"]) expect(paramProblem(v), v).toBeNull();
  });
  it("validateParamValues menolak karakter kontrol/tak terlihat dengan nomor variabelnya (header dan isi), bukan mengubah nilainya", () => {
    expect(validateParamValues({ header: 0, body: 1 }, { body: ["a\u0000b"] })).toEqual({ ok: false, error: "Parameter isi {{1}} berisi karakter kontrol atau karakter tak terlihat" });
    expect(validateParamValues({ header: 1, body: 1 }, { header: ["a\u200Bb"], body: ["ok"] })).toEqual({ ok: false, error: "Parameter header {{1}} berisi karakter kontrol atau karakter tak terlihat" });
  });

  const SPEC = { header: 1, body: 2 };
  it("jumlah TEPAT dan semua nilai sah → ok, nilai diteruskan persis sama (tidak diubah, tidak dipotong, larik masukan tidak dimutasi)", () => {
    const header = Object.freeze(["Info"]);
    const body = Object.freeze(["Budi", "Kelas HACCP"]);
    const r = validateParamValues(SPEC, { header, body });
    expect(r).toEqual({ ok: true, values: { header: ["Info"], body: ["Budi", "Kelas HACCP"] } });
    expect(header).toEqual(["Info"]);
    expect(body).toEqual(["Budi", "Kelas HACCP"]);
  });
  it("spesifikasi tanpa parameter: header/body tidak diberikan (undefined) atau larik kosong → ok []", () => {
    expect(validateParamValues({ header: 0, body: 0 }, {})).toEqual({ ok: true, values: { header: [], body: [] } });
    expect(validateParamValues({ header: 0, body: 0 }, { header: [], body: [] })).toEqual({ ok: true, values: { header: [], body: [] } });
    expect(validateParamValues({ header: 0, body: 1 }, { body: ["Budi"] })).toEqual({ ok: true, values: { header: [], body: ["Budi"] } });
  });
  it("jumlah kurang atau lebih ditolak (tanpa pengisi otomatis); header diperiksa sebelum isi", () => {
    expect(validateParamValues(SPEC, { header: ["Info"], body: ["Budi"] })).toEqual({ ok: false, error: expect.stringContaining("dibutuhkan 2, diterima 1") });
    expect(validateParamValues(SPEC, { header: ["Info"], body: ["a", "b", "c"] })).toEqual({ ok: false, error: expect.stringContaining("dibutuhkan 2, diterima 3") });
    expect(validateParamValues(SPEC, { body: ["a", "b"] })).toEqual({ ok: false, error: expect.stringContaining("Parameter header: dibutuhkan 1, diterima 0") });
    expect(validateParamValues({ header: 0, body: 1 }, { header: ["x"], body: ["a"] })).toEqual({ ok: false, error: expect.stringContaining("Parameter header: dibutuhkan 0, diterima 1") });
    expect(validateParamValues(SPEC, { header: [], body: ["a"] })).toEqual({ ok: false, error: expect.stringContaining("Parameter header") }); // dua-duanya salah: header lebih dulu
    expect(validateParamValues({ header: 0, body: 1 }, {})).toEqual({ ok: false, error: expect.stringContaining("Parameter isi: dibutuhkan 1, diterima 0") });
  });
  it("bukan larik (string/angka/objek/null) → 'Format parameter tidak valid'", () => {
    for (const bad of ["Budi", 5, { 0: "a" }, null, true]) {
      expect(validateParamValues(SPEC, { header: bad, body: ["a", "b"] }), JSON.stringify(bad)).toEqual({ ok: false, error: "Format parameter tidak valid" });
      expect(validateParamValues(SPEC, { header: ["a"], body: bad }), JSON.stringify(bad)).toEqual({ ok: false, error: "Format parameter tidak valid" });
    }
  });
  it("isi parameter tidak sah ditolak dengan nomor variabelnya: kosong, spasi tepi, baris baru, tab, 4 spasi, >512, bukan string", () => {
    const bads: [unknown, string][] = [["", "kosong"], ["   ", "kosong"], [" b", "diawali/diakhiri spasi"], ["b\nc", "baris baru"], ["b\tc", "baris baru atau tab"], ["b    c", "4 spasi"], ["x".repeat(513), "512"], [7, "kosong"], [null, "kosong"]];
    for (const [bad, why] of bads) {
      const r = validateParamValues(SPEC, { header: ["Info"], body: ["Budi", bad] });
      expect(r, JSON.stringify(bad).slice(0, 20)).toEqual({ ok: false, error: expect.stringContaining(`Parameter isi {{2}}`) });
      if (!r.ok) expect(r.error, JSON.stringify(bad).slice(0, 20)).toContain(why);
    }
    const h = validateParamValues(SPEC, { header: [" "], body: ["a", "b"] });
    expect(h).toEqual({ ok: false, error: expect.stringContaining("Parameter header {{1}} kosong") });
  });
  it("nilai >512 TIDAK dipotong: hasilnya ditolak, bukan ok dengan nilai terpotong", () => {
    const r = validateParamValues({ header: 0, body: 1 }, { body: ["x".repeat(600)] });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("x".repeat(100));
  });
});

describe("@tahap-6 buildSendComponents: bentuk components Cloud API (hanya parameter teks posisional)", () => {
  it("header + body → dua komponen berurutan, setiap parameter {type:'text', text}", () => {
    expect(buildSendComponents({ header: 1, body: 2 }, { header: ["Info"], body: ["Budi", "HACCP"] })).toEqual([
      { type: "header", parameters: [{ type: "text", text: "Info" }] },
      { type: "body", parameters: [{ type: "text", text: "Budi" }, { type: "text", text: "HACCP" }] },
    ]);
  });
  it("hanya body / hanya header / tanpa parameter (komponen kosong dihilangkan, bukan dikirim kosong)", () => {
    expect(buildSendComponents({ header: 0, body: 1 }, { header: [], body: ["Budi"] })).toEqual([{ type: "body", parameters: [{ type: "text", text: "Budi" }] }]);
    expect(buildSendComponents({ header: 1, body: 0 }, { header: ["Info"], body: [] })).toEqual([{ type: "header", parameters: [{ type: "text", text: "Info" }] }]);
    expect(buildSendComponents({ header: 0, body: 0 }, { header: [], body: [] })).toEqual([]);
  });
  it("tidak ada komponen tombol/footer pada payload kirim (statis; dirender Meta dari template)", () => {
    const out = buildSendComponents({ header: 1, body: 1 }, { header: ["a"], body: ["b"] }) as { type: string }[];
    expect(out.map((c) => c.type)).toEqual(["header", "body"]);
  });
});

describe("@tahap-6 renderTemplatePreview: pratinjau == teks yang disimpan sebagai messages.body", () => {
  const COMPONENTS = [
    { type: "HEADER", format: "TEXT", text: "Info {{1}}" },
    { type: "BODY", text: "Halo {{1}}, kelas {{2}} dimulai." },
    { type: "FOOTER", text: "Terima kasih (CONTOH)" },
    { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Ya" }, { type: "URL", text: "Buka", url: "https://contoh.test/daftar" }] },
  ];
  it("header, isi, footer terisi nilai; teks gabungan dipisah baris baru; tombol TIDAK ikut", () => {
    const r = renderTemplatePreview(COMPONENTS, { header: ["Info"], body: ["Budi", "HACCP"] });
    expect(r).toEqual({ header: "Info Info", body: "Halo Budi, kelas HACCP dimulai.", footer: "Terima kasih (CONTOH)", text: "Info Info\nHalo Budi, kelas HACCP dimulai.\nTerima kasih (CONTOH)" });
    expect(r.text).not.toContain("Ya");
    expect(r.text).not.toContain("contoh.test");
  });
  it("tanpa header/footer: teks = isi saja; header/footer null", () => {
    const r = renderTemplatePreview([{ type: "BODY", text: "Halo {{1}}" }], { header: [], body: ["Budi"] });
    expect(r).toEqual({ header: null, body: "Halo Budi", footer: null, text: "Halo Budi" });
  });
  it("tipe komponen huruf kecil dikenali; komponen non-objek atau tanpa teks dilewati", () => {
    const r = renderTemplatePreview([null, "x", 5, { type: "header" }, { type: "body", text: "Isi {{1}}" }, { type: "footer", text: "Kaki" }, { type: "BUTTONS", buttons: [] }], { header: [], body: ["a"] });
    expect(r).toMatchObject({ header: null, body: "Isi a", footer: "Kaki", text: "Isi a\nKaki" });
  });
  it("satu kali ganti: nilai yang memuat {{n}} atau pola pengganti ($&, $1) TIDAK diperluas lagi dan tidak ditafsirkan", () => {
    const r = renderTemplatePreview([{ type: "BODY", text: "A {{1}} B {{2}} C {{ 1 }}" }], { header: [], body: ["{{2}}", "$&"] });
    expect(r.body).toBe("A {{2}} B $& C {{2}}");
    expect(renderTemplatePreview([{ type: "BODY", text: "X {{1}}" }], { header: [], body: ["$1 $$ $`"] }).body).toBe("X $1 $$ $`");
  });
  it("nilai yang sah menurut validateParamValues tidak menyisakan {{...}} pada pratinjau, dan pratinjau sama persis dengan yang akan dijadikan body pesan", () => {
    const a = analyzeTemplate({ category: "UTILITY", parameterFormat: "POSITIONAL", components: COMPONENTS });
    expect(a.supported).toBe(true);
    const v = validateParamValues(a.spec, { header: ["Info"], body: ["Budi", "HACCP"] });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const p = renderTemplatePreview(COMPONENTS, v.values);
    expect(p.text).not.toMatch(/\{\{/);
    expect(renderTemplatePreview(COMPONENTS, v.values).text).toBe(p.text); // deterministik: server dan UI memanggil fungsi yang sama dengan masukan sama
  });
});

describe("@tahap-6 templateButtonLabels: label tombol statis (bantu pratinjau)", () => {
  it("hanya komponen BUTTONS; label dipotong 40; entri tanpa teks string dilewati", () => {
    const labels = templateButtonLabels([{ type: "BODY", text: "Isi" }, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Ya" }, { type: "QUICK_REPLY", text: "T".repeat(80) }, { type: "QUICK_REPLY" }, null, "x"] }, null, { type: "buttons" }]);
    expect(labels).toEqual(["Ya", "T".repeat(40)]);
  });
});

describe("@tahap-6 bentuk payload kirim: SATU pembangun (buildTemplate) dipakai bersama jalur notifikasi staf (D-42) dan template ke pelanggan", () => {
  it("buildStaffTemplate menghasilkan payload yang sama persis dengan buildTemplate + komponen body posisional (jalur lama tidak berubah)", () => {
    const staff = buildStaffTemplate({ to: CUSTOMER, name: "contoh_eskalasi", language: "id", bodyParams: ["alasan", "tim", "ref"], opaque: "kunci-uji-0001" });
    const viaBuilder = buildTemplate(CUSTOMER, "contoh_eskalasi", "id", [{ type: "body", parameters: [{ type: "text", text: "alasan" }, { type: "text", text: "tim" }, { type: "text", text: "ref" }] }], "kunci-uji-0001");
    expect(staff).toEqual(viaBuilder);
    expect(staff).toEqual({
      to: CUSTOMER, biz_opaque_callback_data: "kunci-uji-0001", type: "template",
      template: { name: "contoh_eskalasi", language: { code: "id" }, components: [{ type: "body", parameters: [{ type: "text", text: "alasan" }, { type: "text", text: "tim" }, { type: "text", text: "ref" }] }] },
    });
  });
  it("komponen dari buildSendComponents (template ke pelanggan) masuk ke payload yang bentuknya identik dengan jalur staf untuk parameter yang sama", () => {
    const params = ["alasan", "tim", "ref"];
    const fromStaff = buildStaffTemplate({ to: CUSTOMER, name: "contoh_salam", language: "id", bodyParams: params, opaque: "kunci-uji-0002" });
    const fromCustomerPath = buildTemplate(CUSTOMER, "contoh_salam", "id", buildSendComponents({ header: 0, body: 3 }, { header: [], body: params }), "kunci-uji-0002");
    expect(fromCustomerPath).toEqual(fromStaff);
  });
  it("tanpa parameter: components = [] pada kedua jalur; kunci idempotensi menjadi biz_opaque_callback_data hanya bila ada", () => {
    expect(buildStaffTemplate({ to: CUSTOMER, name: "contoh_salam", language: "id", bodyParams: [] })).toEqual(buildTemplate(CUSTOMER, "contoh_salam", "id", []));
    expect(buildTemplate(CUSTOMER, "contoh_salam", "id", [])).not.toHaveProperty("biz_opaque_callback_data");
    expect(buildTemplate(CUSTOMER, "contoh_salam", "id", [], "kunci-uji-0003")).toHaveProperty("biz_opaque_callback_data", "kunci-uji-0003");
    expect(buildTemplate(CUSTOMER, "contoh_salam", "id", [], "k".repeat(900)).biz_opaque_callback_data).toHaveLength(512);
  });
  it("jalur staf memutihkan parameter (templateParam) — jalur pelanggan TIDAK memutihkan diam-diam: nilai bermasalah ditolak validator, bukan diubah", () => {
    expect(templateParam("a\n\nb    c")).toBe("a b c");        // jalur staf: D-42, isi internal, boleh dinormalkan
    expect(validateParamValues({ header: 0, body: 1 }, { body: ["a\n\nb    c"] }).ok).toBe(false); // jalur pelanggan: ditolak
  });

  it("STATIS: hanya client.ts yang membangun payload type:'template'; send.ts memakai buildTemplate (pelanggan) dan buildStaffTemplate (staf); tidak ada duplikasi logika Meta di modul lain", () => {
    const files = walk("src").filter((f) => !f.startsWith("src/app/"));
    const builders = files.filter((f) => /\blanguage:\s*\{\s*code\b/.test(strip(read(f)))); // tanda tangan bentuk payload template Cloud API
    expect(builders).toEqual(["src/modules/whatsapp-adapter/client.ts"]);
    const graphPaths = files.filter((f) => /message_templates/.test(strip(read(f))));
    expect(graphPaths).toEqual(["src/modules/whatsapp-adapter/client.ts"]);
    const send = strip(read("src/modules/conversations-messages/send.ts"));
    expect(send.match(/\bbuildTemplate\(/g)).toHaveLength(1);
    expect(send.match(/\bbuildStaffTemplate\(/g)).toHaveLength(1);
    expect(strip(read("src/modules/whatsapp-adapter/notify.ts"))).toMatch(/return buildTemplate\(/); // jalur staf membangun lewat pembangun yang sama
  });
  it("STATIS: pratinjau yang dilihat pengguna = body yang disimpan: inbox/actions.ts memakai renderTemplatePreview dan menyimpannya sebagai body pesan; komponen kirim dari buildSendComponents", () => {
    const a = strip(read("src/modules/inbox/actions.ts"));
    expect(a).toMatch(/const preview = renderTemplatePreview\(t\.components as unknown\[\], values\)\.text;/);
    expect(a).toMatch(/body: preview,/);
    expect(a).toMatch(/const components = buildSendComponents\(spec, values\);/);
    expect(a.match(/\brenderTemplatePreview\(/g)).toHaveLength(1);
    expect(a.match(/\bvalidateParamValues\(/g)).toHaveLength(1);
  });
  it("STATIS: saat kirim, spesifikasi parameter dan dukungan komponen DIHITUNG ULANG dengan analyzeTemplate dari komponen tersimpan — `param_spec` dan `supported` tersimpan tidak dipakai sebagai dasar keputusan parameter", () => {
    const a = strip(read("src/modules/inbox/actions.ts"));
    expect(a.match(/\banalyzeTemplate\(/g)).toHaveLength(1);
    expect(a).toMatch(/const a = analyzeTemplate\(\{ category: t\.category, parameterFormat: t\.parameterFormat as "POSITIONAL" \| "NAMED", components: t\.components as Record<string, unknown>\[\] \}\);/);
    expect(a).toMatch(/if \(!a\.supported\)/);
    expect(a).toMatch(/validateParamValues\(a\.spec, input\.params\)/);
    expect(a).not.toMatch(/\bparamSpec\b/);         // kolom param_spec tersimpan tidak dibaca pada jalur kirim
    expect(a).not.toMatch(/t\.supported\b/);         // `supported` tersimpan hanya dipakai di sendBlockReason (service.ts), bukan menggantikan analisis ulang
    expect(a).toMatch(/TEMPLATE_TIDAK_DIDUKUNG/);
  });
  it("STATIS: kirim template memeriksa koneksi TERVERIFIKASI tiga kali — sebelum komit (KONEKSI_BELUM_TERVERIFIKASI), di titik komit (KONEKSI_BERUBAH), dan tepat sebelum kirim (preSend); sinkron menolak koneksi tak terverifikasi dan WABA operasional", () => {
    const a = strip(read("src/modules/inbox/actions.ts"));
    // Ketiga titik memakai SATU predikat `connectionVerified` (status 'terverifikasi'; pada endpoint Meta asli juga mode 'nyata') — bukan perbandingan string yang tersebar.
    expect(a).toMatch(/!connectionVerified\(conn\)/);
    expect(a).toMatch(/throw conflict\("KONEKSI_BELUM_TERVERIFIKASI"/);
    expect(a).toMatch(/!connectionVerified\(\{ verificationStatus: c2\.ver, verificationMode: c2\.mode \}\)/);
    expect(a).toMatch(/throw conflict\("KONEKSI_BERUBAH"/);
    expect(a).toMatch(/!connectionVerified\(\{ verificationStatus: c3\.ver, verificationMode: c3\.mode \}\)\) return "koneksi_belum_terverifikasi"/);
    expect(a).not.toMatch(/\.verificationStatus !== "terverifikasi"/); // tidak ada perbandingan string langsung yang melewati predikat
    const svc = strip(read("src/modules/templates/service.ts"));
    expect(svc).toMatch(/!connectionVerified\(conn\)\) throw conflict\("KONEKSI_BELUM_TERVERIFIKASI"/);
    expect(svc).toMatch(/export const connectionVerified/);
    expect(svc).toMatch(/isRealMetaEndpoint\(getMetaConfig\(\)\)/);
    expect(svc).toMatch(/channels\.isOperational, true/);
    expect(svc).toMatch(/"WABA_OPERASIONAL"/);
  });
  it("STATIS: template-spec.ts MURNI — tanpa impor apa pun, tanpa DB/jaringan/env/waktu sistem (aman dipakai UI dan server)", () => {
    const code = strip(read("src/modules/whatsapp-adapter/template-spec.ts"));
    expect(code).not.toMatch(/^\s*import\s/m);
    expect(code).not.toMatch(/\brequire\(|\bfetch\(|process\.env|getDb|@\/db|Date\.now|new Date\(|Math\.random/);
    expect(code).not.toMatch(/\bconsole\./);
  });
});

describe("@tahap-6 kategori galat Meta (pembatasan) dan label alasan penolakan template", () => {
  it("131049 dan 131050 → pemasaran_dibatasi; 130497 → pembatasan_negara (HTTP status apa pun); pemetaan lama tidak bergeser", () => {
    for (const status of [undefined, 400, 403, 200]) {
      expect(categorizeMetaError(131049, status), `131049/${status}`).toBe("pemasaran_dibatasi");
      expect(categorizeMetaError(131050, status), `131050/${status}`).toBe("pemasaran_dibatasi");
      expect(categorizeMetaError(130497, status), `130497/${status}`).toBe("pembatasan_negara");
    }
    // kontras: kode di sekitarnya dan pemetaan Tahap 2 tetap
    expect(categorizeMetaError(131047)).toBe("jendela_layanan");
    expect(categorizeMetaError(131048)).toBe("rate_limit");
    expect(categorizeMetaError(130429)).toBe("rate_limit");
    expect(categorizeMetaError(132001)).toBe("template");
    expect(categorizeMetaError(190)).toBe("autentikasi");
    expect(categorizeMetaError(131051)).toBe("tipe_tidak_didukung");
    expect(categorizeMetaError(130498)).toBe("tidak_dikenal"); // bukan 130497: tidak ikut terpetakan
    expect(categorizeMetaError(undefined, 429)).toBe("rate_limit");
    expect(categorizeMetaError(999999)).toBe("tidak_dikenal");
  });

  const REASONS: TemplateBlockReason[] = ["template_tidak_ditemukan", "waba_tidak_cocok", "template_dihapus_di_meta", "template_belum_disetujui", "template_tidak_didukung", "sinkron_kedaluwarsa", "koneksi_belum_terverifikasi"];
  it("setiap alasan penolakan template punya label, dan label itu SAMA dengan entri CATEGORY_LABEL (satu sumber: jawaban API, pesan 'gagal', dan tampilan baca ulang tidak dapat berbeda)", () => {
    expect(Object.keys(TEMPLATE_BLOCK_LABEL).sort()).toEqual([...REASONS].sort());
    for (const r of REASONS) {
      expect(TEMPLATE_BLOCK_LABEL[r], r).toMatch(/\S/);
      expect(CATEGORY_LABEL[r], r).toBe(TEMPLATE_BLOCK_LABEL[r]);
    }
    for (const c of ["pemasaran_dibatasi", "pembatasan_negara"] as const) expect(CATEGORY_LABEL[c], c).toMatch(/\S/);
    expect(TEMPLATE_BLOCK_LABEL.koneksi_belum_terverifikasi).toMatch(/Verifikasi koneksi/);
    expect(CATEGORY_LABEL.pemasaran_dibatasi).toMatch(/pemasaran/i);
    expect(CATEGORY_LABEL.pembatasan_negara).toMatch(/negara/i);
  });
  it("STATIS: BLOCK_MESSAGE di modul templates adalah TEMPLATE_BLOCK_LABEL itu sendiri (bukan salinan yang dapat menyimpang); inbox memakainya untuk detail pesan", () => {
    expect(strip(read("src/modules/templates/service.ts"))).toMatch(/export const BLOCK_MESSAGE: Record<string, string> = TEMPLATE_BLOCK_LABEL;/);
    expect(strip(read("src/modules/inbox/actions.ts"))).toMatch(/BLOCK_MESSAGE\[res\.errorCategory\]/);
  });
});
