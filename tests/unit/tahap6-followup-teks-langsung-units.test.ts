/**
 * @tahap-6 PR R2 / P115-4 (temuan pemeriksaan PR #115, `docs/gates/audit-pr115-2026-12-28.md` §4): kalimat "teks baru LANGSUNG berlaku" di dekat tombol "Simpan sebagai versi baru" pada tim yang follow-up-nya
 * SUDAH diaktifkan. Bukti MURNI dan STATIS: sumber komponen `follow-up-settings.tsx` dianalisis dan fungsi murni `liveTextNote` diambil dari sumber lalu DIJALANKAN (bukan salinan; pola U-R3 di
 * tahap6-followup-ui-statis-units.test.ts). Status = Terbukti simulasi bila lulus; BUKAN bukti perilaku di browser (E2E skenario 2 dan 2d) dan BUKAN bukti Meta nyata.
 *
 * Yang dijaga: (1) kalimat tampil HANYA bila `team.active && team.enabled` (kondisi efektif runner, bukan `ready`); (2) isi kalimat jujur dan sempit (tidak menjanjikan waktu, hanya langkah tim itu yang belum dikirim);
 * (3) letak (tepat di atas tombol simpan teks, `role="note"` bukan status yang diumumkan ulang) dan aksesibilitas (`aria-describedby` pada tombol); (4) kalimat TIDAK ada pada form pengaturan umum.
 * Data sintetis; tanpa data pelanggan.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const SETTINGS = "src/components/follow-up-settings.tsx";
const src = readFileSync(path.join(root, SETTINGS), "utf8");
/** Tanpa komentar (blok, JSX, baris): sama dengan tahap6-followup-ui-statis-units.test.ts. */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const code = strip(src);
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

