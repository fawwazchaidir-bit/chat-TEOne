/**
 * Simulator AI terisolasi (Tahap 4 butir 13; ADR-0026; prompt §14). Pengguna memilih agent + versi (aktif/terbit atau draft), mengetik giliran pelanggan CONTOH, lalu melihat apa yang
 * AKAN diputuskan aplikasi: jawab (teks, tautan, brief) atau eskalasi (alasan, tim tujuan, pesan pengantar, ringkasan, rencana notifikasi), sumber, versi, waktu, dan biaya.
 *
 * Kode keputusan = `decideReply` (SAMA dengan pipeline nyata) — bukan salinan. Isolasi (ditegakkan tes): modul ini tidak mengimpor/memanggil pengiriman WhatsApp, mesin status AI,
 * eskalasi, notifikasi, job, label, pipeline, maupun follow-up, dan tidak menulis ke tabel mana pun selain (a) `ai_runs` (lewat `runCompletion`, purpose "simulasi"; biaya tetap
 * terhitung) dan (b) `audit_log` (`ai_simulator.run`, tanpa isi chat). Percakapan, pesan, job, eskalasi, label, pipeline, kill switch TIDAK disentuh. Rencana eskalasi/notifikasi
 * dihitung dari konfigurasi (BACA saja) dan tidak dijalankan.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { aiAgents, aiAgentVersions, knowledgeSources, orgSettings, teamNotifyContacts, teams } from "@/db/schema";
import { getDb } from "@/db/client";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import { assertSimulatorQuota, getOpenTrip, readSimulatorQuota, renderIntro, type SimulatorQuota, type AiProvider, type ChatMessage, type EscalationReason } from "@/modules/ai-agents";
import { requireFeature } from "@/modules/feature-flags";
import type { Ctx } from "@/modules/shared/context";
import { buildContextFromTurns, loadAgentRuntime, type AgentRuntime } from "@/modules/automation/ai-context";
import { decideReply, type ServedInfo } from "@/modules/automation/ai-decide";
import { escalationReasonFor, targetTeamId } from "@/modules/automation/escalation-route";
import { buildSummary, type EscalationSummary } from "@/modules/automation/escalation-summary";

export const SIM_MAX_TURNS = 20;
export const SIM_MAX_CHARS = 1000;
export const SIM_LABEL = "SIMULASI — tidak mengirim WhatsApp, tidak mengubah status chat, label, pipeline, atau follow-up";

export type SimInput = { agentId: string; target: "draft" | "terbit"; turns: Array<{ role: "user" | "assistant"; content: string }> };
export type SimSource = { tipe: "kartu" | "knowledge"; id: string; versionNo: number; nama: string | null; kode?: string[] };
export type SimNotifyPlan = { required: boolean; configured: boolean; activeRecipients: number; wouldSend: boolean; note: string };
export type SimOutcome =
  | { kind: "jawab"; text: string; link: { kode: string; kodeBatch: string } | null; brief: { kode: string; kodeBatch: string | null } | null }
  | {
      kind: "eskalasi"; reason: EscalationReason; trigger: string; team: { id: string; name: string; active: boolean } | null; routed: boolean;
      intro: string | null; summary: EscalationSummary; notify: SimNotifyPlan;
      /** U7-01 (ADR-0037): bila KODE menaikkan alasan menjadi `keluhan`, alasan pilihan MODEL dan ID penanda (bukan isi chat) ikut ditampilkan agar pemeriksaan staging dapat membandingkan keduanya */
      alasanModel?: string; penandaKeluhan?: string[];
      /** G4I-05 (ADR-0042): ID penanda KODE (permintaan manusia, kelompok/lembaga, keluhan) yang menentukan alasan; `alasanModel` = "jawab" bila model memutuskan menjawab */
      penandaEskalasi?: string[];
    }
  | { kind: "batas_biaya"; note: string };
export type SimResult = {
  simulasi: true; label: string; at: string;
  agent: { id: string; name: string; status: string };
  version: { id: string; no: number; status: string };
  outcome: SimOutcome; sources: SimSource[]; served: ServedInfo; runId: string | null; turns: number;
  /** Sisa jatah setelah simulasi ini (ADR-0027). */
  quota: SimulatorQuota;
};
type SimCore = Omit<SimResult, "quota">;
export type SimDeps = { provider?: AiProvider; now?: () => Date };

