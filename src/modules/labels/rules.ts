/**
 * Aturan label otomatis berbasis kata/frasa: kelola (berversi), aktifkan, riwayat, dan SIMULASI.
 *
 * Akses (ADR-0012): `labelrule.view` / `labelrule.manage` / `labelrule.simulate` diperiksa terhadap channel aturan; aturan untuk SEMUA channel
 * (channel kosong) memerlukan cakupan semua channel. Setiap perubahan = versi baru (append-only di `label_rule_versions`) dan teraudit.
 * Simulasi hanya MEMBACA: tidak menulis label, hasil pemrosesan, pesan, job, maupun audit — tidak berdampak pada chat, WhatsApp, AI, pipeline, atau follow-up.
 * Kondisi berbasis AI: Belum dibuat (di luar lingkup default; prompt Tahap 5 §1, §6).
 */
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { aiAgents, channels, labelRules, labelRuleVersions, labels, users } from "@/db/schema";
import { getDb, type Executor } from "@/db/client";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import { mapDbError } from "@/modules/shared/db-errors";
import type { Ctx } from "@/modules/shared/context";
import { needLabels } from "./service";
import { LITERAL_MATCH_NOTICE, cleanPhrases, evaluatePhrases, normalizeName, REASON_LABEL } from "./text";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNIQUE = { label_rules_name_unique: ["RULE_NAME_TAKEN", "Nama aturan sudah dipakai (huruf besar/kecil tidak dibedakan)."] as [string, string] };

export type RuleInput = { name: string; labelId: string; channelId?: string | null; agentId?: string | null; phrases: string[]; matchMode?: "any" | "all"; runWhenAiOff?: boolean };
export type RuleDto = {
  id: string; name: string; labelId: string; labelName: string; labelColor: string; labelArchived: boolean; channelId: string | null; channelName: string | null;
  agentId: string | null; agentName: string | null; phrases: string[]; matchMode: "any" | "all"; runWhenAiOff: boolean; status: "aktif" | "nonaktif"; activatedAt: string | null; version: number; updatedAt: string;
};

/** Izin atas aturan: channel aturan bila ada; aturan semua-channel memerlukan cakupan semua channel. */
const may = (ctx: Ctx, perm: string, channelId: string | null) => (channelId ? ctx.perms.can(perm, channelId) : ctx.perms.can(perm));

const snapshotOf = (r: typeof labelRules.$inferSelect) => ({ name: r.name, labelId: r.labelId, channelId: r.channelId, agentId: r.agentId, phrases: r.phrases, matchMode: r.matchMode, runWhenAiOff: r.runWhenAiOff, status: r.status });

async function load(ex: Executor, id: string, lock = false) {
  if (!UUID.test(id)) throw notFound("Aturan tidak ditemukan.");
  const q = ex.select().from(labelRules).where(eq(labelRules.id, id));
  const [r] = lock ? await q.for("update") : await q;
  if (!r) throw notFound("Aturan tidak ditemukan.");
  return r;
}

async function validateRefs(ex: Executor, i: { labelId: string; channelId: string | null; agentId: string | null }, needActiveLabel: boolean) {
  if (!UUID.test(i.labelId)) throw badRequest("Label tujuan tidak valid.", undefined, "VALIDATION_ERROR");
  const [lab] = await ex.select().from(labels).where(eq(labels.id, i.labelId));
  if (!lab) throw badRequest("Label tujuan tidak ditemukan.", undefined, "LABEL_INVALID");
  if (needActiveLabel && lab.status !== "aktif") throw conflict("LABEL_ARCHIVED", "Label tujuan sudah diarsipkan. Pulihkan labelnya atau pilih label lain.");
  if (i.channelId) {
    const [c] = await ex.select({ id: channels.id }).from(channels).where(eq(channels.id, i.channelId));
    if (!c) throw badRequest("Channel tidak ditemukan.", undefined, "CHANNEL_INVALID");
  }
  if (i.agentId) {
    const [a] = await ex.select({ id: aiAgents.id }).from(aiAgents).where(eq(aiAgents.id, i.agentId));
    if (!a) throw badRequest("Agent tidak ditemukan.", undefined, "AGENT_INVALID");
  }
}

