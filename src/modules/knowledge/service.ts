/**
 * Knowledge (tidak terstruktur): teks langsung, TXT, PDF berbasis teks, DOCX. Sumber → versi (draft → terbit → diganti) → status (6 keadaan).
 * Izin GLOBAL: `knowledge.manage` (buat/ubah draft) dan `knowledge.publish` (terbitkan/arsipkan/ubah akses agent). Fitur di balik flag `ai_agents`.
 * Audit TIDAK memuat isi dokumen (hanya judul, jenis, ukuran, hitungan, kategori galat). Pembacaan oleh AI hanya lewat `searchForAgent` (akses dua arah).
 */
import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, type Executor } from "@/db/client";
import { aiAgents, knowledgeSourceAgents, knowledgeSources, knowledgeSourceVersions } from "@/db/schema";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { getEnv } from "@/lib/env";
import { writeAudit } from "@/modules/audit";
import { requireFeature } from "@/modules/feature-flags";
import type { Ctx } from "@/modules/shared/context";
import { ExtractError } from "./errors";
import { extractFromBytes, extractTyped, type Extracted } from "./extract";
import { ERROR_CATEGORIES, MAX_CONTEXT_CHARS, MAX_FILE_BYTES, MAX_SEARCH_RESULTS, STUCK_AFTER_MS, type ErrorCategory, type KnowledgeKind, type KnowledgeScope, type SourceStatus } from "./limits";

type Actor = { by: string; audit: { actor: { id: string; email: string }; correlationId?: string; ip?: string | null } };
const actorOf = (ctx: Ctx): Actor => ({ by: ctx.user.id, audit: { actor: { id: ctx.user.id, email: ctx.user.email }, correlationId: ctx.correlationId, ip: ctx.ip } });

async function gate(ctx: Ctx, kind: "view" | "manage" | "publish") {
  await requireFeature("ai_agents");
  const ok = kind === "view" ? ctx.perms.can("knowledge.manage") || ctx.perms.can("knowledge.publish") : ctx.perms.can(kind === "manage" ? "knowledge.manage" : "knowledge.publish");
  if (!ok) throw forbidden();
}
const allowSample = () => getEnv().APP_ENV !== "production";
const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const sampleTitle = (t: string) => /^\s*contoh\b/i.test(t);

export type CreateInput = { title: string; scope: KnowledgeScope; ownerAgentId?: string | null; kind: KnowledgeKind; text?: string; fileName?: string; fileBase64?: string };
export type ContentInput = { text?: string; fileName?: string; fileBase64?: string };
type Version = typeof knowledgeSourceVersions.$inferSelect;
type Source = typeof knowledgeSources.$inferSelect;

const cleanTitle = (t: string) => {
  const v = t.replace(/\s+/g, " ").trim();
  if (v.length < 1 || v.length > 160) throw badRequest("Judul 1–160 karakter.", undefined, "VALIDATION_ERROR");
  return v;
};
const cleanFileName = (n: string | undefined) => (n ?? "").replace(/^.*[\\/]/, "").replace(/[^\p{L}\p{N} ._()-]/gu, "").slice(0, 120);

