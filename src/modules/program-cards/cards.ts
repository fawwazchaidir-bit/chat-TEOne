/**
 * Kartu Program (form + isi sumber, versi draft → terbit → diganti). Hanya kartu yang TERBIT dan dibatasi hak agent (Minggu 2) yang kelak dipakai AI.
 * Layanan ini: impor kartu `.md`, buat/ubah draft, terbitkan, arsipkan. Semua perubahan teraudit (tanpa isi kartu pada audit: hanya kode, nomor versi, hitungan).
 * Izin GLOBAL: `programcard.manage` (impor/ubah draft) dan `programcard.publish` (terbitkan/arsipkan) memerlukan cakupan semua channel. Fitur di balik flag `ai_agents`.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, type Executor } from "@/db/client";
import { aiAgents, programBatches, programCardAgents, programCardCodes, programCards, programCardVersions } from "@/db/schema";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { writeAudit } from "@/modules/audit";
import { requireFeature } from "@/modules/feature-flags";
import type { Ctx } from "@/modules/shared/context";
import { actorOf, type Actor } from "./actor";
import { parseCardMd, todayWib, type ParsedCard, type PriceRule, type ProgramType } from "./card-parse";

type Version = typeof programCardVersions.$inferSelect;
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$/;
const safeFileName = (n: string | null | undefined) => (n && /^[\w .()-]{1,200}$/.test(n) ? n : "berkas.md");

async function gate(ctx: Ctx, kind: "view" | "manage" | "publish") {
  await requireFeature("ai_agents");
  const ok = kind === "view" ? ctx.perms.can("programcard.manage") || ctx.perms.can("programcard.publish") : ctx.perms.can(kind === "manage" ? "programcard.manage" : "programcard.publish");
  if (!ok) throw forbidden();
}

// ───────────── impor ─────────────
export type CardImportAction = "kartu_baru" | "draft_diperbarui" | "versi_baru" | "tidak_berubah";
type Fields = { name: string; programType: ProgramType; priceRule: PriceRule | null; sourceVersion: string | null; sourceUpdatedOn: string | null; reviewDueOn: string | null; sourceText: string };
const fieldsOf = (p: ParsedCard): Fields => ({ name: p.name, programType: p.programType, priceRule: p.priceRule, sourceVersion: p.sourceVersion, sourceUpdatedOn: p.sourceUpdatedOn, reviewDueOn: p.reviewDueOn, sourceText: p.text });
const sameContent = (v: Version, f: Fields) =>
  v.name === f.name && v.programType === f.programType && v.priceRule === f.priceRule && v.sourceVersion === f.sourceVersion && v.sourceUpdatedOn === f.sourceUpdatedOn && v.reviewDueOn === f.reviewDueOn && v.sourceText === f.sourceText;

/** Pemilik KODE (kartu mana yang melayani sebuah KODE jadwal), tanpa membedakan huruf besar/kecil. */
async function codeOwner(ex: Executor, kode: string): Promise<string | null> {
  const [r] = await ex.select({ id: programCardCodes.programCardId }).from(programCardCodes).where(sql`lower(${programCardCodes.kode}) = lower(${kode})`);
  return r?.id ?? null;
}

/** Rencana impor TANPA menulis: tindakan yang akan terjadi dan konflik KODE (satu KODE hanya milik satu kartu). */
export async function planCardImport(ex: Executor, p: ParsedCard): Promise<{ action: CardImportAction; conflicts: string[]; cardId: string | null }> {
  const [card] = await ex.select().from(programCards).where(sql`lower(${programCards.code}) = lower(${p.code})`);
  const conflicts: string[] = [];
  for (const k of p.codes) {
    const owner = await codeOwner(ex, k);
    if (owner && owner !== card?.id) conflicts.push(`KODE ${k} sudah dilayani kartu lain.`);
  }
  if (card?.status === "diarsipkan") conflicts.push(`Kartu ${card.code} sudah diarsipkan; impor ke kartu yang diarsipkan ditolak.`);
  if (!card) return { action: "kartu_baru", conflicts, cardId: null };
  const versions = await ex.select().from(programCardVersions).where(eq(programCardVersions.programCardId, card.id)).orderBy(desc(programCardVersions.versionNo));
  const draft = versions.find((v) => v.status === "draft");
  const published = versions.find((v) => v.status === "terbit");
  if (draft) return { action: "draft_diperbarui", conflicts, cardId: card.id };
  if (published && sameContent(published, fieldsOf(p))) return { action: "tidak_berubah", conflicts, cardId: card.id };
  return { action: "versi_baru", conflicts, cardId: card.id };
}

