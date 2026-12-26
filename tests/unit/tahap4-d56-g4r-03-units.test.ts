/**
 * @tahap-4 D-56 (26 Des 2026; G4R-03; ADR-0041 Tambahan) — bukti STATIS + unit murni, pelengkap `tests/integration/tahap4-d56-g4r-03-tanda-tinjau.test.ts`. Hasil = TERBUKTI SIMULASI (analisis sumber).
 *  - Penandaan webhook `failed` hanya di modul conversations-messages (status.ts → review.ts), sekali pada perpindahan ke `gagal`, dalam savepoint; modul automation tidak membaca status Meta.
 *  - Pembatalan karena konfigurasi ditandai lewat daftar eksplisit; setiap alasan tinjau punya teks UI; ADR memuat bagian Tambahan.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REVIEW_REASON } from "@/modules/conversations-messages";
import { CONFIG_CHANGE_CANCEL_REASONS, reviewReasonForOutcome } from "@/modules/automation/job-review";

const root = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");

describe("@tahap-4 D-56 (a): penandaan webhook `failed` sesudah diterima Meta", () => {
  const status = strip(read("src/modules/conversations-messages/status.ts"));
  const review = strip(read("src/modules/conversations-messages/review.ts"));
  it("status.ts memanggil flagFailedAfterAccept tepat sekali, hanya saat status turunan = gagal dan SESUDAH pembaruan status (perpindahan; duplikat keluar lebih awal)", () => {
    expect(status.match(/flagFailedAfterAccept\(/g)).toHaveLength(1);
    expect(status).toMatch(/if \(derived === "gagal"\) await flagFailedAfterAccept\(tx, /);
    expect(status.indexOf("if (!derived || derived === m.status) return false;")).toBeLessThan(status.indexOf("flagFailedAfterAccept(tx"));
    expect(status.indexOf("}).where(eq(messages.id, m.id));")).toBeLessThan(status.indexOf("flagFailedAfterAccept(tx"));
  });
  it("review.ts: hanya pesan keluar bersumber `ai`; jawaban AI = job ai_reply berpesan ini; pengantar = ai_escalations.intro_message_id; penandaan + audit dalam savepoint; tidak mengirim, tidak mengubah status AI/job", () => {
    const fn = review.slice(review.indexOf("export async function flagFailedAfterAccept"));
    expect(fn).toMatch(/if \(m\.direction !== "keluar" \|\| m\.source !== "ai"\) return/);
    expect(fn).toMatch(/eq\(automationJobs\.outboundMessageId, m\.id\), eq\(automationJobs\.kind, "ai_reply"\)/);
    expect(fn).toMatch(/eq\(aiEscalations\.introMessageId, m\.id\)/);
    expect(fn).toMatch(/eq\(conversations\.aiStatus, "off"\), eq\(conversations\.aiOffReason, "eskalasi"\), eq\(conversations\.aiVersion, esc\.v\), isNull\(conversations\.reviewFlag\)/);
    expect(fn.match(/ex\.transaction\(/g)).toHaveLength(2);
    expect(fn).not.toMatch(/executeSend|postMessage|setAiState|automationJobs\)\.set|update\(automationJobs\)|update\(messages\)/);
  });
  it("modul automation tidak membaca status Meta mentah (logika status tetap di status.ts / whatsapp-adapter)", () => {
    for (const f of ["ai-reply.ts", "job-review.ts", "jobs.ts"]) {
      const code = strip(read(`src/modules/automation/${f}`));
      expect(code, f).not.toMatch(/PROVIDER_STATUS|message_status_events|messageStatusEvents|"failed"/);
    }
  });
});

describe("@tahap-4 D-56 (b): pembatalan karena konfigurasi AI ditandai lewat daftar eksplisit", () => {
  const ai = strip(read("src/modules/automation/ai-reply.ts"));
  const pipeline = ai.slice(0, ai.indexOf("export async function createAiReplyJob"));
  it("setiap alasan konfigurasi dibatalkan lewat cancelUnanswered atau checkPreconditions (yang berakhir di cancelUnanswered), bukan cancelJob langsung", () => {
    for (const r of CONFIG_CHANGE_CANCEL_REASONS) {
      expect(pipeline, r).not.toContain(`cancelJob(job, "${r}")`);
      expect(pipeline.includes(`cancelUnanswered(job, "${r}")`) || pipeline.includes(`reason: "${r}", action: "batal"`), r).toBe(true);
    }
    expect(pipeline).toMatch(/: await cancelUnanswered\(job, pre\.reason\)/);
    expect(pipeline).toMatch(/: await cancelUnanswered\(job, st\.reason\)/);
  });
  it("alasan konfigurasi → tidak_terjawab_konfigurasi_berubah; kill switch tetap → tidak_terjawab_kill_switch; batas_biaya / jendela_tertutup / channel_tidak_aktif tetap tanpa tanda (di luar D-56)", () => {
    for (const r of CONFIG_CHANGE_CANCEL_REASONS) expect(reviewReasonForOutcome("dibatalkan", r)).toBe(REVIEW_REASON.tidakTerjawabKonfigurasiBerubah);
    expect(reviewReasonForOutcome("dibatalkan", "kill_switch:global")).toBe(REVIEW_REASON.tidakTerjawabKillSwitch);
    for (const r of ["batas_biaya", "jendela_tertutup", "channel_tidak_aktif", "koneksi_belum_dikonfigurasi", "meta_belum_dikonfigurasi", "penerima_di_luar_daftar_uji"]) expect(reviewReasonForOutcome("dibatalkan", r), r).toBeNull();
  });
});

describe("@tahap-4 D-56: teks UI dan ADR", () => {
  const ui = read("src/components/inbox-app.tsx");
  const fnStart = ui.indexOf("function reviewReasonText");
  const fn = ui.slice(fnStart, ui.indexOf("\n}\n", fnStart)).replace(/^\s*\/\/.*$/gm, "");
  it("SETIAP alasan tinjau (REVIEW_REASON) punya teks UI khusus; tidak ada yang jatuh ke teks umum", () => {
    for (const v of Object.values(REVIEW_REASON)) expect(fn, v).toContain(`flag === "${v}"`);
  });
  it("teks D-56 jujur: tanpa pengiriman ulang otomatis; pengantar: membalas TIDAK menghapus tanda; tanpa menyuruh mengaktifkan AI kembali", () => {
    const line = (f: string) => fn.split("\n").find((l) => l.includes(`flag === "${f}"`)) ?? "";
    for (const f of ["tidak_terjawab_konfigurasi_berubah", "kirim_gagal_sesudah_diterima", "pengantar_gagal_sesudah_diterima"]) expect(line(f), f).toMatch(/pengiriman ulang otomatis/);
    expect(line("pengantar_gagal_sesudah_diterima")).toContain("membalas TIDAK menghapus tanda ini");
    expect(line("kirim_gagal_sesudah_diterima")).toContain("tidak hilang sendiri");
    expect(fn).not.toMatch(/aktifkan AI kembali|aktifkan kembali AI|nyalakan (?:kembali )?AI/i);
  });
  it("ADR-0041 memuat bagian Tambahan D-56 dengan daftar alasan yang ditandai dan yang tidak", () => {
    const adr = read("docs/adr/0041-tanda-tinjau-job-tanpa-jawaban-g4i-07.md");
    expect(adr).toContain("## Tambahan 26 Desember 2026 (D-56, G4R-03)");
    const tambahan = adr.slice(adr.indexOf("## Tambahan 26 Desember 2026 (D-56, G4R-03)"));
    for (const r of [...CONFIG_CHANGE_CANCEL_REASONS, "kirim_gagal_sesudah_diterima", "pengantar_gagal_sesudah_diterima", "tidak_terjawab_konfigurasi_berubah", "admin_sudah_membalas", "balasan_dari_hp", "tidak_layak:history", "channel_tidak_aktif", "batas_biaya"]) expect(tambahan, r).toContain(`\`${r}\``);
  });
});
