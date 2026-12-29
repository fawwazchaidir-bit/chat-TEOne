import type { FeatureKey } from "@/modules/feature-flags";

/** Feature flag yang membungkus seluruh fitur Tahap 5 (label, aturan label, pipeline, laporan, ekspor; ADR-0012). */
const FLAG_TAHAP_5 = "labels_pipelines" as const satisfies FeatureKey;
/** Feature flag follow-up otomatis FU-1/FU-2 (Tahap 6; ADR-0046). Dipakai penanda `feature` pada izin follow-up sejak PR B2 (P108-6; ADR-0048). */
const FLAG_FOLLOW_UP = "follow_up" as const satisfies FeatureKey;
/** Feature flag template WhatsApp (sinkron daftar + kirim manual; Tahap 6 PR A; ADR-0045), TERPISAH dari `follow_up`. Dipakai penanda `feature` pada izin template sejak PR C (S-6). */
const FLAG_TEMPLATE_WHATSAPP = "template_whatsapp" as const satisfies FeatureKey;

/**
 * Registri izin. Izin = AKSI + CAKUPAN. `channelScoped` menentukan apakah izin dapat dibatasi ke channel tertentu.
 * `available: false` → fiturnya belum dibuat; UI wajib menandai "Belum tersedia" (AGENTS.md §4).
 * `feature` (opsional; G5-06) → fiturnya SUDAH dibuat tetapi dibungkus feature flag. Ini HANYA metadata untuk UI: selama flag mati UI peran menandai izin itu "Fitur belum menyala"
 * (nilai flag dihitung server saat render/respons: `feature-state.ts`). Ia TIDAK mengubah `available`, siapa boleh diberi izin, semantik grant/deny, maupun penegakan di server (flag mati → API fiturnya menjawab 404).
 */
