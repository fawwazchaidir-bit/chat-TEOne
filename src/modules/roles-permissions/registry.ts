/**
 * Registri izin. Izin = AKSI + CAKUPAN. `channelScoped` menentukan apakah izin dapat dibatasi ke channel tertentu.
 * `available: false` → fiturnya belum dibuat; UI wajib menandai "Belum tersedia" (AGENTS.md §4).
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
  { key: "agent.manage", label: "Kelola agent", channelScoped: true, available: false },
  { key: "knowledge.manage", label: "Kelola Kartu Program & knowledge", channelScoped: true, available: false },
  { key: "label.manage", label: "Kelola definisi label (nama, warna, arsip)", channelScoped: true, available: true },
  { key: "pipeline.manage", label: "Kelola definisi pipeline, status, alasan gagal & kategori keluhan", channelScoped: true, available: true },
  { key: "template_followup.manage", label: "Kelola template & follow-up", channelScoped: true, available: false },
  { key: "report.view", label: "Lihat laporan", channelScoped: true, available: true },
  { key: "data.export", label: "Ekspor data (CSV)", channelScoped: true, available: true },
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
  { key: "agent.view", label: "Lihat agent", channelScoped: true, available: false },
  { key: "agent.publish", label: "Terbitkan agent", channelScoped: true, available: false },
  { key: "agent.place", label: "Tempatkan agent di channel", channelScoped: true, available: false },
  { key: "programcard.manage", label: "Kelola Kartu Program", channelScoped: true, available: false },
  { key: "programcard.publish", label: "Terbitkan Kartu Program", channelScoped: true, available: false },
  { key: "knowledge.publish", label: "Terbitkan knowledge", channelScoped: true, available: false },
  { key: "ai.simulator", label: "Gunakan simulator AI", channelScoped: true, available: false },
  { key: "ai.testset", label: "Jalankan set uji AI", channelScoped: true, available: false },
  { key: "ai.audit", label: "Lihat audit AI", channelScoped: true, available: false },
  // Tahap 5 (ADR-0012; prompt §21) — label, aturan label otomatis, pipeline. Registri hanya BERTAMBAH; kunci yang sudah ada TIDAK diganti namanya.
  // Pemetaan prompt → izin: lihat label=`label.view` · kelola label=`label.manage` (sudah ada; definisi GLOBAL → perlu cakupan semua channel) · tambah/hapus label di chat=`label.apply` ·
  // lihat aturan=`labelrule.view` · kelola dan aktifkan aturan=`labelrule.manage` · simulasi aturan=`labelrule.simulate` · lihat pipeline=`pipeline.view` · buat data=`pipeline.create` ·
  // ubah data=`pipeline.update` · arsipkan data=`pipeline.archive` · kelola definisi pipeline dan status=`pipeline.manage` (sudah ada; GLOBAL) · lihat laporan=`report.view` (prompt: "laporan.lihat") ·
  // ekspor data=`data.export` (prompt: "data.ekspor"). Izin bercakupan channel diperiksa terhadap channel percakapan/aturan/data; definisi global dan data tanpa channel memerlukan cakupan SEMUA channel.
  { key: "label.view", label: "Lihat label", channelScoped: true, available: true },
  { key: "label.apply", label: "Tambah/hapus label di chat", channelScoped: true, available: true },
  { key: "labelrule.view", label: "Lihat aturan label otomatis", channelScoped: true, available: true },
  { key: "labelrule.manage", label: "Kelola & aktifkan aturan label otomatis", channelScoped: true, available: true },
  { key: "labelrule.simulate", label: "Simulasi aturan label", channelScoped: true, available: true },
  { key: "pipeline.view", label: "Lihat pipeline", channelScoped: true, available: true },
  { key: "pipeline.create", label: "Buat data pipeline", channelScoped: true, available: true },
  { key: "pipeline.update", label: "Ubah data pipeline", channelScoped: true, available: true },
  { key: "pipeline.archive", label: "Arsipkan data pipeline", channelScoped: true, available: true },
  // Hanya Super Admin yang dapat memberikan izin ini (UI kill switch khusus Super Admin — Tahap 1 §12).
  { key: "killswitch.manage", label: "Kelola kill switch", channelScoped: false, available: true, superAdminOnlyGrant: true },
] as const satisfies readonly PermissionMeta[];

export type PermissionMeta = {
  key: string;
  label: string;
  channelScoped: boolean;
  available: boolean;
  superAdminOnlyGrant?: boolean;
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
