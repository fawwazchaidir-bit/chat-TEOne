#!/usr/bin/env node
/**
 * Penjalan uji mutasi (G5-07, audit Gate 5). Mengubah SATU berkas `src/` sementara sesuai definisi mutan, menjalankan tes terkait lewat Vitest,
 * mencatat TERTANGKAP / LOLOS / TIDAK VALID, lalu mengembalikan berkas itu. Bukti yang dihasilkan berstatus SIMULASI (database uji nyata; tanpa Meta).
 *
 * Pemakaian (dari akar repository):
 *   node scripts/mutasi/run.mjs --list                      daftar mutan + lokasi anchor saat ini
 *   node scripts/mutasi/run.mjs --check                     hanya verifikasi anchor/sintaks/tes (tanpa Vitest, tanpa mengubah src/); exit 1 bila ada yang rusak
 *   node scripts/mutasi/run.mjs --only M01,M05a             jalankan sebagian mutan
 *   node scripts/mutasi/run.mjs                             jalankan semua mutan set bawaan (tahap5)
 *   node scripts/mutasi/run.mjs --pulihkan                  pulihkan src/ dari jurnal bila eksekusi sebelumnya dimatikan paksa (SIGKILL/listrik padam)
 * Opsi: --set <nama> (bawaan tahap5) · --out <berkas> (bawaan .test-results/mutasi-tahap5.json) · --luas (jalankan SEMUA berkas tes bertag, seperti auditor)
 *       --batas <detik> (batas waktu per eksekusi Vitest, bawaan 900) · --lewati-baseline · --force · --bersuara (tampilkan keluaran Vitest)
 *       --definisi <berkas> (berkas definisi pengganti; untuk uji skrip ini sendiri) · --help
 * Variabel lingkungan KHUSUS UJI SKRIP INI SENDIRI (bukan untuk eksekusi nyata; dicatat di JSON hasil bila dipakai):
 *       MUTASI_ROOT = akar repository pengganti · MUTASI_VITEST_CMD = berkas skrip Node pengganti vitest.mjs (dipanggil dengan argumen yang sama)
 *
 * Kode keluar: 0 = semua mutan yang dijalankan TERTANGKAP (atau --check/--list/--pulihkan sukses) · 1 = ada mutan LOLOS/TIDAK VALID atau anchor rusak · 2 = galat penggunaan/prasyarat
 *              atau pemulihan GAGAL (src/ mungkin masih termutasi; ikuti pesan di layar).
 *
 * PERINGATAN: (1) JANGAN menyunting src/ selama skrip berjalan — berkas yang sedang dimutasi ditulis ulang apa adanya pada akhir tiap mutan.
 * (2) Hanya SATU Vitest pada satu waktu: database uji `teone_test` dibagi dan dibuat ulang oleh `tests/global-setup.ts` di setiap eksekusi.
 * (3) Skrip tidak memakai `git checkout -- src` (agar perubahan lain tidak terhapus); pemulihan = menulis kembali byte asli yang disimpan di memori + jurnal.
 * (4) Jurnal dan kunci disimpan di DALAM direktori git (`<git-dir>/mutasi-jurnal/`), bukan di `.test-results/` (yang dihapus `scripts/verify-all.sh`).
 *     Jurnal BUKAN jaminan mutlak: bila jurnal hilang, satu-satunya pemeriksaan yang andal adalah `git diff -- src`.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SETS, berkasBertag, klasifikasi, lokasiDefinisi, muatDefinisi, periksaDefinisi, periksaSintaks, ringkasHasilVitest, terapkanMutan } from "./lib.mjs";

const rootAsal = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const root = process.env.MUTASI_ROOT ? path.resolve(process.env.MUTASI_ROOT) : rootAsal;
const vitestPengganti = process.env.MUTASI_VITEST_CMD ? path.resolve(process.env.MUTASI_VITEST_CMD) : null;
const require = createRequire(import.meta.url);

class GalatPenggunaan extends Error {}

const BANTUAN = `Uji mutasi TE One (G5-07). Pemakaian: node scripts/mutasi/run.mjs [opsi]
  --set <nama>        set mutan (bawaan: tahap5; tersedia: ${Object.keys(SETS).join(", ")})
  --only <id,id,...>  hanya mutan ini (contoh: M01,M05a)
  --list              daftar mutan + lokasi anchor saat ini, lalu keluar
  --check             verifikasi anchor (tepat 1x), replace ≠ find, sintaks hasil mutasi, dan berkas tes; tanpa Vitest; exit 1 bila ada yang rusak
  --out <berkas>      berkas hasil JSON (bawaan: .test-results/mutasi-<set>.json)
  --luas              jalankan SEMUA berkas tes bertag set (protokol auditor), bukan hanya tesTerkait
  --batas <detik>     batas waktu per eksekusi Vitest (bawaan 900; 30..7200)
  --lewati-baseline   jangan menjalankan Vitest atas kode asli lebih dulu (tidak disarankan)
  --force             tetap jalan walau ada perubahan belum di-commit di src/ atau tests/ (tidak disarankan; hasil dapat tidak berlaku untuk commit HEAD).
                      Dengan --pulihkan: timpa berkas dengan byte asli dari jurnal walau isinya bukan versi mutan
  --bersuara          tampilkan keluaran Vitest di layar (tetap disimpan di log)
  --pulihkan          kembalikan src/ dari jurnal eksekusi yang dimatikan paksa (hanya bila isi berkas masih versi mutan menurut jurnal)
  --definisi <berkas> pakai berkas definisi ini (bukan bawaan set); untuk uji skrip ini sendiri, dicatat di JSON hasil
  --help              bantuan ini`;

function parseArgs(argv) {
  const o = { set: "tahap5", only: [], out: null, definisi: null, check: false, list: false, force: false, luas: false, lewatiBaseline: false, batas: 900, bersuara: false, pulihkan: false, help: false };
  const butuhNilai = new Set(["--set", "--only", "--out", "--batas", "--definisi"]);
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let nilai = null;
    const eq = a.indexOf("=");
    if (a.startsWith("--") && eq !== -1) { nilai = a.slice(eq + 1); a = a.slice(0, eq); }
    if (butuhNilai.has(a) && nilai === null) {
      nilai = argv[++i];
      if (nilai === undefined || nilai.startsWith("--")) throw new GalatPenggunaan(`${a} membutuhkan nilai.`);
    }
    switch (a) {
      case "--set": o.set = nilai; break;
      case "--only": o.only.push(...nilai.split(",").map((x) => x.trim()).filter(Boolean)); break;
      case "--out": o.out = nilai; break;
      case "--definisi": o.definisi = nilai; break;
      case "--batas": o.batas = Number(nilai); break;
      case "--check": o.check = true; break;
      case "--list": o.list = true; break;
      case "--force": o.force = true; break;
      case "--luas": o.luas = true; break;
      case "--lewati-baseline": o.lewatiBaseline = true; break;
      case "--bersuara": o.bersuara = true; break;
      case "--pulihkan": o.pulihkan = true; break;
      case "--help": case "-h": o.help = true; break;
      default: throw new GalatPenggunaan(`Opsi tidak dikenal: ${argv[i]}\n\n${BANTUAN}`);
    }
  }
  // Batas minimum 30 dtk pada eksekusi nyata; hanya bila Vitest diganti (uji skrip ini sendiri) boleh sependek 1 dtk agar tes batas waktu cepat.
  const batasMin = vitestPengganti ? 1 : 30;
  if (!Number.isInteger(o.batas) || o.batas < batasMin || o.batas > 7200) throw new GalatPenggunaan(`--batas harus bilangan bulat ${batasMin}..7200 (detik).`);
  if (!/^[a-z0-9-]+$/.test(o.set)) throw new GalatPenggunaan("--set hanya boleh huruf kecil, angka, atau tanda hubung.");
  return o;
}

// ───────────── Pembantu ─────────────
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
const pad = (s, n) => String(s).padEnd(n);
const mmss = (ms) => { const d = Math.round(ms / 1000); return `${String(Math.floor(d / 60)).padStart(2, "0")}:${String(d % 60).padStart(2, "0")}`; };
const rel = (p) => path.relative(root, p).split(path.sep).join("/");
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
/** Keluaran galat yang tidak boleh melempar (stderr bisa sudah tertutup, mis. dipipa ke `head`) — dipakai di penangan darurat. */
const cetakGalat = (...a) => { try { console.error(...a); } catch { /* stderr tertutup */ } };

