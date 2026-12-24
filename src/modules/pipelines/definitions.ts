/**
 * Definisi pipeline (GLOBAL): pipeline, status berkategori Terbuka/Menang/Gagal, alasan gagal, kategori keluhan.
 * Semua perubahan memerlukan `pipeline.manage` dengan cakupan SEMUA channel (definisi dipakai lintas channel) dan teraudit. Tidak ada penghapusan: diarsipkan.
 * ASUMSI (D-11, D-23: Terbuka): isi default = usulan di docs/decisions.md; lihat `defaults.ts`.
 */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { pipelineItems, pipelineOptions, pipelineStatuses, pipelines } from "@/db/schema";
import { getDb, type Executor } from "@/db/client";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import { mapDbError } from "@/modules/shared/db-errors";
import type { Ctx } from "@/modules/shared/context";
import { DEFAULT_PIPELINES } from "./defaults";
import { UUID, needPipelines } from "./flag";

const CATEGORIES = ["terbuka", "menang", "gagal"] as const;
export type StatusCategory = (typeof CATEGORIES)[number];
const norm = (s: unknown) => (typeof s === "string" ? s.normalize("NFC").replace(/\s+/g, " ").trim() : "");

const UNIQUE = {
  pipelines_name_unique: ["PIPELINE_NAME_TAKEN", "Nama pipeline sudah dipakai (huruf besar/kecil tidak dibedakan)."] as [string, string],
  pipeline_statuses_name_unique: ["STATUS_NAME_TAKEN", "Nama status sudah dipakai pada pipeline ini."] as [string, string],
  pipeline_options_name_unique: ["OPTION_NAME_TAKEN", "Nama pilihan sudah dipakai pada pipeline ini."] as [string, string],
};

const mayView = (ctx: Ctx) => ["pipeline.view", "pipeline.create", "pipeline.update", "pipeline.archive", "pipeline.manage", "report.view"].some((p) => ctx.perms.canAny(p));
const needManage = (ctx: Ctx) => { if (!ctx.perms.can("pipeline.manage")) throw forbidden(); };

export type PipelineDef = {
  id: string; name: string; kind: "umum" | "komplain"; status: "aktif" | "arsip"; position: number; isDefault: boolean;
  statuses: { id: string; name: string; category: StatusCategory; position: number; status: "aktif" | "arsip"; items?: number }[];
  failReasons: { id: string; name: string; status: "aktif" | "arsip" }[];
  complaintCategories: { id: string; name: string; status: "aktif" | "arsip" }[];
};

/** Daftar definisi lengkap. Penghitung item per status hanya untuk pengelola definisi (cakupan semua channel) — agar tidak membocorkan jumlah data channel lain. */
export async function listPipelines(ctx: Ctx, o: { includeArchived?: boolean } = {}): Promise<PipelineDef[]> {
  await needPipelines();
  if (!mayView(ctx)) throw forbidden();
  const db = getDb();
  const ps = await db.select().from(pipelines).where(o.includeArchived ? undefined : eq(pipelines.status, "aktif")).orderBy(asc(pipelines.position), asc(sql`lower(${pipelines.name})`));
  if (!ps.length) return [];
  const ids = ps.map((p) => p.id);
  const sts = await db.select().from(pipelineStatuses).where(and(inArray(pipelineStatuses.pipelineId, ids), o.includeArchived ? undefined : eq(pipelineStatuses.status, "aktif"))).orderBy(asc(pipelineStatuses.position), asc(pipelineStatuses.createdAt));
  const ops = await db.select().from(pipelineOptions).where(and(inArray(pipelineOptions.pipelineId, ids), o.includeArchived ? undefined : eq(pipelineOptions.status, "aktif"))).orderBy(asc(pipelineOptions.position), asc(sql`lower(${pipelineOptions.name})`));
  const counts = ctx.perms.can("pipeline.manage")
    ? (await db.execute(sql`SELECT status_id, count(*)::int AS n FROM pipeline_items WHERE archived_at IS NULL GROUP BY status_id`)).rows as { status_id: string; n: number }[]
    : null;
  return ps.map((p) => ({
    id: p.id, name: p.name, kind: p.kind as "umum" | "komplain", status: p.status as "aktif" | "arsip", position: p.position, isDefault: p.isDefault,
    statuses: sts.filter((s) => s.pipelineId === p.id).map((s) => ({ id: s.id, name: s.name, category: s.category as StatusCategory, position: s.position, status: s.status as "aktif" | "arsip", ...(counts ? { items: counts.find((c) => c.status_id === s.id)?.n ?? 0 } : {}) })),
    failReasons: ops.filter((x) => x.pipelineId === p.id && x.kind === "alasan_gagal").map((x) => ({ id: x.id, name: x.name, status: x.status as "aktif" | "arsip" })),
    complaintCategories: ops.filter((x) => x.pipelineId === p.id && x.kind === "kategori_keluhan").map((x) => ({ id: x.id, name: x.name, status: x.status as "aktif" | "arsip" })),
  }));
}

