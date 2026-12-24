/**
 * Ekspor CSV (Tahap 5 §20). Aturan:
 *  • Memerlukan izin khusus `data.export` PLUS izin lihat data yang bersangkutan, keduanya pada channel yang sama (irisan); mengikuti cakupan channel.
 *  • SETIAP ekspor teraudit (`data.exported`: dataset, periode, channel, jumlah baris — tanpa isi). Audit ditulis SEBELUM data dikembalikan; gagal audit ⇒ tidak ada data.
 *  • Secara default TIDAK menyertakan isi chat, identitas pelanggan (nama/nomor), maupun deskripsi data pipeline. Opsi menyertakan isi chat Belum tersedia.
 *  • Sel yang diawali = + - @ atau karakter kontrol diberi awalan apostrof (mencegah injeksi rumus spreadsheet).
 */
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { badRequest, forbidden } from "@/lib/errors";
import { auditFor, writeAudit } from "@/modules/audit";
import { needPipelines } from "@/modules/pipelines/flag";
import type { Ctx } from "@/modules/shared/context";
import { getReport } from "./metrics";
import { defaultPeriod, inList, periodBounds, resolveScope } from "./scope";

export const DATASETS = ["pipeline", "percakapan", "ringkasan"] as const;
export type Dataset = (typeof DATASETS)[number];
export const MAX_EXPORT_ROWS = 20_000;

