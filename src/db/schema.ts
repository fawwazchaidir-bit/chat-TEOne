import { sql } from "drizzle-orm";
import {
  bigint, bigserial, boolean, check, date, index, integer, jsonb, numeric, pgTable, primaryKey, smallint, text, time, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

// ───────────── Pengaturan organisasi (satu baris) ─────────────
export const orgSettings = pgTable(
  "org_settings",
  {
    id: integer("id").primaryKey().default(1),
    maxChannels: integer("max_channels").notNull().default(5),
    timezone: text("timezone").notNull().default("Asia/Jakarta"),
    /** D-29 (ASUMSI nilai awal 20): batas balasan AI per percakapan per jam (pengaman spam/loop, BUKAN batas biaya). Lewat batas → eskalasi `batas_balasan_ai`. */
    aiReplyLimitPerHour: integer("ai_reply_limit_per_hour").notNull().default(20),
    /** D-42 (ADR-0025): notifikasi eskalasi ke staf lewat WhatsApp Cloud API (template). Kosong = BELUM dikonfigurasi (peringatan, bukan diam). */
    escalationNotifyChannelId: uuid("escalation_notify_channel_id").references(() => channels.id),
    escalationNotifyTemplate: text("escalation_notify_template"),
    escalationNotifyLanguage: text("escalation_notify_language").notNull().default("id"),
    /** Alasan yang WAJIB diberitahukan; minimal `lead_b2b` dan `keluhan` (D-42), boleh ditambah. */
    escalationNotifyReasons: text("escalation_notify_reasons").array().notNull().default(sql`ARRAY['lead_b2b','keluhan']::text[]`),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
  },
  (t) => [
    check("org_settings_singleton", sql`${t.id} = 1`),
    check("org_settings_escalation_notify_template", sql`${t.escalationNotifyTemplate} IS NULL OR ${t.escalationNotifyTemplate} ~ '^[a-z0-9_]{1,100}$'`),
    check("org_settings_escalation_notify_language", sql`${t.escalationNotifyLanguage} ~ '^[a-z]{2}(_[A-Z]{2})?$'`),
    check("org_settings_escalation_notify_reasons", sql`${t.escalationNotifyReasons} @> ARRAY['lead_b2b','keluhan']::text[] AND ${t.escalationNotifyReasons} <@ ARRAY['default','tanya_identitas','batas_balasan_ai','minta_manusia','keluhan','di_luar_knowledge','bantuan_pendaftaran','komersial','waitlist','lead_b2b','haccp_akhir']::text[]`),
    check("org_settings_max_channels", sql`${t.maxChannels} >= 1 AND ${t.maxChannels} <= 100`),
    check("org_settings_ai_reply_limit", sql`${t.aiReplyLimitPerHour} >= 1 AND ${t.aiReplyLimitPerHour} <= 1000`),
  ],
);

// ───────────── Pengguna, peran, izin ─────────────
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    status: text("status").notNull().default("active"),
    isSuperAdmin: boolean("is_super_admin").notNull().default(false),
    mustChangePassword: boolean("must_change_password").notNull().default(true),
    totpSecretEnc: text("totp_secret_enc"),
    totpEnabled: boolean("totp_enabled").notNull().default(false),
    totpRequired: boolean("totp_required").notNull().default(false),
    totpLastStep: bigint("totp_last_step", { mode: "number" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    createdBy: uuid("created_by"),
    disabledAt: ts("disabled_at"),
  },
  (t) => [
    uniqueIndex("users_email_unique").on(t.email),
    check("users_status_check", sql`${t.status} IN ('active','disabled')`),
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
  ],
);

export const roles = pgTable(
  "roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    isSystem: boolean("is_system").notNull().default(false),
    require2fa: boolean("require_2fa").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("roles_name_unique").on(sql`lower(${t.name})`)],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
    assignedBy: uuid("assigned_by"),
    assignedAt: ts("assigned_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] })],
);

/** Izin yang diberikan ke peran (selalu 'allow'). `channelIds` hanya bermakna jika scope_all = false. */
export const roleGrants = pgTable(
  "role_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
    scopeAll: boolean("scope_all").notNull().default(false),
    channelIds: uuid("channel_ids").array().notNull().default(sql`'{}'::uuid[]`),
  },
  (t) => [
    uniqueIndex("role_grants_unique").on(t.roleId, t.permission),
    check("role_grants_scope", sql`(${t.scopeAll} AND cardinality(${t.channelIds}) = 0) OR (NOT ${t.scopeAll} AND cardinality(${t.channelIds}) > 0)`),
  ],
);

/** Izin/penolakan spesifik per pengguna. Penolakan ('deny') mengalahkan izin dari peran. */
export const userGrants = pgTable(
  "user_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
    effect: text("effect").notNull(),
    scopeAll: boolean("scope_all").notNull().default(false),
    channelIds: uuid("channel_ids").array().notNull().default(sql`'{}'::uuid[]`),
  },
  (t) => [
    uniqueIndex("user_grants_unique").on(t.userId, t.permission, t.effect),
    check("user_grants_effect", sql`${t.effect} IN ('allow','deny')`),
    check("user_grants_scope", sql`(${t.scopeAll} AND cardinality(${t.channelIds}) = 0) OR (NOT ${t.scopeAll} AND cardinality(${t.channelIds}) > 0)`),
  ],
);

// ───────────── Session & keamanan login ─────────────
export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    csrfToken: text("csrf_token").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    totpVerifiedAt: ts("totp_verified_at"),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)],
);

export const recoveryCodes = pgTable(
  "recovery_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    usedAt: ts("used_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("recovery_codes_hash_unique").on(t.codeHash), index("recovery_codes_user_idx").on(t.userId)],
);

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    identifier: text("identifier").notNull(),
    ip: text("ip").notNull(),
    kind: text("kind").notNull(),
    success: boolean("success").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("login_attempts_ident_idx").on(t.identifier, t.createdAt), index("login_attempts_ip_idx").on(t.ip, t.createdAt)],
);

// ───────────── Tim ─────────────
export const teams = pgTable(
  "teams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
    createdBy: uuid("created_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
  },
  (t) => [uniqueIndex("teams_name_unique").on(sql`lower(${t.name})`)],
);