/** Membuat tiga pipeline default (D-11, ASUMSI) yang BELUM ada (berdasarkan nama). Idempoten; dipanggil atas tindakan eksplisit pengguna berizin. */
export async function ensureDefaultPipelines(ctx: Ctx) {
  await needPipelines();
  needManage(ctx);
  return getDb().transaction(async (tx) => {
    const created: string[] = [];
    const [{ n } = { n: 0 }] = (await tx.execute(sql`SELECT coalesce(max(position), -1) + 1 AS n FROM pipelines`)).rows as { n: number }[];
    let pos = Number(n);
    for (const d of DEFAULT_PIPELINES) {
      const [exists] = await tx.select({ id: pipelines.id }).from(pipelines).where(sql`lower(${pipelines.name}) = lower(${d.name})`);
      if (exists) continue;
      const [p] = await tx.insert(pipelines).values({ name: d.name, kind: d.kind, position: pos++, isDefault: true, createdBy: ctx.user.id, updatedBy: ctx.user.id }).returning({ id: pipelines.id });
      await tx.insert(pipelineStatuses).values(d.statuses.map((s, i) => ({ pipelineId: p!.id, name: s.name, category: s.category, position: i })));
      if (d.failReasons.length) await tx.insert(pipelineOptions).values(d.failReasons.map((name, i) => ({ pipelineId: p!.id, kind: "alasan_gagal", name, position: i })));
      if (d.complaintCategories.length) await tx.insert(pipelineOptions).values(d.complaintCategories.map((name, i) => ({ pipelineId: p!.id, kind: "kategori_keluhan", name, position: i })));
      created.push(d.name);
      await writeAudit(tx, { ...auditFor(ctx), action: "pipeline.created", objectType: "pipeline", objectId: p!.id, metadata: { name: d.name, kind: d.kind, source: "default_D-11_ASUMSI", statuses: d.statuses.length } });
    }
    return { created };
  });
}

export async function createPipeline(ctx: Ctx, i: { name: string; kind?: "umum" | "komplain"; statuses: { name: string; category: StatusCategory }[]; failReasons?: string[]; complaintCategories?: string[] }) {
  await needPipelines();
  needManage(ctx);
  const name = norm(i.name);
  if (!name || name.length > 80) throw badRequest("Nama pipeline wajib diisi (maks. 80 karakter).", undefined, "VALIDATION_ERROR");
  const kind = i.kind ?? "umum";
  if (kind !== "umum" && kind !== "komplain") throw badRequest("Jenis pipeline tidak dikenal.", undefined, "VALIDATION_ERROR");
  const statuses = (i.statuses ?? []).map((s) => ({ name: norm(s.name), category: s.category }));
  if (!statuses.length || statuses.some((s) => !s.name || s.name.length > 60 || !CATEGORIES.includes(s.category))) throw badRequest("Setiap status wajib bernama (maks. 60 karakter) dan berkategori Terbuka/Menang/Gagal.", undefined, "VALIDATION_ERROR");
  if (!statuses.some((s) => s.category === "terbuka")) throw badRequest("Pipeline wajib memiliki minimal satu status berkategori Terbuka (status awal).", undefined, "VALIDATION_ERROR");
  if (new Set(statuses.map((s) => s.name.toLowerCase())).size !== statuses.length) throw badRequest("Nama status tidak boleh kembar.", undefined, "VALIDATION_ERROR");
  const reasons = [...new Set((i.failReasons ?? []).map(norm).filter(Boolean))];
  const cats = [...new Set((i.complaintCategories ?? []).map(norm).filter(Boolean))];
  if (cats.length && kind !== "komplain") throw badRequest("Kategori keluhan hanya untuk pipeline jenis komplain.", undefined, "VALIDATION_ERROR");
  if (statuses.some((s) => s.category === "gagal") && reasons.length === 0) throw badRequest("Pipeline dengan status Gagal wajib memiliki minimal satu alasan gagal.", undefined, "VALIDATION_ERROR");
  try {
    return await getDb().transaction(async (tx) => {
      const [{ n } = { n: 0 }] = (await tx.execute(sql`SELECT coalesce(max(position), -1) + 1 AS n FROM pipelines`)).rows as { n: number }[];
      const [p] = await tx.insert(pipelines).values({ name, kind, position: Number(n), createdBy: ctx.user.id, updatedBy: ctx.user.id }).returning({ id: pipelines.id });
      await tx.insert(pipelineStatuses).values(statuses.map((s, k) => ({ pipelineId: p!.id, name: s.name, category: s.category, position: k })));
      if (reasons.length) await tx.insert(pipelineOptions).values(reasons.map((r, k) => ({ pipelineId: p!.id, kind: "alasan_gagal", name: r, position: k })));
      if (cats.length) await tx.insert(pipelineOptions).values(cats.map((r, k) => ({ pipelineId: p!.id, kind: "kategori_keluhan", name: r, position: k })));
      await writeAudit(tx, { ...auditFor(ctx), action: "pipeline.created", objectType: "pipeline", objectId: p!.id, metadata: { name, kind, statuses: statuses.length } });
      return { id: p!.id };
    });
  } catch (e) { return mapDbError(e, { unique: UNIQUE }); }
}