export const PERMISSIONS = [
  { key: "user.manage", label: "Kelola pengguna", channelScoped: false, available: true },
  { key: "role.manage", label: "Kelola peran & izin", channelScoped: false, available: true },
  { key: "team.manage", label: "Kelola tim", channelScoped: false, available: true },
  { key: "channel.view", label: "Lihat channel", channelScoped: true, available: true },
  { key: "channel.manage", label: "Kelola channel", channelScoped: true, available: true },
  { key: "chat.view", label: "Lihat chat", channelScoped: true, available: true },
  { key: "chat.reply", label: "Balas chat", channelScoped: true, available: true },
  { key: "ai.toggle", label: "Ubah AI On/Off", channelScoped: true, available: true },
  { key: "chat.transfer", label: "Alihkan chat", channelScoped: true, available: true },
  { key: "quickreply.manage", label: "Kelola balasan cepat", channelScoped: true, available: true },
  { key: "agent.manage", label: "Kelola agent", channelScoped: true, available: true },
  { key: "knowledge.manage", label: "Kelola knowledge", channelScoped: true, available: true },
  { key: "label.manage", label: "Kelola definisi label (nama, warna, arsip)", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "pipeline.manage", label: "Kelola definisi pipeline, status, alasan gagal & kategori keluhan", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "template_followup.manage", label: "Kelola template & follow-up", channelScoped: true, available: false },
  // Tahap 6 PR A (ADR-0045): izin template yang lebih halus; registri hanya bertambah dan `template_followup.manage` TETAP sebagai izin cadangan (tidak diubah).
  // Semuanya di balik flag `template_whatsapp` (bukan `follow_up`; server menjawab 404 FEATURE_DISABLED selama mati). Sejak PR C (S-6) ketiganya bertanda `feature: template_whatsapp`: UI peran menandai
  // "Fitur belum menyala" selama flag mati, sama seperti izin Tahap 5 dan izin follow-up (di bawah). Hanya metadata UI: `available`, siapa boleh diberi izin, `channelScoped`, dan penegakan server tidak berubah.
  // `template_followup.manage` (di atas) SENGAJA tetap tanpa penanda: izin cadangan itu `available: false` ("Belum tersedia" = tidak ada fitur di baliknya sama sekali), sehingga bukan "fitur dibuat tetapi flag mati".
  { key: "template.view", label: "Lihat daftar template WhatsApp", channelScoped: true, available: true, feature: FLAG_TEMPLATE_WHATSAPP },
  { key: "template.sync", label: "Sinkronkan daftar template dari Meta", channelScoped: true, available: true, feature: FLAG_TEMPLATE_WHATSAPP },
  { key: "template.send", label: "Kirim template WhatsApp dari inbox", channelScoped: true, available: true, feature: FLAG_TEMPLATE_WHATSAPP },
  // Tahap 6 PR B1 (ADR-0047): izin follow-up otomatis FU-1/FU-2; registri hanya bertambah dan `template_followup.manage` TETAP sebagai izin cadangan (tidak diubah).
  // `followup.manage` = pengaturan GLOBAL (jam kirim, FU-1, kata opt-out), teks FU-1/FU-2 per tim, dan aktivasi tim → tidak bercakupan channel (perlu cakupan semua channel).
  // `followup.control` = jeda dan opt-out PER CHAT → bercakupan channel dan diperiksa lewat akses percakapan (kontrak inti #1, termasuk percakapan yang dialihkan).
  // Keduanya di balik flag `follow_up` (server menjawab 404 FEATURE_DISABLED selama mati, SEBELUM pemeriksaan izin). Sejak PR B2 (P108-6; ADR-0048) keduanya bertanda `feature: follow_up`: UI peran menandai
  // "Fitur belum menyala" selama flag mati (metadata UI saja; `available`, siapa boleh diberi izin, dan penegakan server tidak berubah).
  { key: "followup.manage", label: "Kelola follow-up otomatis (pengaturan, teks FU-1/FU-2, aktivasi tim)", channelScoped: false, available: true, feature: FLAG_FOLLOW_UP },
  { key: "followup.control", label: "Jeda dan opt-out follow-up per chat", channelScoped: true, available: true, feature: FLAG_FOLLOW_UP },
  { key: "report.view", label: "Lihat laporan", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "data.export", label: "Ekspor data (CSV)", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "audit.view", label: "Lihat audit", channelScoped: false, available: true },
  // Tahap 2 (ADR-0004): alat uji integrasi WhatsApp — izin khusus, bercakupan channel.
  { key: "integration.test", label: "Alat uji integrasi WhatsApp", channelScoped: true, available: true },
  // S-12: memicu sinkronisasi kontak/riwayat (sekali pakai, tidak dapat diulang) dan menyatakan jam onboarding. Hanya Super Admin (sesi 2FA penuh) yang dapat memegangnya.
  { key: "integration.history_sync", label: "Pemicu sinkronisasi kontak & riwayat coexistence (sekali pakai)", channelScoped: true, available: true, superAdminOnlyGrant: true },
  // Tahap 3 (ADR-0007): penugasan/tim, catatan internal, jeda otomatisasi per channel. Registri BERTAMBAH; 19+1 izin sebelumnya tidak berubah.
  { key: "chat.assign", label: "Ubah penugasan & tim chat", channelScoped: true, available: true },
  { key: "chat.note", label: "Tulis catatan internal", channelScoped: true, available: true },
  { key: "killswitch.channel", label: "Jeda otomatisasi channel", channelScoped: true, available: true },
  // Tahap 4 (ADR-0010; prompt §17) — STRUKTUR: izin didaftarkan, fiturnya BELUM ada (`available: false` → UI wajib menandai "Belum tersedia"). Registri hanya bertambah.
  // Pemetaan prompt → izin: lihat agent=`agent.view` · ubah agent=`agent.manage` (sudah ada) · terbitkan agent=`agent.publish` · tempatkan di channel=`agent.place` ·
  // kelola/terbitkan Kartu Program=`programcard.manage`/`programcard.publish` · kelola/terbitkan knowledge=`knowledge.manage` (sudah ada)/`knowledge.publish` ·
  // simulator=`ai.simulator` · set uji=`ai.testset` · AI On/Off=`ai.toggle` (sudah ada) · lihat audit AI=`ai.audit` · kill switch AI=`killswitch.channel`/`killswitch.manage` (sudah ada).
  // Operasi bersifat GLOBAL (buat/ubah/terbitkan agent, kartu, knowledge) memerlukan cakupan SEMUA channel; hanya `agent.place` benar-benar per channel.
  { key: "agent.view", label: "Lihat agent", channelScoped: true, available: true },
  { key: "agent.publish", label: "Terbitkan agent", channelScoped: true, available: true },
  { key: "agent.place", label: "Tempatkan agent di channel", channelScoped: true, available: true },
  { key: "programcard.manage", label: "Kelola Kartu Program", channelScoped: true, available: true },
  { key: "programcard.publish", label: "Terbitkan Kartu Program", channelScoped: true, available: true },
  { key: "knowledge.publish", label: "Terbitkan knowledge", channelScoped: true, available: true },
  { key: "ai.simulator", label: "Gunakan simulator AI", channelScoped: false, available: true },
  { key: "ai.testset", label: "Jalankan set uji AI", channelScoped: true, available: false },
  { key: "ai.audit", label: "Lihat audit AI", channelScoped: true, available: false },
  // Tahap 5 (ADR-0012; prompt §21) — label, aturan label otomatis, pipeline. Registri hanya BERTAMBAH; kunci yang sudah ada TIDAK diganti namanya.
  // Pemetaan prompt → izin: lihat label=`label.view` · kelola label=`label.manage` (sudah ada; definisi GLOBAL → perlu cakupan semua channel) · tambah/hapus label di chat=`label.apply` ·
  // lihat aturan=`labelrule.view` · kelola dan aktifkan aturan=`labelrule.manage` · simulasi aturan=`labelrule.simulate` · lihat pipeline=`pipeline.view` · buat data=`pipeline.create` ·
  // ubah data=`pipeline.update` · arsipkan data=`pipeline.archive` · kelola definisi pipeline dan status=`pipeline.manage` (sudah ada; GLOBAL) · lihat laporan=`report.view` (prompt: "laporan.lihat") ·
  // ekspor data=`data.export` (prompt: "data.ekspor"). Izin bercakupan channel diperiksa terhadap channel percakapan/aturan/data; definisi global dan data tanpa channel memerlukan cakupan SEMUA channel.
  { key: "label.view", label: "Lihat label", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "label.apply", label: "Tambah/hapus label di chat", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "labelrule.view", label: "Lihat aturan label otomatis", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "labelrule.manage", label: "Kelola & aktifkan aturan label otomatis", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "labelrule.simulate", label: "Simulasi aturan label", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "pipeline.view", label: "Lihat pipeline", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "pipeline.create", label: "Buat data pipeline", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "pipeline.update", label: "Ubah data pipeline", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  { key: "pipeline.archive", label: "Arsipkan data pipeline", channelScoped: true, available: true, feature: FLAG_TAHAP_5 },
  // Hanya Super Admin yang dapat memberikan izin ini (UI kill switch khusus Super Admin — Tahap 1 §12).
  { key: "killswitch.manage", label: "Kelola kill switch", channelScoped: false, available: true, superAdminOnlyGrant: true },
] as const satisfies readonly PermissionMeta[];

export type PermissionMeta = {
  key: string;
  label: string;
  channelScoped: boolean;
  available: boolean;
  superAdminOnlyGrant?: boolean;
  feature?: FeatureKey;
};
export type PermissionKey = (typeof PERMISSIONS)[number]["key"];

export const PERMISSION_META: Record<string, PermissionMeta> = Object.fromEntries(PERMISSIONS.map((p) => [p.key, p]));
export const isPermissionKey = (k: string): k is PermissionKey => k in PERMISSION_META;

/** Peran awal (contoh, dapat diubah Super Admin). Super Admin adalah penanda khusus pada pengguna, bukan peran biasa. */
export const DEFAULT_ROLES: { name: string; description: string; function?: string; grants: { permission: PermissionKey; scope: "all" | "function" }[] }[] = [
  {
    name: "Manajer",
    description: "Melihat seluruh channel, pengguna, tim, dan audit; tanpa hak mengubah izin.",
    grants: [
      { permission: "channel.view", scope: "all" }, { permission: "chat.view", scope: "all" }, { permission: "report.view", scope: "all" },
      { permission: "audit.view", scope: "all" }, { permission: "user.manage", scope: "all" }, { permission: "team.manage", scope: "all" },
      // Tahap 5: hanya MELIHAT (tanpa ubah) — label, aturan, pipeline.
      { permission: "label.view", scope: "all" }, { permission: "labelrule.view", scope: "all" }, { permission: "pipeline.view", scope: "all" },
    ],
  },
  ...(["Admisi", "Hotline", "Kemitraan"] as const).map((fn) => ({
    name: `Admin ${fn}`,
    description: `Menangani channel ${fn} saja.`,
    function: fn,
    grants: (["channel.view", "chat.view", "chat.reply", "chat.note", "ai.toggle", "chat.transfer", "chat.assign", "quickreply.manage", "killswitch.channel", "label.manage", "pipeline.manage",
      "label.view", "label.apply", "labelrule.view", "labelrule.manage", "labelrule.simulate", "pipeline.view", "pipeline.create", "pipeline.update", "pipeline.archive", "report.view"] as PermissionKey[]).map(
      (permission) => ({ permission, scope: "function" as const }),
    ),
  })),
];
