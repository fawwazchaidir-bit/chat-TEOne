/**
 * @tahap-4 G4I-07 (ADR-0041) — unit murni + bukti STATIS atas perbaikan tinjauan multi-agen 25 Des 2026 (BUKAN audit independen). Pelengkap tes integrasi
 * `tests/integration/tahap4-g4i-07-tanda-tinjau.test.ts`. Hasil = TERBUKTI SIMULASI (analisis sumber, tanpa DB).
 *  - R01: penandaan satu tempat (`job-review.ts`), dipakai pekerja DAN penyapu, tanpa siklus impor.
 *  - R03: blok `catch` membaca bukti pesan keluar sebelum menyatakan `gagal`.
 *  - R05: setiap alasan batal/tahan di `runAiReplyJob` tercantum di ADR-0041 §5.
 *  - R06: teks UI tidak menyuruh "aktifkan AI kembali" dan sesuai perilaku aktual (membalas = mengambil alih).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reviewReasonForOutcome } from "@/modules/automation/job-review";

const root = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
/** Tanpa komentar: hanya kode yang diperiksa. */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const ADR = "docs/adr/0041-tanda-tinjau-job-tanpa-jawaban-g4i-07.md";

describe("@tahap-4 G4I-07 pemetaan akhir job → alasan tinjau (reviewReasonForOutcome)", () => {
  it("belum_pasti → kirim_belum_pasti; gagal → kirim_gagal kecuali kategori kill_switch; dibatalkan hanya bila kill_switch*", () => {
    expect(reviewReasonForOutcome("belum_pasti", "timeout")).toBe("kirim_belum_pasti");
    expect(reviewReasonForOutcome("belum_pasti", null)).toBe("kirim_belum_pasti");
    expect(reviewReasonForOutcome("gagal", "parameter")).toBe("kirim_gagal");
    expect(reviewReasonForOutcome("gagal", "terlalu_banyak_percobaan")).toBe("kirim_gagal");
    expect(reviewReasonForOutcome("gagal", null)).toBe("kirim_gagal");
    expect(reviewReasonForOutcome("gagal", "kill_switch")).toBe("tidak_terjawab_kill_switch");
    expect(reviewReasonForOutcome("dibatalkan", "kill_switch")).toBe("tidak_terjawab_kill_switch");
    expect(reviewReasonForOutcome("dibatalkan", "kill_switch:feature:ai_reply")).toBe("tidak_terjawab_kill_switch");
  });
  it("akhir lain TIDAK ditandai oleh pemetaan ini (selesai, ditahan = eskalasi, batal non-kill-switch)", () => {
    for (const [st, cat] of [["selesai", null], ["selesai", "x"], ["ditahan", "batas_balasan_ai"], ["dibatalkan", "ai_off"], ["dibatalkan", "batas_biaya"], ["dibatalkan", null], ["menunggu", null]] as const) {
      expect(reviewReasonForOutcome(st, cat), `${st}/${cat}`).toBeNull();
    }
  });
});

