/**
 * Data pipeline (item): daftar/filter/cari/urut/halaman, buat (dari halaman atau dari chat), ubah dengan DETEKSI KONFLIK, arsip, relasi chat, riwayat.
 *
 * Akses (ADR-0012; kontrak inti #1):
 *  • Izin `pipeline.view/create/update/archive` bercakupan channel dan diperiksa terhadap `channel_id` data. Data TANPA channel (tanpa chat) memerlukan cakupan SEMUA channel.
 *  • Pengguna yang boleh melihat data pipeline TETAPI tidak berizin pada channel chat terkait hanya melihat data pipeline-nya: TANPA isi chat, identitas pelanggan, ID percakapan, atau ringkasan pesan.
 *    Berlaku sama untuk daftar, pencarian (hanya judul/deskripsi data itu sendiri), jumlah, dan API: kondisi akses dipakai SATU kali pada kueri yang sama.
 *  • Relasi ke chat = ID percakapan (bukan salinan nama pelanggan). Perubahan status/PIC/dll TIDAK menyentuh relasi; mengubah relasi hanya lewat `setItemChat` yang eksplisit.
 * Pembaruan bersamaan: setiap perubahan wajib menyertakan `expectedVersion`; versi tidak cocok ⇒ 409 `VERSION_CONFLICT` beserta data terbaru — tidak ada penimpaan diam-diam (database juga menolak UPDATE tanpa kenaikan versi, TE018).
 */
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { channels, pipelineItemEvents, pipelineItems, pipelineOptions, pipelineStatuses, pipelines, users } from "@/db/schema";
import { getDb, pgErrorCode, PG_ERR, type Executor } from "@/db/client";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import { conversationAccessSql, getConversationForAction } from "@/modules/conversations-messages";
import { mapDbError } from "@/modules/shared/db-errors";
import type { Ctx } from "@/modules/shared/context";
import { UUID, needPipelines } from "./flag";