/** Base64 ketat (tanpa mengunduh/menebak): panjang kelipatan 4, hanya alfabet base64; ukuran hasil dibatasi SEBELUM didekode. */
export function decodeBase64Strict(b64: string): Uint8Array {
  const s = b64.replace(/\s+/g, "");
  if (s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new ExtractError("format_tidak_valid", "base64");
  if (Math.floor((s.length * 3) / 4) > MAX_FILE_BYTES + 3) throw new ExtractError("terlalu_besar");
  return new Uint8Array(Buffer.from(s, "base64"));
}

/** Kombinasi jenis/isi yang salah = kesalahan INPUT (400), diperiksa SEBELUM apa pun ditulis. */
function assertShape(kind: KnowledgeKind, c: ContentInput) {
  if (kind === "teks") {
    if (typeof c.text !== "string" || c.fileBase64 !== undefined) throw badRequest('Jenis "teks" membutuhkan isi teks (bukan berkas).', undefined, "VALIDATION_ERROR");
  } else if (typeof c.fileBase64 !== "string" || c.text !== undefined) {
    throw badRequest(`Jenis "${kind}" membutuhkan berkas (bukan teks langsung).`, undefined, "VALIDATION_ERROR");
  }
}

/** Ekstraksi tanpa menyentuh DB. Kegagalan memproses isi = ExtractError (dicatat sebagai `gagal`, tanpa isi dokumen). */
async function extractInput(kind: KnowledgeKind, c: ContentInput): Promise<{ ex: Extracted; byteSize: number; note: string }> {
  if (kind === "teks") return { ex: extractTyped(c.text!), byteSize: Buffer.byteLength(c.text!, "utf8"), note: "Teks langsung" };
  const bytes = decodeBase64Strict(c.fileBase64!);
  const ex = await extractFromBytes(kind, bytes);
  const name = cleanFileName(c.fileName);
  return { ex, byteSize: bytes.length, note: `Unggah ${kind.toUpperCase()}${name ? `: ${name}` : ""}${ex.pages ? ` (${ex.pages} halaman)` : ""}` };
}

const errCat = (e: unknown): ErrorCategory => (e instanceof ExtractError ? e.category : "galat_internal");

// ───────────── tulis ─────────────
/** Fase 2 pembuatan/penggantian isi: simpan hasil ekstraksi (atau kategori galat) pada draft yang dikunci fase 1. */
/** Internal (diekspor hanya agar tes dapat menahan fase 2 secara deterministik). */
export async function finishProcessing(sourceId: string, versionId: string, token: Date, run: () => Promise<{ ex: Extracted; byteSize: number; note: string }>, actor: Actor, title: string) {
  let outcome: { ok: true; r: Awaited<ReturnType<typeof run>> } | { ok: false; category: ErrorCategory };
  try { outcome = { ok: true, r: await run() }; } catch (e) {
    outcome = { ok: false, category: errCat(e) };
  }
  return getDb().transaction(async (tx) => {
    const [src] = await tx.select().from(knowledgeSources).where(eq(knowledgeSources.id, sourceId)).for("update");
    if (!src) throw notFound("Sumber tidak ditemukan.");
    // Token: bila sumber diubah pihak lain sejak fase 1 (mis. ganti isi lagi), hasil usang dibuang agar tidak menimpa pekerjaan yang lebih baru.
    if (src.updatedAt.getTime() !== token.getTime()) throw conflict("DIGANTIKAN", "Sumber diubah saat diproses; ulangi.");
    const now = new Date();
    if (outcome.ok) {
      const { ex, byteSize, note } = outcome.r;
      await tx.update(knowledgeSourceVersions).set({ contentText: ex.text, contentSha256: sha256(ex.text), byteSize, errorCategory: null, changeNote: note }).where(eq(knowledgeSourceVersions.id, versionId));
      if (src.status === "diproses") await tx.update(knowledgeSources).set({ status: "siap_ditinjau", updatedBy: actor.by, updatedAt: now }).where(eq(knowledgeSources.id, sourceId));
      await writeAudit(tx, { ...actor.audit, action: "knowledge.processed", objectType: "knowledge_source", objectId: sourceId, metadata: { title, kind: src.kind, bytes: byteSize, chars: ex.text.length, pages: ex.pages, hiddenCharsRemoved: ex.removedHidden } });
      return { id: sourceId, versionId, status: (src.status === "diproses" ? "siap_ditinjau" : src.status) as SourceStatus, ok: true as const, errorCategory: null };
    }
    await tx.update(knowledgeSourceVersions).set({ contentText: null, contentSha256: null, errorCategory: outcome.category }).where(eq(knowledgeSourceVersions.id, versionId));
    if (src.status === "diproses") await tx.update(knowledgeSources).set({ status: "gagal", updatedBy: actor.by, updatedAt: now }).where(eq(knowledgeSources.id, sourceId));
    await writeAudit(tx, { ...actor.audit, action: "knowledge.failed", objectType: "knowledge_source", objectId: sourceId, result: "failure", metadata: { title, kind: src.kind, category: outcome.category } });
    return { id: sourceId, versionId, status: (src.status === "diproses" ? "gagal" : src.status) as SourceStatus, ok: false as const, errorCategory: outcome.category };
  });
}

export async function createSource(ctx: Ctx, input: CreateInput) {
  await gate(ctx, "manage");
  const actor = actorOf(ctx);
  const title = cleanTitle(input.title);
  assertShape(input.kind, input);
  if (input.scope === "agent" && !input.ownerAgentId) throw badRequest("Knowledge khusus agent membutuhkan agent pemilik.", undefined, "VALIDATION_ERROR");
  if (input.scope === "shared" && input.ownerAgentId) throw badRequest("Knowledge shared tidak memiliki agent pemilik.", undefined, "VALIDATION_ERROR");
  // Fase 1 (satu transaksi): sumber berstatus `diproses` + draft versi 1 kosong.
  const p1 = await getDb().transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('knowledge-title'))`);
    if (input.scope === "agent") {
      const [a] = await tx.select({ id: aiAgents.id }).from(aiAgents).where(eq(aiAgents.id, input.ownerAgentId!));
      if (!a) throw badRequest("Agent pemilik tidak ditemukan.", undefined, "VALIDATION_ERROR");
    }
    const dup = await tx.select({ id: knowledgeSources.id }).from(knowledgeSources).where(sql`lower(${knowledgeSources.title}) = lower(${title}) AND ${knowledgeSources.scope} = ${input.scope} AND ${knowledgeSources.ownerAgentId} IS NOT DISTINCT FROM ${input.ownerAgentId ?? null} AND ${knowledgeSources.status} <> 'diarsipkan'`);
    if (dup.length > 0) throw conflict("JUDUL_SUDAH_ADA", "Sudah ada sumber dengan judul itu (pada cakupan yang sama).");
    const now = new Date();
    const [src] = await tx.insert(knowledgeSources).values({ title, scope: input.scope, ownerAgentId: input.scope === "agent" ? input.ownerAgentId! : null, kind: input.kind, status: "diproses", isSample: sampleTitle(title), createdBy: actor.by, updatedBy: actor.by, createdAt: now, updatedAt: now }).returning();
    const [ver] = await tx.insert(knowledgeSourceVersions).values({ sourceId: src!.id, versionNo: 1, status: "draft", createdBy: actor.by }).returning({ id: knowledgeSourceVersions.id });
    await writeAudit(tx, { ...actor.audit, action: "knowledge.created", objectType: "knowledge_source", objectId: src!.id, metadata: { title, scope: input.scope, kind: input.kind, sample: src!.isSample } });
    return { sourceId: src!.id, versionId: ver!.id, token: src!.updatedAt };
  });
  return finishProcessing(p1.sourceId, p1.versionId, p1.token, () => extractInput(input.kind, input), actor, title);
}

/** Ganti judul dan/atau isi. Isi baru → draft (dipakai ulang bila sudah ada; bila tidak, versi baru). Sumber `aktif` tetap melayani versi terbit sampai draft diterbitkan. */
export async function updateSource(ctx: Ctx, id: string, patch: ContentInput & { title?: string }) {
  await gate(ctx, "manage");
  const actor = actorOf(ctx);
  const hasContent = patch.text !== undefined || patch.fileBase64 !== undefined;
  if (!hasContent && patch.title === undefined) throw badRequest("Tidak ada perubahan.", undefined, "VALIDATION_ERROR");
  const p1 = await getDb().transaction(async (tx) => {
    const [src] = await tx.select().from(knowledgeSources).where(eq(knowledgeSources.id, id)).for("update");
    if (!src) throw notFound("Sumber tidak ditemukan.");
    if (src.status === "diarsipkan") throw conflict("DIARSIPKAN", "Sumber yang diarsipkan tidak dapat diubah; buat sumber baru.");
    if (src.status === "diproses") throw conflict("SEDANG_DIPROSES", "Sumber sedang diproses; tunggu selesai.");
    if (hasContent) assertShape(src.kind as KnowledgeKind, patch);
    const title = patch.title !== undefined ? cleanTitle(patch.title) : src.title;
    if (patch.title !== undefined && title.toLowerCase() !== src.title.toLowerCase()) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('knowledge-title'))`);
      const dup = await tx.select({ id: knowledgeSources.id }).from(knowledgeSources).where(sql`lower(${knowledgeSources.title}) = lower(${title}) AND ${knowledgeSources.scope} = ${src.scope} AND ${knowledgeSources.ownerAgentId} IS NOT DISTINCT FROM ${src.ownerAgentId} AND ${knowledgeSources.status} <> 'diarsipkan' AND ${knowledgeSources.id} <> ${id}`);
      if (dup.length > 0) throw conflict("JUDUL_SUDAH_ADA", "Sudah ada sumber dengan judul itu (pada cakupan yang sama).");
    }
    const now = new Date();
    if (!hasContent) {
      await tx.update(knowledgeSources).set({ title, isSample: sampleTitle(title), updatedBy: actor.by, updatedAt: now }).where(eq(knowledgeSources.id, id));
      await writeAudit(tx, { ...actor.audit, action: "knowledge.renamed", objectType: "knowledge_source", objectId: id, metadata: { from: src.title, to: title } });
      return null;
    }
    const versions = await tx.select().from(knowledgeSourceVersions).where(eq(knowledgeSourceVersions.sourceId, id)).orderBy(desc(knowledgeSourceVersions.versionNo));
    const draft = versions.find((v) => v.status === "draft");
    let versionId: string;
    if (draft) {
      versionId = draft.id;
      await tx.update(knowledgeSourceVersions).set({ contentText: null, contentSha256: null, byteSize: null, errorCategory: null, changeNote: null, createdBy: actor.by }).where(eq(knowledgeSourceVersions.id, draft.id));
    } else {
      const [v] = await tx.insert(knowledgeSourceVersions).values({ sourceId: id, versionNo: (versions[0]?.versionNo ?? 0) + 1, status: "draft", createdBy: actor.by }).returning({ id: knowledgeSourceVersions.id });
      versionId = v!.id;
    }
    // Sumber yang belum aktif mengikuti status draft-nya; sumber aktif tetap `aktif` (versi terbit terus melayani).
    const [upd] = await tx.update(knowledgeSources).set({ title, isSample: sampleTitle(title), status: src.status === "aktif" ? "aktif" : "diproses", updatedBy: actor.by, updatedAt: now }).where(eq(knowledgeSources.id, id)).returning();
    await writeAudit(tx, { ...actor.audit, action: "knowledge.version_saved", objectType: "knowledge_source", objectId: id, metadata: { title, kind: src.kind, replacedDraft: Boolean(draft) } });
    return { versionId, token: upd!.updatedAt, kind: src.kind as KnowledgeKind, title };
  });
  if (!p1) return { id, versionId: null, status: null, ok: true as const, errorCategory: null };
  return finishProcessing(id, p1.versionId, p1.token, () => extractInput(p1.kind, patch), actor, p1.title);
}