function pilihMutan(semua, only) {
  if (only.length === 0) return semua;
  const peta = new Map(semua.map((m) => [String(m.id).toLowerCase(), m]));
  const hasil = [];
  for (const id of only) {
    const m = peta.get(id.toLowerCase());
    if (!m) throw new GalatPenggunaan(`Id mutan tidak dikenal: ${id}. Yang ada: ${semua.map((x) => x.id).join(", ")}.`);
    if (!hasil.includes(m)) hasil.push(m);
  }
  return hasil;
}

const namaTes = (m) => m.tesTerkait.map((t) => path.basename(t).replace(/\.test\.ts$/, "")).join("+");

// ───────────── --list / --check ─────────────
function cetakDaftar(mutan, hasil) {
  const lebarAudit = Math.max(11, ...mutan.map((m) => String(m.hasilAudit ?? "-").length));
  console.log(`${pad("ID", 6)} ${pad("Berkas:baris (saat ini)", 56)} ${pad("Lampiran A", 38)} ${pad("Hasil audit", lebarAudit)} Tes terkait`);
  mutan.forEach((m, i) => {
    const b = hasil.baris[i];
    console.log(`${pad(m.id, 6)} ${pad(`${m.berkas}:${b?.baris ?? "?"}`, 56)} ${pad(m.lampiranA ?? "-", 38)} ${pad(m.hasilAudit ?? "-", lebarAudit)} ${namaTes(m)}`);
    console.log(`       ${m.deskripsi}`);
  });
}

function jalankanCheck(mutan, set) {
  const hasil = periksaDefinisi(root, mutan, { tag: SETS[set].tag, sintaks: true });
  console.log(`${pad("ID", 6)} ${pad("Berkas:baris", 56)} ${pad("Anchor", 8)} ${pad("Sintaks", 9)} Tes terkait`);
  mutan.forEach((m, i) => {
    const b = hasil.baris[i];
    console.log(`${pad(m.id, 6)} ${pad(`${m.berkas}:${b.baris ?? "?"}`, 56)} ${pad(`${b.kemunculan ?? "?"}x`, 8)} ${pad(b.sintaks ?? "-", 9)} ${namaTes(m)}`);
  });
  const nomor = new Set(mutan.map((m) => String(m.id).replace(/[a-z]$/, "")));
  if (hasil.galat.length) {
    console.error(`\nCHECK GAGAL — ${hasil.galat.length} masalah:`);
    for (const g of hasil.galat) console.error(`  - ${g}`);
    return 1;
  }
  console.log(`\nCHECK LULUS — ${mutan.length} entri (${nomor.size} nomor mutan): setiap anchor muncul tepat 1x, replace ≠ find, sintaks hasil mutasi valid, berkas tes ada. Tidak ada tes yang dijalankan.`);
  return 0;
}

