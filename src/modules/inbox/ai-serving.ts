/**
 * Bukti dari SERVER untuk status AI di inbox (ADR-0043). Tidak ada tabel/kolom baru: semuanya dibaca dari data yang sudah tersimpan.
 *  - Layanan per channel: flag `ai_answers` + penempatan agent AKTIF (`ai_channel_agents.ended_at IS NULL`) + agent aktif berversi terbit + keadaan provider (`describeServingProvider`).
 *    Kondisinya cermin `createAiReplyJob`: agent tanpa versi terbit/nonaktif tidak membuat job, jadi tidak boleh tampak "terhubung".
 *  - Asal pesan AI: job `automation_jobs.outbound_message_id` (kind `ai_sim` = simulasi Tahap 3, `ai_reply` = pipeline Tahap 4), `ai_runs.provider` lewat `payload.runId`,
 *    dan `ai_escalations.intro_message_id` (pesan pengantar eskalasi dari kode).
 * Hasilnya adalah KONFIGURASI/penelusuran data, bukan bukti uji nyata (AGENTS.md §4): UI tidak boleh menyebutnya "terbukti".
 */
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { describeServingProvider } from "@/modules/ai-agents";
import { isFeatureEnabled } from "@/modules/feature-flags";
import { describeAiServing, type AiOrigin, type AiServing } from "./ai-status";

type Row = Record<string, unknown>;
const UUID_SQL = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
const uuidList = (ids: string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);

export type Placement = { agentName: string; agentActive: boolean; versionNo: number | null };
export type AiServingContext = {
  flagOn: boolean;
  provider: ReturnType<typeof describeServingProvider>;
  placements: Map<string, Placement>;
};

/** Satu kali baca untuk sekumpulan channel: flag, provider, dan penempatan aktif (maks. satu per channel; indeks unik di DB). Tanpa channel ⇒ tanpa kueri penempatan. */
export async function loadAiServingContext(channelIds: string[]): Promise<AiServingContext> {
  const ids = [...new Set(channelIds)];
  const flagOn = await isFeatureEnabled("ai_answers");
  const placements = new Map<string, Placement>();
  if (ids.length > 0) {
    const rows = (await getDb().execute(sql`
      SELECT p.channel_id, a.name, a.status, v.version_no
      FROM ai_channel_agents p
      JOIN ai_agents a ON a.id = p.agent_id
      LEFT JOIN ai_agent_versions v ON v.agent_id = a.id AND v.status = 'terbit'
      WHERE p.ended_at IS NULL AND p.channel_id IN (${uuidList(ids)})`)).rows as Row[];
    for (const r of rows) placements.set(r.channel_id as string, { agentName: r.name as string, agentActive: r.status === "aktif", versionNo: r.version_no === null || r.version_no === undefined ? null : Number(r.version_no) });
  }
  return { flagOn, provider: describeServingProvider(), placements };
}

/** Keadaan layanan AI untuk satu channel, dari konteks yang sudah dimuat. */
export function servingForChannel(ctx: AiServingContext, channelId: string, o: { showAgentName: boolean }): AiServing {
  return describeAiServing({ flagOn: ctx.flagOn, placement: ctx.placements.get(channelId) ?? null, provider: ctx.provider, showAgentName: o.showAgentName });
}

/** Ringkasan untuk spanduk halaman inbox: berapa channel (belum diarsipkan) yang punya agent aktif berversi terbit, dan keadaan provider. */
export async function getAiHeaderStatus() {
  const flagOn = await isFeatureEnabled("ai_answers");
  const provider = describeServingProvider();
  let readyChannels = 0;
  if (flagOn) {
    const [r] = (await getDb().execute(sql`
      SELECT count(*)::int AS n
      FROM ai_channel_agents p
      JOIN channels c ON c.id = p.channel_id AND c.archived_at IS NULL
      JOIN ai_agents a ON a.id = p.agent_id AND a.status = 'aktif'
      WHERE p.ended_at IS NULL AND EXISTS (SELECT 1 FROM ai_agent_versions v WHERE v.agent_id = a.id AND v.status = 'terbit')`)).rows as { n: number }[];
    readyChannels = Number(r?.n ?? 0);
  }
  return { flagOn, readyChannels, provider };
}

/**
 * Asal pesan bersumber `ai` pada satu percakapan. Indeks `automation_jobs_conversation_idx` dan `ai_escalations_conversation_idx` dipakai (kueri selalu dibatasi percakapan).
 * Pesan `ai` yang tidak tertaut ke job maupun eskalasi dilaporkan jujur sebagai `tidak_tercatat`.
 */
export async function loadAiOrigins(conversationId: string, messageIds: string[]): Promise<Map<string, AiOrigin>> {
  const out = new Map<string, AiOrigin>();
  const ids = [...new Set(messageIds)];
  if (ids.length === 0) return out;
  const rows = (await getDb().execute(sql`
    SELECT m.id, j.kind AS job_kind, r.provider AS run_provider,
      EXISTS (SELECT 1 FROM ai_escalations e WHERE e.conversation_id = m.conversation_id AND e.intro_message_id = m.id) AS is_intro
    FROM messages m
    LEFT JOIN LATERAL (SELECT aj.kind, aj.payload FROM automation_jobs aj WHERE aj.conversation_id = m.conversation_id AND aj.outbound_message_id = m.id ORDER BY aj.created_at LIMIT 1) j ON true
    LEFT JOIN ai_runs r ON r.id = (CASE WHEN j.payload ->> 'runId' ~ ${UUID_SQL} THEN (j.payload ->> 'runId')::uuid END)
    WHERE m.conversation_id = ${conversationId}::uuid AND m.source = 'ai' AND m.id IN (${uuidList(ids)})`)).rows as Row[];
  for (const r of rows) {
    const provider = r.run_provider === "mock" || r.run_provider === "openrouter" ? r.run_provider : null;
    const kind: AiOrigin["kind"] = r.job_kind === "ai_sim" ? "simulasi" : r.job_kind === "ai_reply" ? "jawaban" : r.is_intro ? "pengantar_eskalasi" : "tidak_tercatat";
    out.set(r.id as string, { kind, provider: kind === "jawaban" ? provider : null });
  }
  return out;
}
