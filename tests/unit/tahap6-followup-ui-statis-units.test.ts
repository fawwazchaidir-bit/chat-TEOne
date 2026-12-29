/**
 * @tahap-6 PR B2 (ADR-0048) — bukti STATIS atas UI follow-up: panel percakapan (`follow-up-panel.tsx`), halaman pengaturan (`follow-up-settings.tsx` + `app/(app)/follow-up/page.tsx`), menu (`layout.tsx`), dan pemasangan di inbox
 * (`inbox-app.tsx`: panel + chip filter). Status = DIRANCANG sebagai bukti simulasi (analisis sumber, tanpa DB, tanpa browser); BUKAN bukti perilaku di browser (uji Playwright ada di tests/e2e/tahap6-followup-ui.spec.ts) dan BUKAN bukti Meta nyata.
 * Yang dijaga di sini: flag `follow_up` dan izin dihitung di SERVER lalu hanya dicerminkan (flag mati ⇒ "Belum tersedia" dan tanpa permintaan jaringan; tombol aksi tersembunyi tanpa `followup.control`); komponen klien tidak memuat modul server
 * dan hanya mengimpor dari `view-types` (tipe dan konstanta murni: panel dan halaman pengaturan memakai `import type`; inbox-app mengimpor konstanta filter dan tipenya); setiap endpoint yang dipanggil UI adalah route nyata dengan metode yang diekspor; payload mutasi memakai bidang yang benar (PATCH hanya field yang berubah); teks berbahasa Indonesia tanpa klaim
 * "lulus"/"terhubung"; menu nyata hanya bila flag menyala DAN izin ada; filter inbox memakai `FOLLOW_UP_INBOX_FILTERS`; teks halaman "Belum tersedia" dan baris status modul tidak basi.
 * Putaran perbaikan (peninjauan PR B2): U-01 teks penerapan pengaturan, U-02 status satu kalimat di tiga permukaan, U-03 `refreshKey` + "Dimuat pukul", U-04 riwayat versi dimuat ulang sesudah simpan, U-05 filter inbox mengikuti nav server,
 * U-06 pengelolaan fokus, U-07 bantuan frasa opt-out, dan menu tanpa entri "Belum tersedia" yang sesat saat flag menyala.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MODULE_STATUS } from "@/modules/feature-flags/module-status";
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
    expect(s).toMatch(/api<Settings>\("PATCH", "\/api\/v1\/follow-up\/settings", patch\)/);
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
