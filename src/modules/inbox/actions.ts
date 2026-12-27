/**
 * Tindakan inbox: balasan manual, catatan internal, status AI/pengambilalihan, penugasan, pengalihan antartim, penanda Lead Nyasar.
 * Semua memeriksa akses PERCAKAPAN di server (kanal atau tim tujuan), idempoten/optimistis terhadap benturan, dan teraudit.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { channelConnections, channels, contactIdentities, conversationNotes, conversationTeamAccess, conversations, messages, teamChannels, teamMembers, teams, users, whatsappTemplates } from "@/db/schema";
import { getDb } from "@/db/client";
import { badRequest, conflict, forbidden } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import { requireFeature } from "@/modules/feature-flags";
import { cancelFollowUps } from "@/modules/follow-up/hooks"; // Tahap 6 PR B1 (ADR-0046 §6): berkas hook = antarmuka; JANGAN impor barrel follow-up (siklus)
import {
  asResult, byKey, evaluateWindow, executeSend, getConversationForAction, KEY_RE, maskIdentity, recipientAllowed, setAiState, validateSendInput,
  type AiActor, type AiChange, type SendInput, type SendResult,
} from "@/modules/conversations-messages";
import { BLOCK_MESSAGE, connectionVerified, needTemplateFeature, sendBlockReason } from "@/modules/templates";
import { analyzeTemplate, buildSendComponents, getConnectionRow, getMetaConfig, renderTemplatePreview, TEMPLATE_BLOCK_LABEL, validateParamValues } from "@/modules/whatsapp-adapter";
import { pgErrorCode } from "@/db/client";
import { loadPermissionSet } from "@/modules/roles-permissions/loader";
import type { Ctx } from "@/modules/shared/context";

const aiActor = (ctx: Ctx): AiActor => ({ audit: auditFor(ctx), actorId: ctx.user.id, label: ctx.user.email });

// ───────────── Balasan manual ─────────────
export type ReplyInput = { kind: "text" | "image" | "document"; text?: string; caption?: string; file?: SendInput["file"]; idempotencyKey: string };

/**
 * Balasan admin dari inbox. Urutan penting (CCP 3.3 / 3.5):
 *  1. akses `reply` + validasi + kebijakan penerima (daftar uji di non-production / mode uji);
 *  2. TITIK KOMIT (satu transaksi, percakapan dikunci): idempotensi → jendela layanan → catat pesan `diproses` → AI Off ("admin membalas");
 *     klik ganda ⇒ transaksi kedua menemukan kunci yang sama ⇒ hasil yang sama, tanpa pesan/transisi ganda;
 *  3. panggilan Meta tepat satu kali. AI TETAP Off walaupun pengiriman gagal/belum pasti.
 * Balasan yang diblokir sebelum komit (jendela tertutup, validasi) tidak membuat pesan dan tidak mengubah status AI.
 */