export async function publishSource(ctx: Ctx, id: string) {
  await gate(ctx, "publish");
  const actor = actorOf(ctx);
  return getDb().transaction(async (tx) => {
    const [src] = await tx.select().from(knowledgeSources).where(eq(knowledgeSources.id, id)).for("update");
    if (!src) throw notFound("Sumber tidak ditemukan.");
    if (src.status === "diarsipkan") throw conflict("DIARSIPKAN", "Sumber sudah diarsipkan.");
    if (src.isSample && !allowSample()) throw conflict("CONTOH_DI_PRODUCTION", "Sumber CONTOH tidak boleh diterbitkan di production.");
    const [draft] = await tx.select().from(knowledgeSourceVersions).where(and(eq(knowledgeSourceVersions.sourceId, id), eq(knowledgeSourceVersions.status, "draft")));
    if (!draft) throw conflict("TANPA_DRAFT", "Tidak ada draft untuk diterbitkan.");
    if (src.status === "diproses" || (draft.contentText === null && draft.errorCategory === null)) throw conflict("SEDANG_DIPROSES", "Draft masih diproses.");
    if (draft.errorCategory !== null || !draft.contentText) throw conflict("DRAFT_GAGAL", "Draft gagal diproses; ganti isinya lebih dulu.");
    const now = new Date();
    await tx.update(knowledgeSourceVersions).set({ status: "diganti" }).where(and(eq(knowledgeSourceVersions.sourceId, id), eq(knowledgeSourceVersions.status, "terbit")));
    await tx.update(knowledgeSourceVersions).set({ status: "terbit", publishedBy: actor.by, publishedAt: now }).where(eq(knowledgeSourceVersions.id, draft.id));
    await tx.update(knowledgeSources).set({ status: "aktif", updatedBy: actor.by, updatedAt: now }).where(eq(knowledgeSources.id, id));
    await writeAudit(tx, { ...actor.audit, action: "knowledge.published", objectType: "knowledge_source", objectId: id, metadata: { title: src.title, scope: src.scope, versionNo: draft.versionNo } });
    return { id, versionNo: draft.versionNo };
  });
}

