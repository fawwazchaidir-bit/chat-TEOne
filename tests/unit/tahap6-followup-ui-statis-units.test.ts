/**
 * @tahap-6 PR B2 (ADR-0048) — bukti STATIS atas UI follow-up: panel percakapan (`follow-up-panel.tsx`), halaman pengaturan (`follow-up-settings.tsx` + `app/(app)/follow-up/page.tsx`), menu (`layout.tsx`), dan pemasangan di inbox
 * (`inbox-app.tsx`: panel + chip filter). Status = DIRANCANG sebagai bukti simulasi (analisis sumber, tanpa DB, tanpa browser); BUKAN bukti perilaku di browser (uji Playwright ada di tests/e2e/tahap6-followup-ui.spec.ts) dan BUKAN bukti Meta nyata.
 * Yang dijaga di sini: flag `follow_up` dan izin dihitung di SERVER lalu hanya dicerminkan (flag mati ⇒ "Belum tersedia" dan tanpa permintaan jaringan; tombol aksi tersembunyi tanpa `followup.control`); komponen klien tidak memuat modul server
 * dan hanya mengimpor dari `view-types` (tipe dan konstanta murni: panel dan halaman pengaturan memakai `import type`; inbox-app mengimpor konstanta filter dan tipenya); setiap endpoint yang dipanggil UI adalah route nyata dengan metode yang diekspor; payload mutasi memakai bidang yang benar (PATCH hanya field yang berubah); teks berbahasa Indonesia tanpa klaim
 * "lulus"/"terhubung"; menu nyata hanya bila flag menyala DAN izin ada; filter inbox memakai `FOLLOW_UP_INBOX_FILTERS`; teks halaman "Belum tersedia" dan baris status modul tidak basi.
 * Putaran perbaikan (peninjauan PR B2): U-01 teks penerapan pengaturan, U-02 status satu kalimat di tiga permukaan, U-03 `refreshKey` + "Dimuat pukul", U-04 riwayat versi dimuat ulang sesudah simpan, U-05 filter inbox mengikuti nav server,
 * U-06 pengelolaan fokus, U-07 bantuan frasa opt-out, dan menu tanpa entri "Belum tersedia" yang sesat saat flag menyala.
 * PR P115-1/P115-2 (ADR-0050): token versi `expectedVersion` + muat ulang saat 409 `FOLLOW_UP_SETTINGS_STALE`, dan konfirmasi inline sebelum frasa BAWAAN dihapus (+ `acknowledgeRemovedDefaults` dan "Pulihkan frasa bawaan (N)").
 * Putaran 2 (peninjauan PR P115-1/2): U-R1 teks konfirmasi/catatan tetap/butir D-67 jujur soal tombol balasan cepat template dan pemindaian pesan lama, U-R2 `version` diperbarui dari jawaban PATCH (simpan kedua tidak stale palsu),
 * U-R3 "Pulihkan frasa bawaan (N)" mengembalikan frasa ke POSISINYA (fungsi murni `restoreMissingDefaults` diuji PERILAKUNYA: sumber fungsi diambil dari komponen lalu dijalankan, bukan salinan).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { MODULE_STATUS } from "@/modules/feature-flags/module-status";
import { DEFAULT_SETTINGS } from "@/modules/follow-up/constants";
import { FOLLOW_UP_INBOX_FILTERS } from "@/modules/follow-up/view-types";

const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
/** Tanpa komentar (blok, JSX, baris): hanya kode dan teks UI yang diperiksa. */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
/** Pernyataan impor utuh (satu baris) dari kode tanpa komentar: [seluruh baris, path]. */
const importStatements = (s: string) => [...s.matchAll(/(?:^|\n)\s*(import\b[^;\n]*?\bfrom\s+"([^"]+)";?)/g)].map((m) => [m[1]!, m[2]!] as const);

const PANEL = "src/components/follow-up-panel.tsx";
const SETTINGS = "src/components/follow-up-settings.tsx";
const PAGE = "src/app/(app)/follow-up/page.tsx";
const LAYOUT = "src/app/(app)/layout.tsx";
const INBOX = "src/components/inbox-app.tsx";
const SHELL = "src/components/app-shell.tsx";
const TYPES = "src/modules/follow-up/view-types.ts";
const COMPONENTS = [PANEL, SETTINGS];
const code: Record<string, string> = Object.fromEntries([...COMPONENTS, PAGE, LAYOUT, INBOX, SHELL].map((f) => [f, strip(read(f))]));
/** Teks tampilan tanpa kunci status `aktif` pada peta status jadwal (kosakata kontrak server, bukan teks yang dilihat pengguna). */
const visibleCode = (f: string) => code[f]!.replace(/^const SCHEDULE_STATUS[^\n]*$/m, "");

describe("@tahap-6 UI follow-up statis: berkas, 'use client', dan batas modul", () => {
  it("komponen ada dan 'use client' (klien murni); halaman server tidak 'use client' dan dinamis (flag/izin dihitung per permintaan)", () => {
    for (const f of COMPONENTS) {
      expect(existsSync(path.join(root, f)), f).toBe(true);
      expect(read(f).startsWith('"use client";'), f).toBe(true);
    }
    expect(read(PAGE).startsWith('"use client"')).toBe(false);
    expect(code[PAGE]).toMatch(/export const dynamic = "force-dynamic";/);
  });

  it("impor komponen klien: hanya react, ./ui, ./client, dan TIPE dari '@/modules/follow-up/view-types' (`import type`) — tanpa barrel follow-up, DB, env, http server, node:*", () => {
    for (const f of COMPONENTS) {
      const imps = importStatements(code[f]!);
      expect(imps.length, f).toBeGreaterThan(0);
      for (const [stmt, from] of imps) {
        if (["react", "./ui", "./client"].includes(from)) continue;
        expect(from, `${f} mengimpor ${from}`).toBe("@/modules/follow-up/view-types");
        expect(stmt, `${f}: impor dari view-types harus 'import type'`).toMatch(/^import type \{/);
      }
      expect(code[f], f).not.toMatch(/from\s+"(?:node:|drizzle-orm|pg"|next\/headers|server-only|@\/db|@\/lib\/)/);
      expect(code[f], f).not.toMatch(/\brequire\(|process\.env/);
      expect(code[f], f).not.toMatch(/from\s+"@\/modules\/follow-up"/); // barrel modul server (memuat DB/worker) tidak boleh masuk ke klien
    }
  });

  it("inbox-app: satu-satunya impor dari modul follow-up adalah '@/modules/follow-up/view-types' (berkas murni); komponen panel diimpor dari './follow-up-panel'", () => {
    const fromFu = importStatements(code[INBOX]!).filter(([, from]) => from.includes("follow-up"));
    expect(fromFu.map(([, from]) => from).sort()).toEqual(["./follow-up-panel", "@/modules/follow-up/view-types"]);
    expect(code[INBOX]).toMatch(/import \{ FOLLOW_UP_INBOX_FILTERS, type FollowUpInboxFilter \} from "@\/modules\/follow-up\/view-types";/);
  });

  it("view-types.ts tidak mengimpor apa pun (aman untuk klien dan server) dan memuat nilai filter yang SAMA dengan yang dipakai UI", () => {
    const t = strip(read(TYPES));
    expect(t).not.toMatch(/^\s*import\b/m);
    expect([...FOLLOW_UP_INBOX_FILTERS]).toEqual(["terjadwal", "optout"]);
  });

  it("tanpa innerHTML, eval, window.confirm (konfirmasi memakai tombol di dalam aplikasi), dan tanpa perhitungan zona waktu di klien (label waktu datang dari server)", () => {
    for (const f of COMPONENTS) {
      expect(code[f], f).not.toMatch(/innerHTML|dangerouslySetInnerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/);
      expect(code[f], f).not.toMatch(/window\.confirm|\bconfirm\(/);
    }
    // Halaman pengaturan tidak memakai Date/Intl sama sekali. Panel hanya memakai SATU jam perangkat (`new Date()` tanpa argumen) yang diformat dengan Intl pada zona organisasi dari respons server —
    // penanda kesegaran "Dimuat pukul …" (U-03), BUKAN label jadwal; semua label jadwal/langkah/alasan tetap datang dari server.
    expect(code[SETTINGS], SETTINGS).not.toMatch(/new Date\(|toLocale|Intl\./);
    const p = code[PANEL]!;
    expect(p).not.toMatch(/toLocale|new Date\([^)]/);
    expect(count(p, /new Date\(\)/g)).toBe(1);
    expect(count(p, /Intl\./g)).toBe(1);
    expect(p).toMatch(/new Intl\.DateTimeFormat\("en-GB", \{ timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" \}\)\.formatToParts\(d\)/);
    expect(p).toMatch(/clockLabel\(loadedAt, view\.timezone\)/); // zona = `timezone` dari respons server, bukan tebakan klien
    expect(p).toMatch(/\} catch \{ return null; \}/); // zona tak dikenal ⇒ penanda dihilangkan, tidak melempar galat render
  });

  it("semua <button> bertipe eksplisit (type=\"button\", kecuali satu tombol kirim pada form pengaturan): tidak ada submit tersirat; panel tidak memuat <form> (komposer inbox punya form sendiri)", () => {
    for (const f of COMPONENTS) expect(code[f], f).not.toMatch(/<button\b(?! type=")/);
    expect(code[PANEL]).not.toMatch(/<form\b|type="submit"|onSubmit=/);
    expect(count(code[SETTINGS]!, /<button type="submit"/g)).toBe(1);
    expect(count(code[SETTINGS]!, /<form\b/g)).toBe(1);
    expect(code[SETTINGS]).toMatch(/<form onSubmit=\{save\}/);
  });
});

describe("@tahap-6 UI follow-up statis: flag dan izin dihitung di SERVER; flag mati ⇒ 'Belum tersedia' tanpa permintaan jaringan", () => {
  it("halaman: flag `follow_up` diperiksa dulu (mati ⇒ PageHeader + NotAvailable + penjelasan flag, komponen pengelola TIDAK dirender), lalu izin followup.manage (tanpa ⇒ Denied), baru <FollowUpSettings />", () => {
    const c = code[PAGE]!;
    const flag = c.indexOf('isFeatureEnabled("follow_up")');
    const perm = c.indexOf('ctx.perms.can("followup.manage")');
    const render = c.indexOf("<FollowUpSettings />");
    expect(flag).toBeGreaterThan(-1);
    expect(perm).toBeGreaterThan(flag);
    expect(render).toBeGreaterThan(perm);
    expect(count(c, /<FollowUpSettings\b/g)).toBe(1);
    const offBranch = c.slice(flag, perm);
    expect(offBranch).toMatch(/<NotAvailable stage=\{6\} \/>/);
    expect(offBranch).toMatch(/feature flag <code className="mono">follow_up<\/code>/);
    expect(offBranch).toMatch(/return \(/); // cabang flag mati langsung mengembalikan (tidak sampai ke komponen pengelola)
    expect(offBranch).not.toMatch(/<FollowUpSettings/);
    expect(c.slice(perm, render)).toMatch(/<Denied what="pengaturan follow-up otomatis" \/>/);
    expect(c).toMatch(/await requireFull\(\)/);
  });

  it("panel: `enabled=false` ⇒ hanya kartu 'Belum tersedia' (<Off />); komponen yang memuat data (useApi/useEffect/GET) hanya ada di ActivePanel — jadi tidak ada permintaan jaringan ke .../follow-up saat flag mati", () => {
    const c = code[PANEL]!;
    const head = c.slice(c.indexOf("export function FollowUpPanel"), c.indexOf("function Off()"));
    expect(head).toMatch(/if \(!enabled\) return <Off \/>;/);
    expect(head).toMatch(/return <ActivePanel conversationId=\{conversationId\} canControl=\{canControl\} refreshKey=\{refreshKey\} \/>;/);
    expect(head).not.toMatch(/useApi|useEffect|api<|fetch\(|\/api\/v1\//);
    const off = c.slice(c.indexOf("function Off()"), c.indexOf("function ScheduleBlock"));
    expect(off).toMatch(/<NotAvailable stage=\{6\} \/>/);
    expect(off).not.toMatch(/useApi|useEffect|api<|fetch\(|\/api\/v1\//);
    expect(count(c, /useApi\(\)/g)).toBe(1);
    expect(c.indexOf("/api/v1/")).toBeGreaterThan(c.indexOf("function ActivePanel"));
  });

  it("panel dan halaman pengaturan memperlakukan 404 FEATURE_DISABLED dari server sebagai 'Belum tersedia' (bukan galat biasa): panel pada pemuatan dan aksi; pengaturan pada pengaturan dan daftar tim", () => {
    expect(count(code[PANEL]!, /r\.status === 404 && r\.error\.code === "FEATURE_DISABLED"/g)).toBe(2);
    expect(count(code[SETTINGS]!, /r\.status === 404 && r\.error\.code === "FEATURE_DISABLED"/g)).toBe(2);
    expect(code[PANEL]).toMatch(/if \(off\) return <Off \/>;/);
    expect(code[SETTINGS]).toMatch(/if \(off\) return <div className="card"><p><NotAvailable stage=\{6\} \/>/);
  });

  it("UI tidak memutuskan flag atau izin sendiri: tanpa isFeatureEnabled/perms/can( di komponen; panel memakai `canControl` (detail percakapan) DAN `view.can.control` (respons status) — keduanya dari server", () => {
    for (const f of COMPONENTS) {
      expect(code[f], f).not.toMatch(/isFeatureEnabled|\.perms\b|\bperms\.|\bcan\("|canAny\(/);
    }
    expect(code[PANEL]).toMatch(/const canAct = canControl && !!view\?\.can\.control;/);
  });

  it("tombol aksi (jeda/lanjutkan, opt-out/cabut, dan konfirmasinya) HANYA dirender di cabang `canAct`; tanpa itu tampil keterangan 'tidak berizin' (tanpa tombol)", () => {
    const c = code[PANEL]!;
    const open = c.indexOf("{canAct ? (");
    const close = c.indexOf(") : <p className=\"small muted\"", open);
    expect(open).toBeGreaterThan(-1);
    expect(close).toBeGreaterThan(open);
    const inside = c.slice(open, close);
    const outside = c.slice(0, open) + c.slice(close);
    for (const label of ["Jeda follow-up chat ini", "Lanjutkan follow-up", "Tandai berhenti (opt-out)", "Cabut opt-out", "Ya, tandai opt-out", "Ya, cabut opt-out"]) {
      expect(inside, label).toContain(label);
      expect(outside, `${label} muncul di luar cabang canAct`).not.toContain(label);
    }
    expect(c.slice(close)).toMatch(/Anda tidak berizin menjeda atau menandai opt-out pada percakapan ini/);
    expect(count(c, /void act\(/g)).toBe(3); // jeda/lanjutkan (satu tombol bergantian), opt-out (sesudah konfirmasi), cabut (sesudah konfirmasi)
    // opt-out dan cabut meminta konfirmasi (dua langkah) sebelum memanggil server; jeda/lanjutkan langsung
    expect(inside).toMatch(/setConfirm\(view\.controls\.optedOut \? "cabut" : "optout"\)/);
    expect(c).toMatch(/if \(busyRef\.current\) return;/); // klik ganda terkunci
  });

  it("panel memasang `key` per percakapan di inbox dan hanya menerima flag/izin dari detail percakapan server (`followUpEnabled`, `can.followup`); tanpa fallback yang menyalakan fitur", () => {
    expect(code[INBOX]).toMatch(/<FollowUpPanel key=\{c\.id\} conversationId=\{c\.id\} enabled=\{!!detail\.followUpEnabled\} canControl=\{!!detail\.can\.followup\} refreshKey=\{`\$\{c\.changeAt\}\|\$\{c\.teamId \?\? ""\}\|\$\{c\.aiVersion\}\|\$\{c\.lastMessageAt \?\? ""\}`\} \/>/);
    expect(count(code[INBOX]!, /<FollowUpPanel\b/g)).toBe(1);
    expect(code[INBOX]).toMatch(/followUpEnabled\?: boolean;/);
    expect(code[INBOX]).toMatch(/followup\?: boolean/);
    // inbox-app tidak memanggil API follow-up sendiri (hanya panel): tidak ada path '/api/v1/…follow-up' di berkas ini
    expect(code[INBOX]).not.toMatch(/\/api\/v1\/[^"`']*follow-up/);
  });
});

describe("@tahap-6 UI follow-up statis: endpoint yang dipanggil UI adalah route nyata dengan metode yang diekspor; payload benar", () => {
  /** Semua pemanggilan `api<T>("METODE", <path>, ...)` pada komponen: [metode, path ternormalisasi (`${...}` → [id], tanpa query)]. */
  const callsOf = (f: string) => [...code[f]!.matchAll(/\bapi<[^>]*>\(\s*"(GET|POST|PUT|PATCH|DELETE)"\s*,\s*(`[^`]*`|"[^"]*")/g)].map((m) => [m[1]!, m[2]!.slice(1, -1).replace(/\$\{[^}]*\}/g, "[id]").replace(/\?.*$/, "")] as const);
  const routeFile = (p: string) => path.join(root, "src/app", p.replace(/^\//, ""), "route.ts");

  it("setiap string '/api/v1/…' di komponen dipanggil lewat api<…>(\"METODE\", path) (tidak ada panggilan tersembunyi) dan setiap path punya route.ts yang mengekspor metode itu", () => {
    for (const f of COMPONENTS) {
      const calls = callsOf(f);
      expect(calls.length, f).toBeGreaterThan(0);
      expect(count(code[f]!, /\/api\/v1\//g), `${f}: setiap string path harus dipanggil lewat api<…>(…)`).toBe(calls.length);
      for (const [method, p] of calls) {
        const rf = routeFile(p);
        expect(existsSync(rf), `${f}: ${method} ${p} → ${rf}`).toBe(true);
        expect(read(path.relative(root, rf)), `${rf} harus mengekspor ${method}`).toMatch(new RegExp(`export const ${method}\\b`));
      }
    }
  });

  it("panel memanggil tepat: GET status, PUT pause, PUT opt-out (path percakapan); pengaturan memanggil: GET/PATCH settings, GET teams, GET+POST texts, PUT enabled", () => {
    expect(callsOf(PANEL).map((c) => c.join(" ")).sort()).toEqual([
      "GET /api/v1/conversations/[id]/follow-up",
      "PUT /api/v1/conversations/[id]/follow-up/opt-out",
      "PUT /api/v1/conversations/[id]/follow-up/pause",
    ]);
    expect(callsOf(SETTINGS).map((c) => c.join(" ")).sort()).toEqual([
      "GET /api/v1/follow-up/settings",
      "GET /api/v1/follow-up/teams",
      "GET /api/v1/follow-up/teams/[id]/texts",
      "PATCH /api/v1/follow-up/settings",
      "POST /api/v1/follow-up/teams/[id]/texts",
      "PUT /api/v1/follow-up/teams/[id]/enabled",
    ]);
  });

  it("payload mutasi: jeda { paused }, opt-out { optedOut }, teks { step, body } (versi baru), aktivasi tim { enabled }; PATCH pengaturan hanya field yang BERUBAH dan hanya bila valid dan ada perubahan", () => {
    const p = code[PANEL]!;
    expect(p).toMatch(/follow-up\/pause`, \{ paused: kind === "pause" \}\)/);
    expect(p).toMatch(/follow-up\/opt-out`, \{ optedOut: kind === "optout" \}\)/);
    const s = code[SETTINGS]!;
    expect(s).toMatch(/follow-up\/teams\/\$\{team\.teamId\}\/texts`, \{ step, body: draft\[step\] \}\)/);
    expect(s).toMatch(/follow-up\/teams\/\$\{team\.teamId\}\/enabled`, \{ enabled \}\)/);
    // Diubah di PR P115-1/2 (dulu `..., patch)`): PATCH kini juga membawa `expectedVersion` (dan `acknowledgeRemovedDefaults` bila ada frasa bawaan dihapus), jadi isi kirimannya `body` = { ...patch, expectedVersion, ... }; `patch` tetap hanya field yang BERUBAH.
    expect(s).toMatch(/api<Settings>\("PATCH", "\/api\/v1\/follow-up\/settings", body\)/);
    expect(s).toMatch(/const body = \{ \.\.\.patch, expectedVersion: cur\.version, /);
    for (const k of ["sendStartMinute", "sendEndMinute", "fu1OffsetMinutes", "optOutPhrases"]) expect(s, k).toMatch(new RegExp(`patch\\.${k} = `));
    expect(s).toMatch(/if \(startMin !== cur\.sendStartMinute\) patch\.sendStartMinute = startMin;/);
    expect(s).toMatch(/if \(endMin !== cur\.sendEndMinute\) patch\.sendEndMinute = endMin;/);
    expect(s).toMatch(/if \(!fu1Problem && fu1 !== null && fu1 !== cur\.fu1OffsetMinutes\) patch\.fu1OffsetMinutes = fu1;/);
    expect(s).toMatch(/const dirty = Object\.keys\(patch\)\.length > 0;/);
    expect(s).toMatch(/if \(busyRef\.current \|\| !valid \|\| !dirty\) return;/);
    expect(s).toMatch(/disabled=\{busy \|\| !valid \|\| !dirty\}>/); // tombol simpan nonaktif tanpa perubahan atau bila tidak valid
    // zona waktu BUKAN pengaturan di sini (mengikuti Pengaturan Organisasi): tidak pernah dikirim
    expect(s).not.toMatch(/patch\.timezone|timezone:/);
  });

  it("riwayat versi dimuat malas (saat <details> dibuka, `onToggle`), bukan saat halaman dibuka; pengaturan dan daftar tim dimuat sekali saat dipasang", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/<details onToggle=\{\(e\) => \{ const open = \(e\.currentTarget as HTMLDetailsElement\)\.open; histOpen\.current\[step\] = open; if \(open\) void loadHist\(step\); \}\}>/);
    expect(count(s, /void loadHist\(/g)).toBe(2); // saat dibuka + sesudah simpan bila riwayat sedang terbuka (U-04)
    expect(s).toMatch(/useEffect\(\(\) => \{ void loadSettings\(\); void loadTeams\(\); \}, \[loadSettings, loadTeams\]\);/);
  });

  it("nilai batas, bawaan, dan konstanta datang dari server (`limits`, `defaults`, `fixed`): tidak ada angka batas/bawaan ditulis ulang di klien (480, 1290, 1440, 120, 1320) dan tidak ada daftar frasa bawaan di klien", () => {
    const s = code[SETTINGS]!;
    expect(s).not.toMatch(/\b(?:480|1290|1439|1440|1320)\b/);
    expect(s).not.toMatch(/"stop"|"berhenti"|jangan kirim lagi|unsubscribe/i);
    expect(s).toMatch(/limits\.startMin/);
    expect(s).toMatch(/limits\.fu1Max/);
    expect(s).toMatch(/limits\.phraseLenMax/);
    expect(s).toMatch(/defaults\.optOutPhrases/);
    expect(s).toMatch(/fixed\.marginMinutes\.value/);
    expect(s).toMatch(/fixed\.lateToleranceMinutes\.assumption/);
  });
});

describe("@tahap-6 UI follow-up statis: teks berbahasa Indonesia, jujur, dan dapat diakses", () => {
  it("tanpa klaim 'lulus', 'terhubung', atau kata 'aktif' (status AGENTS §4) pada teks tampilan komponen dan halaman; penanda 'Belum tersedia' (flag mati), 'ASUMSI', dan 'Belum terbukti nyata' ada", () => {
    for (const f of [...COMPONENTS, PAGE]) expect(visibleCode(f), f).not.toMatch(/\b(?:lulus|terhubung|aktif)\b/i);
    expect(code[PANEL]).toMatch(/<NotAvailable stage=\{6\} \/>/);
    expect(code[SETTINGS]).toMatch(/<NotAvailable stage=\{6\} \/>/);
    expect(code[PAGE]).toMatch(/<NotAvailable stage=\{6\} \/>/);
    expect(code[SETTINGS]).toMatch(/<Badge kind="warn">ASUMSI<\/Badge>/);
    expect(code[SETTINGS]).toMatch(/Nilai tetap dan ASUMSI/);
    expect(code[PANEL]).toMatch(/<Badge kind="warn">Belum terbukti nyata<\/Badge>/);
    expect(code[PAGE]).toMatch(/belum terbukti nyata/);
    // data contoh bertanda CONTOH: tidak ada teks contoh bawaan di UI (D-60); halaman tidak menyisipkan teks FU apa pun
    expect(code[SETTINGS]).not.toMatch(/CONTOH|\(CONTOH/);
  });

  it("nama tombol dan label Indonesia yang diandalkan E2E dan pengguna", () => {
    for (const label of ["Jeda follow-up chat ini", "Lanjutkan follow-up", "Tandai berhenti (opt-out)", "Cabut opt-out", "Ya, tandai opt-out", "Ya, cabut opt-out", "Muat ulang", "Riwayat jadwal sebelumnya", "Arti opt-out dan jeda"]) expect(code[PANEL], label).toContain(label);
    for (const label of [
      "Pengaturan umum", "Tim dan teks", "Jam mulai kirim (HH.MM)", "Jam berakhir kirim (HH.MM)", "Waktu FU-1 (menit setelah pesan pelanggan)", "Tambah frasa opt-out", "Tambah frasa", "Simpan pengaturan",
      "Kembalikan jam kirim ke bawaan", "Kembalikan waktu FU-1 ke bawaan", "Kembalikan daftar frasa ke bawaan", "Simpan sebagai versi baru", "Aktifkan follow-up tim", "Nonaktifkan follow-up tim", "Ya, nonaktifkan",
      "Teks belum diisi — follow-up tim ini tidak dapat diaktifkan.", "Riwayat versi FU-", "bawaan",
    ]) expect(code[SETTINGS], label).toContain(label);
  });

  it("label teks FU: 'Teks FU-n' (tanpa jam FU di label karena waktu FU-1 dapat diubah); galat validasi server tampil di bawah textarea (role=\"alert\", aria-describedby); menonaktifkan tim meminta konfirmasi dan menyebut pembatalan jadwal", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/<label htmlFor=\{tid\}>Teks FU-\{step\}<\/label>/);
    expect(s).not.toMatch(/Teks FU-[12] \(|T\+2|T\+23|±T/);
    expect(s).toMatch(/aria-invalid=\{err !== null\} aria-describedby=\{`\$\{tid\}-n\$\{err \? ` \$\{tid\}-e` : ""\}`\}/);
    expect(s).toMatch(/<div id=\{`\$\{tid\}-e`\} className="small" role="alert"/);
    expect(s).toMatch(/\{err\}<\/div>/);
    expect(s).toMatch(/setStepErr\(step, r\.status === 0 \? "Koneksi terputus[^"]*" : r\.error\.message\)/); // pesan server apa adanya (kategori D-15), bukan kode teknis
    expect(s).toMatch(/Menonaktifkan follow-up tim ini membatalkan semua jadwal follow-up yang menunggu untuk tim ini/);
    expect(s).toMatch(/confirmOff \?/);
    // aktivasi mengikuti masalah teks/tim dari server, bukan tebakan klien
    expect(s).toMatch(/const canActivate = team\.active && textsOk;/);
    expect(s).toMatch(/disabled=\{busy \|\| !canActivate\}/);
  });

  it("aksesibilitas: label terkait input (htmlFor ↔ id) untuk kolom form global; hasil aksi di aria-live; status/galat dengan role; tanpa warna sebagai satu-satunya penanda (setiap Badge membawa teks)", () => {
    const s = code[SETTINGS]!;
    for (const id of ["fu-start", "fu-end", "fu-fu1", "fu-phrase-new"]) {
      expect(s, `input ${id}`).toMatch(new RegExp(`<input id="${id}"`));
      expect(s, `label ${id}`).toMatch(new RegExp(`htmlFor="${id}"`));
    }
    expect(s).toMatch(/<textarea id=\{tid\}/);
    expect(count(s, /aria-live="polite"/g)).toBeGreaterThanOrEqual(2);
    expect(code[PANEL]).toMatch(/<div aria-live="polite">\{flash && <Notice kind=\{flash\.kind\}>\{flash\.text\}<\/Notice>\}<\/div>/);
    expect(s).toMatch(/role="alert"/);
    expect(code[PANEL]).toMatch(/role="status">Memuat status follow-up…/);
    // Enter di kolom frasa tidak mengirim seluruh form (menambah frasa saja)
    expect(s).toMatch(/onKeyDown=\{\(e\) => \{ if \(e\.key === "Enter"\) \{ e\.preventDefault\(\); addPhrase\(\); \} \}\}/);
    // setiap daftar dan bagian punya nama aksesibel
    expect(s).toMatch(/aria-label="Frasa opt-out"/);
    expect(s).toMatch(/<section className="card" aria-labelledby="fu-general-h">/);
    expect(s).toMatch(/<section className="card" aria-labelledby="fu-fixed-h">/);
    expect(s).toMatch(/<section aria-labelledby="fu-teams-h">/);
    expect(s).toMatch(/<article className="card" aria-labelledby=\{hid\}>/);
  });

  it("teks status berasal dari server APA ADANYA: label langkah, ringkasan jadwal, alasan, dan penanda waktu dipakai langsung (`st.label`, `s.summary`, `*Label`); panel tidak menerjemahkan kode alasan sendiri", () => {
    const c = code[PANEL]!;
    expect(c).toMatch(/\{st\.label\}/);
    expect(c).toMatch(/\{s\.summary\}/);
    expect(c).toMatch(/\{h\.summary\}/);
    for (const f of ["triggerAtLabel", "createdAtLabel", "optedOutAtLabel", "pausedAtLabel"]) expect(c, f).toContain(f);
    expect(c).not.toMatch(/REASON_LABEL|reasonBase|jeda_chat|pelanggan_membalas|ai_off/); // kosakata alasan ada di server
    // kendali jujur: opt-out tidak mematikan AI dan tidak mengirim pesan konfirmasi (D-61); tombol "Berhenti" tetap diteruskan ke admin (D-67)
    expect(c).toMatch(/AI tidak dimatikan dan pelanggan tidak dikirimi pesan konfirmasi/);
    expect(c).toMatch(/D-67/);
    expect(c).toMatch(/D-63/);
  });

  it("halaman pengaturan menyajikan keputusan yang berlaku (D-63, D-64, D-65, D-67) dan catatan operator D-65 (kill switch follow_up atau global; pelanggan yang membalas saat balasan AI mati harus dijawab admin)", () => {
    const s = code[SETTINGS]!;
    for (const d of ["D-63", "D-64", "D-65", "D-67"]) expect(s, d).toContain(`<strong>${d}</strong>`);
    expect(s).toMatch(/kill switch <code className="mono">follow_up<\/code> atau global/);
    expect(s).toMatch(/Pelanggan yang membalas follow-up saat balasan AI mati harus dijawab admin/);
    expect(s).toMatch(/TIDAK membatalkan follow-up yang sudah terjadwal/);
  });
});

describe("@tahap-6 UI follow-up statis: menu dan filter inbox", () => {
  it("menu: tautan nyata '/follow-up' ('Follow-up otomatis', ikon clock) HANYA bila flag follow_up menyala DAN izin followup.manage; entri 'Template & Follow-up' bertanda Belum tersedia (tahap 6) HANYA selama flag MATI — flag menyala tanpa izin kelola ⇒ tanpa entri sesat", () => {
    const c = code[LAYOUT]!;
    expect(c).toMatch(/const followUpOn = await isFeatureEnabled\("follow_up"\);/);
    expect(c).toMatch(/const seeFollowUp = followUpOn && p\.can\("followup\.manage"\);/);
    expect(c).toMatch(/\.\.\.\(seeFollowUp \? items\(\[\["\/follow-up", "Follow-up otomatis", true\]\]\) : followUpOn \? \[\] : \[FUTURE\.templateFollowup\]\),/);
    expect(count(c, /FUTURE\.templateFollowup/g)).toBe(1); // satu-satunya pemakaian ada di cabang flag mati
    expect(count(c, /isFeatureEnabled\("follow_up"\)/g)).toBe(1); // flag dihitung sekali per permintaan (di server), bukan di klien
    expect(c).toMatch(/templateFollowup: \{ href: "\/belum-tersedia\/template-followup", label: "Template & Follow-up", icon: "clock", stage: 6 \}/);
    expect(c).toMatch(/"\/follow-up": "clock"/);
    // tautan nyata tidak muncul di tempat lain (mis. tanpa pemeriksaan)
    expect(count(c, /"\/follow-up"/g)).toBe(2); // peta ikon + satu entri bersyarat
    expect(c).not.toMatch(/\["\/follow-up", "Follow-up otomatis", (?:true|p\.can)[^\]]*\]\s*,\s*\[/); // bukan di dalam daftar tanpa syarat
  });

  it("'menu aktif' app-shell otomatis (cocok awalan path dari daftar menu): tidak perlu daftar path tersendiri untuk /follow-up", () => {
    const c = code[SHELL]!;
    expect(c).toMatch(/const matches = \(path: string, href: string\) => path === href \|\| path\.startsWith\(`\$\{href\}\/`\);/);
    expect(c).not.toContain("/follow-up");
  });

  it("filter inbox: chip dibuat dari FOLLOW_UP_INBOX_FILTERS (label untuk setiap nilai), query `followUp` hanya dikirim saat dipilih DAN nav server menyatakan flag menyala; flag mati ⇒ chip nonaktif 'Belum tersedia' yang TIDAK mengubah filter", () => {
    const c = code[INBOX]!;
    expect(c).toMatch(/const FU_FILTER_LABEL: Record<FollowUpInboxFilter, string> = \{ terjadwal: "Follow-up terjadwal", optout: "Opt-out follow-up" \};/);
    for (const k of FOLLOW_UP_INBOX_FILTERS) expect(c, k).toContain(`${k}: "`);
    expect(c).toMatch(/\{FOLLOW_UP_INBOX_FILTERS\.map\(\(k\) => followUp === "nyala"/);
    expect(c).toMatch(/if \(f\.followUp && o\.followUpOn\) p\.set\("followUp", f\.followUp\);/);
    expect(c).toMatch(/followUp: "" \| FollowUpInboxFilter;/);
    expect(c).toMatch(/useState<Filters>\(\{.*review: false, followUp: "", q: ""/);
    // cabang menyala: Chip yang mengubah filter; cabang lain: tombol disabled, tanpa onClick
    expect(c).toMatch(/<Chip key=\{k\} on=\{filters\.followUp === k\} onClick=\{\(\) => setFilters\(\{ \.\.\.filters, followUp: filters\.followUp === k \? "" : k \}\)\}>\{FU_FILTER_LABEL\[k\]\}<\/Chip>/);
    const off = c.match(/: <button key=\{k\} type="button" className="chip" disabled aria-disabled="true">[^\n]*<\/button>\)\}/)?.[0] ?? "";
    expect(off).toContain("Belum tersedia");
    expect(off).not.toMatch(/onClick|setFilters/);
    // keadaan flag datang dari server (respons nav), default mati
    expect(c).toMatch(/followUp=\{nav \? \(nav\.followUpEnabled \? "nyala" : "mati"\) : "memuat"\}/);
    expect(c).toMatch(/followUpEnabled\?: boolean;/);
  });

  it("U-05: 'nav belum dimuat' ≠ 'flag mati' — tulisan 'Belum tersedia' hanya pada keadaan mati; parameter followUp tidak dikirim sebelum nav menyatakan flag menyala; flag menjadi mati ⇒ filter follow-up dilepas (tidak terjebak 404)", () => {
    const c = code[INBOX]!;
    expect(c).toMatch(/type FollowUpFilterState = "memuat" \| "nyala" \| "mati";/);
    expect(c).toMatch(/\{FU_FILTER_LABEL\[k\]\}\{followUp === "mati" \? " · Belum tersedia" : ""\}<\/button>/); // keadaan "memuat": nonaktif tanpa tulisan itu
    // listQuery menerima `followUpOn`; kedua pemanggil (muat daftar dan "Muat lebih banyak") mengisinya dari nav server
    expect(c).toMatch(/function listQuery\(f: Filters, o: \{ limit: number; cursor\?: string \| null; followUpOn: boolean \}\)/);
    expect(c).toMatch(/const followUpOnRef = useRef\(false\); followUpOnRef\.current = !!nav\?\.followUpEnabled;/);
    expect(c).toMatch(/listQuery\(filtersRef\.current, \{ limit, followUpOn: followUpOnRef\.current \}\)/);
    expect(c).toMatch(/listQuery\(filters, \{ limit: 30, cursor, followUpOn: !!nav\?\.followUpEnabled \}\)/);
    expect(count(c, /listQuery\(/g)).toBe(3); // definisi + dua pemanggil: tidak ada pemanggil tanpa `followUpOn`
    // nav menyatakan flag mati padahal filter terisi ⇒ filter dikosongkan (efek bergantung pada nav dan filters.followUp)
    expect(c).toMatch(/useEffect\(\(\) => \{ if \(nav && !nav\.followUpEnabled && filters\.followUp\) setFilters\(\(f\) => \(f\.followUp \? \{ \.\.\.f, followUp: "" \} : f\)\); \}, \[nav, filters\.followUp\]\);/);
  });
});

describe("@tahap-6 UI follow-up statis: teks halaman 'Belum tersedia' dan status modul tidak basi (asersi lama dijaga)", () => {
  it("entri template-followup menyebut kedua flag, UI follow-up (/follow-up) yang sudah dibuat, tetap 'belum terbukti nyata' dan 'belum dibuat' (skrip uji nyata; PR C: dulu 'laporan'), tanpa 'lulus'/'aktif'", () => {
    const page = read("src/app/(app)/belum-tersedia/[modul]/page.tsx");
    const i = page.indexOf('"template-followup":');
    expect(i).toBeGreaterThan(-1);
    const entry = page.slice(i, page.indexOf("\n", i));
    for (const re of [/template_whatsapp/, /follow_up/, /\/follow-up/, /belum terbukti nyata/, /belum dibuat/, /filter inbox/, /panel di percakapan inbox/]) expect(entry, String(re)).toMatch(re);
    expect(entry).not.toMatch(/\b(lulus|aktif|terhubung)\b/i);
  });

  it("baris status 'Follow-up otomatis' = 'simulasi' sejak PR C (laporan Tahap 6 ada dan menjadi bukti; BUKAN nyata), bukti menunjuk laporan dan berkas UI yang ada, keterangan menyebut tampilan dan D-50", () => {
    const row = MODULE_STATUS.find((m) => m.flag === "follow_up");
    expect(row).toBeDefined();
    // Diubah di PR C: dulu `toBe("dibuat")` (laporan Tahap 6 belum ada). Kini "simulasi" dan wajib menunjuk laporan yang benar-benar ada; "nyata"/"nyata_sebagian" tetap terlarang (tidak ada uji dengan Meta sungguhan).
    expect(row!.status).toBe("simulasi");
    expect(["nyata", "nyata_sebagian"]).not.toContain(row!.status);
    expect(row!.evidence).toContain("docs/reports/tahap-6.md");
    expect(existsSync(path.join(root, "docs/reports/tahap-6.md"))).toBe(true);
    for (const f of [PANEL, SETTINGS, PAGE]) {
      expect(row!.evidence, f).toContain(f);
      expect(existsSync(path.join(root, f)), f).toBe(true);
    }
    expect(row!.note).toMatch(/tampilannya \(PR B2\)/);
    expect(row!.note).toMatch(/D-50/);
    expect(row!.note).toMatch(/belum dibuat/i);
    expect(row!.note).not.toMatch(/\b(terhubung|lulus|aktif)\b/i);
  });

  it("U-02: status follow-up otomatis = SATU kalimat yang sama di halaman /follow-up, entri 'Belum tersedia', dan baris Beranda; tanpa variasi ad hoc ('diuji secara simulasi', 'hanya simulasi') dan tanpa sisa rumusan lama 'hasil uji simulasi belum dilaporkan' (PR C: laporan Tahap 6 kini mencatat hasil uji simulasi)", () => {
    // Diubah di PR C: rumusan lama "dibuat, belum diuji; hasil uji simulasi belum dilaporkan; belum terbukti nyata dengan Meta sungguhan" diganti satu rumusan baru yang sama di semua permukaan (laporan Tahap 6 kini mencatat hasil uji simulasi).
    const STATUS_SENTENCE = /Terbukti simulasi \(Meta tiruan\); belum terbukti nyata/;
    const STALE = /dibuat, belum diuji; hasil uji simulasi belum dilaporkan|hasil uji simulasi belum dilaporkan|laporan Tahap 6 belum dibuat|tes simulasi (?:sudah )?ditulis/i;
    const entryPage = read("src/app/(app)/belum-tersedia/[modul]/page.tsx");
    const i = entryPage.indexOf('"template-followup":');
    const entry = entryPage.slice(i, entryPage.indexOf("\n", i));
    const row = MODULE_STATUS.find((m) => m.flag === "follow_up")!;
    const surfaces: Record<string, string> = { "halaman /follow-up": code[PAGE]!, "entri belum-tersedia": entry, "baris Beranda": row.note };
    for (const [name, text] of Object.entries(surfaces)) {
      expect(text, name).toMatch(STATUS_SENTENCE);
      // Asersi lama dipertahankan apa adanya: tidak ada variasi ad hoc ("diuji secara simulasi", "hanya simulasi", ...) di samping rumusan tunggal; ditambah larangan sisa rumusan lama yang kini keliru (hasil uji sudah dilaporkan).
      expect(text, name).not.toMatch(/diuji secara simulasi|dan diuji|pengujiannya baru simulasi|hanya simulasi|tes simulasi ditulis/i);
      expect(text, name).not.toMatch(STALE);
      // Pelindung kejujuran: tidak ada klaim "terbukti nyata" selain bentuk "belum terbukti nyata", dan tidak ada "lulus"/"terhubung"/"aktif".
      expect(text.replace(/belum terbukti nyata/gi, ""), name).not.toMatch(/terbukti nyata/i);
      expect(text, name).not.toMatch(/\b(?:lulus|terhubung|aktif)\b/i);
    }
    expect(row.status).toBe("simulasi"); // label Beranda = "Terbukti simulasi" (EVIDENCE_LABEL); naik dari 'dibuat' di PR C karena laporan Tahap 6 ada. Bukan 'nyata'.
    // Baris template memakai rumusan yang SAMA (satu rumusan di semua permukaan: Beranda template + follow-up, /follow-up, entri "Belum tersedia").
    const tplRow = MODULE_STATUS.find((m) => m.flag === "template_whatsapp")!;
    expect(tplRow.status).toBe("simulasi");
    expect(tplRow.note).toMatch(STATUS_SENTENCE);
    expect(tplRow.note).not.toMatch(STALE);
  });

  it("menu dan entri 'Belum tersedia' konsisten: entri menyebut bahwa ia hanya tampil selama flag follow_up mati dan halaman /follow-up muncul di menu bagi pengguna berizin kelola", () => {
    const entryPage = read("src/app/(app)/belum-tersedia/[modul]/page.tsx");
    const i = entryPage.indexOf('"template-followup":');
    const entry = entryPage.slice(i, entryPage.indexOf("\n", i));
    expect(entry).toMatch(/entri menu ini hanya tampil selama flag follow_up mati/);
    expect(entry).toMatch(/halaman \/follow-up muncul di menu bagi pengguna berizin kelola follow-up/);
  });
});

describe("@tahap-6 UI follow-up statis: perbaikan peninjauan (U-01, U-03, U-04, U-06, U-07)", () => {
  it("U-01: teks penerapan pengaturan benar — waktu FU-1 dan perhitungan margin berlaku untuk jadwal BARU; JAM KIRIM diperiksa ulang tepat sebelum kirim (memengaruhi langkah yang sudah terjadwal); klaim lama yang salah hilang", () => {
    const s = code[SETTINGS]!;
    expect(count(s, /diperiksa ulang tepat sebelum kirim, jadi perubahan jam kirim juga memengaruhi langkah yang sudah terjadwal/g)).toBe(2); // teks sesudah simpan dan keterangan di form
    expect(count(s, /Waktu FU-1 dan perhitungan margin jam kirim berlaku untuk jadwal BARU/g)).toBe(2);
    expect(s).not.toMatch(/memakai pengaturan saat dibuat/);
    expect(s).not.toMatch(/Pengaturan baru berlaku untuk jadwal BARU/);
    expect(s).not.toMatch(/Berlaku untuk jadwal BARU; jadwal yang sudah dibuat/);
    // asersi pesan sukses yang diandalkan E2E tetap
    expect(s).toMatch(/text: "Pengaturan disimpan\. /);
  });

  it("U-03: panel memuat ulang saat `refreshKey` berubah (ikut deps efek muat; jawaban usang dibuang `loadSeq`) dan menampilkan 'Dimuat pukul …' dari jam perangkat dalam zona respons; tombol 'Muat ulang' tetap ada", () => {
    const c = code[PANEL]!;
    expect(c).toMatch(/useEffect\(\(\) => \{ void load\(\); \}, \[load, refreshKey\]\);/);
    expect(c).toMatch(/function ActivePanel\(\{ conversationId, canControl, refreshKey \}: \{ conversationId: string; canControl: boolean; refreshKey\?: string \}\)/);
    expect(c).toMatch(/seq !== loadSeq\.current/);
    expect(c).toMatch(/setLoadedAt\(new Date\(\)\)/);
    expect(c).toMatch(/Dimuat pukul \$\{loadedLabel\}\./);
    expect(c).toContain("Muat ulang");
    // sumber `refreshKey` di inbox: kolom detail yang berubah pada alih tim, ambil alih/aktifkan AI, dan pesan baru (changeAt = penanda perubahan baris percakapan)
    expect(code[INBOX]).toMatch(/refreshKey=\{`\$\{c\.changeAt\}\|\$\{c\.teamId \?\? ""\}\|\$\{c\.aiVersion\}\|\$\{c\.lastMessageAt \?\? ""\}`\}/);
  });

  it("U-04: sesudah simpan teks, riwayat yang sedang TERBUKA dimuat ulang (tidak di-null-kan menjadi 'Memuat riwayat…' yang macet); riwayat tertutup dikosongkan agar pembukaan berikutnya memuat ulang", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/const histOpen = useRef<Record<Step, boolean>>\(\{ 1: false, 2: false \}\);/);
    expect(s).toMatch(/if \(histOpen\.current\[step\]\) void loadHist\(step\); else setHist\(\(h\) => \(\{ \.\.\.h, \[step\]: null \}\)\);/);
    // setHist(null) tidak lagi dipanggil tanpa syarat sesudah simpan
    expect(count(s, /setHist\(\(h\) => \(\{ \.\.\.h, \[step\]: null \}\)\)/g)).toBe(1);
    // teks "Memuat riwayat…" hanya saat daftar belum ada DAN tidak ada galat (permintaan berjalan)
    expect(s).toMatch(/versions === null && !histErr\[step\] && <p className="small muted" role="status">Memuat riwayat…<\/p>/);
  });

  it("U-06: fokus dikelola — konfirmasi opt-out/cabut (panel) dan nonaktifkan tim (pengaturan): tombol konfirmasi pertama difokuskan saat muncul, fokus kembali ke tombol pemicu saat Batal/selesai; Hapus frasa memfokuskan kolom 'Tambah frasa'", () => {
    const p = code[PANEL]!;
    expect(p).toMatch(/useEffect\(\(\) => \{ if \(confirm\) yesRef\.current\?\.focus\(\); \}, \[confirm\]\);/);
    expect(count(p, /ref=\{yesRef\}/g)).toBe(2); // opt-out dan cabut
    expect(count(p, /aria-describedby=\{noteId\}/g)).toBe(2); // penjelasan konfirmasi terbaca saat tombol difokuskan
    expect(count(p, /<p id=\{noteId\}/g)).toBe(2);
    expect(p).toMatch(/ref=\{pauseRef\}/);
    expect(p).toMatch(/ref=\{optRef\}/);
    expect(p).toMatch(/const cancelConfirm = \(\) => \{ focusAfter\.current = "opt"; setConfirm\(null\); \};/);
    expect(count(p, /onClick=\{\(\) => cancelConfirm\(\)\}/g)).toBe(2); // Batal pada kedua konfirmasi
    expect(p).toMatch(/focusAfter\.current = kind === "pause" \|\| kind === "resume" \? "pause" : "opt";/);
    expect(p).toMatch(/if \(focusAfter\.current && confirm === null && !busy\)/); // tombol yang masih dinonaktifkan tidak dapat difokuskan: tunggu `busy` selesai
    const s = code[SETTINGS]!;
    expect(s).toMatch(/useEffect\(\(\) => \{ if \(confirmOff\) yesOffRef\.current\?\.focus\(\); \}, \[confirmOff\]\);/);
    expect(s).toMatch(/<button type="button" ref=\{yesOffRef\} disabled=\{busy\}/);
    expect(count(s, /ref=\{toggleRef\}/g)).toBe(2); // tombol "Nonaktifkan" dan "Aktifkan" (hanya satu yang dirender)
    expect(s).toMatch(/onClick=\{\(\) => \{ refocusToggle\.current = true; setConfirmOff\(false\); \}\}>Batal<\/button>/);
    expect(s).toMatch(/if \(refocusToggle\.current && !busy && !confirmOff\)/);
    expect(s).toMatch(/const newPhraseRef = useRef<HTMLInputElement>\(null\);/);
    expect(s).toMatch(/<input id="fu-phrase-new" ref=\{newPhraseRef\}/);
    expect(s).toMatch(/setPhrases\(phrases\.filter\(\(x\) => x !== p\)\); setFlash\(null\); newPhraseRef\.current\?\.focus\(\);/);
  });

  it("U-07: bantuan frasa opt-out jujur — seluruh pesan = satu frasa, paling banyak 3 kata pengisi sopan; variasi ejaan, kalimat panjang, dan bahasa lain TIDAK terdeteksi; jalur manual 'Tandai berhenti (opt-out)' disebut", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/SELURUH pesan sama dengan satu frasa di daftar ini/);
    expect(s).toMatch(/diapit paling banyak 3 kata pengisi sopan \(mis\. tolong, ya, kak\)/);
    expect(s).toMatch(/Variasi ejaan \(mis\. &quot;setop&quot;\), kalimat panjang, dan bahasa lain TIDAK terdeteksi/);
    expect(s).toMatch(/Tandai berhenti \(opt-out\)&quot; manual dari inbox/);
    expect(s).not.toMatch(/Pencocokan memakai seluruh pesan \(bukan potongan kalimat\)/); // kalimat lama yang kurang tepat
  });
});

describe("@tahap-6 UI follow-up statis: PR P115-1 (token versi dan muat ulang saat pengaturan sudah diubah pengguna lain; ADR-0050)", () => {
  it("tipe tampilan memuat `version: string` pada settings; PATCH mengirim `expectedVersion` = versi yang dimuat bersama draf (`cur.version`), bukan nilai tetap atau hasil tebakan klien", () => {
    expect(strip(read(TYPES))).toMatch(/settings: \{[^}]*\bversion: string \}/);
    const s = code[SETTINGS]!;
    expect(s).toMatch(/const body = \{ \.\.\.patch, expectedVersion: cur\.version, /);
    expect(count(s, /expectedVersion/g)).toBe(1); // hanya satu tempat yang mengisinya
    expect(s).not.toMatch(/expectedVersion: ["'`]/); // bukan literal
    // `dirty` tetap dihitung dari `patch` (field yang berubah): `expectedVersion` tidak membuat form "berubah"
    expect(s).toMatch(/const dirty = Object\.keys\(patch\)\.length > 0;/);
    expect(s).not.toMatch(/patch\.expectedVersion|patch\.version/);
  });

  it("jawaban simpan dan jawaban GET dianggap sah hanya bila memuat `version` bertipe string (server lama/rusak ⇒ 'tidak terbaca', bukan menyimpan versi kosong)", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/if \(r\.ok && r\.data && Array\.isArray\(r\.data\.optOutPhrases\) && typeof r\.data\.version === "string"\) \{/);
    expect(s).toMatch(/r\.data\.settings && typeof r\.data\.settings\.version === "string" && r\.data\.limits && r\.data\.defaults && r\.data\.fixed/);
    expect(s).toMatch(/\} else if \(r\.ok\) setSrv\(\{ text: "Jawaban server tidak terbaca\./);
    // sesudah simpan, `onSaved(s)` memperbarui `view.settings` (termasuk `version` baru) dan draf dibangun dari jawaban yang sama
    expect(s).toMatch(/onSaved=\{\(s\) => setData\(\(d\) => \(d \? \{ \.\.\.d, settings: s \} : d\)\)\}/);
  });

  it("409 FOLLOW_UP_SETTINGS_STALE ⇒ `stale` (tidak jatuh ke galat umum): peringatan role=alert (Notice error) yang menyatakan perubahan TIDAK disimpan, perubahan lokal DIBUANG saat muat ulang, dan tombol 'Muat ulang pengaturan'; kode galat lain tetap lewat `serverMessage`", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/else if \(r\.status === 409 && r\.error\.code === "FOLLOW_UP_SETTINGS_STALE"\) setStale\(true\);/);
    expect(count(s, /r\.error\.code === "FOLLOW_UP_/g)).toBe(1); // satu-satunya penanganan khusus; 409 FOLLOW_UP_DEFAULT_PHRASES_REMOVAL_UNCONFIRMED (seharusnya tidak terjadi) tampil sebagai galat biasa
    expect(s).toMatch(/else setSrv\(r\.status === 0 \? \{ text: "Koneksi terputus\.[^"]*", problems: \[\] \} : serverMessage\(r\.error\)\);/);
    const i = s.indexOf("{stale && (");
    expect(i).toBeGreaterThan(-1);
    const block = s.slice(i, s.indexOf("{srv && <Notice", i)); // sampai blok galat server berikutnya
    expect(block).toMatch(/<Notice kind="error">/); // Notice galat = role="alert"
    expect(block).toMatch(/Pengaturan sudah diubah pengguna lain sejak halaman ini dibuka, jadi perubahan Anda TIDAK disimpan\./);
    expect(block).toMatch(/perubahan yang belum tersimpan di form ini akan DIBUANG dan perlu Anda ulangi/);
    expect(block).toMatch(/<button type="button" className="secondary" disabled=\{reloading\} onClick=\{\(\) => void reload\(\)\}>\{reloading \? "Memuat ulang…" : "Muat ulang pengaturan"\}<\/button>/);
    expect(block).not.toMatch(/\bnama\b|oleh [A-Z]/); // tanpa nama pengguna lain (server pun tidak mengirimnya)
    // peringatan berada di wilayah aria-live yang sama dengan hasil simpan lain
    const live = s.indexOf('<div aria-live="polite">\n        {flash && ');
    expect(live).toBeGreaterThan(-1);
    expect(i).toBeGreaterThan(live);
    // klik simpan lagi tidak menyisakan peringatan lama; simpan sukses tidak menampilkannya
    expect(s).toMatch(/busyRef\.current = true; setBusy\(true\); setFlash\(null\); setSrv\(null\); setStale\(false\); setPendingRemove\(null\);/);
  });

  it("'Muat ulang pengaturan' memakai SATU-SATUNYA GET pengaturan (`loadSettings`; tidak ada pemanggilan kedua) dan membangun ulang form dari nilai server lewat `key`: setiap GET sukses menaikkan `formKey`, jadi `expectedVersion` selalu berpasangan dengan draf yang dibangun dari versi yang sama", () => {
    const s = code[SETTINGS]!;
    expect(count(s, /"GET", "\/api\/v1\/follow-up\/settings"/g)).toBe(1);
    expect(s).toMatch(/const loadSettings = useCallback\(async \(isReload = false, lost = ""\): Promise<boolean> => \{/);
    expect(s).toMatch(/setData\(r\.data\); setDataErr\(null\); setReloadNote\(isReload \? lost : null\); setFormKey\(\(k\) => k \+ 1\); return true;/);
    expect(count(s, /setFormKey\(/g)).toBe(1); // satu-satunya tempat kunci naik: sesudah GET sukses
    expect(s).toMatch(/<SettingsForm key=\{formKey\} view=\{data\} reloaded=\{reloadNote\} onReload=\{\(lost\) => loadSettings\(true, lost\)\} onSaved=/);
    // "Coba lagi" sesudah pemuatan gagal juga lewat jalur yang sama (form dibangun ulang, catatan dibuang-draf tampil bila form sudah ada)
    expect(s).toMatch(/onClick=\{\(\) => void loadSettings\(data !== null\)\}>Coba lagi/);
    // efek pemuatan awal tidak berubah
    expect(s).toMatch(/useEffect\(\(\) => \{ void loadSettings\(\); void loadTeams\(\); \}, \[loadSettings, loadTeams\]\);/);
    // pemuatan ulang gagal ⇒ peringatan tetap dan tombol dapat dicoba lagi; berhasil ⇒ komponen dipasang ulang
    expect(s).toMatch(/const ok = await onReload\(pending\.join\("; "\)\);/);
    expect(s).toMatch(/if \(!ok\) setReloading\(false\);/);
    expect(s).toMatch(/if \(reloadingRef\.current\) return;/); // klik ganda terkunci
  });

  it("P115-1 (ketikan tidak hilang tanpa jejak): peringatan 'sudah diubah' mencantumkan RINGKASAN perubahan yang belum tersimpan (jam, FU-1, frasa tambah/hapus; dari isian di layar, termasuk yang belum sah) dan ringkasan yang sama dibawa ke catatan sesudah muat ulang; draf tetap di layar sampai pengelola memutuskan memuat ulang", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/const pending: string\[\] = \[\];/);
    expect(s).toMatch(/pending\.push\(`jam mulai kirim /);
    expect(s).toMatch(/pending\.push\(`jam berakhir kirim /);
    expect(s).toMatch(/pending\.push\(`waktu FU-1 /);
    expect(s).toMatch(/pending\.push\(`tambah frasa /);
    expect(s).toMatch(/pending\.push\(`hapus frasa /);
    expect(s).toMatch(/\{pending\.length > 0 && <span> Perubahan Anda yang belum tersimpan: \{pending\.join\("; "\)\}\.<\/span>\}/);
    expect(s).toMatch(/Perubahan Anda yang belum tersimpan sebelumnya \(untuk diulang bila perlu\): \$\{reloaded\}/);
    // 409 basi TIDAK membangun ulang form dan tidak menyentuh isian: hanya menaikkan penanda `stale`
    expect(s).toMatch(/else if \(r\.status === 409 && r\.error\.code === "FOLLOW_UP_SETTINGS_STALE"\) setStale\(true\);/);
  });

  it("sesudah muat ulang form menampilkan catatan jujur (draf lama sudah DIBUANG) dan memindahkan fokus ke kolom 'Tambah frasa opt-out' (tombol pemicu hilang bersama form lama; pola U-06)", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/const RELOADED_TEXT = "Pengaturan dimuat ulang dari server\. Perubahan yang belum disimpan di form sebelumnya sudah DIBUANG; /);
    expect(s).toMatch(/useState<Flash \| null>\(reloaded !== null \? \{ kind: "info", text: RELOADED_TEXT \+ /);
    expect(s).toMatch(/useEffect\(\(\) => \{ if \(reloaded !== null\) newPhraseRef\.current\?\.focus\(\); \}, \[reloaded\]\);/);
  });

  it("teks UI tidak lagi menyiratkan 'yang terakhir menang' (penimpaan diam-diam) dan tidak menjanjikan penggabungan otomatis", () => {
    const s = code[SETTINGS]!;
    expect(s).not.toMatch(/yang terakhir menang|terakhir menang|last write wins/i);
    expect(s).not.toMatch(/digabung(?:kan)? otomatis|menggabungkan perubahan Anda/i);
  });

  it("U-R2: sesudah simpan SUKSES, `version` diperbarui dari JAWABAN PATCH tanpa membangun ulang form, jadi simpan kedua pada muatan halaman yang sama memakai token baru (bukan stale palsu): satu-satunya sumber token adalah `cur.version` ← `view.settings` ← `onSaved(r.data)`", () => {
    const s = code[SETTINGS]!;
    // token berasal dari `view.settings` (props), bukan dari state lokal yang bisa tertinggal
    expect(s).toMatch(/const \{ settings: cur, defaults, limits, fixed \} = view;/);
    expect(s).not.toMatch(/useState[^\n]*\bversion\b/i);
    expect(s).not.toMatch(/\bsetVersion\b|\[version, /);
    // jawaban PATCH (yang memuat `version` baru) dikirim ke induk SEBELUM pesan sukses dan menggantikan `view.settings`
    expect(s).toMatch(/const s = r\.data;\s*onSaved\(s\);/);
    expect(s).toMatch(/onSaved=\{\(s\) => setData\(\(d\) => \(d \? \{ \.\.\.d, settings: s \} : d\)\)\}/);
    expect(count(s, /setData\(/g)).toBe(2); // hanya GET sukses dan onSaved yang menulis `data` (tidak ada jalur lain yang menyisakan versi lama)
    // form TIDAK dibangun ulang oleh simpan sukses (draf dan fokus bertahan); `key` hanya naik pada GET (sudah dijaga di tes 'Muat ulang pengaturan')
    expect(count(s, /setFormKey\(/g)).toBe(1);
    expect(s).toMatch(/setStartText\(toHM\(s\.sendStartMinute\)\); setEndText\(toHM\(s\.sendEndMinute\)\); setFu1Text\(String\(s\.fu1OffsetMinutes\)\); setPhrases\(\[\.\.\.s\.optOutPhrases\]\);/);
    // `expectedVersion` dihitung ulang pada SETIAP simpan dari `cur.version` yang kini sudah versi baru (bukan konstanta yang ditangkap sekali)
    expect(s).toMatch(/const body = \{ \.\.\.patch, expectedVersion: cur\.version, /);
    // simpan kedua tanpa muat ulang dijaga di E2E (tests/e2e/tahap6-followup-ui.spec.ts, skenario 2b dan 2c)
  });
});

describe("@tahap-6 UI follow-up statis: PR P115-2 (konfirmasi inline sebelum frasa BAWAAN dihapus; acknowledgeRemovedDefaults; pulihkan; ADR-0050)", () => {
  const confirmBlock = () => {
    const s = code[SETTINGS]!;
    const i = s.indexOf("pendingRemove !== null && phrases.includes(pendingRemove)");
    expect(i).toBeGreaterThan(-1);
    return s.slice(i, s.indexOf("missingDefaults.length > 0 && <p", i));
  };

  it("tombol 'Hapus': frasa BAWAAN (`defaultSet.has(p)`, daftar `defaults.optOutPhrases` dari server) membuka konfirmasi; frasa non-bawaan dihapus langsung; SATU-SATUNYA jalan frasa keluar dari draf adalah `removeFrom` (dipanggil dari cabang non-bawaan dan dari 'Ya, hapus frasa bawaan')", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/onClick=\{\(\) => \{ if \(defaultSet\.has\(p\)\) setPendingRemove\(p\); else removeFrom\(p\); \}\}>Hapus<\/button>/);
    expect(s).toMatch(/const defaultSet = new Set\(defaults\.optOutPhrases\);/);
    expect(count(s, /setPhrases\(phrases\.filter\(/g)).toBe(1); // hanya di dalam removeFrom
    expect(s).toMatch(/const removeFrom = \(p: string\) => \{ setPhrases\(phrases\.filter\(\(x\) => x !== p\)\); /);
    expect(count(s, /\bremoveFrom\(/g)).toBe(2); // dua pemanggil: cabang non-bawaan dan konfirmasi (definisi berbentuk `removeFrom = (`)
    expect(s).toMatch(/onClick=\{\(\) => \{ const p = pendingRemove; setPendingRemove\(null\); removeFrom\(p\); \}\}>Ya, hapus frasa bawaan<\/button>/);
    // tidak ada window.confirm (konfirmasi di dalam aplikasi)
    expect(s).not.toMatch(/window\.confirm|\bconfirm\(/);
  });

  it("konfirmasi INLINE: satu pada satu waktu (`pendingRemove` bernilai satu frasa), grup bernama, wilayah aria-live, penjelasan terhubung ke tombol konfirmasi (aria-describedby), tombol 'Ya, hapus frasa bawaan' dan 'Batal' bertipe button", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/const \[pendingRemove, setPendingRemove\] = useState<string \| null>\(null\);/);
    const b = confirmBlock();
    expect(b).toMatch(/<div role="group" aria-label="Konfirmasi hapus frasa bawaan">/);
    expect(b).toMatch(/<Notice kind="warn"><span id="fu-del-default-note">/);
    expect(b).toMatch(/<button type="button" ref=\{yesRemoveRef\} aria-describedby="fu-del-default-note" onClick=/);
    expect(b).toMatch(/<button type="button" className="secondary" onClick=\{\(\) => \{ refocusPhrase\.current = pendingRemove; setPendingRemove\(null\); \}\}>Batal<\/button>/);
    // wilayah aria-live berada di luar kondisi (sudah ada sebelum konfirmasi muncul) sehingga pengumuman terbaca
    expect(s).toMatch(/<div aria-live="polite">\s*\{pendingRemove !== null && phrases\.includes\(pendingRemove\) && \(/);
    // dibatalkan oleh aksi yang mengganti seluruh daftar atau menyimpan
    expect(s).toMatch(/setPhrases\(\[\.\.\.defaults\.optOutPhrases\]\); setPendingRemove\(null\);/);
    // Diubah di putaran 2 (U-R3; dulu `setPhrases([...phrases, ...missingDefaults])` = frasa dipulihkan ke AKHIR daftar): kini ke posisinya lewat `restoreMissingDefaults`.
    expect(s).toMatch(/setPhrases\(restoreMissingDefaults\(phrases, missingDefaults, cur\.optOutPhrases, defaults\.optOutPhrases\)\); setPendingRemove\(null\);/);
  });

  it("teks konfirmasi jujur terhadap `optout.ts`: menyebut frasa itu, D-61/D-66, bahwa pelanggan yang menulisnya TIDAK lagi tercatat berhenti secara otomatis dan tetap dapat menerima follow-up, jalur manual 'Tandai berhenti (opt-out)', dan bahwa perubahan baru berlaku setelah disimpan; tanpa klaim keamanan berlebihan", () => {
    const b = confirmBlock();
    expect(b).toMatch(/Frasa &quot;\{pendingRemove\}&quot; termasuk permintaan berhenti yang wajib dikenali secara bawaan \(D-61, D-66\)\./);
    expect(b).toMatch(/pelanggan yang menulisnya TIDAK lagi tercatat berhenti secara otomatis dan tetap dapat menerima follow-up/);
    expect(b).toMatch(/FU-1 dan FU-2, juga sesudah balasan AI berikutnya/);
    expect(b).toMatch(/admin menandai opt-out manual dari inbox \(&quot;Tandai berhenti \(opt-out\)&quot;\)/);
    expect(b).toMatch(/Penghapusan baru berlaku setelah Anda menekan &quot;Simpan pengaturan&quot;\./);
    expect(b).not.toMatch(/\b(?:aman|terlindungi|dijamin)\b/i);
  });

  it("fokus dikelola (pola U-06): konfirmasi muncul ⇒ 'Ya, hapus frasa bawaan' difokuskan; Batal ⇒ kembali ke tombol 'Hapus' frasa itu (ref per frasa); sesudah menghapus ⇒ kolom 'Tambah frasa'", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/if \(pendingRemove !== null\) yesRemoveRef\.current\?\.focus\(\);/);
    expect(s).toMatch(/else if \(refocusPhrase\.current !== null\) \{ removeBtnRefs\.current\.get\(refocusPhrase\.current\)\?\.focus\(\); refocusPhrase\.current = null; \}/);
    expect(s).toMatch(/\}, \[pendingRemove\]\);/);
    expect(s).toMatch(/aria-label=\{`Hapus frasa \$\{p\}`\} ref=\{\(el\) => \{ if \(el\) removeBtnRefs\.current\.set\(p, el\); else removeBtnRefs\.current\.delete\(p\); \}\}/);
    expect(s).toMatch(/const removeFrom = \(p: string\) => \{[^}]*newPhraseRef\.current\?\.focus\(\); \};/);
  });

  it("`acknowledgeRemovedDefaults` = frasa bawaan yang ada di daftar TERSIMPAN tetapi tidak di draf; dikirim hanya bila daftar frasa ikut berubah DAN ada yang terhapus; tidak pernah dikirim berisi frasa yang tidak ada di `defaults` dari server", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/const removedSaved = cur\.optOutPhrases\.filter\(\(p\) => defaultSet\.has\(p\) && !phrases\.includes\(p\)\);/);
    expect(s).toMatch(/\.\.\.\(patch\.optOutPhrases && removedSaved\.length > 0 \? \{ acknowledgeRemovedDefaults: removedSaved \} : \{\}\)/);
    expect(count(s, /acknowledgeRemovedDefaults/g)).toBe(1);
  });

  it("'Pulihkan frasa bawaan (N)': muncul hanya bila ada frasa bawaan yang tidak ada di draf, N = jumlahnya, menambahkannya kembali ke DRAF (tanpa menyimpan) dengan pemeriksaan batas daftar; catatan tetap menyebut frasa bawaan yang hilang dan akibatnya", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/const missingDefaults = defaults\.optOutPhrases\.filter\(\(p\) => !phrases\.includes\(p\)\);/);
    expect(s).toMatch(/\{missingDefaults\.length > 0 && <div className="auto"><button type="button" className="secondary" onClick=\{restoreDefaults\}>Pulihkan frasa bawaan \(\{missingDefaults\.length\}\)<\/button><\/div>\}/);
    expect(s).toMatch(/if \(phrases\.length \+ missingDefaults\.length > limits\.phrasesMax\) \{ setPhraseMsg\(/);
    expect(s).toMatch(/Frasa bawaan yang TIDAK ada di daftar ini: \{missingDefaults\.join\(", "\)\}\. Pelanggan yang menulis frasa itu tidak tercatat berhenti secara otomatis dan tetap dapat menerima follow-up\./);
    // memulihkan tidak memanggil server (hanya draf) — `restoreDefaults` tidak berisi api<…>
    const r = s.slice(s.indexOf("const restoreDefaults = () => {"), s.indexOf("const addPhrase = () => {"));
    expect(r).not.toMatch(/\bapi</);
  });

  it("tombol Simpan tetap mengikuti `valid` dan `dirty` (tanpa kondisi baru yang membuat penghapusan frasa bawaan 'tersimpan' tanpa konfirmasi); tidak ada daftar frasa bawaan yang ditulis ulang di klien", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/<button type="submit" disabled=\{busy \|\| !valid \|\| !dirty\}>/);
    expect(s).not.toMatch(/"stop"|"berhenti"|jangan kirim lagi|unsubscribe/i);
    expect(s).not.toMatch(/jgn kirim|stop promosi|berhenti kirim wa|hubungi saya lagi/i);
  });

  it("kosakata kejujuran dijaga pada teks baru: tanpa 'lulus', 'terhubung', atau 'aktif' di teks tampilan (AGENTS §4), dan semua <button> bertipe eksplisit", () => {
    const s = code[SETTINGS]!;
    expect(visibleCode(SETTINGS)).not.toMatch(/\b(?:lulus|terhubung|aktif)\b/i);
    expect(s).not.toMatch(/<button\b(?! type=")/);
    expect(count(s, /<button type="submit"/g)).toBe(1);
  });

  it("U-R1: teks konfirmasi, catatan tetap, dan butir D-67 jujur bahwa daftar yang SAMA dipakai untuk teks tombol balasan cepat/interaktif template (D-67) dan untuk memindai pesan lama saat jadwal baru dibuat: menghapus frasa juga membuat tombol bertuliskan frasa itu TIDAK lagi dicatat opt-out; butir D-67 bersyarat", () => {
    const s = code[SETTINGS]!;
    const b = confirmBlock();
    expect(b).toMatch(/Akibat yang sama berlaku bagi pelanggan yang menekan tombol balasan cepat atau tombol interaktif pada template yang bertuliskan frasa itu \(D-67\)/);
    expect(b).toMatch(/daftar ini juga dipakai untuk teks tombol dan untuk memindai pesan lama saat jadwal baru dibuat, jadi tombol itu tidak lagi dicatat opt-out secara otomatis/);
    expect(b.indexOf("Akibat yang sama berlaku")).toBeGreaterThan(b.indexOf("Tandai berhenti"));
    expect(b.indexOf("Akibat yang sama berlaku")).toBeLessThan(b.indexOf("Penghapusan baru berlaku"));
    // catatan tetap (frasa bawaan yang hilang dari daftar)
    expect(s).toMatch(/Frasa bawaan yang TIDAK ada di daftar ini: \{missingDefaults\.join\(", "\)\}\. Pelanggan yang menulis frasa itu tidak tercatat berhenti secara otomatis dan tetap dapat menerima follow-up\. Hal yang sama berlaku bagi pelanggan yang menekan tombol balasan cepat atau tombol interaktif pada template yang bertuliskan frasa itu \(D-67\): tombol itu tidak dicatat opt-out secara otomatis\.<\/p>\}/);
    // butir D-67 pada "Keputusan yang berlaku": opt-out dari tombol BERSYARAT pada isi daftar; penerusan D-51 tidak diubah
    const at = s.indexOf("<li><strong>D-67</strong>");
    expect(at).toBeGreaterThan(-1);
    const li = s.slice(at, s.indexOf("</li>", at));
    expect(li).toMatch(/dicatat opt-out selama teks tombolnya ada di daftar frasa opt-out di bawah/);
    expect(li).toMatch(/daftar yang sama dipakai untuk pesan yang diketik dan untuk teks tombol balasan cepat atau interaktif/);
    expect(li).toMatch(/tetap diteruskan ke admin \(D-51\); itu pengecualian dari D-61\./);
    expect(li).toMatch(/Bila frasa itu dihapus dari daftar, tombol bertuliskan frasa itu tidak lagi dicatat opt-out secara otomatis\./);
    // tanpa klaim berlebihan (bentuk payload tombol nyata belum terbukti: ADR-0047 §3b)
    expect(li).not.toMatch(/\b(?:dijamin|pasti|selalu)\b/i);
    expect(b).not.toMatch(/\b(?:dijamin|pasti|selalu)\b/i);
  });

  it("U-R3: 'Pulihkan frasa bawaan (N)' mengembalikan frasa ke POSISINYA (daftar tersimpan dulu, lalu urutan bawaan), bukan ke akhir daftar: struktur + PERILAKU fungsi murni `restoreMissingDefaults` (hapus lalu pulihkan sebelum menyimpan ⇒ daftar IDENTIK dengan yang tersimpan, jadi `dirty` salah)", () => {
    const s = code[SETTINGS]!;
    expect(s).toMatch(/setPhrases\(restoreMissingDefaults\(phrases, missingDefaults, cur\.optOutPhrases, defaults\.optOutPhrases\)\); setPendingRemove\(null\);/);
    expect(s).not.toMatch(/setPhrases\(\[\.\.\.phrases, \.\.\.missingDefaults\]\)/); // perilaku lama: ke akhir daftar
    expect(count(s, /\brestoreMissingDefaults\(/g)).toBe(2); // definisi + satu pemanggil
    // `dirty` membandingkan menurut URUTAN (itulah sebabnya urutan pulihan penting)
    expect(s).toMatch(/phrases\.join\("\\u0000"\) !== cur\.optOutPhrases\.join\("\\u0000"\)/);
    // fungsi murni: tanpa pemanggilan jaringan/state di dalamnya
    const raw = /^function restoreMissingDefaults\([\s\S]*?^\}$/m.exec(read(SETTINGS));
    expect(raw, "fungsi `restoreMissingDefaults` ada di komponen").not.toBeNull();
    expect(strip(raw![0])).not.toMatch(/\bapi<|\bset[A-Z]\w*\(|\buse[A-Z]\w*\(|\bfetch\(/);

    // PERILAKU: sumber fungsi diambil dari komponen yang sama lalu dijalankan (bukan salinan di tes)
    const js = ts.transpileModule(raw![0], { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const restore = new Function(`${js}\nreturn restoreMissingDefaults;`)() as (draft: readonly string[], missing: readonly string[], saved: readonly string[], defaults: readonly string[]) => string[];
    const D = [...DEFAULT_SETTINGS.optOutPhrases];
    expect(D.length).toBe(11);
    const missingOf = (draft: readonly string[]) => D.filter((p) => !draft.includes(p));
    const same = (a: readonly string[], b: readonly string[]) => a.join("\u0000") === b.join("\u0000");

    // (1) tersimpan = bawaan + frasa tambahan; SEMUA himpunan bagian frasa bawaan dihapus (konfirmasi) lalu dipulihkan SEBELUM menyimpan ⇒ identik dengan yang tersimpan
    const saved1 = [...D, "cukup sekian", "tutup chat"];
    let cases = 0;
    for (let mask = 1; mask < 1 << D.length; mask++) {
      const draft = saved1.filter((p) => { const i = D.indexOf(p); return i < 0 || !(mask & (1 << i)); });
      const out = restore(draft, missingOf(draft), saved1, D);
      if (!same(out, saved1)) throw new Error(`pulihan tidak identik untuk mask ${mask}: ${JSON.stringify(out)}`);
      cases++;
    }
    expect(cases).toBe((1 << D.length) - 1);
    // saksi bug lama: menambahkan ke AKHIR membuat urutan berbeda (itulah `dirty` palsu); fungsi baru tidak
    const draftStop = saved1.filter((p) => p !== "stop");
    expect(same([...draftStop, ...missingOf(draftStop)], saved1)).toBe(false);
    expect(same(restore(draftStop, ["stop"], saved1, D), saved1)).toBe(true);

    // (2) urutan tersimpan yang BUKAN urutan bawaan (mis. hasil pemulihan gaya lama di akhir) dan frasa tambahan di tengah: posisi tersimpan yang dipakai
    const saved2 = ["jangan kirim lagi", "stop", "tambahan satu", "unsubscribe", "berhenti", "stop promosi", "tambahan dua", "jgn kirim lagi"];
    const draft2 = saved2.filter((p) => p !== "stop" && p !== "unsubscribe" && p !== "tambahan satu");
    expect(restore(draft2, ["stop", "unsubscribe"], saved2, D)).toEqual(saved2.filter((p) => p !== "tambahan satu")); // frasa tambahan yang dihapus tetap terhapus; yang dipulihkan kembali ke tempatnya

    // (3) frasa bawaan yang TIDAK ada di daftar tersimpan (dihapus dan disimpan lebih dulu): urutan bawaan; frasa tambahan tidak bergeser dan tetap di akhir
    const saved3 = ["berhenti", "unsubscribe", "cukup sekian"];
    expect(restore(saved3, missingOf(saved3), saved3, D)).toEqual([...D, "cukup sekian"]);
    // (4) murni: masukan tidak diubah; tidak ada yang hilang ⇒ daftar sama
    const inDraft = [...D]; const inMissing = ["stop"];
    expect(restore(inDraft, inMissing, D, D)).toEqual(D);
    expect(inDraft).toEqual(D); expect(inMissing).toEqual(["stop"]);
  });
});
