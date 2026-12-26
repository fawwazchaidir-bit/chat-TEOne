#!/usr/bin/env node
/**
 * VITEST PALSU untuk tes perilaku `scripts/mutasi/run.mjs` (tests/unit/tahap5-mutan-perilaku.test.ts). BUKAN Vitest dan TIDAK menjalankan tes apa pun:
 * ia hanya meniru antarmuka yang dipakai `run.mjs` (argumen `run <berkas…> --reporter=json --outputFile=<jalur>`, berkas laporan JSON bergaya Vitest, kode keluar)
 * dengan perilaku yang dapat dikendalikan, tanpa database. Dipasang lewat MUTASI_VITEST_CMD pada repo git SEMENTARA — tidak pernah menyentuh src/ repository ini.
 *
 * Variabel lingkungan (diisi oleh tes):
 *   FAKE_SKENARIO  larik JSON mode per pemanggilan (indeks = urutan pemanggilan; elemen terakhir berulang), mis. ["lulus","gagal","lulus"]
 *   FAKE_CATATAN   jalur berkas JSONL; satu baris per pemanggilan: { urutan, mode, pid, berkasTes, termutasi, sumberTerbaca }
 *   FAKE_SUMBER    jalur berkas sumber yang dimutasi; `termutasi` = isinya memuat FAKE_TANDA saat Vitest palsu dipanggil
 *   FAKE_TANDA     teks penanda yang hanya ada pada versi mutan
 * Mode: lulus · gagal · gagal-infra · dilewati · sebagian-dilewati · tanpa-laporan · tidur (menggantung) · berisik (menggantung sambil terus menulis ke
 *       stdout/stderr) · rusak-berkas (mengganti berkas sumber dengan DIREKTORI lalu lulus: penulisan ulang oleh run.mjs pasti gagal, EISDIR) ·
 *       mati-induk (membunuh run.mjs dengan SIGKILL, meniru listrik padam/OOM).
 * Pengaman: proses menggantung berhenti sendiri setelah 60 dtk agar tidak menjadi yatim abadi bila tes gagal di tengah jalan.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const keluar = args.find((a) => a.startsWith("--outputFile="))?.slice("--outputFile=".length);
const berkasTes = args.filter((a) => a !== "run" && !a.startsWith("--"));
const catatan = process.env.FAKE_CATATAN;
const sumber = process.env.FAKE_SUMBER;
const tanda = process.env.FAKE_TANDA ?? "MUTAN-TERPASANG";
const skenario = JSON.parse(process.env.FAKE_SKENARIO ?? '["lulus"]');

// Penulisan ke pipa yang sudah ditutup induk (EPIPE) tidak boleh mematikan proses ini: tes "yatim" harus membuktikan bahwa run.mjs-lah yang membunuhnya.
process.stdout.on("error", () => {});
process.stderr.on("error", () => {});

let urutan = 0;
if (catatan && existsSync(catatan)) urutan = readFileSync(catatan, "utf8").split("\n").filter(Boolean).length;
const mode = skenario[Math.min(urutan, skenario.length - 1)];
let isi = null;
try { isi = readFileSync(sumber, "utf8"); } catch { isi = null; }
if (catatan) appendFileSync(catatan, `${JSON.stringify({ urutan, mode, pid: process.pid, berkasTes, termutasi: isi !== null && isi.includes(tanda), sumberTerbaca: isi !== null })}\n`);

const asersi = (title, status, failureMessages = []) => ({ ancestorTitles: ["@tahap-5 palsu"], title, status, failureMessages });

function laporan(asersiPertama, pesanBerkas = "") {
  const daftar = berkasTes.length ? berkasTes : ["tests/unit/palsu.test.ts"];
  const testResults = daftar.map((t, i) => {
    const a = i === 0 ? asersiPertama : [asersi("ok", "passed")];
    const gagal = a.some((x) => x.status === "failed");
    return { name: path.resolve(t), status: gagal ? "failed" : "passed", message: gagal ? pesanBerkas : "", assertionResults: a };
  });
  const semua = testResults.flatMap((f) => f.assertionResults);
  const n = (s) => semua.filter((x) => x.status === s).length;
  return {
    numTotalTests: semua.length,
    numPassedTests: n("passed"),
    numFailedTests: n("failed"),
    numPendingTests: n("skipped") + n("pending"),
    numTodoTests: n("todo"),
    numFailedTestSuites: testResults.filter((f) => f.status === "failed").length,
    success: n("failed") === 0,
    testResults,
  };
}

function selesai(lap, kode) {
  if (keluar && lap) {
    mkdirSync(path.dirname(keluar), { recursive: true });
    writeFileSync(keluar, JSON.stringify(lap));
  }
  process.exit(kode);
}

const menggantung = () => setTimeout(() => process.exit(3), 60_000); // pengaman; juga menjaga loop peristiwa tetap hidup

switch (mode) {
  case "lulus":
    selesai(laporan([asersi("t1", "passed"), asersi("t2", "passed")]), 0);
    break;
  case "gagal":
    selesai(laporan([asersi("t1", "failed", ["AssertionError: expected 1 to be 2"]), asersi("t2", "passed")], "AssertionError: expected 1 to be 2"), 1);
    break;
  case "gagal-infra":
    selesai(laporan([asersi("t1", "failed", ["Error: connect ECONNREFUSED 127.0.0.1:1"]), asersi("t2", "passed")]), 1);
    break;
  case "dilewati":
    selesai(laporan([asersi("t1", "skipped"), asersi("t2", "skipped")]), 0);
    break;
  case "sebagian-dilewati":
    selesai(laporan([asersi("t1", "passed"), asersi("t2", "todo")]), 0);
    break;
  case "tanpa-laporan":
    process.exit(1);
    break;
  case "tidur":
    menggantung();
    break;
  case "berisik":
    menggantung();
    setInterval(() => {
      process.stdout.write("keluaran-palsu-stdout\n");
      process.stderr.write("keluaran-palsu-stderr\n");
    }, 20);
    break;
  case "rusak-berkas":
    rmSync(sumber, { force: true });
    mkdirSync(sumber); // berkas sumber kini DIREKTORI: writeFileSync(berkas) oleh run.mjs akan gagal (EISDIR) pada pemulihan
    selesai(laporan([asersi("t1", "passed"), asersi("t2", "passed")]), 0);
    break;
  case "mati-induk":
    process.kill(process.ppid, "SIGKILL");
    setTimeout(() => process.exit(0), 300);
    break;
  default:
    process.stderr.write(`mode tidak dikenal: ${mode}\n`);
    process.exit(4);
}
