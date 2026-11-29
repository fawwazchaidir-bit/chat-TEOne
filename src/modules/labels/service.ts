/**
 * Label: definisi (global), label pada percakapan (per channel), riwayat, dan pembantu untuk inbox.
 *
 * Aturan akses (ADR-0012; kontrak inti #1 — default MENOLAK, diperiksa di server pada setiap panggilan):
 *  • Definisi label bersifat GLOBAL → `label.manage` dengan cakupan SEMUA channel.
 *  • Melihat label pada chat → `label.view` pada channel percakapan; menambah/menghapus → `label.apply`. Keduanya mengikuti aturan akses percakapan
 *    (termasuk akses terbatas pada percakapan yang DIALIHKAN ke tim lain — hanya percakapan itu).
 *  • Label melekat pada PERCAKAPAN (kontak × channel): tidak pernah menyebar ke percakapan kontak yang sama di channel lain; database menolak channel yang tidak cocok (TE015).
 * Label adalah data internal TE One: tidak ada sinkronisasi ke WhatsApp Business App maupun Halo AI.
 */
import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { conversationLabelEvents, conversationLabels, conversations, labelRules, labels, labelRuleVersions, users } from "@/db/schema";
import { getDb } from "@/db/client";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import { isFeatureEnabled, requireFeature } from "@/modules/feature-flags";
import { conversationAccessSql, getConversationForAction, canAccessConversation } from "@/modules/conversations-messages";
import { mapDbError } from "@/modules/shared/db-errors";
import type { Ctx } from "@/modules/shared/context";
import { isHexColor, normalizeName } from "./text";

export const LABELS_FLAG = "labels_pipelines" as const;
export const needLabels = () => requireFeature(LABELS_FLAG);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNIQUE = { labels_name_unique: ["LABEL_NAME_TAKEN", "Nama label sudah dipakai (huruf besar/kecil tidak dibedakan). Gunakan nama lain atau pulihkan label yang diarsipkan."] as [string, string] };

export type LabelDto = {
  id: string; name: string; color: string; description: string | null; status: "aktif" | "arsip"; isSample: boolean;
  usage?: { activeRules: number; rules: number; conversations: number };
};

const mayReadLabels = (ctx: Ctx) =>
  ["label.view", "label.manage", "label.apply", "labelrule.view", "labelrule.manage", "labelrule.simulate"].some((p) => ctx.perms.canAny(p));

function checkFields(i: { name?: string; color?: string; description?: string | null }, partial = false) {
  const out: { name?: string; color?: string; description?: string | null } = {};
  if (!partial || i.name !== undefined) {
    const name = normalizeName(i.name ?? "");
    if (!name || name.length > 60) throw badRequest("Nama label wajib diisi (maks. 60 karakter).", undefined, "VALIDATION_ERROR");
    out.name = name;
  }
  if (i.color !== undefined) {
    if (!isHexColor(i.color)) throw badRequest("Warna harus berformat #RRGGBB.", undefined, "VALIDATION_ERROR");
    out.color = i.color.toLowerCase();
  }
  if (i.description !== undefined) {
    const d = i.description === null ? null : i.description.trim();
    if (d && d.length > 200) throw badRequest("Keterangan maksimal 200 karakter.", undefined, "VALIDATION_ERROR");
    out.description = d || null;
  }
  return out;
}

/** Daftar label. Yang boleh mengelola (cakupan semua channel) juga melihat PEMAKAIAN: berapa aturan (aktif/semua) dan berapa percakapan yang memakainya. */
export async function listLabels(ctx: Ctx, o: { includeArchived?: boolean } = {}): Promise<LabelDto[]> {
  await needLabels();
  if (!mayReadLabels(ctx)) throw forbidden();
  const db = getDb();
  const rows = await db.select().from(labels).where(o.includeArchived ? undefined : eq(labels.status, "aktif")).orderBy(asc(sql`lower(${labels.name})`));
  const dto: LabelDto[] = rows.map((r) => ({ id: r.id, name: r.name, color: r.color, description: r.description, status: r.status as "aktif" | "arsip", isSample: r.isSample }));
  if (ctx.perms.can("label.manage") && dto.length) {
    const ru = (await db.execute(sql`SELECT label_id, count(*)::int AS n, count(*) FILTER (WHERE status = 'aktif')::int AS active FROM label_rules GROUP BY label_id`)).rows as { label_id: string; n: number; active: number }[];
    const cv = (await db.execute(sql`SELECT label_id, count(*)::int AS n FROM conversation_labels WHERE state = 'aktif' GROUP BY label_id`)).rows as { label_id: string; n: number }[];
    for (const d of dto) {
      const r = ru.find((x) => x.label_id === d.id); const c = cv.find((x) => x.label_id === d.id);
      d.usage = { rules: r?.n ?? 0, activeRules: r?.active ?? 0, conversations: c?.n ?? 0 };
    }
  }
  return dto;
}