// ───────────── Pemulihan ─────────────
let sedangDimutasi = null; // { abs, berkas, asli: Buffer, jurnal: string } — tetap terisi bila pemulihan GAGAL (agar dicoba lagi dan jurnal dipertahankan)
let gagalPulih = "";
let peringatanPulihDicetak = false;
let anakAktif = null;
let kunciDipegang = null;

/**
 * Menulis kembali byte asli berkas yang sedang dimutasi, memverifikasi isinya identik (dibaca ulang), dan BARU SESUDAH ITU menghapus jurnal.
 * Bila penulisan/verifikasi gagal, jurnal DIPERTAHANKAN dan `sedangDimutasi` tetap terisi (pemanggil lain, mis. penangan exit, mencoba lagi).
 * @returns {boolean} true bila src/ sudah kembali seperti asli.
 */
function pulihkan() {
  const s = sedangDimutasi;
  if (!s) return true;
  try {
    writeFileSync(s.abs, s.asli);
    if (Buffer.compare(readFileSync(s.abs), s.asli) !== 0) throw new Error("isi berkas setelah ditulis ulang tidak identik dengan aslinya");
  } catch (e) {
    gagalPulih = `${e?.code ? `${e.code}: ` : ""}${e?.message ?? e}`;
    return false;
  }
  sedangDimutasi = null;
  gagalPulih = "";
  try { rmSync(s.jurnal, { force: true }); } catch (e) { cetakGalat(`PERINGATAN: jurnal ${s.jurnal} tidak dapat dihapus (${e?.message ?? e}); berkas ${s.berkas} sudah kembali asli — hapus jurnal itu secara manual atau jalankan --pulihkan.`); }
  return true;
}
/** Dipanggil di jalur keluar: bila src/ masih termutasi, cetak instruksi pemulihan SEKALI dan paksa kode keluar 2. */
function peringatBilaMasihTermutasi() {
  const s = sedangDimutasi;
  if (!s) return;
  process.exitCode = 2;
  if (peringatanPulihDicetak) return;
  peringatanPulihDicetak = true;
  cetakGalat(`\nPEMULIHAN GAGAL: ${s.berkas} MASIH TERMUTASI (${gagalPulih}).\nJurnal dipertahankan: ${s.jurnal}\nJalankan segera: node scripts/mutasi/run.mjs --pulihkan   lalu pastikan git diff -- src kosong.`);
}
function lepasKunci() {
  if (kunciDipegang) { try { rmSync(kunciDipegang, { force: true }); } catch { /* sudah hilang */ } kunciDipegang = null; }
}
function bunuhAnak(sinyal) {
  if (anakAktif?.pid) { try { process.kill(-anakAktif.pid, sinyal); } catch { /* sudah selesai */ } }
}
/** Urutan darurat yang sama di SEMUA jalur keluar: hentikan Vitest dulu (jangan yatim), baru pulihkan src/, lalu lepas kunci. */
function bersihkanDarurat() {
  bunuhAnak("SIGKILL");
  pulihkan();
  lepasKunci();
}
function pasangPenangan() {
  process.on("exit", () => { bersihkanDarurat(); peringatBilaMasihTermutasi(); });
  for (const [sinyal, kode] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) {
    process.on(sinyal, () => {
      cetakGalat(`\nDiterima ${sinyal}: menghentikan Vitest dan memulihkan src/ ...`);
      bersihkanDarurat();
      peringatBilaMasihTermutasi();
      process.exit(kode);
    });
  }
  process.on("uncaughtException", (e) => { bersihkanDarurat(); cetakGalat("Galat tak tertangani:", e); peringatBilaMasihTermutasi(); process.exit(2); });
  process.on("unhandledRejection", (e) => { bersihkanDarurat(); cetakGalat("Penolakan tak tertangani:", e); peringatBilaMasihTermutasi(); process.exit(2); });
}

