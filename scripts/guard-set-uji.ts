/**
 * Guard D-33 (Tahap 4 butir 14; keputusan pemilik 29 Nov 2026, audit A-1): KUNCI JAWABAN set uji AI tidak boleh ada di repository yang dibaca developer atau harness.
 * Dijalankan CI dan `verify-all`:  npm run guard:set-uji   (opsional: argumen = direktori akar)
 *
 * Aturan (pelanggaran = keluar kode 1; keluaran hanya berisi jalur berkas + nomor aturan, TIDAK pernah isi berkas):
 *  K1  Nama/jalur berkas kunci/penilaian: `set-uji-ai-*` (di mana pun, TERMASUK ekstensi biner pdf/zip/gz/png/jpg), `penilaian-*` (md/xlsx/csv/json), isi folder `docs/tahap-4/hasil-uji/`, dan berkas data
 *      (xlsx/csv/tsv/json) yang namanya memuat "kunci". Satu-satunya pengecualian: `docs/tahap-4/KUNCI-UJI-DI-LUAR-REPO.md` (penunjuk, bukan kunci).
 *  K2  Berkas csv/tsv: (a) pembaca lembar yang SAMA dengan harness (`parseBlindSheet`) menolak karena kolom kunci; (b) 12 baris pertama (batas pencarian baris judul pembaca) memuat sel ≤ 48 karakter berpola
 *      kunci (`isKeyHeaderCell`); (c) berkas yang tidak dapat dibaca sebagai teks UTF-8 (NUL/UTF-16) dan tidak lolos pembaca = pelanggaran (gagal-tertutup). Tabel Markdown: baris judul = baris sebelum
 *      pemisah `---`; hanya `Aksi_diharapkan`, `Wajib_ada`, `Dilarang`. Kalimat biasa yang menyebut kata itu TIDAK dihitung.
 *  K3  Berkas xlsx/xlsm: pembaca lembar yang sama menolak karena kolom/sheet kunci, ATAU nama sheet / sel (≤ 48 karakter, 12 baris pertama) berpola kunci. Berkas xlsx yang tidak dapat dibaca = pelanggaran
 *      (gagal-tertutup: tidak dapat diperiksa).
 *  K4  Hasil harness (`.hasil-uji/`) tidak boleh ter-track/ikut di repository.
 * Yang dibagi dengan pembaca lembar: definisi judul kunci (`isKeyTitle`/`isKeyHeaderCell`), jendela 12 baris, batas 48 karakter untuk teks bebas, dan pembacanya sendiri (K2a/K3a memanggil `parseBlindSheet`).
 * Guard TIDAK menjamin menangkap kunci dengan format sembarang yang tidak berjudul kolom kunci; ia lapisan kedua di atas disiplin D-32/D-33 (kunci di luar repo).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { TestsetError, isKeyHeaderCell, parseBlindSheet } from "../src/modules/ai-testset";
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
const NAME_PENILAIAN = /(^|\/)penilaian-[^/]*\.(md|xlsx|xlsm|csv|tsv|json|pdf|docx|zip|gz)$/i;
const DIR_HASIL_UJI = /^docs\/tahap-4\/hasil-uji\//i;
const NAME_KUNCI_DATA = /(^|\/)[^/]*kunci[^/]*\.(xlsx|xlsm|csv|tsv|json|pdf|docx|zip|gz|png|jpe?g)$/i;
const DELIM = /[,;\t|]/;

function headerCells(line: string): string[] {
  return line.split(DELIM).map((c) => c.trim().replace(/^"|"$/g, "").trim()).filter(Boolean);
}
const normCol = (c: string) => c.normalize("NFKC").toLowerCase().trim().replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, "");
const HEADER_WINDOW = 12; // = jendela pencarian baris judul pada pembaca lembar
const MAX_FREE_TEXT = 48; // = batas teks bebas pada pembaca lembar
const keyCells = (cells: string[]) => cells.filter((c) => c.length <= MAX_FREE_TEXT && isKeyHeaderCell(c));

/** Pembaca lembar YANG SAMA dengan harness: menolak lembar berkolom/sheet kunci. Galat struktur lain (bukan lembar uji) bukan pelanggaran. */
function readerRejectsKey(file: string): boolean | "unreadable" {
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(readFileSync(path.join(root, file))); } catch { return "unreadable"; }
  try { parseBlindSheet(bytes, path.basename(file)); return false; } catch (e) { return e instanceof TestsetError && e.code === "kolom_kunci_ditolak"; }
}