/** Menerapkan hasil penguraian kartu (dipanggil di dalam transaksi). Dipakai route dan skrip impor operator. */
export async function applyCardImport(tx: Executor, actor: Actor, p: ParsedCard, fileName: string): Promise<{ cardId: string; versionNo: number | null; action: CardImportAction }> {
  const plan = await planCardImport(tx, p);
  if (plan.conflicts.length > 0) throw conflict("KODE_BENTROK", plan.conflicts.join(" "));
  let cardId = plan.cardId;
  if (!cardId) {
    const [c] = await tx.insert(programCards).values({ code: p.code, status: "draft", isSample: /^contoh/i.test(p.code), createdBy: actor.by, updatedBy: actor.by }).returning({ id: programCards.id });
    cardId = (c as { id: string }).id;
  }
  for (const k of p.codes) if (!(await codeOwner(tx, k))) await tx.insert(programCardCodes).values({ programCardId: cardId, kode: k });
  let versionNo: number | null = null;
  if (plan.action !== "tidak_berubah") {
    const f = fieldsOf(p);
    const values = { name: f.name, programType: f.programType, priceRule: f.priceRule, sourceVersion: f.sourceVersion, sourceUpdatedOn: f.sourceUpdatedOn, reviewDueOn: f.reviewDueOn, sourceText: f.sourceText, sourceName: safeFileName(fileName), changeNote: `Impor kartu ${safeFileName(fileName)}` };
    if (plan.action === "draft_diperbarui") {
      const [d] = await tx.update(programCardVersions).set(values).where(sql`${programCardVersions.programCardId} = ${cardId} AND ${programCardVersions.status} = 'draft'`).returning({ no: programCardVersions.versionNo });
      versionNo = d?.no ?? null;
    } else {
      const [m] = await tx.select({ n: sql<number>`coalesce(max(${programCardVersions.versionNo}), 0)::int` }).from(programCardVersions).where(eq(programCardVersions.programCardId, cardId));
      versionNo = (m?.n ?? 0) + 1;
      // Persyaratan untuk pelanggan (diisi pemilik lewat editor kartu; impor hanya membawa `source_text`) diwarisi dari versi terakhir agar impor ulang tidak menghapusnya.
      const [prev] = await tx.select({ requirements: programCardVersions.requirements }).from(programCardVersions).where(eq(programCardVersions.programCardId, cardId)).orderBy(desc(programCardVersions.versionNo)).limit(1);
      await tx.insert(programCardVersions).values({ programCardId: cardId, versionNo, status: "draft", createdBy: actor.by, requirements: prev?.requirements ?? null, ...values });
    }
  }
  await writeAudit(tx, { ...actor.audit, action: "programcard.imported", objectType: "program_card", objectId: cardId, metadata: { code: p.code, action: plan.action, versionNo, codes: p.codes.length, fileName: safeFileName(fileName), placeholders: p.placeholderCount } });
  return { cardId, versionNo, action: plan.action };
}

export type CardImportReport =
  | { ok: false; errors: string[]; warnings: string[]; applied: false }
  | { ok: true; applied: boolean; action: CardImportAction; conflicts: string[]; warnings: string[]; card: { code: string; name: string; programType: ProgramType; priceRule: PriceRule | null; codes: string[]; sourceVersion: string | null; reviewDueOn: string | null; placeholderCount: number }; cardId?: string; versionNo?: number | null };

