/**
 * @tahap-6 PR A (ADR-0045) — bukti STATIS atas UI template: `inbox-app.tsx` (tab Template + penanda pesan), `template-sender.tsx` (kirim template manual),
 * `template-sync-panel.tsx` (sinkron daftar per channel). Status = DIRANCANG sebagai bukti simulasi (analisis sumber, tanpa DB, tanpa browser); hasil eksekusi dicatat di PR/laporan
 * Tahap 6; BUKAN bukti perilaku di browser (uji Playwright ada di tests/e2e/tahap6-template.spec.ts) dan BUKAN bukti Meta nyata. Yang dijaga di sini: flag mati ⇒ "Belum tersedia" dan tanpa
 * permintaan jaringan, tanpa innerHTML, tanpa form bersarang, pratinjau memakai fungsi MURNI yang sama dengan server (bukan barrel adapter yang memuat kode server), tidak ada modul
 * server pada berkas klien, serta perilaku UI terbaru: pilihan template dikosongkan sesudah sukses, isian parameter tanpa maxLength (nilai >512 ditolak dengan pesan, tidak dipotong),
 * pratinjau role="group", badan respons 2xx tak terbaca tidak menjadi TypeError, dan mode komposer efektif = mode pertama yang diizinkan.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
/** Tanpa komentar (blok, JSX, baris): hanya kode dan teks UI yang diperiksa. */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");

const INBOX = "src/components/inbox-app.tsx";
const SENDER = "src/components/template-sender.tsx";
const SYNC = "src/components/template-sync-panel.tsx";
const FILES = [INBOX, SENDER, SYNC];
const code = Object.fromEntries(FILES.map((f) => [f, strip(read(f))])) as Record<string, string>;
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
const importsOf = (s: string) => [...s.matchAll(/(?:^|\n)\s*import\b[^;]*?\bfrom\s+"([^"]+)"/g)].map((m) => m[1]!);

