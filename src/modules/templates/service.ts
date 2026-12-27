/**
 * Template WhatsApp (Tahap 6, PR A; ADR-0045): sinkron daftar dari Meta per WABA, daftar untuk pemilih, dan aturan "boleh dikirim?".
 * Logika Meta hanya di `whatsapp-adapter` (di sini hanya memanggilnya). Pengiriman ke pelanggan = `inbox/actions.ts` → `conversations-messages/send.ts`.
 * Semua di balik flag `template_whatsapp` (default MATI; terpisah dari follow-up otomatis `follow_up` → 404 FEATURE_DISABLED SEBELUM pemeriksaan izin, pola G5-06). Audit tanpa isi chat/parameter.
 */
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { channelConnections, whatsappTemplates, channels } from "@/db/schema";
import { getDb } from "@/db/client";
import { getEnv } from "@/lib/env";
import { badRequest, conflict, forbidden } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import { requireFeature } from "@/modules/feature-flags";
import { getChannel } from "@/modules/channels/service";
import { getConversationForAction } from "@/modules/conversations-messages";
import {
  analyzeTemplate, CATEGORY_LABEL, categorizeMetaError, getConnectionRow, getMetaConfig, isRealMetaEndpoint, listMessageTemplates, normalizeTemplateList, TEMPLATE_APPROVED, TEMPLATE_BLOCK_LABEL,
  type MetaTemplate, type ParamSpec,
} from "@/modules/whatsapp-adapter";
import type { Ctx } from "@/modules/shared/context";

export const needTemplateFeature = () => requireFeature("template_whatsapp");

export type TemplateRow = typeof whatsappTemplates.$inferSelect;

/** ASUMSI (ADR-0045): batas halaman sinkron (100 template/halaman) agar sinkron tidak berputar tanpa akhir. */
export const SYNC_MAX_PAGES = 30;

export const maxSyncAgeMs = () => getEnv().TEMPLATE_MAX_SYNC_AGE_HOURS * 3_600_000;

/**
 * Pemetaan channel↔WABA↔nomor TERBUKTI ke Graph API (verifikasi koneksi)? Pada endpoint Meta ASLI hanya verifikasi bermode 'nyata' yang cukup (verifikasi 'simulasi' terhadap mock tidak
 * membuktikan pemetaan di Meta); pada endpoint non-Meta (mock uji/pengembangan) verifikasi 'simulasi' diterima. Pemetaan yang berubah mereset status (saveConnection).
 */
export const connectionVerified = (c: { verificationStatus: string; verificationMode: string | null }) =>
  c.verificationStatus === "terverifikasi" && (!isRealMetaEndpoint(getMetaConfig()) || c.verificationMode === "nyata");

/** Alasan template TIDAK boleh dikirim; `null` = boleh. Satu fungsi untuk daftar, titik komit, dan pemeriksaan tepat sebelum kirim (CCP 6.5). */
export function sendBlockReason(t: TemplateRow | undefined | null, wabaId: string, now: Date): string | null {
  if (!t) return "template_tidak_ditemukan";
  if (t.wabaId !== wabaId) return "waba_tidak_cocok";
  if (t.removedAt) return "template_dihapus_di_meta";
  if (t.status !== TEMPLATE_APPROVED) return "template_belum_disetujui";
  // Disimpan DAN dihitung ulang dari komponen: keduanya harus menyatakan didukung (nilai tersimpan tidak dipercaya sendirian).
  if (!t.supported || !analyzeTemplate({ category: t.category, parameterFormat: t.parameterFormat as "POSITIONAL" | "NAMED", components: t.components as Record<string, unknown>[] }).supported) return "template_tidak_didukung";
  if (now.getTime() - t.lastSyncedAt.getTime() > maxSyncAgeMs()) return "sinkron_kedaluwarsa";
  return null;
}
export const BLOCK_MESSAGE: Record<string, string> = TEMPLATE_BLOCK_LABEL;