export async function replyToConversation(ctx: Ctx, conversationId: string, input: ReplyInput): Promise<SendResult & { aiStatus: string; aiVersion: number }> {
  await requireFeature("inbox");
  await requireFeature("whatsapp_connector");
  const conv = await getConversationForAction(ctx, conversationId, "reply");
  validateSendInput({ channelId: conv.channelId, to: "x", ...input });
  const db = getDb();
  const [ch] = await db.select().from(channels).where(eq(channels.id, conv.channelId));
  if (ch?.archivedAt) throw badRequest("Channel diarsipkan.", undefined, "CHANNEL_ARCHIVED");
  const conn = await getConnectionRow(conv.channelId);
  if (!conn) throw conflict("KONEKSI_BELUM_DIKONFIGURASI", "Koneksi Meta untuk channel ini belum dikonfigurasi.");
  if (!getMetaConfig().accessToken) throw conflict("META_BELUM_DIKONFIGURASI", "Token akses Meta belum diisi di environment (META_ACCESS_TOKEN).");
  const [idn] = await db.select({ v: contactIdentities.identityValue }).from(contactIdentities).where(and(eq(contactIdentities.contactId, conv.contactId), eq(contactIdentities.identityType, "wa_id")));
  if (!idn) throw conflict("KONTAK_TANPA_NOMOR_WA", "Kontak ini tidak memiliki identitas WhatsApp yang dapat dibalas.");
  const to = idn.v;
  if (!(await recipientAllowed(db, conn, to))) {
    await writeAudit(db, { ...auditFor(ctx), action: "inbox.send_blocked", result: "denied", objectType: "conversation", objectId: conversationId, metadata: { reason: "penerima_di_luar_daftar_uji", to: maskIdentity(to) } });
    throw forbidden("Penerima tidak ada di daftar penerima uji (lingkungan non-production / mode uji).", "RECIPIENT_NOT_ALLOWED");
  }

  const key = input.idempotencyKey;
  const dupOf = async (): Promise<(SendResult & { aiStatus: string; aiVersion: number }) | null> => {
    const ex = await byKey(key);
    if (!ex) return null;
    if (ex.conversationId !== conversationId) throw conflict("IDEMPOTENCY_KEY_REUSED", "Kunci idempotensi sudah dipakai untuk percakapan lain.");
    const [c] = await db.select({ s: conversations.aiStatus, v: conversations.aiVersion }).from(conversations).where(eq(conversations.id, conversationId));
    return { ...asResult(ex, true), aiStatus: c?.s ?? "off", aiVersion: c?.v ?? 0 };
  };
  const early = await dupOf();
  if (early) return early;

  const commit = await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(conversations).where(eq(conversations.id, conversationId)).for("update");
    if (!locked) throw forbidden();
    const [exists] = await tx.select().from(messages).where(eq(messages.idempotencyKey, key));
    if (exists) return { duplicate: true as const };
    const win = evaluateWindow(locked.lastCustomerMessageAt);
    if (!win.open) {
      await writeAudit(getDb(), { ...auditFor(ctx), action: "inbox.send_blocked", result: "denied", objectType: "conversation", objectId: conversationId, metadata: { reason: win.reason, to: maskIdentity(to) } });
      throw conflict("WINDOW_CLOSED", win.message, { reason: win.reason, closesAt: win.closesAt?.toISOString() ?? null });
    }
    const body = input.kind === "text" ? (input.text as string) : (input.caption ?? null);
    const [ins] = await tx.insert(messages).values({ conversationId, channelId: conv.channelId, direction: "keluar", source: "te_one", type: input.kind, body, status: "diproses", idempotencyKey: key, createdBy: ctx.user.id }).returning({ id: messages.id });
    // Tahap 6 PR B1 (prompt Tahap 6 §7; ADR-0046 §6): balasan admin dari inbox menghentikan jadwal follow-up aktif, di transaksi yang sama dengan pesannya dan SEBELUM `setAiState`
    // (bila sesudahnya, `setAiState` lebih dulu membatalkan dan alasan tercatat `ai_off:admin_membalas`, bukan `admin_membalas`). Percakapan sudah terkunci di atas.
    await cancelFollowUps(tx, conversationId, "admin_membalas", { audit: auditFor(ctx) });
    const ai = await setAiState(tx, conversationId, { to: "off", reason: "admin_membalas" }, aiActor(ctx), { locked });
    return { duplicate: false as const, messageId: (ins as { id: string }).id, ai: ai.state };
  });
  if (commit.duplicate) return (await dupOf()) as SendResult & { aiStatus: string; aiVersion: number };

  const res = await executeSend({
    messageId: commit.messageId, channelId: conv.channelId, conversationId, conn, to, kind: input.kind, text: input.text, caption: input.caption, file: input.file,
    idempotencyKey: key, actor: auditFor(ctx), auditObject: "inbox",
  });
  return { ...res, aiStatus: commit.ai.status, aiVersion: commit.ai.version };
}

