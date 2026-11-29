/** Fixture Tahap 5: dunia uji inbox + label/pipeline/laporan. Semua data SINTETIS (tidak ada data pelanggan, tidak ada nomor operasional). */
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { ownerQuery } from "./db";
import { assignRole, makeRole, makeUser, type Client } from "./fixtures";
import { enableFlag, grants, inboxWorld, type World } from "./inbox";

export const GLOBAL_T5 = ["label.manage", "pipeline.manage"] as const;
/** Izin Tahap 5 yang bercakupan channel (yang dipegang admin per channel). */
export const SCOPED_T5 = ["label.view", "label.apply", "labelrule.view", "labelrule.manage", "labelrule.simulate", "pipeline.view", "pipeline.create", "pipeline.update", "pipeline.archive", "report.view", "data.export"] as const;
const BASE = ["channel.view", "chat.view", "chat.reply", "chat.note", "ai.toggle", "chat.assign", "chat.transfer"] as const;

export type T5World = World & { mgr: { id: string; email: string; password: string }; adminA5: World["adminA"]; adminB5: World["adminB"]; roleMgr: { id: string }; roleA5: { id: string }; roleB5: { id: string } };

/** inboxWorld + flag `labels_pipelines` menyala + peran Tahap 5: `mgr` (semua channel + definisi global), adminA/adminB (hanya channel masing-masing). `viewer` TIDAK punya izin Tahap 5. */
export async function t5World(o: { flag?: boolean } = {}): Promise<T5World> {
  const w = await inboxWorld();
  if (o.flag !== false) await enableFlag("labels_pipelines");
  const roleMgr = await makeRole("Manajer Tahap 5 (uji)", [...BASE, ...SCOPED_T5, ...GLOBAL_T5].map((permission) => ({ permission, scopeAll: true })));
  const roleA5 = await makeRole("Admin Admisi Tahap 5 (uji)", grants([...SCOPED_T5], [w.chA.id]));
  const roleB5 = await makeRole("Admin Hotline Tahap 5 (uji)", grants([...SCOPED_T5], [w.chB.id]));
  const mgr = await makeUser({ roleIds: [roleMgr.id], name: "Manajer Uji" });
  await assignRole(w.adminA.id, roleA5.id);
  await assignRole(w.adminA2.id, roleA5.id); // admin Admisi kedua: dipakai uji konflik dua admin
  await assignRole(w.adminB.id, roleB5.id);
  return { ...w, mgr, adminA5: w.adminA, adminB5: w.adminB, roleMgr, roleA5, roleB5 };
}

export const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
export const count = async (table: string, where = "true", p: unknown[] = []) => Number((await q(`select count(*)::int n from ${table} where ${where}`, p))[0].n);

/** Membuat label lewat API (sebagai pengelola) dan mengembalikan id. */
export async function mkLabel(c: Client, name: string, extra: Record<string, unknown> = {}) {
  const r = await c.post("/api/v1/labels", { name, ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

/** Membuat DAN mengaktifkan aturan kata kunci; mengembalikan { id, version }. */
export async function mkRule(c: Client, o: { name: string; labelId: string; phrases: string[]; channelId?: string | null; agentId?: string | null; matchMode?: "any" | "all"; runWhenAiOff?: boolean; active?: boolean }) {
  const { active = true, ...body } = o;
  const r = await c.post("/api/v1/label-rules", body);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  if (!active) return { id: r.body.id as string, version: 1 };
  const a = await c.post(`/api/v1/label-rules/${r.body.id}/active`, { active: true });
  expect(a.status, JSON.stringify(a.body)).toBe(200);
  return { id: r.body.id as string, version: a.body.version as number };
}

/** Agent TERBIT yang menempati sebuah channel (struktur Tahap 4, disisipkan langsung sebagai pemilik DB). */
export async function placeAgent(channelId: string, name = `Agen Uji ${randomUUID().slice(0, 4)}`) {
  const [a] = await q("insert into ai_agents(name) values($1) returning id", [name]);
  const [v] = await q("insert into ai_agent_versions(agent_id, version_no, config) values($1,1,'{}') returning id", [a.id]);
  await ownerQuery("update ai_agent_versions set status='terbit', published_by=$2, published_at=now() where id=$1", [v.id, randomUUID()]);
  await ownerQuery("insert into ai_channel_agents(channel_id, agent_id, assigned_by) values($1,$2,$3)", [channelId, a.id, randomUUID()]);
  return a.id as string;
}
export const aiOff = (conv: string) => ownerQuery("update conversations set ai_status='off', ai_off_reason='manual' where id=$1", [conv]);
export const aiOn = (conv: string) => ownerQuery("update conversations set ai_status='aktif', ai_off_reason=null where id=$1", [conv]);

/** Peta kondisi yang TIDAK boleh berubah akibat pemrosesan label (CCP 5.1): pesan, job otomatisasi, outbox, status AI. */
export async function sideEffectSnapshot() {
  return {
    outboundMessages: await count("messages", "direction = 'keluar'"),
    messages: await count("messages"),
    jobs: await count("automation_jobs"),
    ai: await q("select id, ai_status, ai_off_reason, ai_version, ai_boundary_at from conversations order by id"),
    aiEvents: await count("conversation_ai_events"),
    outbox: await count("domain_outbox", "kind <> 'customer_message'"),
  };
}
