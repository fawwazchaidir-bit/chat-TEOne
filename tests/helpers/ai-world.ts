/**
 * Dunia uji AI bersama (Tahap 4 butir 13): agent + kartu + jadwal + knowledge SINTETIS dan penempatan di channel contoh. Salinan helper dari tests/integration/tahap4-ai-reply.test.ts
 * (berkas itu dibiarkan utuh agar tes pipeline yang sudah diterima tidak diubah). Semua data karangan; tidak ada data pelanggan.
 */
import { randomUUID } from "node:crypto";
import { ownerQuery } from "./db";
import { enableFlag, inboxWorld, makeTeam } from "./inbox";

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
export const AGENT_CONFIG = (team: string, o: Record<string, unknown> = {}) => ({
  skema: "agent-v1", peran: "Admisi (CONTOH)", identitas: "Agen CONTOH", bahasa: "Bahasa Indonesia", nada: "Resmi dan ramah", sapaan: "Bapak/Ibu",
  emoji: { mode: "terbatas", diizinkan: ["😊", "🙏"] }, batasGaya: { maksKalimat: 2, maksKataPerKalimat: 15, maksPertanyaan: 1 },
  instruksi: "Jawab hanya dari sumber yang diizinkan.", eskalasi: [{ alasan: "default", timId: team }], ...o,
});
export const URL_PENDAFTARAN = "https://contoh.invalid/daftar-kpk";

/** Agent + versi 1. Sumber hanya boleh ditambah saat versi DRAFT (trigger DB), jadi `publish:false` memberi kesempatan menambah sumber lalu `publishVersion`. */
export async function newAgent(team: string, name: string, o: { publish?: boolean } = {}) {
  const id = (await q("insert into ai_agents(name) values($1) returning id", [name]))[0].id as string;
  const v = (await q("insert into ai_agent_versions(agent_id, version_no, config) values($1,1,$2) returning id", [id, JSON.stringify(AGENT_CONFIG(team))]))[0].id as string;
  const a = { id, versionId: v };
  if (o.publish !== false) await publishVersion(a);
  return a;
}
export const publishVersion = (a: { versionId: string }) => ownerQuery("update ai_agent_versions set status='terbit', published_by=$2, published_at=now() where id=$1", [a.versionId, randomUUID()]);
export async function place(channelId: string, agentId: string, assignedAgoMin = 60) {
  return (await q("insert into ai_channel_agents(channel_id, agent_id, assigned_at) values($1,$2, now() - ($3 * interval '1 minute')) returning id", [channelId, agentId, assignedAgoMin]))[0].id as string;
}
export async function addCard(agent: { id: string; versionId: string }, code: string, o: { optIn?: boolean; status?: string } = {}) {
  const c = (await q("insert into program_cards(code) values($1) returning id", [code]))[0].id as string;
  await ownerQuery("insert into program_card_versions(program_card_id, version_no, name, category, mode, location, requirements) values($1,1,$2,'Pelatihan','online','Zoom','KTP')", [c, `Program ${code}`]);
  await ownerQuery("update program_card_versions set status='terbit', published_by=$2, published_at=now() where program_card_id=$1", [c, randomUUID()]);
  await ownerQuery("update program_cards set status = $2 where id = $1", [c, o.status ?? "aktif"]);
  await ownerQuery("insert into program_card_codes(program_card_id, kode) values($1,$2)", [c, code]);
  if (o.optIn !== false) await ownerQuery("insert into program_card_agents(program_card_id, agent_id) values($1,$2)", [c, agent.id]);
  await ownerQuery("insert into ai_agent_version_sources(version_id, program_card_id) values($1,$2)", [agent.versionId, c]);
  return c;
}
/** Mengubah baris jadwal TERBIT: kembali ke draft, ubah, terbitkan ulang (pola resmi trigger `te_batch_guard`). */
export async function reviseBatch(setSql: string) {
  await ownerQuery("update program_batches set publish_status='draft', published_by=null, published_at=null, version = version + 1");
  await ownerQuery(`update program_batches set ${setSql}, version = version + 1`);
  await ownerQuery("update program_batches set publish_status='terbit', published_by=$1, published_at=now(), version = version + 1", [randomUUID()]);
}
export async function addBatch(kode: string, o: { cutoffDays?: number; url?: string | null; batch?: string } = {}) {
  const days = o.cutoffDays ?? 10;
  await ownerQuery(
    `insert into program_batches(kode, batch_code, program, skema, kota, manual_status, cutoff_at, training_dates, registration_url, price_text, internal_note, publish_status, published_by, published_at)
     values($1,$2,'Program contoh','Skema contoh','Bandung','buka', now() + ($3 * interval '1 day'), '20-22 Jan 2099', $4, 'Rp9.999.999', 'CATATAN-INTERNAL-RAHASIA', 'terbit', $5, now())`,
    [kode, o.batch ?? "B-1", days, o.url === undefined ? URL_PENDAFTARAN : o.url, randomUUID()]);
}
export async function addKnowledge(agent: { id: string; versionId: string }, title: string, text: string, o: { optIn?: boolean; scope?: "shared" | "agent"; owner?: string } = {}) {
  const scope = o.scope ?? "shared";
  const s = (await q("insert into knowledge_sources(title, scope, owner_agent_id, kind, status) values($1,$2,$3,'teks','draft') returning id", [title, scope, scope === "agent" ? (o.owner ?? agent.id) : null]))[0].id as string;
  await ownerQuery("insert into knowledge_source_versions(source_id, version_no, content_text) values($1,1,$2)", [s, text]);
  await ownerQuery("update knowledge_source_versions set status='terbit', published_by=$2, published_at=now() where source_id=$1", [s, randomUUID()]);
  await ownerQuery("update knowledge_sources set status='aktif' where id=$1", [s]);
  if (scope === "shared" && o.optIn !== false) await ownerQuery("insert into knowledge_source_agents(source_id, agent_id) values($1,$2)", [s, agent.id]);
  await ownerQuery("insert into ai_agent_version_sources(version_id, knowledge_source_id) values($1,$2)", [agent.versionId, s]);
  return s;
}

export async function world(extra?: (agent: { id: string; versionId: string }, team: string) => Promise<void>) {
  await enableFlag("ai_answers");
  const w = await inboxWorld();
  const team = await makeTeam("Tim Admisi (CONTOH)", { channelIds: [w.chA.id] });
  const agent = await newAgent(team, "Chelsea CONTOH", { publish: false });
  await addCard(agent, "KPK-CONTOH");
  await addBatch("KPK-CONTOH");
  await addKnowledge(agent, "Panduan CONTOH", "Pelatihan KPK-CONTOH berlangsung online melalui Zoom dan memberikan sertifikat kompetensi.");
  if (extra) await extra(agent, team);
  await publishVersion(agent);
  const placementId = await place(w.chA.id, agent.id);
  return { w, team, agent, placementId };
}
export type World = Awaited<ReturnType<typeof world>>;