export async function archiveSource(ctx: Ctx, id: string) {
  await gate(ctx, "publish");
  const actor = actorOf(ctx);
  return getDb().transaction(async (tx) => {
    const [src] = await tx.select().from(knowledgeSources).where(eq(knowledgeSources.id, id)).for("update");
    if (!src) throw notFound("Sumber tidak ditemukan.");
    if (src.status === "diarsipkan") return { id, changed: false };
    await tx.update(knowledgeSources).set({ status: "diarsipkan", updatedBy: actor.by, updatedAt: new Date() }).where(eq(knowledgeSources.id, id));
    await writeAudit(tx, { ...actor.audit, action: "knowledge.archived", objectType: "knowledge_source", objectId: id, metadata: { title: src.title } });
    return { id, changed: true };
  });
}

/** Sisi SUMBER dari akses dua arah (hanya knowledge shared). Mengganti seluruh daftar agent yang diizinkan. Mengubah apa yang boleh dibaca AI ⇒ izin terbit. */
export async function setSharedAccess(ctx: Ctx, id: string, agentIds: string[]) {
  await gate(ctx, "publish");
  const actor = actorOf(ctx);
  const want = [...new Set(agentIds)];
  return getDb().transaction(async (tx) => {
    const [src] = await tx.select().from(knowledgeSources).where(eq(knowledgeSources.id, id)).for("update");
    if (!src) throw notFound("Sumber tidak ditemukan.");
    if (src.scope !== "shared") throw badRequest("Akses per agent hanya untuk knowledge shared; knowledge khusus agent hanya dipakai agent pemiliknya.", undefined, "BUKAN_SHARED");
    if (src.status === "diarsipkan") throw conflict("DIARSIPKAN", "Sumber sudah diarsipkan.");
    if (want.length > 0) {
      const found = await tx.select({ id: aiAgents.id }).from(aiAgents).where(inArray(aiAgents.id, want));
      if (found.length !== want.length) throw badRequest("Ada agent yang tidak ditemukan.", undefined, "VALIDATION_ERROR");
    }
    const before = (await tx.select({ a: knowledgeSourceAgents.agentId }).from(knowledgeSourceAgents).where(eq(knowledgeSourceAgents.sourceId, id))).map((r) => r.a);
    const added = want.filter((a) => !before.includes(a));
    const removed = before.filter((a) => !want.includes(a));
    if (removed.length > 0) await tx.delete(knowledgeSourceAgents).where(and(eq(knowledgeSourceAgents.sourceId, id), inArray(knowledgeSourceAgents.agentId, removed)));
    if (added.length > 0) await tx.insert(knowledgeSourceAgents).values(added.map((agentId) => ({ sourceId: id, agentId, createdBy: actor.by })));
    if (added.length + removed.length > 0) {
      await tx.update(knowledgeSources).set({ updatedBy: actor.by, updatedAt: new Date() }).where(eq(knowledgeSources.id, id));
      await writeAudit(tx, { ...actor.audit, action: "knowledge.access_changed", objectType: "knowledge_source", objectId: id, metadata: { title: src.title, added, removed, total: want.length } });
    }
    return { id, agentIds: want, added: added.length, removed: removed.length };
  });
}

