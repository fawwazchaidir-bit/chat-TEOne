/**
 * JADWAL AKTIF per batch (D-25): impor CSV dengan laporan per baris, ubah baris (konkurensi optimistis), tutup lebih awal, terbitkan, arsipkan, hapus draft.
 * Aturan inti yang ditegakkan DUA lapis (layanan + pemicu database TE023): data PENAWARAN pada baris TERBIT tidak pernah berubah diam-diam — mengubahnya
 * mengembalikan baris ke draft (tidak ditawarkan) sampai diterbitkan ulang; MENUTUP (Tutup/Penuh/Belum ada jadwal) tidak perlu terbit ulang.
 * Izin GLOBAL (cakupan semua channel): `programcard.manage` untuk impor/ubah/hapus draft; `programcard.publish` untuk terbit/arsip. Fitur di balik flag `ai_agents`.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb, PG_ERR, pgErrorCode, type Executor } from "@/db/client";
import { programBatches, programCardCodes } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { writeAudit } from "@/modules/audit";
import { requireFeature } from "@/modules/feature-flags";
import type { Ctx } from "@/modules/shared/context";
import { actorOf, type Actor } from "./actor";
import type { BatchRow } from "./batches";
import { formatCutoffWib, normalisasiSel, parseCutoffWib, parseManualStatus, validateRegistrationUrl } from "./cells";
import { batchKey, parseCsv, validateJadwalRecords, type JadwalInput, type JadwalRowReport } from "./jadwal-csv";
import { kelengkapanBatch } from "./kelengkapan";
import { bolehDitawarkan, statusEfektif } from "./status-efektif";


async function gate(ctx: Ctx, kind: "view" | "manage" | "publish") {
  await requireFeature("ai_agents");
  const ok = kind === "view" ? ctx.perms.can("programcard.manage") || ctx.perms.can("programcard.publish") : ctx.perms.can(kind === "manage" ? "programcard.manage" : "programcard.publish");
  if (!ok) throw forbidden();
}
const allowSample = () => getEnv().APP_ENV !== "production";

// ───────────── perbandingan ─────────────
const OFFER_FIELDS = ["batchCode", "program", "skema", "kota", "trainingDates", "durationText", "examDate", "examLocation", "method", "priceText", "dpText", "quotaText", "registrationUrl", "isSample"] as const;
type OfferComparable = Pick<BatchRow, (typeof OFFER_FIELDS)[number] | "cutoffAt" | "manualStatus" | "flyerRef" | "internalNote">;

/**
 * Penjaga DB (TE020–TE023) dipetakan ke 409 yang dapat dipahami (lapisan kedua di bawah pemeriksaan layanan; temuan audit B-1: sebelumnya 500 `INTERNAL`).
 * Mengembalikan galat untuk dilempar, atau `null` bila bukan galat penjaga batch.
 */
export function batchDbError(e: unknown): ReturnType<typeof conflict> | null {
  switch (pgErrorCode(e)) {
    case PG_ERR.BATCH_VERSION_BUMP: return conflict("VERSION_CONFLICT", "Versi baris tidak sesuai. Muat ulang lalu ulangi perubahan.");
    case PG_ERR.BATCH_KODE_IMMUTABLE: return conflict("KODE_TIDAK_DAPAT_DIUBAH", "KODE jadwal tidak dapat diubah; buat baris baru dengan KODE yang benar.");
    case PG_ERR.BATCH_ONLY_DRAFT_DELETE: return conflict("BARIS_BUKAN_DRAFT", "Hanya baris draft yang dapat dihapus; baris terbit/diarsipkan adalah riwayat.");
    case PG_ERR.BATCH_TERBIT_LOCKED: return conflict("BARIS_TERBIT_TERKUNCI", "Data penawaran pada baris yang sedang terbit tidak dapat diubah langsung; kembalikan baris ke draft lebih dulu.");
    default: return null;
  }
}

