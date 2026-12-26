/**
 * Fungsi murni untuk uji mutasi (G5-07): memuat definisi mutan, memeriksa anchor, menerapkan mutasi pada teks, dan mengklasifikasikan hasil Vitest.
 * Tidak ada efek samping di berkas ini (tidak menulis berkas, tidak menjalankan proses) sehingga dapat dipakai oleh `run.mjs` dan oleh tes anti-membusuk
 * (`tests/unit/tahap5-mutan-definisi.test.ts`) tanpa menyentuh `src/`.
 */
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Set mutan yang dikenal. `tag` = tag `@tahap-N` pada describe yang menjadi lingkup `--luas`. */
export const SETS = {
  tahap5: { definisi: "scripts/mutasi/tahap5/mutan.json", tag: "@tahap-5", keluaran: ".test-results/mutasi-tahap5.json" },
};

/**
 * Berkas tes yang TIDAK BOLEH ikut dijalankan saat `src/` sedang dimutasi: `tahap5-mutan-definisi` membaca `src/` apa adanya dan akan gagal oleh mutasi itu
 * sendiri; `tahap5-mutan-perilaku` tidak menyentuh `src/` tetapi menjalankan `run.mjs` pada repo git sementara (proses bersarang yang lambat) sehingga tidak
 * ada gunanya ikut dijalankan sebagai penangkap mutan.
 */
export const TES_DIKECUALIKAN = ["tests/unit/tahap5-mutan-definisi.test.ts", "tests/unit/tahap5-mutan-perilaku.test.ts"];

const BIDANG_TEKS = ["id", "berkas", "deskripsi", "find", "catatan"];
const posix = (p) => p.split(path.sep).join("/");

/** Jumlah kemunculan `find` (tanpa tumpang tindih) pada `teks`. `find` kosong dianggap 0. */
export function hitungKemunculan(teks, find) {
  if (typeof find !== "string" || find === "") return 0;
  let n = 0;
  for (let i = teks.indexOf(find); i !== -1; i = teks.indexOf(find, i + find.length)) n++;
  return n;
}

/** Nomor baris (mulai 1) kemunculan pertama `find`, atau null. */
export function nomorBaris(teks, find) {
  const i = typeof find === "string" && find !== "" ? teks.indexOf(find) : -1;
  return i === -1 ? null : teks.slice(0, i).split("\n").length;
}

/** Menerapkan mutasi pada teks. Melempar bila anchor tidak muncul TEPAT sekali. */
export function terapkanMutan(teks, m) {
  const n = hitungKemunculan(teks, m.find);
  if (n !== 1) throw new Error(`${m.id}: anchor muncul ${n}x pada ${m.berkas} (harus tepat 1x).`);
  const i = teks.indexOf(m.find);
  return teks.slice(0, i) + m.replace + teks.slice(i + m.find.length);
}

/** Lokasi (absolut) berkas definisi satu set; `berkasDefinisi` (opsional) menggantikan lokasi bawaan SETS[set].definisi (dipakai tes perilaku `run.mjs`). */
export function lokasiDefinisi(root, set, berkasDefinisi = null) {
  const s = SETS[set];
  if (!s) throw new Error(`Set mutan tidak dikenal: "${set}". Yang tersedia: ${Object.keys(SETS).join(", ")}.`);
  return berkasDefinisi ? path.resolve(berkasDefinisi) : path.join(root, s.definisi);
}

/** Memuat definisi satu set dari disk; melempar bila set tidak dikenal atau berkas bukan larik. */
export function muatDefinisi(root, set, berkasDefinisi = null) {
  const lokasi = lokasiDefinisi(root, set, berkasDefinisi);
  const data = JSON.parse(readFileSync(lokasi, "utf8"));
  if (!Array.isArray(data)) throw new Error(`${path.relative(root, lokasi) || lokasi} harus berupa larik definisi mutan.`);
  return data;
}

/** Berkas tes (relatif, posix) di tests/integration dan tests/unit yang memuat `tag`, kecuali TES_DIKECUALIKAN. Urutan alfabet. */
export function berkasBertag(root, tag) {
  const hasil = [];
  for (const dir of ["tests/integration", "tests/unit"]) {
    const abs = path.join(root, dir);
    if (!existsSync(abs)) continue;
    for (const f of readdirSync(abs).sort()) {
      if (!f.endsWith(".test.ts")) continue;
      const rel = `${dir}/${f}`;
      if (TES_DIKECUALIKAN.includes(rel)) continue;
      if (readFileSync(path.join(abs, f), "utf8").includes(tag)) hasil.push(rel);
    }
  }
  return hasil;
}