export const teamMembers = pgTable(
  "team_members",
  {
    teamId: uuid("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId] })],
);

// ───────────── Channel ─────────────
export const channels = pgTable(
  "channels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    functionLabel: text("function_label").notNull(),
    description: text("description").notNull().default(""),
    integrationKind: text("integration_kind").notNull(),
    environment: text("environment").notNull(),
    // Hanya nilai di bawah yang sah. Sengaja TIDAK ada "terhubung" — lihat CCP 1.8.
    status: text("status").notNull().default("belum_dikonfigurasi"),
    isOperational: boolean("is_operational").notNull().default(false),
    isSample: boolean("is_sample").notNull().default(false),
    /** Antrian tim default: percakapan baru di channel ini masuk ke tim ini (Tahap 3; dapat diatur per channel). */
    defaultTeamId: uuid("default_team_id").references(() => teams.id),
    archivedAt: ts("archived_at"),
    archivedBy: uuid("archived_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    createdBy: uuid("created_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
  },
  (t) => [
    uniqueIndex("channels_active_name_unique").on(sql`lower(${t.name})`).where(sql`${t.archivedAt} IS NULL`),
    check("channels_integration_kind", sql`${t.integrationKind} IN ('cloud_api_coexistence','cloud_api_only')`),
    check("channels_environment", sql`${t.environment} IN ('development','staging','production')`),
    check("channels_status", sql`${t.status} IN ('belum_dikonfigurasi','sedang_dikonfigurasi')`),
    // Penanda operasional hanya sah di lingkungan production dan tidak boleh berupa data contoh.
    check("channels_operational_rules", sql`NOT (${t.isOperational} AND (${t.environment} <> 'production' OR ${t.isSample}))`),
  ],
);

export const teamChannels = pgTable(
  "team_channels",
  {
    teamId: uuid("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.channelId] })],
);

// ───────────── Audit (append-only; lihat trigger di migrasi 0001) ─────────────
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    occurredAt: ts("occurred_at").notNull().defaultNow(),
    actorUserId: uuid("actor_user_id"),
    actorLabel: text("actor_label").notNull().default("sistem"),
    action: text("action").notNull(),
    objectType: text("object_type").notNull().default(""),
    objectId: text("object_id").notNull().default(""),
    result: text("result").notNull(),
    correlationId: text("correlation_id").notNull().default(""),
    ip: text("ip"),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
  },
  (t) => [
    check("audit_log_result", sql`${t.result} IN ('success','failure','denied')`),
    index("audit_log_time_idx").on(t.occurredAt),
    index("audit_log_action_idx").on(t.action),
    index("audit_log_actor_idx").on(t.actorUserId),
  ],
);

// ───────────── Feature flag & kill switch ─────────────
export const featureFlagOverrides = pgTable("feature_flag_overrides", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").notNull(),
  updatedBy: uuid("updated_by"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const killSwitches = pgTable(
  "kill_switches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scopeType: text("scope_type").notNull(),
    scopeRef: text("scope_ref").notNull().default(""),
    engaged: boolean("engaged").notNull().default(false),
    reason: text("reason").notNull().default(""),
    engagedBy: uuid("engaged_by"),
    engagedAt: ts("engaged_at"),
    releasedBy: uuid("released_by"),
    releasedAt: ts("released_at"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("kill_switches_scope_unique").on(t.scopeType, t.scopeRef),
    check("kill_switches_scope_type", sql`${t.scopeType} IN ('global','channel','feature','chat')`),
    check("kill_switches_global_ref", sql`(${t.scopeType} = 'global' AND ${t.scopeRef} = '') OR (${t.scopeType} <> 'global' AND ${t.scopeRef} <> '')`),
  ],
);

// ═════════════════════════ TAHAP 2 — Konektor WhatsApp (ADR-0002, ADR-0003, ADR-0004) ═════════════════════════
// Seluruh fitur di balik feature flag `whatsapp_connector` (default mati).

// ───────────── Kontak & identitas (identitas dari provider, BUKAN nomor tampil) ─────────────
export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Pengenal opak yang stabil untuk integrasi masa depan (Internal Portal / Training & Operations). Bukan nomor telepon. */
    publicRef: uuid("public_ref").notNull().defaultRandom(),
    displayName: text("display_name"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("contacts_public_ref_unique").on(t.publicRef)],
);

export const contactIdentities = pgTable(
  "contact_identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("whatsapp"),
    identityType: text("identity_type").notNull(),
    identityValue: text("identity_value").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("contact_identities_unique").on(t.provider, t.identityType, t.identityValue), index("contact_identities_contact_idx").on(t.contactId)],
);

// ───────────── Koneksi channel ↔ Meta (pemetaan WABA ↔ phone_number_id ↔ channel) ─────────────
export const channelConnections = pgTable(
  "channel_connections",
  {
    channelId: uuid("channel_id").primaryKey().references(() => channels.id),
    wabaId: text("waba_id").notNull(),
    phoneNumberId: text("phone_number_id").notNull(),
    /** Mode uji: pesan keluar hanya ke daftar penerima uji; pengirim di luar daftar tidak diproses (D-03). */
    testMode: boolean("test_mode").notNull().default(true),
    rateLimitPerSec: integer("rate_limit_per_sec").notNull().default(5),
    /** Naik setiap pemetaan (WABA/phone_number_id) berubah. Hasil verifikasi hanya boleh ditulis bila versi masih sama (G2-A04). */
    mappingVersion: integer("mapping_version").notNull().default(0),
    /** Waktu pemetaan terakhir berubah: bukti "event diterima" hanya dihitung sesudahnya (G2-A05). */
    mappingChangedAt: ts("mapping_changed_at").notNull().defaultNow(),
    /** 'terverifikasi' HANYA hasil pemeriksaan ke Graph API; `verificationMode` membedakan Meta asli vs mock. */
    verificationStatus: text("verification_status").notNull().default("belum_diperiksa"),
    verificationMode: text("verification_mode"),
    verifiedAt: ts("verified_at"),
    verificationDetail: jsonb("verification_detail").notNull().default(sql`'{}'::jsonb`),
    historyProgress: jsonb("history_progress").notNull().default(sql`'{}'::jsonb`),
    /**
     * S-12 (migrasi 0006, expand-only): waktu onboarding coexistence. Dasar jendela 24 jam sinkronisasi kontak/riwayat (dokumentasi resmi Meta, dibaca 26 Nov 2026).
     * Tidak ada sumber resmi yang dapat dibaca otomatis (webhook `account_update` tidak memuat waktu onboarding) → SELALU isian admin berizin,
     * bersumber `dinyatakan_admin` (bukan bukti Meta). NULL = tidak diketahui ⇒ sinkronisasi ditolak. Direset saat pemetaan berubah.
     */
    coexistenceOnboardedAt: ts("coexistence_onboarded_at"),
    coexistenceOnboardedSource: text("coexistence_onboarded_source"),
    coexistenceOnboardedBy: uuid("coexistence_onboarded_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
  },
  (t) => [
    uniqueIndex("channel_connections_phone_unique").on(t.phoneNumberId),
    check("channel_connections_onboarded_source", sql`(${t.coexistenceOnboardedAt} IS NULL AND ${t.coexistenceOnboardedSource} IS NULL) OR (${t.coexistenceOnboardedAt} IS NOT NULL AND ${t.coexistenceOnboardedSource} IS NOT NULL AND ${t.coexistenceOnboardedSource} IN ('dinyatakan_admin'))`),
    check("channel_connections_status", sql`${t.verificationStatus} IN ('belum_diperiksa','terverifikasi','gagal')`),
    check("channel_connections_mode", sql`${t.verificationMode} IS NULL OR ${t.verificationMode} IN ('nyata','simulasi')`),
    check("channel_connections_verified_has_mode", sql`${t.verificationStatus} <> 'terverifikasi' OR (${t.verificationMode} IS NOT NULL AND ${t.verifiedAt} IS NOT NULL)`),
    check("channel_connections_rate", sql`${t.rateLimitPerSec} >= 1 AND ${t.rateLimitPerSec} <= 100`),
  ],
);

// ───────────── S-12: permintaan sinkronisasi kontak/riwayat ke SMB App Data API (SEKALI per channel+jenis+versi pemetaan) ─────────────
/**
 * Baris dibuat DALAM TRANSAKSI SEBELUM Meta dipanggil, dan UNIQUE(channel, jenis, versi pemetaan) menjadikannya penjaga "sekali saja" di database —
 * bukan di UI. Tidak menyimpan payload/isi apa pun dari Meta: hanya kode galat, status HTTP, dan `request_id` (pengenal untuk dukungan Meta).
 */
export const smbSyncRequests = pgTable(
  "smb_sync_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    syncType: text("sync_type").notNull(),
    mappingVersion: integer("mapping_version").notNull(),
    status: text("status").notNull().default("diminta"),
    requestedBy: uuid("requested_by"),
    requestedAt: ts("requested_at").notNull().defaultNow(),
    /** Naik hanya bila baris dipakai ulang karena TERBUKTI belum pernah sampai ke Meta (dibatalkan kill switch) atau diselesaikan manual "tidak diproses". */
    attempts: integer("attempts").notNull().default(1),
    completedAt: ts("completed_at"),
    httpStatus: integer("http_status"),
    metaCode: integer("meta_code"),
    metaSubcode: integer("meta_subcode"),
    failureKind: text("failure_kind"),
    metaRequestId: text("meta_request_id"),
    resolution: text("resolution"),
    resolvedBy: uuid("resolved_by"),
    resolvedAt: ts("resolved_at"),
    resolutionNote: text("resolution_note"),
  },
  (t) => [
    uniqueIndex("smb_sync_requests_once").on(t.channelId, t.syncType, t.mappingVersion),
    check("smb_sync_requests_type", sql`${t.syncType} IN ('smb_app_state_sync','history')`),
    check("smb_sync_requests_status", sql`${t.status} IN ('diminta','diterima_meta','gagal','belum_pasti')`),
    check("smb_sync_requests_resolution", sql`${t.resolution} IS NULL OR ${t.resolution} IN ('diterima','tidak_diproses')`),
    check("smb_sync_requests_failure_kind", sql`${t.failureKind} IS NULL OR ${t.failureKind} IN ('tidak_dikirim','timeout','jaringan','http','respons_tak_dikenal')`),
  ],
);

// ───────────── Antrean event masuk (ADR-0002): disimpan SEBELUM respons sukses, diproses idempoten ─────────────
export const inboundEvents = pgTable(
  "inbound_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    provider: text("provider").notNull().default("whatsapp"),
    eventKey: text("event_key").notNull(),
    kind: text("kind").notNull(),
    channelId: uuid("channel_id").references(() => channels.id),
    wabaId: text("waba_id"),
    phoneNumberId: text("phone_number_id"),
    /** Fragmen event mentah. Dibatasi retensinya (D-18: ≤ 30 hari, di-NULL-kan) dan TIDAK PERNAH masuk log. */
    payload: jsonb("payload"),
    status: text("status").notNull().default("pending"),
    quarantineReason: text("quarantine_reason"),
    attempts: integer("attempts").notNull().default(0),
    runAfter: ts("run_after").notNull().defaultNow(),
    lockedUntil: ts("locked_until"),
    lastError: text("last_error"),
    providerTs: ts("provider_ts"),
    receivedAt: ts("received_at").notNull().defaultNow(),
    processedAt: ts("processed_at"),
  },
  (t) => [
    uniqueIndex("inbound_events_key_unique").on(t.provider, t.eventKey),
    index("inbound_events_queue_idx").on(t.status, t.runAfter),
    check("inbound_events_status", sql`${t.status} IN ('pending','processing','processed','failed','quarantined')`),
    check("inbound_events_kind", sql`${t.kind} IN ('message','status','echo','history','contact_sync','unknown')`),
    check("inbound_events_quarantine_reason", sql`${t.status} <> 'quarantined' OR ${t.quarantineReason} IS NOT NULL`),
  ],
);

// ───────────── Percakapan & pesan ─────────────
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contactId: uuid("contact_id").notNull().references(() => contacts.id),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    /** Dasar jendela layanan 24 jam: HANYA dari pesan pelanggan yang terbukti. Echo & history TIDAK memperbarui kolom ini. */
    lastCustomerMessageAt: ts("last_customer_message_at"),
    lastMessageAt: ts("last_message_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    // ── Tahap 3: penugasan, status AI (kontrak inti #4), penanda ──
    /** Tim pemilik antrian saat ini (default dari channel; berubah saat dialihkan). */
    teamId: uuid("team_id").references(() => teams.id),
    /** PIC chat (opsional; berbeda dari PIC pipeline Tahap 5). */
    assigneeId: uuid("assignee_id").references(() => users.id),
    /** Naik setiap tim/PIC berubah — deteksi perubahan bersamaan (optimistic concurrency). */
    assignVersion: integer("assign_version").notNull().default(0),
    aiStatus: text("ai_status").notNull().default("aktif"),
    aiOffReason: text("ai_off_reason"),
    /** Nomor versi mesin status AI: naik pada SETIAP perubahan; job otomatisasi memeriksanya tepat sebelum kirim. */
    aiVersion: integer("ai_version").notNull().default(0),
    /** Batas "pesan yang layak diproses": diisi saat AI diaktifkan kembali. Hanya pesan pelanggan SETELAH batas yang layak. */
    aiBoundaryAt: ts("ai_boundary_at"),
    aiChangedAt: ts("ai_changed_at"),
    aiChangedBy: uuid("ai_changed_by"),
    escalatedAt: ts("escalated_at"),
    strayLead: boolean("stray_lead").notNull().default(false),
    /** Urutan/waktu pesan tak dapat dipastikan saat AI Aktif → ditandai untuk ditinjau, TIDAK diproses. */
    reviewFlag: text("review_flag"),
    /** Diperbarui trigger database pada setiap perubahan (pesan, catatan, status) — dasar pembaruan tampilan. */
    changeAt: ts("change_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("conversations_contact_channel_unique").on(t.contactId, t.channelId),
    index("conversations_channel_idx").on(t.channelId),
    index("conversations_list_idx").on(t.channelId, t.lastMessageAt),
    index("conversations_team_idx").on(t.teamId),
    index("conversations_assignee_idx").on(t.assigneeId),
    index("conversations_change_idx").on(t.changeAt),
    check("conversations_ai_status", sql`${t.aiStatus} IN ('aktif','off')`),
    check("conversations_ai_off_reason", sql`(${t.aiStatus} = 'aktif' AND ${t.aiOffReason} IS NULL) OR (${t.aiStatus} = 'off' AND ${t.aiOffReason} IN ('admin_mengambil_alih','admin_membalas','eskalasi','balasan_dari_hp','kill_switch','manual'))`),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    direction: text("direction").notNull(),
    source: text("source").notNull(),
    type: text("type").notNull(),
    rawType: text("raw_type"),
    body: text("body"),
    providerMessageId: text("provider_message_id"),
    providerTs: ts("provider_ts"),
    receivedAt: ts("received_at").notNull().defaultNow(),
    status: text("status"),
    statusRank: integer("status_rank").notNull().default(0),
    statusUpdatedAt: ts("status_updated_at"),
    errorCategory: text("error_category"),
    errorCode: text("error_code"),
    idempotencyKey: text("idempotency_key"),
    isHistory: boolean("is_history").notNull().default(false),
    createdBy: uuid("created_by"),
    /** Menambah jumlah belum dibaca (D-16): HANYA pesan pelanggan langsung yang baru — bukan history, duplikat, echo, atau pesan yang digolongkan ulang. */
    unreadEligible: boolean("unread_eligible").notNull().default(false),
    /** Tahap 6 (ADR-0045; migrasi 0023, expand-only): pesan keluar TEMPLATE WhatsApp. NULL untuk semua pesan lain. `type` tetap `text` dan `body` = teks hasil render LOKAL dari salinan sinkron + nilai parameter (bukan jaminan teks akhir yang Meta kirim). Berpasangan dengan `template_language` (CHECK `messages_template_shape`). */
    templateName: text("template_name"),
    templateLanguage: text("template_language"),
  },
  (t) => [
    // NULL dianggap berbeda oleh PostgreSQL → indeks biasa sudah benar dan kompatibel dengan ON CONFLICT.
    uniqueIndex("messages_provider_unique").on(t.channelId, t.providerMessageId),
    uniqueIndex("messages_idempotency_unique").on(t.idempotencyKey),
    index("messages_conversation_idx").on(t.conversationId, t.receivedAt),
    check("messages_direction", sql`${t.direction} IN ('masuk','keluar')`),
    check("messages_source", sql`${t.source} IN ('pelanggan','te_one','whatsapp_business_app','history','ai','follow_up')`),
    check("messages_type", sql`${t.type} IN ('text','image','document','unsupported')`),
    check("messages_status", sql`${t.status} IS NULL OR ${t.status} IN ('diproses','diterima_api','terkirim','diterima','dibaca','gagal','belum_pasti')`),
    // History tidak pernah berasal dari sumber lain, dan sebaliknya.
    check("messages_history_consistent", sql`(${t.source} = 'history') = ${t.isHistory}`),
    // Tahap 6: penanda template berpasangan (nama + bahasa) dan hanya untuk pesan keluar TE One bertipe text (ADR-0045).
    check("messages_template_shape", sql`(${t.templateName} IS NULL) = (${t.templateLanguage} IS NULL) AND (${t.templateName} IS NULL OR (${t.direction} = 'keluar' AND ${t.source} = 'te_one' AND ${t.type} = 'text'))`),
    // Pesan masuk hanya dari pelanggan atau history; pesan keluar dari TE One / WhatsApp Business App / history.
    check("messages_direction_source", sql`(${t.direction} = 'masuk' AND ${t.source} IN ('pelanggan','history')) OR (${t.direction} = 'keluar' AND ${t.source} IN ('te_one','whatsapp_business_app','history','ai','follow_up'))`),
  ],
);

/** Log status dari provider. Status dapat datang berulang, tidak berurutan, atau SEBELUM pesan dicatat — semuanya disimpan lalu diterapkan. */
export const messageStatusEvents = pgTable(
  "message_status_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    providerMessageId: text("provider_message_id").notNull(),
    status: text("status").notNull(),
    providerTs: ts("provider_ts"),
    errorCode: text("error_code"),
    opaque: text("opaque"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("message_status_events_unique").on(t.channelId, t.providerMessageId, t.status), index("message_status_events_opaque_idx").on(t.opaque)],
);

export const leadSources = pgTable(
  "lead_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    messageId: uuid("message_id").notNull().references(() => messages.id),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    sourceType: text("source_type"),
    sourceId: text("source_id"),
    sourceUrl: text("source_url"),
    headline: text("headline"),
    clickId: text("click_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("lead_sources_message_unique").on(t.messageId), index("lead_sources_conversation_idx").on(t.conversationId)],
);

export const media = pgTable(
  "media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: uuid("message_id").notNull().references(() => messages.id),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    providerMediaId: text("provider_media_id"),
    mime: text("mime"),
    declaredSha256: text("declared_sha256"),
    sha256: text("sha256"),
    sizeBytes: integer("size_bytes"),
    storagePath: text("storage_path"),
    status: text("status").notNull().default("menunggu"),
    errorCategory: text("error_category"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("media_message_unique").on(t.messageId),
    check("media_status", sql`${t.status} IN ('menunggu','tersimpan','gagal','tidak_tersedia')`),
    check("media_stored_has_path", sql`${t.status} <> 'tersimpan' OR (${t.storagePath} IS NOT NULL AND ${t.sha256} IS NOT NULL)`),
  ],
);

/** Daftar penerima uji — ditegakkan di server untuk SEMUA pengiriman (AGENTS.md §3.6). Nilai = identitas WhatsApp (digit). */
export const testRecipients = pgTable(
  "test_recipients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    label: text("label").notNull(),
    identityValue: text("identity_value").notNull(),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("test_recipients_identity_unique").on(t.identityValue), check("test_recipients_digits", sql`${t.identityValue} ~ '^[0-9]{7,16}$'`)],
);

// ───────────── Tahap 3: inbox, routing, status AI, otomatisasi ─────────────
/** Status belum dibaca PER PENGGUNA (D-16, ASUMSI). Jumlah = pesan `unread_eligible` yang diterima setelah `last_read_at`. */
export const conversationReads = pgTable(
  "conversation_reads",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    lastReadAt: ts("last_read_at").notNull().defaultNow(),
    /** Penanda "belum dibaca" manual PER PENGGUNA (ADR-0035): dihapus saat pengguna membuka percakapan (markRead). */
    markedUnread: boolean("marked_unread").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.userId, t.conversationId] })],
);

