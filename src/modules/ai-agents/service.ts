/**
 * AI Agents (Tahap 4, butir 6; ADR-0017): agent (nama = DATA) → versi (draft → terbit → diganti) → penempatan per channel + pilihan sumber (sisi AGENT dari akses dua arah).
 * Izin: `agent.view` (lihat) · `agent.manage` (buat/ubah draft/nonaktifkan/hapus) · `agent.publish` (terbitkan) — GLOBAL; `agent.place` (tempatkan) — PER CHANNEL.
 * Fitur di balik flag `ai_agents`. Audit tidak memuat isi instruksi (hanya nama bidang yang berubah). TIDAK ada AI, provider, atau pengiriman di modul ini.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, type Executor } from "@/db/client";
import {
  aiAgents, aiAgentVersionSources, aiAgentVersions, aiChannelAgents, aiRuns, channels, knowledgeSourceAgents, knowledgeSources, programCardAgents, programCards, programCardVersions, teams,
} from "@/db/schema";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { getEnv } from "@/lib/env";
import { auditFor, writeAudit } from "@/modules/audit";
import { requireFeature } from "@/modules/feature-flags";
import type { Ctx } from "@/modules/shared/context";
import { agentConfigV1, configSha, defaultConfig, parseConfig, publishChecks, type AgentConfigV1, type ParsedConfig } from "./config";

const allowSample = () => getEnv().APP_ENV !== "production";
const NAME_MAX = 80;
const cleanName = (n: string) => {
  const v = n.replace(/\s+/g, " ").trim();
  if (v.length < 1 || v.length > NAME_MAX) throw badRequest(`Nama agent 1–${NAME_MAX} karakter.`, undefined, "VALIDATION_ERROR");
  return v;
};
const sampleName = (n: string) => /^\s*contoh\b/i.test(n);

type Kind = "view" | "manage" | "publish";
async function gate(ctx: Ctx, kind: Kind) {
  await requireFeature("ai_agents");
  const ok = kind === "view" ? ctx.perms.can("agent.view") || ctx.perms.can("agent.manage") || ctx.perms.can("agent.publish") : ctx.perms.can(kind === "manage" ? "agent.manage" : "agent.publish");
  if (!ok) throw forbidden();
}
const isUniqueName = (e: unknown) => (e as { code?: string; constraint?: string; cause?: { constraint?: string; code?: string } }).cause?.constraint === "ai_agents_name_unique" || (e as { constraint?: string }).constraint === "ai_agents_name_unique";

async function activeTeamIds(ex: Executor): Promise<Set<string>> {
  return new Set((await ex.select({ id: teams.id }).from(teams).where(eq(teams.isActive, true))).map((t) => t.id));
}
async function placementsOf(ex: Executor, agentId: string) {
  return ex.select({ channelId: aiChannelAgents.channelId, channelName: channels.name, assignedAt: aiChannelAgents.assignedAt }).from(aiChannelAgents).innerJoin(channels, eq(channels.id, aiChannelAgents.channelId)).where(and(eq(aiChannelAgents.agentId, agentId), isNull(aiChannelAgents.endedAt))).orderBy(asc(channels.name));
}

// ───────────── tulis: agent ─────────────
export async function createAgent(ctx: Ctx, input: { name: string }) {
  await gate(ctx, "manage");
  const name = cleanName(input.name);
  const a = auditFor(ctx);
  try {
    return await getDb().transaction(async (tx) => {
      const [ag] = await tx.insert(aiAgents).values({ name, status: "aktif", isSample: sampleName(name), createdBy: ctx.user.id, updatedBy: ctx.user.id }).returning();
      await tx.insert(aiAgentVersions).values({ agentId: ag!.id, versionNo: 1, status: "draft", config: defaultConfig(), changeNote: "Dibuat", createdBy: ctx.user.id });
      await writeAudit(tx, { ...a, action: "aiagent.created", objectType: "ai_agent", objectId: ag!.id, metadata: { name, sample: ag!.isSample } });
      return { id: ag!.id, name };
    });
  } catch (e) {
    if (isUniqueName(e)) throw conflict("NAMA_SUDAH_ADA", "Sudah ada agent dengan nama itu.");
    throw e;
  }
}

/** Ganti nama dan/atau status. Menonaktifkan agent yang masih ditempatkan ditolak (juga dijaga trigger TE011). */
export async function updateAgent(ctx: Ctx, id: string, patch: { name?: string; status?: "aktif" | "nonaktif" }) {
  await gate(ctx, "manage");
  if (patch.name === undefined && patch.status === undefined) throw badRequest("Tidak ada perubahan.", undefined, "VALIDATION_ERROR");
  const a = auditFor(ctx);
  try {
    return await getDb().transaction(async (tx) => {
      const [ag] = await tx.select().from(aiAgents).where(eq(aiAgents.id, id)).for("update");
      if (!ag) throw notFound("Agent tidak ditemukan.");
      const name = patch.name !== undefined ? cleanName(patch.name) : ag.name;
      const status = patch.status ?? ag.status;
      if (status === "nonaktif" && ag.status === "aktif") {
        const placed = await placementsOf(tx, id);
        if (placed.length > 0) throw conflict("AGENT_DITEMPATKAN", "Agent masih ditempatkan di channel; akhiri atau ganti penempatannya lebih dulu.", { channels: placed.map((p) => p.channelName) });
      }
      if (name === ag.name && status === ag.status) return { id, changed: false };
      await tx.update(aiAgents).set({ name, status, isSample: sampleName(name) || ag.isSample, updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(aiAgents.id, id));
      await writeAudit(tx, { ...a, action: name !== ag.name ? "aiagent.renamed" : "aiagent.status_changed", objectType: "ai_agent", objectId: id, metadata: { from: { name: ag.name, status: ag.status }, to: { name, status } } });
      return { id, changed: true };
    });
  } catch (e) {
    if (isUniqueName(e)) throw conflict("NAMA_SUDAH_ADA", "Sudah ada agent dengan nama itu.");
    throw e;
  }
}

/** Hapus HANYA agent yang belum pernah terbit, belum pernah ditempatkan, dan tidak memiliki knowledge. Selain itu: nonaktifkan. */
export async function deleteAgent(ctx: Ctx, id: string) {
  await gate(ctx, "manage");
  const a = auditFor(ctx);
  return getDb().transaction(async (tx) => {
    const [ag] = await tx.select().from(aiAgents).where(eq(aiAgents.id, id)).for("update");
    if (!ag) throw notFound("Agent tidak ditemukan.");
    const reasons: string[] = [];
    if ((await placementsOf(tx, id)).length > 0) reasons.push("masih ditempatkan di channel");
    const [{ n: everPlaced }] = (await tx.select({ n: sql<number>`count(*)::int` }).from(aiChannelAgents).where(eq(aiChannelAgents.agentId, id))) as [{ n: number }];
    if (everPlaced > 0) reasons.push("memiliki riwayat penempatan");
    const nonDraft = await tx.select({ id: aiAgentVersions.id }).from(aiAgentVersions).where(and(eq(aiAgentVersions.agentId, id), sql`${aiAgentVersions.status} <> 'draft'`));
    if (nonDraft.length > 0) reasons.push("sudah pernah diterbitkan (riwayat versi harus tetap ada)");
    const owned = await tx.select({ id: knowledgeSources.id }).from(knowledgeSources).where(eq(knowledgeSources.ownerAgentId, id));
    if (owned.length > 0) reasons.push("memiliki knowledge khusus agent");
    const [{ n: runs }] = (await tx.select({ n: sql<number>`count(*)::int` }).from(aiRuns).where(eq(aiRuns.agentId, id))) as [{ n: number }];
    if (runs > 0) reasons.push("memiliki catatan pemakaian AI (tidak boleh dihapus)");
    if (reasons.length > 0) throw conflict("AGENT_TIDAK_DAPAT_DIHAPUS", `Agent tidak dapat dihapus: ${reasons.join("; ")}. Nonaktifkan saja.`, { reasons });
    const vids = (await tx.select({ id: aiAgentVersions.id }).from(aiAgentVersions).where(eq(aiAgentVersions.agentId, id))).map((v) => v.id);
    if (vids.length > 0) {
      await tx.delete(aiAgentVersionSources).where(inArray(aiAgentVersionSources.versionId, vids));
      await tx.delete(aiAgentVersions).where(inArray(aiAgentVersions.id, vids));
    }
    await tx.delete(programCardAgents).where(eq(programCardAgents.agentId, id));
    await tx.delete(knowledgeSourceAgents).where(eq(knowledgeSourceAgents.agentId, id));
    await tx.delete(aiAgents).where(eq(aiAgents.id, id));
    await writeAudit(tx, { ...a, action: "aiagent.deleted", objectType: "ai_agent", objectId: id, metadata: { name: ag.name } });
    return { id, deleted: true };
  });
}

// ───────────── tulis: draft versi + sumber (sisi agent) ─────────────
async function latestVersions(ex: Executor, agentId: string) {
  const vs = await ex.select().from(aiAgentVersions).where(eq(aiAgentVersions.agentId, agentId)).orderBy(desc(aiAgentVersions.versionNo));
  return { all: vs, draft: vs.find((v) => v.status === "draft") ?? null, published: vs.find((v) => v.status === "terbit") ?? null, maxNo: vs[0]?.versionNo ?? 0 };
}
const changedFields = (a: AgentConfigV1 | null, b: AgentConfigV1) => (Object.keys(b) as (keyof AgentConfigV1)[]).filter((k) => !a || configSha(a[k]) !== configSha(b[k]));

/**
 * Simpan konfigurasi sebagai DRAFT. `baseSha` = sidik jari isi yang dibaca penyunting (draft bila ada, kalau tidak versi terbit, kalau tidak null);
 * berbeda dengan isi sekarang → 409 BENTROK_VERSI (tidak menimpa pekerjaan orang lain). Draft baru menyalin pilihan sumber dari versi terbit.
 */
export async function saveDraft(ctx: Ctx, id: string, input: { config: unknown; baseSha: string | null; changeNote?: string }) {
  await gate(ctx, "manage");
  const parsed = agentConfigV1.safeParse(input.config);
  if (!parsed.success) throw badRequest("Konfigurasi tidak valid.", parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })), "VALIDATION_ERROR");
  const config = parsed.data;
  const note = (input.changeNote ?? "").trim().slice(0, 300) || null;
  const a = auditFor(ctx);
  return getDb().transaction(async (tx) => {
    const [ag] = await tx.select().from(aiAgents).where(eq(aiAgents.id, id)).for("update");
    if (!ag) throw notFound("Agent tidak ditemukan.");
    const v = await latestVersions(tx, id);
    const base = v.draft?.config ?? v.published?.config ?? null;
    if ((input.baseSha ?? null) !== configSha(base)) throw conflict("BENTROK_VERSI", "Konfigurasi sudah diubah pihak lain sejak Anda membukanya; muat ulang.");
    const before = parseConfig(base);
    const fields = changedFields(before.kind === "v1" ? before.config : null, config);
    if (v.draft) {
      await tx.update(aiAgentVersions).set({ config, changeNote: note ?? v.draft.changeNote, createdBy: ctx.user.id }).where(eq(aiAgentVersions.id, v.draft.id));
      await tx.update(aiAgents).set({ updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(aiAgents.id, id));
      await writeAudit(tx, { ...a, action: "aiagent.draft_saved", objectType: "ai_agent", objectId: id, metadata: { name: ag.name, versionNo: v.draft.versionNo, fields } });
      return { id, versionId: v.draft.id, versionNo: v.draft.versionNo, sha: configSha(config), created: false };
    }
    const [nv] = await tx.insert(aiAgentVersions).values({ agentId: id, versionNo: v.maxNo + 1, status: "draft", config, changeNote: note, createdBy: ctx.user.id }).returning({ id: aiAgentVersions.id });
    if (v.published) {
      const src = await tx.select().from(aiAgentVersionSources).where(eq(aiAgentVersionSources.versionId, v.published.id));
      if (src.length > 0) await tx.insert(aiAgentVersionSources).values(src.map((s) => ({ versionId: nv!.id, programCardId: s.programCardId, knowledgeSourceId: s.knowledgeSourceId })));
    }
    await tx.update(aiAgents).set({ updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(aiAgents.id, id));
    await writeAudit(tx, { ...a, action: "aiagent.draft_saved", objectType: "ai_agent", objectId: id, metadata: { name: ag.name, versionNo: v.maxNo + 1, fields, copiedSources: v.published ? true : false } });
    return { id, versionId: nv!.id, versionNo: v.maxNo + 1, sha: configSha(config), created: true };
  });
}

/** Pilih sumber (sisi AGENT) pada DRAFT. Mengganti seluruh pilihan. Knowledge khusus-agent hanya boleh milik agent ini. Versi terbit beku (TE014). */
export async function setSources(ctx: Ctx, id: string, input: { programCardIds: string[]; knowledgeSourceIds: string[] }) {
  await gate(ctx, "manage");
  const cards = [...new Set(input.programCardIds)];
  const ks = [...new Set(input.knowledgeSourceIds)];
  const a = auditFor(ctx);
  return getDb().transaction(async (tx) => {
    const [ag] = await tx.select().from(aiAgents).where(eq(aiAgents.id, id)).for("update");
    if (!ag) throw notFound("Agent tidak ditemukan.");
    const { draft } = await latestVersions(tx, id);
    if (!draft) throw conflict("TANPA_DRAFT", "Tidak ada draft; simpan konfigurasi dulu untuk membuat draft baru.");
    if (cards.length > 0) {
      const found = await tx.select({ id: programCards.id, status: programCards.status }).from(programCards).where(inArray(programCards.id, cards));
      if (found.length !== cards.length) throw badRequest("Ada Kartu Program yang tidak ditemukan.", undefined, "VALIDATION_ERROR");
      if (found.some((c) => c.status === "diarsipkan")) throw badRequest("Kartu Program yang diarsipkan tidak dapat dipilih.", undefined, "VALIDATION_ERROR");
    }
    if (ks.length > 0) {
      const found = await tx.select({ id: knowledgeSources.id, status: knowledgeSources.status, scope: knowledgeSources.scope, owner: knowledgeSources.ownerAgentId }).from(knowledgeSources).where(inArray(knowledgeSources.id, ks));
      if (found.length !== ks.length) throw badRequest("Ada knowledge yang tidak ditemukan.", undefined, "VALIDATION_ERROR");
      if (found.some((k) => k.status === "diarsipkan")) throw badRequest("Knowledge yang diarsipkan tidak dapat dipilih.", undefined, "VALIDATION_ERROR");
      if (found.some((k) => k.scope === "agent" && k.owner !== id)) throw badRequest("Knowledge khusus agent hanya dapat dipilih oleh agent pemiliknya.", undefined, "SUMBER_BUKAN_MILIK");
    }
    const cur = await tx.select().from(aiAgentVersionSources).where(eq(aiAgentVersionSources.versionId, draft.id));
    const curCards = cur.filter((s) => s.programCardId).map((s) => s.programCardId!);
    const curKs = cur.filter((s) => s.knowledgeSourceId).map((s) => s.knowledgeSourceId!);
    const rmCards = curCards.filter((c) => !cards.includes(c)), addCards = cards.filter((c) => !curCards.includes(c));
    const rmKs = curKs.filter((k) => !ks.includes(k)), addKs = ks.filter((k) => !curKs.includes(k));
    if (rmCards.length) await tx.delete(aiAgentVersionSources).where(and(eq(aiAgentVersionSources.versionId, draft.id), inArray(aiAgentVersionSources.programCardId, rmCards)));
    if (rmKs.length) await tx.delete(aiAgentVersionSources).where(and(eq(aiAgentVersionSources.versionId, draft.id), inArray(aiAgentVersionSources.knowledgeSourceId, rmKs)));
    const add = [...addCards.map((c) => ({ versionId: draft.id, programCardId: c, knowledgeSourceId: null })), ...addKs.map((k) => ({ versionId: draft.id, programCardId: null, knowledgeSourceId: k }))];
    if (add.length) await tx.insert(aiAgentVersionSources).values(add);
    const changed = rmCards.length + rmKs.length + add.length;
    if (changed > 0) {
      await tx.update(aiAgents).set({ updatedBy: ctx.user.id, updatedAt: new Date() }).where(eq(aiAgents.id, id));
      await writeAudit(tx, { ...a, action: "aiagent.sources_changed", objectType: "ai_agent", objectId: id, metadata: { name: ag.name, versionNo: draft.versionNo, addedCards: addCards, removedCards: rmCards, addedKnowledge: addKs, removedKnowledge: rmKs } });
    }
    return { id, versionNo: draft.versionNo, programCardIds: cards, knowledgeSourceIds: ks, changed: changed > 0 };
  });
}

export async function publishAgent(ctx: Ctx, id: string) {
  await gate(ctx, "publish");
  const a = auditFor(ctx);
  return getDb().transaction(async (tx) => {
    const [ag] = await tx.select().from(aiAgents).where(eq(aiAgents.id, id)).for("update");
    if (!ag) throw notFound("Agent tidak ditemukan.");
    if (ag.status !== "aktif") throw conflict("AGENT_NONAKTIF", "Agent nonaktif tidak dapat menerbitkan versi; aktifkan dulu.");
    if (ag.isSample && !allowSample()) throw conflict("CONTOH_DI_PRODUCTION", "Agent CONTOH tidak boleh diterbitkan di production.");
    const v = await latestVersions(tx, id);
    if (!v.draft) throw conflict("TANPA_DRAFT", "Tidak ada draft untuk diterbitkan.");
    const chk = publishChecks(parseConfig(v.draft.config), await activeTeamIds(tx));
    if (chk.problems.length > 0) throw badRequest("Versi belum dapat diterbitkan.", chk.problems, "BELUM_LENGKAP");
    const now = new Date();
    await tx.update(aiAgentVersions).set({ status: "diganti" }).where(and(eq(aiAgentVersions.agentId, id), eq(aiAgentVersions.status, "terbit")));
    await tx.update(aiAgentVersions).set({ status: "terbit", publishedBy: ctx.user.id, publishedAt: now }).where(eq(aiAgentVersions.id, v.draft.id));
    await tx.update(aiAgents).set({ updatedBy: ctx.user.id, updatedAt: now }).where(eq(aiAgents.id, id));
    const sources = await tx.select().from(aiAgentVersionSources).where(eq(aiAgentVersionSources.versionId, v.draft.id));
    await writeAudit(tx, { ...a, action: "aiagent.published", objectType: "ai_agent", objectId: id, metadata: { name: ag.name, versionNo: v.draft.versionNo, sources: sources.length, warnings: chk.warnings.length } });
    return { id, versionNo: v.draft.versionNo, warnings: chk.warnings };
  });
}

// ───────────── penempatan per channel ─────────────
async function placeGate(ctx: Ctx, channelId: string) {
  await requireFeature("ai_agents");
  if (!ctx.perms.can("agent.place", channelId)) throw forbidden();
}

/** Tempatkan (atau ganti) agent di channel. Atomik: penempatan lama diakhiri dan yang baru dibuat dalam satu transaksi. TIDAK mengubah percakapan (AI Off tetap Off). */
export async function placeAgent(ctx: Ctx, channelId: string, agentId: string) {
  await placeGate(ctx, channelId);
  const a = auditFor(ctx);
  return getDb().transaction(async (tx) => {
    const [ch] = await tx.select().from(channels).where(eq(channels.id, channelId)).for("update");
    if (!ch) throw notFound("Channel tidak ditemukan.");
    if (ch.archivedAt) throw conflict("CHANNEL_DIARSIPKAN", "Channel sudah diarsipkan.");
    // AGENTS.md §3.1: konfigurasi channel operasional (Admisi/Hotline) tidak disentuh sebelum Tahap 9.
    if (ch.isOperational) throw conflict("CHANNEL_OPERASIONAL", "Channel operasional (Admisi/Hotline) tidak boleh dikonfigurasi sebelum Tahap 9.");
    const [ag] = await tx.select().from(aiAgents).where(eq(aiAgents.id, agentId)).for("share");
    if (!ag) throw notFound("Agent tidak ditemukan.");
    if (ag.status !== "aktif") throw conflict("AGENT_NONAKTIF", "Agent nonaktif tidak dapat ditempatkan.");
    if (ag.isSample && !allowSample()) throw conflict("CONTOH_DI_PRODUCTION", "Agent CONTOH tidak boleh ditempatkan di production.");
    const v = await latestVersions(tx, agentId);
    if (!v.published) throw conflict("TANPA_VERSI_TERBIT", "Agent belum memiliki versi terbit.");
    const [cur] = await tx.select().from(aiChannelAgents).where(and(eq(aiChannelAgents.channelId, channelId), isNull(aiChannelAgents.endedAt)));
    if (cur?.agentId === agentId) return { channelId, agentId, changed: false, previousAgentId: cur.agentId };
    const now = new Date();
    if (cur) await tx.update(aiChannelAgents).set({ endedAt: now, endedBy: ctx.user.id }).where(eq(aiChannelAgents.id, cur.id));
    await tx.insert(aiChannelAgents).values({ channelId, agentId, assignedBy: ctx.user.id, assignedAt: now });
    await writeAudit(tx, { ...a, action: "aiagent.placed", objectType: "channel", objectId: channelId, metadata: { channel: ch.name, from: cur?.agentId ?? null, to: agentId, toVersionNo: v.published.versionNo } });
    return { channelId, agentId, changed: true, previousAgentId: cur?.agentId ?? null };
  });
}

export async function removePlacement(ctx: Ctx, channelId: string) {
  await placeGate(ctx, channelId);
  const a = auditFor(ctx);
  return getDb().transaction(async (tx) => {
    const [ch] = await tx.select().from(channels).where(eq(channels.id, channelId)).for("update");
    if (!ch) throw notFound("Channel tidak ditemukan.");
    if (ch.isOperational) throw conflict("CHANNEL_OPERASIONAL", "Channel operasional (Admisi/Hotline) tidak boleh dikonfigurasi sebelum Tahap 9.");
    const [cur] = await tx.select().from(aiChannelAgents).where(and(eq(aiChannelAgents.channelId, channelId), isNull(aiChannelAgents.endedAt)));
    if (!cur) return { channelId, changed: false };
    await tx.update(aiChannelAgents).set({ endedAt: new Date(), endedBy: ctx.user.id }).where(eq(aiChannelAgents.id, cur.id));
    await writeAudit(tx, { ...a, action: "aiagent.unplaced", objectType: "channel", objectId: channelId, metadata: { channel: ch.name, from: cur.agentId } });
    return { channelId, changed: true };
  });
}

// ───────────── baca ─────────────
export type AgentListItem = {
  id: string; name: string; status: string; isSample: boolean; updatedAt: Date; publishedVersionNo: number | null; draftVersionNo: number | null; configKind: ParsedConfig["kind"]; channels: { id: string; name: string }[];
};

export async function listAgents(ctx: Ctx): Promise<AgentListItem[]> {
  await gate(ctx, "view");
  const db = getDb();
  const ags = await db.select().from(aiAgents).orderBy(asc(sql`lower(${aiAgents.name})`));
  if (ags.length === 0) return [];
  const ids = ags.map((x) => x.id);
  const vs = await db.select({ agentId: aiAgentVersions.agentId, no: aiAgentVersions.versionNo, status: aiAgentVersions.status, config: aiAgentVersions.config }).from(aiAgentVersions).where(and(inArray(aiAgentVersions.agentId, ids), inArray(aiAgentVersions.status, ["draft", "terbit"])));
  const pl = await db.select({ agentId: aiChannelAgents.agentId, channelId: channels.id, channelName: channels.name }).from(aiChannelAgents).innerJoin(channels, eq(channels.id, aiChannelAgents.channelId)).where(and(inArray(aiChannelAgents.agentId, ids), isNull(aiChannelAgents.endedAt)));
  return ags.map((g) => {
    const dr = vs.find((v) => v.agentId === g.id && v.status === "draft");
    const pu = vs.find((v) => v.agentId === g.id && v.status === "terbit");
    return { id: g.id, name: g.name, status: g.status, isSample: g.isSample, updatedAt: g.updatedAt, publishedVersionNo: pu?.no ?? null, draftVersionNo: dr?.no ?? null, configKind: parseConfig((dr ?? pu)?.config).kind, channels: pl.filter((p) => p.agentId === g.id).map((p) => ({ id: p.channelId, name: p.channelName })) };
  });
}

type SourceView = { type: "kartu" | "knowledge"; id: string; label: string; scope: string | null; status: string; allowed: boolean; usable: boolean };
async function sourceViews(ex: Executor, agentId: string, versionId: string): Promise<SourceView[]> {
  const sel = await ex.select().from(aiAgentVersionSources).where(eq(aiAgentVersionSources.versionId, versionId));
  const out: SourceView[] = [];
  const cardIds = sel.filter((s) => s.programCardId).map((s) => s.programCardId!);
  if (cardIds.length) {
    const cs = await ex.select({ id: programCards.id, code: programCards.code, status: programCards.status, name: programCardVersions.name }).from(programCards).leftJoin(programCardVersions, and(eq(programCardVersions.programCardId, programCards.id), eq(programCardVersions.status, "terbit"))).where(inArray(programCards.id, cardIds));
    const allowed = new Set((await ex.select({ c: programCardAgents.programCardId }).from(programCardAgents).where(and(eq(programCardAgents.agentId, agentId), inArray(programCardAgents.programCardId, cardIds)))).map((r) => r.c));
    for (const c of cs) out.push({ type: "kartu", id: c.id, label: `${c.code}${c.name ? ` — ${c.name}` : ""}`, scope: null, status: c.status, allowed: allowed.has(c.id), usable: allowed.has(c.id) && c.status === "aktif" });
  }
  const ksIds = sel.filter((s) => s.knowledgeSourceId).map((s) => s.knowledgeSourceId!);
  if (ksIds.length) {
    const ks = await ex.select({ id: knowledgeSources.id, title: knowledgeSources.title, status: knowledgeSources.status, scope: knowledgeSources.scope, owner: knowledgeSources.ownerAgentId }).from(knowledgeSources).where(inArray(knowledgeSources.id, ksIds));
    const allowed = new Set((await ex.select({ s: knowledgeSourceAgents.sourceId }).from(knowledgeSourceAgents).where(and(eq(knowledgeSourceAgents.agentId, agentId), inArray(knowledgeSourceAgents.sourceId, ksIds)))).map((r) => r.s));
    for (const k of ks) { const ok = k.scope === "agent" ? k.owner === agentId : allowed.has(k.id); out.push({ type: "knowledge", id: k.id, label: k.title, scope: k.scope, status: k.status, allowed: ok, usable: ok && k.status === "aktif" }); }
  }
  return out.sort((a, b) => a.type.localeCompare(b.type) || a.label.localeCompare(b.label));
}

export async function getAgent(ctx: Ctx, id: string) {
  await gate(ctx, "view");
  const db = getDb();
  const [ag] = await db.select().from(aiAgents).where(eq(aiAgents.id, id));
  if (!ag) throw notFound("Agent tidak ditemukan.");
  const v = await latestVersions(db, id);
  const teamIds = await activeTeamIds(db);
  const shown = v.draft ?? v.published;
  const parsedDraft = v.draft ? parseConfig(v.draft.config) : null;
  const parsedPub = v.published ? parseConfig(v.published.config) : null;
  const chk = parsedDraft ? publishChecks(parsedDraft, teamIds) : null;
  const history = await db.select({ channelName: channels.name, assignedAt: aiChannelAgents.assignedAt, endedAt: aiChannelAgents.endedAt, agentId: aiChannelAgents.agentId }).from(aiChannelAgents).innerJoin(channels, eq(channels.id, aiChannelAgents.channelId)).where(eq(aiChannelAgents.agentId, id)).orderBy(desc(aiChannelAgents.assignedAt)).limit(30);
  const draftSources = v.draft ? await sourceViews(db, id, v.draft.id) : [];
  const pubSources = v.published ? await sourceViews(db, id, v.published.id) : [];
  const view = (x: typeof v.all[number]) => ({ id: x.id, versionNo: x.versionNo, status: x.status, changeNote: x.changeNote, createdAt: x.createdAt, publishedAt: x.publishedAt, configKind: parseConfig(x.config).kind });
  return {
    agent: { id: ag.id, name: ag.name, status: ag.status, isSample: ag.isSample, updatedAt: ag.updatedAt },
    versions: v.all.map(view),
    draft: parsedDraft ? { versionNo: v.draft!.versionNo, kind: parsedDraft.kind, config: parsedDraft.config, legacy: parsedDraft.kind === "legacy" ? parsedDraft.legacy : null, issues: parsedDraft.kind === "rusak" ? parsedDraft.issues : [], sha: configSha(v.draft!.config), sources: draftSources } : null,
    published: parsedPub ? { versionNo: v.published!.versionNo, kind: parsedPub.kind, config: parsedPub.config, sha: configSha(v.published!.config), sources: pubSources } : null,
    editBaseSha: configSha(shown?.config ?? null),
    publishProblems: chk?.problems ?? [],
    publishWarnings: [...(chk?.warnings ?? []), ...draftSources.filter((s) => !s.usable).map((s) => `Sumber "${s.label}" dipilih tetapi belum dapat dipakai (${!s.allowed ? "sumber belum mengizinkan agent ini" : "sumber belum aktif"}).`)],
    placements: (await placementsOf(db, id)).map((p) => ({ channelId: p.channelId, channelName: p.channelName, assignedAt: p.assignedAt })),
    placementHistory: history.map((h) => ({ channelName: h.channelName, assignedAt: h.assignedAt, endedAt: h.endedAt })),
  };
}

/** Pilihan untuk form: tim aktif, kartu, knowledge, dan channel yang boleh ditempati (sesuai izin `agent.place` per channel). */
export async function getOptions(ctx: Ctx) {
  await requireFeature("ai_agents");
  const canView = ctx.perms.can("agent.view") || ctx.perms.can("agent.manage") || ctx.perms.can("agent.publish");
  const placeChannelIds = (await getDb().select({ id: channels.id }).from(channels).where(isNull(channels.archivedAt))).map((c) => c.id).filter((cid) => ctx.perms.can("agent.place", cid));
  if (!canView && placeChannelIds.length === 0) throw forbidden();
  const db = getDb();
  const chs = placeChannelIds.length ? await db.select({ id: channels.id, name: channels.name, isOperational: channels.isOperational }).from(channels).where(inArray(channels.id, placeChannelIds)).orderBy(asc(channels.name)) : [];
  const cur = placeChannelIds.length ? await db.select({ channelId: aiChannelAgents.channelId, agentId: aiChannelAgents.agentId, assignedAt: aiChannelAgents.assignedAt }).from(aiChannelAgents).where(and(inArray(aiChannelAgents.channelId, placeChannelIds), isNull(aiChannelAgents.endedAt))) : [];
  const placeable = await db.select({ id: aiAgents.id, name: aiAgents.name, isSample: aiAgents.isSample }).from(aiAgents).where(and(eq(aiAgents.status, "aktif"), sql`exists (select 1 from ai_agent_versions v where v.agent_id = ${aiAgents.id} and v.status = 'terbit')`)).orderBy(asc(sql`lower(${aiAgents.name})`));
  const base = { channels: chs.map((c) => ({ ...c, currentAgentId: cur.find((x) => x.channelId === c.id)?.agentId ?? null, since: cur.find((x) => x.channelId === c.id)?.assignedAt ?? null })), placeableAgents: placeable };
  if (!canView) return { ...base, teams: [], cards: [], knowledge: [] };
  const [tm, cd, kn] = await Promise.all([
    db.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.isActive, true)).orderBy(asc(sql`lower(${teams.name})`)),
    db.select({ id: programCards.id, code: programCards.code, status: programCards.status }).from(programCards).where(sql`${programCards.status} <> 'diarsipkan'`).orderBy(asc(programCards.code)),
    db.select({ id: knowledgeSources.id, title: knowledgeSources.title, scope: knowledgeSources.scope, ownerAgentId: knowledgeSources.ownerAgentId, status: knowledgeSources.status }).from(knowledgeSources).where(sql`${knowledgeSources.status} <> 'diarsipkan'`).orderBy(asc(sql`lower(${knowledgeSources.title})`)),
  ]);
  return { ...base, teams: tm, cards: cd, knowledge: kn };
}

