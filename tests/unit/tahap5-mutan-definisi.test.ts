/**
 * Tahap 5 — tes anti-membusuk untuk definisi uji mutasi (G5-07, audit Gate 5): `scripts/mutasi/tahap5/mutan.json` + penjalan `scripts/mutasi/run.mjs`.
 * Tes ini CEPAT dan TIDAK menjalankan mutan, tidak menjalankan Vitest bersarang, dan tidak menulis apa pun ke `src/`: ia hanya MEMBACA sumber dan memastikan
 * setiap anchor mutan masih muncul tepat satu kali, mutasinya valid secara sintaks, dan berkas tes yang dirujuk masih ada. Bila kode atau tes berubah sehingga
 * definisi mutan tidak lagi dapat diterapkan, tes ini gagal — definisi tidak boleh diam-diam membusuk.
 *
 * Status bukti: SIMULASI (pemeriksaan statis + klasifikasi hasil). Tes ini TIDAK membuktikan bahwa tes @tahap-5 menangkap mutan; itu hanya terbukti bila
 * `node scripts/mutasi/run.mjs` dijalankan dan hasilnya dicatat (lihat scripts/mutasi/README.md).
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as lib from "../../scripts/mutasi/lib.mjs";
import type { DefinisiMutan as Definisi } from "../../scripts/mutasi/lib.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

const TAG = "@tahap-5";
const ID_DIHARAPKAN = ["M01", "M02", "M03", "M04a", "M04b", "M05a", "M05b", "M06", "M07", "M08", "M09", "M10", "M11", "M12", "M13", "M14", "M15", "M16a", "M16b", "M17", "M18", "M19", "M20"];

const defs = JSON.parse(read(lib.SETS.tahap5!.definisi)) as Definisi[];

const nomor = (id: string) => id.replace(/[a-z]$/, "");
const hitung = (teks: string, find: string) => teks.split(find).length - 1; // hitungan mandiri (tidak memakai pustaka yang sedang diuji)

describe("@tahap-5 uji mutasi (G5-07): daftar definisi mutan lengkap dan terdokumentasi", () => {
  it("23 entri = 20 nomor mutan Lampiran A (M01–M20) + varian M04a/b, M05a/b, M16a/b; id unik; tiap entri berisi bidang wajib", () => {
    expect(defs.map((d) => d.id)).toEqual(ID_DIHARAPKAN);
    expect(new Set(defs.map((d) => d.id)).size).toBe(defs.length);
    expect(new Set(defs.map((d) => nomor(d.id))).size).toBe(20);
    for (const d of defs) {
      for (const k of ["id", "berkas", "deskripsi", "find", "catatan"] as const) expect(typeof d[k] === "string" && d[k] !== "", `${d.id}.${k}`).toBe(true);
      expect(typeof d.replace, `${d.id}.replace`).toBe("string");
      expect(Array.isArray(d.tesTerkait) && d.tesTerkait.length >= 1, `${d.id}.tesTerkait`).toBe(true);
    }
  });

  it("README penjalan memuat setiap id mutan (dokumentasi tidak tertinggal dari definisi)", () => {
    const readme = read("scripts/mutasi/README.md");
    for (const d of defs) expect(new RegExp(`\\b${d.id}\\b`).test(readme), `README tidak menyebut ${d.id}`).toBe(true);
  });

  it("hasilAudit tidak mengarang pemisahan varian (R-07): Lampiran A menulis M04a/b dan M16a/b sebagai SATU baris gabungan, jadi keempat entri berisi 'tidak dirinci ...' di definisi dan README", () => {
    const TIDAK_DIRINCI = "tidak dirinci (Lampiran A menulis gabungan: tertangkap)";
    const gabungan = ["M04a", "M04b", "M16a", "M16b"];
    for (const d of defs) {
      if (gabungan.includes(d.id)) expect(d.hasilAudit, d.id).toBe(TIDAK_DIRINCI);
      else expect(d.hasilAudit ?? "", `${d.id} bukan varian gabungan`).not.toMatch(/tidak dirinci/);
    }
    // sumber kebenaran: Lampiran A memang memuat baris gabungan, bukan baris terpisah per varian
    const lampiran = read("docs/gates/gate-5.md");
    expect(lampiran).toMatch(/\| M04a\/b \|/);
    expect(lampiran).toMatch(/\| M16a\/b \|/);
    for (const id of ["M04a", "M04b", "M16a", "M16b"]) expect(lampiran, `Lampiran A memuat baris terpisah ${id}`).not.toMatch(new RegExp(`\\| ${id} \\|`));
    // README: baris tabel keempat varian itu memuat kalimat yang sama
    const readme = read("scripts/mutasi/README.md");
    for (const id of gabungan) {
      const baris = readme.split("\n").find((l) => l.startsWith(`| **${id}** |`));
      expect(baris, `baris README ${id}`).toBeDefined();
      expect(baris, `baris README ${id}`).toContain(TIDAK_DIRINCI);
    }
  });

  it("TES_DIKECUALIKAN memuat kedua berkas tes skrip ini; berkasBertag tidak menyertakannya dan periksaDefinisi menolaknya sebagai tesTerkait", () => {
    expect(lib.TES_DIKECUALIKAN).toContain("tests/unit/tahap5-mutan-definisi.test.ts");
    expect(lib.TES_DIKECUALIKAN).toContain("tests/unit/tahap5-mutan-perilaku.test.ts");
    expect(lib.berkasBertag(root, TAG)).not.toContain("tests/unit/tahap5-mutan-perilaku.test.ts");
    const dasar = defs.find((d) => d.id === "M01")!;
    const { galat } = lib.periksaDefinisi(root, [{ ...dasar, tesTerkait: ["tests/unit/tahap5-mutan-perilaku.test.ts"] }], { tag: TAG });
    expect(galat.some((g) => /tidak boleh memuat/.test(g))).toBe(true);
  });
});

describe("@tahap-5 uji mutasi (G5-07): anchor mutan masih cocok dengan sumber saat ini", () => {
  it("setiap anchor (find) muncul TEPAT satu kali pada berkasnya; replace ≠ find; hasil mutasi ≠ sumber asli; hanya berkas di bawah src/", () => {
    for (const d of defs) {
      expect(d.berkas.startsWith("src/") && !d.berkas.includes(".."), `${d.id}: berkas harus di bawah src/`).toBe(true);
      const teks = read(d.berkas);
      expect(hitung(teks, d.find), `${d.id}: anchor harus muncul tepat 1x di ${d.berkas}`).toBe(1);
      expect(lib.hitungKemunculan(teks, d.find), `${d.id}: hitungan pustaka harus sama dengan hitungan mandiri`).toBe(1);
      expect(d.replace, `${d.id}: replace sama dengan find`).not.toBe(d.find);
      expect(lib.terapkanMutan(teks, d), `${d.id}: hasil mutasi identik dengan asli`).not.toBe(teks);
    }
  });

  it("hasil mutasi valid secara SINTAKS (kalau tidak, seluruh berkas tes gagal dimuat = TIDAK VALID, bukan tertangkap); kontrol: sumber asli bersih dan kode rusak terdeteksi", () => {
    const asliBersih = new Set<string>();
    for (const d of defs) {
      const teks = read(d.berkas);
      if (!asliBersih.has(d.berkas)) {
        const a = lib.periksaSintaks(root, teks, d.berkas);
        expect(a.tersedia, "paket typescript (devDependency) harus tersedia agar pemeriksaan sintaks tidak kosong").toBe(true);
        expect(a.galat, `sumber asli ${d.berkas}`).toEqual([]);
        asliBersih.add(d.berkas);
      }
      expect(lib.periksaSintaks(root, lib.terapkanMutan(teks, d), d.berkas).galat, `${d.id}: sintaks hasil mutasi`).toEqual([]);
    }
    expect(lib.periksaSintaks(root, "export const x = (((;", "x.ts").galat.length).toBeGreaterThan(0);
  });

  it("berkas tes yang dirujuk (tesTerkait) ada di disk, bertag @tahap-5, dan tidak memuat tes definisi ini sendiri (tes ini membaca src/ yang sedang dimutasi)", () => {
    const bertag = lib.berkasBertag(root, TAG);
    expect(bertag.length).toBeGreaterThanOrEqual(7); // tujuh berkas @tahap-5 yang dijalankan auditor pada Gate 5
    expect(bertag).not.toContain("tests/unit/tahap5-mutan-definisi.test.ts");
    for (const d of defs) {
      for (const t of d.tesTerkait) {
        expect(read(t).includes(TAG), `${d.id}: ${t} tidak memuat tag ${TAG}`).toBe(true);
        expect(bertag, `${d.id}: ${t}`).toContain(t);
      }
    }
    expect(defs.flatMap((d) => d.tesTerkait)).not.toContain("tests/unit/tahap5-mutan-definisi.test.ts");
  });

  it("pemeriksa definisi (periksaDefinisi) benar-benar menolak definisi rusak — kontrol negatif agar tes di atas tidak kosong", () => {
    const dasar = defs.find((d) => d.id === "M01")!;
    const kasus: [string, Partial<Definisi>, RegExp][] = [
      ["anchor tidak ada di sumber", { find: "ANCHOR-YANG-TIDAK-ADA-xyz" }, /muncul 0x/],
      ["anchor ganda", { find: "const" }, /muncul \d+x.*harus tepat 1x/],
      ["replace sama dengan find", { replace: dasar.find }, /replace sama dengan find/],
      ["berkas di luar src/", { berkas: "package.json" }, /di bawah src\//],
      ["berkas sumber tidak ada", { berkas: "src/modules/labels/tidak-ada.ts" }, /berkas sumber tidak ada/],
      ["sintaks hasil mutasi rusak", { replace: "if (((" }, /sintaks hasil mutasi tidak valid/],
      ["berkas tes tidak ada", { tesTerkait: ["tests/integration/tidak-ada.test.ts"] }, /berkas tes tidak ada/],
      ["berkas tes tanpa tag", { tesTerkait: ["tests/unit/architecture.test.ts"] }, /tidak memuat tag/],
      ["tes definisi ini sendiri", { tesTerkait: ["tests/unit/tahap5-mutan-definisi.test.ts"] }, /tidak boleh memuat/],
      ["tesTerkait kosong", { tesTerkait: [] }, /minimal satu berkas tes/],
    ];
    for (const [nama, ubah, harap] of kasus) {
      const { galat } = lib.periksaDefinisi(root, [{ ...dasar, ...ubah }], { tag: TAG });
      expect(galat.some((g) => harap.test(g)), `${nama}: galat yang diharapkan tidak muncul (${galat.join(" | ") || "tidak ada galat"})`).toBe(true);
    }
    expect(lib.periksaDefinisi(root, [dasar], { tag: TAG }).galat).toEqual([]);
    expect(lib.periksaDefinisi(root, [dasar, dasar], { tag: TAG }).galat.some((g) => /id ganda/.test(g))).toBe(true);
  });
});

describe("@tahap-5 uji mutasi (G5-07): penjalan run.mjs — --check lulus, penolakan dini, pengaman pemulihan, klasifikasi hasil", () => {
  const jalan = (...args: string[]) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("VITEST"))) as NodeJS.ProcessEnv;
    const r = spawnSync(process.execPath, [path.join(root, "scripts/mutasi/run.mjs"), ...args], { cwd: root, encoding: "utf8", env, timeout: 60_000 });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };

  it("`run.mjs --check` lulus (exit 0) pada pohon saat ini, `--list` memuat semua id, dan opsi/id yang salah ditolak (exit 2) TANPA menyentuh src/", () => {
    const cek = jalan("--check");
    expect(cek.code, cek.out).toBe(0);
    expect(cek.out).toMatch(/CHECK LULUS — 23 entri \(20 nomor mutan\)/);
    const daftar = jalan("--list");
    expect(daftar.code, daftar.out).toBe(0);
    for (const id of ID_DIHARAPKAN) expect(daftar.out).toContain(id);
    expect(jalan("--only", "M99").code).toBe(2);
    expect(jalan("--tidak-ada").code).toBe(2);
    expect(jalan("--batas", "5").code).toBe(2);
  });

  it("pengaman pemulihan: penjalan tidak memakai git checkout/restore/reset/stash/clean pada src/ (pemulihan = menulis kembali byte asli), dan memasang handler sinyal + exit", () => {
    const sumber = read("scripts/mutasi/run.mjs");
    expect(sumber).not.toMatch(/git\(\s*["'](checkout|restore|reset|stash|clean)["']/);
    expect(sumber).not.toMatch(/execFileSync\(\s*["']git["']\s*,\s*\[\s*["'](checkout|restore|reset|stash|clean)["']/);
    for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) expect(sumber).toContain(`"${s}"`);
    expect(sumber).toMatch(/process\.on\("exit"/);
    expect(sumber).toMatch(/finally\s*\{\s*pulihkan\(\);/);
    expect(sumber).toMatch(/git diff --quiet|"diff",\s*"--quiet"/);
    expect(sumber).toMatch(/"status",\s*"--porcelain",\s*"--",\s*"src"/); // menolak jalan bila src/ kotor kecuali --force
  });

  it("klasifikasi hasil Vitest membedakan TERTANGKAP / LOLOS / TIDAK VALID (galat impor, waktu habis, tanpa laporan, tanpa tes ≠ tertangkap)", () => {
    const asersi = (title: string, status: string, failureMessages: string[] = []) => ({ ancestorTitles: ["@tahap-5 contoh"], title, status, failureMessages });
    const lapor = (testResults: unknown[], extra: Record<string, unknown> = {}) => {
      const hasil = testResults as { assertionResults: unknown[]; status: string }[];
      return { success: hasil.every((f) => f.status === "passed"), numTotalTests: hasil.reduce((a, f) => a + f.assertionResults.length, 0), numFailedTestSuites: hasil.filter((f) => f.status === "failed" && f.assertionResults.length === 0).length, numRuntimeErrorTestSuites: 0, testResults, ...extra };
    };
    const lulus = { name: "/x/a.test.ts", status: "passed", assertionResults: [asersi("t1", "passed"), asersi("t2", "passed")] };
    const k = (exitCode: number | null, j: unknown, o: { waktuHabis?: boolean } = {}) => lib.klasifikasi({ exitCode, batasDetik: 30, ringkas: j === null ? null : lib.ringkasHasilVitest(j), ...o });

    expect(k(0, lapor([lulus])).status).toBe("lolos");
    const gagal = k(1, lapor([{ ...lulus, status: "failed", assertionResults: [asersi("t1", "failed", ["AssertionError: x"]), asersi("t2", "passed")] }]));
    expect(gagal.status).toBe("tertangkap");
    expect(lib.ringkasHasilVitest(lapor([{ ...lulus, status: "failed", assertionResults: [asersi("t1", "failed", ["AssertionError: x"])] }])).tesGagal).toEqual(["@tahap-5 contoh > t1"]);
    // BUKAN tertangkap: berkas tes gagal dimuat (sintaks/impor) tanpa satu pun asersi gagal
    expect(k(1, lapor([{ name: "/x/a.test.ts", status: "failed", message: "SyntaxError: Unexpected token", assertionResults: [] }])).status).toBe("tidak_valid");
    expect(k(1, null).status).toBe("tidak_valid");                                   // tanpa laporan (mis. globalSetup/DB gagal)
    expect(k(null, null, { waktuHabis: true }).status).toBe("tidak_valid");          // waktu habis
    expect(k(1, lapor([lulus])).status).toBe("tidak_valid");                         // exit ≠ 0 tanpa tes gagal (galat tak tertangani)
    expect(k(0, lapor([])).status).toBe("tidak_valid");                              // tidak ada tes yang dijalankan
  });

  it("klasifikasi (R-05): kegagalan infrastruktur/timeout BUKAN tertangkap; tes dilewati (skipped/todo/pending) BUKAN lolos; hanya status passed dihitung lulus", () => {
    const asersi = (title: string, status: string, failureMessages: string[] = []) => ({ ancestorTitles: ["@tahap-5 contoh"], title, status, failureMessages });
    const berkas = (assertionResults: unknown[], extra: Record<string, unknown> = {}) => {
      const a = assertionResults as { status: string }[];
      return { name: "/x/a.test.ts", status: a.some((t) => t.status === "failed") ? "failed" : "passed", message: "", assertionResults, ...extra };
    };
    const lapor = (testResults: ReturnType<typeof berkas>[], extra: Record<string, unknown> = {}) => {
      const semua = testResults.flatMap((f) => f.assertionResults as { status: string }[]);
      const n = (st: string) => semua.filter((t) => t.status === st).length;
      return { success: n("failed") === 0, numTotalTests: semua.length, numPassedTests: n("passed"), numFailedTests: n("failed"), numPendingTests: n("skipped") + n("pending"), numTodoTests: n("todo"), numFailedTestSuites: testResults.filter((f) => f.status === "failed").length, numRuntimeErrorTestSuites: 0, testResults, ...extra };
    };
    const k = (exitCode: number | null, j: unknown) => lib.klasifikasi({ exitCode, batasDetik: 30, ringkas: lib.ringkasHasilVitest(j) });
    const gagalDengan = (pesan: string) => lapor([berkas([asersi("t1", "failed", [pesan]), asersi("t2", "passed")])]);

    // kontrol: kegagalan asersi/galat runtime BIASA tetap tertangkap (termasuk galat basis data yang BUKAN masalah infrastruktur)
    for (const pesan of [
      "AssertionError: expected 'a' to be 'b'",
      "TypeError: Cannot read properties of undefined (reading 'x')",
      'error: duplicate key value violates unique constraint "uq_label_auto_runs_message"',
    ]) expect(k(1, gagalDengan(pesan)).status, pesan).toBe("tertangkap");

    // BUKAN tertangkap: tanda infrastruktur/timeout pada pesan kegagalan
    for (const pesan of [
      "Error: connect ECONNREFUSED 127.0.0.1:1",
      "Error: read ECONNRESET",
      'error: database "teone_test" does not exist',
      'error: relation "conversations" does not exist',
      "error: terminating connection due to administrator command",
      "Error: Connection terminated unexpectedly",
      "error: sorry, too many clients already",
      "Error: Hook timed out in 60000ms.",
      "Error: Test timed out in 30000ms.",
    ]) {
      const hasil = k(1, gagalDengan(pesan));
      expect(hasil.status, pesan).toBe("tidak_valid");
      expect(hasil.alasan, pesan).toMatch(/infrastruktur/);
    }
    // satu pesan infrastruktur di antara kegagalan asersi sudah cukup mencemari seluruh eksekusi
    expect(k(1, lapor([berkas([asersi("t1", "failed", ["AssertionError: x"]), asersi("t2", "failed", ["Error: connect ECONNREFUSED 127.0.0.1:1"])])])).status).toBe("tidak_valid");
    // galat tingkat berkas (mis. beforeAll timeout) pada satu berkas, sementara berkas lain punya asersi gagal
    const hookGagal = berkas([asersi("t3", "skipped")], { status: "failed", message: "Error: Hook timed out in 60000ms." });
    expect(k(1, lapor([berkas([asersi("t1", "failed", ["AssertionError: x"])]), hookGagal])).status).toBe("tidak_valid");
    expect(lib.ringkasHasilVitest(gagalDengan("Error: connect ECONNREFUSED 127.0.0.1:1")).tandaInfra).toEqual(["ECONNREFUSED"]);
    expect(lib.deteksiInfrastruktur("AssertionError: expected 1 to be 2")).toEqual([]);
    expect(lib.POLA_INFRASTRUKTUR.length).toBeGreaterThanOrEqual(8);

    // BUKAN lolos: ada tes dilewati/todo/pending walau exit 0 dan success true
    const lulus2 = [asersi("t1", "passed"), asersi("t2", "passed")];
    expect(k(0, lapor([berkas(lulus2)])).status).toBe("lolos");
    expect(lib.ringkasHasilVitest(lapor([berkas([...lulus2, asersi("t3", "skipped")])]))).toMatchObject({ jumlahLulus: 2, jumlahDilewati: 1, jumlahTes: 3 });
    for (const [nama, status] of [["skipped", "skipped"], ["todo", "todo"], ["pending", "pending"]] as const) {
      const hasil = k(0, lapor([berkas([...lulus2, asersi("t3", status)])]));
      expect(hasil.status, nama).toBe("tidak_valid");
      expect(hasil.alasan, nama).toMatch(/dilewati/);
    }
    expect(k(0, lapor([berkas([asersi("t1", "skipped"), asersi("t2", "skipped"), asersi("t3", "todo")])])).status).toBe("tidak_valid"); // semuanya dilewati: bukan "3 tes lulus semua"
    // hitungan ringkasan Vitest (numPendingTests/numTodoTests) ikut diperhitungkan walau asersi per berkas tampak lulus semua
    expect(k(0, lapor([berkas(lulus2)], { numPendingTests: 1 })).status).toBe("tidak_valid");
    expect(k(0, lapor([berkas(lulus2)], { numTodoTests: 1 })).status).toBe("tidak_valid");
    // tertangkap tetap tertangkap walau ada tes dilewati, tetapi alasannya menyebut itu
    const campur = k(1, lapor([berkas([asersi("t1", "failed", ["AssertionError: x"]), asersi("t2", "skipped")])]));
    expect(campur.status).toBe("tertangkap");
    expect(campur.alasan).toMatch(/1 tes dilewati/);
  });
});
