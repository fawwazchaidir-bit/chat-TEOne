/**
 * Pembantu tes perilaku `scripts/mutasi/run.mjs` (G5-07; tests/unit/tahap5-mutan-perilaku.test.ts): membuat repo git SEMENTARA berisi `src/` kecil + definisi mutan uji,
 * lalu menjalankan `run.mjs` terhadapnya dengan Vitest PALSU (tests/fixtures/mutasi/vitest-palsu.mjs). Tanpa database; tidak menyentuh `src/` repository ini.
 * Tidak memakai API vitest agar dapat dipakai juga dari skrip biasa.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const RUN_MJS = path.join(ROOT, "scripts/mutasi/run.mjs");
export const VITEST_PALSU = path.join(ROOT, "tests/fixtures/mutasi/vitest-palsu.mjs");
export const TANDA_MUTAN = "MUTAN-TERPASANG";
export const SUMBER_ASLI = ["export function f(x: number): number {", "  if (x < 100) return 1;", "  return 2;", "}", ""].join("\n");
export const SUMBER_MUTAN = SUMBER_ASLI.replace("x < 100", `x < 100000 /* ${TANDA_MUTAN} */`);
const TES_ISI = "// @tahap-5 berkas tes contoh untuk repo uji sementara (tidak pernah dijalankan: Vitest palsu)\n";

const DEFINISI = [
  {
    id: "M01",
    berkas: "src/modules/x/a.ts",
    lampiranA: "-",
    deskripsi: "Batas diperlebar (mutan uji untuk run.mjs).",
    find: "x < 100",
    replace: `x < 100000 /* ${TANDA_MUTAN} */`,
    tesTerkait: ["tests/unit/x.test.ts"],
    hasilAudit: "-",
    catatan: "Definisi uji; tidak terkait kode produksi.",
  },
];

export type RepoUji = {
  dir: string;
  /** Jalur absolut berkas sumber yang dimutasi. */
  sumber: string;
  gitDir: string;
  /** Direktori dasar jurnal+kunci (di dalam .git). */
  dasarJurnal: string;
  /** Direktori jurnal set tahap5. */
  jurnalDir: string;
  kunci: string;
  catatan: string;
  definisi: string;
  hasil: string;
};

const git = (dir: string, ...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
export const gitDi = (repo: RepoUji, ...args: string[]) => git(repo.dir, ...args);
export const commitDi = (repo: RepoUji, pesan: string) => {
  git(repo.dir, "add", "-A");
  git(repo.dir, "-c", "user.email=uji@example.invalid", "-c", "user.name=Uji", "-c", "commit.gpgsign=false", "commit", "-q", "-m", pesan);
};

const dibuat: RepoUji[] = [];

/** Membuat repo uji. `typescript: true` menautkan node_modules repository ini agar pemeriksaan sintaks (paket typescript) aktif. */
export function buatRepoUji(opsi: { typescript?: boolean } = {}): RepoUji {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mutasi-uji-"));
  mkdirSync(path.join(dir, "src/modules/x"), { recursive: true });
  mkdirSync(path.join(dir, "tests/unit"), { recursive: true });
  writeFileSync(path.join(dir, "src/modules/x/a.ts"), SUMBER_ASLI);
  writeFileSync(path.join(dir, "tests/unit/x.test.ts"), TES_ISI);
  writeFileSync(path.join(dir, "definisi.json"), `${JSON.stringify(DEFINISI, null, 2)}\n`);
  writeFileSync(path.join(dir, ".gitignore"), ".test-results/\nnode_modules/\n");
  if (opsi.typescript) symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"), "dir");
  git(dir, "init", "-q");
  const repo: RepoUji = {
    dir,
    sumber: path.join(dir, "src/modules/x/a.ts"),
    gitDir: path.join(dir, ".git"),
    dasarJurnal: path.join(dir, ".git", "mutasi-jurnal"),
    jurnalDir: path.join(dir, ".git", "mutasi-jurnal", "tahap5"),
    kunci: path.join(dir, ".git", "mutasi-jurnal", ".kunci"),
    catatan: path.join(dir, ".git", "vitest-palsu.jsonl"),
    definisi: "definisi.json",
    hasil: path.join(dir, ".test-results", "mutasi-tahap5.json"),
  };
  commitDi(repo, "awal");
  dibuat.push(repo);
  return repo;
}

export type HasilJalan = { code: number | null; signal: NodeJS.Signals | null; out: string };
export type Proses = { anak: ChildProcess; selesai: Promise<HasilJalan>; keluaran: () => string };

/** Argumen dasar eksekusi nyata terhadap repo uji (berkas definisi uji; hanya M01). */
export const argsRun = (repo: RepoUji, ...tambahan: string[]) => ["--definisi", repo.definisi, "--only", "M01", ...tambahan];

function envUji(repo: RepoUji, skenario: string[], tambahan: Record<string, string>): NodeJS.ProcessEnv {
  const dasar = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("VITEST") && !k.startsWith("MUTASI_") && !k.startsWith("FAKE_"))) as NodeJS.ProcessEnv;
  return {
    ...dasar,
    MUTASI_ROOT: repo.dir,
    MUTASI_VITEST_CMD: VITEST_PALSU,
    FAKE_CATATAN: repo.catatan,
    FAKE_SUMBER: repo.sumber,
    FAKE_TANDA: TANDA_MUTAN,
    FAKE_SKENARIO: JSON.stringify(skenario),
    ...tambahan,
  };
}

/** Memulai run.mjs (cwd = repo uji) tanpa menunggu; untuk tes yang mengirim sinyal / menutup pipa. */
export function mulai(repo: RepoUji, args: string[], skenario: string[] = ["lulus"], tambahan: Record<string, string> = {}): Proses {
  const anak = spawn(process.execPath, [RUN_MJS, ...args], { cwd: repo.dir, env: envUji(repo, skenario, tambahan), stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  anak.stdout?.on("data", (d: Buffer) => { out += d.toString("utf8"); });
  anak.stderr?.on("data", (d: Buffer) => { out += d.toString("utf8"); });
  const selesai = new Promise<HasilJalan>((resolve) => {
    anak.on("close", (code, signal) => resolve({ code, signal, out }));
    anak.on("error", (e) => resolve({ code: null, signal: null, out: `${out}\n[spawn gagal] ${e.message}` }));
  });
  return { anak, selesai, keluaran: () => out };
}

export const jalankan = (repo: RepoUji, args: string[], skenario: string[] = ["lulus"], tambahan: Record<string, string> = {}) => mulai(repo, args, skenario, tambahan).selesai;

export type CatatanVitest = { urutan: number; mode: string; pid: number; berkasTes: string[]; termutasi: boolean; sumberTerbaca: boolean };
export function bacaCatatan(repo: RepoUji): CatatanVitest[] {
  if (!existsSync(repo.catatan)) return [];
  return readFileSync(repo.catatan, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as CatatanVitest);
}
export const resetCatatan = (repo: RepoUji) => rmSync(repo.catatan, { force: true });

export type HasilMutanJson = {
  id: string;
  status: string;
  alasan: string;
  pesan: string;
  exitCode: number | null;
  tesDijalankan: string[];
  konfirmasiAsli: null | { status: string; alasan: string; tesDijalankan: string[] };
};
export type LaporanJson = {
  status: string;
  commit: string;
  srcBersihAwal: boolean;
  pohonBersih: boolean;
  pohonPerubahan: string[];
  definisi: { berkas: string; sha256: string };
  berkasTes: Record<string, string | null>;
  penggantian: null | { root: boolean; vitest: boolean; definisi: string | null };
  vitest: string;
  baseline: null | { status?: string; dilewati?: boolean; alasan?: string };
  srcKembaliSepertiAwal?: boolean;
  ringkasan: { total: number; tertangkap: number; lolos: number; tidakValid: number };
  hasil: HasilMutanJson[];
};
export const bacaHasil = (repo: RepoUji) => JSON.parse(readFileSync(repo.hasil, "utf8")) as LaporanJson;
export const bacaSumber = (repo: RepoUji) => readFileSync(repo.sumber, "utf8");
export const berkasJurnal = (repo: RepoUji): string[] => {
  if (!existsSync(repo.jurnalDir)) return [];
  return readdirSync(repo.jurnalDir).filter((f) => f.endsWith(".json")).sort();
};

/** Hidup = proses ada dan BUKAN zombie (zombie yatim bisa bertahan lama bila PID 1 di wadah tidak memanennya). */
export function hidup(pid: number): boolean {
  try { process.kill(pid, 0); } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const keadaan = stat.slice(stat.lastIndexOf(")") + 2, stat.lastIndexOf(")") + 3);
    return keadaan !== "Z" && keadaan !== "X";
  } catch {
    return true;
  }
}

const adaProc = existsSync("/proc/self/stat");
/** Proses ini hidup DAN masih Vitest palsu kita (bukan proses lain yang kebetulan memakai ulang PID yang sama). Tanpa /proc (bukan Linux): sama dengan `hidup`. */
export function hidupPalsu(pid: number): boolean {
  if (!hidup(pid)) return false;
  if (!adaProc) return true;
  try { return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("vitest-palsu.mjs"); } catch { return false; }
}

export async function tunggu(kondisi: () => boolean, batasMs: number, pesan: string, langkahMs = 25): Promise<void> {
  const akhir = Date.now() + batasMs;
  while (Date.now() < akhir) {
    if (kondisi()) return;
    await new Promise((r) => setTimeout(r, langkahMs));
  }
  throw new Error(`Batas waktu menunggu: ${pesan}`);
}

/** Membersihkan semua repo uji yang dibuat: mematikan proses Vitest palsu yang masih tercatat, lalu menghapus direktori. */
export function bersihkanSemuaRepoUji(): void {
  for (const repo of dibuat.splice(0)) {
    for (const c of bacaCatatan(repo)) {
      if (!hidupPalsu(c.pid)) continue; // jangan membunuh proses lain yang kebetulan memakai ulang PID
      try { process.kill(c.pid, "SIGKILL"); } catch { /* sudah mati */ }
    }
    rmSync(repo.dir, { recursive: true, force: true });
  }
}
