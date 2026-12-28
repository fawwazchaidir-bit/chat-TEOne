/**
 * Inbox: daftar, pencarian, filter, JUMLAH, detail, pesan, belum dibaca, dan umpan perubahan. SEMUA kueri memakai satu fragmen akses
 * (`conversationAccessSql`) sehingga daftar, jumlah, pencarian, riwayat lintas channel, dan pembaruan tampilan tidak dapat bocor
 * (CCP 3.1). Nomor telepon tidak pernah tampil lengkap di daftar (disamarkan); lengkap hanya di panel kontak untuk yang berhak.
 */
import { and, eq, sql, type SQL } from "drizzle-orm";
import { conversationNotes, conversationPins, conversationReads, conversations, followUpChatControls, followUpSchedules } from "@/db/schema";
import { getDb } from "@/db/client";
import { badRequest, notFound } from "@/lib/errors";
import { isFeatureEnabled, requireFeature } from "@/modules/feature-flags";
import { canAccessConversation, conversationAccessSql, permittedChannelIds, evaluateWindow, getConversationForAction, maskIdentity, AI_OFF_LABEL, type AiOffReason } from "@/modules/conversations-messages";
import { getEngagedKillSwitches } from "@/modules/kill-switch";
import { labelChipsFor, labelFilterSql, type LabelChip } from "@/modules/labels";
import type { FollowUpInboxFilter } from "@/modules/follow-up/view-types"; // hanya TIPE: modul inbox tidak mengimpor barrel follow-up (struktur Tahap 6); tabelnya dibaca langsung dari skema, seperti `ai_escalations`/`lead_sources`
import type { Ctx } from "@/modules/shared/context";
import { AI_LABEL_BELUM_TERHUBUNG, type AiOrigin } from "./ai-status";
import { loadAiOrigins, loadAiServingContext, servingForChannel, type AiServingContext } from "./ai-serving";