/** Versi `diproses` yang macet (proses mati sebelum fase 2) ditandai gagal/`terhenti`. Dipanggil saat daftar dibuka; idempoten. */
export async function markStuck(now: Date = new Date(), ex: Executor = getDb()) {
  const cutoff = new Date(now.getTime() - STUCK_AFTER_MS);
  const rows = await ex.execute(sql`
    SELECT v.id AS version_id, s.id AS source_id, s.status AS source_status, s.title
    FROM knowledge_source_versions v JOIN knowledge_sources s ON s.id = v.source_id
    WHERE v.status = 'draft' AND v.content_text IS NULL AND v.error_category IS NULL AND s.updated_at < ${cutoff} AND s.status <> 'diarsipkan'`);
  const list = (rows as unknown as { rows?: Array<{ version_id: string; source_id: string; source_status: string; title: string }> }).rows ?? (rows as unknown as Array<{ version_id: string; source_id: string; source_status: string; title: string }>);
  for (const r of list) {
    await getDb().transaction(async (tx) => {
      await tx.update(knowledgeSourceVersions).set({ errorCategory: "terhenti" }).where(and(eq(knowledgeSourceVersions.id, r.version_id), sql`${knowledgeSourceVersions.contentText} IS NULL AND ${knowledgeSourceVersions.errorCategory} IS NULL`));
      if (r.source_status === "diproses") await tx.update(knowledgeSources).set({ status: "gagal", updatedAt: now }).where(eq(knowledgeSources.id, r.source_id));
      await writeAudit(tx, { actorLabel: "sistem", action: "knowledge.stuck", objectType: "knowledge_source", objectId: r.source_id, result: "failure", metadata: { title: r.title, category: "terhenti" } });
    });
  }
  return list.length;
}