/** Apakah data PENAWARAN berubah (atau baris tutup dibuka kembali)? Perubahan semacam itu pada baris terbit mewajibkan terbit ulang. */
export function offerChanged(old: OfferComparable, next: OfferComparable): boolean {
  if (OFFER_FIELDS.some((f) => (old[f] ?? null) !== (next[f] ?? null))) return true;
  if ((old.cutoffAt?.getTime() ?? null) !== (next.cutoffAt?.getTime() ?? null)) return true;
  return old.manualStatus !== "buka" && next.manualStatus === "buka";
}
const equalAll = (old: OfferComparable, next: OfferComparable) => !offerChanged(old, next) && old.manualStatus === next.manualStatus && (old.flyerRef ?? null) === (next.flyerRef ?? null) && (old.internalNote ?? null) === (next.internalNote ?? null);

// ───────────── daftar ─────────────
export type BatchFilters = { kode?: string; publish?: "draft" | "terbit" | "diarsipkan"; q?: string };

export async function listBatches(ctx: Ctx, f: BatchFilters = {}, now: Date = new Date()) {
  await gate(ctx, "view");
  const db = getDb();
  const where = [
    ...(f.kode ? [sql`lower(${programBatches.kode}) = lower(${f.kode.trim()})`] : []),
    ...(f.publish ? [eq(programBatches.publishStatus, f.publish)] : []),
    ...(f.q?.trim() ? [sql`(${programBatches.kode} ILIKE ${`%${f.q.trim()}%`} OR ${programBatches.batchCode} ILIKE ${`%${f.q.trim()}%`} OR ${programBatches.program} ILIKE ${`%${f.q.trim()}%`})`] : []),
  ];
  const [rows, codes] = await Promise.all([
    db.select().from(programBatches).where(where.length ? and(...where) : undefined).orderBy(asc(programBatches.kode), asc(programBatches.cutoffAt), asc(programBatches.batchCode)).limit(1000),
    db.select({ kode: programCardCodes.kode }).from(programCardCodes),
  ]);
  const mapped = new Set(codes.map((c) => c.kode.toLowerCase()));
  return rows.map((r) => ({
    id: r.id, kode: r.kode, batchCode: r.batchCode, program: r.program, skema: r.skema, kota: r.kota, manualStatus: r.manualStatus,
    cutoffAt: r.cutoffAt?.toISOString() ?? null, cutoffWib: r.cutoffAt ? formatCutoffWib(r.cutoffAt) : null,
    trainingDates: r.trainingDates, durationText: r.durationText, examDate: r.examDate, examLocation: r.examLocation, method: r.method,
    priceText: r.priceText, dpText: r.dpText, quotaText: r.quotaText, registrationUrl: r.registrationUrl, flyerRef: r.flyerRef, internalNote: r.internalNote,
    publishStatus: r.publishStatus, isSample: r.isSample, version: r.version, updatedAt: r.updatedAt.toISOString(),
    statusEfektif: statusEfektif(r, now), offerable: bolehDitawarkan(r, now, { allowSample: allowSample() }),
    kelengkapan: kelengkapanBatch(r), kodeTanpaKartu: !mapped.has(r.kode.toLowerCase()),
  }));
}

// ───────────── impor CSV ─────────────
export type ImportAction = "baru" | "diperbarui" | "kembali_ke_draft" | "tidak_berubah";
type Plan = { input: JadwalInput; action: ImportAction; existing: BatchRow | null };

async function findExisting(ex: Executor, k: { kode: string; batchCode: string; skema: string; kota: string }, lock = false): Promise<BatchRow | null> {
  const q = ex.select().from(programBatches).where(sql`lower(${programBatches.kode}) = lower(${k.kode}) AND lower(${programBatches.batchCode}) = lower(${k.batchCode}) AND lower(${programBatches.skema}) = lower(${k.skema}) AND lower(${programBatches.kota}) = lower(${k.kota})`);
  const [r] = lock ? await q.for("update") : await q;
  return r ?? null;
}
const asComparable = (i: JadwalInput): OfferComparable => ({ ...i, trainingDates: i.trainingDates, flyerRef: i.flyerRef, internalNote: i.internalNote });