/** Percakapan yang disematkan PER PENGGUNA (ADR-0035): tampil paling atas di daftar inbox pengguna itu saja. Akses tetap lewat izin percakapan. */
export const conversationPins = pgTable(
  "conversation_pins",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    pinnedAt: ts("pinned_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.conversationId] })],
);

/**
 * Memori data pelanggan PER PERCAKAPAN (U19P-01, ADR-0036). Hanya nilai yang DIKETIK pelanggan dan lolos validasi kode (tampil di teks pelanggan); tidak pernah dari nomor,
 * profil WhatsApp, atau teks AI. Nilai terbaru yang tervalidasi menimpa. Ikut dikirim ke provider AI sebagai blok DATA (AGENTS §9; D-18). Dihapus bersama percakapannya.
 */
export const conversationCustomerFacts = pgTable(
  "conversation_customer_facts",
  {
    conversationId: uuid("conversation_id").primaryKey().references(() => conversations.id, { onDelete: "cascade" }),
    nama: text("nama"),
    kota: text("kota"),
    kualifikasi: text("kualifikasi"),
    /** Gerbang nama+kota (D-48): jumlah permintaan nama+kota yang SUDAH dikirim kode pada percakapan ini (0–2). Dinaikkan KODE dalam transaksi yang sama dengan pencatatan pesan permintaan. */
    gateRequests: smallint("gate_requests").notNull().default(0),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("conversation_customer_facts_gate_requests", sql`${t.gateRequests} BETWEEN 0 AND 2`),
    check("conversation_customer_facts_nama_len", sql`${t.nama} IS NULL OR length(${t.nama}) BETWEEN 1 AND 120`),
    check("conversation_customer_facts_kota_len", sql`${t.kota} IS NULL OR length(${t.kota}) BETWEEN 1 AND 60`),
    check("conversation_customer_facts_kualifikasi_len", sql`${t.kualifikasi} IS NULL OR length(${t.kualifikasi}) BETWEEN 1 AND 120`),
  ],
);

/** Akses tim tujuan pada percakapan yang DIALIHKAN — hanya percakapan itu, bukan seluruh channel (kontrak inti #1). */
export const conversationTeamAccess = pgTable(
  "conversation_team_access",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    teamId: uuid("team_id").notNull().references(() => teams.id),
    grantedBy: uuid("granted_by"),
    grantedAt: ts("granted_at").notNull().defaultNow(),
    revokedAt: ts("revoked_at"),
    revokedBy: uuid("revoked_by"),
  },
  (t) => [
    uniqueIndex("conversation_team_access_active").on(t.conversationId, t.teamId).where(sql`${t.revokedAt} IS NULL`),
    index("conversation_team_access_team_idx").on(t.teamId),
  ],
);

/** Catatan internal: tabel TERPISAH dari `messages` agar secara struktural tidak pernah masuk jalur kirim ke pelanggan. */
export const conversationNotes = pgTable(
  "conversation_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    authorId: uuid("author_id").notNull(),
    body: text("body").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("conversation_notes_conversation_idx").on(t.conversationId, t.createdAt), check("conversation_notes_body", sql`length(${t.body}) BETWEEN 1 AND 2000`)],
);

/** Balasan cepat: pustaka teks per channel/tim. `channel_id` NULL = semua channel; `team_id` NULL = semua tim. */
export const quickReplies = pgTable(
  "quick_replies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    channelId: uuid("channel_id").references(() => channels.id),
    teamId: uuid("team_id").references(() => teams.id),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("quick_replies_channel_idx").on(t.channelId), check("quick_replies_lengths", sql`length(${t.title}) BETWEEN 1 AND 80 AND length(${t.body}) BETWEEN 1 AND 1000`)],
);

/** Log perubahan status AI (append-only bagi aplikasi): versi, aktor, waktu, alasan, batas. */
export const conversationAiEvents = pgTable(
  "conversation_ai_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    fromStatus: text("from_status").notNull(),
    toStatus: text("to_status").notNull(),
    reason: text("reason"),
    version: integer("version").notNull(),
    actorId: uuid("actor_id"),
    actorLabel: text("actor_label"),
    boundaryAt: ts("boundary_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("conversation_ai_events_conv_idx").on(t.conversationId, t.version)],
);

/** Antrean job otomatisasi (Tahap 3: HANYA job SIMULASI `ai_sim`; AI nyata = Tahap 4, follow-up = Tahap 6). */
export const automationJobs = pgTable(
  "automation_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    triggerMessageId: uuid("trigger_message_id").notNull().references(() => messages.id),
    /** Versi status AI saat job dibuat; job dibatalkan bila versi berubah (pengambilalihan, dsb.). */
    aiVersion: integer("ai_version").notNull(),
    feature: text("feature").notNull().default("ai_reply"),
    payload: jsonb("payload").notNull().default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("menunggu"),
    statusReason: text("status_reason"),
    attempts: integer("attempts").notNull().default(0),
    runAfter: ts("run_after").notNull().defaultNow(),
    lockedUntil: ts("locked_until"),
    outboundMessageId: uuid("outbound_message_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("automation_jobs_trigger_unique").on(t.kind, t.triggerMessageId),
    index("automation_jobs_queue_idx").on(t.status, t.runAfter),
    index("automation_jobs_conversation_idx").on(t.conversationId),
    check("automation_jobs_kind", sql`${t.kind} IN ('ai_sim','ai_reply')`),
    check("automation_jobs_status", sql`${t.status} IN ('menunggu','diproses','dikirim','belum_pasti','selesai','dibatalkan','ditahan','gagal')`),
  ],
);

/** Outbox DURABLE (menutup T2-F15): event domain ditulis dalam transaksi yang sama dengan datanya; dikirim ke pelanggan (subscriber) sesudah commit, minimal-sekali. */
export const domainOutbox = pgTable(
  "domain_outbox",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    runAfter: ts("run_after").notNull().defaultNow(),
    lockedUntil: ts("locked_until"),
    lastError: text("last_error"),
    createdAt: ts("created_at").notNull().defaultNow(),
    deliveredAt: ts("delivered_at"),
  },
  (t) => [index("domain_outbox_queue_idx").on(t.status, t.runAfter), check("domain_outbox_status", sql`${t.status} IN ('pending','processing','delivered','failed')`), check("domain_outbox_kind", sql`${t.kind} IN ('customer_message')`)],
);

// ═════════════════════════ TAHAP 4 — AI agent, Kartu Program, knowledge (ADR-0010, ADR-0011) ═════════════════════════
// STRUKTUR SAJA (migrasi 0007–0008, expand-only): belum ada perilaku. Seluruh fitur di balik flag `ai_agents` (default mati). Pola umum:
//  • entitas + tabel `*_versions` (status draft → terbit → diganti): SATU draft dan SATU terbit per entitas (indeks parsial); versi terbit TIDAK BERUBAH
//    (trigger `te_version_guard`); riwayat versi = baris-barisnya.
//  • akses sumber = DUA arah: versi agent memilih sumber DAN sumber mengizinkan agent (kartu: `program_card_agents`; knowledge shared: `knowledge_source_agents`;
//    knowledge khusus agent: pemilik). Penyaringan sebelum model dikerjakan modul `ai-agents` (tahap berikutnya), bukan prompt.

// ───────────── Agent ─────────────
export const aiAgents = pgTable(
  "ai_agents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Nama TIDAK dikunci di kode ("Chelsea" hanyalah data) dan dapat diubah. */
    name: text("name").notNull(),
    status: text("status").notNull().default("aktif"),
    isSample: boolean("is_sample").notNull().default(false),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ai_agents_name_unique").on(sql`lower(${t.name})`),
    check("ai_agents_name_len", sql`length(btrim(${t.name})) BETWEEN 1 AND 80`),
    check("ai_agents_status", sql`${t.status} IN ('aktif','nonaktif')`),
  ],
);