export async function importCard(ctx: Ctx, input: { fileName?: string; text: string; dryRun: boolean }): Promise<CardImportReport> {
  await gate(ctx, "manage");
  const parsed = parseCardMd(input.text);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, warnings: parsed.warnings, applied: false };
  const c = parsed.card;
  const view = { code: c.code, name: c.name, programType: c.programType, priceRule: c.priceRule, codes: c.codes, sourceVersion: c.sourceVersion, reviewDueOn: c.reviewDueOn, placeholderCount: c.placeholderCount };
  const plan = await planCardImport(getDb(), c);
  const warnings = [...parsed.warnings];
  if (plan.cardId && (plan.action === "versi_baru" || plan.action === "draft_diperbarui")) {
    // Persyaratan untuk pelanggan tidak berasal dari berkas impor: ia diwarisi dari versi sebelumnya dan TIDAK ikut berubah bila teks kartu berubah. Ingatkan pemilik meninjaunya sebelum menerbitkan.
    const [prev] = await getDb().select({ requirements: programCardVersions.requirements }).from(programCardVersions).where(eq(programCardVersions.programCardId, plan.cardId)).orderBy(desc(programCardVersions.versionNo)).limit(1);
    if (prev?.requirements?.trim()) warnings.push("Kolom \"Persyaratan untuk pelanggan\" diwarisi dari versi sebelumnya dan TIDAK diperbarui otomatis oleh impor; tinjau kolom itu di editor kartu sebelum menerbitkan.");
  }
  if (input.dryRun || plan.conflicts.length > 0) return { ok: true, applied: false, action: plan.action, conflicts: plan.conflicts, warnings, card: view };
  const r = await getDb().transaction((tx) => applyCardImport(tx, actorOf(ctx), c, input.fileName ?? "berkas.md"));
  return { ok: true, applied: true, action: r.action, conflicts: [], warnings, card: view, cardId: r.cardId, versionNo: r.versionNo };
}

// ───────────── daftar dan detail ─────────────
const REVIEW = (due: string | null, now: Date) => !!due && due < todayWib(now);

export async function listCards(ctx: Ctx, now: Date = new Date()) {
  await gate(ctx, "view");
  const db = getDb();
  const [cards, versions, codes, counts, access] = await Promise.all([
    db.select().from(programCards).orderBy(asc(programCards.code)),
    db.select({
      id: programCardVersions.id, programCardId: programCardVersions.programCardId, versionNo: programCardVersions.versionNo, status: programCardVersions.status, name: programCardVersions.name,
      programType: programCardVersions.programType, priceRule: programCardVersions.priceRule, sourceVersion: programCardVersions.sourceVersion, reviewDueOn: programCardVersions.reviewDueOn,
      placeholders: sql<number>`coalesce(regexp_count(${programCardVersions.sourceText}, '[[][[:space:]]*ISI[[:space:]]*[]]', 1, 'i'), 0)::int`,
    }).from(programCardVersions).orderBy(desc(programCardVersions.versionNo)),
    db.select().from(programCardCodes).orderBy(asc(programCardCodes.kode)),
    db.select({ kode: sql<string>`lower(${programBatches.kode})`, total: sql<number>`count(*)::int`, terbit: sql<number>`count(*) FILTER (WHERE ${programBatches.publishStatus} = 'terbit')::int` }).from(programBatches).groupBy(sql`lower(${programBatches.kode})`),
    // Sisi KARTU dari akses dua arah: berapa agent yang diizinkan (total) dan berapa di antaranya berstatus aktif. Hanya hitungan; tidak ada id agent yang keluar dari daftar ini.
    db.select({ cardId: programCardAgents.programCardId, total: sql<number>`count(*)::int`, active: sql<number>`count(*) FILTER (WHERE ${aiAgents.status} = 'aktif')::int` })
      .from(programCardAgents).innerJoin(aiAgents, eq(aiAgents.id, programCardAgents.agentId)).groupBy(programCardAgents.programCardId),
  ]);
  const countByKode = new Map(counts.map((c) => [c.kode, c]));
  const accessByCard = new Map(access.map((x) => [x.cardId, x]));
  return cards.map((c) => {
    const vs = versions.filter((v) => v.programCardId === c.id);
    const draft = vs.find((v) => v.status === "draft") ?? null;
    const pub = vs.find((v) => v.status === "terbit") ?? null;
    const shown = draft ?? pub;
    const myCodes = codes.filter((k) => k.programCardId === c.id).map((k) => k.kode);
    const batchTotals = myCodes.reduce((a, k) => { const x = countByKode.get(k.toLowerCase()); return { total: a.total + (x?.total ?? 0), terbit: a.terbit + (x?.terbit ?? 0) }; }, { total: 0, terbit: 0 });
    return {
      id: c.id, code: c.code, status: c.status, isSample: c.isSample, updatedAt: c.updatedAt,
      name: shown?.name ?? null, programType: shown?.programType ?? null, priceRule: shown?.priceRule ?? null, sourceVersion: shown?.sourceVersion ?? null,
      reviewDueOn: shown?.reviewDueOn ?? null, reviewOverdue: REVIEW(shown?.reviewDueOn ?? null, now), placeholderCount: shown?.placeholders ?? 0,
      draftVersionNo: draft?.versionNo ?? null, publishedVersionNo: pub?.versionNo ?? null, codes: myCodes, batches: batchTotals,
      allowedAgents: { total: accessByCard.get(c.id)?.total ?? 0, active: accessByCard.get(c.id)?.active ?? 0 },
    };
  });
}

