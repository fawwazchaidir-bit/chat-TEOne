/**
 * Tahap 5 — unit & kontrol statis: pencocokan kata/frasa (murni), registri izin, data default D-11/D-23 (ASUMSI), dan penjaga ARSITEKTUR yang membuktikan secara statis bahwa
 * pemrosesan label tidak punya jalan ke pengiriman pesan, status AI, atau job/follow-up (CCP 5.1) — melengkapi bukti perilaku di tests/integration/tahap5-autolabel.test.ts.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PIPELINES } from "@/modules/pipelines/defaults";
import { DEFAULT_ROLES, PERMISSIONS, PERMISSION_META } from "@/modules/roles-permissions/registry";
import { ACTION_PERMISSION } from "@/modules/conversations-messages";
import { FEATURE_FLAGS } from "@/modules/feature-flags";
import { LITERAL_MATCH_NOTICE, cleanPhrases, evaluatePhrases, isHexColor, normalizeForMatch, normalizeName } from "@/modules/labels/text";
import { csvCell } from "@/modules/reports";

const root = path.resolve(import.meta.dirname, "../..");
const walk = (dir: string, out: string[] = []): string[] => { for (const f of readdirSync(dir)) { const p = path.join(dir, f); if (statSync(p).isDirectory()) walk(p, out); else out.push(p); } return out; };
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const rel = (f: string) => path.relative(root, f);

describe("@tahap-5 pencocokan kata/frasa (literal, murni)", () => {
  it("normalisasi nama: spasi dipadatkan dan dipangkas; normalisasi pencocokan: huruf kecil + semua spasi (tab, baris baru) menjadi satu spasi", () => {
    expect(normalizeName("  Demi   Chef\tOffline \n")).toBe("Demi Chef Offline");
    expect(normalizeForMatch("  Saya MAU\n\tdaftar   Demi Chef ")).toBe("saya mau daftar demi chef");
    expect(normalizeForMatch("")).toBe("");
    expect(isHexColor("#a1B2c3")).toBe(true);
    for (const bad of ["a1b2c3", "#abc", "#gggggg", "#a1b2c3d", ""]) expect(isHexColor(bad), bad).toBe(false);
  });

  it("mode 'salah satu' vs 'semua'; hasil menyebut frasa yang ditemukan dan alasannya", () => {
    const any = { phrases: ["daftar", "ikut"], mode: "any" as const };
    expect(evaluatePhrases("Mau IKUT kelas", any)).toEqual({ matched: true, hits: ["ikut"], reason: "frasa_ditemukan" });
    expect(evaluatePhrases("tanya jadwal", any)).toEqual({ matched: false, hits: [], reason: "frasa_tidak_ditemukan" });
    const all = { phrases: ["daftar", "segera"], mode: "all" as const };
    expect(evaluatePhrases("mau daftar segera", all)).toMatchObject({ matched: true, reason: "semua_frasa_ditemukan" });
    expect(evaluatePhrases("mau daftar", all)).toEqual({ matched: false, hits: ["daftar"], reason: "sebagian_frasa_saja" });
  });

  it("literal: TIDAK memahami penyangkalan atau maksud (cocok walau pelanggan menyangkal); frasa multi-kata cocok lintas spasi/baris; diakritik dan tanda baca tidak diubah", () => {
    expect(evaluatePhrases("saya TIDAK mau daftar", { phrases: ["daftar"], mode: "any" }).matched).toBe(true);
    expect(evaluatePhrases("tidak jadi ikut", { phrases: ["ikut"], mode: "any" }).matched).toBe(true);
    expect(evaluatePhrases("Demi\n  Chef   offline", { phrases: ["demi chef"], mode: "any" }).matched).toBe(true);
    expect(evaluatePhrases("harga?", { phrases: ["harga"], mode: "any" }).matched).toBe(true);           // tanda baca tidak menghalangi
    expect(evaluatePhrases("café", { phrases: ["cafe"], mode: "any" }).matched).toBe(false);              // diakritik tidak dilipat (dijelaskan di dokumentasi)
    expect(evaluatePhrases("sertifikasi", { phrases: ["sertifikat"], mode: "any" }).matched).toBe(false);
    expect(LITERAL_MATCH_NOTICE).toMatch(/literal/i);
    expect(LITERAL_MATCH_NOTICE).toMatch(/penyangkalan/i);
  });

  it("teks kosong/null ⇒ tidak cocok (alasan jelas); aturan tanpa frasa tidak pernah cocok; teks sangat panjang dibatasi (frasa di luar batas tidak dievaluasi)", () => {
    for (const t of ["", "   \n\t", null, undefined]) expect(evaluatePhrases(t as string, { phrases: ["a"], mode: "any" })).toEqual({ matched: false, hits: [], reason: "pesan_tanpa_teks" });
    expect(evaluatePhrases("a", { phrases: [], mode: "any" }).reason).toBe("aturan_tanpa_frasa");
    expect(evaluatePhrases("x".repeat(5000) + " daftar", { phrases: ["daftar"], mode: "any" }).matched).toBe(false);
  });

  it("validasi frasa: dinormalkan, unik, 1–20 frasa, ≤ 100 karakter, bukan daftar ⇒ ditolak", () => {
    expect(cleanPhrases(["  Daftar ", "DAFTAR", "demi\nchef", "   "])).toEqual(["daftar", "demi chef"]);
    expect(() => cleanPhrases([])).toThrow();
    expect(() => cleanPhrases(["   "])).toThrow();
    expect(() => cleanPhrases(["a".repeat(101)])).toThrow();
    expect(() => cleanPhrases(Array.from({ length: 21 }, (_, i) => `f${i}`))).toThrow();
    expect(() => cleanPhrases("daftar")).toThrow();
    expect(() => cleanPhrases([1 as unknown as string])).toThrow();
    expect(cleanPhrases(Array.from({ length: 20 }, (_, i) => `f${i}`))).toHaveLength(20);
  });
});

describe("@tahap-5 registri izin, peran awal, flag, dan data default", () => {
  const T5 = ["label.view", "label.apply", "label.manage", "labelrule.view", "labelrule.manage", "labelrule.simulate", "pipeline.view", "pipeline.create", "pipeline.update", "pipeline.archive", "pipeline.manage", "report.view", "data.export"];

  it("13 izin Tahap 5 (prompt §21) terdaftar, bercakupan channel, dan tersedia; kunci lama tidak diganti nama; kunci unik", () => {
    for (const k of T5) expect(PERMISSION_META[k], k).toMatchObject({ channelScoped: true, available: true });
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    // registri hanya bertambah: kunci Tahap 1–4 masih ada
    for (const k of ["user.manage", "chat.view", "chat.reply", "ai.toggle", "label.manage", "pipeline.manage", "report.view", "data.export", "agent.view", "ai.audit", "killswitch.manage"]) expect(keys, k).toContain(k);
    // penggabungan Tahap 5 tidak mengubah status izin Tahap 4: yang sudah dibuat tetap tersedia, `ai.audit` tetap "belum tersedia"
    for (const k of ["agent.view", "agent.publish", "programcard.manage", "ai.simulator"]) expect(PERMISSION_META[k]!.available, k).toBe(true);
    expect(PERMISSION_META["ai.audit"]!.available).toBe(false);
    // pemetaan nama di prompt (laporan.lihat / data.ekspor) ↔ kunci yang dipakai kode
    expect(keys).not.toContain("laporan.lihat");
    expect(keys).not.toContain("data.ekspor");
  });

  it("aksi akses percakapan Tahap 5 memakai izin yang tepat (aturan akses pengalihan tim berlaku sama)", () => {
    expect(ACTION_PERMISSION).toMatchObject({ label: "label.apply", label_view: "label.view", pipeline: "pipeline.create", view: "chat.view" });
  });

  it("peran awal: Manajer hanya MELIHAT label/aturan/pipeline; Admin per channel mengelola aturan dan data channelnya, tetapi tidak mengekspor atau mengelola definisi global lewat cakupan fungsi", () => {
    const mgr = DEFAULT_ROLES.find((r) => r.name === "Manajer")!;
    const mgrKeys = mgr.grants.map((g) => g.permission);
    for (const k of ["label.view", "labelrule.view", "pipeline.view", "report.view"]) expect(mgrKeys).toContain(k);
    for (const k of ["label.manage", "labelrule.manage", "pipeline.create", "pipeline.update", "data.export"]) expect(mgrKeys, k).not.toContain(k);
    for (const r of DEFAULT_ROLES.filter((x) => x.name.startsWith("Admin "))) {
      const keys = r.grants.map((g) => g.permission);
      for (const k of ["label.view", "label.apply", "labelrule.view", "labelrule.manage", "labelrule.simulate", "pipeline.view", "pipeline.create", "pipeline.update", "pipeline.archive", "report.view"]) expect(keys, `${r.name} ${k}`).toContain(k);
      expect(keys, r.name).not.toContain("data.export");
      expect(r.grants.every((g) => g.scope === "function"), r.name).toBe(true);
    }
  });

  it("flag labels_pipelines (tahap 5) terdaftar; semua fitur Tahap 5 di balik flag yang sama dan default mati", () => {
    expect(FEATURE_FLAGS.find((f) => f.key === "labels_pipelines")).toMatchObject({ stage: 5 });
    for (const f of ["src/modules/labels/service.ts", "src/modules/pipelines/flag.ts"]) expect(read(f), f).toMatch(/labels_pipelines/);
    expect(read("src/modules/feature-flags/index.ts")).toMatch(/Fail-closed/);
  });

  it("D-11 (ASUMSI): tiga pipeline default dengan status & kategori persis usulan; Komplain berjenis komplain dengan enam kategori keluhan D-23; semua memiliki alasan gagal bila ada status Gagal", () => {
    expect(DEFAULT_PIPELINES.map((p) => p.name)).toEqual(["Admisi", "Kemitraan", "Komplain Hotline"]);
    const cat = (n: string) => DEFAULT_PIPELINES.find((p) => p.name === n)!.statuses.map((s) => `${s.name}:${s.category}`);
    expect(cat("Admisi")).toEqual(["Lead Baru:terbuka", "Tertarik:terbuka", "Penawaran Dikirim:terbuka", "Menunggu Bayar:terbuka", "Closing:menang", "Gagal:gagal"]);
    expect(cat("Kemitraan")).toEqual(["Lead:terbuka", "Kebutuhan Digali:terbuka", "Proposal:terbuka", "Negosiasi:terbuka", "Deal:menang", "Gagal:gagal"]);
    expect(cat("Komplain Hotline")).toEqual(["Baru:terbuka", "Diproses:terbuka", "Menunggu Peserta:terbuka", "Selesai:menang", "Ditutup tanpa penyelesaian:gagal"]);
    const kom = DEFAULT_PIPELINES[2]!;
    expect(kom.kind).toBe("komplain");
    expect(kom.complaintCategories).toEqual(["Teknis kelas", "Materi", "Sertifikat", "Pembayaran", "Trainer", "Lainnya"]);
    for (const p of DEFAULT_PIPELINES.filter((x) => x.kind === "umum")) expect(p.complaintCategories).toEqual([]);
    for (const p of DEFAULT_PIPELINES) { expect(p.statuses.some((s) => s.category === "terbuka")).toBe(true); expect(p.failReasons.length).toBeGreaterThan(0); }
    // ditandai ASUMSI di kode dan dokumen (keputusan masih Terbuka)
    expect(read("src/modules/pipelines/defaults.ts")).toMatch(/ASUMSI \(D-11/);
  });

  it("CSV: satu fungsi pelindung dipakai (tidak ada penulisan CSV mentah di tempat lain)", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    const writers = walk(path.join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f) && /text\/csv/.test(readFileSync(f, "utf8"))).map(rel);
    // `jadwal-aktif-manager.tsx` (Tahap 4) hanya mengunduh TEMPLATE berisi baris judul kolom — tanpa data; dikunci di bawah agar tidak menjadi ekspor data.
    expect(writers).toEqual(["src/app/api/v1/reports/export/route.ts", "src/components/jadwal-aktif-manager.tsx"]);
    const jadwal = readFileSync(path.join(root, "src/components/jadwal-aktif-manager.tsx"), "utf8");
    expect(jadwal.match(/new Blob\([^)]*\)/g)).toEqual(['new Blob([header + "\\n"], { type: "text/csv;charset=utf-8" })']);
  });
});

describe("@tahap-5 penjaga ARSITEKTUR (statis): pemrosesan label tidak punya jalan ke kirim/AI/follow-up (CCP 5.1)", () => {
  const labelsFiles = walk(path.join(root, "src/modules/labels")).filter((f) => f.endsWith(".ts"));
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("modul labels tidak mengimpor jalur kirim, status AI, outbox, automation, klien Meta, atau modul follow-up/template", () => {
    expect(labelsFiles.length).toBeGreaterThanOrEqual(4);
    const FORBIDDEN_IMPORTS = [/["']@\/modules\/automation/, /["']@\/modules\/whatsapp-adapter/, /["']@\/modules\/kill-switch/, /["']@\/modules\/inbox/, /follow-?up/i, /templates?\b/];
    for (const f of labelsFiles) {
      const code = strip(readFileSync(f, "utf8"));
      for (const re of FORBIDDEN_IMPORTS) expect(code, `${rel(f)} ${re}`).not.toMatch(re);
      const names = [...code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@\/modules\/conversations-messages["']/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim().replace(/^type\s+/, "").replace(/\s+as\s+.*/, "")).filter(Boolean));
      for (const n of names) expect(["conversationAccessSql", "getConversationForAction", "canAccessConversation", "onCustomerMessage", "CustomerMessageEvent"], `${rel(f)} mengimpor ${n}`).toContain(n);
    }
  });

  it("modul labels tidak menulis tabel pesan, job otomatisasi, outbox, peristiwa/status AI, maupun tabel lead/kill switch", () => {
    for (const f of labelsFiles) {
      const code = strip(readFileSync(f, "utf8"));
      expect(code, rel(f)).not.toMatch(/\.(insert|update|delete)\(\s*(messages|automationJobs|domainOutbox|conversationAiEvents|conversationNotes|killSwitches|leadSources)\b/);
      expect(code, rel(f)).not.toMatch(/\b(messages|automationJobs|domainOutbox|conversationAiEvents)\b\s*\)?\s*\.\s*(values|set)\(/);
      expect(code, rel(f)).not.toMatch(/ai_status|aiStatus\s*:|aiVersion\s*:|ai_boundary|setAiState|executeSend|sendOutbound|dispatchOutbox|enqueueCustomerMessage/);
    }
    // satu-satunya penulisan ke `conversations` dari modul ini: TIDAK ada (hanya SELECT … FOR UPDATE untuk mengunci)
    for (const f of labelsFiles) expect(strip(readFileSync(f, "utf8")), rel(f)).not.toMatch(/\.update\(\s*conversations\b/);
  });

  it("modul pipelines dan reports juga tidak menyentuh jalur kirim/AI; reports bersifat baca-saja kecuali audit ekspor", () => {
    for (const f of [...walk(path.join(root, "src/modules/pipelines")), ...walk(path.join(root, "src/modules/reports"))].filter((x) => x.endsWith(".ts"))) {
      const code = strip(readFileSync(f, "utf8"));
      expect(code, rel(f)).not.toMatch(/executeSend|sendOutbound|setAiState|dispatchOutbox|enqueueCustomerMessage|whatsapp-adapter|modules\/automation/);
      expect(code, rel(f)).not.toMatch(/\.(insert|update|delete)\(\s*(messages|automationJobs|conversations|conversationAiEvents)\b/);
    }
    for (const f of walk(path.join(root, "src/modules/reports")).filter((x) => x.endsWith(".ts"))) expect(strip(readFileSync(f, "utf8")), rel(f)).not.toMatch(/\.(insert|update|delete)\(/);
  });

  it("subscriber label didaftarkan lewat outbox yang sama (sekali per proses) dan ditandai agar tidak ganda; modul label hanya dimuat dinamis oleh outbox/worker", () => {
    expect(read("src/modules/labels/auto.ts")).toMatch(/Symbol\.for\("teone\.labels\.registered"\)/);
    expect(read("src/modules/conversations-messages/outbox.ts")).toMatch(/import\("@\/modules\/labels"\)/);
    expect(read("src/modules/conversations-messages/worker.ts")).toMatch(/runPendingLabelRuns/);
    // tidak ada impor statis modul labels dari conversations-messages (tidak ada siklus modul)
    for (const f of walk(path.join(root, "src/modules/conversations-messages")).filter((x) => x.endsWith(".ts"))) expect(readFileSync(f, "utf8"), rel(f)).not.toMatch(/^import .*["']@\/modules\/labels["']/m);
  });

  it("route /api/v1 Tahap 5 hanya mengekspor handler HTTP (Next.js menolak ekspor lain) dan memakai pembungkus sesi penuh", () => {
    const routes = walk(path.join(root, "src/app/api/v1")).filter((f) => f.endsWith("route.ts") && /(labels|label-|pipeline|reports)/.test(rel(f)));
    expect(routes.length).toBeGreaterThanOrEqual(25);
    for (const f of routes) {
      const t = read(rel(f));
      const exported = [...t.matchAll(/^export (?:const|async function|function|let|var|class) (\w+)/gm)].map((m) => m[1]);
      expect(exported.length, rel(f)).toBeGreaterThan(0);
      for (const n of exported) expect(["GET", "POST", "PUT", "PATCH", "DELETE"], `${rel(f)} mengekspor ${n}`).toContain(n);
      expect(t, rel(f)).toMatch(/apiFull\(/);
      expect(t, rel(f)).not.toMatch(/apiPublic|apiSession/);
    }
  });
});

describe("@tahap-5 registri subscriber event pesan pelanggan: satu per PROSES walau modulnya dimuat ganda (temuan E2E G6)", () => {
  it("handler yang didaftarkan lewat SALINAN modul events yang satu tetap menerima event dari SALINAN lain (bundel produksi Next.js dapat menduplikasi modul)", async () => {
    const seen: string[] = [];
    vi.resetModules();
    const copyA = await import("@/modules/conversations-messages/events");
    vi.resetModules();
    const copyB = await import("@/modules/conversations-messages/events");
    expect(copyA).not.toBe(copyB); // benar-benar dua salinan modul
    const off = copyA.onCustomerMessage((e) => { seen.push(e.messageId); });
    const out = await copyB.deliverCustomerMessage({ channelId: "c", conversationId: "v", messageId: "m-1", contactId: "k", providerTs: new Date().toISOString(), receivedAt: new Date().toISOString() });
    expect(out.failed).toBe(0);
    expect(seen).toEqual(["m-1"]);
    off();
    await copyB.deliverCustomerMessage({ channelId: "c", conversationId: "v", messageId: "m-2", contactId: "k", providerTs: new Date().toISOString(), receivedAt: new Date().toISOString() });
    expect(seen).toEqual(["m-1"]); // berhenti berlangganan juga berlaku lintas salinan
  });

  it("registri global dipakai (bukan variabel modul): kuncinya Symbol.for yang terdokumentasi", () => {
    expect(read("src/modules/conversations-messages/events.ts")).toMatch(/Symbol\.for\("teone\.events\.customerMessageHandlers"\)/);
    expect(read("src/modules/conversations-messages/events.ts")).not.toMatch(/^const handlers = new Set<Handler>\(\);/m);
  });
});