export async function planJadwalImport(ex: Executor, accepted: readonly JadwalInput[], lock = false): Promise<Plan[]> {
  const out: Plan[] = [];
  for (const input of accepted) {
    const existing = await findExisting(ex, input, lock);
    let action: ImportAction;
    if (!existing) action = "baru";
    else if (equalAll(existing, asComparable(input)) && existing.publishStatus !== "diarsipkan") action = "tidak_berubah";
    else if (existing.publishStatus === "diarsipkan") action = "kembali_ke_draft";
    else if (existing.publishStatus === "terbit") action = offerChanged(existing, asComparable(input)) ? "kembali_ke_draft" : "diperbarui";
    else action = "diperbarui";
    out.push({ input, action, existing });
  }
  return out;
}

const valuesOf = (i: JadwalInput) => ({
  program: i.program, manualStatus: i.manualStatus, cutoffAt: i.cutoffAt, trainingDates: i.trainingDates, durationText: i.durationText, examDate: i.examDate, examLocation: i.examLocation, method: i.method,
  priceText: i.priceText, dpText: i.dpText, quotaText: i.quotaText, registrationUrl: i.registrationUrl, flyerRef: i.flyerRef, internalNote: i.internalNote, isSample: i.isSample,
});

/** Menerapkan rencana impor (di dalam transaksi). Dipakai route dan skrip operator. */
export async function applyJadwalPlan(tx: Executor, actor: Actor, plan: readonly Plan[]): Promise<Record<ImportAction, number>> {
  const counts: Record<ImportAction, number> = { baru: 0, diperbarui: 0, kembali_ke_draft: 0, tidak_berubah: 0 };
  for (const p of plan) {
    counts[p.action]++;
    if (p.action === "tidak_berubah") continue;
    if (p.action === "baru") {
      await tx.insert(programBatches).values({ kode: p.input.kode, batchCode: p.input.batchCode, skema: p.input.skema, kota: p.input.kota, ...valuesOf(p.input), publishStatus: "draft", createdBy: actor.by, updatedBy: actor.by });
      continue;
    }
    const ex = p.existing as BatchRow;
    const demote = p.action === "kembali_ke_draft";
    await tx.update(programBatches).set({ ...valuesOf(p.input), ...(demote ? { publishStatus: "draft", publishedBy: null, publishedAt: null } : {}), version: ex.version + 1, updatedBy: actor.by, updatedAt: new Date() }).where(eq(programBatches.id, ex.id));
  }
  return counts;
}

export type JadwalImportReport =
  | { ok: false; error: string; applied: false }
  | {
      ok: true; applied: boolean; delimiter: string; rows: (Omit<JadwalRowReport, "data"> & { action?: ImportAction })[];
      counts: { diterima: number; ditolak: number } & Record<ImportAction, number>; message?: string;
    };

export async function importJadwal(ctx: Ctx, input: { text: string; dryRun: boolean; acceptPartial?: boolean }): Promise<JadwalImportReport> {
  await gate(ctx, "manage");
  const parsed = parseCsv(input.text);
  if (!parsed.ok) return { ok: false, error: parsed.error, applied: false };
  const { rows, accepted } = validateJadwalRecords(parsed.records, new Date());
  const db = getDb();
  const rejected = rows.filter((r) => r.outcome === "ditolak").length;
  const shape = (plan: Plan[]) => {
    const byKey = new Map(plan.map((p) => [batchKey(p.input), p.action]));
    return rows.map(({ data, ...r }) => ({ ...r, ...(data ? { action: byKey.get(batchKey(data)) } : {}) }));
  };
  const empty = { baru: 0, diperbarui: 0, kembali_ke_draft: 0, tidak_berubah: 0 } satisfies Record<ImportAction, number>;
  const base = { diterima: accepted.length, ditolak: rejected };
  if (input.dryRun || (rejected > 0 && !input.acceptPartial)) {
    const plan = await planJadwalImport(db, accepted);
    const counts = plan.reduce((a, p) => ({ ...a, [p.action]: a[p.action] + 1 }), { ...empty });
    return { ok: true, applied: false, delimiter: parsed.delimiter, rows: shape(plan), counts: { ...base, ...counts }, ...(!input.dryRun ? { message: `${rejected} baris ditolak; tidak ada yang diterapkan. Perbaiki baris itu, atau terapkan hanya baris yang diterima secara eksplisit.` } : {}) };
  }
  const actor = actorOf(ctx);
  const done = await db.transaction(async (tx) => {
    const plan = await planJadwalImport(tx, accepted, true);
    const counts = await applyJadwalPlan(tx, actor, plan);
    await writeAudit(tx, { ...actor.audit, action: "programbatch.imported", objectType: "program_batches", objectId: "", metadata: { rows: rows.length, diterima: accepted.length, ditolak: rejected, ...counts } });
    return { plan, counts };
  }).catch((e) => { throw batchDbError(e) ?? e; });
  return { ok: true, applied: true, delimiter: parsed.delimiter, rows: shape(done.plan), counts: { ...base, ...done.counts } };
}