/**
 * Daftar SEMUA agent (termasuk nonaktif) untuk kontrol "agent yang diizinkan memakai kartu ini" di detail kartu. Hanya id, nama, status (tanpa konfigurasi).
 * Gerbang "view" (kelola ATAU terbit kartu): pemegang izin baca-saja pun melihat siapa yang diizinkan; MENGUBAH tetap `setCardAgents` (izin terbit). Tanpa filter status: agent nonaktif harus terlihat
 * agar izin yang sudah ada tidak tersembunyi.
 */
export async function listAgentsForCards(ctx: Ctx): Promise<Array<{ id: string; name: string; status: string }>> {
  await gate(ctx, "view");
  return getDb().select({ id: aiAgents.id, name: aiAgents.name, status: aiAgents.status }).from(aiAgents).orderBy(asc(sql`lower(${aiAgents.name})`));
}

export async function getCard(ctx: Ctx, id: string, now: Date = new Date()) {
  await gate(ctx, "view");
  const db = getDb();
  const [card] = await db.select().from(programCards).where(eq(programCards.id, id));
  if (!card) throw notFound("Kartu tidak ditemukan.");
  const [versions, codes] = await Promise.all([
    db.select().from(programCardVersions).where(eq(programCardVersions.programCardId, id)).orderBy(desc(programCardVersions.versionNo)),
    db.select().from(programCardCodes).where(eq(programCardCodes.programCardId, id)).orderBy(asc(programCardCodes.kode)),
  ]);
  const draft = versions.find((v) => v.status === "draft") ?? null;
  const published = versions.find((v) => v.status === "terbit") ?? null;
  const shown = draft ?? published;
  return {
    card: { id: card.id, code: card.code, status: card.status, isSample: card.isSample },
    codes: codes.map((c) => c.kode),
    draft, published,
    history: versions.map((v) => ({ id: v.id, versionNo: v.versionNo, status: v.status, sourceVersion: v.sourceVersion, publishedAt: v.publishedAt, changeNote: v.changeNote })),
    reviewOverdue: REVIEW(shown?.reviewDueOn ?? null, now),
    publishProblems: draft ? publishProblems(draft, codes.length) : [],
    allowedAgentIds: (await db.select({ a: programCardAgents.agentId }).from(programCardAgents).where(eq(programCardAgents.programCardId, id))).map((r) => r.a),
  };
}

/**
 * Sisi KARTU dari akses dua arah (ADR-0010 §4, ADR-0017): agent mana yang diizinkan memakai kartu ini. Mengganti seluruh daftar. Mengubah apa yang boleh dibaca AI
 * ⇒ izin terbit. Berlaku hanya bila versi agent juga MEMILIH kartu ini. (Kartu yang diarsipkan tidak diubah.)
 */