/** Daftar agent + versi yang dapat disimulasikan (draft dan/atau terbit). */
export async function listSimulatable(ctx: Ctx): Promise<Array<{ id: string; name: string; status: string; versions: Array<{ target: "draft" | "terbit"; no: number }> }>> {
  await gate(ctx);
  const rows = await getDb().select({ id: aiAgents.id, name: aiAgents.name, status: aiAgents.status, vstatus: aiAgentVersions.status, vno: aiAgentVersions.versionNo })
    .from(aiAgents).innerJoin(aiAgentVersions, and(eq(aiAgentVersions.agentId, aiAgents.id), inArray(aiAgentVersions.status, ["draft", "terbit"])))
    .orderBy(asc(aiAgents.name), desc(aiAgentVersions.status));
  const out = new Map<string, { id: string; name: string; status: string; versions: Array<{ target: "draft" | "terbit"; no: number }> }>();
  for (const row of rows) {
    const e = out.get(row.id) ?? { id: row.id, name: row.name, status: row.status, versions: [] };
    e.versions.push({ target: row.vstatus as "draft" | "terbit", no: row.vno });
    out.set(row.id, e);
  }
  return [...out.values()];
}

/** Jatah simulator pengguna ini saat ini (untuk tampilan). */
export async function getSimulatorQuota(ctx: Ctx): Promise<SimulatorQuota> {
  await gate(ctx);
  return readSimulatorQuota(ctx.user.id);
}

async function gate(ctx: Ctx) {
  await requireFeature("ai_agents");
  // Cakupan SEMUA channel (sama dengan agent.view): simulator membaca agent/kartu/knowledge global, bukan percakapan satu channel.
  if (!ctx.perms.can("ai.simulator")) throw forbidden();
}

function cleanTurns(turns: SimInput["turns"]): ChatMessage[] {
  if (!Array.isArray(turns) || turns.length < 1) throw badRequest("Ketik minimal satu pesan pelanggan.", undefined, "VALIDATION_ERROR");
  if (turns.length > SIM_MAX_TURNS) throw badRequest(`Maksimal ${SIM_MAX_TURNS} giliran.`, undefined, "VALIDATION_ERROR");
  const out = turns.map((t) => ({ role: t.role, content: String(t.content).replace(/\r\n/g, "\n").trim() }));
  for (const t of out) if (t.content.length < 1 || t.content.length > SIM_MAX_CHARS) throw badRequest(`Tiap giliran 1–${SIM_MAX_CHARS} karakter.`, undefined, "VALIDATION_ERROR");
  if (out[out.length - 1]!.role !== "user") throw badRequest("Giliran terakhir harus pesan pelanggan.", undefined, "VALIDATION_ERROR");
  return out;
}

async function notifyPlan(reason: EscalationReason, teamId: string | null, routed: boolean): Promise<SimNotifyPlan> {
  const db = getDb();
  const [s] = await db.select({ reasons: orgSettings.escalationNotifyReasons, ch: orgSettings.escalationNotifyChannelId, tpl: orgSettings.escalationNotifyTemplate }).from(orgSettings).where(eq(orgSettings.id, 1));
  const required = !!s && s.reasons.includes(reason);
  const configured = !!s?.ch && !!s?.tpl;
  let activeRecipients = 0;
  if (teamId) {
    const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(teamNotifyContacts).where(and(eq(teamNotifyContacts.teamId, teamId), eq(teamNotifyContacts.active, true)));
    activeRecipients = c?.n ?? 0;
  }
  const wouldSend = routed && required && configured && activeRecipients > 0;
  const note = !routed ? "Eskalasi tidak dapat dirutekan; tidak ada notifikasi." : !required ? "Alasan ini tidak termasuk notifikasi wajib." : !configured ? "PERINGATAN: notifikasi belum dikonfigurasi (channel/template)." : activeRecipients === 0 ? "PERINGATAN: tim tujuan belum punya penerima notifikasi aktif." : "Notifikasi akan dikirim ke staf tim tujuan (hanya rencana; tidak dikirim).";
  return { required, configured, activeRecipients, wouldSend, note };
}

async function sourcesOf(rt: AgentRuntime, refs: Array<{ tipe: "kartu" | "knowledge"; id: string; versionNo: number }>): Promise<SimSource[]> {
  const kIds = refs.filter((r) => r.tipe === "knowledge").map((r) => r.id);
  const titles = kIds.length ? await getDb().select({ id: knowledgeSources.id, title: knowledgeSources.title }).from(knowledgeSources).where(inArray(knowledgeSources.id, kIds)) : [];
  return refs.map((r) => r.tipe === "kartu"
    ? { ...r, nama: rt.cards.find((c) => c.cardId === r.id)?.nama ?? null, kode: rt.cards.find((c) => c.cardId === r.id)?.kode ?? [] }
    : { ...r, nama: titles.find((t) => t.id === r.id)?.title ?? null });
}