// ───────────── ubah satu baris ─────────────
export type BatchPatch = {
  batchCode?: string | null; program?: string | null; skema?: string | null; kota?: string | null; manualStatus?: string; cutoff?: string | null;
  trainingDates?: string | null; durationText?: string | null; examDate?: string | null; examLocation?: string | null; method?: string | null;
  priceText?: string | null; dpText?: string | null; quotaText?: string | null; registrationUrl?: string | null; flyerRef?: string | null; internalNote?: string | null;
};
const LEN: Record<string, number> = { batchCode: 80, program: 200, skema: 120, kota: 80, quotaText: 100, internalNote: 1000 };

export async function updateBatch(ctx: Ctx, id: string, expectedVersion: number, patch: BatchPatch) {
  await gate(ctx, "manage");
  const set: Partial<typeof programBatches.$inferInsert> = {};
  const text = (f: keyof BatchPatch & keyof typeof programBatches.$inferInsert, v: string | null | undefined, keyPart = false) => {
    if (v === undefined) return;
    const n = normalisasiSel(v);
    if (n !== null && n.length > (LEN[f] ?? 300)) throw badRequest(`${f} terlalu panjang.`, undefined, "VALIDATION_ERROR");
    (set as Record<string, unknown>)[f] = keyPart ? (n ?? "") : n;
  };
  text("batchCode", patch.batchCode, true); text("program", patch.program, true); text("skema", patch.skema, true); text("kota", patch.kota, true);
  for (const f of ["trainingDates", "durationText", "examDate", "examLocation", "method", "priceText", "dpText", "quotaText", "flyerRef", "internalNote"] as const) text(f, patch[f]);
  if (patch.manualStatus !== undefined) { const s = parseManualStatus(patch.manualStatus); if (!s.ok) throw badRequest(s.reason, undefined, "VALIDATION_ERROR"); set.manualStatus = s.value; }
  if (patch.cutoff !== undefined) { const c = parseCutoffWib(patch.cutoff); if (!c.ok) throw badRequest(c.reason, undefined, "VALIDATION_ERROR"); set.cutoffAt = c.value; }
  if (patch.registrationUrl !== undefined) { const u = validateRegistrationUrl(patch.registrationUrl); if (!u.ok) throw badRequest(u.reason, undefined, "VALIDATION_ERROR"); set.registrationUrl = u.value; }
  if (Object.keys(set).length === 0) throw badRequest("Tidak ada perubahan.", undefined, "VALIDATION_ERROR");
  const actor = actorOf(ctx);
  return getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(programBatches).where(eq(programBatches.id, id)).for("update");
    if (!row) throw notFound("Baris jadwal tidak ditemukan.");
    if (row.version !== expectedVersion) throw conflict("VERSION_CONFLICT", "Baris ini diubah pengguna lain. Muat ulang lalu ulangi perubahan.", { currentVersion: row.version });
    if (row.publishStatus === "diarsipkan") throw conflict("BARIS_DIARSIPKAN", "Baris yang diarsipkan tidak dapat diubah.");
    const next = { ...row, ...set } as BatchRow;
    const demote = row.publishStatus === "terbit" && offerChanged(row, next);
    try {
      await tx.update(programBatches).set({ ...set, ...(demote ? { publishStatus: "draft", publishedBy: null, publishedAt: null } : {}), version: row.version + 1, updatedBy: actor.by, updatedAt: new Date() }).where(eq(programBatches.id, id));
    } catch (e) {
      if (pgErrorCode(e) === "23505") throw conflict("BARIS_SUDAH_ADA", "Sudah ada baris dengan KODE, Kode batch, Skema, dan Kota yang sama.");
      throw batchDbError(e) ?? e;
    }
    await writeAudit(tx, { ...actor.audit, action: "programbatch.updated", objectType: "program_batch", objectId: id, metadata: { kode: row.kode, fields: Object.keys(set), kembaliKeDraft: demote, version: row.version + 1 } });
    return { id, version: row.version + 1, publishStatus: demote ? "draft" : row.publishStatus, kembaliKeDraft: demote };
  });
}