export async function setCardAgents(ctx: Ctx, cardId: string, agentIds: string[]) {
  await gate(ctx, "publish");
  const actor = actorOf(ctx);
  const want = [...new Set(agentIds)];
  return getDb().transaction(async (tx) => {
    const [card] = await tx.select().from(programCards).where(eq(programCards.id, cardId)).for("update");
    if (!card) throw notFound("Kartu tidak ditemukan.");
    if (card.status === "diarsipkan") throw conflict("KARTU_DIARSIPKAN", "Kartu sudah diarsipkan.");
    if (want.length > 0) {
      const found = await tx.select({ id: aiAgents.id }).from(aiAgents).where(inArray(aiAgents.id, want));
      if (found.length !== want.length) throw badRequest("Ada agent yang tidak ditemukan.", undefined, "VALIDATION_ERROR");
    }
    const before = (await tx.select({ a: programCardAgents.agentId }).from(programCardAgents).where(eq(programCardAgents.programCardId, cardId))).map((r) => r.a);
    const added = want.filter((a) => !before.includes(a));
    const removed = before.filter((a) => !want.includes(a));
    if (removed.length > 0) await tx.delete(programCardAgents).where(and(eq(programCardAgents.programCardId, cardId), inArray(programCardAgents.agentId, removed)));
    if (added.length > 0) await tx.insert(programCardAgents).values(added.map((agentId) => ({ programCardId: cardId, agentId, createdBy: actor.by })));
    if (added.length + removed.length > 0) {
      await tx.update(programCards).set({ updatedBy: actor.by, updatedAt: new Date() }).where(eq(programCards.id, cardId));
      await writeAudit(tx, { ...actor.audit, action: "programcard.access_changed", objectType: "program_card", objectId: cardId, metadata: { code: card.code, added, removed, total: want.length } });
    }
    return { id: cardId, agentIds: want, added: added.length, removed: removed.length };
  });
}

// ───────────── buat / ubah draft ─────────────
export type CardInput = { code: string; name: string; programType: ProgramType; priceRule: PriceRule | null; codes?: string[]; sourceText?: string };

export async function createCard(ctx: Ctx, i: CardInput) {
  await gate(ctx, "manage");
  if (!CODE_RE.test(i.code)) throw badRequest("Kode kartu tidak sah (huruf/angka/._-, 2–40 karakter).", undefined, "VALIDATION_ERROR");
  if (!i.name.trim() || i.name.length > 200) throw badRequest("Nama kartu wajib diisi (maks. 200 karakter).", undefined, "VALIDATION_ERROR");
  const codes = [...new Map((i.programType === "JOB_B2B" ? [] : (i.codes?.length ? i.codes : [i.code])).map((k) => [k.toLowerCase(), k])).values()];
  for (const k of codes) if (!CODE_RE.test(k)) throw badRequest(`KODE "${k.slice(0, 40)}" tidak sah.`, undefined, "VALIDATION_ERROR");
  const actor = actorOf(ctx);
  return getDb().transaction(async (tx) => {
    const [dupe] = await tx.select({ id: programCards.id }).from(programCards).where(sql`lower(${programCards.code}) = lower(${i.code})`);
    if (dupe) throw conflict("KARTU_SUDAH_ADA", "Kode kartu sudah dipakai.");
    for (const k of codes) if (await codeOwner(tx, k)) throw conflict("KODE_BENTROK", `KODE ${k} sudah dilayani kartu lain.`);
    const [c] = await tx.insert(programCards).values({ code: i.code, status: "draft", isSample: /^contoh/i.test(i.code), createdBy: actor.by, updatedBy: actor.by }).returning({ id: programCards.id });
    const id = (c as { id: string }).id;
    for (const k of codes) await tx.insert(programCardCodes).values({ programCardId: id, kode: k });
    await tx.insert(programCardVersions).values({ programCardId: id, versionNo: 1, status: "draft", name: i.name.trim(), programType: i.programType, priceRule: i.priceRule, sourceText: i.sourceText ?? null, createdBy: actor.by, changeNote: "Dibuat manual" });
    await writeAudit(tx, { ...actor.audit, action: "programcard.created", objectType: "program_card", objectId: id, metadata: { code: i.code, programType: i.programType, codes: codes.length } });
    return { id };
  });
}