export async function runSimulation(ctx: Ctx, input: SimInput, deps: SimDeps = {}): Promise<SimResult> {
  await gate(ctx);
  const turns = cleanTurns(input.turns);
  const now = deps.now ? deps.now() : new Date();
  // Pembatas (ADR-0027; audit A-2): jatah harian per pengguna + plafon bulanan simulator, SEBELUM model apa pun dipanggil. Ditolak ⇒ 429, tanpa baris ai_runs.
  await assertSimulatorQuota(ctx.user.id, now);
  const core = await simulate(ctx, input, turns, now, deps);
  return { ...core, quota: await readSimulatorQuota(ctx.user.id) };
}

async function simulate(ctx: Ctx, input: SimInput, turns: ChatMessage[], now: Date, deps: SimDeps): Promise<SimCore> {
  const rt = await loadAgentRuntime(input.agentId, { target: input.target, anyAgentStatus: true });
  if (!rt) {
    throw notFound(input.target === "draft" ? "Agent atau versi draft tidak ditemukan." : "Agent atau versi terbit tidak ditemukan.");
  }
  if (rt.configKind !== "v1") throw badRequest("Konfigurasi agent bukan format agent-v1; simulator tidak dapat menjalankannya.", undefined, "VALIDATION_ERROR");
  const base = {
    simulasi: true as const, label: SIM_LABEL, at: now.toISOString(), agent: { id: rt.agentId, name: rt.agentName, status: rt.agentStatus },
    version: { id: rt.versionId, no: rt.versionNo, status: rt.versionStatus }, turns: turns.length,
  };
  const audit = (outcome: string, extra: Record<string, unknown>) => writeAudit(getDb(), {
    ...auditFor(ctx), action: "ai_simulator.run", objectType: "ai_agent", objectId: rt.agentId,
    metadata: { target: input.target, versionNo: rt.versionNo, outcome, turns: turns.length, ...extra }, // TANPA isi chat/ringkasan
  });

  if (await getOpenTrip()) {
    await audit("batas_biaya", { model: false });
    return { ...base, outcome: { kind: "batas_biaya", note: "Batas biaya terbuka; model tidak dipanggil. Selesaikan catatan batas biaya (Super Admin) lebih dulu." }, sources: [], served: null, runId: null };
  }
  const built = await buildContextFromTurns(rt, turns, now);
  const sources = await sourcesOf(rt, built.sourceVersions);
  const d = await decideReply({ rt, ctx: built, provider: deps.provider, now, purpose: "simulasi", createdBy: ctx.user.id });
  if (d.kind === "batas_biaya") {
    await audit("batas_biaya", { model: true, runId: d.runId });
    return { ...base, outcome: { kind: "batas_biaya", note: "Anggaran bulanan terlampaui; panggilan model ditolak." }, sources, served: null, runId: d.runId };
  }
  if (d.kind === "jawab") {
    await audit("jawab", { runId: d.runId, repairRunId: d.repairRunId, link: d.link, brief: d.brief });
    return { ...base, outcome: { kind: "jawab", text: d.text, link: d.link, brief: d.brief }, sources, served: d.served, runId: d.runId };
  }
  // tahan ⇒ pada pipeline nyata menjadi ESKALASI (ADR-0024): hitung tim/pengantar/ringkasan/notifikasi dari konfigurasi, TANPA menjalankannya.
  const reason = escalationReasonFor(d.reason);
  const { teamId, custom } = targetTeamId(rt.config, reason);
  const [team] = teamId ? await getDb().select({ id: teams.id, name: teams.name, active: teams.isActive }).from(teams).where(eq(teams.id, teamId)) : [];
  const routed = !!team && team.active;
  const lastQuestion = [...turns].reverse().find((t) => t.role === "user")?.content ?? null;
  const summary = buildSummary({ reason, data: d.model?.data, ringkasan: d.model?.ringkasan, lastQuestion });
  const outcome: SimOutcome = {
    kind: "eskalasi", reason, trigger: d.reason, team: team ?? null, routed, intro: routed ? renderIntro(reason, team!.name, custom) : null, summary, notify: await notifyPlan(reason, teamId, routed),
    ...(typeof d.extra.alasanModel === "string" ? { alasanModel: d.extra.alasanModel, penandaKeluhan: Array.isArray(d.extra.penandaKeluhan) ? (d.extra.penandaKeluhan as unknown[]).filter((x): x is string => typeof x === "string") : [], penandaEskalasi: Array.isArray(d.extra.penandaEskalasi) ? (d.extra.penandaEskalasi as unknown[]).filter((x): x is string => typeof x === "string") : [] } : {}),
  };
  const alasanInfo = outcome.alasanModel ? { alasanModel: outcome.alasanModel, penandaKeluhan: outcome.penandaKeluhan, penandaEskalasi: outcome.penandaEskalasi } : {}; // ID/enum saja (tanpa isi chat)
  await audit("eskalasi", { runId: d.runId, reason, trigger: d.reason.slice(0, 120), routed, ...alasanInfo });
  return { ...base, outcome, sources, served: d.served, runId: d.runId };
}