// ───────────── baca ─────────────
export type SourceListItem = {
  id: string; title: string; scope: KnowledgeScope; ownerAgentId: string | null; ownerAgentName: string | null; kind: KnowledgeKind; status: SourceStatus; isSample: boolean; updatedAt: Date;
  publishedVersionNo: number | null; publishedAt: Date | null; draftVersionNo: number | null; draftState: "diproses" | "gagal" | "siap" | null; draftError: ErrorCategory | null; allowedAgents: number;
};
const asCat = (v: string | null): ErrorCategory | null => (v && (ERROR_CATEGORIES as readonly string[]).includes(v) ? (v as ErrorCategory) : v ? "galat_internal" : null);

export async function listSources(ctx: Ctx, f: { status?: SourceStatus; scope?: KnowledgeScope; q?: string } = {}): Promise<SourceListItem[]> {
  await gate(ctx, "view");
  await markStuck();
  const db = getDb();
  const where = [f.status ? eq(knowledgeSources.status, f.status) : undefined, f.scope ? eq(knowledgeSources.scope, f.scope) : undefined, f.q ? sql`lower(${knowledgeSources.title}) LIKE ${"%" + f.q.toLowerCase().replace(/[%_\\]/g, (c) => "\\" + c) + "%"}` : undefined].filter(Boolean) as ReturnType<typeof eq>[];
  const srcs = await db.select({ s: knowledgeSources, owner: aiAgents.name }).from(knowledgeSources).leftJoin(aiAgents, eq(aiAgents.id, knowledgeSources.ownerAgentId)).where(where.length ? and(...where) : undefined).orderBy(asc(sql`lower(${knowledgeSources.title})`), asc(knowledgeSources.id));
  if (srcs.length === 0) return [];
  const ids = srcs.map((r) => r.s.id);
  const vers = await db.select({ id: knowledgeSourceVersions.id, sourceId: knowledgeSourceVersions.sourceId, versionNo: knowledgeSourceVersions.versionNo, status: knowledgeSourceVersions.status, publishedAt: knowledgeSourceVersions.publishedAt, hasContent: sql<boolean>`${knowledgeSourceVersions.contentText} IS NOT NULL`, errorCategory: knowledgeSourceVersions.errorCategory }).from(knowledgeSourceVersions).where(and(inArray(knowledgeSourceVersions.sourceId, ids), inArray(knowledgeSourceVersions.status, ["draft", "terbit"])));
  const acc = await db.select({ sourceId: knowledgeSourceAgents.sourceId, n: sql<number>`count(*)::int` }).from(knowledgeSourceAgents).where(inArray(knowledgeSourceAgents.sourceId, ids)).groupBy(knowledgeSourceAgents.sourceId);
  return srcs.map(({ s, owner }) => {
    const pub = vers.find((v) => v.sourceId === s.id && v.status === "terbit");
    const dr = vers.find((v) => v.sourceId === s.id && v.status === "draft");
    return {
      id: s.id, title: s.title, scope: s.scope as KnowledgeScope, ownerAgentId: s.ownerAgentId, ownerAgentName: owner, kind: s.kind as KnowledgeKind, status: s.status as SourceStatus, isSample: s.isSample, updatedAt: s.updatedAt,
      publishedVersionNo: pub?.versionNo ?? null, publishedAt: pub?.publishedAt ?? null, draftVersionNo: dr?.versionNo ?? null,
      draftState: dr ? (dr.errorCategory ? "gagal" : dr.hasContent ? "siap" : "diproses") : null, draftError: dr ? asCat(dr.errorCategory) : null, allowedAgents: acc.find((a) => a.sourceId === s.id)?.n ?? 0,
    };
  });
}