// ───────────── agent CONTOH (hanya non-production) ─────────────
/** Teks RESMI gerbang nama+kota D-48 (disetujui pemilik) dan contoh balasan berplaceholder untuk Chelsea CONTOH. Placeholder diisi dari data resmi oleh model; contoh hanya memandu gaya. */
export const CHELSEA_GERBANG = {
  teksTanyaNamaKota: "Halo Bapak/Ibu, perkenalkan saya Chelsea dari Admisi Trilogika Edutama, boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?",
  teksTanyaNamaKotaUlang: "Mohon maaf, Bapak/Ibu, agar informasinya tepat kami perlu berkenalan dulu 🙏 Boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?",
} as const;
export const CHELSEA_CONTOH_BALASAN: readonly string[] = [
  "Terima kasih, Pak {nama}, {program} batch {kode_batch} berlangsung {tanggal} {metode}. Investasinya {investasi}; saat ini Pak {nama} pengurus koperasi atau sedang bersiap?",
  "Terima kasih, Bu {nama}, {program} batch {kode_batch} berlangsung {tanggal} {metode}. Investasinya {investasi} dengan DP {dp}; Bu {nama} bekerja di dapur atau usaha pangan apa?",
  "Terima kasih, Bu {nama} 🙏 Boleh tahu Bu {nama} dari kota mana?",
  "Baik, Bapak/Ibu, {program} batch {kode_batch} berlangsung {tanggal} {metode}. Investasinya {investasi}; Bapak/Ibu sudah menjadi pengurus koperasi atau sedang bersiap?",
];
const SAMPLE_AGENTS: { name: string; peran: string; sapaan: string; instruksi: string; extra?: Record<string, unknown> }[] = [
  { name: "Chelsea — Admisi", peran: "Admisi: membantu calon peserta memahami program dan pendaftaran (CONTOH).", sapaan: "Bapak/Ibu", instruksi: "CONTOH. Jawab hanya dari sumber yang diizinkan. Jika tidak ada di sumber, eskalasi ke tim.", extra: { ...CHELSEA_GERBANG, contohBalasan: [...CHELSEA_CONTOH_BALASAN] } },
  { name: "Agent Hotline — contoh", peran: "Hotline: pertanyaan dan keluhan peserta yang sedang mengikuti program (CONTOH).", sapaan: "Bapak/Ibu", instruksi: "CONTOH. Catat kategori keluhan lalu eskalasi ke tim. Jangan menjanjikan waktu." },
  { name: "Agent Uji Kedua", peran: "Agent uji untuk membuktikan pemisahan knowledge (CONTOH).", sapaan: "Bapak/Ibu", instruksi: "CONTOH. Hanya memakai knowledge yang diizinkan agent ini." },
];
/** Tiga agent CONTOH (prompt §4) sebagai DRAFT v1 berkonfigurasi terstruktur; tim eskalasi belum diisi (harus dipilih sebelum terbit). Idempoten; tidak ada di production. */
export async function createSampleAgents(ctx: Ctx) {
  await gate(ctx, "manage");
  if (!allowSample()) throw conflict("DI_PRODUCTION", "Agent CONTOH tidak dapat dibuat di production.");
  const a = auditFor(ctx);
  return getDb().transaction(async (tx) => {
    const created: string[] = [], skipped: string[] = [];
    for (const s of SAMPLE_AGENTS) {
      const [ex] = await tx.select({ id: aiAgents.id }).from(aiAgents).where(sql`lower(${aiAgents.name}) = lower(${s.name})`);
      if (ex) { skipped.push(s.name); continue; }
      const config = agentConfigV1.parse({ skema: "agent-v1", peran: s.peran, identitas: "Agen CONTOH Trilogika Edutama", bahasa: "Bahasa Indonesia", nada: "Resmi, ramah, dan sopan", sapaan: s.sapaan, emoji: { mode: "terbatas", diizinkan: ["😊", "🙏"] }, instruksi: s.instruksi, eskalasi: [{ alasan: "default", timId: null }], ...(s.extra ?? {}) });
      const [ag] = await tx.insert(aiAgents).values({ name: s.name, status: "aktif", isSample: true, createdBy: ctx.user.id, updatedBy: ctx.user.id }).returning({ id: aiAgents.id });
      await tx.insert(aiAgentVersions).values({ agentId: ag!.id, versionNo: 1, status: "draft", config, changeNote: "Agent CONTOH", createdBy: ctx.user.id });
      created.push(s.name);
    }
    if (created.length) await writeAudit(tx, { ...a, action: "aiagent.samples_created", objectType: "ai_agent", metadata: { created, skipped } });
    return { created, skipped };
  });
}