export async function updatePipeline(ctx: Ctx, id: string, i: { name?: string; archived?: boolean }) {
  await needPipelines();
  needManage(ctx);
  if (!UUID.test(id)) throw notFound("Pipeline tidak ditemukan.");
  try {
    return await getDb().transaction(async (tx) => {
      const [cur] = await tx.select().from(pipelines).where(eq(pipelines.id, id)).for("update");
      if (!cur) throw notFound("Pipeline tidak ditemukan.");
      const set: Partial<typeof pipelines.$inferInsert> = {};
      const changed: string[] = [];
      if (i.name !== undefined) { const n = norm(i.name); if (!n || n.length > 80) throw badRequest("Nama pipeline wajib diisi (maks. 80 karakter).", undefined, "VALIDATION_ERROR"); if (n !== cur.name) { set.name = n; changed.push("name"); } }
      if (i.archived !== undefined && (i.archived ? "arsip" : "aktif") !== cur.status) { set.status = i.archived ? "arsip" : "aktif"; changed.push(i.archived ? "diarsipkan" : "dipulihkan"); }
      if (!changed.length) return { id, changed: false };
      await tx.update(pipelines).set({ ...set, updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(pipelines.id, id));
      await writeAudit(tx, { ...auditFor(ctx), action: "pipeline.updated", objectType: "pipeline", objectId: id, metadata: { changed, name: set.name ?? cur.name } });
      return { id, changed: true };
    });
  } catch (e) { return mapDbError(e, { unique: UNIQUE }); }
}

async function loadStatus(tx: Executor, id: string) {
  if (!UUID.test(id)) throw notFound("Status tidak ditemukan.");
  const [s] = await tx.select().from(pipelineStatuses).where(eq(pipelineStatuses.id, id)).for("update");
  if (!s) throw notFound("Status tidak ditemukan.");
  return s;
}
const itemsIn = async (tx: Executor, statusId: string) => ((await tx.select({ n: sql<number>`count(*)::int` }).from(pipelineItems).where(and(eq(pipelineItems.statusId, statusId), isNull(pipelineItems.archivedAt))))[0]?.n ?? 0);

export async function addStatus(ctx: Ctx, pipelineId: string, i: { name: string; category: StatusCategory; position?: number }) {
  await needPipelines();
  needManage(ctx);
  const name = norm(i.name);
  if (!name || name.length > 60) throw badRequest("Nama status wajib diisi (maks. 60 karakter).", undefined, "VALIDATION_ERROR");
  if (!CATEGORIES.includes(i.category)) throw badRequest("Kategori status harus Terbuka, Menang, atau Gagal.", undefined, "VALIDATION_ERROR");
  if (!UUID.test(pipelineId)) throw notFound("Pipeline tidak ditemukan.");
  try {
    return await getDb().transaction(async (tx) => {
      const [p] = await tx.select().from(pipelines).where(eq(pipelines.id, pipelineId)).for("update");
      if (!p) throw notFound("Pipeline tidak ditemukan.");
      const [{ n } = { n: 0 }] = (await tx.execute(sql`SELECT coalesce(max(position), -1) + 1 AS n FROM pipeline_statuses WHERE pipeline_id = ${pipelineId}::uuid`)).rows as { n: number }[];
      const [s] = await tx.insert(pipelineStatuses).values({ pipelineId, name, category: i.category, position: i.position ?? Number(n) }).returning({ id: pipelineStatuses.id });
      await writeAudit(tx, { ...auditFor(ctx), action: "pipeline_status.created", objectType: "pipeline_status", objectId: s!.id, metadata: { pipelineId, name, category: i.category } });
      return { id: s!.id };
    });
  } catch (e) { return mapDbError(e, { unique: UNIQUE }); }
}

/**
 * Ubah status: nama/urutan bebas; KATEGORI dan ARSIP dikunci selama masih ada data aktif pada status itu (pindahkan datanya dulu) agar riwayat penutupan tidak berubah makna.
 * Status Terbuka aktif TERAKHIR pada sebuah pipeline tidak dapat diarsipkan/diubah kategorinya (pipeline butuh status awal).
 */
export async function updateStatus(ctx: Ctx, id: string, i: { name?: string; category?: StatusCategory; position?: number; archived?: boolean }) {
  await needPipelines();
  needManage(ctx);
  try {
    return await getDb().transaction(async (tx) => {
      const cur = await loadStatus(tx, id);
      const set: Partial<typeof pipelineStatuses.$inferInsert> = {};
      const changed: string[] = [];
      if (i.name !== undefined) { const n = norm(i.name); if (!n || n.length > 60) throw badRequest("Nama status wajib diisi (maks. 60 karakter).", undefined, "VALIDATION_ERROR"); if (n !== cur.name) { set.name = n; changed.push("name"); } }
      if (i.position !== undefined && i.position !== cur.position) { set.position = i.position; changed.push("position"); }
      const wantCat = i.category ?? (cur.category as StatusCategory);
      const wantStatus = i.archived === undefined ? cur.status : i.archived ? "arsip" : "aktif";
      const catChanges = wantCat !== cur.category, archChanges = wantStatus !== cur.status;
      if (catChanges || archChanges) {
        if (!CATEGORIES.includes(wantCat)) throw badRequest("Kategori status harus Terbuka, Menang, atau Gagal.", undefined, "VALIDATION_ERROR");
        const used = await itemsIn(tx, id);
        if (used > 0 && (catChanges || (archChanges && wantStatus === "arsip"))) throw conflict("STATUS_IN_USE", `Masih ada ${used} data aktif pada status ini. Pindahkan datanya ke status lain terlebih dahulu.`, { items: used });
        const leavesOpen = cur.category === "terbuka" && cur.status === "aktif" && ((catChanges && wantCat !== "terbuka") || wantStatus === "arsip");
        if (leavesOpen) {
          const [{ n } = { n: 0 }] = (await tx.execute(sql`SELECT count(*)::int AS n FROM pipeline_statuses WHERE pipeline_id = ${cur.pipelineId}::uuid AND category = 'terbuka' AND status = 'aktif' AND id <> ${id}::uuid`)).rows as { n: number }[];
          if (Number(n) === 0) throw conflict("LAST_OPEN_STATUS", "Pipeline harus memiliki minimal satu status Terbuka yang aktif.");
        }
        if (catChanges) { set.category = wantCat; changed.push("category"); }
        if (archChanges) { set.status = wantStatus; changed.push(wantStatus === "arsip" ? "diarsipkan" : "dipulihkan"); }
      }
      if (!changed.length) return { id, changed: false };
      await tx.update(pipelineStatuses).set({ ...set, updatedAt: new Date() }).where(eq(pipelineStatuses.id, id));
      await writeAudit(tx, { ...auditFor(ctx), action: "pipeline_status.updated", objectType: "pipeline_status", objectId: id, metadata: { pipelineId: cur.pipelineId, changed, name: set.name ?? cur.name } });
      return { id, changed: true };
    });
  } catch (e) { return mapDbError(e, { unique: UNIQUE }); }
}

export async function addOption(ctx: Ctx, pipelineId: string, i: { kind: "alasan_gagal" | "kategori_keluhan"; name: string }) {
  await needPipelines();
  needManage(ctx);
  const name = norm(i.name);
  if (!name || name.length > 80) throw badRequest("Nama pilihan wajib diisi (maks. 80 karakter).", undefined, "VALIDATION_ERROR");
  if (i.kind !== "alasan_gagal" && i.kind !== "kategori_keluhan") throw badRequest("Jenis pilihan tidak dikenal.", undefined, "VALIDATION_ERROR");
  if (!UUID.test(pipelineId)) throw notFound("Pipeline tidak ditemukan.");
  try {
    return await getDb().transaction(async (tx) => {
      const [p] = await tx.select().from(pipelines).where(eq(pipelines.id, pipelineId)).for("update");
      if (!p) throw notFound("Pipeline tidak ditemukan.");
      if (i.kind === "kategori_keluhan" && p.kind !== "komplain") throw badRequest("Kategori keluhan hanya untuk pipeline jenis komplain.", undefined, "VALIDATION_ERROR");
      const [{ n } = { n: 0 }] = (await tx.execute(sql`SELECT coalesce(max(position), -1) + 1 AS n FROM pipeline_options WHERE pipeline_id = ${pipelineId}::uuid AND kind = ${i.kind}`)).rows as { n: number }[];
      const [o] = await tx.insert(pipelineOptions).values({ pipelineId, kind: i.kind, name, position: Number(n) }).returning({ id: pipelineOptions.id });
      await writeAudit(tx, { ...auditFor(ctx), action: "pipeline_option.created", objectType: "pipeline_option", objectId: o!.id, metadata: { pipelineId, kind: i.kind, name } });
      return { id: o!.id };
    });
  } catch (e) { return mapDbError(e, { unique: UNIQUE }); }
}

/** Ubah nama / arsipkan pilihan. Mengarsipkan alasan yang sudah dipakai data lama diperbolehkan (data lama tetap utuh; pilihan baru tidak dapat memakainya). */
export async function updateOption(ctx: Ctx, id: string, i: { name?: string; archived?: boolean }) {
  await needPipelines();
  needManage(ctx);
  if (!UUID.test(id)) throw notFound("Pilihan tidak ditemukan.");
  try {
    return await getDb().transaction(async (tx) => {
      const [cur] = await tx.select().from(pipelineOptions).where(eq(pipelineOptions.id, id)).for("update");
      if (!cur) throw notFound("Pilihan tidak ditemukan.");
      const set: Partial<typeof pipelineOptions.$inferInsert> = {};
      const changed: string[] = [];
      if (i.name !== undefined) { const n = norm(i.name); if (!n || n.length > 80) throw badRequest("Nama pilihan wajib diisi (maks. 80 karakter).", undefined, "VALIDATION_ERROR"); if (n !== cur.name) { set.name = n; changed.push("name"); } }
      if (i.archived !== undefined && (i.archived ? "arsip" : "aktif") !== cur.status) {
        if (i.archived && cur.kind === "alasan_gagal") {
          const [{ n } = { n: 0 }] = (await tx.execute(sql`SELECT count(*)::int AS n FROM pipeline_options WHERE pipeline_id = ${cur.pipelineId}::uuid AND kind = 'alasan_gagal' AND status = 'aktif' AND id <> ${id}::uuid`)).rows as { n: number }[];
          const [{ g } = { g: 0 }] = (await tx.execute(sql`SELECT count(*)::int AS g FROM pipeline_statuses WHERE pipeline_id = ${cur.pipelineId}::uuid AND category = 'gagal' AND status = 'aktif'`)).rows as { g: number }[];
          if (Number(n) === 0 && Number(g) > 0) throw conflict("LAST_FAIL_REASON", "Pipeline ini masih punya status Gagal: sisakan minimal satu alasan gagal yang aktif.");
        }
        set.status = i.archived ? "arsip" : "aktif"; changed.push(i.archived ? "diarsipkan" : "dipulihkan");
      }
      if (!changed.length) return { id, changed: false };
      await tx.update(pipelineOptions).set(set).where(eq(pipelineOptions.id, id));
      await writeAudit(tx, { ...auditFor(ctx), action: "pipeline_option.updated", objectType: "pipeline_option", objectId: id, metadata: { pipelineId: cur.pipelineId, kind: cur.kind, changed, name: set.name ?? cur.name } });
      return { id, changed: true };
    });
  } catch (e) { return mapDbError(e, { unique: UNIQUE }); }
}