/**
 * Pemeriksaan sintaks (tanpa tipe) memakai paket `typescript` yang sudah ada sebagai devDependency. Bila tidak terpasang: { tersedia: false }.
 * Hanya diagnostik SINTAKS yang dilaporkan (mutan yang tidak dapat di-parse akan membuat seluruh berkas tes gagal dimuat = TIDAK VALID, bukan tertangkap).
 */
export function periksaSintaks(root, teks, namaBerkas) {
  let ts;
  try {
    ts = createRequire(path.join(root, "package.json"))("typescript");
  } catch {
    return { tersedia: false, galat: [] };
  }
  const out = ts.transpileModule(teks, {
    fileName: namaBerkas,
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, isolatedModules: true },
  });
  const galat = (out.diagnostics ?? []).map((d) => {
    const pesan = ts.flattenDiagnosticMessageText(d.messageText, " ");
    if (d.file && typeof d.start === "number") {
      const { line } = d.file.getLineAndCharacterOfPosition(d.start);
      return `baris ${line + 1}: ${pesan}`;
    }
    return pesan;
  });
  return { tersedia: true, galat };
}

/**
 * Memeriksa seluruh definisi terhadap sumber saat ini. Mengembalikan { galat: string[], baris: [{ id, kemunculan, baris, sintaks }] }.
 * Pemeriksaan: bidang wajib, id unik, berkas di bawah src/ dan ada, find tepat 1x, replace ≠ find, hasil mutasi ≠ asli, sintaks hasil mutasi valid,
 * tesTerkait ada dan memuat tag set (bila ada), dan tidak memuat tes yang dikecualikan.
 * `sintaks: false` melewati pemeriksaan sintaks (lebih cepat).
 */
export function periksaDefinisi(root, mutan, opsi = {}) {
  const { tag = null, sintaks = true } = opsi;
  const galat = [];
  const baris = [];
  const idTerlihat = new Set();
  const cacheTeks = new Map();
  const bacaSumber = (rel) => {
    if (!cacheTeks.has(rel)) cacheTeks.set(rel, readFileSync(path.join(root, rel), "utf8"));
    return cacheTeks.get(rel);
  };
  for (const [i, m] of mutan.entries()) {
    const id = typeof m?.id === "string" && m.id ? m.id : `#${i + 1}`;
    const ini = (pesan) => galat.push(`${id}: ${pesan}`);
    const ringkas = { id, kemunculan: null, baris: null, sintaks: null };
    baris.push(ringkas);
    if (!m || typeof m !== "object") { ini("definisi bukan objek."); continue; }
    for (const k of BIDANG_TEKS) if (typeof m[k] !== "string" || m[k] === "") ini(`bidang "${k}" wajib berupa string tidak kosong.`);
    if (typeof m.replace !== "string") ini('bidang "replace" wajib berupa string (boleh kosong).');
    if (!/^M\d{2}[a-z]?$/.test(String(m.id))) ini('id harus berbentuk "M01" atau "M04a".');
    if (idTerlihat.has(String(m.id).toLowerCase())) ini("id ganda."); else idTerlihat.add(String(m.id).toLowerCase());
    if (!Array.isArray(m.tesTerkait) || m.tesTerkait.length === 0 || m.tesTerkait.some((t) => typeof t !== "string" || !t)) ini('"tesTerkait" wajib larik berisi minimal satu berkas tes.');
    if (typeof m.find !== "string" || typeof m.replace !== "string" || typeof m.berkas !== "string") continue;

    const rel = posix(path.normalize(m.berkas));
    if (!rel.startsWith("src/") || rel.split("/").includes("..") || path.isAbsolute(m.berkas)) { ini(`berkas harus berada di bawah src/ (diterima: ${m.berkas}).`); continue; }
    if (!existsSync(path.join(root, rel))) { ini(`berkas sumber tidak ada: ${rel}.`); continue; }
    const teks = bacaSumber(rel);
    ringkas.kemunculan = hitungKemunculan(teks, m.find);
    ringkas.baris = nomorBaris(teks, m.find);
    if (ringkas.kemunculan !== 1) ini(`anchor (find) muncul ${ringkas.kemunculan}x pada ${rel}; harus tepat 1x.`);
    if (m.replace === m.find) ini("replace sama dengan find (mutan tidak mengubah apa pun).");
    if (ringkas.kemunculan === 1 && m.replace !== m.find) {
      const hasil = terapkanMutan(teks, m);
      if (hasil === teks) ini("hasil mutasi identik dengan sumber asli.");
      else if (sintaks) {
        const s = periksaSintaks(root, hasil, rel);
        ringkas.sintaks = s.tersedia ? (s.galat.length === 0 ? "ok" : "rusak") : "dilewati";
        for (const g of s.galat) ini(`sintaks hasil mutasi tidak valid — ${g}`);
      }
    }
    for (const t of Array.isArray(m.tesTerkait) ? m.tesTerkait : []) {
      if (typeof t !== "string") continue;
      const tr = posix(path.normalize(t));
      if (TES_DIKECUALIKAN.includes(tr)) { ini(`tesTerkait tidak boleh memuat ${tr} (tes itu membaca src/ yang sedang dimutasi).`); continue; }
      if (!/^tests\/(integration|unit)\/[^/]+\.test\.ts$/.test(tr)) { ini(`tesTerkait harus berkas tests/integration/*.test.ts atau tests/unit/*.test.ts (diterima: ${t}).`); continue; }
      if (!existsSync(path.join(root, tr))) { ini(`berkas tes tidak ada: ${tr}.`); continue; }
      if (tag && !readFileSync(path.join(root, tr), "utf8").includes(tag)) ini(`berkas tes ${tr} tidak memuat tag ${tag}.`);
    }
  }
  return { galat, baris };
}

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const pendekkan = (s, n) => String(s ?? "").replace(ANSI, "").replace(/\s+/g, " ").trim().slice(0, n);