export async function createLabel(ctx: Ctx, i: { name: string; color?: string; description?: string | null; isSample?: boolean }) {
  await needLabels();
  if (!ctx.perms.can("label.manage")) throw forbidden();
  const v = checkFields({ name: i.name, color: i.color ?? "#64748b", description: i.description ?? null });
  try {
    return await getDb().transaction(async (tx) => {
      const [r] = await tx.insert(labels).values({ name: v.name!, color: v.color!, description: v.description ?? null, isSample: !!i.isSample, createdBy: ctx.user.id, updatedBy: ctx.user.id }).returning({ id: labels.id });
      await writeAudit(tx, { ...auditFor(ctx), action: "label.created", objectType: "label", objectId: r!.id, metadata: { name: v.name, color: v.color } });
      return { id: r!.id };
    });
  } catch (e) { return mapDbError(e, { unique: UNIQUE }); }
}

export async function updateLabel(ctx: Ctx, id: string, i: { name?: string; color?: string; description?: string | null }) {
  await needLabels();
  if (!ctx.perms.can("label.manage")) throw forbidden();
  if (!UUID.test(id)) throw notFound("Label tidak ditemukan.");
  const v = checkFields(i, true);
  try {
    return await getDb().transaction(async (tx) => {
      const [cur] = await tx.select().from(labels).where(eq(labels.id, id)).for("update");
      if (!cur) throw notFound("Label tidak ditemukan.");
      const changed: Record<string, { from: unknown; to: unknown }> = {};
      for (const k of ["name", "color", "description"] as const) if (v[k] !== undefined && v[k] !== cur[k]) changed[k] = { from: cur[k], to: v[k] };
      if (Object.keys(changed).length === 0) return { id, changed: false };
      await tx.update(labels).set({ ...v, updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(labels.id, id));
      await writeAudit(tx, { ...auditFor(ctx), action: "label.updated", objectType: "label", objectId: id, metadata: { changed } });
      return { id, changed: true };
    });
  } catch (e) { return mapDbError(e, { unique: UNIQUE }); }
}

/** Mengarsipkan/memulihkan. Label TIDAK dihapus (riwayat terjaga). Label yang masih dipakai aturan AKTIF tidak dapat diarsipkan — nonaktifkan aturannya dulu. */
export async function setLabelArchived(ctx: Ctx, id: string, archived: boolean) {
  await needLabels();
  if (!ctx.perms.can("label.manage")) throw forbidden();
  if (!UUID.test(id)) throw notFound("Label tidak ditemukan.");
  return getDb().transaction(async (tx) => {
    const [cur] = await tx.select().from(labels).where(eq(labels.id, id)).for("update");
    if (!cur) throw notFound("Label tidak ditemukan.");
    const to = archived ? "arsip" : "aktif";
    if (cur.status === to) return { id, status: to, changed: false };
    if (archived) {
      const used = await tx.select({ id: labelRules.id, name: labelRules.name }).from(labelRules).where(and(eq(labelRules.labelId, id), eq(labelRules.status, "aktif")));
      if (used.length) throw conflict("LABEL_USED_BY_ACTIVE_RULES", `Label masih dipakai ${used.length} aturan aktif (${used.slice(0, 3).map((u) => u.name).join(", ")}). Nonaktifkan aturannya terlebih dahulu.`, { rules: used });
    }
    await tx.update(labels).set({ status: to, updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(labels.id, id));
    await writeAudit(tx, { ...auditFor(ctx), action: archived ? "label.archived" : "label.unarchived", objectType: "label", objectId: id, metadata: { name: cur.name } });
    return { id, status: to, changed: true };
  });
}

// ───────────── Label pada percakapan ─────────────
export type ChatLabel = { id: string; name: string; color: string; archived: boolean; origin: "manual" | "otomatis"; appliedAt: string };

/** Label aktif pada satu percakapan. Perlu akses lihat chat DAN `label.view` pada channel percakapan (atau akses terbatas hasil pengalihan tim). */
export async function listConversationLabels(ctx: Ctx, conversationId: string) {
  await needLabels();
  await getConversationForAction(ctx, conversationId, "label_view");
  const rows = await getDb().select({ id: labels.id, name: labels.name, color: labels.color, status: labels.status, origin: conversationLabels.origin, appliedAt: conversationLabels.appliedAt })
    .from(conversationLabels).innerJoin(labels, eq(labels.id, conversationLabels.labelId))
    .where(and(eq(conversationLabels.conversationId, conversationId), eq(conversationLabels.state, "aktif"))).orderBy(asc(sql`lower(${labels.name})`));
  return { items: rows.map((r): ChatLabel => ({ id: r.id, name: r.name, color: r.color, archived: r.status === "arsip", origin: r.origin as "manual" | "otomatis", appliedAt: r.appliedAt.toISOString() })), canApply: await canAccessConversation(ctx, conversationId, "label") };
}

/** Menambah label (manual). Idempoten: label yang sudah terpasang tidak menambah baris, riwayat, atau audit. Percakapan DIKUNCI agar serial dengan pemrosesan otomatis. */
export async function addConversationLabel(ctx: Ctx, conversationId: string, labelId: string) {
  await needLabels();
  if (!UUID.test(labelId)) throw notFound("Label tidak ditemukan.");
  return getDb().transaction(async (tx) => {
    const conv = await getConversationForAction(ctx, conversationId, "label", { ex: tx, lock: true });
    const [lab] = await tx.select().from(labels).where(eq(labels.id, labelId)).for("share");
    if (!lab) throw notFound("Label tidak ditemukan.");
    if (lab.status !== "aktif") throw conflict("LABEL_ARCHIVED", "Label ini sudah diarsipkan dan tidak dapat dipasang pada chat baru.");
    const [cur] = await tx.select().from(conversationLabels).where(and(eq(conversationLabels.conversationId, conversationId), eq(conversationLabels.labelId, labelId))).for("update");
    if (cur?.state === "aktif") return { changed: false };
    const now = new Date();
    await tx.insert(conversationLabels).values({ conversationId, labelId, channelId: conv.channelId, state: "aktif", origin: "manual", appliedBy: ctx.user.id, appliedAt: now })
      .onConflictDoUpdate({ target: [conversationLabels.conversationId, conversationLabels.labelId], set: { state: "aktif", origin: "manual", appliedBy: ctx.user.id, appliedAt: now, ruleId: null, ruleVersion: null, triggerMessageId: null, removedBy: null, removedAt: null, updatedAt: now } });
    await tx.insert(conversationLabelEvents).values({ conversationId, labelId, channelId: conv.channelId, action: "tambah", origin: "manual", actorId: ctx.user.id, actorLabel: ctx.user.email });
    await writeAudit(tx, { ...auditFor(ctx), action: "conversation.label_added", objectType: "conversation", objectId: conversationId, metadata: { labelId, label: lab.name, channelId: conv.channelId, origin: "manual" } });
    return { changed: true };
  });
}

/** Menghapus label dari chat. Waktu penghapusan (`clock_timestamp()`) dipakai pemrosesan otomatis agar event/job LAMA tidak memasangnya kembali. */
export async function removeConversationLabel(ctx: Ctx, conversationId: string, labelId: string) {
  await needLabels();
  if (!UUID.test(labelId)) throw notFound("Label tidak ditemukan.");
  return getDb().transaction(async (tx) => {
    const conv = await getConversationForAction(ctx, conversationId, "label", { ex: tx, lock: true });
    const [cur] = await tx.select().from(conversationLabels).where(and(eq(conversationLabels.conversationId, conversationId), eq(conversationLabels.labelId, labelId))).for("update");
    if (!cur || cur.state !== "aktif") return { changed: false };
    const [lab] = await tx.select({ name: labels.name }).from(labels).where(eq(labels.id, labelId));
    await tx.update(conversationLabels).set({ state: "dihapus", removedBy: ctx.user.id, removedAt: sql`clock_timestamp()`, updatedAt: new Date() }).where(and(eq(conversationLabels.conversationId, conversationId), eq(conversationLabels.labelId, labelId)));
    await tx.insert(conversationLabelEvents).values({ conversationId, labelId, channelId: conv.channelId, action: "hapus", origin: "manual", actorId: ctx.user.id, actorLabel: ctx.user.email });
    await writeAudit(tx, { ...auditFor(ctx), action: "conversation.label_removed", objectType: "conversation", objectId: conversationId, metadata: { labelId, label: lab?.name, channelId: conv.channelId, origin: "manual" } });
    return { changed: true };
  });
}

/** Riwayat label chat: label, aksi, asal (manual/otomatis), pengguna, waktu; untuk otomatis juga ID dan versi aturan. Tanpa isi pesan. */
export async function listConversationLabelHistory(ctx: Ctx, conversationId: string) {
  await needLabels();
  await getConversationForAction(ctx, conversationId, "label_view");
  const rows = await getDb().select({
    id: conversationLabelEvents.id, action: conversationLabelEvents.action, origin: conversationLabelEvents.origin, at: conversationLabelEvents.createdAt, channelId: conversationLabelEvents.channelId,
    label: labels.name, color: labels.color, actor: users.name, actorLabel: conversationLabelEvents.actorLabel, ruleId: conversationLabelEvents.ruleId, ruleVersion: conversationLabelEvents.ruleVersion,
    ruleName: sql<string | null>`(SELECT v.snapshot ->> 'name' FROM ${labelRuleVersions} v WHERE v.rule_id = ${conversationLabelEvents.ruleId} AND v.version = ${conversationLabelEvents.ruleVersion})`,
  }).from(conversationLabelEvents).innerJoin(labels, eq(labels.id, conversationLabelEvents.labelId)).leftJoin(users, eq(users.id, conversationLabelEvents.actorId))
    .where(eq(conversationLabelEvents.conversationId, conversationId)).orderBy(desc(conversationLabelEvents.id)).limit(100);
  return { items: rows.map((r) => ({ id: r.id, action: r.action, origin: r.origin, label: r.label, color: r.color, actor: r.actor ?? r.actorLabel ?? "sistem", ruleId: r.ruleId, ruleVersion: r.ruleVersion, ruleName: r.ruleName, channelId: r.channelId, at: r.at.toISOString() })) };
}

// ───────────── Pembantu untuk inbox (daftar/detail/umpan perubahan) ─────────────
export type LabelChip = { id: string; name: string; color: string; archived: boolean };

/** Label aktif untuk sekumpulan percakapan (satu kueri). Hanya yang lolos akses percakapan + `label.view`; fitur mati ⇒ kosong. */
export async function labelChipsFor(ctx: Ctx, conversationIds: string[]): Promise<Map<string, LabelChip[]>> {
  const out = new Map<string, LabelChip[]>();
  const ids = conversationIds.filter((i) => UUID.test(i));
  if (!ids.length || !(await isFeatureEnabled(LABELS_FLAG))) return out;
  const access = await conversationAccessSql(ctx, "label_view");
  const rows = (await getDb().execute(sql`
    SELECT cl.conversation_id AS cid, l.id, l.name, l.color, l.status
    FROM conversation_labels cl JOIN labels l ON l.id = cl.label_id JOIN conversations ON conversations.id = cl.conversation_id
    WHERE cl.state = 'aktif' AND cl.conversation_id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) AND ${access}
    ORDER BY lower(l.name)`)).rows as { cid: string; id: string; name: string; color: string; status: string }[];
  for (const r of rows) { const a = out.get(r.cid) ?? []; a.push({ id: r.id, name: r.name, color: r.color, archived: r.status === "arsip" }); out.set(r.cid, a); }
  return out;
}

/** Fragmen WHERE (tabel `conversations`) untuk filter label di inbox. Hanya percakapan yang boleh DILIHAT labelnya; fitur mati ⇒ tidak ada hasil. */
export async function labelFilterSql(ctx: Ctx, labelId: string): Promise<SQL> {
  if (!UUID.test(labelId) || !(await isFeatureEnabled(LABELS_FLAG))) return sql`false`;
  const access = await conversationAccessSql(ctx, "label_view");
  return sql`(${access} AND EXISTS (SELECT 1 FROM conversation_labels fl WHERE fl.conversation_id = ${conversations.id} AND fl.label_id = ${labelId}::uuid AND fl.state = 'aktif'))`;
}

export async function labelsByIds(ids: string[]) {
  if (!ids.length) return [];
  return getDb().select().from(labels).where(inArray(labels.id, ids));
}
