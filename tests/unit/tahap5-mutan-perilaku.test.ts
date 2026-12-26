/**
 * Tahap 5 — tes PERILAKU penjalan uji mutasi `scripts/mutasi/run.mjs` (G5-07, temuan peninjau R-01..R-06, R-10): jalur paling kritis keselamatan skrip itu
 * (mengubah `src/`, menjalankan Vitest, memulihkan, jurnal, sinyal, batas waktu, verifikasi akhir) diuji dengan MENJALANKANNYA, bukan mencocokkan teks sumbernya.
 *
 * Cara kerja: tiap tes membuat repo git SEMENTARA (tests/helpers/mutasi-repo.ts) berisi `src/` kecil + definisi mutan uji, lalu menjalankan `run.mjs` terhadapnya
 * (MUTASI_ROOT) dengan Vitest PALSU (MUTASI_VITEST_CMD = tests/fixtures/mutasi/vitest-palsu.mjs) yang keluarannya dapat dikendalikan (lulus/gagal/menggantung/
 * mati/merusak berkas). TANPA database dan TIDAK menyentuh `src/` repository ini. Setiap tes memverifikasi bahwa `src/` repo sementara identik dengan aslinya sesudah
 * skenario, atau — bila skenario memang merusak (galat tulis, SIGKILL) — bahwa `--pulihkan` memulihkannya dari jurnal di luar `.test-results/`.
 *
 * Status bukti: SIMULASI (Vitest palsu; bukan hasil uji mutasi nyata terhadap kode produksi). Berkas ini dikecualikan dari `--luas` (TES_DIKECUALIKAN).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  SUMBER_ASLI,
  SUMBER_MUTAN,
  argsRun,
  bacaCatatan,
  bacaHasil,
  bacaSumber,
  berkasJurnal,
  bersihkanSemuaRepoUji,
  buatRepoUji,
  commitDi,
  gitDi,
  hidupPalsu,
  jalankan,
  mulai,
  resetCatatan,
  tunggu,
  type RepoUji,
} from "../helpers/mutasi-repo";

const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const MAKS = 60_000;

/** src/ identik dengan aslinya menurut isi DAN git, tanpa jurnal dan tanpa kunci tersisa. */
function pastikanSrcAsli(repo: RepoUji) {
  expect(bacaSumber(repo)).toBe(SUMBER_ASLI);
  expect(() => gitDi(repo, "diff", "--quiet", "--", "src")).not.toThrow();
  expect(berkasJurnal(repo)).toEqual([]);
  expect(existsSync(repo.kunci)).toBe(false);
}