type NoteFn = (step: 1 | 2, team: { active: boolean; enabled: boolean }) => string | null;
/** Sumber fungsi murni (dari `function liveTextNote(` sampai `}` di kolom 0). Belum ada ⇒ GAGAL pada asersi dengan pesan yang jelas. */
function noteSource(): string {
  const raw = /^function liveTextNote\([\s\S]*?^\}$/m.exec(src);
  expect(raw, "fungsi `liveTextNote` belum ada di src/components/follow-up-settings.tsx (P115-4)").not.toBeNull();
  return raw![0];
}
function loadNote(): NoteFn {
  const js = ts.transpileModule(noteSource(), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(`${js}\nreturn liveTextNote;`)() as NoteFn;
}

describe("@tahap-6 P115-4 kalimat 'teks baru LANGSUNG berlaku' (unit): fungsi murni, isi, letak, dan aksesibilitas", () => {
  it("fungsi murni `liveTextNote` ada di komponen (bukan modul baru) dan tidak memanggil jaringan, state, atau data kesiapan (`ready`/`texts`/`problem`)", () => {
    const body = strip(noteSource());
    expect(body).not.toMatch(/\bapi\b|\bset[A-Z]\w*\(|\buse[A-Z]\w*\(|\bfetch\(|new Date\(|Intl\./);
    expect(body).not.toMatch(/\.ready\b|\.texts\b|\.problem\b|textProblems/); // kondisi = active DAN enabled (kondisi efektif runner), bukan `ready`
    expect(body).toMatch(/team\.active/);
    expect(body).toMatch(/team\.enabled/);
    expect(typeof loadNote()).toBe("function");
  });

  it("matriks kondisi: kalimat tampil HANYA bila tim aktif DAN follow-up diaktifkan (empat kombinasi x dua langkah); tim nonaktif yang `enabled`-nya masih true TIDAK mendapat kalimat", () => {
    const note = loadNote();
    for (const step of [1, 2] as const) {
      for (const active of [true, false]) {
        for (const enabled of [true, false]) {
          const r = note(step, { active, enabled });
          if (active && enabled) expect(typeof r, `step ${step} active ${active} enabled ${enabled}`).toBe("string");
          else expect(r, `step ${step} active ${active} enabled ${enabled}`).toBeNull();
        }
      }
    }
  });

  it("isi kalimat jujur dan sempit: menyebut teks dan langkah yang SAMA (FU-n), 'langkah … tim ini yang belum dikirim' termasuk yang sudah dijadwalkan; tanpa janji waktu, tanpa kata terlarang AGENTS §4, tanpa markup", () => {
    const note = loadNote();
    for (const n of [1, 2] as const) {
      const t = note(n, { active: true, enabled: true })!;
      expect(t).toContain("Follow-up tim ini sudah diaktifkan");
      expect(t).toContain(`teks FU-${n} yang Anda simpan LANGSUNG berlaku`);
      expect(t).toContain(`langkah FU-${n} tim ini yang belum dikirim`);
      expect(t).toContain("sudah dijadwalkan sebelumnya");
      expect(t).toContain("Pastikan teksnya sudah final sebelum disimpan");
      expect(t).not.toContain(`FU-${3 - n}`); // tidak menyebut langkah yang lain
      expect(t.length).toBeLessThanOrEqual(260);
      expect(t).not.toMatch(/\b(?:lulus|terhubung|aktif)\b/i); // "diaktifkan" aman: bukan kata utuh "aktif"
      expect(t).not.toMatch(/\b(?:dijamin|pasti|selalu|semua|seluruh|segera|detik|menit|jam)\b/i); // tanpa janji waktu atau klaim berlebih
      expect(t).not.toMatch(/[<>{}]|https?:|\d{6,}/); // tanpa markup, tautan, atau angka panjang (nomor)
    }
    expect(note(1, { active: true, enabled: true })).not.toBe(note(2, { active: true, enabled: true })); // teks per langkah berbeda
  });

  it("penempatan dan aksesibilitas pada `stepBlock`: satu `role=\"note\"` (div, bukan Notice/status) sesudah hint dan galat dan SEBELUM tombol simpan; dibungkus `{liveNote && …}`; tombol memuat `aria-describedby` ke kalimat itu; `liveTextNote` dipanggil hanya di `stepBlock`", () => {
    expect(count(code, /role="note"/g)).toBe(1);
    expect(code).toMatch(/<div id=\{`\$\{tid\}-live`\} className="notice info" role="note">\{liveNote\}<\/div>/);
    expect(code).toMatch(/\{liveNote && <div id=\{`\$\{tid\}-live`\}/);
    const iHint = code.indexOf("id={`${tid}-n`}");
    const iErr = code.indexOf("id={`${tid}-e`} className=\"small\" role=\"alert\"");
    const iNote = code.indexOf('role="note"');
    const iBtn = code.indexOf(">Simpan sebagai versi baru</button>");
    expect([iHint, iErr, iNote, iBtn].every((i) => i >= 0), "keempat penanda ada").toBe(true);
    expect(iHint < iErr && iErr < iNote && iNote < iBtn, "urutan: hint, galat, kalimat, tombol simpan").toBe(true);
    const btnLine = code.split("\n").find((l) => l.includes(">Simpan sebagai versi baru</button>")) ?? "";
    expect(btnLine).toContain("aria-describedby={liveNote ? `${tid}-live` : undefined}");
    expect(btnLine).toContain("saveText(step)");
    expect(btnLine).toContain('type="button"');
    // bukan komponen Notice (role=status akan diumumkan pembaca layar setiap kali muncul; ini informasi tetap)
    expect(code.slice(iNote - 120, iNote + 60)).not.toMatch(/<Notice/);
    // dipanggil tepat satu kali (selain definisinya) dan hanya di dalam stepBlock, bukan di form pengaturan umum
    expect(count(code, /\bliveTextNote\(/g)).toBe(2);
    const stepBlock = code.slice(code.indexOf("const stepBlock = (step: Step) =>"), code.indexOf('<article className="card" aria-labelledby={hid}>'));
    expect(stepBlock.length).toBeGreaterThan(200);
    expect(stepBlock).toMatch(/const liveNote = liveTextNote\(step, team\);/);
  });

  it("kalimat hanya untuk teks tim, bukan pengaturan umum: SettingsForm tidak memuat kalimat itu; dua kalimat penerapan jam kirim/waktu FU-1 (U-01) tetap persis dua kali; tombol dan form tidak bertambah", () => {
    const form = code.slice(code.indexOf("function SettingsForm("), code.indexOf("function TeamCard("));
    expect(form.length).toBeGreaterThan(1000);
    expect(form).not.toMatch(/LANGSUNG berlaku|liveTextNote|liveNote/);
    expect(count(code, /diperiksa ulang tepat sebelum kirim, jadi perubahan jam kirim juga memengaruhi langkah yang sudah terjadwal/g)).toBe(2);
    expect(count(code, /<button type="submit"/g)).toBe(1);
    expect(count(code, /<form\b/g)).toBe(1);
    expect(code).not.toMatch(/<button\b(?! type=")/);
  });
});