// ───────────── terbit / arsip / hapus draft ─────────────
export async function publishBatches(ctx: Ctx, ids: string[]) {
  await gate(ctx, "publish");
  if (ids.length === 0 || ids.length > 500) throw badRequest("Pilih 1–500 baris.", undefined, "VALIDATION_ERROR");
  const actor = actorOf(ctx);
  return getDb().transaction(async (tx) => {
    const rows = await tx.select().from(programBatches).where(inArray(programBatches.id, ids)).for("update");
    const skipped: { id: string; reason: string }[] = [];
    const done: BatchRow[] = [];
    const now = new Date();
    for (const id of ids) {
      const r = rows.find((x) => x.id === id);
      if (!r) { skipped.push({ id, reason: "tidak ditemukan" }); continue; }
      if (r.publishStatus !== "draft") { skipped.push({ id, reason: `berstatus ${r.publishStatus}` }); continue; }
      if (r.isSample && !allowSample()) { skipped.push({ id, reason: "baris CONTOH tidak boleh diterbitkan di production" }); continue; }
      await tx.update(programBatches).set({ publishStatus: "terbit", publishedBy: actor.by, publishedAt: now, version: r.version + 1, updatedBy: actor.by, updatedAt: now }).where(eq(programBatches.id, id));
      done.push(r);
    }
    if (done.length > 0) await writeAudit(tx, { ...actor.audit, action: "programbatch.published", objectType: "program_batches", objectId: "", metadata: { jumlah: done.length, kode: [...new Set(done.map((d) => d.kode))].slice(0, 30), dilewati: skipped.length } });
    return { published: done.length, skipped };
  });
}

export async function archiveBatch(ctx: Ctx, id: string) {
  await gate(ctx, "publish");
  const actor = actorOf(ctx);
  return getDb().transaction(async (tx) => {
    const [r] = await tx.select().from(programBatches).where(eq(programBatches.id, id)).for("update");
    if (!r) throw notFound("Baris jadwal tidak ditemukan.");
    if (r.publishStatus === "diarsipkan") return { id, changed: false };
    if (r.publishStatus === "draft") throw conflict("BARIS_DRAFT", "Baris draft tidak diarsipkan; hapus bila tidak diperlukan.");
    await tx.update(programBatches).set({ publishStatus: "diarsipkan", version: r.version + 1, updatedBy: actor.by, updatedAt: new Date() }).where(eq(programBatches.id, id));
    await writeAudit(tx, { ...actor.audit, action: "programbatch.archived", objectType: "program_batch", objectId: id, metadata: { kode: r.kode } });
    return { id, changed: true };
  });
}

export async function deleteDraftBatch(ctx: Ctx, id: string) {
  await gate(ctx, "manage");
  const actor = actorOf(ctx);
  return getDb().transaction(async (tx) => {
    const [r] = await tx.select().from(programBatches).where(eq(programBatches.id, id)).for("update");
    if (!r) throw notFound("Baris jadwal tidak ditemukan.");
    if (r.publishStatus !== "draft") throw conflict("BARIS_BUKAN_DRAFT", "Hanya baris draft yang dapat dihapus; baris terbit/diarsipkan adalah riwayat.");
    await tx.delete(programBatches).where(eq(programBatches.id, id)).catch((e) => { throw batchDbError(e) ?? e; });
    await writeAudit(tx, { ...actor.audit, action: "programbatch.deleted", objectType: "program_batch", objectId: id, metadata: { kode: r.kode } });
    return { id };
  });
}