/** Isi konfigurasi (peran, bahasa, gaya, sapaan, emoji, instruksi, aturan eskalasi per alasan → tim) ada di `config` (JSON; skema zod di modul `ai-agents`, tahap berikutnya). */
export const aiAgentVersions = pgTable(
  "ai_agent_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id").notNull().references(() => aiAgents.id),
    versionNo: integer("version_no").notNull(),
    status: text("status").notNull().default("draft"),
    config: jsonb("config").notNull().default(sql`'{}'::jsonb`),
    changeNote: text("change_note"),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    publishedBy: uuid("published_by"),
    publishedAt: ts("published_at"),
  },
  (t) => [
    uniqueIndex("ai_agent_versions_no_unique").on(t.agentId, t.versionNo),
    uniqueIndex("ai_agent_versions_one_draft").on(t.agentId).where(sql`${t.status} = 'draft'`),
    uniqueIndex("ai_agent_versions_one_published").on(t.agentId).where(sql`${t.status} = 'terbit'`),
    check("ai_agent_versions_no", sql`${t.versionNo} >= 1`),
    check("ai_agent_versions_status", sql`${t.status} IN ('draft','terbit','diganti')`),
    check("ai_agent_versions_published_meta", sql`(${t.status} = 'draft' AND ${t.publishedAt} IS NULL) OR (${t.status} <> 'draft' AND ${t.publishedAt} IS NOT NULL AND ${t.publishedBy} IS NOT NULL)`),
  ],
);

/** Penempatan agent di channel. Satu baris per penempatan (riwayat pergantian: siapa, kapan, agent lama/baru). SATU channel = SATU penempatan aktif (`ended_at IS NULL`). */
export const aiChannelAgents = pgTable(
  "ai_channel_agents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    agentId: uuid("agent_id").notNull().references(() => aiAgents.id),
    assignedBy: uuid("assigned_by"),
    assignedAt: ts("assigned_at").notNull().defaultNow(),
    endedBy: uuid("ended_by"),
    endedAt: ts("ended_at"),
  },
  (t) => [
    uniqueIndex("ai_channel_agents_one_active").on(t.channelId).where(sql`${t.endedAt} IS NULL`),
    index("ai_channel_agents_agent_idx").on(t.agentId),
    check("ai_channel_agents_end_order", sql`${t.endedAt} IS NULL OR ${t.endedAt} >= ${t.assignedAt}`),
  ],
);

// ───────────── Kartu Program (sumber TUNGGAL harga/jadwal/tautan) ─────────────
export const programCards = pgTable(
  "program_cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    status: text("status").notNull().default("draft"),
    isSample: boolean("is_sample").notNull().default(false),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("program_cards_code_unique").on(sql`lower(${t.code})`),
    check("program_cards_code_fmt", sql`${t.code} ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$'`),
    check("program_cards_status", sql`${t.status} IN ('draft','aktif','diarsipkan')`),
  ],
);

/**
 * Kolom boleh kosong pada draft; KELENGKAPAN diperiksa kode saat terbit, dan KELAYAKAN tautan diperiksa kode tepat sebelum kirim (bukan model, bukan DB).
 * DB hanya menjaga bentuk yang tak boleh pernah salah: URL pendaftaran hanya https; rentang tanggal; mode. `flyer` ditambahkan (expand-only) saat modul aset media dibangun.
 */
export const programCardVersions = pgTable(
  "program_card_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programCardId: uuid("program_card_id").notNull().references(() => programCards.id),
    versionNo: integer("version_no").notNull(),
    status: text("status").notNull().default("draft"),
    name: text("name"),
    category: text("category"),
    mode: text("mode"),
    location: text("location"),
    /** Tanggal KALENDER pada zona `timezone` kartu (tanpa jam); dipetakan sebagai teks "YYYY-MM-DD" agar tidak bergeser oleh zona proses. */
    scheduleStart: date("schedule_start", { mode: "string" }),
    scheduleEnd: date("schedule_end", { mode: "string" }),
    timezone: text("timezone").notNull().default("Asia/Jakarta"),
    registrationCloseAt: ts("registration_close_at"),
    priceText: text("price_text"),
    requirements: text("requirements"),
    registrationUrl: text("registration_url"),
    briefText: text("brief_text"),
    flowText: text("flow_text"),
    /**
     * Metadata dari kartu pemilik (migrasi 0010, expand-only; semua boleh NULL pada draft — kelengkapan diperiksa kode saat terbit):
     * jenis program (TERJADWAL / SESUAI_PERMINTAAN / JOB_B2B), aturan harga (LANGSUNG / GERBANG_SYARAT / TANPA_HARGA), versi + tanggal pada kartu sumber,
     * tanggal tinjau ulang, dan ISI kartu utuh sebagai sumber versi (versi terbit tidak berubah — trigger `te_version_guard`).
     */
    programType: text("program_type"),
    priceRule: text("price_rule"),
    sourceVersion: text("source_version"),
    sourceUpdatedOn: date("source_updated_on", { mode: "string" }),
    reviewDueOn: date("review_due_on", { mode: "string" }),
    sourceText: text("source_text"),
    sourceName: text("source_name"),
    changeNote: text("change_note"),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    publishedBy: uuid("published_by"),
    publishedAt: ts("published_at"),
  },
  (t) => [
    uniqueIndex("program_card_versions_no_unique").on(t.programCardId, t.versionNo),
    check("program_card_versions_type", sql`${t.programType} IS NULL OR ${t.programType} IN ('TERJADWAL','SESUAI_PERMINTAAN','JOB_B2B')`),
    check("program_card_versions_price_rule", sql`${t.priceRule} IS NULL OR ${t.priceRule} IN ('LANGSUNG','GERBANG_SYARAT','TANPA_HARGA')`),
    check("program_card_versions_source_len", sql`coalesce(length(${t.sourceVersion}),0) <= 60 AND coalesce(length(${t.sourceName}),0) <= 200 AND coalesce(length(${t.sourceText}),0) <= 300000`),
    uniqueIndex("program_card_versions_one_draft").on(t.programCardId).where(sql`${t.status} = 'draft'`),
    uniqueIndex("program_card_versions_one_published").on(t.programCardId).where(sql`${t.status} = 'terbit'`),
    check("program_card_versions_no", sql`${t.versionNo} >= 1`),
    check("program_card_versions_status", sql`${t.status} IN ('draft','terbit','diganti')`),
    check("program_card_versions_published_meta", sql`(${t.status} = 'draft' AND ${t.publishedAt} IS NULL) OR (${t.status} <> 'draft' AND ${t.publishedAt} IS NOT NULL AND ${t.publishedBy} IS NOT NULL)`),
    check("program_card_versions_mode", sql`${t.mode} IS NULL OR ${t.mode} IN ('online','offline')`),
    check("program_card_versions_dates", sql`${t.scheduleStart} IS NULL OR ${t.scheduleEnd} IS NULL OR ${t.scheduleEnd} >= ${t.scheduleStart}`),
    check("program_card_versions_url", sql`${t.registrationUrl} IS NULL OR (${t.registrationUrl} ~ '^https://[^[:space:]]+$' AND length(${t.registrationUrl}) <= 2000)`),
    check("program_card_versions_tz", sql`length(${t.timezone}) BETWEEN 3 AND 64`),
  ],
);

/** Agent yang BOLEH memakai kartu (sisi kartu dari akses dua arah). */
export const programCardAgents = pgTable(
  "program_card_agents",
  {
    programCardId: uuid("program_card_id").notNull().references(() => programCards.id),
    agentId: uuid("agent_id").notNull().references(() => aiAgents.id),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.programCardId, t.agentId] })],
);

/**
 * KODE yang dilayani sebuah kartu (migrasi 0010). Satu kartu bisa melayani beberapa KODE jadwal (kartu TOT → TOTL3–TOTL6); satu KODE hanya milik SATU kartu
 * (unik tanpa membedakan huruf besar/kecil), sehingga baris JADWAL AKTIF tidak pernah ambigu kartunya. Pencocokan baris jadwal tetap PERSIS per KODE.
 */
export const programCardCodes = pgTable(
  "program_card_codes",
  {
    programCardId: uuid("program_card_id").notNull().references(() => programCards.id),
    kode: text("kode").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.programCardId, t.kode] }),
    uniqueIndex("program_card_codes_kode_unique").on(sql`lower(${t.kode})`),
    check("program_card_codes_fmt", sql`${t.kode} ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$'`),
  ],
);

// ───────────── JADWAL AKTIF per batch (D-25; temuan G4-A01, J8-05) ─────────────
/**
 * SATU-SATUNYA sumber tanggal pelatihan, tanggal uji, cut-off, harga, DP, dan tautan pendaftaran (D-25): tabel mengalahkan kartu.
 * Kolom mengikuti `docs/tahap-4/data-j0-08/template-jadwal-aktif.csv` (kontrak dari pemilik). Satu baris = satu kombinasi
 * KODE × Kode batch × Skema × Kota (CHEF: beberapa kota × skema per batch; TOT: satu KODE per jenjang).
 *  • `kode` = KODE program PADA JADWAL (mis. TOTL3), BUKAN selalu kode kartu (satu kartu TOT melayani TOTL3–TOTL6). Pencocokan harus persis (HACCP ≠ PHACCP).
 *  • Sel tulisan pemilik (tanggal diklat, durasi, investasi, DP, kuota, dll.) disimpan APA ADANYA sebagai teks: penjaga keluaran (C01/C02) mencocokkan teks persis;
 *    kode tidak menebak/memformat ulang. Sel `[ISI]`, kosong, atau "-" disimpan sebagai NULL (tidak pernah sebagai nilai).
 *  • Status efektif TIDAK disimpan: dihitung kode (`statusEfektif`) dari `manual_status` + `cutoff_at` + waktu sekarang (D-25/D-27). `manual_status` hanya menutup lebih awal.
 *  • `publish_status`: hanya baris `terbit` yang boleh dipakai AI; unggahan masuk sebagai `draft`. `is_sample` = baris CONTOH (tidak pernah ditawarkan di production).
 *  • `flyer_ref` hanya referensi teks; pengiriman media flyer BELUM dibuat. `internal_note` TIDAK PERNAH dikirim ke model.
 */