describe("@tahap-5 uji mutasi (G5-07): run.mjs dijalankan pada repo git sementara dengan Vitest palsu (tanpa DB) — src/ selalu pulih, jurnal di luar .test-results", () => {
  afterEach(() => bersihkanSemuaRepoUji());

  it("mutan LOLOS: Vitest benar-benar melihat versi mutan, src/ identik sesudahnya, jurnal/kunci bersih, JSON hasil mengikat bukti pada commit, definisi, dan berkas tes (R-10)", async () => {
    const repo = buatRepoUji();
    const r = await jalankan(repo, argsRun(repo), ["lulus", "lulus"]);
    expect(r.code, r.out).toBe(1); // ada mutan LOLOS
    expect(bacaCatatan(repo).map((c) => c.termutasi)).toEqual([false, true]); // baseline pada kode asli; mutan terpasang saat Vitest berjalan (bukan lolos karena tidak terpasang)
    const h = bacaHasil(repo);
    expect(h.hasil.map((x) => x.status)).toEqual(["lolos"]);
    expect(h.baseline?.status).toBe("hijau");
    expect(h.srcKembaliSepertiAwal).toBe(true);
    pastikanSrcAsli(repo);
    expect(h.pohonBersih).toBe(true);
    expect(h.pohonPerubahan).toEqual([]);
    expect(h.commit).toBe(gitDi(repo, "rev-parse", "HEAD").trim());
    expect(h.definisi).toEqual({ berkas: "definisi.json", sha256: sha(readFileSync(path.join(repo.dir, "definisi.json"))) });
    expect(h.berkasTes).toEqual({ "tests/unit/x.test.ts": sha(readFileSync(path.join(repo.dir, "tests/unit/x.test.ts"))) });
    // penggantian uji tercatat jujur: hasil ini bukan hasil uji nyata
    expect(h.penggantian).toEqual({ root: true, vitest: true, definisi: "definisi.json" });
    expect(h.vitest).toMatch(/DIGANTI/);
    expect(r.out).toMatch(/PENGGANTIAN UJI SKRIP AKTIF/);
    // jurnal+kunci tidak pernah ditulis di .test-results (yang dihapus verify-all.sh), melainkan di dalam direktori git
    expect(existsSync(path.join(repo.dir, ".test-results", "mutasi-tahap5", "asli"))).toBe(false);
    expect(existsSync(path.join(repo.dir, ".test-results", "mutasi-tahap5", ".kunci"))).toBe(false);
  }, MAKS);

  it("mutan TERTANGKAP: dikreditkan hanya setelah berkas yang gagal dijalankan ulang pada kode ASLI dan hijau (R-05)", async () => {
    const repo = buatRepoUji();
    const r = await jalankan(repo, argsRun(repo), ["lulus", "gagal", "lulus"]);
    expect(r.code, r.out).toBe(0);
    const c = bacaCatatan(repo);
    expect(c.map((x) => x.termutasi)).toEqual([false, true, false]); // baseline asli · mutan · konfirmasi pada kode asli
    expect(c[2]?.berkasTes).toEqual(["tests/unit/x.test.ts"]);
    const h = bacaHasil(repo);
    expect(h.hasil[0]).toMatchObject({ status: "tertangkap", konfirmasiAsli: { status: "hijau" } });
    expect(h.hasil[0]?.pesan).toMatch(/AssertionError/);
    expect(h.ringkasan).toEqual({ total: 1, tertangkap: 1, lolos: 0, tidakValid: 0 });
    pastikanSrcAsli(repo);
  }, MAKS);

  it("TIDAK VALID (bukan tertangkap/lolos): kegagalan infrastruktur, konfirmasi pada kode asli merah, tes dilewati/todo, dan baseline dengan tes dilewati (R-05)", async () => {
    const repo = buatRepoUji();
    const ulang = async (skenario: string[]) => { resetCatatan(repo); const r = await jalankan(repo, argsRun(repo), skenario); return { r, h: bacaHasil(repo), n: bacaCatatan(repo).length }; };

    // (a) pesan kegagalan = ECONNREFUSED (DB uji mati/dijatuhkan Vitest lain): TIDAK dikreditkan; tidak perlu konfirmasi
    let x = await ulang(["lulus", "gagal-infra", "lulus"]);
    expect(x.r.code, x.r.out).toBe(1);
    expect(x.h.hasil[0]).toMatchObject({ status: "tidak_valid", konfirmasiAsli: null });
    expect(x.h.hasil[0]?.alasan).toMatch(/infrastruktur|ECONNREFUSED/);
    expect(x.n).toBe(2);

    // (b) gagal pada mutan TETAPI kode asli juga gagal saat diulang (flaky): bukan tertangkap
    x = await ulang(["lulus", "gagal", "gagal"]);
    expect(x.r.code, x.r.out).toBe(1);
    expect(x.h.hasil[0]).toMatchObject({ status: "tidak_valid", konfirmasiAsli: { status: "tidak_hijau" } });
    expect(x.h.hasil[0]?.alasan).toMatch(/kode ASLI/);
    expect(x.h.hasil[0]?.pesan).toBe("");
    expect(x.n).toBe(3);

    // (c) semua tes dilewati (skipped) dengan exit 0: BUKAN lolos
    x = await ulang(["lulus", "dilewati"]);
    expect(x.h.hasil[0]).toMatchObject({ status: "tidak_valid" });
    expect(x.h.hasil[0]?.alasan).toMatch(/dilewati/);
    expect(x.r.code, x.r.out).toBe(1);

    // (d) sebagian lulus + sebagian todo: BUKAN lolos
    x = await ulang(["lulus", "sebagian-dilewati"]);
    expect(x.h.hasil[0]).toMatchObject({ status: "tidak_valid" });
    expect(x.h.hasil[0]?.alasan).toMatch(/dilewati/);

    // (e) baseline dengan tes dilewati: tidak hijau → berhenti (exit 2) tanpa menjalankan mutan
    x = await ulang(["dilewati"]);
    expect(x.r.code, x.r.out).toBe(2);
    expect(x.h.baseline?.status).toBe("tidak_hijau");
    expect(x.h.hasil).toEqual([]);
    expect(x.n).toBe(1);
    pastikanSrcAsli(repo);
  }, MAKS);

  it("galat tulis saat memulihkan (R-01): jurnal DIPERTAHANKAN, exit 2 dengan instruksi --pulihkan, eksekusi berikutnya menolak, lalu --pulihkan memulihkan", async () => {
    const repo = buatRepoUji();
    // Vitest palsu mengganti berkas sumber dengan DIREKTORI: penulisan ulang byte asli oleh run.mjs pasti gagal (EISDIR) — andal untuk root maupun non-root
    const r = await jalankan(repo, argsRun(repo), ["lulus", "rusak-berkas"]);
    expect(r.code, r.out).toBe(2);
    expect(r.out).toMatch(/PEMULIHAN GAGAL/);
    expect(r.out).toMatch(/--pulihkan/);
    expect(statSync(repo.sumber).isDirectory()).toBe(true);
    expect(berkasJurnal(repo)).toEqual(["M01.json"]); // jurnal TIDAK dihapus walau pemulihan gagal
    expect(repo.jurnalDir).toContain(`${path.sep}.git${path.sep}`);
    expect(existsSync(repo.kunci)).toBe(false); // kunci tetap dilepas

    // eksekusi berikutnya menolak mulai selama jurnal ada, tanpa memanggil Vitest
    resetCatatan(repo);
    const lagi = await jalankan(repo, argsRun(repo), ["lulus"]);
    expect(lagi.code, lagi.out).toBe(2);
    expect(lagi.out).toMatch(/--pulihkan/);
    expect(bacaCatatan(repo)).toEqual([]);

    // pengguna membereskan penyebabnya (di sini: berkas kembali berupa berkas bermuatan mutan) → --pulihkan memulihkan dari jurnal
    rmSync(repo.sumber, { recursive: true, force: true });
    writeFileSync(repo.sumber, SUMBER_MUTAN);
    const p = await jalankan(repo, ["--pulihkan"]);
    expect(p.code, p.out).toBe(0);
    expect(p.out).toMatch(/Dipulihkan: src\/modules\/x\/a\.ts/);
    pastikanSrcAsli(repo);
  }, MAKS);

  it("SIGINT saat Vitest berjalan: proses Vitest dibunuh (tidak yatim), src/ dipulihkan, jurnal+kunci bersih, exit 130", async () => {
    const repo = buatRepoUji();
    const p = mulai(repo, argsRun(repo), ["lulus", "tidur"]);
    await tunggu(() => bacaCatatan(repo).length >= 2, 20_000, "Vitest palsu (mutan) mulai");
    const c = bacaCatatan(repo)[1]!;
    expect(c.termutasi).toBe(true);
    expect(bacaSumber(repo)).toBe(SUMBER_MUTAN);
    expect(berkasJurnal(repo)).toEqual(["M01.json"]);
    p.anak.kill("SIGINT");
    const r = await p.selesai;
    expect(r.code, r.out).toBe(130);
    expect(r.out).toMatch(/SIGINT/);
    await tunggu(() => !hidupPalsu(c.pid), 5000, "Vitest palsu dimatikan oleh run.mjs");
    pastikanSrcAsli(repo);
  }, MAKS);

  it("batas waktu per eksekusi Vitest: proses digantung dibunuh, hasil TIDAK VALID 'waktu habis', src/ identik", async () => {
    const repo = buatRepoUji();
    const r = await jalankan(repo, argsRun(repo, "--batas", "3"), ["lulus", "tidur"]);
    expect(r.code, r.out).toBe(1);
    const h = bacaHasil(repo);
    expect(h.hasil[0]).toMatchObject({ status: "tidak_valid" });
    expect(h.hasil[0]?.alasan).toMatch(/waktu habis/);
    const c = bacaCatatan(repo)[1]!;
    await tunggu(() => !hidupPalsu(c.pid), 5000, "Vitest palsu dimatikan oleh batas waktu");
    pastikanSrcAsli(repo);
  }, MAKS);

  it("galat tak tertangani pada induk (stderr dipipa lalu ditutup → EPIPE) saat Vitest berjalan: Vitest dibunuh (R-04, tidak yatim), src/ dipulihkan, exit 2", async () => {
    const repo = buatRepoUji();
    const p = mulai(repo, argsRun(repo, "--bersuara"), ["lulus", "berisik"]);
    await tunggu(() => bacaCatatan(repo).length >= 2, 20_000, "Vitest palsu (mutan) mulai");
    const pid = bacaCatatan(repo)[1]!.pid;
    expect(hidupPalsu(pid)).toBe(true);
    p.anak.stderr?.destroy(); // pembaca pipa pergi → penulisan stderr berikutnya (penerusan keluaran Vitest) gagal EPIPE di induk
    const r = await p.selesai;
    expect(r.code, r.out).toBe(2);
    await tunggu(() => !hidupPalsu(pid), 5000, "Vitest palsu dimatikan oleh run.mjs setelah galat tak tertangani");
    pastikanSrcAsli(repo);
  }, MAKS);

  it("induk dimatikan paksa (SIGKILL): src/ tertinggal termutasi + jurnal di luar .test-results; eksekusi berikutnya menolak; sesudah .test-results dihapus (verify-all) --pulihkan tetap memulihkan (R-02)", async () => {
    const repo = buatRepoUji();
    const r = await jalankan(repo, argsRun(repo), ["lulus", "mati-induk"]);
    expect(r.signal).toBe("SIGKILL");
    expect(bacaSumber(repo)).toBe(SUMBER_MUTAN); // skenario benar-benar meninggalkan src/ termutasi
    expect(berkasJurnal(repo)).toEqual(["M01.json"]);
    expect(() => gitDi(repo, "diff", "--quiet", "--", "src")).toThrow(); // git melihat perubahan
    expect(existsSync(path.join(repo.dir, ".test-results", "mutasi-tahap5", "asli"))).toBe(false);

    // kunci basi (PID mati) dibersihkan, tetapi jurnal membuat eksekusi baru menolak mulai
    const ban = bacaCatatan(repo).length;
    const lagi = await jalankan(repo, argsRun(repo), ["lulus"]);
    expect(lagi.code, lagi.out).toBe(2);
    expect(lagi.out).toMatch(/--pulihkan/);
    expect(bacaCatatan(repo)).toHaveLength(ban);

    rmSync(path.join(repo.dir, ".test-results"), { recursive: true, force: true }); // ibarat `rm -rf .test-results` pada scripts/verify-all.sh
    const p = await jalankan(repo, ["--pulihkan"]);
    expect(p.code, p.out).toBe(0);
    expect(p.out).toMatch(/Dipulihkan: src\/modules\/x\/a\.ts/);
    pastikanSrcAsli(repo);
  }, MAKS);

  it("--pulihkan hanya menimpa berkas yang masih versi mutan (R-03): sudah asli → tidak menulis; sudah diubah/di-commit pengguna → menolak (exit 2) tanpa kehilangan perubahan, kecuali --force", async () => {
    const repo = buatRepoUji();
    // (a) pengguna sudah memulihkan sendiri dengan git → jurnal basi dibuang, tidak ada yang ditimpa
    await jalankan(repo, argsRun(repo), ["lulus", "mati-induk"]);
    gitDi(repo, "checkout", "--", "src");
    let p = await jalankan(repo, ["--pulihkan"]);
    expect(p.code, p.out).toBe(0);
    expect(p.out).toMatch(/sudah sama dengan versi asli/);
    pastikanSrcAsli(repo);

    // (b) pengguna memulihkan sendiri LALU mengedit dan meng-commit berkas yang sama
    resetCatatan(repo);
    await jalankan(repo, argsRun(repo), ["lulus", "mati-induk"]);
    gitDi(repo, "checkout", "--", "src");
    const suntingan = SUMBER_ASLI.replace("x < 100", "x < 50");
    writeFileSync(repo.sumber, suntingan);
    commitDi(repo, "suntingan pengguna");
    p = await jalankan(repo, ["--pulihkan"]);
    expect(p.code, p.out).toBe(2);
    expect(p.out).toMatch(/BUKAN versi mutan/);
    expect(bacaSumber(repo)).toBe(suntingan); // perubahan pengguna TIDAK hilang
    expect(berkasJurnal(repo)).toEqual(["M01.json"]); // jurnal dipertahankan

    // (c) --force = keputusan sadar pengguna: menimpa dengan byte asli dari jurnal
    p = await jalankan(repo, ["--pulihkan", "--force"]);
    expect(p.code, p.out).toBe(0);
    expect(p.out).toMatch(/DIPAKSA/);
    expect(bacaSumber(repo)).toBe(SUMBER_ASLI);
    expect(berkasJurnal(repo)).toEqual([]);
  }, MAKS);

  it("--pulihkan: jurnal rusak/tidak utuh/menunjuk di luar src/ tidak dipakai (exit 2); kunci milik eksekusi lain yang hidup ditolak; tanpa jurnal TIDAK menjamin bersih dan memeriksa git diff -- src (R-02, R-03)", async () => {
    const repo = buatRepoUji();
    const tulisJurnal = (isi: string) => { mkdirSync(repo.jurnalDir, { recursive: true }); writeFileSync(path.join(repo.jurnalDir, "M01.json"), isi); };
    const hapusJurnal = () => rmSync(repo.jurnalDir, { recursive: true, force: true });

    // tanpa jurnal + src bersih: tidak menyatakan "tidak perlu dipulihkan", melainkan hasil pemeriksaan git
    let p = await jalankan(repo, ["--pulihkan"]);
    expect(p.code, p.out).toBe(0);
    expect(p.out).toMatch(/BUKAN jaminan/);
    expect(p.out).toMatch(/bersih/);
    expect(p.out).not.toMatch(/tidak perlu dipulihkan/);

    // tanpa jurnal + src berubah: peringatan KERAS (exit 1), berkas tidak disentuh
    writeFileSync(repo.sumber, `${SUMBER_ASLI}// sisa tak dikenal\n`);
    p = await jalankan(repo, ["--pulihkan"]);
    expect(p.code, p.out).toBe(1);
    expect(p.out).toMatch(/PERINGATAN KERAS/);
    expect(bacaSumber(repo)).toBe(`${SUMBER_ASLI}// sisa tak dikenal\n`);
    gitDi(repo, "checkout", "--", "src");

    // jurnal bukan JSON
    tulisJurnal("{bukan json");
    p = await jalankan(repo, ["--pulihkan"]);
    expect(p.code, p.out).toBe(2);
    expect(p.out).toMatch(/rusak/);
    expect(berkasJurnal(repo)).toEqual(["M01.json"]);

    // jurnal tidak utuh: isi asli tidak cocok dengan sidik jarinya
    tulisJurnal(JSON.stringify({ skema: 2, berkas: "src/modules/x/a.ts", sha256Asli: sha("lain"), sha256Mutan: sha("x"), isiBase64: Buffer.from("beda").toString("base64") }));
    p = await jalankan(repo, ["--pulihkan"]);
    expect(p.code, p.out).toBe(2);
    expect(p.out).toMatch(/tidak utuh/);
    expect(bacaSumber(repo)).toBe(SUMBER_ASLI);

    // jurnal menunjuk berkas di luar src/ (jurnal yang utuh sekalipun tidak boleh dipakai menulis ke luar src/)
    const asli = Buffer.from("isi");
    tulisJurnal(JSON.stringify({ skema: 2, berkas: "package.json", sha256Asli: sha(asli), sha256Mutan: sha("m"), isiBase64: asli.toString("base64") }));
    p = await jalankan(repo, ["--pulihkan"]);
    expect(p.code, p.out).toBe(2);
    expect(p.out).toMatch(/di luar src\//);
    expect(existsSync(path.join(repo.dir, "package.json"))).toBe(false);
    hapusJurnal();

    // kunci milik proses yang masih hidup (di sini: proses tes ini): --pulihkan dan eksekusi biasa sama-sama menolak
    mkdirSync(repo.dasarJurnal, { recursive: true });
    writeFileSync(repo.kunci, String(process.pid));
    p = await jalankan(repo, ["--pulihkan"]);
    expect(p.code, p.out).toBe(2);
    expect(p.out).toMatch(/sedang berjalan/);
    expect(readFileSync(repo.kunci, "utf8")).toBe(String(process.pid)); // kunci orang lain tidak dihapus
    resetCatatan(repo);
    const biasa = await jalankan(repo, argsRun(repo), ["lulus"]);
    expect(biasa.code, biasa.out).toBe(2);
    expect(biasa.out).toMatch(/sedang berjalan/);
    expect(bacaCatatan(repo)).toEqual([]);
    expect(bacaSumber(repo)).toBe(SUMBER_ASLI);
  }, MAKS);

  it("penolakan dini: tests/ atau src/ kotor ditolak tanpa --force (R-10); dengan --force pohon kotor dicatat jujur di JSON; definisi rusak tidak menyentuh apa pun", async () => {
    const repo = buatRepoUji();
    const berkasTes = path.join(repo.dir, "tests/unit/x.test.ts");

    // tests/ punya perubahan belum di-commit
    writeFileSync(berkasTes, `${readFileSync(berkasTes, "utf8")}// disunting setelah commit\n`);
    let r = await jalankan(repo, argsRun(repo), ["lulus"]);
    expect(r.code, r.out).toBe(2);
    expect(r.out).toMatch(/tests\/ memiliki perubahan belum di-commit/);
    expect(bacaCatatan(repo)).toEqual([]);

    // --force: jalan, tetapi JSON mencatat pohon tidak bersih + sidik jari berkas tes YANG DIJALANKAN (versi yang sudah disunting)
    r = await jalankan(repo, argsRun(repo, "--force"), ["lulus", "gagal", "lulus"]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toMatch(/--force dengan tests\/ yang sudah berubah/);
    const h = bacaHasil(repo);
    expect(h.pohonBersih).toBe(false);
    expect(h.pohonPerubahan.some((l) => l.includes("tests/unit/x.test.ts"))).toBe(true);
    expect(h.berkasTes["tests/unit/x.test.ts"]).toBe(sha(readFileSync(berkasTes)));
    expect(h.srcBersihAwal).toBe(true);
    commitDi(repo, "sunting tes");

    // src/ kotor
    writeFileSync(repo.sumber, `${SUMBER_ASLI}// kotor\n`);
    resetCatatan(repo);
    r = await jalankan(repo, argsRun(repo), ["lulus"]);
    expect(r.code, r.out).toBe(2);
    expect(r.out).toMatch(/src\/ memiliki perubahan belum di-commit/);
    expect(bacaCatatan(repo)).toEqual([]);
    gitDi(repo, "checkout", "--", "src");

    // definisi rusak (anchor tidak ada): tidak ada yang dijalankan, src/ tidak disentuh
    const rusak = JSON.parse(readFileSync(path.join(repo.dir, "definisi.json"), "utf8")) as Record<string, unknown>[];
    writeFileSync(path.join(repo.dir, "rusak.json"), JSON.stringify([{ ...rusak[0], find: "ANCHOR-YANG-TIDAK-ADA" }]));
    r = await jalankan(repo, ["--definisi", "rusak.json", "--only", "M01"], ["lulus"]);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toMatch(/muncul 0x/);
    expect(bacaCatatan(repo)).toEqual([]);
    pastikanSrcAsli(repo);
  }, MAKS);
});