describe("@tahap-4 G4I-07 R01: penandaan satu tempat, dipakai pekerja dan penyapu, tanpa siklus impor", () => {
  const review = strip(read("src/modules/automation/job-review.ts"));
  const aiReply = strip(read("src/modules/automation/ai-reply.ts"));
  const jobs = strip(read("src/modules/automation/jobs.ts"));
  it("job-review.ts tidak mengimpor ai-reply.ts maupun jobs.ts (tidak ada siklus); hanya job-util di dalam folder automation", () => {
    const local = [...review.matchAll(/from "(\.[^"]+)"/g)].map((m) => m[1]);
    expect(local).toEqual(["./job-util"]);
    expect(review).not.toMatch(/ai-reply|["']\.\/jobs["']/);
  });
  it("fungsi penandaan hanya didefinisikan di job-review.ts; ai-reply.ts dan jobs.ts mengimpornya", () => {
    expect(review).toMatch(/export async function flagUnanswered\(/);
    expect(review).toMatch(/export async function flagAiReplyOutcome\(/);
    expect(aiReply).not.toMatch(/function flagUnanswered/);
    expect(jobs).not.toMatch(/function flagUnanswered/);
    expect(aiReply).toMatch(/from "\.\/job-review"/);
    expect(jobs).toMatch(/from "\.\/job-review"/);
  });
  it("penyapu (jobs.ts) menandai pada KEDUA cabang: job habis percobaan dan job `dikirim` yang diselaraskan; hanya lewat flagAiReplyOutcome (jalur penyapu)", () => {
    expect(jobs.match(/flagAiReplyOutcome\(/g)).toHaveLength(2);
    expect(jobs).toMatch(/flagAiReplyOutcome\(x, "gagal", "terlalu_banyak_percobaan", "penyapu"\)/);
    expect(jobs).toMatch(/flagAiReplyOutcome\(s, status, s\.cat, "penyapu"\)/);
    expect(jobs).toMatch(/\.returning\(\{ id: automationJobs\.id, kind: automationJobs\.kind, conversationId: automationJobs\.conversationId \}\)/); // pembaruan "terlalu_banyak_percobaan" mengembalikan baris untuk ditandai
  });
  it("pekerja menandai lewat satu panggilan sesudah setJob (status job ditulis lebih dulu; kegagalan tanda tidak memengaruhinya)", () => {
    expect(aiReply.match(/flagAiReplyOutcome\(/g)).toHaveLength(1);
    expect(aiReply.indexOf('await setJob(job.id, { status, statusReason: res.errorCategory ?? null })')).toBeGreaterThan(-1);
    expect(aiReply.indexOf('await setJob(job.id, { status, statusReason: res.errorCategory ?? null })')).toBeLessThan(aiReply.indexOf("flagAiReplyOutcome("));
  });
  it("penandaan tidak pernah melempar: penulisan tanda dan audit ditangkap; audit membedakan galat (error) dari no-op (flagged: false, error: false)", () => {
    expect(review).toMatch(/try \{ flagged = await markConversationForReview\(db, job\.conversationId, reason\); \} catch \{ error = true; \}/);
    expect(review).toMatch(/metadata: \{ reason, detail: detail\.slice\(0, 120\), jobId: job\.id, jalur, flagged, error \}/);
    expect(review).toMatch(/\.catch\(\(\) => undefined\)/);
    expect(review).not.toMatch(/setJob|cancelJob|setAiState|executeSend|postMessage/); // hanya menandai: tidak mengubah job, status AI, atau mengirim
  });
});

describe("@tahap-4 G4I-07 R03: blok catch membaca bukti pesan keluar sebelum menyatakan gagal", () => {
  const code = strip(read("src/modules/automation/ai-reply.ts"));
  const catchBlock = code.slice(code.lastIndexOf("} catch (e) {"), code.indexOf("async function outboundRecorded"));
  it("`gagal` + kirim_gagal hanya pada cabang `tidak_ada`; selain itu kirim_belum_pasti tanpa menyentuh status job", () => {
    expect(catchBlock).toMatch(/if \(\(await outboundRecorded\(job\)\) === "tidak_ada"\) \{/);
    const iGagal = catchBlock.indexOf('status: "gagal"');
    const iGuard = catchBlock.indexOf('=== "tidak_ada"');
    const iElse = catchBlock.indexOf("} else {");
    expect(iGuard).toBeGreaterThan(-1);
    expect(iGagal).toBeGreaterThan(iGuard);
    expect(iGagal).toBeLessThan(iElse); // `gagal` hanya di dalam cabang terbukti-tidak-ada
    const elseBranch = catchBlock.slice(iElse);
    expect(elseBranch).toMatch(/REVIEW_REASON\.kirimBelumPasti/);
    expect(elseBranch).not.toMatch(/setJob|REVIEW_REASON\.kirimGagal/);
  });
  it("bukti = outbound_message_id pada job ATAU baris pesan berkunci job-<id>; bukti tak terbaca diperlakukan seperti ada (konservatif)", () => {
    const fn = code.slice(code.indexOf("async function outboundRecorded"), code.indexOf("export async function createAiReplyJob"));
    expect(fn).toMatch(/automationJobs\.outboundMessageId/);
    expect(fn).toMatch(/messages\.idempotencyKey, `job-\$\{job\.id\}`/);
    expect(fn).toMatch(/catch \{ return "tidak_diketahui"; \}/);
  });
});

describe("@tahap-4 G4I-07 R06/R04: teks UI sesuai perilaku aktual", () => {
  const ui = read("src/components/inbox-app.tsx");
  const fnStart = ui.indexOf("function reviewReasonText");
  const fn = ui.slice(fnStart, ui.indexOf("\n}\n", fnStart)).replace(/^\s*\/\/.*$/gm, "");
  const line = (flag: string) => fn.split("\n").find((l) => l.includes(`flag === "${flag}"`)) ?? "";
  it("tidak ada teks yang menyuruh mengaktifkan AI kembali (Off lalu On menghapus tanda dan menaikkan batas aktivasi)", () => {
    expect(fn).not.toMatch(/aktifkan AI kembali|aktifkan kembali AI|nyalakan (?:kembali )?AI/i);
  });
  it("kill switch dan kirim gagal: dua pilihan jujur (membalas = mengambil alih; atau AI tetap Aktif dan menjawab pesan berikutnya, pesan lama DAPAT ikut terjawab); tanpa klaim 'pasti'", () => {
    for (const f of ["tidak_terjawab_kill_switch", "kirim_gagal"]) {
      const t = line(f);
      expect(t, f).toContain("mengambil alih percakapan: AI menjadi Off dan tanda ini terhapus");
      expect(t, f).toContain("AI tetap Aktif");
      expect(t, f).toContain("pesan pelanggan berikutnya (status AI tidak berubah)");
      expect(t, f).toContain("dapat ikut terjawab karena ikut menjadi konteks");
      expect(t, f).not.toMatch(/pasti (?:ikut )?terjawab|akan ikut terjawab/);
    }
    expect(line("tidak_terjawab_kill_switch")).toContain("TIDAK dijalankan ulang setelah kill switch dilepas");
    expect(line("tidak_terjawab_kill_switch")).toContain("tidak hilang sendiri");
    expect(line("tidak_terjawab_kill_switch")).not.toContain("Pesan TIDAK diproses otomatis setelah kill switch dilepas"); // rumusan lama yang terlalu luas
  });
  it("belum pasti: periksa status pesan sebelum membalas; tanda tidak hilang sendiri; tanpa pengiriman ulang", () => {
    const t = line("kirim_belum_pasti");
    expect(t).toContain("Periksa status pesan");
    expect(t).toContain("tidak ada pengiriman ulang otomatis");
    expect(t).toContain("tidak hilang sendiri");
  });
});

describe("@tahap-4 G4I-07 R05/R08: ADR-0041 memuat daftar alasan batal/tahan tanpa tanda dan bagian tinjauan", () => {
  const adr = read(ADR);
  const code = strip(read("src/modules/automation/ai-reply.ts"));
  // Hanya `checkPreconditions` + `runAiReplyJob` (sebelum `createAiReplyJob`, yang tidak membuat/membatalkan job).
  const pipeline = code.slice(0, code.indexOf("export async function createAiReplyJob"));
  const reasons = new Set<string>();
  for (const m of pipeline.matchAll(/reason: "([a-z_]+)"/g)) reasons.add(m[1]!);
  for (const m of pipeline.matchAll(/cancelJob\(job, "([a-z_]+)"\)/g)) reasons.add(m[1]!);
  for (const m of pipeline.matchAll(/cancelUnanswered\(job, "([a-z_]+)"\)/g)) reasons.add(m[1]!); // D-56: pembatalan karena konfigurasi kini lewat cancelUnanswered (ditandai); tetap wajib tercantum di ADR
  it("setiap alasan literal pada pipeline (reason: \"…\", cancelJob(job, \"…\")) tercantum di ADR (diekstrak dari kode, bukan daftar tulisan tangan)", () => {
    expect(reasons.size).toBeGreaterThanOrEqual(20);
    for (const r of ["jendela_tertutup", "koneksi_belum_dikonfigurasi", "meta_belum_dikonfigurasi", "tanpa_identitas_wa", "penerima_di_luar_daftar_uji", "sudah_dikirim_sebelumnya", "pesan_pemicu_tidak_ada", "ai_off", "admin_sudah_membalas", "sudah_dijawab", "digantikan_pesan_baru"]) expect(reasons.has(r), `kode memuat ${r}`).toBe(true);
    const missing = [...reasons].filter((r) => !adr.includes(`\`${r}\``));
    expect(missing).toEqual([]);
  });
  it("ADR memisahkan yang disengaja dan yang butuh keputusan pemilik, dan mencatat batas webhook status (R02) sebagai tidak ditandai", () => {
    expect(adr).toContain("**A. Disengaja");
    expect(adr).toContain("**B. Butuh keputusan pemilik");
    expect(adr).toContain("**C. Batas teknis");
    expect(adr).toMatch(/Kegagalan webhook status sesudah `diterima_api` \(temuan G4I07-R02\) tidak menandai percakapan/);
    expect(adr).toMatch(/keputusan pemilik/);
  });
  it("ADR memuat bagian tinjauan multi-agen berlabel BUKAN audit independen dan mendaftar R01–R08; tanpa rumusan lama yang keliru", () => {
    expect(adr).toContain("## 7. Tinjauan multi-agen 25 Des 2026 (BUKAN audit independen)");
    for (let i = 1; i <= 8; i++) expect(adr, `R0${i}`).toContain(`G4I07-R0${i}`);
    expect(adr).not.toMatch(/mengaktifkan AI lalu menunggu/);
    expect(adr).not.toMatch(/Pesan lama tidak diproses otomatis setelah kill switch dilepas\*\*/);
  });
});