const SYNC_LOCAL_LABEL: Record<string, string> = {
  respons_tidak_dikenal: "Respons Meta bukan daftar template yang dikenal",
  kursor_berulang: "Meta mengembalikan kursor halaman yang berulang",
  terlalu_banyak_halaman: `Daftar template melebihi batas ${SYNC_MAX_PAGES} halaman`,
};
const SYNC_ERROR_TEXT = (category: string) => `Sinkron template gagal: ${SYNC_LOCAL_LABEL[category] ?? CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL] ?? category}. Daftar template yang tersimpan tidak diubah.`;

/** JSON stabil (kunci diurutkan): jsonb PostgreSQL mengurutkan ulang kunci objek, sedangkan Meta tidak — perbandingan "berubah" tidak boleh terpengaruh urutan kunci. */
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));

export type SyncSummary = { channelId: string; wabaId: string; total: number; approved: number; supported: number; sendable: number; added: number; changed: number; removed: number; invalid: number; syncedAt: string };

/**
 * Sinkron MANUAL daftar template dari Meta untuk WABA channel (hanya pengguna berizin `template.sync` pada channel itu). Semua-atau-tidak-sama-sekali:
 * bila SATU halaman gagal, tidak ada perubahan pada data tersimpan dan tidak ada template yang ditandai hilang. Tanpa percobaan ulang otomatis (rate limit ditampilkan apa adanya).
 * Channel operasional (Admisi/Hotline) dan channel arsip ditolak (AGENTS §3.1).
 */