function scanDelimited(file: string, text: string | null) {
  if (readerRejectsKey(file) === true) { add(file, "K2", "pembaca lembar menolak: kolom kunci/penilaian"); return; }
  if (text === null) { add(file, "K2", "tidak dapat dibaca sebagai teks UTF-8 (NUL/UTF-16) dan bukan lembar uji yang sah (gagal-tertutup)"); return; }
  // Baris yang diperiksa: baris 1 dan baris mana pun dalam jendela yang MEMUAT sel "ID" (baris judul lembar uji didahului baris `Model:`/`Pengaturan:`); baris data tidak dihitung.
  const lines = text.split(/\r?\n/, HEADER_WINDOW);
  const isHeaderLike = (cells: string[], i: number) => i === 0 || cells.some((c) => normCol(c) === "id");
  if (lines.some((l, i) => { const cells = headerCells(l); return isHeaderLike(cells, i) && keyCells(cells).length > 0; })) add(file, "K2", `judul kolom kunci pada baris judul (${HEADER_WINDOW} baris pertama)`);
}
/** Tabel Markdown: HANYA tiga judul kolom kunci yang disebut spesifikasi (tabel dokumen lain wajar memakai "Nilai"/"Skor"/"Hasil"); ternormalisasi seperti pembaca lembar. */
const MD_KEY_COLUMNS = new Set(["aksi_diharapkan", "wajib_ada", "dilarang"]);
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
    if (readerRejectsKey(file) === true) add(file, "K3", "pembaca lembar menolak: kolom/sheet kunci atau penilaian");
    for (const s of wb.sheets) {
      if (isKeyHeaderCell(s.name)) add(file, "K3", `nama sheet berpola kunci ("${s.name.slice(0, 40)}")`);
      const g = gridOf(wb, s);
      const hit = g.slice(0, HEADER_WINDOW).some((row) => row.some((v) => typeof v === "string" && v.length <= MAX_FREE_TEXT && isKeyHeaderCell(v)));
      if (hit) add(file, "K3", `sel judul berpola kunci pada sheet "${s.name.slice(0, 40)}"`);
    }
  } catch { add(file, "K3", "bukan xlsx yang sah / tidak dapat diperiksa (gagal-tertutup)"); }
}

// Pemeriksaan NAMA (K1/K4) atas daftar TANPA saringan biner (set-uji-ai-x.pdf/.zip/.gz tetap tertangkap); pemindaian ISI hanya untuk teks dan xlsx.
const files: string[] = (listFiles(root, { includeBinary: true }) as string[]).map(norm);
for (const f of files) {
  const isPointer = f === POINTER;
  if (!isPointer && (NAME_SET_UJI.test(f) || NAME_PENILAIAN.test(f) || DIR_HASIL_UJI.test(f) || NAME_KUNCI_DATA.test(f))) add(f, "K1", "berkas kunci/penilaian tidak boleh ada di repository (D-33)");
  if (/(^|\/)\.hasil-uji\//.test(f)) add(f, "K4", "hasil harness tidak boleh masuk repository");
  if (/\.(xlsx|xlsm)$/i.test(f)) { scanXlsx(f); continue; }
  if (/\.(csv|tsv)$/i.test(f)) { scanDelimited(f, readText(root, f)); continue; }
  if (/\.(md|markdown)$/i.test(f) && !isPointer) { const t = readText(root, f); if (t !== null) scanMarkdownTables(f, t); }
}

if (hits.length) {
  console.error(`GUARD SET UJI (D-33): ${hits.length} pelanggaran`);
  for (const h of hits) console.error(`  ${h.rule} ${h.file} — ${h.note}`);
  console.error("Kunci jawaban set uji hidup di luar repository (docs/tahap-4/KUNCI-UJI-DI-LUAR-REPO.md). Hapus berkas dari commit berikutnya; jangan menulis ulang riwayat (AGENTS §2).");
  process.exit(1);
}
console.log(`Guard set uji (D-33): bersih (${files.length} berkas diperiksa).`);