/**
 * Pola pesan kegagalan yang menandakan masalah INFRASTRUKTUR/lingkungan (database uji tidak ada/diputus/penuh, koneksi ditolak, timeout), bukan asersi tes yang
 * memperhatikan perubahan perilaku. Kegagalan seperti ini TIDAK boleh dikreditkan sebagai "tertangkap" (R-05): database uji `teone_test` dibagi dan dibuat ulang
 * oleh setiap Vitest (juga dari worktree lain), sehingga eksekusi lain dapat merusak eksekusi yang sedang berjalan. Sengaja konservatif: lebih baik TIDAK VALID
 * (diulang/diperiksa manual) daripada "tertangkap" palsu yang menutupi celah tes.
 */
export const POLA_INFRASTRUKTUR = [
  { nama: "ECONNREFUSED", re: /ECONNREFUSED/ },
  { nama: "ECONNRESET", re: /ECONNRESET/ },
  { nama: "database/relasi/peran tidak ada", re: /(?:database|relation|role|schema) "[^"]*" does not exist/i },
  { nama: "terlalu banyak koneksi", re: /too many clients|remaining connection slots/i },
  { nama: "koneksi diputus", re: /terminating connection|connection terminated|server closed the connection unexpectedly/i },
  { nama: "database belum siap", re: /the database system is (?:starting up|shutting down|in recovery mode)/i },
  { nama: "timeout hook", re: /hook timed out/i },
  { nama: "timeout tes", re: /test timed out/i },
];

/** Nama-nama pola infrastruktur yang cocok pada `teks` (tanpa duplikat; urutan sesuai POLA_INFRASTRUKTUR). */
export function deteksiInfrastruktur(teks) {
  const t = String(teks ?? "");
  return POLA_INFRASTRUKTUR.filter((p) => p.re.test(t)).map((p) => p.nama);
}

/** Meringkas laporan JSON Vitest (reporter json). Hanya status "passed" dihitung lulus; skipped/pending/todo/disabled dihitung `jumlahDilewati`. */
export function ringkasHasilVitest(j) {
  const berkas = Array.isArray(j?.testResults) ? j.testResults : [];
  const tesGagal = [];
  const berkasGagalTes = new Set();
  const berkasGagalMuat = [];
  const tandaInfra = new Set();
  let pesanPertama = "";
  let pesanInfra = "";
  let jumlahTes = 0;
  let lulusAsersi = 0;
  let dilewatiAsersi = 0;
  const periksaInfra = (teks) => {
    const tanda = deteksiInfrastruktur(teks);
    for (const n of tanda) tandaInfra.add(n);
    if (tanda.length && !pesanInfra) pesanInfra = pendekkan(teks, 240);
  };
  for (const f of berkas) {
    const nama = path.basename(String(f.name ?? "?"));
    const asersi = Array.isArray(f.assertionResults) ? f.assertionResults : [];
    jumlahTes += asersi.length;
    lulusAsersi += asersi.filter((t) => t.status === "passed").length;
    dilewatiAsersi += asersi.filter((t) => t.status !== "passed" && t.status !== "failed").length;
    const gagal = asersi.filter((t) => t.status === "failed");
    for (const t of gagal) {
      tesGagal.push(pendekkan(`${(t.ancestorTitles ?? []).join(" > ")} > ${t.title}`, 200));
      berkasGagalTes.add(nama);
      const semuaPesan = (t.failureMessages ?? []).join("\n");
      if (!pesanPertama) pesanPertama = pendekkan((t.failureMessages ?? [])[0], 240);
      periksaInfra(semuaPesan);
    }
    if (f.status === "failed") {
      periksaInfra(f.message); // galat tingkat berkas (mis. beforeAll/hook timeout) juga diperiksa walau ada tes lain yang gagal
      if (gagal.length === 0) {
        berkasGagalMuat.push(nama);
        if (!pesanPertama) pesanPertama = pendekkan(f.message, 240);
      }
    }
  }
  const lulusLaporan = Number(j?.numPassedTests) || 0;
  const dilewatiLaporan = (Number(j?.numPendingTests) || 0) + (Number(j?.numTodoTests) || 0);
  return {
    jumlahTes: Math.max(jumlahTes, Number(j?.numTotalTests) || 0),
    jumlahLulus: Math.max(lulusAsersi, lulusLaporan),
    jumlahDilewati: Math.max(dilewatiAsersi, dilewatiLaporan),
    jumlahTesGagal: tesGagal.length,
    tesGagal,
    berkasGagalTes: [...berkasGagalTes].sort(),
    berkasGagalMuat: berkasGagalMuat.sort(),
    galatRuntimeSuite: Number(j?.numRuntimeErrorTestSuites) || 0,
    suiteGagal: Number(j?.numFailedTestSuites) || 0,
    sukses: j?.success === true,
    pesanPertama,
    tandaInfra: [...tandaInfra],
    pesanInfra,
  };
}