export type ListFilters = {
  channelId?: string; teamId?: string; assignee?: "me" | "none" | string; unread?: boolean; aiStatus?: "aktif" | "off"; escalated?: boolean; strayLead?: boolean; review?: boolean; q?: string;
  /** Tahap 5: hanya percakapan yang memakai label ini (dan yang labelnya boleh dilihat pengguna). */
  labelId?: string;
  /** Tahap 6 PR B2 (ADR-0048): `terjadwal` = ada jadwal follow-up aktif; `optout` = opt-out follow-up tercatat. Flag `follow_up` mati ⇒ 404 FEATURE_DISABLED (diperiksa di `listConversations`). */
  followUp?: FollowUpInboxFilter;
};
export type ListItem = {
  id: string; channelId: string; channelName: string; contactName: string | null; identity: string | null; lastMessageAt: string | null;
  preview: { text: string | null; type: string; direction: string; source: string; status: string | null } | null;
  unread: number; aiStatus: "aktif" | "off"; aiOffReason: string | null; aiLabel: string; aiVersion: number;
  teamId: string | null; teamName: string | null; assigneeId: string | null; assigneeName: string | null; assignVersion: number;
  escalated: boolean; strayLead: boolean; reviewFlag: string | null; windowOpen: boolean; changeAt: string;
  /** Per pengguna (ADR-0035): disematkan, ditandai belum dibaca manual, dan potongan pesan yang cocok dengan pencarian (hanya bila ada kata kunci). */
  pinned: boolean; markedUnread: boolean; match: string | null;
  /** Tahap 5: label aktif (hanya yang boleh dilihat pengguna; kosong bila fitur mati). */
  labels?: LabelChip[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);
/**
 * Label dasar TANPA bukti layanan: AI Aktif tidak pernah diakui "terhubung" di sini. Label sesuai keadaan nyata (agent terpasang, provider) ditempelkan oleh `withAi`
 * (ADR-0043); bila penempelan terlewat, hasilnya tetap jujur (tidak mengklaim apa pun).
 */
const aiLabel = (status: string, reason: string | null) => (status === "aktif" ? AI_LABEL_BELUM_TERHUBUNG : `AI Off — ${AI_OFF_LABEL[reason as AiOffReason] ?? reason ?? ""}`);

/** Jumlah belum dibaca PER PENGGUNA (D-16): pesan `unread_eligible` yang diterima setelah `last_read_at` (null → semua). */
const unreadExpr = (userId: string) => sql`(SELECT count(*)::int FROM messages um WHERE um.conversation_id = ${conversations.id} AND um.unread_eligible
  AND um.received_at > COALESCE((SELECT r.last_read_at FROM conversation_reads r WHERE r.user_id = ${userId}::uuid AND r.conversation_id = ${conversations.id}), 'epoch'::timestamptz))`;

/** Penanda "belum dibaca" manual PER PENGGUNA (ADR-0035). Belum dibaca = ada pesan baru ATAU ditandai manual. */
const markedExpr = (userId: string) => sql`EXISTS (SELECT 1 FROM conversation_reads mr WHERE mr.user_id = ${userId}::uuid AND mr.conversation_id = ${conversations.id} AND mr.marked_unread)`;
const isUnreadSql = (userId: string) => sql`(${unreadExpr(userId)} > 0 OR ${markedExpr(userId)})`;
/** Disematkan PER PENGGUNA (ADR-0035). */
const pinnedExpr = (userId: string) => sql`EXISTS (SELECT 1 FROM conversation_pins pp WHERE pp.user_id = ${userId}::uuid AND pp.conversation_id = ${conversations.id})`;

/** Pencarian isi pesan baru berlaku untuk kata kunci ≥ 3 karakter (nama/nomor tetap dicari untuk berapa pun panjangnya). */
export const MESSAGE_SEARCH_MIN = 3;
const messageSearchTerm = (q: string | undefined): string | null => { const t = q?.trim().slice(0, 100) ?? ""; return t.length >= MESSAGE_SEARCH_MIN ? t : null; };
const bodyLike = (alias: string, term: string) => sql`${sql.raw(alias)}.body ILIKE ${`%${likeEscape(term)}%`} ESCAPE '\\'`;
/** Potongan teks di sekitar kemunculan pertama kata kunci (maks. ±60 karakter) untuk ditampilkan sebagai konteks hasil pencarian. */
export function snippetAround(body: string, term: string): string {
  // Cari pada teks ASLI (bukan hasil toLowerCase, yang dapat mengubah panjang, mis. "İ") agar indeks sejajar; term di-escape sehingga aman sebagai pola.
  const m = term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu").exec(body) : null;
  let start = Math.max(0, (m ? m.index : 0) - 40);
  let end = Math.min(body.length, start + 140);
  // jangan memotong pasangan surrogate (emoji) di tepi potongan
  if (start > 0 && start < body.length && (body.charCodeAt(start) & 0xfc00) === 0xdc00) start -= 1;
  if (end < body.length && end > 0 && (body.charCodeAt(end - 1) & 0xfc00) === 0xd800) end += 1;
  return `${start > 0 ? "…" : ""}${body.slice(start, end).replace(/\s+/g, " ")}${end < body.length ? "…" : ""}`;
}

function filterSql(ctx: Ctx, f: ListFilters): SQL[] {
  const w: SQL[] = [];
  if (f.channelId) w.push(UUID.test(f.channelId) ? sql`${conversations.channelId} = ${f.channelId}::uuid` : sql`false`);
  if (f.teamId) w.push(UUID.test(f.teamId) ? sql`${conversations.teamId} = ${f.teamId}::uuid` : sql`false`);
  if (f.assignee === "me") w.push(sql`${conversations.assigneeId} = ${ctx.user.id}::uuid`);
  else if (f.assignee === "none") w.push(sql`${conversations.assigneeId} IS NULL`);
  else if (f.assignee) w.push(UUID.test(f.assignee) ? sql`${conversations.assigneeId} = ${f.assignee}::uuid` : sql`false`);
  if (f.unread) w.push(isUnreadSql(ctx.user.id));
  if (f.aiStatus) w.push(sql`${conversations.aiStatus} = ${f.aiStatus}`);
  if (f.escalated) w.push(sql`${conversations.escalatedAt} IS NOT NULL`);
  if (f.strayLead) w.push(sql`${conversations.strayLead}`);
  if (f.review) w.push(sql`${conversations.reviewFlag} IS NOT NULL`);
  // Tahap 6 PR B2 (ADR-0048): subkueri EXISTS di dalam kueri yang SAMA dengan fragmen akses (ikut daftar, jumlah `total`, dan kursor); tidak ada jalur terpisah yang dapat membocorkan percakapan di luar akses.
  if (f.followUp === "terjadwal") w.push(sql`EXISTS (SELECT 1 FROM ${followUpSchedules} WHERE ${followUpSchedules.conversationId} = ${conversations.id} AND ${followUpSchedules.status} = 'aktif')`);
  else if (f.followUp === "optout") w.push(sql`EXISTS (SELECT 1 FROM ${followUpChatControls} WHERE ${followUpChatControls.conversationId} = ${conversations.id} AND ${followUpChatControls.optedOutAt} IS NOT NULL)`);
  const q = f.q?.trim().slice(0, 100);
  if (q) {
    const digits = q.replace(/\D/g, "");
    const byName = sql`EXISTS (SELECT 1 FROM contacts sc WHERE sc.id = ${conversations.contactId} AND sc.display_name ILIKE ${`%${likeEscape(q)}%`} ESCAPE '\\')`;
    const byId = digits.length >= 4 ? sql` OR EXISTS (SELECT 1 FROM contact_identities si WHERE si.contact_id = ${conversations.contactId} AND si.identity_value LIKE ${`%${digits}%`})` : sql``;
    const term = messageSearchTerm(q);
    const byMsg = term ? sql` OR EXISTS (SELECT 1 FROM messages sm WHERE sm.conversation_id = ${conversations.id} AND ${bodyLike("sm", term)})` : sql``;
    w.push(sql`(${byName}${byId}${byMsg})`);
  }
  return w;
}

const SELECT_ROWS = (userId: string, searchTerm: string | null = null) => sql`
  SELECT ${conversations.id} AS id, ${conversations.channelId} AS channel_id, ch.name AS channel_name, ct.display_name AS contact_name,
    (SELECT i.identity_value FROM contact_identities i WHERE i.contact_id = ${conversations.contactId} AND i.identity_type = 'wa_id' ORDER BY i.created_at LIMIT 1) AS wa,
    ${conversations.lastMessageAt} AS last_message_at, ${conversations.lastCustomerMessageAt} AS last_customer_message_at,
    ${conversations.aiStatus} AS ai_status, ${conversations.aiOffReason} AS ai_off_reason, ${conversations.aiVersion} AS ai_version,
    ${conversations.teamId} AS team_id, tm.name AS team_name, ${conversations.assigneeId} AS assignee_id, us.name AS assignee_name, ${conversations.assignVersion} AS assign_version,
    ${conversations.escalatedAt} AS escalated_at, ${conversations.strayLead} AS stray_lead, ${conversations.reviewFlag} AS review_flag, ${conversations.changeAt} AS change_at,
    lm.body AS lm_body, lm.type AS lm_type, lm.direction AS lm_direction, lm.source AS lm_source, lm.status AS lm_status,
    ${unreadExpr(userId)} AS unread, ${markedExpr(userId)} AS marked_unread, ${pinnedExpr(userId)} AS pinned, ${searchTerm ? sql`mx.body` : sql`NULL::text`} AS match_body
  FROM conversations
  JOIN channels ch ON ch.id = ${conversations.channelId}
  JOIN contacts ct ON ct.id = ${conversations.contactId}
  LEFT JOIN teams tm ON tm.id = ${conversations.teamId}
  LEFT JOIN users us ON us.id = ${conversations.assigneeId}
  LEFT JOIN LATERAL (SELECT m.body, m.type, m.direction, m.source, m.status FROM messages m WHERE m.conversation_id = ${conversations.id}
    ORDER BY COALESCE(m.provider_ts, CASE WHEN m.is_history THEN 'epoch'::timestamptz ELSE m.received_at END) DESC, m.id DESC LIMIT 1) lm ON true
  ${searchTerm ? sql`LEFT JOIN LATERAL (SELECT sm.body FROM messages sm WHERE sm.conversation_id = ${conversations.id} AND ${bodyLike("sm", searchTerm)}
    ORDER BY COALESCE(sm.provider_ts, sm.received_at) DESC, sm.id DESC LIMIT 1) mx ON true` : sql``}`;

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
function toItem(r: Row, searchTerm: string | null = null): ListItem {
  const wa = r.wa as string | null;
  return {
    id: r.id as string, channelId: r.channel_id as string, channelName: r.channel_name as string, contactName: (r.contact_name as string | null) ?? null, identity: wa ? maskIdentity(wa) : null,
    lastMessageAt: iso(r.last_message_at),
    preview: r.lm_type ? { text: ((r.lm_body as string | null) ?? "").slice(0, 140) || null, type: r.lm_type as string, direction: r.lm_direction as string, source: r.lm_source as string, status: (r.lm_status as string | null) ?? null } : null,
    unread: Number(r.unread ?? 0), aiStatus: r.ai_status as "aktif" | "off", aiOffReason: (r.ai_off_reason as string | null) ?? null, aiLabel: aiLabel(r.ai_status as string, (r.ai_off_reason as string | null) ?? null), aiVersion: Number(r.ai_version),
    teamId: (r.team_id as string | null) ?? null, teamName: (r.team_name as string | null) ?? null, assigneeId: (r.assignee_id as string | null) ?? null, assigneeName: (r.assignee_name as string | null) ?? null, assignVersion: Number(r.assign_version),
    escalated: !!r.escalated_at, strayLead: !!r.stray_lead, reviewFlag: (r.review_flag as string | null) ?? null,
    windowOpen: evaluateWindow(r.last_customer_message_at ? new Date(r.last_customer_message_at as string) : null).open, changeAt: iso(r.change_at) as string,
    pinned: !!r.pinned, markedUnread: !!r.marked_unread, match: searchTerm && r.match_body ? snippetAround(r.match_body as string, searchTerm) : null,
  };
}

/** Menempelkan chip label (Tahap 5) pada item daftar: satu kueri, hanya label yang boleh dilihat pengguna; fitur mati ⇒ tanpa chip. */
async function withLabels(ctx: Ctx, items: ListItem[]): Promise<ListItem[]> {
  const chips = await labelChipsFor(ctx, items.map((i) => i.id));
  return items.map((i) => ({ ...i, labels: chips.get(i.id) ?? [] }));
}

/** Menempelkan label AI sesuai bukti server (flag `ai_answers`, penempatan agent aktif di channel, keadaan provider) pada item yang berstatus AI Aktif. Daftar tidak memuat nama agent. */
async function withAi(items: ListItem[], aiCtx?: AiServingContext): Promise<ListItem[]> {
  if (!items.some((i) => i.aiStatus === "aktif")) return items;
  const c = aiCtx ?? await loadAiServingContext(items.map((i) => i.channelId));
  return items.map((i) => (i.aiStatus === "aktif" ? { ...i, aiLabel: servingForChannel(c, i.channelId, { showAgentName: false }).label } : i));
}

const needInbox = async (ctx: Ctx) => { await requireFeature("inbox"); void ctx; };

/** Daftar percakapan (kursor keyset: yang disematkan pengguna dulu, lalu terbaru dulu). Jumlah `total` memakai akses + filter yang sama. */
export async function listConversations(ctx: Ctx, f: ListFilters = {}, o: { cursor?: string | null; limit?: number } = {}) {
  await needInbox(ctx);
  if (f.followUp) await requireFeature("follow_up"); // filter follow-up saat flag mati ⇒ 404 FEATURE_DISABLED; daftar tanpa parameter itu tidak berubah
  const db = getDb();
  const limit = Math.min(Math.max(o.limit ?? 30, 1), 100);
  const where = [await conversationAccessSql(ctx, "view"), ...filterSql(ctx, f), ...(f.labelId ? [await labelFilterSql(ctx, f.labelId)] : [])];
  const base = sql.join(where, sql` AND `);
  const [tot] = (await db.execute(sql`SELECT count(*)::int AS n FROM conversations WHERE ${base}`)).rows as { n: number }[];
  const page = [...where];
  const pinned = pinnedExpr(ctx.user.id);
  if (o.cursor) {
    const [p, ts, id] = o.cursor.split("|");
    if ((p === "1" || p === "0") && ts && id && UUID.test(id)) {
      const after = ts === "-"
        ? sql`(${conversations.lastMessageAt} IS NULL AND ${conversations.id} < ${id}::uuid)`
        : sql`(${conversations.lastMessageAt} < ${new Date(ts)} OR (${conversations.lastMessageAt} = ${new Date(ts)} AND ${conversations.id} < ${id}::uuid) OR ${conversations.lastMessageAt} IS NULL)`;
      // Urutan: disematkan (1) dulu, lalu tidak disematkan (0). Setelah kursor yang disematkan: sisa yang disematkan di belakangnya + SEMUA yang tidak disematkan.
      page.push(p === "1" ? sql`(NOT ${pinned} OR (${pinned} AND ${after}))` : sql`(NOT ${pinned} AND ${after})`);
    }
  }
  const term = messageSearchTerm(f.q);
  const rows = (await db.execute(sql`${SELECT_ROWS(ctx.user.id, term)} WHERE ${sql.join(page, sql` AND `)} ORDER BY ${pinned} DESC, ${conversations.lastMessageAt} DESC NULLS LAST, ${conversations.id} DESC LIMIT ${limit + 1}`)).rows as Row[];
  const more = rows.length > limit;
  const items = await withAi(await withLabels(ctx, rows.slice(0, limit).map((r) => toItem(r, term))));
  const last = items[items.length - 1];
  return { items, total: tot?.n ?? 0, nextCursor: more && last ? `${last.pinned ? 1 : 0}|${last.lastMessageAt ?? "-"}|${last.id}` : null };
}

/** Navigasi + jumlah (per channel, per tim, ditugaskan ke saya, belum ditugaskan, belum dibaca) — semuanya difilter akses. */
export async function inboxNav(ctx: Ctx) {
  await needInbox(ctx);
  const db = getDb();
  const access = await conversationAccessSql(ctx, "view");
  const unread = isUnreadSql(ctx.user.id);
  const [tot] = (await db.execute(sql`SELECT count(*)::int AS total, count(*) FILTER (WHERE ${conversations.assigneeId} = ${ctx.user.id}::uuid)::int AS mine,
      count(*) FILTER (WHERE ${conversations.assigneeId} IS NULL)::int AS unassigned, count(*) FILTER (WHERE ${unread})::int AS unread,
      count(*) FILTER (WHERE ${conversations.escalatedAt} IS NOT NULL)::int AS escalated, count(*) FILTER (WHERE ${conversations.strayLead})::int AS stray,
      count(*) FILTER (WHERE ${conversations.reviewFlag} IS NOT NULL)::int AS review FROM conversations WHERE ${access}`)).rows as Record<string, number>[];
  const perChannel = (await db.execute(sql`SELECT ch.id, ch.name, count(*)::int AS n, count(*) FILTER (WHERE ${unread})::int AS unread, cc.verification_status, cc.verification_mode
      FROM conversations JOIN channels ch ON ch.id = ${conversations.channelId} LEFT JOIN channel_connections cc ON cc.channel_id = ch.id WHERE ${access}
      GROUP BY ch.id, ch.name, cc.verification_status, cc.verification_mode ORDER BY ch.name`)).rows as Row[];
  const perTeam = (await db.execute(sql`SELECT tm.id, tm.name, count(*)::int AS n FROM conversations JOIN teams tm ON tm.id = ${conversations.teamId} WHERE ${access} GROUP BY tm.id, tm.name ORDER BY tm.name`)).rows as Row[];
  const channelIds = perChannel.map((c) => c.id as string);
  return {
    totals: { all: tot?.total ?? 0, mine: tot?.mine ?? 0, unassigned: tot?.unassigned ?? 0, unread: tot?.unread ?? 0, escalated: tot?.escalated ?? 0, strayLead: tot?.stray ?? 0, review: tot?.review ?? 0 },
    channels: perChannel.map((c) => ({ id: c.id as string, name: c.name as string, count: Number(c.n), unread: Number(c.unread), connection: { status: (c.verification_status as string | null) ?? "belum_dikonfigurasi", mode: (c.verification_mode as string | null) ?? null } })),
    teams: perTeam.map((t) => ({ id: t.id as string, name: t.name as string, count: Number(t.n) })),
    killSwitches: await getEngagedKillSwitches(channelIds),
    /** Tahap 6 PR B2 (ADR-0048): keadaan flag `follow_up` dihitung server; UI memakainya hanya untuk menampilkan filter follow-up ("Belum tersedia" saat mati) dan tidak mengirim parameter bila mati. */
    followUpEnabled: await isFeatureEnabled("follow_up"),
  };
}

/** Umpan perubahan untuk pembaruan tampilan (ADR-0009): percakapan terbaca-pengguna yang berubah sejak `since`. Izin diperiksa pada SETIAP panggilan. */
export async function inboxChanges(ctx: Ctx, since: string | null) {
  await needInbox(ctx);
  const db = getDb();
  const [now] = (await db.execute(sql`SELECT clock_timestamp() AS t`)).rows as { t: string }[];
  const serverTime = new Date(now?.t as string).toISOString();
  // Kill switch yang berlaku (global, fitur, dan channel YANG TERLIHAT) ikut dibawa agar spanduk di UI muncul/hilang tanpa menunggu percakapan berubah.
  const killSwitches = await getEngagedKillSwitches(await permittedChannelIds(ctx, "view"));
  if (!since || Number.isNaN(new Date(since).getTime())) return { serverTime, items: [] as ListItem[], truncated: false, resync: true, killSwitches };
  const where = [await conversationAccessSql(ctx, "view"), sql`${conversations.changeAt} > ${new Date(since)}`];
  const rows = (await db.execute(sql`${SELECT_ROWS(ctx.user.id)} WHERE ${sql.join(where, sql` AND `)} ORDER BY ${conversations.changeAt} ASC LIMIT 101`)).rows as Row[];
  return { serverTime, items: await withAi(await withLabels(ctx, rows.slice(0, 100).map((r) => toItem(r)))), truncated: rows.length > 100, resync: false, killSwitches };
}

/** Membuka/membaca percakapan: batas baca = sekarang dan penanda "belum dibaca" manual dihapus. */
export async function markRead(ctx: Ctx, id: string) {
  await needInbox(ctx);
  await getConversationForAction(ctx, id, "view");
  await getDb().insert(conversationReads).values({ userId: ctx.user.id, conversationId: id, lastReadAt: new Date(), markedUnread: false })
    .onConflictDoUpdate({ target: [conversationReads.userId, conversationReads.conversationId], set: { lastReadAt: new Date(), markedUnread: false } });
  return { ok: true };
}

/** "Tandai belum dibaca" (ADR-0035): preferensi PRIBADI. Batas baca TIDAK diubah, jadi jumlah pesan baru yang sebenarnya tetap benar; hanya penanda manual yang menyala. */
export async function markUnread(ctx: Ctx, id: string) {
  await needInbox(ctx);
  await getConversationForAction(ctx, id, "view");
  // Belum pernah dibuka: baris dibuat dengan batas 'epoch' (setara tidak ada baris: semua pesan layak tetap terhitung belum dibaca).
  await getDb().insert(conversationReads).values({ userId: ctx.user.id, conversationId: id, lastReadAt: new Date(0), markedUnread: true })
    .onConflictDoUpdate({ target: [conversationReads.userId, conversationReads.conversationId], set: { markedUnread: true } });
  return { ok: true, markedUnread: true };
}

/** Sematkan / lepas sematan percakapan (ADR-0035): preferensi PRIBADI; cukup hak lihat percakapan. Idempoten. */
export async function setPinned(ctx: Ctx, id: string, pinned: boolean) {
  await needInbox(ctx);
  await getConversationForAction(ctx, id, "view");
  const db = getDb();
  if (pinned) await db.insert(conversationPins).values({ userId: ctx.user.id, conversationId: id }).onConflictDoNothing();
  else await db.delete(conversationPins).where(and(eq(conversationPins.userId, ctx.user.id), eq(conversationPins.conversationId, id)));
  return { ok: true, pinned };
}

export type MessageMatch = { id: string; at: string; direction: string; snippet: string };
/** Cari pesan DI DALAM satu percakapan (terbaru dulu). Izin lihat diperiksa; hanya tabel pesan (catatan internal tidak ikut). */
export async function searchConversationMessages(ctx: Ctx, id: string, qRaw: string, o: { limit?: number } = {}): Promise<{ query: string; total: number; matches: MessageMatch[] }> {
  await needInbox(ctx);
  await getConversationForAction(ctx, id, "view");
  const term = qRaw.trim().slice(0, 100);
  if (term.length < 2) throw badRequest("Kata kunci minimal 2 karakter.", undefined, "VALIDATION_ERROR");
  const limit = Math.min(Math.max(o.limit ?? 200, 1), 500);
  const db = getDb();
  const cond = sql`m.conversation_id = ${id}::uuid AND ${bodyLike("m", term)}`;
  const [tot] = (await db.execute(sql`SELECT count(*)::int AS n FROM messages m WHERE ${cond}`)).rows as { n: number }[];
  const rows = (await db.execute(sql`SELECT m.id, m.direction, m.body, COALESCE(m.provider_ts, m.received_at) AS t FROM messages m WHERE ${cond}
    ORDER BY COALESCE(m.provider_ts, CASE WHEN m.is_history THEN 'epoch'::timestamptz ELSE m.received_at END) DESC, m.id DESC LIMIT ${limit}`)).rows as Row[];
  return { query: term, total: tot?.n ?? 0, matches: rows.map((r) => ({ id: r.id as string, at: iso(r.t) as string, direction: r.direction as string, snippet: snippetAround((r.body as string | null) ?? "", term) })) };
}

/** Detail percakapan untuk panel: kontak, sumber lead, riwayat lintas channel (hanya channel/percakapan yang BOLEH diakses), status AI, job, aktivitas. */
export async function getConversationDetail(ctx: Ctx, id: string) {
  await needInbox(ctx);
  const conv = await getConversationForAction(ctx, id, "view");
  const db = getDb();
  const [row] = (await db.execute(sql`${SELECT_ROWS(ctx.user.id)} WHERE ${conversations.id} = ${id}::uuid`)).rows as Row[];
  if (!row) throw notFound("Percakapan tidak ditemukan.");
  const [contact] = (await db.execute(sql`SELECT c.id, c.public_ref, c.display_name FROM contacts c WHERE c.id = ${conv.contactId}::uuid`)).rows as { id: string; public_ref: string; display_name: string | null }[];
  const identities = (await db.execute(sql`SELECT identity_type, identity_value FROM contact_identities WHERE contact_id = ${conv.contactId}::uuid ORDER BY created_at`)).rows as { identity_type: string; identity_value: string }[];
  const leadSources = (await db.execute(sql`SELECT source_type, source_id, source_url, headline, created_at FROM lead_sources WHERE conversation_id = ${id}::uuid ORDER BY created_at LIMIT 5`)).rows as Row[];
  // Riwayat lintas channel: percakapan lain milik kontak yang SAMA, hanya yang lolos fragmen akses yang sama (CCP 3.1).
  const others = (await db.execute(sql`${SELECT_ROWS(ctx.user.id)} WHERE ${sql.join([await conversationAccessSql(ctx, "view"), sql`${conversations.contactId} = ${conv.contactId}::uuid`, sql`${conversations.id} <> ${id}::uuid`], sql` AND `)} ORDER BY ${conversations.lastMessageAt} DESC NULLS LAST LIMIT 20`)).rows as Row[];
  const aiEvents = (await db.execute(sql`SELECT from_status, to_status, reason, version, actor_label, boundary_at, created_at FROM conversation_ai_events WHERE conversation_id = ${id}::uuid ORDER BY id DESC LIMIT 15`)).rows as Row[];
  const activity = (await db.execute(sql`SELECT action, actor_label, result, occurred_at AS created_at, metadata FROM audit_log WHERE object_type = 'conversation' AND object_id = ${id} AND action IN ('conversation.assigned','conversation.transferred','conversation.stray_lead','conversation.ai_changed','conversation.escalated') ORDER BY id DESC LIMIT 15`)).rows as Row[];
  const escalations = (await db.execute(sql`SELECT e.id, e.kind, e.reason, e.routed, e.failure_reason, e.summary, e.intro_status, e.intro_skip_reason, e.created_at, t.name AS team_name FROM ai_escalations e LEFT JOIN teams t ON t.id = e.team_id WHERE e.conversation_id = ${id}::uuid ORDER BY e.created_at DESC, e.id DESC LIMIT 5`)).rows as Row[];
  const notifs = escalations.length
    ? (await db.execute(sql`SELECT escalation_id, status, skip_reason, count(*)::int AS n FROM ai_escalation_notifications WHERE escalation_id IN (${sql.join(escalations.map((e) => sql`${e.id}::uuid`), sql`, `)}) GROUP BY escalation_id, status, skip_reason`)).rows as Row[]
    : [];
  const jobs = (await db.execute(sql`SELECT id, kind, status, status_reason, ai_version, created_at, updated_at FROM automation_jobs WHERE conversation_id = ${id}::uuid ORDER BY created_at DESC LIMIT 10`)).rows as Row[];
  const win = evaluateWindow(conv.lastCustomerMessageAt);
  // Hak aksi untuk percakapan INI (cermin keputusan server; UI memakainya hanya untuk menampilkan tombol — server tetap memeriksa).
  const can = {
    reply: await canAccessConversation(ctx, id, "reply"), note: await canAccessConversation(ctx, id, "note"), ai: await canAccessConversation(ctx, id, "ai"),
    assign: await canAccessConversation(ctx, id, "assign"), transfer: await canAccessConversation(ctx, id, "transfer"),
    // Tahap 5: hanya bermakna bila fitur menyala (UI menyembunyikan panel label/pipeline saat mati).
    label: await canAccessConversation(ctx, id, "label"), labelView: await canAccessConversation(ctx, id, "label_view"), pipeline: await canAccessConversation(ctx, id, "pipeline"),
    // Tahap 6 (ADR-0045): kirim template manual. Hanya bermakna bila `templatesEnabled` (flag `template_whatsapp`); selama mati UI menandai "Belum tersedia".
    template: await canAccessConversation(ctx, id, "template"),
    // Tahap 6 PR B2 (ADR-0048): jeda/opt-out follow-up per chat (`followup.control` + akses percakapan, termasuk percakapan yang dialihkan). Hanya bermakna bila `followUpEnabled`; selama mati UI menandai "Belum tersedia".
    followup: await canAccessConversation(ctx, id, "followup"),
  };
  // ADR-0043: status AI mengikuti BUKTI server (flag ai_answers, penempatan agent aktif di channel, keadaan provider). Nama agent hanya untuk yang berhak mengelola AI pada percakapan ini.
  const aiCtx = await loadAiServingContext([conv.channelId, ...others.map((r) => r.channel_id as string)]);
  const serving = servingForChannel(aiCtx, conv.channelId, { showAgentName: can.ai });
  const item = (await withAi(await withLabels(ctx, [toItem(row)]), aiCtx))[0] as ListItem;
  const otherItems = await withAi(others.map((r) => toItem(r)), aiCtx);
  // Data routing hanya untuk yang berhak memakainya (nama tim/anggota adalah informasi internal).
  let routing: { teams: { id: string; name: string; members: { id: string; name: string }[] }[]; allTeams: { id: string; name: string }[] } = { teams: [], allTeams: [] };
  if (can.assign || can.transfer) {
    const linked = (await db.execute(sql`SELECT t.id, t.name FROM teams t JOIN team_channels tc ON tc.team_id = t.id WHERE tc.channel_id = ${conv.channelId}::uuid AND t.is_active ORDER BY t.name`)).rows as { id: string; name: string }[];
    const members = linked.length
      ? (await db.execute(sql`SELECT tm.team_id, u.id, u.name FROM team_members tm JOIN users u ON u.id = tm.user_id AND u.status = 'active' WHERE tm.team_id IN (${sql.join(linked.map((t) => sql`${t.id}::uuid`), sql`, `)}) ORDER BY u.name`)).rows as { team_id: string; id: string; name: string }[]
      : [];
    const allTeams = can.transfer ? (await db.execute(sql`SELECT id, name FROM teams WHERE is_active ORDER BY name`)).rows as { id: string; name: string }[] : [];
    routing = { teams: linked.map((t) => ({ id: t.id, name: t.name, members: members.filter((m) => m.team_id === t.id).map((m) => ({ id: m.id, name: m.name })) })), allTeams };
  }
  return {
    conversation: item,
    contact: { id: contact?.id, publicRef: contact?.public_ref, displayName: contact?.display_name ?? null, identities: identities.map((i) => ({ type: i.identity_type, value: i.identity_value })) },
    leadSources: leadSources.map((l) => ({ sourceType: l.source_type, sourceId: l.source_id, sourceUrl: l.source_url, headline: l.headline, at: iso(l.created_at) })),
    otherChannels: otherItems,
    ai: {
      status: conv.aiStatus, reason: conv.aiOffReason, version: conv.aiVersion, boundaryAt: conv.aiBoundaryAt?.toISOString() ?? null,
      label: conv.aiStatus === "aktif" ? serving.label : aiLabel(conv.aiStatus, conv.aiOffReason),
      /** Bukti server: pipeline jawab terpasang di channel ini (flag + agent aktif berversi terbit + provider siap). BUKAN bukti uji nyata. */
      connected: serving.connected,
      /** KONFIGURASI server menunjuk OpenRouter resmi. Bukan bukti panggilan sukses: tidak boleh dipakai untuk menyatakan "AI sungguhan". */
      realConfigured: serving.realConfigured,
      state: serving.state,
      /** Penjelasan untuk panel (hanya bermakna saat AI Aktif). */
      note: conv.aiStatus === "aktif" ? serving.note : null,
      tone: conv.aiStatus === "aktif" ? serving.tone : "na",
    },
    window: { open: win.open, reason: win.reason, closesAt: win.closesAt?.toISOString() ?? null, message: win.message },
    escalations: escalations.map((e) => ({ id: e.id, kind: e.kind, reason: e.reason, routed: e.routed, failure: e.failure_reason, team: e.team_name, summary: e.summary, intro: { status: e.intro_status, skipReason: e.intro_skip_reason }, notify: notifs.filter((n) => n.escalation_id === e.id).map((n) => ({ status: n.status, skipReason: n.skip_reason, n: Number(n.n) })), at: iso(e.created_at) })),
    jobs: jobs.map((j) => ({ id: j.id, kind: j.kind, status: j.status, reason: j.status_reason, aiVersion: j.ai_version, at: iso(j.updated_at) })),
    can, routing, labelsEnabled: await isFeatureEnabled("labels_pipelines"), templatesEnabled: await isFeatureEnabled("template_whatsapp"),
    // Tahap 6 PR B2 (ADR-0048): flag follow-up DITULIS DI BARIS TERSENDIRI (tes tahap6-ui-statis menjaga bahwa `follow_up` tidak ikut menentukan `templatesEnabled`).
    followUpEnabled: await isFeatureEnabled("follow_up"),
    aiEvents: aiEvents.map((e) => ({ from: e.from_status, to: e.to_status, reason: e.reason, version: e.version, actor: e.actor_label, at: iso(e.created_at) })),
    activity: activity.map((a) => ({ action: a.action, actor: a.actor_label, result: a.result, at: iso(a.created_at) })),
  };
}

const MSG_ORD = sql`COALESCE(m.provider_ts, CASE WHEN m.is_history THEN 'epoch'::timestamptz ELSE m.received_at END)`;
const MSG_COLS = sql`m.id, m.direction, m.source, m.type, m.raw_type, m.body, m.status, m.error_category, m.is_history, m.provider_ts, m.received_at, m.template_name, m.template_language,
      COALESCE(m.provider_ts, m.received_at) AS t, ${MSG_ORD} AS ord, md.id AS media_id, md.status AS media_status, md.mime AS media_mime`;
type MessageOut = ReturnType<typeof mapMessage> & { aiOrigin: AiOrigin | null };
const mapMessage = (m: Row) => ({
  id: m.id as string, direction: m.direction as string, source: m.source as string, type: m.type as string, rawType: (m.raw_type as string | null) ?? null,
  body: ((m.body as string | null) ?? null)?.slice(0, 4096) ?? null, status: (m.status as string | null) ?? null, errorCategory: (m.error_category as string | null) ?? null,
  isHistory: !!m.is_history, templateName: (m.template_name as string | null) ?? null, templateLanguage: (m.template_language as string | null) ?? null, at: iso(m.t) as string, mediaId: (m.media_id as string | null) ?? null, mediaStatus: (m.media_status as string | null) ?? null,
});

/** Memetakan baris pesan + asal pesan AI (ADR-0043): pesan bersumber `ai` dilengkapi bukti dari job/eskalasi/run; sumber lain `aiOrigin: null`. Satu kueri tambahan, hanya bila ada pesan AI. */
async function mapMessages(conversationId: string, rows: Row[]): Promise<MessageOut[]> {
  const origins = await loadAiOrigins(conversationId, rows.filter((r) => r.source === "ai").map((r) => r.id as string));
  return rows.map((r) => ({ ...mapMessage(r), aiOrigin: r.source === "ai" ? (origins.get(r.id as string) ?? { kind: "tidak_tercatat" as const, provider: null }) : null }));
}

/**
 * Pesan (urut naik) + catatan internal. Halaman mundur lewat `before` (ISO). Catatan DITANDAI terpisah dan tidak pernah berasal dari tabel pesan.
 * `around` (id pesan, ADR-0035): jendela di sekitar satu pesan (≈ limit/2 sebelum dan sesudahnya) untuk melompat ke hasil pencarian; pesan itu harus milik percakapan ini.
 */
export async function listConversationMessages(ctx: Ctx, id: string, o: { before?: string | null; limit?: number; around?: string | null } = {}) {
  await needInbox(ctx);
  await getConversationForAction(ctx, id, "view");
  const db = getDb();
  const limit = Math.min(Math.max(o.limit ?? 50, 1), 200);
  if (o.around) {
    if (!UUID.test(o.around)) throw badRequest("ID pesan tidak sah.", undefined, "VALIDATION_ERROR");
    const [tgt] = (await db.execute(sql`SELECT ${MSG_ORD} AS ord, m.id FROM messages m WHERE m.id = ${o.around}::uuid AND m.conversation_id = ${id}::uuid`)).rows as { ord: string; id: string }[];
    if (!tgt) throw notFound("Pesan tidak ditemukan pada percakapan ini.");
    const half = Math.max(Math.floor(limit / 2), 1);
    const older = (await db.execute(sql`SELECT ${MSG_COLS} FROM messages m LEFT JOIN media md ON md.message_id = m.id
      WHERE m.conversation_id = ${id}::uuid AND (${MSG_ORD}, m.id) <= (${new Date(tgt.ord)}::timestamptz, ${tgt.id}::uuid) ORDER BY ord DESC, m.id DESC LIMIT ${half + 1}`)).rows as Row[];
    const newer = (await db.execute(sql`SELECT ${MSG_COLS} FROM messages m LEFT JOIN media md ON md.message_id = m.id
      WHERE m.conversation_id = ${id}::uuid AND (${MSG_ORD}, m.id) > (${new Date(tgt.ord)}::timestamptz, ${tgt.id}::uuid) ORDER BY ord ASC, m.id ASC LIMIT ${half + 1}`)).rows as Row[];
    const hasMore = older.length > half; const hasNewer = newer.length > half;
    const win = [...older.slice(0, half).reverse(), ...newer.slice(0, half)];
    const from = win[0]?.ord ? new Date(win[0].ord as string) : null;
    const to = win.at(-1)?.ord ? new Date(win.at(-1)!.ord as string) : null;
    const notes = await db.select().from(conversationNotes).where(eq(conversationNotes.conversationId, id)).orderBy(conversationNotes.createdAt);
    const inRange = notes.filter((n) => (!from || !hasMore || n.createdAt >= from) && (!to || !hasNewer || n.createdAt <= to));
    return { hasMore, hasNewer, around: tgt.id, before: from ? from.toISOString() : null, messages: await mapMessages(id, win), notes: inRange.map((n) => ({ id: n.id, body: n.body, authorId: n.authorId, at: n.createdAt.toISOString() })) };
  }
  const before = o.before && !Number.isNaN(new Date(o.before).getTime()) ? new Date(o.before) : null;
  const rows = (await db.execute(sql`SELECT ${MSG_COLS}
    FROM messages m LEFT JOIN media md ON md.message_id = m.id
    WHERE m.conversation_id = ${id}::uuid ${before ? sql`AND ${MSG_ORD} < ${before}` : sql``}
    ORDER BY ord DESC, m.id DESC LIMIT ${limit + 1}`)).rows as Row[];
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  const from = page[0]?.ord ? new Date(page[0].ord as string) : null;
  const noteWhere = [eq(conversationNotes.conversationId, id)];
  const notes = await db.select().from(conversationNotes).where(and(...noteWhere)).orderBy(conversationNotes.createdAt);
  const inRange = notes.filter((n) => (!from || hasMore === false || n.createdAt >= from) && (!before || n.createdAt < before));
  return {
    hasMore, hasNewer: false, around: null as string | null, before: from ? from.toISOString() : null,
    messages: await mapMessages(id, page),
    notes: inRange.map((n) => ({ id: n.id, body: n.body, authorId: n.authorId, at: n.createdAt.toISOString() })),
  };
}