export const programBatches = pgTable(
  "program_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kode: text("kode").notNull(),
    batchCode: text("batch_code").notNull().default(""),
    program: text("program").notNull().default(""),
    skema: text("skema").notNull().default(""),
    kota: text("kota").notNull().default(""),
    manualStatus: text("manual_status").notNull(),
    /** Cut-off pendaftaran sebagai instan mutlak (diinput WIB = UTC+7, tanpa DST). NULL = belum diisi ⇒ tidak pernah terbuka. */
    cutoffAt: ts("cutoff_at"),
    trainingDates: text("training_dates"),
    durationText: text("duration_text"),
    examDate: text("exam_date"),
    examLocation: text("exam_location"),
    method: text("method"),
    priceText: text("price_text"),
    dpText: text("dp_text"),
    quotaText: text("quota_text"),
    registrationUrl: text("registration_url"),
    flyerRef: text("flyer_ref"),
    internalNote: text("internal_note"),
    publishStatus: text("publish_status").notNull().default("draft"),
    publishedBy: uuid("published_by"),
    publishedAt: ts("published_at"),
    isSample: boolean("is_sample").notNull().default(false),
    /** Versi baris (konkurensi optimistis); setiap UPDATE wajib menaikkan tepat 1 (pemicu `te_batch_guard`). */
    version: integer("version").notNull().default(1),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("program_batches_key_unique").on(sql`lower(${t.kode})`, sql`lower(${t.batchCode})`, sql`lower(${t.skema})`, sql`lower(${t.kota})`),
    index("program_batches_kode_idx").on(sql`lower(${t.kode})`),
    check("program_batches_kode_fmt", sql`${t.kode} ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$'`),
    check("program_batches_text_len", sql`length(${t.batchCode}) <= 80 AND length(${t.program}) <= 200 AND length(${t.skema}) <= 120 AND length(${t.kota}) <= 80`),
    check("program_batches_manual_status", sql`${t.manualStatus} IN ('buka','tutup','penuh','belum_ada_jadwal')`),
    check("program_batches_publish_status", sql`${t.publishStatus} IN ('draft','terbit','diarsipkan')`),
    check("program_batches_published_meta", sql`(${t.publishStatus} = 'draft' AND ${t.publishedAt} IS NULL) OR (${t.publishStatus} <> 'draft' AND ${t.publishedAt} IS NOT NULL AND ${t.publishedBy} IS NOT NULL)`),
    check("program_batches_version", sql`${t.version} >= 1`),
    check("program_batches_url", sql`${t.registrationUrl} IS NULL OR (${t.registrationUrl} ~ '^https://[^[:space:]]+$' AND length(${t.registrationUrl}) <= 2000 AND ${t.registrationUrl} !~ '^https://[^/?#]*[@]' AND ${t.registrationUrl} !~ '^https://[^/?#]+/?$')`),
    check("program_batches_cells_len", sql`coalesce(length(${t.trainingDates}),0) <= 300 AND coalesce(length(${t.durationText}),0) <= 300 AND coalesce(length(${t.examDate}),0) <= 300 AND coalesce(length(${t.examLocation}),0) <= 300 AND coalesce(length(${t.method}),0) <= 300 AND coalesce(length(${t.priceText}),0) <= 300 AND coalesce(length(${t.dpText}),0) <= 300 AND coalesce(length(${t.quotaText}),0) <= 100 AND coalesce(length(${t.flyerRef}),0) <= 300 AND coalesce(length(${t.internalNote}),0) <= 1000`),
  ],
);

// ───────────── Knowledge (tidak terstruktur) ─────────────
export const knowledgeSources = pgTable(
  "knowledge_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    /** `shared` TIDAK otomatis berlaku untuk semua agent (lihat `knowledge_source_agents`); `agent` = milik satu agent. */
    scope: text("scope").notNull(),
    ownerAgentId: uuid("owner_agent_id").references(() => aiAgents.id),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("draft"),
    isSample: boolean("is_sample").notNull().default(false),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("knowledge_sources_owner_idx").on(t.ownerAgentId),
    check("knowledge_sources_title_len", sql`length(btrim(${t.title})) BETWEEN 1 AND 160`),
    check("knowledge_sources_scope", sql`${t.scope} IN ('shared','agent')`),
    check("knowledge_sources_owner_rule", sql`(${t.scope} = 'agent' AND ${t.ownerAgentId} IS NOT NULL) OR (${t.scope} = 'shared' AND ${t.ownerAgentId} IS NULL)`),
    check("knowledge_sources_kind", sql`${t.kind} IN ('teks','txt','pdf','docx')`),
    check("knowledge_sources_status", sql`${t.status} IN ('draft','diproses','siap_ditinjau','aktif','gagal','diarsipkan')`),
  ],
);

/** Kolom pencarian `content_tsv` (tsvector, config `indonesian`, GIN) ditambahkan oleh migrasi kustom 0008 — tidak dipetakan ORM. */
export const knowledgeSourceVersions = pgTable(
  "knowledge_source_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id").notNull().references(() => knowledgeSources.id),
    versionNo: integer("version_no").notNull(),
    status: text("status").notNull().default("draft"),
    contentText: text("content_text"),
    contentSha256: text("content_sha256"),
    byteSize: integer("byte_size"),
    /** Kategori galat pemrosesan (tanpa isi dokumen/rahasia). */
    errorCategory: text("error_category"),
    changeNote: text("change_note"),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    publishedBy: uuid("published_by"),
    publishedAt: ts("published_at"),
  },
  (t) => [
    uniqueIndex("knowledge_source_versions_no_unique").on(t.sourceId, t.versionNo),
    uniqueIndex("knowledge_source_versions_one_draft").on(t.sourceId).where(sql`${t.status} = 'draft'`),
    uniqueIndex("knowledge_source_versions_one_published").on(t.sourceId).where(sql`${t.status} = 'terbit'`),
    check("knowledge_source_versions_no", sql`${t.versionNo} >= 1`),
    check("knowledge_source_versions_status", sql`${t.status} IN ('draft','terbit','diganti')`),
    check("knowledge_source_versions_published_meta", sql`(${t.status} = 'draft' AND ${t.publishedAt} IS NULL) OR (${t.status} <> 'draft' AND ${t.publishedAt} IS NOT NULL AND ${t.publishedBy} IS NOT NULL)`),
    check("knowledge_source_versions_sha", sql`${t.contentSha256} IS NULL OR ${t.contentSha256} ~ '^[0-9a-f]{64}$'`),
    check("knowledge_source_versions_size", sql`${t.byteSize} IS NULL OR ${t.byteSize} >= 0`),
  ],
);

/** Agent yang diizinkan memakai knowledge `shared` (sisi sumber dari akses dua arah). */
export const knowledgeSourceAgents = pgTable(
  "knowledge_source_agents",
  {
    sourceId: uuid("source_id").notNull().references(() => knowledgeSources.id),
    agentId: uuid("agent_id").notNull().references(() => aiAgents.id),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.agentId] })],
);

/** Sumber yang DIPILIH sebuah versi agent (sisi agent dari akses dua arah). Hanya boleh berubah selama versi masih draft (trigger `te_agent_sources_guard`). */
export const aiAgentVersionSources = pgTable(
  "ai_agent_version_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    versionId: uuid("version_id").notNull().references(() => aiAgentVersions.id),
    programCardId: uuid("program_card_id").references(() => programCards.id),
    knowledgeSourceId: uuid("knowledge_source_id").references(() => knowledgeSources.id),
  },
  (t) => [
    uniqueIndex("ai_agent_version_sources_card_unique").on(t.versionId, t.programCardId).where(sql`${t.programCardId} IS NOT NULL`),
    uniqueIndex("ai_agent_version_sources_knowledge_unique").on(t.versionId, t.knowledgeSourceId).where(sql`${t.knowledgeSourceId} IS NOT NULL`),
    check("ai_agent_version_sources_one", sql`(${t.programCardId} IS NOT NULL AND ${t.knowledgeSourceId} IS NULL) OR (${t.programCardId} IS NULL AND ${t.knowledgeSourceId} IS NOT NULL)`),
  ],
);

// ───────────── Pemakaian AI (Tahap 4 butir 7; ADR-0018) ─────────────
/**
 * Satu baris per panggilan model. Dibuat `berjalan` SEBELUM panggilan (gagal mencatat ⇒ tidak ada panggilan) lalu diselesaikan SEKALI menjadi `ok`/`gagal`
 * (trigger `te_ai_run_guard` menolak perubahan lain dan semua DELETE). Baris yang tersisa `berjalan` = hasil/biaya BELUM DIKETAHUI (proses mati di tengah) dan
 * harus dihitung konservatif oleh penjaga biaya (butir 8). TIDAK menyimpan isi prompt maupun jawaban — hanya jumlah karakter.
 * `cost_usd` NULL = BELUM DIKETAHUI (penyedia tidak memberi data biaya), bukan nol.
 */
export const aiRuns = pgTable(
  "ai_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt: ts("created_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
    purpose: text("purpose").notNull(),
    environment: text("environment").notNull(),
    provider: text("provider").notNull(),
    requestedModel: text("requested_model").notNull(),
    /** Model yang BENAR-BENAR menjawab menurut penyedia (dapat berbeda dari yang diminta). NULL bila penyedia tidak melaporkannya. */
    servedModel: text("served_model"),
    /** Penyedia upstream yang benar-benar menjawab, bila dilaporkan. */
    servedProvider: text("served_provider"),
    agentId: uuid("agent_id").references(() => aiAgents.id),
    /** Versi konfigurasi agent yang dipakai. */
    agentVersionId: uuid("agent_version_id").references(() => aiAgentVersions.id),
    /** Versi sumber yang masuk konteks: `[{tipe:"kartu"|"knowledge", id, versionNo}]`. */
    sourceVersions: jsonb("source_versions").notNull().default(sql`'[]'::jsonb`),
    status: text("status").notNull().default("berjalan"),
    errorCategory: text("error_category"),
    httpStatus: integer("http_status"),
    promptTokens: integer("prompt_tokens"),
    completionTokens: integer("completion_tokens"),
    totalTokens: integer("total_tokens"),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6 }),
    latencyMs: integer("latency_ms"),
    requestRef: text("request_ref"),
    promptChars: integer("prompt_chars").notNull().default(0),
    responseChars: integer("response_chars"),
    createdBy: uuid("created_by"),
    /** Minimisasi data (butir 9): HITUNGAN saja, tanpa isi — `{telepon, email, alamat, identitas, turnDipangkas}`. Tidak pernah berubah setelah dicatat. */
    redactions: jsonb("redactions").notNull().default(sql`'{}'::jsonb`),
  },
  (t) => [
    index("ai_runs_created_idx").on(t.createdAt),
    index("ai_runs_env_created_idx").on(t.environment, t.createdAt),
    index("ai_runs_running_idx").on(t.createdAt).where(sql`${t.status} = 'berjalan'`),
    check("ai_runs_purpose", sql`${t.purpose} IN ('jawab','simulasi','set_uji','probe')`),
    check("ai_runs_environment", sql`${t.environment} IN ('development','test','staging','production')`),
    check("ai_runs_provider", sql`${t.provider} IN ('openrouter','mock')`),
    check("ai_runs_model_len", sql`length(${t.requestedModel}) BETWEEN 1 AND 160`),
    check("ai_runs_status", sql`${t.status} IN ('berjalan','ok','gagal')`),
    check("ai_runs_error_category", sql`${t.errorCategory} IS NULL OR ${t.errorCategory} IN ('konfigurasi','pencatatan','autentikasi','kredit_habis','rate_limit','timeout','jaringan','server','permintaan_ditolak','respons_tidak_valid','tanpa_isi','anggaran','galat_internal')`),
    check("ai_runs_status_consistency", sql`(${t.status} = 'berjalan' AND ${t.finishedAt} IS NULL AND ${t.errorCategory} IS NULL) OR (${t.status} = 'ok' AND ${t.finishedAt} IS NOT NULL AND ${t.errorCategory} IS NULL) OR (${t.status} = 'gagal' AND ${t.finishedAt} IS NOT NULL AND ${t.errorCategory} IS NOT NULL)`),
    check("ai_runs_numbers", sql`coalesce(${t.promptTokens},0) >= 0 AND coalesce(${t.completionTokens},0) >= 0 AND coalesce(${t.totalTokens},0) >= 0 AND coalesce(${t.costUsd},0) >= 0 AND coalesce(${t.latencyMs},0) >= 0 AND ${t.promptChars} >= 0 AND coalesce(${t.responseChars},0) >= 0`),
    check("ai_runs_ref_len", sql`${t.requestRef} IS NULL OR length(${t.requestRef}) <= 200`),
  ],
);

// ───────────── Penjaga biaya AI (Tahap 4 butir 8; ADR-0019) ─────────────
/**
 * Catatan "batas biaya tercapai". SATU baris terbuka per lingkungan (indeks unik parsial) = AI diblokir sampai Super Admin menyelesaikannya.
 * Tidak pernah selesai sendiri; tidak dapat dihapus (TE031). Hanya kolom ack/resolve yang boleh diisi, sekali.
 */