describe("@tahap-6 UI statis: berkas ada, 'use client', dan tidak memuat modul server", () => {
  it("ketiga berkas ada dan berstatus 'use client' (klien murni)", () => {
    for (const f of FILES) {
      expect(existsSync(path.join(root, f)), f).toBe(true);
      expect(read(f).startsWith('"use client";'), f).toBe(true);
    }
  });

  it("impor berkas klien: hanya react, berkas komponen sebelah, dan modul MURNI yang diizinkan (template-spec, inbox/ai-status) — tanpa DB, env, http server, barrel modul", () => {
    // PR B2 (ADR-0048): `inbox-app.tsx` kini mengimpor `FOLLOW_UP_INBOX_FILTERS` + tipe dari `follow-up/view-types` (berkas MURNI tanpa impor lain; dijaga tahap6-followup-ui-statis-units.test.ts). Hanya berkas itu yang ditambahkan; daftar lain tidak berubah.
    const ALLOWED_ALIAS = new Set(["@/modules/whatsapp-adapter/template-spec", "@/modules/inbox/ai-status", "@/modules/follow-up/view-types"]);
    for (const f of FILES) {
      for (const imp of importsOf(code[f]!)) {
        if (imp === "react") continue;
        if (imp.startsWith("./")) { expect(existsSync(path.join(root, "src/components", `${imp.slice(2)}.tsx`)) || existsSync(path.join(root, "src/components", `${imp.slice(2)}.ts`)), `${f} → ${imp}`).toBe(true); continue; }
        expect(ALLOWED_ALIAS.has(imp), `${f} mengimpor ${imp}`).toBe(true);
      }
      expect(code[f], f).not.toMatch(/from\s+"(?:node:|drizzle-orm|pg"|next\/headers|server-only|@\/db|@\/lib\/)/);
      expect(code[f], f).not.toMatch(/\brequire\(|process\.env/);
    }
  });

  it("pratinjau dan validasi diimpor dari berkas MURNI '@/modules/whatsapp-adapter/template-spec' — BUKAN dari barrel '@/modules/whatsapp-adapter' (memuat klien Meta, DB, env)", () => {
    for (const f of FILES) {
      expect(read(f), f).not.toMatch(/from\s+"@\/modules\/whatsapp-adapter"/);
      expect(read(f), f).not.toMatch(/from\s+"@\/modules\/(?:templates|inbox|conversations-messages)"/); // barrel modul server
    }
    const imp = code[SENDER]!.match(/import\s*\{([^}]*)\}\s*from\s*"@\/modules\/whatsapp-adapter\/template-spec"/);
    expect(imp, "template-sender mengimpor dari template-spec").not.toBeNull();
    const names = imp![1]!.split(",").map((x) => x.trim().replace(/^type\s+/, ""));
    for (const n of ["renderTemplatePreview", "validateParamValues", "paramProblem"]) expect(names, n).toContain(n);
  });

  it("template-sender TIDAK menyalin logika render/validasi: tidak ada regex pengganti {{n}} sendiri; pratinjau dan validasi hanya lewat fungsi bersama", () => {
    const c = code[SENDER]!;
    expect(c).toMatch(/renderTemplatePreview\(/);
    expect(c).toMatch(/validateParamValues\(/);
    expect(c).not.toMatch(/\.replace\(\s*\/[^/\n]*\\\{\\\{/);   // tidak ada .replace(/\{\{...) sendiri
    expect(c).not.toMatch(/\.matchAll\(\s*\/[^/\n]*\\\{\\\{/);
    expect(c).not.toMatch(/PARAM_MAX_LEN\s*=|const\s+MAX_PARAM/); // batas parameter hanya dari berkas bersama (diimpor, bukan didefinisikan ulang)
  });
});

describe("@tahap-6 UI statis: tanpa innerHTML dan tanpa eksekusi teks dinamis", () => {
  it("tidak ada innerHTML, dangerouslySetInnerHTML, insertAdjacentHTML, document.write, eval, new Function (teks template dan nilai parameter dirender sebagai teks React)", () => {
    for (const f of FILES) {
      expect(code[f], f).not.toMatch(/innerHTML|dangerouslySetInnerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/);
    }
  });
  it("pratinjau di template-sender dirender sebagai anak teks React (preview.header/body/footer) — bukan atribut HTML mentah", () => {
    const c = code[SENDER]!;
    expect(c).toMatch(/\{preview\.header\}/);
    expect(c).toMatch(/\{preview\.body\}/);
    expect(c).toMatch(/\{preview\.footer\}/);
    expect(c).toMatch(/whiteSpace:\s*"pre-wrap"/);   // baris baru pada pratinjau tampil apa adanya, tanpa HTML
  });
});

describe("@tahap-6 UI statis: 'Belum tersedia' selama fitur mati, tanpa permintaan jaringan", () => {
  const naShown = (c: string) => /Belum tersedia/.test(c) || (/<NotAvailable\b/.test(c) && /import\s*\{[^}]*\bNotAvailable\b[^}]*\}\s*from\s*"\.\/ui"/.test(c));
  it("komponen NotAvailable bersama benar-benar menampilkan teks 'Belum tersedia'", () => {
    expect(strip(read("src/components/ui.tsx"))).toMatch(/export const NotAvailable = [^\n]*Belum tersedia/);
  });
  it("ketiga berkas memuat penanda 'Belum tersedia' (teks literal atau komponen NotAvailable)", () => {
    for (const f of FILES) expect(naShown(code[f]!), f).toBe(true);
    expect(code[INBOX]).toMatch(/Template: Belum tersedia\./);   // bilah jendela layanan: di luar jendela + fitur mati
    expect(code[INBOX]).toMatch(/Belum tersedia: fitur template belum menyala/);
  });
  it("inbox-app: tab Template hanya aktif bila flag menyala DAN izin template ada; flag mati = tab dinonaktifkan; TemplateSender hanya dirender pada mode template (jadi tanpa permintaan saat mati)", () => {
    const c = code[INBOX]!;
    expect(c).toMatch(/const templateOn = !!detail\.templatesEnabled && !!detail\.can\.template;/);
    expect(c).toMatch(/const templateOff = !detail\.templatesEnabled && detail\.can\.reply;/);
    // mode efektif: pilihan pengguna bila diizinkan, selain itu MODE PERTAMA yang diizinkan (balas → catatan → template); mode template tidak dapat dipertahankan bila fitur/izin hilang
    expect(c).toMatch(/const modeAllowed = \(m: "balas" \| "catatan" \| "template"\) => \(m === "balas" \? !!detail\.can\.reply : m === "catatan" \? !!detail\.can\.note : templateOn\);/);
    expect(c).toMatch(/const mode = modeAllowed\(modeState\) \? modeState : \(\["balas", "catatan", "template"\] as const\)\.find\(modeAllowed\) \?\? "balas";/);
    expect(c).not.toMatch(/modeState === "template" && !templateOn/);              // rumusan lama (hanya memperbaiki mode template; pengguna tanpa izin balas tetap mendapat formulir balasan)
    expect(c).toMatch(/\{templateOff && <button type="button"[^\n]*disabled[^\n]*<NotAvailable/); // tab nonaktif + penanda
    expect(count(c, /<TemplateSender\b/g)).toBe(1);
    expect(c).toMatch(/if \(mode === "template"\) return <form[^\n]*<TemplateSender key=\{c\.id\} conversationId=\{c\.id\} onSent=\{onSent\} \/>/);
    // tidak ada permintaan jaringan template di inbox-app sendiri (hanya di TemplateSender)
    expect(c).not.toMatch(/\/templates?["`'/]/);
  });
  it("template-sender: server 404 FEATURE_DISABLED ⇒ tampil 'Belum tersedia' (tidak dianggap galat biasa), pada pemuatan daftar maupun kirim", () => {
    const c = code[SENDER]!;
    expect(count(c, /r\.status === 404 && r\.error\.code === "FEATURE_DISABLED"/g)).toBe(2);
    expect(c).toMatch(/if \(off\) return <p[^\n]*<NotAvailable stage=\{6\} \/>/);
  });
  it("template-sync-panel: flag mati ⇒ hanya teks 'Belum tersedia' (komponen aktif TIDAK dirender sehingga tak ada permintaan); daftar dimuat malas (tanpa useEffect/pemuatan saat tampil)", () => {
    const c = code[SYNC]!;
    expect(c).toMatch(/if \(!view\.available\) return <p[^\n]*<NotAvailable stage=\{6\} \/>/);
    expect(c).toMatch(/return <ActivePanel channelId=\{channelId\} view=\{view\} \/>;/);
    expect(c).not.toMatch(/\buseEffect\b/);
    expect(c).toMatch(/if \(off\) return <p[^\n]*<NotAvailable stage=\{6\} \/>/);
    expect(c).toMatch(/r\.status === 404 && r\.error\.code === "FEATURE_DISABLED"/);
  });
  it("halaman Channel menghitung flag template_whatsapp DI SERVER (mati ⇒ { available: false }; BUKAN flag follow_up); izin dihitung di server per channel; tombol hanya mencerminkannya", () => {
    const page = strip(read("src/app/(app)/channel/page.tsx"));
    // Asersi lama menyebut flag `follow_up`; sejak flag dipisah (masukan peninjauan PR #105) panel template mengikuti `template_whatsapp`. Ditambah: `follow_up` tidak boleh dipakai di halaman ini.
    expect(page).toMatch(/const templatesOn = connectorOn && \(await isFeatureEnabled\("template_whatsapp"\)\);/);
    expect(page).not.toMatch(/templatesOn[^\n]*"follow_up"/); // penentu panel template tidak boleh follow_up (halaman ini boleh memuat follow_up untuk keperluan follow-up kelak, PR B)
    expect(page).toMatch(/!templatesOn\s*\?\s*\{ available: false \}/);
    expect(page).toMatch(/canView: ctx\.perms\.can\("template\.view", c\.id\), canSync: ctx\.perms\.can\("template\.sync", c\.id\)/);
    expect(page).toMatch(/operational: c\.isOperational/);
  });
  it("data percakapan dari server memuat templatesEnabled (flag template_whatsapp, bukan follow_up) dan can.template (izin template.send + akses percakapan) — UI tidak menghitungnya sendiri", () => {
    const list = strip(read("src/modules/inbox/list.ts"));
    // Asersi lama menyebut flag `follow_up`; diganti `template_whatsapp` karena flag dipisah. Ditambah: `follow_up` tidak boleh menentukan templatesEnabled.
    expect(list).toMatch(/templatesEnabled: await isFeatureEnabled\("template_whatsapp"\)/);
    expect(list).not.toMatch(/templatesEnabled[^\n]*"follow_up"/); // `follow_up` tidak boleh menentukan templatesEnabled (berkas bersama: PR B boleh menambah status follow-up di sini)
    expect(list).toMatch(/template: await canAccessConversation\(ctx, id, "template"\)/);
  });
});

describe("@tahap-6 UI statis: halaman 'Belum tersedia' untuk Template & Follow-up menyebut KEDUA flag sebagai flag terpisah dan tidak mengklaim hasil", () => {
  it("entri template-followup menyebut template_whatsapp (template, sudah ada kodenya) dan follow_up (belum dibuat) sebagai dua flag; tanpa kata 'lulus'/'aktif'", () => {
    const page = read("src/app/(app)/belum-tersedia/[modul]/page.tsx");
    const i = page.indexOf('"template-followup":');
    expect(i).toBeGreaterThan(-1);
    const entry = page.slice(i, page.indexOf("\n", i));
    expect(entry).toMatch(/template_whatsapp/);
    expect(entry).toMatch(/follow_up/);
    expect(entry).toMatch(/belum terbukti nyata/);
    expect(entry).toMatch(/belum dibuat/);
    expect(entry).not.toMatch(/\b(lulus|aktif)\b/i);
  });
});

describe("@tahap-6 UI statis: nama tombol, tidak ada <form> bersarang, kirim ganda aman", () => {
  it("tombol bernama 'Kirim template' (kirim) dan 'Sinkronkan daftar template' (sinkron); tab 'Template'", () => {
    expect(code[SENDER]).toMatch(/"Kirim template"/);
    expect(code[SENDER]).toMatch(/Muat ulang daftar/);
    expect(code[SYNC]).toMatch(/Sinkronkan daftar template/);
    expect(code[INBOX]).toMatch(/onClick=\{\(\) => setMode\("template"\)\}>Template<\/button>/);
  });
  it("template-sender dan template-sync-panel tidak memuat <form> (panel ada di dalam <form> komposer/halaman) dan SEMUA tombolnya type=\"button\" (Enter tidak mengirim, tidak ada submit tersirat)", () => {
    for (const f of [SENDER, SYNC]) {
      expect(code[f], f).not.toMatch(/<form\b|<\/form>|type="submit"|onSubmit=/);
      const buttons = count(code[f]!, /<button\b/g);
      expect(buttons, f).toBeGreaterThanOrEqual(2);
      expect(count(code[f]!, /<button type="button"/g), `${f}: setiap <button> berjenis type="button"`).toBe(buttons);
    }
  });
  it("inbox-app: TemplateSender berada di DALAM satu <form> komposer (bukan form kedua); tombol tab semuanya type=\"button\"; kirim teks biasa tidak berjalan pada mode template", () => {
    const c = code[INBOX]!;
    const line = c.split("\n").find((l) => l.includes("<TemplateSender")) ?? "";
    expect(count(line, /<form\b/g)).toBe(1);
    expect(count(line, /<\/form>/g)).toBe(1);
    const tabs = c.match(/const tabs = \(([\s\S]*?)\n {2}\);/)?.[1] ?? "";
    expect(count(tabs, /<button\b/g)).toBe(4);
    expect(count(tabs, /<button type="button"/g)).toBe(4);
    expect(c).toMatch(/if \(busy \|\| mode === "template"\) return;/);
  });
  it("kirim ganda: klik dikunci (busyRef + tombol disabled saat busy); kunci idempotensi dibuat malas sekali per percobaan dan TIDAK dirotasi pada galat jaringan (ulang aman = satu pesan)", () => {
    const c = code[SENDER]!;
    expect(c).toMatch(/if \(busyRef\.current \|\| !selected \|\| !check \|\| !check\.ok\) return;/);
    expect(c).toMatch(/disabled=\{busy \|\| loading \|\| !selected \|\| !check \|\| !check\.ok\} onClick=\{\(\) => void send\(\)\}/);
    expect(c).toMatch(/keyRef\.current \?\?= crypto\.randomUUID\(\)/);
    const net = c.split("\n").find((l) => l.includes("r.status === 0) { setErr({ message: \"Tidak dapat menghubungi server")) ?? "";
    expect(net).not.toBe("");
    expect(net).not.toMatch(/rotate\(/);
    // rotasi kunci hanya pada tiga keadaan: memilih template lain, mengubah isian, dan sukses (pengiriman berikutnya = pengiriman baru yang disengaja)
    expect(count(c, /\brotate\(\)/g)).toBe(3);
    expect(c).toMatch(/const pick = \(id: string\) => \{ rotate\(\);/);
    expect(c).toMatch(/if \(!selected\) return;\s*rotate\(\);/);
    expect(c).toMatch(/if \(r\.ok\) \{\s*rotate\(\); setHeader\(\[\]\); setBody\(\[\]\);/);
  });
  it("kirim hanya templateId + params + idempotencyKey: penerima TIDAK dikirim dari klien (selalu dari percakapan di server)", () => {
    const c = code[SENDER]!;
    expect(c).toMatch(/api<SendResp>\("POST", `\/api\/v1\/conversations\/\$\{conversationId\}\/template`, \{ templateId: selected\.id, params: \{ header: check\.values\.header, body: check\.values\.body \}, idempotencyKey: getKey\(\) \}\)/);
    expect(c).not.toMatch(/\b(recipient|wa_id|phone|nomor|telepon)\b/i);
    expect(count(c, /api<[A-Za-z]+>\(/g)).toBe(2); // satu GET daftar + satu POST kirim; tidak ada permintaan lain
  });
  it("nilai parameter dipangkas di klien SEBELUM validasi/kirim, dan validasi klien = validateParamValues (server tetap menolak ulang; klien tidak mengisi atau memotong panjang)", () => {
    const c = code[SENDER]!;
    expect(c).toMatch(/const th = hv\.map\(\(v\) => v\.trim\(\)\); const tb = bv\.map\(\(v\) => v\.trim\(\)\);/);
    expect(c).toMatch(/validateParamValues\(selected\.spec, \{ header: th, body: tb \}\)/);
    expect(c).not.toMatch(/\.slice\(0,\s*PARAM_MAX_LEN\)|\.substring\(0,\s*PARAM_MAX_LEN\)/); // tidak memotong nilai panjang diam-diam
  });
});

describe("@tahap-6 UI statis: perilaku terbaru template-sender dan komposer", () => {
  it("inbox-app: mode komposer efektif = pilihan pengguna bila diizinkan, selain itu mode PERTAMA yang diizinkan; pengguna hanya `chat.note` + `template.send` tidak mendapat formulir balasan; tab dan submit memakai mode efektif", () => {
    const c = code[INBOX]!;
    expect(c).toMatch(/const modeAllowed = \(m: "balas" \| "catatan" \| "template"\) => \(m === "balas" \? !!detail\.can\.reply : m === "catatan" \? !!detail\.can\.note : templateOn\);/);
    expect(c).toMatch(/const mode = modeAllowed\(modeState\) \? modeState : \(\["balas", "catatan", "template"\] as const\)\.find\(modeAllowed\) \?\? "balas";/);
    // tanpa izin apa pun (balas, catatan, template) → hanya-lihat; selain itu setidaknya satu mode diizinkan sehingga `?? "balas"` hanya jaring pengaman tipe
    expect(c).toMatch(/if \(!detail\.can\.reply && !detail\.can\.note && !templateOn\) return <p className="small muted composer-note">Anda hanya dapat melihat percakapan ini\.<\/p>;/);
    // setiap tab hanya dirender bila izin/fitur untuk mode itu ada
    expect(c).toMatch(/\{detail\.can\.reply && <button type="button" role="tab"[^\n]*setMode\("balas"\)/);
    expect(c).toMatch(/\{detail\.can\.note && <button type="button" role="tab"[^\n]*setMode\("catatan"\)/);
    expect(c).toMatch(/\{templateOn && <button type="button" role="tab"[^\n]*setMode\("template"\)/);
    // pengiriman dan tampilan memakai `mode` efektif, bukan state mentah (`modeState` hanya dibaca di penentuan mode efektif dan didefinisikan di useState)
    const uses = count(c, /\bmodeState\b/g);
    expect(uses, "modeState: useState + dua pemakaian pada perhitungan mode efektif").toBe(3);
  });

  it("sesudah SUKSES pilihan template dikosongkan (setTemplateId(\"\")) bersama isian dan kunci: tombol kirim nonaktif sampai template dipilih lagi, sehingga klik kedua tidak mengirim pesan kedua", () => {
    const c = code[SENDER]!;
    expect(c).toMatch(/if \(r\.ok\) \{\s*rotate\(\); setHeader\(\[\]\); setBody\(\[\]\); setTemplateId\(""\);/);
    expect(count(c, /setTemplateId\(""\)/g), "hanya pada jalur sukses dan pada 'template terpilih tidak lagi dapat dikirim'").toBe(2);
    // `selected` diturunkan dari templateId: pilihan kosong ⇒ selected = null ⇒ tombol disabled dan send() kembali tanpa permintaan
    expect(c).toMatch(/const selected = list\?\.find\(\(t\) => t\.id === templateId\) \?\? null;/);
    expect(c).toMatch(/disabled=\{busy \|\| loading \|\| !selected \|\| !check \|\| !check\.ok\} onClick=\{\(\) => void send\(\)\}/);
    expect(c).toMatch(/if \(busyRef\.current \|\| !selected \|\| !check \|\| !check\.ok\) return;/);
    // pilihan baru (pick) tetap mengisi templateId dari argumen, bukan mengosongkannya
    expect(c).toMatch(/const pick = \(id: string\) => \{ rotate\(\); setErr\(null\); setFlash\(null\); setGone\(false\); setTemplateId\(id\);/);
  });

  it("badan respons 2xx yang tak terbaca (null/bukan JSON) TIDAK menjadi TypeError: `r.data ?? {}` bertipe Partial dan jatuh ke pesan 'sedang diproses'; status dikenal tetap punya pesan sendiri", () => {
    const c = code[SENDER]!;
    expect(c).toMatch(/const d: Partial<SendResp> = r\.data \?\? \{\};/);
    expect(c).not.toMatch(/const d = r\.data;/);
    for (const st of ["diterima_api", "belum_pasti", "gagal"]) expect(c, st).toContain(`d.status === "${st}"`);
    expect(c).toMatch(/else setFlash\(\{ kind: "info", text: `Template sedang diproses — periksa statusnya di percakapan\.\$\{dup\}` \}\);/);
    // pesan "diterima Meta" tidak mengklaim sampai ke pelanggan (AGENTS §4)
    expect(c).toMatch(/Template diterima Meta \(belum berarti sudah sampai ke pelanggan\)/);
  });

  it("isian parameter TANPA atribut maxLength: nilai lebih dari 512 karakter ditolak validasi dengan pesan yang terlihat (bukan dipotong diam-diam oleh browser); PARAM_MAX_LEN tidak dipakai di klien", () => {
    const c = code[SENDER]!;
    expect(c).not.toMatch(/maxLength/i);
    expect(c).not.toMatch(/\bPARAM_MAX_LEN\b/);
    expect(c).toMatch(/const problem = trimmed === "" \? null : paramProblem\(trimmed\);/);            // paramProblem (berkas bersama) menolak > 512 dengan alasan
    expect(c).toMatch(/aria-invalid=\{problem !== null\} aria-describedby=\{problem \? `\$\{id\}-e` : undefined\}/);
    expect(c).toMatch(/Nilai tidak sah: \{problem\}\./);
    // tombol kirim tetap mengikuti validateParamValues (yang juga menolak > 512), jadi nilai panjang tidak dapat terkirim
    expect(c).toMatch(/const check = selected \? validateParamValues\(selected\.spec, \{ header: th, body: tb \}\) : null;/);
  });

  it("pratinjau: kontainer berperan role=\"group\" dengan nama aksesibel (aria-label tidak dipasang pada <div> tanpa peran); komponen dirender sebagai teks React", () => {
    const c = code[SENDER]!;
    expect(c).toMatch(/<div role="group" aria-label="Pratinjau template" style=\{PREVIEW_STYLE\}>/);
    expect(c).toMatch(/<div role="group" aria-label="Kirim template WhatsApp">/);
    for (const m of c.matchAll(/<div\b[^>]*\baria-label=/g)) expect(m[0], "setiap <div aria-label> wajib punya role").toMatch(/\brole="group"/);
  });
});

describe("@tahap-6 UI statis: kejujuran status dan zona waktu", () => {
  it("template-sender dan template-sync-panel tidak mengklaim 'terhubung', 'lulus', 'aktif', atau 'terverifikasi' (AGENTS §3.7); panel sinkron berlabel belum terbukti nyata", () => {
    for (const f of [SENDER, SYNC]) expect(code[f], f).not.toMatch(/\b(terhubung|lulus|aktif|terverifikasi)\b/i);
    expect(code[SYNC]).toMatch(/Belum terbukti nyata/);
    expect(code[SYNC]).toMatch(/Belum ada uji dengan Meta sungguhan/);
  });
  it("waktu sinkron ditampilkan di zona Asia/Jakarta dan berlabel WIB", () => {
    for (const f of [SENDER, SYNC]) {
      expect(code[f], f).toMatch(/timeZone:\s*"Asia\/Jakarta"/);
      expect(code[f], f).toMatch(/WIB/);
    }
  });
  it("pesan template di percakapan diberi penanda jelas 'Template: <nama>' hanya untuk pesan keluar", () => {
    expect(code[INBOX]).toMatch(/\{out && m\.templateName && <Badge>/);
    expect(code[INBOX]).toMatch(/Template: \{m\.templateName\}/);
  });
  it("sinkron: tombol dinonaktifkan untuk channel operasional dan channel yang belum dipetakan; galat jaringan tidak memicu percobaan ulang otomatis", () => {
    const c = code[SYNC]!;
    expect(c).toMatch(/disabled=\{syncing \|\| view\.operational \|\| !view\.connected\}/);
    expect(c).toMatch(/if \(busy\.current\) return;/);
    expect(c).not.toMatch(/setTimeout|setInterval/);   // tidak ada percobaan ulang atau polling otomatis
    expect(code[SENDER]).not.toMatch(/setInterval/);
  });
});
