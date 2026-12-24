/**
 * Laporan dasar (Tahap 5 Bagian C). Semua angka DIHITUNG dari data nyata dengan agregasi SQL — tidak ada perkiraan. Definisi setiap metrik: `METRIC_DEFINITIONS`
 * (juga di docs/tahap-5/definisi-metrik-laporan.md). Cakupan data mengikuti izin `report.view` per channel (ADR-0012): channel di luar izin tidak memengaruhi angka mana pun.
 *
 * Konvensi waktu: periode = tanggal inklusif Asia/Jakarta [dari 00.00, sampai+1 hari 00.00). Waktu pesan = `COALESCE(provider_ts, received_at)`.
 */
import { sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db/client";
import { forbidden } from "@/lib/errors";
import { needPipelines } from "@/modules/pipelines/flag";
import type { Ctx } from "@/modules/shared/context";
import { defaultPeriod, inList, periodBounds, resolveScope, type Period, type Scope } from "./scope";

export const METRIC_DEFINITIONS = {
  percakapan_baru: "Jumlah percakapan (kontak × channel) yang DIBUAT pada periode dan memiliki minimal satu pesan pelanggan langsung (bukan history), dikelompokkan per channel per hari (Asia/Jakarta).",
  waktu_respons_pertama: "Untuk setiap percakapan yang PESAN PELANGGAN PERTAMA-nya (bukan history) jatuh pada periode: selisih waktu antara pesan itu dan balasan keluar PERTAMA sesudahnya (bukan history; sumber AI, TE One, atau WhatsApp Business App; status terkirim/diterima/dibaca — pesan gagal atau belum pasti tidak dihitung). Dikelompokkan menurut pengirim balasan itu: AI atau admin. Median dan persentil ke-90 (p90). Percakapan tanpa balasan dihitung terpisah (belum dibalas).",
  eskalasi: "Jumlah perubahan status AI menjadi Off dengan alasan 'eskalasi' pada periode, per tim percakapan saat ini. Rincian per ALASAN eskalasi Belum tersedia di laporan (alasannya sudah dicatat Tahap 4 di ai_escalations, tetapi laporan belum membacanya). Waktu dari eskalasi sampai admin membalas: balasan keluar pertama dari TE One/WhatsApp Business App sesudah eskalasi (median/p90).",
  lead_per_sumber: "Jumlah percakapan baru (definisi 'percakapan_baru') menurut sumber: 'referral' bila ada referral iklan tercatat untuk percakapan itu, 'tanpa_referral' bila tidak.",
  pipeline_per_status: "Data pipeline (tidak diarsipkan) yang DIBUAT pada periode, per pipeline per status: jumlah dan total nilai (Rp). Status tanpa data tidak ditampilkan.",
  konversi_lead_menang: "Dari data pipeline jenis umum (bukan komplain) yang dibuat pada periode: jumlah total, Menang (kategori status Menang), Gagal, dan Terbuka per sumber lead (referral / tanpa_referral / tanpa_chat). Konversi = Menang ÷ Total (kosong bila Total 0).",
  alasan_gagal_teratas: "Lima alasan gagal terbanyak pada data pipeline berstatus kategori Gagal yang dibuat pada periode (per pipeline).",
  komplain: "Data pipeline jenis komplain yang dibuat pada periode: jumlah per kategori keluhan (D-23, ASUMSI) dan WAKTU PENYELESAIAN = `closed_at − created_at` untuk yang sudah ditutup (Selesai/Ditutup tanpa penyelesaian): median, rata-rata, p90.",
} as const;

export type Dist = { count: number; medianSeconds: number | null; p90Seconds: number | null };
export type ReportResult = {
  period: { from: string; to: string }; channels: { id: string; name: string }[]; includesDataWithoutChannel: boolean;
  newConversations: { total: number; rows: { day: string; channelId: string; channelName: string; count: number }[] };
  firstResponse: { ai: Dist; admin: Dist; unanswered: number };
  escalations: { total: number; perTeam: { team: string; count: number }[]; perReason: { available: false; note: string }; toAdminReply: Dist & { answered: number } };
  leads: { total: number; perSource: { source: "referral" | "tanpa_referral"; count: number }[] };
  pipeline: { rows: { pipelineId: string; pipeline: string; statusId: string; status: string; category: string; count: number; totalValueIdr: number }[]; totalItems: number; totalValueIdr: number };
  conversion: { source: "referral" | "tanpa_referral" | "tanpa_chat"; total: number; won: number; lost: number; open: number; rate: number | null }[];
  topFailReasons: { pipeline: string; reason: string; count: number }[];
  complaints: { total: number; perCategory: { category: string; count: number }[]; open: number; resolved: number; closedWithoutResolution: number; resolutionTime: { count: number; medianSeconds: number | null; averageSeconds: number | null; p90Seconds: number | null } };
  definitions: typeof METRIC_DEFINITIONS;
};

const REPLY_OK = (a = sql.raw("m")) => sql`${a}.direction = 'keluar' AND NOT ${a}.is_history AND ${a}.source IN ('ai','te_one','whatsapp_business_app') AND ${a}.status IN ('diterima_api','terkirim','diterima','dibaca')`;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const rowsOf = async <T,>(q: SQL) => (await getDb().execute(q)).rows as T[];

/** Baris bukti waktu-pesan pelanggan langsung yang menandai percakapan "baru yang sungguhan" (bukan sekadar hasil impor history). */
const HAS_LIVE_INBOUND = sql`EXISTS (SELECT 1 FROM messages lm WHERE lm.conversation_id = c.id AND lm.direction = 'masuk' AND NOT lm.is_history)`;
const itemVisible = (s: Scope): SQL => (s.includeNoChannel ? sql`(${inList(sql`i.channel_id`, s.channelIds)} OR i.channel_id IS NULL)` : inList(sql`i.channel_id`, s.channelIds));

export async function getReport(ctx: Ctx, input: { from?: string; to?: string; channelIds?: string[] } = {}): Promise<ReportResult> {
  await needPipelines();
  if (!ctx.perms.canAny("report.view")) throw forbidden();
  const p: Period = input.from && input.to ? { from: input.from, to: input.to } : await defaultPeriod();
  const b = periodBounds(p);
  const scope = await resolveScope(ctx, ["report.view"], input.channelIds);
  const chRows = scope.channelIds.length ? await rowsOf<{ id: string; name: string }>(sql`SELECT id, name FROM channels WHERE ${inList(sql`id`, scope.channelIds)} ORDER BY name`) : [];
  const inPeriod = (col: SQL) => sql`${col} >= ${b.start} AND ${col} < ${b.end}`;
  const convIn = inList(sql`c.channel_id`, scope.channelIds);

  // 1) Percakapan baru per channel per hari
  const nc = await rowsOf<{ day: string; channel_id: string; name: string; n: number }>(sql`
    SELECT (c.created_at AT TIME ZONE 'Asia/Jakarta')::date::text AS day, c.channel_id, ch.name, count(*)::int AS n
    FROM conversations c JOIN channels ch ON ch.id = c.channel_id
    WHERE ${convIn} AND ${inPeriod(sql`c.created_at`)} AND ${HAS_LIVE_INBOUND} GROUP BY 1, 2, 3 ORDER BY 1, 3`);

  // 2) Waktu respons pertama (AI vs admin) + belum dibalas
  const fr = await rowsOf<{ grp: string; n: number; median: number | null; p90: number | null }>(sql`
    WITH first_in AS (
      SELECT DISTINCT ON (m.conversation_id) m.conversation_id, COALESCE(m.provider_ts, m.received_at) AS t
      FROM messages m WHERE ${inList(sql`m.channel_id`, scope.channelIds)} AND m.direction = 'masuk' AND NOT m.is_history
      ORDER BY m.conversation_id, COALESCE(m.provider_ts, m.received_at), m.id),
    sel AS (SELECT * FROM first_in WHERE ${inPeriod(sql`t`)}),
    resp AS (
      SELECT s.conversation_id, s.t AS t0, r.t AS t1, r.source FROM sel s LEFT JOIN LATERAL (
        SELECT COALESCE(m.provider_ts, m.received_at) AS t, m.source FROM messages m
        WHERE m.conversation_id = s.conversation_id AND ${REPLY_OK()} AND COALESCE(m.provider_ts, m.received_at) >= s.t
        ORDER BY COALESCE(m.provider_ts, m.received_at), m.id LIMIT 1) r ON true)
    SELECT CASE WHEN source IS NULL THEN 'belum' WHEN source = 'ai' THEN 'ai' ELSE 'admin' END AS grp, count(*)::int AS n,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (t1 - t0))) AS median,
      percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM (t1 - t0))) AS p90
    FROM resp GROUP BY 1`);
  const dist = (g: string): Dist => { const r = fr.find((x) => x.grp === g); return { count: r?.n ?? 0, medianSeconds: num(r?.median), p90Seconds: num(r?.p90) }; };

  // 3) Eskalasi: per tim + waktu sampai admin membalas
  const escBase = sql`FROM conversation_ai_events e JOIN conversations c ON c.id = e.conversation_id WHERE e.to_status = 'off' AND e.reason = 'eskalasi' AND ${inPeriod(sql`e.created_at`)} AND ${convIn}`;
  const perTeam = await rowsOf<{ team: string; n: number }>(sql`SELECT coalesce(t.name, 'Tanpa tim') AS team, count(*)::int AS n FROM conversation_ai_events e JOIN conversations c ON c.id = e.conversation_id LEFT JOIN teams t ON t.id = c.team_id
    WHERE e.to_status = 'off' AND e.reason = 'eskalasi' AND ${inPeriod(sql`e.created_at`)} AND ${convIn} GROUP BY 1 ORDER BY 2 DESC, 1`);
  const [er] = await rowsOf<{ total: number; answered: number; median: number | null; p90: number | null }>(sql`
    WITH esc AS (SELECT e.id, e.conversation_id, e.created_at AS t0 ${escBase}),
    r AS (SELECT esc.id, esc.t0, x.t1 FROM esc LEFT JOIN LATERAL (
      SELECT COALESCE(m.provider_ts, m.received_at) AS t1 FROM messages m WHERE m.conversation_id = esc.conversation_id AND m.direction = 'keluar' AND NOT m.is_history
        AND m.source IN ('te_one','whatsapp_business_app') AND m.status IN ('diterima_api','terkirim','diterima','dibaca') AND COALESCE(m.provider_ts, m.received_at) >= esc.t0
      ORDER BY COALESCE(m.provider_ts, m.received_at), m.id LIMIT 1) x ON true)
    SELECT count(*)::int AS total, count(t1)::int AS answered, percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (t1 - t0))) AS median,
      percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM (t1 - t0))) AS p90 FROM r`);

  // 4) Lead per sumber
  const leads = await rowsOf<{ src: "referral" | "tanpa_referral"; n: number }>(sql`
    SELECT CASE WHEN EXISTS (SELECT 1 FROM lead_sources ls WHERE ls.conversation_id = c.id) THEN 'referral' ELSE 'tanpa_referral' END AS src, count(*)::int AS n
    FROM conversations c WHERE ${convIn} AND ${inPeriod(sql`c.created_at`)} AND ${HAS_LIVE_INBOUND} GROUP BY 1 ORDER BY 1`);

  // 5) Pipeline per status, konversi per sumber lead, alasan gagal teratas
  const vis = itemVisible(scope);
  const itemsIn = sql`i.archived_at IS NULL AND ${inPeriod(sql`i.created_at`)} AND ${vis}`;
  const perStatus = await rowsOf<{ pid: string; pname: string; sid: string; sname: string; category: string; n: number; total: string | number }>(sql`
    SELECT p.id AS pid, p.name AS pname, s.id AS sid, s.name AS sname, s.category, count(i.id)::int AS n, coalesce(sum(i.value_idr), 0)::bigint AS total
    FROM pipeline_items i JOIN pipelines p ON p.id = i.pipeline_id JOIN pipeline_statuses s ON s.id = i.status_id WHERE ${itemsIn}
    GROUP BY p.id, p.name, p.position, s.id, s.name, s.category, s.position ORDER BY p.position, lower(p.name), s.position`);
  const conv = await rowsOf<{ src: "referral" | "tanpa_referral" | "tanpa_chat"; total: number; won: number; lost: number; open: number }>(sql`
    SELECT CASE WHEN i.conversation_id IS NULL THEN 'tanpa_chat' WHEN EXISTS (SELECT 1 FROM lead_sources ls WHERE ls.conversation_id = i.conversation_id) THEN 'referral' ELSE 'tanpa_referral' END AS src,
      count(*)::int AS total, count(*) FILTER (WHERE s.category = 'menang')::int AS won, count(*) FILTER (WHERE s.category = 'gagal')::int AS lost, count(*) FILTER (WHERE s.category = 'terbuka')::int AS open
    FROM pipeline_items i JOIN pipelines p ON p.id = i.pipeline_id AND p.kind = 'umum' JOIN pipeline_statuses s ON s.id = i.status_id WHERE ${itemsIn} GROUP BY 1 ORDER BY 1`);
  const fails = await rowsOf<{ pname: string; reason: string; n: number }>(sql`
    SELECT p.name AS pname, o.name AS reason, count(*)::int AS n FROM pipeline_items i JOIN pipelines p ON p.id = i.pipeline_id JOIN pipeline_statuses s ON s.id = i.status_id AND s.category = 'gagal'
    JOIN pipeline_options o ON o.id = i.fail_reason_id WHERE ${itemsIn} GROUP BY p.name, o.name ORDER BY n DESC, p.name, o.name LIMIT 5`);

  // 6) Komplain
  const cats = await rowsOf<{ cat: string; n: number }>(sql`
    SELECT coalesce(cc.name, 'Tanpa kategori') AS cat, count(*)::int AS n FROM pipeline_items i JOIN pipelines p ON p.id = i.pipeline_id AND p.kind = 'komplain'
    LEFT JOIN pipeline_options cc ON cc.id = i.complaint_category_id WHERE ${itemsIn} GROUP BY 1 ORDER BY 2 DESC, 1`);
  const [cs] = await rowsOf<{ total: number; open: number; resolved: number; closed: number; n: number; median: number | null; avg: number | null; p90: number | null }>(sql`
    SELECT count(*)::int AS total, count(*) FILTER (WHERE s.category = 'terbuka')::int AS open, count(*) FILTER (WHERE s.category = 'menang')::int AS resolved, count(*) FILTER (WHERE s.category = 'gagal')::int AS closed,
      count(i.closed_at)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (i.closed_at - i.created_at))) AS median,
      avg(extract(epoch FROM (i.closed_at - i.created_at))) AS avg, percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM (i.closed_at - i.created_at))) AS p90
    FROM pipeline_items i JOIN pipelines p ON p.id = i.pipeline_id AND p.kind = 'komplain' JOIN pipeline_statuses s ON s.id = i.status_id WHERE ${itemsIn}`);

  return {
    period: { from: b.from, to: b.to }, channels: chRows, includesDataWithoutChannel: scope.includeNoChannel,
    newConversations: { total: nc.reduce((a, r) => a + r.n, 0), rows: nc.map((r) => ({ day: r.day, channelId: r.channel_id, channelName: r.name, count: r.n })) },
    firstResponse: { ai: dist("ai"), admin: dist("admin"), unanswered: dist("belum").count },
    escalations: { total: er?.total ?? 0, perTeam: perTeam.map((t) => ({ team: t.team, count: t.n })), perReason: { available: false, note: "Belum tersedia: alasan eskalasi AI sudah dicatat (Tahap 4), tetapi rinciannya di laporan belum dibuat." }, toAdminReply: { count: er?.total ?? 0, answered: er?.answered ?? 0, medianSeconds: num(er?.median), p90Seconds: num(er?.p90) } },
    leads: { total: leads.reduce((a, r) => a + r.n, 0), perSource: leads.map((l) => ({ source: l.src, count: l.n })) },
    pipeline: {
      rows: perStatus.map((r) => ({ pipelineId: r.pid, pipeline: r.pname, statusId: r.sid, status: r.sname, category: r.category, count: r.n, totalValueIdr: Number(r.total) })),
      totalItems: perStatus.reduce((a, r) => a + r.n, 0), totalValueIdr: perStatus.reduce((a, r) => a + Number(r.total), 0),
    },
    conversion: conv.map((c) => ({ source: c.src, total: c.total, won: c.won, lost: c.lost, open: c.open, rate: c.total > 0 ? c.won / c.total : null })),
    topFailReasons: fails.map((f) => ({ pipeline: f.pname, reason: f.reason, count: f.n })),
    complaints: {
      total: cs?.total ?? 0, perCategory: cats.map((c) => ({ category: c.cat, count: c.n })), open: cs?.open ?? 0, resolved: cs?.resolved ?? 0, closedWithoutResolution: cs?.closed ?? 0,
      resolutionTime: { count: cs?.n ?? 0, medianSeconds: num(cs?.median), averageSeconds: num(cs?.avg), p90Seconds: num(cs?.p90) },
    },
    definitions: METRIC_DEFINITIONS,
  };
}