export const PRIORITIES = ["tidak_ada", "rendah", "sedang", "tinggi"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { tidak_ada: "Tidak ada", rendah: "Rendah", sedang: "Sedang", tinggi: "Tinggi" };
const SORTS = {
  dibuat: sql`i.created_at`, diubah: sql`i.updated_at`, tenggat: sql`(i.due_date + COALESCE(i.due_time, time '23:59:59'))`, status: sql`s.position`, judul: sql`lower(i.title)`, nilai: sql`i.value_idr`,
  prioritas: sql`CASE i.priority WHEN 'tinggi' THEN 3 WHEN 'sedang' THEN 2 WHEN 'rendah' THEN 1 ELSE 0 END`,
} as const;
export type SortKey = keyof typeof SORTS;
export const SORT_KEYS = Object.keys(SORTS) as SortKey[];

export type ItemDto = {
  id: string; pipelineId: string; pipelineName: string; pipelineKind: "umum" | "komplain"; statusId: string; statusName: string; statusCategory: "terbuka" | "menang" | "gagal";
  title: string; description: string | null; priority: Priority; priorityLabel: string;
  /** Tanggal (YYYY-MM-DD, Asia/Jakarta) dan jam (HH:MM) opsional. Tanggal tanpa jam tetap berarti "sepanjang hari itu". Kosong = ditandai jelas oleh UI. */
  dueDate: string | null; dueTime: string | null; overdue: boolean;
  assigneeId: string | null; assigneeName: string | null; channelId: string | null; channelName: string | null; valueIdr: number | null;
  failReasonId: string | null; failReason: string | null; complaintCategoryId: string | null; complaintCategory: string | null;
  /** Sumber lead (hanya baca; dari percakapan): kategori kasar saja, tanpa tajuk/URL iklan. NULL = data tanpa chat. */
  leadSource: "referral" | "tanpa_referral" | null;
  /** `accessible=false` ⇒ TIDAK ada ID percakapan, nama, atau ringkasan: hanya penanda bahwa data ini terkait sebuah chat. */
  chat: { linked: boolean; accessible: boolean; conversationId: string | null; contactName: string | null };
  version: number; createdAt: string; updatedAt: string; closedAt: string | null; archivedAt: string | null;
  can: { update: boolean; archive: boolean };
};

const may = (ctx: Ctx, perm: string, channelId: string | null) => (channelId ? ctx.perms.can(perm, channelId) : ctx.perms.can(perm));
const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const validTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const norm = (s: unknown) => (typeof s === "string" ? s.normalize("NFC").replace(/\s+/g, " ").trim() : "");

async function allChannelIds(ex: Executor): Promise<string[]> { return (await ex.select({ id: channels.id }).from(channels)).map((c) => c.id); }

/** Fragmen WHERE (alias `i`) untuk data yang boleh diakses `perm`: channel berizin, ditambah data tanpa channel bila pengguna berizin di semua channel. */
async function visibleSql(ctx: Ctx, perm: string, ex: Executor): Promise<SQL> {
  const ids = (await allChannelIds(ex)).filter((id) => ctx.perms.can(perm, id));
  const byChannel = ids.length ? sql`i.channel_id IN (${sql.join(ids.map((x) => sql`${x}::uuid`), sql`, `)})` : sql`false`;
  return ctx.perms.can(perm) ? sql`(${byChannel} OR i.channel_id IS NULL)` : sql`(${byChannel})`;
}

const SELECT = (access: SQL) => sql`
  SELECT i.id, i.pipeline_id, p.name AS pipeline_name, p.kind AS pipeline_kind, i.status_id, s.name AS status_name, s.category AS status_category,
    i.title, i.description, i.priority, i.due_date::text AS due_date, to_char(i.due_time, 'HH24:MI') AS due_time,
    CASE WHEN i.due_date IS NULL OR s.category <> 'terbuka' OR i.archived_at IS NOT NULL THEN false
      ELSE ((i.due_date + COALESCE(i.due_time, time '23:59:59')) AT TIME ZONE 'Asia/Jakarta') < now() END AS overdue,
    i.assignee_id, u.name AS assignee_name, i.channel_id, ch.name AS channel_name, i.value_idr, i.fail_reason_id, fr.name AS fail_reason_name, i.complaint_category_id, cc.name AS complaint_category_name,
    i.version, i.created_at, i.updated_at, i.closed_at, i.archived_at, (i.conversation_id IS NOT NULL) AS has_chat, cv.id AS accessible_conversation_id, cv.display_name AS contact_name,
    CASE WHEN i.conversation_id IS NULL THEN NULL WHEN EXISTS (SELECT 1 FROM lead_sources ls WHERE ls.conversation_id = i.conversation_id) THEN 'referral' ELSE 'tanpa_referral' END AS lead_source
  FROM pipeline_items i JOIN pipelines p ON p.id = i.pipeline_id JOIN pipeline_statuses s ON s.id = i.status_id
  LEFT JOIN users u ON u.id = i.assignee_id LEFT JOIN channels ch ON ch.id = i.channel_id
  LEFT JOIN pipeline_options fr ON fr.id = i.fail_reason_id LEFT JOIN pipeline_options cc ON cc.id = i.complaint_category_id
  LEFT JOIN LATERAL (SELECT conversations.id, ct.display_name FROM conversations JOIN contacts ct ON ct.id = conversations.contact_id
    WHERE conversations.id = i.conversation_id AND ${access}) cv ON true`;

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
function toDto(ctx: Ctx, r: Row): ItemDto {
  const channelId = (r.channel_id as string | null) ?? null;
  const accessible = !!r.accessible_conversation_id;
  return {
    id: r.id as string, pipelineId: r.pipeline_id as string, pipelineName: r.pipeline_name as string, pipelineKind: r.pipeline_kind as "umum" | "komplain", statusId: r.status_id as string,
    statusName: r.status_name as string, statusCategory: r.status_category as ItemDto["statusCategory"], title: r.title as string, description: (r.description as string | null) ?? null,
    priority: r.priority as Priority, priorityLabel: PRIORITY_LABEL[r.priority as Priority], dueDate: (r.due_date as string | null) ?? null, dueTime: (r.due_time as string | null) ?? null, overdue: !!r.overdue,
    assigneeId: (r.assignee_id as string | null) ?? null, assigneeName: (r.assignee_name as string | null) ?? null, channelId, channelName: (r.channel_name as string | null) ?? null,
    valueIdr: r.value_idr === null || r.value_idr === undefined ? null : Number(r.value_idr), failReasonId: (r.fail_reason_id as string | null) ?? null, failReason: (r.fail_reason_name as string | null) ?? null,
    complaintCategoryId: (r.complaint_category_id as string | null) ?? null, complaintCategory: (r.complaint_category_name as string | null) ?? null, leadSource: (r.lead_source as ItemDto["leadSource"]) ?? null,
    chat: { linked: !!r.has_chat, accessible, conversationId: accessible ? (r.accessible_conversation_id as string) : null, contactName: accessible ? ((r.contact_name as string | null) ?? null) : null },
    version: Number(r.version), createdAt: iso(r.created_at) as string, updatedAt: iso(r.updated_at) as string, closedAt: iso(r.closed_at), archivedAt: iso(r.archived_at),
    can: { update: may(ctx, "pipeline.update", channelId), archive: may(ctx, "pipeline.archive", channelId) },
  };
}

async function loadDto(ctx: Ctx, ex: Executor, id: string, opts: { lock?: boolean } = {}): Promise<ItemDto> {
  if (!UUID.test(id)) throw notFound("Data pipeline tidak ditemukan.");
  const access = await conversationAccessSql(ctx, "view", ex);
  const vis = await visibleSql(ctx, "pipeline.view", ex);
  if (opts.lock) await ex.execute(sql`SELECT 1 FROM pipeline_items WHERE id = ${id}::uuid FOR UPDATE`);
  const rows = (await ex.execute(sql`${SELECT(access)} WHERE i.id = ${id}::uuid AND ${vis}`)).rows as Row[];
  if (!rows[0]) throw notFound("Data pipeline tidak ditemukan.");
  return toDto(ctx, rows[0]);
}

export const getItem = async (ctx: Ctx, id: string) => { await needPipelines(); return loadDto(ctx, getDb(), id); };

export type ListQuery = {
  pipelineId?: string; conversationId?: string; statusId?: string; category?: "terbuka" | "menang" | "gagal"; priority?: Priority; assignee?: "me" | "none" | string; channelId?: string;
  due?: "lewat" | "hari_ini" | "7_hari" | "kosong"; dueFrom?: string; dueTo?: string; q?: string; archived?: "tidak" | "ya" | "semua"; hasChat?: "ya" | "tidak";
  sort?: SortKey; dir?: "asc" | "desc"; page?: number; perPage?: number;
};
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Daftar + jumlah dari SATU kondisi (akses + filter) — jumlah tidak dapat berbeda dari isi daftar. Pencarian hanya pada judul/deskripsi data itu sendiri. */
export async function listItems(ctx: Ctx, f: ListQuery = {}) {
  await needPipelines();
  if (!ctx.perms.canAny("pipeline.view")) throw forbidden();
  const db = getDb();
  const w: SQL[] = [await visibleSql(ctx, "pipeline.view", db)];
  if (f.pipelineId) w.push(UUID.test(f.pipelineId) ? sql`i.pipeline_id = ${f.pipelineId}::uuid` : sql`false`);
  if (f.conversationId) w.push(UUID.test(f.conversationId) ? sql`i.conversation_id = ${f.conversationId}::uuid` : sql`false`);
  if (f.statusId) w.push(UUID.test(f.statusId) ? sql`i.status_id = ${f.statusId}::uuid` : sql`false`);
  if (f.category) w.push(sql`s.category = ${f.category}`);
  if (f.priority) w.push(sql`i.priority = ${f.priority}`);
  if (f.channelId) w.push(UUID.test(f.channelId) ? sql`i.channel_id = ${f.channelId}::uuid` : sql`false`);
  if (f.assignee === "me") w.push(sql`i.assignee_id = ${ctx.user.id}::uuid`);
  else if (f.assignee === "none") w.push(sql`i.assignee_id IS NULL`);
  else if (f.assignee) w.push(UUID.test(f.assignee) ? sql`i.assignee_id = ${f.assignee}::uuid` : sql`false`);
  const today = sql`(now() AT TIME ZONE 'Asia/Jakarta')::date`;
  if (f.due === "kosong") w.push(sql`i.due_date IS NULL`);
  else if (f.due === "lewat") w.push(sql`(i.due_date IS NOT NULL AND s.category = 'terbuka' AND ((i.due_date + COALESCE(i.due_time, time '23:59:59')) AT TIME ZONE 'Asia/Jakarta') < now())`);
  else if (f.due === "hari_ini") w.push(sql`i.due_date = ${today}`);
  else if (f.due === "7_hari") w.push(sql`(i.due_date >= ${today} AND i.due_date <= ${today} + 7)`);
  if (f.dueFrom && validDate(f.dueFrom)) w.push(sql`i.due_date >= ${f.dueFrom}::date`);
  if (f.dueTo && validDate(f.dueTo)) w.push(sql`i.due_date <= ${f.dueTo}::date`);
  if (f.hasChat === "ya") w.push(sql`i.conversation_id IS NOT NULL`); else if (f.hasChat === "tidak") w.push(sql`i.conversation_id IS NULL`);
  const arch = f.archived ?? "tidak";
  if (arch === "tidak") w.push(sql`i.archived_at IS NULL`); else if (arch === "ya") w.push(sql`i.archived_at IS NOT NULL`);
  const q = f.q?.trim().slice(0, 100);
  if (q) w.push(sql`(i.title ILIKE ${`%${likeEscape(q)}%`} ESCAPE '\\' OR i.description ILIKE ${`%${likeEscape(q)}%`} ESCAPE '\\')`);
  const where = sql.join(w, sql` AND `);
  const perPage = Math.min(Math.max(Math.trunc(f.perPage ?? 25), 1), 100);
  const page = Math.max(Math.trunc(f.page ?? 1), 1);
  const dir = f.dir === "desc" ? sql`DESC` : sql`ASC`;
  const order = SORTS[f.sort && f.sort in SORTS ? f.sort : "dibuat"];
  const defaultDir = !f.dir && (!f.sort || f.sort === "dibuat" || f.sort === "diubah") ? sql`DESC` : dir;
  const [tot] = (await db.execute(sql`SELECT count(*)::int AS n FROM pipeline_items i JOIN pipeline_statuses s ON s.id = i.status_id WHERE ${where}`)).rows as { n: number }[];
  const rows = (await db.execute(sql`${SELECT(await conversationAccessSql(ctx, "view", db))} WHERE ${where} ORDER BY ${order} ${defaultDir} NULLS LAST, i.id DESC LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`)).rows as Row[];
  return { items: rows.map((r) => toDto(ctx, r)), total: tot?.n ?? 0, page, perPage };
}

// ───────────── Validasi + operasi tulis ─────────────
export type ItemFields = {
  title?: string; description?: string | null; statusId?: string; priority?: Priority; dueDate?: string | null; dueTime?: string | null; assigneeId?: string | null;
  valueIdr?: number | null; failReasonId?: string | null; complaintCategoryId?: string | null;
};

async function pickOption(tx: Executor, id: string, pipelineId: string, kind: "alasan_gagal" | "kategori_keluhan", allowArchivedId: string | null) {
  if (!UUID.test(id)) throw badRequest("Pilihan tidak valid.", undefined, "VALIDATION_ERROR");
  const [o] = await tx.select().from(pipelineOptions).where(eq(pipelineOptions.id, id));
  if (!o || o.pipelineId !== pipelineId || o.kind !== kind) throw badRequest(kind === "alasan_gagal" ? "Alasan gagal tidak sah untuk pipeline ini." : "Kategori keluhan tidak sah untuk pipeline ini.", undefined, "OPTION_INVALID");
  if (o.status !== "aktif" && o.id !== allowArchivedId) throw badRequest("Pilihan ini sudah diarsipkan.", undefined, "OPTION_ARCHIVED");
  return o;
}

async function pickAssignee(tx: Executor, id: string) {
  if (!UUID.test(id)) throw badRequest("PIC tidak valid.", undefined, "VALIDATION_ERROR");
  const [u] = await tx.select({ id: users.id, name: users.name, status: users.status }).from(users).where(eq(users.id, id));
  if (!u || u.status !== "active") throw badRequest("PIC harus pengguna yang aktif.", undefined, "ASSIGNEE_INVALID");
  return u;
}

function checkScalars(f: ItemFields) {
  if (f.title !== undefined) { const t = norm(f.title); if (!t || t.length > 200) throw badRequest("Judul wajib diisi (maks. 200 karakter).", undefined, "VALIDATION_ERROR"); }
  if (f.description !== undefined && f.description !== null && f.description.length > 4000) throw badRequest("Deskripsi maksimal 4000 karakter.", undefined, "VALIDATION_ERROR");
  if (f.priority !== undefined && !PRIORITIES.includes(f.priority)) throw badRequest("Prioritas tidak dikenal.", undefined, "VALIDATION_ERROR");
  if (f.dueDate !== undefined && f.dueDate !== null && !validDate(f.dueDate)) throw badRequest("Tenggat harus berformat YYYY-MM-DD.", undefined, "VALIDATION_ERROR");
  if (f.dueTime !== undefined && f.dueTime !== null && !validTime(f.dueTime)) throw badRequest("Jam tenggat harus berformat HH:MM.", undefined, "VALIDATION_ERROR");
  if (f.valueIdr !== undefined && f.valueIdr !== null && (!Number.isSafeInteger(f.valueIdr) || f.valueIdr < 0)) throw badRequest("Nilai (Rp) harus bilangan bulat tidak negatif.", undefined, "VALIDATION_ERROR");
}

const mapItemDbError = (e: unknown): never => {
  const code = pgErrorCode(e);
  if (code === PG_ERR.FAIL_REASON_REQUIRED) throw badRequest("Alasan gagal wajib diisi saat status berkategori Gagal.", undefined, "FAIL_REASON_REQUIRED");
  if (code === PG_ERR.PIPELINE_REF_INVALID) throw badRequest("Rujukan data tidak sah (status/pilihan/chat tidak cocok dengan pipeline atau channel).", undefined, "REFERENCE_INVALID");
  if (code === PG_ERR.VERSION_BUMP_REQUIRED) throw conflict("VERSION_CONFLICT", "Data ini baru saja diubah. Muat ulang lalu coba lagi.");
  return mapDbError(e);
};

export type CreateInput = ItemFields & { pipelineId: string; title: string; conversationId?: string | null; channelId?: string | null };

/** Membuat data. Dengan `conversationId` (dari chat): akses ke chat + `pipeline.create` diperiksa lewat aturan akses percakapan; channel data = channel chat. Tanpa chat: channel opsional. */
export async function createItem(ctx: Ctx, i: CreateInput) {
  await needPipelines();
  checkScalars(i);
  if (!UUID.test(i.pipelineId)) throw badRequest("Pipeline tidak valid.", undefined, "VALIDATION_ERROR");
  try {
    const id = await getDb().transaction(async (tx) => {
      let channelId: string | null = null;
      let conversationId: string | null = null;
      if (i.conversationId) {
        const conv = await getConversationForAction(ctx, i.conversationId, "pipeline", { ex: tx });
        channelId = conv.channelId; conversationId = conv.id;
      } else {
        channelId = i.channelId ?? null;
        if (channelId) { if (!UUID.test(channelId)) throw badRequest("Channel tidak valid.", undefined, "VALIDATION_ERROR"); const [c] = await tx.select({ id: channels.id }).from(channels).where(eq(channels.id, channelId)); if (!c) throw badRequest("Channel tidak ditemukan.", undefined, "CHANNEL_INVALID"); }
        if (!may(ctx, "pipeline.create", channelId)) throw forbidden();
      }
      const [p] = await tx.select().from(pipelines).where(eq(pipelines.id, i.pipelineId));
      if (!p) throw notFound("Pipeline tidak ditemukan.");
      if (p.status !== "aktif") throw conflict("PIPELINE_ARCHIVED", "Pipeline ini sudah diarsipkan; data baru tidak dapat dibuat di dalamnya.");
      let st;
      if (i.statusId) {
        [st] = await tx.select().from(pipelineStatuses).where(eq(pipelineStatuses.id, i.statusId));
        if (!st || st.pipelineId !== p.id || st.status !== "aktif") throw badRequest("Status tidak sah untuk pipeline ini.", undefined, "STATUS_INVALID");
      } else {
        [st] = await tx.select().from(pipelineStatuses).where(and(eq(pipelineStatuses.pipelineId, p.id), eq(pipelineStatuses.category, "terbuka"), eq(pipelineStatuses.status, "aktif"))).orderBy(pipelineStatuses.position).limit(1);
        if (!st) throw conflict("NO_OPEN_STATUS", "Pipeline ini belum memiliki status Terbuka.");
      }
      let failId: string | null = null;
      if (st.category === "gagal") {
        if (!i.failReasonId) throw badRequest("Alasan gagal wajib diisi saat status berkategori Gagal.", undefined, "FAIL_REASON_REQUIRED");
        failId = (await pickOption(tx, i.failReasonId, p.id, "alasan_gagal", null)).id;
      }
      let catId: string | null = null;
      if (i.complaintCategoryId) {
        if (p.kind !== "komplain") throw badRequest("Kategori keluhan hanya untuk pipeline jenis komplain.", undefined, "VALIDATION_ERROR");
        catId = (await pickOption(tx, i.complaintCategoryId, p.id, "kategori_keluhan", null)).id;
      }
      const pic = i.assigneeId ? await pickAssignee(tx, i.assigneeId) : null;
      const [r] = await tx.insert(pipelineItems).values({
        pipelineId: p.id, statusId: st.id, title: norm(i.title), description: i.description?.trim() || null, priority: i.priority ?? "tidak_ada", dueDate: i.dueDate ?? null, dueTime: i.dueDate ? (i.dueTime ?? null) : null,
        assigneeId: pic?.id ?? null, conversationId, channelId, valueIdr: i.valueIdr ?? null, failReasonId: failId, complaintCategoryId: catId, createdBy: ctx.user.id, updatedBy: ctx.user.id,
      }).returning({ id: pipelineItems.id });
      await tx.insert(pipelineItemEvents).values({ itemId: r!.id, action: "dibuat", itemVersion: 1, actorId: ctx.user.id, changes: { pipeline: p.name, status: st.name, priority: i.priority ?? "tidak_ada", assignee: pic ? { id: pic.id, name: pic.name } : null, dariChat: !!conversationId } });
      await writeAudit(tx, { ...auditFor(ctx), action: "pipeline_item.created", objectType: "pipeline_item", objectId: r!.id, metadata: { pipelineId: p.id, status: st.name, channelId, conversationLinked: !!conversationId, assigneeId: pic?.id ?? null } });
      return r!.id;
    });
    return { id, item: await loadDto(ctx, getDb(), id) };
  } catch (e) { return mapItemDbError(e); }
}

/**
 * Mengubah data. `expectedVersion` WAJIB. Hanya bidang yang ada pada `patch` yang berubah (`undefined` = tidak disentuh); relasi chat TIDAK dapat diubah di sini.
 * Pindah ke status berkategori Gagal mewajibkan alasan gagal; meninggalkan Gagal membersihkan alasan gagal.
 */
export async function updateItem(ctx: Ctx, id: string, expectedVersion: number, patch: ItemFields) {
  await needPipelines();
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) throw badRequest("Versi data wajib disertakan (expectedVersion).", undefined, "VALIDATION_ERROR");
  checkScalars(patch);
  try {
    const out = await getDb().transaction(async (tx) => {
      const cur = await loadDto(ctx, tx, id, { lock: true });
      if (!may(ctx, "pipeline.update", cur.channelId)) throw forbidden();
      if (cur.archivedAt) throw conflict("ITEM_ARCHIVED", "Data ini sudah diarsipkan. Pulihkan dari arsip sebelum mengubahnya.");
      if (cur.version !== expectedVersion) {
        const [who] = await tx.select({ name: users.name }).from(pipelineItems).leftJoin(users, eq(users.id, pipelineItems.updatedBy)).where(eq(pipelineItems.id, id));
        throw conflict("VERSION_CONFLICT", "Data ini sudah diubah pengguna lain. Muat ulang untuk melihat versi terbaru; perubahan Anda belum disimpan.", { currentVersion: cur.version, yourVersion: expectedVersion, updatedAt: cur.updatedAt, updatedBy: who?.name ?? null, current: cur });
      }
      const set: Partial<typeof pipelineItems.$inferInsert> = {};
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      const note = (k: string, from: unknown, to: unknown) => { if (JSON.stringify(from) !== JSON.stringify(to)) changes[k] = { from, to }; };
      if (patch.title !== undefined && norm(patch.title) !== cur.title) { set.title = norm(patch.title); note("judul", "(diubah)", "(diubah)"); }
      if (patch.description !== undefined && (patch.description?.trim() || null) !== cur.description) { set.description = patch.description?.trim() || null; note("deskripsi", "(diubah)", "(diubah)"); }
      if (patch.priority !== undefined && patch.priority !== cur.priority) { set.priority = patch.priority; note("prioritas", cur.priority, patch.priority); }
      if (patch.dueDate !== undefined || patch.dueTime !== undefined) {
        const dd = patch.dueDate === undefined ? cur.dueDate : patch.dueDate;
        const dt = dd ? (patch.dueTime === undefined ? cur.dueTime : patch.dueTime) : null;
        if (dd !== cur.dueDate || dt !== cur.dueTime) { set.dueDate = dd; set.dueTime = dt; note("tenggat", { date: cur.dueDate, time: cur.dueTime }, { date: dd, time: dt }); }
      }
      if (patch.valueIdr !== undefined && (patch.valueIdr ?? null) !== cur.valueIdr) { set.valueIdr = patch.valueIdr ?? null; note("nilai", cur.valueIdr, patch.valueIdr ?? null); }
      if (patch.assigneeId !== undefined && (patch.assigneeId ?? null) !== cur.assigneeId) {
        const pic = patch.assigneeId ? await pickAssignee(tx, patch.assigneeId) : null;
        set.assigneeId = pic?.id ?? null; note("pic", cur.assigneeId ? { id: cur.assigneeId, name: cur.assigneeName } : null, pic ? { id: pic.id, name: pic.name } : null);
      }
      // Status → menentukan alasan gagal / penutupan
      let targetStatus = { id: cur.statusId, name: cur.statusName, category: cur.statusCategory };
      if (patch.statusId !== undefined && patch.statusId !== cur.statusId) {
        if (!UUID.test(patch.statusId)) throw badRequest("Status tidak valid.", undefined, "VALIDATION_ERROR");
        const [st] = await tx.select().from(pipelineStatuses).where(eq(pipelineStatuses.id, patch.statusId));
        if (!st || st.pipelineId !== cur.pipelineId || st.status !== "aktif") throw badRequest("Status tidak sah untuk pipeline ini.", undefined, "STATUS_INVALID");
        targetStatus = { id: st.id, name: st.name, category: st.category as ItemDto["statusCategory"] };
        set.statusId = st.id; note("status", { id: cur.statusId, name: cur.statusName }, { id: st.id, name: st.name });
      }
      const failWanted = patch.failReasonId !== undefined ? patch.failReasonId : cur.failReasonId;
      if (targetStatus.category === "gagal") {
        if (!failWanted) throw badRequest("Alasan gagal wajib diisi saat status berkategori Gagal.", undefined, "FAIL_REASON_REQUIRED");
        if (failWanted !== cur.failReasonId) { await pickOption(tx, failWanted, cur.pipelineId, "alasan_gagal", cur.failReasonId); set.failReasonId = failWanted; note("alasan_gagal", cur.failReasonId, failWanted); }
      } else if (cur.failReasonId) { set.failReasonId = null; note("alasan_gagal", cur.failReasonId, null); }
      if (patch.complaintCategoryId !== undefined && (patch.complaintCategoryId ?? null) !== cur.complaintCategoryId) {
        if (patch.complaintCategoryId) {
          if (cur.pipelineKind !== "komplain") throw badRequest("Kategori keluhan hanya untuk pipeline jenis komplain.", undefined, "VALIDATION_ERROR");
          await pickOption(tx, patch.complaintCategoryId, cur.pipelineId, "kategori_keluhan", cur.complaintCategoryId);
        }
        set.complaintCategoryId = patch.complaintCategoryId ?? null; note("kategori_keluhan", cur.complaintCategoryId, patch.complaintCategoryId ?? null);
      }
      if (Object.keys(changes).length === 0) return { id, changed: false };
      const version = cur.version + 1;
      await tx.update(pipelineItems).set({ ...set, version, updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(pipelineItems.id, id));
      await tx.insert(pipelineItemEvents).values({ itemId: id, action: "diubah", itemVersion: version, actorId: ctx.user.id, changes });
      await writeAudit(tx, { ...auditFor(ctx), action: "pipeline_item.updated", objectType: "pipeline_item", objectId: id, metadata: { version, fields: Object.keys(changes), ...(changes.status ? { status: changes.status } : {}), ...(changes.prioritas ? { prioritas: changes.prioritas } : {}), ...(changes.pic ? { pic: changes.pic } : {}), ...(changes.tenggat ? { tenggat: changes.tenggat } : {}), ...(changes.nilai ? { nilai: changes.nilai } : {}) } });
      return { id, changed: true };
    });
    return { ...out, item: await loadDto(ctx, getDb(), id) };
  } catch (e) { return mapItemDbError(e); }
}

/** Arsip / pulihkan (`pipeline.archive`). Data tidak dihapus; relasi chat dan riwayat tetap. */
export async function setItemArchived(ctx: Ctx, id: string, expectedVersion: number, archived: boolean) {
  await needPipelines();
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) throw badRequest("Versi data wajib disertakan (expectedVersion).", undefined, "VALIDATION_ERROR");
  try {
    await getDb().transaction(async (tx) => {
      const cur = await loadDto(ctx, tx, id, { lock: true });
      if (!may(ctx, "pipeline.archive", cur.channelId)) throw forbidden();
      if (cur.version !== expectedVersion) throw conflict("VERSION_CONFLICT", "Data ini sudah diubah pengguna lain. Muat ulang untuk melihat versi terbaru.", { currentVersion: cur.version, current: cur });
      if (!!cur.archivedAt === archived) return;
      const version = cur.version + 1;
      await tx.update(pipelineItems).set({ archivedAt: archived ? new Date() : null, archivedBy: archived ? ctx.user.id : null, version, updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(pipelineItems.id, id));
      await tx.insert(pipelineItemEvents).values({ itemId: id, action: archived ? "arsip" : "buka_arsip", itemVersion: version, actorId: ctx.user.id, changes: {} });
      await writeAudit(tx, { ...auditFor(ctx), action: archived ? "pipeline_item.archived" : "pipeline_item.unarchived", objectType: "pipeline_item", objectId: id, metadata: { version } });
    });
    return { item: await loadDto(ctx, getDb(), id) };
  } catch (e) { return mapItemDbError(e); }
}

/**
 * Mengaitkan/melepas chat — satu-satunya jalan mengubah relasi. Mengaitkan: pengguna harus boleh MELIHAT chat itu; channel chat harus sama dengan channel data (atau data belum punya channel).
 * Melepas tidak mengubah channel data (izin tetap mengikuti channel).
 */
export async function setItemChat(ctx: Ctx, id: string, expectedVersion: number, conversationId: string | null) {
  await needPipelines();
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) throw badRequest("Versi data wajib disertakan (expectedVersion).", undefined, "VALIDATION_ERROR");
  try {
    await getDb().transaction(async (tx) => {
      const cur = await loadDto(ctx, tx, id, { lock: true });
      if (!may(ctx, "pipeline.update", cur.channelId)) throw forbidden();
      if (cur.archivedAt) throw conflict("ITEM_ARCHIVED", "Data ini sudah diarsipkan. Pulihkan dari arsip sebelum mengubahnya.");
      if (cur.version !== expectedVersion) throw conflict("VERSION_CONFLICT", "Data ini sudah diubah pengguna lain. Muat ulang untuk melihat versi terbaru.", { currentVersion: cur.version, current: cur });
      let channelId = cur.channelId;
      let convId: string | null = null;
      if (conversationId) {
        const conv = await getConversationForAction(ctx, conversationId, "view", { ex: tx });
        if (cur.channelId && conv.channelId !== cur.channelId) throw conflict("CHANNEL_MISMATCH", "Chat berada di channel yang berbeda dari data pipeline ini.");
        if (!may(ctx, "pipeline.update", conv.channelId)) throw forbidden();
        channelId = conv.channelId; convId = conv.id;
      }
      const [raw] = await tx.select({ cid: pipelineItems.conversationId }).from(pipelineItems).where(eq(pipelineItems.id, id));
      if ((raw?.cid ?? null) === convId) return;
      const version = cur.version + 1;
      await tx.update(pipelineItems).set({ conversationId: convId, channelId, version, updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(pipelineItems.id, id));
      await tx.insert(pipelineItemEvents).values({ itemId: id, action: "relasi_chat", itemVersion: version, actorId: ctx.user.id, changes: { chat: { from: raw?.cid ?? null, to: convId } } });
      await writeAudit(tx, { ...auditFor(ctx), action: convId ? "pipeline_item.chat_linked" : "pipeline_item.chat_unlinked", objectType: "pipeline_item", objectId: id, metadata: { version, channelId } });
    });
    return { item: await loadDto(ctx, getDb(), id) };
  } catch (e) { return mapItemDbError(e); }
}

/** Riwayat perubahan (termasuk PIC lama) — hanya untuk data yang boleh dilihat pengguna. Tanpa isi chat. */
export async function listItemHistory(ctx: Ctx, id: string) {
  await needPipelines();
  const db = getDb();
  await loadDto(ctx, db, id);
  const rows = await db.select({ id: pipelineItemEvents.id, action: pipelineItemEvents.action, changes: pipelineItemEvents.changes, version: pipelineItemEvents.itemVersion, at: pipelineItemEvents.createdAt, actor: users.name })
    .from(pipelineItemEvents).leftJoin(users, eq(users.id, pipelineItemEvents.actorId)).where(eq(pipelineItemEvents.itemId, id)).orderBy(desc(pipelineItemEvents.id)).limit(200);
  return { items: rows.map((r) => ({ id: r.id, action: r.action, changes: r.changes, version: r.version, actor: r.actor ?? "sistem", at: r.at.toISOString() })) };
}

/** Pengguna aktif yang dapat dipilih sebagai PIC (id + nama saja). */
export async function listAssignableUsers(ctx: Ctx) {
  await needPipelines();
  if (!["pipeline.view", "pipeline.create", "pipeline.update"].some((p) => ctx.perms.canAny(p))) throw forbidden();
  const rows = await getDb().select({ id: users.id, name: users.name }).from(users).where(eq(users.status, "active")).orderBy(sql`lower(${users.name})`);
  return { items: rows };
}
