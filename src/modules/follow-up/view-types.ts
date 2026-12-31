/**
 * Kontrak tampilan follow-up (Tahap 6 PR B2; ADR-0048): bentuk respons API untuk panel percakapan, halaman pengaturan, dan filter inbox.
 * Hanya TIPE dan konstanta murni (tanpa impor modul lain): aman diimpor dari komponen klien dengan `import type` maupun dari server.
 * Waktu dikirim dua kali: ISO UTC (untuk mesin) dan label siap tampil dalam zona waktu organisasi (default Asia/Jakarta). UI tidak menghitung zona waktu sendiri.
 * Tidak ada isi pesan pelanggan di sini (hanya status, alasan, versi teks FU milik tim, dan nomor langkah). Keputusan flag dan izin SELALU dihitung server; UI hanya mencerminkannya.
 */

/** Filter inbox "follow-up" (PR B2): `terjadwal` = ada jadwal follow-up aktif; `optout` = pelanggan/admin menandai opt-out. Flag `follow_up` mati ⇒ 404 FEATURE_DISABLED. */
export const FOLLOW_UP_INBOX_FILTERS = ["terjadwal", "optout"] as const;
export type FollowUpInboxFilter = (typeof FOLLOW_UP_INBOX_FILTERS)[number];

/**
 * Tingkat kill switch yang dapat menghentikan follow-up SATU chat (P115-3; ADR-0051). Kosakata sama dengan cakupan pada alasan batal `kill_switch:<cakupan>`. Urutan tetap: dari yang paling luas.
 * Kill switch fitur lain (mis. balasan AI) TIDAK termasuk: ia tidak menghentikan follow-up (D-65).
 */
export const FOLLOW_UP_KILL_LEVELS = ["global", "channel", "fitur", "chat"] as const;
export type FollowUpKillLevel = (typeof FOLLOW_UP_KILL_LEVELS)[number];

/**
 * Keadaan kill switch untuk follow-up chat ini, dibaca SERVER saat status dimuat (potret saat itu; bukan riwayat dan bukan bukti pengiriman):
 *  - `tidak_menyala`: keempat tingkat terbaca dan tidak ada yang menyala;
 *  - `menyala`: sedikitnya satu tingkat menyala (`levels` urut tetap; `levelLabels` sejajar dengannya);
 *  - `tidak_terbaca`: pembacaan GAGAL. BUKAN "menyala" dan BUKAN "tidak menyala": keadaannya tidak diketahui.
 * Data minimum: tanpa alasan bebas, id channel/chat, pelaku, atau waktu menyala. `label` = kalimat siap tampil (klien memakainya apa adanya).
 */
export type FollowUpKillStatusView = {
  state: "tidak_menyala" | "menyala" | "tidak_terbaca";
  levels: FollowUpKillLevel[];
  levelLabels: string[];
  label: string;
};

export type FollowUpStepStatus = "terjadwal" | "diproses" | "dikirim" | "selesai" | "dilewati" | "batal" | "gagal" | "belum_pasti";
export type FollowUpScheduleStatus = "aktif" | "selesai" | "batal";

/** Satu langkah (FU-1/FU-2) pada satu jadwal. */
export type FollowUpStepView = {
  step: 1 | 2;
  status: FollowUpStepStatus;
  /** Jatuh tempo (ISO UTC); null bila langkah dilewati sejak perencanaan. */
  dueAt: string | null;
  /** Jatuh tempo dalam zona organisasi, mis. "27 Des 2026, 12.00 WIB"; null bila `dueAt` null. */
  dueAtLabel: string | null;
  sentAt: string | null;
  sentAtLabel: string | null;
  /**
   * Kode alasan AMAN dari kosakata baku (`CANCEL_REASONS`/`SKIP_REASONS`), bukan teks mentah dari basis data dan BUKAN galat kirim (S-7): server membersihkannya (`view-format.ts`).
   * Hanya `ai_off` (alasan AI Off dari daftar tertutup) dan `kill_switch` (cakupan: `global`/`channel`/`chat`/`fitur`/`pemeriksaan_gagal`) boleh berakhiran `:detail`; id channel/chat dibuang.
   * Kode di luar kosakata ⇒ `lain`; langkah `gagal`/`belum_pasti` ⇒ `gagal`/`belum_pasti` (teks galat kirim tidak pernah dikembalikan). null bila tidak ada alasan. Jangan mencocokkan awalan mentah
   * (mis. `kill_switch:channel:<id>`) dan jangan menampilkan `reason` sebagai pesan galat; tampilkan `reasonLabel`/`label`.
   */
  reason: string | null;
  /** Alasan dalam Bahasa Indonesia (dari `REASON_LABEL` + detail yang aman ditampilkan); null bila `reason` null. */
  reasonLabel: string | null;
  /** Kalimat siap tampil, mis. "FU-1 terjadwal 27 Des 2026, 12.00 WIB", "FU-1 dilewati: Jarak ke FU-2 kurang dari 3 jam", "FU-1 dibatalkan: Pelanggan membalas". */
  label: string;
};