/** `requirements` = teks persyaratan untuk PELANGGAN yang disisipkan KODE apa adanya saat model memilih `sertakan_persyaratan` (G4I-03; kosong ⇒ AI mengeskalasi `di_luar_knowledge`). Bukan instruksi untuk AI: instruksi tetap di `sourceText`. */
export const REQUIREMENTS_MAX = 2000;
export type DraftPatch = { name?: string; programType?: ProgramType; priceRule?: PriceRule | null; reviewDueOn?: string | null; sourceText?: string | null; sourceVersion?: string | null; requirements?: string | null };

/** Mengubah draft. Bila belum ada draft, draft BARU dibuat sebagai salinan versi terbit (versi terbit tidak pernah diubah langsung). */
export async function updateCardDraft(ctx: Ctx, cardId: string, patch: DraftPatch) {
  await gate(ctx, "manage");
  if (patch.name !== undefined && (!patch.name.trim() || patch.name.length > 200)) throw badRequest("Nama kartu wajib diisi (maks. 200 karakter).", undefined, "VALIDATION_ERROR");
  if (patch.sourceText != null && patch.sourceText.length > 300_000) throw badRequest("Isi kartu melebihi 300000 karakter.", undefined, "VALIDATION_ERROR");
  if (patch.requirements != null && patch.requirements.length > REQUIREMENTS_MAX) throw badRequest(`Persyaratan melebihi ${REQUIREMENTS_MAX} karakter.`, undefined, "VALIDATION_ERROR");
  const actor = actorOf(ctx);
  return getDb().transaction(async (tx) => {
    const [card] = await tx.select().from(programCards).where(eq(programCards.id, cardId)).for("update");
    if (!card) throw notFound("Kartu tidak ditemukan.");
    if (card.status === "diarsipkan") throw conflict("KARTU_DIARSIPKAN", "Kartu sudah diarsipkan.");
    const versions = await tx.select().from(programCardVersions).where(eq(programCardVersions.programCardId, cardId)).orderBy(desc(programCardVersions.versionNo));
    const draft = versions.find((v) => v.status === "draft");
    const published = versions.find((v) => v.status === "terbit");
    const set = {
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}), ...(patch.programType !== undefined ? { programType: patch.programType } : {}),
      ...(patch.priceRule !== undefined ? { priceRule: patch.priceRule } : {}), ...(patch.reviewDueOn !== undefined ? { reviewDueOn: patch.reviewDueOn } : {}),
      ...(patch.sourceText !== undefined ? { sourceText: patch.sourceText } : {}), ...(patch.sourceVersion !== undefined ? { sourceVersion: patch.sourceVersion } : {}),
      ...(patch.requirements !== undefined ? { requirements: patch.requirements?.trim() || null } : {}),
    };
    let versionNo: number;
    if (draft) {
      await tx.update(programCardVersions).set({ ...set, changeNote: "Draft diubah" }).where(eq(programCardVersions.id, draft.id));
      versionNo = draft.versionNo;
    } else {
      const base = published ?? versions[0];
      if (!base) throw conflict("TANPA_VERSI", "Kartu belum punya versi.");
      versionNo = (versions[0]?.versionNo ?? 0) + 1;
      await tx.insert(programCardVersions).values({
        programCardId: cardId, versionNo, status: "draft", name: base.name, category: base.category, mode: base.mode, location: base.location, requirements: base.requirements, programType: base.programType, priceRule: base.priceRule,
        sourceVersion: base.sourceVersion, sourceUpdatedOn: base.sourceUpdatedOn, reviewDueOn: base.reviewDueOn, sourceText: base.sourceText, sourceName: base.sourceName,
        createdBy: actor.by, changeNote: `Draft dari versi ${base.versionNo}`, ...set,
      });
    }
    await tx.update(programCards).set({ updatedBy: actor.by, updatedAt: new Date() }).where(eq(programCards.id, cardId));
    await writeAudit(tx, { ...actor.audit, action: "programcard.updated", objectType: "program_card", objectId: cardId, metadata: { code: card.code, versionNo, fields: Object.keys(set) } });
    return { id: cardId, draftVersionNo: versionNo };
  });
}