function normalizeInput(i: RuleInput) {
  const name = normalizeName(i.name ?? "");
  if (!name || name.length > 80) throw badRequest("Nama aturan wajib diisi (maks. 80 karakter).", undefined, "VALIDATION_ERROR");
  const mode = i.matchMode ?? "any";
  if (mode !== "any" && mode !== "all") throw badRequest("Mode pencocokan harus 'any' atau 'all'.", undefined, "VALIDATION_ERROR");
  return { name, phrases: cleanPhrases(i.phrases), matchMode: mode, runWhenAiOff: !!i.runWhenAiOff, channelId: i.channelId ?? null, agentId: i.agentId ?? null, labelId: i.labelId };
}

const toDto = (r: { rule: typeof labelRules.$inferSelect; labelName: string; labelColor: string; labelStatus: string; channelName: string | null; agentName: string | null }): RuleDto => ({
  id: r.rule.id, name: r.rule.name, labelId: r.rule.labelId, labelName: r.labelName, labelColor: r.labelColor, labelArchived: r.labelStatus === "arsip", channelId: r.rule.channelId, channelName: r.channelName,
  agentId: r.rule.agentId, agentName: r.agentName, phrases: r.rule.phrases, matchMode: r.rule.matchMode as "any" | "all", runWhenAiOff: r.rule.runWhenAiOff, status: r.rule.status as "aktif" | "nonaktif",
  activatedAt: r.rule.activatedAt?.toISOString() ?? null, version: r.rule.version, updatedAt: r.rule.updatedAt.toISOString(),
});

const selectRules = () => getDb().select({ rule: labelRules, labelName: labels.name, labelColor: labels.color, labelStatus: labels.status, channelName: channels.name, agentName: aiAgents.name })
  .from(labelRules).innerJoin(labels, eq(labels.id, labelRules.labelId)).leftJoin(channels, eq(channels.id, labelRules.channelId)).leftJoin(aiAgents, eq(aiAgents.id, labelRules.agentId));

export async function listRules(ctx: Ctx) {
  await needLabels();
  if (!ctx.perms.canAny("labelrule.view") && !ctx.perms.canAny("labelrule.manage")) throw forbidden();
  const rows = await selectRules().orderBy(asc(sql`lower(${labelRules.name})`));
  return { items: rows.filter((r) => may(ctx, "labelrule.view", r.rule.channelId) || may(ctx, "labelrule.manage", r.rule.channelId)).map(toDto), notice: LITERAL_MATCH_NOTICE };
}

export async function createRule(ctx: Ctx, input: RuleInput) {
  await needLabels();
  const v = normalizeInput(input);
  if (!may(ctx, "labelrule.manage", v.channelId)) throw forbidden();
  try {
    return await getDb().transaction(async (tx) => {
      await validateRefs(tx, v, true);
      const [r] = await tx.insert(labelRules).values({ ...v, status: "nonaktif", version: 1, createdBy: ctx.user.id, updatedBy: ctx.user.id }).returning();
      await tx.insert(labelRuleVersions).values({ ruleId: r!.id, version: 1, action: "dibuat", snapshot: snapshotOf(r!), actorId: ctx.user.id });
      await writeAudit(tx, { ...auditFor(ctx), action: "label_rule.created", objectType: "label_rule", objectId: r!.id, metadata: { name: v.name, labelId: v.labelId, channelId: v.channelId, version: 1 } });
      return { id: r!.id, version: 1, status: "nonaktif" as const };
    });
  } catch (e) { return mapDbError(e, { unique: UNIQUE }); }
}