export const aiBudgetTrips = pgTable(
  "ai_budget_trips",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt: ts("created_at").notNull().defaultNow(),
    environment: text("environment").notNull(),
    reason: text("reason").notNull(),
    spentUsd: numeric("spent_usd", { precision: 12, scale: 6 }).notNull(),
    limitUsd: numeric("limit_usd", { precision: 12, scale: 2 }).notNull(),
    /** Panggilan yang biayanya belum diketahui (dihitung dengan perkiraan konservatif). */
    unknownRuns: integer("unknown_runs").notNull().default(0),
    /** Percakapan berjalan yang dieskalasi saat batas tercapai. */
    escalatedConversations: integer("escalated_conversations").notNull().default(0),
    acknowledgedAt: ts("acknowledged_at"),
    acknowledgedBy: uuid("acknowledged_by"),
    resolvedAt: ts("resolved_at"),
    resolvedBy: uuid("resolved_by"),
    resolveNote: text("resolve_note"),
  },
  (t) => [
    uniqueIndex("ai_budget_trips_open_idx").on(t.environment).where(sql`${t.resolvedAt} IS NULL`),
    index("ai_budget_trips_created_idx").on(t.createdAt),
    check("ai_budget_trips_environment", sql`${t.environment} IN ('development','test','staging','production')`),
    check("ai_budget_trips_reason", sql`${t.reason} IN ('batas_bulanan','kredit_provider_habis')`),
    check("ai_budget_trips_numbers", sql`${t.spentUsd} >= 0 AND ${t.limitUsd} > 0 AND ${t.unknownRuns} >= 0 AND ${t.escalatedConversations} >= 0`),
    check("ai_budget_trips_resolve_consistency", sql`(${t.resolvedAt} IS NULL AND ${t.resolvedBy} IS NULL AND ${t.resolveNote} IS NULL) OR (${t.resolvedAt} IS NOT NULL AND ${t.resolvedBy} IS NOT NULL AND length(btrim(coalesce(${t.resolveNote}, ''))) > 0)`),
  ],
);

// ───────────── Eskalasi AI terstruktur (Tahap 4 butir 12; ADR-0024) ─────────────
/**
 * Satu baris per eskalasi yang DICATAT aplikasi (kind `eskalasi`) atau per pelanggan diam 24 jam (kind `tidak_ada_respon`, D-31; tanpa pesan).
 * `summary` = ringkasan format Agent Spec (J8-08). Pesan pengantar (D-15/D-30) hanya dikirim setelah baris ini tercatat dan `routed` = true;
 * `intro_status` berpindah `belum → diproses` secara atomik sehingga pemicu ganda menghasilkan paling banyak SATU pesan.
 */
export const aiEscalations = pgTable(
  "ai_escalations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    kind: text("kind").notNull().default("eskalasi"),
    reason: text("reason").notNull(),
    /** Job `ai_reply` pemicu (unik): pemicu ganda dari job yang sama tidak membuat baris kedua. */
    jobId: uuid("job_id").references(() => automationJobs.id),
    /** Pesan pelanggan/AI pemicu untuk kind `tidak_ada_respon` (unik per kind): sapuan berulang tidak menggandakan. */
    triggerMessageId: uuid("trigger_message_id").references(() => messages.id),
    teamId: uuid("team_id").references(() => teams.id),
    routed: boolean("routed").notNull().default(false),
    failureReason: text("failure_reason"),
    summary: jsonb("summary").notNull(),
    aiVersionAfter: integer("ai_version_after"),
    introStatus: text("intro_status").notNull().default("belum"),
    introSkipReason: text("intro_skip_reason"),
    introMessageId: uuid("intro_message_id").references(() => messages.id),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ai_escalations_job_idx").on(t.jobId).where(sql`${t.jobId} IS NOT NULL`),
    uniqueIndex("ai_escalations_trigger_idx").on(t.kind, t.triggerMessageId).where(sql`${t.triggerMessageId} IS NOT NULL`),
    index("ai_escalations_conversation_idx").on(t.conversationId, t.createdAt),
    index("ai_escalations_failed_idx").on(t.createdAt).where(sql`${t.routed} = false AND ${t.kind} = 'eskalasi'`),
    check("ai_escalations_kind", sql`${t.kind} IN ('eskalasi','tidak_ada_respon')`),
    check("ai_escalations_reason", sql`${t.reason} IN ('default','tanya_identitas','batas_balasan_ai','minta_manusia','keluhan','di_luar_knowledge','bantuan_pendaftaran','komersial','waitlist','lead_b2b','haccp_akhir','lampiran','tidak_ada_respon')`),
    check("ai_escalations_intro_status", sql`${t.introStatus} IN ('belum','diproses','terkirim','gagal','belum_pasti','dilewati')`),
    check("ai_escalations_silent_no_message", sql`${t.kind} = 'eskalasi' OR (${t.introStatus} = 'dilewati' AND ${t.introMessageId} IS NULL)`),
    check("ai_escalations_failed_no_message", sql`${t.routed} OR ${t.introMessageId} IS NULL`),
  ],
);

// ───────────── Notifikasi eskalasi ke tim (Tahap 4; D-42; ADR-0025) ─────────────
/** Nomor WhatsApp staf penerima notifikasi eskalasi, per tim. Data pribadi staf: hanya tampil tersamar; hanya `team.manage` yang dapat mengubah. */
export const teamNotifyContacts = pgTable(
  "team_notify_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id").notNull().references(() => teams.id),
    label: text("label").notNull(),
    identityValue: text("identity_value").notNull(),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("team_notify_contacts_unique").on(t.teamId, t.identityValue),
    index("team_notify_contacts_team_idx").on(t.teamId),
    check("team_notify_contacts_digits", sql`${t.identityValue} ~ '^[0-9]{7,16}$'`),
    check("team_notify_contacts_label", sql`length(btrim(${t.label})) BETWEEN 1 AND 80`),
  ],
);

/**
 * Satu baris per (eskalasi × penerima). `contact_id` NULL = peringatan tingkat eskalasi (notifikasi wajib tetapi tidak dapat dikirim: belum dikonfigurasi / tanpa penerima).
 * `status` berpindah `belum → diproses` secara atomik (satu pengirim); tidak ada percobaan ulang buta. Isi pesan TIDAK disimpan (hanya kategori hasil dan ID provider).
 */
export const aiEscalationNotifications = pgTable(
  "ai_escalation_notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    escalationId: uuid("escalation_id").notNull().references(() => aiEscalations.id),
    contactId: uuid("contact_id").references(() => teamNotifyContacts.id),
    status: text("status").notNull().default("belum"),
    skipReason: text("skip_reason"),
    providerMessageId: text("provider_message_id"),
    errorCategory: text("error_category"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ai_escalation_notifications_contact_idx").on(t.escalationId, t.contactId).where(sql`${t.contactId} IS NOT NULL`),
    uniqueIndex("ai_escalation_notifications_warning_idx").on(t.escalationId).where(sql`${t.contactId} IS NULL`),
    index("ai_escalation_notifications_status_idx").on(t.status, t.createdAt),
    check("ai_escalation_notifications_status", sql`${t.status} IN ('belum','diproses','terkirim','gagal','belum_pasti','dilewati')`),
    check("ai_escalation_notifications_warning_shape", sql`${t.contactId} IS NOT NULL OR (${t.status} = 'dilewati' AND ${t.skipReason} IS NOT NULL)`),
  ],
);

// ═════════════════════════ TAHAP 5 — Label, aturan label otomatis, pipeline (ADR-0012, ADR-0013) ═════════════════════════
// Migrasi 0020 (tabel) + 0021 (penjaga integritas di database). Seluruh fitur di balik flag `labels_pipelines` (default mati).
// Label adalah data INTERNAL TE One: tidak tersinkron ke WhatsApp Business App maupun Halo AI.

/** Definisi label (global). Tidak pernah dihapus — diarsipkan — agar riwayat tetap terjaga. Nama unik tanpa membedakan huruf besar/kecil dan tanpa spasi ganda/tepi. */
export const labels = pgTable(
  "labels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    color: text("color").notNull().default("#64748b"),
    description: text("description"),
    status: text("status").notNull().default("aktif"),
    isSample: boolean("is_sample").notNull().default(false),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("labels_name_unique").on(sql`lower(${t.name})`),
    check("labels_name_len", sql`length(${t.name}) BETWEEN 1 AND 60 AND ${t.name} = btrim(${t.name}) AND ${t.name} !~ '[[:space:]]{2,}' AND ${t.name} !~ '[[:cntrl:]]'`),
    check("labels_color", sql`${t.color} ~ '^#[0-9a-fA-F]{6}$'`),
    check("labels_description_len", sql`${t.description} IS NULL OR length(${t.description}) <= 200`),
    check("labels_status", sql`${t.status} IN ('aktif','arsip')`),
  ],
);

/** Label pada PERCAKAPAN (per channel; tidak menyebar ke percakapan kontak yang sama di channel lain). Satu baris per pasangan → label tidak pernah ganda. Riwayat lengkap ada di `conversation_label_events`. */
export const conversationLabels = pgTable(
  "conversation_labels",
  {
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    labelId: uuid("label_id").notNull().references(() => labels.id),
    /** Disalin dari percakapan dan DITEGAKKAN trigger (TE015): label tidak mungkin tercatat pada channel yang salah. */
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    state: text("state").notNull().default("aktif"),
    /** Asal penerapan TERAKHIR. */
    origin: text("origin").notNull(),
    appliedBy: uuid("applied_by"),
    appliedAt: ts("applied_at").notNull().defaultNow(),
    ruleId: uuid("rule_id").references(() => labelRules.id),
    ruleVersion: integer("rule_version"),
    triggerMessageId: uuid("trigger_message_id").references(() => messages.id),
    removedBy: uuid("removed_by"),
    removedAt: ts("removed_at"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.labelId] }),
    index("conversation_labels_label_idx").on(t.labelId, t.state),
    index("conversation_labels_channel_idx").on(t.channelId, t.state),
    check("conversation_labels_state", sql`${t.state} IN ('aktif','dihapus')`),
    check("conversation_labels_origin", sql`${t.origin} IN ('manual','otomatis')`),
    check("conversation_labels_removed_meta", sql`(${t.state} = 'aktif' AND ${t.removedAt} IS NULL) OR (${t.state} = 'dihapus' AND ${t.removedAt} IS NOT NULL)`),
    check("conversation_labels_auto_has_rule", sql`${t.origin} = 'manual' OR ${t.ruleId} IS NOT NULL`),
  ],
);

/** Riwayat label per percakapan (APPEND-ONLY, ditegakkan trigger): label, percakapan, channel, aksi, pengguna, waktu, asal. */
export const conversationLabelEvents = pgTable(
  "conversation_label_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    labelId: uuid("label_id").notNull().references(() => labels.id),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    action: text("action").notNull(),
    origin: text("origin").notNull(),
    actorId: uuid("actor_id"),
    actorLabel: text("actor_label"),
    ruleId: uuid("rule_id").references(() => labelRules.id),
    ruleVersion: integer("rule_version"),
    triggerMessageId: uuid("trigger_message_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("conversation_label_events_conv_idx").on(t.conversationId, t.createdAt),
    index("conversation_label_events_label_idx").on(t.labelId),
    check("conversation_label_events_action", sql`${t.action} IN ('tambah','hapus')`),
    check("conversation_label_events_origin", sql`${t.origin} IN ('manual','otomatis')`),
  ],
);