// ───────────── Template manual (Tahap 6 PR A; ADR-0045) ─────────────
export type SendTemplateInput = { templateId: string; params: { header?: unknown; body?: unknown }; idempotencyKey: string };
export type SendTemplateResult = SendResult & { aiStatus: string; aiVersion: number; templateName: string; preview: string };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Kirim TEMPLATE WhatsApp manual dari inbox (admin berizin `template.send`; percakapan dialihkan mengikuti aturan akses kontrak #1). Pola = `replyToConversation`:
 *  1. akses `template` + kebijakan penerima (daftar uji di non-production) + channel bukan arsip/operasional;
 *  2. TITIK KOMIT (satu transaksi, percakapan dikunci): idempotensi → template DIBACA ULANG dari DB (APPROVED, didukung, tidak hilang, milik WABA koneksi SAAT INI, sinkron belum
 *     kedaluwarsa) → parameter divalidasi (jumlah tepat, tanpa kosong; TIDAK diisi/dipotong) → catat pesan `diproses` (body = teks hasil render) → AI Off ("admin membalas");
 *  3. `executeSend(kind: template)`: batas kecepatan → pemeriksaan template sekali lagi TEPAT sebelum panggilan → Meta TEPAT SATU kali. Tanpa retry buta; hasil tidak pasti ⇒ `belum_pasti`.
 * Kill switch TIDAK berlaku untuk pengiriman manual (sama dengan balasan manual). Jendela layanan TIDAK disyaratkan dan template TIDAK mengubahnya.
 * Audit: nama template, bahasa, status, kategori, `to` tersamarkan — TANPA nilai parameter/teks.
 */
export async function sendTemplateToConversation(ctx: Ctx, conversationId: string, input: SendTemplateInput): Promise<SendTemplateResult> {
  await needTemplateFeature(); // flag `template_whatsapp` mati ⇒ 404 FEATURE_DISABLED sebelum apa pun
  await requireFeature("inbox");
  await requireFeature("whatsapp_connector");
  const conv = await getConversationForAction(ctx, conversationId, "template");
  if (!KEY_RE.test(input.idempotencyKey)) throw badRequest("Kunci idempotensi tidak valid (8–100 karakter alfanumerik).", undefined, "VALIDATION_ERROR");
  if (!UUID_RE.test(input.templateId)) throw badRequest("Template tidak valid.", undefined, "VALIDATION_ERROR");
  const db = getDb();
  const [ch] = await db.select().from(channels).where(eq(channels.id, conv.channelId));
  if (ch?.archivedAt) throw badRequest("Channel diarsipkan.", undefined, "CHANNEL_ARCHIVED");
  if (ch?.isOperational) throw forbidden("Channel operasional tidak boleh disentuh sebelum Tahap 9 (AGENTS.md §3.1).", "CHANNEL_OPERASIONAL");
  const conn = await getConnectionRow(conv.channelId);
  if (!conn) throw conflict("KONEKSI_BELUM_DIKONFIGURASI", "Koneksi Meta untuk channel ini belum dikonfigurasi.");
  if (!getMetaConfig().accessToken) throw conflict("META_BELUM_DIKONFIGURASI", "Token akses Meta belum diisi di environment (META_ACCESS_TOKEN).");
  // "WABA cocok" (CCP 6.5) hanya bermakna bila pemetaan channel↔WABA↔nomor terbukti ke Graph API (verifikasi koneksi). Pemetaan yang berubah mereset status ini (saveConnection).
  if (!connectionVerified(conn)) {
    await writeAudit(db, { ...auditFor(ctx), action: "template.send_blocked", result: "denied", objectType: "conversation", objectId: conversationId, metadata: { reason: "koneksi_belum_terverifikasi", type: "template" } });
    throw conflict("KONEKSI_BELUM_TERVERIFIKASI", TEMPLATE_BLOCK_LABEL.koneksi_belum_terverifikasi);
  }
  const [idn] = await db.select({ v: contactIdentities.identityValue }).from(contactIdentities).where(and(eq(contactIdentities.contactId, conv.contactId), eq(contactIdentities.identityType, "wa_id")));
  if (!idn) throw conflict("KONTAK_TANPA_NOMOR_WA", "Kontak ini tidak memiliki identitas WhatsApp yang dapat dibalas.");
  const to = idn.v;
  if (!(await recipientAllowed(db, conn, to))) {
    await writeAudit(db, { ...auditFor(ctx), action: "inbox.send_blocked", result: "denied", objectType: "conversation", objectId: conversationId, metadata: { reason: "penerima_di_luar_daftar_uji", type: "template", to: maskIdentity(to) } });
    throw forbidden("Penerima tidak ada di daftar penerima uji (lingkungan non-production / mode uji).", "RECIPIENT_NOT_ALLOWED");
  }

  const key = input.idempotencyKey;
  type Out = SendTemplateResult;
  const dupOf = async (): Promise<Out | null> => {
    const ex = await byKey(key);
    if (!ex) return null;
    if (ex.conversationId !== conversationId) throw conflict("IDEMPOTENCY_KEY_REUSED", "Kunci idempotensi sudah dipakai untuk percakapan lain.");
    const [c] = await db.select({ s: conversations.aiStatus, v: conversations.aiVersion }).from(conversations).where(eq(conversations.id, conversationId));
    return { ...asResult(ex, true), aiStatus: c?.s ?? "off", aiVersion: c?.v ?? 0, templateName: ex.templateName ?? "", preview: ex.body ?? "" };
  };
  const early = await dupOf();
  if (early) return early;

  /** Template dibaca ULANG dari DB + validasi parameter. Penolakan diaudit (alasan saja) dan dilempar sebagai 409/422. */
  const loadValid = async (ex: typeof db, wabaId: string) => {
    const [t] = await ex.select().from(whatsappTemplates).where(eq(whatsappTemplates.id, input.templateId));
    const why = sendBlockReason(t, wabaId, new Date());
    if (why || !t) {
      await writeAudit(getDb(), { ...auditFor(ctx), action: "template.send_blocked", result: "denied", objectType: "conversation", objectId: conversationId, metadata: { reason: why ?? "template_tidak_ditemukan", templateId: input.templateId, ...(t ? { templateName: t.name, templateLanguage: t.language } : {}), to: maskIdentity(to) } });
      throw conflict((why ?? "template_tidak_ditemukan").toUpperCase(), BLOCK_MESSAGE[why ?? "template_tidak_ditemukan"] ?? "Template tidak dapat dikirim.", { reason: why });
    }
    // Spesifikasi dihitung ULANG dari komponen tersimpan (bukan memercayai `param_spec`/`supported` tersimpan): jumlah parameter dan dukungan komponen diturunkan kode saat kirim.
    const a = analyzeTemplate({ category: t.category, parameterFormat: t.parameterFormat as "POSITIONAL" | "NAMED", components: t.components as Record<string, unknown>[] });
    if (!a.supported) {
      await writeAudit(getDb(), { ...auditFor(ctx), action: "template.send_blocked", result: "denied", objectType: "conversation", objectId: conversationId, metadata: { reason: "template_tidak_didukung", templateName: t.name, templateLanguage: t.language, to: maskIdentity(to) } });
      throw conflict("TEMPLATE_TIDAK_DIDUKUNG", BLOCK_MESSAGE.template_tidak_didukung ?? "Template tidak didukung.", { reason: "template_tidak_didukung" });
    }
    const v = validateParamValues(a.spec, input.params);
    if (!v.ok) {
      await writeAudit(getDb(), { ...auditFor(ctx), action: "template.send_blocked", result: "denied", objectType: "conversation", objectId: conversationId, metadata: { reason: "parameter_tidak_valid", templateName: t.name, templateLanguage: t.language, to: maskIdentity(to) } });
      throw badRequest(v.error, undefined, "TEMPLATE_PARAMETER_TIDAK_VALID");
    }
    return { t, values: v.values, spec: a.spec };
  };
  await loadValid(db, conn.wabaId); // gagal cepat sebelum mengunci percakapan

  const runCommit = async () => db.transaction(async (tx) => {
    const [locked] = await tx.select().from(conversations).where(eq(conversations.id, conversationId)).for("update");
    if (!locked) throw forbidden();
    const [exists] = await tx.select().from(messages).where(eq(messages.idempotencyKey, key));
    if (exists) return { duplicate: true as const };
    // Pemetaan WABA channel dibaca ulang DI DALAM transaksi: saveConnection dapat mengubahnya sejak pemeriksaan awal.
    const [c2] = await tx.select({ waba: channelConnections.wabaId, ver: channelConnections.verificationStatus, mode: channelConnections.verificationMode }).from(channelConnections).where(eq(channelConnections.channelId, conv.channelId));
    if (!c2 || c2.waba !== conn.wabaId || !connectionVerified({ verificationStatus: c2.ver, verificationMode: c2.mode })) throw conflict("KONEKSI_BERUBAH", "Pemetaan atau verifikasi koneksi channel berubah. Muat ulang percakapan dan coba lagi.");
    const { t, values, spec } = await loadValid(tx as unknown as typeof db, c2.waba);
    const preview = renderTemplatePreview(t.components as unknown[], values).text;
    const components = buildSendComponents(spec, values);
    const [ins] = await tx.insert(messages).values({
      conversationId, channelId: conv.channelId, direction: "keluar", source: "te_one", type: "text", body: preview, templateName: t.name, templateLanguage: t.language,
      status: "diproses", idempotencyKey: key, createdBy: ctx.user.id,
    }).returning({ id: messages.id });
    // Tahap 6 PR B1: template manual juga balasan admin ⇒ batalkan jadwal follow-up aktif (alasan `admin_membalas`) sebelum `setAiState`; lihat catatan di `replyToConversation`.
    await cancelFollowUps(tx, conversationId, "admin_membalas", { audit: auditFor(ctx) });
    const ai = await setAiState(tx, conversationId, { to: "off", reason: "admin_membalas" }, aiActor(ctx), { locked });
    return { duplicate: false as const, messageId: (ins as { id: string }).id, ai: ai.state, name: t.name, language: t.language, templateId: t.id, components, preview };
  });
  let commit: Awaited<ReturnType<typeof runCommit>>;
  try { commit = await runCommit(); } catch (e) {
    // Kunci yang sama dipakai bersamaan untuk percakapan LAIN: indeks unik menolak ⇒ 409 IDEMPOTENCY_KEY_REUSED (dupOf), bukan 500.
    if (pgErrorCode(e) === "23505") { const again = await dupOf(); if (again) return again; }
    throw e;
  }
  if (commit.duplicate) return (await dupOf()) as Out;

  const res = await executeSend({
    messageId: commit.messageId, channelId: conv.channelId, conversationId, conn, to, kind: "template", template: { name: commit.name, language: commit.language, components: commit.components },
    idempotencyKey: key, actor: auditFor(ctx), auditObject: "inbox",
    // Pemeriksaan TERAKHIR tepat sebelum panggilan Meta (kontrak #6; CCP 6.5): template masih APPROVED/didukung/tidak hilang dan WABA koneksi masih sama. Belum ada panggilan ⇒ gagal PASTI.
    preSend: async () => {
      const [t] = await db.select().from(whatsappTemplates).where(eq(whatsappTemplates.id, commit.templateId));
      const [c3] = await db.select({ waba: channelConnections.wabaId, ver: channelConnections.verificationStatus, mode: channelConnections.verificationMode }).from(channelConnections).where(eq(channelConnections.channelId, conv.channelId));
      if (!c3 || !connectionVerified({ verificationStatus: c3.ver, verificationMode: c3.mode })) return "koneksi_belum_terverifikasi"; // pemetaan/verifikasi berubah sejak komit ⇒ jangan kirim
      return sendBlockReason(t, c3.waba, new Date());
    },
  });
  const detail = res.errorCategory && BLOCK_MESSAGE[res.errorCategory] ? BLOCK_MESSAGE[res.errorCategory]! : res.detail;
  return { ...res, detail: detail ?? null, aiStatus: commit.ai.status, aiVersion: commit.ai.version, templateName: commit.name, preview: commit.preview };
}

// ───────────── Catatan internal ─────────────
export async function addNote(ctx: Ctx, conversationId: string, body: string) {
  await requireFeature("inbox");
  const conv = await getConversationForAction(ctx, conversationId, "note");
  const text = body.trim();
  if (!text || text.length > 2000) throw badRequest("Catatan wajib diisi (maks. 2000 karakter).", undefined, "VALIDATION_ERROR");
  const db = getDb();
  return db.transaction(async (tx) => {
    const [n] = await tx.insert(conversationNotes).values({ conversationId, channelId: conv.channelId, authorId: ctx.user.id, body: text }).returning();
    await writeAudit(tx, { ...auditFor(ctx), action: "conversation.note_added", objectType: "conversation", objectId: conversationId, metadata: { length: text.length } }); // isi catatan tidak masuk audit
    return { id: (n as { id: string }).id, body: text, authorId: ctx.user.id, at: (n as { createdAt: Date }).createdAt.toISOString() };
  });
}

// ───────────── Status AI / pengambilalihan ─────────────
export type AiActionName = "ambil_alih" | "matikan" | "aktifkan" | "eskalasi" | "kill_switch";
const AI_ACTIONS: Record<AiActionName, AiChange> = {
  ambil_alih: { to: "off", reason: "admin_mengambil_alih" }, matikan: { to: "off", reason: "manual" }, aktifkan: { to: "aktif" },
  eskalasi: { to: "off", reason: "eskalasi" }, kill_switch: { to: "off", reason: "kill_switch" },
};

export async function aiAction(ctx: Ctx, conversationId: string, action: AiActionName, expectedVersion: number | null) {
  await requireFeature("inbox");
  await getConversationForAction(ctx, conversationId, "ai");
  const change = AI_ACTIONS[action];
  if (!change) throw badRequest("Aksi AI tidak dikenal.", undefined, "VALIDATION_ERROR");
  return getDb().transaction(async (tx) => {
    const r = await setAiState(tx, conversationId, change, aiActor(ctx), { expectedVersion });
    if (action === "eskalasi") {
      await tx.update(conversations).set({ escalatedAt: new Date() }).where(and(eq(conversations.id, conversationId), isNull(conversations.escalatedAt)));
      await writeAudit(tx, { ...auditFor(ctx), action: "conversation.escalated", objectType: "conversation", objectId: conversationId });
    }
    return { changed: r.changed, ai: r.state };
  });
}

// ───────────── Penugasan & pengalihan ─────────────
const conflictAudit = (ctx: Ctx, conversationId: string, expected: number, current: number) =>
  writeAudit(getDb(), { ...auditFor(ctx), action: "conversation.assign_conflict", objectType: "conversation", objectId: conversationId, result: "denied", metadata: { expected, current } });

/** Mengubah tim (yang terhubung ke channel) dan/atau PIC chat. `expectedVersion` wajib: dua admin yang mengubah bersamaan → yang kedua 409 + teraudit. */
export async function assignConversation(ctx: Ctx, conversationId: string, patch: { teamId?: string | null; assigneeId?: string | null; expectedVersion: number }) {
  await requireFeature("inbox");
  const conv = await getConversationForAction(ctx, conversationId, "assign");
  const db = getDb();
  let cur: typeof conversations.$inferSelect | undefined;
  const result = await db.transaction(async (tx) => {
    [cur] = await tx.select().from(conversations).where(eq(conversations.id, conversationId)).for("update");
    if (!cur) throw forbidden();
    if (cur.assignVersion !== patch.expectedVersion) return { conflict: cur.assignVersion };
    const teamId = patch.teamId === undefined ? cur.teamId : patch.teamId;
    const assigneeId = patch.assigneeId === undefined ? cur.assigneeId : patch.assigneeId;
    if (patch.teamId) {
      const [t] = await tx.select({ id: teams.id, active: teams.isActive }).from(teams).where(eq(teams.id, patch.teamId));
      if (!t || !t.active) throw badRequest("Tim tidak ditemukan atau nonaktif.", undefined, "TEAM_INVALID");
      const [link] = await tx.select().from(teamChannels).where(and(eq(teamChannels.teamId, patch.teamId), eq(teamChannels.channelId, conv.channelId)));
      if (!link) throw badRequest("Tim itu belum terhubung ke channel ini. Gunakan 'Alihkan' untuk tim lain.", undefined, "TEAM_NOT_LINKED");
    }
    if (assigneeId) {
      const [u] = await tx.select({ id: users.id, status: users.status, sa: users.isSuperAdmin }).from(users).where(eq(users.id, assigneeId));
      if (!u || u.status !== "active") throw badRequest("PIC tidak ditemukan atau nonaktif.", undefined, "ASSIGNEE_INVALID");
      if (teamId) {
        const [m] = await tx.select().from(teamMembers).where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, assigneeId)));
        if (!m) throw badRequest("PIC harus anggota tim yang dipilih.", undefined, "ASSIGNEE_NOT_IN_TEAM");
      } else {
        const perms = await loadPermissionSet(tx, u.id, u.sa);
        if (!perms.can("chat.reply", conv.channelId)) throw badRequest("PIC tidak memiliki izin membalas di channel ini.", undefined, "ASSIGNEE_NOT_ALLOWED");
      }
    }
    await tx.update(conversations).set({ teamId, assigneeId, assignVersion: cur.assignVersion + 1 }).where(eq(conversations.id, conversationId));
    // Tahap 6 PR B1 (D-60; ADR-0046 §6): HANYA bila tim pemegang berubah (termasuk dilepas ke tanpa-tim) jadwal follow-up aktif dibatalkan (`dialihkan_tim`); mengganti PIC saja tidak.
    // Jadwal baru memakai teks tim yang memegang percakapan saat balasan AI berikutnya. Percakapan sudah terkunci (FOR UPDATE di atas).
    if (teamId !== cur.teamId) await cancelFollowUps(tx, conversationId, "dialihkan_tim", { audit: auditFor(ctx) });
    await writeAudit(tx, { ...auditFor(ctx), action: "conversation.assigned", objectType: "conversation", objectId: conversationId, metadata: { from: { teamId: cur.teamId, assigneeId: cur.assigneeId }, to: { teamId, assigneeId }, version: cur.assignVersion + 1 } });
    return { version: cur.assignVersion + 1, teamId, assigneeId };
  });
  if ("conflict" in result) {
    await conflictAudit(ctx, conversationId, patch.expectedVersion, result.conflict as number);
    throw conflict("ASSIGN_CONFLICT", "Penugasan percakapan ini sudah diubah oleh pengguna lain. Muat ulang lalu coba lagi.", { currentVersion: result.conflict });
  }
  return result;
}