/** Mengubah aturan → versi baru. `expectedVersion` (opsional tetapi disarankan) mendeteksi suntingan bersamaan. Aturan yang sedang aktif tetap aktif. */
export async function updateRule(ctx: Ctx, id: string, patch: Partial<RuleInput> & { expectedVersion?: number }) {
  await needLabels();
  try {
    return await getDb().transaction(async (tx) => {
      const cur = await load(tx, id, true);
      if (!may(ctx, "labelrule.manage", cur.channelId)) throw notFound("Aturan tidak ditemukan.");
      if (patch.expectedVersion !== undefined && patch.expectedVersion !== cur.version) throw conflict("VERSION_CONFLICT", "Aturan ini sudah diubah pengguna lain. Muat ulang untuk melihat versi terbaru.", { currentVersion: cur.version });
      const merged = normalizeInput({
        name: patch.name ?? cur.name, labelId: patch.labelId ?? cur.labelId, channelId: patch.channelId === undefined ? cur.channelId : patch.channelId, agentId: patch.agentId === undefined ? cur.agentId : patch.agentId,
        phrases: patch.phrases ?? cur.phrases, matchMode: patch.matchMode ?? (cur.matchMode as "any" | "all"), runWhenAiOff: patch.runWhenAiOff ?? cur.runWhenAiOff,
      });
      if (!may(ctx, "labelrule.manage", merged.channelId)) throw forbidden();
      await validateRefs(tx, merged, cur.status === "aktif" || patch.labelId !== undefined);
      const changed: Record<string, { from: unknown; to: unknown }> = {};
      for (const k of ["name", "labelId", "channelId", "agentId", "phrases", "matchMode", "runWhenAiOff"] as const) {
        if (JSON.stringify(merged[k]) !== JSON.stringify(cur[k])) changed[k] = { from: cur[k], to: merged[k] };
      }
      if (Object.keys(changed).length === 0) return { id, version: cur.version, changed: false };
      const version = cur.version + 1;
      const [r] = await tx.update(labelRules).set({ ...merged, version, updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(labelRules.id, id)).returning();
      await tx.insert(labelRuleVersions).values({ ruleId: id, version, action: "diubah", snapshot: snapshotOf(r!), actorId: ctx.user.id });
      await writeAudit(tx, { ...auditFor(ctx), action: "label_rule.updated", objectType: "label_rule", objectId: id, metadata: { version, changed: Object.keys(changed), ...(changed.phrases ? { phrasesChanged: true } : {}) } });
      return { id, version, changed: true };
    });
  } catch (e) { return mapDbError(e, { unique: UNIQUE }); }
}

/**
 * Mengaktifkan/menonaktifkan. Mengaktifkan mencatat `activated_at` (jam database): hanya pesan pelanggan yang DITERIMA SETELAH itu yang dievaluasi —
 * tidak ada backfill. Aturan nonaktif tidak pernah menerapkan label, juga dari event/job lama (status dibaca ulang saat pemrosesan).
 */
export async function setRuleActive(ctx: Ctx, id: string, active: boolean, expectedVersion?: number) {
  await needLabels();
  return getDb().transaction(async (tx) => {
    const cur = await load(tx, id, true);
    if (!may(ctx, "labelrule.manage", cur.channelId)) throw notFound("Aturan tidak ditemukan.");
    if (expectedVersion !== undefined && expectedVersion !== cur.version) throw conflict("VERSION_CONFLICT", "Aturan ini sudah diubah pengguna lain. Muat ulang untuk melihat versi terbaru.", { currentVersion: cur.version });
    const to = active ? "aktif" : "nonaktif";
    if (cur.status === to) return { id, version: cur.version, status: to, changed: false };
    if (active) await validateRefs(tx, { labelId: cur.labelId, channelId: cur.channelId, agentId: cur.agentId }, true);
    const version = cur.version + 1;
    const [r] = await tx.update(labelRules).set({ status: to, ...(active ? { activatedAt: sql`clock_timestamp()` } : {}), version, updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(labelRules.id, id)).returning();
    await tx.insert(labelRuleVersions).values({ ruleId: id, version, action: active ? "diaktifkan" : "dinonaktifkan", snapshot: snapshotOf(r!), actorId: ctx.user.id });
    await writeAudit(tx, { ...auditFor(ctx), action: active ? "label_rule.activated" : "label_rule.deactivated", objectType: "label_rule", objectId: id, metadata: { version, name: cur.name } });
    return { id, version, status: to, changed: true };
  });
}

export async function listRuleHistory(ctx: Ctx, id: string) {
  await needLabels();
  const db = getDb();
  const rule = await load(db, id);
  if (!may(ctx, "labelrule.view", rule.channelId) && !may(ctx, "labelrule.manage", rule.channelId)) throw notFound("Aturan tidak ditemukan.");
  const rows = await db.select({ version: labelRuleVersions.version, action: labelRuleVersions.action, snapshot: labelRuleVersions.snapshot, at: labelRuleVersions.createdAt, actor: users.name })
    .from(labelRuleVersions).leftJoin(users, eq(users.id, labelRuleVersions.actorId)).where(eq(labelRuleVersions.ruleId, id)).orderBy(desc(labelRuleVersions.version));
  return { items: rows.map((r) => ({ version: r.version, action: r.action, snapshot: r.snapshot, actor: r.actor ?? "sistem", at: r.at.toISOString() })) };
}

// ───────────── Simulasi ─────────────
export type SimVerdict = "cocok" | "tidak_cocok" | "perlu_ditinjau";
export type SimResult = { ruleId: string | null; ruleName: string | null; verdict: SimVerdict; reason: string; reasonLabel: string; hits: string[]; notes: string[] };

const verdictOf = (matched: boolean): SimVerdict => (matched ? "cocok" : "tidak_cocok");

/**
 * Simulasi: pesan contoh → cocok / tidak cocok / perlu ditinjau + alasan. Tiga cara pakai:
 *  • `ruleId`: satu aturan tersimpan; • `draft`: kondisi yang sedang disunting (belum disimpan); • tanpa keduanya: semua aturan yang boleh disimulasikan pengguna ini.
 * Catatan kondisi saat NYATA (nonaktif, AI Off, agent, aktivasi) ditampilkan sebagai `notes`, bukan mengubah hasil kecocokan kata.
 */
export async function simulate(ctx: Ctx, input: { text: string; ruleId?: string; draft?: { phrases: string[]; matchMode?: "any" | "all" } }): Promise<{ results: SimResult[]; notice: string }> {
  await needLabels();
  const text = typeof input.text === "string" ? input.text : "";
  if (text.length > 4096) throw badRequest("Pesan contoh maksimal 4096 karakter.", undefined, "VALIDATION_ERROR");
  if (input.draft) {
    if (!ctx.perms.canAny("labelrule.simulate")) throw forbidden();
    const phrases = cleanPhrases(input.draft.phrases);
    const r = evaluatePhrases(text, { phrases, mode: input.draft.matchMode ?? "any" });
    return { results: [{ ruleId: null, ruleName: null, verdict: verdictOf(r.matched), reason: r.reason, reasonLabel: REASON_LABEL[r.reason] ?? r.reason, hits: r.hits, notes: [] }], notice: LITERAL_MATCH_NOTICE };
  }
  const rows = await selectRules().where(input.ruleId ? (UUID.test(input.ruleId) ? eq(labelRules.id, input.ruleId) : sql`false`) : undefined).orderBy(asc(sql`lower(${labelRules.name})`));
  const allowed = rows.filter((r) => may(ctx, "labelrule.simulate", r.rule.channelId));
  if (input.ruleId) {
    if (rows.length === 0) throw notFound("Aturan tidak ditemukan.");
    if (allowed.length === 0) throw forbidden();
  } else if (!ctx.perms.canAny("labelrule.simulate")) throw forbidden();
  const results = allowed.map((r): SimResult => {
    const notes: string[] = [];
    if (r.rule.status !== "aktif") notes.push(REASON_LABEL.aturan_nonaktif!);
    if (r.rule.agentId) notes.push(`Hanya berlaku bila agent "${r.agentName ?? "?"}" menempati channel (diperiksa saat pemrosesan nyata).`);
    notes.push(r.rule.runWhenAiOff ? "Berjalan juga saat AI Off (D-17, ASUMSI: default mati)." : "Dilewati saat AI Off pada chat (D-17, ASUMSI: default mati).");
    if (r.labelStatus === "arsip") return { ruleId: r.rule.id, ruleName: r.rule.name, verdict: "perlu_ditinjau", reason: "label_diarsipkan", reasonLabel: REASON_LABEL.label_diarsipkan!, hits: [], notes };
    const e = evaluatePhrases(text, { phrases: r.rule.phrases, mode: r.rule.matchMode as "any" | "all" });
    return { ruleId: r.rule.id, ruleName: r.rule.name, verdict: verdictOf(e.matched), reason: e.reason, reasonLabel: REASON_LABEL[e.reason] ?? e.reason, hits: e.hits, notes };
  });
  return { results, notice: LITERAL_MATCH_NOTICE };
}

export async function getRule(ctx: Ctx, id: string) {
  await needLabels();
  if (!UUID.test(id)) throw notFound("Aturan tidak ditemukan.");
  const [row] = await selectRules().where(and(eq(labelRules.id, id)));
  if (!row || !(may(ctx, "labelrule.view", row.rule.channelId) || may(ctx, "labelrule.manage", row.rule.channelId))) throw notFound("Aturan tidak ditemukan.");
  return toDto(row);
}