/** Aturan label otomatis berbasis KATA/FRASA (literal; tidak memahami maksud/penyangkalan). Setiap perubahan = versi baru (riwayat di `label_rule_versions`). Kondisi berbasis AI: belum dibuat. */
export const labelRules = pgTable(
  "label_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    labelId: uuid("label_id").notNull().references(() => labels.id),
    /** NULL = semua channel (pengelolaannya memerlukan cakupan semua channel). */
    channelId: uuid("channel_id").references(() => channels.id),
    /** Opsional: hanya berlaku bila agent yang MENEMPATI channel saat ini sama (diperiksa ulang sebelum label diterapkan). */
    agentId: uuid("agent_id").references(() => aiAgents.id),
    phrases: text("phrases").array().notNull(),
    matchMode: text("match_mode").notNull().default("any"),
    /** D-17 (ASUMSI, default mati): aturan berjalan walau AI Off pada chat itu. */
    runWhenAiOff: boolean("run_when_ai_off").notNull().default(false),
    status: text("status").notNull().default("nonaktif"),
    /** Waktu aktivasi TERAKHIR: hanya pesan pelanggan yang diterima SETELAH ini yang dievaluasi (tanpa backfill). */
    activatedAt: ts("activated_at"),
    version: integer("version").notNull().default(1),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("label_rules_name_unique").on(sql`lower(${t.name})`),
    index("label_rules_label_idx").on(t.labelId),
    index("label_rules_active_idx").on(t.status, t.channelId),
    check("label_rules_name_len", sql`length(${t.name}) BETWEEN 1 AND 80 AND ${t.name} = btrim(${t.name}) AND ${t.name} !~ '[[:space:]]{2,}' AND ${t.name} !~ '[[:cntrl:]]'`),
    check("label_rules_phrases", sql`cardinality(${t.phrases}) BETWEEN 1 AND 20`),
    check("label_rules_mode", sql`${t.matchMode} IN ('any','all')`),
    check("label_rules_status", sql`${t.status} IN ('aktif','nonaktif')`),
    check("label_rules_active_meta", sql`${t.status} = 'nonaktif' OR ${t.activatedAt} IS NOT NULL`),
    check("label_rules_version", sql`${t.version} >= 1`),
  ],
);

/** Riwayat versi aturan (APPEND-ONLY): snapshot lengkap + aksi + pelaku. Penerapan otomatis mencatat versi aturan yang dipakai. */
export const labelRuleVersions = pgTable(
  "label_rule_versions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    ruleId: uuid("rule_id").notNull().references(() => labelRules.id),
    version: integer("version").notNull(),
    action: text("action").notNull(),
    snapshot: jsonb("snapshot").notNull(),
    actorId: uuid("actor_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("label_rule_versions_unique").on(t.ruleId, t.version), check("label_rule_versions_action", sql`${t.action} IN ('dibuat','diubah','diaktifkan','dinonaktifkan')`)],
);

/**
 * Hasil pemrosesan label otomatis PER PESAN pelanggan (idempoten: UNIQUE(message_id) → webhook/event ganda tidak memproses ulang).
 * Pemrosesan label TIDAK PERNAH mengirim pesan, mengubah status AI, atau membuat job/follow-up (ADR-0013).
 */
export const labelAutoRuns = pgTable(
  "label_auto_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: uuid("message_id").notNull().references(() => messages.id),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    status: text("status").notNull().default("menunggu"),
    reason: text("reason"),
    /** Per aturan yang dipertimbangkan: { ruleId, version, labelId, result, reason }. Tanpa isi pesan. */
    outcome: jsonb("outcome").notNull().default(sql`'[]'::jsonb`),
    attempts: integer("attempts").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    processedAt: ts("processed_at"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("label_auto_runs_message_unique").on(t.messageId),
    index("label_auto_runs_status_idx").on(t.status, t.createdAt),
    index("label_auto_runs_conversation_idx").on(t.conversationId),
    check("label_auto_runs_status", sql`${t.status} IN ('menunggu','diterapkan','tidak_cocok','perlu_ditinjau','dilewati_ai_off','gagal')`),
  ],
);

// ───────────── Pipeline ─────────────
/** Beberapa pipeline (D-11, ASUMSI). `kind = 'komplain'` mengaktifkan kolom Kategori keluhan (D-23, ASUMSI). Diarsipkan, tidak dihapus. */
export const pipelines = pgTable(
  "pipelines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("umum"),
    status: text("status").notNull().default("aktif"),
    position: integer("position").notNull().default(0),
    /** Berasal dari tiga pipeline default D-11 (ASUMSI) — dapat diubah/diarsipkan. */
    isDefault: boolean("is_default").notNull().default(false),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("pipelines_name_unique").on(sql`lower(${t.name})`),
    check("pipelines_name_len", sql`length(${t.name}) BETWEEN 1 AND 80 AND ${t.name} = btrim(${t.name}) AND ${t.name} !~ '[[:space:]]{2,}' AND ${t.name} !~ '[[:cntrl:]]'`),
    check("pipelines_kind", sql`${t.kind} IN ('umum','komplain')`),
    check("pipelines_status", sql`${t.status} IN ('aktif','arsip')`),
  ],
);

/** Status pipeline dengan KATEGORI Terbuka / Menang / Gagal. Tidak dihapus — diarsipkan. */
export const pipelineStatuses = pgTable(
  "pipeline_statuses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pipelineId: uuid("pipeline_id").notNull().references(() => pipelines.id),
    name: text("name").notNull(),
    category: text("category").notNull(),
    position: integer("position").notNull().default(0),
    status: text("status").notNull().default("aktif"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("pipeline_statuses_name_unique").on(t.pipelineId, sql`lower(${t.name})`),
    index("pipeline_statuses_pipeline_idx").on(t.pipelineId, t.position),
    check("pipeline_statuses_name_len", sql`length(${t.name}) BETWEEN 1 AND 60 AND ${t.name} = btrim(${t.name}) AND ${t.name} !~ '[[:space:]]{2,}' AND ${t.name} !~ '[[:cntrl:]]'`),
    check("pipeline_statuses_category", sql`${t.category} IN ('terbuka','menang','gagal')`),
    check("pipeline_statuses_status", sql`${t.status} IN ('aktif','arsip')`),
  ],
);

/** Daftar pilihan yang dapat diatur per pipeline: alasan gagal (wajib saat status Gagal) dan kategori keluhan (khusus pipeline komplain; D-23 ASUMSI). */
export const pipelineOptions = pgTable(
  "pipeline_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pipelineId: uuid("pipeline_id").notNull().references(() => pipelines.id),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    status: text("status").notNull().default("aktif"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("pipeline_options_name_unique").on(t.pipelineId, t.kind, sql`lower(${t.name})`),
    check("pipeline_options_kind", sql`${t.kind} IN ('alasan_gagal','kategori_keluhan')`),
    check("pipeline_options_name_len", sql`length(${t.name}) BETWEEN 1 AND 80 AND ${t.name} = btrim(${t.name}) AND ${t.name} !~ '[[:space:]]{2,}' AND ${t.name} !~ '[[:cntrl:]]'`),
    check("pipeline_options_status", sql`${t.status} IN ('aktif','arsip')`),
  ],
);

/**
 * Data pipeline. Relasi ke chat = ID percakapan (bukan salinan nama pelanggan). `version` = deteksi pembaruan bersamaan (optimistic concurrency).
 * `closed_at`/`status_changed_at` dihitung TRIGGER dari kategori status (konsisten di database). Tenggat: `due_date` (+ `due_time` opsional, waktu dinding Asia/Jakarta) — tanggal tanpa waktu tidak berubah makna.
 */
export const pipelineItems = pgTable(
  "pipeline_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pipelineId: uuid("pipeline_id").notNull().references(() => pipelines.id),
    statusId: uuid("status_id").notNull().references(() => pipelineStatuses.id),
    title: text("title").notNull(),
    description: text("description"),
    priority: text("priority").notNull().default("tidak_ada"),
    dueDate: date("due_date", { mode: "string" }),
    dueTime: time("due_time"),
    assigneeId: uuid("assignee_id").references(() => users.id),
    conversationId: uuid("conversation_id").references(() => conversations.id),
    /** Disalin dari percakapan (TE016 menegakkan kesamaannya); NULL untuk data tanpa chat. Dasar izin per channel. */
    channelId: uuid("channel_id").references(() => channels.id),
    valueIdr: bigint("value_idr", { mode: "number" }),
    failReasonId: uuid("fail_reason_id").references(() => pipelineOptions.id),
    complaintCategoryId: uuid("complaint_category_id").references(() => pipelineOptions.id),
    version: integer("version").notNull().default(1),
    statusChangedAt: ts("status_changed_at").notNull().defaultNow(),
    closedAt: ts("closed_at"),
    archivedAt: ts("archived_at"),
    archivedBy: uuid("archived_by"),
    createdBy: uuid("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("pipeline_items_list_idx").on(t.pipelineId, t.statusId),
    index("pipeline_items_channel_idx").on(t.channelId),
    index("pipeline_items_conversation_idx").on(t.conversationId),
    index("pipeline_items_assignee_idx").on(t.assigneeId),
    index("pipeline_items_due_idx").on(t.dueDate),
    index("pipeline_items_created_idx").on(t.createdAt),
    check("pipeline_items_title_len", sql`length(btrim(${t.title})) BETWEEN 1 AND 200`),
    check("pipeline_items_description_len", sql`${t.description} IS NULL OR length(${t.description}) <= 4000`),
    check("pipeline_items_priority", sql`${t.priority} IN ('tidak_ada','rendah','sedang','tinggi')`),
    check("pipeline_items_due_time_needs_date", sql`${t.dueTime} IS NULL OR ${t.dueDate} IS NOT NULL`),
    check("pipeline_items_value", sql`${t.valueIdr} IS NULL OR ${t.valueIdr} >= 0`),
    check("pipeline_items_version", sql`${t.version} >= 1`),
    check("pipeline_items_chat_has_channel", sql`${t.conversationId} IS NULL OR ${t.channelId} IS NOT NULL`),
  ],
);

