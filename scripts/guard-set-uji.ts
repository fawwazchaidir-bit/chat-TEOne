/**
 * Guard D-33 (Tahap 4 butir 14; keputusan pemilik 29 Nov 2026, audit A-1): KUNCI JAWABAN set uji AI tidak boleh ada di repository yang dibaca developer atau harness.
 * Dijalankan CI dan `verify-all`:  npm run guard:set-uji   (opsional: argumen = direktori akar)
 *
 * Aturan (pelanggaran = keluar kode 1; keluaran hanya berisi jalur berkas + nomor aturan, TIDAK pernah isi berkas):
 *  K1  Nama/jalur berkas kunci/penilaian: `set-uji-ai-*` (di mana pun), `penilaian-*` (md/xlsx/csv/json), isi folder `docs/tahap-4/hasil-uji/`, dan berkas data (xlsx/csv/tsv/json)
 *      yang namanya memuat "kunci". Satu-satunya pengecualian: `docs/tahap-4/KUNCI-UJI-DI-LUAR-REPO.md` (penunjuk, bukan kunci).
 *  K2  Judul kolom kunci pada baris judul berkas csv/tsv (pola lengkap `isKeyTitle`: diharapkan/kunci/wajib_ada/dilarang/rubrik/skor/penilaian/nilai/jawaban_benar/jawaban_ideal) dan pada
 *      tabel Markdown (baris judul = baris sebelum pemisah `---`; hanya `Aksi_diharapkan`, `Wajib_ada`, `Dilarang`). Kalimat biasa yang menyebut kata itu TIDAK dihitung.
 *  K3  Berkas xlsx/xlsm: nama sheet atau sel judul (≤ 40 karakter, 3 baris pertama) berpola kunci. Berkas xlsx yang tidak dapat dibaca = pelanggaran (gagal-tertutup: tidak dapat diperiksa).
 *  K4  Hasil harness (`.hasil-uji/`) tidak boleh ter-track/ikut di repository.
 * Definisi "judul kunci" SAMA dengan pembaca lembar (`isKeyTitle`): satu sumber, tidak dapat menyimpang.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { isKeyTitle } from "../src/modules/ai-testset";
import { gridOf, openWorkbook } from "../src/modules/ai-testset/xlsx";
// @ts-expect-error — modul .mjs bersama tanpa tipe
import { listFiles, readText } from "./lib-files.mjs";

const root = path.resolve(process.argv[2] ?? process.cwd());
const POINTER = "docs/tahap-4/KUNCI-UJI-DI-LUAR-REPO.md";
type Hit = { file: string; rule: string; note: string };
const hits: Hit[] = [];
const add = (file: string, rule: string, note: string) => hits.push({ file, rule, note });

const norm = (f: string) => f.split(path.sep).join("/");
const NAME_SET_UJI = /(^|\/)set-uji-ai-[^/]*$/i;
const NAME_PENILAIAN = /(^|\/)penilaian-[^/]*\.(md|xlsx|xlsm|csv|tsv|json)$/i;
const DIR_HASIL_UJI = /^docs\/tahap-4\/hasil-uji\//i;
const NAME_KUNCI_DATA = /(^|\/)[^/]*kunci[^/]*\.(xlsx|xlsm|csv|tsv|json)$/i;
const DELIM = /[,;\t|]/;

function headerCells(line: string): string[] {
  return line.split(DELIM).map((c) => c.trim().replace(/^"|"$/g, "").trim()).filter(Boolean);
}
const keyCells = (cells: string[]) => cells.filter((c) => c.length <= 40 && isKeyTitle(c));

function scanDelimited(file: string, text: string) {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  if (keyCells(headerCells(first)).length) add(file, "K2", "judul kolom kunci pada baris judul");
}
/** Tabel Markdown: HANYA tiga judul kolom kunci yang disebut spesifikasi (tabel dokumen lain wajar memakai "Nilai"/"Skor"/"Hasil"); ternormalisasi seperti pembaca lembar. */
const MD_KEY_COLUMNS = new Set(["aksi_diharapkan", "wajib_ada", "dilarang"]);
const normCol = (c: string) => c.normalize("NFKC").toLowerCase().trim().replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, "");
function scanMarkdownTables(file: string, text: string) {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i + 1 < lines.length; i++) {
    const head = lines[i]!, sep = lines[i + 1]!;
    if (!/^\s*\|/.test(head) || !/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(sep)) continue;
    if (headerCells(head).some((c) => MD_KEY_COLUMNS.has(normCol(c)))) { add(file, "K2", `judul kolom kunci pada tabel Markdown (baris ${i + 1})`); return; }
  }
}
function scanXlsx(file: string) {
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(readFileSync(path.join(root, file))); } catch { add(file, "K3", "tidak dapat dibaca (gagal-tertutup)"); return; }
  try {
    const wb = openWorkbook(bytes);
    if (wb.sheets.length === 0) { add(file, "K3", "tidak ada sheet yang terbaca (gagal-tertutup)"); return; }
    for (const s of wb.sheets) {
      if (isKeyTitle(s.name)) add(file, "K3", `nama sheet berpola kunci ("${s.name.slice(0, 40)}")`);
      const g = gridOf(wb, s);
      const hit = g.slice(0, 3).some((row) => row.some((v) => typeof v === "string" && v.length <= 40 && isKeyTitle(v)));
      if (hit) add(file, "K3", `sel judul berpola kunci pada sheet "${s.name.slice(0, 40)}"`);
    }
  } catch { add(file, "K3", "bukan xlsx yang sah / tidak dapat diperiksa (gagal-tertutup)"); }
}

const files: string[] = (listFiles(root) as string[]).map(norm);
// listFiles membuang biner (xlsx tidak termasuk daftar biner) — pastikan xlsx tetap diperiksa
for (const f of files) {
  const isPointer = f === POINTER;
  if (!isPointer && (NAME_SET_UJI.test(f) || NAME_PENILAIAN.test(f) || DIR_HASIL_UJI.test(f) || NAME_KUNCI_DATA.test(f))) add(f, "K1", "berkas kunci/penilaian tidak boleh ada di repository (D-33)");
  if (/(^|\/)\.hasil-uji\//.test(f)) add(f, "K4", "hasil harness tidak boleh masuk repository");
  if (/\.(xlsx|xlsm)$/i.test(f)) { scanXlsx(f); continue; }
  if (/\.(csv|tsv)$/i.test(f)) { const t = readText(root, f); if (t !== null) scanDelimited(f, t); continue; }
  if (/\.(md|markdown)$/i.test(f) && !isPointer) { const t = readText(root, f); if (t !== null) scanMarkdownTables(f, t); }
}

if (hits.length) {
  console.error(`GUARD SET UJI (D-33): ${hits.length} pelanggaran`);
  for (const h of hits) console.error(`  ${h.rule} ${h.file} — ${h.note}`);
  console.error("Kunci jawaban set uji hidup di luar repository (docs/tahap-4/KUNCI-UJI-DI-LUAR-REPO.md). Hapus berkas dari commit berikutnya; jangan menulis ulang riwayat (AGENTS §2).");
  process.exit(1);
}
console.log(`Guard set uji (D-33): bersih (${files.length} berkas diperiksa).`);