export async function getSource(ctx: Ctx, id: string) {
  await gate(ctx, "view");
  const db = getDb();
  const [src] = await db.select().from(knowledgeSources).where(eq(knowledgeSources.id, id));
  if (!src) throw notFound("Sumber tidak ditemukan.");
  const versions = await db.select().from(knowledgeSourceVersions).where(eq(knowledgeSourceVersions.sourceId, id)).orderBy(desc(knowledgeSourceVersions.versionNo));
  const access = await db.select({ agentId: knowledgeSourceAgents.agentId }).from(knowledgeSourceAgents).where(eq(knowledgeSourceAgents.sourceId, id));
  const view = (v: Version) => ({ id: v.id, versionNo: v.versionNo, status: v.status, byteSize: v.byteSize, sha256: v.contentSha256, errorCategory: asCat(v.errorCategory), changeNote: v.changeNote, createdAt: v.createdAt, publishedAt: v.publishedAt, chars: v.contentText?.length ?? null });
  const draft = versions.find((v) => v.status === "draft");
  const pub = versions.find((v) => v.status === "terbit");
  return {
    source: { id: src.id, title: src.title, scope: src.scope, ownerAgentId: src.ownerAgentId, kind: src.kind, status: src.status, isSample: src.isSample, updatedAt: src.updatedAt } as Pick<Source, "id" | "title" | "scope" | "ownerAgentId" | "kind" | "status" | "isSample" | "updatedAt">,
    versions: versions.map(view),
    draftText: draft?.contentText ?? null,
    publishedText: pub?.contentText ?? null,
    allowedAgentIds: access.map((a) => a.agentId),
  };
}

