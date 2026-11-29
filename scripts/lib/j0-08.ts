/**
 * Impor data J0-08 dari pemilik (kartu program `.md`, Agent Spec, Informasi Bisnis, opsional Jadwal Aktif `.csv`) ke development/staging. Alat OPERATOR (seperti seed-sample):
 * menolak berjalan di production (di sana pemilik memakai layar Kartu Program / Jadwal Aktif). Semua yang dibuat berstatus DRAFT; tidak ada yang diterbitkan, ditempatkan di channel,
 * atau dipakai AI. Bawaan DRY-RUN (tidak menulis). Satu galat pada berkas mana pun → TIDAK ada yang diterapkan.
 *
 * Agent Spec disimpan APA ADANYA sebagai teks sumber pada draft versi agent (skema sementara `agent-spec-teks-v0`); penerjemahan ke konfigurasi terstruktur dan penyaringan
 * kalimat eskalasi/`/escalate` (J8-04, J8-11) dikerjakan pada butir agent (Minggu 2). Teks itu BELUM boleh dikirim ke model.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { getDb } from "../../src/db/client";
import { aiAgentVersionSources, aiAgentVersions, aiAgents, knowledgeSourceAgents, knowledgeSourceVersions, knowledgeSources, programCardAgents } from "../../src/db/schema";
import { getEnv } from "../../src/lib/env";
import { writeAudit } from "../../src/modules/audit";
import {
  applyCardImport, applyJadwalPlan, operatorActor, parseCardMd, parseCsv, planCardImport, planJadwalImport, validateJadwalRecords,
  type CardImportAction, type ImportAction,
} from "../../src/modules/program-cards";

export type J008Report = {
  dir: string; apply: boolean; applied: boolean;
  cards: { file: string; ok: boolean; code?: string; action?: CardImportAction; errors?: string[]; warnings?: string[]; conflicts?: string[] }[];
  jadwal: { file: string; ok: boolean; error?: string; diterima?: number; ditolak?: number; counts?: Record<ImportAction, number> } | null;
  agent: { status: "tidak_ada_berkas" | "akan_diproses" | "baru" | "draft_diperbarui" | "versi_baru" | "tidak_berubah" | "galat"; name?: string; detail?: string };
  knowledge: { status: "tidak_ada_berkas" | "akan_diproses" | "baru" | "draft_diperbarui" | "versi_baru" | "tidak_berubah"; title?: string };
  ok: boolean;
};

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const AGENT_NAME = /<agent_name>\s*([^<]{1,80}?)\s*<\/agent_name>/i;

export async function importJ008(opts: { dir: string; apply: boolean; actorLabel?: string }): Promise<J008Report> {
  if (getEnv().APP_ENV === "production") throw new Error("Impor J0-08 DITOLAK di production; gunakan layar Kartu Program dan Jadwal Aktif.");
  const dir = path.resolve(opts.dir);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`Folder tidak ditemukan: ${dir}`);
  const files = readdirSync(dir);
  const read = (f: string) => readFileSync(path.join(dir, f), "utf8");
  const actor = operatorActor(opts.actorLabel ?? "cli:import-j0-08");
  const db = getDb();
  const report: J008Report = { dir, apply: opts.apply, applied: false, cards: [], jadwal: null, agent: { status: "tidak_ada_berkas" }, knowledge: { status: "tidak_ada_berkas" }, ok: true };

  // 1) kartu — penguraian dan rencana (tanpa menulis)
  const parsed: { file: string; card: Extract<ReturnType<typeof parseCardMd>, { ok: true }>["card"] }[] = [];
  for (const f of files.filter((x) => /^kartu-.+\.md$/i.test(x)).sort()) {
    const r = parseCardMd(read(f));
    if (!r.ok) { report.cards.push({ file: f, ok: false, errors: r.errors, warnings: r.warnings }); report.ok = false; continue; }
    const plan = await planCardImport(db, r.card);
    report.cards.push({ file: f, ok: plan.conflicts.length === 0, code: r.card.code, action: plan.action, warnings: r.warnings, conflicts: plan.conflicts });
    if (plan.conflicts.length > 0) report.ok = false;
    parsed.push({ file: f, card: r.card });
  }

  // 1b) satu KODE hanya boleh dilayani SATU kartu — termasuk antar-kartu pada folder yang sama (rencana per kartu hanya melihat database)
  const claimed = new Map<string, string>();
  for (const p of parsed) {
    for (const k of p.card.codes) {
      const prev = claimed.get(k.toLowerCase());
      if (prev && prev !== p.card.code) {
        const row = report.cards.find((c) => c.file === p.file);
        if (row) { row.ok = false; row.conflicts = [...(row.conflicts ?? []), `KODE ${k} juga diklaim kartu ${prev} pada folder ini.`]; }
        report.ok = false;
      } else claimed.set(k.toLowerCase(), p.card.code);
    }
  }

  // 2) jadwal (opsional, hanya berkas bernama jadwal-aktif.csv; template CONTOH sengaja TIDAK diimpor)
  let jadwalPlan: Awaited<ReturnType<typeof planJadwalImport>> | null = null;
  if (files.includes("jadwal-aktif.csv")) {
    const p = parseCsv(read("jadwal-aktif.csv"));
    if (!p.ok) { report.jadwal = { file: "jadwal-aktif.csv", ok: false, error: p.error }; report.ok = false; }
    else {
      const v = validateJadwalRecords(p.records, new Date());
      const rejected = v.rows.filter((r) => r.outcome === "ditolak").length;
      report.jadwal = { file: "jadwal-aktif.csv", ok: rejected === 0, diterima: v.accepted.length, ditolak: rejected };
      if (rejected > 0) report.ok = false;
      else jadwalPlan = await planJadwalImport(db, v.accepted);
    }
  }

  // 3) agent + knowledge: periksa berkas
  const specText = files.includes("agent-spec.md") ? read("agent-spec.md") : null;
  const infoText = files.includes("informasi-bisnis.md") ? read("informasi-bisnis.md") : null;
  const agentName = specText ? AGENT_NAME.exec(specText)?.[1]?.trim() : undefined;
  if (specText && !agentName) { report.agent = { status: "galat", detail: "Tag <agent_name> tidak ditemukan pada agent-spec.md; nama agent tidak ditebak." }; report.ok = false; }

  // dry-run/galat: berkasnya ADA — jangan melapor "tidak ada berkas" (statusnya baru diketahui saat diterapkan)
  if (specText && agentName) report.agent = { status: "akan_diproses", name: agentName };
  if (infoText !== null) report.knowledge = { status: "akan_diproses", title: "Informasi Bisnis" };
  if (!opts.apply || !report.ok) return report;

  // 4) terapkan SEMUA dalam satu transaksi
  await db.transaction(async (tx) => {
    const cardIds: string[] = [];
    for (const p of parsed) { const r = await applyCardImport(tx, actor, p.card, p.file); cardIds.push(r.cardId); const c = report.cards.find((x) => x.file === p.file); if (c) c.action = r.action; }
    if (jadwalPlan) {
      const counts = await applyJadwalPlan(tx, actor, jadwalPlan);
      await writeAudit(tx, { ...actor.audit, action: "programbatch.imported", objectType: "program_batches", objectId: "", metadata: { sumber: "j0-08", ...counts } });
      if (report.jadwal) report.jadwal.counts = counts;
    }

    // knowledge shared: Informasi Bisnis (draft; dapat diaktifkan setelah ditinjau — butir knowledge, Minggu 2)
    let sourceId: string | null = null;
    if (infoText !== null) {
      const title = "Informasi Bisnis";
      const [ex] = await tx.select().from(knowledgeSources).where(sql`lower(${knowledgeSources.title}) = lower(${title}) AND ${knowledgeSources.scope} = 'shared'`);
      sourceId = ex?.id ?? (await tx.insert(knowledgeSources).values({ title, scope: "shared", kind: "teks", status: "draft", isSample: false, createdBy: null, updatedBy: null }).returning({ id: knowledgeSources.id }))[0]!.id;
      const vs = await tx.select().from(knowledgeSourceVersions).where(eq(knowledgeSourceVersions.sourceId, sourceId));
      const latest = [...vs].sort((x, y) => y.versionNo - x.versionNo)[0];
      const hash = sha(infoText);
      const values = { contentText: infoText, contentSha256: hash, byteSize: Buffer.byteLength(infoText, "utf8"), changeNote: "Impor informasi-bisnis.md" };
      if (!ex) { await tx.insert(knowledgeSourceVersions).values({ sourceId, versionNo: 1, status: "draft", ...values }); report.knowledge = { status: "baru", title }; }
      else if (latest?.contentSha256 === hash) report.knowledge = { status: "tidak_berubah", title };
      else if (latest?.status === "draft") { await tx.update(knowledgeSourceVersions).set(values).where(eq(knowledgeSourceVersions.id, latest.id)); report.knowledge = { status: "draft_diperbarui", title }; }
      else { await tx.insert(knowledgeSourceVersions).values({ sourceId, versionNo: (latest?.versionNo ?? 0) + 1, status: "draft", ...values }); report.knowledge = { status: "versi_baru", title }; }
      await writeAudit(tx, { ...actor.audit, action: "knowledge.imported", objectType: "knowledge_source", objectId: sourceId, metadata: { title, status: report.knowledge.status, bytes: Buffer.byteLength(infoText, "utf8") } });
    }

    // agent CONTOH dari Agent Spec (draft; tidak diterbitkan, tidak ditempatkan)
    if (specText && agentName) {
      const [exAgent] = await tx.select().from(aiAgents).where(sql`lower(${aiAgents.name}) = lower(${agentName})`);
      const agentId = exAgent?.id ?? (await tx.insert(aiAgents).values({ name: agentName, isSample: true, createdBy: null, updatedBy: null }).returning({ id: aiAgents.id }))[0]!.id;
      const hash = sha(specText);
      const config = {
        skema: "agent-spec-teks-v0",
        catatan: "Teks sumber apa adanya. BELUM dikonversi dan BELUM boleh dikirim ke model (J8-04: eskalasi = tindakan aplikasi; J8-11: janji waktu pada kalimat eskalasi).",
        sumber: { berkas: "agent-spec.md", sha256: hash },
        agentSpecMd: specText,
      };
      const vs = await tx.select().from(aiAgentVersions).where(eq(aiAgentVersions.agentId, agentId));
      const latest = [...vs].sort((x, y) => y.versionNo - x.versionNo)[0];
      let versionId: string;
      const prevHash = (latest?.config as { sumber?: { sha256?: string } } | undefined)?.sumber?.sha256;
      if (!exAgent || !latest) { versionId = (await tx.insert(aiAgentVersions).values({ agentId, versionNo: 1, status: "draft", config, changeNote: "Impor agent-spec.md" }).returning({ id: aiAgentVersions.id }))[0]!.id; report.agent = { status: "baru", name: agentName }; }
      else if (prevHash === hash) { versionId = latest.id; report.agent = { status: "tidak_berubah", name: agentName }; }
      else if (latest.status === "draft") { await tx.update(aiAgentVersions).set({ config, changeNote: "Impor agent-spec.md" }).where(eq(aiAgentVersions.id, latest.id)); versionId = latest.id; report.agent = { status: "draft_diperbarui", name: agentName }; }
      else { versionId = (await tx.insert(aiAgentVersions).values({ agentId, versionNo: latest.versionNo + 1, status: "draft", config, changeNote: "Impor agent-spec.md" }).returning({ id: aiAgentVersions.id }))[0]!.id; report.agent = { status: "versi_baru", name: agentName }; }
      // akses dua arah: kartu mengizinkan agent, knowledge shared mengizinkan agent, dan draft versi agent MEMILIH sumbernya (hanya bila versi masih draft)
      const [target] = await tx.select({ status: aiAgentVersions.status }).from(aiAgentVersions).where(eq(aiAgentVersions.id, versionId));
      for (const cid of cardIds) {
        await tx.insert(programCardAgents).values({ programCardId: cid, agentId, createdBy: null }).onConflictDoNothing();
        if (target?.status === "draft") await tx.insert(aiAgentVersionSources).values({ versionId, programCardId: cid }).onConflictDoNothing();
      }
      if (sourceId) {
        await tx.insert(knowledgeSourceAgents).values({ sourceId, agentId, createdBy: null }).onConflictDoNothing();
        if (target?.status === "draft") await tx.insert(aiAgentVersionSources).values({ versionId, knowledgeSourceId: sourceId }).onConflictDoNothing();
      }
      await writeAudit(tx, { ...actor.audit, action: "aiagent.imported", objectType: "ai_agent", objectId: agentId, metadata: { name: agentName, status: report.agent.status, kartu: cardIds.length, knowledge: sourceId ? 1 : 0 } });
    }
  });
  report.applied = true;
  return report;
}