/**
 * Mengalihkan percakapan ke tim lain DI PERCAKAPAN YANG SAMA (D-22, Diputuskan 26 Nov 2026). Anggota tim tujuan mendapat akses ke PERCAKAPAN INI SAJA —
 * bukan seluruh channel (kontrak inti #1). Akses tim sebelumnya dicabut; seluruh perubahan teraudit.
 */
export async function transferConversation(ctx: Ctx, conversationId: string, p: { teamId: string; strayLead?: boolean; note?: string; expectedVersion: number }) {
  await requireFeature("inbox");
  await getConversationForAction(ctx, conversationId, "transfer");
  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(conversations).where(eq(conversations.id, conversationId)).for("update");
    if (!cur) throw forbidden();
    if (cur.assignVersion !== p.expectedVersion) return { conflict: cur.assignVersion };
    const [t] = await tx.select({ id: teams.id, name: teams.name, active: teams.isActive }).from(teams).where(eq(teams.id, p.teamId));
    if (!t || !t.active) throw badRequest("Tim tujuan tidak ditemukan atau nonaktif.", undefined, "TEAM_INVALID");
    if (cur.teamId === p.teamId) throw badRequest("Percakapan sudah berada di tim itu.", undefined, "SAME_TEAM");
    const now = new Date();
    await tx.update(conversationTeamAccess).set({ revokedAt: now, revokedBy: ctx.user.id }).where(and(eq(conversationTeamAccess.conversationId, conversationId), isNull(conversationTeamAccess.revokedAt)));
    await tx.insert(conversationTeamAccess).values({ conversationId, teamId: p.teamId, grantedBy: ctx.user.id });
    let assigneeId = cur.assigneeId;
    if (assigneeId) {
      const [m] = await tx.select().from(teamMembers).where(and(eq(teamMembers.teamId, p.teamId), eq(teamMembers.userId, assigneeId)));
      if (!m) assigneeId = null; // PIC lama bukan anggota tim tujuan → dilepas
    }
    await tx.update(conversations).set({ teamId: p.teamId, assigneeId, assignVersion: cur.assignVersion + 1, ...(p.strayLead ? { strayLead: true } : {}) }).where(eq(conversations.id, conversationId));
    // Tahap 6 PR B1 (D-60; ADR-0046 §6): pengalihan ke tim lain selalu mengubah tim (tim yang sama sudah ditolak `SAME_TEAM` di atas) ⇒ jadwal follow-up aktif dibatalkan (`dialihkan_tim`).
    await cancelFollowUps(tx, conversationId, "dialihkan_tim", { audit: auditFor(ctx) });
    // ADR-0029 (G3I-01; UU PDP/D-18): teks bebas catatan pengalihan BUKAN data audit (append-only, tak dapat dihapus). Disimpan sebagai catatan internal
    // percakapan ini, dalam transaksi yang sama (gagal → tidak ada catatan, tidak ada audit sukses); audit hanya mencatat panjangnya.
    const noteText = p.note?.trim().slice(0, 300) ?? "";
    if (noteText) await tx.insert(conversationNotes).values({ conversationId, channelId: cur.channelId, authorId: ctx.user.id, body: noteText });
    await writeAudit(tx, { ...auditFor(ctx), action: "conversation.transferred", objectType: "conversation", objectId: conversationId, metadata: { fromTeamId: cur.teamId, toTeamId: p.teamId, strayLead: !!p.strayLead, noteLength: noteText.length, version: cur.assignVersion + 1 } });
    return { version: cur.assignVersion + 1, teamId: p.teamId, teamName: t.name, assigneeId };
  });
  if ("conflict" in result) {
    await conflictAudit(ctx, conversationId, p.expectedVersion, result.conflict as number);
    throw conflict("ASSIGN_CONFLICT", "Penugasan percakapan ini sudah diubah oleh pengguna lain. Muat ulang lalu coba lagi.", { currentVersion: result.conflict });
  }
  return result;
}

/** Penanda manual "Lead Nyasar" (deteksi otomatis = Tahap 4). */
export async function setStrayLead(ctx: Ctx, conversationId: string, value: boolean) {
  await requireFeature("inbox");
  await getConversationForAction(ctx, conversationId, "assign");
  await getDb().transaction(async (tx) => {
    await tx.update(conversations).set({ strayLead: value }).where(eq(conversations.id, conversationId));
    await writeAudit(tx, { ...auditFor(ctx), action: "conversation.stray_lead", objectType: "conversation", objectId: conversationId, metadata: { value } });
  });
  return { strayLead: value };
}

/** Mengosongkan penanda "perlu ditinjau" (urutan tak pasti) — tindakan manusia yang teraudit. */
export async function clearReview(ctx: Ctx, conversationId: string) {
  await requireFeature("inbox");
  await getConversationForAction(ctx, conversationId, "reply");
  await getDb().transaction(async (tx) => {
    await tx.update(conversations).set({ reviewFlag: null }).where(and(eq(conversations.id, conversationId), sql`${conversations.reviewFlag} IS NOT NULL`));
    await writeAudit(tx, { ...auditFor(ctx), action: "conversation.review_cleared", objectType: "conversation", objectId: conversationId });
  });
  return { ok: true };
}