/**
 * Klasifikasi satu eksekusi Vitest:
 *  • tertangkap  — ≥ 1 asersi tes GAGAL dan TIDAK ada tanda kegagalan infrastruktur/timeout (POLA_INFRASTRUKTUR) pada pesan kegagalan mana pun.
 *                  `run.mjs` masih menambah KONFIRMASI: berkas yang gagal dijalankan ulang pada kode ASLI dan harus hijau, kalau tidak hasil menjadi tidak_valid;
 *  • lolos       — exit 0, ≥ 1 tes LULUS (status "passed"), dan TIDAK ada tes yang dilewati (skipped/pending/todo) — mutan hidup: tes tidak memperhatikan perubahan;
 *  • tidak_valid — tidak ada kesimpulan: waktu habis, tidak ada laporan, tanda infrastruktur/timeout, berkas tes gagal dimuat (sintaks/impor), tes dilewati,
 *                  tanpa tes lulus, atau exit ≠ 0 tanpa asersi gagal.
 * `ringkas` = hasil `ringkasHasilVitest` atau null bila laporan tidak ada/rusak.
 */
export function klasifikasi({ exitCode, waktuHabis = false, batasDetik = null, ringkas }) {
  if (waktuHabis) return { status: "tidak_valid", alasan: `waktu habis (> ${batasDetik ?? "?"} dtk); proses dihentikan` };
  if (!ringkas) return { status: "tidak_valid", alasan: `tidak ada laporan Vitest yang dapat dibaca (exit ${exitCode ?? "?"}); kemungkinan globalSetup/database uji gagal — lihat log` };
  if (ringkas.tandaInfra?.length) {
    return {
      status: "tidak_valid",
      alasan: `kegagalan tampak berasal dari infrastruktur/timeout (${ringkas.tandaInfra.join(", ")}), bukan dari asersi tes — BUKAN bukti tertangkap; pastikan tidak ada Vitest lain yang memakai database uji lalu ulangi: ${ringkas.pesanInfra || "lihat log"}`,
    };
  }
  if (ringkas.jumlahTesGagal >= 1) {
    const tambahan = ringkas.berkasGagalMuat.length ? `; ${ringkas.berkasGagalMuat.length} berkas gagal dimuat` : "";
    const dilewati = ringkas.jumlahDilewati > 0 ? `; ${ringkas.jumlahDilewati} tes dilewati` : "";
    return { status: "tertangkap", alasan: `${ringkas.jumlahTesGagal} tes gagal${tambahan}${dilewati}` };
  }
  if (ringkas.berkasGagalMuat.length || ringkas.galatRuntimeSuite || ringkas.suiteGagal) return { status: "tidak_valid", alasan: `berkas tes gagal dimuat atau galat suite tanpa asersi gagal (galat sintaks/impor?): ${ringkas.pesanPertama || "lihat log"}` };
  if (ringkas.jumlahTes === 0) return { status: "tidak_valid", alasan: "tidak ada tes yang dijalankan" };
  if (ringkas.jumlahDilewati > 0) return { status: "tidak_valid", alasan: `${ringkas.jumlahDilewati} dari ${ringkas.jumlahTes} tes dilewati (skipped/pending/todo): "lolos" tidak boleh dihitung bila ada tes yang tidak berjalan` };
  if (ringkas.jumlahLulus === 0) return { status: "tidak_valid", alasan: "tidak ada tes yang berstatus lulus (passed)" };
  if (exitCode === 0 && ringkas.sukses) return { status: "lolos", alasan: `${ringkas.jumlahLulus} tes lulus semua` };
  return { status: "tidak_valid", alasan: `exit ${exitCode ?? "?"} tanpa tes gagal (galat tak tertangani?): ${ringkas.pesanPertama || "lihat log"}` };
}