/** Satu jadwal follow-up (satu per percakapan yang aktif; yang lama tersimpan sebagai riwayat). */
export type FollowUpScheduleView = {
  id: string;
  status: FollowUpScheduleStatus;
  createdAt: string;
  createdAtLabel: string;
  /** Waktu pesan pelanggan pemicu (T), ISO UTC dan label. */
  triggerAt: string;
  triggerAtLabel: string;
  /** Kode alasan batal yang sudah dibersihkan (kosakata yang sama dengan `FollowUpStepView.reason`); null bila jadwal tidak batal. */
  cancelReason: string | null;
  cancelReasonLabel: string | null;
  canceledAt: string | null;
  canceledAtLabel: string | null;
  /** Ringkasan satu kalimat, mis. "Aktif: FU-1 12.00 WIB, FU-2 09.00 WIB" atau "Dibatalkan karena: Pelanggan membalas". */
  summary: string;
  steps: FollowUpStepView[];
};

export type FollowUpControlsView = {
  paused: boolean;
  pausedAt: string | null;
  pausedAtLabel: string | null;
  optedOut: boolean;
  optedOutAt: string | null;
  optedOutAtLabel: string | null;
  /** Siapa yang menandai: `pelanggan` (frasa terdeteksi) atau `admin` (manual). */
  optOutSource: "pelanggan" | "admin" | null;
};

/** Status follow-up satu percakapan (GET /api/v1/conversations/[id]/follow-up). Flag mati ⇒ 404 FEATURE_DISABLED sebelum apa pun. */
export type ConversationFollowUpView = {
  controls: FollowUpControlsView;
  /** Tim pemegang percakapan dan kesiapan follow-up-nya (D-60); null bila percakapan belum punya tim. */
  team: { id: string; name: string; enabled: boolean; ready: boolean; problem: string | null } | null;
  /** Jadwal aktif; bila tidak ada, jadwal terakhir (batal/selesai); null bila percakapan belum pernah punya jadwal. */
  current: FollowUpScheduleView | null;
  /** Paling banyak 5 jadwal sebelumnya (terbaru dulu), tidak termasuk `current`. */
  history: FollowUpScheduleView[];
  /** Cermin keputusan server untuk percakapan INI: `control` = boleh jeda dan opt-out manual (izin `followup.control` + akses percakapan). Server tetap memeriksa saat aksi. */
  can: { control: boolean };
  /** Keadaan kill switch (global, channel, fitur `follow_up`, chat) saat status dimuat (P115-3). Panel tidak menulis "Siap" tanpa keterangan ini. */
  killStatus: FollowUpKillStatusView;
  timezone: string;
};

/** Batas dan nilai tetap yang ditampilkan di halaman pengaturan (nilai tetap = konstanta kode, bukan pengaturan; yang masih ASUMSI ditandai). */
export type FollowUpSettingsView = {
  /** `version` = token konkurensi OPAK (`settingsVersion`, P115-1): klien mengirimnya kembali sebagai `expectedVersion` pada PATCH; jangan diurai atau dibandingkan selain kesamaan. */
  settings: { sendStartMinute: number; sendEndMinute: number; fu1OffsetMinutes: number; optOutPhrases: string[]; timezone: string; version: string };
  defaults: { sendStartMinute: number; sendEndMinute: number; fu1OffsetMinutes: number; optOutPhrases: string[]; timezone: string };
  limits: { startMin: number; startMax: number; endMin: number; endMax: number; fu1Min: number; fu1Max: number; phrasesMin: number; phrasesMax: number; phraseLenMin: number; phraseLenMax: number };
  /** Nilai tetap di kode. `assumption: true` = ASUMSI yang belum diputuskan pemilik (ADR-0046 §9). */
  fixed: { marginMinutes: { value: number; assumption: boolean }; lateToleranceMinutes: { value: number; assumption: boolean } };
};

export type FollowUpTextView = { id: string; versionNo: number; body: string; createdAt: string | null; createdAtLabel: string | null };

/** Satu tim pada halaman pengaturan: kesiapan follow-up dan teks aktif FU-1/FU-2. */
export type FollowUpTeamView = {
  teamId: string;
  name: string;
  /** Tim aktif (`teams.is_active`). */
  active: boolean;
  /** Diaktifkan eksplisit oleh pengelola (D-60). */
  enabled: boolean;
  /** Siap: diaktifkan, tim aktif, kedua teks ada dan sah. */
  ready: boolean;
  /** Alasan pertama mengapa belum siap (Bahasa Indonesia); null bila siap. */
  problem: string | null;
  texts: { 1: FollowUpTextView | null; 2: FollowUpTextView | null };
  /** Masalah per langkah (teks belum diisi / tidak lolos validasi); null = ada dan sah. */
  textProblems: { 1: string | null; 2: string | null };
};

/** Riwayat versi teks satu langkah satu tim (terbaru dulu; paling banyak 20). Teks berversi dan append-only. */
export type FollowUpTextVersionView = { id: string; versionNo: number; body: string; createdAt: string; createdAtLabel: string; createdByName: string | null };