/** Pelindung injeksi rumus + kutip standar RFC 4180. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(columns: string[], rows: unknown[][]): string {
  return [columns, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const need: Record<Dataset, string[]> = { pipeline: ["data.export", "pipeline.view"], percakapan: ["data.export", "chat.view"], ringkasan: ["data.export", "report.view"] };

export async function exportCsv(ctx: Ctx, dataset: string, input: { from?: string; to?: string; channelIds?: string[] } = {}) {
  await needPipelines();
  if (!(DATASETS as readonly string[]).includes(dataset)) throw badRequest("Dataset tidak dikenal.", undefined, "VALIDATION_ERROR");
  const ds = dataset as Dataset;
  if (!need[ds].every((p) => ctx.perms.canAny(p))) throw forbidden();
  const period = input.from && input.to ? { from: input.from, to: input.to } : await defaultPeriod();
  const b = periodBounds(period);
  const scope = await resolveScope(ctx, need[ds], input.channelIds);
  const db = getDb();
  let columns: string[]; let rows: unknown[][];

  if (ds === "pipeline") {
    const vis = scope.includeNoChannel ? sql`(${inList(sql`i.channel_id`, scope.channelIds)} OR i.channel_id IS NULL)` : inList(sql`i.channel_id`, scope.channelIds);
    const r = (await db.execute(sql`
      SELECT i.id, p.name AS pipeline, s.name AS status, s.category, i.title, i.priority, i.due_date::text AS due_date, to_char(i.due_time, 'HH24:MI') AS due_time, u.name AS pic, ch.name AS channel,
        i.value_idr, fr.name AS fail_reason, cc.name AS complaint_category, (i.conversation_id IS NOT NULL) AS has_chat,
        CASE WHEN i.conversation_id IS NULL THEN '' WHEN EXISTS (SELECT 1 FROM lead_sources ls WHERE ls.conversation_id = i.conversation_id) THEN 'referral' ELSE 'tanpa_referral' END AS lead_source,
        (i.created_at AT TIME ZONE 'Asia/Jakarta')::date::text AS created_date, (i.closed_at AT TIME ZONE 'Asia/Jakarta')::date::text AS closed_date, (i.archived_at IS NOT NULL) AS archived
      FROM pipeline_items i JOIN pipelines p ON p.id = i.pipeline_id JOIN pipeline_statuses s ON s.id = i.status_id LEFT JOIN users u ON u.id = i.assignee_id LEFT JOIN channels ch ON ch.id = i.channel_id
      LEFT JOIN pipeline_options fr ON fr.id = i.fail_reason_id LEFT JOIN pipeline_options cc ON cc.id = i.complaint_category_id
      WHERE ${vis} AND i.created_at >= ${b.start} AND i.created_at < ${b.end} ORDER BY i.created_at, i.id LIMIT ${MAX_EXPORT_ROWS + 1}`)).rows as Record<string, unknown>[];
    columns = ["id", "pipeline", "status", "kategori_status", "judul", "prioritas", "tenggat", "jam_tenggat", "pic", "channel", "nilai_rp", "alasan_gagal", "kategori_keluhan", "terkait_chat", "sumber_lead", "dibuat", "ditutup", "diarsipkan"];
    rows = r.map((x) => [x.id, x.pipeline, x.status, x.category, x.title, x.priority, x.due_date, x.due_time, x.pic, x.channel, x.value_idr, x.fail_reason, x.complaint_category, x.has_chat, x.lead_source, x.created_date, x.closed_date, x.archived]);
  } else if (ds === "percakapan") {
    const labelCh = (await resolveScope(ctx, ["label.view"], scope.channelIds)).channelIds;
    const r = (await db.execute(sql`
      SELECT c.id, ch.name AS channel, (c.created_at AT TIME ZONE 'Asia/Jakarta')::date::text AS created_date, c.ai_status, (c.escalated_at IS NOT NULL) AS escalated,
        CASE WHEN EXISTS (SELECT 1 FROM lead_sources ls WHERE ls.conversation_id = c.id) THEN 'referral' ELSE 'tanpa_referral' END AS lead_source,
        (SELECT string_agg(l.name, '; ' ORDER BY lower(l.name)) FROM conversation_labels cl JOIN labels l ON l.id = cl.label_id WHERE cl.conversation_id = c.id AND cl.state = 'aktif' AND ${inList(sql`cl.channel_id`, labelCh)}) AS labels,
        (SELECT EXTRACT(EPOCH FROM (COALESCE(r.provider_ts, r.received_at) - COALESCE(f.provider_ts, f.received_at)))::int
           FROM (SELECT * FROM messages m WHERE m.conversation_id = c.id AND m.direction = 'masuk' AND NOT m.is_history ORDER BY COALESCE(m.provider_ts, m.received_at), m.id LIMIT 1) f
           JOIN LATERAL (SELECT * FROM messages m WHERE m.conversation_id = c.id AND m.direction = 'keluar' AND NOT m.is_history AND m.source IN ('ai','te_one','whatsapp_business_app') AND m.status IN ('diterima_api','terkirim','diterima','dibaca')
             AND COALESCE(m.provider_ts, m.received_at) >= COALESCE(f.provider_ts, f.received_at) ORDER BY COALESCE(m.provider_ts, m.received_at), m.id LIMIT 1) r ON true) AS first_response_seconds,
        EXISTS (SELECT 1 FROM pipeline_items pi WHERE pi.conversation_id = c.id AND pi.archived_at IS NULL) AS has_pipeline_item
      FROM conversations c JOIN channels ch ON ch.id = c.channel_id
      WHERE ${inList(sql`c.channel_id`, scope.channelIds)} AND c.created_at >= ${b.start} AND c.created_at < ${b.end}
        AND EXISTS (SELECT 1 FROM messages lm WHERE lm.conversation_id = c.id AND lm.direction = 'masuk' AND NOT lm.is_history)
      ORDER BY c.created_at, c.id LIMIT ${MAX_EXPORT_ROWS + 1}`)).rows as Record<string, unknown>[];
    columns = ["id_percakapan", "channel", "dibuat", "status_ai", "dieskalasi", "sumber_lead", "label", "waktu_respons_pertama_detik", "punya_data_pipeline"];
    rows = r.map((x) => [x.id, x.channel, x.created_date, x.ai_status, x.escalated, x.lead_source, x.labels, x.first_response_seconds, x.has_pipeline_item]);
  } else {
    const rep = await getReport(ctx, { ...period, channelIds: input.channelIds });
    columns = ["metrik", "rincian", "nilai"];
    rows = [
      ["percakapan_baru", "total", rep.newConversations.total], ...rep.newConversations.rows.map((r) => ["percakapan_baru", `${r.day} | ${r.channelName}`, r.count]),
      ["respons_pertama_ai", "median_detik", rep.firstResponse.ai.medianSeconds], ["respons_pertama_ai", "p90_detik", rep.firstResponse.ai.p90Seconds], ["respons_pertama_ai", "jumlah", rep.firstResponse.ai.count],
      ["respons_pertama_admin", "median_detik", rep.firstResponse.admin.medianSeconds], ["respons_pertama_admin", "p90_detik", rep.firstResponse.admin.p90Seconds], ["respons_pertama_admin", "jumlah", rep.firstResponse.admin.count],
      ["respons_pertama", "belum_dibalas", rep.firstResponse.unanswered], ["eskalasi", "total", rep.escalations.total], ...rep.escalations.perTeam.map((t) => ["eskalasi_per_tim", t.team, t.count]),
      ...rep.leads.perSource.map((l) => ["lead_per_sumber", l.source, l.count]),
      ...rep.pipeline.rows.map((r) => ["pipeline_per_status", `${r.pipeline} | ${r.status}`, r.count]), ...rep.pipeline.rows.map((r) => ["pipeline_nilai_rp", `${r.pipeline} | ${r.status}`, r.totalValueIdr]),
      ...rep.conversion.flatMap((c) => [["konversi_total", c.source, c.total], ["konversi_menang", c.source, c.won], ["konversi_rate", c.source, c.rate]]),
      ...rep.topFailReasons.map((f) => ["alasan_gagal_teratas", `${f.pipeline} | ${f.reason}`, f.count]),
      ["komplain", "total", rep.complaints.total], ...rep.complaints.perCategory.map((c) => ["komplain_per_kategori", c.category, c.count]),
      ["komplain_waktu_penyelesaian", "median_detik", rep.complaints.resolutionTime.medianSeconds], ["komplain_waktu_penyelesaian", "p90_detik", rep.complaints.resolutionTime.p90Seconds],
    ];
  }
  if (rows.length > MAX_EXPORT_ROWS) throw badRequest(`Data lebih dari ${MAX_EXPORT_ROWS} baris. Persempit periode atau channel.`, undefined, "EXPORT_TOO_LARGE");
  // Audit dulu — data baru dikembalikan setelah jejaknya tercatat.
  await writeAudit(db, { ...auditFor(ctx), action: "data.exported", objectType: "export", objectId: ds, metadata: { dataset: ds, from: b.from, to: b.to, channelIds: scope.channelIds, includesDataWithoutChannel: scope.includeNoChannel, rows: rows.length, includesChatContent: false } });
  return { filename: `teone-${ds}-${b.from}_${b.to}.csv`, csv: toCsv(columns, rows), rows: rows.length, includesChatContent: false };
}
