/**
 * Status modul untuk Beranda (dashboard), memakai istilah AGENTS.md §4.
 *
 * Dua sumber yang sengaja dipisah:
 *  1. STATUS BUKTI (statis, di bawah): hanya boleh diubah bila ada bukti baru yang tercatat di `docs/gates/` atau `docs/reports/`.
 *     Setiap baris menunjuk berkas buktinya; test `tests/unit/dashboard-module-status.test.ts` memeriksa berkas itu ada, keputusan
 *     gate di sini sama dengan yang tertulis di `docs/gates/gate-N.md`, dan setiap feature flag terdaftar punya baris di sini.
 *     Jadi saat keputusan gate berikutnya dicatat atau flag baru ditambahkan, CI gagal sampai tabel ini ikut diperbarui (tidak basi diam-diam).
 *  2. FLAG (dinamis): dibaca saat halaman dibuka lewat `isFeatureEnabled`, sehingga Beranda menunjukkan apakah modul itu
 *     benar-benar menyala di lingkungan INI. Flag menyala BUKAN bukti modul lulus; status bukti tetap dari kolom 1.
 */
import type { FeatureKey } from "./index";

export type EvidenceStatus = "nyata" | "nyata_sebagian" | "simulasi" | "dibuat" | "belum";

export const EVIDENCE_LABEL: Record<EvidenceStatus, string> = {
  nyata: "Terbukti nyata",
  nyata_sebagian: "Terbukti nyata sebagian",
  simulasi: "Terbukti simulasi",
  dibuat: "Dibuat, belum diuji",
  belum: "Belum dibuat",
};

export type GateDecision = "LANJUT" | "LANJUT TERBATAS" | "TAHAN";

/** Keputusan pemilik per gate, disalin dari `docs/gates/gate-N.md` (null = belum diputuskan). Dicocokkan otomatis oleh test. */
export const GATE_DECISIONS: { gate: number; decision: GateDecision | null; date: string | null; tag: string | null }[] = [
  { gate: 1, decision: "LANJUT", date: "26 Nov 2026", tag: "tahap-1-diterima" },
  { gate: 2, decision: "LANJUT TERBATAS", date: "26 Nov 2026", tag: "tahap-2-diterima-terbatas" },
  { gate: 3, decision: "LANJUT TERBATAS", date: "3 Des 2026", tag: "tahap-3-diterima-terbatas" },
  // Tag Gate 4 dan 5 terbit 27 Des 2026 pada commit e8bf5b1 (GitHub Release, pre-release). Backup titik-kembali staging belum dibuat.
  { gate: 4, decision: "LANJUT TERBATAS", date: "24 Des 2026", tag: "tahap-4-diterima-terbatas" },
  { gate: 5, decision: "LANJUT TERBATAS", date: "24 Des 2026", tag: "tahap-5-diterima-terbatas" },
];

/**
 * Tahap yang sedang dibangun (di balik feature flag, default mati — AGENTS §10.4).
 * Dinaikkan ke 6 pada Tahap 6 PR A (ADR-0045): baris "Template WhatsApp (kirim manual)" kini "dibuat" (flag template_whatsapp) dan "Follow-up otomatis (FU-1/FU-2)" tetap "belum" (flag follow_up, terpisah), dan test Beranda mewajibkan
 * tahap di atas CURRENT_STAGE berstatus "belum". Gate 6 belum diputuskan; kenaikan ini TIDAK menyatakan Tahap 5 atau Tahap 6 diterima.
 * Pembaruan Tahap 6 PR C: kedua baris Tahap 6 kini "simulasi" (laporan Tahap 6 ada; Meta TIRUAN), bukan "nyata"; kedua flag tetap mati.
 */
export const CURRENT_STAGE = 6;

export type ModuleStatusRow = {
  module: string;
  stage: number;
  /** Flag yang mengendalikan modul ini; null = modul fondasi yang selalu ada. */
  flag: FeatureKey | null;
  status: EvidenceStatus;
  /** Berkas bukti di repository (relatif terhadap root). Wajib untuk status "nyata"/"nyata_sebagian"/"simulasi". */
  evidence: string[];
  note: string;
};