/** Direktori dasar jurnal+kunci: di dalam direktori git (per worktree), BUKAN di `.test-results/` yang dihapus `scripts/verify-all.sh`. */
function dirJurnalDasar() {
  let gd;
  try { gd = git("rev-parse", "--absolute-git-dir").trim(); } catch { throw new GalatPenggunaan("Bukan repository git (atau git tidak ada): jurnal pemulihan dan verifikasi src/ memerlukan git."); }
  return path.join(gd, "mutasi-jurnal");
}
/** Semua jurnal yang tersisa: [{ set, nama, abs }]. Jurnal disimpan per set di `<dasar>/<set>/<id>.json`. */
function daftarJurnal(dasar) {
  if (!existsSync(dasar)) return [];
  const hasil = [];
  for (const d of readdirSync(dasar, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    for (const f of readdirSync(path.join(dasar, d.name)).filter((x) => x.endsWith(".json")).sort()) hasil.push({ set: d.name, nama: `${d.name}/${f}`, abs: path.join(dasar, d.name, f) });
  }
  return hasil;
}
/** Menulis berkas dan memaksa ke disk (fsync berkas dan direktori) — jurnal harus selamat dari mati listrik SEBELUM src/ dimutasi. */
function tulisDurabel(p, data) {
  const fd = openSync(p, "w");
  try { writeFileSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
  try {
    const dfd = openSync(path.dirname(p), "r");
    try { fsyncSync(dfd); } finally { closeSync(dfd); }
  } catch { /* fsync direktori tidak didukung pada sistem berkas ini */ }
}

function ambilKunci(dir) {
  mkdirSync(dir, { recursive: true });
  const p = path.join(dir, ".kunci");
  for (let i = 0; i < 3; i++) {
    try {
      const fd = openSync(p, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      kunciDipegang = p;
      return;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let teks;
      let umurMs;
      try { teks = readFileSync(p, "utf8"); umurMs = Date.now() - statSync(p).mtimeMs; } catch { continue; } // kunci hilang di antara dua pemeriksaan: coba lagi
      const pid = Number.parseInt(teks, 10);
      if (!Number.isInteger(pid) || pid <= 0) {
        // Kunci kosong/rusak: mungkin proses lain baru saja membuatnya dan belum menulis PID.
        if (umurMs < 10_000) throw new GalatPenggunaan("Kunci eksekusi sedang dibuat proses lain; coba lagi sebentar.");
        rmSync(p, { force: true });
        continue;
      }
      let hidup = false;
      try { process.kill(pid, 0); hidup = true; } catch (er) { hidup = er.code === "EPERM"; }
      if (hidup) throw new GalatPenggunaan(`Skrip mutasi lain sedang berjalan (PID ${pid}). Hanya satu eksekusi pada satu waktu (DB uji dibagi).`);
      rmSync(p, { force: true }); // kunci basi
    }
  }
  throw new GalatPenggunaan("Gagal mengambil kunci eksekusi.");
}

/**
 * `--pulihkan` tanpa jurnal: jurnal bisa hilang (dihapus tangan, `git clean`, salin ulang repo), jadi JANGAN menyatakan src/ bersih — periksa git.
 * @returns {number} kode keluar
 */
function periksaTanpaJurnal() {
  console.log("Tidak ada jurnal pemulihan. Ini BUKAN jaminan bahwa src/ bersih (jurnal dapat hilang) — memeriksa git diff -- src ...");
  try {
    git("diff", "--quiet", "--", "src");
    console.log("git diff --quiet -- src: bersih (tidak ada perubahan belum di-commit pada src/).");
    return 0;
  } catch (e) {
    if (e?.status !== 1) throw new GalatPenggunaan(`git diff -- src gagal: ${e?.message ?? e}`);
  }
  cetakGalat("\nPERINGATAN KERAS: tidak ada jurnal, TETAPI git diff -- src TIDAK kosong. Bisa jadi sisa mutan dari eksekusi yang dimatikan paksa (jurnal hilang)");
  cetakGalat("atau perubahan Anda sendiri. Periksa SEKARANG, jangan commit/PR sebelum jelas:");
  try { cetakGalat(git("diff", "--stat", "--", "src").trimEnd()); } catch { /* abaikan */ }
  cetakGalat("  git diff -- src                 (lihat isi perubahan)");
  cetakGalat("  git checkout -- <berkas>        (HANYA bila yakin itu sisa mutan; perintah ini membuang perubahan di berkas tersebut)");
  return 1;
}

/** Memulihkan satu jurnal. @returns {"dipulihkan"|"sudah_asli"|"gagal"} */
function pulihkanSatu(e, force) {
  const hapusJurnal = () => { try { rmSync(e.abs, { force: true }); } catch (er) { cetakGalat(`PERINGATAN: jurnal ${e.nama} tidak dapat dihapus (${er?.message ?? er}).`); } };
  let j;
  try { j = JSON.parse(readFileSync(e.abs, "utf8")); } catch (er) {
    cetakGalat(`Jurnal ${e.nama} rusak (tidak terbaca/tidak dapat di-parse: ${er?.message ?? er}); TIDAK mengubah apa pun. Periksa git diff -- src dan pulihkan manual.`);
    return "gagal";
  }
  const berkas = path.normalize(String(j?.berkas ?? "")).split(path.sep).join("/");
  if (!berkas.startsWith("src/") || berkas.split("/").includes("..")) { cetakGalat(`Jurnal ${e.nama} menunjuk berkas di luar src/ (${berkas || "kosong"}): dibatalkan.`); return "gagal"; }
  const hashAsli = typeof j.sha256Asli === "string" ? j.sha256Asli : "";
  const hashMutan = typeof j.sha256Mutan === "string" ? j.sha256Mutan : "";
  const asli = typeof j.isiBase64 === "string" ? Buffer.from(j.isiBase64, "base64") : null;
  if (!asli || !hashAsli || !hashMutan || sha256(asli) !== hashAsli) {
    cetakGalat(`Jurnal ${e.nama} tidak utuh (isi asli tidak cocok dengan sidik jarinya, atau bidang sidik jari tidak ada): TIDAK dipakai. Periksa git diff -- src dan pulihkan manual.`);
    return "gagal";
  }
  const abs = path.join(root, berkas);
  let sekarang = null;
  try { sekarang = readFileSync(abs); } catch (er) {
    if (er.code !== "ENOENT") { cetakGalat(`${berkas}: tidak dapat dibaca (${er.code ?? er.message}); TIDAK mengubah apa pun. Jurnal dipertahankan.`); return "gagal"; }
  }
  const hashSekarang = sekarang ? sha256(sekarang) : null;
  if (hashSekarang === hashAsli) {
    console.log(`${berkas}: isinya sudah sama dengan versi asli; tidak ada yang ditulis. Jurnal basi dibuang.`);
    hapusJurnal();
    return "sudah_asli";
  }
  const versiMutan = hashSekarang === hashMutan;
  if (!versiMutan && !force) {
    cetakGalat(`${berkas}: isi saat ini BUKAN versi mutan maupun versi asli menurut jurnal (mungkin sudah Anda pulihkan/ubah/commit dengan git, atau berkasnya tidak ada). TIDAK ditimpa agar perubahan Anda tidak hilang.`);
    cetakGalat("  Periksa git diff -- src. Bila SENGAJA ingin menimpa dengan byte asli dari jurnal: node scripts/mutasi/run.mjs --pulihkan --force. Jurnal dipertahankan.");
    return "gagal";
  }
  try {
    writeFileSync(abs, asli);
    if (Buffer.compare(readFileSync(abs), asli) !== 0) throw new Error("isi setelah ditulis ulang tidak identik dengan aslinya");
  } catch (er) {
    cetakGalat(`${berkas}: pemulihan GAGAL (${er?.code ?? ""} ${er?.message ?? er}). Jurnal dipertahankan; src/ mungkin masih termutasi — periksa git diff -- src.`);
    return "gagal";
  }
  hapusJurnal();
  console.log(`Dipulihkan: ${berkas}${versiMutan ? "" : " (DIPAKSA: isi sebelumnya bukan versi mutan)"}`);
  return "dipulihkan";
}

function pulihkanDariJurnal(o) {
  const dasar = dirJurnalDasar();
  ambilKunci(dasar); // jangan memulihkan di tengah eksekusi lain: mutan yang sedang diuji akan tercatat LOLOS palsu
  try {
    const entri = daftarJurnal(dasar);
    if (entri.length === 0) return periksaTanpaJurnal();
    let gagal = 0;
    for (const e of entri) if (pulihkanSatu(e, o.force) === "gagal") gagal++;
    try {
      git("diff", "--quiet", "--", "src");
      console.log("git diff --quiet -- src: bersih.");
    } catch (e) {
      if (e?.status === 1) cetakGalat("PERINGATAN: git diff -- src masih memuat perubahan (bisa jadi perubahan Anda sendiri, atau sisa mutan dari jurnal yang gagal). Periksa git diff -- src.");
    }
    return gagal ? 2 : 0;
  } finally {
    lepasKunci();
  }
}

// ───────────── Vitest ─────────────
function jalankanVitest({ berkasTes, laporan, log, batasDetik, bersuara, vitestBin }) {
  return new Promise((resolve) => {
    rmSync(laporan, { force: true });
    mkdirSync(path.dirname(laporan), { recursive: true });
    mkdirSync(path.dirname(log), { recursive: true });
    const fd = openSync(log, "w");
    const mulai = Date.now();
    let waktuHabis = false;
    let selesai = false;
    const akhir = (r) => {
      if (selesai) return;
      selesai = true;
      clearTimeout(timer);
      anakAktif = null;
      try { closeSync(fd); } catch { /* sudah tertutup */ }
      resolve({ ...r, durasiMs: Date.now() - mulai, waktuHabis });
    };
    const anak = spawn(process.execPath, [vitestBin, "run", ...berkasTes, "--reporter=json", `--outputFile=${laporan}`], {
      cwd: root, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    });
    anakAktif = anak;
    const tulis = (d) => { try { writeSync(fd, d); } catch { /* log tertutup */ } if (bersuara) process.stderr.write(d); };
    anak.stdout.on("data", tulis);
    anak.stderr.on("data", tulis);
    const timer = setTimeout(() => { waktuHabis = true; bunuhAnak("SIGKILL"); }, batasDetik * 1000);
    anak.on("error", (e) => { tulis(`[spawn gagal] ${e.message}\n`); akhir({ exitCode: null, sinyal: null }); });
    anak.on("close", (code, sinyal) => akhir({ exitCode: code, sinyal }));
  });
}

function bacaRingkas(laporan) {
  try { return ringkasHasilVitest(JSON.parse(readFileSync(laporan, "utf8"))); } catch { return null; }
}

// ───────────── Utama ─────────────
async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) { console.log(BANTUAN); return 0; }

  if (o.pulihkan) { pasangPenangan(); return pulihkanDariJurnal(o); }

  const definisiAbs = lokasiDefinisi(root, o.set, o.definisi);
  const semua = muatDefinisi(root, o.set, o.definisi);
  const mutan = pilihMutan(semua, o.only);

  if (o.list) {
    cetakDaftar(mutan, periksaDefinisi(root, mutan, { tag: SETS[o.set].tag, sintaks: false }));
    return 0;
  }
  if (o.check) return jalankanCheck(mutan, o.set);

  // Eksekusi nyata. Urutan penting: kunci dulu (eksekusi lain yang sedang berjalan punya jurnal sendiri), lalu jurnal sisa (src/ mungkin masih termutasi, sehingga
  // pemeriksaan anchor di bawah akan menyesatkan), baru pemeriksaan anchor — anchor harus sehat SEBELUM menyentuh apa pun.
  const dasarJurnal = dirJurnalDasar();
  const dirJurnal = path.join(dasarJurnal, o.set);
  const dirKerja = path.join(root, ".test-results", `mutasi-${o.set}`); // log + laporan Vitest saja (boleh hilang); jurnal dan kunci TIDAK di sini
  ambilKunci(dasarJurnal); // satu eksekusi pada satu waktu (src/ dan DB uji dibagi)
  pasangPenangan();

  const jurnalTersisa = daftarJurnal(dasarJurnal);
  if (jurnalTersisa.length > 0) {
    throw new GalatPenggunaan(`Ada jurnal pemulihan dari eksekusi yang dimatikan paksa (${jurnalTersisa.map((x) => x.nama).join(", ")} di ${dasarJurnal}). Jalankan: node scripts/mutasi/run.mjs --pulihkan`);
  }
  const pra = periksaDefinisi(root, mutan, { tag: SETS[o.set].tag, sintaks: true });
  if (pra.galat.length) {
    console.error(`Definisi mutan bermasalah (${pra.galat.length}); tidak ada yang dijalankan. Perbaiki lalu jalankan --check:`);
    for (const g of pra.galat) console.error(`  - ${g}`);
    return 1;
  }
  const statusAwal = git("status", "--porcelain", "--", "src").trim();
  const statusTes = git("status", "--porcelain", "--", "tests").trim();
  const statusPenuh = git("status", "--porcelain").trim();
  const bersihAwal = statusAwal === "";
  if (!bersihAwal && !o.force) {
    throw new GalatPenggunaan(`src/ memiliki perubahan belum di-commit (git status --porcelain src):\n${statusAwal}\nCommit/stash dulu agar hasil mutasi tidak bercampur, atau pakai --force bila memang disengaja.`);
  }
  if (statusTes !== "" && !o.force) {
    throw new GalatPenggunaan(`tests/ memiliki perubahan belum di-commit (git status --porcelain tests):\n${statusTes}\nBerkas tes-lah yang menentukan tertangkap/lolos; hasil harus berlaku untuk commit HEAD. Commit/stash dulu, atau pakai --force bila memang disengaja (hasil JSON mencatat pohonBersih=false).`);
  }
  const hashAwal = sha256(git("diff", "--binary", "--", "src") + statusAwal);

  const tesLuas = o.luas ? berkasBertag(root, SETS[o.set].tag) : null;
  if (o.luas && tesLuas.length === 0) throw new GalatPenggunaan(`Tidak ada berkas tes bertag ${SETS[o.set].tag}.`);
  const tesUntuk = (m) => (tesLuas ?? m.tesTerkait);
  const gabungan = [...new Set(mutan.flatMap(tesUntuk))].sort();

  let vitestBin;
  let versiVitest;
  if (vitestPengganti) {
    vitestBin = vitestPengganti;
    versiVitest = "DIGANTI (MUTASI_VITEST_CMD) — bukan Vitest sungguhan";
  } else {
    try { vitestBin = path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs"); } catch { throw new GalatPenggunaan("Paket vitest tidak ditemukan (jalankan npm ci)."); }
    versiVitest = require("vitest/package.json").version;
  }
  const penggantian = process.env.MUTASI_ROOT || vitestPengganti || o.definisi
    ? { root: Boolean(process.env.MUTASI_ROOT), vitest: Boolean(vitestPengganti), definisi: o.definisi ? rel(definisiAbs) : null }
    : null;

  const keluaran = o.out ? path.resolve(process.cwd(), o.out) : path.join(root, SETS[o.set].keluaran);
  mkdirSync(path.dirname(keluaran), { recursive: true });

  console.log(`Uji mutasi set "${o.set}" — ${mutan.length} mutan, lingkup tes: ${o.luas ? `LUAS (${tesLuas.length} berkas bertag ${SETS[o.set].tag})` : "tesTerkait per mutan"}.`);
  console.log("PERINGATAN: jangan menyunting src/ selama skrip berjalan; hanya satu Vitest pada satu waktu (DB uji dibagi).");
  if (penggantian) console.log(`PERINGATAN: PENGGANTIAN UJI SKRIP AKTIF (${JSON.stringify(penggantian)}); hasil ini BUKAN hasil uji nyata dan tidak boleh dilaporkan sebagai bukti.`);
  if (!bersihAwal) console.log("PERINGATAN: --force dengan src/ yang sudah berubah; hasil dapat bercampur dengan perubahan itu.");
  if (statusTes !== "") console.log("PERINGATAN: --force dengan tests/ yang sudah berubah; hasil dapat tidak berlaku untuk commit HEAD.");
  if (statusPenuh !== "") console.log(`PERINGATAN: pohon git tidak bersih (${statusPenuh.split("\n").length} entri git status --porcelain); dicatat di JSON hasil (pohonBersih=false).`);

  const mulaiSemua = Date.now();
  const laporan = {
    set: o.set,
    skema: 2,
    status: "berjalan",
    dimulaiPada: new Date(mulaiSemua).toISOString(),
    commit: git("rev-parse", "HEAD").trim(),
    srcBersihAwal: bersihAwal,
    pohonBersih: statusPenuh === "",
    pohonPerubahan: statusPenuh === "" ? [] : statusPenuh.split("\n").slice(0, 50),
    definisi: { berkas: rel(definisiAbs), sha256: sha256(readFileSync(definisiAbs)) },
    berkasTes: Object.fromEntries(gabungan.map((t) => [t, existsSync(path.join(root, t)) ? sha256(readFileSync(path.join(root, t))) : null])),
    penggantian,
    node: process.version,
    vitest: versiVitest,
    lingkupTes: o.luas ? "luas" : "terkait",
    baseline: o.lewatiBaseline ? { dilewati: true } : null,
    ringkasan: { total: mutan.length, tertangkap: 0, lolos: 0, tidakValid: 0 },
    hasil: [],
  };
  const simpan = () => writeFileSync(keluaran, JSON.stringify(laporan, null, 2) + "\n");

  // Baseline: kode asli HARUS hijau; bila tidak, "tertangkap" tidak bermakna.
  if (!o.lewatiBaseline) {
    console.log(`\nBaseline (kode asli, ${gabungan.length} berkas tes) ...`);
    const logB = path.join(dirKerja, "log", "baseline.log");
    const lapB = path.join(dirKerja, "laporan", "baseline.json");
    const r = await jalankanVitest({ berkasTes: gabungan, laporan: lapB, log: logB, batasDetik: o.batas, bersuara: o.bersuara, vitestBin });
    const k = klasifikasi({ exitCode: r.exitCode, waktuHabis: r.waktuHabis, batasDetik: o.batas, ringkas: bacaRingkas(lapB) });
    laporan.baseline = { status: k.status === "lolos" ? "hijau" : "tidak_hijau", alasan: k.alasan, tesDijalankan: gabungan, durasiDetik: Math.round(r.durasiMs / 1000), log: rel(logB) };
    if (k.status !== "lolos") {
      laporan.status = "dibatalkan";
      simpan();
      console.error(`BASELINE TIDAK HIJAU (${k.alasan}). Hasil mutan tidak akan bermakna; tidak ada mutan yang dijalankan. Lihat ${rel(logB)}.`);
      return 2;
    }
    console.log(`Baseline hijau — ${k.alasan} (${mmss(r.durasiMs)}).`);
  }

  let i = 0;
  for (const m of mutan) {
    i++;
    const abs = path.join(root, m.berkas);
    const asli = readFileSync(abs);
    const tes = tesUntuk(m);
    const hasil = { id: m.id, berkas: m.berkas, baris: pra.baris[i - 1]?.baris ?? null, deskripsi: m.deskripsi, hasilAudit: m.hasilAudit ?? null, status: "", alasan: "", tesDijalankan: tes, jumlahTes: 0, jumlahTesGagal: 0, tesGagal: [], berkasGagal: [], pesan: "", exitCode: null, durasiDetik: 0, log: "", konfirmasiAsli: null };
    console.log(`\n[${i}/${mutan.length}] ${m.id} ${m.berkas}:${hasil.baris} — ${m.deskripsi}`);
    const mutasi = terapkanMutan(asli.toString("utf8"), m);
    const sintaks = periksaSintaks(root, mutasi, m.berkas);
    if (sintaks.tersedia && sintaks.galat.length) {
      Object.assign(hasil, { status: "tidak_valid", alasan: `sintaks hasil mutasi tidak valid (${sintaks.galat[0]}); Vitest tidak dijalankan` });
    } else {
      const jurnal = path.join(dirJurnal, `${m.id}.json`);
      const logM = path.join(dirKerja, "log", `${m.id}.log`);
      const lapM = path.join(dirKerja, "laporan", `${m.id}.json`);
      mkdirSync(dirJurnal, { recursive: true });
      const byteMutan = Buffer.from(mutasi, "utf8");
      // Jurnal ditulis DAN di-fsync sebelum src/ disentuh; memuat sidik jari asli + mutan agar --pulihkan hanya menimpa berkas yang memang versi mutan.
      tulisDurabel(jurnal, JSON.stringify({ skema: 2, id: m.id, set: o.set, berkas: m.berkas, dibuatPada: new Date().toISOString(), pid: process.pid, sha256Asli: sha256(asli), sha256Mutan: sha256(byteMutan), isiBase64: asli.toString("base64") }));
      sedangDimutasi = { abs, berkas: m.berkas, asli, jurnal };
      let r;
      try {
        writeFileSync(abs, byteMutan);
        r = await jalankanVitest({ berkasTes: tes, laporan: lapM, log: logM, batasDetik: o.batas, bersuara: o.bersuara, vitestBin });
      } finally {
        pulihkan();
      }
      if (sedangDimutasi) throw new Error(`Pemulihan ${m.berkas} GAGAL (${gagalPulih}); jurnal dipertahankan — jalankan node scripts/mutasi/run.mjs --pulihkan dan periksa git diff -- src segera.`);
      const ringkas = bacaRingkas(lapM);
      const k = klasifikasi({ exitCode: r.exitCode, waktuHabis: r.waktuHabis, batasDetik: o.batas, ringkas });
      Object.assign(hasil, {
        status: k.status, alasan: k.alasan, exitCode: r.exitCode, durasiDetik: Math.round(r.durasiMs / 1000), log: rel(logM),
        jumlahTes: ringkas?.jumlahTes ?? 0, jumlahTesGagal: ringkas?.jumlahTesGagal ?? 0, tesGagal: (ringkas?.tesGagal ?? []).slice(0, 10),
        berkasGagal: [...(ringkas?.berkasGagalTes ?? []), ...(ringkas?.berkasGagalMuat ?? [])], pesan: k.status === "tertangkap" ? (ringkas?.pesanPertama ?? "") : "",
      });
      if (k.status === "tertangkap") {
        // Konfirmasi (R-05): berkas yang gagal dijalankan ulang pada kode ASLI (src/ sudah dipulihkan). Hanya bila hijau, kegagalan dianggap akibat mutan;
        // bila merah, kegagalan tadi flaky/infrastruktur (mis. DB uji dipakai Vitest lain) dan TIDAK boleh dikreditkan sebagai tertangkap.
        const gagalNama = new Set([...(ringkas?.berkasGagalTes ?? []), ...(ringkas?.berkasGagalMuat ?? [])]);
        const dipilih = tes.filter((t) => gagalNama.has(path.basename(t)));
        const tesUlang = dipilih.length ? dipilih : tes;
        console.log(`    konfirmasi: menjalankan ulang ${tesUlang.length} berkas yang gagal pada kode ASLI ...`);
        const logC = path.join(dirKerja, "log", `${m.id}.konfirmasi.log`);
        const lapC = path.join(dirKerja, "laporan", `${m.id}.konfirmasi.json`);
        const rc = await jalankanVitest({ berkasTes: tesUlang, laporan: lapC, log: logC, batasDetik: o.batas, bersuara: o.bersuara, vitestBin });
        const kc = klasifikasi({ exitCode: rc.exitCode, waktuHabis: rc.waktuHabis, batasDetik: o.batas, ringkas: bacaRingkas(lapC) });
        hasil.konfirmasiAsli = { status: kc.status === "lolos" ? "hijau" : "tidak_hijau", alasan: kc.alasan, tesDijalankan: tesUlang, durasiDetik: Math.round(rc.durasiMs / 1000), log: rel(logC) };
        if (kc.status !== "lolos") {
          Object.assign(hasil, {
            status: "tidak_valid", pesan: "",
            alasan: `kegagalan tidak terbukti akibat mutan: pada kode ASLI eksekusi ulang tidak hijau (${kc.alasan}) — kemungkinan flaky/infrastruktur; semula: ${k.alasan}`,
          });
        }
      }
    }
    laporan.hasil.push(hasil);
    const rg = laporan.ringkasan;
    if (hasil.status === "tertangkap") rg.tertangkap++; else if (hasil.status === "lolos") rg.lolos++; else rg.tidakValid++;
    simpan();
    console.log(`    → ${hasil.status.toUpperCase().replace("_", " ")}: ${hasil.alasan}${hasil.durasiDetik ? ` (${mmss(hasil.durasiDetik * 1000)})` : ""}`);
  }

  // Verifikasi akhir: src/ harus sama persis dengan keadaan awal.
  const hashAkhir = sha256(git("diff", "--binary", "--", "src") + git("status", "--porcelain", "--", "src").trim());
  let srcBersih = hashAkhir === hashAwal;
  if (srcBersih && bersihAwal) {
    try { git("diff", "--quiet", "--", "src"); } catch { srcBersih = false; }
  }
  laporan.srcKembaliSepertiAwal = srcBersih;
  laporan.status = "selesai";
  laporan.selesaiPada = new Date().toISOString();
  laporan.durasiDetik = Math.round((Date.now() - mulaiSemua) / 1000);
  simpan();

  const rg = laporan.ringkasan;
  console.log(`\n${pad("ID", 6)} ${pad("Berkas:baris", 56)} ${pad("Status", 12)} ${pad("Tes gagal", 10)} Durasi`);
  for (const h of laporan.hasil) console.log(`${pad(h.id, 6)} ${pad(`${h.berkas}:${h.baris ?? "?"}`, 56)} ${pad(h.status.toUpperCase().replace("_", " "), 12)} ${pad(`${h.jumlahTesGagal}/${h.jumlahTes}`, 10)} ${mmss(h.durasiDetik * 1000)}`);
  console.log(`\nRingkasan: ${rg.total} mutan — ${rg.tertangkap} tertangkap, ${rg.lolos} lolos, ${rg.tidakValid} tidak valid. Total ${mmss(Date.now() - mulaiSemua)}.`);
  for (const h of laporan.hasil.filter((x) => x.status !== "tertangkap")) console.log(`  ${h.id}: ${h.status.toUpperCase().replace("_", " ")} — ${h.alasan}`);
  console.log(`Laporan JSON: ${rel(keluaran)} · log per mutan: ${rel(path.join(dirKerja, "log"))}/`);
  if (!laporan.pohonBersih) console.log("CATATAN: pohon git tidak bersih saat eksekusi (lihat pohonPerubahan di JSON); hasil mungkin tidak berlaku untuk commit HEAD.");
  if (!srcBersih) {
    console.error(bersihAwal ? "PERINGATAN: git diff -- src TIDAK bersih setelah eksekusi. Periksa git diff -- src sebelum melanjutkan." : "PERINGATAN: src/ tidak sama dengan keadaan awal eksekusi. Periksa git diff -- src.");
    return 2;
  }
  console.log("Verifikasi akhir: src/ kembali seperti sebelum eksekusi" + (bersihAwal ? " (git diff --quiet -- src bersih)." : "."));
  return rg.lolos + rg.tidakValid === 0 ? 0 : 1;
}

main().then(
  (kode) => process.exit(kode),
  (e) => {
    bersihkanDarurat();
    if (e instanceof GalatPenggunaan) cetakGalat(e.message); else cetakGalat(e);
    peringatBilaMasihTermutasi();
    process.exit(2);
  },
);