export async function syncTemplates(ctx: Ctx, channelId: string): Promise<SyncSummary> {
  await needTemplateFeature();
  await requireFeature("whatsapp_connector");
  const ch = await getChannel(ctx, channelId); // 404 di luar cakupan
  if (!ctx.perms.can("template.sync", channelId)) throw forbidden();
  if (ch.archivedAt) throw badRequest("Channel diarsipkan.", undefined, "CHANNEL_ARCHIVED");
  if (ch.isOperational) throw forbidden("Channel operasional tidak boleh disentuh sebelum Tahap 9 (AGENTS.md §3.1).", "CHANNEL_OPERASIONAL");
  const db = getDb();
  const conn = await getConnectionRow(channelId);
  if (!conn) throw conflict("KONEKSI_BELUM_DIKONFIGURASI", "Koneksi Meta untuk channel ini belum dikonfigurasi.");
  if (!getMetaConfig().accessToken) throw conflict("META_BELUM_DIKONFIGURASI", "Token akses Meta belum diisi di environment (META_ACCESS_TOKEN).");
  // "WABA cocok" (CCP 6.5) hanya berarti bila pemetaan channel↔WABA↔nomor TERBUKTI ke Graph API: tanpa verifikasi, WABA yang diketik admin bisa salah (ADR-0045).
  if (!connectionVerified(conn)) throw conflict("KONEKSI_BELUM_TERVERIFIKASI", TEMPLATE_BLOCK_LABEL.koneksi_belum_terverifikasi);
  // AGENTS §3.1: WABA yang juga dipakai channel operasional (Admisi/Hotline) tidak boleh disentuh sebelum Tahap 9 — sinkron membaca WABA itu.
  const [opShared] = await db.select({ id: channels.id }).from(channelConnections).innerJoin(channels, eq(channels.id, channelConnections.channelId))
    .where(and(eq(channelConnections.wabaId, conn.wabaId), eq(channels.isOperational, true))).limit(1);
  if (opShared) throw forbidden("WABA ini juga dipakai channel operasional; tidak boleh disentuh sebelum Tahap 9 (AGENTS.md §3.1).", "WABA_OPERASIONAL");

  const fail = async (category: string, page: number): Promise<never> => {
    await writeAudit(db, { ...auditFor(ctx), action: "template.sync_failed", result: "failure", objectType: "channel", objectId: channelId, metadata: { wabaId: conn.wabaId, category, page } });
    throw conflict("SINKRON_TEMPLATE_GAGAL", SYNC_ERROR_TEXT(category), { category });
  };

  const fetched = new Map<string, MetaTemplate>();
  let invalid = 0;
  let after: string | undefined;
  const seenCursors = new Set<string>();
  for (let page = 1; page <= SYNC_MAX_PAGES; page++) {
    const r = await listMessageTemplates(conn.wabaId, { after, limit: 100 });
    if (!r.ok) {
      const category = r.kind === "http" ? categorizeMetaError(r.meta.code, r.status) : r.kind;
      return fail(category, page);
    }
    const n = normalizeTemplateList(r.data);
    if (n.malformed) return fail("respons_tidak_dikenal", page); // fail-closed: jangan memperlakukan respons cacat sebagai daftar kosong (template tidak boleh ditandai hilang)
    invalid += n.invalid;
    for (const t of n.templates) fetched.set(`${t.name}\u0000${t.language}`, t);
    if (!n.nextCursor) { after = undefined; break; }
    if (seenCursors.has(n.nextCursor)) return fail("kursor_berulang", page);
    seenCursors.add(n.nextCursor);
    after = n.nextCursor;
    if (page === SYNC_MAX_PAGES) return fail("terlalu_banyak_halaman", page);
  }

  const now = new Date();
  const summary = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"whatsapp_templates:" + conn.wabaId}))`);
    const existing = await tx.select().from(whatsappTemplates).where(eq(whatsappTemplates.wabaId, conn.wabaId));
    const byKey = new Map(existing.map((e) => [`${e.name}\u0000${e.language}`, e]));
    let added = 0, changed = 0, supported = 0, approved = 0, sendable = 0;
    for (const [key, t] of fetched) {
      const a = analyzeTemplate(t);
      if (a.supported) supported++;
      if (t.status === TEMPLATE_APPROVED) approved++;
      if (a.supported && t.status === TEMPLATE_APPROVED) sendable++;
      const prev = byKey.get(key);
      const values = {
        metaTemplateId: t.metaId, category: t.category, status: t.status, parameterFormat: t.parameterFormat, components: t.components as unknown as Record<string, unknown>[],
        paramSpec: a.spec as ParamSpec, supported: a.supported, unsupportedReason: a.reason, lastSyncedAt: now, removedAt: null as Date | null, updatedAt: now,
      };
      if (!prev) {
        await tx.insert(whatsappTemplates).values({ wabaId: conn.wabaId, name: t.name, language: t.language, firstSeenAt: now, ...values });
        added++;
      } else {
        const same = prev.status === t.status && prev.category === t.category && prev.parameterFormat === t.parameterFormat && prev.removedAt === null
          && stable(prev.components) === stable(t.components);
        if (!same) changed++;
        await tx.update(whatsappTemplates).set(values).where(eq(whatsappTemplates.id, prev.id));
      }
    }
    // Hilang dari Meta (hanya karena SELURUH halaman berhasil diambil): ditandai, tidak dihapus (pesan lama merujuk nama template).
    let removed = 0;
    for (const [key, e] of byKey) {
      if (fetched.has(key) || e.removedAt) continue;
      await tx.update(whatsappTemplates).set({ removedAt: now, updatedAt: now }).where(eq(whatsappTemplates.id, e.id));
      removed++;
    }
    const s: SyncSummary = { channelId, wabaId: conn.wabaId, total: fetched.size, approved, supported, sendable, added, changed, removed, invalid, syncedAt: now.toISOString() };
    // Audit: hitungan saja (tanpa komponen/teks template).
    await writeAudit(tx, { ...auditFor(ctx), action: "template.synced", result: "success", objectType: "channel", objectId: channelId, metadata: { wabaId: conn.wabaId, total: s.total, approved, supported, sendable, added, changed, removed, invalid } });
    return s;
  });
  return summary;
}

const CHANNEL_LIST_LIMIT = 500;
const SENDABLE_LIST_LIMIT = 200;
export type ChannelTemplateItem = { name: string; language: string; category: string; status: string; supported: boolean; unsupportedReason: string | null; removed: boolean; syncedAt: string; sendable: boolean };
/** Daftar template WABA channel (halaman pengaturan channel). Pengguna dengan `template.view` atau `template.sync` pada channel itu. */
export async function listChannelTemplates(ctx: Ctx, channelId: string) {
  await needTemplateFeature();
  await getChannel(ctx, channelId);
  if (!ctx.perms.can("template.view", channelId) && !ctx.perms.can("template.sync", channelId)) throw forbidden();
  const conn = await getConnectionRow(channelId);
  const maxSyncAgeHours = getEnv().TEMPLATE_MAX_SYNC_AGE_HOURS;
  if (!conn) return { configured: false as const, items: [] as ChannelTemplateItem[], syncedAt: null as string | null, truncated: false, maxSyncAgeHours };
  const fetchedRows = await getDb().select().from(whatsappTemplates).where(eq(whatsappTemplates.wabaId, conn.wabaId)).orderBy(whatsappTemplates.name, whatsappTemplates.language).limit(CHANNEL_LIST_LIMIT + 1);
  const truncated = fetchedRows.length > CHANNEL_LIST_LIMIT;
  const rows = fetchedRows.slice(0, CHANNEL_LIST_LIMIT);
  const now = new Date();
  const items = rows.map((r) => ({
    name: r.name, language: r.language, category: r.category, status: r.status, supported: r.supported, unsupportedReason: r.unsupportedReason, removed: !!r.removedAt,
    syncedAt: r.lastSyncedAt.toISOString(), sendable: sendBlockReason(r, conn.wabaId, now) === null,
  }));
  const last = rows.reduce<Date | null>((m, r) => (m && m > r.lastSyncedAt ? m : r.lastSyncedAt), null);
  return { configured: true as const, items, syncedAt: last?.toISOString() ?? null, truncated, maxSyncAgeHours };
}

export type SendableTemplate = { id: string; name: string; language: string; category: string; spec: ParamSpec; components: unknown[]; syncedAt: string };
/** Template yang BOLEH dikirim pada percakapan ini (APPROVED, didukung, milik WABA channel percakapan, tidak hilang, sinkron belum kedaluwarsa). Hanya sebagai kemudahan pemilih: penjaga sebenarnya = pemeriksaan saat kirim. */
export async function listSendableTemplates(ctx: Ctx, conversationId: string): Promise<{ items: SendableTemplate[]; maxSyncAgeHours: number; truncated: boolean }> {
  await needTemplateFeature();
  await requireFeature("inbox");
  const conv = await getConversationForAction(ctx, conversationId, "template"); // 404 di luar akses; 403 tanpa izin template.send
  const conn = await getConnectionRow(conv.channelId);
  const maxSyncAgeHours = getEnv().TEMPLATE_MAX_SYNC_AGE_HOURS;
  if (!conn) return { items: [], maxSyncAgeHours, truncated: false };
  const cutoff = new Date(Date.now() - maxSyncAgeMs());
  const all = await getDb().select().from(whatsappTemplates)
    .where(and(eq(whatsappTemplates.wabaId, conn.wabaId), eq(whatsappTemplates.status, TEMPLATE_APPROVED), eq(whatsappTemplates.supported, true), isNull(whatsappTemplates.removedAt), gte(whatsappTemplates.lastSyncedAt, cutoff)))
    .orderBy(whatsappTemplates.name, whatsappTemplates.language).limit(SENDABLE_LIST_LIMIT + 1);
  const rows = all.slice(0, SENDABLE_LIST_LIMIT);
  return {
    truncated: all.length > SENDABLE_LIST_LIMIT,
    // Spesifikasi parameter dihitung ulang dari komponen (sama dengan saat kirim), dan baris yang hasil analisisnya tidak didukung tidak ditampilkan.
    items: rows.flatMap((r) => {
      const a = analyzeTemplate({ category: r.category, parameterFormat: r.parameterFormat as "POSITIONAL" | "NAMED", components: r.components as Record<string, unknown>[] });
      return a.supported ? [{ id: r.id, name: r.name, language: r.language, category: r.category, spec: a.spec, components: r.components as unknown[], syncedAt: r.lastSyncedAt.toISOString() }] : [];
    }),
    maxSyncAgeHours,
  };
}

/** Untuk pembaca modul lain / tes: apakah channel ini channel operasional atau arsip (tidak boleh disentuh). */
export async function channelBlocksTemplates(channelId: string): Promise<"CHANNEL_ARCHIVED" | "CHANNEL_OPERASIONAL" | null> {
  const [c] = await getDb().select({ a: channels.archivedAt, o: channels.isOperational }).from(channels).where(eq(channels.id, channelId));
  if (!c) return null;
  if (c.a) return "CHANNEL_ARCHIVED";
  if (c.o) return "CHANNEL_OPERASIONAL";
  return null;
}