/** Riwayat perubahan data pipeline (APPEND-ONLY): status, prioritas, PIC (termasuk PIC lama), tenggat, nilai, relasi chat, arsip. */
export const pipelineItemEvents = pgTable(
  "pipeline_item_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    itemId: uuid("item_id").notNull().references(() => pipelineItems.id),
    action: text("action").notNull(),
    changes: jsonb("changes").notNull().default(sql`'{}'::jsonb`),
    itemVersion: integer("item_version").notNull(),
    actorId: uuid("actor_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("pipeline_item_events_item_idx").on(t.itemId, t.id), check("pipeline_item_events_action", sql`${t.action} IN ('dibuat','diubah','arsip','buka_arsip','relasi_chat')`)],
);

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// TAHAP 6 — Template WhatsApp (ADR-0045; migrasi 0023, expand-only). Kunci = (waba_id, name, language): template milik WABA, bukan channel
// (dua channel dapat berbagi satu WABA). Data = salinan hasil sinkron manual dari Meta lewat `whatsapp-adapter`; status disimpan sebagai teks mentah
// (himpunan nilai Meta terbuka) — hanya 'APPROVED' yang boleh dipilih/dikirim. Baris tidak dihapus: yang hilang dari Meta ditandai `removed_at` ("tidak dihapus" = konvensi
// kode, bukan penjaga DB). Sinkron dan kirim mensyaratkan koneksi channel TERVERIFIKASI (`channel_connections.verification_status`); `param_spec` dan `supported` dihitung
// ulang dari `components` saat kirim (nilai tersimpan hanya untuk pemilih/daftar).
// ═══════════════════════════════════════════════════════════════════════════════════════════════
export const whatsappTemplates = pgTable(
  "whatsapp_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    wabaId: text("waba_id").notNull(),
    name: text("name").notNull(),
    language: text("language").notNull(),
    metaTemplateId: text("meta_template_id"),
    category: text("category").notNull(),
    status: text("status").notNull(),
    /** 'POSITIONAL' ({{1}}) atau 'NAMED' ({{nama}}); NAMED belum didukung kirim dari TE One (ditandai `supported = false`). */
    parameterFormat: text("parameter_format").notNull().default("POSITIONAL"),
    /** Komponen apa adanya dari Meta (BODY/HEADER/FOOTER/BUTTONS). Tidak memuat data pelanggan. */
    components: jsonb("components").notNull().default(sql`'[]'::jsonb`),
    /** Turunan kode: {header: n, body: n} jumlah parameter per komponen. Dihitung saat sinkron DAN dihitung ulang dari `components` saat kirim; nilai tersimpan hanya dipakai pemilih/daftar (validasi dan payload kirim memakai hasil hitung ulang; ketidakcocokan = tolak sebelum Meta). */
    paramSpec: jsonb("param_spec").notNull().default(sql`'{}'::jsonb`),
    /** Dapat dikirim dari TE One? false = komponen yang belum didukung (header media, tombol URL dinamis, OTP, flow, parameter bernama, dst.). Dihitung saat sinkron; saat kirim ditolak bila nilai ini false ATAU hitung ulang dari `components` menyatakan tidak didukung. */
    supported: boolean("supported").notNull().default(false),
    unsupportedReason: text("unsupported_reason"),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    /** Terakhir terlihat pada sinkron LENGKAP yang berhasil. Dipakai sebagai batas umur data saat kirim (ASUMSI; env TEMPLATE_MAX_SYNC_AGE_HOURS). */
    lastSyncedAt: ts("last_synced_at").notNull().defaultNow(),
    /** Terisi bila template tidak lagi muncul pada sinkron lengkap berikutnya (dihapus di Meta). Tidak dapat dipilih/dikirim. */
    removedAt: ts("removed_at"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("whatsapp_templates_unique").on(t.wabaId, t.name, t.language),
    index("whatsapp_templates_waba_idx").on(t.wabaId, t.status),
    // Meta: huruf kecil, angka, garis bawah, maks. 512. (Regex PostgreSQL membatasi pengulang {n,m} sampai 255 ⇒ panjang diperiksa terpisah.)
    check("whatsapp_templates_name", sql`length(${t.name}) BETWEEN 1 AND 512 AND ${t.name} ~ '^[a-z0-9_]+$'`),
    check("whatsapp_templates_language", sql`length(${t.language}) BETWEEN 2 AND 16`),
    check("whatsapp_templates_format", sql`${t.parameterFormat} IN ('POSITIONAL','NAMED')`),
  ],
);

// ───────────── Tahap 6 PR B1 (ADR-0046, ADR-0047; migrasi 0024): follow-up otomatis FU-1/FU-2 ─────────────
/** Pengaturan follow-up (satu baris, id = 1; ASUMSI nilai bawaan = keputusan D-58/D-59/D-61). Diubah pemegang izin `followup.manage`, teraudit. Baris belum ada ⇒ kode memakai nilai bawaan yang sama. */
export const followUpSettings = pgTable(
  "follow_up_settings",
  {
    id: integer("id").primaryKey().default(1),
    /** Jam kirim mulai/berakhir sebagai menit sejak 00.00 pada zona organisasi (`org_settings.timezone`, bawaan Asia/Jakarta). Bawaan 08.00–21.30 (D-59). */
    sendStartMinute: integer("send_start_minute").notNull().default(480),
    sendEndMinute: integer("send_end_minute").notNull().default(1290),
    /** FU-1 = T + N menit (D-58 bawaan 120). */
    fu1OffsetMinutes: integer("fu1_offset_minutes").notNull().default(120),
    /**
     * Frasa pemicu opt-out (D-61): huruf kecil; dicocokkan terhadap SELURUH pesan pelanggan yang dinormalisasi (bukan substring). Bawaan = 11 frasa (migrasi 0025; P108-3): tiga frasa awal D-61 + delapan frasa keputusan pemilik
     * D-66. SALINAN dari `DEFAULT_SETTINGS.optOutPhrases` (`src/modules/follow-up/constants.ts`; skema tidak mengimpor modul): urutan dan isi HARUS sama, dijaga tes (tahap6-followup-pengaturan-units / -migrasi).
     */
    optOutPhrases: text("optout_phrases").array().notNull().default(sql`ARRAY['stop','berhenti','jangan kirim lagi','stop kirim pesan','jangan hubungi saya lagi','jangan chat saya lagi','berhenti menghubungi saya','jgn kirim lagi','unsubscribe','stop promosi','berhenti kirim wa']::text[]`),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
  },
  (t) => [
    check("follow_up_settings_singleton", sql`${t.id} = 1`),
    check("follow_up_settings_hours", sql`${t.sendStartMinute} BETWEEN 0 AND 1439 AND ${t.sendEndMinute} BETWEEN 1 AND 1440 AND ${t.sendStartMinute} < ${t.sendEndMinute}`),
    check("follow_up_settings_offset", sql`${t.fu1OffsetMinutes} BETWEEN 15 AND 1320`),
  ],
);

/** Follow-up diaktifkan per TIM (D-60). Tim tanpa baris atau `enabled = false` tidak mendapat follow-up. Mengaktifkan butuh teks FU-1 dan FU-2 terisi dan valid (dicek kode). */
export const followUpTeamSettings = pgTable("follow_up_team_settings", {
  teamId: uuid("team_id").primaryKey().references(() => teams.id),
  enabled: boolean("enabled").notNull().default(false),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

/** Teks tetap FU-1/FU-2 per tim, BERVERSI dan append-only (trigger database menolak UPDATE/DELETE). Versi aktif = `version_no` terbesar per (tim, langkah). */
export const followUpTextVersions = pgTable(
  "follow_up_text_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id").notNull().references(() => teams.id),
    step: smallint("step").notNull(),
    versionNo: integer("version_no").notNull(),
    body: text("body").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    createdBy: uuid("created_by"),
  },
  (t) => [
    uniqueIndex("follow_up_text_versions_unique").on(t.teamId, t.step, t.versionNo),
    check("follow_up_text_versions_step", sql`${t.step} IN (1,2)`),
    check("follow_up_text_versions_body", sql`length(btrim(${t.body})) BETWEEN 1 AND 600`),
  ],
);

/** Kendali follow-up per percakapan (= per kontak di satu channel, kontrak inti #2): jeda oleh admin dan opt-out (D-61). Opt-out berlaku sampai dicabut eksplisit oleh admin (teraudit). */
export const followUpChatControls = pgTable(
  "follow_up_chat_controls",
  {
    conversationId: uuid("conversation_id").primaryKey().references(() => conversations.id),
    pausedAt: ts("paused_at"),
    pausedBy: uuid("paused_by"),
    optedOutAt: ts("opted_out_at"),
    /** 'pelanggan' (frasa terdeteksi pada pesan pelanggan) atau 'admin' (ditandai manual). */
    optOutSource: text("opt_out_source"),
    optOutMessageId: uuid("opt_out_message_id").references(() => messages.id),
    /** Frasa dari daftar pengaturan yang cocok (bukan isi pesan pelanggan). */
    optOutPhrase: text("opt_out_phrase"),
    optOutBy: uuid("opt_out_by"),
    /** Waktu pencabutan opt-out oleh admin yang TERAKHIR. Pemindaian opt-out historis (saat jadwal akan dibuat) hanya memeriksa pesan SESUDAH waktu ini, supaya pencabutan tidak "dibatalkan" oleh pesan lama (ADR-0047 §3). */
    optOutRevokedAt: ts("opt_out_revoked_at"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("follow_up_chat_controls_optout", sql`(${t.optedOutAt} IS NULL) = (${t.optOutSource} IS NULL) AND (${t.optOutSource} IS NULL OR ${t.optOutSource} IN ('pelanggan','admin'))`),
  ],
);

/** Satu jadwal = satu periode diam setelah satu balasan AI atas pesan pelanggan layak (pemicu). Paling banyak SATU jadwal `aktif` per percakapan; jadwal baru menggantikan yang lama. */
export const followUpSchedules = pgTable(
  "follow_up_schedules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    channelId: uuid("channel_id").notNull().references(() => channels.id),
    /** Tim pemegang percakapan SAAT jadwal dibuat; titik komit membandingkannya dengan tim saat ini (D-60: pengalihan ⇒ batal). */
    teamId: uuid("team_id").notNull().references(() => teams.id),
    /** Pesan pelanggan layak terakhir yang sudah dibalas (T). */
    triggerMessageId: uuid("trigger_message_id").notNull().references(() => messages.id),
    /** Waktu terbukti (penyedia) pesan pemicu; dasar semua perhitungan waktu (UTC). */
    triggerAt: ts("trigger_at").notNull(),
    /** Balasan AI yang menjadi bukti "sudah dibalas". */
    replyMessageId: uuid("reply_message_id").references(() => messages.id),
    aiVersion: integer("ai_version").notNull(),
    /** Pengaturan yang dipakai menghitung jadwal (jam kirim, FU-1, zona), untuk bukti/audit. */
    planSnapshot: jsonb("plan_snapshot").notNull().default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("aktif"),
    cancelReason: text("cancel_reason"),
    canceledAt: ts("canceled_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("follow_up_schedules_trigger_unique").on(t.triggerMessageId),
    uniqueIndex("follow_up_schedules_one_active").on(t.conversationId).where(sql`${t.status} = 'aktif'`),
    index("follow_up_schedules_conversation_idx").on(t.conversationId, t.createdAt),
    index("follow_up_schedules_team_idx").on(t.teamId, t.status),
    check("follow_up_schedules_status", sql`${t.status} IN ('aktif','selesai','batal')`),
    check("follow_up_schedules_cancel", sql`(${t.status} = 'batal') = (${t.cancelReason} IS NOT NULL)`),
  ],
);

/** Satu langkah (FU-1/FU-2) dari jadwal; unit yang diklaim worker (sewa/lease) dan dikirim. Idempotensi kirim: `messages.idempotency_key = 'fu-<id>'`. */
export const followUpSteps = pgTable(
  "follow_up_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scheduleId: uuid("schedule_id").notNull().references(() => followUpSchedules.id),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    step: smallint("step").notNull(),
    /** Saat jatuh tempo (UTC). NULL bila langkah dilewati sejak perencanaan. */
    dueAt: ts("due_at"),
    status: text("status").notNull().default("terjadwal"),
    /** Alasan batal/dilewati (kosakata di ADR-0046); galat kirim untuk `gagal`/`belum_pasti`. */
    reason: text("reason"),
    leaseId: uuid("lease_id"),
    lockedUntil: ts("locked_until"),
    attempts: integer("attempts").notNull().default(0),
    messageId: uuid("message_id").references(() => messages.id),
    textVersionId: uuid("text_version_id").references(() => followUpTextVersions.id),
    sentAt: ts("sent_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("follow_up_steps_unique").on(t.scheduleId, t.step),
    index("follow_up_steps_queue_idx").on(t.status, t.dueAt),
    index("follow_up_steps_conversation_idx").on(t.conversationId),
    check("follow_up_steps_step", sql`${t.step} IN (1,2)`),
    check("follow_up_steps_status", sql`${t.status} IN ('terjadwal','diproses','dikirim','selesai','dilewati','batal','gagal','belum_pasti')`),
    check("follow_up_steps_reason", sql`${t.status} NOT IN ('dilewati','batal') OR ${t.reason} IS NOT NULL`),
    check("follow_up_steps_due", sql`${t.status} IN ('dilewati','batal') OR ${t.dueAt} IS NOT NULL`),
  ],
);