export const MODULE_STATUS: ModuleStatusRow[] = [
  {
    module: "Akun, sesi & 2FA, peran & izin, tim",
    stage: 1,
    flag: null,
    status: "nyata_sebagian",
    evidence: ["docs/gates/audit-ulang-gate-1-2026-11-26.md"],
    note: "Izin + cakupan channel dan 2FA Super Admin diuji di staging (CCP 1.1, 1.3). Perlindungan Super Admin terakhir dan batas channel paralel baru terbukti simulasi.",
  },
  {
    module: "Audit log & backup/restore",
    stage: 1,
    flag: null,
    status: "nyata_sebagian",
    evidence: ["docs/gates/audit-ulang-gate-1-2026-11-26.md", "docs/reports/bukti/restore-staging-2026-11-26.md", "docs/reports/tahap-1.md"],
    note: "Restore terisolasi di server + salinan di luar VPS terbukti nyata (CCP 1.7); backup titik-kembali Tahap 3 tercatat 4 Des 2026. Audit append-only (CCP 1.4) terbukti lewat test & drill restore (simulasi).",
  },
  {
    module: "Kill switch (chat, channel, fitur, global)",
    stage: 1,
    flag: null,
    status: "nyata_sebagian",
    evidence: ["docs/gates/gate-3.md", "docs/reports/bukti/gate-3-uji-nyata-2026-11-28.md"],
    note: "Menyala, tampil, dan tidak lepas sendiri — teramati di staging (S6). Penghentian kirim otomatis nyata (CCP 3.6, G8) menunggu uji nyata AI Tahap 4.",
  },
  {
    module: "Konektor WhatsApp (Meta Cloud API, coexistence)",
    stage: 2,
    flag: "whatsapp_connector",
    status: "nyata_sebagian",
    evidence: ["docs/gates/audit-ulang-gate-2-2026-11-26.md", "docs/reports/bukti/m11-echo-2026-11-26.md"],
    note: "Diuji nyata hanya dengan nomor Kemitraan di staging: echo dari HP, karantina channel tak dikenal, karantina pesan di luar daftar penerima uji. Admisi & Hotline tidak disentuh (AGENTS §3).",
  },
  {
    module: "Sinkronisasi kontak & riwayat coexistence",
    stage: 2,
    flag: "history_sync",
    status: "simulasi",
    evidence: ["docs/reports/s12-sinkronisasi-riwayat.md", "docs/gates/audit-ulang-gate-2-2026-11-26.md"],
    note: "Impor riwayat nyata belum berhasil (permintaan ditolak Meta). Keputusan lanjut/tanpa riwayat paling lambat 20 Des 2026 (Gate 2).",
  },
  {
    module: "Inbox, routing & balasan manual",
    stage: 3,
    flag: "inbox",
    status: "nyata_sebagian",
    evidence: ["docs/gates/gate-3.md", "docs/reports/tahap-3.md"],
    note: "Visibilitas per channel, pengalihan, kirim tanpa duplikat, echo dari HP diuji nyata (S1–S8). Ambil alih atomik terhadap AI nyata (CCP 3.3) baru simulasi.",
  },
  {
    module: "Kartu Program & Jadwal Aktif",
    stage: 4,
    flag: "ai_agents",
    status: "simulasi",
    evidence: ["docs/reports/tahap-4-m1-2-program-batches.md", "docs/reports/tahap-4-m1-3-kartu-jadwal.md"],
    note: "Status efektif jadwal dihitung kode; diuji dengan database nyata + data sintetis. Temuan audit Gate 4 (24 Des 2026) masih terbuka.",
  },
  {
    module: "Knowledge",
    stage: 4,
    flag: "ai_agents",
    status: "simulasi",
    evidence: ["docs/reports/tahap-4-m2-5-knowledge.md"],
    note: "Ekstraksi TXT/DOCX/PDF teks dan akses dua arah per agent; belum diuji dengan dokumen nyata.",
  },
  {
    module: "AI Agents (pipeline jawab, penjaga keluaran, eskalasi, batas biaya)",
    stage: 4,
    flag: "ai_answers",
    status: "simulasi",
    evidence: ["docs/reports/tahap-4-m3-10-pipeline-jawab.md", "docs/reports/tahap-4-m3-11-penjaga-keluaran.md", "docs/reports/tahap-4-m3-12-eskalasi-terstruktur.md", "docs/reports/tahap-4-m2-8-penjaga-biaya.md", "docs/gates/uji-sambung-openrouter-2026-12-01.md"],
    note: "Diuji dengan provider AI tiruan + mock Meta. Yang nyata baru uji sambung OpenRouter (1 Des 2026) — bukan jawaban ke pelanggan. Uji nyata staging (butir 15) belum dijalankan.",
  },
  {
    module: "Simulator AI",
    stage: 4,
    flag: "ai_agents",
    status: "simulasi",
    evidence: ["docs/reports/tahap-4-m3-13-simulator.md"],
    note: "Terisolasi dari pelanggan; diuji dengan provider tiruan.",
  },
  {
    module: "Label, pipeline & laporan",
    stage: 5,
    flag: "labels_pipelines",
    status: "simulasi",
    evidence: ["docs/reports/tahap-5.md", "docs/tahap-5/lembar-pencocokan-metrik.md"],
    note: "Terbukti simulasi: database nyata, browser, dan mock Meta (laporan Tahap 5; lembar pencocokan metrik). Uji nyata dengan nomor uji belum dilakukan (G5-02). Gate 5 LANJUT TERBATAS (24 Des 2026); flag tetap mati sampai G6 nyata.",
  },
  {
    module: "Template WhatsApp (kirim manual)",
    stage: 6,
    flag: "template_whatsapp",
    status: "simulasi",
    // PR C: naik dari "dibuat" karena laporan Tahap 6 kini ada dan hasil uji simulasi (database nyata, browser, Meta TIRUAN) dilaporkan di sana. Bukan bukti nyata: tidak ada uji dengan Meta sungguhan.
    evidence: [
      "docs/reports/tahap-6.md", "src/modules/templates/service.ts", "src/modules/whatsapp-adapter/template-spec.ts", "drizzle/0023_tahap6_template_whatsapp.sql",
      "tests/integration/tahap6-sinkron-template.test.ts", "tests/integration/tahap6-kirim-template.test.ts", "tests/e2e/tahap6-template.spec.ts",
    ],
    note: "Terbukti simulasi (Meta tiruan); belum terbukti nyata. Sinkron daftar template per WABA dan kirim template manual dari inbox (Tahap 6 PR A) diuji dengan database nyata, browser (Playwright), dan Meta TIRUAN; hasilnya ada di laporan Tahap 6. Semuanya di balik flag template_whatsapp yang mati; flag ini terpisah dari follow_up, sehingga template dapat diuji di staging tanpa menyalakan follow-up otomatis. Belum ada uji dengan Meta sungguhan maupun dengan penerima uji nyata: prasyarat ADR-0045 §9.7 dijalankan pemilik/operator. Gate 6 belum diputuskan.",
  },
  {
    module: "Follow-up otomatis (FU-1/FU-2)",
    stage: 6,
    flag: "follow_up",
    status: "simulasi",
    // PR C: naik dari "dibuat" karena laporan Tahap 6 kini ada dan hasil uji simulasi (database nyata, browser, Meta TIRUAN) dilaporkan di sana. Bukan bukti nyata; flag tetap mati.
    evidence: [
      "docs/reports/tahap-6.md",
      "src/modules/follow-up/schedule.ts", "src/modules/follow-up/runner.ts", "src/modules/follow-up/timing.ts", "drizzle/0024_tahap6_followup_penjadwal.sql",
      "src/components/follow-up-panel.tsx", "src/components/follow-up-settings.tsx", "src/app/(app)/follow-up/page.tsx",
      "tests/unit/tahap6-followup-timing-units.test.ts", "tests/integration/tahap6-followup-runner.test.ts", "tests/integration/tahap6-followup-jadwal.test.ts",
      "tests/integration/tahap6-followup-batal-percakapan.test.ts", "tests/e2e/tahap6-followup-ui.spec.ts", "tests/e2e/tahap6-g7-followup.spec.ts",
    ],
    note: "Terbukti simulasi (Meta tiruan); belum terbukti nyata. Penjadwal FU-1/FU-2, aturan waktu, pembatalan, opt-out, jeda per chat, dan pemeriksaan ulang tepat sebelum kirim (Tahap 6 PR B1), serta tampilannya (PR B2): panel di percakapan inbox, halaman pengaturan /follow-up, dan filter inbox, diuji dengan database nyata, browser (Playwright, termasuk Golden G7 versi simulasi dengan jam simulasi), dan Meta TIRUAN; hasilnya ada di laporan Tahap 6. Semuanya di balik flag follow_up yang mati. Yang belum terbukti: kiriman ke Meta sungguhan, tombol balasan cepat \"Berhenti\" dengan payload nyata dari Meta, dan uji dengan nomor uji nyata (skrip uji nyata belum dibuat). Uji keselamatan nyata D-50 butir (2) dijalankan pemilik/operator dan menjadi syarat menyalakan flag follow_up di staging; di production butuh keputusan pemilik tertulis (D-31).",
  },
];

/** Flag yang sengaja tidak punya baris: mekanisme uji, bukan modul pengguna. */
export const FLAGS_WITHOUT_ROW: FeatureKey[] = ["sample_feature", "ai_simulation"];

/** Gate terakhir yang sudah diputuskan pemilik (LANJUT / LANJUT TERBATAS). */
export function lastDecidedGate() {
  return [...GATE_DECISIONS].reverse().find((g) => g.decision === "LANJUT" || g.decision === "LANJUT TERBATAS") ?? null;
}

/** Subjudul Beranda — dibentuk dari data di atas + jumlah flag menyala di lingkungan ini (bukan teks statis). */
export function dashboardSubtitle(flagsOn: number, flagsTotal: number): string {
  const g = lastDecidedGate();
  const gate = g ? `Gate ${g.gate}: ${g.decision} (${g.date})` : "belum ada gate yang diputuskan";
  return `Keputusan gate terakhir — ${gate}. Tahap ${CURRENT_STAGE} sedang dibangun di balik feature flag. ${flagsOn} dari ${flagsTotal} fitur menyala di lingkungan ini.`;
}