/** Daftar ringkas agent untuk memilih akses (BUKAN CRUD agent — itu butir 6). */
export async function listAgentsBrief(ctx: Ctx) {
  await gate(ctx, "view");
  return getDb().select({ id: aiAgents.id, name: aiAgents.name, status: aiAgents.status }).from(aiAgents).orderBy(asc(sql`lower(${aiAgents.name})`));
}

// ───────────── pencarian untuk agent (akses DUA ARAH + FTS, ADR-0011) ─────────────
export type KnowledgeHit = { sourceId: string; versionId: string; versionNo: number; title: string; scope: KnowledgeScope; excerpt: string; truncated: boolean; rank: number };

/**
 * Hanya sumber yang memenuhi SEMUA: agent aktif dengan versi TERBIT yang MEMILIH sumber itu (sisi agent) · sumber `aktif` dengan versi TERBIT ·
 * (shared → agent ada di daftar izin sumber | khusus agent → agent adalah pemiliknya) · CONTOH hanya bila `allowSample`. Penyaringan terjadi DI SQL,
 * sebelum satu baris isi pun dibaca; pencarian teks hanya berjalan pada himpunan itu. Data keluaran = potongan versi terbit (tidak pernah draft).
 */
export async function searchForAgent(agentId: string, query: string, opts: { allowSample: boolean; limit?: number }, ex: Executor = getDb()): Promise<KnowledgeHit[]> {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 300);
  if (q.length === 0) return [];
  const limit = Math.min(Math.max(opts.limit ?? 5, 1), MAX_SEARCH_RESULTS);
  const res = await ex.execute(sql`
    SELECT s.id AS source_id, v.id AS version_id, v.version_no, s.title, s.scope,
           left(v.content_text, ${MAX_CONTEXT_CHARS}) AS excerpt, length(v.content_text) > ${MAX_CONTEXT_CHARS} AS truncated, ts_rank(v.content_tsv, tq.q) AS rank
    FROM ai_agents a
    JOIN ai_agent_versions av ON av.agent_id = a.id AND av.status = 'terbit'
    JOIN ai_agent_version_sources avs ON avs.version_id = av.id AND avs.knowledge_source_id IS NOT NULL
    JOIN knowledge_sources s ON s.id = avs.knowledge_source_id
    JOIN knowledge_source_versions v ON v.source_id = s.id AND v.status = 'terbit'
    CROSS JOIN (SELECT websearch_to_tsquery('indonesian', ${q}) AS q) tq
    WHERE a.id = ${agentId} AND a.status = 'aktif' AND s.status = 'aktif'
      AND ((s.scope = 'agent' AND s.owner_agent_id = a.id)
        OR (s.scope = 'shared' AND EXISTS (SELECT 1 FROM knowledge_source_agents ksa WHERE ksa.source_id = s.id AND ksa.agent_id = a.id)))
      AND (${opts.allowSample} OR NOT s.is_sample)
      AND v.content_tsv @@ tq.q
    ORDER BY rank DESC, s.title ASC, s.id ASC
    LIMIT ${limit}`);
  const rows = (res as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? (res as unknown as Array<Record<string, unknown>>);
  return rows.map((r) => ({ sourceId: String(r.source_id), versionId: String(r.version_id), versionNo: Number(r.version_no), title: String(r.title), scope: r.scope as KnowledgeScope, excerpt: String(r.excerpt), truncated: Boolean(r.truncated), rank: Number(r.rank) }));
}

/** Uji pencarian untuk pengelola: apa yang AKAN ditemukan agent ini (bukan jalur AI). */
export async function testSearch(ctx: Ctx, agentId: string, query: string) {
  await gate(ctx, "manage");
  return searchForAgent(agentId, query, { allowSample: allowSample(), limit: 5 });
}