// ───────────── terbit / arsip ─────────────
/** Syarat KELENGKAPAN saat terbit (diperiksa kode, bukan DB: draft boleh belum lengkap). */
export function publishProblems(v: Pick<Version, "name" | "programType" | "priceRule" | "sourceText">, codeCount: number): string[] {
  const p: string[] = [];
  if (!v.name?.trim()) p.push("Nama kartu belum diisi.");
  if (!v.programType) p.push("Jenis program belum dipilih.");
  if (v.programType && v.programType !== "JOB_B2B" && !v.priceRule) p.push("Aturan harga belum dipilih.");
  if (!v.sourceText?.trim()) p.push("Isi kartu kosong.");
  if (v.programType && v.programType !== "JOB_B2B" && codeCount === 0) p.push("Kartu belum melayani KODE jadwal apa pun.");
  return p;
}

export async function publishCard(ctx: Ctx, cardId: string) {
  await gate(ctx, "publish");
  const actor = actorOf(ctx);
  return getDb().transaction(async (tx) => {
    const [card] = await tx.select().from(programCards).where(eq(programCards.id, cardId)).for("update");
    if (!card) throw notFound("Kartu tidak ditemukan.");
    if (card.status === "diarsipkan") throw conflict("KARTU_DIARSIPKAN", "Kartu sudah diarsipkan.");
    const [draft] = await tx.select().from(programCardVersions).where(sql`${programCardVersions.programCardId} = ${cardId} AND ${programCardVersions.status} = 'draft'`);
    if (!draft) throw conflict("TANPA_DRAFT", "Tidak ada draft untuk diterbitkan.");
    const codes = await tx.select({ k: programCardCodes.kode }).from(programCardCodes).where(eq(programCardCodes.programCardId, cardId));
    const problems = publishProblems(draft, codes.length);
    if (problems.length > 0) throw badRequest("Kartu belum dapat diterbitkan.", problems, "BELUM_LENGKAP");
    await tx.update(programCardVersions).set({ status: "diganti" }).where(sql`${programCardVersions.programCardId} = ${cardId} AND ${programCardVersions.status} = 'terbit'`);
    const now = new Date();
    await tx.update(programCardVersions).set({ status: "terbit", publishedBy: actor.by, publishedAt: now }).where(eq(programCardVersions.id, draft.id));
    await tx.update(programCards).set({ status: "aktif", updatedBy: actor.by, updatedAt: now }).where(eq(programCards.id, cardId));
    await writeAudit(tx, { ...actor.audit, action: "programcard.published", objectType: "program_card", objectId: cardId, metadata: { code: card.code, versionNo: draft.versionNo } });
    return { id: cardId, versionNo: draft.versionNo };
  });
}

export async function archiveCard(ctx: Ctx, cardId: string) {
  await gate(ctx, "publish");
  const actor = actorOf(ctx);
  return getDb().transaction(async (tx) => {
    const [card] = await tx.select().from(programCards).where(eq(programCards.id, cardId)).for("update");
    if (!card) throw notFound("Kartu tidak ditemukan.");
    if (card.status === "diarsipkan") return { id: cardId, changed: false };
    await tx.update(programCards).set({ status: "diarsipkan", updatedBy: actor.by, updatedAt: new Date() }).where(eq(programCards.id, cardId));
    await writeAudit(tx, { ...actor.audit, action: "programcard.archived", objectType: "program_card", objectId: cardId, metadata: { code: card.code } });
    return { id: cardId, changed: true };
  });
}
