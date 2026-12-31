/**
 * @tahap-6 PR R2 / P115-3 (temuan pemeriksaan PR #115, `docs/gates/audit-pr115-2026-12-28.md` §4) — keterangan kill switch pada status follow-up satu percakapan: bukti MURNI dan STATIS (tanpa DB, tanpa browser).
 * Status = Terbukti simulasi bila lulus (analisis sumber + fungsi murni dijalankan); BUKAN bukti perilaku di browser (E2E 3b) dan BUKAN bukti Meta nyata.
 *
 * Kelompok A: `killStatusView` (view-format.ts) memetakan hasil pembacaan ke tiga keadaan yang saling lepas: `tidak_menyala`, `menyala` (dengan tingkatnya), `tidak_terbaca` (pembacaan GAGAL; bukan menyala dan bukan tidak menyala).
 * Kelompok B: bentuk kode: pembaca `readEngagedKillLevels` hanya membaca dan hanya memilih `scope_type`; hanya `view.ts` yang memakainya (penegak tetap `checkAutomation`/`killSwitchSince`); pemanggilan di LUAR transaksi snapshot;
 * panel tidak pernah menulis "Siap" tanpa keterangan; cabang "tidak terbaca" tidak memakai kata "menyala".
 * Putaran 2 (peninjauan RB-1..RB-3): S1 diperkuat (tubuh pembaca dibatasi positif: satu `ex.select(`, tanpa SQL mentah, hanya fungsi pembaca; terbukti lewat mutasi pada berkasnya); S8/S9 = muat ulang GAGAL ⇒ keterangan kill switch dan lencana
 * menjadi "tidak dapat diperiksa" (bukan keadaan lama sebagai pasti); U7 = kalimat "menyala" tidak menjanjikan secara mutlak.
 * Data sintetis; tanpa data pelanggan.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
/** Tanpa komentar (blok, JSX, baris): hanya kode dan teks UI yang diperiksa. */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

const KILL_SWITCH = "src/modules/kill-switch/index.ts";
const VIEW = "src/modules/follow-up/view.ts";
const TYPES = "src/modules/follow-up/view-types.ts";
const PANEL = "src/components/follow-up-panel.tsx";
const SETTINGS = "src/components/follow-up-settings.tsx";

type Read = { readable: true; levels: readonly string[] } | { readable: false };
type KillStatus = { state: "tidak_menyala" | "menyala" | "tidak_terbaca"; levels: string[]; levelLabels: string[]; label: string };
type Fmt = { killStatusView: (r: Read) => KillStatus };

/** Memuat view-format.ts. Fungsi belum ada ⇒ GAGAL pada asersi (pesan jelas), bukan galat impor yang samar. */
async function fmt(): Promise<Fmt> {
  const m = (await import("@/modules/follow-up/view-format")) as unknown as Partial<Fmt>;
  expect(typeof m.killStatusView, "`killStatusView` belum diekspor dari src/modules/follow-up/view-format.ts (P115-3)").toBe("function");
  return m as Fmt;
}

// Teks yang dipatok PERSIS (tidak disalin dari konstanta: bila konstanta berubah, tes ini yang memaksa perubahan disengaja).
const CLEAR = "Kill switch: tidak ada yang menyala untuk follow-up chat ini saat status dimuat (global, channel, fitur follow-up, chat ini).";
const ENGAGED = "Follow-up chat ini DIHENTIKAN oleh kill switch yang tercantum. Sistem memeriksa kill switch tepat sebelum tiap pengiriman, sehingga follow-up tidak dikirim selama kill switch itu menyala (pengiriman yang sudah melewati pemeriksaan terakhir beberapa detik sebelum kill switch dinyalakan masih dapat selesai), walau jadwal di panel ini masih tertulis menunggu. Sistem dirancang membatalkan jadwal itu pada pemeriksaan berikutnya dan tidak menghidupkannya kembali walau kill switch dilepas (bergantung pada pekerja yang berjalan dan jam server yang sinkron); kill switch hanya dilepas manual oleh pengelola kill switch.";
const UNREADABLE = "Kill switch: tidak dapat diperiksa saat ini, jadi panel belum dapat memastikan apakah follow-up chat ini sedang dihentikan. Coba muat ulang.";

describe("@tahap-6 P115-3 keterangan kill switch (unit): pemetaan murni, bentuk kode, dan panel", () => {
  // ───────────────────────────── Kelompok A: fungsi murni ─────────────────────────────
  it("U1: tidak ada yang menyala ⇒ `tidak_menyala` dengan kalimat 'tidak ada yang menyala … saat status dimuat'; tanpa tingkat", async () => {
    const { killStatusView } = await fmt();
    expect(killStatusView({ readable: true, levels: [] })).toEqual({ state: "tidak_menyala", levels: [], levelLabels: [], label: CLEAR });
  });

  it("U2: kode tingkat basis data dipetakan ke kode tampilan (`feature` ⇒ `fitur`) dengan label yang SAMA dengan label alasan batal ('Kill switch menyala (…)')", async () => {
    const { killStatusView } = await fmt();
    const one = (db: string) => killStatusView({ readable: true, levels: [db] });
    expect(one("global")).toEqual({ state: "menyala", levels: ["global"], levelLabels: ["Kill switch menyala (global)"], label: ENGAGED });
    expect(one("channel")).toEqual({ state: "menyala", levels: ["channel"], levelLabels: ["Kill switch menyala (channel)"], label: ENGAGED });
    expect(one("feature")).toEqual({ state: "menyala", levels: ["fitur"], levelLabels: ["Kill switch menyala (fitur follow-up)"], label: ENGAGED });
    expect(one("chat")).toEqual({ state: "menyala", levels: ["chat"], levelLabels: ["Kill switch menyala (chat ini)"], label: ENGAGED });
  });

  it("U3: beberapa tingkat ⇒ urutan TETAP global, channel, fitur, chat (tidak bergantung urutan masukan); duplikat dan cakupan tak dikenal dibuang", async () => {
    const { killStatusView } = await fmt();
    const r = killStatusView({ readable: true, levels: ["chat", "feature", "feature", "channel", "global", "bukan_tingkat", "pemeriksaan_gagal"] });
    expect(r.state).toBe("menyala");
    expect(r.levels).toEqual(["global", "channel", "fitur", "chat"]);
    expect(r.levelLabels).toEqual(["Kill switch menyala (global)", "Kill switch menyala (channel)", "Kill switch menyala (fitur follow-up)", "Kill switch menyala (chat ini)"]);
    // hanya cakupan tak dikenal ⇒ tidak ada yang dapat ditampilkan sebagai menyala
    expect(killStatusView({ readable: true, levels: ["bukan_tingkat"] })).toEqual({ state: "tidak_menyala", levels: [], levelLabels: [], label: CLEAR });
  });

  it("U4: pembacaan GAGAL ⇒ `tidak_terbaca`: BUKAN menyala dan BUKAN tidak menyala; tanpa kata 'menyala'/'DIHENTIKAN'; tanpa tingkat", async () => {
    const { killStatusView } = await fmt();
    const r = killStatusView({ readable: false });
    expect(r).toEqual({ state: "tidak_terbaca", levels: [], levelLabels: [], label: UNREADABLE });
    expect(JSON.stringify(r)).not.toMatch(/menyala|dihentikan oleh/i);
    expect(r.label).not.toMatch(/tidak ada yang menyala/i); // juga bukan klaim "bersih"
  });

  it("U5: teks keterangan jujur (AGENTS §4): tanpa kata utuh 'aktif'/'lulus'/'terhubung', tanpa id (UUID) dan tanpa kata 'alasan' (alasan bebas tidak pernah ikut)", async () => {
    const { killStatusView } = await fmt();
    const all: KillStatus[] = [killStatusView({ readable: true, levels: [] }), killStatusView({ readable: true, levels: ["global", "channel", "feature", "chat"] }), killStatusView({ readable: false })];
    const texts = all.flatMap((s) => [s.label, ...s.levelLabels]);
    expect(texts.length).toBe(3 + 4);
    for (const t of texts) {
      expect(t, t).not.toMatch(/\b(?:aktif|lulus|terhubung)\b/i);
      expect(t, t).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      expect(t, t).not.toMatch(/\balasan\b/i);
    }
  });

  it("U6: bentuk persis empat kunci {label, levelLabels, levels, state} pada ketiga keadaan; `levels` dan `levelLabels` sejajar", async () => {
    const { killStatusView } = await fmt();
    for (const r of [killStatusView({ readable: true, levels: [] }), killStatusView({ readable: true, levels: ["feature", "chat"] }), killStatusView({ readable: false })]) {
      expect(Object.keys(r).sort()).toEqual(["label", "levelLabels", "levels", "state"]);
      expect(r.levelLabels).toHaveLength(r.levels.length);
    }
  });

  it("U7 (RB-3, putaran 2): kalimat 'menyala' tidak menjanjikan secara MUTLAK: berbunyi 'dirancang', menyebut syarat pekerja yang berjalan dan jam server yang sinkron, tanpa kata jaminan; bentuk lama ('Sistem membatalkan … tanpa syarat') tidak ada lagi", async () => {
    const { killStatusView } = await fmt();
    const { label } = killStatusView({ readable: true, levels: ["chat"] });
    expect(label).toContain("Sistem dirancang membatalkan jadwal itu pada pemeriksaan berikutnya dan tidak menghidupkannya kembali walau kill switch dilepas (bergantung pada pekerja yang berjalan dan jam server yang sinkron);");
    expect(label).not.toMatch(/Sistem membatalkan jadwal itu/); // bentuk lama tanpa syarat
    expect(label).not.toMatch(/\b(?:pasti|selalu|dijamin|menjamin|tidak akan pernah)\b/i);
    // klaim pemeriksaan sebelum kirim (kontrak inti #7) tetap ada, tetapi tidak mutlak: pengiriman yang sudah melewati pemeriksaan terakhir sebelum kill switch dinyalakan dapat selesai (R2B-1; ADR-0040 §5)
    expect(label).toContain("Sistem memeriksa kill switch tepat sebelum tiap pengiriman, sehingga follow-up tidak dikirim selama kill switch itu menyala (pengiriman yang sudah melewati pemeriksaan terakhir beberapa detik sebelum kill switch dinyalakan masih dapat selesai)");
    expect(label).not.toContain("Tidak ada follow-up yang dikirim selama kill switch itu menyala"); // bentuk lama (mutlak)
  });

  // ───────────────────────────── Kelompok B: bentuk kode ─────────────────────────────
  /** Badan fungsi dari `export async function <name>(` sampai penutup `}` di kolom 0. */
  const fnBody = (src: string, name: string) => {
    const i = src.indexOf(`export async function ${name}(`);
    expect(i, `${name} ada di ${KILL_SWITCH} (P115-3)`).toBeGreaterThanOrEqual(0);
    return src.slice(i, src.indexOf("\n}\n", i));
  };

  it("S1: `readEngagedKillLevels` HANYA membaca, memilih HANYA `scope_type` (tanpa alasan, id, pelaku, waktu), galat baca ⇒ `{ readable: false }`, di akhir berkas, tanpa kata terlarang modul kill-switch", () => {
    const src = read(KILL_SWITCH);
    const body = fnBody(src, "readEngagedKillLevels");
    const code = strip(body);
    expect(code).not.toMatch(/\.(insert|update|delete|set)\(|\bsetKillSwitch\b|\bengageKillSwitchBySystem\b|\bapplyKillSwitch\b|writeAudit/);
    expect(code).toMatch(/\.select\(\{ scopeType: killSwitches\.scopeType \}\)/); // proyeksi satu kolom
    expect(code).not.toMatch(/\.select\(\)|killSwitches\.(?:reason|engagedBy|engagedAt|releasedBy|releasedAt|updatedAt|id)\b/); // alasan bebas, pelaku, dan waktu tidak dibaca sama sekali; `scopeRef` hanya dipakai menyaring (where), bukan dipilih
    expect(code).toMatch(/eq\(killSwitches\.engaged, true\)/); // hanya yang SEDANG menyala (tanpa riwayat)
    expect(code).toMatch(/catch \{\s*return \{ readable: false \};\s*\}/);
    expect(code).not.toMatch(/blocked:/); // BUKAN pemeriksaan keselamatan: tidak memakai bentuk hasil penegak
    expect(code).not.toMatch(/engaged: false/);
    // di akhir berkas (sesudah `getEngagedKillSwitches`): tes lain mengiris berkas ini di antara fungsi-fungsi sebelumnya
    expect(src.indexOf("export async function readEngagedKillLevels(")).toBeGreaterThan(src.indexOf("export async function getEngagedKillSwitches("));
    // tes arsitektur memindai seluruh berkas: tanpa timer/penjadwal/kedaluwarsa
    expect(src).not.toMatch(/setTimeout|setInterval|cron|schedule|expires|ttl/i);
    // tingkat tampilan = tingkat basis data yang dibaca penegak
    expect(src).toMatch(/KILL_LEVELS = \["global", "channel", "feature", "chat"\] as const/);

    // RB-1 (putaran 2): penulisan lewat SQL mentah atau pemanggilan penulis lain TIDAK boleh lolos. Daftar tolak di atas hanya mengenali bentuk ORM, sehingga di bawah ini TUBUH fungsi (sesudah tanda tangan)
    // dibatasi secara positif: SATU pemakaian executor `ex`, yaitu SATU `ex.select(`; tanpa SQL mentah/pernyataan tulis; dan hanya fungsi dari daftar boleh yang dipanggil (penulis modul lain, mis. `setChannelKillSwitch`, tertangkap).
    const SIG = "): Promise<KillLevelsRead> {";
    expect(code.indexOf(SIG), "tanda tangan `readEngagedKillLevels` berubah: sesuaikan penjaga ini dengan sengaja").toBeGreaterThan(0);
    const inner = code.slice(code.indexOf(SIG) + SIG.length);
    expect(inner.match(/\bex\b/g) ?? [], "executor `ex` dipakai tepat sekali dalam tubuh fungsi").toHaveLength(1);
    expect(count(inner, /\bex\.select\(/g), "satu-satunya pemanggilan pada `ex` adalah `ex.select(`").toBe(1);
    expect(inner, "tanpa SQL mentah atau pernyataan tulis").not.toMatch(/\bexecute\b|\bsql\b|\braw\b|\b(?:insert|update|delete|truncate|alter|drop|upsert|merge)\b/i);
    const called = [...new Set([...inner.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1]!))].sort();
    const ALLOWED = ["and", "eq", "filter", "for", "from", "has", "if", "map", "or", "push", "select", "where"];
    expect(called.filter((c) => !ALLOWED.includes(c)), "tubuh hanya memanggil fungsi pembaca/penyusun kondisi").toEqual([]);
  });

  it("S2: satu-satunya berkas di src/ yang memakai `readEngagedKillLevels` selain definisinya adalah src/modules/follow-up/view.ts; penegak (runner, schedule, automation, adapter WhatsApp) tidak", () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : []; });
    const users = walk(path.join(root, "src")).filter((f) => /\breadEngagedKillLevels\b/.test(readFileSync(f, "utf8"))).map((f) => path.relative(root, f).replaceAll("\\", "/")).sort();
    expect(users).toEqual([KILL_SWITCH, VIEW].sort());
    for (const f of ["src/modules/follow-up/runner.ts", "src/modules/follow-up/schedule.ts"]) expect(read(f), f).not.toMatch(/readEngagedKillLevels/);
    // penegak tetap memakai pemeriksaan yang fail-closed
    expect(strip(read("src/modules/follow-up/runner.ts"))).toMatch(/killSwitchSince\(/);
    expect(strip(read("src/modules/follow-up/schedule.ts"))).toMatch(/checkAutomation\(/);
  });

  it("S3: di `view.ts` pembacaan ada DI LUAR transaksi snapshot (galat baca di dalam transaksi `repeatable read` akan memutus seluruh status), dengan channel/fitur/chat milik percakapan, lewat `killStatusView`, dan hasilnya dikembalikan sebagai `killStatus`", () => {
    const view = strip(read(VIEW));
    const start = view.indexOf("export async function getConversationFollowUp(");
    const body = view.slice(start, view.indexOf("\n}\n", start));
    expect(start).toBeGreaterThanOrEqual(0);
    const txOpen = body.indexOf(".transaction(async (tx) =>");
    const txClose = body.indexOf('{ isolationLevel: "repeatable read", accessMode: "read only" }', txOpen);
    expect(txOpen).toBeGreaterThan(0);
    expect(txClose).toBeGreaterThan(txOpen);
    const call = body.indexOf("readEngagedKillLevels(");
    expect(call, "pembacaan ada di getConversationFollowUp").toBeGreaterThan(0);
    expect(call > txClose || call < txOpen, "pembacaan DI LUAR blok transaksi").toBe(true);
    expect(call, "dibaca SESUDAH snapshot supaya tidak lebih basi daripada jadwal yang tampil").toBeGreaterThan(txClose);
    expect(count(body, /readEngagedKillLevels\(/g)).toBe(1);
    expect(body).toMatch(/readEngagedKillLevels\(\{ channelId: conv\.channelId, feature: FU_KILL_FEATURE, chatId: conv\.id \}, db\)/);
    expect(body).toMatch(/killStatusView\(await readEngagedKillLevels\(/);
    expect(body.slice(body.lastIndexOf("return {")), "objek kembalian memuat killStatus").toMatch(/\bkillStatus\b/);
    // impor dari modul kill-switch hanya pembaca ini (view.ts tidak menulis dan tidak memakai penegak)
    const imp = [...view.matchAll(/import \{([^}]*)\} from "@\/modules\/kill-switch"/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim()).filter(Boolean));
    expect(imp).toEqual(["readEngagedKillLevels"]);
  });

  it("S4: panel — 'Siap' tidak pernah tampil sendirian: pola lama tanpa syarat TIDAK ada; 'Siap' utuh hanya pada cabang `tidak_menyala` di `ReadyBadge`; dua cabang lain menyebut kill switch; panel tidak menyentuh alasan bebas/id/pelaku/waktu", () => {
    const p = strip(read(PANEL));
    expect(p).not.toMatch(/view\.team\.ready \? <Badge kind="ok">Siap<\/Badge>/);
    expect(count(p, /Siap<\/Badge>/g)).toBe(1);
    const rb = p.slice(p.indexOf("function ReadyBadge("));
    expect(rb.length).toBeGreaterThan(50);
    expect(rb).toMatch(/k\.state === "tidak_menyala"\) return <Badge kind="ok">Siap<\/Badge>/);
    expect(p).toContain("Siap, tetapi ditahan kill switch");
    expect(p).toContain("Siap, kill switch tidak dapat diperiksa");
    expect(p).toMatch(/<ReadyBadge k=\{killShown\(view\.killStatus, loadErr\)\} \/>/); // RB-2: lewat `killShown` (muat ulang gagal ⇒ tidak dapat diperiksa)
    expect(p).not.toMatch(/\.reason\b|scopeRef|engagedAt|engagedBy/);
    // jawaban server tanpa `killStatus` ditolak (galat "tidak terbaca") sehingga "Siap" tidak pernah tampil tanpa data kill switch
    expect(p).toMatch(/d\.killStatus && typeof d\.killStatus\.state === "string"/);
  });

  it("S5: panel — cabang 'tidak terbaca' netral: bukan 'error'/'bad', tidak memuat kata 'menyala', ada tombol bertipe 'Coba lagi'; cabang 'menyala' = peringatan merah role=alert yang menampilkan label dan daftar tingkat dari server", () => {
    const p = strip(read(PANEL));
    const kb = p.slice(p.indexOf("function KillBlock("), p.indexOf("function ReadyBadge("));
    expect(kb.length).toBeGreaterThan(100);
    const iE = kb.indexOf('k.state === "menyala"');
    const iU = kb.indexOf('k.state === "tidak_terbaca"');
    const iC = kb.indexOf("return <p className=");
    expect([iE, iU, iC].every((i) => i >= 0) && iE < iU && iU < iC, "tiga cabang KillBlock berurutan: menyala, tidak_terbaca, bersih").toBe(true);
    const engaged = kb.slice(iE, iU);
    const unreadable = kb.slice(iU, iC);
    expect(unreadable).toMatch(/<Notice kind="warn">/);
    expect(unreadable).not.toMatch(/kind="error"|kind="bad"/);
    expect(unreadable).not.toMatch(/menyala/i);
    expect(unreadable).toMatch(/\{onRetry && <button type="button" className="link small" onClick=\{onRetry\}>Coba lagi<\/button>\}/); // RB-2: tanpa tombol kedua bila galat muat sudah punya "Coba lagi"
    expect(engaged).toMatch(/<Notice kind="error">\{k\.label\}/);
    expect(engaged).toMatch(/k\.levelLabels\.map\(/);
    expect(p).toMatch(/aria-label="Status kill switch follow-up chat ini"/);
    // blok dipasang di ActivePanel dengan data dari server dan "Coba lagi" memuat ulang status
    expect(p).toMatch(/<KillBlock k=\{killShown\(view\.killStatus, loadErr\)\} onRetry=\{loadErr \? undefined : \(\) => void load\(\)\} \/>/);
    // panel tidak menerjemahkan keadaan sendiri: teks datang dari server
    expect(kb).not.toMatch(/DIHENTIKAN|tidak ada yang menyala|tidak dapat diperiksa saat ini/);
  });

  type ShownFn = (k: KillStatus, loadErr: string | null) => KillStatus;
  /** Sumber fungsi murni `killShown` dari panel (dari `function killShown(` sampai `}` di kolom 0). Belum ada ⇒ GAGAL pada asersi dengan pesan jelas. */
  const killShownSource = () => {
    const raw = /^function killShown\([\s\S]*?^\}$/m.exec(read(PANEL));
    expect(raw, "fungsi `killShown` belum ada di src/components/follow-up-panel.tsx (RB-2)").not.toBeNull();
    return raw![0];
  };
  const loadKillShown = (): ShownFn => new Function(`${ts.transpileModule(killShownSource(), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}\nreturn killShown;`)() as ShownFn;

  it("S8 (RB-2, putaran 2): muat ulang GAGAL padahal `view` lama ada ⇒ keterangan kill switch dan lencana TIDAK menyatakan keadaan lama sebagai pasti: `killShown` (dijalankan dari sumber) mengubah ketiga keadaan menjadi 'tidak dapat diperiksa' netral", () => {
    const killShown = loadKillShown();
    const states: KillStatus[] = [
      { state: "tidak_menyala", levels: [], levelLabels: [], label: CLEAR },
      { state: "menyala", levels: ["chat"], levelLabels: ["Kill switch menyala (chat ini)"], label: ENGAGED },
      { state: "tidak_terbaca", levels: [], levelLabels: [], label: UNREADABLE },
    ];
    for (const k of states) {
      expect(killShown(k, null), `tanpa galat muat (${k.state}): dipakai apa adanya`).toBe(k);
      const s = killShown(k, "Koneksi terputus. Status follow-up belum dimuat.");
      expect(s.state, `galat muat (${k.state}) ⇒ tidak_terbaca`).toBe("tidak_terbaca");
      expect(Object.keys(s).sort()).toEqual(["label", "levelLabels", "levels", "state"]);
      expect(s.levels).toEqual([]);
      expect(s.levelLabels).toEqual([]);
      expect(s.label).toMatch(/Kill switch: tidak dapat diperiksa karena status gagal dimuat ulang/);
      expect(JSON.stringify(s), "netral: tanpa kata 'menyala' dan tanpa 'dihentikan oleh'").not.toMatch(/menyala|dihentikan oleh/i);
      expect(s.label).not.toMatch(/\b(?:aktif|lulus|terhubung)\b/i);
    }
  });

  it("S9 (RB-2): fungsi `killShown` murni; panel memakainya pada KEDUANYA (`KillBlock` dan `ReadyBadge`) dan TIDAK ada pemakaian `view.killStatus` lain; `loadErr` hanya dibersihkan bersama penggantian `view`", () => {
    const fn = strip(killShownSource());
    expect(fn).not.toMatch(/\bapi\b|\bset[A-Z]\w*\(|\buse[A-Z]\w*\(|\bfetch\(|new Date\(|Intl\./);
    const p = strip(read(PANEL));
    expect(count(p, /\bview\.killStatus\b/g), "setiap pemakaian `view.killStatus`").toBe(2);
    expect(count(p, /killShown\(view\.killStatus, loadErr\)/g), "keduanya lewat killShown").toBe(2);
    // `loadErr` terisi sejak muat ulang gagal sampai muat ulang BERHASIL: pembersihnya hanya satu dan berada di cabang yang mengganti `view`
    expect(count(p, /setLoadErr\(null\)/g)).toBe(1);
    expect(p).toMatch(/setView\(d\); setLoadedAt\(new Date\(\)\); setLoadErr\(null\); setOff\(false\);/);
  });

  it("S6: halaman pengaturan menjelaskan satu kalimat statis bahwa 'Siap' bukan jaminan terkirim (kill switch global, fitur follow-up, channel, atau chat), tanpa kata terlarang dan tanpa data dinamis", () => {
    const s = strip(read(SETTINGS));
    expect(s).toMatch(/Itu bukan jaminan follow-up sedang terkirim: kill switch global, fitur follow-up, channel, atau chat menghentikannya walau tim Siap\./);
    expect(s).toMatch(/spanduk merah di inbox menampilkan kill switch global, fitur, dan channel/);
    // kalimat itu berada di bagian "Tim dan teks", bukan di kartu tim
    expect(s.indexOf("Itu bukan jaminan follow-up sedang terkirim")).toBeGreaterThan(s.indexOf('id="fu-teams-h"'));
    expect(s.indexOf("Itu bukan jaminan follow-up sedang terkirim")).toBeLessThan(s.indexOf("function TeamCard("));
    expect(s).not.toMatch(/killStatus/); // tanpa keterangan dinamis di halaman ini (usulan rencana 2.6)
  });

  it("S7: `view-types.ts` tetap tanpa impor; `FOLLOW_UP_KILL_LEVELS` = global, channel, fitur, chat; `ConversationFollowUpView` memuat `killStatus: FollowUpKillStatusView` dengan tiga keadaan; bidang BUKAN bernama `killSwitches`", async () => {
    const t = strip(read(TYPES));
    expect(t).not.toMatch(/^\s*import\b/m);
    const m = (await import("@/modules/follow-up/view-types")) as unknown as { FOLLOW_UP_KILL_LEVELS?: readonly string[] };
    expect(m.FOLLOW_UP_KILL_LEVELS, "`FOLLOW_UP_KILL_LEVELS` belum diekspor dari view-types.ts (P115-3)").toBeDefined();
    expect([...(m.FOLLOW_UP_KILL_LEVELS ?? [])]).toEqual(["global", "channel", "fitur", "chat"]);
    expect(t).toMatch(/killStatus: FollowUpKillStatusView;/);
    expect(t).toMatch(/state: "tidak_menyala" \| "menyala" \| "tidak_terbaca";/);
    expect(t).not.toMatch(/killSwitches/); // tes statis batal-kontrol melarang token itu di modul follow-up
  });
});
